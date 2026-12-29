import type { DocumentV8, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  canvasPixels,
  exportPixels,
  open,
  run,
  type Hook,
  type Pixels,
} from '../support/text-style-page.js';

// V-81 contract (docs/plans/viz-v81-text-styles-contract.md), V81-A7 and A9: the Text section's
// `Text style` menu (U1) and the Local styles panel's text styles (U2) in the studio, with real
// clicks and keys. Both texts are measured in a PNG export and, in the headed projects, on the
// WebGPU canvas. Runs in playwright.v39-styles.config.ts.

const A = { x: 200, y: 200 };
const B = { x: 200, y: 400 };

const docOf = (page: Page): Promise<DocumentV8> =>
  page.evaluate(() =>
    (window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'document' }),
  );

const textOf = async (page: Page, id: string) => (await docOf(page)).nodes[id] as TextNodeV8;

async function createText(page: Page, at: Readonly<{ x: number; y: number }>, size: number) {
  const [id] = await run(page, {
    type: 'createText',
    frame: { ...at, width: 0, height: 0 },
    runs: [{ text: 'HHHH', family: 'Arial', size, color: { r: 0, g: 0, b: 0, a: 1 } }],
    sizing: 'autoWidth',
  });
  return id!;
}

const select = (page: Page, ids: readonly string[]) =>
  run(page, { type: 'setSelection', ids: [...ids] });

/** The width and height of the dark pixels in 400 × 190 units at (x, y), in units. */
function inkBox({ rgba, width, scale }: Pixels, x: number, y: number) {
  const [x0, y0] = [Math.round(x * scale), Math.round(y * scale)];
  let [left, right, top, bottom] = [Infinity, -1, Infinity, -1];
  for (let row = 0; row < 190 * scale; row += 1) {
    for (let column = 0; column < 400 * scale; column += 1) {
      if (rgba[((y0 + row) * width + x0 + column) * 4]! > 128) continue;
      left = Math.min(left, column);
      right = Math.max(right, column);
      top = Math.min(top, row);
      bottom = Math.max(bottom, row);
    }
  }
  return { width: (right - left + 1) / scale, height: (bottom - top + 1) / scale };
}

/** The ink of both texts in an export and on the canvas (null in the smoke project). */
async function measure(page: Page, ids: readonly [string, string]) {
  await select(page, []);
  const pixels = await canvasPixels(page);
  const canvas = pixels && [inkBox(pixels, A.x, A.y), inkBox(pixels, B.x, B.y)];
  const exported = [];
  for (const id of ids) {
    await select(page, [id]);
    exported.push(inkBox(await exportPixels(page, 400, 190), 0, 0));
  }
  await select(page, []);
  return { canvas, exported };
}

