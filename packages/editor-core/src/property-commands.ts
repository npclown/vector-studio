import {
  isPropertyText,
  MAX_COMPONENT_PROPERTIES,
  MAX_OVERRIDE_PATH,
  MAX_PREFERRED_VALUES,
  propertyRefFits,
  splitOverridePath,
  validateNode,
  type ComponentProperty,
  type ComponentPropertyType,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeV8,
  type PropertyRefs,
  type PropertyValue,
  type SymbolNodeV8,
  type SymbolSetNode,
} from '@vector-studio/model';
import {
  definedPropertyIds,
  definitionHolder,
  definitionsOf,
  filteredRefs,
  ownDefinitions,
  REF_TYPES,
  sortedValues,
  valueType,
  withDefinitions,
  withoutExposed,
  withRefs,
} from './component-properties.js';
import { Draft, fail, type Failure } from './draft.js';
import { nodeOf, success, uniqueIds, type EditContext, type EditResult } from './edit-support.js';
import {
  carryShown,
  layerAt,
  mapValues,
  nodesOf,
  shownSource,
  valuesAt,
  withValuesAt,
} from './override-paths.js';
import { holdingSource } from './symbol-cycle.js';
import { documentTree, nodePath, pageOf, subtree } from './tree.js';
import type { DocumentCommand } from './types.js';

// The component property commands (V-122 contract, V122-P5 and P6). What other commands do to
// properties, references and values (P7) is `Draft.finish`'s and the override rules'.

type Finish = (draft: Draft) => DocumentV8 | Failure;
type Loose = Record<string, unknown>;
type Component = SymbolNodeV8 | SymbolSetNode;
type Of<T extends DocumentCommand['type']> = Extract<DocumentCommand, { type: T }>;

const KINDS: readonly ComponentPropertyType[] = ['text', 'boolean', 'instanceSwap'];
const unchanged = (document: DocumentV8): EditResult => ({
  ok: true,
  document,
  touched: [],
  created: [],
});

/** The first of `fields` that `command` holds no string in, as its failure, or null. */
function notString(command: object, fields: readonly string[]): Failure | null {
  const field = fields.find((name) => typeof (command as Loose)[name] !== 'string');
  return field === undefined ? null : fail('editor.invalid-command', `/${field}`);
}

/** The component `id` names on any page: a free symbol or a set, which a variant stands for. */
function componentOf(document: DocumentV8, id: string): Component | Failure {
  const node = nodeOf(document, id);
  if (node === undefined) return fail('editor.unknown-node');
  const holder = node.type === 'symbol' ? definitionHolder(nodesOf(document), id) : node;
  return holder?.type === 'symbol' || holder?.type === 'symbolSet'
    ? holder
    : fail('editor.not-a-symbol');
}

/** The model's failure (V122-P1) of `name` for entry `index` of `component`, or null. */
function nameFailure(
  document: DocumentV8,
  component: Component,
  index: number,
  name: string,
): Failure | null {
  const at = `/properties/${index}`;
  if (!isPropertyText(name)) {
    return fail('document.invalid-field', nodePath(component.id, `${at}/name`));
  }
  const properties = ownDefinitions(component);
  const other = properties.findIndex((entry, i) => i !== index && entry.name === name);
  if (other >= 0) {
    // The later of the two entries.
    const later = Math.max(other, index);
    return fail('document.invalid-field', nodePath(component.id, `/properties/${later}`));
  }
  const first = component.type === 'symbolSet' ? nodeOf(document, component.children[0]!) : null;
  return first?.type === 'symbol' && Object.hasOwn(first.variant ?? {}, name)
    ? fail('document.invalid-field', nodePath(component.id, at))
    : null;
}

/**
 * `addComponentProperty { id, name, kind, ref? }` (V122-P5; `kind` is the definition's `type`, a
 * key the command itself uses): the checks in order are the shape (`editor.invalid-command` at `/id`,
 * `/name`, `/kind`, `/ref`, `/ref/node` or `/ref/field`), `editor.unknown-node`,
 * `editor.not-a-symbol`, `editor.invalid-property` (a full list, at `/name`), the model's codes for
 * the name, those of `setPropertyRef` for `ref` (at `/ref/node`, `/ref/field`, and `/kind` for a type
 * the field does not take), the depth and expansion checks, then the drawn ID (`withPropertyIds`):
 * `editor.duplicate-id`, or `editor.invalid-property` at `/id` for one that V122-P1 refuses. Returns
 * the property's ID in `ids`.
 */
