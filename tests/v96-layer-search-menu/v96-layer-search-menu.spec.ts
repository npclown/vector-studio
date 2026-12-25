import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-96 contract (docs/plans/viz-v96-layer-search-menu-contract.md), V96-A04 and A05: the layer
// search and the row menu on the next-host studio page, with the real mouse and keyboard. Runs in
// playwright.v96-layer-search-menu.config.ts (headed Chrome and Edge, or the headless smoke
// project).

type Hook = Readonly<{ editor: Editor }>;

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

async function send(page: Page, command: Command) {
  return page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
}

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await send(page, command);
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** Child names by container (back first), the selection by name, undo depth, IDs by name. */
async function read(page: Page) {
  return page.evaluate(() => {
    const snapshot = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    const { document, activePage } = snapshot;
    const name = (id: string) => document.nodes[id]!.name;
    const orders: Record<string, string[]> = {
      page: document.pages.find((entry) => entry.id === activePage)!.children.map(name),
    };
    for (const node of Object.values(document.nodes)) {
      if ('children' in node) orders[node.name] = node.children.map(name);
    }
    return {
      orders,
      selection: snapshot.selection.map(name),
      undo: snapshot.history.undoDepth,
      ids: Object.fromEntries(Object.values(document.nodes).map((node) => [node.name, node.id])),
    };
  });
}

/** Rectangles `names`, back first, on the active page. */
async function rectangles(page: Page, names: readonly string[]) {
  for (const [at, name] of names.entries()) {
    await ok(page, {
      type: 'createRectangle',
      name,
      frame: { x: at * 30, y: at * 30, width: 80, height: 80 },
    });
  }
}

async function group(page: Page, names: readonly string[], name: string) {
  const { ids } = await read(page);
  const [id] = await ok(page, {
    type: 'groupNodes',
    ids: names.map((entry) => ids[entry]!),
    kind: 'group',
  });
  await ok(page, { type: 'setNodeProps', id: id!, props: { name } });
}

const select = async (page: Page, names: readonly string[]) => {
  const { ids } = await read(page);
  await ok(page, { type: 'setSelection', ids: names.map((name) => ids[name]!) });
};

const idOf = async (page: Page, name: string) => (await read(page)).ids[name]!;
const row = async (page: Page, name: string) => page.getByTestId(`layer-${await idOf(page, name)}`);
const label = async (page: Page, name: string) =>
  page.getByTestId(`layer-name-${await idOf(page, name)}`);
const field = (page: Page) => page.getByTestId('layer-search');
const count = (page: Page) => page.getByTestId('layer-search-count');
const menu = (page: Page) => page.getByTestId('layer-context-menu');
const canvas = (page: Page) => page.locator('.vs-canvas canvas');
/** The names of the rows that are mounted, top first. */
const shown = (page: Page) =>
  page
    .locator('[data-testid="layer-list-viewport"] button[data-testid^="layer-name-"]')
    .allTextContents();

/** Presses on the named row and releases on another one's upper part. */
async function dragRow(page: Page, name: string, over: string) {
  const from = (await (await label(page, name)).boundingBox())!;
  const to = (await (await row(page, over)).boundingBox())!;
  await page.mouse.move(from.x + 30, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, to.y + to.height * 0.2, { steps: 5 });
  await page.mouse.up();
}

test('V96-A04 finds a layer in a closed group, selects it and opens the tree at it', async ({
  page,
}) => {
  const errors = await open(page);
  await rectangles(page, ['Button', 'button label', 'Other']);
  await group(page, ['button label'], 'Card');
  await rectangles(page, ['Top']);
  await select(page, []);
  // A group stands where its topmost member stood.
  expect(await shown(page)).toEqual(['Top', 'Other', 'Card', 'Button']);

  await field(page).click();
  await page.keyboard.type('  BUTTON');
  await expect(count(page)).toHaveText('2 found');
  expect(await shown(page)).toEqual(['button label', 'Button']);
  if (process.env.V96_SHOTS !== undefined) {
    await page.screenshot({ path: `${process.env.V96_SHOTS}/search.png` });
  }
  await expect(await row(page, 'button label')).toHaveAttribute('data-depth', '0');
  await page.keyboard.type('zz');
  await expect(count(page)).toHaveText('No layers found');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');

  await (await label(page, 'button label')).click();
  expect((await read(page)).selection).toEqual(['button label']);
  // The studio returns the focus to the canvas after the press (V-57); the search stays.
  await expect(canvas(page)).toBeFocused();
  await expect(count(page)).toHaveText('2 found');

  await field(page).click();
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeFocused();
  await expect(count(page)).toHaveCount(0);
  expect(await shown(page)).toEqual(['Top', 'Other', 'Card', 'button label', 'Button']);
  await expect(await row(page, 'button label')).toHaveAttribute('data-depth', '1');
  expect(errors).toEqual([]);
});

