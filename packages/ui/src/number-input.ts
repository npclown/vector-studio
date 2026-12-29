// V-92 contract (docs/plans/viz-v92-number-fields-contract.md), F1 to F4: what a number field makes
// of its text and of the arrow keys. A text is a plain number or a calculation; the field's own
// parser and command still check the result.

/**
 * F3: what `n%` means at the start of a field's text and after `+` or `-`. `value`: n percent of
 * the shown value. `factor`: the number n / 100, for a field that shows a factor such as 0.5.
 * `percent`: the number n, for a field that shows a percentage itself.
 */
export type PercentKind = 'value' | 'factor' | 'percent';

/** How one field reads and steps its number (the table of F1). */
export type NumberRule = Readonly<{
  percent: PercentKind;
  /** What one arrow press adds or takes away; Shift makes it `shiftSteps` times as much. */
  step: number;
  /** How many steps one press with Shift makes; 10 without it. */
  shiftSteps?: number;
  /** How many px of a drag of the field's name make one step; 1 without it (V150-D3). */
  dragPixels?: number;
  /** The lowest value an arrow press gives; `-Infinity` for none. */
  min: number;
  /** The highest value an arrow press gives; `Infinity` for none. */
  max: number;
  /** `min` itself is not allowed, so a step that would reach it does nothing. */
  above?: true;
}>;

const rule = (
  percent: PercentKind,
  step: number,
  min = -Infinity,
  max = Infinity,
  above = false,
): NumberRule => Object.freeze({ percent, step, min, max, ...(above ? { above: true } : {}) });

/** `of` for a field whose one step is a large change (V150-Q1). */
const slow = (of: NumberRule): NumberRule => Object.freeze({ ...of, dragPixels: 4 });

/** The rules of F1's table. */
export const NUMBERS = Object.freeze({
  any: rule('value', 1),
  size: rule('value', 1, 0, Infinity, true),
  length: rule('value', 1, 0),
  miterLimit: rule('value', 1, 1),
  fontSize: rule('value', 1, 0, 4096, true),
  letterSpacing: rule('factor', 0.01, -1, 10),
  lineHeight: slow(rule('factor', 0.1, 0.1, 10)),
  paragraphSpacing: rule('value', 1, 0, 4096),
  maxLines: slow(rule('value', 1, 1, 1000)),
  alpha: rule('factor', 0.01, 0, 1),
  opacity: rule('percent', 1, 0, 100),
  channel: rule('value', 1, 0, 255),
  hue: rule('value', 1, 0, 360),
  tileScale: rule('percent', 1, 1, 10_000),
  imageZoom: rule('percent', 1, 100, 10_000),
  imageAdjust: rule('percent', 1, -100, 100),
  effectOffset: rule('value', 1, -10_000, 10_000),
  effectRadius: rule('value', 1, 0, 1000),
  effectSpread: rule('value', 1, -1000, 1000),
  gap: rule('value', 1, -10_000, 10_000),
  padding: rule('value', 1, 0, 10_000),
  minSize: rule('value', 1, 0, 100_000),
  maxSize: rule('value', 1, 1, 100_000),
  gridSize: rule('value', 1, 0, 10_000, true),
  bandSize: rule('value', 1, 0, 10_000_000, true),
  gridCount: slow(rule('value', 1, 1, 1000)),
  gridSpacing: rule('value', 1, 0, 10_000_000),
  polygonSides: slow(rule('value', 1, 3, 60)),
});

/** The rule of the offset of stop `index`, which stays between its neighbours. */
export const stopOffsetRule = (
  stops: readonly Readonly<{ offset: number }>[],
  index: number,
): NumberRule => rule('factor', 0.01, stops[index - 1]?.offset ?? 0, stops[index + 1]?.offset ?? 1);

/** The rule as the input's `data-number`. */
export const ruleText = ({ percent, step, shiftSteps, min, max, above }: NumberRule): string =>
  `${percent} ${step} ${above === true ? '>' : ''}${min} ${max}` +
  (shiftSteps === undefined ? '' : ` shift ${shiftSteps}`);

