import type { Arrow, NodeV8, PathNodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { runsOf, shaftParts } from '../../packages/editor-core/src/dash-run.js';
import { signedArea } from '../../packages/editor-core/src/boolean/index.js';
import {
  headContour,
  headCut,
  headVertices,
  isFilledKind,
  pathEnds,
  pathSource,
  shownHeads,
  type FilledKind,
  type Head,
} from '../../packages/editor-core/src/path-ends.js';
import { build } from '../support/v122-nested.js';
import { FILLED, KINDS } from '../support/v168-arrowheads.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), V168-A02: the ends of a path (G1),
// the points of each head (G2) and the shaft between them (G3). That what a stroke without heads
// gives is unchanged is `v168-baseline.test.ts`.

const SIZE = { width: 100, height: 100 };
const path = (
  verbs: readonly string[],
  points: readonly number[],
  more: object = {},
  size = SIZE,
): PathNodeV8 =>
  build({
    p: {
      type: 'path',
      frame: { x: 0, y: 0, ...size },
      path: { verbs, points, fillRule: 'nonzero' },
      startArrow: 'triangle',
      endArrow: 'circle',
      ...more,
    },
  }).nodes.p as PathNodeV8;
const heads = (node: NodeV8, width: number) => shownHeads(node, { width, dash: null });
/** The tips and axes, rounded. */
const ends = (node: NodeV8, width: number) => {
  const short = (value: number) => Math.round(value * 1e6) / 1e6 + 0;
  return heads(node, width).map(({ kind, tip, out }) => [
    ...[kind, short(tip.x), short(tip.y), short(out.x), short(out.y)],
  ]);
};

const L = ['move', 'line', 'line'];
const CLOSED = [...L, 'close'];
const HALF = Math.round(Math.SQRT1_2 * 1e6) / 1e6;

describe('V168-A02 the ends of a path (G1)', () => {
  it.each<[string, PathNodeV8, number, unknown[]]>([
    [
      'one open subpath',
      path(L, [0, 0, 1, 0, 1, 1]),
      2,
      [
        ['triangle', 0, 0, -1, 0],
        ['circle', 100, 100, 0, 1],
      ],
    ],
    [
      'two open subpaths',
      path(['move', 'line', 'move', 'line'], [0, 0, 1, 0, 1, 1, 0, 0.5]),
      4,
      [
        ['triangle', 0, 0, -1, 0],
        ['circle', 100, 0, 1, 0],
        ['triangle', 100, 100, 0.894427, 0.447214],
        ['circle', 0, 50, -0.894427, -0.447214],
      ],
    ],
    [
      'an open and a closed one',
      path([...CLOSED, 'move', 'line'], [0, 0, 1, 0, 1, 1, 0, 0.5, 0, 1]),
      2,
      [
        ['triangle', 0, 50, 0, -1],
        ['circle', 0, 100, 0, 1],
      ],
    ],
    ['a closed one', path(CLOSED, [0, 0, 1, 0, 1, 1]), 0, []],
    ['a single point', path(['move', 'line'], [0.5, 0.5, 0.5, 0.5]), 0, []],
  ])('%s', (_, node, count, expected) => {
    expect(pathEnds(node)).toBe(count);
    expect(ends(node, 4)).toEqual(expected);
  });

  it('takes the chord to the point 4w back, across the corners', () => {
    // 4w is 40: 20 along the last leg and 20 along the one before.
    const bent = path(['move', 'line', 'line'], [0, 0, 1, 0, 1, 0.2]);
    expect(ends(bent, 10)[1]).toEqual(['circle', 100, 20, HALF, HALF]);
    const curve = path(['move', 'cubic'], [0, 0, 0.5, 0, 1, 0.5, 1, 1]);
    const [, end] = heads(curve, 5);
    const run = runsOf(pathSource(curve))[0]!;
    const { tip, out } = end!;
    // The point at 20 back lies on the axis, on the curve.
    expect(out.x).toBeGreaterThan(0.02);
    expect(out.y).toBeGreaterThan(0.9);
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 12);
    expect(tip).toEqual(run.segments[0]!.p1);
  });

  it('takes the other end of a subpath shorter than 4w', () => {
    const short = path(['move', 'line', 'line'], [0, 0, 0.1, 0, 0.1, 0.1]);
    expect(ends(short, 40)).toEqual([
      ['triangle', 0, 0, -HALF, -HALF],
      ['circle', 10, 10, HALF, HALF],
    ]);
  });

  it('takes the direction at the end of a subpath that comes back to it', () => {
    const back = path(['move', 'line', 'line', 'line'], [0.5, 0, 0.6, 0, 0.6, 0.1, 0.5, 0]);
    expect(ends(back, 40)).toEqual([
      ['triangle', 50, 0, -1, 0],
      ['circle', 50, 0, -HALF, -HALF],
    ]);
  });

  it('has ends in a frame of no width where a length is left', () => {
    const flat = (points: number[]) => path(['move', 'line'], points, {}, { width: 0, height: 80 });
    expect(pathEnds(flat([0, 0, 0, 1]))).toBe(2);
    expect(ends(flat([0, 0, 0, 1]), 4)).toEqual([
      ['triangle', 0, 0, 0, -1],
      ['circle', 0, 80, 0, 1],
    ]);
    expect(pathEnds(flat([0, 0.5, 1, 0.5]))).toBe(0);
  });

  it('counts none for another layer, and shows none without a width', () => {
    const { nodes } = build({ r: {}, l: { type: 'line', points: [0, 0, 1, 1] } });
    expect([pathEnds(nodes.r!), pathEnds(nodes.l!)]).toEqual([0, 0]);
    expect(heads(path(L, [0, 0, 1, 0, 1, 1]), 0)).toEqual([]);
  });

  it('points as a line’s for a straight end', () => {
    const node = path(['move', 'line'], [0, 0, 1, 1], {}, { width: 30, height: 40 });
    const [start, end] = heads(node, 3);
    expect([start!.out.x, start!.out.y]).toEqual([
      expect.closeTo(-0.6, 12),
      expect.closeTo(-0.8, 12),
    ]);
    expect([end!.out.x, end!.out.y]).toEqual([expect.closeTo(0.6, 12), expect.closeTo(0.8, 12)]);
  });
});

