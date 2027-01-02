import type { Editor, ExportScene } from '@vector-studio/editor-core';
import type { Layer } from './export-effects.js';
import {
  decodeImages,
  defaultSurface,
  encode,
  Painter,
  requireFilter,
  type Matrix,
} from './export-painter.js';

// V-30 export contract (docs/plans/viz-v30-export-contract.md), section 3: a PNG of the export
// scene painted with Canvas 2D in the page's document, so the fonts registered for text layout
// draw as on the editor canvas. V-72 contract (docs/plans/viz-v72-export-formats-contract.md),
// section 2: the same image on white as a JPEG. The painter is in export-painter.ts.

/** V30-P1: the largest side and pixel count of an exported image. */
export const EXPORT_MAX_SIDE = 16_384;
export const EXPORT_MAX_PIXELS = 2 ** 27;
/** V30-P1: the largest export scale. */
export const EXPORT_MAX_SCALE = 16;

/** What `exportPng` exports: `ids` as the `exportScene` query takes them, at `scale`. */
export type ExportPngOptions = Readonly<{
  /** Omitted: the active page's top-level nodes. */
  ids?: readonly string[];
  /** In (0, 16]; default 1. */
  scale?: number;
  /**
   * In place of `scale`, the largest scale in (0, 16] at which the image is at most this large, in
   * pixels; each side an integer from 1 to 16,384. Image fills are decoded to at most four times
   * its longer side, so a small picture of a page with many photos needs little memory (V-182).
   */
  fit?: Readonly<{ width: number; height: number }>;
  /**
   * Awaited once after the images are decoded and before the painting, so that a host can choose
   * the moment the painting occupies the page (V-182). With it the images are decoded in a later
   * task than the call's. A rejection ends the export with it.
   */
  beforePaint?: () => Promise<void>;
}>;

/** V-182: how many times the longer side of `fit` an image fill is decoded to. */
const FIT_DECODE_FACTOR = 4;

const isSide = (side: number): boolean =>
  Number.isInteger(side) && side >= 1 && side <= EXPORT_MAX_SIDE;

/** The pixel size of an export of `scene` at `scale`, or null over the V30-P1 limits. */
export function exportPixelSize(
  scene: Pick<ExportScene, 'bounds'>,
  scale: number,
): { width: number; height: number } | null {
  if (!(scale > 0 && scale <= EXPORT_MAX_SCALE)) return null;
  const width = Math.ceil(scene.bounds.width * scale);
  const height = Math.ceil(scene.bounds.height * scale);
  if (width > EXPORT_MAX_SIDE || height > EXPORT_MAX_SIDE || width * height > EXPORT_MAX_PIXELS) {
    return null;
  }
  return { width: Math.max(1, width), height: Math.max(1, height) };
}

/** Paints an export at `options.scale`, or null when nothing would draw (V30-P1). */
async function paintExport(
  editor: Editor,
  options: ExportPngOptions,
  caller: string,
  what: string,
): Promise<Layer | null> {
  const { fit } = options;
  if (
    fit !== undefined &&
    (options.scale !== undefined || !isSide(fit.width) || !isSide(fit.height))
  ) {
    throw new RangeError(
      `${caller}: fit takes the place of scale, with sides from 1 to ${EXPORT_MAX_SIDE}`,
    );
  }
  let scale = options.scale ?? 1;
  if (!(scale > 0 && scale <= EXPORT_MAX_SCALE)) {
    throw new RangeError(`${caller}: scale ${scale} is outside (0, ${EXPORT_MAX_SCALE}]`);
  }
  const scene = editor.query(
    options.ids === undefined ? { type: 'exportScene' } : { type: 'exportScene', ids: options.ids },
  );
  if (scene === null) return null;
  if (fit !== undefined) {
    const { width, height } = scene.bounds;
    scale = Math.min(EXPORT_MAX_SCALE, fit.width / width, fit.height / height);
  }
  const size = exportPixelSize(scene, scale);
  if (size === null) {
    throw new RangeError(
      `${caller}: the image would be ${Math.ceil(scene.bounds.width * scale)} × ${Math.ceil(scene.bounds.height * scale)} px, over the ${EXPORT_MAX_SIDE} px side or 2^27 pixel limit`,
    );
  }
  if (fit !== undefined) {
    // Rounding up may pass the limit by a pixel.
    size.width = Math.min(size.width, fit.width);
    size.height = Math.min(size.height, fit.height);
  }
  // V182-M4: reading the images' data is left to a later task, apart from the caller's.
  if (options.beforePaint !== undefined) await new Promise((resolve) => setTimeout(resolve, 0));
  // V32-E4: the images decode first, so the painting stays synchronous.
  const images = await decodeImages(
    scene,
    fit === undefined ? undefined : FIT_DECODE_FACTOR * Math.max(fit.width, fit.height),
  );
  try {
    await options.beforePaint?.();
    const painter = new Painter(size.width, size.height, defaultSurface, scene, images);
    const layer = painter.layer();
    requireFilter(scene, layer.context, what);
    const { x, y } = scene.bounds;
    const base: Matrix = [scale, 0, 0, scale, -x * scale, -y * scale];
    for (const id of scene.rootOrder) painter.node(layer.context, id, base);
    return layer;
  } finally {
    images.close();
  }
}

/**
 * Paints the export scene of `ids` (or of the active page) at `scale` and returns it as a PNG
 * (V-30 export contract, section 3), or null when nothing would draw. Rejects with a
 * `RangeError` when the scale is out of (0, 16] or the image would exceed 16,384 px on a side or
 * 2^27 pixels (an effect's layer: V-45 contract, V45-P6), and with an `Error` when the browser
 * cannot paint its shadows and blurs, or cannot paint or encode it at all. Call it in the
 * browser, where the text layout port registered its fonts.
 */
export async function exportPng(
  editor: Editor,
  options: ExportPngOptions = {},
): Promise<Blob | null> {
  const layer = await paintExport(editor, options, 'exportPng', 'PNG');
  return layer === null ? null : encode(layer.surface, 'image/png');
}

/** What `exportJpeg` exports: as `exportPng`, with the JPEG quality. */
export type ExportJpegOptions = ExportPngOptions &
  Readonly<{
    /** In (0, 1]; default 0.92. */
    quality?: number;
  }>;

/**
 * Paints the same image as `exportPng` on white and returns it as a JPEG (V-72 contract,
 * section 2), or null when nothing would draw. Rejects as `exportPng` does, and with a
 * `RangeError` when the quality is out of (0, 1].
 */
export async function exportJpeg(
  editor: Editor,
  options: ExportJpegOptions = {},
): Promise<Blob | null> {
  const quality = options.quality ?? 0.92;
  if (!(quality > 0 && quality <= 1)) {
    throw new RangeError(`exportJpeg: quality ${quality} is outside (0, 1]`);
  }
  const layer = await paintExport(editor, options, 'exportJpeg', 'JPEG');
  if (layer === null) return null;
  const { context, surface, width, height } = layer;
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalCompositeOperation = 'destination-over';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.restore();
  return encode(surface, 'image/jpeg', quality);
}
