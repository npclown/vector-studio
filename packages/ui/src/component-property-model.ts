import {
  splitOverridePath,
  type Command,
  type ComponentProperty,
  type ComponentPropertyType,
  type DocumentV8,
  type NodeV8,
  type PropertyRefs,
  type PropertyValue,
  type SymbolNodeV8,
  type SymbolSetNode,
} from '@vector-studio/react';
import { componentOfSource, type ComponentRow } from './component-model.js';
import {
  componentNode,
  nestedLayer,
  REF_KINDS,
  refersTo,
  shownValues,
  valueOf,
} from './nested-layers.js';

// V-122 contract, V122-U3 to U5: the pure side of the panel's component property sections. Every
// control turns one committed value into one public command (V122-P5 and P6).

const nodeAt = (document: DocumentV8, id: string): NodeV8 | undefined =>
  Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;

const NONE: readonly ComponentProperty[] = [];

/** The property types, in the order of the menu. */
export const PROPERTY_TYPES = [
  'text',
  'boolean',
  'instanceSwap',
] as const satisfies readonly ComponentPropertyType[];

// ---------------------------------------------------------------------------------------------
// U3: the definitions of a selected component

type Component = SymbolNodeV8 | SymbolSetNode;

/** The component of one selected component, set or variant (which stands for its set), or null. */
export function selectedComponent(
  document: DocumentV8,
  selection: readonly string[],
): Component | null {
  return selection.length === 1 ? componentNode(document, selection[0]!) : null;
}

/** The names a new property of `component` cannot have (V122-P1). */
function takenNames(document: DocumentV8, component: Component): ReadonlySet<string> {
  const first =
    component.type === 'symbolSet' ? nodeAt(document, component.children[0] ?? '') : undefined;
  return new Set([
    ...(component.properties ?? NONE).map((property) => property.name),
    ...Object.keys((first?.type === 'symbol' ? first.variant : undefined) ?? {}),
  ]);
}

/**
 * A new property `Property N`, the first N that is free; with `ref` that field of the layer refers
 * to it in the same undo step.
 */
export function addDefinitionCommand(
  document: DocumentV8,
  component: Component,
  kind: ComponentPropertyType,
  ref?: Readonly<{ node: string; field: keyof PropertyRefs }>,
): Command {
  const taken = takenNames(document, component);
  let n = 1;
  while (taken.has(`Property ${n}`)) n += 1;
  return {
    type: 'addComponentProperty',
    id: component.id,
    name: `Property ${n}`,
    kind,
    ...(ref === undefined ? {} : { ref }),
  };
}

/** A name field's commit; null for a blank or taken name. */
export function renameDefinitionCommand(
  document: DocumentV8,
  component: Component,
  property: string,
  name: string,
): Command | null {
  return name.trim() === '' || takenNames(document, component).has(name)
    ? null
    : { type: 'renameComponentProperty', id: component.id, property, name };
}

export const removeDefinitionCommand = (component: Component, property: string): Command => ({
  type: 'removeComponentProperty',
  id: component.id,
  property,
});

/** V-159: `property` at `index` of the list without it; null stays null, for no move. */
export const moveDefinitionCommand = (
  component: Component,
  property: string,
  index: number | null,
): Command | null =>
  index === null ? null : { type: 'moveComponentProperty', id: component.id, property, index };

/** The most components a property prefers (V171-S2). */
export const MAX_PREFERRED = 64;

/**
 * V171-S2: the components of `rows` that `entries` prefer, in the order of the entries, and the
 * others. A variant stands for its set, a component counts once, and an entry of none is left out.
 */
export function preferredRows(
  document: DocumentV8,
  rows: readonly ComponentRow[],
  entries: readonly string[] = [],
): Readonly<{ preferred: readonly ComponentRow[]; other: readonly ComponentRow[] }> {
  const ids = new Set(entries.map((entry) => componentNode(document, entry)?.id));
  return {
    preferred: [...ids].flatMap((id) => rows.find((row) => row.id === id) ?? []),
    other: rows.filter((row) => !ids.has(row.id)),
  };
}

/** V171-V1: a press on the box of component `id`, where the list shows `preferred` as checked. */
export const preferCommand = (
  component: Component,
  property: string,
  preferred: readonly ComponentRow[],
  id: string,
): Command => {
  const shown = preferred.map((row) => row.id);
  return {
    type: 'setPreferredValues',
    id: component.id,
    property,
    values: shown.includes(id) ? shown.filter((entry) => entry !== id) : [...shown, id],
  };
};

// ---------------------------------------------------------------------------------------------
// U4: the references of a selected layer of a component

/** One reference menu of a layer. */
export type ReferenceField = Readonly<{
  field: keyof PropertyRefs;
  /** The property the field follows, or null for none, also when the reference has no effect. */
  property: string | null;
  /** The component's properties of the field's type. */
  options: readonly ComponentProperty[];
}>;

