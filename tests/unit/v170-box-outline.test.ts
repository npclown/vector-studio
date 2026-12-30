import type { CornerRadii } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { boxOutline, smoothsBox } from '../../packages/editor-core/src/box-outline.js';
import { clampedRadii, rectangleOutline } from '../../packages/editor-core/src/projector.js';
import { random } from '../support/v167-band.js';
import {
  at,
  fixtures,
  insidePlain,
  reachOf,
  segments,
  smoothTopRight,
  type Box,
  type Point,
  type Segment,
} from '../support/v170-corners.js';

// V-170 contract (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), V170-A02: the
// outline of a smoothed box (section 4).

const outlineOf = ({ width, height, radii, smoothing }: Box) =>
  boxOutline(width, height, radii, smoothing);
const plainOf = ({ width, height, radii }: Box) => rectangleOutline(width, height, radii);
const even = (r: number): CornerRadii => [r, r, r, r];

/** Boxes of 1 to 500 with drawn radii: even, uneven, some square, some using a side up. */
function* boxes(count: number, seed: number): Generator<Box> {
  const next = random(seed);
  const size = () => 500 ** next();
  for (let i = 0; i < count; i += 1) {
    const [width, height] = [size(), size()];
    const most = Math.min(width, height) * (i % 3 === 0 ? 2 : 0.6);
    const radius = () => (next() < 0.15 ? 0 : next() * most);
    const stored: CornerRadii =
      i % 4 === 0 ? even(radius()) : [radius(), radius(), radius(), radius()];
    const smoothing = i % 5 === 0 ? 1 : next() || 0.5;
    yield { width, height, radii: clampedRadii(stored, width, height), smoothing };
  }
}

/**
 * The whole outline as sections 4's rules give it: `null` for a corner that is today's. The corner
 * pieces of G3 are for the top right; each other corner is its mirror image.
 */
function expected(box: Box): Segment[] {
  const { width, height, radii } = box;
  const reach = reachOf(box);
  const place: readonly ((point: Point) => Point)[] = [
    ([x, y]) => [x, y],
    ([x, y]) => [width - x, y],
    ([x, y]) => [width - x, height - y],
    ([x, y]) => [x, height - y],
  ];
  const today = segments(plainOf(box)).filter(({ verb }) => verb === 'cubic');
  // `rectangleOutline` starts after the top left corner, whose cubic is its last.
  const round = [1, 2, 3, 0].filter((i) => radii[i]! > 0);
  const corner = (i: number): Segment[] => {
    const { p, s } = reach[i]!;
    if (radii[i] === 0) return [];
    if (s === 0) return [today[round.indexOf(i)]!];
    const pieces = smoothTopRight(radii[i]!, p, s).map((piece) => piece.map(place[i]!));
    // Mirrored once, the corners at the top left and the bottom right run the other way.
    const ordered = i % 2 === 1 ? pieces : pieces.reverse().map((piece) => piece.reverse());
    return ordered.map((points) => ({ verb: 'cubic', points }));
  };
  const line = (a: number, b: number, from: Point, to: Point): Segment[] => {
    const length = (to[0] - from[0]) * [1, 0, -1, 0][a]! + (to[1] - from[1]) * [0, 1, 0, -1][a]!;
    return length < 1e-9 * Math.max(radii[a]!, radii[b]!)
      ? []
      : [{ verb: 'line', points: [from, to] }];
  };
  const [tl, tr, br, bl] = reach.map(({ p }) => p) as [number, number, number, number];
  return [
    ...line(0, 1, [tl, 0], [width - tr, 0]),
    ...corner(1),
    ...line(1, 2, [width, tr], [width, height - br]),
    ...corner(2),
    ...line(2, 3, [width - br, height], [bl, height]),
    ...corner(3),
    ...line(3, 0, [0, height - bl], [0, tl]),
    ...corner(0),
  ];
}

describe('V170-A02 without smoothing', () => {
  it('is today’s outline bit for bit at 0', () => {
    let round = 0;
    for (const box of boxes(2000, 1)) {
      const plain = plainOf(box);
      if (plain.verbs.includes('cubic')) round += 1;
      expect(outlineOf({ ...box, smoothing: 0 })).toStrictEqual(plain);
    }
    expect(round).toBeGreaterThan(1800);
  });

  it('is today’s for a pill, a circle and square corners at any smoothing', () => {
    for (const [width, height, r] of [
      [200, 60, 30],
      [60, 200, 30],
      [80, 80, 40],
      [33.3, 71.7, 33.3 / 2],
      [90, 50, 0],
    ] as const) {
      const box = { width, height, radii: clampedRadii(even(r), width, height), smoothing: 1 };
      expect(smoothsBox(width, height, box.radii, 1)).toBe(false);
      expect(outlineOf(box)).toStrictEqual(plainOf(box));
    }
  });

  it('keeps today’s cubic at a corner without room beside a smooth one', () => {
    // The left side is used up by its two corners; the right ones have room.
    const box = { width: 200, height: 60, radii: [30, 10, 10, 30], smoothing: 0.6 } as const;
    expect(reachOf(box).map(({ s }) => Math.round(s * 1e9) / 1e9)).toEqual([0, 0.6, 0.6, 0]);
    const cubics = segments(outlineOf(box)).filter(({ verb }) => verb === 'cubic');
    const today = segments(plainOf(box)).filter(({ verb }) => verb === 'cubic');
    expect(cubics).toHaveLength(3 + 3 + 1 + 1);
    expect(cubics.slice(6)).toStrictEqual(today.slice(2));
  });
});

