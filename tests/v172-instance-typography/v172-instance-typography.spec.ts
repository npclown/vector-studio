import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { cutIn } from '../support/cut-text.js';

// V-172 contract (docs/plans/viz-v172-instance-text-style-overrides-contract.md), unit U3: V172-A10,
// A12 and A13, the text style of a text inside a component instance, in the studio. No key is a system
// key and nothing touches the clipboard. Runs in playwright.v172-instance-typography.config.ts.
// V172_SHOTS names a folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type Hooks = Readonly<{
  __p5Host?: Hook;
  __nextHostRenderer?: Readonly<{ capture: () => Promise<Frame> }>;
}>;
type Box = Readonly<{ x: number; y: number; width: number; height: number }>;

const SHOTS = process.env.V172_SHOTS;
if (SHOTS !== undefined) test.use({ deviceScaleFactor: 2 });

const GREY = { r: 0.8, g: 0.8, b: 0.8, a: 1 };
const WHITE = { r: 1, g: 1, b: 1, a: 1 };
const BLACK = { r: 0, g: 0, b: 0, a: 1 };

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

async function ready(page: Page) {
  await page.waitForFunction(() => {
    const hooks = window as unknown as Hooks;
    return hooks.__p5Host !== undefined && hooks.__nextHostRenderer !== undefined;
  });
  await expect(page.getByTestId('property-panel')).toBeVisible();
}
const camera = { position: { x: -40, y: -40 }, zoom: 1 };
async function open(page: Page, query = '') {
  await page.goto(`/?test=1&layout=studio&persist=1${query}`);
  await ready(page);
  await ok(page, { type: 'setViewport', camera });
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
const one = async (page: Page, command: Command) => (await ok(page, command))[0]!;
const select = (page: Page, id: string) => ok(page, { type: 'setSelection', ids: [id] });
const read = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, history } = editor.getSnapshot();
    return { nodes: document.nodes, undo: history.undoDepth };
  });
type Stored = Readonly<{
  frame: Box;
  textOverrides?: object;
  overrides?: Readonly<Record<string, Readonly<{ typography?: object }>>>;
}>;
const nodeOf = async (page: Page, id: string) => (await read(page)).nodes[id] as unknown as Stored;
const recordOf = async (page: Page, id: string, key: string) =>
  (await nodeOf(page, id)).overrides?.[key]?.typography;

const panel = (page: Page) => page.getByTestId('property-panel');
const field = (page: Page, label: string) => panel(page).getByLabel(label, { exact: true });
const group = (page: Page) => panel(page).getByTestId('layer-typography');
const reset = (page: Page) => panel(page).getByTestId('layer-typography-reset');
const row = (page: Page, key: string) => panel(page).getByTestId(`instance-layer-${key}`);

/** Runs `action`, which must record one undo step. */
async function step(page: Page, action: () => Promise<unknown>) {
  const { undo } = await read(page);
  await action();
  await expect.poll(async () => (await read(page)).undo).toBe(undo + 1);
}
const type = async (page: Page, label: string, text: string) => {
  await field(page, label).fill(text);
  await field(page, label).press('Enter');
};

/** The canvas pixels of a page box, red, green and blue; empty while there is no frame. */
const pixels = (page: Page, box: Box): Promise<number[]> =>
  page.evaluate(async ({ x, y, width, height }) => {
    const hooks = window as unknown as Required<Hooks>;
    const { viewport } = hooks.__p5Host.editor.getSnapshot();
    const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
    if (frame === null) return [];
    const scale = viewport.zoom * frame.devicePixelRatio;
    const found: number[] = [];
    for (let row = 0; row < height; row += 1) {
      for (let column = 0; column < width; column += 1) {
        const left = Math.floor((x + column - viewport.position.x) * scale);
        const top = Math.floor((y + row - viewport.position.y) * scale);
        const at = (top * frame.width + left) * 4;
        found.push(frame.rgba[at]!, frame.rgba[at + 1]!, frame.rgba[at + 2]!);
      }
    }
    return found;
  }, box);
const difference = (a: readonly number[], b: readonly number[]) =>
  a.length !== b.length ? 255 : Math.max(...a.map((value, at) => Math.abs(value - b[at]!)));
const isColour = (page: Page, x: number, y: number, { r, g, b }: typeof GREY) =>
  expect
    .poll(
      async () =>
        difference(
          await pixels(page, { x, y, width: 1, height: 1 }),
          [r, g, b].map((value) => value * 255),
        ),
      { timeout: 45_000 },
    )
    .toBeLessThanOrEqual(3);
