import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { EditorProvider, LayerTree, type LayerTreeProps } from '@vector-studio/ui';
import { createElement, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { layerMenuItems } from '../../packages/ui/src/context-menu-model.js';
import {
  ancestorIds,
  createLayerRowCache,
  layerRows,
  layerSearchQuery,
  mountedIndexes,
  searchLayerRows,
  windowRange,
} from '../../packages/ui/src/layer-model.js';

// V-96 contract (docs/plans/viz-v96-layer-search-menu-contract.md), V96-A01 to A03: the search
// rows and the row menu's items as pure functions against a real editor, and the `LayerTree`
// markup with and without the new props.

const frame = { x: 10, y: 20, width: 30, height: 40 };
const none: ReadonlySet<string> = new Set();

function editor(): Editor {
  return createEditor({ ids: createCounterIdSource('n') });
}

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code}`);
  return result.ids;
}

const rect = (target: Editor, name: string) =>
  ok(target, { type: 'createRectangle', frame, name })[0]!;

const group = (target: Editor, ids: readonly string[], name: string) => {
  const id = ok(target, { type: 'groupNodes', ids, kind: 'group' })[0]!;
  ok(target, { type: 'setNodeProps', id, props: { name } });
  return id;
};

const search = (target: Editor, text: string, cache = createLayerRowCache()) => {
  const { document, activePage, selection } = target.getSnapshot();
  return searchLayerRows(document, activePage, layerSearchQuery(text), selection, cache);
};

/**
 * Back to front: "Button" (a rectangle), group "Card" holding "button label" (back) and group
 * "Inner" holding "BUTTON icon"; then "Other".
 */
function scene() {
  const target = editor();
  const button = rect(target, 'Button');
  const label = rect(target, 'button label');
  const icon = rect(target, 'BUTTON icon');
  const inner = group(target, [icon], 'Inner');
  const card = group(target, [label, inner], 'Card');
  const other = rect(target, 'Other');
  ok(target, { type: 'setSelection', ids: [] });
  return { target, button, label, icon, inner, card, other };
}

describe('V96-A01 the query (V96-S2)', () => {
  it('drops surrounding white space and case, and composes Hangul', () => {
    expect(layerSearchQuery('  BuTTon \t')).toBe('button');
    expect(layerSearchQuery('   ')).toBe('');
    // Decomposed jamo (NFD) and the composed syllables (NFC) are one query.
    expect(layerSearchQuery('\u1107\u1165\u1110\u1173\u11ab')).toBe('버튼');
  });
});

describe('V96-A01 the search rows (V96-S3)', () => {
  it('lists matches at any depth, in collapsed containers, in tree order and flat', () => {
    const { target, button, label, icon } = scene();
    const rows = search(target, ' Button ');
    // Front first, a container before its content: Card's content (Inner's icon in front of the
    // label), then the rectangle at the back.
    expect(rows.map((row) => row.id)).toEqual([icon, label, button]);
    expect(rows.map((row) => [row.depth, row.expandable, row.expanded])).toEqual([
      [0, false, false],
      [0, false, false],
      [0, false, false],
    ]);
    // The tree itself, nothing expanded, shows none of the inner ones.
    const { document, activePage } = target.getSnapshot();
    expect(layerRows(document, activePage, none, []).map((row) => row.name)).toEqual([
      'Other',
      'Card',
      'Button',
    ]);
  });

  it('matches a container by its own name and decomposed Hangul names', () => {
    const { target, card, other } = scene();
    expect(search(target, 'card').map((row) => [row.id, row.expandable])).toEqual([[card, false]]);
    ok(target, {
      type: 'setNodeProps',
      id: other,
      props: { name: '\u1107\u1165\u1110\u1173\u11ab 1' },
    });
    expect(search(target, '버튼').map((row) => row.id)).toEqual([other]);
    expect(search(target, 'nothing like it')).toEqual([]);
  });

  it('does not list the content of an instance', () => {
    const target = editor();
    const source = rect(target, 'Needle source');
    const symbol = ok(target, { type: 'createSymbol', ids: [source] })[0]!;
    const instance = ok(target, { type: 'createInstance', symbol })[0]!;
    const rows = search(target, 'needle');
    expect(rows.map((row) => row.id)).toEqual([source]);
    expect(rows.some((row) => row.id === instance)).toBe(false);
  });

  it('keeps the mark of a locked or hidden container, and the selection', () => {
    const { target, label, icon, inner, card } = scene();
    ok(target, { type: 'setNodeProps', id: inner, props: { visible: false } });
    ok(target, { type: 'setSelection', ids: [label] });
    const hidden = search(target, 'button');
    expect(hidden.find((row) => row.id === icon)!.inherited).toBe('hidden');
    expect(hidden.find((row) => row.id === label)!.inherited).toBeNull();
    expect(hidden.find((row) => row.id === label)!.selected).toBe(true);
    ok(target, { type: 'setNodeProps', id: card, props: { locked: true } });
    const locked = search(target, 'button');
    expect(locked.find((row) => row.id === icon)!.inherited).toBe('locked');
    expect(locked.find((row) => row.id === label)!.inherited).toBe('locked');
  });

  it('reuses unchanged rows, and tells a result from the tree row of the same container', () => {
    const { target, card, button } = scene();
    const cache = createLayerRowCache();
    const first = search(target, 'button', cache);
    const second = search(target, 'button', cache);
    expect(second.map((row, index) => row === first[index])).toEqual([true, true, true]);
    ok(target, { type: 'setNodeProps', id: button, props: { name: 'Button 2' } });
    const third = search(target, 'button', cache);
    expect(third.map((row, index) => row === first[index])).toEqual([true, true, false]);

    // One cache, a collapsed top-level group: tree, results, tree.
    const { document, activePage } = target.getSnapshot();
    const tree = () => layerRows(document, activePage, none, [], cache);
    const inTree = tree().find((row) => row.id === card)!;
    expect([inTree.depth, inTree.expandable, inTree.expanded]).toEqual([0, true, false]);
    const found = search(target, 'card', cache).find((row) => row.id === card)!;
    expect([found.depth, found.expandable, found.expanded]).toEqual([0, false, false]);
    expect(tree().find((row) => row.id === card)!.expandable).toBe(true);
  });

  it('gives a long result list the window of the tree', () => {
    // 2,000 layers as plain document data, copies of one created rectangle: 2,000 commands
    // would take seconds, since each costs more the more layers the page has.
    const target = editor();
    const first = rect(target, 'Item 0');
    const { document, activePage } = target.getSnapshot();
    const source = document.nodes[first]!;
    const ids = Array.from({ length: 2000 }, (_, index) => `copy-${index}`);
    const long = {
      ...document,
      pages: document.pages.map((page) =>
        page.id === activePage ? { ...page, children: ids } : page,
      ),
      nodes: Object.fromEntries(
        ids.map((id, index) => [id, { ...source, id, name: `Item ${index}` }]),
      ),
    };
    // With a cache, as the tree always passes one.
    const rows = searchLayerRows(
      long,
      activePage,
      layerSearchQuery('item'),
      [],
      createLayerRowCache(),
    );
    expect(rows).toHaveLength(2000);
    // Front first: the last child leads.
    expect([rows[0]!.name, rows[1999]!.name]).toEqual(['Item 1999', 'Item 0']);
    expect(searchLayerRows(long, activePage, layerSearchQuery('item 199'), [])).toHaveLength(11);
    const range = windowRange(rows.length, 24, 0, 240);
    expect(mountedIndexes(range, rows.length, true, null, null).length).toBeLessThan(40);
  });

  it('names the containers above a layer, nearest first', () => {
    const { target, icon, inner, card, button } = scene();
    const { document } = target.getSnapshot();
    expect(ancestorIds(document, icon)).toEqual([inner, card]);
    expect(ancestorIds(document, button)).toEqual([]);
    expect(ancestorIds(document, 'missing')).toEqual([]);
  });
});

describe('V96-A03 the row menu items (V96-M2)', () => {
  const ids = (target: Editor) =>
    layerMenuItems(target.getSnapshot(), () => {}).map((entries) =>
      entries.map((entry) => entry.testId),
    );

  it('has the canvas menu items without "Paste here", and Rename after the first group', () => {
    const { target, button } = scene();
    ok(target, { type: 'setSelection', ids: [button] });
    expect(ids(target)).toEqual([
      ['context-copy', 'context-cut', 'context-duplicate', 'context-delete'],
      ['context-rename'],
      ['context-copy-as-png', 'context-copy-as-svg', 'context-copy-as-css'],
      ['context-copy-style', 'context-paste-style', 'context-paste-replace'],
      ['context-select-same-fill'],
      ['context-front', 'context-forward', 'context-backward', 'context-back'],
      [
        'context-flip-horizontal',
        'context-flip-vertical',
        'context-rotate-right',
        'context-rotate-left',
      ],
      [
        'context-group',
        'context-frame-selection',
        'context-section-selection',
        'context-ungroup',
        'context-mask',
      ],
      ['context-auto-layout-add'],
      ['context-visibility', 'context-lock'],
      [
        'context-create-symbol',
        'context-create-instance',
        'context-detach',
        'context-combine-variants',
      ],
      ['context-zoom-selection'],
    ]);
    ok(target, { type: 'setSelection', ids: [] });
    expect(ids(target)).toEqual([]);
  });

  it('renames one layer through the callback, with the keymap chord, and no command', () => {
    const { target, button, other } = scene();
    ok(target, { type: 'setSelection', ids: [button] });
    const asked: string[] = [];
    const find = () =>
      layerMenuItems(target.getSnapshot(), (id) => asked.push(id))
        .flat()
        .find((entry) => entry.testId === 'context-rename')!;
    const one = find();
    expect([one.label, one.shortcut, one.disabled]).toEqual(['Rename', 'F2', false]);
    const before = target.getSnapshot();
    const sent: Command[] = [];
    expect(
      one.run!((command) => {
        sent.push(command);
        return target.execute(command);
      }),
    ).toBeNull();
    expect(asked).toEqual([button]);
    expect(sent).toEqual([]);
    expect(target.getSnapshot()).toBe(before);
    ok(target, { type: 'setSelection', ids: [button, other] });
    const two = find();
    expect([two.disabled, two.run]).toEqual([true, null]);
  });

  it('runs duplicate, hide and delete as one undo step each', () => {
    const { target, button, other } = scene();
    ok(target, { type: 'setSelection', ids: [button, other] });
    const depth = () => target.getSnapshot().history.undoDepth;
    const run = (testId: string) => {
      const entry = layerMenuItems(target.getSnapshot(), () => {})
        .flat()
        .find((candidate) => candidate.testId === testId)!;
      const before = depth();
      const result = entry.run!((command) => target.execute(command));
      expect(result?.ok, testId).toBe(true);
      expect(depth() - before, testId).toBe(1);
    };
    run('context-visibility');
    const { nodes } = target.getSnapshot().document;
    expect([nodes[button]!.visible, nodes[other]!.visible]).toEqual([false, false]);
    run('context-duplicate');
    expect(target.getSnapshot().selection).toHaveLength(2);
    expect(target.getSnapshot().selection).not.toContain(button);
    ok(target, { type: 'setSelection', ids: [button, other] });
    run('context-delete');
    const after = target.getSnapshot().document.nodes;
    expect([after[button], after[other]]).toEqual([undefined, undefined]);
  });
});

describe('V96-A02 LayerTree markup (V96-S1, V96-M1)', () => {
  const markup = (target: Editor, props: LayerTreeProps) =>
    renderToString(
      createElement(
        EditorProvider,
        { editor: target },
        createElement(LayerTree as ComponentType<LayerTreeProps>, props),
      ),
    );

  it('has no search field and no menu without the props', () => {
    const { target } = scene();
    const html = markup(target, {});
    expect(html).not.toContain('layer-search');
    expect(html).not.toContain('role="search"');
    expect(html).not.toContain('role="menu"');
    // With only the menu turned on nothing shows until a row is right clicked.
    expect(markup(target, { rowMenu: true })).toBe(html);
  });

  it('has the field between the arrange buttons and the list with `search`', () => {
    const { target } = scene();
    const html = markup(target, { search: true });
    const field = html.indexOf('data-testid="layer-search"');
    expect(field).toBeGreaterThan(html.indexOf('aria-label="arrange"'));
    expect(field).toBeLessThan(html.indexOf('data-testid="layer-list-viewport"'));
    expect(html).toContain('aria-label="Search layers"');
    // No text yet: no clear button, no count, and the tree's rows.
    expect(html).not.toContain('layer-search-clear');
    expect(html).not.toContain('layer-search-count');
    expect(html.match(/<li /gu)).toHaveLength(3);
  });
});
