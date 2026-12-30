// V-114 contract (docs/plans/viz-v114-star-panel-contract.md), V114-A01 to A03: the star panel's
// fields take calculations and show the inner ratio in percent, and the layer list names a star.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createCounterIdSource,
  createEditor,
  starExtension,
  type Editor,
} from '@vector-studio/editor-core';
import { EditorProvider, LayerTree, readNumberText, stepNumber } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type * as StarModule from '../../apps/next-host/src/m8-star-panel.js';
import { layerTypeName } from '../../packages/ui/src/layer-model.js';
import * as numbers from '../../packages/ui/src/number-input.js';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../apps/next-host');
const panel = (await import(path.join(app, 'src/m8-star-panel.tsx'))) as typeof StarModule;

const frame = { x: 0, y: 0, width: 100, height: 100 };

function editor(): Readonly<{ target: Editor; star: string; rectangle: string }> {
  const target = createEditor({ ids: createCounterIdSource('n'), extensions: [starExtension] });
  const star = target.execute({ type: 'runCommand', id: 'ext.star.create', args: { frame } });
  const rectangle = target.execute({ type: 'createRectangle', frame });
  if (!star.ok || !rectangle.ok) throw new Error('setup');
  return { target, star: star.ids[0]!, rectangle: rectangle.ids[0]! };
}

describe('V114-A01 the star fields read numbers and calculations', () => {
  const data = { points: 5, innerRatio: 0.5 };
  const edit = (field: StarModule.StarField, text: string, from = data) =>
    panel.starFieldEdit('n1', from, field, text);
  const sent = (field: StarModule.StarField, text: string, from = data) =>
    (edit(field, text, from).command as unknown as { props: { data: StarModule.StarData } }).props
      .data[field];

  it.each<[number, number]>([
    [0.5, 50],
    [0.382, 38.2],
    [0.07, 7],
    [0.29, 29],
    [0.57, 57],
    [0.999, 99.9],
    [1 / 3, 33.3333333333],
  ])('shows the ratio %d as %d percent', (innerRatio, percent) => {
    expect(panel.starFieldValue({ points: 5, innerRatio }, 'innerRatio')).toBe(percent);
    expect(panel.starFieldValue({ points: 9, innerRatio }, 'points')).toBe(9);
  });

  it.each<[string, number]>([
    ['25', 0.25],
    [' 38.2 ', 0.382],
    ['10+5', 0.15],
    ['25*3', 0.75],
    ['100/3', 0.333333333333],
    ['7', 0.07],
    ['29', 0.29],
    ['57', 0.57],
    ['99.9', 0.999],
    ['0.5', 0.005],
    // In a percent field `n%` is n, as in the opacity field (V92-F3).
    ['20%', 0.2],
    ['50+10%', 0.6],
  ])('stores the typed percentage %s as the ratio %d', (text, ratio) => {
    expect(sent('innerRatio', text)).toBe(ratio);
  });

  it.each<[string, number]>([
    ['7', 7],
    ['2+3*2', 8],
    ['5*2', 10],
    ['64/2', 32],
    ['5+20%', 6],
  ])('stores the typed points %s as %d', (text, points) => {
    expect(sent('points', text)).toBe(points);
  });

  it('sends nothing for the value the star has, however it is written', () => {
    for (const text of ['50', '25*2', ' 50.0 ', '50%']) {
      expect(edit('innerRatio', text), text).toEqual({ invalid: false, command: null });
    }
    for (const text of ['5', '2+3', '10/2']) {
      expect(edit('points', text), text).toEqual({ invalid: false, command: null });
    }
    // A shown percentage typed back gives the stored ratio again.
    // Also where the shown text is a rounding of a longer ratio, or reads 100.
    for (const innerRatio of [
      0.382,
      0.07,
      0.29,
      0.57,
      1 / 3,
      0.123456789012,
      0.3819660112501051,
      0.30000000000000004,
      0.9999999999999,
    ]) {
      const from = { points: 5, innerRatio };
      const shown = String(panel.starFieldValue(from, 'innerRatio'));
      expect(edit('innerRatio', shown, from), shown).toEqual({ invalid: false, command: null });
    }
  });

  it('refuses what the star cannot take', () => {
    for (const text of ['0', '100', '150', '-10', '', ' ', 'abc', '50+', '1/0', '50-50']) {
      expect(edit('innerRatio', text), text).toEqual({ invalid: true, command: null });
    }
    for (const text of ['2', '33', '3.5', '10/4', '', 'five', '1e3']) {
      expect(edit('points', text), text).toEqual({ invalid: true, command: null });
    }
  });

  it('gives commands the editor accepts', () => {
    const { target, star } = editor();
    const node = () => panel.starData(target.query({ type: 'node', id: star }))!;
    for (const [field, text] of [
      ['innerRatio', '38.2'],
      ['points', '4*3'],
      ['innerRatio', '0.01'],
      ['innerRatio', '99.99'],
    ] as const) {
      const result = target.execute(panel.starFieldEdit(star, node(), field, text).command!);
      expect(result, text).toMatchObject({ ok: true });
    }
    expect(node()).toEqual({ points: 12, innerRatio: 0.9999 });
    expect(target.getSnapshot().history.undoDepth).toBe(6);
  });

  it('keeps the corner radius of a star (V170-T2)', () => {
    const { target, star } = editor();
    const node = () => panel.starData(target.query({ type: 'node', id: star }))!;
    const data = { ...node(), cornerRadius: 6 };
    target.execute({ type: 'setNodeProps', id: star, props: { data } });
    for (const [field, text] of [
      ['points', '7'],
      ['innerRatio', '40'],
    ] as const) {
      const result = target.execute(panel.starFieldEdit(star, node(), field, text).command!);
      expect(result).toMatchObject({ ok: true });
    }
    expect(node()).toEqual({ points: 7, innerRatio: 0.4, cornerRadius: 6 });
  });
});

