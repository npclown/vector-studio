import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Locator, type Page } from '@playwright/test';

// V-97 contract (docs/plans/viz-v97-page-reorder-contract.md), V97-A3 to A7: reordering pages in
// the page list with the real mouse and with keys, in the studio (a column) and the M8 layout (a
// row). Runs in playwright.v97-page-reorder.config.ts. V97_SCREENSHOTS names a folder for the
// pictures of a running drag.

type Hook = Readonly<{ editor: Editor }>;
type Layout = 'studio' | 'row';
type Point = Readonly<{ x: number; y: number }>;

const shots = process.env.V97_SCREENSHOTS;

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** Opens the page with `count` pages named `1`, `2` and so on, the first active. */
async function open(page: Page, layout: Layout, count = 3): Promise<void> {
  await page.goto(layout === 'studio' ? '/?test=1&layout=studio' : '/?test=1');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('pages')).toBeVisible();
  const first = await page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().activePage,
  );
  await ok(page, { type: 'renamePage', id: first, name: '1' });
  for (let at = 2; at <= count; at += 1) await ok(page, { type: 'addPage', name: String(at) });
}

/** The page names in order, the active page's name, the undo depth and the node count. */
const read = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, activePage, history } = editor.getSnapshot();
    return {
      order: document.pages.map((entry) => entry.name).join(' '),
      active: document.pages.find((entry) => entry.id === activePage)!.name,
      undo: history.undoDepth,
      nodes: Object.keys(document.nodes).length,
    };
  });

const row = (page: Page, name: string) =>
  page.getByTestId('pages').getByRole('button', { name, exact: true });
const dragged = (page: Page) => page.locator('[data-page-dragged]');
const mark = (page: Page) => page.locator('[data-page-drop]');

const idOf = (page: Page, name: string) =>
  page.evaluate((wanted: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.getSnapshot().document.pages.find((entry) => entry.name === wanted)!.id;
  }, name);

async function activate(page: Page, name: string): Promise<void> {
  await ok(page, { type: 'setActivePage', id: await idOf(page, name) });
}