export function addComponentProperty(
  document: DocumentV8,
  command: Of<'addComponentProperty'>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { id: owner, name, kind, ref } = command;
  const shape = notString(command, ['id', 'name']);
  if (shape !== null) return shape;
  if (!KINDS.includes(kind)) return fail('editor.invalid-command', '/kind');
  if (ref !== undefined) {
    if (typeof ref !== 'object' || ref === null) return fail('editor.invalid-command', '/ref');
    if (typeof ref.node !== 'string') return fail('editor.invalid-command', '/ref/node');
    if (!isRefField(ref.field)) return fail('editor.invalid-command', '/ref/field');
  }
  const component = componentOf(document, owner);
  if ('ok' in component) return component;
  const properties = ownDefinitions(component);
  if (properties.length >= MAX_COMPONENT_PROPERTIES) {
    return fail('editor.invalid-property', '/name');
  }
  const refused = nameFailure(document, component, properties.length, name);
  if (refused !== null) return refused;
  const id = standInId(document);
  const draft = new Draft(document);
  draft.set(withDefinitions(component, [...properties, { id, name, type: kind }]));
  if (ref !== undefined) {
    const layer = layerOf(document, ref.node, context);
    if ('ok' in layer) return fail(layer.code, `/ref${layer.path ?? '/node'}`);
    if (definitionHolder(nodesOf(document), layer.source)?.id !== component.id) {
      return fail('editor.invalid-property', '/ref/node');
    }
    if (!propertyRefFits(ref.field, layer.node.type)) {
      return fail('editor.invalid-property', '/ref/field');
    }
    if (REF_TYPES[ref.field] !== kind) return fail('editor.invalid-property', '/kind');
    draft.set(withRefs(layer.node, { ...layer.node.propertyRefs, [ref.field]: id }));
  }
  const result = success(finish(draft), draft, []);
  return result.ok ? { ...result, ids: [id], properties: [id] } : result;
}

/** An ID nothing in `document` has, for a property whose own is drawn after every check. */
function standInId(document: DocumentV8): string {
  const nodes = Object.values(document.nodes);
  const taken = definedPropertyIds(nodes);
  // References and values may name a property that no component has (V122-P2, P3).
  for (const node of nodes) {
    if ('propertyRefs' in node) {
      for (const id of Object.values(node.propertyRefs ?? {})) taken.add(id);
    }
  }
  let n = 1;
  while (taken.has(`pending-property-${n}`)) n += 1;
  return `pending-property-${n}`;
}

const isRefField = (field: unknown): field is keyof PropertyRefs =>
  typeof field === 'string' && Object.hasOwn(REF_TYPES, field);

type RefLayer = Exclude<NodeV8, SymbolNodeV8 | SymbolSetNode>;

/**
 * The layer `id` of the active page inside a component, with the symbol that holds it, or V122-P6's
 * failure.
 */
function layerOf(
  document: DocumentV8,
  id: string,
  context: EditContext,
): Readonly<{ node: RefLayer; source: string }> | Failure {
  const tree = documentTree(document);
  const node = nodeOf(document, id);
  if (node === undefined || pageOf(tree, id) !== context.activePage) {
    return fail('editor.unknown-node');
  }
  const source = holdingSource(tree, id);
  if (source === undefined || node.type === 'symbol' || node.type === 'symbolSet') {
    return fail('editor.invalid-property', '/node');
  }
  return { node, source };
}

/** The definition `property` of the component `id`, with its component, or a failure. */
function definitionAt(
  document: DocumentV8,
  id: string,
  property: string,
): Readonly<{ component: Component; index: number }> | Failure {
  const component = componentOf(document, id);
  if ('ok' in component) return component;
  const index = ownDefinitions(component).findIndex((entry) => entry.id === property);
  return index < 0 ? fail('editor.invalid-property', '/property') : { component, index };
}

/**
 * `renameComponentProperty { id, property, name }` (V122-P5): the shape, `editor.unknown-node`,
 * `editor.not-a-symbol`, `editor.invalid-property` (an unknown property, at `/property`), then the
 * model's codes for the name. The same name records no step.
 */
