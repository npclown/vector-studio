import { cornerRadiiOf, takesCorners, withCornerRadii } from './corners.js';
import { samePaint } from './paint.js';
import {
  mapRuns,
  sameTypography,
  textOf,
  typographyOf,
  withRuns,
  withRunText,
  withRunTypography,
} from './text-style.js';
import type {
  AutoLayout,
  BindingKey,
  BindingRef,
  ColorStyle,
  DocumentV8,
  Effect,
  EffectStyle,
  GridStyle,
  LayoutFields,
  LayoutGrid,
  ModeHolderNode,
  NamedTextStyle,
  NodeV8,
  Paint,
  TextRun,
  Typography,
  Variable,
  VariableAlias,
  VariableSet,
  VariableValue,
} from './types.js';

// V-39 contract (docs/plans/viz-v39-styles-variables-contract.md), sections 2 and 3: the pure
// rules of bindings, shared by the model's document check (V39-S5, S6) and the editor's resync
// (E1), bind (E2) and detach (E4) passes.

/** The binding keys in canonical order (V39-S4, V39-S7). */
export const BINDING_KEYS: readonly BindingKey[] = Object.freeze([
  'fill',
  'stroke',
  'text',
  'opacity',
  'strokeWidth',
  'cornerRadius',
  'gap',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'width',
  'height',
  'fontSize',
  'characters',
  'visible',
  'textStyle',
  'effectStyle',
  'gridStyle',
]);

/** The most colour styles, and the most variables (V39-S1, S2). */
export const MAX_COLOR_STYLES = 1000;
export const MAX_VARIABLES = 1000;
/** The most text styles (V81-S1). */
export const MAX_TEXT_STYLES = 1000;
/** The most effect styles (V88-S1). */
export const MAX_EFFECT_STYLES = 1000;
/** The most grid styles (V138-C-S1). */
export const MAX_GRID_STYLES = 1000;
/** The most modes of the variable set (V39-S2). */
export const MAX_VARIABLE_MODES = 16;
/** The longest style, variable or mode name in UTF-16 units (V39-S3). */
export const MAX_TABLE_NAME_LENGTH = 200;

/** V34-S3: the bound of `gap` (either sign) and of each padding. */
export const MAX_LAYOUT_SPACING = 10000;

const FILL_TYPES = new Set([
  'rectangle',
  'ellipse',
  'path',
  'boolean',
  'custom',
  'frame',
  'symbol',
  'symbolSet',
  'section',
]);
const STROKE_TYPES = new Set([
  'rectangle',
  'ellipse',
  'line',
  'path',
  'boolean',
  'custom',
  'frame',
  'symbol',
  'symbolSet',
  'section',
]);

/**
 * Whether nodes of `type` have the field `key` binds (V39-S4 read by type, V39-S6's node rule):
 * not whether the field is currently non-null.
 */
export function bindingKeyAllowed(type: string, key: BindingKey): boolean {
  switch (key) {
    case 'fill':
      return FILL_TYPES.has(type);
    case 'stroke':
    case 'strokeWidth':
      return STROKE_TYPES.has(type);
    case 'text':
    case 'textStyle':
    case 'fontSize':
    case 'characters':
      return type === 'text';
    case 'visible':
      return true;
    case 'opacity':
    case 'effectStyle':
      // V174-S1: a section has one opacity and no effects.
      return type !== 'section';
    case 'cornerRadius':
      return type === 'rectangle' || type === 'frame' || type === 'symbol';
    case 'gridStyle':
    case 'gap':
    case 'paddingTop':
    case 'paddingRight':
    case 'paddingBottom':
    case 'paddingLeft':
      return type === 'frame' || type === 'symbol';
    case 'width':
    case 'height':
      return type === 'rectangle' || type === 'ellipse' || type === 'frame';
  }
}

/** The keys of an auto layout's padding, in the order of its entries (V147-S2). */
const PADDING_KEYS = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const;

