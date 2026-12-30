import type { PathVerb, Stroke, StrokeAlign } from '@vector-studio/model';
import { hasWidth } from './strokes.js';

// V-71 contract (docs/plans/viz-v71-stroke-position-contract.md): when a stroke's position takes
// effect, and how wide the stroke reaches.

/** V71-S3: at least one segment, and every subpath that has one ends in `close`. */
function closedOutline(verbs: readonly PathVerb[]): boolean {
  let segments = false;
  let open = false;
  for (const verb of verbs) {
    if (verb === 'close') {
      open = false;
    } else if (verb === 'move') {
      if (open) return false;
    } else {
      segments = true;
      open = true;
    }
  }
  return segments && !open;
}

/**
 * V71-S3: the side `stroke` draws on, or undefined when it draws centred. `verbs` is the outline
 * it follows, null for a rectangle, an ellipse or a border, whose outline is closed. The stroke is
 * one as its layer draws it (`drawnStrokes`, V167-S3).
 */
export function effectiveStrokeAlign(
  stroke: Stroke | null,
  verbs: readonly PathVerb[] | null,
): StrokeAlign | undefined {
  if (stroke?.align === undefined || !hasWidth(stroke)) return undefined;
  return verbs === null || closedOutline(verbs) ? stroke.align : undefined;
}

/**
 * V71-G2: the width of the centred stroke that reaches as far out of the shape as one of `width`
 * on side `align` does.
 */
export function outerWidth(width: number, align: StrokeAlign | undefined): number {
  return align === 'inside' ? 0 : align === 'outside' ? 2 * width : width;
}

/**
 * V71-E2: how far from the edge a stroke is hit, on the shape's `inside` or outside. `least` is
 * the tolerance, 0 for the drawn stroke only.
 */
export function strokeHitRadius(
  width: number,
  align: StrokeAlign | undefined,
  inside: boolean,
  least: number,
): number {
  if (align === undefined) return Math.max(width / 2, least);
  return inside === (align === 'inside') ? Math.max(width, least) : least;
}
