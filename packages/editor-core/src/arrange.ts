import { type DocumentV8, type Frame, type NodeV8 } from '@vector-studio/model';
import { autoLayoutOf, isAbsolute } from './auto-layout.js';
import { copiedPreferred } from './component-properties.js';
import { Draft, fail, type Failure } from './draft.js';
import {
  drawIds,
  inserted,
  isPoint,
  nodeOf,
  placeholderIds,
  remapFailure,
  success,
  uniqueIds,
  type EditContext,
  type EditResult,
  refusedSection,
} from './edit-support.js';
import type { ExpansionCache } from './expansion.js';
import { apply, rotate } from './geometry.js';
import { hasInnerContentBox } from './content-box.js';
import { boundsOf } from './hit-test.js';
import { nodesOf, renamedReferences } from './override-paths.js';
import { mapNodeInPageSpace, mirrorContent, scaleAbout } from './resize.js';
import {
  ancestors,
  childrenOf,
  documentTree,
  isContainer,
  isFrameLike,
  isGroup,
  nodePath,
  pageOf,
  spaceOf,
  subtree,
  treeDepthViolation,
  type TreeView,
} from './tree.js';
import type { AlignEdge, DocumentCommand, PagePoint, ReorderOp } from './types.js';

// Arrange commands (MVP M2 contract, section 4.3). They act on nodes of the active page at any
// depth; a listed descendant of a listed node is ignored (the M1 selection rule). Boxes are the
// page-aligned bounds of the nodes' rotated content boxes (`boundsOf`, V-26), and each node moves
// by a page vector turned into its parent space, so nodes of different parents mix freely. A
// command that changes nothing returns the document itself, which the editor records as no step.

export type Finish = (draft: Draft) => DocumentV8 | Failure;
type Arranged = Readonly<{ tree: TreeView; roots: readonly string[] }>;

const EDGES: readonly AlignEdge[] = ['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'];
const OPS: readonly ReorderOp[] = ['forward', 'backward', 'front', 'back'];

/** The nodes of `ids` without a listed ancestor, in listed order (the M1 selection rule). */
export function rootsOf(tree: TreeView, ids: readonly string[]): readonly string[] {
  const listed = new Set(ids);
  return ids.filter((id) => !ancestors(tree, id).some((entry) => listed.has(entry.id)));
}

/**
 * The shared checks of the arrange commands in the section 4.4 order: `ids` (a list of distinct
 * strings, not empty) at `/ids`, then the command's own fields (`fields`), then the nodes, which
 * must be on the active page. Returns the listed roots in listed order.
 */
export function arranged(
  document: DocumentV8,
  rawIds: unknown,
  context: Pick<EditContext, 'activePage'>,
  fields: () => Failure | null,
): Arranged | Failure {
  const ids = uniqueIds(rawIds);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  const shape = fields();
  if (shape !== null) return shape;
  const tree = documentTree(document);
  if (
    ids.some((id) => nodeOf(document, id) === undefined || pageOf(tree, id) !== context.activePage)
  ) {
    return fail('editor.unknown-node');
  }
  return { tree, roots: rootsOf(tree, ids) };
}

/**
 * Whether auto layout places `node`: directly, or through groups and mask groups only, none of
 * them absolute (V78-E1).
 */
function laidOut(document: DocumentV8, node: NodeV8): boolean {
  const parent = document.nodes[node.parent];
  if (autoLayoutOf(parent) !== null) return !isAbsolute(node);
  return isGroup(parent) && laidOut(document, parent);
}

/**
 * Whether aligning `selection` means anything: the rule of the property panel's buttons (V42-U3,
 * `alignEnabled` in `packages/ui/src/align-model.ts`), which the `align` key follows (V94-K1).
 */
export const canAlign = (document: DocumentV8, selection: readonly string[]): boolean =>
  arrangeRules(document, selection).align;

/** The same rule for distributing, which the `distribute` key follows (V145-K2). */
export const canDistribute = (document: DocumentV8, selection: readonly string[]): boolean =>
  arrangeRules(document, selection).distribute;

