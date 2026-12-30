import type { CornerRadii, DocumentV8, Effect, Fill, NodeV8, Stroke } from '@vector-studio/model';
import { isImagePaint } from '@vector-studio/model';
import { sideReach, widerSides } from './stroke-band.js';

// V-109 contract (docs/plans/viz-v109-shadow-spread-contract.md): which layers show a shadow's
// spread (V109-R1), and the outline their shadows are drawn from (section 3). Pure document data;
// the projector builds the scene nodes.

type Shadow = Extract<Effect, { kind: 'dropShadow' | 'innerShadow' }>;

/** A shadow's spread; absent is 0 (V109-S1). */
export function spreadOf(effect: Effect): number {
  return (effect.kind === 'dropShadow' || effect.kind === 'innerShadow') &&
    effect.spread !== undefined
    ? effect.spread
    : 0;
}

/** What V109-R1 reads of a layer: its shape, box, drawn fills and drawn effects. */
export type SpreadSubject = Readonly<{
  shape: 'rectangle' | 'ellipse' | 'frame';
  width: number;
  height: number;
  fills: readonly Fill[];
  effects: readonly Effect[];
}>;

/**
 * V109-R1 without the projection's part: the box has two sides above 0, a fill draws, no visible
 * background blur, and a visible shadow has a spread other than 0. With `inner` false (a
 * projector below `'v1'`) only a drop shadow's spread counts.
 */
export function showsSpread(subject: SpreadSubject, inner = true): boolean {
  if (!(subject.width > 0 && subject.height > 0)) return false;
  // A fill draws (V35-R5's `fillDraws`) and is not a fully transparent colour.
  if (!(fillCoverage(subject.fills) > 0)) return false;
  let spread = false;
  for (const effect of subject.effects) {
    if (!effect.visible) continue;
    if (effect.kind === 'backgroundBlur') return false;
    if (effect.kind === 'innerShadow' && !inner) continue;
    if (spreadOf(effect) !== 0) spread = true;
  }
  return spread;
}

/**
 * The V109-R1 subject of a document node, or null for a type that never shows spread: a
 * rectangle or ellipse; a frame or component that clips its content; an instance of such a
 * component, with the fills it draws (its override of the source's own, V37-X1, or the source's)
 * and its own effects or else its source's (E41-S10).
 */
export function spreadSubject(
  nodeAt: (id: string) => NodeV8 | undefined,
  node: NodeV8,
): SpreadSubject | null {
  const { width, height } = node.frame;
  switch (node.type) {
    case 'rectangle':
    case 'ellipse':
      return { shape: node.type, width, height, fills: node.fills, effects: node.effects };
    case 'frame':
    case 'symbol':
      return node.clipContent === false
        ? null
        : { shape: 'frame', width, height, fills: node.fills, effects: node.effects };
    case 'instance': {
      const source = nodeAt(node.symbol);
      if (source?.type !== 'symbol' || source.clipContent === false) return null;
      const own =
        node.overrides !== undefined && Object.hasOwn(node.overrides, source.id)
          ? node.overrides[source.id]
          : undefined;
      return {
        shape: 'frame',
        width,
        height,
        fills: own?.fills ?? source.fills,
        effects: node.effects.length > 0 ? node.effects : source.effects,
      };
    }
    default:
      return null;
  }
}

/** Whether document node `node` meets V109-R1's conditions on the layer itself. */
export function nodeShowsSpread(document: DocumentV8, node: NodeV8): boolean {
  const subject = spreadSubject(nodeIn(document), node);
  return subject !== null && showsSpread(subject);
}

const nodeIn = (document: DocumentV8) => (id: string) =>
  Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;

/**
 * An upper bound on the scene nodes V109-R5 adds for `effects` on a layer of `shape`, whatever
 * its fills and box: 0 without a spread, else the body, one per drop shadow and per inner shadow
 * one in a frame unit and three otherwise.
 */
export function spreadSceneBound(
  shape: 'frame' | 'leaf',
  effects: readonly Effect[] | undefined,
): number {
  if (effects === undefined) return 0;
  if (!effects.some((effect) => effect.visible && spreadOf(effect) !== 0)) return 0;
  let count = 1;
  for (const effect of effects) {
    if (!effect.visible) continue;
    if (effect.kind === 'dropShadow') count += 1;
    else if (effect.kind === 'innerShadow') count += shape === 'frame' ? 1 : 3;
  }
  return count;
}

/**
 * V109-R5b: what the document's depth rules count for a layer, read conservatively: its type and
 * its visible shadows only, whatever its fills, box and other effects (an instance's fill
 * override can change those without touching the instance's source). `body` when a visible
 * shadow has a spread, so its content may sit in R5's body; `inner` when it is then a rectangle
 * or ellipse with a visible inner shadow, whose path sits one clip level down; `frameInner` when
 * it is then a frame unit with one, whose path sits inside the body.
 */
export function spreadLevels(
  nodeAt: (id: string) => NodeV8 | undefined,
  node: NodeV8,
): Readonly<{ body: boolean; inner: boolean; frameInner: boolean }> {
  const subject = spreadSubject(nodeAt, node);
  const body =
    subject !== null && subject.effects.some((effect) => effect.visible && spreadOf(effect) !== 0);
  const inner =
    body && subject.effects.some((effect) => effect.visible && effect.kind === 'innerShadow');
  return {
    body,
    inner: inner && subject.shape !== 'frame',
    frameInner: inner && subject.shape === 'frame',
  };
}

/**
 * V109-C3: whether `node` has a visible shadow at `index` whose spread is not 0 and does not show.
 */
