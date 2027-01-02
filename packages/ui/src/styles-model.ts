import {
  resolvedVariableValue,
  type BindingKey,
  type BindingRef,
  type Color,
  type ColorStyle,
  type Command,
  type DocumentV8,
  type Effect,
  type EffectStyle,
  type GridStyle,
  type LayoutGrid,
  type NamedTextStyle,
  type NodeV8,
  type Paint,
  type TextNodeV8,
  type TextStyle,
  type Typography,
  type TypographyInput,
  type Variable,
  type VariableSet,
} from '@vector-studio/react';
import { colorHex, isGradient, numberText } from './appearance-model.js';
import { DEFAULT_EFFECTS, effectLabel } from './effects-model.js';
import { EN_MESSAGES, formatMessage, type Messages } from './messages.js';
import { newLayoutGrid, type GridList } from './layout-grid-model.js';
import { modeOf } from './mode-model.js';
import { shownEntries } from './name-folders.js';
import { TEXT_WEIGHT_NAMES } from './property-model.js';

// V-39 contract (docs/plans/viz-v39-styles-variables-contract.md), section 5, U2 to U4: the pure
// side of the style menus, the number bind buttons and the Local styles panel. The panels read
// the document's tables and the selected nodes' bindings, and turn one action into one command
// (`bindProperty` and the table commands); the editor checks every value (E3).

/** The tables a panel reads: a document's colour, text, effect and grid styles and variables. */
export type StyleTables = Readonly<{
  colorStyles?: readonly ColorStyle[];
  textStyles?: readonly NamedTextStyle[];
  effectStyles?: readonly EffectStyle[];
  gridStyles?: readonly GridStyle[];
  variables?: VariableSet;
  /** The mode whose values the labels show (V138-B-U1); the document's active one unless given. */
  mode?: string;
}>;

/** What a binding names, for display: its name, and a swatch or a number value. */
export type BindingLabel = Readonly<{
  name: string;
  /** A CSS background for a paint target, or null for a number. */
  swatch: string | null;
  /**
   * The resolved value as text: a number, `"words"`, `True`, or '' for a text, effect or grid style.
   * With a swatch it is not shown: `#rrggbb`, or `Gradient` in every language.
   */
  value: string;
  /** What such a style sets, after its name in the menu (V81-U1, V88-U1): `Inter 16`. */
  detail?: string;
}>;

/** A row's binding across the nodes it writes: none, one shared reference, or mixed. */
export type BindingState =
  | Readonly<{ state: 'none' }>
  | Readonly<{ state: 'one'; ref: BindingRef; label: BindingLabel }>
  | Readonly<{ state: 'mixed' }>;

/** A choice in a style menu or a bind menu. */
export type BindOption = Readonly<{
  ref: BindingRef;
  /** `style` or `variable`, for the menu's groups. */
  kind: 'style' | 'variable';
  label: BindingLabel;
}>;

/** The paint of a new style from the Local styles panel's `+` (U4): `#D9D9D9`. */
export const NEW_STYLE_PAINT: Color = Object.freeze({
  r: 217 / 255,
  g: 217 / 255,
  b: 217 / 255,
  a: 1,
});

/** Whether the binding key binds a paint (a style or a colour variable). */
export const isPaintBinding = (key: BindingKey): boolean =>
  key === 'fill' || key === 'stroke' || key === 'text';

/** The inclusive range of a number key (V39-S5, V147-S2), as `bindingRange` of the model has it. */
export function bindingRangeOf(key: BindingKey): readonly [number, number] {
  switch (key) {
    case 'opacity':
      return [0, 1];
    case 'gap':
      return [-10000, 10000];
    case 'paddingTop':
    case 'paddingRight':
    case 'paddingBottom':
    case 'paddingLeft':
      return [0, 10000];
    case 'width':
    case 'height':
      return [Number.MIN_VALUE, Number.MAX_VALUE];
    case 'fontSize':
      return [0.5, 4096];
    default:
      return [0, Infinity];
  }
}

/** Whether the size limits of `node` leave a bound width or height as it is (V147-S4). */
function withinLimits(node: NodeV8, key: BindingKey, value: number): boolean {
  if ((key !== 'width' && key !== 'height') || !('layoutLimits' in node)) return true;
  const { minWidth, maxWidth, minHeight, maxHeight } = node.layoutLimits ?? {};
  const [min = 0, max = Infinity] = key === 'width' ? [minWidth, maxWidth] : [minHeight, maxHeight];
  return Math.max(min, Math.min(max, value)) === value;
}

