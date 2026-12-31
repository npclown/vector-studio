import {
  bindingKeyAllowed,
  bindingRangeFits,
  bindingTarget,
  bindingTypeFits,
  BINDING_KEYS,
  isLayoutKey,
  isColor,
  isImagePaint,
  resolvedValue,
  samePaint,
  runLetterSpacing,
  textStyleOf,
  validateNode,
  type BindingKey,
  type BindingRef,
  type Bindings,
  type BindingTables,
  type BindingValue,
  type ContainerBlendMode,
  type ContentFlip,
  type CornerRadii,
  type DocumentV8,
  type Effect,
  type Fill,
  type ImageAsset,
  type InstanceNodeV8,
  type LineNodeV8,
  type NodeOverride,
  type NodeV8,
  type Paint,
  type Stroke,
  type SymbolNodeV8,
  type TextNodeV8,
  type TextRun,
  type TextRunStyle,
  cornerRadiiOf,
  cornerSmoothingOf,
  takesCorners,
  withCornerRadii,
  type Typography,
} from '@vector-studio/model';
import { Draft, fail, type Failure } from './draft.js';
import {
  nodeOf,
  success,
  uniqueIds,
  type CustomRules,
  type EditContext,
  type EditResult,
} from './edit-support.js';
import { mirroredAppearance, sourceAppearance, type SourceAppearance } from './expansion.js';
import { paintFill } from './fills.js';
import { deepFreeze } from './freeze.js';
import { withAssets } from './image-commands.js';
import { isLocked } from './hit-test.js';
import { mirrorPaint } from './resize.js';
import { rootMode, shownNode, shownRoot } from './shown-modes.js';
import { nodeStrokes, strokeFields, type RootAppearance } from './strokes.js';
import { followTypography, setBindings } from './table-commands.js';
import { restyleText, textLength } from './text.js';
import { documentTree, nodePath, pageOf, isSection } from './tree.js';
import type { DocumentCommand } from './types.js';

// V-54 contract (docs/plans/viz-v54-copy-style-contract.md): the style `copyStyle` takes from one
// node and `pasteStyle` applies to others. The copied style is editor session state; this module
// only reads it from a node and writes it to a draft.

type Finish = (draft: Draft) => DocumentV8 | Failure;
type Refs = Partial<Record<BindingKey, BindingRef>>;

/** A copied style (V54-S1): a part is absent when the source's type does not have it. */
export type CopiedStyle = Readonly<{
  /** Whether the source takes `passThrough` (V54-S3). */
  container: boolean;
  opacity: number;
  blendMode: ContainerBlendMode;
  effects: readonly Effect[];
  fills?: readonly Fill[];
  /** Bottom first; empty when the source has the field and no stroke (V86-E4). */
  strokes?: readonly Stroke[];
  cornerRadii?: CornerRadii;
  /** Beside the radii; absent for none, which removes the target's (V170-S3). */
  cornerSmoothing?: number;
  arrows?: Pick<LineNodeV8, 'startArrow' | 'endArrow'>;
  text?: Readonly<{ run: TextRunStyle }> &
    Pick<
      TextNodeV8,
      | 'align'
      | 'letterSpacing'
      | 'lineHeight'
      | 'lineHeightPx'
      | 'verticalAlign'
      | 'paragraphSpacing'
    >;
  bindings: Bindings;
  /** The image table entries the fills name (V54-S7). */
  images: Readonly<Record<string, ImageAsset>>;
}>;

/**
 * The model's `passThrough` types (V54-S3).
 */
const CONTAINERS: ReadonlySet<string> = new Set<NodeV8['type']>([
  'group',
  'maskGroup',
  'frame',
  'symbol',
  'symbolSet',
  'section',
  'instance',
]);

/** V85-E2: `paint` as a text with `flip` draws it, or back: the gradient mirrored in its box. */
const flipped = (paint: Paint, flip: ContentFlip): Paint =>
  flip.flipX === true || flip.flipY === true
    ? mirrorPaint(paint, flip.flipX === true, flip.flipY === true)
    : paint;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** `run` without its link, which a style does not carry (V161-K5), and its own letter spacing. */
function withoutOwn({ link: _link, letterSpacing: _spacing, ...run }: TextRun): TextRun {
  void [_link, _spacing];
  return run;
}

