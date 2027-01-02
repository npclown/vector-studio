import {
  MAX_EFFECT_OFFSET,
  MAX_EFFECT_RADIUS,
  MAX_EFFECT_SPREAD,
  MAX_GRID_SIZE,
  MAX_GRID_VALUE,
  MAX_IMAGE_SCALE,
  MAX_LAYOUT_LIMIT,
  MAX_LAYOUT_SPACING,
  MAX_TEXT_SIZE,
  MIN_IMAGE_SCALE,
  sameTextStyle,
  type AutoLayout,
  type DocumentV8,
  type Effect,
  type Fill,
  type Frame,
  type LayoutGrid,
  type LayoutLimits,
  type NodeV8,
  type Stroke,
  type StrokeSides,
  type TextRun,
} from '@vector-studio/model';
import { arranged, unchangedResult, type Finish } from './arrange.js';
import { autoLayoutOf, isAbsolute, layoutSizingOf, unhug } from './auto-layout.js';
import { Draft, fail, withSizing } from './draft.js';
import {
  isPoint,
  refusedSection,
  success,
  type EditContext,
  type EditResult,
} from './edit-support.js';
import { apply, invertRigid } from './geometry.js';
import { boundsOf } from './hit-test.js';
import { scaledSpacing } from './text.js';
import { spaceOf, subtree } from './tree.js';
import type { DocumentCommand, PagePoint } from './types.js';

// The scale command (V-108 contract, section 2): a uniform scale of whole subtrees, with every
// value that is measured in page units. Ordinary resizing (`resize.ts`) changes boxes only.

/** The range of a scale factor (V108-E1); the scale tool holds its drag to it (V108-T3). */
export const MIN_SCALE_FACTOR = 0.01;
export const MAX_SCALE_FACTOR = 100;

const within = (value: number, least: number, most: number) =>
  Math.min(most, Math.max(least, value));

/** V167-E3: the own widths of a stroke's sides scale as its width does. */
function scaledSides(sides: StrokeSides, k: number): StrokeSides {
  return Object.fromEntries(Object.entries(sides).map(([side, width]) => [side, width * k]));
}

function scaledStroke(stroke: Stroke, k: number): Stroke {
  return {
    ...stroke,
    width: stroke.width * k,
    ...(stroke.sides === undefined ? {} : { sides: scaledSides(stroke.sides, k) }),
    dash:
      stroke.dash === null
        ? null
        : { pattern: stroke.dash.pattern.map((entry) => entry * k), phase: stroke.dash.phase * k },
  };
}

function scaledEffect(effect: Effect, k: number): Effect {
  const radius = Math.min(MAX_EFFECT_RADIUS, effect.radius * k);
  if (effect.kind === 'layerBlur' || effect.kind === 'backgroundBlur') return { ...effect, radius };
  return {
    ...effect,
    offsetX: within(effect.offsetX * k, -MAX_EFFECT_OFFSET, MAX_EFFECT_OFFSET),
    offsetY: within(effect.offsetY * k, -MAX_EFFECT_OFFSET, MAX_EFFECT_OFFSET),
    radius,
    // V-109: an absent spread is 0 and stays absent.
    ...(effect.spread !== undefined && {
      spread: within(effect.spread * k, -MAX_EFFECT_SPREAD, MAX_EFFECT_SPREAD),
    }),
  };
}

/** Run sizes times `k`, held at the greatest size; runs made equal by that merge (V108-E5). */
function scaledRuns(runs: readonly TextRun[], k: number): TextRun[] {
  const merged: TextRun[] = [];
  for (const run of runs) {
    const next = { ...run, size: Math.min(MAX_TEXT_SIZE, run.size * k) };
    const last = merged[merged.length - 1];
    if (last !== undefined && sameTextStyle(last, next)) {
      merged[merged.length - 1] = { ...last, text: last.text + next.text };
    } else {
      merged.push(next);
    }
  }
  return merged;
}

function scaledLayout(layout: AutoLayout, k: number): AutoLayout {
  const spacing = (value: number) => within(value * k, -MAX_LAYOUT_SPACING, MAX_LAYOUT_SPACING);
  const [top, right, bottom, left] = layout.padding.map((value) =>
    Math.min(MAX_LAYOUT_SPACING, value * k),
  );
  return {
    ...layout,
    gap: spacing(layout.gap),
    padding: [top!, right!, bottom!, left!],
    ...(layout.counterGap === undefined ? {} : { counterGap: spacing(layout.counterGap) }),
  };
}

function scaledLimits(limits: LayoutLimits, k: number): LayoutLimits {
  const out: { -readonly [K in keyof LayoutLimits]: number } = {};
  for (const key of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'] as const) {
    const value = limits[key];
    if (value === undefined) continue;
    // A maximum is at least 1 in the model (V78-S3).
    const least = key === 'maxWidth' || key === 'maxHeight' ? 1 : 0;
    out[key] = within(value * k, least, MAX_LAYOUT_LIMIT);
  }
  return out;
}

function scaledGrid(grid: LayoutGrid, k: number): LayoutGrid {
  if (grid.type === 'grid') return { ...grid, size: Math.min(MAX_GRID_SIZE, grid.size * k) };
  const band = (value: number) => Math.min(MAX_GRID_VALUE, value * k);
  return { ...grid, size: band(grid.size), gutter: band(grid.gutter), offset: band(grid.offset) };
}

function scaledFill(fill: Fill, k: number): Fill {
  const { paint } = fill;
  if (!('kind' in paint) || paint.kind !== 'image') return fill;
  return {
    ...fill,
    paint: { ...paint, scale: within(paint.scale * k, MIN_IMAGE_SCALE, MAX_IMAGE_SCALE) },
  };
}

