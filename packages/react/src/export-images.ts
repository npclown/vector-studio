import { adjustColor, imageAdjustCoefficients } from '@vector-studio/contracts';
import type { SceneImagePaint } from '@vector-studio/editor-core';
import { createLayer, type MakeSurface, type Surface } from './export-effects.js';

// The images of an export: V-32 contract (docs/plans/viz-v32-image-contract.md), V32-E4, the
// decoded bitmaps; V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md), V134-X1,
// the copies of them with an adjusted paint's values applied.

/** V134-X1: the adjusted copies kept at once; one of 4096 × 4096 px is 64 MiB. */
const MAX_COPIES = 4;

/** An image paint's image with its values: equal for two paints that show the same pixels. */
export function imageVariant({ image, adjust }: SceneImagePaint): string {
  return adjust === undefined
    ? image
    : `${image} ${JSON.stringify(imageAdjustCoefficients(adjust))}`;
}

/**
 * The decoded images of one export scene, shared by every painter of it. A key that failed to
 * decode is absent.
 */
export class ExportImages {
  /** By `imageVariant`, the least recently drawn first. */
  private readonly copies = new Map<string, Surface>();

  constructor(
    private readonly bitmaps: ReadonlyMap<string, ImageBitmap>,
    private readonly make: MakeSurface,
  ) {}

  /**
   * What to draw for `paint`: its bitmap, or the copy with its values applied, or null when the
   * image failed to decode. Draw it before the next call, which may release it.
   */
  source(paint: SceneImagePaint): ImageBitmap | Surface | null {
    const bitmap = this.bitmaps.get(paint.image);
    if (bitmap === undefined) return null;
    if (paint.adjust === undefined) return bitmap;
    const variant = imageVariant(paint);
    let copy = this.copies.get(variant);
    if (copy === undefined) {
      const [oldest] = this.copies.keys();
      if (oldest !== undefined && this.copies.size >= MAX_COPIES) this.release(oldest);
      copy = adjustedCopy(this.make, bitmap, imageAdjustCoefficients(paint.adjust));
    } else {
      this.copies.delete(variant);
    }
    this.copies.set(variant, copy);
    return copy;
  }

  private release(variant: string): void {
    const copy = this.copies.get(variant)!;
    // Frees the pixels now, not when the canvas is collected.
    copy.width = 0;
    copy.height = 0;
    this.copies.delete(variant);
  }

  /** Releases the copies and closes the bitmaps. */
  close(): void {
    for (const variant of [...this.copies.keys()]) this.release(variant);
    for (const bitmap of this.bitmaps.values()) bitmap.close();
  }
}

/**
 * A canvas with `bitmap` under the rule of `coefficients`, alpha kept. A canvas holds premultiplied
 * pixels, as V-136 needs of what an export enlarges.
 */
function adjustedCopy(
  make: MakeSurface,
  bitmap: ImageBitmap,
  coefficients: ReturnType<typeof imageAdjustCoefficients>,
): Surface {
  const { surface, context, width, height } = createLayer(make, bitmap.width, bitmap.height);
  context.drawImage(bitmap, 0, 0);
  const pixels = context.getImageData(0, 0, width, height);
  const { data } = pixels;
  for (let at = 0; at < data.length; at += 4) {
    const [r, g, b] = adjustColor(
      [data[at]! / 255, data[at + 1]! / 255, data[at + 2]! / 255],
      coefficients,
    );
    // The array rounds and clamps.
    data[at] = r * 255;
    data[at + 1] = g * 255;
    data[at + 2] = b * 255;
  }
  context.putImageData(pixels, 0, 0);
  return surface;
}
