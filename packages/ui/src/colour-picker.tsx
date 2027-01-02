import type { Color, Paint } from '@vector-studio/react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { colorHex, isGradient } from './appearance-model.js';
import {
  clamp,
  hexOfHsv,
  hslOfHsv,
  hsvOfHex,
  hsvOfHsl,
  hsvOfRgb,
  readHex,
  rgbOfHex,
  rgbOfHsv,
  roundAlpha,
  WHITE,
  type Hsv,
  type Rgb,
} from './colour-math.js';
import { FieldHistoryContext, historyKey } from './field-keys.js';
import { TextField } from './fields.js';
import { parsePercent, percentText } from './fill-model.js';
import { Icon } from './icons.js';
import { useMessages } from './locale.js';
import type { MessageKey } from './messages.js';
import { NUMBERS, type NumberRule } from './number-input.js';
import { clearPageSelection } from './page-selection.js';
import { paintCss } from './styles-model.js';

// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md), P2 to P5 and P7: the colour picker
// itself, which knows no editor. Its inline styles carry only what it needs to work; the look is
// the host's, by the `vs-colour-*` class names.

/** The parts of the colour that the user changed; one that is absent stays as it is. */
export type ColourChange = Readonly<{
  /** `#rrggbb` in lower case. */
  hex?: string;
  /** 0 to 1; only of a picker with `alpha`. */
  alpha?: number;
}>;

/** Props of `ColourPicker` (V149-P7). */
export type ColourPickerProps = Readonly<{
  /**
   * The shown colour as `#rrggbb`, or null without a single colour, and with `alpha` its alpha from
   * 0 to 1, or null when it is mixed.
   */
  value: Readonly<{ hex: string | null; alpha?: number | null }>;
  /** Whether the colour has an alpha to change: the alpha bar and field, and hex texts of 8 digits. */
  alpha?: boolean;
  /**
   * The change during a drag or while an arrow key is held. `value` may follow it; a `value` that is
   * neither the starting one nor from a call of the same drag ends the drag (`onCancel`).
   */
  onPreview?: (change: ColourChange) => void;
  /**
   * A change to write: the end of a drag or of a held key, a typed value, a list click or a screen
   * pick. Return false when it was refused; the picker then shows `value` again.
   */
  onCommit: (change: ColourChange) => boolean | void;
  /** A drag or a held key ended without a change to write, also by the picker's unmount. */
  onCancel?: () => void;
  /** Colours to pick with one click; an empty list is not shown. */
  lists?: Readonly<{
    /** "On this page": colours with their alpha, which a click gives too in a picker with `alpha`. */
    page?: readonly Color[];
    /** Colours as `#rrggbb`; a click leaves the alpha. */
    palette?: readonly string[];
    /** Colour styles and variables, which a click gives to `onBind`; shown only with it. */
    styles?: readonly Readonly<{ id: string; name: string; paint: Paint }>[];
    variables?: readonly Readonly<{ id: string; name: string; color: Color }>[];
    /** The style or variable that the colour is bound to. */
    bound?: Readonly<{ kind: 'style' | 'variable'; id: string }> | null;
  }>;
  /** A click on a style or a variable of `lists`. */
  onBind?: (kind: 'style' | 'variable', id: string) => void;
  /** Undo and redo keys pressed in the picker, except in a field that holds a typed text. */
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
  label: MessageKey;
  /** Its letter in the name of the model, the same in every language. */
  caption: string;
  number: NumberRule;
  read: (hsv: Hsv) => number;
  /** The colour with this field at `value`, which is within the rule's limits. */
  write: (hsv: Hsv, value: number) => Hsv;
}>;

const channel = (index: 0 | 1 | 2, label: MessageKey, caption: string): Field => ({
  label,
  caption,
  number: NUMBERS.channel,
  read: (hsv) => rgbOfHsv(hsv)[index],
  write: (hsv, value) => {
    const [r, g, b] = rgbOfHsv(hsv);
    const rgb: Rgb = [index === 0 ? value : r, index === 1 ? value : g, index === 2 ? value : b];
    return hsvOfRgb(rgb, hsv);
  },
});

const HUE: Field = {
  label: 'colour.hue',
  caption: 'H',
  number: NUMBERS.hue,
  read: (hsv) => hsv.h,
  write: (hsv, h) => ({ ...hsv, h }),
};

