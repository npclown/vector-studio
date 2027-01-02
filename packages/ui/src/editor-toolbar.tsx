import {
  placeImagesFromPicker,
  subscribeCopyAsNotices,
  subscribeImageNotices,
  useEditor,
  useEditorCommands,
  useEditorQuery,
  useEditorSelector,
  useHistory,
  useNode,
  useSelection,
  useTool,
  useViewport,
  type BooleanOp,
  type Command,
  type CommandResult,
  type CopyAsNotice,
  type EditorSnapshot,
  type ImageNotice,
} from '@vector-studio/react';
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { anyInBoolean, booleanCommand, booleanNotice, booleanTarget } from './boolean-model.js';
import { componentNotice } from './component-model.js';
import {
  actionName,
  actionShortcut,
  actionTitle,
  copyAsNoticeText,
  imageNoticeText,
  macKeymap,
  nextMenuIndex,
  placeImageTitle,
  polygonSidesCommit,
  polygonSidesStep,
  shortcutFor,
  toolTitle,
  withShortcut,
  zoomPercent,
  editorToolbarTools,
} from './editor-toolbar-model.js';
import { Icon, hasIcon } from './icons.js';
import { useMessageTable, useMessages } from './locale.js';
import type { MessageKey } from './messages.js';
import {
  editActions,
  runAction,
  symbolActions,
  toolButtons,
  zoomActions,
  type ActionButton,
} from './toolbar-model.js';

// V-25 (editor UI usability, slice 1): a one-row icon toolbar and a zoom menu for a full-window
// editor. Same commands, enable rules and test IDs as the M8 toolbar rows (toolbar-model.ts);
// each button names itself (`aria-label`) and shows its keymap shortcut in its tooltip. The
// components carry `vs-*` class names and no colours, so a host styles them.

const EXTENSIONS = { type: 'extensions' } as const;
const PATH_OVERLAY = { type: 'pathOverlay' } as const;
const KEYMAP = { type: 'keymap' } as const;

/** The zoom menu's items, its checked ones (V155-H5) included. */
const MENU_ITEMS = '[role="menuitem"], [role="menuitemcheckbox"]';

const ROW = { display: 'flex', alignItems: 'center', gap: 2 } as const;

const BOOLEAN_BUTTONS: readonly (readonly [BooleanOp, MessageKey])[] = [
  ['union', 'toolbar.union'],
  ['subtract', 'toolbar.subtract'],
  ['intersect', 'toolbar.intersect'],
  ['exclude', 'toolbar.exclude'],
];

/** The action buttons in their groups, by test ID. */
const ACTION_GROUPS: readonly (readonly [MessageKey, readonly string[]])[] = [
  ['toolbar.history', ['undo', 'redo']],
  ['toolbar.grouping', ['group', 'ungroup', 'mask']],
  ['toolbar.components', ['create-symbol', 'create-instance', 'detach']],
  ['toolbar.edit', ['toggle-closed', 'delete']],
];

const selectedTypes = (snapshot: EditorSnapshot): readonly string[] =>
  snapshot.selection.map((id) => snapshot.document.nodes[id]?.type ?? '');
/** V175-L2. */
const selectsSources = ({ document, selection }: EditorSnapshot): boolean =>
  anyInBoolean(document, selection);
const sameTypes = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((type, index) => type === b[index]);

/** How long a refusal and the image notice show. */
const NOTICE_MS = 4000;

type Refused = Extract<CommandResult, { ok: false }>;

/** The last command's refusal text; it clears after `NOTICE_MS`, a repeat restarting the time (V-46). */
function useRefusal(): [string | null, (result: CommandResult | null) => void] {
  const messages = useMessageTable();
  const [refused, setRefused] = useState<Refused | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [
    refused === null
      ? null
      : (booleanNotice(refused, messages) ?? componentNotice(refused, messages) ?? refused.code),
    (result) => {
      clearTimeout(timer.current);
      const next = result === null || result.ok ? null : result;
      setRefused(next);
      if (next !== null) timer.current = setTimeout(() => setRefused(null), NOTICE_MS);
    },
  ];
}

