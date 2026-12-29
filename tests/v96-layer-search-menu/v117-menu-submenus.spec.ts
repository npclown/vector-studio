import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Locator, type Page } from '@playwright/test';

// V-117 contract (docs/plans/viz-v117-menu-submenus-contract.md), V117-A03 and A04, and V118-A02: the submenus
// of the layer row menu and the canvas menu on the next-host studio page, in a window 720 px
// high, with the real mouse and keyboard. Runs in playwright.v96-layer-search-menu.config.ts.

test.use({ viewport: { width: 1280, height: 720 } });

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

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

const state = (page: Page) =>
  page.evaluate(() => {
    const snapshot = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    const children = snapshot.document.pages.find(
      (entry) => entry.id === snapshot.activePage,
    )!.children;
    return { order: [...children], selection: [...snapshot.selection] };
  });

/** Three stroked squares, back first; the stroke gives the menu its Path submenu. */
async function squares(page: Page): Promise<readonly string[]> {
  const ids: string[] = [];
  for (const at of [0, 1, 2]) {
    const [id] = await ok(page, {
      type: 'createRectangle',
      name: `s${at}`,
      frame: { x: 40 + at * 120, y: 40, width: 80, height: 80 },
    });
    await ok(page, {
      type: 'setStyle',
      ids: [id!],
      style: { stroke: { color: { r: 0, g: 0, b: 0, a: 1 }, width: 4 } },
    });
    ids.push(id!);
  }
  return ids;
}

const rowMenu = (page: Page) => page.getByTestId('layer-context-menu');
const canvas = (page: Page) => page.locator('.vs-canvas canvas');

/** The menu lies inside the window and does not scroll. */
async function fits(page: Page, menu: Locator) {
  const box = (await menu.boundingBox())!;
  const size = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
  const scrolls = await menu.evaluate((element) => element.scrollHeight > element.clientHeight);
  expect(scrolls).toBe(false);
}

