import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-47 contract (docs/plans/viz-v47-drag-modifiers-contract.md), V47-A7: in the studio
// (`?test=1&layout=studio`), real Shift and Alt presses shape a drawn and a resized box, also in
// the middle of the drag, and the canvas keeps focus when Alt is released before or after the
// pointer. Runs in playwright.v47-drag-modifiers.config.ts (headed Chrome and Edge, or the
// headless smoke project).

type Hook = Readonly<{ editor: Editor }>;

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

/** Opens the studio with an empty page at camera (0, 0), zoom 1, snapping off. */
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
  await run(page, { type: 'setSnapping', enabled: false });
  await page.evaluate(() => {
    const log: string[] = [];
    (window as unknown as { __alt: string[] }).__alt = log;
    for (const type of ['keydown', 'keyup'] as const) {
      window.addEventListener(type, (event) => {
        if (event.key === 'Alt') log.push(`${type} ${event.defaultPrevented}`);
      });
    }
  });
  await run(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
  const canvas = page.locator('[data-testid="canvas-host"] canvas');
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('no canvas');
  const move = (x: number, y: number) => page.mouse.move(box.x + x, box.y + y, { steps: 3 });
  /** The only node's frame, rounded to 1e-6. */
  const frame = () =>
    page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const nodes = Object.values(editor.getSnapshot().document.nodes);
      if (nodes.length !== 1) throw new Error(`${nodes.length} nodes`);
      const round = (value: number) => Math.round(value * 1e6) / 1e6 + 0;
      const { x, y, width, height } = nodes[0]!.frame;
      return [round(x), round(y), round(width), round(height)];
    });
  /** The canvas and the document still have focus: Alt did not go to the browser's menu. */
  const focused = async () => {
    await page.waitForTimeout(200);
    await expect(canvas).toBeFocused();
    expect(await page.evaluate(() => document.hasFocus())).toBe(true);
  };
  /** Each Alt event since the last call and whether its browser default was prevented. */
  const altEvents = () =>
    page.evaluate(() => (window as unknown as { __alt: string[] }).__alt.splice(0));
  return { errors, move, frame, focused, altEvents };
}

test('Shift and Alt shape a rectangle while it is drawn', async ({ page }) => {
  const { errors, move, frame, focused, altEvents } = await open(page);
  await run(page, { type: 'setTool', tool: 'rectangle' });
  await move(400, 300);
  await page.mouse.down();
  await move(500, 340);
  expect(await frame()).toEqual([400, 300, 100, 40]);
  await page.keyboard.down('Shift');
  expect(await frame()).toEqual([400, 300, 100, 100]);
  await page.keyboard.down('Alt');
  expect(await frame()).toEqual([300, 200, 200, 200]);
  await page.keyboard.up('Shift');
  expect(await frame()).toEqual([300, 260, 200, 80]);
  await page.keyboard.up('Alt');
  await focused();
  expect(await altEvents()).toEqual(['keydown true', 'keyup true']);
  expect(await frame()).toEqual([400, 300, 100, 40]);
  await page.keyboard.down('Shift');
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect(await frame()).toEqual([400, 300, 100, 100]);
  expect(errors).toEqual([]);
});

test('Shift and Alt shape a resize, and Alt released last keeps the focus', async ({ page }) => {
  const { errors, move, frame, focused, altEvents } = await open(page);
  const [id] = await run(page, {
    type: 'createRectangle',
    frame: { x: 400, y: 300, width: 100, height: 50 },
  });
  await run(page, { type: 'setSelection', ids: [id!] });
  await move(500, 350);
  await page.mouse.down();
  await move(550, 355);
  expect(await frame()).toEqual([400, 300, 150, 55]);
  await page.keyboard.down('Shift');
  expect(await frame()).toEqual([400, 300, 150, 75]);
  await page.keyboard.down('Alt');
  expect(await frame()).toEqual([350, 275, 200, 100]);
  await page.keyboard.up('Shift');
  expect(await frame()).toEqual([350, 295, 200, 60]);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await focused();
  expect(await altEvents()).toEqual(['keydown true', 'keyup true']);
  expect(await frame()).toEqual([350, 295, 200, 60]);

  // Alt held before the press, on the right edge between its handles.
  await page.keyboard.down('Alt');
  await move(551, 310);
  await page.mouse.down();
  await move(561, 310);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await focused();
  // The key-down came before the press, outside any drag.
  expect(await altEvents()).toEqual(['keydown false', 'keyup true']);
  expect(await frame()).toEqual([340, 295, 220, 60]);

  // One undo step each.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await frame()).toEqual([400, 300, 100, 50]);
  expect(errors).toEqual([]);
});