describe('V168-A02 the points of a head (G2)', () => {
  // A stroke of 2 whose head points right, its tip at 10, 5.
  const at = (kind: Exclude<Arrow, 'none'>): Head => ({
    ...{ kind, tip: { x: 10, y: 5 }, out: { x: 1, y: 0 }, w: 2 },
  });
  const points = (kind: Exclude<Arrow, 'none'>) => headVertices(at(kind)).map(({ x, y }) => [x, y]);

  it('are the table’s', () => {
    expect(points('line')).toEqual([
      [2, 9],
      [10, 5],
      [2, 1],
    ]);
    expect(points('triangle').sort()).toEqual(
      [
        [10, 5],
        [2, 1],
        [2, 9],
      ].sort(),
    );
    expect(points('reversedTriangle').sort()).toEqual(
      [
        [10, 1],
        [10, 9],
        [2, 5],
      ].sort(),
    );
    expect(points('diamond').sort()).toEqual(
      [
        [10, 5],
        [6, 9],
        [2, 5],
        [6, 1],
      ].sort(),
    );
    const disc = headContour(at('circle') as Head & { kind: FilledKind });
    expect(disc.map(({ p0 }) => [p0.x, p0.y]).sort()).toEqual(
      [
        [10, 5],
        [6, 9],
        [2, 5],
        [6, 1],
      ].sort(),
    );
    expect(signedArea(disc)).toBeCloseTo(16 * Math.PI, 1);
    expect(KINDS.map((kind) => headCut(kind, 2))).toEqual([0, 0, 7, 1, 4, 4]);
  });

  it('go round one way', () => {
    for (const kind of FILLED) {
      const contour = headContour(at(kind as FilledKind) as Head & { kind: FilledKind });
      expect(signedArea(contour), kind).toBeGreaterThan(0);
      contour.forEach(({ p1 }, i) => expect(p1).toEqual(contour[(i + 1) % contour.length]!.p0));
    }
  });
});

