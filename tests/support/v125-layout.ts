import { readFileSync } from 'node:fs';
import path from 'node:path';
import type {
  AutoLayout,
  AxisSizing,
  DocumentV8,
  InstanceNodeV8,
  LayoutLimits,
  LayoutSizing,
  NodeV8,
  SymbolNodeV8,
} from '@vector-studio/model';
import { anchoredResize, autoLayoutOf } from '../../packages/editor-core/src/auto-layout.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { mirrorSymbolChild } from '../../packages/editor-core/src/resize.js';
import { isContainer } from '../../packages/editor-core/src/tree.js';
import {
  expansionOf,
  loaded,
  measure,
  probe,
  readsText,
  runsOf,
  withNodes,
  type Change,
} from './v124-layout.js';

// V-125 (docs/plans/viz-v125-layout-components-contract.md, section 11): the components of
// `tests/fixtures/v125/sources.json`, instances of them in boxes of any size, and the oracle: a
// frame with the component's children and auto layout, in the instance's box or, where the instance
// hugs, as large as its content.

export const SOURCES = loaded(
  JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, '../fixtures/v125/sources.json'), 'utf8'),
  ),
);

/** The box and the flips of an instance; an absent size is the component's. */
export type Box = Readonly<{
  width?: number;
  height?: number;
  rotation?: number;
  flipX?: true;
  flipY?: true;
  layoutSizing?: LayoutSizing;
}>;

/** An instance `probe` of `source` with `changes` in that box. */
export function boxed(
  document: DocumentV8,
  source: string,
  changes: readonly Change[],
  { width, height, rotation = 0, layoutSizing, ...flips }: Box = {},
): InstanceNodeV8 {
  const node = probe(document, source, changes, flips);
  const frame = {
    ...node.frame,
    width: width ?? node.frame.width,
    height: height ?? node.frame.height,
  };
  return { ...node, frame, rotation, ...(layoutSizing === undefined ? {} : { layoutSizing }) };
}

/** `document` with that instance, as a load reads it. */
export const withBox = (
  document: DocumentV8,
  source: string,
  changes: readonly Change[] = [],
  place: Box = {},
): DocumentV8 => loaded(withNodes(document, { probe: boxed(document, source, changes, place) }));

type Sized = Readonly<{ width: number; height: number }>;
type LaidOut = SymbolNodeV8 & Readonly<{ autoLayout: AutoLayout }>;

/** The component `instance` shows where it has auto layout, else null. */
function laidOut(document: DocumentV8, instance: InstanceNodeV8): LaidOut | null {
  const source = document.nodes[instance.symbol];
  return source?.type === 'symbol' && source.autoLayout !== undefined ? (source as LaidOut) : null;
}

/** The axes on which `instance` hugs in effect (V125-H1). */
export function hugsOf(document: DocumentV8, instance: InstanceNodeV8): readonly boolean[] {
  const given = laidOut(document, instance)?.layoutSizing;
  const own = instance.layoutSizing;
  return [
    given?.horizontal === 'hug' && own?.horizontal === 'hug',
    given?.vertical === 'hug' && own?.vertical === 'hug',
  ];
}

export const sized = (h: AxisSizing, v: AxisSizing): LayoutSizing => ({
  horizontal: h,
  vertical: v,
});
const fixedHug = (own: AxisSizing): AxisSizing => (own === 'hug' ? 'fixed' : own);

/** The nested instance `node` as an instance that swaps it to `symbol` shows it (V125-H9). */
function swappedTo(document: DocumentV8, node: InstanceNodeV8, symbol: string): InstanceNodeV8 {
  if (symbol === node.symbol) return node;
  const from = document.nodes[node.symbol]!.frame;
  const [hugsWidth, hugsHeight] = hugsOf(document, node);
  const unresized =
    (hugsWidth || node.frame.width === from.width) &&
    (hugsHeight || node.frame.height === from.height);
  if (!unresized) return { ...node, symbol };
  const { width, height } = document.nodes[symbol]!.frame;
  const frame = { ...node.frame, width, height };
  const { horizontal: h, vertical: v } = node.layoutSizing ?? sized('fixed', 'fixed');
  const all = { ...node, symbol, layoutSizing: sized('hug', 'hug') };
  const [gainsWidth, gainsHeight] = hugsOf(document, all);
  const layoutSizing = sized(
    h === 'fixed' && gainsWidth ? 'hug' : h,
    v === 'fixed' && gainsHeight ? 'hug' : v,
  );
  return { ...node, symbol, frame, layoutSizing };
}

