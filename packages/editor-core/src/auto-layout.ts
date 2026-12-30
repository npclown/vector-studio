import {
  crossAlignOf,
  normalizeRotation,
  withinLimits,
  type AutoLayout,
  type Frame,
  type InstanceNodeV8,
  type LayoutFields,
  type LayoutSizing,
  type NodeV8,
  type TextNodeV8,
} from '@vector-studio/model';
import { apply, localTransform, rotate, rotatedBounds } from './geometry.js';
import {
  constrainChild,
  mapNode,
  refitGroup,
  resizeContainer,
  type Size,
  type WritableTree,
} from './resize.js';
import { strokeRoom } from './stroke-room.js';
import { frameRule, refitFrame, type TextLayouter } from './text.js';
import { isContainer, isFrameLike, isGroup, isOpen } from './tree.js';

// The layout of one auto-layout frame (V-34 contract, section 3) and the settle step of an
// inline fill resize (section 3.3). Every function works on a writable tree, such as the edit
// draft, and leaves nodes for the draft's `finish` to validate.

type Axis = 'horizontal' | 'vertical';

/** A node as V-34 reads it: the optional fields of the unreleased v8. */
type LayoutNode = NodeV8 & LayoutFields;

export const FIXED_SIZING: LayoutSizing = Object.freeze({ horizontal: 'fixed', vertical: 'fixed' });

/** The smallest size a fill share gives (section 3.2), so a child can always grow back. */
export const MIN_FILL_SIZE = 1;

/** The auto layout of `node`, or null (only a frame, V34-S1, or a symbol, V125-S1, has one). */
export function autoLayoutOf(node: NodeV8 | undefined): AutoLayout | null {
  if (node?.type !== 'frame' && node?.type !== 'symbol') return null;
  return node.autoLayout ?? null;
}

export function layoutSizingOf(node: NodeV8): LayoutSizing {
  return (node as LayoutNode).layoutSizing ?? FIXED_SIZING;
}

/** Per axis, whether a node hugs its content. */
export type Hugs = Readonly<Record<Axis, boolean>>;

/**
 * The axes on which `instance` of `source` hugs in effect (V-125 contract, H1): its own sizing and
 * that of the source, a component with auto layout, are both `hug`. A `hug` anywhere else is inert.
 */
export function hugsInEffect(instance: NodeV8, source: NodeV8 | undefined): Hugs {
  if (instance.type !== 'instance' || source === undefined || autoLayoutOf(source) === null) {
    return NO_HUGS;
  }
  const own = layoutSizingOf(instance);
  const given = layoutSizingOf(source);
  const hugs = (axis: Axis) => own[axis] === 'hug' && given[axis] === 'hug';
  return { horizontal: hugs('horizontal'), vertical: hugs('vertical') };
}

const NO_HUGS: Hugs = Object.freeze({ horizontal: false, vertical: false });

/** Whether `node` is out of the flow of an auto-layout parent (V78-S2, P1). */
export function isAbsolute(node: NodeV8 | undefined): boolean {
  return (node as LayoutNode | undefined)?.layoutPosition === 'absolute';
}

/**
 * Whether the size limits of `node` hold on `axis` (V78-L1): on an auto-layout frame, and on a
 * participant that could fill the axis, except where a text sizes itself. `filling` tells whether
 * the node fills the axis now.
 */
export function takesLimits(
  node: NodeV8,
  axis: Axis,
  participant: boolean,
  filling: boolean,
): boolean {
  if ((node as LayoutNode).layoutLimits === undefined) return false;
  if (autoLayoutOf(node) !== null) return true;
  if (!participant || !canFill(node, axis)) return false;
  if (node.type !== 'text' || filling) return true;
  return node.sizing === 'fixed' || (node.sizing === 'autoHeight' && axis === 'horizontal');
}

/** The clamp of a participant's size (V78-L2), the identity where it takes no limits. */
function clampPart(node: NodeV8, axis: Axis, size: number, filling: boolean): number {
  return takesLimits(node, axis, true, filling) ? withinLimits(node, axis, size) : size;
}

/** The text layouter is required and absent (section 3.3): the edit fails. */
export class NoTextLayoutError extends Error {
  constructor() {
    super('editor.no-text-layout');
  }
}

