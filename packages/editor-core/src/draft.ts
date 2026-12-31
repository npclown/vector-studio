import {
  BINDING_KEYS,
  MAX_COMPONENT_PROPERTIES,
  MAX_IMAGE_TABLE_BYTES,
  MAX_TREE_DEPTH,
  bindingHolds,
  bindingRangeFits,
  bindingTarget,
  bindingTypeFits,
  boundValue,
  ownsEverySide,
  imageDataBytes,
  isLayoutKey,
  isImagePaint,
  isModeHolder,
  isOverridePath,
  propertyRefFits,
  resolvedValue,
  sameBindingValue,
  splitOverridePath,
  tablesOf,
  validateNode,
  variableModes,
  withBoundValue,
  type BindingKey,
  type BindingRef,
  type BindingTables,
  type BindingTarget,
  type BindingValue,
  type ComponentProperty,
  type Bindings,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeOverride,
  type Frame,
  type LayoutFields,
  type NodeSizing,
  type ImageAsset,
  type NodeV8,
  type PageV8,
  type SymbolNodeV8,
  type SymbolSetNode,
  type TextNodeV8,
} from '@vector-studio/model';
import {
  anchoredResize,
  autoLayoutOf,
  hugsInEffect,
  constrainAbsolute,
  isAbsolute,
  layoutFrame,
  layoutSizingOf,
  isBaselineRow,
  linesOf,
  NoTextLayoutError,
  participantsOf,
  type LayoutEnv,
  wraps,
} from './auto-layout.js';
import {
  definedPropertyIds,
  definitionHolder,
  distinctName,
  filteredRefs,
  ownDefinitions,
  outsideSet,
  renamedValues,
  withDefinitions,
  withoutExposed,
  withPreferred,
  withRefs,
  withRenamedRefs,
} from './component-properties.js';
import type { ExpansionCache } from './expansion.js';
import { imageKeys } from './fills.js';
import { rotatedBounds } from './geometry.js';
import { deepFreeze } from './freeze.js';
import { InstanceSizes, type LayoutSizes } from './instance-sizes.js';
import { withoutStaleStyles, withRecordStyles } from './instance-typography.js';
import {
  addWrite,
  dropWrite,
  isLayoutValue,
  writeLayoutValues,
  type LayoutWrites,
} from './layout-values.js';
import { NodeTable } from './node-table.js';
import { distinctVariant, namesOf, tupleKey, valueFromName } from './variant-names.js';
import { refitGroup, resizeContainer, type Size, type WritableTree } from './resize.js';
import { mapValues, type NodeAt } from './override-paths.js';
import { overrideNeeds } from './strokes.js';
import { sameRoom, strokeRoom } from './stroke-room.js';
import { refitFrame, type TextLayouter } from './text.js';
import {
  ancestors,
  childrenOf,
  isContainer,
  isGround,
  isGroup,
  isSection,
  nodePath,
  subtree,
  treeDepth,
} from './tree.js';
import { followFrame } from './shape-recipe.js';
import type { CommandResult, EditorErrorCode } from './types.js';

// The edit draft: a mutable copy of a document that one command changes, then validates and
// freezes. It records every node it created, changed or removed (`touched`).

export type Failure = Extract<CommandResult, { ok: false }>;

export function fail(code: EditorErrorCode, path?: string): Failure {
  return path === undefined ? { ok: false, code } : { ok: false, code, path };
}

/** The extension check of a custom node; other nodes pass. `path` is relative to the node. */
export type CustomCheck = (
  node: NodeV8,
) => Readonly<{ code: EditorErrorCode; path: string }> | null;

/** Whether two versions of a node have the same parent, frame and rotation. */
export function samePlacement(a: NodeV8, b: NodeV8): boolean {
  return (
    a.parent === b.parent &&
    a.rotation === b.rotation &&
    a.frame.x === b.frame.x &&
    a.frame.y === b.frame.y &&
    a.frame.width === b.frame.width &&
    a.frame.height === b.frame.height
  );
}

/** Whether two optional V-34 values are equal (JSON of plain records, keys in fixed order). */
function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** The `variableMode` a node has itself (V138-B-S1). */
const ownMode = (node: NodeV8) => (isModeHolder(node) ? node.variableMode : undefined);

function sameChildren(a: NodeV8, b: NodeV8): boolean {
  const x = (a as { children?: readonly string[] }).children ?? [];
  const y = (b as { children?: readonly string[] }).children ?? [];
  return x.length === y.length && x.every((id, i) => id === y[i]);
}

/**
 * How a gesture update mapped an absolute child (V78-P2): its frame's size and its subtree's nodes
 * before the mapping, and those nodes after it.
 */
export type AbsoluteStart = Readonly<{
  size: Size;
  nodes: readonly NodeV8[];
  result: readonly NodeV8[];
}>;

/**
 * How a gesture update gave a plain frame the size of its variable (V147-E2): the nodes of its
 * subtree before, the frame first, and after the update.
 */
export type SizeStart = Readonly<{ nodes: readonly NodeV8[]; result: readonly NodeV8[] }>;

/**
 * A gesture update's origin (V78-P2): the document at the beginning of the gesture, and the
 * mappings of its earlier updates by child, and by frame those that gave it a variable's size.
 */
export type GestureOrigin = Readonly<{
  document: DocumentV8;
  starts: ReadonlyMap<string, AbsoluteStart>;
  sizes: ReadonlyMap<string, SizeStart>;
}>;

export class Draft implements WritableTree {
  readonly base: DocumentV8;
  /** The draft resizes auto-layout frames without their constraints (V-34 section 4.3). */
  readonly layoutAware = true;
  /** Nodes a command targeted for placement (V-34 section 4.1): drop-order candidates. */
  readonly placed = new Set<string>();
  /** V48-E1: nodes a command placed, with whether they keep the index it gave them. */
  readonly indexed = new Map<string, boolean>();
  /** Nodes a command resized, with their frame before (V-34 section 4.2). */
  readonly resized = new Map<string, Frame>();
  /** Absolute children scaled with their frame, by the frame's multiplied size (V108-E7). */
  private readonly scaledAbsolutes = new Map<string, Size>();
  /** The absolute children this edit mapped (`absoluteStarts`). */
  private readonly starts = new Map<string, Omit<AbsoluteStart, 'result'>>();
  /** The plain frames to which this edit gave a variable's size (`sizeStarts`). */
  private readonly sized = new Map<string, readonly NodeV8[]>();
  /** The nodes that `putBackSizes` put back, in the state they went back to. */
  private readonly rewound = new Map<string, NodeV8>();
  /** The nodes that `absoluteStart` put back. */
  private readonly returned = new Set<string>();
  /** The nodes that a pass gave values of variables, as they were before (V147-E2). */
  private readonly unfollowed = new Map<string, NodeV8>();
  private following = false;
  /** The nodes that only the follow pass wrote, and only in keys that are no layout keys. */
  private readonly painted = new Set<string>();
  private finishing = false;
  private readonly nodes: NodeTable;
  private pages: PageV8[];
  /** Nodes a gesture edit computed from their state at its beginning, besides `placed`. */
  readonly fromBase = new Set<string>();
  /** Nodes created, changed or removed. */
  readonly touched = new Set<string>();
  /**
   * Nodes a paste or a duplicate created, and nodes a gesture update put back to an earlier state
   * of the gesture, which take the mode they are in (V138-B-E3).
   */
  private readonly copied = new Set<string>();
  /** Nodes a detach wrote, whose look stays as it was (V138-B-E2). */
  private readonly detached = new Set<string>();
  /** Nodes set from derived values, validated by `finish`. */
  private readonly unchecked = new Set<string>();
  /** V122-P7: IDs that no node or property has, for the properties a set renews (`success`). */
  readonly properties: string[] = [];
  /** Custom nodes whose extension check the command already ran. */
  private readonly customChecked = new Set<string>();
  /** Text nodes whose auto dimensions `finish` refits (M6a contract, sections 6.2 and 6.3). */
  private readonly textRefits = new Set<string>();
  /**
   * The expansion cache `finish` was given: `success` (`edit-support.ts`) then checks the
   * expansions of the finished document after the structural rules (M7 contract, section 5.5),
   * and the M7 nesting and depth rules of the change against `base` (section 5.3).
   */
  expansions: ExpansionCache | undefined;

  /** The sizes of the instances that hug, once `finish` has a cache to measure with (V125-H2). */
  sizes: LayoutSizes | undefined;

  /** V-39: the colour styles, text styles (V-81) and variables, carried over and replaceable. */
  private tableState: BindingTables;

  /** V-32: the image table (V32-M1), carried and replaceable; absent means none. */
  private imageState: Readonly<Record<string, ImageAsset>> | undefined;

  constructor(base: DocumentV8) {
    this.base = base;
    this.imageState = base.images;
    this.nodes = new NodeTable(base.nodes);
    this.pages = [...base.pages];
    this.tableState = tablesOf(base);
  }

  /** The draft's colour, text, effect and grid styles and variables (V-39, V-81, V-88, V-138). */
  get tables(): BindingTables {
    return this.tableState;
  }

  /** Replaces the tables (V-39 section 3); an absent key removes that table. */
  setTables(tables: BindingTables): void {
    this.tableState = {
      ...(tables.colorStyles === undefined ? {} : { colorStyles: tables.colorStyles }),
      ...(tables.textStyles === undefined ? {} : { textStyles: tables.textStyles }),
      ...(tables.effectStyles === undefined ? {} : { effectStyles: tables.effectStyles }),
      ...(tables.gridStyles === undefined ? {} : { gridStyles: tables.gridStyles }),
      ...(tables.variables === undefined ? {} : { variables: tables.variables }),
    };
  }

  /** The draft's image table (V32-M1), undefined when it has none. */
  get images(): Readonly<Record<string, ImageAsset>> | undefined {
    return this.imageState;
  }

  /** Replaces the image table (V32-E1); undefined removes it. `finish` checks and prunes it. */
  setImages(images: Readonly<Record<string, ImageAsset>> | undefined): void {
    this.imageState = images;
  }

