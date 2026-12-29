import { readNumberText, type NumberRule } from './number-input.js';
import { LETTER_SPACING_RANGE, LINE_HEIGHT_RANGE } from './property-model.js';

// V-152 contract (docs/plans/viz-v152-text-spacing-units-contract.md): letter spacing and line height
// are stored relative to the font size and shown in percent of it or in px.

export type SpacingUnit = '%' | 'px';
export type SpacingKind = 'letterSpacing' | 'lineHeight';

/** What a spacing field shows: the value as stored, null when mixed, and the texts' one font size. */
export type Spacing = Readonly<{
  kind: SpacingKind;
  stored: number | null;
  unit: SpacingUnit;
  /** Null when the characters have several sizes; the unit is then percent (V152-B3). */
  size: number | null;
}>;

const RANGES = { letterSpacing: LETTER_SPACING_RANGE, lineHeight: LINE_HEIGHT_RANGE } as const;

/** 12 significant digits, as V92-F2 rounds. */
const rounded = (value: number): number => Number(value.toPrecision(12)) + 0;
const twoDecimals = (value: number): string => String(Number(value.toFixed(2)) + 0);

/** The shown number of a stored 1. */
const scaleOf = (unit: SpacingUnit, size: number | null): number =>
  unit === '%' ? 100 : (size ?? Number.NaN);

/** V152-B1: the shown text, or null for mixed values. */
export const spacingText = ({ stored, unit, size }: Spacing): string | null =>
  stored === null ? null : twoDecimals(stored * scaleOf(unit, size));

/** V152-B5 and B6: the limits and steps in the shown unit. */
export function spacingRule({ kind, unit, size }: Spacing): NumberRule {
  const scale = scaleOf(unit, size);
  const [min, max] = RANGES[kind];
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
  const current = spacingText({ ...spacing, unit });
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
  const [min, max] = RANGES[spacing.kind];
  const stored = rounded(value / scaleOf(spacing.unit, spacing.size));
  if (!Number.isFinite(stored)) return null;
  const limit = Math.min(max, Math.max(min, stored));
  // A shown limit has two decimals, which can lie just past it.
  const shown =
    limit === stored || spacingText({ ...spacing, stored: limit }) === twoDecimals(value);
  return shown ? limit : null;
}

/** Whether `next` is the stored value but for V92-F2's rounding, so there is nothing to write. */
export const sameSpacing = (next: number, { stored }: Spacing): boolean =>
  stored !== null && next === rounded(stored);