/** The same rule from two layers on, which `tidy` and `selectionSpacing` follow (V151-R3). */
export const canTidy = (document: DocumentV8, selection: readonly string[]): boolean =>
  arrangeRules(document, selection).tidy;

function arrangeRules(
  document: DocumentV8,
  selection: readonly string[],
): Readonly<{ align: boolean; distribute: boolean; tidy: boolean }> {
  const none = { align: false, distribute: false, tidy: false };
  const tree = documentTree(document);
  const roots = rootsOf(tree, selection).map((id) => document.nodes[id]!);
  const first = roots[0];
  if (first === undefined) return none;
  // Layers of one group line up with each other, wherever a layout then puts the group.
  const inOneGroup =
    roots.length > 1 &&
    (autoLayoutOf(document.nodes[first.parent]) === null || isAbsolute(first)) &&
    roots.every((node) => node.parent === first.parent);
  if (!inOneGroup && roots.some((node) => laidOut(document, node))) return none;
  return {
    align: roots.length > 1 || ancestors(tree, first.id).some(isFrameLike),
    distribute: roots.length > 2,
    tidy: roots.length > 1,
  };
}

/** How far two page vectors may differ on an axis and still count as one (V145-D2). */
const SAME_VECTOR = 1e-6;
/** How far two turns, in radians, may differ and still count as one (V145-D2: 1e-9 degrees). */
const SAME_TURN = (1e-9 * Math.PI) / 180;

/**
 * V145-D2: the page vector that every copy of `pairs` stands from its original, or null when they
 * stand at different ones, at none, or when auto layout places a layer of a pair.
 */
export function copyOffset(
  document: DocumentV8,
  page: string,
  pairs: readonly (readonly [original: string, copy: string])[],
): PagePoint | null {
  const tree = documentTree(document);
  const placed = (id: string) => {
    const node = nodeOf(document, id);
    if (node === undefined || pageOf(tree, id) !== page || laidOut(document, node)) return null;
    const { matrix, rotation } = spaceOf(tree, node.parent);
    return { ...apply(matrix, node.frame.x, node.frame.y), rotation };
  };
  let offset: PagePoint | null = null;
  for (const [original, copy] of pairs) {
    const from = placed(original);
    const to = placed(copy);
    if (from === null || to === null) return null;
    // A frame's corner turns about the frame's centre, so between parents of different turns the
    // corners do not tell how far the layer moved.
    const turn = Math.abs(to.rotation - from.rotation) % (2 * Math.PI);
    if (Math.min(turn, 2 * Math.PI - turn) > SAME_TURN) return null;
    const vector = { x: to.x - from.x, y: to.y - from.y };
    offset ??= vector;
    if (
      Math.abs(vector.x - offset.x) > SAME_VECTOR ||
      Math.abs(vector.y - offset.y) > SAME_VECTOR
    ) {
      return null;
    }
  }
  if (offset === null) return null;
  const still = Math.abs(offset.x) <= SAME_VECTOR && Math.abs(offset.y) <= SAME_VECTOR;
  return still ? null : offset;
}

/** The frame of `node` moved by the page vector `(dx, dy)` turned into its parent space. */
export function translated(tree: TreeView, node: NodeV8, dx: number, dy: number): Frame {
  const d = rotate(-spaceOf(tree, node.parent).rotation, dx, dy);
  return { ...node.frame, x: node.frame.x + d.x, y: node.frame.y + d.y };
}

/** Sets `frame` on `node` when its position differs; true when it did. */
export function place(draft: Draft, node: NodeV8, frame: Frame): boolean {
  if (frame.x === node.frame.x && frame.y === node.frame.y) return false;
  draft.set({ ...node, frame });
  return true;
}

/** Each node's position in the document pre-order of `page`. */
export function preorder(document: DocumentV8, tree: TreeView, page: string): Map<string, number> {
  const roots = document.pages.find((entry) => entry.id === page)?.children ?? [];
  return new Map(
    roots.flatMap((child) => subtree(tree, child)).map((id, position) => [id, position] as const),
  );
}

