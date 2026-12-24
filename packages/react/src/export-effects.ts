import type { SceneAffine, SceneEffect } from '@vector-studio/editor-core';

// V-45 contract (docs/plans/viz-v45-export-effects-contract.md), section 3: node effects in the
// PNG export, with Canvas 2D compositing and its `filter: blur()`. `L` is a root's content at
// opacity 1 and `h` its hardened coverage (V-36 contract, section 4.1).

export type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Surface = HTMLCanvasElement | OffscreenCanvas;
export type MakeSurface = (width: number, height: number) => Surface;
export type Layer = Readonly<{ surface: Surface; context: Context; width: number; height: number }>;

type Shadow = Extract<SceneEffect, { kind: 'dropShadow' | 'innerShadow' }>;
export type Rect = Readonly<{ x: number; y: number; width: number; height: number }>;

/** V45-P6: the largest side and pixel count of a scratch surface. */
const MAX_LAYER_SIDE = 32_767;
const MAX_LAYER_PIXELS = 2 ** 28;
/** V45-P2: the largest σ blurred at full size; Chromium clamps `blur()` above about 532 px. */
const MAX_BLUR_SIGMA = 128;

/** A transparent `width` × `height` surface; a `RangeError` above V45-P6's limits. */
export function createLayer(make: MakeSurface, width: number, height: number): Layer {
  if (width > MAX_LAYER_SIDE || height > MAX_LAYER_SIDE || width * height > MAX_LAYER_PIXELS) {
    throw new RangeError(`exportPng: a layer of ${width} × ${height} px is too large`);
  }
  const surface = make(width, height);
  // With some DOM lib versions (the reference PC's), `getContext('2d')` on the surface union
  // includes the other context kinds (TS2322); with others the assertion is a no-op.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
  const context = surface.getContext('2d') as Context | null;
  if (context === null) throw new Error('exportPng: no 2d context');
  return { surface, context, width, height };
}

function cssRgb(color: { r: number; g: number; b: number }, alpha: number): string {
  const byte = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);
  return `rgba(${byte(color.r)}, ${byte(color.g)}, ${byte(color.b)}, ${Math.min(1, Math.max(0, alpha))})`;
}

/** A root's effects in device pixels under its node-to-device matrix (V45-P2). */
export type DeviceEffects = Readonly<{
  shadows: readonly Readonly<{
    kind: Shadow['kind'];
    color: Shadow['color'];
    dx: number;
    dy: number;
    sigma: number;
  }>[];
  layerBlur: number;
  backgroundBlur: number;
}>;

export function deviceEffects(effects: readonly SceneEffect[], m: SceneAffine): DeviceEffects {
  // The largest singular value of the linear part (E41-S9).
  const [a, b, c, d] = m;
  const scale = (Math.hypot(a + d, b - c) + Math.hypot(a - d, b + c)) / 2;
  const sigmaOf = (kind: SceneEffect['kind']) =>
    (effects.find((effect) => effect.kind === kind)?.sigma ?? 0) * scale;
  return {
    shadows: effects
      .filter((effect): effect is Shadow => 'color' in effect)
      .map(({ kind, color, offsetX, offsetY, sigma }) => ({
        kind,
        color,
        dx: a * offsetX + c * offsetY,
        dy: b * offsetX + d * offsetY,
        sigma: sigma * scale,
      })),
    layerBlur: sigmaOf('layerBlur'),
    backgroundBlur: sigmaOf('backgroundBlur'),
  };
}

/**
 * V45-P1: the device rectangle of a root's layer: its content's device box grown by the output
 * reach, cut to the `width` × `height` target grown by the sample reach, in whole pixels. Null
 * when nothing of the root can reach the target.
 */
