import {
  SCENE_TEXT_STRIKETHROUGH_RISE,
  SCENE_TEXT_UNDERLINE_OFFSET,
  SCENE_TEXT_UNDERLINE_THICKNESS,
  type SceneTextRun,
} from '@vector-studio/contracts';
import type {
  ExportNode,
  ExportScene,
  PathStroke,
  SceneAffine,
  SceneBlendMode,
  SceneGradient,
  SceneImagePaint,
  ScenePaint,
  ScenePathGeometry,
} from '@vector-studio/editor-core';
import {
  applyEffects,
  blurredBackdrop,
  createLayer,
  deviceEffects,
  effectRect,
  hardenedCoverage,
  replaceBackdrop,
  type Context,
  type EffectPart,
  type Layer,
  type PlacedLayer,
  type Rect,
  type Surface,
} from './export-effects.js';
import { ExportImages } from './export-images.js';
import { planDecode } from './image-source.js';

// The Canvas 2D painter of export scenes: V-30 export contract
// (docs/plans/viz-v30-export-contract.md), section 3; V-32 (V32-E4) image paints, drawn after
// their images decode; V-45 effects, in export-effects.ts; and V-72, whose PDF takes pictures
// from it. export-image.ts and export-pdf.ts are its users.

/** Repetitions of a reflected or repeated gradient over a shape's extent, at most. */
const MAX_SPREAD_CYCLES = 4096;

/** The Canvas 2D (CSS) name of a blend mode: `colorDodge` → `color-dodge` (V35-E3). */
function cssBlendMode(mode: SceneBlendMode): string {
  return mode.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

export type Matrix = SceneAffine;

export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function invert(m: Matrix): Matrix | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!(Math.abs(det) > 1e-300) || !Number.isFinite(det)) return null;
  const [a, b, c, d, e, f] = m;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

function setMatrix(context: Context, m: Matrix): void {
  context.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
}

function cssColor(color: { r: number; g: number; b: number; a: number }): string {
  const byte = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);
  const alpha = Math.min(1, Math.max(0, color.a));
  return `rgba(${byte(color.r)}, ${byte(color.g)}, ${byte(color.b)}, ${alpha})`;
}

function pathOf(geometry: ScenePathGeometry): Path2D {
  const path = new Path2D();
  const p = geometry.points;
  let at = 0;
  for (const verb of geometry.verbs) {
    switch (verb) {
      case 'move':
        path.moveTo(p[at]!, p[at + 1]!);
        at += 2;
        break;
      case 'line':
        path.lineTo(p[at]!, p[at + 1]!);
        at += 2;
        break;
      case 'cubic':
        path.bezierCurveTo(p[at]!, p[at + 1]!, p[at + 2]!, p[at + 3]!, p[at + 4]!, p[at + 5]!);
        at += 6;
        break;
      case 'close':
        path.closePath();
        break;
    }
  }
  return path;
}

/**
 * The stops of `gradient` laid over `[t0, t1]` of its axis, as Canvas offsets in [0, 1] of that
 * range: `pad` keeps them, `reflect` and `repeat` repeat them (canvas gradients only pad).
 */