/** The style of `node` in `document` (V54-S1, S5 to S7), frozen. */
export function copiedStyle(document: DocumentV8, node: NodeV8): CopiedStyle {
  // V138-B-X2: the component as the instance shows its root.
  const source = node.type === 'instance' ? shownRoot(document, node) : undefined;
  const drawn =
    node.type === 'instance' && source !== undefined
      ? {
          ...sourceAppearance(node, source),
          effects: node.effects.length > 0 ? node.effects : source.effects,
        }
      : node;
  const fills = 'fills' in drawn ? drawn.fills : undefined;
  // V87-E4: a square frame gives four zeros, an instance the radii it draws.
  const radii =
    source === undefined
      ? cornerRadiiOf(node)
      : ((drawn as SourceAppearance).cornerRadii ?? ([0, 0, 0, 0] as const));
  const smoothing =
    source === undefined
      ? cornerSmoothingOf(node)
      : ((drawn as SourceAppearance).cornerSmoothing ?? 0);
  const images: Record<string, ImageAsset> = {};
  for (const { paint } of fills ?? []) {
    if (!isImagePaint(paint)) continue;
    const asset = document.images?.[paint.image];
    if (asset !== undefined) images[paint.image] = asset;
  }
  const run = node.type === 'text' ? node.runs[0]! : undefined;
  const color = run === undefined ? undefined : flipped(run.color, node as TextNodeV8);
  // V138-C-E3: a style carries no layout grids, so no binding of them either.
  const { text: textRef, gridStyle: _grids, ...rest } = node.bindings ?? {};
  void _grids;
  // V147-E6: nor any binding of a layout value.
  const otherRefs = Object.fromEntries(
    Object.entries(rest).filter(([key]) => !isLayoutKey(key as BindingKey)),
  );
  // V85-E2: a paint the flip mirrored is no longer its style's.
  const keepsText = textRef !== undefined && color !== undefined && samePaint(run!.color, color);
  return deepFreeze({
    container: CONTAINERS.has(node.type),
    opacity: node.opacity,
    blendMode: node.blendMode,
    effects: drawn.effects,
    ...(fills === undefined ? {} : { fills }),
    ...('stroke' in drawn ? { strokes: nodeStrokes(drawn) } : {}),
    ...(radii === null ? {} : { cornerRadii: radii }),
    ...(smoothing === 0 ? {} : { cornerSmoothing: smoothing }),
    // V168-E2: a line's, and a path's when it has one.
    ...(node.type === 'line' ||
    (node.type === 'path' && (node.startArrow !== undefined || node.endArrow !== undefined))
      ? { arrows: { startArrow: node.startArrow ?? 'none', endArrow: node.endArrow ?? 'none' } }
      : {}),
    ...(node.type === 'text'
      ? {
          text: {
            run: textStyleOf({ ...withoutOwn(run!), color: color! }),
            align: node.align,
            // V161-R4: the first run's.
            letterSpacing: runLetterSpacing(node, run!),
            lineHeight: node.lineHeight,
            ...(node.lineHeightPx === undefined ? {} : { lineHeightPx: node.lineHeightPx }),
            ...(node.verticalAlign === undefined ? {} : { verticalAlign: node.verticalAlign }),
            ...(node.paragraphSpacing === undefined
              ? {}
              : { paragraphSpacing: node.paragraphSpacing }),
          },
        }
      : {}),
    bindings:
      node.type === 'instance' && source !== undefined
        ? instanceBindings(node, source, drawn as SymbolNodeV8)
        : { ...otherRefs, ...(keepsText ? { text: textRef } : {}) },
    images,
  });
}

/** V54-S6: the symbol's bindings of what `instance` does not override, its own opacity's, and its effects'. */
function instanceBindings(
  instance: InstanceNodeV8,
  source: SymbolNodeV8,
  drawn: Pick<SymbolNodeV8, 'fills' | 'stroke'>,
): Bindings {
  const overrides = instance.overrides;
  const own =
    overrides !== undefined && Object.hasOwn(overrides, source.id) ? overrides[source.id]! : {};
  const refs: Refs = {};
  const take = (key: BindingKey, ref: BindingRef | undefined) => {
    if (ref !== undefined) refs[key] = ref;
  };
  // V67-E6: a paint the instance's flip mirrored is no longer its style's.
  if (own.fills === undefined && same(drawn.fills, source.fills)) {
    take('fill', source.bindings?.fill);
  }
  if (own.stroke === undefined) {
    if (same(drawn.stroke, source.stroke)) take('stroke', source.bindings?.stroke);
    take('strokeWidth', source.bindings?.strokeWidth);
  }
  take('cornerRadius', source.bindings?.cornerRadius);
  take('opacity', instance.bindings?.opacity);
  // V88-E5: the binding of the list the instance draws.
  const holder = instance.effects.length > 0 ? instance : source;
  take('effectStyle', holder.bindings?.effectStyle);
  return refs;
}

