import {
  overridePath,
  parseDocument,
  type DocumentV8,
  type InstanceNodeV8,
} from '@vector-studio/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildExportScene,
  exportSceneToSvg,
  type ExportSource,
} from '../../packages/editor-core/src/export.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { createEditor, type Command, type Editor } from '../../packages/editor-core/src/index.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import {
  build,
  documentOf,
  editorOn,
  fails,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
  textOf,
} from '../support/v122-nested.js';
import { base, box, BUTTON, drawn, property, run, shown } from '../support/v122-properties.js';

// V-122 unit U5 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, section
// 6): what other commands do to properties, references and values (V122-A25), and what an instance
// with values draws against its detached copy (V122-A26).

type Spec = Parameters<typeof symbol>[0][string];
const key = (...ids: string[]) => overridePath(ids);
const held = (editor: Editor, id: string) => nodeOf(editor, id) as InstanceNodeV8;
const propertiesOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as { properties?: unknown }).properties;
const refsOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as { propertyRefs?: unknown }).propertyRefs;
const childrenOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as unknown as { children: string[] }).children;
const VALUES = { b: false, s: { symbol: 'star' }, t: 'Stop' };

/** `document` with more nodes on its first page. */
function plus(document: DocumentV8, more: Record<string, Spec>): DocumentV8 {
  const extra = JSON.parse(JSON.stringify(build(more))) as DocumentV8;
  const [first, ...rest] = document.pages;
  return {
    ...document,
    pages: [{ ...first!, children: [...first!.children, ...Object.keys(more)] }, ...rest],
    nodes: { ...document.nodes, ...extra.nodes },
  };
}
/** The text an editor wrote loads again and opens. */
function expectLoads(editor: Editor) {
  const written = textOf(editor);
  const result = parseDocument(written);
  expect(result.ok ? null : [result.code, result.path]).toBeNull();
  expect(textOf(editorOn(JSON.parse(written)))).toBe(written);
}
const move = (ids: string[], parent: string): Command => ({
  type: 'moveNodes',
  ids,
  parent,
  index: 0,
});