export function unchangedResult(document: DocumentV8): EditResult {
  return { ok: true, document, touched: [], created: [] };
}

/**
 * `alignNodes`: the target is the union of the nodes' boxes, or for one node the box of its
 * nearest frame ancestor (none: no change). A page-root node with rotation 0 sets `x` (or `y`)
 * exactly to the target's edge, centre minus half its size, or far edge minus its size; any
 * other node moves by the difference of its box's value from the target's.
 */
export function alignNodes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'alignNodes' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const edge = command.edge;
  const checked = arranged(document, command.ids, context, () =>
    EDGES.includes(edge) ? null : fail('editor.invalid-command', '/edge'),
  );
  if ('ok' in checked) return checked;
  const { tree, roots } = checked;
  let target: Frame | null;
  if (roots.length === 1) {
    // A symbol is an alignment target as a frame (MVP M7 contract, section 1.2).
    const frame = ancestors(tree, roots[0]!).find(isFrameLike);
    target = frame === undefined ? null : boundsOf(document, [frame.id], context.booleans);
  } else {
    target = boundsOf(document, roots, context.booleans);
  }
  if (target === null) return unchangedResult(document);
  const horizontal = edge === 'left' || edge === 'hcenter' || edge === 'right';
  // The fraction of the box the edge sits at: 0 the low edge, 0.5 the centre, 1 the high edge.
  const at =
    edge === 'left' || edge === 'top' ? 0 : edge === 'hcenter' || edge === 'vcenter' ? 0.5 : 1;
  const [low, size] = horizontal ? [target.x, target.width] : [target.y, target.height];
  const value = (origin: number, extent: number) =>
    at === 0 ? origin : at === 0.5 ? origin + extent / 2 : origin + extent;
  const goal = value(low, size);
  const draft = new Draft(document);
  // V-34 section 4.1: the targets are drop-order candidates in an auto-layout frame.
  for (const id of roots) draft.markPlaced(id);
  for (const id of roots) {
    const node = document.nodes[id]!;
    // The exact path needs the box to be the frame: not for a path whose curve box is inside it.
    const exactPath = tree.page(node.parent) !== undefined && node.rotation === 0;
    if (
      exactPath &&
      !hasInnerContentBox(node, (child) => document.nodes[child], context.booleans)
    ) {
      const own = horizontal ? node.frame.width : node.frame.height;
      const exact = at === 0 ? low : at === 0.5 ? low + size / 2 - own / 2 : low + size - own;
      place(draft, node, horizontal ? { ...node.frame, x: exact } : { ...node.frame, y: exact });
      continue;
    }
    const box = boundsOf(document, [id], context.booleans)!;
    const delta = horizontal ? goal - value(box.x, box.width) : goal - value(box.y, box.height);
    place(draft, node, translated(tree, node, horizontal ? delta : 0, horizontal ? 0 : delta));
  }
  if (draft.touched.size === 0) return unchangedResult(document);
  return success(finish(draft), draft, []);
}

/**
 * `distributeNodes`: at least 3 nodes. They sort by box centre on the axis, ties by document
 * pre-order; the first and last stay; with span `S = last.max − first.min` and
 * `gap = (S − Σ sizes) / (n − 1)` (sizes summed in sorted order, `gap` possibly negative), each
 * next box's min is the previous box's new max plus `gap`. A page-root node with rotation 0 sets
 * that min exactly; any other node moves by the difference from its box's min.
 */
