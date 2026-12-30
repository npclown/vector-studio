import type { Stroke } from '@vector-studio/model';
import { outlineContours } from './boolean-command.js';
import {
  BOOLEAN_MAX_SEGMENTS,
  booleanOp,
  boxesOverlap,
  closestParam,
  controlBox,
  derivativeAt,
  distance,
  pointAt,
  rayCrossings,
  signedArea,
  splitCubic,
  tangentAt,
  type BBox,
  type BCubic,
  type BPoint,
  type BSegment,
} from './boolean/index.js';
import { dashRun, runsOf, shaftParts, type RunSource, type StrokeRun } from './dash-run.js';
import { fitSingleCubic } from './freehand.js';
import { IDENTITY } from './geometry.js';
import { LINE_DASH_LIMIT } from './line-dash.js';
import {
  headContour,
  headCut,
  headVertices,
  isFilledKind,
  runHeads,
  type EndKinds,
  type FilledKind,
  type Head,
} from './path-ends.js';

export { runsOf };

// V-75 contract (docs/plans/viz-v75-outline-simplify-contract.md), O2, O3 and O9: the region of a
// stroke as closed contours of lines and cubics. Each segment's sweep, join and cap is a contour
// of its own (a piece). Every piece winds the same way, so their `nonzero` region is the stroke
// (B2 stroke contract, ST-S1 to S10), and the boolean engine then removes the overlaps.

export type StrokeStyle = Pick<Stroke, 'width' | 'cap' | 'join' | 'miterLimit' | 'dash'>;
/** V71-G1: where the stroke lies; `inside` and `outside` need a closed path. */
export type StrokeAlign = 'center' | 'inside' | 'outside';
export type Contour = readonly BSegment[];
export type OutlineFailure = 'empty' | 'too-large' | 'failed';
export type OutlineResult =
  | Readonly<{ ok: true; contours: readonly Contour[] }>
  | Readonly<{ ok: false; code: OutlineFailure }>;

type Source = RunSource;

/** V75-O3: the most segments of one command's results. */
export const OUTLINE_MAX_SEGMENTS = 65_536;
/** V75-O3: the most segments of one stroke's pieces, counted before any are combined. */
export const OUTLINE_MAX_PIECES = 131_072;
/** The segments of pieces combined at once; larger sets are halved first. */
const UNION_CHUNK = 1024;
/** Turn of one piece of a bend tighter than the stroke. */
const FOLD_TURN = Math.PI / 6;

const failure = (code: OutlineFailure): OutlineResult => ({ ok: false, code });
const same = (a: BPoint, b: BPoint) => a.x === b.x && a.y === b.y;
const along = (p: BPoint, d: BPoint, s: number): BPoint => ({ x: p.x + d.x * s, y: p.y + d.y * s });
const negate = (d: BPoint): BPoint => ({ x: -d.x, y: -d.y });
/** The unit normal a quarter turn clockwise on screen from `d`: the stroke's `+` side. */
const normal = (d: BPoint): BPoint => ({ x: -d.y, y: d.x });
const cross = (a: BPoint, b: BPoint) => a.x * b.y - a.y * b.x;
const dot = (a: BPoint, b: BPoint) => a.x * b.x + a.y * b.y;
const angleBetween = (a: BPoint, b: BPoint) => Math.atan2(cross(a, b), dot(a, b));
const line = (p0: BPoint, p1: BPoint): BSegment => ({ kind: 'line', p0, p1 });

function unit(d: BPoint): BPoint {
  const l = Math.sqrt(d.x * d.x + d.y * d.y);
  return { x: d.x / l, y: d.y / l };
}

function reversed(contour: Contour): BSegment[] {
  return contour
    .map((s): BSegment =>
      s.kind === 'line' ? line(s.p1, s.p0) : { ...s, p0: s.p1, c1: s.c2, c2: s.c1, p1: s.p0 },
    )
    .reverse();
}

