import {
  isOverridePath,
  overridePath,
  sameTextStyle,
  splitOverridePath,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeOverride,
  type NodeV8,
  type TextOverride,
  type TextRun,
} from '@vector-studio/model';
import { overrideNeeds } from './strokes.js';

// Overrides that reach into nested instances (V-122 contract, sections 3 and 5). An instance's
// keys below a nested instance are folded into that nested instance: they lose their first ID and
// replace, field by field, what it stores itself. Folding from the outside in gives every layer
// the value of the outermost instance that stores one (V122-X2), so the expansion, a detach and
// the commands all read a nested instance as if it held its effective values itself.

/** The text and property overrides of one instance, or those it holds for a nested one. */
export type OverrideMaps = Readonly<{
  text: Readonly<Record<string, TextOverride>>;
  props: Readonly<Record<string, NodeOverride>>;
}>;

/** The fields of a property override, in the serializer's order (V37-S3, V86-S3, V122-K2). */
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
export type NodeAt = (id: string, source?: string) => NodeV8 | undefined;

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

/** Whether `instance` stores a key below a nested instance or swaps a nested one (V122-K1, K2). */
export function reachesNested({ textOverrides, overrides }: InstanceNodeV8): boolean {
  if (Object.keys(textOverrides).some(isOverridePath)) return true;
  return (
    overrides !== undefined &&
    Object.keys(overrides).some(
      (key) => isOverridePath(key) || overrides[key]!.symbol !== undefined,
    )
  );
}

/**
 * The nested instance `node` as an outer instance shows it (V122-X2): `props` is what that
 * instance stores for `node` itself, `below` what it stores under it. A nested instance that
 * shows another component than it stores, and that has its stored component's size, takes the
 * size of the one it shows, at its top left (V122-Q9).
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
    const stored = nodeAt(node.symbol)?.frame;
    const shown = nodeAt(props.symbol)?.frame;
    const { width, height } = node.frame;
    if (stored?.width === width && stored.height === height && shown !== undefined) {
      next.frame = { ...node.frame, width: shown.width, height: shown.height };
    }
  }
  const folded = next as unknown as InstanceNodeV8;
  if (below === undefined) return folded;
  const text = new Map(Object.entries(node.textOverrides));
  for (const key of Object.keys(below.text)) text.set(key, below.text[key]!);
  const merged = new Map(Object.entries(node.overrides ?? {}));
  for (const key of Object.keys(below.props)) {
    merged.set(key, { ...merged.get(key), ...below.props[key]! });
  }
  return withMaps(folded, { text: sorted(text), props: sorted(merged) });
}

/** A layer that an override key names. */
export type Layer = Readonly<{
  node: NodeV8;
  /** Whether it is the component itself that the instance above it shows. */
  root: boolean;
  /** The instance directly above the layer, with its effective maps. */
  holder: InstanceNodeV8;
}>;

/** The component `instance` shows holds node `id`, itself included. */
function holds(nodeAt: NodeAt, symbol: string, id: string): boolean {
  let at = nodeAt(id, symbol);
  // No component is inside another, so the walk ends at the nearest one.
  while (at !== undefined && at.type !== 'symbol') at = nodeAt(at.parent, symbol);
  return at?.id === symbol;
}