export function distributeNodes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'distributeNodes' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const axis = command.axis;
  const checked = arranged(document, command.ids, context, () =>
    axis === 'horizontal' || axis === 'vertical' ? null : fail('editor.invalid-command', '/axis'),
  );
  if ('ok' in checked) return checked;
  const { tree, roots } = checked;
  if (roots.length < 3) return fail('editor.too-few-nodes');
  const order = preorder(document, tree, context.activePage);
  const horizontal = axis === 'horizontal';
  const entries = roots
    .map((id) => {
      const box = boundsOf(document, [id], context.booleans)!;
      const [min, size] = horizontal ? [box.x, box.width] : [box.y, box.height];
      return { id, min, size, centre: min + size / 2, order: order.get(id)! };
    })
    .sort((a, b) => a.centre - b.centre || a.order - b.order);
  let total = 0;
  for (const entry of entries) total += entry.size;
  const first = entries[0]!;
  const last = entries[entries.length - 1]!;
  const span = last.min + last.size - first.min;
  const gap = (span - total) / (entries.length - 1);
  const draft = new Draft(document);
  // V-34 section 4.1: the targets are drop-order candidates in an auto-layout frame.
  for (const id of entries.map((entry) => entry.id)) draft.markPlaced(id);
  let previous = first.min + first.size;
  for (const entry of entries.slice(1, -1)) {
    const min = previous + gap;
    const node = document.nodes[entry.id]!;
    if (
      tree.page(node.parent) !== undefined &&
      node.rotation === 0 &&
      !hasInnerContentBox(node, (child) => document.nodes[child], context.booleans)
    ) {
      // A page-root node with rotation 0 sets its min exactly, as align does (its box's min is
      // its own `x` or `y`).
      place(draft, node, horizontal ? { ...node.frame, x: min } : { ...node.frame, y: min });
    } else {
      const delta = min - entry.min;
      place(draft, node, translated(tree, node, horizontal ? delta : 0, horizontal ? 0 : delta));
    }
    previous = min + entry.size;
  }
  if (draft.touched.size === 0) return unchangedResult(document);
  return success(finish(draft), draft, []);
}

/**
 * What a flipped root turns over with (V53-E2): the free roots together (`''`), a direct child of
 * an auto-layout frame alone, and the roots of one group that auto layout places together. An
 * absolute child, or a layer in an absolute group, is free (V78-E1).
 */
function flipUnit(document: DocumentV8, id: string): string {
  const node = document.nodes[id]!;
  const parent = document.nodes[node.parent];
  if (autoLayoutOf(parent) !== null) return isAbsolute(node) ? '' : id;
  let outer = node;
  let up = parent;
  while (isGroup(up)) {
    outer = up;
    up = document.nodes[up.parent];
  }
  return isGroup(parent) && autoLayoutOf(up) !== null && !isAbsolute(outer) ? parent.id : '';
}

/**
 * `flipNodes` (V-53 contract, section 2): each root is mirrored about the centre of the union box
 * of its flip unit, through its own parent space, by the V-24 rules (`reflectNode`). The roots are
 * not marked as placed, so an auto-layout frame keeps their order (V53-E5).
 */
export function flipNodes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'flipNodes' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const axis = command.axis;
  const checked = arranged(document, command.ids, context, () =>
    axis === 'horizontal' || axis === 'vertical' ? null : fail('editor.invalid-command', '/axis'),
  );
  if ('ok' in checked) return checked;
  const refused = refusedSection(document, command.ids);
  if (refused !== null) return refused;
  const units = new Map<string, string[]>();
  for (const id of checked.roots) {
    const unit = flipUnit(document, id);
    units.set(unit, [...(units.get(unit) ?? []), id]);
  }
  const horizontal = axis === 'horizontal';
  const draft = new Draft(document);
  for (const ids of units.values()) {
    const box = boundsOf(document, ids, context.booleans)!;
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const map = scaleAbout(horizontal ? -1 : 1, horizontal ? 1 : -1, centre);
    for (const id of ids) {
      const node = document.nodes[id]!;
      mapNodeInPageSpace(draft, id, map);
      // A variant flipped itself is mirrored, not only moved as a member of a flipped set (E3).
      if (node.type === 'symbol' && document.nodes[node.parent]?.type === 'symbolSet') {
        mirrorContent(draft, id, horizontal, !horizontal);
      }
      // Turned over about its own box, a node stays exactly where it is.
      if (
        ids.length === 1 &&
        !hasInnerContentBox(node, (child) => document.nodes[child], context.booleans)
      ) {
        draft.set({ ...draft.node(id)!, frame: node.frame });
      }
    }
  }
  const result = success(finish(draft), draft, []);
  if (!result.ok) return result;
  // The mirror rewrites every node it visits, so "no change" compares values (E6).
  const same = [...draft.touched].every(
    (id) => JSON.stringify(result.document.nodes[id]) === JSON.stringify(document.nodes[id]),
  );
  return same ? unchangedResult(document) : result;
}

