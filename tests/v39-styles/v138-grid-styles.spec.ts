import type { DocumentV8, LayoutGrid } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { open, run, type Hook } from '../support/text-style-page.js';

// V-138 contract (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md),
// V138-A12 (the open menu and the fields under `Edit`) and V138-A13: in the studio, a grid style is
// made from one frame's columns, applied to a second frame and edited in Local styles, with real
// clicks and keys. The columns are counted on the studio's overlay over the canvas, which is SVG,
// so every project sees them. Runs in playwright.v39-styles.config.ts.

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

async function frame(page: Page, x: number) {
  const [id] = await run(page, {
    type: 'createFrame',
    frame: { x, y: 200, width: 200, height: 200 },
  });
  return id!;
}

test('V138-A13 a grid style is created, applied, edited and detached', async ({ page }) => {
  // Persistence on: the last part reloads the page.
  const errors = await open(page, '&persist=1');
  await run(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
  const [a, b] = [await frame(page, 100), await frame(page, 350)];
  const chip = page.getByTestId('grid-style-binding');
  const menu = page.getByTestId('grid-style-bind');
  const panel = page.getByTestId('styles-panel');
  /** `edit` is `steps` undo steps. */
  const step = async (edit: () => Promise<unknown>, steps = 1) => {
    const before = await undoDepth(page);
    await edit();
    await expect.poll(() => undoDepth(page)).toBe(before + steps);
  };
  /** The bands drawn for each grid of a frame, in order. */
  const bands = async (id: string, counts: readonly number[]) => {
    const drawn = page.locator(`[data-testid="layout-grid"][data-frame="${id}"]`);
    await expect
      .poll(() => drawn.evaluateAll((all) => all.map((one) => Number(one.dataset.bands))))
      .toEqual(counts);
  };
  const type = async (label: string, text: string, within = page.locator('body')) => {
    const field = within.getByLabel(label, { exact: true });
    await field.fill(text);
    await field.press('Enter');
  };

  // C-U1: without grids there is nothing to create a style from.
  await select(page, [a]);
  await menu.click();
  await expect(page.getByTestId('grid-style-menu')).toHaveText('No grid styles');
  await page.keyboard.press('Escape');
  await page.getByTestId('layout-grid-add-columns').click();
  if ((await page.getByTestId('toggle-layout-grids').getAttribute('aria-pressed')) === 'false') {
    await page.getByTestId('toggle-layout-grids').click();
  }
  await bands(a, [5]);
  await menu.click();
  await step(() => page.getByTestId('grid-style-create').click(), 2);
  await expect(chip).toHaveText('Grid style 1');

  // Applied to the second frame.
  await select(page, [b]);
  await menu.click();
  await expect(page.getByTestId('grid-style-option-1')).toHaveText('Grid style 1 5 columns');
  await expect(page.getByTestId('grid-style-create')).toHaveCount(0);
  await expect(page.getByTestId('grid-style-update')).toHaveCount(0);
  await expect(page.getByTestId('grid-style-detach')).toHaveCount(0);
  await step(() => page.getByTestId('grid-style-option-1').click());
  await expect(chip).toHaveText('Grid style 1');
  await bands(b, [5]);

  // C-U2: every control of the style is one step, and both frames follow.
  await select(page, []);
  await expect(panel.getByTestId('grid-style-1-summary')).toHaveText('5 columns');
  await panel.getByTestId('grid-style-1-edit').click();
  const fields = panel.getByTestId('grid-style-1-fields');
  await expect(fields.getByTestId('grid-style-1-grid-0-remove')).toBeDisabled();
  await step(() => type('Grid style 1 grid 1 count', '3', fields));
  await bands(a, [3]);
  await bands(b, [3]);
  await expect(panel.getByTestId('grid-style-1-summary')).toHaveText('3 columns');
  await step(() => type('Grid style 1 grid 1 gutter', '10', fields));
  await step(() => type('Grid style 1 grid 1 opacity', '40', fields));
  await step(() =>
    fields.getByLabel('Grid style 1 grid 1 alignment', { exact: true }).selectOption('start'),
  );
  await step(() => type('Grid style 1 grid 1 size', '30', fields));
  await step(() => type('Grid style 1 grid 1 margin', '5', fields));
  await step(() => type('Grid style 1 grid 1 colour', '#0000ff', fields));
  await step(() => fields.getByTestId('grid-style-1-add-rows').click());
  await bands(a, [3, 5]);
  await step(() => fields.getByTestId('grid-style-1-grid-0-visible').click());
  await bands(b, [5]);
  await step(() => fields.getByTestId('grid-style-1-grid-0-visible').click());
  await step(() =>
    fields.getByLabel('Grid style 1 grid 2 type', { exact: true }).selectOption('grid'),
  );
  await expect(panel.getByTestId('grid-style-1-summary')).toHaveText('3 columns, Grid 10');
  await step(() => fields.getByTestId('grid-style-1-grid-1-remove').click());
  const columns: LayoutGrid = {
    type: 'columns',
    count: 3,
    align: 'start',
    size: 30,
    gutter: 10,
    offset: 5,
    color: { r: 0, g: 0, b: 1, a: 0.4 },
    visible: true,
  };
  const { nodes, gridStyles } = await docOf(page);
  expect(gridStyles).toMatchObject([{ name: 'Grid style 1', grids: [columns] }]);
  for (const id of [a, b]) {
    expect(nodes[id]).toMatchObject({
      layoutGrids: [columns],
      bindings: { gridStyle: { style: gridStyles![0]!.id } },
    });
  }
  await step(() => type('Grid style 1 name', 'Page', panel));

  // A direct edit takes the first frame off the style.
  await select(page, [a]);
  await expect(chip).toHaveText('Page');
  await step(() => type('Layout grid 1 count', '2'));
  await expect(chip).toHaveCount(0);
  await bands(a, [2]);
  await bands(b, [3]);

  // Stored and read back; the second frame still follows.
  const before = await docOf(page);
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await expect(panel.getByTestId('grid-style-1-summary')).toHaveText('3 columns');
  const after = await docOf(page);
  expect(after.gridStyles).toEqual(before.gridStyles);
  expect(after.nodes).toEqual(before.nodes);
  await panel.getByTestId('grid-style-1-edit').click();
  await type('Grid style 1 grid 1 count', '4', fields);
  if ((await page.getByTestId('toggle-layout-grids').getAttribute('aria-pressed')) === 'false') {
    await page.getByTestId('toggle-layout-grids').click();
  }
  await bands(a, [2]);
  await bands(b, [4]);

  // Another style by `+`, then the first one is deleted: the second frame keeps its columns.
  await step(() => panel.getByTestId('add-grid-style').click());
  await expect(panel.getByTestId('grid-style-2-summary')).toHaveText('Grid 10');
  await step(() => panel.getByLabel('Delete grid style 1').click());
  await bands(b, [4]);
  await select(page, [b]);
  await expect(chip).toHaveCount(0);
  expect(errors).toEqual([]);
});
