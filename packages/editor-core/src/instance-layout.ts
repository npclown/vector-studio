import {
  validateNode,
  type NodeV8,
  type SymbolNodeV8,
  type TextNodeV8,
} from '@vector-studio/model';
import {
  autoLayoutOf,
  constrainAbsolute,
  isAbsolute,
  layoutFrame,
  layoutSizingOf,
  takesFill,
  type LayoutEnv,
} from './auto-layout.js';
import { samePlacement } from './draft.js';
import type { NodeAt } from './override-paths.js';
import { refitGroup, type Size, type WritableTree } from './resize.js';
import { refitFrame, type TextLayouter } from './text.js';
import { isContainer, isGroup } from './tree.js';

// The layout step of an instance expansion (V-124 contract, section 3): after the overrides of one
// level, and before the instance's scale, the auto-layout frames around the changed layers of one
// direct child of the source lay out again, and the groups around them refit, as the edit draft
// does when the same change is made in the source (`Draft.refit`).
//
// The root layout of an instance of a component with auto layout (V-125 contract, section 5): its
// content is laid out in the instance's box in place of the scale. One layout runs over all direct
// children, after the step of each, and the absolute children are placed once, after it.

/** What the step needs besides the tree. */
export type StepEnv = Readonly<{
  /** Measures a text; absent, every measure is skipped (V124-L6). */
  layout: TextLayouter | undefined;
  /** Called for every layout of a frame, those inside a settle included (section 6). */
  onLayout: () => void;
  /** Called before every measure. */
  onMeasure: () => void;
}>;

export type StepResult = Readonly<{
  /** Whether a frame or group was pending (V124-L3). */
  pending: boolean;
  /** Whether a text was measured, which ties the result to a text layout generation (L6). */
  measured: boolean;
  /** The text that failed the field rules before a measure (L6), or null. */
  failed: string | null;
  /** The frames laid out, whose absolute children a layout component places after its own. */
  laidOut: ReadonlySet<string>;
}>;

export type RootResult = Readonly<{
  /** Whether the component's own layout ran (V125-X2). */
  pending: boolean;
  measured: boolean;
  failed: string | null;
}>;

/** A text a settle would measure does not pass the field rules. */
class InvalidTextError extends Error {
  constructor(readonly id: string) {
    super('editor.invalid-expansion');
  }
}

/** The engine's view of an expansion. */
function layoutEnv(
  tree: WritableTree,
  { layout, onLayout }: StepEnv,
  measure: TextLayouter,
  laidOut: Set<string>,
): LayoutEnv {
  return {
    tree,
    measure:
      layout === undefined
        ? undefined
        : (node) => {
            const result = validateNode(node);
            if (!result.ok) throw new InvalidTextError(node.id);
            return measure(result.node as TextNodeV8);
          },
    skipsMissingLayouter: true,
    laidOut,
    onLayout,
  };
}

/** Whether a child changed from `old` to `now` makes its auto-layout parent lay out (V124-L3). */
function seeds(old: NodeV8, now: NodeV8): boolean {
  if (isAbsolute(now)) return false;
  return old.visible !== now.visible || (now.visible && !samePlacement(old, now));
}

/**
 * The absolute children of the frames `waiting` follow their constraints from the stored size of
 * their frame to its size now, outer frames first (V78-P2).
 */
function placeAbsolutes(
  env: LayoutEnv,
  waiting: Set<string>,
  storedSize: (id: string) => Size,
): void {
  const { tree } = env;
  const depth = (id: string) => {
    let levels = 0;
    for (let at = tree.node(id); at !== undefined; at = tree.node(at.parent)) levels += 1;
    return levels;
  };
  while (waiting.size > 0) {
    let id = '';
    let least = Infinity;
    for (const other of waiting) {
      const own = depth(other);
      if (own < least) [id, least] = [other, own];
    }
    const owner = tree.node(id)!;
    const size = storedSize(id);
    const { width, height } = owner.frame;
    if (isContainer(owner) && (size.width !== width || size.height !== height)) {
      for (const child of owner.children) {
        if (isAbsolute(tree.node(child))) constrainAbsolute(env, child, size, { width, height });
      }
    }
    waiting.delete(id);
  }
}

/** Whether a layout frame reads the box of text `id` (V124-L2). */
function isRead(tree: WritableTree, id: string): boolean {
  let node = tree.node(id)!;
  for (;;) {
    if (!node.visible) return false;
    const parent = tree.node(node.parent);
    if (autoLayoutOf(parent) !== null) return !isAbsolute(node);
    if (!isGroup(parent)) return false;
    node = parent;
  }
}

/**
 * Runs the step on `tree`, which holds the subtree of one direct child of a source with the
 * overrides of this level applied. `stored` are the source's own nodes of that subtree, in
 * pre-order; `texts` the texts whose runs the instance set. The caller validates what changed.
 * With `root`, a source with auto layout, `tree` holds it too: its direct children are measured as
 * those of a frame (V125-X1), and it and the absolute children are left to `layoutRoot`.
 */
