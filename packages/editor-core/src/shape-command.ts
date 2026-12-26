import {
  validateNode,
  validateShapeRecipe,
  type DocumentV8,
  type NodeV8,
  type ShapeRecipe,
} from '@vector-studio/model';
import { Draft, fail, type Failure } from './draft.js';
import { nodeOf, success, type EditResult } from './edit-support.js';
import { inStep, sameShape, shapePath } from './shape-recipe.js';
import { nodePath } from './tree.js';
import type { DocumentCommand } from './types.js';

// V-131 contract (docs/plans/viz-v131-editable-polygons-arcs-contract.md), section 5.

/** Whether `shape` is the whole ellipse, as an `ellipse` node draws it (E2). */
function isWholeEllipse(shape: ShapeRecipe): boolean {
  return sameShape(shape, { kind: 'arc', start: 0, sweep: 360, ratio: 0 });
}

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
    if (isWholeEllipse(shape)) return unchanged;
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
