import {
  validateNode,
  withinLimits,
  type InstanceNodeV8,
  type NodeV8,
  type SymbolNodeV8,
} from '@vector-studio/model';
import {
  anchoredResize,
  autoLayoutOf,
  constrainAbsolute,
  insetsOf,
  isBaselineRow,
  isAbsolute,
  layoutFrame,
  layoutSizingOf,
  takesFill,
  type Hugs,
  type LayoutEnv,
  type ShownContent,
} from './auto-layout.js';
import { samePlacement } from './draft.js';
import type { NodeAt } from './override-paths.js';
import { sameRoom, strokeRoom } from './stroke-room.js';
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
// children, after the step of each, and the absolute children are placed once, after it. On an axis
// on which the instance hugs in effect the layout gives the size instead of taking it.
//
// A nested instance that hugs in effect takes its content size when this level changes it, before
// any layout, and again whenever a layout resizes it (V125-X4). The expansion of its own content
// gives that size: `StepEnv.contentSize`.

/** The content size of a nested instance (V125-X3). */
export type ContentSize = Size &
  Readonly<{
    measured: boolean;
    /** Whether a text in it was not measured for want of a layouter. */
    unmeasured: boolean;
    /** The text in it that failed the field rules, or null. */
    failed: string | null;
  }>;

/** What the step needs besides the tree. */
export type StepEnv = Readonly<{
  /** Measures a text; absent, every measure is skipped (V124-L6). */
  layout: TextLayouter | undefined;
  /** The axes on which a nested instance hugs in effect. */
  hugs: (instance: InstanceNodeV8) => Hugs;
  /** Its content size, with its own size on the axes on which it does not hug in effect. */
  contentSize: (instance: InstanceNodeV8) => ContentSize;
  /** What it shows, for its baseline (V169-X4). */
  shown: (instance: InstanceNodeV8) => ShownContent | null;
  /** Called for every layout of a frame, those inside a settle included (section 6). */
  onLayout: () => void;
  /** Called before every measure. */
  onMeasure: () => void;
}>;

export type StepResult = Readonly<{
  /** Whether a frame or group was pending (V124-L3) or a nested instance changed size (V125-X4). */
  pending: boolean;
  /** Whether a text was measured, which ties the result to a text layout generation (L6). */
  measured: boolean;
  /** Whether a text was not measured for want of a layouter, which fails an edit (V125-H10). */
  unmeasured: boolean;
  /** The text that failed the field rules before a measure (L6), or null. */
  failed: string | null;
  /** The frames laid out, whose absolute children a layout component places after its own. */
  laidOut: ReadonlySet<string>;
}>;

export type RootResult = Readonly<{
  /** Whether the component's own layout ran (V125-X2). */
  pending: boolean;
  measured: boolean;
  unmeasured: boolean;
  failed: string | null;
  /**
   * The size of the laid-out box, without the least size of 1; the component's own when not
   * pending (V125-X3).
   */
  size: Size;
}>;

/** A text a settle would measure does not pass the field rules. */
class InvalidTextError extends Error {
  constructor(readonly id: string) {
    super('editor.invalid-expansion');
  }
}

/** The layouter of `stepEnv`, which has one, counted; `onMeasured` is called at every measure. */
function measurer({ layout, onMeasure }: StepEnv, onMeasured: () => void): TextLayouter {
  return (node) => {
    onMeasured();
    onMeasure();
    return layout!(node);
  };
}

/** `shown`, which tells of texts measured, and not measured, for what it gives at any level. */
export function watched(
  shown: ShownContent['shown'],
  onMeasured: () => void,
  onUnmeasured: () => void,
): ShownContent['shown'] {
  return (node) => {
    const content = shown(node);
    if (content === null) return null;
    if (content.measured) onMeasured();
    if (content.unmeasured) onUnmeasured();
    return { ...content, shown: watched(content.shown, onMeasured, onUnmeasured) };
  };
}

/**
 * The engine's view of an expansion; `onMeasured` is called when a text was measured, and
 * `onUnmeasured` when one was not for want of a layouter.
 */
