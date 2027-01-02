import {
  normalizeRotation,
  type Constraint,
  type ContentFlip,
  type Fill,
  type Frame,
  type NodeSizing,
  type NodeV8,
  type SectionNode,
  type FillPaint,
  type Stroke,
  type StrokeSides,
  type TextNodeV8,
  takesCorners,
  type CornerRadii,
} from '@vector-studio/model';
import {
  apply,
  boundsOfPoints,
  corners,
  fitPoints,
  localTransform,
  rotate,
  rotatedBounds,
} from './geometry.js';
import { plainPath } from './shape-recipe.js';
import type { StrokeFields } from './strokes.js';
import { frameRule, scaledRuns, scaledSpacing } from './text.js';
import { ancestors, isContainer, isFrameLike, isGroup, isSection, type TreeView } from './tree.js';
import type { PagePoint } from './types.js';

// Resize rules (M1 contract, section 4.4) and the group refit (section 4.2), as functions over a
// tree that can be written. `setFrames` on a container uses them; the tools' rotated handles and
// multi-selection resize (M1-U4) use the same functions.

/** A width and a height. */
export type Size = Readonly<{ width: number; height: number }>;

/** A tree whose nodes can be replaced, such as the edit draft. */
export interface WritableTree extends TreeView {
  set(node: NodeV8): void;
  /**
   * Marks a text node whose auto dimensions are refit after the tree edit (M6a contract, section
   * 6.3); a tree without it, such as an instance expansion (M7-T2), keeps the mapped frame.
   */
  markTextRefit?(id: string): void;
  /**
   * The edit draft's tree (V-34 contract, section 4.3): a resized auto-layout frame skips its
   * constraints, since the layout pass places its children (its absolute ones too, V78-P2).
   * Instance expansion leaves it unset.
   */
  readonly layoutAware?: boolean;
}

/**
 * Which axes of a map scale text sizes (M6a contract, section 6.3): both for a group, `map`
 * handles and an expansion; for a frame child, the axes whose constraint is `scale`.
 */
export type ScaleAxes = Readonly<{ x: boolean; y: boolean }>;

const BOTH_AXES: ScaleAxes = { x: true, y: true };

/**
 * An axis-aligned scale in a **scale space** whose axes are turned by `psi` against the current
 * space: a point with scale-space coordinates `q` maps to `t + s·(q − o)` per axis. A negative
 * scale flips that axis (`mapNode` mirrors the node about `o` first, then scales by `|s|`).
 */
export type ScaleMap = Readonly<{
  sx: number;
  sy: number;
  ox: number;
  oy: number;
  tx: number;
  ty: number;
  psi: number;
}>;

/** A scale by `(sx, sy)` about `origin` (default the space's origin), in unrotated axes. */
export function scaleAbout(sx: number, sy: number, origin: PagePoint = { x: 0, y: 0 }): ScaleMap {
  return { sx, sy, ox: origin.x, oy: origin.y, tx: origin.x, ty: origin.y, psi: 0 };
}

export function mapPoint(map: ScaleMap, x: number, y: number): PagePoint {
  const q = rotate(-map.psi, x, y);
  const mapped = { x: map.tx + map.sx * (q.x - map.ox), y: map.ty + map.sy * (q.y - map.oy) };
  return rotate(map.psi, mapped.x, mapped.y);
}

/** The same map expressed in the local space of a container placed by `frame` and `rotation`. */
export function conjugate(map: ScaleMap, frame: Frame, rotation: number): ScaleMap {
  const m = localTransform(frame, rotation);
  const delta = rotate(-map.psi, m[4], m[5]);
  return {
    sx: map.sx,
    sy: map.sy,
    ox: map.ox - delta.x,
    oy: map.oy - delta.y,
    tx: map.tx - delta.x,
    ty: map.ty - delta.y,
    psi: map.psi - rotation,
  };
}

/**
 * The approximation (MVP-Q3 (a)): the size of a node whose axes make the angle `theta` with the
 * scale space's axes. Exact for θ ∈ {0, π} and θ = ±π/2 (swapped scales); otherwise the width and
 * height scale by `hypot(sx·cos θ, sy·sin θ)` and `hypot(sx·sin θ, sy·cos θ)`.
 */
