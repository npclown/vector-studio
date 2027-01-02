import { probeNow, type RelayoutSplit } from './text-probe.js';
import type {
  PathStroke,
  RenderChangeSet,
  RenderNodeSnapshot,
  RendererSceneSynchronization,
  SceneApplyResult,
  SceneBlendMode,
  SceneAffine,
  SceneEffect,
  SceneGradient,
  SceneIdentity,
  SceneImagePaint,
  SceneRejectionReason,
  ScenePathGeometry,
  ScenePaint,
  ScenePathVerb,
  SceneStroke,
  SceneTextRun,
  SceneTextUnderline,
  TextLayoutResult,
  SceneClip,
} from '@vector-studio/contracts';
import { SCENE_TEXT_MAX_CLUSTERS } from '@vector-studio/contracts';
import type {
  CornerRadii,
  ContainerBlendMode,
  DocumentV8,
  Effect,
  Fill,
  ContentFlip,
  FillPaint,
  Frame,
  Gradient,
  ImageAsset,
  LineNodeV8,
  PathNodeV8,
  NodeV8,
  Paint,
  PathData,
  SectionNode,
  Stroke,
  StrokeAlign,
  TextNodeV8,
} from '@vector-studio/model';
import { fillDraws, imageKeys } from './fills.js';
import {
  DEFAULT_PAGE_BACKGROUND,
  MAX_EFFECTS,
  MAX_FILLS,
  MAX_STROKES,
  OLDER_ARROWS,
  isImagePaint,
  storedReferences,
} from '@vector-studio/model';
import { contoursPath } from './boolean-command.js';
import { equalPath } from './boolean-path.js';
import type { BSegment } from './boolean/index.js';
import { boxOutline, smoothsBox } from './box-outline.js';
import { BooleanResults, type BooleanOutcome, type SourceLookup } from './boolean-result.js';
import { ExpansionCache, sourceAppearance, type Expansion } from './expansion.js';
import { localTransform, multiply, QUARTER_ARC_HANDLE, type Matrix } from './geometry.js';
import { cropPlacement } from './image-placement.js';
import { lineDashes, type LineDash } from './line-dash.js';
import { paintOrder } from './paint-order.js';
import {
  endKinds,
  headContour,
  headCut,
  headVertices,
  isFilledKind,
  needsFillMode,
  pathSource,
  shownHeads,
  showsHeads,
} from './path-ends.js';
import {
  fillCoverage,
  grownOutline,
  innerReach,
  layerOutline,
  showsSpread,
  spreadOf,
  visibleShadows,
  type OutlineBox,
} from './shadow-spread.js';
import { effectiveStrokeAlign } from './stroke-align.js';
import { strokeBand } from './stroke-band.js';
import { fillOutline as unitedPieces, headedOutline, headedPieces } from './stroke-outline.js';
import { drawnStrokes, layerStrokes, nodeStrokes } from './strokes.js';
import { displayText } from './text-case.js';
import { layoutMarkers } from './text-lists.js';
import type { TextLayouter } from './text.js';
import { inBoolean, instancesReaching, isOpen } from './tree.js';
import type { DiagnosticEvent } from './types.js';

// The scene projector (P5 plan, section 4.5; MVP M1 contract, section 5): maps the active page of
// the document to `contracts` scene data and keeps an injected renderer synchronized with it.
//
// Every node of the page projects with its parent-local transform under its scene parent: the
// page root (`null`), a group or mask group (its ID) or a frame's content container. A frame is
// one unit of two to four scene nodes with synthetic IDs (the frame ID, U+0000 and a role). After
// a rejected set the projector isolates the units one per set in document pre-order and leaves
// the rejected ones out with their subtrees, until a change touches the subtree again.
//
// A section (V-174 contract, section 4) projects as a group, under its own ID, of a frame unit that
// draws its box and of its children.
//
// A `symbol` projects exactly as a frame. An `instance` (MVP M7 contract, section 4) projects as
// a frame unit with the instance's own placement and the source's fill and stroke, holding its
// expansion from the editor's expansion cache; an expanded node gets the scene ID of the
// instance, U+0000, `@` and its source node ID, so `documentIdOf` maps it to the instance, and
// the instance with its whole expansion is one unit for isolation. An instance inside an expansion
// (V-122 contract, V122-X6) projects the same way under its own expanded scene ID.
//
// A text node (MVP M6c contract, section 4) projects one E28 `text` leaf from the editor's layout
// of it, the layouter injected into the projector (M6c-Q2 (a)); expanded instance text projects
// the same way from the expanded node object. Without a layouter text projects nothing and the
// projector reports `editor.text-unavailable` once per page (M6c-P3).

/** Frame-local path geometry for a custom node (its extension's `toScene`), or null. */
export type CustomProjection = (node: NodeV8) => PathData | null;

/** Synthetic scene IDs of a frame (M1 contract, section 5); document IDs never hold U+0000. */
export function frameContentId(frameId: string): string {
  return `${frameId}\u0000content`;
}
export function frameBackgroundId(frameId: string): string {
  return `${frameId}\u0000background`;
}
export function frameBorderId(frameId: string, index = 0): string {
  return `${frameId}\u0000border${index === 0 ? '' : index}`;
}

/** V174-D1: the scene ID of a section's stand-in, a frame unit under its group. */
export function sectionBoxId(sectionId: string): string {
  return `${sectionId}\u0000box`;
}

/**
 * The scene ID of the expanded copy of source node `nodeId` inside instance `instanceId` (M7
 * contract, section 4.1); an expanded frame's roles follow it (`frameContentId` of this ID).
 */
export function expandedId(instanceId: string, nodeId: string): string {
  return `${instanceId}\u0000@${nodeId}`;
}

/**
 * The document ID a scene ID stands for: synthetic frame IDs map back to the frame, and every
 * scene ID of an instance's expansion to the instance.
 */
export function documentIdOf(sceneId: string): string {
  const index = sceneId.indexOf('\u0000');
  return index < 0 ? sceneId : sceneId.slice(0, index);
}

const IDENTITY_TRANSFORM = [1, 0, 0, 1, 0, 0] as const;
const ZERO_RADII = [0, 0, 0, 0] as const;
/**
 * Segments of a fill-mode round cap's half circle (section 5). A line-only polygon, not cubics:
 * the fill kernel rejects cubic caps that share the shaft's end edge (M1-U5 probe), while 16
 * chords stay within 0.25 px up to zoom 104 / w (chord error (w/2)(1 − cos(π/32))).
 */
const ROUND_CAP_SEGMENTS = 16;
/** Above the model's tree depth bound (256), so every walk up a parent chain ends. */
const PARENT_WALK_LIMIT = 300;

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function pathGeometry(path: PathData, sx: number, sy: number): ScenePathGeometry {
  return {
    kind: 'path',
    verbs: [...path.verbs],
    points: path.points.map((value, index) => value * (index % 2 === 0 ? sx : sy) + 0),
    fillRule: path.fillRule,
  };
}

/** Corner radii scaled by `min(1, w/(tl+tr), w/(bl+br), h/(tl+bl), h/(tr+br))` (section 5). */
export function clampedRadii(
  radii: readonly [number, number, number, number],
  width: number,
  height: number,
): [number, number, number, number] {
  const [tl, tr, br, bl] = radii;
  let f = 1;
  for (const [size, sum] of [
    [width, tl + tr],
    [width, bl + br],
    [height, tl + bl],
    [height, tr + br],
  ] as const) {
    if (sum > 0) f = Math.min(f, size / sum);
  }
  return f === 1 ? [tl, tr, br, bl] : [tl * f, tr * f, br * f, bl * f];
}

type Vec = Readonly<{ x: number; y: number }>;

/** `p + s·q`. */
function add(p: Vec, q: Vec, s = 1): Vec {
  return { x: p.x + q.x * s, y: p.y + q.y * s };
}

/** A path built from subpaths; negative zero is removed so equal geometry compares equal. */
class Outline {
  readonly verbs: ScenePathVerb[] = [];
  readonly points: number[] = [];

  private push(verb: ScenePathVerb, points: readonly Vec[]): this {
    this.verbs.push(verb);
    for (const p of points) this.points.push(p.x + 0, p.y + 0);
    return this;
  }

  move(p: Vec): this {
    return this.push('move', [p]);
  }

  line(p: Vec): this {
    return this.push('line', [p]);
  }

  cubic(c1: Vec, c2: Vec, p: Vec): this {
    return this.push('cubic', [c1, c2, p]);
  }

  close(): this {
    return this.push('close', []);
  }

  polygon(vertices: readonly Vec[]): this {
    this.move(vertices[0]!);
    vertices.slice(1).forEach((vertex) => this.line(vertex));
    return this.close();
  }

  /**
   * The closed quad of width `w` along `from → to`: the shaft and line-head rectangle form;
   * `direction`, when given, is the unit direction (a dash piece takes the line's).
   */
  bar(from: Vec, to: Vec, w: number, direction?: Vec): this {
    // E24-K7's line length, as renderer-core measures it.
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    const m = direction ?? { x: dx / length, y: dy / length };
    const q = { x: -m.y, y: m.x };
    const h = w / 2;
    return this.polygon([add(from, q, -h), add(to, q, -h), add(to, q, h), add(from, q, h)]);
  }

  /** A closed contour of lines and cubics. */
  contour(segments: readonly BSegment[]): this {
    const { verbs, points } = contoursPath([segments]);
    this.verbs.push(...verbs);
    for (const value of points) this.points.push(value + 0);
    return this;
  }

  geometry(): ScenePathGeometry {
    return { kind: 'path', verbs: this.verbs, points: this.points, fillRule: 'nonzero' };
  }
}

type PathContent = Pick<Extract<RenderNodeSnapshot, { kind: 'path' }>, 'geometry' | 'style'>;

/**
 * V32-S4: the image table a projection resolves image paints against, or null when the projector
 * does not project images (`EditorOptions.projectImages` off): then an image fill projects as no
 * fill. A document without images passes `{}`.
 */
export type ImageProjection = Readonly<Record<string, ImageAsset>> | null;

/**
 * M4-P1 (MVP M4 contract, section 3): a colour passes through unchanged; a gradient, stored in
 * the unit box of the node's frame, is composed into the box `w × h` of node-local space,
 * `transform = diag(w*, h*) · T` with an axis of size 0 folded as 1 (E23, gradient space).
 *
 * V32-M5, S4: with a fill-slot paint, an image paint composes through `images` into the scene
 * image paint for the box `w × h` (see `composeImagePaint`), or null: no table (the option is
 * off), no entry, or a box with a zero axis.
 */
export function composePaint(paint: Paint, width: number, height: number): ScenePaint;
export function composePaint(
  paint: FillPaint,
  width: number,
  height: number,
  images: ImageProjection,
): ScenePaint | null;
export function composePaint(
  paint: FillPaint,
  width: number,
  height: number,
  images: ImageProjection = null,
): ScenePaint | null {
  if (!('kind' in paint)) return paint;
  if (paint.kind === 'image') return composeImagePaint(paint, width, height, images);
  return composeGradient(paint, width, height);
}

function composeGradient(paint: Gradient, width: number, height: number): SceneGradient {
  const sx = width > 0 ? width : 1;
  const sy = height > 0 ? height : 1;
  const [a, b, c, d, e, f] = paint.transform;
  return {
    kind: paint.kind,
    transform: [sx * a + 0, sy * b + 0, sx * c + 0, sy * d + 0, sx * e + 0, sy * f + 0],
    stops: paint.stops.map((stop) => ({ offset: stop.offset, color: stop.color })),
    spread: paint.spread,
  };
}

/**
 * V32-M5, S4: the scene image paint of `paint` in a node box `w × h` (image `iw × ih`, from
 * `images`). The transform maps the image's unit square to node-local space: `stretch` the box;
 * `fill` the image scaled by `max(w/iw, h/ih)` and centred, or as its crop says (V83-P1), `fit`
 * by `min` and centred; `tile` `iw·scale × ih·scale` from the top-left. Wraps: `stretch`, `fill` extend on both axes; `fit`
 * extends on the axis the image spans and decals the letterboxed one (both extend when the
 * aspects match); `tile` repeats on both. A flipped paint is then
 * mirrored (V67-E2), and an adjusted one keeps its values (V134-K1). Null for a zero-size axis, no table or no entry.
 */
function composeImagePaint(
  paint: Extract<FillPaint, { kind: 'image' }>,
  width: number,
  height: number,
  images: ImageProjection,
): SceneImagePaint | null {
  const placed = uprightImagePaint(paint, width, height, images);
  if (placed === null) return null;
  // V134-K1: the values as they are stored.
  const upright = paint.adjust === undefined ? placed : { ...placed, adjust: paint.adjust };
  if (paint.flipX !== true && paint.flipY !== true) return upright;
  // V67-E2: the placed image mirrored in the node's box.
  const transform = multiply(flipTransform(paint, width, height), upright.transform);
  return { ...upright, transform: transform.map((v) => v + 0) as unknown as SceneAffine };
}

/** V67-S1: the mirror of a `width` by `height` box by `flip`, in the box's own axes. */
export function flipTransform(flip: ContentFlip, width: number, height: number): Matrix {
  const x = flip.flipX === true;
  const y = flip.flipY === true;
  return [x ? -1 : 1, 0, 0, y ? -1 : 1, x ? width : 0, y ? height : 0];
}

function uprightImagePaint(
  paint: Extract<FillPaint, { kind: 'image' }>,
  width: number,
  height: number,
  images: ImageProjection,
): SceneImagePaint | null {
  if (images === null || !Object.hasOwn(images, paint.image)) return null;
  if (!(width > 0) || !(height > 0)) return null;
  const { width: iw, height: ih } = images[paint.image]!;
  const image = paint.image;
  if (paint.scaleMode === 'stretch') {
    return {
      kind: 'image',
      image,
      transform: [width, 0, 0, height, 0, 0],
      wrapX: 'extend',
      wrapY: 'extend',
    };
  }
  if (paint.scaleMode === 'tile') {
    const w = iw * paint.scale;
    const h = ih * paint.scale;
    return {
      kind: 'image',
      image,
      transform: [w, 0, 0, h, 0, 0],
      wrapX: 'repeat',
      wrapY: 'repeat',
    };
  }
  if (paint.scaleMode === 'fill' && paint.crop !== undefined) {
    const { x, y, width: w, height: h } = cropPlacement(paint.crop, width, height, iw, ih);
    return {
      kind: 'image',
      image,
      transform: [w, 0, 0, h, x, y],
      wrapX: 'extend',
      wrapY: 'extend',
    };
  }
  const fit = paint.scaleMode === 'fit';
  const s = fit ? Math.min(width / iw, height / ih) : Math.max(width / iw, height / ih);
  const w = iw * s;
  const h = ih * s;
  const transform = [w, 0, 0, h, (width - w) / 2 + 0, (height - h) / 2 + 0] as const;
  if (!fit) return { kind: 'image', image, transform, wrapX: 'extend', wrapY: 'extend' };
  // The aspects match when `width · ih = height · iw`; otherwise the smaller ratio's axis spans.
  const left = width * ih;
  const right = height * iw;
  return {
    kind: 'image',
    image,
    transform,
    wrapX: left <= right ? 'extend' : 'decal',
    wrapY: left >= right ? 'extend' : 'decal',
  };
}

/**
 * M4-P2: a primitive stroke is exactly `{ color, width }`, the only shape the renderer's
 * `copyStroke` accepts, so cap, join, miter limit and dash are left out; its paint is composed
 * in the box `w × h` (M4-P1).
 */
function primitiveStroke(stroke: Stroke | null, width: number, height: number): SceneStroke | null {
  return stroke === null
    ? null
    : { color: composePaint(stroke.color, width, height), width: stroke.width };
}

/**
 * M4-P2: a path stroke carries color, width, cap, join and miter limit, and `dash` only when it
 * is not null (M4-Q14 (a)), so a solid stroke's snapshot is the pre-M4 one (E24-S2); its paint
 * is composed in the box `w × h` (M4-P1). `align` is its effective position (V71-S3).
 */
function pathStroke(
  stroke: Stroke | null,
  width: number,
  height: number,
  align?: StrokeAlign,
): PathStroke | null {
  if (stroke === null) return null;
  const { cap, join, miterLimit, dash } = stroke;
  const color = composePaint(stroke.color, width, height);
  return {
    color,
    width: stroke.width,
    cap,
    join,
    miterLimit,
    ...(dash === null ? {} : { dash }),
    ...(align === undefined ? {} : { align }),
  };
}

/** `pathStroke` along the closed outline of a rectangle, an ellipse or a border. */
function boxStroke(stroke: Stroke | null, width: number, height: number): PathStroke | null {
  return pathStroke(stroke, width, height, effectiveStrokeAlign(stroke, null));
}

/**
 * V71-R2: whether the separate fill and stroke leaves of a `w × h` box all project as its outline:
 * one of the strokes has a position (V86-R3) and the box is not empty.
 */
