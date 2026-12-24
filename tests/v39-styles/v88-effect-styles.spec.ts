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

// V-88 contract (docs/plans/viz-v88-effect-styles-contract.md), V88-A6, A7 and A9: the Effects
// section's `Effect style` menu (U1), the Local styles panel's effect styles (U2) and `Update a
// style` in both menus (U3) in the studio, with real clicks and keys. The shadows are measured in a
// PNG export and, in the headed projects, on the WebGPU canvas. Runs in
// playwright.v39-styles.config.ts.

const SIZE = 60;
const SPOTS = [
  { x: 200, y: 200 },
  { x: 200, y: 400 },
] as const;

const docOf = (page: Page): Promise<DocumentV8> =>
  page.evaluate(() =>
    (window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'document' }),
  );
const undoDepth = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'history' })
        .undoDepth,
  );
const select = (page: Page, ids: readonly string[]) =>
  run(page, { type: 'setSelection', ids: [...ids] });

async function rect(page: Page, at: Readonly<{ x: number; y: number }>) {
  const [id] = await run(page, {
    type: 'createRectangle',
    frame: { ...at, width: SIZE, height: SIZE },
    fill: { r: 0, g: 0, b: 0, a: 1 },
  });
  return id!;
}

/** The pixels, in square units, of pure red and pure blue in `size` units at (x, y). */
function colours({ rgba, width, scale }: Pixels, x: number, y: number, size: number) {
  const [x0, y0] = [Math.round(x * scale), Math.round(y * scale)];
  let [red, blue] = [0, 0];
  for (let row = y0; row < y0 + size * scale; row += 1) {
    for (let column = x0; column < x0 + size * scale; column += 1) {
      const at = (row * width + column) * 4;
      const [r, g, b] = [rgba[at]!, rgba[at + 1]!, rgba[at + 2]!];
      if (r > 200 && g < 60 && b < 60) red += 1;
      if (b > 200 && g < 60 && r < 60) blue += 1;
    }
  }
  return { red: red / scale ** 2, blue: blue / scale ** 2 };
}

/** The shadow colours of both rectangles, in an export and on the canvas (headed only). */
async function measure(page: Page, ids: readonly string[]) {
  await select(page, []);
  const pixels = await canvasPixels(page);
  const found = [];
  for (const [index, id] of ids.entries()) {
    const spot = SPOTS[index]!;
    if (pixels !== null) found.push(colours(pixels, spot.x - 5, spot.y - 5, 140));
    await select(page, [id]);
    found.push(colours(await exportPixels(page, 140, 140), 0, 0, 140));
  }
  await select(page, []);
  return found;
}

/** The visible part of a hard shadow moved by half the rectangle, in square units. */
const SHADOW_AREA = SIZE * SIZE - (SIZE / 2) ** 2;

