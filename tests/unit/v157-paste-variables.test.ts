import { readFileSync } from 'node:fs';
import path from 'node:path';
import { serializeDocument, type NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { createEditor, type Editor } from '../../packages/editor-core/src/index.js';
import {
  documentOf,
  fails,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
} from '../support/v122-nested.js';
import { autoLayout } from '../support/v78-layout-documents.js';
import { box, fill, valid } from '../support/v129-documents.js';
import { BLUE, frame, GREEN, rect, RED, run, TABLES, text } from '../support/v153-colours.js';
import { bound, editorOn, refs, styled, type Page, type Tables } from '../support/v157-styles.js';
import {
  copied,
  inked,
  onto,
  paste,
  read,
  set,
  variablesOf,
  view,
  write,
  type Json,
} from '../support/v157-variables.js';

// V-157 contract (docs/plans/viz-v157-paste-styles-across-files-contract.md), unit U2: V157-A05
// (variables in the clipboard fragment) and V157-A06 (variables and modes in the document they are
// pasted into). The numbers and letters are the cases of docs/evidence/v157/u2-value-rule.md.

/** What the bindings of a node name, by the place of the variable in the table. */
const places = (editor: Editor, id: string) =>
  Object.fromEntries(
    Object.entries(refs(nodeOf(editor, id))).map(([key, ref]) => [
      key,
      variablesOf(editor)!.items.findIndex(
        (item) => item.id === (ref as { variable: string }).variable,
      ),
    ]),
  );
const paintOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as unknown as { fills: { paint: object }[] }).fills[0]!.paint;
const childrenOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as unknown as { children: string[] }).children;
const modeOf = (editor: Editor, id: string) => {
  const own = (nodeOf(editor, id) as { variableMode?: string }).variableMode;
  return variablesOf(editor)?.modes.find(({ id: mode }) => mode === own)?.name ?? own;
};
const named = (editor: Editor, name: string): NodeV8 =>
  Object.values(documentOf(editor).nodes).find((node) => node.name === name)!;

describe('V157-A05 what a copy writes', () => {
  const variables = set('v', 'Light Dark*', {
    Spare: 'green green',
    Ink: '>Mid blue',
    Mid: 'red >Base',
    Base: 'green blue',
    See: '0.5 1',
    Say: 'text:Hi text:Yo',
    On: 'yes yes',
  });
  const page: Page = {
    a: inked('vInk', BLUE, { opacity: 1 }),
    t: text([run('Yo', BLUE)], { bindings: { characters: { variable: 'vSay' } } }),
    o: rect(RED, { bindings: { opacity: { variable: 'vSee' }, visible: { variable: 'vOn' } } }),
  };

  it('holds the named variables with the chains of their aliases, all modes and the active one', () => {
    const fragment = read(copied(variables, page));
    expect(Object.keys(fragment).at(-1)).toBe('tables');
    const document = JSON.parse(serializeDocument(styled({ variables }, page))) as {
      variables: { items: Json[] };
    };
    // As the document's own text has them, without the unused one.
    const items = document.variables.items.slice(1);
    expect(JSON.stringify(fragment.tables)).toBe(
      JSON.stringify({ variables: { ...document.variables, items } }),
    );
  });

  it('holds two variables that name each other in different modes', () => {
    const twins = set('v', 'Light* Dark', { P: '>Q red', Q: 'red >P', R: 'red red' });
    const { tables } = read(copied(twins, { a: inked('vP') }));
    expect(tables.variables.items.map(({ id }) => id)).toEqual(['vP', 'vQ']);
  });

  it('comes after the styles, and only adds the key to what a copy was before', () => {
    const both = { ...TABLES } as Tables;
    const source = editorOn(
      styled(both, {
        v: frame({ i: inked('ink') }, { variableMode: 'light' }),
        b: bound('brand'),
      }),
      's',
    );
    ok(source, { type: 'copy', ids: ['v'] });
    const { tables, ...rest } = read(source.query({ type: 'clipboard' })!);
    const before = readFileSync(
      path.resolve(import.meta.dirname, '../fixtures/v157/variable.txt'),
      'utf8',
    );
    expect(write(rest)).toBe(before);
    expect(tables.variables.items.map(({ id }) => id)).toEqual(['ink']);
    ok(source, { type: 'copy', ids: ['v', 'b'] });
    expect(Object.keys(read(source.query({ type: 'clipboard' })!).tables)).toEqual([
      'colorStyles',
      'variables',
    ]);
  });

  it('holds a variable that only a carried component names, and none for a mode alone', () => {
    const light = set('v', 'Light*', { V: 'red', W: 'red' });
    const inside = read(copied(light, { s: symbol({ in: inked('vV') }), i: instance('s') }, 'i'));
    expect(Object.keys(inside.nodes)).toEqual(['i']);
    expect(inside.tables.variables.items.map(({ id }) => id)).toEqual(['vV']);
    const alone = read(copied(light, { f: frame({}, { variableMode: 'vlight0' }) }));
    expect(alone).not.toHaveProperty('tables');
  });
});

