import {
  BINDING_KEYS,
  type BindingKey,
  type BindingRef,
  type DocumentV8,
  type Frame,
  type InstanceNodeV8,
  type NodeSizing,
  type NodeV8,
  type SymbolNodeV8,
} from '@vector-studio/model';
import {
  anchoredResize,
  autoLayoutOf,
  hugsInEffect,
  isAbsolute,
  layoutSizingOf,
  unhug,
  type Hugs,
} from './auto-layout.js';
import { drawPasteIds, NO_TABLES, refsOf, standInIds, type TablesPlan } from './carried-tables.js';
import { filteredRefs, withRefs } from './component-properties.js';
import { Draft, fail, type Failure } from './draft.js';
import {
  nodeOf,
  placeholderIds,
  reportAt,
  success,
  uniqueIds,
  type EditContext,
  type EditResult,
} from './edit-support.js';
import { sourceAppearance, type Expansion, type ExpansionCache } from './expansion.js';
import { withoutExportSettings } from './export-settings-command.js';
import { inMode, nodesOf, withoutReferences } from './override-paths.js';
import { paintOrder } from './paint-order.js';
import type { Size } from './resize.js';
import { contentModes, documentModes, ownMode, rootMode } from './shown-modes.js';
import { documentTree, isContainer, isOpen, nodePath, pageInstances, pageOf } from './tree.js';
import type { DocumentCommand, IdSource } from './types.js';

// Detach and the source deletion rule (MVP M7 contract, sections 5.2 and 5.4). An instance
// becomes a `frame` with its own ID and placement, its effective opacity (instance × source, MVP
// M4 contract, section 5), its source's fill and stroke, and copies of its expansion with fresh
// IDs. Every check runs on a build with placeholder IDs first, so a failed command draws no ID;
// IDs follow the instances in `pages` order, then page-tree pre-order, each expansion in the
// source's pre-order.
//
// A nested instance among the copies stays an instance of its own source (V122-C3), unless the
// same command removes that source or a paste cannot link it: then it is detached in turn, to any
// level, its copies directly after it in the ID order (V122-C4, C5). The expansion has folded the
// outer instances' keys into it, so its copy holds its effective component and overrides, and
// `Draft.finish` drops a folded key or field that fits nothing (V122-K5).
//
// An instance of a component with auto layout becomes a frame that has it too (V-125 contract,
// section 7): where the instance showed its laid-out content, the copies are the layout of that
// frame, so laying it out moves none of them.
//
// The frame takes the variable mode the instance showed its component in, where the instance or the
// component sets one, and the copies the values it showed (V138-B-X5), so nothing is rewritten and
// a binding stays where it holds.

/** An instance to detach: a document or fragment node, or a mapped copy inside an expansion. */
export type Detachment = Readonly<{
  instance: InstanceNodeV8;
  /** Its component as it shows the root (V138-B-X2). */
  source: SymbolNodeV8;
  expansion: Expansion;
  /** The place modes of `expansion.nodes` (V138-B-X1). */
  modes: ReadonlyMap<string, string | undefined>;
  /** The instances of `expansion.nodes` detached in turn, by ID. */
  nested: ReadonlyMap<string, Detachment>;
}>;

/**
 * The detachment of `instance` with its `expansion`: `sourceOf` gives a source by its ID, and a
 * nested instance is detached in turn when `inTurn` holds for its source. `place` is the variable
 * mode of the place where the instance sits, none for a clipboard fragment. One level of recursion
 * per nested level, which V122-S3 bounds.
 */
export function detachment(
  instance: InstanceNodeV8,
  expansion: Expansion,
  sourceOf: (id: string) => SymbolNodeV8,
  inTurn: (source: string) => boolean,
  place?: string,
): Detachment {
  const source = expansion.root ?? sourceOf(instance.symbol);
  const modes = contentModes(expansion.nodes, rootMode(instance, source, place));
  const nested = new Map<string, Detachment>();
  for (const [id, inner] of expansion.nested) {
    const node = expansion.nodes.get(id) as InstanceNodeV8;
    // V122-C3, V165-C3: a copy refers to no property and has no export settings.
    if (!inTurn(node.symbol)) continue;
    const copy = withoutExportSettings(withRefs(node, undefined));
    nested.set(id, detachment(copy, inner, sourceOf, inTurn, modes.get(id)));
  }
  return { instance, source, expansion, modes, nested };
}

