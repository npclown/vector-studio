import {
  MAX_LAYOUT_SPACING,
  withinLimits,
  type AutoLayout,
  type DocumentV8,
  type Frame,
  type NodeV8,
} from '@vector-studio/model';
import {
  autoLayoutOf,
  insetsOf,
  layoutSizingOf,
  placedLines,
  takesFill,
  type PlacedPart,
} from './auto-layout.js';
import { apply, localTransform, multiply, rotate, type Matrix } from './geometry.js';
import { anyLocked } from './hit-test.js';
import { strokeRoom } from './stroke-room.js';
import { documentTree, spaceOf } from './tree.js';
import type {
  DocumentCommand,
  Modifiers,
  PageCorners,
  PagePoint,
  SpacingDrag,
  SpacingHandles,
} from './types.js';

// V-148 contract (docs/plans/viz-v148-spacing-handles-contract.md): the handles in the paddings
// of a selected auto-layout frame or component and in the spaces between its children, which a
// drag of the select tool turns into the padding and the gap.

/** V148-H1: the shortest side, in screen pixels, of a layer with spacing handles. */
export const SPACING_MIN_SIDE = 64;
/** V148-H2, H3: the least distance, in screen pixels, of a padding handle from its side, and of
 * the handles of two neighbouring spaces. */
export const SPACING_INSET = 16;
/** V148-T1: the pick radius of a spacing handle, in screen pixels. */
export const SPACING_PICK = 8;
/** V148-H3: how far a space or a place may differ from another and still count as the same. */
const SAME = 1e-6;

/** Into the box from each side, in the order of `padding`. */
const INWARD = [
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 0],
] as const;

export type SpacingSide = 0 | 1 | 2 | 3;
const SIDES: readonly SpacingSide[] = [0, 1, 2, 3];

/** A spacing handle: the padding of a side, or the space with this `index` (V148-H3). */
export type SpacingRef =
  Readonly<{ kind: 'padding'; index: SpacingSide }> | Readonly<{ kind: 'gap'; index: number }>;

type Point = Readonly<{ x: number; y: number }>;
/** A handle in the box's own axes. */
type LocalHandle = Readonly<{ ref: SpacingRef; point: Point; band: Frame }>;

/** The layer whose spacing has handles, as a spacing drag reads it at the press. */
export type SpacingTarget = Readonly<{
  id: string;
  layout: AutoLayout;
  /** The padding handles, then those of the spaces: the order of T1's choice at one distance. */
  handles: readonly LocalHandle[];
  /** The node's box to the page, and the sum of the rotations in it. */
  matrix: Matrix;
  turn: number;
}>;

type Extent = Readonly<{ near: number; far: number }>;

/** The extent of `box` on the main axis of `direction`, and with `cross` on the other. */
function extentOf(box: Frame, direction: AutoLayout['direction'], cross = false): Extent {
  return (direction === 'horizontal') !== cross
    ? { near: box.x, far: box.x + box.width }
    : { near: box.y, far: box.y + box.height };
}

/** V148-H3 (1): whether the layout puts the stored gap into every space of `line`. */
function usesGap(node: NodeV8, layout: AutoLayout, lines: Lines, line: Lines[number]): boolean {
  const { direction, gap } = layout;
  const extents = line.map(({ box }) => extentOf(box, direction));
  if (extents.some(({ near }, i) => i > 0 && Math.abs(near - extents[i - 1]!.far - gap) > SAME)) {
    return false;
  }
  if (layout.primaryAlign !== 'spaceBetween') return true;
  if (layoutSizingOf(node)[direction] !== 'hug') {
    return line.some((part) => takesFill(part.node, direction));
  }
  const padding = insetsOf(node, layout);
  const pads = direction === 'horizontal' ? padding[3] + padding[1] : padding[0] + padding[2];
  const lengths = lines.map((parts) =>
    parts.reduce(
      (sum, { box }) => {
        const { near, far } = extentOf(box, direction);
        return sum + (far - near);
      },
      gap * (parts.length - 1),
    ),
  );
  const content = pads + Math.max(...lengths);
  return withinLimits(node, direction, Math.max(0, content)) === content;
}

type Lines = readonly (readonly PlacedPart[])[];

/** The handle of the space between two parts (V148-H3), whichever conditions it meets. */
function gapHandle(
  a: PlacedPart,
  b: PlacedPart,
  index: number,
  across: Extent,
  direction: AutoLayout['direction'],
): LocalHandle {
  const { far } = extentOf(a.box, direction);
  const { near } = extentOf(b.box, direction);
  const main = (far + near) / 2;
  const cross = (across.near + across.far) / 2;
  const start = Math.min(far, near);
  const length = Math.abs(near - far);
  const breadth = across.far - across.near;
  const horizontal = direction === 'horizontal';
  return {
    ref: { kind: 'gap', index },
    point: horizontal ? { x: main, y: cross } : { x: cross, y: main },
    band: horizontal
      ? { x: start, y: across.near, width: length, height: breadth }
      : { x: across.near, y: start, width: breadth, height: length },
  };
}