export function spreadStops(
  gradient: Pick<SceneGradient, 'stops' | 'spread'>,
  t0: number,
  t1: number,
): { offset: number; color: string }[] {
  const stops = gradient.stops;
  if (stops.length === 0) return [];
  const span = t1 - t0;
  const at = (t: number) => (t - t0) / span;
  if (gradient.spread === 'pad' || !(span > 0)) {
    return stops.map((stop) => ({ offset: stop.offset, color: cssColor(stop.color) }));
  }
  // Every stop of the cycles that touch [t0, t1], then cut at t0 and t1 with the colour
  // interpolated there, so partial first and last cycles keep their true colours.
  const first = Math.floor(t0);
  const last = Math.min(Math.ceil(t1), first + MAX_SPREAD_CYCLES);
  const points: { t: number; color: SceneGradient['stops'][number]['color'] }[] = [];
  for (let cycle = first; cycle < last; cycle += 1) {
    const mirrored = gradient.spread === 'reflect' && Math.abs(cycle % 2) === 1;
    const ordered = mirrored ? [...stops].reverse() : stops;
    // Each cycle holds its end stops' colours out to its own ends, so the colour switches at
    // the cycle boundary instead of blending into the next cycle (SVG `spreadMethod`).
    const inCycle = ordered.map((stop) => ({
      t: cycle + (mirrored ? 1 - stop.offset : stop.offset),
      color: stop.color,
    }));
    points.push({ t: cycle, color: inCycle[0]!.color }, ...inCycle, {
      t: cycle + 1,
      color: inCycle[inCycle.length - 1]!.color,
    });
  }
  const colorAt = (t: number) => {
    const after = points.findIndex((point) => point.t >= t);
    if (after <= 0) return points[after === 0 ? 0 : points.length - 1]!.color;
    const a = points[after - 1]!;
    const b = points[after]!;
    const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
    const mix = (x: number, y: number) => x + (y - x) * f;
    return {
      r: mix(a.color.r, b.color.r),
      g: mix(a.color.g, b.color.g),
      b: mix(a.color.b, b.color.b),
      a: mix(a.color.a, b.color.a),
    };
  };
  const end = Math.min(t1, last);
  const out = [{ offset: 0, color: cssColor(colorAt(t0)) }];
  for (const point of points) {
    if (point.t > t0 && point.t < end)
      out.push({ offset: at(point.t), color: cssColor(point.color) });
  }
  out.push({ offset: at(end), color: cssColor(colorAt(end)) });
  return out;
}

/** The pieces of `0..1` an `extend` axis draws: the image, and the edge texel held beyond it. */
export type Band = Readonly<{ u0: number; u1: number; s0: number; s1: number }>;

/**
 * The bands of one image axis of `size` pixels covering `[lo, hi]` in unit coordinates: the image
 * itself, and for `extend` its edge texel stretched below 0 and above 1 (clamp to edge, V32-K1).
 */
export function axisBands(wrap: 'extend' | 'decal', size: number, lo: number, hi: number): Band[] {
  const bands: Band[] = [{ u0: 0, u1: 1, s0: 0, s1: size }];
  if (wrap === 'extend') {
    if (lo < 0) bands.push({ u0: lo, u1: 0, s0: 0, s1: 1 });
    if (hi > 1) bands.push({ u0: 1, u1: hi, s0: size - 1, s1: size });
  }
  return bands;
}

function imageKeys(scene: ExportScene): string[] {
  const keys = new Set<string>();
  for (const node of scene.nodes.values()) {
    if (node.kind === 'path' && node.fill !== null && 'kind' in node.fill) {
      if (node.fill.kind === 'image') keys.add(node.fill.image);
    }
  }
  return [...keys];
}

/** V32-E4: the decodes an export runs at once. */
const EXPORT_DECODE_CONCURRENCY = 3;

/**
 * V32-E4: awaits a decode of each image the scene's fills name, with the checks and the V32-H1
 * options of the image source (header and caps, no colour conversion, EXIF orientation, at most
 * 4096 per side), but with premultiplied alpha: a canvas on a GPU that enlarges a bitmap of
 * straight alpha at high quality cuts its colours to the alpha (V-136). A key that is not in the
 * scene's table, fails a check or fails to decode is left out, and its paint draws nothing; the
 * export still succeeds. At most `EXPORT_DECODE_CONCURRENCY` decodes run at once, and the bitmaps
 * are closed on failure. Above `maxSide` an image is decoded to that longer side (V-182).
 */
