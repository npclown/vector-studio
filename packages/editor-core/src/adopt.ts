import type { BooleanResults } from './boolean-result.js';
import type { DocumentV8 } from '@vector-studio/model';
import { apply, invertRigid } from './geometry.js';
import { boundsOf } from './hit-test.js';
import { paintOrder } from './paint-order.js';
import {
  ancestors,
  childrenOf,
  documentTree,
  isAncestor,
  isOpen,
  outsideBooleans,
  spaceOf,
  type TreeView,
  isGround,
  isSection,
} from './tree.js';
import type { PagePoint } from './types.js';

// V-25 slice 4 (frame adoption, `EditorOptions.adoptIntoFrames`): as in Figma, a shape drawn
// inside a frame becomes the frame's child, and nodes dropped onto a frame move into it (or out
// of it onto the page). Only `frame` nodes and sections (V174-E5) adopt: groups are searched
// through, and symbols, mask groups and instances are not entered (their contents follow their own
// rules, M7, M2).

/** Whether `point` lies in the own box of a frame, set or section, edges included. */
function insideFrame(tree: TreeView, id: string, point: PagePoint): boolean {
  const node = tree.node(id);
  if (node === undefined) return false;
  const local = apply(invertRigid(spaceOf(tree, id).matrix), point.x, point.y);
  return (
    local.x >= 0 && local.y >= 0 && local.x <= node.frame.width && local.y <= node.frame.height
  );
}

/**
 * The innermost visible frame or section of `owner`'s subtree whose box contains `point`, front
 * first (a frame's children before the frame, a later sibling before an earlier one), searching
 * through groups. Outside a frame that clips, its children are not searched; outside an open one
 * they are, and the frame itself is no answer (V84-E3), as outside a section. With `sets`, for
 * dragged symbols, a symbol set counts as a frame does (V-37 contract, section 2.1).
 * Nodes in `exclude`, and their subtrees, are skipped.
 */
function frameIn(
  document: DocumentV8,
  tree: TreeView,
  owner: string,
  point: PagePoint,
  exclude: ReadonlySet<string>,
  sets = false,
): string | null {
  const container = tree.node(owner);
  // V169-Z2: in the order in which they are drawn.
  const children =
    container === undefined
      ? childrenOf(tree, owner)
      : paintOrder(container, (id) => tree.node(id));
  for (let i = children.length - 1; i >= 0; i -= 1) {
    const id = children[i]!;
    const node = document.nodes[id];
    // V31-E4: nothing is adopted into a locked frame (a locked group locks its subtree).
    if (node === undefined || exclude.has(id) || node.visible === false || node.locked === true) {
      continue;
    }
    if (node.type === 'frame' || isSection(node)) {
      const inside = insideFrame(tree, id, point);
      if (!inside && node.type === 'frame' && !isOpen(node)) continue;
      const found = frameIn(document, tree, id, point, exclude, sets);
      if (found !== null) return found;
      if (inside) return id;
    } else if (node.type === 'symbolSet') {
      if (sets && insideFrame(tree, id, point)) return id;
    } else if (node.type === 'group') {
      const found = frameIn(document, tree, id, point, exclude, sets);
      if (found !== null) return found;
    }
  }
  return null;
}

/**
 * Whether content of `id` can be seen at `point`: inside every frame among it and its ancestors
 * that clips (V84-E3).
 */
function visibleAt(tree: TreeView, id: string, point: PagePoint): boolean {
  const chain = [tree.node(id), ...ancestors(tree, id)];
  return chain.every(
    (node) => node?.type !== 'frame' || isOpen(node) || insideFrame(tree, node.id, point),
  );
}

/** Whether a node lies in a symbol source (its contents follow the M7 rules, not adoption). */
function inSymbol(tree: TreeView, id: string): boolean {
  return [tree.node(id), ...ancestors(tree, id)].some((node) => node?.type === 'symbol');
}

/**
 * The owner a node drawn or dropped at `point` belongs to: the innermost frame or section there,
 * inside the session scope when the point is in the scope's visible part (no clipping frame among
 * it and its ancestors hides it), else on the page; the scope itself (a frame only inside its box,
 * V84-E3; a group scope holds any such point, as the text tool's pending node), or the page, when
 * no frame is there. With `sets`, a symbol set counts as a frame does.
 */
export function adoptionOwner(
  document: DocumentV8,
  page: string,
  scope: string | null,
  point: PagePoint,
  exclude: ReadonlySet<string> = new Set(),
  sets = false,
): string {
  const tree = documentTree(document);
  // A set takes no node a tool draws: its scope draws into the set's parent (V-37 contract,
  // section 2.1), and the point inside a set is not a frame there.
  const scoped = scope === null ? undefined : tree.node(scope);
  if (scoped?.type === 'symbolSet') scope = scoped.parent;
  // V129-E5: neither does a boolean, at any depth.
  if (scope !== null) scope = outsideBooleans(tree, scope);
  // V174-E1: a section, which is no scope, counts as the page.
  if (scope !== null && isGround(tree, scope)) scope = null;
  if (
    scope !== null &&
    tree.node(scope) !== undefined &&
    !exclude.has(scope) &&
    visibleAt(tree, scope, point)
  ) {
    const found = frameIn(document, tree, scope, point, exclude, sets);
    if (found !== null) return found;
    if (tree.node(scope)!.type !== 'frame' || insideFrame(tree, scope, point)) return scope;
  }
  return frameIn(document, tree, page, point, exclude, sets) ?? page;
}

