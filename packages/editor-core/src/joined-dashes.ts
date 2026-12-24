import type { Dash, Stroke } from '@vector-studio/model';
import type { ScenePathGeometry } from '@vector-studio/contracts';
import type { BPoint, BSegment } from './boolean/index.js';
import { dashRun, type StrokeRun } from './dash-run.js';
import { LINE_DASH_LIMIT } from './line-dash.js';
import { runsOf } from './stroke-outline.js';

/** Below this size a dash is a point: rounding leaves such slivers, which written files round away. */
const MIN_SIZE = 1e-5;

/** Whether `piece` has no length a direction could be read from. */
function isPoint({ segments, closed }: StrokeRun): boolean {
  if (closed) return false;
  const start = segments[0]?.p0;
  const near = (p: BPoint) =>
    Math.abs(p.x - start!.x) < MIN_SIZE && Math.abs(p.y - start!.y) < MIN_SIZE;
  return segments.every((s) => near(s.p1) && (s.kind === 'line' || (near(s.c1) && near(s.c2))));
}

/** Whether outline lies on both sides of `outline`'s start in `piece`, one of its dashes. */
function passesStart(piece: StrokeRun, { closed, at }: StrokeRun): boolean {
  if (!closed) return false;
  return (
    piece.closed || piece.segments.some(({ p0 }, i) => i > 0 && p0.x === at.x && p0.y === at.y)
  );
}

/**
 * The dashes of a stroke as subpaths to stroke without a dash pattern (V-72 contract, V72-P5), for
 * a format whose viewers do not join the last dash of a closed outline to the first one. A dash
 * that passes such an outline's start is one open subpath, and an outline that one dash covers
 * whole stays closed. Null when the pattern itself serves: no dash passes a start, a dash without
 * length needs a direction for its `square` cap, or there are more than 4,096 dashes.
 */
export function joinedDashes(
  geometry: ScenePathGeometry,
  dash: Dash,
  cap: Stroke['cap'],
): ScenePathGeometry | null {
  const pieces: StrokeRun[] = [];
  let joined = false;
  for (const run of runsOf(geometry)) {
    const dashes = dashRun(run, dash, LINE_DASH_LIMIT - pieces.length);
    if (dashes === null) return null;
    joined ||= dashes.some((piece) => passesStart(piece, run));
    pieces.push(...dashes);
  }
  if (!joined) return null;
  const verbs: ScenePathGeometry['verbs'][number][] = [];
  const points: number[] = [];
  const draw = (s: BSegment) => {
    if (s.kind === 'cubic') points.push(s.c1.x, s.c1.y, s.c2.x, s.c2.y);
    points.push(s.p1.x, s.p1.y);
    verbs.push(s.kind);
  };
  for (const piece of pieces) {
    const { segments, closed, at } = piece;
    if (isPoint(piece)) {
      if (cap === 'butt') continue;
      if (cap === 'square') return null;
      verbs.push('move', 'line');
      points.push(at.x, at.y, at.x, at.y);
      continue;
    }
    const start = segments[0]!.p0;
    verbs.push('move');
    points.push(start.x, start.y);
    segments.forEach(draw);
    if (closed) verbs.push('close');
  }
  return { ...geometry, verbs, points };
}