export function renameComponentProperty(
  document: DocumentV8,
  command: Of<'renameComponentProperty'>,
  finish: Finish,
): EditResult {
  const { id, property, name } = command;
  const shape = notString(command, ['id', 'property', 'name']);
  if (shape !== null) return shape;
  const found = definitionAt(document, id, property);
  if ('ok' in found) return found;
  const { component, index } = found;
  const properties = ownDefinitions(component);
  if (properties[index]!.name === name) return unchanged(document);
  const refused = nameFailure(document, component, index, name);
  if (refused !== null) return refused;
  const draft = new Draft(document);
  const renamed = properties.map((entry, i) => (i === index ? { ...entry, name } : entry));
  draft.set(withDefinitions(component, renamed));
  return success(finish(draft), draft, []);
}

/**
 * `removeComponentProperty { id, property }` (V122-P5): the checks of a rename but for the name.
 * The references to it in the component go too, and so do the values under its ID that instances
 * of the component store for themselves or in a one-ID override; a value in a path key stays and
 * has no effect. Where such a value showed another component, the keys below it move back.
 */
export function removeComponentProperty(
  document: DocumentV8,
  command: Of<'removeComponentProperty'>,
  finish: Finish,
): EditResult {
  const { id, property } = command;
  const shape = notString(command, ['id', 'property']);
  if (shape !== null) return shape;
  const found = definitionAt(document, id, property);
  if ('ok' in found) return found;
  const { component } = found;
  const draft = new Draft(document);
  const nodeAt = nodesOf(document);
  draft.set(
    withDefinitions(
      component,
      ownDefinitions(component).filter((entry) => entry.id !== property),
    ),
  );
  const holds = (symbol: string) => definitionHolder(nodeAt, symbol)?.id === component.id;
  for (const node of Object.values(document.nodes)) {
    if (node.type !== 'instance') continue;
    const next = mapValues(nodeAt, node, (values, shown) =>
      Object.hasOwn(values, property) && holds(shown)
        ? sortedValues(Object.entries(values).filter(([key]) => key !== property))
        : values,
    );
    if (next !== node) draft.setChecked(carryShown(nodeAt, node, next), true);
  }
  for (const key of subtree(documentTree(document), component.id)) {
    const node = draft.node(key)!;
    const refs = filteredRefs(node, (_field, ref) => ref !== property);
    if (refs === undefined) continue;
    const { propertyRefs } = node as { propertyRefs?: PropertyRefs };
    if (Object.keys(refs).length === Object.keys(propertyRefs!).length) continue;
    draft.set(withRefs(node, refs));
  }
  return success(finish(draft), draft, []);
}

/**
 * `moveComponentProperty { id, property, index }` (V159-C1): the checks of a removal, then
 * `editor.invalid-index`. The index is into the list without the property. The place it has
 * records no step.
 */
export function moveComponentProperty(
  document: DocumentV8,
  command: Of<'moveComponentProperty'>,
  finish: Finish,
): EditResult {
  const { id, property, index: to } = command;
  const shape = notString(command, ['id', 'property']);
  if (shape !== null) return shape;
  const found = definitionAt(document, id, property);
  if ('ok' in found) return found;
  const { component, index } = found;
  const properties = [...ownDefinitions(component)];
  if (!Number.isInteger(to) || to < 0 || to >= properties.length) {
    return fail('editor.invalid-index');
  }
  if (to === index) return unchanged(document);
  properties.splice(to, 0, ...properties.splice(index, 1));
  const draft = new Draft(document);
  draft.set(withDefinitions(component, properties));
  return success(finish(draft), draft, []);
}

/**
 * `setPreferredValues { id, property, values }` (V171-C2): the shape (`editor.invalid-command` at
 * `/id`, `/property`, `/values` or `/values/<index>`), the checks of a removal,
 * `editor.invalid-property` at `/property` for one that is no instance swap, `editor.not-a-symbol` at
 * the first entry that names no component of the document, then `editor.invalid-property` at
 * `/values` for more than MAX_PREFERRED_VALUES components. A variant is stored as its set, a
 * component once, at its first place; an empty list removes the key. The same list records no step.
 */
