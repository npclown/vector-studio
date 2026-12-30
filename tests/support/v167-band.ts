import type { ScenePathGeometry } from '@vector-studio/contracts';
import type { CornerRadii, Stroke, StrokeSides } from '@vector-studio/model';

// V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), section 4: point tests written
// from the words of G1 and of V71-G1, with ideal arcs, against which `strokeBand` is held.

export type Point = readonly [x: number, y: number];
export type Size = Readonly<{ width: number; height: number }>;
export const BLACK = { r: 0, g: 0, b: 0, a: 1 };

/** A solid stroke with these own widths, `width` for the others. */
export const sided = (sides: StrokeSides | undefined, more: Partial<Stroke> = {}): Stroke => ({
  ...{ color: BLACK, width: 4, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
  ...more,
  ...(sides === undefined ? {} : { sides }),
});
/** The own widths of the four sides, in the order of CSS. */
export const four = (top: number, right: number, bottom: number, left: number): StrokeSides => ({
  ...{ top, right, bottom, left },
});

/** Repeatable numbers of 0 or more and under 1. */
export function random(seed: number): () => number {
  let state = (seed * 2_654_435_761) >>> 0 || 1;
  return () => {
    state = (state ^ (state << 13)) >>> 0;
    state ^= state >>> 17;
    state = (state ^ (state << 5)) >>> 0;
    return state / 2 ** 32;
  };
}

type Corner = Readonly<{
  /** The kept centre. */
  cx: number;
  cy: number;
  r: number;
  /** Towards the corner. */
  sx: -1 | 1;
  sy: -1 | 1;
  /** The widths of the corner's vertical and horizontal side. */
  across: number;
  down: number;
}>;

/** G1's outer and inner regions of `stroke` on a box with drawn `radii`, as point tests. */
export function regions({ width, height }: Size, radii: CornerRadii, stroke: Stroke) {
  const own = (side: keyof StrokeSides) => stroke.sides?.[side] ?? stroke.width;
  const [top, right, bottom, left] = [own('top'), own('right'), own('bottom'), own('left')];
  const share = stroke.align === 'outside' ? 1 : stroke.align === 'inside' ? 0 : 0.5;
  const [tl, tr, br, bl] = radii;
  const corners: readonly Corner[] = [
    { cx: tl, cy: tl, r: tl, sx: -1, sy: -1, across: left, down: top },
    { cx: width - tr, cy: tr, r: tr, sx: 1, sy: -1, across: right, down: top },
    { cx: width - br, cy: height - br, r: br, sx: 1, sy: 1, across: right, down: bottom },
    { cx: bl, cy: height - bl, r: bl, sx: -1, sy: 1, across: left, down: bottom },
  ];
  const region = (reach: number, cut: (corner: Corner, u: number, v: number) => boolean) =>
    function inside([x, y]: Point): boolean {
      if (x < 0 - left * reach || x > width + right * reach) return false;
      if (y < 0 - top * reach || y > height + bottom * reach) return false;
      return corners.every((corner) => {
        const u = (x - corner.cx) * corner.sx;
        const v = (y - corner.cy) * corner.sy;
        return !(u > 0 && v > 0) || !cut(corner, u, v);
      });
    };
  const beyond = (u: number, v: number, a: number, b: number) =>
    a <= 0 || b <= 0 || (u / a) ** 2 + (v / b) ** 2 > 1;
  const outer = region(share, ({ r, across, down }, u, v) => {
    const a = r + across * share;
    const b = r + down * share;
    if (r > 0) return beyond(u, v, a, b);
    if (across * share === 0 || down * share === 0) return false;
    if (stroke.join === 'round') return beyond(u, v, a, b);
    return (stroke.join === 'bevel' || stroke.miterLimit < Math.SQRT2) && u / a + v / b > 1;
  });
  const inner = region(share - 1, ({ r, across, down }, u, v) =>
    beyond(u, v, r - across * (1 - share), r - down * (1 - share)),
  );
  /**
   * Whether a point is outside the outer region at a rounded corner where the band thins out to
   * nothing, between a side with a width and one without. There the outer and the inner edge lie
   * closer together than any sampling of the band can see.
   */
  const pastTip = (point: Point): boolean =>
    !outer(point) &&
    corners.some(
      ({ cx, cy, r, sx, sy, across, down }) =>
        r > 0 &&
        (across === 0) !== (down === 0) &&
        (point[0] - cx) * sx > 0 &&
        (point[1] - cy) * sy > 0,
    );
  return { outer, inner, pastTip, band: (point: Point) => outer(point) && !inner(point) };
}

/** Whether a point is in the box with the ideal arcs of `radii`. */
export function inShape({ width, height }: Size, radii: CornerRadii): (point: Point) => boolean {
  const { outer } = regions({ width, height }, radii, sided(undefined, { width: 0 }));
  return outer;
}

/** V71-G1's region of a stroke of one width: every point near enough the outline, and its joins. */
export function evenBand(size: Size, radii: CornerRadii, stroke: Stroke) {
  const { width, height } = size;
  const within = inShape(size, radii);
  const [tl, tr, br, bl] = radii;
  const lines: readonly (readonly [Point, Point])[] = [
    [
      [tl, 0],
      [width - tr, 0],
    ],
    [
      [width, tr],
      [width, height - br],
    ],
    [
      [width - br, height],
      [bl, height],
    ],
    [
      [0, height - bl],
      [0, tl],
    ],
  ];
  const arcs = [
    [tl, tl, tl, -1, -1],
    [width - tr, tr, tr, 1, -1],
    [width - br, height - br, br, 1, 1],
    [bl, height - bl, bl, -1, 1],
  ] as const;
  const distance = ([x, y]: Point): number => {
    const near = lines.map(([[ax, ay], [bx, by]]) => {
      const length = (bx - ax) ** 2 + (by - ay) ** 2;
      const t =
        length === 0
          ? 0
          : Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length));
      return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
    });
    for (const [cx, cy, r, sx, sy] of arcs) {
      // The ends of the arc are ends of the lines.
      if (r > 0 && (x - cx) * sx >= 0 && (y - cy) * sy >= 0) {
        near.push(Math.abs(Math.hypot(x - cx, y - cy) - r));
      }
    }
    return Math.min(...near);
  };
  const reach = stroke.align === undefined ? stroke.width / 2 : stroke.width;
  return (point: Point): boolean => {
    if (within(point)) return stroke.align !== 'outside' && distance(point) <= reach;
    if (stroke.align === 'inside') return false;
    for (const [cx, cy, r, sx, sy] of arcs) {
      const u = (point[0] - cx) * sx;
      const v = (point[1] - cy) * sy;
      if (r > 0 || u <= 0 || v <= 0 || stroke.join === 'round') continue;
      if (stroke.join === 'bevel' || stroke.miterLimit < Math.SQRT2) return u + v <= reach;
      return u <= reach && v <= reach;
    }
    return distance(point) <= reach;
  };
}

