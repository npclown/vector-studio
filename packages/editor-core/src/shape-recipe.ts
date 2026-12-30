import {
  validateShapeRecipe,
  type NodeV8,
  type PathData,
  type PathNodeV8,
  type PathVerb,
  type ShapeRecipe,
} from '@vector-studio/model';
import type { Size } from './resize.js';
import { rounded } from './rounded-corners.js';

// V-131 contract (docs/plans/viz-v131-editable-polygons-arcs-contract.md): the generator G of
// section 4, which writes the path of a recipe, and the shown values of an arc (S5). The points of a
// polygon with a radius depend on its frame's size too (V-170 contract, V170-P4).

/** The recipe of a part of an ellipse. */
export type ArcRecipe = Extract<ShapeRecipe, { kind: 'arc' }>;
/** The values of an arc as the panel and the handles show them. */
export type ArcValues = Readonly<{ start: number; sweep: number; ratio: number }>;

/** The whole ellipse, as an `ellipse` node draws it (E2). */
export const WHOLE_ELLIPSE: ArcRecipe = { kind: 'arc', start: 0, sweep: 360, ratio: 0 };

const GRID = 2 ** 30;

/** `value` on the 2^-30 grid, a value and its negative alike (G3). */
const onGrid = (value: number) => (Math.sign(value) * Math.round(Math.abs(value) * GRID)) / GRID;

/** The unit coordinate at `offset` from the centre, so that mirrored offsets mirror exactly. */
const unit = (offset: number) => Math.min(1, Math.max(0, 0.5 + onGrid(offset)));

type Offset = Readonly<{ x: number; y: number }>;

/** The vertices of G1 as offsets from the centre of the unit box. */
function polygonOffsets(sides: number): Offset[] {
  const circle = Array.from({ length: sides }, (_, i): Offset => {
    // Vertex i and its mirror take one sine and cosine, as `polygonPath` does (V-40).
    const k = Math.min(i, sides - i);
    const angle = (2 * Math.PI * k) / sides;
    const x = k === 0 || 2 * k === sides ? 0 : Math.sin(angle);
    return { x: i > sides / 2 ? -x : x, y: -Math.cos(angle) };
  });
  const right = Math.max(...circle.map(({ x }) => x));
  const top = Math.min(...circle.map(({ y }) => y));
  const bottom = Math.max(...circle.map(({ y }) => y));
  return circle.map(({ x, y }) => ({
    x: x / (2 * right),
    y: (y - top) / (bottom - top) - 0.5,
  }));
}

/** The unit vector at `degrees`, clockwise from three o'clock, exact at the quarter turns. */
function direction(degrees: number): Offset {
  const turned = degrees % 360;
  const quarter = Math.floor(turned / 90);
  const rest = turned - quarter * 90;
  const half = rest > 45 ? 90 - rest : rest;
  const near = Math.cos((half * Math.PI) / 180);
  const far = Math.sin((half * Math.PI) / 180);
  const [c, s] = rest > 45 ? [far, near] : [near, far];
  switch (quarter) {
    case 0:
      return { x: c, y: s };
    case 1:
      return { x: -s, y: c };
    case 2:
      return { x: -c, y: -s };
    default:
      return { x: s, y: -c };
  }
}

/** The angles G2 cuts an arc at: its ends and the multiples of 90 strictly between them. */
function cuts(start: number, end: number): number[] {
  const between = [];
  for (let angle = 0; angle < end; angle += 90) if (angle > start) between.push(angle);
  return [start, ...between, end];
}

class Outline {
  readonly verbs: PathVerb[] = [];
  readonly points: number[] = [];

  to(verb: 'move' | 'line', { x, y }: Offset): void {
    this.verbs.push(verb);
    this.points.push(unit(x), unit(y));
  }

  close(): void {
    this.verbs.push('close');
  }

  /** The arc of `radius` through the angles `at`, from the current point, in either direction. */
  arc(at: readonly number[], radius: number): void {
    for (let i = 1; i < at.length; i += 1) {
      const from = direction(at[i - 1]!);
      const to = direction(at[i]!);
      const reach = (4 / 3) * Math.tan(((at[i]! - at[i - 1]!) * Math.PI) / 720);
      this.verbs.push('cubic');
      for (const [x, y] of [
        [from.x - reach * from.y, from.y + reach * from.x],
        [to.x + reach * to.y, to.y - reach * to.x],
        [to.x, to.y],
      ] as const) {
        this.points.push(unit(radius * x), unit(radius * y));
      }
    }
  }

  /** The whole circle of `radius` through the angles `at`, as one closed subpath. */
  circle(at: readonly number[], radius: number): void {
    const { x, y } = direction(at[0]!);
    const from = this.points.length;
    this.to('move', { x: radius * x, y: radius * y });
    this.arc(at, radius);
    // The angles of its ends differ by a turn, and by what `start + 360` rounded off.
    this.points.splice(-2, 2, this.points[from]!, this.points[from + 1]!);
    this.close();
  }
}

function arcOutline({ start, sweep, ratio }: ArcRecipe): Outline {
  const outline = new Outline();
  const at = cuts(start, start + sweep);
  const back = [...at].reverse();
  const inner = 0.5 * ratio;
  const on = (angle: number, radius: number): Offset => {
    const { x, y } = direction(angle);
    return { x: radius * x, y: radius * y };
  };
  if (sweep === 360) {
    outline.circle(at, 0.5);
    if (ratio > 0) outline.circle(back, inner);
    return outline;
  }
  if (ratio === 0) {
    outline.to('move', { x: 0, y: 0 });
    outline.to('line', on(start, 0.5));
    outline.arc(at, 0.5);
  } else {
    outline.to('move', on(start, 0.5));
    outline.arc(at, 0.5);
    outline.to('line', on(back[0]!, inner));
    outline.arc(back, inner);
  }
  outline.close();
  return outline;
}