/**
 * V54-S6: the style with each binding that `tables` still resolves set to its current value in the
 * mode `modeFor` gives for its key (V138-B-E4), and without the others.
 */
function resolved(
  style: CopiedStyle,
  tables: BindingTables,
  modeFor: (key: BindingKey) => string | undefined,
): CopiedStyle {
  let next = style;
  const bindings: Refs = {};
  for (const key of BINDING_KEYS) {
    const ref = style.bindings[key];
    const target = ref === undefined ? null : bindingTarget(tables, ref);
    if (
      target === null ||
      !bindingTypeFits(target, key) ||
      !bindingRangeFits(target, key, tables)
    ) {
      continue;
    }
    const value = resolvedValue(target, tables, modeFor(key));
    if (value === undefined) continue;
    next = withValue(next, key, value);
    bindings[key] = ref!;
  }
  return { ...next, bindings };
}

/** The style with the part `key` binds set to `value`, whose kind `bindingTypeFits` checked. */
function withValue(style: CopiedStyle, key: BindingKey, value: BindingValue): CopiedStyle {
  switch (key) {
    case 'fill': {
      const top = style.fills?.at(-1);
      if (top === undefined) return style;
      return { ...style, fills: [...style.fills!.slice(0, -1), { ...top, paint: value as Paint }] };
    }
    case 'stroke':
      return withBottomStroke(style, { color: value as Paint });
    case 'strokeWidth':
      return withBottomStroke(style, { width: value as number });
    case 'opacity':
      return { ...style, opacity: value as number };
    case 'effectStyle':
      return { ...style, effects: value as readonly Effect[] };
    // Not copied (`copiedStyle`).
    case 'gridStyle':
    case 'gap':
    case 'paddingTop':
    case 'paddingRight':
    case 'paddingBottom':
    case 'paddingLeft':
    case 'width':
    case 'height':
    case 'fontSize':
    case 'characters':
    case 'visible':
      return style;
    case 'cornerRadius': {
      const radius = value as number;
      return { ...style, cornerRadii: [radius, radius, radius, radius] };
    }
    case 'text':
      return style.text === undefined
        ? style
        : { ...style, text: { ...style.text, run: { ...style.text.run, color: value as Paint } } };
    case 'textStyle': {
      if (style.text === undefined) return style;
      const { family, size, weight, italic, letterSpacing, lineHeight, lineHeightPx } =
        value as Typography;
      const { color, underline, strikethrough, case: letterCase } = style.text.run;
      const run = {
        family,
        size,
        color,
        ...(weight === undefined ? {} : { weight }),
        ...(italic === undefined ? {} : { italic }),
        ...(underline === undefined ? {} : { underline }),
        ...(strikethrough === undefined ? {} : { strikethrough }),
        ...(letterCase === undefined ? {} : { case: letterCase }),
      };
      // V161-H2: the style's `lineHeightPx`, or none.
      const { lineHeightPx: _copied, ...text } = style.text;
      void _copied;
      return {
        ...style,
        text: {
          ...text,
          run,
          letterSpacing,
          lineHeight,
          ...(lineHeightPx === undefined ? {} : { lineHeightPx }),
        },
      };
    }
  }
}

/** V86-S4: the bindings hold the bottom stroke. */
function withBottomStroke(style: CopiedStyle, patch: Partial<Stroke>): CopiedStyle {
  const [bottom, ...rest] = style.strokes ?? [];
  return bottom === undefined ? style : { ...style, strokes: [{ ...bottom, ...patch }, ...rest] };
}

/** V54-S3. */
function blendFor(style: CopiedStyle, type: NodeV8['type']): ContainerBlendMode {
  const container = CONTAINERS.has(type);
  if (container === style.container) return style.blendMode;
  if (container) return style.blendMode === 'normal' ? 'passThrough' : style.blendMode;
  return style.blendMode === 'passThrough' ? 'normal' : style.blendMode;
}

/** V54-S4: the fills the style gives a shape, and the binding of its top one. */
function fillPart(style: CopiedStyle): { fills: readonly Fill[]; ref?: BindingRef } | null {
  if (style.text !== undefined) {
    return { fills: [paintFill(style.text.run.color)], ...refOf(style.bindings.text) };
  }
  return style.fills === undefined ? null : { fills: style.fills, ...refOf(style.bindings.fill) };
}

