// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md): CSS colours as numbers, and
// the WCAG 2 contrast of two of them.

/** Red, green and blue from 0 to 255, and alpha from 0 to 1. */
export type Rgba = readonly [number, number, number, number];

/** A colour written as `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb(…)` or `rgba(…)` with commas. */
export function rgbaOf(css: string): Rgba {
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.exec(css)?.[1];
  if (hex !== undefined) {
    const digits = hex.length < 6 ? [...hex].map((digit) => digit + digit).join('') : hex;
    const [r, g, b, a = 255] = digits.match(/../gu)!.map((pair) => Number.parseInt(pair, 16));
    return [r!, g!, b!, a / 255];
  }
  const parts = /^rgba?\(([^()]+)\)$/u.exec(css)?.[1]?.split(',').map(Number) ?? [];
  const [r, g, b, a = 1] = parts;
  if (![3, 4].includes(parts.length) || parts.some(Number.isNaN)) {
    throw new Error(`not a colour: ${css}`);
  }
  return [r!, g!, b!, a];
}

/** `top`, at `opacity`, laid over the opaque `below`. */
export function over(top: Rgba, below: Rgba, opacity = 1): Rgba {
  const alpha = top[3] * opacity;
  const mix = (at: 0 | 1 | 2) => top[at] * alpha + below[at] * (1 - alpha);
  return [mix(0), mix(1), mix(2), 1];
}

function luminance([r, g, b]: Rgba): number {
  const [x, y, z] = [r, g, b].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * x! + 0.7152 * y! + 0.0722 * z!;
}

/** The WCAG 2 contrast ratio of two opaque colours, from 1 to 21. */
export function contrast(one: Rgba, other: Rgba): number {
  const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (high! + 0.05) / (low! + 0.05);
}