export function approximateSize(
  width: number,
  height: number,
  theta: number,
  sx: number,
  sy: number,
): { width: number; height: number } {
  const t = normalizeRotation(theta);
  if (t === 0 || t === Math.PI) return { width: width * sx, height: height * sy };
  if (Math.abs(t) === Math.PI / 2) return { width: width * sy, height: height * sx };
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  return {
    width: width * Math.hypot(sx * cos, sy * sin),
    height: height * Math.hypot(sx * sin, sy * cos),
  };
}

/**
 * The frame of a node of `frame` and `rotation` scaled by `(sx, sy)` in its own axes about the
 * point at fractions `(fx, fy)` of its box (the opposite handle), which stays in place in the
 * parent's space (section 4.4, rotated node, single selection). A negative scale flips the box
 * past the anchor; the returned frame has sizes at least 0, and the caller mirrors the node's
 * content (`mirrorContent`) on each flipped axis.
 */
export function resizeInOwnAxes(
  frame: Frame,
  rotation: number,
  fx: number,
  fy: number,
  sx: number,
  sy: number,
): Frame {
  const width = frame.width * sx;
  const height = frame.height * sy;
  if (rotation === 0) {
    const x = frame.x + fx * frame.width - fx * width;
    const y = frame.y + fy * frame.height - fy * height;
    return {
      x: width < 0 ? x + width : x,
      y: height < 0 ? y + height : y,
      width: Math.abs(width),
      height: Math.abs(height),
    };
  }
  const anchor = apply(localTransform(frame, rotation), fx * frame.width, fy * frame.height);
  const offset = rotate(rotation, (fx - 0.5) * width, (fy - 0.5) * height);
  return {
    x: anchor.x - offset.x - Math.abs(width) / 2,
    y: anchor.y - offset.y - Math.abs(height) / 2,
    width: Math.abs(width),
    height: Math.abs(height),
  };
}

/** V67-E1: `value` with its `flipX` toggled when `mx` and its `flipY` when `my`. */
function toggleFlip<T extends ContentFlip>(value: T, mx: boolean, my: boolean): T {
  const { flipX, flipY, ...rest } = value;
  return {
    ...rest,
    ...((flipX === true) !== mx ? { flipX: true } : {}),
    ...((flipY === true) !== my ? { flipY: true } : {}),
  } as T;
}

/** A paint mirrored in the unit box: a gradient's transform or an image's flips, a colour stays. */
export function mirrorPaint<P extends FillPaint>(paint: P, mx: boolean, my: boolean): P {
  if (!('kind' in paint)) return paint;
  if (paint.kind === 'image') return toggleFlip<FillPaint & ContentFlip>(paint, mx, my) as P;
  const [a, b, c, d, e, f] = paint.transform;
  return {
    ...paint,
    transform: [mx ? -a : a, my ? -b : b, mx ? -c : c, my ? -d : d, mx ? 1 - e : e, my ? 1 - f : f],
  };
}

/** Fills whose paints are mirrored in the unit box. */
export function mirrorFills(fills: readonly Fill[], mx: boolean, my: boolean): readonly Fill[] {
  return fills.map((fill) => ({ ...fill, paint: mirrorPaint(fill.paint, mx, my) }));
}

/** V167-E3: the own widths of a stroke's sides, swapped as the sides turn over. */
function mirrorSides({ top, right, bottom, left }: StrokeSides, mx: boolean, my: boolean) {
  const swapped = {
    top: my ? bottom : top,
    right: mx ? left : right,
    bottom: my ? top : bottom,
    left: mx ? right : left,
  };
  return Object.fromEntries(
    Object.entries(swapped).filter(([, width]) => width !== undefined),
  ) as StrokeSides;
}

/**
 * Strokes whose paints are mirrored in the unit box by `mx` and `my`, and whose sides turn over
 * by `sideX` and `sideY`: those are the flips themselves, also on an axis of size 0 (V167-E3).
 */