describe('V170-A02 a smoothed box', () => {
  it('has the reach, the pieces and the sides of G2, G3 and G5', () => {
    let smooth = 0;
    let whole = 0;
    for (const box of boxes(4000, 2)) {
      const { width, height, radii, smoothing } = box;
      if (!smoothsBox(width, height, radii, smoothing)) continue;
      smooth += 1;
      const reach = reachOf(box);
      if (reach.some(({ s }) => s === 1)) whole += 1;
      // Neighbours never overlap on a side.
      const large = Math.max(width, height);
      reach.forEach(({ p }, i) => {
        const side = i % 2 === 0 ? width : height;
        expect(p + reach[(i + 1) % 4]!.p).toBeLessThanOrEqual(side + 1e-9 * large);
      });
      const found = segments(outlineOf(box));
      const wanted = expected(box);
      expect(found.map(({ verb }) => verb)).toEqual(wanted.map(({ verb }) => verb));
      let worst = 0;
      found.forEach(({ points }, i) =>
        points.forEach(([x, y], n) => {
          const [wx, wy] = wanted[i]!.points[n]!;
          worst = Math.max(worst, Math.abs(x - wx), Math.abs(y - wy));
        }),
      );
      expect(worst).toBeLessThan(1e-9 * large);
    }
    expect(smooth).toBeGreaterThan(2000);
    expect(whole).toBeGreaterThan(100);
  });

  it('leaves out the arc of an own smoothing that rounds to 1 (G2)', () => {
    const cubics = (width: number, smoothing: number) =>
      outlineOf({ width, height: 200, radii: even(50), smoothing }).verbs.filter(
        (verb) => verb === 'cubic',
      ).length;
    expect([cubics(200, 1 - 1e-7), cubics(200 - 1e-5, 1), cubics(200, 1 - 1e-5)]).toEqual([
      ...[8, 8, 12],
    ]);
  });

  it('meets with one tangent, lies in the plain outline, and leaves it by G4’s gap at most', () => {
    let widest = 0;
    let widestAt60 = 0;
    let [turn, deepest, backward] = [0, Infinity, 0];
    for (const box of boxes(1500, 3)) {
      const { width, height, radii } = box;
      for (const smoothing of [box.smoothing, 0.6]) {
        const drawn = { ...box, smoothing };
        if (!smoothsBox(width, height, radii, smoothing)) continue;
        const pieces = segments(outlineOf(drawn));
        pieces.forEach((piece, i) => {
          const after = pieces[(i + 1) % pieces.length]!;
          const [c, d] = piece.points.slice(-2) as [Point, Point];
          const [e, f] = after.points.slice(0, 2) as [Point, Point];
          const [ux, uy, vx, vy] = [d[0] - c[0], d[1] - c[1], f[0] - e[0], f[1] - e[1]];
          const [u, v] = [Math.hypot(ux, uy), Math.hypot(vx, vy)];
          // A square corner is no smooth joint, also where a round one uses up its side.
          const [nearX, nearY] = [Math.min(d[0], width - d[0]), Math.min(d[1], height - d[1])];
          if (Math.max(nearX, nearY) < 1e-9 * Math.max(width, height)) return;
          // The distance of either handle's end from the other piece's tangent line.
          const off = Math.abs(ux * vy - uy * vx) / Math.max(u, v);
          turn = Math.max(turn, off / Math.max(1, width, height));
          if (!(ux * vx + uy * vy > 0)) backward += 1;
        });
        const radius = Math.max(...radii);
        for (const piece of pieces.filter(({ verb }) => verb === 'cubic')) {
          for (let n = 0; n <= 16; n += 1) {
            const depth = insidePlain(drawn, at(piece, n / 16));
            deepest = Math.min(deepest, depth);
            // Only a corner of the largest radius is held against it.
            const near = nearestRadius(drawn, at(piece, 0.5));
            if (near !== radius) continue;
            widest = Math.max(widest, depth / near);
            if (smoothing <= 0.6) widestAt60 = Math.max(widestAt60, depth / near);
          }
        }
      }
    }
    expect(turn).toBeLessThan(1e-9);
    expect(backward).toBe(0);
    expect(deepest).toBeGreaterThan(-1e-9);
    expect(widest).toBeLessThanOrEqual(0.033);
    expect(widest).toBeGreaterThan(0.032);
    expect(widestAt60).toBeLessThanOrEqual(0.0126);
    expect(widestAt60).toBeGreaterThan(0.012);
  });

  it('has no short, reversed or noise piece over 20,000 boxes', () => {
    let smooth = 0;
    let noSide = 0;
    let shortest = Infinity;
    for (const box of boxes(20_000, 4)) {
      const { width, height, radii, smoothing } = box;
      expect(reachOf(box).every(({ s }) => s >= 0 && s <= 1)).toBe(true);
      if (!smoothsBox(width, height, radii, smoothing)) continue;
      smooth += 1;
      const pieces = segments(outlineOf(box));
      const lines = pieces.filter(({ verb }) => verb === 'line');
      if (lines.length < 4) noSide += 1;
      const forward: readonly Point[] = [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ];
      let side = 0;
      for (const { points } of lines) {
        const [from, to] = points as [Point, Point];
        const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
        // The sides come in order, each along its own way.
        const long = Math.max(Math.abs(dx), Math.abs(dy));
        while (side < 4 && dx * forward[side]![0] + dy * forward[side]![1] < long) side += 1;
        expect(side).toBeLessThan(4);
        const [dirX, dirY] = forward[side]!;
        expect(Math.abs(dx * dirY - dy * dirX)).toBeLessThan(1e-9 * Math.max(width, height));
        const larger = Math.max(radii[side]!, radii[(side + 1) % 4]!);
        expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(0.999e-9 * larger);
        side += 1;
      }
      for (const piece of pieces.filter(({ verb }) => verb === 'cubic')) {
        const [a, b] = [piece.points[0]!, piece.points[3]!];
        const r = nearestRadius(box, at(piece, 0.5));
        shortest = Math.min(shortest, Math.hypot(b[0] - a[0], b[1] - a[1]) / r);
      }
    }
    expect(smooth).toBeGreaterThan(10_000);
    expect(noSide).toBeGreaterThan(1000);
    expect(shortest).toBeGreaterThan(1e-6);
  });

  it('gives a mirrored box the mirrored outline', () => {
    const key = ([x, y]: Point) => [x, y] as const;
    for (const box of boxes(1000, 5)) {
      const { width, height, radii, smoothing } = box;
      if (!smoothsBox(width, height, radii, smoothing)) continue;
      const [tl, tr, br, bl] = radii;
      const flipped = { ...box, radii: [tr, tl, bl, br] as const };
      const upturned = { ...box, radii: [bl, br, tr, tl] as const };
      const own = segments(outlineOf(box)).flatMap(({ points }) => points.map(key));
      for (const [other, mirror] of [
        [flipped, ([x, y]: Point): Point => [width - x, y]],
        [upturned, ([x, y]: Point): Point => [x, height - y]],
      ] as const) {
        const points = segments(outlineOf(other)).flatMap((piece) => piece.points.map(mirror));
        expect(points).toHaveLength(own.length);
        let worst = 0;
        for (const [x, y] of points) {
          worst = Math.max(worst, Math.min(...own.map(([a, b]) => Math.hypot(a - x, b - y))));
        }
        expect(worst).toBeLessThan(1e-9 * Math.max(width, height));
      }
    }
  });
});

