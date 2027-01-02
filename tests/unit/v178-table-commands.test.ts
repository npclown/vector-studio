import {
  parseDocument,
  serializeDocument,
  validateDocument,
  type DocumentV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, DocumentCommand, Editor } from '../../packages/editor-core/src/index.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
import { documentOf, ok, oneStep } from '../support/v122-nested.js';
import {
  entriesOf,
  TABLES,
  tableDocument,
  tableEditor,
  tablesText,
  type Table,
} from '../support/v178-tables.js';

// V-178 U1 (docs/plans/viz-v178-style-variable-folders-contract.md): `reorderTable` (A1) and
// `renameTableEntries` (A2) on every table, and that nothing of the format changes (A3).

const PAGE: DocumentV8 = (() => {
  const result = parseDocument(tablesText());
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
})();
const open = (): Editor => tableEditor(PAGE);
const idsOf = (document: DocumentV8, table: Table) =>
  entriesOf(document, table).map((entry) => entry.id);
const namesOf = (document: DocumentV8, table: Table) =>
  entriesOf(document, table).map((entry) => entry.name);
const depth = (editor: Editor) => editor.query({ type: 'history' }).undoDepth;
const unknownOf = (table: Table) =>
  table === 'variables' ? 'editor.unknown-variable' : 'editor.unknown-style';
const reorder = (table: unknown, ids: unknown) => ({ type: 'reorderTable', table, ids }) as Command;
const rename = (table: unknown, names: unknown) =>
  ({ type: 'renameTableEntries', table, names }) as Command;

/** Everything of the document but the entries of `table`, each part as the object it is. */
function others(document: DocumentV8, table: Table): unknown[] {
  const { variables } = document;
  return [
    ...[document.nodes, document.pages],
    ...TABLES.filter((name) => name !== table).map((name) => document[name]),
    ...(table === 'variables' ? [variables!.modes, variables!.mode] : []),
  ].flatMap((part): unknown[] =>
    typeof part === 'object' ? [part, ...(Object.values(part) as unknown[])] : [part],
  );
}

/** Expects `after` to differ from `before` in the entries of `table` alone. */
function expectOnly(before: DocumentV8, after: DocumentV8, table: Table): void {
  const [kept, now] = [others(before, table), others(after, table)];
  expect(now).toHaveLength(kept.length);
  // The record of nodes is a new object for each step; the nodes in it are the same.
  for (const [index, part] of now.entries()) {
    if (part === after.nodes || part === after.pages) expect(part).toEqual(kept[index]);
    else expect(part).toBe(kept[index]);
  }
  const check = validateDocument(JSON.parse(serializeDocument(after)));
  expect(check.ok ? null : check).toBeNull();
}

/** The failure of a command that changes nothing, as `code path`. */
function refused(editor: Editor, command: Command): string | null {
  const before = documentOf(editor);
  const result = editor.execute(command);
  expect(documentOf(editor)).toBe(before);
  return result.ok ? null : `${result.code}${result.path === undefined ? '' : ` ${result.path}`}`;
}

/** What a page shows: the exported scene and the drawing of the renderer. */
const shown = (editor: Editor) => [
  editor.query({ type: 'exportScene' }),
  editor.query({ type: 'exportSvg' }),
];

describe.each(TABLES)('V178-A1 reorderTable: %s', (table) => {
  const ids = idsOf(PAGE, table);

  it.each([
    ['a reversed order', [...ids].reverse()],
    ['one entry moved', [...ids.slice(1), ids[0]!]],
  ])('writes %s in one undo step', (_, order) => {
    const editor = open();
    const base = documentOf(editor);
    expect(oneStep(editor, reorder(table, order))).toEqual([]);
    const after = documentOf(editor);
    expect(idsOf(after, table)).toEqual(order);
    expectOnly(base, after, table);
    for (const entry of entriesOf(after, table)) {
      expect(entriesOf(base, table)).toContain(entry);
    }
  });

  it('records no step for the order it has', () => {
    const editor = open();
    const base = documentOf(editor);
    expect(ok(editor, reorder(table, ids))).toEqual([]);
    expect(documentOf(editor)).toBe(base);
    expect(depth(editor)).toBe(0);
  });

  it('refuses a list that is not one whole order', () => {
    const editor = open();
    const lists = [
      ...[undefined, null, 'a', {}, { length: 0 }, []],
      ...[ids.slice(1), [...ids, 'other'], [...ids.slice(1), 'other']],
      ...[
        [...ids, ids[0]],
        [...ids.slice(1), ids[1]],
        [...ids.slice(1), 7],
      ],
      Object.assign([...ids], { 0: undefined }),
    ];
    for (const list of lists) {
      expect(refused(editor, reorder(table, list))).toBe('editor.invalid-command /ids');
    }
  });

  it('takes only the empty list for a table the document does not hold', () => {
    const editor = tableEditor();
    const before = documentOf(editor);
    expect(ok(editor, reorder(table, []))).toEqual([]);
    expect(documentOf(editor)).toBe(before);
    expect(refused(editor, reorder(table, ['a']))).toBe('editor.invalid-command /ids');
  });
});