/** V54-S4, V85-E2: the paint the style gives a text and its binding, or null when it gives none. */
function colorPart(style: CopiedStyle): { color: Paint; ref?: BindingRef } | null {
  if (style.text !== undefined) {
    return { color: style.text.run.color, ...refOf(style.bindings.text) };
  }
  const fills = style.fills ?? [];
  const fill = [...fills].reverse().find((entry) => entry.visible);
  if (fill === undefined || isImagePaint(fill.paint)) return null;
  const unchanged = fill === fills.at(-1) && fill.opacity === 1;
  return {
    color: fadedPaint(fill.paint, fill.opacity),
    ...(unchanged ? refOf(style.bindings.fill) : {}),
  };
}

/** `paint` with every alpha times `opacity`. */
export function fadedPaint(paint: Paint, opacity: number): Paint {
  if (!('kind' in paint)) return { ...paint, a: paint.a * opacity };
  const stops = paint.stops.map(({ offset, color }) => ({
    offset,
    color: { ...color, a: color.a * opacity },
  }));
  return { ...paint, stops };
}

const refOf = (ref: BindingRef | undefined) => (ref === undefined ? {} : { ref });

/** `node` with the parts of `style` its type takes, not validated; an instance's overrides apart. */
function styled(node: NodeV8, style: CopiedStyle): NodeV8 {
  const next: Record<string, unknown> = { ...node };
  // The binding of every written part: undefined removes the target's own.
  const written = new Map<BindingKey, BindingRef | undefined>();
  // V174-K3: a section takes the fills and strokes alone.
  if (!isSection(node)) {
    next.opacity = style.opacity;
    next.blendMode = blendFor(style, node.type);
    next.effects = style.effects;
    written.set('opacity', style.bindings.opacity);
    written.set('effectStyle', style.bindings.effectStyle);
  }
  const fill = 'fills' in node ? fillPart(style) : null;
  if (fill !== null) {
    next.fills = fill.fills;
    written.set('fill', fill.ref);
  }
  // V54-S2: a line keeps its stroke.
  if (
    'stroke' in node &&
    style.strokes !== undefined &&
    !(node.type === 'line' && style.strokes.length === 0)
  ) {
    delete next.moreStrokes;
    Object.assign(next, strokeFields(style.strokes));
    written.set('stroke', style.bindings.stroke);
    written.set('strokeWidth', style.bindings.strokeWidth);
  }
  if (takesCorners(node) && style.cornerRadii !== undefined) {
    const { cornerRadii } = withCornerRadii(node, style.cornerRadii);
    if (cornerRadii === undefined) delete next.cornerRadii;
    else next.cornerRadii = cornerRadii;
    if (style.cornerSmoothing === undefined) delete next.cornerSmoothing;
    else next.cornerSmoothing = style.cornerSmoothing;
    written.set('cornerRadius', style.bindings.cornerRadius);
  }
  if ((node.type === 'line' || node.type === 'path') && style.arrows !== undefined) {
    for (const key of ['startArrow', 'endArrow'] as const) {
      const kind = style.arrows[key];
      // V168-S2: a path does not hold `none`.
      if (node.type === 'path' && kind === 'none') delete next[key];
      else next[key] = kind;
    }
  }
  if (node.type === 'text') {
    const part = colorPart(style);
    // V85-E2: a flipped text that already draws the gradient keeps its colours, which mirroring
    // back could round, and its binding.
    const flips = node.flipX === true || node.flipY === true;
    const keeps =
      part !== null &&
      flips &&
      !isColor(part.color) &&
      node.runs.every((entry) => samePaint(flipped(entry.color, node), part.color));
    const color = part === null || keeps ? null : { ...part, color: flipped(part.color, node) };
    if (style.text !== undefined) {
      const { run: copied, ...props } = style.text;
      const { color: _drawn, ...run } = copied;
      void _drawn;
      // V70-E3: a copied top clears the target's alignment.
      delete next.verticalAlign;
      // V115-E4: so does a copied spacing of 0.
      delete next.paragraphSpacing;
      // V161-H6: and a copied line height without one in page units.
      delete next.lineHeightPx;
      Object.assign(next, props, {
        runs: restyleText(node.runs, 0, textLength(node.runs), {
          weight: 400,
          italic: false,
          underline: false,
          strikethrough: false,
          case: 'none',
          letterSpacing: null,
          ...run,
          ...(color === null ? {} : { color: color.color }),
        }),
      });
      written.set('textStyle', style.bindings.textStyle);
      // V147-E3: the pasted size, from a text style or not, is not the target's variable's.
      written.set('fontSize', undefined);
    } else if (color !== null) {
      next.runs = restyleText(node.runs, 0, textLength(node.runs), { color: color.color });
    }
    if (color !== null) written.set('text', color.ref);
  }
  const bindings: Refs = {};
  for (const key of BINDING_KEYS) {
    const ref = written.has(key) ? written.get(key) : node.bindings?.[key];
    if (ref !== undefined && bindingKeyAllowed(node.type, key)) bindings[key] = ref;
  }
  return setBindings(
    next as unknown as NodeV8,
    Object.keys(bindings).length === 0 ? undefined : bindings,
  );
}

