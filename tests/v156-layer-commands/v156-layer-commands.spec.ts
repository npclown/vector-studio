import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { test as clipboardTest } from '../support/clipboard-keeper.js';

// V-156 contract (docs/plans/viz-v156-layer-commands-contract.md), V156-A07 and A08: the
// quarter turns, "Resize to fit", "Go to main component" and "Paste to replace" on the next-host
// studio page, with the real mouse and keyboard. One test writes the system clipboard, which
// `clipboard-keeper` puts back (V104-T1). Runs in playwright.v156-layer-commands.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Box = Readonly<{ x: number; y: number; width: number; height: number }>;

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });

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

async function ok(page: Page, command: Command): Promise<string> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { id: value.ids[0] ?? '', code: '' } : { id: '', code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.id;
}

const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const select = (page: Page, ...ids: string[]) => ok(page, { type: 'setSelection', ids });
const rectangle = (page: Page, frame: Box, more: object = {}) =>
  ok(page, { type: 'createRectangle', frame, fill: RED, stroke: null, ...more });

const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { selection, history, activePage } = editor.getSnapshot();
    return { selection: [...selection], undo: history.undoDepth, page: activePage };
  });
const frameOf = (page: Page, id: string) =>
  page.evaluate((key) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return { ...editor.query({ type: 'node', id: key })!.frame };
  }, id);

/** The box of the selection's handle corners, in page units and on the screen. */
const handles = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { corners } = editor.query({ type: 'handles' })!;
    const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    const size = { width: Math.max(...xs) - x, height: Math.max(...ys) - y };
    const { position, zoom } = editor.query({ type: 'viewport' });
    const at = document.querySelector('canvas[data-text-edit-focus]')!.getBoundingClientRect();
    return {
      page: { x, y, ...size },
      screen: {
        x: at.x + (x - position.x) * zoom,
        y: at.y + (y - position.y) * zoom,
        width: size.width * zoom,
        height: size.height * zoom,
      },
    };
  });

/** The screen point of the page point `x`, `y`. */
const screen = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([px, py]) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { position, zoom } = editor.query({ type: 'viewport' });
      const at = document.querySelector('canvas[data-text-edit-focus]')!.getBoundingClientRect();
      return { x: at.x + (px! - position.x) * zoom, y: at.y + (py! - position.y) * zoom };
    },
    [x, y],
  );

/** Opens the canvas menu over the page point and picks `item` from its submenu. */
async function pick(page: Page, x: number, y: number, submenu: string, item: string) {
  const point = await screen(page, x, y);
  await page.mouse.click(point.x, point.y, { button: 'right' });
  await page.getByTestId('context-menu').getByTestId(`context-sub-${submenu}`).click();
  await page.getByTestId(`context-sub-${submenu}-menu`).getByTestId(`context-${item}`).click();
  await expect(page.getByTestId('context-menu')).toHaveCount(0);
}

/** Whether the pixels of the page box `at` are all red, as the screen shows them. */
async function red(page: Page, at: Box): Promise<boolean> {
  const { x, y } = await screen(page, at.x, at.y);
  const png = await page.screenshot({ clip: { ...at, x, y } });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data: rgba } = context.getImageData(0, 0, image.width, image.height);
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i]! < 200 || rgba[i + 1]! > 60 || rgba[i + 2]! > 60) return false;
    }
    return true;
  }, png.toString('base64'));
}

/** `inner` lies in `outer`. */
function within(inner: Box, outer: Box) {
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - 0.5);
  expect(inner.y).toBeGreaterThanOrEqual(outer.y - 0.5);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 0.5);
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height + 0.5);
}

/** A frame of 300 by 200 at (60, 60) with a red square of 40 at (160, 130) on the page. */
async function framed(page: Page) {
  const frame = await ok(page, {
    type: 'createFrame',
    frame: box(60, 60, 300, 200),
    fill: null,
    stroke: null,
  });
  const child = await rectangle(page, box(160, 130, 40, 40), { parent: frame });
  return { frame, child };
}

/** A component of 80 by 60 on page 1, out of sight, and a selected instance on page 2. */
async function twoPages(page: Page) {
  const first = (await state(page)).page;
  const component = await ok(page, {
    type: 'createSymbol',
    ids: [await rectangle(page, box(6000, 4000, 80, 60))],
  });
  const second = await ok(page, { type: 'addPage' });
  await ok(page, { type: 'setActivePage', id: second });
  const instance = await ok(page, {
    type: 'createInstance',
    symbol: component,
    frame: box(100, 100, 80, 60),
  });
  await select(page, instance);
  return { first, second, component };
}

