import type { ScenePathGeometry } from '@vector-studio/contracts';
import type { CornerRadii } from '@vector-studio/model';
import FIXTURES from '../fixtures/v170/box-outlines.json' with { type: 'json' };

// V-170 contract (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), section 4: the
// outline of a smoothed box written again from the words of G2, G3 and G5, against which
// `boxOutline` is held, and what the tests read from an outline.

export type Point = readonly [x: number, y: number];
/** A box with drawn radii and a smoothing. */
export type Box = Readonly<{
  width: number;
  height: number;
  radii: CornerRadii;
  smoothing: number;
}>;
export type Fixture = Box & Readonly<{ name: string; verbs: string[]; points: number[] }>;
/** The committed outlines (V170-G6). */
export const fixtures = FIXTURES as unknown as readonly Fixture[];

/** G2: the reach and the own smoothing of the four corners, from the top left clockwise. */
export function reachOf({ width, height, radii, smoothing }: Box) {
  const free = (length: number, a: number, b: number) =>
    Math.max(0, length - radii[a]! - radii[b]!);
  const sides = [free(width, 0, 1), free(height, 1, 2), free(width, 2, 3), free(height, 3, 0)];
  return radii.map((r, i) => {
    if (r === 0) return { p: 0, s: 0 };
    const p = Math.min((1 + smoothing) * r, r + sides[i]! / 2, r + sides[(i + 3) % 4]! / 2);
    const s = p / r - 1;
    return { p, s: s < 1e-6 ? 0 : s > 1 - 1e-6 ? 1 : s };
  });
}

const degrees = (angle: number) => (angle * Math.PI) / 180;

/** G3, for the top right corner: `x` to the left from the corner point, `y` down. */
export function smoothTopRight(r: number, p: number, s: number): Point[][] {
  const theta = 90 * (1 - s);
  const L = Math.SQRT2 * r * Math.sin(degrees(theta / 2));
  const c = r * Math.tan(degrees(22.5 * s)) * Math.cos(degrees(45 * s));
  const d = c * Math.tan(degrees(45 * s));
  const b = (p - L - c - d) / 3;
  const a = 2 * b;
  const A: Point = [p - a - b - c, d];
  const B: Point = [d, p - a - b - c];
  const handle = (4 / 3) * Math.tan(degrees(theta / 4)) * r;
  // The tangent of the circle about (r, r), towards B.
  const along = ([x, y]: Point): Point => [(y - r) / r, (r - x) / r];
  const [ta, tb] = [along(A), along(B)];
  const pieces: Point[][] = [[[p, 0], [p - a, 0], [p - a - b, 0], A]];
  if (s < 1) {
    pieces.push([
      ...[A, [A[0] + ta[0] * handle, A[1] + ta[1] * handle] as Point],
      ...[[B[0] - tb[0] * handle, B[1] - tb[1] * handle] as Point, B],
    ]);
  }
  pieces.push([s < 1 ? B : A, [0, p - a - b], [0, p - a], [0, p]]);
  return pieces;
}

export type Segment = Readonly<{ verb: 'line' | 'cubic'; points: readonly Point[] }>;

/** The pieces of an outline of one subpath, the closing side last when it has a length. */
export function segments({ verbs, points }: Pick<ScenePathGeometry, 'verbs' | 'points'>) {
  const out: Segment[] = [];
  const start: Point = [points[0]!, points[1]!];
  let from = start;
  let read = 2;
  verbs.forEach((verb, i) => {
    if (i === 0 ? verb !== 'move' : verb === 'move') throw new Error('not one subpath');
    if (verb !== 'line' && verb !== 'cubic') return;
    const piece: Point[] = [from];
    for (let n = verb === 'line' ? 1 : 3; n > 0; n -= 1) {
      piece.push([points[read]!, points[read + 1]!]);
      read += 2;
    }
    out.push({ verb, points: piece });
    from = piece.at(-1)!;
  });
  if (verbs.at(-1) !== 'close' || read !== points.length) throw new Error('not closed');
  if (from[0] !== start[0] || from[1] !== start[1])
    out.push({ verb: 'line', points: [from, start] });
  return out;
}