test('V96-A04 the clear button, a page change, and a selected row far down the tree', async ({
  page,
}) => {
  await open(page);
  // The list always mounts its last row, so the group is not the last one.
  await rectangles(page, ['Bottom', 'Needle']);
  await group(page, ['Needle'], 'Hay');
  await rectangles(
    page,
    Array.from({ length: 120 }, (_, index) => `r${index}`),
  );
  await select(page, []);
  await expect(await row(page, 'Hay')).toHaveCount(0);
  await field(page).fill('needle');
  await (await label(page, 'Needle')).click();
  await page.getByTestId('layer-search-clear').click();
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeFocused();
  const needle = await row(page, 'Needle');
  await expect(needle).toBeInViewport();
  await expect(needle).toHaveAttribute('data-selected', 'true');

  // Results show from their first row, wherever the tree was scrolled.
  await page.getByTestId('layer-list-viewport').evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await field(page).fill('r');
  await expect(count(page)).toHaveText('120 found');
  await expect(await row(page, 'r119')).toBeInViewport();

  // The text stays over a page change and runs on the new page.
  await field(page).fill('needle');
  await expect(count(page)).toHaveText('1 found');
  await page.getByTestId('add-page').click();
  await expect(field(page)).toHaveValue('needle');
  await expect(count(page)).toHaveText('No layers found');
});

test('V96-A04 rows do not move by a drag while searching, and F2 leaves the search', async ({
  page,
}) => {
  await open(page);
  await rectangles(page, ['item a', 'item b', 'item c']);
  await select(page, []);
  await field(page).fill('item');
  await expect(count(page)).toHaveText('3 found');
  const before = await read(page);
  await dragRow(page, 'item a', 'item c');
  let after = await read(page);
  expect(after.orders.page).toEqual(['item a', 'item b', 'item c']);
  expect(after.undo).toBe(before.undo);
  // The same drag moves the row once the search is over.
  await field(page).fill('');
  await select(page, []);
  await dragRow(page, 'item a', 'item c');
  after = await read(page);
  expect(after.orders.page).toEqual(['item b', 'item c', 'item a']);

  // The menu of a result: Rename opens its field among the results (V96-S4).
  await field(page).fill('item');
  await (await label(page, 'item b')).click({ button: 'right' });
  await menu(page).getByTestId('context-rename').click();
  await expect(page.getByRole('textbox', { name: 'layer name' })).toBeFocused();
  await page.keyboard.type('item bee');
  await page.keyboard.press('Enter');
  expect((await read(page)).orders.page).toEqual(['item bee', 'item c', 'item a']);
  await expect(count(page)).toHaveText('3 found');
  // A name left empty stays open when the focus leaves it; a change of the search text closes
  // it, so it cannot take the focus back when its row returns.
  await (await label(page, 'item c')).dblclick();
  const nameField = page.getByRole('textbox', { name: 'layer name' });
  await expect(nameField).toBeFocused();
  await page.keyboard.press('Delete');
  await field(page).click();
  await expect(nameField).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.type('x');
  await expect(nameField).toHaveCount(0);
  await page.keyboard.press('Backspace');
  await expect(field(page)).toBeFocused();
  await expect(nameField).toHaveCount(0);
  expect((await read(page)).orders.page).toEqual(['item bee', 'item c', 'item a']);

  await group(page, ['item bee'], 'G');
  await field(page).fill('item c');
  await select(page, ['item bee']);
  await canvas(page).focus();
  await page.keyboard.press('F2');
  const name = page.getByRole('textbox', { name: 'layer name' });
  await expect(name).toBeFocused();
  await expect(field(page)).toHaveValue('');
  await page.keyboard.type('renamed');
  await page.keyboard.press('Enter');
  expect((await read(page)).orders.G).toEqual(['renamed']);
});

