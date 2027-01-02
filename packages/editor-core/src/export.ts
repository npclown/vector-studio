import type {
  PathStroke,
  RenderNodeSnapshot,
  SceneAffine,
  SceneBlendMode,
  SceneClip,
  SceneColor,
  SceneEffect,
  SceneGradient,
  SceneImagePaint,
  ScenePaint,
  ScenePathGeometry,
  SceneTextRun,
} from '@vector-studio/contracts';
import {
  imageAdjustCoefficients,
  isSceneGradient,
  isSceneImagePaint,
  SCENE_TEXT_STRIKETHROUGH_RISE,
  SCENE_TEXT_UNDERLINE_OFFSET,
  SCENE_TEXT_UNDERLINE_THICKNESS,
} from '@vector-studio/contracts';
import type { DocumentV8, Frame, ImageAsset, TextNodeV8 } from '@vector-studio/model';
import { BooleanResults } from './boolean-result.js';
import type { ExpansionCache } from './expansion.js';
import {
  paintedChildren,
  planBackdrops,
  type Backdrop,
  type BackdropPlan,
} from './export-backdrops.js';
import {
  contentBox,
  effectReach,
  growBox,
  mapBox,
  pointsBox,
  strokeBox,
  type Box,
} from './export-boxes.js';
import { apply, boundsOfPoints, invertRigid, multiply } from './geometry.js';
import {
  clampedRadii,
  ellipseOutline,
  projectedTexts,
  projectPage,
  textRuns,
  rectangleOutline,
  type CustomProjection,
  type ProjectionMemo,
} from './projector.js';
import {
  angularSectors,
  drawsAsPattern,
  patternMark,
  pointAt,
  sectorRadius,
  tileQuarters,
} from './svg-gradient-pattern.js';
import type { TextLayouter } from './text.js';
import { ancestors, documentTree, pageOf, spaceOf } from './tree.js';
import type { ExportNode, ExportOmission, ExportScene } from './types.js';
import { exportBounds, strokeGrowth } from './visual-bounds.js';

// V-30 export contract (docs/plans/viz-v30-export-contract.md), section 2: the export scene of
// the active page or of some of its nodes, and its SVG text. Pure data and strings, no DOM.
// V-45 contract (docs/plans/viz-v45-export-effects-contract.md): node effects in both.
// V-72 contract (docs/plans/viz-v72-export-formats-contract.md): background blur in the SVG.
// V-133 contract (docs/plans/viz-v133-angular-diamond-gradients-contract.md): angular and diamond
// gradients in the SVG, as patterns.
// V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md): adjusted images in the SVG.

/** Primitive strokes take the SVG and Canvas default miter limit (V30-S3). */
const PRIMITIVE_MITER_LIMIT = 4;

/** What the editor hands the export: its projection inputs. */
export type ExportSource = Readonly<{
  document: DocumentV8;
  pageId: string;
  custom: CustomProjection;
  expansions: ExpansionCache;
  layout: TextLayouter | undefined;
  /** The editor's boolean results (V129-R4); one of its own without them. */
  results?: BooleanResults;
}>;

type ExportContainer = Extract<ExportNode, { kind: 'container' }>;

/** V87-R5: the outline of a rounded rect clip, or nothing for any other. */
function clipOutline(clip: SceneClip): Pick<ExportContainer, 'clipOutline'> {
  if (clip?.kind !== 'rect' || clip.cornerRadii === undefined) return {};
  const { x, y, width, height } = clip;
  const radii = clampedRadii(clip.cornerRadii, width, height);
  if (radii.every((radius) => radius === 0)) return {};
  const outline = rectangleOutline(width, height, radii);
  const points = outline.points.map((value, lane) => value + (lane % 2 === 0 ? x : y));
  return { clipOutline: { ...outline, points } };
}

/** V30-S3: a scene node as an export node, primitives turned into paths. */
function exportNode(node: RenderNodeSnapshot, transform: SceneAffine): ExportNode | null {
  const base = {
    id: node.id,
    transform,
    opacity: node.opacity,
    ...(node.blendMode === undefined ? {} : { blendMode: node.blendMode }),
    ...(node.effects === undefined ? {} : { effects: node.effects }),
  };
  switch (node.kind) {
    case 'container':
      return {
        ...base,
        kind: 'container',
        children: node.children,
        clip: node.clip,
        ...clipOutline(node.clip),
      };
    case 'path':
      return {
        ...base,
        kind: 'path',
        geometry: node.geometry,
        fill: node.style.fill,
        stroke: node.style.stroke,
      };
    case 'text':
      return { ...base, kind: 'text', lang: node.lang, runs: node.runs };
    case 'primitive': {
      const { geometry, style } = node;
      const stroke = (join: PathStroke['join'], cap: PathStroke['cap']): PathStroke | null =>
        style.stroke === null
          ? null
          : {
              color: style.stroke.color,
              width: style.stroke.width,
              cap,
              join,
              miterLimit: PRIMITIVE_MITER_LIMIT,
            };
      switch (geometry.kind) {
        case 'rectangle':
          return {
            ...base,
            kind: 'path',
            geometry: rectangleOutline(geometry.width, geometry.height, geometry.cornerRadii),
            fill: style.fill,
            stroke: stroke('round', 'butt'),
          };
        case 'ellipse':
          return {
            ...base,
            kind: 'path',
            geometry: ellipseOutline(geometry.width, geometry.height),
            fill: style.fill,
            stroke: stroke('round', 'butt'),
          };
        case 'line': {
          const { start, end } = geometry;
          return {
            ...base,
            kind: 'path',
            geometry: {
              kind: 'path',
              verbs: ['move', 'line'],
              points: [start.x, start.y, end.x, end.y],
              fillRule: 'nonzero',
            },
            fill: null,
            stroke: stroke('miter', 'butt'),
          };
        }
      }
    }
  }
  return null;
}

