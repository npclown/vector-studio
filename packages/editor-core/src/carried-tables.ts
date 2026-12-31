import {
  MAX_COLOR_STYLES,
  MAX_EFFECT_STYLES,
  MAX_GRID_STYLES,
  MAX_TEXT_STYLES,
  MAX_VARIABLE_MODES,
  MAX_VARIABLES,
  isModeHolder,
  isVariableAlias,
  resolvedVariableValue,
  sameBindingValue,
  tableIds,
  type BindingRef,
  type BindingTables,
  type BindingValue,
  type ColorStyle,
  type DocumentV8,
  type EffectStyle,
  type GridStyle,
  type InstanceNodeV8,
  type NamedTextStyle,
  type NodeV8,
  type Variable,
  type VariableAlias,
  type VariableSet,
  type VariableValue,
} from '@vector-studio/model';
import { fail, type Draft, type Failure } from './draft.js';
import { drawIds } from './edit-support.js';
import { recordStyles } from './instance-typography.js';
import type { IdSource } from './types.js';

// The styles and variables that copied layers use, on their way into another document (V-157
// contract, docs/plans/viz-v157-paste-styles-across-files-contract.md): what a copy writes (F1),
// which entry of the target each one resolves to (R3 to R5), and what a paste adds and draws (R6).

/** The style tables, in the order in which a paste resolves, adds and judges them. */
export type StyleTables = Pick<
  BindingTables,
  'colorStyles' | 'textStyles' | 'effectStyles' | 'gridStyles'
>;
type StyleTable = keyof StyleTables;
type Style = ColorStyle | NamedTextStyle | EffectStyle | GridStyle;

const LIMITS: Readonly<Record<StyleTable, number>> = {
  colorStyles: MAX_COLOR_STYLES,
  textStyles: MAX_TEXT_STYLES,
  effectStyles: MAX_EFFECT_STYLES,
  gridStyles: MAX_GRID_STYLES,
};
export const STYLE_TABLES = Object.keys(LIMITS) as readonly StyleTable[];

/** What a style gives the layers bound to it. */
function valueOf(style: Style): BindingValue {
  if ('paint' in style) return style.paint;
  if ('effects' in style) return style.effects;
  return 'grids' in style ? style.grids : style;
}

/** The references of a node: those of its bindings, then the text styles its records name (V172-K4). */
export function refsOf(
  node: Pick<NodeV8, 'bindings'> & Pick<InstanceNodeV8, 'overrides'>,
): BindingRef[] {
  return [
    ...Object.values<BindingRef>(node.bindings ?? {}),
    ...recordStyles(node).map((style) => ({ style })),
  ];
}

type Named = Readonly<Record<'styles' | 'variables', ReadonlySet<string>>>;

/** The IDs that `refs` name, by kind. */
function namedBy(refs: Iterable<BindingRef>): Named {
  const styles = new Set<string>();
  const variables = new Set<string>();
  for (const ref of refs) {
    if ('style' in ref) styles.add(ref.style);
    else variables.add(ref.variable);
  }
  return { styles, variables };
}

/** A variable's stored values, by mode. */
type Stored = Readonly<Record<string, VariableValue | VariableAlias>>;
const storedOf = (variable: Variable): Stored => variable.values;

/** The variables that the aliases of `variable` name. */
function aliasesOf(variable: Variable): string[] {
  return Object.values(storedOf(variable)).flatMap((value) =>
    isVariableAlias(value) ? [value.alias] : [],
  );
}

/**
 * V157-F1: the entries that `nodes` name; no empty table. The variables come with
 * those that their aliases reach, and with every mode.
 */
export function usedTables(tables: BindingTables, nodes: Iterable<NodeV8>): BindingTables {
  const named = namedBy([...nodes].flatMap(refsOf));
  const styles = onlyStyles(tables, ({ id }) => named.styles.has(id));
  const { variables } = tables;
  if (variables === undefined) return styles;
  const byId = new Map(variables.items.map((item) => [item.id, item]));
  // A variable added during the walk is visited by it.
  const reached = new Set(named.variables);
  for (const id of reached) {
    const variable = byId.get(id);
    if (variable !== undefined) for (const alias of aliasesOf(variable)) reached.add(alias);
  }
  const items = variables.items.filter(({ id }) => reached.has(id));
  return items.length === 0 ? styles : { ...styles, variables: { ...variables, items } };
}

/**
 * V157-F2: the path in `tables` of the first style that none of `nodes` names, or of the
 * first variable that neither a binding nor an alias in `tables` names; null without one.
 */