describe('V157-A05 what a paste refuses', () => {
  const FIELD = 'document.invalid-field';
  const variables = set('v', 'Light* Dark', { V: 'red >W', W: 'blue blue', N: '1 1' });
  const page: Page = {
    a: inked('vV'),
    n: rect(RED, { opacity: 1, bindings: { opacity: { variable: 'vN' } } }),
  };
  type Set = ReturnType<typeof read>['tables']['variables'];
  const refused = (change: (set: Set) => void, code: string, at: string) => {
    const fragment = read(copied(variables, page));
    change(fragment.tables.variables);
    const target = onto(set('b', 'Light*', { V: 'red' }));
    fails(target, { type: 'paste', text: write(fragment) }, code, `/tables/variables${at}`);
    expect(target.drawn()).toBe(0);
  };
  const values = (variables: Set, at: number) => variables.items[at]!.values as Json;

  it('a variable that nothing names, or only a binding of another kind', () => {
    refused(
      (v) => void v.items.push({ ...v.items[1], id: 'lone', name: 'Lone' }),
      FIELD,
      '/items/3',
    );
    const fragment = read(copied(variables, page));
    fragment.nodes.n!.bindings = { effectStyle: { style: 'vN' } };
    fails(onto(), { type: 'paste', text: write(fragment) }, FIELD, '/tables/variables/items/2');
  });

  it('an alias of another type, a loop and an alias of nothing', () => {
    const ALIAS = '/items/0/values/vdark1';
    for (const [alias, code] of [
      ['vN', FIELD],
      ['vV', FIELD],
      ['none', 'document.dangling-reference'],
    ] as const) {
      refused((v) => void (values(v, 0).vdark1 = { alias }), code, ALIAS);
    }
  });

  it('a mode without a value, an unknown active mode and lists that are empty', () => {
    refused((v) => void delete values(v, 1).vdark1, FIELD, '/items/1/values');
    refused((v) => void (v.mode = 'vV'), 'document.dangling-reference', '/mode');
    refused((v) => void (v.modes = []), FIELD, '/modes');
    refused((v) => void (v.items = []), FIELD, '/items');
  });

  it('an ID twice before a loop, and the ID of a node', () => {
    const DUPLICATE = 'document.duplicate-id';
    refused(
      (v) => {
        values(v, 0).vdark1 = { alias: 'vV' };
        v.items[2]!.id = 'vW';
      },
      DUPLICATE,
      '/items/2/id',
    );
    refused((v) => void (v.modes[1]!.id = 'a'), FIELD, '/items/0/values');
    refused(
      (v) => {
        v.modes[1]!.id = 'a';
        for (const item of v.items) {
          const { vlight0, vdark1 } = item.values as Json;
          item.values = { vlight0, a: vdark1 };
        }
      },
      DUPLICATE,
      '/modes/1/id',
    );
  });
});

