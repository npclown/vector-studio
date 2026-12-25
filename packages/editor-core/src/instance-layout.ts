import { validateNode, type NodeV8, type TextNodeV8 } from '@vector-studio/model';
import {
  autoLayoutOf,
  constrainAbsolute,
  isAbsolute,
  layoutFrame,
  type LayoutEnv,
} from './auto-layout.js';
import { samePlacement } from './draft.js';
import { refitGroup, type WritableTree } from './resize.js';
import { refitFrame, type TextLayouter } from './text.js';
import { isContainer, isGroup } from './tree.js';

// The layout step of an instance expansion (V-124 contract, section 3): after the overrides of one
// level, and before the instance's scale, the auto-layout frames around the changed layers of one
// direct child of the source lay out again, and the groups around them refit, as the edit draft
// does when the same change is made in the source (`Draft.refit`).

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
}>;

/** A text a settle would measure does not pass the field rules. */
class InvalidTextError extends Error {
  constructor(readonly id: string) {
    super('editor.invalid-expansion');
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
 */
export function layoutStep(
  tree: WritableTree,
  stored: readonly NodeV8[],
  texts: readonly string[],
  { layout, onLayout, onMeasure }: StepEnv,
): StepResult {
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
    const moved = !samePlacement(old, now);
    if (isGroup(parent)) {
      if (moved) pending.add(old.parent);
    } else if (autoLayoutOf(parent) !== null && !isAbsolute(now)) {
      const seeds = old.visible !== now.visible || (moved && now.visible);
      if (seeds) pending.add(old.parent);
    }
  }
  if (pending.size === 0) return { pending: false, measured, failed: null };
  // L4.
  const laidOut = new Set<string>();
  const env: LayoutEnv = {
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
  /** The deepest of `ids` (`sign` 1) or the outermost (-1), the first of several. */
  const extreme = (ids: ReadonlySet<string>, sign: 1 | -1): string => {
    let best = '';
    let depth = -Infinity;
    for (const id of ids) {
      const own = sign * depths.get(id)!;
      if (own > depth) [best, depth] = [id, own];
    }
    return best;
  };
  try {
    while (pending.size > 0) {
      const id = extreme(pending, 1);
      pending.delete(id);
      const before = tree.node(id)!;
      if (autoLayoutOf(before) !== null) layoutFrame(env, id);
      else refitGroup(tree, id);
      const after = tree.node(id)!;
      if (samePlacement(before, after)) continue;
      const parent = tree.node(after.parent);
      if (isGroup(parent) || (autoLayoutOf(parent) !== null && !isAbsolute(after))) {
        pending.add(after.parent);
      }
    }
    // The absolute children follow their constraints, outer frames first (V78-P2).
    const sizes = new Map(stored.map((node) => [node.id, node.frame]));
    while (laidOut.size > 0) {
      const id = extreme(laidOut, -1);
      const owner = tree.node(id)!;
      const size = sizes.get(id)!;
      const { width, height } = owner.frame;
      if (isContainer(owner) && (size.width !== width || size.height !== height)) {
        for (const child of owner.children) {
          if (isAbsolute(tree.node(child))) constrainAbsolute(env, child, size, { width, height });
        }
      }
      laidOut.delete(id);
    }
  } catch (error) {
    if (!(error instanceof InvalidTextError)) throw error;
    return { pending: true, measured, failed: error.id };
  }
  return { pending: true, measured, failed: null };
}
