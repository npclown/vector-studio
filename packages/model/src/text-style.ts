import { samePaint } from './paint.js';
import type {
  NamedTextStyle,
  OverrideTypography,
  TextCase,
  TextFlags,
  TextNodeV8,
  TextParagraph,
  TextRun,
  TextTraits,
  TextWeight,
  Typography,
} from './types.js';

// The style of a text run (V-49 contract, docs/plans/viz-v49-text-styles-contract.md, S1, S2; V-70
// contract, docs/plans/viz-v70-text-formatting-contract.md, S1, S2): one equality and one copy, so
// no path drops a trait.

/** The on/off styles, in key order. */
export type TextFlag = keyof TextFlags;
export const TEXT_FLAGS: readonly TextFlag[] = ['italic', 'underline', 'strikethrough'];

/** V70-S2: the weights, lightest first. */
export const TEXT_WEIGHTS: readonly TextWeight[] = [100, 200, 300, 400, 500, 600, 700, 800, 900];
export function isTextWeight(value: unknown): value is TextWeight {
  return (TEXT_WEIGHTS as readonly unknown[]).includes(value);
}

/** V115-S1: the cases, as typed first. */
export const TEXT_CASES: readonly TextCase[] = ['none', 'upper', 'lower', 'title'];
export function isTextCase(value: unknown): value is TextCase {
  return (TEXT_CASES as readonly unknown[]).includes(value);
}

/** V115-S2: the greatest space between paragraphs, in page units. */
export const MAX_PARAGRAPH_SPACING = 4096;

/** V115-S5: the greatest `maxLines` of a truncated text. */
export const MAX_TEXT_LINES = 1000;

/** What the style toggles switch (V70-E2): bold is a weight of 600 or more. */
export type TextStyleKey = 'bold' | TextFlag;
export const TEXT_STYLE_KEYS: readonly TextStyleKey[] = ['bold', ...TEXT_FLAGS];

export function textStyleKeyOn(style: TextTraits, key: TextStyleKey): boolean {
  return key === 'bold' ? (style.weight ?? 400) >= 600 : style[key] === true;
}

/** The style fields that turn `key` on or off. */
export function textStyleKeyPatch(key: TextStyleKey, on: boolean): TextTraits {
  return key === 'bold' ? { weight: on ? 700 : 400 } : { [key]: on };
}

/** A run's style: everything but its text. */
export type TextRunStyle = Omit<TextRun, 'text'>;

/** The weight, flags and case of `value` as a stored run holds them: no 400, `false` or `none`. */
export function textTraitsOf(value: TextTraits): TextTraits {
  return {
    ...(value.weight !== undefined && value.weight !== 400 ? { weight: value.weight } : {}),
    ...(value.italic === true ? { italic: true } : {}),
    ...(value.underline === true ? { underline: true } : {}),
    ...(value.strikethrough === true ? { strikethrough: true } : {}),
    ...(value.case !== undefined && value.case !== 'none' ? { case: value.case } : {}),
  };
}

/** The most UTF-16 units of a link. */
const MAX_LINK_LENGTH = 2048;

/**
 * V161-K1: whether a run can hold `value` as its link: an `http://`, `https://` or `mailto:`
 * address of at most 2,048 UTF-16 units with something after that start, and without a space, a C0
 * control, U+007F, U+FFFE, U+FFFF or a lone surrogate.
 */
export function isTextLink(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_LINK_LENGTH &&
    /^(?:https?:\/\/|mailto:)[^]/i.test(value) &&
    // With the `u` flag a paired surrogate is one character, so \p{Cs} is a lone one.
    !/[\0-\x20\x7f\ufffe\uffff\p{Cs}]/u.test(value)
  );
}

/** The least and the greatest letter spacing of a text or a run, in em (M6a-S1, V161-R1). */
export const LETTER_SPACING = [-1, 10] as const;

/** Whether `value` is a letter spacing that a text or a run can hold. */
export function isLetterSpacing(value: unknown): value is number {
  return typeof value === 'number' && value >= LETTER_SPACING[0] && value <= LETTER_SPACING[1];
}

/** V161-H1: the greatest line height in page units: ten times the greatest font size. */
export const MAX_LINE_HEIGHT_PX = 40960;

