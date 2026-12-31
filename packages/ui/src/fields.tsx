import {
  createContext,
  useContext,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

import { useFieldKeys, type useControlKeys } from './field-keys.js';
import { useNameDrag } from './label-drag.js';
import { useMessages } from './locale.js';
import { readNumberText, ruleText, stepNumber, type NumberRule } from './number-input.js';
import { inTextEditFocus } from './text-edit-focus.js';

// MVP M8 contract, section 7 (M8-U5): the field controls of the property panel, moved with the M4
// appearance panel (M4 contract, section 8) and shared by its sections. A text field commits on
// Enter and on blur; when `commit` returns false (input that cannot be a value, or a refused
// command) the field is marked `aria-invalid`. A mixed value shows as "mixed".

/**
 * V-62 contract, V62-N3: true inside the Appearance aside, whose fields keep the markup and option
 * text they had before V-62 (`?bench=1` measures it, M8-N5).
 */
export const PlainFields = createContext(false);

/**
 * V-141: what the fields below edit, such as the selected nodes. `TextField` and `FontField` add it to
 * their own `identity`, so a field needs none to drop a refused text when another layer is selected.
 */
export const FieldOwner = createContext('');

/** The least width of a captioned field in px: two fit a line of the studio's 280 px column. */
const FIELD_WIDTH = 96;
/** The least width of a captioned field in a row of three or more. */
export const NARROW_FIELD = 56;

/** `Row`'s style, for a row that is also a named group. */
export const ROW_STYLE = {
  display: 'flex',
  gap: 4,
  alignItems: 'center',
  flexWrap: 'wrap',
} as const;
/** `ROW_STYLE` for a group with captioned fields (V62-N1). */
export const FIELDS_STYLE = { ...ROW_STYLE, alignItems: 'flex-end', marginBottom: 8 } as const;
/** A grid of two fields to a line, a cell with its short name or mark, and the cell's field. */
export const GRID_STYLE = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 6,
  alignItems: 'center',
} as const;
export const GRID_CELL = { display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 } as const;
export const GRID_INPUT = { width: '100%', minWidth: 0, boxSizing: 'border-box' } as const;
/** A menu that fills the width under its name. */
export const MENU_STYLE = { width: '100%', minWidth: 0 } as const;

/** The width of a name beside its field, so the fields of the section "Layer" line up (V146-R3). */
const BESIDE_WIDTH = 62;

/** A captioned control's own style: it fills the width its caption's box gets. */
const FILL = { width: '100%', minWidth: 0, boxSizing: 'border-box' } as const;

/** A caption stays on one line; one that the document names (V122-U5) is cut short. */
const CAPTION_STYLE = {
  fontSize: 11,
  opacity: 0.7,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
} as const;

/**
 * V62-N1: a control with its short visible name above it, or beside it (V146-R3). The control keeps
 * its own `aria-label`, which contains the name, so the name is hidden from assistive technology. A
 * press on the name keeps focus where it is until the click moves it to the control: a blur first
 * would end text edit mode and lose its selection (M8-R4).
 */
export function Captioned({
  caption,
  width = FIELD_WIDTH,
  suffix,
  beside = false,
  children,
}: {
  caption: string | undefined;
  /** The least width in px, or `content` for the width of the name and the control. */
  width?: number | 'content';
  beside?: boolean;
  /** A unit after the control, such as `%`, or the button that shows and changes it (V-152). */
  suffix?: string | ReactElement;
  children: ReactNode;
}) {
  const plain = useContext(PlainFields);
  if (plain || caption === undefined) return children;
  return (
    <label
      style={{
        display: 'flex',
        ...(beside ? { alignItems: 'center', gap: 4 } : { flexDirection: 'column', gap: 2 }),
        flex: width === 'content' ? '1 1 auto' : `1 1 ${width}px`,
        minWidth: 0,
      }}
      onMouseDown={(event) => {
        if ((event.target as Element).closest('input, select') === null) event.preventDefault();
      }}
    >
      <span
        aria-hidden="true"
        data-caption=""
        style={beside ? { ...CAPTION_STYLE, width: BESIDE_WIDTH, flex: 'none' } : CAPTION_STYLE}
      >
        {caption}
      </span>
      {suffix === undefined ? (
        children
      ) : (
        <span
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            ...(beside ? { flex: 1, minWidth: 0 } : {}),
          }}
        >
          {children}
          {typeof suffix === 'string' ? <span aria-hidden="true">{suffix}</span> : suffix}
        </span>
      )}
    </label>
  );
}

/** A field's refusal takes the line under its row. */
const REFUSAL_STYLE = {
  order: 1,
  flex: '1 0 100%',
  margin: 0,
  color: 'var(--vs-danger, #c4302b)',
} as const;

