import type { Arrow } from './types.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), V168-S1: the kinds of line end.

/** The kinds of line end, in the order they are shown. */
export const ARROWS: readonly Arrow[] = Object.freeze([
  'none',
  'line',
  'triangle',
  'reversedTriangle',
  'circle',
  'diamond',
]);

/** The kinds that lines had from schema v2 on; the others need v8. */
export const OLDER_ARROWS: readonly Arrow[] = Object.freeze(['none', 'line', 'triangle']);
