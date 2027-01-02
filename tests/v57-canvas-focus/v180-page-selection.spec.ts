import type { Command, Editor, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-180 (docs/plans/viz-v44-drag-focus-loss-contract.md, V44-I7 and V44-A7): selected page text
// that spans the canvas does not take its drags: without the rule the browser drags that text and
// cancels the press. Runs in playwright.v57-canvas-focus.config.ts.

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

/** One selected rectangle at (100, 100), 60 × 40, without snapping. */
async function open(page: Page): Promise<void> {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.locator('canvas[data-text-edit-focus]')).toBeVisible();
  await run(page, { type: 'setSnapping', enabled: false });
  const ids = await run(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 60, height: 40 },
  });
  await run(page, { type: 'setSelection', ids });
}

const frames = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return Object.values(editor.getSnapshot().document.nodes).map(({ frame }) => [
      Math.round(frame.x),
      Math.round(frame.y),
    ]);
  });

const selectedText = (page: Page) => page.evaluate(() => String(getSelection()));

/** Whether the page's selection holds the canvas, which the fault needs. */
const holdsCanvas = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector('canvas[data-text-edit-focus]')!;
    return getSelection()?.containsNode(canvas, true) === true;
  });

/** A real mouse drag between two page points; the view is at its origin, at 100 %. */
async function drag(page: Page, from: readonly [number, number], to: readonly [number, number]) {
  const box = (await page.locator('canvas[data-text-edit-focus]').boundingBox())!;
  await page.mouse.move(box.x + from[0], box.y + from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 6 });
  await page.mouse.up();
}

/** What the browser's own Ctrl+A selects, which V-181 gave to the layers outside the canvas. */
const selectPage = (page: Page) =>
  page.evaluate(() => getSelection()!.selectAllChildren(document.body));

const selectAllFrom: Record<string, (page: Page) => Promise<void>> = {
  'the page is selected from a checkbox of the panel': async (page) => {
    await page.locator('.vs-right input[type="checkbox"]:enabled').first().focus();
    await selectPage(page);
  },
  'the page is selected with the focus nowhere': async (page) => {
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await selectPage(page);
  },
  'a text selection drawn from the left panel over the canvas': async (page) => {
    const heading = (await page.locator('.vs-pages h2').boundingBox())!;
    const canvas = (await page.locator('canvas[data-text-edit-focus]').boundingBox())!;
    await page.mouse.move(heading.x + 2, heading.y + heading.height / 2);
    await page.mouse.down();
    await page.mouse.move(canvas.x + 200, canvas.y + 300, { steps: 8 });
    await page.mouse.up();
  },
};

for (const [name, select] of Object.entries(selectAllFrom)) {
  test(`V44-A7 the canvas still moves and draws after ${name}`, async ({ page }) => {
    await open(page);
    await select(page);
    expect(await holdsCanvas(page)).toBe(true);
    await drag(page, [130, 120], [180, 160]);
    expect(await frames(page)).toEqual([[150, 140]]);
    expect(await selectedText(page)).toBe('');

    await select(page);
    expect(await holdsCanvas(page)).toBe(true);
    await run(page, { type: 'setTool', tool: 'rectangle' });
    await drag(page, [300, 300], [360, 350]);
    expect(await frames(page)).toEqual([
      [150, 140],
      [300, 300],
    ]);
  });
}

test('V44-A7 a text edited on the canvas keeps its own selection', async ({ page }) => {
  await open(page);
  const [id] = await run(page, {
    type: 'createText',
    frame: { x: 300, y: 300, width: 0, height: 0 },
    runs: [{ text: 'HHHH', family: 'Arial', size: 40, color: { r: 0, g: 0, b: 0, a: 1 } }],
    sizing: 'autoWidth',
  });
  await run(page, { type: 'setTool', tool: 'select' });
  const text = () =>
    page.evaluate((node) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const value = editor.query({ type: 'node', id: node }) as TextNodeV8;
      return value.runs.map((entry) => entry.text).join('');
    }, id!);
  await run(page, { type: 'enterTextEdit', id: id! });
  // From a control that keeps text edit mode, the page's text is selected.
  await page.getByTestId('text-bold').focus();
  await selectPage(page);
  expect(await holdsCanvas(page)).toBe(true);
  // A drag over the whole text selects it, and typing replaces it.
  await drag(page, [301, 320], [460, 320]);
  await page.keyboard.type('ab');
  expect(await text()).toBe('ab');
});
