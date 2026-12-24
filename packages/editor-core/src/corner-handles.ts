import { cornerRadiiOf, type CornerRadii, type DocumentV8 } from '@vector-studio/model';
import { apply, localTransform, multiply, rotate, type Matrix } from './geometry.js';
import { anyLocked } from './hit-test.js';
import { clampedRadii } from './projector.js';
import { documentTree, spaceOf } from './tree.js';
import type { CornerHandles, DocumentCommand, PageCorners, PagePoint } from './types.js';

// V-107 contract (docs/plans/viz-v107-corner-handles-contract.md): the handles inside the corners
// of a selected rectangle, frame or component, which a drag of the select tool turns into radii.

/** V107-H1: the shortest side, in screen pixels, of a layer with corner handles. */
export const CORNER_MIN_SIDE = 64;
/** V107-H2: how far inside a square corner its handle lies, in screen pixels. */
export const CORNER_INSET = 16;
/** V107-T1: the pick radius of a corner handle, in screen pixels. */
export const CORNER_PICK = 8;

/** Into the box from each corner, in the order of `cornerRadii`. */
const INWARD = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
] as const;

export type CornerIndex = 0 | 1 | 2 | 3;

/** The layer whose corners have handles, as a corner drag reads it at the press. */
export type CornerTarget = Readonly<{
  id: string;
  /** The radii as drawn (`clampedRadii`). */
  drawn: CornerRadii;
  /** Half the shorter side: the limit of a drag of all four corners. */
  max: number;
  width: number;
  height: number;
  /** The node's box to the page, and the sum of the rotations in it. */
  matrix: Matrix;
  turn: number;
}>;

/**
 * V107-H1: the target for a selection at `zoom`, or null. The caller checks the tool and the
 * edit modes.
 */
export function cornerTarget(
  document: DocumentV8,
  selection: readonly string[],
  zoom: number,
): CornerTarget | null {
  if (selection.length !== 1) return null;
  const id = selection[0]!;
  const node = document.nodes[id];
  if (node === undefined) return null;
  const stored = cornerRadiiOf(node);
  if (stored === null || anyLocked(document, selection)) return null;
  const { width, height } = node.frame;
  if (!(Math.min(width, height) * zoom >= CORNER_MIN_SIDE)) return null;
  const space = spaceOf(documentTree(document), node.parent);
  return {
    id,
    drawn: clampedRadii(stored, width, height),
    max: Math.min(width, height) / 2,
    width,
    height,
    matrix: multiply(space.matrix, localTransform(node.frame, node.rotation)),
    turn: space.rotation + node.rotation,
  };
}

/** V107-H2: the four handles in page space. */
export function cornerPoints(target: CornerTarget, zoom: number): PageCorners {
  const { width, height, matrix } = target;
  const inset = CORNER_INSET / zoom;
  // A side is at least `CORNER_MIN_SIDE`, so the far limit lies beyond the near one. It keeps
  // the handle of a corner as large as the box away from the resize handles of the far sides.
  const far = Math.min(width, height) - inset;
  const at = (index: CornerIndex) => {
    const d = Math.min(Math.max(target.drawn[index], inset), far);
    const [sx, sy] = INWARD[index];
    return apply(matrix, sx > 0 ? d : width - d, sy > 0 ? d : height - d);
  };
  return [at(0), at(1), at(2), at(3)];
}

/** V107-H3: the `cornerHandles` query. */
export function cornerHandles(target: CornerTarget, zoom: number): CornerHandles {
  return {
    id: target.id,
    points: cornerPoints(target, zoom),
    radii: target.drawn,
    max: target.max,
  };
}

const distance = (a: PagePoint, b: PagePoint) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * V107-T1: the handle a press at `point` takes: the nearest within reach, and of handles at one
 * place the one whose corner the pointer is toward, seen from the handle, then the larger corner.
 */
export function cornerHit(
  target: CornerTarget,
  point: PagePoint,
  zoom: number,
): CornerIndex | null {
  const points = cornerPoints(target, zoom);
  const reach = CORNER_PICK / zoom;
  /** How far the pointer is from handle `index` toward its corner, in the box's own axes. */
  const toward = (index: CornerIndex) => {
    const local = rotate(-target.turn, point.x - points[index].x, point.y - points[index].y);
    return -(local.x * INWARD[index][0] + local.y * INWARD[index][1]);
  };
  let best: CornerIndex | null = null;
  let bestDistance = Infinity;
  for (const index of [0, 1, 2, 3] as const) {
    const d = distance(point, points[index]);
    if (d > reach) continue;
    const tied = best !== null && Math.abs(d - bestDistance) <= 1e-9 * Math.max(1, reach);
    const ahead = tied ? toward(index) - toward(best!) : 0;
    // Exactly on the handle, the larger corner: the one a drag has just made.
    const larger = target.drawn[index] > target.drawn[best ?? index];
    if (tied ? ahead > 0 || (ahead === 0 && larger) : d < bestDistance) {
      best = index;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * V107-T2, T3: the command of a drag of corner `index` from `start` to `point`, or null when the
 * radius is the one of the press, so that the document of the press is restored.
 */
export function cornerDrag(
  target: CornerTarget,
  index: CornerIndex,
  start: PagePoint,
  point: PagePoint,
  single: boolean,
): DocumentCommand | null {
  const local = rotate(-target.turn, point.x - start.x, point.y - start.y);
  const [sx, sy] = INWARD[index];
  const t = (local.x * sx + local.y * sy) / 2;
  // Less than half a unit along the diagonal is no change, whatever the radius rounds to.
  if (Math.abs(t) < 0.5) return null;
  const { drawn, width, height } = target;
  const before = drawn[index];
  // Alone, a corner may grow until it meets the drawn arcs of its two neighbours.
  const across = drawn[index ^ 1]!;
  const along = drawn[3 - index]!;
  // Never under the radius of the press: limited radii meet their neighbours but for rounding.
  const limit = single ? Math.max(before, Math.min(width - across, height - along)) : target.max;
  const radius = Math.min(Math.max(Math.round(before + t), 0), limit);
  // A limit can differ from a limited radius by rounding only.
  if (Math.abs(radius - before) <= 1e-9 * Math.max(1, before)) return null;
  // With `single` the others take their drawn radii, so that the result is drawn as stored.
  const [a, b, c, d] = drawn.map((other, corner) => (single && corner !== index ? other : radius));
  return { type: 'setStyle', ids: [target.id], style: { cornerRadii: [a!, b!, c!, d!] } };
}
