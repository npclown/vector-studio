import {
  strokeSideWidths,
  type Command,
  type NodeV8,
  type Stroke,
  type StrokePatch,
  type StrokeSide,
} from '@vector-studio/react';
import { numberText } from './appearance-model.js';
import { modelIndex } from './fill-model.js';

// V-86 contract (docs/plans/viz-v86-multiple-strokes-contract.md), section 5: the pure side of the
// appearance panel's Stroke list, unit tested without a DOM. The model counts strokes from the
// bottom; the panel lists them top first, as the Fill list does.

/** The most strokes a layer holds (V86-S1, `MAX_STROKES`). */
export const PANEL_MAX_STROKES = 16;

/** The stroke `+` replaces a mixed selection's strokes with: the editor's default for shapes. */
export const PANEL_DEFAULT_STROKE: Stroke = Object.freeze({
  color: Object.freeze({ r: 0, g: 0, b: 0, a: 1 }),
  width: 1,
  cap: 'butt',
  join: 'round',
  miterLimit: 4,
  dash: null,
});

type StrokeHolder = Extract<NodeV8, { stroke: Stroke | null }>;

/** The selected nodes that take strokes. */
export const strokeHolders = (nodes: readonly NodeV8[]): readonly StrokeHolder[] =>
  nodes.filter((node): node is StrokeHolder => 'stroke' in node);

/** A node's strokes, bottom first; `[]` for a type without them. */
export function strokesOf(node: NodeV8): readonly Stroke[] {
  if (!('stroke' in node) || node.stroke === null) return [];
  return [node.stroke, ...(node.moreStrokes ?? [])];
}

/**
 * V86-U1: `single` when each holder has at most one stroke, which edits as one row with mixed
 * values; the shared list when all have the same two or more; else mixed.
 */
export type StrokeView =
  | Readonly<{ state: 'single' }>
  | Readonly<{ state: 'list'; strokes: readonly Stroke[] }>
  | Readonly<{ state: 'mixed' }>;

export function strokeView(holders: readonly NodeV8[]): StrokeView {
  const lists = holders.map(strokesOf);
  if (lists.every((strokes) => strokes.length <= 1)) return { state: 'single' };
  const text = JSON.stringify(lists[0]);
  return lists.every((strokes) => JSON.stringify(strokes) === text)
    ? { state: 'list', strokes: lists[0]! }
    : { state: 'mixed' };
}

const ids = (nodes: readonly { id: string }[]): string[] => nodes.map((node) => node.id);

export const addStrokeCommand = (nodes: readonly { id: string }[]): Command => ({
  type: 'addStroke',
  ids: ids(nodes),
});

/** The mixed `+`: the strokes of every selected holder become one default stroke. */
export const replaceStrokesCommand = (nodes: readonly { id: string }[]): Command => ({
  type: 'setStyle',
  ids: ids(nodes),
  style: { strokes: [PANEL_DEFAULT_STROKE] },
});

export const setStrokeCommand = (
  nodes: readonly { id: string }[],
  index: number,
  patch: StrokePatch,
): Command => ({ type: 'setStroke', ids: ids(nodes), index, patch });

export const removeStrokeCommand = (nodes: readonly { id: string }[], index: number): Command => ({
  type: 'removeStroke',
  ids: ids(nodes),
  index,
});

/** Moves the stroke at display position `position` one place up or down; null at the end. */
export function moveStrokeCommand(
  nodes: readonly { id: string }[],
  count: number,
  position: number,
  direction: 'up' | 'down',
): Command | null {
  const to = position + (direction === 'up' ? -1 : 1);
  if (to < 0 || to >= count) return null;
  return {
    type: 'moveStroke',
    ids: ids(nodes),
    from: modelIndex(count, position),
    to: modelIndex(count, to),
  };
}

// V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), section 8: the "Sides" menu and the
// width of each side.