const looks = async (page: Page, box: Box, picture: readonly number[], same: boolean) => {
  const compared = expect.poll(async () => difference(await pixels(page, box), picture), {
    timeout: 45_000,
  });
  await (same ? compared.toBeLessThanOrEqual(3) : compared.toBeGreaterThan(60));
};

/** What the canvas shows of each instance: the button with the room it can grow into. */
const AREAS = [
  { x: 0, y: 140, width: 320, height: 60 },
  { x: 0, y: 220, width: 320, height: 60 },
] as const;

/** A grey button with the label "Buy" in an auto-layout frame, on white, used twice below. */
async function buttons(page: Page) {
  await one(page, {
    type: 'createRectangle',
    name: 'Paper',
    frame: { x: -30, y: -30, width: 700, height: 360 },
    fill: WHITE,
  });
  const frame = await one(page, {
    type: 'createFrame',
    name: 'Button',
    frame: { x: 0, y: 0, width: 100, height: 40 },
    fill: GREY,
  });
  const label = await one(page, {
    type: 'createText',
    parent: frame,
    frame: { x: 12, y: 12, width: 40, height: 20 },
    sizing: 'autoWidth',
    runs: [{ text: 'Buy', family: 'Arial', size: 16, color: BLACK }],
  });
  await ok(page, { type: 'setNodeProps', id: label, props: { name: 'Label' } });
  await ok(page, { type: 'addAutoLayout', ids: [frame] });
  await ok(page, {
    type: 'setLayout',
    ids: [frame],
    autoLayout: { padding: [12, 12, 12, 12] },
    layoutSizing: { horizontal: 'hug', vertical: 'hug' },
  });
  const button = await one(page, { type: 'createSymbol', ids: [frame] });
  const used: string[] = [];
  for (const { x, y } of AREAS) used.push(await place(page, button, x, y));
  return { button, label, used: used as [string, string] };
}
async function place(page: Page, symbol: string, x: number, y: number) {
  const id = await one(page, { type: 'createInstance', symbol });
  const { frame } = await nodeOf(page, id);
  await ok(page, { type: 'setFrames', frames: [{ id, frame: { ...frame, x, y } }] });
  return id;
}
async function focusLabel(page: Page, id: string, key: string) {
  await select(page, id);
  await row(page, key).click();
  await expect(group(page)).toBeVisible();
}
const widthOf = async (page: Page, id: string) => (await nodeOf(page, id)).frame.width;

