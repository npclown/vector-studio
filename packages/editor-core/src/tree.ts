import {
  MAX_TREE_DEPTH,
  isBooleanSource,
  storedReferences,
  type BooleanNode,
  type ContainerNodeV8,
  type DocumentV8,
  type Fill,
  type FrameNodeV8,
  type GroupNodeV8,
  type InstanceNodeV8,
  type NodeV8,
  type PageV2,
  type SectionNode,
  type SymbolNodeV8,
  type SymbolSetNode,
} from '@vector-studio/model';
import { fillDraws, leafSceneCount } from './fills.js';
import { spreadLevels } from './shadow-spread.js';
import { IDENTITY, localTransform, multiply, type Matrix } from './geometry.js';

// Tree queries over a v2 document (M1 contract, M1-S3). The model bounds the tree depth by 256,
// so every walk up the parent chain is bounded.

/** Read access to a document tree, shared by documents and the edit draft. */
export interface TreeView {
  node(id: string): NodeV8 | undefined;
  page(id: string): PageV2 | undefined;
  /** The fills an instance draws on its background, where they are not its source's (V122-X3). */
  shownFills?(instance: InstanceNodeV8): readonly Fill[] | undefined;
  /**
   * The component of `instance` as it shows the root, where the view knows it (V138-B-X2); else
   * the opacity it gives the instance is the stored one.
   */
  shownSource?(instance: InstanceNodeV8): NodeV8 | undefined;
}

export function documentTree(document: DocumentV8): TreeView {
  return {
    node: (id) => (Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined),
    page: (id) => document.pages.find((page) => page.id === id),
  };
}

/**
 * A node with children: a group, mask group, boolean, frame, symbol, symbol set or section. A symbol
 * is a container as a frame is (M7 contract, section 1.2), and so is a set (V-37 contract, section
 * 2.1). A section (V174-S1) is neither a group nor frame-like.
 */
export function isContainer(node: NodeV8 | undefined): node is ContainerNodeV8 {
  return (
    node !== undefined &&
    (node.type === 'group' ||
      node.type === 'maskGroup' ||
      node.type === 'boolean' ||
      node.type === 'frame' ||
      node.type === 'symbol' ||
      node.type === 'symbolSet' ||
      node.type === 'section')
  );
}

/**
 * A `frame`, a `symbol` or a `symbolSet`: the containers the frame rules apply to (M7 contract,
 * section 1.2; V-37 contract, section 2.1): constraints when resized, the mapping inside a
 * resized group, the top-level artboard target.
 */
export function isFrameLike(
  node: NodeV8 | undefined,
): node is FrameNodeV8 | SymbolNodeV8 | SymbolSetNode {
  return node?.type === 'frame' || node?.type === 'symbol' || node?.type === 'symbolSet';
}

export function isSection(node: NodeV8 | undefined): node is SectionNode {
  return node?.type === 'section';
}

/** V-174: whether `owner` is a ground, a page or a section: where a section may sit (V174-S2). */
export function isGround(tree: TreeView, owner: string): boolean {
  return tree.page(owner) !== undefined || isSection(tree.node(owner));
}

/** V-174: `owner`, or the nearest ground above it. */
export function groundAt(tree: TreeView, owner: string): string {
  let id = owner;
  for (let node = tree.node(id); node !== undefined && !isSection(node); node = tree.node(id)) {
    id = node.parent;
  }
  return id;
}

/**
 * V174-T1: whether `node` is a top frame, a frame, component or component set whose parent is a
 * ground, which acts as an artboard (M7 contract, section 1.2).
 */
export function isTopFrame(
  tree: TreeView,
  node: NodeV8 | undefined,
): node is FrameNodeV8 | SymbolNodeV8 | SymbolSetNode {
  return isFrameLike(node) && isGround(tree, node.parent);
}

/** A `group`, `maskGroup` or `boolean` (V129-S2): the containers that refit to their children. */
export function isGroup(node: NodeV8 | undefined): node is GroupNodeV8 | BooleanNode {
  return node?.type === 'group' || node?.type === 'maskGroup' || node?.type === 'boolean';
}

/**
 * V175-N1: whether a boolean is among the ancestors of `id`, at any depth: that boolean draws in
 * its place.
 */
export function inBoolean(tree: Pick<TreeView, 'node'>, id: string): boolean {
  let node = tree.node(id);
  for (let guard = 0; node !== undefined && guard <= MAX_TREE_DEPTH + 1; guard += 1) {
    node = tree.node(node.parent);
    if (node?.type === 'boolean') return true;
  }
  return false;
}

/** V175-E2: whether a child of `owner`, a page or a container, is in a boolean. */
export function holdsSources(tree: Pick<TreeView, 'node'>, owner: string): boolean {
  return tree.node(owner)?.type === 'boolean' || inBoolean(tree, owner);
}

/**
 * V175-E2: the first node of the subtree of `root` that cannot lie in a boolean, in pre-order, or
 * undefined.
 */
export function unfitSource(tree: TreeView, root: string): string | undefined {
  return subtree(tree, root).find((id) => !isBooleanSource(tree.node(id)!.type));
}

/**
 * V129-E5, V175-E3: `owner`, or its nearest ancestor that is no boolean and in none: where a node
 * goes when the editor chooses its parent.
 */
export function outsideBooleans(tree: TreeView, owner: string): string {
  let id = owner;
  while (holdsSources(tree, id)) id = tree.node(id)!.parent;
  return id;
}

