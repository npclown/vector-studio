import type { StrokeStyle } from '../../packages/editor-core/src/stroke-outline.js';

// V-75 A01: an independent test of whether a point lies in a stroke's region, straight from the
// B2 stroke contract (ST-S1 to S10): the feet of the perpendiculars on each segment, then the
// joins, caps and cusp disks. It shares no code with `stroke-outline.ts`.

export type P = Readonly<{ x: number; y: number }>;
type Seg = readonly P[];
type Sub = Readonly<{ segs: readonly Seg[]; closed: boolean; at: P }>;

const sub = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: P, b: P) => a.x * b.x + a.y * b.y;
const cross = (a: P, b: P) => a.x * b.y - a.y * b.x;
const len = (a: P) => Math.hypot(a.x, a.y);
const eq = (a: P, b: P) => a.x === b.x && a.y === b.y;

export function subpaths(verbs: readonly string[], points: readonly number[]): Sub[] {
  const out: Sub[] = [];
  let i = 0;
  const pt = (): P => ({ x: points[i++]!, y: points[i++]! });
  let segs: Seg[] = [];
  let start: P = { x: 0, y: 0 };
  let at = start;
  let drew = false;
  const end = (closed: boolean) => {
    if (closed && !eq(at, start)) segs.push([at, start]);
    if (segs.length > 0 || (drew && !closed)) out.push({ segs, closed, at: start });
    segs = [];
    drew = false;
  };
  for (const verb of verbs) {
    if (verb === 'move') {
      end(false);
      start = at = pt();
    } else if (verb === 'close') {
      end(true);
      at = start;
    } else {
      const seg = verb === 'line' ? [at, pt()] : [at, pt(), pt(), pt()];
      drew = true;
      if (seg.some((p) => !eq(p, at))) segs.push(seg);
      at = seg[seg.length - 1]!;
    }
  }
  end(false);
  return out;
}

export function evaluate(s: Seg, t: number): P {
  let row = [...s];
  while (row.length > 1) {
    row = row
      .slice(1)
      .map((p, i) => ({ x: row[i]!.x * (1 - t) + p.x * t, y: row[i]!.y * (1 - t) + p.y * t }));
  }
  return row[0]!;
}
const hodograph = (s: Seg): Seg => s.slice(1).map((p, i) => sub(p, s[i]!));
const tangent = (s: Seg, end: 0 | 1): P => {
  const list = end === 0 ? s : [...s].reverse();
  const other = list.find((p) => !eq(p, list[0]!))!;
  const d = end === 0 ? sub(other, list[0]!) : sub(list[0]!, other);
  return { x: d.x / len(d), y: d.y / len(d) };
};

function inPolygon(q: P, points: readonly P[]): boolean {
  const signs = points.map((p, i) => cross(sub(points[(i + 1) % points.length]!, p), sub(q, p)));
  return signs.every((v) => v >= 0) || signs.every((v) => v <= 0);
}

/** Each segment's points and derivatives on the scan grid, as x, y, dx, dy. */
const grids = new WeakMap<Seg, Float64Array>();
function gridOf(s: Seg, h: Seg, n: number): Float64Array {
  let grid = grids.get(s);
  if (grid === undefined) {
    grid = new Float64Array(4 * (n + 1));
    for (let i = 0; i <= n; i += 1) {
      const p = evaluate(s, i / n);
      let d = evaluate(h, i / n);
      // A handle on its end point leaves no derivative there, only a direction.
      if (d.x === 0 && d.y === 0 && (i === 0 || i === n)) d = tangent(s, i === 0 ? 0 : 1);
      // Where the curve stands still inside, the direction just after; a cusp's disk is separate.
      else if (d.x === 0 && d.y === 0) d = evaluate(h, (i + 1e-3) / n);
      grid.set([p.x, p.y, d.x, d.y], 4 * i);
    }
    grids.set(s, grid);
  }
  return grid;
}

function onSweep(q: P, s: Seg, r: number): boolean {
  const h = hodograph(s);
  const g = (t: number) => dot(sub(q, evaluate(s, t)), evaluate(h, t));
  const n = s.length === 2 ? 1 : 256;
  const grid = gridOf(s, h, n);
  const at = (i: number) =>
    (q.x - grid[4 * i]!) * grid[4 * i + 2]! + (q.y - grid[4 * i + 1]!) * grid[4 * i + 3]!;
  // No foot of a stretch is further from its end than its longest possible length.
  const far = r + (h.length * Math.max(...h.map(len))) / n + 1e-9;
  let previous = at(0);
  for (let i = 1; i <= n; i += 1) {
    const next = at(i);
    if (previous * next <= 0 && Math.hypot(q.x - grid[4 * i]!, q.y - grid[4 * i + 1]!) <= far) {
      let lo = (i - 1) / n;
      let hi = i / n;
      for (let k = 0; k < 50; k += 1) {
        const mid = (lo + hi) / 2;
        if (g(mid) * previous > 0) lo = mid;
        else hi = mid;
      }
      if (len(sub(q, evaluate(s, (lo + hi) / 2))) <= r) return true;
    }
    previous = next;
  }
  return false;
}

/** `cusps`: points where a cubic reverses, given by the test that builds the shape. */
export function inStroke(
  q: P,
  shape: readonly Sub[],
  style: StrokeStyle,
  cusps: readonly P[] = [],
): boolean {
  const r = style.width / 2;
  const disk = (c: P) => len(sub(q, c)) <= r;
  if (cusps.some(disk)) return true;
  return shape.some(({ segs, closed, at }) => {
    if (segs.length === 0) {
      if (style.cap === 'round') return disk(at);
      return style.cap === 'square' && Math.max(Math.abs(q.x - at.x), Math.abs(q.y - at.y)) <= r;
    }
    if (segs.some((s) => onSweep(q, s, r))) return true;
    const count = closed ? segs.length : segs.length - 1;
    for (let i = 0; i < count; i += 1) {
      const u = tangent(segs[i]!, 1);
      const next = segs[(i + 1) % segs.length]!;
      const v = tangent(next, 0);
      const p = next[0]!;
      const c = cross(u, v);
      if (Math.abs(c) < 1e-9 && dot(u, v) > 0) continue;
      if (style.join === 'round') {
        if (disk(p)) return true;
        continue;
      }
      if (Math.abs(c) < 1e-9) continue;
      const k = c > 0 ? -r : r;
      const a = { x: p.x - u.y * k, y: p.y + u.x * k };
      const b = { x: p.x - v.y * k, y: p.y + v.x * k };
      const half = Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) / 2;
      if (style.join === 'miter' && 1 / Math.cos(half) <= style.miterLimit) {
        const reach = r * Math.tan(half);
        if (inPolygon(q, [p, a, { x: a.x + u.x * reach, y: a.y + u.y * reach }, b])) return true;
      } else if (inPolygon(q, [p, a, b])) return true;
    }
    if (closed || style.cap === 'butt') return false;
    const last = segs[segs.length - 1]!;
    const ends: [P, P][] = [
      [segs[0]![0]!, tangent(segs[0]!, 0)],
      [last[last.length - 1]!, tangent(last, 1)],
    ];
    return ends.some(([p, d], i) => {
      if (style.cap === 'round') return disk(p);
      const w = sub(q, p);
      const out = dot(w, d) * (i === 0 ? -1 : 1);
      return out >= 0 && out <= r && Math.abs(cross(w, d)) <= r;
    });
  });
}