/** Whether a variable can give `node` its width and height (V147-S2). */
export const takesSizeVariable = (node: NodeV8): boolean =>
  node.type === 'rectangle' || node.type === 'ellipse' || node.type === 'frame';

const channel = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);

/**
 * A paint as a CSS background: a colour with its alpha; a linear gradient as a left-to-right ramp,
 * the others about the middle (V133-R2), without the paint's `transform` and `spread`.
 */
export function paintCss(paint: Paint): string {
  if (!isGradient(paint)) {
    return `rgba(${channel(paint.r)}, ${channel(paint.g)}, ${channel(paint.b)}, ${paint.a})`;
  }
  const stops = (length: number) =>
    paint.stops
      .map((stop) => `${paintCss(stop.color)} ${Math.round(stop.offset * length * 10) / 10}%`)
      .join(', ');
  if (paint.kind === 'diamond') {
    // A quarter each, from the middle to its corner: half that way is the line between the middles
    // of the two sides, where the diamond's edge lies. Where the middle falls inside a device pixel
    // the quarters cover it in part: below opaque ones lies their colour on the axes.
    const below = paint.stops.every((stop) => stop.color.a === 1)
      ? [`radial-gradient(closest-side, ${stops(100)}) no-repeat`]
      : [];
    const quarters = ['left top', 'right top', 'left bottom', 'right bottom'].map(
      (corner) => `linear-gradient(to ${corner}, ${stops(50)}) ${corner} / 50% 50% no-repeat`,
    );
    return [...quarters, ...below].join(', ');
  }
  const form = {
    linear: 'linear-gradient(90deg',
    radial: 'radial-gradient(circle',
    angular: 'conic-gradient(from 90deg',
  }[paint.kind];
  return `${form}, ${stops(100)})`;
}

const paintText = (paint: Paint) => (isGradient(paint) ? 'Gradient' : colorHex(paint));

function styleLabel(style: ColorStyle): BindingLabel {
  return { name: style.name, swatch: paintCss(style.paint), value: paintText(style.paint) };
}

/** The most characters of a string value that a label shows (V147-U2). */
const MAX_SHOWN_WORDS = 24;

/** A variable's value that is no colour, as text: a string in quotes, cut when it is long. */
export function plainText(
  value: number | string | boolean,
  messages: Messages = EN_MESSAGES,
): string {
  if (typeof value === 'number') return numberText(value);
  if (typeof value === 'boolean') return messages[value ? 'variables.true' : 'variables.false'];
  const letters = Array.from(value);
  const cut = letters.length > MAX_SHOWN_WORDS;
  return `"${cut ? `${letters.slice(0, MAX_SHOWN_WORDS).join('')}…` : value}"`;
}

/** A variable with its resolved value in `mode`, that of the tables unless given (V138-A-U1). */
function variableLabel(
  tables: StyleTables,
  variable: Variable,
  messages: Messages,
  mode = tables.mode ?? tables.variables?.mode,
): BindingLabel {
  const value = mode === undefined ? undefined : resolvedVariableValue(tables, variable.id, mode);
  if (value === undefined) return { name: variable.name, swatch: null, value: '' };
  if (typeof value !== 'object') {
    return { name: variable.name, swatch: null, value: plainText(value, messages) };
  }
  return { name: variable.name, swatch: paintCss(value), value: colorHex(value) };
}

/**
 * A typography in a few words (V81-U2): the family and size, then the weight unless it is
 * regular, and `Italic`: `Inter 16 Bold Italic`.
 */
export function typographyText(style: Typography, messages: Messages = EN_MESSAGES): string {
  const weight = style.weight ?? 400;
  return [
    style.family,
    numberText(style.size),
    ...(weight === 400 ? [] : [TEXT_WEIGHT_NAMES[weight].replace(/ \d+$/u, '')]),
    ...(style.italic === true ? [messages['text.italic']] : []),
  ].join(' ');
}

function textStyleLabel(style: NamedTextStyle, messages: Messages): BindingLabel {
  return { name: style.name, swatch: null, value: '', detail: typographyText(style, messages) };
}

/** An effect list in a few words (V88-U1): `Drop shadow, Layer blur`. */
export const effectsText = (effects: readonly Effect[], messages: Messages = EN_MESSAGES): string =>
  effects.map((effect) => effectLabel(effect.kind, messages)).join(', ');

