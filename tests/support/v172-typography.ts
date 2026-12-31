import {
  overridePath,
  splitOverridePath,
  type DocumentV8,
  type InstanceNodeV8,
  type NamedTextStyle,
  type NodeV8,
  type OverrideTypography,
  type TextNodeV8,
  type TextRun,
} from '@vector-studio/model';
import { layerAt, layerRuns, nodesOf } from '../../packages/editor-core/src/override-paths.js';
import { type Expansion } from '../../packages/editor-core/src/expansion.js';
import { instance, raw, symbol, valid } from './v147-numbers.js';
import { box, text, type Loose } from './v78-layout-documents.js';

// V-172 (docs/plans/viz-v172-instance-text-style-overrides-contract.md): documents whose instances
// hold a `typography`, and the oracle of X4, which gives every place of a component a component of
// its own and writes there what X1 says. The words beneath the records are read by the
// product from the document without any; the fold of the records is written out here.

type Loosely = Record<string, unknown>;

export const HEAD: NamedTextStyle = {
  id: 'head',
  name: 'Head',
  family: 'Lora',
  size: 30,
  weight: 700,
  italic: true,
  letterSpacing: 0.1,
  lineHeight: 1.5,
};
export const TALL: NamedTextStyle = {
  id: 'tall',
  name: 'Tall',
  family: 'Inter',
  size: 14,
  letterSpacing: 0,
  lineHeight: 1.2,
  lineHeightPx: 24,
};

/** The record that binds a text to `style` (S2). */
export function boundTo(style: NamedTextStyle): OverrideTypography {
  const { id, family, size, weight = 400, italic = false, letterSpacing, lineHeight } = style;
  const { lineHeightPx } = style;
  return {
    ...{ style: id, family, size, weight, italic, letterSpacing, lineHeight },
    ...(lineHeightPx === undefined ? {} : { lineHeightPx }),
  };
}

/** `record` without its style. */
export const freed = ({ style: _style, ...values }: OverrideTypography): OverrideTypography => (
  void _style,
  values
);

export const grey = { r: 0.5, g: 0.5, b: 0.5, a: 1 };
export const run = (words: string, more: Partial<TextRun> = {}): TextRun => ({
  ...{ text: words, family: 'Inter', size: 20, color: grey },
  ...more,
});

/** The fields of a text of `words` that is bound to `style`. */
export function inStyle(style: NamedTextStyle, words = 'Label') {
  const { id, name: _name, family, size, weight, italic, ...fields } = style;
  void _name;
  const traits = {
    ...(weight === undefined ? {} : { weight }),
    ...(italic === true ? { italic } : {}),
  };
  return {
    ...{ runs: [run(words, { family, size, ...traits })], ...fields },
    bindings: { textStyle: { style: id } },
  };
}

/** The keys of `overrides` with a record each. */
export const records = (of: Record<string, object>) => ({
  overrides: Object.fromEntries(
    Object.entries(of).map(([key, typography]) => [key, { typography }]),
  ),
});

/** A button with a label and a dot, and an instance `one` of it with `more`. */
export const button = (more: object = {}, label: Loosely = {}): Loose[] => [
  symbol('button', box(0, 0, 100, 40), ['label']),
  text('label', 'button', box(10, 10, 50, 20), 'Label', label),
  instance('one', 'p1', 'button', box(0, 100, 100, 40), more),
];

export const document = (
  nodes: readonly Loose[],
  textStyles: readonly NamedTextStyle[] = [],
  variables: object | null = null,
) => ({ ...raw(nodes, variables), ...(textStyles.length === 0 ? {} : { textStyles }) });

export const loaded = (...of: Parameters<typeof document>): DocumentV8 =>
  valid(JSON.parse(JSON.stringify(document(...of))));

const suffix = '@';
/** The ID of the component's own node that `id`, one of a copy, stands for. */
export const plainId = (id: string): string => id.split(suffix)[0]!;

