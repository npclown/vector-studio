import type {
  Editor,
  ExportNode,
  ExportScene,
  PathStroke,
  SceneBlendMode,
  SceneClip,
  SceneGradient,
  SceneImagePaint,
  ScenePaint,
  ScenePathGeometry,
} from '@vector-studio/editor-core';
import type { EffectPart, Layer } from './export-effects.js';
import {
  decodeImages,
  defaultSurface,
  encode,
  invert,
  multiply,
  Painter,
  requireFilter,
  type Bitmaps,
  type Matrix,
} from './export-painter.js';
import { pdfMatrix, pdfNumber, PdfFile } from './pdf-file.js';

// V-72 contract (docs/plans/viz-v72-export-formats-contract.md), section 3: a PDF of export
// scenes. Paths, gradients, images, clips, opacity and blend modes are PDF operators; text,
// shadows, blurs and a few paints are pictures from the PNG painter (V72-P3).

/** What `exportPdf` exports. */
export type ExportPdfOptions = Readonly<{
  /** One page with these nodes, as `exportPng` takes them; omitted: the active page's. */
  ids?: readonly string[];
  /** One PDF page per entry, each an `ids` list. Not together with `ids`. */
  pages?: readonly (readonly string[])[];
}>;

/** V72-P1: the largest side of a PDF page, in points. */
const MAX_PAGE_SIDE = 14_400;
/** V72-P3: the pixels per unit of a picture, and its limits. */
const PICTURE_SCALE = 4;
const PICTURE_MAX_SIDE = 8192;
const PICTURE_MAX_PIXELS = 2 ** 24;
/** How far outside the unit square a shape still counts as inside a gradient or image. */
const UNIT_SLACK = 1e-4;

/** The least length that a dashed outline runs on past its start (`dashedOutline`). */
const MIN_RUN_ON = 0.01;

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

type Point = readonly [number, number];
type Dash = NonNullable<PathStroke['dash']>;

type Box = Readonly<{ minX: number; minY: number; maxX: number; maxY: number }>;
type PathNode = Extract<ExportNode, { kind: 'path' }>;
type Color = SceneGradient['stops'][number]['color'];

function mapBox({ minX, minY, maxX, maxY }: Box, m: Matrix): Box {
  const corners = [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ];
  const xs = corners.map(([x, y]) => m[0] * x! + m[2] * y! + m[4]);
  const ys = corners.map(([x, y]) => m[1] * x! + m[3] * y! + m[5]);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

const grow = (box: Box, by: number): Box => ({
  minX: box.minX - by,
  minY: box.minY - by,
  maxX: box.maxX + by,
  maxY: box.maxY + by,
});

const union = (a: Box, b: Box): Box => ({
  minX: Math.min(a.minX, b.minX),
  minY: Math.min(a.minY, b.minY),
  maxX: Math.max(a.maxX, b.maxX),
  maxY: Math.max(a.maxY, b.maxY),
});

/** What two boxes share, or null when they do not overlap. */
function intersect(a: Box, b: Box): Box | null {
  const box = {
    minX: Math.max(a.minX, b.minX),
    minY: Math.max(a.minY, b.minY),
    maxX: Math.min(a.maxX, b.maxX),
    maxY: Math.min(a.maxY, b.maxY),
  };
  return box.minX < box.maxX && box.minY < box.maxY ? box : null;
}

/** A box that holds what path or text `node` draws in its own space, or null for nothing. */
function leafBox(node: Exclude<ExportNode, { kind: 'container' }>): Box | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number, by: number) => {
    minX = Math.min(minX, x - by);
    minY = Math.min(minY, y - by);
    maxX = Math.max(maxX, x + by);
    maxY = Math.max(maxY, y + by);
  };
  if (node.kind === 'text') {
    // As V45-S3: twice the size around the pen range holds the glyphs.
    for (const run of node.runs) {
      for (const { x, y, advance } of run.clusters) {
        add(x, y, 2 * run.size);
        add(x + advance, y, 2 * run.size);
      }
    }
  } else {
    const { stroke } = node;
    // V71-G2: an inside stroke stays in the shape, and an outside one reaches out its whole width.
    const width = stroke === null || stroke.align === 'inside' ? 0 : stroke.width;
    const reach =
      (stroke?.align === 'outside' ? width : width / 2) *
      Math.max(1.5, stroke?.join === 'miter' ? stroke.miterLimit : 1);
    const p = node.geometry.points;
    for (let at = 0; at + 1 < p.length; at += 2) add(p[at]!, p[at + 1]!, reach);
  }
  return minX <= maxX ? { minX, minY, maxX, maxY } : null;
}

