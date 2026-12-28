import type { DocumentV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { pickHex } from '../support/colour-picker.js';
import {
  canvasPixels,
  exportPixels,
  open,
  run,
  type Hook,
  type Pixels,
} from '../support/text-style-page.js';

// V-138 contract (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md),
// V138-A03 (the open menu) and V138-A04: in the studio, one variable uses another, and a rectangle
// bound to it follows, in both modes and after a reload, with real clicks. The colour is read from
// a PNG export and, in the headed projects, from the WebGPU canvas. Runs in
// playwright.v39-styles.config.ts.

const AT = { x: 200, y: 200 };
const SIZE = 60;
const RED = [255, 0, 0];
const BLUE = [0, 0, 255];
const GREEN = [0, 255, 0];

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
const pixel = ({ rgba, width, scale }: Pixels, x: number, y: number) => {
  const at = (Math.round(y * scale) * width + Math.round(x * scale)) * 4;
  return [rgba[at]!, rgba[at + 1]!, rgba[at + 2]!];
};

/** The middle of the rectangle is `colour` in an export and on the canvas (headed only). */
async function shows(page: Page, id: string, colour: readonly number[]) {
  await select(page, [id]);
  expect(pixel(await exportPixels(page, SIZE, SIZE), SIZE / 2, SIZE / 2), 'export').toEqual(colour);
  await select(page, []);
  const canvas = await canvasPixels(page);
  if (canvas === null) return;
  expect(pixel(canvas, AT.x + SIZE / 2, AT.y + SIZE / 2), 'canvas').toEqual(colour);
}

test('V138-A04 a variable uses another variable', async ({ page }) => {
  // Persistence on: the last part reloads the page.
  const errors = await open(page, '&persist=1');
  await run(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
  const panel = page.getByTestId('styles-panel');
  /** One panel action is one undo step. */
  const step = async (edit: () => Promise<unknown>) => {
    const before = await undoDepth(page);
    await edit();
    await expect.poll(() => undoDepth(page)).toBe(before + 1);
  };

  // Two colour variables, a number and a second mode.
  await panel.getByTestId('add-colour-variable').click();
  await panel.getByTestId('add-colour-variable').click();
  await panel.getByTestId('add-number-variable').click();
  await panel.getByLabel('Add mode').click();
  const [light, dark] = (await docOf(page)).variables!.modes.map((mode) => mode.id) as [
    string,
    string,
  ];
  const well = (index: number, mode: string) =>
    panel.getByTestId(`variable-${index}-value-${mode}`);
  const link = (index: number, mode: string) => panel.getByTestId(`variable-${index}-link-${mode}`);
  const inMenu = (index: number, mode: string, part: string) =>
    page.getByTestId(`variable-${index}-link-${mode}-${part}`);
  await pickHex(page, well(2, light), '#ff0000');
  await pickHex(page, well(2, dark), '#0000ff');

  // A03: the only number has nothing to use.
  await link(3, light).click();
  await expect(inMenu(3, light, 'menu')).toHaveText('Use a variableNo other variables');
  await page.keyboard.press('Escape');

  // Color 1 uses Color 2 in both modes: a chip takes the place of the colour well.
  await expect(link(1, light)).toHaveAttribute('title', 'Variable 1 mode 1 link');
  for (const mode of [light, dark]) {
    await link(1, mode).click();
    const menu = inMenu(1, mode, 'menu');
    await expect(menu).toHaveText('Use a variableColor 2');
    await expect(menu).toHaveAccessibleName('Use a variable');
    await step(() => inMenu(1, mode, 'option-1').click());
    await expect(inMenu(1, mode, 'binding')).toHaveText('Color 2');
    await expect(well(1, mode)).toHaveCount(0);
  }

  // The other way round would be a loop.
  await link(2, light).click();
  await expect(inMenu(2, light, 'menu')).toHaveText('Use a variableNo other variables');
  await page.keyboard.press('Escape');

  // A rectangle bound to Color 1 has the colour of Color 2, in each mode.
  const [rect] = await run(page, {
    type: 'createRectangle',
    frame: { ...AT, width: SIZE, height: SIZE },
    fill: { r: 0, g: 0, b: 0, a: 1 },
  });
  await select(page, [rect!]);
  await page.getByTestId('fill-bind').click();
  await expect(page.getByTestId('fill-menu').getByRole('menuitem').first()).toHaveText('Color 1');
  await page.getByTestId('fill-option-1').click();
  await expect(page.getByTestId('fill-binding')).toHaveText('Color 1');
  await shows(page, rect!, RED);
  await panel.getByLabel('Active mode').selectOption(dark);
  await shows(page, rect!, BLUE);

  // It follows a change of Color 2 in that mode, and undo.
  await step(() => pickHex(page, well(2, dark), '#00ff00'));
  await shows(page, rect!, GREEN);
  await run(page, { type: 'undo' });
  await shows(page, rect!, BLUE);

  // Stored and read back.
  const before = await docOf(page);
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await expect(inMenu(1, dark, 'binding')).toHaveText('Color 2');
  expect((await docOf(page)).variables).toEqual(before.variables);
  await run(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
  await pickHex(page, well(2, dark), '#ff0000');
  await shows(page, rect!, RED);

  // Detach keeps the colour of the moment; removing Color 2 leaves the other mode its colour.
  await link(1, dark).click();
  await step(() => inMenu(1, dark, 'detach').click());
  await expect(well(1, dark)).toHaveAccessibleDescription('#ff0000');
  await step(() => panel.getByLabel('Delete variable 2').click());
  await expect(well(1, light)).toHaveAccessibleDescription('#ff0000');
  await expect(page.locator('[data-testid$="-binding"]')).toHaveCount(0);
  await shows(page, rect!, RED);
  expect(errors).toEqual([]);
});
