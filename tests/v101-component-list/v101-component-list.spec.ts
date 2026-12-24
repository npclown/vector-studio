import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-101 contract (docs/plans/viz-v101-component-list-swap-contract.md), V101-A3 and A4: the
// component list and the Instance section's Component menu on the next-host studio page. Runs in
// playwright.v101-component-list.config.ts (headed Chrome and Edge, or the headless smoke
// project). V101_SHOTS names a folder for the screenshot of A4.

type Hook = Readonly<{ editor: Editor }>;
const shots = process.env.V101_SHOTS;
const GREEN = [
  { paint: { r: 0, g: 1, b: 0, a: 1 }, visible: true, opacity: 1, blendMode: 'normal' },
] as const;

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
  return errors;
}

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** The document, the session and the page point at the centre of the canvas. */
async function read(page: Page) {
  return page.evaluate(() => {
    const snapshot = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    const { viewport, viewportSize } = snapshot;
    return {
      nodes: snapshot.document.nodes,
      pages: snapshot.document.pages,
      activePage: snapshot.activePage,
      selection: snapshot.selection,
      undo: snapshot.history.undoDepth,
      centre: {
        x: viewport.position.x + (viewportSize?.width ?? 0) / (2 * viewport.zoom),
        y: viewport.position.y + (viewportSize?.height ?? 0) / (2 * viewport.zoom),
      },
    };
  });
}

/** A component `name` of `width` by `height` at `x`, holding one rectangle named `Box`. */
async function component(page: Page, name: string, x: number, width: number, height: number) {
  const [box] = await ok(page, {
    type: 'createRectangle',
    name: 'Box',
    frame: { x, y: 0, width, height },
  });
  const [id] = await ok(page, { type: 'createSymbol', ids: [box!] });
  await ok(page, { type: 'setNodeProps', id: id!, props: { name } });
  return { id: id!, box: box! };
}

const list = (page: Page) => page.getByTestId('components');
const insert = (page: Page, label: string) =>
  list(page).getByRole('button', { name: `Insert ${label}`, exact: true });

test('V101-A3: the list shows the components and places an instance in the view', async ({
  page,
}) => {
  const errors = await open(page);
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Components' })).toHaveCount(0);

  const alpha = await component(page, 'Alpha', 0, 100, 60);
  const beta = await component(page, 'Beta', 300, 140, 80);
  await expect(page.getByRole('heading', { name: 'Components' })).toBeVisible();
  // Front first, as the layer list.
  await expect(list(page).getByRole('button')).toHaveText(['Beta', 'Alpha']);

  const before = await read(page);
  await insert(page, 'Alpha').click();
  const after = await read(page);
  expect(after.undo).toBe(before.undo + 1);
  expect(after.selection).toHaveLength(1);
  const placed = after.nodes[after.selection[0]!]!;
  expect(placed).toMatchObject({ type: 'instance', symbol: alpha.id, name: 'Alpha' });
  expect(placed.parent).toBe(after.activePage);
  expect(placed.frame.width).toBe(100);
  expect(placed.frame.height).toBe(60);
  expect(Math.abs(placed.frame.x + 50 - after.centre.x)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(placed.frame.y + 30 - after.centre.y)).toBeLessThanOrEqual(0.5);
  await ok(page, { type: 'undo' });
  expect(Object.keys((await read(page)).nodes)).toEqual(Object.keys(before.nodes));

  // Another page: the rows name the components' page, and the instance lands on the active one.
  const [second] = await ok(page, { type: 'addPage', name: 'Screens' });
  await ok(page, { type: 'setActivePage', id: second! });
  await expect(list(page).getByRole('button')).toHaveText(['Beta (Page 1)', 'Alpha (Page 1)']);
  await insert(page, 'Beta (Page 1)').click();
  const moved = await read(page);
  const there = moved.nodes[moved.selection[0]!]!;
  expect(there).toMatchObject({ type: 'instance', symbol: beta.id, parent: second });
  expect(moved.pages.find((entry) => entry.id === second)!.children).toEqual([there.id]);
  await expect(page.getByTestId('components-refusal')).toHaveText('');
  // The Component menu reads as the rows, with the page of a component of another page.
  await expect(page.getByLabel('Instance component').locator('option')).toHaveText([
    'Beta (Page 1)',
    'Alpha (Page 1)',
  ]);

  // V101-L3: a long list scrolls inside the section, which leaves the layer list its room.
  for (let at = 0; at < 14; at += 1) await component(page, `Part ${at}`, 500 + at * 20, 10, 10);
  const section = page.locator('.vs-components');
  const box = (await section.boundingBox())!;
  const sidebar = (await page.locator('.vs-left').boundingBox())!;
  expect(box.height).toBeLessThanOrEqual(Math.min(200, sidebar.height / 5) + 0.5);
  expect(await section.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
    true,
  );
  expect((await page.locator('.vs-layers').boundingBox())!.height).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});

test('V101-L3: the legacy layout has no component list', async ({ page }) => {
  await page.goto('/?test=1');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await component(page, 'Alpha', 0, 100, 60);
  await expect(page.getByTestId('layers')).toBeVisible();
  await expect(list(page)).toHaveCount(0);
});

test('V101-A4: the Component menu swaps the selected instance and keeps its override', async ({
  page,
}) => {
  const errors = await open(page);
  const alpha = await component(page, 'Alpha', 0, 100, 60);
  const beta = await component(page, 'Beta', 300, 140, 80);
  await insert(page, 'Alpha').click();
  const start = await read(page);
  const id = start.selection[0]!;
  await ok(page, { type: 'setInstanceOverride', id, node: alpha.box, props: { fills: GREEN } });

  const menu = page.getByLabel('Instance component');
  await expect(menu).toHaveValue(alpha.id);
  await expect(menu.locator('option')).toHaveText(['Beta', 'Alpha']);
  const before = await read(page);
  await menu.selectOption({ label: 'Beta' });
  const after = await read(page);
  expect(after.undo).toBe(before.undo + 1);
  expect(after.selection).toEqual([id]);
  const swapped = after.nodes[id]!;
  const was = before.nodes[id]!;
  expect(swapped).toMatchObject({
    type: 'instance',
    symbol: beta.id,
    name: 'Beta',
    frame: { x: was.frame.x, y: was.frame.y, width: 140, height: 80 },
    overrides: { [beta.box]: { fills: GREEN } },
  });
  await expect(menu).toHaveValue(beta.id);
  if (shots !== undefined) await page.screenshot({ path: `${shots}/swap.png` });

  await ok(page, { type: 'undo' });
  expect((await read(page)).nodes[id]).toEqual(was);
  await expect(menu).toHaveValue(alpha.id);
  expect(errors).toEqual([]);
});
