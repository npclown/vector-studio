import type { Color, Gradient, Paint, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  canvasPixels,
  exportPixels,
  LEFT,
  open,
  run,
  setup,
  TOP,
  type Hook,
  type Pixels,
} from '../support/text-style-page.js';

// V-85 contract (docs/plans/viz-v85-text-gradient-contract.md), V85-A7: in the studio, the type
// and the gradient of a text by the panel, for the whole text and for selected letters, undo and
// reload, checked in the document, a PNG export and, in the headed projects, the pixels of the
// WebGPU canvas against the gradient. Runs in playwright.v85-text-gradient.config.ts.

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });

const node = (page: Page, id: string) =>
  page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
  }, id);
const runs = async (page: Page, id: string) =>
  (await node(page, id)).runs.map(({ text, color }) => [
    text,
    'kind' in color ? color.kind : 'solid',
  ]);
const editing = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const state = editor.getSnapshot().textEdit;
    return state === null ? null : [state.anchor, state.focus];
  });

async function fill(page: Page, label: string, value: string) {
  await field(page, label).fill(value);
  await field(page, label).press('Enter');
}

/** The colour of a `pad` or `reflect` gradient, or a colour, at a point of the unit box, over white, in 0 to 255. */
function drawnAt(paint: Paint, u: number, v: number): number[] {
  const over = ({ r, g, b, a }: Color) => [r, g, b].map((lane) => 255 * (lane * a + 1 - a));
  if (!('kind' in paint)) return over(paint);
  const [a, b, c, d, e, f] = paint.transform;
  const det = a * d - b * c;
  const x = (d * (u - e) - c * (v - f)) / det;
  const y = (a * (v - f) - b * (u - e)) / det;
  const at = paint.kind === 'linear' ? x : Math.hypot(x, y);
  const t =
    paint.spread === 'reflect'
      ? 1 - Math.abs(at - 2 * Math.floor(at / 2) - 1)
      : Math.min(1, Math.max(0, at));
  const next = paint.stops.findIndex(({ offset }) => offset > t);
  if (next === 0) return over(paint.stops[0]!.color);
  if (next === -1) return over(paint.stops.at(-1)!.color);
  const [low, high] = [paint.stops[next - 1]!, paint.stops[next]!];
  const w = (t - low.offset) / (high.offset - low.offset);
  const [from, to] = [over(low.color), over(high.color)];
  return from.map((lane, i) => lane + w * (to[i]! - lane));
}

/**
 * The worst distance of the letters' stems from their paint. Every H of the 60 px text has two
 * stems wider than 4 px; a pixel is inside one when it and its neighbours at 2 px are inked.
 */
function worstOf(pixels: Pixels, origin: readonly [number, number], text: TextNodeV8) {
  const { rgba, width: stride, scale } = pixels;
  const { width, height } = text.frame;
  const lanes = (x: number, y: number) => {
    const px = Math.round(origin[0] * scale) + x;
    const py = Math.round(origin[1] * scale) + y;
    return [0, 1, 2].map((lane) => rgba[(py * stride + px) * 4 + lane]!);
  };
  const inked = (x: number, y: number) => Math.min(...lanes(x, y)) < 200;
  const step = Math.ceil(2 * scale);
  let worst = 0;
  let count = 0;
  for (let y = step; y < Math.floor(height * scale) - step; y += 1) {
    for (let x = step; x < Math.floor(width * scale) - step; x += 1) {
      const around = [-step, 0, step];
      if (!around.every((dx) => around.every((dy) => inked(x + dx, y + dy)))) continue;
      const u = (x + 0.5) / scale / width;
      // The runs are the same width per letter: which one holds this pixel.
      let letter = Math.floor(u * 4);
      const run_ = text.runs.find((entry) => (letter -= entry.text.length) < 0)!;
      const expected = drawnAt(run_.color, u, (y + 0.5) / scale / height);
      count += 1;
      lanes(x, y).forEach((lane, i) => (worst = Math.max(worst, Math.abs(lane - expected[i]!))));
    }
  }
  return { worst, count };
}

/** Compares the canvas (headed only) and a PNG export with the document's gradient. */
async function compare(page: Page, id: string, name: string) {
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [] });
  const text = await node(page, id);
  const canvas = await canvasPixels(page);
  await run(page, { type: 'setSelection', ids: [id] });
  const exported = await exportPixels(page, Math.ceil(text.frame.width), 80);
  const found = {
    ...(canvas === null ? {} : { canvas: worstOf(canvas, [LEFT, TOP], text) }),
    exported: worstOf(exported, [0, 0], text),
  };
  console.log(`v85 ${name}: ${JSON.stringify(found)}`);
  for (const [source, { worst, count }] of Object.entries(found)) {
    expect(count, `${name} ${source}`).toBeGreaterThan(100);
    expect(worst, `${name} ${source}`).toBeLessThanOrEqual(6);
  }
}

