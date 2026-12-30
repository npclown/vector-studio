import type { PathVerb } from '@vector-studio/model';

// V-170 contract (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), V170-P3: the
// one rounding behind a polygon's `radius` and a star's `cornerRadius`.

type Point = Readonly<{ x: number; y: number }>;

/** A closed outline whose points are not on a grid yet. */
export type RoundedOutline = Readonly<{
  verbs: readonly PathVerb[];
  points: readonly number[];
}>;

/** The shortest piece before the grid, in grid steps, so that 4 remain after it. */
const LEAST_STEPS = 6;
/** How near to a straight angle or a full turn back a corner stays as it is: 1e-9 degrees. */
const STRAIGHT = (1e-9 * Math.PI) / 180;

/** Corner i: the unit vectors along its two sides, its tangent length by radius, and its cubics. */
type Corner = Readonly<{
  /** Towards the vertex before and the vertex after. */
  back: Point;
  on: Point;
  /** The tangent length of a radius of 1. */
  reach: number;
  /** The arc's cubics, one or two, and the angle of each in radians. */
  count: number;
  angle: number;
}>;

const along = (from: Point, direction: Point, length: number): Point => ({
  x: from.x + length * direction.x,
  y: from.y + length * direction.y,
});

/** The corner between the sides from `at` to `before` and to `after`; null where it stays sharp. */
function cornerAt(before: Point, at: Point, after: Point): Corner | null {
  const a = Math.hypot(before.x - at.x, before.y - at.y);
  const b = Math.hypot(after.x - at.x, after.y - at.y);
  if (a === 0 || b === 0) return null;
  const back = { x: (before.x - at.x) / a, y: (before.y - at.y) / a };
  const on = { x: (after.x - at.x) / b, y: (after.y - at.y) / b };
  const phi = Math.atan2(Math.abs(back.x * on.y - back.y * on.x), back.x * on.x + back.y * on.y);
  if (phi <= STRAIGHT || phi >= Math.PI - STRAIGHT) return null;
  const arc = Math.PI - phi;
  const count = Math.max(1, Math.ceil(arc / (Math.PI / 2) - 1e-9));
  return { back, on, reach: 1 / Math.tan(phi / 2), count, angle: arc / count };
}

/**
 * The closed polygon of `vertices`, in page units, with every corner the arc of `radius`, made
 * smaller by one factor for the whole shape where a side has no room (V170-P3). `gridStep` is the
 * step of the grid the caller puts the points on: a corner or a rest of a side too short for it is
 * left out here, before that. Starts at the first vertex's tangent point on the side that comes
 * from the last vertex.
 */
export function rounded(
  vertices: readonly Point[],
  radius: number,
  gridStep: number,
): RoundedOutline {
  const count = vertices.length;
  const next = (i: number) => (i + 1) % count;
  const least = LEAST_STEPS * gridStep;
  const lengths = vertices.map((from, i) => {
    const to = vertices[next(i)]!;
    return Math.hypot(to.x - from.x, to.y - from.y);
  });
  const corners = vertices.map((at, i) =>
    cornerAt(vertices[(i + count - 1) % count]!, at, vertices[next(i)]!),
  );
  const reach = (i: number) => corners[i]?.reach ?? 0;
  // The factor and the corners too small for the grid, until no corner drops.
  let drawn = radius;
  for (let dropped = true; dropped;) {
    drawn = radius;
    lengths.forEach((length, i) => {
      const both = reach(i) + reach(next(i));
      if (both > 0) drawn = Math.min(drawn, length / both);
    });
    dropped = false;
    corners.forEach((corner, i) => {
      if (corner === null || 2 * drawn * Math.sin(corner.angle / 2) >= least) return;
      corners[i] = null;
      dropped = true;
    });
  }

  // Where the outline reaches and leaves each vertex, and whether a line is left between two.
  const enters: Point[] = [];
  const leaves: Point[] = [];
  const lines: boolean[] = [];
  vertices.forEach((from, i) => {
    const j = next(i);
    const to = vertices[j]!;
    const [first, second] = [corners[i] ?? null, corners[j] ?? null];
    leaves[i] = first === null ? from : along(from, first.on, drawn * first.reach);
    enters[j] = second === null ? to : along(to, second.back, drawn * second.reach);
    lines[i] =
      (first === null && second === null) || lengths[i]! - drawn * (reach(i) + reach(j)) >= least;
    if (lines[i]) return;
    // One shared point: the sharp end, or else the end of the first arc.
    if (second === null) leaves[i] = to;
    else enters[j] = leaves[i]!;
  });

  const verbs: PathVerb[] = ['move'];
  const points: number[] = [enters[0]!.x, enters[0]!.y];
  const cubic = (...at: readonly Point[]) => {
    verbs.push('cubic');
    for (const { x, y } of at) points.push(x, y);
  };
  corners.forEach((corner, i) => {
    if (corner !== null) {
      const { back, on, count: pieces, angle } = corner;
      const handle = (4 / 3) * Math.tan(angle / 4) * drawn;
      const [start, end] = [enters[i]!, leaves[i]!];
      const [first, last] = [along(start, back, -handle), along(end, on, -handle)];
      if (pieces === 1) cubic(first, last, end);
      else {
        // The middle of the arc, on the line that halves the corner.
        const sum = Math.hypot(back.x + on.x, back.y + on.y);
        const inward = { x: (back.x + on.x) / sum, y: (back.y + on.y) / sum };
        const half = Math.hypot(1, corner.reach);
        const middle = along(vertices[i]!, inward, drawn * (half - 1));
        const turn = Math.sign(back.x * on.y - back.y * on.x);
        const tangent = { x: -turn * inward.y, y: turn * inward.x };
        cubic(first, along(middle, tangent, -handle), middle);
        cubic(along(middle, tangent, handle), last, end);
      }
    }
    // The last side is the closing one.
    if (!lines[i] || i === count - 1) return;
    verbs.push('line');
    points.push(enters[i + 1]!.x, enters[i + 1]!.y);
  });
  verbs.push('close');
  return { verbs, points };
}