/**
 * The children of one parent after `op` on the `listed` ones: `front` and `back` move them to
 * the top or bottom in their relative order; `forward` moves each maximal run of listed children
 * above the next unlisted sibling above it, `backward` below the next one below it, so runs never
 * pass each other. The last child is on top.
 */
function reordered(children: readonly string[], listed: ReadonlySet<string>, op: ReorderOp) {
  const ins = children.filter((id) => listed.has(id));
  const outs = children.filter((id) => !listed.has(id));
  if (op === 'front') return [...outs, ...ins];
  if (op === 'back') return [...ins, ...outs];
  // Tokens bottom to top: each maximal run of listed children, and each unlisted child alone.
  const tokens: { run: boolean; ids: string[] }[] = [];
  for (const id of children) {
    const previous = tokens[tokens.length - 1];
    if (listed.has(id) && previous?.run === true) previous.ids.push(id);
    else tokens.push({ run: listed.has(id), ids: [id] });
  }
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    const next = tokens[i + 1];
    // Forward: a run trades places with the unlisted child above it; backward: an unlisted
    // child trades places with the run above it (the run moves below it).
    const swap = next !== undefined && (op === 'forward' ? token.run : next.run);
    if (swap) {
      out.push(...next.ids, ...token.ids);
      i += 1;
    } else {
      out.push(...token.ids);
    }
  }
  return out;
}

/**
 * `reorderNodes`: within each node's own parent, several parents independently. A result that
 * leaves a mask group with a non-path first child fails with `editor.invalid-mask-source`.
 */
export function reorderNodes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'reorderNodes' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const op = command.op;
  const checked = arranged(document, command.ids, context, () =>
    OPS.includes(op) ? null : fail('editor.invalid-command', '/op'),
  );
  if ('ok' in checked) return checked;
  const { tree, roots } = checked;
  const byParent = new Map<string, Set<string>>();
  for (const id of roots) {
    const parent = document.nodes[id]!.parent;
    const set = byParent.get(parent) ?? new Set<string>();
    set.add(id);
    byParent.set(parent, set);
  }
  const draft = new Draft(document);
  for (const [parent, listed] of byParent) {
    const children = childrenOf(tree, parent);
    const next = reordered(children, listed, op);
    if (next.every((id, i) => id === children[i])) continue;
    draft.setChildren(parent, next);
    // The moved nodes are listed as touched, as for a reorder by `moveNodes`.
    next.forEach((id, i) => {
      if (id !== children[i]) draft.setChecked(draft.node(id)!, true);
    });
  }
  if (draft.touched.size === 0) return unchangedResult(document);
  return success(finish(draft), draft, []);
}

/**
 * `nudgeNodes`: each node moves by the page vector `(dx, dy)` turned into its parent space; a
 * page-root node sets `x + dx` and `y + dy` exactly.
 */
export function nudgeNodes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'nudgeNodes' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { dx, dy } = command as { dx: unknown; dy: unknown };
  const checked = arranged(document, command.ids, context, () => {
    if (typeof dx !== 'number' || !Number.isFinite(dx))
      return fail('editor.invalid-command', '/dx');
    if (typeof dy !== 'number' || !Number.isFinite(dy))
      return fail('editor.invalid-command', '/dy');
    return null;
  });
  if ('ok' in checked) return checked;
  const { tree, roots } = checked;
  const draft = new Draft(document);
  // V-34 section 4.1: the targets are drop-order candidates in an auto-layout frame.
  for (const id of roots) draft.markPlaced(id);
  for (const id of roots) {
    const node = document.nodes[id]!;
    place(draft, node, translated(tree, node, dx as number, dy as number));
  }
  if (draft.touched.size === 0) return unchangedResult(document);
  return success(finish(draft), draft, []);
}