/**
 * V54-S5, V86-E4: `instance` with the style's fills and strokes as its override of `source`'s root,
 * and no effects of its own when they equal the source's, which it then draws (E41-S10), unless the
 * style binds them to an effect style the source does not follow (V88-E5).
 */
function withRootOverride(
  instance: InstanceNodeV8,
  source: SymbolNodeV8,
  style: CopiedStyle,
): InstanceNodeV8 {
  const current = instance.overrides ?? {};
  const own: { -readonly [K in keyof NodeOverride]: NodeOverride[K] } = {
    ...(Object.hasOwn(current, source.id) ? current[source.id] : {}),
  };
  // V67-E6: compared as drawn, and stored in the symbol's space.
  const drawn = mirroredAppearance(instance, source);
  // What the instance shows already stays as it is stored, since a mirrored gradient can round.
  const shown = sourceAppearance(instance, source);
  const stored = (paints: Partial<RootAppearance>) =>
    mirroredAppearance(instance, { fills: [], stroke: null, ...paints });
  const fills = fillPart(style)?.fills;
  if (fills !== undefined) {
    if (same(fills, drawn.fills)) delete own.fills;
    else if (!same(fills, shown.fills)) own.fills = stored({ fills }).fills;
  }
  if (style.strokes !== undefined && !same(style.strokes, nodeStrokes(shown))) {
    const { stroke, moreStrokes = [] } = strokeFields(style.strokes);
    const written = stored({ stroke, moreStrokes });
    if (same(stroke, drawn.stroke)) delete own.stroke;
    else if (!same(stroke, shown.stroke)) own.stroke = written.stroke;
    if (same(moreStrokes, drawn.moreStrokes ?? [])) delete own.moreStrokes;
    // An override that a null stroke hides is not shown, so it cannot stand for the style's.
    else if (shown.stroke === null || !same(moreStrokes, shown.moreStrokes ?? [])) {
      own.moreStrokes = written.moreStrokes!;
    }
  }
  const overrides = Object.fromEntries(
    [
      ...Object.entries(current).filter(([key]) => key !== source.id),
      ...(Object.keys(own).length === 0 ? [] : [[source.id, own] as const]),
    ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  const { overrides: _old, ...base } = instance;
  void _old;
  const ref = style.bindings.effectStyle;
  const follows =
    same(style.effects, source.effects) &&
    (ref === undefined || same(ref, source.bindings?.effectStyle));
  const rest = follows ? withoutEffects(base) : base;
  return Object.keys(overrides).length === 0 ? rest : { ...rest, overrides };
}

/** `instance` without effects of its own, nor their binding. */
function withoutEffects(instance: InstanceNodeV8): InstanceNodeV8 {
  const { effectStyle: _style, ...bindings } = instance.bindings ?? {};
  void _style;
  return setBindings(
    { ...instance, effects: [] },
    Object.keys(bindings).length === 0 ? undefined : bindings,
  ) as InstanceNodeV8;
}

/** The fills `instance` overrides its symbol's root layer with, or undefined. */
const rootFills = ({ overrides, symbol }: InstanceNodeV8): readonly Fill[] | undefined =>
  overrides !== undefined && Object.hasOwn(overrides, symbol)
    ? overrides[symbol]!.fills
    : undefined;

/** What a text's layout depends on besides its characters: not its colours or bars. */
function typography(node: TextNodeV8): string {
  const { runs, align, lineHeight, lineHeightPx } = node;
  const spans: { style: string; length: number }[] = [];
  for (const run of runs) {
    const { text, family, size, weight, italic } = run;
    // V115-E4: the case changes the laid out characters.
    const style = JSON.stringify([
      family,
      size,
      weight ?? 400,
      italic === true,
      run.case ?? 'none',
      runLetterSpacing(node, run),
    ]);
    const last = spans.at(-1);
    if (last?.style === style) last.length += text.length;
    else spans.push({ style, length: text.length });
  }
  return JSON.stringify([
    spans,
    align,
    lineHeight,
    lineHeightPx ?? null,
    node.paragraphSpacing ?? 0,
  ]);
}

/** Whether two nodes are equal field by field, whatever their key order. */
function sameNode(a: NodeV8, b: NodeV8): boolean {
  const left = a as unknown as Record<string, unknown>;
  const right = b as unknown as Record<string, unknown>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) =>
    same(left[key], right[key]),
  );
}