/** The chain through `parts`, closed, joined by lines where they do not meet. */
function ring(...parts: readonly Contour[]): BSegment[] {
  const out: BSegment[] = [];
  for (const s of parts.flat()) {
    const last = out[out.length - 1];
    if (last !== undefined && !same(last.p1, s.p0)) out.push(line(last.p1, s.p0));
    if (s.kind !== 'line' || !same(s.p0, s.p1)) out.push(s);
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (first !== undefined && last !== undefined && !same(last.p1, first.p0)) {
    out.push(line(last.p1, first.p0));
  }
  return out;
}

const polygon = (...points: readonly BPoint[]): BSegment[] =>
  ring(points.slice(1).map((p, i) => line(points[i]!, p)));

/** Whether a contour turns the way every piece must (positive area). */
const oriented = (contour: BSegment[]): BSegment[] =>
  signedArea(contour) < 0 ? reversed(contour) : contour;

/** `s` with a handle within rounding of its end point, which has no direction, put on it. */
function settled(s: BSegment): BSegment {
  if (s.kind === 'line') return s;
  const { p0, c1, c2, p1 } = s;
  const near = 1e-12 * Math.max(distance(p0, c1), distance(c1, c2), distance(c2, p1));
  const start = distance(p0, c1) <= near ? p0 : c1;
  return { ...s, c1: start, c2: distance(c2, p1) <= near ? p1 : c2 };
}

/** The circle arc about `c` from the unit normal `n0` through `turn` radians to `n1`. */
function arc(c: BPoint, r: number, n0: BPoint, n1: BPoint, turn: number, tau: number): BSegment[] {
  // A cubic over a quarter circle is off by 2.73e-4 r, falling with the sixth power of the angle.
  const quarter = Math.min(1, (tau / 2 / (2.73e-4 * r)) ** (1 / 6));
  const count = Math.max(1, Math.ceil(Math.abs(turn) / ((Math.PI / 2) * quarter) - 1e-9));
  const step = turn / count;
  const k = (4 / 3) * Math.tan(step / 4) * r;
  const at = (i: number): BPoint => {
    if (i === 0) return n0;
    if (i === count) return n1;
    const cos = Math.cos(step * i);
    const sin = Math.sin(step * i);
    return { x: n0.x * cos - n0.y * sin, y: n0.x * sin + n0.y * cos };
  };
  return Array.from({ length: count }, (_, i) => {
    const a = at(i);
    const b = at(i + 1);
    const p0 = along(c, a, r);
    const p1 = along(c, b, r);
    return { kind: 'cubic', p0, c1: along(p0, normal(a), k), c2: along(p1, normal(b), -k), p1 };
  });
}

/** The disk about `c`, with a point on every one of `normals` and its opposite. */
function disk(c: BPoint, r: number, normals: readonly BPoint[], tau: number): BSegment[] {
  const around = [...normals, ...normals.map(negate)]
    .map((n) => ({ n, a: Math.atan2(n.y, n.x) }))
    .sort((x, y) => x.a - y.a)
    .filter((x, i, all) => i === 0 || x.a - all[i - 1]!.a > 1e-9);
  return around.flatMap(({ n, a }, i) => {
    const next = around[(i + 1) % around.length]!;
    const turn = i + 1 === around.length ? next.a - a + 2 * Math.PI : next.a - a;
    return arc(c, r, n, next.n, turn, tau);
  });
}

/** Real roots in (0, 1) of the polynomial with `coefficients`, highest power first. */
function roots01(coefficients: readonly number[]): number[] {
  const degree = coefficients.length - 1;
  if (degree < 1) return [];
  const at = (t: number) => coefficients.reduce((sum, c) => sum * t + c, 0);
  // Between the roots of the derivative the polynomial is monotone.
  const stops = [0, ...roots01(coefficients.slice(0, -1).map((c, i) => c * (degree - i))), 1];
  const out: number[] = [];
  for (let i = 0; i + 1 < stops.length; i += 1) {
    let lo = stops[i]!;
    let hi = stops[i + 1]!;
    const sign = Math.sign(at(lo));
    if (sign === 0 && lo > 0) out.push(lo);
    if (sign * Math.sign(at(hi)) >= 0) continue;
    for (let k = 0; k < 60; k += 1) {
      const mid = (lo + hi) / 2;
      if (Math.sign(at(mid)) === sign) lo = mid;
      else hi = mid;
    }
    out.push((lo + hi) / 2);
  }
  return out;
}

/** Where `values` peak inside the list; ripples as small as rounding makes them do not count. */
function peaks(values: readonly number[]): number[] {
  const out: number[] = [];
  let [high, low] = [0, 0];
  let rising = false;
  for (let i = 1; i < values.length; i += 1) {
    if (values[i]! > values[high]!) high = i;
    if (values[i]! < values[low]!) low = i;
    if (rising && values[i]! < values[high]! * (1 - 1e-9)) {
      out.push(high);
      rising = false;
      low = i;
    } else if (!rising && values[i]! * (1 - 1e-9) > values[low]!) {
      rising = true;
      high = i;
    }
  }
  return out;
}

/** A segment with the unit directions its ends meet their neighbours at. */
type Part = { seg: BSegment; t0: BPoint; t1: BPoint };

/** What a cubic's sweep needs: its splits, and the one-sided direction at each. */
class CubicSweep {
  /** Interior reversals (ST-S8), where the direction jumps. */
  readonly cusps: number[] = [];
  /**
   * The points where the curve stands still, with half the second derivative over 3 there (zero
   * where it goes on the way it came). Close to one the control points give only rounding noise for
   * the direction, so there it comes from the derivative with that root divided out.
   */
  private readonly stops: Readonly<{ t: number; m: BPoint }>[] = [];
  readonly breaks: number[];
  /** The second derivative is `6 (a t + b)`, the first `3 (a t² + 2 b t + c)`. */
  private readonly a: BPoint;
  private readonly b: BPoint;

  constructor(
    private readonly part: Part,
    private readonly seg: BCubic,
    private readonly r: number,
  ) {
    const { p0, c1, c2, p1 } = seg;
    const c = { x: c1.x - p0.x, y: c1.y - p0.y };
    this.b = { x: c2.x - 2 * c1.x + p0.x, y: c2.y - 2 * c1.y + p0.y };
    this.a = { x: p1.x - 3 * c2.x + 3 * c1.x - p0.x, y: p1.y - 3 * c2.y + 3 * c1.y - p0.y };
    const { a, b } = this;
    const scale = Math.max(...[c, b, a].map((v) => Math.abs(v.x) + Math.abs(v.y)));
    const slow = roots01([
      2 * dot(a, a),
      6 * dot(a, b),
      4 * dot(b, b) + 2 * dot(a, c),
      2 * dot(b, c),
    ]);
    // A handle on its end point: the curve stands still at that end, which is no cusp, and
    // rounding can put a root of `slow` beside it.
    const [starts, ends] = [same(p0, c1), same(c2, p1)];
    if (starts) this.stops.push({ t: 0, m: same(c1, c2) ? { x: 0, y: 0 } : b });
    if (ends) this.stops.push({ t: 1, m: { x: c1.x - p1.x, y: c1.y - p1.y } });
    const samples = new Set<number>();
    for (let i = 0; i <= 64; i += 1) samples.add(i / 64);
    for (const t of slow) {
      const atEnd = (starts && t < 1e-9) || (ends && t > 1 - 1e-9);
      const m = { x: a.x * t + b.x, y: a.y * t + b.y };
      const pull = Math.hypot(m.x, m.y);
      const speed = this.speed(t);
      if (!atEnd && speed <= 1e-7 * scale) {
        const turns = pull > 1e-4 * scale;
        // Beside an end with a tiny handle the curve only slows down to that handle's length.
        if (!turns || speed <= 1e-3 * pull * Math.min(t, 1 - t)) {
          if (turns) this.cusps.push(t);
          this.stops.push({ t, m: turns ? m : { x: 0, y: 0 } });
        }
      }
      // The curvature can peak in a very short stretch about the slowest point.
      for (let k = 6; k <= 40; k += 1) {
        for (const near of [t - 2 ** -k, t + 2 ** -k]) if (near > 0 && near < 1) samples.add(near);
      }
      samples.add(t);
    }
    const ts = [...samples].sort((x, y) => x - y);
    // The two inflections of a curve that stands still are where it does.
    const breaks = new Set(
      this.stops.length > 0 ? this.cusps : roots01([cross(b, a), cross(c, a), cross(c, b)]),
    );
    // Where the offset on either side turns back (the radius of curvature is the half width).
    for (const side of [1, -1]) {
      for (let i = 0; i + 1 < ts.length; i += 1) {
        let lo = ts[i]!;
        let hi = ts[i + 1]!;
        const low = this.forward(lo, side);
        if (low === this.forward(hi, side)) continue;
        for (let k = 0; k < 50; k += 1) {
          const mid = (lo + hi) / 2;
          if (this.forward(mid, side) === low) lo = mid;
          else hi = mid;
        }
        breaks.add((lo + hi) / 2);
      }
    }
    // The centre of curvature turns back where the curvature peaks; `fold` follows it between.
    const bend = ts.map((t) => Math.abs(this.curvature(t)));
    for (const i of peaks(bend)) {
      if (this.cusps.includes(ts[i]!) || bend[i]! * r < 1) continue;
      let lo = ts[i - 1]!;
      let hi = ts[i + 1]!;
      for (let k = 0; k < 40; k += 1) {
        const third = (hi - lo) / 3;
        const left = Math.abs(this.curvature(lo + third));
        if (left < Math.abs(this.curvature(hi - third))) lo += third;
        else hi -= third;
      }
      breaks.add((lo + hi) / 2);
    }
    this.breaks = [0, ...breaks, 1]
      .sort((x, y) => x - y)
      .filter((t, i, all) => i === 0 || t - all[i - 1]! > 1e-12);
    this.breaks[this.breaks.length - 1] = 1;
  }

  private speed(t: number): number {
    const d = derivativeAt(this.seg, t);
    return Math.sqrt(d.x * d.x + d.y * d.y) / 3;
  }

  /** The nearest point where the curve stands still, or null when it never does. */
  private stop(t: number): Readonly<{ t: number; m: BPoint }> | null {
    let found: Readonly<{ t: number; m: BPoint }> | null = null;
    for (const stop of this.stops) {
      if (found === null || Math.abs(t - stop.t) < Math.abs(t - found.t)) found = stop;
    }
    return found;
  }

  /** The curvature at `t`, positive toward the `+` side; infinite at a cusp. */
  private curvature(t: number): number {
    const { a, b } = this;
    const stop = this.stop(t);
    if (stop !== null) {
      // The derivative is `3 s (a s + 2 m)` at `s` from the stop.
      const { m } = stop;
      const s = t - stop.t;
      const bend = cross(m, a);
      if (Math.abs(bend) <= 1e-12 * Math.hypot(m.x, m.y) * Math.hypot(a.x, a.y)) return 0;
      const rest = Math.hypot(a.x * s + 2 * m.x, a.y * s + 2 * m.y);
      return (2 * bend) / (3 * Math.abs(s) * rest ** 3);
    }
    const d = derivativeAt(this.seg, t);
    const dd = { x: 6 * (a.x * t + b.x), y: 6 * (a.y * t + b.y) };
    const bend = cross(d, dd);
    return bend === 0 ? 0 : bend / (d.x * d.x + d.y * d.y) ** 1.5;
  }

  /** Whether the offset on `side` runs the curve's own way at `t`. */
  forward(t: number, side: number): boolean {
    return side * this.r * this.curvature(t) <= 1;
  }

  /** The centre of curvature at `t`. */
  centre(t: number, from: boolean): BPoint {
    const p = pointAt(this.seg, t);
    if (this.cusps.includes(t)) return p;
    return along(p, normal(this.direction(t, from)), 1 / this.curvature(t));
  }

  /** The direction at `t` as seen from the parameters after it (`from`) or before it. */
  direction(t: number, from: boolean): BPoint {
    if (t === 0) return this.part.t0;
    if (t === 1) return this.part.t1;
    const stop = this.stop(t);
    if (stop === null) return tangentAt(this.seg, t);
    const { a } = this;
    const { m } = stop;
    if (m.x === 0 && m.y === 0) return unit(a);
    const s = t - stop.t;
    const d = unit({ x: a.x * s + 2 * m.x, y: a.y * s + 2 * m.y });
    return s > 0 || (s === 0 && from) ? d : negate(d);
  }

  offset(t: number, from: boolean, side: number): BPoint {
    const p = t === 0 ? this.seg.p0 : t === 1 ? this.seg.p1 : pointAt(this.seg, t);
    return along(p, normal(this.direction(t, from)), side * this.r);
  }

  /** The offset curve on `side` over `[a, b]`, within `tau`. */
  side(a: number, b: number, side: number, tau: number, depth = 0): BSegment[] {
    const count = 16;
    const points = Array.from({ length: count + 1 }, (_, i) =>
      this.offset(a + ((b - a) * i) / count, i < count, side),
    );
    const p0 = points[0]!;
    const p1 = points[count]!;
    if (points.every((p) => distance(p, p0) <= tau / 4)) return [line(p0, p1)];
    const way = this.forward((a + b) / 2, side) ? 1 : -1;
    const t0 = this.direction(a, true);
    const t1 = this.direction(b, false);
    const { curve, error } = fitSingleCubic(
      points,
      { x: t0.x * way, y: t0.y * way },
      { x: -t1.x * way, y: -t1.y * way },
      tau / 2,
    );
    if (error <= tau / 2 || depth >= 16) {
      return [{ kind: 'cubic', p0, c1: curve[1], c2: curve[2], p1 }];
    }
    const mid = (a + b) / 2;
    return [...this.side(a, mid, side, tau, depth + 1), ...this.side(mid, b, side, tau, depth + 1)];
  }

  /** How far the direction turns over `[a, b]`, which has no inflection inside. */
  turn(a: number, b: number): number {
    let sum = 0;
    for (let i = 0; i < 4; i += 1) {
      const t0 = a + ((b - a) * i) / 4;
      const t1 = a + ((b - a) * (i + 1)) / 4;
      sum += Math.abs(angleBetween(this.direction(t0, true), this.direction(t1, false)));
    }
    return sum;
  }
}

/** The point where segments `a0 a1` and `b0 b1` cross, or null. */
function crossing(a0: BPoint, a1: BPoint, b0: BPoint, b1: BPoint): BPoint | null {
  const u = { x: a1.x - a0.x, y: a1.y - a0.y };
  const v = { x: b1.x - b0.x, y: b1.y - b0.y };
  const w = { x: b0.x - a0.x, y: b0.y - a0.y };
  const den = cross(u, v);
  if (den === 0) return null;
  const s = cross(w, v) / den;
  const t = cross(w, u) / den;
  return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? along(a0, u, s) : null;
}

/** The pieces of one connected part of a stroke; `simple` ones need no union. */
type StrokePart = Readonly<{ pieces: readonly Contour[]; simple: boolean }>;

type Bare = Readonly<{ start: boolean; end: boolean }>;
const CAPPED: Bare = { start: false, end: false };

/** The pieces of one run and, when it needs no union, the finished contour. */
class RunPieces {
  readonly pieces: BSegment[][] = [];
  /** The segments of `pieces`; past `limit` the rest of the run is left out. */
  size = 0;
  simple = false;

  constructor(
    run: StrokeRun,
    private readonly style: StrokeStyle,
    private readonly r: number,
    private readonly tau: number,
    limit: number,
    /** V168-G3: the ends of an open run that take no cap. */
    private readonly bare: Bare = CAPPED,
  ) {
    const { cap } = style;
    if (run.segments.length === 0) {
      const { at } = run;
      if (cap === 'round')
        this.add(
          disk(
            at,
            r,
            [
              { x: 1, y: 0 },
              { x: 0, y: 1 },
            ],
            tau,
          ),
        );
      if (cap === 'square') {
        const corner = (x: number, y: number) => ({ x: at.x + x * r, y: at.y + y * r });
        this.add(polygon(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)));
      }
      this.simple = true;
      return;
    }
    const parts = run.segments.map(settled).map((seg): Part => ({
      seg,
      t0: tangentAt(seg, 0),
      t1: tangentAt(seg, 1),
    }));
    const joins = new Map<Part, Part>();
    parts.forEach((part, i) => {
      const next = parts[i + 1] ?? (run.closed ? parts[0]! : null);
      if (next === null) return;
      if (Math.abs(angleBetween(part.t1, next.t0)) * r > tau) {
        joins.set(part, next);
        return;
      }
      // O2: directions this close meet in one shared normal.
      const mean = unit({ x: part.t1.x + next.t0.x, y: part.t1.y + next.t0.y });
      part.t1 = mean;
      next.t0 = mean;
    });
    if (!run.closed && parts.length === 1 && this.single(parts[0]!)) return;
    // In order along the run, so that the halves `united` makes hold neighbours.
    for (const part of parts) {
      if (this.size > limit) return;
      this.sweep(part);
      const next = joins.get(part);
      if (next !== undefined) this.join(part, next);
    }
    if (run.closed) return;
    const first = parts[0]!;
    const last = parts[parts.length - 1]!;
    if (!bare.start) this.cap(first.seg.p0, negate(first.t0), first.seg);
    if (!bare.end) this.cap(last.seg.p1, last.t1, last.seg);
  }

  private add(contour: BSegment[]): void {
    if (contour.length <= 1 || signedArea(contour) === 0) return;
    this.pieces.push(oriented(contour));
    this.size += contour.length;
  }

  /** The outline of a gently turning single segment with its caps, which cannot overlap itself. */
  private single(part: Part): boolean {
    const { seg, t0, t1 } = part;
    const { r } = this;
    let right: BSegment[];
    let left: BSegment[];
    if (seg.kind === 'line') {
      right = [line(along(seg.p0, normal(t0), -r), along(seg.p1, normal(t1), -r))];
      left = [line(along(seg.p1, normal(t1), r), along(seg.p0, normal(t0), r))];
    } else {
      const sweep = new CubicSweep(part, seg, r);
      const { breaks } = sweep;
      let turn = 0;
      for (let i = 0; i + 1 < breaks.length; i += 1) {
        const mid = (breaks[i]! + breaks[i + 1]!) / 2;
        if (!sweep.forward(mid, 1) || !sweep.forward(mid, -1)) return false;
        turn += sweep.turn(breaks[i]!, breaks[i + 1]!);
      }
      if (sweep.cusps.length > 0 || turn > Math.PI / 2) return false;
      right = this.sides(sweep, -1);
      left = reversed(this.sides(sweep, 1));
    }
    const { bare } = this;
    const [before, after] = [
      bare.start ? [] : this.capEdge(seg.p0, negate(t0)),
      bare.end ? [] : this.capEdge(seg.p1, t1),
    ];
    this.add(ring(right, after, left, before));
    this.simple = true;
    return true;
  }

  private sides(sweep: CubicSweep, side: number): BSegment[] {
    return sweep.breaks.slice(1).flatMap((b, i) => sweep.side(sweep.breaks[i]!, b, side, this.tau));
  }

  /** The far edge of the cap at `p` facing `out`, from the `-` side of `out` to its `+` side. */
  private capEdge(p: BPoint, out: BPoint): BSegment[] {
    const { r, tau } = this;
    const n = normal(out);
    if (this.style.cap === 'round') {
      return [
        ...arc(p, r, negate(n), out, Math.PI / 2, tau),
        ...arc(p, r, out, n, Math.PI / 2, tau),
      ];
    }
    if (this.style.cap === 'butt') return [];
    const tip = along(p, out, r);
    return [line(along(tip, n, -r), along(tip, n, r))];
  }

  private cap(p: BPoint, out: BPoint, seg: BSegment): void {
    const { r } = this;
    const { cap } = this.style;
    if (cap === 'butt') return;
    if (cap === 'round' && !this.covers(seg)) {
      this.add(disk(p, r, [out, normal(out)], this.tau));
      return;
    }
    const n = normal(out);
    const base = line(along(p, n, r), along(p, n, -r));
    this.add(ring([base], this.capEdge(p, out)));
  }

  /** Whether the back half of a disk at an end of `seg` lies in its sweep. */
  private covers(seg: BSegment): boolean {
    return seg.kind === 'line' && distance(seg.p0, seg.p1) >= this.r;
  }

  private sweep(part: Part): void {
    const { seg, t0, t1 } = part;
    const { r, tau } = this;
    if (seg.kind === 'line') {
      const n0 = normal(t0);
      const n1 = normal(t1);
      this.add(
        polygon(
          along(seg.p0, n0, -r),
          along(seg.p1, n1, -r),
          along(seg.p1, n1, r),
          along(seg.p0, n0, r),
        ),
      );
      return;
    }
    const sweep = new CubicSweep(part, seg, r);
    for (const t of sweep.cusps) {
      const d = sweep.direction(t, true);
      this.add(disk(pointAt(seg, t), r, [d, normal(d)], tau));
    }
    // Neighbouring stretches without a fold are one piece.
    let right: BSegment[] = [];
    let left: BSegment[] = [];
    const flush = () => {
      if (right.length > 0) this.add(ring(right, reversed(left)));
      right = [];
      left = [];
    };
    for (let i = 0; i + 1 < sweep.breaks.length; i += 1) {
      const a = sweep.breaks[i]!;
      const b = sweep.breaks[i + 1]!;
      if (sweep.cusps.includes(a)) flush();
      const mid = (a + b) / 2;
      const fold = !sweep.forward(mid, 1) ? 1 : !sweep.forward(mid, -1) ? -1 : 0;
      if (fold === 0) {
        right.push(...sweep.side(a, b, -1, tau));
        left.push(...sweep.side(a, b, 1, tau));
      } else {
        flush();
        this.fold(sweep, a, b, fold, 0);
      }
    }
    flush();
  }

  /**
   * A stretch whose radius of curvature is below the half width on `side`: its sweep turns over
   * at the centre of curvature, so each narrow part is two lobes that meet where its end normals
   * cross.
   */
  private fold(sweep: CubicSweep, a: number, b: number, side: number, depth: number): void {
    if (sweep.turn(a, b) > FOLD_TURN && depth < 24) {
      const mid = (a + b) / 2;
      this.fold(sweep, a, mid, side, depth + 1);
      this.fold(sweep, mid, b, side, depth + 1);
      return;
    }
    const { tau } = this;
    const outer = sweep.side(a, b, -side, tau);
    const inner = sweep.side(a, b, side, tau);
    const [o0, o1] = [outer[0]!.p0, outer[outer.length - 1]!.p1];
    const [i0, i1] = [inner[0]!.p0, inner[inner.length - 1]!.p1];
    const x = crossing(o0, i0, o1, i1);
    if (x === null) {
      this.add(ring(outer, reversed(inner)));
      return;
    }
    this.add(ring(outer, [line(o1, x)]));
    this.add(ring(inner, [line(i1, x)]));
    // The normals between the two also cover the gap from `x` to the path of their centres.
    const count = 8;
    const centres = Array.from({ length: count + 1 }, (_, i) =>
      sweep.centre(a + ((b - a) * i) / count, i < count),
    );
    const gap = polygon(x, ...centres);
    const reach = Math.max(...centres.map((c) => distance(c, x)));
    // A gap thinner than the tolerance is left out: slivers only trouble the engine.
    if (Math.abs(signedArea(gap)) > (tau / 2) * reach) this.add(gap);
  }

  private join(a: Part, b: Part): void {
    const { r, tau } = this;
    const { join, miterLimit } = this.style;
    const p = b.seg.p0;
    const turn = angleBetween(a.t1, b.t0);
    const na = normal(a.t1);
    const nb = normal(b.t0);
    if (join === 'round' && !(this.covers(a.seg) && this.covers(b.seg))) {
      this.add(disk(p, r, [na, nb], tau));
      return;
    }
    const outer = turn > 0 ? -1 : 1;
    const from = along(p, na, outer * r);
    const to = along(p, nb, outer * r);
    if (join === 'round') {
      const side = (n: BPoint): BPoint => ({ x: n.x * outer, y: n.y * outer });
      this.add(ring([line(p, from)], arc(p, r, side(na), side(nb), turn, tau)));
      return;
    }
    // ST-S6: an exact reversal has no tip and no bevel area.
    if (Math.PI - Math.abs(turn) < 1e-9) return;
    if (join === 'miter' && 1 / Math.cos(turn / 2) <= miterLimit * (1 + 1e-12)) {
      const k = (outer * r) / (1 + dot(na, nb));
      this.add(polygon(p, from, { x: p.x + (na.x + nb.x) * k, y: p.y + (na.y + nb.y) * k }, to));
      return;
    }
    this.add(polygon(p, from, to));
  }
}