const of = (changes: readonly Change[], id: string) =>
  changes.filter(({ at }) => at.length === 1 && at[0] === id);
const below = (changes: readonly Change[], id: string): Change[] =>
  changes
    .filter(({ at }) => at.length > 1 && at[0] === id)
    .map((change) => ({ ...change, at: change.at.slice(1) }));

/** The nested instance `node` with what `changes` of the instance around it set on it. */
function copyShown(
  document: DocumentV8,
  node: InstanceNodeV8,
  changes: readonly Change[],
): InstanceNodeV8 {
  let shown = node;
  for (const { visible, symbol } of of(changes, node.id)) {
    if (visible !== undefined) shown = { ...shown, visible };
    if (symbol !== undefined) shown = swappedTo(document, shown, symbol);
  }
  return shown;
}

/** The nested instances of a component that stand as frames in an equal frame, by their IDs. */
type Level = Readonly<{
  /** The frame of the level in the edited document. */
  frame: string;
  layers: ReadonlyMap<string, InstanceNodeV8 | null>;
  levels: ReadonlyMap<string, Level>;
}>;

/**
 * The equal frame of an instance of a component with auto layout (section 11): the component's
 * children in a frame with its auto layout, a nested instance of such a component a frame in it.
 * One edit writes the box of X1 and the changes and lays everything out.
 */