describe.each(TABLES)('V178-A2 renameTableEntries: %s', (table) => {
  const ids = idsOf(PAGE, table);
  const two = [
    { id: ids[2]!, name: 'Core/Main' },
    { id: ids[0]!, name: 'x'.repeat(200) },
  ];

  it('changes two names in one step, as the update commands do one by one', () => {
    const editor = open();
    const base = documentOf(editor);
    expect(oneStep(editor, rename(table, two))).toEqual([]);
    const after = documentOf(editor);
    const names = namesOf(PAGE, table);
    expect(namesOf(after, table)).toEqual([
      two[1]!.name,
      names[1],
      two[0]!.name,
      ...names.slice(3),
    ]);
    expect(idsOf(after, table)).toEqual(ids);
    expectOnly(base, after, table);
    for (const [index, entry] of entriesOf(after, table).entries()) {
      const was = entriesOf(base, table)[index]!;
      if (two.some(({ id }) => id === entry.id)) expect({ ...entry, name: was.name }).toEqual(was);
      else expect(entry).toBe(was);
    }

    const single = open();
    const type = {
      colorStyles: 'updateColorStyle',
      textStyles: 'updateTextStyle',
      effectStyles: 'updateEffectStyle',
      gridStyles: 'updateGridStyle',
      variables: 'updateVariable',
    }[table];
    for (const entry of two) ok(single, { type, ...entry } as Command);
    expect(serializeDocument(documentOf(single))).toBe(serializeDocument(after));
  });

  it('records no step when every name is the one the entry has', () => {
    const editor = open();
    const base = documentOf(editor);
    const same = entriesOf(PAGE, table).map(({ id, name }) => ({ id, name }));
    expect(ok(editor, rename(table, same))).toEqual([]);
    expect(documentOf(editor)).toBe(base);
    expect(depth(editor)).toBe(0);
  });

  it('keeps the entry of an equal name beside a changed one', () => {
    const editor = open();
    const [first, second] = entriesOf(documentOf(editor), table);
    const names = [
      { id: first!.id, name: first!.name },
      { id: second!.id, name: 'Changed' },
    ];
    expect(oneStep(editor, rename(table, names))).toEqual([]);
    const after = entriesOf(documentOf(editor), table);
    expect(after[0]).toBe(first);
    expect(after[1]).toEqual({ ...second, name: 'Changed' });
  });

  it('refuses in order: the list, the names, the IDs', () => {
    const editor = open();
    const id = ids[0]!;
    const good = { id, name: 'Good' };
    const many = (count: number) =>
      Array.from({ length: count }, (_, at) => ({ id: `id${at}`, name: 'Good' }));
    const lists = [
      ...[undefined, null, 'a', {}, [], many(1001), [null], ['a'], [[]], [{}], [{ id }]],
      ...[[{ name: 'Good' }], [{ id, name: 'Good', more: 1 }], [{ id, title: 'Good' }]],
      ...[[{ id: 7, name: 'Good' }], [good, good], new Array(1)],
      // Before a bad name, also one that comes earlier.
      [
        { id, name: '' },
        { id: 7, name: 'Good' },
      ],
    ];
    for (const list of lists) {
      expect(refused(editor, rename(table, list))).toBe('editor.invalid-command /names');
    }
    for (const name of ['', 'x'.repeat(201), 7, null, undefined, 'a\u0000']) {
      // Before an unknown ID.
      const list = [
        { id: 'gone', name: 'Good' },
        { id, name },
        { id: 'more', name: '' },
      ];
      expect(refused(editor, rename(table, list))).toBe('editor.invalid-command /names/1/name');
    }
    for (const list of [many(1), many(1000), [good, ...many(1)]]) {
      expect(refused(editor, rename(table, list))).toBe(unknownOf(table));
    }
    expect(refused(tableEditor(), rename(table, [good]))).toBe(unknownOf(table));
  });
});