function boxOutlined(strokes: readonly Stroke[], width: number, height: number): boolean {
  return (
    width > 0 &&
    height > 0 &&
    strokes.some((stroke) => effectiveStrokeAlign(stroke, null) !== undefined)
  );
}

export { QUARTER_ARC_HANDLE };

/**
 * M4-P4: the outline of a `w × h` rectangle with clamped radii `[tl, tr, br, bl]`, from
 * `(tl, 0)` clockwise on screen; a zero radius has no cubic and a zero-length line is omitted.
 */
export function rectangleOutline(
  width: number,
  height: number,
  radii: readonly [number, number, number, number],
): ScenePathGeometry {
  const [tl, tr, br, bl] = radii;
  const k = QUARTER_ARC_HANDLE;
  const w = width;
  const h = height;
  const outline = new Outline().move({ x: tl, y: 0 });
  let at: Vec = { x: tl, y: 0 };
  const line = (p: Vec) => {
    if (p.x !== at.x || p.y !== at.y) outline.line(p);
    at = p;
  };
  const cubic = (c1: Vec, c2: Vec, p: Vec) => {
    outline.cubic(c1, c2, p);
    at = p;
  };
  line({ x: w - tr, y: 0 });
  if (tr > 0) cubic({ x: w - tr + k * tr, y: 0 }, { x: w, y: tr - k * tr }, { x: w, y: tr });
  line({ x: w, y: h - br });
  if (br > 0)
    cubic({ x: w, y: h - br + k * br }, { x: w - br + k * br, y: h }, { x: w - br, y: h });
  line({ x: bl, y: h });
  if (bl > 0) cubic({ x: bl - k * bl, y: h }, { x: 0, y: h - bl + k * bl }, { x: 0, y: h - bl });
  if (tl > 0) {
    line({ x: 0, y: tl });
    cubic({ x: 0, y: tl - k * tl }, { x: tl - k * tl, y: 0 }, { x: tl, y: 0 });
  }
  return outline.close().geometry();
}

/**
 * M4-P4: the outline of a `w × h` ellipse, from `(w, h/2)` through `(w/2, h)`, `(0, h/2)` and
 * `(w/2, 0)` as four cubics, clockwise on screen.
 */
export function ellipseOutline(width: number, height: number): ScenePathGeometry {
  const k = QUARTER_ARC_HANDLE;
  const rx = width / 2;
  const ry = height / 2;
  const kx = k * rx;
  const ky = k * ry;
  return new Outline()
    .move({ x: width, y: ry })
    .cubic({ x: width, y: ry + ky }, { x: rx + kx, y: height }, { x: rx, y: height })
    .cubic({ x: rx - kx, y: height }, { x: 0, y: ry + ky }, { x: 0, y: ry })
    .cubic({ x: 0, y: ry - ky }, { x: rx - kx, y: 0 }, { x: rx, y: 0 })
    .cubic({ x: rx + kx, y: 0 }, { x: width, y: ry - ky }, { x: width, y: ry })
    .close()
    .geometry();
}

/**
 * M4-P3: whether a rectangle-shaped stroke (a rectangle, or a frame, symbol or instance border)
 * stays a P1 primitive: no stroke, a round join with no dash, or an empty box, which draws
 * nothing as a primitive (P1 degenerate rule) and would draw a line as a path. A stroke inside or
 * outside the edge is never a primitive's (V71-R2).
 */
function rectanglePrimitive(stroke: Stroke | null, width: number, height: number): boolean {
  return (
    stroke === null ||
    (stroke.join === 'round' &&
      stroke.dash === null &&
      effectiveStrokeAlign(stroke, null) === undefined) ||
    width === 0 ||
    height === 0
  );
}

/** M4-P3, V71-R2: an ellipse stays a primitive with no stroke, no dash or position, or an empty box. */
function ellipsePrimitive(stroke: Stroke | null, width: number, height: number): boolean {
  return (
    stroke === null ||
    (stroke.dash === null && effectiveStrokeAlign(stroke, null) === undefined) ||
    width === 0 ||
    height === 0
  );
}

/**
 * A fill-mode round cap at end `e` with outward direction `u` and cap side `s`: the half disc
 * from `e + (w/2)s` through `e + (w/2)u` to `e − (w/2)s` in 16 chords, both ends exact.
 */
function halfDisc(outline: Outline, e: Vec, u: Vec, s: Vec, h: number): void {
  outline.move(add(e, s, h));
  for (let k = 1; k < ROUND_CAP_SEGMENTS; k += 1) {
    const angle = (k * Math.PI) / ROUND_CAP_SEGMENTS;
    const c = Math.cos(angle);
    const t = Math.sin(angle);
    outline.line(add(e, { x: c * s.x + t * u.x, y: c * s.y + t * u.y }, h));
  }
  outline.line(add(e, s, -h)).close();
}

/**
 * The scene content of a line (section 5, M4-P5, V168-G5): stroke mode (no filled head and no
 * dash, or a dash and no head) keeps the line's stroke; fill mode is one filled outline in the stroke
 * paint, with the literal vertex lists, the shaft dashed in editor-core when the stroke is.
 */
export function lineContent(node: LineNodeV8): PathContent {
  const { width: fw, height: fh } = node.frame;
  const [x0, y0, x1, y1] = node.points;
  const p0 = { x: x0 * fw, y: y0 * fh };
  const p1 = { x: x1 * fw, y: y1 * fh };
  const stroke = node.stroke;
  const w = stroke?.width ?? 0;
  // E24-K7's line length, as renderer-core's `expandDash` measures it, bit for bit.
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const length = Math.sqrt(dx * dx + dy * dy);
  const plain = new Outline().move(p0).line(p1);
  const strokeMode = (outline: Outline): PathContent => ({
    geometry: outline.geometry(),
    style: { fill: null, stroke: pathStroke(stroke, fw, fh) },
  });
  if (stroke === null || w === 0 || length === 0) return strokeMode(plain);
  const d = { x: dx / length, y: dy / length };
  const n = { x: -d.y, y: d.x };
  // Each end: tip T, outward direction u, base centre B = T − 4w·u, base corners B ± 2w·n, the
  // cap side N (n at P0, −n at P1), and how far the shaft stops before T: at a triangle's base,
  // or at V168-G2's cut of a newer head.
  const ends = (
    [
      [node.startArrow, p0, { x: -d.x, y: -d.y }, n],
      [node.endArrow, p1, d, { x: -n.x, y: -n.y }],
    ] as const
  ).map(([arrow, tip, out, side]) => {
    const base = add(tip, out, -4 * w);
    const cut = arrow === 'triangle' ? 4 * w : headCut(arrow, w);
    const foot = cut === 0 ? tip : arrow === 'triangle' ? base : add(tip, out, -cut);
    const [plus, minus] = [add(base, n, 2 * w), add(base, n, -2 * w)];
    return { arrow, tip, out, side, cut, foot, plus, minus };
  });
  const dash = stroke.dash;
  if (
    dash === null
      ? ends.every((end) => !isFilledKind(end.arrow))
      : ends.every((end) => end.arrow === 'none')
  ) {
    // A dashed line here has no head; `line` heads join the stroke only when it is solid.
    for (const end of ends) {
      if (end.arrow === 'line') plain.move(end.plus).line(end.tip).line(end.minus);
    }
    return strokeMode(plain);
  }
  // M4-P5: the dashes of the whole segment; past E24-K8's limit the line goes to stroke mode
  // with the dash and no heads, so the renderer reports `dash-limit` and draws nothing.
  const dashes = dash === null ? null : lineDashes(length, dash);
  if (dash !== null && dashes === null) return strokeMode(plain);
  const outline = new Outline();
  const [start, end] = [ends[0]!, ends[1]!];
  const s0 = start.foot;
  const s1 = end.foot;
  // The shaft and its cap pieces, unless the heads leave no shaft (tested before extension).
  if ((s1.x - s0.x) * d.x + (s1.y - s0.y) * d.y > 0) {
    if (dashes === null) {
      const square = stroke.cap === 'square';
      const a0 = square && start.cut === 0 ? add(s0, d, -w / 2) : s0;
      const a1 = square && end.cut === 0 ? add(s1, d, w / 2) : s1;
      outline.bar(a0, a1, w);
      if (stroke.cap === 'round') {
        for (const { cut, tip: e, out: u, side: s } of ends) {
          if (cut === 0) halfDisc(outline, e, u, s, w / 2);
        }
      }
    } else {
      dashedShaft(outline, dashes, { p0, p1, d, n, length, w, cap: stroke.cap }, start, end);
    }
  }
  ends.forEach((head, index) => {
    if (head.arrow === 'triangle') {
      outline.polygon(
        index === 0 ? [head.tip, head.minus, head.plus] : [head.tip, head.plus, head.minus],
      );
    } else if (head.arrow === 'line') {
      outline.bar(head.tip, head.plus, w).bar(head.tip, head.minus, w);
    } else if (head.arrow !== 'none') {
      outline.contour(headContour({ kind: head.arrow, tip: head.tip, out: head.out, w }));
    }
  });
  return {
    geometry: outline.geometry(),
    style: { fill: composePaint(stroke.color, fw, fh), stroke: null },
  };
}

type LineEnd = Readonly<{ cut: number; foot: Vec }>;
type Shaft = Readonly<{
  p0: Vec;
  p1: Vec;
  d: Vec;
  n: Vec;
  length: number;
  w: number;
  cap: Stroke['cap'];
}>;

/**
 * M4-P5: the dashes of the segment clipped to the shaft (from a filled head's cut, or the tip, to
 * the other), each a bar of width `w` with the stroke's cap at its ends, no cap at an end on a
 * cut; a zero-length dash is a disc, a local-axis-aligned `w × w` square (E24-K5) or
 * nothing for `butt`. Every piece winds as the solid shaft does, so the nonzero union holds.
 */
function dashedShaft(
  outline: Outline,
  dashes: readonly LineDash[],
  shaft: Shaft,
  start: LineEnd,
  end: LineEnd,
): void {
  const { p0, p1, d, n, length, w, cap } = shaft;
  const h = w / 2;
  const startCut = start.cut > 0;
  const endCut = end.cut > 0;
  const from = start.cut;
  const to = length - end.cut;
  const minusD = { x: -d.x, y: -d.y };
  const minusN = { x: -n.x, y: -n.y };
  const at = (s: number): Vec => {
    if (startCut && s === from) return start.foot;
    if (endCut && s === to) return end.foot;
    if (s === 0) return p0;
    if (s === length) return p1;
    return add(p0, d, s);
  };
  for (const piece of dashes) {
    if (piece.s1 < from || piece.s0 > to) continue;
    const c0 = piece.s0 < from ? from : piece.s0;
    const c1 = piece.s1 > to ? to : piece.s1;
    const cut0 = startCut && c0 === from;
    const cut1 = endCut && c1 === to;
    const e0 = at(c0);
    if (c0 === c1) {
      if (cut0 || cut1) continue;
      if (cap === 'round') {
        // The full disc: the end cap's half disc and its continuation, both axis points exact.
        outline.move(add(e0, minusN, h));
        for (let k = 1; k < 2 * ROUND_CAP_SEGMENTS; k += 1) {
          if (k === ROUND_CAP_SEGMENTS) {
            outline.line(add(e0, minusN, -h));
            continue;
          }
          const angle = (k * Math.PI) / ROUND_CAP_SEGMENTS;
          const c = Math.cos(angle);
          const t = Math.sin(angle);
          outline.line(add(e0, { x: c * minusN.x + t * d.x, y: c * minusN.y + t * d.y }, h));
        }
        outline.close();
      } else if (cap === 'square') {
        outline.polygon([
          { x: e0.x - h, y: e0.y - h },
          { x: e0.x + h, y: e0.y - h },
          { x: e0.x + h, y: e0.y + h },
          { x: e0.x - h, y: e0.y + h },
        ]);
      }
      continue;
    }
    const e1 = at(c1);
    const square = cap === 'square';
    outline.bar(square && !cut0 ? add(e0, d, -h) : e0, square && !cut1 ? add(e1, d, h) : e1, w, d);
    if (cap === 'round') {
      if (!cut0) halfDisc(outline, e0, minusD, n, h);
      if (!cut1) halfDisc(outline, e1, d, minusN, h);
    }
  }
}

type TextContent = Pick<
  Extract<RenderNodeSnapshot, { kind: 'text' }>,
  'kind' | 'generation' | 'lang' | 'runs'
>;

/**
 * M6c-P1: the scene content of text node `node` from its layout `layout` (M6a contract, section
 * 3.1): `generation` and `lang` of the result, and one scene run per maximal sequence of clusters
 * with the same run index on one line, in text order, with the run's font list, size, face, colour
 * and bars (V49-R2), copied as fills are. Every cluster is emitted, whitespace included; an empty
 * node has none. A list marker is a run of its own before its line's (V70-R3, V112-R1); the last markers
 * that would pass the scene's cluster bound are left out whole.
 */
export const textContent = (node: TextNodeV8, layout: TextLayoutResult): TextContent =>
  textRuns(node, layout).content;

/**
 * `textContent`, and beside each of its runs the index of the node's run it draws; null for a list
 * marker and an ellipsis (V161-K7).
 */
export function textRuns(
  node: TextNodeV8,
  layout: TextLayoutResult,
): Readonly<{ content: TextContent; sources: readonly (number | null)[] }> {
  // V115-L2: the clusters hold the display text's characters, at the node text's offsets.
  const text = displayText(node.runs);
  const runs: SceneTextRun[] = [];
  const sources: (number | null)[] = [];
  // V85-P2: one composed gradient per run of the node, for each of its scene runs.
  const colors = node.runs.map(({ color }) =>
    'kind' in color ? composeGradient(color, node.frame.width, node.frame.height) : color,
  );
  type Current = Readonly<{
    run: number;
    line: number;
    clusters: SceneTextRun['clusters'][number][];
  }>;
  let current: Current | null = null;
  const close = (done: Current) => {
    const style = node.runs[done.run]!;
    const bar =
      style.underline === true || style.strikethrough === true
        ? barOf(done.clusters, layout.lines[done.line]!)
        : null;
    sources.push(done.run);
    runs.push({
      fontList: layout.fontLists[done.run]!,
      size: style.size,
      color: colors[done.run]!,
      clusters: done.clusters,
      ...(style.weight === undefined || style.weight === 400 ? {} : { weight: style.weight }),
      ...(style.italic === true ? { italic: true } : {}),
      ...(bar !== null && style.underline === true ? { underline: bar } : {}),
      ...(bar !== null && style.strikethrough === true ? { strikethrough: bar } : {}),
    });
  };
  // V112-R1: the longest prefix of the markers whose clusters fit beside the text's.
  let room = SCENE_TEXT_MAX_CLUSTERS - layout.clusters.length;
  const all = layoutMarkers(layout);
  let kept = 0;
  while (kept < all.length && all[kept]!.clusters.length <= room) {
    room -= all[kept]!.clusters.length;
    kept += 1;
  }
  const markers = all.slice(0, kept);
  let marked = 0;
  const mark = (line: number) => {
    // V115-T4: the ellipsis of a cut text comes after its line's runs, so at the end.
    for (
      ;
      marked < markers.length &&
      markers[marked]!.line <= line &&
      (line === Infinity || markers[marked]!.after !== true);
      marked += 1
    ) {
      const { run, y, fontList, clusters } = markers[marked]!;
      const { size, weight, italic } = node.runs[run]!;
      sources.push(null);
      runs.push({
        fontList,
        size,
        color: colors[run]!,
        clusters: clusters.map(({ text: glyph, x, advance }) => ({ text: glyph, x, y, advance })),
        ...(weight === undefined || weight === 400 ? {} : { weight }),
        ...(italic === true ? { italic: true } : {}),
      });
    }
  };
  for (const cluster of layout.clusters) {
    if (current === null || current.run !== cluster.run || current.line !== cluster.line) {
      if (current !== null) close(current);
      mark(cluster.line);
      current = { run: cluster.run, line: cluster.line, clusters: [] };
    }
    current.clusters.push({
      text: text.slice(cluster.start, cluster.end),
      x: cluster.x,
      y: cluster.y,
      advance: cluster.advance,
    });
  }
  if (current !== null) close(current);
  mark(Infinity);
  const { generation, lang } = layout;
  return { content: { kind: 'text', generation, lang, runs }, sources };
}

/**
 * V49-R2, V70-R1: the underline and strikethrough of one scene run: from the least to the greatest pen position of its
 * clusters, cut at the line's content end, so hanging spaces have no bar; null when empty.
 */
function barOf(
  clusters: SceneTextRun['clusters'],
  line: TextLayoutResult['lines'][number],
): SceneTextUnderline | null {
  let from = Infinity;
  let to = -Infinity;
  for (const { x, advance } of clusters) {
    from = Math.min(from, x, x + advance);
    to = Math.max(to, x, x + advance);
  }
  to = Math.min(to, line.left + line.width);
  return to > from ? { x: from, width: to - from } : null;
}

/**
 * Which node effects the projector emits (`EditorOptions.projectEffects`): `false` none, `true`
 * E41's kinds (E41-S6), `'v1'` V-36's kinds too (V36-S5).
 */
