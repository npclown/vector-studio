import {
  overridePath,
  splitOverridePath,
  type Command,
  type DocumentV8,
  type Editor,
  type Effect,
  type Fill,
  type FillPaint,
  type ImageAssetInput,
  type InstanceNodeV8,
  type NodeOverride,
  type NodeV8,
  type Stroke,
  type SymbolNodeV8,
  type SymbolSetNode,
} from '@vector-studio/react';
import {
  colorHex,
  isImagePaint,
  isSolid,
  numberText,
  parseHex,
  parseNumber,
  styleKeys,
} from './appearance-model.js';
import { editedEffects } from './effects-model.js';
import { chooseImageAsset } from './image-choice.js';
import { sourceOf } from './instance-focus.js';
import { EN_MESSAGES, type Messages } from './messages.js';
import { MAX_KEY_IDS, nestedLayer, nestedRuns, withWords } from './nested-layers.js';
import type { PropertyAction } from './property-model.js';

// V-37 contract, sections 6.1 and 6.2 (U4): the pure side of the variant and instance panels.
// Every control turns one committed value into one public command (section 4); the editor
// validates every value, and a refusal shows its code as the other property sections do.

const nodeAt = (document: DocumentV8, id: string): NodeV8 | undefined =>
  Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;

const symbolsOf = (document: DocumentV8, set: SymbolSetNode): readonly SymbolNodeV8[] =>
  set.children.flatMap((id) => {
    const node = nodeAt(document, id);
    return node?.type === 'symbol' ? [node] : [];
  });

// ---------------------------------------------------------------------------------------------
// 6.1 Selection of symbols and sets

/** "Combine as variants" for two or more selected symbols, none of them in a set. */
export function combineAction(
  document: DocumentV8,
  selection: readonly string[],
  messages: Messages = EN_MESSAGES,
): PropertyAction | null {
  if (selection.length < 2) return null;
  const free = selection.every((id) => {
    const node = nodeAt(document, id);
    return node?.type === 'symbol' && nodeAt(document, node.parent)?.type !== 'symbolSet';
  });
  if (!free) return null;
  return {
    label: messages['menu.combineVariants'],
    command: { type: 'combineAsVariants', ids: [...selection] },
    selectResult: true,
  };
}

/** One property of a set: its name and its values in first-appearance order. */
export type SetProperty = Readonly<{ name: string; values: readonly string[] }>;

/** A set's properties (V37-S2): each name of its variants, with its values in order. */
export function setProperties(document: DocumentV8, set: SymbolSetNode): readonly SetProperty[] {
  const variants = symbolsOf(document, set);
  const names = Object.keys(variants[0]?.variant ?? {});
  return names.map((name) => ({
    name,
    values: [
      ...new Set(
        variants.flatMap((variant) => {
          const value = variant.variant?.[name];
          return value === undefined ? [] : [value];
        }),
      ),
    ],
  }));
}

/** The one selected set, or null. */
export function selectedSet(
  document: DocumentV8,
  selection: readonly string[],
): SymbolSetNode | null {
  if (selection.length !== 1) return null;
  const node = nodeAt(document, selection[0]!);
  return node?.type === 'symbolSet' ? node : null;
}

/** The rename of property `from` to `to` across the set; null for blank, same or taken names. */
export function renamePropertyCommand(
  document: DocumentV8,
  set: SymbolSetNode,
  from: string,
  to: string,
): Command | null {
  const names = setProperties(document, set).map((property) => property.name);
  const taken = [...names, ...(set.properties ?? []).map((property) => property.name)];
  if (to === '' || to === from || !names.includes(from) || taken.includes(to)) return null;
  return {
    type: 'setVariantProperties',
    updates: symbolsOf(document, set).map((variant) => ({
      id: variant.id,
      variant: Object.fromEntries(
        Object.entries(variant.variant ?? {}).map(([name, value]) => [
          name === from ? to : name,
          value,
        ]),
      ),
    })),
  };
}

/** The removal of property `name` from every variant; null with one property left. */
export function removePropertyCommand(
  document: DocumentV8,
  set: SymbolSetNode,
  name: string,
): Command | null {
  const names = setProperties(document, set).map((property) => property.name);
  if (names.length < 2 || !names.includes(name)) return null;
  return {
    type: 'setVariantProperties',
    updates: symbolsOf(document, set).map((variant) => ({
      id: variant.id,
      variant: Object.fromEntries(
        Object.entries(variant.variant ?? {}).filter(([entry]) => entry !== name),
      ),
    })),
  };
}

