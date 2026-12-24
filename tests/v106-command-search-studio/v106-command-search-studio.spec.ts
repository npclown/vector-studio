import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { ok, openStudio, RED } from '../v30-export/support.js';

// V-106 contract (docs/plans/viz-v106-command-search-studio-contract.md), V106-A04, with real
// mouse and keyboard input on the next-host studio page. Runs in
// playwright.v106-command-search-studio.config.ts.

type Hook = Readonly<{ editor: Editor }>;

const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const dialog = (page: Page) => page.getByTestId('command-dialog');
const field = (page: Page) => page.getByRole('combobox', { name: 'Search commands' });
const row = (page: Page, id: string) => page.getByTestId(`command-${id}`);
const square = (page: Page, x: number, fill = RED) =>
  ok(page, {
    type: 'createRectangle',
    frame: { x, y: 0, width: 40, height: 40 },
    fill,
    stroke: null,
  });

const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { selection, document, activePage } = editor.getSnapshot();
    return {
      selection: [...selection],
      pages: document.pages.length,
      layers: document.pages.find(({ id }) => id === activePage)!.children.length,
    };
  });

const zoom = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().viewport.zoom,
  );

/** Opens the search with its key from the canvas, types `query` and waits for `id` to be active. */
async function find(page: Page, query: string, id: string) {
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+/');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(query);
  await expect(row(page, id)).toHaveAttribute('aria-selected', 'true');
}

test('New file asks before it replaces a document, and Cancel gives the keys back', async ({
  page,
}, info) => {
  await openStudio(page);
  const a = await square(page, 0);
  await find(page, 'new fi', 'host-new-file');
  await expect(row(page, 'host-new-file')).toContainText('File');
  await page.screenshot({ path: info.outputPath('command-search-studio.png') });
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  const question = page.getByTestId('new-file-dialog');
  await expect(question).toBeVisible();
  expect((await state(page)).layers).toBe(1);
  await question.getByRole('button', { name: 'Cancel' }).focus();
  await page.keyboard.press('Enter');
  await expect(question).toBeHidden();
  await expect(canvas(page)).toBeFocused();
  await ok(page, { type: 'setSelection', ids: [a] });
  await page.keyboard.press('Delete');
  expect((await state(page)).layers).toBe(0);
  // A blank document starts new without the question, as the button does: the view goes back.
  await ok(page, { type: 'setViewport', camera: { position: { x: 300, y: 200 }, zoom: 2 } });
  await find(page, 'new file', 'host-new-file');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(question).toBeHidden();
  await expect.poll(() => zoom(page)).toBe(1);
});

test('Save file and Export download as their buttons do', async ({ page }) => {
  await openStudio(page);
  await square(page, 0);
  await find(page, 'save', 'host-save-file');
  const saved = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  expect((await saved).suggestedFilename()).toMatch(/\.json$/u);
  await expect(canvas(page)).toBeFocused();

  await page.getByLabel('Export format').selectOption('svg');
  const label = (await page.getByTestId('export-button').innerText()).trim();
  await find(page, 'export', 'host-export');
  await expect(row(page, 'host-export').locator('.vs-command-label')).toHaveText(label);
  const exported = page.waitForEvent('download');
  await row(page, 'host-export').click();
  expect((await exported).suggestedFilename()).toMatch(/\.svg$/u);
  await expect(dialog(page)).toBeHidden();
});

test('Open file and Import SVG open a file picker', async ({ page }) => {
  // Asked for before the page opens: a key is faster than Playwright's start of listening.
  const first = page.waitForEvent('filechooser');
  await openStudio(page);
  await find(page, 'open file', 'host-open-file');
  await page.keyboard.press('Enter');
  expect((await first).isMultiple()).toBe(false);
  await expect(dialog(page)).toBeHidden();

  const second = page.waitForEvent('filechooser');
  await find(page, 'import', 'host-import-svg');
  await page.keyboard.press('Enter');
  expect((await second).isMultiple()).toBe(true);
});

test('the page commands act, and Remove page is greyed with one page', async ({ page }) => {
  await openStudio(page);
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+/');
  await page.keyboard.type('remove page');
  await expect(row(page, 'host-remove-page')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');

  await find(page, 'add page', 'host-add-page');
  await expect(row(page, 'host-add-page')).toContainText('Pages');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).pages).toBe(2);
  await find(page, 'dupl pa', 'host-duplicate-page');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).pages).toBe(3);
  await find(page, 'remove page', 'host-remove-page');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).pages).toBe(2);
  await expect(canvas(page)).toBeFocused();
});

test('"Select same fill" selects the layers of one fill, and is greyed without a match', async ({
  page,
}) => {
  await openStudio(page);
  const a = await square(page, 0);
  const b = await square(page, 100);
  const c = await square(page, 200, { r: 0, g: 0, b: 1, a: 1 });
  await ok(page, { type: 'setSelection', ids: [c] });
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+/');
  await page.keyboard.type('same fill');
  await expect(row(page, 'select-same-fill')).toHaveAttribute('aria-disabled', 'true');
  await expect(row(page, 'select-same-fill')).toContainText('Selection');
  await page.keyboard.press('Escape');

  await ok(page, { type: 'setSelection', ids: [a] });
  await find(page, 'same fill', 'select-same-fill');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  expect((await state(page)).selection.sort()).toEqual([a, b].sort());
  // The canvas has the keys: the two layers go.
  await page.keyboard.press('Delete');
  expect((await state(page)).layers).toBe(1);
});

test('the list of files opens where the browser stores files, and is no entry elsewhere', async ({
  page,
}) => {
  await openStudio(page);
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+/');
  await page.keyboard.type('all files');
  await expect(row(page, 'host-files')).toHaveCount(0);

  await page.goto('/');
  await expect(page.getByTestId('files')).toBeEnabled();
  await page.getByTestId('commands').click();
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('all files');
  await expect(row(page, 'host-files')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByTestId('files-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('files-dialog')).toBeHidden();
  await expect(page.locator('.vs-canvas canvas').first()).toBeFocused();
});