function equalFrame(
  document: DocumentV8,
  instance: InstanceNodeV8,
  changes: readonly Change[],
): Readonly<{ nodes: DocumentV8['nodes']; level: Level }> {
  const base: Record<string, NodeV8> = {};
  const writes: NodeV8[] = [];
  const texts: (readonly [id: string, text: string])[] = [];
  // Another gap before the edit makes every frame lay out.
  const other = (layout: AutoLayout): AutoLayout => ({ ...layout, gap: layout.gap + 1 });
  const add = (
    copy: InstanceNodeV8,
    own: readonly Change[],
    id: string,
    parent: string,
    above: string,
  ): Level => {
    const symbol = laidOut(document, copy)!;
    const layers = new Map<string, InstanceNodeV8 | null>();
    const levels = new Map<string, Level>();
    const visit = (key: string, up: string): string => {
      const { propertyRefs: _refs, ...stored } = document.nodes[key] as NodeV8 & {
        propertyRefs?: unknown;
      };
      void _refs;
      const at = above + key;
      if (stored.type === 'instance') {
        const shown = copyShown(document, stored, own);
        layers.set(key, shown);
        if (laidOut(document, shown) !== null) {
          levels.set(key, add(shown, below(own, key), at, up, `${at}/`));
        } else {
          base[at] = { ...stored, id: at, parent: up };
          writes.push({ ...shown, id: at, parent: up });
        }
        return at;
      }
      layers.set(key, null);
      const node = {
        ...stored,
        id: at,
        parent: up,
        ...(isContainer(stored) ? { children: stored.children.map((c) => visit(c, at)) } : {}),
      } as NodeV8;
      const layout = autoLayoutOf(stored);
      base[at] = layout === null ? node : ({ ...node, autoLayout: other(layout) } as NodeV8);
      const change = of(own, key);
      const visible = change.find((entry) => entry.visible !== undefined)?.visible;
      if (visible !== undefined || layout !== null) {
        writes.push({ ...node, visible: visible ?? node.visible });
      }
      for (const { text } of change) if (text !== undefined) texts.push([at, text]);
      return at;
    };
    const children = symbol.children.map((key) => visit(key, id));
    const { frame, rotation, visible, constraints, layoutPosition, layoutLimits } = copy;
    const { horizontal: h, vertical: v } = copy.layoutSizing ?? sized('fixed', 'fixed');
    const [width, height] = hugsOf(document, copy);
    // Its place is the instance's; the rest of the box is X1's.
    const {
      variant: _variant,
      properties: _properties,
      layoutSizing: _sizing,
      layoutLimits: given = {},
      layoutPosition: _position,
      ...rest
    } = symbol as SymbolNodeV8 & { variant?: unknown; properties?: unknown };
    void [_variant, _properties, _sizing, _position];
    const placed = {
      ...rest,
      id,
      parent,
      type: 'frame',
      children,
      rotation,
      visible,
      constraints,
      ...(layoutPosition === undefined ? {} : { layoutPosition }),
    };
    const { minWidth, maxWidth } = width ? given : (layoutLimits ?? {});
    const { minHeight, maxHeight } = height ? given : (layoutLimits ?? {});
    const limits = Object.fromEntries(
      Object.entries({ minWidth, maxWidth, minHeight, maxHeight }).filter(([, at]) => at),
    ) as LayoutLimits;
    const held = (size: number, min = 0, max = Infinity) => Math.max(min, Math.min(max, size));
    const [top, right, bottom, left] = symbol.autoLayout.padding;
    base[id] = {
      ...placed,
      // Elsewhere before the edit, so that a group around it refits.
      frame: { x: frame.x + 1, y: frame.y, width: symbol.frame.width, height: symbol.frame.height },
      autoLayout: other(symbol.autoLayout),
    } as unknown as NodeV8;
    writes.push({
      ...placed,
      frame: anchoredResize(
        frame,
        rotation,
        width ? held(left + right, minWidth, maxWidth) : frame.width,
        height ? held(top + bottom, minHeight, maxHeight) : frame.height,
      ),
      layoutSizing: sized(width ? 'hug' : fixedHug(h), height ? 'hug' : fixedHug(v)),
      layoutLimits: limits,
    } as unknown as NodeV8);
    return { frame: id, layers, levels };
  };
  const { layoutLimits: _limits, layoutPosition: _position, ...bare } = instance;
  void [_limits, _position];
  const root = { ...bare, frame: { ...instance.frame, x: 0, y: 0 }, rotation: 0, visible: true };
  const level = add(root, changes, 'equal', document.pages[0]!.id, '');
  const [page, ...pages] = document.pages;
  const draft = new Draft({
    ...document,
    pages: [{ ...page!, children: [...page!.children, 'equal'] }, ...pages],
    nodes: { ...document.nodes, ...base },
  });
  for (const node of writes) draft.set(node);
  for (const [id, text] of texts) {
    draft.set({ ...draft.node(id)!, runs: runsOf(text) } as NodeV8);
    if (readsText((key) => draft.node(key), id)) draft.markTextRefit(id);
  }
  const result = draft.finish(() => null, { refit: true, layout: measure });
  if ('ok' in result) throw new Error(`oracle: ${result.code} ${result.path}`);
  return { nodes: result.nodes, level };
}

/** The size of the laid-out content of `instance` with `changes`, by the equal frame. */
export function oracleSize(
  document: DocumentV8,
  instance: InstanceNodeV8,
  changes: readonly Change[],
): Sized {
  const { width, height } = equalFrame(document, instance, changes).nodes.equal!.frame;
  return { width, height };
}

