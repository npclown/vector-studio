import { overridePath, type DocumentV8, type InstanceNodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { createEditor, type Command, type Editor } from '../../packages/editor-core/src/index.js';
import { projectPage, SceneProjector } from '../../packages/editor-core/src/projector.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { applyEdit } from '../../packages/editor-core/src/edits.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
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
import {
  base,
  box,
  BUTTON,
  drawn,
  property,
  run,
  shown,
  text,
} from '../support/v122-properties.js';

// V-122 unit U5 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, section
// 6): what property values show (V122-A23) and the property commands (V122-A24).

const key = (...ids: string[]) => overridePath(ids);
const value = (id: string, name: string, to: unknown, node?: string): Command =>
  ({
    type: 'setInstanceProperty',
    id,
    property: name,
    value: to,
    ...(node === undefined ? {} : { node }),
  }) as Command;
const runsOf = (document: DocumentV8, id: string, name: string) =>
  (shown(document, id, name) as { runs?: unknown }).runs;
const held = (editor: Editor, id: string) => nodeOf(editor, id) as InstanceNodeV8;
const propertiesOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as { properties?: unknown }).properties;
const refsOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as { propertyRefs?: unknown }).propertyRefs;

describe('V122-A23 what a property value shows (V122-P4)', () => {
  it('no value leaves every layer as it is', () => {
    const plain = base();
    const bare = JSON.parse(JSON.stringify(plain)) as { nodes: Record<string, object> };
    for (const node of Object.values(bare.nodes) as Record<string, unknown>[]) {
      delete node.propertyRefs;
      if (node.type !== 'instance') delete node.properties;
    }
    for (const id of ['one', 'big', 'small']) {
      expect(drawn(plain, id)).toEqual(drawn(bare as unknown as DocumentV8, id));
    }
  });

  it('a boolean hides and shows a layer and a nested instance', () => {
    const editor = editorOn(base({ dotS: { visible: false } }));
    expect(shown(documentOf(editor), 'small', 'dotS').visible).toBe(false);
    ok(editor, value('small', 'v', true));
    expect(shown(documentOf(editor), 'small', 'dotS').visible).toBe(true);
    ok(editor, value('one', 'b', false));
    expect(shown(documentOf(editor), 'one', 'ico').visible).toBe(false);
    expect(shown(documentOf(editor), 'two', 'ico').visible).toBe(true);
  });

  it("a text takes the first run's style, in every layer that refers to it", () => {
    const editor = editorOn(base());
    oneStep(editor, value('one', 't', 'Stop'));
    const document = documentOf(editor);
    expect(runsOf(document, 'one', 'label')).toEqual([run('Stop', { size: 12 })]);
    expect(runsOf(document, 'one', 'hint')).toEqual([run('Stop')]);
    expect(runsOf(document, 'two', 'label')).toHaveLength(2);
  });

  it('and the lists of its paragraphs (V70-S5)', () => {
    const list = (kind: string) => ({ list: kind });
    const document = base({
      label: text([run('a\nb')], {
        name: 'label',
        id: 'label',
        parent: 'button',
        paragraphs: [list('bullet'), list('number')],
        propertyRefs: { text: 't' },
      }),
      one: { properties: { t: 'x\ny\nz' } },
    });
    const editor = editorOn(document);
    expect(shown(documentOf(editor), 'one', 'label')).toMatchObject({
      paragraphs: [list('bullet'), list('number'), list('number')],
    });
  });

  it('a swap shows the component, at its size where the layer had the size of its own', () => {
    const document = base({
      one: { properties: { s: { symbol: 'star' } } },
      big: { overrides: { btn: { properties: { s: { symbol: 'star' } } } } },
    });
    const editor = editorOn(document);
    expect(shown(documentOf(editor), 'one', 'ico')).toMatchObject({
      symbol: 'star',
      frame: { width: 30, height: 30 },
    });
    expect(shown(documentOf(editor), 'one', key('ico', 'dot2'))).toBeDefined();
    // The card instance is twice as large.
    expect(shown(documentOf(editor), 'big', key('btn', 'ico'))).toMatchObject({
      symbol: 'star',
      frame: { width: 60, height: 60 },
    });
    const resized = editorOn(
      base({ ico: { frame: box(0, 0, 50, 10) }, one: { properties: { s: { symbol: 'star' } } } }),
    );
    expect(shown(documentOf(resized), 'one', 'ico').frame).toMatchObject({ width: 50, height: 10 });
  });

  it('an override of any holder wins over a value of any holder (V122-Q7)', () => {
    const outer = { t: 'Outer', b: true, s: { symbol: 'star' } };
    const own = {
      overrides: { ico: { visible: false, symbol: 'icon' } },
      textOverrides: { label: { runs: [run('Own')] } },
    };
    const one = editorOn(base({ one: { properties: outer, ...own } }));
    expect(shown(documentOf(one), 'one', 'ico')).toMatchObject({ visible: false, symbol: 'icon' });
    expect(runsOf(documentOf(one), 'one', 'label')).toEqual([run('Own')]);
    expect(runsOf(documentOf(one), 'one', 'hint')).toEqual([run('Outer')]);
    // The inner instance's own overrides, against the values the card instance gives.
    const card = editorOn(base({ btn: own, big: { overrides: { btn: { properties: outer } } } }));
    expect(shown(documentOf(card), 'big', key('btn', 'ico'))).toMatchObject({
      visible: false,
      symbol: 'icon',
    });
    expect(runsOf(documentOf(card), 'big', key('btn', 'hint'))).toMatchObject([{ text: 'Outer' }]);
    expect(runsOf(documentOf(card), 'big', key('btn', 'label'))).toMatchObject([{ text: 'Own' }]);
  });

  it('the outermost value wins for each property', () => {
    const document = base({
      btn: { properties: { t: 'Inner', b: false } },
      big: { overrides: { btn: { properties: { t: 'Outer' } } } },
    });
    const editor = editorOn(document);
    expect(runsOf(documentOf(editor), 'big', key('btn', 'hint'))).toMatchObject([
      { text: 'Outer' },
    ]);
    expect(shown(documentOf(editor), 'big', key('btn', 'ico')).visible).toBe(false);
  });

  it('a property of a set applies in each variant', () => {
    const editor = editorOn(base({ small: { properties: { v: false } } }));
    expect(shown(documentOf(editor), 'small', 'dotS').visible).toBe(false);
    ok(editor, { type: 'setInstanceVariant', id: 'small', values: { Size: 'L' } });
    expect(shown(documentOf(editor), 'small', 'dotL').visible).toBe(false);
  });

  it('a value for no property, or of another type, has no effect', () => {
    const odd = base({ one: { properties: { zz: false, t: false, b: 'a', s: true } } });
    expect(drawn(odd, 'one')).toEqual(drawn(base(), 'one'));
    const wrong = base({
      label: { propertyRefs: { text: 'b', visible: 't' } },
      one: { properties: { b: false, t: 'x' } },
    });
    expect(shown(wrong, 'one', 'label')).toMatchObject({
      visible: true,
      runs: [{ text: 'Go' }, {}],
    });
  });

  it('the renderer follows a value, a reference and a removed property', () => {
    const renderer = new RecordingRenderer('supported', {
      paints: 'gradient',
      groupOpacity: 'supported',
      textNodes: 'supported',
    });
    const expansions = new ExpansionCache();
    const custom = () => null;
    let document = documentOf(editorOn(base()));
    const projector = new SceneProjector(renderer, custom, () => {}, expansions);
    projector.replace(document, 'page-1');
    const steps: Command[] = [
      value('small', 'v', false),
      value('big', 's', { symbol: 'star' }, 'btn'),
      { type: 'setPropertyRef', node: 'ico', field: 'symbol', property: null },
      { type: 'removeComponentProperty', id: 'chips', property: 'v' },
    ];
    for (const command of steps) {
      const result = applyEdit(document, command as never, {
        ids: () => 'new',
        activePage: 'page-1',
        expansions,
      });
      if (!result.ok) throw new Error(result.code);
      const before = document;
      ({ document } = result);
      projector.change(document, 'page-1', result.touched);
      const fresh = projectPage(document, 'page-1', custom);
      expect(fresh.nodes).not.toEqual(projectPage(before, 'page-1', custom).nodes);
      const scene = renderer.mirror.readRetainedScene()!;
      expect(scene.nodes.length).toBe(fresh.nodes.size);
      for (const [id, snapshot] of fresh.nodes) expect(scene.getNode(id)).toEqual(snapshot);
    }
  });
});

