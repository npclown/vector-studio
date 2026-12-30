import type { ScenePathGeometry, ScenePathVerb } from '@vector-studio/contracts';
import type { CornerRadii } from '@vector-studio/model';
import { rectangleOutline } from './projector.js';

// V-170 contract (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), section 4: the
// outline of a box whose round corners are smoothed. A change that moves a point by more than 1e-9
// alters every saved smoothed layer (V170-G6).

type Point = readonly [x: number, y: number];
type Four<T> = readonly [T, T, T, T];

/** G2: an own smoothing this near to 0 or 1 is 0 or 1. */
const NEAR = 1e-6;
/** G5: a side shorter than this part of the larger radius at its ends has no line. */
const NO_SIDE = 1e-9;

/** G2: where a corner leaves its two sides, from the box's corner point, and its own smoothing. */
type Reach = Readonly<{ p: number; s: number }>;

function reaches(
  width: number,
  height: number,
  [tl, tr, br, bl]: CornerRadii,
  smoothing: number,
): Four<Reach> {
  const top = Math.max(0, width - tl - tr);
  const right = Math.max(0, height - tr - br);
  const bottom = Math.max(0, width - bl - br);
  const left = Math.max(0, height - tl - bl);
  const reach = (r: number, a: number, b: number): Reach => {
    if (!(r > 0)) return { p: 0, s: 0 };
    const p = Math.min((1 + smoothing) * r, r + a / 2, r + b / 2);
    const s = p / r - 1;
    if (s < NEAR) return { p: r, s: 0 };
    return { p, s: s > 1 - NEAR ? 1 : s };
  };
  return [
    reach(tl, left, top),
    reach(tr, top, right),
    reach(br, right, bottom),
    reach(bl, bottom, left),
  ];
}

/**
 * Whether a `width × height` box with the drawn `radii` is smoothed: a corner has room for some of
 * `smoothing` (G2). A pill and a circle are not.
 */
export function smoothsBox(
  width: number,
  height: number,
  radii: CornerRadii,
  smoothing: number,
): boolean {
  return smoothing > 0 && reaches(width, height, radii, smoothing).some(({ s }) => s > 0);
}

const RADIAN = Math.PI / 180;

/**
 * G3: the cubics of one smooth corner, three points each. A point is its distance from the corner
 * point along the side the outline comes from, then along the side it goes on.
 */
function smoothCorner(r: number, { p, s }: Reach): Point[] {
  const theta = 90 * (1 - s) * RADIAN;
  const turn = 45 * s * RADIAN;
  const c = r * Math.tan(22.5 * s * RADIAN) * Math.cos(turn);
  const d = c * Math.tan(turn);
  const b = (p - Math.SQRT2 * r * Math.sin(theta / 2) - c - d) / 3;
  const a = 2 * b;
  const near = p - a - b;
  const from: Point = [near - c, d];
  const to: Point = [d, near - c];
  const points: Point[] = [[p - a, 0], [near, 0], from];
  if (s < 1) {
    const handle = (4 / 3) * Math.tan(theta / 4) * r;
    const [along, across] = [handle * Math.cos(turn), handle * Math.sin(turn)];
    points.push([from[0] - along, from[1] + across], [to[0] + across, to[1] - along], to);
  }
  points.push([0, near], [0, p - a], [0, p]);
  return points;
}

/**
 * The outline of a rectangle, frame or component of `width × height`, whose round corners are bent
 * more gently into their sides by `smoothing`, from 0 to 1 (V-170 contract, V170-G1). `radii` are the
 * radii as drawn, reduced to fit the box, from the top left clockwise. It is one closed subpath of
 * lines and cubics, clockwise on screen from the end of the top left corner. A corner without
 * room for smoothing is today's round one, and with no smoothed corner the outline is that of the
 * plain rounded rectangle.
 */
export function boxOutline(
  width: number,
  height: number,
  radii: CornerRadii,
  smoothing: number,
): ScenePathGeometry {
  const plain = rectangleOutline(width, height, radii);
  if (!smoothsBox(width, height, radii, smoothing)) return plain;
  const [tl, tr, br, bl] = reaches(width, height, radii, smoothing);
  // The plain corners' own points, so that one left as it is stays so to the last bit.
  const plainCorners: number[][] = [];
  let read = 0;
  for (const verb of plain.verbs) {
    const count = verb === 'close' ? 0 : verb === 'cubic' ? 6 : 2;
    if (verb === 'cubic') plainCorners.push(plain.points.slice(read, read + count));
    read += count;
  }
  const noSide = (length: number, r1: number, r2: number) => length < NO_SIDE * Math.max(r1, r2);
  const verbs: ScenePathVerb[] = ['move'];
  // The left side runs from the bottom left corner's end to a square top left corner by itself.
  const left = height - bl.p;
  const points: number[] = [tl.p, radii[0] === 0 && noSide(left, 0, radii[3]) ? left : 0];
  const corner = (
    r: number,
    reach: Reach,
    x: number,
    y: number,
    [inX, inY]: Point,
    [outX, outY]: Point,
  ) => {
    if (r === 0) return;
    const own = plainCorners.shift()!;
    if (reach.s === 0) {
      verbs.push('cubic');
      points.push(...own);
      return;
    }
    const placed = smoothCorner(r, reach);
    for (let i = 0; i < placed.length; i += 3) verbs.push('cubic');
    for (const [along, on] of placed) {
      points.push(x + inX * along + outX * on + 0, y + inY * along + outY * on + 0);
    }
  };
  const side = (length: number, r1: number, r2: number, x: number, y: number) => {
    if (noSide(length, r1, r2)) return;
    verbs.push('line');
    points.push(x, y);
  };
  const [rtl, rtr, rbr, rbl] = radii;
  side(width - tl.p - tr.p, rtl, rtr, width - tr.p, 0);
  corner(rtr, tr, width, 0, [-1, 0], [0, 1]);
  side(height - tr.p - br.p, rtr, rbr, width, height - br.p);
  corner(rbr, br, width, height, [0, -1], [-1, 0]);
  side(width - br.p - bl.p, rbr, rbl, bl.p, height);
  corner(rbl, bl, 0, height, [1, 0], [0, -1]);
  if (rtl > 0) side(height - bl.p - tl.p, rbl, rtl, 0, tl.p);
  corner(rtl, tl, 0, 0, [0, 1], [1, 0]);
  verbs.push('close');
  return { kind: 'path', verbs, points, fillRule: plain.fillRule };
}
