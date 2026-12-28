// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md), P3 and P4: the colour picker's
// arithmetic. A colour is written as `#rrggbb`; the picker works in HSV, which keeps a hue for a
// grey and a saturation for black.

/** Hue 0 to 360, saturation and brightness 0 to 1. */
export type Hsv = Readonly<{ h: number; s: number; v: number }>;
/** Hue 0 to 360, saturation and lightness 0 to 1. */
export type Hsl = Readonly<{ h: number; s: number; l: number }>;
/** Whole numbers 0 to 255. */
export type Rgb = readonly [number, number, number];

export const WHITE: Hsv = Object.freeze({ h: 0, s: 0, v: 1 });

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** An alpha as the picker writes it: four decimals (V149-P3). */
export const roundAlpha = (alpha: number): number => Math.round(alpha * 10_000) / 10_000;

/**
 * A typed hex text, 3, 6 or 8 digits with or without `#`: the colour as `#rrggbb` and, of 8 digits,
 * the alpha; null for another text.
 */
export function readHex(text: string): Readonly<{ hex: string; alpha?: number }> | null {
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.exec(text.trim())?.[1];
  if (digits === undefined) return null;
  const lower = digits.toLowerCase();
  if (lower.length === 3) return { hex: `#${lower.replace(/./gu, '$&$&')}` };
  const hex = `#${lower.slice(0, 6)}`;
  return lower.length === 6
    ? { hex }
    : { hex, alpha: roundAlpha(Number.parseInt(lower.slice(6), 16) / 255) };
}

/** The channels of `#rrggbb`. */
export function rgbOfHex(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

export const hexOfRgb = (rgb: Rgb): string =>
  `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;

export function rgbOfHsv({ h, s, v }: Hsv): Rgb {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * v * (1 - s * clamp(Math.min(k, 4 - k), 0, 1)));
  };
  return [channel(5), channel(3), channel(1)];
}

/** `rgb` in HSV. A grey takes its hue, and black also its saturation, from `keep`. */
export function hsvOfRgb([r, g, b]: Rgb, keep: Hsv = WHITE): Hsv {
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (max === 0) return { h: keep.h, s: keep.s, v: 0 };
  if (range === 0) return { h: keep.h, s: 0, v: max / 255 };
  const sixth =
    max === r
      ? (g - b) / range + (g < b ? 6 : 0)
      : max === g
        ? (b - r) / range + 2
        : (r - g) / range + 4;
  return { h: sixth * 60, s: range / max, v: max / 255 };
}

export const hexOfHsv = (hsv: Hsv): string => hexOfRgb(rgbOfHsv(hsv));

export const hsvOfHex = (hex: string, keep?: Hsv): Hsv => hsvOfRgb(rgbOfHex(hex), keep);

/** `hsv` in HSL; white and black take the saturation of the HSV colour, which HSL cannot tell. */
export function hslOfHsv({ h, s, v }: Hsv): Hsl {
  const l = v * (1 - s / 2);
  const span = Math.min(l, 1 - l);
  return { h, s: span === 0 ? s : (v - l) / span, l };
}

export function hsvOfHsl({ h, s, l }: Hsl): Hsv {
  const v = l + s * Math.min(l, 1 - l);
  return { h, s: v === 0 ? s : 2 * (1 - l / v), v };
}
