import type { DocumentV8, NodeV8 } from '@vector-studio/model';
import { Draft, fail, type Failure } from './draft.js';
import {
  nodeOf,
  success,
  uniqueIds,
  type CustomRules,
  type EditContext,
  type EditResult,
  refusedSection,
} from './edit-support.js';
import { deepFreeze } from './freeze.js';
import { documentTree, nodePath, pageOf } from './tree.js';
import type { DocumentCommand } from './types.js';

/** `setAspectLock` (V-166 contract, V166-C1: docs/plans/viz-v166-aspect-lock-contract.md). */
export function setAspectLock(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'setAspectLock' }>,
  context: EditContext,
  custom: CustomRules,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  const lock: unknown = command.lock;
  if (typeof lock !== 'boolean') return fail('editor.invalid-command', '/lock');
  const tree = documentTree(document);
  if (
    ids.some((id) => nodeOf(document, id) === undefined || pageOf(tree, id) !== context.activePage)
  ) {
    return fail('editor.unknown-node');
  }
  const refused = refusedSection(document, ids);
  if (refused !== null) return refused;
  const draft = new Draft(document);
  for (const id of ids) {
    const node = document.nodes[id]!;
    if (lock === (node.aspectLock === true)) continue;
    const { aspectLock: _aspectLock, ...rest } = node;
    void _aspectLock;
    const next = deepFreeze((lock ? { ...rest, aspectLock: true } : rest) as NodeV8);
    // As `setLayerState`: a custom node's extension may refuse the change.
    const rejected = custom.check(next);
    if (rejected !== null) return fail(rejected.code, nodePath(id, rejected.path));
    draft.setChecked(next, true);
  }
  if (draft.touched.size === 0) return { ok: true, document, touched: [], created: [] };
  return success(finish(draft), draft, []);
}
