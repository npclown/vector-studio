import {
  overridePath,
  splitOverridePath,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeOverride,
  type NodeV8,
  type TextRun,
} from '@vector-studio/react';

// V-122 contract, V122-U2: the layers of an instance at any level, as the property panel names and
// reads them. A layer inside nested instances has the path key of the override commands (V122-K1).
// Per field it shows the value of the outermost instance that stores one (V122-X2): the instance
// itself, then each nested instance on the way down.

const nodeAt = (document: DocumentV8, id: string): NodeV8 | undefined =>
  Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;

const stored = <T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
  record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;

/** The most IDs an override key holds (V122-K1). */
export const MAX_KEY_IDS = 16;

/** One layer of an instance, by its key. */
export type NestedLayer = Readonly<{
  node: NodeV8;
  /** Whether it is the component itself that the instance above it shows (its background). */
  root: boolean;
  /** The component a nested instance shows; null for another layer. */
  shows: string | null;
}>;

/** The instances that can store an override of the layer `ids`, outermost first, and their keys. */
function holders(
  document: DocumentV8,
  instance: InstanceNodeV8,
  ids: readonly string[],
): readonly (readonly [InstanceNodeV8, string])[] {
  return ids.flatMap((_, index) => {
    const holder = index === 0 ? instance : nodeAt(document, ids[index - 1]!);
    return holder?.type === 'instance' ? [[holder, overridePath(ids.slice(index))] as const] : [];
  });
}

/** Whether node `id` is component `source` or a layer of it. */
function isIn(document: DocumentV8, source: string, id: string): boolean {
  let at = nodeAt(document, id);
  // No component is inside another, and the depth is bounded (M1-S3).
  while (at !== undefined && at.type !== 'symbol') at = nodeAt(document, at.parent);
  return at?.id === source;
}

/** The property overrides that show on the layer `ids`, the outermost of each field. */
function shownOverride(
  document: DocumentV8,
  instance: InstanceNodeV8,
  ids: readonly string[],
): NodeOverride {
  return holders(document, instance, ids).reduceRight<NodeOverride>(
    (shown, [holder, key]) => ({ ...shown, ...stored(holder.overrides, key) }),
    {},
  );
}

/** The layer that `key` names in instance `id`, or null when it names none. */
export function nestedLayer(document: DocumentV8, id: string, key: string): NestedLayer | null {
  const instance = nodeAt(document, id);
  if (instance?.type !== 'instance') return null;
  const ids = splitOverridePath(key);
  let source: string | null = instance.symbol;
  let found: NestedLayer | null = null;
  for (const [index, layer] of ids.entries()) {
    const node = nodeAt(document, layer);
    if (source === null || node === undefined || !isIn(document, source, layer)) return null;
    const override = shownOverride(document, instance, ids.slice(0, index + 1));
    const shows: string | null = node.type === 'instance' ? (override.symbol ?? node.symbol) : null;
    const { symbol: _symbol, ...props } = override;
    void _symbol;
    found = { node: { ...node, ...props } as NodeV8, root: layer === source, shows };
    source = shows;
  }
  return found;
}

/** The runs that the text layer `key` of instance `id` shows, or null for another layer. */
export function nestedRuns(
  document: DocumentV8,
  id: string,
  key: string,
): readonly TextRun[] | null {
  const layer = nestedLayer(document, id, key);
  const instance = nodeAt(document, id);
  if (layer?.node.type !== 'text' || instance?.type !== 'instance') return null;
  for (const [holder, name] of holders(document, instance, splitOverridePath(key))) {
    const override = stored(holder.textOverrides, name);
    if (override !== undefined) return override.runs;
  }
  return layer.node.runs;
}

/** The names of the layers a key goes through, for a row that stands apart from the list. */
export function layerName(document: DocumentV8, key: string): string {
  return splitOverridePath(key)
    .map((id) => nodeAt(document, id)?.name ?? id)
    .join(' / ');
}

/** The keys of the nested instances above the layer `key`, outermost first. */
export function keysAbove(key: string): readonly string[] {
  const ids = splitOverridePath(key);
  return ids.slice(1).map((_, index) => overridePath(ids.slice(0, index + 1)));
}