type Polygon = Extract<ShapeRecipe, { kind: 'polygon' }>;

function polygonOutline({ sides, radius }: Polygon, size: Size | undefined): Outline {
  const outline = new Outline();
  const offsets = polygonOffsets(sides);
  if (radius !== undefined && size !== undefined && size.width > 0 && size.height > 0) {
    const { width, height } = size;
    const vertices = offsets.map(({ x, y }) => ({ x: x * width, y: y * height }));
    const { verbs, points } = rounded(vertices, radius, Math.max(width, height) / GRID);
    outline.verbs.push(...verbs);
    outline.points.push(...points.map((value, i) => unit(value / (i % 2 === 0 ? width : height))));
    return outline;
  }
  offsets.forEach((offset, i) => outline.to(i === 0 ? 'move' : 'line', offset));
  outline.close();
  return outline;
}

/**
 * G: the path of a valid recipe, in the unit box of its frame. `size` is the frame's, which only a
 * polygon with a radius reads; without a width or a height its corners are sharp (V170-P4).
 */
export function shapePath(shape: ShapeRecipe, size?: Size): PathData {
  const { verbs, points } =
    shape.kind === 'polygon' ? polygonOutline(shape, size) : arcOutline(shape);
  const { flipX, flipY } = shape;
  return {
    verbs,
    points: points.map((value, i) => ((i % 2 === 0 ? flipX : flipY) ? 1 - value : value)),
    fillRule: 'nonzero',
  };
}

/** Whether two paths have the same verbs, bit-equal points and the same fill rule. */
function samePath(path: PathData, made: PathData): boolean {
  return (
    path.fillRule === made.fillRule &&
    path.verbs.length === made.verbs.length &&
    path.verbs.every((verb, i) => verb === made.verbs[i]) &&
    path.points.length === made.points.length &&
    path.points.every((value, i) => Object.is(value, made.points[i]))
  );
}

/** Whether `path` is what G writes for `shape` in a frame of `size`. */
export function inStep(path: PathData, shape: ShapeRecipe, size?: Size): boolean {
  return samePath(path, shapePath(shape, size));
}

/** Whether two recipes have the same values and flips. */
export function sameShape(a: ShapeRecipe, b: ShapeRecipe): boolean {
  if (a.flipX !== b.flipX || a.flipY !== b.flipY) return false;
  if (a.kind === 'polygon') {
    return a.kind === b.kind && a.sides === b.sides && a.radius === b.radius;
  }
  return b.kind === 'arc' && a.start === b.start && a.sweep === b.sweep && a.ratio === b.ratio;
}

/** Whether `node` is a polygon with a radius, whose points follow its frame (V170-P4). */
export function isRoundedPolygon(node: NodeV8): node is PathNodeV8 & Readonly<{ shape: Polygon }> {
  return node.type === 'path' && node.shape?.kind === 'polygon' && node.shape.radius !== undefined;
}

/** `node` with the points G gives for its frame; itself unless a rounded polygon out of step. */
export function followFrame<T extends NodeV8>(node: T): T {
  if (!isRoundedPolygon(node)) return node;
  const path = shapePath(node.shape, node.frame);
  return samePath(node.path, path) ? node : { ...node, path };
}

/**
 * The recipe a command gives, read as the model reads one, but that a polygon's `radius` of 0 is
 * none (V170-P1); null when it is refused.
 */
export function commandShape(value: unknown): ShapeRecipe | null {
  let given = value;
  if (typeof value === 'object' && value !== null) {
    const { radius, ...rest } = value as Readonly<Record<string, unknown>>;
    if (rest.kind === 'polygon' && radius === 0) given = rest;
  }
  const read = validateShapeRecipe(given);
  return read.ok ? read.value : null;
}

/** The node without its recipe: a plain path (S3). */
export function plainPath(node: PathNodeV8): PathNodeV8 {
  if (node.shape === undefined) return node;
  const { shape: _shape, ...plain } = node;
  void _shape;
  return plain;
}

/** `angle` modulo 360 in the range from 0 up to but not 360 (S5). */
export function normalizeDegrees(angle: number): number {
  const rest = angle % 360;
  const turned = rest < 0 ? rest + 360 : rest;
  return turned === 360 ? 0 : turned + 0;
}

/** The start that the flips of `shape` turn `start` into; it turns it back as well (S5). */
function flippedStart(start: number, sweep: number, { flipX, flipY }: ShapeRecipe): number {
  if (flipX && flipY) return normalizeDegrees(start + 180);
  if (flipX) return normalizeDegrees(180 - start - sweep);
  if (flipY) return normalizeDegrees(360 - start - sweep);
  return normalizeDegrees(start);
}

/** The values of the region an arc draws, after its flips (S5). */
export function shownArc(shape: ArcRecipe): ArcValues {
  const { start, sweep, ratio } = shape;
  return { start: flippedStart(start, sweep, shape), sweep, ratio };
}

/** The recipe with the flips of `shape` that shows `shown`, whose start may be any angle (S5). */
export function withShownArc(shape: ArcRecipe, shown: ArcValues): ArcRecipe {
  const { sweep, ratio } = shown;
  return { ...shape, start: flippedStart(shown.start, sweep, shape), sweep, ratio };
}
