// V-152 contract (docs/plans/viz-v152-text-spacing-units-contract.md), V152-A01: letter spacing and
// line height shown and read in percent and px. Since V-161 U4 a line height in px is stored in px
// (V161-H5): `stored` of such a field is that value.
import { describe, expect, it } from 'vitest';
import { ruleText } from '../../packages/ui/src/number-input.js';
import {
  convertedLineHeight,
  namedUnit,
  readSpacing,
  sameSpacing,
  spacingRule,
  spacingText,
  storedSpacing,
  typedLineHeight,
  type Spacing,
  type SpacingKind,
  type SpacingUnit,
} from '../../packages/ui/src/spacing-units.js';

const spacing = (
  kind: SpacingKind,
  stored: number | null,
  unit: SpacingUnit,
  size: number | null,
): Spacing => ({ kind, stored, unit, size });
/** What the document holds after `text` is committed, or null when it is refused. */
const typed = (text: string, field: Spacing) => {
  if (field.kind === 'lineHeight' && (namedUnit(text) ?? field.unit) !== field.unit) {
    return typedLineHeight(text, field)?.stored ?? null;
  }
  const value = readSpacing(text, field);
  return value === null ? null : storedSpacing(value, field);
};
const line = (unit: SpacingUnit, stored = unit === '%' ? 1.2 : 38.4, size: number | null = 32) =>
  spacing('lineHeight', stored, unit, size);
const letters = (unit: SpacingUnit, stored = 0.03, size: number | null = 32) =>
  spacing('letterSpacing', stored, unit, size);

