import { frameSceneCount, leafSceneCount } from './fills.js';
import { spreadSceneBound } from './shadow-spread.js';
import {
  paragraphCount,
  paragraphsField,
  sameTextStyle,
  validateNode,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeOverride,
  type NodeV8,
  type SymbolNodeV8,
  type TextOverride,
  type TextRun,
} from '@vector-studio/model';
import { fail, samePlacement, type CustomCheck, type Failure } from './draft.js';
import { deepFreeze } from './freeze.js';
import {
  mapNode,
  mirrorFills,
  mirrorRadii,
  mirrorStrokes,
  mirrorSymbolChild,
  refitGroup,
  scaleAbout,
  type WritableTree,
} from './resize.js';
import { nodeStrokes, overriddenStrokes, type RootAppearance } from './strokes.js';
import { isContainer, isGroup, nodePath, pageInstances } from './tree.js';

// Instance expansion (MVP M7 contract, section 3): the content of an instance is derived from
// its source, never stored. Under M7-Q4 (c) the copies of the source's descendants map by the
// instance's scale as a group resize does (`mapNode`, then groups refit innermost first); at equal
// size they are the source's own node objects. A text node maps as a group resize maps it (M6a
// contract, section 9, M7-T2: sizes times `s`, a non-uniform scale switching auto modes to
// `fixed`, never refit, since the local tree has no `markTextRefit`), and an instance's text
// override replaces the source node's runs before the map (M7-T3). The cache (M7-X4) keys every
// result by node identity, and the checks of M7-X3 and section 4.1 run over every instance of a
// document.

/** Scene nodes the instances of one page may add (section 4.1; provisional, M7-Q13). */
export const MAX_EXPANDED_NODES = 100_000;
/** Scene nodes the instances of one document may add (section 4.1; provisional, M7-Q13). */
export const MAX_EXPANDED_NODES_TOTAL = 1_000_000;

/** The content of one instance. */
export type Expansion = Readonly<{
  /** The source's children in paint order: the roots of the expanded tree. */
  children: readonly string[];
  /**
   * The expanded nodes keyed by their source node IDs, in the source's pre-order. The map is
   * shared by every caller of the cache and must not be changed (a `ReadonlyMap`; a `Map` cannot
   * be frozen, so consumers such as the M7-U3 projector rely on the type). Each keeps the
   * source node's `id` and `parent` (the source's direct children name the source), and frames
   * are in the space of the instance's content (`0, 0, width, height`).
   */
  nodes: ReadonlyMap<string, NodeV8>;
}>;

export type ExpansionResult =
  | Readonly<{ ok: true; expansion: Expansion }>
  | Readonly<{
      ok: false;
      code: 'editor.invalid-expansion';
      /** The instance's path, `/nodes/<instance>`. */
      path: string;
      /** The source node whose expanded copy failed. */
      node: string;
    }>;

/** One direct child of a source: the node objects of its subtree, in pre-order. */
type ChildState = Readonly<{ id: string; objects: readonly NodeV8[]; count: number }>;

/** A source as one document holds it; reused while every node object is the same. */
type SourceState = Readonly<{
  node: SymbolNodeV8;
  children: readonly ChildState[];
  /** The direct child whose subtree holds each node of the source (M7-T3, V37-S3). */
  nodeChild: ReadonlyMap<string, ChildState>;
  /** Scene nodes one instance of the source adds (section 4.1). */
  count: number;
}>;

/** What an instance overrides on one node: its runs (M7-T3) and its properties (V37-S3). */
type ChildOverride = Readonly<{ text?: TextOverride; props?: NodeOverride }>;

/** The overrides of an instance that apply inside one source child, in key order. */
type Overrides = readonly (readonly [string, ChildOverride])[];
const NO_OVERRIDES: Overrides = [];

/** A flipped instance's axes and the box its content turns over in (V67-E4). */
type Mirror = Readonly<{ x: boolean; y: boolean; width: number; height: number }>;

function mirrorOf({ flipX, flipY, frame }: InstanceNodeV8): Mirror | null {
  if (flipX !== true && flipY !== true) return null;
  return { x: flipX === true, y: flipY === true, width: frame.width, height: frame.height };
}