/** `#RRGGBB` of a picked colour's straight channels (V-39 contract, V39-U1). */
export function pickedHex(color: Readonly<{ r: number; g: number; b: number }>): string {
  const byte = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${byte(color.r)}${byte(color.g)}${byte(color.b)}`.toUpperCase();
}

const pickedOf = (snapshot: EditorSnapshot) => snapshot.pickedColor;

/**
 * V39-U1: an eyedropper pick with nothing selected copies `#RRGGBB` (best effort) and shows
 * `Copied #RRGGBB` for 2 s. Each pick is a new snapshot value, so picking one colour twice
 * shows the notice again.
 */
function usePickNotice(): string | null {
  const editor = useEditor();
  const picked = useEditorSelector(pickedOf);
  const first = useRef(picked);
  const t = useMessages();
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (picked === null || picked === first.current) return;
    // The eyedropper keeps the selection, so the current one is the one it applied to.
    if (editor.getSnapshot().selection.length > 0) return;
    const hex = pickedHex(picked);
    const clipboard = (globalThis as { navigator?: Navigator }).navigator?.clipboard;
    clipboard?.writeText(hex).catch(() => {});
    setCopied(hex);
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [editor, picked]);
  return copied === null ? null : t('notice.colourCopied', { colour: copied });
}

/**
 * V32-H2: files a paste, drop or the Place image picker skipped show `Skipped: <names>`
 * (`editor.image-unsupported-file`) for 4 s.
 */