/** The least and the greatest `lineHeightPx` of a text or a text style. */
export const LINE_HEIGHT_PX_RANGE = Object.freeze([0.1, MAX_LINE_HEIGHT_PX] as const);

/** The `link` and `letterSpacing` keys as a stored run holds them: absent for none (V161-K2, R2). */
export function ownRunFields({
  link,
  letterSpacing,
}: Readonly<{
  link?: string | undefined;
  letterSpacing?: number | undefined;
}>): Pick<TextRun, 'link' | 'letterSpacing'> {
  return {
    ...(link === undefined ? {} : { link }),
    ...(letterSpacing === undefined ? {} : { letterSpacing }),
  };
}

/** `run` without a letter spacing of its own, so that it has its text's (V161-R4, R5). */
export function withoutLetterSpacing<T extends Pick<TextRun, 'letterSpacing'>>(
  run: T,
): Omit<T, 'letterSpacing'> {
  const { letterSpacing: _own, ...rest } = run;
  void _own;
  return rest;
}

/** The effective letter spacing of `run`, a run of `node`: its own, else the node's (V-161). */
export function runLetterSpacing(
  node: Pick<TextNodeV8, 'letterSpacing'>,
  run: Pick<TextRun, 'letterSpacing'>,
): number {
  return run.letterSpacing ?? node.letterSpacing;
}

/** V161-K1, K5: `run` with other words; without words it holds no link. */
export function withRunText(run: TextRun, text: string): TextRun {
  const { link, ...rest } = run;
  return { ...rest, text, ...(link === undefined || text === '' ? {} : { link }) };
}

/** The style of `run`, without its text. */
export function textStyleOf(run: TextRunStyle): TextRunStyle {
  return {
    family: run.family,
    size: run.size,
    color: run.color,
    ...textTraitsOf(run),
    ...ownRunFields(run),
  };
}

/**
 * Whether two runs have one style (V49-S2); an absent weight is 400, an absent flag `false` and an
 * absent case `none` (V115-S1). Two links, or a link and none, differ (V161-K2), and so
 * do two letter spacings of the runs' own (V161-R2).
 */
export function sameTextStyle(a: TextRunStyle, b: TextRunStyle): boolean {
  return (
    a.family === b.family &&
    a.size === b.size &&
    samePaint(a.color, b.color) &&
    (a.weight ?? 400) === (b.weight ?? 400) &&
    TEXT_FLAGS.every((flag) => (a[flag] === true) === (b[flag] === true)) &&
    (a.case ?? 'none') === (b.case ?? 'none') &&
    a.link === b.link &&
    a.letterSpacing === b.letterSpacing
  );
}

/** The part of a typography that runs hold (V81-S1). */
export type RunTypography = Omit<Typography, 'letterSpacing' | 'lineHeight' | 'lineHeightPx'>;

/** The fields of a typography, in key order (V81-S4). */
export const TYPOGRAPHY_KEYS: readonly (keyof Typography)[] = Object.freeze([
  'family',
  'size',
  'weight',
  'italic',
  'letterSpacing',
  'lineHeight',
  'lineHeightPx',
]);

/** The fields of a typography that it can lack. */
export const OPTIONAL_TYPOGRAPHY_KEYS: ReadonlySet<keyof Typography> = new Set([
  'weight',
  'italic',
  'lineHeightPx',
]);

/** Whether two styles agree in the fields a typography sets on runs (V81-S2). */
export function sameRunTypography(
  a: Pick<TextRun, 'family' | 'size'> & TextTraits,
  b: Pick<TextRun, 'family' | 'size'> & TextTraits,
): boolean {
  return (
    a.family === b.family &&
    a.size === b.size &&
    (a.weight ?? 400) === (b.weight ?? 400) &&
    (a.italic === true) === (b.italic === true)
  );
}

/** The typography all `runs` share, or null when they differ (V81-S2). */
export function runTypography(runs: readonly TextRun[]): RunTypography | null {
  const first = runs[0]!;
  if (!runs.every((run) => sameRunTypography(first, run))) return null;
  return {
    family: first.family,
    size: first.size,
    ...(first.weight !== undefined && first.weight !== 400 ? { weight: first.weight } : {}),
    ...(first.italic === true ? { italic: true } : {}),
  };
}

