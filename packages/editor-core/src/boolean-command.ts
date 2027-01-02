import type {
  BooleanNode,
  DocumentV8,
  Fill,
  FillPaint,
  NodeV8,
  PathVerb,
  Stroke,
} from '@vector-studio/model';
import type { BooleanOp, BPoint, BSegment } from './boolean/index.js';
import { fail, type Failure } from './draft.js';
import { nodeOf, uniqueIds, type CustomRules, misplacedSection } from './edit-support.js';
import { nodeFills, paintFill } from './fills.js';
import { apply, IDENTITY, localTransform, multiply, type Matrix } from './geometry.js';
import { boxOutline } from './box-outline.js';
import { clampedRadii, ellipseOutline } from './projector.js';
import { hasWidth, layerStrokes, nodeStrokes, strokeFields } from './strokes.js';
import { childrenOf, documentTree, subtree, unfitSource } from './tree.js';
import type { DocumentCommand } from './types.js';

// E41 contract (docs/plans/d9-e41-boolean-effects-contract.md), section 2, as V-129
// (docs/plans/viz-v129-editable-booleans-contract.md, V129-E1) changes it: `booleanNodes` checks
// its inputs here and wraps them in a `boolean` node; the outlines feed the results (V129-R1).
// V-175 (docs/plans/viz-v175-boolean-sources-contract.md, V175-E1, P1) adds lines and groups.

export const BOOLEAN_OPS: readonly BooleanOp[] = ['union', 'subtract', 'intersect', 'exclude'];

type Outline = Readonly<{ verbs: readonly string[]; points: readonly number[] }>;

/**
 * The node-local outline of a boolean input (section 2.1), or null when the node is not one: a
 * rectangle with clamped radii, an ellipse, a path scaled from its unit box, or a custom node
 * with a path projection. The fill rule is the node's own.
 */
export function inputOutline(
  node: NodeV8,
  custom: Pick<CustomRules, 'geometry'>,
): (Outline & { fillRule: 'nonzero' | 'evenodd' }) | null {
  const { width, height } = node.frame;
  switch (node.type) {
    case 'rectangle':
      return boxOutline(
        width,
        height,
        clampedRadii(node.cornerRadii, width, height),
        node.cornerSmoothing ?? 0,
      );
    case 'ellipse':
      return ellipseOutline(width, height);
    case 'path':
      return {
        verbs: node.path.verbs,
        points: node.path.points.map((value, i) => value * (i % 2 === 0 ? width : height)),
        fillRule: node.path.fillRule,
      };
    case 'custom': {
      const geometry = custom.geometry?.(node) ?? null;
      return geometry === null ? null : geometry;
    }
    default:
      return null;
  }
}

/**
 * Closed contours of `outline` under `m` (node-local to parent space, applied to every control
 * point). Open subpaths close with a line; exactly degenerate segments are left out.
 */
export function outlineContours(outline: Outline, m: Matrix): BSegment[][] {
  const contours: BSegment[][] = [];
  let contour: BSegment[] = [];
  let start: BPoint | null = null;
  let at: BPoint | null = null;
  let next = 0;
  const point = (): BPoint => {
    const p = apply(m, outline.points[next]!, outline.points[next + 1]!);
    next += 2;
    return p;
  };
  const same = (a: BPoint, b: BPoint) => a.x === b.x && a.y === b.y;
  const end = () => {
    if (start !== null && at !== null && !same(at, start)) {
      contour.push({ kind: 'line', p0: at, p1: start });
    }
    if (contour.length > 0) contours.push(contour);
    contour = [];
    start = null;
    at = null;
  };
  for (const verb of outline.verbs) {
    if (verb === 'move') {
      end();
      start = point();
      at = start;
    } else if (verb === 'line') {
      const p1 = point();
      if (!same(at!, p1)) contour.push({ kind: 'line', p0: at!, p1 });
      at = p1;
    } else if (verb === 'cubic') {
      const c1 = point();
      const c2 = point();
      const p1 = point();
      if (!(same(at!, c1) && same(c1, c2) && same(c2, p1))) {
        contour.push({ kind: 'cubic', p0: at!, c1, c2, p1 });
      }
      at = p1;
    } else {
      end();
    }
  }
  end();
  return contours;
}

/**
 * Engine contours (closed, each ending where it starts) as path verbs and parent-space points.
 * A closing line is left implicit, as the M3 serializer writes it; a closing cubic is written.
 */
export function contoursPath(contours: readonly (readonly BSegment[])[]): {
  verbs: PathVerb[];
  points: number[];
} {
  const verbs: PathVerb[] = [];
  const points: number[] = [];
  for (const contour of contours) {
    const first = contour[0]!;
    verbs.push('move');
    points.push(first.p0.x, first.p0.y);
    contour.forEach((segment, i) => {
      const last = i === contour.length - 1;
      if (segment.kind === 'line') {
        if (last && segment.p1.x === first.p0.x && segment.p1.y === first.p0.y) return;
        verbs.push('line');
        points.push(segment.p1.x, segment.p1.y);
      } else {
        verbs.push('cubic');
        points.push(segment.c1.x, segment.c1.y, segment.c2.x, segment.c2.y);
        points.push(segment.p1.x, segment.p1.y);
      }
    });
    verbs.push('close');
  }
  return { verbs, points };
}

