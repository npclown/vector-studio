// V-92 contract (docs/plans/viz-v92-number-fields-contract.md), V92-A1 to A3: what a number field
// reads from its text, how the arrow keys step it, and which fields are number fields.
import { createCounterIdSource, createEditor, type Command } from '@vector-studio/editor-core';
import { EditorProvider, PropertyPanel, StylesPanel, setInstanceFocus } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  NUMBERS,
  readNumberText,
  stepNumber,
  stopOffsetRule,
  type NumberRule,
  type PercentKind,
} from '../../packages/ui/src/number-input.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';

describe('V92-A1 the text of a number field', () => {
  it.each<[string, number]>([
    ['12', 12],
    [' 12.5 ', 12.5],
    ['.5', 0.5],
    ['5.', 5],
    ['-3', -3],
    ['1e3', 1000],
    ['0x10', 16],
    ['100+20', 120],
    ['50*2', 100],
    ['10-4-3', 3],
    ['100/4/5', 5],
    ['2+3*4', 14],
    ['(2+3)*4', 20],
    ['-(2+3)', -5],
    ['2*-3', -6],
    ['2--3', 5],
    ['1e3+.5', 1000.5],
    ['5.+1', 6],
    [' 1 + 2 ', 3],
    ['((1))', 1],
    ['0.1+0.2', 0.3],
    ['1-0.9', 0.1],
    ['10/3', 3.33333333333],
    ['0*-1', 0],
    ['1+'.repeat(100) + '1', 101],
  ])('reads %s as %d in every kind', (text, value) => {
    for (const kind of ['value', 'factor', 'percent'] as const) {
      expect(Object.is(readNumberText(text, null, kind), value), kind).toBe(true);
    }
  });

  it.each([
    '',
    ' ',
    'abc',
    '1+',
    '*2',
    '1 2',
    '1..2',
    '(1',
    '1)',
    '()',
    '2(3)',
    '1/0',
    '0/0',
    '1,5',
    '2^3',
    'Infinity',
    '1e999',
    '0x10+1',
    '%',
    '50%%',
    '%50',
    '50%2',
    '(10+20)%',
    '(50%)',
    '2*(50%)',
    '1+'.repeat(200) + '1',
  ])('refuses %j', (text) => {
    for (const kind of ['value', 'factor', 'percent'] as const) {
      expect(readNumberText(text, 200, kind), kind).toBeNull();
    }
  });

  it('keeps reading a long plain number', () => {
    expect(readNumberText(`1${'0'.repeat(300)}`, null, 'value')).toBe(1e300);
  });

  it.each<[PercentKind, number, string, number]>([
    ['value', 200, '50%', 100],
    ['value', 200, '50 %', 100],
    ['value', 200, '50%+10', 110],
    ['value', 1, '200+10%', 220],
    ['value', 1, '200-10%', 180],
    ['value', 1, '200*50%', 100],
    ['value', 1, '200/50%', 400],
    ['value', 1, '200+10%*2', 240],
    ['value', 100, '50%*2', 100],
    ['value', 200, '-10%', -20],
    ['value', 1, '200*-50%', -100],
    ['value', 1, '200+-10%', 180],
    ['percent', 80, '50%', 50],
    ['percent', 80, '50%+10%', 60],
    ['percent', 1, '80*50%', 40],
    ['factor', 5, '120%', 1.2],
    ['factor', 5, '1+20%', 1.2],
    ['factor', 5, '2*50%', 1],
  ])('in a %s field that shows %d reads %s as %d', (kind, shown, text, value) => {
    expect(readNumberText(text, shown, kind)).toBe(value);
  });

  it('refuses a percentage of a value the field does not show', () => {
    expect(readNumberText('50%', null, 'value')).toBeNull();
    expect(readNumberText('10+50%', null, 'value')).toBe(15);
    expect(readNumberText('50%', null, 'percent')).toBe(50);
    expect(readNumberText('50%', null, 'factor')).toBe(0.5);
  });
});

