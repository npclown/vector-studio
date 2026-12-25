import { frameSceneCount, leafSceneCount } from './fills.js';
import { spreadSceneBound } from './shadow-spread.js';
import {
  MAX_TREE_DEPTH,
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
import {
  clipDepth,
  documentTree,
  instanceClipBreaks,
  isContainer,
  isGroup,
  isolationBreaks,
  isolationCount,
  nodePath,
  pageInstances,
  sourceClipLevels,
  sourceHeight,
  sourceIsolationLevels,
  treeDepth,
  type SourceClipLevels,
  type SourceIsolationLevels,
} from './tree.js';

// Instance expansion (MVP M7 contract, section 3): the content of an instance is derived from
// its source, never stored. Under M7-Q4 (c) the copies of the source's descendants map by the
// instance's scale as a group resize does (`mapNode`, then groups refit innermost first); at equal
// size they are the source's own node objects. A text node maps as a group resize maps it (M6a
// contract, section 9, M7-T2: sizes times `s`, a non-uniform scale switching auto modes to
// `fixed`, never refit, since the local tree has no `markTextRefit`), and an instance's text
// override replaces the source node's runs before the map (M7-T3). The cache (M7-X4) keys every
// result by node identity, and the checks of M7-X3 and section 4.1 run over every instance of a
// document.
//
// An instance inside a source (V-122 contract, section 3) is a leaf of that source's expansion,
// overridden, mapped and mirrored as any other; its content is the expansion of that mapped node
// against its own source, one level down, and so on (V122-X1).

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
  /**
   * The content of each instance in `nodes`, keyed by its ID in the order of `nodes` (V122-X1).
   * `nodes` holds the source's own subtree only.
   */
  nested: ReadonlyMap<string, Expansion>;
}>;

/** What an instance's content adds below it, for the limits of V122-X3. */
export type ContentLevels = Readonly<{
  /** Tree levels of the deepest node. */
  height: number;
  clip: SourceClipLevels;
  isolation: SourceIsolationLevels;
}>;

export type ExpansionResult =
  | Readonly<{ ok: true; expansion: Expansion }>
  | Readonly<{
      ok: false;
      code: 'editor.invalid-expansion';
      /** The instance's path, `/nodes/<instance>`. */
      path: string;
      /**
       * The source node whose expanded copy failed; one in a nested instance by its path, the IDs
       * from the outermost nested instance to the node joined by U+0000 (V122-X3).
       */
      node: string;
    }>;

/** One direct child of a source: the node objects of its subtree, in pre-order. */
type ChildState = Readonly<{
  id: string;
  objects: readonly NodeV8[];
  /** The instances among `objects`. */
  instances: readonly InstanceNodeV8[];
  /** The scene nodes of `objects`, those of `instances` left out. */
  count: number;
}>;

/**
 * A source as one document holds it; reused while every node object of its subtree and every
 * source its instances reach are the same (V122-X4).
 */
