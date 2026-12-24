import type { Dash } from '@vector-studio/model';
import { derivativeAt, distance, subSegment, type BPoint, type BSegment } from './boolean/index.js';
import { LINE_DASH_LIMIT, lineDashes, type LineDash } from './line-dash.js';

// V-75 contract, V75-O2: the dashes of a whole subpath, by E24-K1 to K5 (docs/plans/
// d9-e24-dash-contract.md, section 3), which editor-core cannot take from renderer-core. The
// intervals are `lineDashes`'s; this module measures the segments and cuts them.

/**
 * One connected stretch to stroke: its drawing segments (zero-length ones removed), or, with
 * none, the single point `at` that a round or square cap marks (ST-S10).
 */
export type StrokeRun = Readonly<{ segments: readonly BSegment[]; closed: boolean; at: BPoint }>;

// 8-point Gauss-Legendre nodes and weights on [-1, 1] (the positive half; both are symmetric).
const GAUSS = [
  [0.1834346424956498, 0.362683783378362],
  [0.525532409916329, 0.3137066458778873],
  [0.7966664774136267, 0.2223810344533745],
  [0.9602898564975363, 0.1012285362903763],
] as const;

function speed(s: BSegment, t: number): number {
  const d = derivativeAt(s, t);
  return Math.sqrt(d.x * d.x + d.y * d.y);
}

function gauss(s: BSegment, a: number, b: number): number {
  const half = (b - a) / 2;
  const mid = (a + b) / 2;
  let sum = 0;
  for (const [x, w] of GAUSS) sum += w * (speed(s, mid - half * x) + speed(s, mid + half * x));
  return sum * half;
}

type Cell = Readonly<{ a: number; b: number; length: number }>;

/** The arc length of `s` over `[a, b]` as cells whose halves agree within 2^-30. */
function measure(s: BSegment, a: number, b: number, whole: number, depth: number, out: Cell[]) {
  const mid = (a + b) / 2;
  const left = gauss(s, a, mid);
  const right = gauss(s, mid, b);
  if (depth >= 24 || Math.abs(whole - (left + right)) <= 2 ** -30 * whole) {
    out.push({ a, b, length: whole });
    return;
  }
  measure(s, a, mid, left, depth + 1, out);
  measure(s, mid, b, right, depth + 1, out);
}

function cellsOf(s: BSegment): Cell[] {
  if (s.kind === 'line') return [{ a: 0, b: 1, length: distance(s.p0, s.p1) }];
  const out: Cell[] = [];
  measure(s, 0, 1, gauss(s, 0, 1), 0, out);
  return out;
}

/** The parameter of `s` at arc length `target` from its start. */
function parameterAt(s: BSegment, cells: readonly Cell[], target: number): number {
  let before = 0;
  for (const cell of cells) {
    if (before + cell.length < target) {
      before += cell.length;
      continue;
    }
    const rest = target - before;
    let lo = cell.a;
    let hi = cell.b;
    let t = cell.length > 0 ? lo + (hi - lo) * (rest / cell.length) : lo;
    if (s.kind === 'line') return Math.min(1, Math.max(0, t));
    for (let i = 0; i < 64; i += 1) {
      const error = gauss(s, cell.a, t) - rest;
      if (error > 0) hi = t;
      else lo = t;
      const slope = speed(s, t);
      let next = slope > 0 ? t - error / slope : (lo + hi) / 2;
      if (!(next > lo && next < hi)) next = (lo + hi) / 2;
      const moved = Math.abs(next - t);
      t = next;
      if (moved < 2 ** -52) break;
    }
    return t;
  }
  return 1;
}

/** The dashes of `run`, or null when there are more than `limit`. */
export function dashRun(run: StrokeRun, dash: Dash, limit = LINE_DASH_LIMIT): StrokeRun[] | null {
  const cells = run.segments.map(cellsOf);
  const lengths = cells.map((list) => list.reduce((sum, cell) => sum + cell.length, 0));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total === 0) {
    // E24-K5: a point stays when the pattern is on at its start.
    const on = lineDashes(Number.MIN_VALUE, dash)?.some(({ s0 }) => s0 === 0) ?? false;
    return on ? [run] : [];
  }
  const dashes = lineDashes(total, dash, limit + 1);
  if (dashes === null) return null;
  const first = dashes[0];
  const last = dashes[dashes.length - 1];
  if (first === undefined || last === undefined) return [];
  if (dashes.length === 1 && first.s0 === 0 && first.s1 === total) return [run];
  const cut = ({ s0, s1 }: LineDash): StrokeRun => {
    const out: BSegment[] = [];
    let at: BPoint | null = null;
    let start = 0;
    run.segments.forEach((s, i) => {
      const end = i === run.segments.length - 1 ? total : start + lengths[i]!;
      if (s0 <= end && s1 >= start) {
        const t0 = s0 <= start ? 0 : s0 >= end ? 1 : parameterAt(s, cells[i]!, s0 - start);
        const t1 = s1 >= end ? 1 : s1 <= start ? 0 : parameterAt(s, cells[i]!, s1 - start);
        if (t1 > t0) out.push(t0 === 0 && t1 === 1 ? s : subSegment(s, t0, t1));
        else at ??= subSegment(s, 0, t0).p1;
      }
      start = end;
    });
    return { segments: out, closed: false, at: out[0]?.p0 ?? at ?? run.at };
  };
  // E24-K4: a dash that ends at a closed subpath's seam goes on into the one that starts there.
  const seam = run.closed && dashes.length >= 2 && first.s0 === 0 && last.s1 === total;
  if (dashes.length - (seam ? 1 : 0) > limit) return null;
  if (!seam) return dashes.map(cut);
  const joined = [...cut(last).segments, ...cut(first).segments];
  return [
    ...dashes.slice(1, -1).map(cut),
    { segments: joined, closed: false, at: joined[0]?.p0 ?? run.at },
  ];
}