export type EffectProjection = boolean | 'v1';

/**
 * E41-S5 and V36-S5: the scene effects of a node's `effects`, its visible entries in list order
 * with `σ = radius / 2` (E41-S4), in node-local units, which are the node's scene-local units.
 * Below `'v1'` the kinds V-36 adds are left out, so a host on `effects: 'v0'` keeps drawing the
 * node.
 */
export function sceneEffects(
  effects: readonly Effect[],
  projection: EffectProjection = 'v1',
): readonly SceneEffect[] {
  const out: SceneEffect[] = [];
  for (const effect of effects) {
    if (!effect.visible) continue;
    const sigma = effect.radius / 2;
    switch (effect.kind) {
      case 'dropShadow':
      case 'innerShadow':
        if (effect.kind === 'innerShadow' && projection !== 'v1') continue;
        out.push({
          kind: effect.kind,
          color: effect.color,
          offsetX: effect.offsetX,
          offsetY: effect.offsetY,
          sigma,
        });
        break;
      case 'layerBlur':
        out.push({ kind: 'layerBlur', sigma });
        break;
      case 'backgroundBlur':
        if (projection === 'v1') out.push({ kind: 'backgroundBlur', sigma });
        break;
    }
  }
  return out;
}

/**
 * The `effects` field of a snapshot (E41-S5, S6): present only when the projector emits
 * effects and the node has a visible one, so a scene without effects is the same value as
 * before E41.
 */
function effectField(
  effects: readonly Effect[],
  emit: EffectProjection,
): { effects?: readonly SceneEffect[] } {
  if (emit === false) return {};
  const scene = sceneEffects(effects, emit);
  return scene.length === 0 ? {} : { effects: scene };
}

/**
 * The `blendMode` field of a snapshot (V35-P4): present only when the projector emits blend
 * modes and the mode is not the default of its kind (`passThrough` on a container, `normal` on a
 * leaf), so a scene without blending is the same value as before V-35.
 */
function blendField(
  mode: ContainerBlendMode,
  container: boolean,
  emit: boolean,
): { blendMode?: SceneBlendMode } {
  if (!emit || mode === (container ? 'passThrough' : 'normal')) return {};
  return { blendMode: mode };
}

/**
 * The `blendMode` field of a group, frame, symbol or instance container (V35-P3, P5): its mode,
 * `normal` included, which isolates the container (V35-K3).
 */
function containerBlend(mode: ContainerBlendMode, emit: boolean): { blendMode?: SceneBlendMode } {
  return blendField(mode, true, emit);
}

/**
 * V35-P1: `paint` composed in the box `w × h` with its alpha multiplied by `opacity`. An image
 * paint has no alpha of its own in the scene (V32-S1), so its fill opacity does not enter here:
 * it goes to the opacity of the fill's own leaf (`imageLeafOpacity`, V32-M5 as implemented).
 * Null is no fill (V32-S4).
 */
export function composeFillPaint(
  fill: Fill,
  width: number,
  height: number,
  images: ImageProjection = null,
): ScenePaint | null {
  const paint = composePaint(fill.paint, width, height, images);
  if (paint === null) return null;
  const opacity = fill.opacity;
  if (opacity === 1) return paint;
  if (!('kind' in paint)) return { ...paint, a: paint.a * opacity };
  if (paint.kind === 'image') return paint;
  return {
    ...paint,
    stops: paint.stops.map((stop) => ({
      offset: stop.offset,
      color: { ...stop.color, a: stop.color.a * opacity },
    })),
  };
}

/**
 * The opacity of the leaf that draws `fill` on its own: an image fill's opacity (the scene image
 * paint has no alpha), 1 for a colour or gradient, whose alpha is folded into the paint.
 */
export function imageLeafOpacity(fill: Fill): number {
  return isImagePaint(fill.paint) ? fill.opacity : 1;
}

/**
 * Whether the fill must draw as a leaf of its own: an image fill below full opacity does, since
 * its opacity is the leaf's.
 */
function needsOwnLeaf(fill: Fill): boolean {
  return imageLeafOpacity(fill) !== 1;
}

/**
 * V83-E4: the outline the fills of `node` cover, in the node's own space, or null for a node
 * without one (an unowned custom type).
 */
export function fillOutline(
  node: Extract<NodeV8, { fills: readonly Fill[] }>,
  custom: CustomProjection,
): ScenePathGeometry | null {
  const { width, height } = node.frame;
  switch (node.type) {
    case 'rectangle':
    case 'frame':
    case 'symbol':
      return boxOutline(
        width,
        height,
        clampedRadii(node.cornerRadii ?? ZERO_RADII, width, height),
        node.cornerSmoothing ?? 0,
      );
    case 'ellipse':
      return ellipseOutline(width, height);
    case 'path':
      return pathGeometry(node.path, width, height);
    case 'custom': {
      const geometry = custom(node);
      return geometry === null ? null : pathGeometry(geometry, 1, 1);
    }
    default:
      return rectangleOutline(width, height, ZERO_RADII);
  }
}

type LeafContent =
  | Pick<Extract<RenderNodeSnapshot, { kind: 'path' }>, 'kind' | 'geometry' | 'style'>
  | Pick<Extract<RenderNodeSnapshot, { kind: 'primitive' }>, 'kind' | 'geometry' | 'style'>;

/**
 * The geometry and style of a filled leaf (rectangle, ellipse, path, custom) with fill `fill`
 * and stroke `stroke`, or null for an unowned custom type. With `outlined` a rectangle or ellipse
 * is its outline path whatever the stroke, the samples of a stroke leaf with a position (V71-R2).
 */
function filledContent(
  node: Extract<NodeV8, { type: 'rectangle' | 'ellipse' | 'path' | 'custom' }>,
  custom: CustomProjection,
  fill: ScenePaint | null,
  stroke: Stroke | null,
  outlined = false,
): LeafContent | null {
  const { width, height } = node.frame;
  switch (node.type) {
    case 'rectangle': {
      const radii = clampedRadii(node.cornerRadii, width, height);
      const { cornerSmoothing: smoothing = 0 } = node;
      // M4-P3: a stroke with a miter or bevel join or a dash draws as the M4-P4 outline, and a
      // smoothed box always as its own (V170-K1).
      if (
        outlined ||
        !rectanglePrimitive(stroke, width, height) ||
        smoothsBox(width, height, radii, smoothing)
      ) {
        return {
          kind: 'path',
          geometry: boxOutline(width, height, radii, smoothing),
          style: { fill, stroke: boxStroke(stroke, width, height) },
        };
      }
      return {
        kind: 'primitive',
        geometry: { kind: 'rectangle', width, height, cornerRadii: radii },
        style: { fill, stroke: primitiveStroke(stroke, width, height) },
      };
    }
    case 'ellipse':
      if (outlined || !ellipsePrimitive(stroke, width, height)) {
        return {
          kind: 'path',
          geometry: ellipseOutline(width, height),
          style: { fill, stroke: boxStroke(stroke, width, height) },
        };
      }
      return {
        kind: 'primitive',
        geometry: { kind: 'ellipse', width, height },
        style: { fill, stroke: primitiveStroke(stroke, width, height) },
      };
    case 'path':
      // Unit-box points scale by the frame; stroke width stays in page units.
      return {
        kind: 'path',
        geometry: pathGeometry(node.path, width, height),
        style: {
          fill,
          stroke: pathStroke(stroke, width, height, effectiveStrokeAlign(stroke, node.path.verbs)),
        },
      };
    case 'custom': {
      const geometry = custom(node);
      if (geometry === null) return null;
      return {
        kind: 'path',
        geometry: pathGeometry(geometry, 1, 1),
        style: {
          fill,
          stroke: pathStroke(stroke, width, height, effectiveStrokeAlign(stroke, geometry.verbs)),
        },
      };
    }
  }
}

/**
 * V67-R1: the transform of a flipped text, whose layout is mirrored in its frame, and its effects
 * with each mirrored axis's shadow offset negated, since the renderer maps offsets through that
 * transform and a shadow keeps its side.
 */
function mirroredText(
  node: TextNodeV8,
  emit: EffectProjection,
): { transform: SceneAffine; effects?: readonly SceneEffect[] } {
  const { width, height } = node.frame;
  const effects = node.effects.map((effect) =>
    'offsetX' in effect
      ? {
          ...effect,
          offsetX: node.flipX === true ? 0 - effect.offsetX : effect.offsetX,
          offsetY: node.flipY === true ? 0 - effect.offsetY : effect.offsetY,
        }
      : effect,
  );
  return {
    transform: multiply(
      localTransform(node.frame, node.rotation),
      flipTransform(node, width, height),
    ),
    ...effectField(effects, emit),
  };
}

/**
 * V167-K1: what a stroke with uneven sides draws on a `w × h` box with clamped `radii`: its band,
 * filled with its paint, or null when it has none.
 */
function bandContent(
  stroke: Stroke,
  width: number,
  height: number,
  radii: CornerRadii,
): LeafContent | null {
  const geometry = strokeBand({ width, height }, radii, stroke);
  if (geometry === null) return null;
  return {
    kind: 'path',
    geometry,
    style: { fill: composePaint(stroke.color, width, height), stroke: null },
  };
}

/**
 * V168-K4: the outlines of filled strokes with heads by the values they are made from, the least
 * recently used first; null where none could be made.
 */
const headedOutlines = new Map<string, ScenePathGeometry | null>();
const HEADED_OUTLINES = 64;

/** Empties the table of V168-K4. */
export function forgetHeadedOutlines(): void {
  headedOutlines.clear();
}

/** The outline kept under `key`, made by `make` when it is not there. */
function keptOutline(key: string, make: () => ScenePathGeometry | null): ScenePathGeometry | null {
  let geometry = headedOutlines.get(key);
  if (geometry === undefined) geometry = make();
  else headedOutlines.delete(key);
  headedOutlines.set(key, geometry);
  if (headedOutlines.size > HEADED_OUTLINES) {
    headedOutlines.delete(headedOutlines.keys().next().value!);
  }
  return geometry;
}

/** V168-K1: the filled outline of `stroke` on `node` with its heads, in pieces or `united`. */
function headedGeometry(
  node: PathNodeV8,
  stroke: Stroke,
  united: boolean,
): ScenePathGeometry | null {
  const { width: w, cap, join, miterLimit, dash } = stroke;
  const { width, height } = node.frame;
  const kinds = endKinds(node);
  const { verbs, points, fillRule } = node.path;
  const of = [verbs, points, fillRule, width, height, w, cap, join, miterLimit, dash, kinds];
  return keptOutline(JSON.stringify([united, ...of]), () => {
    const source = pathSource(node);
    const region = united ? headedOutline(source, stroke, kinds) : null;
    const contours = region?.ok === true ? region.contours : headedPieces(source, stroke, kinds);
    return contours === null
      ? null
      : { kind: 'path', ...contoursPath(contours), fillRule: 'nonzero' };
  });
}

/** The most verbs of a line's pieces that an export unites, about 0.2 s; only many dashes pass it. */
const UNITED_LINE_VERBS = 2048;

/**
 * V168-K1: what a line draws, with one of the newer heads as united contours for an export; a
 * line with the older kinds or many dashes keeps its pieces.
 */
function lineLeaf(node: LineNodeV8, united: boolean): PathContent {
  const content = lineContent(node);
  const { geometry, style } = content;
  const older = OLDER_ARROWS.includes(node.startArrow) && OLDER_ARROWS.includes(node.endArrow);
  if (!united || older || style.stroke !== null) return content;
  if (geometry.verbs.length > UNITED_LINE_VERBS) return content;
  const width = node.stroke?.width ?? 0;
  const kept = keptOutline(JSON.stringify(['line', geometry.verbs, geometry.points, width]), () => {
    const region = unitedPieces(geometry, width);
    return region.ok
      ? { kind: 'path', ...contoursPath(region.contours), fillRule: 'nonzero' }
      : null;
  });
  return kept === null ? content : { geometry: kept, style };
}

/**
 * V168-K1: what a stroke that shows heads draws, its shaft and heads as one node: stroked with
 * `line` heads as open subpaths, else filled. Null when the filled outline cannot be made
 * (V168-K3).
 */
function headedContent(node: PathNodeV8, stroke: Stroke, united: boolean): LeafContent | null {
  const { width, height } = node.frame;
  if (!needsFillMode(node, stroke)) {
    const { verbs, points, fillRule } = pathGeometry(node.path, width, height);
    const heads = new Outline();
    for (const head of shownHeads(node, stroke)) {
      const [a, tip, b] = headVertices(head) as [Vec, Vec, Vec];
      heads.move(a).line(tip).line(b);
    }
    return {
      kind: 'path',
      geometry: {
        kind: 'path',
        verbs: [...verbs, ...heads.verbs],
        points: [...points, ...heads.points],
        fillRule,
      },
      style: { fill: null, stroke: pathStroke(stroke, width, height) },
    };
  }
  const geometry = headedGeometry(node, stroke, united);
  if (geometry === null) return null;
  return {
    kind: 'path',
    geometry,
    style: { fill: composePaint(stroke.color, width, height), stroke: null },
  };
}

/** The scene ID of fill `index` of an expanded leaf (V35-P2). */
export function fillLeafId(nodeId: string, index: number): string {
  return `${nodeId}\u0000fill${index}`;
}

/** The scene ID of stroke `index`, from the bottom, of an expanded leaf (V35-P2, V86-R1). */
export function strokeLeafId(nodeId: string, index = 0): string {
  return `${nodeId}\u0000stroke${index === 0 ? '' : index}`;
}

/** V109-R5: the scene IDs of the nodes a layer that shows spread adds. */
export function shadowBodyId(nodeId: string): string {
  return `${nodeId}\u0000body`;
}
export function dropShadowId(nodeId: string, index: number): string {
  return `${nodeId}\u0000shadow${index}`;
}
export function innerShadowId(nodeId: string, index: number): string {
  return `${nodeId}\u0000inner${index}`;
}

/** `geometry` moved by `(dx, dy)`. */
function movedPoints(geometry: ScenePathGeometry, dx: number, dy: number): number[] {
  return geometry.points.map((value, index) => value + (index % 2 === 0 ? dx : dy) + 0);
}

/** The path of `outline` (a rounded rectangle, or its ellipse) in the layer's space. */
function outlinePath(outline: OutlineBox, ellipse: boolean): ScenePathGeometry {
  const local = ellipse
    ? ellipseOutline(outline.width, outline.height)
    : rectangleOutline(outline.width, outline.height, outline.radii);
  return { ...local, points: movedPoints(local, outline.x, outline.y) };
}

/** What `spreadShadows` gives a layer that shows spread (V109-R2 to R5). */
type SpreadShadows = Readonly<{
  /** The container's scene effects: the layer blur alone. */
  effects: { effects?: readonly SceneEffect[] };
  /** Drop shadow nodes, bottom first, children of the layer's container. */
  under: readonly RenderNodeSnapshot[];
  /** Inner shadow nodes in list order, each the parent's child; the rest follow in `nodes`. */
  over: readonly string[];
  /** Every node of `over`, a parent before its children. */
  nodes: readonly RenderNodeSnapshot[];
}>;

/**
 * V109-R2 to R5: the shadow nodes of a layer that shows spread, or null when it does not
 * (V109-R1; a mask source and a projector without effects pass `emit` false). `innerParent` is
 * the container the inner shadows are children of: the layer's own for a rectangle or ellipse,
 * which get a clip or mask of their own, and a frame unit's content container (`framed`), whose
 * clip cuts them at the box.
 */
