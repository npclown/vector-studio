import {
  createCounterIdSource,
  createEditor,
  type Command,
  type DocumentV8,
  type Editor,
  type LayoutGrid,
  type NodeV8,
} from '@vector-studio/editor-core';
import { EditorProvider, PropertySections, StylesPanel } from '@vector-studio/ui';
import { createElement, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GridAddButtons, GridRowFields } from '../../packages/ui/src/layout-grid-fields.js';
import {
  addGridCommand,
  editedGrids,
  gridAlignCommand,
  gridColorCommand,
  gridNumberCommand,
  gridOpacityCommand,
  gridTypeCommand,
  newLayoutGrid,
  removeGridCommand,
  toggleGridCommand,
} from '../../packages/ui/src/layout-grid-model.js';
import { PickerHost } from '../../packages/ui/src/picker-host.js';
import {
  addGridStyleCommand,
  bindCommand,
  bindingState,
  createGridStyleCommand,
  gridStyleOptions,
  gridsText,
  nextGridStyleName,
  tablesOfDocument,
  type StyleTables,
} from '../../packages/ui/src/styles-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-138 contract (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md),
// V138-A12: the pure side and the markup of the Layout grid section's `Grid style` row (C-U1) and
// the Local styles panel's grid styles (C-U2). The open menu and the fields under `Edit` are in
// tests/v39-styles/v138-grid-styles.spec.ts.

const GRID = newLayoutGrid('grid');
const COLUMNS = newLayoutGrid('columns');
const ROWS = { ...newLayoutGrid('rows'), count: 3 } as LayoutGrid;
const PAGE = { id: 'g1', name: 'Page', grids: [GRID, COLUMNS, ROWS] };
const tables: StyleTables = { gridStyles: [PAGE] };

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

const editor = () =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout() });
const documentOf = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const frame = (target: Editor, layoutGrids: readonly LayoutGrid[] = []) => {
  const id = ok(target, {
    type: 'createFrame',
    frame: { x: 0, y: 0, width: 100, height: 100 },
  })[0]!;
  ok(target, { type: 'setNodeProps', id, props: { layoutGrids } });
  return id;
};
const markup = (target: Editor, panel: ComponentType) =>
  renderToString(createElement(EditorProvider, { editor: target }, createElement(panel)));

describe('V138-A12 the model', () => {
  it('names and lists the grid styles', () => {
    expect(gridsText(PAGE.grids)).toBe('Grid 10, 5 columns, 3 rows');
    expect(
      gridsText([{ ...COLUMNS, count: 1 } as LayoutGrid, { ...ROWS, count: 1 } as LayoutGrid]),
    ).toBe('1 column, 1 row');
    const label = { name: 'Page', swatch: null, value: '', detail: 'Grid 10, 5 columns, 3 rows' };
    expect(gridStyleOptions(tables)).toEqual([{ ref: { style: 'g1' }, kind: 'style', label }]);
    expect(gridStyleOptions({})).toEqual([]);
    const node = { bindings: { gridStyle: { style: 'g1' } } } as unknown as NodeV8;
    expect(bindingState(tables, [node], 'gridStyle')).toMatchObject({ state: 'one', label });
    expect(nextGridStyleName({})).toBe('Grid style 1');
    expect(nextGridStyleName({ gridStyles: [{ ...PAGE, name: 'Grid style 2' }] })).toBe(
      'Grid style 3',
    );
  });

  it("creates from the frame's grids in two steps, or the default grid in the panel", () => {
    const target = editor();
    const depth = () => target.query({ type: 'history' }).undoDepth;
    const id = frame(target);
    const command = () =>
      createGridStyleCommand(
        tablesOfDocument(documentOf(target)),
        documentOf(target).nodes[id] as { id: string; layoutGrids?: readonly LayoutGrid[] },
      );
    expect(command()).toBeNull();
    ok(target, { type: 'setNodeProps', id, props: { layoutGrids: [COLUMNS] } });
    expect(command()).toEqual({ type: 'createGridStyle', name: 'Grid style 1', grids: [COLUMNS] });
    const before = depth();
    const style = ok(target, command()!)[0]!;
    ok(target, bindCommand([id], 'gridStyle', { style }));
    expect(depth()).toBe(before + 2);
    const add = addGridStyleCommand(tablesOfDocument(documentOf(target)));
    expect(add).toEqual({ type: 'createGridStyle', name: 'Grid style 2', grids: [GRID] });
    ok(target, add);
  });

  it('edits a list as the editor edits a frame', () => {
    const list = [GRID, COLUMNS];
    const holder = { id: 'x', layoutGrids: list };
    for (const command of [
      addGridCommand(holder, 'rows'),
      removeGridCommand(holder, 0),
      toggleGridCommand(holder, 1),
      gridTypeCommand(holder, 1, 'rows'),
      gridAlignCommand(holder, 1, 'center'),
      gridNumberCommand(holder, 1, 'count', '3'),
      gridColorCommand(holder, 0, '#00ff00'),
      gridOpacityCommand(holder, 0, '50'),
    ]) {
      const target = editor();
      const id = frame(target, list);
      ok(target, { ...command!, id } as Command);
      const { layoutGrids } = documentOf(target).nodes[id] as { layoutGrids?: unknown };
      expect(editedGrids(command!)).toEqual(layoutGrids);
      expect(layoutGrids).not.toEqual(list);
    }
    expect(editedGrids({ type: 'undo' })).toBeNull();
  });
});