const LAYOUT_KEYS: ReadonlySet<BindingKey> = new Set([
  'gap',
  ...PADDING_KEYS,
  'width',
  'height',
  'fontSize',
  'characters',
  'visible',
]);

/** Whether `key` binds a value the text layout or the auto layout reads (V-147, a layout key). */
export function isLayoutKey(key: BindingKey): boolean {
  return LAYOUT_KEYS.has(key);
}

/** Whether `key` binds a paint: a style or a colour variable. */
export function isPaintKey(key: BindingKey): boolean {
  return key === 'fill' || key === 'stroke' || key === 'text';
}

/** The tables a binding resolves against: a document's, or a draft's. */
export type BindingTables = Readonly<{
  colorStyles?: readonly ColorStyle[];
  textStyles?: readonly NamedTextStyle[];
  effectStyles?: readonly EffectStyle[];
  gridStyles?: readonly GridStyle[];
  variables?: VariableSet;
}>;

/**
 * The value of a bound property: a typography for `textStyle`, a list for `effectStyle` and, never
 * empty, for `gridStyle`, a string for `characters` and a boolean for `visible`.
 */
export type BindingValue =
  Paint | VariableValue | Typography | readonly Effect[] | readonly LayoutGrid[];

/** What a reference names, or null when it names nothing. */
export type BindingTarget =
  | Readonly<{ kind: 'style'; style: ColorStyle }>
  | Readonly<{ kind: 'textStyle'; style: NamedTextStyle }>
  | Readonly<{ kind: 'effectStyle'; style: EffectStyle }>
  | Readonly<{ kind: 'gridStyle'; style: GridStyle }>
  | Readonly<{ kind: 'variable'; variable: Variable }>;

export function bindingTarget(tables: BindingTables, ref: BindingRef): BindingTarget | null {
  if ('style' in ref) {
    const style = tables.colorStyles?.find((entry) => entry.id === ref.style);
    if (style !== undefined) return { kind: 'style', style };
    const text = tables.textStyles?.find((entry) => entry.id === ref.style);
    if (text !== undefined) return { kind: 'textStyle', style: text };
    const effect = tables.effectStyles?.find((entry) => entry.id === ref.style);
    if (effect !== undefined) return { kind: 'effectStyle', style: effect };
    const grid = tables.gridStyles?.find((entry) => entry.id === ref.style);
    return grid === undefined ? null : { kind: 'gridStyle', style: grid };
  }
  const variable = tables.variables?.items.find((entry) => entry.id === ref.variable);
  return variable === undefined ? null : { kind: 'variable', variable };
}

/**
 * The inclusive range of a number key (V39-S5, V147-S2); paint keys have none. A size is above 0,
 * so its range starts at the least such number.
 */
export function bindingRange(key: BindingKey): readonly [number, number] {
  switch (key) {
    case 'opacity':
      return [0, 1];
    case 'gap':
      return [-MAX_LAYOUT_SPACING, MAX_LAYOUT_SPACING];
    case 'paddingTop':
    case 'paddingRight':
    case 'paddingBottom':
    case 'paddingLeft':
      return [0, MAX_LAYOUT_SPACING];
    case 'width':
    case 'height':
      return [Number.MIN_VALUE, Number.MAX_VALUE];
    case 'fontSize':
      return [0.5, 4096];
    default:
      return [0, Infinity];
  }
}

/** `size` within the node's own size limits on `axis` (V78-S3), where a minimum wins. */
export function withinLimits(node: NodeV8, axis: 'horizontal' | 'vertical', size: number): number {
  const limits = (node as LayoutFields).layoutLimits;
  if (limits === undefined) return size;
  const { minWidth, maxWidth, minHeight, maxHeight } = limits;
  const [min, max] = axis === 'horizontal' ? [minWidth, maxWidth] : [minHeight, maxHeight];
  return Math.max(min ?? 0, Math.min(max ?? Infinity, size));
}