function boxOf(contours: readonly Contour[]): BBox {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const s of contours.flat()) {
    const b = controlBox(s);
    box.minX = Math.min(box.minX, b.minX);
    box.minY = Math.min(box.minY, b.minY);
    box.maxX = Math.max(box.maxX, b.maxX);
    box.maxY = Math.max(box.maxY, b.maxY);
  }
  return box;
}

const sizeOf = (contours: readonly Contour[]) => contours.reduce((sum, c) => sum + c.length, 0);

/** The winding number of `contours` about `p`. */
export function windingAt(contours: readonly Contour[], p: BPoint): number {
  const frame = (q: BPoint): BPoint => ({ x: q.x - p.x, y: q.y - p.y });
  let sum = 0;
  for (const contour of contours) for (const s of contour) sum += rayCrossings(s, frame);
  return sum;
}

/** O3's check: points beside the edges of `pieces` lie in `result` exactly when in `pieces`. */
function agrees(pieces: readonly Contour[], result: readonly Contour[], tau: number): boolean {
  const edges = pieces.flat();
  const stride = Math.max(1, Math.floor(edges.length / 96));
  const clear = 0.05 * tau;
  for (let i = 0; i < edges.length; i += stride) {
    const s = edges[i]!;
    const n = normal(tangentAt(s, 0.4));
    for (const side of [3 * tau, -3 * tau]) {
      const p = along(pointAt(s, 0.4), n, side);
      if ((windingAt(pieces, p) !== 0) === (windingAt(result, p) !== 0)) continue;
      if (edges.every((edge) => closestParam(edge, p).d > clear)) return false;
    }
  }
  return true;
}