/**
 * V129-S5: a container whose content can sit on clip and isolation levels. A boolean draws as a
 * path does, and its sources count nothing.
 */
function hasLevels(node: NodeV8): node is Exclude<ContainerNodeV8, BooleanNode> {
  return isContainer(node) && node.type !== 'boolean';
}

/**
 * The scope in which `id` is a selection target: its nearest container ancestor, or null when that
 * is the page, a section or a top frame, whose children are targets at the page already (M7 contract,
 * section 1.2; V174-E1, T1).
 */
export function scopeAbove(tree: TreeView, id: string): string | null {
  const up = ancestors(tree, id).find((node) => !isSection(node) && !isTopFrame(tree, node));
  return up?.id ?? null;
}

/** Container ancestors of `id`, innermost first. */
export function ancestors(tree: TreeView, id: string): ContainerNodeV8[] {
  const chain: ContainerNodeV8[] = [];
  let parent = tree.node(id)?.parent;
  for (let guard = 0; parent !== undefined && guard <= MAX_TREE_DEPTH + 1; guard += 1) {
    const node = tree.node(parent);
    if (!isContainer(node)) break;
    chain.push(node);
    parent = node.parent;
  }
  return chain;
}

/** The page that holds `id`, or undefined. */
export function pageOf(tree: TreeView, id: string): string | undefined {
  const node = tree.node(id);
  if (node === undefined) return undefined;
  const chain = ancestors(tree, id);
  const top = chain.length === 0 ? node : chain[chain.length - 1]!;
  return tree.page(top.parent) === undefined ? undefined : top.parent;
}

export function isAncestor(tree: TreeView, ancestor: string, id: string): boolean {
  return ancestors(tree, id).some((node) => node.id === ancestor);
}

/**
 * The local-to-page transform of an owner's space (a page: identity; a container: its chain of
 * transforms) and the sum of the chain's rotations.
 */
export function spaceOf(tree: TreeView, owner: string): { matrix: Matrix; rotation: number } {
  const node = tree.node(owner);
  if (!isContainer(node)) return { matrix: IDENTITY, rotation: 0 };
  const chain = [node, ...ancestors(tree, owner)].reverse();
  let matrix = IDENTITY;
  let rotation = 0;
  for (const container of chain) {
    matrix = multiply(matrix, localTransform(container.frame, container.rotation));
    rotation += container.rotation;
  }
  return { matrix, rotation };
}

/** The children of a page or container, or an empty list for a leaf or unknown ID. */
export function childrenOf(tree: TreeView, owner: string): readonly string[] {
  const page = tree.page(owner);
  if (page !== undefined) return page.children;
  const node = tree.node(owner);
  return isContainer(node) ? node.children : [];
}

/** `id` and its descendants in document pre-order. */
export function subtree(tree: TreeView, id: string): string[] {
  const out: string[] = [];
  const stack = [id];
  while (stack.length > 0) {
    const next = stack.pop()!;
    out.push(next);
    const children = childrenOf(tree, next);
    for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]!);
  }
  return out;
}

/** Number of container ancestors (the M1-S3 tree depth). */
export function treeDepth(tree: TreeView, id: string): number {
  return ancestors(tree, id).length;
}

/**
 * Whether a container adds a clip level: a `frame`, a `maskGroup` (section 4.3), or a `symbol` or
 * `symbolSet`, which clip as a frame (M7 contract, section 1.2; V-37 contract, section 2.1).
 */
export function clipsChildren(node: NodeV8 | undefined): boolean {
  return isFrameLike(node) || node?.type === 'maskGroup';
}

/**
 * V84-S1: whether a frame or symbol shows its content outside its box. It still counts as a clip
 * level (V84-S3), so opening or closing a frame never changes the depth rule.
 */
export function isOpen(node: NodeV8 | undefined): boolean {
  return (node?.type === 'frame' || node?.type === 'symbol') && node.clipContent === false;
}

/** Clip levels above a node: one per `frame`, `maskGroup` or `symbol` ancestor (section 4.3). */
export function clipDepth(tree: TreeView, id: string): number {
  return ancestors(tree, id).filter(clipsChildren).length;
}

/** Deepest clip level a frame or mask group may sit at, and a node may sit at. */
const MAX_CLIP_CONTAINER_DEPTH = 31;
const MAX_CLIP_DEPTH = 32;

/**
 * `measure` once per source within one check, a source after the sources its instances name
 * (V122-S3): `inner` gives the value of a nested instance's source. It walks without recursion,
 * so a long chain of components is safe, and ends on a reference cycle, which V122-S2 reports: a
 * reference back into a source being measured reads `empty`.
 */
export function sourceMemo<T>(
  measure: (source: string, inner: (instance: InstanceNodeV8) => T) => T,
  empty: T,
): (source: string) => T {
  const memo = new Map<string, T>();
  return (source) => {
    const open = new Set<string>();
    const stack = [source];
    while (stack.length > 0) {
      const next = stack[stack.length - 1]!;
      if (memo.has(next)) {
        stack.pop();
        continue;
      }
      open.add(next);
      const before = stack.length;
      const value = measure(next, ({ symbol: id }) => {
        const known = memo.get(id);
        if (known !== undefined) return known;
        if (!open.has(id)) stack.push(id);
        return empty;
      });
      // With a source still to measure, `next` is measured again after it.
      if (stack.length === before) memo.set(next, value);
    }
    return memo.get(source)!;
  };
}