type SourceState = Readonly<{
  node: SymbolNodeV8;
  children: readonly ChildState[];
  /** The direct child whose subtree holds each node of the source (M7-T3, V37-S3). */
  nodeChild: ReadonlyMap<string, ChildState>;
  /** The states of the sources its instances name (V122-S4, X4). */
  nested: ReadonlyMap<string, SourceState>;
  /** Scene nodes one instance of the source adds (section 4.1), nested ones included (V122-S4). */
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

/** The expansion of one instance, on a page or nested in another's content. */
type Level = Readonly<{
  instance: InstanceNodeV8;
  source: SourceState;
  subtrees: readonly Subtree[];
  /** The levels of the instances in its content, by ID. */
  nested: ReadonlyMap<string, Level>;
  expansion: Expansion | Readonly<{ failed: string }>;
}>;

type Entry = Readonly<{ level: Level; result: ExpansionResult }>;

const NO_NESTED: ReadonlyMap<string, never> = new Map<string, never>();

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
/**
 * Scene nodes the descendants `objects` of a source add to one instance (section 4.1). Instances
 * among them are left out: `ExpansionCache.count` adds what each of them adds (V122-S4).
 */
export function sceneCount(objects: readonly NodeV8[]): number {
  let count = 0;
  for (const node of objects) {
    if (node.type === 'instance') continue;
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
      : node.type === 'instance'
        ? spreadSceneBound('frame', node.effects)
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
 * objects and the scale are unchanged. The same holds at every level of nested instances: a change
 * inside one source recomputes the levels of that source and renews those above (V122-X4).
 */
export class ExpansionCache {
  private readonly check: CustomCheck;
  private document: DocumentV8 | null = null;
  /** Source states compared against `document`. */
  private checked = new Map<string, SourceState>();
  private readonly sources = new Map<string, SourceState>();
  private readonly entries = new Map<string, Entry>();
  private readonly contentLevels = new WeakMap<SourceState, ContentLevels>();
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
    const level = this.level(entry?.level, instance, source);
    if (entry?.level === level) return entry.result;
    const { expansion } = level;
    const result: ExpansionResult = deepFreeze(
      'failed' in expansion
        ? {
            ok: false,
            code: 'editor.invalid-expansion',
            path: nodePath(id),
            node: expansion.failed,
          }
        : { ok: true, expansion },
    );
    this.entries.set(id, { level, result });
    return result;
  }

  /**
   * The expansion of `instance`, a document node or a mapped copy inside another expansion,
   * against `source` (V122-X1); `previous` is its last one, reused where it still holds.
   */
  private level(previous: Level | undefined, instance: InstanceNodeV8, source: SourceState): Level {
    if (previous?.instance === instance && previous.source === source) return previous;
    const { sx, sy } = scaleOf(instance, source.node);
    const overrides = overridesByChild(instance, source);
    const mirror = mirrorOf(instance);
    // The reuse key is the scale and the mirror: under M7-Q4 (c) a subtree's copies are a pure
    // function of its nodes and those. If M7-Q4 ever switches to (a) (constraints), the key must
    // become the source and instance sizes, since `startEnd` and `end` margins depend on absolute
    // sizes.
    const reusable = new Map<ChildState, Subtree>();
    for (const subtree of previous?.subtrees ?? []) {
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
    const levels = new Map<string, Level>();
    const nested = new Map<string, Expansion>();
    if (failed === null && source.nested.size > 0) {
      for (const node of nodes.values()) {
        if (node.type !== 'instance') continue;
        // Absent only for a source in a reference cycle or missing, which no valid document has.
        const inner = source.nested.get(node.symbol);
        if (inner === undefined) continue;
        const level = this.level(previous?.nested.get(node.id), node, inner);
        levels.set(node.id, level);
        if ('failed' in level.expansion) {
          failed = `${node.id}\u0000${level.expansion.failed}`;
          break;
        }
        nested.set(node.id, level.expansion);
      }
    }
    return {
      instance,
      source,
      subtrees,
      nested: levels.size === 0 ? NO_NESTED : levels,
      expansion: deepFreeze(
        failed === null
          ? {
              children: source.node.children,
              nodes,
              nested: nested.size === 0 ? NO_NESTED : nested,
            }
          : { failed },
      ),
    };
  }

  /**
   * What the content of instance `id` adds below it (V122-X3), or null when `id` is not an
   * instance of a source. It does not depend on where the instance sits, and is kept while no
   * source it reaches changes.
   */
  levels(document: DocumentV8, id: string): ContentLevels | null {
    this.use(document);
    const instance = Object.hasOwn(document.nodes, id) ? document.nodes[id]! : undefined;
    if (instance?.type !== 'instance') return null;
    const source = this.source(document, instance.symbol);
    if (source === null) return null;
    let levels = this.contentLevels.get(source);
    if (levels === undefined) {
      const tree = documentTree(document);
      levels = {
        height: sourceHeight(tree, instance.symbol),
        clip: sourceClipLevels(tree, instance.symbol),
        isolation: sourceIsolationLevels(tree, instance.symbol),
      };
      this.contentLevels.set(source, levels);
    }
    return levels;
  }

  /**
   * Scene nodes one instance of `symbol` adds in `document` (section 4.1), or 0: its content
   * through nested instances, read without expanding any (V122-S4), and with `instance` what that
   * instance's own overrides and effects add. The content's count stops just above the caps.
   */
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

  /**
   * The state of source `id` in `document`, or null when it is none. The sources its instances
   * reach come first, without recursion; a source in a reference cycle, which V122-S2 refuses, is
   * left out of the state that closes it, so every state is finite.
   */
  private source(document: DocumentV8, id: string): SourceState | null {
    const known = this.checked.get(id);
    if (known !== undefined) return known;
    const symbolAt = (key: string) => {
      const node = Object.hasOwn(document.nodes, key) ? document.nodes[key]! : undefined;
      return node?.type === 'symbol' ? node : null;
    };
    if (symbolAt(id) === null) return null;
    const open = new Map<string, readonly ChildState[]>();
    const stack = [id];
    while (stack.length > 0) {
      const next = stack[stack.length - 1]!;
      if (this.checked.has(next)) {
        stack.pop();
        continue;
      }
      const node = symbolAt(next)!;
      let children = open.get(next);
      if (children === undefined) {
        children = this.childStates(document, node);
        open.set(next, children);
        const before = stack.length;
        for (const { instances } of children) {
          for (const { symbol } of instances) {
            if (this.checked.has(symbol) || open.has(symbol) || symbolAt(symbol) === null) continue;
            stack.push(symbol);
          }
        }
        if (stack.length > before) continue;
      }
      this.checked.set(next, this.sourceState(document, node, children));
      stack.pop();
    }
    return this.checked.get(id)!;
  }

  /** The subtrees of the direct children of source `node`, each reused while it is unchanged. */
  private childStates(document: DocumentV8, node: SymbolNodeV8): readonly ChildState[] {
    const previous = this.sources.get(node.id);
    const before = new Map(previous?.children.map((child) => [child.id, child]));
    return node.children.map((child): ChildState => {
      const objects = subtreeObjects(document, child);
      const old = before.get(child);
      return old !== undefined && sameObjects(old.objects, objects)
        ? old
        : {
            id: child,
            objects,
            instances: objects.filter((object) => object.type === 'instance'),
            count: sceneCount(objects),
          };
    });
  }

  /** The state of source `node`, the previous one while nothing it reaches changed. */
  private sourceState(
    document: DocumentV8,
    node: SymbolNodeV8,
    children: readonly ChildState[],
  ): SourceState {
    const nested = new Map<string, SourceState>();
    for (const { instances } of children) {
      for (const { symbol } of instances) {
        const inner = this.checked.get(symbol);
        if (inner !== undefined) nested.set(symbol, inner);
      }
    }
    const previous = this.sources.get(node.id);
    if (
      previous !== undefined &&
      previous.node === node &&
      children.every((child, i) => child === previous.children[i]) &&
      nested.size === previous.nested.size &&
      [...nested].every(([symbol, inner]) => previous.nested.get(symbol) === inner)
    ) {
      return previous;
    }
    const nodeChild = new Map<string, ChildState>();
    // The instance's outer and content nodes, and its background and border when present.
    let count = frameSceneCount(node.fills, nodeStrokes(node), node.effects);
    for (const child of children) {
      for (const object of child.objects) nodeChild.set(object.id, child);
      count += child.count;
      for (const instance of child.instances) {
        count +=
          (nested.get(instance.symbol)?.count ?? 0) +
          overrideExtra(instance, (id) =>
            Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined,
          );
      }
    }
    const state: SourceState = {
      node,
      children,
      nodeChild,
      nested: nested.size === 0 ? NO_NESTED : nested,
      count: Math.min(count, MAX_EXPANDED_NODES_TOTAL + 1),
    };
    this.sources.set(node.id, state);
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
 * Validity is checked for the instances before the one that crosses a cap, which is not expanded
 * (V122-S4), so the work stays bounded by the caps; the cache makes an unchanged instance's check
 * one lookup. The clip and tree depth through an expansion are checked before this: per command
 * for the instances a change can deepen (section 5.3, `success` in `edit-support.ts`), and on load for the whole document. Null when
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
  let end = instances.length;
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
        end = index;
        break;
      }
      index += 1;
    }
    if (crossing !== null) break;
  }
  for (let i = 0; i < end; i += 1) {
    const result = cache.expand(document, instances[i]!);
    if (result !== null && !result.ok) return fail(result.code, result.path);
  }
  return crossing === null ? null : fail('editor.expansion-limit', nodePath(crossing));
}

/**
 * The first of `instances` whose content passes the tree depth, the clip depth or the isolation
 * limit where the instance sits (V122-X3), as an invalid expansion, or null. The levels come from
 * the cache and the comparison is made here, since an instance can move without its content
 * changing. For stored `symbol` fields V122-S3 answers the same limits first with its own codes,
 * so nothing calls this until an override can swap a nested instance's component (unit U4).
 */
export function expansionDepthFailure(
  document: DocumentV8,
  cache: ExpansionCache,
  instances: Iterable<string>,
): Failure | null {
  const tree = documentTree(document);
  for (const id of instances) {
    const levels = cache.levels(document, id);
    if (levels === null) continue;
    if (
      treeDepth(tree, id) + levels.height > MAX_TREE_DEPTH ||
      instanceClipBreaks(clipDepth(tree, id), levels.clip) ||
      isolationBreaks(tree, tree.node(id)!, isolationCount(tree, id), () => levels.isolation)
    ) {
      return fail('editor.invalid-expansion', nodePath(id));
    }
  }
  return null;
}
