import type { BindingKey, Command, NodeV8, Paint } from '@vector-studio/react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
} from 'react';
import { textEditButton } from './color-controls.js';
import { useMessages, useMessageTable } from './locale.js';
import type { WellBinding } from './picker-host.js';
import {
  bindCommand,
  bindingState,
  createStyleCommand,
  effectStyleOptions,
  gridStyleOptions,
  paintOptions,
  textStyleOptions,
  variableOptions,
  type BindOption,
  type BindingLabel,
  type BindingState,
  type StyleTables,
  type StyleUpdate,
} from './styles-model.js';

// V-39 contract (docs/plans/viz-v39-styles-variables-contract.md), section 5: the controls the
// appearance and property panels add to a bindable row. U2: a Style button (four dots) opens a
// menu of the colour styles and colour variables, "Create style" and "Detach"; U3: a bind
// button with the number variables and "Detach". A bound row shows a chip with the binding's
// name and swatch or value; mixed bindings show `Mixed`.

const SWATCH_STYLE = {
  display: 'inline-block',
  width: 14,
  height: 14,
  borderRadius: 3,
  border: '1px solid var(--vs-edge, rgba(128, 128, 128, 0.6))',
  flex: 'none',
} as const;

function Swatch({ css }: { css: string | null }) {
  return css === null ? null : (
    <span aria-hidden="true" style={{ ...SWATCH_STYLE, background: css }} />
  );
}

/** The menu's largest height, in CSS px. */
const MENU_HEIGHT = 280;

/**
 * Where an open menu sits: fixed to the viewport under its button's right edge, or above the
 * button when the space below is short and the space above is larger. Fixed positioning lets the
 * menu escape a scrolling panel (`overflow: auto` clips an absolute child, and the panel then
 * takes the menu's clicks).
 */
export function menuPlacement(
  button: Readonly<{ top: number; bottom: number; right: number }>,
  viewport: Readonly<{ width: number; height: number }>,
): CSSProperties {
  const below = viewport.height - button.bottom;
  const up = below < MENU_HEIGHT + 8 && button.top > below;
  return {
    position: 'fixed',
    right: Math.max(0, viewport.width - button.right),
    ...(up ? { bottom: viewport.height - button.top } : { top: button.bottom }),
    maxHeight: Math.max(80, Math.min(MENU_HEIGHT, (up ? button.top : below) - 8)),
  };
}

function labelText(label: BindingLabel): string {
  return label.swatch === null && label.value !== ''
    ? `${label.name} = ${label.value}`
    : label.name;
}

/**
 * The chip of a bound row (U2, U3): the shared binding's swatch and name (and a number's value),
 * or `Mixed`; nothing when the row is not bound. Test ID `<testId>-binding`.
 */
export function BindingChip({
  testId,
  state,
  swatch = true,
}: {
  testId: string;
  state: BindingState;
  /** False where a colour well beside it shows the colour (V153-P2). */
  swatch?: boolean;
}) {
  const t = useMessages();
  if (state.state === 'none') return null;
  const text = state.state === 'mixed' ? t('field.mixedTitle') : labelText(state.label);
  return (
    <span
      data-testid={`${testId}-binding`}
      data-state={state.state}
      title={text}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '1px 6px',
        borderRadius: 4,
        background: 'var(--vs-selected, rgba(13, 153, 255, 0.12))',
        maxWidth: 160,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        textOverflow: 'ellipsis',
      }}
    >
      {swatch && state.state === 'one' && <Swatch css={state.label.swatch} />}
      {text}
    </span>
  );
}

/**
 * V147-U1: the chips of the bound fields of one line, on a line of their own below it, each after
 * its field's visible name; nothing while none of the fields is bound.
 */
export function BindingLine({
  fields,
}: {
  fields: readonly Readonly<{ name: string; testId: string; state: BindingState }>[];
}) {
  const bound = fields.filter(({ state }) => state.state !== 'none');
  if (bound.length === 0) return null;
  return (
    <div
      style={{
        gridColumn: '1 / -1',
        display: 'flex',
        flexWrap: 'wrap',
        gap: '4px 8px',
        margin: '2px 0',
      }}
    >
      {bound.map(({ name, testId, state }) => (
        <span key={testId} style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
          <span aria-hidden="true" style={{ opacity: 0.6 }}>
            {name}
          </span>
          <BindingChip testId={testId} state={state} />
        </span>
      ))}
    </div>
  );
}

