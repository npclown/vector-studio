import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-159 contract (docs/plans/viz-v159-reorder-component-properties-contract.md), V159-A4 to A7:
// the order of a component's properties by the real mouse and by keys, in the studio. Runs in
// playwright.v159-reorder-properties.config.ts. V159_SHOTS names a folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Point = Readonly<{ x: number; y: number }>;
const SHOTS = process.env.V159_SHOTS;

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}
const select = (page: Page, id: string) => ok(page, { type: 'setSelection', ids: [id] });

/** The names of the properties of component `id` in order, and the undo depth. */
const read = (page: Page, id: string) =>
  page.evaluate((wanted: string) => {
    const { document, history } = (
      window as unknown as { __p5Host: Hook }
    ).__p5Host.editor.getSnapshot();
    const node = document.nodes[wanted] as unknown as { properties?: { name: string }[] };
    return {
      order: (node.properties ?? []).map((entry) => entry.name).join(' '),
      undo: history.undoDepth,
    };
  }, id);

const panel = (page: Page) => page.getByTestId('property-panel');
const list = (page: Page) => panel(page).getByTestId('component-property-list');
const handle = (page: Page, name: string) =>
  panel(page).getByRole('button', { name: `Move component property ${name}`, exact: true });
const row = (page: Page, name: string) =>
  panel(page).getByRole('group', { name: `Component property ${name}`, exact: true });
const nameField = (page: Page, at: number) =>
  panel(page).getByLabel(`Component property ${at} name`, { exact: true });
const dragged = (page: Page) => page.locator('[data-property-dragged]');
const mark = (page: Page) => page.locator('[data-property-drop]');

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
}

/** The studio with a selected component of `count` properties A, B and so on. */
async function open(page: Page, count = 3): Promise<{ source: string; ids: readonly string[] }> {
  await page.goto('/?test=1&layout=studio&persist=1');
  await ready(page);
  const frame = { x: 0, y: 0, width: 120, height: 60 };
  const [box] = await ok(page, { type: 'createRectangle', frame });
  const [source] = await ok(page, { type: 'createSymbol', ids: [box!] });
  const ids: string[] = [];
  for (const name of ['A', 'B', 'C'].slice(0, count)) {
    const kind = name === 'C' ? 'instanceSwap' : name === 'B' ? 'text' : 'boolean';
    ids.push(...(await ok(page, { type: 'addComponentProperty', id: source!, name, kind })));
  }
  await select(page, source!);
  await expect(row(page, 'A')).toBeVisible();
  return { source: source!, ids };
}

async function centre(page: Page, name: string): Promise<Point> {
  await handle(page, name).scrollIntoViewIfNeeded();
  const box = (await handle(page, name).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
/** Just inside the top or the bottom edge of a row. */
async function edge(page: Page, name: string, end: 'top' | 'bottom'): Promise<Point> {
  const box = (await row(page, name).boundingBox())!;
  return { x: box.x + 20, y: end === 'top' ? box.y + 2 : box.y + box.height - 2 };
}
/** Presses the handle of `name` and moves to `to`, without a release. */
async function drag(page: Page, name: string, to: Point): Promise<void> {
  const from = await centre(page, name);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
}
const shadow = (page: Page, name: string) =>
  row(page, name).evaluate((element) => getComputedStyle(element).boxShadow);

test('V159-A4 a drag changes the order, and instances show it', async ({ page }) => {
  const { source, ids } = await open(page);
  const [one] = await ok(page, { type: 'createInstance', symbol: source });
  await ok(page, { type: 'setInstanceProperty', id: one!, property: ids[1]!, value: 'Hello' });
  await select(page, source);
  await handle(page, 'B').scrollIntoViewIfNeeded();
  const before = await read(page, source);
  const size = await list(page).boundingBox();

  await drag(page, 'C', await edge(page, 'A', 'top'));
  await expect(dragged(page)).toHaveCount(1);
  await expect(row(page, 'C')).toHaveCSS('opacity', '0.5');
  await expect(mark(page)).toHaveCount(1);
  await expect(row(page, 'A')).toHaveAttribute('data-property-drop', 'before');
  expect(await shadow(page, 'A')).toMatch(/ 0px -2px 0px 0px$/u);
  expect(await list(page).boundingBox()).toEqual(size);
  expect(await page.evaluate(() => getSelection()?.isCollapsed ?? true)).toBe(true);
  expect(await read(page, source)).toEqual(before);
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/drag.png` });
  await page.mouse.up();
  await expect(dragged(page)).toHaveCount(0);
  await expect(mark(page)).toHaveCount(0);
  expect(await read(page, source)).toEqual({ order: 'C A B', undo: before.undo + 1 });
  await expect(nameField(page, 1)).toHaveValue('C');

  // The instance lists them so, and keeps its value.
  await select(page, one!);
  const controls = panel(page).getByLabel(/^Property [ABC]$/u);
  await expect(controls).toHaveCount(3);
  const labels = await controls.evaluateAll((all) => all.map((one) => one.ariaLabel));
  expect(labels).toEqual(['Property C', 'Property A', 'Property B']);
  await expect(panel(page).getByLabel('Property B', { exact: true })).toHaveValue('Hello');
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/instance.png` });

  await ok(page, { type: 'undo' });
  expect(await read(page, source)).toEqual(before);

  // Past the last row.
  await select(page, source);
  await handle(page, 'B').scrollIntoViewIfNeeded();
  const last = await edge(page, 'C', 'bottom');
  await drag(page, 'A', { x: last.x, y: last.y + 8 });
  await expect(row(page, 'C')).toHaveAttribute('data-property-drop', 'after');
  expect(await shadow(page, 'C')).toMatch(/ 0px 2px 0px 0px$/u);
  await page.mouse.up();
  expect((await read(page, source)).order).toBe('B C A');

  // "saved" also stands before the last edit is written, so ask what a closing tab asks.
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await ready(page);
  await expect.poll(async () => (await read(page, source).catch(() => null))?.order).toBe('B C A');
});

