import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { ok, openStudio, RED } from '../v30-export/support.js';

// V-98 contract (docs/plans/viz-v98-command-search-contract.md), V98-A07, with real mouse and
// keyboard input on the next-host studio page. Runs in playwright.v98-command-search.config.ts.

type Hook = Readonly<{ editor: Editor }>;

const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const dialog = (page: Page) => page.getByTestId('command-dialog');
const field = (page: Page) => page.getByRole('combobox', { name: 'Search commands' });
const row = (page: Page, id: string) => page.getByTestId(`command-${id}`);
const select = (page: Page, ...ids: string[]) => ok(page, { type: 'setSelection', ids });
const square = (page: Page, x: number, y: number, size: number) =>
  ok(page, {
    type: 'createRectangle',
    frame: { x, y, width: size, height: size },
    fill: RED,
    stroke: null,
  });

const node = (page: Page, id: string) =>
  page.evaluate((wanted) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return JSON.parse(JSON.stringify(editor.query({ type: 'node', id: wanted }))) as Record<
      string,
      unknown
    > & { frame: { x: number; y: number } };
  }, id);

const snapshot = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { selection, tool, history } = editor.getSnapshot();
    return { selection: [...selection], tool, undoDepth: history.undoDepth };
  });

/** Opens the search with its key from the canvas. */
async function openByKey(page: Page) {
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+/');
  await expect(field(page)).toBeFocused();
}

