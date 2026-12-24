import type { ImageCrop } from '@vector-studio/model';

// V-83 contract (docs/plans/viz-v83-image-crop-contract.md), section 3: where a cropped image
// lies in its shape's box. The projector, the crop mode of the select tool and the crop overlay
// all read it here.

/** The crop an image paint without one has: centred, and just covering its box (V83-S2). */
export const DEFAULT_IMAGE_CROP: ImageCrop = Object.freeze({ x: 0.5, y: 0.5, zoom: 1 });

/** Within this of the whole side, the image just fits the box on that axis (V83-P1). */
export const CROP_EPSILON = 1e-9;

/** The image's rectangle in the box, unmirrored, and the shown centre as image fractions. */
export type CropPlacement = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}>;

/** The shown centre on one axis: `value` moved so far that the image still covers the box. */
function shown(value: number, box: number, image: number): number {
  if (1 - box / image < CROP_EPSILON) return 0.5;
  const least = box / image / 2;
  return Math.min(1 - least, Math.max(least, value));
}

/** V83-P1: the placement of an `iw × ih` image with `crop` in a box `w × h`, all above 0. */
export function cropPlacement(
  crop: ImageCrop,
  w: number,
  h: number,
  iw: number,
  ih: number,
): CropPlacement {
  const s = Math.max(w / iw, h / ih) * crop.zoom;
  const width = iw * s;
  const height = ih * s;
  const cx = shown(crop.x, w, width);
  const cy = shown(crop.y, h, height);
  return { x: w / 2 - cx * width + 0, y: h / 2 - cy * height + 0, width, height, cx, cy };
}