export function setPreferredValues(
  document: DocumentV8,
  command: Of<'setPreferredValues'>,
  finish: Finish,
): EditResult {
  const { id, property } = command;
  const values: unknown = command.values;
  const shape = notString(command, ['id', 'property']);
  if (shape !== null) return shape;
  if (!Array.isArray(values)) return fail('editor.invalid-command', '/values');
  const odd = (values as unknown[]).findIndex((entry) => typeof entry !== 'string');
  if (odd >= 0) return fail('editor.invalid-command', `/values/${odd}`);
  const found = definitionAt(document, id, property);
  if ('ok' in found) return found;
  const { component, index } = found;
  const properties = ownDefinitions(component);
  const { preferred = [], ...definition } = properties[index]!;
  if (definition.type !== 'instanceSwap') return fail('editor.invalid-property', '/property');
  const listed = new Set<string>();
  for (const [at, value] of (values as string[]).entries()) {
    const named = componentOf(document, value);
    if ('ok' in named) return fail('editor.not-a-symbol', `/values/${at}`);
    listed.add(named.id);
  }
  if (listed.size > MAX_PREFERRED_VALUES) return fail('editor.invalid-property', '/values');
  const next = [...listed];
  if (next.length === preferred.length && next.every((value, i) => value === preferred[i])) {
    return unchanged(document);
  }
  const changed = next.length === 0 ? definition : { ...definition, preferred: next };
  const draft = new Draft(document);
  draft.set(
    withDefinitions(
      component,
      properties.map((entry, i) => (i === index ? changed : entry)),
    ),
  );
  return success(finish(draft), draft, []);
}

/**
 * `setInstanceExposed { ids, exposed }` (V171-C1): the shape (`editor.invalid-command` at `/ids` or
 * `/exposed`), `editor.unknown-node` (also off the active page), `editor.not-an-instance`, then
 * `editor.invalid-property` at `/ids/<index>` for the first instance outside every component. No
 * change records no step.
 */
export function setInstanceExposed(
  document: DocumentV8,
  command: Of<'setInstanceExposed'>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  const exposed: unknown = command.exposed;
  if (typeof exposed !== 'boolean') return fail('editor.invalid-command', '/exposed');
  const tree = documentTree(document);
  const nodes = ids.map((id) => nodeOf(document, id));
  if (nodes.some((node) => !node || pageOf(tree, node.id) !== context.activePage)) {
    return fail('editor.unknown-node');
  }
  if (nodes.some((node) => node!.type !== 'instance')) return fail('editor.not-an-instance');
  const outside = ids.findIndex((id) => holdingSource(tree, id) === undefined);
  if (outside >= 0) return fail('editor.invalid-property', `/ids/${outside}`);
  const draft = new Draft(document);
  for (const node of nodes as InstanceNodeV8[]) {
    if (exposed === (node.exposed === true)) continue;
    draft.setChecked(exposed ? { ...node, exposed: true } : withoutExposed(node), true);
  }
  if (draft.touched.size === 0) return unchanged(document);
  return success(finish(draft), draft, []);
}

/**
 * `setPropertyRef { node, field, property }` (V122-P6): the checks in order are the shape
 * (`editor.invalid-command` at `/node`, `/field` or `/property`), `editor.unknown-node` (also off
 * the active page), then `editor.invalid-property`: a node outside every component or a component
 * itself (`/node`), a field that does not fit its type (`/field`), a property its component lacks or
 * of another type (`/property`). `null` removes the reference. No change records no step.
 */
export function setPropertyRef(
  document: DocumentV8,
  command: Of<'setPropertyRef'>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { node: id, field, property } = command;
  if (typeof id !== 'string') return fail('editor.invalid-command', '/node');
  if (!isRefField(field)) return fail('editor.invalid-command', '/field');
  if (property !== null && typeof property !== 'string') {
    return fail('editor.invalid-command', '/property');
  }
  const layer = layerOf(document, id, context);
  if ('ok' in layer) return layer;
  const { node, source } = layer;
  if (!propertyRefFits(field, node.type)) return fail('editor.invalid-property', '/field');
  const known = (entry: ComponentProperty) =>
    entry.id === property && entry.type === REF_TYPES[field];
  if (property !== null && !definitionsOf(nodesOf(document), source).some(known)) {
    return fail('editor.invalid-property', '/property');
  }
  if ((node.propertyRefs?.[field] ?? null) === property) return unchanged(document);
  const { [field]: _old, ...rest } = node.propertyRefs ?? {};
  void _old;
  const draft = new Draft(document);
  draft.set(withRefs(node, property === null ? rest : { ...rest, [field]: property }));
  return success(finish(draft), draft, []);
}

