import { describe, expect, it } from 'vitest';
import type { Dash } from '@vector-studio/model';
import {
  outlineTolerance,
  strokeOutline,
  windingAt,
  type Contour,
  type StrokeStyle,
} from '../../packages/editor-core/src/stroke-outline.js';
import { expandDash } from '../../packages/renderer-core/src/stroke-dash.js';
import { inStroke, subpaths, type P } from '../support/v75-stroke-oracle.js';

// V-75 (docs/plans/viz-v75-outline-simplify-contract.md), V75-A01 to A03 and A05: the region of an
// outlined stroke against an independent test of the B2 stroke rules.

type Shape = Readonly<{ verbs: string[]; points: number[] }>;
const style = (over: Partial<StrokeStyle> = {}): StrokeStyle => ({
  width: 10,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
  ...over,
});

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function outline(shape: Shape, s: StrokeStyle): readonly Contour[] {
  const result = strokeOutline({ ...shape, fillRule: 'nonzero' }, s);
  if (!result.ok) throw new Error(result.code);
  return result.contours;
}

/** Points that disagree with the oracle further than O2's bound from the boundary. */
function wrong(shape: Shape, s: StrokeStyle, count: number, seed: number, cusps: P[] = []): P[] {
  const contours = outline(shape, s);
  const xs = shape.points.filter((_, i) => i % 2 === 0);
  const ys = shape.points.filter((_, i) => i % 2 === 1);
  const pad = s.width * 1.2;
  const [x0, y0] = [Math.min(...xs) - pad, Math.min(...ys) - pad];
  const [x1, y1] = [Math.max(...xs) + pad, Math.max(...ys) + pad];
  const tau = outlineTolerance(shape.points, s.width);
  const bound = 2 * tau + 1e-6 * Math.hypot(x1 - x0, y1 - y0);
  const dashed = s.dash === null ? null : expandDash(shape.verbs as never, shape.points, s.dash);
  if (dashed?.status === 'dash-limit') throw new Error('dash-limit');
  const drawn = dashed === null ? shape : dashed.path;
  const oracle = subpaths(drawn.verbs, drawn.points);
  const next = random(seed);
  const candidates: P[] = [];
  for (let i = 0; i < count; i += 1) {
    candidates.push({ x: x0 + next() * (x1 - x0), y: y0 + next() * (y1 - y0) });
  }
  // Beside every edge of the result, so caps, holes and dashes are all probed.
  const edges = contours.flat();
  for (const e of edges.slice(0, count)) {
    const d = { x: e.p1.x - e.p0.x, y: e.p1.y - e.p0.y };
    const l = Math.hypot(d.x, d.y) || 1;
    for (const k of [2 * bound, -2 * bound, s.width / 5, -s.width / 5]) {
      const f = next();
      candidates.push({
        x: e.p0.x + d.x * f - (d.y / l) * k,
        y: e.p0.y + d.y * f + (d.x / l) * k,
      });
    }
  }
  return candidates.filter((q) => {
    const inside = windingAt(contours, q) !== 0;
    if (inside === inStroke(q, oracle, s, cusps)) return false;
    for (let k = 0; k < 16; k += 1) {
      const a = (k * Math.PI) / 8;
      for (const f of [0.5, 1]) {
        const near = { x: q.x + Math.cos(a) * bound * f, y: q.y + Math.sin(a) * bound * f };
        if (inStroke(near, oracle, s, cusps) === inside) return false;
      }
    }
    return true;
  });
}

const line = (...points: number[]): Shape => ({
  verbs: ['move', ...points.slice(2).flatMap((_, i) => (i % 2 === 0 ? ['line'] : []))],
  points,
});
const closed = (shape: Shape): Shape => ({ ...shape, verbs: [...shape.verbs, 'close'] });
const cubic = (...points: number[]): Shape => ({
  verbs: ['move', ...points.slice(2).flatMap((_, i) => (i % 6 === 0 ? ['cubic'] : []))],
  points,
});
const K = 0.5522847498307936;
const circle = (r: number): Shape => {
  const k = K * r;
  // prettier-ignore
  return closed(cubic(2 * r, r, 2 * r, r + k, r + k, 2 * r, r, 2 * r, r - k, 2 * r, 0, r + k, 0, r,
    0, r - k, r - k, 0, r, 0, r + k, 0, 2 * r, r - k, 2 * r, r));
};