describe('V157-A06 which variable and mode an entry becomes', () => {
  const LD = 'Light* Dark';
  type Case = readonly [
    name: string,
    from: Tables['variables'],
    bindings: string,
    to: Tables['variables'],
    after: readonly string[],
    places: readonly number[],
  ];
  const cases: readonly Case[] = [
    ['1 no variables', set('v', LD, { V: 'red blue' }), 'V', undefined, [LD, 'V red blue'], [0]],
    [
      '2 no variables, the second mode active',
      set('v', 'Light Dark*', { V: 'red blue' }),
      'V',
      undefined,
      ['Light Dark*', 'V red blue'],
      [0],
    ],
    [
      '3 an equal one with the modes in another order',
      set('v', LD, { V: 'red blue' }),
      'V',
      set('b', 'Dark* Light', { V: 'blue red' }),
      ['Dark* Light', 'V blue red'],
      [0],
    ],
    [
      '4 another value in one mode',
      set('v', LD, { V: 'red blue' }),
      'V',
      set('b', LD, { V: 'red green' }),
      [LD, 'V red green', 'V red blue'],
      [1],
    ],
    [
      '5 an alias and a plain value',
      set('v', 'Light*', { V: '>W', W: 'red' }),
      'V',
      set('b', 'Light*', { V: 'red' }),
      ['Light*', 'V red'],
      [0],
    ],
    [
      '5b a plain value and an alias',
      set('v', 'Light*', { V: 'red' }),
      'V',
      set('b', 'Light*', { W: 'red', V: '>W' }),
      ['Light*', 'W red', 'V >W0'],
      [1],
    ],
    [
      '6 an alias that is new, of one that is known',
      set('v', LD, { V: 'red red', W: '>V >V' }),
      'W',
      set('b', 'Light*', { V: 'red' }),
      [LD, 'V red red', 'W >V0 >V0'],
      [1],
    ],
    [
      '7 a mode that no added variable needs',
      set('v', LD, { V: 'red red', W: '>V >V' }),
      'V',
      set('b', 'Light*', { V: 'red' }),
      ['Light*', 'V red'],
      [0],
    ],
    [
      '8 a mode that the copy lacks',
      set('v', LD, { V: 'red blue' }),
      'V',
      set('b', 'Light* Dark Print', { U: 'red red red' }),
      ['Light* Dark Print', 'U red red red', 'V red blue red'],
      [1],
    ],
    [
      '8b the same, the second mode of the copy active',
      set('v', 'Light Dark*', { V: 'red blue' }),
      'V',
      set('b', 'Print Light* Dark', { U: 'red red red' }),
      ['Print Light* Dark', 'U red red red', 'V blue red blue'],
      [1],
    ],
    [
      '9 a mode of the target alone is not compared',
      set('v', LD, { V: 'red blue' }),
      'V',
      set('b', 'Light Print* Dark', { V: 'red green blue' }),
      ['Light Print* Dark', 'V red green blue'],
      [0],
    ],
    [
      '10 two modes of one name, one in the target',
      set('v', 'A* A', { V: 'red blue' }),
      'V',
      set('b', 'A*', { V: 'red' }),
      ['A* A', 'V red red', 'V red blue'],
      [1],
    ],
    [
      '11 two modes of one name in both',
      set('v', 'A* A', { V: 'red blue' }),
      'V',
      set('b', 'A* A', { V: 'red blue' }),
      ['A* A', 'V red blue'],
      [0],
    ],
    [
      '12 two that name each other in different modes',
      set('v', LD, { P: '>Q red', Q: 'red >P' }),
      'P',
      undefined,
      [LD, 'P >Q1 red', 'Q red >P0'],
      [0],
    ],
    [
      '13 the same with one of them in the target',
      set('v', LD, { P: '>Q red', Q: 'red >P' }),
      'P',
      set('b', LD, { Q: 'red red' }),
      [LD, 'Q red red', 'P >Q0 red'],
      [1],
    ],
    [
      '14 the type counts',
      set('v', 'Light*', { V: '1' }),
      'V',
      set('b', 'Light*', { T: '=V text:1', V: '1' }),
      ['Light*', 'V "1"', 'V 1'],
      [1],
    ],
    [
      '15 two equal ones stay two',
      set('v', 'Light*', { V: 'red', X: '=V red' }),
      'V X',
      undefined,
      ['Light*', 'V red', 'V red'],
      [0, 1],
    ],
    [
      '16 two equal ones find one',
      set('v', 'Light*', { V: 'red', X: '=V red' }),
      'V X',
      set('b', 'Light*', { V: 'red' }),
      ['Light*', 'V red'],
      [0, 0],
    ],
    [
      'the first of several equal ones, and another name',
      set('v', 'Light*', { V: 'red', W: 'blue' }),
      'V W',
      set('b', 'Light*', { U: 'blue', V: 'red', X: '=V red' }),
      ['Light*', 'U blue', 'V red', 'V red', 'W blue'],
      [1, 3],
    ],
    [
      'an alias of an alias, added in table order',
      set('v', LD, { A: '>B blue', B: '>C green', C: 'red red' }),
      'A',
      set('b', 'Dark* Light', { C: 'red red' }),
      ['Dark* Light', 'C red red', 'A blue >B2', 'B green >C0'],
      [1],
    ],
  ];

  it.each(cases)('%s', (_name, from, bindings, to, after, at) => {
    const type = from!.items[0]!.type;
    const page: Page = {};
    for (const name of bindings.split(' ')) {
      const paint = type === 'color' ? from!.items.find(({ id }) => id === `v${name}`)! : null;
      const shown = paint === null ? RED : resolved(from!, paint.id);
      page[`l${name}`] =
        type === 'color'
          ? inked(`v${name}`, shown)
          : rect(RED, { opacity: 1, bindings: { opacity: { variable: `v${name}` } } });
    }
    const source = copied(from, page);
    const target = onto(to);
    const own = nodeOf(target, 'own');
    const ids = paste(target, source);
    expect(view(variablesOf(target))).toEqual(after);
    expect(ids.map((id) => Object.values(places(target, id))[0])).toEqual(at);
    expect(nodeOf(target, 'own')).toBe(own);
    // What the target had keeps its ID, name and values.
    const now = variablesOf(target)!;
    if (to !== undefined) {
      expect(now.modes.slice(0, to.modes.length)).toEqual(to.modes);
      expect(now.mode).toBe(to.mode);
      to.items.forEach((item, index) => expect(now.items[index]).toMatchObject(item));
    }
    const drawn = target.drawn();
    paste(target, source);
    expect(variablesOf(target)).toEqual(now);
    // The second paste draws the IDs of its layers only.
    expect(target.drawn()).toBe(drawn + ids.length);
  });

  function resolved(variables: NonNullable<Tables['variables']>, id: string): object {
    const value = variables.items.find((item) => item.id === id)!.values[
      variables.mode
    ] as object & { alias?: string };
    return value.alias === undefined ? value : resolved(variables, value.alias);
  }

  it('17 brings nothing for a component the instance is linked to', () => {
    const from = set('v', LD, { V: 'red blue' });
    const page: Page = {
      s: symbol({ in: inked('vV') }, box(0, 0, 50, 50)),
      i: instance('s', { ...box(0, 0, 50, 50), variableMode: 'vdark1' }),
    };
    const mine = { ...from, items: from.items.map((item) => ({ ...item, name: 'Mine' })) };
    const target = onto(mine, page);
    const before = variablesOf(target);
    const [id] = paste(target, copied(from, page, 'i'));
    expect(nodeOf(target, id!)).toMatchObject({ symbol: 's', variableMode: 'vdark1' });
    expect(variablesOf(target)).toEqual(before);
    // The mode goes where the target has none of its name and nothing is added.
    const modes = from.modes.map((mode, at) => (at === 1 ? { ...mode, name: 'Night' } : mode));
    const other = onto({ ...from, modes }, page);
    const [plain] = paste(other, copied(from, page, 'i'));
    expect(nodeOf(other, plain!)).toMatchObject({ symbol: 's' });
    expect(nodeOf(other, plain!)).not.toHaveProperty('variableMode');
  });

  it('draws the IDs of the layers, the modes, the styles and the variables in this order', () => {
    const variables = set('v', LD, { W: '>V blue', V: 'red red' });
    const source = editorOn(
      styled(
        { ...({ colorStyles: TABLES.colorStyles } as Tables), variables },
        {
          a: inked('vW', RED, { stroke: null }),
          b: bound('brand'),
        },
      ),
    );
    ok(source, { type: 'copy', ids: ['a', 'b'] });
    const target = onto();
    const ids = paste(target, source.query({ type: 'clipboard' })!);
    expect(ids).toEqual(['n1', 'n2']);
    const { modes, items } = variablesOf(target)!;
    expect(modes.map(({ id }) => id)).toEqual(['n3', 'n4']);
    expect(documentOf(target).colorStyles!.map(({ id }) => id)).toEqual(['n5']);
    expect(items.map(({ id }) => id)).toEqual(['n6', 'n7']);
    expect(items[0]!.values).toEqual({ n3: { alias: 'n7' }, n4: BLUE });
    expect(target.drawn()).toBe(7);
  });

  it('keeps apart an ID that the trial uses, in a binding and in a mode', () => {
    const fragment = read(
      copied(set('v', LD, { V: 'red blue' }), {
        a: inked('vV'),
        b: frame({ c: inked('vV') }, { variableMode: 'vlight0' }),
      }),
    );
    fragment.nodes.c!.bindings = { fill: { variable: 'pending-entry-3' } };
    fragment.nodes.b!.variableMode = 'pending-entry-1';
    const target = onto();
    const [, b] = paste(target, write(fragment));
    expect(nodeOf(target, b!)).not.toHaveProperty('variableMode');
    expect(nodeOf(target, childrenOf(target, b!)[0]!)).not.toHaveProperty('bindings');
    expect(view(variablesOf(target))).toEqual([LD, 'V red blue']);
  });

  it('does not take the variable or the mode of an unrelated entry that has the same ID', () => {
    const from = set('v', LD, { V: 'red blue' });
    const items = [{ ...from.items[0]!, name: 'Unrelated' }];
    const modes = [
      { id: 'vdark1', name: 'Light' },
      { id: 'vlight0', name: 'Dark' },
    ];
    const target = onto({ modes, mode: 'vlight0', items });
    const page: Page = { f: frame({ a: inked('vV', BLUE) }, { variableMode: 'vdark1' }) };
    const [id] = paste(target, copied(from, page));
    expect(modeOf(target, id!)).toBe('Dark');
    expect(view(variablesOf(target))).toEqual(['Light Dark*', 'Unrelated blue red', 'V red blue']);
    expect(places(target, childrenOf(target, id!)[0]!)).toEqual({ fill: 1 });
  });
});