/**
 * The clip levels the frames, mask groups, symbols and nested instances strictly between a source
 * and its descendants add, the content of nested instances included (M7 contract, M7-S5;
 * V122-S3): the most below any descendant (`node`) and below any descendant that clips
 * (`container`); -1 when there is none.
 */
export type SourceClipLevels = Readonly<{ node: number; container: number }>;

const NO_CLIP_LEVELS: SourceClipLevels = { node: -1, container: -1 };

export function sourceClipLevels(tree: TreeView, source: string): SourceClipLevels {
  return clipLevelsMemo(tree)(source);
}

function measureClipLevels(
  tree: TreeView,
  source: string,
  inner: (instance: InstanceNodeV8) => SourceClipLevels,
): SourceClipLevels {
  let node = -1;
  let container = -1;
  const stack: [string, number][] = childrenOf(tree, source).map((id) => [id, 0]);
  while (stack.length > 0) {
    const [id, level] = stack.pop()!;
    const entry = tree.node(id);
    if (entry === undefined) continue;
    const clips = clipsChildren(entry);
    // V109-R5b: a rectangle's or ellipse's inner shadow path sits one clip level down.
    const own = level + (spreadLevels((key) => tree.node(key), entry).inner ? 1 : 0);
    if (own > node) node = own;
    // A nested instance projects as a frame, with its content one level below it (V122-S3).
    if ((clips || entry.type === 'instance') && level > container) container = level;
    if (entry.type === 'instance') {
      const levels = inner(entry);
      if (levels.node >= 0) node = Math.max(node, level + 1 + levels.node);
      if (levels.container >= 0) container = Math.max(container, level + 1 + levels.container);
    }
    if (hasLevels(entry)) {
      for (const child of entry.children) stack.push([child, clips ? level + 1 : level]);
    }
  }
  return { node, container };
}

/**
 * Whether an instance at clip depth `depth` breaks the clip-depth rule through its expansion
 * (M7-S5): it projects as a frame, so it may sit at 31 at most, and an expanded node sits at the
 * instance's depth plus one plus its source clip levels.
 */
export function instanceClipBreaks(depth: number, levels: SourceClipLevels): boolean {
  return (
    depth > MAX_CLIP_CONTAINER_DEPTH ||
    depth + 1 + levels.node > MAX_CLIP_DEPTH ||
    depth + 1 + levels.container > MAX_CLIP_CONTAINER_DEPTH
  );
}

/** `sourceClipLevels` once per source within one check. */
function clipLevelsMemo(tree: TreeView): (source: string) => SourceClipLevels {
  return sourceMemo((source, inner) => measureClipLevels(tree, source, inner), NO_CLIP_LEVELS);
}

/**
 * The first node of the subtrees of `roots` (pre-order) that breaks the clip-depth rule: a frame
 * or mask group at clip depth 32 or more, or a node at 33 or more (a frame's background sits at
 * the frame's depth plus one, so a frame at 31 is the deepest), or an instance whose expansion
 * breaks it (M7-S5); with `instances` false the instances are left to `instanceClipViolation`
 * (the command checks of section 5.3). Null when all fit.
 */
export function clipDepthViolation(
  tree: TreeView,
  roots: readonly string[],
  instances = true,
): string | null {
  const levelsOf = clipLevelsMemo(tree);
  for (const root of roots) {
    // V129-S5: a node in a boolean counts nothing.
    if (inBoolean(tree, root)) continue;
    const stack: [string, number][] = [[root, clipDepth(tree, root)]];
    while (stack.length > 0) {
      const [id, depth] = stack.pop()!;
      const node = tree.node(id);
      if (node === undefined) continue;
      const clips = clipsChildren(node);
      // V109-R5b: a rectangle's or ellipse's inner shadow path sits one clip level down.
      const own = depth + (spreadLevels((key) => tree.node(key), node).inner ? 1 : 0);
      if (own > MAX_CLIP_DEPTH || (clips && depth > MAX_CLIP_CONTAINER_DEPTH)) return id;
      if (
        instances &&
        node.type === 'instance' &&
        instanceClipBreaks(depth, levelsOf(node.symbol))
      ) {
        return id;
      }
      if (hasLevels(node)) {
        const next = clips ? depth + 1 : depth;
        for (let i = node.children.length - 1; i >= 0; i -= 1)
          stack.push([node.children[i]!, next]);
      }
    }
  }
  return null;
}

/**
 * The first instance of `instances` whose expansion breaks the clip-depth rule (M7-S5), or null:
 * the check every command runs over the instances of each source it may change (section 5.3).
 */
export function instanceClipViolation(tree: TreeView, instances: readonly string[]): string | null {
  const levelsOf = clipLevelsMemo(tree);
  for (const id of instances) {
    const node = tree.node(id);
    if (node?.type !== 'instance') continue;
    if (instanceClipBreaks(clipDepth(tree, id), levelsOf(node.symbol))) return id;
  }
  return null;
}

/**
 * V109-R5b: the nodes a change from `base` to `document` gives the clip level of an inner shadow
 * with spread (`roots`), and the instances that reach a source that holds one (`instances`): what
 * the clip-depth checks of a command visit besides the subtrees whose ancestry changed.
 */
