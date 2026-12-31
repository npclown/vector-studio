import {
  splitOverridePath,
  type BooleanNode,
  type DocumentV8,
  type NodeOverride,
  type PathNodeV8,
} from '@vector-studio/model';
import { repaint } from './boolean-command.js';
import { fittedPath } from './boolean-path.js';
import { BooleanResults } from './boolean-result.js';
import { Draft, fail, type Failure } from './draft.js';
import {
  nodeOf,
  success,
  uniqueIds,
  type CustomRules,
  type EditContext,
  type EditResult,
  misplacedSection,
} from './edit-support.js';
import { nodeStrokes, withStrokes } from './strokes.js';
import { ancestors, documentTree, subtree } from './tree.js';
import type { DocumentCommand } from './types.js';

// V-129 contract (docs/plans/viz-v129-editable-booleans-contract.md), V129-E3: `flattenNodes`
// replaces booleans by the paths they draw.

type Paint = ReturnType<typeof repaint>;

const REFUSALS = {
  empty: 'editor.boolean-empty',
  failed: 'editor.boolean-failed',
  'too-large': 'editor.boolean-too-large',
} as const;

/** The path that takes the place of `node`, and how its paints map to it. */
function flattened(
  document: DocumentV8,
  node: BooleanNode,
  results: BooleanResults,
): Failure | Readonly<{ ok: true; path: PathNodeV8; paint: Paint }> {
  const outcome = results.result(node, (id) => nodeOf(document, id));
  if (outcome.state !== 'ok') {
    return fail(REFUSALS[outcome.state === 'empty' ? 'empty' : outcome.code]);
  }
  // A group's fill axes and size limits do nothing (V129-S1), and a path's would resize it.
  const {
    layoutSizing: _sizing,
    layoutLimits: _limits,
    ...path
  } = fittedPath(node, outcome) as PathNodeV8 & Record<'layoutSizing' | 'layoutLimits', unknown>;
  void _sizing;
  void _limits;
  const paint = repaint(node, path);
  return {
    ok: true,
    paint,
    path: withStrokes(
      { ...path, fills: node.fills.map(paint.fill) },
      nodeStrokes(node).map(paint.stroke),
    ),
  };
}

/** An instance's override of a flattened boolean, its paints mapped as the boolean's own are. */
function repainted(override: NodeOverride, paint: Paint): NodeOverride {
  const { fills, stroke, moreStrokes } = override;
  return {
    ...override,
    ...(fills === undefined ? {} : { fills: fills.map(paint.fill) }),
    ...(stroke === undefined || stroke === null ? {} : { stroke: paint.stroke(stroke) }),
    ...(moreStrokes === undefined ? {} : { moreStrokes: moreStrokes.map(paint.stroke) }),
  };
}

/** `flattenNodes` (V129-E3): all of the listed booleans, or none. */
export function flattenNodes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'flattenNodes' }>,
  context: EditContext,
  custom: CustomRules,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  if (ids.some((id) => nodeOf(document, id) === undefined)) return fail('editor.unknown-node');
  const misplaced = misplacedSection(document, ids);
  if (misplaced !== null) return misplaced;
  if (ids.some((id) => document.nodes[id]!.type !== 'boolean')) {
    return fail('editor.boolean-unsupported');
  }
  const tree = documentTree(document);
  const listed = new Set(ids);
  const roots = ids.filter((id) => !ancestors(tree, id).some((node) => listed.has(node.id)));
  const results = context.booleans ?? new BooleanResults(custom);
  const draft = new Draft(document);
  const paints = new Map<string, Paint>();
  for (const id of roots) {
    const made = flattened(document, document.nodes[id] as BooleanNode, results);
    if (!made.ok) return made;
    for (const member of subtree(tree, id)) if (member !== id) draft.remove(member);
    draft.set(made.path);
    paints.set(id, made.paint);
  }
  for (const node of Object.values(document.nodes)) {
    if (node.type !== 'instance' || node.overrides === undefined) continue;
    let changed = false;
    const overrides = Object.fromEntries(
      Object.entries(node.overrides).map(([key, override]) => {
        const paint = paints.get(splitOverridePath(key).at(-1)!);
        if (paint === undefined) return [key, override];
        changed = true;
        return [key, repainted(override, paint)];
      }),
    );
    if (changed) draft.set({ ...node, overrides });
  }
  const result = success(finish(draft), draft, []);
  return result.ok ? { ...result, ids: roots } : result;
}