async function reload(page: Page) {
  // A closing tab's question makes the studio save at once; it is not held back once all is saved.
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'saved');
  const { nodes } = await read(page);
  await page.reload();
  await ready(page);
  await expect.poll(async () => (await read(page)).nodes).toEqual(nodes);
  await ok(page, { type: 'setViewport', camera });
}
async function shoot(page: Page, name: string) {
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test('V172-A12 the label of one button in its own size, weight and style', async ({ page }) => {
  await open(page);
  const { label, used } = await buttons(page);
  const small = await widthOf(page, used[0]);
  const right = AREAS[0].x + small;
  await isColour(page, right - 3, AREAS[0].y + 3, GREY);
  await isColour(page, right + 3, AREAS[0].y + 3, WHITE);
  const before = [await pixels(page, AREAS[0]), await pixels(page, AREAS[1])] as const;

  await focusLabel(page, used[0], label);
  await expect(field(page, 'Layer font family')).toHaveValue('Arial');
  await expect(field(page, 'Layer font size')).toHaveValue('16');
  await expect(field(page, 'Layer font weight')).toHaveValue('400');
  await expect(reset(page)).toBeDisabled();
  await step(page, () => type(page, 'Layer font size', '24'));
  const large = await widthOf(page, used[0]);
  expect(large).toBeGreaterThan(small + 6);
  await step(page, () => field(page, 'Layer font weight').selectOption('700'));
  expect(await recordOf(page, used[0], label)).toEqual({ size: 24, weight: 700 });
  // The button grew with its label, and the other one is as it was.
  await isColour(page, right + 3, AREAS[0].y + 3, GREY);
  await looks(page, AREAS[1], before[1], true);
  expect(await nodeOf(page, used[1])).not.toHaveProperty('overrides');
  expect(await widthOf(page, used[1])).toBe(small);
  const bold = await pixels(page, AREAS[0]);
  await group(page).scrollIntoViewIfNeeded();
  await shoot(page, 'u3-size-and-weight');

  // Each undo step gives its own picture back.
  await ok(page, { type: 'undo' });
  await ok(page, { type: 'undo' });
  await looks(page, AREAS[0], before[0], true);
  await expect(field(page, 'Layer font size')).toHaveValue('16');
  await ok(page, { type: 'redo' });
  await ok(page, { type: 'redo' });
  await looks(page, AREAS[0], bold, true);

  // New words of the component reach both buttons.
  await ok(page, { type: 'setText', id: label, start: 0, end: 3, text: 'Order' });
  await looks(page, AREAS[0], bold, false);
  await looks(page, AREAS[1], before[1], false);
  const worded = [await pixels(page, AREAS[0]), await pixels(page, AREAS[1])] as const;
  const plain = await widthOf(page, used[1]);
  expect(plain).toBeGreaterThan(small);

  // A text style, followed when it is edited.
  const look = { family: 'Arial', size: 20, italic: true, letterSpacing: 0.1, lineHeight: 1.2 };
  const style = await one(page, { type: 'createTextStyle', name: 'Title', style: look });
  await select(page, used[0]);
  await row(page, label).click();
  await expect(field(page, 'Layer text style').locator('option:checked')).toHaveText('None');
  await step(page, () => field(page, 'Layer text style').selectOption({ label: 'Title' }));
  await expect(field(page, 'Layer font size')).toHaveValue('20');
  await expect(field(page, 'Layer italic')).toHaveAttribute('aria-pressed', 'true');
  await looks(page, AREAS[0], worded[0], false);
  const titled = await pixels(page, AREAS[0]);
  await ok(page, { type: 'updateTextStyle', id: style, style: { ...look, size: 30 } });
  await looks(page, AREAS[0], titled, false);
  await looks(page, AREAS[1], worded[1], true);
  await expect(field(page, 'Layer font size')).toHaveValue('30');
  await expect(field(page, 'Layer text style')).toHaveValue(style);
  const edited = await pixels(page, AREAS[0]);
  await group(page).scrollIntoViewIfNeeded();
  await shoot(page, 'u3-text-style');

  await reload(page);
  await looks(page, AREAS[0], edited, true);
  await focusLabel(page, used[0], label);
  await expect(field(page, 'Layer text style')).toHaveValue(style);

  // The reset gives the component's look back, and an undo key on its button the instance's.
  await step(page, () => reset(page).press('Enter'));
  await looks(page, AREAS[0], worded[1], true);
  expect(await widthOf(page, used[0])).toBe(plain);
  expect(await nodeOf(page, used[0])).not.toHaveProperty('overrides');
  await expect(reset(page)).toBeDisabled();
  await expect(reset(page)).toBeFocused();
  await page.keyboard.press('Control+z');
  await looks(page, AREAS[0], edited, true);
  await expect(reset(page)).toBeEnabled();
});

/** Presses each control once, for the layer `key` of instance `id`, and undoes it. */
async function acts(page: Page, id: string, key: string) {
  const start = await nodeOf(page, id);
  const gives = async (record: object, action: () => Promise<unknown>) => {
    await step(page, action);
    expect(await recordOf(page, id, key)).toEqual(record);
    await ok(page, { type: 'undo' });
    expect(await nodeOf(page, id)).toEqual(start);
  };
  const size = field(page, 'Layer font size');
  await gives({ family: 'Georgia' }, () => type(page, 'Layer font family', 'Georgia'));
  await gives({ size: 30 }, () => type(page, 'Layer font size', '10*3'));
  await gives({ size: 17 }, () => size.press('ArrowUp'));
  await gives({ size: 26 }, () => size.press('Shift+ArrowUp'));
  await gives({ weight: 300 }, () => field(page, 'Layer font weight').selectOption('300'));
  await gives({ italic: true }, () => field(page, 'Layer italic').click());
  await gives({ letterSpacing: 0.1 }, () => type(page, 'Layer letter spacing', '10'));
  await gives({ letterSpacing: 0.05 }, () => type(page, 'Layer letter spacing', '0.8px'));
  await field(page, 'Layer letter spacing unit: px').click();
  await gives({ lineHeight: 1.5 }, () => type(page, 'Layer line height', '150'));
  await gives({ lineHeightPx: 19.2 }, () => field(page, 'Layer line height unit: percent').click());
  // The name of the field, dragged.
  const name = size.locator('xpath=ancestor::label[1]/*[1]');
  await name.scrollIntoViewIfNeeded();
  const box = (await name.boundingBox())!;
  await gives({ size: 20 }, async () => {
    await page.mouse.move(box.x + 5, box.y + 5);
    await page.mouse.down();
    await page.mouse.move(box.x + 10, box.y + 5);
    await page.mouse.move(box.x + 12, box.y + 5);
    await page.mouse.up();
  });
  const { undo } = await read(page);
  for (const wrong of ['0', '5000', 'x']) {
    await type(page, 'Layer font size', wrong);
    await expect(size).toHaveAttribute('aria-invalid', 'true');
  }
  await size.press('Escape');
  await expect(size).toHaveValue('16');
  expect((await read(page)).undo).toBe(undo);
}

test('V172-A10 each control sends one command, on a button and on one inside a card', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await open(page);
  const { button, label, used } = await buttons(page);
  await focusLabel(page, used[0], label);
  await acts(page, used[0], label);

  const inner = await place(page, button, 400, 0);
  const card = await one(page, { type: 'createSymbol', ids: [inner] });
  const outer = await place(page, card, 400, 140);
  await select(page, outer);
  await panel(page).getByTestId(`instance-layer-toggle-${inner}`).click();
  await row(page, `${inner}/${label}`).click();
  const key = await page.evaluate((ids) => ids.join('\0'), [inner, label]);
  await acts(page, outer, key);

  // Words and look stay apart, and the font list is that of the Text section.
  await focusLabel(page, used[0], label);
  await step(page, () => type(page, 'Layer font size', '24'));
  const words = field(page, 'Layer text');
  await words.fill('New words');
  await step(page, () => words.blur());
  expect(await nodeOf(page, used[0])).toMatchObject({
    textOverrides: { [label]: { runs: [{ text: 'New words', family: 'Arial', size: 16 }] } },
    overrides: { [label]: { typography: { size: 24 } } },
  });
  await group(page).getByTestId('font-list-button').click();
  await expect(page.getByTestId('font-list')).toBeVisible();
  await field(page, 'Layer font family').press('Escape');
  await expect(page.getByTestId('font-list')).toHaveCount(0);
  // "None" keeps the look of a style without its name.
  const look = { family: 'Arial', size: 20, letterSpacing: 0, lineHeight: 1.2 };
  const style = await one(page, { type: 'createTextStyle', name: 'Title', style: look });
  const menu = field(page, 'Layer text style');
  await step(page, () => menu.selectOption(style));
  await expect(menu.locator('option')).toHaveText(['None', 'Title']);
  await step(page, () => menu.selectOption({ label: 'None' }));
  await expect(menu.locator('option:checked')).toHaveText('None');
  expect(await recordOf(page, used[0], label)).toMatchObject({ size: 20 });
  expect(await recordOf(page, used[0], label)).not.toHaveProperty('style');

  // Not for a text on the page or in its component, nor for two instances.
  await select(page, label);
  await expect(field(page, 'Font size')).toBeVisible();
  await expect(group(page)).toHaveCount(0);
  await ok(page, { type: 'setSelection', ids: [...used] });
  await expect(group(page)).toHaveCount(0);
});