export function spreadIgnored(document: DocumentV8, node: NodeV8, index: number): boolean {
  const effect = node.effects[index];
  if (effect === undefined || !effect.visible || spreadOf(effect) === 0) return false;
  return !nodeShowsSpread(document, node);
}

/** The visible shadows of `effects` with their index in the list. */
export function visibleShadows(
  effects: readonly Effect[],
  inner = true,
): readonly Readonly<{ effect: Shadow; index: number }>[] {
  return effects.flatMap((effect, index) =>
    effect.visible && (effect.kind === 'dropShadow' || (effect.kind === 'innerShadow' && inner))
      ? [{ effect, index }]
      : [],
  );
}

/** A box in the layer's own space with its corner radii (ignored for an ellipse). */
export type OutlineBox = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
  radii: CornerRadii;
}>;

/** How far the strokes reach outside the box, and whether those that reach it join round. */
export function strokeReach(strokes: readonly Stroke[]): Readonly<{ g: number; round: boolean }> {
  let g = 0;
  let round = true;
  for (const stroke of strokes) {
    if (!(stroke.width > 0)) continue;
    const reach =
      stroke.align === 'outside' ? stroke.width : stroke.align === 'inside' ? 0 : stroke.width / 2;
    if (reach > g) {
      g = reach;
      round = stroke.join === 'round';
    } else if (reach === g && stroke.join !== 'round') {
      round = false;
    }
  }
  return { g, round: g > 0 && round };
}

/** Radii scaled together until neighbours fit the box (the projector's `clampedRadii`). */
function fitted(radii: CornerRadii, width: number, height: number): CornerRadii {
  const [tl, tr, br, bl] = radii;
  let f = 1;
  for (const [size, sum] of [
    [width, tl + tr],
    [width, bl + br],
    [height, tl + bl],
    [height, tr + br],
  ] as const) {
    if (sum > 0) f = Math.min(f, size / sum);
  }
  return f === 1 ? radii : [tl * f, tr * f, br * f, bl * f];
}

/**
 * V167-E7: `layerOutline` with a sided stroke among `strokes`: each side of the box grows by the
 * largest reach there, a round corner by the smaller growth of its two sides.
 */
function sidedOutline(
  width: number,
  height: number,
  [tl, tr, br, bl]: CornerRadii,
  strokes: readonly Stroke[],
): OutlineBox {
  const { g } = strokeReach(strokes.filter(({ sides }) => sides === undefined));
  const { top, right, bottom, left } = strokes
    .filter(({ sides }) => sides !== undefined)
    .map((stroke) => sideReach(stroke).outset)
    .reduce(widerSides, { top: g, right: g, bottom: g, left: g });
  const corner = (r: number, a: number, b: number) => (r > 0 ? r + Math.min(a, b) : 0);
  return {
    x: 0 - left,
    y: 0 - top,
    width: width + left + right,
    height: height + top + bottom,
    radii: [
      corner(tl, top, left),
      corner(tr, top, right),
      corner(br, bottom, right),
      corner(bl, bottom, left),
    ],
  };
}

/**
 * Section 3: the outline of a `width × height` box with drawn radii `radii`, under `strokes` as
 * the layer draws them (`drawnStrokes`).
 */
export function layerOutline(
  width: number,
  height: number,
  radii: CornerRadii,
  strokes: readonly Stroke[],
): OutlineBox {
  if (strokes.some(({ sides }) => sides !== undefined)) {
    return sidedOutline(width, height, radii, strokes);
  }
  const { g, round } = strokeReach(strokes);
  const corner = (r: number) => (r > 0 ? r + g : round ? g : 0);
  const [tl, tr, br, bl] = radii;
  return {
    x: 0 - g,
    y: 0 - g,
    width: width + 2 * g,
    height: height + 2 * g,
    radii: [corner(tl), corner(tr), corner(br), corner(bl)],
  };
}

/**
 * Section 3: `outline` grown by `d` (shrunk below 0), or null when a side would be 0 or less. A
 * corner radius grows as CSS `box-shadow` has it and is then fitted to the new box.
 */
export function grownOutline(outline: OutlineBox, d: number): OutlineBox | null {
  const width = outline.width + 2 * d;
  const height = outline.height + 2 * d;
  if (!(width > 0 && height > 0)) return null;
  const corner = (r: number) => {
    if (r === 0 || d === 0) return r;
    if (d < 0) return Math.max(0, r + d);
    return r >= d ? r + d : r + d * (1 + (r / d - 1) ** 3);
  };
  const [tl, tr, br, bl] = outline.radii;
  return {
    x: outline.x - d,
    y: outline.y - d,
    width,
    height,
    radii: fitted([corner(tl), corner(tr), corner(br), corner(bl)], width, height),
  };
}

/** V109-R3: the coverage `1 − ∏(1 − aᵢ)` of the fills that draw. */
export function fillCoverage(fills: readonly Fill[]): number {
  let through = 1;
  for (const fill of fills) {
    if (!(fill.visible && fill.opacity > 0)) continue;
    const { paint } = fill;
    const alpha = isImagePaint(paint) || 'stops' in paint ? 1 : paint.a;
    through *= 1 - fill.opacity * alpha;
  }
  return 1 - through;
}

/** V109-R4: how far the inner shadow's rectangle reaches past the outline. */
export function innerReach(effect: Shadow): number {
  return (
    1.5 * effect.radius +
    Math.max(Math.abs(effect.offsetX), Math.abs(effect.offsetY)) +
    Math.max(0, 0 - spreadOf(effect)) +
    2
  );
}