  /** The IDs of every node, for the V-39 resync. */
  nodeIds(): string[] {
    return [...this.nodes.keys()];
  }

  node(id: string): NodeV8 | undefined {
    return this.nodes.get(id);
  }

  page(id: string): PageV8 | undefined {
    return this.pages.find((page) => page.id === id);
  }

  get pageList(): readonly PageV8[] {
    return this.pages;
  }

  /** Replaces or adds a node; `finish` validates it with the model's field rules. */
  set(node: NodeV8): void {
    this.wrote(node.id, node);
    this.nodes.set(node.id, node);
    this.touched.add(node.id);
    this.unchecked.add(node.id);
    this.customChecked.delete(node.id);
  }

  /**
   * As `set`, for a node a detach writes: an override's fills become the node's own, without the
   * image fills whose key the table does not hold, which drew nothing (V56-R2).
   */
  setDetached(node: NodeV8): void {
    this.detached.add(node.id);
    const table = this.imageState ?? {};
    if (imageKeys(node).every((key) => Object.hasOwn(table, key)) || !('fills' in node)) {
      this.set(node);
      return;
    }
    const fills = node.fills.filter(
      ({ paint }) => !isImagePaint(paint) || Object.hasOwn(table, paint.image),
    );
    this.set({ ...node, fills });
  }

  /**
   * Replaces or adds a node the command has already validated with the model's rules, and with
   * its extension when `custom` is true.
   */
  setChecked(node: NodeV8, custom = false): void {
    this.wrote(node.id, node);
    this.nodes.set(node.id, node);
    this.touched.add(node.id);
    this.unchecked.delete(node.id);
    if (custom) this.customChecked.add(node.id);
    else this.customChecked.delete(node.id);
  }

  /** Notes that `id` is about to become `next`. */
  private wrote(id: string, next: NodeV8): void {
    this.sizes?.wrote(id);
    this.painted.delete(id);
    const known = this.unfollowed.has(id);
    if (this.following && !known) this.unfollowed.set(id, this.nodes.get(id)!);
    // The command itself changes a node after a pass did.
    if (!this.following && !this.finishing && known) this.unfollowed.set(id, next);
  }

  /** Runs a step of a pass: the layout step reads the nodes as they were before it (V147-E2). */
  asPass(step: () => void): void {
    this.following = true;
    step();
    this.following = false;
  }

  /** Records nodes an earlier step changed and validated (a gesture's updates). */
  adopt(ids: Iterable<string>): void {
    for (const id of ids) {
      this.touched.add(id);
      this.customChecked.add(id);
    }
  }

  /** Records a command's placement target (V-34 section 4.1). */
  markPlaced(id: string): void {
    this.placed.add(id);
    this.indexed.set(id, false);
  }

  /** V48-E1: whether a moved node keeps its index in an auto-layout frame it enters. */
  keepIndex(id: string, keep: boolean): void {
    this.indexed.set(id, keep);
  }

  /** Records a node the command resized from `before` (V-34 section 4.2); the first wins. */
  markResized(id: string, before: Frame): void {
    if (!this.resized.has(id)) this.resized.set(id, before);
  }

  /**
   * Records an absolute child that a scale multiplied together with its auto-layout frame, whose
   * multiplied size is `owner` (V108-E7): its constraints apply from that size only.
   */
  markScaledAbsolute(id: string, owner: Size): void {
    this.scaledAbsolutes.set(id, { width: owner.width, height: owner.height });
  }

  /** Records a node that a paste or a duplicate created, detached copies apart (V138-B-E3). */
  markCopied(id: string): void {
    this.copied.add(id);
  }

  /** Puts a node back to its state earlier in the gesture, perhaps from another mode (V138-B-E2). */
  restore(node: NodeV8): void {
    this.setChecked(node, true);
    this.copied.add(node.id);
  }

  /**
   * Records a plain frame that a pass gives the size of its variable, with the nodes of its subtree
   * before (V147-E2); the first wins.
   */
  markSized(id: string, nodes: readonly NodeV8[]): void {
    if (!this.sized.has(id)) this.sized.set(id, nodes);
  }

  /**
   * V147-E2: puts each frame that an earlier update of the gesture gave a variable's size, and that
   * `which` accepts, back to where that update found it, with its content, so that updates do not
   * add up. One whose content or size changed since stays. Returns the values that the nodes had
   * until now, for the caller to change where its pass gives another one, and to write.
   */
  putBackSizes(origin: GestureOrigin | undefined, which: (id: string) => boolean): LayoutWrites {
    const writes: LayoutWrites = new Map();
    this.asPass(() => {
      // Outermost first: the content that a frame's start holds includes the frames inside it.
      const starts = [...(origin?.sizes ?? [])]
        .filter(([id]) => this.nodes.has(id) && which(id))
        .map(([id, start]) => ({ id, start, depth: treeDepth(this, id) }));
      starts.sort((a, b) => a.depth - b.depth);
      for (const { id, start } of starts) this.putBackSize(id, start, writes);
    });
    return writes;
  }

  /** Whether `putBackSizes` put a frame back. */
  get hasPutBack(): boolean {
    return this.rewound.size > 0;
  }

  private putBackSize(id: string, { nodes, result }: SizeStart, writes: LayoutWrites): void {
    const node = this.nodes.get(id)!;
    const { width, height } = node.frame;
    const was = result[0]!.frame;
    if (width !== was.width || height !== was.height) return;
    if (!sameNodes(this.members(id).slice(1), result.slice(1))) return;
    const [before, ...content] = nodes;
    for (const member of content) this.restoreWithValues(member, writes);
    const { frame, bindings } = before!;
    const old = anchoredResize(node.frame, node.rotation, frame.width, frame.height);
    this.set({ ...node, frame: old });
    // An axis on which no variable gave the size, such as one that fills, stays as it is now.
    const kept = {
      width: bindings?.width === undefined ? width : frame.width,
      height: bindings?.height === undefined ? height : frame.height,
    };
    this.set({ ...node, frame: anchoredResize(old, node.rotation, kept.width, kept.height) });
    resizeContainer(this, id, old);
    if (kept.width !== width) addWrite(writes, id, 'width', width);
    if (kept.height !== height) addWrite(writes, id, 'height', height);
    for (const member of this.members(id)) this.rewound.set(member.id, member);
    this.copied.add(id);
  }

  /**
   * As `restore`, but each property bound to a variable keeps the value it has now, which the
   * variable may have got since that earlier state; one of a layout key is added to `writes`.
   */
  private restoreWithValues(node: NodeV8, writes: LayoutWrites): void {
    const live = this.nodes.get(node.id)!;
    let next = node;
    for (const key of BINDING_KEYS) {
      const ref = node.bindings?.[key];
      if (ref === undefined || !('variable' in ref)) continue;
      const [value, old] = [boundValue(live, key), boundValue(node, key)];
      if (value === null || old === null || sameBindingValue(value, old)) continue;
      if (!isLayoutKey(key)) next = withBoundValue(next, key, value, () => ({})) ?? next;
      else if (isLayoutValue(value)) addWrite(writes, node.id, key, value);
    }
    this.restore(next);
  }

  /** Writes the values of a pass. */
  writeValues(writes: LayoutWrites): void {
    this.asPass(() => writeLayoutValues(this, writes));
  }

  /** Marks a text node for the refit step of `finish` (M6a contract, section 6.3). */
  markTextRefit(id: string): void {
    this.textRefits.add(id);
  }

  remove(id: string): void {
    this.nodes.delete(id);
    this.touched.add(id);
    this.unchecked.delete(id);
  }

  setPages(pages: readonly PageV8[]): void {
    this.pages = [...pages];
  }

  /** Replaces the children of a page or container. */
  setChildren(owner: string, children: readonly string[]): void {
    const index = this.pages.findIndex((page) => page.id === owner);
    if (index >= 0) {
      this.pages[index] = { ...this.pages[index]!, children: [...children] };
      return;
    }
    const node = this.nodes.get(owner);
    if (!isContainer(node)) throw new Error(`draft: ${owner} owns no children`);
    // A list of existing IDs keeps the node valid, so it needs no new field check.
    const unchecked = this.unchecked.has(owner);
    this.setChecked({ ...node, children: [...children] }, this.customChecked.has(owner));
    if (unchecked) this.unchecked.add(owner);
  }

  /**
   * Deletes groups and mask groups left without children (cascading upward), refits the auto
   * dimensions of the marked text nodes through `layout` (M6a contract, section 6.3; each node
   * is first checked with the model's rules, and without `layout` the edit fails with
   * `editor.no-text-layout`), refits the groups whose children changed placement or membership
   * against `placementBase` (innermost first), validates every derived node with the model's
   * rules and every touched custom node with its extension, and returns the frozen document.
   * The text refit runs whether or not groups refit, so a gesture update refits text too. Then
   * every instance text override whose key no longer names a text node of the instance's source
   * is dropped (M6a contract, section 9, M7-T3, keeping keys valid), in the same transaction.
   * With `expansions`, the instances that hug keep the size of their content (V-125 contract,
   * section 6); without, no instance is measured.
   */
  finish(
    check: CustomCheck,
    options: Readonly<{
      refit: boolean;
      placementBase?: DocumentV8;
      expansions?: ExpansionCache;
      layout?: TextLayouter | undefined;
      /** A gesture's accumulated placement targets (V-34 section 4.1). */
      placed?: Iterable<string> | undefined;
      indexed?: ReadonlyMap<string, boolean> | undefined;
      /** On a gesture update, where absolute children start from (V78-P2). */
      origin?: GestureOrigin | undefined;
    }> = { refit: true },
  ): DocumentV8 | Failure {
    this.expansions = options.expansions;
    this.finishing = true;
    for (const id of options.placed ?? []) this.placed.add(id);
    for (const [id, keep] of options.indexed ?? []) this.indexed.set(id, keep);
    this.deleteEmptyGroups();
    this.normalizeVariants();
    const merged = this.mergeProperties();
    if (merged !== null) return merged;
    this.dropPropertyRefs();
    // Before the text refit and the layout, which read the values it writes (V147-E2).
    this.followModes(options.origin);
    const text = this.refitText(options.layout);
    if (text !== null) return text;
    this.dropPositions();
    // Before the layout, which measures instances with the keys that stay (V125-H2).
    this.pruneOverrides();
    if (options.expansions !== undefined) {
      this.sizes = new InstanceSizes(
        {
          node: (id) => this.nodes.get(id),
          page: (id) => this.page(id),
          base: this.base,
          touched: this.touched,
          variables: this.tableState.variables,
          all: () => this.nodes.values(),
          state: () => (this.checkFields() === null ? this.document() : null),
        },
        options.expansions,
      );
    }
    try {
      this.refit(options.placementBase ?? this.base, options.refit, options.layout, options.origin);
    } catch (error) {
      if (error instanceof NoTextLayoutError) return fail('editor.no-text-layout');
      throw error;
    }
    this.roundPolygons();
    this.correctPreferred();
    this.detachBindings();
    this.freeTypographies();
    const invalid = this.checkFields() ?? this.checkSections();
    if (invalid !== null) return invalid;
    for (const id of this.touched) {
      const node = this.nodes.get(id);
      if (node?.type !== 'custom' || this.customChecked.has(id)) continue;
      const rejected = check(deepFreeze(node));
      if (rejected !== null) return fail(rejected.code, nodePath(id, rejected.path));
    }
    return this.finishImages();
  }