export function spreadClipChange(
  base: DocumentV8,
  document: DocumentV8,
  touched: Iterable<string>,
): Readonly<{ roots: readonly string[]; instances: readonly string[] }> {
  const tree = documentTree(document);
  const at = (id: string) => (Object.hasOwn(base.nodes, id) ? base.nodes[id] : undefined);
  const roots: string[] = [];
  const sources = new Set<string>();
  for (const id of touched) {
    const node = tree.node(id);
    if (node === undefined || !spreadLevels((key) => tree.node(key), node).inner) continue;
    const before = at(id);
    if (before !== undefined && spreadLevels(at, before).inner) continue;
    roots.push(id);
    const source = ancestors(tree, id).find((entry) => entry.type === 'symbol');
    if (source !== undefined) sources.add(source.id);
  }
  return { roots, instances: [...instancesReaching(document, sources)] };
}

/**
 * The instances of `document` whose content reaches one of `sources`, in one or several steps
 * (V122-S3, X5): the instances that store a reference to those sources, those to the sources that
 * hold these, and so on. In
 * node map order.
 */
export function instancesReaching(document: DocumentV8, sources: Iterable<string>): Set<string> {
  const reached = new Set(sources);
  if (reached.size === 0) return new Set();
  const tree = documentTree(document);
  const instances: string[] = [];
  const bySource = new Map<string, string[]>();
  for (const id in document.nodes) {
    if (!Object.hasOwn(document.nodes, id)) continue;
    const node = document.nodes[id]!;
    if (node.type !== 'instance') continue;
    instances.push(id);
    for (const { target } of storedReferences(node)) {
      const list = bySource.get(target);
      if (list === undefined) bySource.set(target, [id]);
      else list.push(id);
    }
  }
  // A source added during the walk is visited by it.
  for (const source of reached) {
    for (const id of bySource.get(source) ?? []) {
      const holder = ancestors(tree, id).find((node) => node.type === 'symbol');
      if (holder !== undefined) reached.add(holder.id);
    }
  }
  return new Set(
    instances.filter((id) => {
      const node = tree.node(id);
      return (
        node?.type === 'instance' &&
        storedReferences(node).some(({ target }) => reached.has(target))
      );
    }),
  );
}

/** The first node of the subtrees of `roots` (pre-order) deeper than the M1-S3 bound, or null. */
export function treeDepthViolation(tree: TreeView, roots: readonly string[]): string | null {
  for (const root of roots) {
    const stack: [string, number][] = [[root, treeDepth(tree, root)]];
    while (stack.length > 0) {
      const [id, depth] = stack.pop()!;
      const node = tree.node(id);
      if (node === undefined) continue;
      if (depth > MAX_TREE_DEPTH) return id;
      if (isContainer(node)) {
        for (let i = node.children.length - 1; i >= 0; i -= 1) {
          stack.push([node.children[i]!, depth + 1]);
        }
      }
    }
  }
  return null;
}

/**
 * The first node of a document that breaks the clip-depth rule, in page and pre-order, an
 * instance whose expansion breaks it included (M7-S5).
 */
export function documentClipViolation(document: DocumentV8): string | null {
  const tree = documentTree(document);
  for (const page of document.pages) {
    const found = clipDepthViolation(tree, page.children);
    if (found !== null) return found;
  }
  return null;
}

// The isolation count (MVP M4 contract, section 4.3, M4-Q8 (a)): a node's proper ancestors that
// are containers or instances with opacity below 1, hidden ones and opacity 0 included, counted
// through expansions as M7-S5 counts clip levels.

/** Isolation levels a node may sit at; a frame unit below opacity 1 one fewer (section 4.3). */
const MAX_ISOLATION_COUNT = 32;
const MAX_ISOLATED_UNIT_COUNT = 31;

/**
 * A node's effective opacity (M4-P6, M4-Q15 (a)): an instance's opacity times its source's, any
 * other node's own opacity. An instance whose source is missing takes its own. Only the view of an
 * expansion knows the source's opacity where the instance sits (V138-B-X2).
 */
export function effectiveOpacity(tree: TreeView, node: NodeV8): number {
  if (node.type !== 'instance') return node.opacity;
  const source = tree.shownSource?.(node) ?? tree.node(node.symbol);
  return source?.type === 'symbol' ? node.opacity * source.opacity : node.opacity;
}

/** The effects a node draws: an instance's own when it has any, else its source's (E41-S10). */
function drawnEffects(tree: TreeView, node: NodeV8): NodeV8['effects'] {
  if (node.type !== 'instance' || node.effects.length > 0) return node.effects;
  const source = tree.node(node.symbol);
  return source?.type === 'symbol' ? source.effects : node.effects;
}

/** Whether a drawing fill of `node` has a mode other than `normal`, a layer of its own (K3). */
export function hasBlendedFill(node: NodeV8): boolean {
  return (
    'fills' in node && node.fills.some((fill) => fillDraws(fill) && fill.blendMode !== 'normal')
  );
}

/**
 * How many levels below `node`'s own count its fill leaves with a mode (K3 blend roots) sit, or
 * null when it has none (V35-P6): a frame's or symbol's background, and an instance's (its
 * source's fills), sit inside the unit, one lower when the unit isolates; a leaf's fill leaves sit
 * in its P2 container, one lower when that container is a layer (opacity below 1, a mode, or
 * effects).
 */
function blendedFillOffset(tree: TreeView, node: NodeV8): number | null {
  if (node.type === 'instance') {
    const source = tree.node(node.symbol);
    if (source?.type !== 'symbol') return null;
    const fills = tree.shownFills?.(node);
    if (!hasBlendedFill(fills === undefined ? source : { ...source, fills })) return null;
    return isolationLevels(tree, node);
  }
  if (!hasBlendedFill(node)) return null;
  // V109-R5b: in a layer that may show spread the fill leaves sit in its body.
  if (hasLevels(node) || spreadLevels((key) => tree.node(key), node).body) {
    return isolationLevels(tree, node);
  }
  const opacity = effectiveOpacity(tree, node);
  const effects = drawnEffects(tree, node).some((effect) => effect.visible) && opacity > 0;
  return opacity < 1 || node.blendMode !== 'normal' || effects ? 1 : 0;
}

