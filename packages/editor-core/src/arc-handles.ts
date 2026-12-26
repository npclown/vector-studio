import type { DocumentV8, NodeV8 } from '@vector-studio/model';
import { apply, invertRigid, localTransform, multiply, type Matrix } from './geometry.js';
import { anyLocked } from './hit-test.js';
import {
  normalizeDegrees,
  shownArc,
  WHOLE_ELLIPSE,
  withShownArc,
  type ArcRecipe,
  type ArcValues,
} from './shape-recipe.js';
import { ancestors, documentTree, spaceOf } from './tree.js';
import type { ArcHandles, DocumentCommand, PagePoint } from './types.js';

// V-131 contract (docs/plans/viz-v131-editable-polygons-arcs-contract.md), section 9: the handles
// inside a selected ellipse or arc, which a drag of the select tool turns into its shape.

/** V131-H1: the shortest side, in screen pixels, of a layer with arc handles. */
const MIN_SIDE = 64;
/** V131-H2: how far inside the ellipse a handle stays, in screen pixels. */
const INSET = 16;
/** V131-H2: the radius fraction of the ratio handle of a small hole, so that it is off the centre. */
const RATIO_REST = 0.3;
/** V131-H3: the pick radius of an arc handle, in screen pixels. */
const PICK = 8;
/** Values closer than this are the same (S5, H4). */
const SAME = 1e-9;

export type ArcHandle = 'end' | 'start' | 'ratio';

/** V131-H3: of handles at one place, the first is taken. */
const HANDLES = ['end', 'start', 'ratio'] as const satisfies readonly ArcHandle[];

/** The ellipse or arc that has handles, as a drag reads it at the press. */
export type ArcTarget = Readonly<{
  id: string;
  /** Its recipe; the whole ellipse for an `ellipse` node. */
  shape: ArcRecipe;
  shown: ArcValues;
  width: number;
  height: number;
  /** The node's box to the page. */
  matrix: Matrix;
}>;

function recipeOf(node: NodeV8): ArcRecipe | null {
  if (node.type === 'ellipse') return WHOLE_ELLIPSE;
  return node.type === 'path' && node.shape?.kind === 'arc' ? node.shape : null;
}

/**
 * V131-H1: the target for a selection at `zoom`, or null. The caller checks the tool and the edit
 * modes.
 */
export function arcTarget(
  document: DocumentV8,
  selection: readonly string[],
  zoom: number,
): ArcTarget | null {
  if (selection.length !== 1) return null;
  const id = selection[0]!;
  const node = document.nodes[id];
  const shape = node === undefined ? null : recipeOf(node);
  if (node === undefined || shape === null) return null;
  const { width, height } = node.frame;
  if (!(Math.min(width, height) * zoom >= MIN_SIDE)) return null;
  const tree = documentTree(document);
  if (!node.visible || ancestors(tree, id).some((parent) => !parent.visible)) return null;
  if (anyLocked(document, selection)) return null;
  return {
    id,
    shape,
    shown: shownArc(shape),
    width,
    height,
    matrix: multiply(spaceOf(tree, node.parent).matrix, localTransform(node.frame, node.rotation)),
  };
}

/** The page point at `degrees` and the radius fraction `fraction` of the target's ellipse. */
function pageAt({ matrix, width, height }: ArcTarget, degrees: number, fraction: number) {
  const angle = (degrees * Math.PI) / 180;
  return apply(
    matrix,
    (width / 2) * (1 + fraction * Math.cos(angle)),
    (height / 2) * (1 + fraction * Math.sin(angle)),
  );
}

/** V131-H2: the `arcHandles` query. */
export function arcHandles(target: ArcTarget, zoom: number): ArcHandles {
  const { start, sweep, ratio } = target.shown;
  const far = 1 - INSET / ((Math.min(target.width, target.height) / 2) * zoom);
  const rim = Math.min((1 + ratio) / 2, far);
  return {
    id: target.id,
    start: pageAt(target, start, rim),
    end: pageAt(target, start + sweep, rim),
    ratio: pageAt(target, start + sweep / 2, Math.min(Math.max(ratio, RATIO_REST), far)),
  };
}

