import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { ok, openStudio, rectangle, RED, WHITE } from '../v30-export/support.js';

// V-95 contract (docs/plans/viz-v95-drag-inside-selected-contract.md), V95-A05, with real mouse
// input on the next-host studio page. Runs in playwright.v95-drag-inside-selected.config.ts.

type Hook = Readonly<{ editor: Editor }>;

/** A frame at (0, 0) and a component at (300, 0), each covered by one rectangle. */
async function scene(page: Page) {
  await openStudio(page);
  const size = { width: 120, height: 80 };
  const board = await ok(page, {
    type: 'createFrame',
    frame: { x: 0, y: 0, ...size },
    name: 'B',
    fill: WHITE,
    stroke: null,
  });
  const child = await rectangle(page, board, { x: 0, y: 0, ...size }, RED);
  const holder = await ok(page, {
    type: 'createFrame',
    frame: { x: 300, y: 0, ...size },
    name: 'C',
    fill: WHITE,
    stroke: null,
  });
  // The command takes the rectangle's place on the page.
  const part = await rectangle(page, holder, { x: 300, y: 0, ...size }, RED);
  const component = await ok(page, { type: 'createSymbol', ids: [holder] });
  await ok(page, { type: 'setSelection', ids: [] });
  return { board, child, component, part };
}

const selection = (page: Page) =>
  page.evaluate(() => [
    ...(window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'selection' }),
  ]);

const placeOf = (page: Page, id: string) =>
  page.evaluate((node) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { x, y } = editor.query({ type: 'node', id: node })!.frame;
    return [x, y];
  }, id);

/** The client point of page point `x`, `y`. */
const client = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([px, py]) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { position, zoom } = editor.query({ type: 'viewport' });
      const rect = document.querySelector('canvas[data-text-edit-focus]')!.getBoundingClientRect();
      return { x: rect.x + (px! - position.x) * zoom, y: rect.y + (py! - position.y) * zoom };
    },
    [x, y],
  );

const zoomOf = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'viewport' }).zoom,
  );

/** A mouse drag from page point `x`, `y` by `dx`, `dy` CSS px. */
async function drag(page: Page, x: number, y: number, dx: number, dy: number) {
  const from = await client(page, x, y);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
  await page.mouse.up();
}

test('a drag from inside moves a selected frame and a selected component', async ({ page }) => {
  const ids = await scene(page);
  const zoom = await zoomOf(page);
  // The click takes the child; Shift+Enter then selects the frame around it.
  const at = await client(page, 60, 40);
  await page.mouse.click(at.x, at.y);
  expect(await selection(page)).toEqual([ids.child]);
  await page.keyboard.press('Shift+Enter');
  expect(await selection(page)).toEqual([ids.board]);
  await drag(page, 60, 40, 40, 20);
  expect(await selection(page)).toEqual([ids.board]);
  const moved = await placeOf(page, ids.board);
  expect(moved[0]).toBeCloseTo(40 / zoom, 6);
  expect(moved[1]).toBeCloseTo(20 / zoom, 6);
  expect(await placeOf(page, ids.child)).toEqual([0, 0]);

  await ok(page, { type: 'setSelection', ids: [ids.component] });
  expect(await placeOf(page, ids.part)).toEqual([0, 0]);
  const before = await placeOf(page, ids.component);
  await drag(page, 360, 40, -30, 50);
  expect(await selection(page)).toEqual([ids.component]);
  const after = await placeOf(page, ids.component);
  expect(after[0]! - before[0]!).toBeCloseTo(-30 / zoom, 6);
  expect(after[1]! - before[1]!).toBeCloseTo(50 / zoom, 6);
  expect(await placeOf(page, ids.part)).toEqual([0, 0]);
});

test('a click inside a selected frame still selects the layer there', async ({ page }) => {
  const ids = await scene(page);
  await ok(page, { type: 'setSelection', ids: [ids.board] });
  // A hand that slips by 2 px is still a click, and nothing moves.
  await drag(page, 60, 40, 2, 0);
  expect(await selection(page)).toEqual([ids.child]);
  expect(await placeOf(page, ids.board)).toEqual([0, 0]);
  expect(await placeOf(page, ids.child)).toEqual([0, 0]);
});
