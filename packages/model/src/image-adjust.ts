import type { FillPaint, ImageAdjust } from './types.js';

// V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md), S1 and S3.

/** V134-S1: the keys of an image paint's `adjust`, in the order they are stored. */
export const IMAGE_ADJUST_KEYS = [
  'exposure',
  'contrast',
  'saturation',
  'temperature',
  'tint',
  'highlights',
  'shadows',
] as const satisfies readonly (keyof ImageAdjust)[];

/**
 * V134-S1: the `adjust` that is stored for `paint`, its values other than 0 in key order, or
 * undefined when there is none.
 */
export function storedAdjust(paint: FillPaint): ImageAdjust | undefined {
  if (!('kind' in paint) || paint.kind !== 'image' || paint.adjust === undefined) return undefined;
  const { adjust } = paint;
  const entries = IMAGE_ADJUST_KEYS.flatMap((key) => {
    const value = adjust[key];
    return value === undefined || value === 0 ? [] : [[key, value] as const];
  });
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}