/** V131-H3: the handle a press at `point` takes: the nearest within reach. */
export function arcHit(target: ArcTarget, point: PagePoint, zoom: number): ArcHandle | null {
  const handles = arcHandles(target, zoom);
  const reach = PICK / zoom;
  let best: ArcHandle | null = null;
  let bestDistance = Infinity;
  for (const handle of HANDLES) {
    const distance = Math.hypot(point.x - handles[handle].x, point.y - handles[handle].y);
    // At one place but for rounding, the first of `HANDLES` stays.
    if (distance < reach && distance < bestDistance - SAME * Math.max(1, reach)) {
      best = handle;
      bestDistance = distance;
    }
  }
  return best;
}

/** `point` in the unit circle of the target's ellipse: its angle in degrees and radius fraction. */
function polar({ matrix, width, height }: ArcTarget, point: PagePoint) {
  const local = apply(invertRigid(matrix), point.x, point.y);
  const x = (2 * local.x) / width - 1;
  const y = (2 * local.y) / height - 1;
  return { angle: (Math.atan2(y, x) * 180) / Math.PI, fraction: Math.hypot(x, y) };
}

/** `degrees` as a turn from -180 to 180. */
const turnOf = (degrees: number) => {
  const turn = normalizeDegrees(degrees);
  return turn > 180 ? turn - 360 : turn;
};

/** V131-H4: a dragged sweep: whole at the wrap, and without the noise of a flipped start. */
function dragged(sweep: number): number {
  const rest = normalizeDegrees(sweep);
  return rest <= SAME || rest >= 360 - SAME ? 360 : Math.round(rest * 1e10) / 1e10;
}

/** The shown values after `handle` moves from `press` to `point`, or null within the dead zone and at the centre. */
function draggedArc(
  target: ArcTarget,
  handle: ArcHandle,
  press: PagePoint,
  point: PagePoint,
  shift: boolean,
): ArcValues | null {
  const { shown } = target;
  const from = polar(target, press);
  const to = polar(target, point);
  if (handle === 'ratio') {
    const moved = to.fraction - from.fraction;
    if (Math.abs(moved) < 0.005) return null;
    const percent = Math.round((shown.ratio + moved) * 100);
    const limit = Math.max(0.99, shown.ratio);
    return { ...shown, ratio: Math.min(Math.max(percent, 0) / 100, limit) };
  }
  // The centre has no angle.
  if (to.fraction <= SAME) return null;
  const turn = turnOf(to.angle - from.angle);
  if (Math.abs(turn) < 0.5) return null;
  const step = shift ? 15 : 1;
  const end = shown.start + shown.sweep;
  const angle = Math.round(((handle === 'end' ? end : shown.start) + turn) / step) * step;
  return handle === 'end'
    ? { ...shown, sweep: dragged(angle - shown.start) }
    : { ...shown, start: normalizeDegrees(angle), sweep: dragged(end - angle) };
}

/**
 * V131-H4: the command of a drag of `handle` from `press` to `point`, or null when the arc is the
 * one of the press, so that the document of the press is restored.
 */
export function arcDrag(
  target: ArcTarget,
  handle: ArcHandle,
  press: PagePoint,
  point: PagePoint,
  shift: boolean,
): DocumentCommand | null {
  const { shown, shape, id } = target;
  const next = draggedArc(target, handle, press, point, shift);
  if (next === null) return null;
  const same =
    Math.abs(turnOf(next.start - shown.start)) <= SAME &&
    Math.abs(next.sweep - shown.sweep) <= SAME &&
    Math.abs(next.ratio - shown.ratio) <= SAME;
  return same ? null : { type: 'setNodeShape', id, shape: withShownArc(shape, next) };
}