for (const language of ['en', 'ko'] as const) {
  test(`V172-A13 nothing is cut in a narrow column, ${language}`, async ({ page }) => {
    await open(page, `&lang=${language}`);
    const { label, used } = await buttons(page);
    const look = { family: 'Arial', size: 20.25, letterSpacing: 0.055, lineHeightPx: 32.5 };
    const style = await one(page, {
      type: 'createTextStyle',
      name: 'Heading',
      style: { ...look, lineHeight: 1.2, weight: 200 },
    });
    await focusLabel(page, used[0], label);
    // The panel's narrow inner width with its own padding inside it, so a little stricter than A13.
    await panel(page).evaluate((element) => {
      element.style.boxSizing = 'border-box';
      element.style.width = '239px';
    });
    for (const at of [0, 1]) {
      if (at === 1) await panel(page).getByTestId('layer-text-style').selectOption(style);
      expect(await cutIn(page, '[data-testid="layer-typography"]')).toEqual([]);
      const { x, width } = (await group(page).boundingBox())!;
      for (const control of await group(page).locator('input, select, button').all()) {
        const box = (await control.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(x - 0.5);
        expect(box.x + box.width).toBeLessThanOrEqual(x + width + 0.5);
      }
      await group(page).scrollIntoViewIfNeeded();
      await shoot(page, `u3-narrow-${language}-${at}`);
    }
  });
}