export const at = ({ points }: Segment, t: number): Point => {
  const s = 1 - t;
  const [p, q, u, v] = points;
  if (u === undefined || v === undefined) {
    return [p![0] * s + q![0] * t, p![1] * s + q![1] * t];
  }
  const one = (axis: 0 | 1) =>
    s ** 3 * p![axis] + 3 * s * s * t * q![axis] + 3 * s * t * t * u[axis] + t ** 3 * v[axis];
  return [one(0), one(1)];
};

/** The radius of today's round corner of radius 1 in the direction `(x, y)` from its centre. */
export function plainReach(x: number, y: number): number {
  const angle = Math.atan2(Math.max(y, 0), Math.max(x, 0));
  const k = (4 / 3) * Math.tan(Math.PI / 8);
  const arc: Segment = {
    verb: 'cubic',
    points: [
      [1, 0],
      [1, k],
      [k, 1],
      [0, 1],
    ],
  };
  let [low, high] = [0, 1];
  for (let i = 0; i < 40; i += 1) {
    const middle = (low + high) / 2;
    const [px, py] = at(arc, middle);
    if (Math.atan2(py, px) < angle) low = middle;
    else high = middle;
  }
  const [px, py] = at(arc, low);
  return Math.hypot(px, py);
}

/** How far a point lies inside today's rounded outline; below 0 outside it. */
export function insidePlain({ width, height, radii }: Box, [x, y]: Point): number {
  let least = Math.min(x, y, width - x, height - y);
  radii.forEach((r, i) => {
    const u = r - (i === 1 || i === 2 ? width - x : x);
    const v = r - (i >= 2 ? height - y : y);
    if (r > 0 && u > 0 && v > 0) least = Math.min(least, r * plainReach(u, v) - Math.hypot(u, v));
  });
  return least;
}

/** Whether a point is inside the outline, by its crossings with fine lines. */
export function insideOutline(geometry: Pick<ScenePathGeometry, 'verbs' | 'points'>) {
  const lines: Point[] = [];
  for (const piece of segments(geometry)) {
    const steps = piece.verb === 'line' ? 1 : 64;
    for (let i = 0; i < steps; i += 1) lines.push(at(piece, i / steps));
  }
  const inside = ([x, y]: Point): boolean => {
    let odd = false;
    lines.forEach(([ax, ay], i) => {
      const [bx, by] = lines[(i + 1) % lines.length]!;
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) odd = !odd;
    });
    return odd;
  };
  const distance = ([x, y]: Point): number => {
    let least = Infinity;
    lines.forEach(([ax, ay], i) => {
      const [bx, by] = lines[(i + 1) % lines.length]!;
      const [dx, dy] = [bx - ax, by - ay];
      const length = dx * dx + dy * dy;
      const t = length === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / length;
      const n = Math.min(1, Math.max(0, t));
      least = Math.min(least, Math.hypot(x - ax - n * dx, y - ay - n * dy));
    });
    return least;
  };
  return { inside, distance };
}

/**
 * Where the top right corner of a smoothed box lies furthest inside today's: the point of the
 * smooth outline, today's point beyond it, and the point halfway, which lies in the gap (G4).
 */
export function gapOf(box: Box) {
  const { width, radii } = box;
  const { p, s } = reachOf(box)[1]!;
  const r = radii[1];
  let [gap, smooth]: [number, Point] = [0, [0, 0]];
  for (const points of smoothTopRight(r, p, s)) {
    for (let n = 0; n <= 100; n += 1) {
      const [x, y] = at({ verb: 'cubic', points }, n / 100);
      const depth = insidePlain(box, [width - x, y]);
      // The corner is alike on both sides; the one along the top is taken.
      if (y <= x && depth > gap) [gap, smooth] = [depth, [width - x, y]];
    }
  }
  // Away from the corner's centre, or straight up beside it.
  const [dx, dy] = [Math.max(0, smooth[0] - (width - r)), smooth[1] - r];
  const length = Math.hypot(dx, dy);
  const beyond = (by: number): Point => [
    smooth[0] + (dx / length) * by,
    smooth[1] + (dy / length) * by,
  ];
  return { gap, smooth, middle: beyond(gap / 2), plain: beyond(gap) };
}