function useImageNotice(): string | null {
  const editor = useEditor();
  const messages = useMessageTable();
  const [notice, setNotice] = useState<ImageNotice | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeImageNotices(editor, (value) => {
      setNotice(value);
      clearTimeout(timer);
      timer = setTimeout(() => setNotice(null), NOTICE_MS);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [editor]);
  return notice === null ? null : imageNoticeText(notice.files, notice.reason, messages);
}

/**
 * V104-N1: the outcome of a copy as PNG or SVG, from the menus or the canvas's key, for 4 s;
 * `copied` tells whether it is a success (a notice) or not (shown as a refusal).
 */
function useCopyAsNotice(): Readonly<{ text: string; copied: boolean }> | null {
  const editor = useEditor();
  const messages = useMessageTable();
  const [notice, setNotice] = useState<CopyAsNotice | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeCopyAsNotices(editor, (value) => {
      setNotice(value);
      clearTimeout(timer);
      timer = setTimeout(() => setNotice(null), NOTICE_MS);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [editor]);
  return notice === null
    ? null
    : { text: copyAsNoticeText(notice, messages), copied: notice.outcome === 'copied' };
}

function IconButton({
  testId,
  name,
  icon,
  pressed,
  disabled,
  onClick,
}: Readonly<{
  testId: string;
  name: string;
  icon: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}>) {
  return (
    <button
      type="button"
      className="vs-icon-button"
      data-testid={testId}
      aria-label={name}
      title={name}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {hasIcon(icon) ? <Icon name={icon} /> : <span className="vs-icon-text">{icon}</span>}
    </button>
  );
}

const Divider = () => <span aria-hidden className="vs-divider" />;

/** Props of `EditorToolbar` (V-25). */
export type EditorToolbarProps = Readonly<{
  /** Host controls placed after the toolbar's own, inside it. */
  children?: ReactNode;
}>;

/**
 * The icon toolbar (V-25): the built-in and extension tools (`tool-<id>`, the active one
 * pressed), then undo and redo, group, ungroup and mask, component, instance and detach, toggle
 * closed and delete, and the four booleans (`boolean-<op>`, E41-U3b, enabled for a selection
 * that qualifies), with the M8 rows' commands, enable rules and test IDs. Each button's
 * tooltip names it and its shortcut from the `keymap` query. A refused command shows its code
 * (`toolbar-refusal`) for 4 s, and the outcome of a copy as PNG or SVG shows as
 * `copy-as-notice` for 4 s (V104-N1). Its notices share one `vs-notices` element, present only while
 * there is one, so a host can place them outside the row (V-46). Host controls follow as `children`.
 */
export function EditorToolbar({ children }: EditorToolbarProps) {
  const editor = useEditor();
  const execute = useEditorCommands();
  const tool = useTool();
  const history = useHistory();
  const selection = useSelection();
  const first = useNode(selection[0] ?? '');
  const types = useEditorSelector(selectedTypes, sameTypes);
  const pathOverlay = useEditorQuery(PATH_OVERLAY);
  const sources = useEditorSelector(selectsSources);
  const extensions = useEditorQuery(EXTENSIONS);
  const keymap = useEditorQuery(KEYMAP);
  const [refusal, show] = useRefusal();
  const t = useMessages();
  const messages = useMessageTable();
  const picked = usePickNotice();
  const imageNotice = useImageNotice();
  const copyNotice = useCopyAsNotice();
  const edits = editActions({ selection, history, first, pathOverlay, sources });
  const byId = new Map(
    [...edits, ...symbolActions(selection, types, messages, sources)].map((button) => [
      button.testId,
      button,
    ]),
  );
  const tools = editorToolbarTools(extensions);
  const run = (button: ActionButton) => show(runAction(execute, button));
  // E41-U3b, V129-L4: the four booleans, enabled when the selection qualifies or is one boolean.
  // The one boolean's operation, `create` for shapes to combine, null for neither: a value that
  // stays the same while a drag changes the document.
  const booleans = useEditorSelector(({ document, selection: ids }) => {
    const target = booleanTarget(document, ids);
    return target?.type === 'change' ? target.op : (target?.type ?? null);
  });
  return (
    <div role="toolbar" aria-label={t('toolbar.tools')} className="vs-toolbar" style={ROW}>
      <span role="group" aria-label={t('toolbar.tool')} style={ROW}>
        {toolButtons(tools, tool).map((button, index) => (
          <IconButton
            key={button.testId}
            testId={button.testId}
            // The tool ID, not `button.label`: the M8 row shortens a label (V62-E1).
            name={toolTitle(tools[index]!, keymap, messages)}
            icon={tools[index]!}
            pressed={button.pressed}
            onClick={() => show(execute(button.command))}
          />
        ))}
      </span>
      {tool === 'polygon' ? <PolygonSidesField onResult={show} /> : null}
      {ACTION_GROUPS.map(([label, ids]) => (
        <span key={label} role="group" aria-label={t(label)} style={ROW}>
          <Divider />
          {ids.map((id) => {
            const button = byId.get(id)!;
            return (
              <IconButton
                key={id}
                testId={id}
                name={actionTitle(id, keymap, messages)}
                icon={id}
                disabled={button.disabled}
                onClick={() => run(button)}
              />
            );
          })}
        </span>
      ))}
      <span role="group" aria-label={t('toolbar.boolean')} style={ROW}>
        <Divider />
        {BOOLEAN_BUTTONS.map(([op, label]) => (
          <IconButton
            key={op}
            testId={`boolean-${op}`}
            name={withShortcut(t(label), shortcutFor(keymap, 'boolean', { op }))}
            icon={`boolean-${op}`}
            {...(booleans === null || booleans === 'create' ? {} : { pressed: booleans === op })}
            disabled={booleans === null}
            onClick={() => {
              const target = booleanTarget(editor.getSnapshot().document, selection);
              if (target !== null) show(execute(booleanCommand(target, selection, op)));
            }}
          />
        ))}
      </span>
      <span role="group" aria-label={t('toolbar.image')} style={ROW}>
        <Divider />
        <IconButton
          testId="place-image"
          name={placeImageTitle(macKeymap(keymap), messages)}
          icon="place-image"
          // The picker opens from this click (the user activation), then the files are placed.
          onClick={() => {
            void placeImagesFromPicker(editor).then(
              (outcome) => show(outcome === null ? null : outcome.result),
              () => undefined,
            );
          }}
        />
      </span>
      {children}
      {imageNotice === null && copyNotice === null && picked === null && refusal === null ? null : (
        <div className="vs-notices">
          {copyNotice === null ? null : (
            <output
              role="status"
              className={copyNotice.copied ? 'vs-notice' : 'vs-refusal'}
              data-testid="copy-as-notice"
              data-outcome={copyNotice.copied ? 'copied' : 'not-copied'}
            >
              {copyNotice.text}
            </output>
          )}
          {imageNotice === null ? null : (
            <output role="status" className="vs-refusal" data-testid="image-notice">
              {imageNotice}
            </output>
          )}
          {picked === null ? null : (
            <output role="status" className="vs-notice" data-testid="eyedropper-notice">
              {picked}
            </output>
          )}
          {refusal === null ? null : (
            <output role="status" className="vs-refusal" data-testid="toolbar-refusal">
              {refusal}
            </output>
          )}
        </div>
      )}
    </div>
  );
}

const polygonSidesOf = (snapshot: EditorSnapshot): number => snapshot.polygonSides;

/**
 * V-40: the polygon tool's side count (`polygon-sides`, 3 to 60), shown while the polygon tool is
 * active. Typed text applies on Enter or blur (Escape reverts it); ArrowUp and ArrowDown step the
 * count at once. A value outside the range or not a whole number is refused by `setPolygonSides`
 * (the refusal shows), and the field shows the session's count again.
 */
function PolygonSidesField({ onResult }: Readonly<{ onResult: (result: CommandResult) => void }>) {
  const execute = useEditorCommands();
  const sides = useEditorSelector(polygonSidesOf);
  const [draft, setDraft] = useState<string | null>(null);
  const t = useMessages();
  const commit = () => {
    const value = polygonSidesCommit(draft, sides);
    setDraft(null);
    if (value !== null) onResult(execute({ type: 'setPolygonSides', sides: value }));
  };
  return (
    <span role="group" aria-label={t('toolbar.polygon')} style={ROW}>
      <Divider />
      <label className="vs-polygon-sides" style={ROW}>
        {t('toolbar.sides')}
        <input
          data-testid="polygon-sides"
          type="number"
          min={3}
          max={60}
          step={1}
          value={draft ?? String(sides)}
          style={{ width: '3.5em' }}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit();
            if (event.key === 'Escape') setDraft(null);
            // ArrowUp and ArrowDown step the session count by one at once (within 3 to 60).
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              const next = polygonSidesStep(sides, event.key);
              setDraft(null);
              if (next !== null) onResult(execute({ type: 'setPolygonSides', sides: next }));
            }
          }}
        />
      </label>
    </span>
  );
}