test('the key opens the search, a typed name runs, and the canvas has the keys again', async ({
  page,
}, info) => {
  await openStudio(page);
  const a = await square(page, 0, 0, 40);
  const b = await square(page, 100, 60, 20);
  await select(page, a, b);
  await openByKey(page);
  await expect(row(page, 'setTool-select')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.type('ali le');
  await expect(dialog(page).getByRole('option')).toHaveCount(1);
  await expect(row(page, 'align-left')).toHaveAttribute('aria-selected', 'true');
  await expect(row(page, 'align-left')).toContainText('Alt+A');
  await expect(row(page, 'align-left')).toContainText('Arrange');
  await page.screenshot({ path: info.outputPath('command-search.png') });
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(canvas(page)).toBeFocused();
  expect((await node(page, b)).frame).toMatchObject({ x: 0, y: 60 });
  expect(await snapshot(page)).toMatchObject({ selection: [a, b], undoDepth: 3 });
  await page.keyboard.press('ArrowRight');
  expect((await node(page, b)).frame.x).toBe(1);
});

test('the arrow keys pick another match, and wrap over greyed rows', async ({ page }, info) => {
  await openStudio(page);
  await openByKey(page);
  await page.keyboard.type('zoom');
  // Zoom to selection is greyed with nothing selected, so the keys pass it.
  await expect(row(page, 'zoomIn')).toHaveAttribute('aria-selected', 'true');
  await expect(row(page, 'zoomToSelection')).toHaveAttribute('aria-disabled', 'true');
  await page.screenshot({ path: info.outputPath('command-search-greyed.png') });
  await page.keyboard.press('ArrowDown');
  await expect(row(page, 'zoomOut')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(row(page, 'zoomTo100')).toHaveAttribute('aria-selected', 'true');
  const zoom = () =>
    page.evaluate(
      () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().viewport.zoom,
    );
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const before = await zoom();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  expect(await zoom()).toBe(before / 2);
});

test('a greyed command does not run, and Escape closes to the canvas', async ({ page }) => {
  await openStudio(page);
  const a = await square(page, 0, 0, 40);
  await select(page);
  await openByKey(page);
  await page.keyboard.type('group selection');
  await expect(row(page, 'group')).toHaveAttribute('aria-disabled', 'true');
  await expect(row(page, 'group')).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('Enter');
  // Playwright waits for a row that says it is disabled, so the click is forced.
  await row(page, 'group').click({ force: true });
  await expect(dialog(page)).toBeVisible();
  await expect(field(page)).toBeFocused();
  await field(page).fill('no such thing');
  await expect(dialog(page).getByRole('status')).toHaveText('No command matches');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(canvas(page)).toBeFocused();
  expect(await snapshot(page)).toMatchObject({ selection: [], undoDepth: 1 });
  // The query is empty the next time, and a shortcut works at once.
  await page.keyboard.press('ControlOrMeta+a');
  expect((await snapshot(page)).selection).toEqual([a]);
  await openByKey(page);
  await expect(field(page)).toHaveValue('');
  await page.keyboard.press('Escape');
});

test('the button opens it, also in a narrow window, and a click runs a row', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await openStudio(page);
  const inner = await square(page, 0, 0, 40);
  const group = await ok(page, { type: 'groupNodes', ids: [inner], kind: 'group' });
  await ok(page, { type: 'setNodeProps', id: group, props: { name: 'long name '.repeat(40) } });
  await ok(page, { type: 'setScope', id: group });
  await expect(page.getByTestId('studio-status')).toContainText('Inside long name');
  await expect(page.getByTestId('commands')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('shortcuts')).toBeInViewport({ ratio: 1 });
  await page.getByTestId('commands').click();
  await expect(dialog(page)).toBeInViewport({ ratio: 1 });
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('ellipse');
  await row(page, 'setTool-ellipse').click();
  await expect(dialog(page)).toBeHidden();
  await expect(canvas(page)).toBeFocused();
  expect((await snapshot(page)).tool).toBe('ellipse');
  await page.keyboard.press('v');
  expect((await snapshot(page)).tool).toBe('select');

  // Pressed by key, the button has the focus again after Escape, and the canvas after a command.
  await page.getByTestId('commands').focus();
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('commands')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('rectangle');
  await page.keyboard.press('Enter');
  await expect(canvas(page)).toBeFocused();
  expect((await snapshot(page)).tool).toBe('rectangle');
});

test('Rename and Keyboard shortcuts hand over to their own field and list', async ({ page }) => {
  await openStudio(page);
  const a = await square(page, 0, 0, 40);
  await select(page, a);
  await openByKey(page);
  await page.keyboard.type('rename');
  await page.keyboard.press('Enter');
  const name = page.getByRole('textbox', { name: 'layer name' });
  await expect(name).toBeFocused();
  await page.keyboard.type('Found by name');
  await page.keyboard.press('Enter');
  expect(await node(page, a)).toMatchObject({ name: 'Found by name' });
  await expect(canvas(page)).toBeFocused();

  await openByKey(page);
  await page.keyboard.type('keyboard');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByTestId('shortcuts-dialog')).toBeVisible();
  await expect(page.getByTestId('shortcut-list')).toContainText('Search commands');
  // While the list is open the key does not open the search over it.
  await page.keyboard.press('ControlOrMeta+/');
  await expect(dialog(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('shortcuts-dialog')).toBeHidden();
  await expect(canvas(page)).toBeFocused();
});

test('a held Enter or Escape acts once', async ({ page }) => {
  await openStudio(page);
  const a = await square(page, 0, 0, 40);
  const inner = await square(page, 100, 0, 40);
  const group = await ok(page, { type: 'groupNodes', ids: [inner], kind: 'group' });
  await select(page, group);
  await openByKey(page);
  await page.keyboard.type('select all');
  // The repeats of the key that ran the command would enter a layer on the canvas.
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(dialog(page)).toBeHidden();
  expect((await snapshot(page)).selection.sort()).toEqual([a, group].sort());

  await openByKey(page);
  // The repeats of the key that closed the box would clear the selection.
  await page.keyboard.down('Escape');
  await page.keyboard.down('Escape');
  await page.keyboard.up('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(canvas(page)).toBeFocused();
  expect((await snapshot(page)).selection).toHaveLength(2);
});

test('the pointer makes a row active, and the field keeps the focus', async ({ page }) => {
  await openStudio(page);
  await openByKey(page);
  await page.keyboard.type('zoom');
  await row(page, 'zoomToFit').hover();
  await expect(row(page, 'zoomToFit')).toHaveAttribute('aria-selected', 'true');
  await expect(row(page, 'zoomIn')).toHaveAttribute('aria-selected', 'false');
  // A greyed row does not become active.
  await row(page, 'zoomToSelection').hover();
  await expect(row(page, 'zoomToFit')).toHaveAttribute('aria-selected', 'true');
  // A press on the edge of the box, and on the text of an empty list.
  await dialog(page).click({ position: { x: 3, y: 3 } });
  await expect(field(page)).toBeFocused();
  await field(page).fill('no such thing');
  await dialog(page).getByRole('status').click();
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(canvas(page)).toBeFocused();
});

test('keys that an input method takes run and move nothing', async ({ page }) => {
  await openStudio(page);
  await openByKey(page);
  await page.keyboard.type('zoom');
  // Playwright cannot compose; these are the events a composition's keys carry.
  for (const key of ['ArrowDown', 'Enter', 'Escape']) {
    await field(page).evaluate((input, pressed) => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: pressed, isComposing: true, bubbles: true }),
      );
    }, key);
  }
  await expect(dialog(page)).toBeVisible();
  await expect(row(page, 'zoomIn')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
});

