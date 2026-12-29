import type { Command } from '@vector-studio/react';

// V-97 contract (docs/plans/viz-v97-page-reorder-contract.md): the pure parts of reordering pages
// in `PageList`, internal to the package. use-page-drag.ts feeds them pointer positions. V-159 uses
// the parts that name no page for a component's properties.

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

type Entries = readonly Readonly<{ id: string }>[];

/**
 * The index of entry `id` in `entries` without it once it is dropped at `gap` (V97-D3), or null
 * for an unknown entry or a gap that leaves it in place.
 */
export function dropIndex(entries: Entries, id: string, gap: number): number | null {
  const from = entries.findIndex((entry) => entry.id === id);
  if (from < 0 || !Number.isInteger(gap) || gap < 0 || gap > entries.length) return null;
  if (gap === from || gap === from + 1) return null;
  return gap > from ? gap - 1 : gap;
}

/** `movePage` of page `id` to `gap` of `pages`, or null where `dropIndex` is. */
export function pageDropCommand(pages: Entries, id: string, gap: number): Command | null {
  const index = dropIndex(pages, id, gap);
  return index === null ? null : { type: 'movePage', id, index };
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

/** The index of entry `id` moved by `step` places, or null at the list's end or when unknown. */
export function stepIndex(entries: Entries, id: string, step: -1 | 1): number | null {
  const from = entries.findIndex((entry) => entry.id === id);
  const index = from + step;
  return from < 0 || index < 0 || index >= entries.length ? null : index;
}

/** `movePage` of page `id` by `step` places, or null where `stepIndex` is. */
export function pageStepCommand(pages: Entries, id: string, step: -1 | 1): Command | null {
  const index = stepIndex(pages, id, step);
  return index === null ? null : { type: 'movePage', id, index };
}

/** The line that marks a drop (V48-D4): the host's accent colour or the system's; CSS px. */
export const DROP_COLOR = 'var(--vs-accent, Highlight)';
export const DROP_LINE_PX = 2;

/** The edge of entry `index` of `count` that a drop at `gap` is marked on (V97-D2), or null. */
export function dropEdge(
  gap: number | null,
  index: number,
  count: number,
): 'before' | 'after' | null {
  return gap === index ? 'before' : gap === count && index === count - 1 ? 'after' : null;
}
