import {
  overridePath,
  resolvedVariableValue,
  splitOverridePath,
  type BindingKey,
  type ComponentProperty,
  type DocumentV8,
  type FillPaint,
  type InstanceNodeV8,
  type NodeOverride,
  type NodeV8,
  type PropertyRefs,
  type PropertyValue,
  type PropertyValues,
  type Stroke,
  type SymbolNodeV8,
  type SymbolSetNode,
  type TextRun,
} from '@vector-studio/react';
import { modeOf, ownMode } from './mode-model.js';

// V-122 contract, V122-U2: the layers of an instance at any level, as the property panel names and
// reads them. A layer inside nested instances has the path key of the override commands (V122-K1).
// Per field it shows the value of the outermost instance that stores one (V122-X2): the instance
// itself, then each nested instance on the way down. A field that none stores follows the
// component property the layer refers to, when an instance gives it a value (V122-P4).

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
  /** The symbol that the instance above it shows, which holds the layer. */
  source: string;
  /** The mode in which the instance shows the layer, its place mode (V138-B-X1). */
  mode: string | undefined;
  /** The overrides that show on the layer. */
  override: NodeOverride;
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

/** The component of symbol `source`: its set, or itself outside one; null for another node. */
export function componentNode(
  document: DocumentV8,
  source: string,
): SymbolNodeV8 | SymbolSetNode | null {
  const node = nodeAt(document, source);
  if (node?.type !== 'symbol') return node?.type === 'symbolSet' ? node : null;
  const parent = nodeAt(document, node.parent);
  return parent?.type === 'symbolSet' ? parent : node;
}

/** The type of property that each reference of a layer names (V122-P2). */
export const REF_KINDS = { text: 'text', visible: 'boolean', symbol: 'instanceSwap' } as const;

/** The type of property that `value` sets (V122-P3). */
const kindOf = (value: PropertyValue): ComponentProperty['type'] =>
  typeof value === 'string' ? 'text' : typeof value === 'boolean' ? 'boolean' : 'instanceSwap';

/** The value of `property` in `values`, or null without one of its type (V122-P3). */
export function valueOf(
  values: PropertyValues | undefined,
  property: ComponentProperty,
): PropertyValue | null {
  const value = stored(values, property.id);
  return value !== undefined && kindOf(value) === property.type ? value : null;
}

/** Whether `field` of layer `node` follows `property` (V122-P2). */
export const refersTo = (
  node: NodeV8,
  field: keyof PropertyRefs,
  property: ComponentProperty,
): boolean =>
  'propertyRefs' in node &&
  node.propertyRefs?.[field] === property.id &&
  property.type === REF_KINDS[field] &&
  (field === 'visible' || node.type === (field === 'text' ? 'text' : 'instance'));

/**
 * The property values the instance that `ids` names shows, itself for `[]`: the outermost of each
 * property (V122-P4), without those of `instance` itself when `inner`.
 */
export function shownValues(
  document: DocumentV8,
  instance: InstanceNodeV8,
  ids: readonly string[],
  inner = false,
): PropertyValues {
  if (ids.length === 0) return inner ? {} : (instance.properties ?? {});
  const node = nodeAt(document, ids.at(-1)!);
  return holders(document, instance, ids)
    .slice(inner ? 1 : 0)
    .reduceRight<PropertyValues>(
      (shown, [holder, key]) => ({ ...shown, ...stored(holder.overrides, key)?.properties }),
      { ...(node?.type === 'instance' ? node.properties : undefined) },
    );
}

/** The value that `field` of the layer `ids` takes from the instance above it, or null. */
function boundValue(
  document: DocumentV8,
  instance: InstanceNodeV8,
  source: string,
  ids: readonly string[],
  field: keyof PropertyRefs,
): PropertyValue | null {
  const node = nodeAt(document, ids.at(-1)!)!;
  const property = componentNode(document, source)?.properties?.find((entry) =>
    refersTo(node, field, entry),
  );
  return property === undefined
    ? null
    : valueOf(shownValues(document, instance, ids.slice(0, -1)), property);
}

/**
 * The property overrides that show on the layer `ids` of component `source`, the outermost of each
 * field, over what the instance's property values set.
 */
function shownOverride(
  document: DocumentV8,
  instance: InstanceNodeV8,
  source: string,
  ids: readonly string[],
): NodeOverride {
  const visible = boundValue(document, instance, source, ids, 'visible');
  const symbol = boundValue(document, instance, source, ids, 'symbol');
  return holders(document, instance, ids).reduceRight<NodeOverride>(
    (shown, [holder, key]) => ({ ...shown, ...stored(holder.overrides, key) }),
    {
      ...(typeof visible === 'boolean' ? { visible } : {}),
      ...(typeof symbol === 'object' && symbol !== null ? { symbol: symbol.symbol } : {}),
    },
  );
}

/** The layer that `key` names in instance `id`, or null when it names none. */
export function nestedLayer(document: DocumentV8, id: string, key: string): NestedLayer | null {
  const instance = nodeAt(document, id);
  if (instance?.type !== 'instance') return null;
  const ids = splitOverridePath(key);
  let source: string | null = instance.symbol;
  let found: NestedLayer | null = null;
  let holder: InstanceNodeV8 = instance;
  let place = modeOf(document, id);
  for (const [index, layer] of ids.entries()) {
    const node = nodeAt(document, layer);
    if (source === null || node === undefined || !isIn(document, source, layer)) return null;
    const at = ids.slice(0, index + 1);
    const override = shownOverride(document, instance, source, at);
    const shows: string | null = node.type === 'instance' ? (override.symbol ?? node.symbol) : null;
    // The typography of a text is `layerTypography`'s to fold (V172-X1).
    const {
      symbol: _symbol,
      properties: _properties,
      typography: _typography,
      ...props
    } = override;
    void _symbol;
    void _properties;
    void _typography;
    const values = node.type === 'instance' ? shownValues(document, instance, at) : {};
    const properties = Object.keys(values).length === 0 ? {} : { properties: values };
    const seen = { ...node, ...props, ...properties } as NodeV8;
    // V138-B-X1: the instance's own mode, else its component's, else that of its place.
    const rootMode = holder.variableMode ?? ownMode(nodeAt(document, source)) ?? place;
    const mode = layer === source ? rootMode : modeOf(document, layer, { root: source, rootMode });
    found = { node: seen, root: layer === source, shows, source, mode, override };
    if (node.type === 'instance') holder = node;
    place = mode;
    source = shows;
  }
  return found;
}

