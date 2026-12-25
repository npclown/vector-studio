import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-54 contract (docs/plans/viz-v54-copy-style-contract.md), V54-A07: copy and paste style in the
// studio on the next-host page (`?test=1&layout=studio`), by right click and by key. Runs in
// playwright.v54-copy-style.config.ts.

type Hook = Readonly<{ editor: Editor }>;

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** The nodes as JSON, in `ids` order. */
async function nodesOf(page: Page, ids: readonly string[]) {
  const text = await page.evaluate((list: readonly string[]) => {
    const { document } = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    return JSON.stringify(list.map((id) => document.nodes[id]));
  }, ids);
  return JSON.parse(text) as Record<string, unknown>[];
}

/** The client point of the page point `(x, y)` on the studio canvas. */
async function client(page: Page, x: number, y: number) {
  return page.evaluate(
    (point) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { position, zoom } = editor.getSnapshot().viewport;
      const canvas = document.querySelector<HTMLCanvasElement>(
        '[data-testid="studio-canvas"] canvas',
      )!;
      const rect = canvas.getBoundingClientRect();
      return {
        x: rect.left + canvas.clientLeft + (point.x - position.x) * zoom,
        y: rect.top + canvas.clientTop + (point.y - position.y) * zoom,
      };
    },
    { x, y },
  );
}

const FRAMES = [
  { x: 100, y: 100, width: 60, height: 60 },
  { x: 220, y: 100, width: 80, height: 40 },
  { x: 340, y: 100, width: 40, height: 80 },
];
const centre = (page: Page, index: number) => {
  const { x, y, width, height } = FRAMES[index]!;
  return client(page, x + width / 2, y + height / 2);
};

test('V54-A07 copies one rectangle onto two others by menu and by key', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
  const ids: string[] = [];
  for (const frame of FRAMES) ids.push(...(await ok(page, { type: 'createRectangle', frame })));
  await ok(page, {
    type: 'setStyle',
    ids: [ids[0]!],
    style: {
      fill: { r: 1, g: 0, b: 0, a: 1 },
      stroke: { color: { r: 0, g: 0, b: 1, a: 1 }, width: 4 },
      opacity: 0.5,
      cornerRadii: [8, 8, 8, 8],
    },
  });
  await ok(page, { type: 'addEffect', ids: [ids[0]!], kind: 'dropShadow' });
  await ok(page, { type: 'setSelection', ids: [] });
  const [source, ...plain] = await nodesOf(page, ids);
  const { fills, stroke, opacity, cornerRadii, effects } = source!;
  const styled = plain.map((node) => ({ ...node, fills, stroke, opacity, cornerRadii, effects }));
  const targets = ids.slice(1);

  // By menu: a right click selects the layer under it, then keeps a multiple selection.
  const menuOn = async (index: number) => {
    const at = await centre(page, index);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect(page.getByTestId('context-menu')).toBeVisible();
    // V-117: both items stand in the "Copy/Paste as" submenu.
    await page.getByTestId('context-sub-copy-paste-as').click();
  };
  await menuOn(0);
  await expect(page.getByTestId('context-paste-style')).toBeDisabled();
  await page.getByTestId('context-copy-style').click();
  await expect(page.getByTestId('context-menu')).toBeHidden();
  await ok(page, { type: 'setSelection', ids: targets });
  await menuOn(1);
  await expect(page.getByTestId('context-copy-style')).toBeDisabled();
  await page.getByTestId('context-paste-style').click();
  await expect(page.getByTestId('context-menu')).toBeHidden();
  expect(await nodesOf(page, targets)).toEqual(styled);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await nodesOf(page, targets)).toEqual(plain);

  // By key, the layers picked with real clicks.
  const click = async (index: number) => {
    const at = await centre(page, index);
    await page.mouse.click(at.x, at.y);
  };
  await ok(page, { type: 'setStyle', ids: [ids[0]!], style: { opacity: 0.25 } });
  await click(0);
  await page.keyboard.press('ControlOrMeta+Alt+c');
  await click(1);
  await page.keyboard.down('Shift');
  await click(2);
  await page.keyboard.up('Shift');
  await page.keyboard.press('ControlOrMeta+Alt+v');
  expect(await nodesOf(page, targets)).toEqual(styled.map((node) => ({ ...node, opacity: 0.25 })));
  await page.keyboard.press('ControlOrMeta+z');
  expect(await nodesOf(page, targets)).toEqual(plain);
  expect(errors).toEqual([]);
});
