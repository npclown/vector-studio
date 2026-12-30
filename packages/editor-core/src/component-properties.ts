import {
  propertyRefFits,
  withRunText,
  type ComponentProperty,
  type ComponentPropertyType,
  type DocumentV8,
  type NodeOverride,
  type NodeV8,
  type PropertyRefs,
  type PropertyValue,
  type PropertyValues,
  type SymbolNodeV8,
  type TextOverride,
} from '@vector-studio/model';
import { cutUnits, MAX_VARIANT_TEXT } from './variant-names.js';

// Component properties (V-122 contract, section 6): pure rules over definitions, layer references
// and values, shared by the expansion, the override rules, the edit draft and the commands.

const NO_PROPERTIES: readonly ComponentProperty[] = [];

/** The type of the property that each reference of a layer names (V122-P2). */
export const REF_TYPES: Readonly<Record<keyof PropertyRefs, ComponentPropertyType>> = {
  text: 'text',
  visible: 'boolean',
  symbol: 'instanceSwap',
};
const REF_FIELDS = Object.keys(REF_TYPES) as (keyof PropertyRefs)[];

/** The type of property a value sets (V122-P3). */
export function valueType(value: PropertyValue): ComponentPropertyType {
  return typeof value === 'string'
    ? 'text'
    : typeof value === 'boolean'
      ? 'boolean'
      : 'instanceSwap';
}

/** The definitions a component holds itself: a symbol outside a set, or a set (V122-P1). */
export function ownDefinitions(node: NodeV8 | undefined): readonly ComponentProperty[] {
  return node?.type === 'symbol' || node?.type === 'symbolSet'
    ? (node.properties ?? NO_PROPERTIES)
    : NO_PROPERTIES;
}

/**
 * The node that holds the definitions of symbol `symbol`: its set, or itself outside one. `nodeAt`
 * finds a node by its ID, for a fragment where symbol `symbol` is.
 */
export function definitionHolder(
  nodeAt: (id: string, source?: string) => NodeV8 | undefined,
  symbol: string,
): NodeV8 | undefined {
  const node = nodeAt(symbol);
  const parent = node?.type === 'symbol' ? nodeAt(node.parent, symbol) : undefined;
  return parent?.type === 'symbolSet' ? parent : node;
}

/** The properties of the component that symbol `symbol` is or is a variant of (V122-P1). */
export function definitionsOf(
  nodeAt: (id: string, source?: string) => NodeV8 | undefined,
  symbol: string,
): readonly ComponentProperty[] {
  return ownDefinitions(definitionHolder(nodeAt, symbol));
}

/** What property values change on one layer of a component. */
export type BoundFields = Readonly<{
  text?: TextOverride;
  props: Readonly<Pick<NodeOverride, 'visible' | 'symbol'>>;
}>;

const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

/**
 * V122-P4: the fields of layer `node` that `values`, those of the instance above it, set through
 * its references, or null when none. A reference or value that names no property of
 * `definitions`, or one of another type, has no effect. An override of the same field wins; the
 * caller applies that.
 */
export function boundFields(
  definitions: readonly ComponentProperty[],
  values: PropertyValues | undefined,
  node: NodeV8,
): BoundFields | null {
  const refs = 'propertyRefs' in node ? node.propertyRefs : undefined;
  if (values === undefined || refs === undefined) return null;
  const valueOf = (field: keyof PropertyRefs) => {
    const id = refs[field];
    if (id === undefined || !propertyRefFits(field, node.type)) return undefined;
    const value = own(values, id);
    if (value === undefined || valueType(value) !== REF_TYPES[field]) return undefined;
    return definitions.some((entry) => entry.id === id && entry.type === REF_TYPES[field])
      ? value
      : undefined;
  };
  const text = valueOf('text');
  const visible = valueOf('visible');
  const symbol = valueOf('symbol');
  if (text === undefined && visible === undefined && symbol === undefined) return null;
  return {
    ...(typeof text === 'string' && node.type === 'text'
      ? { text: { runs: [withRunText(node.runs[0]!, text)] } }
      : {}),
    props: {
      ...(typeof visible === 'boolean' ? { visible } : {}),
      ...(typeof symbol === 'object' ? { symbol: symbol.symbol } : {}),
    },
  };
}