/**
 * The Style or bind button and its menu (U2, U3): a click opens a list of `options`, then
 * `Create style` when `create` is given and `Detach` when the row is bound; a choice runs once
 * and closes the menu, as does Escape or focus leaving it. Test IDs `<testId>-bind` (the
 * button), `<testId>-menu`, `<testId>-option-<n>` (from 1), `<testId>-create`, `<testId>-detach`.
 * V88-U3: with `update` and an option, `Update a style` replaces the items with its heading, the
 * same options and `Back`; a choice there updates that style. Test IDs `<testId>-update`,
 * `<testId>-update-<n>`, `<testId>-update-back`. V138-A-U1: a `heading` of its own names the menu.
 */
export function BindMenu({
  label,
  testId,
  buttonTestId = `${testId}-bind`,
  options: offered,
  bound,
  disabled = false,
  onLeaveTextEdit,
  heading,
  empty,
  bind,
  create,
  update,
}: {
  /** The button's name: `Fill style`, `Opacity variable`, … */
  label: string;
  testId: string;
  buttonTestId?: string;
  /** The choices, or how to find them once the menu opens. */
  options: readonly BindOption[] | (() => readonly BindOption[]);
  /** Whether some written node is bound, so `Detach` is offered. */
  bound: boolean;
  disabled?: boolean;
  /**
   * Makes the button part of the canvas's text edit focus target, so Tab crosses it with the
   * selection kept. Its menu is not part of it: opening the menu, which binds whole nodes, runs this.
   */
  onLeaveTextEdit?: () => void;
  /** What the menu's items do, shown above them. */
  heading?: string;
  /** What a menu without any item says; that there are no variables unless given. */
  empty?: string;
  /** Binds the row to a choice, or with null detaches it. */
  bind: (ref: BindOption['ref'] | null) => void;
  /** Creates a style from the row and binds it (not in a number row). */
  create?: () => void;
  /** Updates the chosen style from the row (text and effect style rows only). */
  update?: Readonly<{ heading: string; choose: (ref: BindOption['ref']) => void }>;
}) {
  const t = useMessages();
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const options = typeof offered !== 'function' ? offered : open ? offered() : [];
  /** The list of styles to update shows in place of the menu's items. */
  const updating = picking && update !== undefined && options.length > 0;
  /** `Back` was used, so focus returns to `Update a style`. */
  const back = useRef(false);
  const box = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const buttonId = useId();
  const [place, setPlace] = useState<CSSProperties | null>(null);
  /** Measures the button against the viewport without its scrollbars, as fixed boxes are. */
  const measure = () => {
    const rect = trigger.current?.getBoundingClientRect();
    const root = globalThis.document?.documentElement;
    if (rect === undefined || root === undefined) return;
    const next = menuPlacement(rect, { width: root.clientWidth, height: root.clientHeight });
    setPlace((last) => (JSON.stringify(last) === JSON.stringify(next) ? last : next));
  };
  // Every render while open: a re-render (a new selection, say) can move the button.
  useLayoutEffect(() => {
    if (open) measure();
  });
  // A scroll moves the button: the menu follows it while the button stays inside the scrolled
  // element and the viewport, and closes (keeping focus where the user put it) once the button
  // leaves them, so it never floats detached. A resize places it again.
  useEffect(() => {
    if (!open) return;
    const scrolled = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && box.current?.contains(target)) return;
      const button = trigger.current?.getBoundingClientRect();
      const root = globalThis.document?.documentElement;
      if (button === undefined || root === undefined) return;
      const area =
        target instanceof Element
          ? target.getBoundingClientRect()
          : { top: 0, bottom: root.clientHeight };
      const inside =
        button.bottom > Math.max(0, area.top) &&
        button.top < Math.min(root.clientHeight, area.bottom);
      if (inside) measure();
      else setOpen(false);
    };
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', measure);
    };
  }, [open]);
  /** Closes the menu and gives focus back to its button, so keyboard users keep their place. */
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  /** Arrow keys move between the menu's items (the ARIA menu pattern), wrapping around. */
  const move = (step: number) => {
    const items = [
      ...(box.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []),
    ];
    if (items.length === 0) return;
    const at = items.indexOf(globalThis.document?.activeElement as HTMLButtonElement);
    items[(at + step + items.length) % items.length]!.focus();
  };
  useEffect(() => {
    if (!open) return;
    const items = box.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    const from = back.current ? [...(items ?? [])].find((item) => 'update' in item.dataset) : null;
    back.current = false;
    (from ?? items?.[0])?.focus();
  }, [open, updating]);
  const choose = (action: () => void) => {
    close();
    action();
  };
  const leave = (event: FocusEvent<HTMLSpanElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next === null || !box.current?.contains(next)) setOpen(false);
  };
  const headingId = useId();
  const title = updating ? update.heading : heading;
  const nothing = options.length === 0 && create === undefined && !bound;
  return (
    <span
      ref={box}
      style={{ position: 'relative', display: 'inline-flex' }}
      onBlur={leave}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === 'Escape') {
          event.stopPropagation();
          close();
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          move(event.key === 'ArrowDown' ? 1 : -1);
        }
      }}
    >
      <button
        ref={trigger}
        id={buttonId}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid={buttonTestId}
        disabled={disabled}
        {...(onLeaveTextEdit === undefined ? {} : textEditButton(onLeaveTextEdit))}
        onClick={(event) => {
          if (onLeaveTextEdit !== undefined) {
            // The press kept the canvas's focus, but the menu closes when focus leaves it, so focus
            // has to be here; and it moves before the text edit ends, whose input drops it. That
            // end comes before the menu, which lists what holds for the whole nodes.
            event.currentTarget.focus();
            onLeaveTextEdit();
          }
          setPicking(false);
          setOpen((value) => !value);
        }}
        style={{ padding: '0 4px', lineHeight: 1 }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <circle cx="3" cy="3" r="1.5" fill="currentColor" />
          <circle cx="9" cy="3" r="1.5" fill="currentColor" />
          <circle cx="3" cy="9" r="1.5" fill="currentColor" />
          <circle cx="9" cy="9" r="1.5" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          aria-labelledby={title === undefined ? buttonId : headingId}
          data-testid={`${testId}-menu`}
          style={{
            // Before the first measurement (and in server markup) it sits under the button.
            ...(place ?? { position: 'absolute', top: '100%', right: 0, maxHeight: MENU_HEIGHT }),
            zIndex: 1000,
            minWidth: 180,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            padding: 4,
            background: 'var(--vs-bg, #fff)',
            color: 'inherit',
            border: '1px solid var(--vs-edge, rgba(128, 128, 128, 0.5))',
            borderRadius: 6,
            boxShadow: '0 4px 12px var(--vs-shadow, rgba(0, 0, 0, 0.2))',
          }}
        >
          {title !== undefined && (
            <span id={headingId} style={{ padding: 4, opacity: 0.7 }}>
              {title}
            </span>
          )}
          {nothing && (
            <span style={{ padding: 4, opacity: 0.7 }}>{empty ?? t('bind.noVariables')}</span>
          )}
          {options.map((option, index) => (
            <button
              key={'style' in option.ref ? `s${option.ref.style}` : `v${option.ref.variable}`}
              type="button"
              role="menuitem"
              data-testid={`${testId}-${updating ? 'update' : 'option'}-${index + 1}`}
              data-kind={option.kind}
              onClick={() =>
                choose(() => (updating ? update.choose(option.ref) : bind(option.ref)))
              }
              style={{ display: 'flex', alignItems: 'center', gap: 6, textAlign: 'left' }}
            >
              <Swatch css={option.label.swatch} />
              {labelText(option.label)}
              {option.label.detail !== undefined && (
                <span style={{ opacity: 0.7, whiteSpace: 'pre' }}>{` ${option.label.detail}`}</span>
              )}
            </button>
          ))}
          {!updating && create !== undefined && (
            <button
              type="button"
              role="menuitem"
              data-testid={`${testId}-create`}
              onClick={() => choose(create)}
              style={{ textAlign: 'left' }}
            >
              {t('bind.create')}
            </button>
          )}
          {!updating && update !== undefined && options.length > 0 && (
            <button
              type="button"
              role="menuitem"
              data-update=""
              data-testid={`${testId}-update`}
              onClick={() => setPicking(true)}
              style={{ textAlign: 'left' }}
            >
              {t('bind.update')}
            </button>
          )}
          {updating && (
            <button
              type="button"
              role="menuitem"
              data-testid={`${testId}-update-back`}
              onClick={() => {
                back.current = true;
                setPicking(false);
              }}
              style={{ textAlign: 'left' }}
            >
              {t('bind.back')}
            </button>
          )}
          {!updating && bound && (
            <button
              type="button"
              role="menuitem"
              data-testid={`${testId}-detach`}
              onClick={() => choose(() => bind(null))}
              style={{ textAlign: 'left' }}
            >
              {t('bind.detach')}
            </button>
          )}
        </div>
      )}
    </span>
  );
}

