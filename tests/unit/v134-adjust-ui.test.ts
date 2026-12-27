import { createCounterIdSource, createEditor, type Command } from '@vector-studio/editor-core';
import type { DocumentV8, ImageAdjust, ImagePaint } from '@vector-studio/model';
import {
  AppearancePanel,
  EditorProvider,
  ImageAdjustFilter,
  PropertyPanel,
  setInstanceFocus,
} from '@vector-studio/ui';
import { createElement, type FunctionComponent } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SelectionOverlay } from '../../apps/next-host/src/overlay.js';
import { croppedAdjust, ImageCropShapes } from '../../apps/next-host/src/v83-image-crop.js';
import {
  adjustCommand,
  adjustText,
  IMAGE_ADJUST_VALUES,
} from '../../packages/ui/src/appearance-model.js';
import { NUMBERS, stepNumber } from '../../packages/ui/src/number-input.js';
import {
  imageOverrideCommand,
  imagePaintOverrideCommand,
} from '../../packages/ui/src/variant-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { ADJUST_KEYS, MIXED } from '../support/v134-adjust.js';
import { makeAsset } from '../support/v32-images.js';

// V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md), section 7: the panel's
// adjustment fields, the thumbnail and the picture of crop mode (V134-A09).

type Target = ReturnType<typeof createEditor>;
const doc = (target: Target): DocumentV8 => target.query({ type: 'document' });

function ok(target: Target, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const make = () =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout() });

function picture(target: Target, adjust?: ImageAdjust): string {
  const frame = { x: 0, y: 0, width: 100, height: 100 };
  const [id] = ok(target, { type: 'createRectangle', frame });
  ok(target, { type: 'setImageFill', ids: [id!], asset: makeAsset(1, 200, 100) });
  if (adjust !== undefined) ok(target, { type: 'setImagePaint', ids: [id!], adjust });
  return id!;
}

const html = (target: Target, panel: FunctionComponent = PropertyPanel) =>
  renderToString(
    createElement(EditorProvider, { editor: target }, createElement(panel)),
  ).replaceAll('<!-- -->', '');

/** The markup of the adjustment group named `label`. */
const group = (markup: string, label = 'Image adjustments') =>
  new RegExp(`role="group" aria-label="${label}".*?Reset adjustments</button>`, 'u').exec(
    markup,
  )?.[0];

/** The group's fields: accessible name, visible name, value and placeholder. */
const fields = (markup: string) =>
  [...markup.matchAll(/data-caption=""[^>]*>([^<]*)<.*?(<input[^>]*>)/gu)].map((match) => {
    const attribute = (name: string) => new RegExp(` ${name}="([^"]*)"`, 'u').exec(match[2]!)?.[1];
    return {
      caption: match[1],
      label: attribute('aria-label'),
      value: attribute('value'),
      placeholder: attribute('placeholder'),
    };
  });
const values = (markup: string) => fields(markup).map((field) => field.value);
const resets = (markup: string) => !/<button[^>]* disabled=""/u.test(markup);

const CAPTIONS = [
  'Exposure',
  'Contrast',
  'Saturation',
  'Temperature',
  'Tint',
  'Highlights',
  'Shadows',
];