  /**
   * V147-X1: writes the values of a pass and lays out what they change, as `finish` does, for a
   * component as an instance shows it; `sizes` measures the instances in it. Without `layout` each
   * text keeps its box and `onUnmeasured` is called. No binding ends. Null, or why it is invalid.
   */
  layOut(
    writes: LayoutWrites,
    sizes: LayoutSizes,
    check: CustomCheck,
    layout: TextLayouter | undefined,
    onUnmeasured: () => void,
  ): Failure | null {
    this.finishing = true;
    this.sizes = sizes;
    this.writeValues(writes);
    if (layout !== undefined) {
      const text = this.refitText(layout);
      if (text !== null) return text;
    } else if (this.textRefits.size > 0) onUnmeasured();
    this.refit(this.base, true, layout, undefined, onUnmeasured);
    this.roundPolygons();
    const changed = [...this.unchecked];
    const invalid = this.checkFields();
    if (invalid !== null) return invalid;
    for (const id of changed) {
      const rejected = check(deepFreeze(this.nodes.get(id)!));
      if (rejected !== null) return fail(rejected.code, nodePath(id, rejected.path));
    }
    return null;
  }

  /**
   * V170-P4: each rounded polygon the edit wrote takes the points of its frame, whatever wrote that.
   */
  private roundPolygons(): void {
    for (const id of this.touched) {
      const node = this.nodes.get(id);
      if (node === undefined) continue;
      const next = followFrame(node);
      if (next === node) continue;
      this.nodes.set(id, next);
      this.unchecked.add(id);
    }
  }

  /** Holds the nodes set from derived values to the model's field rules. */
  private checkFields(): Failure | null {
    for (const id of this.unchecked) {
      const node = this.nodes.get(id);
      if (node === undefined) continue;
      const result = validateNode(node);
      if (!result.ok) return fail(result.code, nodePath(id, result.path));
      this.nodes.set(id, result.node);
    }
    this.unchecked.clear();
    return null;
  }

  /** V174-K1: every section the edit wrote, also one it wrote as checked, is one S1 and S2 allow. */
  private checkSections(): Failure | null {
    for (const id of this.touched) {
      const node = this.nodes.get(id);
      if (!isSection(node)) continue;
      const result = validateNode(node);
      if (!result.ok) return fail(result.code, nodePath(id, result.path));
      if (!isGround(this, node.parent)) {
        return fail('editor.invalid-parent', nodePath(id, '/parent'));
      }
    }
    return null;
  }

  /**
   * V32-M4: every image paint in a touched node's own fills names an entry of the table
   * (`editor.image-invalid` at the paint's `/image`; an instance's overrides are not checked,
   * V56-R2); then, when a touched node of the base or the draft named an image, the entries no
   * node or override names (V56-R1) are dropped (a full scan, and an emptied table leaves the
   * key absent); the table's decoded total must then be within the limit
   * (`editor.image-too-large`, measured after pruning).
   */
  private finishImages(): DocumentV8 | Failure {
    let held = false;
    for (const id of this.touched) {
      const node = this.nodes.get(id);
      const before = Object.hasOwn(this.base.nodes, id) ? this.base.nodes[id] : undefined;
      if (imageKeys(before).length > 0 || imageKeys(node).length > 0) held = true;
      if (node === undefined || !('fills' in node)) continue;
      for (const [index, fill] of node.fills.entries()) {
        if (!isImagePaint(fill.paint)) continue;
        if (this.imageState === undefined || !Object.hasOwn(this.imageState, fill.paint.image)) {
          return fail('editor.image-invalid', nodePath(id, `/fills/${index}/paint/image`));
        }
      }
    }
    // A command that changed the table (a paste merging entries) prunes as well.
    if ((held || this.imageState !== this.base.images) && this.imageState !== undefined) {
      const named = new Set<string>();
      for (const node of this.nodes.values()) for (const key of imageKeys(node)) named.add(key);
      const keys = Object.keys(this.imageState);
      const kept = keys.filter((key) => named.has(key));
      if (kept.length !== keys.length) {
        this.imageState =
          kept.length === 0
            ? undefined
            : Object.fromEntries(kept.map((key) => [key, this.imageState![key]!]));
      }
    }
    if (this.imageState !== undefined && this.imageState !== this.base.images) {
      let total = 0;
      for (const asset of Object.values(this.imageState)) total += imageDataBytes(asset.data);
      if (total > MAX_IMAGE_TABLE_BYTES) return fail('editor.image-too-large', '/images');
    }
    return this.document();
  }

  /**
   * A reader of the effective modes of the draft's nodes as they are now (V138-B-S2): not to be
   * used after a node's parent or `variableMode` changed.
   */
  modes(): (id: string) => string | undefined {
    return variableModes((id) => this.nodes.get(id), this.tableState.variables?.mode);
  }

  /**
   * V-138 contract, B-E2 and B-E3: the variable bindings of nodes that came to show another mode
   * take that mode's value, so that E4 keeps them. First, a new node whose `variableMode` names no
   * mode of the document loses it. Then a node whose effective mode is not the one it had in
   * `base` follows for each binding that is the base's and whose property still has the base's
   * value. A copy, and a node that a gesture update put back to an earlier state, follows for each
   * binding whose value is the variable's in some mode. A node that a detach wrote keeps its values.
   * The values of the layout keys are written once every binding was judged (V147-E1).
   */
  private followModes(origin: GestureOrigin | undefined): void {
    const { variables } = this.tableState;
    const known = new Set(variables?.modes.map((mode) => mode.id));
    for (const id of this.touched) {
      const node = this.nodes.get(id);
      if (node === undefined || Object.hasOwn(this.base.nodes, id)) continue;
      if (!isModeHolder(node) || node.variableMode === undefined) continue;
      if (known.has(node.variableMode)) continue;
      const { variableMode: _unknown, ...rest } = node;
      void _unknown;
      this.rewrite(rest);
    }
    if (variables === undefined) return;
    const modeOf = this.modes();
    const { nodes } = this.base;
    const baseNode = (id: string) => (Object.hasOwn(nodes, id) ? nodes[id] : undefined);
    const baseMode = variableModes(baseNode, this.base.variables?.mode);
    const writes = this.putBackSizes(
      origin,
      (id) => baseNode(id) !== undefined && baseMode(id) !== modeOf(id),
    );
    this.following = true;
    this.followCopies(this.copied, modeOf, writes);
    const follow = (id: string) => {
      const old = baseNode(id);
      const mode = modeOf(id)!;
      if (old === undefined || mode === baseMode(id) || this.detached.has(id)) return;
      this.showMode(id, mode, writes, (value, _target, key, ref) => {
        const was = old.bindings?.[key];
        if (was === undefined || !('variable' in was) || was.variable !== ref.variable) {
          return false;
        }
        const held = boundValue(old, key);
        return held !== null && sameBindingValue(held, value);
      });
    };
    for (const root of [...this.touched]) {
      const node = this.nodes.get(root);
      const old = baseNode(root);
      // Where a mode changed, one of these two did, at the node or above it.
      if (node === undefined || old === undefined) continue;
      if (node.parent === old.parent && ownMode(node) === ownMode(old)) continue;
      if (baseMode(root) === modeOf(root)) continue;
      const stack = [root];
      while (stack.length > 0) {
        const id = stack.pop()!;
        if (id !== root && ownMode(this.nodes.get(id)!) !== undefined) continue;
        follow(id);
        stack.push(...childrenOf(this, id));
      }
    }
    this.writeValues(writes);
  }

  /** Copies and nodes put back follow for each binding whose value is the variable's in some mode. */
  private followCopies(
    ids: Iterable<string>,
    modeOf: (id: string) => string | undefined,
    writes: LayoutWrites,
  ): void {
    const modes = this.tableState.variables?.modes ?? [];
    for (const id of ids) {
      this.showMode(id, modeOf(id)!, writes, (value, target) =>
        modes.some((mode) => {
          const shown = resolvedValue(target, this.tableState, mode.id);
          return shown !== undefined && sameBindingValue(shown, value);
        }),
      );
    }
  }