/**
 * The union of `pieces` with as few overlaps as the engine manages: a set it refuses is halved,
 * and halves that cannot be combined stay separate contours, which `nonzero` also adds up.
 */
function united(pieces: readonly Contour[], tau: number): readonly Contour[] {
  if (pieces.length <= 1 || sizeOf(pieces) <= UNION_CHUNK) {
    const whole = unionOnce(pieces, tau);
    if (whole !== null || pieces.length <= 1) return whole ?? pieces;
  }
  const half = pieces.length >> 1;
  const both = [...united(pieces.slice(0, half), tau), ...united(pieces.slice(half), tau)];
  return (sizeOf(both) > BOOLEAN_MAX_SEGMENTS ? null : unionOnce(both, tau)) ?? both;
}

function unionOnce(pieces: readonly Contour[], tau: number): readonly Contour[] | null {
  const result = booleanOp('union', [{ contours: pieces, fillRule: 'nonzero' }]);
  if (!result.ok) return null;
  // The engine's outer contours wind the other way than the pieces.
  const contours = tidied(result.contours.map(reversed), tau);
  return agrees(pieces, contours, tau) ? contours : null;
}

/** One segment for `a` then `b`, when they are two stretches of one line or one curve. */
function rejoined(a: BSegment, b: BSegment, tau: number): BSegment | null {
  if (a.kind === 'line' && b.kind === 'line') {
    if (dot(tangentAt(a, 1), tangentAt(b, 0)) <= 0) return null;
    const whole = line(a.p0, b.p1);
    return closestParam(whole, a.p1).d <= tau / 100 ? whole : null;
  }
  if (a.kind !== 'cubic' || b.kind !== 'cubic') return null;
  const before = distance(a.c2, a.p1);
  const after = distance(b.p0, b.c1);
  const t = before / (before + after);
  if (!(t > 1e-3 && t < 1 - 1e-3)) return null;
  const whole: BSegment = {
    kind: 'cubic',
    p0: a.p0,
    c1: along(a.p0, { x: a.c1.x - a.p0.x, y: a.c1.y - a.p0.y }, 1 / t),
    c2: along(b.p1, { x: b.c2.x - b.p1.x, y: b.c2.y - b.p1.y }, 1 / (1 - t)),
    p1: b.p1,
  };
  const [left, right] = splitCubic(whole, t);
  const close = (p: BPoint, q: BPoint) => distance(p, q) <= tau / 4;
  return close(left.c2, a.c2) && close(left.p1, a.p1) && close(right.c1, b.c1) ? whole : null;
}