/**
 * Whether `node` draws as an isolated layer, counted conservatively on the document (V-35
 * contract, V35-P6): opacity below 1 (an instance's effective opacity), visible effects at
 * opacity above 0 (E41; an instance's inherited effects included), a container or instance mode
 * other than `passThrough`, a leaf mode other than `normal`, a leaf with a non-normal drawing
 * fill, or a leaf whose fills or strokes expand (two or more) at opacity below 1 (V86-R4).
 */
export function isolates(tree: TreeView, node: NodeV8): boolean {
  const opacity = effectiveOpacity(tree, node);
  const effects = drawnEffects(tree, node).some((effect) => effect.visible);
  if (effects && opacity > 0) return true;
  if (hasLevels(node) || node.type === 'instance') {
    return opacity < 1 || node.blendMode !== 'passThrough';
  }
  if (node.blendMode !== 'normal' || hasBlendedFill(node)) return true;
  return opacity < 1 && leafSceneCount(node) > 1;
}

/**
 * V109-R5: whether `node` shows spread under a container that is a layer by itself (opacity
 * below 1, a mode, a layer blur), so that its body sits one level below that container: the
 * layer then takes two isolation levels where `isolates` counts one.
 */
function spreadLayered(tree: TreeView, node: NodeV8): boolean {
  if (!spreadLevels((key) => tree.node(key), node).body) return false;
  const mode = isContainer(node) || node.type === 'instance' ? 'passThrough' : 'normal';
  return (
    effectiveOpacity(tree, node) < 1 ||
    node.blendMode !== mode ||
    drawnEffects(tree, node).some((effect) => effect.visible && effect.kind === 'layerBlur')
  );
}

/** The isolation levels `node` puts its content below itself: 0, 1, or 2 (V109-R5b). */
function isolationLevels(tree: TreeView, node: NodeV8): number {
  return isolates(tree, node) ? (spreadLayered(tree, node) ? 2 : 1) : 0;
}

/**
 * V109-R5b: how many levels below `node`'s own count its shadow shapes sit (each a blurred leaf,
 * a layer of its own), or null when it may not show spread: a frame unit's inner shadow sits in
 * the body, any other shape beside it.
 */
function shadowLeafOffset(tree: TreeView, node: NodeV8): number | null {
  const levels = spreadLevels((key) => tree.node(key), node);
  if (!levels.body) return null;
  return levels.frameInner ? isolationLevels(tree, node) : spreadLayered(tree, node) ? 1 : 0;
}

/** The lowest leaf layer of `node` itself, as levels below its count, or null (V35-P6, R5b). */
function leafLayerOffset(tree: TreeView, node: NodeV8): number | null {
  const fill = blendedFillOffset(tree, node);
  const shadow = shadowLeafOffset(tree, node);
  if (fill === null) return shadow;
  return shadow === null ? fill : Math.max(fill, shadow);
}

/**
 * The isolation count of `id`: the levels of its container ancestors that isolate (V35-P6); 0 for
 * a node in a boolean (V129-S5).
 */
export function isolationCount(tree: TreeView, id: string): number {
  if (inBoolean(tree, id)) return 0;
  let count = 0;
  for (const node of ancestors(tree, id)) count += isolationLevels(tree, node);
  return count;
}

/** The isolation count a new child of `owner` (a page or container) has. */
export function childIsolationCount(tree: TreeView, owner: string): number {
  const node = tree.node(owner);
  if (node === undefined || !hasLevels(node) || inBoolean(tree, owner)) return 0;
  return isolationCount(tree, owner) + isolationLevels(tree, node);
}

/**
 * The isolation levels the containers and nested instances strictly between a source and its
 * descendants add, the content of nested instances included (V122-S3): the most below any
 * descendant (`node`) and below any `frame` descendant at opacity below 1 (`unit`); -1 when there
 * is none.
 */
export type SourceIsolationLevels = Readonly<{ node: number; unit: number }>;

const NO_ISOLATION_LEVELS: SourceIsolationLevels = { node: -1, unit: -1 };

function measureIsolationLevels(
  tree: TreeView,
  source: string,
  inner: (instance: InstanceNodeV8) => SourceIsolationLevels,
): SourceIsolationLevels {
  let node = -1;
  let unit = -1;
  const stack: [string, number][] = childrenOf(tree, source).map((id) => [id, 0]);
  while (stack.length > 0) {
    const [id, level] = stack.pop()!;
    const entry = tree.node(id);
    if (entry === undefined) continue;
    // V109-R5: a layer whose body sits a level down is a unit one level lower.
    const lower = spreadLayered(tree, entry) ? 1 : 0;
    if (level + lower > node) node = level + lower;
    if (entry.type !== 'group' && entry.type !== 'maskGroup' && isolates(tree, entry)) {
      if (level + lower > unit) unit = level + lower;
    }
    // A fill leaf with a mode is a leaf layer, at or below its node's level (V35-P6); so is a
    // shadow shape (V109-R5b).
    const offset = leafLayerOffset(tree, entry);
    if (offset !== null && level + offset > unit) unit = level + offset;
    if (hasLevels(entry)) {
      const next = level + isolationLevels(tree, entry);
      for (const child of entry.children) stack.push([child, next]);
    } else if (entry.type === 'instance') {
      const next = level + isolationLevels(tree, entry);
      const levels = inner(entry);
      if (levels.node >= 0) node = Math.max(node, next + levels.node);
      if (levels.unit >= 0) unit = Math.max(unit, next + levels.unit);
    }
  }
  return { node, unit };
}