/** `values` with its keys in code unit order, or undefined when empty (V122-P3). */
export function sortedValues(
  entries: Iterable<readonly [string, PropertyValue]>,
): PropertyValues | undefined {
  // fromEntries defines own properties, so a "__proto__" ID stays data.
  const list = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return list.length === 0 ? undefined : Object.fromEntries(list);
}

/** X2 for property values: those of `outer` over those of `inner`, by property ID. */
export function mergedValues(
  inner: PropertyValues | undefined,
  outer: PropertyValues | undefined,
): PropertyValues | undefined {
  if (inner === undefined || outer === undefined) return outer ?? inner;
  return sortedValues(new Map([...Object.entries(inner), ...Object.entries(outer)]));
}

/**
 * V122-P7: `values` for another component. A value stays when that component has a property of the
 * same ID and type, moves to the one with the name and type its property had, and is dropped
 * otherwise.
 */
export function carriedValues(
  from: readonly ComponentProperty[],
  to: readonly ComponentProperty[],
  values: PropertyValues | undefined,
): PropertyValues | undefined {
  if (values === undefined) return undefined;
  const kept = new Map<string, PropertyValue>();
  const moving: (readonly [string, PropertyValue])[] = [];
  for (const [id, value] of Object.entries(values)) {
    const type = valueType(value);
    if (to.some((entry) => entry.id === id && entry.type === type)) kept.set(id, value);
    else moving.push([id, value]);
  }
  for (const [id, value] of moving) {
    const type = valueType(value);
    const before = from.find((entry) => entry.id === id && entry.type === type);
    const after = to.find((entry) => entry.name === before?.name && entry.type === type);
    if (after !== undefined && !kept.has(after.id)) kept.set(after.id, value);
  }
  return sortedValues(kept);
}

/** `node` with `propertyRefs`, or without the key when they are empty. */
export function withRefs<T extends NodeV8>(node: T, refs: PropertyRefs | undefined): T {
  const { propertyRefs: _old, ...rest } = node as T & { propertyRefs?: PropertyRefs };
  void _old;
  return (refs === undefined || Object.keys(refs).length === 0
    ? rest
    : { ...rest, propertyRefs: refs }) as unknown as T;
}

/** The references of `node` that `keep` accepts, by field and property ID. */
export function filteredRefs(
  node: NodeV8,
  keep: (field: keyof PropertyRefs, id: string) => boolean,
): PropertyRefs | undefined {
  const refs = 'propertyRefs' in node ? node.propertyRefs : undefined;
  if (refs === undefined) return undefined;
  return Object.fromEntries(
    REF_FIELDS.flatMap((field) => {
      const id = refs[field];
      return id !== undefined && keep(field, id) ? [[field, id] as const] : [];
    }),
  );
}

/** `node` with each property its references name renamed by `names`. */
export function withRenamedRefs(node: NodeV8, names: ReadonlyMap<string, string>): NodeV8 {
  const refs = 'propertyRefs' in node ? node.propertyRefs : undefined;
  if (refs === undefined || !Object.values(refs).some((id) => names.has(id))) return node;
  return withRefs(
    node,
    Object.fromEntries(Object.entries(refs).map(([field, id]) => [field, names.get(id) ?? id])),
  );
}

/** `values` under the renamed IDs, or the same object when `names` holds none of them. */
export function renamedValues(
  values: PropertyValues,
  names: ReadonlyMap<string, string>,
): PropertyValues | undefined {
  const ids = Object.keys(values);
  if (!ids.some((id) => names.has(id))) return values;
  // A renamed value wins over one that names no property.
  return sortedValues(
    new Map([
      ...ids.filter((id) => !names.has(id)).map((id) => [id, values[id]!] as const),
      ...ids.flatMap((id) => (names.has(id) ? [[names.get(id)!, values[id]!] as const] : [])),
    ]),
  );
}

