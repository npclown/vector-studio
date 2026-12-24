import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { ok, openStudio, rectangle, RED, TEAL, WHITE } from '../v30-export/support.js';

// V-93 contract (docs/plans/viz-v93-select-inner-contract.md), V93-A06, with real mouse and keyboard
// input on the next-host studio page. Runs in playwright.v93-select-inner.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Ids = Readonly<Record<'board' | 'outer' | 'inner' | 'a' | 'b' | 'c', string>>;

/** A frame holding a group of `c` and a group of `a` and `b`. */
async function scene(page: Page): Promise<Ids> {
  await openStudio(page);
  const frame = { x: 0, y: 0, width: 300, height: 200 };
  const board = await ok(page, {
    type: 'createFrame',
    frame,
    name: 'B',
    fill: WHITE,
    stroke: null,
  });
  const square = (x: number, y: number, fill = RED) =>
    rectangle(page, board, { x, y, width: 40, height: 40 }, fill);
  const a = await square(40, 40);
  const b = await square(120, 40);
  const c = await square(200, 120, TEAL);
  const inner = await ok(page, { type: 'groupNodes', ids: [a, b], kind: 'group' });
  const outer = await ok(page, { type: 'groupNodes', ids: [inner, c], kind: 'group' });
  await ok(page, { type: 'setSelection', ids: [] });
  return { board, outer, inner, a, b, c };
}

const selection = (page: Page) =>
  page.evaluate(() => [
    ...(window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'selection' }),
  ]);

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

async function click(page: Page, x: number, y: number, modifier?: 'Control') {
  const at = await client(page, x, y);
  if (modifier !== undefined) await page.keyboard.down(modifier);
  await page.mouse.click(at.x, at.y);
  if (modifier !== undefined) await page.keyboard.up(modifier);
}

/** Where the focus is: the canvas, or before or after it in the document. */
const focus = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector('canvas[data-text-edit-focus]')!;
    const active = document.activeElement;
    if (active === canvas) return 'canvas';
    if (active === null || active === document.body) return 'nowhere';
    const after = canvas.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING;
    return after === 0 ? 'before' : 'after';
  });

test('Ctrl+click, Tab and Shift+Enter select inner layers, their siblings and containers', async ({
  page,
}) => {
  const ids = await scene(page);
  await click(page, 60, 60);
  expect(await selection(page)).toEqual([ids.outer]);
  await click(page, 60, 60, 'Control');
  expect(await selection(page)).toEqual([ids.a]);
  // The click left its container as the scope, so a plain click beside it stays inside.
  await click(page, 140, 60);
  expect(await selection(page)).toEqual([ids.b]);
  await page.keyboard.press('Tab');
  expect(await selection(page)).toEqual([ids.a]);
  await page.keyboard.press('Shift+Tab');
  expect(await selection(page)).toEqual([ids.b]);
  for (const id of [ids.inner, ids.outer, ids.board, ids.board]) {
    await page.keyboard.press('Shift+Enter');
    expect(await selection(page)).toEqual([id]);
  }
  expect(await focus(page)).toBe('canvas');
});

test('a Ctrl-drag still moves the outer group', async ({ page }) => {
  const ids = await scene(page);
  const from = await client(page, 60, 60);
  await page.keyboard.down('Control');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + 10, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  expect(await selection(page)).toEqual([ids.outer]);
  const { x, y } = await page.evaluate((id) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.query({ type: 'node', id })!.frame;
  }, ids.outer);
  expect([x, y]).toEqual([60, 50]);
});

test('Tab leaves the canvas with the selection kept', async ({ page }) => {
  const ids = await scene(page);
  await click(page, 60, 60, 'Control');
  await page.keyboard.press('Control+m');
  await page.keyboard.press('Tab');
  expect([await focus(page), await selection(page)]).toEqual(['after', [ids.a]]);
  // Back in and out again at the other end, and forward through the canvas.
  await page.keyboard.press('Shift+Tab');
  expect(await focus(page)).toBe('canvas');
  await page.keyboard.press('Shift+Tab');
  expect(await focus(page)).toBe('before');
  await page.keyboard.press('Tab');
  expect(await focus(page)).toBe('canvas');
  await page.keyboard.press('Tab');
  expect([await focus(page), await selection(page)]).toEqual(['after', [ids.a]]);
  // On to a field of the property panel, which still shows the layer.
  const inPanel = () =>
    page.evaluate(
      () => document.activeElement?.closest('input') !== null && document.activeElement !== null,
    );
  for (let i = 0; i < 40 && !(await inPanel()); i += 1) await page.keyboard.press('Tab');
  expect([await inPanel(), await focus(page), await selection(page)]).toEqual([
    true,
    'after',
    [ids.a],
  ]);
});

test('without a selection Tab leaves the canvas at once', async ({ page }) => {
  await scene(page);
  await click(page, 60, 60, 'Control');
  for (let i = 0; i < 6 && (await selection(page)).length > 0; i += 1) {
    await page.keyboard.press('Escape');
  }
  expect(await selection(page)).toEqual([]);
  await page.keyboard.press('Tab');
  expect(await focus(page)).toBe('after');
});
