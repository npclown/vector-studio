import type { DocumentV8, NodeV8, ShapeRecipe, TextRun } from '@vector-studio/model';
import { expect } from 'vitest';
import { createEditor, starExtension, type Editor } from '../../packages/editor-core/src/index.js';
import { readAnchorModel } from '../../packages/editor-core/src/paths.js';
import type { DocumentCommand } from '../../packages/editor-core/src/types.js';
import { mulberry32 } from './boolean-oracle.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { build, documentOf, instance, ok, symbol } from './v122-nested.js';
import { bool, box, fill, shadow, stroke, valid } from './v129-documents.js';
import { arc, shaped } from './v131-shapes.js';
import { entriesOf, TABLES, type Table } from './v178-tables.js';
import { makeAsset } from './v32-images.js';

// Random sequences of every document command on a document full of recipe paths (V131-A07 of
// docs/plans/viz-v131-editable-polygons-arcs-contract.md, V170-A12 of
// docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md).

type Loose = Record<string, unknown>;

const TURN = Math.PI / 6;
const BOTH = { constraints: { horizontal: 'scale', vertical: 'scale' } };
const RED = { r: 1, g: 0, b: 0, a: 1 };
const run = (text: string): TextRun => ({ text, family: 'Inter', size: 10, color: RED });
const text = (words: string, more: object = {}) => ({
  ...{ type: 'text', runs: [run(words)], sizing: 'fixed', align: 'left' },
  ...{ letterSpacing: 0, lineHeight: 1.2, ...more },
});
const row = {
  ...{ direction: 'horizontal', gap: 4, padding: [2, 2, 2, 2] },
  ...{ primaryAlign: 'start', counterAlign: 'start' },
};

/** The document of a page; a text has no fills or stroke of its own. */
function texted(page: Parameters<typeof build>[0]): DocumentV8 {
  const document = build(page);
  const nodes = Object.entries(document.nodes).map(([id, node]) => {
    const { fills, stroke: line, ...rest } = node as unknown as Loose;
    void [fills, line];
    return [id, node.type === 'text' ? rest : node];
  });
  return valid({ ...document, nodes: Object.fromEntries(nodes) as DocumentV8['nodes'] });
}

export function open(document: DocumentV8): Editor {
  let count = 0;
  return createEditor({
    document,
    ids: () => `n${(count += 1)}`,
    extensions: [starExtension],
    textLayout: createFakeTextLayout(),
  });
}

/**
 * Recipe paths on the page, in every kind of container and in components with instances; `polygon`
 * makes the recipes of the polygons.
 */
