import type { PathVerb } from '@vector-studio/model';
import { expect } from 'vitest';
import FIXTURES from '../fixtures/v170/rounded-shapes.json' with { type: 'json' };
import { at as pointAt, segments, type Point, type Segment } from './v170-corners.js';

// V-170 contract (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), V170-P3 and
// criterion A11: which corners of a polygon are round and with what radius, written again from the
// words of P3 with the law of tangents of the two half angles, and what is asked of an outline.

export type Shape = Readonly<{ verbs: readonly PathVerb[]; points: readonly number[] }>;
export type Vertex = Readonly<{ x: number; y: number }>;
export type RoundedFixture = Shape &
  Readonly<{
    name: string;
    kind: 'polygon' | 'star';
    count: number;
    width: number;
    height: number;
    radius: number;
  }>;
/** The committed outlines, in page units, after their grids (V170-P3). */
export const roundedFixtures = FIXTURES as unknown as readonly RoundedFixture[];

const between = (a: Vertex, b: Vertex) => Math.hypot(b.x - a.x, b.y - a.y);
const wrap = <T>(list: readonly T[], i: number): T => list[(i + list.length) % list.length]!;

/** P3's procedure: the drawn radius, the factor, and each vertex's angle, null where it is sharp. */
export function decide(vertices: readonly Vertex[], radius: number, step: number) {
  const angles = vertices.map((at, i): number | null => {
    const [before, after] = [wrap(vertices, i - 1), wrap(vertices, i + 1)];
    if (between(before, at) === 0 || between(at, after) === 0) return null;
    const turned =
      Math.atan2(before.y - at.y, before.x - at.x) - Math.atan2(after.y - at.y, after.x - at.x);
    const whole = Math.abs(turned);
    const phi = whole > Math.PI ? 2 * Math.PI - whole : whole;
    const degrees = (phi * 180) / Math.PI;
    return degrees < 1e-9 || degrees > 180 - 1e-9 ? null : phi;
  });
  for (;;) {
    const tangent = (i: number) => {
      const phi = wrap(angles, i);
      return phi === null ? 0 : radius / Math.tan(phi / 2);
    };
    let factor = 1;
    vertices.forEach((from, i) => {
      const both = tangent(i) + tangent(i + 1);
      if (both > 0) factor = Math.min(factor, between(from, wrap(vertices, i + 1)) / both);
    });
    const drawn = factor * radius;
    const short = angles.map((phi) => {
      if (phi === null) return false;
      const arc = Math.PI - phi;
      return 2 * drawn * Math.sin(arc / cubics(phi) / 2) < 6 * step;
    });
    if (!short.includes(true)) return { angles, drawn, factor };
    short.forEach((is, i) => {
      if (is) angles[i] = null;
    });
  }
}

/** The cubics of the arc of a corner of `phi` radians. */
const cubics = (phi: number): number =>
  Math.max(1, Math.ceil((180 - (phi * 180) / Math.PI) / 90 - 1e-9));

/** The distance of `p` from the line through `a` and `b`. */
function offLine([x, y]: Point, a: Vertex, b: Vertex): number {
  return Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) / between(a, b);
}

const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Checks `outline`, the result of `rounded` before the grid, against P3; what it held. Plain
 * comparisons collect what is wrong, since an `expect` a sample would take minutes.
 */
