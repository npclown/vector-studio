import type { DocumentV8, PathData, PathNodeV8 } from '@vector-studio/model';
import { plainPath } from './shape-recipe.js';
import { documentTree, inBoolean } from './tree.js';
import { derivativeAt, pointAt, tangentAt } from './boolean/index.js';
import type { BCubic, BPoint, BSegment } from './boolean/index.js';
import { Draft, fail, type Failure } from './draft.js';
import { nodeOf, success, uniqueIds, type EditResult } from './edit-support.js';
import { fitSingleCubic } from './freehand.js';
import { listedSubtrees } from './outline-command.js';
import {
  localOf,
  localPoint,
  readAnchorModel,
  renormalize,
  writeAnchorModel,
  type EditPoint,
  type ModelSegment,
  type ModelSubpath,
} from './paths.js';
import type { DocumentCommand } from './types.js';

// V-75 contract (docs/plans/viz-v75-outline-simplify-contract.md), section 3: `simplifyPaths`
// removes points of a path. A run of segments between two kept points becomes one segment that
// stays within the tolerance of it; dynamic programming picks the runs with the fewest segments.

type Finish = (draft: Draft) => DocumentV8 | Failure;

/** S2: the share of the tolerance the samples may use; the rest covers what lies between them. */
const SAMPLED_SHARE = 0.9;
/** S2: the fewest samples of a segment. */
const MIN_SAMPLES = 16;
const MAX_SAMPLES = 1024;
/** S2: the most one new cubic turns. */
const MAX_TURN = (135 * Math.PI) / 180;
/** S3: a turn above this is a corner, judged this many tolerances away on both sides. */
const CORNER_TURN = Math.PI / 6;
const CORNER_REACH = 4;
/** S3: and again at half that, a quarter, and so on, this often in all. */
const CORNER_SCALES = 7;
/** S6: the most segments of a run in one pass, and the failures in a row that end its search. */
const MAX_RUN = 32;
const MAX_FAILURES = 8;
/** The samples of a run a cubic is fitted to. */
const FIT_POINTS = 16;
const FIT_ITERATIONS = 4;

const distance = (a: BPoint, b: BPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const angleBetween = (a: BPoint, b: BPoint) =>
  Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y));
const degenerate = (s: BSegment) =>
  distance(s.p0, s.p1) === 0 &&
  (s.kind === 'line' || (distance(s.p0, s.c1) === 0 && distance(s.p0, s.c2) === 0));

/** The points of `s` at even parameters, so close that its chords are within `sag` of it. */
function sampled(s: BSegment, sag: number): BPoint[] {
  let count = MIN_SAMPLES;
  if (s.kind === 'cubic') {
    const bend = (a: BPoint, b: BPoint, c: BPoint) =>
      Math.hypot(a.x - 2 * b.x + c.x, a.y - 2 * b.y + c.y);
    const most = 6 * Math.max(bend(s.p0, s.c1, s.c2), bend(s.c1, s.c2, s.p1));
    count = Math.min(MAX_SAMPLES, Math.max(count, Math.ceil(Math.sqrt(most / (8 * sag)))));
  }
  return Array.from({ length: count + 1 }, (_, i) =>
    i === 0 ? s.p0 : i === count ? s.p1 : pointAt(s, i / count),
  );
}

/** The squared distance of `p` from the line segment `a` to `b`. */
function squaredOff(p: BPoint, a: BPoint, b: BPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / length;
  const t = Math.min(1, Math.max(0, along));
  const x = a.x + t * dx - p.x;
  const y = a.y + t * dy - p.y;
  return x * x + y * y;
}

const offLine = (p: BPoint, a: BPoint, b: BPoint) => Math.sqrt(squaredOff(p, a, b));

/** Whether every point of `points` is within `limit` of the polyline `line`. */
function near(points: readonly BPoint[], line: readonly BPoint[], limit: number): boolean {
  const most = limit * limit;
  // The nearest stretch moves along with the points, so the search starts at the last one.
  let at = 0;
  const count = line.length - 1;
  const close = (p: BPoint, i: number) => squaredOff(p, line[i]!, line[i + 1]!) <= most;
  for (const p of points) {
    let found = -1;
    for (let k = 0; k < count && found < 0; k += 1) {
      if (at + k < count && close(p, at + k)) found = at + k;
      else if (k > 0 && at - k >= 0 && close(p, at - k)) found = at - k;
    }
    if (found < 0) return false;
    at = found;
  }
  return true;
}