/**
 * The typography of a text node, or null when its runs differ (V81-S2) or one has a letter spacing
 * of its own (V161-R4).
 */
export function typographyOf(
  node: Pick<TextNodeV8, 'runs' | 'letterSpacing' | 'lineHeight' | 'lineHeightPx'>,
): Typography | null {
  const run = runTypography(node.runs);
  if (run === null || node.runs.some((own) => own.letterSpacing !== undefined)) return null;
  const { letterSpacing, lineHeight, lineHeightPx } = node;
  return {
    ...run,
    letterSpacing,
    lineHeight,
    ...(lineHeightPx === undefined ? {} : { lineHeightPx }),
  };
}

export function sameTypography(a: Typography, b: Typography): boolean {
  return (
    sameRunTypography(a, b) &&
    a.letterSpacing === b.letterSpacing &&
    a.lineHeight === b.lineHeight &&
    a.lineHeightPx === b.lineHeightPx
  );
}

/** V172-S2: the record that binds a text of an instance to `style`: its ID and its values. */
export function boundTypography(style: NamedTextStyle): OverrideTypography {
  const { id, family, size, weight = 400, italic = false } = style;
  const { letterSpacing, lineHeight, lineHeightPx } = style;
  return {
    style: id,
    ...{ family, size, weight, italic, letterSpacing, lineHeight },
    ...(lineHeightPx === undefined ? {} : { lineHeightPx }),
  };
}

/** Whether a record that names `style` holds exactly its values (V172-S2). */
export function followsTextStyle(record: OverrideTypography, style: NamedTextStyle): boolean {
  const values = boundTypography(style);
  return TYPOGRAPHY_KEYS.every((key) => record[key] === values[key]);
}

/** `runs` with each run's style mapped, adjacent runs of one style merged (M6a-S1). */
export function mapRuns(runs: readonly TextRun[], map: (run: TextRun) => TextRun): TextRun[] {
  const merged: TextRun[] = [];
  for (const run of runs) {
    const next = map(run);
    const last = merged[merged.length - 1];
    if (last !== undefined && sameTextStyle(last, next)) {
      merged[merged.length - 1] = { ...last, text: last.text + next.text };
    } else {
      merged.push(next);
    }
  }
  return merged;
}

/**
 * V81-E3: `runs` in `style`, keeping each one's text, colour, bars, case and link, and dropping its
 * own letter spacing (V161-R4).
 */
export function withRunTypography(runs: readonly TextRun[], style: RunTypography): TextRun[] {
  return mapRuns(runs, (run) => ({
    text: run.text,
    ...textStyleOf({
      ...withoutLetterSpacing(run),
      family: style.family,
      size: style.size,
      weight: style.weight ?? 400,
      italic: style.italic === true,
    }),
  }));
}

/** The whole text of `runs`. */
export function textOf(runs: readonly Readonly<{ text: string }>[]): string {
  return runs.map(({ text }) => text).join('');
}

/** The number of paragraphs of a text (V70-S4): one more than its LFs. */
export function paragraphCount(runs: readonly Readonly<{ text: string }>[]): number {
  return runs.reduce((count, { text }) => count + text.split('\n').length - 1, 1);
}

/** The `paragraphs` field as a node stores it: absent when no paragraph has a list. */
export function paragraphsField(
  paragraphs: readonly TextParagraph[] | undefined,
): Readonly<{ paragraphs?: readonly TextParagraph[] }> {
  return paragraphs?.some(({ list }) => list !== undefined) === true ? { paragraphs } : {};
}

/**
 * `node` with other words: a paragraph of `runs` has the list of the node's at its index, or its
 * last (V70-S5).
 */
export function withRuns(node: TextNodeV8, runs: readonly TextRun[]): TextNodeV8 {
  const { paragraphs: lists, ...rest } = node;
  if (lists === undefined) return { ...node, runs };
  const carried = Array.from(
    { length: paragraphCount(runs) },
    (_, index) => lists[Math.min(index, lists.length - 1)]!,
  );
  return { ...rest, runs, ...paragraphsField(carried) };
}