  /**
   * Gives each variable binding of a node that does not hold in `mode`, and whose value `follows`
   * accepts, the variable's value in `mode`; that of a layout key is added to `writes`, which may
   * hold the value the node has until now.
   */
  private showMode(
    id: string,
    mode: string,
    writes: LayoutWrites,
    follows: (
      value: BindingValue,
      target: BindingTarget,
      key: BindingKey,
      ref: Extract<BindingRef, { variable: string }>,
    ) => boolean,
  ): void {
    const node = this.nodes.get(id);
    if (node?.bindings === undefined) return;
    const tables = this.tableState;
    let next: NodeV8 = node;
    for (const key of BINDING_KEYS) {
      const ref = node.bindings[key];
      if (ref === undefined || !('variable' in ref)) continue;
      if (bindingHolds(next, key, ref, tables, mode)) {
        dropWrite(writes, id, key);
        continue;
      }
      const target = bindingTarget(tables, ref);
      const value = writes.get(id)?.[key] ?? boundValue(next, key);
      if (target === null || value === null || !bindingTypeFits(target, key)) continue;
      if (!bindingRangeFits(target, key, tables, node)) continue;
      if (!follows(value, target, key, ref)) continue;
      const shown = resolvedValue(target, tables, mode);
      // The property has a value, so no default stroke is made.
      const written = shown === undefined ? null : withBoundValue(next, key, shown, () => ({}));
      if (written === null) continue;
      if (!isLayoutKey(key)) next = written;
      else if (isLayoutValue(shown)) addWrite(writes, id, key, shown);
    }
    if (next === node) return;
    const first = !this.touched.has(id);
    this.set(next);
    if (first) this.painted.add(id);
  }

  /**
   * V-39 contract, E4: each touched node loses every binding that no longer holds against the
   * draft's tables (a missing target, a field it can no longer carry, a value that differs), so
   * a direct edit of a bound property detaches it. The node keeps its unchecked state.
   */
  private detachBindings(): void {
    const modeOf = this.modes();
    for (const id of this.touched) {
      const node = this.nodes.get(id);
      if (node?.bindings === undefined) continue;
      const kept: Partial<Record<(typeof BINDING_KEYS)[number], Bindings[keyof Bindings]>> = {};
      let dropped = false;
      for (const key of BINDING_KEYS) {
        const ref = node.bindings[key];
        if (ref === undefined) continue;
        // V167-E2: a width that no side takes shows nowhere.
        const idle = key === 'strokeWidth' && ownsEverySide(node);
        if (!idle && bindingHolds(node, key, ref, this.tableState, modeOf(id))) kept[key] = ref;
        else dropped = true;
      }
      if (!dropped) continue;
      const { bindings: _old, ...rest } = node;
      void _old;
      const next = (Object.keys(kept).length === 0 ? rest : { ...rest, bindings: kept }) as NodeV8;
      this.nodes.set(id, next);
    }
  }

  /**
   * V172-K5: each touched instance loses the text style of every typography that no longer equals
   * it, as `detachBindings` drops a binding, and keeps the values.
   */
  private freeTypographies(): void {
    for (const id of this.touched) {
      const node = this.nodes.get(id);
      if (node === undefined) continue;
      const next = withoutStaleStyles(node, this.tableState.textStyles);
      if (next !== node) this.nodes.set(id, next);
    }
  }

  /**
   * V157-R6: gives the bindings and the typographies (V172-K4) of `ids` the references of
   * `refOf`, and their `variableMode` the mode of `modeOf`, where undefined removes it. Like
   * `detachBindings`, it changes nothing else that the draft knows of a node.
   */
  renameEntries(
    ids: Iterable<string>,
    refOf: (ref: BindingRef) => BindingRef,
    modeOf: (mode: string) => string | undefined,
  ): void {
    for (const id of ids) {
      let node = this.nodes.get(id);
      if (node === undefined) continue;
      if (node.bindings !== undefined) {
        const refs = Object.entries(node.bindings).map(([key, ref]) => [key, refOf(ref)]);
        node = { ...node, bindings: Object.fromEntries(refs) as Bindings };
      }
      if (isModeHolder(node) && node.variableMode !== undefined) {
        const { variableMode: old, ...rest } = node;
        const mode = modeOf(old);
        node = mode === undefined ? rest : { ...node, variableMode: mode };
      }
      node = withRecordStyles(node, (style) => (refOf({ style }) as { style: string }).style);
      this.nodes.set(id, node);
    }
  }

  /** The finished document with other tables. */
  withTables(tables: BindingTables): DocumentV8 {
    this.setTables(tables);
    return this.document();
  }

  /** The current state as a frozen document, without the `finish` rules. */
  document(): DocumentV8 {
    const nodes = this.nodes.toRecord();
    // V-116: a frozen node record holds frozen nodes (`deepFreeze` stops at a frozen object
    // too), so of such a base only the nodes this draft wrote can be new; the others are not
    // visited again.
    if (Object.isFrozen(this.base.nodes)) {
      for (const node of this.nodes.written()) deepFreeze(node);
      Object.freeze(nodes);
    }
    return deepFreeze({
      schemaVersion: 8,
      id: this.base.id,
      ...this.tableState,
      pages: this.pages,
      nodes,
      // V32-M4: the image table is carried; `finish` checks and prunes it.
      ...(this.imageState === undefined ? {} : { images: this.imageState }),
    });
  }

  private refitText(layout: TextLayouter | undefined): Failure | null {
    for (const id of this.textRefits) {
      const node = this.nodes.get(id);
      if (node?.type !== 'text' || node.sizing === 'fixed') continue;
      // A derived size above 4096 or of 0 fails here, before any layout (section 6.3, bounds).
      const result = validateNode(node);
      if (!result.ok) return fail(result.code, nodePath(id, result.path));
      if (layout === undefined) return fail('editor.no-text-layout');
      const valid = result.node as TextNodeV8;
      const frame = refitFrame(valid, layout(valid));
      if (frame !== valid.frame) this.set({ ...valid, frame });
    }
    this.textRefits.clear();
    return null;
  }

  /**
   * Drops the override keys left without their node (deleted, moved out of the source, retyped)
   * or whose instance now names another source: a text key needs a text node (M7-T3), a property
   * key any node of the source subtree (V37-S3). A property field that no longer applies to its
   * node is dropped (V37-X4), an override left empty and an empty map are removed. Runs only when
   * the change can have done so: a touched instance, or a touched node that was a text node or a
   * container in `base`, or left, changed type or changed parent; then it visits every instance
   * with overrides. A key below a nested instance stays while that is an instance of the source's
   * subtree, whatever the rest of it names (V122-K3).
   */
  private pruneOverrides(): void {
    let possible = false;
    for (const id of this.touched) {
      const before = Object.hasOwn(this.base.nodes, id) ? this.base.nodes[id] : undefined;
      const now = this.nodes.get(id);
      if (
        now?.type === 'instance' ||
        before?.type === 'text' ||
        isContainer(before) ||
        (before !== undefined &&
          (now === undefined || now.type !== before.type || now.parent !== before.parent))
      ) {
        possible = true;
        break;
      }
    }
    if (!possible) return;
    for (const node of [...this.nodes.values()]) {
      if (node.type !== 'instance') continue;
      const keys = Object.keys(node.textOverrides);
      const kept = keys.filter((key) =>
        isOverridePath(key)
          ? this.reachesInstance(key, node.symbol)
          : this.isSourceText(key, node.symbol),
      );
      const props = this.keptProps(node);
      if (kept.length === keys.length && props === node.overrides) continue;
      const next: Record<string, unknown> = {
        ...node,
        textOverrides: Object.fromEntries(kept.map((key) => [key, node.textOverrides[key]!])),
      };
      if (props === undefined) delete next.overrides;
      else next.overrides = props;
      // Removing keys keeps a valid node valid, so it needs no new field check.
      this.rewrite(next as NodeV8);
    }
  }

  /**
   * The property overrides of `instance` that still satisfy V37-S3 (V37-X4): the same object when
   * none changes, undefined when none is left.
   */
  private keptProps(instance: InstanceNodeV8): InstanceNodeV8['overrides'] {
    const overrides = instance.overrides;
    if (overrides === undefined) return undefined;
    let changed = false;
    const out: Record<string, NodeOverride> = {};
    for (const key of Object.keys(overrides)) {
      if (isOverridePath(key)) {
        if (this.reachesInstance(key, instance.symbol)) out[key] = overrides[key]!;
        else changed = true;
        continue;
      }
      const target = this.nodes.get(key);
      const isSource = key === instance.symbol;
      if (
        target === undefined ||
        (isSource ? target.type !== 'symbol' : !this.isBelow(key, instance.symbol))
      ) {
        changed = true;
        continue;
      }
      const override = overrides[key]!;
      const fields: Record<string, unknown> = {};
      for (const [field, value] of Object.entries(override)) {
        const needs = overrideNeeds(field);
        if (needs === null ? !isSource : needs in target) fields[field] = value;
      }
      if (Object.keys(fields).length !== Object.keys(override).length) changed = true;
      if (Object.keys(fields).length > 0) out[key] = fields;
    }
    if (!changed) return overrides;
    return Object.keys(out).length === 0 ? undefined : out;
  }

  /** V122-K3: whether the first ID of a path key names an instance below `symbol`. */
  private reachesInstance(key: string, symbol: string): boolean {
    const [first] = splitOverridePath(key);
    return this.nodes.get(first!)?.type === 'instance' && this.isBelow(first!, symbol);
  }

  /** Whether `symbol` is a proper ancestor of `id`. */
  private isBelow(id: string, symbol: string): boolean {
    let up = this.nodes.get(this.nodes.get(id)?.parent ?? '');
    for (let steps = 0; up !== undefined && steps <= MAX_TREE_DEPTH + 1; steps += 1) {
      if (up.id === symbol) return up.type === 'symbol';
      up = this.nodes.get(up.parent);
    }
    return false;
  }

  /** Whether `id` is a text node with the `symbol` node `symbol` among its ancestors. */
  private isSourceText(id: string, symbol: string): boolean {
    return this.nodes.get(id)?.type === 'text' && this.isBelow(id, symbol);
  }

  private deleteEmptyGroups(): void {
    let queue = [...this.touched];
    while (queue.length > 0) {
      const next: string[] = [];
      for (const id of queue) {
        const node = this.nodes.get(id);
        // A set left without children goes with its last variant (V-37 contract, section 2.1).
        if (!(isGroup(node) || node?.type === 'symbolSet') || node.children.length > 0) continue;
        const owner = node.parent;
        this.setChildren(
          owner,
          childrenOf(this, owner).filter((child) => child !== id),
        );
        this.remove(id);
        next.push(owner);
      }
      queue = next;
    }
  }