export function mirrorStrokes(
  { stroke, moreStrokes }: StrokeFields,
  mx: boolean,
  my: boolean,
  sideX: boolean,
  sideY: boolean,
): StrokeFields {
  const mirror = (value: Stroke): Stroke => ({
    ...value,
    color: mirrorPaint(value.color, mx, my),
    ...(value.sides === undefined ? {} : { sides: mirrorSides(value.sides, sideX, sideY) }),
  });
  return {
    stroke: stroke === null ? null : mirror(stroke),
    ...(moreStrokes === undefined ? {} : { moreStrokes: moreStrokes.map(mirror) }),
  };
}

function swapEnds(constraint: Constraint): Constraint {
  return constraint === 'start' ? 'end' : constraint === 'end' ? 'start' : constraint;
}

/** Corner radii `[tl, tr, br, bl]` swapped as their corners turn over. */
export function mirrorRadii(radii: CornerRadii, mx: boolean, my: boolean): CornerRadii {
  let [tl, tr, br, bl] = radii;
  if (mx) [tl, tr, br, bl] = [tr, tl, bl, br];
  if (my) [tl, tr, br, bl] = [bl, br, tr, tl];
  return [tl, tr, br, bl];
}

/** Unit-box points `[x0, y0, x1, y1, ...]` mirrored about the box's centre lines. */
function mirrorUnit(points: readonly number[], mx: boolean, my: boolean): number[] {
  return points.map((value, i) => ((i % 2 === 0 ? mx : my) ? 1 - value : value));
}

function sizeOf({ frame }: NodeV8): { width: number; height: number } {
  return { width: frame.width, height: frame.height };
}

/**
 * A frame child keeps its mirrored layout under later resizes: `start` and `end` swap on each
 * mirrored axis.
 */
function swapConstraints(tree: WritableTree, id: string, mx: boolean, my: boolean): void {
  const node = tree.node(id)!;
  const { horizontal, vertical } = node.constraints;
  const constraints = {
    horizontal: mx ? swapEnds(horizontal) : horizontal,
    vertical: my ? swapEnds(vertical) : vertical,
  };
  if (constraints.horizontal !== horizontal || constraints.vertical !== vertical) {
    tree.set({ ...node, constraints });
  }
}

/**
 * Mirrors child `id` of a symbol about the centre of the `width` by `height` box of a flipped
 * instance (V67-E4), as `mirrorContent` mirrors a frame's child.
 */
export function mirrorSymbolChild(
  tree: WritableTree,
  id: string,
  width: number,
  height: number,
  mx: boolean,
  my: boolean,
): void {
  reflectNode(tree, id, 0, { x: width / 2, y: height / 2 }, mx, my);
  swapConstraints(tree, id, mx, my);
}

/**
 * Mirrors the content of node `id` inside its own box along its own x axis (`mx`) and/or y axis
 * (`my`), keeping its frame and rotation: path and line points, corner radii and gradient paints
 * flip (a path's recipe with them, V131-E3), and a container's children are reflected about its
 * box's centre (`reflectNode`), a frame child's `start` and `end` constraints swapping on each
 * mirrored axis. A text and an instance toggle their `flipX` and `flipY` (V67-E1). Custom nodes
 * (data and paints) are not mirrored: they keep their own orientation; reflected as children they
 * move and take the reflected angle.
 */
