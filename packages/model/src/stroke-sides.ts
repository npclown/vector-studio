import type { NodeV8, Stroke, StrokeSide } from './types.js';

// V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), section 3: what the own widths of
// a stroke's sides mean.

/** The sides of a box in the order they are written (V167-S2). */
export const STROKE_SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** V167: the layer types whose strokes `sides` has an effect on. */
const BOX_TYPES: ReadonlySet<NodeV8['type']> = new Set([
  'rectangle',
  'frame',
  'symbol',
  'symbolSet',
  'section',
]);

/** The width of `stroke` on each side of a box: the side's own, else `width` (V167-S3). */
export function strokeSideWidths(
  stroke: Pick<Stroke, 'width' | 'sides'>,
): Readonly<Record<StrokeSide, number>> {
  const { width, sides } = stroke;
  return {
    top: sides?.top ?? width,
    right: sides?.right ?? width,
    bottom: sides?.bottom ?? width,
    left: sides?.left ?? width,
  };
}

function uneven(stroke: Stroke): boolean {
  const { top, right, bottom, left } = strokeSideWidths(stroke);
  return top !== right || top !== bottom || top !== left;
}

/** Whether `stroke` has sides of different widths on a layer of `type` (V167-S3). */
export function sidedStroke(stroke: Stroke, type: NodeV8['type']): boolean {
  return stroke.sides !== undefined && BOX_TYPES.has(type) && uneven(stroke);
}

/**
 * The stroke that one without uneven sides draws as (V167-S3): without `sides`, and on a rectangle,
 * frame, component or component set with the one width its four sides have. For a stroke with
 * uneven sides there (`sidedStroke`) its `width` stands as stored.
 */
export function plainStroke(stroke: Stroke, type: NodeV8['type']): Stroke {
  if (stroke.sides === undefined) return stroke;
  const { sides: _sides, ...plain } = stroke;
  void _sides;
  if (!BOX_TYPES.has(type) || uneven(stroke)) return plain;
  return { ...plain, width: strokeSideWidths(stroke).top };
}

/**
 * V167-E2: whether the bottom stroke of `node` leaves no side to its `width`, so that a variable
 * bound to it would show nowhere.
 */
export function ownsEverySide(node: NodeV8): boolean {
  if (!BOX_TYPES.has(node.type) || !('stroke' in node)) return false;
  const sides = node.stroke?.sides;
  return sides !== undefined && STROKE_SIDES.every((side) => sides[side] !== undefined);
}
