import {
  withBoundValue,
  type BindingKey,
  type BindingValue,
  type Frame,
  type NodeV8,
} from '@vector-studio/model';
import { anchoredResize, autoLayoutOf } from './auto-layout.js';
import type { Draft } from './draft.js';
import { resizeContainer } from './resize.js';
import { isContainer, subtree, treeDepth } from './tree.js';

// V-147 contract, E1: a pass writes the value of a layout key (`isLayoutKey`) as the direct
// command of that property does; the draft's finish then refits the texts and lays out once.

/** The value of a layout key: a number, the words of a text or a visibility. */
export type LayoutValue = number | string | boolean;

/** Whether `value` is one a layout key can have. */
export const isLayoutValue = (value: BindingValue | undefined | null): value is LayoutValue =>
  value !== undefined && typeof value !== 'object';

type NodeWrites = Readonly<
  Partial<Record<Exclude<BindingKey, 'width' | 'height'>, LayoutValue>> & {
    width?: number;
    height?: number;
  }
>;

/** The values a pass gives the layout keys of nodes, by node and key. */
export type LayoutWrites = Map<string, NodeWrites>;

/** Adds the value of one key to `writes`. */
export function addWrite(
  writes: LayoutWrites,
  id: string,
  key: BindingKey,
  value: LayoutValue,
): void {
  writes.set(id, { ...writes.get(id), [key]: value });
}

/** Takes the value of one key out of `writes`: the node has it already. */
export function dropWrite(writes: LayoutWrites, id: string, key: BindingKey): void {
  const { [key]: _value, ...rest } = writes.get(id) ?? {};
  void _value;
  if (Object.keys(rest).length === 0) writes.delete(id);
  else writes.set(id, rest);
}

/**
 * E1: writes the values, outermost node first. A node takes a new width and height in one resize,
 * with its own top left corner kept, that its content follows as in `setFrames`.
 */
export function writeLayoutValues(draft: Draft, writes: LayoutWrites): void {
  const depths = new Map([...writes.keys()].map((id) => [id, treeDepth(draft, id)]));
  const ordered = [...writes].sort(([a], [b]) => depths.get(a)! - depths.get(b)!);
  for (const [id, { width, height, ...values }] of ordered) {
    let next = draft.node(id)!;
    for (const [key, value] of Object.entries(values)) {
      next = withBoundValue(next, key as BindingKey, value, () => ({})) ?? next;
    }
    if (next !== draft.node(id)) draft.set(next);
    if (values.fontSize !== undefined || values.characters !== undefined) draft.markTextRefit(id);
    if (width === undefined && height === undefined) continue;
    const { frame, rotation } = next;
    resizeNode(
      draft,
      next,
      anchoredResize(frame, rotation, width ?? frame.width, height ?? frame.height),
    );
  }
}

function resizeNode(draft: Draft, node: NodeV8, frame: Frame): void {
  if (!isContainer(node)) {
    draft.markResized(node.id, node.frame);
    draft.set({ ...node, frame });
    return;
  }
  const before = subtree(draft, node.id).map((id) => draft.node(id)!);
  // The layout places the content of an auto-layout frame, which has no start to go back to.
  if (autoLayoutOf(node) === null) draft.markSized(node.id, before);
  draft.set({ ...node, frame });
  resizeContainer(draft, node.id, node.frame);
  for (const old of before) {
    const now = draft.node(old.id)!.frame;
    if (now.width !== old.frame.width || now.height !== old.frame.height) {
      draft.markResized(old.id, old.frame);
    }
  }
}
