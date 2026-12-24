// V-101 (docs/plans/viz-v101-component-list-swap-contract.md, sections 3 and 4, V101-A2): the
// models of the component list and of the Instance section's Component menu.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { validateDocument, type DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  componentOfInstance,
  componentRows,
  insertComponentCommand,
  swapInstanceCommand,
} from '../../packages/ui/src/component-model.js';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- fixtures are edited as untyped JSON */
type Json = Record<string, any>;
const GOOD = readFileSync(
  path.resolve(import.meta.dirname, '../fixtures/v37-variants/variants.v8.json'),
  'utf8',
);

/**
 * The variants fixture (page 1: set `set1` of `sA` and `sB`, instance `inst1` of `sA`, symbol
 * `sP` "Plain" in front) with a frame `f` in front of all holding the symbol `sF` "Plain", and a
 * second page "Parts" with the symbol `sQ` "Plain" and an instance `inst2` of `sP`.
 */
function build(): DocumentV8 {
  const value = JSON.parse(GOOD) as Json;
  const lone = (id: string, parent: string): Json => ({ ...value.nodes.sP, id, parent });
  value.nodes.f = {
    ...value.nodes.sP,
    id: 'f',
    name: 'Frame',
    type: 'frame',
    frame: { x: 600, y: 0, width: 200, height: 200 },
    children: ['sF'],
  };
  value.nodes.sF = { ...lone('sF', 'f'), frame: { x: 10, y: 10, width: 60, height: 30 } };
  value.pages[0].children.push('f');
  value.nodes.sQ = lone('sQ', 'page-2');
  value.nodes.inst2 = { ...value.nodes.inst1, id: 'inst2', parent: 'page-2', symbol: 'sP' };
  delete value.nodes.inst2.overrides;
  value.nodes.inst2.textOverrides = {};
  value.pages.push({ id: 'page-2', name: 'Parts', children: ['sQ', 'inst2'] });
  const result = validateDocument(value);
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
}

describe('V101-A2 component rows', () => {
  it('lists free symbols and sets by page, front first, a set as one row', () => {
    const rows = componentRows(build(), 'page-1');
    expect(rows.map((row) => [row.id, row.label, row.page])).toEqual([
      ['sF', 'Plain', 'page-1'],
      ['sP', 'Plain', 'page-1'],
      ['set1', 'Component set', 'page-1'],
      ['sQ', 'Plain (Parts)', 'page-2'],
    ]);
    expect(rows.map((row) => row.name)).toEqual(['Plain', 'Plain', 'Component set', 'Plain']);
  });

  it('names the page of the components that are not on the active one', () => {
    expect(componentRows(build(), 'page-2').map((row) => row.label)).toEqual([
      'Plain (Page 1)',
      'Plain (Page 1)',
      'Component set (Page 1)',
      'Plain',
    ]);
  });

  it('is empty for a document without components', () => {
    const value = JSON.parse(GOOD) as Json;
    value.pages[0].children = [];
    value.nodes = {};
    const result = validateDocument(value);
    if (!result.ok) throw new Error(result.code);
    expect(componentRows(result.document, 'page-1')).toEqual([]);
  });
});

describe('V101-A2 placing', () => {
  const view = { viewport: { position: { x: 100, y: -50 }, zoom: 2 }, viewportSize: null };
  const sized = { ...view, viewportSize: { width: 801, height: 600 } };

  it('centres the source size on the view centre, in whole units', () => {
    // The centre is (100 + 801 / 4, -50 + 600 / 4) = (300.25, 100); `sP` is 60 by 30.
    expect(insertComponentCommand(build(), 'sP', sized)).toEqual({
      type: 'createInstance',
      symbol: 'sP',
      frame: { x: 270, y: 85, width: 60, height: 30 },
    });
  });

  it('uses the size of a set’s first variant', () => {
    // `sA` is 100 by 40.
    expect(insertComponentCommand(build(), 'set1', sized)).toEqual({
      type: 'createInstance',
      symbol: 'set1',
      frame: { x: 250, y: 80, width: 100, height: 40 },
    });
  });

  it('gives no frame without a viewport size or a component', () => {
    expect(insertComponentCommand(build(), 'sP', view)).toEqual({
      type: 'createInstance',
      symbol: 'sP',
    });
    expect(insertComponentCommand(build(), 'r1', sized)).toEqual({
      type: 'createInstance',
      symbol: 'r1',
    });
  });
});

describe('V101-A2 the Component menu', () => {
  it('reads the set of a variant’s instance and the symbol of a free one', () => {
    const document = build();
    expect(componentOfInstance(document, 'inst1')).toBe('set1');
    expect(componentOfInstance(document, 'inst2')).toBe('sP');
    expect(componentOfInstance(document, 'sP')).toBeNull();
    expect(componentOfInstance(document, 'zz')).toBeNull();
    // Every value the menu can show is one of its options.
    const options = componentRows(document, 'page-2').map((row) => row.id);
    expect(options).toContain(componentOfInstance(document, 'inst2'));
  });

  it('sends swapInstance', () => {
    expect(swapInstanceCommand('inst1', 'sQ')).toEqual({
      type: 'swapInstance',
      id: 'inst1',
      symbol: 'sQ',
    });
  });
});
