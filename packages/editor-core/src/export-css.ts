import {
  cornerSmoothingOf,
  crossAlignOf,
  isImagePaint,
  ownsEverySide,
  resolvedVariableValue,
  STROKE_SIDES,
  strokeSideWidths,
  sameBindingValue,
  type AutoLayout,
  type BindingKey,
  type BindingRef,
  type BindingValue,
  type Color,
  type CornerRadii,
  type DocumentV8,
  type Effect,
  type Fill,
  type Gradient,
  type GradientStop,
  type LayoutFields,
  type NodeV8,
  type Stroke,
  type StrokeSide,
  type SymbolNodeV8,
  type TextNodeV8,
  type TextRun,
  runLetterSpacing,
} from '@vector-studio/model';
import {
  autoLayoutOf,
  baselineLine,
  baselineOutside,
  baselineSources,
  hugsInEffect,
  insetsOf,
  isAbsolute,
  isBaselineRow,
  layoutSizingOf,
  linesOf,
  MIN_FILL_SIZE,
  participantsOf,
  takesBaseline,
  takesFill,
  takesLimits,
  wraps,
  type ShownContent,
} from './auto-layout.js';
import { equalPath } from './boolean-path.js';
import { BooleanResults } from './boolean-result.js';
import { smoothsBox } from './box-outline.js';
import { shownContent, sourceAppearance, type Expansion } from './expansion.js';
import { svgNumber as number, svgPathData, type ExportSource } from './export.js';
import { fillDraws } from './fills.js';
import { apply, localTransform, rotatedBounds } from './geometry.js';
import { cropPlacement } from './image-placement.js';
import { paintOrder } from './paint-order.js';
import { showsHeads } from './path-ends.js';
import { clampedRadii, composePaint, fillOutline } from './projector.js';
import { fillCoverage, layerOutline, showsSpread, spreadOf } from './shadow-spread.js';
import { documentModes, rootMode, shownRoot } from './shown-modes.js';
import { sideReach } from './stroke-band.js';
import { strokeRoom } from './stroke-room.js';
import {
  drawnStrokes,
  hasWidth,
  layerStrokes,
  nodeStrokes,
  overriddenStrokes,
  withStrokes,
} from './strokes.js';
import { GENERIC_FAMILIES } from './svg-import.js';
import {
  childrenOf,
  documentTree,
  isContainer,
  isFrameLike,
  isOpen,
  pageOf,
  subtree,
  type TreeView,
} from './tree.js';
import type { CssExport } from './types.js';

// V-160 contract (docs/plans/viz-v160-copy-as-css-contract.md), section 2: some layers of a page
// as a style sheet, one rule per layer, with a comment for what CSS cannot say. Pure data and
// strings, no DOM.

type Axis = 'horizontal' | 'vertical';
type Size = Readonly<{ width: number; height: number }>;

const AXES = ['horizontal', 'vertical'] as const;
const SIDE = { horizontal: 'width', vertical: 'height' } as const;
const SVG_KEEPS = 'Copy as SVG keeps it';
const SVG_KEEPS_ALL = 'Copy as SVG keeps them';

const px = (value: number): string => {
  const text = number(value);
  return text === '0' ? '0' : `${text}px`;
};
const degrees = (radians: number): string => `${number((radians * 180) / Math.PI)}deg`;
const percent = (value: number): string => `${number(value * 100)}%`;