async function centre(target: Locator): Promise<Point> {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The point just inside the leading (0) or trailing (1) edge of a row along the list. */
async function edge(target: Locator, layout: Layout, end: 0 | 1): Promise<Point> {
  const box = (await target.boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  return layout === 'studio'
    ? { x: middle.x, y: end === 0 ? box.y + 2 : box.y + box.height - 2 }
    : { x: end === 0 ? box.x + 2 : box.x + box.width - 2, y: middle.y };
}

/** Presses on the named row and moves to `to`, without releasing. */
async function drag(page: Page, name: string, to: Point): Promise<void> {
  const from = await centre(row(page, name));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
}

const shadow = (target: Locator) =>
  target.evaluate((element) => getComputedStyle(element).boxShadow);

test('V97-A3 drags a page up the studio list: one step, the same active page, marks', async ({
  page,
}) => {
  await open(page, 'studio');
  await activate(page, '3');
  const before = await read(page);
  const group = page.getByRole('group', { name: 'pages' });
  const size = await page.getByTestId('pages').boundingBox();

  await drag(page, '3', await edge(row(page, '1'), 'studio', 0));
  await expect(dragged(page)).toHaveCount(1);
  await expect(row(page, '3')).toHaveAttribute('data-page-dragged', '');
  await expect(row(page, '3')).toHaveCSS('opacity', '0.5');
  await expect(mark(page)).toHaveCount(1);
  await expect(row(page, '1')).toHaveAttribute('data-page-drop', 'before');
  expect(await shadow(row(page, '1'))).toMatch(/ 0px 2px 0px 0px inset$/u);
  expect(await page.getByTestId('pages').boundingBox()).toEqual(size);
  expect(await page.evaluate(() => getSelection()?.isCollapsed ?? true)).toBe(true);
  expect((await read(page)).order).toBe('1 2 3');
  if (shots !== undefined) await group.screenshot({ path: `${shots}/drag-column.png` });

  await page.mouse.up();
  await expect(dragged(page)).toHaveCount(0);
  await expect(mark(page)).toHaveCount(0);
  expect(await read(page)).toEqual({ ...before, order: '3 1 2', undo: before.undo + 1 });
  await expect(row(page, '3')).toHaveAttribute('aria-pressed', 'true');

  await ok(page, { type: 'undo' });
  expect(await read(page)).toEqual(before);
});

test('V97-A4 drags a page along the row list past the last', async ({ page }) => {
  await open(page, 'row');
  const before = await read(page);
  const group = page.getByRole('group', { name: 'pages' });

  const last = await edge(row(page, '3'), 'row', 1);
  const past = { x: last.x + 12, y: last.y };
  await drag(page, '1', past);
  await expect(row(page, '3')).toHaveAttribute('data-page-drop', 'after');
  expect(await shadow(row(page, '3'))).toMatch(/ -2px 0px 0px 0px inset$/u);
  if (shots !== undefined) await group.screenshot({ path: `${shots}/drag-row.png` });
  // Between two rows the mark is on the leading edge of the later one.
  const lead = await edge(row(page, '3'), 'row', 0);
  await page.mouse.move(lead.x, lead.y);
  await expect(row(page, '3')).toHaveAttribute('data-page-drop', 'before');
  expect(await shadow(row(page, '3'))).toMatch(/ 2px 0px 0px 0px inset$/u);
  await page.mouse.move(past.x, past.y);
  await expect(row(page, '3')).toHaveAttribute('data-page-drop', 'after');

  await page.mouse.up();
  await expect(mark(page)).toHaveCount(0);
  expect(await read(page)).toEqual({ ...before, order: '2 3 1', undo: before.undo + 1 });
  await expect(row(page, '1')).toHaveAttribute('aria-pressed', 'true');
});

for (const layout of ['studio', 'row'] as const) {
  test(`V97-A5 a drag without a target changes nothing (${layout})`, async ({ page }) => {
    await open(page, layout);
    const before = await read(page);
    const unchanged = async () => {
      await page.mouse.up();
      await expect(dragged(page)).toHaveCount(0);
      await expect(mark(page)).toHaveCount(0);
      expect(await read(page)).toEqual(before);
    };

    // Escape, with the button still held: the release clicks nothing.
    await drag(page, '3', await edge(row(page, '1'), layout, 0));
    await expect(mark(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dragged(page)).toHaveCount(0);
    await unchanged();

    // A release beside the dragged page: the nearest gap is its own.
    await drag(page, '3', await edge(row(page, '3'), layout, 0));
    await expect(dragged(page)).toHaveCount(1);
    await expect(mark(page)).toHaveCount(0);
    await unchanged();
    await drag(page, '2', await edge(row(page, '3'), layout, 0));
    await expect(dragged(page)).toHaveCount(1);
    await expect(mark(page)).toHaveCount(0);
    await unchanged();

    // A release far outside the list.
    await drag(page, '3', await edge(row(page, '1'), layout, 0));
    await expect(mark(page)).toHaveCount(1);
    await page.mouse.move(700, 500, { steps: 3 });
    await expect(dragged(page)).toHaveCount(1);
    await expect(mark(page)).toHaveCount(0);
    await unchanged();

    // The next click counts as a first one, even as the second of a series (V97-D3).
    const at = await centre(row(page, '3'));
    await page.mouse.move(at.x, at.y);
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    await expect(row(page, '3')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('textbox', { name: 'page name' })).toHaveCount(0);
    expect((await read(page)).active).toBe('3');

    await page.waitForTimeout(600);
    await row(page, '2').dblclick();
    await expect(page.getByRole('textbox', { name: 'page name' })).toBeFocused();
    await page.keyboard.press('Escape');
    expect((await read(page)).order).toBe('1 2 3');

    // A drag does not change what a later double-click on a page action does (V58-P2): one page
    // is added, and the row that comes under the pointer takes none of the clicks.
    await drag(page, '3', await edge(row(page, '1'), layout, 0));
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(600);
    await activate(page, '1');
    const add = await centre(page.getByTestId('add-page'));
    await page.mouse.move(add.x, add.y);
    for (const clickCount of [1, 2]) {
      await page.mouse.down({ clickCount });
      await page.mouse.up({ clickCount });
      await page.waitForTimeout(60);
    }
    const after = await read(page);
    expect(after.order).toBe('1 2 3 Page 4');
    expect(after.active).toBe('Page 4');
    await expect(page.getByRole('textbox', { name: 'page name' })).toHaveCount(0);
  });

  test(`V97-A6 Alt with an arrow moves the focused page (${layout})`, async ({ page }) => {
    await open(page, layout);
    const start = await read(page);
    const focusedName = () => page.evaluate(() => document.activeElement?.textContent);
    await row(page, '2').focus();

    await page.keyboard.press('Alt+ArrowUp');
    expect(await read(page)).toEqual({ ...start, order: '2 1 3', undo: start.undo + 1 });
    expect(await focusedName()).toBe('2');
    await page.keyboard.press('Alt+ArrowUp');
    expect(await read(page)).toEqual({ ...start, order: '2 1 3', undo: start.undo + 1 });

    await page.keyboard.press('Alt+ArrowDown');
    expect((await read(page)).order).toBe('1 2 3');
    await page.keyboard.press('Alt+ArrowDown');
    expect(await read(page)).toEqual({ ...start, order: '1 3 2', undo: start.undo + 3 });
    expect(await focusedName()).toBe('2');

    // With a second modifier, or without Alt, nothing moves.
    await page.keyboard.press('Control+Alt+ArrowUp');
    await page.keyboard.press('Alt+Shift+ArrowUp');
    await page.keyboard.press('ArrowUp');
    expect(await read(page)).toEqual({ ...start, order: '1 3 2', undo: start.undo + 3 });

    // The key's default action is prevented in the middle and at both ends, so Alt+ArrowLeft and
    // Alt+ArrowRight never reach the browser's back and forward; other keys are left alone.
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { v97Keys: string[] }).v97Keys = seen;
      window.addEventListener('keydown', (event) => {
        if (event.key.startsWith('Arrow')) seen.push(`${event.key} ${event.defaultPrevented}`);
      });
    });
    await page.keyboard.press('Alt+ArrowRight');
    await page.keyboard.press('Alt+ArrowLeft');
    expect((await read(page)).order).toBe('1 2 3');
    await page.keyboard.press('Alt+ArrowLeft');
    await page.keyboard.press('Alt+ArrowLeft');
    expect((await read(page)).order).toBe('2 1 3');
    await page.keyboard.press('Control+Alt+ArrowLeft');
    expect(await focusedName()).toBe('2');
    const keys = await page.evaluate(() => (window as unknown as { v97Keys: string[] }).v97Keys);
    expect(keys).toEqual([
      'ArrowRight true',
      'ArrowLeft true',
      'ArrowLeft true',
      'ArrowLeft true',
      'ArrowLeft false',
    ]);
  });
}

