import {
  MAX_FILLS,
  isImagePaint,
  validateNode,
  type DocumentV8,
  type Fill,
  type NodeV8,
  type Stroke,
} from '@vector-studio/model';
import { fadedPaint } from './copy-style.js';
import { Draft, fail, type Failure } from './draft.js';
import { success, type CustomRules, type EditContext, type EditResult } from './edit-support.js';
import { defaultStroke } from './edits.js';
import { paintFill } from './fills.js';
import { deepFreeze } from './freeze.js';
import { strokeTargets } from './stroke-commands.js';
import { nodeStrokes, withStrokes } from './strokes.js';
import { setBindings, withBinding } from './table-commands.js';
import { nodePath } from './tree.js';
import type { DocumentCommand } from './types.js';

// V-94 contract (docs/plans/viz-v94-shortcuts-contract.md), V94-E2 and E3: `swapFillStroke`.

type Swappable = Extract<NodeV8, { fills: readonly Fill[]; stroke: Stroke | null }>;

/** Whether `node` has both properties that `swapFillStroke` exchanges. */
export function takesSwap(node: NodeV8 | undefined): node is Swappable {
  return node !== undefined && 'fills' in node && 'stroke' in node;
}

/**
 * `node` with its top fill, when visible, and its top stroke exchanged, its bindings along with
 * their paints; the node itself when there is nothing to exchange, null past the fill limit.
 */
function swapped(node: Swappable): NodeV8 | null {
  const { fills } = node;
  const strokes = nodeStrokes(node);
  const top = fills.at(-1);
  const fill = top?.visible === true ? top : undefined;
  const stroke = strokes.at(-1);
  if (fill === undefined && stroke === undefined) return node;
  const under = fill === undefined ? fills : fills.slice(0, -1);
  let nextFills: readonly Fill[] = under;
  let nextStrokes = strokes.slice(0, -1);
  if (stroke !== undefined) {
    if (under.length >= MAX_FILLS) return null;
    const { color } = stroke;
    nextFills = [...under, fill === undefined ? paintFill(color) : { ...fill, paint: color }];
  }
  if (fill !== undefined) {
    const { paint } = fill;
    // A stroke cannot hold an image.
    if (isImagePaint(paint)) return node;
    nextStrokes = [
      ...nextStrokes,
      stroke === undefined
        ? { ...defaultStroke(node.type), color: fadedPaint(paint, fill.opacity) }
        : { ...stroke, color: paint },
    ];
  }
  // V94-E3: `fill` binds the top fill and `stroke` the bottom stroke.
  const old = node.bindings;
  const single = strokes.length <= 1;
  let bindings = withBinding(old, 'fill', (single ? old?.stroke : undefined) ?? null);
  if (single) {
    bindings = withBinding(bindings, 'stroke', (fill && old?.fill) ?? null);
    if (fill === undefined) bindings = withBinding(bindings, 'strokeWidth', null);
  }
  const next = { ...withStrokes(node, nextStrokes), fills: nextFills } as NodeV8;
  return setBindings(next, bindings);
}

/** `swapFillStroke`: layers without both properties stay as they are. */
export function swapFillStroke(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'swapFillStroke' }>,
  context: EditContext,
  custom: CustomRules,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const listed = strokeTargets(document, command.ids, context);
  if ('ok' in listed) return listed;
  const nodes = listed.filter(takesSwap);
  if (nodes.length === 0) return fail('editor.invalid-command', '/ids');
  const draft = new Draft(document);
  for (const node of nodes) {
    const next = swapped(node);
    if (next === null) return fail('editor.fill-limit', nodePath(node.id, '/fills'));
    if (next === node) continue;
    const result = validateNode(next);
    if (!result.ok) return fail(result.code, nodePath(node.id, result.path));
    const rejected = custom.check(deepFreeze(result.node));
    if (rejected !== null) return fail(rejected.code, nodePath(node.id, rejected.path));
    if (JSON.stringify(result.node) === JSON.stringify(node)) continue;
    draft.setChecked(result.node, true);
  }
  if (draft.touched.size === 0) return { ok: true, document, touched: [], created: [] };
  return success(finish(draft), draft, []);
}
