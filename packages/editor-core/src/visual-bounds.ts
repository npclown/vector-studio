import { nodeShowsSpread, spreadOf } from './shadow-spread.js';
import type {
  Arrow,
  DocumentV8,
  Frame,
  InstanceNodeV8,
  NodeV8,
  Stroke,
  StrokeAlign,
} from '@vector-studio/model';
import { equalPath, fittedPath } from './boolean-path.js';
import type { BooleanResults } from './boolean-result.js';
import { ExpansionCache, sourceAppearance, type Expansion } from './expansion.js';
import { apply, boundsOfPoints, localTransform } from './geometry.js';
import { shownRoot } from './shown-modes.js';
import { effectiveStrokeAlign, outerWidth } from './stroke-align.js';
import { headPoint, headVertices, isFilledKind, shownHeads, type Head } from './path-ends.js';
import { isOpen } from './tree.js';
import { sideReach, widerSides } from './stroke-band.js';
import { drawnStrokes, layerStrokes, nodeStrokes, withStrokes } from './strokes.js';
import type { PagePoint } from './types.js';

// M7 contract, section 5.1 (M7-U6 hands-on check, 2026-10-30): the visual bounds of a node in its
// parent's space, which a `createSymbol` wrap takes as the new source's frame so that its clip
// does not cut strokes or arrowheads off. They are conservative for the geometric stroke (the
// renderer's anti-aliasing fringe, about half a device pixel past an edge, is not included) and
// never smaller than the node's rotated frame (the geometric bounds `groupNodes` keeps).
// editor-core cannot import renderer-core, so the path rule repeats the renderer's stroke
// culling bound (`getPathLocalStrokeBounds`, B2 stroke contract, section 9.7): the points' box
// grown by w/2 · max(1, miterLimit for a miter join, 1.5 for a square cap).

/** 2^24, the renderer's miter-ratio cap of the same bound. */
const MITER_CAP = 2 ** 24;

/** An axis-aligned box in a node's unrotated frame, in its parent's coordinates. */
type Box = { minX: number; minY: number; maxX: number; maxY: number };

function boxOf(frame: Frame): Box {
  return {
    minX: frame.x,
    minY: frame.y,
    maxX: frame.x + frame.width,
    maxY: frame.y + frame.height,
  };
}

function grow(box: Box, by: number): Box {
  return { minX: box.minX - by, minY: box.minY - by, maxX: box.maxX + by, maxY: box.maxY + by };
}