/** The axis a size key binds, or null for another key. */
function axisOf(key: BindingKey): 'horizontal' | 'vertical' | null {
  return key === 'width' ? 'horizontal' : key === 'height' ? 'vertical' : null;
}

/**
 * Whether `target` may bind `key` at all (V39-S4's reference column, E3's `binding-type`): a
 * style or colour variable on a paint key (V85-S4: `text` included), a string variable on
 * `characters`, a boolean one on `visible` (V147-S2), a number variable on every other key, a text style on `textStyle` alone (V81-S3), an effect style on `effectStyle` alone
 * (V88-S3), a grid style on `gridStyle` alone (V138-C-S2).
 */
export function bindingTypeFits(target: BindingTarget, key: BindingKey): boolean {
  for (const kind of ['textStyle', 'effectStyle', 'gridStyle'] as const) {
    if (key === kind || target.kind === kind) return key === target.kind;
  }
  if (target.kind !== 'style' && target.kind !== 'variable') return false;
  if (target.kind === 'style') {
    return isPaintKey(key);
  }
  return target.variable.type === variableTypeOf(key);
}

/** The type of the variables `key` takes; a style key, which takes none, is not asked for. */
function variableTypeOf(key: BindingKey): Variable['type'] {
  if (isPaintKey(key)) return 'color';
  return key === 'characters' ? 'string' : key === 'visible' ? 'boolean' : 'number';
}

/** Whether a variable's stored value refers to another variable (V138-A-S1). */
export function isVariableAlias(value: VariableValue | VariableAlias): value is VariableAlias {
  return typeof value === 'object' && 'alias' in value;
}

/**
 * Why a variable has no value in a mode: `missing` when a variable or mode on the way does not
 * exist, `loop` when the chain comes back to a variable already on it. An object, since any string
 * can be a value (V147-S1).
 */
export type VariableFailure = Readonly<{ failure: 'missing' | 'loop' }>;

/** What a variable's value in one mode comes to: a value, or why it has none. */
export type VariableOutcome = VariableValue | VariableFailure;

const MISSING: VariableFailure = Object.freeze({ failure: 'missing' });
const LOOP: VariableFailure = Object.freeze({ failure: 'loop' });

/** Why an outcome is no value, or null for a value. */
export function variableFailure(outcome: VariableOutcome): VariableFailure['failure'] | null {
  return typeof outcome === 'object' && 'failure' in outcome ? outcome.failure : null;
}

/** The outcomes of each set by mode. A set never changes: an edit makes a new one. */
const outcomes = new WeakMap<VariableSet, Map<string, ReadonlyMap<string, VariableOutcome>>>();

/**
 * V138-A-S2: the outcome of every variable of `set` in `mode`, by ID. Computed once for a set and
 * mode, and each variable once, since a chain may be as long as the table.
 */
export function variableOutcomes(
  set: VariableSet,
  mode: string,
): ReadonlyMap<string, VariableOutcome> {
  let byMode = outcomes.get(set);
  if (byMode === undefined) {
    byMode = new Map<string, ReadonlyMap<string, VariableOutcome>>();
    outcomes.set(set, byMode);
  }
  const known = byMode.get(mode);
  if (known !== undefined) return known;
  const items = new Map(set.items.map((item) => [item.id, item]));
  const out = new Map<string, VariableOutcome>();
  for (const { id } of set.items) {
    const chain = new Set<string>();
    let at = id;
    let outcome = out.get(at);
    while (outcome === undefined) {
      const values = items.get(at)?.values;
      if (chain.has(at)) outcome = LOOP;
      else if (values === undefined || !Object.hasOwn(values, mode)) outcome = MISSING;
      else {
        chain.add(at);
        const value = values[mode]!;
        if (isVariableAlias(value)) {
          at = value.alias;
          outcome = out.get(at);
        } else outcome = value;
      }
    }
    for (const one of chain) out.set(one, outcome);
    out.set(id, outcome);
  }
  byMode.set(mode, out);
  return out;
}