export function mirrorContent(tree: WritableTree, id: string, mx: boolean, my: boolean): void {
  const node = tree.node(id);
  if (node === undefined || (!mx && !my)) return;
  if (isGroup(node) || isFrameLike(node)) {
    // V67-E4: an expansion has no layout pass, so the children of an auto-layout frame turn
    // over in their slots there, where the pass would put them back. An absolute child has no slot
    // (V78-P3).
    const slots =
      tree.layoutAware !== true && 'autoLayout' in node && node.autoLayout !== undefined;
    for (const child of node.children) {
      const placed = tree.node(child);
      if (placed === undefined) continue;
      const inSlot = slots && (placed as NodeSizing).layoutPosition !== 'absolute';
      const box = inSlot ? placed.frame : { x: 0, y: 0, ...sizeOf(node) };
      const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      reflectNode(tree, child, 0, centre, mx, my);
      if (inSlot) tree.set({ ...tree.node(child)!, frame: placed.frame });
      if (isFrameLike(node) && node.type !== 'symbolSet') swapConstraints(tree, child, mx, my);
    }
  }
  if (node.type === 'text' || node.type === 'instance') {
    tree.set(toggleFlip(node, mx, my));
    return;
  }
  // A custom node's geometry lives in its `data`, which is not mirrored, so its paints stay too.
  if (node.type === 'custom') return;
  // An axis of size 0 keeps its points and paints (V53-E3): mirroring them would show nothing.
  const px = mx && node.frame.width !== 0;
  const py = my && node.frame.height !== 0;
  let next: NodeV8 = node;
  if ('fills' in next && next.fills.length > 0) {
    next = { ...next, fills: mirrorFills(next.fills, px, py) };
  }
  if ('stroke' in next && next.stroke !== null) {
    // On a layer that is no box the sides have no effect and stay as they are (V167-S3).
    const boxed = next.type === 'rectangle' || isFrameLike(next);
    next = { ...next, ...mirrorStrokes(next, px, py, boxed && mx, boxed && my) };
  }
  if (next.type === 'path') {
    next = {
      ...next,
      path: { ...next.path, points: mirrorUnit(next.path.points, px, py) },
      // V131-E3: the mirrored points are those of the mirrored recipe.
      ...(next.shape === undefined ? {} : { shape: toggleFlip(next.shape, px, py) }),
    };
  } else if (next.type === 'line') {
    const [x0, y0, x1, y1] = mirrorUnit(next.points, px, py);
    next = { ...next, points: [x0!, y0!, x1!, y1!] };
  } else if (takesCorners(next) && next.cornerRadii !== undefined) {
    next = { ...next, cornerRadii: mirrorRadii(next.cornerRadii, mx, my) };
  }
  if (next !== node) tree.set(next);
}

/**
 * Reflects node `id` (in its parent's space) about the lines through `origin` of a scale space
 * turned by `psi`: across the line parallel to the scale-space y axis when `fx`, the one parallel
 * to its x axis when `fy`. The node's centre reflects and its size stays; one flipped axis turns
 * its angle to the scale space from θ to −θ and mirrors its content along the matching own axis
 * (`R·Rot(θ) = Rot(−θ)·R`); both axes keep the angle and mirror both own axes (a half turn).
 */
export function reflectNode(
  tree: WritableTree,
  id: string,
  psi: number,
  origin: PagePoint,
  fx: boolean,
  fy: boolean,
): void {
  const node = tree.node(id);
  if (node === undefined || (!fx && !fy)) return;
  const { width, height } = node.frame;
  let frame: Frame;
  if (psi === 0 && node.rotation === 0) {
    frame = {
      x: fx ? 2 * origin.x - node.frame.x - width : node.frame.x,
      y: fy ? 2 * origin.y - node.frame.y - height : node.frame.y,
      width,
      height,
    };
  } else {
    const q = rotate(-psi, node.frame.x + width / 2, node.frame.y + height / 2);
    const c = rotate(psi, fx ? 2 * origin.x - q.x : q.x, fy ? 2 * origin.y - q.y : q.y);
    frame = { x: c.x - width / 2, y: c.y - height / 2, width, height };
  }
  const one = fx !== fy;
  const rotation = one ? normalizeRotation(2 * psi - node.rotation) : node.rotation;
  tree.set({ ...node, frame, rotation });
  // A variant is only placed by its set's flip: its content (and so every instance of it) is not
  // mirrored (V-37 contract, section 2.1).
  if (node.type === 'symbol' && tree.node(node.parent)?.type === 'symbolSet') return;
  if (one) mirrorContent(tree, id, fx, fy);
  else mirrorContent(tree, id, true, true);
}

function isAligned(theta: number): boolean {
  return theta === 0 || theta === Math.PI || Math.abs(theta) === Math.PI / 2;
}