/** Page 1 is open, and the component is selected and whole on the canvas. */
async function expectAtMain(page: Page, made: Awaited<ReturnType<typeof twoPages>>) {
  await expect(page.getByTestId(`page-${made.first}`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId(`page-${made.second}`)).toHaveAttribute('aria-pressed', 'false');
  expect((await state(page)).selection).toEqual([made.component]);
  within((await handles(page)).screen, (await canvas(page).boundingBox())!);
}

test('"Rotate 90° right" and "left" turn a rectangle', async ({ page }) => {
  const errors = await open(page);
  const id = await rectangle(page, box(60, 60, 200, 100));
  await select(page, id);
  await pick(page, 100, 100, 'arrange', 'rotate-right');
  const turned = (await handles(page)).page;
  for (const [key, value] of Object.entries(box(110, 10, 100, 200))) {
    expect(turned[key as keyof Box], key).toBeCloseTo(value, 6);
  }
  await expect(field(page, 'Rotation')).toHaveValue('90');
  await pick(page, 160, 110, 'arrange', 'rotate-left');
  await expect(field(page, 'Rotation')).toHaveValue('0');
  expect(await frameOf(page, id)).toEqual(box(60, 60, 200, 100));
  expect(errors).toEqual([]);
});

test('Ctrl+Alt+Shift+F fits a frame to its content, which stays where it was', async ({ page }) => {
  const errors = await open(page);
  const { frame } = await framed(page);
  const { undo } = await state(page);
  const square = box(163, 133, 34, 34);
  // The first drawing takes long where the processor draws.
  await expect.poll(() => red(page, square), { timeout: 45_000 }).toBe(true);
  await select(page, frame);
  await expect(field(page, 'W')).toHaveValue('300');
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+Alt+Shift+F');
  await expect(field(page, 'W')).toHaveValue('40');
  await expect(field(page, 'H')).toHaveValue('40');
  await expect(field(page, 'X')).toHaveValue('160');
  await expect(field(page, 'Y')).toHaveValue('130');
  // The handles of the small frame lie over the square, so nothing is selected for the picture.
  await select(page);
  await expect.poll(() => red(page, square)).toBe(true);
  expect(await red(page, box(150, 133, 34, 34))).toBe(false);
  expect((await state(page)).undo).toBe(undo + 1);
  await select(page, frame);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(field(page, 'W')).toHaveValue('300');
  expect(errors).toEqual([]);
});

test('"Go to main component" opens the page of the component and shows it', async ({ page }) => {
  const errors = await open(page);
  const made = await twoPages(page);
  const { undo } = await state(page);
  await pick(page, 120, 120, 'component', 'go-to-main');
  await expectAtMain(page, made);
  expect((await state(page)).undo).toBe(undo);
  expect(errors).toEqual([]);
});

/** Runs the one entry of the command search called `name`. */
async function search(page: Page, name: string) {
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+/');
  await expect(page.getByRole('combobox', { name: 'Search commands' })).toBeFocused();
  await page.keyboard.type(name);
  const option = page.getByTestId('command-dialog').getByRole('option');
  await expect(option).toHaveCount(1);
  await expect(option).toContainText(name);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('command-dialog')).toBeHidden();
}

test('the command search runs the four', async ({ page }) => {
  const errors = await open(page);
  const run = (name: string) => search(page, name);
  const { frame } = await framed(page);
  await select(page, frame);
  await run('Resize to fit');
  expect(await frameOf(page, frame)).toEqual(box(160, 130, 40, 40));
  await run('Rotate 90° right');
  await expect(field(page, 'Rotation')).toHaveValue('90');
  await run('Rotate 90° left');
  await expect(field(page, 'Rotation')).toHaveValue('0');
  const made = await twoPages(page);
  await run('Go to main component');
  await expectAtMain(page, made);
  expect(errors).toEqual([]);
});

/** A blue rectangle between two small ones, and a red ellipse on top, apart from it. */
async function shapes(page: Page) {
  const small = { fill: BLUE };
  const below = await rectangle(page, box(60, 400, 20, 20), small);
  const blue = await rectangle(page, box(60, 60, 200, 100), small);
  const above = await rectangle(page, box(100, 400, 20, 20), small);
  const ellipse = await ok(page, {
    type: 'createEllipse',
    frame: box(400, 60, 180, 120),
    fill: RED,
    stroke: null,
  });
  return { below, blue, above, ellipse };
}
/** The names of the layer list's rows, from the top, by the IDs in their test IDs. */
const rows = (page: Page) =>
  page
    .getByTestId('layers')
    .locator('[data-testid^="layer-name-"]')
    .evaluateAll((names) =>
      names.map((name) => name.getAttribute('data-testid')!.slice('layer-name-'.length)),
    );
/** Around the middle of the blue rectangle. */
const MIDDLE = box(150, 100, 20, 20);

