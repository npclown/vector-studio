import { samePaint, type DocumentV8, type Gradient, type NodeV8 } from '@vector-studio/model';
import { deepFreeze } from './freeze.js';
import { isLocked } from './hit-test.js';
import { nodePlacement } from './path-edit.js';
import { nodeStrokes } from './strokes.js';
import { rangeFailure } from './text-edits.js';
import { nodeText } from './text.js';
import { ancestors, documentTree, pageOf } from './tree.js';
import type {
  DocumentCommand,
  GradientEditState,
  GradientOverlay,
  GradientSlot,
  PagePoint,
} from './types.js';

// V-91 contract (docs/plans/viz-v91-gradient-handles-contract.md), sections 2 to 4: the gradient
// that the canvas mode edits, its line, and the paints its drags make. The arithmetic runs in the
// node's box in page units, a flipped text's mirror undone (`GradientTarget.toBox`). The angular and
// diamond kinds are those of docs/plans/viz-v133-angular-diamond-gradients-contract.md, section 8.

/** What the mode edits, as the document has it. */
export type GradientTarget = Readonly<{
  state: GradientEditState;
  node: NodeV8;
  paint: Gradient;
  /** The box's sides, 0 counting as 1 (V91-G1). */
  width: number;
  height: number;
  /** The line's start, its axis and the second axis, in the box. */
  start: PagePoint;
  axis: PagePoint;
  second: PagePoint;
  /** A page point in the box, a flipped text's mirror undone, and back. */
  toBox(point: PagePoint): PagePoint;
  toPage(point: PagePoint): PagePoint;
}>;

/** A handle: an end of the line, or a stop's index. */
export type GradientHandle = 'start' | 'end' | number;

/** The distance of a stop's square from the line, in screen pixels (V91-E2). */
const STOP_DISTANCE = 16;
/** The pick radius of the handles and the line, in screen pixels (V91-T1). */
const PICK_RADIUS = 8;
/** V91-T4: what counts as back at the press, relative to the box's larger side. */
const SAME = 1e-9;

const SLOT_KEYS: Readonly<Record<string, readonly string[]>> = {
  fill: ['kind', 'index'],
  stroke: ['kind', 'index'],
  text: ['kind', 'start', 'end'],
};

/** V91-E1: `value` as the name of a gradient, or null when it is malformed. */
export function gradientSlot(value: unknown): GradientSlot | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const { kind } = record;
  if (typeof kind !== 'string' || !Object.hasOwn(SLOT_KEYS, kind)) return null;
  const keys = SLOT_KEYS[kind]!;
  if (Object.keys(record).length !== keys.length) return null;
  const whole = (key: string) => Number.isSafeInteger(record[key]) && Number(record[key]) >= 0;
  if (!keys.slice(1).every((key) => Object.hasOwn(record, key) && whole(key))) return null;
  if (kind === 'text') {
    const [start, end] = [Number(record.start), Number(record.end)];
    return start < end ? { kind, start, end } : null;
  }
  return { kind: kind as 'fill' | 'stroke', index: Number(record.index) };
}

export function sameSlot(a: GradientSlot, b: GradientSlot): boolean {
  if (a.kind === 'text') return b.kind === 'text' && a.start === b.start && a.end === b.end;
  return b.kind !== 'text' && a.kind === b.kind && a.index === b.index;
}

/** The gradient `slot` names in `node`, or null. */
function gradientAt(node: NodeV8, slot: GradientSlot): Gradient | null {
  if (slot.kind === 'text') {
    if (node.type !== 'text' || rangeFailure(node, slot.start, slot.end) !== null) return null;
    let paint: (typeof node.runs)[number]['color'] | null = null;
    let at = 0;
    for (const run of node.runs) {
      const next = at + run.text.length;
      if (at < slot.end && next > slot.start) {
        if (paint !== null && !samePaint(paint, run.color)) return null;
        paint = run.color;
      }
      at = next;
    }
    return paint !== null && 'kind' in paint ? paint : null;
  }
  if (slot.kind === 'stroke') {
    const color = nodeStrokes(node)[slot.index]?.color;
    return color !== undefined && 'kind' in color ? color : null;
  }
  const fill = 'fills' in node ? node.fills[slot.index] : undefined;
  if (fill === undefined || !fill.visible) return null;
  return 'kind' in fill.paint && fill.paint.kind !== 'image' ? fill.paint : null;
}

