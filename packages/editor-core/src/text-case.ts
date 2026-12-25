import type { TextCase, TextRun } from '@vector-studio/model';

// The display text of a text node (V-115 contract, docs/plans/viz-v115-text-case-spacing-contract.md,
// V115-L1): the node text with each run's `case` applied by a rule that keeps every UTF-16 offset,
// so the layout, the caret and the scene need no mapping between the two.

const LETTER = /^\p{L}$/u;
const MARK = /^\p{M}$/u;
const NUMBER = /^\p{N}$/u;
const FORMAT = /^\p{Cf}$/u;
const GEORGIAN = /^\p{Script=Georgian}$/u;
const TITLE_LETTER = /^\p{Lt}$/u;

/** The title-case forms that differ from the upper-case ones. */
const TITLE_DIGRAPHS: Readonly<Record<string, string>> = { ǆ: 'ǅ', ǉ: 'ǈ', ǌ: 'ǋ', ǳ: 'ǲ' };

/** `mapped` when it is as long as `codePoint`, else `codePoint`. */
const sameLength = (codePoint: string, mapped: string): string =>
  mapped.length === codePoint.length ? mapped : codePoint;

const upper = (codePoint: string): string => sameLength(codePoint, codePoint.toUpperCase());
const lower = (codePoint: string): string => sameLength(codePoint, codePoint.toLowerCase());

function title(codePoint: string): string {
  if (GEORGIAN.test(codePoint) || TITLE_LETTER.test(codePoint)) return codePoint;
  return TITLE_DIGRAPHS[codePoint] ?? upper(codePoint);
}

/** Whether a code point continues a word: a letter, a mark or a number. */
const inWord = (codePoint: string): boolean =>
  LETTER.test(codePoint) || MARK.test(codePoint) || NUMBER.test(codePoint);

const isApostrophe = (codePoint: string): boolean => codePoint === "'" || codePoint === '\u2019';

/**
 * V115-L1: the runs with their display text. A run without `case` is returned itself, and runs
 * none of which has a case are returned as the same array.
 */
export function displayRuns(runs: readonly TextRun[]): readonly TextRun[] {
  if (runs.every((run) => run.case === undefined || run.case === 'none')) return runs;
  // For title case: the last two code points before the current one that are not format
  // characters, through every run.
  let before: string | null = null;
  let beforeThat: string | null = null;
  return runs.map((run) => {
    const mode: TextCase = run.case ?? 'none';
    let out = '';
    for (const codePoint of run.text) {
      if (mode === 'none' || MARK.test(codePoint)) {
        out += codePoint;
      } else if (mode === 'upper') {
        out += upper(codePoint);
      } else if (mode === 'lower') {
        out += lower(codePoint);
      } else {
        const continues =
          before !== null &&
          (inWord(before) || (isApostrophe(before) && beforeThat !== null && inWord(beforeThat)));
        out += LETTER.test(codePoint) && !continues ? title(codePoint) : codePoint;
      }
      if (!FORMAT.test(codePoint)) {
        beforeThat = before;
        before = codePoint;
      }
    }
    return mode === 'none' || out === run.text ? run : { ...run, text: out };
  });
}

/** The display text of `runs` (V115-L1), of the node text's length. */
export function displayText(runs: readonly TextRun[]): string {
  return displayRuns(runs)
    .map((run) => run.text)
    .join('');
}
