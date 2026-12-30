import type { ScenePathGeometry, ScenePathVerb } from '@vector-studio/contracts';
import {
  strokeSideWidths,
  type CornerRadii,
  type Stroke,
  type StrokeSide,
} from '@vector-studio/model';
import { QUARTER_ARC_HANDLE } from './geometry.js';

// V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), section 4: the region of a stroke
// with a width for each side of a box. The projector, hit testing, bounds and "Outline stroke" all
// read it from here.

type Vec = Readonly<{ x: number; y: number }>;
/** A straight segment, or a cubic with its two handles. */
type Segment = Readonly<{ from: Vec; to: Vec; handles?: readonly [Vec, Vec] }>;
type Sides = Readonly<Record<StrokeSide, number>>;
type Box = Readonly<{ width: number; height: number }>;

/** How far the band reaches out of the box on each side, and into it (V167-G1). */
export function sideReach(
  stroke: Pick<Stroke, 'width' | 'sides' | 'align'>,
): Readonly<{ outset: Sides; inset: Sides }> {
  const widths = strokeSideWidths(stroke);
  const share = stroke.align === 'outside' ? 1 : stroke.align === 'inside' ? 0 : 0.5;
  const part = (k: number): Sides => ({
    top: widths.top * k,
    right: widths.right * k,
    bottom: widths.bottom * k,
    left: widths.left * k,
  });
  return { outset: part(share), inset: part(1 - share) };
}

/** The larger of `a` and `b` on each side. */
export const widerSides = (a: Sides, b: Sides): Sides => ({
  top: Math.max(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
  left: Math.max(a.left, b.left),
});

/** One contour of straight and cubic segments; a segment without length is left out. */
class Contour {
  readonly segments: Segment[] = [];
  private at: Vec;

  constructor(
    private readonly start: Vec,
    /** Points nearer than this are one point. */
    private readonly near: number,
  ) {
    this.at = start;
  }

  line(to: Vec): this {
    if (Math.abs(to.x - this.at.x) <= this.near && Math.abs(to.y - this.at.y) <= this.near) {
      return this;
    }
    this.segments.push({ from: this.at, to });
    this.at = to;
    return this;
  }

  cubic(c1: Vec, c2: Vec, to: Vec): this {
    this.segments.push({ from: this.at, to, handles: [c1, c2] });
    this.at = to;
    return this;
  }

  closed(): readonly Segment[] {
    this.line(this.start);
    return this.segments;
  }
}

const reversed = (segments: readonly Segment[]): readonly Segment[] =>
  [...segments]
    .reverse()
    .map(({ from, to, handles }) =>
      handles === undefined
        ? { from: to, to: from }
        : { from: to, to: from, handles: [handles[1], handles[0]] },
    );

function geometryOf(contours: readonly (readonly Segment[])[]): ScenePathGeometry {
  const verbs: ScenePathVerb[] = [];
  const points: number[] = [];
  const add = (...list: readonly Vec[]) => {
    for (const { x, y } of list) points.push(x + 0, y + 0);
  };
  for (const contour of contours) {
    verbs.push('move');
    add(contour[0]!.from);
    contour.forEach(({ to, handles }, index) => {
      if (handles !== undefined) {
        verbs.push('cubic');
        add(...handles, to);
      } else if (index < contour.length - 1) {
        // The last straight segment is the `close`.
        verbs.push('line');
        add(to);
      }
    });
    verbs.push('close');
  }
  return { kind: 'path', verbs, points, fillRule: 'evenodd' };
}

/** The box grown by the outsets, with its corners cut (G1's outer region), clockwise. */
function outerContour(
  { width, height }: Box,
  radii: CornerRadii,
  { top, right, bottom, left }: Sides,
  { join, miterLimit }: Pick<Stroke, 'join' | 'miterLimit'>,
  near: number,
): readonly Segment[] {
  const [tl, tr, br, bl] = radii;
  const k = QUARTER_ARC_HANDLE;
  const pointed = join === 'miter' && miterLimit >= Math.SQRT2;
  const contour = new Contour({ x: tl, y: 0 - top }, near);
  /**
   * The corner whose ellipse stands about `(cx, cy)` with the axes `rx` and `ry`, from the point
   * at `from` of it to that at `to`, both unit vectors.
   */
  const corner = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    radius: number,
    from: Vec,
    to: Vec,
  ) => {
    const point = (u: number, v: number): Vec => ({ x: cx + rx * u, y: cy + ry * v });
    // A square corner that nothing is cut of.
    if (radius === 0 && (pointed || rx === 0 || ry === 0)) {
      contour.line(point(from.x + to.x, from.y + to.y));
      return;
    }
    contour.line(point(from.x, from.y));
    const end = point(to.x, to.y);
    if (radius > 0 || join === 'round') {
      contour.cubic(
        point(from.x + k * to.x, from.y + k * to.y),
        point(to.x + k * from.x, to.y + k * from.y),
        end,
      );
      return;
    }
    contour.line(end);
  };
  const up = { x: 0, y: -1 };
  const east = { x: 1, y: 0 };
  const down = { x: 0, y: 1 };
  const west = { x: -1, y: 0 };
  corner(width - tr, tr, tr + right, tr + top, tr, up, east);
  corner(width - br, height - br, br + right, br + bottom, br, east, down);
  corner(bl, height - bl, bl + left, bl + bottom, bl, down, west);
  corner(tl, tl, tl + left, tl + top, tl, west, up);
  return contour.closed();
}