export function unnamedEntry(
  tables: BindingTables,
  nodes: Iterable<NodeV8>,
): readonly (string | number)[] | null {
  const named = namedBy([...nodes].flatMap(refsOf));
  for (const table of STYLE_TABLES) {
    const lone = (tables[table] ?? []).findIndex(({ id }) => !named.styles.has(id));
    if (lone >= 0) return [table, lone];
  }
  const items = tables.variables?.items ?? [];
  const aliased = new Set(items.flatMap(aliasesOf));
  const lone = items.findIndex(({ id }) => !named.variables.has(id) && !aliased.has(id));
  return lone < 0 ? null : ['variables', 'items', lone];
}

/** The style tables of `tables` with the entries `keep` accepts; no empty table. */
function onlyStyles(
  tables: BindingTables,
  keep: (style: Style, index: number, table: StyleTable) => boolean,
): StyleTables {
  const out: Partial<Record<StyleTable, readonly Style[]>> = {};
  for (const table of STYLE_TABLES) {
    const styles: readonly Style[] = tables[table] ?? [];
    const kept = styles.filter((style, index) => keep(style, index, table));
    if (kept.length > 0) out[table] = kept;
  }
  return out as StyleTables;
}

/** What an entry becomes: the ID of one of the document, or the index of its ID to draw. */
type Name = string | number;

/**
 * What each carried entry becomes in the document of a paste. An index is one into the IDs of the
 * added entries in the order they are drawn: `modes`, `styles`, `variables`.
 */
export type TablesPlan = Readonly<{
  /** By carried ID. A mode that the document lacks and does not get is null. */
  names: Readonly<{
    styles: ReadonlyMap<string, Name>;
    variables: ReadonlyMap<string, Name>;
    modes: ReadonlyMap<string, Name | null>;
  }>;
  /** The names of the modes to add. */
  modes: readonly string[];
  /** The styles to add, under their carried IDs. */
  styles: readonly Readonly<{ table: StyleTable; style: Style }>[];
  /** The variables to add, as carried. */
  variables: readonly Variable[];
  /** The active mode of the carried variables. */
  mode: string | undefined;
  /** Every table ID that the fragment writes, which no stand-in ID may be. */
  written: ReadonlySet<string>;
}>;

export const NO_TABLES: TablesPlan = {
  names: { styles: new Map(), variables: new Map(), modes: new Map() },
  modes: [],
  styles: [],
  variables: [],
  mode: undefined,
  written: new Set(),
};

/** What the entries of the `carried` tables that `counted` names become in `document`. */
export function planTables(
  document: DocumentV8,
  carried: BindingTables,
  counted: readonly BindingRef[],
  nodes: Iterable<NodeV8>,
): TablesPlan {
  const named = namedBy(counted);
  const plan = planVariables(document.variables, carried.variables, named.variables);
  const { names, added } = planStyles(document, carried, named.styles);
  const [first, next] = [plan.modes.length, plan.modes.length + added.length];
  const from = (at: number, map: ReadonlyMap<string, Name>) =>
    new Map([...map].map(([id, to]) => [id, typeof to === 'number' ? at + to : to]));
  const written = new Set<string>();
  for (const node of nodes) {
    for (const ref of refsOf(node)) written.add('style' in ref ? ref.style : ref.variable);
    if (isModeHolder(node) && node.variableMode !== undefined) written.add(node.variableMode);
  }
  return {
    names: { styles: from(first, names), variables: from(next, plan.names), modes: plan.partners },
    modes: plan.modes,
    styles: added,
    variables: plan.added,
    mode: carried.variables?.mode,
    written,
  };
}

/**
 * V157-R3: each of the `carried` styles that `counted` holds resolves to the first entry of its
 * table in `document` with its name and an equal value, else to a new one at the end of the table,
 * which the later ones can resolve to as well.
 */
function planStyles(
  document: DocumentV8,
  carried: StyleTables,
  counted: ReadonlySet<string>,
): Readonly<{ names: ReadonlyMap<string, Name>; added: TablesPlan['styles'] }> {
  const names = new Map<string, Name>();
  const added: { table: StyleTable; style: Style }[] = [];
  for (const table of STYLE_TABLES) {
    const held: readonly Style[] = document[table] ?? [];
    for (const style of (carried[table] ?? []) as readonly Style[]) {
      if (!counted.has(style.id)) continue;
      const equal = (other: Style) =>
        other.name === style.name && sameBindingValue(valueOf(other), valueOf(style));
      const found = held.find(equal);
      const again = added.findIndex((entry) => entry.table === table && equal(entry.style));
      names.set(style.id, found?.id ?? (again >= 0 ? again : added.length));
      if (found === undefined && again < 0) added.push({ table, style });
    }
  }
  return { names, added };
}

