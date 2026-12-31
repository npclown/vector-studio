import {
  boundTypography,
  isImagePaint,
  MAX_OVERRIDE_PATH,
  overridePath,
  splitOverridePath,
  TYPOGRAPHY_KEYS,
  validateDocument,
  validateNode,
  type DocumentV8,
  type Fill,
  type InstanceNodeV8,
  type NodeV8,
  type OverrideTypography,
  type SymbolNodeV8,
  type SymbolSetNode,
} from '@vector-studio/model';
import { isAbsolute } from './auto-layout.js';
import { Draft, fail, withPosition, type Failure } from './draft.js';
import {
  inserted,
  nodeOf,
  PENDING_ID,
  freshId,
  success,
  type EditContext,
  type EditResult,
  misplacedSection,
} from './edit-support.js';
import type { BooleanResults } from './boolean-result.js';
import type { ExpansionCache } from './expansion.js';
import { freed, storedTypography } from './instance-typography.js';
import { readAsset, withAssets } from './image-commands.js';
import {
  applies,
  carryKeys,
  layerAt,
  layerValue,
  nodesOf,
  OVERRIDE_FIELDS,
  typographyAt,
  unresizedAs,
  withMaps,
  type Layer,
} from './override-paths.js';
import { MIN_AUTHORED_TEXT_SIZE } from './text.js';
import { childrenOf, documentTree, nodePath, pageOf, treeDepthViolation } from './tree.js';
import type { DocumentCommand } from './types.js';
import { distinctVariant, valueFromName } from './variant-names.js';
import { visualBounds } from './visual-bounds.js';

// Component variants and instance property overrides (V-37 contract, sections 4.1 and 4.2):
// `combineAsVariants`, `setVariantProperties`, `setInstanceVariant`, `setInstanceOverride` and
// `resetInstanceOverrides`, and `setInstanceTypography` (V-172 contract, section 5).
// The set rules a command can break (entering and leaving a set, an empty set) are
// `Draft.finish`'s, so every command shares them.

type Finish = (draft: Draft) => DocumentV8 | Failure;
type Loose = Record<string, unknown>;

const START = { horizontal: 'start', vertical: 'start' } as const;
/** The component set's border colour, #9747FF. */
const SET_BORDER = { r: 0x97 / 255, g: 0x47 / 255, b: 1, a: 1 } as const;
/** The room a new set leaves around its variants (section 4.1). */
const SET_MARGIN = 20;
const escaped = (key: string) => key.replaceAll('~', '~0').replaceAll('/', '~1');
const unchanged = (document: DocumentV8): EditResult => ({
  ok: true,
  document,
  touched: [],
  created: [],
});
const isObject = (value: unknown): value is Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const byUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The node `id` as a node of the active page, else `editor.unknown-node`. */
function onPage(document: DocumentV8, context: EditContext, id: string): NodeV8 | undefined {
  const node = nodeOf(document, id);
  return node !== undefined && pageOf(documentTree(document), id) === context.activePage
    ? node
    : undefined;
}

/**
 * `combineAsVariants { ids }` (section 4.1): the checks in order are the shape of `ids`
 * (`editor.invalid-command` at `/ids`: a list of at least two distinct strings),
 * `editor.unknown-node` (also a node off the active page), `editor.not-a-symbol`,
 * `editor.not-siblings`, `editor.invalid-variant` (one is in a set already), the wrap checks and
 * `editor.duplicate-id`.
 */
