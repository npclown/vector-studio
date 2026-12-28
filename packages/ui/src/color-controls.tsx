import { useContext, useEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import { PANEL_SWATCHES } from './appearance-model.js';
import { useScreenPick } from './colour-picker.js';
import { FieldOwner, PlainFields } from './fields.js';
import { Icon } from './icons.js';
import { useOpenPicker } from './picker-host.js';
import { inTextEditFocus, type TextEditFocus } from './text-edit-focus.js';

// V-25 colour controls, shared by the appearance panel's solid paints (slice 3) and the text
// section's run colour (slice 5): the browser colour picker and the one-click swatches.

/**
 * The attributes of a button in the canvas's text edit focus target: a press keeps the canvas's
 * focus and with it the selection, and `onLeave` runs when focus leaves the target.
 */
export const textEditButton = (onLeave: () => void) => ({
  'data-text-edit-focus': '',
  onMouseDown: (event: MouseEvent<HTMLButtonElement>) => {
    // A focused field takes the blur, which commits what was typed in it.
    if (!(event.currentTarget.ownerDocument.activeElement instanceof HTMLInputElement)) {
      event.preventDefault();
    }
  },
  onBlur: (event: FocusEvent<HTMLButtonElement>) => {
    if (!inTextEditFocus(event.relatedTarget)) onLeave();
  },
});

type ColorWellProps = Readonly<{
  label: string;
  testId: string;
  /** `#rrggbb`, or null without a single colour (mixed, none, a gradient or an image). */
  value: string | null;
  /**
   * V149-P6: what the well writes to beside the panel's `FieldOwner` and the test ID, such as a
   * style's ID or a fill's place among the fills. An open picker closes when it changes.
   */
  target?: string;
  disabled?: boolean;
  textEdit?: TextEditFocus;
  /** Called before a picker opens and before each of its writes, to capture its target. */
  onOpen?: () => void;
  commit: (hex: string) => boolean;
}>;

/**
 * The square beside a colour field, which shows the colour and opens a picker, and the screen
 * eyedropper button. The picker is the editor's own (V-149) except in the Appearance aside, which
 * keeps the browser's.
 */
export function ColorWell(props: ColorWellProps) {
  const plain = useContext(PlainFields);
  return (
    <>
      {plain ? <BrowserWell {...props} /> : <PickerWell {...props} />}
      <ScreenPickButton {...props} />
    </>
  );
}

/** V149-P1: the button that opens the editor's own colour picker. */
function PickerWell({
  label,
  testId,
  value,
  target = '',
  disabled = false,
  textEdit,
  onOpen,
  commit,
}: ColorWellProps) {
  const button = useRef<HTMLButtonElement>(null);
  const owner = useContext(FieldOwner);
  const { open, toggle } = useOpenPicker({
    key: JSON.stringify([owner, testId, target]),
    label,
    testId,
    value,
    disabled,
    textEdit,
    button,
    commit: (hex) => {
      onOpen?.();
      return commit(hex);
    },
  });
  return (
    <button
      ref={button}
      type="button"
      className="vs-colour-well"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-description={value ?? 'No single colour'}
      title={label}
      data-testid={testId}
      disabled={disabled}
      onClick={toggle}
      onBlur={(event: FocusEvent<HTMLButtonElement>) => {
        if (textEdit !== undefined && !inTextEditFocus(event.relatedTarget)) textEdit.onLeave();
      }}
      data-text-edit-focus={textEdit === undefined ? undefined : ''}
      style={{
        position: 'relative',
        flex: 'none',
        boxSizing: 'border-box',
        width: 28,
        height: 24,
        padding: 0,
        // Dimmed as a whole, with its cover.
        opacity: value === null && disabled ? 0.4 : 1,
      }}
    >
      {value === null ? (
        <span aria-hidden="true" data-testid={`${testId}-none`} style={COVER} />
      ) : (
        <span aria-hidden="true" style={{ ...WELL, background: value }} />
      )}
    </button>
  );
}

/**
 * The browser's colour picker. It shows the colour live while it is open but commits once, on the
 * input's native `change` (the picker closes or the choice is confirmed), so one pick is one
 * command and one undo step (M4-Q13 (a): no live preview in the document). Without a single colour
 * it shows black. A new document value drops the shown draft, but the pick itself (`pending`)
 * still commits when `change` comes.
 */
function BrowserWell({
  label,
  testId,
  value,
  disabled = false,
  textEdit,
  onOpen,
  commit,
}: ColorWellProps) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  // Review r2: the pick is kept apart from the shown value. Closing Chrome's popup by a click
  // outside it queues `change` after that click, whose blur or caret move can change `value`
  // first, and React then writes the new value into the element; so the last `input` value is
  // kept in `pending` and compared with the value shown when the picker opened.
  const pending = useRef<string | null>(null);
  const opened = useRef<string | null>(value);
  // Focus starts a pick; a click (which also reopens a focused picker by keyboard) only
  // records the target again, so a click on the picker that closes its popup keeps the pick.
  const focus = () => {
    opened.current = value;
    pending.current = null;
    onOpen?.();
  };
  const click = () => {
    if (pending.current === null) opened.current = value;
    onOpen?.();
  };
  // Between picks the opening value follows the document (an undo, another selection).
  useEffect(() => {
    if (pending.current === null) opened.current = value;
  }, [value]);
  useEffect(() => {
    const element = input.current;
    if (element === null) return;
    // React's onChange follows every `input` event while the picker is open; the native
    // `change` fires once, when the choice is made.
    const onChange = () => {
      // Only a value the user picked commits: a popup closed without a pick may still fire
      // `change` with the value React wrote in meanwhile (review r3).
      const hex = pending.current;
      pending.current = null;
      setDraft(null);
      if (hex !== null && hex !== opened.current) {
        opened.current = hex;
        void latest.current(hex);
      }
    };
    element.addEventListener('change', onChange);
    return () => element.removeEventListener('change', onChange);
  }, []);
  const [source, setSource] = useState(value);
  if (source !== value) {
    setSource(value);
    setDraft(null);
  }
  return (
    <input
      ref={input}
      type="color"
      aria-label={label}
      data-testid={testId}
      title={label}
      disabled={disabled}
      value={draft ?? value ?? '#000000'}
      onChange={(event) => {
        pending.current = event.target.value;
        setDraft(event.target.value);
      }}
      onFocus={focus}
      onClick={click}
      onBlur={(event: FocusEvent<HTMLInputElement>) => {
        if (textEdit !== undefined && !inTextEditFocus(event.relatedTarget)) textEdit.onLeave();
      }}
      data-text-edit-focus={textEdit === undefined ? undefined : ''}
      style={{ width: 28, height: 24, padding: 0, border: 'none', background: 'none' }}
    />
  );
}