/** Whether `s` runs along its chord without turning back. */
function straight(s: BSegment): boolean {
  if (s.kind === 'line') return true;
  const x = s.p1.x - s.p0.x;
  const y = s.p1.y - s.p0.y;
  const length = Math.hypot(x, y);
  if (length === 0) return degenerate(s);
  const along = (p: BPoint) => ((p.x - s.p0.x) * x + (p.y - s.p0.y) * y) / length;
  const across = (p: BPoint) => Math.abs((p.y - s.p0.y) * x - (p.x - s.p0.x) * y) / length;
  const small = 1e-9 * length;
  return (
    across(s.c1) <= small &&
    across(s.c2) <= small &&
    along(s.c1) >= -small &&
    along(s.c2) >= along(s.c1) - small &&
    along(s.c2) <= length + small
  );
}

/** How far the direction of `s` turns in all. */
function turnOf(s: BCubic): number {
  let sum = 0;
  let last = tangentAt(s, 0);
  for (let i = 1; i <= 32; i += 1) {
    const d = derivativeAt(s, i / 32);
    const next = i === 32 || Math.hypot(d.x, d.y) === 0 ? tangentAt(s, i / 32) : d;
    sum += angleBetween(last, next);
    last = next;
  }
  return sum;
}

type Track = Readonly<{
  points: readonly BPoint[];
  lengths: readonly number[];
  starts: readonly number[];
}>;

/** One subpath in node-local units, with what the search asks of it. */
export class SimplifyRuns {
  readonly count: number;
  /** The points that stay whatever the tolerance (S3): the ends and the corners. */
  readonly kept: readonly boolean[];
  private readonly samples: readonly (readonly BPoint[])[];
  private readonly level: readonly boolean[];
  private readonly limit: number;

  constructor(
    readonly segments: readonly BSegment[],
    closed: boolean,
    private readonly tolerance: number,
  ) {
    this.count = segments.length;
    this.limit = SAMPLED_SHARE * tolerance;
    this.level = segments.map(straight);
    this.samples = segments.map((s) => sampled(s, tolerance / 40));
    const track = this.track();
    this.kept = Array.from({ length: this.count + 1 }, (_, k) => {
      if (k === 0 || k === this.count) return true;
      if (this.ownTurn(k) <= CORNER_TURN) return false;
      for (let i = 0; i < CORNER_SCALES; i += 1) {
        const reach = (CORNER_REACH * tolerance) / 2 ** i;
        const back = this.direction(k, -1, reach, track, closed);
        const ahead = this.direction(k, 1, reach, track, closed);
        if (back === null || ahead === null) return false;
        if (angleBetween(back, ahead) <= CORNER_TURN) return false;
      }
      return true;
    });
  }

  /** All samples as one polyline, with the length up to each and the index of each point. */
  private track(): Track {
    const points = [this.segments[0]!.p0];
    const lengths = [0];
    const starts = [0];
    for (const samples of this.samples) {
      for (let i = 1; i < samples.length; i += 1) {
        lengths.push(lengths[lengths.length - 1]! + distance(samples[i - 1]!, samples[i]!));
        points.push(samples[i]!);
      }
      starts.push(points.length - 1);
    }
    return { points, lengths, starts };
  }

  /** S3: how far the path's own direction turns at point `k`; segments of length 0 are passed. */
  private ownTurn(k: number): number {
    let before = k - 1;
    while (before >= 0 && degenerate(this.segments[before]!)) before -= 1;
    let after = k;
    while (after < this.count && degenerate(this.segments[after]!)) after += 1;
    if (before < 0 || after === this.count) return 0;
    return angleBetween(tangentAt(this.segments[before]!, 1), tangentAt(this.segments[after]!, 0));
  }

