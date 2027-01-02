import { hasVisibleFill } from './fills.js';
import type {
  Arrow,
  CornerRadii,
  DocumentV8,
  Frame,
  InstanceNodeV8,
  NodeV8,
  PathData,
  PathVerb,
  Stroke,
} from '@vector-studio/model';
import {
  cornerRadiiOf,
  cornerSmoothingOf,
  MAX_OVERRIDE_PATH,
  overridePath,
  splitOverridePath,
} from '@vector-studio/model';
import {
  apply,
  boundsOfPoints,
  invertRigid,
  localTransform,
  multiply,
  rotate,
  rotatedBounds,
} from './geometry.js';
import { equalPath } from './boolean-path.js';
import { BooleanResults } from './boolean-result.js';
import { boxOutline, smoothsBox } from './box-outline.js';
import { contentBounds, contentCorners, hasInnerContentBox } from './content-box.js';
import { ExpansionCache, sourceAppearance, type Expansion } from './expansion.js';
import { paintOrder } from './paint-order.js';
import { headPoint, headVertices, isFilledKind, shownHeads, type Head } from './path-ends.js';
import { clampedRadii } from './projector.js';
import { shownRoot } from './shown-modes.js';
import { effectiveStrokeAlign, strokeHitRadius } from './stroke-align.js';
import { sideReach, strokeBand } from './stroke-band.js';
import { drawnStrokes, hasWidth, layerStrokes, nodeStrokes, withStrokes } from './strokes.js';
import {
  ancestors,
  childrenOf,
  documentTree,
  isContainer,
  isFrameLike,
  isGround,
  isGroup,
  isOpen,
  isSection,
  spaceOf,
  type TreeView,
} from './tree.js';
import type { PagePoint } from './types.js';

// Hit testing (P5 plan, section 4.4; MVP M1 contract, section 6): fill regions and outlines,
// with outlines flattened by editor-core itself at 0.25 / zoom page units, through rotation and
// containers, inside frame clips and mask regions. Exact geometry-port hit testing is deferred.
// A `symbol` is hit as a frame; an `instance` (MVP M7 contract, section 4.3) is hit as a frame
// on its source's background and border and wherever a node of its expansion, read from the
// editor's expansion cache, would be hit inside its content clip, and the hit names the instance.
// An instance inside an expansion (V-122 contract, V122-X7) is hit the same way, and the hit
// names the instance on the page.

/**
 * V-31 contract, V31-S2: whether `id` is effectively locked, that is it or a container above it
 * (below the page) has `locked: true`. An unknown ID is not locked.
 */
export function isLocked(document: DocumentV8, id: string): boolean {
  const node = document.nodes[id];
  if (node === undefined) return false;
  if (node.locked === true) return true;
  return ancestors(documentTree(document), id).some((parent) => parent.locked === true);
}

/** Whether any of `ids` is effectively locked (V31-E2). */
export function anyLocked(document: DocumentV8, ids: readonly string[]): boolean {
  return ids.some((id) => isLocked(document, id));
}

/** Frame-local path geometry for a custom node (its extension's `toScene`), or null. */
export type CustomGeometry = (node: NodeV8) => PathData | null;

export type Polyline = { points: PagePoint[]; closed: boolean };

/** Holds the 0.25 / zoom bound for curves up to about 10^5 / zoom page units across. */
const MAX_SEGMENTS_PER_CUBIC = 4096;

export function cubicSegments(
  p0: PagePoint,
  p1: PagePoint,
  p2: PagePoint,
  p3: PagePoint,
  tolerance: number,
) {
  // The control-polygon second difference bounds the deviation of the chords (Wang's formula).
  const ddx = Math.max(Math.abs(p0.x - 2 * p1.x + p2.x), Math.abs(p1.x - 2 * p2.x + p3.x));
  const ddy = Math.max(Math.abs(p0.y - 2 * p1.y + p2.y), Math.abs(p1.y - 2 * p2.y + p3.y));
  const n = Math.ceil(Math.sqrt((3 * Math.hypot(ddx, ddy)) / (4 * tolerance)));
  return Math.min(MAX_SEGMENTS_PER_CUBIC, Math.max(1, Number.isFinite(n) ? n : 1));
}

/** The cubic Bézier point at `t`, in Bernstein form (the chord ends of `flatten`). */
export function cubicAt(
  p0: PagePoint,
  p1: PagePoint,
  p2: PagePoint,
  p3: PagePoint,
  t: number,
): PagePoint {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

/**
 * Flattens path data into page-space polylines for a frame: `unit` data is in the frame's unit
 * box (path nodes), other data in frame-local page units (custom-node geometry).
 */
export function flatten(
  path: PathData,
  frame: Frame,
  unit: boolean,
  tolerance: number,
): Polyline[] {
  const sx = unit ? frame.width : 1;
  const sy = unit ? frame.height : 1;
  const at = (index: number): PagePoint => ({
    x: frame.x + path.points[index]! * sx,
    y: frame.y + path.points[index + 1]! * sy,
  });
  const lines: Polyline[] = [];
  let current: Polyline | null = null;
  let cursor = 0;
  for (const verb of path.verbs) {
    if (verb === 'move') {
      current = { points: [at(cursor)], closed: false };
      lines.push(current);
      cursor += 2;
    } else if (verb === 'line' && current !== null) {
      current.points.push(at(cursor));
      cursor += 2;
    } else if (verb === 'cubic' && current !== null) {
      const p0 = current.points[current.points.length - 1]!;
      const [p1, p2, p3] = [at(cursor), at(cursor + 2), at(cursor + 4)];
      const n = cubicSegments(p0, p1, p2, p3, tolerance);
      for (let i = 1; i <= n; i += 1) current.points.push(cubicAt(p0, p1, p2, p3, i / n));
      cursor += 6;
    } else if (verb === 'close' && current !== null) {
      current.closed = true;
      current = null;
    }
  }
  return lines;
}

/** The clamped projection parameter of `p` on the chord `a`–`b`, and its distance there. */
export function projectToSegment(
  p: PagePoint,
  a: PagePoint,
  b: PagePoint,
): { t: number; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t =
    length2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  return { t, distance: Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) };
}

