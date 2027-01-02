import {
  BINDING_KEYS,
  MAX_COLOR_STYLES,
  MAX_EFFECT_STYLES,
  MAX_GRID_STYLES,
  MAX_TABLE_NAME_LENGTH,
  MAX_TEXT_STYLES,
  MAX_VARIABLE_MODES,
  MAX_VARIABLES,
  TYPOGRAPHY_KEYS,
  bindingKeyAllowed,
  bindingRangeFits,
  bindingTarget,
  bindingTypeFits,
  boundValue,
  ownsEverySide,
  isColor,
  isModeHolder,
  isValidId,
  isTextValue,
  isValidRunText,
  isVariableAlias,
  bindingHolds,
  isLayoutKey,
  recolourRuns,
  resolvedValue,
  resolvedVariableValue,
  runTypography,
  sameBindingValue,
  sameRunTypography,
  splitOverridePath,
  validatePaint,
  validateStyleEffects,
  validateStyleGrids,
  validateTypography,
  variableFailure,
  variableOutcomes,
  withBoundValue,
  withRunTypography,
  type BindingKey,
  type BindingRef,
  type BindingTables,
  type Bindings,
  type Color,
  type ColorStyle,
  type DocumentV8,
  type Effect,
  type EffectStyle,
  type GridStyle,
  type LayoutGrid,
  type ModeHolderNode,
  type NamedTextStyle,
  type NodeV8,
  type TextNodeV8,
  type TextOverride,
  type Typography,
  type Variable,
  type VariableAlias,
  type VariableSet,
  type VariableValue,
} from '@vector-studio/model';
import { autoLayoutOf, layoutSizingOf } from './auto-layout.js';
import { Draft, fail, withSizing, type Failure } from './draft.js';
import { followStyle } from './instance-typography.js';
import { addWrite, dropWrite, isLayoutValue } from './layout-values.js';
import {
  drawIds,
  freshId,
  success,
  uniqueIds,
  type EditContext,
  type EditResult,
  refusedSection,
} from './edit-support.js';
import { runsOfSize } from './shown-modes.js';
import { MIN_AUTHORED_TEXT_SIZE } from './text.js';
import { documentTree, pageOf } from './tree.js';
import type { DocumentCommand, EditorErrorCode } from './types.js';

// V-39 contract (docs/plans/viz-v39-styles-variables-contract.md), section 3: the colour style,
// variable, mode and binding commands. Each runs in an edit draft; a change of a style's paint,
// a variable's value or the active mode rewrites every bound node (E1 resync), and the draft's
// finish then drops bindings that no longer hold (E4).

export type TableCommand = Extract<
  DocumentCommand,
  {
    type:
      | 'createColorStyle'
      | 'updateColorStyle'
      | 'removeColorStyle'
      | 'createTextStyle'
      | 'updateTextStyle'
      | 'removeTextStyle'
      | 'createEffectStyle'
      | 'updateEffectStyle'
      | 'removeEffectStyle'
      | 'createGridStyle'
      | 'updateGridStyle'
      | 'removeGridStyle'
      | 'createVariable'
      | 'updateVariable'
      | 'removeVariable'
      | 'addVariableMode'
      | 'renameVariableMode'
      | 'removeVariableMode'
      | 'setVariableMode'
      | 'setNodeVariableMode'
      | 'reorderTable'
      | 'renameTableEntries'
      | 'bindProperty';
  }
>;

export const TABLE_COMMANDS: ReadonlySet<string> = new Set([
  'createColorStyle',
  'updateColorStyle',
  'removeColorStyle',
  'createTextStyle',
  'updateTextStyle',
  'removeTextStyle',
  'createEffectStyle',
  'updateEffectStyle',
  'removeEffectStyle',
  'createGridStyle',
  'updateGridStyle',
  'removeGridStyle',
  'createVariable',
  'updateVariable',
  'removeVariable',
  'addVariableMode',
  'renameVariableMode',
  'removeVariableMode',
  'setVariableMode',
  'setNodeVariableMode',
  'reorderTable',
  'renameTableEntries',
  'bindProperty',
]);

type Finish = (draft: Draft) => DocumentV8 | Failure;
/** A variable's value in one mode, as the document holds it. */
type StoredValue = VariableValue | VariableAlias;
const VARIABLE_KINDS: readonly Variable['type'][] = ['color', 'number', 'string', 'boolean'];
type DefaultStroke = (node: NodeV8) => Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_TABLE_NAME_LENGTH &&
    isValidRunText(value)
  );
}

/** A colour (exactly `r, g, b, a` in range) or null. */
function validColor(value: unknown): Color | null {
  const paint = validatePaint(value);
  return paint !== null && isColor(paint) ? paint : null;
}

function validNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value + 0 : null;
}

/** A variable value of `kind`, normalized, or null. */
function validValue(kind: Variable['type'], value: unknown): VariableValue | null {
  switch (kind) {
    case 'color':
      return validColor(value);
    case 'number':
      return validNumber(value);
    case 'string':
      return isTextValue(value) ? value : null;
    case 'boolean':
      return typeof value === 'boolean' ? value : null;
  }
}

/** V138-A-E2: a value `updateVariable` takes, normalized: one of `kind` or an alias; else null. */
function validStored(kind: Variable['type'], value: unknown): StoredValue | null {
  if (!isRecord(value) || !Object.hasOwn(value, 'alias')) return validValue(kind, value);
  const { alias, ...rest } = value;
  return Object.keys(rest).length === 0 && typeof alias === 'string' && isValidId(alias)
    ? { alias }
    : null;
}

const valueFailure = (code: EditorErrorCode, mode: string): Failure =>
  fail(code, `/values/${mode.replaceAll('~', '~0').replaceAll('/', '~1')}`);