/** The points of a path or line in its parent's space, interleaved. */
function parentPoints(node: Extract<NodeV8, { type: 'path' | 'line' }>): number[] {
  const unit = node.type === 'path' ? node.path.points : node.points;
  const m = localTransform(node.frame, node.rotation);
  const out: number[] = [];
  for (let i = 0; i + 1 < unit.length; i += 2) {
    const p = apply(m, unit[i]! * node.frame.width, unit[i + 1]! * node.frame.height);
    out.push(p.x, p.y);
  }
  return out;
}

/**
 * Maps one node (in its parent's space) by `map`, top-down through its descendants (section 4.4,
 * group resize): a leaf keeps its rotation, its centre maps exactly and its size follows the
 * approximation; a path or line under a skewing map maps its points exactly and refits its frame
 * in its own axes, which ends its recipe (V131-E4); a frame or symbol maps like a leaf and its
 * children then follow its constraints (M7 contract, section 1.2); a group keeps its frame and its
 * children are mapped in turn (the caller refits it afterwards); a text node maps like a leaf and
 * its sizes and sizing mode follow `mapText` (M6a contract, section 6.3), with `axes` the axes that
 * scale sizes. The box of a section maps alone (`mapSection`).
 * A pure translation moves the node rigidly.
 */
export function mapNode(
  tree: WritableTree,
  id: string,
  map: ScaleMap,
  axes: ScaleAxes = BOTH_AXES,
): void {
  const section = tree.node(id);
  if (isSection(section)) {
    mapSection(tree, section, map);
    return;
  }
  if (map.sx < 0 || map.sy < 0) {
    // A flip: mirror about the map's origin, then scale by the magnitudes (s·(q − o) equals
    // |s|·(F(q) − o) with F the reflection about o).
    reflectNode(tree, id, map.psi, { x: map.ox, y: map.oy }, map.sx < 0, map.sy < 0);
    map = { ...map, sx: Math.abs(map.sx), sy: Math.abs(map.sy) };
  }
  const node = tree.node(id);
  if (node === undefined) return;
  if (map.sx === 1 && map.sy === 1) {
    const d = rotate(map.psi, map.tx - map.ox, map.ty - map.oy);
    if (d.x === 0 && d.y === 0) return;
    const frame =
      map.psi === 0 && node.rotation === 0
        ? {
            ...node.frame,
            x: map.tx + (node.frame.x - map.ox),
            y: map.ty + (node.frame.y - map.oy),
          }
        : { ...node.frame, x: node.frame.x + d.x, y: node.frame.y + d.y };
    tree.set({ ...node, frame });
    return;
  }
  if (isGroup(node)) {
    const inner = conjugate(map, node.frame, node.rotation);
    for (const child of node.children) mapNode(tree, child, inner);
    return;
  }
  const theta = normalizeRotation(node.rotation - map.psi);
  if (
    (node.type === 'path' || node.type === 'line') &&
    !isAligned(theta) &&
    map.sx !== map.sy &&
    // V131-E4: a path made from a recipe keeps its points in a proportional resize.
    !(node.type === 'path' && node.shape !== undefined && nearlyEqual(map.sx, map.sy))
  ) {
    const source = parentPoints(node);
    const mapped: number[] = [];
    for (let i = 0; i + 1 < source.length; i += 2) {
      const p = mapPoint(map, source[i]!, source[i + 1]!);
      mapped.push(p.x, p.y);
    }
    const { frame, unit } = fitPoints(mapped, node.rotation);
    if (node.type === 'path') {
      tree.set({ ...plainPath(node), frame, path: { ...node.path, points: unit } });
    } else {
      tree.set({ ...node, frame, points: [unit[0]!, unit[1]!, unit[2]!, unit[3]!] });
    }
    return;
  }
  const size = approximateSize(node.frame.width, node.frame.height, theta, map.sx, map.sy);
  let frame: Frame;
  if (map.psi === 0 && node.rotation === 0) {
    frame = {
      x: map.tx + map.sx * (node.frame.x - map.ox),
      y: map.ty + map.sy * (node.frame.y - map.oy),
      ...size,
    };
  } else {
    const centre = mapPoint(
      map,
      node.frame.x + node.frame.width / 2,
      node.frame.y + node.frame.height / 2,
    );
    frame = { x: centre.x - size.width / 2, y: centre.y - size.height / 2, ...size };
  }
  if (node.type === 'text') {
    mapText(tree, node, frame, theta, map, axes);
    return;
  }
  tree.set({ ...node, frame });
  if (isFrameLike(node)) applyConstraints(tree, id, node.frame.width, node.frame.height);
}