/**
 * "Add property": a new property `Property N` (the smallest N above the property count that is
 * free) with the value `Default` on every variant. Equal values on every variant keep the
 * variants distinct, so V37-N2's suffixes never apply here.
 */
export function addPropertyCommand(document: DocumentV8, set: SymbolSetNode): Command {
  const names = new Set(setProperties(document, set).map((property) => property.name));
  let n = names.size + 1;
  // V122-P1: nor may it be the name of a component property.
  for (const property of set.properties ?? []) names.add(property.name);
  while (names.has(`Property ${n}`)) n += 1;
  return {
    type: 'setVariantProperties',
    updates: symbolsOf(document, set).map((variant) => ({
      id: variant.id,
      variant: { ...variant.variant, [`Property ${n}`]: 'Default' },
    })),
  };
}

/**
 * "Add variant": `duplicateNodes` of the selected variant (a symbol of the set) or, when none
 * is selected, the set's first variant; the copy is then selected.
 */
export function addVariantAction(
  document: DocumentV8,
  set: SymbolSetNode,
  selected: string | null = null,
  messages: Messages = EN_MESSAGES,
): PropertyAction | null {
  const target = selected !== null && set.children.includes(selected) ? selected : set.children[0];
  if (target === undefined || symbolsOf(document, set).length === 0) return null;
  return {
    label: messages['variant.add'],
    command: { type: 'duplicateNodes', ids: [target] },
    selectResult: true,
  };
}

/** One value field of a selected variant. */
export type VariantField = Readonly<{ name: string; value: string }>;

/** The variant fields of a selected symbol in a set, one per property, else null. */
export function variantFields(
  document: DocumentV8,
  selection: readonly string[],
): Readonly<{ id: string; fields: readonly VariantField[] }> | null {
  if (selection.length !== 1) return null;
  const node = nodeAt(document, selection[0]!);
  if (node?.type !== 'symbol' || node.variant === undefined) return null;
  if (nodeAt(document, node.parent)?.type !== 'symbolSet') return null;
  return {
    id: node.id,
    fields: Object.entries(node.variant).map(([name, value]) => ({ name, value })),
  };
}

/** A value field's commit: the symbol's whole `variant` with `name` set (one `setVariantProperties`). */
export function variantValueCommand(
  document: DocumentV8,
  id: string,
  name: string,
  value: string,
): Command | null {
  const node = nodeAt(document, id);
  if (node?.type !== 'symbol' || node.variant === undefined) return null;
  return {
    type: 'setVariantProperties',
    updates: [{ id, variant: { ...node.variant, [name]: value } }],
  };
}

// ---------------------------------------------------------------------------------------------
// 6.2 Instances: variant dropdowns

/** One value of a dropdown; `disabled` when no variant has it with the other current values. */
export type VariantOption = Readonly<{ value: string; disabled: boolean }>;

/** One property dropdown of an instance. */
export type VariantDropdown = Readonly<{
  name: string;
  /** The current variant's value. */
  value: string;
  options: readonly VariantOption[];
}>;

/** The set that holds component `source`, or null when it is in none. */
function setOfSource(document: DocumentV8, source: string | null): SymbolSetNode | null {
  const symbol = source === null ? undefined : nodeAt(document, source);
  const set = symbol === undefined ? undefined : nodeAt(document, symbol.parent);
  return set?.type === 'symbolSet' ? set : null;
}

/**
 * The Variant section of an instance whose source is in a set: one dropdown per property listing
 * the set's values; a value no variant has together with the other current values is disabled.
 * Null for an instance of a source outside a set. With `layer`, those of that nested instance, for
 * the component it shows (V122-U2).
 */
export function variantDropdowns(
  document: DocumentV8,
  id: string,
  layer?: string,
): readonly VariantDropdown[] | null {
  const source = layer === undefined ? sourceOf(document, id) : shownComponent(document, id, layer);
  const set = setOfSource(document, source);
  if (set === null || source === null) return null;
  const current = (nodeAt(document, source) as SymbolNodeV8).variant ?? {};
  const variants = symbolsOf(document, set);
  return setProperties(document, set).map((property) => ({
    name: property.name,
    value: current[property.name] ?? '',
    options: property.values.map((value) => ({
      value,
      disabled: !variants.some((variant) =>
        Object.entries({ ...current, [property.name]: value }).every(
          ([name, wanted]) => variant.variant?.[name] === wanted,
        ),
      ),
    })),
  }));
}

/** Picking `value` of property `name`: `setInstanceVariant`. */
export const instanceVariantCommand = (id: string, name: string, value: string): Command => ({
  type: 'setInstanceVariant',
  id,
  values: { [name]: value },
});