export async function decodeImages(scene: ExportScene, maxSide = Infinity): Promise<ExportImages> {
  const out = new Map<string, ImageBitmap>();
  const images = new ExportImages(out, defaultSurface);
  const table = scene.images;
  if (table === undefined) return images;
  const keys = imageKeys(scene);
  const one = async (key: string) => {
    const asset = Object.hasOwn(table, key) ? table[key] : undefined;
    if (asset === undefined) return;
    try {
      const plan = planDecode(asset);
      if (!plan.ok) return;
      const shrink = Math.min(1, maxSide / Math.max(plan.width, plan.height));
      const width = Math.max(1, Math.round(plan.width * shrink));
      const height = Math.max(1, Math.round(plan.height * shrink));
      const bitmap = await createImageBitmap(plan.blob, {
        ...plan.options,
        ...(shrink < 1 ? { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' } : {}),
        premultiplyAlpha: 'premultiply',
      });
      if (bitmap.width !== width || bitmap.height !== height) {
        bitmap.close();
        return;
      }
      out.set(key, bitmap);
    } catch {
      // A failed decode leaves the paint out (V32-E4).
    }
  };
  let next = 0;
  const worker = async () => {
    while (next < keys.length) await one(keys[next++]!);
  };
  await Promise.all(
    Array.from({ length: Math.min(EXPORT_DECODE_CONCURRENCY, keys.length) }, () => worker()),
  );
  return images;
}

export class Painter {
  constructor(
    private readonly width: number,
    private readonly height: number,
    private readonly make: (width: number, height: number) => Surface,
    private readonly scene: ExportScene,
    private readonly images: ExportImages | null = null,
  ) {}

  layer(): Layer {
    return createLayer(this.make, this.width, this.height);
  }

  /**
   * Paints `layer` onto `context` at device scale with its origin at (`x`, `y`), with `alpha`
   * and blend mode `mode` (V35-E3).
   */
  composite(
    context: Context,
    layer: Surface,
    alpha: number,
    mode?: SceneBlendMode,
    x = 0,
    y = 0,
  ): void {
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = alpha;
    if (mode !== undefined && mode !== 'normal' && mode !== 'passThrough') {
      context.globalCompositeOperation = cssBlendMode(mode) as GlobalCompositeOperation;
    }
    context.drawImage(layer, x, y);
    context.restore();
  }

  /**
   * Set to paint only up to the background blur of node `id`, whose `blurredBackdrop` it then
   * holds as `result` (V72-P3).
   */
  capture: { readonly id: string; done: boolean; result: PlacedLayer | null } | null = null;

  /**
   * V45-P1 to P3: the content of effect root `node` under `m` with `part` of its effects, its
   * place in this target, and what its background blur needs. Null when nothing can reach the
   * target.
   */
  effectLayer(
    node: ExportNode,
    m: Matrix,
    part: EffectPart = 'all',
  ): Readonly<{
    rect: Rect;
    backgroundBlur: number;
    hard: () => Layer;
    result: () => Layer;
  }> | null {
    const { effects, contentBounds } = node;
    if (effects === undefined || contentBounds === undefined) return null;
    if (contentBounds.width === 0 && contentBounds.height === 0) return null;
    const device = deviceEffects(effects, m);
    const rect = effectRect(contentBounds, m, device, this.width, this.height);
    if (rect === null) return null;
    const inner = new Painter(rect.width, rect.height, this.make, this.scene, this.images);
    const content = inner.layer();
    inner.draw(content.context, node, multiply([1, 0, 0, 1, -rect.x, -rect.y], m));
    let coverage: Layer | null = null;
    const hard = () => (coverage ??= hardenedCoverage(this.make, content));
    return {
      rect,
      backgroundBlur: device.backgroundBlur,
      hard,
      result: () => applyEffects(this.make, content, device, hard, part),
    };
  }

  /**
   * V-45 contract, section 3: an effect root. Its content is painted by a painter of its own
   * layer, so content outside this target still casts into it, and nothing inside is cut at it.
   */
  effectRoot(context: Context, node: ExportNode, m: Matrix): void {
    const root = this.effectLayer(node, m);
    if (root === null) return;
    const { rect, backgroundBlur, hard } = root;
    if (backgroundBlur > 0) {
      const { width, height } = this;
      const blurred = blurredBackdrop(
        this.make,
        context,
        width,
        height,
        rect,
        hard(),
        backgroundBlur,
      );
      if (this.capture?.id === node.id) {
        this.capture.done = true;
        this.capture.result = blurred;
        return;
      }
      if (blurred !== null) replaceBackdrop(context, blurred, rect, hard(), node.opacity);
    }
    const { surface } = root.result();
    this.composite(context, surface, node.opacity, node.blendMode, rect.x, rect.y);
  }

  /**
   * Fills the current layer `source-in` with `gradient` under `m` (node to device): the layer
   * holds the shape in an opaque colour, so the result is the gradient inside the shape.
   */
  gradientInto(context: Context, gradient: SceneGradient, m: Matrix): void {
    const toDevice = multiply(m, gradient.transform);
    const toGradient = invert(toDevice);
    if (toGradient === null) {
      context.clearRect(0, 0, this.width, this.height);
      return;
    }
    // The device rectangle in gradient space: the extent the gradient must cover.
    const corners = [
      [0, 0],
      [this.width, 0],
      [this.width, this.height],
      [0, this.height],
    ].map(([x, y]) => ({
      x: toGradient[0] * x! + toGradient[2] * y! + toGradient[4],
      y: toGradient[1] * x! + toGradient[3] * y! + toGradient[5],
    }));
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    const box = {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    };
    if (gradient.kind === 'diamond') {
      this.diamondInto(context, gradient, toDevice, toGradient);
      return;
    }
    let canvasGradient: CanvasGradient;
    if (gradient.kind === 'angular') {
      // V133-S2: from the x axis clockwise, once round, whatever the spread.
      canvasGradient = context.createConicGradient(0, 0, 0);
      for (const stop of spreadStops({ stops: gradient.stops, spread: 'pad' }, 0, 1))
        canvasGradient.addColorStop(stop.offset, stop.color);
    } else if (gradient.kind === 'linear') {
      const t0 = gradient.spread === 'pad' ? 0 : Math.min(0, box.minX);
      const t1 = gradient.spread === 'pad' ? 1 : Math.max(1, box.maxX);
      canvasGradient = context.createLinearGradient(t0, 0, t1, 0);
      for (const stop of spreadStops(gradient, t0, t1))
        canvasGradient.addColorStop(stop.offset, stop.color);
    } else {
      const reach = Math.max(...corners.map((p) => Math.hypot(p.x, p.y)));
      const t1 = gradient.spread === 'pad' ? 1 : Math.max(1, reach);
      canvasGradient = context.createRadialGradient(0, 0, 0, 0, 0, t1);
      for (const stop of spreadStops(gradient, 0, t1))
        canvasGradient.addColorStop(stop.offset, stop.color);
    }
    context.save();
    context.globalCompositeOperation = 'source-in';
    setMatrix(context, toDevice);
    context.fillStyle = canvasGradient;
    context.fillRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
    context.restore();
  }

  /**
   * V133-X1: `gradientInto` for a diamond gradient, whose t is linear in each quarter about its
   * centre. The quarters are filled in whole pixels, each pixel with the quarter its centre lies
   * in, so that no antialiased edge shows where two of them meet.
   */
  private diamondInto(
    context: Context,
    gradient: SceneGradient,
    toDevice: Matrix,
    toGradient: Matrix,
  ): void {
    const { width, height } = this;
    const [a, b, c, d, e, f] = toGradient;
    const across = (x: number, y: number) => a * x + c * y + e;
    const down = (x: number, y: number) => b * x + d * y + f;
    const { surface, context: layer } = this.layer();
    const styles = new Map<string, CanvasGradient>();
    const style = (x: 1 | -1, y: 1 | -1) => {
      const key = `${x} ${y}`;
      let held = styles.get(key);
      if (held === undefined) {
        // t = u · X + v · Y from the centre: the canvas gradient runs along (u, v) to t = t1.
        const [u, v] = [x * a + y * b, x * c + y * d];
        const corners = [across(0, 0), across(width, 0), across(0, height), across(width, height)];
        const others = [down(0, 0), down(width, 0), down(0, height), down(width, height)];
        const reach = Math.max(...corners.map((at, i) => Math.abs(at) + Math.abs(others[i]!)));
        const t1 = gradient.spread === 'pad' ? 1 : Math.max(1, reach);
        const by = t1 / (u * u + v * v);
        const [centreX, centreY] = [toDevice[4], toDevice[5]];
        held = layer.createLinearGradient(centreX, centreY, centreX + u * by, centreY + v * by);
        for (const stop of spreadStops(gradient, 0, t1)) held.addColorStop(stop.offset, stop.color);
        styles.set(key, held);
      }
      return held;
    };
    // The first pixel of a row whose centre is past the point where `at0 + slope · X` is 0.
    const crossing = (at0: number, slope: number) =>
      slope === 0 ? 0 : Math.min(width, Math.max(0, Math.ceil(-at0 / slope - 0.5)));
    // Rows that are cut alike are filled together: all of them when the gradient is not turned.
    let runs: { x0: number; x1: number; sx: 1 | -1; sy: 1 | -1 }[] = [];
    let from = 0;
    let key = '';
    const flush = (to: number) => {
      for (const { x0, x1, sx, sy } of runs) {
        layer.fillStyle = style(sx, sy);
        layer.fillRect(x0, from, x1 - x0, to - from);
      }
      from = to;
    };
    for (let row = 0; row < height; row += 1) {
      const y = row + 0.5;
      const cuts = [0, crossing(across(0, y), a), crossing(down(0, y), b), width];
      cuts.sort((p, q) => p - q);
      const next: typeof runs = [];
      for (let i = 0; i < 3; i += 1) {
        const [x0, x1] = [cuts[i]!, cuts[i + 1]!];
        if (x1 <= x0) continue;
        const middle = (x0 + x1) / 2;
        next.push({ x0, x1, sx: across(middle, y) < 0 ? -1 : 1, sy: down(middle, y) < 0 ? -1 : 1 });
      }
      const nextKey = next.map(({ x0, sx, sy }) => `${x0} ${sx} ${sy}`).join();
      if (nextKey === key) continue;
      flush(row);
      runs = next;
      key = nextKey;
    }
    flush(height);
    context.save();
    context.globalCompositeOperation = 'source-in';
    this.composite(context, surface, 1);
    context.restore();
  }

  /** Paints `draw` (which fills or strokes in `style`) with `paint` under `m`. */
  paint(context: Context, paint: ScenePaint, m: Matrix, draw: (target: Context) => void): void {
    if (!('kind' in paint)) {
      context.save();
      setMatrix(context, m);
      context.fillStyle = cssColor(paint);
      context.strokeStyle = cssColor(paint);
      draw(context);
      context.restore();
      return;
    }
    // An image paint is a fill only (V32-S2) and `imageFill` draws it; it never reaches a stroke.
    if (paint.kind === 'image') return;
    const { surface, context: layer } = this.layer();
    setMatrix(layer, m);
    layer.fillStyle = '#000';
    layer.strokeStyle = '#000';
    draw(layer);
    this.gradientInto(layer, paint, m);
    this.composite(context, surface, 1);
  }

  /**
   * V32-E4: fills the shape of `geometry` (node space, mapped to the device by `m`) with an image
   * paint, its values applied to the image before it is scaled (V134-X1). `repeat` is a canvas
   * pattern placed by `setTransform`; `extend` and `decal` are `drawImage` under the shape's clip,
   * `decal` only where the image is (so it clips to the image rectangle too) and `extend` also
   * holding the edge texels beyond it. A pair with one repeating axis is the repeat-x or repeat-y
   * pattern, which leaves the other axis `decal`.
   */
  imageFill(
    context: Context,
    paint: SceneImagePaint,
    m: Matrix,
    path: Path2D,
    geometry: ScenePathGeometry,
  ): void {
    const toNode = invert(paint.transform);
    if (toNode === null) return;
    const bitmap = this.images?.source(paint) ?? null;
    if (bitmap === null || bitmap.width < 1 || bitmap.height < 1) return;
    context.save();
    try {
      setMatrix(context, m);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      if (paint.wrapX === 'repeat' || paint.wrapY === 'repeat') {
        const mode =
          paint.wrapX === 'repeat' && paint.wrapY === 'repeat'
            ? 'repeat'
            : paint.wrapX === 'repeat'
              ? 'repeat-x'
              : 'repeat-y';
        const pattern = context.createPattern(bitmap, mode);
        if (pattern === null) return;
        // Pattern space to node space: image pixels to the unit square, then the paint's map.
        const t = multiply(paint.transform, [1 / bitmap.width, 0, 0, 1 / bitmap.height, 0, 0]);
        pattern.setTransform(new DOMMatrix([t[0], t[1], t[2], t[3], t[4], t[5]]));
        context.fillStyle = pattern;
        context.fill(path, geometry.fillRule);
        return;
      }
      context.clip(path, geometry.fillRule);
      // The shape's extent in the image's unit space, which the `extend` bands must cover.
      const p = geometry.points;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let at = 0; at + 1 < p.length; at += 2) {
        minX = Math.min(minX, p[at]!);
        maxX = Math.max(maxX, p[at]!);
        minY = Math.min(minY, p[at + 1]!);
        maxY = Math.max(maxY, p[at + 1]!);
      }
      if (!(minX <= maxX && minY <= maxY)) return;
      const corners = [
        [minX, minY],
        [maxX, minY],
        [maxX, maxY],
        [minX, maxY],
      ].map(([x, y]) => ({
        x: toNode[0] * x! + toNode[2] * y! + toNode[4],
        y: toNode[1] * x! + toNode[3] * y! + toNode[5],
      }));
      const us = corners.map((c) => c.x);
      const vs = corners.map((c) => c.y);
      const xs = axisBands(paint.wrapX, bitmap.width, Math.min(...us), Math.max(...us));
      const ys = axisBands(paint.wrapY, bitmap.height, Math.min(...vs), Math.max(...vs));
      // Unit square to device: the image is drawn in unit coordinates, sampled in pixels.
      setMatrix(context, multiply(m, paint.transform));
      for (const y of ys) {
        for (const x of xs) {
          context.drawImage(
            bitmap,
            x.s0,
            y.s0,
            x.s1 - x.s0,
            y.s1 - y.s0,
            x.u0,
            y.u0,
            x.u1 - x.u0,
            y.u1 - y.u0,
          );
        }
      }
    } finally {
      context.restore();
    }
  }

  /**
   * V71-E5: a path whose stroke lies on one side of its edge, in a layer of its own so that cutting
   * the stroke, drawn at twice its width, erases nothing below. Inside, the fill floods the layer
   * below the stroke and both are cut to the shape at once, so no fill shows around the stroke.
   * Outside, the shape is cut out of the stroke and the fill, cut to the shape, is added. Every cut
   * draws the same bitmap of the shape: a browser can antialias one path differently from one
   * composite operation to the next, and then the two coverages would not sum to 1 along the edge.
   */
  alignedPath(
    context: Context,
    fill: ScenePaint | null,
    stroke: PathStroke,
    m: Matrix,
    path: Path2D,
    geometry: ScenePathGeometry,
  ): void {
    const { surface: shape, context: mask } = this.layer();
    setMatrix(mask, m);
    mask.fillStyle = '#000';
    mask.fill(path, geometry.fillRule);
    const cut = (target: Context, operation: 'destination-in' | 'destination-out') => {
      target.globalCompositeOperation = operation;
      this.composite(target, shape, 1);
    };
    const { surface, context: layer } = this.layer();
    const inside = stroke.align === 'inside';
    if (inside && fill !== null) this.flood(layer, fill, m, geometry);
    this.paint(layer, stroke.color, m, (target) => {
      this.strokeStyle(target, { ...stroke, width: 2 * stroke.width });
      target.stroke(path);
    });
    cut(layer, inside ? 'destination-in' : 'destination-out');
    if (!inside && fill !== null) {
      const { surface: filled, context: target } = this.layer();
      this.flood(target, fill, m, geometry);
      cut(target, 'destination-in');
      layer.globalCompositeOperation = 'lighter';
      this.composite(layer, filled, 1);
    }
    this.composite(context, surface, 1);
  }

  /**
   * Covers the pixels of `geometry` under `m`, and more, with `fill`, on an empty layer that the
   * caller cuts to the shape.
   */
  flood(context: Context, fill: ScenePaint, m: Matrix, geometry: ScenePathGeometry): void {
    if (!('kind' in fill) || fill.kind !== 'image') {
      this.paint(context, fill, m, (target) => {
        target.setTransform(1, 0, 0, 1, 0, 0);
        target.fillRect(0, 0, this.width, this.height);
      });
      return;
    }
    // The box of the shape and 2 px around it: an antialiased edge reaches past the shape.
    const by = 2 / Math.max(Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), 1e-6);
    const xs = geometry.points.filter((_, i) => i % 2 === 0);
    const ys = geometry.points.filter((_, i) => i % 2 === 1);
    const least = (values: number[]) => values.reduce((a, b) => Math.min(a, b), Infinity) - by;
    const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b), -Infinity) + by;
    const [x0, y0, x1, y1] = [least(xs), least(ys), most(xs), most(ys)];
    const box: ScenePathGeometry = {
      kind: 'path',
      verbs: ['move', 'line', 'line', 'line', 'close'],
      points: [x0, y0, x1, y0, x1, y1, x0, y1],
      fillRule: 'nonzero',
    };
    // The image and its extended edge texels are drawn side by side; added, their antialiased
    // edges sum to the full coverage, but for rounding in the browser (contract section 11).
    context.save();
    context.globalCompositeOperation = 'lighter';
    this.imageFill(context, fill, m, pathOf(box), box);
    context.restore();
  }

  strokeStyle(target: Context, stroke: PathStroke): void {
    target.lineWidth = stroke.width;
    target.lineCap = stroke.cap;
    target.lineJoin = stroke.join;
    target.miterLimit = stroke.miterLimit;
    const dash = stroke.dash;
    if (dash !== undefined && dash !== null && dash.pattern.length > 0) {
      target.setLineDash([...dash.pattern]);
      target.lineDashOffset = dash.phase;
    }
  }

  /** Applies a container's clip to `context` under `m`; false when it covers nothing. */
  clip(context: Context, node: Extract<ExportNode, { kind: 'container' }>, m: Matrix): boolean {
    const clip = node.clip;
    if (clip === null) return true;
    if (clip.kind === 'rect') {
      setMatrix(context, m);
      if (node.clipOutline !== undefined) {
        context.clip(pathOf(node.clipOutline));
        return true;
      }
      context.beginPath();
      context.rect(clip.x, clip.y, clip.width, clip.height);
      context.clip();
      return true;
    }
    const id = node.children[0];
    const source = id === undefined ? undefined : this.scene.nodes.get(id);
    if (source?.kind !== 'path') return false;
    setMatrix(context, multiply(m, source.transform));
    context.clip(pathOf(source.geometry), source.geometry.fillRule);
    return true;
  }

  node(context: Context, id: string, parent: Matrix): void {
    const node = this.scene.nodes.get(id);
    if (node === undefined || !(node.opacity > 0) || this.capture?.done === true) return;
    const m = multiply(parent, node.transform);
    if (node.effects !== undefined) {
      this.effectRoot(context, node, m);
      return;
    }
    // Isolated opacity (E25-K1, and the P3 joint draw of a leaf), a blend root or an isolating
    // container (V35-E3): one layer, composited once with the node's opacity and mode.
    const mode = node.blendMode;
    if (node.opacity < 1 || (mode !== undefined && mode !== 'passThrough')) {
      const { surface, context: layer } = this.layer();
      this.draw(layer, node, m);
      this.composite(context, surface, node.opacity, mode);
      return;
    }
    this.draw(context, node, m);
  }

  draw(context: Context, node: ExportNode, m: Matrix): void {
    switch (node.kind) {
      case 'container': {
        context.save();
        if (this.clip(context, node, m)) {
          const children = node.clip?.kind === 'mask' ? node.children.slice(1) : node.children;
          for (const child of children) this.node(context, child, m);
        }
        context.restore();
        return;
      }
      case 'path': {
        const path = pathOf(node.geometry);
        if (node.stroke?.align !== undefined && node.stroke.width > 0) {
          this.alignedPath(context, node.fill, node.stroke, m, path, node.geometry);
          return;
        }
        if (node.fill !== null) {
          const fill = node.fill;
          if ('kind' in fill && fill.kind === 'image') {
            this.imageFill(context, fill, m, path, node.geometry);
          } else {
            this.paint(context, fill, m, (target) => target.fill(path, node.geometry.fillRule));
          }
        }
        const stroke = node.stroke;
        if (stroke !== null && stroke.width > 0) {
          this.paint(context, stroke.color, m, (target) => {
            this.strokeStyle(target, stroke);
            target.stroke(path);
          });
        }
        return;
      }
      case 'text': {
        for (let first = 0; first < node.runs.length;) {
          // V85-E4: consecutive runs of one composed gradient are painted together.
          const color = node.runs[first]!.color;
          let end = first + 1;
          while (node.runs[end]?.color === color) end += 1;
          const runs = node.runs.slice(first, end);
          this.paint(context, color, m, (target) => {
            for (const run of runs) textRun(target, run);
          });
          first = end;
        }
        return;
      }
    }
  }
}