function spreadShadows(
  id: string,
  shape: 'rectangle' | 'ellipse',
  box: Readonly<{ width: number; height: number; radii: CornerRadii }>,
  fills: readonly Fill[],
  strokes: readonly Stroke[],
  effects: readonly Effect[],
  emit: EffectProjection,
  innerParent: string,
  framed: boolean,
): SpreadShadows | null {
  if (emit === false) return null;
  const inner = emit === 'v1';
  const { width, height } = box;
  if (!showsSpread({ shape: framed ? 'frame' : shape, width, height, fills, effects }, inner)) {
    return null;
  }
  const ellipse = shape === 'ellipse';
  const outline = layerOutline(width, height, ellipse ? ZERO_RADII : box.radii, strokes);
  // V109-R4: a frame's inner shadows are cut by its own clip, at the box.
  const cut = framed ? layerOutline(width, height, box.radii, []) : outline;
  const coverage = fillCoverage(fills);
  const common = { visible: true, opacity: 1 } as const;
  const blur = (radius: number): { effects?: readonly SceneEffect[] } =>
    radius > 0 ? { effects: [{ kind: 'layerBlur', sigma: radius / 2 }] } : {};
  const under: RenderNodeSnapshot[] = [];
  const over: string[] = [];
  const nodes: RenderNodeSnapshot[] = [];
  for (const { effect, index } of visibleShadows(effects, inner)) {
    const spread = spreadOf(effect);
    if (effect.kind === 'dropShadow') {
      const grown = grownOutline(outline, spread);
      if (grown === null) continue;
      under.push({
        id: dropShadowId(id, index),
        parentId: id,
        transform: [1, 0, 0, 1, grown.x + effect.offsetX + 0, grown.y + effect.offsetY + 0],
        ...common,
        ...blur(effect.radius),
        kind: 'primitive',
        geometry: ellipse
          ? { kind: 'ellipse', width: grown.width, height: grown.height }
          : {
              kind: 'rectangle',
              width: grown.width,
              height: grown.height,
              cornerRadii: grown.radii,
            },
        style: { fill: { ...effect.color, a: effect.color.a * coverage }, stroke: null },
      });
      continue;
    }
    const reach = innerReach(effect);
    const far = new Outline().polygon([
      { x: cut.x - reach, y: cut.y - reach },
      { x: cut.x + cut.width + reach, y: cut.y - reach },
      { x: cut.x + cut.width + reach, y: cut.y + cut.height + reach },
      { x: cut.x - reach, y: cut.y + cut.height + reach },
    ]);
    const hole = grownOutline(cut, 0 - spread);
    const holePath = hole === null ? null : outlinePath(hole, ellipse);
    const pathId = innerShadowId(id, index);
    const path = (parentId: string): RenderNodeSnapshot => ({
      id: pathId,
      parentId,
      transform: [1, 0, 0, 1, effect.offsetX, effect.offsetY],
      ...common,
      ...blur(effect.radius),
      kind: 'path',
      geometry: {
        kind: 'path',
        verbs: [...far.verbs, ...(holePath?.verbs ?? [])],
        points: [...far.points, ...(holePath?.points ?? [])],
        fillRule: 'evenodd',
      },
      style: { fill: effect.color, stroke: null },
    });
    if (framed) {
      over.push(pathId);
      nodes.push(path(innerParent));
      continue;
    }
    const containerId = `${pathId}c`;
    over.push(containerId);
    if (ellipse) {
      const maskId = `${pathId}m`;
      nodes.push(
        {
          id: containerId,
          parentId: innerParent,
          transform: IDENTITY_TRANSFORM,
          ...common,
          kind: 'container',
          children: [maskId, pathId],
          clip: { kind: 'mask' },
        },
        {
          id: maskId,
          parentId: containerId,
          transform: [1, 0, 0, 1, cut.x, cut.y],
          ...common,
          kind: 'primitive',
          geometry: { kind: 'ellipse', width: cut.width, height: cut.height },
          style: { fill: MASK_IMAGE_COVERAGE, stroke: null },
        },
        path(containerId),
      );
      continue;
    }
    nodes.push(
      {
        id: containerId,
        parentId: innerParent,
        transform: IDENTITY_TRANSFORM,
        ...common,
        kind: 'container',
        children: [pathId],
        clip: {
          kind: 'rect',
          x: cut.x,
          y: cut.y,
          width: cut.width,
          height: cut.height,
          ...(cut.radii.some((radius) => radius > 0) ? { cornerRadii: cut.radii } : {}),
        },
      },
      path(containerId),
    );
  }
  return {
    effects: effectField(
      effects.filter((effect) => effect.kind === 'layerBlur'),
      emit,
    ),
    under,
    over,
    nodes,
  };
}

/**
 * V109-R5: the body of a layer that shows spread, holding what the layer draws without its
 * shadows. Its layer blur of σ 0 makes it an effect root, as the layer is without spread, so
 * its content blends inside it.
 */
function shadowBody(id: string, children: readonly string[]): RenderNodeSnapshot {
  return {
    id: shadowBodyId(id),
    parentId: id,
    transform: IDENTITY_TRANSFORM,
    visible: true,
    opacity: 1,
    effects: [{ kind: 'layerBlur', sigma: 0 }],
    kind: 'container',
    children,
    clip: null,
  };
}

/** What a leaf projection emits: effects (E41-S6), blend modes (V35-P4), as a mask source. */
export type LeafEmit = Readonly<{
  effects: EffectProjection;
  blend: boolean;
  mask: boolean;
  /** V32-S4: the image table to project image fills with, or null/absent for none. */
  images?: ImageProjection;
  /** V168-K1: strokes with heads as united contours, for an export. */
  united?: boolean;
}>;

/**
 * V32-S2: a mask source's paint is ignored (E23-K5) and never requested from the port, so an
 * image fill of one is replaced by an opaque colour: the source still covers its fill area.
 */
const MASK_IMAGE_COVERAGE: ScenePaint = { r: 0, g: 0, b: 0, a: 1 };

/**
 * The scene snapshots of leaf `node` under the scene parent `parentId`, its own node first, or
 * null when it cannot be projected (an unowned custom type, or a text node without `layout`). A
 * filled leaf projects as one leaf (V35-P1, and always as a mask source, P2b) or as a container
 * holding one leaf per drawing fill and one per stroke (V35-P2, V86-R1), a line with several
 * strokes likewise. A throwing `layout` propagates (M6c-P2).
 */
export function projectLeaf(
  node: NodeV8,
  custom: CustomProjection,
  parentId: string | null,
  layout: TextLayouter | undefined,
  emit: LeafEmit,
): RenderNodeSnapshot[] | null {
  const effects = !emit.mask && emit.effects;
  const blend = !emit.mask && emit.blend;
  const base = {
    id: node.id,
    parentId,
    // Exactly the translation to the frame origin for θ = 0 (P5), else section 5's rotation.
    transform: localTransform(node.frame, node.rotation),
    visible: node.visible,
    opacity: node.opacity,
    ...effectField(node.effects, effects),
  };
  const { width, height } = node.frame;
  // V35-P2: what an expanded leaf's own leaves share, and its container, whose mode `normal` is
  // pass-through.
  const inner = { parentId: node.id, transform: IDENTITY_TRANSFORM, visible: true, opacity: 1 };
  const expanded = (leaves: readonly RenderNodeSnapshot[]): RenderNodeSnapshot[] => [
    {
      ...base,
      ...(node.blendMode === 'normal' ? {} : blendField(node.blendMode, false, blend)),
      kind: 'container',
      children: leaves.map((leaf) => leaf.id),
      clip: null,
    },
    ...leaves,
  ];
  switch (node.type) {
    case 'line': {
      const strokes = nodeStrokes(node);
      if (strokes.length > 1) {
        return expanded(
          strokes.map((stroke, index) => ({
            id: strokeLeafId(node.id, index),
            ...inner,
            kind: 'path',
            ...lineLeaf({ ...node, stroke }, emit.united === true),
          })),
        );
      }
      return [
        {
          ...base,
          ...blendField(node.blendMode, false, blend),
          kind: 'path',
          ...lineLeaf(node, emit.united === true),
        },
      ];
    }
    case 'text':
      return layout === undefined
        ? null
        : [
            {
              ...base,
              ...(node.flipX === true || node.flipY === true ? mirroredText(node, effects) : {}),
              ...blendField(node.blendMode, false, blend),
              ...textContent(node, layout(node)),
            },
          ];
    case 'rectangle':
    case 'ellipse':
    case 'path':
    case 'custom': {
      const drawing = node.fills.flatMap((fill, index) =>
        fillDraws(fill) ? [{ fill, index }] : [],
      );
      if (emit.mask) {
        // V35-P2b: the source's fill area only, as one leaf without a mode.
        const first = drawing[0]?.fill;
        const held = first ?? node.fills[0];
        // A fill that does not draw keeps its raw paint (V35-P2b: no opacity folded in).
        const paint =
          held === undefined
            ? null
            : isImagePaint(held.paint)
              ? width > 0 && height > 0
                ? MASK_IMAGE_COVERAGE
                : null
              : first === undefined
                ? composePaint(held.paint, width, height)
                : composeFillPaint(first, width, height);
        const content = filledContent(node, custom, paint, node.stroke);
        return content === null ? null : [{ ...base, ...content }];
      }
      const strokes = layerStrokes(node);
      // V109-R5: a rectangle or ellipse that shows spread is a container of its shadow nodes
      // and a body holding its fill and stroke leaves.
      const shadows =
        node.type === 'rectangle' || node.type === 'ellipse'
          ? spreadShadows(
              node.id,
              node.type,
              {
                width,
                height,
                radii:
                  node.type === 'rectangle'
                    ? clampedRadii(node.cornerRadii, width, height)
                    : ZERO_RADII,
              },
              node.fills,
              strokes,
              node.effects,
              effects,
              node.id,
              false,
            )
          : null;
      if (
        shadows === null &&
        strokes.length < 2 &&
        // V167-K2: a rectangle with a sided stroke expands.
        strokes[0]?.sides === undefined &&
        // V168-K2: so does a path with a shown head.
        !strokes.some((stroke) => showsHeads(node, stroke)) &&
        (drawing.length === 0 ||
          (drawing.length === 1 &&
            drawing[0]!.fill.blendMode === 'normal' &&
            !needsOwnLeaf(drawing[0]!.fill)))
      ) {
        const first = drawing[0]?.fill;
        const paint =
          first === undefined ? null : composeFillPaint(first, width, height, emit.images ?? null);
        const content = filledContent(node, custom, paint, strokes[0] ?? null);
        return content === null
          ? null
          : [{ ...base, ...blendField(node.blendMode, false, blend), ...content }];
      }
      const leaves: RenderNodeSnapshot[] = [];
      const within = shadows === null ? {} : { parentId: shadowBodyId(node.id) };
      const outlined = boxOutlined(strokes, width, height);
      for (const { fill, index } of drawing) {
        const content = filledContent(
          node,
          custom,
          composeFillPaint(fill, width, height, emit.images ?? null),
          null,
          outlined,
        );
        if (content === null) return null;
        leaves.push({
          id: fillLeafId(node.id, index),
          ...inner,
          ...within,
          opacity: imageLeafOpacity(fill),
          ...blendField(fill.blendMode, false, blend),
          ...content,
        });
      }
      for (const [index, stroke] of strokes.entries()) {
        if (stroke.sides !== undefined && node.type === 'rectangle') {
          const radii = clampedRadii(node.cornerRadii, width, height);
          const band = bandContent(stroke, width, height, radii);
          if (band !== null) {
            leaves.push({ id: strokeLeafId(node.id, index), ...inner, ...within, ...band });
          }
          continue;
        }
        const headed =
          node.type === 'path' && showsHeads(node, stroke)
            ? headedContent(node, stroke, emit.united === true)
            : null;
        const content = headed ?? filledContent(node, custom, null, stroke);
        if (content === null) return null;
        leaves.push({ id: strokeLeafId(node.id, index), ...inner, ...within, ...content });
      }
      if (shadows === null) return expanded(leaves);
      return [
        {
          id: node.id,
          parentId,
          transform: base.transform,
          visible: node.visible,
          opacity: node.opacity,
          ...shadows.effects,
          ...(node.blendMode === 'normal' ? {} : blendField(node.blendMode, false, blend)),
          kind: 'container',
          children: [
            ...shadows.under.map((shadow) => shadow.id),
            shadowBodyId(node.id),
            ...shadows.over,
          ],
          clip: null,
        },
        ...shadows.under,
        shadowBody(
          node.id,
          leaves.map((leaf) => leaf.id),
        ),
        ...leaves,
        ...shadows.nodes,
      ];
    }
    default:
      return null;
  }
}

/**
 * A leaf snapshot of document node `id` under the expanded scene ID `scene`: its own node takes
 * `scene`, its fill and stroke leaves (V35-P2) the same suffixes after `scene`.
 */
function expandedLeaf(snapshot: RenderNodeSnapshot, id: string, scene: string): RenderNodeSnapshot {
  const map = (value: string) => (value.startsWith(id) ? scene + value.slice(id.length) : value);
  // V109-R5: a shadow container's children and a nested node's parent are renamed too.
  const renamed =
    snapshot.kind === 'container'
      ? { ...snapshot, id: map(snapshot.id), children: snapshot.children.map(map) }
      : { ...snapshot, id: map(snapshot.id) };
  return snapshot.id === id ? renamed : { ...renamed, parentId: map(snapshot.parentId ?? id) };
}

/**
 * One leaf node's own scene snapshot under the scene parent `parentId` (`projectLeaf`'s first),
 * or null when it cannot be projected (an unowned custom type, a text node without `layout`, or
 * a container: containers project through `projectPage`). A throwing `layout` propagates
 * (M6c-P2).
 */
export function projectNode(
  node: NodeV8,
  custom: CustomProjection,
  parentId: string | null = null,
  layout?: TextLayouter,
  effects = false,
  blend = false,
  images: ImageProjection = null,
): RenderNodeSnapshot | null {
  return (
    projectLeaf(node, custom, parentId, layout, { effects, blend, mask: false, images })?.[0] ??
    null
  );
}

type ContainerSnapshot = Extract<RenderNodeSnapshot, { kind: 'container' }>;

/**
 * What a frame unit draws: a frame's or symbol's own fields, or an instance's placement with its
 * source's fill and stroke (M7 contract, section 4.1). `id` is the unit's scene ID.
 */
type FrameUnit = Readonly<{
  id: string;
  frame: Frame;
  rotation: number;
  visible: boolean;
  opacity: number;
  /** V35-P3: the background fills, bottom first; an instance's are its source's. */
  fills: readonly Fill[];
  /** V86-R2: the borders, `stroke` the bottom one. */
  stroke: Stroke | null;
  moreStrokes?: readonly Stroke[];
  /** E41-S5: the unit's effects, on its outer container; an instance's per E41-S10. */
  effects: readonly Effect[];
  /** V35-P3: the mode of the outer container; an instance's own (V35-S4). */
  blendMode: ContainerBlendMode;
  /** V84-S1: `false` when the content shows outside the box; an instance's is its source's. */
  clipContent?: false;
  /** V87-S2: the stored radii; an instance's are its source's, mirrored. Absent when square. */
  cornerRadii?: CornerRadii;
  /** V170-K2: the stored smoothing; an instance's is its source's. */
  cornerSmoothing?: number;
}>;

/**
 * The clip of a rounded frame's content. Under a solid, opaque border outside the edge it reaches
 * to the middle of that border, which is drawn over it (V87-R6): cut at the edge itself, content
 * and border would each cover a part of the edge's pixels and let what lies behind show through.
 */
function roundedClip(
  width: number,
  height: number,
  radii: CornerRadii,
  strokes: readonly Stroke[],
): SceneClip {
  // V167-K5: not a sided one, which can be 0 wide on a side and leave the content uncovered there.
  const covering = strokes.filter(
    ({ align, dash, color, sides }) =>
      sides === undefined &&
      align === 'outside' &&
      dash === null &&
      !('stops' in color) &&
      color.a === 1,
  );
  const grow = Math.max(0, ...covering.map((stroke) => stroke.width / 2));
  const [tl, tr, br, bl] = radii;
  return {
    kind: 'rect',
    x: -grow || 0,
    y: -grow || 0,
    width: width + 2 * grow,
    height: height + 2 * grow,
    // Also at a square corner, so that a bevelled border still covers it.
    cornerRadii: [tl + grow, tr + grow, br + grow, bl + grow],
  };
}

/**
 * The scene nodes of a frame (section 5), outer first: the outer container, its content
 * container (rect clip, none when the frame is open: V84-R1) holding the background and `children`,
 * and a border per stroke, a sided one as its band (V167-K1). The paints are composed in the
 * unit's own box (M4-P1): an instance's in the instance's frame, not the source's.
 * With a border inside or outside the edge the background is the border's outline too, below the
 * content container instead of in it, whose clip has other edges (V71-R2). So it is, with every
 * border, in a unit with smoothed corners, whose clip stays the plain round one at the edge
 * (V170-K2, K3).
 * Round corners (V87-R1, R2) are cut from a clipping frame's content, the square background with
 * it, so one edge is antialiased once; an open frame's background is itself round.
 */
