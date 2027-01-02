import { describe, expect, it } from 'vitest';
import type { Command } from '../../packages/editor-core/src/index.js';
import { bindableColours } from '../../packages/ui/src/colour-lists.js';
import {
  folderTree,
  nameFolders,
  shownEntries,
  type FolderItem,
  type NamedEntry,
} from '../../packages/ui/src/index.js';
import {
  effectStyleOptions,
  gridStyleOptions,
  linkOptions,
  paintOptions,
  tablesOfDocument,
  textStyleOptions,
  variableOptions,
  type BindOption,
} from '../../packages/ui/src/styles-model.js';
import { dropIndex, stepIndex } from '../../packages/ui/src/page-drag.js';
import {
  entryId,
  folderId,
  folderKey,
  itemId,
  moveItemCommand,
  renameFolder,
} from '../../packages/ui/src/table-list-model.js';
import { documentOf, ok } from '../support/v122-nested.js';
import { entriesOf, TABLES, tableDocument, tableEditor } from '../support/v178-tables.js';

// V-178 contract (docs/plans/viz-v178-style-variable-folders-contract.md): the folders of names
// (V178-A4) and the model of the panel's lists (A5). tests/v178-table-folders has the studio.

/** Entries whose IDs are the numbers from 1. */
const named = (...names: string[]): readonly NamedEntry[] =>
  names.map((name, index) => ({ id: `${index + 1}`, name }));
/** A tree as text: an entry by its ID, a folder by its own part and its content. */
const drawn = (items: readonly FolderItem<NamedEntry>[]): string =>
  items
    .map((item) =>
      item.kind === 'entry' ? item.entry.id : `${item.path.at(-1)!}(${drawn(item.items)})`,
    )
    .join(' ');
const idsOf = (command: Command | null) =>
  command?.type === 'reorderTable' ? command.ids.join(' ') : null;
const namesOf = (command: Command) =>
  command.type === 'renameTableEntries'
    ? Object.fromEntries(command.names.map(({ id, name }) => [id, name]))
    : null;

describe('V178-A4 folders of names', () => {
  it.each([
    ['Grey', []],
    ['Brand/Blue', ['Brand']],
    ['A/B/C/x', ['A', 'B', 'C']],
    [' Brand /\tBlue ', ['Brand']],
    ['A//B/ /x', ['A', 'B']],
    ['/', []],
    [' / ', []],
    ['Brand/', []],
    ['/Brand', []],
    ['/Brand/Blue/', ['Brand']],
    ['brand/Blue', ['brand']],
    ['__proto__/constructor/x', ['__proto__', 'constructor']],
  ])('%j is in %j', (name, folders) => {
    expect(nameFolders(name)).toEqual(folders);
  });

  it.each([
    ['no folder', ['C', 'A', 'B'], '1 2 3'],
    ['one folder, scattered', ['A/x', 'Grey', 'A / y'], 'A(1 3) 2'],
    ['a sub-folder before the own entries', ['A/B/x', 'Grey', 'A/y', 'A/B/z'], 'A(B(1 4) 3) 2'],
    ['three levels', ['x', 'A/B/C/y', 'A/z', 'A/B/w'], '1 A(B(C(2) 4) 3)'],
    ['case', ['A/x', 'a/y'], 'A(1) a(2)'],
    ['an entry named as a folder', ['A', 'A/x', 'A/'], '1 A(2) 3'],
    ['names of an object', ['__proto__/x', 'constructor/y'], '__proto__(1) constructor(2)'],
    ['nothing', [], ''],
  ])('%s', (_, names, tree) => {
    const entries = named(...names);
    expect(drawn(folderTree(entries))).toBe(tree);
    const shown = shownEntries(entries);
    expect([...shown].sort((a, b) => Number(a.id) - Number(b.id))).toEqual(entries);
    expect(shown.map(({ id }) => id).join(' ')).toBe(tree.replace(/[^\d ]+\(|\)/gu, ''));
    // The shown order, once written, is the table's own.
    expect(shownEntries(shown)).toEqual(shown);
    expect(drawn(folderTree(shown))).toBe(tree);
  });

  it('shows each table of a document so after `reorderTable` too', () => {
    const editor = tableEditor(tableDocument());
    for (const table of TABLES) {
      const shown = shownEntries(entriesOf(documentOf(editor), table));
      ok(editor, { type: 'reorderTable', table, ids: shown.map(({ id }) => id) });
      const now = entriesOf(documentOf(editor), table);
      expect(now).toEqual(shown);
      expect(shownEntries(now)).toEqual(now);
    }
  });
});