test('V117-A03 the layer menu fits a 720 px window and its submenus work by pointer', async ({
  page,
}) => {
  const errors = await open(page);
  const [back, middle] = await squares(page);
  await ok(page, { type: 'setSelection', ids: [] });
  await page.getByTestId(`layer-name-${middle!}`).click({ button: 'right' });
  const menu = rowMenu(page);
  await expect(menu).toBeVisible();
  await fits(page, menu);
  await expect(menu.getByTestId('context-zoom-selection')).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('layer-menu.png') });

  // The five submenu items, and none of their items in the menu itself.
  for (const id of ['copy-paste-as', 'select-same', 'arrange', 'path', 'component']) {
    await expect(menu.getByTestId(`context-sub-${id}`)).toHaveAttribute('aria-haspopup', 'menu');
  }
  await expect(menu.getByRole('menuitem')).toHaveCount(18);
  await expect(page.getByTestId('context-front')).toHaveCount(0);

  // The pointer over an item opens its submenu beside it, without taking the focus.
  const arrange = menu.getByTestId('context-sub-arrange');
  await arrange.hover();
  const submenu = page.getByTestId('context-sub-arrange-menu');
  await expect(submenu).toBeVisible();
  await expect(arrange).toHaveAttribute('aria-expanded', 'true');
  await fits(page, submenu);
  const menuBox = (await menu.boundingBox())!;
  const subBox = (await submenu.boundingBox())!;
  // To the right of the menu, at its item's height, and the focus has not moved.
  expect(Math.abs(subBox.x - (menuBox.x + menuBox.width))).toBeLessThanOrEqual(1);
  expect(Math.abs(subBox.y - (await arrange.boundingBox())!.y)).toBeLessThanOrEqual(1);
  await expect(menu.getByTestId('context-copy')).toBeFocused();
  await expect(submenu.getByRole('menuitem')).toHaveText([
    /^Bring to front/u,
    /^Bring forward/u,
    /^Send backward/u,
    /^Send to back/u,
    /^Flip horizontal/u,
    /^Flip vertical/u,
    /^Rotate 90° right/u,
    /^Rotate 90° left/u,
  ]);
  await page.screenshot({ path: test.info().outputPath('layer-submenu.png') });

  // Another item of the menu closes it; another submenu item replaces it.
  await menu.getByTestId('context-duplicate').hover();
  await expect(submenu).toHaveCount(0);
  await menu.getByTestId('context-sub-path').hover();
  await expect(page.getByTestId('context-sub-path-menu')).toBeVisible();
  await arrange.hover();
  await expect(page.getByTestId('context-sub-path-menu')).toHaveCount(0);

  // A disabled item closes it as well ("Ungroup" for a rectangle).
  await menu.getByTestId('context-ungroup').hover();
  await expect(submenu).toHaveCount(0);

  // The focus is never lost with a submenu: pressed open, the focus is in it; the pointer over
  // a plain item brings the focus to that item, and over another submenu item to that one.
  await arrange.click();
  await expect(submenu.getByTestId('context-front')).toBeFocused();
  await menu.getByTestId('context-duplicate').hover();
  await expect(submenu).toHaveCount(0);
  await expect(menu.getByTestId('context-duplicate')).toBeFocused();
  await arrange.click();
  await expect(submenu.getByTestId('context-front')).toBeFocused();
  await menu.getByTestId('context-sub-path').hover();
  await expect(menu.getByTestId('context-sub-path')).toBeFocused();
  await expect(page.getByTestId('context-sub-path-menu')).toBeVisible();
  await arrange.click();
  await menu.getByTestId('context-ungroup').hover();
  await expect(arrange).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByTestId('context-sub-path')).toBeFocused();
  await arrange.hover();

  // A press on a disabled item, in the menu or a submenu, leaves the focus where it was.
  await menu.getByTestId('context-sub-copy-paste-as').click();
  const copyAs = page.getByTestId('context-sub-copy-paste-as-menu');
  await expect(copyAs.getByTestId('context-copy-as-png')).toBeFocused();
  await copyAs.getByTestId('context-paste-style').click({ force: true });
  await expect(copyAs.getByTestId('context-copy-as-png')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await menu.getByTestId('context-ungroup').click({ force: true });
  await expect(menu.getByTestId('context-sub-copy-paste-as')).toBeFocused();

  // A document change that leaves an open submenu without an item to pick closes it, and the
  // focus returns to the menu: without its stroke the layer has nothing for "Path".
  await menu.getByTestId('context-sub-path').click();
  await expect(page.getByTestId('context-outline-stroke')).toBeFocused();
  await ok(page, { type: 'setStyle', ids: [middle!], style: { stroke: null } });
  await expect(page.getByTestId('context-sub-path-menu')).toHaveCount(0);
  await expect(menu.getByTestId('context-sub-path')).toHaveCount(0);
  await expect(menu.getByTestId('context-copy')).toBeFocused();
  await ok(page, {
    type: 'setStyle',
    ids: [middle!],
    style: { stroke: { color: { r: 0, g: 0, b: 0, a: 1 }, width: 4 } },
  });
  await arrange.hover();

  // A pick in the submenu runs the item and closes both.
  await submenu.getByTestId('context-back').click();
  await expect(menu).toHaveCount(0);
  await expect(submenu).toHaveCount(0);
  expect((await state(page)).order.slice(0, 2)).toEqual([middle, back]);
  await expect(canvas(page)).toBeFocused();

  // A press outside closes both, also with a submenu open.
  await page.getByTestId(`layer-name-${middle!}`).click({ button: 'right' });
  await rowMenu(page).getByTestId('context-sub-component').click();
  await expect(page.getByTestId('context-sub-component-menu')).toBeVisible();
  const area = (await canvas(page).boundingBox())!;
  await page.mouse.click(area.x + area.width - 30, area.y + area.height - 30);
  await expect(rowMenu(page)).toHaveCount(0);
  await expect(page.getByTestId('context-sub-component-menu')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('V118-A02 a pointer on its way to a submenu keeps it open', async ({ page }) => {
  const errors = await open(page);
  const [, middle] = await squares(page);
  await ok(page, { type: 'setSelection', ids: [] });
  await page.getByTestId(`layer-name-${middle!}`).click({ button: 'right' });
  const menu = rowMenu(page);
  const arrange = menu.getByTestId('context-sub-arrange');
  const submenu = page.getByTestId('context-sub-arrange-menu');
  const centre = async (target: Locator) => {
    const box = (await target.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const from = await centre(arrange);

  // Diagonally from the item to the submenu's last item, across the items below it: the submenu
  // never closes on the way, no other opens, and the item under the pointer can be picked.
  await page.mouse.move(from.x, from.y);
  await page.mouse.move(from.x + 4, from.y, { steps: 2 });
  await expect(submenu).toBeVisible();
  const last = await centre(submenu.getByTestId('context-flip-vertical'));
  const menuBox = (await menu.boundingBox())!;
  // The way crosses another item of the menu shortly before it reaches the submenu.
  const edge = menuBox.x + menuBox.width - 6;
  const part = (edge - from.x) / (last.x - from.x);
  const over = { x: edge, y: from.y + (last.y - from.y) * part };
  const under = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('[role="menuitem"]')?.textContent,
    over,
  );
  expect(under).toBeDefined();
  expect(under).not.toContain('Arrange');
  // Every removal of the submenu and every other submenu is noted while the pointer moves.
  await page.evaluate(() => {
    const seen = { closed: false, other: false };
    (window as unknown as { __v118: typeof seen }).__v118 = seen;
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="context-sub-arrange-menu"]') === null) {
        seen.closed = true;
      }
      if (document.querySelector('[data-testid="context-sub-path-menu"]') !== null) {
        seen.other = true;
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  // The pointer moves in 16 steps. A step that the page takes 200 ms or more to handle (a slow
  // software renderer) is a rest of the pointer by the page's clock, after which the item under
  // it rightly gets its turn (P1's wait is 300 ms): such a pass tells nothing and is made again.
  const start = { x: from.x + 4, y: from.y };
  let told = false;
  for (let pass = 0; pass < 5 && !told; pass += 1) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.move(start.x, start.y, { steps: 2 });
    await expect(submenu).toBeVisible();
    await page.evaluate(() => {
      const seen = (window as unknown as { __v118: { closed: boolean; other: boolean } }).__v118;
      seen.closed = false;
      seen.other = false;
    });
    let slowest = 0;
    for (let step = 1; step <= 16; step += 1) {
      const began = Date.now();
      await page.mouse.move(
        start.x + ((last.x - start.x) * step) / 16,
        start.y + ((last.y - start.y) * step) / 16,
      );
      slowest = Math.max(slowest, Date.now() - began);
    }
    if (slowest >= 200) continue;
    told = true;
    expect(await page.evaluate(() => (window as unknown as { __v118: object }).__v118)).toEqual({
      closed: false,
      other: false,
    });
  }
  expect(told, 'no pass with every step under 200 ms').toBe(true);
  await expect(submenu).toBeVisible();
  await expect(arrange).toHaveAttribute('aria-expanded', 'true');

  // A pointer that stops on another item on the way gives that item its turn after a moment.
  await page.mouse.move(from.x, from.y, { steps: 4 });
  await expect(submenu).toBeVisible();
  await page.mouse.move(over.x, over.y, { steps: 12 });
  await expect(submenu).toHaveCount(0, { timeout: 3000 });

  // A pointer that moves away from the submenu's side closes it at once, without the wait:
  // straight down and a little to the left. A pass slower than the wait could not tell the two
  // apart, so only a pass handled in under 200 ms is judged.
  const group = await centre(menu.getByTestId('context-group'));
  let judged = false;
  for (let pass = 0; pass < 5 && !judged; pass += 1) {
    await page.mouse.move(from.x, from.y, { steps: 4 });
    await expect(submenu).toBeVisible();
    const began = Date.now();
    await page.mouse.move(from.x - 20, group.y, { steps: 3 });
    const stillOpen = await page.evaluate(
      () => document.querySelector('[data-testid="context-sub-arrange-menu"]') !== null,
    );
    if (Date.now() - began >= 200) continue;
    judged = true;
    expect(stillOpen).toBe(false);
  }
  expect(judged, 'no pass under 200 ms').toBe(true);

  // A turn given by the wait opens the waiting item's submenu, and the way from that item to
  // its submenu is kept open in the same manner: from "Select same" toward its submenu, rest on
  // "Arrange" until it opens, then on toward the new submenu across "Path".
  // "Path" may open its own submenu 300 ms after the pointer's last move over it, so only a pass
  // that is read within 200 ms of that is judged.
  const same = menu.getByTestId('context-sub-select-same');
  const sameAt = await centre(same);
  const path = await centre(menu.getByTestId('context-sub-path'));
  const rest = { x: sameAt.x + 40, y: from.y - 6 };
  const openMenus = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.vs-submenu')].map((entry) =>
        entry.getAttribute('data-testid'),
      ),
    );
  let kept = false;
  for (let pass = 0; pass < 5 && !kept; pass += 1) {
    await page.mouse.move(sameAt.x - 30, sameAt.y, { steps: 3 });
    await page.mouse.move(sameAt.x - 26, sameAt.y);
    await expect(page.getByTestId('context-sub-select-same-menu')).toBeVisible();
    await page.mouse.move(rest.x, rest.y, { steps: 6 });
    await expect(submenu).toBeVisible({ timeout: 3000 });
    const began = Date.now();
    await page.mouse.move(rest.x + 30, path.y - 4, { steps: 2 });
    const shown = await openMenus();
    if (Date.now() - began >= 200) continue;
    kept = true;
    expect(shown).toEqual(['context-sub-arrange-menu']);
  }
  expect(kept, 'no pass under 200 ms').toBe(true);

  // A pointer that leaves the menu while an item waits opens nothing: the submenu closes. In a
  // pass that takes 200 ms or more to leave, "Path" may have had its turn first, and a submenu
  // that is open stays open when the pointer leaves the menu (it is not in V117-S2's list).
  const area = (await canvas(page).boundingBox())!;
  let left = false;
  for (let pass = 0; pass < 5 && !left; pass += 1) {
    await page.mouse.move(from.x, from.y, { steps: 4 });
    await page.mouse.move(from.x + 4, from.y);
    await expect(submenu).toBeVisible();
    const began = Date.now();
    await page.mouse.move(from.x + 30, path.y, { steps: 3 });
    await page.mouse.move(area.x + area.width - 40, area.y + area.height - 40);
    if (Date.now() - began >= 200) continue;
    left = true;
    await expect(submenu).toHaveCount(0, { timeout: 3000 });
    expect(await openMenus()).toEqual([]);
  }
  expect(left, 'no pass under 200 ms').toBe(true);
  await expect(menu).toBeVisible();
  expect(errors).toEqual([]);
});

test('V117-A04 the submenus work by keyboard, in the layer menu and the canvas menu', async ({
  page,
}) => {
  const errors = await open(page);
  const [back, middle, front] = await squares(page);
  await ok(page, { type: 'setSelection', ids: [] });
  await page.getByTestId(`layer-name-${front!}`).click({ button: 'right' });
  const menu = rowMenu(page);
  await expect(menu.getByTestId('context-copy')).toBeFocused();

  // ArrowRight on a submenu item opens it and moves to its first enabled item.
  const arrange = menu.getByTestId('context-sub-arrange');
  await arrange.focus();
  await page.keyboard.press('ArrowRight');
  const submenu = page.getByTestId('context-sub-arrange-menu');
  await expect(submenu.getByTestId('context-front')).toBeFocused();
  await page.keyboard.press('End');
  await expect(submenu.getByTestId('context-flip-vertical')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(submenu.getByTestId('context-front')).toBeFocused();

  // ArrowLeft and Escape close the submenu only and return to its item.
  await page.keyboard.press('ArrowLeft');
  await expect(submenu).toHaveCount(0);
  await expect(arrange).toBeFocused();
  await expect(arrange).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(submenu.getByTestId('context-front')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(submenu).toHaveCount(0);
  await expect(menu).toBeVisible();
  await expect(arrange).toBeFocused();

  // ArrowRight on a plain item does nothing; Enter on a submenu's item picks it.
  await menu.getByTestId('context-duplicate').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.vs-submenu')).toHaveCount(0);
  await expect(menu.getByTestId('context-duplicate')).toBeFocused();
  await arrange.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(submenu.getByTestId('context-backward')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  expect((await state(page)).order).toEqual([back, front, middle]);

  // A held Enter opens the submenu and picks nothing in it.
  await page.getByTestId(`layer-name-${front!}`).click({ button: 'right' });
  await rowMenu(page).getByTestId('context-sub-component').focus();
  const before = await state(page);
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(page.getByTestId('context-sub-component-menu')).toBeVisible();
  await expect(rowMenu(page)).toBeVisible();
  expect(await state(page)).toEqual(before);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(rowMenu(page)).toHaveCount(0);

  // Tab in a submenu closes the whole menu.
  await page.getByTestId(`layer-name-${front!}`).click({ button: 'right' });
  await rowMenu(page).getByTestId('context-sub-arrange').focus();
  await page.keyboard.press('ArrowRight');
  await expect(submenu).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(rowMenu(page)).toHaveCount(0);
  await expect(submenu).toHaveCount(0);

  // The canvas menu has the same submenus and fits.
  await ok(page, { type: 'setSelection', ids: [back!] });
  await ok(page, { type: 'zoomTo', target: 'selection' });
  const area = (await canvas(page).boundingBox())!;
  await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2, { button: 'right' });
  const canvasMenu = page.getByTestId('context-menu');
  await expect(canvasMenu).toBeVisible();
  await fits(page, canvasMenu);
  await expect(canvasMenu.getByTestId('context-zoom-selection')).toBeInViewport();
  await canvasMenu.getByTestId('context-sub-copy-paste-as').focus();
  await page.keyboard.press('ArrowRight');
  const copyAs = page.getByTestId('context-sub-copy-paste-as-menu');
  await expect(copyAs.getByTestId('context-copy-as-png')).toBeFocused();
  await expect(copyAs.getByRole('menuitem')).toHaveCount(4);
  await fits(page, copyAs);
  await expect(canvasMenu.getByTestId('context-sub-copy-paste-as')).toHaveAttribute(
    'aria-controls',
    (await copyAs.getAttribute('id'))!,
  );
  await page.screenshot({ path: test.info().outputPath('canvas-submenu.png') });
  // A key in the submenu does not reach the canvas: the layer is still there after Delete.
  await page.keyboard.press('Delete');
  expect((await state(page)).order).toContain(back);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');
  await expect(canvasMenu).toHaveCount(0);
  await expect(canvas(page)).toBeFocused();

  // Near the canvas's right edge the menu stands left of the press and its submenu left of it;
  // near the left edge the submenu stands to the right.
  for (const side of ['right', 'left'] as const) {
    // Inside the zoomed layer, which spans the canvas from about a tenth to 87 % of its width.
    const x = area.x + area.width * (side === 'right' ? 0.84 : 0.14);
    await page.mouse.click(x, area.y + area.height / 2, { button: 'right' });
    await expect(canvasMenu).toBeVisible();
    expect((await state(page)).selection).toEqual([back]);
    await canvasMenu.getByTestId('context-sub-arrange').hover();
    const sub = page.getByTestId('context-sub-arrange-menu');
    await expect(sub).toBeVisible();
    const menuBox = (await canvasMenu.boundingBox())!;
    const subBox = (await sub.boundingBox())!;
    const gap =
      side === 'right'
        ? subBox.x + subBox.width - menuBox.x
        : subBox.x - (menuBox.x + menuBox.width);
    expect(Math.abs(gap), side).toBeLessThanOrEqual(1);
    await fits(page, sub);
    await page.keyboard.press('Escape');
    await expect(canvasMenu).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