function isolationLevelsMemo(tree: TreeView): (source: string) => SourceIsolationLevels {
  return sourceMemo(
    (source, inner) => measureIsolationLevels(tree, source, inner),
    NO_ISOLATION_LEVELS,
  );
}

/**
 * Whether `node` at isolation count `count` breaks the rule of section 4.3: a count of 33 or
 * more; a `frame`, `symbol` or `instance` whose own (effective) opacity is below 1 at 32 or more,
 * since its frame unit puts its content one level below it; or, for an instance, a node of its
 * expansion that does, counted from the instance's count, one more when the instance isolates,
 * plus the levels inside its source. `node` need not be in `tree` (a node being created).
 */
export function isolationBreaks(
  tree: TreeView,
  node: NodeV8,
  count: number,
  levelsOf?: (source: string) => SourceIsolationLevels,
): boolean {
  // A fill leaf with a mode is a leaf layer, at or below the node's count (V35-P6); so is a
  // shadow shape (V109-R5b).
  const offset = leafLayerOffset(tree, node);
  if (offset !== null && count + offset > MAX_ISOLATED_UNIT_COUNT) return true;
  // V109-R5b: a layer whose body sits a level down counts as one level lower.
  count += spreadLayered(tree, node) ? 1 : 0;
  if (count > MAX_ISOLATION_COUNT) return true;
  // A frame unit or a leaf that is a layer puts its content one level below it (V35-P6).
  const layered = node.type !== 'group' && node.type !== 'maskGroup' && isolates(tree, node);
  if (layered && count > MAX_ISOLATED_UNIT_COUNT) return true;
  if (node.type !== 'instance') return false;
  const levels = (levelsOf ?? isolationLevelsMemo(tree))(node.symbol);
  const below = count + (isolates(tree, node) ? 1 : 0);
  return (
    (levels.node >= 0 && below + levels.node > MAX_ISOLATION_COUNT) ||
    (levels.unit >= 0 && below + levels.unit > MAX_ISOLATED_UNIT_COUNT)
  );
}

/** The nodes of the subtrees of `roots` and of `instances` that break the isolation rule. */
function isolationViolators(
  tree: TreeView,
  roots: readonly string[],
  instances: Iterable<string>,
): Set<string> {
  const levelsOf = isolationLevelsMemo(tree);
  const found = new Set<string>();
  for (const root of roots) {
    // V129-S5: nor do the levels inside a group in a boolean count.
    if (inBoolean(tree, root)) continue;
    const stack: [string, number][] = [[root, isolationCount(tree, root)]];
    while (stack.length > 0) {
      const [id, count] = stack.pop()!;
      const node = tree.node(id);
      if (node === undefined) continue;
      if (isolationBreaks(tree, node, count, levelsOf)) found.add(id);
      if (hasLevels(node)) {
        const next = count + isolationLevels(tree, node);
        for (const child of node.children) stack.push([child, next]);
      }
    }
  }
  for (const id of instances) {
    const node = tree.node(id);
    if (node?.type !== 'instance' || found.has(id)) continue;
    if (isolationBreaks(tree, node, isolationCount(tree, id), levelsOf)) found.add(id);
  }
  return found;
}

/** The first of `found` in `pages` order then page-tree pre-order, or null. */
function firstInDocument(document: DocumentV8, found: ReadonlySet<string>): string | null {
  if (found.size === 0) return null;
  const tree = documentTree(document);
  for (const page of document.pages) {
    for (const root of page.children) {
      for (const id of subtree(tree, root)) if (found.has(id)) return id;
    }
  }
  return null;
}

/**
 * The first node of a document that breaks the isolation rule (section 4.3), in `pages` order
 * then page-tree pre-order, an instance standing for the nodes of its expansion; the load check
 * after the clip depth. Null when all fit.
 */
export function documentIsolationViolation(document: DocumentV8): string | null {
  const tree = documentTree(document);
  return firstInDocument(
    document,
    isolationViolators(
      tree,
      document.pages.flatMap((page) => page.children),
      [],
    ),
  );
}

/** Whether a change from `before` to `node` touches what the isolation levels read. */
function restyled(before: NodeV8, node: NodeV8): boolean {
  const look = (entry: NodeV8) => entry as { fills?: unknown; clipContent?: unknown };
  // A validated node gets new lists, so the lists are compared by content.
  const differs = (a: unknown, b: unknown) => a !== b && JSON.stringify(a) !== JSON.stringify(b);
  return (
    before.opacity !== node.opacity ||
    before.blendMode !== node.blendMode ||
    look(before).clipContent !== look(node).clipContent ||
    differs(before.effects, node.effects) ||
    differs(look(before).fills, look(node).fills)
  );
}

/**
 * The first node a change from `base` to `document` makes break the isolation rule (section
 * 4.3), or null. These are visited: the subtrees of the nodes the change created, reparented or
 * retyped, of an instance whose source changed, of a container or instance whose opacity it
 * lowered from 1, of a node it made isolate, gave a fill with a mode (V35-P6) or a level or
 * shadow shape of V109-R5b, and every instance that reaches a source that holds such a node or is
 * one, in one or several steps (V122-S3).
 * An instance's levels also follow its source's look where the source's own levels stay (its
 * own opacity, mode and effects decide the rest), so every instance of a source whose effects,
 * fills, mode, opacity or clipping the change touched, on the source or inside it, is visited
 * too (V109-R5b). Reported in `pages` order then page-tree pre-order.
 */