/** The items of the zoom menu; `onPick` gets what the picked one's command answered. */
export function ZoomMenuItems({
  view,
  onPick,
}: Readonly<{ view: boolean; onPick: (result: CommandResult | null) => void }>) {
  const execute = useEditorCommands();
  const selection = useSelection();
  const keymap = useEditorQuery(KEYMAP);
  const t = useMessages();
  const messages = useMessageTable();
  const outlines = useEditorSelector((snapshot) => snapshot.outlineView);
  const pixelGrid = useEditorSelector((snapshot) => snapshot.pixelGridVisible);
  /** The column of the check marks, which every item leaves free so that the names line up. */
  const mark = (checked: boolean) => (
    <span aria-hidden style={{ display: 'inline-block', width: 16 }}>
      {checked ? '✓' : ''}
    </span>
  );
  const checkbox = (
    testId: string,
    label: string,
    action: string,
    checked: boolean,
    command: Command,
  ) => (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={checked}
      className="vs-menu-item"
      data-testid={testId}
      tabIndex={-1}
      onClick={() => onPick(execute(command))}
    >
      <span>
        {mark(checked)}
        {label}
      </span>
      <span className="vs-menu-shortcut">{shortcutFor(keymap, action) ?? ''}</span>
    </button>
  );
  return (
    <>
      {zoomActions(selection.length).map((button) => (
        <button
          key={button.testId}
          type="button"
          role="menuitem"
          className="vs-menu-item"
          data-testid={button.testId}
          tabIndex={-1}
          disabled={button.disabled}
          onClick={() => onPick(runAction(execute, button))}
        >
          <span>
            {view && mark(false)}
            {actionName(button.testId, messages)}
          </span>
          <span className="vs-menu-shortcut">{actionShortcut(button.testId, keymap) ?? ''}</span>
        </button>
      ))}
      {view && (
        <>
          <div role="separator" className="vs-menu-separator" />
          {checkbox('view-outlines', t('zoom.outlines'), 'toggleOutlineView', outlines, {
            type: 'setOutlineView',
            enabled: !outlines,
          })}
          {checkbox('view-pixel-grid', t('zoom.pixelGrid'), 'togglePixelGrid', pixelGrid, {
            type: 'setPixelGridVisible',
            visible: !pixelGrid,
          })}
        </>
      )}
    </>
  );
}