export function distanceToSegment(p: PagePoint, a: PagePoint, b: PagePoint): number {
  return projectToSegment(p, a, b).distance;
}

function nearOutline(p: PagePoint, lines: readonly Polyline[], radius: number): boolean {
  for (const { points, closed } of lines) {
    if (points.length === 1 && Math.hypot(p.x - points[0]!.x, p.y - points[0]!.y) <= radius) {
      return true;
    }
    const count = closed ? points.length : points.length - 1;
    for (let i = 0; i < count; i += 1) {
      if (distanceToSegment(p, points[i]!, points[(i + 1) % points.length]!) <= radius) return true;
    }
  }
  return false;
}

/** Winding number over every subpath, each closed implicitly, as a fill does. */
export function insideFill(p: PagePoint, lines: readonly Polyline[], evenOdd: boolean): boolean {
  let winding = 0;
  for (const { points } of lines) {
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      if (a.y <= p.y) {
        if (b.y > p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) > 0) winding += 1;
      } else if (b.y <= p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) < 0) {
        winding -= 1;
      }
    }
  }
  return evenOdd ? winding % 2 !== 0 : winding !== 0;
}

function rectangleOutline(frame: Frame): Polyline {
  const { x, y, width, height } = frame;
  return {
    points: [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ],
    closed: true,
  };
}

/** Segments for an arc of `radius` over `sweep` radians within `tolerance` of the curve. */
function arcSegments(radius: number, sweep: number, tolerance: number): number {
  // The sagitta of a chord over angle a is about r·a²/8.
  const n = Math.ceil(sweep * Math.sqrt(radius / (8 * tolerance)));
  return Math.min(MAX_SEGMENTS_PER_CUBIC, Math.max(1, Number.isFinite(n) ? n : 1));
}

/** Appends the arc about `(cx, cy)` from angle `from` over `sweep` (clockwise on screen). */
function pushArc(
  points: PagePoint[],
  cx: number,
  cy: number,
  radius: number,
  from: number,
  sweep: number,
  tolerance: number,
): void {
  const n = arcSegments(radius, Math.abs(sweep), tolerance);
  for (let i = 0; i <= n; i += 1) {
    const angle = from + (sweep * i) / n;
    points.push({ x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) });
  }
}

/** The outline of a rectangle with clamped corner radii (section 5), flattened. */
function roundedOutline(frame: Frame, radii: readonly number[], tolerance: number): Polyline {
  const { x, y, width: w, height: h } = frame;
  const [tl, tr, br, bl] = radii as [number, number, number, number];
  const points: PagePoint[] = [];
  const half = Math.PI / 2;
  if (tl > 0) pushArc(points, x + tl, y + tl, tl, Math.PI, half, tolerance);
  else points.push({ x, y });
  if (tr > 0) pushArc(points, x + w - tr, y + tr, tr, -half, half, tolerance);
  else points.push({ x: x + w, y });
  if (br > 0) pushArc(points, x + w - br, y + h - br, br, 0, half, tolerance);
  else points.push({ x: x + w, y: y + h });
  if (bl > 0) pushArc(points, x + bl, y + h - bl, bl, half, half, tolerance);
  else points.push({ x, y: y + h });
  return { points, closed: true };
}

/**
 * V170-R1: the outline of a box with smoothed corners, flattened once, when it is asked for, or null
 * for a box that has none. It is finer than a path's, since a plain round corner is tested exactly.
 */
function smoothLines(
  frame: Frame,
  radii: CornerRadii,
  smoothing: number | undefined,
  tolerance: number,
): (() => Polyline[]) | null {
  const { width, height } = frame;
  if (smoothing === undefined || !smoothsBox(width, height, radii, smoothing)) return null;
  return memo(() =>
    flatten(boxOutline(width, height, radii, smoothing), frame, false, tolerance / 8),
  );
}

/** Whether `p` is inside the rectangle with clamped corner radii. */
function insideRounded(p: PagePoint, frame: Frame, radii: readonly number[]): boolean {
  const { x, y, width: w, height: h } = frame;
  if (p.x < x || p.x > x + w || p.y < y || p.y > y + h) return false;
  const [tl, tr, br, bl] = radii as [number, number, number, number];
  const corner = (cx: number, cy: number, r: number, inX: boolean, inY: boolean) =>
    !(inX && inY) || Math.hypot(p.x - cx, p.y - cy) <= r;
  return (
    corner(x + tl, y + tl, tl, p.x < x + tl, p.y < y + tl) &&
    corner(x + w - tr, y + tr, tr, p.x > x + w - tr, p.y < y + tr) &&
    corner(x + w - br, y + h - br, br, p.x > x + w - br, p.y > y + h - br) &&
    corner(x + bl, y + h - bl, bl, p.x < x + bl, p.y > y + h - bl)
  );
}

function insideBox(p: PagePoint, frame: Frame): boolean {
  return (
    p.x >= frame.x &&
    p.x <= frame.x + frame.width &&
    p.y >= frame.y &&
    p.y <= frame.y + frame.height
  );
}

