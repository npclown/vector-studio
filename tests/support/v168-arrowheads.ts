import type { Arrow, Dash } from '@vector-studio/model';
import type { StrokeStyle } from '../../packages/editor-core/src/stroke-outline.js';
import { evaluate, inStroke, subpaths, type P } from './v75-stroke-oracle.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), V168-A02, A04 and A07: whether a
// point lies in a stroke with heads, written from the words of section 4. It shares no code with
// editor-core; arc lengths come from fine chords.

export const KINDS: readonly Arrow[] = [
  ...(['none', 'line', 'triangle', 'reversedTriangle', 'circle', 'diamond'] as const),
];
export const FILLED: readonly Arrow[] = KINDS.slice(2);
/** The cuts of V168-G2, in stroke widths. */
const CUT: Readonly<Record<Arrow, number>> = {
  ...{ none: 0, line: 0, triangle: 3.5, reversedTriangle: 0.5, circle: 2, diamond: 2 },
};
export type Kinds = Readonly<{ start: Arrow; end: Arrow }>;
export type Outline = Readonly<{ verbs: readonly string[]; points: readonly number[] }>;
export type Region = (point: P) => boolean;

const filled = (kind: Arrow) => kind !== 'none' && kind !== 'line';
const CHORDS = 2048;

/** The de Casteljau halves of `s` at `t`. */
function split(s: readonly P[], t: number): [P[], P[]] {
  const [before, after]: [P[], P[]] = [[], []];
  let row = [...s];
  while (row.length > 0) {
    before.push(row[0]!);
    after.unshift(row[row.length - 1]!);
    row = row
      .slice(1)
      .map((p, i) => ({ x: row[i]!.x * (1 - t) + p.x * t, y: row[i]!.y * (1 - t) + p.y * t }));
  }
  return [before, after];
}

/** The segments of one subpath by arc length. */
class Track {
  readonly length: number;
  private readonly parts: readonly { seg: readonly P[]; from: number; sums: number[] }[];

  constructor(segs: readonly (readonly P[])[]) {
    let from = 0;
    this.parts = segs.map((seg) => {
      const sums = [0];
      let last = seg[0]!;
      const count = seg.length === 2 ? 1 : CHORDS;
      for (let i = 1; i <= count; i += 1) {
        const p = evaluate(seg, i / count);
        sums.push(sums[i - 1]! + Math.hypot(p.x - last.x, p.y - last.y));
        last = p;
      }
      const part = { seg, from, sums };
      from += sums[count]!;
      return part;
    });
    this.length = from;
  }

  private parameter(sums: readonly number[], s: number): number {
    if (s <= 0) return 0;
    const count = sums.length - 1;
    if (s >= sums[count]!) return 1;
    let [lo, hi] = [0, count];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (sums[mid]! <= s) lo = mid;
      else hi = mid;
    }
    return (lo + (s - sums[lo]!) / (sums[hi]! - sums[lo]!)) / count;
  }

  at(s: number): P {
    const part = this.parts.filter(({ from }) => from <= s).pop() ?? this.parts[0]!;
    return evaluate(part.seg, this.parameter(part.sums, s - part.from));
  }

  /** The segments between two arc lengths. */
  between(s0: number, s1: number): (readonly P[])[] {
    return this.parts.flatMap(({ seg, from, sums }) => {
      const [t0, t1] = [this.parameter(sums, s0 - from), this.parameter(sums, s1 - from)];
      if (t1 - t0 < 1e-12) return [];
      const tail = t0 === 0 ? seg : split(seg, t0)[1];
      return [t1 === 1 ? tail : split(tail, (t1 - t0) / (1 - t0))[0]];
    });
  }
}

/** The on stretches of `dash` along a length, each at most the pattern's own dashes. */
export function onStretches(length: number, { pattern, phase }: Dash): [number, number][] {
  const list = pattern.length % 2 === 0 ? pattern : [...pattern, ...pattern];
  const period = list.reduce((sum, value) => sum + value, 0);
  const out: [number, number][] = [];
  let at = -(((phase % period) + period) % period) - period;
  while (at <= length) {
    list.forEach((value, i) => {
      if (i % 2 === 0 && at + value >= 0 && at <= length) {
        out.push([Math.max(0, at), Math.min(length, at + value)]);
      }
      at += value;
    });
  }
  return out;
}

export type HeadShape = Readonly<{ kind: Arrow; tip: P; out: P }>;

/** V168-G1: the head at one end of a subpath. */
function headOf(track: Track, kind: Arrow, start: boolean, w: number): HeadShape {
  const reach = Math.min(4 * w, track.length);
  const tip = track.at(start ? 0 : track.length);
  const from = track.at(start ? reach : track.length - reach);
  const l = Math.hypot(tip.x - from.x, tip.y - from.y);
  return { kind, tip, out: { x: (tip.x - from.x) / l, y: (tip.y - from.y) / l } };
}

