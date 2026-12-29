import type {
  Color,
  Command,
  CommandResult,
  DocumentV8,
  Effect,
  Fill,
  NodeV8,
} from '@vector-studio/react';
import { EN_MESSAGES, type Messages } from './messages.js';
import { colorHex, numberText, parseHex, parseNumber, type Common } from './appearance-model.js';

// E41-U7 (E41 contract, section 6): the property panel's "Effects" section. Each row is one
// effect index; with several nodes selected a row covers every selected node that has an effect
// at that index ("holders"), and a field shows "mixed" where they differ. Add appends to each
// selected node (`addEffect`); a field edit patches the row's index on each holder
// (`setEffect`, which applies a key only to holders whose kind takes it); remove removes it
// (`removeEffect`). One committed value is one command and one undo step. V-36 (contract
// section 6) adds inner shadow and background blur, offered only when the host projects them
// (the `effectKinds` query), and a kind select per row within the row's family.

export type EffectKind = Effect['kind'] | 'mixed';

/** A kind's family: the kinds a row's kind select switches between. */
export const effectFamily = (kind: Effect['kind']): 'shadow' | 'blur' =>
  kind === 'dropShadow' || kind === 'innerShadow' ? 'shadow' : 'blur';

/** What an effect row shows and writes: a selected layer, or a style of the document (V88-U2). */
export type EffectHolder = Pick<NodeV8, 'id' | 'effects'>;

const ids = (nodes: readonly EffectHolder[]) => nodes.map((node) => node.id);

const isShadow = (effect: Effect) => effect.kind === 'dropShadow' || effect.kind === 'innerShadow';

/** One effect index over the selected nodes. */
export type EffectRow = Readonly<{
  index: number;
  /** The kind the holders share, or 'mixed'. */
  kind: EffectKind;
  /** Whether any holder is a shadow (the colour and offset fields then show). */
  shadow: boolean;
  /** The family the holders share, or 'mixed' (the kind select is then disabled). */
  family: 'shadow' | 'blur' | 'mixed';
  visible: Common<boolean>;
  /** V77-N3: the shadow colour as `#rrggbb` and its alpha, compared apart. */
  hex: Common<string>;
  alpha: Common<number>;
  /** The first holder's shadow colour, unrounded, which an opacity edit keeps; null without one. */
  lead: Color | null;
  offsetX: Common<number>;
  offsetY: Common<number>;
  radius: Common<number>;
  /** V109-C2: the shadows' spread, an absent one as 0. */
  spread: Common<number>;
}>;

/** The common value of `read` over `values`, compared as JSON (as the property model's). */
function commonOf<N, T>(values: readonly N[], read: (value: N) => T): Common<T> {
  let found: { value: T; text: string } | null = null;
  for (const value of values) {
    const next = read(value);
    const text = JSON.stringify(next);
    if (found === null) found = { value: next, text };
    else if (found.text !== text) return { state: 'mixed' };
  }
  return found === null ? { state: 'none' } : { state: 'one', value: found.value };
}

/** The S3 field ranges the panel accepts; the model checks every value again. */
export const EFFECT_RADIUS_RANGE = Object.freeze([0, 1000] as const);
export const EFFECT_OFFSET_RANGE = Object.freeze([-10_000, 10_000] as const);
/** V109-S1. */
export const EFFECT_SPREAD_RANGE = Object.freeze([-1000, 1000] as const);

/** The rows for the selected nodes, one per index up to the longest list. */
export function effectRows(nodes: readonly EffectHolder[]): readonly EffectRow[] {
  const length = Math.max(0, ...nodes.map((node) => node.effects.length));
  const rows: EffectRow[] = [];
  for (let index = 0; index < length; index += 1) {
    const effects = nodes.flatMap((node) =>
      index < node.effects.length ? [node.effects[index]!] : [],
    );
    const shadows = effects.flatMap((effect) =>
      effect.kind === 'dropShadow' || effect.kind === 'innerShadow' ? [effect] : [],
    );
    const kind = commonOf(effects, (effect) => effect.kind);
    const family = commonOf(effects, (effect) => effectFamily(effect.kind));
    rows.push({
      index,
      kind: kind.state === 'one' ? kind.value : 'mixed',
      shadow: effects.some(isShadow),
      family: family.state === 'one' ? family.value : 'mixed',
      visible: commonOf(effects, (effect) => effect.visible),
      hex: commonOf(shadows, (effect) => colorHex(effect.color)),
      alpha: commonOf(shadows, (effect) => effect.color.a),
      lead: shadows[0]?.color ?? null,
      offsetX: commonOf(shadows, (effect) => effect.offsetX),
      offsetY: commonOf(shadows, (effect) => effect.offsetY),
      radius: commonOf(effects, (effect) => effect.radius),
      spread: commonOf(shadows, (effect) => effect.spread ?? 0),
    });
  }
  return rows;
}

