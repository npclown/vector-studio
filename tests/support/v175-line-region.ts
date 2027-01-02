import type { Arrow, NodeV8, Stroke } from '@vector-studio/model';
import type { BPoint, BSegment } from '../../packages/editor-core/src/boolean/index.js';
import { onStretches } from './v168-arrowheads.js';

// V-175 (docs/plans/viz-v175-boolean-sources-contract.md, section 11), oracle (1) for a line: the
// closed pieces whose union its strokes paint, written from the words of M4-P5, E24 and V-168 and
// not by the editor's code: a bar for each stretch of the dashed segment, a disc or a half square for
// each cap, and a polygon or disc for each head.

type Line = Extract<NodeV8, { type: 'line' }>;

const HANDLE = 0.5522847498307936;
/** How far a filled head cuts the shaft off, in stroke widths (M4-P5 for a triangle, V168-G2). */
const CUTS: Readonly<Record<Arrow, number>> = {
  ...{ none: 0, line: 0, triangle: 4, reversedTriangle: 0.5, circle: 2, diamond: 2 },
};

const polygon = (points: readonly BPoint[]): BSegment[] =>
  points.map((p0, i) => ({ kind: 'line', p0, p1: points[(i + 1) % points.length]! }));

function disc({ x, y }: BPoint, r: number): BSegment[] {
  const at = (a: number, b: number): BPoint => ({ x: x + a * r, y: y + b * r });
  const turns = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const;
  return turns.map(([a, b]) => ({
    kind: 'cubic',
    p0: at(a, b),
    c1: at(a - b * HANDLE, b + a * HANDLE),
    c2: at(-b + a * HANDLE, a + b * HANDLE),
    p1: at(-b, a),
  }));
}

/** `p` moved by `along` in the direction `d` and by `across` a quarter turn from it. */
const from = (p: BPoint, d: BPoint, along: number, across = 0): BPoint => ({
  x: p.x + d.x * along - d.y * across,
  y: p.y + d.y * along + d.x * across,
});
const bar = (p: BPoint, d: BPoint, length: number, w: number): BSegment[] =>
  polygon([
    from(p, d, 0, w / 2),
    from(p, d, length, w / 2),
    from(p, d, length, -w / 2),
    from(p, d, 0, -w / 2),
  ]);
const back = ({ x, y }: BPoint): BPoint => ({ x: -x, y: -y });

/** The cap of a stroke at `p`, out of which `d` points. */
function cap(p: BPoint, d: BPoint, { cap: kind, width }: Stroke): BSegment[][] {
  if (kind === 'butt') return [];
  return [kind === 'round' ? disc(p, width / 2) : bar(p, d, width / 2, width)];
}

/** An open head of two arms: joined where the whole line is stroked, else two plain bars. */
function openHead(tip: BPoint, out: BPoint, stroke: Stroke, joined: boolean): BSegment[][] {
  const w = stroke.width;
  const length = Math.sqrt(20) * w;
  const pieces: BSegment[][] = [];
  const arms = [1, -1].map((side) => {
    const end = from(tip, out, -4 * w, side * 2 * w);
    const d = { x: (end.x - tip.x) / length, y: (end.y - tip.y) / length };
    pieces.push(bar(tip, d, length, w));
    if (joined) pieces.push(...cap(end, d, stroke));
    return d;
  });
  if (!joined) return pieces;
  if (stroke.join === 'round') return [...pieces, disc(tip, w / 2)];
  // The outer corners of the arms at the tip, and the point where their edges meet.
  const corner = (d: BPoint) =>
    [1, -1]
      .map((side) => from(tip, d, 0, (side * w) / 2))
      .reduce((a, b) => ((a.x - b.x) * out.x + (a.y - b.y) * out.y > 0 ? a : b));
  const [a, b] = [corner(arms[0]!), corner(arms[1]!)];
  // The arms lean back by atan(1/2), so the miter is the square root of 5 half widths long.
  const sharp = stroke.join === 'miter' && Math.sqrt(5) <= stroke.miterLimit;
  const spike = sharp ? [from(tip, out, (Math.sqrt(5) * w) / 2)] : [];
  return [...pieces, polygon([tip, a, ...spike, b])];
}

function head(kind: Arrow, tip: BPoint, out: BPoint, stroke: Stroke, joined: boolean) {
  const w = stroke.width;
  const at = (along: number, across: number) => from(tip, out, along * w, across * w);
  if (kind === 'none') return [];
  if (kind === 'line') return openHead(tip, out, stroke, joined);
  if (kind === 'circle') return [disc(at(-2, 0), 2 * w)];
  if (kind === 'triangle') return [polygon([tip, at(-4, 2), at(-4, -2)])];
  if (kind === 'reversedTriangle') return [polygon([at(0, 2), at(-4, 0), at(0, -2)])];
  return [polygon([tip, at(-2, 2), at(-4, 0), at(-2, -2)])];
}

function strokeRegions(line: Line, stroke: Stroke): BSegment[][] {
  const { width, height } = line.frame;
  const [x0, y0, x1, y1] = line.points;
  const [p0, p1] = [
    { x: x0 * width, y: y0 * height },
    { x: x1 * width, y: y1 * height },
  ];
  const length = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const w = stroke.width;
  // Of no length: a dot, whose square lies along the axes.
  if (length === 0) return cap(p0, { x: 1, y: 0 }, stroke).concat(cap(p0, { x: -1, y: 0 }, stroke));
  const d = { x: (p1.x - p0.x) / length, y: (p1.y - p0.y) / length };
  const { startArrow, endArrow } = line;
  const joined = stroke.dash === null && CUTS[startArrow] + CUTS[endArrow] === 0;
  const pieces = [
    ...head(startArrow, p0, back(d), stroke, joined),
    ...head(endArrow, p1, d, stroke, joined),
  ];
  const [low, high] = [CUTS[startArrow] * w, length - CUTS[endArrow] * w];
  if (low >= high) return pieces;
  for (const [a, b] of stroke.dash === null ? [[0, length]] : onStretches(length, stroke.dash)) {
    const [s0, s1] = [Math.max(a!, low), Math.min(b!, high)];
    if (s0 > s1) continue;
    const [e0, e1] = [from(p0, d, s0), from(p0, d, s1)];
    pieces.push(bar(e0, d, s1 - s0, w));
    if (low === 0 || a! > low) pieces.push(...cap(e0, back(d), stroke));
    if (high === length || b! < high) pieces.push(...cap(e1, d, stroke));
  }
  return pieces;
}

/** V175-G2: closed pieces in the line's own space whose union is its region. */
export function lineRegions(line: Line): BSegment[][] {
  const { stroke, moreStrokes = [] } = line;
  return (stroke === null ? [] : [stroke, ...moreStrokes])
    .filter(({ width }) => width > 0)
    .flatMap((one) => strokeRegions(line, one));
}