const percent = (
  label: MessageKey,
  letter: string,
  read: (hsv: Hsv) => number,
  write: (hsv: Hsv, value: number) => Hsv,
): Field => ({
  label,
  caption: `${letter} %`,
  number: NUMBERS.opacity,
  read: (hsv) => read(hsv) * 100,
  write: (hsv, value) => write(hsv, value / 100),
});

type Model = 'hex' | 'rgb' | 'hsl' | 'hsb';

/** V149-P4: the models of the menu and their number fields; "Hex" has one text field instead. */
const MODELS: Readonly<Record<Model, Readonly<{ name: string; fields: readonly Field[] }>>> = {
  hex: { name: 'Hex', fields: [] },
  rgb: {
    name: 'RGB',
    fields: [
      channel(0, 'colour.red', 'R'),
      channel(1, 'colour.green', 'G'),
      channel(2, 'colour.blue', 'B'),
    ],
  },
  hsl: {
    name: 'HSL',
    fields: [
      HUE,
      percent(
        'colour.saturation',
        'S',
        (hsv) => hslOfHsv(hsv).s,
        (hsv, s) => hsvOfHsl({ ...hslOfHsv(hsv), s }),
      ),
      percent(
        'colour.lightness',
        'L',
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
        'colour.saturation',
        'S',
        (hsv) => hsv.s,
        (hsv, s) => ({ ...hsv, s }),
      ),
      percent(
        'colour.brightness',
        'B',
        (hsv) => hsv.v,
        (hsv, v) => ({ ...hsv, v }),
      ),
    ],
  },
};

/** V149-P4: the model chosen last, kept for the page's lifetime. */
let lastModel: Model = 'hex';

/** What shows through a colour with alpha. */
export const CHECKERS = 'repeating-conic-gradient(#ccc 0 25%, #fff 0 50%) 0 0 / 8px 8px';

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

/** What a thumb moves: saturation and brightness, the hue, or the alpha. */
type Part = 'area' | 'hue' | 'alpha';
/** The colour the thumbs show; the alpha is null when it is mixed or the colour has none. */
type Shade = Readonly<{ hsv: Hsv; alpha: number | null }>;

/** What a change of `part` to `shade` writes. */
const changeOf = (part: Part, { hsv, alpha }: Shade): ColourChange =>
  part === 'alpha' ? { alpha: alpha! } : { hex: hexOfHsv(hsv) };

/** `shade` with the thumb of `part` at the fractions `x` and `y` of its element. */
function placed(part: Part, { hsv, alpha }: Shade, x: number, y: number): Shade {
  if (part === 'alpha') return { hsv, alpha: roundAlpha(x) };
  return { hsv: part === 'area' ? { h: hsv.h, s: x, v: 1 - y } : { ...hsv, h: x * 360 }, alpha };
}

/** The colour an arrow key (or Home and End on a bar) gives; null for another key. */
function keyed(part: Part, { hsv, alpha }: Shade, event: KeyboardEvent): Shade | null {
  if (event.ctrlKey || event.altKey || event.metaKey) return null;
  if (part !== 'area' && (event.key === 'Home' || event.key === 'End')) {
    return placed(part, { hsv, alpha }, event.key === 'Home' ? 0 : 1, 0);
  }
  const arrow = Object.hasOwn(ARROWS, event.key) ? ARROWS[event.key]! : null;
  if (arrow === null) return null;
  const [x, y] = arrow.map((step) => step * (event.shiftKey ? 10 : 1)) as [number, number];
  if (part === 'alpha') {
    return { hsv, alpha: roundAlpha(clamp((alpha ?? 1) + (x + y) / 100, 0, 1)) };
  }
  return {
    hsv:
      part === 'hue'
        ? { ...hsv, h: clamp(hsv.h + x + y, 0, 360) }
        : { ...hsv, s: clamp(hsv.s + x / 100, 0, 1), v: clamp(hsv.v + y / 100, 0, 1) },
    alpha,
  };
}

/** The colour of a drag or held key. */
type Draft = Shade &
  Readonly<{
    part: Part;
    /** The value it began on. */
    from: Readonly<{ hex: string | null; alpha: number | null }>;
    /** The hex texts and alphas that `value` may take meanwhile: those of the drag itself. */
    own: Set<string | number>;
  }>;

