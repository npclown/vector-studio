import type { PathNodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { outlineContours } from '../../packages/editor-core/src/boolean-command.js';
import type { BSegment } from '../../packages/editor-core/src/boolean/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import {
  SimplifyRuns,
  simplifySegments,
  type SimplifiedPart,
} from '../../packages/editor-core/src/simplify-command.js';
import { evaluate, type P } from '../support/v75-stroke-oracle.js';

// V-75 (docs/plans/viz-v75-outline-simplify-contract.md), V75-A06: `simplifyPaths`.

const K = 0.5522847498307936;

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

const controls = (s: BSegment): P[] =>
  s.kind === 'line' ? [s.p0, s.p1] : [s.p0, s.c1, s.c2, s.p1];
const lines = (points: readonly P[], closed = false): BSegment[] =>
  points
    .slice(1)
    .map((p1, i): BSegment => ({ kind: 'line', p0: points[i]!, p1 }))
    .concat(closed ? [{ kind: 'line', p0: points.at(-1)!, p1: points[0]! }] : []);
const ring = (count: number, r: number): P[] =>
  Array.from({ length: count }, (_, i) => {
    const a = (2 * Math.PI * i) / count;
    return { x: r + r * Math.cos(a), y: r + r * Math.sin(a) };
  });
const jittered = (jitter: number, seed: number): P[] => {
  const next = random(seed);
  return Array.from({ length: 50 }, (_, i) => ({ x: i * 4, y: (next() * 2 - 1) * jitter }));
};

/** The segments of a result, copied ones included. */
const drawn = (segments: readonly BSegment[], parts: readonly SimplifiedPart[] | null) =>
  parts === null ? segments : parts.map(({ from, segment }) => segment ?? segments[from]!);

/** The largest distance of 32 points per segment of `a` from a fine polyline of `b`. */
function off(a: readonly BSegment[], b: readonly BSegment[]): number {
  const fine = b.map((s) => {
    const points = Array.from({ length: 65 }, (_, i) => evaluate(controls(s), i / 64));
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    return {
      points,
      x0: Math.min(...xs),
      y0: Math.min(...ys),
      x1: Math.max(...xs),
      y1: Math.max(...ys),
    };
  });
  let worst = 0;
  for (const s of a) {
    for (let i = 0; i <= 32; i += 1) {
      const p = evaluate(controls(s), i / 32);
      let best = Infinity;
      for (const { points, x0, y0, x1, y1 } of fine) {
        if (Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(y0 - p.y, 0, p.y - y1)) >= best)
          continue;
        for (let k = 0; k + 1 < points.length; k += 1) {
          const [q, r] = [points[k]!, points[k + 1]!];
          const d = { x: r.x - q.x, y: r.y - q.y };
          const l = d.x * d.x + d.y * d.y;
          const t = l === 0 ? 0 : ((p.x - q.x) * d.x + (p.y - q.y) * d.y) / l;
          const c = Math.min(1, Math.max(0, t));
          best = Math.min(best, Math.hypot(q.x + c * d.x - p.x, q.y + c * d.y - p.y));
        }
      }
      worst = Math.max(worst, best);
    }
  }
  return worst;
}

function randomPath(next: () => number, count: number, closed: boolean): BSegment[] {
  // Gentle turns, so runs can join; now and then a sharp one.
  let at = { x: 100, y: 100 };
  const start = at;
  let a = next() * 6;
  const out: BSegment[] = [];
  for (let i = 0; i < count; i += 1) {
    a += next() < 0.15 ? 2 * next() : (next() - 0.5) * 0.5;
    const l = 3 + next() * 20;
    const p1 = { x: at.x + l * Math.cos(a), y: at.y + l * Math.sin(a) };
    if (next() < 0.5) out.push({ kind: 'line', p0: at, p1 });
    else {
      const b = a + (next() - 0.5) * 0.6;
      const c1 = { x: at.x + (l / 3) * Math.cos(b), y: at.y + (l / 3) * Math.sin(b) };
      a += (next() - 0.5) * 0.6;
      const c2 = { x: p1.x - (l / 3) * Math.cos(a), y: p1.y - (l / 3) * Math.sin(a) };
      out.push({ kind: 'cubic', p0: at, c1, c2, p1 });
    }
    at = p1;
  }
  if (closed) out.push({ kind: 'line', p0: at, p1: start });
  return out;
}