function pathOperators({ verbs, points }: ScenePathGeometry, m: Matrix = IDENTITY): string {
  const parts: string[] = [];
  let at = 0;
  const pairs = (count: number): string => {
    const out: string[] = [];
    for (let i = 0; i < count; i += 1, at += 2) {
      const x = points[at]!;
      const y = points[at + 1]!;
      out.push(pdfNumber(m[0] * x + m[2] * y + m[4]), pdfNumber(m[1] * x + m[3] * y + m[5]));
    }
    return out.join(' ');
  };
  for (const verb of verbs) {
    if (verb === 'move') parts.push(`${pairs(1)} m`);
    else if (verb === 'line') parts.push(`${pairs(1)} l`);
    else if (verb === 'cubic') parts.push(`${pairs(3)} c`);
    else parts.push('h');
  }
  return parts.join('\n');
}

/** How much of a dash is left where a subpath starts, 0 in a gap (the pattern at E24-K1's phase). */
function dashAtStart({ pattern, phase }: Dash): number {
  const lengths = pattern.length % 2 === 1 ? [...pattern, ...pattern] : pattern;
  const period = lengths.reduce((total, length) => total + length, 0);
  if (!(period > 0)) return 0;
  let at = ((phase % period) + period) % period;
  for (const [index, length] of lengths.entries()) {
    if (at < length) return index % 2 === 0 ? length - at : 0;
    at -= length;
  }
  return 0;
}

/** The first `length` or less of the segment from `p` through `rest`, with the verb's points. */
function beginning(p: Point, rest: readonly Point[], length: number): Point[] | null {
  const legs = rest.map(([x, y], i) => {
    const [fromX, fromY] = i === 0 ? p : rest[i - 1]!;
    return Math.hypot(x - fromX, y - fromY);
  });
  // A curve is no longer than its degree times the longest leg of its control polygon.
  const bound = rest.length * Math.max(...legs);
  if (!(bound > 0)) return null;
  const t = Math.min(1, length / bound);
  const out: Point[] = [];
  let points: readonly Point[] = [p, ...rest];
  while (points.length > 1) {
    const [first, ...others] = points;
    points = others.map(([x, y], i): Point => {
      const [fromX, fromY] = i === 0 ? first! : others[i - 1]!;
      return [fromX + (x - fromX) * t, fromY + (y - fromY) * t];
    });
    out.push(points[0]!);
  }
  return out;
}

/**
 * The outline that a dashed stroke follows. PDFium does not join the last dash of a closed subpath
 * to the first one, as the canvas and the PNG do (E24-K4), and leaves a notch in the corner. So
 * where a dash is drawn at the start point, the subpath is not closed but runs on over a part of
 * that dash: the last dash turns the corner, and nothing new is painted. In a gap at the start
 * there is nothing to join.
 */
function dashedOutline(geometry: ScenePathGeometry, stroke: PathStroke): ScenePathGeometry {
  const { dash } = stroke;
  const over = Math.min(dash == null ? 0 : dashAtStart(dash), stroke.width);
  if (!(over >= MIN_RUN_ON)) return geometry;
  const verbs: ScenePathGeometry['verbs'][number][] = [];
  const points: number[] = [];
  let next = 0;
  let start: Point = [0, 0];
  let at = start;
  let first: Point[] | null = null;
  for (const verb of geometry.verbs) {
    if (verb === 'close') {
      if (first === null) {
        verbs.push(verb);
      } else {
        if (at[0] !== start[0] || at[1] !== start[1]) {
          verbs.push('line');
          points.push(...start);
        }
        verbs.push(first.length === 1 ? 'line' : 'cubic');
        points.push(...first.flat());
      }
      at = start;
      continue;
    }
    const count = verb === 'cubic' ? 3 : 1;
    const own = Array.from({ length: count }, (_, i): Point => [
      geometry.points[next + 2 * i]!,
      geometry.points[next + 2 * i + 1]!,
    ]);
    next += 2 * count;
    if (verb === 'move') {
      start = own[0]!;
      first = null;
    } else {
      first ??= beginning(at, own, over);
    }
    at = own[count - 1]!;
    verbs.push(verb);
    points.push(...own.flat());
  }
  return { ...geometry, verbs, points };
}

const channel = (value: number) => pdfNumber(Math.min(1, Math.max(0, value)));
const rgb = ({ r, g, b }: Color) => `${channel(r)} ${channel(g)} ${channel(b)}`;

