import { strokeSideWidths, STROKE_SIDES, type AutoLayout, type NodeV8 } from '@vector-studio/model';
import { nodeStrokes } from './strokes.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), section 5: the
// room the strokes of an auto-layout frame take inside it.

const NO_ROOM: AutoLayout['padding'] = Object.freeze([0, 0, 0, 0]);

/**
 * The room the strokes of `node` take inside its box, for the top, right, bottom and left side as
 * `padding` has them (V169-K1): on each side the most that a stroke reaches in from the edge. It is
 * 0 on every side unless `node` is a frame or component whose auto layout has `strokesInLayout`.
 * The layout keeps this room beside the padding.
 */
export function strokeRoom(node: NodeV8): AutoLayout['padding'] {
  if (node.type !== 'frame' && node.type !== 'symbol') return NO_ROOM;
  if (node.autoLayout?.strokesInLayout !== true) return NO_ROOM;
  const room = [0, 0, 0, 0] as [number, number, number, number];
  for (const stroke of nodeStrokes(node)) {
    if (stroke.align === 'outside') continue;
    const widths = strokeSideWidths(stroke);
    for (const [i, side] of STROKE_SIDES.entries()) {
      const inset = stroke.align === 'inside' ? widths[side] : widths[side] / 2;
      room[i] = Math.max(room[i]!, inset);
    }
  }
  return room;
}

/** Whether two rooms or paddings are the same on every side. */
export const sameRoom = (a: AutoLayout['padding'], b: AutoLayout['padding']): boolean =>
  a.every((value, i) => value === b[i]);