/** The nodes of a plain component's instance with `changes`: the map of M7-X1, after V125-X4. */
function plainLevel(
  document: DocumentV8,
  instance: InstanceNodeV8,
  changes: readonly Change[],
): readonly NodeV8[] {
  const { textOverrides: _texts, overrides: _overrides, properties: _values, ...bare } = instance;
  void [_texts, _overrides, _values];
  const placed = { ...bare, id: 'probe', parent: 'page-1', textOverrides: {} };
  const draft = new Draft(withNodes(document, { probe: placed }));
  for (const id of new Set(changes.map(({ at }) => at[0]!))) {
    const node = document.nodes[id]!;
    if (node.type !== 'instance') {
      const visible = of(changes, id).find((entry) => entry.visible !== undefined)?.visible;
      if (visible !== undefined) draft.set({ ...node, visible });
      continue;
    }
    const shown = copyShown(document, node, changes);
    const [width, height] = hugsOf(document, shown);
    if (!width && !height) {
      draft.set(shown);
      continue;
    }
    const size = oracleSize(document, shown, below(changes, id));
    const frame = anchoredResize(shown.frame, shown.rotation, size.width, size.height);
    draft.set({ ...shown, frame });
  }
  for (const { at, text } of changes) {
    if (text === undefined || at.length > 1) continue;
    draft.set({ ...draft.node(at[0]!)!, runs: runsOf(text) } as NodeV8);
    if (readsText((id) => draft.node(id), at[0]!)) draft.markTextRefit(at[0]!);
  }
  const result = draft.finish(() => null, { refit: true, layout: measure });
  if ('ok' in result) throw new Error(`oracle: ${result.code} ${result.path}`);
  return [...expansionOf(result).nodes.values()].map((node) => {
    if (node.type !== 'instance') return node;
    // V125-X5.
    const { layoutSizing, frame } = result.nodes[node.id] as InstanceNodeV8;
    const same = frame.width === node.frame.width && frame.height === node.frame.height;
    if (layoutSizing === undefined) return node;
    if (same || !hugsOf(document, { ...node, layoutSizing }).includes(true)) {
      return { ...node, layoutSizing };
    }
    const { horizontal: h, vertical: v } = layoutSizing;
    return { ...node, layoutSizing: sized(fixedHug(h), fixedHug(v)) };
  });
}

/**
 * What the content of `instance`, of a component of `document`, shows with `changes`, by the
 * oracle, in the form of `geometry`: an instance of a component with auto layout by its equal
 * frame, one of a plain component by the map, and what is in it from there.
 */