/**
 * V174-E6: a section's box goes to the box between its mapped corners, and its children keep their
 * places on the page. Nothing above a section turns, so the map's axes are its own.
 */
function mapSection(tree: WritableTree, section: SectionNode, map: ScaleMap): void {
  const { x, y, width, height } = section.frame;
  const a = mapPoint(map, x, y);
  const b = mapPoint(map, x + width, y + height);
  tree.set({
    ...section,
    frame: {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: width * Math.abs(map.sx),
      height: height * Math.abs(map.sy),
    },
  });
  holdChildren(tree, section.id, section.frame);
}

/**
 * V174-E6: moves the children of section `id`, whose box was `before`, so that they keep their
 * places on the page.
 */
export function holdChildren(tree: WritableTree, id: string, before: Frame): void {
  const section = tree.node(id);
  if (!isSection(section)) return;
  const dx = before.x - section.frame.x;
  const dy = before.y - section.frame.y;
  if (dx === 0 && dy === 0) return;
  for (const child of section.children) {
    const node = tree.node(child)!;
    tree.set({ ...node, frame: { ...node.frame, x: node.frame.x + dx, y: node.frame.y + dy } });
  }
}

/**
 * The relative tolerance of a uniform text scale (M6a contract, section 6.3, U3 review S2):
 * `|kx − ky| ≤ 1e-9 · max(|kx|, |ky|)`.
 */
export const UNIFORM_TOLERANCE = 1e-9;

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= UNIFORM_TOLERANCE * Math.max(Math.abs(a), Math.abs(b));
}

/**
 * A text node mapped to `frame` (M6a contract, section 6.3). With no scaling axis (a frame child
 * whose constraints are all `start`, `end`, `center` or `startEnd`), sizes stay and the
 * `setFrames` rule applies to the mapped frame. Otherwise sizes scale by `s = √(kx·ky)`, the
 * node's own-axis scale `(kx, ky)` taken from the map's factors on the scaling axes (1 on the
 * others): the factors themselves for a uniform map, else by the node's angle `theta` to the
 * map (swapped at ±π/2, else the ratios of `approximateSize`'s result to the old size, an axis
 * of old size 0 counting 1). A uniform scale (factors on two scaling axes equal within
 * `UNIFORM_TOLERANCE`, so a proportional resize stays uniform under binary64 noise) keeps the mode
 * and marks auto nodes for a refit; any other makes auto modes `fixed` with the mapped frame.
 */
function mapText(
  tree: WritableTree,
  node: TextNodeV8,
  frame: Frame,
  theta: number,
  map: ScaleMap,
  axes: ScaleAxes,
): void {
  if (!axes.x && !axes.y) {
    const rule = frameRule(node, frame);
    tree.set({ ...node, frame, sizing: rule.sizing });
    if (rule.refit) tree.markTextRefit?.(node.id);
    return;
  }
  const fx = axes.x ? map.sx : 1;
  const fy = axes.y ? map.sy : 1;
  const uniform = axes.x && axes.y && nearlyEqual(fx, fy);
  let s: number;
  if (uniform) {
    s = fx === fy ? fx : Math.sqrt(fx * fy);
  } else {
    let kx: number;
    let ky: number;
    if (theta === 0 || theta === Math.PI) {
      [kx, ky] = [fx, fy];
    } else if (Math.abs(theta) === Math.PI / 2) {
      [kx, ky] = [fy, fx];
    } else {
      const size = approximateSize(node.frame.width, node.frame.height, theta, fx, fy);
      kx = node.frame.width === 0 ? 1 : size.width / node.frame.width;
      ky = node.frame.height === 0 ? 1 : size.height / node.frame.height;
    }
    if (node.frame.width === 0) kx = 1;
    if (node.frame.height === 0) ky = 1;
    s = Math.sqrt(kx * ky);
  }
  const sizing = uniform ? node.sizing : 'fixed';
  tree.set({ ...scaledSpacing(node, s), frame, runs: scaledRuns(node.runs, s), sizing });
  if (sizing !== 'fixed') tree.markTextRefit?.(node.id);
}