/** The reference menus of one selected layer inside a component, else null. */
export function layerReferences(
  document: DocumentV8,
  selection: readonly string[],
): Readonly<{
  layer: string;
  component: Component;
  fields: readonly ReferenceField[];
  /** V171-P1: whether a nested instance is exposed; null for another layer. */
  exposed: boolean | null;
}> | null {
  const node = selection.length === 1 ? nodeAt(document, selection[0]!) : undefined;
  if (node === undefined || node.type === 'symbol' || node.type === 'symbolSet') return null;
  let above = nodeAt(document, node.parent);
  while (above !== undefined && above.type !== 'symbol') above = nodeAt(document, above.parent);
  const component = above === undefined ? null : componentNode(document, above.id);
  if (component === null) return null;
  const definitions = component.properties ?? NONE;
  const fields: readonly (keyof PropertyRefs)[] = [
    ...(node.type === 'text' ? (['text'] as const) : []),
    'visible',
    ...(node.type === 'instance' ? (['symbol'] as const) : []),
  ];
  return {
    layer: node.id,
    component,
    fields: fields.map((field) => ({
      field,
      property: definitions.find((property) => refersTo(node, field, property))?.id ?? null,
      options: definitions.filter((property) => property.type === REF_KINDS[field]),
    })),
    exposed: node.type === 'instance' ? node.exposed === true : null,
  };
}

/** Choosing `property` in a reference menu, or null for "None". */
export const referenceCommand = (
  node: string,
  field: keyof PropertyRefs,
  property: string | null,
): Command => ({ type: 'setPropertyRef', node, field, property });

/** "New property" in a reference menu: one undo step for the property and the reference. */
export const newReferenceCommand = (
  document: DocumentV8,
  component: Component,
  node: string,
  field: keyof PropertyRefs,
): Command => addDefinitionCommand(document, component, REF_KINDS[field], { node, field });

/** V171-P1: the switch "Expose properties" of nested instance `node`. */
export const exposeCommand = (node: string, exposed: boolean): Command => ({
  type: 'setInstanceExposed',
  ids: [node],
  exposed,
});

// ---------------------------------------------------------------------------------------------
// U5: the values of an instance

/** One control of an instance's Properties section. */
export type PropertyControl = Readonly<{
  id: string;
  name: string;
  /** Whether this instance sets a value, which "Reset" removes. */
  set: boolean;
}> &
  (
    | Readonly<{ type: 'text'; value: string; own: string }>
    | Readonly<{ type: 'boolean'; value: boolean }>
    /**
     * The component shown: a set for one of its variants; null when no layer refers to it. And the
     * property's preferred entries (V171-S2).
     */
    | Readonly<{ type: 'instanceSwap'; value: string | null; preferred?: readonly string[] }>
  );

/** The first layer of component `source`, in pre-order, that follows `property`, or null. */
function firstReferring(
  document: DocumentV8,
  source: string,
  property: ComponentProperty,
): NodeV8 | null {
  const field = (Object.keys(REF_KINDS) as (keyof PropertyRefs)[]).find(
    (name) => REF_KINDS[name] === property.type,
  )!;
  const visit = (id: string): NodeV8 | null => {
    const node = nodeAt(document, id);
    if (node === undefined) return null;
    if (refersTo(node, field, property)) return node;
    if (!('children' in node)) return null;
    for (const child of node.children) {
      const found = visit(child);
      if (found !== null) return found;
    }
    return null;
  };
  return visit(source);
}

/** What `property` shows without a value: the content of the first layer that follows it (Q6). */
function layerDefault(
  document: DocumentV8,
  source: string,
  property: ComponentProperty,
): PropertyValue | null {
  const layer = firstReferring(document, source, property);
  if (layer === null) return null;
  if (property.type === 'boolean') return layer.visible;
  if (layer.type === 'text') return layer.runs.map((run) => run.text).join('');
  return layer.type === 'instance' ? { symbol: layer.symbol } : null;
}

/**
 * One control per property of the component that instance `id` shows, or that its nested instance
 * `layer` (an override key) shows. A property without a value of this instance shows that of an
 * instance further in, else the component's own content.
 */
export function propertyControls(
  document: DocumentV8,
  id: string,
  layer?: string,
): readonly PropertyControl[] {
  const instance = nodeAt(document, id);
  if (instance?.type !== 'instance') return [];
  const source =
    layer === undefined ? instance.symbol : (nestedLayer(document, id, layer)?.shows ?? null);
  if (source === null) return [];
  const ids = layer === undefined ? [] : splitOverridePath(layer);
  const values =
    layer === undefined
      ? instance.properties
      : Object.hasOwn(instance.overrides ?? {}, layer)
        ? instance.overrides![layer]!.properties
        : undefined;
  const inner = shownValues(document, instance, ids, true);
  return (componentNode(document, source)?.properties ?? NONE).map((property) => {
    const value = valueOf(values, property);
    // The outermost value counts, and one of another type has no effect (V122-P3, P4).
    const covered = value === null && Object.hasOwn(values ?? {}, property.id);
    const own =
      (covered ? null : valueOf(inner, property)) ?? layerDefault(document, source, property);
    const shown = value ?? own;
    const base = { id: property.id, name: property.name, set: value !== null };
    if (property.type === 'text') {
      const text = typeof own === 'string' ? own : '';
      return { ...base, type: 'text', value: typeof value === 'string' ? value : '', own: text };
    }
    if (property.type === 'boolean') return { ...base, type: 'boolean', value: shown !== false };
    const symbol = typeof shown === 'object' && shown !== null ? shown.symbol : null;
    return {
      ...base,
      type: 'instanceSwap',
      value: symbol === null ? null : componentOfSource(document, symbol),
      ...(property.preferred === undefined ? {} : { preferred: property.preferred }),
    };
  });
}

/** Setting `property` of instance `id`, or of its nested instance `layer`; null resets it. */
export const propertyValueCommand = (
  id: string,
  layer: string | undefined,
  property: string,
  value: PropertyValue | null,
): Command => ({
  type: 'setInstanceProperty',
  id,
  ...(layer === undefined ? {} : { node: layer }),
  property,
  value,
});