/** The source that the nested instance `layer` of instance `id` shows, or null for another layer. */
export const shownComponent = (document: DocumentV8, id: string, layer: string): string | null =>
  nestedLayer(document, id, layer)?.shows ?? null;

/**
 * V122-U2: picking `value` of property `name` for the nested instance `layer`: the override that
 * shows the variant with the other values as they are. Null when no variant has them.
 */
export function layerVariantCommand(
  document: DocumentV8,
  id: string,
  layer: string,
  name: string,
  value: string,
): Command | null {
  const source = shownComponent(document, id, layer);
  const set = setOfSource(document, source);
  if (set === null || source === null) return null;
  const wanted = { ...(nodeAt(document, source) as SymbolNodeV8).variant, [name]: value };
  const variant = symbolsOf(document, set).find((entry) =>
    Object.entries(wanted).every(([key, each]) => entry.variant?.[key] === each),
  );
  return variant === undefined ? null : overrideCommand(id, layer, { symbol: variant.id });
}

// ---------------------------------------------------------------------------------------------
// 6.2 Instances: layers and focused layer controls

/** One row of the Layers list: a node of the source subtree, or of an open nested instance's. */
export type InstanceLayerRow = Readonly<{
  /** The node's ID, or the path key of a layer inside nested instances (V122-K1). */
  id: string;
  name: string;
  type: NodeV8['type'];
  /** 0 for the source, one more per container above the row. */
  depth: number;
  /**
   * The instance holds a property or text override for this layer, or on a nested instance for one
   * below it, which its "Reset" clears too.
   */
  overridden: boolean;
  /** For a nested instance with layers to show: whether its row is open. */
  open?: boolean;
}>;

/**
 * The source subtree of instance `id` in pre-order, the source first; empty for no source. The
 * layers of a nested instance follow its row while `open` holds its key, to any level (V122-U2);
 * the row itself stands for its component's own background.
 */
export function instanceLayers(
  document: DocumentV8,
  id: string,
  open: ReadonlySet<string> = new Set(),
): readonly InstanceLayerRow[] {
  const source = sourceOf(document, id);
  const instance = nodeAt(document, id) as InstanceNodeV8 | undefined;
  if (source === null || instance === undefined) return [];
  const keys = [...Object.keys(instance.overrides ?? {}), ...Object.keys(instance.textOverrides)];
  const rows: InstanceLayerRow[] = [];
  const visit = (node: NodeV8 | undefined, above: readonly string[], depth: number) => {
    if (node === undefined) return;
    const ids = [...above, node.id];
    const key = overridePath(ids);
    const nested = node.type === 'instance';
    const shown = nested ? shownComponent(document, id, key) : null;
    const component = shown === null ? undefined : nodeAt(document, shown);
    const inside =
      component !== undefined && 'children' in component && ids.length < MAX_KEY_IDS
        ? component.children
        : [];
    const opened = open.has(key);
    const below = overridePath([key, '']);
    rows.push({
      id: key,
      name: node.name,
      type: node.type,
      depth,
      overridden: keys.some((each) => each === key || (nested && each.startsWith(below))),
      ...(inside.length === 0 ? {} : { open: opened }),
    });
    if ('children' in node) {
      for (const child of node.children) visit(nodeAt(document, child), above, depth + 1);
    } else if (opened) {
      for (const child of inside) visit(nodeAt(document, child), ids, depth + 1);
    }
  };
  visit(nodeAt(document, source), [], 0);
  return rows;
}

/** What the focused layer's controls show and which of them apply to it. */
export type LayerControls = Readonly<{
  /** The source node with the overrides that show on it (text runs stay the node's own). */
  node: NodeV8;
  isSource: boolean;
  fill: boolean;
  stroke: boolean;
  /** Opacity, the visibility toggle and the Effects list do not apply to the source itself. */
  inner: boolean;
  /** The layer whose fill and stroke show and take the edits: its own, or on a nested instance
   * the component it shows, with its key. */
  paint: Readonly<{ layer: string; node: NodeV8 }>;
}>;