type Box = Readonly<{ frame: NodeV8['frame']; rotation: number }>;

/**
 * A node's unit box to its parent's space: the frame transform after a scale by the size. With
 * `flat`, a side of 0 counts as 1, as the projector counts it (`composePaint`).
 */
function unitBox(node: Box, flat = false): Matrix {
  const { width, height } = node.frame;
  const [x, y] = flat ? [width || 1, height || 1] : [width, height];
  return multiply(localTransform(node.frame, node.rotation), [x, 0, 0, y, 0, 0]);
}

function inverse(m: Matrix): Matrix | null {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (det === 0 || !Number.isFinite(det)) return null;
  const inv: Matrix = [
    d / det,
    -b / det,
    -c / det,
    a / det,
    (c * f - d * e) / det,
    (b * e - a * f) / det,
  ];
  return inv.every(Number.isFinite) ? inv : null;
}

/**
 * E41-B2: `paint` of a node with unit-box map `from`, re-mapped so that it paints the same parent
 * (and page) pixels in the unit box `to`. A colour is unchanged. A gradient whose new transform
 * is not invertible (a zero-size input, which paints no area) keeps its own.
 */
export function remapPaint<P extends FillPaint>(paint: P, from: Matrix, to: Matrix): P {
  // V32-M6: an image paint is kept; its scale mode re-fits the result's box.
  if (!('kind' in paint) || paint.kind === 'image') return paint;
  const back = inverse(to);
  if (back === null) return paint;
  const transform = multiply(back, multiply(from, paint.transform));
  if (inverse(transform) === null) return paint;
  return {
    ...paint,
    transform: transform.map((v) => (v === 0 ? 0 : v)) as unknown as Matrix,
  };
}

/**
 * The inputs of `booleanNodes` in paint order, bottom first, or the failure that refuses the
 * command (E41 contract, section 2.1, with V129-E1's `boolean` inputs).
 */
export function booleanInputs(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'booleanNodes' }>,
  custom: Pick<CustomRules, 'geometry'>,
): Failure | Readonly<{ ok: true; owner: string; ids: readonly string[] }> {
  const ids = uniqueIds(command.ids);
  if (ids === null) return fail('editor.invalid-command', '/ids');
  if (!BOOLEAN_OPS.includes(command.op)) return fail('editor.invalid-command', '/op');
  if (ids.some((id) => nodeOf(document, id) === undefined)) return fail('editor.unknown-node');
  if (ids.length < 2) return fail('editor.boolean-unsupported');
  const owner = document.nodes[ids[0]!]!.parent;
  if (ids.some((id) => document.nodes[id]!.parent !== owner)) {
    return fail('editor.boolean-unsupported');
  }
  const parent = nodeOf(document, owner);
  // A boolean never sits directly in a set (V-37 contract, section 2.1).
  if (parent?.type === 'symbolSet') return fail('editor.invalid-parent', '/parent');
  if (parent?.type === 'maskGroup' && ids.includes(parent.children[0]!)) {
    return fail('editor.boolean-unsupported');
  }
  const misplaced = misplacedSection(document, ids);
  if (misplaced !== null) return misplaced;
  // V175-E1: by type, a group by everything in it, visible or not. A rectangle, ellipse or path
  // always has an outline, which is not built here: the studio asks at every change (V175-L1).
  const tree = documentTree(document);
  const qualifies = (node: NodeV8) =>
    node.visible &&
    (node.type === 'custom'
      ? inputOutline(node, custom) !== null
      : unfitSource(tree, node.id) === undefined);
  if (!ids.every((id) => qualifies(document.nodes[id]!))) {
    return fail('editor.boolean-unsupported');
  }
  return { ok: true, owner, ids };
}

/**
 * V175-L1: whether `booleanNodes` takes `ids`, by the document alone: a custom node counts as one
 * with an outline, which only the editor's extensions can tell.
 */
export function canCombine(document: DocumentV8, ids: readonly string[]): boolean {
  const outline = { verbs: [], points: [], fillRule: 'nonzero' } as const;
  return booleanInputs(
    document,
    { type: 'booleanNodes', ids, op: 'union' },
    { geometry: () => outline },
  ).ok;
}

/**
 * V175-L3: whether the layers `ids` may lie in a boolean, or in a group in one: every one exists, and
 * it and everything in it, visible or not, is of a source type. `moveNodes` into one asks the same.
 */
export function canLieInBoolean(document: DocumentV8, ids: readonly string[]): boolean {
  const tree = documentTree(document);
  return ids.every((id) => tree.node(id) !== undefined && unfitSource(tree, id) === undefined);
}