describe('V152-A01 units of letter spacing and line height', () => {
  it('shows two decimals in either unit', () => {
    expect(spacingText(letters('%'))).toBe('3');
    expect(spacingText(letters('px'))).toBe('0.96');
    expect(spacingText(letters('px', -0.00001))).toBe('0');
    expect(spacingText(line('%'))).toBe('120');
    expect(spacingText(line('px'))).toBe('38.4');
    expect(spacingText(line('px', 15.996, 13.33))).toBe('16');
    expect(spacingText(spacing('lineHeight', null, '%', 32))).toBeNull();
  });

  it.each<[string, Spacing, number | null]>([
    ['3', letters('%'), 0.03],
    ['-5%', letters('%'), -0.05],
    ['3px', letters('%'), 0.09375],
    [' 3 PX ', letters('%'), 0.09375],
    ['3', letters('px'), 0.09375],
    ['-5 %', letters('px'), -0.05],
    ['24px', line('%'), 24],
    ['20px+4', line('%'), 24],
    ['20+4px', line('%'), 24],
    ['(20+4)px', line('px'), 24],
    ['120%', line('px', 64), 1.2],
    ['120%+10', line('%'), 1.3],
    // A leading percentage in a longer text, of the field's value.
    ['50%+4px', line('%'), 23.2],
    ['50%+4px', line('px'), 23.2],
    ['50%+4', line('px'), 23.2],
    ['24+10%', line('px'), 26.4],
    ['50000px', line('%'), null],
    ['0.05px', line('%'), null],
    ['5%', line('px'), null],
    ['1.5', line('%'), null],
    ['px', line('%'), null],
    ['2px3', line('px'), null],
    ['24px0', line('px'), null],
    ['24em', line('px'), null],
    ['24px%', line('px'), null],
    ['', line('%'), null],
    ['3px', letters('%', 0.03, null), null],
    ['110', letters('%', 0.03, null), 1.1],
  ])('reads %j', (text, field, stored) => {
    const value = typed(text, field);
    if (stored === null) expect(value).toBeNull();
    else expect(value).toBeCloseTo(stored, 11);
  });

  it('names a unit only for px and a lone percentage', () => {
    expect(['24px', '20+4px', '120%', ' -5 % ', '.5%'].map(namedUnit)).toEqual([
      'px',
      'px',
      '%',
      '%',
      '%',
    ]);
    expect(['24', '24+10%', '120%+1', 'px'].map(namedUnit)).toEqual([null, null, null, null]);
  });

  const SIZES = [32, 12, 7, 13.33, 12.3456, 0.7, 4096];
  /** The limits of the stored value; those of a line height in px do not follow the size. */
  const limits = (kind: SpacingKind, unit: SpacingUnit) =>
    kind === 'letterSpacing' ? [-1, 10] : unit === '%' ? [0.1, 10] : [0.1, 40_960];

  it.each(SIZES)('takes each limit and nothing beyond it at size %d', (size) => {
    for (const kind of ['letterSpacing', 'lineHeight'] as const) {
      for (const shown of ['%', 'px'] as const) {
        const field = spacing(kind, 1, shown, size);
        for (const unit of ['%', 'px'] as const) {
          const [min, max] = limits(kind, unit);
          for (const [limit, sign] of [
            [min!, -1],
            [max!, 1],
          ] as const) {
            const scale = unit === '%' ? 100 : kind === 'lineHeight' ? 1 : size;
            const at = Number((limit * scale).toPrecision(12));
            expect(typed(`${at}${unit}`, field), `${at}${unit}`).toBe(limit);
            // By 0.02 in either unit, so that no two decimals hide it.
            const by = 0.02 * scale * Math.max(1 / 100, 1 / size, 1 / scale);
            const past = Number((at + sign * by).toPrecision(12));
            expect(typed(`${past}${unit}`, field), `${past}${unit}`).toBeNull();
          }
        }
      }
    }
  });

  it.each(SIZES)('reads its own text back at size %d', (size) => {
    for (const kind of ['letterSpacing', 'lineHeight'] as const) {
      for (const unit of ['%', 'px'] as const) {
        for (const stored of [...limits(kind, unit), 0.1, 1 / 3, 0.19375, 1.2, 9.9999]) {
          const field = spacing(kind, stored, unit, size);
          const text = spacingText(field)!;
          const next = typed(text, field);
          expect(next, `${stored} as ${text}${unit}`).not.toBeNull();
          expect(spacingText({ ...field, stored: next })).toBe(text);
        }
      }
    }
  });

  it('does not take a number inside the limits for a limit that looks the same', () => {
    expect(typed('0', letters('px', 1, 0.004))).toBe(0);
  });

  it('knows the stored value again', () => {
    const field = letters('%', 0.09375);
    expect(spacingText(field)).toBe('9.38');
    expect(sameSpacing(typed('3px', field)!, field)).toBe(true);
    expect(sameSpacing(typed('9.38', field)!, field)).toBe(false);
    const third = letters('px', 1 / 3, 30);
    expect(sameSpacing(typed('10', third)!, third)).toBe(true);
    expect(sameSpacing(1, spacing('lineHeight', null, '%', 1))).toBe(false);
  });

  it('steps in the shown unit', () => {
    expect(ruleText(spacingRule(letters('%')))).toBe('percent 1 -100 1000');
    expect(ruleText(spacingRule(letters('px')))).toBe('value 0.1 -32 320');
    expect(ruleText(spacingRule(line('%')))).toBe('percent 1 10 1000');
    expect(ruleText(spacingRule(line('px')))).toBe('value 1 0.1 40960');
    expect(spacingRule(line('px')).dragPixels).toBe(4);
    expect(spacingRule(line('%')).dragPixels).toBeUndefined();
  });

  // V161-H5.
  it('converts a line height for the unit button', () => {
    const to = (field: Spacing) => {
      const { unit, stored } = convertedLineHeight(field);
      return [unit, stored];
    };
    expect(to(line('%'))).toEqual(['px', 38.4]);
    // To the two decimals that are shown, and back over the size.
    expect(to(line('%', 1.2, 13.33))).toEqual(['px', 16]);
    expect(to(line('px', 24))).toEqual(['%', 0.75]);
    expect(to(line('%', 0.1, 0.5))).toEqual(['px', 0.1]);
    expect(to(line('%', 10, 4096))).toEqual(['px', 40_960]);
    expect(to(line('px', 40_960, 12))).toEqual(['%', 10]);
    expect(to(line('px', 0.1, 12))).toEqual(['%', 0.1]);
    expect(to(spacing('lineHeight', null, 'px', 12))).toEqual(['%', null]);
  });
});