  /** S3: the direction of travel before (`step` -1) or after point `k`, null without one. */
  private direction(
    k: number,
    step: 1 | -1,
    reach: number,
    track: Track,
    closed: boolean,
  ): BPoint | null {
    const { points, lengths, starts } = track;
    const neighbour = step === 1 ? k : k - 1;
    if (lengths[starts[neighbour + 1]!]! - lengths[starts[neighbour]!]! > reach) {
      return tangentAt(this.segments[neighbour]!, step === 1 ? 0 : 1);
    }
    const total = lengths[lengths.length - 1]!;
    if (closed && reach >= total) return null;
    let at = lengths[starts[k]!]! + step * reach;
    if (closed) at = at < 0 ? at + total : at > total ? at - total : at;
    else at = Math.min(total, Math.max(0, at));
    // The stretch that holds the length `at`.
    let lo = 0;
    let hi = lengths.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (lengths[mid]! <= at) lo = mid;
      else hi = mid;
    }
    const [a, b] = [points[lo]!, points[hi]!];
    const d = lengths[hi]! - lengths[lo]!;
    const t = d === 0 ? 0 : (at - lengths[lo]!) / d;
    const origin = points[starts[k]!]!;
    const x = (a.x + (b.x - a.x) * t - origin.x) * step;
    const y = (a.y + (b.y - a.y) * t - origin.y) * step;
    return x === 0 && y === 0 ? null : { x, y };
  }

  /** The samples of the segments `[i, j)` as one polyline. */
  private polyline(i: number, j: number): BPoint[] {
    const out = [this.segments[i]!.p0];
    for (let k = i; k < j; k += 1) {
      const points = this.samples[k]!;
      for (let m = 1; m < points.length; m += 1) out.push(points[m]!);
    }
    return out;
  }

  /** `FIT_POINTS` of those samples, evenly spread, both ends included. */
  private spread(i: number, j: number): BPoint[] {
    let total = 0;
    for (let k = i; k < j; k += 1) total += this.samples[k]!.length - 1;
    const out: BPoint[] = [];
    let k = i;
    let before = 0;
    for (let m = 0; m < FIT_POINTS; m += 1) {
      const index = Math.round((total * m) / (FIT_POINTS - 1));
      while (k + 1 < j && index - before >= this.samples[k]!.length) {
        before += this.samples[k]!.length - 1;
        k += 1;
      }
      out.push(this.samples[k]![index - before]!);
    }
    return out;
  }

  /**
   * The one segment that may replace the segments `[i, j)`, with its error at a few points, or
   * null; `holds` then checks it in full.
   */
  propose(i: number, j: number): Readonly<{ segment: BSegment; error: number }> | null {
    const { segments, limit } = this;
    const p0 = segments[i]!.p0;
    const p1 = segments[j - 1]!.p1;
    // Straight segments are within the limit of the line when their ends are, and the line of
    // them, since they lead from its one end to its other.
    let error = 0;
    for (let k = i; k < j && error <= limit; k += 1) {
      error = this.level[k]! ? Math.max(error, offLine(segments[k]!.p1, p0, p1)) : Infinity;
    }
    if (error <= limit) return { segment: { kind: 'line', p0, p1 }, error };
    let first = i;
    while (first < j && degenerate(segments[first]!)) first += 1;
    let last = j - 1;
    while (last > first && degenerate(segments[last]!)) last -= 1;
    if (first === j) return null;
    const t0 = tangentAt(segments[first]!, 0);
    const t1 = tangentAt(segments[last]!, 1);
    const back = { x: -t1.x, y: -t1.y };
    const fit = fitSingleCubic(this.spread(i, j), t0, back, limit, FIT_ITERATIONS);
    if (!(fit.error <= limit)) return null;
    const [, c1, c2] = fit.curve;
    return { segment: { kind: 'cubic', p0, c1, c2, p1 }, error: fit.error };
  }

  /** S2: whether a proposed `segment` and the segments `[i, j)` are within the tolerance. */
  holds(i: number, j: number, segment: BSegment): boolean {
    if (segment.kind === 'line') return true;
    if (turnOf(segment) > MAX_TURN) return false;
    const old = this.polyline(i, j);
    const next = sampled(segment, this.tolerance / 40);
    return near(old, next, this.limit) && near(next, old, this.limit);
  }
}