/** O3: cut curves and straight runs joined again; slivers thinner than the tolerance dropped. */
function tidied(contours: readonly Contour[], tau: number): BSegment[][] {
  const out: BSegment[][] = [];
  for (const contour of contours) {
    const length = contour.reduce((sum, s) => sum + distance(s.p0, s.p1), 0);
    if (Math.abs(signedArea(contour)) <= (tau / 4) * length) continue;
    const joined: BSegment[] = [];
    for (const s of contour) {
      const last = joined[joined.length - 1];
      const whole = last === undefined ? null : rejoined(last, s, tau);
      if (whole === null) joined.push(s);
      else joined[joined.length - 1] = whole;
    }
    while (joined.length > 2) {
      const whole = rejoined(joined[joined.length - 1]!, joined[0]!, tau);
      if (whole === null) break;
      joined.pop();
      joined[0] = whole;
    }
    out.push(joined);
  }
  return out;
}

/** The runs' results, combined where their boxes touch (O3). */
function combined(runs: readonly (readonly Contour[])[], tau: number): readonly Contour[] {
  const items = runs
    .map((contours) => ({ contours, box: boxOf(contours) }))
    .sort((a, b) => a.box.minX - b.box.minX);
  const owner = items.map((_, i) => i);
  const root = (i: number): number => {
    let at = i;
    while (owner[at] !== at) at = owner[at] = owner[owner[at]!]!;
    return at;
  };
  items.forEach((a, i) => {
    for (let j = i + 1; j < items.length && items[j]!.box.minX <= a.box.maxX; j += 1) {
      if (boxesOverlap(a.box, items[j]!.box, 0)) owner[root(j)] = root(i);
    }
  });
  const clusters = new Map<number, Contour[][]>();
  items.forEach((item, i) => {
    const list = clusters.get(root(i));
    if (list === undefined) clusters.set(root(i), [[...item.contours]]);
    else list.push([...item.contours]);
  });
  return [...clusters.values()].flatMap((list) => {
    const all = list.flat();
    if (list.length === 1 || sizeOf(all) > BOOLEAN_MAX_SEGMENTS) return all;
    return unionOnce(all, tau) ?? all;
  });
}