/**
 * V-149: a colour picker: an area of saturation and brightness, a hue bar, an alpha bar, the colour
 * as Hex, RGB, HSL or HSB, the browser's screen eyedropper and lists of colours. It is controlled: it shows
 * `value` and reports what the user makes of it. It has no box of its own.
 */
export function ColourPicker(props: ColourPickerProps) {
  return <Picker {...props} />;
}

type PickerProps = ColourPickerProps & Readonly<{ ended?: number }>;

/** `ColourPicker`; a new number in `ended` ends its drag, for a drag that `value` cannot tell of. */
export const Picker = (props: PickerProps) => (
  <FieldHistoryContext value={{ undo: props.onUndo, redo: props.onRedo }}>
    <PickerParts {...props} />
  </FieldHistoryContext>
);

function PickerParts({
  value,
  alpha: withAlpha = false,
  onPreview,
  onCommit,
  onCancel,
  lists,
  onBind,
  onUndo,
  onRedo,
  screenPick = true,
  testId,
  ended = 0,
}: PickerProps) {
  const hex = value.hex?.toLowerCase() ?? null;
  const alpha = withAlpha && hex !== null ? (value.alpha ?? null) : null;
  // P3: the picker's own colour, which keeps the hue and saturation that a grey or black loses.
  const [base, setBase] = useState<Hsv>(() => (hex === null ? WHITE : hsvOfHex(hex)));
  const [draft, setDraft] = useState<Draft | null>(null);
  const shown: Shade = {
    hsv: draft?.hsv ?? base,
    alpha: draft?.part === 'alpha' ? draft.alpha : alpha,
  };
  const [seen, setSeen] = useState({ hex, alpha, ended });
  if (seen.hex !== hex || seen.alpha !== alpha || seen.ended !== ended) {
    setSeen({ hex, alpha, ended });
    // A colour change may also make the alphas one (P3).
    // So may a refused preview give the start back; the release then writes (V149-L2).
    const own =
      draft !== null &&
      seen.ended === ended &&
      (seen.hex === hex || hex === draft.from.hex || (hex !== null && draft.own.has(hex))) &&
      (seen.alpha === alpha ||
        draft.part !== 'alpha' ||
        alpha === draft.from.alpha ||
        (alpha !== null && draft.own.has(alpha)));
    if (!own) {
      setDraft(null);
      // Not the picker's own write: the colour of the document.
      if (hex === null) setBase(WHITE);
      else if (hexOfHsv(base) !== hex) setBase(hsvOfHex(hex));
    }
  }
  /** The arrow keys that are down on a thumb. */
  const held = useRef(new Set<string>());
  /** The pointer whose press moves a thumb. */
  const pressed = useRef<number | null>(null);
  /** The last write that was taken, which the render of an event in progress does not know. */
  const written = useRef<Readonly<{ hsv: Hsv; change: ColourChange }> | null>(null);
  /** A drag or held key has reported changes and not yet its end. */
  const previewed = useRef(false);
  const latestCancel = useRef(onCancel);
  useLayoutEffect(() => {
    latestCancel.current = onCancel;
  });
  // Every render: a value that answers the first preview ends the drag before a render shows it.
  useLayoutEffect(() => {
    if (draft !== null) return;
    held.current.clear();
    if (!previewed.current) return;
    previewed.current = false;
    latestCancel.current?.();
  });
  useLayoutEffect(
    () => () => {
      if (!previewed.current) return;
      previewed.current = false;
      latestCancel.current?.();
    },
    [],
  );
  const t = useMessages();
  const [model, setModel] = useState<Model>(lastModel);
  const pickFromScreen = useScreenPick();

  /** Takes `hsv` and writes `change`; false when that was refused. */
  const write = (hsv: Hsv, change: ColourChange): boolean => {
    setBase(hsv);
    if (onCommit(change) !== false) {
      written.current = { hsv, change };
      return true;
    }
    setBase(hex === null ? WHITE : hsvOfHex(hex));
    return false;
  };
  /** Writes a colour, and an alpha with it, where they differ from the value. */
  const writeColour = (hsv: Hsv, to?: number): boolean => {
    const next = hexOfHsv(hsv);
    const change = {
      ...(next === hex ? {} : { hex: next }),
      ...(to === undefined || to === alpha ? {} : { alpha: to }),
    };
    if (Object.keys(change).length > 0) return write(hsv, change);
    setBase(hsv);
    written.current = { hsv, change };
    return true;
  };
  const writeHex = (to: string) => writeColour(hsvOfHex(to, base));
  const preview = (part: Part, next: Shade, from: Draft['from'], own: Draft['own']) => {
    const change = changeOf(part, next);
    own.add(change.hex ?? change.alpha!);
    setDraft({ ...next, part, from, own });
    previewed.current = true;
    onPreview?.(change);
  };
  const cancel = () => {
    held.current.clear();
    pressed.current = null;
    previewed.current = false;
    setDraft(null);
    onCancel?.();
  };
  /** Ends the drag or held key of `draft` with `next`. */
  const finish = (next: Shade) => {
    if (draft === null) return;
    held.current.clear();
    previewed.current = false;
    setDraft(null);
    const change = changeOf(draft.part, next);
    const same =
      change.hex === undefined ? change.alpha === draft.from.alpha : change.hex === draft.from.hex;
    if (!same) {
      write(next.hsv, change);
      return;
    }
    setBase(next.hsv);
    onCancel?.();
  };

  /** The pointer and key handlers of the area or a bar. */
  const thumbHandlers = (part: Part) => {
    // Without a colour the hue bar moves only the picker's own hue (P3).
    const mute = part === 'hue' && hex === null;
    const at = (event: PointerEvent, shade = shown): Shade => {
      const { x, y } = placeIn(event.currentTarget, event);
      return placed(part, shade, x, y);
    };
    const begin = (next: Shade) => {
      if (mute) setBase(next.hsv);
      else if (draft === null) preview(part, next, { hex, alpha }, new Set());
      else preview(part, next, draft.from, draft.own);
    };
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
        clearPageSelection(event.currentTarget);
        const now = written.current as Readonly<{ hsv: Hsv; change: ColourChange }> | null;
        event.currentTarget.setPointerCapture(event.pointerId);
        held.current.clear();
        pressed.current = event.pointerId;
        if (now === null) {
          begin(at(event));
          return;
        }
        const from = { hex, alpha, ...now.change };
        // The value still has to take what was just written.
        const own = new Set(Object.values(now.change));
        preview(part, at(event, { hsv: now.hsv, alpha: from.alpha }), from, own);
      },
      onPointerMove: (event: PointerEvent) => {
        if (pressed.current !== event.pointerId) return;
        if (mute || draft !== null) begin(at(event));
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
        // The repeat of a key whose hold is over (Escape, an undo) writes nothing more.
        if (!mute && event.repeat && draft === null) return;
        if (!mute) held.current.add(event.code);
        begin(next);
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
    // A text field has read them itself (V164-K8).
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
  const { hsv } = shown;
  const s = Math.round(hsv.s * 100);
  const v = Math.round(hsv.v * 100);
  const part = (name: string) => `${testId}-dialog-${name}`;
  /** What the lists show as the current colour; without an alpha to change it is the hex alone. */
  const current = empty ? null : hexOfHsv(hsv);
  const shownId =
    current === null || (withAlpha && shown.alpha === null)
      ? null
      : colourId(current, shown.alpha ?? 1);
  // By what they show, so colours that differ only in an alpha that cannot be changed are one (D1).
  const pageColours = new Map<string, Color>();
  for (const color of lists?.page ?? []) {
    const id = colourId(colorHex(color), withAlpha ? color.a : 1);
    if (!pageColours.has(id)) pageColours.set(id, color);
  }
  const page = [...pageColours].map(([id, color], index): Entry => {
    const to = colorHex(color);
    return {
      key: id,
      name:
        withAlpha && color.a !== 1
          ? t('colour.withAlpha', { colour: to, alpha: percentText(color.a) })
          : to,
      paint: withAlpha ? color : { ...color, a: 1 },
      current: id === shownId,
      testId: part(`page-${index + 1}`),
      pick: () => void writeColour(hsvOfHex(to, base), withAlpha ? color.a : undefined),
    };
  });
  const palette = (lists?.palette ?? []).map((colour): Entry => {
    const to = colour.toLowerCase();
    const [r, g, b] = rgbOfHex(to);
    return {
      key: to,
      name: to,
      paint: { r: r / 255, g: g / 255, b: b / 255, a: 1 },
      current: to === current,
      testId: part(`swatch-${to.slice(1)}`),
      pick: () => void writeHex(to),
    };
  });
  const bindable = (
    kind: 'style' | 'variable',
    items: readonly Readonly<{ id: string; name: string; paint: Paint }>[] = [],
  ) =>
    onBind === undefined
      ? []
      : items.map(({ id, name, paint }, index): Entry => ({
          key: id,
          name,
          paint,
          current: lists?.bound?.kind === kind && lists.bound.id === id,
          testId: part(`${kind}-${index + 1}`),
          pick: () => onBind(kind, id),
        }));
  const styles = bindable('style', lists?.styles);
  const variables = bindable(
    'variable',
    lists?.variables?.map(({ id, name, color }) => ({ id, name, paint: color })),
  );
  const alphaText = shown.alpha === null ? null : percentText(roundAlpha(shown.alpha));
  const alphaField = withAlpha && (
    <label style={{ flex: model === 'hex' ? '0 1 48px' : '1 1 0', minWidth: 0 }}>
      <span aria-hidden="true">A %</span>
      <TextField
        label={t('field.alpha')}
        number={NUMBERS.opacity}
        identity={testId}
        value={alphaText}
        {...(empty ? { none: '' } : {})}
        disabled={empty}
        inputStyle={FILL}
        commit={(text) => {
          const to = parsePercent(text);
          return to !== null && write(base, { alpha: roundAlpha(to) });
        }}
      />
    </label>
  );
  return (
    <div
      className="vs-colour-picker"
      style={{ display: 'flex', flexDirection: 'column', minHeight: 0, maxHeight: 420 }}
      onKeyDown={onKeyDown}
    >
      <div
        className="vs-colour-area"
        role="slider"
        tabIndex={0}
        aria-label={t('colour.area')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={s}
        aria-valuetext={
          empty ? t('colour.none') : t('colour.areaValue', { saturation: s, brightness: v })
        }
        data-testid={part('area')}
        {...thumbHandlers('area')}
        style={{
          position: 'relative',
          flex: 'none',
          height: 140,
          touchAction: 'none',
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), hsl(${hsv.h} 100% 50%)`,
        }}
      >
        {!empty && (
          <span aria-hidden="true" className="vs-colour-thumb" style={thumb(hsv.s, 1 - hsv.v)} />
        )}
      </div>
      <div
        className="vs-colour-hue"
        role="slider"
        tabIndex={0}
        aria-label={t('colour.hue')}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        data-testid={part('hue')}
        {...thumbHandlers('hue')}
        style={{
          position: 'relative',
          flex: 'none',
          height: 12,
          touchAction: 'none',
          background: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)',
        }}
      >
        <span aria-hidden="true" className="vs-colour-thumb" style={thumb(hsv.h / 360, 0.5)} />
      </div>
      {withAlpha && (
        <div
          className="vs-colour-alpha"
          role="slider"
          tabIndex={empty ? -1 : 0}
          aria-label={t('field.alpha')}
          aria-disabled={empty}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round((shown.alpha ?? 1) * 100)}
          aria-valuetext={
            empty
              ? t('colour.none')
              : shown.alpha === null
                ? t('field.mixedTitle')
                : `${alphaText} %`
          }
          data-testid={part('alpha')}
          {...(empty ? {} : thumbHandlers('alpha'))}
          style={{
            position: 'relative',
            flex: 'none',
            height: 12,
            touchAction: 'none',
            background: `linear-gradient(to right, transparent, ${hexOfHsv(hsv)}), ${CHECKERS}`,
          }}
        >
          {shown.alpha !== null && (
            <span aria-hidden="true" className="vs-colour-thumb" style={thumb(shown.alpha, 0.5)} />
          )}
        </div>
      )}
      <div
        className="vs-colour-fields"
        style={{ display: 'flex', flex: 'none', flexWrap: 'wrap', alignItems: 'flex-end' }}
      >
        {screenPick && pickFromScreen !== null && (
          <button
            type="button"
            aria-label={t('colour.fromScreen')}
            title={t('colour.fromScreen')}
            data-testid={part('screen-pick')}
            onClick={() => pickFromScreen((to) => void writeHex(to))}
          >
            <Icon name="eyedropper" />
          </button>
        )}
        <select
          aria-label={t('colour.model')}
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
          <span style={{ flex: '1 1 60px', minWidth: 0 }}>
            <TextField
              label="Hex"
              identity={testId}
              value={empty ? null : hexOfHsv(hsv)}
              none=""
              inputStyle={FILL}
              commit={(text) => {
                const to = readHex(text);
                if (to === null || (to.alpha !== undefined && !withAlpha)) return false;
                return writeColour(hsvOfHex(to.hex, base), to.alpha);
              }}
            />
          </span>
        ) : null}
        {model === 'hex' ? (
          alphaField
        ) : (
          <div style={{ display: 'flex', flex: '1 1 100%' }}>
            {fields.map((field) => (
              <label key={field.label} style={{ flex: '1 1 0', minWidth: 0 }}>
                <span aria-hidden="true">{field.caption}</span>
                <TextField
                  label={t(field.label)}
                  number={field.number}
                  identity={testId}
                  value={empty ? null : String(Math.round(field.read(hsv)))}
                  none=""
                  inputStyle={FILL}
                  commit={(text) => {
                    const typed = Number(text);
                    const { min, max } = field.number;
                    if (text.trim() === '' || !(typed >= min && typed <= max)) return false;
                    if (field.number === NUMBERS.channel && !Number.isInteger(typed)) return false;
                    return writeColour(field.write(base, typed));
                  }}
                />
              </label>
            ))}
            {alphaField}
          </div>
        )}
      </div>
      {page.length + palette.length + styles.length + variables.length > 0 && (
        <div className="vs-colour-lists" style={{ overflowY: 'auto', minHeight: 80 }}>
          <ColourList label={t('colour.onPage')} entries={page} />
          <ColourList label={t('colour.palette')} entries={palette} />
          <ColourList label={t('colour.styles')} entries={styles} rows />
          <ColourList label={t('colour.variables')} entries={variables} rows />
        </div>
      )}
    </div>
  );
}

/** A colour, style or variable to pick with one click. */
type Entry = Readonly<{
  key: string;
  /** What it is called: its accessible name, and the text of a style's or variable's row. */
  name: string;
  paint: Paint;
  current: boolean;
  testId: string;
  pick: () => void;
}>;

/** V149-D1: what tells a colour of the list from another: its hex and its alpha as shown. */
const colourId = (hex: string, alpha: number) =>
  alpha === 1 ? hex : `${hex} ${percentText(alpha)}`;

/** A paint as a CSS background over checkers, which show through its alpha. */
function paintOverCheckers(paint: Paint): string {
  const css = paintCss(paint);
  return `${isGradient(paint) ? css : `linear-gradient(${css}, ${css})`}, ${CHECKERS}`;
}

/**
 * A list of the picker: squares, or with `rows` a square and its name each. It is one Tab stop whose
 * arrow keys move between the entries (V149-D4).
 */
function ColourList({
  label,
  entries,
  rows = false,
}: {
  label: string;
  entries: readonly Entry[];
  rows?: boolean;
}) {
  const [focused, setFocused] = useState<string | null>(null);
  const heading = useId();
  if (entries.length === 0) return null;
  const find = (test: (entry: Entry) => boolean) => entries.findIndex(test);
  const last = find(({ key }) => key === focused);
  const stop =
    last >= 0
      ? last
      : Math.max(
          0,
          find(({ current }) => current),
        );
  return (
    <div role="group" aria-labelledby={heading}>
      <span id={heading} className="vs-colour-heading">
        {label}
      </span>
      <div
        className="vs-colour-list"
        style={rows ? {} : { display: 'flex', flexWrap: 'wrap' }}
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
        {entries.map(({ key, name, paint, current, testId, pick }, index) => {
          const look = { width: 20, height: 20, background: paintOverCheckers(paint) };
          const button = {
            type: 'button',
            title: name,
            'aria-pressed': current,
            'data-testid': testId,
            tabIndex: index === stop ? 0 : -1,
            onFocus: () => setFocused(key),
            onClick: pick,
          } as const;
          return rows ? (
            <button key={key} {...button} className="vs-colour-entry" style={ENTRY_ROW}>
              <span
                aria-hidden="true"
                className="vs-colour-swatch"
                style={{ ...look, flex: 'none', boxSizing: 'border-box' }}
              />
              <span style={ENTRY_NAME}>{name}</span>
            </button>
          ) : (
            <button
              key={key}
              {...button}
              className="vs-colour-swatch"
              aria-label={name}
              style={{ ...look, padding: 0 }}
            />
          );
        })}
      </div>
    </div>
  );
}

const ENTRY_ROW = { display: 'flex', alignItems: 'center', width: '100%' } as const;
/** A long name ends in an ellipsis; the button's title has it whole. */
const ENTRY_NAME = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;