test('V96-A05 a right click selects the row, or keeps a selection it is part of', async ({
  page,
}) => {
  const errors = await open(page);
  await rectangles(page, ['a', 'b', 'c']);
  await select(page, ['a']);
  await (await label(page, 'b')).click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  expect((await read(page)).selection).toEqual(['b']);
  await expect(menu(page).getByRole('menuitem').first()).toBeFocused();
  await expect(menu(page).getByTestId('context-paste')).toHaveCount(0);
  await expect(menu(page).getByTestId('context-rename')).toContainText('F2');
  if (process.env.V96_SHOTS !== undefined) {
    await page.screenshot({ path: `${process.env.V96_SHOTS}/row-menu.png` });
  }
  // Escape gives the focus back to the row.
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(await label(page, 'b')).toBeFocused();

  await select(page, ['a', 'c']);
  await (await label(page, 'c')).click({ button: 'right' });
  expect((await read(page)).selection).toEqual(['a', 'c']);
  await expect(menu(page).getByTestId('context-rename')).toBeDisabled();
  // A press outside closes it.
  await page.locator('.vs-topbar').click({ position: { x: 4, y: 4 } });
  await expect(menu(page)).toHaveCount(0);

  // The menu key on a row that is not selected acts on that row.
  await select(page, ['a']);
  await (await label(page, 'b')).focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu(page)).toBeVisible();
  expect((await read(page)).selection).toEqual(['b']);
  const rowBox = (await (await row(page, 'b')).boundingBox())!;
  const menuBox = (await menu(page).boundingBox())!;
  // At the row's name, and below the row where the window has the room (it is moved up here).
  expect(Math.abs(menuBox.x - (rowBox.x + 16))).toBeLessThan(2);
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  // Tab closes it too, with the focus on the row.
  await page.keyboard.press('Tab');
  await expect(menu(page)).toHaveCount(0);
  await expect(await label(page, 'b')).toBeFocused();
  expect(errors).toEqual([]);
});

test('V96-A05 Rename, Delete and Group from the menu', async ({ page }) => {
  await open(page);
  await rectangles(page, ['a', 'b', 'c', 'd']);
  await select(page, []);
  await (await label(page, 'b')).click({ button: 'right' });
  await menu(page).getByTestId('context-rename').click();
  const name = page.getByRole('textbox', { name: 'layer name' });
  await expect(name).toBeFocused();
  // A right click in the open field is the browser's: no menu of ours.
  await name.click({ button: 'right' });
  await expect(menu(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await (await label(page, 'b')).click({ button: 'right' });
  await menu(page).getByTestId('context-rename').click();
  await page.keyboard.type('bee');
  await page.keyboard.press('Enter');
  expect((await read(page)).orders.page).toEqual(['a', 'bee', 'c', 'd']);

  // Delete of two layers is one step, and the canvas has the focus for the next shortcut.
  await select(page, ['a', 'c']);
  const before = await read(page);
  await (await label(page, 'a')).click({ button: 'right' });
  await menu(page).getByTestId('context-delete').click();
  let after = await read(page);
  expect(after.orders.page).toEqual(['bee', 'd']);
  expect(after.undo).toBe(before.undo + 1);
  await expect(canvas(page)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  expect((await read(page)).orders.page).toEqual(['a', 'bee', 'c', 'd']);

  // Group picked with the keyboard: the focus is on the new group's row.
  await select(page, ['a', 'bee']);
  await (await label(page, 'a')).click({ button: 'right' });
  await menu(page).getByTestId('context-group').focus();
  await page.keyboard.press('Enter');
  await expect(menu(page)).toHaveCount(0);
  after = await read(page);
  expect(after.selection).toEqual(['Group']);
  await expect(await label(page, 'Group')).toBeFocused();

  // A refused pick shows in the tree: layers of two containers cannot be grouped.
  await page.getByTestId(`layer-toggle-${after.ids.Group!}`).click();
  await select(page, ['a', 'd']);
  await (await label(page, 'd')).click({ button: 'right' });
  await menu(page).getByTestId('context-group').click();
  await expect(page.getByTestId('layers-refusal')).not.toHaveText('');
});

test('V96-A05 the menu stays in the window, and the canvas menu still works', async ({ page }) => {
  await open(page);
  await rectangles(
    page,
    Array.from({ length: 60 }, (_, index) => `r${index}`),
  );
  const viewport = page.getByTestId('layer-list-viewport');
  await viewport.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const last = await label(page, 'r0');
  await expect(last).toBeInViewport();
  await last.click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  const box = (await menu(page).boundingBox())!;
  const size = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  // Since V-104 the menu has more items than a 900 px window holds, so it fills the window and
  // scrolls; the End key brings the last item into view, as for a user.
  await page.keyboard.press('End');
  await expect(menu(page).getByTestId('context-zoom-selection')).toBeFocused();
  await expect(menu(page).getByTestId('context-zoom-selection')).toBeInViewport();

  // A right click on the canvas closes it and opens the canvas's own menu.
  const area = (await canvas(page).boundingBox())!;
  await page.mouse.click(area.x + area.width - 40, area.y + area.height - 40, { button: 'right' });
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByTestId('context-menu')).toBeVisible();
  await expect(page.getByTestId('context-menu').getByTestId('context-paste')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(canvas(page)).toBeFocused();
});