/**
 * A quarter ellipse of the inner outline about `(cx, cy)` with the axes `rx` and `ry`, towards the
 * side `sx` (-1 left, 1 right) and `sy` (-1 up, 1 down), as the cubic `QUARTER_ARC_HANDLE` gives.
 */
class Arc {
  constructor(
    private readonly cx: number,
    private readonly cy: number,
    private readonly rx: number,
    private readonly ry: number,
    private readonly sx: number,
    private readonly sy: number,
  ) {}

  /** Whether a point at `x` has this corner's quadrant above or below it. */
  spans(x: number): boolean {
    return (x - this.cx) * this.sx > 0;
  }

  /** The parameter of the arc's point at `x`: 0 on the vertical side, 1 above the centre. */
  private parameter(x: number): number {
    const target = Math.min(1, Math.max(0, ((x - this.cx) * this.sx) / this.rx));
    // An end of the arc, also where its place was rounded: beside an end the abscissa hardly moves,
    // so the search below would stop well short of it.
    if (target > 1 - 1e-12) return 0;
    if (target < 1e-12) return 1;
    let low = 0;
    let high = 1;
    // The unit arc's abscissa falls from 1 to 0.
    for (let i = 0; i < 60; i += 1) {
      const middle = (low + high) / 2;
      if (unitCosine(middle) > target) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  }

  y(x: number): number {
    return this.cy + this.sy * this.ry * unitCosine(1 - this.parameter(x));
  }

  /** Adds the part of the arc from `x0` to `x1`, `x0` where the contour is or a line away. */
  add(contour: Contour, x0: number, x1: number): void {
    const t0 = this.parameter(x0);
    const t1 = this.parameter(x1);
    // The arc's points and handles at t0 and t1, by its derivative there.
    const at = (t: number): Vec => ({
      x: this.cx + this.sx * this.rx * unitCosine(t),
      y: this.cy + this.sy * this.ry * unitCosine(1 - t),
    });
    const third = (t1 - t0) / 3;
    const handle = (t: number, step: number): Vec => {
      const p = at(t);
      return {
        x: p.x + this.sx * this.rx * unitSlope(t) * step,
        y: p.y - this.sy * this.ry * unitSlope(1 - t) * step,
      };
    };
    contour.line(at(t0));
    if (t0 !== t1) contour.cubic(handle(t0, third), handle(t1, 0 - third), at(t1));
  }
}

/** The abscissa of the unit quarter arc `(1, 0), (1, k), (k, 1), (0, 1)`; its ordinate at 1 - t. */
function unitCosine(t: number): number {
  const u = 1 - t;
  return u * u * u + 3 * u * u * t + 3 * u * t * t * QUARTER_ARC_HANDLE;
}

/** The derivative of `unitCosine`. */
function unitSlope(t: number): number {
  const u = 1 - t;
  return 3 * (2 * u * t * (QUARTER_ARC_HANDLE - 1) - t * t * QUARTER_ARC_HANDLE);
}

/**
 * The box shrunk by the insets, with its corners cut (G1's inner region), clockwise, or null when
 * nothing of it is left. It is the region between a convex upper edge and a concave lower one, so
 * where the two meet inside the shrunk box, the arcs end there: an ellipse can reach past the far
 * sides of the shrunk box, and those of opposite corners can cross in it.
 */
function innerContour(
  { width, height }: Box,
  radii: CornerRadii,
  inset: Sides,
  near: number,
): readonly Segment[] | null {
  const left = inset.left;
  const right = width - inset.right;
  const top = inset.top;
  const bottom = height - inset.bottom;
  if (!(right - left > near && bottom - top > near)) return null;
  const [tl, tr, br, bl] = radii;
  const arc = (cx: number, cy: number, rx: number, ry: number, sx: number, sy: number) =>
    rx > near && ry > near ? new Arc(cx, cy, rx, ry, sx, sy) : null;
  const upperLeft = arc(tl, tl, tl - inset.left, tl - inset.top, -1, -1);
  const upperRight = arc(width - tr, tr, tr - inset.right, tr - inset.top, 1, -1);
  const lowerRight = arc(width - br, height - br, br - inset.right, br - inset.bottom, 1, 1);
  const lowerLeft = arc(bl, height - bl, bl - inset.left, bl - inset.bottom, -1, 1);
  const upper = (x: number): number => {
    if (upperLeft?.spans(x) === true) return upperLeft.y(x);
    return upperRight?.spans(x) === true ? upperRight.y(x) : top;
  };
  const lower = (x: number): number => {
    if (lowerLeft?.spans(x) === true) return lowerLeft.y(x);
    return lowerRight?.spans(x) === true ? lowerRight.y(x) : bottom;
  };
  const room = (x: number) => lower(x) - upper(x);
  let start = left;
  let end = right;
  // Two arcs that fill a side meet at its end, but for rounding.
  const crossed = (x: number) => room(x) < -near;
  if (crossed(left) || crossed(right)) {
    // `room` is concave: its largest value by a ternary search, then the ends of its positive part.
    let low = left;
    let high = right;
    for (let i = 0; i < 100; i += 1) {
      const third = (high - low) / 3;
      if (room(low + third) < room(high - third)) low += third;
      else high -= third;
    }
    const widest = (low + high) / 2;
    if (!(room(widest) > near)) return null;
    const edge = (outside: number): number => {
      if (!crossed(outside)) return outside;
      let out = outside;
      let within = widest;
      for (let i = 0; i < 60; i += 1) {
        const middle = (out + within) / 2;
        if (room(middle) < 0) out = middle;
        else within = middle;
      }
      return within;
    };
    start = edge(left);
    end = edge(right);
  }
  const contour = new Contour({ x: start, y: upper(start) }, near);
  if (upperLeft?.spans(start) === true) upperLeft.add(contour, start, Math.min(end, tl));
  if (upperRight?.spans(end) === true) {
    upperRight.add(contour, Math.max(start, width - tr), end);
  } else contour.line({ x: end, y: upper(end) });
  if (lowerRight?.spans(end) === true) {
    lowerRight.add(contour, end, Math.max(start, width - br));
  } else contour.line({ x: end, y: lower(end) });
  if (lowerLeft?.spans(start) === true) lowerLeft.add(contour, Math.min(end, bl), start);
  else contour.line({ x: start, y: lower(start) });
  return contour.closed();
}

/** The point of the cubic from `a` to `d` at `t`, by de Casteljau, and the cubics on either side. */
function splitCubic({ from, to, handles }: Segment, t: number): readonly [Segment, Segment] {
  const mix = (a: Vec, b: Vec): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const [b, c] = handles!;
  const [ab, bc, cd] = [mix(from, b), mix(b, c), mix(c, to)];
  const [left, right] = [mix(ab, bc), mix(bc, cd)];
  const at = mix(left, right);
  return [
    { from, to: at, handles: [ab, left] },
    { from: at, to, handles: [right, cd] },
  ];
}

/** The quarter arc `arc` cut at those of `points` that lie on it and at neither of its ends. */
function cutArc(
  arc: Segment,
  points: readonly Vec[],
  meet: (a: Vec, b: Vec) => boolean,
): readonly Segment[] {
  const [dx, dy] = [arc.to.x - arc.from.x, arc.to.y - arc.from.y];
  // Along its chord a quarter arc only moves forward.
  const along = ({ x, y }: Vec) => x * dx + y * dy;
  for (const point of points) {
    if (meet(point, arc.from) || meet(point, arc.to)) continue;
    let low = 0;
    let high = 1;
    for (let i = 0; i < 60; i += 1) {
      const middle = (low + high) / 2;
      if (along(splitCubic(arc, middle)[0].to) < along(point)) low = middle;
      else high = middle;
    }
    const parts = splitCubic(arc, (low + high) / 2);
    if (meet(parts[0].to, point)) return parts.flatMap((part) => cutArc(part, points, meet));
  }
  return [arc];
}

/** The segments of the closed `contour` after the one at `from` and before the one at `to`. */
function between(contour: readonly Segment[], from: number, to: number): readonly Segment[] {
  const found: Segment[] = [];
  const next = (at: number) => (at + 1) % contour.length;
  for (let at = next(from); at !== to; at = next(at)) found.push(contour[at]!);
  return found;
}

/**
 * The band between `outer` and `inner`, both clockwise, as contours that enclose it and nothing
 * else. On a side of width 0, and at a corner of two, both outlines run along the box's edge: they
 * are cut there, and each piece of the outer one is joined to the piece of the inner one across
 * from it. Edges on top of each other would leave a faint line, and give the outlined stroke of
 * one side the size of the whole box.
 */
function bandContours(
  outline: readonly Segment[],
  inner: readonly Segment[],
  near: number,
): readonly (readonly Segment[])[] {
  const same = (a: number, b: number) => Math.abs(a - b) <= near;
  const meet = (a: Vec, b: Vec) => same(a.x, b.x) && same(a.y, b.y);
  const amid = (at: number, a: number, b: number) =>
    at >= Math.min(a, b) - near && at <= Math.max(a, b) + near;
  /** Whether the inner segment `b` lies on the outer one `a`, a side of the box or an arc. */
  const lies = (b: Segment, a: Segment): boolean => {
    if (a.handles !== undefined || b.handles !== undefined) {
      return (
        meet(a.from, b.from) &&
        meet(a.to, b.to) &&
        a.handles?.every((handle, i) => b.handles !== undefined && meet(handle, b.handles[i]!)) ===
          true
      );
    }
    return (
      (same(a.from.x, a.to.x) || same(a.from.y, a.to.y)) &&
      [b.from, b.to].every(({ x, y }) => amid(x, a.from.x, a.to.x) && amid(y, a.from.y, a.to.y))
    );
  };
  // An inner arc can end before the outer one does, at the inset of the far side.
  const ends = inner.flatMap(({ from, to, handles }) => (handles === undefined ? [] : [from, to]));
  const outer = outline.flatMap((segment) => {
    const { from, to, handles } = segment;
    if (handles === undefined) return [segment];
    const close = ends.filter(({ x, y }) => amid(x, from.x, to.x) && amid(y, from.y, to.y));
    return cutArc(segment, close, meet);
  });
  const shared = outer.flatMap((segment, out) => {
    const within = inner.findIndex((other) => lies(other, segment));
    return within < 0 ? [] : [{ out, within }];
  });
  if (shared.length === 0) return [outline, reversed(inner)];
  return shared.flatMap((piece, i) => {
    const next = shared[(i + 1) % shared.length]!;
    const start = inner[piece.within]!.to;
    const end = inner[next.within]!.from;
    // The inner outline can leave the edge before the outer one does.
    const run = new Contour(start, near);
    run.line(outer[piece.out]!.to);
    run.segments.push(...between(outer, piece.out, next.out));
    const last = run.segments.at(-1)?.to ?? start;
    const tail = new Contour(last, near).line(end).segments;
    const loop = [...run.segments, ...tail, ...reversed(between(inner, piece.within, next.within))];
    return loop.length < 2 ? [] : [loop];
  });
}

/**
 * V167-G1, G4: the region that `stroke` covers on `box` with the radii it is drawn with (clamped,
 * `[tl, tr, br, bl]`), a width for each side: the box grown by each side's outset without the box
 * shrunk by each side's inset, corners cut about their own centres. Its holes run against its
 * outlines, so the region is the same under both fill rules. Null for a box without a width or a
 * height, or a stroke without a width on any side. `dash` and `cap` are not used (G3).
 */
export function strokeBand(box: Box, radii: CornerRadii, stroke: Stroke): ScenePathGeometry | null {
  const { width, height } = box;
  if (!(width > 0 && height > 0)) return null;
  if (!Object.values(strokeSideWidths(stroke)).some((side) => side > 0)) return null;
  const near = Math.max(width, height) * 1e-9;
  const { outset, inset } = sideReach(stroke);
  const outer = outerContour(box, radii, outset, stroke, near);
  const inner = innerContour(box, radii, inset, near);
  const contours = inner === null ? [outer] : bandContours(outer, inner, near);
  // Nothing is left of a stroke thinner than `near`.
  return contours.length === 0 ? null : geometryOf(contours);
}
