import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  clamp,
  hexOfHsv,
  hslOfHsv,
  hsvOfHex,
  hsvOfHsl,
  hsvOfRgb,
  readHex,
  rgbOfHsv,
  WHITE,
  type Hsv,
  type Rgb,
} from './colour-math.js';
import { TextField } from './fields.js';
import { Icon } from './icons.js';
import { NUMBERS, type NumberRule } from './number-input.js';

// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md), P2 to P5 and P7: the colour picker
// itself, which knows no editor. Its inline styles carry only what it needs to work; the look is
// the host's, by the `vs-colour-*` class names.

/** The parts of the colour that the user changed; one that is absent stays as it is. */
export type ColourChange = Readonly<{
  /** `#rrggbb` in lower case. */
  hex?: string;
}>;

/** Props of `ColourPicker` (V149-P7). */
export type ColourPickerProps = Readonly<{
  /** The shown colour as `#rrggbb`, or null without a single colour. */
  value: Readonly<{ hex: string | null }>;
  /** The colour during a drag or while an arrow key is held. */
  onPreview?: (change: ColourChange) => void;
  /**
   * A change to write: the end of a drag or of a held key, a typed value, a list click or a screen
   * pick. Return false when it was refused; the picker then shows `value` again.
   */
  onCommit: (change: ColourChange) => boolean | void;
  /** A drag or a held key ended without a change to write. */
  onCancel?: () => void;
  /** Colours to pick with one click. */
  lists?: Readonly<{
    /** Colours as `#rrggbb`. */
    palette?: readonly string[];
  }>;
  /** Undo and redo keys pressed in the picker outside its text fields. */
  onUndo?: () => void;
  onRedo?: () => void;
  /** False leaves out the screen eyedropper, which shows only where the browser has one. */
  screenPick?: boolean;
  /** Starts the test IDs of the picker's parts, as in `<testId>-dialog-screen-pick`. */
  testId: string;
}>;

type EyeDropperLike = new () => { open(): Promise<{ sRGBHex: string }> };

/** The browser's `EyeDropper` constructor, or null where there is none (or no window). */
function eyeDropperConstructor(): EyeDropperLike | null {
  const scope = globalThis as { EyeDropper?: unknown };
  return typeof scope.EyeDropper === 'function' ? (scope.EyeDropper as EyeDropperLike) : null;
}

/**
 * V39-U1: opens the browser's screen eyedropper and gives `pick` the chosen `#rrggbb`; null where
 * the browser has none, and before the mount, so the server markup stays the same.
 */
export function useScreenPick(): ((pick: (hex: string) => void) => void) | null {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    setAvailable(eyeDropperConstructor() !== null);
  }, []);
  if (!available) return null;
  return (pick) => {
    const EyeDropper = eyeDropperConstructor();
    if (EyeDropper === null) return;
    new EyeDropper()
      .open()
      .then((result) => {
        const hex = result.sRGBHex.toLowerCase();
        if (/^#[0-9a-f]{6}$/u.test(hex)) pick(hex);
      })
      .catch(() => {
        // Escape or a lost focus cancels the pick; nothing changes.
      });
  };
}

type Field = Readonly<{
  label: string;
  caption: string;
  number: NumberRule;
  read: (hsv: Hsv) => number;
  /** The colour with this field at `value`, which is within the rule's limits. */
  write: (hsv: Hsv, value: number) => Hsv;
}>;

const channel = (index: 0 | 1 | 2, label: string): Field => ({
  label,
  caption: label[0]!,
  number: NUMBERS.channel,
  read: (hsv) => rgbOfHsv(hsv)[index],
  write: (hsv, value) => {
    const [r, g, b] = rgbOfHsv(hsv);
    const rgb: Rgb = [index === 0 ? value : r, index === 1 ? value : g, index === 2 ? value : b];
    return hsvOfRgb(rgb, hsv);
  },
});

const HUE: Field = {
  label: 'Hue',
  caption: 'H',
  number: NUMBERS.hue,
  read: (hsv) => hsv.h,
  write: (hsv, h) => ({ ...hsv, h }),
};

const percent = (
  label: string,
  read: (hsv: Hsv) => number,
  write: (hsv: Hsv, value: number) => Hsv,
): Field => ({
  label,
  caption: `${label[0]!} %`,
  number: NUMBERS.opacity,
  read: (hsv) => read(hsv) * 100,
  write: (hsv, value) => write(hsv, value / 100),
});

type Model = 'hex' | 'rgb' | 'hsl' | 'hsb';

