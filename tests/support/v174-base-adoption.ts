import type { BooleanResults } from '../../packages/editor-core/src/boolean-result.js';
import type { DocumentV8 } from '@vector-studio/model';
import { apply, invertRigid } from '../../packages/editor-core/src/geometry.js';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import { paintOrder } from '../../packages/editor-core/src/paint-order.js';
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
} from '../../packages/editor-core/src/tree.js';
import type { PagePoint } from '../../packages/editor-core/src/types.js';

// V174-A11: `adopt.ts` as it was before V-174 U2 (commit fcb24c1), unchanged but for its import
// paths. What it answers stands for documents without a section.

// V-25 slice 4 (frame adoption, `EditorOptions.adoptIntoFrames`): as in Figma, a shape drawn
// inside a frame becomes the frame's child, and nodes dropped onto a frame move into it (or out
// of it onto the page). Only `frame` nodes adopt: groups are searched through, and symbols, mask
// groups and instances are not entered (their contents follow their own rules, M7, M2).

/** Whether `point` lies in the frame's own box (its local `0..width × 0..height`), edges included. */
function insideFrame(tree: TreeView, id: string, point: PagePoint): boolean {
  const node = tree.node(id);
  if (node === undefined) return false;
  const local = apply(invertRigid(spaceOf(tree, id).matrix), point.x, point.y);
  return (
    local.x >= 0 && local.y >= 0 && local.x <= node.frame.width && local.y <= node.frame.height
  );
}

/**
 * The innermost visible frame of `owner`'s subtree whose box contains `point`, front first (a
 * frame's children before the frame, a later sibling before an earlier one), searching through
 * groups. Outside a frame that clips, its children are not searched; outside an open one they are,
 * and the frame itself is no answer (V84-E3). With `sets`, for dragged symbols, a symbol set counts
 * as a frame does (V-37 contract, section 2.1).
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
    if (node.type === 'frame') {
      const inside = insideFrame(tree, id, point);
      if (!inside && !isOpen(node)) continue;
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
 * The owner a node drawn or dropped at `point` belongs to: the innermost frame there, inside the
 * session scope when the point is in the scope's visible part (no clipping frame among it and its
 * ancestors hides it), else on the page; the scope itself (a frame only inside its box, V84-E3; a
 * group scope holds any such point, as the text tool's pending node), or the page, when no frame
 * is there. With `sets`, a symbol set counts as a frame does.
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

/** Whether a frame's whole box lies inside the frame `owner` at their page placements. */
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

/**
 * The nodes of a finished move that change owner when dropped at `point` (V-25 slice 4), and
 * that owner; null when none does. The owner is the page or a frame outside any symbol source.
 * A node moves only when its parent is the page or a frame and it is not in a symbol source (a
 * group's child stays in its group); a top-level frame (an artboard) moves into a frame only
 * when its whole box lies inside that frame, so artboards dragged past each other never nest.
 * The moved nodes and their subtrees are never the target. `press` is where the drag began: a node
 * dragged by the part outside its open frame stays there while it still meets the frame and the
 * drag did not lead into another frame (V84-E3).
 */
export function dropAdoption(
  document: DocumentV8,
  page: string,
  scope: string | null,
  ids: readonly string[],
  point: PagePoint,
  press: PagePoint = point,
  results?: BooleanResults,
): Readonly<{ ids: readonly string[]; parent: string }> | null {
  const tree = documentTree(document);
  const moved = new Set(ids);
  const outer = adoptionOwner(document, page, scope, point, moved);
  const frame = tree.node(outer);
  if (frame !== undefined && (frame.type !== 'frame' || inSymbol(tree, outer))) return null;
  // Symbols dropped on a set under the pointer join it, and nothing else does (V-37 contract,
  // section 2.1).
  const roots = ids.filter(
    (id) => !ids.some((other) => other !== id && isAncestor(tree, other, id)),
  );
  const joined = roots.every((id) => tree.node(id)?.type === 'symbol')
    ? adoptionOwner(document, page, scope, point, moved, true)
    : outer;
  const set = tree.node(joined)?.type === 'symbolSet' ? joined : null;
  const parent = set ?? outer;
  const target = tree.node(parent);
  const pressed = adoptionOwner(document, page, scope, press, moved);
  const stays = (id: string, owner: string): boolean =>
    set === null &&
    isOpen(tree.node(owner)) &&
    !insideFrame(tree, owner, press) &&
    (outer === pressed || outer === page || isAncestor(tree, outer, owner)) &&
    meet(document, id, owner, results);
  const adopted = ids.filter((id) => {
    const node = tree.node(id);
    if (node === undefined || node.parent === parent) return false;
    // V174-S2: a section never enters a frame.
    if (isSection(node)) return false;
    // A symbol (a variant too) is not inside a source; its descendants are.
    if (ancestors(tree, id).some((up) => up.type === 'symbol')) return false;
    if (node.type !== 'symbol' && inSymbol(tree, id)) return false;
    if (ids.some((other) => other !== id && isAncestor(tree, other, id))) return false;
    if (set === null && node.type === 'symbol' && tree.node(node.parent)?.type !== 'symbolSet') {
      return false;
    }
    const owner = node.parent;
    if (tree.page(owner) !== undefined) {
      return node.type !== 'frame' || (target !== undefined && containedIn(tree, id, parent));
    }
    const above = tree.node(owner)?.type;
    if (above === 'frame' && stays(id, owner)) return false;
    return above === 'frame' || above === 'symbolSet';
  });
  return adopted.length === 0 ? null : { ids: adopted, parent };
}
