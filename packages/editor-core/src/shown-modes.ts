import {
  BINDING_KEYS,
  bindingHolds,
  boundValue,
  ownsEverySide,
  isLayoutKey,
  isModeHolder,
  isPaintKey,
  recolourRuns,
  resolvedVariableValue,
  sameBindingValue,
  variableModes,
  withBoundValue,
  type BindingKey,
  type BindingValue,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeOverride,
  type NodeV8,
  type SymbolNodeV8,
  type TextNodeV8,
  type TextRun,
  type VariableSet,
} from '@vector-studio/model';
import { autoLayoutOf } from './auto-layout.js';
import { deepFreeze } from './freeze.js';

// V-138 contract, B-X1, X2 and X6: an instance shows its component in the mode of the place where
// it sits. The document stores the component's own values, which hold in the mode of the place
// where the component is defined; these functions give a node, the component's root and an
// overridden text the values of another mode. They change nothing where the values are the same.
//
// V-147 contract, section 5: the values of the layout keys go into the component before it is laid
// out (`layoutValues`, which `expansion.ts` writes), not into a finished copy.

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
 * has its value already, with the layout that goes with it (V147-X1).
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
    if (supplies(override, key) || (key === 'strokeWidth' && ownsEverySide(next))) continue;
    const value = resolvedVariableValue({ variables }, ref.variable, mode);
    const held = boundValue(next, key);
    if (value === undefined || held === null || sameBindingValue(held, value)) continue;
    if (isPaintKey(key) !== (typeof value === 'object')) continue;
    // The property has a value, so no default stroke is made.
    next = withBoundValue(next, key, value, () => ({})) ?? next;
  }
  return next === node ? node : (deepFreeze(next) as T);
}

/** Whether the binding of `key` of `node` holds where `node` is in the document. */
export function holdsAtHome(document: DocumentV8, node: NodeV8, key: BindingKey): boolean {
  const ref = node.bindings?.[key];
  return (
    ref !== undefined && bindingHolds(node, key, ref, document, documentModes(document)(node.id))
  );
}

/**
 * Whether the layout reads the value that `key` binds on `node`: a layout key, or the stroke width
 * of a frame or component whose strokes take room (V169-X2).
 */
const inLayout = (node: NodeV8, key: BindingKey): boolean =>
  isLayoutKey(key) ||
  (key === 'strokeWidth' && autoLayoutOf(node)?.strokesInLayout === true && !ownsEverySide(node));

/** The keys of `node` that its layout reads whose bindings hold where the component is defined (V147-X1). */
function* heldLayoutKeys(
  document: DocumentV8,
  node: NodeV8,
): Generator<readonly [BindingKey, string]> {
  if (node.bindings === undefined) return;
  for (const key of BINDING_KEYS) {
    const ref = node.bindings[key];
    if (ref === undefined || !('variable' in ref) || !inLayout(node, key)) continue;
    if (holdsAtHome(document, node, key)) yield [key, ref.variable];
  }
}

/** Whether `node` binds a key its layout reads, `visible` left out on a component itself (V147-S2). */
export const bindsLayout = (node: NodeV8): boolean =>
  node.bindings !== undefined &&
  BINDING_KEYS.some(
    (key) =>
      node.bindings![key] !== undefined &&
      inLayout(node, key) &&
      (key !== 'visible' || node.type !== 'symbol'),
  );

/**
 * V147-X1: the values of `mode` for the keys the layout reads of `node`, a layer of a component or, with
 * `root`, the component itself, where they are not the stored ones.
 */
export function layoutValues(
  document: DocumentV8,
  node: NodeV8,
  mode: string,
  root: boolean,
): (readonly [BindingKey, BindingValue])[] {
  const out: (readonly [BindingKey, BindingValue])[] = [];
  for (const [key, variable] of heldLayoutKeys(document, node)) {
    // S2: an instance's visibility is its own.
    if (root && key === 'visible') continue;
    const value = resolvedVariableValue(document, variable, mode);
    if (value !== undefined && !sameBindingValue(boundValue(node, key)!, value)) {
      out.push([key, value]);
    }
  }
  return out;
}

/**
 * `node`, a layer of a component, as `shownNode` gives it, with the words, the font size and the
 * visibility of `mode` too: what an override is compared with (V147-X1). Its box stays the stored one.
 */
export function shownLayer(
  node: NodeV8,
  variables: VariableSet | undefined,
  mode: string | undefined,
): NodeV8 {
  let next = shownNode(node, variables, mode);
  if (node.bindings === undefined || variables === undefined || mode === undefined) return next;
  for (const key of ['fontSize', 'characters', 'visible'] as const) {
    const ref = node.bindings[key];
    if (ref === undefined || !('variable' in ref)) continue;
    const value = resolvedVariableValue({ variables }, ref.variable, mode);
    const held = boundValue(next, key);
    if (value === undefined || held === null || sameBindingValue(held, value)) continue;
    next = withBoundValue(next, key, value, () => ({})) ?? next;
  }
  return next;
}

/** `runs`, other words of the text `source`, in one font size. */
export const runsOfSize = (
  runs: readonly TextRun[],
  source: TextNodeV8,
  size: number,
): readonly TextRun[] =>
  (withBoundValue({ ...source, runs }, 'fontSize', size, () => ({})) as TextNodeV8).runs;

/**
 * V147-X5: `runs`, the words an instance gives the text `source`, as they show in `mode`: where they
 * have one size that is the value of the variable of the font size of `source` in some mode, the
 * value of `mode`. The same object without a change.
 */
export function followedSizes(
  runs: readonly TextRun[],
  source: NodeV8,
  variables: VariableSet | undefined,
  mode: string | undefined,
): readonly TextRun[] {
  const ref = source.bindings?.fontSize;
  if (ref === undefined || !('variable' in ref) || variables === undefined || mode === undefined) {
    return runs;
  }
  const at = (id: string) => resolvedVariableValue({ variables }, ref.variable, id);
  const value = at(mode);
  if (typeof value !== 'number' || runs.every(({ size }) => size === value)) return runs;
  const follows = variables.modes.some(({ id }) => runs.every(({ size }) => size === at(id)));
  return follows ? deepFreeze(runsOfSize(runs, source as TextNodeV8, value)) : runs;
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
  if (typeof value !== 'object') return runs;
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
 * every parent comes before its children. `own` gives the mode a node sets itself.
 */
export function contentModes(
  nodes: ReadonlyMap<string, NodeV8>,
  mode: string | undefined,
  own: (node: NodeV8) => string | undefined = ownMode,
): ReadonlyMap<string, string | undefined> {
  const modes = new Map<string, string | undefined>();
  for (const [id, node] of nodes) {
    // The parent of a direct child, the component itself, is not in the map.
    const above = modes.has(node.parent) ? modes.get(node.parent) : mode;
    modes.set(id, own(node) ?? above);
  }
  return modes;
}