/** O2's tolerance for a stroke of width `w` on geometry with these points. */
export function outlineTolerance(points: readonly number[], w: number): number {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 1 < points.length; i += 2) {
    minX = Math.min(minX, points[i]!);
    maxX = Math.max(maxX, points[i]!);
    minY = Math.min(minY, points[i + 1]!);
    maxY = Math.max(maxY, points[i + 1]!);
  }
  return Math.min(0.02, Math.hypot(maxX - minX + w, maxY - minY + w) / 10_000, w / 100);
}

/** The region of `source` stroked with `style`, as contours for `nonzero` (O2, O3, O9). */
export function strokeOutline(
  source: Source,
  style: StrokeStyle,
  align: StrokeAlign = 'center',
): OutlineResult {
  if (align !== 'center') return alignedOutline(source, style, align);
  const r = style.width / 2;
  const tau = outlineTolerance(source.points, style.width);
  let runs = runsOf(source);
  if (style.dash !== null) {
    const dashed: StrokeRun[] = [];
    for (const run of runs) {
      const list = dashRun(run, style.dash, LINE_DASH_LIMIT - dashed.length);
      if (list === null) return failure('too-large');
      dashed.push(...list);
    }
    runs = dashed;
  }
  const drawn: StrokePart[] = [];
  let work = 0;
  for (const run of runs) {
    const found = new RunPieces(run, style, r, tau, OUTLINE_MAX_PIECES - work);
    if (found.pieces.length === 0) continue;
    work += found.size;
    if (work > OUTLINE_MAX_PIECES) return failure('too-large');
    drawn.push(found);
  }
  return unitedParts(drawn, tau);
}