test('V81-A9 a text style is created, applied, edited, detached and deleted', async ({ page }) => {
  const errors = await open(page);
  await run(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
  const background = page
    .getByTestId('canvas-panel')
    .getByLabel('Canvas background', { exact: true });
  await background.fill('#ffffff');
  await background.press('Enter');
  const a = await createText(page, A, 40);
  const b = await createText(page, B, 20);
  const chip = page.getByTestId('text-style-binding');

  // U1: Create style from the first text, then apply it to the second from the menu.
  await select(page, [a]);
  await expect(chip).toHaveCount(0);
  await page.getByTestId('text-style-bind').click();
  await page.getByTestId('text-style-create').click();
  await expect(chip).toHaveText('Text 1');
  await select(page, [a, b]);
  await expect(chip).toHaveText('Mixed');
  await select(page, [b]);
  await page.getByTestId('text-style-bind').click();
  await expect(page.getByTestId('text-style-option-1')).toHaveText('Text 1 Arial 40');
  await page.getByTestId('text-style-option-1').click();
  await expect(chip).toHaveText('Text 1');
  const id = (await docOf(page)).textStyles![0]!.id;
  expect(await textOf(page, b)).toMatchObject({
    runs: [{ text: 'HHHH', family: 'Arial', size: 40 }],
    bindings: { textStyle: { style: id } },
  });
  await select(page, [a, b]);
  await expect(chip).toHaveText('Text 1');
  const before = await measure(page, [a, b]);

  // U2: every field of the style is one command and one undo step.
  const step = async (edit: () => Promise<unknown>) => {
    const old = (await docOf(page)).textStyles;
    await edit();
    const next = (await docOf(page)).textStyles;
    expect(next).not.toEqual(old);
    await run(page, { type: 'undo' });
    expect((await docOf(page)).textStyles).toEqual(old);
    await run(page, { type: 'redo' });
    expect((await docOf(page)).textStyles).toEqual(next);
  };
  const enter = (name: string, value: string) =>
    step(async () => {
      await field(name).fill(value);
      await field(name).press('Enter');
    });
  const panel = page.getByTestId('styles-panel');
  const field = (name: string) => panel.getByLabel(`Text style 1 ${name}`, { exact: true });
  await enter('name', 'Title');
  await panel.getByTestId('text-style-1-edit').click();
  await enter('size', '80');
  await expect(panel.getByTestId('text-style-1-summary')).toHaveText('Arial 80');
  const larger = await measure(page, [a, b]);
  await test.info().attach('ink', { body: JSON.stringify({ before, larger }, null, 1) });
  for (const source of ['canvas', 'exported'] as const) {
    for (const index of [0, 1]) {
      const [small, large] = [before[source]?.[index], larger[source]?.[index]];
      if (small === undefined || large === undefined) continue;
      expect(small.height, `${source} ${index}`).toBeGreaterThan(20);
      expect(Math.abs(large.height - 2 * small.height), `${source} ${index}`).toBeLessThan(3);
      expect(Math.abs(large.width - 2 * small.width), `${source} ${index}`).toBeLessThan(4);
    }
  }
  await panel.getByTestId('text-style-1-edit').click();
  await enter('family', 'Courier New');
  await expect(panel.getByTestId('text-style-1-summary')).toHaveText('Courier New 80');
  // A fixed-width H is narrower than Arial's, in both texts.
  const mono = await measure(page, [a, b]);
  for (const source of ['canvas', 'exported'] as const) {
    for (const index of [0, 1]) {
      const [arial, courier] = [larger[source]?.[index], mono[source]?.[index]];
      if (arial === undefined || courier === undefined) continue;
      expect(courier.width, `${source} ${index}`).toBeGreaterThan(20);
      expect(Math.abs(courier.width - arial.width), `${source} ${index}`).toBeGreaterThan(5);
    }
  }
  await panel.getByTestId('text-style-1-edit').click();
  await step(() => field('weight').selectOption('700'));
  await step(() => field('italic').check());
  await enter('letter spacing', '10');
  await enter('line height', '200');
  // Out of the field's range: refused, nothing changes.
  await field('line height').fill('9900');
  await field('line height').press('Enter');
  await expect(field('line height')).toHaveAttribute('aria-invalid', 'true');
  await field('line height').fill('200');
  await field('line height').press('Enter');
  await expect(field('line height')).toHaveAttribute('aria-invalid', 'false');
  const typography = {
    family: 'Courier New',
    size: 80,
    weight: 700,
    italic: true,
    letterSpacing: 0.1,
    lineHeight: 2,
  };
  expect((await docOf(page)).textStyles).toEqual([{ id, name: 'Title', ...typography }]);
  for (const node of [await textOf(page, a), await textOf(page, b)]) {
    const { family, size, weight, italic, letterSpacing, lineHeight } = typography;
    expect(node).toMatchObject({
      runs: [{ text: 'HHHH', family, size, weight, italic }],
      letterSpacing,
      lineHeight,
      bindings: { textStyle: { style: id } },
    });
  }
  const shots = process.env.V81_SCREENSHOTS;
  if (shots !== undefined) await page.screenshot({ path: `${shots}/v81-styles-panel.png` });

  // A direct edit detaches one text and keeps its look.
  await select(page, [b]);
  if (shots !== undefined) {
    await page.getByTestId('text-style-bind').click();
    await page.screenshot({ path: `${shots}/v81-text-section.png` });
    await page.keyboard.press('Escape');
  }
  const size = page.getByLabel('Font size', { exact: true });
  await size.fill('30');
  await size.press('Enter');
  await expect(chip).toHaveCount(0);
  expect((await textOf(page, b)).bindings).toBeUndefined();

  // `+` adds a style; deleting the first one leaves the text as it looks.
  await select(page, []);
  await panel.getByTestId('add-text-style').click();
  await expect(field('name')).toHaveValue('Title');
  expect((await docOf(page)).textStyles).toHaveLength(2);
  const kept = await textOf(page, a);
  await panel.getByLabel('Delete text style 1', { exact: true }).click();
  expect((await docOf(page)).textStyles).toHaveLength(1);
  const after = await textOf(page, a);
  expect(after.bindings).toBeUndefined();
  expect(after.runs).toEqual(kept.runs);
  expect(errors).toEqual([]);
});

test('V81-A7 Create style takes two undo steps; opening the menu ends text edit mode', async ({
  page,
}) => {
  const errors = await open(page);
  await run(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
  const a = await createText(page, A, 40);
  await select(page, [a]);
  await page.getByTestId('text-style-bind').click();
  await page.getByTestId('text-style-create').click();
  await expect(page.getByTestId('text-style-binding')).toHaveText('Text 1');
  await run(page, { type: 'undo' });
  await expect(page.getByTestId('text-style-binding')).toHaveCount(0);
  expect((await docOf(page)).textStyles).toHaveLength(1);
  await run(page, { type: 'undo' });
  expect((await docOf(page)).textStyles).toBeUndefined();
  await run(page, { type: 'redo' });

  // In text edit mode with a part of the text selected, the style still covers the whole text.
  const canvas = page.locator('[data-testid="canvas-host"] canvas');
  await canvas.dblclick({ position: { x: A.x + 20, y: A.y + 20 } });
  const editing = () =>
    page.evaluate(
      () =>
        (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().textEdit?.id ??
        null,
    );
  await expect.poll(editing).toBe(a);
  await run(page, { type: 'setTextSelection', anchor: 0, focus: 2 });
  await page.getByTestId('text-style-bind').click();
  await expect.poll(editing).toBeNull();
  await expect(page.getByTestId('text-style-menu')).toBeVisible();
  await page.getByTestId('text-style-option-1').click();
  await expect(page.getByTestId('text-style-binding')).toHaveText('Text 1');
  // Detach keeps the look.
  await page.getByTestId('text-style-bind').click();
  await page.getByTestId('text-style-detach').click();
  await expect(page.getByTestId('text-style-binding')).toHaveCount(0);
  expect((await textOf(page, a)).runs).toMatchObject([{ text: 'HHHH', size: 40 }]);
  expect(errors).toEqual([]);
});

test('V81-A7 the menu works on several texts, and offers no style below the size floor', async ({
  page,
}) => {
  const errors = await open(page);
  const a = await createText(page, A, 40);
  const b = await createText(page, B, 20);
  const bindings = async () =>
    Promise.all([a, b].map(async (id) => (await textOf(page, id)).bindings?.textStyle));
  const menu = page.getByTestId('text-style-bind');
  // From two texts: the first one's typography, bound to both.
  await select(page, [a, b]);
  await menu.click();
  await page.getByTestId('text-style-create').click();
  const first = (await docOf(page)).textStyles![0]!;
  expect(first.size).toBe(40);
  expect(await bindings()).toEqual([{ style: first.id }, { style: first.id }]);
  expect((await textOf(page, b)).runs[0]!.size).toBe(40);
  await menu.click();
  await page.getByTestId('text-style-detach').click();
  expect(await bindings()).toEqual([undefined, undefined]);
  await menu.click();
  await page.getByTestId('text-style-option-1').click();
  expect(await bindings()).toEqual([{ style: first.id }, { style: first.id }]);

  // A text loaded with a run under 0.5 has no `Create style`; the styles are still offered.
  await page.evaluate((id: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const document = editor.query({ type: 'document' });
    const node = document.nodes[id] as TextNodeV8;
    const rest: Partial<TextNodeV8> = { ...node };
    delete (rest as { bindings?: unknown }).bindings;
    const small = { ...rest, runs: node.runs.map((entry) => ({ ...entry, size: 0.4 })) };
    const result = editor.execute({
      type: 'loadDocument',
      document: { ...document, nodes: { ...document.nodes, [id]: small } },
    });
    if (!result.ok) throw new Error(result.code);
  }, b);
  await select(page, [b]);
  await menu.click();
  await expect(page.getByTestId('text-style-option-1')).toBeVisible();
  await expect(page.getByTestId('text-style-create')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("V81-A7 the style's font field ends a new text's edit mode when it is left", async ({
  page,
}) => {
  const errors = await open(page);
  const panel = page.getByTestId('styles-panel');
  await panel.getByTestId('add-text-style').click();
  await panel.getByTestId('text-style-1-edit').click();
  await run(page, { type: 'setTool', tool: 'text' });
  await page.locator('[data-testid="canvas-host"] canvas').click({ position: { x: A.x, y: A.y } });
  const pending = () =>
    page.evaluate(
      () =>
        (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().textEdit !== null,
    );
  await expect.poll(pending).toBe(true);
  await panel.getByLabel('Text style 1 family', { exact: true }).click();
  await panel.getByLabel('Text style 1 size', { exact: true }).click();
  await expect.poll(pending).toBe(false);
  expect(errors).toEqual([]);
});
