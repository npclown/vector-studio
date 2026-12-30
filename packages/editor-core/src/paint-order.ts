import type { NodeV8 } from '@vector-studio/model';
import { autoLayoutOf, isAbsolute } from './auto-layout.js';
import { isContainer } from './tree.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), section 6.

/**
 * The children of `node` in the order in which they are drawn, the last on top (V169-Z1). It is
 * `children` itself, but for a frame or component whose auto layout has `firstOnTop`: there the
 * children in the flow, shown or hidden, take one another's places in reverse, and an absolute
 * child keeps its place. `lookup` gives a child as the caller has it.
 */
export function paintOrder(
  node: NodeV8,
  lookup: (id: string) => NodeV8 | undefined,
): readonly string[] {
  if (!isContainer(node)) return [];
  const { children } = node;
  if (autoLayoutOf(node)?.firstOnTop !== true) return children;
  const flow = children.filter((id) => !isAbsolute(lookup(id)));
  return children.map((id) => (isAbsolute(lookup(id)) ? id : flow.pop()!));
}
