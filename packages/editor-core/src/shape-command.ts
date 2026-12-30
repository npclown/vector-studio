import {
  validateNode,
  validateShapeRecipe,
  type DocumentV8,
  type NodeV8,
  type PathData,
  type PathVerb,
} from '@vector-studio/model';
import { Draft, fail, type Failure } from './draft.js';
import { nodeOf, success, type EditContext, type EditResult } from './edit-support.js';
import { boxOutline } from './box-outline.js';
import { clampedRadii, ellipseOutline, rectangleOutline } from './projector.js';
import { inStep, sameShape, shapePath, WHOLE_ELLIPSE } from './shape-recipe.js';
import { documentTree, nodePath, pageOf } from './tree.js';
import type { DocumentCommand } from './types.js';

// V-131 contract (docs/plans/viz-v131-editable-polygons-arcs-contract.md), section 5.

/** `setNodeShape` (V131-E1, E2). */
export function setNodeShape(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'setNodeShape' }>,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const node = nodeOf(document, command.id);
  if (node === undefined) return fail('editor.unknown-node');
  const read = validateShapeRecipe(command.shape);
  if (!read.ok) return fail('editor.invalid-command', '/shape');
  const shape = read.value;
  const unchanged: EditResult = { ok: true, document, touched: [], created: [] };
  let next: NodeV8;
  if (node.type === 'path' && node.shape?.kind === shape.kind) {
    if (sameShape(node.shape, shape) && inStep(node.path, shape)) return unchanged;
    next = { ...node, path: shapePath(shape), shape };
  } else if (node.type === 'ellipse' && shape.kind === 'arc') {
    if (sameShape(shape, WHOLE_ELLIPSE)) return unchanged;
    next = { ...node, type: 'path', path: shapePath(shape), shape };
  } else {
    return fail('editor.shape-unsupported');
  }
  const result = validateNode(next);
  if (!result.ok) return fail(result.code, nodePath(node.id, result.path));
  const draft = new Draft(document);
  draft.setChecked(result.node, true);
  return success(finish(draft), draft, []);
}

/** V145-P1: the outline `node` is drawn with, in the unit box; square corners in an empty box. */
function outlineOf(node: Extract<NodeV8, { type: 'rectangle' | 'ellipse' }>): PathData {
  if (node.type === 'ellipse') return unitPath(ellipseOutline(1, 1), 1, 1);
  const { width, height } = node.frame;
  if (width === 0 || height === 0) return unitPath(rectangleOutline(1, 1, [0, 0, 0, 0]), 1, 1);
  const radii = clampedRadii(node.cornerRadii, width, height);
  return unitPath(boxOutline(width, height, radii, node.cornerSmoothing ?? 0), width, height);
}

/**
 * `outline` of a `width` by `height` box in the unit box. An edge that rounding alone left between
 * two corners that meet is no edge: it would put two anchors on one place.
 */
function unitPath(
  outline: Readonly<{ verbs: readonly PathVerb[]; points: readonly number[] }>,
  width: number,
  height: number,
): PathData {
  const verbs: PathVerb[] = [];
  const points: number[] = [];
  let at = 0;
  for (const verb of outline.verbs) {
    const count = verb === 'close' ? 0 : verb === 'cubic' ? 6 : 2;
    const next = outline.points
      .slice(at, at + count)
      .map((value, i) => value / (i % 2 === 0 ? width : height));
    at += count;
    if (
      verb === 'line' &&
      Math.abs(next[0]! - points.at(-2)!) < 1e-9 &&
      Math.abs(next[1]! - points.at(-1)!) < 1e-9
    ) {
      continue;
    }
    verbs.push(verb);
    points.push(...next);
  }
  return { verbs, points, fillRule: 'nonzero' };
}

/** `convertToPath` (V145-P1). */
export function convertToPath(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'convertToPath' }>,
  context: EditContext,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  if (typeof command.id !== 'string') return fail('editor.invalid-command', '/id');
  const node = nodeOf(document, command.id);
  if (node === undefined || pageOf(documentTree(document), node.id) !== context.activePage) {
    return fail('editor.unknown-node');
  }
  if (node.type !== 'rectangle' && node.type !== 'ellipse') return fail('editor.not-a-shape');
  const path = outlineOf(node);
  let next: NodeV8;
  if (node.type === 'ellipse') {
    next = { ...node, type: 'path', path };
  } else {
    const { cornerRadii: _radii, cornerSmoothing: _smoothing, bindings, ...rest } = node;
    const { cornerRadius: _bound, ...kept } = bindings ?? {};
    void _radii;
    void _smoothing;
    void _bound;
    next = {
      ...rest,
      type: 'path',
      path,
      ...(Object.keys(kept).length === 0 ? {} : { bindings: kept }),
    };
  }
  const result = validateNode(next);
  if (!result.ok) return fail(result.code, nodePath(node.id, result.path));
  const draft = new Draft(document);
  draft.setChecked(result.node, true);
  return success(finish(draft), draft, []);
}