/**
 * `duplicateNodes` (section 4.3, S8): every check runs on a build with placeholder IDs first, so
 * a failed command draws no ID. That build also gives the copies' paint order in the result, and
 * the IDs are then drawn root by root in that order, each subtree in pre-order (a container
 * before its children, in `children` order), so the drawn order is the returned order. Each copy
 * goes into its original's parent directly above the topmost original of that parent, the
 * copies of one parent in their originals' relative order, and moves by the page `offset`. A
 * duplicated `symbol` is a new, independent source; a duplicated instance is an instance of the
 * same source, or of the source's copy when the source is duplicated with it (M7 contract,
 * section 6).
 */
export function duplicateNodes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'duplicateNodes' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const offset: unknown = command.offset;
  const checked = arranged(document, command.ids, context, () =>
    offset === undefined || isPoint(offset) ? null : fail('editor.invalid-command', '/offset'),
  );
  if ('ok' in checked) return checked;
  const { tree } = checked;
  const order = preorder(document, tree, context.activePage);
  const move = (offset as PagePoint | undefined) ?? { x: 0, y: 0 };
  const build = (roots: readonly string[], ids: readonly string[]) =>
    buildDuplicate(document, tree, context.activePage, roots, ids, move, finish);
  // The trial: roots in the originals' paint order, with placeholders no page or node has.
  const roots = [...checked.roots].sort((a, b) => order.get(a)! - order.get(b)!);
  const count = roots.reduce((sum, root) => sum + subtree(tree, root).length, 0);
  const placeholders = placeholderIds(document, count);
  const trial = build(roots, placeholders);
  if (!trial.ok) {
    // A failure in a copy is reported at its original.
    const originals = roots.flatMap((root) => subtree(tree, root));
    return remapFailure(trial, placeholders, originals);
  }
  // The originals in their copies' paint order in the result.
  const rootOf = new Map(roots.map((root, i) => [trial.ids[i]!, root] as const));
  const painted = trial.created.map((copy) => rootOf.get(copy)!);
  const ids = drawIds(document, context.ids, count);
  if (ids === null) return fail('editor.duplicate-id');
  const result = build(painted, ids);
  if (!result.ok) return result;
  const { document: next, touched, created } = result;
  const copies = painted.map((root, i) => [root, result.ids[i]!] as const);
  return { ok: true, document: next, touched, created, copies };
}

type Duplicate =
  (Extract<EditResult, { ok: true }> & Readonly<{ ids: readonly string[] }>) | Failure;

/**
 * The duplicate of `roots` with `ids` for their subtrees, root by root in `roots` order, each in
 * pre-order. `ids` of the result is each root's copy in `roots` order; `created` is the copies'
 * roots in the result's paint order.
 */
function buildDuplicate(
  document: DocumentV8,
  tree: TreeView,
  page: string,
  roots: readonly string[],
  ids: readonly string[],
  offset: PagePoint,
  finish: Finish,
): Duplicate {
  const originals = roots.flatMap((root) => subtree(tree, root));
  const copyOf = new Map(originals.map((id, i) => [id, ids[i]!] as const));
  const rootSet = new Set(roots);
  const draft = new Draft(document);
  for (const id of originals) {
    const node = document.nodes[id]!;
    const copy = renamed(
      document,
      node,
      rootSet.has(id) ? node.parent : copyOf.get(node.parent)!,
      copyOf,
    );
    if (rootSet.has(id)) copy.frame = translated(tree, node, offset.x, offset.y);
    draft.set(copy as NodeV8);
    draft.markCopied(copy.id as string);
  }
  const parents = [...new Set(roots.map((id) => document.nodes[id]!.parent))];
  for (const parent of parents) {
    const siblings = childrenOf(tree, parent);
    const listed = siblings.filter((id) => rootSet.has(id));
    const top = siblings.indexOf(listed[listed.length - 1]!) + 1;
    draft.setChildren(
      parent,
      inserted(
        siblings,
        top,
        listed.map((id) => copyOf.get(id)!),
      ),
    );
  }
  const copies = roots.map((id) => copyOf.get(id)!);
  const deep = treeDepthViolation(draft, copies);
  if (deep !== null) return fail('document.invalid-field', nodePath(deep, '/parent'));
  const result = success(finish(draft), draft, [], copies);
  if (!result.ok) return result;
  const placed = preorder(result.document, documentTree(result.document), page);
  const created = [...copies].sort((a, b) => placed.get(a)! - placed.get(b)!);
  return { ...result, created, ids: copies };
}