describe('V138-A12 markup', () => {
  it('shows the row first in the Layout grid section, with the chip and the grids', () => {
    const target = editor();
    const id = frame(target, [COLUMNS]);
    ok(target, { type: 'setSelection', ids: [id] });
    const plain = markup(target, PropertySections);
    expect(plain).toContain('data-testid="grid-style-bind"');
    expect(plain).not.toContain('grid-style-binding');
    expect(plain.indexOf('<legend>Layout grid')).toBeLessThan(plain.indexOf('grid-style-bind'));
    expect(plain.indexOf('grid-style-bind')).toBeLessThan(plain.indexOf('layout-grid-add-grid'));
    const style = ok(target, { type: 'createGridStyle', name: 'Page', grids: [COLUMNS, ROWS] })[0]!;
    ok(target, bindCommand([id], 'gridStyle', { style }));
    const one = markup(target, PropertySections);
    expect(one).toMatch(/data-testid="grid-style-binding" data-state="one"[^>]*>Page</u);
    expect(one).toContain('data-testid="layout-grid-1-remove"');
    expect(one).not.toMatch(/data-testid="layout-grid-\d-remove" disabled/u);
  });

  it('lists the grid styles between the effect styles and the variables', () => {
    const target = editor();
    expect(markup(target, StylesPanel)).toContain('No grid styles');
    ok(target, { type: 'createGridStyle', name: 'Page', grids: PAGE.grids });
    const html = markup(target, StylesPanel);
    expect(html).not.toContain('No grid styles');
    expect(html).toContain('aria-label="Grid style 1 name"');
    expect(html).toMatch(/data-testid="grid-style-1-summary"[^>]*>Grid 10, 5 columns, 3 rows</u);
    expect(html).toMatch(/aria-expanded="false" data-testid="grid-style-1-edit"/u);
    expect(html).toMatch(/aria-label="Add grid style" data-testid="add-grid-style"/u);
    const order = ['Effect styles', 'Grid styles', 'Variables'].map((name) =>
      html.indexOf(`<legend>${name}`),
    );
    expect(order).toEqual([...order].sort((x, y) => x - y));
  });

  it("names a style's controls after it, and keeps its only grid", () => {
    const owner = { label: 'Grid style 1', testId: 'grid-style-1' };
    const node = { id: 'g1', layoutGrids: [COLUMNS] };
    const run = () => true;
    const row = (removable: boolean) =>
      renderToString(
        createElement(EditorProvider, {
          editor: createEditor(),
          children: createElement(PickerHost, {
            children: createElement(GridRowFields, {
              node,
              grid: COLUMNS,
              index: 0,
              removable,
              owner,
              run,
            }),
          }),
        }),
      );
    expect(row(true)).toContain('aria-label="Grid style 1 grid 1 count"');
    expect(row(true)).toContain('data-testid="grid-style-1-grid-0-visible"');
    expect(row(true)).not.toContain('disabled');
    expect(row(false)).toMatch(/data-testid="grid-style-1-grid-0-remove" disabled/u);
    const add = renderToString(createElement(GridAddButtons, { node, owner, run }));
    expect(add).toContain('aria-label="Add columns to Grid style 1"');
    expect(add).toContain('data-testid="grid-style-1-add-rows"');
  });
});