/** V-152: how a field with several units reads its text. */
export type FieldReading = Readonly<{
  /** The document's value: a change of it, and not of the shown text, drops a typed text. */
  stored: string;
  /** The number of a typed text in the shown unit, or null. */
  read: (text: string) => number | null;
  /** Whether the text is in another unit; its number can then look like the shown one and differ. */
  foreign: (text: string) => boolean;
  /** Called after a typed text was accepted. */
  accepted?: (text: string) => void;
  /**
   * V161-H5: commits a text in another unit, which changes what is stored and not only the shown
   * number, and answers whether it was accepted; null for a text that `read` handles.
   */
  send?: (text: string) => boolean | null;
  /**
   * V161-H5: whether the change of `stored` from one value to another keeps the typed text, as that
   * of the unit button does.
   */
  keeps?: (from: string, to: string) => boolean;
}>;

/** A text field that commits its text on Enter and on blur; `commit` returns false when invalid. */
export function TextField({
  label,
  value,
  none,
  disabled = false,
  identity,
  commit,
  onLeaveTextEdit,
  inputStyle,
  caption,
  width,
  suffix,
  beside,
  number,
  testId,
  reading,
  refusal,
}: {
  label: string;
  /** V161-K6: a sentence under the field for a refused text, or null for none. */
  refusal?: (text: string) => string | null;
  /** The input's test ID. */
  testId?: string;
  /** V92-F1: the field holds a number: it takes calculations, and the arrow keys step it. */
  number?: NumberRule;
  /** With `number`: replaces V-92's reading of the text. */
  reading?: FieldReading;
  /** V62-N1: the visible name above the field, a part of `label`; none without it. */
  caption?: string;
  /** The least width of a captioned field, in px. */
  width?: number;
  /** The unit after a captioned field, or its button. */
  suffix?: string | ReactElement;
  /** Whether the visible name stands beside the field instead of above it. */
  beside?: boolean;
  /** The input's own style (V-25 slice 9: the transform grid's fields fill their cells). */
  inputStyle?: CSSProperties;
  /**
   * What the field edits beside the panel's `FieldOwner`, such as a style: a change of either
   * resets the draft and its invalid mark even when the shown value stays the same.
   */
  identity?: string;
  /** The shown text, or null when mixed. */
  value: string | null;
  /** V77-N1: what an empty field stands for, as its placeholder; the field is then not mixed. */
  none?: string;
  disabled?: boolean;
  commit: (text: string) => boolean;
  /**
   * MVP M8 contract, M8-R4: given for the text run fields, which then belong to the canvas's
   * text edit focus target (`data-text-edit-focus`, `@vector-studio/react`'s `EditorCanvas`), so
   * focusing one from the canvas keeps the text edit selection. Called after the blur's commit
   * when focus leaves for an element outside that target.
   */
  onLeaveTextEdit?: () => void;
}) {
  const t = useMessages();
  const shown = value ?? '';
  // The typed text, or null for the document's value: an update that clears it (V-150's drag does so
  // from an animation frame) is then right whether React applies it before or after a new value.
  const [typed, setTyped] = useState<string | null>(null);
  const draft = typed ?? shown;
  const [invalid, setInvalid] = useState(false);
  // A new document value replaces the draft (after a commit, an undo or a selection change). It
  // is adjusted during render (React's "previous render" state pattern), not in an effect: an
  // effect's update is a further commit per change, and a drag changes the transform fields on
  // every move, so with moves queued behind a busy main thread each input-driven commit left that
  // update pending and React stopped the chain with error #185 (M9-U1 pre-run).
  const owner = useContext(FieldOwner);
  const stored = reading?.stored ?? shown;
  const [source, setSource] = useState({ stored, identity, owner });
  if (source.stored !== stored || source.identity !== identity || source.owner !== owner) {
    const kept =
      source.identity === identity &&
      source.owner === owner &&
      reading?.keeps?.(source.stored, stored) === true;
    setSource({ stored, identity, owner });
    if (!kept) {
      setTyped(null);
      setInvalid(false);
    }
  }
  const send = () => {
    // V161-K6: a mixed field that was typed in and emptied again is an empty commit.
    const emptied = refusal !== undefined && value === null && typed === '';
    if (draft === shown && !emptied) {
      setTyped(null);
      setInvalid(false);
      return;
    }
    if (number === undefined || draft.trim() === '') {
      const ok = commit(draft);
      setInvalid(!ok);
      // The field shows what was stored, also where that is what it showed before (V164-U2).
      if (ok) setTyped(null);
    } else {
      const sent = reading?.send?.(draft) ?? null;
      if (sent !== null) {
        setInvalid(!sent);
        if (sent) setTyped(null);
      } else if (sendNumber(read(draft, number), reading?.foreign(draft))) {
        reading?.accepted?.(draft);
      }
    }
  };
  // V-92: the shown value, which a percentage and a step start from.
  const current = shown.trim() === '' || !Number.isFinite(Number(shown)) ? null : Number(shown);
  const read = (text: string, rule: NumberRule) =>
    reading === undefined ? readNumberText(text, current, rule.percent) : reading.read(text);
  /** Commits a value the draft gave; the field then shows the document's value again (V92-F7). */
  const sendNumber = (next: number | null, foreign = false) => {
    const ok = next !== null && ((!foreign && String(next) === shown) || commit(String(next)));
    setInvalid(!ok);
    if (ok) setTyped(null);
    return ok;
  };
  /** V92-F4: an arrow press; `steps` is negative for ArrowDown. */
  const step = (rule: NumberRule, steps: number) => {
    if (draft.trim() === '') return;
    const start = draft === shown ? current : read(draft, rule);
    if (start === null) {
      setInvalid(true);
      return;
    }
    const next = stepNumber(start, steps, rule);
    if (next !== null) sendNumber(next);
  };
  // V164-U1: a mixed field that was typed in and emptied again holds a text too.
  const mixed = value === null && none === undefined;
  const unaccepted = draft !== shown || invalid || (mixed && typed === '');
  const keys = useFieldKeys();
  const onChange = (text: string) => {
    // V164-U3: the document's own text again is no typed text, and has no mark.
    const back = text === shown;
    setTyped(back && !mixed ? null : text);
    if (back) setInvalid(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const drop = () => {
      setTyped(null);
      setInvalid(false);
    };
    if (keys.keyDown(event, { unaccepted, drop })) return;
    // V122-U5: the Enter that ends an input method's composition commits nothing; Safari marks it by
    // its key code alone.
    const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
    if (event.key === 'Enter' && !composing) send();
    const up = event.key === 'ArrowUp';
    if (number === undefined || (!up && event.key !== 'ArrowDown')) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    step(number, (up ? 1 : -1) * (event.shiftKey ? (number.shiftSteps ?? 10) : 1));
  };
  const onBlur = (event: FocusEvent<HTMLInputElement>) => {
    keys.blur();
    send();
    if (onLeaveTextEdit !== undefined && !inTextEditFocus(event.relatedTarget)) onLeaveTextEdit();
  };
  const plain = useContext(PlainFields);
  const input = useNameDrag(
    plain || disabled || number === undefined || current === null
      ? null
      : {
          start: current,
          rule: number,
          edit: commit,
          reset: () => setTyped(null),
          mark: setInvalid,
        },
    caption,
  );
  const field = (
    <input
      ref={input}
      type="text"
      data-testid={testId}
      aria-label={label}
      aria-invalid={invalid}
      data-number={number === undefined || plain ? undefined : ruleText(number)}
      data-mixed={mixed ? 'true' : undefined}
      placeholder={none ?? (value === null ? t('field.mixed') : undefined)}
      value={draft}
      disabled={disabled}
      size={8}
      style={inputStyle ?? (caption === undefined || plain ? undefined : FILL)}
      onChange={(event) => onChange(event.currentTarget.value)}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      data-text-edit-focus={onLeaveTextEdit === undefined ? undefined : ''}
    />
  );
  const captioned = (
    <Captioned
      caption={caption}
      {...(width === undefined ? {} : { width })}
      {...(suffix === undefined ? {} : { suffix })}
      {...(beside === undefined ? {} : { beside })}
    >
      {field}
    </Captioned>
  );
  const sentence = invalid ? (refusal?.(draft) ?? null) : null;
  if (sentence === null) return captioned;
  return (
    <>
      {captioned}
      <p role="status" style={REFUSAL_STYLE}>
        {sentence}
      </p>
    </>
  );
}

/** A select; a mixed value shows a disabled "mixed" option. */
export function Choice<T extends string>({
  label,
  value,
  none,
  options,
  groups = [],
  disabled = false,
  format,
  names,
  caption,
  width,
  onChange,
  onLeaveTextEdit,
  testId,
}: {
  label: string;
  /** The menu's test ID. */
  testId?: string;
  value: T | null;
  /** What no value stands for, as a disabled option in place of "mixed". */
  none?: string;
  options: readonly T[];
  /** V171-V2: more options under a name each, after `options`; a group without any is left out. */
  groups?: readonly Readonly<{ label: string; options: readonly T[] }>[];
  disabled?: boolean;
  /** The text of an option; default the value itself. */
  format?: (value: T) => string;
  /** V62-N2: the options' words, which replace `format` except in the Appearance aside. */
  names?: Readonly<Record<T, string>>;
  /** V62-N1: the visible name above the menu, a part of `label`; none without it. */
  caption?: string;
  /**
   * The least width of a captioned menu, in px; `content` for that of its chosen option, so the menu
   * takes a new line only where that option would be cut (V146-R6).
   */
  width?: number | 'content';
  onChange: (value: T) => void;
  /** As `TextField`'s (M8-R4), for a menu of the text run fields. */
  onLeaveTextEdit?: () => void;
}) {
  const plain = useContext(PlainFields);
  const t = useMessages();
  const text = (option: T) =>
    names !== undefined && !plain ? names[option] : format === undefined ? option : format(option);
  const items = (list: readonly T[]) =>
    list.map((option) => (
      <option key={option} value={option}>
        {text(option)}
      </option>
    ));
  return (
    <Captioned caption={caption} {...(width === undefined ? {} : { width })}>
      <select
        aria-label={label}
        data-testid={testId}
        data-mixed={value === null && none === undefined ? 'true' : undefined}
        value={value ?? ''}
        disabled={disabled}
        style={
          caption === undefined || plain
            ? undefined
            : width === 'content'
              ? { ...FILL, fieldSizing: 'content' }
              : FILL
        }
        onChange={(event) => onChange(event.currentTarget.value as T)}
        onBlur={(event) => {
          if (onLeaveTextEdit !== undefined && !inTextEditFocus(event.relatedTarget)) {
            onLeaveTextEdit();
          }
        }}
        data-text-edit-focus={onLeaveTextEdit === undefined ? undefined : ''}
      >
        {value === null && (
          <option value="" disabled>
            {none ?? t('field.mixed')}
          </option>
        )}
        {items(options)}
        {groups.map(
          (group) =>
            group.options.length > 0 && (
              <optgroup key={group.label} label={group.label}>
                {items(group.options)}
              </optgroup>
            ),
        )}
      </select>
    </Captioned>
  );
}

/**
 * A titled group of the property panel. `named` is for a legend that holds a name of the document,
 * which wraps anywhere, so that a long one does not widen the panel (V171-A15).
 */
export const Section = ({
  legend,
  named = false,
  keys,
  children,
}: {
  legend: string;
  named?: boolean;
  /** V173-K2: for a section that is a panel's root. */
  keys?: ReturnType<typeof useControlKeys>;
  children: ReactNode;
}) => (
  <fieldset {...keys}>
    <legend style={named ? { overflowWrap: 'anywhere' } : undefined}>{legend}</legend>
    {children}
  </fieldset>
);

/**
 * V-146 contract, section 4: controls at the right end of the line that holds a section's legend.
 * It directly follows the legend, so the group's name stays; its background covers the section's
 * top rule, as the legend interrupts it.
 */
export const HeadingLine = ({ children, testId }: { children: ReactNode; testId?: string }) => (
  <div style={{ position: 'relative' }} data-testid={testId}>
    <div
      data-heading-line=""
      style={{
        position: 'absolute',
        right: 0,
        bottom: 4,
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        paddingLeft: 4,
        background: 'var(--vs-bg, #fff)',
      }}
    >
      {children}
    </div>
  </div>
);

/** A colour's text field and its picker, which stay on one line (V-62). */
export const ColourPair = ({ children }: { children: ReactNode }) => (
  <span style={{ display: 'flex', gap: 4, alignItems: 'flex-end', flex: '1 1 140px', minWidth: 0 }}>
    {children}
  </span>
);

/** Buttons that stay on one line when their row wraps (V-62). */
export const ButtonGroup = ({ children }: { children: ReactNode }) =>
  useContext(PlainFields) ? children : <span style={{ display: 'flex', gap: 4 }}>{children}</span>;

/**
 * A row of controls; `end` lines its other controls up with captioned fields (V62-N1), `beside`
 * with fields whose names stand beside them (V146-R3).
 */
export const Row = ({
  children,
  end = false,
  beside = false,
}: {
  children: ReactNode;
  end?: boolean;
  beside?: boolean;
}) => {
  const plain = useContext(PlainFields);
  return (
    <div
      style={{
        display: 'flex',
        gap: 4,
        alignItems: end && !plain ? 'flex-end' : 'center',
        flexWrap: 'wrap',
        ...((end || beside) && !plain ? { rowGap: 6, margin: '6px 0' } : {}),
      }}
    >
      {children}
    </div>
  );
};
