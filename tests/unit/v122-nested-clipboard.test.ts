import { parseDocument, type DocumentV8, type NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { createEditor, type Command, type Editor } from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import {
  build,
  chain,
  documentOf,
  editorOn,
  fixtureText,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
  textOf,
} from '../support/v122-nested.js';

// V-122 unit U3 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, section 4,
// V122-C5, and criterion V122-A14): copy, paste and duplication of instances whose component holds
// further instances.

const MARKER = 'vector-studio/fragment\n';
const LEVELS = JSON.parse(fixtureText('three-levels.json')) as DocumentV8;
type Body = {
  schemaVersion: number;
  roots: string[];
  nodes: Record<string, Record<string, unknown>>;
  sources: string[];
  sourceNodes: Record<string, Record<string, unknown>>;
};
const EMPTY = build({});

function copied(editor: Editor, ids: string[]): string {
  ok(editor, { type: 'copy', ids });
  return editor.query({ type: 'clipboard' })!;
}
const bodyOf = (fragment: string) => JSON.parse(fragment.slice(MARKER.length)) as Body;
/** `fragment` with its parsed body changed in place. */
function changed(fragment: string, change: (body: Body) => void): string {
  const body = bodyOf(fragment);
  change(body);
  return MARKER + JSON.stringify(body);
}
const paste = (fragment: string): Command => ({ type: 'paste', text: fragment });
/** The subtree of `id` as nested `[type, ...children]`; an instance as `['instance', source]`. */
function shape(editor: Editor, id: string): unknown[] {
  const node: NodeV8 = nodeOf(editor, id);
  if (node.type === 'instance') return ['instance', node.symbol];
  return [
    node.type,
    ...('children' in node ? node.children.map((child) => shape(editor, child)) : []),
  ];
}
const ICON = ['frame', ['rectangle']];
/** A button with every level detached, and the card around it. */
const BUTTON = ['frame', ['rectangle'], ICON, ['rectangle'], ICON];
const card = (button: unknown) => ['frame', ['frame', ['rectangle']], button];
function expectLoads(editor: Editor) {
  const read = parseDocument(textOf(editor));
  expect(read.ok ? null : `${read.code} ${read.path}`).toBeNull();
}
/** A paste of `fragment` that fails so, changes nothing and expands nothing. */
function refuses(editor: Editor, fragment: string, code: string, at: string) {
  const before = documentOf(editor);
  const { computed } = internalsOf(editor).expansions;
  expect(editor.execute(paste(fragment))).toEqual({ ok: false, code, path: at });
  expect(documentOf(editor)).toBe(before);
  expect(internalsOf(editor).expansions.computed).toBe(computed);
}

describe('V122-A14 copy', () => {
  it('carries each component a card instance reaches once, in page order', () => {
    const body = bodyOf(copied(editorOn(LEVELS), ['equal']));
    expect(body.roots).toEqual(['equal']);
    expect(Object.keys(body.nodes)).toEqual(['equal']);
    expect(body.sources).toEqual(['icon', 'button', 'card']);
    expect(Object.keys(body.sourceNodes).sort()).toEqual(
      Object.keys(LEVELS.nodes)
        .filter((id) => /^(icon|button|card)/u.test(id))
        .sort(),
    );
  });

  it('carries what a copied component holds, and nothing that is copied itself', () => {
    const body = bodyOf(copied(editorOn(LEVELS), ['card', 'icon']));
    expect(body.roots).toEqual(['icon', 'card']);
    expect(body.sources).toEqual(['button']);
    expect(Object.keys(body.sourceNodes)).not.toContain('icon');
  });
});

describe('V122-A14 paste of a card instance', () => {
  const fragment = copied(editorOn(LEVELS), ['equal']);

  it('links in the same document, by content and by its own clipboard', () => {
    // An editor whose host draws the IDs matches by content.
    const matching = editorOn(LEVELS);
    ok(matching, { type: 'copy', ids: ['equal'] });
    const [first] = oneStep(matching, { type: 'paste' });
    expect(shape(matching, first!)).toEqual(['instance', 'card']);
    // The editor's own IDs link after an edit too.
    const own = createEditor({ document: LEVELS });
    ok(own, { type: 'copy', ids: ['equal'] });
    ok(own, { type: 'setNodeProps', id: 'icon-dot', props: { visible: false } });
    const [second] = oneStep(own, { type: 'paste' });
    expect(shape(own, second!)).toEqual(['instance', 'card']);
  });

  it('gives frames at every level in an empty document', () => {
    const editor = editorOn(EMPTY);
    const [id] = oneStep(editor, paste(fragment));
    expect(shape(editor, id!)).toEqual(card(BUTTON));
    // The IDs follow the finished tree, a detached instance's layers directly after it.
    const order = (at: string): string[] => {
      const node = nodeOf(editor, at);
      return [at, ...('children' in node ? node.children.flatMap(order) : [])];
    };
    expect(order(id!)).toEqual(Array.from({ length: 10 }, (_, index) => `n${index + 1}`));
    expectLoads(editor);
  });

  it('links the icon and detaches the rest where only the icon is', () => {
    const { nodes } = LEVELS;
    const editor = editorOn({
      ...EMPTY,
      pages: [{ ...EMPTY.pages[0]!, children: ['icon'] }],
      nodes: { icon: nodes.icon, 'icon-dot': nodes['icon-dot'] },
    });
    const [id] = oneStep(editor, paste(fragment));
    const icon = ['instance', 'icon'];
    expect(shape(editor, id!)).toEqual(card(['frame', ['rectangle'], icon, ['rectangle'], icon]));
    expectLoads(editor);
  });

  it('detaches a card whose own layers match but whose button differs under the same ID', () => {
    const editor = editorOn(LEVELS);
    ok(editor, { type: 'setNodeProps', id: 'button-label', props: { visible: false } });
    const [id] = oneStep(editor, paste(fragment));
    const icon = ['instance', 'icon'];
    expect(shape(editor, id!)).toEqual(card(['frame', ['rectangle'], icon, ['rectangle'], icon]));
    // The copied label, not the one this document hides.
    const label = Object.values(documentOf(editor).nodes).filter(
      (node) => node.name === 'button-label' && node.id !== 'button-label',
    );
    expect(label.map((node) => node.visible)).toEqual([true]);
    expectLoads(editor);
  });

  it('goes into a component of another document', () => {
    const editor = editorOn(build({ box: symbol({ r: {} }) }));
    ok(editor, { type: 'setSelection', ids: ['box'] });
    const [id] = oneStep(editor, paste(fragment));
    expect(nodeOf(editor, id!).parent).toBe('box');
    expect(shape(editor, id!)).toEqual(card(BUTTON));
    expectLoads(editor);
  });
});

describe('V122-A14 components copied with their instances', () => {
  it.each([
    [
      'duplicateNodes',
      (editor: Editor, ids: string[]) => oneStep(editor, { type: 'duplicateNodes', ids }),
    ],
    [
      'copy and paste',
      (editor: Editor, ids: string[]) => {
        ok(editor, { type: 'copy', ids });
        ok(editor, { type: 'setSelection', ids: [] });
        return oneStep(editor, { type: 'paste' });
      },
    ],
  ] as const)('%s refers to the copies at every stored ID', (_name, copy) => {
    const editor = editorOn(LEVELS);
    ok(editor, {
      type: 'setInstanceOverride',
      id: 'card-button',
      node: 'button-label',
      props: { visible: false },
    });
    ok(editor, {
      type: 'setInstanceOverride',
      id: 'equal',
      node: 'card-button',
      props: { opacity: 0.5 },
    });
    const ids = copy(editor, ['button', 'card', 'equal']);
    const named = new Map(ids.map((id) => [nodeOf(editor, id).name.replace(/ copy$/u, ''), id]));
    const inside = (id: string, name: string) => {
      const { children } = nodeOf(editor, id) as unknown as { children: string[] };
      return children.find((child) => nodeOf(editor, child).name === name)!;
    };
    const button = named.get('button')!;
    const cardId = named.get('card')!;
    const nested = inside(cardId, 'card-button');
    expect(nodeOf(editor, named.get('equal')!)).toMatchObject({
      type: 'instance',
      symbol: cardId,
      overrides: { [nested]: { opacity: 0.5 } },
    });
    expect(nodeOf(editor, nested)).toMatchObject({
      type: 'instance',
      symbol: button,
      overrides: { [inside(button, 'button-label')]: { visible: false } },
    });
    // The icon was not copied, so the new button holds instances of the same icon.
    expect(nodeOf(editor, inside(button, 'button-icon'))).toMatchObject({ symbol: 'icon' });
    expect(new Set([button, cardId, nested]).size).toBe(3);
    for (const id of [button, cardId, nested]) expect(id in LEVELS.nodes).toBe(false);
    expectLoads(editor);
  });

  it('a component pasted into another document brings what it holds as frames', () => {
    const fragment = copied(editorOn(LEVELS), ['card']);
    const editor = editorOn(EMPTY);
    const [id] = oneStep(editor, paste(fragment));
    expect(shape(editor, id!)).toEqual(['symbol', ['frame', ['rectangle']], BUTTON]);
    expectLoads(editor);
  });
});

describe('V122-A14 fragments that are refused', () => {
  const fragment = copied(editorOn(LEVELS), ['equal']);

  it('a cycle inside one map', () => {
    const inSources = changed(fragment, ({ sourceNodes }) => {
      sourceNodes['icon-loop'] = {
        ...sourceNodes['button-icon'],
        id: 'icon-loop',
        parent: 'icon',
        symbol: 'button',
      };
      (sourceNodes.icon!.children as string[]).push('icon-loop');
    });
    // The first reference on the cycle in the order of the map.
    const first = Object.keys(bodyOf(inSources).sourceNodes).find((id) =>
      ['button-icon', 'button-badge', 'icon-loop'].includes(id),
    )!;
    const at = `/sourceNodes/${first}/symbol`;
    refuses(editorOn(EMPTY), inSources, 'document.symbol-cycle', at);
    refuses(editorOn(LEVELS), inSources, 'document.symbol-cycle', at);

    const own = copied(editorOn(build({ a: symbol({ i: instance('b') }), b: symbol({}) })), [
      'a',
      'b',
    ]);
    const inNodes = changed(own, ({ nodes }) => {
      nodes.i!.symbol = 'a';
    });
    refuses(editorOn(EMPTY), inNodes, 'document.symbol-cycle', '/nodes/i/symbol');
  });

  it('a cycle that crosses the copied nodes and the carried sources', () => {
    // `a` is copied and holds an instance of the carried `b`.
    const crossing = changed(
      copied(editorOn(build({ a: symbol({ i: instance('b') }), b: symbol({ r: {} }) })), ['a']),
      ({ nodes, sourceNodes }) => {
        sourceNodes.j = { ...nodes.i, id: 'j', parent: 'b', symbol: 'a' };
        (sourceNodes.b!.children as string[]).push('j');
      },
    );
    refuses(editorOn(EMPTY), crossing, 'document.symbol-cycle', '/nodes/i/symbol');
  });

  it('a reference to a component the fragment does not carry', () => {
    const missing = changed(fragment, ({ sourceNodes }) => {
      sourceNodes['card-button']!.symbol = 'gone';
    });
    const at = '/sourceNodes/card-button/symbol';
    refuses(editorOn(LEVELS), missing, 'editor.invalid-clipboard', at);
    refuses(editorOn(EMPTY), missing, 'editor.invalid-clipboard', at);
  });

  it('an override of a layer the component of a nested instance does not have', () => {
    const wrong = changed(fragment, ({ sourceNodes }) => {
      sourceNodes['card-button']!.overrides = { 'icon-dot': { visible: false } };
    });
    refuses(
      editorOn(LEVELS),
      wrong,
      'editor.invalid-clipboard',
      '/sourceNodes/card-button/overrides/icon-dot',
    );
  });

  it('a component inside a component, and any nesting below schema 8', () => {
    const symbols = changed(fragment, ({ sourceNodes }) => {
      Object.assign(sourceNodes['card-photo']!, { type: 'symbol' });
    });
    refuses(editorOn(LEVELS), symbols, 'document.invalid-symbol', '/sourceNodes/card-photo/parent');
  });

  it('counts nested content against the cap before it expands anything (V122-S4)', () => {
    // Each component holds two instances of the one before: 2^19 times the first one's layer.
    const doubling: Parameters<typeof build>[0] = { c0: symbol({ r: {} }) };
    for (let at = 1; at < 20; at += 1) {
      doubling[`c${at}`] = symbol({
        [`x${at}`]: instance(`c${at - 1}`),
        [`y${at}`]: instance(`c${at - 1}`),
      });
    }
    // The page holds an instance of the smallest only; the fragment's names the largest.
    const start = build({ c0: symbol({ r: {} }), top: instance('c0') });
    const large = build({ ...doubling });
    const body = bodyOf(copied(editorOn(start), ['top']));
    body.nodes.top!.symbol = 'c19';
    body.sources = Object.keys(doubling);
    body.sourceNodes = Object.fromEntries(
      Object.entries(large.nodes).map(([id, node]) => [
        id,
        { ...node, ...(node.type === 'symbol' ? { parent: '' } : {}) },
      ]),
    );
    refuses(editorOn(EMPTY), MARKER + JSON.stringify(body), 'editor.expansion-limit', '/nodes/top');
  });

  it('answers the depth code for content nested too deep, without expanding it', () => {
    const deep = build({
      a: symbol(chain('g', 126, { nested: instance('b') })),
      b: symbol(chain('h', 127, { leaf: {} })),
      p: instance('a'),
    });
    const fits = copied(editorOn(deep), ['p']);
    // At the root of a page the frames just fit; three groups more in the carried `b` do not.
    ok(editorOn(EMPTY), paste(fits));
    const over = changed(fits, ({ sourceNodes }) => {
      for (const id of ['x', 'y', 'z']) {
        const { parent } = sourceNodes.leaf as { parent: string };
        sourceNodes[id] = { ...sourceNodes.h1, id, name: id, parent, children: ['leaf'] };
        sourceNodes[parent]!.children = [id];
        sourceNodes.leaf!.parent = id;
      }
    });
    refuses(editorOn(EMPTY), over, 'document.invalid-field', '/nodes/p/parent');
  });
});
