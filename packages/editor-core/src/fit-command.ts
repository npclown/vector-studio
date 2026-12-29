import type { DocumentV8, Frame, LayoutSizing, NodeV8 } from '@vector-studio/model';
import { arranged, preorder, unchangedResult, type Finish } from './arrange.js';
import { autoLayoutOf, isAbsolute, layoutSizingOf, takesLimits } from './auto-layout.js';
import { Draft, withSizing, type AbsoluteStart } from './draft.js';
import { success, type EditContext, type EditResult } from './edit-support.js';
import { boundsOfChildren, refitContainer } from './resize.js';
import { documentTree, isFrameLike, subtree, treeDepth } from './tree.js';
import type { DocumentCommand } from './types.js';

// Resize to fit (V-156 contract, C4 to C6): a frame's box becomes the box of its children.

/** A frame's box and its children's count as equal within this, times 1 + the largest number. */
const FITS = 1e-9;

/** Whether `node` flows in an auto-layout parent; a hidden one counts as flowing (C4, C5). */
const flows = (document: DocumentV8, node: NodeV8): boolean =>
  autoLayoutOf(document.nodes[node.parent]) !== null && !isAbsolute(node);

/**
 * Whether `fitFrames` changes frames such as `node` (V156-C4): a frame, component or set with
 * children, without auto layout and without size limits that its auto-layout parent applies.
 */
export function isFittingFrame(document: DocumentV8, node: NodeV8 | undefined): boolean {
  if (node === undefined || !isFrameLike(node)) return false;
  if (node.children.length === 0 || autoLayoutOf(node) !== null) return false;
  return !takesLimits(node, 'horizontal', flows(document, node), false);
}

/** Whether the frame's box is its children's already, up to rounding. */
function fits(frame: Frame, bounds: Frame): boolean {
  const numbers = [bounds.x, bounds.y, bounds.width, bounds.height, frame.width, frame.height];
  const tolerance = FITS * (1 + Math.max(...numbers.map(Math.abs)));
  return [bounds.x, bounds.y, bounds.width - frame.width, bounds.height - frame.height].every(
    (difference) => Math.abs(difference) <= tolerance,
  );
}

/**
 * The frames, deepest first and in paint order within a depth, in the steps that fit them: frames
 * of one parent go together, since none of them can change another or its children. An absolute
 * child of an auto-layout frame goes alone, because its siblings' sizes move its constraints.
 */
function steps(document: DocumentV8, frames: readonly string[]): readonly string[][] {
  const parted = (id: string) => {
    const node = document.nodes[id]!;
    return autoLayoutOf(document.nodes[node.parent]) !== null && isAbsolute(node);
  };
  const all: string[][] = [];
  let open: string | null = null;
  for (const id of frames) {
    const parent = parted(id) ? null : document.nodes[id]!.parent;
    if (parent !== null && parent === open) all.at(-1)!.push(id);
    else all.push([id]);
    open = parent;
  }
  return all;
}

/** `node` without the bindings that `now`, its later state, has lost. */
function withoutDetached(node: NodeV8, now: NodeV8): NodeV8 {
  const all = Object.entries(node.bindings ?? {});
  const kept = all.filter(
    ([key]) => now.bindings !== undefined && Object.hasOwn(now.bindings, key),
  );
  if (kept.length === all.length) return node;
  const { bindings: _bindings, ...rest } = node;
  void _bindings;
  return kept.length === 0 ? rest : { ...rest, bindings: Object.fromEntries(kept) };
}

/**
 * What a gesture keeps of the absolute children that the layouts mapped from `before` to `after`
 * (V78-P2), so that its next update maps them from here and not from a squashed state. One that
 * holds a fitted frame, or an instance whose size followed its component, starts from `after`.
 */