describe('V178-A5 moves', () => {
  // A(1 3 B(4 6)) 2 C(5)
  const entries = named('A/x', 'Grey', 'A/y', 'A/B/z', 'C/u', 'A/B/w');
  const level = (path: readonly string[]) => {
    let items = folderTree(entries);
    for (const part of path) {
      const inner = items.find((item) => item.kind === 'folder' && item.path.at(-1) === part);
      items = (inner as Extract<(typeof items)[number], { kind: 'folder' }>).items;
    }
    return items.map((item) => ({ id: itemId(item) }));
  };
  const drop = (path: readonly string[], id: string, gap: number) =>
    idsOf(moveItemCommand('colorStyles', entries, path, id, dropIndex(level(path), id, gap)));
  const step = (path: readonly string[], id: string, by: -1 | 1) =>
    idsOf(moveItemCommand('colorStyles', entries, path, id, stepIndex(level(path), id, by)));
  const [A, B, C] = [folderId(['A']), folderId(['A', 'B']), folderId(['C'])];

  it.each([
    [[], A, [null, null, '2 1 3 4 6 5', '2 5 1 3 4 6']],
    [[], entryId('2'), ['2 1 3 4 6 5', null, null, '1 3 4 6 5 2']],
    [[], C, ['5 1 3 4 6 2', '1 3 4 6 5 2', null, null]],
    [['A'], entryId('1'), [null, null, '3 1 4 6 2 5', '3 4 6 1 2 5']],
    [['A'], B, ['4 6 1 3 2 5', '1 4 6 3 2 5', null, null]],
    [['A', 'B'], entryId('6'), ['1 3 6 4 2 5', null, null]],
    [['C'], entryId('5'), [null, null]],
  ])('in %j, %s to each gap', (path, id, orders) => {
    expect(orders.map((_, gap) => drop(path, id, gap))).toEqual(orders);
  });

  it.each([
    [[], A, null, '2 1 3 4 6 5'],
    [[], entryId('2'), '2 1 3 4 6 5', '1 3 4 6 5 2'],
    [[], C, '1 3 4 6 5 2', null],
    [['A'], B, '1 4 6 3 2 5', null],
    [['A', 'B'], entryId('4'), null, '1 3 6 4 2 5'],
    [['C'], entryId('5'), null, null],
  ])('in %j, %s by a key', (path, id, up, down) => {
    expect([step(path, id, -1), step(path, id, 1)]).toEqual([up, down]);
  });

  it('sends every ID of the table, which the editor takes', () => {
    const editor = tableEditor(tableDocument());
    for (const table of TABLES) {
      const before = entriesOf(documentOf(editor), table);
      const siblings = folderTree(before).map((item) => ({ id: itemId(item) }));
      const command = moveItemCommand(table, before, [], siblings.at(-1)!.id, 0)!;
      ok(editor, command);
      const now = folderTree(entriesOf(documentOf(editor), table));
      expect(now.map(itemId)).toEqual([
        siblings.at(-1)!.id,
        ...siblings.slice(0, -1).map((s) => s.id),
      ]);
    }
  });
});