const LABELS: Readonly<Record<EffectKind, string>> = {
  dropShadow: 'Drop shadow',
  innerShadow: 'Inner shadow',
  layerBlur: 'Layer blur',
  backgroundBlur: 'Background blur',
  mixed: 'Mixed',
};

/** A row's label as the panel shows it. */
export const effectLabel = (kind: EffectKind): string => LABELS[kind];

/**
 * The kinds a row's kind select offers: the offered kinds of the row's family, or none when the
 * holders differ in family. A row whose kind the host no longer offers keeps it listed.
 */
export function kindOptions(
  row: EffectRow,
  offered: readonly Effect['kind'][],
): readonly Effect['kind'][] {
  if (row.family === 'mixed') return [];
  const options = offered.filter((kind) => effectFamily(kind) === row.family);
  return row.kind !== 'mixed' && !options.includes(row.kind) ? [...options, row.kind] : options;
}

/** The kind select's commit: a `kind` patch at the row's index (within the family). */
export const effectKindCommand = (
  nodes: readonly EffectHolder[],
  row: EffectRow,
  kind: Effect['kind'],
): Command => ({ type: 'setEffect', ids: ids(nodes), index: row.index, patch: { kind } });

/**
 * Whether a selected node is a mask group's source (its first child): its effects stay in the
 * document but do not render (E41 contract, section 3), so the panel shows them disabled.
 */
export function isMaskSource(document: DocumentV8, node: NodeV8): boolean {
  const owner = Object.hasOwn(document.nodes, node.parent)
    ? document.nodes[node.parent]
    : undefined;
  return owner?.type === 'maskGroup' && owner.children[0] === node.id;
}

export const addEffectCommand = (
  nodes: readonly EffectHolder[],
  kind: Effect['kind'],
): Command => ({
  type: 'addEffect',
  ids: ids(nodes),
  kind,
});

export const removeEffectCommand = (nodes: readonly EffectHolder[], index: number): Command => ({
  type: 'removeEffect',
  ids: ids(nodes),
  index,
});

/** The visible toggle: shows every holder when any is hidden (or they differ), else hides. */
export function toggleEffectCommand(nodes: readonly EffectHolder[], row: EffectRow): Command {
  const visible = !(row.visible.state === 'one' && row.visible.value);
  return { type: 'setEffect', ids: ids(nodes), index: row.index, patch: { visible } };
}

export type EffectNumberKey = 'offsetX' | 'offsetY' | 'radius' | 'spread';

/** A number field's commit, or null when the text cannot be a value in S3's range. */
export function effectNumberCommand(
  nodes: readonly EffectHolder[],
  row: EffectRow,
  key: EffectNumberKey,
  text: string,
): Command | null {
  const [min, max] =
    key === 'radius'
      ? EFFECT_RADIUS_RANGE
      : key === 'spread'
        ? EFFECT_SPREAD_RANGE
        : EFFECT_OFFSET_RANGE;
  const value = parseNumber(text, min, max);
  if (value === null) return null;
  return { type: 'setEffect', ids: ids(nodes), index: row.index, patch: { [key]: value } };
}

/** A shadow colour from a hex field or picker, keeping the shown alpha (opaque when they differ). */
export function effectColorCommand(
  nodes: readonly EffectHolder[],
  row: EffectRow,
  hex: string,
): Command | null {
  const color = parseHex(hex, row.alpha.state === 'one' ? row.alpha.value : 1);
  if (color === null) return null;
  return { type: 'setEffect', ids: ids(nodes), index: row.index, patch: { color } };
}