/** V160-T2. */
function cssColor({ r, g, b, a }: Color, opacity = 1): string {
  const bytes = [r, g, b].map((value) => Math.round(Math.min(1, Math.max(0, value)) * 255));
  const alpha = number(a * opacity);
  if (alpha === '1') return `#${bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  return `rgba(${bytes.join(', ')}, ${alpha})`;
}

/** V160-T1: a layer's or variable's name as part of an identifier, or '' when nothing is left. */
function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/gu, '');
}

/** `name`, or the first free one of `name-2`, `name-3` and so on, which it takes. */
function free(name: string, used: Set<string>): string {
  let found = name;
  for (let n = 2; used.has(found); n += 1) found = `${name}-${n}`;
  used.add(found);
  return found;
}

/** V160-T3: a name inside a comment. */
const commentText = (name: string): string =>
  name.replace(/[\n\r\f\u2028\u2029]+/gu, ' ').replace(/\*\//gu, '* /');

/** One rule in the making. */
class Rule {
  private readonly comments: string[] = [];
  private readonly notes: string[] = [];
  private readonly declarations: string[] = [];

  comment(text: string): void {
    this.comments.push(commentText(text));
  }

  note(text: string): void {
    if (!this.notes.includes(text)) this.notes.push(text);
  }

  set(property: string, value: string): void {
    this.declarations.push(`${property}: ${value};`);
  }

  /** Whether the rule has a declaration of `property` so far. */
  sets(property: string): boolean {
    return this.declarations.some((declaration) => declaration.startsWith(`${property}: `));
  }

  get noteCount(): number {
    return this.notes.length;
  }

  text(name: string): string {
    const lines = [
      ...this.comments.map((text) => `/* ${text} */`),
      ...this.notes.map((text) => `/* Not in CSS: ${text} */`),
      ...this.declarations,
    ];
    return `.${name} {\n${lines.map((line) => `  ${line}\n`).join('')}}\n`;
  }
}

/** What the whole text shares. */
type Sheet = Readonly<{
  source: ExportSource;
  document: DocumentV8;
  tree: TreeView;
  results: BooleanResults;
  /** The custom property of each variable, by its ID. */
  variables: ReadonlyMap<string, string>;
  /** The file name of each picture so far, by its key. */
  pictures: Map<string, string>;
  /** The auto-layout frames read so far, by ID. */
  parents: Map<string, Layer>;
}>;

/** A layer as its own box is drawn: an instance with what it takes from its component. */
type Layer = Readonly<{
  node: NodeV8;
  shape: 'box' | 'ellipse' | 'outline' | 'line' | 'text' | 'group';
  size: Size;
  fills: readonly Fill[];
  strokes: readonly Stroke[];
  radii: CornerRadii;
  /** The stored smoothing of its corners, 0 for none. */
  smoothing: number;
  effects: readonly Effect[];
  opacity: number;
  /** The node whose auto layout and own limits hold: the component of an instance. */
  root: NodeV8;
  /** The room its strokes take beside the padding, an instance's in its component's space (V169-C3). */
  room: AutoLayout['padding'];
  /** Its children, those of an instance expanded. */
  children: readonly NodeV8[];
  /** What an instance among them shows, for its baseline (V169-X4). */
  shown: ShownContent['shown'];
  clips: boolean;
  /** What a key of the box is bound to, where the value is not overridden. */
  bound: (key: BindingKey) => Readonly<{ ref: BindingRef; mode: string | undefined }> | null;
}>;

const SQUARE: CornerRadii = [0, 0, 0, 0];

function shapeOf(node: NodeV8): Layer['shape'] {
  switch (node.type) {
    case 'ellipse':
    case 'line':
    case 'text':
      return node.type;
    case 'path':
    case 'boolean':
    case 'custom':
      return 'outline';
    case 'group':
    case 'maskGroup':
      return 'group';
    default:
      return 'box';
  }
}

function layerOf({ document, source, tree }: Sheet, node: NodeV8): Layer {
  const mode = documentModes(document)(node.id);
  if (node.type === 'instance') {
    const stored = shownRoot(document, node);
    const expanded = source.expansions.expand(document, node.id);
    const expansion = expanded?.ok === true ? expanded.expansion : undefined;
    const root = expansion?.root ?? stored;
    if (root !== undefined) return instanceLayer(document, node, root, expansion, mode);
  }
  return {
    node,
    shape: shapeOf(node),
    size: node.frame,
    fills: 'fills' in node ? node.fills : [],
    strokes: layerStrokes(node),
    radii: 'cornerRadii' in node && node.cornerRadii !== undefined ? node.cornerRadii : SQUARE,
    smoothing: cornerSmoothingOf(node),
    effects: node.effects,
    opacity: node.opacity,
    root: node,
    room: strokeRoom(node),
    children: childrenOf(tree, node.id).flatMap((id) => tree.node(id) ?? []),
    shown: (child) => source.expansions.shown(document, child),
    clips: isFrameLike(node) && !isOpen(node),
    bound: (key) => {
      if (key === 'strokeWidth' && ownsEverySide(node)) return null;
      const ref = node.bindings?.[key];
      return ref === undefined ? null : { ref, mode };
    },
  };
}

/** V160-P12. */
function instanceLayer(
  document: DocumentV8,
  node: Extract<NodeV8, { type: 'instance' }>,
  root: SymbolNodeV8,
  expansion: Expansion | undefined,
  mode: string | undefined,
): Layer {
  const appearance = sourceAppearance(node, root);
  const override = node.overrides?.[root.id];
  const own = node.effects.length > 0;
  // With the strokes the instance shows, whose room its lines are broken in (V169-C3).
  const shown: SymbolNodeV8 = withStrokes(root, nodeStrokes(overriddenStrokes(root, override)));
  return {
    node,
    shape: 'box',
    size: expansion?.size ?? node.frame,
    fills: appearance.fills,
    strokes: drawnStrokes(nodeStrokes(appearance), 'symbol'),
    radii: appearance.cornerRadii ?? SQUARE,
    smoothing: appearance.cornerSmoothing ?? 0,
    effects: own ? node.effects : root.effects,
    opacity: node.opacity * root.opacity,
    root: shown,
    room: strokeRoom(shown),
    children: expansion?.children.flatMap((id) => expansion.nodes.get(id) ?? []) ?? [],
    shown: (expansion && shownContent(document, node, expansion)?.shown) ?? (() => null),
    clips: !isOpen(root),
    bound: (key) => {
      if (key === 'fill' && override?.fills !== undefined) return null;
      if ((key === 'stroke' || key === 'strokeWidth') && override?.stroke !== undefined) {
        return null;
      }
      if (key === 'strokeWidth' && ownsEverySide(root)) return null;
      const ofNode = key === 'opacity' || (key === 'effectStyle' && own);
      const ref = (ofNode ? node : root).bindings?.[key];
      if (ref === undefined) return null;
      const stored = document.nodes[node.symbol];
      return { ref, mode: ofNode ? mode : rootMode(node, stored, mode) };
    },
  };
}

/** V160-T4: `text`, or a reference to the variable that `key` is bound to and that has `value`. */
function bound(
  { document, variables }: Sheet,
  layer: Layer,
  key: BindingKey,
  value: BindingValue,
  text: string,
): string {
  const binding = layer.bound(key);
  if (binding === null || !('variable' in binding.ref) || binding.mode === undefined) return text;
  const { variable } = binding.ref;
  const name = variables.get(variable);
  const held = resolvedVariableValue(document, variable, binding.mode);
  if (name === undefined || held === undefined || !sameBindingValue(held, value)) return text;
  return `var(${name}, ${text})`;
}

/** The names of the variables, in panel order. */
function variableNames(document: DocumentV8): ReadonlyMap<string, string> {
  const used = new Set<string>();
  return new Map(
    (document.variables?.items ?? []).map(({ id, name }) => [
      id,
      free(`--${slug(name) || 'variable'}`, used),
    ]),
  );
}

// --- Paints (V160-P5) ---

/** A gradient's stops over the period its spread repeats, 0 to 1, or 0 to 2 for `reflect`. */
function periodStops({ stops, spread }: Pick<Gradient, 'stops' | 'spread'>): GradientStop[] {
  if (spread === 'pad') return stops.length > 1 ? [...stops] : [stops[0]!, stops[0]!];
  const all = [...stops];
  if (all[0]!.offset > 0) all.unshift({ ...all[0]!, offset: 0 });
  if (all.at(-1)!.offset < 1) all.push({ ...all.at(-1)!, offset: 1 });
  if (spread === 'repeat') return all;
  const back = [...all].reverse().map((stop) => ({ ...stop, offset: 2 - stop.offset }));
  return [...all, ...back];
}

/** `paint` in the box `size`; what is only near goes to `note`. */
function cssGradient(
  paint: Gradient,
  { width, height }: Size,
  opacity: number,
  note: (text: string) => void,
): string {
  const { transform } = composePaint(paint, width, height) as Gradient;
  const [a, b, c, d, e, f] = transform;
  const det = a * d - b * c;
  const flat = cssColor(paint.stops.at(-1)!.color, opacity);
  // A gradient without an extent has the colour of its last stop, as in SVG.
  if (!(width > 0 && height > 0 && Math.abs(det) > 1e-12))
    return `linear-gradient(${flat}, ${flat})`;
  const list = (stops: readonly GradientStop[], at: (offset: number) => string) =>
    stops.map((stop) => `${cssColor(stop.color, opacity)} ${at(stop.offset)}`).join(', ');
  const repeating = paint.spread === 'pad' ? '' : 'repeating-';
  switch (paint.kind) {
    case 'linear': {
      // The offset is a linear function of the point; CSS measures it along the line through the
      // box's centre whose ends see the box's corners at a right angle.
      const gx = d / det;
      const gy = -c / det;
      const rate = Math.hypot(gx, gy);
      const angle = Math.atan2(gx, -gy);
      const line = Math.abs(width * Math.sin(angle)) + Math.abs(height * Math.cos(angle)) || 1;
      const middle = gx * (width / 2 - e) + gy * (height / 2 - f);
      const at = (offset: number) => percent(0.5 + (offset - middle) / (rate * line));
      return `${repeating}linear-gradient(${degrees(angle)}, ${list(periodStops(paint), at)})`;
    }
    case 'angular': {
      const u = Math.hypot(a, b);
      const v = Math.hypot(c, d);
      if (Math.abs(a * c + b * d) > 1e-4 * u * v || Math.abs(u - v) > 1e-4 * u) {
        note('the squeezed angles of the angular gradient');
      }
      const stops = periodStops({ stops: paint.stops, spread: 'pad' });
      const turned =
        det > 0
          ? stops
          : [...stops].reverse().map((stop) => ({ ...stop, offset: 1 - stop.offset }));
      const from = degrees(Math.atan2(a, -b));
      return `conic-gradient(from ${from} at ${px(e)} ${px(f)}, ${list(turned, percent)})`;
    }
    case 'radial':
    case 'diamond': {
      const rx = Math.hypot(a, c);
      const ry = Math.hypot(b, d);
      if (paint.kind === 'diamond') note('the diamond gradient, written as a radial one');
      else if (Math.abs(a * b + c * d) > 1e-4 * rx * ry) note('the tilt of the radial gradient');
      const shape = `${px(rx)} ${px(ry)} at ${px(e)} ${px(f)}`;
      return `${repeating}radial-gradient(${shape}, ${list(periodStops(paint), percent)})`;
    }
  }
}

const EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
} as const;

/** One image fill as a background layer, or null without its picture. */
function cssImage(
  { document, pictures }: Sheet,
  { width, height }: Size,
  fill: Fill,
  rule: Rule,
): string | null {
  const { paint } = fill;
  if (!isImagePaint(paint)) return null;
  const asset = document.images?.[paint.image];
  if (asset === undefined || !(width > 0 && height > 0)) return null;
  let file = pictures.get(paint.image);
  if (file === undefined) {
    file = `image-${pictures.size + 1}.${EXTENSIONS[asset.mimeType]}`;
    pictures.set(paint.image, file);
  }
  rule.note(`the picture; save it as ${file} beside the page`);
  if (fill.opacity < 1) rule.note('the opacity of the picture');
  if (paint.flipX === true || paint.flipY === true) rule.note('the mirrored picture');
  if (paint.adjust !== undefined) rule.note('the adjustments of the picture');
  const url = `url("${file}")`;
  switch (paint.scaleMode) {
    case 'stretch':
      return `${url} 0 0 / 100% 100% no-repeat`;
    case 'fit':
      return `${url} center / contain no-repeat`;
    case 'tile':
      return `${url} 0 0 / ${px(asset.width * paint.scale)} ${px(asset.height * paint.scale)}`;
    case 'fill': {
      if (paint.crop === undefined) return `${url} center / cover no-repeat`;
      const at = cropPlacement(paint.crop, width, height, asset.width, asset.height);
      return `${url} ${px(at.x)} ${px(at.y)} / ${px(at.width)} ${px(at.height)} no-repeat`;
    }
  }
}

/** V160-P7: whether `fill` alone covers the box fully. */
function covers({ document }: Sheet, fill: Fill): boolean {
  const { paint } = fill;
  if (!fillDraws(fill) || fill.opacity < 1) return false;
  if (isImagePaint(paint)) {
    const asset = document.images?.[paint.image];
    return asset?.mimeType === 'image/jpeg' && paint.scaleMode !== 'fit';
  }
  if ('stops' in paint) return paint.stops.every(({ color }) => color.a === 1);
  return paint.a === 1;
}

const kebab = (mode: string): string =>
  mode.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);

function writeFills(sheet: Sheet, layer: Layer, rule: Rule): void {
  const drawn = layer.fills.filter(fillDraws);
  const layers: string[] = [];
  const modes: string[] = [];
  drawn.forEach((fill, index) => {
    const { paint, opacity } = fill;
    let text: string | null;
    if (isImagePaint(paint)) text = cssImage(sheet, layer.size, fill, rule);
    else if ('stops' in paint) {
      text = cssGradient(paint, layer.size, opacity, (note) => rule.note(note));
    } else {
      const color = cssColor(paint, opacity);
      const top = fill === layer.fills.at(-1) && opacity === 1;
      text = top ? bound(sheet, layer, 'fill', paint, color) : color;
      if (layers.length > 0) text = `linear-gradient(${text}, ${text})`;
    }
    if (text === null) return;
    if (fill.blendMode !== 'normal' && !drawn.slice(0, index).some((one) => covers(sheet, one))) {
      rule.note('the blending of a fill with what lies behind the layer');
    }
    layers.unshift(text);
    modes.unshift(kebab(fill.blendMode));
  });
  if (layers.length === 0) return;
  rule.set('background', layers.join(', '));
  if (modes.some((mode) => mode !== 'normal')) rule.set('background-blend-mode', modes.join(', '));
}

// --- Strokes and effects (V160-P6, P7) ---

const visibleStrokes = (layer: Layer): readonly Stroke[] => layer.strokes.filter(hasWidth);

/** The colour of `stroke`, which is the top one or not of `layer`. */
function strokeColor(sheet: Sheet, layer: Layer, stroke: Stroke, rule: Rule): string {
  const { color } = stroke;
  if ('stops' in color) {
    rule.note(`the gradient of the stroke (${SVG_KEEPS})`);
    return cssColor(color.stops[0]!.color);
  }
  const text = cssColor(color);
  return stroke === layer.strokes[0] ? bound(sheet, layer, 'stroke', color, text) : text;
}

function strokeWidth(sheet: Sheet, layer: Layer, stroke: Stroke): string {
  const text = px(stroke.width);
  return stroke === layer.strokes[0]
    ? bound(sheet, layer, 'strokeWidth', stroke.width, text)
    : text;
}

type Edges = Readonly<Record<StrokeSide, number>>;

const allEdges = (value: number): Edges => ({
  top: value,
  right: value,
  bottom: value,
  left: value,
});

/** Whether a child of `layer` lies within `inner` of its edge or up to `outer` outside it. */
function childNear({ children, size }: Layer, inner: number | Edges, outer: number): boolean {
  const E = 1e-6;
  const {
    top,
    right: far,
    bottom: under,
    left,
  } = typeof inner === 'number' ? allEdges(inner) : inner;
  if (Math.max(top, far, under, left) + outer <= 0) return false;
  return children.some((child) => {
    if (!child.visible) return false;
    const { x, y, width, height } = rotatedBounds(child);
    const right = x + width;
    const bottom = y + height;
    if (x >= size.width + outer || y >= size.height + outer || right <= -outer || bottom <= -outer)
      return false;
    return (
      x < left - E ||
      y < top - E ||
      right > size.width - far + E ||
      bottom > size.height - under + E
    );
  });
}

/** V167-X2: a stroke with uneven sides as a border, which lies inside the box. */
function writeBorder(sheet: Sheet, layer: Layer, stroke: Stroke, rule: Rule): void {
  const widths = strokeSideWidths(stroke);
  const bottom = stroke === layer.strokes[0];
  const width = STROKE_SIDES.map((side) => {
    const text = px(widths[side]);
    return bottom && stroke.sides?.[side] === undefined
      ? bound(sheet, layer, 'strokeWidth', stroke.width, text)
      : text;
  }).join(' ');
  rule.set('border-style', 'solid');
  rule.set('border-width', width);
  rule.set('border-color', strokeColor(sheet, layer, stroke, rule));
  if (!rule.sets('box-sizing')) rule.set('box-sizing', 'border-box');
  if (rule.sets('background')) rule.set('background-origin', 'border-box');
  if (autoLayoutOf(layer.root)?.strokesInLayout !== true) {
    rule.note('the stroke is written as a border, which takes room in a page');
  } else {
    // V169-C3: the padding is less by the border.
    if (layer.children.some((child) => child.visible && isAbsolute(child))) {
      rule.note('absolute layers start inside the border');
    }
    const insets = insetsIn(layer);
    if (STROKE_SIDES.some((side, i) => widths[side] > insets[i]! + 1e-6)) {
      rule.note('the border takes more room than the stroke does on the canvas');
    }
  }
  if (stroke.align !== 'inside') {
    rule.note('the position of the stroke (a border lies inside the box)');
  }
  const { top, right, bottom: under, left } = sideReach(stroke).outset;
  const corners = [
    [top, left],
    [top, right],
    [under, right],
    [under, left],
  ] as const;
  if (
    stroke.join !== 'miter' &&
    layer.radii.some((radius, i) => radius === 0 && Math.min(...corners[i]!) > 1)
  ) {
    cornerNote(stroke, rule);
  }
  if (
    layer.effects.some((effect) => effect.visible && effect.kind === 'innerShadow') &&
    layer.fills.some((fill) => covers(sheet, fill))
  ) {
    rule.note('the inner shadow starts inside the border');
  }
  if (childNear(layer, widths, 0)) {
    rule.note('the stroke over the content; a page draws the content over it');
  }
}

function cornerNote({ join }: Stroke, rule: Rule): void {
  rule.note(`the ${join === 'round' ? 'round' : 'bevelled'} corners of the stroke`);
}

function writeStroke(sheet: Sheet, layer: Layer, rule: Rule): void {
  const strokes = visibleStrokes(layer);
  const stroke = strokes.at(-1);
  if (stroke === undefined) return;
  if (strokes.length > 1) rule.note(`the strokes under the top one (${SVG_KEEPS_ALL})`);
  if (stroke.sides !== undefined) {
    writeBorder(sheet, layer, stroke, rule);
    return;
  }
  if (stroke.dash !== null) rule.note('the lengths of the dashes');
  const width = strokeWidth(sheet, layer, stroke);
  const style = stroke.dash === null ? 'solid' : 'dashed';
  rule.set('outline', `${width} ${style} ${strokeColor(sheet, layer, stroke, rule)}`);
  const share = stroke.align === 'inside' ? 1 : stroke.align === 'outside' ? 0 : 0.5;
  if (share > 0) {
    const calc = share === 1 ? `calc(${width} * -1)` : `calc(${width} / -2)`;
    rule.set('outline-offset', width.startsWith('var(') ? calc : px(-stroke.width * share));
  }
  const inner = stroke.width * share;
  const outer = stroke.width - inner;
  if (
    outer > 1 &&
    stroke.join !== 'miter' &&
    layer.shape === 'box' &&
    layer.radii.some((radius) => radius === 0)
  ) {
    cornerNote(stroke, rule);
  }
  if (childNear(layer, inner, layer.clips ? 0 : outer)) {
    rule.note('the stroke over the content; a page draws the content over it');
  }
}

function writeEffects(sheet: Sheet, layer: Layer, rule: Rule): void {
  const visible = layer.effects.filter((effect) => effect.visible);
  if (visible.length === 0) return;
  const { shape, fills, strokes, size, root } = layer;
  const box = shape === 'box' || shape === 'ellipse';
  const filters: string[] = [];
  const shadows: string[] = [];
  const spreads =
    box &&
    (root.type === 'rectangle' ||
      root.type === 'ellipse' ||
      ((root.type === 'frame' || root.type === 'symbol') && layer.clips)) &&
    showsSpread({
      shape: root.type === 'rectangle' || root.type === 'ellipse' ? root.type : 'frame',
      ...size,
      fills,
      effects: layer.effects,
    });
  // V160-P7: how far the strokes reach out of the box; a border lies inside it (V167-X2).
  const outlines = strokes.filter(({ sides }) => sides === undefined);
  const reach = box ? 0 - layerOutline(size.width, size.height, SQUARE, outlines).x : 0;
  const opaque = box && fills.some((fill) => covers(sheet, fill));
  for (const effect of visible) {
    if (effect.kind === 'layerBlur') {
      if (shape === 'outline' || shape === 'line') rule.note(`the blur (${SVG_KEEPS})`);
      continue;
    }
    if (effect.kind === 'backgroundBlur') {
      if (shape !== 'line' && fillCoverage(fills) > 0) {
        if (effect.radius > 0) rule.set('backdrop-filter', `blur(${px(effect.radius / 2)})`);
      } else rule.note('the background blur');
      continue;
    }
    if (shape === 'outline' || shape === 'line') {
      rule.note(`the shadow (${SVG_KEEPS})`);
      continue;
    }
    const inner = effect.kind === 'innerShadow';
    const spread = spreads ? spreadOf(effect) : 0;
    const offsets = `${px(effect.offsetX)} ${px(effect.offsetY)}`;
    const color = cssColor(effect.color);
    if (opaque) {
      const framed = root.type !== 'rectangle' && root.type !== 'ellipse';
      const grown = inner ? spread - (spreads && framed ? 0 : reach) : spread + reach;
      const last = number(grown) === '0' ? '' : ` ${px(grown)}`;
      shadows.unshift(`${inner ? 'inset ' : ''}${offsets} ${px(effect.radius)}${last} ${color}`);
      if (inner) {
        const near =
          effect.radius +
          Math.max(Math.abs(effect.offsetX), Math.abs(effect.offsetY)) +
          Math.max(0, spread);
        if (visibleStrokes(layer).length > 0 || childNear(layer, near, 0)) {
          rule.note('the inner shadow over the stroke and the content');
        }
      } else if (!layer.clips && childNear(layer, 0, Infinity)) {
        rule.note('the shadow of the content outside the box');
      }
    } else if (inner) {
      rule.note(`the inner shadow (${SVG_KEEPS})`);
    } else {
      if (spread !== 0) rule.note('the spread of the shadow');
      filters.unshift(`drop-shadow(${offsets} ${px(effect.radius / 2)} ${color})`);
    }
  }
  const blur = visible.find((effect) => effect.kind === 'layerBlur');
  if (blur !== undefined && blur.radius > 0 && shape !== 'outline' && shape !== 'line') {
    filters.push(`blur(${px(blur.radius / 2)})`);
  }
  if (shadows.length > 0) rule.set('box-shadow', shadows.join(', '));
  if (filters.length > 0) rule.set('filter', filters.join(' '));
}

// --- Size, place and auto layout (V160-P1 to P3) ---

const nodesView = (layer: Layer) => {
  const byId = new Map(layer.children.map((child) => [child.id, child]));
  return { tree: { node: (id: string) => byId.get(id) } };
};

/** The children of an auto layout that it lays out, and those of its lines; read once a layer. */
type Flow = Readonly<{ nodes: readonly NodeV8[]; lines: readonly (readonly NodeV8[])[] }>;
const flows = new WeakMap<Layer, Flow>();

function flowOf(layer: Layer): Flow {
  let flow = flows.get(layer);
  if (flow === undefined) {
    const layout = autoLayoutOf(layer.root);
    const nodes = layout === null ? [] : participantsOf(nodesView(layer), layer.root);
    flow = {
      nodes,
      lines: layout !== null && wraps(layout) ? linesOf(layer.root, nodes) : [nodes],
    };
    flows.set(layer, flow);
  }
  return flow;
}

/** Which axes of `layer` hug in effect: an auto layout with a participant. */
function hugsOf(layer: Layer): Readonly<Record<Axis, boolean>> {
  const { node, root } = layer;
  if (node.type === 'instance') return hugsInEffect(node, root);
  const { horizontal, vertical } = layoutSizingOf(node);
  return { horizontal: horizontal === 'hug', vertical: vertical === 'hug' };
}

/** Whether `child` fills `axis` of `parent` with an effect there (V160-P3). */
function fillsAxis(parent: Layer, child: NodeV8, axis: Axis): boolean {
  if (child.type === 'line' || !takesFill(child, axis)) return false;
  if (layoutSizingOf(parent.root)[axis] === 'hug') {
    // In a wrapping row a height fill always holds.
    if (axis === 'horizontal' || !wraps(autoLayoutOf(parent.root)!)) return false;
  }
  if (axis === 'vertical' && wraps(autoLayoutOf(parent.root)!)) {
    const line = flowOf(parent).lines.find((one) => one.includes(child));
    return line === undefined || !line.every((one) => takesFill(one, axis));
  }
  return true;
}

/** The auto layout that `layer` stands in the flow of, or null. */
function parentLayout(sheet: Sheet, { node }: Layer): Layer | null {
  const parent = sheet.tree.node(node.parent);
  if (parent === undefined || autoLayoutOf(parent) === null || isAbsolute(node)) return null;
  let layer = sheet.parents.get(parent.id);
  if (layer === undefined) {
    layer = layerOf(sheet, parent);
    sheet.parents.set(parent.id, layer);
  }
  return layer;
}

/** The paddings of `layer`, which has auto layout, each with the room of its strokes (V169-C3). */
function insetsIn({ root, room }: Layer): AutoLayout['padding'] {
  const [top, right, bottom, left] = autoLayoutOf(root)!.padding;
  return [top + room[0], right + room[1], bottom + room[2], left + room[3]];
}

/** What `node` keeps free along `axis`, an instance as its component is drawn. */
function paddingOn(sheet: Sheet, node: NodeV8, axis: Axis): number {
  const layer = node.type === 'instance' ? layerOf(sheet, node) : null;
  const layout = autoLayoutOf(layer?.root ?? node);
  if (layout === null) return 0;
  const [top, right, bottom, left] = layer === null ? insetsOf(node, layout) : insetsIn(layer);
  return axis === 'horizontal' ? left + right : top + bottom;
}

const bases = new WeakMap<Layer, number>();

/** V160-P3: the basis that the children of `parent` which fill its main axis have in common. */
function basisOf(sheet: Sheet, parent: Layer): number {
  const { direction } = autoLayoutOf(parent.root)!;
  let basis = bases.get(parent);
  if (basis === undefined) {
    basis = 0;
    if (!wraps(autoLayoutOf(parent.root)!)) {
      for (const child of flowOf(parent).nodes) {
        if (!fillsAxis(parent, child, direction)) continue;
        basis = Math.max(basis, paddingOn(sheet, child, direction));
      }
    }
    bases.set(parent, basis);
  }
  return basis;
}

/** What `baselineLine` reads: the nodes of `layer`, and the texts as the canvas lays them out. */
const readEnv = (sheet: Sheet, layer: Layer) => {
  const own = nodesView(layer).tree;
  return {
    tree: { node: (id: string) => own.node(id) ?? sheet.tree.node(id) },
    measure: sheet.source.layout,
    onUnmeasured: () => {},
    shown: layer.shown,
  };
};

/** How high its content makes `layer` on a page, where a child that fills counts with its own. */
function contentHeight(sheet: Sheet, layer: Layer): number {
  const layout = autoLayoutOf(layer.root);
  const { nodes, lines } = flowOf(layer);
  if (layout === null || nodes.length === 0) return 0;
  const { direction, gap, counterGap } = layout;
  const padding = insetsIn(layer);
  const heights = (line: readonly NodeV8[]) =>
    line.map((node) => {
      if (!fillsAxis(layer, node, 'vertical')) return rotatedBounds(node).height;
      const { minHeight = 0, maxHeight = Infinity } =
        ('layoutLimits' in node && node.layoutLimits) || {};
      // The content of an instance is no part of the tree, and neither are its children's.
      const own =
        sheet.tree.node(node.id) === undefined ? 0 : contentHeight(sheet, layerOf(sheet, node));
      return Math.max(minHeight, Math.min(maxHeight, own));
    });
  const sum = (values: readonly number[], between: number) =>
    values.reduce((total, value) => total + value, Math.max(0, between) * (values.length - 1));
  // V169-B2: the layers that stand on a baseline can need more height than the highest of them.
  const extent = (line: readonly NodeV8[]) =>
    isBaselineRow(layer.root) ? baselineLine(readEnv(sheet, layer), layer.root, line).extent : 0;
  const inner =
    direction === 'vertical'
      ? sum(heights(nodes), gap)
      : sum(
          lines.map((line) => Math.max(extent(line), ...heights(line))),
          counterGap ?? gap,
        );
  return padding[0] + inner + padding[2];
}

function writeSize(sheet: Sheet, layer: Layer, parent: Layer | null, rule: Rule): void {
  const { node, root, size } = layer;
  const layout = autoLayoutOf(root);
  const hugs = hugsOf(layer);
  const flow = flowOf(layer).nodes.length;
  const outer = parent === null ? null : autoLayoutOf(parent.root)!;
  for (const axis of AXES) {
    const side = SIDE[axis];
    const filling = parent !== null && fillsAxis(parent, node, axis);
    const hug =
      node.type === 'text'
        ? node.sizing === 'autoWidth' || (node.sizing === 'autoHeight' && axis === 'vertical')
        : hugs[axis] && flow > 0 && !(axis === 'horizontal' && wraps(layout!));
    const ofRoot = node.type === 'instance' && hugs[axis];
    const limits = takesLimits(ofRoot ? root : node, axis, parent !== null, filling)
      ? ((ofRoot ? root : node) as LayoutFields).layoutLimits!
      : {};
    const [min, max] =
      axis === 'horizontal'
        ? [limits.minWidth, limits.maxWidth]
        : [limits.minHeight, limits.maxHeight];
    const main = outer?.direction === axis;
    if (filling && main) {
      rule.set('flex', `1 1 ${px(basisOf(sheet, parent))}`);
    } else if (filling) {
      if ((min !== undefined || max !== undefined) && !wraps(outer!)) rule.set(side, '100%');
      else rule.set('align-self', 'stretch');
      if (
        axis === 'vertical' &&
        wraps(outer!) &&
        Math.min(max ?? Infinity, contentHeight(sheet, layer)) > size.height + 1e-6
      ) {
        rule.note('the height of the line, which the content of this layer raises on a page');
      }
    } else if (hug) {
      if (axis === 'horizontal') rule.set('width', 'fit-content');
    } else rule.set(side, bound(sheet, layer, side, size[side], px(size[side])));
    if (min !== undefined) rule.set(`min-${side}`, px(min));
    else if (filling && main) rule.set(`min-${side}`, px(MIN_FILL_SIZE));
    if (max !== undefined) rule.set(`max-${side}`, px(max));
    if (main && !filling) rule.set('flex-shrink', '0');
  }
}

/** V169-C2: how `node` stands in `parent`, a baseline row. */
function writeBaseline(sheet: Sheet, parent: Layer, node: NodeV8, rule: Rule): void {
  if (!node.visible || !isBaselineRow(parent.root)) return;
  if (!takesBaseline(parent.root, node)) {
    if (!rule.sets('align-self')) rule.set('align-self', 'flex-start');
    return;
  }
  const env = readEnv(sheet, parent);
  const sources = [...baselineSources(env, node)];
  // The layout stands a flipped instance on its bottom edge (V169-X4).
  const flipped = (source: NodeV8) =>
    source.type === 'instance' &&
    (source.flipX === true || source.flipY === true) &&
    autoLayoutOf(sheet.tree.node(source.symbol)) !== null;
  if (sources.some(({ type }) => type === 'line')) rule.note('the baseline of a line');
  else if (sources.some(({ rotation }) => rotation !== 0)) {
    rule.note('the baseline of a turned layer (a page keeps the unturned one)');
  } else if (sources.some(flipped)) {
    rule.note('the baseline of a flipped instance (a page takes that of its content)');
  } else if (baselineOutside(env, node)) {
    rule.note('the baseline of content outside its box (a page keeps it at the edge)');
  }
}

/** V160-P2: the position, and the rotation of a layer other than a line. */
function writePlace(sheet: Sheet, layer: Layer, parent: Layer | null, rule: Rule): void {
  const { node, children } = layer;
  const inPage = sheet.tree.page(node.parent) !== undefined;
  if (parent !== null || (inPage && children.length > 0)) rule.set('position', 'relative');
  else if (!inPage) {
    rule.set('position', 'absolute');
    rule.set('left', px(node.frame.x));
    rule.set('top', px(node.frame.y));
  }
  const turn = degrees(node.rotation);
  if (turn === '0deg') return;
  rule.set('transform', `rotate(${turn})`);
  if (parent !== null && turn !== '180deg' && turn !== '-180deg') {
    rule.note('the room that the turned layer takes in the auto layout');
  }
}

const ALIGN = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  baseline: 'baseline',
} as const;

/**
 * V169-C3: the padding `value` of a side, bound to `key`, with the stroke room `room`, less the
 * width `border` of a border that the rule writes there.
 */
function paddingText(
  sheet: Sheet,
  layer: Layer,
  key: BindingKey,
  value: number,
  room: number,
  border: number,
): string {
  const text = bound(sheet, layer, key, value, px(value));
  if (!text.startsWith('var(')) return px(Math.max(0, value + room - border));
  if (border > 0 && value + room <= border) return '0';
  const rest = px(room - border);
  if (rest === '0') return text;
  // A sum of a length and a bare 0 is no length.
  const length = value === 0 ? bound(sheet, layer, key, value, '0px') : text;
  return `calc(${length} + ${rest})`;
}

/** V169-C3: whether the room of the strokes, or the border they are, has a variable's width. */
function boundRoom(sheet: Sheet, layer: Layer, border: Stroke | undefined): boolean {
  const [stroke] = layer.strokes;
  if (stroke === undefined || autoLayoutOf(layer.root)?.strokesInLayout !== true) return false;
  if (!bound(sheet, layer, 'strokeWidth', stroke.width, '').startsWith('var(')) return false;
  if (stroke === border) return true;
  const own = (side: StrokeSide) => stroke.sides?.[side] !== undefined;
  return stroke.width > 0 && stroke.align !== 'outside' && !STROKE_SIDES.every(own);
}

function writeLayout(sheet: Sheet, layer: Layer, rule: Rule): void {
  const layout = autoLayoutOf(layer.root);
  if (layout === null) return;
  const { direction, gap, primaryAlign } = layout;
  const align = crossAlignOf(layout);
  const { nodes: flow, lines } = flowOf(layer);
  const wrapped = wraps(layout);
  const column = direction === 'vertical';
  rule.set('display', 'flex');
  if (column) rule.set('flex-direction', 'column');
  if (wrapped) {
    rule.set('flex-wrap', 'wrap');
    rule.set('align-content', ALIGN[align === 'baseline' ? 'start' : align]);
  }
  const fillers = flow.filter((child) => fillsAxis(layer, child, direction));
  // Beside a child that fills, the canvas keeps the gap, also where a maximum leaves room.
  const spaced = primaryAlign === 'spaceBetween' && (wrapped || fillers.length === 0);
  rule.set(
    'justify-content',
    primaryAlign !== 'spaceBetween' ? ALIGN[primaryAlign] : spaced ? 'space-between' : ALIGN.start,
  );
  rule.set('align-items', ALIGN[align]);
  const between = spaced && !wrapped;
  if (
    spaced &&
    lines.some(
      (line) =>
        line.length > 1 &&
        line.some((child) => {
          const { maxWidth = Infinity } = ('layoutLimits' in child && child.layoutLimits) || {};
          return fillers.includes(child) && child.frame.width > maxWidth - 1e-6;
        }),
    )
  ) {
    rule.note('the gap beside a child that its maximum width holds');
  }
  const [top, right, bottom, left] = insetsIn(layer);
  // The gaps count in a size that hugs, so they stay there; a maximum can leave less for them.
  const hugged = hugsOf(layer)[direction];
  if (between && flow.length > 1) {
    const used = flow.reduce((sum, child) => sum + rotatedBounds(child)[SIDE[direction]], 0);
    const room = layer.size[SIDE[direction]] - (column ? top + bottom : left + right);
    if (used > room + 1e-6) {
      rule.note('children that overlap');
    } else if (hugged && used + gap * (flow.length - 1) > room + 1e-6) {
      rule.note('children nearer than the gap, since the maximum size leaves less room');
    }
  }
  if (!between || hugged) {
    const lineGap = layout.counterGap ?? gap;
    if (
      !between &&
      ((gap < 0 && flow.length > lines.length) || (wrapped && lineGap < 0 && lines.length > 1))
    ) {
      rule.note('the negative gap');
    }
    const gapText = gap < 0 ? '0' : bound(sheet, layer, 'gap', gap, px(gap));
    const both =
      wrapped && layout.counterGap !== undefined && layout.counterGap !== gap
        ? `${px(Math.max(0, lineGap))} ${gapText}`
        : gapText;
    if (both !== '0') rule.set('gap', both);
  }
  const drawn = layout.strokesInLayout === true ? visibleStrokes(layer).at(-1) : undefined;
  const border = drawn?.sides === undefined ? undefined : drawn;
  const widths = border === undefined ? allEdges(0) : strokeSideWidths(border);
  const sides = (['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const).map(
    (key, i) =>
      paddingText(sheet, layer, key, layout.padding[i]!, layer.room[i]!, widths[STROKE_SIDES[i]!]),
  );
  if (boundRoom(sheet, layer, border)) {
    rule.note('the room of the stroke in the padding is a number and does not follow the variable');
  }
  if (sides.every((side) => side === '0')) return;
  rule.set('padding', shorthand(sides));
  rule.set('box-sizing', 'border-box');
}

/** Four values in the shortest form of `padding`; of `border-radius`, whose order is the same. */
function shorthand(sides: readonly string[]): string {
  const [a, b, c, d] = sides;
  if (b !== d) return sides.join(' ');
  if (a !== c) return `${a} ${b} ${c}`;
  return a === b ? a! : `${a} ${b}`;
}

// --- Text (V160-P9) ---

/**
 * V-161 contract, section 8: two runs of `node` that differ only in their link, or of which one
 * states the node's own letter spacing, are one style.
 */
const styleKey = (node: TextNodeV8, run: TextRun): string => {
  const { text: _text, link: _link, letterSpacing: _spacing, ...style } = run;
  void [_text, _link, _spacing];
  return JSON.stringify([style, runLetterSpacing(node, run)]);
};

function writeText(sheet: Sheet, layer: Layer, node: TextNodeV8, rule: Rule): void {
  const lengths = new Map<string, number>();
  for (const run of node.runs) {
    const key = styleKey(node, run);
    lengths.set(key, (lengths.get(key) ?? 0) + run.text.length);
  }
  const most = Math.max(...lengths.values());
  const run = node.runs.find((one) => lengths.get(styleKey(node, one)) === most)!;
  if (lengths.size > 1) rule.note('some of the text has another style');
  if (node.runs.some(({ link }) => link !== undefined)) rule.note('links');
  const generic = GENERIC_FAMILIES.has(run.family.toLowerCase());
  const family = run.family.replace(/["\\]/gu, '\\$&').replace(/[\n\r\f]+/gu, ' ');
  rule.set('font-family', generic ? run.family : `"${family}"`);
  rule.set('font-size', bound(sheet, layer, 'fontSize', run.size, px(run.size)));
  rule.set('font-weight', String(run.weight ?? 400));
  if (run.italic === true) rule.set('font-style', 'italic');
  const { lineHeightPx } = node;
  rule.set('line-height', lineHeightPx === undefined ? number(node.lineHeight) : px(lineHeightPx));
  const letterSpacing = runLetterSpacing(node, run);
  if (letterSpacing !== 0) rule.set('letter-spacing', `${number(letterSpacing)}em`);
  if (node.align !== 'left') rule.set('text-align', node.align);
  const lines = [
    ...(run.underline === true ? ['underline'] : []),
    ...(run.strikethrough === true ? ['line-through'] : []),
  ];
  if (lines.length > 0) rule.set('text-decoration', lines.join(' '));
  if (run.case !== undefined && run.case !== 'none') {
    const cases = { upper: 'uppercase', lower: 'lowercase', title: 'capitalize' } as const;
    rule.set('text-transform', cases[run.case]);
  }
  rule.set('white-space', node.sizing === 'autoWidth' ? 'pre' : 'pre-wrap');
  if (node.sizing !== 'autoWidth') {
    // As the canvas breaks lines: Korean between words, a word longer than the box anywhere.
    rule.set('word-break', 'keep-all');
    rule.set('overflow-wrap', 'anywhere');
  }
  const { color } = run;
  if ('stops' in color) {
    rule.set(
      'background',
      cssGradient(color, layer.size, 1, (note) => rule.note(note)),
    );
    rule.set('-webkit-background-clip', 'text');
    rule.set('background-clip', 'text');
    rule.set('color', 'transparent');
  } else rule.set('color', bound(sheet, layer, 'text', color, cssColor(color)));
  const aligned = node.sizing === 'fixed' ? node.verticalAlign : undefined;
  if (node.truncate === true) {
    const held =
      node.sizing === 'fixed'
        ? Math.max(
            1,
            Math.floor(
              (node.frame.height * (1 + 1e-6)) / (lineHeightPx ?? run.size * node.lineHeight),
            ),
          )
        : Infinity;
    const count = Math.min(held, node.maxLines ?? Infinity);
    if (count !== Infinity) {
      rule.set('display', '-webkit-box');
      rule.set('-webkit-box-orient', 'vertical');
      rule.set('-webkit-line-clamp', String(count));
      rule.set('overflow', 'hidden');
    }
    if (aligned !== undefined) rule.note('the vertical alignment of a truncated text');
  } else if (aligned !== undefined) {
    rule.set('display', 'flex');
    rule.set('flex-direction', 'column');
    rule.set('justify-content', aligned === 'middle' ? 'center' : 'flex-end');
  }
  if (node.paragraphs?.some(({ list }) => list !== undefined) === true) rule.note('the lists');
  if (node.paragraphSpacing !== undefined) rule.note('the space between paragraphs');
  if (node.flipX === true || node.flipY === true) rule.note('the mirrored text');
}

// --- Shapes and lines (V160-P10, P11) ---

function writeOutline(sheet: Sheet, layer: Layer, rule: Rule): void {
  const { node } = layer;
  const strokes = visibleStrokes(layer);
  if (strokes.length > 0) rule.note(`the stroke (${SVG_KEEPS})`);
  // V168-X2.
  if (strokes.some((stroke) => showsHeads(node, stroke))) {
    rule.note(`the arrowheads (${SVG_KEEPS_ALL})`);
  }
  let shape = node;
  if (node.type === 'boolean') {
    const equal = equalPath(
      node,
      sheet.results.result(node, (id) => sheet.tree.node(id)),
    );
    if (equal === null) {
      rule.note('the shape, which has no result');
      return;
    }
    shape = equal;
  }
  if (!('fills' in shape) || !layer.fills.some(fillDraws)) return;
  const outline = fillOutline(shape, sheet.source.custom);
  if (outline === null) {
    rule.note('the shape');
    return;
  }
  writeFills(sheet, layer, rule);
  const evenOdd = outline.fillRule === 'evenodd' ? 'evenodd, ' : '';
  rule.set('clip-path', `path(${evenOdd}"${svgPathData(outline)}")`);
}

function writeLine(
  sheet: Sheet,
  layer: Layer,
  node: Extract<NodeV8, { type: 'line' }>,
  parent: Layer | null,
  rule: Rule,
): void {
  const { frame, points, rotation } = node;
  const [x0, y0, x1, y1] = points;
  const dx = (x1 - x0) * frame.width;
  const dy = (y1 - y0) * frame.height;
  const strokes = visibleStrokes(layer);
  const stroke = strokes.at(-1);
  const thick = stroke?.width ?? 0;
  const ends = stroke === undefined || stroke.cap === 'butt' ? 0 : thick;
  const length = Math.hypot(dx, dy) + ends;
  // The box stands so that its middle, about which it turns, is that of the drawn line.
  const middle = apply(
    localTransform(frame, rotation),
    ((x0 + x1) / 2) * frame.width,
    ((y0 + y1) / 2) * frame.height,
  );
  const left = middle.x - length / 2;
  const top = middle.y - thick / 2;
  rule.set('width', px(length));
  rule.set('height', stroke === undefined ? '0' : strokeWidth(sheet, layer, stroke));
  if (parent !== null) {
    const room = rotatedBounds(node);
    rule.set('position', 'relative');
    rule.set('flex-shrink', '0');
    const margins = [
      top - room.y,
      room.x + room.width - left - length,
      room.y + room.height - top - thick,
      left - room.x,
    ].map(px);
    if (margins.some((margin) => margin !== '0')) rule.set('margin', shorthand(margins));
  } else if (sheet.tree.page(node.parent) === undefined) {
    rule.set('position', 'absolute');
    rule.set('left', px(left));
    rule.set('top', px(top));
  }
  const turn = degrees(Math.atan2(dy, dx) + rotation);
  if (turn !== '0deg') rule.set('transform', `rotate(${turn})`);
  if (stroke === undefined) return;
  if (strokes.length > 1) rule.note(`the strokes under the top one (${SVG_KEEPS_ALL})`);
  if (stroke.dash !== null) rule.note(`the dashes (${SVG_KEEPS_ALL})`);
  if (node.startArrow !== 'none' || node.endArrow !== 'none') {
    rule.note(`the arrowheads (${SVG_KEEPS_ALL})`);
  }
  if (stroke.cap === 'round') rule.set('border-radius', px(thick / 2));
  rule.set('background', strokeColor(sheet, layer, stroke, rule));
}

// --- Rules ---

function writeComments({ document }: Sheet, layer: Layer, rule: Rule): void {
  if (!layer.node.visible) rule.comment('Hidden layer');
  const named = [
    ['fill', 'Fill', document.colorStyles],
    ['text', 'Fill', document.colorStyles],
    ['stroke', 'Stroke', document.colorStyles],
    ['textStyle', 'Text', document.textStyles],
    ['effectStyle', 'Effect', document.effectStyles],
  ] as const;
  for (const [key, label, table] of named) {
    const ref = layer.bound(key)?.ref;
    if (ref === undefined || !('style' in ref)) continue;
    const style = table?.find(({ id }) => id === ref.style);
    if (style !== undefined) rule.comment(`${label} style: ${style.name}`);
  }
}

function writeCorners(sheet: Sheet, layer: Layer, rule: Rule): void {
  if (layer.shape === 'ellipse') {
    rule.set('border-radius', '50%');
    return;
  }
  const [first, ...rest] = layer.radii;
  const text = rest.every((radius) => radius === first)
    ? bound(sheet, layer, 'cornerRadius', first, px(first))
    : shorthand(layer.radii.map(px));
  if (text !== '0') rule.set('border-radius', text);
  const { width, height } = layer.size;
  if (smoothsBox(width, height, clampedRadii(layer.radii, width, height), layer.smoothing)) {
    // V170-X2.
    rule.note('corner smoothing is not written (CSS has no property for it)');
  }
}

function writeLayer(sheet: Sheet, layer: Layer): Rule {
  const rule = new Rule();
  const { node, shape } = layer;
  writeComments(sheet, layer, rule);
  const parent = parentLayout(sheet, layer);
  if (node.type === 'line') writeLine(sheet, layer, node, parent, rule);
  else {
    writeSize(sheet, layer, parent, rule);
    writePlace(sheet, layer, parent, rule);
  }
  if (parent !== null) writeBaseline(sheet, parent, node, rule);
  writeLayout(sheet, layer, rule);
  if (shape === 'box' || shape === 'ellipse') {
    writeCorners(sheet, layer, rule);
    if (layer.clips && layer.children.length > 0) rule.set('overflow', 'hidden');
    writeFills(sheet, layer, rule);
    writeStroke(sheet, layer, rule);
  } else if (shape === 'outline') writeOutline(sheet, layer, rule);
  else if (node.type === 'text') writeText(sheet, layer, node, rule);
  if (node.type === 'maskGroup') rule.note(`the mask (${SVG_KEEPS})`);
  if (node.type === 'instance' && (node.flipX === true || node.flipY === true)) {
    rule.note('the mirrored content');
  }
  writeEffects(sheet, layer, rule);
  const opacity = bound(sheet, layer, 'opacity', layer.opacity, number(layer.opacity));
  if (opacity !== '1') rule.set('opacity', opacity);
  const stacks = autoLayoutOf(layer.root)?.firstOnTop === true;
  if (node.blendMode === 'normal') {
    if ((isContainer(node) && node.type !== 'boolean') || node.type === 'instance') {
      rule.set('isolation', 'isolate');
    }
  } else {
    if (node.blendMode !== 'passThrough') rule.set('mix-blend-mode', kebab(node.blendMode));
    else if (stacks) {
      rule.note(
        'isolation, which the order needs, keeps blend modes inside from mixing with what is behind',
      );
    }
    if (stacks) rule.set('isolation', 'isolate');
  }
  // V169-C4: the order in which the parent draws its children.
  const above = sheet.tree.node(node.parent);
  if (above !== undefined && autoLayoutOf(above)?.firstOnTop === true) {
    const order = paintOrder(above, (id) => sheet.tree.node(id));
    rule.set('z-index', String(order.indexOf(node.id) + 1));
  }
  if (!node.visible) rule.set('display', 'none');
  return rule;
}

/** V160-Q: the style sheet of the nodes `ids` of `source.pageId`, or null without one. */
export function buildCss(source: ExportSource, ids: readonly unknown[]): CssExport | null {
  const { document, pageId } = source;
  const tree = documentTree(document);
  const page = tree.page(pageId);
  if (page === undefined) return null;
  const asked = new Set(
    ids.filter(
      (id): id is string =>
        typeof id === 'string' && tree.node(id) !== undefined && pageOf(tree, id) === pageId,
    ),
  );
  if (asked.size === 0) return null;
  const sheet: Sheet = {
    source,
    document,
    tree,
    results: source.results ?? new BooleanResults({ geometry: source.custom }),
    variables: variableNames(document),
    pictures: new Map(),
    parents: new Map(),
  };
  const used = new Set<string>();
  const rules: string[] = [];
  let notes = 0;
  // V160-T1: a container before its content, the bottom layer first.
  for (const id of page.children.flatMap((child) => subtree(tree, child))) {
    if (!asked.has(id)) continue;
    const node = tree.node(id)!;
    const rule = writeLayer(sheet, layerOf(sheet, node));
    const name = slug(node.name);
    rules.push(rule.text(free(name === '' ? 'layer' : name.replace(/^(?=\d)/u, 'layer-'), used)));
    notes += rule.noteCount;
  }
  return { text: rules.join('\n'), notes };
}