export function layoutStep(
  tree: WritableTree,
  stored: readonly NodeV8[],
  texts: readonly string[],
  root: SymbolNodeV8 | null,
  stepEnv: StepEnv,
): StepResult {
  const { layout, onMeasure } = stepEnv;
  let measured = false;
  const measure = (node: TextNodeV8) => {
    measured = true;
    onMeasure();
    return layout!(node);
  };
  // L2. The override step has checked these texts.
  if (layout !== undefined) {
    for (const id of texts) {
      const node = tree.node(id);
      if (node?.type !== 'text' || node.sizing === 'fixed' || !isRead(tree, id)) continue;
      const frame = refitFrame(node, measure(node));
      if (frame !== node.frame) tree.set({ ...node, frame });
    }
  }
  // L3.
  const depths = new Map<string, number>();
  const pending = new Set<string>();
  for (const old of stored) {
    depths.set(old.id, (depths.get(old.parent) ?? 0) + 1);
    const now = tree.node(old.id)!;
    if (now === old) continue;
    const parent = tree.node(old.parent);
    if (isGroup(parent)) {
      if (!samePlacement(old, now)) pending.add(old.parent);
    } else if (autoLayoutOf(parent) !== null && seeds(old, now)) {
      if (old.parent !== root?.id) pending.add(old.parent);
    }
  }
  const laidOut = new Set<string>();
  if (pending.size === 0) return { pending: false, measured, failed: null, laidOut };
  // L4.
  const env = layoutEnv(tree, stepEnv, measure, laidOut);
  try {
    while (pending.size > 0) {
      // The deepest, the first of several.
      let id = '';
      let depth = 0;
      for (const other of pending) {
        const own = depths.get(other)!;
        if (own > depth) [id, depth] = [other, own];
      }
      pending.delete(id);
      const before = tree.node(id)!;
      if (autoLayoutOf(before) !== null) layoutFrame(env, id);
      else refitGroup(tree, id);
      const after = tree.node(id)!;
      if (samePlacement(before, after) || after.parent === root?.id) continue;
      const parent = tree.node(after.parent);
      if (isGroup(parent) || (autoLayoutOf(parent) !== null && !isAbsolute(after))) {
        pending.add(after.parent);
      }
    }
    if (root === null) {
      const sizes = new Map(stored.map((node) => [node.id, node.frame]));
      placeAbsolutes(env, laidOut, (id) => sizes.get(id)!);
    }
  } catch (error) {
    if (!(error instanceof InvalidTextError)) throw error;
    return { pending: true, measured, failed: error.id, laidOut };
  }
  return { pending: true, measured, failed: null, laidOut };
}

/**
 * Whether the content of an instance of `source`, a component with auto layout, lays out in the
 * instance's box of `size` (V125-X2): `now` gives the direct children after the overrides and the
 * step, `storedAt` as the document holds them.
 */
export function rootPending(
  source: SymbolNodeV8,
  size: Size,
  now: NodeAt,
  storedAt: NodeAt,
): boolean {
  if (size.width !== source.frame.width || size.height !== source.frame.height) return true;
  if (source.children.some((id) => seeds(storedAt(id)!, now(id)!))) return true;
  // The box has room for a child that fills an axis on which the component hugs.
  const sizing = layoutSizingOf(source);
  return (['horizontal', 'vertical'] as const).some(
    (axis) =>
      sizing[axis] === 'hug' &&
      source.children.some((id) => {
        const child = now(id)!;
        return child.visible && !isAbsolute(child) && takesFill(child, axis);
      }),
  );
}

/**
 * Lays out the content of an instance of `source`, a component with auto layout, in the instance's
 * box of `size` where `rootPending` holds (V125-X1, X2), and then places the absolute children of
 * every frame laid out, by it or by the steps (`laidOut`), and the component's own. `tree` holds
 * the subtrees of all direct children after their steps, `storedAt` the document's nodes. The
 * caller validates what changed.
 */
export function layoutRoot(
  tree: WritableTree,
  source: SymbolNodeV8,
  size: Size,
  storedAt: NodeAt,
  laidOut: Iterable<string>,
  stepEnv: StepEnv,
): RootResult {
  let measured = false;
  const waiting = new Set(laidOut);
  const measure = (node: TextNodeV8) => {
    measured = true;
    stepEnv.onMeasure();
    return stepEnv.layout!(node);
  };
  const env = layoutEnv(tree, stepEnv, measure, waiting);
  // X1: the box is given, and the component's limits bound only a size its content decides.
  const { layoutSizing: _sizing, layoutLimits: _limits, ...box } = source;
  void [_sizing, _limits];
  const { width, height } = size;
  tree.set({ ...box, frame: { x: 0, y: 0, width, height }, rotation: 0 });
  const pending = rootPending(source, size, (id) => tree.node(id), storedAt);
  try {
    if (pending) layoutFrame(env, source.id);
    placeAbsolutes(env, waiting, (id) => storedAt(id)!.frame);
  } catch (error) {
    if (!(error instanceof InvalidTextError)) throw error;
    return { pending, measured, failed: error.id };
  }
  return { pending, measured, failed: null };
}