test('V97-A7 presses that start no drag', async ({ page }) => {
  await open(page, 'studio');
  const before = await read(page);
  const top = await edge(row(page, '1'), 'studio', 0);

  // Under 4 px the press stays a click.
  const at = await centre(row(page, '3'));
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 2, at.y + 2);
  await expect(dragged(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(row(page, '3')).toHaveAttribute('aria-pressed', 'true');
  await activate(page, '1');

  // With a modifier.
  await page.keyboard.down('Shift');
  await drag(page, '3', top);
  await expect(dragged(page)).toHaveCount(0);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect((await read(page)).order).toBe('1 2 3');

  // The secondary button and a touch pointer, as the events the hook reads.
  // The same events as a mouse's primary button do start one, so the two others test their guards.
  for (const press of [
    { pointerType: 'mouse', button: 0, buttons: 1, drags: 1 },
    { pointerType: 'mouse', button: 2, buttons: 1, drags: 0 },
    { pointerType: 'touch', button: 0, buttons: 1, drags: 0 },
  ]) {
    await row(page, '3').evaluate(
      (element, { press: init, to }) => {
        const box = element.getBoundingClientRect();
        const start = { clientX: box.left + 5, clientY: box.top + 5 };
        const shared = { ...init, pointerId: 7, bubbles: true, cancelable: true };
        element.dispatchEvent(new PointerEvent('pointerdown', { ...shared, ...start }));
        window.dispatchEvent(
          new PointerEvent('pointermove', { ...shared, clientX: to.x, clientY: to.y }),
        );
      },
      { press, to: top },
    );
    await expect(dragged(page), `${press.pointerType} ${press.button}`).toHaveCount(press.drags);
    await page.evaluate(() => {
      window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 7, bubbles: true }));
    });
    await expect(dragged(page)).toHaveCount(0);
  }
  await activate(page, '1');

  // On the rename textbox.
  await row(page, '3').dblclick();
  const field = page.getByRole('textbox', { name: 'page name' });
  await expect(field).toBeFocused();
  const inField = await centre(field);
  await page.mouse.move(inField.x, inField.y);
  await page.mouse.down();
  await page.mouse.move(top.x, top.y, { steps: 4 });
  await expect(dragged(page)).toHaveCount(0);
  await expect(mark(page)).toHaveCount(0);
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await activate(page, '1');
  expect(await read(page)).toEqual(before);
});