/** The shadow colour's opacity in percent, as the field shows it, or null when mixed. */
export const opacityText = (alpha: Common<number>): string | null =>
  alpha.state === 'one' ? numberText(Math.round(alpha.value * 1000) / 10) : null;

/** An opacity field's commit (0 to 100 %), keeping the shown colour; null when not a value. */
export function effectOpacityCommand(
  nodes: readonly EffectHolder[],
  row: EffectRow,
  text: string,
): Command | null {
  const percent = parseNumber(text.replace(/%\s*$/u, ''), 0, 100);
  if (percent === null || row.hex.state !== 'one' || row.lead === null) return null;
  return {
    type: 'setEffect',
    ids: ids(nodes),
    index: row.index,
    patch: { color: { ...row.lead, a: percent / 100 } },
  };
}

/**
 * The effects a node draws (E41-S10): an instance without effects of its own draws with its
 * symbol's.
 */
function drawnEffects(document: DocumentV8, node: NodeV8): readonly Effect[] {
  if (node.type !== 'instance' || node.effects.length > 0) return node.effects;
  const source = Object.hasOwn(document.nodes, node.symbol)
    ? document.nodes[node.symbol]
    : undefined;
  return source?.type === 'symbol' ? source.effects : node.effects;
}

/**
 * V-36 section 5.3: whether a background blur at `row` shows only outside groups with opacity or
 * effects, so the panel notes it does not show: true when any selected node whose effect at the
 * row's index is a background blur is drawn inside a layer: an ancestor with opacity below 1 or
 * with a visible effect it draws (E41-S10: an instance without effects of its own draws with its
 * symbol's). Inside a symbol, each instance of it is such an ancestor too (the symbol's content
 * draws inside each instance), with its own ancestors. The renderer draws a background blur only
 * for a root composited in the main pass and counts the others in `backgroundBlurSkipped`.
 */
export function backgroundBlurNested(
  document: DocumentV8,
  nodes: readonly NodeV8[],
  row: EffectRow,
): boolean {
  const seen = new Set<string>();
  // V-35 (V35-K3): a container or instance with a blend mode other than pass-through is a layer.
  const layered = (node: NodeV8) =>
    node.opacity < 1 ||
    drawnEffects(document, node).some((effect) => effect.visible) ||
    (node.type !== 'symbol' && 'children' in node && node.blendMode !== 'passThrough') ||
    (node.type === 'instance' && node.blendMode !== 'passThrough');
  // Whether any ancestor of the node named `parent` (itself included) draws as a layer.
  const nestedBelow = (parent: string): boolean => {
    for (let id = parent; Object.hasOwn(document.nodes, id) && !seen.has(id);) {
      seen.add(id);
      const ancestor = document.nodes[id]!;
      if (layered(ancestor)) return true;
      if (ancestor.type === 'symbol') {
        for (const node of Object.values(document.nodes)) {
          if (node.type !== 'instance' || node.symbol !== id) continue;
          if (layered(node) || nestedBelow(node.parent)) return true;
        }
      }
      id = ancestor.parent;
    }
    return false;
  };
  return nodes.some(
    (node) => node.effects[row.index]?.kind === 'backgroundBlur' && nestedBelow(node.parent),
  );
}

/**
 * V109-C3: whether the spread at `row` does not show on a selected layer: the layer has a visible
 * shadow there with a spread other than 0 and does not meet V109-R1's conditions (a rectangle,
 * an ellipse, or a frame, component or instance that clips its content; a box with two sides
 * above 0; a fill that draws; no visible background blur). As `spreadIgnored` of `editor-core`,
 * which a unit test holds it to.
 */