/** The table of V168-G2, in the frame of the head: `x` along its axis from the tip. */
export function inHead({ kind, tip, out }: HeadShape, stroke: StrokeStyle): Region {
  const w = stroke.width;
  const place = (along: number, across: number): P => ({
    x: tip.x + out.x * along * w - out.y * across * w,
    y: tip.y + out.y * along * w + out.x * across * w,
  });
  if (kind === 'line') {
    const [a, b] = [place(-4, 2), place(-4, -2)];
    const shape = subpaths(['move', 'line', 'line'], [a.x, a.y, tip.x, tip.y, b.x, b.y]);
    return (q) => inStroke(q, shape, { ...stroke, dash: null });
  }
  return (q) => {
    const x = ((q.x - tip.x) * out.x + (q.y - tip.y) * out.y) / w;
    const y = Math.abs((q.y - tip.y) * out.x - (q.x - tip.x) * out.y) / w;
    if (x > 0 || x < -4) return false;
    if (kind === 'triangle') return y <= -x / 2;
    if (kind === 'reversedTriangle') return y <= (x + 4) / 2;
    if (kind === 'circle') return Math.hypot(x + 2, y) <= 2;
    return kind === 'diamond' && Math.abs(x + 2) + y <= 2;
  };
}

/** The stroke's cap at `p` facing `d`. */
const inCap = (q: P, p: P, d: P, { cap, width }: StrokeStyle): boolean => {
  const [x, y] = [q.x - p.x, q.y - p.y];
  if (cap === 'round') return Math.hypot(x, y) <= width / 2;
  if (cap === 'butt') return false;
  const along = x * d.x + y * d.y;
  return along >= 0 && along <= width / 2 && Math.abs(x * d.y - y * d.x) <= width / 2;
};

/** `region`, asked only near `points`, which hold it but for `reach`. */
function near(points: readonly P[], reach: number, region: Region): Region {
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  const [x0, x1] = [Math.min(...xs) - reach, Math.max(...xs) + reach];
  const [y0, y1] = [Math.min(...ys) - reach, Math.max(...ys) + reach];
  return (q) => q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1 && region(q);
}

/** V168-G1 to G4: the region of a stroke with heads, and the heads themselves. */
export function headedRegion(outline: Outline, stroke: StrokeStyle, kinds: Kinds) {
  const { width: w, dash } = stroke;
  const reach = w * Math.max(1, stroke.miterLimit);
  const regions: Region[] = [];
  const heads: HeadShape[] = [];
  /** The stroke between two arc lengths, with a cap at the ends that `capped` names. */
  const stretch = (track: Track, s0: number, s1: number, capped: readonly [boolean, boolean]) => {
    const segs = track.between(s0, s1);
    const at = track.at(s0);
    if (segs.length === 0) {
      const dot = [{ segs, closed: false, at }];
      regions.push(near([at], w, (q) => inStroke(q, dot, stroke)));
      return;
    }
    const body = [{ segs, closed: false, at }];
    const step = Math.min(1e-3, (s1 - s0) / 4);
    const ends = [
      [at, track.at(s0 + step)],
      [track.at(s1), track.at(s1 - step)],
    ].flatMap(([p, inner], i) => {
      if (!capped[i]) return [];
      const l = Math.hypot(p!.x - inner!.x, p!.y - inner!.y);
      return [{ p: p!, d: { x: (p!.x - inner!.x) / l, y: (p!.y - inner!.y) / l } }];
    });
    const butt = { ...stroke, cap: 'butt' as const };
    regions.push(
      near(
        segs.flat(),
        reach,
        (q) => inStroke(q, body, butt) || ends.some(({ p, d }) => inCap(q, p, d, stroke)),
      ),
    );
  };
  for (const sub of subpaths(outline.verbs, outline.points)) {
    if (sub.segs.length === 0) {
      regions.push((q) => inStroke(q, [sub], stroke));
      continue;
    }
    const track = new Track(sub.segs);
    const { length } = track;
    if (sub.closed) {
      if (dash === null)
        regions.push(near(sub.segs.flat(), reach, (q) => inStroke(q, [sub], stroke)));
      // V168's cases have no dash that runs on over the start of a closed subpath with a corner.
      else for (const [s0, s1] of onStretches(length, dash)) stretch(track, s0, s1, [true, true]);
      continue;
    }
    const at = (kind: Arrow, start: boolean) => {
      if (kind === 'none') return;
      const head = headOf(track, kind, start, w);
      heads.push(head);
      regions.push(near([head.tip], reach + 5 * w, inHead(head, stroke)));
    };
    at(kinds.start, true);
    at(kinds.end, false);
    const from = CUT[kinds.start] * w;
    const to = length - CUT[kinds.end] * w;
    if (from >= to) continue;
    const dashes: [number, number][] = dash === null ? [[0, length]] : onStretches(length, dash);
    for (const [s0, s1] of dashes) {
      if (dash !== null && filled(kinds.end) && s0 > length - 4 * w) continue;
      if (dash !== null && filled(kinds.start) && s1 < 4 * w) continue;
      stretch(track, Math.max(s0, from), Math.min(s1, to), [
        !(from > 0 && s0 <= from),
        !(to < length && s1 >= to),
      ]);
    }
  }
  return { heads, inside: (q: P) => regions.some((region) => region(q)) };
}