/** The function of a gradient's `components` over [0, 1] (V72-P2: no zero-length interval). */
export function stopFunction(
  stops: SceneGradient['stops'],
  components: (color: Color) => string,
): string {
  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  const points = [{ ...first, offset: 0 }, ...stops, { ...last, offset: 1 }];
  const pieces: { end: number; text: string }[] = [];
  let start = 0;
  for (let i = 1; i < points.length; i += 1) {
    const end = Math.min(1, points[i]!.offset);
    if (end - start < 1e-5) continue;
    const [c0, c1] = [components(points[i - 1]!.color), components(points[i]!.color)];
    pieces.push({
      end,
      text: `<< /FunctionType 2 /Domain [0 1] /C0 [${c0}] /C1 [${c1}] /N 1 >>`,
    });
    start = end;
  }
  if (pieces.length === 1) return pieces[0]!.text;
  const bounds = pieces.slice(0, -1).map(({ end }) => pdfNumber(end, 6));
  return `<< /FunctionType 3 /Domain [0 1] /Functions [${pieces.map(({ text }) => text).join(' ')}] /Bounds [${bounds.join(' ')}] /Encode [${pieces.map(() => '0 1').join(' ')}] >>`;
}

/** Whether `box` in paint space shows a gradient's first cycle only, or an image once. */
function insideUnit(box: Box, kind: 'linear' | 'radial' | 'image'): boolean {
  const { minX, minY, maxX, maxY } = box;
  if (kind === 'radial') {
    const reach = Math.hypot(Math.max(-minX, maxX), Math.max(-minY, maxY));
    return reach <= 1 + UNIT_SLACK;
  }
  if (minX < -UNIT_SLACK || maxX > 1 + UNIT_SLACK) return false;
  return kind === 'linear' || (minY >= -UNIT_SLACK && maxY <= 1 + UNIT_SLACK);
}

/** Whether `node`'s paint is one PDF draws; otherwise the node is a picture (V72-P2). */
function drawsAsPath(node: PathNode): boolean {
  const box = leafBox(node);
  if (box === null) return true;
  return [node.fill, node.stroke?.color ?? null].every((paint: ScenePaint | null) => {
    if (paint === null || !('kind' in paint)) return true;
    if (paint.kind === 'image') {
      if (paint.wrapX === 'decal' && paint.wrapY === 'decal') return true;
    } else if (paint.spread === 'pad') return true;
    const inverse = invert(paint.transform);
    if (inverse === null) return true;
    const shape = paint.kind === 'image' ? leafBox({ ...node, stroke: null })! : box;
    return insideUnit(mapBox(shape, inverse), paint.kind);
  });
}

/**
 * The colour of a picture's transparent pixels, from the nearest painted pixel in the row, or
 * the row before: a viewer that smooths colour and alpha apart then draws no dark fringe.
 */
export function spreadColor(pixels: Uint8ClampedArray, width: number, height: number): void {
  const copy = (from: number, to: number) => {
    pixels[to] = pixels[from]!;
    pixels[to + 1] = pixels[from + 1]!;
    pixels[to + 2] = pixels[from + 2]!;
  };
  let firstPainted = -1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4;
    let last = -1;
    for (let x = 0; x <= width; x += 1) {
      const at = row + x * 4;
      if (x < width && pixels[at + 3] === 0) continue;
      // The transparent run between `last` and here takes the nearer end's colour.
      const next = x < width ? x : -1;
      for (let i = last + 1; i < x; i += 1) {
        const from = last < 0 ? next : next < 0 || i - last <= next - i ? last : next;
        if (from >= 0) copy(row + from * 4, row + i * 4);
        else if (y > 0) copy(row + (i - width) * 4, row + i * 4);
      }
      last = x;
      if (next >= 0 && firstPainted < 0) firstPainted = y;
    }
  }
  for (let y = firstPainted - 1; y >= 0; y -= 1) {
    for (let x = 0; x < width; x += 1) copy(((y + 1) * width + x) * 4, (y * width + x) * 4);
  }
}

/** What the pages of one file share: its images, states, groups and patterns. */
class Resources {
  readonly id: number;
  private readonly names = new Map<string, string>();
  private readonly entries: Record<'ExtGState' | 'XObject' | 'Pattern' | 'Shading', string[]> = {
    ExtGState: [],
    XObject: [],
    Pattern: [],
    Shading: [],
  };
  private next = 0;

  constructor(readonly file: PdfFile) {
    this.id = file.reserve();
  }