/** V161-K7: the `links` of a text whose shown node is `text`; nothing when no run has a link. */
function textLinks(
  text: TextNodeV8 | undefined,
  layout: TextLayouter | undefined,
): Readonly<{ links?: readonly (string | null)[] }> {
  if (text === undefined || layout === undefined) return {};
  if (text.runs.every(({ link }) => link === undefined)) return {};
  const { sources } = textRuns(text, layout(text));
  return { links: sources.map((run) => (run === null ? null : (text.runs[run]!.link ?? null))) };
}

/** Whether a container draws as a layer, inside which a background blur does not draw (V45-S2). */
function isLayer(node: RenderNodeSnapshot): boolean {
  return (
    node.opacity < 1 ||
    node.effects !== undefined ||
    (node.blendMode !== undefined && node.blendMode !== 'passThrough')
  );
}

/**
 * V30-S1 to S4: the export scene of `ids` (or the page's top-level nodes) on `source.pageId`, or
 * null when nothing is left to draw.
 */
export function buildExportScene(
  source: ExportSource,
  ids: readonly string[] | undefined,
): ExportScene | null {
  const { document, pageId, results = new BooleanResults({ geometry: source.custom }) } = source;
  const tree = documentTree(document);
  const page = tree.page(pageId);
  if (page === undefined) return null;
  const memo: ProjectionMemo = new Map();
  const projection = projectPage(
    document,
    pageId,
    source.custom,
    new Set(),
    memo,
    source.expansions,
    undefined,
    source.layout,
    // V35-E1, V45-S1: export carries the effects and blend modes whatever the host's renderer
    // draws.
    'v1',
    true,
    // V32-S4: and always the images.
    true,
    results,
    // V168-K1: pieces that only touch show specks where a file is drawn smoothed.
    true,
  );
  // Paint order is document pre-order over the projected units (V30-S2).
  const order = new Map(projection.units.map((id, index) => [id, index]));
  const asked = ids === undefined ? page.children : ids;
  const candidates = [
    ...new Set(
      asked.filter(
        (id) =>
          typeof id === 'string' && tree.node(id) !== undefined && pageOf(tree, id) === pageId,
      ),
    ),
  ];
  // Hidden and unprojected IDs go first, so a visible child of a hidden selected group stays.
  const drawable = candidates.filter(
    (id) => tree.node(id)!.visible && order.has(id) && projection.nodes.has(id),
  );
  const asRoots = new Set(drawable);
  const roots = drawable
    .filter((id) => !ancestors(tree, id).some((ancestor) => asRoots.has(ancestor.id)))
    .sort((a, b) => order.get(a)! - order.get(b)!);
  if (roots.length === 0) return null;

  const texts = projectedTexts(memo);
  const nodes = new Map<string, ExportNode>();
  // A mask source is kept whatever its visibility (P4-Q3): it is never painted, only clips.
  const add = (id: string, transform: SceneAffine, nested = false, maskSource = false): void => {
    const snapshot = projection.nodes.get(id);
    if (snapshot === undefined || (!snapshot.visible && !maskSource) || nodes.has(id)) return;
    let node = exportNode(snapshot, transform);
    if (node === null) return;
    if (node.kind === 'text') node = { ...node, ...textLinks(texts.get(id), source.layout) };
    if (nested && node.effects !== undefined) {
      // V45-S2: the canvas draws a background blur over the main pass only.
      node = { ...node, effects: node.effects.filter(({ kind }) => kind !== 'backgroundBlur') };
    }
    nodes.set(id, node);
    if (node.kind === 'container') {
      const { children, clip } = node;
      const inLayer = nested || isLayer(snapshot);
      children.forEach((child, index) => {
        const scene = projection.nodes.get(child);
        if (scene !== undefined) {
          add(child, scene.transform, inLayer, index === 0 && clip?.kind === 'mask');
        }
      });
    }
  };

  let box: Frame | null = null;
  const rootOrder: string[] = [];
  for (const id of roots) {
    const node = tree.node(id)!;
    const parent = spaceOf(tree, node.parent).matrix;
    const snapshot = projection.nodes.get(id)!;
    add(id, multiply(parent, snapshot.transform));
    if (!nodes.has(id)) continue;
    rootOrder.push(id);
    const local = exportBounds(document, node, source.expansions, results);
    const mapped = boundsOfPoints([
      apply(parent, local.x, local.y),
      apply(parent, local.x + local.width, local.y),
      apply(parent, local.x + local.width, local.y + local.height),
      apply(parent, local.x, local.y + local.height),
    ])!;
    box =
      box === null
        ? mapped
        : boundsOfPoints([
            { x: box.x, y: box.y },
            { x: box.x + box.width, y: box.y + box.height },
            { x: mapped.x, y: mapped.y },
            { x: mapped.x + mapped.width, y: mapped.y + mapped.height },
          ])!;
  }
  if (box === null || rootOrder.length === 0) return null;
  // V30-S4: whole page units, outward, at least 1 × 1.
  const x = Math.floor(box.x);
  const y = Math.floor(box.y);
  const width = Math.max(1, Math.ceil(box.x + box.width) - x);
  const height = Math.max(1, Math.ceil(box.y + box.height) - y);
  if (![x, y, width, height].every(Number.isFinite)) return null;
  const boxes = new Map<string, Box | null>();
  for (const [id, node] of nodes) {
    if (node.effects === undefined) continue;
    const content = contentBox(nodes, id, boxes);
    const contentBounds =
      content === null
        ? { x: 0, y: 0, width: 0, height: 0 }
        : {
            x: content.minX,
            y: content.minY,
            width: content.maxX - content.minX,
            height: content.maxY - content.minY,
          };
    nodes.set(id, { ...node, contentBounds });
  }
  // V32-E4: the table entries the export's image paints name.
  const named: Record<string, ImageAsset> = {};
  for (const node of nodes.values()) {
    if (node.kind !== 'path' || node.fill === null || !isSceneImagePaint(node.fill)) continue;
    const key = node.fill.image;
    if (document.images !== undefined && Object.hasOwn(document.images, key)) {
      named[key] = document.images[key]!;
    }
  }
  const images = Object.keys(named).length === 0 ? {} : { images: named };
  return { bounds: { x, y, width, height }, nodes, rootOrder, ...images };
}

