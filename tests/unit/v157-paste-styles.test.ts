import { readFileSync } from 'node:fs';
import path from 'node:path';
import { serializeDocument, type DocumentV8, type NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { FRAGMENT_MARKER, fragmentPlainText } from '../../packages/editor-core/src/clipboard.js';
import { createEditor, type Editor } from '../../packages/editor-core/src/index.js';
import {
  chain,
  documentOf,
  fails,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
} from '../support/v122-nested.js';
import { box, fill, shadow, STARS, valid } from '../support/v129-documents.js';
import { BLUE, frame, GREEN, rect, RED, run, TABLES, text } from '../support/v153-colours.js';
import {
  bound,
  COLUMNS,
  editorOn,
  FOUR,
  GLOW,
  glowing,
  refs,
  styled,
  STYLES,
  TYPE,
  type Page,
  type Tables,
} from '../support/v157-styles.js';

// V-157 contract (docs/plans/viz-v157-paste-styles-across-files-contract.md), V157-A01 to A03: the
// styles that copied layers use, in the clipboard fragment and in the document they are pasted into.

type Json = Record<string, unknown>;
type Fragment = {
  schemaVersion: number;
  fragmentVersion: number;
  nodes: Record<string, Json>;
  sourceNodes?: Record<string, Json>;
  tables?: Record<string, Json[]>;
} & Json;

const fixture = (name: string) =>
  readFileSync(path.resolve(import.meta.dirname, '../fixtures/v157', name), 'utf8');
const read = (source: string) => JSON.parse(source.slice(FRAGMENT_MARKER.length + 1)) as Fragment;
const write = (fragment: unknown) => `${FRAGMENT_MARKER}\n${JSON.stringify(fragment)}`;
/** The clipboard text after `ids` of `document` were copied. */
function copied(document: DocumentV8, ...ids: string[]): string {
  const source = editorOn(document, 's');
  ok(source, { type: 'copy', ids });
  return source.query({ type: 'clipboard' })!;
}
const four = () => copied(styled(STYLES, FOUR()), 'r', 't', 'e', 'g');
const EMPTY = (tables: Tables = {}): DocumentV8 => styled(tables, { own: rect(GREEN) });
const tablesOf = (editor: Editor): Tables => {
  const { colorStyles, textStyles, effectStyles, gridStyles } = documentOf(editor);
  return JSON.parse(
    JSON.stringify({ colorStyles, textStyles, effectStyles, gridStyles }),
  ) as Tables;
};
const paste = (editor: Editor, source: string) => {
  const ids = oneStep(editor, { type: 'paste', text: source });
  valid(documentOf(editor));
  return ids;
};
/** A node without what a paste may give it: IDs, parent, placement and what bindings name. */
const kept = (node: NodeV8 | Json): Json => {
  const { id, parent, frame: at, bindings, children, ...rest } = node as Json;
  void [id, parent];
  const { width, height } = at as { width: number; height: number };
  return {
    ...rest,
    width,
    height,
    count: (children as unknown[] | undefined)?.length,
    keys: Object.keys((bindings as object | undefined) ?? {}),
  };
};
const brand = (paint: unknown = RED, name = 'Brand', id = 'x1') =>
  ({ colorStyles: [{ id, name, paint }] }) as Tables;

describe('V157-A01 what a copy writes', () => {
  it('holds the used entries of the four tables, last and in order', () => {
    const fragment = read(four());
    expect(Object.keys(fragment).at(-1)).toBe('tables');
    // Each entry as the document's own text has it.
    const { colorStyles, textStyles, effectStyles, gridStyles } = JSON.parse(
      serializeDocument(styled(STYLES, FOUR())),
    ) as Record<string, unknown[]>;
    expect(JSON.stringify(fragment.tables)).toBe(
      JSON.stringify({
        colorStyles: [colorStyles![1]],
        textStyles: [textStyles![0]],
        effectStyles: [effectStyles![1]],
        gridStyles: [gridStyles![0]],
      }),
    );
    expect([fragment.fragmentVersion, fragment.schemaVersion]).toEqual([2, 8]);
  });

  it('holds a shared style once, and entries in the document order', () => {
    const document = styled(STYLES, {
      a: bound('brand'),
      b: bound('brand'),
      c: rect(GREEN, { bindings: { fill: { style: 'spare' } } }),
    });
    const { tables } = read(copied(document, 'a', 'b', 'c'));
    expect(tables!.colorStyles!.map(({ id }) => id)).toEqual(['spare', 'brand']);
    expect(Object.keys(tables!)).toEqual(['colorStyles']);
  });

  it('holds a style that only a carried component names', () => {
    const document = styled(STYLES, { s: symbol({ in: bound('brand') }), i: instance('s') });
    const fragment = read(copied(document, 'i'));
    expect(Object.keys(fragment.nodes)).toEqual(['i']);
    expect(fragment.tables!.colorStyles!.map(({ id }) => id)).toEqual(['brand']);
  });

  it('is as before without a style, and with a variable alone', () => {
    const document = styled(TABLES as Tables, {
      a: rect(RED),
      t: text([run('Hi', BLUE)]),
      v: frame(
        { i: rect(RED, { bindings: { fill: { variable: 'ink' } } }) },
        { variableMode: 'light' },
      ),
    });
    expect(copied(document, 'a', 't')).toBe(fixture('plain.txt'));
    expect(copied(document, 'v')).toBe(fixture('variable.txt'));
  });

  it('is the same for a cut', () => {
    const document = styled(STYLES, FOUR());
    const source = editorOn(document);
    ok(source, { type: 'cut', ids: ['r', 't', 'e', 'g'] });
    expect(source.query({ type: 'clipboard' })).toBe(four());
  });
});

describe('V157-A02 what a paste refuses', () => {
  const refused = (change: (fragment: Fragment) => void, code: string, at: string) => {
    const fragment = read(four());
    change(fragment);
    const target = editorOn(EMPTY(brand()));
    fails(target, { type: 'paste', text: write(fragment) }, code, at);
    expect(target.drawn()).toBe(0);
  };
  const CLIPBOARD = 'editor.invalid-clipboard';
  const FIELD = 'document.invalid-field';
  const entry = (fragment: Fragment, table: string) => fragment.tables![table]![0]!;

  it('a value that is no object, an empty one and an unknown key', () => {
    for (const value of [null, 1, 'x', [], {}]) {
      refused((f) => void ((f as Json).tables = value), CLIPBOARD, '/tables');
    }
    refused((f) => void (f.tables!.other = []), CLIPBOARD, '/tables/other');
    const { variables } = TABLES;
    refused((f) => void ((f.tables as Json).variables = variables), CLIPBOARD, '/tables/variables');
  });

  it('the key in fragment version 1, and an unsupported schema version', () => {
    refused(
      (f) => {
        f.fragmentVersion = 1;
        f.schemaVersion = 2;
        delete f.sources;
        delete f.sourceNodes;
      },
      CLIPBOARD,
      '/tables',
    );
    refused((f) => void (f.schemaVersion = 9), 'document.unsupported-version', '/schemaVersion');
  });

  it('bad entries of each table', () => {
    for (const table of ['colorStyles', 'textStyles', 'effectStyles', 'gridStyles']) {
      refused((f) => void (f.tables![table] = []), FIELD, `/tables/${table}`);
      refused((f) => void (entry(f, table).name = ''), FIELD, `/tables/${table}/0/name`);
    }
    refused(
      (f) => void (entry(f, 'colorStyles').paint = { ...RED, r: 2 }),
      FIELD,
      '/tables/colorStyles/0/paint/r',
    );
    refused((f) => void (entry(f, 'textStyles').size = 0), FIELD, '/tables/textStyles/0/size');
    refused(
      (f) => void (entry(f, 'effectStyles').effects = []),
      FIELD,
      '/tables/effectStyles/0/effects',
    );
    refused((f) => void (entry(f, 'gridStyles').grids = []), FIELD, '/tables/gridStyles/0/grids');
  });

  it('an ID twice, the ID of a node, and a style that nothing names', () => {
    const DUPLICATE = 'document.duplicate-id';
    refused(
      (f) => void (entry(f, 'textStyles').id = 'brand'),
      DUPLICATE,
      '/tables/textStyles/0/id',
    );
    refused((f) => void (entry(f, 'gridStyles').id = 'r'), DUPLICATE, '/tables/gridStyles/0/id');
    refused(
      (f) => void f.tables!.colorStyles!.push({ id: 'lone', name: 'Lone', paint: BLUE }),
      FIELD,
      '/tables/colorStyles/1',
    );
    // A carried component's nodes hold IDs, and name styles, too.
    const document = styled(STYLES, { s: symbol({ in: bound('brand') }), i: instance('s') });
    const fragment = read(copied(document, 'i'));
    entry(fragment, 'colorStyles').id = 'in';
    fails(
      editorOn(EMPTY()),
      { type: 'paste', text: write(fragment) },
      DUPLICATE,
      '/tables/colorStyles/0/id',
    );
  });

  it('reads tables at schema 7, a binding that names no entry, and a fragment without tables', () => {
    const seven = read(copied(styled(STYLES, { r: bound('brand') }), 'r'));
    seven.schemaVersion = 7;
    const target = editorOn(EMPTY());
    const [first] = paste(target, write(seven));
    expect(refs(nodeOf(target, first!)).fill).toEqual({
      style: documentOf(target).colorStyles![0]!.id,
    });
    const loose = read(four());
    delete loose.tables!.textStyles;
    const [, uncovered] = paste(editorOn(EMPTY()), write(loose));
    expect(uncovered).toBeDefined();
    // As before this item: the binding goes, or stays where its ID names an equal value.
    const older = read(four());
    delete older.tables;
    const bare = editorOn(EMPTY());
    for (const id of paste(bare, write(older))) expect(nodeOf(bare, id).bindings).toBeUndefined();
    expect(tablesOf(bare)).toEqual({});
    const same = editorOn(EMPTY(brand(RED, 'Other', 'brand')));
    const [held] = paste(same, write(older));
    expect(refs(nodeOf(same, held!)).fill).toEqual({ style: 'brand' });
  });

  it('gives its plain text', () => {
    expect(fragmentPlainText(four(), STARS)).toBe('Hi');
  });
});

describe('V157-A03 a paste into another document', () => {
  it('adds the four styles to a document without any, and every binding holds', () => {
    const source = styled(STYLES, FOUR());
    const target = editorOn(EMPTY());
    const ids = paste(target, four());
    const tables = tablesOf(target);
    expect(tables).toEqual({
      // The nodes' IDs are drawn first, then the entries' in table order.
      colorStyles: [{ id: 'n5', name: 'Brand', paint: RED }],
      textStyles: [{ id: 'n6', name: 'Head', ...TYPE }],
      effectStyles: [{ id: 'n7', name: 'Glow', effects: [GLOW] }],
      gridStyles: [{ id: 'n8', name: 'Cols', grids: [COLUMNS] }],
    });
    expect(target.drawn()).toBe(8);
    expect(ids.map((id) => refs(nodeOf(target, id)))).toEqual([
      { fill: { style: 'n5' } },
      { textStyle: { style: 'n6' } },
      { effectStyle: { style: 'n7' } },
      { gridStyle: { style: 'n8' } },
    ]);
    ['r', 't', 'e', 'g'].forEach((from, at) => {
      expect(kept(nodeOf(target, ids[at]!))).toEqual(kept(source.nodes[from]!));
    });
    ok(target, { type: 'updateColorStyle', id: 'n5', paint: BLUE });
    expect(nodeOf(target, ids[0]!)).toMatchObject({ fills: [{ paint: BLUE }] });
  });

  it('uses the first entry of equal name and value, and adds one where either differs', () => {
    const source = copied(styled(STYLES, { r: bound('brand') }), 'r');
    const into = (tables: Tables) => {
      const target = editorOn(
        styled(tables, { own: rect(RED, { bindings: { fill: { style: 'x1' } } }) }),
      );
      const own = nodeOf(target, 'own');
      const [id] = paste(target, source);
      expect(nodeOf(target, 'own')).toBe(own);
      const styles = documentOf(target).colorStyles!;
      expect(styles[0]).toEqual(tables.colorStyles![0]);
      const { fill: ref } = refs(nodeOf(target, id!)) as { fill: { style: string } };
      return { styles, at: styles.findIndex((style) => style.id === ref.style) };
    };
    const twins = {
      colorStyles: [...brand().colorStyles!, ...brand(RED, 'Brand', 'x2').colorStyles!],
    };
    expect(into(twins)).toEqual({ styles: twins.colorStyles, at: 0 });
    // Equal value, another name.
    const named = into(brand(RED, 'Other'));
    expect(named.at).toBe(1);
    expect(named.styles.map(({ name }) => name)).toEqual(['Other', 'Brand']);
    // Equal name, another value.
    const target = editorOn(
      styled(brand(BLUE), { own: rect(BLUE, { bindings: { fill: { style: 'x1' } } }) }),
    );
    const own = nodeOf(target, 'own');
    const [id] = paste(target, source);
    expect(documentOf(target).colorStyles).toEqual([
      { id: 'x1', name: 'Brand', paint: BLUE },
      { id: 'n2', name: 'Brand', paint: RED },
    ]);
    expect(refs(nodeOf(target, id!)).fill).toEqual({ style: 'n2' });
    expect(nodeOf(target, 'own')).toBe(own);
  });

  it('compares the values of text, effect and grid styles too', () => {
    const equal: Tables = {
      textStyles: [{ id: 'x1', name: 'Head', ...TYPE }],
      effectStyles: [{ id: 'x2', name: 'Glow', effects: [GLOW] }],
      gridStyles: [{ id: 'x3', name: 'Cols', grids: [COLUMNS] }],
    };
    const same = editorOn(EMPTY(equal));
    const ids = paste(same, four());
    expect(tablesOf(same)).toMatchObject(equal);
    expect(ids.slice(1).map((id) => Object.values(refs(nodeOf(same, id)))[0])).toEqual([
      { style: 'x1' },
      { style: 'x2' },
      { style: 'x3' },
    ]);
    const other = editorOn(
      EMPTY({
        textStyles: [{ id: 'x1', name: 'Head', ...TYPE, italic: true }],
        effectStyles: [{ id: 'x2', name: 'Glow', effects: [shadow({ offsetX: 9 }) as never] }],
        gridStyles: [{ id: 'x3', name: 'Cols', grids: [{ ...COLUMNS, gutter: 9 }] }],
      }),
    );
    paste(other, four());
    const { textStyles, effectStyles, gridStyles } = tablesOf(other);
    for (const table of [textStyles, effectStyles, gridStyles]) expect(table).toHaveLength(2);
  });

  it('makes one entry of two carried ones that are equal in name and value', () => {
    const tables = {
      colorStyles: [...brand(RED, 'A', 'a1').colorStyles!, ...brand(RED, 'A', 'a2').colorStyles!],
    };
    const source = copied(styled(tables, { a: bound('a1'), b: bound('a2') }), 'a', 'b');
    const target = editorOn(EMPTY());
    const ids = paste(target, source);
    expect(documentOf(target).colorStyles).toEqual([{ id: 'n3', name: 'A', paint: RED }]);
    for (const id of ids) expect(refs(nodeOf(target, id)).fill).toEqual({ style: 'n3' });
  });

  it('finds everything at a second paste', () => {
    const target = editorOn(EMPTY());
    paste(target, four());
    const tables = tablesOf(target);
    const ids = paste(target, four());
    expect(tablesOf(target)).toEqual(tables);
    for (const id of ids) expect(Object.keys(refs(nodeOf(target, id)))).toHaveLength(1);
  });

  it('does not take a style of an unrelated entry that has the same ID', () => {
    const target = editorOn(EMPTY(brand(RED, 'Unrelated', 'brand')));
    const [id] = paste(target, copied(styled(STYLES, { r: bound('brand') }), 'r'));
    expect(refs(nodeOf(target, id!)).fill).toEqual({ style: 'n2' });
    expect(documentOf(target).colorStyles!.map(({ name }) => name)).toEqual(['Unrelated', 'Brand']);
  });
});

const component = (more: object = {}): Page => ({
  s: symbol(
    { in: bound('brand'), deep: frame({ low: glowing() }) },
    {
      ...box(0, 0, 100, 100),
      layoutGrids: [COLUMNS],
      bindings: { gridStyle: { style: 'cols' } },
    },
  ),
  i: instance('s', { ...box(0, 0, 100, 100), ...more }),
});

describe('V157-A03 instances', () => {
  it('brings nothing for a component the instance is linked to', () => {
    const { colorStyles, ...rest } = STYLES;
    const target = editorOn(
      styled(
        { ...rest, colorStyles: colorStyles!.map((s) => ({ ...s, name: 'Mine' })) },
        component(),
      ),
    );
    const before = tablesOf(target);
    const [id] = paste(target, copied(styled(STYLES, component()), 'i'));
    expect(nodeOf(target, id!)).toMatchObject({ type: 'instance', symbol: 's' });
    expect(tablesOf(target)).toEqual(before);
  });

  it('brings what the layers of a detached instance use', () => {
    const target = editorOn(EMPTY());
    const [id] = paste(target, copied(styled(STYLES, component()), 'i'));
    const tables = tablesOf(target);
    expect(tables.textStyles).toBeUndefined();
    const { nodes } = documentOf(target);
    const root = nodes[id!] as Extract<NodeV8, { type: 'frame' }>;
    expect(refs(root)).toEqual({ gridStyle: { style: tables.gridStyles![0]!.id } });
    const [first, deep] = root.children.map((child) => nodes[child]!);
    expect(refs(first!)).toEqual({ fill: { style: tables.colorStyles![0]!.id } });
    const [low] = (deep as typeof root).children;
    expect(refs(nodes[low!]!)).toEqual({ effectStyle: { style: tables.effectStyles![0]!.id } });
  });

  it('brings what an instance nested in a detached one uses', () => {
    const page = (): Page => ({
      inner: symbol({ low: bound('brand') }, box(0, 0, 50, 50)),
      outer: symbol({ mid: instance('inner', box(0, 0, 50, 50)) }, box(0, 0, 60, 60)),
      i: instance('outer', box(0, 0, 60, 60)),
    });
    const target = editorOn(EMPTY());
    paste(target, copied(styled(STYLES, page()), 'i'));
    const { nodes, colorStyles } = documentOf(target);
    expect(colorStyles).toHaveLength(1);
    const low = Object.values(nodes).find(({ name }) => name === 'low')!;
    expect(refs(low)).toEqual({ fill: { style: colorStyles![0]!.id } });
  });

  it('leaves a style out that an override replaced, and keeps one the override equals', () => {
    const over = (paint: object) => {
      const target = editorOn(EMPTY({ variables: TABLES.variables } as Tables));
      const fills = [{ ...fill(0), paint }];
      const page = component({ overrides: { in: { fills } } });
      paste(target, copied(styled(STYLES, page), 'i'));
      const layer = Object.values(documentOf(target).nodes).find(({ name }) => name === 'in')!;
      expect(layer).toMatchObject({ fills });
      expect(documentOf(target).variables).toEqual(TABLES.variables);
      return { target, styles: documentOf(target).colorStyles, layer };
    };
    const other = over(BLUE);
    expect(other.styles).toBeUndefined();
    expect(other.layer.bindings).toBeUndefined();
    // Four layers, an effect style and a grid style: none is drawn for the colour style.
    expect(other.target.drawn()).toBe(6);
    const equal = over(RED);
    expect(refs(equal.layer).fill).toEqual({ style: equal.styles![0]!.id });
  });

  it('keeps a style whose drawn ID is one that a paste uses for its trial', () => {
    const page = component({ overrides: { in: { fills: [{ ...fill(0), paint: BLUE }] } } });
    const source = copied(styled(STYLES, page), 'i');
    // Four layers, then the effect style and the grid style.
    const drawn = ['n1', 'n2', 'n3', 'n4', 'pending-style-1', 'n6'];
    const target = createEditor({ document: EMPTY(), ids: () => drawn.shift()! });
    paste(target, source);
    const { colorStyles, effectStyles } = documentOf(target);
    expect(colorStyles).toBeUndefined();
    expect(effectStyles).toEqual([{ id: 'pending-style-1', name: 'Glow', effects: [GLOW] }]);
  });

  it('draws no ID for a left-out style where the target has the ID of the trial', () => {
    const page = component({ overrides: { in: { fills: [{ ...fill(0), paint: BLUE }] } } });
    const mine = brand(BLUE, 'Mine', 'pending-style-1');
    const target = editorOn(EMPTY(mine));
    paste(target, copied(styled(STYLES, page), 'i'));
    expect(documentOf(target).colorStyles).toEqual(mine.colorStyles);
    expect(target.drawn()).toBe(6);
  });
});

describe('V157-A03 a binding that does not fit its entry', () => {
  it('goes, with the look kept, no style added and no ID drawn', () => {
    const fragment = read(copied(styled(STYLES, { r: bound('brand'), e: glowing() }), 'r', 'e'));
    fragment.nodes.r!.bindings = { fill: { style: 'glow' } };
    fragment.nodes.e!.bindings = {};
    delete fragment.nodes.e!.bindings;
    delete fragment.tables!.colorStyles;
    const target = editorOn(EMPTY());
    const [id] = paste(target, write(fragment));
    expect(nodeOf(target, id!)).toMatchObject({ fills: [{ paint: RED }] });
    expect(nodeOf(target, id!).bindings).toBeUndefined();
    expect(tablesOf(target)).toEqual({});
    expect(target.drawn()).toBe(2);
  });

  it('goes for an ID that names no entry, also one that a paste uses for its trial', () => {
    const fragment = read(
      copied(styled(STYLES, { r: bound('brand'), u: bound('brand') }), 'r', 'u'),
    );
    (fragment.nodes.r!.fills as Json[])[0]!.paint = GREEN;
    fragment.nodes.u!.bindings = { fill: { style: 'pending-style-1' } };
    const target = editorOn(EMPTY());
    const ids = paste(target, write(fragment));
    for (const id of ids) expect(nodeOf(target, id).bindings).toBeUndefined();
    expect(tablesOf(target)).toEqual({});
    expect(target.drawn()).toBe(2);
  });

  it('goes also where the entry ID names a fitting style of the target', () => {
    const fragment = read(copied(styled(STYLES, { r: bound('brand') }), 'r'));
    fragment.nodes.r!.bindings = { fill: { style: 'glow' } };
    fragment.tables = { effectStyles: [{ id: 'glow', name: 'Glow', effects: [GLOW] }] };
    const target = editorOn(EMPTY(brand(RED, 'Mine', 'glow')));
    const [id] = paste(target, write(fragment));
    expect(nodeOf(target, id!).bindings).toBeUndefined();
    expect(documentOf(target).effectStyles).toBeUndefined();
  });
});

describe('V157-A03 in place or from elsewhere', () => {
  const page = () => styled(STYLES, { r: bound('brand') });
  const editors = (): Editor[] => [editorOn(page()), createEditor({ document: page() })];

  it('trusts the IDs of the own clipboard, whatever the ID source', () => {
    for (const target of editors()) {
      ok(target, { type: 'copy', ids: ['r'] });
      const own = target.query({ type: 'clipboard' })!;
      ok(target, { type: 'updateColorStyle', id: 'brand', name: 'Renamed' });
      const styles = documentOf(target).colorStyles;
      for (const command of [{ type: 'paste' }, { type: 'paste', text: own }] as const) {
        const [id] = oneStep(target, command);
        expect(refs(nodeOf(target, id!)).fill).toEqual({ style: 'brand' });
        expect(documentOf(target).colorStyles).toEqual(styles);
      }
      // A changed value ends the connection of the copy, as before.
      ok(target, { type: 'updateColorStyle', id: 'brand', paint: BLUE });
      const [late] = oneStep(target, { type: 'paste' });
      expect(nodeOf(target, late!)).toMatchObject({ fills: [{ paint: RED }] });
      expect(nodeOf(target, late!).bindings).toBeUndefined();
      expect(documentOf(target).colorStyles).toHaveLength(2);
    }
  });

  it('compares names and values after a load, and for another text', () => {
    for (const target of editors()) {
      ok(target, { type: 'copy', ids: ['r'] });
      ok(target, { type: 'loadDocument', document: EMPTY() });
      const [id] = oneStep(target, { type: 'paste' });
      const [style] = documentOf(target).colorStyles!;
      expect(style).toMatchObject({ name: 'Brand', paint: RED });
      expect(refs(nodeOf(target, id!)).fill).toEqual({ style: style!.id });
      ok(target, { type: 'loadDocument', document: page() });
      const own = target.query({ type: 'clipboard' })!;
      ok(target, { type: 'copy', ids: ['r'] });
      ok(target, { type: 'updateColorStyle', id: 'brand', paint: BLUE });
      const [other] = oneStep(target, { type: 'paste', text: `${own} ` });
      expect(documentOf(target).colorStyles).toHaveLength(3);
      expect(refs(nodeOf(target, other!)).fill).toEqual({
        style: documentOf(target).colorStyles![2]!.id,
      });
    }
  });

  it('takes a fragment that was copied as plain text for one from elsewhere', () => {
    const words = four();
    const target = editorOn(
      styled(brand(RED, 'Mine', 'brand'), { t: text([run(words, BLUE)], box(0, 0, 100, 40)) }),
    );
    // The clipboard of a text edit is no fragment copy, so its IDs are not this document's.
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 0, focus: words.length });
    ok(target, { type: 'copy' });
    ok(target, { type: 'exitTextEdit' });
    expect(target.query({ type: 'clipboard' })).toBe(words);
    ok(target, { type: 'paste', text: words });
    expect(documentOf(target).colorStyles!.map(({ name }) => name)).toEqual(['Mine', 'Brand']);
  });
});