/** `record` as X1 reads it, written out key by key. */
function applied(node: TextNodeV8, record: OverrideTypography): TextNodeV8 {
  const next: Loosely = { ...node };
  const runs: TextRun[] = [];
  for (const old of node.runs) {
    const one: Loosely = { ...old };
    if (record.family !== undefined) one.family = record.family;
    if (record.size !== undefined) one.size = record.size;
    if (record.weight !== undefined) one.weight = record.weight;
    if (record.italic !== undefined) one.italic = record.italic;
    if (record.letterSpacing !== undefined) delete one.letterSpacing;
    if (one.weight === 400) delete one.weight;
    if (one.italic === false) delete one.italic;
    const style = (of: Loosely) =>
      JSON.stringify(Object.entries({ ...of, text: '' }).sort(([a], [b]) => (a < b ? -1 : 1)));
    const last = runs.at(-1);
    if (last !== undefined && style(last) === style(one)) {
      runs[runs.length - 1] = { ...last, text: last.text + (one.text as string) };
    } else runs.push(one as unknown as TextRun);
  }
  next.runs = runs;
  if (record.letterSpacing !== undefined) next.letterSpacing = record.letterSpacing;
  if (record.lineHeight !== undefined) {
    next.lineHeight = record.lineHeight;
    delete next.lineHeightPx;
  }
  if (record.lineHeightPx !== undefined) next.lineHeightPx = record.lineHeightPx;
  return next as unknown as TextNodeV8;
}

const withoutRecords = (node: InstanceNodeV8): InstanceNodeV8 => {
  const { overrides, ...rest } = node;
  const kept = Object.entries(overrides ?? {}).flatMap(([key, override]) => {
    const { typography: _typography, ...fields } = override;
    void _typography;
    return Object.keys(fields).length === 0 ? [] : [[key, fields] as const];
  });
  return kept.length === 0 ? rest : { ...rest, overrides: Object.fromEntries(kept) };
};

/** `document` without any record: what it showed before V-172. */
export const stripped = (of: DocumentV8): DocumentV8 =>
  valid({
    ...of,
    nodes: Object.fromEntries(
      Object.entries(of.nodes).map(([id, node]) => [
        id,
        node.type === 'instance' ? withoutRecords(node) : node,
      ]),
    ),
  });

/**
 * X4: `document` with no record, in which instance `id` of a page shows what X1 says. A component
 * that a swap shows must be named by an override, not by a property.
 */