/** The blue rectangle's row, slot and corner are the copy's; the undo gives the rectangle back. */
async function expectReplaced(page: Page, made: Awaited<ReturnType<typeof shapes>>, undo: number) {
  const { below, blue, above, ellipse } = made;
  const now = await state(page);
  expect(now.undo).toBe(undo + 1);
  const [copy] = now.selection;
  expect(now.selection).toHaveLength(1);
  expect([below, blue, above, ellipse]).not.toContain(copy);
  expect(await rows(page)).toEqual([ellipse, above, copy, below]);
  await expect(page.getByTestId(`layer-name-${copy!}`)).toContainText(/ellipse/iu);
  expect(await frameOf(page, copy!)).toEqual(box(60, 60, 180, 120));
  await select(page);
  await expect.poll(() => red(page, MIDDLE)).toBe(true);
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => rows(page)).toEqual([ellipse, above, blue, below]);
  await expect.poll(() => red(page, MIDDLE)).toBe(false);
}

clipboardTest(
  '"Paste to replace" puts the copied ellipse in the place of a rectangle',
  async ({ page }) => {
    const errors = await open(page);
    const made = await shapes(page);
    // The first drawing takes long where the processor draws.
    await expect.poll(() => red(page, box(480, 110, 20, 20)), { timeout: 45_000 }).toBe(true);
    expect(await red(page, MIDDLE)).toBe(false);
    await select(page, made.ellipse);
    await canvas(page).focus();
    await page.keyboard.press('ControlOrMeta+c');
    await select(page, made.blue);
    const { undo } = await state(page);
    await pick(page, 160, 110, 'copy-paste-as', 'paste-replace');
    await expect.poll(async () => (await state(page)).undo).toBe(undo + 1);
    await expectReplaced(page, made, undo);

    // By keyboard from the menu of the layer's row: the row goes, and the focus is on the copy's
    // (V96-M4). After the mouse it is on the canvas (V57-F1).
    await page.getByTestId(`layer-name-${made.blue}`).focus();
    await page.keyboard.press('Shift+F10');
    await page.getByTestId('layer-context-menu').getByTestId('context-sub-copy-paste-as').focus();
    await page.keyboard.press('ArrowRight');
    await page.getByTestId('context-paste-replace').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId(`layer-name-${made.blue}`)).toHaveCount(0);
    const [copy] = (await state(page)).selection;
    await expect(page.getByTestId(`layer-name-${copy!}`)).toBeFocused();
    expect(errors).toEqual([]);
  },
);

test('the command search replaces by what was copied in the editor', async ({ page }) => {
  const errors = await open(page);
  const made = await shapes(page);
  await expect.poll(() => red(page, box(480, 110, 20, 20)), { timeout: 45_000 }).toBe(true);
  // By the command, which leaves the system clipboard alone.
  await ok(page, { type: 'copy', ids: [made.ellipse] });
  await select(page, made.blue);
  const { undo } = await state(page);
  await search(page, 'Paste to replace');
  await expectReplaced(page, made, undo);
  expect(errors).toEqual([]);
});

test.describe('in a window 720 px high', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('both menus and their submenus with all items lie in the window', async ({ page }, info) => {
    await open(page);
    // A frame and an instance: the menus hold all four items.
    const { frame } = await framed(page);
    const component = await ok(page, {
      type: 'createSymbol',
      ids: [await rectangle(page, box(500, 80, 80, 60))],
    });
    const instance = await ok(page, {
      type: 'createInstance',
      symbol: component,
      frame: box(500, 300, 80, 60),
    });
    const stroke = { color: { r: 0, g: 0, b: 0, a: 1 }, width: 4 };
    await ok(page, { type: 'setStyle', ids: [frame], style: { stroke } });
    const window = { x: 0, y: 0, ...page.viewportSize()! };
    const point = await screen(page, 170, 140);
    const openers: [string, () => Promise<void>][] = [
      ['context-menu', () => page.mouse.click(point.x, point.y, { button: 'right' })],
      [
        'layer-context-menu',
        () => page.getByTestId(`layer-name-${frame}`).click({ button: 'right' }),
      ],
    ];
    for (const [at, [name, opens]] of openers.entries()) {
      await select(page, frame, instance);
      await opens();
      const menu = page.getByTestId(name);
      await expect(menu).toBeVisible();
      expect((await state(page)).selection).toEqual([frame, instance]);
      within((await menu.boundingBox())!, window);
      for (const [id, count] of [
        ['copy-paste-as', 5],
        ['component', 5],
        ['arrange', 9],
      ] as const) {
        await menu.getByTestId(`context-sub-${id}`).click();
        const submenu = page.getByTestId(`context-sub-${id}-menu`);
        const items: Locator = submenu.getByRole('menuitem');
        await expect(items).toHaveCount(count);
        for (let i = 0; i < count; i += 1) {
          within((await items.nth(i).boundingBox())!, window);
        }
        await page.screenshot({ path: info.outputPath(`${id}-${at}.png`) });
      }
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    }
  });
});
