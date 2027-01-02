import { canLieInBoolean } from '@vector-studio/react';
import type { Command, DocumentV8, NodeV8 } from '@vector-studio/react';
import { inBoolean } from './boolean-model.js';
import { isGround } from './layer-command-model.js';
import type { LayerRow } from './layer-model.js';

// V-48 contract (docs/plans/viz-v48-layer-drag-contract.md), section 2: the pure parts of
// dragging layer rows, internal to the package. use-layer-drag.ts feeds them pointer positions.

/** The indent of one tree level, CSS px. */
export const INDENT = 12;

/** Where a drop lands (V48-D3), and the mark that shows it (V48-D4). */
export type LayerDrop = Readonly<{
  /** `inside` outlines the row of `parent`; `gap` draws a line above row `gap` at `depth`. */
  kind: 'gap' | 'inside';
  gap: number;
  depth: number;
  parent: string;
  /** Into the parent's children without the moved nodes, as `moveNodes` reads it. */
  index: number;
}>;

const nodeOf = (document: DocumentV8, id: string): NodeV8 | undefined =>
  Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;

const childrenOf = (document: DocumentV8, id: string): readonly string[] => {
  const page = document.pages.find((entry) => entry.id === id);
  if (page !== undefined) return page.children;
  const node = nodeOf(document, id);
  return node !== undefined && 'children' in node ? node.children : [];
};

/** Whether `id` or an ancestor of it is in `ids`. */
export function insideAny(document: DocumentV8, ids: ReadonlySet<string>, id: string): boolean {
  for (let node = nodeOf(document, id); node !== undefined; node = nodeOf(document, node.parent)) {
    if (ids.has(node.id)) return true;
  }
  return false;
}

/** The nodes a drag of row `id` moves (V48-D2): the selection when it holds `id`, else `id`. */
export function draggedNodes(
  document: DocumentV8,
  selection: readonly string[],
  id: string,
): ReadonlySet<string> {
  const listed = new Set(selection.includes(id) ? selection : [id]);
  // A listed node inside another listed node moves with it.
  return new Set(
    [...listed].filter((entry) => {
      const node = nodeOf(document, entry);
      return node !== undefined && !insideAny(document, listed, node.parent);
    }),
  );
}

/**
 * The target of a drag of `moved` with the pointer at `position` rows from the top of the list
 * (1.5 is the middle of the second row) wishing for `depth`, or null for none (V48-D3).
 */
export function layerDropAt(
  document: DocumentV8,
  page: string,
  rows: readonly LayerRow[],
  moved: ReadonlySet<string>,
  position: number,
  depth: number,
): LayerDrop | null {
  if (rows.length === 0 || moved.size === 0) return null;
  const at = Math.max(0, Math.min(rows.length - 1, Math.floor(position)));
  const fraction = position - at;
  const still = (row: LayerRow) => !insideAny(document, moved, row.id);
  const over = rows[at]!;
  if (over.expandable && fraction >= 0.25 && fraction <= 0.75 && still(over)) {
    return checked(document, moved, {
      kind: 'inside',
      gap: at,
      depth: over.depth + 1,
      parent: over.id,
      index: remaining(document, moved, over.id).length,
    });
  }
  const gap = fraction < 0.5 ? at : at + 1;
  let above = gap - 1;
  while (above >= 0 && !still(rows[above]!)) above -= 1;
  let below = gap;
  while (below < rows.length && !still(rows[below]!)) below += 1;
  const a = rows[above];
  const least = rows[below]?.depth ?? 0;
  const most = a === undefined ? 0 : a.expanded ? a.depth + 1 : a.depth;
  const level = Math.max(least, Math.min(most, depth));
  if (a === undefined || level > a.depth) {
    const parent = a?.id ?? page;
    const index = remaining(document, moved, parent).length;
    return checked(document, moved, { kind: 'gap', gap, depth: level, parent, index });
  }
  // Directly behind the ancestor-or-self of `a` at `level`.
  let sibling = nodeOf(document, a.id)!;
  for (let up = a.depth; up > level; up -= 1) sibling = nodeOf(document, sibling.parent)!;
  const index = remaining(document, moved, sibling.parent).indexOf(sibling.id);
  return checked(document, moved, {
    kind: 'gap',
    gap,
    depth: level,
    parent: sibling.parent,
    index,
  });
}

/** The parent's children that do not move, back first. */
const remaining = (document: DocumentV8, moved: ReadonlySet<string>, parent: string) =>
  childrenOf(document, parent).filter((id) => !moved.has(id));

/**
 * `drop`, or null when a component set would take a non-symbol, a boolean, or a group
 * in one, a layer that cannot lie there (V129-L1, V175-L3), a section would leave the pages and
 * sections (V174-P2), or nothing would change.
 */
function checked(
  document: DocumentV8,
  moved: ReadonlySet<string>,
  drop: LayerDrop,
): LayerDrop | null {
  const nodes = [...moved].map((id) => nodeOf(document, id));
  const parent = nodeOf(document, drop.parent)?.type;
  if (parent === 'symbolSet' && nodes.some((node) => node?.type !== 'symbol')) return null;
  if (
    (parent === 'boolean' || inBoolean(document, drop.parent)) &&
    !canLieInBoolean(document, [...moved])
  ) {
    return null;
  }
  if (!isGround(document, drop.parent) && nodes.some((node) => node?.type === 'section'))
    return null;
  if (nodes.every((node) => node?.parent === drop.parent)) {
    // Within one parent the moved nodes keep their order, so only their block's place counts.
    const children = childrenOf(document, drop.parent);
    const next = remaining(document, moved, drop.parent);
    next.splice(drop.index, 0, ...children.filter((id) => moved.has(id)));
    if (next.every((id, index) => id === children[index])) return null;
  }
  return drop;
}

/** Whether two targets are the same, so a pointer move between them renders nothing. */
export function sameDrop(a: LayerDrop | null, b: LayerDrop | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.kind === b.kind &&
    a.gap === b.gap &&
    a.depth === b.depth &&
    a.parent === b.parent &&
    a.index === b.index
  );
}

/** The command of a drop (V48-D5): one `moveNodes` that keeps the shown index. */
export function layerDropCommand(moved: ReadonlySet<string>, drop: LayerDrop): Command {
  return {
    type: 'moveNodes',
    ids: [...moved],
    parent: drop.parent,
    index: drop.index,
    order: 'index',
  };
}