/**
 * `planned` with the place modes of a document that calls a mode what `modeOf` answers, undefined
 * for one it lacks; `place` is the mode of the place where the frame goes.
 */
export function withPlaceModes(
  planned: Detachment,
  modeOf: (mode: string | undefined) => string | undefined,
  place: string | undefined,
): Detachment {
  const { instance, source, expansion } = planned;
  const root = modeOf(instance.variableMode ?? ownMode(source)) ?? place;
  const modes = contentModes(expansion.nodes, root, (node) => modeOf(ownMode(node)));
  const nested = new Map<string, Detachment>();
  for (const [id, inner] of planned.nested) {
    nested.set(id, withPlaceModes(inner, modeOf, modes.get(id)));
  }
  return { ...planned, modes, nested };
}

/**
 * The source node of each copy of `planned`, in ID order: the source's pre-order, the copies of an
 * instance detached in turn directly after it (the pre-order of the finished tree).
 */
export function detachedOriginals(planned: Detachment): string[] {
  const out: string[] = [];
  for (const id of planned.expansion.nodes.keys()) {
    out.push(id);
    const inner = planned.nested.get(id);
    if (inner !== undefined) for (const key of detachedOriginals(inner)) out.push(key);
  }
  return out;
}

/** The references of the frame and the copies of `planned` (V157-R2). */
export function detachedRefs(planned: Detachment): BindingRef[] {
  const { instance, source, expansion, nested } = planned;
  const out = refsOf(detachedBindings(source, instance));
  for (const [id, node] of expansion.nodes) {
    const inner = nested.get(id);
    out.push(...(inner === undefined ? refsOf(node) : detachedRefs(inner)));
  }
  return out;
}

/**
 * Writes the copies of `planned` into `draft`, their IDs from `next` in the order of
 * `detachedOriginals`, and returns the frame that takes the instance's place, with ID `id` in
 * `parent`. `link` gives a nested instance that stays one, in the place mode `mode`, its place in
 * the target document.
 */
export function detachInto(
  draft: Draft,
  planned: Detachment,
  id: string,
  parent: string,
  next: () => string,
  link: (nested: InstanceNodeV8, mode: string | undefined) => InstanceNodeV8 = (nested) => nested,
): NodeV8 {
  const { instance, source, expansion, modes, nested } = planned;
  const copyOf = new Map<string, string>();
  const frames = new Map<string, NodeV8>();
  // A container comes before its children, so every parent has its ID.
  const parentOf = (node: NodeV8) =>
    // The source's direct children name the source; their copies name the frame.
    node.parent === source.id ? id : copyOf.get(node.parent)!;
  for (const [key, node] of expansion.nodes) {
    const own = next();
    copyOf.set(key, own);
    const inner = nested.get(key);
    if (inner !== undefined) {
      frames.set(key, detachInto(draft, inner, own, parentOf(node), next, link));
    }
  }
  for (const [key, node] of expansion.nodes) {
    const frame = frames.get(key);
    if (frame !== undefined) {
      draft.setDetached(frame);
      draft.keepIndex(frame.id, true);
      continue;
    }
    const own = withRefs(node.type === 'instance' ? link(node, modes.get(key)) : node, undefined);
    const copy: Record<string, unknown> = {
      // V165-C3: only the outermost frame has export settings, its instance's.
      ...withoutExportSettings(own),
      id: copyOf.get(key)!,
      parent: parentOf(node),
    };
    if (isContainer(node)) copy.children = node.children.map((child) => copyOf.get(child)!);
    draft.setDetached(copy as NodeV8);
    // V125-D5: a copy keeps its place among its siblings, also in an auto-layout frame.
    draft.keepIndex(copy.id as string, true);
  }
  // V125-D2, V169-S6: a flipped instance's frame has no auto layout to draw its children by.
  const flipped = instance.flipX === true || instance.flipY === true;
  const children = flipped
    ? paintOrder(source, (child) => expansion.nodes.get(child))
    : expansion.children;
  return detachedFrame(
    instance,
    source,
    id,
    parent,
    children.map((child) => copyOf.get(child)!),
    expansion.size,
  );
}