export type LayoutEnv = Readonly<{
  tree: WritableTree;
  /** The draft's text layouter, for `autoHeight` text resized by a fill share. */
  measure: TextLayouter | undefined;
  /** Candidates floating on a gesture update (section 4.1): not participants. */
  floating?: ReadonlySet<string>;
  /** Collects the frames laid out, whose absolute children the draft then places (V78-P2). */
  laidOut?: Set<string>;
  /**
   * Called for a text that has no `measure`, which then keeps the frame and sizing its resize gave
   * it: an instance expansion (V124-L6). Without it the layout fails.
   */
  onUnmeasured?: () => void;
  /**
   * Whether a text whose baseline is read passes the field rules, so that it can be measured
   * (V169-B1); absent, every text does. One that does not has its height as its baseline.
   */
  valid?: (node: TextNodeV8) => boolean;
  /** The axes on which an instance hugs in effect: its own size limits do not hold there (V125-H1). */
  hugs?: (instance: InstanceNodeV8) => Hugs;
  /**
   * The size of an instance whose frame a layout resized: its content size on the axes on which it
   * hugs in effect (V125-X4), the size it has on the others. Without it such an instance keeps
   * the size the layout gave it.
   */
  hugSize?: (instance: InstanceNodeV8) => Size;
  /**
   * What an upright instance shows, for its baseline (V169-X4); null where that is its height, as
   * it is without this member.
   */
  shown?: (instance: InstanceNodeV8) => ShownContent | null;
  /** Called at every `layoutFrame`, for the counters of an expansion (V-124 section 6). */
  onLayout?: () => void;
}>;

/** The laid-out content of an instance of a component with auto layout (V169-X4). */
export type ShownContent = Readonly<{
  /** The component as the instance shows it, its frame the instance's box at the origin. */
  root: NodeV8;
  /** Its content, in the space of that box. */
  tree: Pick<WritableTree, 'node'>;
  /** As in `LayoutEnv`, for the instances in it. */
  shown: (instance: InstanceNodeV8) => ShownContent | null;
  /** Whether a text was measured for it, and whether one was not for want of a layouter. */
  measured: boolean;
  unmeasured: boolean;
}>;

/** What a read of a layout needs of `LayoutEnv`. */
type ReadEnv = Partial<Omit<LayoutEnv, 'tree'>> & Readonly<{ tree: Pick<WritableTree, 'node'> }>;

function sizeOn(frame: Frame, axis: Axis): number {
  return axis === 'horizontal' ? frame.width : frame.height;
}

/** A participant's box (section 3.1): its frame at rotation 0, else its rotated bounds. */
function boxOf(node: NodeV8): Frame {
  return node.rotation === 0 ? node.frame : rotatedBounds(node);
}

/** Rotation 0 or π: the node's frame axes are the parent's (section 3.1). */
function isAxisAligned(node: NodeV8): boolean {
  if (node.rotation === 0) return true;
  const r = normalizeRotation(node.rotation);
  return r === 0 || r === Math.PI;
}

/** Whether `child` takes a fill share on `axis` (sections 3.1 and 3.3). */
export function takesFill(child: NodeV8, axis: Axis): boolean {
  return layoutSizingOf(child)[axis] === 'fill' && canFill(child, axis);
}

/** Whether a size of `child` on `axis` can be set by its parent's layout (section 3.3). */
function canFill(child: NodeV8, axis: Axis): boolean {
  if (isGroup(child) || !isAxisAligned(child)) return false;
  if (
    (child.type === 'path' || child.type === 'line' || child.type === 'custom') &&
    sizeOn(child.frame, axis) === 0
  ) {
    return false;
  }
  return true;
}

/**
 * The participants of `frame` (section 3.1): its visible children in the flow (V78-P1), not
 * floating, in order.
 */
export function participantsOf(env: ReadEnv, frame: NodeV8): NodeV8[] {
  if (!isContainer(frame)) return [];
  const out: NodeV8[] = [];
  for (const id of frame.children) {
    const child = env.tree.node(id);
    if (child === undefined || !child.visible || isAbsolute(child)) continue;
    if (env.floating?.has(id) === true) continue;
    out.push(child);
  }
  return out;
}

/**
 * The frame of a node of `frame` and `rotation` resized to `width` × `height` with its own
 * top-left corner fixed in its parent's space (section 3.2).
 */
export function anchoredResize(
  frame: Frame,
  rotation: number,
  width: number,
  height: number,
): Frame {
  if (rotation === 0) return { x: frame.x, y: frame.y, width, height };
  const corner = apply(localTransform(frame, rotation), 0, 0);
  const half = rotate(rotation, width / 2, height / 2);
  return { x: corner.x + half.x - width / 2, y: corner.y + half.y - height / 2, width, height };
}

/**
 * A tree that records the text nodes a resize marks for a refit and the instances it resizes, so
 * the settle step measures them (section 3.3, V125-X4); every other call goes to `tree`.
 */
function recordingTree(tree: WritableTree, marks: Set<string>): WritableTree {
  return {
    node: (id) => tree.node(id),
    page: (id) => tree.page(id),
    set: (node) => {
      const before = node.type === 'instance' ? tree.node(node.id)?.frame : undefined;
      if (before !== undefined && !sameSize(before, node.frame)) marks.add(node.id);
      tree.set(node);
    },
    markTextRefit: (id) => marks.add(id),
    layoutAware: true,
  };
}

const sameSize = (a: Size, b: Size) => a.width === b.width && a.height === b.height;