function absoluteStarts(
  before: DocumentV8,
  after: DocumentV8,
  touched: ReadonlySet<string>,
  fitted: ReadonlySet<string>,
  earlier: ReadonlyMap<string, AbsoluteStart> | undefined,
): ReadonlyMap<string, AbsoluteStart> {
  const starts = new Map<string, AbsoluteStart>();
  for (const id of touched) {
    const node = before.nodes[id]!;
    const owner = before.nodes[node.parent];
    if (owner === undefined || autoLayoutOf(owner) === null || !isAbsolute(node)) continue;
    const members = subtree(documentTree(before), id);
    const changed = (member: string) => before.nodes[member] !== after.nodes[member];
    if (!members.some(changed)) continue;
    const hugs = ({ type, layoutSizing }: NodeV8 & { layoutSizing?: LayoutSizing }) =>
      type === 'instance' &&
      (layoutSizing?.horizontal === 'hug' || layoutSizing?.vertical === 'hug');
    if (members.some((m) => fitted.has(m) || (changed(m) && hugs(before.nodes[m]!)))) continue;
    const result = members.map((member) => after.nodes[member]!);
    // An earlier update of the gesture mapped it already, and nothing changed it since.
    const last = earlier?.get(id);
    const same =
      last !== undefined &&
      last.result.length === members.length &&
      last.result.every((held, at) => held === before.nodes[members[at]!]);
    const { width, height } = owner.frame;
    const from = same ? last.nodes : members.map((member) => before.nodes[member]!);
    starts.set(id, {
      size: same ? last.size : { width, height },
      nodes: from.map((held, at) => withoutDetached(held, result[at]!)),
      result,
    });
  }
  return starts;
}

/**
 * `fitFrames` (V156-C5): each listed frame that fits and flows stops filling, then each takes its
 * children's box, deepest first. Every step runs its whole `finish` before the next one measures;
 * `finish` refits groups also inside a gesture.
 */
export function fitFrames(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'fitFrames' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const checked = arranged(document, command.ids, context, () => null);
  if ('ok' in checked) return checked;
  const { tree } = checked;
  const frames = command.ids.filter((id) => isFittingFrame(document, document.nodes[id]));
  const depths = new Map(frames.map((id) => [id, treeDepth(tree, id)]));
  const order = preorder(document, tree, context.activePage);
  frames.sort((a, b) => depths.get(b)! - depths.get(a)! || order.get(a)! - order.get(b)!);

  let current = document;
  const touched = new Set<string>();
  const placed = new Set<string>();
  const indexed = new Map<string, boolean>();
  /** Applies `edit` to the document as it is now; a result only when it fails. */
  const step = (edit: (draft: Draft) => void): EditResult | null => {
    const draft = new Draft(current);
    edit(draft);
    if (draft.touched.size === 0) return null;
    const result = success(finish(draft), draft, []);
    if (!result.ok) return result;
    current = result.document;
    result.touched.forEach((id) => touched.add(id));
    result.placed?.forEach((id) => placed.add(id));
    result.indexed?.forEach(([id, keep]) => indexed.set(id, keep));
    return null;
  };
  const fit = (draft: Draft, id: string) => {
    const bounds = boundsOfChildren(draft, id);
    if (bounds !== null && !fits(draft.node(id)!.frame, bounds)) refitContainer(draft, id, bounds);
  };

  const failed = step((draft) => {
    for (const id of frames) {
      const node = document.nodes[id]!;
      const { horizontal, vertical } = layoutSizingOf(node);
      if (!flows(document, node) || (horizontal !== 'fill' && vertical !== 'fill')) continue;
      const fixed = (axis: typeof horizontal): typeof horizontal =>
        axis === 'fill' ? 'fixed' : axis;
      draft.set(withSizing(node, { horizontal: fixed(horizontal), vertical: fixed(vertical) }));
    }
  });
  if (failed !== null) return failed;
  for (const ids of steps(document, frames)) {
    const result = step((draft) => ids.forEach((id) => fit(draft, id)));
    if (result !== null) return result;
  }
  if (touched.size === 0) return unchangedResult(document);
  const { gestureOrigin } = context;
  const starts =
    gestureOrigin === undefined
      ? new Map()
      : absoluteStarts(document, current, touched, new Set(frames), gestureOrigin.starts);
  return {
    ok: true,
    document: current,
    touched: [...touched],
    created: [],
    ...(starts.size === 0 ? {} : { starts }),
    ...(placed.size === 0 && indexed.size === 0
      ? {}
      : { placed: [...placed], indexed: [...indexed] }),
  };
}