/** The most a Simplify of 10,000 points may cost, in times of `work` (V75-Q6). */
const MOST_WORK = 6;
const WORK_PATH = randomPath(random(5), 40, false);

/** V75-Q6: a fixed work that creates many small points, as Simplify does, without its code. */
function work(): number {
  let sum = 0;
  for (let i = 0; i < 1500; i += 1) {
    for (const s of WORK_PATH) {
      const line = Array.from({ length: 17 }, (_, k) => evaluate(controls(s), k / 16));
      for (let k = 1; k < 17; k += 1) {
        const [a, b] = [line[k - 1]!, line[k]!];
        sum += Math.hypot(b.x - a.x, b.y - a.y) + Math.abs(Math.atan2(b.y - a.y, b.x - a.x));
      }
    }
  }
  return sum;
}

/**
 * V75-Q6: how many times as long as `work` a Simplify takes, the median of five rounds that time
 * both in turn. A slow or loaded machine slows both, so the ratio stays where a clock time
 * does not (docs/evidence/v75/a06-simplify-time.md).
 */
function costInWork(name: string, segments: readonly BSegment[], tolerance: number): number {
  const rounds = Array.from({ length: 5 }, () => {
    const start = performance.now();
    const sum = work();
    const between = performance.now();
    simplifySegments(segments, false, tolerance);
    const end = performance.now();
    expect(Number.isFinite(sum)).toBe(true);
    return { work: between - start, simplify: end - between };
  });
  const ratios = rounds.map((r) => r.simplify / r.work).sort((a, b) => a - b);
  const [lowest, median, highest] = [ratios[0]!, ratios[2]!, ratios[4]!];
  const times = rounds.map((r) => `${r.simplify.toFixed(0)}/${r.work.toFixed(0)}`).join(' ');
  console.log(
    `V75-A06 ${name} ${median.toFixed(2)} times the work (${lowest.toFixed(2)} to ${highest.toFixed(2)}; ms ${times})`,
  );
  return median;
}