  /**
   * V-37 contract, sections 2.1 and 4.1: a symbol outside a set loses its `variant` (it left a
   * set), and a symbol that entered a set (a new node, or one whose parent changed) takes the
   * names of the set's first child before the command with that child's values, then V37-N2
   * suffixes in the set's child order. A new symbol of a new set, and a copy of a variant, keep
   * their own values (then N2). Runs only for the sets and symbols the change touched.
   */
  private normalizeVariants(): void {
    const sets = new Set<string>();
    for (const id of this.touched) {
      const node = this.nodes.get(id);
      if (node?.type === 'symbolSet') sets.add(id);
      if (node?.type !== 'symbol') continue;
      if (this.nodes.get(node.parent)?.type === 'symbolSet') sets.add(node.parent);
      else if (node.variant !== undefined) {
        const next: Record<string, unknown> = { ...node };
        delete next.variant;
        this.set(next as NodeV8);
      }
    }
    for (const id of sets) {
      const set = this.nodes.get(id);
      if (set?.type !== 'symbolSet') continue;
      const kids = set.children.map((child) => this.nodes.get(child)).filter(isSymbol);
      const baseSet = Object.hasOwn(this.base.nodes, id) ? this.base.nodes[id] : undefined;
      const wasHere = (kid: SymbolNodeV8) =>
        baseSet !== undefined &&
        Object.hasOwn(this.base.nodes, kid.id) &&
        this.base.nodes[kid.id]!.parent === id;
      const entering = kids.filter((kid) => !wasHere(kid));
      if (entering.length === 0) continue;
      const first =
        baseSet?.type === 'symbolSet' && baseSet.children.length > 0
          ? this.base.nodes[baseSet.children[0]!]
          : undefined;
      const template = first?.type === 'symbol' ? first.variant : undefined;
      const seen = new Set<string>();
      for (const kid of kids) {
        if (wasHere(kid) && kid.variant !== undefined) {
          seen.add(tupleKey(kid.variant, namesOf(kid.variant)));
        }
      }
      for (const kid of entering) {
        const isNew = !Object.hasOwn(this.base.nodes, kid.id);
        const own =
          baseSet === undefined || (isNew && kid.variant !== undefined)
            ? (kid.variant ?? { 'Property 1': valueFromName(kid.name) })
            : (template ?? { 'Property 1': valueFromName(kid.name) });
        const variant = distinctVariant(own, seen);
        if (variant !== kid.variant) this.set({ ...kid, variant });
      }
    }
  }

  /**
   * V122-P7: a symbol that left a set takes a copy of the set's properties its subtree refers to,
   * and one that entered a set gives the set its own: an equal entry is the same property, any
   * other is appended, under a new ID when its ID is taken (its references and the values on its
   * instances follow) and with a V37-N2 suffix when its name is. `editor.invalid-property` at the
   * set's list when it would pass 64.
   */
  private mergeProperties(): Failure | null {
    const baseNode = (id: string) =>
      Object.hasOwn(this.base.nodes, id) ? this.base.nodes[id] : undefined;
    // What each touched symbol outside its set of before brings, and the sets that take it.
    const brought = new Map<string, SymbolNodeV8>();
    const sets = new Set<string>();
    for (const id of this.touched) {
      const node = this.nodes.get(id);
      if (node?.type !== 'symbol') continue;
      const before = baseNode(id);
      if (before?.parent === node.parent) continue;
      const left = before === undefined ? undefined : baseNode(before.parent);
      const refers = () => {
        const refs = new Set(
          subtree(this, id).flatMap((key) => {
            const layer = this.nodes.get(key)!;
            return 'propertyRefs' in layer ? Object.values(layer.propertyRefs ?? {}) : [];
          }),
        );
        return (property: string) => refs.has(property);
      };
      const alone =
        left?.type === 'symbolSet' && ownDefinitions(left).length > 0
          ? withDefinitions(node, ownDefinitions(outsideSet(node, left, refers())))
          : node;
      if (this.nodes.get(node.parent)?.type === 'symbolSet') {
        if (ownDefinitions(alone).length === 0) continue;
        brought.set(id, alone);
        sets.add(node.parent);
      } else if (alone !== node) this.set(alone);
    }
    if (sets.size === 0) return null;
    const names = new Map<string, ReadonlyMap<string, string>>();
    const merged = new Map<string, readonly ComponentProperty[]>();
    let used: Set<string> | null = null;
    const fresh = () => {
      used ??= new Set([...this.nodes.keys(), ...definedPropertyIds(this.nodes.values())]);
      for (let n = 1; ; n += 1) {
        const id = `pending-property-${n}`;
        if (used.has(id)) continue;
        used.add(id);
        this.properties.push(id);
        return id;
      }
    };
    for (const id of sets) {
      const set = this.nodes.get(id) as SymbolSetNode;
      const list = [...ownDefinitions(set)];
      for (const child of set.children) {
        const symbol = brought.get(child);
        if (symbol === undefined) continue;
        const { variant = {} } = this.nodes.get(child) as SymbolNodeV8;
        const renewed = new Map<string, string>();
        for (const entry of ownDefinitions(symbol)) {
          const held = list.find((other) => other.id === entry.id);
          if (held?.name === entry.name && held.type === entry.type) continue;
          const own = held === undefined ? entry.id : fresh();
          if (own !== entry.id) renewed.set(entry.id, own);
          const name = distinctName(
            entry.name,
            (text) => list.some((other) => other.name === text) || Object.hasOwn(variant, text),
          );
          // V171-K2: with its preferred components.
          list.push({ ...entry, id: own, name });
        }
        if (renewed.size > 0) names.set(child, renewed);
      }
      if (list.length > MAX_COMPONENT_PROPERTIES) {
        return fail('editor.invalid-property', nodePath(id, '/properties'));
      }
      merged.set(id, list);
    }
    if (names.size > 0) {
      // The components as they were, which say what each instance shows.
      const nodeAt: NodeAt = (id) => {
        const node = this.nodes.get(id) ?? baseNode(id);
        const own = brought.get(id);
        return own === undefined ? node : { ...own, parent: baseNode(id)?.parent ?? '' };
      };
      const written: NodeV8[] = [];
      for (const node of this.nodes.values()) {
        if (node.type !== 'instance') continue;
        const next = mapValues(nodeAt, node, (values, shown) => {
          const renewed = names.get(shown);
          return renewed === undefined ? values : renamedValues(values, renewed);
        });
        if (next !== node) written.push(next);
      }
      for (const node of written) this.rewrite(node);
      for (const [symbol, renewed] of names) {
        for (const id of subtree(this, symbol)) {
          const node = this.nodes.get(id)!;
          const next = withRenamedRefs(node, renewed);
          if (next !== node) this.rewrite(next);
        }
      }
    }
    for (const id of brought.keys()) this.set(withDefinitions(this.nodes.get(id)!, []));
    for (const [id, list] of merged) this.set(withDefinitions(this.nodes.get(id)!, list));
    return null;
  }

  /**
   * V122-P7: a changed node keeps only the references that fit its type, and one that is new or
   * moved with every node below it none outside a component. V171-K1: likewise `exposed`.
   */
  private dropPropertyRefs(): void {
    const drop = (id: string, inside: boolean) => {
      const written = this.nodes.get(id)!;
      const node = inside && written.type === 'instance' ? written : withoutExposed(written);
      if (node !== written) this.rewrite(node);
      const refs = 'propertyRefs' in node ? node.propertyRefs : undefined;
      if (refs === undefined) return;
      const kept = inside ? filteredRefs(node, (field) => propertyRefFits(field, node.type))! : {};
      if (Object.keys(kept).length < Object.keys(refs).length) this.rewrite(withRefs(node, kept));
    };
    const placed = (id: string) => {
      const node = this.nodes.get(id);
      const before = Object.hasOwn(this.base.nodes, id) ? this.base.nodes[id] : undefined;
      return node !== undefined && before?.parent !== node.parent;
    };
    for (const id of [...this.touched]) {
      const node = this.nodes.get(id);
      if (node === undefined) continue;
      const inside = ancestors(this, id).some((up) => up.type === 'symbol');
      drop(id, inside);
      // The topmost new or moved node visits what is below it.
      if (inside || !isContainer(node) || !placed(id) || placed(node.parent)) continue;
      const stack = [id];
      while (stack.length > 0) {
        const next = stack.pop()!;
        drop(next, false);
        if (this.nodes.get(next)!.type !== 'symbol') stack.push(...childrenOf(this, next));
      }
    }
  }

  /**
   * V171-K3: every preferred list loses its entries for the components the command removed. In
   * place of a variant whose set stays comes the set; in place of a set, the component of the first
   * of its variants that is still there. Neither comes twice.
   */
  private correctPreferred(): void {
    const { nodes } = this.base;
    const removed = new Map<string, NodeV8>();
    for (const id of this.touched) {
      const old = Object.hasOwn(nodes, id) ? nodes[id]! : undefined;
      if (old === undefined || this.nodes.get(id) !== undefined) continue;
      if (old.type === 'symbol' || old.type === 'symbolSet') removed.set(id, old);
    }
    if (removed.size === 0) return;
    const nodeAt = (id: string) => this.nodes.get(id);
    const successor = (old: NodeV8): string | undefined => {
      if (old.type !== 'symbolSet') {
        return nodeAt(old.parent)?.type === 'symbolSet' ? old.parent : undefined;
      }
      const first = old.children.find((child) => nodeAt(child)?.type === 'symbol');
      return first === undefined ? undefined : definitionHolder(nodeAt, first)!.id;
    };
    const written: NodeV8[] = [];
    for (const node of this.nodes.values()) {
      const next = withPreferred(node, (list) => {
        const out: string[] = [];
        for (const id of list) {
          const old = removed.get(id);
          if (old === undefined) {
            out.push(id);
            continue;
          }
          const instead = successor(old);
          if (instead !== undefined && !list.includes(instead) && !out.includes(instead)) {
            out.push(instead);
          }
        }
        return out;
      });
      if (next !== node) written.push(next);
    }
    for (const node of written) this.rewrite(node);
  }