export function isolationViolation(
  base: DocumentV8,
  document: DocumentV8,
  touched: Iterable<string>,
): string | null {
  const tree = documentTree(document);
  const baseTree = documentTree(base);
  const changed: string[] = [];
  const sources = new Set<string>();
  for (const id of touched) {
    if (!Object.hasOwn(document.nodes, id)) continue;
    const node = document.nodes[id]!;
    const before = Object.hasOwn(base.nodes, id) ? base.nodes[id] : undefined;
    if (before !== undefined && before !== node && restyled(before, node)) {
      const source =
        node.type === 'symbol'
          ? node
          : ancestors(tree, id).find((entry) => entry.type === 'symbol');
      if (source !== undefined) sources.add(source.id);
    }
    if (
      before === undefined ||
      before.parent !== node.parent ||
      before.type !== node.type ||
      (before.type === 'instance' && node.type === 'instance' && before.symbol !== node.symbol) ||
      ((isContainer(node) || node.type === 'instance') &&
        before.opacity === 1 &&
        node.opacity < 1) ||
      (!isolates(baseTree, before) && isolates(tree, node)) ||
      isolationLevels(baseTree, before) < isolationLevels(tree, node) ||
      (leafLayerOffset(baseTree, before) ?? -1) < (leafLayerOffset(tree, node) ?? -1)
    ) {
      changed.push(id);
    }
  }
  if (changed.length === 0 && sources.size === 0) return null;
  const set = new Set(changed);
  const roots = changed.filter((id) => !ancestors(tree, id).some((node) => set.has(node.id)));
  for (const id of changed) {
    if (document.nodes[id]!.type === 'symbol') sources.add(id);
    const source = ancestors(tree, id).find((node) => node.type === 'symbol');
    if (source !== undefined) sources.add(source.id);
  }
  const instances = instancesReaching(document, sources);
  return firstInDocument(document, isolationViolators(tree, roots, instances));
}

/**
 * The height of each source's subtree (0 for an empty source), once per source in one check; an
 * instance inside it adds the height of its own source's subtree (V122-S3).
 */
function heightMemo(tree: TreeView): (source: string) => number {
  return sourceMemo((source, inner) => measureHeight(tree, source, inner), 0);
}

function measureHeight(
  tree: TreeView,
  source: string,
  inner: (instance: InstanceNodeV8) => number,
): number {
  let height = 0;
  const stack: [string, number][] = [[source, 0]];
  while (stack.length > 0) {
    const [id, below] = stack.pop()!;
    const node = tree.node(id);
    const deepest = node?.type === 'instance' ? below + inner(node) : below;
    if (deepest > height) height = deepest;
    for (const child of childrenOf(tree, id)) stack.push([child, below + 1]);
  }
  return height;
}

/** What an instance's content adds below it, for the limits of V122-X3. */
export type ContentLevels = Readonly<{
  /** Tree levels of the deepest node. */
  height: number;
  clip: SourceClipLevels;
  isolation: SourceIsolationLevels;
}>;

/**
 * The levels of one expansion of `source`, whose nodes `tree` holds; `inner` gives those of a
 * nested instance by its ID, which counts as empty without one.
 */
export function contentLevels(
  tree: TreeView,
  source: string,
  inner: (id: string) => ContentLevels | undefined,
): ContentLevels {
  return {
    height: measureHeight(tree, source, ({ id }) => inner(id)?.height ?? 0),
    clip: measureClipLevels(tree, source, ({ id }) => inner(id)?.clip ?? NO_CLIP_LEVELS),
    isolation: measureIsolationLevels(
      tree,
      source,
      ({ id }) => inner(id)?.isolation ?? NO_ISOLATION_LEVELS,
    ),
  };
}

/**
 * `document` with the nodes `expanded` gives in place of its own, each instance's background as
 * its overrides show it, and its component as `shownSource` gives it (V138-B-X2).
 */
export function shownTree(
  document: DocumentV8,
  expanded: (id: string) => NodeV8 | undefined = () => undefined,
  shownSource?: (instance: InstanceNodeV8) => NodeV8 | undefined,
): TreeView {
  const tree = documentTree(document);
  return {
    ...tree,
    node: (id) => expanded(id) ?? tree.node(id),
    ...(shownSource === undefined ? {} : { shownSource }),
    shownFills: ({ symbol, overrides }) =>
      overrides !== undefined && Object.hasOwn(overrides, symbol)
        ? overrides[symbol]!.fills
        : undefined,
  };
}

/**
 * The first instance of `instances` whose deepest expanded node breaks the M7-S5 tree depth (M7
 * contract, section 2): the instance's depth plus its source subtree's height above
 * `MAX_TREE_DEPTH`. Null when none does.
 */
export function instanceTreeViolation(tree: TreeView, instances: readonly string[]): string | null {
  const heightOf = heightMemo(tree);
  for (const id of instances) {
    const node = tree.node(id);
    if (node?.type !== 'instance') continue;
    if (treeDepth(tree, id) + heightOf(node.symbol) > MAX_TREE_DEPTH) return id;
  }
  return null;
}