export function combineAsVariants(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'combineAsVariants' }>,
  context: EditContext,
  expansions: ExpansionCache,
  finish: Finish,
): EditResult {
  const ids: unknown = command.ids;
  if (
    !Array.isArray(ids) ||
    ids.length < 2 ||
    (ids as unknown[]).some((id) => typeof id !== 'string') ||
    new Set(ids as string[]).size !== ids.length
  ) {
    return fail('editor.invalid-command', '/ids');
  }
  const listed = ids as string[];
  const nodes = listed.map((id) => onPage(document, context, id));
  if (nodes.some((node) => node === undefined)) return fail('editor.unknown-node');
  const misplaced = misplacedSection(document, listed);
  if (misplaced !== null) return misplaced;
  if (nodes.some((node) => node!.type !== 'symbol')) return fail('editor.not-a-symbol');
  const owner = nodes[0]!.parent;
  if (nodes.some((node) => node!.parent !== owner)) return fail('editor.not-siblings');
  if (document.nodes[owner]?.type === 'symbolSet') return fail('editor.invalid-variant');
  // Every check runs with a placeholder ID first, so a failed command draws no ID.
  let placeholder = PENDING_ID;
  for (
    let n = 1;
    document.pages.some((page) => page.id === placeholder) ||
    Object.hasOwn(document.nodes, placeholder);
    n += 1
  ) {
    placeholder = `${PENDING_ID}-${n}`;
  }
  const trial = buildSet(
    document,
    listed,
    owner,
    placeholder,
    expansions,
    context.booleans,
    finish,
  );
  if (!trial.ok) {
    const prefix = nodePath(placeholder);
    const path = trial.path;
    return path !== undefined && (path === prefix || path.startsWith(`${prefix}/`))
      ? fail(trial.code, path.slice(prefix.length) || undefined)
      : trial;
  }
  const id = freshId(document, context.ids);
  if (id === null) return fail('editor.duplicate-id');
  return buildSet(document, listed, owner, id, expansions, context.booleans, finish);
}

function buildSet(
  document: DocumentV8,
  ids: readonly string[],
  owner: string,
  id: string,
  expansions: ExpansionCache,
  booleans: BooleanResults | undefined,
  finish: Finish,
): EditResult {
  const siblings = childrenOf(documentTree(document), owner);
  const members = siblings.filter((child) => ids.includes(child));
  const symbols = members.map((member) => document.nodes[member]! as SymbolNodeV8);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const symbol of symbols) {
    const b = visualBounds(document, symbol, expansions, booleans);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  const x = minX - SET_MARGIN;
  const y = minY - SET_MARGIN;
  const set: SymbolSetNode = {
    id,
    name: 'Component set',
    parent: owner,
    frame: {
      x,
      y,
      width: maxX - minX + 2 * SET_MARGIN,
      height: maxY - minY + 2 * SET_MARGIN,
    },
    rotation: 0,
    constraints: START,
    opacity: 1,
    visible: true,
    type: 'symbolSet',
    children: members,
    fills: [],
    stroke: {
      color: SET_BORDER,
      width: 1,
      cap: 'butt',
      join: 'miter',
      miterLimit: 4,
      dash: { pattern: [4, 4], phase: 0 },
    },
    effects: [],
    blendMode: 'passThrough',
  };
  const draft = new Draft(document);
  // V78-E4: the set takes the symbols' place.
  draft.set(withPosition(set, symbols.every(isAbsolute)));
  // The symbols keep their page placement; each names its variant from its own name (V37-N1),
  // made distinct in child order (V37-N2).
  const seen = new Set<string>();
  for (const symbol of symbols) {
    const variant = distinctVariant({ 'Property 1': valueFromName(symbol.name) }, seen);
    draft.set({
      ...withPosition(symbol, false),
      parent: id,
      frame: { ...symbol.frame, x: symbol.frame.x - x, y: symbol.frame.y - y },
      variant,
    });
  }
  const top = siblings.indexOf(members[members.length - 1]!) - (members.length - 1);
  draft.setChildren(
    owner,
    inserted(
      siblings.filter((child) => !ids.includes(child)),
      top,
      [id],
    ),
  );
  const deep = treeDepthViolation(draft, [id]);
  if (deep !== null) return fail('document.invalid-field', nodePath(deep, '/parent'));
  return success(finish(draft), draft, [id], [id]);
}

/**
 * `setVariantProperties { updates }` (section 4.1): the checks in order are the shape
 * (`editor.invalid-command` at `/updates`, an entry's `/id` or `/variant`: a non-empty list of
 * distinct IDs), `editor.unknown-node`, `editor.not-a-symbol`, `editor.invalid-variant` (not in a
 * set), then the model's V37-S2 codes on the whole result.
 */
