import { validateExportSettings, type DocumentV8, type NodeV8 } from '@vector-studio/model';
import { Draft, fail, type Failure } from './draft.js';
import {
  nodeOf,
  success,
  uniqueIds,
  type CustomRules,
  type EditContext,
  type EditResult,
} from './edit-support.js';
import { deepFreeze } from './freeze.js';
import { documentTree, nodePath, pageOf } from './tree.js';
import type { DocumentCommand } from './types.js';

// V-165 contract (docs/plans/viz-v165-export-settings-contract.md), section 3.

/** `node` without export settings; the node itself when it has none. */
export function withoutExportSettings<T extends NodeV8>(node: T): T {
  if (node.exportSettings === undefined) return node;
  const { exportSettings: _rows, ...rest } = node;
  void _rows;
  return rest as unknown as T;
}

/** `setExportSettings` (V165-C1). */
export function setExportSettings(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'setExportSettings' }>,
  context: EditContext,
  custom: CustomRules,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  const read = validateExportSettings(command.settings === null ? [] : command.settings);
  if (!read.ok) return fail('editor.invalid-command', `/settings${read.path}`);
  const settings = read.value;
  const tree = documentTree(document);
  if (
    ids.some((id) => nodeOf(document, id) === undefined || pageOf(tree, id) !== context.activePage)
  ) {
    return fail('editor.unknown-node');
  }
  // Rows of a document and of `read` have the same key order and no defaults (V165-S1).
  const text = JSON.stringify(settings);
  const draft = new Draft(document);
  for (const id of ids) {
    const node = document.nodes[id]!;
    if (JSON.stringify(node.exportSettings ?? []) === text) continue;
    const rest = withoutExportSettings(node);
    const next = deepFreeze<NodeV8>(
      settings.length === 0 ? rest : { ...rest, exportSettings: settings },
    );
    // As `setLayerState`: a custom node's extension may refuse the change.
    const rejected = custom.check(next);
    if (rejected !== null) return fail(rejected.code, nodePath(id, rejected.path));
    draft.setChecked(next, true);
  }
  if (draft.touched.size === 0) return { ok: true, document, touched: [], created: [] };
  return success(finish(draft), draft, []);
}
