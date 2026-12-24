import type { Command } from '@vector-studio/react';

// V-97 contract (docs/plans/viz-v97-page-reorder-contract.md): the pure parts of reordering pages
// in `PageList`, internal to the package. use-page-drag.ts feeds them pointer positions.

/** One entry's extent along the list's direction, CSS px. */
export type Span = Readonly<{ start: number; end: number }>;

/**
 * The gap nearest to `position` along the list (V97-D1): gap `g` is before entry `g`, and gap
 * `spans.length` after the last entry. Null when that gap is beside the dragged entry, or for a
 * list without entries.
 */
export function pageGapAt(
  spans: readonly Span[],
  dragged: number,
  position: number,
): number | null {
  if (spans.length === 0) return null;
  // The gap is after every entry whose middle the pointer has passed.
  let gap = 0;
  for (const span of spans) {
    if (position < (span.start + span.end) / 2) break;
    gap += 1;
  }
  return gap === dragged || gap === dragged + 1 ? null : gap;
}

/**
 * `movePage` of page `id` to `gap` of `pages` (V97-D3), or null for an unknown page or a gap that
 * leaves it in place. The command's index is into the list without the page.
 */
export function pageDropCommand(
  pages: readonly Readonly<{ id: string }>[],
  id: string,
  gap: number,
): Command | null {
  const from = pages.findIndex((page) => page.id === id);
  if (from < 0 || !Number.isInteger(gap) || gap < 0 || gap > pages.length) return null;
  if (gap === from || gap === from + 1) return null;
  return { type: 'movePage', id, index: gap > from ? gap - 1 : gap };
}

/** What `pageKeyStep` reads of a key press. */
export type PageKey = Readonly<{
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}>;

/** The places a key moves the focused page (V97-D4): -1, 1, or 0 for any other key. */
export function pageKeyStep(event: PageKey): -1 | 0 | 1 {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return 0;
  if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') return -1;
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') return 1;
  return 0;
}

/** `movePage` of page `id` by `step` places, or null at the list's end or for an unknown page. */
export function pageStepCommand(
  pages: readonly Readonly<{ id: string }>[],
  id: string,
  step: -1 | 1,
): Command | null {
  const from = pages.findIndex((page) => page.id === id);
  const index = from + step;
  if (from < 0 || index < 0 || index >= pages.length) return null;
  return { type: 'movePage', id, index };
}