/** Runs one command for a panel, which shows a refusal's code; its IDs on success. */
export type BindRun = (command: Command) => Readonly<{ ok: boolean; ids: readonly string[] }>;

/** What a row needs to bind (U2, U3): the tables and a command runner. */
export type Binder = Readonly<{ tables: StyleTables; run: BindRun }>;

/** V149-D3: what the colour well of the row `key` over `nodes` binds, as the row's own menu does. */
export function wellBinding(
  { tables, run }: Binder,
  nodes: readonly NodeV8[],
  key: BindingKey,
): WellBinding {
  const state = bindingState(tables, nodes, key);
  return {
    tables,
    bound: state.state === 'one' ? state.ref : null,
    bind: (ref) =>
      void run(
        bindCommand(
          nodes.map((node) => node.id),
          key,
          ref,
        ),
      ),
  };
}

/** The keys whose menu lists a table of whole styles, and the message of an empty menu. */
const STYLE_ROWS = {
  textStyle: { options: textStyleOptions, empty: 'styles.text.none' },
  effectStyle: { options: effectStyleOptions, empty: 'styles.effect.none' },
  gridStyle: { options: gridStyleOptions, empty: 'styles.grid.none' },
} as const;

/**
 * The binding chip and the Style or bind menu of one row (U2, U3) over `nodes`, the nodes
 * the row writes. A paint row offers Create style from `paint` when it has one, and the text,
 * effect and grid style rows (V81-U1, V88-U1, V138-C-U1) from `create`, the command that makes the
 * style; the first two offer `Update a style` from `update` (V88-U3).
 */