export function setVariantProperties(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'setVariantProperties' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const updates: unknown = command.updates;
  if (!Array.isArray(updates) || updates.length === 0) {
    return fail('editor.invalid-command', '/updates');
  }
  const seen = new Set<string>();
  for (let i = 0; i < updates.length; i += 1) {
    const entry: unknown = updates[i];
    if (!isObject(entry)) return fail('editor.invalid-command', `/updates/${i}`);
    if (typeof entry.id !== 'string' || seen.has(entry.id)) {
      return fail('editor.invalid-command', `/updates/${i}/id`);
    }
    seen.add(entry.id);
    if (!isObject(entry.variant)) return fail('editor.invalid-command', `/updates/${i}/variant`);
  }
  const entries = updates as { id: string; variant: Record<string, string> }[];
  const nodes = entries.map((entry) => onPage(document, context, entry.id));
  if (nodes.some((node) => node === undefined)) return fail('editor.unknown-node');
  if (nodes.some((node) => node!.type !== 'symbol')) return fail('editor.not-a-symbol');
  if (nodes.some((node) => document.nodes[node!.parent]?.type !== 'symbolSet')) {
    return fail('editor.invalid-variant');
  }
  const draft = new Draft(document);
  entries.forEach((entry, i) => {
    draft.set({ ...(nodes[i] as SymbolNodeV8), variant: entry.variant });
  });
  const finished = finish(draft);
  if ('ok' in finished) return finished;
  const checked = validateDocument(finished);
  if (!checked.ok) return fail(checked.code, checked.path);
  return success(finished, draft, []);
}

/**
 * `setInstanceVariant { id, values }` (section 4.1): the checks in order are the shape
 * (`editor.invalid-command` at `/id`, `/values` or `/values/<name>`), `editor.unknown-node`
 * (also off the active page), `editor.not-an-instance`, `editor.invalid-variant` (the source is in
 * no set), `editor.no-such-variant` (a name the set lacks, else no variant matching), then the
 * M7-S5 and expansion checks of the instance as a reparented node. The overrides carry by layer
 * path; a command naming the current variant changes nothing and records no step.
 */
export function setInstanceVariant(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'setInstanceVariant' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { id, values } = command as Loose;
  if (typeof id !== 'string') return fail('editor.invalid-command', '/id');
  if (!isObject(values) || Object.keys(values).length === 0) {
    return fail('editor.invalid-command', '/values');
  }
  for (const name of Object.keys(values)) {
    if (typeof values[name] !== 'string') {
      return fail('editor.invalid-command', `/values/${escaped(name)}`);
    }
  }
  const instance = onPage(document, context, id);
  if (instance === undefined) return fail('editor.unknown-node');
  if (instance.type !== 'instance') return fail('editor.not-an-instance');
  const source = document.nodes[instance.symbol];
  const set = source === undefined ? undefined : document.nodes[source.parent];
  if (source?.type !== 'symbol' || set?.type !== 'symbolSet' || source.variant === undefined) {
    return fail('editor.invalid-variant');
  }
  const wanted = values as Record<string, string>;
  const unknown = Object.keys(wanted).find((name) => !Object.hasOwn(source.variant!, name));
  if (unknown !== undefined) return fail('editor.no-such-variant', `/values/${escaped(unknown)}`);
  const variant = { ...source.variant, ...wanted };
  const target = set.children
    .map((child) => document.nodes[child])
    .find(
      (child): child is SymbolNodeV8 =>
        child?.type === 'symbol' && same(child.variant, sortedCopy(variant)),
    );
  if (target === undefined) return fail('editor.no-such-variant', '/values');
  if (target.id === source.id) return unchanged(document);

  return retarget(document, instance, source, target, finish, '/values');
}

/**
 * `instance` of `source` as an instance of `target` (V-37 section 4.1, V101-C3), a reference
 * cycle reported at `at`, the argument that names the target (V122-S2): an unresized instance
 * takes the target's size and hugs where it does (V125-H9), the overrides carry by layer path, and
 * with `rename` an instance still named by its component takes the target's name.
 */