/** The sides in the order of their fields. */
export const SIDES = ['top', 'right', 'bottom', 'left'] as const;
/** The options of "Sides" (V167-P1). */
export const SIDE_CHOICES = ['all', ...SIDES, 'custom'] as const;
export type SideChoice = (typeof SIDE_CHOICES)[number];

const BOX_TYPES: ReadonlySet<NodeV8['type']> = new Set([
  'rectangle',
  'frame',
  'symbol',
  'symbolSet',
  'section',
]);

/** Whether the sides of a stroke have an effect on `node` (V167-S3). */
export const takesStrokeSides = ({ type }: NodeV8): boolean => BOX_TYPES.has(type);

/** Whether one side of `stroke` on `node` is wider than 0 (V167-S3). */
export const strokeHasWidth = (node: NodeV8, stroke: Stroke): boolean =>
  takesStrokeSides(node)
    ? Object.values(strokeSideWidths(stroke)).some((width) => width > 0)
    : stroke.width > 0;

/** What "Sides" shows for one stroke of a box layer (V167-P1). */
export function sideChoice({ sides }: Stroke): SideChoice {
  if (sides === undefined) return 'all';
  const only = SIDES.find((side) =>
    SIDES.every((other) => sides[other] === (other === side ? undefined : 0)),
  );
  return only ?? 'custom';
}

/** The value whose text all of `values` share, or null. */
const shared = (values: readonly (number | null)[]): number | null =>
  values.every((value) => value !== null) && new Set(values.map(numberText)).size === 1
    ? values[0]!
    : null;

/** What the width and side controls of one stroke group show; null numbers are mixed. */
export type SidesView = Readonly<{
  /** The layers that take sides; the controls show when there is one. */
  boxes: readonly NodeV8[];
  /** The choice the box layers share, or null. */
  choice: SideChoice | null;
  /** Whether a box layer is on "Custom", whose sides a typed "Width" ends (V167-P3). */
  custom: boolean;
  width: number | null;
  sides: Readonly<Record<StrokeSide, number | null>>;
  /** Whether a layer's stroke can follow a width variable (V167-E2). */
  bindable: boolean;
}>;

/** The view of `strokes`, one of each of `nodes`. */
export function sidesView(nodes: readonly NodeV8[], strokes: readonly Stroke[]): SidesView {
  const boxes = nodes.filter(takesStrokeSides);
  const held = strokes.filter((_, i) => takesStrokeSides(nodes[i]!));
  const choices = new Set(held.map(sideChoice));
  const widths = held.map(strokeSideWidths);
  const isCustom = (stroke: Stroke, i: number) =>
    takesStrokeSides(nodes[i]!) && sideChoice(stroke) === 'custom';
  const side = (key: StrokeSide) => shared(widths.map((width) => width[key]));
  return {
    boxes,
    choice: choices.size === 1 ? [...choices][0]! : null,
    custom: choices.has('custom'),
    width: shared(
      strokes.map((stroke, i) =>
        isCustom(stroke, i) ? shared(Object.values(strokeSideWidths(stroke))) : stroke.width,
      ),
    ),
    sides: { top: side('top'), right: side('right'), bottom: side('bottom'), left: side('left') },
    bindable: strokes.some(
      ({ sides }, i) =>
        !takesStrokeSides(nodes[i]!) || SIDES.some((key) => sides?.[key] === undefined),
    ),
  };
}

/** V167-P2: the patch of a choice; leaving "Custom" keeps the one width that "Width" shows. */
export function sideChoicePatch(view: SidesView, choice: SideChoice): StrokePatch {
  if (choice === 'custom') return { sides: 'own' };
  const width = view.choice === 'custom' && view.width !== null ? { width: view.width } : {};
  if (choice === 'all') return { ...width, sides: null };
  const sides = Object.fromEntries(SIDES.map((side) => [side, side === choice ? null : 0]));
  return { ...width, sides };
}

/** V167-P3: the patch of a typed "Width", one width for the whole stroke. */
export const strokeWidthPatch = (view: SidesView, width: number): StrokePatch =>
  view.custom ? { width, sides: null } : { width };