/** Whether an effect root's content draws nothing, so the root is not painted (V45-S3). */
function drawsNothing(node: ExportNode): boolean {
  const bounds = node.contentBounds;
  return bounds !== undefined && bounds.width === 0 && bounds.height === 0;
}

/** V72-G3: the background blurs that the SVG of `scene` leaves out, in paint order. */
export function svgOmissions(scene: ExportScene): readonly ExportOmission[] {
  return planBackdrops(scene).omitted.map((id) => ({ id, effect: 'backgroundBlur' }));
}

// --- SVG (V30-S5) ---

/** At most 4 decimals, no trailing zeros, no negative zero. */
export function svgNumber(value: number): string {
  if (!(Math.abs(value) < 1e15)) return String(value);
  const rounded = Math.round(value * 10_000) / 10_000;
  return String(rounded === 0 ? 0 : rounded);
}

/** V49-R1, V70-R1: a run's underline or strikethrough in node-local units, or null without one. */
function textBarRect(
  run: SceneTextRun,
  kind: 'underline' | 'strikethrough',
): Readonly<{ x: number; y: number; width: number; height: number }> | null {
  const first = run.clusters[0];
  const bar = run[kind];
  if (bar === undefined || first === undefined) return null;
  const top = kind === 'underline' ? SCENE_TEXT_UNDERLINE_OFFSET : -SCENE_TEXT_STRIKETHROUGH_RISE;
  return {
    x: bar.x,
    y: first.y + top * run.size,
    width: bar.width,
    height: SCENE_TEXT_UNDERLINE_THICKNESS * run.size,
  };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** XML 1.0 forbids most C0 controls even as references; they are left out of text. */
function xmlText(text: string): string {
  // eslint-disable-next-line no-control-regex
  return escapeXml(text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ''));
}

function matrixAttribute(m: SceneAffine): string {
  if (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0) return '';
  return ` transform="matrix(${m.map(svgNumber).join(' ')})"`;
}

/** The values that `matrixAttribute` writes for `m`. */
function writtenMatrix(m: SceneAffine): SceneAffine {
  return m.map((value) => Number(svgNumber(value))) as unknown as SceneAffine;
}

/** A number at 10 significant digits. */
function preciseNumber(value: number): string {
  return String(Number(value.toPrecision(10)) + 0);
}

/** V72-G1: a `transform` at 10 significant digits. */
function preciseMatrixAttribute(m: SceneAffine): string {
  return ` transform="matrix(${m.map(preciseNumber).join(' ')})"`;
}

/** The `d` attribute of a path geometry. */
export function svgPathData(geometry: ScenePathGeometry): string {
  const parts: string[] = [];
  let at = 0;
  const p = geometry.points;
  const pair = (i: number) => `${svgNumber(p[i]!)} ${svgNumber(p[i + 1]!)}`;
  for (const verb of geometry.verbs) {
    switch (verb) {
      case 'move':
        parts.push(`M${pair(at)}`);
        at += 2;
        break;
      case 'line':
        parts.push(`L${pair(at)}`);
        at += 2;
        break;
      case 'cubic':
        parts.push(`C${pair(at)} ${pair(at + 2)} ${pair(at + 4)}`);
        at += 6;
        break;
      case 'close':
        parts.push('Z');
        break;
    }
  }
  return parts.join('');
}

function hexChannel(value: number): string {
  const byte = Math.round(Math.min(1, Math.max(0, value)) * 255);
  return byte.toString(16).padStart(2, '0');
}

function hexColor(color: { r: number; g: number; b: number }): string {
  return `#${hexChannel(color.r)}${hexChannel(color.g)}${hexChannel(color.b)}`;
}

/** ` name="…"` and ` name-opacity="…"` of a flat colour. */
function colorAttributes(name: 'fill' | 'stroke' | 'stop', color: SceneColor): string {
  const alpha = Math.min(1, Math.max(0, color.a));
  const attribute = name === 'stop' ? 'stop-color' : name;
  const opacity = alpha >= 1 ? '' : ` ${name}-opacity="${svgNumber(alpha)}"`;
  return ` ${attribute}="${hexColor(color)}"${opacity}`;
}

function stopElements(stops: SceneGradient['stops']): string {
  return stops
    .map(
      ({ offset, color }) =>
        `<stop offset="${svgNumber(offset)}"${colorAttributes('stop', color)}/>`,
    )
    .join('');
}

const IDENTITY: SceneAffine = [1, 0, 0, 1, 0, 0];