/** O3: the parts, each united and then with those they touch. */
function unitedParts(parts: readonly StrokePart[], tau: number): OutlineResult {
  const results: (readonly Contour[])[] = [];
  let size = 0;
  for (const { pieces, simple } of parts) {
    const contours = simple ? pieces : united(pieces, tau);
    size += sizeOf(contours);
    if (size > OUTLINE_MAX_SEGMENTS) return failure('too-large');
    if (contours.length > 0) results.push(contours);
  }
  const contours = combined(results, tau);
  return contours.length === 0 ? failure('empty') : { ok: true, contours };
}

/**
 * V168-G4: the pieces of `source` stroked with `style` and with heads of `kinds` at the ends of its
 * open subpaths, by connected parts, or null past a limit. Every piece winds one way.
 */
function headedParts(source: Source, style: StrokeStyle, kinds: EndKinds): StrokePart[] | null {
  const { width: w, dash } = style;
  const tau = outlineTolerance(source.points, w);
  const parts: StrokePart[] = [];
  let work = 0;
  let dashes = 0;
  const stroked = (run: StrokeRun, of: StrokeStyle, bare?: Bare): StrokePart => {
    const found = new RunPieces(run, of, w / 2, tau, OUTLINE_MAX_PIECES - work, bare);
    work += found.size;
    return found;
  };
  const headed = (head: Head): readonly Contour[] => {
    const { kind } = head;
    if (isFilledKind(kind)) {
      const contour = headContour(head as Head & { kind: FilledKind });
      work += contour.length;
      return [contour];
    }
    const [a, b, c] = headVertices(head) as [BPoint, BPoint, BPoint];
    const run = { segments: [line(a, b), line(b, c)], closed: false, at: a };
    return stroked(run, { ...style, dash: null }).pieces;
  };
  for (const run of runsOf(source)) {
    if (work > OUTLINE_MAX_PIECES) return null;
    const { start, end } = runHeads(run, kinds, w);
    const reach = (head: Head | null) => (head !== null && isFilledKind(head.kind) ? 4 * w : 0);
    let shaft: StrokePart[];
    if (start === null && end === null) {
      const list = dash === null ? [run] : dashRun(run, dash, LINE_DASH_LIMIT - dashes);
      if (list === null) return null;
      dashes += dash === null ? 0 : list.length;
      shaft = list.map((piece) => stroked(piece, style));
    } else {
      const found = shaftParts(
        run,
        dash,
        { cut: headCut(start?.kind ?? 'none', w), reach: reach(start) },
        { cut: headCut(end?.kind ?? 'none', w), reach: reach(end) },
        LINE_DASH_LIMIT - dashes,
      );
      if (found === null) return null;
      dashes += found.count;
      shaft = found.parts.map(({ run: piece, bare }) => stroked(piece, style, bare));
    }
    const heads = [start, end].map((head) => (head === null ? [] : headed(head)));
    if (dash === null) {
      const pieces = [...heads[0]!, ...shaft.flatMap((part) => part.pieces), ...heads[1]!];
      parts.push({ pieces, simple: pieces.length === 1 });
    } else {
      parts.push(...shaft, ...heads.map((pieces) => ({ pieces, simple: pieces.length === 1 })));
    }
  }
  return work > OUTLINE_MAX_PIECES ? null : parts.filter(({ pieces }) => pieces.length > 0);
}