function frameSnapshots(
  node: FrameUnit,
  parentId: string | null,
  children: readonly string[],
  effects: EffectProjection,
  blend: boolean,
  images: ImageProjection = null,
): RenderNodeSnapshot[] {
  const { width, height } = node.frame;
  const content = frameContentId(node.id);
  const inner = { transform: IDENTITY_TRANSFORM, visible: true, opacity: 1 };
  const radii = clampedRadii(node.cornerRadii ?? ZERO_RADII, width, height);
  const round = radii.some((radius) => radius > 0);
  const open = node.clipContent === false;
  const box = (cornerRadii: CornerRadii) =>
    ({ kind: 'rectangle', width, height, cornerRadii }) as const;
  const strokes = drawnStrokes(nodeStrokes(node), 'frame');
  const { cornerSmoothing: smoothing = 0 } = node;
  const smoothed = smoothsBox(width, height, radii, smoothing);
  const outlined = smoothed || boxOutlined(strokes, width, height);
  const outline = () => boxOutline(width, height, radii, smoothing);
  // V109-R5: a clipping unit that shows spread holds its shadow nodes and a body with the rest.
  const shadows =
    open || (node as { type?: string }).type === 'symbolSet'
      ? null
      : spreadShadows(
          node.id,
          'rectangle',
          { width, height, radii },
          node.fills,
          strokes,
          node.effects,
          effects,
          content,
          true,
        );
  const holder = shadows === null ? node.id : shadowBodyId(node.id);
  // V35-P3: one background leaf per drawing fill, the first one under today's ID.
  const backgrounds: RenderNodeSnapshot[] = [];
  node.fills.forEach((fill, index) => {
    if (!fillDraws(fill)) return;
    backgrounds.push({
      id: index === 0 ? frameBackgroundId(node.id) : `${frameBackgroundId(node.id)}${index}`,
      parentId: outlined ? holder : content,
      ...inner,
      opacity: imageLeafOpacity(fill),
      ...blendField(fill.blendMode, false, blend),
      ...(outlined
        ? { kind: 'path', geometry: outline() }
        : { kind: 'primitive', geometry: box(open ? radii : ZERO_RADII) }),
      style: { fill: composeFillPaint(fill, width, height, images), stroke: null },
    });
  });
  // M4-P3: a border is a primitive as a rectangle is, else the M4-P4 outline with no fill.
  const borders = strokes.flatMap((stroke, index): RenderNodeSnapshot[] => {
    const common = { id: frameBorderId(node.id, index), parentId: holder, ...inner };
    if (stroke.sides !== undefined) {
      const band = bandContent(stroke, width, height, radii);
      return band === null ? [] : [{ ...common, ...band }];
    }
    return [
      {
        ...common,
        ...(!smoothed && rectanglePrimitive(stroke, width, height)
          ? {
              kind: 'primitive',
              geometry: box(radii),
              style: { fill: null, stroke: primitiveStroke(stroke, width, height) },
            }
          : {
              kind: 'path',
              geometry: outline(),
              style: { fill: null, stroke: boxStroke(stroke, width, height) },
            }),
      },
    ];
  });
  const backgroundIds = backgrounds.map((background) => background.id);
  const own = [...(outlined ? backgroundIds : []), content, ...borders.map((border) => border.id)];
  const snapshots: RenderNodeSnapshot[] = [
    {
      id: node.id,
      parentId,
      transform: localTransform(node.frame, node.rotation),
      visible: node.visible,
      opacity: node.opacity,
      ...(shadows === null ? effectField(node.effects, effects) : shadows.effects),
      ...containerBlend(node.blendMode, blend),
      kind: 'container',
      children: shadows === null ? own : [...shadows.under.map((shadow) => shadow.id), holder],
      clip: null,
    },
    {
      id: content,
      parentId: holder,
      ...inner,
      kind: 'container',
      children: [
        ...(outlined ? [] : backgroundIds),
        ...children,
        ...(shadows === null ? [] : shadows.over),
      ],
      // V84-R1: an open frame's content is not cut.
      clip: open
        ? null
        : round
          ? roundedClip(width, height, radii, smoothed ? [] : strokes)
          : { kind: 'rect', x: 0, y: 0, width, height },
    },
  ];
  snapshots.push(...backgrounds, ...borders);
  if (shadows !== null) {
    snapshots.push(shadowBody(node.id, own), ...shadows.under, ...shadows.nodes);
  }
  return snapshots;
}

/** The projection of one page. */
export type PageProjection = Readonly<{
  /** Scene ID to snapshot, in document pre-order (a frame's own nodes before its children). */
  nodes: ReadonlyMap<string, RenderNodeSnapshot>;
  rootOrder: readonly string[];
  /** Projected document IDs in pre-order. */
  units: readonly string[];
  /**
   * The scene IDs of each unit: the node, a frame's two to four nodes, or an instance's frame
   * nodes followed by its whole expansion in the source's pre-order.
   */
  unitIds: ReadonlyMap<string, readonly string[]>;
  /** Instances left out because their expansion is invalid (M7-X3), in pre-order. */
  invalid: readonly string[];
  /**
   * The scene IDs of the text units the walk left out for want of a layouter (M6c-P3): text
   * nodes, and expanded text of the instances it walked or kept from the memo.
   */
  textless: readonly string[];
}>;

/** A node's last snapshots, reused while the node, its scene parent and its children hold. */
type MemoEntry = Readonly<{
  node: NodeV8;
  parentId: string | null;
  children: readonly string[] | null;
  snapshots: readonly RenderNodeSnapshot[];
  /** Whether the node was projected as a mask source, without effects (E41-S5). */
  masked?: true;
  /** For a boolean, the result the snapshots draw (V129-D1): its sources can change alone. */
  outcome?: BooleanOutcome;
  /**
   * For an instance, on the page or in another's expansion: the expansion and the source node as
   * the instance shows it (V138-B-X2) that the snapshots were built from, and the entries of its
   * expanded nodes keyed by source node ID.
   */
  instance?: Readonly<{
    /** Null after a layout generation or image table change: rebuilt, its other entries kept. */
    expansion: Expansion | null;
    source: NodeV8;
    /** The scene IDs of its content's roots, and how many snapshots its own frame nodes are. */
    roots: readonly string[];
    ownCount: number;
    expanded: ReadonlyMap<string, MemoEntry>;
    /** The expanded text left out for want of a layouter (M6c-P3), as scene IDs. */
    textless: readonly string[];
  }>;
}>;

export type ProjectionMemo = Map<string, MemoEntry>;

/**
 * The instance entry `entry` made to project again, keeping what it can: at every level (V122-X5)
 * the expanded entries `drops` accepts go, and an instance that lost one, that `renews` accepts
 * or whose content changed so forgets its expansion. `entry` itself when nothing did.
 */
function invalidated(
  entry: MemoEntry,
  renews: (instance: NodeV8) => boolean,
  drops: (node: NodeV8, instance: NodeV8) => boolean,
): MemoEntry {
  if (entry.instance === undefined) return entry;
  let changed = renews(entry.node);
  const expanded = new Map<string, MemoEntry>();
  for (const [id, inner] of entry.instance.expanded) {
    if (inner.instance === undefined && drops(inner.node, entry.node)) {
      changed = true;
      continue;
    }
    const next = invalidated(inner, renews, drops);
    if (next !== inner) changed = true;
    expanded.set(id, next);
  }
  return changed ? { ...entry, instance: { ...entry.instance, expansion: null, expanded } } : entry;
}

/**
 * A change-scoped walk (E26 contract, section 4.3): the units on `path` are projected again;
 * any other unit whose memo entry still holds (same node object and scene parent) and that the
 * renderer holds is kept whole, without a walk of its subtree.
 */
export type ProjectionScope = Readonly<{
  /** The changed units and every document ancestor of one. */
  path: ReadonlySet<string>;
  /** Whether the renderer holds unit `id` as its memo entry has it. */
  held: (id: string) => boolean;
  /** Receives, for each unit the walk sets in the memo, its entry before the walk. */
  replaced: Map<string, MemoEntry | undefined>;
  /** Receives the units kept whole. */
  kept: Set<string>;
}>;

/** Whether `entry` was built from `node` under `parentId`, as a mask source exactly when `masked`. */
function holds(
  entry: MemoEntry | undefined,
  node: NodeV8,
  parentId: string | null,
  masked: boolean,
): entry is MemoEntry {
  return (
    entry !== undefined &&
    entry.node === node &&
    entry.parentId === parentId &&
    (entry.masked === true) === masked
  );
}

/** The snapshots of `entry` when its node, scene parent and projected children still hold. */
function reusedFrom(
  entry: MemoEntry | undefined,
  node: NodeV8,
  parentId: string | null,
  children: readonly string[] | null,
  masked: boolean,
): readonly RenderNodeSnapshot[] | null {
  if (!holds(entry, node, parentId, masked)) return null;
  if (entry.children === null || children === null) {
    return entry.children === children ? entry.snapshots : null;
  }
  return sameStrings(entry.children, children) ? entry.snapshots : null;
}

/**
 * What projects as a leaf for `node`: the node itself, or for a boolean its equal path with the
 * result it shows, null when that is not `ok` (V129-D1).
 */
function shownLeaf(
  node: NodeV8,
  results: BooleanResults,
  lookup: SourceLookup,
): Readonly<{ leaf: NodeV8; outcome: BooleanOutcome | undefined }> | null {
  if (node.type !== 'boolean') return { leaf: node, outcome: undefined };
  const outcome = results.result(node, lookup);
  const leaf = equalPath(node, outcome);
  return leaf === null ? null : { leaf, outcome };
}

/** The container snapshot of a group or mask group under the scene ID `id`. */
function groupSnapshot(
  id: string,
  node: NodeV8,
  parentId: string | null,
  children: readonly string[],
  effects: EffectProjection,
  blend: boolean,
): RenderNodeSnapshot {
  return {
    id,
    parentId,
    transform: localTransform(node.frame, node.rotation),
    visible: node.visible,
    opacity: node.opacity,
    ...effectField(node.effects, effects),
    ...containerBlend(node.blendMode, blend),
    kind: 'container',
    children,
    clip: node.type === 'maskGroup' ? { kind: 'mask' } : null,
  };
}

/**
 * V174-D1, D2: a section as a group under its own ID that holds its stand-in, a frame without
 * children with the section's box and paints, and then the section's children.
 */
function sectionSnapshots(
  node: SectionNode,
  parentId: string | null,
  children: readonly string[],
  effects: EffectProjection,
  blend: boolean,
  images: ImageProjection,
): RenderNodeSnapshot[] {
  const box = sectionBoxId(node.id);
  const { width, height } = node.frame;
  const { fills, stroke, moreStrokes = [], blendMode } = node;
  const standIn: FrameUnit = {
    ...{ id: box, frame: { x: 0, y: 0, width, height }, rotation: 0 },
    ...{ visible: true, opacity: 1, effects: [], blendMode, fills, stroke, moreStrokes },
  };
  return [
    groupSnapshot(node.id, node, parentId, [box, ...children], effects, blend),
    ...frameSnapshots(standIn, node.id, [], effects, blend, images),
  ];
}

/** What the projection of every instance of one page shares. */
type ExpansionContext = Readonly<{
  document: DocumentV8;
  custom: CustomProjection;
  layout: TextLayouter | undefined;
  effects: EffectProjection;
  blend: boolean;
  images: ImageProjection;
  results: BooleanResults;
  united: boolean;
}>;

/** The source of `instance` in `document`, or undefined when there is none. */
function sourceOf(
  document: DocumentV8,
  instance: Extract<NodeV8, { type: 'instance' }>,
): Extract<NodeV8, { type: 'symbol' }> | undefined {
  const source = Object.hasOwn(document.nodes, instance.symbol)
    ? document.nodes[instance.symbol]
    : undefined;
  return source?.type === 'symbol' ? source : undefined;
}

/**
 * The entry of instance `node` under the scene ID `scene`, with `expansion` as its content: `old`
 * when that was built from the same. `stored` is its component in the document. `node` is a
 * document node or, inside another expansion, its expanded copy (V122-X6). Expanded text left out
 * is added to `textless`.
 */
function instanceEntry(
  scene: string,
  node: Extract<NodeV8, { type: 'instance' }>,
  stored: Extract<NodeV8, { type: 'symbol' }>,
  expansion: Expansion,
  parentId: string | null,
  masked: boolean,
  old: MemoEntry | undefined,
  context: ExpansionContext,
  textless: string[],
): MemoEntry {
  // V138-B-X2: the component as this instance shows its root.
  const source = expansion.root ?? stored;
  const held = old?.instance;
  if (
    held !== undefined &&
    holds(old, node, parentId, masked) &&
    held.expansion === expansion &&
    held.source === source
  ) {
    for (const id of held.textless) textless.push(id);
    return old;
  }
  const { effects, blend, images } = context;
  const content: RenderNodeSnapshot[] = [];
  const expanded = new Map<string, MemoEntry>();
  const missing: string[] = [];
  const roots = projectExpanded(
    scene,
    source,
    expansion,
    held?.expanded,
    expanded,
    content,
    context,
    missing,
  );
  for (const id of missing) textless.push(id);
  // The instance's own frame nodes: its placement, the source's fill and stroke. A change deeper
  // in the content leaves them as they are.
  const kept =
    held !== undefined &&
    held.expansion !== null &&
    holds(old, node, parentId, masked) &&
    held.source === source &&
    sameStrings(held.roots, roots);
  const own = kept
    ? old.snapshots.slice(0, held.ownCount)
    : keepEqual(
        frameSnapshots(
          {
            id: scene,
            frame: node.frame,
            rotation: node.rotation,
            visible: node.visible,
            // The effective opacity, instance × source (MVP M4 contract, M4-P6, M4-Q15 (a)).
            opacity: node.opacity * source.opacity,
            ...sourceAppearance(node, source),
            // E41-S10: the instance's own effects when it has any, else its source's.
            effects: node.effects.length > 0 ? node.effects : source.effects,
            // V35-S4: the instance's own mode.
            blendMode: node.blendMode,
            ...(isOpen(source) ? { clipContent: false as const } : {}),
          },
          parentId,
          roots,
          !masked && effects,
          blend && !masked,
          images,
        ),
        // V109-R5: a unit that shows spread adds a body and a node per shadow.
        old?.snapshots.slice(0, 3 + MAX_FILLS + MAX_STROKES + MAX_EFFECTS),
      );
  return {
    node,
    parentId,
    children: null,
    snapshots: [...own, ...content],
    ...(masked ? { masked: true as const } : {}),
    instance: { expansion, source, roots, ownCount: own.length, expanded, textless: missing },
  };
}

/**
 * The scene nodes of `expansion`, the content of the instance with scene ID `instance` that shows
 * its component as `source` (M7 contract, section 4.1), appended to `out` in the source's pre-order, a container's own nodes
 * before its children; returns the scene IDs of the projected roots. Every expanded node is
 * projected as the document walk would project it, under its expanded scene ID; an instance among
 * them brings its own content (V122-X6). A node whose source node object, scene parent and
 * projected children are unchanged keeps its previous snapshots (`previous`), and a rebuilt one
 * equal by value to its previous one keeps the previous object; `next` receives the entries.
 * The expansion's node map is shared by the cache's callers and is only read here.
 */
function projectExpanded(
  instance: string,
  source: Extract<NodeV8, { type: 'symbol' }>,
  expansion: Expansion,
  previous: ReadonlyMap<string, MemoEntry> | undefined,
  next: Map<string, MemoEntry>,
  out: RenderNodeSnapshot[],
  context: ExpansionContext,
  textless: string[],
): string[] {
  const { custom, layout, effects, blend, images, results, united } = context;
  const walk = (ids: readonly string[], parentId: string, maskSource?: string): string[] => {
    const projected: string[] = [];
    for (const id of ids) {
      const node = expansion.nodes.get(id);
      if (node === undefined) continue;
      // E41-S5, V35-P2b: a mask source's effects and mode are not projected; it draws only
      // coverage.
      const emit = id !== maskSource && effects;
      const emitBlend = id !== maskSource && blend;
      const scene = expandedId(instance, id);
      const old = previous?.get(id);
      const at = out.length;
      let children: string[] | null = null;
      let snapshots: readonly RenderNodeSnapshot[];
      let outcome: BooleanOutcome | undefined;
      if (node.type === 'group' || node.type === 'maskGroup' || node.type === 'frame') {
        if (node.type === 'maskGroup') {
          const source = node.children[0];
          if (source === undefined || !expansion.nodes.has(source)) continue;
        }
        children = walk(
          paintOrder(node, (child) => expansion.nodes.get(child)),
          node.type === 'frame' ? frameContentId(scene) : scene,
          node.type === 'maskGroup' ? node.children[0] : undefined,
        );
        const sceneChildren = children.map((child) => expandedId(instance, child));
        snapshots =
          reusedFrom(old, node, parentId, children, id === maskSource) ??
          keepEqual(
            node.type === 'frame'
              ? frameSnapshots(
                  { ...node, id: scene },
                  parentId,
                  sceneChildren,
                  emit,
                  emitBlend,
                  images,
                )
              : [groupSnapshot(scene, node, parentId, sceneChildren, emit, emitBlend)],
            old?.snapshots,
          );
      } else if (node.type === 'instance') {
        const source = sourceOf(context.document, node);
        const content = expansion.nested.get(id);
        // Absent only for a source that is missing or in a reference cycle (V122-S2).
        if (source === undefined || content === undefined) continue;
        const masked = id === maskSource;
        const entry = instanceEntry(
          scene,
          node,
          source,
          content,
          parentId,
          masked,
          old,
          context,
          textless,
        );
        next.set(id, entry);
        // Its content can hold up to the page cap of scene nodes, too many for a spread.
        for (const snapshot of entry.snapshots) out.push(snapshot);
        projected.push(id);
        continue;
      } else {
        const shown = shownLeaf(node, results, (key) => expansion.nodes.get(key));
        if (shown === null) continue;
        outcome = shown.outcome;
        const reuse =
          old?.outcome === outcome
            ? reusedFrom(old, node, parentId, null, id === maskSource)
            : null;
        if (reuse !== null) {
          snapshots = reuse;
        } else {
          const leaf = projectLeaf(shown.leaf, custom, parentId, layout, {
            effects,
            blend,
            mask: id === maskSource,
            images,
            united,
          });
          if (leaf === null) {
            if (node.type === 'text') textless.push(scene);
            continue;
          }
          snapshots = keepEqual(
            leaf.map((snapshot) => expandedLeaf(snapshot, id, scene)),
            old?.snapshots,
          );
        }
      }
      next.set(id, {
        node,
        parentId,
        children,
        snapshots,
        ...(id === maskSource ? { masked: true as const } : {}),
        ...(outcome === undefined ? {} : { outcome }),
      });
      out.splice(at, 0, ...snapshots);
      projected.push(id);
    }
    return projected;
  };
  const children = paintOrder(source, (id) => expansion.nodes.get(id));
  return walk(children, frameContentId(instance)).map((id) => expandedId(instance, id));
}