describe('V114-A02 the public number functions', () => {
  it('read and step as the property panel number fields do', () => {
    expect(readNumberText('50%', 40, 'value')).toBe(20);
    expect(readNumberText('50%', 40, 'factor')).toBe(0.5);
    expect(readNumberText('50%', 40, 'percent')).toBe(50);
    expect(readNumberText('2*(3+4)', 40, 'value')).toBe(14);
    expect(readNumberText('abc', 40, 'value')).toBeNull();
    expect(readNumberText('', 40, 'value')).toBeNull();
    expect(stepNumber(99, 10, numbers.NUMBERS.opacity)).toBe(100);
    expect(readNumberText('10+5', null, 'value')).toBe(15);
    expect(stepNumber(5, 1, { percent: 'value', step: 1, min: 3, max: 32 })).toBe(6);
  });
});

describe('V114-A03 the layer list names a star', () => {
  it('says star for an `ext.star` node and the type for every other', () => {
    const { target, star, rectangle } = editor();
    const nodes = target.getSnapshot().document.nodes;
    expect(layerTypeName(nodes[star]!)).toBe('star');
    expect(layerTypeName(nodes[rectangle]!)).toBe('rectangle');
    expect(layerTypeName({ ...nodes[star]!, customType: 'acme.thing' } as never)).toBe('custom');
  });

  it('shows the word in the row', () => {
    const { target, star, rectangle } = editor();
    const html = renderToString(
      createElement(EditorProvider, { editor: target }, createElement(LayerTree)),
    );
    const row = (id: string) =>
      new RegExp(`data-testid="layer-${id}"[\\s\\S]*?data-testid="layer-lock-${id}"`, 'u').exec(
        html,
      )?.[0] ?? '';
    expect(row(star)).toContain('<span>star</span>');
    expect(row(star)).not.toContain('custom');
    expect(row(rectangle)).toContain('<span>rectangle</span>');
  });
});
