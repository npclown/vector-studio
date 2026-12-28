import {
  BINDING_KEYS,
  boundValue,
  isLayoutKey,
  isModeHolder,
  isPaintKey,
  recolourRuns,
  resolvedVariableValue,
  sameBindingValue,
  variableModes,
  withBoundValue,
  type BindingKey,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeOverride,
  type NodeV8,
  type SymbolNodeV8,
  type TextRun,
  type VariableSet,
} from '@vector-studio/model';
import { deepFreeze } from './freeze.js';

// V-138 contract, B-X1, X2 and X6: an instance shows its component in the mode of the place where
// it sits. The document stores the component's own values, which hold in the mode of the place
// where the component is defined; these functions give a node, the component's root and an
// overridden text the values of another mode. They change nothing where the values are the same.

const readers = new WeakMap<DocumentV8, (id: string) => string | undefined>();

/** The effective modes of the nodes of `document` (V138-B-S2), which must not be changed in place. */
export function documentModes(document: DocumentV8): (id: string) => string | undefined {
  let reader = readers.get(document);
  if (reader === undefined) {
    const nodeAt = (id: string) =>
      Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;
    reader = variableModes(nodeAt, document.variables?.mode);
    readers.set(document, reader);
  }
  return reader;
}

/** The mode a node sets itself, or undefined. */
export const ownMode = (node: NodeV8 | undefined): string | undefined =>
  node !== undefined && isModeHolder(node) ? node.variableMode : undefined;

/**
 * B-X1: the place mode of the root of `source`, the component that `instance` shows; `place` is
 * the mode of the place where the instance sits.
 */
export function rootMode(
  instance: InstanceNodeV8,
  source: NodeV8 | undefined,
  place: string | undefined,
): string | undefined {
  return instance.variableMode ?? ownMode(source) ?? place;
}

/** Whether an entry of `overrides` supplies the property that `key` binds. */
function supplies(override: NodeOverride | undefined, key: BindingKey): boolean {
  if (override === undefined) return false;
  if (key === 'fill') return override.fills !== undefined;
  if (key === 'stroke' || key === 'strokeWidth') return override.stroke !== undefined;
  return key === 'opacity' && override.opacity !== undefined;
}

/**
 * B-X1: `node` with the value of `mode` for each property bound to a variable, but for those that
 * `override` supplies; the same object when it has them. A layout key is left out: a finished copy
 * would get its value without the layout that goes with it (V-147 contract, section 5).
 */
export function shownNode<T extends NodeV8>(
  node: T,
  variables: VariableSet | undefined,
  mode: string | undefined,
  override?: NodeOverride,
): T {
  if (node.bindings === undefined || variables === undefined || mode === undefined) return node;
  let next: NodeV8 = node;
  for (const key of BINDING_KEYS) {
    const ref = node.bindings[key];
    if (ref === undefined || !('variable' in ref) || isLayoutKey(key)) continue;
    if (supplies(override, key)) continue;
    const value = resolvedVariableValue({ variables }, ref.variable, mode);
    const held = boundValue(next, key);
    if (value === undefined || held === null || sameBindingValue(held, value)) continue;
    if (isPaintKey(key) === (typeof value === 'number')) continue;
    // The property has a value, so no default stroke is made.
    next = withBoundValue(next, key, value, () => ({})) ?? next;
  }
  return next === node ? node : (deepFreeze(next) as T);
}

/**
 * B-X6: `runs`, the words an instance gives the text `source`, as they show in `mode`: where they
 * have one colour that is the value of the variable `source` is bound to in some mode, the value of
 * `mode`. The same object without a change.
 */
export function followedRuns(
  runs: readonly TextRun[],
  source: NodeV8,
  variables: VariableSet | undefined,
  mode: string | undefined,
): readonly TextRun[] {
  const ref = source.bindings?.text;
  if (ref === undefined || !('variable' in ref) || variables === undefined || mode === undefined) {
    return runs;
  }
  const value = resolvedVariableValue({ variables }, ref.variable, mode);
  if (value === undefined || typeof value === 'number') return runs;
  if (runs.every(({ color }) => sameBindingValue(color, value))) return runs;
  const follows = variables.modes.some(({ id }) => {
    const other = resolvedVariableValue({ variables }, ref.variable, id);
    return other !== undefined && runs.every(({ color }) => sameBindingValue(color, other));
  });
  return follows ? deepFreeze(recolourRuns(runs, value)) : runs;
}

/** B-X2: the component of `instance`, a node of `document`, as the instance shows its root. */
export function shownRoot(
  document: DocumentV8,
  instance: InstanceNodeV8,
): SymbolNodeV8 | undefined {
  const { nodes, variables } = document;
  const source = Object.hasOwn(nodes, instance.symbol) ? nodes[instance.symbol] : undefined;
  if (source?.type !== 'symbol') return undefined;
  if (source.bindings === undefined || variables === undefined) return source;
  const place = documentModes(document)(instance.id);
  return shownNode(source, variables, rootMode(instance, source, place));
}

/**
 * B-X1: the place mode of each of `nodes`, the content of a component whose root is in `mode`;
 * every parent comes before its children.
 */
export function contentModes(
  nodes: ReadonlyMap<string, NodeV8>,
  mode: string | undefined,
): ReadonlyMap<string, string | undefined> {
  const modes = new Map<string, string | undefined>();
  for (const [id, node] of nodes) {
    // The parent of a direct child, the component itself, is not in the map.
    const above = modes.has(node.parent) ? modes.get(node.parent) : mode;
    modes.set(id, ownMode(node) ?? above);
  }
  return modes;
}
