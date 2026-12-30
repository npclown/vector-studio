import type { Frame, ShapeRecipe } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { starExtension } from '../../packages/editor-core/src/index.js';
import { rounded } from '../../packages/editor-core/src/rounded-corners.js';
import { shapePath } from '../../packages/editor-core/src/shape-recipe.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { polygon } from '../support/v131-shapes.js';
import { segments } from '../support/v170-corners.js';
import {
  checkRounded,
  crossesItself,
  decide,
  flatten,
  roundedFixtures,
  shortest,
  type RoundedFixture,
  type Shape,
  type Vertex,
} from '../support/v170-rounded.js';

// V-170 unit U2 (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), criterion
// V170-A11: the rounding of P3, before and after the grids of a polygon and of a star.

const star = starExtension.nodeTypes![0]!;
const frameOf = (width: number, height: number): Frame => ({ x: 0, y: 0, width, height });
const starShape = (data: object, width: number, height: number): Shape =>
  star.toScene(data as never, frameOf(width, height));

/** Thousands of shapes, on a slow runner too (V-132). */
const LONG = { timeout: 30_000 };
const STAR_STEP = 2 ** -16;
const polygonStep = (width: number, height: number) => Math.max(width, height) * 2 ** -30;

/** G's points in the page units of the frame. */
const placed = (shape: ShapeRecipe, width: number, height: number): Shape => {
  const { verbs, points } = shapePath(shape, { width, height });
  return { verbs, points: points.map((value, i) => value * (i % 2 === 0 ? width : height)) };
};
const pairs = (points: readonly number[]): Vertex[] =>
  Array.from({ length: points.length / 2 }, (_, i) => ({
    x: points[2 * i]!,
    y: points[2 * i + 1]!,
  }));
const polygonVertices = (sides: number, width: number, height: number) =>
  pairs(placed(polygon(sides), width, height).points);
/** As `ext.star` computes them, before its grid. */
const starVertices = (points: number, ratio: number, width: number, height: number): Vertex[] =>
  Array.from({ length: 2 * points }, (_, i) => {
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const scale = i % 2 === 0 ? 1 : ratio;
    return {
      x: width / 2 + (Math.cos(angle) * width * scale) / 2,
      y: height / 2 + (Math.sin(angle) * height * scale) / 2,
    };
  });

/** Seeded sizes from 1 to 500 and radii from 1e-6 to 1e6, spread logarithmically. */
function draw(next: () => number) {
  const size = () => 500 ** next();
  const width = size();
  const height = next() < 0.3 ? width : size();
  return { width, height, radius: 10 ** (12 * next() - 6) };
}

describe('V170-A11 the outline before the grid', () => {
  it('has P3s arcs, tangent points, factor and shared points, in either vertex order', LONG, () => {
    const next = mulberry32(1711);
    const seen = { round: 0, sharp: 0, shared: 0, clamped: 0, free: 0 };
    for (let n = 0; n < 6000; n += 1) {
      const { width, height, radius } = draw(next);
      const isStar = n % 2 === 0;
      const count = 3 + Math.floor(next() * (isStar ? 30 : 10));
      const ratio = 0.02 + 0.96 * next();
      const vertices = isStar
        ? starVertices(count, ratio, width, height)
        : polygonVertices(count, width, height);
      const step = isStar ? STAR_STEP : polygonStep(width, height);
      const name = `${isStar ? `star ${ratio}` : 'polygon'} ${count}, ${width} x ${height}, ${radius}`;
      const held = checkRounded(rounded(vertices, radius, step), vertices, radius, step, name);
      const back = [...vertices].reverse();
      checkRounded(rounded(back, radius, step), back, radius, step, `${name} reversed`);
      seen.round += held.round;
      seen.sharp += vertices.length - held.round;
      seen.shared += held.shared;
      seen[held.factor < 1 ? 'clamped' : 'free'] += 1;
    }
    for (const [name, count] of Object.entries(seen)) expect(count, name).toBeGreaterThan(1000);
  });

  it('shares the vertex where an arc fills the side to a sharp corner', () => {
    // The inner corners of a 3-point star of the default ratio are straight.
    const vertices = starVertices(3, 0.5, 120, 120);
    const { angles, factor } = decide(vertices, 1e6, STAR_STEP);
    expect(angles.map((phi) => phi === null)).toEqual([false, true, false, true, false, true]);
    expect(factor).toBeLessThan(1);
    const outline = rounded(vertices, 1e6, STAR_STEP);
    expect(outline.verbs).toEqual(['move', ...Array.from({ length: 6 }, () => 'cubic'), 'close']);
    checkRounded(outline, vertices, 1e6, STAR_STEP, 'star 3');
    expect(outline.points.slice(0, 2)).toEqual([vertices[5]!.x, vertices[5]!.y]);
  });

  it('makes each corner of a square one cubic, at any size and radius', () => {
    for (const size of [1, 37.3, 100, 499.9]) {
      for (const radius of [size / 100, size / 7, size / 2, 1e6]) {
        const { verbs } = shapePath(polygon(4, { radius }), { width: size, height: size });
        const cubics = verbs.filter((verb) => verb === 'cubic');
        expect(cubics, `${size}, ${radius}`).toHaveLength(4);
      }
    }
  });

  it('leaves a degenerate vertex and a corner too small for the grid sharp', () => {
    const at = (...points: number[]) => pairs(points);
    // A vertex in the middle of a side, one twice, and one the outline turns back at.
    const [middle, twice, spike] = [
      at(0, 0, 50, 0, 100, 0, 100, 100, 0, 100),
      at(0, 0, 100, 0, 100, 0, 100, 100, 0, 100),
      at(0, 0, 100, 0, 150, 0, 100, 0, 100, 100, 0, 100),
    ];
    for (const vertices of [middle, twice, spike]) {
      const outline = rounded(vertices, 10, 1e-6);
      checkRounded(outline, vertices, 10, 1e-6, JSON.stringify(vertices));
      expect(outline.points.every(Number.isFinite)).toBe(true);
    }
    const sharp = (outline: Shape) => outline.verbs.every((verb) => verb !== 'cubic');
    expect(rounded(middle, 10, 1e-6).verbs.filter((verb) => verb === 'cubic')).toHaveLength(4);
    expect(rounded(twice, 10, 1e-6).verbs.filter((verb) => verb === 'cubic')).toHaveLength(3);
    const plain = { points: 5, innerRatio: 0.5 };
    expect(starShape({ ...plain, cornerRadius: 1e-6 }, 100, 100)).toEqual(
      starShape(plain, 100, 100),
    );
    const small = shapePath(polygon(5, { radius: 1e-8 }), { width: 100, height: 60 });
    expect(sharp(small)).toBe(true);
    expect(small).toEqual(shapePath(polygon(5)));
    for (const vertices of [middle, starVertices(5, 0.5, 100, 100)]) {
      expect(sharp(rounded(vertices, 1e-12, STAR_STEP))).toBe(true);
    }
  });

  it('stays a closed shape without a crossing at a radius of 1e6, a polygon inside its own', () => {
    for (const [width, height] of [
      [100, 100],
      [300, 40],
      [1, 7],
    ] as const) {
      for (let count = 3; count <= 32; count += count < 12 ? 1 : 5) {
        const at = `${count}, ${width} x ${height}`;
        const outline = placed(polygon(count, { radius: 1e6 }), width, height);
        const line = flatten(outline);
        expect(crossesItself(line), at).toBe(false);
        const vertices = polygonVertices(count, width, height);
        const step = polygonStep(width, height);
        for (const [x, y] of flatten(rounded(vertices, 1e6, step))) {
          vertices.forEach((a, i) => {
            const b = vertices[(i + 1) % count]!;
            const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
            const inside = cross / Math.hypot(b.x - a.x, b.y - a.y);
            if (inside < -1e-9) expect.fail(`${at}: ${x}, ${y} is outside by ${-inside}`);
          });
        }
        const rounder = starShape(
          { points: count, innerRatio: 0.5, cornerRadius: 1e6 },
          width,
          height,
        );
        expect(crossesItself(flatten(rounder)), `star ${at}`).toBe(false);
      }
    }
  });
});