function effectStyleLabel(style: EffectStyle, messages: Messages): BindingLabel {
  return {
    name: style.name,
    swatch: null,
    value: '',
    detail: effectsText(style.effects, messages),
  };
}

/** A list of layout grids in a few words (V138-C-U1): `Grid 10, 5 columns`. */
export const gridsText = (grids: readonly LayoutGrid[], messages: Messages = EN_MESSAGES): string =>
  grids
    .map((grid) => {
      if (grid.type === 'grid') {
        return formatMessage(messages['grids.grid'], { size: numberText(grid.size) });
      }
      const key = `grids.${grid.type}.${grid.count === 1 ? 'one' : 'other'}` as const;
      return formatMessage(messages[key], { count: numberText(grid.count) });
    })
    .join(', ');

function gridStyleLabel(style: GridStyle, messages: Messages): BindingLabel {
  return { name: style.name, swatch: null, value: '', detail: gridsText(style.grids, messages) };
}

/** The label of what `ref` names, or null when it names nothing. */
export function bindingLabel(
  tables: StyleTables,
  ref: BindingRef,
  messages: Messages = EN_MESSAGES,
): BindingLabel | null {
  if ('style' in ref) {
    const style = tables.colorStyles?.find((entry) => entry.id === ref.style);
    if (style !== undefined) return styleLabel(style);
    // IDs are unique across the tables (V81-S1).
    const text = tables.textStyles?.find((entry) => entry.id === ref.style);
    if (text !== undefined) return textStyleLabel(text, messages);
    const effect = tables.effectStyles?.find((entry) => entry.id === ref.style);
    if (effect !== undefined) return effectStyleLabel(effect, messages);
    const grid = tables.gridStyles?.find((entry) => entry.id === ref.style);
    return grid === undefined ? null : gridStyleLabel(grid, messages);
  }
  const variable = tables.variables?.items.find((entry) => entry.id === ref.variable);
  return variable === undefined ? null : variableLabel(tables, variable, messages);
}

const sameRef = (a: BindingRef, b: BindingRef) =>
  'style' in a ? 'style' in b && a.style === b.style : 'variable' in b && a.variable === b.variable;

/**
 * The binding of `key` across `nodes` (the nodes the row writes): none when no node is bound,
 * one when every node is bound to the same reference, else mixed (U2: `Mixed`).
 */
export function bindingState(
  tables: StyleTables,
  nodes: readonly NodeV8[],
  key: BindingKey,
  messages: Messages = EN_MESSAGES,
): BindingState {
  const refs = nodes.map((node) => node.bindings?.[key] ?? null);
  if (refs.every((ref) => ref === null)) return { state: 'none' };
  const first = refs[0] ?? null;
  if (first === null || refs.some((ref) => ref === null || !sameRef(ref, first))) {
    return { state: 'mixed' };
  }
  return refState(tables, first, messages);
}

/** The state of a row whose every place is bound to `ref`. */
export function refState(
  tables: StyleTables,
  ref: BindingRef,
  messages: Messages = EN_MESSAGES,
): BindingState {
  const label = bindingLabel(tables, ref, messages);
  return label === null ? { state: 'mixed' } : { state: 'one', ref, label };
}

/**
 * The style menu's choices for a paint key (U2, V85-U3): the colour styles, then the colour
 * variables, each in shown order (V178-P5).
 */
export function paintOptions(tables: StyleTables): BindOption[] {
  const styles = shownEntries(tables.colorStyles ?? []).map((style) => ({
    ref: { style: style.id },
    kind: 'style' as const,
    label: styleLabel(style),
  }));
  const variables = shownEntries(tables.variables?.items ?? [])
    .filter((variable) => variable.type === 'color')
    // A colour's label has no word.
    .map((variable) => ({
      ref: { variable: variable.id },
      kind: 'variable' as const,
      label: variableLabel(tables, variable, EN_MESSAGES),
    }));
  return [...styles, ...variables];
}

/** The text style menu's choices (V81-U1), in shown order (V178-P5). */
export function textStyleOptions(
  tables: StyleTables,
  messages: Messages = EN_MESSAGES,
): BindOption[] {
  return shownEntries(tables.textStyles ?? []).map((style) => ({
    ref: { style: style.id },
    kind: 'style' as const,
    label: textStyleLabel(style, messages),
  }));
}