test('V88-A9 an effect style is created, applied, edited and updated from a layer', async ({
  page,
}) => {
  const errors = await open(page);
  await run(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
  const background = page
    .getByTestId('canvas-panel')
    .getByLabel('Canvas background', { exact: true });
  await background.fill('#ffffff');
  await background.press('Enter');
  const ids = [await rect(page, SPOTS[0]), await rect(page, SPOTS[1])];
  const [a, b] = ids as [string, string];
  const chip = page.getByTestId('effect-style-binding');
  const menu = page.getByTestId('effect-style-bind');
  const panel = page.getByTestId('styles-panel');
  /** One panel action is one undo step. */
  const step = async (edit: () => Promise<unknown>) => {
    const before = await undoDepth(page);
    await edit();
    await expect.poll(() => undoDepth(page)).toBe(before + 1);
  };

  // U1: without effects there is nothing to create a style from.
  await select(page, [a]);
  await menu.click();
  await expect(page.getByTestId('effect-style-menu')).toHaveText('No effect styles');
  await page.keyboard.press('Escape');
  await page.getByTestId('effects-add-shadow').click();
  await menu.click();
  await page.getByTestId('effect-style-create').click();
  await expect(chip).toHaveText('Effect style 1');
  await select(page, [b]);
  await menu.click();
  await expect(page.getByTestId('effect-style-option-1')).toHaveText('Effect style 1 Drop shadow');
  await expect(page.getByTestId('effect-style-create')).toHaveCount(0);
  await expect(page.getByTestId('effect-style-update')).toHaveCount(0);
  await step(() => page.getByTestId('effect-style-option-1').click());
  await expect(chip).toHaveText('Effect style 1');

  // U2: a hard red shadow, one field at a time.
  await select(page, []);
  await panel.getByTestId('effect-style-1-edit').click();
  const field = (name: string) => panel.getByLabel(`Effect style 1 ${name}`, { exact: true });
  const enter = (name: string, value: string) =>
    step(async () => {
      await field(name).fill(value);
      await field(name).press('Enter');
    });
  await enter('name', 'Card');
  await enter('effect 1 colour', '#ff0000');
  await enter('effect 1 opacity', '100');
  // V-92: a calculation, and an arrow key.
  await enter('effect 1 X', '10*3-1');
  await step(() => field('effect 1 X').press('ArrowUp'));
  await expect(field('effect 1 X')).toHaveValue('30');
  await enter('effect 1 Y', '30');
  await enter('effect 1 Blur', '0');
  await expect(panel.getByTestId('effect-style-1-effect-0-remove')).toBeDisabled();
  const red = await measure(page, ids);
  for (const found of red) {
    expect(Math.abs(found.red - SHADOW_AREA)).toBeLessThan(250);
    expect(found.blue).toBe(0);
  }

  // A direct edit detaches the second; its menu then updates the style, and the first follows.
  await select(page, [b]);
  const colour = page.getByLabel('Effect 1 colour', { exact: true });
  await step(async () => {
    await colour.fill('#0000ff');
    await colour.press('Enter');
  });
  await expect(chip).toHaveCount(0);
  await menu.click();
  await page.getByTestId('effect-style-update').click();
  await expect(page.getByTestId('effect-style-menu')).toContainText('Update from this layer');
  await step(() => page.getByTestId('effect-style-update-1').click());
  await expect(chip).toHaveText('Card');
  const blue = await measure(page, ids);
  await test.info().attach('shadows', { body: JSON.stringify({ red, blue }, null, 1) });
  for (const found of blue) {
    expect(Math.abs(found.blue - SHADOW_AREA)).toBeLessThan(250);
    expect(found.red).toBe(0);
  }
  await run(page, { type: 'undo' });
  await select(page, [a, b]);
  await expect(chip).toHaveText('Mixed');
  await run(page, { type: 'redo' });
  await expect(chip).toHaveText('Card');
  const shots = process.env.V88_SCREENSHOTS;
  if (shots !== undefined) {
    await menu.click();
    await page.getByTestId('effect-style-update').click();
    await page.screenshot({ path: `${shots}/v88-effects-section.png` });
    await page.keyboard.press('Escape');
  }

  // Deleting the style leaves the looks.
  await select(page, []);
  const kept = (await docOf(page)).nodes[a]!.effects;
  await step(() => panel.getByLabel('Delete effect style 1', { exact: true }).click());
  await expect(panel.getByText('No effect styles')).toBeVisible();
  const { nodes } = await docOf(page);
  for (const id of ids) {
    expect(nodes[id]!.effects).toEqual(kept);
    expect(nodes[id]!.bindings).toBeUndefined();
  }
  expect(errors).toEqual([]);
});

test('V88-A6 the panel adds, changes and removes all kinds of effects of a style', async ({
  page,
}) => {
  const errors = await open(page);
  const panel = page.getByTestId('styles-panel');
  await panel.getByTestId('add-effect-style').click();
  await panel.getByTestId('effect-style-1-edit').click();
  const at = (name: string) => panel.getByTestId(`effect-style-1-${name}`);
  const kinds = async () =>
    (await docOf(page)).effectStyles![0]!.effects.map((effect) => effect.kind);
  /** One panel action is one undo step. */
  const step = async (edit: () => Promise<unknown>) => {
    const before = await undoDepth(page);
    await edit();
    await expect.poll(() => undoDepth(page)).toBe(before + 1);
  };
  for (const name of ['add-inner-shadow', 'add-blur', 'add-background-blur']) {
    await step(() => at(name).click());
  }
  expect(await kinds()).toEqual(['dropShadow', 'innerShadow', 'layerBlur', 'backgroundBlur']);
  await expect(at('summary')).toHaveText('Drop shadow, Inner shadow, Layer blur, Background blur');
  if (process.env.V88_SCREENSHOTS !== undefined) {
    await at('effect-3-remove').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.V88_SCREENSHOTS}/v88-styles-panel.png` });
  }
  // A second layer blur is refused with the Effects section's notice.
  await at('add-blur').click();
  await expect(page.getByTestId('styles-error')).toContainText('at most one layer blur');
  expect(await kinds()).toHaveLength(4);
  await step(() => at('effect-0-kind').selectOption('innerShadow'));
  await expect(page.getByTestId('styles-error')).toHaveCount(0);
  await step(() => at('effect-1-visible').uncheck());
  for (const index of [3, 2]) await step(() => at(`effect-${index}-remove`).click());
  const { effects } = (await docOf(page)).effectStyles![0]!;
  expect(effects).toMatchObject([
    { kind: 'innerShadow', visible: true },
    { kind: 'innerShadow', visible: false },
  ]);
  await at('effect-0-remove').click();
  await expect(at('effect-0-remove')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('V88-A7 a text style is updated from texts with the keyboard', async ({ page }) => {
  const errors = await open(page);
  const text = async (y: number, more: object) => {
    const [id] = await run(page, {
      type: 'createText',
      frame: { x: 200, y, width: 0, height: 0 },
      runs: [
        { text: 'HHHH', family: 'Arial', size: 40, color: { r: 0, g: 0, b: 0, a: 1 }, ...more },
      ],
      sizing: 'autoWidth',
    });
    return id!;
  };
  const a = await text(200, { weight: 700, italic: true });
  const b = await text(300, {});
  const c = await text(400, { size: 24 });
  const menu = page.getByTestId('text-style-bind');
  const item = (name: string) => page.getByTestId(`text-style-${name}`);
  await select(page, [a]);
  await menu.click();
  // Without a style there is nothing to update.
  await expect(item('update')).toHaveCount(0);
  await item('create').click();
  await expect(item('binding')).toHaveText('Text 1');

  // By keyboard: into the list, Back, and in again; Escape closes and returns to the button.
  await select(page, [b, c]);
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(item('option-1')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(item('update')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(item('update-1')).toBeFocused();
  await expect(page.getByRole('menu', { name: 'Update from the first text' })).toBeVisible();
  await expect(item('create')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(item('update-back')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(item('update')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(item('menu')).toHaveCount(0);
  await expect(menu).toBeFocused();
  // The menu opens on its items again.
  await page.keyboard.press('Enter');
  await expect(item('option-1')).toBeFocused();
  await item('update').click();
  const before = await undoDepth(page);
  await page.keyboard.press('Enter');
  await expect(item('binding')).toHaveText('Text 1');
  expect(await undoDepth(page)).toBe(before + 1);
  const { nodes, textStyles } = await docOf(page);
  const { id } = textStyles![0]!;
  // The first text is regular, so the bold italic style and its text become regular too.
  expect(textStyles![0]).not.toHaveProperty('weight');
  expect(textStyles![0]).not.toHaveProperty('italic');
  for (const key of [a, b, c]) {
    const node = nodes[key] as TextNodeV8;
    expect(node.bindings).toEqual({ textStyle: { style: id } });
    expect(node.runs).toEqual([
      { text: 'HHHH', family: 'Arial', size: 40, color: { r: 0, g: 0, b: 0, a: 1 } },
    ]);
  }
  expect(errors).toEqual([]);
});