const SHAPES: Record<string, Shape> = {
  line: line(0, 0, 100, 30),
  corner: line(0, 0, 100, 0, 60, 80),
  hairpin: line(0, 0, 100, 0, 5, 12),
  reversal: line(0, 0, 80, 0, 20, 0),
  short: line(0, 0, 50, 0, 52, 2, 53, 6, 100, 40),
  triangle: closed(line(0, 0, 100, 10, 40, 90)),
  rectangle: closed(line(0, 0, 100, 0, 100, 60, 0, 60)),
  star: closed(line(50, 0, 80, 95, 2, 35, 98, 35, 20, 95)),
  repeated: line(0, 0, 0, 0, 60, 0, 60, 0, 60, 50, 60, 50),
  wave: cubic(0, 50, 40, -40, 60, 140, 100, 50),
  bend: cubic(0, 0, 100, 4, 100, -4, 0, 12),
  tight: cubic(0, 0, 60, 0, 60, 6, 0, 6),
  loop: cubic(0, 0, 160, 100, -60, 100, 100, 0),
  smooth: cubic(0, 0, 30, 0, 50, 20, 50, 50, 50, 80, 70, 100, 100, 100),
  circle: circle(50),
  dot: circle(3),
  point: line(20, 20, 20, 20),
};

describe('V75-A01: the outline covers the stroke', () => {
  for (const [name, shape] of Object.entries(SHAPES)) {
    it(name, { timeout: 60_000 }, () => {
      for (const join of ['miter', 'round', 'bevel'] as const) {
        for (const cap of ['butt', 'round', 'square'] as const) {
          if (name === 'point' && cap === 'butt') continue;
          expect(wrong(shape, style({ join, cap }), 2000, 1), `${join} ${cap}`).toEqual([]);
        }
      }
    });
  }

  it('cusps get a disk', () => {
    const cusp = cubic(0, 0, 100, 100, 0, 100, 100, 0);
    expect(wrong(cusp, style(), 2000, 2, [{ x: 50, y: 75 }])).toEqual([]);
    const flat = cubic(0, 0, 90, 0, -60, 0, 30, 0);
    const t = [0.5 - Math.sqrt(0.05), 0.5 + Math.sqrt(0.05)];
    const at = t.map((v) => ({
      x: 270 * v * (1 - v) ** 2 - 180 * v * v * (1 - v) + 30 * v ** 3,
      y: 0,
    }));
    expect(wrong(flat, style(), 2000, 3, at)).toEqual([]);
  });

  it('dashes, with a phase and across a closed seam', () => {
    const dashes: Dash[] = [
      { pattern: [12, 8], phase: 0 },
      { pattern: [15, 5, 3], phase: 7 },
      { pattern: [0, 14], phase: -3 },
      { pattern: [30, 1], phase: 20 },
    ];
    for (const name of ['corner', 'triangle', 'wave', 'loop', 'circle', 'bend', 'point']) {
      for (const dash of dashes) {
        for (const cap of ['round', 'square', 'butt'] as const) {
          if (cap === 'butt' && (dash.pattern[0] === 0 || name === 'point')) continue;
          // The point starts in a gap of the third pattern, so nothing is drawn.
          if (name === 'point' && dash.pattern[0] === 0) continue;
          const found = wrong(SHAPES[name]!, style({ dash, cap, width: 6 }), 800, 4);
          expect(found, `${name} ${JSON.stringify(dash)} ${cap}`).toEqual([]);
        }
      }
    }
  });

  it('300 random paths', { timeout: 300_000 }, () => {
    const next = random(75);
    const bad: string[] = [];
    for (let n = 0; n < Number(process.env.V75_N ?? 300); n += 1) {
      const verbs: string[] = [];
      const points: number[] = [];
      const p = () => points.push(Math.round(next() * 1000) / 10, Math.round(next() * 1000) / 10);
      for (let k = 0; k < 1 + Math.floor(next() * 2); k += 1) {
        verbs.push('move');
        p();
        for (let i = 0; i < 1 + Math.floor(next() * 5); i += 1) {
          if (next() < 0.5) {
            verbs.push('line');
            p();
          } else {
            verbs.push('cubic');
            p();
            p();
            p();
          }
        }
        if (next() < 0.4) verbs.push('close');
      }
      const s = style({
        width: 1 + next() * 30,
        join: (['miter', 'round', 'bevel'] as const)[Math.floor(next() * 3)]!,
        cap: (['butt', 'round', 'square'] as const)[Math.floor(next() * 3)]!,
        dash:
          next() < 0.3 ? { pattern: [5 + next() * 20, 3 + next() * 20], phase: next() * 9 } : null,
      });
      let found: P[];
      try {
        found = wrong({ verbs, points }, s, 300, n);
      } catch (error) {
        bad.push(`${n}: ${String(error)}`);
        continue;
      }
      if (found.length > 0)
        bad.push(`${n}: ${found.length} ${JSON.stringify({ found: found[0], s, verbs, points })}`);
    }
    expect(bad).toEqual([]);
  });
});