test('V171-A12 a drag with the list of preferred values open', async ({ page }) => {
  const { source } = await open(page);
  const menu = panel(page).getByTestId('component-property-preferred');
  const values = panel(page).getByTestId('component-property-preferred-list');
  await menu.selectOption('C');
  await expect(values).toBeVisible();
  const before = await read(page, source);
  await drag(page, 'C', await edge(page, 'A', 'top'));
  await expect(row(page, 'A')).toHaveAttribute('data-property-drop', 'before');
  await page.mouse.up();
  expect(await read(page, source)).toEqual({ order: 'C A B', undo: before.undo + 1 });
  // Past the last row, just above the menu below the list.
  const box = (await menu.boundingBox())!;
  await drag(page, 'C', { x: box.x + 20, y: (await edge(page, 'B', 'bottom')).y + 8 });
  await page.mouse.up();
  expect(await read(page, source)).toEqual({ order: 'A B C', undo: before.undo + 2 });
  await expect(menu.locator('option:checked')).toHaveText('C');
  await expect(values).toBeVisible();
});

test('V159-A5 drags that change nothing', async ({ page }) => {
  const { source, ids } = await open(page);
  await handle(page, 'B').scrollIntoViewIfNeeded();
  const before = await read(page, source);
  const top = await edge(page, 'A', 'top');
  const unchanged = async () => {
    await page.mouse.up();
    await expect(dragged(page)).toHaveCount(0);
    await expect(mark(page)).toHaveCount(0);
    expect(await read(page, source)).toEqual(before);
  };

  // Escape, with the button still held.
  await drag(page, 'C', top);
  await expect(mark(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dragged(page)).toHaveCount(0);
  await unchanged();
  await expect(handle(page, 'C')).toBeVisible();

  // Beside the dragged row, and far outside the list.
  await drag(page, 'B', await edge(page, 'C', 'top'));
  await expect(dragged(page)).toHaveCount(1);
  await expect(mark(page)).toHaveCount(0);
  await unchanged();
  await drag(page, 'B', await edge(page, 'A', 'bottom'));
  await expect(dragged(page)).toHaveCount(1);
  await expect(mark(page)).toHaveCount(0);
  await unchanged();
  await drag(page, 'C', top);
  await expect(mark(page)).toHaveCount(1);
  await page.mouse.move(500, 500, { steps: 3 });
  await expect(dragged(page)).toHaveCount(1);
  await expect(mark(page)).toHaveCount(0);
  await unchanged();

  // Under 4 px, with Shift, and the secondary button.
  const at = await centre(page, 'C');
  await drag(page, 'C', { x: at.x + 2, y: at.y - 2 });
  await expect(dragged(page)).toHaveCount(0);
  await unchanged();
  await page.keyboard.down('Shift');
  await drag(page, 'C', top);
  await expect(dragged(page)).toHaveCount(0);
  await unchanged();
  await page.keyboard.up('Shift');
  await page.mouse.move(at.x, at.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(top.x, top.y, { steps: 5 });
  await expect(dragged(page)).toHaveCount(0);
  await page.mouse.up({ button: 'right' });
  expect(await read(page, source)).toEqual(before);

  // A copy of the component has properties with the same IDs.
  const [copy] = await ok(page, { type: 'duplicateNodes', ids: [source] });
  await select(page, source);
  const depth = (await read(page, source)).undo;
  await drag(page, 'C', top);
  await expect(mark(page)).toHaveCount(1);
  await select(page, copy!);
  await expect(dragged(page)).toHaveCount(0);
  await page.mouse.move(top.x, top.y + 3);
  await page.mouse.up();
  for (const id of [source, copy!]) {
    expect(await read(page, id)).toEqual({ order: 'A B C', undo: depth });
  }

  // The dragged property goes away.
  await select(page, source);
  await drag(page, 'C', top);
  await expect(mark(page)).toHaveCount(1);
  await ok(page, { type: 'removeComponentProperty', id: source, property: ids[2]! });
  await expect(dragged(page)).toHaveCount(0);
  await expect(mark(page)).toHaveCount(0);
  await page.mouse.up();
  expect(await read(page, source)).toEqual({ order: 'A B', undo: depth + 1 });
});

test('V159-A6 Alt with an arrow, and a name typed before a drag', async ({ page }) => {
  const { source } = await open(page);
  const { undo } = await read(page, source);
  const focused = () => page.evaluate(() => document.activeElement?.ariaLabel);
  const expectOrder = async (order: string, steps: number) => {
    expect(await read(page, source)).toEqual({ order, undo: undo + steps });
    expect(await focused()).toBe('Move component property B');
  };
  // By keyboard alone: the handle is the stop before the row's name.
  await nameField(page, 2).focus();
  await page.keyboard.press('Shift+Tab');
  await expectOrder('A B C', 0);
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { v159Keys: string[] }).v159Keys = seen;
    window.addEventListener('keydown', (event) => {
      if (event.key.startsWith('Arrow')) seen.push(`${event.key} ${event.defaultPrevented}`);
    });
  });

  await page.keyboard.press('Alt+ArrowUp');
  await expectOrder('B A C', 1);
  await page.keyboard.press('Alt+ArrowUp');
  await expectOrder('B A C', 1);
  await page.keyboard.press('Alt+ArrowDown');
  await page.keyboard.press('Alt+ArrowDown');
  await expectOrder('A C B', 3);
  await page.keyboard.press('Alt+ArrowRight');
  await expectOrder('A C B', 3);
  await page.keyboard.press('Alt+ArrowLeft');
  await expectOrder('A B C', 4);
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expectOrder('A B C', 4);
  const keys = await page.evaluate(() => (window as unknown as { v159Keys: string[] }).v159Keys);
  expect(keys).toEqual([
    'ArrowUp true',
    'ArrowUp true',
    'ArrowDown true',
    'ArrowDown true',
    'ArrowRight true',
    'ArrowLeft true',
    'ArrowUp false',
    'ArrowUp false',
  ]);

  await nameField(page, 1).fill('First');
  const last = await edge(page, 'C', 'bottom');
  await drag(page, 'B', last);
  await page.mouse.up();
  expect(await read(page, source)).toEqual({ order: 'First C B', undo: undo + 6 });
});