  /** The name of `value` (a dictionary or a reference) among the resources of `kind`. */
  name(kind: keyof Resources['entries'], value: string): string {
    const key = `${kind} ${value}`;
    let name = this.names.get(key);
    if (name === undefined) {
      this.next += 1;
      name = `R${this.next}`;
      this.names.set(key, name);
      this.entries[kind].push(`/${name} ${value}`);
    }
    return name;
  }

  write(): void {
    const parts = Object.entries(this.entries)
      .filter(([, values]) => values.length > 0)
      .map(([kind, values]) => `/${kind} << ${values.join(' ')} >>`);
    this.file.set(this.id, `<< ${parts.join(' ')} >>`);
  }
}

/** Draws one export scene into the page `file` gets. */
class PageWriter {
  private readonly page: Box;
  /** V72-P3: the box of every background blur so far, in page units, and its 3 σ. */
  private readonly glasses: { box: Box; reach: number }[] = [];

  constructor(
    private readonly file: PdfFile,
    private readonly resources: Resources,
    private readonly scene: ExportScene,
    private readonly bitmaps: Bitmaps,
    /** Object numbers of the document's images, by key, over all pages. */
    private readonly images: Map<string, string>,
  ) {
    const { x, y, width, height } = scene.bounds;
    this.page = { minX: x, minY: y, maxX: x + width, maxY: y + height };
  }

  async write(): Promise<void> {
    const { x, y, width, height } = this.scene.bounds;
    const scale = Math.min(1, MAX_PAGE_SIDE / Math.max(width, height));
    // Page units with y down, to points with y up.
    const base: Matrix = [scale, 0, 0, -scale, -x * scale, (y + height) * scale];
    const out = [`${pdfMatrix(base)} cm`];
    for (const id of this.scene.rootOrder) await this.node(out, id, base, IDENTITY);
    const contents = this.file.reserve();
    await this.file.setStream(contents, '', out.join('\n'));
    this.file.addPage(
      `/MediaBox [0 0 ${pdfNumber(width * scale)} ${pdfNumber(height * scale)}] /Contents ${contents} 0 R /Resources ${this.resources.id} 0 R /Group << /S /Transparency /CS /DeviceRGB /I true >>`,
    );
  }

  private state(entries: string): string {
    return `/${this.resources.name('ExtGState', `<< ${entries} >>`)} gs`;
  }

  private alpha(value: number): string[] {
    if (value >= 1) return [];
    const text = channel(value);
    return [this.state(`/ca ${text} /CA ${text}`)];
  }

  /** The part of node space that the page shows, for the box of a group. */
  private groupBox(toPage: Matrix): string {
    const { minX, minY, maxX, maxY } = grow(mapBox(this.page, invert(toPage)!), 1);
    return `/BBox [${[minX, minY, maxX, maxY].map((value) => pdfNumber(value)).join(' ')}]`;
  }

  /** A form that draws `content` as a transparency group; the reference to it. */
  private async group(content: string, toPage: Matrix, space: string): Promise<string> {
    const id = this.file.reserve();
    await this.file.setStream(
      id,
      `/Type /XObject /Subtype /Form ${this.groupBox(toPage)} /Resources ${this.resources.id} 0 R /Group << /S /Transparency /CS /${space} /I true >>`,
      content,
    );
    return `${id} 0 R`;
  }

  /**
   * Draws node `id`. `toOrigin` maps its parent's space to the space in which the stream `out`
   * starts, which pattern matrices are relative to, and `toPage` maps it to the page's units.
   */
  private async node(out: string[], id: string, toOrigin: Matrix, toPage: Matrix): Promise<void> {
    const node = this.scene.nodes.get(id);
    if (node === undefined || !(node.opacity > 0)) return;
    const bounds = node.contentBounds;
    if (bounds !== undefined && bounds.width === 0 && bounds.height === 0) return;
    const page = multiply(toPage, node.transform);
    if (invert(page) === null) return;
    out.push('q', `${pdfMatrix(node.transform)} cm`);
    await this.backdrop(out, node, page);
    const mode = node.blendMode ?? 'passThrough';
    if (node.opacity < 1 || mode !== 'passThrough' || node.effects !== undefined) {
      const inner: string[] = [];
      await this.effects(inner, node, page);
      const alpha = channel(node.opacity);
      out.push(
        this.state(`/ca ${alpha} /CA ${alpha} /BM /${pdfBlendMode(mode)}`),
        `/${this.resources.name('XObject', await this.group(inner.join('\n'), page, 'DeviceRGB'))} Do`,
      );
    } else {
      await this.content(out, node, multiply(toOrigin, node.transform), page);
    }
    out.push('Q');
  }