/** Gives instance `id` its content size on the axes on which it hugs in effect (V125-X4). */
function measureInstance(env: LayoutEnv, id: string): void {
  const node = env.tree.node(id);
  if (node?.type !== 'instance' || env.hugSize === undefined) return;
  const { width, height } = env.hugSize(node);
  setSize(env, id, width, height);
}

/** Measures an auto text node again with the layouter (section 3.3). */
function measureText(env: LayoutEnv, id: string): void {
  const node = env.tree.node(id);
  if (node?.type !== 'text' || node.sizing === 'fixed') return;
  if (env.measure === undefined) {
    if (env.onUnmeasured === undefined) throw new NoTextLayoutError();
    env.onUnmeasured();
    return;
  }
  const frame = refitFrame(node, env.measure(node));
  if (frame !== node.frame) env.tree.set({ ...node, frame });
}

/**
 * Resizes a fill child to `size` on `axis` with its top-left corner kept, then settles its
 * subtree (section 3.3).
 */
function resizeFill(env: LayoutEnv, id: string, axis: Axis, size: number): void {
  const child = env.tree.node(id)!;
  const before = child.frame;
  // 4.2: an autoWidth text under horizontal fill turns autoHeight even when its width is the share.
  const autoWidthText =
    child.type === 'text' && axis === 'horizontal' && child.sizing === 'autoWidth';
  if (sizeOn(before, axis) === size && !autoWidthText) return;
  const frame: Frame =
    axis === 'horizontal' ? { ...before, width: size } : { ...before, height: size };
  if (child.type === 'rectangle' || child.type === 'ellipse' || child.type === 'instance') {
    // Nothing in it to resize; only an instance that hugs has a size to settle.
    env.tree.set({ ...child, frame });
    measureInstance(env, id);
    return;
  }
  const marks = new Set<string>();
  const tree = recordingTree(env.tree, marks);
  if (child.type === 'text') {
    const rule = frameRule(child, frame);
    // 4.2: horizontal fill on autoWidth text makes it autoHeight, whatever the width did.
    const sizing =
      axis === 'horizontal' && child.sizing === 'autoWidth' ? 'autoHeight' : rule.sizing;
    env.tree.set({ ...child, frame, sizing });
    if (sizing === 'autoHeight') marks.add(id);
  } else if (child.type === 'path' || child.type === 'line' || child.type === 'custom') {
    const sx = axis === 'horizontal' ? size / before.width : 1;
    const sy = axis === 'vertical' ? size / before.height : 1;
    mapNode(tree, id, { sx, sy, ox: before.x, oy: before.y, tx: before.x, ty: before.y, psi: 0 });
  } else {
    env.tree.set({ ...child, frame });
    if (isContainer(child)) resizeContainer(tree, id, before);
  }
  settle(env, id, marks);
}

/**
 * Settles the subtree of `id` after an inline resize (section 3.3): one walk, deepest node
 * first; a marked auto text or hugging instance is measured again, an auto-layout frame lays out, a group refits.
 */
function settle(env: LayoutEnv, id: string, marks: ReadonlySet<string>): void {
  const node = env.tree.node(id);
  if (node === undefined) return;
  if (isContainer(node)) for (const child of node.children) settle(env, child, marks);
  if (marks.has(id)) {
    measureText(env, id);
    measureInstance(env, id);
  }
  const current = env.tree.node(id)!;
  if (autoLayoutOf(current) !== null) layoutFrame(env, id);
  else if (isGroup(current)) refitGroup(env.tree, id);
}

/**
 * V78-P2: child `id` follows its constraints for a frame resized from `before` to `after`, and
 * its subtree settles. `changed` are the texts and instances in it to measure whatever the
 * constraints do.
 */
export function constrainAbsolute(
  env: LayoutEnv,
  id: string,
  before: Size,
  after: Size,
  changed: ReadonlySet<string> = new Set(),
): void {
  const marks = new Set(changed);
  const child = env.tree.node(id);
  constrainChild(recordingTree(env.tree, marks), id, before, after);
  // A group's own frame is untouched by the map: its children moved.
  if (env.tree.node(id) !== child || isContainer(child) || changed.size > 0) settle(env, id, marks);
}

/** The room `frame`, with `layout`, keeps on each side: its padding and stroke room (V169-K2). */
export function insetsOf(frame: NodeV8, layout: AutoLayout): AutoLayout['padding'] {
  if (layout.strokesInLayout !== true) return layout.padding;
  const [top, right, bottom, left] = layout.padding;
  const room = strokeRoom(frame);
  return [top + room[0], right + room[1], bottom + room[2], left + room[3]];
}

/** Whether `node` lines its participants up by their baselines (V169-S1): rows only. */
export function isBaselineRow(node: NodeV8 | undefined): boolean {
  const layout = autoLayoutOf(node);
  return layout !== null && crossAlignOf(layout) === 'baseline';
}