/** The ellipse inscribed in a frame, flattened within `tolerance`. */
function ellipseOutline(frame: Frame, tolerance: number): Polyline {
  const rx = frame.width / 2;
  const ry = frame.height / 2;
  const cx = frame.x + rx;
  const cy = frame.y + ry;
  const n = Math.max(8, arcSegments(Math.max(rx, ry), 2 * Math.PI, tolerance));
  const points: PagePoint[] = [];
  for (let i = 0; i < n; i += 1) {
    const angle = (2 * Math.PI * i) / n;
    points.push({ x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) });
  }
  return { points, closed: true };
}

function insideEllipse(p: PagePoint, frame: Frame): boolean {
  const rx = frame.width / 2;
  const ry = frame.height / 2;
  if (rx <= 0 || ry <= 0) return false;
  const u = (p.x - frame.x - rx) / rx;
  const v = (p.y - frame.y - ry) / ry;
  return u * u + v * v <= 1;
}

/**
 * The outline pieces of a line in its unrotated frame (section 5 geometry): the segment, then
 * each arrowhead of a stroke of width `w` as an open polyline (`line`) or a closed triangle
 * (`triangle`), and the heads of the newer kinds apart (V168-G5). At width 0 or zero length there
 * are no arrowheads.
 */
function lineOutline(
  node: Extract<NodeV8, { type: 'line' }>,
  w: number,
): {
  lines: Polyline[];
  triangles: Polyline[];
  heads: Head[];
} {
  const { x, y, width, height } = node.frame;
  const p0 = { x: x + node.points[0] * width, y: y + node.points[1] * height };
  const p1 = { x: x + node.points[2] * width, y: y + node.points[3] * height };
  const lines: Polyline[] = [{ points: [p0, p1], closed: false }];
  const triangles: Polyline[] = [];
  const heads: Head[] = [];
  const length = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  if (w === 0 || length === 0) return { lines, triangles, heads };
  const d = { x: (p1.x - p0.x) / length, y: (p1.y - p0.y) / length };
  const n = { x: -d.y, y: d.x };
  const head = (arrow: Arrow, tip: PagePoint, u: PagePoint) => {
    if (arrow === 'none') return;
    if (isFilledKind(arrow) && arrow !== 'triangle') {
      heads.push({ kind: arrow, tip, out: u, w });
      return;
    }
    const base = { x: tip.x - 4 * w * u.x, y: tip.y - 4 * w * u.y };
    const left = { x: base.x + 2 * w * n.x, y: base.y + 2 * w * n.y };
    const right = { x: base.x - 2 * w * n.x, y: base.y - 2 * w * n.y };
    const outline = { points: [left, tip, right], closed: arrow === 'triangle' };
    (arrow === 'triangle' ? triangles : lines).push(outline);
  };
  head(node.startArrow, p0, { x: -d.x, y: -d.y });
  head(node.endArrow, p1, d);
  return { lines, triangles, heads };
}

/** A point in a node's parent space, turned into its unrotated frame (a rigid map). */
function intoFrame(node: NodeV8, parentPoint: PagePoint): PagePoint {
  if (node.rotation === 0) return parentPoint;
  const cx = node.frame.x + node.frame.width / 2;
  const cy = node.frame.y + node.frame.height / 2;
  const turned = rotate(-node.rotation, parentPoint.x - cx, parentPoint.y - cy);
  return { x: cx + turned.x, y: cy + turned.y };
}

/**
 * Whether `point`, in the node's parent space, hits the leaf `node` at `zoom` (P5 plan, section
 * 4.4; M1 contract, section 6). Containers never hit here; `visible` of the node itself counts.
 */
export function hitsNode(
  node: NodeV8,
  parentPoint: PagePoint,
  zoom: number,
  custom: CustomGeometry,
): boolean {
  return hitLeaf(node, parentPoint, zoom, custom) !== null;
}

/** The part of a hit leaf: its fill area (a text node's box) or its stroke (V-39 contract, E6). */
export type HitPart = 'fill' | 'stroke';
const FILL_HIT = { part: 'fill', stroke: null } as const;

/**
 * As `hitsNode`, telling which part is hit. With `paint` false (hit testing) the fill wins where
 * both are and the stroke has the 4 CSS px tolerance, on both sides of the edge when it lies on
 * one (V71-E2); with `paint` true (the eyedropper, V-39
 * contract, E6) the part drawn on top wins: the stroke where it is drawn, else the fill.
 */
export function hitPart(
  node: NodeV8,
  parentPoint: PagePoint,
  zoom: number,
  custom: CustomGeometry,
  paint = false,
): HitPart | null {
  return hitLeaf(node, parentPoint, zoom, custom, paint)?.part ?? null;
}

/** The part of a leaf that is hit and, for its stroke, which one: the topmost there (V86-E3). */
type LeafHit = Readonly<{ part: HitPart; stroke: Stroke | null }>;

/**
 * V168-E3: whether `point` is in a filled head or within `least` of its edge, or within `reach`, the
 * stroke's, of a `line` head.
 */
function hitsHead(point: PagePoint, heads: readonly Head[], reach: number, least: number): boolean {
  return heads.some((head) => {
    if (head.kind === 'line') {
      return nearOutline(point, [{ points: [...headVertices(head)], closed: false }], reach);
    }
    if (head.kind === 'circle') {
      const centre = headPoint(head, -2 * head.w, 0);
      return Math.hypot(point.x - centre.x, point.y - centre.y) <= 2 * head.w + least;
    }
    const outline = { points: [...headVertices(head)], closed: true };
    return (
      insideFill(point, [outline], false) || (least > 0 && nearOutline(point, [outline], least))
    );
  });
}