function union(a: Box, b: Box): Box {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

function include(box: Box, p: PagePoint, by = 0): Box {
  return union(box, { minX: p.x - by, minY: p.y - by, maxX: p.x + by, maxY: p.y + by });
}

/** V168-E4: `box` with a head: a disc by its box, a `line` head's points grown as its stroke's. */
function withHead(box: Box, head: Head, stroke: Stroke): Box {
  if (head.kind === 'circle') return include(box, headPoint(head, -2 * head.w, 0), 2 * head.w);
  const by = head.kind === 'line' ? strokeGrowth(stroke, undefined) : 0;
  return headVertices(head).reduce((all, p) => include(all, p, by), box);
}

/** The path rule above, in the node's unrotated frame. */
function pathBox(node: Extract<NodeV8, { type: 'path' }>): Box {
  const { frame, stroke } = node;
  let box = boxOf(frame);
  const points = node.path.points;
  for (let i = 0; i + 1 < points.length; i += 2) {
    box = include(box, {
      x: frame.x + points[i]! * frame.width,
      y: frame.y + points[i + 1]! * frame.height,
    });
  }
  if (stroke === null || !(stroke.width > 0) || points.length === 0) return box;
  box = grow(box, strokeGrowth(stroke, effectiveStrokeAlign(stroke, node.path.verbs)));
  // V168-E4: and the heads it shows.
  for (const head of shownHeads(node, stroke)) {
    box = withHead(
      box,
      { ...head, tip: { x: frame.x + head.tip.x, y: frame.y + head.tip.y } },
      stroke,
    );
  }
  return box;
}

/**
 * The renderer's growth of a stroked outline's point box: w/2 · k (see above), with w the
 * `outerWidth` of a stroke on side `align` (V71-G2).
 */
export function strokeGrowth(
  stroke: Pick<Stroke, 'width' | 'cap' | 'join' | 'miterLimit'>,
  align: StrokeAlign | undefined,
): number {
  const k = Math.max(
    1,
    stroke.join === 'miter' ? Math.min(stroke.miterLimit, MITER_CAP) : 1,
    stroke.cap === 'square' ? 1.5 : 1,
  );
  return (outerWidth(stroke.width, align) / 2) * k;
}

/**
 * A line in its unrotated frame, with the projector's geometry (`lineContent`, M1 section 5).
 * A head has its tip T at the end and its base corners at T − 4w·u ± 2w·n.
 * - No head: one stroked segment, bounded exactly: the shaft w wide (w/2 each side of the axis),
 *   a square cap's corners w/2 beyond the end, a round cap's circle of radius w/2.
 * - `line` heads and no filled one (stroke mode): the renderer strokes the open polyline
 *   corner → tip → corner with the line's cap and join, so the outline's points (the ends and
 *   each head's corners) take the path rule, w/2 · max(1, miter limit, 1.5 for a square cap),
 *   which covers the miter at the tip and the diagonal caps at the corners.
 * - A `triangle` end (fill mode): one filled outline, the shaft and caps as above, triangle heads
 *   exactly, a `line` head as two w-wide bars (so its points grow by w/2).
 * - Another filled head (V168-G5): its points, or a disc's box.
 */
function lineBox(node: Extract<NodeV8, { type: 'line' }>): Box {
  const { frame, stroke } = node;
  const [x0, y0, x1, y1] = node.points;
  const p0 = { x: frame.x + x0 * frame.width, y: frame.y + y0 * frame.height };
  const p1 = { x: frame.x + x1 * frame.width, y: frame.y + y1 * frame.height };
  let box = include(include(boxOf(frame), p0), p1);
  const w = stroke?.width ?? 0;
  const length = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  if (stroke === null || !(w > 0)) return box;
  if (length === 0) return grow(box, stroke.cap === 'butt' ? 0 : (w / 2) * Math.SQRT2);
  const d = { x: (p1.x - p0.x) / length, y: (p1.y - p0.y) / length };
  const n = { x: -d.y, y: d.x };
  const at = (p: PagePoint, u: PagePoint, s: number, t: number) => ({
    x: p.x + s * u.x + t * n.x,
    y: p.y + s * u.y + t * n.y,
  });
  const ends: [Arrow, PagePoint, PagePoint][] = [
    [node.startArrow, p0, { x: -d.x, y: -d.y }],
    [node.endArrow, p1, d],
  ];
  if (ends.some(([arrow]) => arrow === 'line') && ends.every(([arrow]) => !isFilledKind(arrow))) {
    let outline = include(box, p0);
    for (const [arrow, tip, u] of ends) {
      if (arrow !== 'line') continue;
      outline = include(outline, at(tip, u, -4 * w, 2 * w));
      outline = include(outline, at(tip, u, -4 * w, -2 * w));
    }
    return grow(outline, strokeGrowth(stroke, undefined));
  }
  for (const [arrow, tip, u] of ends) {
    if (isFilledKind(arrow) && arrow !== 'triangle') {
      box = withHead(box, { kind: arrow, tip, out: u, w }, stroke);
      continue;
    }
    // The shaft's corners at this end: a square cap moves them w/2 outward at every end but a
    // triangle's base, a `line` head's tip included (M4-U2 review, N5).
    const out = arrow !== 'triangle' && stroke.cap === 'square' ? w / 2 : 0;
    box = include(box, at(tip, u, out, w / 2));
    box = include(box, at(tip, u, out, -w / 2));
    if (arrow === 'none' && stroke.cap === 'round') box = include(box, tip, w / 2);
    if (arrow === 'none') continue;
    const bar = arrow === 'line' ? w / 2 : 0;
    box = include(box, tip, bar);
    box = include(box, at(tip, u, -4 * w, 2 * w), bar);
    box = include(box, at(tip, u, -4 * w, -2 * w), bar);
  }
  return box;
}

/** How far a rectangular border reaches out of its frame (V71-G2). */
function borderGrowth(stroke: Stroke): number {
  return outerWidth(stroke.width, effectiveStrokeAlign(stroke, null)) / 2;
}

/**
 * V167-E5: `box` grown on each side by the largest outset there of `strokes`, the borders of a box
 * as it draws them.
 */
function withBorders(box: Box, strokes: readonly Stroke[]): Box {
  const even = Math.max(0, ...strokes.filter(({ sides }) => sides === undefined).map(borderGrowth));
  const { top, right, bottom, left } = strokes
    .filter(({ sides }) => sides !== undefined)
    .map((stroke) => sideReach(stroke).outset)
    .reduce(widerSides, { top: even, right: even, bottom: even, left: even });
  return {
    minX: box.minX - left,
    minY: box.minY - top,
    maxX: box.maxX + right,
    maxY: box.maxY + bottom,
  };
}

/** Where a node's children are looked up: the document, or the expansion of an instance. */
type Scope = Readonly<{
  document: DocumentV8;
  nodeAt(id: string): NodeV8 | undefined;
  /** The content of an instance there (V122-X1), or undefined when it is invalid. */
  contentAt(id: string): Expansion | undefined;
  /** The component of an instance there as the instance shows its root (V138-B-X2). */
  sourceOf(instance: InstanceNodeV8): NodeV8 | undefined;
  /** The editor's boolean results; without them a boolean counts its frame (V129-R4). */
  results: BooleanResults | undefined;
  /** An export (V129-B2): a child boolean without an `ok` result, which draws nothing, is left out. */
  drawnOnly: boolean;
}>;

/**
 * `box` with the visual bounds of `children`, which are in the local space of the container at
 * `frame` (origin at its top-left); hidden ones count only with `hidden`.
 */
function withChildren(
  scope: Scope,
  box: Box,
  frame: Frame,
  children: readonly string[],
  hidden: boolean,
): Box {
  for (const id of children) {
    const child = scope.nodeAt(id);
    if (child === undefined || (!hidden && !child.visible)) continue;
    if (
      scope.drawnOnly &&
      child.type === 'boolean' &&
      scope.results?.result(child, scope.nodeAt).state !== 'ok'
    ) {
      continue;
    }
    const b = boundsIn(scope, child);
    box = union(box, {
      minX: frame.x + b.x,
      minY: frame.y + b.y,
      maxX: frame.x + b.x + b.width,
      maxY: frame.y + b.y + b.height,
    });
  }
  return box;
}

/** A node's visual box in its own unrotated frame (coordinates of its parent's space). */
function ownBox(scope: Scope, node: NodeV8): Box {
  // V86-E3: the box over every stroke. An open frame's content (V84-R3) is measured once below.
  const strokes = layerStrokes(node);
  if (strokes.length > 1 && !('children' in node)) {
    return strokes
      .map((stroke) => ownBox(scope, withStrokes(node, [stroke]) as NodeV8))
      .reduce(union);
  }
  const { document } = scope;
  switch (node.type) {
    case 'rectangle':
    case 'ellipse': {
      // A dash end on a curve (an ellipse, a rounded corner) turns a square cap's corner up to
      // w/2·√2 from the outline (M4-U2 review, S1); otherwise the stroke reaches w/2 past the
      // box, a sharp corner's miter tip included.
      const [stroke] = strokes;
      if (stroke === undefined) return boxOf(node.frame);
      if (stroke.sides !== undefined) return withBorders(boxOf(node.frame), strokes);
      const square = stroke.dash !== null && stroke.cap === 'square';
      return grow(boxOf(node.frame), borderGrowth(stroke) * (square ? Math.SQRT2 : 1));
    }
    case 'path':
      return pathBox(node);
    case 'line':
      return lineBox(node);
    case 'frame':
    case 'symbol':
    case 'symbolSet': {
      // Content is clipped to the frame unless it is open (V84-R3); a border follows its edge.
      const box = withBorders(boxOf(node.frame), strokes);
      return isOpen(node) ? withChildren(scope, box, node.frame, node.children, false) : box;
    }
    case 'section':
      // V174-D4: as a group, of its own box with its strokes and of its children.
      return withChildren(
        scope,
        withBorders(boxOf(node.frame), strokes),
        node.frame,
        node.children,
        true,
      );
    case 'instance': {
      const source = scope.sourceOf(node);
      const drawn = source?.type === 'symbol' ? nodeStrokes(sourceAppearance(node, source)) : [];
      const box = withBorders(boxOf(node.frame), drawnStrokes(drawn, 'symbol'));
      if (!isOpen(source)) return box;
      const expansion = scope.contentAt(node.id);
      if (expansion === undefined) return box;
      const { nodes, nested, children } = expansion;
      const inside: Scope = {
        ...scope,
        nodeAt: (id) => nodes.get(id),
        contentAt: (id) => nested.get(id),
        sourceOf: ({ id, symbol }) => nested.get(id)?.root ?? document.nodes[symbol],
      };
      return withChildren(inside, box, node.frame, children, false);
    }
    case 'group':
    case 'maskGroup': {
      // Children are in the container's local space (origin at its frame's top-left); a mask
      // group is bounded by all its children, which contain what its mask lets through.
      return withChildren(scope, boxOf(node.frame), node.frame, node.children, true);
    }
    case 'custom':
      // The extension's outline is assumed to stay inside the frame (its geometry is not known
      // here); the projector strokes it as a path, so a stroke grows the frame by the path rule.
      // The outline may be open, where an inside stroke draws centred (V71-S3).
      return node.stroke === null || !(node.stroke.width > 0)
        ? boxOf(node.frame)
        : grow(
            boxOf(node.frame),
            strokeGrowth(node.stroke, node.stroke.align === 'outside' ? 'outside' : undefined),
          );
    default:
      // Text draws inside its frame here.
      return boxOf(node.frame);
  }
}

/**
 * E41 contract, section 5.5: the reach of a node's visible effects past its box in local units,
 * `1.5 × radius_blur + maxᵢ(1.5 × radiusᵢ + |offsetᵢ|)` with `|offset|` the larger of
 * `|offsetX|` and `|offsetY|` (the box grows by the same amount on every side). An instance
 * without effects of its own draws with its symbol's (E41-S10).
 */
function effectMargin(document: DocumentV8, node: NodeV8): number {
  let effects = node.effects;
  if (node.type === 'instance' && effects.length === 0) {
    effects = document.nodes[node.symbol]?.effects ?? [];
  }
  let blur = 0;
  let shadow = 0;
  const shows = nodeShowsSpread(document, node);
  for (const effect of effects) {
    if (!effect.visible) continue;
    if (effect.kind === 'layerBlur') blur = 1.5 * effect.radius;
    else if (effect.kind === 'dropShadow') {
      // Inner shadows and background blur draw inside the node (V-36 contract, section 6).
      const offset = Math.max(Math.abs(effect.offsetX), Math.abs(effect.offsetY));
      // V109-R8: a positive spread reaches farther on a layer that shows it.
      const spread = shows ? Math.max(0, spreadOf(effect)) : 0;
      shadow = Math.max(shadow, 1.5 * effect.radius + offset + spread);
    }
  }
  return blur + shadow;
}

/**
 * The visual bounds of `node` in its parent's space: its own visual box, grown by its effects'
 * reach (E41 section 5.5), turned by its rotation about its frame's centre. Contains
 * `rotatedBounds(node)`. The content of an open instance is read through `expansions` (V84-R3),
 * and a boolean's result through `results` (V129-B2; without them its frame counts).
 */
export function visualBounds(
  document: DocumentV8,
  node: NodeV8,
  expansions: ExpansionCache = new ExpansionCache(),
  results?: BooleanResults,
): Frame {
  return boundsIn(documentScope(document, expansions, results), node);
}

/**
 * V129-B2: `visualBounds` for the bounds of an export, where a boolean that is itself exported
 * counts its fitted path's, and one without an `ok` result in open content counts nothing.
 */
export function exportBounds(
  document: DocumentV8,
  node: NodeV8,
  expansions: ExpansionCache,
  results: BooleanResults,
): Frame {
  const scope = { ...documentScope(document, expansions, results), drawnOnly: true };
  if (node.type !== 'boolean') return boundsIn(scope, node);
  const outcome = results.result(node, scope.nodeAt);
  return boundsIn(scope, outcome.state === 'ok' ? fittedPath(node, outcome) : node);
}

function documentScope(
  document: DocumentV8,
  expansions: ExpansionCache,
  results: BooleanResults | undefined,
): Scope {
  const contentAt = (id: string) => {
    const result = expansions.expand(document, id);
    return result?.ok === true ? result.expansion : undefined;
  };
  return {
    document,
    nodeAt: (id) => document.nodes[id],
    contentAt,
    sourceOf: (instance) => shownRoot(document, instance),
    results,
    drawnOnly: false,
  };
}

function boundsIn(scope: Scope, node: NodeV8): Frame {
  if (node.type === 'boolean') {
    // V129-B2: its equal path's, or without an `ok` result its frame's with its effects.
    const outcome = scope.results?.result(node, scope.nodeAt);
    const path = outcome === undefined ? null : equalPath(node, outcome);
    if (path !== null) return boundsIn(scope, path);
  }
  const box = grow(ownBox(scope, node), effectMargin(scope.document, node));
  if (node.rotation === 0) {
    return { x: box.minX, y: box.minY, width: box.maxX - box.minX, height: box.maxY - box.minY };
  }
  // Into the frame's local space, then through the node's local transform.
  const m = localTransform(node.frame, node.rotation);
  const { x, y } = node.frame;
  return boundsOfPoints([
    apply(m, box.minX - x, box.minY - y),
    apply(m, box.maxX - x, box.minY - y),
    apply(m, box.maxX - x, box.maxY - y),
    apply(m, box.minX - x, box.maxY - y),
  ])!;
}