/**
 * The value of the variable `id` in the mode `mode`, with aliases followed in that mode (V-138
 * contract, V138-A-S2): a colour, a number, a string or a boolean; undefined for a variable, mode
 * or target that does not exist and for a loop. `tables` is a document, or its `variables` alone,
 * and must not be changed in place.
 */
export function resolvedVariableValue(
  tables: Readonly<{ variables?: VariableSet }>,
  id: string,
  mode: string,
): VariableValue | undefined {
  if (tables.variables === undefined) return undefined;
  const outcome = variableOutcomes(tables.variables, mode).get(id);
  return typeof outcome === 'object' && 'failure' in outcome ? undefined : outcome;
}

/**
 * Whether every mode's resolved value of a number variable is in `key`'s range (V39-S5: the range
 * holds in every mode, so switching modes never leaves it) and, for a size, left unchanged by the
 * size limits of `node` (V147-S4), so that no layout clamps a bound size.
 * Without a node its limits are not read.
 */
export function bindingRangeFits(
  target: BindingTarget,
  key: BindingKey,
  tables: BindingTables,
  node?: NodeV8,
): boolean {
  if (target.kind !== 'variable' || target.variable.type !== 'number') return true;
  const [min, max] = bindingRange(key);
  const axis = axisOf(key);
  const { id, values } = target.variable;
  return Object.keys(values).every((mode) => {
    const value = resolvedVariableValue(tables, id, mode);
    if (typeof value !== 'number' || value < min || value > max) return false;
    return axis === null || node === undefined || withinLimits(node, axis, value) === value;
  });
}

/**
 * Whether the node is in a state in which `key` may be bound: the axis of a bound size is fixed
 * (V147-S3), and a text with a bound font size has no text style (V147-S5).
 */
function bindingStateFits(node: NodeV8, key: BindingKey): boolean {
  if (key === 'fontSize') return node.bindings?.textStyle === undefined;
  const axis = axisOf(key);
  return axis === null || ((node as LayoutFields).layoutSizing?.[axis] ?? 'fixed') === 'fixed';
}

/** The resolved value of a target in the mode `mode`, or undefined when it has none. */
export function resolvedValue(
  target: BindingTarget,
  tables: BindingTables,
  mode: string | undefined,
): BindingValue | undefined {
  if (target.kind === 'style') return target.style.paint;
  if (target.kind === 'textStyle') return typographyFields(target.style);
  if (target.kind === 'effectStyle') return target.style.effects;
  if (target.kind === 'gridStyle') return target.style.grids;
  return mode === undefined ? undefined : resolvedVariableValue(tables, target.variable.id, mode);
}

function typographyFields(style: Typography): Typography {
  const { family, size, weight, italic, letterSpacing, lineHeight, lineHeightPx } = style;
  return {
    family,
    size,
    ...(weight === undefined ? {} : { weight }),
    ...(italic === undefined ? {} : { italic }),
    letterSpacing,
    lineHeight,
    ...(lineHeightPx === undefined ? {} : { lineHeightPx }),
  };
}

function isTypography(value: BindingValue): value is Typography {
  return typeof value === 'object' && 'lineHeight' in value;
}

/** A list of grids: such a value is never empty, and only a grid has a `type`. */
function isGrids(value: BindingValue): value is readonly LayoutGrid[] {
  return Array.isArray(value) && value.length > 0 && 'type' in (value[0] as Effect | LayoutGrid);
}

function isEffects(value: BindingValue): value is readonly Effect[] {
  return Array.isArray(value) && !isGrids(value);
}

