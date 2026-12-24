import type { TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  button,
  canvasInk,
  exportInk,
  open,
  run,
  setup,
  type Hook,
} from '../support/text-style-page.js';

// V-70 contract (docs/plans/viz-v70-text-formatting-contract.md), V70-A8: in the studio, the
// strikethrough by key and button and the weight by menu, checked in the document, a PNG export
// and, in the headed projects, the pixels of the WebGPU canvas. Runs in
// playwright.v70-text-formatting.config.ts.

const FAMILY = 'V70 Test';

/** The node's runs as [text, weight, strikethrough]. */
async function runs(page: Page, id: string) {
  return page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const node = editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
    return node.runs.map((entry) => [
      entry.text,
      entry.weight ?? 400,
      entry.strikethrough === true,
    ]);
  }, id);
}

/** The ink of the text outside edit mode, on the canvas and in a PNG export. */
async function measure(page: Page, id: string) {
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [] });
  const canvas = await canvasInk(page);
  await run(page, { type: 'setSelection', ids: [id] });
  return { canvas, exported: await exportInk(page) };
}

test('V70-A8 the strikethrough by key and by button, over the glyphs', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  await expect(button(page, 'strikethrough')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+Shift+x');
  expect(await runs(page, id)).toEqual([['HHHH', 400, true]]);
  await expect(button(page, 'strikethrough')).toHaveAttribute('aria-pressed', 'true');
  // By button: focus stays on the canvas, so the key still reaches it.
  await button(page, 'strikethrough').click();
  expect(await runs(page, id)).toEqual([['HHHH', 400, false]]);
  await page.keyboard.press('Control+Shift+x');
  const struck = await measure(page, id);
  await button(page, 'strikethrough').click();
  const plain = await measure(page, id);
  await test.info().attach('ink', { body: JSON.stringify({ plain, struck }, null, 1) });

  const layout = await page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.query({ type: 'textLayout', id: nodeId })!;
    return { baseline: value.clusters[0]!.y, width: value.width, scale: devicePixelRatio };
  }, id);
  for (const source of ['canvas', 'exported'] as const) {
    if (plain[source] === null) continue;
    expect(plain[source].bar, source).toBeNull();
    // V70-R1: 0.33 × 60 = 19.8 over the baseline, 0.06 × 60 = 3.6 high, as wide as the text.
    const bar = struck[source]!.bar!;
    expect(Math.abs(bar.top - (layout.baseline - 19.8)), source).toBeLessThanOrEqual(1);
    const height = source === 'canvas' ? Math.round(3.6 * layout.scale) : 3;
    expect(Math.abs(bar.rows - height), source).toBeLessThanOrEqual(source === 'canvas' ? 0 : 1);
    expect(Math.abs(bar.left), source).toBeLessThanOrEqual(1);
    expect(Math.abs(bar.right - layout.width), source).toBeLessThanOrEqual(1);
  }
  expect(errors).toEqual([]);
});

test('V70-A8 the weight menu restyles the text selection', async ({ page }) => {
  const errors = await open(page);
  // A family with a regular face and a black one, so that 900 is its own face.
  await page.evaluate(async (family: string) => {
    const faces = [
      new FontFace(family, "local('Arial'), local('Liberation Sans')", { weight: '400' }),
      new FontFace(family, "local('Arial Black'), local('Liberation Sans Bold')", {
        weight: '900',
      }),
    ];
    for (const face of faces) document.fonts.add(await face.load());
  }, FAMILY);
  const id = await setup(page);
  const menu = page.getByLabel('Font weight', { exact: true });
  await expect(menu).toHaveValue('400');
  await run(page, { type: 'setTextStyle', id, start: 0, end: 4, style: { family: FAMILY } });
  await menu.selectOption('900');
  expect(await runs(page, id)).toEqual([['HHHH', 900, false]]);
  await expect(button(page, 'bold')).toHaveAttribute('aria-pressed', 'true');
  const black = await measure(page, id);
  await menu.selectOption('400');
  expect(await runs(page, id)).toEqual([['HHHH', 400, false]]);
  await expect(button(page, 'bold')).toHaveAttribute('aria-pressed', 'false');
  const regular = await measure(page, id);
  await test.info().attach('ink', { body: JSON.stringify({ regular, black }, null, 1) });
  for (const source of ['canvas', 'exported'] as const) {
    if (regular[source] === null) continue;
    expect(regular[source].total, source).toBeGreaterThan(100);
    expect(black[source]!.total, source).toBeGreaterThan(regular[source].total * 1.15);
  }
  await run(page, { type: 'undo' });
  expect(await runs(page, id)).toEqual([['HHHH', 900, false]]);
  expect(errors).toEqual([]);
});
