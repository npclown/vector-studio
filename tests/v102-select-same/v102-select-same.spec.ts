import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { ok, openStudio, RED, TEAL } from '../v30-export/support.js';

// V-102 contract (docs/plans/viz-v102-select-same-contract.md), V102-A04: the "Select same ..."
// items of the right click menus on the next-host studio page, with the real mouse. Runs in
// playwright.v102-select-same.config.ts (headed Chrome and Edge, or the headless smoke project).

type Hook = Readonly<{ editor: Editor }>;
type Rgb = typeof RED;

async function square(
  page: Page,
  name: string,
  x: number,
  y: number,
  fill: Rgb,
  stroke: Rgb | null,
) {
  const frame = { x, y, width: 80, height: 80 };
  const id = await ok(page, { type: 'createRectangle', name, frame, fill, stroke: null });
  if (stroke !== null) {
    await ok(page, { type: 'setStyle', ids: [id], style: { stroke: { color: stroke, width: 4 } } });
  }
  return id;
}

/**
 * Red layers: "red" (with a teal stroke), "deep" in a group, a text, a hidden and a locked square.
 * Teal: "teal" and "mate" in the group. A component with two instances.
 */
async function scene(page: Page) {
  await openStudio(page);
  const red = await square(page, 'red', 0, 0, RED, TEAL);
  const teal = await square(page, 'teal', 100, 0, TEAL, null);
  const deep = await square(page, 'deep', 200, 0, RED, null);
  const mate = await square(page, 'mate', 200, 100, TEAL, null);
  await ok(page, { type: 'groupNodes', ids: [deep, mate], kind: 'group' });
  const text = await ok(page, {
    type: 'createText',
    frame: { x: 0, y: 120, width: 80, height: 20 },
    runs: [{ text: 'word', family: 'sans-serif', size: 16, color: RED }],
  });
  const hidden = await square(page, 'hidden', 0, 200, RED, null);
  const locked = await square(page, 'locked', 100, 200, RED, null);
  await ok(page, { type: 'setLayerState', ids: [hidden], visible: false });
  await ok(page, { type: 'setLayerState', ids: [locked], locked: true });
  const part = await square(page, 'part', 400, 0, TEAL, null);
  const component = await ok(page, { type: 'createSymbol', ids: [part] });
  const first = await ok(page, {
    type: 'createInstance',
    symbol: component,
    frame: { x: 400, y: 150, width: 80, height: 80 },
  });
  const second = await ok(page, {
    type: 'createInstance',
    symbol: component,
    frame: { x: 500, y: 150, width: 80, height: 80 },
  });
  await ok(page, { type: 'setSelection', ids: [] });
  await ok(page, { type: 'zoomTo', target: 'fit' });
  return { red, teal, deep, mate, text, hidden, locked, first, second };
}

const state = (page: Page) =>
  page.evaluate(() => {
    const snapshot = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    return { selection: [...snapshot.selection], undo: snapshot.history.undoDepth };
  });

/** A right click on the canvas at page point `x`, `y`. */
async function rightClick(page: Page, x: number, y: number) {
  const point = await page.evaluate(
    ([px, py]) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { position, zoom } = editor.query({ type: 'viewport' });
      const rect = document.querySelector('canvas[data-text-edit-focus]')!.getBoundingClientRect();
      return { x: rect.x + (px! - position.x) * zoom, y: rect.y + (py! - position.y) * zoom };
    },
    [x, y],
  );
  await page.mouse.click(point.x, point.y, { button: 'right' });
}

const menu = (page: Page) => page.getByTestId('context-menu');
const rowMenu = (page: Page) => page.getByTestId('layer-context-menu');

test('V102-A04 "Select same fill" takes the red layers at any depth, not hidden or locked ones', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const ids = await scene(page);
  const before = await state(page);
  await rightClick(page, 40, 40);
  await expect(menu(page)).toBeVisible();
  expect((await state(page)).selection).toEqual([ids.red]);
  // V-117: the items stand in the "Select same" submenu, which opens beside its item.
  await menu(page).getByTestId('context-sub-select-same').click();
  const same = page.getByTestId('context-sub-select-same-menu');
  const fill = same.getByTestId('context-select-same-fill');
  await expect(fill).toHaveText('Select same fill');
  await expect(fill).toBeEnabled();
  // No other layer has the teal stroke; a square is no text and no instance.
  await expect(same.getByTestId('context-select-same-stroke')).toBeDisabled();
  for (const absent of ['effect', 'font', 'text', 'component']) {
    await expect(same.getByTestId(`context-select-same-${absent}`)).toHaveCount(0);
  }
  if (process.env.V102_SHOTS !== undefined) {
    await fill.scrollIntoViewIfNeeded();
    await fill.hover();
    await page.screenshot({ path: `${process.env.V102_SHOTS}/menu.png` });
  }
  await fill.click();
  await expect(menu(page)).toHaveCount(0);
  const after = await state(page);
  expect(after.selection).toEqual([ids.red, ids.text, ids.deep]);
  expect(after.undo).toBe(before.undo);
  expect(errors).toEqual([]);
});

test('V102-A04 "Select same component" from an instance, and the items in a layer row menu', async ({
  page,
}) => {
  const ids = await scene(page);
  await rightClick(page, 440, 190);
  await expect(menu(page)).toBeVisible();
  expect((await state(page)).selection).toEqual([ids.first]);
  await menu(page).getByTestId('context-sub-select-same').click();
  await page.getByTestId('context-select-same-component').click();
  expect((await state(page)).selection).toEqual([ids.first, ids.second]);

  // The row of "teal": its fill is shared by "mate" in the group and by the component's part.
  await page.getByTestId(`layer-name-${ids.teal}`).click({ button: 'right' });
  await expect(rowMenu(page)).toBeVisible();
  await rowMenu(page).getByTestId('context-sub-select-same').click();
  await page.getByTestId('context-select-same-fill').click();
  const { selection } = await state(page);
  expect(selection[0]).toBe(ids.teal);
  expect(selection).toContain(ids.mate);
  expect(selection).toHaveLength(3);
});