describe('V157-A03 a full table', () => {
  const full = (name = 'S'): Tables => ({
    colorStyles: Array.from({ length: 1000 }, (_, at) => ({
      id: `c${at}`,
      name: `${name}${at}`,
      paint: BLUE,
    })),
  });

  it('fails last and draws no ID', () => {
    const target = editorOn(EMPTY(full()));
    fails(target, { type: 'paste', text: four() }, 'editor.table-limit', '/tables/colorStyles');
    expect(target.drawn()).toBe(0);
    const one = full();
    const room = editorOn(EMPTY({ colorStyles: one.colorStyles!.slice(1) }));
    paste(room, four());
    expect(documentOf(room).colorStyles).toHaveLength(1000);
  });

  it('names the first full table', () => {
    const effectStyles = Array.from({ length: 1000 }, (_, at) => ({
      id: `e${at}`,
      name: `E${at}`,
      effects: [GLOW],
    }));
    const both = editorOn(EMPTY({ ...full(), effectStyles }));
    fails(both, { type: 'paste', text: four() }, 'editor.table-limit', '/tables/colorStyles');
    const second = editorOn(EMPTY({ effectStyles }));
    fails(second, { type: 'paste', text: four() }, 'editor.table-limit', '/tables/effectStyles');
  });

  it('passes when its only new style ends unused', () => {
    const page: Page = {
      s: symbol({ in: bound('brand') }, box(0, 0, 50, 50)),
      i: instance('s', {
        ...box(0, 0, 50, 50),
        overrides: { in: { fills: [{ ...fill(0), paint: BLUE }] } },
      }),
    };
    const target = editorOn(EMPTY(full()));
    paste(target, copied(styled(STYLES, page), 'i'));
    expect(documentOf(target).colorStyles).toHaveLength(1000);
  });

  it('comes after the tree depth', () => {
    const page: Page = chain('q', 150, { low: bound('brand') });
    const target = editorOn(styled(full(), chain('p', 150, { own: rect(GREEN) })));
    ok(target, { type: 'setScope', id: 'p150' });
    const result = target.execute({ type: 'paste', text: copied(styled(STYLES, page), 'q1') });
    expect(result).toMatchObject({ ok: false, code: 'document.invalid-field' });
  });
});