describe('V122-A25 values when an instance shows another component (V122-P7)', () => {
  const others = () =>
    plus(base({ one: { properties: { ...VALUES, zz: 'unknown' } } }), {
      // The same names, one of another type, under other IDs.
      named: symbol(
        { mark: { propertyRefs: { visible: 'x' } } },
        { properties: [property('x', 'Icon'), property('y', 'Label')] },
      ),
      // One ID and type of the button's under another name, one ID of another type.
      same: symbol(
        {},
        { properties: [property('b', 'Other'), property('t', 'Kind', 'instanceSwap')] },
      ),
    });
  const swap = (id: string, to: string): Command => ({ type: 'swapInstance', id, symbol: to });

  it('keeps by ID and type, else moves by name and type, else drops', () => {
    const editor = editorOn(others());
    oneStep(editor, swap('one', 'named'));
    expect(held(editor, 'one').properties).toEqual({ x: false });
    const second = editorOn(others());
    oneStep(second, swap('one', 'same'));
    expect(held(second, 'one').properties).toEqual({ b: false, t: { symbol: 'star' } });
    oneStep(second, swap('one', 'icon'));
    expect(held(second, 'one').properties).toBeUndefined();
  });

  it('a swap to a copy of the component keeps all it knows', () => {
    const editor = editorOn(others());
    const [copy] = ok(editor, { type: 'duplicateNodes', ids: ['button'] });
    expect(propertiesOf(editor, copy!)).toEqual(BUTTON);
    ok(editor, swap('one', copy!));
    expect(held(editor, 'one').properties).toEqual(VALUES);
  });

  it('a `symbol` override and a swap value carry those of the nested instance', () => {
    const document = others();
    (document.nodes as Record<string, unknown>).big = {
      ...document.nodes.big,
      overrides: { btn: { properties: VALUES } },
    };
    const editor = editorOn(document);
    oneStep(editor, {
      type: 'setInstanceOverride',
      id: 'big',
      node: 'btn',
      props: { symbol: 'named' },
    });
    expect(held(editor, 'big').overrides).toEqual({
      btn: { symbol: 'named', properties: { x: false } },
    });
    const swapped = editorOn(innerButton());
    ok(swapped, {
      type: 'setInstanceProperty',
      id: 'host1',
      property: 'k',
      value: { symbol: 'named' },
    });
    expect(held(swapped, 'host1')).toMatchObject({
      properties: { k: { symbol: 'named' } },
      overrides: { slot: { properties: { x: true } } },
    });
  });
  /** A host whose slot, a button, a property swaps; its instance sets a value of that button. */
  function innerButton(): DocumentV8 {
    return plus(others(), {
      host: symbol(
        { slot: instance('button', { propertyRefs: { symbol: 'k' }, frame: box(0, 0, 100, 40) }) },
        { properties: [property('k', 'Slot', 'instanceSwap')], frame: box(0, 0, 100, 40) },
      ),
      host1: instance('host', {
        frame: box(0, 0, 100, 40),
        overrides: { slot: { properties: { b: true, t: 'gone' } } },
      }),
    });
  }

  it('a variant switch keeps every value, one that names no property too', () => {
    const editor = editorOn(base({ small: { properties: { v: false, zz: 'a' } } }));
    ok(editor, { type: 'setInstanceVariant', id: 'small', values: { Size: 'L' } });
    expect(held(editor, 'small')).toMatchObject({
      symbol: 'chipL',
      properties: { v: false, zz: 'a' },
    });
  });

  it('unrelated components never share an ID, so a swap goes by name and type', () => {
    const editor = editorOn(build({ a: symbol({}), b: symbol({}), i: instance('a') }));
    const add = (id: string, name: string): Command => ({
      type: 'addComponentProperty',
      id,
      name,
      kind: 'text',
    });
    const [first] = ok(editor, add('a', 'Title'));
    const [other] = ok(editor, add('b', 'Note'));
    const [title] = ok(editor, add('b', 'Title'));
    expect(new Set([first, other, title]).size).toBe(3);
    ok(editor, { type: 'setInstanceProperty', id: 'i', property: first!, value: 'Hi' });
    ok(editor, swap('i', 'b'));
    expect(held(editor, 'i').properties).toEqual({ [title!]: 'Hi' });
  });
});