  /** The blurred backdrop under a node with a background blur (V72-P2). */
  private async backdrop(out: string[], node: ExportNode, page: Matrix): Promise<void> {
    const blur = node.effects?.find(({ kind }) => kind === 'backgroundBlur');
    if (blur === undefined || !(blur.sigma > 0)) return;
    const box = this.contentBox(node, page);
    const reach = 3 * blur.sigma * Math.hypot(page[0], page[1]) + 2;
    let read = grow(box, reach);
    // From the last one back, as each can read what an earlier one drew.
    for (const earlier of [...this.glasses].reverse()) {
      const seen = intersect(read, earlier.box);
      if (seen !== null) read = union(read, grow(seen, earlier.reach));
    }
    this.glasses.push({ box, reach });
    await this.picture(
      out,
      read,
      page,
      (painter, target, base) => {
        painter.capture = { id: node.id, done: false, result: null };
        for (const id of this.scene.rootOrder) painter.node(target.context, id, base);
        const { result } = painter.capture;
        target.context.setTransform(1, 0, 0, 1, 0, 0);
        target.context.clearRect(0, 0, target.width, target.height);
        if (result !== null)
          painter.composite(target.context, result.layer.surface, 1, undefined, result.x, result.y);
      },
      node.opacity,
    );
  }

  private contentBox(node: ExportNode, page: Matrix): Box {
    const { x, y, width, height } = node.contentBounds!;
    return mapBox({ minX: x, minY: y, maxX: x + width, maxY: y + height }, page);
  }

  /** The inside of a node's group: its content with its shadows and layer blur. */
  private async effects(out: string[], node: ExportNode, page: Matrix): Promise<void> {
    const { effects } = node;
    if (effects === undefined) {
      await this.content(out, node, IDENTITY, page);
      return;
    }
    const scale = Math.hypot(page[0], page[1]);
    let shadow = 0;
    let blur = 0;
    for (const effect of effects) {
      if (effect.kind === 'layerBlur') blur = 3 * effect.sigma;
      if (effect.kind !== 'dropShadow') continue;
      const { sigma, offsetX, offsetY } = effect;
      shadow = Math.max(shadow, 3 * sigma + Math.hypot(offsetX, offsetY));
    }
    const box = grow(this.contentBox(node, page), (shadow + blur) * scale + 1);
    const paint = (part: EffectPart) =>
      this.picture(out, box, page, (painter, target, base) => {
        const root = painter.effectLayer(node, multiply(base, page), part);
        if (root === null) return;
        const { surface } = root.result();
        painter.composite(target.context, surface, 1, undefined, root.rect.x, root.rect.y);
      });
    if (effects.some(({ kind, sigma }) => kind === 'layerBlur' && sigma > 0)) {
      await paint('all');
      return;
    }
    const casts = effects.some(({ kind }) => kind === 'dropShadow');
    if (casts) await paint('dropShadow');
    if (casts && node.kind === 'container') {
      // Its own group, so that a child's blend mode does not see the shadow.
      const inner: string[] = [];
      await this.content(inner, node, IDENTITY, page);
      const form = await this.group(inner.join('\n'), page, 'DeviceRGB');
      out.push(`/${this.resources.name('XObject', form)} Do`);
    } else {
      await this.content(out, node, IDENTITY, page);
    }
    if (effects.some(({ kind }) => kind === 'innerShadow')) await paint('innerShadow');
  }

  private async content(
    out: string[],
    node: ExportNode,
    toOrigin: Matrix,
    page: Matrix,
  ): Promise<void> {
    if (node.kind === 'container') {
      out.push('q');
      if (this.clip(out, node.clip, node.children)) {
        const children = node.clip?.kind === 'mask' ? node.children.slice(1) : node.children;
        for (const child of children) await this.node(out, child, toOrigin, page);
      }
      out.push('Q');
      return;
    }
    if (node.kind === 'text' || !drawsAsPath(node)) {
      const box = leafBox(node);
      if (box === null) return;
      await this.picture(out, mapBox(box, page), page, (painter, target, base) =>
        painter.draw(target.context, node, multiply(base, page)),
      );
      return;
    }
    const path = pathOperators(node.geometry);
    const { fill, stroke } = node;
    const evenOdd = node.geometry.fillRule === 'evenodd' ? '*' : '';
    if (fill !== null && 'kind' in fill && fill.kind === 'image') {
      await this.image(out, fill, `${path}\nW${evenOdd} n`);
    } else if (fill !== null) {
      await this.paint(out, fill, toOrigin, page, false, `${path}\nf${evenOdd}`);
    }
    if (stroke === null || !(stroke.width > 0)) return;
    if (stroke.align !== undefined) {
      await this.alignedStroke(out, node, stroke, toOrigin, page);
    } else {
      await this.paint(
        out,
        stroke.color,
        toOrigin,
        page,
        true,
        `${strokeOperators(stroke)}\n${pathOperators(dashedOutline(node.geometry, stroke))}\nS`,
      );
    }
  }