/** One segment of the result: over the old segments `[from, to)`, copied when `segment` is null. */
export type SimplifiedPart = Readonly<{ from: number; to: number; segment: BSegment | null }>;

type State = Readonly<{ size: number; error: number; from: number; before: number }>;

/**
 * One pass (S2, S6): the parts with the fewest segments, then the least error, among the runs of
 * up to `MAX_RUN` parts of `parts`. A closed subpath keeps at least 3 segments, or 2 when one is
 * a curve (S4), so the search tells results by their size up to 3 and by whether they curve.
 */
function pass(
  runs: SimplifyRuns,
  parts: readonly SimplifiedPart[],
  closed: boolean,
): readonly SimplifiedPart[] {
  const n = parts.length;
  type Option = {
    readonly from: number;
    readonly part: SimplifiedPart;
    readonly error: number;
    checked: boolean | null;
  };
  const into: Option[][] = Array.from({ length: n + 1 }, () => []);
  const errorOf = (part: SimplifiedPart) =>
    part.segment === null ? 0 : (runs.propose(part.from, part.to)?.error ?? 0);
  for (let i = 0; i < n; i += 1) {
    into[i + 1]!.push({ from: i, part: parts[i]!, error: errorOf(parts[i]!), checked: true });
    let failures = 0;
    for (let j = i + 2; j <= n && j - i <= MAX_RUN && failures < MAX_FAILURES; j += 1) {
      if (runs.kept[parts[j - 1]!.from]!) break;
      const from = parts[i]!.from;
      const to = parts[j - 1]!.to;
      const found = runs.propose(from, to);
      if (found === null) {
        failures += 1;
        continue;
      }
      failures = 0;
      const part = { from, to, segment: found.segment };
      into[j]!.push({ from: i, part, error: found.error, checked: null });
    }
  }
  // The states of a point: 2 · min(size, 3) + (whether a segment curves).
  const best: (State | null)[][] = Array.from(
    { length: n + 1 },
    () => Array(8).fill(null) as null[],
  );
  best[0]![0] = { size: 0, error: 0, from: -1, before: 0 };
  const curved = (part: SimplifiedPart) =>
    part.segment === null
      ? runs.segments[part.from]!.kind === 'cubic'
      : part.segment.kind === 'cubic';
  const chosen: (Option | null)[][] = Array.from(
    { length: n + 1 },
    () => Array(8).fill(null) as null[],
  );
  for (let j = 1; j <= n; j += 1) {
    const steps: { option: Option; state: number; next: State }[] = [];
    for (const option of into[j]!) {
      for (let s = 0; s < 8; s += 1) {
        const before = best[option.from]![s];
        if (before == null) continue;
        const size = Math.min(3, (s >> 1) + 1);
        const state = closed ? 2 * size + ((s & 1) | (curved(option.part) ? 1 : 0)) : 6;
        steps.push({
          option,
          state,
          next: {
            size: before.size + 1,
            error: before.error + option.error,
            from: option.from,
            before: s,
          },
        });
      }
    }
    steps.sort((a, b) => a.next.size - b.next.size || a.next.error - b.next.error);
    for (const { option, state, next } of steps) {
      if (best[j]![state] !== null) continue;
      option.checked ??= runs.holds(option.part.from, option.part.to, option.part.segment!);
      if (!option.checked) continue;
      best[j]![state] = next;
      chosen[j]![state] = option;
    }
  }
  const allowed = closed ? [5, 6, 7] : [6];
  let end = -1;
  for (const state of allowed) {
    const a = best[n]![state];
    if (a == null) continue;
    const b = end < 0 ? null : best[n]![end]!;
    if (b === null || a.size < b.size || (a.size === b.size && a.error < b.error)) end = state;
  }
  if (end < 0) return parts;
  const out: SimplifiedPart[] = [];
  for (let j = n, s = end; j > 0;) {
    const { from, before } = best[j]![s]!;
    out.push(chosen[j]![s]!.part);
    j = from;
    s = before;
  }
  return out.reverse();
}