/** V168-G5: the region of a line from `p0` to `p1` in fill mode, in the frame of the line. */
export function lineRegion(p0: P, p1: P, stroke: StrokeStyle, kinds: Kinds): Region {
  const { width: w, cap, dash } = stroke;
  const length = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const d = { x: (p1.x - p0.x) / length, y: (p1.y - p0.y) / length };
  const cutOf = (kind: Arrow) => (kind === 'triangle' ? 4 : CUT[kind]) * w;
  const [from, to] = [cutOf(kinds.start), length - cutOf(kinds.end)];
  const regions: Region[] = [];
  for (const [tip, out, kind] of [
    [p0, { x: -d.x, y: -d.y }, kinds.start],
    [p1, d, kinds.end],
  ] as const) {
    if (kind === 'none') continue;
    if (kind !== 'line') {
      regions.push(inHead({ kind, tip, out }, stroke));
      continue;
    }
    // Two bars from the tip to the corners of the base.
    for (const side of [1, -1]) {
      const l = Math.sqrt(20);
      const bar = {
        x: (-4 * out.x - 2 * side * out.y) / l,
        y: (-4 * out.y + 2 * side * out.x) / l,
      };
      regions.push((q) => {
        const [x, y] = [q.x - tip.x, q.y - tip.y];
        const along = x * bar.x + y * bar.y;
        return along >= 0 && along <= l * w && Math.abs(x * bar.y - y * bar.x) <= w / 2;
      });
    }
  }
  const stretches: [number, number][] = dash === null ? [[0, length]] : onStretches(length, dash);
  if (from < to) {
    for (const [a, b] of stretches) {
      if (b < from || a > to) continue;
      const [s0, s1] = [Math.max(a, from), Math.min(b, to)];
      const capped = [!(from > 0 && a <= from), !(to < length && b >= to)] as const;
      regions.push((q) => {
        const s = (q.x - p0.x) * d.x + (q.y - p0.y) * d.y;
        const t = Math.abs((q.y - p0.y) * d.x - (q.x - p0.x) * d.y);
        if (s >= s0 && s <= s1) return s1 > s0 && t <= w / 2;
        const past = s < s0 ? s0 - s : s - s1;
        if (!capped[s < s0 ? 0 : 1] || cap === 'butt') return false;
        return cap === 'round' ? Math.hypot(past, t) <= w / 2 : past <= w / 2 && t <= w / 2;
      });
    }
  }
  return (q) => regions.some((region) => region(q));
}

/** Seeded open curves of `count` cubics in a box of `width` by `height`. */
export function curve(next: () => number, count: number, width: number, height: number): Outline {
  const point = () => [next() * width, next() * height];
  return {
    verbs: ['move', ...Array.from({ length: count }, () => 'cubic')],
    points: [...point(), ...Array.from({ length: 3 * count }, point).flat()],
  };
}

/** Whether `region` changes within `band` of `q`. */
export function besideEdge(q: P, region: Region, band: number): boolean {
  const here = region(q);
  for (let k = 0; k < 16; k += 1) {
    const a = (k * Math.PI) / 8;
    for (const f of [0.5, 1]) {
      const near = { x: q.x + Math.cos(a) * band * f, y: q.y + Math.sin(a) * band * f };
      if (region(near) !== here) return true;
    }
  }
  return false;
}

/** The seeded points of the box about `points`, grown by `reach`, where the two regions differ. */
export function differences(
  next: () => number,
  count: number,
  points: readonly number[],
  reach: number,
  drawn: Region,
  expected: Region,
): P[] {
  const xs = points.filter((_, i) => i % 2 === 0);
  const ys = points.filter((_, i) => i % 2 === 1);
  const [x0, y0] = [Math.min(...xs) - reach, Math.min(...ys) - reach];
  const [x1, y1] = [Math.max(...xs) + reach, Math.max(...ys) + reach];
  const out: P[] = [];
  for (let i = 0; i < count; i += 1) {
    const q = { x: x0 + next() * (x1 - x0), y: y0 + next() * (y1 - y0) };
    if (drawn(q) !== expected(q) && !besideEdge(q, expected, 0.05)) out.push(q);
  }
  return out;
}