describe('V122-A25 definitions when a symbol enters or leaves a set', () => {
  it('a symbol that leaves takes what its subtree refers to, its instances draw as before', () => {
    const document = base({
      chips: { properties: [property('v', 'Dot'), property('w', 'Unused', 'text')] },
      small: { properties: { v: false } },
    });
    const editor = editorOn(document);
    const before = drawn(documentOf(editor), 'small');
    oneStep(editor, move(['chipS'], 'page-1'));
    expect(propertiesOf(editor, 'chipS')).toEqual([property('v', 'Dot')]);
    expect(propertiesOf(editor, 'chips')).toHaveLength(2);
    expect(refsOf(editor, 'dotS')).toEqual({ visible: 'v' });
    expect(drawn(documentOf(editor), 'small')).toEqual(before);
    expectLoads(editor);
    // Back again: the same property.
    oneStep(editor, move(['chipS'], 'chips'));
    expect(propertiesOf(editor, 'chips')).toHaveLength(2);
    expect(propertiesOf(editor, 'chipS')).toBeUndefined();
    expect(drawn(documentOf(editor), 'small')).toEqual(before);
  });

  it('a set left by its last variant goes, the variant keeps its properties', () => {
    const editor = editorOn(base());
    oneStep(editor, move(['chipS', 'chipL'], 'page-1'));
    expect(documentOf(editor).nodes).not.toHaveProperty('chips');
    expect(propertiesOf(editor, 'chipS')).toEqual([property('v', 'Dot')]);
    expect(propertiesOf(editor, 'chipL')).toEqual([property('v', 'Dot')]);
    expectLoads(editor);
  });

  /** Two free symbols with properties of the same ID, and a card with an instance of the second. */
  const pair = (first: object[], second: object[]) =>
    plus(base({ big: {} }), {
      p: symbol({ px: { propertyRefs: { visible: 'k' } } }, { properties: first }),
      q: symbol({ qx: { propertyRefs: { visible: 'k' } } }, { properties: second }),
      holder: symbol({ hq: instance('q', { properties: { k: false } }) }),
      p1: instance('p', { properties: { k: false } }),
      q1: instance('q', { properties: { k: false, zz: 'a' } }),
      h1: instance('holder', { overrides: { hq: { properties: { k: true } } } }),
    });
  const combine: Command = { type: 'combineAsVariants', ids: ['p', 'q'] };
  const LOOK = ['p1', 'q1', 'h1'];

  it('combining takes an equal entry once', () => {
    const editor = editorOn(
      pair([property('k', 'Mark')], [property('k', 'Mark'), property('l', 'More')]),
    );
    const before = LOOK.map((id) => drawn(documentOf(editor), id));
    const [set] = oneStep(editor, combine);
    expect(propertiesOf(editor, set!)).toEqual([property('k', 'Mark'), property('l', 'More')]);
    expect(propertiesOf(editor, 'p')).toBeUndefined();
    expect(held(editor, 'q1').properties).toEqual({ k: false, zz: 'a' });
    expect(LOOK.map((id) => drawn(documentOf(editor), id))).toEqual(before);
    expectLoads(editor);
  });

  it('renews a taken ID with its references and values, and suffixes a taken name', () => {
    const editor = editorOn(
      pair([property('k', 'Mark')], [property('k', 'Property 1'), property('l', 'Mark')]),
    );
    const before = LOOK.map((id) => drawn(documentOf(editor), id));
    const [set, ...more] = oneStep(editor, combine);
    expect([set, more]).toEqual(['n1', []]);
    // The set's ID is drawn first, then the property's.
    expect(propertiesOf(editor, 'n1')).toEqual([
      property('k', 'Mark'),
      property('n2', 'Property 1 2'),
      property('l', 'Mark 2'),
    ]);
    expect(refsOf(editor, 'px')).toEqual({ visible: 'k' });
    expect(refsOf(editor, 'qx')).toEqual({ visible: 'n2' });
    expect(held(editor, 'p1').properties).toEqual({ k: false });
    expect(held(editor, 'q1').properties).toEqual({ n2: false, zz: 'a' });
    expect(held(editor, 'hq').properties).toEqual({ n2: false });
    expect(held(editor, 'h1').overrides).toEqual({ hq: { properties: { n2: true } } });
    expect(LOOK.map((id) => drawn(documentOf(editor), id))).toEqual(before);
    expectLoads(editor);
  });

  it.each([[['c0', 'outer', 'inner']], [['c0', 'inner', 'outer']]])(
    'renews the IDs of two components at once, one swapped into the other: %j',
    (ids) => {
      const parts: Record<string, Spec> = {
        c0: symbol({}, { properties: [property('s', 'First'), property('m', 'Second')] }),
        outer: symbol(
          { slot: instance('icon', { propertyRefs: { symbol: 's' }, frame: box(0, 0, 20, 20) }) },
          { properties: [property('s', 'Slot', 'instanceSwap')] },
        ),
        inner: symbol(
          { mark: { propertyRefs: { visible: 'm' } } },
          { properties: [property('m', 'Mark')] },
        ),
      };
      const children = Object.fromEntries(ids.map((id) => [id, parts[id]!]));
      for (const command of [
        { type: 'combineAsVariants', ids } as Command,
        move(ids.slice(1), 'chips'),
      ]) {
        const editor = editorOn(
          plus(base({ chips: { properties: [property('s', 'First'), property('m', 'Second')] } }), {
            ...children,
            i: instance('outer', {
              properties: { s: { symbol: 'inner' } },
              overrides: { slot: { properties: { m: false } } },
            }),
          }),
        );
        const before = drawn(documentOf(editor), 'i');
        expect(shown(documentOf(editor), 'i', key('slot', 'mark')).visible).toBe(false);
        oneStep(editor, command);
        expect(drawn(documentOf(editor), 'i')).toEqual(before);
        expect(shown(documentOf(editor), 'i', key('slot', 'mark')).visible).toBe(false);
        expectLoads(editor);
      }
    },
  );

  it('a failed draw of the new ID changes nothing', () => {
    let count = 0;
    const editor = createEditor({
      document: pair([property('k', 'Mark')], [property('k', 'Sign')]),
      ids: () => (count++ === 0 ? 'set' : 'p'),
    });
    const before = documentOf(editor);
    expect(editor.execute(combine)).toEqual({ ok: false, code: 'editor.duplicate-id' });
    expect(documentOf(editor)).toBe(before);
  });

  it('refuses a merge past 64', () => {
    const many = (name: string) =>
      Array.from({ length: 33 }, (_, i) => property(`${name}${i}`, `${name}${i}`));
    const editor = editorOn(pair(many('a'), many('c')));
    fails(editor, combine, 'editor.invalid-property', '/properties');
    const moved = editorOn(
      plus(base({ chips: { properties: many('a') } }), {
        p: symbol({}, { properties: many('c') }),
      }),
    );
    fails(moved, move(['p'], 'chips'), 'editor.invalid-property', '/nodes/chips/properties');
  });

  it('a variant property name that a component property has is refused as on load', () => {
    const editor = editorOn(base());
    const updates = ['chipS', 'chipL'].map((id) => ({ id, variant: { Dot: id } }));
    fails(
      editor,
      { type: 'setVariantProperties', updates },
      'document.invalid-field',
      '/nodes/chips/properties/0',
    );
  });

  it('a pasted component merges into the set it lands in, with its instance', () => {
    const editor = editorOn(
      pair([property('k', 'Mark')], [property('v', 'Mark'), property('k', 'Sign')]),
    );
    ok(editor, { type: 'copy', ids: ['q'] });
    ok(editor, { type: 'setSelection', ids: ['chipS'] });
    const [copy] = oneStep(editor, { type: 'paste' });
    expect(nodeOf(editor, copy!).parent).toBe('chips');
    const [, renewed, ...rest] = propertiesOf(editor, 'chips') as { id: string }[];
    expect(renewed).toMatchObject({ name: 'Mark', type: 'boolean' });
    expect(renewed!.id).not.toBe('v');
    expect(rest).toEqual([property('k', 'Sign')]);
    expect(refsOf(editor, childrenOf(editor, copy!)[0]!)).toEqual({ visible: 'k' });
    expectLoads(editor);
  });
});