/**
 * The frame an instance of `source` becomes (section 5.2), holding `children`; `size` is the size
 * of the box they are laid out in, where the instance hugs and its own can be older (V125-D1).
 */
export function detachedFrame(
  instance: InstanceNodeV8,
  source: SymbolNodeV8,
  id: string,
  parent: string,
  children: readonly string[],
  size?: Size,
): NodeV8 {
  // V-34 section 4.2: detaching keeps the instance's `layoutSizing`, and V78-E4: its
  // `layoutPosition` and `layoutLimits`.
  const { layoutLimits } = instance as NodeSizing;
  const autoLayout = autoLayoutOf(source);
  // V125-D2: a mirrored row is not the layout of its own settings.
  const flipped = instance.flipX === true || instance.flipY === true;
  const hugs = hugsInEffect(instance, flipped ? undefined : source);
  const placed =
    size === undefined || flipped
      ? instance.frame
      : anchoredResize(instance.frame, instance.rotation, size.width, size.height);
  // V125-D1, D2: an auto-layout frame's limits hold on its size, on an axis that hugs the
  // component's.
  const limits =
    autoLayout === null ? layoutLimits : limitsMet(layoutLimits, placed, source.layoutLimits, hugs);
  const sizing = detachedSizing(instance, hugs);
  const variableMode = instance.variableMode ?? ownMode(source);
  const frame: NodeV8 = {
    ...(autoLayout === null || flipped ? {} : { autoLayout }),
    ...(sizing === undefined ? {} : { layoutSizing: sizing }),
    ...(isAbsolute(instance) ? { layoutPosition: 'absolute' as const } : {}),
    ...(limits === undefined ? {} : { layoutLimits: limits }),
    id,
    name: instance.name,
    parent,
    frame: placed,
    rotation: instance.rotation,
    constraints: instance.constraints,
    // The effective opacity, instance × source, so detach keeps the pixels (MVP M4 contract,
    // section 5, M4-Q15 (a)).
    opacity: instance.opacity * source.opacity,
    visible: instance.visible,
    type: 'frame',
    children,
    // The source's fills, border and corner radii (V87-E3), or the instance's override of them
    // (V37-X1), mirrored by its flips (V67-E4), and the instance's own mode (V35-S4).
    ...sourceAppearance(instance, source),
    // The effects the instance draws with (E41-S10): its own, or else its source's.
    effects: instance.effects.length > 0 ? instance.effects : source.effects,
    blendMode: instance.blendMode,
    // V31-S3: detach keeps the instance's lock, as it keeps `visible`.
    ...(instance.locked === true ? { locked: true } : {}),
    // V166-C2: and its ratio lock.
    ...(instance.aspectLock === true ? { aspectLock: true } : {}),
    // V165-C2: and its export settings.
    ...(instance.exportSettings === undefined ? {} : { exportSettings: instance.exportSettings }),
    // V-38 contract, V38-S2: the source's layout grids.
    ...(source.layoutGrids === undefined ? {} : { layoutGrids: source.layoutGrids }),
    // V84-E4: and whether its content shows outside.
    ...(isOpen(source) ? { clipContent: false as const } : {}),
    ...(variableMode === undefined ? {} : { variableMode }),
    // V39-E4: the frame carries the source's paint bindings and the instance's own; the
    // draft drops those that no longer hold (an opacity binding unless the product equals it).
    ...detachedBindings(source, instance),
  };
  // V122-P7: the node keeps its own reference that fits a frame.
  return withRefs(
    frame,
    filteredRefs(instance, (field) => field === 'visible'),
  );
}

/** The sizing of a detached instance: `hug` stays where it is in effect, elsewhere it is fixed. */
function detachedSizing(
  instance: InstanceNodeV8,
  hugs: Hugs,
): NodeSizing['layoutSizing'] | undefined {
  if (instance.layoutSizing === undefined) return undefined;
  const sizing = layoutSizingOf(instance);
  const { horizontal, vertical } = unhug(sizing);
  return {
    horizontal: hugs.horizontal ? 'hug' : horizontal,
    vertical: hugs.vertical ? 'hug' : vertical,
  };
}