function layoutEnv(
  tree: WritableTree,
  stepEnv: StepEnv,
  onMeasured: () => void,
  onUnmeasured: () => void,
  laidOut: Set<string>,
): LayoutEnv & Required<Pick<LayoutEnv, 'hugSize'>> {
  const { layout, onLayout, hugs, contentSize, shown } = stepEnv;
  const measure = measurer(stepEnv, onMeasured);
  return {
    tree,
    hugs,
    hugSize: (node) => {
      const { width, height, measured, unmeasured, failed } = contentSize(node);
      if (measured) onMeasured();
      if (unmeasured) onUnmeasured();
      if (failed !== null) throw new InvalidTextError(`${node.id}\u0000${failed}`);
      return { width, height };
    },
    shown: watched(shown, onMeasured, onUnmeasured),
    measure:
      layout === undefined
        ? undefined
        : (node) => {
            const result = validateNode(node);
            if (!result.ok) throw new InvalidTextError(node.id);
            // The node itself, whose request the text cache keeps.
            return measure(node);
          },
    onUnmeasured,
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
 * The baseline rows above node `id` that it can move the line of (V169-B5, X2): those with a
 * participant that is the node or holds it. A layout moves the lines of no other row: what it
 * changes lies below a node that the instance changed, and the deepest frame is laid out first.
 */
function* baselineRows(tree: WritableTree, id: string): Generator<string> {
  for (let node = tree.node(id); node !== undefined;) {
    const parent = tree.node(node.parent);
    if (node.visible && !isAbsolute(node) && isBaselineRow(parent)) yield node.parent;
    node = parent;
  }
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
 * pre-order; `texts` the texts whose runs or typography the instance set (V172-X3). The caller
 * validates what changed.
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
  const { layout } = stepEnv;
  let measured = false;
  let unmeasured = false;
  const laidOut = new Set<string>();
  const onMeasured = () => (measured = true);
  const env = layoutEnv(tree, stepEnv, onMeasured, () => (unmeasured = true), laidOut);
  // L2. The override step has checked these texts.
  const measure = measurer(stepEnv, onMeasured);
  for (const id of texts) {
    const node = tree.node(id);
    if (node?.type !== 'text' || node.sizing === 'fixed' || !isRead(tree, id)) continue;
    if (layout === undefined) {
      unmeasured = true;
      break;
    }
    const frame = refitFrame(node, measure(node));
    if (frame !== node.frame) tree.set({ ...node, frame });
  }
  // V125-X4.
  let resized = false;
  try {
    for (const old of stored) {
      const now = tree.node(old.id)!;
      if (now === old || now.type !== 'instance') continue;
      const { width, height } = env.hugSize(now);
      if (width === now.frame.width && height === now.frame.height) continue;
      tree.set({ ...now, frame: anchoredResize(now.frame, now.rotation, width, height) });
      resized = true;
    }
  } catch (error) {
    if (!(error instanceof InvalidTextError)) throw error;
    return { pending: true, measured, unmeasured, failed: error.id, laidOut };
  }
  // L3.
  const depths = new Map<string, number>();
  const pending = new Set<string>();
  for (const old of stored) {
    depths.set(old.id, (depths.get(old.parent) ?? 0) + 1);
    const now = tree.node(old.id)!;
    if (now === old) continue;
    // V169-X2: another stroke room, and a baseline row around any change.
    if (autoLayoutOf(now) !== null && !sameRoom(strokeRoom(old), strokeRoom(now))) {
      pending.add(old.id);
    }
    for (const row of baselineRows(tree, old.id)) if (row !== root?.id) pending.add(row);
    const parent = tree.node(old.parent);
    if (isGroup(parent)) {
      if (!samePlacement(old, now)) pending.add(old.parent);
    } else if (autoLayoutOf(parent) !== null && seeds(old, now)) {
      if (old.parent !== root?.id) pending.add(old.parent);
    }
  }
  if (pending.size === 0) return { pending: resized, measured, unmeasured, failed: null, laidOut };
  // L4.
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
      if (autoLayoutOf(before) !== null) {
        layoutFrame(env, id);
      } else refitGroup(tree, id);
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
    return { pending: true, measured, unmeasured, failed: error.id, laidOut };
  }
  return { pending: true, measured, unmeasured, failed: null, laidOut };
}

/**
 * Whether the content of an instance of `source`, a component with auto layout, lays out in the
 * instance's box of `size` (V125-X2), `hugs` telling the axes on which the instance hugs in effect,
 * where its size decides nothing: `now` gives the direct children after the overrides and the
 * step, `storedAt` the component's nodes as it holds them, and `changed` the direct children in
 * whose subtree the instance changes anything. `source` has the strokes the instance shows.
 */
export function rootPending(
  source: SymbolNodeV8,
  size: Size,
  hugs: Hugs,
  now: NodeAt,
  storedAt: NodeAt,
  changed: ReadonlySet<string>,
): boolean {
  if (!hugs.horizontal && size.width !== source.frame.width) return true;
  if (!hugs.vertical && size.height !== source.frame.height) return true;
  if (source.children.some((id) => seeds(storedAt(id)!, now(id)!))) return true;
  // V169-X2.
  if (!sameRoom(strokeRoom(storedAt(source.id)!), strokeRoom(source))) return true;
  if (isBaselineRow(source)) {
    for (const id of changed) {
      const child = now(id)!;
      if (child.visible && !isAbsolute(child)) return true;
    }
  }
  // The box has room for a child that fills an axis on which the component hugs.
  const sizing = layoutSizingOf(source);
  return (['horizontal', 'vertical'] as const).some(
    (axis) =>
      sizing[axis] === 'hug' &&
      !hugs[axis] &&
      source.children.some((id) => {
        const child = now(id)!;
        return child.visible && !isAbsolute(child) && takesFill(child, axis);
      }),
  );
}

/**
 * Lays out the content of an instance of `source`, a component with auto layout, in the instance's
 * box of `size`, or on an axis of `hugs` in the box its content makes, where `rootPending` holds
 * (V125-X1, X2), and then places the absolute children of
 * every frame laid out, by it or by the steps (`laidOut`), and the component's own. `tree` holds
 * the subtrees of all direct children after their steps, `storedAt` the component's nodes, `source`
 * and `changed` as for `rootPending`. The caller validates what changed.
 */
export function layoutRoot(
  tree: WritableTree,
  source: SymbolNodeV8,
  size: Size,
  hugs: Hugs,
  storedAt: NodeAt,
  changed: ReadonlySet<string>,
  laidOut: Iterable<string>,
  stepEnv: StepEnv,
): RootResult {
  let measured = false;
  let unmeasured = false;
  const waiting = new Set(laidOut);
  const env = layoutEnv(
    tree,
    stepEnv,
    () => (measured = true),
    () => (unmeasured = true),
    waiting,
  );
  tree.set(effectiveFrame(source, size, hugs));
  const pending = rootPending(source, size, hugs, (id) => tree.node(id), storedAt, changed);
  try {
    if (pending) layoutFrame(env, source.id);
    placeAbsolutes(env, waiting, (id) => storedAt(id)!.frame);
  } catch (error) {
    if (!(error instanceof InvalidTextError)) throw error;
    return { pending, measured, unmeasured, failed: error.id, size };
  }
  const { frame } = pending ? tree.node(source.id)! : source;
  const { width, height } = frame;
  return { pending, measured, unmeasured, failed: null, size: { width, height } };
}

/** `source` as the box of `size` around its content laid out for an instance (V169-X4). */
export function shownRootBox(source: SymbolNodeV8, size: Size, hugs: Hugs): SymbolNodeV8 {
  const { width, height } = size;
  return { ...effectiveFrame(source, size, hugs), frame: { x: 0, y: 0, width, height } };
}

/**
 * The box of the content (V125-X1): given, except on the axes of `hugs`, where the content decides
 * it within the component's limits, from the padding on.
 */
function effectiveFrame(source: SymbolNodeV8, size: Size, hugs: Hugs): SymbolNodeV8 {
  const { layoutSizing: _sizing, layoutLimits, ...rest } = source;
  void _sizing;
  const { minWidth, maxWidth, minHeight, maxHeight } = layoutLimits ?? {};
  const limits = {
    ...(hugs.horizontal && minWidth !== undefined ? { minWidth } : {}),
    ...(hugs.horizontal && maxWidth !== undefined ? { maxWidth } : {}),
    ...(hugs.vertical && minHeight !== undefined ? { minHeight } : {}),
    ...(hugs.vertical && maxHeight !== undefined ? { maxHeight } : {}),
  };
  const [top, right, bottom, left] = insetsOf(source, autoLayoutOf(source)!);
  const width = hugs.horizontal ? withinLimits(source, 'horizontal', left + right) : size.width;
  const height = hugs.vertical ? withinLimits(source, 'vertical', top + bottom) : size.height;
  return {
    ...rest,
    layoutSizing: {
      horizontal: hugs.horizontal ? 'hug' : 'fixed',
      vertical: hugs.vertical ? 'hug' : 'fixed',
    },
    layoutLimits: limits,
    frame: { x: 0, y: 0, width, height },
    rotation: 0,
  };
}