describe('V122-A25 references of a layer that moves, changes or is copied', () => {
  it('a layer that leaves every component loses them, with what is below it', () => {
    const document = plus(base(), {
      s: symbol(
        {
          g: {
            type: 'group',
            propertyRefs: { visible: 'k' },
            children: { r: { propertyRefs: { visible: 'k' } } },
          },
        },
        { properties: [property('k', 'Mark')] },
      ),
    });
    const editor = editorOn(document);
    ok(editor, move(['g'], 'button'));
    expect(refsOf(editor, 'g')).toEqual({ visible: 'k' });
    oneStep(editor, move(['g'], 'page-1'));
    expect(refsOf(editor, 'g')).toBeUndefined();
    expect(refsOf(editor, 'r')).toBeUndefined();
    expectLoads(editor);
  });

  it('a detached nested instance keeps `visible` only, its copies none', () => {
    const document = base({ btn: { propertyRefs: { visible: 'k', symbol: 'l' } } });
    const editor = editorOn(document);
    oneStep(editor, { type: 'detachInstances', ids: ['btn'] });
    expect(refsOf(editor, 'btn')).toEqual({ visible: 'k' });
    for (const id of childrenOf(editor, 'btn')) expect(refsOf(editor, id)).toBeUndefined();
    expectLoads(editor);
  });

  const line = {
    color: { r: 0, g: 0, b: 0, a: 1 },
    width: 2,
    cap: 'butt',
    join: 'miter',
    miterLimit: 4,
    dash: null,
  };
  it.each([
    ['one path', { fills: [] }],
    ['a group with the shape', {}],
    ['a group of two paths', { fills: [], moreStrokes: [{ ...line, width: 1 }] }],
  ])('outlined to %s, a layer follows its property and override as before', (_name, more) => {
    for (const look of [
      { properties: { v: false } },
      { properties: { v: true } },
      { properties: { v: false }, overrides: { dotS: { visible: true } } },
    ]) {
      const editor = editorOn(base({ dotS: { stroke: line, ...more }, small: look }));
      const visible = () =>
        shown(documentOf(editor), 'small', childrenOf(editor, 'chipS')[0]!).visible;
      const before = visible();
      oneStep(editor, { type: 'outlineStrokes', ids: ['dotS'] });
      const [whole] = childrenOf(editor, 'chipS');
      expect(whole).not.toBe('dotS');
      expect(refsOf(editor, whole!)).toEqual({ visible: 'v' });
      expect(visible()).toBe(before);
      // What is in the group never hides against the group.
      const node = nodeOf(editor, whole!) as { children?: string[] };
      for (const id of node.children ?? []) {
        expect(shown(documentOf(editor), 'small', id).visible).toBe(true);
      }
      expectLoads(editor);
    }
  });

  const fragmentOf = (editor: Editor, ids: string[]) => {
    ok(editor, { type: 'copy', ids });
    return editor.query({ type: 'clipboard' })!;
  };
  const bodyOf = (fragment: string) =>
    JSON.parse(fragment.slice(fragment.indexOf('\n') + 1)) as Record<
      'nodes' | 'sourceNodes',
      Record<string, Record<string, unknown>>
    >;

  it('a fragment holds references below a copied component only, and a variant with its properties', () => {
    const editor = editorOn(base());
    const loose = bodyOf(fragmentOf(editor, ['ico', 'label']));
    expect(JSON.stringify(loose.nodes)).not.toContain('propertyRefs');
    const whole = bodyOf(fragmentOf(editor, ['button']));
    expect(whole.nodes.button).toMatchObject({ properties: BUTTON });
    expect(whole.nodes.label).toMatchObject({ propertyRefs: { text: 't' } });
    const variant = bodyOf(fragmentOf(editor, ['chipS']));
    expect(variant.nodes.chipS).toMatchObject({ properties: [property('v', 'Dot')] });
    expect(variant.nodes.chipS).not.toHaveProperty('variant');
    const carried = bodyOf(fragmentOf(editor, ['small']));
    expect(carried.sourceNodes.chipS).toMatchObject({ properties: [property('v', 'Dot')] });
  });

  const filled = () =>
    base({
      one: { properties: VALUES },
      big: { overrides: { btn: { properties: VALUES } } },
      small: { properties: { v: false } },
    });

  it.each(['one', 'big', 'small'])('%s pastes linked by its content, with its values', (id) => {
    const editor = editorOn(filled());
    const target = editorOn(filled());
    const [pasted] = ok(target, { type: 'paste', text: fragmentOf(editor, [id]) });
    const { properties, overrides, symbol: source } = held(editor, id);
    expect(held(target, pasted!)).toMatchObject({
      symbol: source,
      ...(properties === undefined ? {} : { properties }),
      ...(overrides === undefined ? {} : { overrides }),
    });
    expectLoads(target);
  });

  it('a component whose properties differ is another one: the instance pastes detached', () => {
    const editor = editorOn(filled());
    const other = filled();
    (other.nodes as Record<string, unknown>).chips = {
      ...other.nodes.chips,
      properties: [property('v', 'Dot'), property('w', 'More')],
    };
    const target = editorOn(other);
    const [pasted] = ok(target, { type: 'paste', text: fragmentOf(editor, ['small']) });
    expect(nodeOf(target, pasted!).type).toBe('frame');
  });

  it.each(['one', 'big', 'small'])('%s pastes into an empty document as it looks', (id) => {
    const editor = editorOn(filled());
    const target = editorOn(build({}));
    const [pasted] = ok(target, { type: 'paste', text: fragmentOf(editor, [id]) });
    expect(drawn(documentOf(target), pasted!)).toEqual(drawn(documentOf(editor), id));
    const written = textOf(target);
    expect(written).not.toContain('propertyRefs');
    expect(written).not.toContain('"properties"');
    expect(written).not.toContain('"instance"');
  });

  it('a component pasted with an instance of it names the pasted components in the values', () => {
    const editor = editorOn(filled());
    const target = editorOn(build({}));
    const pasted = ok(target, {
      type: 'paste',
      text: fragmentOf(editor, ['icon', 'star', 'button', 'one']),
    });
    const [, star, button, one] = pasted;
    expect(propertiesOf(target, button!)).toEqual(BUTTON);
    expect(held(target, one!)).toMatchObject({
      symbol: button,
      properties: { ...VALUES, s: { symbol: star } },
    });
    expect(drawn(documentOf(target), one!)).toEqual(drawn(documentOf(editor), 'one'));
    expectLoads(target);
  });

  it('a v7 fragment with the new keys is refused at them', () => {
    const editor = editorOn(filled());
    const [marker, ...rest] = fragmentOf(editor, ['button']).split('\n');
    const body = JSON.parse(rest.join('\n')) as { schemaVersion: number };
    body.schemaVersion = 7;
    const result = editor.execute({ type: 'paste', text: `${marker}\n${JSON.stringify(body)}` });
    expect(result.ok).toBe(false);
  });

  it('deleting a component removes the swap values that name it, in one step', () => {
    const document = base({
      one: {
        properties: VALUES,
        overrides: { [key('ico', 'dot2')]: { opacity: 0.5 } },
      },
      big: { overrides: { btn: { properties: VALUES } } },
      btn: { properties: { s: { symbol: 'star' } } },
    });
    const editor = editorOn(document);
    oneStep(editor, { type: 'deleteNodes', ids: ['star'] });
    expect(held(editor, 'one')).toMatchObject({
      properties: { b: false, t: 'Stop' },
      overrides: { [key('ico', 'dot')]: { opacity: 0.5 } },
    });
    expect(held(editor, 'big').overrides).toEqual({ btn: { properties: { b: false, t: 'Stop' } } });
    expect(held(editor, 'btn').properties).toBeUndefined();
    expect(shown(documentOf(editor), 'one', 'ico')).toMatchObject({ symbol: 'icon' });
    expectLoads(editor);
  });

  it('deleting a component and the one a value shows leaves no reference to either', () => {
    const editor = editorOn(filled());
    oneStep(editor, { type: 'deleteNodes', ids: ['star', 'button'] });
    expect(textOf(editor)).not.toContain('"star"');
    expectLoads(editor);
  });
});

