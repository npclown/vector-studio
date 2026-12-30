import type { Arrow, NodeV8, PathNodeV8, Stroke } from '@vector-studio/model';
import { distance, tangentAt, type BPoint, type BSegment } from './boolean/index.js';
import { pointFromEnd, runsOf, type RunSource, type StrokeRun } from './dash-run.js';
import { QUARTER_ARC_HANDLE } from './geometry.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), sections 3 and 4: the ends of a
// path, the regions of their heads, and the one rule (V168-S3) that says when a head is shown,
// which the projector, the node count, hit testing, bounds, outlines and copied CSS all ask.

/** V168-K3: the most segments of a path whose stroke is filled as shaft and heads. */
export const HEADED_MAX_SEGMENTS = 64;

export type FilledKind = Exclude<Arrow, 'none' | 'line'>;

export const isFilledKind = (kind: Arrow): kind is FilledKind => kind !== 'none' && kind !== 'line';

/** V168-G2: how far from the tip the shaft ends under a filled head, in stroke widths. */
const CUTS: Readonly<Record<FilledKind, number>> = {
  triangle: 3.5,
  reversedTriangle: 0.5,
  circle: 2,
  diamond: 2,
};

/** V168-G2: the cut of a head of a stroke `w` wide; 0 when the shaft reaches the end point. */
export const headCut = (kind: Arrow, w: number): number =>
  isFilledKind(kind) ? CUTS[kind] * w : 0;

/** V168-G1: a head of a stroke `w` wide: its tip and the unit axis that points out of the path. */
export type Head = Readonly<{ kind: 'line' | FilledKind; tip: BPoint; out: BPoint; w: number }>;

export type EndKinds = Readonly<{ start: Arrow; end: Arrow }>;

export const endKinds = (node: PathNodeV8): EndKinds => ({
  start: node.startArrow ?? 'none',
  end: node.endArrow ?? 'none',
});

/** `tip + along·out + across·n`, with `n` a quarter turn clockwise on screen from `out`. */
export function headPoint({ tip, out }: Head, along: number, across: number): BPoint {
  return {
    x: tip.x + along * out.x - across * out.y,
    y: tip.y + along * out.y + across * out.x,
  };
}

/** V168-G2: the points of a head's outline; of a `line` head its open polyline, of a disc none. */
export function headVertices(head: Head): readonly BPoint[] {
  const { kind, tip, w } = head;
  const at = (along: number, across: number) => headPoint(head, along * w, across * w);
  switch (kind) {
    case 'line':
      return [at(-4, 2), tip, at(-4, -2)];
    case 'triangle':
      return [tip, at(-4, 2), at(-4, -2)];
    case 'reversedTriangle':
      return [at(0, 2), at(-4, 0), at(0, -2)];
    case 'diamond':
      return [tip, at(-2, 2), at(-4, 0), at(-2, -2)];
    case 'circle':
      return [];
  }
}

/** V168-G2: a filled head's closed outline, wound as every piece of a stroke (positive area). */
export function headContour(head: Head & { kind: FilledKind }): BSegment[] {
  if (head.kind === 'circle') {
    const r = 2 * head.w;
    const k = QUARTER_ARC_HANDLE * r;
    const at = (along: number, across: number) => headPoint(head, along - r, across);
    const points = [head.tip, at(0, r), at(-r, 0), at(0, -r)];
    const handles = [
      [at(r, k), at(k, r)],
      [at(-k, r), at(-r, k)],
      [at(-r, -k), at(-k, -r)],
      [at(k, -r), at(r, -k)],
    ] as const;
    return handles.map(([c1, c2], i) => ({
      kind: 'cubic',
      p0: points[i]!,
      c1,
      c2,
      p1: points[(i + 1) % 4]!,
    }));
  }
  const points = headVertices(head);
  return points.map((p0, i) => ({ kind: 'line', p0, p1: points[(i + 1) % points.length]! }));
}

/** V168-S3: whether `run` has two ends. A run's segments all have a length above 0. */
const hasEnds = (run: StrokeRun): boolean => !run.closed && run.segments.length > 0;