/** V168-K1: the pieces of a stroke with heads, whose `nonzero` region it is; null past a limit. */
export function headedPieces(
  source: Source,
  style: StrokeStyle,
  kinds: EndKinds,
): readonly Contour[] | null {
  return headedParts(source, style, kinds)?.flatMap(({ pieces }) => pieces) ?? null;
}

/** V168-E5: the region of a stroke with heads as united contours, for `nonzero`. */
export function headedOutline(source: Source, style: StrokeStyle, kinds: EndKinds): OutlineResult {
  const parts = headedParts(source, style, kinds);
  return parts === null
    ? failure('too-large')
    : unitedParts(parts, outlineTolerance(source.points, style.width));
}

/** O9 (V71-G1): the doubled stroke cut to the shape's fill, or with the fill cut out. */
function alignedOutline(
  source: Source,
  style: StrokeStyle,
  align: 'inside' | 'outside',
): OutlineResult {
  const doubled = strokeOutline(source, { ...style, width: 2 * style.width });
  if (!doubled.ok) return doubled;
  const fill = { contours: outlineContours(source, IDENTITY), fillRule: source.fillRule };
  const result = booleanOp(align === 'inside' ? 'intersect' : 'subtract', [
    { contours: doubled.contours, fillRule: 'nonzero' },
    fill,
  ]);
  if (!result.ok) return failure(result.code === 'empty' ? 'empty' : result.code);
  const contours = tidied(result.contours, outlineTolerance(source.points, style.width));
  return contours.length === 0 ? failure('empty') : { ok: true, contours };
}

/** The region of a filled outline of same-winding polygons (an arrow) without overlaps. */
export function fillOutline(source: Source, w: number): OutlineResult {
  const pieces = outlineContours(source, IDENTITY)
    .filter((contour) => signedArea(contour) !== 0)
    .map(oriented);
  if (pieces.length === 0) return failure('empty');
  return { ok: true, contours: united(pieces, outlineTolerance(source.points, w)) };
}