describe('V157-A06 the layers that a paste writes', () => {
  const LD = 'Light* Dark';
  const from = set('v', LD, { V: 'red blue' });
  const one = () => copied(from, { a: inked('vV') });
  const DARK = { variableMode: 'vdark1' };

  it('a: shows the value of the active mode of the target', () => {
    const target = onto(set('b', 'Light Dark*', { V: 'red blue' }));
    const [id] = paste(target, one());
    expect(paintOf(target, id!)).toEqual(BLUE);
    expect(places(target, id!)).toEqual({ fill: 0 });
  });

  it('b: shows the value of the mode of the frame it lands in', () => {
    const page: Page = { f: frame({}, { variableMode: 'bdark1' }) };
    for (const variables of [
      set('b', LD, { V: 'red blue' }),
      // Here it is added.
      set('b', LD, { U: 'red blue' }),
    ]) {
      const target = onto(variables, page);
      ok(target, { type: 'setScope', id: 'f' });
      const [id] = paste(target, one());
      expect(nodeOf(target, id!).parent).toBe('f');
      expect(paintOf(target, id!)).toEqual(BLUE);
      expect(Object.keys(places(target, id!))).toEqual(['fill']);
    }
  });

  it('c: keeps the mode of a copied frame, and drops it where the target gets no such mode', () => {
    const page: Page = { f: frame({ a: inked('vV', BLUE) }, DARK) };
    const target = onto();
    const [id] = paste(target, copied(from, page));
    expect(modeOf(target, id!)).toBe('Dark');
    expect(paintOf(target, childrenOf(target, id!)[0]!)).toEqual(BLUE);
    // Case 7: nothing is added, so there is no mode for the frame.
    const same = set('v', LD, { V: 'red red' });
    const plain = onto(set('b', 'Light*', { V: 'red' }));
    const source = copied(same, { f: frame({ a: inked('vV') }, DARK) });
    const [bare] = paste(plain, source);
    expect(nodeOf(plain, bare!)).not.toHaveProperty('variableMode');
    expect(places(plain, childrenOf(plain, bare!)[0]!)).toEqual({ fill: 0 });
    // Case 6: with an added variable there is.
    const both = set('v', LD, { V: 'red red', W: '>V >V' });
    const added = onto(set('b', 'Light*', { V: 'red' }));
    const [held] = paste(added, copied(both, { f: frame({ a: inked('vW') }, DARK) }));
    expect(modeOf(added, held!)).toBe('Dark');
  });

  it('keeps every kind of binding in its mode, laid out with the values that came along', () => {
    const variables = set('v', LD, {
      Gap: '4 16',
      Side: '40 80',
      Say: 'text:Hi text:Longer',
      On: 'yes no',
    });
    const page: Page = {
      f: frame(
        {
          a: rect(RED, { ...box(0, 0, 40, 40), bindings: { width: { variable: 'vSide' } } }),
          t: text([run('Hi', BLUE)], {
            ...box(44, 0, 60, 20),
            bindings: { characters: { variable: 'vSay' }, visible: { variable: 'vOn' } },
          }),
          b: rect(RED, box(108, 0, 10, 10)),
        },
        {
          ...box(0, 0, 118, 40),
          autoLayout: autoLayout({ gap: 4 }),
          bindings: { gap: { variable: 'vGap' } },
        },
      ),
    };
    const target = onto(set('b', 'Dark* Light', { U: 'red red' }));
    const [id] = paste(target, copied(variables, page));
    expect(nodeOf(target, id!)).toMatchObject({ autoLayout: { gap: 16 } });
    const [a, t, b] = childrenOf(target, id!).map((child) => nodeOf(target, child));
    expect([a!.frame.width, t!.visible, b!.frame.x]).toEqual([80, false, 96]);
    expect(t).toMatchObject({ runs: [{ text: 'Longer' }] });
    expect(Object.keys(refs(t!))).toEqual(['characters', 'visible']);
    expect(Object.keys(refs(a!))).toEqual(['width']);
  });

  describe('instances whose component the target lacks', () => {
    const variables = set('v', LD, { V: 'red blue', N: '0.5 0.25' });
    const component = (more: object = {}): Page => ({
      s: symbol(
        { in: inked('vV') },
        { ...box(0, 0, 50, 50), opacity: 0.5, bindings: { opacity: { variable: 'vN' } } },
      ),
      i: instance('s', { ...box(0, 0, 50, 50), ...more }),
      f: frame({ j: instance('s', { ...box(0, 0, 50, 50), ...more }) }, DARK),
    });
    const changed = {
      opacity: 0.5,
      overrides: { in: { fills: [{ ...fill(0), paint: BLUE }] } },
    };
    const shown = (more: object, layer: 'i' | 'f', to?: Tables['variables']) => {
      const target = onto(to);
      paste(target, copied(variables, component(more), layer));
      const root = named(target, layer === 'i' ? 'i' : 'j');
      const inner = named(target, 'in');
      return {
        look: [root.opacity, paintOf(target, inner.id)],
        keys: [Object.keys(refs(root)), Object.keys(refs(inner))],
        view: view(variablesOf(target)),
        type: root.type,
      };
    };
    const VIEW = [LD, 'V red blue', 'N 0.5 0.25'];
    const HELD = [['opacity'], ['fill']];

    it('d, e: stay bound where the place shows the mode of the stored values', () => {
      for (const to of [undefined, set('b', LD, { V: 'red blue', N: '0.5 0.25' })]) {
        const type = 'frame';
        const look = [0.5, RED];
        expect(shown({}, 'i', to)).toEqual({ type, look, keys: HELD, view: VIEW });
        expect(shown({}, 'f', to)).toEqual({ type, look, keys: [[], []], view: VIEW });
      }
    });

    it('f, g: keep what an override and the product of the opacities gave', () => {
      const type = 'frame';
      const look = [0.25, BLUE];
      expect(shown(changed, 'i')).toEqual({ type, look, keys: [[], []], view: VIEW });
      expect(shown(changed, 'f')).toEqual({ type, look, keys: HELD, view: VIEW });
    });

    it('bring what the instance itself is bound to, and nothing its frame does not take', () => {
      const own = set('v', LD, { N: '0.5 0.25', On: 'yes no' });
      const page: Page = {
        s: symbol({}, { ...box(0, 0, 50, 50), bindings: { visible: { variable: 'vOn' } } }),
        i: instance('s', {
          ...{ ...box(0, 0, 50, 50), opacity: 0.5 },
          bindings: { opacity: { variable: 'vN' } },
        }),
      };
      const target = onto();
      const [id] = paste(target, copied(own, page, 'i'));
      expect(places(target, id!)).toEqual({ opacity: 0 });
      expect(view(variablesOf(target))).toEqual([LD, 'N 0.5 0.25']);
    });
  });

  it('a copied component and its instance use the same variables, and the instance its mode', () => {
    const page: Page = {
      s: symbol({ in: inked('vV') }, box(0, 0, 50, 50)),
      i: instance('s', { ...box(60, 0, 50, 50), ...DARK }),
    };
    const target = onto();
    const [s, i] = paste(target, copied(from, page));
    expect(nodeOf(target, i!)).toMatchObject({ symbol: s });
    expect(modeOf(target, i!)).toBe('Dark');
    expect(places(target, childrenOf(target, s!)[0]!)).toEqual({ fill: 0 });
  });

  it('h: loses a binding whose variable leaves the range in a mode of the target alone', () => {
    const number = set('v', 'Light*', { N: '0.5' });
    const page: Page = {
      a: rect(RED, { opacity: 0.5, bindings: { opacity: { variable: 'vN' } } }),
    };
    const target = onto(set('b', 'Light* Print', { N: '0.5 3' }));
    const [id] = paste(target, copied(number, page));
    expect(nodeOf(target, id!).opacity).toBe(0.5);
    expect(nodeOf(target, id!)).not.toHaveProperty('bindings');
    expect(view(variablesOf(target))).toEqual(['Light* Print', 'N 0.5 3']);
  });

  it('a binding of the wrong kind goes, and its variable still arrives', () => {
    const fragment = read(copied(from, { a: inked('vV') }));
    fragment.nodes.a!.bindings = { opacity: { variable: 'vV' } };
    const target = onto();
    const [id] = paste(target, write(fragment));
    expect(nodeOf(target, id!)).not.toHaveProperty('bindings');
    expect(view(variablesOf(target))).toEqual([LD, 'V red blue']);
    // A style reference never names a variable, whatever its ID.
    const style = read(copied(from, { a: inked('vV'), b: inked('vV') }));
    style.nodes.b!.bindings = { fill: { style: 'vV' } };
    const other = onto();
    const [, b] = paste(other, write(style));
    expect(nodeOf(other, b!)).not.toHaveProperty('bindings');
    expect(view(variablesOf(other))).toEqual([LD, 'V red blue']);
  });

  it('i: trusts the IDs in place, whatever was renamed, and compares after a load', () => {
    const page: Page = { f: frame({ a: inked('vV', BLUE) }, DARK) };
    for (const target of [
      onto(from, page),
      createEditor({ document: styled({ variables: from }, page) }),
    ]) {
      ok(target, { type: 'copy', ids: ['f'] });
      const own = target.query({ type: 'clipboard' })!;
      ok(target, { type: 'renameVariableMode', id: 'vdark1', name: 'Night' });
      ok(target, { type: 'updateVariable', id: 'vV', name: 'Ink', values: { vdark1: GREEN } });
      const before = variablesOf(target);
      for (const command of [{ type: 'paste' }, { type: 'paste', text: own }] as const) {
        const [id] = oneStep(target, command);
        expect(nodeOf(target, id!)).toMatchObject(DARK);
        expect(variablesOf(target)).toEqual(before);
      }
      const [other] = paste(target, `${own} `);
      expect(modeOf(target, other!)).toBe('Dark');
      expect(view(variablesOf(target))).toEqual([
        'Light* Night Dark',
        'Ink red green red',
        'V red red blue',
      ]);
      ok(target, { type: 'loadDocument', document: styled({}, { own: rect(GREEN) }) });
      const [late] = oneStep(target, { type: 'paste' });
      expect(modeOf(target, late!)).toBe('Dark');
      expect(view(variablesOf(target))).toEqual([LD, 'V red blue']);
    }
  });
});