/**
 * The bounds of `limits` that `frame` keeps, on the axes of `hugs` those of `source` instead, or
 * undefined for none.
 */
function limitsMet(
  limits: NodeSizing['layoutLimits'],
  { width, height }: Frame,
  source: NodeSizing['layoutLimits'],
  hugs: Hugs,
): NodeSizing['layoutLimits'] {
  const { minWidth, maxWidth } = (hugs.horizontal ? source : limits) ?? {};
  const { minHeight, maxHeight } = (hugs.vertical ? source : limits) ?? {};
  const met = {
    ...(minWidth !== undefined && (hugs.horizontal || width >= minWidth) ? { minWidth } : {}),
    ...(maxWidth !== undefined && (hugs.horizontal || width <= maxWidth) ? { maxWidth } : {}),
    ...(minHeight !== undefined && (hugs.vertical || height >= minHeight) ? { minHeight } : {}),
    ...(maxHeight !== undefined && (hugs.vertical || height <= maxHeight) ? { maxHeight } : {}),
  };
  return Object.keys(met).length === 0 ? undefined : met;
}

/** The detachments of `instances`, their nested instances of a `gone` source detached in turn. */
function plan(
  document: DocumentV8,
  instances: readonly string[],
  gone: ReadonlySet<string>,
  cache: ExpansionCache,
): readonly Detachment[] | Failure {
  const planned: Detachment[] = [];
  for (const id of instances) {
    const result = cache.expand(document, id);
    // Every instance of a valid document names a source, so `result` is never null here.
    if (result === null) return fail('editor.invalid-expansion', nodePath(id));
    if (!result.ok) return fail(result.code, result.path);
    planned.push(
      detachment(
        document.nodes[id] as InstanceNodeV8,
        result.expansion,
        (source) => document.nodes[source] as SymbolNodeV8,
        (source) => gone.has(source),
        documentModes(document)(id),
      ),
    );
  }
  return planned;
}

/** The bindings of a detached instance's frame, in V39-S7 order, or none. */
function detachedBindings(
  source: SymbolNodeV8,
  instance: InstanceNodeV8,
): { bindings?: Partial<Record<BindingKey, BindingRef>> } {
  const out: Partial<Record<BindingKey, BindingRef>> = {};
  for (const key of BINDING_KEYS) {
    // V88-E5: an instance with effects of its own does not draw its source's style.
    // V147-S2: an instance's visibility is its own.
    const own = key === 'visible' || (key === 'effectStyle' && instance.effects.length > 0);
    const ref = instance.bindings?.[key] ?? (own ? undefined : source.bindings?.[key]);
    if (ref !== undefined) out[key] = ref;
  }
  return Object.keys(out).length === 0 ? {} : { bindings: out };
}

/**
 * Runs an edit that detaches `instances` (in ID order) in the same transaction, with the nested
 * instances of the sources `gone` that this would create (V122-C4): `edit` applies
 * the rest of the command to the draft and `complete` finishes and checks it. With instances to
 * detach, the expansions are read first (M7-X3: an invalid one fails the command, after any
 * failure of the edit without the detach, so the section 5.5 order holds), then the whole command
 * is built with placeholder IDs, and only then are IDs drawn (`editor.duplicate-id` last). `edit`
 * gets an ID for each of the `made` slots, drawn first; a failure inside such a copy is reported at
 * its slot's path, and `made.invalid` is what fails the command after its other checks. `edit` also
 * gets an ID for each entry that `made.tables` adds, once for the command: they are drawn last
 * (V157-R6), after those of the detached layers.
 */
