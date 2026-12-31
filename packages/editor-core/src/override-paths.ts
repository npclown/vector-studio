import {
  isOverridePath,
  overridePath,
  sameTextStyle,
  splitOverridePath,
  withRuns,
  type DocumentV8,
  type InstanceNodeV8,
  type LayoutSizing,
  type NodeOverride,
  type NodeV8,
  type OverrideTypography,
  type PropertyValues,
  type TextNodeV8,
  type TextOverride,
  type TextRun,
  type VariableSet,
} from '@vector-studio/model';
import { autoLayoutOf, hugsInEffect, layoutSizingOf } from './auto-layout.js';
import {
  boundFields,
  carriedValues,
  definitionHolder,
  definitionsOf,
  mergedValues,
  ownDefinitions,
  sortedValues,
  type BoundFields,
} from './component-properties.js';
import { mergedTypography, storedTypography, withTypography } from './instance-typography.js';
import {
  documentModes,
  followedRuns,
  followedSizes,
  ownMode,
  rootMode,
  shownLayer,
} from './shown-modes.js';
import { overrideNeeds } from './strokes.js';

// Overrides that reach into nested instances (V-122 contract, sections 3 and 5). An instance's
// keys below a nested instance are folded into that nested instance: they lose their first ID and
// replace, field by field, what it stores itself. Folding from the outside in gives every layer
// the value of the outermost instance that stores one (V122-X2), so the expansion, a detach and
// the commands all read a nested instance as if it held its effective values itself. A property
// value of an instance (section 6) sets a field of a layer only where that folding leaves no
// override of it (V122-P4), so it is read one level at a time, after the folding.

/** The text and property overrides of one instance, or those it holds for a nested one. */
export type OverrideMaps = Readonly<{
  text: Readonly<Record<string, TextOverride>>;
  props: Readonly<Record<string, NodeOverride>>;
}>;

/**
 * The fields of an override that `setInstanceOverride` writes, in the serializer's order (V37-S3,
 * V86-S3, V122-K2). A nested instance's property values follow them, by property ID, and a text's
 * typography, which `setInstanceTypography` writes (V172-C1).
 */
export const OVERRIDE_FIELDS = [
  'fills',
  'stroke',
  'moreStrokes',
  'opacity',
  'visible',
  'effects',
  'symbol',
] as const;

type Loose = Record<string, unknown>;

/**
 * Finds a node: one of the subtree of component `source`, or without `source` a component. Only a
 * clipboard fragment reads `source`, since an ID can stand both in a carried component and among
 * the copied nodes.
 */
export type NodeAt = ((id: string, source?: string) => NodeV8 | undefined) &
  Readonly<{
    /**
     * The variables of the document and the mode of the place where a node sits (V138-B-X1): the
     * layers of an instance then have the values it shows. Without it, the stored ones.
     */
    modes?: Readonly<{
      variables: VariableSet;
      at(id: string): string | undefined;
    }>;
    /**
     * For a paste: whether it copies component `source`, and the nodes as the clipboard has them,
     * which stand for the document's own: a component that is not copied keeps showing those
     * (V122-C5).
     */
    copies?: Readonly<{ has(source: string): boolean; original: NodeAt }>;
  }>;

const NONE: ReadonlyMap<string, OverrideMaps> = new Map();
const byUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const own = <T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
  record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;

/** A record with its keys in code unit order; own properties, so `__proto__` stays data. */
function sorted<T>(entries: Iterable<readonly [string, T]>): Record<string, T> {
  return Object.fromEntries([...entries].sort(([a], [b]) => byUnits(a, b)));
}

/** `instance` with other override maps; an empty `props` leaves no `overrides`. */
export function withMaps(instance: InstanceNodeV8, { text, props }: OverrideMaps): InstanceNodeV8 {
  const next: Loose = { ...instance, textOverrides: text };
  if (Object.keys(props).length === 0) delete next.overrides;
  else next.overrides = props;
  return next as unknown as InstanceNodeV8;
}