describe('V170-A11 the outline on its grid', () => {
  const COUNT = 20_000;
  /** Every third one with a radius no side has room for. */
  const clamp = (n: number, radius: number, size: number) =>
    n % 3 === 0 ? size * (1 + radius) : radius;

  it('of 20,000 polygons has no piece below 4 steps, and mirrors bit for bit', LONG, () => {
    const next = mulberry32(1712);
    for (let n = 0; n < COUNT; n += 1) {
      const { width, height, radius: drawn } = draw(next);
      const radius = clamp(n, drawn, Math.max(width, height));
      const shape = polygon(3 + Math.floor(next() * 10), { radius });
      const size = { width, height };
      const made = shapePath(shape, size);
      const steps = shortest(placed(shape, width, height)) / polygonStep(width, height);
      if (steps < 4) expect.fail(`${JSON.stringify({ shape, size })}: ${steps} steps`);
      if (made.points.some((value) => !Number.isInteger(value * 2 ** 30))) {
        expect.fail(`${JSON.stringify({ shape, size })} is off its grid`);
      }
      if (n % 10 !== 0) continue;
      expect(shapePath(shape, size)).toEqual(made);
      const flipped = shapePath(
        { ...shape, flipX: true, flipY: n % 20 === 0 || undefined } as never,
        size,
      );
      const mirrored = made.points.map((value, i) =>
        i % 2 === 0 || n % 20 === 0 ? 1 - value : value,
      );
      expect(flipped.points).toEqual(mirrored);
    }
  });

  it('of 20,000 stars has no piece below 4 steps', LONG, () => {
    const next = mulberry32(1713);
    for (let n = 0; n < COUNT; n += 1) {
      const { width, height, radius } = draw(next);
      const data = {
        points: 3 + Math.floor(next() * 30),
        innerRatio: 0.02 + 0.96 * next(),
        cornerRadius: clamp(n, radius, Math.max(width, height)),
      };
      const made = starShape(data, width, height);
      const at = () => JSON.stringify({ ...data, width, height });
      const steps = shortest(made) / STAR_STEP;
      if (steps < 4) expect.fail(`${at()}: ${steps} steps`);
      if (made.points.some((value) => !Number.isInteger(value / STAR_STEP))) {
        expect.fail(`${at()} is off its grid`);
      }
    }
  });

  const outlineOf = ({ kind, count, width, height, radius }: RoundedFixture): Shape =>
    kind === 'polygon'
      ? placed(polygon(count, { radius }), width, height)
      : starShape({ points: count, innerRatio: 0.5, cornerRadius: radius }, width, height);

  it.each(roundedFixtures.map((fixture) => [fixture.name, fixture] as const))(
    'is the committed one of %s',
    (_, fixture) => {
      const { verbs, points } = outlineOf(fixture);
      expect(verbs).toEqual(fixture.verbs);
      expect(points).toHaveLength(fixture.points.length);
      points.forEach((value, i) => {
        expect(Math.abs(value - fixture.points[i]!), `${i}`).toBeLessThanOrEqual(1e-9);
      });
      expect(segments({ verbs, points }).length).toBeGreaterThan(5);
    },
  );
});
