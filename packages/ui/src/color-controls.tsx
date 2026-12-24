import { useContext, useEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import { PANEL_SWATCHES } from './appearance-model.js';
import { PlainFields } from './fields.js';
import { Icon } from './icons.js';

// V-25 colour controls, shared by the appearance panel's solid paints (slice 3) and the text
// section's run colour (slice 5): the browser colour picker and the one-click swatches.

/**
 * A text run control (M8-R4): it carries `data-text-edit-focus`, so moving focus to it from the
 * canvas keeps the text edit selection, and `onLeave` ends text edit mode when focus leaves it
 * for an element outside that target (as the run `TextField`s).
 */
export type TextEditFocus = Readonly<{ onLeave: () => void }>;

/** Whether focus moved to an element of the canvas's text edit focus target (M8-R4). */
export function inTextEditFocus(node: EventTarget | null): boolean {
  const element = node as { closest?: (selector: string) => unknown } | null;
  return (
    element !== null &&
    typeof element.closest === 'function' &&
    element.closest('[data-text-edit-focus]') != null
  );
}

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

/**
 * The browser's colour picker beside a hex field. It shows the colour live while the picker is
 * open but commits once, on the input's native `change` (the picker closes or the choice is
 * confirmed), so one pick is one command and one undo step (M4-Q13 (a): no live preview in the
 * document). Without a single colour it is covered by a line (V77-N2; the Appearance aside shows
 * black). A new document value drops the shown draft, but the pick itself (`pending`) still
 * commits when `change` comes.
 */
export function ColorWell({
  label,
  testId,
  value,
  disabled = false,
  textEdit,
  onOpen,
  commit,
}: {
  label: string;
  testId: string;
  /** `#rrggbb`, or null without a single colour (mixed, none, a gradient or an image). */
  value: string | null;
  disabled?: boolean;
  textEdit?: TextEditFocus;
  /** Called as the picker takes focus or is clicked, before it opens, to capture its target. */
  onOpen?: () => void;
  commit: (hex: string) => boolean;
}) {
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
  // V-39 contract, V39-U1: the browser's screen eyedropper where it has one (Chromium), found
  // after mount so the server markup stays the same.
  const [screenPicker, setScreenPicker] = useState(false);
  useEffect(() => {
    setScreenPicker(eyeDropperConstructor() !== null);
  }, []);
  const pickFromScreen = () => {
    const EyeDropper = eyeDropperConstructor();
    if (EyeDropper === null) return;
    onOpen?.();
    new EyeDropper()
      .open()
      .then((result) => {
        const hex = result.sRGBHex.toLowerCase();
        if (/^#[0-9a-f]{6}$/u.test(hex)) void latest.current(hex);
      })
      .catch(() => {
        // Escape or a lost focus cancels the pick; nothing changes.
      });
  };
  const plain = useContext(PlainFields);
  const covered = !plain && value === null && draft === null;
  const picker = (
    <input
      ref={input}
      type="color"
      aria-label={label}
      data-testid={testId}
      title={label}
      aria-description={covered ? 'No single colour' : undefined}
      disabled={disabled}
      value={draft ?? value ?? (plain ? '#000000' : NO_COLOUR)}
      onChange={(event) => {
        const hex = event.target.value;
        // A cancel (Escape) sends the starting value again and no `change`: no pick, so the cover
        // comes back.
        const cancelled = !plain && value === null && hex === NO_COLOUR;
        pending.current = cancelled ? null : hex;
        setDraft(cancelled ? null : hex);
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
  // The wrapper is there with and without the cover, so the input keeps its element.
  const well = plain ? (
    picker
  ) : (
    // Dimmed as a whole: a see-through cover would let the input's own dark colour show.
    <span
      style={{
        position: 'relative',
        display: 'inline-flex',
        flex: 'none',
        opacity: covered && disabled ? 0.4 : 1,
      }}
    >
      {picker}
      {covered && <span aria-hidden="true" data-testid={`${testId}-none`} style={COVER} />}
    </span>
  );
  // The well stays the fragment's first child, so React keeps its element (and the native
  // `change` listener above) when the button appears after mount. A pick that resolves after
  // the well unmounts still commits to the target `onOpen` captured.
  if (!screenPicker) return well;
  return (
    <>
      {well}
      <button
        type="button"
        className="vs-icon-button"
        aria-label={`${label}: pick from screen`}
        title="Pick from screen"
        data-testid={`${testId}-screen-pick`}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={pickFromScreen}
        onBlur={(event: FocusEvent<HTMLButtonElement>) => {
          if (textEdit !== undefined && !inTextEditFocus(event.relatedTarget)) textEdit.onLeave();
        }}
        data-text-edit-focus={textEdit === undefined ? undefined : ''}
        style={{ width: 24, height: 24, padding: 0 }}
      >
        <Icon name="eyedropper" />
      </button>
    </>
  );
}

/**
 * The input's value under the cover: a colour input always has one. The browser confirms no pick
 * that ends on its starting value, so it is the grey next to black, not black (V77-N2).
 */
const NO_COLOUR = '#010101';

/** V77-N2: the cover of a picker without a single colour, inside the input's own border. */
const COVER = {
  position: 'absolute',
  inset: '4px 2px',
  boxSizing: 'border-box',
  border: '1px solid #767676',
  background:
    'linear-gradient(to top right, transparent calc(50% - 1px), #767676 calc(50% - 1px), #767676 calc(50% + 1px), transparent calc(50% + 1px)), #fff',
  pointerEvents: 'none',
} as const;

type EyeDropperLike = new () => { open(): Promise<{ sRGBHex: string }> };

/** The browser's `EyeDropper` constructor, or null where there is none (or no window). */
function eyeDropperConstructor(): EyeDropperLike | null {
  const scope = globalThis as { EyeDropper?: unknown };
  return typeof scope.EyeDropper === 'function' ? (scope.EyeDropper as EyeDropperLike) : null;
}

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
  return (
    <div
      role="group"
      aria-label={`${name} swatches`}
      data-testid={`${testId}-swatches`}
      style={{ display: 'flex', flexWrap: 'wrap', gap: 4, margin: '4px 0' }}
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
            width: 18,
            height: 18,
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