/** V167-E4: whether `point` is in the band of `stroke` on the unrotated `frame`. */
function insideBand(
  point: PagePoint,
  frame: Frame,
  radii: CornerRadii,
  stroke: Stroke,
  tolerance: number,
): boolean {
  const { outset } = sideReach(stroke);
  const [x, y] = [point.x - frame.x, point.y - frame.y];
  if (x < 0 - outset.left || x > frame.width + outset.right) return false;
  if (y < 0 - outset.top || y > frame.height + outset.bottom) return false;
  const band = strokeBand(frame, radii, stroke);
  return band !== null && insideFill(point, flatten(band, frame, false, tolerance), true);
}

function hitLeaf(
  node: NodeV8,
  parentPoint: PagePoint,
  zoom: number,
  custom: CustomGeometry,
  paint = false,
): LeafHit | null {
  if (!node.visible) return null;
  if (isContainer(node)) return null;
  // An instance is hit through its expansion in `visitHits` (M7 contract, section 4.3).
  if (node.type === 'instance') return null;
  // Into the unrotated frame: a rigid map, so distances are unchanged (M1 contract, section 6).
  const point = intoFrame(node, parentPoint);
  // Text is hit in its rotated frame box as a filled rectangle, or within the stroke tolerance
  // of its edge, with no layout (M6a contract, section 7, M6a-Q7).
  if (node.type === 'text') {
    if (insideBox(point, node.frame)) return FILL_HIT;
    if (paint) return null;
    return nearOutline(point, [rectangleOutline(node.frame)], 4 / zoom)
      ? { part: 'stroke', stroke: null }
      : null;
  }
  // Top first; a node without a stroke is still hit near its outline, except by the eyedropper.
  const own = [...layerStrokes(node)].reverse();
  const strokes: readonly (Stroke | null)[] = own.length > 0 || paint ? own : [null];
  const least = paint ? 0 : 4 / zoom;
  const tolerance = 0.25 / zoom;
  let fillTest: () => boolean;
  let outline: () => Polyline[];
  let verbs: readonly PathVerb[] | null = null;
  /** V168-E3: the heads that a stroke shows, in the unrotated frame. */
  let headsOf: (stroke: Stroke) => readonly Head[] = () => [];
  let radii: CornerRadii = [0, 0, 0, 0];
  if (node.type === 'rectangle') {
    radii = clampedRadii(node.cornerRadii, node.frame.width, node.frame.height);
    const square = radii.every((r) => r === 0);
    const smooth = smoothLines(node.frame, radii, node.cornerSmoothing, tolerance);
    fillTest = () =>
      square
        ? insideBox(point, node.frame)
        : insideRounded(point, node.frame, radii) &&
          (smooth === null || insideFill(point, smooth(), false));
    outline = () =>
      square
        ? [rectangleOutline(node.frame)]
        : (smooth?.() ?? [roundedOutline(node.frame, radii, tolerance)]);
  } else if (node.type === 'ellipse') {
    fillTest = () => insideEllipse(point, node.frame);
    outline = () => [ellipseOutline(node.frame, tolerance)];
  } else if (node.type === 'line') {
    for (const stroke of strokes) {
      // Review: in paint mode a line without a drawn stroke paints nothing.
      const radius = strokeHitRadius(stroke?.width ?? 0, undefined, false, least);
      if (radius <= 0) continue;
      const { lines: segments, triangles, heads } = lineOutline(node, stroke?.width ?? 0);
      if (
        triangles.some((triangle) => insideFill(point, [triangle], false)) ||
        nearOutline(point, [...segments, ...triangles], radius) ||
        hitsHead(point, heads, 0, least)
      ) {
        return { part: 'stroke', stroke };
      }
    }
    return null;
  } else {
    const geometry = node.type === 'path' ? node.path : custom(node);
    if (geometry === null) return null;
    const flat = flatten(geometry, node.frame, node.type === 'path', tolerance);
    fillTest = () => insideFill(point, flat, geometry.fillRule === 'evenodd');
    outline = () => flat;
    verbs = geometry.verbs;
    headsOf = (stroke) =>
      shownHeads(node, stroke).map((head) => ({
        ...head,
        tip: { x: node.frame.x + head.tip.x, y: node.frame.y + head.tip.y },
      }));
  }
  const inFill = memo(fillTest);
  let flattened: Polyline[] | undefined;
  const lines = () => (flattened ??= outline());
  const strokeHit = (): LeafHit | null => {
    for (const stroke of strokes) {
      if (stroke?.sides !== undefined) {
        if (
          insideBand(point, node.frame, radii, stroke, tolerance) ||
          (least > 0 && nearOutline(point, lines(), least))
        ) {
          return { part: 'stroke', stroke };
        }
        continue;
      }
      const align = effectiveStrokeAlign(stroke, verbs);
      const inside = align !== undefined && inFill();
      const reach = strokeHitRadius(stroke?.width ?? 0, align, inside, least);
      if (reach > 0 && nearOutline(point, lines(), reach)) return { part: 'stroke', stroke };
      if (stroke !== null && hitsHead(point, headsOf(stroke), reach, least)) {
        return { part: 'stroke', stroke };
      }
    }
    return null;
  };
  const fillHit = () =>
    'fills' in node && hasVisibleFill(node.fills) && inFill() ? FILL_HIT : null;
  return paint ? (strokeHit() ?? fillHit()) : (fillHit() ?? strokeHit());
}