/**
 * The text nodes that a projection through `memo` drew, by scene ID, each as it is shown: for a
 * text inside an instance the expansion's node, with its overrides (V161-K7).
 */
export function projectedTexts(memo: ReadonlyMap<string, MemoEntry>): Map<string, TextNodeV8> {
  const texts = new Map<string, TextNodeV8>();
  const visit = (entries: ReadonlyMap<string, MemoEntry>, sceneOf: (id: string) => string) => {
    for (const [id, { node, instance }] of entries) {
      if (node.type === 'text') texts.set(sceneOf(id), node);
      else if (instance !== undefined) {
        visit(instance.expanded, (inner) => expandedId(sceneOf(id), inner));
      }
    }
  };
  visit(memo, (id) => id);
  return texts;
}

/**
 * Projects page `pageId` of `document`, leaving out the subtrees rooted at `omit` and a mask
 * group whose source is omitted. With `memo`, a node that did not change keeps the same
 * snapshot objects, so a changed snapshot is always a new object. Instances take their content
 * from `expansions` (M7-X4), the editor's cache shared with the checks and hit testing; one
 * whose expansion is invalid is left out and listed in `invalid` (M7-X3). With `scope` (and a
 * memo), only the units it names are walked: the result lists those units and the invalid
 * instances among their children, with the full `rootOrder` (E26 contract, section 4.3). Text
 * nodes, expanded ones included, project through `layout` (M6c-P2); without it they are left
 * out and listed in `textless`. `united` is for an export (V168-K1).
 */
export function projectPage(
  document: DocumentV8,
  pageId: string,
  custom: CustomProjection,
  omit: ReadonlySet<string> = new Set(),
  memo?: ProjectionMemo,
  expansions: ExpansionCache = new ExpansionCache(),
  scope?: ProjectionScope,
  layout?: TextLayouter,
  effects: EffectProjection = false,
  blend = false,
  projectImages = false,
  results: BooleanResults = new BooleanResults({ geometry: custom }),
  united = false,
): PageProjection {
  // V32-S4: the document's table when images project, else none (image fills project as no fill).
  const images: ImageProjection = projectImages ? (document.images ?? {}) : null;
  const built = new Map<string, RenderNodeSnapshot>();
  const order: string[] = [];
  const units: string[] = [];
  const unitIds = new Map<string, readonly string[]>();
  const invalid: string[] = [];
  const textless: string[] = [];

  const context: ExpansionContext = {
    document,
    custom,
    layout,
    effects,
    blend,
    images,
    results,
    united,
  };

  /** The entry of instance `node` with its expansion, or null when it is invalid. */
  const instanceUnit = (
    node: Extract<NodeV8, { type: 'instance' }>,
    parentId: string | null,
    masked: boolean,
  ): MemoEntry | null => {
    const result = expansions.expand(document, node.id);
    const source = sourceOf(document, node);
    if (result === null || !result.ok || source === undefined) return null;
    return instanceEntry(
      node.id,
      node,
      source,
      result.expansion,
      parentId,
      masked,
      memo?.get(node.id),
      context,
      textless,
    );
  };

  /** Projects `ids` under the scene parent `parentId`; returns the projected document IDs. */
  const walk = (ids: readonly string[], parentId: string | null, maskSource?: string): string[] => {
    const out: string[] = [];
    for (const id of ids) {
      if (omit.has(id) || !Object.hasOwn(document.nodes, id)) continue;
      const node = document.nodes[id]!;
      // E41-S5, V35-P2b: a mask source's effects and mode are not projected; it draws only
      // coverage.
      const emit = id !== maskSource && effects;
      const emitBlend = id !== maskSource && blend;
      if (scope !== undefined && !scope.path.has(id)) {
        const held = memo?.get(id);
        if (holds(held, node, parentId, id === maskSource) && scope.held(id)) {
          scope.kept.add(id);
          out.push(id);
          continue;
        }
      }
      const at = order.length;
      let entry: MemoEntry;
      if (
        node.type === 'group' ||
        node.type === 'maskGroup' ||
        node.type === 'frame' ||
        node.type === 'symbol' ||
        node.type === 'symbolSet' ||
        node.type === 'section'
      ) {
        if (node.type === 'maskGroup') {
          const source = node.children[0];
          if (source === undefined || omit.has(source)) continue;
        }
        units.push(id);
        const frameLike =
          node.type === 'frame' || node.type === 'symbol' || node.type === 'symbolSet';
        const children = walk(
          paintOrder(node, (child) => document.nodes[child]),
          frameLike ? frameContentId(id) : id,
          node.type === 'maskGroup' ? node.children[0] : undefined,
        );
        const snapshots =
          reusedFrom(memo?.get(id), node, parentId, children, id === maskSource) ??
          (frameLike || node.type === 'section'
            ? keepEqual(
                node.type === 'section'
                  ? sectionSnapshots(node, parentId, children, emit, emitBlend, images)
                  : frameSnapshots(node, parentId, children, emit, emitBlend, images),
                memo?.get(id)?.snapshots,
              )
            : [groupSnapshot(id, node, parentId, children, emit, emitBlend)]);
        entry = { node, parentId, children, snapshots };
      } else if (node.type === 'instance') {
        const unit = instanceUnit(node, parentId, id === maskSource);
        if (unit === null) {
          invalid.push(id);
          continue;
        }
        units.push(id);
        entry = unit;
      } else {
        const old = memo?.get(id);
        const shown = shownLeaf(node, results, (key) =>
          Object.hasOwn(document.nodes, key) ? document.nodes[key] : undefined,
        );
        if (shown === null) continue;
        const { outcome } = shown;
        const reuse =
          old?.outcome === outcome
            ? reusedFrom(old, node, parentId, null, id === maskSource)
            : null;
        const leaf =
          reuse ??
          projectLeaf(shown.leaf, custom, parentId, layout, {
            effects,
            blend,
            mask: id === maskSource,
            images,
            united,
          });
        if (leaf === null) {
          if (node.type === 'text') textless.push(id);
          continue;
        }
        units.push(id);
        // A rebuilt expanded leaf's fill and stroke leaves equal by value keep their objects.
        const snapshots = reuse ?? (leaf.length === 1 ? leaf : keepEqual(leaf, old?.snapshots));
        entry = {
          node,
          parentId,
          children: null,
          snapshots,
          ...(outcome === undefined ? {} : { outcome }),
        };
      }
      if (id === maskSource && entry.masked !== true) entry = { ...entry, masked: true };
      if (scope !== undefined && !scope.replaced.has(id)) scope.replaced.set(id, memo?.get(id));
      memo?.set(id, entry);
      const sceneIds = entry.snapshots.map((snapshot) => snapshot.id);
      entry.snapshots.forEach((snapshot) => built.set(snapshot.id, snapshot));
      // A container's own nodes go before its children, which the walk above already listed;
      // an instance's unit lists its expansion after its own nodes.
      // An instance unit can hold up to the page cap of scene IDs, too many for a spread into
      // `splice`; only a container's two to four own nodes go before already listed children.
      if (at === order.length) for (const sceneId of sceneIds) order.push(sceneId);
      else order.splice(at, 0, ...sceneIds);
      unitIds.set(id, sceneIds);
      out.push(id);
    }
    return out;
  };

  const page = document.pages.find((entry) => entry.id === pageId);
  const rootOrder = walk(page?.children ?? [], null);
  // A scoped walk drops the entries of the units it removes (SceneProjector); entries of deleted
  // units it never reaches (another page, an invalid instance) stay until the next whole-page
  // walk, bounded by the units the projector has seen.
  if (memo !== undefined && scope === undefined) {
    for (const id of memo.keys()) if (!Object.hasOwn(document.nodes, id)) memo.delete(id);
  }
  const nodes = new Map<string, RenderNodeSnapshot>();
  for (const id of order) nodes.set(id, built.get(id)!);
  return { nodes, rootOrder, units, unitIds, invalid, textless };
}

/**
 * Keeps the previous object of each synthetic frame node whose value did not change, so that a
 * frame change sends only the frame nodes it changes (leaves compare by identity). An expanded
 * node rebuilt equal by value keeps its previous object the same way (M7 contract, section 4.2).
 */
function keepEqual(
  snapshots: readonly RenderNodeSnapshot[],
  previous: readonly RenderNodeSnapshot[] | undefined,
): RenderNodeSnapshot[] {
  if (previous === undefined) return [...snapshots];
  return snapshots.map((snapshot) => {
    const old = previous.find((entry) => entry.id === snapshot.id);
    return old !== undefined && JSON.stringify(old) === JSON.stringify(snapshot) ? old : snapshot;
  });
}

function sameClip(a: ContainerSnapshot['clip'], b: ContainerSnapshot['clip']): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === 'mask' || b.kind === 'mask') return a.kind === b.kind;
  const { cornerRadii: left = ZERO_RADII } = a;
  const { cornerRadii: right = ZERO_RADII } = b;
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height &&
    left.every((radius, corner) => radius === right[corner])
  );
}

function sameEffects(
  a: readonly SceneEffect[] | undefined,
  b: readonly SceneEffect[] | undefined,
): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Whether the renderer holds `held` as `next`: leaves by identity, containers by value. */
function sameSnapshot(held: RenderNodeSnapshot, next: RenderNodeSnapshot): boolean {
  if (held === next) return true;
  if (held.kind !== 'container' || next.kind !== 'container') return false;
  return (
    held.id === next.id &&
    held.parentId === next.parentId &&
    held.visible === next.visible &&
    held.opacity === next.opacity &&
    held.transform.every((value, index) => value === next.transform[index]) &&
    sameStrings(held.children, next.children) &&
    sameClip(held.clip, next.clip) &&
    sameEffects(held.effects, next.effects) &&
    held.blendMode === next.blendMode
  );
}

/** A container's children limited to the scene nodes `held` accepts; other nodes unchanged. */
function limited(snapshot: RenderNodeSnapshot, held: (id: string) => boolean): RenderNodeSnapshot {
  if (snapshot.kind !== 'container' || snapshot.children.every(held)) return snapshot;
  return { ...snapshot, children: snapshot.children.filter(held) };
}

type Changes = Pick<RenderChangeSet, 'inserted' | 'updated' | 'removed' | 'orders'>;
type Rejection = Extract<SceneApplyResult, { status: 'invalid-scene' }>;

export class SceneProjector {
  /** V21-U1: while the bench's text probe times a relayout, the split it fills; null otherwise. */
  split: RelayoutSplit | null = null;
  private readonly renderer: RendererSceneSynchronization;
  private readonly custom: CustomProjection;
  private readonly report: (event: DiagnosticEvent) => void;
  /** The projector's own revision; every scene it sends carries a larger one. */
  private sceneRevision = 0;
  /** The renderer's revision from the last result, the base of the next change set. */
  private base: number | null = null;
  private identity: SceneIdentity | null = null;
  /** What the renderer holds, as far as the projector knows. */
  private sent = new Map<string, RenderNodeSnapshot>();
  private sentOrder: readonly string[] = [];
  /** Roots of subtrees left out after a rejection, until a change touches the subtree. */
  private readonly excluded = new Set<string>();
  /** Snapshots of the last projection, reused for nodes that did not change. */
  private readonly memo: ProjectionMemo = new Map();
  /** The expansion cache the projection reads instances from (M7-X4). */
  private readonly expansions: ExpansionCache;
  /** Instances of the last projection left out for an invalid expansion, already reported. */
  private invalid: ReadonlySet<string> = new Set();
  /** The invalid instances the last projection met (`invalid` also keeps omitted ones). */
  private met: ReadonlySet<string> = new Set();
  /**
   * Whether the renderer holds the last projection through `memo` under the current
   * exclusions, so that the next change can project only what it touched (E26 contract,
   * section 4.3). Isolation, retries, exclusions and failures clear it.
   */
  private scoped = false;
  /** Test seam: every change projects the whole page (the oracle of the scoped path). */
  private wholePage = false;
  private disposed = false;
  private resyncing = false;
  /** The page the projection shows (M1 contract, section 3). */
  private page = '';
  /** The editor's text layouter (M6c-Q2 (a)); absent without a port. */
  private readonly layout: TextLayouter | undefined;
  /** Whether `editor.text-unavailable` was raised for the current page (M6c-P3). */
  private textReported = false;
  /** E41-S6: whether snapshots carry node effects; fixed for the projector's life. */
  private readonly effects: EffectProjection;
  /** V35-P4: whether snapshots carry blend modes; fixed for the projector's life. */
  private readonly blend: boolean;
  /** V32-S4: whether snapshots carry image paints; fixed for the projector's life. */
  private readonly images: boolean;
  /** The editor's boolean results (V129-R4). */
  private readonly results: BooleanResults;
  /** Whether the off-option notice was raised for the current page (V32-S4). */
  private imagesReported = false;

  /**
   * `expansions` is the editor's one expansion cache, shared with its checks and hit testing
   * (M7 contract, M7-X4); by default the projector has its own. `layout` is the editor's text
   * layout cache; without it text projects nothing (M6c contract, M6c-P2 and P3). With
   * `effects`, snapshots carry node effects (E41 contract, E41-S5 and S6); off by default, so
   * that a renderer on `effects: 'none'` never meets them. With `blend`, snapshots carry blend
   * modes (V-35 contract, V35-P4), for a renderer on `blend: 'v0'`. With `images`, image fills
   * project as scene image paints (V-32 contract, V32-S4), for a renderer on `paints: 'image'`;
   * without it they project as no fill and the first projection of the page raises
   * `editor.renderer-unsupported` naming them. `results` is the editor's cache of boolean results
   * (V-129 contract, V129-R4); by default the projector has its own.
   */
  constructor(
    renderer: RendererSceneSynchronization,
    custom: CustomProjection,
    report: (event: DiagnosticEvent) => void,
    expansions: ExpansionCache = new ExpansionCache(),
    layout?: TextLayouter,
    effects: EffectProjection = false,
    blend = false,
    images = false,
    results: BooleanResults = new BooleanResults({ geometry: custom }),
  ) {
    this.renderer = renderer;
    this.custom = custom;
    this.report = report;
    this.expansions = expansions;
    this.layout = layout;
    this.effects = effects;
    this.blend = blend;
    this.images = images;
    this.results = results;
  }

  get active(): boolean {
    return !this.disposed;
  }

  /**
   * Sends the whole projection of `page` under the identity `{ documentId, pageId: page }`: on
   * attach, after a load and after a change of active page, each of which may raise
   * `editor.text-unavailable` again (M6c-P3). The excluded subtrees that `touched` reaches (the
   * change that caused it) are projected again.
   */
  replace(document: DocumentV8, page: string, touched: readonly string[] = []): void {
    this.textReported = false;
    this.imagesReported = false;
    this.sendSnapshot(document, page, touched);
    this.syncClearColor(document, page);
  }

  /** The colour last sent through `setClearColor`, as `r,g,b,a`; null before the first. */
  private clearSent: string | null = null;

  /**
   * V-41 contract, V41-R2: sends `page`'s background (the V41-S1 default when absent) to a
   * renderer with `setClearColor`, when it differs from the colour last sent.
   */
  private syncClearColor(document: DocumentV8, page: string): void {
    if (this.disposed || typeof this.renderer.setClearColor !== 'function') return;
    const color =
      document.pages.find((entry) => entry.id === page)?.background ?? DEFAULT_PAGE_BACKGROUND;
    const key = `${color.r},${color.g},${color.b},${color.a}`;
    if (key === this.clearSent) return;
    this.renderer.setClearColor({ r: color.r, g: color.g, b: color.b, a: color.a });
    this.clearSent = key;
  }

  /** The image table of the last projection's document. */
  private table: DocumentV8['images'];

  /**
   * V68-C1: an instance override may name an image the table does not hold (V56-R2). When entries
   * come or go, the instances whose overrides name one, or whose content holds such an instance
   * (V122-X5), are projected again past the identity-keyed memo, which does not see the table;
   * they keep their other expanded entries, as in `relayout`.
   */
  private syncImageTable(document: DocumentV8): void {
    const before = this.table ?? {};
    const after = document.images ?? {};
    if (!this.images || this.table === document.images) return;
    this.table = document.images;
    const at = (table: typeof after, key: string) =>
      Object.hasOwn(table, key) ? table[key] : undefined;
    const keys = [...Object.keys(before), ...Object.keys(after)];
    const changed = new Set(keys.filter((key) => at(before, key) !== at(after, key)));
    if (changed.size === 0) return;
    const names = (node: NodeV8) => imageKeys(node).some((key) => changed.has(key));
    for (const [id, entry] of this.memo) {
      const next = invalidated(entry, names, (node, instance) => names(instance) && names(node));
      if (next === entry) continue;
      this.memo.set(id, next);
      this.scoped = false;
    }
  }