test('V85-A7 a whole text: type, stops, angle, spread, undo and reload', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [id] });
  await expect(field(page, 'Text type')).toHaveValue('solid');
  await field(page, 'Text type').selectOption('linear');
  await expect(field(page, 'Text colour')).toHaveCount(0);
  await fill(page, 'Text stop 1 colour', '#ff0000');
  await fill(page, 'Text stop 2 colour', '#0000ff');
  await fill(page, 'Text stop 2 alpha', '100');
  await compare(page, id, 'linear');
  await fill(page, 'Text angle', '30');
  await page.getByRole('button', { name: 'Add text stop' }).click();
  await fill(page, 'Text stop 2 colour', '#00aa00');
  await field(page, 'Text spread').selectOption('reflect');
  const before = await node(page, id);
  expect(before.runs[0]!.color).toMatchObject({ kind: 'linear', spread: 'reflect' });
  expect((before.runs[0]!.color as Gradient).stops).toHaveLength(3);
  await compare(page, id, 'three stops at 30 degrees');
  await page.screenshot({ path: test.info().outputPath('panel.png') });
  await field(page, 'Text type').selectOption('radial');
  await expect(field(page, 'Text angle')).toHaveCount(0);
  await compare(page, id, 'radial');
  await run(page, { type: 'undo' });
  expect(await node(page, id)).toEqual(before);
  await expect(field(page, 'Text type')).toHaveValue('linear');
  // The document written and read again.
  const reread = await page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const document = editor.query({ type: 'document' });
    const loaded = editor.execute({ type: 'loadDocument', document } as never);
    return [loaded.ok, editor.query({ type: 'node', id: nodeId })];
  }, id);
  expect(reread).toEqual([true, before]);
  await compare(page, id, 'after loading');
  expect(errors).toEqual([]);
});

test('V85-A7 selected letters: the panel keeps the selection', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  await run(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  await field(page, 'Text type').selectOption('radial');
  await expect
    .poll(() => runs(page, id))
    .toEqual([
      ['H', 'solid'],
      ['HH', 'radial'],
      ['H', 'solid'],
    ]);
  expect(await editing(page)).toEqual([1, 3]);
  await fill(page, 'Text stop 1 colour', '#ff0000');
  await fill(page, 'Text stop 2 colour', '#0000ff');
  await fill(page, 'Text stop 2 alpha', '100');
  await page.getByRole('button', { name: 'Add text stop' }).click();
  expect(await editing(page)).toEqual([1, 3]);
  const text = await node(page, id);
  expect(text.runs.map(({ text: value }) => value)).toEqual(['H', 'HH', 'H']);
  expect((text.runs[1]!.color as Gradient).stops).toHaveLength(3);
  // Tab crosses the Style button and keeps the selection; its menu ends the text edit.
  await field(page, 'Text type').focus();
  await field(page, 'Text type').press('Tab');
  await expect(field(page, 'Text colour style')).toBeFocused();
  expect(await editing(page)).toEqual([1, 3]);
  await field(page, 'Text colour style').press('Tab');
  await expect(field(page, 'Text stop 1 offset')).toBeFocused();
  expect(await editing(page)).toEqual([1, 3]);
  await run(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  await field(page, 'Text colour style').click();
  // The whole text has several colours, so there is no style to create from it.
  await expect(page.getByTestId('text-colour-menu')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Create style' })).toHaveCount(0);
  expect(await editing(page)).toBeNull();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('text-colour-menu')).toHaveCount(0);
  await run(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  // The whole text holds two types.
  await run(page, { type: 'exitTextEdit' });
  await expect(field(page, 'Text type')).toHaveAttribute('data-mixed', 'true');
  await expect(field(page, 'Text colour')).toHaveCount(0);
  await compare(page, id, 'two letters');
  // Choosing a type there gives it to every run.
  await field(page, 'Text type').selectOption('linear');
  expect(await runs(page, id)).toEqual([['HHHH', 'linear']]);
  await run(page, { type: 'undo' });
  // Leaving the panel's controls for another field ends the text edit.
  await run(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  await field(page, 'Text spread').focus();
  await field(page, 'Line height').focus();
  await expect.poll(() => editing(page)).toBeNull();
  expect(errors).toEqual([]);
});

test('V85-A7 a gradient style on a text', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [id] });
  const stops = [
    { offset: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
    { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
  ];
  await run(page, {
    type: 'createColorStyle',
    name: 'Sunset',
    paint: { kind: 'linear', transform: [1, 0, 0, 1, 0, 0], stops, spread: 'pad' },
  });
  await field(page, 'Text colour style').click();
  await page.getByRole('menuitem', { name: /Sunset/u }).click();
  expect(await runs(page, id)).toEqual([['HHHH', 'linear']]);
  await expect(field(page, 'Text stop 1 colour')).toHaveCount(0);
  await compare(page, id, 'style');
  // Choosing a type detaches it, as any edit does.
  await field(page, 'Text type').selectOption('radial');
  await expect(field(page, 'Text stop 1 colour')).toBeVisible();
  expect((await node(page, id)).bindings).toBeUndefined();
  // "Create style" keeps the text's gradient and binds it.
  const radial = (await node(page, id)).runs[0]!.color;
  await field(page, 'Text colour style').click();
  await page.getByRole('menuitem', { name: 'Create style' }).click();
  const { bindings } = await node(page, id);
  const paint = await page.evaluate(
    (styleId: string) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      return editor.query({ type: 'document' }).colorStyles?.find((entry) => entry.id === styleId)
        ?.paint;
    },
    (bindings!.text as { style: string }).style,
  );
  expect(paint).toEqual(radial);
  expect(errors).toEqual([]);
});