export function RowBinding({
  binder,
  nodes,
  bindingKey,
  label,
  testId,
  buttonTestId = `${testId}-bind`,
  paint,
  onLeaveTextEdit,
  create: createCommand = paint == null ? null : createStyleCommand(binder.tables, paint),
  update = null,
  disabled = false,
  chip = true,
}: {
  binder: Binder;
  nodes: readonly NodeV8[];
  bindingKey: BindingKey;
  label: string;
  testId: string;
  buttonTestId?: string;
  paint?: Paint | null;
  onLeaveTextEdit?: () => void;
  create?: Command | null;
  update?: StyleUpdate | null;
  disabled?: boolean;
  /** Whether the chip stands before the button; false where the caller places it. */
  chip?: boolean;
}) {
  const t = useMessages();
  const messages = useMessageTable();
  const { tables, run } = binder;
  const ids = nodes.map((node) => node.id);
  const state = bindingState(tables, nodes, bindingKey, messages);
  const styleRow =
    bindingKey === 'textStyle' || bindingKey === 'effectStyle' || bindingKey === 'gridStyle'
      ? STYLE_ROWS[bindingKey]
      : null;
  const options = styleRow
    ? styleRow.options(tables, messages)
    : paint !== undefined
      ? paintOptions(tables)
      : variableOptions(tables, bindingKey, nodes, messages);
  const create =
    createCommand === null
      ? undefined
      : () => {
          // Two commands, two undo steps: the style's ID is known only once it exists. A first
          // undo drops the binding and keeps the style; a refused bind leaves the style. On a
          // mixed row the new style takes the first paint or typography and binds every node to it.
          const created = run(createCommand);
          const id = created.ids[0];
          if (created.ok && id !== undefined) run(bindCommand(ids, bindingKey, { style: id }));
        };
  return (
    <>
      {chip && <BindingChip testId={testId} state={state} />}
      <BindMenu
        label={label}
        testId={testId}
        buttonTestId={buttonTestId}
        options={options}
        {...(styleRow ? { empty: t(styleRow.empty) } : {})}
        bound={state.state !== 'none'}
        disabled={disabled || ids.length === 0}
        {...(onLeaveTextEdit === undefined ? {} : { onLeaveTextEdit })}
        bind={(ref) => void run(bindCommand(ids, bindingKey, ref))}
        {...(create === undefined ? {} : { create })}
        {...(update === null
          ? {}
          : {
              update: {
                heading: update.heading,
                choose: (ref) => {
                  if ('style' in ref) void run(update.command(ref.style));
                },
              },
            })}
      />
    </>
  );
}
