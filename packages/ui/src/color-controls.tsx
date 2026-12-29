import { useContext, useEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import { PANEL_SWATCHES } from './appearance-model.js';
import type { Command } from '@vector-studio/react';
import { CHECKERS, useScreenPick, type ColourChange } from './colour-picker.js';
import { rgbOfHex } from './colour-math.js';
import { FieldOwner, PlainFields } from './fields.js';
import { percentText } from './fill-model.js';
import { Icon } from './icons.js';
import { useMessages } from './locale.js';
import { useOpenPicker, useOpenWellKey, type WellBinding } from './picker-host.js';
import { inTextEditFocus, type TextEditFocus } from './text-edit-focus.js';

// V-25 colour controls, shared by the appearance panel's solid paints (slice 3) and the text
// section's run colour (slice 5): the colour well and the one-click swatches.

/**
 * The attributes of a button or a link in the canvas's text edit focus target: a press keeps the
 * canvas's focus and with it the selection, and `onLeave` runs when focus leaves the target.
 */
export const textEditButton = (onLeave: () => void) => ({
  'data-text-edit-focus': '',
  onMouseDown: (event: MouseEvent<HTMLElement>) => {
    // A focused field takes the blur, which commits what was typed in it.
    if (!(event.currentTarget.ownerDocument.activeElement instanceof HTMLInputElement)) {
      event.preventDefault();
    }
  },
  onBlur: (event: FocusEvent<HTMLElement>) => {
    if (!inTextEditFocus(event.relatedTarget)) onLeave();
  },
});

type ColorWellProps = Readonly<{
  label: string;
  /** What the picker calls the colour, where `label` names the picker; `label` without it. */
  name?: string;
  testId: string;
  /** `#rrggbb`, or null without a single colour (mixed, none, a gradient or an image). */
  value: string | null;
  /**
   * V149-P6: what the well writes to beside the panel's `FieldOwner` and the test ID, such as a
   * style's ID or a fill's place among the fills. An open picker closes when it changes.
   */
  target?: string;
  /**
   * Stands for the test ID in what the well writes to, where the number in the test ID can change
   * under an open picker (V153-P5); `useOpenTarget` tells the open well's `target`.
   */
  identity?: string;
  disabled?: boolean;
  textEdit?: TextEditFocus;
  /** Called before a picker opens and before each of its writes, to capture its target. */
  onOpen?: () => void;
  /** Runs a command; false when the editor refused it. */
  run: (command: Command) => boolean;
  /** The command is relative (V153-C3): a drag sends it to the gesture's `replace`. */
  relative?: boolean;
  /** Lists the document's colour styles and variables in the picker (V149-D3). */
  binding?: WellBinding;
  /** False leaves out the screen eyedropper button beside the well (V149-W2, D5). */
  screenPick?: boolean;
}> &
  (
    | Readonly<{
        alpha?: undefined;
        /** The command that writes the colour `#rrggbb`; null when it cannot be one. */
        command: (hex: string) => Command | null;
      }>
    | Readonly<{
        /** The colour's alpha, or null when it is mixed; the picker then changes it too (V149-P2). */
        alpha: number | null;
        /** The command that writes the changed parts; null when it cannot be one. */
        command: (change: ColourChange) => Command | null;
      }>
  );

/** The command of a well for `change`. */
const commandOf = (well: ColorWellProps, change: ColourChange): Command | null => {
  if (well.alpha !== undefined) return well.command(change);
  return change.hex === undefined ? null : well.command(change.hex);
};

/** Writes `hex` by the command of a well. */
const writeHex = (well: ColorWellProps, hex: string): boolean => {
  const command = commandOf(well, { hex });
  return command !== null && well.run(command);
};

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
      {props.screenPick !== false && <ScreenPickButton {...props} />}
    </>
  );
}

/** The `target` of the open picker's well among the wells of `identity`, else null. */
export function useOpenTarget(identity: string): string | null {
  const owner = useContext(FieldOwner);
  const key = useOpenWellKey();
  if (key === null) return null;
  const [of, name, target] = JSON.parse(key) as readonly string[];
  return of === owner && name === identity ? target! : null;
}