/** The contours of `geometry` as polylines, a curve as 48 lines. */
function polylines({ verbs, points }: ScenePathGeometry): readonly (readonly Point[])[] {
  const lines: Point[][] = [];
  let at = 0;
  const next = (): Point => [points[at++]!, points[at++]!];
  for (const verb of verbs) {
    if (verb === 'move') lines.push([next()]);
    else if (verb === 'line') lines.at(-1)!.push(next());
    else if (verb === 'cubic') {
      const line = lines.at(-1)!;
      const [p0, p1, p2, p3] = [line.at(-1)!, next(), next(), next()];
      for (let i = 1; i <= 48; i += 1) {
        const t = i / 48;
        const s = 1 - t;
        const one = (axis: 0 | 1) =>
          s ** 3 * p0[axis] +
          3 * s * s * t * p1[axis] +
          3 * s * t * t * p2[axis] +
          t ** 3 * p3[axis];
        line.push([one(0), one(1)]);
      }
    } else if (verb !== 'close') throw new Error(verb);
  }
  if (at !== points.length) throw new Error('points left over');
  return lines;
}

/** Whether a point is in `geometry`, under either fill rule. */
export function inGeometry(geometry: ScenePathGeometry | null) {
  const lines = geometry === null ? [] : polylines(geometry);
  return ([x, y]: Point): Readonly<{ evenodd: boolean; nonzero: boolean }> => {
    let crossings = 0;
    let winding = 0;
    for (const line of lines) {
      let [px, py] = line.at(-1)!;
      for (const [qx, qy] of line) {
        if (py > y !== qy > y && x < px + ((y - py) / (qy - py)) * (qx - px)) {
          crossings += 1;
          winding += qy > py ? 1 : -1;
        }
        [px, py] = [qx, qy];
      }
    }
    return { evenodd: crossings % 2 === 1, nonzero: winding !== 0 };
  };
}

/** Whether `test` gives one answer for `point` and all around it at `reach`. */
export function clearOfEdge(
  test: (point: Point) => boolean,
  [x, y]: Point,
  reach: number,
): boolean {
  const here = test([x, y]);
  for (let i = 0; i < 12; i += 1) {
    const angle = (i * Math.PI) / 6;
    if (test([x + reach * Math.cos(angle), y + reach * Math.sin(angle)]) !== here) return false;
  }
  return true;
}