/** The drawn radius of the round corner of `box` that is nearest to `point`. */
function nearestRadius({ width, height, radii }: Box, [x, y]: Point): number {
  let [least, radius] = [Infinity, 0];
  radii.forEach((r, i) => {
    const far = Math.hypot(x - (i === 1 || i === 2 ? width : 0), y - (i >= 2 ? height : 0));
    if (r > 0 && far < least) [least, radius] = [far, r];
  });
  return radius;
}

describe('V170-A02 the committed outlines', () => {
  it('are the four of the contract', () => {
    expect(
      fixtures.map((box) => [box.width, box.height, box.radii, box.smoothing] as const),
    ).toEqual([
      [100, 64, [20, 20, 20, 20], 0.6],
      [160, 120, [0, 40, 24, 60], 0.6],
      [200, 200, [50, 50, 50, 50], 1],
      [100, 60, [20, 20, 20, 20], 0.6],
    ]);
    // The first has room for all of 0.6; the right and left sides of the last for half a radius.
    expect(reachOf(fixtures[0]!)[0]!.s).toBeCloseTo(0.6, 9);
    expect(reachOf(fixtures[2]!)[0]!.s).toBe(1);
    expect(reachOf(fixtures[3]!)[0]!.s).toBeCloseTo(0.5, 9);
  });

  it.each(fixtures.map((box) => [box.name, box] as const))('%s keeps its points', (_, box) => {
    const { verbs, points, fillRule } = outlineOf(box);
    expect(fillRule).toBe('nonzero');
    expect(verbs).toEqual(box.verbs);
    expect(points).toHaveLength(box.points.length);
    points.forEach((value, i) => expect(Math.abs(value - box.points[i]!)).toBeLessThan(1e-9));
  });
});