describe('V157-A09 paste to replace', () => {
  it('adds a style once for all targets, its ID after those of the nodes', () => {
    const page: Page = {
      a: rect(GREEN, box(0, 0, 10, 10)),
      b: rect(GREEN, box(50, 0, 10, 10)),
      c: rect(GREEN, box(90, 0, 10, 10)),
    };
    const target = editorOn(styled({}, page));
    const source = copied(styled(STYLES, FOUR()), 'r', 'e');
    const ids = oneStep(target, { type: 'pasteReplace', ids: ['a', 'c'], text: source });
    valid(documentOf(target));
    expect(ids).toEqual(['n1', 'n2', 'n3', 'n4']);
    expect(tablesOf(target)).toEqual({
      colorStyles: [{ id: 'n5', name: 'Brand', paint: RED }],
      effectStyles: [{ id: 'n6', name: 'Glow', effects: [GLOW] }],
    });
    expect(ids.map((id) => refs(nodeOf(target, id)))).toEqual([
      { fill: { style: 'n5' } },
      { effectStyle: { style: 'n6' } },
      { fill: { style: 'n5' } },
      { effectStyle: { style: 'n6' } },
    ]);
  });

  it('draws it after the layers of an instance that loses its component', () => {
    const page: Page = {
      s: symbol({ in: rect(GREEN) }, box(0, 0, 50, 50)),
      i: instance('s', box(100, 0, 50, 50)),
    };
    const target = editorOn(styled({}, page));
    const source = copied(styled(STYLES, { r: bound('brand') }), 'r');
    expect(oneStep(target, { type: 'pasteReplace', ids: ['s'], text: source })).toEqual(['n1']);
    const { nodes, colorStyles } = documentOf(target);
    expect((nodes.i as { children?: unknown }).children).toEqual(['n2']);
    expect(colorStyles).toEqual([{ id: 'n3', name: 'Brand', paint: RED }]);
  });

  it('finds an entry that only the replaced layer used, and fails on a full table', () => {
    const source = copied(styled(STYLES, { r: bound('brand') }), 'r');
    const target = editorOn(styled(brand(), { a: bound('x1') }));
    const [id] = oneStep(target, { type: 'pasteReplace', ids: ['a'], text: source });
    expect(refs(nodeOf(target, id!)).fill).toEqual({ style: 'x1' });
    expect(documentOf(target).colorStyles).toHaveLength(1);
    const colorStyles = Array.from({ length: 1000 }, (_, at) => ({
      ...{ id: `c${at}`, name: `S${at}`, paint: BLUE },
    }));
    const full = editorOn(styled({ colorStyles }, { a: rect(GREEN) }));
    fails(
      full,
      { type: 'pasteReplace', ids: ['a'], text: source },
      'editor.table-limit',
      '/tables/colorStyles',
    );
    expect(full.drawn()).toBe(0);
  });

  it('leaves a style out that an override replaced', () => {
    const page = component({ overrides: { in: { fills: [{ ...fill(0), paint: BLUE }] } } });
    const target = editorOn(styled({}, { a: rect(GREEN) }));
    const text = copied(styled(STYLES, page), 'i');
    oneStep(target, { type: 'pasteReplace', ids: ['a'], text });
    valid(documentOf(target));
    expect(documentOf(target).colorStyles).toBeUndefined();
    expect(documentOf(target).effectStyles).toHaveLength(1);
    expect(target.drawn()).toBe(6);
  });

  it('trusts the IDs of the own clipboard', () => {
    const target = editorOn(styled(STYLES, { r: bound('brand'), a: rect(GREEN) }));
    ok(target, { type: 'copy', ids: ['r'] });
    ok(target, { type: 'updateColorStyle', id: 'brand', name: 'Renamed' });
    const [id] = oneStep(target, { type: 'pasteReplace', ids: ['a'] });
    expect(refs(nodeOf(target, id!)).fill).toEqual({ style: 'brand' });
    expect(documentOf(target).colorStyles).toHaveLength(2);
  });
});
