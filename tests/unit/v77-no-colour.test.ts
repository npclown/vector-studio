// V-77 contract (docs/plans/viz-v77-no-colour-contract.md), V77-A1 to A3: colour fields and pickers
// of the property panel without a single colour, and colour and alpha compared apart.
import { createCounterIdSource, createEditor, type Command } from '@vector-studio/editor-core';
import type { Color, NodeV8, TextNodeV8 } from '@vector-studio/model';
import { EditorProvider, PropertyPanel, setInstanceFocus } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  effectColorCommand,
  effectOpacityCommand,
  effectRows,
} from '../../packages/ui/src/effects-model.js';
import {
  pickedColorCommand,
  runColor,
  textRunStyle,
} from '../../packages/ui/src/property-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';

type Target = ReturnType<typeof createEditor>;

const BOX = { x: 0, y: 0, width: 60, height: 40 };
const RED: Color = { r: 1, g: 0, b: 0, a: 1 };
const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 };

const editor = () =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout() });

function ok(target: Target, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

const rect = (target: Target) => ok(target, { type: 'createRectangle', frame: BOX })[0]!;

function panel(target: Target): string {
  const html = renderToString(
    createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)),
  );
  return html.replaceAll('<!-- -->', '');
}

const select = (target: Target, ids: readonly string[]) => {
  ok(target, { type: 'setSelection', ids });
  return panel(target);
};

/** The input named `label`. */
const input = (html: string, label: string): string => {
  const found = new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`, 'u').exec(html)?.[0];
  if (found === undefined) throw new Error(`no ${label}`);
  return found;
};
const value = (html: string, label: string) =>
  / value="([^"]*)"/u.exec(input(html, label))?.[1] ?? '';
const placeholder = (html: string, label: string) =>
  / placeholder="([^"]*)"/u.exec(input(html, label))?.[1];

/** Whether the picker `label` is covered; its cover and description must agree. */
function covered(html: string, label: string): boolean {
  const picker = new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`, 'u').exec(html)?.[0] ?? '';
  const testId = / data-testid="([^"]*)"/u.exec(picker)![1]!;
  const cover = html.includes(`data-testid="${testId}-none"`);
  expect(picker.includes('aria-description="No single colour"')).toBe(cover);
  return cover;
}

const isText = (node: NodeV8): node is TextNodeV8 => node.type === 'text';

const gradient = (kind: 'linear' | 'radial') => ({
  kind,
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: BLUE },
  ],
  transform: [1, 0, 0, 1, 0, 0] as const,
  spread: 'pad' as const,
});

describe('V77-A1, A2 Layer overrides', () => {
  /** The panel with the only layer of an instance focused, after `style` runs on its rectangle. */
  function layer(style: (target: Target, ids: readonly string[]) => void): string {
    const target = editor();
    const ids = [rect(target)];
    style(target, ids);
    const [symbol] = ok(target, { type: 'createSymbol', ids });
    const [id] = ok(target, { type: 'createInstance', symbol: symbol! });
    ok(target, { type: 'setSelection', ids: [id!] });
    setInstanceFocus(target, id!, ids[0]!);
    return panel(target);
  }

  const PAINTS = [
    ['a solid colour', RED, undefined],
    ['none', null, 'None'],
    ['a linear gradient', gradient('linear'), 'Linear gradient'],
    ['a radial gradient', gradient('radial'), 'Radial gradient'],
  ] as const;

  it.each(PAINTS)('the fill: %s', (_, fill, words) => {
    const html = layer((target, ids) => ok(target, { type: 'setStyle', ids, style: { fill } }));
    expect(value(html, 'Layer fill colour')).toBe(words === undefined ? '#ff0000' : '');
    expect(placeholder(html, 'Layer fill colour')).toBe(words);
    expect(input(html, 'Layer fill colour')).not.toContain('data-mixed');
    expect(covered(html, 'Layer fill colour picker')).toBe(words !== undefined);
  });

  it('the fill: an image', () => {
    const html = layer((target, ids) =>
      ok(target, { type: 'setImageFill', ids, asset: makeAsset(5) }),
    );
    expect(placeholder(html, 'Layer fill colour')).toBe('Image');
    expect(input(html, 'Layer fill colour')).not.toContain('data-mixed');
    expect(covered(html, 'Layer fill colour picker')).toBe(true);
  });

  it.each(PAINTS)('the stroke: %s', (_, color, words) => {
    const stroke = color === null ? null : { color };
    const html = layer((target, ids) => ok(target, { type: 'setStyle', ids, style: { stroke } }));
    expect(value(html, 'Layer stroke colour')).toBe(words === undefined ? '#ff0000' : '');
    expect(placeholder(html, 'Layer stroke colour')).toBe(words);
    expect(input(html, 'Layer stroke colour')).not.toContain('data-mixed');
    expect(covered(html, 'Layer stroke colour picker')).toBe(words !== undefined);
  });
});