function retarget(
  document: DocumentV8,
  instance: InstanceNodeV8,
  source: SymbolNodeV8,
  target: SymbolNodeV8,
  finish: Finish,
  at: '/values' | '/symbol',
  rename = false,
): EditResult {
  const name = rename && namedAsComponent(document, instance, source) ? target.name : instance.name;
  const sized = unresizedAs(instance, source, target) ?? instance;
  const swapped = { ...sized, name, symbol: target.id };
  const draft = new Draft(document);
  draft.setChecked(carryKeys(nodesOf(document), instance, swapped, []), true);
  const result = success(finish(draft), draft, []);
  return !result.ok && result.code === 'editor.symbol-cycle' ? fail(result.code, at) : result;
}

/**
 * V101-C3: whether `instance` still has a name its component gave it: its source's, or that of
 * another variant of the source's set (a variant switch keeps the name).
 */
function namedAsComponent(
  document: DocumentV8,
  instance: InstanceNodeV8,
  source: SymbolNodeV8,
): boolean {
  if (instance.name === source.name) return true;
  const set = document.nodes[source.parent];
  return (
    set?.type === 'symbolSet' &&
    set.children.some((child) => document.nodes[child]?.name === instance.name)
  );
}

/**
 * `swapInstance { id, symbol }` (V-101 contract, section 2): the checks in order are the shape
 * (`editor.invalid-command` at `/id` or `/symbol`), `editor.unknown-node` (the instance missing
 * or off the active page, or no node `symbol`), `editor.not-an-instance`, `editor.not-a-symbol`,
 * then the checks of an edited instance. A set stands for its first child. The current source
 * changes nothing and records no step.
 */
export function swapInstance(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'swapInstance' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { id, symbol } = command as Loose;
  if (typeof id !== 'string') return fail('editor.invalid-command', '/id');
  if (typeof symbol !== 'string') return fail('editor.invalid-command', '/symbol');
  const instance = onPage(document, context, id);
  let target = nodeOf(document, symbol);
  if (instance === undefined || target === undefined) return fail('editor.unknown-node');
  if (instance.type !== 'instance') return fail('editor.not-an-instance');
  if (target.type === 'symbolSet') target = nodeOf(document, target.children[0]!);
  if (target?.type !== 'symbol') return fail('editor.not-a-symbol');
  const source = document.nodes[instance.symbol];
  if (source?.type !== 'symbol') return fail('editor.not-a-symbol');
  if (target.id === source.id) return unchanged(document);
  return retarget(document, instance, source, target, finish, '/symbol', true);
}

const sortedCopy = (variant: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.keys(variant)
      .sort(byUnits)
      .map((key) => [key, variant[key]]),
  );

/**
 * The instance `id` of the active page and the layer that key `node` names in it (V122-K1), or a
 * failure. The layer has the values it shows without that key.
 */
function overridable(
  document: DocumentV8,
  context: EditContext,
  id: string,
  node: string | undefined,
): { instance: InstanceNodeV8; layer: Layer | undefined } | Failure {
  const instance = onPage(document, context, id);
  if (instance === undefined) return fail('editor.unknown-node');
  if (instance.type !== 'instance') return fail('editor.not-an-instance');
  if (node === undefined) return { instance, layer: undefined };
  const without = withOverride(instance, node, {});
  const ids = splitOverridePath(node);
  const layer = ids.length > MAX_OVERRIDE_PATH ? null : layerAt(nodesOf(document), without, ids);
  if (layer === null) return fail('editor.invalid-override', '/node');
  return { instance, layer };
}

/** `instance` with `override` under key `node`, or without that key when it is empty. */
function withOverride(instance: InstanceNodeV8, node: string, override: Loose): InstanceNodeV8 {
  const entries = Object.entries(instance.overrides ?? {}).filter(([key]) => key !== node);
  if (Object.keys(override).length > 0) entries.push([node, override]);
  entries.sort(([a], [b]) => byUnits(a, b));
  return withMaps(instance, { text: instance.textOverrides, props: Object.fromEntries(entries) });
}