describe('V168-A02 the shaft (G3)', () => {
  const run = runsOf(pathSource(path(['move', 'line'], [0, 0, 1, 0])))[0]!;
  const w = 5;
  const parts = (start: Arrow, end: Arrow, dash: number[] | null = null, phase = 0, width = w) => {
    const of = (kind: Arrow) => ({
      ...{ cut: headCut(kind, width), reach: isFilledKind(kind) ? 4 * width : 0 },
    });
    const pattern = dash === null ? null : { pattern: dash, phase };
    return shaftParts(run, pattern, of(start), of(end))!.parts.map(({ run: part, bare }) => {
      const from = part.segments[0]?.p0 ?? part.at;
      const to = part.segments.at(-1)?.p1 ?? part.at;
      const short = (value: number) => Math.round(value * 1e6) / 1e6 + 0;
      return [short(from.x), short(to.x), bare.start, bare.end];
    });
  };
  const CUTS = { none: 0, line: 0, triangle: 17.5, reversedTriangle: 2.5, circle: 10, diamond: 10 };

  it('lies between the two cuts, without a cap there', () => {
    for (const start of KINDS) {
      for (const end of KINDS) {
        const [from, to] = [CUTS[start], 100 - CUTS[end]];
        expect(parts(start, end), `${start} ${end}`).toEqual([[from, to, from > 0, to < 100]]);
      }
    }
  });

  it('is gone when the cuts meet', () => {
    expect(parts('triangle', 'triangle', null, 0, 100 / 7)).toEqual([]);
    expect(parts('triangle', 'triangle', null, 0, 14)).toEqual([[49, 51, true, true]]);
    expect(parts('triangle', 'none', null, 0, 30)).toEqual([]);
  });

  it('leaves out a dash that begins under a filled head', () => {
    // On at 0 to 12, 20 to 32 and so on, and at the very end (E24-K5); the heads reach 20 in.
    const all = [
      [0, 12],
      [20, 32],
      [40, 52],
      [60, 72],
      [80, 92],
      [100, 100],
    ];
    const kept = (start: Arrow, end: Arrow, phase = 0) =>
      parts(start, end, [12, 8], phase).map(([a, b]) => [a, b]);
    expect(kept('none', 'line')).toEqual(all);
    // The one at exactly 4w from the end stays, to the cut.
    expect(kept('none', 'triangle')).toEqual([...all.slice(0, 4), [80, 82.5]]);
    expect(kept('none', 'diamond')).toEqual([...all.slice(0, 4), [80, 90]]);
    expect(kept('circle', 'none')).toEqual(all.slice(1));
    // Moved 2 back, one begins at 78 and crosses into the head, and one at 98 is under it.
    expect(kept('none', 'triangle', 2)).toEqual([
      ...[
        [0, 10],
        [18, 30],
        [38, 50],
        [58, 70],
        [78, 82.5],
      ],
    ]);
    // Seen from the start, a dash that ends at 4w or later stays: 12 to 24 to its cut.
    expect(kept('triangle', 'none', 8)[0]).toEqual([17.5, 24]);
    expect(parts('triangle', 'none', [12, 8], 8)[0]).toEqual([17.5, 24, true, false]);
    // From 80.5 none is left near the end; from 79 one is.
    expect(kept('none', 'circle', 19.5).at(-1)).toEqual([60.5, 72.5]);
    expect(kept('none', 'circle', 1).at(-1)).toEqual([79, 90]);
  });

  it('counts every dash before any is left out', () => {
    const pattern = { pattern: [1, 1], phase: 0 };
    const none = { cut: 0, reach: 0 };
    const head = { cut: 40, reach: 80 };
    expect(shaftParts(run, pattern, none, head, 51)!.count).toBeGreaterThan(49);
    expect(shaftParts(run, pattern, none, head, 49)).toBeNull();
  });
});