/** The controls of `layer` of instance `id`, or null when the layer is not in its source. */
export function layerControls(
  document: DocumentV8,
  id: string,
  layer: string,
): LayerControls | null {
  const found = nestedLayer(document, id, layer);
  if (found === null) return null;
  const { node, root, shows } = found;
  // V122-U2: a nested instance's fill and stroke are those of the component it shows.
  const ids = splitOverridePath(layer);
  const background =
    shows === null || ids.length === MAX_KEY_IDS ? null : overridePath([...ids, shows]);
  const paint = background === null ? layer : background;
  const painted = background === null ? node : nestedLayer(document, id, background)?.node;
  const keys = styleKeys((painted ?? node).type);
  // As an instance on the page would hold what it shows, for models that read the node alone.
  const seen: NodeV8 =
    shows === null || node.type !== 'instance'
      ? node
      : {
          ...node,
          symbol: shows,
          overrides:
            painted !== undefined && 'fills' in painted
              ? { [shows]: { fills: painted.fills } }
              : {},
        };
  return {
    node: seen,
    isSource: root,
    fill: keys.includes('fill'),
    stroke: keys.includes('stroke'),
    inner: !root,
    paint: { layer: paint, node: painted ?? node },
  };
}

/**
 * V122-U2: the text of a focused text layer as its runs show it, or null for another layer.
 */
export function layerText(document: DocumentV8, id: string, layer: string): string | null {
  const runs = nestedRuns(document, id, layer);
  return runs === null ? null : runs.map((run) => run.text).join('');
}

/**
 * The text field's commit: `setInstanceText` with the text in the style of the shown first run.
 * Null when the text did not change or the layer is no text.
 */
export function layerTextCommand(
  document: DocumentV8,
  id: string,
  layer: string,
  text: string,
): Command | null {
  const runs = nestedRuns(document, id, layer);
  if (runs === null || runs.length === 0 || layerText(document, id, layer) === text) return null;
  return { type: 'setInstanceText', id, node: layer, runs: [withWords(runs[0]!, text)] };
}

/** `setInstanceOverride` of one or more fields of `layer`. */
export const overrideCommand = (id: string, layer: string, props: NodeOverride): Command => ({
  type: 'setInstanceOverride',
  id,
  node: layer,
  props,
});

/**
 * The fill field's text: `#rrggbb` for a solid fill, '' for none, null for a gradient or an
 * image (V-32).
 */
export function fillText(paint: FillPaint | null): string | null {
  if (paint === null) return '';
  return isSolid(paint) ? colorHex(paint) : null;
}

/** The alpha of a solid paint, 1 for none, a gradient or an image. */
const alphaOf = (paint: FillPaint | null): number => (isSolid(paint) ? paint.a : 1);

/**
 * A fill field's commit, as the property panel's `fill` writes (V-35): the text replaces the
 * layer's fills by one solid fill (a hex keeps the shown alpha), an empty text by none.
 */
export function fillOverrideCommand(
  id: string,
  layer: string,
  shown: FillPaint | null,
  text: string,
): Command | null {
  if (text.trim() === '') return overrideCommand(id, layer, { fills: [] });
  const color = parseHex(text, alphaOf(shown));
  return color === null
    ? null
    : overrideCommand(id, layer, {
        fills: [{ paint: color, visible: true, opacity: 1, blendMode: 'normal' }],
      });
}

/** The one fill layer `layer` of instance `id` shows (null: none), or undefined when it has none to
 * edit: the layer is gone, takes no fills or shows several (V35-S5). */
function shownFill(document: DocumentV8, id: string, layer: string): Fill | null | undefined {
  const controls = layerControls(document, id, layer);
  if (controls === null || !controls.fill || !('fills' in controls.paint.node)) return undefined;
  const { fills } = controls.paint.node;
  return fills.length > 1 ? undefined : (fills[0] ?? null);
}

/**
 * V68-C3: `asset` as the layer's fill, brought into the image table by the same command. As with
 * `setImageFill`, a shown fill keeps its visibility, opacity and blend mode, and a shown image its
 * scale mode, flips (V67-E2) and adjustments (V134-S2). Null when the layer has no single fill to replace.
 */
export function imageOverrideCommand(
  document: DocumentV8,
  id: string,
  layer: string,
  asset: ImageAssetInput,
): Command | null {
  const shown = shownFill(document, id, layer);
  if (shown === undefined) return null;
  const old = shown !== null && isImagePaint(shown.paint) ? shown.paint : null;
  const paint: FillPaint = {
    kind: 'image',
    image: asset.key,
    scaleMode: old?.scaleMode ?? 'fill',
    scale: 1,
    ...(old?.flipX === true ? { flipX: true } : {}),
    ...(old?.flipY === true ? { flipY: true } : {}),
    ...(old?.adjust === undefined ? {} : { adjust: old.adjust }),
  };
  const base = shown ?? { visible: true, opacity: 1, blendMode: 'normal' as const };
  return {
    type: 'setInstanceOverride',
    id,
    node: layer,
    props: { fills: [{ ...base, paint }] },
    assets: [asset],
  };
}