function sameMirror(a: Mirror | null, b: Mirror | null): boolean {
  if (a === null || b === null) return a === b;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** An expanded subtree, or the source node whose copy failed. */
type Subtree = Readonly<{
  child: ChildState;
  sx: number;
  sy: number;
  overrides: Overrides;
  mirror: Mirror | null;
  nodes: readonly NodeV8[] | Readonly<{ failed: string }>;
}>;

type Entry = Readonly<{
  instance: NodeV8;
  source: SourceState;
  subtrees: readonly Subtree[];
  result: ExpansionResult;
}>;

const PASS: CustomCheck = () => null;

/** The node objects of the subtree of `id` in `document`, in pre-order. */
function subtreeObjects(document: DocumentV8, id: string): NodeV8[] {
  const out: NodeV8[] = [];
  const stack = [id];
  while (stack.length > 0) {
    const next = stack.pop()!;
    const node = Object.hasOwn(document.nodes, next) ? document.nodes[next] : undefined;
    if (node === undefined) continue;
    out.push(node);
    if (isContainer(node)) {
      for (let i = node.children.length - 1; i >= 0; i -= 1) stack.push(node.children[i]!);
    }
  }
  return out;
}

function sameObjects(a: readonly NodeV8[], b: readonly NodeV8[]): boolean {
  return a.length === b.length && a.every((node, i) => node === b[i]);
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

/** Whether two overrides of one node are equal by value (V37-X2), as `sameOverrides` compares. */
function sameChildOverride(a: ChildOverride, b: ChildOverride): boolean {
  const text =
    a.text === b.text ||
    (a.text !== undefined && b.text !== undefined && sameRuns(a.text.runs, b.text.runs));
  return text && (a.props === b.props || JSON.stringify(a.props) === JSON.stringify(b.props));
}

/** What an instance draws of its source's own box (V87-S2: the radii are absent when square). */
export type SourceAppearance = RootAppearance & Readonly<Pick<SymbolNodeV8, 'cornerRadii'>>;

/**
 * The fills, strokes and corner radii an instance takes from its source: the source's own, unless
 * the instance overrides them under the source's key (V37-X1, M7 section 4.1); a flipped
 * instance's are mirrored (V67-E4), as they are drawn.
 */
export function sourceAppearance(instance: InstanceNodeV8, source: SymbolNodeV8): SourceAppearance {
  const overrides = instance.overrides;
  const own =
    overrides !== undefined && Object.hasOwn(overrides, source.id)
      ? overrides[source.id]
      : undefined;
  return mirroredAppearance(instance, {
    fills: own?.fills !== undefined ? own.fills : source.fills,
    ...overriddenStrokes(source, own),
    ...(source.cornerRadii === undefined ? {} : { cornerRadii: source.cornerRadii }),
  });
}

/**
 * `appearance` between the symbol's space and the drawn one: mirrored by the flips of `instance`
 * (V67-E4), which is its own inverse. An axis of size 0 keeps its paints (V53-E3).
 */
export function mirroredAppearance(
  instance: InstanceNodeV8,
  appearance: SourceAppearance,
): SourceAppearance {
  const mirror = mirrorOf(instance);
  if (mirror === null) return appearance;
  const mx = mirror.x && mirror.width !== 0;
  const my = mirror.y && mirror.height !== 0;
  return {
    fills: mirrorFills(appearance.fills, mx, my),
    ...mirrorStrokes(appearance, mx, my),
    ...(appearance.cornerRadii === undefined
      ? {}
      : { cornerRadii: mirrorRadii(appearance.cornerRadii, mirror.x, mirror.y) }),
  };
}

/** `node` with `override` applied: the runs of a text node, then each property that fits it. */
function applyOverride(node: NodeV8, override: ChildOverride): NodeV8 {
  const next: Record<string, unknown> = { ...node };
  if (override.text !== undefined && node.type === 'text') {
    next.runs = override.text.runs;
    // V70-S5: a paragraph of the override has the list of the source's at its index, or its last.
    const lists = node.paragraphs;
    if (lists !== undefined) {
      delete next.paragraphs;
      Object.assign(
        next,
        paragraphsField(
          Array.from(
            { length: paragraphCount(override.text.runs) },
            (_, index) => lists[Math.min(index, lists.length - 1)]!,
          ),
        ),
      );
    }
  }
  const props = override.props;
  if (props !== undefined) {
    if (props.fills !== undefined && 'fills' in node) next.fills = props.fills;
    if ((props.stroke !== undefined || props.moreStrokes !== undefined) && 'stroke' in node) {
      delete next.moreStrokes;
      Object.assign(next, overriddenStrokes(node, props));
    }
    if (props.opacity !== undefined) next.opacity = props.opacity;
    if (props.visible !== undefined) next.visible = props.visible;
    if (props.effects !== undefined) next.effects = props.effects;
  }
  return next as NodeV8;
}

/**
 * Whether two override lists of one source child are the same keys with equal runs. By value, not
 * object identity: every edit of the instance reads its overrides into new objects.
 */
function sameOverrides(a: Overrides, b: Overrides): boolean {
  return (
    a.length === b.length &&
    a.every(
      ([key, value], i) =>
        key === b[i]![0] && (value === b[i]![1] || sameChildOverride(value, b[i]![1])),
    )
  );
}

/**
 * Scene nodes an expanded subtree adds: one per node, and a frame's content, background and
 * border nodes (M1 contract, section 5) when present.
 */
/** Scene nodes the descendants `objects` of a source add to one instance (section 4.1). */
export function sceneCount(objects: readonly NodeV8[]): number {
  let count = 0;
  for (const node of objects) {
    count +=
      node.type === 'frame'
        ? frameSceneCount(node.fills, nodeStrokes(node), node.effects)
        : leafSceneCount(node);
  }
  return count;
}

/**
 * The scene nodes an instance's overrides add to the count of its source (V37-X1): the nodes a
 * node projects as, with its overridden fills and strokes applied, beyond those it projects as
 * without (V35-P2, P3, V86-R4: a background per drawing fill, a border per stroke). An override that hides or
 * clears is not subtracted (conservative). `nodeAt` finds a node of the source subtree by ID.
 */
export function overrideExtra(
  instance: InstanceNodeV8,
  nodeAt: (id: string) => NodeV8 | undefined,
): number {
  const overrides = instance.overrides;
  // V109-R5: the instance's own effects can add shadow nodes to its frame unit.
  const own = spreadSceneBound('frame', instance.effects);
  if (overrides === undefined) return own;
  const count = (node: NodeV8) =>
    node.type === 'frame' || node.type === 'symbol'
      ? frameSceneCount(node.fills, nodeStrokes(node), node.effects)
      : leafSceneCount(node);
  let extra = own;
  for (const key of Object.keys(overrides)) {
    const node = nodeAt(key);
    if (node === undefined) continue;
    const { fills, stroke, moreStrokes, effects } = overrides[key]!;
    if (
      fills === undefined &&
      stroke === undefined &&
      moreStrokes === undefined &&
      effects === undefined
    ) {
      continue;
    }
    // V109-R5: overridden effects can add shadow nodes.
    const props = { fills, stroke, moreStrokes, effects } as NodeOverride;
    const applied = applyOverride(node, { props });
    extra += Math.max(0, count(applied) - count(node));
  }
  return extra;
}

/** The instance's scale per axis: an axis whose source size is 0 is not scaled (M7-X1). */
function scaleOf(instance: NodeV8, source: SymbolNodeV8): { sx: number; sy: number } {
  const { width, height } = source.frame;
  return {
    sx: width === 0 ? 1 : instance.frame.width / width,
    sy: height === 0 ? 1 : instance.frame.height / height,
  };
}

/**
 * Refits the groups of the subtree of `id` whose children changed placement, innermost first,
 * as the edit draft does after a group resize (M1 contract, section 4.2). Returns whether `id`
 * itself changed placement.
 */
function refitChanged(
  tree: WritableTree,
  id: string,
  original: ReadonlyMap<string, NodeV8>,
): boolean {
  const node = tree.node(id)!;
  if (isContainer(node)) {
    let moved = false;
    for (const child of node.children) {
      if (refitChanged(tree, child, original)) moved = true;
    }
    if (moved && isGroup(node)) refitGroup(tree, id);
  }
  return !samePlacement(original.get(id)!, tree.node(id)!);
}

/**
 * The expanded copies of one source child's subtree at scale `(sx, sy)` (M7-X1), each checked
 * with the model's field rules and, for a custom node, `check` (M7-X3). An overridden node takes
 * the override's fields, in the source's space, before the map (M7-T3, V37-X1). A flipped
 * instance mirrors the mapped copies last (V67-E4). At `(1, 1)` without a mirror the source's own
 * objects are the copies, an overridden node excepted.
 */
function expandSubtree(
  child: ChildState,
  sx: number,
  sy: number,
  overrides: Overrides,
  mirror: Mirror | null,
  check: CustomCheck,
): Subtree['nodes'] {
  let objects = child.objects;
  if (overrides.length > 0) {
    // V37-X1: the override step, before the scale map; each overridden node is checked as a
    // mapped one is (V37-X3).
    const byId = new Map(overrides);
    const applied: NodeV8[] = [];
    for (const node of child.objects) {
      const override = byId.get(node.id);
      if (override === undefined) {
        applied.push(node);
        continue;
      }
      const result = validateNode(applyOverride(node, override));
      if (!result.ok) return { failed: node.id };
      const copy = deepFreeze(result.node);
      if (check(copy) !== null) return { failed: node.id };
      applied.push(copy);
    }
    objects = applied;
  }
  if (sx === 1 && sy === 1 && mirror === null) return objects;
  const original = new Map(objects.map((node) => [node.id, node]));
  const local = new Map(original);
  const tree: WritableTree = {
    node: (id) => local.get(id),
    page: () => undefined,
    set: (node) => {
      local.set(node.id, node);
    },
  };
  // About the source's local origin, as a group resize maps its children (M7-X1).
  if (sx !== 1 || sy !== 1) {
    mapNode(tree, child.id, scaleAbout(sx, sy));
    refitChanged(tree, child.id, original);
  }
  if (mirror !== null) {
    mirrorSymbolChild(tree, child.id, mirror.width, mirror.height, mirror.x, mirror.y);
  }
  const out: NodeV8[] = [];
  for (const source of objects) {
    const node = local.get(source.id)!;
    if (node === source) {
      out.push(source);
      continue;
    }
    const result = validateNode(node);
    if (!result.ok) return { failed: source.id };
    const copy = deepFreeze(result.node);
    if (check(copy) !== null) return { failed: source.id };
    out.push(copy);
  }
  return out;
}

/**
 * One expansion cache per editor (M7-X4), shared by the checks, the projector and hit testing:
 * a source is compared with its last state once per symbol per document, an instance's expansion
 * is recomputed only when the instance node or a node object of its source changed, and within a
 * recomputed expansion each subtree under a direct child of the source is reused while its node
 * objects and the scale are unchanged.
 */
export class ExpansionCache {
  private readonly check: CustomCheck;
  private document: DocumentV8 | null = null;
  /** Source states compared against `document`. */
  private checked = new Map<string, SourceState>();
  private readonly sources = new Map<string, SourceState>();
  private readonly entries = new Map<string, Entry>();
  /** Subtrees expanded rather than reused so far; for tests of the reuse rule. */
  computed = 0;

  /** `check` is the extension check of a custom node (M7-X3); by default every node passes. */
  constructor(check: CustomCheck = PASS) {
    this.check = check;
  }

  /** The expansion of instance `id` in `document`, or null when `id` is not an instance. */
  expand(document: DocumentV8, id: string): ExpansionResult | null {
    this.use(document);
    const instance = Object.hasOwn(document.nodes, id) ? document.nodes[id]! : undefined;
    if (instance?.type !== 'instance') return null;
    const source = this.source(document, instance.symbol);
    if (source === null) return null;
    const entry = this.entries.get(id);
    if (entry !== undefined && entry.instance === instance && entry.source === source) {
      return entry.result;
    }
    const { sx, sy } = scaleOf(instance, source.node);
    const overrides = overridesByChild(instance, source);
    const mirror = mirrorOf(instance);
    // The reuse key is the scale and the mirror: under M7-Q4 (c) a subtree's copies are a pure
    // function of its nodes and those. If M7-Q4 ever switches to (a) (constraints), the key must
    // become the source and instance sizes, since `startEnd` and `end` margins depend on absolute
    // sizes.
    const reusable = new Map<ChildState, Subtree>();
    for (const subtree of entry?.subtrees ?? []) {
      if (
        subtree.sx === sx &&
        subtree.sy === sy &&
        sameMirror(subtree.mirror, mirror) &&
        sameOverrides(subtree.overrides, overrides.get(subtree.child) ?? NO_OVERRIDES)
      ) {
        reusable.set(subtree.child, subtree);
      }
    }
    const subtrees: Subtree[] = [];
    const nodes = new Map<string, NodeV8>();
    let failed: string | null = null;
    for (const child of source.children) {
      let subtree = reusable.get(child);
      if (subtree === undefined) {
        this.computed += 1;
        const applied = overrides.get(child) ?? NO_OVERRIDES;
        subtree = {
          child,
          sx,
          sy,
          overrides: applied,
          mirror,
          nodes: expandSubtree(child, sx, sy, applied, mirror, this.check),
        };
      }
      subtrees.push(subtree);
      if ('failed' in subtree.nodes) {
        failed = subtree.nodes.failed;
        break;
      }
      for (const node of subtree.nodes) nodes.set(node.id, node);
    }
    const result: ExpansionResult = deepFreeze(
      failed === null
        ? { ok: true, expansion: { children: source.node.children, nodes } }
        : { ok: false, code: 'editor.invalid-expansion', path: nodePath(id), node: failed },
    );
    this.entries.set(id, { instance, source, subtrees, result });
    return result;
  }

  /** Scene nodes one instance of `symbol` adds in `document` (section 4.1), or 0. */
  count(document: DocumentV8, symbol: string, instance?: InstanceNodeV8): number {
    this.use(document);
    const base = this.source(document, symbol)?.count ?? 0;
    if (instance === undefined) return base;
    return (
      base +
      overrideExtra(instance, (id) =>
        Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined,
      )
    );
  }

  /** Starts a new document: drops the entries of nodes it no longer holds. */
  private use(document: DocumentV8): void {
    if (document === this.document) return;
    this.document = document;
    this.checked = new Map();
    const holds = (id: string, type: NodeV8['type']) =>
      Object.hasOwn(document.nodes, id) && document.nodes[id]!.type === type;
    for (const id of this.entries.keys()) if (!holds(id, 'instance')) this.entries.delete(id);
    for (const id of this.sources.keys()) if (!holds(id, 'symbol')) this.sources.delete(id);
  }

  private source(document: DocumentV8, id: string): SourceState | null {
    const known = this.checked.get(id);
    if (known !== undefined) return known;
    const node = Object.hasOwn(document.nodes, id) ? document.nodes[id]! : undefined;
    if (node?.type !== 'symbol') return null;
    const previous = this.sources.get(id);
    const before = new Map(previous?.children.map((child) => [child.id, child]));
    const children = node.children.map((child): ChildState => {
      const objects = subtreeObjects(document, child);
      const old = before.get(child);
      return old !== undefined && sameObjects(old.objects, objects)
        ? old
        : { id: child, objects, count: sceneCount(objects) };
    });
    const unchanged =
      previous !== undefined &&
      previous.node === node &&
      children.every((child, i) => child === previous.children[i]);
    const nodeChild = new Map<string, ChildState>();
    if (!unchanged) {
      for (const child of children) {
        for (const object of child.objects) nodeChild.set(object.id, child);
      }
    }
    const state: SourceState = unchanged
      ? previous
      : {
          node,
          children,
          nodeChild,
          // The instance's outer and content nodes, and its background and border when present.
          count:
            frameSceneCount(node.fills, nodeStrokes(node), node.effects) +
            children.reduce((sum, child) => sum + child.count, 0),
        };
    this.sources.set(id, state);
    this.checked.set(id, state);
    return state;
  }
}

/** The overrides of `instance` grouped by the source child that holds each overridden node. */
function overridesByChild(
  instance: InstanceNodeV8,
  source: SourceState,
): Map<ChildState, [string, ChildOverride][]> {
  const merged = new Map<string, { text?: TextOverride; props?: NodeOverride }>();
  const entry = (key: string) => {
    let value = merged.get(key);
    if (value === undefined) merged.set(key, (value = {}));
    return value;
  };
  for (const key of Object.keys(instance.textOverrides)) {
    entry(key).text = instance.textOverrides[key]!;
  }
  const props = instance.overrides ?? {};
  for (const key of Object.keys(props)) entry(key).props = props[key]!;
  const out = new Map<ChildState, [string, ChildOverride][]>();
  for (const key of [...merged.keys()].sort()) {
    // A valid document has no key outside its source (M7-T3); any other key is ignored, and the
    // source's own key is read by `sourceAppearance`.
    const child = source.nodeChild.get(key);
    if (child === undefined) continue;
    let list = out.get(child);
    if (list === undefined) out.set(child, (list = []));
    list.push([key, merged.get(key)!]);
  }
  return out;
}

/** Documents found to hold no instance (V-116), so a document made from one needs no scan. */
const WITHOUT_INSTANCES = new WeakSet<DocumentV8>();

/**
 * Whether `document` holds an instance. With `change`, the document it was made from and every
 * node that differs between the two, a base known to hold none answers from those nodes alone.
 */
function hasInstance(document: DocumentV8, change?: DocumentChange): boolean {
  if (WITHOUT_INSTANCES.has(document)) return false;
  let found = false;
  if (change !== undefined && WITHOUT_INSTANCES.has(change.base)) {
    for (const id of change.touched) {
      if (Object.hasOwn(document.nodes, id) && document.nodes[id]!.type === 'instance') {
        found = true;
        break;
      }
    }
  } else {
    for (const id in document.nodes) {
      if (Object.hasOwn(document.nodes, id) && document.nodes[id]!.type === 'instance') {
        found = true;
        break;
      }
    }
  }
  if (!found) WITHOUT_INSTANCES.add(document);
  return found;
}

/** A document's origin: the document an edit started from and every node the edit wrote. */
export type DocumentChange = Readonly<{ base: DocumentV8; touched: Iterable<string> }>;

/**
 * The expansion of instance `id` (M7-X1, M7-X2): a pure function of the document, null when `id`
 * is not an instance of a source in it. `check` is the extension check of custom nodes (M7-X3).
 */
export function expandInstance(
  document: DocumentV8,
  id: string,
  check: CustomCheck = PASS,
): ExpansionResult | null {
  return new ExpansionCache(check).expand(document, id);
}

/**
 * The expansion rules of a finished document, in the section 5.5 order: every expansion's
 * validity (`editor.invalid-expansion`, M7-X3), then the caps (`editor.expansion-limit`, section
 * 4.1), each naming the first failing instance in `pages` order, then page-tree pre-order.
 * Validity is checked up to the instance that crosses a cap, so the work stays bounded by the
 * caps; the cache makes an unchanged instance's check one lookup. The clip and tree depth through
 * an expansion are checked before this: per command for the instances a change can deepen
 * (section 5.3, `success` in `edit-support.ts`), and on load for the whole document. Null when
 * the document passes. `change` is optional and never changes the answer.
 */
export function expansionFailure(
  document: DocumentV8,
  cache: ExpansionCache,
  change?: DocumentChange,
): Failure | null {
  // A document without instances pays one scan of its node map, not the page walks, and none
  // when `change` names a base already known to hold no instance (V-116).
  if (!hasInstance(document, change)) return null;
  const pages = pageInstances(document);
  const instances = pages.flat();
  if (instances.length === 0) return null;
  let crossing: string | null = null;
  let total = 0;
  let last = instances.length - 1;
  let index = 0;
  for (const page of pages) {
    let onPage = 0;
    for (const id of page) {
      const node = document.nodes[id]!;
      const count = node.type === 'instance' ? cache.count(document, node.symbol, node) : 0;
      onPage += count;
      total += count;
      if (onPage > MAX_EXPANDED_NODES || total > MAX_EXPANDED_NODES_TOTAL) {
        crossing = id;
        last = index;
        break;
      }
      index += 1;
    }
    if (crossing !== null) break;
  }
  for (let i = 0; i <= last; i += 1) {
    const result = cache.expand(document, instances[i]!);
    if (result !== null && !result.ok) return fail(result.code, result.path);
  }
  return crossing === null ? null : fail('editor.expansion-limit', nodePath(crossing));
}
