import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-166 contract (docs/plans/viz-v166-aspect-lock-contract.md), V166-A07: the aspect ratio lock in
// the studio, from an empty canvas. Every key goes to the page and never to the system. Runs in
// playwright.v166-aspect-lock.config.ts. V166_SHOTS names a folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;

const SHOTS = process.env.V166_SHOTS;
const ADDRESS = '/?test=1&layout=studio&persist=1';
const LOCK = 'Lock aspect ratio';
const UNLOCK = 'Unlock aspect ratio';
if (SHOTS !== undefined) test.use({ deviceScaleFactor: 2 });

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

async function ready(page: Page) {
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('property-panel')).toBeVisible();
}
async function open(page: Page, query = '') {
  await page.goto(`${ADDRESS}${query}`);
  await ready(page);
}
async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const lock = (page: Page) => page.getByTestId('aspect-lock');
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, selection, history } = editor.getSnapshot();
    const locked = Object.values(document.nodes).filter((node) => node.aspectLock === true);
    return {
      selection: [...selection],
      locked: locked.map(({ id }) => id),
      steps: history.undoDepth,
    };
  });
const sizeOf = (page: Page, id: string) =>
  page.evaluate((key) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { width, height } = editor.query({ type: 'node', id: key })!.frame;
    return { width, height };
  }, id);
async function shows(page: Page, width: string, height: string) {
  await expect(field(page, 'W')).toHaveValue(width);
  await expect(field(page, 'H')).toHaveValue(height);
}
async function reads(page: Page, name: string) {
  await expect(lock(page)).toHaveAccessibleName(name);
  await expect(lock(page)).toHaveAttribute('title', name);
  await expect(lock(page)).toHaveAttribute('aria-pressed', String(name === UNLOCK));
}

/** Drags from one point of the canvas to another, without a modifier key. */
async function drag(page: Page, from: readonly [number, number], to: readonly [number, number]) {
  const at = (await canvas(page).boundingBox())!;
  await page.mouse.move(at.x + from[0], at.y + from[1]);
  await page.mouse.down();
  await page.mouse.move(at.x + to[0], at.y + to[1], { steps: 5 });
  await page.mouse.up();
}
/** Draws a rectangle with `R` and the mouse, and returns its ID. */
async function draw(page: Page, x: number, y: number, width: number, height: number) {
  await canvas(page).focus();
  await page.keyboard.press('r');
  await drag(page, [x, y], [x + width, y + height]);
  const { selection } = await state(page);
  expect(selection).toHaveLength(1);
  return selection[0]!;
}

test('V166-A07 a locked rectangle keeps its ratio', async ({ page }) => {
  await open(page);
  const id = await draw(page, 200, 200, 200, 100);
  await shows(page, '200', '100');
  await reads(page, LOCK);
  const { steps } = await state(page);

  await lock(page).click();
  await reads(page, UNLOCK);
  expect(await state(page)).toMatchObject({ locked: [id], steps: steps + 1 });
  // After a press of the mouse the canvas has the focus (V57-F1).
  await expect(canvas(page)).toBeFocused();

  await field(page, 'W').fill('300');
  await field(page, 'W').press('Enter');
  await shows(page, '300', '150');
  await field(page, 'H').fill('50');
  await field(page, 'H').press('Enter');
  await shows(page, '100', '50');
  expect((await state(page)).steps).toBe(steps + 3);

  // The bottom right corner, not along the diagonal and without Shift.
  await drag(page, [300, 250], [390, 262]);
  const { width, height } = await sizeOf(page, id);
  expect(width).toBeGreaterThan(180);
  expect(Math.abs(width - 2 * height)).toBeLessThan(0.01);
  expect((await state(page)).steps).toBe(steps + 4);

  // Undo of each step, and back.
  for (const [w, h] of [
    ['100', '50'],
    ['300', '150'],
    ['200', '100'],
  ] as const) {
    await ok(page, { type: 'undo' });
    await shows(page, w, h);
    await reads(page, UNLOCK);
  }
  await ok(page, { type: 'undo' });
  await reads(page, LOCK);
  await ok(page, { type: 'redo' });
  await reads(page, UNLOCK);

  const [copy] = await ok(page, { type: 'duplicateNodes', ids: [id] });
  expect((await state(page)).locked.sort()).toEqual([id, copy!].sort());

  // Longer than the autosave's delay, so "saved" is about the last change.
  await page.waitForTimeout(1_500);
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'saved');
  await page.reload();
  await ready(page);
  await expect.poll(async () => (await state(page)).locked.length).toBe(2);
  await ok(page, { type: 'setSelection', ids: [id] });
  await reads(page, UNLOCK);
  await field(page, 'W').fill('100');
  await field(page, 'W').press('Enter');
  await shows(page, '100', '50');

  // Free again, W changes alone.
  await lock(page).click();
  await reads(page, LOCK);
  await field(page, 'W').fill('80');
  await field(page, 'W').press('Enter');
  await shows(page, '80', '50');
});

