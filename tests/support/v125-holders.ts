import { afterEach, beforeEach } from 'vitest';

// V-125 U1 (docs/plans/viz-v125-layout-components-contract.md, V125-A02): runs the auto layout
// cases of V-34 and V-78 with the laid-out frame as it is, as a component, and as a variant in a
// component set.

type Loose = Record<string, unknown> & { id: string; parent: string };

export const HOLDERS = ['frame', 'component', 'variant'] as const;
export type Holder = (typeof HOLDERS)[number];

let current: Holder = 'frame';

/** Makes `held` turn the fixtures of the enclosing `describe` into `holder`. */
export function useHolder(holder: Holder): void {
  beforeEach(() => {
    current = holder;
  });
  afterEach(() => {
    current = 'frame';
  });
}

/** The set of variant `id`, whose box starts at the page's origin, so page positions stay. */
const setOf = (id: string, name: string): Loose => ({
  id: `${id}-set`,
  name,
  parent: 'p1',
  frame: { x: 0, y: 0, width: 1000, height: 1000 },
  rotation: 0,
  constraints: { horizontal: 'start', vertical: 'start' },
  opacity: 1,
  visible: true,
  effects: [],
  type: 'symbolSet',
  children: [id],
  fill: null,
  stroke: null,
});

/**
 * `nodes` with one frame of each branch turned into the current holder: the outermost with auto
 * layout, else the outermost without one below it. A frame that is not on the page becomes a
 * component also for `variant`, since a set would take it out of its parent's layout.
 */
export function held<T extends Loose>(nodes: readonly T[]): readonly Loose[] {
  if (current === 'frame') return nodes;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const childrenOf = (node: T) =>
    ((node.children ?? []) as readonly string[]).flatMap((id) => byId.get(id) ?? []);
  const layoutBelow = (node: T): boolean =>
    childrenOf(node).some((child) => child.autoLayout !== undefined || layoutBelow(child));
  const chosen = new Set<string>();
  const visit = (node: T): void => {
    if (node.type === 'frame' && (node.autoLayout !== undefined || !layoutBelow(node))) {
      chosen.add(node.id);
    } else {
      childrenOf(node).forEach(visit);
    }
  };
  nodes.filter((node) => node.parent === 'p1').forEach(visit);
  return nodes.flatMap((node): Loose[] => {
    if (!chosen.has(node.id)) return [node];
    const symbol = { ...node, type: 'symbol' };
    if (current === 'component' || node.parent !== 'p1') return [symbol];
    const set = setOf(node.id, `${node.id} set`);
    return [set, { ...symbol, parent: set.id, variant: { State: 'Default' } }];
  });
}