/** `pasteStyle { ids? }` (V54-E2). */
export function pasteStyle(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'pasteStyle' }>,
  context: EditContext,
  custom: CustomRules,
  finish: Finish,
): EditResult {
  const copied = context.copiedStyle ?? null;
  if (copied === null) return fail('editor.empty-clipboard');
  const unchanged: EditResult = { ok: true, document, touched: [], created: [] };
  let ids: readonly string[] | null;
  if (command.ids === undefined) {
    ids = (context.selection ?? []).filter((id) => !isLocked(document, id));
    if (ids.length === 0) return unchanged;
  } else {
    ids = uniqueIds(command.ids);
    if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  }
  const tree = documentTree(document);
  if (
    ids.some((id) => nodeOf(document, id) === undefined || pageOf(tree, id) !== context.activePage)
  ) {
    return fail('editor.unknown-node');
  }
  const draft = new Draft(document);
  const modeOf = draft.modes();
  const assets = Object.entries(copied.images).map(([key, asset]) => ({ key, asset }));
  const paths = assets.map(({ key }) => `/images/${key}`);
  // V54-S5: instances last, so each compares with its symbol as the paste leaves it.
  const nodes = ids.map((id) => document.nodes[id]!);
  const isInstance = (node: NodeV8) => node.type === 'instance';
  for (const node of [
    ...nodes.filter((entry) => !isInstance(entry)),
    ...nodes.filter((entry) => isInstance(entry)),
  ]) {
    // V138-B-E4: an instance's own opacity in its own mode, the paints it takes from its component
    // in the mode it shows the component's root in.
    const source = node.type === 'instance' ? (draft.node(node.symbol) as SymbolNodeV8) : undefined;
    const paints =
      node.type === 'instance' ? rootMode(node, source, modeOf(node.id)) : modeOf(node.id);
    const style = resolved(copied, draft.tables, (key) =>
      key === 'opacity' ? modeOf(node.id) : paints,
    );
    let next = styled(node, style);
    if (next.type === 'instance') {
      const shown = shownNode(source!, draft.tables.variables, paints);
      next = withRootOverride(next, shown, style);
    }
    const result = validateNode(next);
    if (!result.ok) return fail(result.code, nodePath(node.id, result.path));
    const rejected = custom.check(deepFreeze(result.node));
    if (rejected !== null) return fail(rejected.code, nodePath(node.id, rejected.path));
    // V68-C2: the images come with the fills; a key held with other data is refused.
    const takesFills = 'fills' in result.node || result.node.type === 'instance';
    const table = withAssets(draft.images, takesFills ? assets : [], paths);
    if ('ok' in table) return table;
    if (sameNode(result.node, node) && table.images === draft.images) continue;
    if (result.node.type === 'instance') {
      const fills = rootFills(result.node);
      const changed = !same(fills, rootFills(node as InstanceNodeV8));
      for (const [index, { paint }] of (changed ? (fills ?? []) : []).entries()) {
        if (isImagePaint(paint) && !Object.hasOwn(table.images ?? {}, paint.image)) {
          const symbol = result.node.symbol.replaceAll('~', '~0').replaceAll('/', '~1');
          const at = `/overrides/${symbol}/fills/${index}/paint/image`;
          return fail('editor.image-invalid', nodePath(node.id, at));
        }
      }
    }
    draft.setImages(table.images);
    draft.setChecked(result.node, true);
    if (node.type === 'text' && typography(node) !== typography(result.node as TextNodeV8)) {
      draft.markTextRefit(node.id);
    }
  }
  // V81-E5: only a paste that binds a text style reaches the instances' own texts.
  followTypography(
    draft,
    nodes.filter((node) => draft.node(node.id)?.bindings?.textStyle !== undefined),
  );
  if (draft.touched.size === 0) return unchanged;
  return success(finish(draft), draft, []);
}