/** A value `setInstanceProperty` takes, by its shape alone. */
function isValue(value: unknown): value is PropertyValue {
  return (
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'object' &&
      value !== null &&
      Object.keys(value).length === 1 &&
      Object.hasOwn(value, 'symbol') &&
      typeof (value as Loose).symbol === 'string')
  );
}

/**
 * `setInstanceProperty { id, node?, property, value }` (V122-P6): the checks in order are the shape
 * (`editor.invalid-command` at `/id`, `/node`, `/property` or `/value`), `editor.unknown-node` (also
 * off the active page), `editor.not-an-instance`, `editor.invalid-override` (`node`, a key of
 * V122-K1, names no nested instance, at `/node`), `editor.invalid-property` (a property the shown
 * component lacks, at `/property`; a value of another type, at `/value`), `editor.not-a-symbol` (a
 * `{ symbol }` that names no component, at `/value`; a set stands for its first child), the model's
 * codes for a text, then `editor.symbol-cycle` at `/value`, the depth and expansion checks and the
 * caps. `null` removes the value. No change records no step. Where the value shows another
 * component, the instance's keys below move by layer path, as under a `symbol` override (K4).
 */
export function setInstanceProperty(
  document: DocumentV8,
  command: Of<'setInstanceProperty'>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { id, node, property } = command;
  let value: PropertyValue | null = command.value;
  if (typeof id !== 'string') return fail('editor.invalid-command', '/id');
  if (node !== undefined && typeof node !== 'string') {
    return fail('editor.invalid-command', '/node');
  }
  if (typeof property !== 'string') return fail('editor.invalid-command', '/property');
  if (value !== null && !isValue(value)) return fail('editor.invalid-command', '/value');
  const instance = nodeOf(document, id);
  if (instance === undefined || pageOf(documentTree(document), id) !== context.activePage) {
    return fail('editor.unknown-node');
  }
  if (instance.type !== 'instance') return fail('editor.not-an-instance');
  const nodeAt = nodesOf(document);
  const at = node === undefined ? [] : splitOverridePath(node);
  if (
    node !== undefined &&
    (at.length > MAX_OVERRIDE_PATH || layerAt(nodeAt, instance, at)?.node.type !== 'instance')
  ) {
    return fail('editor.invalid-override', '/node');
  }
  const shown = shownSource(nodeAt, instance, at);
  const definition = (shown === null ? [] : definitionsOf(nodeAt, shown)).find(
    (entry) => entry.id === property,
  );
  if (definition === undefined) return fail('editor.invalid-property', '/property');
  if (value !== null && valueType(value) !== definition.type) {
    return fail('editor.invalid-property', '/value');
  }
  if (value !== null && typeof value === 'object') {
    let source = nodeOf(document, value.symbol);
    if (source?.type === 'symbolSet') source = nodeOf(document, source.children[0]!);
    if (source?.type !== 'symbol') return fail('editor.not-a-symbol', '/value');
    value = { symbol: source.id };
  }
  const current = valuesAt(instance, at) ?? {};
  const held = Object.hasOwn(current, property) ? current[property]! : null;
  if (JSON.stringify(held) === JSON.stringify(value)) return unchanged(document);
  const others = Object.entries(current).filter(([key]) => key !== property);
  const values = sortedValues(value === null ? others : [...others, [property, value]]);
  const checked = validateNode(withValuesAt(instance, at, values));
  if (!checked.ok) return fail(checked.code, nodePath(id, checked.path));
  const next = carryShown(nodeAt, instance, checked.node as InstanceNodeV8);
  const draft = new Draft(document);
  draft.setChecked(next, true);
  const result = success(finish(draft), draft, []);
  return !result.ok && result.code === 'editor.symbol-cycle' ? fail(result.code, '/value') : result;
}
