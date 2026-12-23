import type { TextFlags, TextRun } from './types.js';

// The style of a text run (V-49 contract, docs/plans/viz-v49-text-styles-contract.md, S1, S2):
// one equality and one copy, so no path drops a flag.

/** The on/off styles, in key order. */
export type TextFlag = keyof TextFlags;
export const TEXT_FLAGS: readonly TextFlag[] = ['bold', 'italic', 'underline'];

/** A run's style: everything but its text. */
export type TextRunStyle = Omit<TextRun, 'text'>;

/** The flags of `value` that are on, as a stored run holds them. */
export function textFlagsOf(value: TextFlags): TextFlags {
  return {
    ...(value.bold === true ? { bold: true } : {}),
    ...(value.italic === true ? { italic: true } : {}),
    ...(value.underline === true ? { underline: true } : {}),
  };
}

/** The style of `run`, without its text. */
export function textStyleOf(run: TextRunStyle): TextRunStyle {
  return { family: run.family, size: run.size, color: run.color, ...textFlagsOf(run) };
}

/** Whether two runs have one style (V49-S2); an absent flag equals `false`. */
export function sameTextStyle(a: TextRunStyle, b: TextRunStyle): boolean {
  return (
    a.family === b.family &&
    a.size === b.size &&
    a.color.r === b.color.r &&
    a.color.g === b.color.g &&
    a.color.b === b.color.b &&
    a.color.a === b.color.a &&
    TEXT_FLAGS.every((flag) => (a[flag] === true) === (b[flag] === true))
  );
}