/** V148-H3: the handles of the spaces. */
function gapHandles(node: NodeV8, layout: AutoLayout, lines: Lines, zoom: number): LocalHandle[] {
  const { direction } = layout;
  const { width, height } = node.frame;
  const handles: LocalHandle[] = [];
  let first = 0;
  for (const line of lines) {
    const across = line.map(({ box }) => extentOf(box, direction, true));
    const extent = {
      near: Math.min(...across.map(({ near }) => near)),
      far: Math.max(...across.map(({ far }) => far)),
    };
    const spaces = line
      .slice(1)
      .map((part, i) => gapHandle(line[i]!, part, first + i, extent, direction));
    first += line.length;
    const mains = spaces.map(({ point }) => (direction === 'horizontal' ? point.x : point.y));
    const dense = mains.some(
      (main, i) => i > 0 && Math.abs(main - mains[i - 1]!) * zoom < SPACING_INSET - SAME,
    );
    if (dense || !usesGap(node, layout, lines, line)) continue;
    handles.push(
      ...spaces.filter(({ point: { x, y } }) => x >= 0 && x <= width && y >= 0 && y <= height),
    );
  }
  return handles;
}

/** V169-K4: the box of `node` inside its stroke room, no side past the opposite one. */
function insideStrokes(node: NodeV8): Frame {
  const { width, height } = node.frame;
  const [top, right, bottom, left] = strokeRoom(node);
  const x = Math.min(left, width);
  const y = Math.min(top, height);
  return { x, y, width: Math.max(0, width - right - x), height: Math.max(0, height - bottom - y) };
}

/** V148-H2: the handle of the padding `value` of `side` of `box`. */
function paddingHandle(
  side: SpacingSide,
  value: number,
  { x, y, width, height }: Frame,
  zoom: number,
): LocalHandle {
  const vertical = side === 0 || side === 2;
  const across = vertical ? height : width;
  const d = Math.min(Math.max(value / 2, SPACING_INSET / zoom), across / 2);
  const depth = Math.min(value, across);
  const at = side === 0 || side === 3 ? d : across - d;
  const start = side === 0 || side === 3 ? 0 : across - depth;
  return {
    ref: { kind: 'padding', index: side },
    point: vertical ? { x: x + width / 2, y: y + at } : { x: x + at, y: y + height / 2 },
    band: vertical
      ? { x, y: y + start, width, height: depth }
      : { x: x + start, y, width: depth, height },
  };
}

/**
 * V148-H1: the target for a selection at `zoom`, or null. The caller checks the tool and the edit
 * modes. During a spacing drag (`dragging`) the size of the box does not matter.
 */
export function spacingTarget(
  document: DocumentV8,
  selection: readonly string[],
  zoom: number,
  dragging = false,
): SpacingTarget | null {
  if (selection.length !== 1) return null;
  const id = selection[0]!;
  const node = document.nodes[id];
  const layout = autoLayoutOf(node);
  if (node === undefined || layout === null || anyLocked(document, selection)) return null;
  const { frame } = node;
  if (!dragging && !(Math.min(frame.width, frame.height) * zoom >= SPACING_MIN_SIDE)) return null;
  const space = spaceOf(documentTree(document), node.parent);
  const inner = insideStrokes(node);
  return {
    id,
    layout,
    handles: [
      ...SIDES.map((side) => paddingHandle(side, layout.padding[side], inner, zoom)),
      ...gapHandles(node, layout, placedLines(document.nodes, node), zoom),
    ],
    matrix: multiply(space.matrix, localTransform(frame, node.rotation)),
    turn: space.rotation + node.rotation,
  };
}

/** V148-H4: the `spacingHandles` query. */
export function spacingHandles(target: SpacingTarget, drag: SpacingDrag | null): SpacingHandles {
  const { id, layout, matrix } = target;
  const placed = ({ point, band: { x, y, width, height } }: LocalHandle) => {
    const band: PageCorners = [
      apply(matrix, x, y),
      apply(matrix, x + width, y),
      apply(matrix, x + width, y + height),
      apply(matrix, x, y + height),
    ];
    return { point: apply(matrix, point.x, point.y), band };
  };
  const of = (kind: SpacingRef['kind']) => target.handles.filter(({ ref }) => ref.kind === kind);
  return {
    id,
    direction: layout.direction,
    gap: layout.gap,
    padding: of('padding').map((handle) => ({
      value: layout.padding[handle.ref.index]!,
      ...placed(handle),
    })),
    gaps: of('gap').map((handle) => ({ index: handle.ref.index, ...placed(handle) })),
    drag,
  };
}

/**
 * V148-T1: the handle a press at `point`, strictly inside the box, takes: the nearest within
 * reach, and at one distance the first in the order of `handles`.
 */