/**
 * A copy of `node` under `parent` with its own ID and every node reference renamed by `copyOf`. A
 * copied instance refers to the copy of its source when the source is copied too, else to the
 * same source (M7 contract, section 6, M7-Q10 (a)), and so do its overrides (V122-C5). The preferred
 * components of a copied component follow V171-K4.
 */
function renamed(
  document: DocumentV8,
  node: NodeV8,
  parent: string,
  copyOf: ReadonlyMap<string, string>,
): Record<string, unknown> {
  // An instance's overrides then name the copies of the source's nodes (M6a section 9, M7-T3).
  const own =
    node.type === 'instance'
      ? renamedReferences(nodesOf(document), node, copyOf)
      : copiedPreferred(node, document.nodes, copyOf, document);
  const copy: Record<string, unknown> = { ...own, id: copyOf.get(node.id)!, parent };
  if (isContainer(node)) copy.children = node.children.map((child) => copyOf.get(child)!);
  return copy;
}

/** V55-C4: `<name> copy`, then `<name> copy 2` and so on, the first that no page has. */
function copyName(document: DocumentV8, name: string): string {
  const taken = new Set(document.pages.map((page) => page.name));
  let candidate = `${name} copy`;
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${name} copy ${n}`;
  return candidate;
}

/**
 * `duplicatePage` (V-55 contract): an exact copy of the page directly after it. The copied nodes
 * are renamed copies of valid ones, so the build skips `Draft.finish`, whose refit and layout
 * could change them, and passes the checks of `success` (V55-C5). As in `duplicateNodes`, these
 * run on placeholder IDs first; IDs are drawn for the page, then its nodes in pre-order.
 */
export function duplicatePage(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'duplicatePage' }>,
  context: EditContext,
  expansions: ExpansionCache,
): EditResult {
  if (typeof command.id !== 'string') return fail('editor.invalid-command', '/id');
  const index = document.pages.findIndex((entry) => entry.id === command.id);
  if (index < 0) return fail('editor.unknown-page');
  const page = document.pages[index]!;
  const tree = documentTree(document);
  const originals = [page.id, ...page.children.flatMap((child) => subtree(tree, child))];
  const name = copyName(document, page.name);
  const build = (ids: readonly string[]) => {
    const copyOf = new Map(originals.map((id, i) => [id, ids[i]!] as const));
    const draft = new Draft(document);
    for (const id of originals.slice(1)) {
      const node = document.nodes[id]!;
      draft.setChecked(renamed(document, node, copyOf.get(node.parent)!, copyOf) as NodeV8, true);
    }
    const children = page.children.map((child) => copyOf.get(child)!);
    const copy = { ...page, id: ids[0]!, name, children };
    draft.setPages(inserted(document.pages, index + 1, [copy]));
    // `finish` normally sets it, and `success` checks the expansions only when it is set.
    draft.expansions = expansions;
    return success(draft.document(), draft, [copy.id]);
  };
  const placeholders = placeholderIds(document, originals.length);
  const trial = build(placeholders);
  if (!trial.ok) return remapFailure(trial, placeholders, originals);
  const ids = drawIds(document, context.ids, originals.length);
  if (ids === null) return fail('editor.duplicate-id');
  return build(ids);
}