/**
 * V138-A-E2: why the values of `given`, already in `set` as the variable `id`, cannot refer to
 * what they name; each kind for all modes before the next.
 */
function aliasFailure(
  set: VariableSet,
  id: string,
  given: readonly (readonly [string, StoredValue])[],
): Failure | null {
  const types = new Map(set.items.map((item) => [item.id, item.type]));
  const aliases = given.flatMap(([mode, value]) =>
    isVariableAlias(value) ? [{ mode, type: types.get(value.alias) }] : [],
  );
  const unknown = aliases.find(({ type }) => type === undefined);
  if (unknown !== undefined) return valueFailure('editor.unknown-variable', unknown.mode);
  const other = aliases.find(({ type }) => type !== types.get(id));
  if (other !== undefined) return valueFailure('editor.binding-type', other.mode);
  const loop = aliases.find(
    ({ mode }) => variableFailure(variableOutcomes(set, mode).get(id)!) === 'loop',
  );
  return loop === undefined ? null : valueFailure('editor.alias-cycle', loop.mode);
}

/**
 * The bindings with `key` set to `ref` (or removed), in BINDING_KEYS order; undefined if none. A
 * text style takes the place of a bound font size and the other way round (V147-E3).
 */
export function withBinding(
  bindings: Bindings | undefined,
  key: BindingKey,
  ref: BindingRef | null,
): Bindings | undefined {
  const out: Partial<Record<BindingKey, BindingRef>> = {};
  const other = key === 'fontSize' ? 'textStyle' : key === 'textStyle' ? 'fontSize' : null;
  for (const name of BINDING_KEYS) {
    if (name === other && ref !== null) continue;
    const value = name === key ? ref : (bindings?.[name] ?? null);
    if (value !== null) out[name] = value;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/** `node` with exactly `bindings`; undefined removes the field. */
export function setBindings(node: NodeV8, bindings: Bindings | undefined): NodeV8 {
  const { bindings: _old, ...rest } = node;
  void _old;
  return bindings === undefined ? rest : { ...rest, bindings };
}

/** `node` with `mode` as its `variableMode`; undefined removes the key (V138-B-S1). */
function withMode(node: ModeHolderNode, mode: string | undefined): NodeV8 {
  const { variableMode: _old, ...rest } = node;
  void _old;
  return mode === undefined ? rest : { ...rest, variableMode: mode };
}

/** V138-B-E1: takes a removed mode, or every one, from the nodes that name it. */
function dropModes(draft: Draft, gone: (mode: string) => boolean): void {
  for (const id of draft.nodeIds()) {
    const node = draft.node(id)!;
    if (!isModeHolder(node) || node.variableMode === undefined) continue;
    if (gone(node.variableMode)) draft.set(withMode(node, undefined));
  }
}

/** V86-S4: `node` without the bindings of its bottom stroke. */
export function withoutStrokeBindings(node: NodeV8): NodeV8 {
  if (node.bindings === undefined) return node;
  const { stroke: _stroke, strokeWidth: _width, ...rest } = node.bindings;
  void _stroke;
  void _width;
  return setBindings(node, Object.keys(rest).length === 0 ? undefined : rest);
}

/** V81-E1, E2: the typography a command gives over `base`, or its failure. */
function givenTypography(style: unknown, base: Typography | null): Typography | Failure {
  if (!isRecord(style)) return fail('editor.invalid-command', '/style');
  const keys = Object.keys(style).filter((key) => style[key] !== undefined);
  if (keys.length === 0) return fail('editor.invalid-command', '/style');
  const unknown = keys.find((key) => !(TYPOGRAPHY_KEYS as readonly string[]).includes(key));
  if (unknown !== undefined) {
    const at = unknown.replaceAll('~', '~0').replaceAll('/', '~1');
    return fail('editor.invalid-command', `/style/${at}`);
  }
  const checked = validateTypography(style, base);
  if ('bad' in checked) return fail('editor.invalid-command', `/style/${checked.bad}`);
  if (style.size !== undefined && checked.size < MIN_AUTHORED_TEXT_SIZE) {
    return fail('editor.invalid-command', '/style/size');
  }
  return checked;
}

/** V88-E2: the effect list a command gives, or its failure. */
function givenEffects(value: unknown): readonly Effect[] | Failure {
  const effects = validateStyleEffects(value);
  if (!('bad' in effects)) return effects;
  return effects.bad === 'limit'
    ? fail('editor.effect-limit', '/effects')
    : fail('editor.invalid-command', `/effects${effects.path}`);
}

/** V138-C-E1: the grid list a command gives, or its failure. */
function givenGrids(value: unknown): readonly LayoutGrid[] | Failure {
  const grids = validateStyleGrids(value);
  return 'bad' in grids ? fail('editor.invalid-command', `/grids${grids.bad}`) : grids;
}

/** V88-E2: the `ids` of an update command, `[]` when absent, or their failure. */
function givenIds(value: unknown): readonly string[] | Failure {
  if (value === undefined) return [];
  const ids = uniqueIds(value);
  return ids === null || ids.length === 0 ? fail('editor.invalid-command', '/ids') : ids;
}

/** Whether a text's typography changed: some run's or the node's own fields. */
function retypeset(before: TextNodeV8, after: TextNodeV8): boolean {
  return (
    before.letterSpacing !== after.letterSpacing ||
    before.lineHeight !== after.lineHeight ||
    before.lineHeightPx !== after.lineHeightPx ||
    // V161-R4: the runs of `after` hold none.
    before.runs.some((run) => run.letterSpacing !== undefined) ||
    !before.runs.every((run) => sameRunTypography(run, after.runs[0]!))
  );
}

/**
 * After texts took a text style (V81-E3, E5): marks each whose typography changed for a refit,
 * and gives the new look to the instance overrides of a text that had the look it had before.
 * `texts` are the nodes before the edit; the draft holds them after it, in one typography each.
 */
export function followTypography(draft: Draft, texts: readonly NodeV8[]): void {
  const moved = new Map<string, TextNodeV8>();
  for (const before of texts) {
    const after = draft.node(before.id);
    if (before.type !== 'text' || after?.type !== 'text' || !retypeset(before, after)) continue;
    draft.markTextRefit(before.id);
    moved.set(before.id, before);
  }
  if (moved.size === 0) return;
  for (const id of draft.nodeIds()) {
    const instance = draft.node(id)!;
    if (instance.type !== 'instance') continue;
    let changed = false;
    // Entries, so that the key `__proto__` stays an own property.
    const overrides = Object.entries(instance.textOverrides).map(([key, override]) => {
      const before = moved.get(key);
      const old = before === undefined ? null : runTypography(before.runs);
      if (old === null || !override.runs.every((run) => sameRunTypography(run, old))) {
        return [key, override] as const;
      }
      const { runs } = draft.node(key) as TextNodeV8;
      changed = true;
      return [key, { runs: withRunTypography(override.runs, runTypography(runs)!) }] as const;
    });
    if (changed) draft.set({ ...instance, textOverrides: Object.fromEntries(overrides) });
  }
}

/**
 * V172-K2: gives every instance of the document whose typography names text style `id` the values
 * of `style`, or without one frees it; whether or not a text is bound to the style.
 */
function followTextStyle(draft: Draft, id: string, style: NamedTextStyle | undefined): void {
  for (const at of draft.nodeIds()) {
    const node = draft.node(at)!;
    const next = followStyle(node, id, style);
    if (next !== node) draft.set(next);
  }
}

/**
 * E1: rewrites every bound property to its resolved value against the draft's tables, a variable's
 * in the node's effective mode (V138-B-E1); a binding
 * whose target is gone or no longer fits is dropped (V39-Q7). The values of the layout keys come
 * last, each as its direct command writes it (V147-E1). On a gesture update a frame starts from the
 * size it had before the earlier updates (V147-E2).
 */
function resync(draft: Draft, defaultStroke: DefaultStroke, context: EditContext): void {
  const writes = draft.putBackSizes(context.gestureOrigin, () => true);
  const tables = draft.tables;
  const modeOf = draft.modes();
  const texts: NodeV8[] = [];
  const changed: { node: NodeV8; passed: boolean }[] = [];
  for (const id of draft.nodeIds()) {
    const node = draft.node(id)!;
    if (node.bindings === undefined) continue;
    let next: NodeV8 = node;
    // Whether only values of variables change, as in the follow pass.
    let passed = true;
    for (const key of BINDING_KEYS) {
      const ref = node.bindings[key];
      // Untouched when it still holds (review r1 nit 7): no new object, no touched ID.
      if (ref === undefined) continue;
      if (bindingHolds(next, key, ref, tables, modeOf(id))) {
        dropWrite(writes, id, key);
        continue;
      }
      const target = bindingTarget(tables, ref);
      const value =
        target === null || !bindingTypeFits(target, key)
          ? undefined
          : resolvedValue(target, tables, modeOf(id));
      const rewritten =
        value === undefined ? null : withBoundValue(next, key, value, defaultStroke);
      if (rewritten !== null && isLayoutKey(key) && isLayoutValue(value)) {
        addWrite(writes, id, key, value);
        continue;
      }
      if (rewritten === null || !('variable' in ref)) passed = false;
      next =
        rewritten === null ? setBindings(next, withBinding(next.bindings, key, null)) : rewritten;
    }
    if (next === node) continue;
    changed.push({ node: next, passed });
    if (next.bindings?.textStyle !== undefined) texts.push(node);
  }
  // Where no layout value changes, this is a direct change of each node, as before V-147.
  const lays = writes.size > 0 || draft.hasPutBack;
  for (const { node, passed } of changed) {
    if (lays && passed) draft.asPass(() => draft.set(node));
    else draft.set(node);
  }
  followTypography(draft, texts);
  draft.writeValues(writes);
}

/**
 * V138-B-X6, V147-X5: after the variables changed from `before`, a text override that followed a
 * variable its source text is bound to, since its one colour or font size was the variable's value
 * in some mode, and whose value is no longer one, takes the new value of the first mode it was the
 * value of, or of the active mode where that one was removed.
 */
function carryTextOverrides(draft: Draft, before: VariableSet): void {
  const after = draft.tables.variables;
  if (after === undefined) return;
  const valuesIn = (set: VariableSet, variable: string) =>
    new Map(
      set.modes.flatMap(({ id }) => {
        const value = resolvedVariableValue({ variables: set }, variable, id);
        return value === undefined ? [] : [[id, value] as const];
      }),
    );
  const carried = (
    override: TextOverride,
    source: TextNodeV8,
    key: 'text' | 'fontSize',
    variable: string,
  ): TextOverride => {
    const { runs } = override;
    const shows = (value: VariableValue) =>
      runs.every(({ color, size }) => sameBindingValue(key === 'text' ? color : size, value));
    const [mode] = [...valuesIn(before, variable)].find(([, value]) => shows(value)) ?? [];
    if (mode === undefined) return override;
    const next = valuesIn(after, variable);
    if ([...next.values()].some(shows)) return override;
    const value = next.get(mode) ?? next.get(after.mode);
    if (typeof value === 'number') return { runs: runsOfSize(runs, source, value) };
    return typeof value === 'object' ? { runs: recolourRuns(runs, value) } : override;
  };
  for (const id of draft.nodeIds()) {
    const instance = draft.node(id)!;
    if (instance.type !== 'instance') continue;
    let changed = false;
    const overrides = Object.entries(instance.textOverrides).map(([key, override]) => {
      const source = draft.node(splitOverridePath(key).at(-1)!);
      if (source?.type !== 'text') return [key, override] as const;
      let next = override;
      for (const field of ['text', 'fontSize'] as const) {
        const ref = source.bindings?.[field];
        if (ref === undefined || !('variable' in ref)) continue;
        next = carried(next, source, field, ref.variable);
      }
      changed ||= next !== override;
      return [key, next] as const;
    });
    if (changed) draft.set({ ...instance, textOverrides: Object.fromEntries(overrides) });
  }
}

/** Whether every ID names a node on the active page. */
function onActivePage(document: DocumentV8, ids: readonly string[], context: EditContext): boolean {
  const tree = documentTree(document);
  return ids.every(
    (id) => Object.hasOwn(document.nodes, id) && pageOf(tree, id) === context.activePage,
  );
}

/**
 * V88-E1b: binds the listed nodes that take `key` to the style `id` as the draft's tables still
 * have it, so that the resync after the update restyles them with its other users. Returns the
 * listed nodes that take `key`, as they were, or a failure.
 */
function adopt(
  document: DocumentV8,
  draft: Draft,
  ids: readonly string[],
  key: 'textStyle' | 'effectStyle',
  id: string,
  context: EditContext,
  defaultStroke: DefaultStroke,
): readonly NodeV8[] | Failure {
  if (ids.length === 0) return [];
  if (!onActivePage(document, ids, context)) return fail('editor.unknown-node');
  if (key === 'effectStyle') {
    const refused = refusedSection(document, ids);
    if (refused !== null) return refused;
  }
  const nodes = ids
    .map((node) => document.nodes[node]!)
    .filter((node) => bindingKeyAllowed(node.type, key));
  if (nodes.length === 0) return fail('editor.invalid-command', '/ids');
  const ref = { style: id };
  const value = resolvedValue(bindingTarget(draft.tables, ref)!, draft.tables, undefined)!;
  // A user of the style already holds its value; rewriting it would only reorder its keys.
  const joining = nodes.filter((node) => {
    const bound = node.bindings?.[key];
    return bound === undefined || !('style' in bound) || bound.style !== id;
  });
  for (const node of joining) {
    const next = withBoundValue(node, key, value, defaultStroke)!;
    draft.set(setBindings(next, withBinding(node.bindings, key, ref)));
  }
  followTypography(draft, joining);
  return nodes;
}

/** The IDs of `nodes` that the draft changed. */
const changedIds = (draft: Draft, nodes: readonly NodeV8[]): string[] =>
  nodes
    .filter((node) => JSON.stringify(draft.node(node.id)) !== JSON.stringify(node))
    .map((node) => node.id);

/**
 * Whether each number variable whose value in one of `modes` is not what it was in `before` is in
 * the range of the properties bound to it, in every mode. The others are as they were.
 */
function rangesFit(draft: Draft, before: VariableSet, modes: readonly string[]): boolean {
  const tables = draft.tables;
  const changed = new Set<string>();
  for (const mode of modes) {
    const old = variableOutcomes(before, mode);
    for (const [id, value] of variableOutcomes(tables.variables!, mode)) {
      if (value !== old.get(id)) changed.add(id);
    }
  }
  return draft.nodeIds().every((id) => {
    const { bindings } = draft.node(id)!;
    return BINDING_KEYS.every((key) => {
      const ref = bindings?.[key];
      if (ref === undefined || !('variable' in ref) || !changed.has(ref.variable)) return true;
      return bindingRangeFits(bindingTarget(tables, ref)!, key, tables, draft.node(id));
    });
  });
}

/** Any valid text style, over which the fields given for an unknown ID are checked. */
const UNKNOWN_TEXT_STYLE: NamedTextStyle = {
  id: '',
  name: '',
  family: 'Arial',
  size: 16,
  letterSpacing: 0,
  lineHeight: 1.2,
};

function done(document: DocumentV8, draft: Draft, finish: Finish, ids: readonly string[] = []) {
  const result = success(finish(draft), draft, []);
  if (!result.ok) return result;
  if (JSON.stringify(document) !== JSON.stringify(result.document)) return { ...result, ids };
  // The base document when nothing changed, so the editor records no step. The gesture keeps the
  // starts it has, since those of this edit name nodes that are not in that document.
  const { starts: _starts, sizes: _sizes, ...rest } = result;
  void [_starts, _sizes];
  return { ...rest, ids, document };
}

export function tableCommand(
  document: DocumentV8,
  command: TableCommand,
  context: EditContext,
  finish: Finish,
  defaultStroke: DefaultStroke,
): EditResult {
  const draft = new Draft(document);
  const tables = draft.tables;
  const styles = tables.colorStyles ?? [];
  const textStyles = tables.textStyles ?? [];
  const effectStyles = tables.effectStyles ?? [];
  const gridStyles = tables.gridStyles ?? [];
  const set = tables.variables;
  const fresh = (): string | Failure =>
    freshId(document, context.ids) ?? fail('editor.duplicate-id');
  switch (command.type) {
    case 'createColorStyle': {
      if (!validName(command.name)) return fail('editor.invalid-command', '/name');
      const paint = validatePaint(command.paint);
      if (paint === null) return fail('editor.invalid-command', '/paint');
      if (styles.length >= MAX_COLOR_STYLES) return fail('editor.table-limit');
      const id = fresh();
      if (typeof id !== 'string') return id;
      draft.setTables({ ...tables, colorStyles: [...styles, { id, name: command.name, paint }] });
      return done(document, draft, finish, [id]);
    }
    case 'updateColorStyle': {
      if (command.name !== undefined && !validName(command.name)) {
        return fail('editor.invalid-command', '/name');
      }
      const paint = command.paint === undefined ? undefined : validatePaint(command.paint);
      if (paint === null) return fail('editor.invalid-command', '/paint');
      const index = styles.findIndex((style) => style.id === command.id);
      if (index < 0) return fail('editor.unknown-style');
      const style = styles[index]!;
      const next: ColorStyle = {
        id: style.id,
        name: command.name ?? style.name,
        paint: paint ?? style.paint,
      };
      draft.setTables({ ...tables, colorStyles: styles.map((s, i) => (i === index ? next : s)) });
      resync(draft, defaultStroke, context);
      return done(document, draft, finish);
    }
    case 'removeColorStyle': {
      const remaining = styles.filter((style) => style.id !== command.id);
      if (remaining.length === styles.length) return fail('editor.unknown-style');
      const { colorStyles: _old, ...rest } = tables;
      void _old;
      draft.setTables(remaining.length === 0 ? rest : { ...rest, colorStyles: remaining });
      resync(draft, defaultStroke, context);
      return done(document, draft, finish);
    }
    case 'createTextStyle': {
      if (!validName(command.name)) return fail('editor.invalid-command', '/name');
      const style = givenTypography(command.style, null);
      if ('ok' in style) return style;
      if (textStyles.length >= MAX_TEXT_STYLES) return fail('editor.table-limit');
      const id = fresh();
      if (typeof id !== 'string') return id;
      const entry: NamedTextStyle = { id, name: command.name, ...style };
      draft.setTables({ ...tables, textStyles: [...textStyles, entry] });
      return done(document, draft, finish, [id]);
    }
    case 'updateTextStyle': {
      if (command.name !== undefined && !validName(command.name)) {
        return fail('editor.invalid-command', '/name');
      }
      const index = textStyles.findIndex((entry) => entry.id === command.id);
      // V81-E2: a bad field comes before an unknown ID, so an unknown one is checked over a base.
      const { id, name, ...current } = textStyles[index] ?? UNKNOWN_TEXT_STYLE;
      const style = command.style === undefined ? current : givenTypography(command.style, current);
      if ('ok' in style) return style;
      const ids = givenIds(command.ids);
      if ('ok' in ids) return ids;
      if (index < 0) return fail('editor.unknown-style');
      const bound = adopt(document, draft, ids, 'textStyle', id, context, defaultStroke);
      if ('ok' in bound) return bound;
      const next: NamedTextStyle = { id, name: command.name ?? name, ...style };
      draft.setTables({
        ...tables,
        textStyles: textStyles.map((entry, i) => (i === index ? next : entry)),
      });
      resync(draft, defaultStroke, context);
      followTextStyle(draft, id, next);
      return done(document, draft, finish, changedIds(draft, bound));
    }
    case 'removeTextStyle': {
      const remaining = textStyles.filter((entry) => entry.id !== command.id);
      if (remaining.length === textStyles.length) return fail('editor.unknown-style');
      const { textStyles: _old, ...rest } = tables;
      void _old;
      draft.setTables(remaining.length === 0 ? rest : { ...rest, textStyles: remaining });
      resync(draft, defaultStroke, context);
      followTextStyle(draft, command.id, undefined);
      return done(document, draft, finish);
    }
    case 'createEffectStyle': {
      if (!validName(command.name)) return fail('editor.invalid-command', '/name');
      const effects = givenEffects(command.effects);
      if ('ok' in effects) return effects;
      if (effectStyles.length >= MAX_EFFECT_STYLES) return fail('editor.table-limit');
      const id = fresh();
      if (typeof id !== 'string') return id;
      const entry: EffectStyle = { id, name: command.name, effects };
      draft.setTables({ ...tables, effectStyles: [...effectStyles, entry] });
      return done(document, draft, finish, [id]);
    }
    case 'updateEffectStyle': {
      if (command.name !== undefined && !validName(command.name)) {
        return fail('editor.invalid-command', '/name');
      }
      const effects = command.effects === undefined ? undefined : givenEffects(command.effects);
      if (effects !== undefined && 'ok' in effects) return effects;
      const ids = givenIds(command.ids);
      if ('ok' in ids) return ids;
      const style = effectStyles.find((entry) => entry.id === command.id);
      if (style === undefined) return fail('editor.unknown-style');
      const bound = adopt(document, draft, ids, 'effectStyle', style.id, context, defaultStroke);
      if ('ok' in bound) return bound;
      const next: EffectStyle = {
        id: style.id,
        name: command.name ?? style.name,
        effects: effects ?? style.effects,
      };
      draft.setTables({
        ...tables,
        effectStyles: effectStyles.map((entry) => (entry === style ? next : entry)),
      });
      resync(draft, defaultStroke, context);
      return done(document, draft, finish, changedIds(draft, bound));
    }
    case 'removeEffectStyle': {
      const remaining = effectStyles.filter((entry) => entry.id !== command.id);
      if (remaining.length === effectStyles.length) return fail('editor.unknown-style');
      const { effectStyles: _old, ...rest } = tables;
      void _old;
      draft.setTables(remaining.length === 0 ? rest : { ...rest, effectStyles: remaining });
      resync(draft, defaultStroke, context);
      return done(document, draft, finish);
    }
    case 'createGridStyle': {
      if (!validName(command.name)) return fail('editor.invalid-command', '/name');
      const grids = givenGrids(command.grids);
      if ('ok' in grids) return grids;
      if (gridStyles.length >= MAX_GRID_STYLES) return fail('editor.table-limit');
      const id = fresh();
      if (typeof id !== 'string') return id;
      const entry: GridStyle = { id, name: command.name, grids };
      draft.setTables({ ...tables, gridStyles: [...gridStyles, entry] });
      return done(document, draft, finish, [id]);
    }
    case 'updateGridStyle': {
      if (command.name !== undefined && !validName(command.name)) {
        return fail('editor.invalid-command', '/name');
      }
      const grids = command.grids === undefined ? undefined : givenGrids(command.grids);
      if (grids !== undefined && 'ok' in grids) return grids;
      const style = gridStyles.find((entry) => entry.id === command.id);
      if (style === undefined) return fail('editor.unknown-style');
      const next: GridStyle = {
        id: style.id,
        name: command.name ?? style.name,
        grids: grids ?? style.grids,
      };
      draft.setTables({
        ...tables,
        gridStyles: gridStyles.map((entry) => (entry === style ? next : entry)),
      });
      resync(draft, defaultStroke, context);
      return done(document, draft, finish);
    }
    case 'removeGridStyle': {
      const remaining = gridStyles.filter((entry) => entry.id !== command.id);
      if (remaining.length === gridStyles.length) return fail('editor.unknown-style');
      const { gridStyles: _old, ...rest } = tables;
      void _old;
      draft.setTables(remaining.length === 0 ? rest : { ...rest, gridStyles: remaining });
      resync(draft, defaultStroke, context);
      return done(document, draft, finish);
    }
    case 'createVariable': {
      if (!validName(command.name)) return fail('editor.invalid-command', '/name');
      const kind = command.kind;
      if (!VARIABLE_KINDS.includes(kind)) return fail('editor.invalid-command', '/kind');
      const value = validValue(kind, command.value);
      if (value === null) return fail('editor.invalid-command', '/value');
      if ((set?.items.length ?? 0) >= MAX_VARIABLES) return fail('editor.table-limit');
      // The mode (when the set is new) and the variable in one draw, so they differ.
      const drawn = drawIds(document, context.ids, set === undefined ? 2 : 1);
      if (drawn === null) return fail('editor.duplicate-id');
      const id = drawn[drawn.length - 1]!;
      const modes = set?.modes ?? [{ id: drawn[0]!, name: 'Mode 1' }];
      const mode = set?.mode ?? drawn[0]!;
      const values = Object.fromEntries(modes.map((entry) => [entry.id, value]));
      const variable = { id, name: command.name, type: kind, values } as Variable;
      draft.setTables({
        ...tables,
        variables: { modes, mode, items: [...(set?.items ?? []), variable] },
      });
      return done(document, draft, finish, [id]);
    }
    case 'updateVariable': {
      if (command.name !== undefined && !validName(command.name)) {
        return fail('editor.invalid-command', '/name');
      }
      const values: unknown = command.values;
      if (values !== undefined && !isRecord(values)) {
        return fail('editor.invalid-command', '/values');
      }
      const index = set?.items.findIndex((item) => item.id === command.id) ?? -1;
      if (set === undefined || index < 0) return fail('editor.unknown-variable');
      const variable = set.items[index]!;
      // V138-A-E2: the modes in the set's order, then the keys that name none.
      const keys = Object.keys(values ?? {});
      const modes = set.modes.map((mode) => mode.id).filter((mode) => keys.includes(mode));
      const given: [string, StoredValue][] = [];
      for (const key of new Set([...modes, ...keys])) {
        const value = validStored(variable.type, values![key]);
        if (value === null) return valueFailure('editor.invalid-command', key);
        given.push([key, value]);
      }
      // E3: every malformed value before an unknown mode key.
      if (given.length > modes.length) return fail('editor.unknown-mode');
      const next = {
        ...variable,
        name: command.name ?? variable.name,
        values: Object.fromEntries([...Object.entries<StoredValue>(variable.values), ...given]),
      } as Variable;
      const items = set.items.map((item, i) => (i === index ? next : item));
      const variables: VariableSet = { ...set, items };
      const refused = aliasFailure(variables, variable.id, given);
      if (refused !== null) return refused;
      draft.setTables({ ...tables, variables });
      // E3, V138-A-E2: the resolved value of this variable and of each that follows it, in every
      // mode, in the range of every property bound to it.
      if (variable.type === 'number' && !rangesFit(draft, set, modes)) {
        return fail('editor.binding-range');
      }
      resync(draft, defaultStroke, context);
      carryTextOverrides(draft, set);
      return done(document, draft, finish);
    }
    case 'removeVariable': {
      const removed = set?.items.find((item) => item.id === command.id);
      if (set === undefined || removed === undefined) return fail('editor.unknown-variable');
      // V138-A-E3: an alias of it takes its stored value, so no other variable's value changes.
      const items = set.items
        .filter((item) => item !== removed)
        .map((item) => {
          const values = Object.entries<StoredValue>(item.values);
          const follows = (value: StoredValue) =>
            isVariableAlias(value) && value.alias === removed.id;
          if (!values.some(([, value]) => follows(value))) return item;
          const kept = values.map(
            ([mode, value]) => [mode, follows(value) ? removed.values[mode]! : value] as const,
          );
          return { ...item, values: Object.fromEntries<StoredValue>(kept) } as Variable;
        });
      const { variables: _old, ...rest } = tables;
      void _old;
      draft.setTables(items.length === 0 ? rest : { ...rest, variables: { ...set, items } });
      if (items.length === 0) dropModes(draft, () => true);
      resync(draft, defaultStroke, context);
      return done(document, draft, finish);
    }
    case 'addVariableMode': {
      if (!validName(command.name)) return fail('editor.invalid-command', '/name');
      if (set === undefined) return fail('editor.unknown-mode');
      if (set.modes.length >= MAX_VARIABLE_MODES) return fail('editor.table-limit');
      const id = fresh();
      if (typeof id !== 'string') return id;
      const items = set.items.map(
        (item) =>
          ({ ...item, values: { ...item.values, [id]: item.values[set.mode]! } }) as Variable,
      );
      draft.setTables({
        ...tables,
        variables: { ...set, modes: [...set.modes, { id, name: command.name }], items },
      });
      return done(document, draft, finish, [id]);
    }
    case 'renameVariableMode': {
      if (!validName(command.name)) return fail('editor.invalid-command', '/name');
      if (set === undefined || !set.modes.some((mode) => mode.id === command.id)) {
        return fail('editor.unknown-mode');
      }
      const modes = set.modes.map((mode) =>
        mode.id === command.id ? { id: mode.id, name: command.name } : mode,
      );
      draft.setTables({ ...tables, variables: { ...set, modes } });
      return done(document, draft, finish);
    }
    case 'removeVariableMode': {
      if (set === undefined || !set.modes.some((mode) => mode.id === command.id)) {
        return fail('editor.unknown-mode');
      }
      if (set.modes.length === 1) return fail('editor.last-mode');
      const modes = set.modes.filter((mode) => mode.id !== command.id);
      const items = set.items.map((item) => {
        const { [command.id]: _old, ...values } = item.values as Record<string, StoredValue>;
        void _old;
        return { ...item, values } as Variable;
      });
      const mode = set.mode === command.id ? modes[0]!.id : set.mode;
      draft.setTables({ ...tables, variables: { modes, mode, items } });
      dropModes(draft, (gone) => gone === command.id);
      resync(draft, defaultStroke, context);
      carryTextOverrides(draft, set);
      return done(document, draft, finish);
    }
    case 'setVariableMode': {
      if (set === undefined || !set.modes.some((mode) => mode.id === command.id)) {
        return fail('editor.unknown-mode');
      }
      draft.setTables({ ...tables, variables: { ...set, mode: command.id } });
      resync(draft, defaultStroke, context);
      return done(document, draft, finish);
    }
    case 'setNodeVariableMode':
      return setNodeVariableMode(document, draft, command, context, finish);
    case 'reorderTable':
      return reorderTable(document, draft, command, finish);
    case 'renameTableEntries':
      return renameTableEntries(document, draft, command, finish);
    case 'bindProperty':
      return bindProperty(document, draft, command, context, finish, defaultStroke);
  }
}

/** `setNodeVariableMode` (V138-B-E1): the draft's follow pass gives the content its new values. */
function setNodeVariableMode(
  document: DocumentV8,
  draft: Draft,
  command: Extract<TableCommand, { type: 'setNodeVariableMode' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  const mode: unknown = command.mode;
  if (mode !== null && typeof mode !== 'string') return fail('editor.invalid-command', '/mode');
  if (!onActivePage(document, ids, context)) return fail('editor.unknown-node');
  const refused = refusedSection(document, ids);
  if (refused !== null) return refused;
  const changed: string[] = [];
  for (const [index, id] of ids.entries()) {
    const node = document.nodes[id]!;
    if (!isModeHolder(node)) return fail('editor.invalid-command', `/ids/${index}`);
    if (node.variableMode === (mode ?? undefined)) continue;
    draft.set(withMode(node, mode ?? undefined));
    changed.push(id);
  }
  if (mode !== null && draft.tables.variables?.modes.some((entry) => entry.id === mode) !== true) {
    return fail('editor.unknown-mode');
  }
  return done(document, draft, finish, changed);
}

/** A table of named entries, `variables` for the variables of the set. */
type EntryTable = Extract<DocumentCommand, { type: 'reorderTable' }>['table'];
const ENTRY_TABLES: readonly EntryTable[] = [
  'colorStyles',
  'textStyles',
  'effectStyles',
  'gridStyles',
  'variables',
];
/** What the entries of every table have in common. */
type Entry = Readonly<{ id: string; name: string }>;

/** The entries of `table` in its order; none when the document does not hold it. */
const entriesOf = (tables: BindingTables, table: EntryTable): readonly Entry[] =>
  (table === 'variables' ? tables.variables?.items : tables[table]) ?? [];

/** `tables` with `entries`, those of `table` in another order or with other names, in it. */
function withEntries(
  tables: BindingTables,
  table: EntryTable,
  entries: readonly Entry[],
): BindingTables {
  if (table !== 'variables') return { ...tables, [table]: entries };
  const items = entries as readonly Variable[];
  return { ...tables, variables: { ...tables.variables!, items } };
}

/** `reorderTable` (V178-C1): nothing a node shows depends on the order, so no resync runs. */
function reorderTable(
  document: DocumentV8,
  draft: Draft,
  command: Extract<TableCommand, { type: 'reorderTable' }>,
  finish: Finish,
): EditResult {
  const { table } = command;
  if (!ENTRY_TABLES.includes(table)) return fail('editor.invalid-command', '/table');
  const entries = entriesOf(draft.tables, table);
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length !== entries.length || !ids.every((id) => byId.has(id))) {
    return fail('editor.invalid-command', '/ids');
  }
  if (ids.some((id, index) => id !== entries[index]!.id)) {
    const ordered = ids.map((id) => byId.get(id)!);
    draft.setTables(withEntries(draft.tables, table, ordered));
  }
  return done(document, draft, finish);
}

/** The most names one `renameTableEntries` takes: a full table. */
const MAX_RENAMES = 1000;

/** `renameTableEntries` (V178-C2): names decide nothing a node shows, so no resync runs. */
function renameTableEntries(
  document: DocumentV8,
  draft: Draft,
  command: Extract<TableCommand, { type: 'renameTableEntries' }>,
  finish: Finish,
): EditResult {
  const { table } = command;
  if (!ENTRY_TABLES.includes(table)) return fail('editor.invalid-command', '/table');
  const given: unknown = command.names;
  if (!Array.isArray(given) || given.length === 0 || given.length > MAX_RENAMES) {
    return fail('editor.invalid-command', '/names');
  }
  const names = new Map<string, unknown>();
  // `Array.from` reads a hole as undefined, which is no entry.
  for (const entry of Array.from<unknown>(given)) {
    if (
      !isRecord(entry) ||
      Object.keys(entry).length !== 2 ||
      !Object.hasOwn(entry, 'name') ||
      !Object.hasOwn(entry, 'id') ||
      typeof entry.id !== 'string' ||
      names.has(entry.id)
    ) {
      return fail('editor.invalid-command', '/names');
    }
    names.set(entry.id, entry.name);
  }
  const bad = [...names.values()].findIndex((name) => !validName(name));
  if (bad >= 0) return fail('editor.invalid-command', `/names/${bad}/name`);
  const entries = entriesOf(draft.tables, table);
  const held = new Set(entries.map((entry) => entry.id));
  if (![...names.keys()].every((id) => held.has(id))) {
    return fail(table === 'variables' ? 'editor.unknown-variable' : 'editor.unknown-style');
  }
  const renamed = entries.map((entry) => {
    const name = (names.get(entry.id) ?? entry.name) as string;
    return name === entry.name ? entry : { ...entry, name };
  });
  if (renamed.some((entry, index) => entry !== entries[index])) {
    draft.setTables(withEntries(draft.tables, table, renamed));
  }
  return done(document, draft, finish);
}

/** Whether `key` binds a gap or a padding, which only an auto layout has (V147-S2). */
const isSpacingKey = (key: BindingKey): boolean => key === 'gap' || key.startsWith('padding');

/**
 * V147-E3: binds a layout key of `carriers` to a variable whose range
 * was checked. The bindings and fixed axes come first, so that no resize changes a bound size.
 */
function bindLayoutKey(
  document: DocumentV8,
  draft: Draft,
  carriers: readonly NodeV8[],
  key: BindingKey,
  ref: BindingRef,
  context: EditContext,
  finish: Finish,
): EditResult {
  const target = bindingTarget(draft.tables, ref)!;
  const modeOf = draft.modes();
  const ids = new Set(carriers.map((node) => node.id));
  const sized = key === 'width' || key === 'height';
  const writes = draft.putBackSizes(context.gestureOrigin, (id) => sized && ids.has(id));
  for (const { id } of carriers) {
    const node = draft.node(id)!;
    const value = resolvedValue(target, draft.tables, modeOf(id));
    if (!isLayoutValue(value)) return fail('editor.unknown-mode');
    const axis = key === 'width' ? 'horizontal' : key === 'height' ? 'vertical' : null;
    const sizing = layoutSizingOf(node);
    const fixed =
      axis === null || sizing[axis] === 'fixed'
        ? node
        : withSizing(node, { ...sizing, [axis]: 'fixed' });
    const next = setBindings(fixed, withBinding(node.bindings, key, ref));
    if (JSON.stringify(next) !== JSON.stringify(node)) draft.set(next);
    if (boundValue(node, key) !== value) addWrite(writes, id, key, value);
    else dropWrite(writes, id, key);
  }
  draft.writeValues(writes);
  return done(document, draft, finish, changedIds(draft, carriers));
}

function bindProperty(
  document: DocumentV8,
  draft: Draft,
  command: Extract<TableCommand, { type: 'bindProperty' }>,
  context: EditContext,
  finish: Finish,
  defaultStroke: DefaultStroke,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  const key = command.key;
  if (!(BINDING_KEYS as readonly unknown[]).includes(key)) {
    return fail('editor.invalid-command', '/key');
  }
  const ref: unknown = command.ref;
  const shaped =
    ref === null ||
    (isRecord(ref) &&
      Object.keys(ref).length === 1 &&
      ((typeof ref.style === 'string' && isValidId(ref.style)) ||
        (typeof ref.variable === 'string' && isValidId(ref.variable))));
  if (!shaped) return fail('editor.invalid-command', '/ref');
  if (!onActivePage(document, ids, context)) return fail('editor.unknown-node');
  const nodes = ids.map((id) => document.nodes[id]!);
  const carriers = nodes.filter(
    (node) =>
      bindingKeyAllowed(node.type, key) &&
      (key !== 'strokeWidth' ||
        // V167-E2: nor has a box whose four sides have widths of their own a width to bind.
        ((node as { stroke?: unknown }).stroke != null && !ownsEverySide(node))) &&
      // V147-E3: a frame without auto layout has no gap and no padding.
      (!isSpacingKey(key) || autoLayoutOf(node) !== null),
  );
  if (carriers.length === 0) return fail('editor.invalid-command', '/key');
  const changed: string[] = [];
  if (ref === null) {
    for (const node of carriers) {
      if (node.bindings?.[key] === undefined) continue;
      draft.setChecked(setBindings(node, withBinding(node.bindings, key, null)));
      changed.push(node.id);
    }
    return done(document, draft, finish, changed);
  }
  const reference = ref as BindingRef;
  const tables: BindingTables = draft.tables;
  const target = bindingTarget(tables, reference);
  if (target === null) {
    return fail('style' in reference ? 'editor.unknown-style' : 'editor.unknown-variable');
  }
  if (!bindingTypeFits(target, key)) return fail('editor.binding-type');
  if (carriers.some((node) => !bindingRangeFits(target, key, tables, node))) {
    return fail('editor.binding-range');
  }
  if (isLayoutKey(key))
    return bindLayoutKey(document, draft, carriers, key, reference, context, finish);
  const modeOf = draft.modes();
  for (const node of carriers) {
    // V138-B-E1: in the node's own effective mode; the range holds in every mode.
    const value = resolvedValue(target, tables, modeOf(node.id));
    if (value === undefined) return fail('editor.unknown-mode');
    const next = withBoundValue(node, key, value, defaultStroke);
    if (next === null) continue;
    const bound = setBindings(next, withBinding(node.bindings, key, reference));
    if (JSON.stringify(bound) === JSON.stringify(node)) continue;
    draft.set(bound);
    changed.push(node.id);
  }
  if (key === 'textStyle') followTypography(draft, carriers);
  return done(document, draft, finish, changed);
}