/** The per-axis map of one constraint (section 4.4, frame resize). */
function axisMap(
  constraint: Constraint,
  start: number,
  size: number,
  before: number,
  after: number,
): { s: number; o: number; t: number } {
  switch (constraint) {
    case 'start':
      return { s: 1, o: 0, t: 0 };
    case 'end':
      return { s: 1, o: 0, t: after - before };
    case 'center':
      return { s: 1, o: 0, t: (after - before) / 2 };
    case 'startEnd': {
      // Both edge offsets kept; the stretched size clamps at 0, a size-0 child is not scaled.
      const stretched = Math.max(0, size + after - before);
      return { s: size > 0 ? stretched / size : 1, o: start, t: start };
    }
    case 'scale':
      return before === 0 ? { s: 1, o: 0, t: 0 } : { s: after / before, o: 0, t: 0 };
  }
}

/**
 * Applies each child's constraints for a frame or symbol resized from `before` to its current
 * size: per axis on the child's bounds in the frame's space, then the child maps as `mapNode`
 * does.
 */
export function applyConstraints(
  tree: WritableTree,
  frameId: string,
  beforeWidth: number,
  beforeHeight: number,
): void {
  const frame = tree.node(frameId);
  if (!isFrameLike(frame)) return;
  // A set applies no constraints: resizing one resizes no variant (V-37 contract, section 2.1).
  if (frame.type === 'symbolSet') return;
  if (tree.layoutAware === true && (frame as { autoLayout?: unknown }).autoLayout !== undefined) {
    return;
  }
  const { width, height } = frame.frame;
  if (width === beforeWidth && height === beforeHeight) return;
  const before = { width: beforeWidth, height: beforeHeight };
  for (const id of frame.children) constrainChild(tree, id, before, frame.frame);
}

/** Whether a map of `node` could change a size or a font size that a variable gives it (V147-S3). */
function holdsBoundSize(tree: TreeView, node: NodeV8): boolean {
  if (isGroup(node)) return node.children.some((id) => holdsBoundSize(tree, tree.node(id)!));
  const { width, height, fontSize } = node.bindings ?? {};
  return width !== undefined || height !== undefined || fontSize !== undefined;
}

/**
 * The constraints `child` follows (V147-S3): `startEnd` and `scale` act as `start` where they would
 * change a size that a variable gives the child, or a layer in it that a group carries along.
 */
function heldConstraints(tree: TreeView, child: NodeV8): NodeV8['constraints'] {
  const { constraints, bindings, rotation } = child;
  const { horizontal, vertical } = constraints;
  const sizes = (constraint: Constraint) => constraint === 'startEnd' || constraint === 'scale';
  if (!sizes(horizontal) && !sizes(vertical)) return constraints;
  if (child.type === 'text') {
    if (bindings?.fontSize === undefined) return constraints;
    const hold = (constraint: Constraint) => (constraint === 'scale' ? 'start' : constraint);
    return { horizontal: hold(horizontal), vertical: hold(vertical) };
  }
  let x: boolean;
  let y: boolean;
  if (isGroup(child)) x = y = holdsBoundSize(tree, child);
  else {
    x = bindings?.width !== undefined;
    y = bindings?.height !== undefined;
    // The parent's axes: the same at 0 and 180 degrees, both at any other angle.
    if (rotation !== 0 && Math.abs(rotation) !== Math.PI) x = y = x || y;
  }
  return {
    horizontal: x && sizes(horizontal) ? 'start' : horizontal,
    vertical: y && sizes(vertical) ? 'start' : vertical,
  };
}