  /** Replaces a node by one that differs in checked fields only, keeping what is left to check. */
  private rewrite(node: NodeV8): void {
    const unchecked = this.unchecked.has(node.id);
    this.setChecked(node, this.customChecked.has(node.id));
    if (unchecked) this.unchecked.add(node.id);
  }

  /**
   * The group refit (M1 contract, section 4.2) and the V-34 layout pass (section 4.3) over one
   * pending set, deepest node first. Groups refit only when `groups` holds (not on gesture
   * updates); auto-layout frames lay out either way, with section 4.1's drop order, or with its
   * float rule on gesture updates.
   */
  private refit(
    placementBase: DocumentV8,
    groups: boolean,
    measure: TextLayouter | undefined,
    origin: GestureOrigin | undefined,
    onUnmeasured?: () => void,
  ): void {
    // The nodes the command changed, in the state it left them, before the follow pass (V147-E2).
    const commanded = new Map([...this.touched].map((id) => [id, this.asCommanded(id)]));
    const before = (id: string) =>
      Object.hasOwn(placementBase.nodes, id) ? placementBase.nodes[id] : undefined;
    this.applySizingRules();
    const pending = new Set<string>();
    const done = new Set<string>();
    const consider = (owner: string | undefined) => {
      if (owner === undefined || done.has(owner)) return;
      const node = this.nodes.get(owner);
      if ((groups && isGroup(node)) || autoLayoutOf(node) !== null) pending.add(owner);
    };
    const seed = (owner: string | undefined) => {
      if (owner !== undefined && autoLayoutOf(this.nodes.get(owner)) !== null) pending.add(owner);
    };
    // Drop-order candidates per auto-layout frame (section 4.1), and the floating ones.
    const candidates = new Map<string, string[]>();
    // The candidates that are new to their frame (V127-E1).
    const fresh = new Set<string>();
    const floating = new Set<string>();
    for (const id of this.touched) {
      const old = before(id);
      const now = this.nodes.get(id);
      // V78-E1: an absolute child is no candidate, does not float and seeds nothing.
      const wasFree = old !== undefined && outOfFlow(old, before(old.parent));
      const isFree = now !== undefined && outOfFlow(now, this.nodes.get(now.parent));
      if (now !== undefined && autoLayoutOf(now) !== null) {
        if (
          old === undefined ||
          autoLayoutOf(old) === null ||
          !sameValue((old as LayoutFields).autoLayout, (now as LayoutFields).autoLayout) ||
          !sameValue(layoutSizingOf(old), layoutSizingOf(now)) ||
          !sameLimits(old, now) ||
          // V169-K3.
          !sameRoom(strokeRoom(old), strokeRoom(now)) ||
          old.frame.width !== now.frame.width ||
          old.frame.height !== now.frame.height ||
          !sameChildren(old, now)
        ) {
          seed(id);
        }
      }
      if (groups && (old === undefined || now === undefined || !samePlacement(old, now))) {
        if (!wasFree) consider(old?.parent);
        if (!isFree) consider(now?.parent);
      }
      if (
        now !== undefined &&
        !(isFree && (old === undefined || isAbsolute(old))) &&
        autoLayoutOf(this.nodes.get(now.parent)) !== null
      ) {
        const owner = now.parent;
        const entered = old === undefined || old.parent !== owner;
        const translated =
          !entered &&
          this.placed.has(id) &&
          old.rotation === now.rotation &&
          old.frame.width === now.frame.width &&
          old.frame.height === now.frame.height &&
          (old.frame.x !== now.frame.x || old.frame.y !== now.frame.y);
        if (translated && !groups) {
          floating.add(id);
        } else {
          // V48-E1: a node moved in with `order: 'index'` keeps its index.
          // V126-E1: a frame the edit created keeps the order the command gave it.
          const created = before(owner) === undefined;
          if (((entered && this.indexed.get(id) !== true) || translated) && !created && !isFree) {
            const list = candidates.get(owner) ?? [];
            list.push(id);
            candidates.set(owner, list);
            if (entered) fresh.add(id);
          }
          if (
            entered ||
            !samePlacement(old, now) ||
            old.visible !== now.visible ||
            isAbsolute(old) !== isAbsolute(now) ||
            !sameValue(layoutSizingOf(old), layoutSizingOf(now)) ||
            !sameLimits(old, now)
          ) {
            seed(owner);
          }
        }
      }
      if (old !== undefined && !wasFree && old.parent !== now?.parent) seed(old.parent);
    }
    this.seedBaselineRows(before, floating, seed);
    for (const [owner, ids] of candidates) this.dropOrder(owner, ids, fresh, before);
    // V169-B5, X4: the baseline rows reached from each node asked about, which no layout changes.
    const above = new Map<string, readonly string[]>();
    const rowsAbove = (id: string): readonly string[] => {
      let rows = above.get(id);
      if (rows === undefined) {
        const node = this.nodes.get(id);
        const parent = node && this.nodes.get(node.parent);
        rows = [];
        if (node && parent && autoLayoutOf(parent) !== null && this.stands(node, floating)) {
          rows = rowsAbove(parent.id);
          if (isBaselineRow(parent)) rows = [parent.id, ...rows];
        }
        above.set(id, rows);
      }
      return rows;
    };
    const laidOut = new Set<string>();
    const hugs = (node: InstanceNodeV8) => hugsInEffect(node, this.nodes.get(node.symbol));
    const { sizes } = this;
    const env = {
      tree: this,
      measure,
      floating,
      laidOut,
      valid: (node: TextNodeV8) => !this.unchecked.has(node.id) || validateNode(node).ok,
      hugs,
      onLayout: () => this.countLayout(),
      ...(onUnmeasured === undefined ? {} : { onUnmeasured }),
      ...(sizes === undefined
        ? {}
        : {
            hugSize: (node: InstanceNodeV8) => sizes.inline(node),
            shown: (node: InstanceNodeV8) => sizes.shown(node),
          }),
    };
    const pass = () => {
      while (pending.size > 0) {
        // Innermost first: the deepest pending node before any of its ancestors.
        let deepest = '';
        let depth = -1;
        for (const id of pending) {
          const d = treeDepth(this, id);
          if (d > depth) {
            deepest = id;
            depth = d;
          }
        }
        pending.delete(deepest);
        done.add(deepest);
        const node = this.nodes.get(deepest);
        const emptied = this.putBackEmptied(deepest, commanded, origin);
        const changed =
          autoLayoutOf(node) !== null
            ? layoutFrame(env, deepest) || emptied
            : groups && refitGroup(this, deepest);
        const parent = this.nodes.get(deepest)?.parent;
        if (changed && parent !== undefined) {
          if (!outOfFlow(this.nodes.get(deepest)!, this.nodes.get(parent))) consider(parent);
        }
        // V169-B5: its first line can have moved in a frame that did not change.
        if (autoLayoutOf(node) !== null) rowsAbove(deepest).forEach(consider);
      }
    };
    pass();
    if (sizes !== undefined) {
      const measureStep = (ids: readonly string[], round: 0 | 1) => {
        done.clear();
        for (const node of sizes.measure(ids, round)) {
          this.setChecked(node, true);
          if (!outOfFlow(node, this.nodes.get(node.parent))) consider(node.parent);
        }
        for (const id of ids) rowsAbove(id).forEach(consider);
        pass();
      };
      const marked = sizes.marked(before, groups, placementBase.variables);
      if (marked.size > 0) {
        for (const step of sizes.steps(marked)) measureStep(step, 0);
        // The instances of a component that the first round changed; a gesture leaves them, as
        // the others of that component, to its commit (V125-Q6).
        const again = groups ? sizes.secondSteps() : [];
        for (const step of again) measureStep(sizes.stale(step), 1);
      }
    }
    this.placeAbsolutes(env, commanded, origin);
  }

  /** Whether `node` stands in the flow of its parent, a frame with auto layout. */
  private stands(node: NodeV8, floating: ReadonlySet<string>): boolean {
    return node.visible && !isAbsolute(node) && !floating.has(node.id);
  }

  /**
   * V169-B5: seeds the baseline rows whose line can have moved: those of a touched node that has or
   * had a baseline of its own (a text, an auto-layout frame), and those with a touched node in an
   * auto-layout frame that is their participant. A floating layer is no participant, so neither
   * it nor what is inside it seeds a row that holds it.
   */
  private seedBaselineRows(
    before: (id: string) => NodeV8 | undefined,
    floating: ReadonlySet<string>,
    seed: (owner: string | undefined) => void,
  ): void {
    const lined = (node: NodeV8 | undefined) =>
      node?.type === 'text' || autoLayoutOf(node) !== null;
    const seen = new Set<string>();
    for (const id of this.touched) {
      for (let node = this.nodes.get(id); node !== undefined; node = this.nodes.get(node.parent)) {
        if (floating.has(node.id) || seen.has(node.id)) break;
        seen.add(node.id);
        const own = lined(node) || (this.touched.has(node.id) && lined(before(node.id)));
        if (own && this.stands(node, floating) && isBaselineRow(this.nodes.get(node.parent))) {
          seed(node.parent);
        }
      }
    }
  }

  /**
   * V147-E2: a hugging frame with nothing left to lay out keeps its size. In a gesture, where a
   * variable hid a layer of it, that is its size at the beginning, not the one an earlier update
   * gave it, so updates do not add up. Whether its size changed.
   */
  private putBackEmptied(
    id: string,
    commanded: ReadonlyMap<string, NodeV8 | undefined>,
    origin: GestureOrigin | undefined,
  ): boolean {
    if (origin === undefined || !Object.hasOwn(origin.document.nodes, id)) return false;
    const node = this.nodes.get(id)!;
    const first = origin.document.nodes[id]!;
    if (autoLayoutOf(node) === null || autoLayoutOf(first) === null) return false;
    // A command that sized the frame itself decides.
    if (commanded.has(id) && commanded.get(id)?.frame !== this.base.nodes[id]?.frame) return false;
    const [now, was] = [layoutSizingOf(node), layoutSizingOf(first)];
    const kept = (axis: 'horizontal' | 'vertical') => now[axis] === 'hug' && was[axis] === 'hug';
    const width = (kept('horizontal') ? first : node).frame.width;
    const height = (kept('vertical') ? first : node).frame.height;
    if (width === node.frame.width && height === node.frame.height) return false;
    if (participantsOf({ tree: this, measure: undefined }, node).length > 0) return false;
    const hidden = (child: NodeV8 | undefined) =>
      child?.visible === false && child.bindings?.visible !== undefined;
    if (!childrenOf(this, id).some((child) => hidden(this.nodes.get(child)))) return false;
    this.set({ ...node, frame: anchoredResize(node.frame, node.rotation, width, height) });
    return true;
  }