/**
 * Whether a baseline row is reached from node `id` (V-169 contract, Terms): its parent, or one above
 * it through auto-layout frames in whose flow each stands, as `stands` tells.
 */
export function reachesBaselineRow(
  tree: Pick<WritableTree, 'node'>,
  id: string,
  stands: (node: NodeV8) => boolean = (node) => node.visible && !isAbsolute(node),
): boolean {
  for (let node = tree.node(id); node !== undefined && stands(node);) {
    node = tree.node(node.parent);
    if (autoLayoutOf(node) === null) return false;
    if (isBaselineRow(node)) return true;
  }
  return false;
}

/**
 * Whether `part` stands on the baseline of its line in row `frame` (V169-B2): it does unless it
 * fills the height, which is inert where a row without wrap hugs it.
 */
export function takesBaseline(frame: NodeV8, part: NodeV8): boolean {
  if (!takesFill(part, 'vertical')) return true;
  return !wraps(autoLayoutOf(frame)!) && layoutSizingOf(frame).vertical === 'hug';
}

const NO_FLOATING: ReadonlySet<string> = new Set();

/**
 * Where the participants of `node` are read: an instance shows them in its component (V169-X4),
 * unless it is flipped.
 */
function contentOf(env: ReadEnv, node: NodeV8): readonly [ReadEnv, NodeV8] {
  if (node.type !== 'instance' || node.flipX === true || node.flipY === true) return [env, node];
  const content = env.shown?.(node) ?? null;
  if (content === null) return [env, node];
  const { root, tree, shown } = content;
  return [{ ...env, tree, shown, floating: NO_FLOATING }, root];
}

/**
 * The baseline of a participant, from the top of its box (V169-B1): of a text its first line's, of
 * an auto-layout frame, and an instance of one, that of the participant its first line shows it
 * by, else the box's height.
 */
function baselineOf(env: ReadEnv, node: NodeV8): number {
  const { height } = boxOf(node);
  if (node.rotation !== 0) return height;
  if (node.type === 'text') {
    if (env.measure === undefined) {
      if (env.onUnmeasured === undefined) throw new NoTextLayoutError();
      env.onUnmeasured();
      return height;
    }
    if (env.valid?.(node) === false) return height;
    return env.measure(node).lines[0]?.baseline ?? height;
  }
  if (node.type !== 'instance' && autoLayoutOf(node) === null) return height;
  // The participants that take part all stand on the line's baseline, so the first one gives it.
  const [inner, holder] = contentOf(env, node);
  const [first] = baselineParts(inner, holder);
  return first === undefined ? height : boxOf(first).y + baselineOf(inner, first);
}

/**
 * The participants that give `node` its baseline (V169-B1): of a baseline row those that stand on
 * the baseline of its first line, of another holder and of a row without one its first participant.
 */
function baselineParts(env: ReadEnv, node: NodeV8): readonly NodeV8[] {
  const layout = autoLayoutOf(node);
  if (layout === null) return [];
  const parts = participantsOf(env, node);
  const line = wraps(layout) ? (linesOf(node, parts)[0] ?? []) : parts;
  const standing = isBaselineRow(node) ? line.filter((part) => takesBaseline(node, part)) : [];
  return standing.length > 0 ? standing : line.slice(0, 1);
}

/** `node` and every layer inside it that its baseline comes from (V169-B1). */
export function* baselineSources(env: ReadEnv, node: NodeV8): Generator<NodeV8> {
  yield node;
  if (node.rotation !== 0) return;
  const [inner, holder] = contentOf(env, node);
  for (const part of baselineParts(inner, holder)) yield* baselineSources(inner, part);
}

/**
 * Whether the baseline of `node`, or one it comes from, lies outside the box of a frame that clips
 * its content. The layout leaves it there; a page keeps it at the edge of such a box (V169-C2).
 */
export function baselineOutside(env: ReadEnv, node: NodeV8): boolean {
  if (node.rotation !== 0) return false;
  const [inner, holder] = contentOf(env, node);
  const parts = baselineParts(inner, holder);
  if (parts.length === 0) return false;
  const baseline = baselineOf(env, node);
  const outside = baseline < 0 || baseline > node.frame.height + WRAP_TOLERANCE;
  return (outside && !isOpen(holder)) || parts.some((part) => baselineOutside(inner, part));
}

/**
 * A line of baseline row `frame` (V169-B2): its extent, 0 when none of `parts` takes part, and how
 * far below the line's top the box of each part stands.
 */