/** V91-E1: the gradient `state` names, or null when the mode does not take it. */
export function gradientTarget(
  document: DocumentV8,
  page: string,
  state: GradientEditState,
): GradientTarget | null {
  const { id } = state;
  const node = Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;
  if (node === undefined) return null;
  const tree = documentTree(document);
  if (pageOf(tree, id) !== page || isLocked(document, id)) return null;
  if (!node.visible || ancestors(tree, id).some((owner) => !owner.visible)) return null;
  const paint = gradientAt(node, state.paint);
  if (paint === null) return null;
  const { frame } = node;
  const width = frame.width > 0 ? frame.width : 1;
  const height = frame.height > 0 ? frame.height : 1;
  const { toPage, toLocal } = nodePlacement(document, node);
  // A flipped text draws its stored gradient mirrored (V85-P2).
  const mirror = ({ x, y }: PagePoint): PagePoint => ({
    x: node.type === 'text' && node.flipX === true ? frame.width - x : x,
    y: node.type === 'text' && node.flipY === true ? frame.height - y : y,
  });
  const [a, b, c, d, e, f] = paint.transform;
  return {
    state,
    node,
    paint,
    width,
    height,
    start: { x: e * width, y: f * height },
    axis: { x: a * width, y: b * height },
    second: { x: c * width, y: d * height },
    toBox: (point) => mirror(toLocal(point)),
    toPage: (point) => toPage(mirror(point)),
  };
}

/**
 * V91-E1: whether the mode's index or range still names the same gradient after `before` became
 * `after`: a text's characters are the same, or at most one fill or stroke has another value.
 */
export function keepsSlot(before: NodeV8, after: NodeV8, slot: GradientSlot): boolean {
  if (before === after) return true;
  if (slot.kind === 'text') {
    return (
      before.type === 'text' &&
      after.type === 'text' &&
      nodeText(before.runs) === nodeText(after.runs)
    );
  }
  const list = (node: NodeV8): readonly unknown[] =>
    slot.kind === 'stroke' ? nodeStrokes(node) : 'fills' in node ? node.fills : [];
  const [old, now] = [list(before), list(after)];
  if (old.length !== now.length) return false;
  const changed = old.filter(
    (value, index) => value !== now[index] && JSON.stringify(value) !== JSON.stringify(now[index]),
  );
  return changed.length <= 1;
}

const along = ({ start, axis }: GradientTarget, offset: number): PagePoint => ({
  x: start.x + offset * axis.x,
  y: start.y + offset * axis.y,
});

/** V133-H3: the point of an angular gradient's ring at `turns` from the line, in the box. */
function onRing({ start, axis, second }: GradientTarget, turns: number): PagePoint {
  // Offsets 0 and 1 are one place, exactly.
  const angle = 2 * Math.PI * (turns % 1);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return {
    x: start.x + cos * axis.x + sin * second.x,
    y: start.y + cos * axis.y + sin * second.y,
  };
}

/** Whether a drag of `handle` moves the whole gradient: the start of a centred kind (V91-T2). */
export const movesWhole = ({ paint }: GradientTarget, handle: GradientHandle): boolean =>
  paint.kind !== 'linear' && handle === 'start';