/** Whether `point`, in a mask group's local space, is inside its source's fill region. */
function insideMask(source: NodeV8 | undefined, point: PagePoint, zoom: number): boolean {
  if (source?.type !== 'path') return false;
  // Fill, opacity and visibility of the source are ignored; its fill rule applies.
  const lines = flatten(source.path, source.frame, true, 0.25 / zoom);
  return insideFill(intoFrame(source, point), lines, source.path.fillRule === 'evenodd');
}

/** A lazily evaluated clip: whether the point is inside every clipping ancestor. */
type Clip = () => boolean;

function memo<T>(test: () => T): () => T {
  let value: T | undefined;
  return () => (value ??= test());
}

/** A tree the walk below visits, with the content of the instances in it. */
type HitView = TreeView &
  Readonly<{
    content(instance: string): Expansion | undefined;
    /** The component of an instance there as the instance shows its root (V138-B-X2). */
    shownSource(instance: InstanceNodeV8): NodeV8 | undefined;
  }>;

/** The nodes of one instance's expansion in `document` as a tree, for the walk below. */
function expansionTree(document: DocumentV8, expansion: Expansion): HitView {
  return {
    node: (id) => expansion.nodes.get(id),
    page: () => undefined,
    content: (id) => expansion.nested.get(id),
    shownSource: ({ id, symbol }) => expansion.nested.get(id)?.root ?? document.nodes[symbol],
  };
}

/**
 * What a hit painted (V-39 contract, E6): the node whose paint shows there (an instance's source
 * for its background and border), the part, and the point in that node's frame unit box.
 */
export type PaintHit = Readonly<{
  node: NodeV8;
  part: HitPart;
  /** The topmost stroke there, for a `stroke` part (V86-E3). */
  stroke: Stroke | null;
  unit: PagePoint;
}>;

function unitOf(x: number, y: number, frame: Frame): PagePoint {
  return {
    x: frame.width === 0 ? 0 : x / frame.width,
    y: frame.height === 0 ? 0 : y / frame.height,
  };
}

/**
 * The booleans a hit looks inside (V129-D2), where each visible source is hit as if filled before
 * the boolean itself: those whose scope, or one below it, is open (`openScopes`), or all of them
 * for a deep pick.
 */
export type BooleansInside = ReadonlySet<string> | 'all';
const NONE_INSIDE: BooleansInside = new Set();

/** The scope `scope` and every container above it, for `BooleansInside`. */
export function openScopes(document: DocumentV8, scope: string | null): ReadonlySet<string> {
  if (scope === null) return new Set();
  return new Set([scope, ...ancestors(documentTree(document), scope).map((node) => node.id)]);
}

/**
 * A node in a boolean with an opaque fill and no stroke: its style is not drawn (V129-S3). A line
 * keeps the strokes that give its region (V175-G2), and is null without one.
 */
function filled(node: NodeV8): NodeV8 | null {
  if (node.type === 'line') {
    const drawn = layerStrokes(node).filter(hasWidth);
    return drawn.length === 0 ? null : withStrokes(node, drawn);
  }
  const paint = { r: 0, g: 0, b: 0, a: 1 };
  const fill = { paint, visible: true, opacity: 1, blendMode: 'normal' as const };
  return { ...withStrokes(node, []), fills: [fill] } as NodeV8;
}

/**
 * Visits the nodes of `page` hit at `point` in reverse paint order, at any depth (M1 contract,
 * section 6): leaves, and frames, symbols and sections on their background or border; never a group, a
 * mask group or a mask source. A boolean is hit as the path it draws, and its sources only where
 * `into` names it (V129-D2). An instance is visited as a frame with its source's fill and
 * stroke, and once for each hit of a node of its expansion (M7 contract, section 4.3); with an
 * invalid expansion (M7-X3) only its background and border are hit. `take` returns true to stop;
 * it gets the instance ID and, for a hit of its expansion, the IDs that name the layer from the
 * instance: those of the nested instances down to it, then its own (V122-X7).
 * A frame hit on both its border and its background is visited twice.
 */