describe('V92-A2 the steps', () => {
  it.each<[string, NumberRule, number, number, number | null]>([
    ['one', NUMBERS.any, 33.33, 1, 34.33],
    ['ten', NUMBERS.any, 5, -10, -5],
    ['a hundredth', NUMBERS.alpha, 0.29, 1, 0.3],
    ['tenths', { ...NUMBERS.any, step: 0.1 }, 1.2, 10, 2.2],
    ['to a maximum', NUMBERS.opacity, 95, 10, 100],
    ['at a maximum', NUMBERS.opacity, 100, 1, 100],
    ['to a minimum', NUMBERS.length, 4, -10, 0],
    ['from beyond a maximum', NUMBERS.opacity, 150, -1, 100],
    ['from beyond a minimum', NUMBERS.opacity, -20, 1, 0],
    ['not to an exclusive minimum', NUMBERS.size, 1, -1, null],
    ['not past an exclusive minimum', NUMBERS.fontSize, 4, -10, null],
    ['near an exclusive minimum', NUMBERS.size, 1.5, -1, 0.5],
  ])('goes %s', (_, rule, value, steps, next) => {
    expect(stepNumber(value, steps, rule)).toBe(next);
  });

  it('gathers no noise', () => {
    let value = 0;
    for (let i = 0; i < 100; i += 1) value = stepNumber(value, 1, NUMBERS.alpha)!;
    expect(value).toBe(1);
  });

  it('keeps a gradient stop between its neighbours', () => {
    const stops = [{ offset: 0.2 }, { offset: 0.5 }, { offset: 0.505 }];
    expect(stopOffsetRule(stops, 0)).toMatchObject({ min: 0, max: 0.5 });
    expect(stopOffsetRule(stops, 1)).toMatchObject({ min: 0.2, max: 0.505 });
    expect(stopOffsetRule(stops, 2)).toMatchObject({ min: 0.5, max: 1 });
    expect(stepNumber(0.5, 1, stopOffsetRule(stops, 1))).toBe(0.505);
  });
});

type Target = ReturnType<typeof createEditor>;

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BOX = { x: 0, y: 0, width: 60, height: 40 };
const GRID = { visible: true, color: RED } as const;
const BAND = { ...GRID, count: 3, gutter: 4, offset: 0, size: 10, align: 'stretch' } as const;
const GRADIENT = {
  kind: 'linear',
  stops: [
    { offset: 0.1, color: RED },
    { offset: 0.9, color: RED },
  ],
  transform: [1, 0, 0, 1, 0, 0],
  spread: 'pad',
} as const;