describe('V134-A09 the fields', () => {
  it('stand in order with their names, at 0, for every scale mode', () => {
    expect(IMAGE_ADJUST_VALUES).toEqual(ADJUST_KEYS);
    const target = make();
    const id = picture(target);
    ok(target, { type: 'setSelection', ids: [id] });
    for (const scaleMode of ['fill', 'fit', 'stretch', 'tile'] as const) {
      ok(target, { type: 'setImagePaint', ids: [id], scaleMode });
      const shown = group(html(target))!;
      expect(fields(shown), scaleMode).toEqual(
        CAPTIONS.map((caption) => ({
          caption,
          label: `Image ${caption.toLowerCase()}`,
          value: '0',
          placeholder: undefined,
        })),
      );
      expect(resets(shown)).toBe(false);
    }
  });

  it('show percent with one decimal, and "mixed" for differing values', () => {
    expect([0, 0.25, -1, 0.1234, -0.0004, 0.07].map(adjustText)).toEqual([
      '0',
      '25',
      '-100',
      '12.3',
      '0',
      '7',
    ]);
    const target = make();
    const ids = [picture(target, MIXED.M1), picture(target, { exposure: 0.25, contrast: -0.5 })];
    ok(target, { type: 'setSelection', ids });
    const shown = group(html(target))!;
    expect(values(shown)).toEqual(['25', '', '', '0', '0', '0', '0']);
    expect(fields(shown).map((field) => field.placeholder)).toEqual([
      undefined,
      'mixed',
      'mixed',
      ...Array<undefined>(4).fill(undefined),
    ]);
    expect(resets(shown)).toBe(true);
    ok(target, { type: 'setImagePaint', ids: [ids[0]!], adjust: null });
    expect(resets(group(html(target))!)).toBe(true);
    ok(target, { type: 'setImagePaint', ids: [ids[1]!], adjust: null });
    expect(resets(group(html(target))!)).toBe(false);
  });

  it('commit one value as one step, and stop at 100', () => {
    for (const key of IMAGE_ADJUST_VALUES) {
      expect(adjustCommand(['a', 'b'], key, '-12.5')).toEqual({
        type: 'setImagePaint',
        ids: ['a', 'b'],
        adjust: { [key]: -0.125 },
      });
    }
    for (const text of ['101', '-100.1', '', 'x']) {
      expect(adjustCommand(['a'], 'tint', text), text).toBeNull();
    }
    expect(stepNumber(95, 10, NUMBERS.imageAdjust)).toBe(100);
    expect(stepNumber(-95, -10, NUMBERS.imageAdjust)).toBe(-100);
    const target = make();
    const ids = [picture(target), picture(target, { tint: 0.5 })];
    ok(target, { type: 'setSelection', ids });
    const { undoDepth } = target.query({ type: 'history' });
    ok(target, adjustCommand(ids, 'exposure', '40')!);
    ok(target, adjustCommand(ids, 'exposure', '40')!);
    expect(target.query({ type: 'history' }).undoDepth).toBe(undoDepth + 1);
    expect(values(group(html(target))!)).toEqual(['40', '0', '0', '0', '', '0', '0']);
  });

  it('are not shown for another fill, nor when one of the layers has no image', () => {
    const target = make();
    const id = picture(target, MIXED.M1);
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    const [plain] = ok(target, { type: 'createRectangle', frame });
    for (const ids of [[plain!], [id, plain!]]) {
      ok(target, { type: 'setSelection', ids });
      expect(html(target)).not.toContain('Reset adjustments');
    }
  });

  it('are not in the aside, whose thumbnail has no filter', () => {
    const target = make();
    const id = picture(target);
    ok(target, { type: 'setSelection', ids: [id] });
    const before = html(target, AppearancePanel);
    expect(before).toContain('fill-image-thumbnail');
    ok(target, { type: 'setImagePaint', ids: [id], adjust: MIXED.M3 });
    expect(html(target, AppearancePanel)).toBe(before);
    expect(before).not.toMatch(/filter|adjust/iu);
  });
});

describe('V134-A09 the layer of an instance', () => {
  const build = (adjust?: ImageAdjust) => {
    const target = make();
    const layer = picture(target, adjust);
    const [symbol] = ok(target, { type: 'createSymbol', ids: [layer] });
    const frame = { x: 300, y: 0, width: 100, height: 100 };
    const [instance] = ok(target, { type: 'createInstance', symbol: symbol!, frame });
    ok(target, { type: 'setSelection', ids: [instance!] });
    setInstanceFocus(target, instance!, layer);
    const paint = () => {
      const node = doc(target).nodes[instance!]!;
      if (node.type !== 'instance') throw new Error('no instance');
      return node.overrides?.[layer]?.fills?.[0]?.paint as ImagePaint | undefined;
    };
    const edit = (command: Command) =>
      ok(target, imagePaintOverrideCommand(doc(target), instance!, layer, command)!);
    const shown = () => group(html(target), 'Layer fill image adjustments')!;
    return { target, layer, instance: instance!, paint, edit, shown };
  };

  it('writes a value and the reset as overrides, over the values of the component', () => {
    const { target, layer, paint, edit, shown } = build({ contrast: 0.5 });
    expect(fields(shown())[0]).toMatchObject({ label: 'Layer fill image exposure', value: '0' });
    expect(values(shown())[1]).toBe('50');
    edit(adjustCommand([layer], 'exposure', '20')!);
    expect(paint()?.adjust).toEqual({ exposure: 0.2, contrast: 0.5 });
    expect(values(shown()).slice(0, 2)).toEqual(['20', '50']);
    edit(adjustCommand([layer], 'contrast', '0')!);
    expect(paint()?.adjust).toEqual({ exposure: 0.2 });
    edit({ type: 'setImagePaint', ids: [layer], crop: { zoom: 2 } });
    expect(paint()).toMatchObject({ adjust: { exposure: 0.2 }, crop: { zoom: 2 } });
    edit({ type: 'setImagePaint', ids: [layer], adjust: null });
    expect(paint()?.adjust).toBeUndefined();
    expect(paint()?.crop).toBeDefined();
    expect(resets(shown())).toBe(false);
    // The component's own image keeps its value.
    const node = doc(target).nodes[layer]!;
    if (!('fills' in node)) throw new Error('no fills');
    expect(node.fills[0]!.paint).toMatchObject({ adjust: { contrast: 0.5 } });
  });

  it('keeps the values when another image is chosen', () => {
    const { target, layer, instance, paint } = build(MIXED.M2);
    const other = makeAsset(2, 10, 10);
    ok(target, imageOverrideCommand(doc(target), instance, layer, other)!);
    expect(paint()).toMatchObject({ image: other.key, adjust: MIXED.M2 });
  });
});