/** Whether two lists of layout grids are equal entry by entry and field by field (V138-C-S2). */
export function sameLayoutGrids(a: readonly LayoutGrid[], b: readonly LayoutGrid[]): boolean {
  return (
    a.length === b.length &&
    a.every((one, index) => {
      const two = b[index]!;
      if (one.size !== two.size || one.visible !== two.visible) return false;
      if (!samePaint(one.color, two.color)) return false;
      if (one.type === 'grid' || two.type === 'grid') return one.type === two.type;
      return (
        one.type === two.type &&
        one.count === two.count &&
        one.align === two.align &&
        one.gutter === two.gutter &&
        one.offset === two.offset
      );
    })
  );
}

/** Whether two effect lists are equal entry by entry and field by field (V88-S2). */
export function sameEffects(a: readonly Effect[], b: readonly Effect[]): boolean {
  return (
    a.length === b.length &&
    a.every((one, index) => {
      const two = b[index]!;
      if (one.kind !== two.kind || one.visible !== two.visible || one.radius !== two.radius) {
        return false;
      }
      if (!('color' in one) || !('color' in two)) return true;
      return (
        one.offsetX === two.offsetX &&
        one.offsetY === two.offsetY &&
        (one.spread ?? 0) === (two.spread ?? 0) &&
        samePaint(one.color, two.color)
      );
    })
  );
}

/**
 * The current value of a node's bound property, or null when the field is absent or null (or,
 * for `text`, `textStyle` and `fontSize`, the runs disagree; for `cornerRadius`, the radii differ).
 */
export function boundValue(node: NodeV8, key: BindingKey): BindingValue | null {
  const record = node as Partial<Record<string, unknown>>;
  switch (key) {
    case 'fill': {
      // V-35: a `fill` binding holds the top fill's paint (fills are bottom first).
      const fills = record.fills as readonly { paint: Paint }[] | undefined;
      return fills?.at(-1)?.paint ?? null;
    }
    case 'stroke': {
      const stroke = record.stroke as { color: Paint } | null | undefined;
      return stroke?.color ?? null;
    }
    case 'strokeWidth': {
      const stroke = record.stroke as { width: number } | null | undefined;
      return stroke?.width ?? null;
    }
    case 'opacity':
      return node.opacity;
    case 'cornerRadius': {
      const radii = cornerRadiiOf(node);
      if (radii === null || radii.some((radius) => radius !== radii[0])) return null;
      return radii[0];
    }
    case 'text': {
      if (node.type !== 'text') return null;
      const first = node.runs[0]!.color;
      return node.runs.every((run) => samePaint(run.color, first)) ? first : null;
    }
    case 'textStyle':
      return node.type === 'text' ? typographyOf(node) : null;
    case 'effectStyle':
      return node.effects;
    case 'gridStyle': {
      const grids = (node.type === 'frame' || node.type === 'symbol') && node.layoutGrids;
      return grids && grids.length > 0 ? grids : null;
    }
    case 'gap':
      return (record.autoLayout as AutoLayout | undefined)?.gap ?? null;
    case 'paddingTop':
    case 'paddingRight':
    case 'paddingBottom':
    case 'paddingLeft':
      return (
        (record.autoLayout as AutoLayout | undefined)?.padding[PADDING_KEYS.indexOf(key)] ?? null
      );
    case 'width':
    case 'height':
      return node.frame[key];
    case 'fontSize': {
      if (node.type !== 'text') return null;
      const { size } = node.runs[0]!;
      return node.runs.every((run) => run.size === size) ? size : null;
    }
    case 'characters':
      return node.type === 'text' ? textOf(node.runs) : null;
    case 'visible':
      return node.visible;
  }
}

/** Whether two values of a bound property are equal (V39-S5). */
export function sameBindingValue(a: BindingValue, b: BindingValue): boolean {
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (isGrids(a) || isGrids(b)) return isGrids(a) && isGrids(b) && sameLayoutGrids(a, b);
  if (isEffects(a) || isEffects(b)) return isEffects(a) && isEffects(b) && sameEffects(a, b);
  if (isTypography(a) || isTypography(b)) {
    return isTypography(a) && isTypography(b) && sameTypography(a, b);
  }
  return samePaint(a, b);
}

