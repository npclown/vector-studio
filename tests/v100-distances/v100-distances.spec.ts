import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-100 contract (docs/plans/viz-v100-distances-contract.md), V100-A05: in the studio
// (`?test=1&layout=studio`), Alt held over another layer shows the distances from the selection,
// with Playwright's own mouse and keys. Runs in playwright.v100-distances.config.ts (headed Chrome
// and Edge, or the headless smoke project).

type Hook = Readonly<{ editor: Editor }>;
const GREEN = { r: 0.17, g: 0.54, b: 0.24, a: 1 };

async function run(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const value = (window as unknown as { __p5Host: Hook }).__p5Host.editor.execute(
      JSON.parse(text) as Command,
    );
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/**
 * The studio with the page point (0, 0) at 100 px from the canvas's corner, zoom 1: `a` at
 * 0..100, `b` to its right with a gap of 50, a group `g` of `c` and `d` below it with a gap of
 * 100, and `r` under the top ruler. `a` is selected.
 */
async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  const children = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, activePage } = editor.getSnapshot();
    return document.pages.find((entry) => entry.id === activePage)!.children;
  });
  if (children.length > 0) await run(page, { type: 'deleteNodes', ids: children });
  const square = async (x: number, y: number, width: number, height: number) => {
    const frame = { x, y, width, height };
    const [id] = await run(page, { type: 'createRectangle', frame, fill: GREEN, stroke: null });
    return id!;
  };
  const a = await square(0, 0, 100, 100);
  const b = await square(150, 20, 100, 40);
  const c = await square(0, 200, 40, 40);
  const d = await square(60, 200, 40, 40);
  const r = await square(150, -100, 100, 30);
  const [g] = await run(page, { type: 'groupNodes', ids: [c, d], kind: 'group' });
  await run(page, { type: 'setSelection', ids: [a] });
  await run(page, { type: 'setViewport', camera: { position: { x: -100, y: -100 }, zoom: 1 } });
  await page.evaluate(() => {
    const log: string[] = [];
    (window as unknown as { __alt: string[] }).__alt = log;
    for (const type of ['keydown', 'keyup'] as const) {
      window.addEventListener(type, (event) => {
        if (event.key === 'Alt') log.push(`${type} ${event.defaultPrevented}`);
      });
    }
  });
  const canvas = page.locator('[data-testid="canvas-host"] canvas');
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('no canvas');
  /** Moves the pointer to the page point, under the camera set above. */
  const move = (x: number, y: number) =>
    page.mouse.move(box.x + 100 + x, box.y + 100 + y, { steps: 3 });
  /** Each Alt event since the last call and whether its browser default was prevented. */
  const altEvents = () =>
    page.evaluate(() => (window as unknown as { __alt: string[] }).__alt.splice(0));
  /** The node measured to with each line's length, or null when nothing shows. */
  const shown = async () => {
    const group = page.getByTestId('distances');
    if ((await group.count()) === 0) return null;
    const lengths = await page
      .getByTestId('distance-line')
      .evaluateAll((lines) => lines.map((line) => Number(line.getAttribute('data-distance'))));
    return { target: await group.getAttribute('data-target'), lengths };
  };
  const text = () =>
    page.evaluate(() =>
      JSON.stringify(
        (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().document,
      ),
    );
  return { errors, ids: { a, b, c, d, r, g: g! }, box, move, altEvents, shown, text };
}

test('Alt over another layer shows the gap, and letting go hides it', async ({ page }) => {
  const { errors, ids, move, altEvents, shown, text } = await open(page);
  const before = await text();
  // An Alt hold that measures nothing is left to the browser.
  await move(300, 300);
  await page.keyboard.down('Alt');
  expect(await shown()).toBeNull();
  await page.keyboard.up('Alt');
  expect(await altEvents()).toEqual(['keydown false', 'keyup false']);

  // Alt first, then the pointer onto b.
  await page.keyboard.down('Alt');
  await move(200, 40);
  expect(await shown()).toEqual({ target: ids.b, lengths: [50] });
  await expect(page.getByTestId('distance-label')).toHaveText(['50']);
  await page.keyboard.up('Alt');
  expect(await shown()).toBeNull();
  expect(await altEvents()).toEqual(['keydown false', 'keyup true']);

  // The pointer at rest on b, then Alt; let go over empty canvas.
  await page.keyboard.down('Alt');
  expect(await shown()).toEqual({ target: ids.b, lengths: [50] });
  await move(300, 300);
  expect(await shown()).toBeNull();
  await page.keyboard.up('Alt');
  expect(await altEvents()).toEqual(['keydown true', 'keyup true']);

  // Over the group: the group, and with Ctrl its inner layer, pressed and let go at rest.
  await move(20, 220);
  await page.keyboard.down('Alt');
  expect(await shown()).toEqual({ target: ids.g, lengths: [100] });
  await page.keyboard.down('Control');
  expect(await shown()).toEqual({ target: ids.c, lengths: [100] });
  await page.keyboard.up('Control');
  expect(await shown()).toEqual({ target: ids.g, lengths: [100] });
  await page.keyboard.up('Alt');
  expect(await shown()).toBeNull();
  expect(await text()).toBe(before);
  expect(errors).toEqual([]);
});