describe('V122-A26 an instance with values draws as its detached copy', () => {
  afterEach(() => vi.unstubAllGlobals());
  const port = createFakeTextLayout();
  const sourceOf = (document: DocumentV8): ExportSource => {
    const texts = new TextLayoutCache(port);
    return {
      document,
      pageId: 'page-1',
      custom: () => null,
      expansions: new ExpansionCache(),
      layout: (node) => texts.layout(node),
    };
  };

  it.each([
    ['boolean', { b: false }],
    ['text', { t: 'Stop\nnow' }],
    ['instance swap', { s: { symbol: 'star' } }],
    ['all three', { ...VALUES, b: true }],
  ])('%s', async (_name, properties) => {
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return new Proxy(
            { filter: 'none' },
            {
              get: (of, name) =>
                name === 'filter'
                  ? of.filter
                  : (...args: number[]) =>
                      name === 'getImageData'
                        ? { data: new Uint8ClampedArray(args[2]! * args[3]! * 4).fill(255) }
                        : undefined,
              set: () => true,
            },
          );
        }
      },
    );
    const editor = editorOn(
      base({ one: { properties }, big: { overrides: { btn: { properties } } } }),
    );
    const plain = documentOf(editorOn(base()));
    const svg = (document: DocumentV8, id: string) =>
      exportSceneToSvg(buildExportScene(sourceOf(document), [id])!);
    const pdf = async (document: DocumentV8, id: string) => {
      const scene = buildExportScene(sourceOf(document), [id]);
      const blob = await exportPdf({ query: () => scene } as unknown as Editor);
      return Buffer.from(await blob!.arrayBuffer()).toString('latin1');
    };
    for (const id of ['one', 'big']) {
      const before = documentOf(editor);
      const look = drawn(before, id);
      expect(look, id).not.toEqual(drawn(plain, id));
      // Level by level, until no instance is left in it.
      for (let next = [id]; next.length > 0;) {
        ok(editor, { type: 'detachInstances', ids: next });
        const { nodes } = documentOf(editor);
        next = childrenOf(editor, next[0]!).filter((child) => nodes[child]!.type === 'instance');
      }
      const after = documentOf(editor);
      expect(drawn(after, id)).toEqual(look);
      expect(svg(after, id)).toBe(svg(before, id));
      expect(await pdf(after, id)).toBe(await pdf(before, id));
    }
  });
});