/**
 * V39-U1: the browser's screen eyedropper, where it has one (Chromium). A pick that resolves after
 * the well unmounts still commits to the target `onOpen` captured.
 */
function ScreenPickButton({
  label,
  testId,
  disabled = false,
  textEdit,
  onOpen,
  commit,
}: ColorWellProps) {
  const pick = useScreenPick();
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  if (pick === null) return null;
  return (
    <button
      type="button"
      className="vs-icon-button"
      aria-label={`${label}: pick from screen`}
      title="Pick from screen"
      data-testid={`${testId}-screen-pick`}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        onOpen?.();
        pick((hex) => void latest.current(hex));
      }}
      onBlur={(event: FocusEvent<HTMLButtonElement>) => {
        if (textEdit !== undefined && !inTextEditFocus(event.relatedTarget)) textEdit.onLeave();
      }}
      data-text-edit-focus={textEdit === undefined ? undefined : ''}
      style={{ width: 24, height: 24, padding: 0 }}
    >
      <Icon name="eyedropper" />
    </button>
  );
}

/** The colour of a well, inside the button as the browser draws its own. */
const WELL = {
  position: 'absolute',
  inset: '4px 2px',
  boxSizing: 'border-box',
  border: '1px solid #767676',
} as const;

/** V77-N2: the cover of a well without a single colour. */
const COVER = {
  ...WELL,
  background:
    'linear-gradient(to top right, transparent calc(50% - 1px), #767676 calc(50% - 1px), #767676 calc(50% + 1px), transparent calc(50% + 1px)), #fff',
} as const;

/**
 * One-click colours (`PANEL_SWATCHES`): a click calls `pick` with the swatch's `#rrggbb`. A press
 * never takes focus, so the canvas keeps it (and a text edit selection stays as it is).
 */
export function Swatches({
  name,
  testId,
  current,
  disabled = false,
  textEdit,
  pick,
}: {
  /** The group's name prefix, as "Fill" in "Fill swatches" and "Fill swatch #000000". */
  name: string;
  /** The test ID prefix, as `fill` in `fill-swatches` and `fill-swatch-000000`. */
  testId: string;
  /** The shared colour, or null when there is none. */
  current: string | null;
  disabled?: boolean;
  /** Text run swatches: in the text edit focus target, so keyboard focus keeps edit mode. */
  textEdit?: TextEditFocus;
  pick: (hex: string) => void;
}) {
  // V146-R4: twelve colours fit the studio column's 239 px; the Appearance aside keeps its size.
  const plain = useContext(PlainFields);
  const size = plain ? 18 : 16;
  return (
    <div
      role="group"
      aria-label={`${name} swatches`}
      data-testid={`${testId}-swatches`}
      style={{ display: 'flex', ...(plain ? { flexWrap: 'wrap' } : {}), gap: 4, margin: '4px 0' }}
    >
      {PANEL_SWATCHES.map((hex) => (
        <button
          key={hex}
          type="button"
          aria-label={`${name} swatch ${hex}`}
          aria-pressed={current === hex}
          data-testid={`${testId}-swatch-${hex.slice(1)}`}
          title={hex}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => pick(hex)}
          onBlur={(event: FocusEvent<HTMLButtonElement>) => {
            if (textEdit !== undefined && !inTextEditFocus(event.relatedTarget)) textEdit.onLeave();
          }}
          data-text-edit-focus={textEdit === undefined ? undefined : ''}
          style={{
            width: size,
            height: size,
            padding: 0,
            borderRadius: 3,
            border: current === hex ? '2px solid #0d99ff' : '1px solid rgba(128, 128, 128, 0.6)',
            background: hex,
            cursor: disabled ? 'default' : 'pointer',
            opacity: disabled ? 0.4 : 1,
          }}
        />
      ))}
    </div>
  );
}