/**
 * `setInstanceOverride { id, node, props, assets? }` (section 4.2): the checks in order are the
 * shape
 * (`editor.invalid-command` at `/id`, `/node`, `/props`, `/props/<key>`: an unknown or undefined
 * field, or `/assets`: no list, or one without `props.fills`), `editor.unknown-node` (also off the
 * active page), `editor.not-an-instance`,
 * `editor.invalid-override` (`node`, a node ID or a path into nested instances (V122-K1), names no
 * layer, at `/node`), then V37-S3's values
 * and applicability (`document.invalid-field` at `/nodes/<id>/overrides/<node>/<field>`), then a
 * `symbol` that names no component (`document.dangling-reference` or `document.invalid-symbol` at
 * that field, V122-K2; a set stands for its first child), then the
 * `assets` (`editor.image-invalid` at `/assets/<index>`: invalid, a key held with other data, or one
 * that `props.fills` does not name; V68-C1), then an
 * image fill the table has no entry for (`editor.image-invalid`, V56-R2) and the expansion. A
 * field equal to the value the layer has without it removes that field's override; an override left
 * empty is removed. A nested instance's property values and a text's typography
 * stay. A `symbol` that changes carries the instance's keys below `node` by layer path,
 * and one that closes a reference cycle fails with `editor.symbol-cycle` at `/props/symbol`.
 */
export function setInstanceOverride(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'setInstanceOverride' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { id, node, props: given, assets } = command as Loose;
  if (typeof id !== 'string') return fail('editor.invalid-command', '/id');
  if (typeof node !== 'string') return fail('editor.invalid-command', '/node');
  if (!isObject(given) || Object.keys(given).length === 0) {
    return fail('editor.invalid-command', '/props');
  }
  let props = given;
  for (const key of Object.keys(props)) {
    if (!(OVERRIDE_FIELDS as readonly string[]).includes(key) || props[key] === undefined) {
      return fail('editor.invalid-command', `/props/${escaped(key)}`);
    }
  }
  if (
    Object.hasOwn(command, 'assets') &&
    !(Array.isArray(assets) && Object.hasOwn(props, 'fills'))
  ) {
    return fail('editor.invalid-command', '/assets');
  }
  const found = overridable(document, context, id, node);
  if ('ok' in found) return found;
  const { instance } = found;
  const layer = found.layer!;
  if (Object.hasOwn(props, 'symbol') && typeof props.symbol === 'string') {
    let source = nodeOf(document, props.symbol);
    if (source?.type === 'symbolSet') source = nodeOf(document, source.children[0]!);
    if (source !== undefined) props = { ...props, symbol: source.id };
  }
  const current = instance.overrides ?? {};
  const merged = { ...(Object.hasOwn(current, node) ? current[node] : {}), ...props } as Loose;
  const checked = validateNode({ ...instance, overrides: { ...current, [node]: merged } });
  if (!checked.ok) return fail(checked.code, nodePath(id, checked.path));
  const valid = (checked.node as InstanceNodeV8).overrides![node]! as Loose;
  for (const field of OVERRIDE_FIELDS) {
    if (Object.hasOwn(props, field) && !applies(field, layer)) {
      return fail('document.invalid-field', nodePath(id, `/overrides/${escaped(node)}/${field}`));
    }
  }
  if (Object.hasOwn(props, 'symbol')) {
    const type = nodeOf(document, valid.symbol)?.type;
    if (type !== 'symbol') {
      return fail(
        type === undefined ? 'document.dangling-reference' : 'document.invalid-symbol',
        nodePath(id, `/overrides/${escaped(node)}/symbol`),
      );
    }
  }
  let images = document.images;
  if (Object.hasOwn(props, 'fills')) {
    const fills = valid.fills as readonly Fill[];
    // V68-C1: the images the command brings, each one that a fill names.
    for (const [index, value] of ((assets ?? []) as readonly unknown[]).entries()) {
      const at = `/assets/${index}`;
      const read = readAsset(value, at);
      if ('ok' in read) return read;
      const table = withAssets(images, [read], [at]);
      if ('ok' in table) return table;
      if (!fills.some(({ paint }) => isImagePaint(paint) && paint.image === read.key)) {
        return fail('editor.image-invalid', at);
      }
      images = table.images;
    }
    // V56-R2: an image fill the command writes names an entry of the image table.
    for (const [index, { paint }] of fills.entries()) {
      if (isImagePaint(paint) && !Object.hasOwn(images ?? {}, paint.image)) {
        const at = `/overrides/${escaped(node)}/fills/${index}/paint/image`;
        return fail('editor.image-invalid', nodePath(id, at));
      }
    }
  }
  // A value the layer has without this instance's field is no override. The field may stand over
  // one that an inner instance stores (V122-X2).
  const kept: Loose = {};
  for (const field of OVERRIDE_FIELDS) {
    if (!Object.hasOwn(valid, field)) continue;
    if (!same(valid[field], layerValue(layer, field))) kept[field] = valid[field];
  }
  // V122-P3: the property values of a nested instance stay, `setInstanceProperty` writes them.
  if (valid.properties !== undefined) kept.properties = valid.properties;
  // V172-K1: and the typography of a text, `setInstanceTypography`.
  if (valid.typography !== undefined) kept.typography = valid.typography;
  let next = withOverride(instance, node, kept);
  if (Object.hasOwn(props, 'symbol')) {
    next = carryKeys(nodesOf(document), instance, next, splitOverridePath(node));
  }
  const result = writeOverrides(document, instance, next, finish, images);
  return !result.ok && result.code === 'editor.symbol-cycle'
    ? fail(result.code, '/props/symbol')
    : result;
}