/**
 * V157-R4 and R5: each mode of the `carried` variables is matched to the first mode of `held` with
 * its name that no earlier one took. Each variable that `counted` holds, or that an added one names
 * by an alias, resolves to the first of `held` with its name, its type and, after aliases, its value
 * in every carried mode, where a mode that `held` lacks shows the values of its active mode; else it
 * is added, and with it every mode that has no match.
 */
function planVariables(
  held: VariableSet | undefined,
  carried: VariableSet | undefined,
  counted: ReadonlySet<string>,
): Readonly<{
  names: ReadonlyMap<string, Name>;
  partners: ReadonlyMap<string, Name | null>;
  modes: readonly string[];
  added: readonly Variable[];
}> {
  if (carried === undefined) return { names: new Map(), partners: new Map(), modes: [], added: [] };
  const matches = new Map<string, string>();
  const taken = new Set<string>();
  for (const { id, name } of carried.modes) {
    const match = held?.modes.find((mode) => mode.name === name && !taken.has(mode.id));
    if (match === undefined) continue;
    matches.set(id, match.id);
    taken.add(match.id);
  }
  const equalTo = (variable: Variable) => (own: Variable) =>
    own.name === variable.name &&
    own.type === variable.type &&
    carried.modes.every(({ id }) =>
      sameBindingValue(
        resolvedVariableValue({ variables: held! }, own.id, matches.get(id) ?? held!.mode)!,
        resolvedVariableValue({ variables: carried }, variable.id, id)!,
      ),
    );
  const byId = new Map(carried.items.map((item) => [item.id, item]));
  const names = new Map<string, Name>();
  const missing = new Set<string>();
  // A variable added during the walk is visited by it.
  const reached = new Set(counted);
  for (const id of reached) {
    const variable = byId.get(id);
    if (variable === undefined) continue;
    const found = held?.items.find(equalTo(variable));
    if (found !== undefined) names.set(id, found.id);
    else {
      missing.add(id);
      for (const alias of aliasesOf(variable)) reached.add(alias);
    }
  }
  const added = carried.items.filter(({ id }) => missing.has(id));
  added.forEach(({ id }, at) => names.set(id, at));
  const lacking = carried.modes.filter(({ id }) => !matches.has(id));
  const modes = added.length === 0 ? [] : lacking.map(({ name }) => name);
  const partners = new Map<string, Name | null>(matches);
  lacking.forEach(({ id }, at) => partners.set(id, added.length === 0 ? null : at));
  return { names, partners, modes, added };
}

/** How many IDs the entries that `plan` adds take. */
const addedCount = ({ modes, styles, variables }: TablesPlan): number =>
  modes.length + styles.length + variables.length;

/**
 * IDs for the entries a plan adds until theirs are drawn: none is an ID of the tables of `document`,
 * written by the fragment or in `more`.
 */
export function standInIds(
  document: DocumentV8,
  plan: TablesPlan,
  more: readonly string[] = [],
): string[] {
  const taken = new Set([...tableIds(document), ...plan.written, ...more]);
  const ids: string[] = [];
  for (let n = 1; ids.length < addedCount(plan); n += 1) {
    const id = `pending-entry-${n}`;
    if (!taken.has(id)) ids.push(id);
  }
  return ids;
}

/** Adds the entries of `plan` to the tables of `draft`, under `ids`. */
export function addEntries(draft: Draft, plan: TablesPlan, ids: readonly string[]): void {
  if (addedCount(plan) === 0) return;
  const tables: Partial<Record<StyleTable, readonly Style[]>> = {};
  for (const table of STYLE_TABLES) {
    const styles = plan.styles.flatMap((entry, at) =>
      entry.table === table ? [{ ...entry.style, id: ids[plan.modes.length + at]! }] : [],
    );
    if (styles.length > 0) tables[table] = [...(draft.tables[table] ?? []), ...styles];
  }
  const variables = withVariables(draft.tables.variables, plan, ids);
  draft.setTables({
    ...draft.tables,
    ...(tables as StyleTables),
    ...(variables === undefined ? {} : { variables }),
  });
}

/**
 * V157-R5: the set `held` with the modes and variables that `plan` adds. In an added mode the
 * variables of `held` have their stored value of its active mode; an added variable has the carried
 * one of the mode's partner, and in a mode without a partner that of the carried active mode.
 */