export function baselineLine(
  env: ReadEnv,
  frame: NodeV8,
  parts: readonly NodeV8[],
): Readonly<{ extent: number; tops: number[] }> {
  const above = parts.map((part) => (takesBaseline(frame, part) ? baselineOf(env, part) : null));
  let ascent = -Infinity;
  let descent = -Infinity;
  for (const [i, a] of above.entries()) {
    if (a === null) continue;
    ascent = Math.max(ascent, a);
    descent = Math.max(descent, boxOf(parts[i]!).height - a);
  }
  return {
    extent: ascent === -Infinity ? 0 : ascent + descent,
    tops: above.map((a) => (a === null ? 0 : ascent - a)),
  };
}

/** V78-W1: how far a line may pass the limit by rounding before it breaks. */
const WRAP_TOLERANCE = 1e-6;

/** Whether `layout` puts its participants in lines (V78-S1): rows only. */
export function wraps(layout: AutoLayout): boolean {
  return layout.wrap === true && layout.direction === 'horizontal';
}

/**
 * The lines of a wrapping frame (V78-W1): its participants in order, a new line starting where
 * the next one's basis does not fit. A width-fill child counts with its smallest share; a frame
 * that hugs its width has its maximum as the limit, or none.
 */
export function linesOf(frame: NodeV8, parts: readonly NodeV8[]): NodeV8[][] {
  const layout = autoLayoutOf(frame)!;
  const { gap } = layout;
  const padding = insetsOf(frame, layout);
  const hug = layoutSizingOf(frame).horizontal === 'hug';
  const room = withinLimits(frame, 'horizontal', hug ? Infinity : frame.frame.width);
  const limit = room - (padding[3] + padding[1]);
  const lines: NodeV8[][] = [];
  let used = 0;
  for (const part of parts) {
    const fills = !hug && takesFill(part, 'horizontal');
    const basis = fills ? clampPart(part, 'horizontal', MIN_FILL_SIZE, true) : boxOf(part).width;
    const line = lines.at(-1);
    if (line === undefined || used + gap + basis > limit + WRAP_TOLERANCE) {
      lines.push([part]);
      used = basis;
    } else {
      line.push(part);
      used += gap + basis;
    }
  }
  return lines;
}

/** A participant and its box in the frame's axes. */
export type PlacedPart = Readonly<{ node: NodeV8; box: Frame }>;

/**
 * The participants of auto-layout `frame` as they lie now, in the lines of its layout (one unless
 * it wraps, none without a participant), for the spacing handles (V-148 contract, section 2).
 */
export function placedLines(
  nodes: Readonly<Record<string, NodeV8>>,
  frame: NodeV8,
): (readonly PlacedPart[])[] {
  const parts = participantsOf({ tree: { node: (id) => nodes[id] } }, frame);
  if (parts.length === 0) return [];
  const lines = wraps(autoLayoutOf(frame)!) ? linesOf(frame, parts) : [parts];
  return lines.map((line) => line.map((node) => ({ node, box: boxOf(node) })));
}

/** Moves `child` so that its box's origin lands on `(x, y)` (section 3.4). */
function moveBoxTo(env: LayoutEnv, child: NodeV8, x: number, y: number): void {
  const box = boxOf(child);
  const dx = x - box.x;
  const dy = y - box.y;
  if (dx === 0 && dy === 0) return;
  const { frame } = child;
  env.tree.set({ ...child, frame: { ...frame, x: frame.x + dx, y: frame.y + dy } });
}