describe('V75-A06: the search', () => {
  it('reduces the shapes the contract names', () => {
    const circle = lines(ring(64, 50), true);
    const parts = simplifySegments(circle, true, 1)!;
    expect(parts.length).toBeLessThanOrEqual(8);
    expect(parts.length).toBeGreaterThanOrEqual(3);
    expect(off(drawn(circle, parts), circle)).toBeLessThanOrEqual(1);
    for (const jitter of [0.2, 0.5]) {
      for (let seed = 0; seed < 20; seed += 1) {
        const found = simplifySegments(lines(jittered(jitter, seed)), false, 1);
        expect(found).toHaveLength(1);
        if (jitter === 0.2) expect(found![0]!.segment!.kind).toBe('line');
      }
    }
  });

  it('leaves a rounded rectangle alone at 0.5', () => {
    const [w, h, r, k] = [200, 120, 20, 20 * K];
    // prettier-ignore
    const contour = outlineContours({
      verbs: ['move', 'line', 'cubic', 'line', 'cubic', 'line', 'cubic', 'line', 'cubic', 'close'],
      points: [r, 0, w - r, 0, w - r + k, 0, w, r - k, w, r, w, h - r, w, h - r + k, w - r + k, h,
        w - r, h, r, h, r - k, h, 0, h - r + k, 0, h - r, 0, r, 0, r - k, r - k, 0, r, 0],
    }, [1, 0, 0, 1, 0, 0])[0]!;
    expect(contour).toHaveLength(8);
    expect(simplifySegments(contour, true, 0.5)).toBeNull();
  });

  it('takes no fewer points away when the view is zoomed out further', () => {
    const circle = lines(ring(64, 50), true);
    for (const zoom of [2, 1, 0.2, 0.1, 0.05, 0.02]) {
      const parts = simplifySegments(circle, true, 1 / zoom)!;
      expect(parts.length, `zoom ${zoom}`).toBeLessThanOrEqual(8);
      expect(off(drawn(circle, parts), circle)).toBeLessThanOrEqual(1 / zoom);
    }
  });

  it('leaves fewer points of a jittery curve when the view is zoomed out', () => {
    const next = random(22);
    const curve = Array.from({ length: 900 }, (_, i) => ({
      x: 150 * Math.sin(i / 90) + next(),
      y: 80 * Math.sin(i / 45) + next(),
    }));
    const left = [1, 0.25, 0.05].map(
      (zoom) => simplifySegments(lines(curve), false, 1 / zoom)!.length,
    );
    expect(left[1]!).toBeLessThan(left[0]!);
    expect(left[2]!).toBeLessThan(40);
  });

  it(
    'takes 10,000 close points at a wide tolerance in 6 times the work',
    { timeout: 120_000 },
    () => {
      const next = random(21);
      const points = Array.from({ length: 10_001 }, (_, i) => ({
        x: i / 10,
        y: 100 * Math.sin(i / 600) + next() / 5,
      }));
      expect(costInWork('wide tolerance', lines(points), 50)).toBeLessThanOrEqual(MOST_WORK);
    },
  );

  it('keeps corners and the points of a closed shape', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 60 },
      { x: 0, y: 60 },
    ];
    const parts = simplifySegments(lines(square, true), true, 1)!;
    expect(parts.map((part) => part.from)).toEqual([0, 2, 3, 4]);
    // However coarse, a closed polygon stays one: three points, or two with a curve.
    for (const count of [3, 4, 12]) {
      const small = lines(ring(count, 0.4), true);
      const found = simplifySegments(small, true, 5);
      const list = drawn(small, found);
      const curves = list.some((s) => s.kind === 'cubic');
      expect(list.length).toBeGreaterThanOrEqual(curves ? 2 : 3);
    }
  });

  it('finds what an exhaustive search finds', () => {
    const next = random(31);
    for (let n = 0; n < 120; n += 1) {
      const closed = n % 3 === 0;
      const segments = randomPath(next, 2 + Math.floor(next() * (closed ? 6 : 7)), closed);
      const tolerance = 0.3 + next() * 2;
      const runs = new SimplifyRuns(segments, closed, tolerance);
      const count = segments.length;
      let best = { size: count, error: 0 };
      for (let mask = 0; mask < 1 << (count - 1); mask += 1) {
        const stops = [0];
        for (let k = 1; k < count; k += 1) if ((mask & (1 << (k - 1))) !== 0) stops.push(k);
        stops.push(count);
        const size = stops.length - 1;
        if (size > best.size) continue;
        if (runs.kept.some((kept, k) => kept && !stops.includes(k))) continue;
        let error = 0;
        let curved = false;
        let valid = true;
        for (let i = 0; i < size && valid; i += 1) {
          const [a, b] = [stops[i]!, stops[i + 1]!];
          if (b === a + 1) {
            curved ||= segments[a]!.kind === 'cubic';
            continue;
          }
          const found = runs.propose(a, b);
          valid = found !== null && runs.holds(a, b, found.segment);
          if (!valid) break;
          error += found!.error;
          curved ||= found!.segment.kind === 'cubic';
        }
        if (!valid || (closed && size < (curved ? 2 : 3))) continue;
        if (size < best.size || (size === best.size && size < count && error < best.error)) {
          best = { size, error };
        }
      }
      const parts = simplifySegments(segments, closed, tolerance);
      expect(parts?.length ?? count, `path ${n}`).toBe(best.size);
      if (parts === null) continue;
      const error = parts.reduce(
        (sum, part) => sum + (part.segment === null ? 0 : runs.propose(part.from, part.to)!.error),
        0,
      );
      expect(error).toBeCloseTo(best.error, 9);
    }
  });

  it('stays within the tolerance on 300 random paths', { timeout: 120_000 }, () => {
    const next = random(77);
    let fewer = 0;
    for (let n = 0; n < 300; n += 1) {
      const closed = n % 4 === 0;
      const segments = randomPath(next, 3 + Math.floor(next() * 40), closed);
      const tolerance = 0.2 + next() * 3;
      const parts = simplifySegments(segments, closed, tolerance);
      if (parts === null) continue;
      fewer += 1;
      const result = drawn(segments, parts);
      expect(result.length).toBeLessThan(segments.length);
      expect(off(result, segments), `path ${n}`).toBeLessThanOrEqual(tolerance);
      expect(off(segments, result), `path ${n}`).toBeLessThanOrEqual(tolerance);
      // One connected path from the first point to the last.
      expect(result[0]!.p0).toEqual(segments[0]!.p0);
      expect(result.at(-1)!.p1).toEqual(segments.at(-1)!.p1);
      for (let i = 1; i < result.length; i += 1) expect(result[i]!.p0).toEqual(result[i - 1]!.p1);
    }
    expect(fewer).toBeGreaterThan(200);
  });

  it('handles 10,000 points in 6 times the work', { timeout: 120_000 }, () => {
    const next = random(8);
    const points = Array.from({ length: 10_001 }, (_, i) => ({
      x: i * 0.5,
      y: 80 * Math.sin(i / 120) + (next() - 0.5) * 0.3,
    }));
    const curves = lines(points).map(({ p0, p1 }): BSegment => {
      const d = { x: (p1.x - p0.x) / 3, y: (p1.y - p0.y) / 3 };
      return {
        kind: 'cubic',
        p0,
        c1: { x: p0.x + d.x, y: p0.y + d.y + 0.01 },
        c2: { x: p1.x - d.x, y: p1.y - d.y + 0.01 },
        p1,
      };
    });
    for (const [name, segments] of [
      ['lines', lines(points)],
      ['curves', curves],
    ] as const) {
      expect(costInWork(name, segments, 1)).toBeLessThanOrEqual(MOST_WORK);
      expect(simplifySegments(segments, false, 1)!.length).toBeLessThan(200);
    }
  });
});