export function start(polygon: (sides: number) => ShapeRecipe): DocumentV8 {
  const turned = { ...box(8, 8, 40, 24), rotation: TURN, ...BOTH };
  const variant = (id: string, sides: number, x: number) =>
    symbol({ [id]: shaped(polygon(sides), turned) }, box(x, 600, 80, 50));
  const editor = open(
    texted({
      tri: shaped(polygon(3), { ...box(0, 0, 60, 60), stroke: stroke(2), effects: [shadow()] }),
      pie: shaped(arc(300, 120), { ...box(80, 0, 60, 60), rotation: 0.4 }),
      ring: shaped(arc(0, 360, 0.5), box(160, 0, 60, 40)),
      round: { type: 'ellipse', ...box(240, 0, 60, 60), fills: [fill(1)] },
      rect: { ...box(320, 0, 60, 60), fills: [fill(1)] },
      group: {
        type: 'group',
        ...box(0, 100, 100, 80),
        children: { inGroup: shaped(polygon(7), turned), edge: box(0, 0, 100, 80) },
      },
      frame: {
        type: 'frame',
        ...box(200, 100, 100, 80),
        children: { inFrame: shaped(arc(30, 200, 0.4), turned) },
      },
      row: {
        type: 'frame',
        ...box(400, 100, 160, 60),
        autoLayout: row,
        children: {
          inRow: shaped(polygon(5), {
            ...box(2, 2, 40, 40),
            layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
          }),
          fills: {
            type: 'frame',
            ...box(46, 2, 50, 40),
            layoutSizing: { horizontal: 'fill', vertical: 'fill' },
            children: { deep: shaped(polygon(6), { ...turned, ...box(5, 5, 30, 20) }) },
          },
        },
      },
      union: bool(
        {
          source: shaped(polygon(5), box(0, 0, 60, 60)),
          cut: { type: 'ellipse', ...box(30, 30, 60, 60) },
        },
        { ...box(0, 220, 90, 90), op: 'union', fills: [fill(1)] },
      ),
      card: symbol(
        {
          cardShape: shaped(polygon(6), turned),
          cardArc: shaped(arc(10, 100, 0.2), { ...box(60, 10, 30, 20), ...BOTH }),
          cardText: text('Go', { ...box(60, 35, 30, 14) }),
        },
        box(200, 220, 100, 50),
      ),
      same: instance('card', box(320, 220, 100, 50)),
      wide: instance('card', { ...box(440, 220, 170, 50), flipX: true }),
      outer: symbol(
        { nested: instance('card', { ...box(0, 0, 150, 75), ...BOTH }) },
        box(200, 340, 160, 90),
      ),
      twice: instance('outer', { ...box(400, 340, 200, 90), flipY: true }),
      small: variant('five', 5, 0),
      large: variant('nine', 9, 100),
      words: text('One\nTwo', box(0, 340, 80, 40)),
    }),
  );
  ok(editor, { type: 'combineAsVariants', ids: ['small', 'large'] });
  ok(editor, { type: 'createInstance', symbol: 'large', frame: box(300, 600, 120, 50).frame });
  ok(editor, { type: 'createColorStyle', name: 'Red', paint: RED });
  ok(editor, { type: 'createVariable', name: 'Faint', kind: 'number', value: 0.5 });
  ok(editor, { type: 'addPage', name: 'Second' });
  ok(editor, {
    type: 'addComponentProperty',
    ...{ id: 'card', name: 'Shown', kind: 'boolean', ref: { node: 'cardShape', field: 'visible' } },
  });
  ok(editor, { type: 'copy', ids: ['tri', 'wide'] });
  return documentOf(editor);
}

type Type = DocumentCommand['type'];

/**
 * A random command of each type on the current document; many are refused, and change nothing.
 * `randomRecipe` makes the recipes they give.
 */