/** The node types that may hold a `variableMode` (V-138 contract, V138-B-S1). */
export function isModeHolder(node: NodeV8): node is ModeHolderNode {
  return node.type === 'frame' || node.type === 'symbol' || node.type === 'instance';
}

/**
 * V138-B-S2: a reader of the effective mode of nodes: a node's own `variableMode`, else that of
 * its nearest ancestor with one, else `mode`, the document's. `nodeAt` answers undefined for a
 * page. The reader keeps what it found, so no parent or `variableMode` may change while it is used.
 */
export function variableModes(
  nodeAt: (id: string) => NodeV8 | undefined,
  mode: string | undefined,
): (id: string) => string | undefined {
  const known = new Map<string, string | undefined>();
  return (id) => {
    const walked: string[] = [];
    let found = mode;
    for (let at = id; ;) {
      if (known.has(at)) {
        found = known.get(at);
        break;
      }
      const node = nodeAt(at);
      if (node === undefined) break;
      walked.push(at);
      if (isModeHolder(node) && node.variableMode !== undefined) {
        found = node.variableMode;
        break;
      }
      at = node.parent;
    }
    for (const at of walked) known.set(at, found);
    return found;
  };
}

/**
 * Whether a node's binding of `key` to `ref` holds against `tables` (V39-S5, E4), where `mode` is
 * the node's effective mode (V138-B-S3). A layout key also needs a state of the node (V147-S3, S5).
 */
export function bindingHolds(
  node: NodeV8,
  key: BindingKey,
  ref: BindingRef,
  tables: BindingTables,
  mode: string | undefined,
): boolean {
  if (!bindingKeyAllowed(node.type, key) || !bindingStateFits(node, key)) return false;
  const target = bindingTarget(tables, ref);
  if (target === null || !bindingTypeFits(target, key)) return false;
  if (!bindingRangeFits(target, key, tables, node)) return false;
  const expected = resolvedValue(target, tables, mode);
  const actual = boundValue(node, key);
  return expected !== undefined && actual !== null && sameBindingValue(expected, actual);
}

/** Runs with `color`, a paint, everywhere; adjacent runs of one style merged (M6a-S1). */
export function recolourRuns(runs: readonly TextRun[], color: Paint): TextRun[] {
  return mapRuns(runs, (run) => ({ ...run, color }));
}

/**
 * The node with its `key` property set to `value` (E1, E2), or null when the node cannot take it
 * (no such field, a null field other than `fill` and `stroke`). A null
 * `stroke` is created from `defaultStroke`. A layout key's value is set on the node alone: laying
 * out what depends on it is the caller's work (V147-E1).
 */