  /** Called at every frame layout of this edit: the counter of V147-A02 watches it. */
  countLayout(): void {}

  /** Node `id` as the command left it, before the follow pass gave it other values. */
  private asCommanded(id: string): NodeV8 | undefined {
    return this.unfollowed.get(id) ?? this.nodes.get(id);
  }

  /**
   * V78-P2: the absolute children of the frames laid out follow their constraints from their
   * start to the frame's final size, outer frames first, since placing a child can lay out the
   * frames inside it.
   */
  private placeAbsolutes(
    env: LayoutEnv & { readonly laidOut: Set<string> },
    commanded: ReadonlyMap<string, NodeV8 | undefined>,
    origin: GestureOrigin | undefined,
  ): void {
    const waiting = env.laidOut;
    if (origin !== undefined) {
      // A gesture update puts nodes back to the gesture's beginning first, so their frames count
      // as resized although they have the live size already.
      for (const id of commanded.keys()) {
        const node = this.nodes.get(id);
        if (node === undefined || this.painted.has(id)) continue;
        if (autoLayoutOf(node) !== null) waiting.add(id);
        if (outOfFlow(node, this.nodes.get(node.parent))) waiting.add(node.parent);
      }
    }
    while (waiting.size > 0) {
      let outer = '';
      let depth = Infinity;
      for (const id of waiting) {
        const d = treeDepth(this, id);
        if (d < depth) {
          outer = id;
          depth = d;
        }
      }
      for (const id of childrenOf(this, outer)) {
        if (!isAbsolute(this.nodes.get(id))) continue;
        const start = this.absoluteStart(outer, id, commanded, origin, env.measure);
        if (start === null) continue;
        const { width, height } = this.nodes.get(outer)!.frame;
        const { size, restored } = start;
        if (restored === null && size.width === width && size.height === height) continue;
        const nodes = restored?.nodes ?? this.startNodes(id, commanded);
        constrainAbsolute(env, id, size, { width, height }, restored?.marks);
        if (origin !== undefined) this.starts.set(id, { size, nodes });
      }
      waiting.delete(outer);
    }
  }

  /**
   * The subtree of the absolute child `id` for the next update to start from: as it was before this
   * edit, or as this edit put it back, where only a pass wrote in it, else as it is before its
   * mapping.
   */
  private startNodes(
    id: string,
    commanded: ReadonlyMap<string, NodeV8 | undefined>,
  ): readonly NodeV8[] {
    const now = this.members(id);
    const live = this.base.nodes;
    const before: NodeV8[] = [];
    for (const { id: member } of now) {
      const node = Object.hasOwn(live, member) ? live[member] : undefined;
      const left = commanded.has(member) ? commanded.get(member) : node;
      if (node === undefined || left !== node) return now;
      before.push(this.rewound.get(member) ?? node);
    }
    return before;
  }

  /**
   * The size of frame `owner` that its absolute child `id` starts from (V78-P2), the child put
   * into its start state; null when the edit put it there or made it absolute, so it stays. In a
   * gesture, a child not changed since an earlier update mapped it starts from where that one did,
   * so updates do not add up; layers in it that this update changed keep their change.
   */
  private absoluteStart(
    owner: string,
    id: string,
    commanded: ReadonlyMap<string, NodeV8 | undefined>,
    origin: GestureOrigin | undefined,
    measure: TextLayouter | undefined,
  ): Readonly<{ size: Size; restored: Restored | null }> | null {
    const scaled = this.scaledAbsolutes.get(id);
    if (scaled !== undefined) return { size: scaled, restored: null };
    const live = this.base.nodes;
    const own = (nodes: DocumentV8['nodes']) =>
      Object.hasOwn(nodes, owner) &&
      Object.hasOwn(nodes, id) &&
      nodes[id]!.parent === owner &&
      isAbsolute(nodes[id]);
    if (!own(live)) {
      // A copied frame starts from the copy, so its absolute children do too.
      const copied = !Object.hasOwn(live, owner) && !Object.hasOwn(live, id);
      const made = copied ? commanded.get(owner) : undefined;
      return made === undefined ? null : { size: made.frame, restored: null };
    }
    const size = live[owner]!.frame;
    if (origin === undefined) return { size, restored: null };
    const from = origin.document.nodes;
    // The subtree as the command left it, before the pass.
    const state = (member: string) =>
      commanded.has(member) ? commanded.get(member) : live[member];
    const stateTree = { node: state, page: () => undefined };
    const left = subtree(stateTree, id).map(state);
    // Placed by this update, or put back to the gesture's beginning by it.
    const direct = this.placed.has(id) || this.fromBase.has(id);
    const rebased = direct || left.every((node) => node === from[node!.id]);
    const first = rebased && own(from) ? from[owner]!.frame : undefined;
    // Unless the start of a frame around it, another state, took its place just now.
    const moved = this.returned.has(id) || this.rewound.has(id);
    if (first !== undefined && !moved) return { size: first, restored: null };
    const last =
      first === undefined
        ? origin.starts.get(id)
        : { size: first, nodes: left as readonly NodeV8[], result: left };
    if (last === undefined || last.result[0] !== state(id)) {
      // Put back with the frames around it, by the pass: its own frame went back to that size.
      const rewound = this.rewound.has(id) ? this.rewound.get(owner)?.frame : undefined;
      return { size: rewound ?? size, restored: null };
    }
    const now = this.nodes.get(owner)!.frame;
    const kept = now.width === size.width && now.height === size.height;
    if (kept && sameNodes(this.members(id), last.result)) return null;
    // Each node the updates since then left alone goes back; one they changed keeps its change.
    const back: string[] = [];
    const writes: LayoutWrites = new Map();
    for (const [index, node] of last.nodes.entries()) {
      const was = state(node.id);
      const same = was === last.result[index];
      // One that an earlier update changed and this one's pass moved goes back to before the pass.
      if (!same && (was === undefined || !this.unfollowed.has(node.id))) continue;
      this.restoreWithValues(same ? node : was!, writes);
      this.returned.add(node.id);
      this.rewound.delete(node.id);
      back.push(node.id);
    }
    const nodes = this.members(id);
    return {
      size: last.size,
      restored: { nodes, marks: this.followRestored(back, nodes, writes, measure) },
    };
  }

  /**
   * V147-E2: `ids`, layers that the layout step put back in the subtree `nodes`, take the values of
   * their modes, or keep those of `writes`. Returns the texts and instances to measure when the
   * subtree settles.
   */
  private followRestored(
    ids: readonly string[],
    nodes: readonly NodeV8[],
    writes: LayoutWrites,
    measure: TextLayouter | undefined,
  ): ReadonlySet<string> {
    this.followCopies(ids, this.modes(), writes);
    // What the follow pass resized in them is undone, so only the sizes given here count.
    for (const id of ids) this.resized.delete(id);
    const known = new Set(this.resized.keys());
    writeLayoutValues(this, writes);
    this.applySizingRules([...this.resized].filter(([id]) => !known.has(id)));
    const marks = new Set(this.textRefits);
    // As in `finish`, a text takes the size of its words before the frame around it stretches it;
    // a size it cannot have fails in `checkFields`.
    if (measure !== undefined) this.refitText(measure);
    this.textRefits.clear();
    for (const { id, type, frame } of nodes) {
      if (type !== 'instance') continue;
      const { width, height } = this.nodes.get(id)!.frame;
      if (width !== frame.width || height !== frame.height) marks.add(id);
    }
    return marks;
  }

  /** The nodes of the subtree of `id`. */
  private members(id: string): readonly NodeV8[] {
    return subtree(this, id).map((member) => this.nodes.get(member)!);
  }

  /**
   * This edit's mappings of absolute children, for the next update of its gesture (V78-P2). A
   * binding that the edit detached is left out of the nodes to put back, so it does not return.
   */
  absoluteStarts(): ReadonlyMap<string, AbsoluteStart> {
    const mapped = [...this.starts].filter(([id]) => this.nodes.has(id));
    return new Map(
      mapped.map(([id, { size, nodes }]) => [
        id,
        { size, nodes: nodes.map((node) => this.withoutDetached(node)), result: this.members(id) },
      ]),
    );
  }

  /** The sizes this edit gave plain frames from variables, for the gesture's next update. */
  sizeStarts(): ReadonlyMap<string, SizeStart> {
    const sized = [...this.sized].filter(([id]) => this.nodes.has(id));
    return new Map(
      sized.map(([id, nodes]) => [
        id,
        { nodes: nodes.map((node) => this.withoutDetached(node)), result: this.members(id) },
      ]),
    );
  }

  /** `node`, an earlier state, without the bindings that the finished node no longer has. */
  private withoutDetached(node: NodeV8): NodeV8 {
    const held = this.nodes.get(node.id)?.bindings;
    const all = Object.entries(node.bindings ?? {});
    const kept = all.filter(([key]) => held !== undefined && Object.hasOwn(held, key));
    if (kept.length === all.length) return node;
    const { bindings: _bindings, ...rest } = node;
    void _bindings;
    return kept.length === 0 ? rest : { ...rest, bindings: Object.fromEntries(kept) };
  }