export function withDetach(
  document: DocumentV8,
  instances: readonly string[],
  gone: ReadonlySet<string>,
  ids: IdSource,
  cache: ExpansionCache,
  edit: (draft: Draft, made: readonly string[], entries: readonly string[]) => void,
  complete: (draft: Draft) => EditResult,
  made: Readonly<{ slots: readonly string[]; invalid: Failure | null; tables: TablesPlan }> = {
    slots: [],
    invalid: null,
    tables: NO_TABLES,
  },
): EditResult {
  const nodeAt = nodesOf(document);
  const count = made.slots.length;
  const standIns = standInIds(document, made.tables);
  const build = (
    planned: readonly Detachment[],
    drawn: readonly string[],
    entries: readonly string[],
  ) => {
    const draft = new Draft(document);
    let at = count;
    for (const each of planned) {
      const { id, parent } = each.instance;
      // K5: a reference to a removed source that folding leaves in a copy is dropped (V122-C4).
      const link = (nested: InstanceNodeV8, mode: string | undefined) =>
        withoutReferences(inMode(nodeAt, mode), nested, (source) => gone.has(source));
      draft.setDetached(detachInto(draft, each, id, parent, () => drawn[at++]!, link));
    }
    // V122-C4: every other reference to a removed source goes too, on any instance.
    if (gone.size > 0) {
      for (const node of Object.values(document.nodes)) {
        if (node.type !== 'instance') continue;
        if (node.overrides === undefined && node.properties === undefined) continue;
        if (draft.node(node.id) !== node) continue;
        const next = withoutReferences(nodeAt, node, (source) => gone.has(source));
        if (next !== node) draft.setChecked(next, true);
      }
    }
    edit(draft, drawn.slice(0, count), entries);
    return complete(draft);
  };
  if (instances.length === 0 && count === 0) return build([], [], standIns);
  const planned = plan(document, instances, gone, cache);
  if ('ok' in planned) {
    const placeholders = placeholderIds(document, count);
    const alone = build([], placeholders, standIns);
    return alone.ok ? planned : reportAt(alone, placeholders, made.slots);
  }
  // A failure in a copy is reported at its source node, as `duplicateNodes` reports originals.
  const originals = planned.flatMap(detachedOriginals);
  const paths = [...made.slots, ...originals.map((id) => nodePath(id))];
  const placeholders = placeholderIds(document, paths.length);
  const trial = build(planned, placeholders, standIns);
  if (!trial.ok) return reportAt(trial, placeholders, paths);
  if (made.invalid !== null) return made.invalid;
  const drawn = drawPasteIds(document, ids, paths.length, made.tables, standIns, trial.document);
  if ('ok' in drawn) return drawn;
  return build(planned, drawn.nodes, drawn.entries);
}

/** The sources among the nodes of `removed`. */
export function removedSources(
  document: DocumentV8,
  removed: ReadonlySet<string>,
): ReadonlySet<string> {
  return new Set([...removed].filter((id) => nodeOf(document, id)?.type === 'symbol'));
}

/**
 * The instances the source deletion rule detaches when the nodes of `removed` leave the
 * document (section 5.4): every instance outside `removed`, on any page, of a `symbol` inside it,
 * in `pages` order then page-tree pre-order. An instance removed too is deleted, not detached.
 */
export function orphanedInstances(document: DocumentV8, removed: ReadonlySet<string>): string[] {
  const sources = removedSources(document, removed);
  if (sources.size === 0) return [];
  return pageInstances(document)
    .flat()
    .filter((id) => !removed.has(id) && sources.has((document.nodes[id] as InstanceNodeV8).symbol));
}

/**
 * `detachInstances` (section 5.2): instances of the active page at any depth, in the M1 section
 * 4.3.1 order (`ids` shape, `editor.unknown-node`, `editor.not-an-instance`), then the checks of
 * the detached document, then `editor.duplicate-id`. Returns empty `ids`.
 */
export function detachInstances(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'detachInstances' }>,
  context: EditContext,
  cache: ExpansionCache,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  const tree = documentTree(document);
  if (
    ids.some((id) => nodeOf(document, id) === undefined || pageOf(tree, id) !== context.activePage)
  ) {
    return fail('editor.unknown-node');
  }
  if (ids.some((id) => document.nodes[id]!.type !== 'instance')) {
    return fail('editor.not-an-instance');
  }
  const listed = new Set(ids);
  const instances = pageInstances(document)
    .flat()
    .filter((id) => listed.has(id));
  return withDetach(
    document,
    instances,
    new Set(),
    context.ids,
    cache,
    () => {},
    (draft) => success(finish(draft), draft, []),
  );
}