  /**
   * V71-E4 in PDF: the stroke at twice its width, inside under a clip of the shape, outside under
   * a soft mask that hides the shape, because PDF has no clip to the outside of a path.
   */
  private async alignedStroke(
    out: string[],
    node: PathNode,
    stroke: PathStroke,
    toOrigin: Matrix,
    page: Matrix,
  ): Promise<void> {
    const box = leafBox(node);
    if (box === null) return;
    const path = pathOperators(node.geometry);
    const evenOdd = node.geometry.fillRule === 'evenodd' ? '*' : '';
    const outline = pathOperators(dashedOutline(node.geometry, stroke));
    const draw = `${strokeOperators({ ...stroke, width: 2 * stroke.width })}\n${outline}\nS`;
    out.push('q');
    if (stroke.align === 'inside') {
      out.push(`${path}\nW${evenOdd} n`);
      await this.paint(out, stroke.color, toOrigin, page, true, draw);
    } else {
      const { minX, minY, maxX, maxY } = grow(box, 1);
      const around = [minX, minY, maxX - minX, maxY - minY].map((value) => pdfNumber(value));
      const mask = `1 g\n${around.join(' ')} re f\n0 g\n${path}\nf${evenOdd}`;
      const inner: string[] = [];
      // In a group, so that a gradient's own soft mask and this one both apply.
      await this.paint(inner, stroke.color, IDENTITY, page, true, draw);
      out.push(
        this.state(
          `/SMask << /Type /Mask /S /Luminosity /G ${await this.group(mask, page, 'DeviceGray')} >>`,
        ),
        `/${this.resources.name('XObject', await this.group(inner.join('\n'), page, 'DeviceRGB'))} Do`,
      );
    }
    out.push('Q');
  }

  /** Writes a container's clip; false when it covers nothing. */
  private clip(out: string[], clip: SceneClip, children: readonly string[]): boolean {
    if (clip === null) return true;
    if (clip.kind === 'rect') {
      const { x, y, width, height } = clip;
      out.push(`${[x, y, width, height].map((value) => pdfNumber(value)).join(' ')} re W n`);
      return true;
    }
    const source = this.scene.nodes.get(children[0] ?? '');
    if (source?.kind !== 'path') return false;
    const rule = source.geometry.fillRule === 'evenodd' ? 'W*' : 'W';
    out.push(`${pathOperators(source.geometry, source.transform)}\n${rule} n`);
    return true;
  }

  /** Runs `draw`, which fills or strokes, with `paint`. */
  private async paint(
    out: string[],
    paint: ScenePaint,
    toOrigin: Matrix,
    page: Matrix,
    stroke: boolean,
    draw: string,
  ): Promise<void> {
    // An image paint is a fill only (V32-S2), which `image` draws.
    if ('kind' in paint && paint.kind === 'image') return;
    out.push('q');
    if (!('kind' in paint)) {
      out.push(...this.alpha(paint.a), `${rgb(paint)} ${stroke ? 'RG' : 'rg'}`, draw, 'Q');
      return;
    }
    const { stops, transform } = paint;
    if (stops.length > 0 && invert(transform) !== null) {
      const shading = (space: string, components: (color: Color) => string) => {
        const line = paint.kind === 'linear';
        return `<< /ShadingType ${line ? 2 : 3} /ColorSpace /${space} /Coords [${line ? '0 0 1 0' : '0 0 0 0 0 1'}] /Extend [true true] /Function ${stopFunction(stops, components)} >>`;
      };
      const alphas = stops.map(({ color }) => color.a);
      if (alphas.every((alpha) => alpha === alphas[0])) {
        out.push(...this.alpha(alphas[0]!));
      } else {
        const gray = shading('DeviceGray', ({ a }) => channel(a));
        const mask = `${pdfMatrix(transform)} cm\n/${this.resources.name('Shading', gray)} sh`;
        out.push(
          this.state(
            `/SMask << /Type /Mask /S /Luminosity /G ${await this.group(mask, page, 'DeviceGray')} >>`,
          ),
        );
      }
      const pattern = `<< /Type /Pattern /PatternType 2 /Matrix [${pdfMatrix(multiply(toOrigin, transform))}] /Shading ${shading('DeviceRGB', rgb)} >>`;
      const name = this.resources.name('Pattern', pattern);
      out.push(`/Pattern ${stroke ? 'CS' : 'cs'} /${name} ${stroke ? 'SCN' : 'scn'}`, draw);
    }
    out.push('Q');
  }