test('the lines follow the camera and end with a press, a leave and a blur', async ({ page }) => {
  const { errors, ids, box, move, altEvents, shown, text } = await open(page);
  const before = await text();
  const viewport = () =>
    page.evaluate(
      () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().viewport,
    );
  // With the focus in the layer list's search field, Alt at rest still measures.
  await page.getByTestId('layer-search').click();
  await move(200, 40);
  await page.keyboard.down('Alt');
  expect(await shown()).toEqual({ target: ids.b, lengths: [50] });

  // A wheel pan with the pointer at rest: empty canvas is under it now.
  await page.mouse.wheel(0, 100);
  await expect.poll(async () => (await viewport()).position.y).toBe(0);
  expect(await shown()).toBeNull();
  await page.mouse.wheel(0, -100);
  await expect.poll(async () => (await viewport()).position.y).toBe(-100);
  expect(await shown()).toEqual({ target: ids.b, lengths: [50] });

  await page.keyboard.up('Alt');
  expect(await altEvents()).toEqual(['keydown true', 'keyup true']);

  // Alt over empty canvas, then a pan that brings b under the pointer at rest: the key-up of
  // that hold is kept from the browser although no pointer or key event showed the lines.
  await page.mouse.wheel(0, 100);
  await expect.poll(async () => (await viewport()).position.y).toBe(0);
  await page.keyboard.down('Alt');
  expect(await shown()).toBeNull();
  await page.mouse.wheel(0, -100);
  await expect.poll(async () => (await viewport()).position.y).toBe(-100);
  expect(await shown()).toEqual({ target: ids.b, lengths: [50] });
  await expect(page.getByTestId('distance-target')).toHaveCount(1);
  await page.keyboard.up('Alt');
  expect(await altEvents()).toEqual(['keydown false', 'keyup true']);
  await page.keyboard.down('Alt');

  // Over the top ruler nothing shows, although r lies under it; just below it r is measured.
  await page.mouse.move(box.x + 300, box.y + 8, { steps: 3 });
  expect(await shown()).toBeNull();
  await page.mouse.move(box.x + 300, box.y + 25, { steps: 3 });
  // r lies up and to the right: two gaps, each with its dashed extension.
  expect(await shown()).toEqual({ target: ids.r, lengths: [50, 70] });
  await expect(page.getByTestId('distance-extension')).toHaveCount(2);

  // Leaving the canvas hides the lines; the key-up outside is still kept from the browser.
  await move(200, 40);
  expect(await shown()).not.toBeNull();
  await page.getByTestId('layers').hover();
  expect(await shown()).toBeNull();
  await page.keyboard.up('Alt');
  expect(await altEvents()).toEqual(['keydown true', 'keyup true']);

  // A window blur ends the hold.
  await move(200, 40);
  await page.keyboard.down('Alt');
  expect(await shown()).not.toBeNull();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.getByTestId('distances')).toHaveCount(0);
  await page.keyboard.up('Alt');
  expect(await text()).toBe(before);

  // A press hides them. The Alt+click selects b, and the next move measures from it to a.
  await move(200, 40);
  await page.keyboard.down('Alt');
  expect(await shown()).toEqual({ target: ids.b, lengths: [50] });
  await page.mouse.down();
  expect(await shown()).toBeNull();
  await page.mouse.up();
  await move(50, 40);
  expect(await shown()).toEqual({ target: ids.a, lengths: [50] });
  await page.keyboard.up('Alt');
  expect(await shown()).toBeNull();
  expect(await text()).toBe(before);
  expect(errors).toEqual([]);
});