describe('V122-A24 the definition commands (V122-P5)', () => {
  const add = (id: unknown, name: unknown, kind: unknown = 'boolean') =>
    ({ type: 'addComponentProperty', id, name, kind }) as Command;
  const rename = (id: unknown, name: unknown, to: unknown) =>
    ({ type: 'renameComponentProperty', id, property: name, name: to }) as Command;
  const remove = (id: unknown, name: unknown) =>
    ({ type: 'removeComponentProperty', id, property: name }) as Command;

  it('adds one to a symbol, a set and through a variant, on any page', () => {
    const editor = editorOn(
      build(
        { a: symbol({}) },
        { set: { type: 'symbolSet', children: { v: symbol({}, { variant: { Size: 'S' } }) } } },
      ),
    );
    expect(oneStep(editor, add('a', 'Label', 'text'))).toEqual(['n1']);
    expect(oneStep(editor, add('set', 'Icon'))).toEqual(['n2']);
    expect(oneStep(editor, add('v', 'Kind', 'instanceSwap'))).toEqual(['n3']);
    expect(propertiesOf(editor, 'a')).toEqual([property('n1', 'Label', 'text')]);
    expect(propertiesOf(editor, 'set')).toEqual([
      property('n2', 'Icon'),
      property('n3', 'Kind', 'instanceSwap'),
    ]);
    expect(propertiesOf(editor, 'v')).toBeUndefined();
  });

  it('answers its codes in order', () => {
    const editor = editorOn(base());
    const bad = 'editor.invalid-command';
    fails(editor, add(1, 'A'), bad, '/id');
    fails(editor, add('zz', 1), bad, '/name');
    fails(editor, add('zz', 'A', 'number'), bad, '/kind');
    expect(editor.execute(add('zz', ''))).toEqual({ ok: false, code: 'editor.unknown-node' });
    expect(editor.execute(add('dot', ''))).toEqual({ ok: false, code: 'editor.not-a-symbol' });
    expect(editor.execute(add('one', ''))).toEqual({ ok: false, code: 'editor.not-a-symbol' });
    const field = 'document.invalid-field';
    fails(editor, add('button', ''), field, '/nodes/button/properties/3/name');
    fails(editor, add('button', 'Icon'), field, '/nodes/button/properties/3');
    fails(editor, add('chipS', 'Size'), field, '/nodes/chips/properties/1');
    const full = Array.from({ length: 64 }, (_, i) => property(`p${i}`, `P${i}`));
    const filled = editorOn(base({ button: { properties: full } }));
    fails(filled, add('button', ''), 'editor.invalid-property', '/name');

    fails(editor, rename('button', 't', 1), bad, '/name');
    fails(editor, rename('button', 1, 'A'), bad, '/property');
    expect(editor.execute(rename('zz', 't', ''))).toEqual({
      ok: false,
      code: 'editor.unknown-node',
    });
    expect(editor.execute(rename('dot', 't', ''))).toEqual({
      ok: false,
      code: 'editor.not-a-symbol',
    });
    fails(editor, rename('button', 'zz', ''), 'editor.invalid-property', '/property');
    fails(editor, rename('button', 't', '\n'), field, '/nodes/button/properties/0/name');
    // The later of the two entries, as a load reports it.
    fails(editor, rename('button', 't', 'Icon'), field, '/nodes/button/properties/1');
    fails(editor, rename('button', 's', 'Icon'), field, '/nodes/button/properties/2');
    fails(editor, rename('chips', 'v', 'Size'), field, '/nodes/chips/properties/0');

    fails(editor, remove('button', null), bad, '/property');
    expect(editor.execute(remove('zz', 't'))).toEqual({ ok: false, code: 'editor.unknown-node' });
    expect(editor.execute(remove('one', 't'))).toEqual({ ok: false, code: 'editor.not-a-symbol' });
    fails(editor, remove('button', 'zz'), 'editor.invalid-property', '/property');
  });

  it('draws an ID that no node, page or property has', () => {
    const drawing = (...ids: string[]) =>
      createEditor({ document: base(), ids: () => ids.shift() ?? 'button' });
    expect(ok(drawing('one', 'page-1', 'v', 't', 'free'), add('star', 'A'))).toEqual(['free']);
    expect(drawing().execute(add('star', 'A'))).toEqual({ ok: false, code: 'editor.duplicate-id' });
    fails(drawing('x'.repeat(65)), add('star', 'A'), 'editor.invalid-property', '/id');
  });

  describe('V122-A31 with a reference to the new property', () => {
    const withRef = (id: unknown, name: unknown, kind: unknown, ref: unknown) =>
      ({ type: 'addComponentProperty', id, name, kind, ref }) as Command;

    it.each([
      ['text', 'text', 'label', { text: 'n1' }],
      ['visible', 'boolean', 'label', { text: 't', visible: 'n1' }],
      ['symbol', 'instanceSwap', 'ico', { visible: 'b', symbol: 'n1' }],
      ['visible', 'boolean', 'ico', { visible: 'n1', symbol: 's' }],
    ])('%s: as the two commands in turn, in one step', (field, kind, node, refs) => {
      const editor = editorOn(base({ one: { properties: { b: false } } }));
      expect(oneStep(editor, withRef('button', 'New', kind, { node, field }))).toEqual(['n1']);
      expect(refsOf(editor, node)).toEqual(refs);
      const turns = editorOn(base({ one: { properties: { b: false } } }));
      ok(turns, add('button', 'New', kind));
      ok(turns, { type: 'setPropertyRef', node, field, property: 'n1' } as Command);
      expect(textOf(editor)).toBe(textOf(turns));
      expect(drawn(documentOf(editor), 'one')).toEqual(drawn(documentOf(turns), 'one'));
      // The boolean value still hides the icon only while the icon follows its property.
      expect(shown(documentOf(editor), 'one', 'ico').visible).toBe(
        node === 'ico' && field === 'visible',
      );
    });

    it.each(['chips', 'chipS', 'chipL'])('through %s for a layer of a variant', (id) => {
      const editor = editorOn(base());
      oneStep(editor, withRef(id, 'New', 'boolean', { node: 'dotS', field: 'visible' }));
      expect(propertiesOf(editor, 'chips')).toEqual([property('v', 'Dot'), property('n1', 'New')]);
      expect(refsOf(editor, 'dotS')).toEqual({ visible: 'n1' });
      expect(refsOf(editor, 'dotL')).toEqual({ visible: 'v' });
    });

    it('a reference to no property is not taken for the new one', () => {
      const orphan = { propertyRefs: { visible: 'pending-property-1' } };
      const editor = editorOn(base({ label: orphan }));
      ok(editor, withRef('button', 'New', 'text', { node: 'label', field: 'text' }));
      expect(refsOf(editor, 'label')).toEqual({ text: 'n1', visible: 'pending-property-1' });
    });

    it('an undefined one is none', () => {
      const editor = editorOn(base());
      ok(editor, withRef('star', 'New', 'boolean', undefined));
      expect(propertiesOf(editor, 'star')).toEqual([property('n1', 'New')]);
    });

    it('answers its codes in order and draws no ID', () => {
      let draws = 0;
      const drawing = (document: DocumentV8) =>
        createEditor({ document, ids: () => `drawn-${(draws += 1)}` });
      const paged = JSON.parse(JSON.stringify(base())) as {
        pages: { id: string; children: string[] }[];
        nodes: Record<string, object>;
      };
      paged.pages.push({ ...paged.pages[0]!, id: 'page-2', children: ['far'] });
      const far = build({ far: symbol({ deep: {} }) });
      for (const id of ['far', 'deep']) paged.nodes[id] = { ...far.nodes[id]! };
      paged.nodes.far = { ...paged.nodes.far, parent: 'page-2' };
      const editor = drawing(paged as unknown as DocumentV8);
      const bad = 'editor.invalid-command';
      const at = { node: 'label', field: 'text' };
      fails(editor, withRef('zz', 'A', 'number', null), bad, '/kind');
      fails(editor, withRef('zz', 'A', 'text', null), bad, '/ref');
      fails(editor, withRef('zz', 'A', 'text', 'label'), bad, '/ref');
      fails(editor, withRef('zz', 'A', 'text', { field: 1 }), bad, '/ref/node');
      for (const field of [undefined, 'opacity', 'toString']) {
        fails(editor, withRef('zz', 'A', 'text', { ...at, field }), bad, '/ref/field');
      }
      expect(editor.execute(withRef('zz', 'A', 'text', at))).toEqual({
        ok: false,
        code: 'editor.unknown-node',
      });
      const refused = 'editor.invalid-property';
      fails(
        editor,
        withRef('button', 'Icon', 'text', { ...at, node: 'zz' }),
        'document.invalid-field',
        '/nodes/button/properties/3',
      );
      for (const node of ['zz', 'deep', key('btn', 'label')]) {
        const command = withRef('button', 'A', 'text', { ...at, node });
        fails(editor, command, 'editor.unknown-node', '/ref/node');
      }
      // A layer elsewhere, before a field that does not fit it either.
      for (const node of ['btn', 'one', 'button', 'chips', 'dot']) {
        fails(editor, withRef('button', 'A', 'text', { ...at, node }), refused, '/ref/node');
      }
      fails(editor, withRef('button', 'A', 'text', { ...at, node: 'ico' }), refused, '/ref/field');
      fails(editor, withRef('button', 'A', 'boolean', at), refused, '/kind');
      const full = Array.from({ length: 64 }, (_, i) => property(`p${i}`, `P${i}`));
      fails(
        drawing(base({ button: { properties: full } })),
        withRef('button', '', 'text', { ...at, node: 'zz' }),
        refused,
        '/name',
      );
      expect(draws).toBe(0);
    });

    it('a refusal by the caps draws no ID', () => {
      // Instances that show a small component through the property stay under the cap; without it
      // each shows the large one.
      const many = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`r${i}`, {}]));
      const users = Object.fromEntries(
        Array.from({ length: 110 }, (_, i) => [
          `i${i}`,
          instance('holder', { properties: { p: { symbol: 'small' } } }),
        ]),
      );
      const document = build({
        large: symbol(many),
        small: symbol({ only: {} }),
        holder: symbol(
          { slot: instance('large', { propertyRefs: { symbol: 'p' } }) },
          { properties: [property('p', 'Swap', 'instanceSwap')] },
        ),
        ...users,
      });
      let draws = 0;
      const editor = createEditor({ document, ids: () => `drawn-${(draws += 1)}` });
      const before = documentOf(editor);
      const ref = { node: 'slot', field: 'symbol' };
      expect(editor.execute(withRef('holder', 'New', 'instanceSwap', ref))).toMatchObject({
        ok: false,
        code: 'editor.expansion-limit',
      });
      expect(documentOf(editor)).toBe(before);
      expect(draws).toBe(0);
    });
  });

  it('renames a property, the same name records no step', () => {
    const editor = editorOn(base({ one: { properties: { b: false } } }));
    oneStep(editor, rename('button', 'b', 'Badge'));
    expect(propertiesOf(editor, 'button')).toEqual([BUTTON[0], property('b', 'Badge'), BUTTON[2]]);
    expect(shown(documentOf(editor), 'one', 'ico').visible).toBe(false);
    const document = documentOf(editor);
    expect(ok(editor, rename('button', 'b', 'Badge'))).toEqual([]);
    expect(documentOf(editor)).toBe(document);
  });

  it('removes a property with its references and values, on every page', () => {
    const values = { b: false, s: { symbol: 'star' }, t: 'a' };
    const document = base({
      one: {
        properties: values,
        overrides: { [key('ico', 'dot2')]: { opacity: 0.5 } },
      },
      btn: { properties: values },
      big: { overrides: { btn: { properties: { s: { symbol: 'star' } } } } },
      small: { properties: { s: 'kept' } },
    });
    const editor = editorOn(document);
    oneStep(editor, remove('button', 's'));
    expect(propertiesOf(editor, 'button')).toEqual(BUTTON.slice(0, 2));
    expect(refsOf(editor, 'ico')).toEqual({ visible: 'b' });
    expect(held(editor, 'one').properties).toEqual({ b: false, t: 'a' });
    expect(held(editor, 'btn').properties).toEqual({ b: false, t: 'a' });
    expect(held(editor, 'big').overrides).toBeUndefined();
    expect(held(editor, 'small').properties).toEqual({ s: 'kept' });
    // The key below the icon follows it back to its own component.
    expect(held(editor, 'one').overrides).toEqual({ [key('ico', 'dot')]: { opacity: 0.5 } });
    oneStep(editor, remove('button', 't'));
    expect(refsOf(editor, 'label')).toBeUndefined();
    oneStep(editor, remove('chipL', 'v'));
    expect(propertiesOf(editor, 'chips')).toBeUndefined();
    expect(refsOf(editor, 'dotS')).toBeUndefined();
    expect(refsOf(editor, 'dotL')).toBeUndefined();
  });

  it('a value in a path key stays when its property goes, without effect', () => {
    const outer = symbol({ inner: instance('card') }, { frame: box(0, 0, 200, 100) });
    const document = base();
    const extra = build({
      outer,
      far: instance('outer', { overrides: { [key('inner', 'btn')]: { properties: { t: 'x' } } } }),
    });
    const editor = editorOn({
      ...document,
      pages: [
        { ...document.pages[0]!, children: [...document.pages[0]!.children, 'outer', 'far'] },
      ],
      nodes: {
        ...document.nodes,
        ...(JSON.parse(JSON.stringify(extra.nodes)) as DocumentV8['nodes']),
      },
    });
    oneStep(editor, remove('button', 't'));
    expect(held(editor, 'far').overrides).toEqual({
      [key('inner', 'btn')]: { properties: { t: 'x' } },
    });
    expect(runsOf(documentOf(editor), 'far', key('inner', 'btn', 'label'))).toHaveLength(2);
  });
});