/** Random values, overrides and swaps at two levels: every copy draws as its original. */
describe('V122-A25 random documents', () => {
  const generator = (seed: number) => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  it('detach, duplicate, paste, and entering and leaving a set keep the look', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const next = generator(seed * 7919);
      const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
      const values = () =>
        Object.fromEntries(
          Object.entries({
            b: next() < 0.5,
            s: { symbol: pick(['star', 'icon', 'chipS']) },
            t: pick(['', 'A', 'B\nC']),
          }).filter(() => next() < 0.5),
        );
      const icon = () => ({
        opacity: 0.75,
        ...(next() < 0.3 ? { visible: next() < 0.5 } : {}),
        ...(next() < 0.3 ? { symbol: pick(['star', 'icon']) } : {}),
      });
      // A key below the icon names a layer that the instance itself shows, as a command leaves it.
      const inner = () => {
        const properties: { s?: { symbol: string } } = values();
        const ico: { symbol?: string } = icon();
        const dot = { icon: 'dot', star: 'dot2', chipS: 'dotS' }[
          ico.symbol ?? properties.s?.symbol ?? 'icon'
        ]!;
        return {
          properties,
          overrides: { ico, ...(next() < 0.5 ? { [key('ico', dot)]: { opacity: 0.5 } } : {}) },
          textOverrides: next() < 0.3 ? { label: { runs: [run('Own')] } } : {},
        };
      };
      const document = plus(
        base({
          btn: inner(),
          one: inner(),
          two: inner(),
          big: {
            overrides: {
              btn: { properties: values() },
              [key('btn', 'ico')]: icon(),
            },
          },
        }),
        // Its property has the button's ID, but not its name.
        {
          rival: symbol(
            { rr: { propertyRefs: { visible: 'b' } } },
            { properties: [property('b', 'Rival')] },
          ),
        },
      );
      const start = JSON.stringify(document);
      const looks = (editor: Editor) =>
        ['one', 'two', 'big'].map((id) => drawn(documentOf(editor), id));
      const fresh = () => editorOn(JSON.parse(start));
      const original = fresh();
      const look = looks(original);
      const say = `seed ${seed}`;

      const set = fresh();
      const [combined] = ok(set, { type: 'combineAsVariants', ids: ['rival', 'button'] });
      expect(looks(set), say).toEqual(look);
      expectLoads(set);
      ok(set, move(['button'], 'page-1'));
      expect(looks(set), say).toEqual(look);
      ok(set, move(['button'], combined!));
      expect(looks(set), say).toEqual(look);

      for (const [index, id] of ['one', 'two', 'big'].entries()) {
        const detached = fresh();
        ok(detached, { type: 'detachInstances', ids: [id] });
        expect(drawn(documentOf(detached), id), say).toEqual(look[index]);
        expectLoads(detached);
        const target = editorOn(build({}));
        const [pasted] = ok(target, { type: 'paste', text: fragmentOf(original, [id]) });
        expect(drawn(documentOf(target), pasted!), say).toEqual(look[index]);
        const [linked] = ok(original, { type: 'paste' });
        expect(nodeOf(original, linked!).type).toBe('instance');
        const together = fresh();
        const copies = ok(together, {
          type: 'duplicateNodes',
          ids: ['icon', 'star', 'button', 'card', 'one', 'two', 'big'],
          offset: { x: 0, y: 0 },
        });
        expect(drawn(documentOf(together), copies[4 + index]!), say).toEqual(look[index]);
      }
    }
    // Above vitest's default of 5 s, which slow CI runners passed.
  }, 30_000);
  function fragmentOf(editor: Editor, ids: string[]) {
    ok(editor, { type: 'copy', ids });
    return editor.query({ type: 'clipboard' })!;
  }
});
