import type { DocumentV8, Frame } from '@vector-studio/model';
import type { ExpansionCache } from './expansion.js';
import type { BooleanResults } from './boolean-result.js';
import {
  boundsOf,
  deepestHit,
  openScopes,
  selectionTarget,
  type CustomGeometry,
} from './hit-test.js';
import { ancestors, documentTree, isAncestor, isFrameLike } from './tree.js';
import type { DistanceLine, DistanceOverlay, PagePoint, Segment } from './types.js';

// V-100 contract (docs/plans/viz-v100-distances-contract.md), section 2: the node measured to and
// the lines between the selection's box and its box.

/** V100-Q6: the tolerance of every comparison, in page units. */
export const DISTANCE_TOLERANCE = 0.005;

type Interval = readonly [low: number, high: number];

const within = ([a0, a1]: Interval, [b0, b1]: Interval) =>
  a0 >= b0 - DISTANCE_TOLERANCE && a1 <= b1 + DISTANCE_TOLERANCE;

/** V100-Q6: no shared part beyond the tolerance, and neither interval within the other. */
function apart(a: Interval, b: Interval): boolean {
  const shared = Math.min(a[1], b[1]) - Math.max(a[0], b[0]);
  return shared <= DISTANCE_TOLERANCE && !within(a, b) && !within(b, a);
}

/** V100-Q8: the middle of the shared part when the intervals overlap, else of the first. */
function crossAt(a: Interval, b: Interval, overlapping: boolean): number {
  if (!overlapping) return (a[0] + a[1]) / 2;
  return (Math.max(a[0], b[0]) + Math.min(a[1], b[1])) / 2;
}

/**
 * V100-Q6 to Q9: the lines and extensions between two page-aligned boxes, `from` the selection's
 * and `to` the target's.
 */
export function distanceLines(
  from: Frame,
  to: Frame,
): { lines: DistanceLine[]; extensions: Segment[] } {
  const fromX: Interval = [from.x, from.x + from.width];
  const fromY: Interval = [from.y, from.y + from.height];
  const toX: Interval = [to.x, to.x + to.width];
  const toY: Interval = [to.y, to.y + to.height];
  const apartX = apart(fromX, toX);
  const apartY = apart(fromY, toY);
  const lines: DistanceLine[] = [];
  const extensions: Segment[] = [];
  /** The sides a line joins on its own axis: the selection's first. */
  const pairs = (
    own: Interval,
    other: Interval,
    isApart: boolean,
  ): (readonly [number, number])[] =>
    isApart
      ? [other[0] >= own[1] - DISTANCE_TOLERANCE ? [own[1], other[0]] : [own[0], other[1]]]
      : [
          [own[0], other[0]],
          [own[1], other[1]],
        ];
  const both = apartX && apartY;
  const nearest = (value: number, [low, high]: Interval) =>
    Math.abs(value - low) <= Math.abs(value - high) ? low : high;
  if (apartX || !apartY) {
    const y = crossAt(fromY, toY, !apartY);
    for (const [a, b] of pairs(fromX, toX, apartX)) {
      const distance = Math.abs(b - a);
      if (distance < DISTANCE_TOLERANCE) continue;
      lines.push({ a: { x: a, y }, b: { x: b, y }, distance });
      if (both) extensions.push({ a: { x: b, y }, b: { x: b, y: nearest(y, toY) } });
    }
  }
  if (apartY || !apartX) {
    const x = crossAt(fromX, toX, !apartX);
    for (const [a, b] of pairs(fromY, toY, apartY)) {
      const distance = Math.abs(b - a);
      if (distance < DISTANCE_TOLERANCE) continue;
      lines.push({ a: { x, y: a }, b: { x, y: b }, distance });
      if (both) extensions.push({ a: { x, y: b }, b: { x: nearest(x, toX), y: b } });
    }
  }
  return { lines, extensions };
}

/** V100-Q2 to Q4: the node measured to from `selection` at `point`, or null. */
export function distanceTarget(
  document: DocumentV8,
  page: string,
  selection: readonly string[],
  scope: string | null,
  point: PagePoint,
  deep: boolean,
  zoom: number,
  custom: CustomGeometry,
  expansions: ExpansionCache,
  results: BooleanResults,
): string | null {
  const hit = deepestHit(
    document,
    page,
    point,
    zoom,
    custom,
    expansions,
    results,
    deep ? 'all' : openScopes(document, scope),
  );
  if (hit === null) return null;
  const tree = documentTree(document);
  let target: string | null = hit;
  if (!deep && hit !== scope) {
    // M2 contract, section 5: the session scope counts for a hit inside its subtree only.
    const inside = scope !== null && isAncestor(tree, scope, hit);
    target = selectionTarget(document, hit, inside ? scope : null);
  }
  if (target === null || !selection.includes(target)) return target;
  // Q4: the nearest frame, component or component set round every selected node.
  const [first, ...rest] = selection;
  const shared = ancestors(tree, first!).find(
    (node) => isFrameLike(node) && rest.every((id) => isAncestor(tree, node.id, id)),
  );
  return shared?.id ?? null;
}

/** V100-Q5 to Q9: the overlay for a target, or null when a box is missing. */
export function distanceOverlay(
  document: DocumentV8,
  selection: readonly string[],
  target: string,
  results?: BooleanResults,
): DistanceOverlay | null {
  const from = boundsOf(document, selection, results);
  const to = boundsOf(document, [target], results);
  if (from === null || to === null) return null;
  return { target, from, to, ...distanceLines(from, to) };
}