/** Gives the frame `id` its size, its top-left corner fixed; returns whether it changed. */
function setSize(env: LayoutEnv, id: string, width: number, height: number): boolean {
  const node = env.tree.node(id)!;
  if (width === node.frame.width && height === node.frame.height) return false;
  env.tree.set({ ...node, frame: anchoredResize(node.frame, node.rotation, width, height) });
  return true;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/**
 * Holds each participant of `frame` to its limits on the axes it does not fill, width first
 * (V78-L3). `inert` tells the axes on which a fill does nothing.
 */
function clampParts(env: LayoutEnv, frame: NodeV8, inert: Readonly<Record<Axis, boolean>>): void {
  for (const part of participantsOf(env, frame)) {
    if ((part as LayoutNode).layoutLimits === undefined) continue;
    let child = part;
    // V125-H1: the component's limits hold in the content size.
    const hugs = part.type === 'instance' ? env.hugs?.(part) : undefined;
    for (const axis of ['horizontal', 'vertical'] as const) {
      if (hugs?.[axis] === true) continue;
      if (!inert[axis] && takesFill(child, axis)) continue;
      const size = sizeOn(child.frame, axis);
      // V-34 4.2: a text that fills its height is no longer automatic on either axis.
      const ends = axis === 'horizontal' && !inert.vertical && takesFill(child, 'vertical');
      const held = clampPart(child, axis, size, ends);
      if (held === size) continue;
      resizeFill(env, child.id, axis, held);
      child = env.tree.node(child.id)!;
    }
  }
}

/**
 * The sizes on `axis` of children that share `free` space under their limits (V78-L3): children
 * held above or below an equal share freeze, and the rest share again. Without limits each gets
 * `free / k`, at least the smallest share.
 */
function shareSpace(fillers: readonly NodeV8[], axis: Axis, free: number): number[] {
  const sizes = fillers.map(() => 0);
  const frozen = fillers.map(() => false);
  for (;;) {
    const open = fillers.flatMap((_, i) => (frozen[i] === true ? [] : [i]));
    if (open.length === 0) return sizes;
    const left = sizes.reduce((rest, size, i) => (frozen[i] === true ? rest - size : rest), free);
    const share = left / open.length;
    let total = 0;
    for (const i of open) {
      sizes[i] = clampPart(fillers[i]!, axis, Math.max(MIN_FILL_SIZE, share), true);
      total += sizes[i] - share;
    }
    for (const i of open) {
      const over = sizes[i]! - share;
      if (total === 0 || (total > 0 ? over > 0 : over < 0)) frozen[i] = true;
    }
  }
}

/** The positions on the main axis of one line's boxes of `sizes` (section 3.4). */
function mainPositions(
  layout: AutoLayout,
  sizes: readonly number[],
  main: number,
  padStart: number,
  pm: number,
  filled: boolean,
): number[] {
  const n = sizes.length;
  const total = sum(sizes);
  let step = layout.gap;
  let offset = padStart;
  const free = main - pm - total - layout.gap * Math.max(0, n - 1);
  if (layout.primaryAlign === 'center') offset += free / 2;
  else if (layout.primaryAlign === 'end') offset += free;
  else if (layout.primaryAlign === 'spaceBetween' && n >= 2 && !filled) {
    step = (main - pm - total) / (n - 1);
  }
  return sizes.map((size) => {
    const at = offset;
    offset += size + step;
    return at;
  });
}

/**
 * Lays out a wrapping frame (V-78 contract, section 3.2): lines, widths, line heights and height
 * fill, the frame's height, positions. Returns whether the frame's own frame changed.
 */
function layoutWrapped(env: LayoutEnv, id: string): boolean {
  const start = env.tree.node(id)!;
  const layout = autoLayoutOf(start)!;
  const [top, right, bottom, left] = insetsOf(start, layout);
  const align = crossAlignOf(layout);
  const pm = left + right;
  const pc = top + bottom;
  const { gap } = layout;
  const lineGap = layout.counterGap ?? gap;
  const sizing = layoutSizingOf(start);
  const hugWidth = sizing.horizontal === 'hug';
  let width = withinLimits(start, 'horizontal', start.frame.width);
  let height = withinLimits(start, 'vertical', start.frame.height);
  // V78-L3: with wrap a height fill is never inert (W3).
  clampParts(env, start, { horizontal: hugWidth, vertical: false });
  // W1: a frame that hugs its width and fills the line height is laid out below, so its width is
  // settled first, from the inside out; a loaded document may hold an old one (V34-S4).
  for (const child of participantsOf(env, start)) {
    if (
      autoLayoutOf(child) !== null &&
      layoutSizingOf(child).horizontal === 'hug' &&
      takesFill(child, 'vertical')
    ) {
      settle(env, child.id, new Set());
    }
  }
  const lines = linesOf(start, participantsOf(env, start)).map((line) => line.map((c) => c.id));
  if (lines.length === 0) return setSize(env, id, width, height);
  const nodesOf = (line: readonly string[]) => line.map((child) => env.tree.node(child)!);
  const widthOf = (node: NodeV8) => boxOf(node).width;
  const gapsOf = (line: readonly string[]) => gap * (line.length - 1);

  // W2: the frame hugs its widest line, or each line shares its free width.
  if (hugWidth) {
    const used = lines.map((line) => sum(nodesOf(line).map(widthOf)) + gapsOf(line));
    width = withinLimits(start, 'horizontal', Math.max(0, pm + Math.max(...used)));
  } else {
    for (const line of lines) {
      const nodes = nodesOf(line);
      const fillers = nodes.filter((c) => takesFill(c, 'horizontal'));
      if (fillers.length === 0) continue;
      const filling = new Set(fillers);
      const fixed = sum(nodes.filter((c) => !filling.has(c)).map(widthOf));
      const free = width - pm - fixed - gapsOf(line);
      const shares = shareSpace(fillers, 'horizontal', free);
      for (const [i, child] of fillers.entries()) {
        resizeFill(env, child.id, 'horizontal', shares[i]!);
      }
    }
  }
  // W3: line heights from the children that do not fill them, then height fill. In a line of
  // height-fill children only, each keeps its own height within its limits. In a baseline row the
  // others stand on one baseline (V169-B4), `tops` below the line's top.
  const tops: number[][] = [];
  const heights = lines.map((line, index) => {
    const fills = (node: NodeV8) => takesFill(node, 'vertical');
    const held = (node: NodeV8, size: number) => clampPart(node, 'vertical', size, true);
    const all = nodesOf(line).every(fills);
    if (all) {
      for (const node of nodesOf(line)) {
        resizeFill(env, node.id, 'vertical', held(node, node.frame.height));
      }
      return Math.max(...nodesOf(line).map((node) => boxOf(node).height));
    }
    const nodes = nodesOf(line);
    const based = align === 'baseline' ? baselineLine(env, start, nodes) : null;
    if (based !== null) tops[index] = based.tops;
    const tallest = Math.max(
      ...nodes.map((node) =>
        fills(node) ? held(node, MIN_FILL_SIZE) : (based?.extent ?? boxOf(node).height),
      ),
    );
    for (const node of nodes) {
      if (fills(node)) resizeFill(env, node.id, 'vertical', held(node, tallest));
    }
    return tallest;
  });
  // W4: the frame's height.
  const content = sum(heights) + lineGap * (lines.length - 1);
  if (sizing.vertical === 'hug') {
    height = withinLimits(start, 'vertical', Math.max(0, pc + content));
  }
  const changed = setSize(env, id, width, height);

  // W5: the lines as one block, each child in its line.
  const at = (room: number, size: number) =>
    align === 'center' ? (room - size) / 2 : align === 'end' ? room - size : 0;
  let y = top + at(height - pc, content);
  for (const [index, line] of lines.entries()) {
    const nodes = nodesOf(line);
    const filled = !hugWidth && nodes.some((c) => takesFill(c, 'horizontal'));
    const xs = mainPositions(layout, nodes.map(widthOf), width, left, pm, filled);
    for (const [i, child] of nodes.entries()) {
      const top = tops[index]?.[i] ?? at(heights[index]!, boxOf(child).height);
      moveBoxTo(env, child, xs[i]!, y + top);
    }
    y += heights[index]! + lineGap;
  }
  return changed;
}

/**
 * Lays out the auto-layout frame `id` (section 3.2): cross fill, main hug, main fill, cross
 * hug, positions. Returns whether the frame's own frame changed.
 */
export function layoutFrame(env: LayoutEnv, id: string): boolean {
  const start = env.tree.node(id);
  const layout = autoLayoutOf(start);
  if (start === undefined || layout === null) return false;
  env.laidOut?.add(id);
  env.onLayout?.();
  if (wraps(layout)) return layoutWrapped(env, id);
  const mainAxis: Axis = layout.direction;
  const crossAxis: Axis = mainAxis === 'horizontal' ? 'vertical' : 'horizontal';
  const [top, right, bottom, left] = insetsOf(start, layout);
  const align = crossAlignOf(layout);
  const padMain = mainAxis === 'horizontal' ? left : top;
  const padMainEnd = mainAxis === 'horizontal' ? right : bottom;
  const padCross = mainAxis === 'horizontal' ? top : left;
  const padCrossEnd = mainAxis === 'horizontal' ? bottom : right;
  const pm = padMain + padMainEnd;
  const pc = padCross + padCrossEnd;
  const sizing = layoutSizingOf(start);
  const mainHug = sizing[mainAxis] === 'hug';
  const crossHug = sizing[crossAxis] === 'hug';
  const heldMain = (size: number) => withinLimits(start, mainAxis, size);
  const heldCross = (size: number) => withinLimits(start, crossAxis, size);
  let main = heldMain(sizeOn(start.frame, mainAxis));
  let cross = heldCross(sizeOn(start.frame, crossAxis));
  const gap = layout.gap;

  clampParts(env, start, {
    horizontal: sizing.horizontal === 'hug',
    vertical: sizing.vertical === 'hug',
  });
  // 1. Cross fill.
  if (!crossHug) {
    for (const child of participantsOf(env, start)) {
      if (takesFill(child, crossAxis)) {
        const size = Math.max(MIN_FILL_SIZE, cross - pc);
        resizeFill(env, child.id, crossAxis, clampPart(child, crossAxis, size, true));
      }
    }
  }
  const boxMain = (node: NodeV8) => sizeOn(boxOf(node), mainAxis);
  const boxCross = (node: NodeV8) => sizeOn(boxOf(node), crossAxis);
  let parts = participantsOf(env, env.tree.node(id)!);
  const n = parts.length;
  const gaps = gap * Math.max(0, n - 1);
  // 2. Main hug, or 3. main fill.
  if (mainHug) {
    if (n > 0) {
      main = heldMain(Math.max(0, pm + parts.reduce((sum, c) => sum + boxMain(c), 0) + gaps));
    }
  } else {
    const fillers = parts.filter((c) => takesFill(c, mainAxis));
    if (fillers.length > 0) {
      const filling = new Set(fillers);
      const fixed = parts.filter((c) => !filling.has(c));
      const free = main - pm - fixed.reduce((sum, c) => sum + boxMain(c), 0) - gaps;
      const shares = shareSpace(fillers, mainAxis, free);
      for (const [i, child] of fillers.entries()) {
        resizeFill(env, child.id, mainAxis, shares[i]!);
      }
      parts = participantsOf(env, env.tree.node(id)!);
    }
  }
  // 4. Cross hug.
  const based = align === 'baseline' ? baselineLine(env, start, parts) : null;
  if (crossHug && n > 0) {
    const tallest = based?.extent ?? parts.reduce((max, c) => Math.max(max, boxCross(c)), 0);
    cross = heldCross(pc + tallest);
  }

  // The frame's own size, its top-left corner fixed.
  const changed =
    mainAxis === 'horizontal' ? setSize(env, id, main, cross) : setSize(env, id, cross, main);

  // 5. Positions.
  const hasMainFill = !mainHug && parts.some((c) => takesFill(c, mainAxis));
  const offsets = mainPositions(layout, parts.map(boxMain), main, padMain, pm, hasMainFill);
  for (const [index, child] of parts.entries()) {
    const c = boxCross(child);
    let crossAt = padCross;
    if (based !== null) crossAt = padCross + based.tops[index]!;
    else if (align === 'center') crossAt = padCross + (cross - pc - c) / 2;
    else if (align === 'end') crossAt = cross - padCrossEnd - c;
    const offset = offsets[index]!;
    if (mainAxis === 'horizontal') moveBoxTo(env, child, offset, crossAt);
    else moveBoxTo(env, child, crossAt, offset);
  }
  return changed;
}

/** Whether a frame-like node's resize applies constraints (section 4.3, Constraints). */
export function skipsConstraints(tree: WritableTree, node: NodeV8): boolean {
  return tree.layoutAware === true && isFrameLike(node) && autoLayoutOf(node) !== null;
}

/** The rounded mean, never negative (section 5's inference). */
function roundedNonNegative(value: number): number {
  const r = Math.round(value);
  return r > 0 ? r : 0;
}

/**
 * `addAutoLayout`'s inference (V-34 section 5, rule 1) from participant boxes in the frame's
 * space: the direction, the order (indices into `boxes`), the gap and the padding (0 when
 * `wrap`, or with no boxes).
 */
export function inferAutoLayout(
  boxes: readonly Frame[],
  width: number,
  height: number,
  wrap: boolean,
): Readonly<{ layout: AutoLayout; order: number[] }> {
  const n = boxes.length;
  let direction: AutoLayout['direction'] = 'horizontal';
  if (n > 0) {
    const cx = boxes.map((b) => b.x + b.width / 2);
    const cy = boxes.map((b) => b.y + b.height / 2);
    const spreadX = Math.max(...cx) - Math.min(...cx);
    const spreadY = Math.max(...cy) - Math.min(...cy);
    direction = spreadX > spreadY ? 'horizontal' : 'vertical';
  }
  const horizontal = direction === 'horizontal';
  const start = (b: Frame) => (horizontal ? b.x : b.y);
  const size = (b: Frame) => (horizontal ? b.width : b.height);
  const order = boxes.map((_, i) => i).sort((a, b) => start(boxes[a]!) - start(boxes[b]!) || a - b);
  let gap = 0;
  if (n >= 2) {
    let sum = 0;
    for (let i = 1; i < n; i += 1) {
      const prev = boxes[order[i - 1]!]!;
      sum += start(boxes[order[i]!]!) - (start(prev) + size(prev));
    }
    gap = roundedNonNegative(sum / (n - 1));
  }
  let padding: [number, number, number, number] = [0, 0, 0, 0];
  if (n > 0 && !wrap) {
    const minX = Math.min(...boxes.map((b) => b.x));
    const minY = Math.min(...boxes.map((b) => b.y));
    const maxX = Math.max(...boxes.map((b) => b.x + b.width));
    const maxY = Math.max(...boxes.map((b) => b.y + b.height));
    padding = [
      roundedNonNegative(minY),
      roundedNonNegative(width - maxX),
      roundedNonNegative(height - maxY),
      roundedNonNegative(minX),
    ];
  }
  return {
    layout: { direction, gap, padding, primaryAlign: 'start', counterAlign: 'start' },
    order,
  };
}

/** Hug on both axes, keeping an axis that is already `fill` (section 5, rule 1). */
export function hugSizing(node: NodeV8): LayoutSizing {
  const sizing = layoutSizingOf(node);
  return {
    horizontal: sizing.horizontal === 'fill' ? 'fill' : 'hug',
    vertical: sizing.vertical === 'fill' ? 'fill' : 'hug',
  };
}

/** `sizing` with hug axes made fixed (section 4.2, removing auto layout). */
export function unhug(sizing: LayoutSizing): LayoutSizing {
  return {
    horizontal: sizing.horizontal === 'hug' ? 'fixed' : sizing.horizontal,
    vertical: sizing.vertical === 'hug' ? 'fixed' : sizing.vertical,
  };
}
