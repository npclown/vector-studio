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
import { nodeFills } from './fills.js';
import { apply, localTransform, multiply, type Matrix } from './geometry.js';
import { boxOutline } from './box-outline.js';
import { clampedRadii, ellipseOutline } from './projector.js';
import { nodeStrokes, strokeFields } from './strokes.js';
import type { DocumentCommand } from './types.js';

// E41 contract (docs/plans/d9-e41-boolean-effects-contract.md), section 2, as V-129
// (docs/plans/viz-v129-editable-booleans-contract.md, V129-E1) changes it: `booleanNodes` checks
// its inputs here and wraps them in a `boolean` node; the outlines feed the results (V129-R1).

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

/** A node's unit box to its parent's space: the frame transform after a scale by the size. */
function unitBox(node: Readonly<{ frame: NodeV8['frame']; rotation: number }>): Matrix {
  const { width, height } = node.frame;
  return multiply(localTransform(node.frame, node.rotation), [width, 0, 0, height, 0, 0]);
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
  const qualifies = (node: NodeV8) =>
    node.visible && (node.type === 'boolean' || inputOutline(node, custom) !== null);
  if (!ids.every((id) => qualifies(document.nodes[id]!))) {
    return fail('editor.boolean-unsupported');
  }
  return { ok: true, owner, ids };
}

/** The name a boolean gets from its operation (V129-E1), which follows a change of it (E2). */
export const BOOLEAN_NAMES: Readonly<Record<BooleanOp, string>> = {
  union: 'Union',
  subtract: 'Subtract',
  intersect: 'Intersect',
  exclude: 'Exclude',
};

/**
 * V129-E1: the new boolean around `children`, with the style, constraints and bindings of `base`,
 * the bottom input, whose paints keep the pixels they cover (E41-B2).
 */
export function booleanContainer(
  op: BooleanOp,
  base: NodeV8,
  place: Pick<BooleanNode, 'id' | 'parent' | 'frame' | 'children'>,
): BooleanNode {
  const paint = repaint(base, { frame: place.frame, rotation: 0 });
  // V147: the bottom input keeps the variable that hides it; the boolean is shown.
  const { visible: _visible, ...bindings } = base.bindings ?? {};
  void _visible;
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
    // V35-C4: the fills and blend mode of the bottom input.
    fills: nodeFills(base).map(paint.fill),
    ...strokeFields(nodeStrokes(base).map(paint.stroke)),
    blendMode: base.blendMode === 'passThrough' ? 'normal' : base.blendMode,
    // V39-E4: the bindings too; the draft drops those that no longer hold.
    ...(Object.keys(bindings).length === 0 ? {} : { bindings }),
  };
}

type Box = Readonly<{ frame: NodeV8['frame']; rotation: number }>;

/** E41-B2: fills and strokes of a node placed as `from`, painting the same pixels on `to`. */
export function repaint(
  from: Box,
  to: Box,
): Readonly<{ fill(fill: Fill): Fill; stroke(stroke: Stroke): Stroke }> {
  const [source, target] = [unitBox(from), unitBox(to)];
  return {
    fill: (fill) => ({ ...fill, paint: remapPaint(fill.paint, source, target) }),
    stroke: (stroke) => ({ ...stroke, color: remapPaint(stroke.color, source, target) }),
  };
}