function visitHits(
  document: DocumentV8,
  page: string,
  point: PagePoint,
  zoom: number,
  custom: CustomGeometry,
  take: (id: string, hit: PaintHit, layer?: readonly string[]) => boolean,
  expansions: ExpansionCache,
  results: BooleanResults,
  into: BooleansInside = NONE_INSIDE,
  paint = false,
): void {
  const tree: HitView = {
    ...documentTree(document),
    content: (id) => {
      const result = expansions.expand(document, id);
      return result?.ok === true ? result.expansion : undefined;
    },
    shownSource: (instance) => shownRoot(document, instance),
  };
  // The tree depth is bounded by 256 (M1-S3), and through an expansion by M7-S5, so the
  // recursion is too. Each call returns true when `take` stopped the walk. Inside an expansion
  // `view` is the expansion's tree and `owner` the instance every hit names; `above` holds
  // the nested instances the walk is in, outermost first.
  const visit = (
    view: HitView,
    owner: string | null,
    above: readonly string[],
    id: string,
    parentPoint: PagePoint,
    clip: Clip,
    /** V129-D2, V175-H1: in a boolean that the hit looks inside, hit as if filled. */
    asSource = false,
  ): boolean => {
    const node = view.node(id);
    // V31-E1: a locked node is skipped with its subtree, as a hidden one; inside an expansion
    // only the instance's own lock (checked when the walk reached it) counts (V31-S2). The
    // eyedropper's paint walk samples locked nodes too (V39-E6).
    if (node === undefined || !node.visible || (!paint && owner === null && node.locked === true)) {
      return false;
    }
    const hit = (painted: NodeV8, { part, stroke }: LeafHit, unit: PagePoint) =>
      clip() &&
      (owner === null
        ? take(id, { node: painted, part, stroke, unit })
        : take(owner, { node: painted, part, stroke, unit }, [...above, id]));
    if (node.type === 'boolean' || (!isContainer(node) && node.type !== 'instance')) {
      let leaf: NodeV8 | null = node;
      if (node.type === 'boolean') {
        if (owner === null && (into === 'all' || into.has(id))) {
          const within = apply(
            invertRigid(localTransform(node.frame, node.rotation)),
            parentPoint.x,
            parentPoint.y,
          );
          for (const child of [...node.children].reverse()) {
            if (visit(view, owner, above, child, within, clip, true)) return true;
          }
        }
        leaf = equalPath(
          node,
          results.result(node, (key) => view.node(key)),
        );
      }
      if (leaf !== null && asSource) leaf = filled(leaf);
      if (leaf === null) return false;
      const found = hitLeaf(leaf, parentPoint, zoom, custom, paint);
      if (found === null) return false;
      const p = intoFrame(node, parentPoint);
      return hit(node, found, unitOf(p.x - node.frame.x, p.y - node.frame.y, node.frame));
    }
    const local = apply(
      invertRigid(localTransform(node.frame, node.rotation)),
      parentPoint.x,
      parentPoint.y,
    );
    const box = { x: 0, y: 0, width: node.frame.width, height: node.frame.height };
    const children = (
      inner: Clip,
      ids: readonly string[],
      from: number,
      within: HitView,
      as: string | null,
      under: readonly string[],
    ): boolean => {
      for (let i = ids.length - 1; i >= from; i -= 1) {
        if (visit(within, as, under, ids[i]!, local, inner, asSource)) return true;
      }
      return false;
    };
    if (isGroup(node)) {
      if (node.type === 'group') return children(clip, node.children, 0, view, owner, above);
      const source = view.node(node.children[0]!);
      return children(
        memo(() => clip() && insideMask(source, local, zoom)),
        node.children,
        1,
        view,
        owner,
        above,
      );
    }
    // V174-D3: a section's children are in front of its background and its border.
    if (isSection(node) && children(clip, node.children, 0, view, owner, above)) return true;
    // A frame paints its background, its children inside its rect, then its border; an
    // instance paints its source's background and border around its expansion.
    let fill: boolean;
    let painted: NodeV8 = node;
    let strokes: readonly Stroke[];
    let content: readonly string[] = [];
    let within = view;
    let as = owner;
    let under = above;
    const source = node.type === 'instance' ? view.shownSource(node) : undefined;
    const own =
      node.type === 'instance' && source?.type === 'symbol' ? sourceAppearance(node, source) : null;
    // V87-E1: a rounded frame is hit inside its outline only.
    const stored = node.type === 'instance' ? own?.cornerRadii : cornerRadiiOf(node);
    const radii = stored ? clampedRadii(stored, box.width, box.height) : null;
    const plain = radii === null ? insideBox(local, box) : insideRounded(local, box, radii);
    const smoothing = node.type === 'instance' ? own?.cornerSmoothing : cornerSmoothingOf(node);
    const smooth = radii === null ? null : smoothLines(box, radii, smoothing, 0.25 / zoom);
    const inside = plain && (smooth === null || insideFill(local, smooth(), false));
    // V84-E1: whether the content is hit here; an open frame's also outside its box. V170-R1: a
    // smoothed frame cuts it at the plain round corners.
    let shown = plain;
    if (node.type === 'instance') {
      shown ||= isOpen(source);
      fill = own !== null && hasVisibleFill(own.fills);
      strokes = own === null ? [] : drawnStrokes(nodeStrokes(own), 'symbol');
      // The paints as drawn: overridden (V37-X1) and mirrored (V67-E4).
      if (source?.type === 'symbol' && own !== null) {
        painted = { ...withStrokes(source, strokes), fills: own.fills };
      }
      // Outside the box of an instance that clips nothing inside hits, so it is not expanded.
      const expansion = shown ? view.content(id) : undefined;
      if (expansion !== undefined) {
        content = paintOrder(source!, (child) => expansion.nodes.get(child));
        within = expansionTree(document, expansion);
        as = owner ?? id;
        if (owner !== null) under = [...above, id];
      }
    } else {
      fill = hasVisibleFill(node.fills);
      strokes = layerStrokes(node);
      if (!isSection(node)) content = paintOrder(node, (child) => view.node(child));
      shown ||= isOpen(node);
    }
    const unit = unitOf(local.x, local.y, node.frame);
    for (const stroke of [...strokes].reverse()) {
      const least = paint ? 0 : 4 / zoom;
      const sided = stroke.sides !== undefined;
      const radius = sided
        ? least
        : strokeHitRadius(stroke.width, effectiveStrokeAlign(stroke, null), inside, least);
      if (
        (sided && insideBand(local, box, radii ?? [0, 0, 0, 0], stroke, 0.25 / zoom)) ||
        (radius > 0 &&
          nearOutline(
            local,
            smooth?.() ?? [
              radii === null ? rectangleOutline(box) : roundedOutline(box, radii, 0.25 / zoom),
            ],
            radius,
          ))
      ) {
        if (hit(painted, { part: 'stroke', stroke }, unit)) return true;
        break;
      }
    }
    if (
      children(
        memo(() => shown && clip()),
        content,
        0,
        within,
        as,
        under,
      )
    ) {
      return true;
    }
    return fill && inside && hit(painted, FILL_HIT, unit);
  };
  const roots = tree.page(page)?.children ?? [];
  for (let i = roots.length - 1; i >= 0; i -= 1) {
    if (visit(tree, null, [], roots[i]!, point, () => true)) return;
  }
}