/** V91-E2: the `gradientOverlay` query's value. */
export function gradientOverlay(document: DocumentV8, target: GradientTarget): GradientOverlay {
  const { node, paint } = target;
  const { width, height } = node.frame;
  const { toPage } = nodePlacement(document, node);
  const start = target.toPage(along(target, 0));
  const end = target.toPage(along(target, 1));
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const normal = { x: (end.y - start.y) / length + 0, y: (start.x - end.x) / length + 0 };
  /** Where a stop lies, and the way from there to its square (V133-H3). */
  const placed = (offset: number) => {
    if (paint.kind !== 'angular') return { point: target.toPage(along(target, offset)), normal };
    const point = target.toPage(onRing(target, offset));
    const [x, y] = [point.x - start.x, point.y - start.y];
    const radius = Math.hypot(x, y);
    // An axis too short to be told from the centre has no direction.
    return { point, normal: radius === 0 ? normal : { x: x / radius + 0, y: y / radius + 0 } };
  };
  return deepFreeze({
    id: node.id,
    kind: paint.kind,
    start,
    end,
    second: target.toPage({
      x: target.start.x + target.second.x,
      y: target.start.y + target.second.y,
    }),
    stops: paint.stops.map(({ offset, color }) => ({ offset, color, ...placed(offset) })),
    normal,
    stopDistance: STOP_DISTANCE,
    box: [
      toPage({ x: 0, y: 0 }),
      toPage({ x: width, y: 0 }),
      toPage({ x: width, y: height }),
      toPage({ x: 0, y: height }),
    ] as const,
  });
}

/** V133-H5: whether `point` lies within `reach` page units of an angular gradient's ring. */
function nearRing(
  target: GradientTarget,
  overlay: GradientOverlay,
  point: PagePoint,
  reach: number,
): boolean {
  const { start, end, second } = overlay;
  // No place of the ring moves faster than this for each radian.
  const speed = Math.hypot(
    end.x - start.x,
    end.y - start.y,
    second.x - start.x,
    second.y - start.y,
  );
  if (!Number.isFinite(speed)) return false;
  // An arc whose middle is farther than the reach and its own half length cannot come near. The
  // others are halved, down to a sixteenth of the reach: half a screen pixel.
  const near = (from: number, turns: number): boolean => {
    const middle = target.toPage(onRing(target, from + turns / 2));
    const distance = Math.hypot(point.x - middle.x, point.y - middle.y);
    if (distance <= reach) return true;
    const half = Math.PI * turns * speed;
    if (distance > reach + half || half <= reach / 16 || turns < 1e-15) return false;
    return near(from, turns / 2) || near(from + turns / 2, turns / 2);
  };
  return near(0, 1);
}

/** V91-T1: the handle at `point`, else `'inside'` where a press does nothing, else null. */
export function gradientHit(
  document: DocumentV8,
  target: GradientTarget,
  point: PagePoint,
  zoom: number,
): GradientHandle | 'inside' | null {
  const overlay = gradientOverlay(document, target);
  const { start, end, stops, stopDistance } = overlay;
  const reach = PICK_RADIUS / zoom;
  const distance = (x: number, y: number) => Math.hypot(point.x - x, point.y - y);
  // A stop's square is upright on the screen, so its reach is one too.
  const fromSquare = (x: number, y: number) =>
    Math.max(Math.abs(point.x - x), Math.abs(point.y - y));
  const shift = stopDistance / zoom;
  let best: GradientHandle | null = null;
  let nearest = reach;
  const offer = (handle: GradientHandle, value: number) => {
    if (value > nearest) return;
    best = handle;
    nearest = value;
  };
  stops.forEach(({ point: at, normal }, index) =>
    offer(index, fromSquare(at.x + shift * normal.x, at.y + shift * normal.y)),
  );
  if (best !== null) return best;
  offer('start', distance(start.x, start.y));
  offer('end', distance(end.x, end.y));
  if (best !== null) return best;
  const line = { x: end.x - start.x, y: end.y - start.y };
  const t =
    ((point.x - start.x) * line.x + (point.y - start.y) * line.y) / (line.x ** 2 + line.y ** 2);
  const at = Math.min(1, Math.max(0, t));
  if (distance(start.x + at * line.x, start.y + at * line.y) <= reach) return 'inside';
  if (target.paint.kind === 'angular' && nearRing(target, overlay, point, reach)) return 'inside';
  const { x, y } = target.toBox(point);
  const { width, height } = target.node.frame;
  return x >= 0 && x <= width && y >= 0 && y <= height ? 'inside' : null;
}

/**
 * V91-T2: the gradient with its `handle` at the page point `to`: null for the one it has, and
 * `'keep'` for a line shorter than `shortest` page units (V91-G3).
 */