/**
 * `node` with its own page-unit values times `k` (V108-E3), each held inside its field's range
 * (V108-E5). Its frame, and the values of V108-E4, stay; so do an instance's overrides (V108-E8).
 */
export function scaleFields(node: NodeV8, k: number): NodeV8 {
  const next: Record<string, unknown> = { ...node };
  if ('stroke' in node && node.stroke !== null) next.stroke = scaledStroke(node.stroke, k);
  if ('moreStrokes' in node && node.moreStrokes !== undefined) {
    next.moreStrokes = node.moreStrokes.map((stroke) => scaledStroke(stroke, k));
  }
  if ('cornerRadii' in node && node.cornerRadii !== undefined) {
    next.cornerRadii = node.cornerRadii.map((radius) => radius * k);
  }
  // V170-P4: a product that is not above 0 is no radius.
  if (node.type === 'path' && node.shape?.kind === 'polygon' && node.shape.radius !== undefined) {
    const { radius, ...sharp } = node.shape;
    next.shape = radius * k > 0 ? { ...node.shape, radius: radius * k } : sharp;
  }
  if (node.effects.length > 0) next.effects = node.effects.map((effect) => scaledEffect(effect, k));
  if (node.type === 'text') {
    next.runs = scaledRuns(node.runs, k);
    // V115-E3, V161-H4.
    const { paragraphSpacing, lineHeightPx } = scaledSpacing(node, k);
    if (paragraphSpacing === undefined) delete next.paragraphSpacing;
    else next.paragraphSpacing = paragraphSpacing;
    if (lineHeightPx !== undefined) next.lineHeightPx = lineHeightPx;
  }
  if ('autoLayout' in node && node.autoLayout !== undefined) {
    next.autoLayout = scaledLayout(node.autoLayout, k);
  }
  if (node.layoutLimits !== undefined) next.layoutLimits = scaledLimits(node.layoutLimits, k);
  if ('layoutGrids' in node && node.layoutGrids !== undefined) {
    next.layoutGrids = node.layoutGrids.map((grid) => scaledGrid(grid, k));
  }
  if ('fills' in node && node.fills.length > 0) {
    next.fills = node.fills.map((fill) => scaledFill(fill, k));
  }
  return next as NodeV8;
}

const times = ({ x, y, width, height }: Frame, k: number): Frame => ({
  x: x * k,
  y: y * k,
  width: width * k,
  height: height * k,
});

/**
 * Scales the subtrees of `roots` by `k` about the page point `origin` (V108-E2 to E8). Each root
 * must be in `draft` and no root inside another. Groups above a root refit in `finish`.
 */
function scaleRoots(draft: Draft, roots: readonly string[], k: number, origin: PagePoint): void {
  for (const root of roots) {
    const top = draft.node(root)!;
    const parent = draft.node(top.parent);
    const inverse = invertRigid(spaceOf(draft, top.parent).matrix);
    const o = draft.page(top.parent) === undefined ? apply(inverse, origin.x, origin.y) : origin;
    // The frame is the unrotated box about the centre, so its corner maps as the centre does.
    let placed: NodeV8 = {
      ...top,
      frame: {
        x: o.x + k * (top.frame.x - o.x),
        y: o.y + k * (top.frame.y - o.y),
        width: top.frame.width * k,
        height: top.frame.height * k,
      },
    };
    if (autoLayoutOf(parent) !== null && !isAbsolute(top)) {
      // V108-E7: the layout would give a `fill` axis its old size back.
      const sizing = layoutSizingOf(top);
      const fixed = (axis: 'horizontal' | 'vertical') =>
        sizing[axis] === 'fill' ? 'fixed' : sizing[axis];
      placed = withSizing(placed, { horizontal: fixed('horizontal'), vertical: fixed('vertical') });
    }
    for (const id of subtree(draft, root)) {
      const node = id === root ? placed : draft.node(id)!;
      const framed = id === root ? node : { ...node, frame: times(node.frame, k) };
      // V125-H7: an instance's content does not scale with its box (V108-E8).
      const own = framed.layoutSizing;
      const held =
        framed.type === 'instance' && own !== undefined ? withSizing(framed, unhug(own)) : framed;
      const next = scaleFields(held, k);
      draft.set(next);
      if (next.type === 'text' && next.sizing !== 'fixed') draft.markTextRefit(id);
      const owner = draft.node(next.parent);
      if (id !== root && isAbsolute(next) && autoLayoutOf(owner) !== null) {
        // The owner comes first in the subtree, so its frame is the multiplied one.
        draft.markScaledAbsolute(id, owner!.frame);
      }
    }
  }
}

/** `scaleNodes` (V108-E1). */
export function scaleNodes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'scaleNodes' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { factor, origin } = command;
  const checked = arranged(document, command.ids, context, () => {
    if (typeof factor !== 'number' || !(factor >= MIN_SCALE_FACTOR && factor <= MAX_SCALE_FACTOR)) {
      return fail('editor.invalid-command', '/factor');
    }
    return origin === undefined || isPoint(origin)
      ? null
      : fail('editor.invalid-command', '/origin');
  });
  if ('ok' in checked) return checked;
  const refused = refusedSection(document, command.ids);
  if (refused !== null) return refused;
  if (factor === 1) return unchangedResult(document);
  const box = boundsOf(document, checked.roots, context.booleans)!;
  const about = origin ?? { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const draft = new Draft(document);
  scaleRoots(draft, checked.roots, factor, about);
  const result = success(finish(draft), draft, []);
  if (!result.ok) return result;
  // Every visited node is rewritten, so "no change" compares values.
  const same = [...draft.touched].every(
    (id) => JSON.stringify(result.document.nodes[id]) === JSON.stringify(document.nodes[id]),
  );
  return same ? unchangedResult(document) : result;
}