export function oracle(
  document: DocumentV8,
  instance: InstanceNodeV8,
  changes: readonly Change[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const write = (above: string, { id, frame, rotation, visible, ...node }: NodeV8) => {
    const sizing = node.type === 'text' ? { sizing: node.sizing } : {};
    out[above + id] = { frame, rotation, visible, ...sizing };
  };
  /** An instance with nothing above it but plain components, or those of the equal frame `made`. */
  const visit = (
    copy: InstanceNodeV8,
    own: readonly Change[],
    above: string,
    made: Readonly<{ nodes: DocumentV8['nodes']; level: Level }> | null,
  ): void => {
    const symbol = laidOut(document, copy);
    if (symbol === null) {
      for (const node of plainLevel(document, copy, own)) {
        write(above, node);
        if (node.type === 'instance') {
          visit(node, below(own, node.id), `${above}${node.id}/`, null);
        }
      }
      return;
    }
    const { nodes, level } = made ?? equalFrame(document, copy, own);
    // The layers of this level under their own IDs, a frame that stands for an instance as one.
    const prefix = level.frame === 'equal' ? '' : `${level.frame}/`;
    const plain = (id: string) => id.slice(prefix.length);
    const layers = new Map<string, NodeV8>();
    for (const [key, shown] of level.layers) {
      const node = nodes[prefix + key]!;
      const { frame, rotation, visible } = node;
      const layer =
        shown !== null
          ? { ...shown, frame, rotation, visible }
          : isContainer(node)
            ? { ...node, children: node.children.map(plain) }
            : node;
      layers.set(key, { ...layer, id: key });
    }
    if (copy.flipX === true || copy.flipY === true) {
      const tree = {
        node: (id: string) => layers.get(id),
        page: () => undefined,
        set: (node: NodeV8) => void layers.set(node.id, node),
      };
      const { width, height } = copy.frame;
      for (const child of symbol.children) {
        mirrorSymbolChild(tree, child, width, height, copy.flipX === true, copy.flipY === true);
      }
    }
    for (const [key, node] of layers) {
      write(above, node);
      if (node.type !== 'instance') continue;
      const inner = level.levels.get(key);
      visit(
        node,
        below(own, key),
        `${above}${key}/`,
        inner === undefined ? null : { nodes, level: inner },
      );
    }
  };
  visit(instance, changes, '', null);
  return out;
}

/** A layer of `source` and those in it, itself left out, in pre-order. */
export function layersOf(document: DocumentV8, source: string): NodeV8[] {
  const node = document.nodes[source]!;
  if (!isContainer(node)) return [];
  return node.children.flatMap((id) => [document.nodes[id]!, ...layersOf(document, id)]);
}

export const hide = (...at: string[]): Change => ({ at, visible: false });
export const show = (...at: string[]): Change => ({ at, visible: true });
export const write = (text: string, ...at: string[]): Change => ({ at, text });
export const swap = (symbol: string, ...at: string[]): Change => ({ at, symbol });

/** `document` with those fields of its nodes changed, as a load reads it. */
export const edited = (document: DocumentV8, changes: Record<string, object>): DocumentV8 =>
  loaded(
    withNodes(
      document,
      Object.fromEntries(
        Object.entries(changes).map(([id, change]) => [id, { ...document.nodes[id], ...change }]),
      ),
    ),
  );

/** Changes of an instance of each component. */
export const CASES: Record<string, readonly (readonly Change[])[]> = {
  bS: [[], [write('A longer label', 'SLabel')], [show('SDot'), hide('SIcon')]],
  bL: [[], [{ ...write('', 'LLabel'), property: 'pLabel' }]],
  filled: [[], [write('one two three', 'fLabel')], [hide('fLabel')]],
  card: [
    [],
    [show('cFoot'), { ...swap('bL', 'cButton'), property: 'pKind' }],
    [write('Pay now', 'cButton', 'SLabel'), hide('cTitle')],
    [swap('bL', 'cButton'), show('cButton', 'LDot'), { ...write('T', 'cTitle') }],
  ],
  chips: [[], [write('a very long chip', 'w2')], [hide('w3'), hide('w1')]],
  badge: [[], [write('A long mail', 'aWord')], [hide('aIcon'), hide('aBar')], [hide('aPane')]],
  framed: [[], [hide('pSide')], [write('ab cd ef gh', 'pText')]],
  turned: [[], [write('Turned', 't2')], [hide('t1')]],
  grouped: [[], [write('Tags', 'gLabel'), write('bbb', 'gB')], [hide('gDot'), hide('gA')]],
  holder: [[], [write('Pay', 'hCard', 'cButton', 'SLabel')], [swap('bL', 'hButton')]],
  full: [[], [write('Filled', 'uLabel')]],
  tall: [[], [hide('l1')], [hide('l3')]],
};

/** Seeded random instances of the components of `document`. */
export function generator(seed: number, document: DocumentV8 = SOURCES) {
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const words = ['', 'a', 'Go', 'Label text', 'aaaa bbbb', 'one two three four five', '한글 글자'];
  /** By the property the layer follows for `field`, half of the times it follows one. */
  const bound = (change: Change, field: string): Change => {
    const refs = (document.nodes[change.at[0]!] as { propertyRefs?: Record<string, string> })
      .propertyRefs;
    const property = change.at.length === 1 && random() < 0.5 ? refs?.[field] : undefined;
    return property === undefined ? change : { ...change, property };
  };
  const changesOf = (symbol: string, above: readonly string[] = []): Change[] =>
    layersOf(document, symbol).flatMap((node) => {
      const at = [...above, node.id];
      const out: Change[] = [];
      if (random() < 0.15) out.push(bound({ at, visible: !node.visible }, 'visible'));
      if (node.type === 'text' && random() < 0.35) {
        out.push(bound({ at, text: pick(words) }, 'text'));
      }
      if (node.type !== 'instance') return out;
      let component = node.symbol;
      if (component === 'bS' && random() < 0.4) {
        component = pick(['bL', 'filled']);
        out.push(bound({ at, symbol: component }, 'symbol'));
      }
      return random() < 0.6 ? [...out, ...changesOf(component, at)] : out;
    });
  const placeOf = (source: string): Box => {
    const size = document.nodes[source]!.frame;
    const along = (own: number) =>
      pick([own, own, own * 0.6, own * 1.5, own + 13, own * 2.25, own * 4]);
    return {
      width: along(size.width),
      height: along(size.height),
      ...(random() < 0.2 ? { rotation: pick([1, Math.PI / 2]) } : {}),
      ...(random() < 0.25 ? { flipX: true } : {}),
      ...(random() < 0.25 ? { flipY: true } : {}),
    };
  };
  return { pick, changesOf, placeOf };
}

export const HUG = sized('hug', 'hug');

/** `document` with `nodes` changed or added below their parents, laid out by one edit. */
export function relaid(document: DocumentV8, nodes: Record<string, object>): DocumentV8 {
  const draft = new Draft(document);
  for (const [id, change] of Object.entries(nodes)) {
    const given = Object.entries({ ...document.nodes[id], ...change, id });
    const node = Object.fromEntries(
      given.filter(([, value]) => value !== undefined),
    ) as unknown as NodeV8;
    draft.set(node);
    if (Object.hasOwn(document.nodes, id)) continue;
    const { children } = draft.node(node.parent) as SymbolNodeV8;
    draft.setChildren(node.parent, [...children, id]);
    draft.keepIndex(id, true);
  }
  const result = draft.finish(() => null, { refit: true, layout: measure });
  if ('ok' in result) throw new Error(`relaid: ${result.code} ${result.path}`);
  return loaded(result);
}

const copy = SOURCES.nodes.hButton!;
/**
 * The components with nested instances that hug, each at its content size: on both axes; a wide
 * label that fills the card, whose height follows its width; one axis each, and limits of their
 * own; turned, flipped, in a group, in a plain frame and out of the flow.
 */
export const HUGGING: Record<string, DocumentV8> = {
  both: relaid(SOURCES, {
    cButton: { layoutSizing: HUG },
    hButton: { layoutSizing: HUG },
    hCard: { layoutSizing: HUG },
  }),
  filling: relaid(SOURCES, {
    cButton: {
      symbol: 'filled',
      frame: { x: 16, y: 38, width: 98, height: 30 },
      layoutSizing: sized('fill', 'hug'),
    },
    hButton: {
      symbol: 'filled',
      frame: { x: 20, y: 10, width: 98, height: 30 },
      layoutSizing: HUG,
    },
    hCard: { layoutSizing: HUG },
  }),
  mixed: relaid(SOURCES, {
    cButton: { layoutSizing: sized('hug', 'fixed'), layoutLimits: { maxWidth: 70, maxHeight: 40 } },
    hButton: { layoutSizing: sized('fixed', 'hug') },
    hCard: { layoutSizing: sized('fixed', 'hug') },
  }),
  placed: relaid(SOURCES, {
    cButton: { layoutSizing: HUG, rotation: Math.PI, flipY: true },
    hButton: { layoutSizing: HUG, rotation: 1, flipX: true },
    hCard: { layoutSizing: HUG, flipX: true },
    aCopy: {
      ...copy,
      parent: 'badge',
      frame: { x: 10, y: 8, width: 60, height: 28 },
      layoutSizing: HUG,
      layoutPosition: 'absolute',
      constraints: { horizontal: 'end', vertical: 'scale' },
    },
    aInner: {
      ...copy,
      parent: 'aBack',
      layoutSizing: HUG,
      constraints: { horizontal: 'startEnd', vertical: 'center' },
    },
    gCopy: { ...copy, parent: 'gGroup', layoutSizing: HUG },
    bCopy: { ...copy, parent: 'pBox', layoutSizing: HUG },
  }),
};
