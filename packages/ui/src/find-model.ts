import type { TextMatch } from '@vector-studio/react';

// V-154 contract (docs/plans/viz-v154-find-replace-text-contract.md), section 4: the pure side of
// the find and replace panel, over the matches of the `findText` query.

/** Whether two matches lie in the same stored text. */
const samePlace = (a: TextMatch, b: TextMatch): boolean =>
  a.id === b.id &&
  a.layer === b.layer &&
  a.property?.id === b.property?.id &&
  a.property?.nested === b.property?.nested;

/** V154-U3: where `current` stands now, or -1: the same place with the same text and `start`. */
export function currentIndex(matches: readonly TextMatch[], current: TextMatch | null): number {
  if (current === null) return -1;
  return matches.findIndex(
    (match) =>
      match === current ||
      (samePlace(match, current) && match.start === current.start && match.text === current.text),
  );
}

/**
 * V154-U3 and U7: the match one `step` from `index`, wrapping; without a current match (-1) from
 * `last`, the place of the one before, 0 at first. -1 without a match.
 */
export function stepMatch(count: number, index: number, last: number, step: 1 | -1): number {
  if (count === 0) return -1;
  const from = Math.min(last, count);
  const to = index >= 0 ? index + step : step === 1 ? from : from - 1;
  return (to + count) % count;
}

/** The first match that can be replaced, or -1. */
export const firstReplaceable = (matches: readonly TextMatch[]): number =>
  matches.findIndex(({ blocked }) => blocked === null);

/**
 * V154-U5: the match to go to in `after`, the matches once `replaced` of `before` was replaced: the
 * first one behind the new words that is not blocked, or -1 at the end.
 */
export function matchBehind(
  before: readonly TextMatch[],
  replaced: TextMatch,
  after: readonly TextMatch[],
): number {
  // The other places keep their matches, so the ones of this place begin where they did.
  const first = before.findIndex((match) => samePlace(match, replaced));
  const tail = replaced.text.length - replaced.end;
  return after.findIndex(
    (match, index) =>
      index >= first &&
      match.blocked === null &&
      (!samePlace(match, replaced) || match.start >= match.text.length - tail),
  );
}

const counted = (count: number) => `${count} ${count === 1 ? 'match' : 'matches'}`;

/** V154-U2: the status line without a result to show. */
export function countText(find: string, count: number, index: number): string {
  if (find === '') return '';
  if (count === 0) return 'No matches';
  return index < 0 ? counted(count) : `${index + 1} of ${count}`;
}

/** V154-U5: the status line when no match is left behind the new words. */
export const endText = (left: number): string =>
  left === 0 ? 'Reached the end' : `Reached the end, ${counted(left)} left`;

/** V154-U6: the status line after "Replace all" with the words `replacement`. */
export function replacedText(matches: readonly TextMatch[], replacement: string): string {
  const free = matches.filter(({ blocked }) => blocked === null);
  const changed = free.filter(({ text, start, end }) => text.slice(start, end) !== replacement);
  const left = matches.length - free.length;
  const done = changed.length === 0 ? 'Nothing to change' : `Replaced ${counted(changed.length)}`;
  return left === 0 ? done : `${done}, ${left} not replaced: locked or from a variable`;
}

/** The most characters of the text shown on each side of a match (V154-U4). */
const AROUND = 24;

/** V154-U4: the words around a match, in one line, cut to `AROUND` characters on each side. */
export function wordsAround({ text, start, end }: TextMatch): Readonly<{
  before: string;
  match: string;
  after: string;
}> {
  const line = (part: string) => part.replaceAll('\n', ' ');
  // By code points, so that no pair is cut.
  const before = [...text.slice(0, start)];
  const after = [...text.slice(end)];
  return {
    before: (before.length > AROUND ? '…' : '') + line(before.slice(-AROUND).join('')),
    match: line(text.slice(start, end)),
    after: line(after.slice(0, AROUND).join('')) + (after.length > AROUND ? '…' : ''),
  };
}

/** V154-U4: what the user should know about the match's layer. */
export const matchMarks = ({ hidden, blocked }: TextMatch): readonly string[] => [
  ...(hidden ? ['Hidden'] : []),
  ...(blocked === 'locked' ? ['Locked'] : blocked === 'variable' ? ['From a variable'] : []),
];

/** V154-S2: the words of a field as the editor takes them: a pasted tab is a space. */
export const fieldWords = (value: string): string =>
  value.replaceAll('\t', ' ').replace(/[\p{Cc}\p{Bidi_Control}]/gu, '');

type KeyLike = Readonly<{
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}>;

/**
 * The chord of a key event in the form of the `keymap` query (M2 contract, section 7): by `key`, so
 * the layout is respected, and by `code` only for a key of an input method or another script.
 */
export function chordOf(event: KeyLike, composing = false): string {
  const { key, code } = event;
  const place = composing || /^(?:Process|Unidentified|[^\0-\x7f])$/u.test(key);
  const token = place
    ? code
    : /^[a-z]$/iu.test(key)
      ? `Key${key.toUpperCase()}`
      : /^\d$/u.test(key)
        ? `Digit${key}`
        : key === ' '
          ? 'Space'
          : key;
  return [
    ...(event.ctrlKey ? ['Ctrl'] : []),
    ...(event.metaKey ? ['Meta'] : []),
    ...(event.altKey ? ['Alt'] : []),
    ...(event.shiftKey ? ['Shift'] : []),
    token,
  ].join('+');
}