/**
 * V68-C3: the override that a `setImagePaint` (as the image controls build it) becomes for a
 * layer whose one fill is an image. Null for any other command or fill.
 */
export function imagePaintOverrideCommand(
  document: DocumentV8,
  id: string,
  layer: string,
  command: Command,
): Command | null {
  const shown = shownFill(document, id, layer);
  if (command.type !== 'setImagePaint' || !shown || !isImagePaint(shown.paint)) return null;
  const { crop: old, adjust: values, ...rest } = shown.paint;
  const { scaleMode = rest.scaleMode, scale = rest.scale, crop: patch } = command;
  // V83-E1: a crop patch is merged into the shown crop, null removes it.
  const crop =
    patch === undefined
      ? old
      : patch === null
        ? undefined
        : { x: 0.5, y: 0.5, zoom: 1, ...old, ...patch };
  // V134-C1: the same for the adjustments; the document drops a value of 0.
  const adjust =
    command.adjust === undefined
      ? values
      : command.adjust === null
        ? undefined
        : { ...values, ...command.adjust };
  const paint = {
    ...rest,
    scaleMode,
    scale,
    ...(crop === undefined ? {} : { crop }),
    ...(adjust === undefined ? {} : { adjust }),
  };
  return overrideCommand(id, layer, { fills: [{ ...shown, paint }] });
}

/**
 * V68-C3: "Choose image…" of a focused layer. The layer's fill is read after the file, so an edit
 * made meanwhile is not undone.
 */
export async function chooseLayerImage(
  editor: Editor,
  id: string,
  layer: string,
  run: (command: Command) => boolean,
  pick?: Parameters<typeof chooseImageAsset>[1],
): Promise<void> {
  const asset = await chooseImageAsset(editor, pick);
  if (asset === null) return;
  const command = imageOverrideCommand(editor.getSnapshot().document, id, layer, asset);
  if (command !== null) run(command);
}

/** The stroke a colour edit starts from when the layer has none. */
const DEFAULT_STROKE: Stroke = {
  color: { r: 0, g: 0, b: 0, a: 1 },
  width: 1,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
};

/** A stroke colour field's commit: the shown stroke with its colour changed; empty removes it. */
export function strokeOverrideCommand(
  id: string,
  layer: string,
  shown: Stroke | null,
  text: string,
): Command | null {
  if (text.trim() === '') return overrideCommand(id, layer, { stroke: null });
  const color = parseHex(text, alphaOf(shown?.color ?? null));
  return color === null
    ? null
    : overrideCommand(id, layer, { stroke: { ...(shown ?? DEFAULT_STROKE), color } });
}

/** The opacity in percent as the field shows it. */
export const opacityPercent = (opacity: number): string =>
  numberText(Math.round(opacity * 1000) / 10);

/** An opacity field's commit (0 to 100 %); null when the text is not one. */
export function opacityOverrideCommand(id: string, layer: string, text: string): Command | null {
  const percent = parseNumber(text.replace(/%\s*$/u, ''), 0, 100);
  return percent === null ? null : overrideCommand(id, layer, { opacity: percent / 100 });
}

/** The visibility toggle. */
export const visibleOverrideCommand = (id: string, layer: string, visible: boolean): Command =>
  overrideCommand(id, layer, { visible: !visible });

/**
 * The override a node-level effect command (`addEffect`, `setEffect`, `removeEffect`, as the
 * E41 effects model builds them) becomes for a layer of an instance: the command applied to the
 * layer's shown effect list, written as `setInstanceOverride`. Null for any other command.
 */
export function effectOverrideCommand(
  id: string,
  layer: string,
  effects: readonly Effect[],
  command: Command,
): Command | null {
  const next = editedEffects(effects, command);
  return next === null ? null : overrideCommand(id, layer, { effects: next });
}

/** "Reset" of the focused layer: `resetInstanceOverrides` of its node. */
export const resetLayerAction = (
  id: string,
  layer: string,
  messages: Messages = EN_MESSAGES,
): PropertyAction => ({
  label: messages['field.reset'],
  command: { type: 'resetInstanceOverrides', id, node: layer },
  selectResult: false,
});

/** "Reset all overrides", next to "Detach instance". */
export const resetAllAction = (id: string, messages: Messages = EN_MESSAGES): PropertyAction => ({
  label: messages['instance.resetAll'],
  command: { type: 'resetInstanceOverrides', id },
  selectResult: false,
});