/** The effect style menu's choices (V88-U1), in shown order. */
export function effectStyleOptions(
  tables: StyleTables,
  messages: Messages = EN_MESSAGES,
): BindOption[] {
  return shownEntries(tables.effectStyles ?? []).map((style) => ({
    ref: { style: style.id },
    kind: 'style' as const,
    label: effectStyleLabel(style, messages),
  }));
}

/** The grid style menu's choices (V138-C-U1), in shown order. */
export function gridStyleOptions(
  tables: StyleTables,
  messages: Messages = EN_MESSAGES,
): BindOption[] {
  return shownEntries(tables.gridStyles ?? []).map((style) => ({
    ref: { style: style.id },
    kind: 'style' as const,
    label: gridStyleLabel(style, messages),
  }));
}

/**
 * The bind menu's choices for a key that takes no colour (U3, V147-U1): the variables of its type
 * whose value in every mode resolves into the key's range (V39-S5) and, for a size, into the limits
 * of every node of `nodes` (V147-S4), so a choice never fails on `binding-range`.
 */
export function variableOptions(
  tables: StyleTables,
  key: BindingKey,
  nodes: readonly NodeV8[] = [],
  messages: Messages = EN_MESSAGES,
): BindOption[] {
  const [min, max] = bindingRangeOf(key);
  const type = key === 'characters' ? 'string' : key === 'visible' ? 'boolean' : 'number';
  return shownEntries(tables.variables?.items ?? [])
    .filter(
      (variable) =>
        variable.type === type &&
        Object.keys(variable.values).every((mode) => {
          const value = resolvedVariableValue(tables, variable.id, mode);
          if (typeof value !== 'number') return typeof value === type;
          return (
            value >= min && value <= max && nodes.every((node) => withinLimits(node, key, value))
          );
        }),
    )
    .map((variable) => ({
      ref: { variable: variable.id },
      kind: 'variable' as const,
      label: variableLabel(tables, variable, messages),
    }));
}

/** The ID of the variable that `variable` uses in `mode`, or null for a value of its own. */
function linkedId(variable: Variable, mode: string): string | null {
  const value = variable.values[mode];
  return typeof value === 'object' && 'alias' in value ? value.alias : null;
}

/**
 * The variable that `variable` uses in `mode`, for the chip in place of the value's control
 * (V138-A-U1), or none for a value of its own.
 */
export function linkState(
  tables: StyleTables,
  variable: Variable,
  mode: string,
  messages: Messages = EN_MESSAGES,
): BindingState {
  const id = linkedId(variable, mode);
  if (id === null) return { state: 'none' };
  const target = tables.variables?.items.find((entry) => entry.id === id);
  return target === undefined
    ? { state: 'none' }
    : {
        state: 'one',
        ref: { variable: target.id },
        label: variableLabel(tables, target, messages, mode),
      };
}

/**
 * The link menu's choices for the value of `variable` in `mode` (V138-A-U1): the other variables
 * of its type, without those that lead to it in that mode, which would close a loop.
 */
export function linkOptions(
  tables: StyleTables,
  variable: Variable,
  mode: string,
  messages: Messages = EN_MESSAGES,
): BindOption[] {
  const items = tables.variables?.items ?? [];
  const followers = new Map<string, string[]>();
  for (const entry of items) {
    const id = linkedId(entry, mode);
    if (id !== null) followers.set(id, [...(followers.get(id) ?? []), entry.id]);
  }
  // A set visits what is added while it is read: `variable`, then all that leads to it.
  const leading = new Set([variable.id]);
  for (const id of leading) for (const follower of followers.get(id) ?? []) leading.add(follower);
  return shownEntries(items)
    .filter((entry) => entry.type === variable.type && !leading.has(entry.id))
    .map((entry) => ({
      ref: { variable: entry.id },
      kind: 'variable' as const,
      label: variableLabel(tables, entry, messages, mode),
    }));
}

/**
 * Makes the value of `variable` in `mode` the variable `ref` names, or with null its present
 * resolved value (V138-A-U1, `Detach`). Null when there is no such value.
 */
export function linkCommand(
  tables: StyleTables,
  variable: Variable,
  mode: string,
  ref: BindingRef | null,
): Command | null {
  const value =
    ref === null
      ? resolvedVariableValue(tables, variable.id, mode)
      : 'variable' in ref
        ? { alias: ref.variable }
        : undefined;
  return value === undefined
    ? null
    : { type: 'updateVariable', id: variable.id, values: { [mode]: value } };
}