  /** A document image under `clip`, each pixel shown at most once. */
  private async image(out: string[], paint: SceneImagePaint, clip: string): Promise<void> {
    const bitmap = this.bitmaps.get(paint.image);
    if (bitmap === undefined) return;
    let reference = this.images.get(paint.image);
    if (reference === undefined) {
      const id = this.file.reserve();
      reference = `${id} 0 R`;
      this.images.set(paint.image, reference);
      const { surface, context, width, height } = new Painter(
        bitmap.width,
        bitmap.height,
        defaultSurface,
        this.scene,
      ).layer();
      context.drawImage(bitmap, 0, 0);
      const jpeg = this.scene.images?.[paint.image]?.mimeType === 'image/jpeg';
      if (jpeg) {
        const data = await (await encode(surface, 'image/jpeg', 0.95)).arrayBuffer();
        this.file.setEncoded(
          id,
          imageEntries(width, height, 'DeviceRGB'),
          'DCTDecode',
          new Uint8Array(data),
        );
      } else {
        await this.pixels(id, context.getImageData(0, 0, width, height));
      }
    }
    out.push('q', clip, `${pdfMatrix(paint.transform)} cm`, this.unitImage(reference), 'Q');
  }

  /** Draws an image over the unit square, its first row at y = 0. */
  private unitImage(reference: string): string {
    return `1 0 0 -1 0 1 cm /${this.resources.name('XObject', reference)} Do`;
  }

  /** Writes image object `id` from straight-alpha pixels, with a soft mask when they need one. */
  private async pixels(id: number, { data, width, height }: ImageData): Promise<void> {
    const count = width * height;
    const alpha = new Uint8Array(count);
    let opaque = true;
    for (let i = 0; i < count; i += 1) {
      alpha[i] = data[i * 4 + 3]!;
      opaque &&= alpha[i] === 255;
    }
    if (!opaque) spreadColor(data, width, height);
    const color = new Uint8Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      color[i * 3] = data[i * 4]!;
      color[i * 3 + 1] = data[i * 4 + 1]!;
      color[i * 3 + 2] = data[i * 4 + 2]!;
    }
    let mask = '';
    if (!opaque) {
      const maskId = this.file.reserve();
      await this.file.setStream(maskId, imageEntries(width, height, 'DeviceGray'), alpha);
      mask = ` /SMask ${maskId} 0 R`;
    }
    await this.file.setStream(id, `${imageEntries(width, height, 'DeviceRGB')}${mask}`, color);
  }

  /**
   * V72-P3: places a picture of the page box `box`, painted by `draw` with a painter of the
   * picture and the matrix from page units to its pixels. `page` maps the current space to the
   * page. The picture is compressed before the next one is painted, so that a page does not hold
   * the pixels of them all, and the browser can work in between.
   */
  private async picture(
    out: string[],
    box: Box,
    page: Matrix,
    draw: (painter: Painter, target: Layer, base: Matrix) => void,
    opacity = 1,
  ): Promise<void> {
    // Whole units, as viewers move a picture's sides to whole pixels of theirs.
    const cut = {
      minX: Math.max(Math.floor(box.minX), this.page.minX),
      minY: Math.max(Math.floor(box.minY), this.page.minY),
      maxX: Math.min(Math.ceil(box.maxX), this.page.maxX),
      maxY: Math.min(Math.ceil(box.maxY), this.page.maxY),
    };
    const width = cut.maxX - cut.minX;
    const height = cut.maxY - cut.minY;
    if (!(width > 0 && height > 0)) return;
    const scale = Math.min(
      PICTURE_SCALE,
      PICTURE_MAX_SIDE / Math.max(width, height),
      Math.sqrt(PICTURE_MAX_PIXELS / (width * height)),
    );
    const painter = new Painter(
      Math.max(1, Math.ceil(width * scale)),
      Math.max(1, Math.ceil(height * scale)),
      defaultSurface,
      this.scene,
      this.bitmaps,
    );
    const target = painter.layer();
    draw(painter, target, [scale, 0, 0, scale, -cut.minX * scale, -cut.minY * scale]);
    const ink = inkRect(target, Number.isInteger(scale) ? scale : 1);
    if (ink === null) return;
    const id = this.file.reserve();
    const pixels = target.context.getImageData(ink.x, ink.y, ink.width, ink.height);
    await this.pixels(id, pixels);
    const place: Matrix = [
      ink.width / scale,
      0,
      0,
      ink.height / scale,
      cut.minX + ink.x / scale,
      cut.minY + ink.y / scale,
    ];
    out.push(
      'q',
      ...this.alpha(opacity),
      `${pdfMatrix(multiply(invert(page)!, place))} cm`,
      this.unitImage(`${id} 0 R`),
      'Q',
    );
  }
}