/** The height of a source's subtree, for the depth check of a new instance (section 5.3). */
export function sourceHeight(tree: TreeView, source: string): number {
  return heightMemo(tree)(source);
}

/**
 * What one change can break of the M7 nesting and depth rules (M7 contract, section 5.3). `roots`
 * are the nodes the change created, reparented or retyped (in `touched` order, each listed once and
 * no descendant of another root), the only places a `symbol` can newly sit inside a source.
 * `references` are the instances inside a source among those the change placed there or gave
 * another source or an override that shows one, the only ones that can close a cycle (V122-S2).
 * `instances` are the instances whose M7-S5 depth may have changed, in `pages` order then page-tree
 * pre-order: those in the subtrees of `roots`, and every instance, on any page, that reaches a
 * source that holds a root (V122-S3). A change that creates, reparents or retypes nothing finds no
 * root and costs one lookup per touched node.
 */
export type SymbolChange = Readonly<{
  roots: readonly string[];
  references: readonly string[];
  instances: readonly string[];
}>;

export function symbolChange(
  base: DocumentV8,
  document: DocumentV8,
  touched: Iterable<string>,
): SymbolChange {
  const tree = documentTree(document);
  const moved: string[] = [];
  const placed = new Set<string>();
  for (const id of touched) {
    if (!Object.hasOwn(document.nodes, id)) continue;
    const node = document.nodes[id]!;
    const before = Object.hasOwn(base.nodes, id) ? base.nodes[id] : undefined;
    // V122-K4: an override or property value that shows another component is a reference too. The content it
    // brings is measured by `expansionDepthFailure`, not by the stored depth rules.
    if (before?.type === 'instance' && node.type === 'instance' && refersElsewhere(before, node)) {
      if (ancestors(tree, id).some((entry) => entry.type === 'symbol')) placed.add(id);
    }
    // An instance whose source changes counts as reparented (V-37 contract, section 1.2).
    const resourced =
      before?.type === 'instance' && node.type === 'instance' && before.symbol !== node.symbol;
    if (
      before !== undefined &&
      before.parent === node.parent &&
      before.type === node.type &&
      !resourced
    ) {
      continue;
    }
    moved.push(id);
  }
  if (moved.length === 0) return { roots: [], references: [...placed], instances: [] };
  const movedSet = new Set(moved);
  const roots = moved.filter((id) => !ancestors(tree, id).some((node) => movedSet.has(node.id)));
  const sources = new Set<string>();
  const found = new Set<string>();
  for (const root of roots) {
    const source = ancestors(tree, root).find((node) => node.type === 'symbol');
    if (source !== undefined) sources.add(source.id);
    for (const id of subtree(tree, root)) {
      if (tree.node(id)?.type !== 'instance') continue;
      found.add(id);
      if (source !== undefined || ancestors(tree, id).some((node) => node.type === 'symbol')) {
        placed.add(id);
      }
    }
  }
  for (const id of instancesReaching(document, sources)) found.add(id);
  if (found.size === 0 && placed.size === 0) return { roots, references: [], instances: [] };
  const inOrder = pageInstances(document).flat();
  return {
    roots,
    references: inOrder.filter((id) => placed.has(id)),
    instances: inOrder.filter((id) => found.has(id)),
  };
}

/** Whether `node` stores a reference to a source that `before` stored none to. */
function refersElsewhere(before: InstanceNodeV8, node: InstanceNodeV8): boolean {
  if (
    before === node ||
    (before.overrides === node.overrides && before.properties === node.properties)
  ) {
    return false;
  }
  const known = new Set(storedReferences(before).map(({ target }) => target));
  return storedReferences(node).some(({ target }) => !known.has(target));
}

/**
 * The first `symbol` in the subtrees of `roots` that has a `symbol` ancestor (M7-S3, section 5.3:
 * `editor.nested-symbol`), in `pages` order then page-tree pre-order, or null. An `instance` may
 * have one (V122-S1), and so may a `text` node (M6a contract, section 9, M7-T1).
 */
export function nestedSymbolViolation(
  document: DocumentV8,
  roots: readonly string[],
): string | null {
  const tree = documentTree(document);
  const found = new Set<string>();
  for (const root of roots) {
    const stack: [string, boolean][] = [
      [root, ancestors(tree, root).some((node) => node.type === 'symbol')],
    ];
    while (stack.length > 0) {
      const [id, inSymbol] = stack.pop()!;
      const node = tree.node(id);
      if (node === undefined) continue;
      if (inSymbol && node.type === 'symbol') found.add(id);
      if (isContainer(node)) {
        const below = inSymbol || node.type === 'symbol';
        for (const child of node.children) stack.push([child, below]);
      }
    }
  }
  if (found.size === 0) return null;
  for (const page of document.pages) {
    for (const root of page.children) {
      for (const id of subtree(tree, root)) if (found.has(id)) return id;
    }
  }
  return null;
}

/**
 * The instances of each page of `document`, in `pages` order, each in page-tree pre-order (the
 * reporting order of the M7 contract, sections 3 and 4.1); empty lists when there is none.
 */
export function pageInstances(document: DocumentV8): string[][] {
  const tree = documentTree(document);
  return document.pages.map((page) =>
    page.children.flatMap((root) =>
      subtree(tree, root).filter((id) => tree.node(id)?.type === 'instance'),
    ),
  );
}

/** A JSON Pointer to a node field. */
export function nodePath(id: string, field = ''): string {
  return `/nodes/${id.replaceAll('~', '~0').replaceAll('/', '~1')}${field}`;
}
