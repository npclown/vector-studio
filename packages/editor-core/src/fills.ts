import {
  isImagePaint,
  type Effect,
  type Fill,
  type FillPaint,
  type NodeV8,
  type Stroke,
} from '@vector-studio/model';
import { hasHeadedEnd, showsHeads } from './path-ends.js';
import { spreadSceneBound } from './shadow-spread.js';
import { layerStrokes } from './strokes.js';

// V-35 contract (docs/plans/viz-v35-fills-blend-contract.md), section 2: helpers over a node's
// `fills`, which replace v7's single `fill`.

/** V35-S1: the one fill a paint becomes (visible, opacity 1, `normal`). */
export function paintFill(paint: FillPaint): Fill {
  return { paint, visible: true, opacity: 1, blendMode: 'normal' };
}

/** V35-S5: the fills that `fill: paint | null` stands for. */
export function fillsOf(paint: FillPaint | null): Fill[] {
  return paint === null ? [] : [paintFill(paint)];
}

/** A node's fills, `[]` for a type without them. */
export function nodeFills(node: NodeV8 | undefined): readonly Fill[] {
  return node !== undefined && 'fills' in node ? node.fills : [];
}

/**
 * V56-R1: the image table keys `node` names: those of its own fills and, for an instance, of the
 * fills its overrides hold.
 */
export function imageKeys(node: NodeV8 | undefined): readonly string[] {
  if (node === undefined) return [];
  const keys: string[] = [];
  const add = (fills: readonly Fill[] | undefined) => {
    for (const { paint } of fills ?? []) if (isImagePaint(paint)) keys.push(paint.image);
  };
  if ('fills' in node) add(node.fills);
  else if (node.type === 'instance' && node.overrides !== undefined) {
    for (const override of Object.values(node.overrides)) add(override.fills);
  }
  return keys;
}

/** V35-R5: whether a fill draws (visible, opacity above 0). */
export function fillDraws(fill: Fill): boolean {
  return fill.visible && fill.opacity > 0;
}

/**
 * Whether the node's fill area takes part in hit testing: any visible fill, as Figma does, at
 * any opacity (a fill at 0 % stays clickable).
 */
export function hasVisibleFill(fills: readonly Fill[]): boolean {
  return fills.some((fill) => fill.visible);
}

/** The default `blendMode` of a new node of `type` (V35-S1). */
export function defaultBlendMode(type: string): 'normal' | 'passThrough' {
  return type === 'group' ||
    type === 'maskGroup' ||
    type === 'frame' ||
    type === 'symbol' ||
    type === 'symbolSet' ||
    type === 'section' ||
    type === 'instance'
    ? 'passThrough'
    : 'normal';
}

/** The fills of `fills` that draw (V35-R5). */
export function drawingFills(fills: readonly Fill[]): number {
  let count = 0;
  for (const fill of fills) if (fillDraws(fill)) count += 1;
  return count;
}

/**
 * Scene nodes of a frame unit (frame, symbol, or an instance with its source's fills and
 * strokes): the outer and content nodes, one background per drawing fill (V35-P3) and one border
 * per stroke (V86-R2).
 */
export function frameSceneCount(
  fills: readonly Fill[],
  strokes: readonly Stroke[],
  effects?: readonly Effect[],
): number {
  // V109-R5: the shadow nodes of a unit whose shadows have a spread, as an upper bound.
  return 2 + drawingFills(fills) + strokes.length + spreadSceneBound('frame', effects);
}

/**
 * Scene nodes a leaf projects as (V35-P1, P2): one, or its container, a leaf per drawing fill
 * and one per stroke when it has more than one drawing fill, a non-normal one, more than one
 * stroke (V86-R1), a stroke with uneven sides (V167-K2, which an empty box does not draw), or a
 * path's stroke that shows a head (V168-K2).
 */
export function leafSceneCount(node: NodeV8): number {
  if (node.type === 'frame' || node.type === 'symbol') return 1;
  const strokes = layerStrokes(node);
  let drawing = 0;
  let blended = false;
  for (const fill of nodeFills(node)) {
    if (!fillDraws(fill)) continue;
    drawing += 1;
    if (fill.blendMode !== 'normal') blended = true;
  }
  // V109-R5: a rectangle or ellipse whose shadows have a spread is a container too.
  const shadows =
    node.type === 'rectangle' || node.type === 'ellipse'
      ? spreadSceneBound('leaf', node.effects)
      : 0;
  // A bound width can make the sides uneven in a mode that an instance shows (V167-E2).
  const varies =
    node.type === 'rectangle' &&
    node.bindings?.strokeWidth !== undefined &&
    node.stroke?.sides !== undefined;
  // V168-K2: a bound width can show the heads in one mode and not in another.
  const headed =
    strokes.length > 0 &&
    hasHeadedEnd(node) &&
    (node.bindings?.strokeWidth !== undefined ||
      strokes.some((stroke) => showsHeads(node, stroke)));
  const plain = strokes.length <= 1 && strokes[0]?.sides === undefined && !varies && !headed;
  if (shadows === 0 && drawing <= 1 && !blended && plain) return 1;
  return 1 + drawing + strokes.length + shadows;
}
