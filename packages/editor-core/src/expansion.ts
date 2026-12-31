import type { TextLayoutResult } from '@vector-studio/contracts';
import { frameSceneCount, leafSceneCount } from './fills.js';
import { spreadSceneBound } from './shadow-spread.js';
import {
  MAX_TREE_DEPTH,
  storedReferences,
  validateNode,
  type ComponentProperty,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeOverride,
  type NodeV8,
  type SymbolNodeV8,
  type TextNodeV8,
  type TextOverride,
  type VariableSet,
  withRuns,
} from '@vector-studio/model';
import { Draft, fail, samePlacement, withSizing, type CustomCheck, type Failure } from './draft.js';
import { boundFields, definitionsOf } from './component-properties.js';
import { deepFreeze } from './freeze.js';
import {
  anchoredResize,
  autoLayoutOf,
  hugsInEffect,
  layoutSizingOf,
  reachesBaselineRow,
  unhug,
  type Hugs,
  type ShownContent,
} from './auto-layout.js';
import {
  layoutRoot,
  layoutStep,
  rootPending,
  shownRootBox,
  watched,
  type ContentSize,
  type StepEnv,
} from './instance-layout.js';
import type { LayoutSizes } from './instance-sizes.js';
import { withTypography } from './instance-typography.js';
import { addWrite, isLayoutValue, type LayoutWrites } from './layout-values.js';
import {
  mapNode,
  mirrorFills,
  mirrorRadii,
  mirrorStrokes,
  mirrorSymbolChild,
  refitGroup,
  scaleAbout,
  type Size,
  type WritableTree,
} from './resize.js';
import {
  foldInto,
  mapsBelow,
  nodesOf,
  reachesNested,
  sameRuns,
  shownProps,
  type NodeAt,
  type OverrideMaps,
} from './override-paths.js';
import {
  bindsLayout,
  contentModes,
  documentModes,
  followedRuns,
  followedSizes,
  holdsAtHome,
  layoutValues,
  ownMode,
  rootMode,
  shownNode,
  shownRoot,
} from './shown-modes.js';
import { followFrame } from './shape-recipe.js';
import { nodeStrokes, overriddenStrokes, withStrokes, type RootAppearance } from './strokes.js';
import type { TextLayouter } from './text.js';
import {
  clipDepth,
  instanceClipBreaks,
  isContainer,
  isGroup,
  isolationBreaks,
  isolationCount,
  nodePath,
  pageInstances,
  contentLevels,
  shownTree,
  treeDepth,
  type ContentLevels,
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
// against its own source, one level down, and so on (V122-X1). The instance's keys below it are
// folded into it first (`foldInto`), so that node holds its effective component and overrides
// (V122-X2) for everything that reads the expansion. The property values of an instance set fields
// of its source's layers in the same step as its overrides, which win over them (V122-P4).
//
// Where an instance changes a layer of an auto-layout frame, the frames around it lay out again
// between the overrides and the map (V-124 contract, section 3; `instance-layout.ts`). Such an
// instance has two results: the plain one, without that step, alone decides whether it is valid,
// and the laid-out one is what readers are given when it is valid too (V124-L7). The laid-out
// content of an instance of a component with auto layout is not mapped by the scale: it lays out in
// the instance's box (V-125 contract, section 5), and on an axis on which the instance hugs in
// effect it gives its size: that size is not written to the instance here, but a nested instance
// that an outer one changes takes it (V125-X4).
//
// Where a layer of the component binds a layout key, a third run comes in between (V-147 contract,
// section 5): the component first takes the values of the mode of its place and lays out as an edit
// of it does (`placedSource`), at every level, and the instance is expanded and laid out from that.
// What is shown is that result, or the plain one where it is invalid.
//
// Last, the finished expansion takes the other variable values of the mode where the instance sits
// (V-138 contract, B-X1, X2 and X6; `shown-modes.ts`). Nothing before that step depends on the mode
// of a paint, so it alone runs again when only such a mode or variable changed.

/** Scene nodes the instances of one page may add (section 4.1; provisional, M7-Q13). */
export const MAX_EXPANDED_NODES = 100_000;
/** Scene nodes the instances of one document may add (section 4.1; provisional, M7-Q13). */
export const MAX_EXPANDED_NODES_TOTAL = 1_000_000;

/** The content of one instance. */
export type Expansion = Readonly<{
  /**
   * The source's children, the roots of the expanded tree; `paintOrder` of the root gives the order
   * in which they are drawn (V169-Z1).
   */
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
  /**
   * The size of the box the content is laid out in, only where the instance hugs in effect on an
   * axis and the laid-out result is shown: the instance's `frame` can hold an older size there
   * (V125-X3, D1). It can be 0 where the content size, which is at least 1, is not.
   */
  size?: Size;
  /**
   * The component as the instance shows its root (V138-B-X2), only where that differs from the
   * document's: a variable it is bound to has another value where the instance sits, or one of its
   * content gives it another size (V147-X1).
   */
  root?: SymbolNodeV8;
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
  /** The nodes among `objects` that refer to a component property (V122-P2). */
  referring: readonly NodeV8[];
  /** The scene nodes of `objects`, those of `instances` left out. */
  count: number;
}>;

/**
 * A source as one document holds it; reused while every node object of its subtree and every
 * source its instances reach are the same (V122-X4).
 */
type SourceState = Readonly<{
  node: SymbolNodeV8;
  /** The properties of its component, which its set holds for a variant (V122-P1). */
  definitions: readonly ComponentProperty[];
  children: readonly ChildState[];
  /** The direct child whose subtree holds each node of the source (M7-T3, V37-S3). */
  nodeChild: ReadonlyMap<string, ChildState>;
  /** The states of the sources its instances store a reference to (V122-S4, X4). */
  nested: ReadonlyMap<string, SourceState>;
  /** Scene nodes one instance of the source adds without the instances in it. */
  own: number;
  /** Scene nodes each instance in the source adds, by its ID (V122-S4). */
  parts: ReadonlyMap<string, number>;
  /** Whether an instance it reaches overrides below a nested instance (`reachesNested`). */
  reaching: boolean;
  /** Whether it or a source its instances reach binds a layout key (V147-X1). */
  bound: boolean;
  /** Scene nodes one instance of the source adds (section 4.1), nested ones included (V122-S4). */
  count: number;
  /** Set where the nodes are not the document's but those of another mode (V147-X1). */
  placed?: Readonly<{ unmeasured: boolean; generation: number | null }>;
}>;

/** What a source comes to in one mode (V147-X1). */
type PlacedSource = Readonly<{
  /** The source itself where no value differs, and null where the result is invalid. */
  state: SourceState | null;
  /** What it was made from: the values, and the unscaled levels of the instances that hug. */
  values: string;
  levels: ReadonlyMap<string, Level>;
  /** As `Subtree.generation`. */
  generation: number | null;
}>;

/**
 * What an instance shows on one node: its runs (M7-T3) and its fields (V37-S3), overridden or set
 * by a property value, and on a
 * nested instance what it overrides below it (V122-K1).
 */
type ChildOverride = Readonly<{
  text?: TextOverride;
  props?: NodeOverride;
  below?: OverrideMaps;
  /**
   * On a swapped nested instance, what `foldInto` reads of its stored and shown sources: their
   * sizes and how they hug.
   */
  sources?: readonly unknown[];
}>;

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

/** The copies of a subtree in pre-order, or the source node whose copy failed. */
type Copies = readonly NodeV8[] | Readonly<{ failed: string }>;

/** An expanded subtree. */
type Subtree = Readonly<{
  child: ChildState;
  sx: number;
  sy: number;
  overrides: Overrides;
  mirror: Mirror | null;
  /** The copies with the overrides alone, in the source's space: what the layout step starts from. */
  applied: Copies;
  /** Those that `nodes` map: refit, or in the laid-out run after the step. */
  objects: Copies;
  nodes: Copies;
  /** The text layout generation the copies hold for, or null when no text was measured (V124-L6). */
  generation: number | null;
}>;

/** The layout step of one plain subtree (V124-L1), in the source's space. */
type Step = Readonly<{
  /** Whether its source has auto layout (V125-X1); `nodes` are then not checked yet. */
  inRoot: boolean;
  pending: boolean;
  nodes: Copies;
  /** The frames laid out, whose absolute children are placed after the source's layout. */
  laidOut: ReadonlySet<string>;
  /** The nested instances whose sources it read, by their plain levels (V125-X8). */
  read: ReadonlyMap<string, Level>;
  generation: number | null;
  /** Whether a text was not measured for want of a layouter (V125-H10). */
  unmeasured: boolean;
}>;

/** The layout of the content of an instance of a component with auto layout, before the mirror. */
type RootLayout = Readonly<{
  /** The source's subtrees with the overrides alone, and as laid out, not checked yet. */
  applied: readonly NodeV8[];
  nodes: Copies;
  size: Size;
  generation: number | null;
  /** As `Step.unmeasured`, with the steps. */
  unmeasured: boolean;
}>;

/** What the steps and the root layouts below a plain level come to. */
type Probe = Readonly<{ pending: boolean; generation: number | null; unmeasured: boolean }>;

/** The expansion of one instance, on a page or nested in another's content. */
type Level = Readonly<{
  instance: InstanceNodeV8;
  source: SourceState;
  /** The states of the sources its overrides and property values name, by ID (V122-X4). */
  swapped: ReadonlyMap<string, SourceState>;
  /** Empty in the laid-out expansion of a component with auto layout, which is made as a whole. */
  subtrees: readonly Subtree[];
  /** The levels of the instances in its content, by ID. */
  nested: ReadonlyMap<string, Level>;
  expansion: Expansion | Readonly<{ failed: string }>;
  /** Whether it failed by the number of levels above it, which no other place shares. */
  deep: boolean;
  /** As `Subtree.generation`, for all its subtrees and nested levels. */
  generation: number | null;
  /** The mode of the component's root it was made for, or null for the stored values (V147-X1). */
  mode: string | null;
  /** The instance with the sizes of its text overrides in that mode (V147-X5). */
  texts: InstanceNodeV8;
  /** Whether a value of the layout is not the stored one, here or at a level below. */
  differs: boolean;
}>;

/** What readers of an instance are given (V124-L7), for the text layout generation it holds for. */
type Shown = Readonly<{
  result: ExpansionResult;
  generation: number | null;
  /** Whether it is the plain result because the laid-out one is invalid. */
  fallback: boolean;
}>;

type Entry = Readonly<{
  /** The plain expansion, which decides validity. */
  level: Level;
  result: ExpansionResult;
  /** The choice between the two results, made for `level` when a reader first asks. */
  shown: Shown | null;
  /** The last laid-out expansion, reused by the next one. */
  laid: Readonly<{ level: Level; result: ExpansionResult }> | null;
}>;

/** An expansion in the variable modes of a place (V138-B-X1, X2, X6). */
type Placed = Readonly<{
  /** What it was made from; `mode` is the place mode of the component's root. */
  raw: Expansion;
  variables: VariableSet;
  mode: string | undefined;
  /** `raw` itself where every value is the stored one. */
  expansion: Expansion;
  result: Extract<ExpansionResult, { ok: true }>;
  root: SymbolNodeV8;
  nested: ReadonlyMap<string, Placed>;
  /** Stands for the nodes and nested roots alone: kept while they are the same objects. */
  content: object;
}>;

/** How an expansion measures texts (V124-L6). */
export type ExpansionText = Readonly<{
  layout: TextLayouter;
  /** The current text layout generation. */
  generation: () => number;
}>;

const NO_NESTED: ReadonlyMap<string, never> = new Map<string, never>();

const PASS: CustomCheck = () => null;

const NO_LEVELS: ReadonlyMap<string, Level> = new Map();

/** The place modes of the content of a source, by the mode of its root. */
const modesOfSource = new WeakMap<
  SourceState,
  Map<string, ReadonlyMap<string, string | undefined>>
>();

function sourceModes(source: SourceState, mode: string): ReadonlyMap<string, string | undefined> {
  let byMode = modesOfSource.get(source);
  if (byMode === undefined) {
    byMode = new Map<string, ReadonlyMap<string, string | undefined>>();
    modesOfSource.set(source, byMode);
  }
  let modes = byMode.get(mode);
  if (modes === undefined) {
    const objects = source.children.flatMap((child) => child.objects);
    modes = contentModes(new Map(objects.map((node) => [node.id, node])), mode);
    byMode.set(mode, modes);
  }
  return modes;
}

/** The nodes of `source`, itself included, as it holds them. */
function nodesIn(source: SourceState): NodeAt {
  return (id) =>
    id === source.node.id
      ? source.node
      : source.nodeChild.get(id)?.objects.find((node) => node.id === id);
}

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

/** Whether two overrides of one node are equal by value (V37-X2), as `sameOverrides` compares. */
function sameChildOverride(a: ChildOverride, b: ChildOverride): boolean {
  const text =
    a.text === b.text ||
    (a.text !== undefined && b.text !== undefined && sameRuns(a.text.runs, b.text.runs));
  const equal = (x: unknown, y: unknown) => x === y || JSON.stringify(x) === JSON.stringify(y);
  return text && equal(a.props, b.props) && equal(a.below, b.below) && equal(a.sources, b.sources);
}

/** Whether two maps of sources by ID hold the same states. */
function sameStates(
  a: ReadonlyMap<string, SourceState>,
  b: ReadonlyMap<string, SourceState>,
): boolean {
  return a.size === b.size && [...a].every(([symbol, state]) => b.get(symbol) === state);
}

/**
 * Whether the nested instances of `read` still reach the same sources in `levels` (V125-X8), and in
 * a variable mode the same values at every level below them (V147-X3).
 */
function sameSources(
  read: ReadonlyMap<string, Level>,
  levels: ReadonlyMap<string, Level>,
): boolean {
  for (const [id, { source, swapped, mode, texts, nested }] of read) {
    const now = levels.get(id);
    if (now?.source !== source || !sameStates(now.swapped, swapped)) return false;
    // The states of the stored values tell all below them.
    if (mode === null && now.mode === null) continue;
    if (!sameJson(now.texts.textOverrides, texts.textOverrides)) return false;
    if (now.nested.size !== nested.size || !sameSources(nested, now.nested)) return false;
  }
  return true;
}

/**
 * What an instance draws of its source's own box: the radii are absent when square (V87-S2), the
 * smoothing when there is none (V170-K2).
 */
export type SourceAppearance = RootAppearance &
  Readonly<Pick<SymbolNodeV8, 'cornerRadii' | 'cornerSmoothing'>>;

const smoothingOf = ({ cornerSmoothing }: Pick<SourceAppearance, 'cornerSmoothing'>) =>
  cornerSmoothing === undefined ? {} : { cornerSmoothing };

/**
 * The fills, strokes and corner radii an instance takes from its source, which is given as the
 * instance shows it (V138-B-X2, `shownRoot` or `Expansion.root`): the source's own, unless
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
    ...smoothingOf(source),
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
    ...mirrorStrokes(appearance, mx, my, mirror.x, mirror.y),
    ...(appearance.cornerRadii === undefined
      ? {}
      : { cornerRadii: mirrorRadii(appearance.cornerRadii, mirror.x, mirror.y) }),
    // One number for the four corners, so a mirror leaves it.
    ...smoothingOf(appearance),
  };
}

/**
 * Component `node` with the strokes `instance` shows in place of its own, in the component's
 * space, where its layout reads them (V169-X2); the component itself elsewhere.
 */
function shownStrokes(instance: InstanceNodeV8, node: SymbolNodeV8): SymbolNodeV8 {
  const own = instance.overrides?.[node.id];
  if (own?.stroke === undefined && own?.moreStrokes === undefined) return node;
  if (autoLayoutOf(node)?.strokesInLayout !== true) return node;
  return withStrokes(node, nodeStrokes(overriddenStrokes(node, own)));
}

/**
 * What `instance` shows, for its baseline (V169-X4), by its `expansion`, laid out in `document` or
 * inside another expansion; null where its component has no auto layout. It measures nothing.
 */
export function shownContent(
  document: DocumentV8,
  instance: InstanceNodeV8,
  expansion: Expansion,
): ShownContent | null {
  const component = expansion.root ?? document.nodes[instance.symbol];
  if (component?.type !== 'symbol' || autoLayoutOf(component) === null) return null;
  const size = expansion.size ?? instance.frame;
  const hugs = hugsInEffect(instance, component);
  return {
    root: shownRootBox(shownStrokes(instance, component), size, hugs),
    tree: { node: (id) => expansion.nodes.get(id) },
    shown: (inner) => {
      const below = expansion.nested.get(inner.id);
      return below === undefined ? null : shownContent(document, inner, below);
    },
    measured: false,
    unmeasured: false,
  };
}

/** Whether `now` is `before` but for its place in its parent. */
function onlyMoved(before: InstanceNodeV8, now: InstanceNodeV8): boolean {
  if (before === now) return true;
  const { width, height } = before.frame;
  if (width !== now.frame.width || height !== now.frame.height) return false;
  const [a, b] = [before, now] as unknown as Record<string, unknown>[];
  const keys = Object.keys(b!);
  return (
    keys.length === Object.keys(a!).length &&
    keys.every((key) => key === 'frame' || a![key] === b![key])
  );
}

/**
 * `node` with `override` applied: the runs of a text node and then its typography (V172-X1), then
 * each property that fits it.
 */
function applyOverride(node: NodeV8, override: ChildOverride, nodeAt: NodeAt): NodeV8 {
  if (node.type === 'instance') return foldInto(node, override.props, override.below, nodeAt);
  const props = override.props;
  let shown = node;
  if (node.type === 'text') {
    const text = override.text === undefined ? node : withRuns(node, override.text.runs);
    shown = props?.typography === undefined ? text : withTypography(text, props.typography);
  }
  const next: Record<string, unknown> = { ...shown };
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
 * Scene nodes the descendants `objects` of a source add to one instance (section 4.1): one per
 * node, and a frame's content, background and border nodes when present. Instances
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
export function overrideExtra(instance: InstanceNodeV8, nodeAt: NodeAt): number {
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
    const applied = applyOverride(node, { props }, nodeAt);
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
 * The nodes of one source child's subtree with the overrides of an instance applied, in the
 * source's space (M7-T3, V37-X1), each overridden node checked as a mapped one is (V37-X3).
 * `nodeAt` finds the sources of the document, whose sizes a swapped nested instance takes
 * (V122-X2).
 */
function applyOverrides(
  child: ChildState,
  overrides: Overrides,
  check: CustomCheck,
  nodeAt: NodeAt,
): Copies {
  if (overrides.length === 0) return child.objects;
  const byId = new Map(overrides);
  const applied: NodeV8[] = [];
  for (const node of child.objects) {
    const override = byId.get(node.id);
    if (override === undefined) {
      applied.push(node);
      continue;
    }
    const result = validateNode(applyOverride(node, override, nodeAt));
    if (!result.ok) return { failed: node.id };
    const copy = deepFreeze(result.node);
    if (check(copy) !== null) return { failed: node.id };
    applied.push(copy);
  }
  return applied;
}

/** `applied` with the groups refit around nested instances that changed size (V122-X2). */
function refitApplied(child: ChildState, applied: readonly NodeV8[], check: CustomCheck): Copies {
  if (child.objects.every((node, i) => samePlacement(node, applied[i]!))) return applied;
  const tree = localTree(applied);
  refitChanged(tree, child.id, new Map(child.objects.map((node) => [node.id, node])));
  return checkedCopies(applied, tree, check);
}

/**
 * The expanded copies of `objects`, the subtree of one source child in the source's space, at
 * scale `(sx, sy)` (M7-X1), each checked with the model's field rules and, for a custom node,
 * `check` (M7-X3). A flipped instance mirrors the mapped copies last (V67-E4). At `(1, 1)` without
 * a mirror `objects` are the copies.
 */
function mapCopies(
  id: string,
  objects: readonly NodeV8[],
  sx: number,
  sy: number,
  mirror: Mirror | null,
  check: CustomCheck,
): Copies {
  if (sx === 1 && sy === 1 && mirror === null) return objects;
  const original = new Map(objects.map((node) => [node.id, node]));
  const tree = localTree(objects);
  // About the source's local origin, as a group resize maps its children (M7-X1).
  if (sx !== 1 || sy !== 1) {
    mapNode(tree, id, scaleAbout(sx, sy));
    refitChanged(tree, id, original);
  }
  if (mirror !== null) {
    mirrorSymbolChild(tree, id, mirror.width, mirror.height, mirror.x, mirror.y);
  }
  return checkedCopies(objects, tree, check);
}

/** A tree of `objects` alone, whose nodes can be written. */
function localTree(objects: readonly NodeV8[]): WritableTree {
  const local = new Map(objects.map((node) => [node.id, node]));
  return {
    node: (id) => local.get(id),
    page: () => undefined,
    set: (node) => {
      local.set(node.id, node);
    },
  };
}

/** `objects` as `tree` holds them now, each changed one checked and frozen (M7-X3). */
function checkedCopies(objects: readonly NodeV8[], tree: WritableTree, check: CustomCheck): Copies {
  const out: NodeV8[] = [];
  for (const source of objects) {
    const node = tree.node(source.id)!;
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
 * `copies` of `sources`, as an instance shows them, with each rounded polygon of another size than
 * its source's rounded again in its own frame; one of the same size keeps its points (V170-P4).
 */
function roundedCopies(copies: Copies, sources: readonly NodeV8[], check: CustomCheck): Copies {
  if ('failed' in copies) return copies;
  const next = copies.map((copy, i) => {
    const { width, height } = sources[i]!.frame;
    return copy.frame.width === width && copy.frame.height === height ? copy : followFrame(copy);
  });
  if (sameObjects(next, copies)) return copies;
  return checkedCopies(copies, localTree(next), check);
}

/**
 * One expansion cache per editor (M7-X4), shared by the checks, the projector and hit testing:
 * a source is compared with its last state once per symbol per document, an instance's expansion
 * is recomputed only when the instance node or a node object of its source changed, and within a
 * recomputed expansion each subtree under a direct child of the source is reused while its node
 * objects and the scale are unchanged. The same holds at every level of nested instances: a change
 * inside one source recomputes the levels of that source and renews those above (V122-X4).
 *
 * An instance's plain and laid-out results (V124-L7) are cached apart. The laid-out run
 * starts from the copies with the overrides alone, which the plain run made before the two part;
 * neither reuses the mapped copies of the other, so what is shown depends on the document and the
 * text layout generation alone, never on the edits before.
 */
export class ExpansionCache {
  private readonly check: CustomCheck;
  private document: DocumentV8 | null = null;
  /** Source states compared against `document`. */
  private checked = new Map<string, SourceState>();
  private readonly sources = new Map<string, SourceState>();
  private readonly entries = new Map<string, Entry>();
  /** Those of instances that show other values of layout keys than the stored ones (V147-X1). */
  private readonly placedEntries = new Map<string, Entry>();
  /** The sources in the modes they were asked for, by mode, and those looked at for `document`. */
  private readonly placedSources = new WeakMap<SourceState, Map<string, PlacedSource>>();
  private current = new Map<SourceState, Map<string, PlacedSource>>();
  private readonly measured = new WeakMap<Level, ContentLevels>();
  /**
   * The plain and the laid-out result of each instance in the modes of its place, the last ones
   * made (V138-B-X3), and the levels of the plain ones by their `content` (V138-B-X4).
   */
  private readonly placed = {
    plain: new Map<string, Placed>(),
    laid: new Map<string, Placed>(),
  } as const;
  private readonly placedLevels = new WeakMap<object, ContentLevels>();
  /**
   * The layout step of plain subtrees by their `applied` copies, which an instance keeps when only
   * its size changes (V125-X8), and what the steps of a plain level come to.
   */
  private readonly steps = new WeakMap<Copies, Step>();
  private readonly probes = new WeakMap<Level, Probe>();
  /**
   * The root layouts of a plain level by the box they were made for, so that a nested instance
   * measured by the level above is not laid out again in its final box (V125-X4).
   */
  private readonly rootLayouts = new WeakMap<Level, Map<string, RootLayout>>();
  /**
   * What `sized` made last for an instance: its unscaled level, and its laid-out expansion at the
   * content size, which `expand` then shows.
   */
  private readonly sizings = new Map<string, Readonly<{ level: Level; laid?: Level }>>();
  /** Nested instances shown fixed (V125-X5), kept so that their levels are reused. */
  private readonly unhugged = new WeakMap<InstanceNodeV8, InstanceNodeV8>();
  private readonly text: ExpansionText | undefined;
  /** The text layout generation read before the first measure of the current `expand`. */
  private generation = 0;
  /** Subtrees expanded rather than reused so far, in both runs; for tests of the reuse rule. */
  computed = 0;
  /** Layouts of a frame, texts measured and fallbacks to the plain result (V-124 section 6). */
  layouts = 0;
  /** Those of them that laid out the content of a component in an instance's box (V125-X2). */
  roots = 0;
  /** Content sizes of nested instances laid out for, and those a kept layout answered (V125-X4). */
  sizes = 0;
  sizesReused = 0;
  measures = 0;
  fallbacks = 0;

  /**
   * `check` is the extension check of a custom node (M7-X3); by default every node passes.
   * Without `text` no text of an expansion is measured (V124-L6).
   */
  constructor(check: CustomCheck = PASS, text?: ExpansionText) {
    this.check = check;
    this.text = text;
  }

  /** What a layout in plain `level` needs; the nested instances it asks about go to `read`. */
  private stepEnv(level: Level, read: Map<string, Level>): StepEnv {
    // Without a level its source is missing, which no valid document has.
    const below = (node: InstanceNodeV8): Level | undefined => {
      const { horizontal, vertical } = layoutSizingOf(node);
      if (horizontal !== 'hug' && vertical !== 'hug') return undefined;
      const inner = level.nested.get(node.id);
      if (inner !== undefined) read.set(node.id, inner);
      return inner;
    };
    return {
      layout: this.text === undefined ? undefined : (node) => this.measure(node),
      hugs: (node) => hugsInEffect(node, below(node)?.source.node),
      contentSize: (node) => this.contentSize(node, below(node)),
      shown: (node) => {
        const inner = level.nested.get(node.id);
        if (inner === undefined) return null;
        read.set(node.id, inner);
        return this.shownIn(node, inner);
      },
      onLayout: () => (this.layouts += 1),
      onMeasure: () => (this.measures += 1),
    };
  }

  /**
   * The content size of nested instance `node`, whose plain level is `level`: that of its laid-out
   * content on the axes on which it hugs in effect, at least 1 (V125-X3), and its own on the others.
   */
  private contentSize(node: InstanceNodeV8, level: Level | undefined): ContentSize {
    const { width, height } = node.frame;
    const hugs = hugsInEffect(node, level?.source.node);
    if (level === undefined || (!hugs.horizontal && !hugs.vertical)) {
      return { width, height, measured: false, unmeasured: false, failed: null };
    }
    const { layout, reused } = this.rootLayout(level, node.frame, hugs);
    if (reused) this.sizesReused += 1;
    else this.sizes += 1;
    return {
      width: hugs.horizontal ? Math.max(1, layout.size.width) : width,
      height: hugs.vertical ? Math.max(1, layout.size.height) : height,
      // A text can have been measured in the component as its mode lays it out, too.
      measured: layout.generation !== null || level.generation !== null,
      unmeasured: layout.unmeasured,
      failed: 'failed' in layout.nodes ? layout.nodes.failed : null,
    };
  }

  /**
   * What nested instance `node`, whose plain level is `level`, shows in the box it has now, for its
   * baseline (V169-X4). Null where that is its height, and where the laid-out content is invalid,
   * which then is not shown.
   */
  private shownIn(node: InstanceNodeV8, level: Level): ShownContent | null {
    const component = level.source.node;
    if (autoLayoutOf(component) === null || 'failed' in level.expansion) return null;
    const hugs = hugsInEffect(node, component);
    const { layout } = this.rootLayout(level, node.frame, hugs);
    if ('failed' in layout.nodes) return null;
    const nodes = new Map(layout.nodes.map((inner) => [inner.id, inner]));
    return {
      root: shownRootBox(shownStrokes(level.instance, component), layout.size, hugs),
      tree: { node: (id) => nodes.get(id) },
      shown: (inner) => {
        const below = level.nested.get(inner.id);
        return below === undefined ? null : this.shownIn(inner, below);
      },
      measured: layout.generation !== null || level.generation !== null,
      unmeasured: layout.unmeasured,
    };
  }

  /**
   * What `instance` of `document`, which can hold an older version of it, shows, for its baseline
   * (V169-X4); null where that is its height: its component has no auto layout or its expansion is
   * not valid as laid out. The content does not depend on where the instance stands in its parent.
   */
  shown(document: DocumentV8, instance: InstanceNodeV8): ShownContent | null {
    this.use(document);
    const { id } = instance;
    const source = this.source(document, instance.symbol);
    if (source === null || autoLayoutOf(source.node) === null) return null;
    const last = this.entries.get(id)?.level.instance;
    const same = last !== undefined && onlyMoved(last, instance) ? last : instance;
    const entry = this.plain(document, id, same);
    if (entry?.result.ok !== true) return null;
    const { result, fallback } =
      this.laidOutInPlace(document, id, entry) ??
      this.laidOut(document, id, entry, this.entries, null);
    if (fallback || !result.ok) return null;
    const content = shownContent(document, same, result.expansion);
    if (content === null || this.text !== undefined) return content;
    const { level } = this.placedEntries.get(id) ?? entry;
    return { ...content, unmeasured: this.lacksText(level) };
  }

  /** Whether a text below plain `level` was not measured for want of a layouter. */
  private lacksText(level: Level): boolean {
    return (
      this.probe(level).unmeasured ||
      [...(this.rootLayouts.get(level)?.values() ?? [])].some(({ unmeasured }) => unmeasured) ||
      [...level.nested.values()].some((inner) => this.lacksText(inner))
    );
  }

  /**
   * The expansion of instance `id` in `document` as it is shown, or null when `id` is not an
   * instance: the laid-out result where something in it lays out again and that result is valid,
   * else the plain one (V124-L7), in the variable modes of the place where it sits (V138-B-X1,
   * V147-X1).
   */
  expand(document: DocumentV8, id: string): ExpansionResult | null {
    const entry = this.plain(document, id);
    if (entry === null) return null;
    const result =
      this.laidOutInPlace(document, id, entry)?.result ??
      this.laidOut(document, id, entry, this.entries, null).result;
    const slot = result === entry.result ? 'plain' : 'laid';
    return this.inPlace(document, id, result, slot)?.result ?? result;
  }

  /**
   * The result of instance `id` where a layout key has another value in its place than the stored
   * one, laid out with that value, or the plain result of `entry` where it is invalid (V147-X1);
   * null where every such value is the stored one.
   */
  private laidOutInPlace(document: DocumentV8, id: string, entry: Entry): Shown | null {
    if (!entry.result.ok) return null;
    const { instance, source } = entry.level;
    const mode = this.boundMode(document, id, instance, source, entry.level.swapped);
    let last = this.placedEntries.get(id);
    if (mode !== null) {
      this.generation = this.text?.generation() ?? 0;
      const previous = last?.level ?? entry.level;
      const level = this.level(document, previous, instance, source, 0, null, mode);
      if (level.differs) {
        if (last?.level !== level) {
          last = { level, result: resultOf(level, id), shown: null, laid: last?.laid ?? null };
          this.placedEntries.set(id, last);
        }
        const { result } = entry;
        if (!last.result.ok) return { result, generation: null, fallback: true };
        const shown = this.laidOut(document, id, last, this.placedEntries, mode);
        return shown.fallback ? { ...shown, result } : shown;
      }
    }
    if (last !== undefined) this.placedEntries.delete(id);
    return null;
  }

  /**
   * The mode of the root of `source` in the place of `instance`, with ID `id`, or null where no
   * layout key is bound in what the instance reaches.
   */
  private boundMode(
    document: DocumentV8,
    id: string,
    instance: InstanceNodeV8,
    source: SourceState,
    swapped: ReadonlyMap<string, SourceState>,
  ): string | null {
    if (document.variables === undefined) return null;
    if (!source.bound && ![...swapped.values()].some(({ bound }) => bound)) return null;
    return rootMode(instance, source.node, documentModes(document)(id)) ?? null;
  }

  /**
   * The laid-out or plain result of `entry`, one of `entries`, without the values of paints. `mode`
   * is the one the component's root has now; the plain level can have been made for another mode with
   * the same values.
   */
  private laidOut(
    document: DocumentV8,
    id: string,
    entry: Entry,
    entries: Map<string, Entry>,
    mode: string | null,
  ): Shown {
    if (!entry.result.ok) return { result: entry.result, generation: null, fallback: false };
    this.generation = this.text?.generation() ?? 0;
    if (entry.shown !== null && this.holds(entry.shown)) return entry.shown;
    const { pending, generation } = this.probe(entry.level);
    let holdsFor = generation;
    let laid: Entry['laid'] = null;
    let { result } = entry;
    if (pending) {
      const { instance } = entry.level;
      const source = this.source(document, instance.symbol)!;
      const last = this.sizings.get(id)?.laid ?? entry.laid?.level;
      const level = this.level(document, last, instance, source, 0, entry.level, mode);
      laid = entry.laid?.level === level ? entry.laid : { level, result: resultOf(level, id) };
      if (laid.result.ok) result = laid.result;
      else this.fallbacks += 1;
      holdsFor = generationOf([{ generation }, level]);
    }
    const shown = { result, generation: holdsFor, fallback: laid?.result.ok === false };
    entries.set(id, { ...entry, laid, shown });
    return shown;
  }

  /**
   * `result` of instance `id` in the modes of its place (V138-B-X1), kept while neither it, the
   * place mode nor the variables change; null where no value can differ.
   */
  private inPlace(
    document: DocumentV8,
    id: string,
    result: ExpansionResult,
    slot: 'plain' | 'laid',
  ): Placed | null {
    const { variables } = document;
    if (variables === undefined || !result.ok) return null;
    const instance = document.nodes[id] as InstanceNodeV8;
    const place = documentModes(document)(id);
    const known = this.placed[slot].get(id);
    const placed = placedExpansion(document, variables, instance, place, result, known);
    if (placed !== known) this.placed[slot].set(id, placed);
    return placed;
  }

  /**
   * The plain expansion of instance `id` in `document`, without the layout step, or null when `id`
   * is not an instance. It alone tells whether the instance is valid (V124-L7) and measures nothing.
   */
  validity(document: DocumentV8, id: string): ExpansionResult | null {
    return this.plain(document, id)?.result ?? null;
  }

  /**
   * `instance` of `document`, which can hold an older version of it, with its content size on each
   * axis on which it hugs in effect, its top left corner kept (V125-H2); the same object where that
   * is the size it has. The size it has there does not matter, nor whether the plain result at that
   * size is valid. `unmeasured` tells that a text in it was not measured for want of a layouter.
   * Null when its laid-out content is invalid (V125-H6). The content is that of the mode of its
   * place (V147-X2), or the stored one where that is invalid.
   */
  sized(
    document: DocumentV8,
    instance: InstanceNodeV8,
  ): Readonly<{ node: InstanceNodeV8; unmeasured: boolean }> | null {
    this.use(document);
    const source = this.source(document, instance.symbol);
    if (source === null) return null;
    const swapped = this.swapped(document, instance);
    const mode = this.boundMode(document, instance.id, instance, source, swapped);
    const placed = mode === null ? null : this.sizedIn(document, instance, source, mode);
    return placed ?? this.sizedIn(document, instance, source, null);
  }

  /** `sized` in the mode `mode` of the component's root, null for the stored values. */
  private sizedIn(
    document: DocumentV8,
    instance: InstanceNodeV8,
    source: SourceState,
    mode: string | null,
  ): Readonly<{ node: InstanceNodeV8; unmeasured: boolean }> | null {
    this.generation = this.text?.generation() ?? 0;
    const shown = this.sourceIn(document, source, mode);
    if (shown === null) return null;
    const { id } = instance;
    const own = shown.node.frame;
    const hugs = hugsInEffect(instance, source.node);
    const start = withSize(instance, hugs, own);
    if (start === null) return null;
    const before = this.sizings.get(id)?.level;
    const level = this.level(document, before, start, source, 0, null, mode, true);
    this.sizings.set(id, { level });
    if ('failed' in level.expansion) return null;
    const { pending, unmeasured } = this.probe(level);
    if (!pending) return { node: start, unmeasured };
    const { layout } = this.rootLayout(level, start.frame, hugs);
    if ('failed' in layout.nodes) return null;
    const node = withSize(instance, hugs, layout.size);
    if (node === null) return null;
    const last = this.entries.get(id)?.laid?.level;
    const laid = this.level(document, last, node, source, 0, level, mode);
    if ('failed' in laid.expansion) return null;
    this.sizings.set(id, { level, laid });
    return { node, unmeasured: unmeasured || layout.unmeasured };
  }

  /** Whether the instances of `document` pass a cap of section 4.1; it expands none (V122-S4). */
  crossesCap(document: DocumentV8): boolean {
    return this.capCrossing(document, pageInstances(document)) !== null;
  }

  /**
   * The first of the instances `pages`, listed by page, that crosses a cap of section 4.1, and how
   * many come before it, or null.
   */
  capCrossing(
    document: DocumentV8,
    pages: readonly (readonly string[])[],
  ): Readonly<{ id: string; index: number }> | null {
    let total = 0;
    let index = 0;
    for (const page of pages) {
      let onPage = 0;
      for (const id of page) {
        const node = document.nodes[id]!;
        const count = node.type === 'instance' ? this.count(document, node.symbol, node) : 0;
        onPage += count;
        total += count;
        if (onPage > MAX_EXPANDED_NODES || total > MAX_EXPANDED_NODES_TOTAL) return { id, index };
        index += 1;
      }
    }
    return null;
  }

  /** `given` is the instance where `document` holds an older version of it. */
  private plain(document: DocumentV8, id: string, given?: InstanceNodeV8): Entry | null {
    this.use(document);
    const instance = given ?? (Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined);
    if (instance?.type !== 'instance') return null;
    const source = this.source(document, instance.symbol);
    if (source === null) return null;
    const entry = this.entries.get(id);
    const level = this.level(document, entry?.level, instance, source, 0, null, null);
    if (entry?.level === level) return entry;
    const next = { level, result: resultOf(level, id), shown: null, laid: entry?.laid ?? null };
    this.entries.set(id, next);
    return next;
  }

  /**
   * The layout of `node`. A port may change its generation inside a layout call, whose listener
   * then reads this cache again, maybe for another document: the run under way goes on with its
   * own document and generation.
   */
  private measure(node: TextNodeV8): TextLayoutResult {
    const { document, checked, current, generation } = this;
    try {
      return this.text!.layout(node);
    } finally {
      this.document = document;
      this.checked = checked;
      this.current = current;
      this.generation = generation;
    }
  }

  /** Whether a result holds in the current text layout generation (V124-L6). */
  private holds({ generation }: Readonly<{ generation: number | null }>): boolean {
    return generation === null || generation === this.generation;
  }

  /** The layout step of a subtree of plain `level`, which did not fail. */
  private step(subtree: Subtree, level: Level): Step {
    const { node: source } = level.source;
    const inRoot = autoLayoutOf(source) !== null;
    const known = this.steps.get(subtree.applied);
    if (known?.inRoot === inRoot && this.holds(known) && sameSources(known.read, level.nested)) {
      return known;
    }
    const { child, overrides } = subtree;
    const applied = subtree.applied as readonly NodeV8[];
    const read = new Map<string, Level>();
    const tree = localTree(inRoot ? [source, ...applied] : applied);
    const { pending, measured, unmeasured, failed, laidOut } = layoutStep(
      tree,
      child.objects,
      // V172-X3: a text with a typography counts as one whose runs the instance sets.
      overrides.flatMap(([id, { text, props }]) =>
        text === undefined && props?.typography === undefined ? [] : [id],
      ),
      inRoot ? source : null,
      this.stepEnv(level, read),
    );
    let nodes: Copies;
    if (failed !== null) nodes = { failed };
    else if (inRoot) nodes = applied.map(({ id }) => tree.node(id)!);
    else nodes = checkedCopies(applied, tree, this.check);
    const generation = measured ? this.generation : null;
    const step: Step = { inRoot, pending, nodes, laidOut, read, generation, unmeasured };
    this.steps.set(subtree.applied, step);
    return step;
  }

  /** Whether something lays out again at some level of a valid plain expansion (V124-L7, V125-X6). */
  private probe(level: Level): Probe {
    const known = this.probes.get(level);
    if (known !== undefined && this.holds(known)) return known;
    const { source, instance, subtrees } = level;
    const parts: Probe[] =
      source.placed === undefined ? [] : [{ pending: false, ...source.placed }];
    const roots = new Map<string, NodeV8>();
    const changed = new Set<string>();
    for (const subtree of subtrees) {
      let nodes = subtree.applied;
      if (subtree.overrides.length > 0) {
        const step = this.step(subtree, level);
        parts.push(step);
        nodes = step.nodes;
      }
      if ('failed' in nodes) continue;
      roots.set(subtree.child.id, nodes[0]!);
      if (!sameObjects(nodes, subtree.child.objects)) changed.add(subtree.child.id);
    }
    for (const inner of level.nested.values()) parts.push(this.probe(inner));
    let pending = parts.some((part) => part.pending);
    if (!pending && autoLayoutOf(source.node) !== null) {
      const stored = nodesIn(source);
      const hugs = hugsInEffect(instance, source.node);
      const { frame } = instance;
      const own = source.node.frame;
      pending =
        rootPending(
          shownStrokes(instance, source.node),
          frame,
          hugs,
          (id) => roots.get(id),
          stored,
          changed,
        ) ||
        // X6: an older size than the content's, in which the plain result would scale it.
        (hugs.horizontal && frame.width !== own.width) ||
        (hugs.vertical && frame.height !== own.height);
    }
    const unmeasured = parts.some((part) => part.unmeasured);
    const probe = { pending, generation: generationOf(parts), unmeasured };
    this.probes.set(level, probe);
    return probe;
  }

  /**
   * The layout of the content of an instance of a component with auto layout in a box of `size`,
   * which on an axis of `hugs` its content gives (V125-X1, X2): `level` is its valid plain
   * expansion. Nothing in it is scaled. The steps of the direct children are kept; the rest is made
   * again with the level (V125-X8), once for each box.
   */
  private rootLayout(
    level: Level,
    { width, height }: Size,
    hugs: Hugs,
  ): Readonly<{ layout: RootLayout; reused: boolean }> {
    const key = `${hugs.horizontal ? 'hug' : width} ${hugs.vertical ? 'hug' : height}`;
    let known = this.rootLayouts.get(level);
    if (known === undefined) this.rootLayouts.set(level, (known = new Map<string, RootLayout>()));
    const last = known.get(key);
    if (last !== undefined && this.holds(last)) return { layout: last, reused: true };
    const layout = this.laidOutRoot(level, { width, height }, hugs);
    known.set(key, layout);
    return { layout, reused: false };
  }

  private laidOutRoot(level: Level, size: Size, hugs: Hugs): RootLayout {
    const symbol = shownStrokes(level.instance, level.source.node);
    const applied: NodeV8[] = [];
    const objects: NodeV8[] = [symbol];
    const changed = new Set<string>();
    const laidOut: string[] = [];
    let generation: number | null = null;
    let unmeasured = false;
    for (const subtree of level.subtrees) {
      const own = subtree.applied as readonly NodeV8[];
      let nodes: Copies = own;
      if (subtree.overrides.length > 0) {
        const step = this.step(subtree, level);
        generation ??= step.generation;
        unmeasured ||= step.unmeasured;
        laidOut.push(...step.laidOut);
        nodes = step.nodes;
      }
      if ('failed' in nodes) return { applied, nodes, size, generation, unmeasured };
      if (!sameObjects(nodes, subtree.child.objects)) changed.add(subtree.child.id);
      applied.push(...own);
      objects.push(...nodes);
    }
    const tree = localTree(objects);
    const storedAt =
      level.source.placed === undefined ? nodesOf(this.document!) : nodesIn(level.source);
    const env = this.stepEnv(level, new Map());
    const root = layoutRoot(tree, symbol, size, hugs, storedAt, changed, laidOut, env);
    if (root.pending) this.roots += 1;
    if (root.measured) generation = this.generation;
    const nodes =
      root.failed === null ? applied.map(({ id }) => tree.node(id)!) : { failed: root.failed };
    unmeasured ||= root.unmeasured;
    return { applied, nodes, size: root.size, generation, unmeasured };
  }

  /** The checked copies of a root layout in the instance's space, `mirror` applied last (V125-X3). */
  private rootCopies(
    { applied, nodes }: RootLayout,
    { node: symbol, children }: SourceState,
    mirror: Mirror | null,
  ): Copies {
    if ('failed' in nodes) return nodes;
    const tree = localTree(nodes);
    if (mirror !== null) {
      for (const id of symbol.children) {
        mirrorSymbolChild(tree, id, mirror.width, mirror.height, mirror.x, mirror.y);
      }
    }
    return roundedCopies(
      checkedCopies(applied, tree, this.check),
      children.flatMap(({ objects }) => objects),
      this.check,
    );
  }

  /**
   * `node`, a copy that the map of a plain component's instance made of `object`, as it is shown:
   * fixed where that map gave it another size and it hugs in effect as an instance of `source`
   * (V125-X5).
   */
  private mapped(node: NodeV8, object: NodeV8, source: SymbolNodeV8 | undefined): NodeV8 {
    if (node.type !== 'instance') return node;
    const { width, height } = object.frame;
    if (node.frame.width === width && node.frame.height === height) return node;
    const hugs = hugsInEffect(node, source);
    if (!hugs.horizontal && !hugs.vertical) return node;
    let fixed = this.unhugged.get(node);
    if (fixed === undefined) {
      fixed = deepFreeze(withSizing(node, unhug(layoutSizingOf(node)))) as InstanceNodeV8;
      this.unhugged.set(node, fixed);
    }
    return fixed;
  }

  /**
   * The expansion of `instance`, a document node or a mapped copy inside another expansion,
   * against `source` (V122-X1); `previous` is its last one, reused where it still holds. `above`
   * counts the instances it is nested in. Each adds a tree level at least, so more than
   * `MAX_TREE_DEPTH` of them fail here (V122-X3) and the recursion stays bounded.
   *
   * With `plain`, the valid plain expansion of the same instance or nested instance, it is the
   * laid-out one (V124-L7): the subtrees start from the layout step instead of the overrides alone,
   * and `previous` is laid out too. The step depends only on the child and its overrides, which
   * both expansions share; the instance's own size can differ between them. A component with auto
   * layout has a `rootLayout` instead of subtrees there.
   *
   * With `unscaled` it is what `sized` starts from: every level at its source's size, whatever the
   * instances' own sizes are, so that no map of the plain result can fail.
   *
   * `stored` is the component as the document holds it, and `mode` the mode of its root, whose
   * values of the layout keys the expansion then has at every level (V147-X1), or null for the
   * stored values.
   */
  private level(
    document: DocumentV8,
    previous: Level | undefined,
    instance: InstanceNodeV8,
    stored: SourceState,
    above: number,
    plain: Level | null,
    mode: string | null,
    unscaled = false,
  ): Level {
    const swapped = this.swapped(document, instance);
    if (
      previous?.instance === instance &&
      !previous.deep &&
      this.holds(previous) &&
      sameStates(swapped, previous.swapped) &&
      this.shows(document, previous, stored, mode)
    ) {
      return previous;
    }
    const placed = this.sourceIn(document, stored, mode);
    const source = placed ?? stored;
    const texts = this.textsIn(document, instance, stored, mode, previous?.texts);
    const nodeAt = nodesOf(document);
    const { sx, sy } = unscaled ? { sx: 1, sy: 1 } : scaleOf(instance, source.node);
    const overrides = overridesByChild(texts, source, nodeAt);
    const mirror = unscaled ? null : mirrorOf(instance);
    // The reuse key is the scale and the mirror: under M7-Q4 (c) a subtree's copies are a pure
    // function of its nodes and those. If M7-Q4 ever switches to (a) (constraints), the key must
    // become the source and instance sizes, since `startEnd` and `end` margins depend on absolute
    // sizes.
    const before = new Map<ChildState, Subtree>();
    for (const subtree of previous?.subtrees ?? []) {
      if (sameOverrides(subtree.overrides, overrides.get(subtree.child) ?? NO_OVERRIDES)) {
        before.set(subtree.child, subtree);
      }
    }
    const reusable = (subtree: Subtree) =>
      subtree.sx === sx &&
      subtree.sy === sy &&
      sameMirror(subtree.mirror, mirror) &&
      this.holds(subtree);
    const sourceOf = (symbol: string) => source.nested.get(symbol) ?? swapped.get(symbol);
    const laysOut = autoLayoutOf(source.node) !== null;
    const subtrees: Subtree[] = [];
    const nodes = new Map<string, NodeV8>();
    let failed: string | null = placed === null ? stored.node.id : null;
    let rootGeneration: number | null = null;
    let size: Size | null = null;
    const isRoot = plain !== null && laysOut;
    if (isRoot && failed === null) {
      const hugs = hugsInEffect(instance, source.node);
      const { layout } = this.rootLayout(plain, instance.frame, hugs);
      rootGeneration = layout.generation;
      if (hugs.horizontal || hugs.vertical) size = layout.size;
      const copies = this.rootCopies(layout, source, mirror);
      if ('failed' in copies) failed = copies.failed;
      else for (const node of copies) nodes.set(node.id, node);
    }
    for (const [index, child] of isRoot || failed !== null ? [] : source.children.entries()) {
      const last = before.get(child);
      const own = overrides.get(child) ?? NO_OVERRIDES;
      // The step is kept while the sources it read are the same, and so is what is made of it.
      const step =
        plain !== null && own.length > 0 ? this.step(plain.subtrees[index]!, plain) : null;
      let subtree =
        last !== undefined && reusable(last) && (step === null || last.objects === step.nodes)
          ? last
          : undefined;
      if (subtree === undefined) {
        this.computed += 1;
        let applied: Copies;
        let objects: Copies;
        const generation = step?.generation ?? null;
        if (plain === null) {
          applied = last?.applied ?? applyOverrides(child, own, this.check, nodeAt);
          objects = 'failed' in applied ? applied : refitApplied(child, applied, this.check);
        } else {
          ({ applied } = plain.subtrees[index]!);
          objects = step?.nodes ?? applied;
        }
        subtree = {
          child,
          sx,
          sy,
          overrides: own,
          mirror,
          applied,
          objects,
          nodes:
            'failed' in objects
              ? objects
              : roundedCopies(
                  mapCopies(child.id, objects, sx, sy, mirror, this.check),
                  child.objects,
                  this.check,
                ),
          generation,
        };
      }
      subtrees.push(subtree);
      if ('failed' in subtree.nodes) {
        failed = subtree.nodes.failed;
        break;
      }
      const objects = subtree.objects as readonly NodeV8[];
      for (const [i, node] of subtree.nodes.entries()) {
        const shown =
          laysOut || node.type !== 'instance'
            ? node
            : this.mapped(node, objects[i]!, sourceOf(node.symbol)?.node);
        nodes.set(node.id, shown);
      }
    }
    const levels = new Map<string, Level>();
    const nested = new Map<string, Expansion>();
    let deep = false;
    let differs = source.placed !== undefined || texts !== instance;
    if (failed === null && source.nested.size > 0) {
      const modes = mode === null ? null : contentModes(nodes, mode);
      for (const node of nodes.values()) {
        if (node.type !== 'instance') continue;
        // Absent only for a source in a reference cycle or missing, which no valid document has.
        const inner = sourceOf(node.symbol);
        if (inner === undefined) continue;
        if (above === MAX_TREE_DEPTH) {
          failed = node.id;
          deep = true;
          break;
        }
        const last = previous?.nested.get(node.id);
        // A valid plain expansion holds a level of each instance.
        const below = plain === null ? null : plain.nested.get(node.id)!;
        const at = modes && (rootMode(node, inner.node, modes.get(node.id)) ?? null);
        const level = this.level(document, last, node, inner, above + 1, below, at, unscaled);
        levels.set(node.id, level);
        differs ||= level.differs;
        deep = level.deep;
        if ('failed' in level.expansion) {
          failed = `${node.id}\u0000${level.expansion.failed}`;
          break;
        }
        nested.set(node.id, level.expansion);
      }
    }
    const next: Level = {
      instance,
      source,
      swapped,
      subtrees,
      nested: levels.size === 0 ? NO_NESTED : levels,
      expansion: deepFreeze(
        failed === null
          ? {
              children: source.node.children,
              nodes,
              nested: nested.size === 0 ? NO_NESTED : nested,
              ...(size === null ? {} : { size }),
              ...(source.node === stored.node ? {} : { root: source.node }),
            }
          : { failed },
      ),
      deep,
      generation: generationOf([
        { generation: rootGeneration ?? source.placed?.generation ?? null },
        ...subtrees,
        ...levels.values(),
      ]),
      mode,
      texts,
      differs: differs || placed === null,
    };
    // The same content keeps its levels, as when an instance only moves (V122-X3).
    const levelsBefore = previous === undefined ? undefined : this.measured.get(previous);
    if (
      levelsBefore !== undefined &&
      previous!.source === source &&
      subtrees.every((subtree, i) => subtree === previous!.subtrees[i]) &&
      [...levels].every(([id, level]) => previous!.nested.get(id) === level)
    ) {
      this.measured.set(next, levelsBefore);
    }
    return next;
  }

  /**
   * Whether `level`, of an instance of `stored`, holds the values of the layout keys that the mode
   * `mode` of the component's root gives (V147-X1): the ones it was made from, at every level.
   */
  private shows(
    document: DocumentV8,
    level: Level,
    stored: SourceState,
    mode: string | null,
  ): boolean {
    if (mode === null && level.mode === null) return level.source === stored;
    const { instance, texts, expansion, nested } = level;
    // What stopped it can be a value that its source does not tell: one that leaves no valid source,
    // or one of a nested instance that has no level.
    if ('failed' in expansion) return false;
    if (this.sourceIn(document, stored, mode) !== level.source) return false;
    if (this.textsIn(document, instance, stored, mode, texts) !== texts) return false;
    if (stored.nested.size === 0 && level.swapped.size === 0) return true;
    const modes = mode === null ? null : contentModes(expansion.nodes, mode);
    return [...nested].every(([id, inner]) => {
      const component = this.source(document, inner.instance.symbol)!;
      const at = modes && (rootMode(inner.instance, component.node, modes.get(id)) ?? null);
      return this.shows(document, inner, component, at);
    });
  }

  /**
   * `instance` with the sizes that its text overrides have in the mode `mode` of the root of
   * `source` (V147-X5), itself without a change; `last` where that is the same.
   */
  private textsIn(
    document: DocumentV8,
    instance: InstanceNodeV8,
    source: SourceState,
    mode: string | null,
    last: InstanceNodeV8 | undefined,
  ): InstanceNodeV8 {
    if (mode === null || !source.bound) return instance;
    const nodeAt = nodesIn(source);
    let changed = false;
    const entries = Object.entries(instance.textOverrides).map(([key, override]) => {
      const node = nodeAt(key);
      // As for the component's own values, only a binding that holds counts.
      if (node === undefined || !holdsAtHome(document, node, 'fontSize')) {
        return [key, override] as const;
      }
      const at = sourceModes(source, mode).get(key);
      const runs = followedSizes(override.runs, node, document.variables, at);
      if (runs === override.runs) return [key, override] as const;
      changed = true;
      return [key, { ...override, runs }] as const;
    });
    if (!changed) return instance;
    const next = { ...instance, textOverrides: Object.fromEntries(entries) };
    return last !== undefined && sameJson(next, last) ? last : next;
  }

  /**
   * `source` with the values that the mode `mode` of its root gives its layout keys, laid out as an
   * edit of the component lays it out (V147-X1); itself for null and where nothing differs, null
   * where the result is invalid. The generation must have been read.
   */
  private sourceIn(
    document: DocumentV8,
    source: SourceState,
    mode: string | null,
  ): SourceState | null {
    if (mode === null || !source.bound) return source;
    let current = this.current.get(source);
    const known = current?.get(mode);
    if (known !== undefined && this.holds(known)) return known.state;
    let kept = this.placedSources.get(source);
    if (kept === undefined) {
      kept = new Map<string, PlacedSource>();
      this.placedSources.set(source, kept);
    }
    if (current === undefined) {
      current = new Map<string, PlacedSource>();
      this.current.set(source, current);
    }
    // Read again before it is made only in a reference cycle, which no valid document has.
    current.set(mode, { state: null, values: '', levels: NO_LEVELS, generation: null });
    const placed = this.placedSource(document, source, mode, kept.get(mode));
    kept.set(mode, placed);
    current.set(mode, placed);
    return placed.state;
  }

  /** What `sourceIn` keeps; `last` is returned where it was made from the same. */
  private placedSource(
    document: DocumentV8,
    source: SourceState,
    mode: string,
    last: PlacedSource | undefined,
  ): PlacedSource {
    const { node: symbol } = source;
    const modes = sourceModes(source, mode);
    const writes: LayoutWrites = new Map();
    const objects = source.children.flatMap((child) => child.objects);
    for (const node of [symbol, ...objects]) {
      const at = node === symbol ? mode : modes.get(node.id)!;
      for (const [key, value] of layoutValues(document, node, at, node === symbol)) {
        if (isLayoutValue(value)) addWrite(writes, node.id, key, value);
      }
    }
    // The instances that hug, at the sizes of their components: their content decides the size. And
    // those from which a baseline row is reached, whose line can be another one (V169-X4).
    const tree = { node: nodesIn(source) };
    const standing = (id: string) => reachesBaselineRow(tree, id, () => true);
    const hugging = new Set<string>();
    const levels = new Map<string, Level>();
    // Those that the source, laid out in the mode of its own place, can hold as they are not here:
    // that mode is another one, or they do not show their component's stored values.
    const other = new Set<string>();
    const home = documentModes(document);
    let failed = false;
    for (const node of source.children.flatMap((child) => child.instances)) {
      const inner = source.nested.get(node.symbol);
      if (inner === undefined) continue;
      const hugs = hugsInEffect(node, inner.node);
      const sized = hugs.horizontal || hugs.vertical;
      if (!sized && (autoLayoutOf(inner.node) === null || !standing(node.id))) continue;
      if (sized) hugging.add(node.id);
      const at = rootMode(node, inner.node, modes.get(node.id)) ?? null;
      const level = this.level(document, last?.levels.get(node.id), node, inner, 1, null, at, true);
      levels.set(node.id, level);
      const bound = [inner, ...level.swapped.values()].some((state) => state.bound);
      const elsewhere = bound && rootMode(node, inner.node, home(node.id)) !== at;
      if (elsewhere || level.differs) other.add(node.id);
      failed ||= sized && 'failed' in level.expansion;
    }
    const values = JSON.stringify([[...writes], [...other]]);
    if (
      last?.values === values &&
      this.holds(last) &&
      last.levels.size === levels.size &&
      [...levels].every(([id, level]) => last.levels.get(id) === level)
    ) {
      return last;
    }
    const measuredBelow = generationOf([...levels.values()]);
    const made = { values, levels, generation: measuredBelow };
    if (writes.size === 0 && other.size === 0) {
      return { ...made, state: source };
    }
    if (failed) return { ...made, state: null };
    let measured = false;
    let unmeasured = false;
    const sizeOf = (node: InstanceNodeV8): ContentSize => {
      const size = this.contentSize(node, levels.get(node.id));
      measured ||= size.measured;
      unmeasured ||= size.unmeasured;
      failed ||= size.failed !== null;
      return size;
    };
    const resized = (node: InstanceNodeV8): InstanceNodeV8 => {
      const { width, height } = sizeOf(node);
      if (width === node.frame.width && height === node.frame.height) return node;
      return { ...node, frame: anchoredResize(node.frame, node.rotation, width, height) };
    };
    const draft = new Draft(alone(document, source));
    const nodeOf = (id: string) => draft.node(id) as InstanceNodeV8;
    const sizes: LayoutSizes = {
      wrote: () => {},
      inline: (node) => resized(node).frame,
      shown: watched(
        (node) => {
          const level = levels.get(node.id);
          return level === undefined ? null : this.shownIn(node, level);
        },
        () => (measured = true),
        () => (unmeasured = true),
      ),
      marked: () => new Set([...hugging, ...other]),
      steps: (ids) => [[...ids]],
      measure: (ids) =>
        ids
          .map(nodeOf)
          .filter((node) => resized(node) !== node)
          .map(resized),
      secondSteps: () => [],
      stale: () => [],
    };
    const layout: TextLayouter = (node) => {
      measured = true;
      this.measures += 1;
      return this.measure(node);
    };
    const text = this.text === undefined ? undefined : layout;
    const invalid = draft.layOut(writes, sizes, this.check, text, () => (unmeasured = true));
    const generation = measured ? this.generation : measuredBelow;
    if (invalid !== null || failed) return { ...made, generation, state: null };
    const before = last?.state?.placed === undefined ? undefined : last.state;
    const state = withNodes(source, before, (id) => draft.node(id)!, { unmeasured, generation });
    return { ...made, generation, state };
  }

  /** The states of the sources the overrides and property values of `instance` name (V122-K2). */
  private swapped(
    document: DocumentV8,
    instance: InstanceNodeV8,
  ): ReadonlyMap<string, SourceState> {
    if (instance.overrides === undefined && instance.properties === undefined) return NO_NESTED;
    let out: Map<string, SourceState> | null = null;
    for (const { target, field } of storedReferences(instance)) {
      // The first is the instance's own source.
      const state = field.length === 1 ? null : this.source(document, target);
      if (state !== null) (out ??= new Map()).set(state.node.id, state);
    }
    return out ?? NO_NESTED;
  }

  /**
   * What the content of instance `id` adds below it (V122-X3), with the components and overrides
   * its nested instances show, or null when `id` has no valid expansion. It does not depend on
   * where the instance sits but for the mode of its place, whose opacities count (V138-B-X4), and
   * is kept while nothing it reaches changes. It is read from the plain expansion, as all
   * validity is (V124-L7).
   */
  levels(document: DocumentV8, id: string): ContentLevels | null {
    const entry = this.plain(document, id);
    if (entry?.result.ok !== true) return null;
    const placed = this.inPlace(document, id, entry.result, 'plain');
    return placed === null || placed.expansion === placed.raw
      ? this.levelsOf(document, entry.level)
      : this.placedLevelsOf(document, placed);
  }

  private placedLevelsOf(document: DocumentV8, placed: Placed): ContentLevels {
    const known = this.placedLevels.get(placed.content);
    if (known !== undefined) return known;
    const { nodes } = placed.expansion;
    const levels = contentLevels(
      shownTree(
        document,
        (id) => nodes.get(id),
        ({ id }) => placed.nested.get(id)?.root,
      ),
      placed.root.id,
      (id) => {
        const inner = placed.nested.get(id);
        return inner && this.placedLevelsOf(document, inner);
      },
    );
    this.placedLevels.set(placed.content, levels);
    return levels;
  }

  private levelsOf(document: DocumentV8, level: Level): ContentLevels {
    const known = this.measured.get(level);
    if (known !== undefined) return known;
    const inner = new Map(
      [...level.nested].map(([id, below]) => [id, this.levelsOf(document, below)] as const),
    );
    const { nodes } = level.expansion as Expansion;
    const levels = contentLevels(
      shownTree(document, (id) => nodes.get(id)),
      level.source.node.id,
      (id) => inner.get(id),
    );
    this.measured.set(level, levels);
    return levels;
  }

  /**
   * Whether instance `id` overrides below a nested instance, or reaches an instance that does: its
   * content can then be deeper than the stored components say (V122-X3).
   */
  reaching(document: DocumentV8, id: string): boolean {
    this.use(document);
    const instance = Object.hasOwn(document.nodes, id) ? document.nodes[id]! : undefined;
    if (instance?.type !== 'instance') return false;
    return reachesNested(instance) || this.source(document, instance.symbol)?.reaching === true;
  }

  /**
   * Scene nodes one instance of `symbol` adds in `document` (section 4.1), or 0: its content
   * through nested instances and the components they show, read without expanding any (V122-S4),
   * and with `instance` what that instance's own overrides and effects add. The content's count
   * stops just above the caps.
   */
  count(document: DocumentV8, symbol: string, instance?: InstanceNodeV8): number {
    this.use(document);
    const source = this.source(document, symbol);
    if (instance === undefined) return source?.count ?? 0;
    this.swapped(document, instance);
    return this.instanceCount(document, instance);
  }

  /**
   * What `instance` adds, its sources being in `checked`. Where it reaches no nested instance it
   * is the count of its source; where it does, the nested instances those keys reach are counted as
   * they show, and the others as they are stored. A walk ends above the caps, and below
   * `MAX_TREE_DEPTH` nested instances, which `level` refuses.
   */
  private instanceCount(document: DocumentV8, instance: InstanceNodeV8): number {
    const nodeAt = nodesOf(document);
    let total = 0;
    const visit = (shown: InstanceNodeV8, above: number) => {
      const source = this.checked.get(shown.symbol);
      total += overrideExtra(shown, (id) =>
        source === undefined || id === shown.symbol || source.nodeChild.has(id)
          ? nodeAt(id)
          : undefined,
      );
      if (source === undefined) return;
      if (!reachesNested(shown)) {
        total += source.count;
        return;
      }
      total += source.own;
      const below = mapsBelow(shown);
      for (const { instances } of source.children) {
        for (const nested of instances) {
          if (total > MAX_EXPANDED_NODES_TOTAL) return;
          const { symbol, properties } =
            shownProps(
              boundFields(source.definitions, shown.properties, nested),
              shown.overrides?.[nested.id],
            ) ?? {};
          const maps = below.get(nested.id);
          if (symbol === undefined && properties === undefined && maps === undefined) {
            total += source.parts.get(nested.id)!;
          } else if (above < MAX_TREE_DEPTH) {
            const props = {
              ...(symbol === undefined ? {} : { symbol }),
              ...(properties === undefined ? {} : { properties }),
            };
            visit(foldInto(nested, props, maps, nodeAt), above + 1);
          }
        }
      }
    };
    visit(instance, 0);
    return total;
  }

  /** Starts a new document: drops the entries of nodes it no longer holds. */
  private use(document: DocumentV8): void {
    if (document === this.document) return;
    this.document = document;
    this.checked = new Map();
    this.current = new Map();
    const holds = (id: string, type: NodeV8['type']) =>
      Object.hasOwn(document.nodes, id) && document.nodes[id]!.type === type;
    for (const entries of [this.entries, this.placedEntries]) {
      for (const id of entries.keys()) if (!holds(id, 'instance')) entries.delete(id);
    }
    for (const id of this.sizings.keys()) {
      const node = Object.hasOwn(document.nodes, id) ? document.nodes[id]! : undefined;
      const hugs = node?.type === 'instance' && Object.values(layoutSizingOf(node)).includes('hug');
      if (!hugs) this.sizings.delete(id);
    }
    for (const placed of Object.values(this.placed)) {
      for (const id of placed.keys()) if (!holds(id, 'instance')) placed.delete(id);
    }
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
          for (const { target } of instances.flatMap(storedReferences)) {
            if (this.checked.has(target) || open.has(target) || symbolAt(target) === null) continue;
            stack.push(target);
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
            referring: objects.filter(
              (object) => 'propertyRefs' in object && object.propertyRefs !== undefined,
            ),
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
      for (const { target } of instances.flatMap(storedReferences)) {
        const inner = this.checked.get(target);
        if (inner !== undefined) nested.set(target, inner);
      }
    }
    const definitions = definitionsOf(nodesOf(document), node.id);
    const previous = this.sources.get(node.id);
    if (
      previous !== undefined &&
      previous.node === node &&
      (previous.definitions === definitions ||
        JSON.stringify(previous.definitions) === JSON.stringify(definitions)) &&
      children.every((child, i) => child === previous.children[i]) &&
      nested.size === previous.nested.size &&
      [...nested].every(([symbol, inner]) => previous.nested.get(symbol) === inner)
    ) {
      return previous;
    }
    const nodeChild = new Map<string, ChildState>();
    // The instance's outer and content nodes, and its background and border when present.
    let own = frameSceneCount(node.fills, nodeStrokes(node), node.effects);
    let count = 0;
    const parts = new Map<string, number>();
    let reaching = [...nested.values()].some((inner) => inner.reaching);
    const bound =
      [...nested.values()].some((inner) => inner.bound) ||
      [node, ...children.flatMap((child) => child.objects)].some(bindsLayout);
    for (const child of children) {
      for (const object of child.objects) nodeChild.set(object.id, child);
      own += child.count;
      for (const instance of child.instances) {
        const part = this.instanceCount(document, instance);
        parts.set(instance.id, part);
        count += part;
        if (reachesNested(instance)) reaching = true;
      }
    }
    const state: SourceState = {
      node,
      definitions,
      children,
      nodeChild,
      nested: nested.size === 0 ? NO_NESTED : nested,
      own,
      parts,
      reaching,
      bound,
      count: Math.min(own + count, MAX_EXPANDED_NODES_TOTAL + 1),
    };
    this.sources.set(node.id, state);
    return state;
  }
}

/** A document of the nodes of `source` alone and of the components its instances show. */
function alone(document: DocumentV8, source: SourceState): DocumentV8 {
  const { node: symbol, children, nested } = source;
  const nodes = [
    ...[...nested.values()].map(({ node }) => node),
    symbol,
    ...children.flatMap((child) => child.objects),
  ];
  const { variables } = document;
  return {
    schemaVersion: 8,
    id: document.id,
    ...(variables === undefined ? {} : { variables }),
    pages: [{ id: symbol.parent, name: '', children: [symbol.id] }],
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
  };
}

/**
 * `source` with the nodes that `nodeAt` gives (V147-X1). The nodes of `source`, and of `last`, an
 * earlier such state, are kept where they are equal, and so are their subtrees.
 */
function withNodes(
  source: SourceState,
  last: SourceState | undefined,
  nodeAt: (id: string) => NodeV8,
  placed: SourceState['placed'],
): SourceState {
  const kept = <T extends NodeV8>(stored: T, before: NodeV8 | undefined): T => {
    const now = nodeAt(stored.id);
    if (now === stored || sameJson(now, stored)) return stored;
    return (before !== undefined && sameJson(now, before) ? before : deepFreeze(now)) as T;
  };
  const children = source.children.map((child, index): ChildState => {
    const before = last?.children[index];
    const objects = child.objects.map((node, i) => kept(node, before?.objects[i]));
    if (sameObjects(objects, child.objects)) return child;
    if (before !== undefined && sameObjects(objects, before.objects)) return before;
    return {
      ...child,
      objects,
      instances: objects.filter((node) => node.type === 'instance'),
      referring: objects.filter(
        (node) => 'propertyRefs' in node && node.propertyRefs !== undefined,
      ),
    };
  });
  const node = kept(source.node, last?.node);
  if (node === source.node && children.every((child, i) => child === source.children[i])) {
    return source;
  }
  const nodeChild = new Map(
    children.flatMap((child) => child.objects.map(({ id }) => [id, child] as const)),
  );
  return { ...source, node, children, nodeChild, ...(placed === undefined ? {} : { placed }) };
}

/**
 * The overrides of `instance`, and the fields its property values set (V122-P4), grouped by the
 * source child that holds each overridden node.
 */
function overridesByChild(
  instance: InstanceNodeV8,
  source: SourceState,
  nodeAt: NodeAt,
): Map<ChildState, [string, ChildOverride][]> {
  type Mutable = { -readonly [K in keyof ChildOverride]: ChildOverride[K] };
  const merged = new Map<string, Mutable>();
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
  for (const [key, maps] of mapsBelow(instance)) entry(key).below = maps;
  if (instance.properties !== undefined) {
    for (const node of source.children.flatMap(({ referring }) => referring)) {
      const bound = boundFields(source.definitions, instance.properties, node);
      if (bound === null) continue;
      const override = entry(node.id);
      // V122-P4: an override of the same field wins.
      if (bound.text !== undefined) override.text ??= bound.text;
      override.props = shownProps(bound, override.props)!;
    }
  }
  const out = new Map<ChildState, [string, ChildOverride][]>();
  for (const key of [...merged.keys()].sort()) {
    // A valid document has no key outside its source (M7-T3); any other key is ignored, and the
    // source's own key is read by `sourceAppearance`.
    const child = source.nodeChild.get(key);
    // Below a nested instance a key that fits nothing is ignored too (V122-K3): `mapsBelow` gives
    // no path, and `applyOverride` reads only the fields its node takes.
    if (child === undefined) continue;
    let list = out.get(child);
    if (list === undefined) out.set(child, (list = []));
    const override = merged.get(key)!;
    const node = nodeAt(key);
    if (node?.type === 'instance' && override.props?.symbol !== undefined) {
      override.sources = [node.symbol, override.props.symbol].flatMap((symbol) => {
        const component = nodeAt(symbol);
        if (component === undefined) return [];
        const { width, height } = component.frame;
        const hugs = autoLayoutOf(component) !== null && layoutSizingOf(component);
        return [width, height, hugs];
      });
    }
    list.push([key, override]);
  }
  return out;
}

/**
 * `instance` with `size`, at least 1 (V125-X3), on the axes of `hugs`, its top left corner kept;
 * the same object where it has that size, and null where the model refuses it.
 */
function withSize(instance: InstanceNodeV8, hugs: Hugs, size: Size): InstanceNodeV8 | null {
  const { frame, rotation } = instance;
  const width = hugs.horizontal ? Math.max(1, size.width) : frame.width;
  const height = hugs.vertical ? Math.max(1, size.height) : frame.height;
  if (width === frame.width && height === frame.height) return instance;
  const result = validateNode({
    ...instance,
    frame: anchoredResize(frame, rotation, width, height),
  });
  return result.ok ? (deepFreeze(result.node) as InstanceNodeV8) : null;
}

/**
 * `result`, of `instance` or of a nested instance, in the modes of the place mode `place`
 * (V138-B-X1, X2, X6). Objects of `previous` are kept where they are equal, so that a reader that
 * compares by identity sees only what changed.
 */
function placedExpansion(
  document: DocumentV8,
  variables: VariableSet,
  instance: InstanceNodeV8,
  place: string | undefined,
  result: Extract<ExpansionResult, { ok: true }>,
  previous: Placed | undefined,
): Placed {
  const raw = result.expansion;
  // A valid expansion has a component; with values of layout keys it holds its own (V147-X1).
  const source = raw.root ?? (document.nodes[instance.symbol] as SymbolNodeV8);
  const mode = rootMode(instance, source, place);
  if (previous?.raw === raw && previous.variables === variables && previous.mode === mode) {
    return previous;
  }
  const kept = <T extends NodeV8>(node: T, stored: T, last: T | undefined): T =>
    node !== stored && last !== undefined && sameJson(node, last) ? last : node;
  const root = kept(shownNode(source, variables, mode), source, previous?.root);
  const modes = contentModes(raw.nodes, mode);
  const nodes = new Map<string, NodeV8>();
  const nested = new Map<string, Placed>();
  let stored = root === source;
  let sameContent = previous?.expansion.nodes.size === raw.nodes.size;
  let sameNested = true;
  for (const [id, node] of raw.nodes) {
    let shown = node;
    if (node.bindings !== undefined) {
      const at = modes.get(id);
      const words = own(instance.textOverrides, id);
      if (node.type === 'text' && words !== undefined) {
        const runs = followedRuns(node.runs, node, variables, at);
        // Its opacity can be bound too; its words' colour is settled by B-X6 alone.
        const { text: _text, ...bindings } = node.bindings;
        void _text;
        const rest = shownNode({ ...node, bindings }, variables, at, own(instance.overrides, id));
        const { opacity } = rest;
        if (runs !== node.runs || opacity !== node.opacity) {
          shown = deepFreeze({ ...node, opacity, runs });
        }
      } else shown = shownNode(node, variables, at, own(instance.overrides, id));
      shown = kept(shown, node, previous?.expansion.nodes.get(id));
    }
    nodes.set(id, shown);
    if (shown !== node) stored = false;
    if (shown !== previous?.expansion.nodes.get(id)) sameContent = false;
    const inner = raw.nested.get(id);
    if (inner === undefined) continue;
    const last = previous?.nested.get(id);
    const below = placedExpansion(
      document,
      variables,
      node as InstanceNodeV8,
      modes.get(id),
      { ok: true, expansion: inner },
      last,
    );
    nested.set(id, below);
    if (below.expansion !== inner) stored = false;
    if (below.expansion !== last?.expansion) sameNested = false;
    if (below.content !== last?.content || below.root !== last.root) sameContent = false;
  }
  let expansion = raw;
  if (!stored) {
    const unchanged = previous?.raw === raw && sameContent && sameNested && root === previous.root;
    expansion = unchanged
      ? previous.expansion
      : deepFreeze({
          ...raw,
          nodes,
          nested:
            nested.size === 0
              ? NO_NESTED
              : new Map([...nested].map(([id, below]) => [id, below.expansion])),
          ...(root === source ? {} : { root }),
        });
  }
  return {
    raw,
    variables,
    mode,
    expansion,
    result:
      expansion === raw
        ? result
        : expansion === previous?.expansion
          ? previous.result
          : deepFreeze({ ok: true, expansion }),
    root,
    nested,
    content: sameContent ? previous!.content : {},
  };
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function own<T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}

/** The result of instance `id` for `level`. */
function resultOf({ expansion }: Level, id: string): ExpansionResult {
  return deepFreeze(
    'failed' in expansion
      ? { ok: false, code: 'editor.invalid-expansion', path: nodePath(id), node: expansion.failed }
      : { ok: true, expansion },
  );
}

/** The generation that `parts` hold for together: every one in a run was made in the same one. */
function generationOf(parts: readonly Readonly<{ generation: number | null }>[]): number | null {
  return parts.find(({ generation }) => generation !== null)?.generation ?? null;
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

const modeAt = ({ nodes }: DocumentV8, id: string): string | undefined =>
  Object.hasOwn(nodes, id) ? ownMode(nodes[id]) : undefined;

/** Documents found to hold a node with a variable mode or none, as `WITHOUT_INSTANCES`. */
const HOLDING_MODES = new WeakMap<DocumentV8, boolean>();

/** Whether a node of `document` sets a variable mode (V138-B-S1); `change` as for `hasInstance`. */
function holdsModes(document: DocumentV8, change?: DocumentChange): boolean {
  if (document.variables === undefined) return false;
  let found = HOLDING_MODES.get(document);
  if (found === undefined) {
    const base = change === undefined ? undefined : HOLDING_MODES.get(change.base);
    const touched = base === undefined ? [] : [...change!.touched];
    // A base with modes still has them while no node lost its own.
    const kept =
      base === true &&
      touched.every((id) => modeAt(change!.base, id) === undefined || modeAt(document, id));
    const ids = base === false ? touched : Object.keys(document.nodes);
    found = kept || ids.some((id) => modeAt(document, id) !== undefined);
    HOLDING_MODES.set(document, found);
  }
  return found;
}

/**
 * V138-B-X3: the instances of `document` that can show other variable values than in `base`
 * although neither they nor a component they reach changed: every one when the variables changed,
 * else those whose effective mode did. A superset; `touched` are the nodes that differ.
 */
export function modeChanges(
  document: DocumentV8,
  base: DocumentV8,
  touched: readonly string[],
): string[] {
  if (document === base) return [];
  if (document.variables === undefined && base.variables === undefined) return [];
  const change = { base, touched };
  if (!hasInstance(document, change)) return [];
  const all = document.variables !== base.variables;
  if (!all) {
    if (!holdsModes(base) && !holdsModes(document, change)) return [];
    // An effective mode changes only by a key or a move; a new instance is touched itself.
    const moved = (id: string) =>
      Object.hasOwn(document.nodes, id) &&
      Object.hasOwn(base.nodes, id) &&
      (document.nodes[id]!.parent !== base.nodes[id]!.parent ||
        modeAt(document, id) !== modeAt(base, id));
    if (!touched.some(moved)) return [];
  }
  const [now, before] = [documentModes(document), documentModes(base)];
  return Object.keys(document.nodes).filter(
    (id) => document.nodes[id]!.type === 'instance' && (all || now(id) !== before(id)),
  );
}

/**
 * A cache for one command or check of a caller that has none of the editor's: it measures with
 * `layout`, the editor's text layout when it has one, and lives in one text layout generation
 * (V124-L6).
 */
export function commandExpansions(
  check: CustomCheck,
  layout: TextLayouter | undefined,
): ExpansionCache {
  return new ExpansionCache(
    check,
    layout === undefined ? undefined : { layout, generation: () => 0 },
  );
}

/**
 * The expansion of instance `id` (M7-X1, M7-X2), null when `id` is not an instance of a source in
 * `document`: a function of the document and, with `layout`, of what that measures (V124-L6).
 * `check` is the extension check of custom nodes (M7-X3).
 */
export function expandInstance(
  document: DocumentV8,
  id: string,
  check: CustomCheck = PASS,
  layout?: TextLayouter,
): ExpansionResult | null {
  return commandExpansions(check, layout).expand(document, id);
}

/**
 * The expansion rules of a finished document, in the section 5.5 order: every expansion's
 * validity (`editor.invalid-expansion`, M7-X3), then the caps (`editor.expansion-limit`, section
 * 4.1), each naming the first failing instance in `pages` order, then page-tree pre-order.
 * Validity is checked for the instances before the one that crosses a cap, which is not expanded
 * (V122-S4), so the work stays bounded by the caps; the cache makes an unchanged instance's check
 * one lookup. The clip and tree depth through an expansion are checked before this: per command
 * for the instances a change can deepen (section 5.3, `success` in `edit-support.ts`), and on
 * load for the whole document. Null when the document passes. `change` is optional and never changes the answer.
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
  const crossing = cache.capCrossing(document, pages);
  const end = crossing?.index ?? instances.length;
  // V138-B-X4: with a variable mode, what an instance shows and where it sits both count, so that
  // no smaller set of instances is safe.
  const modes = holdsModes(document, change);
  for (let i = 0; i < end; i += 1) {
    const result = cache.validity(document, instances[i]!);
    if (result !== null && !result.ok) return fail(result.code, result.path);
    // V122-X3: only a component or look shown through an override can pass the limits here.
    if (!modes && !cache.reaching(document, instances[i]!)) continue;
    const deep = expansionDepthFailure(document, cache, [instances[i]!]);
    if (deep !== null) return deep;
  }
  return crossing === null ? null : fail('editor.expansion-limit', nodePath(crossing.id));
}

/**
 * The first of `instances` whose content passes the tree depth, the clip depth or the isolation
 * limit where the instance sits (V122-X3), as an invalid expansion, or null. The levels come from
 * the cache and the comparison is made here, since an instance can move without its content
 * changing. For stored `symbol` fields V122-S3 answers the same limits first, with its own codes.
 */
export function expansionDepthFailure(
  document: DocumentV8,
  cache: ExpansionCache,
  instances: Iterable<string>,
): Failure | null {
  const tree = shownTree(document, undefined, (node) => shownRoot(document, node));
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