  /**
   * V78-E4: a node that got another parent, and the root of a created subtree, loses its
   * `layoutPosition` unless the parent is an auto-layout frame. The copies a detach puts into
   * the instance's frame keep theirs.
   */
  private dropPositions(): void {
    for (const id of [...this.touched]) {
      const node = this.nodes.get(id);
      if (node === undefined || !isAbsolute(node)) continue;
      if (autoLayoutOf(this.nodes.get(node.parent)) !== null) continue;
      const has = (key: string) => Object.hasOwn(this.base.nodes, key);
      if (has(id)) {
        if (this.base.nodes[id]!.parent === node.parent) continue;
      } else if (
        this.nodes.has(node.parent) &&
        (!has(node.parent) || this.base.nodes[node.parent]!.type === 'instance')
      ) {
        continue;
      }
      this.set(withPosition(node, false));
    }
  }

  /**
   * Section 4.2: a hug axis of a resized auto-layout frame or instance (V125-H7), and a fill axis
   * of a resized child of such a frame, whose size changed become fixed.
   */
  private applySizingRules(resized: Iterable<readonly [string, Frame]> = this.resized): void {
    for (const [id, before] of resized) {
      const node = this.nodes.get(id);
      if (node === undefined) continue;
      const sizing = layoutSizingOf(node);
      const own = autoLayoutOf(node) !== null || node.type === 'instance';
      const inLayout = !isAbsolute(node) && autoLayoutOf(this.nodes.get(node.parent)) !== null;
      const next = { ...sizing };
      for (const axis of ['horizontal', 'vertical'] as const) {
        const size = axis === 'horizontal' ? node.frame.width : node.frame.height;
        const old = axis === 'horizontal' ? before.width : before.height;
        if (size === old) continue;
        if ((own && sizing[axis] === 'hug') || (inLayout && sizing[axis] === 'fill')) {
          next[axis] = 'fixed';
        }
      }
      if (next.horizontal === sizing.horizontal && next.vertical === sizing.vertical) continue;
      this.set(withSizing(node, next));
    }
  }

  /**
   * Section 4.1: each candidate moves before the first participant whose centre is past its own;
   * in a frame that wraps before and after the edit, within the line under it (V78-E2). When this
   * leaves the participants in their sequence, the other children stay too (V127-E1, E2).
   */
  private dropOrder(
    owner: string,
    ids: readonly string[],
    fresh: ReadonlySet<string>,
    before: (id: string) => NodeV8 | undefined,
  ): void {
    const old = before(owner);
    const frame = this.nodes.get(owner)!;
    const layout = autoLayoutOf(frame)!;
    // A moved child is under the pointer as the command left it (V147-E2).
    const centre = (id: string) => {
      const box = rotatedBounds((ids.includes(id) ? this.asCommanded(id) : this.nodes.get(id))!);
      return layout.direction === 'horizontal' ? box.x + box.width / 2 : box.y + box.height / 2;
    };
    // Nor does it lose its slot when a variable hides it there.
    const dropped = {
      node: (id: string) => {
        const node = this.nodes.get(id);
        return node !== undefined && ids.includes(id) && this.shownAsDropped(id, before)
          ? { ...node, visible: true }
          : node;
      },
      page: (id: string) => this.page(id),
      set: () => undefined,
    };
    const visible = new Set(
      participantsOf({ tree: dropped, measure: undefined }, frame).map((n) => n.id),
    );
    const children = [...childrenOf(this, owner)];
    const moving = children.filter((id) => ids.includes(id) && visible.has(id));
    if (moving.length === 0) return;
    const list = children.filter((id) => !moving.includes(id));
    const settle = (order: readonly string[]) =>
      this.setChildren(owner, this.keepOthers(children, order, moving, fresh, visible));
    const oldLayout = autoLayoutOf(old);
    if (old !== undefined && oldLayout !== null && wraps(oldLayout) && wraps(layout)) {
      const tree = { node: before, page: () => undefined, set: () => undefined };
      const parts = participantsOf({ tree, measure: undefined }, old);
      if (parts.length > 0) {
        settle(this.dropIntoLines(linesOf(old, parts), list, moving, visible));
        return;
      }
    }
    for (const id of moving) {
      const own = centre(id);
      const index = list.findIndex(
        (other) => visible.has(other) && !moving.includes(other) && centre(other) > own,
      );
      if (index < 0) this.insertLast(list, id, visible);
      else list.splice(index, 0, id);
    }
    settle(list);
  }

  /**
   * Whether a moved node was visible until a pass gave it the visibility of another mode: this
   * edit's, or that of an earlier update of the gesture, since only a pass changes a bound one.
   */
  private shownAsDropped(id: string, before: (id: string) => NodeV8 | undefined): boolean {
    const node = this.asCommanded(id)!;
    return node.visible || (node.bindings?.visible !== undefined && before(id)?.visible === true);
  }

  /**
   * V127-E1 to E3: the children of a frame after a drop, from `children`, the list the command
   * left, and `dropped`, the list the drop of the `moving` ones gives. `fresh` are the candidates
   * new to their frame.
   */
  private keepOthers(
    children: readonly string[],
    dropped: readonly string[],
    moving: readonly string[],
    fresh: ReadonlySet<string>,
    participants: ReadonlySet<string>,
  ): readonly string[] {
    const sequence = dropped.filter((id) => participants.has(id));
    const left = children.filter((id) => participants.has(id));
    if (!left.every((id, i) => id === sequence[i])) {
      if (moving.length < left.length) return dropped;
      let next = 0;
      return children.map((id) => (participants.has(id) ? sequence[next++]! : id));
    }
    // A new layer does not cover an absolute child that was above the others (V78-E2a).
    const last = lastIndex(children, (id) => participants.has(id) && !fresh.has(id));
    const badge = children.findIndex((id, i) => i > last && isAbsolute(this.nodes.get(id)));
    if (last < 0 || badge < 0) return children;
    const above = children.slice(badge);
    return [
      ...children.slice(0, badge),
      ...above.filter((id) => participants.has(id)),
      ...above.filter((id) => !participants.has(id)),
    ];
  }

  /**
   * Puts a candidate behind the others: at the end of `list`, or, among absolute children, after
   * the last participant, so that it does not cover them (V78-E2a).
   */
  private insertLast(list: string[], id: string, participants: ReadonlySet<string>): void {
    if (!list.some((other) => isAbsolute(this.nodes.get(other)))) {
      list.push(id);
      return;
    }
    // With no participant in it only their sequence counts (V127-E1, E2).
    list.splice(lastIndex(list, (other) => participants.has(other)) + 1, 0, id);
  }

  /**
   * V78-E2: `list` with each `moving` child put into the line under its centre, before the first
   * child of that line whose centre is right of its own. `lines` are the lines before the edit.
   */
  private dropIntoLines(
    lines: readonly (readonly NodeV8[])[],
    list: readonly string[],
    moving: readonly string[],
    participants: ReadonlySet<string>,
  ): string[] {
    const spans = lines.map((line) => {
      const boxes = line.map((node) => rotatedBounds(node));
      return {
        top: Math.min(...boxes.map((box) => box.y)),
        bottom: Math.max(...boxes.map((box) => box.y + box.height)),
      };
    });
    const lineOf = new Map(lines.flatMap((line, i) => line.map((node) => [node.id, i] as const)));
    const centre = (id: string) => {
      const box = rotatedBounds((moving.includes(id) ? this.asCommanded(id) : this.nodes.get(id))!);
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const out = [...list];
    for (const id of moving) {
      const own = centre(id);
      const found = spans.findIndex(
        ({ bottom }, i) => i < spans.length - 1 && own.y < (bottom + spans[i + 1]!.top) / 2,
      );
      const target = found < 0 ? spans.length - 1 : found;
      const inLine = (other: string) => lineOf.get(other) === target && participants.has(other);
      let index = out.findIndex((other) => inLine(other) && centre(other).x > own.x);
      if (index < 0) index = lastIndex(out, inLine) + 1;
      if (index === 0 && !inLine(out[0]!)) {
        index = out.findIndex((o) => (lineOf.get(o) ?? -1) > target && participants.has(o));
      }
      lineOf.set(id, target);
      if (index < 0) this.insertLast(out, id, participants);
      else out.splice(index, 0, id);
    }
    return out;
  }
}

/** What an absolute child put back to an earlier update's start needs (`absoluteStart`). */
type Restored = Readonly<{
  /** Its subtree as it was put back. */
  nodes: readonly NodeV8[];
  /** The texts and instances that took another value since. */
  marks: ReadonlySet<string>;
}>;

/** Whether `node` is an absolute child of the auto-layout frame `parent` (V78-P1). */
function outOfFlow(node: NodeV8, parent: NodeV8 | undefined): boolean {
  return isAbsolute(node) && autoLayoutOf(parent) !== null;
}

/** Whether two nodes have the same size limits (V78-E3). */
function sameLimits(a: LayoutFields, b: LayoutFields): boolean {
  return a.layoutLimits === b.layoutLimits || sameValue(a.layoutLimits, b.layoutLimits);
}

function sameNodes(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((node, i) => node === b[i]);
}

function lastIndex(list: readonly string[], test: (id: string) => boolean): number {
  return list.reduce((last, id, i) => (test(id) ? i : last), -1);
}

/** `node` in or out of the flow of an auto-layout parent (V78-S2). */
export function withPosition<T extends NodeV8>(node: T, absolute: boolean): T {
  const copy = { ...node } as T & { layoutPosition?: NodeSizing['layoutPosition'] };
  if (absolute) copy.layoutPosition = 'absolute';
  else delete copy.layoutPosition;
  return copy;
}

/** `node` with `sizing`, the field left out when fixed on both axes (V34-S2). */
export function withSizing(node: NodeV8, sizing: LayoutFields['layoutSizing']): NodeV8 {
  const copy = { ...node } as NodeV8 & LayoutFields & { layoutSizing?: unknown };
  if (sizing === undefined || (sizing.horizontal === 'fixed' && sizing.vertical === 'fixed')) {
    delete copy.layoutSizing;
  } else {
    copy.layoutSizing = sizing;
  }
  return copy;
}

const isSymbol = (node: NodeV8 | undefined): node is SymbolNodeV8 => node?.type === 'symbol';