test('V97-A7 a drag ends without a command when the pointer or the page is lost', async ({
  page,
}) => {
  await open(page, 'studio');
  const [shape] = await ok(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 60, height: 40 },
  });
  await ok(page, { type: 'setSelection', ids: [shape!] });
  const before = await read(page);
  const start = async () => {
    await drag(page, '3', await edge(row(page, '1'), 'studio', 0));
    await expect(mark(page)).toHaveCount(1);
  };
  const ended = async () => {
    await expect(dragged(page)).toHaveCount(0);
    await expect(mark(page)).toHaveCount(0);
    await page.mouse.up();
  };

  // A key during the drag reaches nothing: Delete would remove the selected layer.
  await start();
  await page.keyboard.press('Delete');
  await expect(mark(page)).toHaveCount(1);
  expect((await read(page)).nodes).toBe(before.nodes);
  await page.keyboard.press('Escape');
  await ended();

  await start();
  await page.evaluate(() => {
    window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));
  });
  await ended();

  // The left button released while the right one stays down sends a move, not a `pointerup`.
  await start();
  await page.evaluate(() => {
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, buttons: 2 }));
  });
  await ended();
  expect(await read(page)).toEqual(before);

  // A page added during the drag: the mark fits the new list, and the drop lands at it.
  await start();
  await ok(page, { type: 'addPage', name: '4' });
  await expect(mark(page)).toHaveCount(1);
  await expect(row(page, '1')).toHaveAttribute('data-page-drop', 'before');
  await page.mouse.up();
  expect((await read(page)).order).toBe('3 1 2 4');

  // A page removed before the target while the pointer rests: the rows move up under it, the
  // mark is found again and the drop lands where it shows.
  await drag(page, '3', await edge(row(page, '4'), 'studio', 0));
  await expect(row(page, '4')).toHaveAttribute('data-page-drop', 'before');
  await ok(page, { type: 'removePage', id: await idOf(page, '1') });
  await expect(row(page, '4')).toHaveAttribute('data-page-drop', 'after');
  await page.mouse.up();
  expect((await read(page)).order).toBe('2 4 3');
  await ok(page, { type: 'undo' });
  await ok(page, { type: 'undo' });
  expect((await read(page)).order).toBe('3 1 2 4');

  // The dragged page removed during the drag.
  await drag(page, '4', await edge(row(page, '3'), 'studio', 0));
  await expect(mark(page)).toHaveCount(1);
  await ok(page, { type: 'removePage', id: await idOf(page, '4') });
  await ended();
  expect((await read(page)).order).toBe('3 1 2');
  // A click after it works as usual.
  await row(page, '2').click();
  await expect(row(page, '2')).toHaveAttribute('aria-pressed', 'true');
});

test('V97-A7 a release below the visible part of a long list moves nothing', async ({ page }) => {
  await open(page, 'studio', 40);
  const before = await read(page);
  const list = (await page.locator('.vs-pages').boundingBox())!;
  const nav = (await page.getByTestId('pages').boundingBox())!;
  // The list is longer than the part of it that shows.
  expect(nav.y + nav.height).toBeGreaterThan(list.y + list.height + 100);

  await drag(page, '1', await edge(row(page, '3'), 'studio', 1));
  await expect(mark(page)).toHaveCount(1);
  // Over the layer tree, where rows of the list lie under the panels below it.
  const tree = (await page.getByTestId('layers').boundingBox())!;
  const over = { x: tree.x + tree.width / 2, y: tree.y + tree.height / 2 };
  expect(over.y).toBeGreaterThan(list.y + list.height + 32);
  expect(over.y).toBeLessThan(nav.y + nav.height);
  await page.mouse.move(over.x, over.y, { steps: 3 });
  await expect(dragged(page)).toHaveCount(1);
  await expect(mark(page)).toHaveCount(0);
  await page.mouse.up();
  expect(await read(page)).toEqual(before);

  // The wheel scrolls the list during a drag, and the mark follows the rows under the pointer.
  const to = await edge(row(page, '3'), 'studio', 1);
  await drag(page, '1', to);
  await expect(row(page, '4')).toHaveAttribute('data-page-drop', 'before');
  await page.mouse.wheel(0, 60);
  await expect(row(page, '4')).not.toHaveAttribute('data-page-drop', 'before');
  await expect(mark(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await read(page)).toEqual(before);
});