test('V159-A7 the rows with and without handles', async ({ page }) => {
  await open(page, 1);
  await expect(handle(page, 'A')).toHaveCount(0);
  const plain = (await row(page, 'A').boundingBox())!.height;

  await open(page);
  for (const scrollbar of [0, 17]) {
    // A scrollbar that takes its own width, as V-149's check has it.
    await page.locator('.vs-right').evaluate((column: HTMLElement, px) => {
      const bar = column.offsetWidth - column.clientWidth;
      const { paddingRight } = getComputedStyle(column);
      if (px > bar) column.style.paddingRight = `calc(${paddingRight} + ${px - bar}px)`;
    }, scrollbar);
    const widths: number[] = [];
    for (const [index, name] of ['A', 'B', 'C'].entries()) {
      await expect(handle(page, name)).toHaveAttribute(
        'title',
        'Drag to reorder, or press Alt+Up or Alt+Down',
      );
      const label = `${name}, ${scrollbar} px`;
      expect((await row(page, name).boundingBox())!.height, label).toBeCloseTo(plain, 1);
      const field = (await nameField(page, index + 1).boundingBox())!;
      widths.push(field.width);
      const middle = field.y + field.height / 2;
      const type = panel(page).getByTestId(`component-property-type-${index}`);
      const remove = panel(page).getByRole('button', {
        name: `Remove component property ${name}`,
        exact: true,
      });
      for (const part of [handle(page, name), type, remove]) {
        const box = (await part.boundingBox())!;
        expect(Math.abs(box.y + box.height / 2 - middle), label).toBeLessThanOrEqual(2);
      }
      const spill = await row(page, name).evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(spill, label).toBeLessThanOrEqual(0);
    }
    expect(Math.min(...widths), `${scrollbar} px`).toBeGreaterThanOrEqual(72);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(0.5);
  }
});