/**
 * The deepest node of `page` hit at `point` in reverse paint order, at any depth (M1 contract,
 * section 6): a leaf or an instance, or a frame or symbol on its background or border; never a
 * group, a mask group, a mask source or a node of an expansion. Null when nothing is hit.
 * `expansions` is the editor's expansion cache, shared with the projector (M7-X4).
 */
export function deepestHit(
  document: DocumentV8,
  page: string,
  point: PagePoint,
  zoom: number,
  custom: CustomGeometry,
  expansions: ExpansionCache = new ExpansionCache(),
  results: BooleanResults = new BooleanResults({ geometry: custom }),
  into?: BooleansInside,
): string | null {
  let found: string | null = null;
  visitHits(
    document,
    page,
    point,
    zoom,
    custom,
    (id) => {
      found = id;
      return true;
    },
    expansions,
    results,
    into,
  );
  return found;
}

/**
 * Every node of `page` hit at `point`, in reverse paint order without repeats (the overlap
 * stack of M2 contract, section 5, before its selection targets are taken).
 */
export function hitsAt(
  document: DocumentV8,
  page: string,
  point: PagePoint,
  zoom: number,
  custom: CustomGeometry,
  expansions: ExpansionCache = new ExpansionCache(),
  results: BooleanResults = new BooleanResults({ geometry: custom }),
  into?: BooleansInside,
): string[] {
  const found = new Set<string>();
  visitHits(
    document,
    page,
    point,
    zoom,
    custom,
    (id) => {
      found.add(id);
      return false;
    },
    expansions,
    results,
    into,
  );
  return [...found];
}

/**
 * The topmost painted part of `page` at `point` (V-39 contract, E6): the walk of `deepestHit`
 * with the paint rule of `hitPart` (strokes within half their width, no tolerance), reaching
 * into instance expansions; `accept` can pass over a hit (one that paints nothing). Null when
 * nothing is painted there.
 */
export function paintHitAt(
  document: DocumentV8,
  page: string,
  point: PagePoint,
  zoom: number,
  custom: CustomGeometry,
  expansions: ExpansionCache = new ExpansionCache(),
  accept: (hit: PaintHit) => boolean = () => true,
  results: BooleanResults = new BooleanResults({ geometry: custom }),
): PaintHit | null {
  let found: PaintHit | null = null;
  visitHits(
    document,
    page,
    point,
    zoom,
    custom,
    (_id, hit) => {
      // A hit whose part paints nothing (a null stroke) lets the walk go on below it.
      if (!accept(hit)) return false;
      found = hit;
      return true;
    },
    expansions,
    results,
    undefined,
    true,
  );
  return found;
}

/**
 * The selection target of a hit node (M1 contract, section 6; M2 contract, section 5): its
 * outermost ancestor below the scope. With `scope` null the scope is the nearest ground above the
 * node, the page or a section (V174-E1), and a frame whose parent is a ground acts as an artboard:
 * a hit inside it targets the frame's child on the chain, and a hit on the frame itself targets the
 * frame. With a scope container, the target is the
 * chain's node whose parent is the scope; inside a scope no frame acts as an artboard. The caller
 * passes a scope only for a hit strictly inside its subtree; otherwise the page rule applies.
 */
export function selectionTarget(
  document: DocumentV8,
  id: string,
  scope: string | null = null,
): string | null {
  const tree = documentTree(document);
  const chain = [id, ...ancestors(tree, id).map((node) => node.id)];
  const index = scope === null ? -1 : chain.indexOf(scope);
  if (index > 0) return chain[index - 1]!;
  const top = chain.findIndex((entry) => isGround(tree, tree.node(entry)!.parent));
  // A top frame acts as an artboard (M7 contract, section 1.2).
  return chain[top > 0 && isFrameLike(tree.node(chain[top]!)) ? top - 1 : top]!;
}

/** The chain from a hit node up to its selection target, innermost first; empty for no target. */
export function targetChain(
  document: DocumentV8,
  id: string,
  scope: string | null = null,
): string[] {
  const target = selectionTarget(document, id, scope);
  if (target === null) return [];
  const tree = documentTree(document);
  const chain = [id];
  for (const node of ancestors(tree, id)) {
    if (chain[chain.length - 1] === target) break;
    chain.push(node.id);
  }
  return chain;
}

function intersects(frame: Frame, box: Frame): boolean {
  return (
    frame.x <= box.x + box.width &&
    box.x <= frame.x + frame.width &&
    frame.y <= box.y + box.height &&
    box.y <= frame.y + frame.height
  );
}

export function contains(box: Frame, frame: Frame): boolean {
  return (
    box.x <= frame.x &&
    frame.x + frame.width <= box.x + box.width &&
    box.y <= frame.y &&
    frame.y + frame.height <= box.y + box.height
  );
}

/**
 * The marquee candidates of section 6, in paint order: the visible children of the scope owner
 * (`scope`, or the page when null; M2 contract, section 5) whose rotated frame's page-aligned
 * bounds intersect the rectangle (P5-Q5), except that a frame or symbol child is selected only
 * when the rectangle contains those bounds entirely (M7 contract, section 4.3); an instance is a
 * candidate as a leaf. Children of other containers are not candidates, except at the page those of
 * a section that the rectangle does not contain (V174-E3).
 */