/** Applies one child's constraints for a parent resized from `before` to `after`. */
export function constrainChild(tree: WritableTree, id: string, before: Size, after: Size): void {
  const child = tree.node(id);
  if (child === undefined) return;
  const b = rotatedBounds(child);
  const { horizontal, vertical } = heldConstraints(tree, child);
  const h = axisMap(horizontal, b.x, b.width, before.width, after.width);
  const v = axisMap(vertical, b.y, b.height, before.height, after.height);
  // Only `scale` axes scale a text child's sizes (M6a contract, section 6.3).
  const axes = { x: horizontal === 'scale', y: vertical === 'scale' };
  mapNode(tree, id, { sx: h.s, sy: v.s, ox: h.o, oy: v.o, tx: h.t, ty: v.t, psi: 0 }, axes);
}

/**
 * Applies the resize rules to the descendants of a container whose frame changed from `before`
 * to its current one: a group's children scale with it in its local space (an axis whose old
 * size is 0 is not scaled), a frame's or symbol's children follow their constraints. Position
 * and rotation alone move the subtree rigidly, which needs no change to the children.
 */
export function resizeContainer(tree: WritableTree, id: string, before: Frame): void {
  const node = tree.node(id);
  if (node === undefined) return;
  const { width, height } = node.frame;
  if (width === before.width && height === before.height) return;
  if (isFrameLike(node)) {
    applyConstraints(tree, id, before.width, before.height);
  } else if (isGroup(node)) {
    const sx = before.width === 0 ? 1 : width / before.width;
    const sy = before.height === 0 ? 1 : height / before.height;
    for (const child of node.children) mapNode(tree, child, scaleAbout(sx, sy));
  }
}

/**
 * Maps a node by a map given in page space (section 4.4, several nodes): the map is expressed in
 * the node's parent space through the parent chain, then applied as `mapNode` does.
 */
export function mapNodeInPageSpace(tree: WritableTree, id: string, map: ScaleMap): void {
  let local = map;
  for (const container of ancestors(tree, id).reverse()) {
    local = conjugate(local, container.frame, container.rotation);
  }
  mapNode(tree, id, local);
}

/** The bounds of the rotated frames of the children of `id` in its local space; null without any. */
export function boundsOfChildren(tree: TreeView, id: string): Frame | null {
  const node = tree.node(id);
  if (!isContainer(node)) return null;
  const children = node.children.map((child) => tree.node(child)!);
  return boundsOfPoints(children.flatMap((child) => corners(child.frame, child.rotation)));
}

/**
 * Refits a group or mask group to its children (section 4.2): the new frame is the bounds of the
 * children's rotated frames in its local space, placed so that no descendant moves on the page,
 * and the children shift by the bounds' origin. Returns whether anything changed.
 */
export function refitGroup(tree: WritableTree, id: string): boolean {
  if (!isGroup(tree.node(id))) return false;
  const bounds = boundsOfChildren(tree, id);
  return bounds !== null && refitContainer(tree, id, bounds);
}

/** `refitGroup` for a container of any type (V156-C5), with the bounds of its children. */
export function refitContainer(tree: WritableTree, id: string, b: Frame): boolean {
  const node = tree.node(id);
  if (!isContainer(node)) return false;
  const { x, y, width, height } = node.frame;
  if (b.x === 0 && b.y === 0 && b.width === width && b.height === height) return false;
  let origin: PagePoint;
  if (node.rotation === 0) origin = { x: x + b.x, y: y + b.y };
  else {
    // p + c − R·c + R·(bx, by) + R·c' − c', with c the old and c' the new half size.
    const v = rotate(node.rotation, b.x + b.width / 2 - width / 2, b.y + b.height / 2 - height / 2);
    origin = { x: x + width / 2 - b.width / 2 + v.x, y: y + height / 2 - b.height / 2 + v.y };
  }
  tree.set({ ...node, frame: { ...origin, width: b.width, height: b.height } });
  if (b.x !== 0 || b.y !== 0) {
    for (const id of node.children) {
      const child = tree.node(id)!;
      tree.set({
        ...child,
        frame: { ...child.frame, x: child.frame.x - b.x, y: child.frame.y - b.y },
      });
    }
  }
  return true;
}
