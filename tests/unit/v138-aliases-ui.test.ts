import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { EditorProvider, resolvedVariableValue, StylesPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  bindingState,
  linkCommand,
  linkOptions,
  linkState,
  variableOptions,
  paintOptions,
  type StyleTables,
} from '../../packages/ui/src/styles-model.js';

// V-138 contract (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md),
// V138-A03: the pure side and the markup of the link button (A-U1). The open menu, with its
// heading and its empty text, is in tests/v39-styles/v138-aliases.spec.ts.

const red = { r: 1, g: 0, b: 0, a: 1 };
const blue = { r: 0, g: 0, b: 1, a: 1 };
const alias = (id: string) => ({ alias: id });

/** In Light, a uses b and b uses c; in Dark (the active mode), c uses a. */
const tables: StyleTables = {
  variables: {
    modes: [
      { id: 'm1', name: 'Light' },
      { id: 'm2', name: 'Dark' },
    ],
    mode: 'm2',
    items: [
      { id: 'a', name: 'Button', type: 'color', values: { m1: alias('b'), m2: blue } },
      { id: 'b', name: 'Brand', type: 'color', values: { m1: alias('c'), m2: red } },
      { id: 'c', name: 'Red 500', type: 'color', values: { m1: red, m2: alias('a') } },
      { id: 'n', name: 'Gap', type: 'number', values: { m1: 8, m2: alias('o') } },
      { id: 'o', name: 'Half', type: 'number', values: { m1: 0.25, m2: 0.5 } },
    ],
  },
};
const item = (id: string) => tables.variables!.items.find((entry) => entry.id === id)!;
const options = (id: string, mode: string) =>
  linkOptions(tables, item(id), mode).map(({ ref, label }) => [ref, label.name, label.value]);

describe('V138-A03 the link menu and the chip', () => {
  it('lists the other variables of the type that would close no loop in that mode', () => {
    expect(options('a', 'm1')).toEqual([
      [{ variable: 'b' }, 'Brand', '#ff0000'],
      [{ variable: 'c' }, 'Red 500', '#ff0000'],
    ]);
    expect(options('b', 'm1').map(([, name]) => name)).toEqual(['Red 500']);
    // Everything of the type leads to it.
    expect(options('c', 'm1')).toEqual([]);
    // Another mode has other chains, and other values.
    expect(options('c', 'm2')).toEqual([
      [{ variable: 'a' }, 'Button', '#0000ff'],
      [{ variable: 'b' }, 'Brand', '#ff0000'],
    ]);
    expect(options('n', 'm1')).toEqual([[{ variable: 'o' }, 'Half', '0.25']]);
    expect(options('o', 'm2')).toEqual([]);
  });

  it('a chip shows the target and its value in that mode; a plain value has none', () => {
    expect(linkState(tables, item('a'), 'm1')).toEqual({
      state: 'one',
      ref: { variable: 'b' },
      label: { name: 'Brand', swatch: 'rgba(255, 0, 0, 1)', value: '#ff0000' },
    });
    expect(linkState(tables, item('n'), 'm2')).toMatchObject({
      label: { name: 'Half', swatch: null, value: '0.5' },
    });
    expect(linkState(tables, item('a'), 'm2')).toEqual({ state: 'none' });
  });

  it('a choice sends the alias, and Detach the resolved value', () => {
    expect(linkCommand(tables, item('c'), 'm1', { variable: 'a' })).toEqual({
      type: 'updateVariable',
      id: 'c',
      values: { m1: { alias: 'a' } },
    });
    expect(linkCommand(tables, item('a'), 'm1', null)).toEqual({
      type: 'updateVariable',
      id: 'a',
      values: { m1: red },
    });
  });

  it('the style and bind menus and the chips of bound rows show resolved values', () => {
    const swatches = paintOptions(tables).map(({ label }) => label.value);
    expect(swatches).toEqual(['#0000ff', '#ff0000', '#0000ff']);
    const node = { id: 'x', bindings: { opacity: { variable: 'n' } } } as never;
    expect(bindingState(tables, [node], 'opacity')).toMatchObject({
      label: { name: 'Gap', value: '0.5' },
    });
    const names = (key: 'opacity' | 'strokeWidth') =>
      variableOptions(tables, key).map(({ label }) => label.name);
    // 8 is out of range in Light, though the Dark value is not.
    expect(names('opacity')).toEqual(['Half']);
    expect(names('strokeWidth')).toEqual(['Gap', 'Half']);
    expect(resolvedVariableValue(tables, 'n', 'm2')).toBe(0.5);
  });
});

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

describe('V138-A03 markup', () => {
  it('every value has a link button, and an alias a chip in place of its control', () => {
    const target = createEditor({ ids: createCounterIdSource('n') });
    const create = (name: string, value: typeof red | number) =>
      ok(target, {
        type: 'createVariable',
        name,
        kind: typeof value === 'number' ? 'number' : 'color',
        value,
      })[0]!;
    const [button, brand, gap, half] = [
      create('Button', red),
      create('Brand', blue),
      create('Gap', 8),
      create('Half', 0.5),
    ];
    const [dark] = ok(target, { type: 'addVariableMode', name: 'Dark' });
    ok(target, { type: 'updateVariable', id: button, values: { [dark!]: alias(brand) } });
    ok(target, { type: 'updateVariable', id: gap, values: { [dark!]: alias(half) } });
    const light = target.query({ type: 'document' }).variables!.mode;
    const html = renderToString(
      createElement(EditorProvider, { editor: target }, createElement(StylesPanel)),
    );
    for (const [index, id] of [1, 2, 3, 4].flatMap((n) => [
      [n, light],
      [n, dark!],
    ])) {
      expect(html).toContain(`data-testid="variable-${index}-link-${id}"`);
    }
    for (const label of ['Variable 1 mode 2 link', 'Variable 4 mode 1 link']) {
      expect(html).toContain(`aria-label="${label}" title="${label}"`);
    }
    // The wells and fields of the other values stay.
    expect(html).toContain(`data-testid="variable-1-value-${light}"`);
    expect(html).not.toContain(`data-testid="variable-1-value-${dark}"`);
    expect(html).toContain('aria-label="Variable 3 mode 1 value"');
    expect(html).not.toContain('aria-label="Variable 3 mode 2 value"');
    const chip = (index: number) =>
      new RegExp(
        `data-testid="variable-${index}-link-${dark}-binding"[^>]*title="([^"]*)"`,
        'u',
      ).exec(html)?.[1];
    expect(chip(1)).toBe('Brand');
    expect(chip(3)).toBe('Half = 0.5');
    expect(html.match(/-binding"/gu)).toHaveLength(2);
  });
});