export function movedEnd(
  target: GradientTarget,
  handle: 'start' | 'end',
  to: PagePoint,
  shortest: number,
): Gradient | 'keep' | null {
  const { paint, width, height, start, axis, second } = target;
  const [a, b, c, d, e, f] = paint.transform;
  const old = along(target, handle === 'start' ? 0 : 1);
  const at = target.toBox(to);
  if (Math.hypot(at.x - old.x, at.y - old.y) <= SAME * Math.max(width, height)) return null;
  const origin = [at.x / width + 0, at.y / height + 0] as const;
  if (movesWhole(target, handle)) {
    return { ...paint, transform: [a, b, c, d, ...origin] };
  }
  const next =
    handle === 'end'
      ? { x: at.x - start.x, y: at.y - start.y }
      : { x: start.x + axis.x - at.x, y: start.y + axis.y - at.y };
  if (Math.hypot(next.x, next.y) < shortest) return 'keep';
  // V91-G2: the similarity `next / axis`, as complex numbers, applied to the second axis.
  const square = axis.x ** 2 + axis.y ** 2;
  const re = (next.x * axis.x + next.y * axis.y) / square;
  const im = (next.y * axis.x - next.x * axis.y) / square;
  return {
    ...paint,
    transform: [
      next.x / width + 0,
      next.y / height + 0,
      (re * second.x - im * second.y) / width + 0,
      (re * second.y + im * second.x) / height + 0,
      ...(handle === 'end' ? ([e, f] as const) : origin),
    ],
  };
}

/** V91-T3: how far along the line the pointer went from `from` to `to`, in offsets. */
export function lineStep(target: GradientTarget, from: PagePoint, to: PagePoint): number {
  const { axis } = target;
  const p = target.toBox(from);
  const q = target.toBox(to);
  return ((q.x - p.x) * axis.x + (q.y - p.y) * axis.y) / (axis.x ** 2 + axis.y ** 2);
}

/**
 * V133-H6: the turn about an angular gradient's centre from the pointer at `from` to `to`, measured
 * in gradient space, the shorter way round and a half turn as positive; null within `closest` page
 * units of the centre.
 */
export function ringStep(
  target: GradientTarget,
  from: PagePoint,
  to: PagePoint,
  closest: number,
): number | null {
  const { start, axis, second } = target;
  const centre = target.toPage(start);
  if (Math.hypot(to.x - centre.x, to.y - centre.y) <= closest) return null;
  // The angle of the gradient point times the determinant. A negative one turns both angles by a
  // half, which their difference does not show.
  const angle = (point: PagePoint) => {
    const at = target.toBox(point);
    const [x, y] = [at.x - start.x, at.y - start.y];
    return Math.atan2(axis.x * y - axis.y * x, x * second.y - y * second.x);
  };
  const turns = (angle(to) - angle(from)) / (2 * Math.PI);
  // Rounding must not turn a half turn round.
  if (turns > 0.5 + SAME) return turns - 1;
  return turns <= SAME - 0.5 ? turns + 1 : turns;
}

/** V91-T3: the gradient with the offset of stop `index` changed by `step`, or null. */
export function movedStop(target: GradientTarget, index: number, step: number): Gradient | null {
  const { paint } = target;
  const { stops } = paint;
  const stop = stops[index]!;
  const offset = Math.min(1, Math.max(0, stop.offset + step));
  if (Math.abs(offset - stop.offset) <= SAME) return null;
  // At an equal offset the stop stays on the side it came from.
  const passed =
    offset > stop.offset
      ? stops.slice(index + 1).filter((other) => other.offset < offset).length
      : -stops.slice(0, index).filter((other) => other.offset > offset).length;
  const next = stops.filter((_, at) => at !== index);
  next.splice(index + passed, 0, { ...stop, offset });
  return { ...paint, stops: next };
}

/** V91-E4: the command that writes `paint` where the target has its gradient. */
export function gradientCommand({ state }: GradientTarget, paint: Gradient): DocumentCommand {
  const { id, paint: slot } = state;
  if (slot.kind === 'text') {
    const { start, end } = slot;
    return { type: 'setTextStyle', id, start, end, style: { color: paint } };
  }
  return slot.kind === 'fill'
    ? { type: 'setFill', ids: [id], index: slot.index, patch: { paint } }
    : { type: 'setStroke', ids: [id], index: slot.index, patch: { color: paint } };
}