function commands(
  next: () => number,
  editor: Editor,
  randomRecipe: (next: () => number) => ShapeRecipe,
): Record<Type, () => Loose> {
  const document = () => documentOf(editor);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
  const chance = (of: number) => next() < of;
  const between = (low: number, high: number) => low + next() * (high - low);
  const whole = (low: number, high: number) => Math.floor(between(low, high + 1));
  const all = (test: (node: NodeV8) => boolean = () => true) =>
    Object.values(document().nodes)
      .filter(test)
      .map((node) => node.id);
  const id = (...types: readonly NodeV8['type'][]) =>
    pick(all((node) => types.length === 0 || types.includes(node.type))) ?? 'none';
  const recipe = () => pick(all((node) => node.type === 'path' && !!node.shape)) ?? 'none';
  const path = () => (chance(0.8) ? recipe() : id('path'));
  const node = (key: string) => document().nodes[key];
  /** One layer, or two of one parent. */
  const ids = (one: () => string = () => (chance(0.5) ? recipe() : id())) => {
    const first = one();
    const parent = node(first)?.parent;
    const others = all((entry) => entry.parent === parent && entry.id !== first);
    return chance(0.4) && others.length > 0 ? [first, pick(others)] : [first];
  };
  const frame = () => ({
    ...{ x: between(-50, 600), y: between(-50, 600) },
    ...{ width: between(5, 300), height: between(5, 300) },
  });
  const paint = () => ({ r: next(), g: next(), b: next(), a: 1 });
  const gradient = () => ({
    ...{ kind: 'linear', transform: [1, 0, 0, 1, 0, 0], spread: 'pad' },
    stops: [
      { offset: 0, color: paint() },
      { offset: 1, color: paint() },
    ],
  });
  const place = () => (chance(0.3) ? { parent: id('frame', 'group', 'symbol', 'section') } : {});
  const name = () => `Name ${whole(0, 1e6)}`;
  const entry = (table: 'colorStyles' | 'textStyles' | 'effectStyles' | 'gridStyles') =>
    pick<{ id: string }>(document()[table] ?? [])?.id ?? 'none';
  const variable = () => pick(document().variables?.items ?? [])?.id ?? 'none';
  const mode = () => document().variables?.modes.at(-1)?.id ?? 'none';
  /** Runs what a command needs to have something to act on. */
  const first = (command: Loose) => editor.execute(command as unknown as DocumentCommand);
  const page = () => pick(document().pages).id;
  const anchor = () => ({ subpath: 0, anchor: whole(0, 3) });
  const point = () => ({ x: between(0, 600), y: between(0, 600) });
  const inner = (key: string) => {
    const held = node(key);
    const source = held?.type === 'instance' ? node(held.symbol) : undefined;
    return source !== undefined && 'children' in source ? pick(source.children) : 'none';
  };
  const property = () => {
    const owner = pick(all((n) => 'properties' in n && Array.isArray(n.properties))) ?? 'none';
    const held = (node(owner) as { properties?: readonly { id: string }[] } | undefined)
      ?.properties;
    const count = held?.length ?? 0;
    return { owner, count, property: held === undefined ? 'none' : pick(held).id };
  };
  const inside = () => pick(all((n) => node(n.parent)?.type === 'symbol')) ?? 'none';
  const style = () => ({ family: 'Inter', size: whole(6, 30) });
  const typography = () => ({
    ...style(),
    ...{ weight: 400, letterSpacing: 0, lineHeight: 1.2 },
  });
  const span = () => ({ start: 0, end: 1 });
  const grid = () => ({ type: 'grid', size: whole(1, 50), color: paint(), visible: true });

  const idsIn = (table: Table) => entriesOf(document(), table).map((held) => held.id);
  /** A table, after two entries were added to it. */
  const filled = () => {
    const table = pick(TABLES);
    const create = {
      colorStyles: { type: 'createColorStyle', paint: paint() },
      textStyles: { type: 'createTextStyle', style: typography() },
      effectStyles: { type: 'createEffectStyle', effects: [shadow()] },
      gridStyles: { type: 'createGridStyle', grids: [grid()] },
      variables: { type: 'createVariable', kind: 'number', value: next() },
    }[table];
    for (let at = 0; at < 2; at += 1) first({ ...create, name: name() });
    return table;
  };

  return {
    createRectangle: () => ({ frame: frame(), ...place() }),
    createEllipse: () => ({ frame: frame(), ...place() }),
    createShape: () => ({ frame: frame(), shape: randomRecipe(next), ...place() }),
    createLine: () => ({ start: point(), end: point(), ...place() }),
    createFrame: () => ({ frame: frame(), ...place() }),
    createSection: () => ({
      frame: frame(),
      ...(chance(0.5) ? { parent: id('section') } : {}),
    }),
    createPath: () => ({
      ...{ verbs: ['move', 'line', 'line', 'close'], ...place() },
      points: [0, 0, 50, next() * 50, 20, 60],
    }),
    createCustomNode: () => ({ customType: 'ext.star', frame: frame() }),
    setFrames: () => {
      const key = chance(0.7)
        ? id('group', 'frame', 'symbol', 'instance', 'boolean', 'section')
        : recipe();
      const held = node(key)?.frame ?? frame();
      const factor = between(0.3, 3);
      const size = chance(0.5)
        ? { width: held.width * factor, height: held.height * factor }
        : { width: between(5, 300), height: between(5, 300) };
      const turned = chance(0.2) ? { rotation: between(-3, 3) } : {};
      return { frames: [{ id: key, frame: { ...held, ...size }, ...turned }] };
    },
    setNodeProps: () => ({
      id: id(),
      props: pick<object>([
        { name: name() },
        { opacity: next() },
        { visible: chance(0.7) },
        { constraints: { horizontal: pick(['start', 'startEnd', 'scale']), vertical: 'scale' } },
      ]),
    }),
    setNodeShape: () => ({
      id: chance(0.8) ? recipe() : id('ellipse'),
      shape: randomRecipe(next),
    }),
    convertToPath: () => ({ id: id('rectangle', 'ellipse') }),
    setExportSettings: () => ({
      ids: ids(),
      settings: pick([null, [], [{ format: 'svg' }, { format: 'png', scale: 2, suffix: '@2x' }]]),
    }),
    setAspectLock: () => ({ ids: ids(), lock: chance(0.5) }),
    setLayerState: () => ({ ids: ids(), ...pick([{ locked: chance(0.3) }, { visible: true }]) }),
    setStyle: () => ({
      ids: ids(),
      style: pick<object>([
        { fill: paint() },
        { stroke: { width: whole(1, 9) } },
        { opacity: 0.5 },
      ]),
    }),
    pasteStyle: () => {
      editor.execute({ type: 'copyStyle', id: id() });
      return { ids: ids() };
    },
    deleteNodes: () => ({ ids: ids() }),
    groupNodes: () => ({ ids: ids(), kind: pick(['group', 'maskGroup', 'frame', 'section']) }),
    addEffect: () => ({ ids: ids(), kind: pick(['dropShadow', 'innerShadow', 'layerBlur']) }),
    setEffect: () => ({
      ids: [pick(all((n) => n.effects.length > 0)) ?? 'none'],
      ...{ index: 0, patch: { visible: chance(0.5) } },
    }),
    removeEffect: () => ({ ids: [pick(all((n) => n.effects.length > 0)) ?? 'none'], index: 0 }),
    addFill: () => ({ ids: ids() }),
    setFill: () => ({ ids: [recipe()], index: 0, patch: { paint: gradient() } }),
    replaceColor: () => {
      const key = recipe();
      const from = paint();
      first({ type: 'setStyle', ids: [key], style: { fill: from } });
      return { ids: chance(0.5) ? [key] : ids(() => key), from, to: paint() };
    },
    removeFill: () => ({ ids: [recipe()], index: 0 }),
    moveFill: () => {
      const key = recipe();
      for (let at = 0; at < 2; at += 1) first({ type: 'addFill', ids: [key] });
      return { ids: [key], from: 0, to: 1 };
    },
    addStroke: () => ({ ids: ids() }),
    swapFillStroke: () => ({ ids: ids() }),
    setStroke: () => ({
      ids: [pick(all((n) => 'stroke' in n && n.stroke !== null)) ?? 'none'],
      ...{ index: 0, patch: { align: pick(['inside', 'center', 'outside']) } },
    }),
    removeStroke: () => ({
      ids: [pick(all((n) => 'stroke' in n && n.stroke !== null)) ?? 'none'],
      index: 0,
    }),
    moveStroke: () => {
      const key = recipe();
      for (let at = 0; at < 2; at += 1) first({ type: 'addStroke', ids: [key] });
      return { ids: [key], from: 0, to: 1 };
    },
    setLayout: () =>
      chance(0.5)
        ? { ids: ids(() => id('frame')), autoLayout: { gap: whole(0, 20) } }
        : {
            ids: ids(() => pick(['inRow', 'fills'])),
            layoutSizing: { horizontal: pick(['fixed', 'fill']) },
          },
    addAutoLayout: () => ({ ids: ids(() => (chance(0.5) ? id('frame') : id())) }),
    removeAutoLayout: () => ({ ids: [pick(all((n) => 'autoLayout' in n)) ?? 'none'] }),
    booleanNodes: () => ({
      ids: chance(0.5)
        ? ids()
        : pick([
            ['tri', 'ring'],
            // In V174-A09 `rect` lies in a section, so the three have no parent in common.
            node('rect')?.parent === node('pie')?.parent
              ? ['pie', 'round', 'rect']
              : ['pie', 'round'],
          ]),
      op: pick(['union', 'subtract', 'intersect', 'exclude']),
    }),
    flattenNodes: () => ({ ids: chance(0.7) ? [id('boolean')] : ids() }),
    outlineStrokes: () => {
      const key = recipe();
      first({ type: 'addStroke', ids: [key] });
      return { ids: [key] };
    },
    simplifyPaths: () => ({ ids: [path()], tolerance: between(0.01, 6) }),
    ungroupNodes: () => ({ id: id('group', 'boolean', 'maskGroup', 'frame', 'section') }),
    moveNodes: () => ({
      ids: ids(),
      ...{ parent: chance(0.3) ? page() : id('frame', 'group', 'symbol', 'section'), index: 0 },
    }),
    createSymbol: () => ({ ids: ids() }),
    createInstance: () => ({ symbol: id('symbol'), ...(chance(0.5) ? { frame: frame() } : {}) }),
    detachInstances: () => ({ ids: [id('instance')] }),
    setInstanceText: () => {
      const key = pick(all((n) => n.type === 'instance' && n.symbol === 'card')) ?? 'none';
      return { id: key, node: 'cardText', runs: [run(name())] };
    },
    clearInstanceText: () => ({ id: id('instance') }),
    combineAsVariants: () => {
      const free = all(
        (n) => n.type === 'symbol' && document().pages.some((p) => p.id === n.parent),
      );
      return { ids: free.slice(0, 2) };
    },
    setVariantProperties: () => {
      const id = pick(all((n) => n.type === 'symbol' && 'variant' in n)) ?? 'none';
      const held = (node(id) as { variant?: Record<string, string> } | undefined)?.variant ?? {};
      const changed = Object.keys(held).map((key) => [key, name()] as const);
      return { updates: [{ id, variant: Object.fromEntries(changed) as object }] };
    },
    setInstanceVariant: () => {
      const key =
        pick(
          all((n) => {
            const source = n.type === 'instance' ? node(n.symbol) : undefined;
            return source !== undefined && 'variant' in source;
          }),
        ) ?? 'none';
      const held = node(key);
      const set = held?.type === 'instance' ? node(held.symbol)!.parent : 'none';
      const members = all((n) => n.parent === set);
      const target = members.length > 0 ? node(pick(members)) : undefined;
      return { id: key, values: (target as { variant?: object } | undefined)?.variant ?? {} };
    },
    swapInstance: () => ({ id: id('instance'), symbol: id('symbol') }),
    setInstanceOverride: () => {
      const key = id('instance');
      return { id: key, node: inner(key), props: { opacity: next() } };
    },
    setInstanceTypography: () => {
      const texts = all((n) => n.type === 'text' && node(n.parent)?.type === 'symbol');
      const label = pick(texts) ?? 'none';
      const source = node(label)?.parent;
      const key = pick(all((n) => n.type === 'instance' && n.symbol === source)) ?? id('instance');
      first({ type: 'createTextStyle', name: name(), style: typography() });
      return {
        ...{ id: key, node: chance(0.9) ? label : inner(key) },
        typography: pick<object | null>([
          null,
          { size: whole(6, 30), letterSpacing: chance(0.5) ? 0.2 : null },
          { weight: pick([400, 700, null]), italic: chance(0.5) },
          { style: chance(0.8) ? entry('textStyles') : null },
          { lineHeight: 1.5, lineHeightPx: chance(0.5) ? 20 : null },
        ]),
      };
    },
    resetInstanceOverrides: () => ({
      id: pick(all((n) => 'overrides' in n)) ?? id('instance'),
    }),
    addComponentProperty: () => ({
      ...{ id: id('symbol'), name: name(), kind: 'boolean' },
    }),
    renameComponentProperty: () => {
      const { owner, property: key } = property();
      return { id: owner, property: key, name: name() };
    },
    removeComponentProperty: () => {
      const { owner, property: key } = property();
      return { id: owner, property: key };
    },
    moveComponentProperty: () => {
      const { owner, count, property: key } = property();
      // Mostly an index in the list, which is often one long.
      const index = chance(0.8) ? whole(0, Math.max(count - 1, 0)) : whole(0, 2);
      return { id: owner, property: key, index };
    },
    setPreferredValues: () => {
      const owner = id('symbol');
      first({ type: 'addComponentProperty', id: owner, name: name(), kind: 'instanceSwap' });
      const held = node(owner);
      const holder = held?.type === 'symbol' ? (node(held.parent) ?? held) : held;
      const { properties = [] } = (holder ?? {}) as {
        properties?: readonly { id: string; type: string }[];
      };
      const swap = pick(properties.filter(({ type }) => type === 'instanceSwap'))?.id ?? 'none';
      const values = [id('symbol'), id('symbol', 'symbolSet')].slice(0, whole(0, 2));
      return { id: owner, property: swap, values };
    },
    setInstanceExposed: () => ({
      ids: [chance(0.7) ? 'nested' : id('instance')],
      exposed: chance(0.7),
    }),
    setPropertyRef: () => {
      const key = chance(0.7) ? 'cardArc' : inside();
      return { node: key, field: 'visible', property: chance(0.6) ? property().property : null };
    },
    setInstanceProperty: () => ({
      id: pick(all((n) => n.type === 'instance' && n.symbol === 'card')) ?? 'none',
      ...{ property: property().property, value: chance(0.5) },
    }),
    rotateNodes: () => ({ ids: ids(), angle: between(-3, 3) }),
    alignNodes: () => ({ ids: ids(), edge: pick(['left', 'hcenter', 'bottom']) }),
    distributeNodes: () => ({
      ids: [...document().pages[0]!.children].slice(0, 4),
      axis: pick(['horizontal', 'vertical']),
    }),
    fitFrames: () => ({ ids: ids() }),
    tidyNodes: () => ({ ids: [...document().pages[0]!.children].slice(0, whole(2, 6)) }),
    spaceNodes: () => ({
      ids: [...document().pages[0]!.children].slice(0, whole(2, 6)),
      ...{ axis: pick(['horizontal', 'vertical']), spacing: between(-20, 60) },
    }),
    flipNodes: () => ({ ids: ids(), axis: pick(['horizontal', 'vertical']) }),
    scaleNodes: () => ({ ids: ids(), factor: between(0.3, 3) }),
    reorderNodes: () => ({ ids: ids(), op: pick(['forward', 'backward', 'front', 'back']) }),
    nudgeNodes: () => ({ ids: ids(), dx: between(-9, 9), dy: between(-9, 9) }),
    duplicateNodes: () => ({ ids: ids() }),
    paste: () => {
      editor.execute({ type: 'copy', ids: ids() });
      const held = editor.query({ type: 'clipboard' });
      // Pasted by its text, the source of an instance can differ, so that it comes in detached.
      return chance(0.5) || held === null ? {} : { text: held };
    },
    pasteReplace: () => {
      editor.execute({ type: 'copy', ids: ids() });
      const held = editor.query({ type: 'clipboard' });
      return { ids: ids(), ...(chance(0.5) || held === null ? {} : { text: held }) };
    },
    movePathAnchors: () => ({
      ...{ id: path(), anchors: [anchor()] },
      ...(chance(0.3) ? { dx: 0, dy: 0 } : { dx: between(-9, 9), dy: between(-9, 9) }),
    }),
    setPathHandle: () => ({
      ...{ id: path(), anchor: anchor(), side: pick(['in', 'out']) },
      to: chance(0.3) ? null : point(),
    }),
    insertPathAnchor: () => ({ id: path(), subpath: 0, segment: whole(0, 2), t: 0.5 }),
    removePathAnchors: () => ({ id: path(), anchors: [anchor()] }),
    closePathSubpath: () => {
      const key = path();
      if (chance(0.7)) editor.execute({ type: 'openPathSubpath', id: key, subpath: 0 });
      return { id: key, subpath: 0 };
    },
    openPathSubpath: () => ({ id: path(), subpath: 0 }),
    bendPathSegment: () => ({
      ...{ id: path(), subpath: 0, segment: whole(0, 2), t: between(0.1, 0.9) },
      ...{ dx: between(-20, 20), dy: between(-20, 20) },
    }),
    cutPathAnchors: () => ({ id: path(), anchors: [anchor()] }),
    joinPathEnds: () => {
      const key = path();
      first({ type: 'cutPathAnchors', id: key, anchors: [{ subpath: 0, anchor: 0 }] });
      const held = node(key);
      const last = held?.type === 'path' ? readAnchorModel(held.path)[0]!.anchors.length - 1 : 1;
      return { id: key, a: { subpath: 0, anchor: 0 }, b: { subpath: 0, anchor: last } };
    },
    joinPaths: () => {
      const key = path();
      const parent = node(key)?.parent;
      const other = pick(all((n) => n.type === 'path' && n.parent === parent && n.id !== key));
      for (const id of [key, other]) first({ type: 'openPathSubpath', id, subpath: 0 });
      return { ids: [key, other ?? 'none'] };
    },
    createText: () => ({ frame: frame(), runs: [run('New')] }),
    setText: () => ({ id: id('text'), ...span(), text: 'Hi' }),
    setTextStyle: () => ({ id: id('text'), ...span(), style: { size: whole(6, 30) } }),
    setTextProps: () => ({ id: id('text'), align: pick(['left', 'center', 'right']) }),
    setTextList: () => ({ id: id('text'), ...span(), list: pick(['bullet', 'number', null]) }),
    indentTextList: () => {
      const key = id('text');
      editor.execute({ type: 'setTextList', id: key, ...span(), list: 'bullet' });
      return { id: key, ...span(), by: pick([1, -1]) };
    },
    refitText: () => ({}),
    replaceText: () => ({ find: 'a', with: 'bc' }),
    insertImages: () => ({ assets: [makeAsset(whole(0, 9))], at: point() }),
    setImageFill: () => ({ ids: [recipe()], asset: makeAsset(whole(0, 9)) }),
    setImagePaint: () => {
      const key = recipe();
      editor.execute({ type: 'setImageFill', ids: [key], asset: makeAsset(1) });
      return { ids: [key], scaleMode: pick(['fit', 'fill']) };
    },
    createColorStyle: () => ({ name: name(), paint: paint() }),
    updateColorStyle: () => ({ id: entry('colorStyles'), paint: paint() }),
    removeColorStyle: () => ({ id: entry('colorStyles') }),
    createTextStyle: () => ({ name: name(), style: typography() }),
    updateTextStyle: () => {
      first({ type: 'createTextStyle', name: name(), style: typography() });
      return { id: entry('textStyles'), name: name() };
    },
    removeTextStyle: () => {
      first({ type: 'createTextStyle', name: name(), style: typography() });
      return { id: entry('textStyles') };
    },
    createEffectStyle: () => ({ name: name(), effects: [shadow()] }),
    updateEffectStyle: () => {
      first({ type: 'createEffectStyle', name: name(), effects: [shadow()] });
      return { id: entry('effectStyles'), name: name() };
    },
    removeEffectStyle: () => {
      first({ type: 'createEffectStyle', name: name(), effects: [shadow()] });
      return { id: entry('effectStyles') };
    },
    createGridStyle: () => ({ name: name(), grids: [grid()] }),
    updateGridStyle: () => {
      first({ type: 'createGridStyle', name: name(), grids: [grid()] });
      return { id: entry('gridStyles'), name: name(), grids: [grid()] };
    },
    removeGridStyle: () => {
      first({ type: 'createGridStyle', name: name(), grids: [grid()] });
      return { id: entry('gridStyles') };
    },
    createVariable: () => ({ name: name(), kind: 'number', value: next() }),
    updateVariable: () => ({ id: variable(), name: name() }),
    removeVariable: () => ({ id: variable() }),
    addVariableMode: () => ({ name: name() }),
    renameVariableMode: () => ({ id: mode(), name: name() }),
    removeVariableMode: () => {
      editor.execute({ type: 'addVariableMode', name: name() });
      return { id: mode() };
    },
    setVariableMode: () => ({ id: mode() }),
    setNodeVariableMode: () => ({ ids: [id('frame')], mode: pick([mode(), null]) }),
    reorderTable: () => {
      const table = filled();
      return { table, ids: [...idsIn(table)].reverse() };
    },
    renameTableEntries: () => {
      const table = filled();
      const names = idsIn(table).map((held) => ({ id: held, name: name() }));
      return { table, names: names.slice(0, whole(1, 3)) };
    },
    bindProperty: () => ({ ids: [recipe()], key: 'fill', ref: { style: entry('colorStyles') } }),
    addPage: () => ({ name: name() }),
    duplicatePage: () => ({ id: page() }),
    removePage: () => ({ id: document().pages.at(-1)!.id }),
    renamePage: () => ({ id: page(), name: name() }),
    setGuides: () => ({ page: page(), guides: [] }),
    setPageCanvas: () => ({ page: page(), background: paint() }),
    movePage: () => ({ id: page(), index: 0 }),
  };
}