describe('V178-A1, A2 both commands', () => {
  it('refuse a name that is none of the five tables, before anything else', () => {
    const editor = open();
    for (const table of [undefined, null, 7, '', 'nodes', 'colors', '__proto__', ['colorStyles']]) {
      for (const command of [reorder(table, 'bad'), rename(table, 'bad')]) {
        expect(refused(editor, command)).toBe('editor.invalid-command /table');
      }
    }
  });

  it('take a full table of 1,000 entries', () => {
    const style = PAGE.colorStyles![0]!;
    const colorStyles = Array.from({ length: 1000 }, (_, at) => ({ ...style, id: `c${at}` }));
    const ids = new Set(PAGE.colorStyles!.map(({ id }) => id));
    const nodes = Object.fromEntries(
      Object.entries(PAGE.nodes).map(([id, node]) => {
        const fill = node.bindings?.fill;
        if (fill === undefined || !('style' in fill) || !ids.has(fill.style)) return [id, node];
        const { fill: _fill, ...bindings } = node.bindings!;
        void _fill;
        return [id, { ...node, bindings }];
      }),
    ) as DocumentV8['nodes'];
    const editor = tableEditor({ ...PAGE, colorStyles, nodes });
    const order = colorStyles.map(({ id }) => id).reverse();
    oneStep(editor, reorder('colorStyles', order));
    const names = order.map((id) => ({ id, name: `All/${id}` }));
    oneStep(editor, rename('colorStyles', names));
    expect(
      entriesOf(documentOf(editor), 'colorStyles').map(({ id, name }) => ({ id, name })),
    ).toEqual(names);
  });

  it('change nothing that is drawn, and send the renderer nothing', () => {
    const editor = open();
    const renderer = new RecordingRenderer();
    editor.attachRenderer(renderer);
    const before = structuredClone(shown(editor));
    const sent = () => renderer.calls.filter((call) => call.method !== 'setCamera').length;
    const calls = sent();
    expect(calls).toBeGreaterThan(0);
    const touched: unknown[] = [];
    editor.subscribe((event) => {
      if (event.type === 'document') touched.push(...event.touched);
    });
    for (const table of TABLES) {
      const ids = idsOf(PAGE, table);
      ok(editor, reorder(table, [...ids].reverse()));
      ok(
        editor,
        rename(
          table,
          ids.map((id) => ({ id, name: `All/${id}` })),
        ),
      );
      expect(shown(editor)).toEqual(before);
    }
    expect(depth(editor)).toBe(2 * TABLES.length);
    expect(touched).toEqual([]);
    expect(sent()).toBe(calls);
  });

  it('run inside a gesture, as the other table commands', () => {
    const editor = open();
    const gesture = editor.beginGesture()!;
    // A gesture that changes no layer records no step, whatever it did to the tables.
    const layer = PAGE.pages[0]!.children[0]!;
    gesture.update({ type: 'setStyle', ids: [layer], style: { opacity: 0.25 } });
    const ids = [...idsOf(PAGE, 'variables')].reverse();
    expect(gesture.update(reorder('variables', ids) as DocumentCommand).ok).toBe(true);
    const names = [{ id: ids[0]!, name: 'Core/Main' }];
    expect(gesture.update(rename('variables', names) as DocumentCommand).ok).toBe(true);
    gesture.commit();
    expect(depth(editor)).toBe(1);
    expect(idsOf(documentOf(editor), 'variables')).toEqual(ids);
    expect(namesOf(documentOf(editor), 'variables')[0]).toBe('Core/Main');
    ok(editor, { type: 'undo' });
    expect(documentOf(editor)).toEqual(PAGE);
  });
});

describe('V178-A3 the format', () => {
  const revision = (text: string) =>
    (JSON.parse(text) as { formatRevision?: number }).formatRevision;

  it('reads the fixture written before U1 and writes the same bytes', () => {
    expect(serializeDocument(PAGE)).toBe(tablesText());
    expect(serializeDocument(tableDocument())).toBe(tablesText());
  });

  it('writes and reads back changed orders and names with the same revision', () => {
    const editor = open();
    for (const table of TABLES) {
      const ids = idsOf(PAGE, table);
      ok(editor, reorder(table, [...ids].reverse()));
      ok(editor, rename(table, [{ id: ids[0]!, name: ' A / b//C/' }]));
    }
    const text = serializeDocument(documentOf(editor));
    expect(revision(text)).toBe(revision(tablesText()));
    const back = parseDocument(text);
    expect(back.ok && back.document).toEqual(documentOf(editor));
  });
});
