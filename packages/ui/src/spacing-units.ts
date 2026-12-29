import { readNumberText, type NumberRule } from './number-input.js';
import { LETTER_SPACING_RANGE, LINE_HEIGHT_PX_RANGE, LINE_HEIGHT_RANGE } from './property-model.js';

// V-152 contract (docs/plans/viz-v152-text-spacing-units-contract.md): letter spacing and line height
// shown in percent of the font size or in px. Letter spacing is stored relative to the size in either
// unit; a line height is stored in the unit shown (V161-H5).

export type SpacingUnit = '%' | 'px';
export type SpacingKind = 'letterSpacing' | 'lineHeight';

/**
 * What a spacing field shows: the value as stored, null when mixed, and the font size that a px
 * value is computed by. For a line height in px, `stored` is its `lineHeightPx`.
 */
export type Spacing = Readonly<{
  kind: SpacingKind;
  stored: number | null;
  unit: SpacingUnit;
  /** Null for a letter spacing of several sizes; the unit is then percent (V152-B3). */
  size: number | null;
}>;

/** The limits of the stored value. */
const rangeOf = ({ kind, unit }: Pick<Spacing, 'kind' | 'unit'>) =>
  kind === 'letterSpacing'
    ? LETTER_SPACING_RANGE
    : unit === 'px'
      ? LINE_HEIGHT_PX_RANGE
      : LINE_HEIGHT_RANGE;

/** 12 significant digits, as V92-F2 rounds. */
const rounded = (value: number): number => Number(value.toPrecision(12)) + 0;
const twoDecimals = (value: number): string => String(Number(value.toFixed(2)) + 0);

/** The shown number of the font size, or of a multiple of 1. */
const scaleOf = (unit: SpacingUnit, size: number | null): number =>
  unit === '%' ? 100 : (size ?? Number.NaN);

/** The shown number of a stored 1. */
const storedScale = ({ kind, unit, size }: Spacing): number =>
  kind === 'lineHeight' && unit === 'px' ? 1 : scaleOf(unit, size);

const held = (value: number, [min, max]: readonly [number, number]): number =>
  Math.min(max, Math.max(min, value));

/**
 * V161-H5: a line height as the unit button stores it in the other unit: the shown px value, or the
 * px value over the size, each held in its range.
 */
export function convertedLineHeight(field: Spacing): Spacing {
  const { stored, unit, size } = field;
  const other = unit === '%' ? 'px' : '%';
  const next = { ...field, unit: other } as const;
  if (stored === null || size === null) return { ...next, stored: null };
  const value = other === 'px' ? Number((stored * size).toFixed(2)) : stored / size;
  return { ...next, stored: held(value, rangeOf(next)) };
}

/**
 * V161-H5: the line height that a text naming the other unit stores, in that unit; null for a text
 * that is none.
 */
export function typedLineHeight(text: string, field: Spacing): Spacing | null {
  const other = convertedLineHeight(field);
  const value = readSpacing(text, other);
  const stored = value === null ? null : storedSpacing(value, other);
  return stored === null ? null : { ...other, stored };
}

/** V152-B1: the shown text, or null for mixed values. */
export const spacingText = (field: Spacing): string | null =>
  field.stored === null ? null : twoDecimals(field.stored * storedScale(field));

/** V152-B5 and B6: the limits and steps in the shown unit. */
export function spacingRule(field: Spacing): NumberRule {
  const { kind, unit } = field;
  const scale = storedScale(field);
  const [min, max] = rangeOf(field);
  const limits = { min: rounded(min * scale), max: rounded(max * scale) };
  if (unit === '%') return { percent: 'percent', step: 1, ...limits };
  return kind === 'lineHeight'
    ? { percent: 'value', step: 1, dragPixels: 4, ...limits }
    : { percent: 'value', step: 0.1, ...limits };
}

/** `px` after a number or a parenthesis; before a `%` it stays and is refused. */
const PX = /(?<=[\d.)]\s*)px(?!\s*%)/giu;
const ONLY_PERCENT = /^\s*[-+]?\s*(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?\s*%\s*$/iu;

/** V152-B4: the unit a text names, or null when it leaves the shown one. */
export const namedUnit = (text: string): SpacingUnit | null =>
  text.search(PX) >= 0 ? 'px' : ONLY_PERCENT.test(text) ? '%' : null;

/** V152-B4: the number of a typed text in the shown unit, or null. */
export function readSpacing(text: string, spacing: Spacing): number | null {
  const { unit: shown, size } = spacing;
  const unit = namedUnit(text) ?? shown;
  if (unit === 'px' && size === null) return null;
  const current = spacingText(
    unit !== shown && spacing.kind === 'lineHeight'
      ? convertedLineHeight(spacing)
      : { ...spacing, unit },
  );
  const value = readNumberText(
    unit === 'px' ? text.replace(PX, ' ') : text,
    current === null ? null : Number(current),
    unit === 'px' ? 'value' : 'percent',
  );
  if (value === null || unit === shown) return value;
  return rounded((value / scaleOf(unit, size)) * scaleOf(shown, size));
}

/** V152-B5: the stored value of a number in the shown unit, or null beyond the limits. */
export function storedSpacing(value: number, spacing: Spacing): number | null {
  const stored = rounded(value / storedScale(spacing));
  if (!Number.isFinite(stored)) return null;
  const limit = held(stored, rangeOf(spacing));
  // A shown limit has two decimals, which can lie just past it.
  const shown =
    limit === stored || spacingText({ ...spacing, stored: limit }) === twoDecimals(value);
  return shown ? limit : null;
}

/** Whether `next` is the stored value but for V92-F2's rounding, so there is nothing to write. */
export const sameSpacing = (next: number, { stored }: Spacing): boolean =>
  stored !== null && next === rounded(stored);