/** `bindProperty` of `key` on `ids` to `ref`, or detaching it with null (V39-E2). */
export function bindCommand(
  ids: readonly string[],
  key: BindingKey,
  ref: BindingRef | null,
): Command {
  return { type: 'bindProperty', ids: [...ids], key, ref };
}

/** `Color <n>`: the first n from the table's size up that no style has as its name (U2, U4). */
export function nextStyleName(tables: StyleTables): string {
  const names = new Set((tables.colorStyles ?? []).map((style) => style.name));
  let n = names.size + 1;
  while (names.has(`Color ${n}`)) n += 1;
  return `Color ${n}`;
}

/** `Text <n>`, as `nextStyleName`, for a new text style (V81-U1, U2). */
export function nextTextStyleName(tables: StyleTables): string {
  const names = new Set((tables.textStyles ?? []).map((style) => style.name));
  let n = names.size + 1;
  while (names.has(`Text ${n}`)) n += 1;
  return `Text ${n}`;
}

/** `Effect style <n>`, as `nextStyleName`, for a new effect style (V88-U1, U2). */
export function nextEffectStyleName(tables: StyleTables): string {
  const names = new Set((tables.effectStyles ?? []).map((style) => style.name));
  let n = names.size + 1;
  while (names.has(`Effect style ${n}`)) n += 1;
  return `Effect style ${n}`;
}

/** `Grid style <n>`, as `nextStyleName`, for a new grid style (V138-C-U1, U2). */
export function nextGridStyleName(tables: StyleTables): string {
  const names = new Set((tables.gridStyles ?? []).map((style) => style.name));
  let n = names.size + 1;
  while (names.has(`Grid style ${n}`)) n += 1;
  return `Grid style ${n}`;
}

/** The smallest size a text style can be given (V81-E2). */
const MIN_STYLE_SIZE = 0.5;

/**
 * The style the Text section's Create style makes (V81-U1): the first run's typography of `node`
 * with its effective letter spacing (V161-R4) and the node's line heights (V161-H2), or null when that run is
 * too small for a style.
 */
export function createTextStyleCommand(tables: StyleTables, node: TextNodeV8): Command | null {
  const { family, size, weight, italic, letterSpacing = node.letterSpacing } = node.runs[0]!;
  if (size < MIN_STYLE_SIZE) return null;
  const { lineHeight, lineHeightPx = null } = node;
  return newTextStyle(tables, {
    family,
    size,
    ...(weight === undefined ? {} : { weight }),
    ...(italic === undefined ? {} : { italic }),
    letterSpacing,
    lineHeight,
    lineHeightPx,
  });
}

/**
 * What the `Text style` and `Effect style` menus do besides binding: `Create style`, and V88-U3's
 * `Update a style`. Both take the look of the first selected node, and are left out without one.
 */
export type StyleActions = Readonly<{
  create: Command | null;
  update: StyleUpdate | null;
}>;

/** V88-U3: `Update a style`, its list's heading and the one command for the picked style. */
export type StyleUpdate = Readonly<{ heading: string; command: (id: string) => Command }>;

/** The Text section's style actions for the selected texts, at least one. */
export function textStyleActions(
  tables: StyleTables,
  texts: readonly TextNodeV8[],
  messages: Messages = EN_MESSAGES,
): StyleActions {
  const node = texts[0]!;
  const create = createTextStyleCommand(tables, node);
  if (create === null) return { create, update: null };
  const { family, size, weight, italic, letterSpacing = node.letterSpacing } = node.runs[0]!;
  const { lineHeight, lineHeightPx = null } = node;
  // Every field: a regular text makes a bold italic style regular.
  const style = {
    family,
    size,
    weight: weight ?? 400,
    italic: italic === true,
    letterSpacing,
    lineHeight,
    lineHeightPx,
  };
  const ids = texts.map((text) => text.id);
  return {
    create,
    update: {
      heading: messages[texts.length > 1 ? 'bind.updateFrom.firstText' : 'bind.updateFrom.text'],
      command: (id) => ({ type: 'updateTextStyle', id, style, ids }),
    },
  };
}