/** The type that a value of each key of a typography has (V172-C3). */
const TYPOGRAPHY_TYPES: Readonly<Record<string, 'string' | 'number' | 'boolean'>> = {
  ...{ style: 'string', family: 'string', size: 'number', weight: 'number', italic: 'boolean' },
  ...{ letterSpacing: 'number', lineHeight: 'number', lineHeightPx: 'number' },
};

/**
 * `setInstanceTypography { id, node, typography }` (V-172 contract, section 5): the checks in order
 * are the shape (`editor.invalid-command` at `/id`, `/node`, `/typography` or `/typography/<key>`:
 * an unknown key, a value of the wrong type, `style` beside another key), `editor.unknown-node`
 * (also off the active page), `editor.not-an-instance`, `editor.invalid-override` (`node` names no
 * layer, at `/node`), `editor.not-a-text-node` (at `/node`), `editor.unknown-style` (at
 * `/typography/style`), the model's rules on the values (`document.invalid-field` at
 * `/typography/<key>`), the authored size floor (`editor.invalid-command` at `/typography/size`)
 * and the expansion. `null` removes the record, or the key it is given for; a `style` binds the
 * record and any other key frees it. What changes nothing is not stored (V172-C2), and a command
 * that changes nothing records no step.
 */
export function setInstanceTypography(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'setInstanceTypography' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { id, node, typography: given } = command as Loose;
  if (typeof id !== 'string') return fail('editor.invalid-command', '/id');
  if (typeof node !== 'string') return fail('editor.invalid-command', '/node');
  if (given !== null && (!isObject(given) || Object.keys(given).length === 0)) {
    return fail('editor.invalid-command', '/typography');
  }
  const patch = given ?? {};
  for (const key of Object.keys(patch)) {
    const type = Object.hasOwn(TYPOGRAPHY_TYPES, key) ? TYPOGRAPHY_TYPES[key] : undefined;
    if (type === undefined || (patch[key] !== null && typeof patch[key] !== type)) {
      return fail('editor.invalid-command', `/typography/${escaped(key)}`);
    }
  }
  if (Object.hasOwn(patch, 'style') && Object.keys(patch).length > 1) {
    return fail('editor.invalid-command', '/typography/style');
  }
  const found = overridable(document, context, id, node);
  if ('ok' in found) return found;
  const { instance } = found;
  const beneath = typographyAt(found.layer!);
  if (beneath === null) return fail('editor.not-a-text-node', '/node');

  const overrides = instance.overrides ?? {};
  const { typography: current = {}, ...others } = Object.hasOwn(overrides, node)
    ? overrides[node]!
    : {};
  let wanted: OverrideTypography = {};
  if (typeof patch.style === 'string') {
    const style = document.textStyles?.find((one) => one.id === patch.style);
    if (style === undefined) return fail('editor.unknown-style', '/typography/style');
    wanted = boundTypography(style);
  } else if (given !== null) {
    const values = Object.entries(patch).filter(([, value]) => value !== null);
    const set = Object.fromEntries(values) as OverrideTypography;
    if (values.length > 0) {
      const checked = validateNode({ ...instance, overrides: { [node]: { typography: set } } });
      if (!checked.ok) {
        const prefix = `/overrides/${escaped(node)}`;
        return fail(checked.code, checked.path.slice(prefix.length));
      }
      if (set.size !== undefined && set.size < MIN_AUTHORED_TEXT_SIZE) {
        return fail('editor.invalid-command', '/typography/size');
      }
    }
    const { lineHeightPx, ...rest } = freed(current);
    // V172-C1: a line height given alone stands over a px value.
    const px = set.lineHeight !== undefined || lineHeightPx === undefined ? {} : { lineHeightPx };
    const merged: OverrideTypography = { ...rest, ...px, ...set };
    wanted = Object.fromEntries(
      TYPOGRAPHY_KEYS.flatMap((key) =>
        merged[key] === undefined || patch[key] === null ? [] : [[key, merged[key]] as const],
      ),
    );
  }
  const typography = storedTypography(wanted, beneath);
  const next = withOverride(instance, node, {
    ...others,
    ...(typography === undefined ? {} : { typography }),
  });
  return writeOverrides(document, instance, next, finish);
}