/** Whether a node's whole box lies inside the frame or section `owner` at their page placements. */
function containedIn(tree: TreeView, id: string, owner: string): boolean {
  const node = tree.node(id)!;
  const matrix = spaceOf(tree, id).matrix;
  const { width, height } = node.frame;
  return [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ].every(([x, y]) => {
    const corner = apply(matrix, x!, y!);
    return insideFrame(tree, owner, corner) && visibleAt(tree, owner, corner);
  });
}

/** Whether the page bounds of two nodes meet, edges included. */
function meet(document: DocumentV8, a: string, b: string, results?: BooleanResults): boolean {
  const first = boundsOf(document, [a], results);
  const second = boundsOf(document, [b], results);
  return (
    first !== null &&
    second !== null &&
    first.x <= second.x + second.width &&
    second.x <= first.x + first.width &&
    first.y <= second.y + second.height &&
    second.y <= first.y + first.height
  );
}

/** Nodes that a drop gives a new parent. */
export type Drop = Readonly<{ ids: readonly string[]; parent: string }>;

/**
 * The nodes of a finished move that change owner when dropped at `point` (V-25 slice 4), by their
 * new owner; empty when none does. The owner is the page, a section or a frame outside any symbol
 * source. A node moves only when its parent is a ground (the page or a section, V174-E5) or a frame
 * and it is not in a symbol source (a group's child stays in its group). On a ground, a frame (an
 * artboard), a symbol outside a set and a section enter a frame or section only when their whole
 * box lies inside it, so artboards dragged past each other never nest; only the frame enters a
 * frame, and what does not enter goes to the nearest section above that holds its whole box, else
 * to the page. The moved nodes and their subtrees are never the target. `press` is where the drag
 * began: a node dragged by the part outside its open frame stays there while it still meets the
 * frame and the drag did not lead into another frame (V84-E3).
 */
export function dropAdoption(
  document: DocumentV8,
  page: string,
  scope: string | null,
  ids: readonly string[],
  point: PagePoint,
  press: PagePoint = point,
  results?: BooleanResults,
): readonly Drop[] {
  const tree = documentTree(document);
  const moved = new Set(ids);
  const outer = adoptionOwner(document, page, scope, point, moved);
  const over = tree.node(outer);
  if (over !== undefined && !isSection(over) && (over.type !== 'frame' || inSymbol(tree, outer))) {
    return [];
  }
  // Symbols dropped on a set under the pointer join it, and nothing else does (V-37 contract,
  // section 2.1).
  const roots = ids.filter(
    (id) => !ids.some((other) => other !== id && isAncestor(tree, other, id)),
  );
  const joined = roots.every((id) => tree.node(id)?.type === 'symbol')
    ? adoptionOwner(document, page, scope, point, moved, true)
    : outer;
  const set = tree.node(joined)?.type === 'symbolSet' ? joined : null;
  const pressed = adoptionOwner(document, page, scope, press, moved);
  const stays = (id: string, owner: string): boolean =>
    isOpen(tree.node(owner)) &&
    !insideFrame(tree, owner, press) &&
    (outer === pressed || outer === page || isAncestor(tree, outer, owner)) &&
    meet(document, id, owner, results);
  const sections = [over, ...ancestors(tree, outer)].filter(isSection);
  const groundFor = (id: string): string =>
    sections.find((section) => containedIn(tree, id, section.id))?.id ?? page;
  /** The owner of `id` after the drop, its own when it stays. */
  const ownerOf = (id: string): string | null => {
    const node = tree.node(id);
    if (node === undefined) return null;
    const owner = node.parent;
    // A symbol (a variant too) is not inside a source; its descendants are.
    if (ancestors(tree, id).some((up) => up.type === 'symbol')) return owner;
    if (set !== null) {
      const above = tree.node(owner)?.type;
      const leaves = isGround(tree, owner) || above === 'frame' || above === 'symbolSet';
      return leaves ? set : owner;
    }
    if (isGround(tree, owner)) {
      // V174-E5: what acts as an artboard goes where it fits whole.
      if (isSection(node) || node.type === 'symbol') return groundFor(id);
      if (node.type !== 'frame') return outer;
      return over?.type === 'frame' && containedIn(tree, id, outer) ? outer : groundFor(id);
    }
    const above = tree.node(owner)?.type;
    if (above === 'symbolSet') return outer;
    return above === 'frame' && node.type !== 'symbol' && !stays(id, owner) ? outer : owner;
  };
  const drops = new Map<string, string[]>();
  for (const id of roots) {
    const parent = ownerOf(id);
    if (parent === null || parent === tree.node(id)!.parent) continue;
    drops.set(parent, [...(drops.get(parent) ?? []), id]);
  }
  return [...drops].map(([parent, adopted]) => ({ ids: adopted, parent }));
}