describe('V157-A06 full tables', () => {
  const many = (count: number, prefix = 'M') =>
    Array.from({ length: count }, (_, at) => `${prefix}${at}`).join(' ');
  const LIMIT = 'editor.table-limit';

  it('18 fails past 16 modes, and passes at 16 or where none is added', () => {
    const wide = (count: number) =>
      set('v', `${many(count - 1, 'N')} L*`, { V: Array(count).fill('red').join(' ') });
    const source = (count: number) => copied(wide(count), { a: inked('vV') });
    const target = onto(set('b', 'L* K', { U: 'red red' }));
    fails(target, { type: 'paste', text: source(16) }, LIMIT, '/tables/variables/modes');
    expect(target.drawn()).toBe(0);
    paste(target, source(15));
    expect(variablesOf(target)!.modes).toHaveLength(16);
    const known = onto(set('b', 'L* K', { V: 'red red' }));
    paste(known, source(16));
    expect(variablesOf(known)!.modes).toHaveLength(2);
  });

  it('fails past 1,000 variables, after the styles and before the modes', () => {
    const full = set(
      'b',
      'L*',
      Object.fromEntries(Array.from({ length: 1000 }, (_, at) => [`U${at}`, 'red'])),
    );
    const from = set('v', `${many(15, 'N')} L*`, { V: Array(16).fill('red').join(' ') });
    const source = editorOn(
      styled(
        { ...({ colorStyles: TABLES.colorStyles } as Tables), variables: from },
        {
          a: inked('vV'),
          b: bound('brand'),
        },
      ),
    );
    ok(source, { type: 'copy', ids: ['a', 'b'] });
    const text = source.query({ type: 'clipboard' })!;
    const more = { ...full, modes: [...full.modes, { id: 'bx', name: 'X' }] };
    const items = full.items.map((item) => ({ ...item, values: { ...item.values, bx: RED } }));
    const crowded = { ...more, items } as typeof full;
    const colorStyles = Array.from({ length: 1000 }, (_, at) => ({
      ...{ id: `c${at}`, name: `S${at}`, paint: BLUE },
    }));
    const on = (tables: Tables) => editorOn(styled(tables, { own: rect(GREEN) }));
    for (const [tables, at] of [
      [{ variables: full }, '/tables/variables'],
      [{ variables: crowded }, '/tables/variables'],
      [{ variables: crowded, colorStyles }, '/tables/colorStyles'],
    ] as const) {
      const target = on(tables);
      fails(target, { type: 'paste', text }, LIMIT, at);
      expect(target.drawn()).toBe(0);
    }
  });
});

