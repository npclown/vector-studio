import type {
  BFillRule,
  BooleanOp,
  BPoint,
  BSegment,
  BShape,
} from '../../packages/editor-core/src/boolean/index.js';

// The region oracle of the boolean engine (E41-A02) and of a boolean node's result (V129-A01):
// scanline windings with their own cubic root finding, and distances to a segment. It takes only
// types from the engine.

type Crossing = { x: number; sign: number };

export function rowCrossings(segs: readonly BSegment[], y: number): Crossing[] {
  const out: Crossing[] = [];
  for (const s of segs) {
    if (s.kind === 'line') {
      const a = s.p0.y - y;
      const b = s.p1.y - y;
      let sign = 0;
      if (a <= 0 && b > 0) sign = 1;
      else if (b <= 0 && a > 0) sign = -1;
      if (sign === 0) continue;
      const t = a / (a - b);
      out.push({ x: s.p0.x + (s.p1.x - s.p0.x) * t, sign });
      continue;
    }
    const ys = [s.p0.y, s.c1.y, s.c2.y, s.p1.y].map((v) => v - y);
    if (Math.min(...ys) > 0 || Math.max(...ys) <= 0) continue;
    const [p0, p1, p2, p3] = ys as [number, number, number, number];
    const a = -p0 + 3 * p1 - 3 * p2 + p3;
    const b = 3 * p0 - 6 * p1 + 3 * p2;
    const c = -3 * p0 + 3 * p1;
    const yAt = (t: number) => ((a * t + b) * t + c) * t + p0;
    const breaks = [0, ...quadRoots(3 * a, 2 * b, c), 1];
    for (let i = 0; i + 1 < breaks.length; i++) {
      const t0 = breaks[i] as number;
      const t1 = breaks[i + 1] as number;
      const y0 = i === 0 ? p0 : yAt(t0);
      const y1 = i + 2 === breaks.length ? p3 : yAt(t1);
      let sign = 0;
      if (y0 <= 0 && y1 > 0) sign = 1;
      else if (y1 <= 0 && y0 > 0) sign = -1;
      if (sign === 0) continue;
      let lo = t0;
      let hi = t1;
      for (let k = 0; k < 52; k++) {
        const mid = 0.5 * (lo + hi);
        if (yAt(mid) > 0 === sign > 0) hi = mid;
        else lo = mid;
      }
      const t = 0.5 * (lo + hi);
      const u = 1 - t;
      const x =
        u * u * u * s.p0.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.p1.x;
      out.push({ x, sign });
    }
  }
  return out.sort((p, q) => q.x - p.x);
}

function quadRoots(a: number, b: number, c: number): number[] {
  const scale = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
  if (scale === 0) return [];
  if (Math.abs(a) <= 1e-12 * scale) {
    const t = -c / b;
    return t > 0 && t < 1 ? [t] : [];
  }
  const d = b * b - 4 * a * c;
  if (d < 0) return [];
  const sq = Math.sqrt(d);
  const q = -0.5 * (b + (b >= 0 ? sq : -sq));
  return [q / a, q !== 0 ? c / q : q / a].filter((t) => t > 0 && t < 1).sort((x, y) => x - y);
}

/** Windings along a row at the given xs (crossings sorted by descending x). */
export function rowWindings(crossings: readonly Crossing[], xs: readonly number[]): number[] {
  return xs.map((x) => {
    let w = 0;
    for (const c of crossings) {
      if (c.x <= x) break;
      w += c.sign;
    }
    return w;
  });
}

export function inside(w: number, rule: BFillRule): boolean {
  return rule === 'evenodd' ? (w & 1) !== 0 : w !== 0;
}

export function expected(op: BooleanOp, m: readonly boolean[]): boolean {
  switch (op) {
    case 'union':
      return m.some(Boolean);
    case 'intersect':
      return m.every(Boolean);
    case 'subtract':
      return (m[0] ?? false) && !m.slice(1).some(Boolean);
    case 'exclude':
      return m.filter(Boolean).length % 2 === 1;
  }
}

export function pointOn(s: BSegment, t: number): BPoint {
  if (s.kind === 'line')
    return { x: s.p0.x + (s.p1.x - s.p0.x) * t, y: s.p0.y + (s.p1.y - s.p0.y) * t };
  const u = 1 - t;
  return {
    x: u * u * u * s.p0.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.p1.x,
    y: u * u * u * s.p0.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t * t * t * s.p1.y,
  };
}

/** Distance from p to s by dense sampling and local refinement (oracle side; independent code). */
export function distanceTo(s: BSegment, p: BPoint): number {
  if (s.kind === 'line') {
    const dx = s.p1.x - s.p0.x;
    const dy = s.p1.y - s.p0.y;
    const l2 = dx * dx + dy * dy;
    const t =
      l2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - s.p0.x) * dx + (p.y - s.p0.y) * dy) / l2));
    const q = pointOn(s, t);
    return Math.sqrt((q.x - p.x) ** 2 + (q.y - p.y) ** 2);
  }
  const n = 2048;
  const d2 = (t: number) => {
    const q = pointOn(s, t);
    return (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
  };
  const samples: number[] = [];
  for (let i = 0; i <= n; i++) samples.push(d2(i / n));
  let best = Math.min(samples[0] as number, samples[n] as number);
  // Refine around every local minimum of the samples (golden-section style ternary search).
  for (let i = 0; i <= n; i++) {
    const here = samples[i] as number;
    if (
      (i > 0 && (samples[i - 1] as number) < here) ||
      (i < n && (samples[i + 1] as number) < here)
    )
      continue;
    let lo = Math.max(0, (i - 1) / n);
    let hi = Math.min(1, (i + 1) / n);
    for (let k = 0; k < 80; k++) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      if (d2(m1) < d2(m2)) hi = m2;
      else lo = m1;
    }
    best = Math.min(best, d2((lo + hi) / 2));
  }
  return Math.sqrt(best);
}

/** An input's segments with every open contour closed by a line (section 2.4 step 1). */
export function closedSegments(shape: BShape): BSegment[] {
  return shape.contours.flatMap((c) => {
    const first = c[0];
    const last = c[c.length - 1];
    if (first === undefined || last === undefined) return [];
    return last.p1.x === first.p0.x && last.p1.y === first.p0.y
      ? [...c]
      : [...c, { kind: 'line', p0: last.p1, p1: first.p0 }];
  });
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