/** `node`, a symbol or a set, with `definitions`, or without the key when there is none. */
export function withDefinitions<T extends NodeV8>(
  node: T,
  definitions: readonly ComponentProperty[],
): T {
  const { properties: _old, ...rest } = node as T & { properties?: unknown };
  void _old;
  return (definitions.length === 0 ? rest : { ...rest, properties: definitions }) as unknown as T;
}

/**
 * `node` with each `preferred` list of its definitions as `change` gives it, without the key where
 * that is empty (V171-K3, K4); the same object when no list changes.
 */
export function withPreferred<T extends NodeV8>(
  node: T,
  change: (list: readonly string[]) => readonly string[],
): T {
  let changed = false;
  const definitions = ownDefinitions(node).map((entry) => {
    if (entry.preferred === undefined) return entry;
    const list = change(entry.preferred);
    if (list.length === entry.preferred.length && list.every((id, i) => id === entry.preferred![i]))
      return entry;
    changed = true;
    const { preferred: _old, ...rest } = entry;
    void _old;
    return list.length === 0 ? rest : { ...rest, preferred: list };
  });
  return changed ? withDefinitions(node, definitions) : node;
}

const isComponent = (node: NodeV8 | undefined): boolean =>
  node?.type === 'symbol' || node?.type === 'symbolSet';

/**
 * V171-K4: a copied node with its `preferred` entries as the copy has them: one that names a copied
 * component names its copy (`copyOf`, by the IDs of `copied`), any other stays only where
 * `document`, the target before the command, has a component of that ID. The copies' IDs are new to
 * `document`, so no entry can repeat.
 */
export function copiedPreferred<T extends NodeV8>(
  node: T,
  copied: Readonly<Record<string, NodeV8>>,
  copyOf: ReadonlyMap<string, string>,
  document: DocumentV8,
): T {
  const at = (nodes: Readonly<Record<string, NodeV8>>, id: string) =>
    Object.hasOwn(nodes, id) ? nodes[id] : undefined;
  return withPreferred(node, (list) =>
    list.flatMap((id) => {
      const copy = isComponent(at(copied, id)) ? copyOf.get(id) : undefined;
      if (copy !== undefined) return [copy];
      return isComponent(at(document.nodes, id)) ? [id] : [];
    }),
  );
}

/** `node` without `exposed` (V171-K1), or the same object when it has none. */
export function withoutExposed<T extends NodeV8>(node: T): T {
  if (!('exposed' in node)) return node;
  const { exposed: _exposed, ...rest } = node as T & { exposed?: true };
  void _exposed;
  return rest as unknown as T;
}

/**
 * A variant of `set` as it stands outside it (V-37 section 5, V122-P7): without its `variant`, and
 * with those of the set's definitions that `keep` accepts. A symbol outside a set stays as it is.
 */
export function outsideSet(
  symbol: SymbolNodeV8,
  set: NodeV8 | undefined,
  keep: (id: string) => boolean = () => true,
): SymbolNodeV8 {
  if (symbol.variant === undefined && set?.type !== 'symbolSet') return symbol;
  const { variant: _variant, ...rest } = symbol;
  void _variant;
  return set?.type === 'symbolSet'
    ? withDefinitions(
        rest,
        ownDefinitions(set).filter(({ id }) => keep(id)),
      )
    : rest;
}

/** V37-N2's suffix: `name`, or the first of `name 2`, `name 3` and so on that is not `taken`. */
export function distinctName(name: string, taken: (name: string) => boolean): string {
  if (!taken(name)) return name;
  for (let n = 2; ; n += 1) {
    const suffix = ` ${n}`;
    const next = cutUnits(name, MAX_VARIANT_TEXT - suffix.length) + suffix;
    if (!taken(next)) return next;
  }
}

/** Every property ID that a component of `nodes` defines. */
export function definedPropertyIds(nodes: Iterable<NodeV8>): Set<string> {
  const ids = new Set<string>();
  for (const node of nodes) for (const { id } of ownDefinitions(node)) ids.add(id);
  return ids;
}