describe('V178-A5 folder names', () => {
  const entries = named('Brand/Blue', 'Grey', ' Brand / Dark//Red', 'Core/x', 'Brand/Dark/Deep/y');
  const rename = (path: readonly string[], text: string) =>
    renameFolder('variables', entries, path, text);
  const renamed = (path: readonly string[], text: string) => {
    const change = rename(path, text)!;
    const names = namesOf(change.command)!;
    const after = entries.map(({ id, name }) => ({ id, name: names[id] ?? name }));
    return { names, tree: drawn(folderTree(after)) };
  };

  it.each([
    [
      'a plain name',
      ['Brand'],
      'Main',
      ['Main/Blue', 'Main/Dark/Red', 'Main/Dark/Deep/y'],
      'Main(1 Dark(3 Deep(5))) 2 Core(4)',
    ],
    [
      'spaces',
      ['Brand'],
      '  Main ',
      ['Main/Blue', 'Main/Dark/Red', 'Main/Dark/Deep/y'],
      'Main(1 Dark(3 Deep(5))) 2 Core(4)',
    ],
    [
      'a name with "/"',
      ['Brand'],
      'New/Main',
      ['New/Main/Blue', 'New/Main/Dark/Red', 'New/Main/Dark/Deep/y'],
      'New(Main(1 Dark(3 Deep(5)))) 2 Core(4)',
    ],
    [
      'into an existing folder',
      ['Brand'],
      'Core / Main',
      ['Core/Main/Blue', 'Core/Main/Dark/Red', 'Core/Main/Dark/Deep/y'],
      'Core(Main(1 Dark(3 Deep(5))) 4) 2',
    ],
    [
      'the name of an existing folder',
      ['Brand'],
      'Core',
      ['Core/Blue', 'Core/Dark/Red', 'Core/Dark/Deep/y'],
      'Core(1 Dark(3 Deep(5)) 4) 2',
    ],
    [
      'an empty name',
      ['Brand'],
      '',
      ['Blue', 'Dark/Red', 'Dark/Deep/y'],
      '1 2 Dark(3 Deep(5)) Core(4)',
    ],
  ])('%s', (_, path, text, [one, three, five], tree) => {
    expect(renamed(path, text)).toEqual({ names: { 1: one, 3: three, 5: five }, tree });
  });

  it('an inner folder', () => {
    expect(renamed(['Brand', 'Dark'], 'Night').names).toEqual({
      3: 'Brand/Night/Red',
      5: 'Brand/Night/Deep/y',
    });
    expect(renamed(['Brand', 'Dark'], ' / ').names).toEqual({ 3: 'Brand/Red', 5: 'Brand/Deep/y' });
  });

  it('the name it has sends nothing, a name too long is sent', () => {
    for (const text of ['Brand', ' Brand ', '/Brand/']) expect(rename(['Brand'], text)).toBeNull();
    const long = 'x'.repeat(201);
    expect(namesOf(rename(['Core'], long)!.command)).toEqual({ 4: `${long}/x` });
  });

  it.each<[string[], string, string[][], string[][]]>([
    [['Brand'], 'Main', [['Brand'], ['Brand', 'Dark']], [['Main'], ['Main', 'Dark']]],
    [['Brand'], 'Main', [['Core'], ['Brand', 'Dark']], [['Core'], ['Main', 'Dark']]],
    // The folder of the new outer name is a new one, and open.
    [['Brand'], 'New/Main', [['Brand']], [['New', 'Main']]],
    [['Brand'], 'Brand/Dark', [['Brand']], [['Brand', 'Dark']]],
    [['Brand'], 'Brand/Dark', [['Brand', 'Dark']], [['Brand', 'Dark', 'Dark']]],
    // A folder that was there keeps its own state.
    [['Brand'], 'Core', [['Brand'], ['Brand', 'Dark']], [['Core', 'Dark']]],
    [['Brand'], 'Core', [['Core']], [['Core']]],
    // A dissolved folder's state is gone, those inside it keep theirs.
    [['Brand'], '', [['Brand'], ['Brand', 'Dark']], [['Dark']]],
    [
      ['Brand', 'Dark'],
      '',
      [
        ['Brand', 'Dark'],
        ['Brand', 'Dark', 'Deep'],
      ],
      [['Brand', 'Deep']],
    ],
    [['Brand', 'Dark'], 'Night', [['Brand']], [['Brand']]],
  ])('%j to %j: the closed folders %j are %j', (path, text, closed, after) => {
    const { closedAfter } = rename(path, text)!;
    expect([...closedAfter(new Set(closed.map(folderKey)))].sort()).toEqual(
      after.map(folderKey).sort(),
    );
  });
});

describe('V178-A5 the menus', () => {
  const names = (options: readonly BindOption[]) => options.map(({ label }) => label.name);

  it('follow the shown order, with full names', () => {
    const document = tableDocument();
    const tables = tablesOfDocument(document);
    const shown = (table: (typeof TABLES)[number]) =>
      shownEntries(entriesOf(document, table)).map(({ name }) => name);
    expect(shown('textStyles')).not.toEqual(entriesOf(document, 'textStyles').map((e) => e.name));
    expect(names(textStyleOptions(tables))).toEqual(shown('textStyles'));
    expect(names(effectStyleOptions(tables))).toEqual(shown('effectStyles'));
    expect(names(gridStyleOptions(tables))).toEqual(shown('gridStyles'));
    const colours = shownEntries(document.variables!.items)
      .filter(({ type }) => type === 'color')
      .map(({ name }) => name);
    expect(names(paintOptions(tables))).toEqual([...shown('colorStyles'), ...colours]);
    const { styles, variables } = bindableColours(tables);
    expect(styles.map(({ name }) => name)).toEqual(shown('colorStyles'));
    expect(variables.map(({ name }) => name)).toEqual(colours);
  });

  it('order a table first and filter it then', () => {
    const editor = tableEditor();
    const add = (name: string, kind: 'number' | 'color', value: unknown) =>
      ok(editor, { type: 'createVariable', name, kind, value } as Command);
    const ink = { r: 1, g: 0, b: 0, a: 1 };
    add('Brand/size', 'number', 1);
    add('Grey', 'color', ink);
    add('Brand/Blue', 'color', ink);
    add('Flat', 'number', 1);
    add('Brand/gap', 'number', 1);
    const tables = tablesOfDocument(documentOf(editor));
    expect(names(paintOptions(tables))).toEqual(['Brand/Blue', 'Grey']);
    expect(bindableColours(tables).variables.map(({ name }) => name)).toEqual([
      'Brand/Blue',
      'Grey',
    ]);
    expect(names(variableOptions(tables, 'opacity'))).toEqual(['Brand/size', 'Brand/gap', 'Flat']);
    const { items, mode } = tables.variables!;
    const flat = items.find(({ name }) => name === 'Flat')!;
    expect(names(linkOptions(tables, flat, mode))).toEqual(['Brand/size', 'Brand/gap']);
  });
});