function ok(target: Target, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

/** Every text field that `build`'s selection shows: its label and `data-number` (none: null). */
function fields(build: (target: Target) => readonly string[]): Map<string, string | null> {
  const target = createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
  ok(target, { type: 'setSelection', ids: build(target) });
  return render(target);
}

function render(target: Target): Map<string, string | null> {
  const html = renderToString(
    createElement(
      EditorProvider,
      { editor: target },
      createElement(PropertyPanel),
      createElement(StylesPanel),
    ),
  );
  const found = new Map<string, string | null>();
  for (const [tag] of html.matchAll(/<input type="text"[^>]*>/gu)) {
    const attribute = (name: string) => new RegExp(` ${name}="([^"]*)"`, 'u').exec(tag)?.[1];
    found.set(attribute('aria-label')!, attribute('data-number')?.replace('&gt;', '>') ?? null);
  }
  return found;
}

const rect = (target: Target, parent?: string) =>
  ok(target, {
    type: 'createRectangle',
    frame: BOX,
    ...(parent === undefined ? {} : { parent }),
  });

const ANY = 'value 1 -Infinity Infinity';
const SIZE = 'value 1 >0 Infinity';
const LENGTH = 'value 1 0 Infinity';
const OPACITY = 'percent 1 0 100';
const OFFSET = 'value 1 -10000 10000';
const PADDING = 'value 1 0 10000';
const SPACING = 'value 1 0 10000000';

describe('V92-A3 the number fields', () => {
  it('has the rule of the contract on each, and none on any other field', () => {
    const all = new Map<string, string | null>();
    const add = (found: Map<string, string | null>) => {
      for (const [label, rule] of found) {
        if (all.has(label)) expect(rule, label).toBe(all.get(label));
        all.set(label, rule);
      }
    };
    add(fields(() => []));
    add(
      fields((target) => {
        ok(target, { type: 'createVariable', name: 'gap', kind: 'number', value: 4 });
        const ids = rect(target);
        const stroke = { width: 2, dash: { pattern: [4, 2], phase: 1 } };
        ok(target, { type: 'setStyle', ids, style: { stroke, fill: RED } });
        ok(target, { type: 'addFill', ids });
        ok(target, { type: 'addEffect', ids, kind: 'dropShadow' });
        return ids;
      }),
    );
    add(
      fields((target) => {
        const ids = rect(target);
        // Smoothed, so that the smoothing's line shows (V170-C1).
        const style = {
          fill: GRADIENT,
          stroke: { color: GRADIENT },
          cornerSmoothing: 0.5,
        } as const;
        ok(target, { type: 'setStyle', ids, style });
        return ids;
      }),
    );
    for (const scaleMode of ['tile', 'fill'] as const) {
      add(
        fields((target) => {
          const ids = rect(target);
          ok(target, { type: 'setImageFill', ids, asset: makeAsset(5), scaleMode });
          return ids;
        }),
      );
    }
    add(
      fields((target) =>
        ok(target, {
          type: 'createText',
          frame: BOX,
          runs: [{ text: 'abc', family: 'Inter', size: 16, color: RED, link: 'https://a.b' }],
        }),
      ),
    );
    add(
      fields((target) => {
        const [id] = ok(target, { type: 'createFrame', frame: { ...BOX, width: 200 } });
        rect(target, id);
        ok(target, { type: 'addAutoLayout', ids: [id!] });
        const autoLayout = { direction: 'horizontal', wrap: true } as const;
        ok(target, { type: 'setLayout', ids: [id!], autoLayout });
        const layoutGrids = [
          { ...GRID, type: 'grid', size: 8 },
          { ...BAND, type: 'columns', align: 'start' },
        ] as const;
        ok(target, { type: 'setNodeProps', id: id!, props: { layoutGrids } });
        return [id!];
      }),
    );
    add(fields((target) => ok(target, { type: 'createEllipse', frame: BOX })));
    add(
      fields((target) =>
        ok(target, { type: 'createShape', frame: BOX, shape: { kind: 'polygon', sides: 5 } }),
      ),
    );
    // V-151 (P2): two layers side by side, one of them also below.
    add(
      fields((target) => [
        ...rect(target),
        ...ok(target, { type: 'createRectangle', frame: { ...BOX, x: 100, y: 90 } }),
      ]),
    );
    const target = createEditor({
      ids: createCounterIdSource('n'),
      textLayout: createFakeTextLayout(),
    });
    const ids = rect(target);
    const [symbol] = ok(target, { type: 'createSymbol', ids });
    const [id] = ok(target, { type: 'createInstance', symbol: symbol! });
    ok(target, { type: 'setSelection', ids: [id!] });
    setInstanceFocus(target, id!, ids[0]!);
    add(render(target));

    const numbers = Object.fromEntries([...all].filter(([, rule]) => rule !== null));
    const corners = ['top left', 'top right', 'bottom right', 'bottom left'];
    const names = (labels: readonly string[], rule: string) =>
      Object.fromEntries(labels.map((label) => [label, rule]));
    expect(numbers).toEqual({
      ...names(['X', 'Y', 'Rotation', 'Variable 1 mode 1 value'], ANY),
      ...names(['Fill angle', 'Stroke angle', 'Dash phase'], ANY),
      ...names(['W', 'H'], SIZE),
      ...names(['Stroke width', ...corners.map((corner) => `Corner radius ${corner}`)], LENGTH),
      // V-170 (C1, C2).
      Smoothing: OPACITY,
      'Corner radius': LENGTH,
      // V-131 (L1).
      Sides: 'value 1 3 60',
      Start: 'value 1 0 359 shift 15',
      Sweep: 'value 1 1 360 shift 15',
      Ratio: 'percent 1 0 99',
      'Miter limit': 'value 1 1 Infinity',
      'Font size': 'value 1 >0 4096',
      // V-152 (B6), in percent.
      'Letter spacing': 'percent 1 -100 1000',
      'Line height': 'percent 1 10 1000',
      'Paragraph spacing': 'value 1 0 4096',
      'Max lines': 'value 1 1 1000',
      ...names(['Fill alpha', 'Fill 2 alpha', 'Stroke alpha'], OPACITY),
      // V-153 (P2).
      ...names(['Alpha 1', 'Alpha 2'], OPACITY),
      ...names(['Fill stop 1 alpha', 'Fill stop 2 alpha'], OPACITY),
      ...names(['Stroke stop 1 alpha', 'Stroke stop 2 alpha'], OPACITY),
      ...names(['Fill stop 1 offset', 'Stroke stop 1 offset'], 'factor 0.01 0 0.9'),
      ...names(['Fill stop 2 offset', 'Stroke stop 2 offset'], 'factor 0.01 0.1 1'),
      ...names(['Fill opacity', 'Fill 2 opacity', 'Effect 1 opacity'], OPACITY),
      ...names(['Layout grid 1 opacity', 'Layout grid 2 opacity'], OPACITY),
      ...names(['Layer opacity', 'Canvas grid opacity', 'Opacity value'], OPACITY),
      'Tile scale': 'percent 1 1 10000',
      'Image zoom': 'percent 1 100 10000',
      // V-134 (P1).
      ...names(
        ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows'].map(
          (value) => `Image ${value}`,
        ),
        'percent 1 -100 100',
      ),
      ...names(['Effect 1 X', 'Effect 1 Y', 'Gap', 'Line gap'], OFFSET),
      ...names(['Horizontal spacing', 'Vertical spacing'], OFFSET),
      'Effect 1 Blur': 'value 1 0 1000',
      'Effect 1 Spread': 'value 1 -1000 1000',
      ...names(
        ['top', 'right', 'bottom', 'left'].map((side) => `Padding ${side}`),
        PADDING,
      ),
      ...names(['Min width', 'Min height'], 'value 1 0 100000'),
      ...names(['Max width', 'Max height'], 'value 1 1 100000'),
      'Layout grid 1 size': 'value 1 >0 10000',
      'Canvas grid size': 'value 1 >0 10000',
      'Layout grid 2 size': 'value 1 >0 10000000',
      'Layout grid 2 count': 'value 1 1 1000',
      ...names(['Layout grid 2 gutter', 'Layout grid 2 margin'], SPACING),
    });
    // The names, colours, lists and pickers that stay plain text.
    const others = [...all.keys()].filter((label) => all.get(label) === null);
    expect(others.sort()).toEqual([
      'Canvas background',
      'Canvas grid colour',
      'Colour 1',
      'Colour 2',
      'Dash pattern',
      'Effect 1 colour',
      'Fill 2 colour',
      'Fill colour',
      'Fill stop 1 colour',
      'Fill stop 2 colour',
      'Font family',
      'Layer fill colour',
      'Layer stroke colour',
      'Layout grid 1 colour',
      'Layout grid 2 colour',
      'Link',
      'Mode name',
      'Name',
      'Stroke colour',
      'Stroke stop 1 colour',
      'Stroke stop 2 colour',
      'Text colour',
      'Variable 1 name',
    ]);
  });
});