export function spreadIgnored(
  document: DocumentV8,
  nodes: readonly NodeV8[],
  row: EffectRow,
): boolean {
  return nodes.some((node) => {
    const effect = node.effects[row.index];
    if (effect === undefined || !effect.visible) return false;
    if (effect.kind !== 'dropShadow' && effect.kind !== 'innerShadow') return false;
    if ((effect.spread ?? 0) === 0) return false;
    let holder: NodeV8 | undefined = node;
    let fills: readonly Fill[] | undefined;
    if (node.type === 'instance') {
      holder = Object.hasOwn(document.nodes, node.symbol) ? document.nodes[node.symbol] : undefined;
      if (holder?.type !== 'symbol') return true;
      // The instance's override of its source's own fills (V37-X1).
      fills =
        node.overrides !== undefined && Object.hasOwn(node.overrides, holder.id)
          ? node.overrides[holder.id]?.fills
          : undefined;
    }
    if (holder === undefined) return true;
    const shaped =
      holder.type === 'rectangle' ||
      holder.type === 'ellipse' ||
      ((holder.type === 'frame' || holder.type === 'symbol') && holder.clipContent !== false);
    if (!shaped || !('fills' in holder)) return true;
    return !(
      node.frame.width > 0 &&
      node.frame.height > 0 &&
      (fills ?? holder.fills).some(
        (fill) =>
          fill.visible &&
          fill.opacity > 0 &&
          // A fully transparent colour casts nothing.
          !('a' in fill.paint && fill.paint.a === 0),
      ) &&
      !drawnEffects(document, node).some(
        (entry) => entry.visible && entry.kind === 'backgroundBlur',
      )
    );
  });
}

/** The note shown under a shadow row that `spreadIgnored` marks. */
export const SPREAD_IGNORED_NOTE =
  'Spread shows only on rectangles, ellipses and frames that clip their content, with a fill and without a background blur';

/** The note shown under a background-blur row that `backgroundBlurNested` marks. */
export const BACKGROUND_BLUR_NESTED_NOTE =
  'Background blur shows only outside groups with opacity or effects';

/** The effects `addEffect` adds, for the lists edited here. */
const SHADOW = {
  visible: true,
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offsetX: 0,
  offsetY: 4,
  radius: 8,
} as const;
export const DEFAULT_EFFECTS: Readonly<Record<Effect['kind'], Effect>> = {
  dropShadow: { kind: 'dropShadow', ...SHADOW },
  innerShadow: { kind: 'innerShadow', ...SHADOW, radius: 4 },
  layerBlur: { kind: 'layerBlur', visible: true, radius: 4 },
  backgroundBlur: { kind: 'backgroundBlur', visible: true, radius: 4 },
};

const PATCH_KEYS = {
  shadow: ['visible', 'color', 'offsetX', 'offsetY', 'radius', 'spread'],
  blur: ['visible', 'radius'],
} as const;

/**
 * `effects` after an effect command that the rows build (`addEffect`, `setEffect`, `removeEffect`),
 * for a list that is not a node's own: a layer's override (V-37) and an effect style (V88-U2). As
 * in `setEffect`, a kind changes within its family. Null for any other command. The editor checks
 * the limits and the values.
 */
export function editedEffects(
  effects: readonly Effect[],
  command: Command,
): readonly Effect[] | null {
  if (command.type === 'addEffect') return [...effects, DEFAULT_EFFECTS[command.kind]];
  if (command.type === 'removeEffect') return effects.filter((_, i) => i !== command.index);
  if (command.type !== 'setEffect') return null;
  const patch = command.patch as Readonly<Record<string, unknown>>;
  return effects.map((effect, index) => {
    if (index !== command.index) return effect;
    const family = effectFamily(effect.kind);
    const kind = command.patch.kind ?? effect.kind;
    if (effectFamily(kind) !== family) return effect;
    const keys = PATCH_KEYS[family].filter((key) => Object.hasOwn(patch, key));
    const { spread, ...edited } = {
      ...effect,
      kind,
      ...Object.fromEntries(keys.map((key) => [key, patch[key]])),
    } as Effect & { spread?: unknown };
    // V109-S1: a spread of 0 is no key.
    return spread === undefined || spread === 0 ? edited : { ...edited, spread };
  }) as readonly Effect[];
}

/** The notice for `editor.effect-limit`, or null for any other result. */
export function effectNotice(
  result: CommandResult | null,
  messages: Messages = EN_MESSAGES,
): string | null {
  return result !== null && !result.ok && result.code === 'editor.effect-limit'
    ? messages['refusal.effectLimit']
    : null;
}