describe('V134-A09 the pictures beside the canvas', () => {
  /** The filter element of `adjust` in `markup`, its id taken out. */
  const filterOf = (markup: string) => {
    const [, id, rest] = /<filter id="([^"]*)"(.*?<\/filter>)/u.exec(markup) ?? [];
    return { id, rest };
  };
  const expected = (adjust: ImageAdjust) =>
    filterOf(renderToString(createElement(ImageAdjustFilter, { id: 'x', adjust }))).rest;

  it('has the three steps with their numbers', () => {
    const linear = (slope: number) => `type="linear" slope="${slope}" intercept="-0.25"`;
    const table = 'type="table" tableValues="0 0.1875 0.5 0.8125 1"';
    // Exposure 1 and contrast 0.5: 2 × 1.5 per channel, and 0.25 × 0.4 of it for temperature and
    // tint; saturation -1 is the luminance alone.
    const values = [0.213, 0.715, 0.072].join(' ');
    expect(
      renderToString(
        createElement(ImageAdjustFilter, {
          id: 'x',
          adjust: {
            exposure: 1,
            contrast: 0.5,
            saturation: -1,
            temperature: 0.4,
            tint: 0.4,
            highlights: 0.5,
            shadows: -0.5,
          },
        }),
      ),
    ).toBe(
      '<filter id="x" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">' +
        `<feComponentTransfer><feFuncR ${linear(3.3)}></feFuncR><feFuncG ${linear(2.7)}></feFuncG>` +
        `<feFuncB ${linear(2.7)}></feFuncB></feComponentTransfer>` +
        `<feColorMatrix type="matrix" values="${`${values} 0 0 `.repeat(3)}0 0 0 1 0"></feColorMatrix>` +
        `<feComponentTransfer><feFuncR ${table}></feFuncR><feFuncG ${table}></feFuncG>` +
        `<feFuncB ${table}></feFuncB></feComponentTransfer></filter>`,
    );
  });

  it('is the filter that the SVG export writes', () => {
    for (const adjust of Object.values(MIXED)) {
      const target = make();
      picture(target, adjust);
      const svg = target.query({ type: 'exportSvg' })!;
      const written = filterOf(svg.replaceAll(/<(\w+)([^<>]*)\/>/gu, '<$1$2></$1>')).rest;
      expect(written).toBe(expected(adjust));
    }
  });

  it('filters the thumbnail with the values of the fill', () => {
    const target = make();
    const id = picture(target);
    ok(target, { type: 'setSelection', ids: [id] });
    expect(html(target)).not.toContain('<filter');
    ok(target, { type: 'setImagePaint', ids: [id], adjust: MIXED.M3 });
    const markup = html(target);
    const { id: name, rest } = filterOf(markup);
    expect(rest).toBe(expected(MIXED.M3));
    const image = /<img[^>]*fill-image-thumbnail[^>]*>/u.exec(markup)![0].replaceAll('&quot;', '"');
    expect(image).toContain(`filter:url("#${name}")`);
  });

  // The picture itself needs its object URL, which a server render has not: V134-A10 reads it.
  it('gives crop mode the values of the cropped fill', () => {
    const target = make();
    const id = picture(target, MIXED.M2);
    ok(target, { type: 'enterImageCrop', id });
    const imageCrop = target.query({ type: 'imageCropOverlay' })!;
    const size = { width: 600, height: 300 };
    let given: unknown;
    const overlay = SelectionOverlay({
      snapshot: target.getSnapshot(),
      handles: null,
      imageCrop,
      ...size,
    });
    const find = (node: unknown): void => {
      if (Array.isArray(node)) node.forEach(find);
      else if (typeof node === 'object' && node !== null && 'props' in node) {
        const { type, props } = node as { type: unknown; props: Record<string, unknown> };
        if (type === ImageCropShapes) given = props.adjust;
        find(props.children);
      }
    };
    find(overlay);
    expect(given).toEqual(MIXED.M2);
    expect(croppedAdjust(undefined)).toBeUndefined();
    // The topmost fill counts, not one below it.
    ok(target, { type: 'exitImageCrop' });
    ok(target, { type: 'addFill', ids: [id] });
    expect(croppedAdjust(doc(target).nodes[id])).toBeUndefined();
  });
});