/** V149-P1: the button that opens the editor's own colour picker. */
function PickerWell(props: ColorWellProps) {
  const {
    label,
    name = label,
    testId,
    value,
    alpha,
    target = '',
    identity = testId,
    disabled = false,
    textEdit,
    onOpen,
    run,
    relative = false,
    binding,
  } = props;
  const button = useRef<HTMLButtonElement>(null);
  const owner = useContext(FieldOwner);
  const { open, toggle } = useOpenPicker({
    key: JSON.stringify([owner, identity, target]),
    name,
    testId,
    value,
    alpha,
    disabled,
    textEdit,
    button,
    onOpen,
    command: (change) => commandOf(props, change),
    run,
    relative,
    binding,
  });
  const t = useMessages();
  const description = (colour: string) =>
    alpha === undefined || alpha === 1
      ? colour
      : alpha === null
        ? t('colour.withMixedAlpha', { colour })
        : t('colour.withAlpha', { colour, alpha: percentText(alpha) });
  return (
    <button
      ref={button}
      type="button"
      className="vs-colour-well"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-description={value === null ? t('colour.none') : description(value)}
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
        <span aria-hidden="true" style={{ ...WELL, background: wellFill(value, alpha ?? 1) }} />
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
function BrowserWell(props: ColorWellProps) {
  const { label, testId, value, disabled = false, textEdit, onOpen } = props;
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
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
        void writeHex(latest.current, hex);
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
function ScreenPickButton(props: ColorWellProps) {
  const { label, testId, disabled = false, textEdit, onOpen } = props;
  const t = useMessages();
  const pick = useScreenPick();
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  if (pick === null) return null;
  return (
    <button
      type="button"
      className="vs-icon-button"
      aria-label={t('colour.fromScreenOf', { name: label })}
      title={t('colour.fromScreen')}
      data-testid={`${testId}-screen-pick`}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        onOpen?.();
        pick((hex) => void writeHex(latest.current, hex));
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
  border: '1px solid var(--vs-edge, #767676)',
} as const;

/** The background of a well: its colour, over checkers where they show through (V149-P1). */
function wellFill(hex: string, alpha: number): string {
  if (alpha === 1) return hex;
  const percent = `${percentText(alpha)}%`;
  const [r, g, b] = rgbOfHex(hex);
  const colour = `rgb(${r} ${g} ${b} / ${percent})`;
  return `linear-gradient(${colour}, ${colour}), ${CHECKERS}`;
}

/** V77-N2: the cover of a well without a single colour. */
const COVER = {
  ...WELL,
  background:
    'linear-gradient(to top right, transparent calc(50% - 1px), #767676 calc(50% - 1px), #767676 calc(50% + 1px), transparent calc(50% + 1px)), #fff',
} as const;

/**
 * One-click colours (`PANEL_SWATCHES`): a click calls `pick` with the swatch's `#rrggbb`. A press
 * never takes focus, so the canvas keeps it.
 */
export function Swatches({
  name,
  testId,
  current,
  pick,
}: {
  /** What the group's names start with, as "Fill" in "Fill swatches". */
  name: string;
  /** The test ID prefix, as `fill` in `fill-swatches` and `fill-swatch-000000`. */
  testId: string;
  /** The shared colour, or null when there is none. */
  current: string | null;
  pick: (hex: string) => void;
}) {
  // V146-R4: twelve colours fit the studio column's 239 px; the Appearance aside keeps its size.
  const plain = useContext(PlainFields);
  const t = useMessages();
  const size = plain ? 18 : 16;
  return (
    <div
      role="group"
      aria-label={t('colour.swatches', { name })}
      data-testid={`${testId}-swatches`}
      style={{ display: 'flex', ...(plain ? { flexWrap: 'wrap' } : {}), gap: 4, margin: '4px 0' }}
    >
      {PANEL_SWATCHES.map((hex) => (
        <button
          key={hex}
          type="button"
          aria-label={t('colour.swatch', { name, colour: hex })}
          aria-pressed={current === hex}
          data-testid={`${testId}-swatch-${hex.slice(1)}`}
          title={hex}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => pick(hex)}
          style={{
            width: size,
            height: size,
            padding: 0,
            borderRadius: 3,
            border:
              current === hex
                ? '2px solid var(--vs-accent, #0d99ff)'
                : '1px solid var(--vs-edge, rgba(128, 128, 128, 0.6))',
            background: hex,
            cursor: 'pointer',
            opacity: 1,
          }}
        />
      ))}
    </div>
  );
}