/**
 * `resetInstanceOverrides { id, node? }` (section 4.2): removes the property and text overrides of
 * `node`, or every one; on a nested instance its property values and every key below it go too
 * (V122-K4), while the instance's own property values stay. The checks in
 * order are the shape (`editor.invalid-command` at `/id` or `/node`), `editor.unknown-node`,
 * `editor.not-an-instance` and `editor.invalid-override` (`node` names no layer, at `/node`). A
 * reset that removes nothing records no step.
 */
export function resetInstanceOverrides(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'resetInstanceOverrides' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { id, node } = command as Loose;
  if (typeof id !== 'string') return fail('editor.invalid-command', '/id');
  if (node !== undefined && typeof node !== 'string') {
    return fail('editor.invalid-command', '/node');
  }
  const found = overridable(document, context, id, node);
  if ('ok' in found) return found;
  const { instance, layer } = found;
  const below = layer?.node.type === 'instance' ? overridePath([node!, '']) : null;
  const without = <T>(record: Readonly<Record<string, T>> = {}) =>
    Object.fromEntries(
      Object.entries(record).filter(
        ([key]) => node !== undefined && key !== node && !(below !== null && key.startsWith(below)),
      ),
    );
  const next = withMaps(instance, {
    text: without(instance.textOverrides),
    props: without(instance.overrides),
  });
  return writeOverrides(document, instance, next, finish);
}

/**
 * The instance with new text and property overrides and the image table, as one step; unchanged
 * records none.
 */
function writeOverrides(
  document: DocumentV8,
  instance: InstanceNodeV8,
  next: InstanceNodeV8,
  finish: Finish,
  images: DocumentV8['images'] = document.images,
): EditResult {
  // A new table entry alone is a change: it restores an image the document had lost (V68-C1).
  if (
    images === document.images &&
    same(next.textOverrides, instance.textOverrides) &&
    same(next.overrides, instance.overrides)
  ) {
    return unchanged(document);
  }
  const draft = new Draft(document);
  draft.setImages(images);
  draft.setChecked(next, true);
  return success(finish(draft), draft, []);
}