/** V149-P4: the models of the menu and their number fields; "Hex" has one text field instead. */
const MODELS: Readonly<Record<Model, Readonly<{ name: string; fields: readonly Field[] }>>> = {
  hex: { name: 'Hex', fields: [] },
  rgb: { name: 'RGB', fields: [channel(0, 'Red'), channel(1, 'Green'), channel(2, 'Blue')] },
  hsl: {
    name: 'HSL',
    fields: [
      HUE,
      percent(
        'Saturation',
        (hsv) => hslOfHsv(hsv).s,
        (hsv, s) => hsvOfHsl({ ...hslOfHsv(hsv), s }),
      ),
      percent(
        'Lightness',
        (hsv) => hslOfHsv(hsv).l,
        (hsv, l) => hsvOfHsl({ ...hslOfHsv(hsv), l }),
      ),
    ],
  },
  hsb: {
    name: 'HSB',
    fields: [
      HUE,
      percent(
        'Saturation',
        (hsv) => hsv.s,
        (hsv, s) => ({ ...hsv, s }),
      ),
      percent(
        'Brightness',
        (hsv) => hsv.v,
        (hsv, v) => ({ ...hsv, v }),
      ),
    ],
  },
};

/** V149-P4: the model chosen last, kept for the page's lifetime. */
let lastModel: Model = 'hex';

const FILL = { width: '100%', minWidth: 0, boxSizing: 'border-box' } as const;

const thumb = (left: number, top: number): CSSProperties => ({
  position: 'absolute',
  left: `${left * 100}%`,
  top: `${top * 100}%`,
  width: 12,
  height: 12,
  boxSizing: 'border-box',
  transform: 'translate(-50%, -50%)',
  pointerEvents: 'none',
});

/** Where in `element` a pointer is, 0 to 1 on both axes. */
function placeIn(element: Element, event: PointerEvent): Readonly<{ x: number; y: number }> {
  const box = element.getBoundingClientRect();
  return {
    x: clamp((event.clientX - box.left) / box.width, 0, 1),
    y: clamp((event.clientY - box.top) / box.height, 0, 1),
  };
}

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

/** V149-P5: what an undo or redo key asks for; null for another key. */
export function historyKey(event: KeyboardEvent): 'undo' | 'redo' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  return key === 'y' && !event.shiftKey ? 'redo' : null;
}

/** The colour an arrow key (or Home and End on the hue bar) gives; null for another key. */
function keyed(part: 'area' | 'hue', hsv: Hsv, event: KeyboardEvent): Hsv | null {
  if (event.ctrlKey || event.altKey || event.metaKey) return null;
  if (part === 'hue' && (event.key === 'Home' || event.key === 'End')) {
    return { ...hsv, h: event.key === 'Home' ? 0 : 360 };
  }
  const arrow = Object.hasOwn(ARROWS, event.key) ? ARROWS[event.key]! : null;
  if (arrow === null) return null;
  const [x, y] = arrow.map((step) => step * (event.shiftKey ? 10 : 1)) as [number, number];
  return part === 'hue'
    ? { ...hsv, h: clamp(hsv.h + x + y, 0, 360) }
    : { ...hsv, s: clamp(hsv.s + x / 100, 0, 1), v: clamp(hsv.v + y / 100, 0, 1) };
}

/**
 * V-149: a colour picker: an area of saturation and brightness, a hue bar, the colour as Hex, RGB,
 * HSL or HSB, the browser's screen eyedropper and a palette. It is controlled: it shows `value` and
 * reports what the user makes of it. It has no box of its own.
 */