export function marqueeHits(
  document: DocumentV8,
  page: string,
  box: Frame,
  scope: string | null = null,
  results?: BooleanResults,
): string[] {
  const tree = documentTree(document);
  const lookup = (id: string) => tree.node(id);
  if (scope !== null && isLocked(document, scope)) return [];
  const owner = scope === null ? undefined : tree.node(scope);
  const hits = (id: string): readonly string[] => {
    const node = tree.node(id);
    // V31-E1: candidates are never effectively locked (the scope's own chain is checked above).
    if (node === undefined || !node.visible || node.locked === true) return [];
    // A page child with rotation 0 uses the frame itself, bit-identical with P5; a scope's
    // child is in its parent's space, so it uses its page-space bounds.
    // A path uses the box of its curve (V-26), which is inside its frame.
    const frame =
      tree.page(node.parent) !== undefined
        ? hasInnerContentBox(node, lookup, results)
          ? contentBounds(node, lookup, results)
          : node.rotation === 0
            ? node.frame
            : rotatedBounds(node)
        : boundsOf(document, [id], results)!;
    if (isSection(node)) return contains(box, frame) ? [id] : node.children.flatMap(hits);
    return (isFrameLike(node) ? contains(box, frame) : intersects(frame, box)) ? [id] : [];
  };
  const children = owner === undefined ? childrenOf(tree, page) : paintOrder(owner, lookup);
  return children.flatMap(hits);
}

/**
 * The page-aligned bounds of the rotated frames of `ids` in page space, at any depth (M1
 * contract, section 6), or null when there are none. A path counts its curve's box, not the
 * handles in its frame, and a group the bounds of its children's (V-26, `contentCorners`). A
 * boolean counts its result's box through the editor's `results`, and its frame without them
 * (V129-R4).
 */
export function boundsOf(
  document: DocumentV8,
  ids: readonly string[],
  results?: BooleanResults,
): Frame | null {
  const tree = documentTree(document);
  const lookup = (id: string) => tree.node(id);
  const points: PagePoint[] = [];
  for (const id of ids) {
    const node = tree.node(id);
    if (node === undefined) continue;
    const { matrix } = spaceOf(tree, node.parent);
    for (const corner of contentCorners(node, lookup, results)) {
      points.push(apply(matrix, corner.x, corner.y));
    }
  }
  return boundsOfPoints(points);
}

/**
 * V-37 section 6.3: the deepest visible source node of the instance `id` hit at `point` (page
 * space), by the M1 section 6 rules over its expansion: the topmost leaf, or frame on its
 * background or border, in reverse paint order, to any level: a layer inside nested instances by
 * its path key (V122-K1), which below 16 levels is that of the deepest instance that has one. A
 * point on the instance's own background or border gives its source's ID, and one on a nested
 * instance's gives that instance (V122-X7). Null for a point outside what the instance shows
 * (V84-E1), a hidden or locked instance (or one under such an ancestor), an invalid expansion, or a
 * node that is no instance. Other nodes drawn over the instance do not hide it from the query.
 */
export function instanceLayerAt(
  document: DocumentV8,
  page: string,
  id: string,
  point: PagePoint,
  zoom: number,
  custom: CustomGeometry,
  expansions: ExpansionCache = new ExpansionCache(),
  results: BooleanResults = new BooleanResults({ geometry: custom }),
): string | null {
  const instance = Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;
  if (instance?.type !== 'instance') return null;
  let found: string | null = null;
  visitHits(
    document,
    page,
    point,
    zoom,
    custom,
    (hit, _paint, layer) => {
      if (hit !== id) return false;
      found =
        layer === undefined ? instance.symbol : overridePath(layer.slice(0, MAX_OVERRIDE_PATH));
      return true;
    },
    expansions,
    results,
  );
  return found;
}

/**
 * V-37 section 6.3: the page-space corners of the rotated frame of source node `node` as the
 * expansion of instance `id` places it (top-left, top-right, bottom-right, bottom-left in the
 * node's own axes), so the scale map and any approximated size are respected. The source's own ID
 * gives the instance's box. A path key (V122-K1) names a layer inside nested instances, and one
 * that ends with the component a nested instance shows gives that instance's box. Null for an
 * unknown instance, an invalid expansion or a node that is not in the source's subtree.
 */
export function instanceLayerCorners(
  document: DocumentV8,
  id: string,
  node: string,
  expansions: ExpansionCache = new ExpansionCache(),
): readonly PagePoint[] | null {
  const instance = Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;
  if (instance?.type !== 'instance') return null;
  const tree = documentTree(document);
  const base = multiply(
    spaceOf(tree, instance.parent).matrix,
    localTransform(instance.frame, instance.rotation),
  );
  const result = expansions.expand(document, id);
  if (result === null || !result.ok) return null;
  let expansion: Expansion | undefined = result.expansion;
  let matrix = base;
  let shown: NodeV8 = instance;
  for (const key of splitOverridePath(node)) {
    // Set while the layer so far is an instance: the document's, then each nested one.
    if (expansion === undefined || shown.type !== 'instance') return null;
    if (key === shown.symbol) {
      expansion = undefined;
      continue;
    }
    const { nodes, nested }: Expansion = expansion;
    const layer = nodes.get(key);
    if (layer === undefined) return null;
    // The chain inside the expansion ends at a direct child of the source, whose parent is not in
    // the map; its depth is bounded by the tree depth.
    let inside = localTransform(layer.frame, layer.rotation);
    for (let up = nodes.get(layer.parent); up !== undefined; up = nodes.get(up.parent)) {
      inside = multiply(localTransform(up.frame, up.rotation), inside);
    }
    matrix = multiply(matrix, inside);
    shown = layer;
    expansion = nested.get(key);
  }
  const { width, height } = shown.frame;
  return [
    apply(matrix, 0, 0),
    apply(matrix, width, 0),
    apply(matrix, width, height),
    apply(matrix, 0, height),
  ];
}