export function oracle(from: DocumentV8, id: string): DocumentV8 {
  const base = stripped(from);
  const nodes: Record<string, Loosely> = { ...base.nodes };
  const pages = base.pages.map((page) => ({ ...page, children: [...page.children] }));
  const original = base.nodes[id] as InstanceNodeV8;
  const words: Record<string, readonly TextRun[]> = {};
  const read = nodesOf(base);
  let count = 0;
  /** What the holders on the way store under the key from each to the layer, outermost first. */
  const recordsAt = (path: readonly string[]): OverrideTypography[] =>
    path.flatMap((_, at) => {
      const holder = from.nodes[at === 0 ? id : path[at - 1]!] as InstanceNodeV8;
      const found = holder.overrides?.[overridePath(path.slice(at))]?.typography;
      return found === undefined ? [] : [found];
    });
  /** The symbol that the instance at `path` shows, and which holder says so. */
  const shownAt = (path: readonly string[]) => {
    for (let at = 0; at < path.length; at += 1) {
      const holder = base.nodes[at === 0 ? id : path[at - 1]!] as InstanceNodeV8;
      const key = overridePath(path.slice(at));
      const of = holder.overrides?.[key]?.symbol;
      if (of !== undefined) return { of, at, key };
    }
    return { of: (base.nodes[path.at(-1) ?? id] as InstanceNodeV8).symbol, at: -1, key: '' };
  };
  type Place = { name: string; symbol: string; ids: Map<string, string> };
  const copies: Place[] = [];
  /** Copies the component shown at `path`; `holders` are the copies of the instances above it. */
  const place = (path: readonly string[], holders: readonly string[]): string => {
    const { of } = shownAt(path);
    const name = (key: string) => `${key}${suffix}${tag}`;
    const tag = (count += 1);
    copies.push({ name: name(of), symbol: of, ids: new Map() });
    const { ids } = copies.at(-1)!;
    const walk = (key: string, parent: string) => {
      const node = base.nodes[key]!;
      const own: Loosely = { ...node, id: name(key), parent };
      ids.set(key, name(key));
      nodes[name(key)] = own;
      if ('children' in node) own.children = node.children.map(name);
      if ('children' in node) for (const child of node.children) walk(child, name(key));
      const at = [...path, key];
      if (node.type === 'instance') {
        const inner = place(at, [...holders, name(key)]);
        const from = shownAt(at);
        if (from.at < 0) own.symbol = inner;
        else swaps.push({ holder: [id, ...holders][from.at]!, key: from.key, symbol: inner });
      }
      if (node.type !== 'text') return;
      const found = recordsAt(at);
      if (found.length === 0) return;
      const layer = layerAt(read, original, at)!;
      let shown = { ...node, runs: layerRuns(layer)! } as TextNodeV8;
      for (const record of found.reverse()) shown = applied(shown, record);
      words[overridePath(at)] = shown.runs;
      own.letterSpacing = shown.letterSpacing;
      own.lineHeight = shown.lineHeight;
      delete own.lineHeightPx;
      if (shown.lineHeightPx !== undefined) own.lineHeightPx = shown.lineHeightPx;
      const { textStyle: _style, ...bindings } = node.bindings ?? {};
      void _style;
      if (found.some(({ size }) => size !== undefined)) delete bindings.fontSize;
      delete own.bindings;
      if (Object.keys(bindings).length > 0) own.bindings = bindings;
    };
    const { parent } = base.nodes[of]!;
    // A variant leaves its set, whose properties go with it.
    const set = base.nodes[parent] as (NodeV8 & { properties?: unknown }) | undefined;
    const page = pages.find(({ id: own }) => own === (set?.parent ?? parent))!;
    walk(of, page.id);
    delete nodes[name(of)]!.variant;
    if (set?.properties !== undefined) nodes[name(of)]!.properties = set.properties;
    page.children.push(name(of));
    return name(of);
  };
  const swaps: { holder: string; key: string; symbol: string }[] = [];
  const root = place([], []);
  nodes[id] = { ...original, symbol: root };
  const texts = original.textOverrides;
  nodes[id].textOverrides = {
    ...texts,
    ...Object.fromEntries(Object.entries(words).map(([key, runs]) => [key, { runs }])),
  };
  for (const { holder, key, symbol: of } of swaps) {
    const own = nodes[holder]!.overrides as Record<string, object>;
    nodes[holder]!.overrides = { ...own, [key]: { ...own[key], symbol: of } };
  }
  // Every key is written with the IDs of the copies it goes through.
  const rename = (holder: string, path: readonly string[]) => {
    const node = nodes[holder]!;
    const renamed = (record: Record<string, object>) =>
      Object.fromEntries(
        Object.entries(record).map(([key, value]) => {
          const ids = splitOverridePath(key);
          const names = ids.map((one, at) => nameAt([...path, ...ids.slice(0, at)], one));
          return [overridePath(names), value];
        }),
      );
    node.textOverrides = renamed(node.textOverrides as Record<string, object>);
    if (node.overrides !== undefined) {
      node.overrides = renamed(node.overrides as Record<string, object>);
    }
  };
  /** The copy of node `key` of the component shown at `path`; copies are made in pre-order. */
  const places = new Map<string, Place>();
  {
    let at = 0;
    const visit = (path: readonly string[]) => {
      const own = copies[at++]!;
      places.set(path.join('/'), own);
      for (const key of own.ids.keys()) {
        if (base.nodes[key]!.type === 'instance') visit([...path, key]);
      }
    };
    visit([]);
  }
  const nameAt = (path: readonly string[], key: string): string =>
    places.get(path.join('/'))?.ids.get(key) ?? key;
  rename(id, []);
  for (const [path, { ids }] of places) {
    const at = path === '' ? [] : path.split('/');
    for (const [key, own] of ids) {
      if (base.nodes[key]!.type === 'instance') rename(own, [...at, key]);
    }
  }
  return valid(JSON.parse(JSON.stringify({ ...base, pages, nodes })));
}

/** The nodes of an expansion with the IDs of the components' own, without what X4 leaves out. */
export function nodesShown(expansion: Expansion): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const visit = ({ children, nodes, nested, size }: Expansion, above: string) => {
    out[`${above}(content)`] = { children: children.map(plainId), size };
    for (const node of nodes.values()) {
      const { bindings, overrides, textOverrides, symbol: of, ...rest } = node as Loosely & NodeV8;
      void [bindings, overrides, textOverrides];
      const key = above + plainId(node.id);
      out[key] = {
        ...rest,
        id: plainId(node.id),
        parent: plainId(node.parent),
        ...('children' in node ? { children: node.children.map(plainId) } : {}),
        ...(of === undefined ? {} : { symbol: plainId(of as string) }),
      };
      const inner = nested.get(node.id);
      if (inner !== undefined) visit(inner, `${key}/`);
    }
  };
  visit(expansion, '');
  return out;
}
