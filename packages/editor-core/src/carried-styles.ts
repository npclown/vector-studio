import {
  MAX_COLOR_STYLES,
  MAX_EFFECT_STYLES,
  MAX_GRID_STYLES,
  MAX_TEXT_STYLES,
  sameBindingValue,
  tableIds,
  type BindingKey,
  type BindingRef,
  type BindingTables,
  type BindingValue,
  type ColorStyle,
  type DocumentV8,
  type EffectStyle,
  type GridStyle,
  type NamedTextStyle,
  type NodeV8,
} from '@vector-studio/model';
import { fail, type Draft, type Failure } from './draft.js';
import { drawIds } from './edit-support.js';
import type { IdSource } from './types.js';

// The styles that copied layers use, on their way into another document (V-157 contract,
// docs/plans/viz-v157-paste-styles-across-files-contract.md): what a copy writes (F1), which entry
// of the target each one resolves to (R3), and what a paste adds and draws (R6).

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

type Bindings = Readonly<Partial<Record<BindingKey, BindingRef>>>;

/** The IDs of the styles that `bindings` name. */
export function styleRefs(bindings: Bindings | undefined): string[] {
  return Object.values(bindings ?? {}).flatMap((ref) => ('style' in ref ? [ref.style] : []));
}

/** V157-F1: the entries of the style tables that a binding of `nodes` names; no empty table. */
export function usedStyles(tables: BindingTables, nodes: Iterable<NodeV8>): StyleTables {
  const named = new Set<string>();
  for (const { bindings } of nodes) for (const id of styleRefs(bindings)) named.add(id);
  return onlyStyles(tables, ({ id }) => named.has(id));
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

/** What each carried style becomes in the document of a paste. */
export type StylePlan = Readonly<{
  /** By carried ID: the entry of the document, or the index in `added`. */
  names: ReadonlyMap<string, string | number>;
  /** The entries to add, under their carried IDs, in the order their IDs are drawn. */
  added: readonly Readonly<{ table: StyleTable; style: Style }>[];
  /** Every style ID that the fragment writes, which no stand-in ID may be. */
  written: ReadonlySet<string>;
}>;

export const NO_STYLES: StylePlan = { names: new Map(), added: [], written: new Set() };

/**
 * V157-R3: each of the `carried` styles that `counted` holds resolves to the first entry of its
 * table in `document` with its name and an equal value, else to a new one at the end of the table,
 * which the later ones can resolve to as well.
 */
export function planStyles(
  document: DocumentV8,
  carried: StyleTables,
  counted: ReadonlySet<string>,
): StylePlan {
  const names = new Map<string, string | number>();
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
  return { names, added, written: counted };
}

/**
 * IDs for the entries a plan adds until theirs are drawn: none is an ID of the tables of `document`,
 * written by the fragment or in `more`.
 */
export function standInIds(
  document: DocumentV8,
  { added, written }: StylePlan,
  more: readonly string[] = [],
): string[] {
  const taken = new Set([...tableIds(document), ...written, ...more]);
  const ids: string[] = [];
  for (let n = 1; ids.length < added.length; n += 1) {
    const id = `pending-style-${n}`;
    if (!taken.has(id)) ids.push(id);
  }
  return ids;
}

/** Adds the entries of `plan` to the tables of `draft`, under `ids`. */
export function addStyles(draft: Draft, { added }: StylePlan, ids: readonly string[]): void {
  if (added.length === 0) return;
  const tables: Partial<Record<StyleTable, readonly Style[]>> = {};
  for (const table of STYLE_TABLES) {
    const styles = added.flatMap((entry, at) =>
      entry.table === table ? [{ ...entry.style, id: ids[at]! }] : [],
    );
    if (styles.length > 0) tables[table] = [...(draft.tables[table] ?? []), ...styles];
  }
  draft.setTables({ ...draft.tables, ...(tables as StyleTables) });
}

/** V157-R6: the nodes `written` of `draft`, whose bindings name what the plan resolved them to. */
export function renameStyles(
  draft: Draft,
  { names }: StylePlan,
  ids: readonly string[],
  written: readonly string[],
): void {
  if (names.size === 0) return;
  draft.renameStyles(written, (style) => {
    const to = names.get(style);
    return typeof to === 'number' ? ids[to]! : to;
  });
}

/**
 * V157-R6: the finished `document` of `draft` without the styles the command added that no node it
 * wrote is bound to.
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
    for (const style of styleRefs(document.nodes[id]!.bindings)) used.add(style);
  }
  const { variables } = document;
  const kept = onlyStyles(
    document,
    (style, index, table) => index < before(table) || used.has(style.id),
  );
  return draft.withTables({ ...kept, ...(variables === undefined ? {} : { variables }) });
}

/**
 * Draws the IDs of a paste whose trial left `trial` (V157-R6): those of its `count` nodes, then
 * those of the added styles the trial kept; one that it left out gets a stand-in. Before that,
 * `editor.table-limit` at the first table that holds too many styles.
 */
export function drawPasteIds(
  document: DocumentV8,
  source: IdSource,
  count: number,
  plan: StylePlan,
  standIns: readonly string[],
  trial: DocumentV8,
): Readonly<{ nodes: readonly string[]; styles: readonly string[] }> | Failure {
  for (const table of STYLE_TABLES) {
    if ((trial[table]?.length ?? 0) > LIMITS[table]) {
      return fail('editor.table-limit', `/tables/${table}`);
    }
  }
  const held = new Set(tableIds(trial));
  const kept = standIns.map((id) => held.has(id));
  const drawn = drawIds(document, source, count + kept.filter(Boolean).length);
  if (drawn === null) return fail('editor.duplicate-id');
  const spare = standInIds(document, plan, drawn);
  let next = count;
  return {
    nodes: drawn.slice(0, count),
    styles: kept.map((used, at) => (used ? drawn[next++]! : spare[at]!)),
  };
}