describe('V77-A2 several objects', () => {
  it.each([
    ['one colour', RED, false],
    ['two colours', BLUE, true],
  ])('fills and strokes of %s', (_, second, none) => {
    const target = editor();
    const ids = [rect(target), rect(target)];
    [RED, second].forEach((color, i) =>
      ok(target, { type: 'setStyle', ids: [ids[i]!], style: { fill: color, stroke: { color } } }),
    );
    const html = select(target, ids);
    for (const prefix of ['Fill', 'Stroke']) {
      expect(covered(html, `${prefix} colour picker`)).toBe(none);
      expect(placeholder(html, `${prefix} colour`)).toBe(none ? 'mixed' : undefined);
    }
  });
});

/** `color` at alpha 0.5, unless it has an alpha of its own. */
const half = (color: Color): Color => ({ ...color, a: color.a === 1 ? 0.5 : color.a });

const CASES = [
  ['equal', RED, '#ff0000', '50'],
  ['another alpha', { ...RED, a: 0.25 }, '#ff0000', null],
  ['another colour', BLUE, null, '50'],
  ['both different', { ...BLUE, a: 0.25 }, null, null],
] as const;

describe('V77-A2, A3 effects', () => {
  it.each(CASES)('%s', (_, second, hex, opacity) => {
    const target = editor();
    const ids = [rect(target), rect(target)];
    ok(target, { type: 'addEffect', ids, kind: 'dropShadow' });
    const colors = [{ ...RED, a: 0.5 }, half(second)];
    colors.forEach((color, i) =>
      ok(target, { type: 'setEffect', ids: [ids[i]!], index: 0, patch: { color } }),
    );
    const html = select(target, ids);
    expect(value(html, 'Effect 1 colour')).toBe(hex ?? '');
    expect(placeholder(html, 'Effect 1 colour')).toBe(hex === null ? 'mixed' : undefined);
    expect(covered(html, 'Effect 1 colour picker')).toBe(hex === null);
    expect(value(html, 'Effect 1 opacity')).toBe(opacity ?? '');
    expect(placeholder(html, 'Effect 1 opacity')).toBe(opacity === null ? 'mixed' : undefined);
    expect(input(html, 'Effect 1 opacity').includes('disabled')).toBe(hex === null);

    const nodes = ids.map((id) => target.getSnapshot().document.nodes[id] as NodeV8);
    const row = effectRows(nodes)[0]!;
    expect(effectColorCommand(nodes, row, '#00ff00')).toMatchObject({
      patch: { color: { r: 0, g: 1, b: 0, a: opacity === null ? 1 : 0.5 } },
    });
    const command = effectOpacityCommand(nodes, row, '30');
    if (hex === null) expect(command).toBeNull();
    else expect(command).toMatchObject({ patch: { color: { r: 1, g: 0, b: 0, a: 0.3 } } });
  });
});

describe('V77-A2, A3 text', () => {
  it.each(CASES)('runs: %s', (name, second, hex) => {
    const target = editor();
    const run = { family: 'Arial', size: 12 };
    const runs = [
      { ...run, text: 'ab', color: { ...RED, a: 0.5 } },
      { ...run, size: 14, text: 'cd', color: half(second) },
    ];
    const html = select(target, ok(target, { type: 'createText', frame: BOX, runs }));
    expect(value(html, 'Text colour')).toBe(hex ?? '');
    expect(placeholder(html, 'Text colour')).toBe(hex === null ? 'mixed' : undefined);
    expect(covered(html, 'Text colour picker')).toBe(hex === null);

    // A colour written over runs that differ in colour or alpha is opaque, else it keeps the alpha.
    const node = Object.values(target.getSnapshot().document.nodes).find(isText)!;
    const shown = textRunStyle([node], null).color;
    const green = { r: 0, g: 1, b: 0, a: name === 'equal' ? 0.5 : 1 };
    const range = { id: node.id, start: 0, end: 4 };
    expect(runColor('#00ff00', shown)).toEqual(green);
    expect(pickedColorCommand({ ...range, shown }, '#00ff00')).toMatchObject({
      type: 'setTextStyle',
      style: { color: green },
    });
  });
});