/** The layer that `ids`, the IDs of an override key, name from `instance`, or null (V122-K1). */
export function layerAt(
  nodeAt: NodeAt,
  instance: InstanceNodeV8,
  ids: readonly string[],
): Layer | null {
  let holder = instance;
  for (const [index, id] of ids.entries()) {
    const node = nodeAt(id, holder.symbol);
    if (node === undefined || !holds(nodeAt, holder.symbol, id)) return null;
    if (index === ids.length - 1) return { node, root: id === holder.symbol, holder };
    if (node.type !== 'instance') return null;
    holder = foldInto(node, own(holder.overrides, id), mapsBelow(holder).get(id), nodeAt);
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
  return own(layer.holder.overrides, layer.node.id)?.symbol ?? layer.node.symbol;
}

/** Whether an override of `field` applies to a layer (V37-S3, V122-K2). */
export function applies(field: string, { node, root }: Pick<Layer, 'node' | 'root'>): boolean {
  const needs = overrideNeeds(field);
  return needs === null ? !root : needs in node;
}

/** The value of override field `field` that a layer has; no `moreStrokes` is `[]` (V86-S3). */
export function layerValue({ node, holder }: Layer, field: string): unknown {
  const stored = own(holder.overrides, node.id) as Loose | undefined;
  if (stored !== undefined && stored[field] !== undefined) return stored[field];
  return (node as unknown as Loose)[field] ?? (field === 'moreStrokes' ? [] : undefined);
}

/** The runs a text layer shows, or null for another layer. */
export function layerRuns({ node, holder }: Layer): TextOverride['runs'] | null {
  if (node.type !== 'text') return null;
  return own(holder.textOverrides, node.id)?.runs ?? node.runs;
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

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * `after`, which is `before` with another component at `at` (the instance itself for `[]`, else
 * the nested instance that key names), with the keys below `at` carried from the component shown
 * before to the one shown now by layer path (V37-Q3, V122-K4): a key moves to the layer at the
 * same path and is dropped when there is none; a field that layer cannot take, or whose value it
 * has anyway, is dropped. A key further down moves when its first layer below `at` moves to an
 * instance that shows the same component, and is dropped otherwise.
 */
export function carryKeys(
  nodeAt: NodeAt,
  before: InstanceNodeV8,
  after: InstanceNodeV8,
  at: readonly string[],
): InstanceNodeV8 {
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
  const from = shownSource(nodeAt, before, at);
  const to = shownSource(nodeAt, current(), at);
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
    const name = overridePath(moved);
    const runs = own(textOverrides, key);
    // A longer key that names nothing stays one that names nothing (V122-K3).
    if (runs !== undefined) {
      const shown = layer === null ? undefined : layerRuns(layer);
      if (shown === undefined || (shown !== null && !sameRuns(shown, runs.runs)))
        text.set(name, runs);
    }
    const override = own(overrides, key) as Loose | undefined;
    if (override === undefined) continue;
    const kept: Loose = {};
    for (const field of OVERRIDE_FIELDS) {
      if (!Object.hasOwn(override, field)) continue;
      if (
        layer !== null &&
        (!applies(field, layer) || same(override[field], layerValue(layer, field)))
      ) {
        continue;
      }
      kept[field] = override[field];
    }
    if (Object.keys(kept).length > 0) props.set(name, kept);
  }
  return current();
}

/**
 * `instance` without the overrides that show a component of `gone` (V122-C4, C5): the layer
 * returns to the component it stores, and the keys below it are carried there (V122-K4). The
 * same object when it names none of them.
 */
export function withoutReferences(
  nodeAt: NodeAt,
  instance: InstanceNodeV8,
  gone: (source: string) => boolean,
): InstanceNodeV8 {
  let next = instance;
  const dropped = (at: InstanceNodeV8) =>
    Object.keys(at.overrides ?? {})
      .filter((key) => {
        const symbol = at.overrides![key]!.symbol;
        return symbol !== undefined && gone(symbol);
      })
      .sort((a, b) => splitOverridePath(a).length - splitOverridePath(b).length || byUnits(a, b));
  // Each turn removes one reference and carrying adds none.
  for (let [key] = dropped(next); key !== undefined; [key] = dropped(next)) {
    const { [key]: override, ...rest } = next.overrides!;
    const { symbol: _symbol, ...fields } = override!;
    void _symbol;
    const props = Object.keys(fields).length === 0 ? rest : { ...rest, [key]: fields };
    const without = withMaps(next, {
      text: next.textOverrides,
      props: sorted(Object.entries(props)),
    });
    next = carryKeys(nodeAt, next, without, splitOverridePath(key));
  }
  return next;
}

/**
 * Which instance stores the component that the nested instance named by `ids` shows (V122-X2): 0
 * for `instance`, else n for the nested instance that the first n IDs name, the last by its own
 * `symbol`.
 */
function referrer(nodeAt: NodeAt, instance: InstanceNodeV8, ids: readonly string[]): number {
  for (let above = 0; above < ids.length; above += 1) {
    const holder =
      above === 0
        ? instance
        : nodeAt(
            ids[above - 1]!,
            shownSource(nodeAt, instance, ids.slice(0, above - 1)) ?? undefined,
          );
    if (holder?.type !== 'instance') break;
    if (own(holder.overrides, overridePath(ids.slice(above)))?.symbol !== undefined) return above;
  }
  return ids.length;
}

/**
 * A copied instance with every source and layer it names renamed to its copy (M7 section 6,
 * V122-C5): its `symbol` and each override's when that source was copied, and each ID of a key when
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
  const props = renamed(instance.overrides ?? {});
  for (const key of Object.keys(props)) {
    const symbol = copyOf.get(props[key]!.symbol ?? '');
    if (symbol !== undefined) props[key] = { ...props[key]!, symbol };
  }
  return withMaps(
    { ...instance, symbol: copyOf.get(instance.symbol) ?? instance.symbol },
    { text: renamed(instance.textOverrides), props },
  );
}

/** `nodeAt` of a document. */
export function nodesOf(document: DocumentV8): NodeAt {
  return (id) => (Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined);
}