  /** The full snapshot of `replace`, also after `resync-required` and a bookkeeping retry. */
  private sendSnapshot(
    document: DocumentV8,
    page: string,
    touched: readonly string[] = [],
    retried = false,
  ): void {
    if (this.disposed) return;
    this.syncImageTable(document);
    this.page = page;
    this.release(document, touched);
    this.scoped = false;
    // A renderer may already hold a scene from an earlier attach; start above its revision.
    this.raiseRevision(this.renderer.getSynchronizationState().current?.revision);
    const projection = this.project(document);
    const identity = { documentId: document.id, pageId: page };
    const result = this.renderer.replaceSnapshot({
      identity,
      revision: this.nextRevision(),
      nodes: [...projection.nodes.values()],
      rootOrder: projection.rootOrder,
    });
    if (this.accepted(result)) {
      this.identity = identity;
      this.sent = new Map(projection.nodes);
      this.sentOrder = projection.rootOrder;
      this.scoped = true;
      return;
    }
    this.identity = null;
    this.base = null;
    this.scoped = false;
    if (result.status !== 'invalid-scene') return;
    if (isBookkeeping(result)) {
      // Revision bookkeeping, not a node rejection: move above the renderer and send once more.
      this.raiseRevision(result.current?.revision);
      if (!retried) this.sendSnapshot(document, page, [], true);
      return;
    }
    // A projection of one unit was rejected on its own (P5-U4); otherwise isolate.
    const only = projection.units.length === 1 ? projection.units[0]! : null;
    this.isolate(document, projection, only === null ? null : { id: only, result });
  }

  /**
   * The text layout entry point (E26 contract, section 4.3; V-21 contract, section 4.2): after
   * a layout generation change, re-projects the text units whose layout may have changed
   * (`stale`; null for every one) and the instances whose expansion holds such text, past the
   * identity-keyed memo (whose entries, and the instances' kept results, do not see the
   * generation), in one whole-page set. Unaffected units keep their entries and scene nodes. An
   * instance keeps its other expanded entries, so the set updates the text leaves and what a new
   * measure moved. The editor's port listener calls it (M6c-P4); other pages' entries go too, so
   * they project from the new generation on their page switch. An instance that lays out around a text it measured
   * (V124-L6) also draws that text, so it is among those `stale` finds whenever its measure can
   * have changed, and the cache expands it again. Returns false when no entry was affected, and
   * then sends nothing.
   */
  relayout(document: DocumentV8, stale: ((node: TextNodeV8) => boolean) | null = null): boolean {
    if (this.disposed) return false;
    const holdsText = new Map<string, boolean>();
    const hasText = (id: string): boolean => {
      const known = holdsText.get(id);
      if (known !== undefined) return known;
      holdsText.set(id, false);
      const node = Object.hasOwn(document.nodes, id) ? document.nodes[id]! : undefined;
      const found =
        node !== undefined &&
        (node.type === 'text' ||
          shownHasText(node) ||
          ('children' in node && node.children.some(hasText)));
      holdsText.set(id, found);
      return found;
    };
    // An override can show another component at any level below the instance (V122-K2).
    const shownHasText = (node: NodeV8): boolean =>
      node.type === 'instance' && storedReferences(node).some(({ target }) => hasText(target));
    const affects = (node: NodeV8): boolean =>
      node.type === 'text' && (stale === null || stale(node));
    let changed = false;
    for (const [id, entry] of this.memo) {
      if (entry.node.type === 'text') {
        if (this.split !== null) this.split.textUnits += 1;
        if (!affects(entry.node)) continue;
        this.memo.delete(id);
        changed = true;
      } else if (entry.instance !== undefined && hasText(id)) {
        // Without a filter also the instances whose text was left out, which has no entry.
        const renews = (node: NodeV8) => stale === null && shownHasText(node);
        const next = invalidated(entry, renews, affects);
        if (next === entry) continue;
        this.memo.set(id, next);
        changed = true;
      }
    }
    if (!changed && stale !== null) return false;
    this.scoped = false;
    this.change(document, this.page, []);
    return true;
  }

  /** Sends one change set for a document change on `page` that touched `touched`. */
  change(document: DocumentV8, page: string, touched: readonly string[]): void {
    this.changeScene(document, page, touched);
    this.syncClearColor(document, page);
  }

  private changeScene(document: DocumentV8, page: string, touched: readonly string[]): void {
    if (this.disposed) return;
    this.syncImageTable(document);
    const excluded = this.excluded.size;
    const retry = this.release(document, touched);
    if (this.excluded.size !== excluded) this.scoped = false;
    const split = this.split;
    if (this.identity === null || this.base === null || this.page !== page) {
      if (this.page !== page) {
        this.textReported = false;
        this.imagesReported = false;
      }
      if (split !== null) split.path = 'snapshot';
      this.sendSnapshot(document, page);
      return;
    }
    // Released subtrees are retried after the main set.
    let result: ReturnType<SceneProjector['sync']>;
    if (this.scoped && !this.wholePage) {
      if (split !== null) split.path = 'scoped';
      result = this.scopedSync(document, touched);
    } else if (split === null) {
      result = this.sync(this.project(document, retry));
    } else {
      split.path = 'whole-page';
      const started = probeNow();
      const projection = this.project(document, retry);
      split.projectMs += probeNow() - started;
      result = this.sync(projection);
    }
    if (result === null || this.accepted(result)) {
      this.retry(document, retry);
      return;
    }
    if (result.status !== 'invalid-scene') {
      this.resync(document);
      return;
    }
    const { inserted, updated, removed } = result.changes;
    const units = new Set([...inserted, ...updated].map((node) => documentIdOf(node.id)));
    if (units.size === 0) {
      // A rejected removal leaves nodes the document no longer has; a snapshot drops them.
      this.exclude(document, result, [...new Set(removed.map(documentIdOf))]);
      this.resync(document);
    } else if (units.size === 1 && removed.length === 0) {
      // One unit rejected on its own (P5-U4): leave it out and drop its stale copy.
      this.exclude(document, result, [...units]);
      const cleanup = this.sync(this.project(document, retry));
      if (cleanup !== null && !this.accepted(cleanup)) this.resync(document);
      else this.retry(document, retry);
    } else {
      this.isolate(document, this.project(document), null);
    }
  }

  /**
   * Isolation (section 5): a removal set of the held nodes (or the empty snapshot as fallback),
   * then the units in batched sets. `only` is a rejection already known to be the projection's
   * only unit's own.
   */
  private isolate(
    document: DocumentV8,
    projection: PageProjection,
    only: Readonly<{ id: string; result: Rejection }> | null,
  ): void {
    this.scoped = false;
    const identity = { documentId: document.id, pageId: this.page };
    if (!this.removeHeld(identity)) {
      if (this.disposed) return;
      let empty = this.sendEmpty(identity);
      if (empty.status === 'invalid-scene' && isBookkeeping(empty)) {
        this.raiseRevision(empty.current?.revision);
        empty = this.sendEmpty(identity);
      }
      if (!this.accepted(empty)) {
        if (empty.status !== 'disposed') this.resync(document);
        return;
      }
    }
    this.identity = identity;
    this.sent = new Map();
    this.sentOrder = [];
    if (only !== null) this.exclude(document, only.result, [only.id]);
    else this.addUnits(document, projection, null);
  }

  /**
   * Isolation's first step (E26 contract, section 4.4.1, U5b): while the renderer holds an
   * accepted scene of this page, one set removes every held node, so the renderer keeps its
   * scene epoch and prepared records for the units sent again. A bookkeeping rejection raises the
   * revision and retries once. False when no such scene is held or the set is not accepted, and
   * isolation then sends the empty snapshot, as before.
   */
  private removeHeld(identity: SceneIdentity): boolean {
    if (
      this.identity === null ||
      this.base === null ||
      this.identity.documentId !== identity.documentId ||
      this.identity.pageId !== identity.pageId
    ) {
      return false;
    }
    const removal = () =>
      this.apply({
        inserted: [],
        updated: [],
        removed: [...this.sent.keys()].sort(compareOrdinal),
        orders: [{ parentId: null, children: [] }],
      });
    let result = removal();
    if (result?.status === 'invalid-scene' && isBookkeeping(result)) {
      this.raiseRevision(result.current?.revision);
      result = removal();
    }
    return result !== null && this.accepted(result);
  }

  /** Retries the released subtrees from their roots, in batched sets. */
  private retry(document: DocumentV8, roots: ReadonlySet<string>): void {
    if (roots.size > 0) this.addUnits(document, this.project(document), roots);
  }

  /**
   * Sends the units of `projection` under `roots` (or every unit) in pre-order, by batched
   * isolation (E26 contract, section 4.2): contiguous segments, split in halves on a rejection,
   * reach the result of one set per unit. A rejected one-unit segment is that unit's rejection:
   * the unit is left out with its subtree, and a rejected mask source takes its mask group out.
   * Rejections are reported once per reason; any other failure ends in a full snapshot.
   */
  private addUnits(
    document: DocumentV8,
    projection: PageProjection,
    roots: ReadonlySet<string> | null,
  ): void {
    this.scoped = false;
    const rejected = new Map<SceneRejectionReason, string[]>();
    const inScope = new Set<string>();
    for (const id of projection.units) {
      if (roots !== null && !roots.has(id) && !inScope.has(document.nodes[id]!.parent)) continue;
      inScope.add(id);
    }
    const units = [...inScope];
    const queue: string[][] = oneUnitIsolation.has(this) ? units.map((id) => [id]) : [units];
    const dead = new Set<string>();
    let failed = false;
    while (queue.length > 0) {
      const segment = this.liveUnits(document, projection, queue.shift()!, dead);
      if (segment.length === 0) continue;
      const result = this.addSegment(projection, segment);
      if (result === null) {
        if (this.disposed) return;
        continue;
      }
      if (this.accepted(result)) continue;
      if (result.status !== 'invalid-scene') {
        failed = true;
        break;
      }
      if (segment.length > 1) {
        const half = Math.ceil(segment.length / 2);
        queue.unshift(segment.slice(0, half), segment.slice(half));
        continue;
      }
      const id = segment[0]!;
      rejected.set(result.reason, [...(rejected.get(result.reason) ?? []), id]);
      dead.add(id);
      const root = this.excludedRoot(document, id);
      this.excluded.add(root);
      if (root !== id) {
        // A mask group whose source is rejected is removed with its subtree.
        dead.add(root);
        const removal = this.removeUnit(root);
        if (removal !== null && !this.accepted(removal)) {
          failed = true;
          break;
        }
      }
    }
    for (const [reason, ids] of rejected) this.reportRejection(reason, ids);
    if (failed) this.resync(document);
  }

  /**
   * The units of `segment` that can be sent now, in pre-order: a unit whose parent unit is dead,
   * or whose scene parent is neither held nor sent with it, is dead itself.
   */
  private liveUnits(
    document: DocumentV8,
    projection: PageProjection,
    segment: readonly string[],
    dead: Set<string>,
  ): string[] {
    const live: string[] = [];
    const own = new Set<string>();
    for (const id of segment) {
      if (dead.has(document.nodes[id]!.parent)) {
        dead.add(id);
        continue;
      }
      const ids = projection.unitIds.get(id)!;
      const parentId = projection.nodes.get(ids[0]!)!.parentId;
      // A guard, as one-per-unit isolation has it: a live parent unit is held or sent here.
      if (parentId !== null && !own.has(parentId)) {
        const parent = projection.nodes.get(parentId);
        if (parent?.kind !== 'container' || !this.sent.has(parentId)) {
          dead.add(id);
          continue;
        }
      }
      live.push(id);
      for (const scene of ids) own.add(scene);
    }
    return live;
  }

  /**
   * Inserts the units of a segment in one set: their nodes (a frame with its synthetic nodes),
   * with containers' children limited to nodes held or inserted here, and one order entry per
   * scene parent the set does not hold, in projection order. Null after `disposed`.
   */
  private addSegment(
    projection: PageProjection,
    segment: readonly string[],
  ): SceneApplyResult | null {
    const own = new Set(segment.flatMap((id) => projection.unitIds.get(id)!));
    const held = (scene: string) => this.sent.has(scene) || own.has(scene);
    const snapshots: RenderNodeSnapshot[] = [];
    const parents = new Set<string | null>();
    for (const id of segment) {
      const ids = projection.unitIds.get(id)!;
      for (const scene of ids) snapshots.push(limited(projection.nodes.get(scene)!, held));
      const parentId = projection.nodes.get(ids[0]!)!.parentId;
      if (parentId === null || !own.has(parentId)) parents.add(parentId);
    }
    const orders = [...parents].map((parentId) => {
      const siblings =
        parentId === null
          ? projection.rootOrder
          : (projection.nodes.get(parentId) as Extract<RenderNodeSnapshot, { kind: 'container' }>)
              .children;
      return { parentId, children: siblings.filter(held) };
    });
    const result = this.apply({
      inserted: snapshots.filter((snapshot) => !this.sent.has(snapshot.id)),
      updated: snapshots.filter((snapshot) => this.sent.has(snapshot.id)),
      removed: [],
      orders,
    });
    if (result !== null && this.accepted(result)) {
      snapshots.forEach((snapshot) => this.sent.set(snapshot.id, snapshot));
      for (const { parentId, children } of orders) this.setHeldChildren(parentId, children);
    }
    return result;
  }

  /** Removes a held unit with every held scene node below it, in one set. */
  private removeUnit(id: string): SceneApplyResult | null {
    const top = this.sent.get(id);
    if (top === undefined) return null;
    const removed: string[] = [];
    const pending = [id];
    while (pending.length > 0) {
      const scene = pending.pop()!;
      const node = this.sent.get(scene);
      if (node === undefined) continue;
      removed.push(scene);
      if (node.kind === 'container') pending.push(...node.children);
    }
    const parentId = top.parentId;
    const parent = parentId === null ? null : this.sent.get(parentId);
    const siblings =
      parentId === null ? this.sentOrder : parent?.kind === 'container' ? parent.children : [];
    const children = siblings.filter((scene) => scene !== id);
    const result = this.apply({
      inserted: [],
      updated: [],
      removed,
      orders: [{ parentId, children }],
    });
    if (result !== null && this.accepted(result)) {
      removed.forEach((scene) => this.sent.delete(scene));
      this.setHeldChildren(parentId, children);
    }
    return result;
  }

  /** Records the held children of a scene parent after an accepted order entry. */
  private setHeldChildren(parentId: string | null, children: readonly string[]): void {
    if (parentId === null) {
      this.sentOrder = children;
      return;
    }
    const parent = this.sent.get(parentId);
    if (parent?.kind === 'container') this.sent.set(parentId, { ...parent, children });
  }

  /** The root to leave out for a rejected node: its mask group when it is a mask source. */
  private excludedRoot(document: DocumentV8, id: string): string {
    const node = Object.hasOwn(document.nodes, id) ? document.nodes[id]! : undefined;
    const parent =
      node !== undefined && Object.hasOwn(document.nodes, node.parent)
        ? document.nodes[node.parent]
        : undefined;
    return parent?.type === 'maskGroup' && parent.children[0] === id ? parent.id : id;
  }

  /** The document parent chain of `id`, itself first (bounded by the tree depth). */
  private chain(document: DocumentV8, id: string): string[] {
    const ids: string[] = [];
    let cursor: string | undefined = id;
    for (let guard = 0; cursor !== undefined && guard < PARENT_WALK_LIMIT; guard += 1) {
      ids.push(cursor);
      cursor = Object.hasOwn(document.nodes, cursor) ? document.nodes[cursor]!.parent : undefined;
    }
    return ids;
  }

  /**
   * Releases the excluded subtrees that `touched` reaches (a touched node in one, or its root)
   * with every excluded root inside them, and returns the outermost roots the document still
   * has; those are retried whole.
   */
  private release(document: DocumentV8, touched: readonly string[]): Set<string> {
    const roots = new Set<string>();
    if (this.excluded.size === 0) return roots;
    for (const id of [...touched, ...this.instancesOfSources(document, touched)]) {
      const top = this.chain(document, id)
        .reverse()
        .find((entry) => this.excluded.has(entry));
      if (top !== undefined) roots.add(top);
    }
    for (const id of [...this.excluded]) {
      if (this.chain(document, id).some((entry) => roots.has(entry))) this.excluded.delete(id);
    }
    for (const root of [...roots]) if (!Object.hasOwn(document.nodes, root)) roots.delete(root);
    return roots;
  }