export function effectRect(
  content: Rect,
  m: SceneAffine,
  effects: DeviceEffects,
  width: number,
  height: number,
): Rect | null {
  let output = 0;
  let sample = 0;
  for (const { kind, dx, dy, sigma } of effects.shadows) {
    const reach = 3 * sigma + Math.hypot(dx, dy);
    sample = Math.max(sample, reach);
    if (kind === 'dropShadow') output = Math.max(output, reach);
  }
  output += 3 * effects.layerBlur;
  sample += 3 * effects.layerBlur;
  const right = content.x + content.width;
  const bottom = content.y + content.height;
  const corners = [
    [content.x, content.y],
    [right, content.y],
    [right, bottom],
    [content.x, bottom],
  ];
  const xs = corners.map(([x, y]) => m[0] * x! + m[2] * y! + m[4]);
  const ys = corners.map(([x, y]) => m[1] * x! + m[3] * y! + m[5]);
  const x0 = Math.floor(Math.max(Math.min(...xs) - output, -sample)) - 1;
  const y0 = Math.floor(Math.max(Math.min(...ys) - output, -sample)) - 1;
  const x1 = Math.ceil(Math.min(Math.max(...xs) + output, width + sample)) + 1;
  const y1 = Math.ceil(Math.min(Math.max(...ys) + output, height + sample)) + 1;
  // The extra pixel on each side can make a box that misses the target look non-empty; it then
  // paints nothing visible.
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

/** A surface that stands for one `fx` × `fy` times larger, with the σ to blur it at. */
type Shrunk = Readonly<{
  surface: Surface;
  width: number;
  height: number;
  fx: number;
  fy: number;
  sigma: number;
}>;

/** V45-P2: halves `source` until σ is at most `MAX_BLUR_SIGMA`. */
function shrink(make: MakeSurface, source: Omit<Layer, 'context'>, sigma: number): Shrunk {
  let { surface, width, height } = source;
  let at = sigma;
  while (at > MAX_BLUR_SIGMA) {
    const next = createLayer(make, Math.ceil(width / 2), Math.ceil(height / 2));
    next.context.drawImage(surface, 0, 0, next.width, next.height);
    ({ surface, width, height } = next);
    at /= 2;
  }
  return {
    surface,
    width,
    height,
    fx: source.width / width,
    fy: source.height / height,
    sigma: at,
  };
}

/**
 * Draws `source` blurred onto `target` with its origin at (`dx`, `dy`), under the target's
 * composite operation and alpha. The blur's tail past the source's edges is drawn too.
 */
function drawBlurred(
  make: MakeSurface,
  target: Context,
  source: Shrunk,
  dx: number,
  dy: number,
): void {
  const { surface, width, height, fx, fy, sigma } = source;
  const filter = sigma > 0 ? `blur(${sigma.toFixed(4)}px)` : 'none';
  if (fx === 1 && fy === 1) {
    if (sigma > 0) target.filter = filter;
    target.drawImage(surface, dx, dy);
    if (sigma > 0) target.filter = 'none';
    return;
  }
  const pad = Math.ceil(3 * sigma) + 1;
  const blurred = createLayer(make, width + 2 * pad, height + 2 * pad);
  blurred.context.filter = filter;
  blurred.context.drawImage(surface, pad, pad);
  target.drawImage(
    blurred.surface,
    dx - pad * fx,
    dy - pad * fy,
    blurred.width * fx,
    blurred.height * fy,
  );
}

/** `h = min(128 α, 1)` of `content` in black: its alpha added to itself seven times (V45-P3). */
export function hardenedCoverage(make: MakeSurface, content: Layer): Layer {
  const { width, height } = content;
  const layer = createLayer(make, width, height);
  const { context } = layer;
  context.drawImage(content.surface, 0, 0);
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = '#000';
  context.fillRect(0, 0, width, height);
  context.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 7; i += 1) context.drawImage(layer.surface, 0, 0);
  return layer;
}

/**
 * What `applyEffects` draws: everything, or only the drop shadows or only the inner shadows (a
 * PDF keeps the content between them as vectors, V72-P2).
 */
export type EffectPart = 'all' | 'dropShadow' | 'innerShadow';

/**
 * V45-P3: `content` with its drop shadows under it and its inner shadows over it, in list order,
 * and then the layer blur over the result. `hard` gives the content's hardened coverage.
 */
export function applyEffects(
  make: MakeSurface,
  content: Layer,
  effects: DeviceEffects,
  hard: () => Layer,
  part: EffectPart = 'all',
): Layer {
  const { width, height } = content;
  let result = content;
  if (effects.shadows.length > 0 || part !== 'all') {
    result = createLayer(make, width, height);
    for (const { kind, color, dx, dy, sigma } of effects.shadows) {
      if (kind !== 'dropShadow' || part === 'innerShadow') continue;
      const tinted = createLayer(make, width, height);
      tinted.context.drawImage(content.surface, 0, 0);
      tinted.context.globalCompositeOperation = 'source-in';
      tinted.context.fillStyle = cssRgb(color, 1);
      tinted.context.fillRect(0, 0, width, height);
      result.context.globalAlpha = Math.min(1, Math.max(0, color.a));
      drawBlurred(make, result.context, shrink(make, tinted, sigma), dx, dy);
      result.context.globalAlpha = 1;
    }
    if (part === 'all') result.context.drawImage(content.surface, 0, 0);
    for (const { kind, color, dx, dy, sigma } of effects.shadows) {
      if (kind !== 'innerShadow' || part === 'dropShadow') continue;
      // colour × (1 − blurred, moved h) × h.
      const edge = createLayer(make, width, height);
      edge.context.fillStyle = cssRgb(color, color.a);
      edge.context.fillRect(0, 0, width, height);
      edge.context.globalCompositeOperation = 'destination-out';
      drawBlurred(make, edge.context, shrink(make, hard(), sigma), dx, dy);
      edge.context.globalCompositeOperation = 'destination-in';
      edge.context.drawImage(hard().surface, 0, 0);
      result.context.drawImage(edge.surface, 0, 0);
    }
  }
  if (effects.layerBlur > 0) {
    const blurred = createLayer(make, width, height);
    drawBlurred(make, blurred.context, shrink(make, result, effects.layerBlur), 0, 0);
    result = blurred;
  }
  return result;
}