/**
 * V175-P1: the node whose paints a new boolean takes, its parent's place above the inputs, and
 * whether a side of 0 counts as 1 when they are re-mapped. It does not for a bottom input that
 * could be one before V-175, whose boolean stays as E41-B2 made it.
 */
export type PaintDonor = Readonly<{ node: NodeV8; above: Matrix; flat: boolean }>;

/**
 * V175-P1: the first visible node in paint order among the inputs `ids` of `owner` and the nodes in
 * their groups that has paints to give: a shape with an outline, a boolean, or a line with a stroke
 * that draws. Null without one.
 */
export function paintDonor(
  document: DocumentV8,
  owner: string,
  ids: readonly string[],
  custom: Pick<CustomRules, 'geometry'>,
): PaintDonor | null {
  const tree = documentTree(document);
  const inputs = childrenOf(tree, owner).filter((id) => ids.includes(id));
  const isNew = (id: string) => ['line', 'group'].includes(document.nodes[id]!.type);
  const find = (children: readonly string[], above: Matrix): PaintDonor | null => {
    for (const id of children) {
      const node = document.nodes[id]!;
      if (!node.visible) continue;
      if (node.type === 'group') {
        const inside = multiply(above, localTransform(node.frame, node.rotation));
        const found = find(node.children, inside);
        if (found !== null) return found;
      } else if (
        node.type === 'line'
          ? layerStrokes(node).some(hasWidth)
          : node.type === 'boolean' || inputOutline(node, custom) !== null
      ) {
        return { node, above, flat: id !== inputs[0] || subtree(tree, id).some(isNew) };
      }
    }
    return null;
  };
  return find(inputs, IDENTITY);
}

/** The name a boolean gets from its operation (V129-E1), which follows a change of it (E2). */
export const BOOLEAN_NAMES: Readonly<Record<BooleanOp, string>> = {
  union: 'Union',
  subtract: 'Subtract',
  intersect: 'Intersect',
  exclude: 'Exclude',
};

/** V175-P1: the fill of a boolean whose inputs give no paint. */
const NO_DONOR: Fill = paintFill({ r: 0.85, g: 0.85, b: 0.85, a: 1 });

/**
 * V129-E1, V175-P1: the new boolean around `children`, with the constraints, the bindings and all
 * style but the paints of `base`, the bottom input. The paints are those of `donor`, a line's as
 * fills, and keep the pixels they cover (E41-B2); without a donor the boolean is light grey.
 */
export function booleanContainer(
  op: BooleanOp,
  base: NodeV8,
  donor: PaintDonor | null,
  place: Pick<BooleanNode, 'id' | 'parent' | 'frame' | 'children'>,
): BooleanNode {
  const given = donor?.node;
  const line = given?.type === 'line';
  const flat = donor?.flat;
  const paint = repaintBetween(
    donor === null ? IDENTITY : multiply(donor.above, unitBox(donor.node, flat)),
    unitBox({ frame: place.frame, rotation: 0 }, flat),
  );
  let fills: readonly Fill[] = [NO_DONOR];
  let strokes: readonly Stroke[] = [];
  if (line) {
    const drawn = layerStrokes(given).filter(hasWidth);
    fills = drawn.map(({ color }) => paint.fill(paintFill(color)));
  } else if (given !== undefined) {
    fills = nodeFills(given).map(paint.fill);
    strokes = nodeStrokes(given).map(paint.stroke);
  }
  // V147: the bottom input keeps the variable that hides it; the boolean is shown.
  const { visible: _visible, ...kept } = base.bindings ?? {};
  void _visible;
  const bindings: Record<string, unknown> = { ...kept };
  if (line || given !== base) {
    for (const key of ['fill', 'stroke', 'strokeWidth'] as const) {
      delete bindings[key];
      const ref = line ? undefined : given?.bindings?.[key];
      if (ref !== undefined) bindings[key] = ref;
    }
  }
  return {
    ...place,
    name: BOOLEAN_NAMES[op],
    type: 'boolean',
    op,
    rotation: 0,
    constraints: base.constraints,
    opacity: base.opacity,
    visible: true,
    effects: base.effects,
    fills,
    ...strokeFields(strokes),
    // V35-C4.
    blendMode: base.blendMode === 'passThrough' ? 'normal' : base.blendMode,
    // V39-E4: the bindings too; the draft drops those that no longer hold.
    ...(Object.keys(bindings).length === 0 ? {} : { bindings }),
  };
}

type Repaint = Readonly<{ fill(fill: Fill): Fill; stroke(stroke: Stroke): Stroke }>;

/** E41-B2: fills and strokes of a node placed as `from`, painting the same pixels on `to`. */
export function repaint(from: Box, to: Box): Repaint {
  // The result of level lines has a flat frame (V175-N1).
  return repaintBetween(unitBox(from, true), unitBox(to));
}

function repaintBetween(source: Matrix, target: Matrix): Repaint {
  return {
    fill: (fill) => ({ ...fill, paint: remapPaint(fill.paint, source, target) }),
    stroke: (stroke) => ({ ...stroke, color: remapPaint(stroke.color, source, target) }),
  };
}