/** Draws a run in the target's fill style: its glyphs and bars (V49-E4, V70-E8). */
function textRun(target: Context, run: SceneTextRun): void {
  target.textBaseline = 'alphabetic';
  target.textAlign = 'left';
  target.direction = 'ltr';
  const face = `${run.italic === true ? 'italic ' : ''}${run.weight === undefined ? '' : `${run.weight} `}`;
  target.font = `${face}${run.size}px ${run.fontList}`;
  const fillBar = (bar: typeof run.underline, top: number) => {
    if (bar === undefined || run.clusters.length === 0) return;
    const y = run.clusters[0]!.y + top * run.size;
    target.fillRect(bar.x, y, bar.width, SCENE_TEXT_UNDERLINE_THICKNESS * run.size);
  };
  // The underline goes under the text and the strikethrough over it.
  fillBar(run.underline, SCENE_TEXT_UNDERLINE_OFFSET);
  for (const cluster of run.clusters) target.fillText(cluster.text, cluster.x, cluster.y);
  fillBar(run.strikethrough, -SCENE_TEXT_STRIKETHROUGH_RISE);
}

export function defaultSurface(width: number, height: number): Surface {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return new OffscreenCanvas(width, height);
}

/** Encodes `surface` as `type`; an `Error` when the browser answers with another type. */
export async function encode(surface: Surface, type: string, quality?: number): Promise<Blob> {
  const blob =
    'convertToBlob' in surface
      ? await surface.convertToBlob({ type, ...(quality === undefined ? {} : { quality }) })
      : await new Promise<Blob | null>((resolve) => {
          surface.toBlob((value) => resolve(value), type, quality);
        });
  if (blob === null || (blob.type !== '' && blob.type !== type)) {
    throw new Error(`this browser cannot write ${type}`);
  }
  return blob;
}

/** V45-P6: no effect is left out silently. */
export function requireFilter(scene: ExportScene, context: Context, what: string): void {
  const blurs = [...scene.nodes.values()].some((node) =>
    node.effects?.some((effect) => effect.sigma > 0),
  );
  if (blurs && !('filter' in context)) {
    throw new Error(`this browser cannot draw shadows and blurs in a ${what}`);
  }
}