function withVariables(
  held: VariableSet | undefined,
  plan: TablesPlan,
  ids: readonly string[],
): VariableSet | undefined {
  if (plan.variables.length === 0) return held;
  const idOf = (name: Name) => (typeof name === 'number' ? ids[name]! : name);
  const added = plan.modes.map((name, at) => ({ id: ids[at]!, name }));
  const modes = [...(held?.modes ?? []), ...added];
  const own = (held?.items ?? []).map((item) => {
    if (added.length === 0) return item;
    const value = storedOf(item)[held!.mode]!;
    const more = Object.fromEntries(added.map(({ id }) => [id, value]));
    return { ...item, values: { ...item.values, ...more } } as Variable;
  });
  // Every mode has a partner here, since a variable is added.
  const partners = new Map([...plan.names.modes].map(([from, to]) => [idOf(to!), from]));
  const first = plan.modes.length + plan.styles.length;
  const brought = plan.variables.map((variable, at) => {
    const values = modes.map(({ id }) => {
      const value = storedOf(variable)[partners.get(id) ?? plan.mode!]!;
      const alias = isVariableAlias(value) ? plan.names.variables.get(value.alias)! : null;
      return [id, alias === null ? value : { alias: idOf(alias) }] as const;
    });
    return { ...variable, id: ids[first + at]!, values: Object.fromEntries(values) } as Variable;
  });
  const mode = held?.mode ?? idOf(plan.names.modes.get(plan.mode!)!);
  return { modes, mode, items: [...own, ...brought] };
}

/**
 * V157-R6: what a reference and a mode of the fragment are called in the document, with `ids` for
 * the added entries; undefined for a mode that the document does not get.
 */
export function entryNames({ names }: TablesPlan, ids: readonly string[]) {
  const idOf = (name: Name | undefined, own: string) =>
    typeof name === 'number' ? ids[name]! : (name ?? own);
  return {
    refOf: (ref: BindingRef): BindingRef =>
      'style' in ref
        ? { style: idOf(names.styles.get(ref.style), ref.style) }
        : { variable: idOf(names.variables.get(ref.variable), ref.variable) },
    modeOf: (mode: string): string | undefined => {
      const name = names.modes.get(mode);
      return name === null ? undefined : idOf(name, mode);
    },
  };
}

/** V157-R6: the nodes `written` of `draft` name what the plan resolved their references to. */
export function renameEntries(
  draft: Draft,
  plan: TablesPlan,
  ids: readonly string[],
  written: readonly string[],
): void {
  const { styles, variables, modes } = plan.names;
  if (styles.size + variables.size + modes.size === 0) return;
  const { refOf, modeOf } = entryNames(plan, ids);
  draft.renameEntries(written, refOf, modeOf);
}

/**
 * V157-R6: the finished `document` of `draft` without the styles the command added that no node it
 * wrote names.
 */
export function withoutUnusedStyles(
  document: DocumentV8 | Failure,
  draft: Draft,
): DocumentV8 | Failure {
  if ('ok' in document) return document;
  const before = (table: StyleTable) => draft.base[table]?.length ?? 0;
  if (STYLE_TABLES.every((table) => (document[table]?.length ?? 0) <= before(table))) {
    return document;
  }
  const used = new Set<string>();
  for (const id of draft.touched) {
    if (!Object.hasOwn(document.nodes, id)) continue;
    for (const style of namedBy(refsOf(document.nodes[id]!)).styles) used.add(style);
  }
  const { variables } = document;
  const kept = onlyStyles(
    document,
    (style, index, table) => index < before(table) || used.has(style.id),
  );
  return draft.withTables({ ...kept, ...(variables === undefined ? {} : { variables }) });
}

/** The first table of `document` that holds too many entries (V157-R6), as a path, or null. */
function fullTable({ variables, ...document }: DocumentV8): string | null {
  const full = STYLE_TABLES.find((table) => (document[table]?.length ?? 0) > LIMITS[table]);
  if (full !== undefined) return `/tables/${full}`;
  if ((variables?.items.length ?? 0) > MAX_VARIABLES) return '/tables/variables';
  return (variables?.modes.length ?? 0) > MAX_VARIABLE_MODES ? '/tables/variables/modes' : null;
}

/**
 * Draws the IDs of a paste whose trial left `trial` (V157-R6): those of its `count` nodes, then
 * those of the added modes, styles and variables; a style that the trial left out gets a stand-in.
 * Before that, `editor.table-limit` at the first table that holds too many entries.
 */
export function drawPasteIds(
  document: DocumentV8,
  source: IdSource,
  count: number,
  plan: TablesPlan,
  standIns: readonly string[],
  trial: DocumentV8,
): Readonly<{ nodes: readonly string[]; entries: readonly string[] }> | Failure {
  const full = fullTable(trial);
  if (full !== null) return fail('editor.table-limit', full);
  const held = new Set(tableIds(trial));
  const kept = standIns.map((id) => held.has(id));
  const drawn = drawIds(document, source, count + kept.filter(Boolean).length);
  if (drawn === null) return fail('editor.duplicate-id');
  const spare = standInIds(document, plan, drawn);
  let next = count;
  return {
    nodes: drawn.slice(0, count),
    entries: kept.map((used, at) => (used ? drawn[next++]! : spare[at]!)),
  };
}