/** A layer with its origin in its target. */
export type PlacedLayer = Readonly<{ layer: Layer; x: number; y: number }>;

/**
 * V45-P5's `blur(P) × h`: what `target` (a `width` × `height` image, its edge pixels repeated
 * beyond it) holds, blurred, under `hard`, the hardened coverage of the root layer at `rect`.
 * Null when the root misses the image.
 */
export function blurredBackdrop(
  make: MakeSurface,
  target: Context,
  width: number,
  height: number,
  rect: Rect,
  hard: Layer,
  sigma: number,
): PlacedLayer | null {
  // The glass inside the image, and the part of the image its blur reads.
  const cut = (x0: number, y0: number, x1: number, y1: number): Rect => {
    const x = Math.max(0, x0);
    const y = Math.max(0, y0);
    return { x, y, width: Math.min(width, x1) - x, height: Math.min(height, y1) - y };
  };
  const glass = cut(rect.x, rect.y, rect.x + rect.width, rect.y + rect.height);
  if (!(glass.width > 0 && glass.height > 0)) return null;
  const reach = Math.ceil(3 * sigma) + 1;
  const right = glass.x + glass.width + reach;
  const bottom = glass.y + glass.height + reach;
  const read = cut(glass.x - reach, glass.y - reach, right, bottom);
  const crop = createLayer(make, read.width, read.height);
  crop.context.drawImage(target.canvas, -read.x, -read.y);
  const small = shrink(make, crop, sigma);

  // The edge pixels repeated out to the reach, on the sides where the image ends inside it.
  const left = Math.ceil(Math.max(0, reach - glass.x) / small.fx);
  const top = Math.ceil(Math.max(0, reach - glass.y) / small.fy);
  const columns = [
    { from: 0, size: small.width, to: left, span: small.width },
    { from: 0, size: 1, to: 0, span: left },
    {
      from: small.width - 1,
      size: 1,
      to: left + small.width,
      span: Math.ceil(Math.max(0, right - width) / small.fx),
    },
  ].filter(({ span }) => span > 0);
  const rows = [
    { from: 0, size: small.height, to: top, span: small.height },
    { from: 0, size: 1, to: 0, span: top },
    {
      from: small.height - 1,
      size: 1,
      to: top + small.height,
      span: Math.ceil(Math.max(0, bottom - height) / small.fy),
    },
  ].filter(({ span }) => span > 0);
  const total = (bands: readonly { span: number }[]) => bands.reduce((n, { span }) => n + span, 0);
  const extended = createLayer(make, total(columns), total(rows));
  extended.context.imageSmoothingEnabled = false;
  for (const row of rows) {
    for (const column of columns) {
      extended.context.drawImage(
        small.surface,
        column.from,
        row.from,
        column.size,
        row.size,
        column.to,
        row.to,
        column.span,
        row.span,
      );
    }
  }

  const blurred = createLayer(make, glass.width, glass.height);
  drawBlurred(
    make,
    blurred.context,
    { ...small, surface: extended.surface, width: extended.width, height: extended.height },
    read.x - left * small.fx - glass.x,
    read.y - top * small.fy - glass.y,
  );
  blurred.context.globalCompositeOperation = 'destination-in';
  blurred.context.drawImage(hard.surface, rect.x - glass.x, rect.y - glass.y);
  return { layer: blurred, x: glass.x, y: glass.y };
}

/**
 * V45-P5: draws `blurred` (from `blurredBackdrop`) into `target` in place of what is there:
 * `P ← blur(P) × k + P × (1 − k)` with `k = h × opacity`, under the target's clip.
 */
export function replaceBackdrop(
  target: Context,
  blurred: PlacedLayer,
  rect: Rect,
  hard: Layer,
  opacity: number,
): void {
  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.globalAlpha = opacity;
  target.globalCompositeOperation = 'destination-out';
  target.drawImage(hard.surface, rect.x, rect.y);
  target.globalCompositeOperation = 'lighter';
  target.drawImage(blurred.layer.surface, blurred.x, blurred.y);
  target.restore();
}