describe('V157-A09 paste to replace', () => {
  it('adds the variables once for all targets, their IDs after those of the nodes', () => {
    const page: Page = {
      a: rect(GREEN, box(0, 0, 10, 10)),
      b: frame({ c: rect(GREEN, box(0, 0, 10, 10)) }, { variableMode: 'bdark1' }),
      s: symbol({ in: rect(GREEN) }, box(0, 0, 50, 50)),
      i: instance('s', box(100, 0, 50, 50)),
    };
    const from = set('v', 'Light* Dark Print', { W: '>V >V >V', V: 'red blue green' });
    const target = onto(set('b', 'Light* Dark', { U: 'red red' }), page);
    const ids = oneStep(target, {
      type: 'pasteReplace',
      ids: ['a', 'c', 's'],
      text: copied(from, { x: inked('vW') }),
    });
    valid(documentOf(target));
    expect(ids).toEqual(['n1', 'n2', 'n3']);
    // The layer of the instance that lost its component comes before the entries.
    expect(childrenOf(target, 'i')).toEqual(['n4']);
    const { modes, items } = variablesOf(target)!;
    expect(modes.map(({ id }) => id)).toEqual(['blight0', 'bdark1', 'n5']);
    expect(items.map(({ id }) => id)).toEqual(['bU', 'n6', 'n7']);
    expect(ids.map((id) => paintOf(target, id))).toEqual([RED, BLUE, RED]);
    for (const id of ids) expect(places(target, id)).toEqual({ fill: 1 });
  });
});