export function checkRounded(
  outline: Shape,
  vertices: readonly Vertex[],
  radius: number,
  step: number,
  name: string,
): Readonly<{ round: number; shared: number; factor: number }> {
  const wrong: string[] = [];
  const ask = (holds: boolean, what: string) => {
    if (!holds) wrong.push(what);
  };
  const { angles, drawn, factor } = decide(vertices, radius, step);
  // The closing side is among the pieces when it has a length.
  const pieces = segments(outline);
  const start: Point = [outline.points[0]!, outline.points[1]!];
  let here = start;
  let read = 0;
  let shared = 0;
  const tangentPoint = (i: number, towards: number): Point => {
    const v = wrap(vertices, i);
    const other = wrap(vertices, towards);
    const phi = wrap(angles, i);
    const t = phi === null ? 0 : drawn / Math.tan(phi / 2) / between(v, other);
    return [v.x + t * (other.x - v.x), v.y + t * (other.y - v.y)];
  };
  const rest = (i: number) => {
    const reach = (k: number) => {
      const phi = wrap(angles, k);
      return phi === null ? 0 : drawn / Math.tan(phi / 2);
    };
    return between(wrap(vertices, i), wrap(vertices, i + 1)) - reach(i) - reach(i + 1);
  };
  const hasLine = (i: number) =>
    (wrap(angles, i) === null && wrap(angles, i + 1) === null) || rest(i) >= 6 * step;
  /** The point side i has where it is left (P3), or null when it has a line. */
  const sharedPoint = (i: number): Point | null => {
    if (hasLine(i)) return null;
    if (wrap(angles, i + 1) === null) return tangentPoint(i + 1, i);
    return tangentPoint(i, i + 1);
  };
  vertices.forEach((v, i) => {
    const phi = angles[i]!;
    const [before, after] = [wrap(vertices, i - 1), wrap(vertices, i + 1)];
    const enter = sharedPoint(i - 1) ?? tangentPoint(i, i - 1);
    const leave = sharedPoint(i) ?? tangentPoint(i, i + 1);
    ask(apart(here, enter) < 1e-9, `the outline reaches corner ${i}`);
    if (phi !== null) {
      ask(offLine(here, before, v) < 1e-9, `corner ${i} starts on its side`);
      const back = between(before, v);
      const on = between(v, after);
      const [ix, iy] = [
        (before.x - v.x) / back + (after.x - v.x) / on,
        (before.y - v.y) / back + (after.y - v.y) / on,
      ];
      const far = drawn / Math.sin(phi / 2) / Math.hypot(ix, iy);
      const centre: Point = [v.x + ix * far, v.y + iy * far];
      const own = pieces.slice(read, read + cubics(phi));
      read += own.length;
      ask(
        own.length === cubics(phi) && own.every(({ verb }) => verb === 'cubic'),
        `corner ${i} is ${cubics(phi)} cubics`,
      );
      if (own.length === 0) return;
      const room = 3e-4 * drawn + 6 * step + 1e-9;
      for (const piece of own) {
        for (let n = 0; n <= 8; n += 1) {
          const off = Math.abs(apart(pointAt(piece, n / 8), centre) - drawn);
          ask(off <= room, `corner ${i} is off its circle by ${off}`);
        }
      }
      const [first, last] = [own[0]!, own.at(-1)!];
      ask(offLine(first.points[1]!, before, v) < 1e-9, `corner ${i} leaves along its side`);
      ask(offLine(last.points[2]!, v, after) < 1e-9, `corner ${i} arrives along its side`);
      if (own.length === 2) {
        const [, , a, m] = own[0]!.points;
        const b = own[1]!.points[1]!;
        ask(
          offLine(a!, { x: m![0], y: m![1] }, { x: b[0], y: b[1] }) < 1e-9,
          `corner ${i} is smooth in its middle`,
        );
      }
      here = last.points.at(-1)!;
    }
    ask(apart(here, leave) < 1e-9, `the outline leaves corner ${i}`);
    if (!hasLine(i)) {
      shared += 1;
      return;
    }
    const line = pieces[read];
    // Two vertices on one place, or the end of the outline.
    if (between(v, after) === 0 && line?.verb !== 'line') return;
    read += 1;
    ask(line?.verb === 'line', `side ${i} has a line`);
    if (line !== undefined) here = line.points.at(-1)!;
  });
  ask(read === pieces.length, `${pieces.length - read} pieces are left`);
  ask(here[0] === start[0] && here[1] === start[1], 'the outline ends where it starts');
  ask(factor >= 1 || shared > 0 || angles.every((phi) => phi === null), 'a side has no line');
  if (wrong.length > 0) expect.fail(`${name}: ${wrong.slice(0, 5).join('; ')}`);
  return { round: angles.filter((phi) => phi !== null).length, shared, factor };
}

/** The chord of the shortest line or cubic. */
export const shortest = (outline: Shape): number =>
  Math.min(...segments(outline).map(({ points }) => apart(points[0]!, points.at(-1)!)));

/** The outline as a polyline of `steps` points a cubic. */
export const flatten = (outline: Shape, steps = 16): Point[] =>
  segments(outline).flatMap((piece: Segment) =>
    piece.verb === 'line'
      ? [piece.points[0]!]
      : Array.from({ length: steps }, (_, i) => pointAt(piece, i / steps)),
  );

/** Whether two sides of the closed polyline that are not neighbours cross. */
export function crossesItself(line: readonly Point[]): boolean {
  const side = (a: Point, b: Point, c: Point) =>
    Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < line.length; i += 1) {
    for (let j = i + 2; j < line.length; j += 1) {
      if (i === 0 && j === line.length - 1) continue;
      const [a, b, c, d] = [line[i]!, line[i + 1]!, line[j]!, wrap(line, j + 1)];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}