  /**
   * The instances of every `symbol` that `touched` reaches (a touched symbol, or a touched node
   * with a symbol ancestor), in one or several steps (V122-X5), so that a source change releases
   * its excluded instances (M7 contract, section 4.2) and re-expands them in a scoped change (E26
   * contract, section 4.3). The reverse index from symbol to instances is one O(n) scan of the
   * node map, made only when a touched node is in a source.
   */
  private instancesOfSources(document: DocumentV8, touched: readonly string[]): Iterable<string> {
    const symbols = new Set<string>();
    for (const id of touched) {
      for (const entry of this.chain(document, id)) {
        const node = Object.hasOwn(document.nodes, entry) ? document.nodes[entry] : undefined;
        if (node?.type === 'symbol') symbols.add(entry);
        // V122-P4: the set holds the properties of its variants.
        if (node?.type === 'symbolSet') for (const child of node.children) symbols.add(child);
      }
    }
    return instancesReaching(document, symbols);
  }

  /**
   * Forgets the renderer's state and sends a full snapshot, once per call chain: a renderer
   * that keeps failing is retried at the next document change, never in a loop.
   */
  private resync(document: DocumentV8): void {
    this.identity = null;
    this.base = null;
    this.scoped = false;
    if (this.resyncing) return;
    this.resyncing = true;
    try {
      this.sendSnapshot(document, this.page);
    } finally {
      this.resyncing = false;
    }
  }

  /**
   * Sends the difference between what the renderer holds and `projection`: inserts, updates,
   * removals and a root order entry when the paint order changes; a container's new children
   * travel in its own update, so no container order entry is needed. Returns null when there is
   * nothing to send or after `disposed`; state is updated only on success.
   */
  private sync(projection: PageProjection): (SceneApplyResult & { changes: Changes }) | null {
    const split = this.split;
    const diffStarted = split === null ? 0 : probeNow();
    const changes = this.differences(projection, this.goneFrom(projection));
    if (split !== null) split.diffMs += probeNow() - diffStarted;
    if (changes === null) return null;
    if (split !== null) {
      split.inserted += changes.inserted.length;
      split.updated += changes.updated.length;
      split.removed += changes.removed.length;
    }
    // Not scoped until the set is accepted, also when the renderer throws.
    this.scoped = false;
    const applyStarted = split === null ? 0 : probeNow();
    const result = this.apply(changes);
    if (split !== null) split.applyMs += probeNow() - applyStarted;
    if (result === null) return null;
    if (this.accepted(result)) {
      this.sent = new Map(projection.nodes);
      this.sentOrder = projection.rootOrder;
      this.scoped = true;
    }
    return { ...result, changes };
  }

  /**
   * The change set from what the renderer holds to `projection`, in the projection's pre-order,
   * removing the held nodes `removed` names, in ordinal order; null when there is nothing to send.
   */
  private differences(projection: PageProjection, removed: string[]): Changes | null {
    const inserted: RenderNodeSnapshot[] = [];
    const updated: RenderNodeSnapshot[] = [];
    for (const [id, snapshot] of projection.nodes) {
      const held = this.sent.get(id);
      if (held === undefined) inserted.push(snapshot);
      else if (!sameSnapshot(held, snapshot)) updated.push(snapshot);
    }
    removed.sort(compareOrdinal); // In place: callers pass a fresh array.
    const reordered = !sameStrings(projection.rootOrder, this.sentOrder);
    if (inserted.length === 0 && updated.length === 0 && removed.length === 0 && !reordered) {
      return null;
    }
    return {
      inserted,
      updated,
      removed,
      orders: reordered ? [{ parentId: null, children: projection.rootOrder }] : [],
    };
  }

  /**
   * The change-scoped `sync` (E26 contract, section 4.3), valid while `scoped` holds: it walks
   * the touched units, the instances whose expansion they change and every ancestor's child list,
   * keeps every other unit whole, and sends the same change set as the whole-page path, whose
   * walk stays the test oracle (`checkScopedProjectionForTesting`).
   */
  private scopedSync(
    document: DocumentV8,
    touched: readonly string[],
  ): (SceneApplyResult & { changes: Changes }) | null {
    // Not scoped until the set is accepted, also when a custom projection or the renderer throws
    // (the memo may then hold entries of a walk whose set was never sent).
    this.scoped = false;
    const path = new Set<string>();
    const addChain = (id: string) => {
      for (const entry of this.chain(document, id)) {
        if (path.has(entry)) return;
        path.add(entry);
      }
    };
    // Each touched unit's held parent, which may lose it, or the nearest held ancestor the
    // document still has. The editor lists former parents in `touched` too (M7-U3 note 4); this
    // also covers a caller that does not, while the parent is held.
    const formerParents: string[] = [];
    for (const id of touched) {
      let before = this.heldParent(id);
      while (before !== null && !Object.hasOwn(document.nodes, before)) {
        before = this.heldParent(before);
      }
      if (before !== null) formerParents.push(before);
    }
    const changed = [...touched, ...formerParents];
    for (const id of [...changed, ...this.instancesOfSources(document, changed)]) {
      if (Object.hasOwn(document.nodes, id)) addChain(id);
    }

    const oracleMemo = checkScoped ? new Map(this.memo) : null;
    const scope: ProjectionScope = {
      path,
      held: (id) => this.sent.has(id),
      replaced: new Map(),
      kept: new Set(),
    };
    const projection = projectPage(
      document,
      this.page,
      this.custom,
      this.excluded,
      this.memo,
      this.expansions,
      scope,
      this.layout,
      this.effects,
      this.blend,
      this.images,
      this.results,
    );
    this.noteTextless(projection.textless);
    this.noteImages(document, projection.units);

    // Removals: scene IDs a walked unit no longer has, and the held subtrees of units that left
    // a walked child list without being projected elsewhere. Memo entries of deleted units go
    // too, held or not.
    const present = (unit: string) => projection.unitIds.has(unit) || scope.kept.has(unit);
    const removed = new Set<string>();
    const drop = (unit: string) => {
      if (present(unit)) return;
      const entry = scope.replaced.get(unit) ?? this.memo.get(unit);
      if (entry === undefined) return;
      for (const snapshot of entry.snapshots) {
        if (this.sent.has(snapshot.id)) removed.add(snapshot.id);
      }
      for (const child of entry.children ?? []) drop(child);
      if (!Object.hasOwn(document.nodes, unit)) this.memo.delete(unit);
    };
    for (const [unit, before] of scope.replaced) {
      if (before === undefined || !this.sent.has(unit)) continue;
      const now = this.memo.get(unit)!;
      const ids = new Set(now.snapshots.map((snapshot) => snapshot.id));
      for (const snapshot of before.snapshots) {
        if (!ids.has(snapshot.id) && this.sent.has(snapshot.id)) removed.add(snapshot.id);
      }
      const children = new Set(now.children ?? []);
      for (const child of before.children ?? []) if (!children.has(child)) drop(child);
    }
    const roots = new Set(projection.rootOrder);
    for (const root of this.sentOrder) if (!roots.has(root)) drop(root);

    // The invalid instances met: those of the walk, and those outside it whose parent is kept.
    const met = new Set(projection.invalid);
    for (const id of this.met) {
      if (met.has(id) || path.has(id) || !Object.hasOwn(document.nodes, id)) continue;
      const parent = document.nodes[id]!.parent;
      if (path.has(parent) || !this.sent.has(parent) || removed.has(parent)) continue;
      met.add(id);
    }
    this.noteInvalid(met, this.excluded);

    const changes = this.differences(projection, [...removed]);
    if (oracleMemo !== null) this.checkScoped(document, oracleMemo, changes, met);
    if (changes === null) {
      this.scoped = true;
      return null;
    }
    const result = this.apply(changes);
    if (result === null) return null;
    if (this.accepted(result)) {
      for (const id of removed) this.sent.delete(id);
      for (const [id, snapshot] of projection.nodes) this.sent.set(id, snapshot);
      this.sentOrder = projection.rootOrder;
      this.scoped = true;
    }
    return { ...result, changes };
  }

  /** The held scene IDs a whole-page projection no longer has. */
  private goneFrom(projection: PageProjection): string[] {
    const gone: string[] = [];
    for (const id of this.sent.keys()) if (!projection.nodes.has(id)) gone.push(id);
    return gone;
  }

  /** The document ID of the scene parent the renderer holds unit `id` under; null at the root. */
  private heldParent(id: string): string | null {
    if (!this.sent.has(id)) return null;
    const parentId = this.memo.get(id)?.parentId ?? null;
    return parentId === null ? null : documentIdOf(parentId);
  }

  /**
   * Test seam (E26-A09): the whole-page path from the same state must give the same change set
   * and the same invalid instances as the scoped one.
   */
  private checkScoped(
    document: DocumentV8,
    memo: ProjectionMemo,
    changes: Changes | null,
    met: ReadonlySet<string>,
  ): void {
    const oracle = projectPage(
      document,
      this.page,
      this.custom,
      this.excluded,
      memo,
      this.expansions,
      undefined,
      this.layout,
      this.effects,
      this.blend,
      this.images,
      this.results,
    );
    const expected = this.differences(oracle, this.goneFrom(oracle));
    const expectedMet = [...oracle.invalid].sort();
    if (
      JSON.stringify(changes) !== JSON.stringify(expected) ||
      JSON.stringify([...met].sort()) !== JSON.stringify(expectedMet)
    ) {
      throw new Error(
        `E26-A09: the scoped projection differs from the whole page: ${JSON.stringify({
          scoped: { changes, met: [...met].sort() },
          wholePage: { changes: expected, met: expectedMet },
        })}`,
      );
    }
  }

  /** Sends one change set on the current base; null when not synchronized or after `disposed`. */
  private apply(changes: Changes): SceneApplyResult | null {
    if (this.disposed || this.identity === null || this.base === null) return null;
    const result = this.renderer.applyChanges({
      identity: this.identity,
      revision: this.nextRevision(),
      baseRevision: this.base,
      ...changes,
    });
    if (result.status === 'disposed') {
      this.disposed = true;
      return null;
    }
    return result;
  }

  private sendEmpty(identity: SceneIdentity): SceneApplyResult {
    return this.renderer.replaceSnapshot({
      identity,
      revision: this.nextRevision(),
      nodes: [],
      rootOrder: [],
    });
  }

  /** Records the renderer's revision on success, and marks the projector dead on `disposed`. */
  private accepted(result: SceneApplyResult): boolean {
    if (result.status === 'disposed') {
      this.disposed = true;
      return false;
    }
    if (result.status !== 'applied' && result.status !== 'replayed') return false;
    this.base = result.current.revision;
    return true;
  }

  /** Reports a rejection of `ids` and leaves their subtrees out until a change touches them. */
  private exclude(document: DocumentV8, result: Rejection, ids: readonly string[]): void {
    this.scoped = false;
    this.reportRejection(result.reason, ids);
    ids.forEach((id) => this.excluded.add(this.excludedRoot(document, id)));
  }

  private reportRejection(reason: SceneRejectionReason, ids: readonly string[]): void {
    if (ids.length === 0) return;
    this.report({
      type: 'diagnostic',
      code:
        reason === 'unsupported-feature' ? 'editor.renderer-unsupported' : 'editor.scene-rejected',
      reason,
      nodeIds: [...ids].sort(),
    });
  }

  /**
   * The projection of the active page minus the exclusions and `skip`. Instances newly left out
   * for an invalid expansion (M7-X3) are reported once, as a rejected scene value, until they
   * project again.
   */
  private project(document: DocumentV8, skip: ReadonlySet<string> = new Set()): PageProjection {
    const omit = skip.size === 0 ? this.excluded : new Set([...this.excluded, ...skip]);
    const projection = projectPage(
      document,
      this.page,
      this.custom,
      omit,
      this.memo,
      this.expansions,
      undefined,
      this.layout,
      this.effects,
      this.blend,
      this.images,
      this.results,
    );
    this.noteInvalid(new Set(projection.invalid), omit);
    this.noteTextless(projection.textless);
    this.noteImages(document, projection.units);
    return projection;
  }

  /**
   * M6c-P3: the first projection of the page that leaves text out for want of a layouter
   * raises `editor.text-unavailable` with those scene IDs, sorted; later ones raise nothing
   * until `replace` (attach, load, page switch).
   */
  private noteTextless(textless: readonly string[]): void {
    if (this.textReported || textless.length === 0) return;
    this.textReported = true;
    this.report({
      type: 'diagnostic',
      code: 'editor.text-unavailable',
      reason: 'no-text-layout',
      nodeIds: [...textless].sort(),
    });
  }

  /**
   * V32-S4: without the images option, the first projection of the page that holds a visible
   * image fill raises `editor.renderer-unsupported` (`unsupported-feature`) with those document
   * node IDs, sorted; later ones raise nothing until `replace` (attach, load, page switch). An
   * instance counts through its effective root fills (V68-C4) and its expansion (a symbol of any
   * page); mask sources do not count, since they project as coverage.
   */
  private noteImages(document: DocumentV8, units: readonly string[]): void {
    if (this.images || this.imagesReported) return;
    const named: string[] = [];
    for (const id of units) {
      const node = document.nodes[id];
      if (node === undefined) continue;
      const draws = (candidate: NodeV8, nodes: (id: string) => NodeV8 | undefined) => {
        if (!('fills' in candidate)) return false;
        if (!candidate.fills.some((fill) => fillDraws(fill) && isImagePaint(fill.paint))) {
          return false;
        }
        // A node in a boolean is not drawn (V129-S3, V175-N1).
        if (inBoolean({ node: nodes }, candidate.id)) return false;
        const parent = nodes(candidate.parent);
        return !(parent?.type === 'maskGroup' && parent.children[0] === candidate.id);
      };
      const own = (key: string) =>
        Object.hasOwn(document.nodes, key) ? document.nodes[key] : undefined;
      if (node.type !== 'instance') {
        if (draws(node, own)) named.push(id);
        continue;
      }
      const instanceDraws = (
        instance: Extract<NodeV8, { type: 'instance' }>,
        content: Expansion | undefined,
      ): boolean => {
        const source = sourceOf(document, instance);
        if (
          source !== undefined &&
          draws({ ...source, ...sourceAppearance(instance, source) }, own)
        )
          return true;
        if (content === undefined) return false;
        return [...content.nodes.values()].some((inner) =>
          inner.type === 'instance'
            ? instanceDraws(inner, content.nested.get(inner.id))
            : draws(inner, (key) => content.nodes.get(key)),
        );
      };
      const expansion = this.expansions.expand(document, id);
      if (instanceDraws(node, expansion?.ok === true ? expansion.expansion : undefined)) {
        named.push(id);
      }
    }
    if (named.length === 0) return;
    this.imagesReported = true;
    this.report({
      type: 'diagnostic',
      code: 'editor.renderer-unsupported',
      reason: 'unsupported-feature',
      nodeIds: named.sort(),
    });
  }

  /**
   * Records the invalid instances a projection met; reports those not reported yet. An omitted
   * instance was not expanded this time; it stays reported.
   */
  private noteInvalid(met: ReadonlySet<string>, omit: ReadonlySet<string>): void {
    this.met = met;
    const fresh = [...met].filter((id) => !this.invalid.has(id));
    this.invalid = new Set([...met, ...[...this.invalid].filter((id) => omit.has(id))]);
    this.reportRejection('invalid-value', fresh);
  }

  private raiseRevision(revision: number | undefined): void {
    if (revision !== undefined) this.sceneRevision = Math.max(this.sceneRevision, revision);
  }

  private nextRevision(): number {
    this.sceneRevision = Math.max(this.sceneRevision, this.base ?? 0) + 1;
    return this.sceneRevision;
  }
}

function compareOrdinal(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

let checkScoped = false;
const oneUnitIsolation = new WeakSet<SceneProjector>();

/**
 * Test seam (E26-A09): every scoped change also runs the whole-page path from the same state
 * and throws when the change set or the invalid instances differ. Not exported from the
 * package index.
 */
export function checkScopedProjectionForTesting(enabled: boolean): void {
  checkScoped = enabled;
}

/** Test seam (E26-A09): `projector` always projects the whole page. Not in the package index. */
export function useWholePageProjectionForTesting(projector: SceneProjector): void {
  (projector as unknown as { wholePage: boolean }).wholePage = true;
}

/**
 * Test seam (E26-A06): `projector` isolates one unit per set, the M1 section 5 procedure that
 * batched isolation must match. Not in the package index.
 */
export function useOneUnitIsolationForTesting(projector: SceneProjector): void {
  oneUnitIsolation.add(projector);
}

/** Test seam (E26-A09): the projector's exclusion and invalid-expansion state. */
export function projectorStateForTesting(projector: SceneProjector): {
  excluded: string[];
  invalid: string[];
} {
  const state = projector as unknown as { excluded: Set<string>; invalid: ReadonlySet<string> };
  return { excluded: [...state.excluded].sort(), invalid: [...state.invalid].sort() };
}

function isBookkeeping(result: Rejection): boolean {
  return result.reason === 'stale-snapshot' || result.reason === 'revision-conflict';
}
