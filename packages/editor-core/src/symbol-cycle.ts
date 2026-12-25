import { cyclicReference, type DocumentV8, type SourceReference } from '@vector-studio/model';
import { ancestors, documentTree, subtree, type TreeView } from './tree.js';

// Reference cycles between components (V-122 contract, V122-S2). A source stores a reference to
// every source that an instance in its subtree names in `symbol`; instances outside every source
// store none that can close a cycle.

/** A stored reference on a cycle: the instance that holds it and the field, `/symbol`. */
export type SymbolCycle = Readonly<{ instance: string; field: string }>;

type Held = SourceReference & Readonly<{ instance: string }>;

/** The innermost source that holds node `id`, or undefined. */
export function holdingSource(tree: TreeView, id: string): string | undefined {
  return ancestors(tree, id).find((entry) => entry.type === 'symbol')?.id;
}

/**
 * The first stored reference of `document` that is part of a cycle, or null: over all instances
 * in node map order (the load rule), or over `candidates` in their order (what a command placed
 * or changed: a command on a valid document closes a cycle only through one of those). An empty
 * `candidates` costs nothing.
 */
export function symbolCycle(
  document: DocumentV8,
  candidates?: readonly string[],
): SymbolCycle | null {
  if (candidates?.length === 0) return null;
  const tree = documentTree(document);
  const held = new Map<string, Held>();
  for (const id in document.nodes) {
    if (!Object.hasOwn(document.nodes, id)) continue;
    const node = document.nodes[id]!;
    if (node.type !== 'instance' || tree.node(node.symbol)?.type !== 'symbol') continue;
    const holder = holdingSource(tree, id);
    if (holder !== undefined) held.set(id, { instance: id, holder, target: node.symbol });
  }
  const references = [...held.values()];
  const found = cyclicReference(
    references,
    candidates?.flatMap((id) => held.get(id) ?? []) ?? references,
  );
  return found === null ? null : { instance: found.instance, field: '/symbol' };
}

/**
 * Whether an instance of source `target` placed in source `holder` would close a cycle: `target`
 * is `holder` or reaches it through the instances its content stores.
 */
export function closesCycle(document: DocumentV8, holder: string, target: string): boolean {
  const tree = documentTree(document);
  // A source added during the walk is visited by it.
  const reached = new Set([target]);
  for (const source of reached) {
    if (source === holder) return true;
    for (const id of subtree(tree, source)) {
      const node = tree.node(id);
      if (node?.type === 'instance') reached.add(node.symbol);
    }
  }
  return false;
}