export function spacingHit(
  target: SpacingTarget,
  point: PagePoint,
  zoom: number,
): SpacingRef | null {
  const reach = SPACING_PICK / zoom;
  const tolerance = 1e-9 * Math.max(1, reach);
  let best: SpacingRef | null = null;
  let bestDistance = Infinity;
  for (const handle of target.handles) {
    const { x, y } = apply(target.matrix, handle.point.x, handle.point.y);
    const d = Math.hypot(point.x - x, point.y - y);
    if (d > reach || d >= bestDistance - tolerance) continue;
    best = handle.ref;
    bestDistance = d;
  }
  return best;
}

/** The sides a drag of `ref` writes with these keys (V148-T2), in the order of `padding`. */
export function spacingSides(ref: SpacingRef, { alt, shift }: Modifiers): readonly SpacingSide[] {
  if (ref.kind === 'gap') return [];
  if (!alt) return [ref.index];
  return shift ? SIDES : SIDES.filter((side) => side % 2 === ref.index % 2);
}

/** The value `document` holds for `ref` of node `id`, never `-0`. */
export function spacingValue(document: DocumentV8, id: string, ref: SpacingRef): number {
  const layout = autoLayoutOf(document.nodes[id]);
  if (layout === null) return 0;
  return (ref.kind === 'gap' ? layout.gap : layout.padding[ref.index]) + 0;
}

/** The line that holds the space `index` in `document`, and the middle of the space. */
function spaceIn(
  document: DocumentV8,
  id: string,
  first: string | null,
  index: number,
): Readonly<{ line: readonly string[]; at: number; middle: number }> | null {
  const node = document.nodes[id];
  const layout = autoLayoutOf(node);
  if (node === undefined || layout === null) return null;
  let start = 0;
  for (const line of placedLines(document.nodes, node)) {
    const at = first === null ? index - start : line.findIndex((part) => part.node.id === first);
    start += line.length;
    if (at < 0 || at >= line.length) continue;
    const next = line[at + 1];
    if (next === undefined) return null;
    const { far } = extentOf(line[at]!.box, layout.direction);
    const { near } = extentOf(next.box, layout.direction);
    return { line: line.map((part) => part.node.id), at, middle: (far + near) / 2 };
  }
  return null;
}

/**
 * V148-T2: which way the handle of the space `index` moves along the main axis when the gap
 * grows, found by laying the frame out with a gap one larger, or one smaller where that is
 * refused or changes the line. `trial` gives the document of the press after a command, or null.
 */
export function gapDirection(
  document: DocumentV8,
  id: string,
  index: number,
  trial: (command: DocumentCommand) => DocumentV8 | null,
): 1 | -1 {
  const press = spaceIn(document, id, null, index);
  const gap = autoLayoutOf(document.nodes[id])?.gap;
  if (press === null || gap === undefined) return 1;
  for (const step of [1, -1]) {
    const tried = trial({ type: 'setLayout', ids: [id], autoLayout: { gap: gap + step } });
    const moved = tried === null ? null : spaceIn(tried, id, press.line[press.at]!, index);
    if (moved === null || moved.line.length !== press.line.length) continue;
    if (moved.line.some((part, i) => part !== press.line[i])) continue;
    return (moved.middle - press.middle) * step < -SAME ? -1 : 1;
  }
  return 1;
}

/**
 * V148-T2, T3: the command of a drag of `ref` from `start` to `point`, or null when it leaves
 * every written value as at the press, so that the document of the press is restored.
 * `direction` is `gapDirection` for a gap.
 */
export function spacingDrag(
  target: SpacingTarget,
  ref: SpacingRef,
  direction: 1 | -1,
  start: PagePoint,
  point: PagePoint,
  modifiers: Modifiers,
): DocumentCommand | null {
  const { id, layout, turn } = target;
  const local = rotate(-turn, point.x - start.x, point.y - start.y);
  const steps = modifiers.shift && (ref.kind === 'gap' || !modifiers.alt);
  const moved = (before: number, by: number, least: number) => {
    const value = steps ? 10 * Math.round((before + by) / 10) : Math.round(before + by);
    return Math.min(Math.max(value, least), MAX_LAYOUT_SPACING) + 0;
  };
  if (ref.kind === 'gap') {
    const t = layout.direction === 'horizontal' ? local.x : local.y;
    const gap = moved(layout.gap, direction * t, -MAX_LAYOUT_SPACING);
    if (Math.abs(t) < 0.5 || gap === layout.gap) return null;
    return { type: 'setLayout', ids: [id], autoLayout: { gap } };
  }
  const [nx, ny] = INWARD[ref.index];
  const t = local.x * nx + local.y * ny;
  const value = moved(layout.padding[ref.index], t, 0);
  const sides = spacingSides(ref, modifiers);
  if (Math.abs(t) < 0.5 || sides.every((side) => layout.padding[side] === value)) return null;
  const [top, right, bottom, left] = SIDES.map((side) =>
    sides.includes(side) ? value : layout.padding[side] + 0,
  );
  return {
    type: 'setLayout',
    ids: [id],
    autoLayout: { padding: [top!, right!, bottom!, left!] },
  };
}