test('Place image opens the file picker', async ({ page }) => {
  // Asked for before the page opens: a key is faster than Playwright's start of listening.
  const chooser = page.waitForEvent('filechooser');
  await openStudio(page);
  await openByKey(page);
  await page.keyboard.type('place');
  await expect(row(page, 'placeImage')).toContainText('Ctrl+Shift+K');
  await page.keyboard.press('Enter');
  expect((await chooser).isMultiple()).toBe(true);
  await expect(dialog(page)).toBeHidden();
});

test('a focused instance layer does not take the Escape of the box', async ({ page }) => {
  await page.goto('/?test=1&layout=studio&fixture=v37-variants');
  await page.getByTestId('layer-name-inst').click();
  // As in V51-A4: page point (-40, -40) is at the canvas origin, at zoom 2.
  await canvas(page).dblclick({ position: { x: 180, y: 320 } });
  await expect(page.getByTestId('instance-focus')).toHaveCount(1);
  await openByKey(page);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(canvas(page)).toBeFocused();
});

test('the path commands follow the selected points, and the search cuts a bent path (V-177)', async ({
  page,
}, info) => {
  await openStudio(page);
  const path = await ok(page, {
    type: 'createPath',
    verbs: ['move', 'line', 'line'],
    points: [100, 300, 300, 100, 500, 300],
    stroke: { color: RED, width: 4, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
  });
  await ok(page, { type: 'enterPathEdit', id: path });
  const verbs = async () =>
    ((await node(page, path)) as unknown as { path: { verbs: string[] } }).path.verbs.join(' ');
  const { x, y } = (await canvas(page).boundingBox())!;
  // Ctrl (Command on a Mac) bends the segment that a plain drag would move.
  await page.keyboard.down('ControlOrMeta');
  await page.mouse.move(x + 200, y + 200);
  await page.mouse.down();
  await page.mouse.move(x + 170, y + 160, { steps: 4 });
  await page.mouse.move(x + 140, y + 120, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('ControlOrMeta');
  expect(await verbs()).toBe('move cubic line');
  expect((await snapshot(page)).undoDepth).toBe(2);
  // An end cannot be cut, and one point not joined.
  const pick = (...anchors: { subpath: number; anchor: number }[]) =>
    ok(page, { type: 'setPathSelection', anchors });
  await pick({ subpath: 0, anchor: 0 });
  await openByKey(page);
  await page.keyboard.type('path');
  await expect(row(page, 'cutPath')).toHaveAttribute('aria-disabled', 'true');
  await expect(row(page, 'joinPaths')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await page.mouse.click(x + 300, y + 100);
  await openByKey(page);
  await page.keyboard.type('cut path');
  await expect(row(page, 'cutPath')).toHaveAttribute('aria-selected', 'true');
  await page.screenshot({ path: info.outputPath('v177-bent-and-cut.png') });
  await page.keyboard.press('Enter');
  expect(await verbs()).toBe('move cubic move line');
  // The two ends of the cut join again by the key.
  await pick({ subpath: 0, anchor: 1 }, { subpath: 1, anchor: 0 });
  await page.keyboard.press('ControlOrMeta+j');
  expect(await verbs()).toBe('move cubic line');
  expect((await snapshot(page)).undoDepth).toBe(4);
});
