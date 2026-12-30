import type { ScenePathGeometry } from '@vector-studio/contracts';
import {
  plainStroke,
  sidedStroke,
  strokeSideWidths,
  STROKE_SIDES,
  type CornerRadii,
  type NodeV8,
  type Stroke,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { strokeBand } from '../../packages/editor-core/src/index.js';
import { clampedRadii } from '../../packages/editor-core/src/projector.js';
import {
  clearOfEdge,
  evenBand,
  four,
  inGeometry,
  inShape,
  random,
  regions,
  sided,
  type Point,
  type Size,
} from '../support/v167-band.js';

// V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), V167-A02: what `sides` means and
// the region of a sided stroke.

const POINTS = 10_000;
const EDGE = 0.05;
const ALIGNS = [undefined, 'inside', 'outside'] as const;
const place = (align: Stroke['align']): Partial<Stroke> => (align === undefined ? {} : { align });
const SQUARE: CornerRadii = [0, 0, 0, 0];

/** Seeded points over the box and what a stroke of up to `margin` reaches around it. */
function* points({ width, height }: Size, margin: number, next: () => number): Generator<Point> {
  for (let i = 0; i < POINTS; i += 1) {
    yield [next() * (width + 2 * margin) - margin, next() * (height + 2 * margin) - margin];
  }
}

/** Holds the band of `stroke` against G1's words; returns how many points were judged. */
function check(size: Size, radii: CornerRadii, stroke: Stroke, seed: number): number {
  const next = random(seed);
  const { outer, inner, band } = regions(size, radii, stroke);
  const drawn = inGeometry(strokeBand(size, radii, stroke));
  const shape = inShape(size, radii);
  const margin = Math.max(...Object.values(strokeSideWidths(stroke))) + 2;
  let judged = 0;
  const wrong: Point[] = [];
  for (const point of points(size, margin, next)) {
    if (inner(point) && !outer(point)) wrong.push(point);
    if (!clearOfEdge(outer, point, EDGE) || !clearOfEdge(inner, point, EDGE)) continue;
    judged += 1;
    const { evenodd, nonzero } = drawn(point);
    if (evenodd !== band(point) || nonzero !== evenodd) wrong.push(point);
    if (stroke.align === 'inside' && evenodd && !shape(point)) wrong.push(point);
  }
  expect(wrong.slice(0, 3), JSON.stringify({ size, radii, stroke })).toEqual([]);
  return judged;
}

const contours = (geometry: ScenePathGeometry | null) =>
  geometry?.verbs.filter((verb) => verb === 'move').length;

describe('V167-S3 what `sides` means', () => {
  const BOXES: readonly NodeV8['type'][] = ['rectangle', 'frame', 'symbol', 'symbolSet'];
  const OTHERS: readonly NodeV8['type'][] = [
    ...(['ellipse', 'line', 'path', 'custom', 'boolean', 'instance', 'group', 'text'] as const),
  ];

  it('gives a side its own width, else `width`', () => {
    expect(strokeSideWidths(sided(undefined))).toEqual(four(4, 4, 4, 4));
    expect(strokeSideWidths(sided({ top: 0, left: 9 }))).toEqual(four(0, 4, 4, 9));
    expect(strokeSideWidths(sided(four(1, 2, 3, 0)))).toEqual(four(1, 2, 3, 0));
  });

  it('is sided on a box layer with uneven widths, and plain everywhere else', () => {
    const uneven = sided({ top: 0 }, { dash: { pattern: [3, 2], phase: 0 } });
    const equal = sided(four(8, 8, 8, 8), { width: 1 });
    const same = sided({ top: 4 });
    const { sides: _sides, ...bare } = uneven;
    void _sides;
    for (const type of BOXES) {
      expect(sidedStroke(uneven, type), type).toBe(true);
      expect(sidedStroke(equal, type), type).toBe(false);
      expect(plainStroke(equal, type), type).toEqual(sided(undefined, { width: 8 }));
      expect(plainStroke(same, type), type).toEqual(sided(undefined));
      expect(plainStroke(uneven, type), type).toEqual(bare);
    }
    for (const type of OTHERS) {
      expect(sidedStroke(uneven, type), type).toBe(false);
      expect(plainStroke(uneven, type), type).toEqual(bare);
      expect(plainStroke(equal, type), type).toEqual(sided(undefined, { width: 1 }));
    }
    const without = sided(undefined);
    expect(plainStroke(without, 'rectangle')).toBe(without);
    expect(sidedStroke(without, 'rectangle')).toBe(false);
  });
});

describe('V167-A02 the band', () => {
  const size = { width: 100, height: 60 };

  it('is the outline and its hole, run against each other', () => {
    expect(strokeBand(size, SQUARE, sided(four(8, 2, 1, 4), { align: 'inside' }))).toEqual({
      kind: 'path',
      fillRule: 'evenodd',
      verbs: ['move', 'line', 'line', 'line', 'close', 'move', 'line', 'line', 'line', 'close'],
      points: [0, 0, 100, 0, 100, 60, 0, 60, 4, 8, 4, 59, 98, 59, 98, 8],
    });
  });

  it('is one outline for each run of sides with a width, and none along the others', () => {
    /** The least box around each contour. */
    const parts = (geometry: ScenePathGeometry | null) => {
      const boxes: number[][] = [];
      let at = 0;
      for (const verb of geometry!.verbs) {
        if (verb === 'move') boxes.push([Infinity, Infinity, -Infinity, -Infinity]);
        const last = boxes.at(-1)!;
        for (let i = 0; i < (verb === 'close' ? 0 : verb === 'cubic' ? 3 : 1); i += 1) {
          const [x, y] = [geometry!.points[at++]!, geometry!.points[at++]!];
          boxes[boxes.length - 1] = [
            ...[Math.min(last[0]!, x), Math.min(last[1]!, y)],
            ...[Math.max(last[2]!, x), Math.max(last[3]!, y)],
          ];
          last.splice(0, 4, ...boxes.at(-1)!);
        }
      }
      return boxes;
    };
    const inside = (sides: Stroke['sides'], radii = SQUARE) =>
      parts(strokeBand(size, radii, sided(sides, { align: 'inside' })));
    expect(strokeBand(size, SQUARE, sided(four(0, 0, 8, 0)))).toEqual({
      ...{ kind: 'path', fillRule: 'evenodd', verbs: ['move', 'line', 'line', 'line', 'close'] },
      points: [100, 56, 100, 64, 0, 64, 0, 56],
    });
    expect(inside(four(0, 0, 8, 0))).toEqual([[0, 52, 100, 60]]);
    expect(inside(four(5, 0, 8, 0))).toEqual([
      [0, 52, 100, 60],
      [0, 0, 100, 5],
    ]);
    expect(inside(four(5, 0, 0, 3))).toEqual([[0, 0, 100, 60]]);
    // Round corners: the band of one side reaches up them, and the far ones are not in it.
    expect(inside(four(0, 0, 8, 0), [10, 10, 10, 10])).toEqual([[0, 50, 100, 60]]);
    expect(inside(four(0, 0, 8, 0), [10, 10, 0, 10])).toEqual([[0, 50, 100, 60]]);
    expect(inside(four(5, 0, 8, 0), [10, 10, 10, 10])).toEqual([
      [0, 50, 100, 60],
      [0, 0, 100, 10],
    ]);
  });

  it('ends where an arc of the far corner is cut short by the inset', () => {
    const band = strokeBand(size, [60, 0, 0, 0], sided(four(0, 0, 2, 0), { align: 'inside' }))!;
    const ys = band.points.filter((_, i) => i % 2 === 1);
    expect(contours(band)).toBe(1);
    expect(Math.min(...ys)).toBeCloseTo(58, 9);
  });

  it.each(['even', 'uneven'] as const)(
    'of one side stays at that side, for sizes with fractions and %s radii',
    (kind) => {
      const next = random(kind === 'even' ? 41 : 42);
      const tenths = (from: number, to: number) =>
        Math.round((from + next() * (to - from)) * 10) / 10;
      for (let seed = 0; seed < 4000; seed += 1) {
        const box = { width: tenths(20, 160), height: tenths(20, 160) };
        const radius = tenths(2, 9);
        const drawn = clampedRadii(
          kind === 'even'
            ? [radius, radius, radius, radius]
            : [tenths(0, 90), tenths(0, 90), tenths(0, 90), tenths(0, 90)],
          box.width,
          box.height,
        );
        const [tl, tr, br, bl] = drawn;
        const side = STROKE_SIDES[seed % 4]!;
        const width = tenths(1, 12);
        const stroke = sided(
          { ...four(0, 0, 0, 0), [side]: width },
          place(ALIGNS[Math.floor(next() * 3)]),
        );
        const { points: list } = strokeBand(box, drawn, stroke)!;
        const across = side === 'left' || side === 'right';
        const own = list.filter((_, i) => i % 2 === (across ? 0 : 1));
        // How far the band reaches from its side into the box: its inset, or up its corners.
        const depth = own.map((at) =>
          side === 'top' || side === 'left' ? at : (across ? box.width : box.height) - at,
        );
        const corners = { top: [tl, tr], right: [tr, br], bottom: [br, bl], left: [bl, tl] }[side];
        const most = Math.max(width, ...corners) + 1e-6;
        expect(Math.max(...depth), JSON.stringify({ box, drawn, stroke })).toBeLessThan(most);
      }
    },
  );

  it('is null for an empty box or a stroke without a width, and has no hole when none is left', () => {
    const stroke = sided(four(8, 2, 0, 4));
    expect(strokeBand({ width: 0, height: 60 }, SQUARE, stroke)).toBeNull();
    expect(strokeBand({ width: 100, height: 0 }, SQUARE, stroke)).toBeNull();
    expect(strokeBand(size, SQUARE, sided(four(1e-8, 0, 0, 0)))).toBeNull();
    expect(strokeBand(size, SQUARE, sided(four(0, 0, 0, 0)))).toBeNull();
    expect(contours(strokeBand(size, SQUARE, sided(four(8, 2, 1, 4))))).toBe(2);
    const wide = (sides: Stroke['sides']) => sided(sides, { align: 'inside' });
    expect(contours(strokeBand(size, SQUARE, wide(four(0, 70, 0, 40))))).toBe(1);
    expect(contours(strokeBand(size, SQUARE, wide(four(61, 0, 0, 0))))).toBe(1);
    // The shrunk box is 25 by 25 here, and the corner's arc leaves nothing of it.
    const square = { width: 100, height: 100 };
    const radii: CornerRadii = [100, 0, 0, 0];
    const cut = wide(four(5, 70, 70, 5));
    expect(contours(strokeBand(square, radii, cut))).toBe(1);
    expect(check(square, radii, cut, 3)).toBeGreaterThan(POINTS / 2);
  });

  const SIDES = {
    'one side of 0': four(8, 2, 0, 4),
    'two sides of 0': four(0, 6, 0, 9),
    'three sides of 0': four(0, 0, 7, 0),
    'four widths': four(12, 3, 5, 20),
    'wider than the box': four(10, 70, 4, 50),
    'past a centre and into the next quadrant': four(3, 1, 45, 8),
  } as const;
  const RADII: readonly CornerRadii[] = [SQUARE, [3, 3, 3, 3], [30, 30, 30, 30], [60, 0, 0, 0]];
  RADII.concat([[25, 5, 40, 0]]).forEach((radii, at) => {
    it.each(Object.entries(SIDES))(`agrees with G1, radii ${radii.join(' ')}, %s`, (_, sides) => {
      ALIGNS.forEach((align, seed) => {
        expect(check(size, radii, sided(sides, place(align)), 10 * at + seed + 1)).toBeGreaterThan(
          POINTS / 2,
        );
      });
    });
  });

  it.each([
    ['round', 4],
    ['bevel', 4],
    ['miter', 1.41],
    ['miter', 1.42],
  ] as const)('cuts a square corner by its join, %s with a limit of %f', (join, miterLimit) => {
    ALIGNS.forEach((align, seed) => {
      const stroke = sided(four(20, 8, 0, 14), { join, miterLimit, ...place(align) });
      check(size, SQUARE, stroke, seed + 1);
      check(size, [0, 12, 0, 0], stroke, seed + 5);
    });
    const corner = inGeometry(
      strokeBand(size, SQUARE, sided(four(20, 8, 0, 14), { join, miterLimit, align: 'outside' })),
    );
    // Near the tip, beyond the ellipse; between the ellipse and its chord.
    expect(corner([-13, -19]).evenodd).toBe(join === 'miter' && miterLimit > 1.415);
    expect(corner([-8, -11]).evenodd).toBe(join === 'round' || miterLimit === 1.42);
    // Beside a side of width 0 nothing is cut.
    expect(corner([107.9, 59.9]).evenodd).toBe(true);
    expect(corner([107.9, 60.1]).evenodd).toBe(false);
  });

  it.each([
    [[100, 0, 100, 0], four(0, 0, 50, 0)],
    [[100, 0, 0, 0], four(2, 60, 3, 1)],
    [[0, 80, 20, 80], four(0, 30, 4, 25)],
  ] as const)('holds where the arcs of opposite corners can cross, radii %j', (radii, sides) => {
    // Drawn radii always fit their sides.
    expect(clampedRadii(radii, 100, 100)).toEqual(radii);
    ALIGNS.forEach((align, seed) => {
      check({ width: 100, height: 100 }, radii, sided(sides, place(align)), seed + 1);
    });
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])('agrees with G1 on seeded boxes, seed %i', (seed) => {
    const next = random(1000 + seed);
    for (let round = 0; round < 3; round += 1) {
      const box = { width: 5 + next() * 120, height: 5 + next() * 120 };
      const wide = () => (next() < 0.25 ? 0 : next() ** 2 * 90);
      const radius = () => (next() < 0.25 ? 0 : next() * 130);
      const radii = clampedRadii([radius(), radius(), radius(), radius()], box.width, box.height);
      const stroke = sided(four(wide(), wide(), wide(), wide()), {
        join: (['round', 'bevel', 'miter'] as const)[Math.floor(next() * 3)]!,
        ...place(ALIGNS[Math.floor(next() * 3)]),
      });
      if (Object.values(strokeSideWidths(stroke)).every((width) => width === 0)) continue;
      check(box, radii, stroke, seed * 10 + round);
    }
  });

  const EVEN: readonly (readonly [Size, CornerRadii, number])[] = [
    [size, SQUARE, 10],
    [size, [4, 4, 4, 4], 10],
    [size, [30, 30, 30, 30], 12],
    [{ width: 200, height: 200 }, [100, 100, 100, 100], 30],
    [size, [25, 5, 40, 0], 14],
    [{ width: 100, height: 100 }, [100, 0, 0, 0], 20],
    [size, [0, 20, 0, 8], 70],
  ];
  const JOINS = ['round', 'bevel', 'miter'] as const;
  EVEN.forEach(([box, radii, width], seed) => {
    it.each(ALIGNS.flatMap((align) => JOINS.map((join) => ({ align, join }))))(
      `V167-G2 continues a stroke of ${width}, radii ${radii.join(' ')}, $align $join`,
      ({ align, join }) => {
        const stroke = sided(undefined, { width, join, ...place(align) });
        const today = evenBand(box, radii, stroke);
        const drawn = inGeometry(strokeBand(box, radii, stroke));
        const wrong: Point[] = [];
        let judged = 0;
        for (const point of points(box, width + 2, random(seed + 1))) {
          if (!clearOfEdge(today, point, EDGE)) continue;
          judged += 1;
          if (drawn(point).evenodd !== today(point)) wrong.push(point);
        }
        expect(wrong.slice(0, 3)).toEqual([]);
        expect(judged).toBeGreaterThan(POINTS / 2);
      },
    );
  });
});
