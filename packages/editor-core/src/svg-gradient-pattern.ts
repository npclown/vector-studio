import {
  validatePaint,
  type Color,
  type Gradient,
  type GradientKind,
  type GradientStop,
} from '@vector-studio/model';
import type { Box } from './export-boxes.js';
import { IDENTITY } from './geometry.js';

// V-133 contract (docs/plans/viz-v133-angular-diamond-gradients-contract.md), V133-X2 and X4: the
// `<pattern>` that stands for an angular or diamond gradient in an SVG. What it is made of, for
// the writer (export.ts), and the mark by which the import (svg-import.ts) reads it back.

/** The marker attribute, whose value `background-blur` is V-72's, and the gradient itself. */
const MARK = 'data-vector-studio';
const MARK_VALUE = 'gradient';
const MARK_GRADIENT = 'data-vector-studio-gradient';

type PatternKind = Extract<GradientKind, 'angular' | 'diamond'>;
const isPatternKind = (kind: unknown): kind is PatternKind =>
  kind === 'angular' || kind === 'diamond';

/** Whether SVG has no gradient element for `paint` (X2). */
export const drawsAsPattern = (paint: Pick<Gradient, 'kind'>): boolean => isPatternKind(paint.kind);

/** X4: the attributes that mark the pattern of a gradient, not yet escaped. */
export function patternMark({
  kind,
  stops,
  spread,
}: Pick<Gradient, 'kind' | 'stops' | 'spread'>): readonly (readonly [string, string])[] {
  return [
    [MARK, MARK_VALUE],
    [MARK_GRADIENT, JSON.stringify({ kind, stops, spread })],
  ];
}

/**
 * X4: the gradient that an element's start tag marks, with the identity as its transform, or null.
 * `name` is the element's local name.
 */
export function markedGradient(
  name: string,
  attributes: ReadonlyMap<string, string>,
): Gradient | null {
  const text = attributes.get(MARK_GRADIENT);
  if (name !== 'pattern' || attributes.get(MARK) !== MARK_VALUE || text === undefined) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  // The transform is the pattern's own; one in the JSON is another key.
  if (typeof value !== 'object' || value === null || 'transform' in value) return null;
  const paint = validatePaint({ ...value, transform: IDENTITY });
  return paint !== null && 'kind' in paint && isPatternKind(paint.kind) ? paint : null;
}

/** A piece of a turn with one colour, `from` and `to` in turns. */
export type Sector = Readonly<{ from: number; to: number; color: Color }>;

/** X2: the widest sector, as a part of a turn (20 degrees). */
const SECTORS_PER_TURN = 18;
/** X2: neighbouring sectors differ by at most 2/255 in every channel. */
const STEPS_PER_CHANNEL = 255 / 2;
/** Keeps rounding from adding a sector to a count that comes out whole. */
const COUNT_SLACK = 1e-9;

const CHANNELS = ['r', 'g', 'b', 'a'] as const;

/**
 * X2: the sectors of an angular gradient with `stops`, once round from the seam, cut at every
 * stop. Each has the colour at its middle, interpolated unpremultiplied as the other exports do.
 */
export function angularSectors(stops: readonly GradientStop[]): Sector[] {
  const out: Sector[] = [];
  const piece = (a: GradientStop, b: GradientStop) => {
    const span = b.offset - a.offset;
    if (!(span > 0)) return;
    const change = Math.max(...CHANNELS.map((key) => Math.abs(b.color[key] - a.color[key])));
    const count = Math.ceil(
      Math.max(change * STEPS_PER_CHANNEL, span * SECTORS_PER_TURN) - COUNT_SLACK,
    );
    const cut = (i: number) => (i === count ? b.offset : a.offset + (span * i) / count);
    for (let i = 0; i < count; i += 1) {
      const w = (i + 0.5) / count;
      const mix = (key: keyof Color) => a.color[key] + w * (b.color[key] - a.color[key]);
      const color = { r: mix('r'), g: mix('g'), b: mix('b'), a: mix('a') };
      out.push({ from: cut(i), to: cut(i + 1), color });
    }
  };
  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  piece({ ...first, offset: 0 }, first);
  for (let i = 1; i < stops.length; i += 1) piece(stops[i - 1]!, stops[i]!);
  piece(last, { ...last, offset: 1 });
  return out;
}

/** The point at `turns` on a circle of `radius` about the origin, exactly on an axis at quarters. */
export function pointAt(turns: number, radius: number): readonly [number, number] {
  const angle = 2 * Math.PI * turns;
  const lane = (value: number) => (Math.abs(value) < 1e-12 ? 0 : value * radius);
  return [lane(Math.cos(angle)), lane(Math.sin(angle))];
}

/**
 * The radius of a circle about the origin such that triangles from its centre to two of its
 * points, at most 20 degrees apart, cover `tile`: more than its farthest corner over cos 10°.
 */
export function sectorRadius({ minX, minY, maxX, maxY }: Box): number {
  return 1.05 * Math.hypot(Math.max(-minX, maxX), Math.max(-minY, maxY));
}

/** X2: the parts of `tile` in the four quarters about the origin, with the signs of x and y there. */
export function tileQuarters({
  minX,
  minY,
  maxX,
  maxY,
}: Box): { x: 1 | -1; y: 1 | -1; box: Box }[] {
  const out: { x: 1 | -1; y: 1 | -1; box: Box }[] = [];
  for (const y of [1, -1] as const) {
    for (const x of [1, -1] as const) {
      const box = {
        minX: x > 0 ? Math.max(minX, 0) : minX,
        maxX: x > 0 ? maxX : Math.min(maxX, 0),
        minY: y > 0 ? Math.max(minY, 0) : minY,
        maxY: y > 0 ? maxY : Math.min(maxY, 0),
      };
      if (box.maxX > box.minX && box.maxY > box.minY) out.push({ x, y, box });
    }
  }
  return out;
}
