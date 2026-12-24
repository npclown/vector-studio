import { describe, expect, it } from 'vitest';
import type { Dash } from '@vector-studio/model';
import { dashRun } from '../../packages/editor-core/src/dash-run.js';
import {
  distance,
  signedArea,
  type BSegment,
} from '../../packages/editor-core/src/boolean/index.js';
import { contoursPath, outlineContours } from '../../packages/editor-core/src/boolean-command.js';
import { lineContent } from '../../packages/editor-core/src/projector.js';
import {
  fillOutline,
  outlineTolerance,
  strokeOutline,
  windingAt,
  type Contour,
  type StrokeStyle,
} from '../../packages/editor-core/src/stroke-outline.js';
import { expandDash } from '../../packages/renderer-core/src/stroke-dash.js';
import { evaluate, inStroke, subpaths, type P } from '../support/v75-stroke-oracle.js';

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

/** The points inside the cubic `points` where it stops and turns back. */
function cuspsOf(points: readonly number[]): P[] {
  const at = (i: number): P => ({ x: points[2 * i]!, y: points[2 * i + 1]! });
  const controls = [at(0), at(1), at(2), at(3)];
  const legs = [0, 1, 2].map((i) => ({
    x: controls[i + 1]!.x - controls[i]!.x,
    y: controls[i + 1]!.y - controls[i]!.y,
  }));
  const speed = (t: number) => {
    const d = evaluate(legs, t);
    return Math.hypot(d.x, d.y);
  };
  const size = Math.max(...legs.map((d) => Math.hypot(d.x, d.y)));
  const out: P[] = [];
  for (let i = 1; i < 256; i += 1) {
    if (speed(i / 256) > speed((i - 1) / 256) || speed(i / 256) > speed((i + 1) / 256)) continue;
    let [lo, hi] = [(i - 1) / 256, (i + 1) / 256];
    for (let k = 0; k < 90; k += 1) {
      const third = (hi - lo) / 3;
      if (speed(lo + third) < speed(hi - third)) hi -= third;
      else lo += third;
    }
    const t = (lo + hi) / 2;
    const [a, b] = [evaluate(legs, t - 1e-3), evaluate(legs, t + 1e-3)];
    if (speed(t) < 1e-6 * size && a.x * b.x + a.y * b.y < 0) out.push(evaluate(controls, t));
  }
  return out;
}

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

  it('exact cusps at round coordinates, quickly and without overlaps', { timeout: 60_000 }, () => {
    const cases = [
      { points: [60, 40, 40, 20, 70, 60, 30, 0], width: 20 },
      { points: [0, 40, 60, 100, 40, 20, 40, 100], width: 4 },
      { points: [0, 40, 60, 100, 40, 20, 40, 100], width: 2 },
      { points: [0, 80, 50, 10, 0, 0, 50, 90], width: 20 },
    ];
    for (const { points, width } of cases) {
      const start = performance.now();
      expect(outline(cubic(...points), style({ width })).length).toBeLessThanOrEqual(2);
      expect(performance.now() - start).toBeLessThan(2000);
      expect(wrong(cubic(...points), style({ width }), 2000, 5, cuspsOf(points))).toEqual([]);
    }
  });

  it('a curve that stands still and goes on has no disk', () => {
    const stall = cubic(0, 0, 9, 9, 0, 0, 9, 9);
    expect(wrong(stall, style({ width: 40 }), 2000, 6)).toEqual([]);
  });

  it('handles on their end points', { timeout: 60_000 }, () => {
    const shape = cubic(100, 50, 100, 50, 100, 100, 100, 100, 0, 0, 100, 0, 0, 0);
    for (const cap of ['butt', 'round', 'square'] as const) {
      expect(wrong(shape, style({ cap, width: 40 }), 2000, 7), cap).toEqual([]);
    }
  });

  it('handles on their end points at coordinates that round', { timeout: 60_000 }, () => {
    // The end is butt or bevelled, so a disk there would show.
    const curve = [0, 0, 40, 33.3, 77.7, 33.3, 77.7, 33.3];
    const reversed = [77.7, 33.3, 77.7, 33.3, 40, 33.3, 0, 0];
    const bevelled: Shape = {
      verbs: ['move', 'cubic', 'line'],
      points: [...curve, 77.7, 113.3],
    };
    const dash = { pattern: [30, 4], phase: 0 };
    for (const [name, shape, s] of [
      ['end', cubic(...curve), style({ width: 20 })],
      ['start', cubic(...reversed), style({ width: 20 })],
      ['join', bevelled, style({ width: 20, join: 'bevel' })],
      ['dash', cubic(...curve), style({ width: 20, dash })],
    ] as const) {
      expect(wrong(shape, s, 2000, 8), name).toEqual([]);
    }
    const next = random(77);
    const bad: string[] = [];
    for (let n = 0; n < 150; n += 1) {
      const at = () => Math.round(next() * 1000) / 10;
      const [p0, c, p1] = [[at(), at()] as const, [at(), at()] as const, [at(), at()] as const];
      const points = n % 2 === 0 ? [...p0, ...c, ...p1, ...p1] : [...p0, ...p0, ...c, ...p1];
      if (wrong(cubic(...points), style({ width: 10 }), 200, n).length > 0) {
        bad.push(JSON.stringify(points));
      }
    }
    expect(bad).toEqual([]);
  });

  it('a tiny sideways handle at an end, and a cusp close to an end', () => {
    const at = 7 * Math.SQRT1_2;
    for (const offset of [1e-9, 1e-7, 1e-6, 1e-5]) {
      const contours = outline(
        cubic(0, 0, 40, 33.3, 77.7, 33.3 + offset, 77.7, 33.3),
        style({ width: 20 }),
      );
      // The path turns a quarter at its end, so the stroke bulges on one side only.
      expect(windingAt(contours, { x: 77.7 + at, y: 33.3 + at }), `${offset}`).not.toBe(0);
      expect(windingAt(contours, { x: 77.7 + at, y: 33.3 - at }), `${offset}`).toBe(0);
    }
    const turned = outline(cubic(0, 0, 0, 0, -0.007, 0, 50, 0), style({ width: 20 }));
    for (const y of [-7.63, 7.63]) {
      expect(windingAt(turned, { x: -6.09, y })).not.toBe(0);
    }
  });

  it('200 random paths on a coarse grid', { timeout: 300_000 }, () => {
    const next = random(76);
    const bad: string[] = [];
    for (let n = 0; n < 200; n += 1) {
      const points = Array.from(
        { length: 2 + 6 * (1 + (n % 3)) },
        () => 25 * Math.floor(next() * 5),
      );
      const shape = cubic(...points);
      if (points.every((v, i) => v === points[i % 2])) continue;
      const cusps = points
        .slice(2)
        .flatMap((_, i) => (i % 6 === 0 ? cuspsOf(points.slice(i, i + 8)) : []));
      const s = style({
        width: [4, 20, 40][Math.floor(next() * 3)]!,
        cap: (['butt', 'round', 'square'] as const)[Math.floor(next() * 3)]!,
        join: (['miter', 'round', 'bevel'] as const)[Math.floor(next() * 3)]!,
      });
      if (wrong(shape, s, 200, n, cusps).length > 0) bad.push(JSON.stringify([points, s]));
    }
    expect(bad).toEqual([]);
  });

  it('dashes, with a phase and across a closed seam', { timeout: 60_000 }, () => {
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
    for (let n = 0; n < 300; n += 1) {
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

/** Whether two contours of `contours`, or two segments of one, cross inside both. */
function crossings(contours: readonly Contour[]): number {
  const segments = contours.flat();
  const inside = (s: BSegment, p: P) => distance(p, s.p0) > 1e-3 && distance(p, s.p1) > 1e-3;
  const box = (s: BSegment) => {
    const list = s.kind === 'line' ? [s.p0, s.p1] : [s.p0, s.c1, s.c2, s.p1];
    const [xs, ys] = [list.map((p) => p.x), list.map((p) => p.y)];
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
  };
  const at = (s: BSegment, t: number): P => {
    const list = s.kind === 'line' ? [s.p0, s.p1] : [s.p0, s.c1, s.c2, s.p1];
    return evaluate(list, t);
  };
  const boxes = segments.map(box);
  let count = 0;
  for (let i = 0; i < segments.length; i += 1) {
    const [a, A] = [segments[i]!, boxes[i]!];
    for (let j = i + 1; j < segments.length; j += 1) {
      const [b, B] = [segments[j]!, boxes[j]!];
      if (A[0] > B[2] || B[0] > A[2] || A[1] > B[3] || B[1] > A[3]) continue;
      // Chords of 1/32 of each segment that properly cross.
      const [ps, qs] = [a, b].map((s) => Array.from({ length: 33 }, (_, k) => at(s, k / 32)));
      for (let m = 0; m < 32; m += 1) {
        for (let n = 0; n < 32; n += 1) {
          const [p, p2, q, q2] = [ps![m]!, ps![m + 1]!, qs![n]!, qs![n + 1]!];
          const side = (o: P, d: P, r: P) => (d.x - o.x) * (r.y - o.y) - (d.y - o.y) * (r.x - o.x);
          const proper =
            side(p, p2, q) * side(p, p2, q2) < 0 && side(q, q2, p) * side(q, q2, p2) < 0;
          if (proper && inside(a, p) && inside(b, q)) count += 1;
        }
      }
    }
  }
  return count;
}

describe('V75-A02: the outline is clean', () => {
  const sizes = (shape: Shape, s: StrokeStyle) =>
    outline(shape, s)
      .map((contour) => contour.length)
      .sort((a, b) => a - b);

  it('gives simple shapes few points', () => {
    expect(sizes(SHAPES.rectangle!, style())).toEqual([4, 4]);
    expect(sizes(SHAPES.line!, style())).toEqual([4]);
    const ring = sizes(circle(50), style({ width: 4 }));
    expect(ring).toHaveLength(2);
    expect(Math.max(...ring)).toBeLessThanOrEqual(8);
  });

  it('leaves no crossing edges', { timeout: 60_000 }, () => {
    for (const [name, shape] of Object.entries(SHAPES)) {
      for (const join of ['miter', 'round', 'bevel'] as const) {
        const contours = outline(shape, style({ join, cap: 'round' }));
        expect(crossings(contours), `${name} ${join}`).toBe(0);
      }
    }
  });

  it('counters wind against outer contours', () => {
    const [outer, inner] = [...outline(SHAPES.rectangle!, style())]
      .map((contour) => signedArea(contour))
      .sort((a, b) => Math.abs(b) - Math.abs(a));
    expect(Math.sign(outer!)).toBe(-Math.sign(inner!));
  });

  it('refuses more than 4,096 dashes and more segments than the limit', { timeout: 60_000 }, () => {
    const dash = (length: number) =>
      strokeOutline(
        { ...line(0, 0, length, 0), fillRule: 'nonzero' },
        style({ width: 1, dash: { pattern: [1, 1], phase: 0 } }),
      );
    expect(dash(8191).ok).toBe(true);
    expect(dash(8193)).toEqual({ ok: false, code: 'too-large' });
    // The pieces of these are over the limit, which stops the work before any are combined.
    const next = random(8);
    for (const make of [line, cubic]) {
      const many = make(...Array.from({ length: 60_002 }, () => next() * 1000));
      const start = performance.now();
      expect(strokeOutline({ ...many, fillRule: 'nonzero' }, style())).toEqual({
        ok: false,
        code: 'too-large',
      });
      expect(performance.now() - start).toBeLessThan(5000);
    }
  });

  it('gives nothing for a butt-capped point', () => {
    const source = { ...SHAPES.point!, fillRule: 'nonzero' as const };
    expect(strokeOutline(source, style())).toEqual({ ok: false, code: 'empty' });
  });

  it('keeps large strokes under 5 s', { timeout: 30_000 }, () => {
    const next = random(9);
    const scribble: number[] = [500, 500];
    for (let i = 0; i < 2000; i += 1) {
      scribble.push(scribble.at(-2)! + next() * 60 - 30, scribble.at(-2)! + next() * 60 - 30);
    }
    const start = performance.now();
    outline(line(...scribble), style({ width: 3 }));
    const drawn = performance.now();
    const length = 4000;
    const wave = cubic(0, 0, length / 3, 900, (2 * length) / 3, -900, length, 0);
    const dashes = outline(wave, style({ width: 1, dash: { pattern: [0.6, 0.5], phase: 0 } }));
    expect(dashes.length).toBeGreaterThan(3500);
    expect(drawn - start).toBeLessThan(5000);
    expect(performance.now() - drawn).toBeLessThan(5000);
  });

  it('draws the same region when the engine refuses a set of pieces', { timeout: 60_000 }, () => {
    // 300 crossing strokes in a small box are past what the engine takes in one union.
    const next = random(12);
    const points = Array.from({ length: 602 }, () => Math.round(next() * 1000) / 10);
    const shape = line(...points);
    expect(wrong(shape, style({ width: 0.4 }), 300, 3)).toEqual([]);
  });
});

describe('V75-A03: dashes and arrowheads match the renderer and the projector', () => {
  it('splits as `expandDash` does', () => {
    const dashes: Dash[] = [
      { pattern: [12, 8], phase: 0 },
      { pattern: [15, 5, 3], phase: 7 },
      { pattern: [30, 1], phase: 20 },
      { pattern: [0, 14], phase: -3 },
      { pattern: [500, 1], phase: 0 },
      { pattern: [5, 0], phase: 0 },
    ];
    for (const [name, shape] of Object.entries(SHAPES)) {
      if (name === 'point') continue;
      for (const dash of dashes) {
        const expected = expandDash(shape.verbs as never, shape.points, dash);
        if (expected.status === 'dash-limit') throw new Error('dash-limit');
        const segments = outlineContours(shape, [1, 0, 0, 1, 0, 0])[0]!;
        const isClosed = shape.verbs.at(-1) === 'close';
        // `outlineContours` closes an open subpath with a line.
        const open = isClosed ? segments : segments.slice(0, -1);
        const run = { segments: open, closed: isClosed, at: open[0]!.p0 };
        const ends = (list: readonly { p0: P; p1: P }[], at: P) => [
          list[0]?.p0 ?? at,
          list.at(-1)?.p1 ?? at,
        ];
        const mine = dashRun(run, dash)!.map((r) => ends(r.segments, r.at));
        const theirs = subpaths(expected.path.verbs, expected.path.points).map((sub) =>
          ends(
            sub.segs.map((s) => ({ p0: s[0]!, p1: s.at(-1)! })),
            sub.at,
          ),
        );
        const order = (list: P[][]) =>
          list
            .map((e) => e.map((p) => [p.x, p.y]))
            .sort((a, b) => a[0]![0]! - b[0]![0]! || a[0]![1]! - b[0]![1]!);
        const [a, b] = [order(mine), order(theirs)];
        expect(a.length, `${name} ${JSON.stringify(dash)}`).toBe(b.length);
        const total = Math.hypot(200, 200);
        a.flat(2).forEach((v, i) => {
          expect(Math.abs(v - b.flat(2)[i]!)).toBeLessThan(1e-6 * total);
        });
      }
    }
  });

  it('covers the arrows the projector draws', () => {
    const base = {
      id: 'l',
      parent: 'p',
      name: 'Line',
      type: 'line',
      frame: { x: 0, y: 0, width: 120, height: 50 },
      rotation: 0,
      constraints: { horizontal: 'start', vertical: 'start' },
      opacity: 1,
      visible: true,
      effects: [],
      blendMode: 'normal',
      points: [0, 0, 1, 1],
    } as const;
    const next = random(5);
    for (const [startArrow, endArrow] of [
      ['none', 'triangle'],
      ['triangle', 'triangle'],
      ['line', 'triangle'],
      ['line', 'line'],
    ] as const) {
      for (const dash of [null, { pattern: [9, 5], phase: 2 }]) {
        for (const cap of ['butt', 'round', 'square'] as const) {
          const stroke = {
            ...style({ width: 6, cap, dash }),
            color: { r: 0, g: 0, b: 0, a: 1 },
          };
          const content = lineContent({ ...base, startArrow, endArrow, stroke });
          if (content.style.stroke !== null) continue;
          const source = { ...content.geometry, fillRule: 'nonzero' as const };
          const result = fillOutline(source, 6);
          if (!result.ok) throw new Error(result.code);
          expect(crossings(result.contours)).toBe(0);
          const pieces = outlineContours(source, [1, 0, 0, 1, 0, 0]);
          for (let i = 0; i < 1500; i += 1) {
            const p = { x: next() * 170 - 25, y: next() * 100 - 25 };
            const same = (windingAt(pieces, p) !== 0) === (windingAt(result.contours, p) !== 0);
            if (same) continue;
            const edge = pieces.flat().some((s) => {
              const d = { x: s.p1.x - s.p0.x, y: s.p1.y - s.p0.y };
              const l = d.x * d.x + d.y * d.y;
              const t = Math.min(1, Math.max(0, ((p.x - s.p0.x) * d.x + (p.y - s.p0.y) * d.y) / l));
              return Math.hypot(s.p0.x + t * d.x - p.x, s.p0.y + t * d.y - p.y) < 0.05;
            });
            expect(edge, `${startArrow} ${endArrow} ${cap} ${JSON.stringify(p)}`).toBe(true);
          }
        }
      }
    }
  });
});

describe('V75-A05: strokes inside and outside the edge', () => {
  // A counter that winds the same way, so `evenodd` makes the hole.
  const ring: Shape = {
    verbs: [...SHAPES.rectangle!.verbs, 'move', 'line', 'line', 'line', 'close'],
    points: [...SHAPES.rectangle!.points, 25, 20, 75, 20, 75, 45, 25, 45],
  };
  const cases: [string, Shape, 'nonzero' | 'evenodd'][] = [
    ['square', SHAPES.rectangle!, 'nonzero'],
    ['ring', ring, 'evenodd'],
    ['star, nonzero', SHAPES.star!, 'nonzero'],
    ['star, evenodd', SHAPES.star!, 'evenodd'],
    ['circle', circle(40), 'nonzero'],
  ];
  for (const [name, shape, fillRule] of cases) {
    it(name, () => {
      const s = style({ width: 4, join: 'round' });
      const oracle = subpaths(shape.verbs, shape.points);
      const fill = outlineContours(shape, [1, 0, 0, 1, 0, 0]);
      const filled = (p: P) =>
        fillRule === 'nonzero' ? windingAt(fill, p) !== 0 : windingAt(fill, p) % 2 !== 0;
      const next = random(6);
      for (const align of ['inside', 'outside'] as const) {
        const result = strokeOutline({ ...shape, fillRule }, s, align);
        if (!result.ok) throw new Error(result.code);
        expect(crossings(result.contours)).toBe(0);
        const wide = (p: P) =>
          inStroke(p, oracle, { ...s, width: 8 }, []) && filled(p) === (align === 'inside');
        let strays = 0;
        for (let i = 0; i < 3000; i += 1) {
          const p = { x: next() * 130 - 15, y: next() * 130 - 15 };
          const inside = windingAt(result.contours, p) !== 0;
          if (inside === wide(p)) continue;
          const beside = Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4).some(
            (a) => wide({ x: p.x + 0.05 * Math.cos(a), y: p.y + 0.05 * Math.sin(a) }) === inside,
          );
          if (!beside) strays += 1;
        }
        expect(strays, align).toBe(0);
      }
    });
  }
});

/** The outline as path data keeps its contours. */
it('V75-O3: contours survive as path data', () => {
  const contours = outline(SHAPES.star!, style());
  const { verbs, points } = contoursPath(contours);
  expect(outlineContours({ verbs, points }, [1, 0, 0, 1, 0, 0])).toEqual(contours);
});