function editor(): Editor {
  return createEditor({ ids: createCounterIdSource('n') });
}
function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const node = (target: Editor, id: string) => target.getSnapshot().document.nodes[id] as PathNodeV8;
function polyline(target: Editor, points: readonly P[], close = false): string {
  return ok(target, {
    type: 'createPath',
    verbs: [
      'move',
      ...points.slice(1).map(() => 'line' as const),
      ...(close ? ['close' as const] : []),
    ],
    points: points.flatMap((p) => [p.x, p.y]),
  })[0]!;
}
const simplify = (target: Editor, ids: readonly string[], tolerance = 1) =>
  ok(target, { type: 'simplifyPaths', ids, tolerance });

describe('V75-A06: the command', () => {
  it('checks in the contract order', () => {
    const target = editor();
    const path = polyline(target, ring(20, 50));
    const rect = ok(target, {
      type: 'createRectangle',
      frame: { x: 0, y: 0, width: 10, height: 10 },
    })[0]!;
    const run = (ids: unknown, tolerance: unknown) =>
      target.execute({ type: 'simplifyPaths', ids, tolerance } as Command);
    const bad = (path: string) => ({ ok: false, code: 'editor.invalid-command', path });
    for (const ids of [undefined, [], [path, path]]) expect(run(ids, 0)).toEqual(bad('/ids'));
    for (const t of [undefined, 0, -1, NaN, Infinity, '1']) {
      expect(run(['gone'], t)).toEqual(bad('/tolerance'));
    }
    expect(run([rect, 'gone'], 1)).toEqual({ ok: false, code: 'editor.unknown-node' });
    expect(run([rect], 1)).toEqual({ ok: false, code: 'editor.not-a-path' });
  });

  it('keeps points bit for bit in an unchanged box, as one undo step', () => {
    const target = editor();
    // The jitter stays inside the box that the corners span.
    const points = [
      { x: 0, y: 0 },
      ...jittered(0.3, 4)
        .slice(1, -1)
        .map((p) => ({ x: p.x, y: 40 + p.y })),
      { x: 196, y: 80 },
    ];
    const id = polyline(target, points);
    ok(target, { type: 'setSelection', ids: [id] });
    const before = node(target, id);
    const depth = target.getSnapshot().history.undoDepth;
    expect(simplify(target, [id])).toEqual([id]);
    const after = node(target, id);
    expect(after.frame).toEqual(before.frame);
    expect(after.path.points.length).toBeLessThan(before.path.points.length / 3);
    const pairs = (list: readonly number[]) =>
      list.flatMap((v, i) => (i % 2 === 0 ? [`${v},${list[i + 1]}`] : []));
    const old = new Set(pairs(before.path.points));
    let next = 0;
    for (const verb of after.path.verbs) {
      if (verb === 'cubic') next += 4;
      expect(old.has(`${after.path.points[next]},${after.path.points[next + 1]}`)).toBe(true);
      next += 2;
    }
    expect(target.getSnapshot().selection).toEqual([id]);
    expect(target.getSnapshot().history.undoDepth).toBe(depth + 1);
    const { path: _a, ...rest } = after;
    const { path: _b, ...was } = before;
    void _a;
    void _b;
    expect(rest).toEqual(was);
    ok(target, { type: 'undo' });
    expect(node(target, id)).toEqual(before);
  });

  it('keeps points in place when the box changes', () => {
    const target = editor();
    const id = polyline(target, jittered(0.5, 11));
    ok(target, { type: 'rotateNodes', ids: [id], angle: 0.5 });
    const end = (which: 0 | -1) => {
      const { frame, path, rotation } = node(target, id);
      const at = which === 0 ? 0 : path.points.length - 2;
      const x = (path.points[at]! - 0.5) * frame.width;
      const y = (path.points[at + 1]! - 0.5) * frame.height;
      const [c, s] = [Math.cos(rotation), Math.sin(rotation)];
      return [
        frame.x + frame.width / 2 + c * x - s * y,
        frame.y + frame.height / 2 + s * x + c * y,
      ];
    };
    const before = [end(0), end(-1)].flat();
    simplify(target, [id]);
    expect(node(target, id).path.verbs).toEqual(['move', 'line']);
    [end(0), end(-1)].flat().forEach((v, i) => expect(v).toBeCloseTo(before[i]!, 9));
  });

  it('records nothing when no point can go', () => {
    const target = editor();
    const id = polyline(target, [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
    ]);
    ok(target, { type: 'setSelection', ids: [id] });
    ok(target, { type: 'enterPathEdit', id });
    ok(target, { type: 'setPathSelection', anchors: [{ subpath: 0, anchor: 1 }] });
    const before = target.getSnapshot();
    expect(simplify(target, [id])).toEqual([]);
    expect(target.getSnapshot()).toBe(before);
  });

  it('stays in path editing, and a change clears the point selection', () => {
    const target = editor();
    const id = polyline(target, jittered(0.2, 3));
    ok(target, { type: 'setSelection', ids: [id] });
    ok(target, { type: 'enterPathEdit', id });
    ok(target, { type: 'setPathSelection', anchors: [{ subpath: 0, anchor: 5 }] });
    simplify(target, [id]);
    expect(target.getSnapshot().pathEdit).toEqual({ id, anchors: [] });
  });

  it('reaches paths in containers and mask sources, and keeps every subpath', () => {
    const target = editor();
    const source = polyline(target, ring(64, 50), true);
    const above = polyline(target, jittered(0.2, 5));
    const corner = polyline(target, [
      { x: 0, y: 0 },
      { x: 9, y: 0 },
      { x: 9, y: 9 },
    ]);
    const mask = ok(target, {
      type: 'groupNodes',
      ids: [source, above, corner],
      kind: 'maskGroup',
    })[0]!;
    expect(simplify(target, [mask, above])).toEqual([source, above]);
    const two = ok(target, {
      type: 'createPath',
      verbs: [
        'move',
        ...ring(40, 30)
          .slice(1)
          .map(() => 'line' as const),
        'close',
        'move',
        ...jittered(0.1, 1)
          .slice(1)
          .map(() => 'line' as const),
      ],
      points: [...ring(40, 30), ...jittered(0.1, 1)].flatMap((p) => [p.x, p.y + 0]),
      fillRule: 'evenodd',
    })[0]!;
    simplify(target, [two]);
    const { path } = node(target, two);
    expect(path.fillRule).toBe('evenodd');
    expect(path.verbs.filter((verb) => verb === 'move')).toHaveLength(2);
    expect(path.verbs.filter((verb) => verb === 'close')).toHaveLength(1);
    expect(path.verbs.indexOf('close')).toBeLessThan(path.verbs.lastIndexOf('move'));
  });

  it('is refused by a gesture update, as other relative commands', () => {
    const target = editor();
    const id = polyline(target, jittered(0.2, 3));
    const { gesture } = internalsOf(target);
    expect(gesture.begin()).toBe(true);
    expect(gesture.update({ type: 'simplifyPaths', ids: [id], tolerance: 1 })).toEqual({
      ok: false,
      code: 'editor.invalid-command',
      path: '/type',
    });
    gesture.cancel();
  });
});