/**
 * The rectangle of `layer` that holds its painted pixels and one more on each side, its sides at
 * multiples of `step`, or null when nothing is painted.
 */
function inkRect({ context, width, height }: Layer, step: number) {
  const { data } = context.getImageData(0, 0, width, height);
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] === 0) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = y;
    }
  }
  if (x1 < 0) return null;
  const from = (at: number) => Math.floor(Math.max(0, at - 1) / step) * step;
  const to = (at: number, size: number) => Math.min(size, Math.ceil((at + 2) / step) * step);
  const [x, y] = [from(x0), from(y0)];
  return { x, y, width: to(x1, width) - x, height: to(y1, height) - y };
}

function imageEntries(width: number, height: number, space: string): string {
  return `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /${space} /BitsPerComponent 8 /Interpolate true`;
}

/** `colorDodge` → `ColorDodge`; `passThrough` is `Normal`, as its group is isolated anyway. */
function pdfBlendMode(mode: SceneBlendMode | 'passThrough'): string {
  if (mode === 'passThrough') return 'Normal';
  return `${mode[0]!.toUpperCase()}${mode.slice(1)}`;
}

function strokeOperators(stroke: PathStroke): string {
  const cap = { butt: 0, round: 1, square: 2 }[stroke.cap];
  const join = { miter: 0, round: 1, bevel: 2 }[stroke.join];
  const parts = [
    `${pdfNumber(stroke.width)} w ${cap} J ${join} j ${pdfNumber(Math.max(1, stroke.miterLimit))} M`,
  ];
  const { dash } = stroke;
  const sum = dash?.pattern.reduce((total, length) => total + length, 0) ?? 0;
  if (dash !== undefined && dash !== null && sum > 0) {
    // PDF takes no negative phase; an odd list repeats after two rounds.
    const period = 2 * sum;
    const phase = ((dash.phase % period) + period) % period;
    parts.push(
      `[${dash.pattern.map((value) => pdfNumber(value)).join(' ')}] ${pdfNumber(phase)} d`,
    );
  }
  return parts.join('\n');
}

/**
 * Writes the export of `ids` (or of the active page), or one PDF page per entry of `pages`, as a
 * PDF (V-72 contract, section 3): shapes, gradients and images as PDF draws them, and text,
 * shadows and blurs as pictures at 288 dpi, so text is not selectable. 1 page unit is 1 pt. A
 * PDF page that would draw nothing is left out; the result is null when none is left. Rejects
 * with a `TypeError` for `ids` and `pages` together, with a `RangeError` when an effect needs a
 * layer over V45-P6's limits, and with an `Error` when the browser cannot paint shadows and
 * blurs; an error from a page carries its index in `pages` as `page`. Call it in the browser,
 * where the text layout port registered its fonts.
 */
export async function exportPdf(
  editor: Editor,
  options: ExportPdfOptions = {},
): Promise<Blob | null> {
  const { ids, pages } = options;
  if (ids !== undefined && pages !== undefined) {
    throw new TypeError('exportPdf: `ids` and `pages` cannot go together');
  }
  const file = new PdfFile();
  const resources = new Resources(file);
  const images = new Map<string, string>();
  for (const [index, each] of (pages ?? [ids]).entries()) {
    try {
      const scene = editor.query(
        each === undefined ? { type: 'exportScene' } : { type: 'exportScene', ids: each },
      );
      if (scene === null) continue;
      requireFilter(scene, new Painter(1, 1, defaultSurface, scene).layer().context, 'PDF');
      const bitmaps = await decodeImages(scene);
      try {
        await new PageWriter(file, resources, scene, bitmaps, images).write();
      } finally {
        for (const bitmap of bitmaps.values()) bitmap.close();
      }
    } catch (error) {
      throw error instanceof Error ? Object.assign(error, { page: index }) : error;
    }
  }
  resources.write();
  return file.write();
}