export function withBoundValue(
  node: NodeV8,
  key: BindingKey,
  value: BindingValue,
  defaultStroke: (node: NodeV8) => Readonly<Record<string, unknown>>,
): NodeV8 | null {
  if (!bindingKeyAllowed(node.type, key)) return null;
  if (key === 'textStyle') {
    if (node.type !== 'text' || !isTypography(value)) return null;
    const { letterSpacing, lineHeight, lineHeightPx } = value;
    // V161-H2: the style's `lineHeightPx`, or none.
    const { lineHeightPx: _own, ...rest } = node;
    void _own;
    return {
      ...rest,
      runs: withRunTypography(node.runs, value),
      letterSpacing,
      lineHeight,
      ...(lineHeightPx === undefined ? {} : { lineHeightPx }),
    };
  }
  if (key === 'effectStyle') return isEffects(value) ? { ...node, effects: value } : null;
  if (key === 'gridStyle') {
    return isGrids(value) ? ({ ...node, layoutGrids: value } as NodeV8) : null;
  }
  if (isTypography(value) || isEffects(value) || isGrids(value)) return null;
  const record = node as unknown as Record<string, unknown>;
  const stroke = record.stroke as Record<string, unknown> | null | undefined;
  switch (key) {
    case 'fill': {
      // V-35: the top fill's paint, or one fill of the paint when the node has none.
      if (typeof value !== 'object') return null;
      const fills = (record.fills as readonly Record<string, unknown>[] | undefined) ?? [];
      const top = fills.at(-1);
      const next =
        top === undefined
          ? [{ paint: value, visible: true, opacity: 1, blendMode: 'normal' }]
          : [...fills.slice(0, -1), { ...top, paint: value }];
      return { ...node, fills: next } as unknown as NodeV8;
    }
    case 'stroke':
      if (typeof value !== 'object') return null;
      return { ...node, stroke: { ...(stroke ?? defaultStroke(node)), color: value } } as NodeV8;
    case 'strokeWidth':
      if (typeof value !== 'number' || stroke == null) return null;
      return { ...node, stroke: { ...stroke, width: value } } as NodeV8;
    case 'opacity':
      return typeof value === 'number' ? { ...node, opacity: value } : null;
    case 'cornerRadius':
      return typeof value === 'number' && takesCorners(node)
        ? withCornerRadii(node, [value, value, value, value])
        : null;
    case 'text':
      if (node.type !== 'text' || typeof value !== 'object') return null;
      return { ...node, runs: recolourRuns(node.runs, value) };
    case 'gap':
    case 'paddingTop':
    case 'paddingRight':
    case 'paddingBottom':
    case 'paddingLeft': {
      const layout = record.autoLayout as AutoLayout | undefined;
      if (typeof value !== 'number' || layout === undefined) return null;
      if (key === 'gap') return { ...node, autoLayout: { ...layout, gap: value } } as NodeV8;
      const side = PADDING_KEYS.indexOf(key);
      const padding = layout.padding.map((own, index) => (index === side ? value : own));
      return { ...node, autoLayout: { ...layout, padding } } as unknown as NodeV8;
    }
    case 'width':
    case 'height':
      if (typeof value !== 'number') return null;
      return { ...node, frame: { ...node.frame, [key]: value } };
    case 'fontSize':
      if (node.type !== 'text' || typeof value !== 'number') return null;
      return { ...node, runs: mapRuns(node.runs, (run) => ({ ...run, size: value })) };
    case 'characters':
      // V147-E1: in the style of the first run, its link included (V161-K5).
      if (node.type !== 'text' || typeof value !== 'string') return null;
      return withRuns(node, [withRunText(node.runs[0]!, value)]);
    case 'visible':
      return typeof value === 'boolean' ? { ...node, visible: value } : null;
  }
}

/** The table IDs of a document: styles, variables and modes (V39-S3, V81-S1, V88-S1, V138-C-S1). */
export function tableIds(document: BindingTables): string[] {
  return [
    ...(document.colorStyles ?? []).map((style) => style.id),
    ...(document.textStyles ?? []).map((style) => style.id),
    ...(document.effectStyles ?? []).map((style) => style.id),
    ...(document.gridStyles ?? []).map((style) => style.id),
    ...(document.variables?.items ?? []).map((variable) => variable.id),
    ...(document.variables?.modes ?? []).map((mode) => mode.id),
  ];
}

/** The tables of a document, as a draft carries them over (V39-E4). */
export function tablesOf(document: DocumentV8): BindingTables {
  return {
    ...(document.colorStyles === undefined ? {} : { colorStyles: document.colorStyles }),
    ...(document.textStyles === undefined ? {} : { textStyles: document.textStyles }),
    ...(document.effectStyles === undefined ? {} : { effectStyles: document.effectStyles }),
    ...(document.gridStyles === undefined ? {} : { gridStyles: document.gridStyles }),
    ...(document.variables === undefined ? {} : { variables: document.variables }),
  };
}