/** S2 to S6 for one subpath: the parts of the result, or null when no point can go. */
export function simplifySegments(
  segments: readonly BSegment[],
  closed: boolean,
  tolerance: number,
): readonly SimplifiedPart[] | null {
  if (segments.length < 2) return null;
  const runs = new SimplifyRuns(segments, closed, tolerance);
  let parts: readonly SimplifiedPart[] = segments.map((_, k) => ({
    from: k,
    to: k + 1,
    segment: null,
  }));
  // Later passes join the parts of the pass before; each is measured against the old path.
  for (;;) {
    const next = pass(runs, parts, closed);
    if (next.length >= parts.length) break;
    parts = next;
    if (segments.length <= MAX_RUN) break;
  }
  return parts.length < segments.length ? parts : null;
}

/** A subpath's segments in node-local units; a closed one ends where it starts. */
function localSegments(subpath: ModelSubpath, width: number, height: number): BSegment[] {
  const point = (p: EditPoint) => localOf(p, width, height);
  const { anchors, segments } = subpath;
  return segments.map((segment, k): BSegment => {
    const p0 = point(anchors[k]!);
    const p1 = point(anchors[(k + 1) % anchors.length]!);
    return segment.kind === 'line'
      ? { kind: 'line', p0, p1 }
      : { kind: 'cubic', p0, c1: point(segment.c1), c2: point(segment.c2), p1 };
  });
}

/** The simplified `path` in a `width` by `height` box as a model, or null when nothing goes. */
function simplified(path: PathData, width: number, height: number, tolerance: number) {
  let changed = false;
  const model = readAnchorModel(path).map((subpath): ModelSubpath => {
    const parts = simplifySegments(
      localSegments(subpath, width, height),
      subpath.closed,
      tolerance,
    );
    if (parts === null) return subpath;
    changed = true;
    const anchors = parts.map(({ from }) => subpath.anchors[from]!);
    if (!subpath.closed) anchors.push(subpath.anchors[subpath.anchors.length - 1]!);
    const segments = parts.map(({ from, segment }): ModelSegment => {
      if (segment === null) return subpath.segments[from]!;
      if (segment.kind === 'line') return { kind: 'line' };
      const { c1, c2 } = segment;
      return { kind: 'cubic', c1: localPoint(c1.x, c1.y), c2: localPoint(c2.x, c2.y) };
    });
    return { ...subpath, anchors, segments };
  });
  return changed ? model : null;
}

/**
 * V75-S1: the paths `simplifyPaths { ids }` takes, in paint order. A boolean is not taken, so a
 * node in one is only when it is listed itself (V129-E6, V175-N1).
 */
export function simplifyTargets(document: DocumentV8, ids: readonly string[]): readonly string[] {
  const tree = documentTree(document);
  return listedSubtrees(document, ids).filter(
    (id) => tree.node(id)?.type === 'path' && (ids.includes(id) || !inBoolean(tree, id)),
  );
}

/** `simplifyPaths` (section 3). */
export function simplifyPaths(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'simplifyPaths' }>,
  finish: Finish,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  const { tolerance } = command;
  if (typeof tolerance !== 'number' || !Number.isFinite(tolerance) || !(tolerance > 0)) {
    return fail('editor.invalid-command', '/tolerance');
  }
  if (ids.some((id) => nodeOf(document, id) === undefined)) return fail('editor.unknown-node');
  const targets = simplifyTargets(document, ids);
  if (targets.length === 0) return fail('editor.not-a-path');
  const draft = new Draft(document);
  const changed: string[] = [];
  for (const id of targets) {
    const node = document.nodes[id] as PathNodeV8;
    const model = simplified(node.path, node.frame.width, node.frame.height, tolerance);
    if (model === null) continue;
    const { verbs, points } = writeAnchorModel(model);
    const { frame, unit } = renormalize(points, node.frame, node.rotation);
    draft.set({ ...plainPath(node), frame, path: { ...node.path, verbs, points: unit } });
    changed.push(id);
  }
  // S5: nothing to remove records no step and no event.
  if (changed.length === 0) return { ok: true, document, touched: [], created: [] };
  const result = success(finish(draft), draft, []);
  return result.ok ? { ...result, ids: changed } : result;
}