export function ColourPicker({
  value,
  onPreview,
  onCommit,
  onCancel,
  lists,
  onUndo,
  onRedo,
  screenPick = true,
  testId,
}: ColourPickerProps) {
  const hex = value.hex?.toLowerCase() ?? null;
  // P3: the picker's own colour, which keeps the hue and saturation that a grey or black loses.
  const [base, setBase] = useState<Hsv>(() => (hex === null ? WHITE : hsvOfHex(hex)));
  /** The colour of a drag or held key, and the `value.hex` it began on. */
  const [draft, setDraft] = useState<Readonly<{ hsv: Hsv; from: string | null }> | null>(null);
  const shown = draft?.hsv ?? base;
  const [seen, setSeen] = useState(hex);
  if (seen !== hex) {
    setSeen(hex);
    // Not the picker's own write, which a drag may have begun on: the colour of the document, which
    // also ends a drag.
    if (hex === null || (hexOfHsv(shown) !== hex && draft?.from !== hex)) {
      setBase(hex === null ? WHITE : hsvOfHex(hex));
      setDraft(null);
    }
  }
  /** The arrow keys that are down on a thumb. */
  const held = useRef(new Set<string>());
  /** The pointer whose press moves a thumb. */
  const pressed = useRef<number | null>(null);
  /** The last write that was taken, which the render of an event in progress does not know. */
  const written = useRef<Readonly<{ hsv: Hsv; hex: string }> | null>(null);
  const [model, setModel] = useState<Model>(lastModel);
  const pickFromScreen = useScreenPick();

  /** Takes `next` and writes it when it is not the colour `from`; false when that was refused. */
  const write = (next: Hsv, from = hex): boolean => {
    setBase(next);
    const to = hexOfHsv(next);
    if (to === from || onCommit({ hex: to }) !== false) {
      written.current = { hsv: next, hex: to };
      return true;
    }
    setBase(hex === null ? WHITE : hsvOfHex(hex));
    return false;
  };
  const writeHex = (to: string) => write(hsvOfHex(to, base));
  const began = draft === null ? hex : draft.from;
  const preview = (next: Hsv, from = began) => {
    setDraft({ hsv: next, from });
    onPreview?.({ hex: hexOfHsv(next) });
  };
  const cancel = () => {
    held.current.clear();
    pressed.current = null;
    setDraft(null);
    onCancel?.();
  };
  /** Ends the drag or held key of `draft` with `next`. */
  const finish = (next: Hsv) => {
    if (draft === null) return;
    held.current.clear();
    setDraft(null);
    if (hexOfHsv(next) === draft.from) onCancel?.();
    void write(next, draft.from);
  };

  /** The pointer and key handlers of the area or the hue bar. */
  const thumbHandlers = (part: 'area' | 'hue') => {
    // Without a colour the hue bar moves only the picker's own hue (P3).
    const mute = part === 'hue' && hex === null;
    const at = (event: PointerEvent, hsv = shown): Hsv => {
      const { x, y } = placeIn(event.currentTarget, event);
      return part === 'area' ? { h: hsv.h, s: x, v: 1 - y } : { ...hsv, h: x * 360 };
    };
    const update = (next: Hsv) => (mute ? setBase(next) : preview(next));
    /** The pointer went without a release. */
    const lost = (event: PointerEvent) => {
      if (pressed.current !== event.pointerId) return;
      pressed.current = null;
      if (draft !== null) cancel();
    };
    return {
      onPointerDown: (event: PointerEvent) => {
        if (event.button !== 0 || !event.isPrimary) return;
        // First the blur of the control with focus, which writes a typed text or a held key (P4, P5);
        // the press then starts from that colour.
        written.current = null;
        (event.currentTarget as HTMLElement).focus({ preventScroll: true });
        const now = written.current as Readonly<{ hsv: Hsv; hex: string }> | null;
        event.currentTarget.setPointerCapture(event.pointerId);
        held.current.clear();
        pressed.current = event.pointerId;
        if (now === null) update(at(event));
        else preview(at(event, now.hsv), now.hex);
      },
      onPointerMove: (event: PointerEvent) => {
        if (pressed.current !== event.pointerId) return;
        if (mute || draft !== null) update(at(event));
      },
      onPointerUp: (event: PointerEvent) => {
        // Not by its button: with a second mouse button down the last one up ends the press.
        if (pressed.current !== event.pointerId) return;
        pressed.current = null;
        finish(at(event));
      },
      onPointerCancel: lost,
      onLostPointerCapture: lost,
      onKeyDown: (event: KeyboardEvent) => {
        const next = keyed(part, shown, event);
        if (next === null) return;
        event.preventDefault();
        // The pointer has the thumb.
        if (pressed.current !== null) return;
        if (mute) {
          setBase(next);
          return;
        }
        // The repeat of a key whose hold is over (Escape, an undo) writes nothing more.
        if (event.repeat && draft === null) return;
        held.current.add(event.code);
        preview(next);
      },
      onKeyUp: (event: KeyboardEvent) => {
        if (!held.current.delete(event.code)) return;
        if (held.current.size === 0) finish(shown);
      },
      onBlur: () => {
        if (held.current.size > 0) finish(shown);
      },
    };
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && draft !== null) {
      event.preventDefault();
      event.stopPropagation();
      cancel();
      return;
    }
    if (event.target instanceof HTMLInputElement) return;
    const key = historyKey(event);
    const run = key === 'undo' ? onUndo : key === 'redo' ? onRedo : undefined;
    if (run === undefined) return;
    event.preventDefault();
    if (draft !== null) cancel();
    run();
  };

  const { fields } = MODELS[model];
  const empty = hex === null && draft === null;
  const s = Math.round(shown.s * 100);
  const v = Math.round(shown.v * 100);
  const palette = (lists?.palette ?? []).map((colour) => colour.toLowerCase());
  const part = (name: string) => `${testId}-dialog-${name}`;
  return (
    <div className="vs-colour-picker" onKeyDown={onKeyDown}>
      <div
        className="vs-colour-area"
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={s}
        aria-valuetext={empty ? 'No single colour' : `Saturation ${s} %, brightness ${v} %`}
        data-testid={part('area')}
        {...thumbHandlers('area')}
        style={{
          position: 'relative',
          height: 140,
          touchAction: 'none',
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), hsl(${shown.h} 100% 50%)`,
        }}
      >
        {!empty && (
          <span
            aria-hidden="true"
            className="vs-colour-thumb"
            style={thumb(shown.s, 1 - shown.v)}
          />
        )}
      </div>
      <div
        className="vs-colour-hue"
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(shown.h)}
        data-testid={part('hue')}
        {...thumbHandlers('hue')}
        style={{
          position: 'relative',
          height: 12,
          touchAction: 'none',
          background: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)',
        }}
      >
        <span aria-hidden="true" className="vs-colour-thumb" style={thumb(shown.h / 360, 0.5)} />
      </div>
      <div
        className="vs-colour-fields"
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end' }}
      >
        {screenPick && pickFromScreen !== null && (
          <button
            type="button"
            aria-label="Pick from screen"
            title="Pick from screen"
            data-testid={part('screen-pick')}
            onClick={() => pickFromScreen((to) => void writeHex(to))}
          >
            <Icon name="eyedropper" />
          </button>
        )}
        <select
          aria-label="Colour model"
          value={model}
          onChange={(event) => {
            lastModel = event.currentTarget.value as Model;
            setModel(lastModel);
          }}
        >
          {Object.entries(MODELS).map(([key, { name }]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
        {model === 'hex' ? (
          <span style={{ flex: '1 1 80px', minWidth: 0 }}>
            <TextField
              label="Hex"
              identity={testId}
              value={empty ? null : hexOfHsv(shown)}
              none=""
              inputStyle={FILL}
              commit={(text) => {
                const to = readHex(text);
                return to !== null && writeHex(to);
              }}
            />
          </span>
        ) : (
          <div style={{ display: 'flex', flex: '1 1 100%' }}>
            {fields.map((field) => (
              <label key={field.label} style={{ flex: '1 1 0', minWidth: 0 }}>
                <span aria-hidden="true">{field.caption}</span>
                <TextField
                  label={field.label}
                  number={field.number}
                  identity={testId}
                  value={empty ? null : String(Math.round(field.read(shown)))}
                  none=""
                  inputStyle={FILL}
                  commit={(text) => {
                    const typed = Number(text);
                    const { min, max } = field.number;
                    if (text.trim() === '' || !(typed >= min && typed <= max)) return false;
                    if (field.number === NUMBERS.channel && !Number.isInteger(typed)) return false;
                    return write(field.write(base, typed));
                  }}
                />
              </label>
            ))}
          </div>
        )}
      </div>
      {palette.length > 0 && (
        <Palette
          colours={palette}
          current={empty ? null : hexOfHsv(shown)}
          testId={part('swatch')}
          pick={(to) => void writeHex(to)}
        />
      )}
    </div>
  );
}

/** V149-D2: one-click colours, one Tab stop whose arrow keys move between them (V149-D4). */
function Palette({
  colours,
  current,
  testId,
  pick,
}: {
  /** `#rrggbb` each. */
  colours: readonly string[];
  current: string | null;
  testId: string;
  pick: (hex: string) => void;
}) {
  const pressed = Math.max(0, colours.indexOf(current ?? ''));
  const [focused, setFocused] = useState<number | null>(null);
  const stop = focused !== null && focused < colours.length ? focused : pressed;
  return (
    <div
      className="vs-colour-list"
      role="group"
      aria-label="Palette"
      style={{ display: 'flex', flexWrap: 'wrap', overflowY: 'auto', minHeight: 0 }}
      onBlur={() => setFocused(null)}
      onKeyDown={(event) => {
        const arrow = Object.hasOwn(ARROWS, event.key) ? ARROWS[event.key]! : null;
        if (arrow === null || event.ctrlKey || event.altKey || event.metaKey) return;
        event.preventDefault();
        const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
        const buttons = event.currentTarget.querySelectorAll('button');
        buttons[(stop + step + buttons.length) % buttons.length]!.focus();
      }}
    >
      {colours.map((hex, index) => (
        <button
          key={hex}
          type="button"
          className="vs-colour-swatch"
          aria-label={hex}
          title={hex}
          aria-pressed={hex === current}
          data-testid={`${testId}-${hex.slice(1)}`}
          tabIndex={index === stop ? 0 : -1}
          onFocus={() => setFocused(index)}
          onClick={() => pick(hex)}
          style={{ width: 20, height: 20, padding: 0, background: hex }}
        />
      ))}
    </div>
  );
}
