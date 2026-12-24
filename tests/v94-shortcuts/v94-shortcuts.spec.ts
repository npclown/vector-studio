import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { ok, openStudio, RED } from '../v30-export/support.js';

// V-94 contract (docs/plans/viz-v94-shortcuts-contract.md), V94-A07, with real mouse and keyboard
// input on the next-host studio page. Runs in playwright.v94-shortcuts.config.ts.

type Hook = Readonly<{ editor: Editor }>;

const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const dialog = (page: Page) => page.getByTestId('shortcuts-dialog');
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

const selection = (page: Page) =>
  page.evaluate(() => [
    ...(window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'selection' }),
  ]);

/** Opens the list, closes it with Escape and shows that the canvas has the keys again. */
async function closesToCanvas(page: Page) {
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByTestId('shortcut-list')).toContainText('Align left');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(canvas(page)).toBeFocused();
}

test('the list opens by key and button, and the next shortcut works after Escape', async ({
  page,
}, info) => {
  await openStudio(page);
  const a = await square(page, 0, 0, 40);
  await select(page, a);
  await canvas(page).focus();
  await page.keyboard.press('Control+Shift+?');
  const row = (label: string) =>
    dialog(page)
      .locator('dl > div')
      .filter({ has: page.getByText(label, { exact: true }) });
  await expect(row('Let Tab leave the canvas')).toContainText('Ctrl+M');
  await expect(row('Rename')).toContainText('F2');
  await expect(dialog(page).getByText('Other', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('shortcuts.png') });
  await closesToCanvas(page);
  expect(await selection(page)).toEqual([a]);
  await page.keyboard.press('ArrowRight');
  expect((await node(page, a)).frame.x).toBe(1);

  await page.getByTestId('shortcuts').click();
  await closesToCanvas(page);
  await page.keyboard.press('ArrowRight');
  expect((await node(page, a)).frame.x).toBe(2);
});

test('a focused instance layer does not take the Escape of the list', async ({ page }) => {
  await page.goto('/?test=1&layout=studio&fixture=v37-variants');
  await page.getByTestId('layer-name-inst').click();
  // As in V51-A4: page point (-40, -40) is at the canvas origin, at zoom 2.
  await canvas(page).dblclick({ position: { x: 180, y: 320 } });
  await expect(page.getByTestId('instance-focus')).toHaveCount(1);
  await canvas(page).focus();
  await page.keyboard.press('Control+Shift+?');
  await closesToCanvas(page);
});

test('the button stays in view beside a long message in a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await openStudio(page);
  const inner = await square(page, 0, 0, 40);
  const group = await ok(page, { type: 'groupNodes', ids: [inner], kind: 'group' });
  await ok(page, { type: 'setNodeProps', id: group, props: { name: 'long name '.repeat(40) } });
  await ok(page, { type: 'setScope', id: group });
  await expect(page.getByTestId('studio-status')).toContainText('Inside long name');
  await expect(page.getByTestId('shortcuts')).toBeInViewport({ ratio: 1 });
  await page.getByTestId('shortcuts').click();
  await expect(dialog(page)).toBeInViewport({ ratio: 1 });
  await closesToCanvas(page);
});

test('F2 renames a deep layer outside the view of the list', async ({ page }) => {
  await openStudio(page);
  // The list always keeps its last row, so the group is not the last one.
  await square(page, 0, 100, 10);
  const deep = await square(page, 0, 0, 40);
  const inner = await ok(page, { type: 'groupNodes', ids: [deep], kind: 'group' });
  const outer = await ok(page, { type: 'groupNodes', ids: [inner], kind: 'group' });
  // The list shows the front layer first, so these push the group far down.
  for (let i = 0; i < 80; i += 1) await square(page, 100 + i, 0, 10);
  await select(page, deep);
  await expect(page.getByTestId(`layer-${outer}`)).toHaveCount(0);
  await canvas(page).focus();
  await page.keyboard.press('F2');
  const field = page.getByRole('textbox', { name: 'layer name' });
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport();
  await page.keyboard.type('Deep one');
  await page.keyboard.press('Enter');
  expect(await node(page, deep)).toMatchObject({ name: 'Deep one' });
  await expect(canvas(page)).toBeFocused();
  // The groups fit their only layer, so the outer one moves with it.
  await page.keyboard.press('ArrowRight');
  expect((await node(page, outer)).frame.x).toBe(1);
});

test('F2 takes the focus again while a refused name is still open', async ({ page }) => {
  await openStudio(page);
  const a = await square(page, 0, 0, 40);
  await select(page, a);
  await canvas(page).focus();
  await page.keyboard.press('F2');
  await page.keyboard.press('Delete');
  await canvas(page).focus();
  const field = page.getByRole('textbox', { name: 'layer name' });
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('F2');
  await expect(field).toBeFocused();
  await page.keyboard.type('New');
  await page.keyboard.press('Enter');
  expect(await node(page, a)).toMatchObject({ name: 'New' });
});

test('the align, frame and swap keys work on the canvas', async ({ page }) => {
  await openStudio(page);
  const a = await square(page, 0, 0, 40);
  const b = await square(page, 100, 60, 20);
  await select(page, a, b);
  await canvas(page).focus();
  for (const [key, id, at] of [
    ['a', b, { x: 0, y: 60 }],
    ['d', a, { x: 80, y: 0 }],
    ['h', a, { x: 40, y: 0 }],
    ['w', b, { x: 100, y: 0 }],
    ['s', a, { x: 0, y: 40 }],
    ['v', a, { x: 0, y: 20 }],
  ] as const) {
    await page.keyboard.press(`Alt+${key}`);
    expect((await node(page, id)).frame, key).toMatchObject(at);
    await page.keyboard.press('ControlOrMeta+z');
    expect((await node(page, id)).frame, key).toMatchObject(
      id === a ? { x: 0, y: 0 } : { x: 100, y: 60 },
    );
  }
  await page.keyboard.press('Shift+X');
  expect(await node(page, a)).toMatchObject({ fills: [], stroke: { color: RED, width: 1 } });
  await page.keyboard.press('Shift+X');
  expect(await node(page, a)).toMatchObject({ fills: [{ paint: RED }], stroke: null });
  await page.keyboard.press('ControlOrMeta+Alt+g');
  const [framed] = await selection(page);
  expect(await node(page, framed!)).toMatchObject({
    type: 'frame',
    children: [a, b],
    clipContent: false,
    frame: { x: 0, y: 0, width: 120, height: 80 },
  });
});