describe('V122-A24 the reference and value commands (V122-P6)', () => {
  const ref = (node: unknown, field: unknown, to: unknown) =>
    ({ type: 'setPropertyRef', node, field, property: to }) as Command;

  it('writes and removes a reference', () => {
    const editor = editorOn(base({ one: { properties: { b: false } } }));
    oneStep(editor, ref('label', 'visible', 'b'));
    expect(refsOf(editor, 'label')).toEqual({ text: 't', visible: 'b' });
    expect(shown(documentOf(editor), 'one', 'label').visible).toBe(false);
    const document = documentOf(editor);
    ok(editor, ref('label', 'visible', 'b'));
    ok(editor, ref('dot', 'visible', null));
    expect(documentOf(editor)).toBe(document);
    oneStep(editor, ref('label', 'text', null));
    oneStep(editor, ref('label', 'visible', null));
    expect(nodeOf(editor, 'label')).not.toHaveProperty('propertyRefs');
    oneStep(editor, ref('dotS', 'visible', null));
  });

  it('answers its codes in order', () => {
    const editor = editorOn(base());
    const bad = 'editor.invalid-command';
    fails(editor, ref(1, 'x', 1), bad, '/node');
    fails(editor, ref('zz', 'opacity', 1), bad, '/field');
    fails(editor, ref('zz', 'toString', null), bad, '/field');
    fails(editor, ref('zz', 'text', 1), bad, '/property');
    expect(editor.execute(ref('zz', 'text', 'zz'))).toEqual({
      ok: false,
      code: 'editor.unknown-node',
    });
    const code = 'editor.invalid-property';
    for (const id of ['one', 'button', 'chips'])
      fails(editor, ref(id, 'text', 'zz'), code, '/node');
    fails(editor, ref('ico', 'text', 'zz'), code, '/field');
    fails(editor, ref('label', 'symbol', 's'), code, '/field');
    fails(editor, ref('label', 'text', 'zz'), code, '/property');
    fails(editor, ref('label', 'text', 'b'), code, '/property');
    fails(editor, ref('dotS', 'visible', 'b'), code, '/property');
    ok(editor, { type: 'addPage', name: 'Two' });
    const [, second] = documentOf(editor).pages;
    ok(editor, { type: 'setActivePage', id: second!.id });
    expect(editor.execute(ref('label', 'text', 't'))).toEqual({
      ok: false,
      code: 'editor.unknown-node',
    });
    expect(editor.execute(value('one', 't', 'a'))).toEqual({
      ok: false,
      code: 'editor.unknown-node',
    });
  });

  it('writes and removes a value, of the instance and of a nested one', () => {
    const editor = editorOn(base());
    const start = textOf(editor);
    oneStep(editor, value('one', 't', ''));
    oneStep(editor, value('one', 'b', false));
    expect(held(editor, 'one').properties).toEqual({ b: false, t: '' });
    oneStep(editor, value('big', 't', 'Deep', 'btn'));
    oneStep(editor, value('big', 'b', false, 'btn'));
    expect(held(editor, 'big').overrides).toEqual({ btn: { properties: { b: false, t: 'Deep' } } });
    expect(held(editor, 'big').properties).toBeUndefined();
    const document = documentOf(editor);
    ok(editor, value('one', 'b', false));
    ok(editor, value('one', 's', null));
    expect(documentOf(editor)).toBe(document);
    for (const name of ['t', 'b']) {
      oneStep(editor, value('one', name, null));
      oneStep(editor, value('big', name, null, 'btn'));
    }
    expect(textOf(editor)).toBe(start);
  });

  it('a set stands for its first variant', () => {
    const editor = editorOn(base());
    ok(editor, value('one', 's', { symbol: 'chips' }));
    expect(held(editor, 'one').properties).toEqual({ s: { symbol: 'chipS' } });
  });

  it('a swap moves the keys below it by layer path', () => {
    const editor = editorOn(
      base({
        one: { overrides: { [key('ico', 'dot')]: { opacity: 0.5 } } },
        big: { overrides: { [key('btn', 'ico', 'dot')]: { opacity: 0.5 } } },
      }),
    );
    const start = textOf(editor);
    oneStep(editor, value('one', 's', { symbol: 'star' }));
    expect(held(editor, 'one').overrides).toEqual({ [key('ico', 'dot2')]: { opacity: 0.5 } });
    oneStep(editor, value('big', 's', { symbol: 'star' }, 'btn'));
    expect(held(editor, 'big').overrides![key('btn', 'ico', 'dot2')]).toEqual({ opacity: 0.5 });
    ok(editor, value('one', 's', null));
    ok(editor, value('big', 's', null, 'btn'));
    expect(textOf(editor)).toBe(start);
  });

  it('answers its codes in order', () => {
    const editor = editorOn(base());
    const bad = 'editor.invalid-command';
    fails(editor, value(1 as never, 't', 1), bad, '/id');
    fails(editor, value('zz', 't', 1, 3 as never), bad, '/node');
    fails(editor, value('zz', 3 as never, 1), bad, '/property');
    for (const wrong of [1, undefined, {}, [], { symbol: 1 }, { symbol: 'star', x: 1 }]) {
      fails(editor, value('zz', 't', wrong), bad, '/value');
    }
    expect(editor.execute(value('zz', 't', 'a'))).toEqual({
      ok: false,
      code: 'editor.unknown-node',
    });
    expect(editor.execute(value('button', 't', 'a'))).toEqual({
      ok: false,
      code: 'editor.not-an-instance',
    });
    for (const node of ['zz', 'label', key('ico', 'dot'), '']) {
      fails(editor, value('one', 'zz', 'a', node), 'editor.invalid-override', '/node');
    }
    fails(editor, value('one', 'zz', 'a'), 'editor.invalid-property', '/property');
    fails(editor, value('one', 't', 'a', 'ico'), 'editor.invalid-property', '/property');
    fails(editor, value('one', 't', true), 'editor.invalid-property', '/value');
    fails(editor, value('one', 's', 'star'), 'editor.invalid-property', '/value');
    fails(editor, value('one', 's', { symbol: 'zz' }), 'editor.not-a-symbol', '/value');
    fails(editor, value('one', 's', { symbol: 'dot' }), 'editor.not-a-symbol', '/value');
    fails(editor, value('one', 't', '\ud800'), 'document.invalid-field', '/nodes/one/properties/t');
    fails(editor, value('btn', 's', { symbol: 'card' }), 'editor.symbol-cycle', '/value');
  });

  it('a swap that passes the caps is refused', () => {
    const grid = (name: string, of: string | null, count = 60) =>
      symbol(
        Object.fromEntries(
          Array.from({ length: count }, (_, i) => [`${name}${i}`, of === null ? {} : instance(of)]),
        ),
      );
    const document = base();
    const extra = build({ g1: grid('x', null), g2: grid('y', 'g1'), g3: grid('z', 'g2', 20) });
    const editor = editorOn({
      ...document,
      pages: [
        { ...document.pages[0]!, children: ['g1', 'g2', 'g3', ...document.pages[0]!.children] },
      ],
      nodes: { ...document.nodes, ...extra.nodes },
    });
    fails(editor, value('one', 's', { symbol: 'g3' }), 'editor.expansion-limit', '/nodes/one');
    fails(
      editor,
      value('big', 's', { symbol: 'g3' }, 'btn'),
      'editor.expansion-limit',
      '/nodes/big',
    );
    ok(editor, value('one', 's', { symbol: 'g2' }));
  });

  it('an override command leaves the values of a nested instance, its reset removes them', () => {
    const editor = editorOn(base({ big: { overrides: { btn: { properties: { t: 'a' } } } } }));
    const set = (props: object): Command => ({
      type: 'setInstanceOverride',
      id: 'big',
      node: 'btn',
      props,
    });
    oneStep(editor, set({ opacity: 0.5 }));
    expect(held(editor, 'big').overrides).toEqual({
      btn: { opacity: 0.5, properties: { t: 'a' } },
    });
    oneStep(editor, set({ opacity: 1 }));
    expect(held(editor, 'big').overrides).toEqual({ btn: { properties: { t: 'a' } } });
    fails(editor, set({ properties: {} }), 'editor.invalid-command', '/props/properties');
    oneStep(editor, { type: 'resetInstanceOverrides', id: 'big', node: 'btn' });
    expect(held(editor, 'big').overrides).toBeUndefined();
    ok(editor, value('one', 't', 'a'));
    const document = documentOf(editor);
    ok(editor, { type: 'resetInstanceOverrides', id: 'one' });
    expect(documentOf(editor)).toBe(document);
  });

  it('an override equal to what the value shows is none, one equal to the layer is kept', () => {
    const editor = editorOn(base({ one: { properties: { b: false } } }));
    const document = documentOf(editor);
    const show = (visible: boolean): Command => ({
      type: 'setInstanceOverride',
      id: 'one',
      node: 'ico',
      props: { visible },
    });
    ok(editor, show(false));
    expect(documentOf(editor)).toBe(document);
    ok(editor, show(true));
    expect(held(editor, 'one').overrides).toEqual({ ico: { visible: true } });
    expect(shown(documentOf(editor), 'one', 'ico').visible).toBe(true);
  });
});