const MAX_CALCULATION = 256;
const TOKEN = /\s*(?:((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)|([-+*/()%]))/iuy;

/** Without the noise of binary fractions: 12 significant digits. */
const rounded = (value: number): number => Number(value.toPrecision(12)) + 0;

function tokensOf(text: string): readonly (number | string)[] | null {
  const tokens: (number | string)[] = [];
  const end = text.trimEnd().length;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < end) {
    const match = TOKEN.exec(text);
    if (match === null) return null;
    tokens.push(match[1] === undefined ? match[2]! : Number(match[1]));
  }
  return tokens;
}

/**
 * The value of a field's text (F2, F3): a plain number, else a calculation, or null. `current` is
 * the shown value `n%` starts from, null when the field shows none. The result is rounded to 12
 * significant digits and is not held to any limits: the caller checks the range.
 */
export function readNumberText(
  text: string,
  current: number | null,
  percent: PercentKind,
): number | null {
  if (text.trim() === '') return null;
  const plain = Number(text);
  if (Number.isFinite(plain)) return plain;
  if (text.length > MAX_CALCULATION) return null;
  const tokens = tokensOf(text) ?? [];
  let at = 0;
  let depth = 0;

  /** One number, percentage or parenthesis. `base` is what a leading `n%` is taken of. */
  const factor = (base: number | null, leading: boolean): number | null => {
    let sign = 1;
    while (tokens[at] === '-' || tokens[at] === '+') {
      if (tokens[at] === '-') sign = -sign;
      at += 1;
    }
    const token = tokens[at];
    at += 1;
    if (token === '(') {
      depth += 1;
      const inner = sum();
      depth -= 1;
      if (inner === null || tokens[at] !== ')') return null;
      at += 1;
      return sign * inner;
    }
    if (typeof token !== 'number') return null;
    if (tokens[at] !== '%') return sign * token;
    at += 1;
    if (depth > 0) return null;
    if (!leading || percent === 'factor') return (sign * token) / 100;
    if (percent === 'percent') return sign * token;
    return base === null ? null : (sign * token * base) / 100;
  };

  const product = (base: number | null): number | null => {
    let total = factor(base, true);
    while (total !== null && (tokens[at] === '*' || tokens[at] === '/')) {
      const divide = tokens[at] === '/';
      at += 1;
      const next = factor(null, false);
      if (next === null) return null;
      total = divide ? total / next : total * next;
    }
    return total;
  };

  function sum(): number | null {
    let total = product(current);
    while (total !== null && (tokens[at] === '+' || tokens[at] === '-')) {
      const sign = tokens[at] === '-' ? -1 : 1;
      at += 1;
      const next = product(total);
      if (next === null) return null;
      total += sign * next;
    }
    return total;
  }

  const value = sum();
  return value === null || at !== tokens.length || !Number.isFinite(value) ? null : rounded(value);
}

/**
 * F4: `value` after a press of `steps` steps (negative for ArrowDown), kept within the limits;
 * null when an exclusive limit stops it. A `value` outside the limits comes back at the nearer
 * limit whatever the direction, so a caller that must not move against the arrow compares the
 * result with `value`.
 */
export function stepNumber(value: number, steps: number, limits: NumberRule): number | null {
  const next = rounded(value + steps * limits.step);
  if (limits.above === true && next <= limits.min) return null;
  return Math.min(limits.max, Math.max(limits.min, next));
}

/**
 * V150-D3: `start` after a drag of `steps` whole steps, kept within the limits. Beyond an exclusive
 * limit it is the last step before it; a start outside the limits never moves against the drag.
 */
export function dragNumber(start: number, steps: number, limits: NumberRule): number {
  if (steps === 0) return start;
  const { step, min } = limits;
  let next = stepNumber(start, steps, limits);
  if (next === null) {
    if (start <= min) return start;
    // The most steps down that stay above the limit; rounding can reach it one step early.
    const most = Math.ceil((start - min) / step) - 1;
    next = stepNumber(start, -most, limits) ?? stepNumber(start, 1 - most, limits) ?? start;
  }
  return Math.sign(next - start) === Math.sign(steps) ? next : start;
}