/** V168-G1: the head of `kind` at the start or the end of `run`, or null without one. */
function headAt(run: StrokeRun, kind: Arrow, start: boolean, w: number): Head | null {
  if (kind === 'none') return null;
  const tip = start ? run.segments[0]!.p0 : run.segments[run.segments.length - 1]!.p1;
  const from = pointFromEnd(run, 4 * w, start);
  const length = distance(from, tip);
  if (length >= w / 1000 && length > 0) {
    return { kind, tip, out: { x: (tip.x - from.x) / length, y: (tip.y - from.y) / length }, w };
  }
  // The subpath comes back to its end: its direction there. A segment always has one.
  const d = start
    ? tangentAt(run.segments[0]!, 0)
    : tangentAt(run.segments[run.segments.length - 1]!, 1);
  return { kind, tip, out: start ? { x: -d.x, y: -d.y } : d, w };
}

export type RunHeads = Readonly<{ start: Head | null; end: Head | null }>;

/** V168-G1: the heads of `run` for a stroke `w` wide; none for a run without ends. */
export function runHeads(run: StrokeRun, kinds: EndKinds, w: number): RunHeads {
  if (!hasEnds(run)) return { start: null, end: null };
  return { start: headAt(run, kinds.start, true, w), end: headAt(run, kinds.end, false, w) };
}

/** The outline of a path in its frame, in page units (the frame's origin is 0, 0). */
export function pathSource({ path, frame }: PathNodeV8): RunSource {
  const { width, height } = frame;
  return {
    verbs: path.verbs,
    points: path.points.map((value, i) => value * (i % 2 === 0 ? width : height)),
    fillRule: path.fillRule,
  };
}

type Counts = Readonly<{ width: number; height: number; ends: number; segments: number }>;
/** By path data, which never changes: the counts for the last size asked. */
const counted = new WeakMap<object, Counts>();

function countsOf(node: PathNodeV8): Counts {
  const { width, height } = node.frame;
  const held = counted.get(node.path);
  if (held !== undefined && held.width === width && held.height === height) return held;
  let ends = 0;
  let segments = 0;
  for (const run of runsOf(pathSource(node))) {
    if (hasEnds(run)) ends += 2;
    segments += run.segments.length;
  }
  const counts = { width, height, ends, segments };
  counted.set(node.path, counts);
  return counts;
}

/**
 * The number of ends of a path: two for each open part that has a segment with a length; 0 for a
 * layer of another type (V-168 contract, V168-G4).
 */
export function pathEnds(node: NodeV8): number {
  return node.type === 'path' ? countsOf(node).ends : 0;
}

/** Whether `node` is a path with an end that has a kind, whatever its strokes. */
export function hasHeadedEnd(node: NodeV8): boolean {
  if (node.type !== 'path') return false;
  const { start, end } = endKinds(node);
  return (start !== 'none' || end !== 'none') && countsOf(node).ends > 0;
}

/** V168-S3: whether a stroke of `node` that shows a head is filled, not stroked. */
export function needsFillMode(node: PathNodeV8, stroke: Pick<Stroke, 'dash'>): boolean {
  const { start, end } = endKinds(node);
  return stroke.dash !== null || isFilledKind(start) || isFilledKind(end);
}

/** V168-S3: whether `stroke`, one of `layerStrokes`, shows the heads of `node`. */
export function showsHeads(node: NodeV8, stroke: Pick<Stroke, 'width' | 'dash'>): boolean {
  if (node.type !== 'path' || !(stroke.width > 0) || !hasHeadedEnd(node)) return false;
  return !needsFillMode(node, stroke) || countsOf(node).segments <= HEADED_MAX_SEGMENTS;
}

/** The heads that `stroke` shows on `node`, in its frame (V168-S3, G1). */
export function shownHeads(node: NodeV8, stroke: Pick<Stroke, 'width' | 'dash'>): readonly Head[] {
  if (node.type !== 'path' || !showsHeads(node, stroke)) return [];
  const kinds = endKinds(node);
  return runsOf(pathSource(node)).flatMap((run) => {
    const { start, end } = runHeads(run, kinds, stroke.width);
    return [start, end].filter((head) => head !== null);
  });
}
