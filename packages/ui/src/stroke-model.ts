import type { Command, NodeV8, Stroke, StrokePatch } from '@vector-studio/react';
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

/** The label prefix of the group at display position `position`: "Stroke", "Stroke 2"... */
export const strokePrefix = (position: number): string =>
  position === 0 ? 'Stroke' : `Stroke ${position + 1}`;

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