/** The keys of `instance` below each nested instance, by its ID, without that first ID. */
export function mapsBelow(instance: InstanceNodeV8): ReadonlyMap<string, OverrideMaps> {
  let out: Map<string, { text: Loose; props: Loose }> | null = null;
  const add = (field: 'text' | 'props', record: Readonly<Record<string, unknown>>) => {
    for (const key of Object.keys(record)) {
      if (!isOverridePath(key)) continue;
      const [first, ...rest] = splitOverridePath(key);
      out ??= new Map();
      let maps = out.get(first!);
      if (maps === undefined) out.set(first!, (maps = { text: {}, props: {} }));
      Object.defineProperty(maps[field], overridePath(rest), {
        value: record[key],
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  };
  add('text', instance.textOverrides);
  if (instance.overrides !== undefined) add('props', instance.overrides);
  return (out as ReadonlyMap<string, OverrideMaps> | null) ?? NONE;
}

const swaps = (values: PropertyValues | undefined): boolean =>
  values !== undefined && Object.values(values).some((value) => typeof value === 'object');

/**
 * Whether `instance` stores a key below a nested instance or swaps a nested one, by an override or
 * by a property value (V122-K1, K2, P4).
 */
export function reachesNested({ textOverrides, overrides, properties }: InstanceNodeV8): boolean {
  if (Object.keys(textOverrides).some(isOverridePath) || swaps(properties)) return true;
  return (
    overrides !== undefined &&
    Object.keys(overrides).some(
      (key) =>
        isOverridePath(key) ||
        overrides[key]!.symbol !== undefined ||
        swaps(overrides[key]!.properties),
    )
  );
}

/**
 * `outer` over `inner` field by field, the property values by ID (V122-X2) and the typography key
 * by key (V172-X1).
 */
function mergedOverride(inner: NodeOverride | undefined, outer: NodeOverride): NodeOverride {
  const properties = mergedValues(inner?.properties, outer.properties);
  const typography = mergedTypography(inner?.typography, outer.typography);
  return {
    ...inner,
    ...outer,
    ...(properties === undefined ? {} : { properties }),
    ...(typography === undefined ? {} : { typography }),
  };
}

/**
 * What `holder` shows on layer `node` of its component besides the layer's own values: the
 * override it stores, over the fields its property values set (V122-P4).
 */
export function shownProps(
  bound: BoundFields | null,
  stored: NodeOverride | undefined,
): NodeOverride | undefined {
  return bound === null ? stored : { ...bound.props, ...stored };
}

/**
 * `node`, an instance of `stored`, with the size and sizing it has as an instance of `shown`
 * (V122-X2, V125-H9), or null when it is resized, so that it keeps both. It is unresized when on
 * each axis it hugs in effect or has the size of `stored`.
 */
export function unresizedAs(
  node: InstanceNodeV8,
  stored: NodeV8,
  shown: NodeV8,
): InstanceNodeV8 | null {
  const { width, height } = node.frame;
  const hugs = hugsInEffect(node, stored);
  if (!hugs.horizontal && stored.frame.width !== width) return null;
  if (!hugs.vertical && stored.frame.height !== height) return null;
  const frame = { ...node.frame, width: shown.frame.width, height: shown.frame.height };
  const layoutSizing = sizingShown(node, shown);
  return { ...node, frame, ...(layoutSizing === undefined ? {} : { layoutSizing }) };
}

/** The sizing of the unresized `node` as an instance of `shown` (V125-H9). */
function sizingShown(node: InstanceNodeV8, shown: NodeV8): LayoutSizing | undefined {
  if (autoLayoutOf(shown) === null) return node.layoutSizing;
  const own = layoutSizingOf(node);
  const given = layoutSizingOf(shown);
  const on = (axis: 'horizontal' | 'vertical') =>
    own[axis] === 'fixed' && given[axis] === 'hug' ? 'hug' : own[axis];
  const sizing = { horizontal: on('horizontal'), vertical: on('vertical') };
  return sizing.horizontal === own.horizontal && sizing.vertical === own.vertical
    ? node.layoutSizing
    : sizing;
}

/**
 * The nested instance `node` as an outer instance shows it (V122-X2): `props` is what that
 * instance shows on `node` itself (`shownProps`), `below` what it stores under it. A nested instance that
 * shows another component than it stores, and that is unresized, takes the size of the one it
 * shows, at its top left (V122-Q9), and hugs where that one does, a `fill` axis staying (V125-H9).
 * It is unresized when on each axis it hugs in effect or has its stored component's size.
 */
export function foldInto(
  node: InstanceNodeV8,
  props: NodeOverride | undefined,
  below: OverrideMaps | undefined,
  nodeAt: NodeAt,
): InstanceNodeV8 {
  const next: Loose = { ...node };
  if (props?.opacity !== undefined) next.opacity = props.opacity;
  if (props?.visible !== undefined) next.visible = props.visible;
  if (props?.effects !== undefined) next.effects = props.effects;
  if (props?.symbol !== undefined && props.symbol !== node.symbol) {
    next.symbol = props.symbol;
    const stored = nodeAt(node.symbol);
    const shown = nodeAt(props.symbol);
    const unresized =
      stored === undefined || shown === undefined ? null : unresizedAs(node, stored, shown);
    if (unresized !== null) {
      next.frame = unresized.frame;
      if (unresized.layoutSizing !== undefined) next.layoutSizing = unresized.layoutSizing;
    }
  }
  const values = mergedValues(node.properties, props?.properties);
  if (values !== undefined) next.properties = values;
  const folded = next as unknown as InstanceNodeV8;
  if (below === undefined) return folded;
  const text = new Map(Object.entries(node.textOverrides));
  for (const key of Object.keys(below.text)) text.set(key, below.text[key]!);
  const merged = new Map(Object.entries(node.overrides ?? {}));
  for (const key of Object.keys(below.props)) {
    merged.set(key, mergedOverride(merged.get(key), below.props[key]!));
  }
  return withMaps(folded, { text: sorted(text), props: sorted(merged) });
}

/** A layer that an override key names. */
export type Layer = Readonly<{
  /** With the values of its place mode (V138-B-X1, V147-X1), but for its box and its layout. */
  node: NodeV8;
  /** Whether it is the component itself that the instance above it shows. */
  root: boolean;
  /** The instance directly above the layer, with its effective maps. */
  holder: InstanceNodeV8;
  /** What that instance's property values set on the layer (V122-P4). */
  bound: BoundFields | null;
  /** Runs stored as an override of the layer, as they show in its place mode (V138-B-X6, V147-X5). */
  followed(runs: TextOverride['runs']): TextOverride['runs'];
}>;

/** The component `instance` shows holds node `id`, itself included. */
function holds(nodeAt: NodeAt, symbol: string, id: string): boolean {
  let at = nodeAt(id, symbol);
  // No component is inside another, so the walk ends at the nearest one.
  while (at !== undefined && at.type !== 'symbol') at = nodeAt(at.parent, symbol);
  return at?.id === symbol;
}

/** The place mode of layer `node` of component `symbol`, whose root is in `root` (V138-B-X1). */
function layerMode(
  nodeAt: NodeAt,
  symbol: string,
  node: NodeV8,
  root: string | undefined,
): string | undefined {
  let at: NodeV8 | undefined = node;
  while (at !== undefined && at.id !== symbol) {
    const mode = ownMode(at);
    if (mode !== undefined) return mode;
    at = nodeAt(at.parent, symbol);
  }
  return root;
}

/** The layer that `ids`, the IDs of an override key, name from `instance`, or null (V122-K1). */
export function layerAt(
  nodeAt: NodeAt,
  instance: InstanceNodeV8,
  ids: readonly string[],
): Layer | null {
  const variables = nodeAt.modes?.variables;
  let holder = instance;
  let place = nodeAt.modes?.at(instance.id);
  const { copies } = nodeAt;
  // The instances on the way as stored, and whether the copy of the component of each is shown.
  const holders = [instance];
  const copied = [copies?.has(instance.symbol) === true];
  for (const [index, id] of ids.entries()) {
    const from = copies?.has(holder.symbol) === true && !copied[index] ? copies.original : nodeAt;
    const stored = from(id, holder.symbol);
    if (stored === undefined || !holds(from, holder.symbol, id)) return null;
    if (variables !== undefined) {
      const root = rootMode(holder, from(holder.symbol), place);
      place = layerMode(from, holder.symbol, stored, root);
    }
    const mode = place;
    const node = shownLayer(stored, variables, mode);
    const bound: BoundFields | null =
      holder.properties === undefined
        ? null
        : boundFields(definitionsOf(nodeAt, holder.symbol), holder.properties, node);
    if (index === ids.length - 1) {
      const followed = (runs: TextOverride['runs']) =>
        followedSizes(followedRuns(runs, stored, variables, mode), stored, variables, mode);
      return { node, root: id === holder.symbol, holder, bound, followed };
    }
    if (node.type !== 'instance') return null;
    const props = shownProps(bound, own(holder.overrides, id));
    if (copies !== undefined && stored.type === 'instance') {
      const by = storerOf(holders, ids.slice(0, index + 1), node, bound);
      holders.push(stored);
      const named = by === 0 || copied[by - 1]!;
      copied.push(named && copies.has(props?.symbol ?? node.symbol));
    }
    holder = foldInto(node, props, mapsBelow(holder).get(id), nodeAt);
  }
  return null;
}

/** The component that the instance named by `ids` shows, seen from `instance`; `[]` is itself. */
export function shownSource(
  nodeAt: NodeAt,
  instance: InstanceNodeV8,
  ids: readonly string[],
): string | null {
  if (ids.length === 0) return instance.symbol;
  const layer = layerAt(nodeAt, instance, ids);
  if (layer?.node.type !== 'instance') return null;
  return layerValue(layer, 'symbol') as string;
}

/** Whether an override of `field` applies to a layer (V37-S3, V122-K2). */
export function applies(field: string, { node, root }: Pick<Layer, 'node' | 'root'>): boolean {
  const needs = overrideNeeds(field);
  return needs === null ? !root : needs in node;
}

/** The value of override field `field` that a layer has; no `moreStrokes` is `[]` (V86-S3). */
export function layerValue({ node, holder, bound }: Layer, field: string): unknown {
  const shown = shownProps(bound, own(holder.overrides, node.id)) as Loose | undefined;
  if (shown !== undefined && shown[field] !== undefined) return shown[field];
  return (node as unknown as Loose)[field] ?? (field === 'moreStrokes' ? [] : undefined);
}

/** The runs a text layer shows, or null for another layer. */
export function layerRuns({ node, holder, bound, followed }: Layer): TextOverride['runs'] | null {
  if (node.type !== 'text') return null;
  const override = own(holder.textOverrides, node.id);
  return override === undefined ? (bound?.text?.runs ?? node.runs) : followed(override.runs);
}

/** The look of a text layer of an instance (V172-X1). */
export type LayerTypography = Readonly<{
  /** What the instances on the way to the layer give it, folded into one; null for nothing. */
  record: OverrideTypography | null;
  /** The text as it shows, in its component's space: before the scale of the instance. */
  text: TextNodeV8;
  /** The text style in effect (V172-X5); without a record, the one of the component's text. */
  style: string | null;
}>;

/** The look of the text layer that `key` names in instance `id`, or null for another layer. */
export function layerTypography(
  document: DocumentV8,
  id: string,
  key: string,
): LayerTypography | null {
  const nodeAt = nodesOf(document);
  const instance = nodeAt(id);
  if (instance?.type !== 'instance') return null;
  const layer = layerAt(nodeAt, instance, splitOverridePath(key));
  return layer === null ? null : typographyAt(layer);
}

/** The look of `layer`, or null when it is no text. */
export function typographyAt(layer: Layer): LayerTypography | null {
  if (layer.node.type !== 'text') return null;
  const shown = withRuns(layer.node, layerRuns(layer)!);
  const record = own(layer.holder.overrides, layer.node.id)?.typography;
  const text = record === undefined ? shown : withTypography(shown, record);
  const ref = text.bindings?.textStyle;
  return { record: record ?? null, text, style: ref && 'style' in ref ? ref.style : null };
}

/** The path of `id` below `source`: each node's name and its index among same-named siblings. */
function layerPath(
  nodeAt: NodeAt,
  source: string,
  id: string,
): readonly (readonly [string, number])[] | null {
  const path: (readonly [string, number])[] = [];
  let at = id;
  while (at !== source) {
    const node = nodeAt(at, source);
    const parent = node === undefined ? undefined : nodeAt(node.parent, source);
    if (node === undefined || parent === undefined || !('children' in parent)) return null;
    const named = parent.children.filter((child) => nodeAt(child, source)?.name === node.name);
    path.unshift([node.name, named.indexOf(at)]);
    at = parent.id;
  }
  return path;
}

/** The node of the subtree of `root` at `path`, or undefined. */
function nodeAtPath(
  nodeAt: NodeAt,
  root: string,
  path: readonly (readonly [string, number])[],
): NodeV8 | undefined {
  let node = nodeAt(root);
  for (const [name, index] of path) {
    if (node === undefined || !('children' in node)) return undefined;
    const named = node.children.filter((child) => nodeAt(child, root)?.name === name);
    node = named[index] === undefined ? undefined : nodeAt(named[index], root);
  }
  return node;
}

/** Whether two run lists are equal by value (the text and style of each run). */
export function sameRuns(a: readonly TextRun[], b: readonly TextRun[]): boolean {
  return (
    a.length === b.length &&
    a.every((run, i) => {
      const other = b[i]!;
      return run.text === other.text && sameTextStyle(run, other);
    })
  );
}

/** `instance` with `values` as its own property values, or without the key. */
export function withValues(
  instance: InstanceNodeV8,
  values: PropertyValues | undefined,
): InstanceNodeV8 {
  if (values === instance.properties) return instance;
  const { properties: _old, ...rest } = instance;
  void _old;
  return values === undefined ? rest : { ...rest, properties: values };
}

/** The property values `instance` stores for the nested instance `at` names, itself for `[]`. */
export function valuesAt(
  instance: InstanceNodeV8,
  at: readonly string[],
): PropertyValues | undefined {
  return at.length === 0
    ? instance.properties
    : own(instance.overrides, overridePath(at))?.properties;
}

/** `instance` with `values` in that place; an override left empty goes. */
export function withValuesAt(
  instance: InstanceNodeV8,
  at: readonly string[],
  values: PropertyValues | undefined,
): InstanceNodeV8 {
  if (at.length === 0) return withValues(instance, values);
  const key = overridePath(at);
  const props = new Map(Object.entries(instance.overrides ?? {}));
  const { properties: _old, ...rest } = props.get(key) ?? {};
  void _old;
  const next = values === undefined ? rest : { ...rest, properties: values };
  if (Object.keys(next).length === 0) props.delete(key);
  else props.set(key, next);
  return withMaps(instance, { text: instance.textOverrides, props: sorted(props) });
}

/**
 * `instance` with `change` of the values it stores for itself and in each one-ID override (the
 * places V122-P5 and P7 write), given the source shown there; the same object without a change.
 * Each place reads what `instance` shows, not the changes made so far, which can name properties
 * that `nodeAt` does not have yet.
 */
export function mapValues(
  nodeAt: NodeAt,
  instance: InstanceNodeV8,
  change: (values: PropertyValues, shown: string) => PropertyValues | undefined,
): InstanceNodeV8 {
  let next = instance;
  const keys = Object.keys(instance.overrides ?? {}).filter((key) => !isOverridePath(key));
  for (const at of [[], ...keys.map((key) => [key])]) {
    const values = valuesAt(instance, at);
    if (values === undefined) continue;
    const shown = shownSource(nodeAt, instance, at);
    if (shown === null) continue;
    const changed = change(values, shown);
    if (changed !== values) next = withValuesAt(next, at, changed);
  }
  return next;
}

/** V122-P7: `values` of an instance of symbol `from` as one of symbol `to`. */
function valuesFor(
  nodeAt: NodeAt,
  from: string | null,
  to: string,
  values: PropertyValues | undefined,
): PropertyValues | undefined {
  if (values === undefined) return undefined;
  const before = from === null ? undefined : definitionHolder(nodeAt, from);
  const after = definitionHolder(nodeAt, to);
  // Within one component every value stays, one that names no property too.
  if (before !== undefined && before.id === after?.id) return values;
  return carriedValues(ownDefinitions(before), ownDefinitions(after), values);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * `after`, which is `before` with another component at `at` (the instance itself for `[]`, else
 * the nested instance that key names), with the keys below `at` carried from the component shown
 * before to the one shown now by layer path (V37-Q3, V122-K4): a key moves to the layer at the
 * same path and is dropped when there is none; a field that layer cannot take, or whose value it
 * has anyway, is dropped, and of a typography what V172-C2 does not store. A key further down moves
 * when its first layer below `at` moves to an instance that shows the same component, and is
 * dropped otherwise. The property values stored for the instance at `at`, and for each nested
 * instance whose key moves, go to the properties of the component shown now (V122-P7). In a
 * component of `gone`, at any depth, which a later turn removes, no value is compared: the copy
 * never shows it.
 */
export function carryKeys(
  nodeAt: NodeAt,
  before: InstanceNodeV8,
  after: InstanceNodeV8,
  at: readonly string[],
  gone?: (source: string) => boolean,
): InstanceNodeV8 {
  const from = shownSource(nodeAt, before, at);
  // What `after` stores below `at` does not say which component `at` shows.
  const to = shownSource(nodeAt, after, at);
  if (to !== null)
    after = withValuesAt(after, at, valuesFor(nodeAt, from, to, valuesAt(after, at)));
  const text = new Map<string, TextOverride>();
  const props = new Map<string, NodeOverride>();
  const moving = new Set<string>();
  const below = (key: string) => {
    const ids = splitOverridePath(key);
    return ids.length > at.length && at.every((id, index) => ids[index] === id);
  };
  const { textOverrides, overrides = {} } = after;
  for (const key of Object.keys(textOverrides)) {
    if (below(key)) moving.add(key);
    else text.set(key, textOverrides[key]!);
  }
  for (const key of Object.keys(overrides)) {
    if (below(key)) moving.add(key);
    else props.set(key, overrides[key]!);
  }
  const current = () => withMaps(after, { text: sorted(text), props: sorted(props) });
  if (moving.size === 0) return after;
  if (from === null || to === null) return current();
  // Short keys first: one of them can say which component a longer key's first layer shows.
  const keys = [...moving].sort(
    (a, b) => splitOverridePath(a).length - splitOverridePath(b).length || byUnits(a, b),
  );
  for (const key of keys) {
    const [first, ...tail] = splitOverridePath(key).slice(at.length);
    const path = layerPath(nodeAt, from, first!);
    const target = path === null ? undefined : nodeAtPath(nodeAt, to, path);
    if (target === undefined) continue;
    const place = [...at, target.id];
    if (tail.length > 0) {
      const shown = shownSource(nodeAt, before, [...at, first!]);
      if (shown === null || shown !== shownSource(nodeAt, current(), place)) continue;
    }
    const moved = [...place, ...tail];
    const layer = layerAt(nodeAt, current(), moved);
    const passing =
      gone !== undefined &&
      moved.some((_, index) => {
        const source = shownSource(nodeAt, current(), moved.slice(0, index));
        return source !== null && gone(source);
      });
    const name = overridePath(moved);
    const runs = own(textOverrides, key);
    // A longer key that names nothing stays one that names nothing (V122-K3).
    if (runs !== undefined) {
      const shown = layer === null ? undefined : layerRuns(layer);
      if (
        shown === undefined ||
        (shown !== null && (passing || !sameRuns(shown, layer!.followed(runs.runs))))
      ) {
        text.set(name, runs);
      }
    }
    const override = own(overrides, key) as Loose | undefined;
    if (override === undefined) continue;
    const kept: Loose = {};
    for (const field of OVERRIDE_FIELDS) {
      if (!Object.hasOwn(override, field)) continue;
      if (
        layer !== null &&
        (!applies(field, layer) || (!passing && same(override[field], layerValue(layer, field))))
      ) {
        continue;
      }
      kept[field] = override[field];
    }
    const values = override.properties as PropertyValues | undefined;
    if (values !== undefined && (layer === null || applies('properties', layer))) {
      // A longer key's layer is in the component it was in.
      const shown = (kept.symbol ?? (layer && layerValue(layer, 'symbol'))) as string | null;
      const next =
        tail.length > 0 || shown === null
          ? values
          : valuesFor(nodeAt, shownSource(nodeAt, before, [...at, first!]), shown, values);
      if (next !== undefined) kept.properties = next;
    }
    const typography = override.typography as OverrideTypography | undefined;
    if (typography !== undefined) {
      // V172-K1: over the words this key carries, which are in place by now.
      const shown = layer && typographyAt(layerAt(nodeAt, current(), moved)!);
      const next =
        layer === null || (passing && shown !== null)
          ? typography
          : shown && storedTypography(typography, shown);
      if (next) kept.typography = next;
    }
    if (Object.keys(kept).length > 0) props.set(name, kept);
  }
  return current();
}

/**
 * `after`, which is `before` with other overrides or property values, with the keys below each
 * nested instance that now shows another component carried there (V122-K4): a property value can
 * change several at once. Of nested instances inside each other the outermost carries for all.
 */
export function carryShown(
  nodeAt: NodeAt,
  before: InstanceNodeV8,
  after: InstanceNodeV8,
  gone?: (source: string) => boolean,
): InstanceNodeV8 {
  const places = new Map<string, readonly string[]>();
  const { textOverrides, overrides = {} } = after;
  for (const key of [...Object.keys(textOverrides), ...Object.keys(overrides)]) {
    const ids = splitOverridePath(key);
    const depth = own(overrides, key)?.properties === undefined ? ids.length - 1 : ids.length;
    for (let length = 1; length <= depth; length += 1) {
      const at = ids.slice(0, length);
      const from = shownSource(nodeAt, before, at);
      const to = shownSource(nodeAt, after, at);
      if (from === to) continue;
      if (from !== null && to !== null) places.set(overridePath(at), at);
      break;
    }
  }
  let next = after;
  for (const at of places.values()) next = carryKeys(nodeAt, before, next, at, gone);
  return next;
}

/** The first place of `instance`, short ones first, that names a component `gone` holds, or null. */
function goneReference(
  instance: InstanceNodeV8,
  gone: (source: string) => boolean,
): Readonly<{ at: readonly string[]; property?: string }> | null {
  const overrides = instance.overrides ?? {};
  const keys = Object.keys(overrides).map((key) => splitOverridePath(key));
  keys.sort((a, b) => a.length - b.length || byUnits(overridePath(a), overridePath(b)));
  for (const at of [[], ...keys]) {
    const symbol = at.length === 0 ? undefined : overrides[overridePath(at)]!.symbol;
    if (symbol !== undefined && gone(symbol)) return { at };
    for (const [property, value] of Object.entries(valuesAt(instance, at) ?? {})) {
      if (typeof value === 'object' && gone(value.symbol)) return { at, property };
    }
  }
  return null;
}

/**
 * `instance` without the overrides and the property values that show a component of `gone`
 * (V122-C4, C5): the layer returns to the component it shows without them, and the keys below it
 * are carried there (V122-K4). The same object when it names none of them.
 */
export function withoutReferences(
  nodeAt: NodeAt,
  instance: InstanceNodeV8,
  gone: (source: string) => boolean,
): InstanceNodeV8 {
  let next = instance;
  // Each turn removes one reference and carrying adds none.
  for (let found = goneReference(next, gone); found !== null; found = goneReference(next, gone)) {
    const { at, property } = found;
    let without: InstanceNodeV8;
    if (property === undefined) {
      const { [overridePath(at)]: override, ...props } = next.overrides!;
      const { symbol: _symbol, ...fields } = override!;
      void _symbol;
      without = withMaps(next, {
        text: next.textOverrides,
        props: sorted([
          ...Object.entries(props),
          ...(Object.keys(fields).length === 0 ? [] : [[overridePath(at), fields] as const]),
        ]),
      });
    } else {
      const values = Object.entries(valuesAt(next, at)!).filter(([id]) => id !== property);
      without = withValuesAt(next, at, sortedValues(values));
    }
    next = carryShown(nodeAt, next, without, gone);
  }
  return next;
}

/**
 * Which instance stores the component that the nested instance named by `ids` shows (V122-X2): 0
 * for `instance`, else n for the nested instance that the first n IDs name, the last by its own
 * `symbol`.
 */
function referrer(nodeAt: NodeAt, instance: InstanceNodeV8, ids: readonly string[]): number {
  if (ids.length === 0) return 0;
  const holders: InstanceNodeV8[] = [];
  for (let above = 0; above < ids.length; above += 1) {
    const holder =
      above === 0
        ? instance
        : nodeAt(
            ids[above - 1]!,
            shownSource(nodeAt, instance, ids.slice(0, above - 1)) ?? undefined,
          );
    if (holder?.type !== 'instance') return ids.length;
    holders.push(holder);
  }
  const layer = layerAt(nodeAt, instance, ids);
  return storerOf(holders, ids, layer?.node, layer?.bound ?? null);
}

/**
 * `referrer` of the nested instance `node`, on which `bound` is set: `holders` are the instances
 * on the way to it as stored, the outermost first.
 */
function storerOf(
  holders: readonly InstanceNodeV8[],
  ids: readonly string[],
  node: NodeV8 | undefined,
  bound: BoundFields | null,
): number {
  const overriding = holders.findIndex(
    (holder, above) => own(holder.overrides, overridePath(ids.slice(above)))?.symbol !== undefined,
  );
  if (overriding >= 0) return overriding;
  // V122-P4: without an override, the property value of the instance directly above, which the
  // outermost instance that stores one gives.
  if (bound?.props.symbol === undefined || node?.type !== 'instance') return ids.length;
  const property = node.propertyRefs!.symbol!;
  return holders.findIndex((holder, above) =>
    Object.hasOwn(valuesAt(holder, ids.slice(above, -1)) ?? {}, property),
  );
}

/**
 * A copied instance with every source and layer it names renamed to its copy (M7 section 6,
 * V122-C5): its `symbol`, each override's and each property value's when that source was copied, and each ID of a key when
 * the copy shows the copied source at that level. Any other ID stays, but a one-ID key whose layer
 * has no copy is dropped (none in a valid document).
 */
export function renamedReferences(
  nodeAt: NodeAt,
  instance: InstanceNodeV8,
  copyOf: ReadonlyMap<string, string>,
): InstanceNodeV8 {
  const rename = (key: string): string | null => {
    const ids = splitOverridePath(key);
    if (ids.length === 1 && copyOf.has(instance.symbol)) return copyOf.get(key) ?? null;
    // Whether each ID so far names a layer of a copied source, which the copy then goes through.
    const copied: boolean[] = [];
    return overridePath(
      ids.map((id, index) => {
        const source = shownSource(nodeAt, instance, ids.slice(0, index));
        // An uncopied instance on the way keeps naming the original source.
        const from = referrer(nodeAt, instance, ids.slice(0, index));
        copied.push(source !== null && copyOf.has(source) && (from === 0 || copied[from - 1]!));
        return copied[index] ? (copyOf.get(id) ?? id) : id;
      }),
    );
  };
  const renamed = <T>(record: Readonly<Record<string, T>>): Record<string, T> =>
    sorted(
      Object.keys(record).flatMap((key) => {
        const name = rename(key);
        return name === null ? [] : [[name, record[key]!] as const];
      }),
    );
  const valuesOf = (values: PropertyValues | undefined) =>
    values &&
    sortedValues(
      Object.entries(values).map(([id, value]) => {
        const symbol = typeof value === 'object' ? copyOf.get(value.symbol) : undefined;
        return [id, symbol === undefined ? value : { symbol }];
      }),
    );
  const props = renamed(instance.overrides ?? {});
  for (const key of Object.keys(props)) {
    const symbol = copyOf.get(props[key]!.symbol ?? '');
    if (symbol !== undefined) props[key] = { ...props[key]!, symbol };
    const properties = valuesOf(props[key]!.properties);
    if (properties !== undefined) props[key] = { ...props[key]!, properties };
  }
  return withMaps(
    withValues(
      { ...instance, symbol: copyOf.get(instance.symbol) ?? instance.symbol },
      valuesOf(instance.properties),
    ),
    { text: renamed(instance.textOverrides), props },
  );
}

/** `nodeAt` of a document, with its variable modes. */
export function nodesOf(document: DocumentV8): NodeAt {
  const { nodes, variables } = document;
  const nodeAt = (id: string) => (Object.hasOwn(nodes, id) ? nodes[id] : undefined);
  if (variables === undefined) return nodeAt;
  return Object.assign(nodeAt, { modes: { variables, at: documentModes(document) } });
}

/** `nodeAt` for an instance that sits in a place of variable mode `mode`, whatever its ID. */
export function inMode(nodeAt: NodeAt, mode: string | undefined): NodeAt {
  if (nodeAt.modes === undefined) return nodeAt;
  const placed = (id: string, source?: string) => nodeAt(id, source);
  const { modes, copies } = nodeAt;
  return Object.assign(placed, { modes: { ...modes, at: () => mode }, ...(copies && { copies }) });
}