test('V166-A07 with a free rectangle selected too, one press locks both', async ({ page }) => {
  await open(page);
  const one = await draw(page, 100, 100, 200, 100);
  await lock(page).click();
  const two = await draw(page, 400, 100, 100, 100);
  await reads(page, LOCK);
  await ok(page, { type: 'setSelection', ids: [one, two] });
  await reads(page, LOCK);
  await shows(page, '400', '100');
  // One locked member is enough for the whole selection.
  await field(page, 'W').fill('200');
  await field(page, 'W').press('Enter');
  await shows(page, '200', '50');
  const { steps } = await state(page);
  await lock(page).click();
  await reads(page, UNLOCK);
  expect(await state(page)).toMatchObject({ locked: [one, two], steps: steps + 1 });
  await lock(page).click();
  await reads(page, LOCK);
  expect(await state(page)).toMatchObject({ locked: [], steps: steps + 2 });
});

test('V166-A07 Enter and Space press the button, which keeps the focus', async ({ page }) => {
  await open(page);
  await draw(page, 100, 100, 200, 100);
  await field(page, 'Rotation').focus();
  await page.keyboard.press('Tab');
  await expect(lock(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await reads(page, UNLOCK);
  await expect(lock(page)).toBeFocused();
  await page.keyboard.press('Space');
  await reads(page, LOCK);
  await expect(lock(page)).toBeFocused();
});

for (const [language, names, fields] of [
  ['en', [LOCK, UNLOCK], ['W', 'H']],
  ['ko', ['가로세로 비율 잠그기', '가로세로 비율 잠금 해제'], ['너비', '높이']],
] as const) {
  test(`V166-A07 the names and the room of the button, ${language}`, async ({ page }) => {
    await open(page, `&lang=${language}`);
    await draw(page, 100, 100, 200, 100);
    const section = page.locator('fieldset', { has: page.getByTestId('transform-grid') });
    const sizes = async () => {
      const boxes = [section, ...fields.map((name) => field(page, name))].map((part) =>
        part.boundingBox(),
      );
      const [whole, w, h] = await Promise.all(boxes);
      return { height: whole!.height, w: w!.width, h: h!.width };
    };
    for (const [at, name] of names.entries()) {
      if (at === 1) await lock(page).click();
      await expect(lock(page)).toHaveAccessibleName(name);
      await expect(lock(page)).toHaveAttribute('title', name);
      // Without the button the section is what it was before this unit.
      const found = await sizes();
      await lock(page).evaluate((button) => (button.style.display = 'none'));
      expect(await sizes()).toEqual(found);
      await lock(page).evaluate((button) => (button.style.display = 'grid'));
      console.log(`V166 ${language}: ${JSON.stringify(found)}`);

      const own = (await lock(page).boundingBox())!;
      const flip = (await page.getByTestId('flip-horizontal').boundingBox())!;
      const last = (await page.getByTestId('flip-vertical').boundingBox())!;
      const whole = (await section.boundingBox())!;
      expect([own.width, own.height, own.y]).toEqual([flip.width, flip.height, flip.y]);
      expect(own.x + own.width).toBeLessThanOrEqual(flip.x);
      expect(last.x + last.width).toBeLessThanOrEqual(whole.x + whole.width);
      if (SHOTS !== undefined) {
        await page.mouse.move(400, 400);
        await section.screenshot({
          path: `${SHOTS}/${language}-${at === 0 ? 'free' : 'locked'}.png`,
        });
      }
    }
  });
}