/** The inverse of an invertible matrix. */
function invert([a, b, c, d, e, f]: SceneAffine): SceneAffine {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

class SvgWriter {
  private readonly defs: string[] = [];
  private next = 0;
  /** Image key to the id of its `<image>` in `<defs>`. */
  private readonly imageIds = new Map<string, string>();
  /** V134-X2: the ids of the image adjustment filters, by their content. */
  private readonly adjustIds = new Map<string, string>();
  /** V133-X2: the ids of the gradient patterns, by all they are written from but the id. */
  private readonly patternIds = new Map<string, string>();
  /** Whether a `<use>` carries `xlink:href`, so the root declares the namespace. */
  private xlink = false;
  private readonly plan: BackdropPlan;
  /** The `id`s of the elements that a backdrop draws again (V72-G1), by node. */
  private readonly names = new Map<string, string>();
  /** Container ID to its `clip-path` attribute, which its copies in backdrops share. */
  private readonly clips = new Map<string, string | null>();

  constructor(private readonly scene: ExportScene) {
    this.plan = planBackdrops(scene);
    for (const { tiles } of this.plan.backdrops.values()) {
      for (const id of tiles.flatMap(({ levels }) => levels.flat())) {
        if (!this.names.has(id)) this.names.set(id, this.id('n'));
      }
    }
  }

  private id(prefix: string): string {
    this.next += 1;
    return `${prefix}${this.next}`;
  }

  /**
   * ` fill="…"` (and opacity) for `paint` on attribute `name` ('fill' or 'stroke'). `area` is the
   * box in node space of what is painted with it, or null for nothing.
   */
  private paint(name: 'fill' | 'stroke', paint: ScenePaint | null, area: () => Box | null): string {
    if (paint === null) return ` ${name}="none"`;
    if (isSceneImagePaint(paint)) {
      // V32-E4: a repeating image is a pattern; the others are drawn as an image by `node` (a
      // fill) and are `none` here, as in a stroke, where an image paint is not valid.
      return name === 'fill' && repeats(paint) ? this.pattern(paint) : ` ${name}="none"`;
    }
    if (!isSceneGradient(paint)) return colorAttributes(name, paint);
    if (drawsAsPattern(paint)) {
      const box = area();
      return ` ${name}="${box === null ? 'none' : `url(#${this.gradientPattern(paint, box)})`}"`;
    }
    const id = this.id('g');
    const stops = stopElements(paint.stops);
    const common = `id="${id}" gradientUnits="userSpaceOnUse" gradientTransform="matrix(${paint.transform
      .map(svgNumber)
      .join(' ')})" spreadMethod="${paint.spread}"`;
    this.defs.push(
      paint.kind === 'linear'
        ? `<linearGradient ${common} x1="0" y1="0" x2="1" y2="0">${stops}</linearGradient>`
        : `<radialGradient ${common} cx="0" cy="0" r="1" fx="0" fy="0">${stops}</radialGradient>`,
    );
    return ` ${name}="url(#${id})"`;
  }

  /**
   * V133-X2: the id of the pattern of an angular or diamond gradient whose one tile covers `area`.
   * The content lies in gradient space, moved by minus the tile's origin, where a browser places
   * it.
   */
  private gradientPattern(paint: SceneGradient, area: Box): string {
    // The pixels on the edge read a little outside the shape, where the next tile would begin.
    const by = 1 + Math.max(area.maxX - area.minX, area.maxY - area.minY) / 100;
    const tile = mapBox(growBox(area, by), invert(paint.transform));
    const { minX, minY, maxX, maxY } = tile;
    const mark = patternMark(paint)
      .map(([name, value]) => ` ${name}="${escapeXml(value)}"`)
      .join('');
    const attributes = `patternUnits="userSpaceOnUse" x="${preciseNumber(minX)}" y="${preciseNumber(minY)}" width="${preciseNumber(maxX - minX)}" height="${preciseNumber(maxY - minY)}" patternTransform="matrix(${paint.transform.map(preciseNumber).join(' ')})"${mark}`;
    const held = this.patternIds.get(attributes);
    if (held !== undefined) return held;
    const id = this.id('p');
    this.patternIds.set(attributes, id);
    const shapes =
      paint.kind === 'angular' ? this.sectors(paint, tile) : this.quarters(paint, tile);
    const content = `<g transform="translate(${preciseNumber(-minX)} ${preciseNumber(-minY)})" shape-rendering="crispEdges">${shapes}</g>`;
    this.defs.push(`<pattern id="${id}" ${attributes}>${content}</pattern>`);
    return id;
  }

  /** V133-X2: an angular gradient over `tile`, in flat sectors. */
  private sectors({ stops }: SceneGradient, tile: Box): string {
    const radius = sectorRadius(tile);
    const at = (turns: number) => pointAt(turns, radius).map(preciseNumber).join(' ');
    return angularSectors(stops)
      .map(({ from, to, color }) => {
        return `<path d="M0 0L${at(from)}L${at(to)}Z"${colorAttributes('fill', color)}/>`;
      })
      .join('');
  }

  /** V133-X2: a diamond gradient over `tile`, a linear gradient in each quarter. */
  private quarters({ stops, spread }: SceneGradient, tile: Box): string {
    const elements = stopElements(stops);
    return tileQuarters(tile)
      .map(({ x, y, box }) => {
        const id = this.id('g');
        const [x0, y0, x1, y1] = [box.minX, box.minY, box.maxX, box.maxY].map(preciseNumber);
        // `|x| + |y|` is 0 at the centre and 1 at (±1/2, ±1/2).
        return (
          `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${x / 2}" y2="${y / 2}" spreadMethod="${spread}">${elements}</linearGradient>` +
          `<path d="M${x0} ${y0}H${x1}V${y1}H${x0}Z" fill="url(#${id})"/>`
        );
      })
      .join('');
  }

  /**
   * The id of image `key`'s one `<image>` in `<defs>` (written on first use, so its data appears
   * once however often it is drawn), or null when the scene does not carry it. Ids are `i1`,
   * `i2`, … in order of first use; the other ids of the writer have other prefixes.
   */
  private imageId(key: string): string | null {
    const held = this.imageIds.get(key);
    if (held !== undefined) return held;
    const images = this.scene.images;
    if (images === undefined || !Object.hasOwn(images, key)) return null;
    const asset = images[key]!;
    const id = `i${this.imageIds.size + 1}`;
    this.imageIds.set(key, id);
    this.defs.push(
      `<image id="${id}" href="data:${asset.mimeType};base64,${asset.data}" width="1" height="1" preserveAspectRatio="none"/>`,
    );
    return id;
  }

  /** `<use>` of a defs element; `xlink:href` goes with `href` for older viewers (not on the data). */
  private use(id: string, attributes: string): string {
    this.xlink = true;
    return `<use href="#${id}" xlink:href="#${id}"${attributes}/>`;
  }

  /**
   * V134-X2: the `filter` attribute that applies `adjust` to an image, or '' without values. The
   * image keeps its own bytes; equal coefficients share one filter.
   */
  private adjustment(adjust: SceneImagePaint['adjust']): string {
    if (adjust === undefined) return '';
    const primitives = adjustPrimitives(adjust);
    let id = this.adjustIds.get(primitives);
    if (id === undefined) {
      id = this.id('f');
      this.adjustIds.set(primitives, id);
      this.defs.push(
        `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${primitives}</filter>`,
      );
    }
    return ` filter="url(#${id})"`;
  }

  /** V32-E4: `fill="url(#p)"` for a repeating image paint, or `fill="none"` without its data. */
  private pattern(paint: SceneImagePaint): string {
    const image = this.imageId(paint.image);
    if (image === null) return ' fill="none"';
    const adjustment = this.adjustment(paint.adjust);
    const id = this.id('p');
    this.defs.push(
      `<pattern id="${id}" patternUnits="userSpaceOnUse" width="1" height="1" patternTransform="matrix(${paint.transform
        .map(svgNumber)
        .join(' ')})">${this.use(image, adjustment)}</pattern>`,
    );
    return ` fill="url(#${id})"`;
  }

  /**
   * V32-E4: the fill of a path with a non-repeating image paint: a group clipped to the shape (the
   * clip path with the shape's `clip-rule`) holding the image placed by the paint's transform.
   * `extend` is approximated as `decal`, which matches inside the shape for `fill` and `stretch`.
   */
  private imageFill(paint: SceneImagePaint, geometry: ScenePathGeometry): string {
    const image = this.imageId(paint.image);
    if (image === null) return '';
    const id = this.id('c');
    this.defs.push(
      `<clipPath id="${id}"><path d="${svgPathData(geometry)}" clip-rule="${geometry.fillRule}"/></clipPath>`,
    );
    const attributes = matrixAttribute(paint.transform) + this.adjustment(paint.adjust);
    return `<g clip-path="url(#${id})">${this.use(image, attributes)}</g>`;
  }

  private opacity(node: ExportNode): string {
    return node.opacity < 1 ? ` opacity="${svgNumber(node.opacity)}"` : '';
  }

  /**
   * V35-E2: `mix-blend-mode` for a mode other than `normal`, and `isolation: isolate` on a
   * container that is an isolated layer: any mode but `passThrough`, or an effect root without
   * a filter (V45-G1; a filter isolates by itself).
   */
  private blend(node: ExportNode, filter: string): string {
    const mode = node.blendMode ?? 'passThrough';
    const parts: string[] = [];
    const moded = mode !== 'passThrough';
    if (moded && mode !== 'normal') parts.push(`mix-blend-mode: ${cssBlendMode(mode)}`);
    if (node.kind === 'container' && (moded || (node.effects !== undefined && filter === ''))) {
      parts.push('isolation: isolate');
    }
    return parts.length === 0 ? '' : ` style="${parts.join('; ')}"`;
  }

  /**
   * V45-G1, G2: the `filter` attribute of an effect root, or '' when no effect needs one. The
   * region holds every pixel a primitive reads: SVG cuts each primitive's result to it.
   */
  private filter(node: ExportNode): string {
    const { effects, contentBounds } = node;
    if (effects === undefined || contentBounds === undefined) return '';
    const steps: string[] = [];
    let next = 0;
    /** Adds a primitive reading `input`; returns the name of its result. */
    const step = (tag: string, input: string, attributes: string): string => {
      next += 1;
      steps.push(`<${tag} in="${input}" ${attributes} result="r${next}"/>`);
      return `r${next}`;
    };
    const blur = (input: string, sigma: number) =>
      svgNumber(sigma) === '0'
        ? input
        : step('feGaussianBlur', input, `stdDeviation="${svgNumber(sigma)}"`);
    const matrix = (input: string, rows: string) =>
      step('feColorMatrix', input, `type="matrix" values="${rows}"`);
    type Shadow = Extract<SceneEffect, { kind: 'dropShadow' | 'innerShadow' }>;
    const cast = (input: string, { offsetX, offsetY, sigma }: Shadow) => {
      const blurred = blur(input, sigma);
      return offsetX === 0 && offsetY === 0
        ? blurred
        : step('feOffset', blurred, `dx="${svgNumber(offsetX)}" dy="${svgNumber(offsetY)}"`);
    };
    const tint = (input: string, { color }: Shadow) => {
      const [r, g, b, a] = [color.r, color.g, color.b, color.a].map(svgNumber);
      return matrix(input, `0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} 0 0 0 ${a} 0`);
    };
    const under: string[] = [];
    const over: string[] = [];
    let hard: string | null = null;
    for (const effect of effects) {
      if (effect.kind === 'dropShadow') {
        under.push(tint(cast('SourceAlpha', effect), effect));
      } else if (effect.kind === 'innerShadow') {
        // V-36 section 4.1's hardened coverage.
        hard ??= matrix('SourceAlpha', '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0');
        const edge = step('feComposite', hard, `in2="${cast(hard, effect)}" operator="out"`);
        over.push(tint(edge, effect));
      }
    }
    let result = 'SourceGraphic';
    if (under.length + over.length > 0) {
      const merged = [...under, 'SourceGraphic', ...over]
        .map((name) => `<feMergeNode in="${name}"/>`)
        .join('');
      steps.push(`<feMerge result="m">${merged}</feMerge>`);
      result = 'm';
    }
    for (const effect of effects) if (effect.kind === 'layerBlur') blur(result, effect.sigma);
    if (steps.length === 0) return '';
    const id = this.id('f');
    const by = effectReach(effects).sample + 1;
    const { x, y, width, height } = contentBounds;
    this.defs.push(
      `<filter id="${id}" filterUnits="userSpaceOnUse" x="${svgNumber(x - by)}" y="${svgNumber(y - by)}" width="${svgNumber(width + 2 * by)}" height="${svgNumber(height + 2 * by)}" color-interpolation-filters="sRGB">${steps.join('')}</filter>`,
    );
    return ` filter="url(#${id})"`;
  }

  /**
   * V45-G4: an unpainted 1 × 1 path at the image's centre for a filtered node, or '' when its
   * content box lies wholly inside the image. Chromium leaves an element out of an SVG drawn as
   * an image when the element's own box misses the image, although its filter reaches in; this
   * widens the box. The content box can be larger than the element's, so touching is no proof.
   */
  private anchor(node: ExportNode, page: SceneAffine): string {
    const content = node.contentBounds!;
    const { bounds } = this.scene;
    const right = content.x + content.width;
    const bottom = content.y + content.height;
    const box = boundsOfPoints([
      apply(page, content.x, content.y),
      apply(page, right, content.y),
      apply(page, right, bottom),
      apply(page, content.x, bottom),
    ])!;
    if (
      box.x >= bounds.x &&
      box.y >= bounds.y &&
      box.x + box.width <= bounds.x + bounds.width &&
      box.y + box.height <= bounds.y + bounds.height
    ) {
      return '';
    }
    const at = apply(invertRigid(page), bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    return `<path d="M${svgNumber(at.x)} ${svgNumber(at.y)}h1v1h-1z" fill="none"/>`;
  }

  /** The `clip-path` attribute of a container, or null when the clip covers nothing. */
  private clip(owner: string, node: ExportContainer): string | null {
    let attribute = this.clips.get(owner);
    if (attribute === undefined) {
      attribute = this.writeClip(node);
      this.clips.set(owner, attribute);
    }
    return attribute;
  }

  private writeClip({ clip, clipOutline, children }: ExportContainer): string | null {
    if (clip === null) return '';
    const id = this.id('c');
    if (clipOutline !== undefined) {
      this.defs.push(`<clipPath id="${id}"><path d="${svgPathData(clipOutline)}"/></clipPath>`);
      return ` clip-path="url(#${id})"`;
    }
    if (clip.kind === 'rect') {
      this.defs.push(
        `<clipPath id="${id}"><rect x="${svgNumber(clip.x)}" y="${svgNumber(clip.y)}" width="${svgNumber(clip.width)}" height="${svgNumber(clip.height)}"/></clipPath>`,
      );
      return ` clip-path="url(#${id})"`;
    }
    // P4-S2: the source's fill area under its fill rule; its style, opacity and visibility
    // do not matter. A source left out of the scene (hidden) is still the mask.
    const source = children[0] === undefined ? undefined : this.scene.nodes.get(children[0]);
    if (source?.kind !== 'path') return null;
    this.defs.push(
      `<clipPath id="${id}"><path${matrixAttribute(source.transform)} d="${svgPathData(source.geometry)}" clip-rule="${source.geometry.fillRule}"/></clipPath>`,
    );
    return ` clip-path="url(#${id})"`;
  }

  /** The stroke attributes of `geometry`'s path. */
  private stroke(stroke: PathStroke | null, geometry: ScenePathGeometry): string {
    if (stroke === null || !(stroke.width > 0)) return ' stroke="none"';
    let out = this.paint('stroke', stroke.color, () => {
      // An inside stroke is drawn under a clip path of the shape.
      if (stroke.align === 'inside') return pointsBox(geometry);
      const points = geometry.points.map((value) => Number(svgNumber(value)));
      return strokeBox({ ...geometry, points }, stroke);
    });
    out += ` stroke-width="${svgNumber(stroke.width)}"`;
    out += ` stroke-linecap="${stroke.cap}" stroke-linejoin="${stroke.join}"`;
    out += ` stroke-miterlimit="${svgNumber(stroke.miterLimit)}"`;
    const dash = stroke.dash;
    if (dash !== undefined && dash !== null && dash.pattern.length > 0) {
      out += ` stroke-dasharray="${dash.pattern.map(svgNumber).join(' ')}"`;
      if (dash.phase !== 0) out += ` stroke-dashoffset="${svgNumber(dash.phase)}"`;
    }
    return out;
  }

  /**
   * V71-E4: the stroke of a path on one side of its edge: the stroke at twice its width, inside
   * under a clip path of the shape, outside under a mask that hides the shape. The mask's region is
   * the stroke's bounds and 1 unit: the default one ignores the stroke width.
   */
  private alignedStroke(stroke: PathStroke, geometry: ScenePathGeometry): string {
    const box = pointsBox(geometry);
    if (box === null) return '';
    const d = svgPathData(geometry);
    let cut: string;
    if (stroke.align === 'inside') {
      const id = this.id('c');
      this.defs.push(
        `<clipPath id="${id}"><path d="${d}" clip-rule="${geometry.fillRule}"/></clipPath>`,
      );
      cut = ` clip-path="url(#${id})"`;
    } else {
      const id = this.id('m');
      const { minX, minY, maxX, maxY } = growBox(box, strokeGrowth(stroke, stroke.align) + 1);
      const region = `x="${svgNumber(minX)}" y="${svgNumber(minY)}" width="${svgNumber(maxX - minX)}" height="${svgNumber(maxY - minY)}"`;
      this.defs.push(
        `<mask id="${id}" maskUnits="userSpaceOnUse" ${region}><rect ${region} fill="#ffffff"/><path d="${d}" fill="#000000" fill-rule="${geometry.fillRule}"/></mask>`,
      );
      cut = ` mask="url(#${id})"`;
    }
    const drawn = this.stroke({ ...stroke, width: 2 * stroke.width }, geometry);
    return `<path d="${d}" fill="none"${drawn}${cut}/>`;
  }

  private text({ id, runs, links }: Extract<ExportNode, { kind: 'text' }>): string {
    // V85-E4: the runs and bars of one composed gradient share its element.
    const fills = new Map<ScenePaint, string>();
    const fillOf = (paint: ScenePaint) => {
      let fill = fills.get(paint);
      if (fill === undefined) {
        fill = this.paint('fill', paint, () => contentBox(this.scene.nodes, id, new Map()));
        fills.set(paint, fill);
      }
      return fill;
    };
    return runs
      .map((run, index) => {
        const spans = run.clusters
          .map(
            (cluster) =>
              `<tspan x="${svgNumber(cluster.x)}" y="${svgNumber(cluster.y)}">${xmlText(cluster.text)}</tspan>`,
          )
          .join('');
        const fill = fillOf(run.color);
        // V49-E4, V70-E8: the face, and the bars the canvas draws under and over the text.
        const face =
          (run.weight === undefined ? '' : ` font-weight="${run.weight}"`) +
          (run.italic === true ? ' font-style="italic"' : '');
        const rect = (kind: 'underline' | 'strikethrough') => {
          const bar = textBarRect(run, kind);
          return bar === null
            ? ''
            : `<rect x="${svgNumber(bar.x)}" y="${svgNumber(bar.y)}" width="${svgNumber(bar.width)}" height="${svgNumber(bar.height)}"${fill}/>`;
        };
        const drawn = `${rect('underline')}<text font-family="${escapeXml(run.fontList)}" font-size="${svgNumber(run.size)}"${face}${fill}>${spans}</text>${rect('strikethrough')}`;
        // V161-K7.
        const link = links?.[index] ?? null;
        return link === null
          ? drawn
          : `<a href="${escapeXml(link)}" target="_blank" rel="noopener noreferrer">${drawn}</a>`;
      })
      .join('');
  }

  node(id: string, parent: SceneAffine): string {
    const node = this.scene.nodes.get(id);
    if (node === undefined || !(node.opacity > 0) || drawsNothing(node)) return '';
    const filter = this.filter(node);
    const backdrop = this.plan.backdrops.get(id);
    const held = this.names.get(id);
    const name = held === undefined ? '' : ` id="${held}"`;
    const head = `${backdrop === undefined ? name : ''}${matrixAttribute(node.transform)}${this.opacity(node)}${this.blend(node, filter)}${filter}`;
    const page = multiply(parent, node.transform);
    if (backdrop !== undefined) {
      const bare = this.id('n');
      const body = this.element(node, ` id="${bare}"`, page);
      if (body === '') return '';
      const anchor = filter === '' ? '' : this.anchor(node, page);
      return `<g${name}>${this.backdrop(node, backdrop, bare)}<g${head}>${anchor}${body}</g></g>`;
    }
    // A filter applies before its element's clip, and a container's own clip comes first (G1).
    const anchor = filter === '' ? '' : this.anchor(node, page);
    if (anchor !== '' || (filter !== '' && node.kind === 'container' && node.clip !== null)) {
      const body = this.element(node, '', page);
      return body === '' ? '' : `<g${head}>${anchor}${body}</g>`;
    }
    return this.element(node, head, page);
  }

  /**
   * V72-G1: the blurred backdrop of `node`, in page space: every node painted before it, drawn
   * again under a blur and masked by the hardened coverage of its bare content (element `bare`).
   */
  private backdrop(node: ExportNode, backdrop: Backdrop, bare: string): string {
    const { ancestors, read, sigma, clipped, tiles } = backdrop;
    const region = (tag: string, units: string, prefix: string, rest: string): string => {
      const id = this.id(prefix);
      const { minX, minY, maxX, maxY } = read;
      this.defs.push(
        `<${tag} id="${id}" ${units}="userSpaceOnUse" x="${svgNumber(minX)}" y="${svgNumber(minY)}" width="${svgNumber(maxX - minX)}" height="${svgNumber(maxY - minY)}"${rest}</${tag}>`,
      );
      return id;
    };
    const filter = (primitive: string) =>
      region('filter', 'filterUnits', 'f', ` color-interpolation-filters="sRGB">${primitive}`);
    // The parents' matrices as the file has them, so their rounding cancels.
    const transforms = ancestors.map((id) => this.scene.nodes.get(id)!.transform);
    const parent = transforms.reduce((m, n) => multiply(m, writtenMatrix(n)), IDENTITY);
    const page = multiply(parent, writtenMatrix(node.transform));

    const hard = filter(
      '<feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 127 0"/>',
    );
    const coverage = `<g filter="url(#${hard})"><g${preciseMatrixAttribute(page)}>${this.use(bare, '')}</g></g>`;
    const mask = region('mask', 'maskUnits', 'm', `>${coverage}`);
    const blur = filter(`<feGaussianBlur stdDeviation="${svgNumber(sigma)}"/>`);

    let clip = '';
    if (clipped) {
      const id = this.id('c');
      const { x, y, width, height } = this.scene.bounds;
      this.defs.push(
        `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${width}" height="${height}"/></clipPath>`,
      );
      clip = ` clip-path="url(#${id})"`;
    }
    const body = tiles
      .map(({ mirror, levels }) => {
        let inner = '';
        for (let depth = levels.length - 1; depth >= 0; depth -= 1) {
          if (inner !== '') {
            const id = ancestors[depth]!;
            const around = this.scene.nodes.get(id)!;
            const cut = around.kind === 'container' ? this.clip(id, around) : '';
            inner = `<g${matrixAttribute(around.transform)}${cut ?? ''}>${inner}</g>`;
          }
          inner = levels[depth]!.map((id) => this.use(this.names.get(id)!, '')).join('') + inner;
        }
        const placed = clip === '' ? inner : `<g${clip}>${inner}</g>`;
        return mirror === null ? placed : `<g${matrixAttribute(mirror)}>${placed}</g>`;
      })
      .join('');
    return `<g data-vector-studio="background-blur"${preciseMatrixAttribute(invert(parent))}${this.opacity(node)} mask="url(#${mask})"><g filter="url(#${blur})">${body}</g></g>`;
  }

  /** The element of `node` with the attributes `head`; `page` maps its space to the page. */
  private element(node: ExportNode, head: string, page: SceneAffine): string {
    switch (node.kind) {
      case 'container': {
        const clip = this.clip(node.id, node);
        if (clip === null) return '';
        const body = paintedChildren(this.scene, node)
          .map((child) => this.node(child, page))
          .join('');
        return body === '' ? '' : `<g${head}${clip}>${body}</g>`;
      }
      case 'path': {
        const { fill, geometry } = node;
        const aligned = node.stroke?.align !== undefined && node.stroke.width > 0;
        const image = fill !== null && isSceneImagePaint(fill) && !repeats(fill);
        if (image) {
          const stroke = aligned ? '' : this.stroke(node.stroke, geometry);
          const body =
            this.imageFill(fill, geometry) +
            (aligned
              ? this.alignedStroke(node.stroke, geometry)
              : stroke === ' stroke="none"'
                ? ''
                : `<path d="${svgPathData(geometry)}" fill="none"${stroke}/>`);
          return body === '' ? '' : `<g${head}>${body}</g>`;
        }
        const rule = fill !== null && geometry.fillRule === 'evenodd' ? ' fill-rule="evenodd"' : '';
        const shape = `d="${svgPathData(geometry)}"${this.paint('fill', fill, () => pointsBox(geometry))}${rule}`;
        if (!aligned) return `<path${head} ${shape}${this.stroke(node.stroke, geometry)}/>`;
        const under = fill === null ? '' : `<path ${shape}/>`;
        return `<g${head}>${under}${this.alignedStroke(node.stroke, geometry)}</g>`;
      }
      case 'text': {
        const body = this.text(node);
        return body === ''
          ? ''
          : `<g${head} xml:space="preserve" xml:lang="${escapeXml(node.lang)}">${body}</g>`;
      }
    }
  }

  write(): string {
    const { x, y, width, height } = this.scene.bounds;
    const body = this.scene.rootOrder.map((id) => this.node(id, IDENTITY)).join('');
    const defs = this.defs.length === 0 ? '' : `<defs>${this.defs.join('')}</defs>`;
    return (
      `<svg xmlns="http://www.w3.org/2000/svg"${this.xlink ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : ''} version="1.1" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">` +
      `${defs}${body}</svg>\n`
    );
  }
}

/**
 * V134-X2: the rule of an adjusted image as SVG primitives, one for each of its three steps: gain
 * and contrast, saturation as the matrix of `saturate`, and the tone table. Numbers have 6
 * significant digits.
 */
function adjustPrimitives(adjust: NonNullable<SceneImagePaint['adjust']>): string {
  const { slopes, intercept, saturation, low, high } = imageAdjustCoefficients(adjust);
  const number = (value: number) => String(Number(value.toPrecision(6)));
  const transfer = (attributes: (channel: number) => string) =>
    `<feComponentTransfer>${['R', 'G', 'B']
      .map((name, channel) => `<feFunc${name} ${attributes(channel)}/>`)
      .join('')}</feComponentTransfer>`;
  const luminance = [0.213, 0.715, 0.072];
  const rows = luminance.map((_, row) => {
    const lanes = luminance.map(
      (weight, column) => weight * (1 - saturation) + (row === column ? saturation : 0),
    );
    return `${lanes.map(number).join(' ')} 0 0`;
  });
  const table = [0, low, 0.5, high, 1].map(number).join(' ');
  return (
    transfer(
      (channel) =>
        `type="linear" slope="${number(slopes[channel]!)}" intercept="${number(intercept)}"`,
    ) +
    `<feColorMatrix type="matrix" values="${rows.join(' ')} 0 0 0 1 0"/>` +
    transfer(() => `type="table" tableValues="${table}"`)
  );
}

/** V32-E4: whether an image paint repeats (a pattern in SVG); the other wraps draw one image. */
function repeats(paint: SceneImagePaint): boolean {
  return paint.wrapX === 'repeat' && paint.wrapY === 'repeat';
}

/** The CSS name of a blend mode: `colorDodge` → `color-dodge` (V35-E2). */
export function cssBlendMode(mode: SceneBlendMode): string {
  return mode.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** V30-S5: the SVG text of an export scene. */
export function exportSceneToSvg(scene: ExportScene): string {
  return new SvgWriter(scene).write();
}
