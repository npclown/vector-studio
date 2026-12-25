import type { DocumentV8 } from '@vector-studio/model';
import { ancestors, documentTree } from './tree.js';

// Reference cycles between components (V-122 contract, V122-S2). A source stores a reference to
// every source that an instance in its subtree names in `symbol`; instances outside every source
// store none that can close a cycle. A reference is part of a cycle when both its ends lie in one
// strongly connected component of that graph.

/** A stored reference on a cycle: the instance that holds it and the field, `/symbol`. */
export type SymbolCycle = Readonly<{ instance: string; field: string }>;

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
  /** The source that holds each instance inside one, in node map order. */
  const holderOf = new Map<string, string>();
  const targets = new Map<string, Set<string>>();
  for (const id in document.nodes) {
    if (!Object.hasOwn(document.nodes, id)) continue;
    const node = document.nodes[id]!;
    if (node.type !== 'instance' || tree.node(node.symbol)?.type !== 'symbol') continue;
    const holder = ancestors(tree, id).find((entry) => entry.type === 'symbol');
    if (holder === undefined) continue;
    holderOf.set(id, holder.id);
    const known = targets.get(holder.id);
    if (known === undefined) targets.set(holder.id, new Set([node.symbol]));
    else known.add(node.symbol);
  }
  if (targets.size === 0) return null;
  const component = components(targets);
  for (const id of candidates ?? holderOf.keys()) {
    const holder = holderOf.get(id);
    const node = tree.node(id);
    if (holder === undefined || node?.type !== 'instance') continue;
    if (component.get(holder) === component.get(node.symbol)) {
      return { instance: id, field: '/symbol' };
    }
  }
  return null;
}

/** The strongly connected component of each node of a graph (Tarjan's algorithm, iterative). */
function components(targets: ReadonlyMap<string, ReadonlySet<string>>): Map<string, number> {
  const component = new Map<string, number>();
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const open: string[] = [];
  const walk: { id: string; rest: Iterator<string> }[] = [];
  const enter = (id: string) => {
    order.set(id, order.size);
    low.set(id, order.get(id)!);
    open.push(id);
    walk.push({ id, rest: (targets.get(id) ?? new Set<string>()).values() });
  };
  for (const start of targets.keys()) {
    if (order.has(start)) continue;
    enter(start);
    while (walk.length > 0) {
      const { id, rest } = walk[walk.length - 1]!;
      const next = rest.next();
      if (next.done !== true) {
        if (!order.has(next.value)) enter(next.value);
        else if (!component.has(next.value)) {
          low.set(id, Math.min(low.get(id)!, order.get(next.value)!));
        }
        continue;
      }
      walk.pop();
      const above = walk[walk.length - 1];
      if (above !== undefined) low.set(above.id, Math.min(low.get(above.id)!, low.get(id)!));
      if (low.get(id) !== order.get(id)) continue;
      let member: string;
      do {
        member = open.pop()!;
        component.set(member, order.get(id)!);
      } while (member !== id);
    }
  }
  return component;
}