/**
 * The zoom menu (V-25): a button with the zoom as a whole percentage (`zoom`, `data-zoom` the
 * exact value) that opens a menu of zoom in, zoom out, fit, selection and 100% (the M8 row 2
 * commands and test IDs), each with its shortcut. It follows the menu button pattern: opening
 * (click, or ArrowDown on the button) focuses the first enabled item, ArrowUp, ArrowDown, Home
 * and End move between enabled items, Escape or a pick closes it with focus back on the button,
 * and Tab or a press outside closes it.
 * With `view` (V155-H5) the menu ends with two checked items, Outlines and Pixel grid, which
 * change `outlineView` and `pixelGridVisible`; the host draws both.
 * A refused command shows its code (`zoom-refusal`) for 4 s, beside the `vs-zoom` element.
 */
export function ZoomMenu({ view = false }: Readonly<{ view?: boolean }> = {}) {
  const zoom = useViewport().zoom;
  const selection = useSelection();
  const [open, setOpen] = useState(false);
  const [refusal, show] = useRefusal();
  const t = useMessages();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const buttons = zoomActions(selection.length);
  /** Which items of the menu are enabled, in its order. */
  const enabled = [...buttons.map((button) => !button.disabled), ...(view ? [true, true] : [])];
  /** Closes the menu; `refocus` returns focus to its button (Escape, a pick). */
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const focusItem = (index: number) => {
    const items = menu.current?.querySelectorAll<HTMLButtonElement>(MENU_ITEMS);
    items?.[index]?.focus();
  };
  // On open, focus moves to the first enabled item (the WAI-ARIA menu button pattern).
  useEffect(() => {
    if (!open) return;
    const first = nextMenuIndex(enabled, -1, 'ArrowDown');
    if (first !== null) focusItem(first);
    // Only on opening; the items' enable state is read again on each key press.
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      close(event.key === 'Escape');
      return;
    }
    const items = [...(menu.current?.querySelectorAll(MENU_ITEMS) ?? [])];
    const current = items.indexOf(document.activeElement as Element);
    const next = nextMenuIndex(enabled, current, event.key);
    if (next === null) return;
    event.preventDefault();
    focusItem(next);
  };
  return (
    <>
      <div ref={root} className="vs-zoom" style={{ position: 'relative' }}>
        <button
          ref={trigger}
          type="button"
          className="vs-zoom-button"
          data-testid="zoom"
          data-zoom={zoom}
          aria-haspopup="menu"
          aria-expanded={open}
          title={t('zoom.title')}
          onClick={() => setOpen((value) => !value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && !open) {
              event.preventDefault();
              setOpen(true);
            }
          }}
        >
          {zoomPercent(zoom)}
          <span aria-hidden className="vs-caret">
            ▾
          </span>
        </button>
        {open ? (
          <div
            ref={menu}
            role="menu"
            aria-label={t('toolbar.zoom')}
            className="vs-menu"
            onKeyDown={onMenuKeyDown}
            style={{ position: 'absolute', right: 0, zIndex: 10 }}
          >
            <ZoomMenuItems
              view={view}
              onPick={(result) => {
                show(result);
                close(true);
              }}
            />
          </div>
        ) : null}
      </div>
      {refusal === null ? null : (
        <output role="status" className="vs-refusal" data-testid="zoom-refusal">
          {refusal}
        </output>
      )}
    </>
  );
}
