import type { Command, DocumentV8, NodeV8 } from '@vector-studio/react';
import { EN_MESSAGES, formatMessage, type Messages } from './messages.js';

// V-138 contract (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md),
// V138-B-U1: the pure side of the "Variable mode" row, and the mode in which a node shows its
// variables.

const nodeAt = (document: DocumentV8, id: string): NodeV8 | undefined =>
  Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;

/** The node types that may have a mode of their own (V138-B-S1), as `isModeHolder` of `model`. */
const holdsMode = (node: NodeV8) =>
  node.type === 'frame' || node.type === 'symbol' || node.type === 'instance';

/** The mode a node sets itself, or undefined. */
export const ownMode = (node: NodeV8 | undefined): string | undefined =>
  node !== undefined && 'variableMode' in node ? node.variableMode : undefined;

/**
 * V138-B-S2, as `variableModes` of `model`: the effective mode of node `id`, which is its own, else
 * that of its nearest ancestor with one, else the document's active one. `inside` ends the walk at a
 * component's root, for a layer that an instance shows with that root in `rootMode` (V138-B-X1).
 */
export function modeOf(
  document: DocumentV8,
  id: string,
  inside?: Readonly<{ root: string; rootMode: string | undefined }>,
): string | undefined {
  let at = id;
  for (let node = nodeAt(document, at); node !== undefined; node = nodeAt(document, at)) {
    if (at === inside?.root) return inside.rootMode;
    const own = ownMode(node);
    if (own !== undefined) return own;
    at = node.parent;
  }
  return document.variables?.mode;
}

/** What the "Variable mode" row shows. */
export type VariableModeRow = Readonly<{
  /** The selected nodes, which a choice sets. */
  ids: readonly string[];
  /** The mode ID they all have, null when they follow their place, or `mixed`. */
  value: Readonly<{ state: 'one'; mode: string | null }> | Readonly<{ state: 'mixed' }>;
  /** `Auto (<name>)`: the mode the first node's content shows without a mode of its own. */
  auto: string;
  modes: readonly Readonly<{ id: string; name: string }>[];
}>;

/**
 * The row for the selected `nodes`, or null when one of them cannot have a mode or the document has
 * fewer than two.
 */
export function variableModeRow(
  document: DocumentV8,
  nodes: readonly NodeV8[],
  messages: Messages = EN_MESSAGES,
): VariableModeRow | null {
  const first = nodes[0];
  const modes = document.variables?.modes ?? [];
  if (first === undefined || modes.length < 2 || !nodes.every(holdsMode)) return null;
  const component = first.type === 'instance' ? nodeAt(document, first.symbol) : undefined;
  const followed = ownMode(component) ?? modeOf(document, first.parent);
  const own = ownMode(first);
  return {
    ids: nodes.map((node) => node.id),
    value: nodes.every((node) => ownMode(node) === own)
      ? { state: 'one', mode: own ?? null }
      : { state: 'mixed' },
    auto: formatMessage(messages['mode.auto'], {
      name: modes.find((mode) => mode.id === followed)?.name ?? '',
    }),
    modes,
  };
}

/** A choice of the row: one mode for every node, or null to follow the place again. */
export const variableModeCommand = (row: VariableModeRow, mode: string | null): Command => ({
  type: 'setNodeVariableMode',
  ids: [...row.ids],
  mode,
});