/** The Effects section's style actions (V88-U1) for the selected nodes, at least one. */
export function effectStyleActions(
  tables: StyleTables,
  nodes: readonly NodeV8[],
  messages: Messages = EN_MESSAGES,
): StyleActions {
  const { effects } = nodes[0]!;
  if (effects.length === 0) return { create: null, update: null };
  const ids = nodes.map((node) => node.id);
  return {
    create: { type: 'createEffectStyle', name: nextEffectStyleName(tables), effects },
    update: {
      heading: messages[nodes.length > 1 ? 'bind.updateFrom.firstLayer' : 'bind.updateFrom.layer'],
      command: (id) => ({ type: 'updateEffectStyle', id, effects, ids }),
    },
  };
}

/** The effect style the Local styles panel's `+` makes (V88-U2): one default drop shadow. */
export const addEffectStyleCommand = (tables: StyleTables): Command => ({
  type: 'createEffectStyle',
  name: nextEffectStyleName(tables),
  effects: [DEFAULT_EFFECTS.dropShadow],
});

/**
 * The style the Layout grid section's Create style makes (V138-C-U1), from the frame's grids, or
 * null for a frame without any.
 */
export function createGridStyleCommand(
  tables: StyleTables,
  { layoutGrids: grids = [] }: GridList,
): Command | null {
  return grids.length === 0
    ? null
    : { type: 'createGridStyle', name: nextGridStyleName(tables), grids };
}

/** The grid style the Local styles panel's `+` makes (V138-C-U2): one default uniform grid. */
export const addGridStyleCommand = (tables: StyleTables): Command => ({
  type: 'createGridStyle',
  name: nextGridStyleName(tables),
  grids: [newLayoutGrid('grid')],
});

/** The style the Local styles panel's `+` makes (V81-U2), from the text tool's style. */
export function addTextStyleCommand(tables: StyleTables, tool: TextStyle): Command {
  const { family, size, weight, italic } = tool;
  return newTextStyle(tables, {
    family,
    size,
    ...(weight === undefined ? {} : { weight }),
    ...(italic === undefined ? {} : { italic }),
    letterSpacing: 0,
    lineHeight: 1.2,
  });
}

const newTextStyle = (tables: StyleTables, style: TypographyInput): Command => ({
  type: 'createTextStyle',
  name: nextTextStyleName(tables),
  style,
});

/** `Mode <n>`, as `nextStyleName`, for a new mode (U4). */
export function nextModeName(tables: StyleTables): string {
  const names = new Set((tables.variables?.modes ?? []).map((mode) => mode.name));
  let n = names.size + 1;
  while (names.has(`Mode ${n}`)) n += 1;
  return `Mode ${n}`;
}

/** They become names in the document, so they are the same in every language. */
const VARIABLE_NAMES = { color: 'Color', number: 'Number', string: 'Text', boolean: 'Boolean' };

/** A new variable's name (U4, V147-U2), such as `Color <n>` or `Text <n>`, as `nextStyleName`. */
export function nextVariableName(tables: StyleTables, kind: Variable['type']): string {
  const prefix = VARIABLE_NAMES[kind];
  const names = new Set((tables.variables?.items ?? []).map((variable) => variable.name));
  let n = (tables.variables?.items ?? []).filter((variable) => variable.type === kind).length + 1;
  while (names.has(`${prefix} ${n}`)) n += 1;
  return `${prefix} ${n}`;
}

/** The style a row's Create style makes: the first paint of the row (U2). */
export function createStyleCommand(tables: StyleTables, paint: Paint): Command {
  return { type: 'createColorStyle', name: nextStyleName(tables), paint };
}

/**
 * The tables of a document, for the panels. With `first`, the first selected node, the labels show
 * a variable's value in that node's effective mode (V138-B-U1).
 */
export function tablesOfDocument(document: DocumentV8, first?: NodeV8): StyleTables {
  const mode = first === undefined ? undefined : modeOf(document, first.id);
  return {
    ...(mode === undefined ? {} : { mode }),
    ...(document.colorStyles === undefined ? {} : { colorStyles: document.colorStyles }),
    ...(document.textStyles === undefined ? {} : { textStyles: document.textStyles }),
    ...(document.effectStyles === undefined ? {} : { effectStyles: document.effectStyles }),
    ...(document.gridStyles === undefined ? {} : { gridStyles: document.gridStyles }),
    ...(document.variables === undefined ? {} : { variables: document.variables }),
  };
}