/**
 * Whether the layer `key` of instance `id` is visible itself, in the order the expansion reads it
 * (V171-P4): an override, a property value, its variable in the mode of its place, the stored value.
 */
function shownVisible(document: DocumentV8, id: string, key: string): boolean {
  const layer = nestedLayer(document, id, key);
  if (layer === null) return false;
  const { node, mode, override } = layer;
  if (override.visible !== undefined) return override.visible;
  const ref = node.bindings?.visible;
  const bound =
    ref === undefined || !('variable' in ref) || mode === undefined
      ? undefined
      : resolvedVariableValue(document, ref.variable, mode);
  return typeof bound === 'boolean' ? bound : node.visible;
}

/** An exposed instance that has a section in the panel (V171-P2). */
export type ExposedLayer = Readonly<{
  /** Its override key. */
  key: string;
  /** Its layer name, after the name of the section above it; unlike that of any other section. */
  name: string;
}>;

/**
 * V171-P2 and P4: the exposed instances of the component that instance `id` shows, or that its
 * nested instance `layer` shows (P5), in the order of the Layers list, each followed by those of
 * the component it shows itself. A hidden one is left out with all below it. No name is one of
 * `taken`, those of the sections above.
 */
export function exposedLayers(
  document: DocumentV8,
  id: string,
  layer?: string,
  taken: readonly string[] = [],
): readonly ExposedLayer[] {
  const names = new Set(taken);
  const found: ExposedLayer[] = [];
  const free = (name: string): string => {
    let next = name;
    for (let n = 2; names.has(next); n += 1) next = `${name} (${n})`;
    names.add(next);
    return next;
  };
  const inComponent = (source: string | null, ids: readonly string[], above: string) => {
    // The component's own visibility is not read: an instance has its own.
    const component = source === null ? undefined : nodeAt(document, source);
    if (component?.type !== 'symbol' || ids.length >= MAX_KEY_IDS) return;
    const visit = (children: readonly string[], containers: readonly string[]) => {
      for (const child of children) {
        const node = nodeAt(document, child);
        if (node === undefined) continue;
        const path = [...containers, child];
        if ('children' in node) visit(node.children, path);
        if (node.type !== 'instance' || node.exposed !== true) continue;
        if (!path.every((each) => shownVisible(document, id, overridePath([...ids, each])))) {
          continue;
        }
        const key = overridePath([...ids, child]);
        const name = free(`${above}${node.name}`);
        found.push({ key, name });
        inComponent(nestedLayer(document, id, key)?.shows ?? null, [...ids, child], `${name} / `);
      }
    };
    visit(component.children, []);
  };
  if (layer === undefined) {
    const instance = nodeAt(document, id);
    if (instance?.type === 'instance') inComponent(instance.symbol, [], '');
  } else {
    const shows = nestedLayer(document, id, layer)?.shows ?? null;
    inComponent(shows, splitOverridePath(layer), '');
  }
  return found;
}

/**
 * The top fill and the stroke of the layer `key` as the canvas shows them: a value that no override
 * supplies and that is bound to a variable is that of the layer's place mode (V138-B-X1). An edit
 * of the colour alone keeps the rest of them, though the panel lists the component's stored colours.
 */
export function shownPaint(
  document: DocumentV8,
  id: string,
  key: string,
): Readonly<{ fill: FillPaint | null; stroke: Stroke | null }> {
  const layer = nestedLayer(document, id, key);
  if (layer === null) return { fill: null, stroke: null };
  const { node, mode, override } = layer;
  const value = (bound: BindingKey) => {
    const ref = node.bindings?.[bound];
    return ref === undefined || !('variable' in ref) || mode === undefined
      ? undefined
      : resolvedVariableValue(document, ref.variable, mode);
  };
  let fill = 'fills' in node ? (node.fills.at(-1)?.paint ?? null) : null;
  if (fill !== null && override.fills === undefined) {
    const color = value('fill');
    if (typeof color === 'object') fill = color;
  }
  let stroke = 'stroke' in node ? node.stroke : null;
  if (stroke !== null && override.stroke === undefined) {
    const color = value('stroke');
    const width = value('strokeWidth');
    stroke = {
      ...stroke,
      ...(typeof color === 'object' ? { color } : {}),
      ...(typeof width === 'number' ? { width } : {}),
    };
  }
  return { fill, stroke };
}

/** `run` with other words; without words it holds no link, as the editor shows it (V161-K5). */
export function withWords({ link, ...run }: TextRun, text: string): TextRun {
  return { ...run, text, ...(link === undefined || text === '' ? {} : { link }) };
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
  const ids = splitOverridePath(key);
  for (const [holder, name] of holders(document, instance, ids)) {
    const override = stored(holder.textOverrides, name);
    if (override !== undefined) return override.runs;
  }
  const text = boundValue(document, instance, layer.source, ids, 'text');
  return typeof text === 'string' ? [withWords(layer.node.runs[0]!, text)] : layer.node.runs;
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