const SEQUENCES = 250;
const LENGTH = 8;

/**
 * Runs 250 sequences of 8 commands from `seed`, each on `document`, and calls `check` with the
 * editor after every command; every command must have been accepted at least once.
 */
export function runSequences(
  document: DocumentV8,
  seed: number,
  recipe: (next: () => number) => ShapeRecipe,
  check: (editor: Editor, at: string) => void,
): void {
  const next = mulberry32(seed);
  const accepted = new Set<string>();
  const refused = new Map<string, string>();
  for (let sequence = 0; sequence < SEQUENCES; sequence += 1) {
    const editor = open(document);
    const table = commands(next, editor, recipe);
    const types = Object.keys(table) as Type[];
    for (let at = 0; at < LENGTH; at += 1) {
      // Every type comes in turn, among random ones.
      const turn = sequence * LENGTH + at;
      const type = turn % 2 === 0 ? types[(turn / 2) % types.length]! : 'any';
      const drawn = type === 'any' ? types[Math.floor(next() * types.length)]! : type;
      const command = { type: drawn, ...table[drawn]() } as unknown as DocumentCommand;
      const before = documentOf(editor);
      const result = editor.execute(command);
      if (result.ok) accepted.add(drawn);
      else {
        refused.set(drawn, `${result.code} ${result.path ?? ''}`);
        expect(documentOf(editor), drawn).toBe(before);
      }
      check(editor, `${seed}.${sequence}.${at} ${drawn}`);
    }
  }
  const never = Object.keys(commands(next, open(document), recipe))
    .filter((type) => !accepted.has(type))
    .map((type) => `${type}: ${refused.get(type)}`);
  expect(never).toEqual([]);
}

/** The commands one call of `runSequences` runs. */
export const STEPS = SEQUENCES * LENGTH;
