import type { Command, Editor } from '@vector-studio/editor-core';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/clipboard-keeper.js';
import { pixels } from '../v30-export/support.js';

// V-122 contract (docs/plans/viz-v122-nested-instances-component-properties-contract.md),
// V122-A16 and V122-A21: a component inside a component, and changes of one card's inner layers, on
// the next-host studio page, with the real mouse. Runs
// in playwright.v122-nested-instances.config.ts (headed Chrome and Edge, or the headless smoke
// project). The copy and paste keys
// write the system clipboard, which `clipboard-keeper` puts back (V104-T1). V122_SHOTS names a folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Point = Readonly<{ x: number; y: number }>;
const SHOTS = process.env.V122_SHOTS;
const SENTENCE = 'A component cannot contain itself.';
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const ORANGE = { r: 1, g: 0.5, b: 0, a: 1 };
const GREEN = { r: 0, g: 1, b: 0, a: 1 };
const PALE = { r: 1, g: 0.9, b: 0.8, a: 1 };
const GREY = { r: 0.8, g: 0.8, b: 0.8, a: 1 };

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio&persist=1');
  await ready(page);
  return errors;
}
async function ready(page: Page) {
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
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

const read = (page: Page) =>
  page.evaluate(() => {
    const snapshot = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    return {
      nodes: snapshot.document.nodes,
      pages: snapshot.document.pages,
      selection: snapshot.selection,
      viewport: snapshot.viewport,
      undo: snapshot.history.undoDepth,
    };
  });

/** A component `name` made of one rectangle that fills it. */
async function component(
  page: Page,
  name: string,
  frame: Readonly<{ x: number; y: number; width: number; height: number }>,
  fill: typeof BLUE,
) {
  const [box] = await ok(page, { type: 'createRectangle', name: `${name} box`, frame, fill });
  const [id] = await ok(page, { type: 'createSymbol', ids: [box!] });
  await ok(page, { type: 'setNodeProps', id: id!, props: { name } });
  return { id: id!, box: box! };
}

const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');
const insert = (page: Page, name: string) =>
  page.getByTestId('components').getByRole('button', { name: `Insert ${name}`, exact: true });

/** The colour the canvas shows at each page point, 0 to 255 per channel. */
async function colours(page: Page, points: readonly Point[]): Promise<number[][]> {
  const { viewport } = await read(page);
  const box = (await canvas(page).boundingBox())!;
  const shot = await pixels(page, await page.screenshot({ scale: 'css' }));
  return points.map(({ x, y }) => {
    const u = Math.round(box.x + (x - viewport.position.x) * viewport.zoom);
    const v = Math.round(box.y + (y - viewport.position.y) * viewport.zoom);
    const at = (v * shot.width + u) * 4;
    return [0, 1, 2].map((channel) => Math.round(shot.data[at + channel]! * 255));
  });
}
const expectColours = async (page: Page, points: readonly Point[], colour: typeof BLUE) => {
  const wanted = [colour.r, colour.g, colour.b].map((value) => value * 255);
  await expect
    .poll(
      async () =>
        Math.max(
          ...(await colours(page, points)).flatMap((shown) =>
            shown.map((value, channel) => Math.abs(value - wanted[channel]!)),
          ),
        ),
      { timeout: 45_000 },
    )
    .toBeLessThanOrEqual(3);
};

/**
 * Drags the layer row of `id` into the middle of the row of `target` with the real mouse, in one step:
 * a stop on a closed container on the way could open it (V48-D6, V-176).
 */
async function dragRow(page: Page, id: string, target: string) {
  const centre = async (row: string) => {
    const label = (await page.getByTestId(`layer-name-${row}`).boundingBox())!;
    const box = (await page.getByTestId(`layer-${row}`).boundingBox())!;
    return { x: label.x + 20, y: box.y + box.height / 2 };
  };
  const from = await centre(id);
  const to = await centre(target);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
}

test('V122-A16 a button component inside a card component', async ({ page }) => {
  const errors = await open(page);
  await ok(page, { type: 'setViewport', camera: { position: { x: -40, y: -40 }, zoom: 1 } });
  const button = await component(page, 'Button', { x: 0, y: 0, width: 80, height: 30 }, BLUE);
  const card = await component(page, 'Card', { x: 120, y: 0, width: 160, height: 90 }, GREY);

  // A button instance from the Components list, pasted with the card selected.
  await insert(page, 'Button').click();
  const loose = (await read(page)).selection[0]!;
  await ok(page, {
    type: 'setFrames',
    frames: [{ id: loose, frame: { x: 0, y: 50, width: 80, height: 30 } }],
  });
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+c');
  await page.getByTestId(`layer-name-${card.id}`).click();
  expect((await read(page)).selection).toEqual([card.id]);
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(async () => (await read(page)).selection).not.toEqual([card.id]);
  const nested = (await read(page)).selection[0];
  expect((await read(page)).nodes[nested!]).toMatchObject({
    type: 'instance',
    parent: card.id,
    symbol: button.id,
  });
  await ok(page, {
    type: 'setFrames',
    frames: [{ id: nested!, frame: { x: 40, y: 40, width: 80, height: 30 } }],
  });

  // Two card instances, the second at twice the size.
  const cards: string[] = [];
  for (const frame of [
    { x: 0, y: 130, width: 160, height: 90 },
    { x: 180, y: 130, width: 320, height: 180 },
  ]) {
    await insert(page, 'Card').click();
    const id = (await read(page)).selection[0]!;
    await ok(page, { type: 'setFrames', frames: [{ id, frame }] });
    cards.push(id);
  }
  await ok(page, { type: 'setSelection', ids: [] });
  // The middle of the button in the card itself and in each card instance.
  const buttons = [
    { x: 200, y: 55 },
    { x: 80, y: 185 },
    { x: 340, y: 240 },
  ];
  await expectColours(page, buttons, BLUE);
  await expectColours(page, [{ x: 10, y: 140 }], GREY);

  // One change of the button component reaches both cards.
  await ok(page, { type: 'setNodeProps', id: button.box, props: { fill: ORANGE } });
  await expectColours(page, buttons, ORANGE);
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/nested-instances.png` });

  // The Layers list of a card instance shows the button as one closed row with the instance icon.
  await ok(page, { type: 'setSelection', ids: [cards[0]!] });
  await expect(page.getByTestId('instance-layers').locator('button[aria-pressed]')).toHaveText([
    'Card',
    'Card box',
    'Button',
  ]);
  await expect(page.getByTestId(`instance-layer-icon-${nested!}`).locator('svg')).toBeVisible();
  await page.getByTestId(`instance-layer-${nested!}`).click();
  const controls = page.getByTestId('layer-controls');
  await expect(controls.getByLabel('Layer opacity')).toBeVisible();
  await expect(controls.getByLabel('Layer visible')).toBeChecked();
  // The button component's own background, which has no fill (V122-U2).
  await expect(controls.getByLabel('Layer fill colour', { exact: true })).toHaveValue('');
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/nested-layer.png` });

  // A button cannot go into its own component.
  await ok(page, { type: 'setSelection', ids: [] });
  const before = await read(page);
  await dragRow(page, loose, button.id);
  await expect(page.getByTestId('layers-refusal')).toHaveText(SENTENCE);
  const after = await read(page);
  expect(after.nodes).toEqual(before.nodes);
  expect(after.pages).toEqual(before.pages);
  expect(after.undo).toBe(before.undo);

  // The Components list places an instance inside the component that is entered.
  await ok(page, { type: 'setScope', id: button.id });
  await insert(page, 'Card').click();
  await expect(page.getByTestId('components-refusal')).toHaveText(SENTENCE);
  expect((await read(page)).nodes).toEqual(before.nodes);
  await ok(page, { type: 'setScope', id: null });

  // A detached card holds an instance of the button, and looks the same.
  await ok(page, { type: 'setSelection', ids: [cards[1]!] });
  await page.getByTestId('detach').click();
  const detached = (await read(page)).nodes[cards[1]!]! as unknown as {
    type: string;
    children: string[];
  };
  expect(detached.type).toBe('frame');
  const inside = detached.children[1]!;
  expect((await read(page)).nodes[inside]).toMatchObject({
    type: 'instance',
    symbol: button.id,
    frame: { x: 80, y: 80, width: 160, height: 60 },
  });
  const toggle = page.getByTestId(`layer-toggle-${cards[1]!}`);
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(page.getByTestId(`layer-name-${inside}`)).toHaveText(/Button/u);
  await ok(page, { type: 'setSelection', ids: [] });
  await expectColours(page, buttons, ORANGE);

  // The page comes back from storage with the same picture.
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'saved');
  await page.mouse.move(0, 0);
  const kept = await read(page);
  const picture = await canvas(page).screenshot();
  await page.reload();
  await ready(page);
  await expect.poll(async () => Object.keys((await read(page)).nodes).length).toBeGreaterThan(0);
  const again = await read(page);
  expect(again.nodes).toEqual(kept.nodes);
  expect(again.viewport).toEqual(kept.viewport);
  await expectColours(page, buttons, ORANGE);
  await page.mouse.move(0, 0);
  const shown = await pixels(page, await canvas(page).screenshot());
  const was = await pixels(page, picture);
  expect([shown.width, shown.height]).toEqual([was.width, was.height]);
  let changed = 0;
  for (let at = 0; at < was.data.length; at += 1) {
    if (Math.abs(was.data[at]! - shown.data[at]!) * 255 > 1.5) changed += 1;
  }
  expect(changed).toBe(0);
  expect(errors).toEqual([]);
});

test('V122-A21 the icon in the button of one card', async ({ page }) => {
  const errors = await open(page);
  await ok(page, { type: 'setViewport', camera: { position: { x: -40, y: -40 }, zoom: 1 } });
  const place = async (symbol: string, parent: string | null, x: number, y: number) => {
    const [id] = await ok(page, {
      type: 'createInstance',
      symbol,
      ...(parent === null ? {} : { parent }),
    });
    const { frame } = (await read(page)).nodes[id!]!;
    await ok(page, { type: 'setFrames', frames: [{ id: id!, frame: { ...frame, x, y } }] });
    return id!;
  };
  const icon = await component(page, 'Icon', { x: 0, y: 0, width: 30, height: 30 }, BLUE);
  const star = await component(page, 'Star', { x: 50, y: 0, width: 40, height: 20 }, ORANGE);
  const button = await component(page, 'Button', { x: 110, y: 0, width: 120, height: 50 }, GREY);
  const inButton = await place(icon.id, button.id, 10, 10);
  const card = await component(page, 'Card', { x: 250, y: 0, width: 200, height: 100 }, PALE);
  const inCard = await place(button.id, card.id, 20, 30);
  const cards = [await place(card.id, null, 0, 150), await place(card.id, null, 220, 150)];
  await ok(page, { type: 'setSelection', ids: [cards[0]!] });
  // The middle of the icon in each card.
  const icons = [
    { x: 45, y: 205 },
    { x: 265, y: 205 },
  ];
  await expectColours(page, icons, BLUE);

  // A double-click on the icon focuses it, and its fill changes in that card only.
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.dblclick(box.x + icons[0]!.x + 40, box.y + icons[0]!.y + 40);
  const row = (...ids: string[]) => page.getByTestId(`instance-layer-${ids.join('/')}`);
  const iconRow = row(inCard, inButton);
  await expect(row(inCard, inButton, icon.box)).toHaveAttribute('aria-pressed', 'true');
  const undone = async () => (await read(page)).undo;
  let depth = await undone();
  const step = async () => {
    depth += 1;
    await expect.poll(undone).toBe(depth);
  };
  const fill = page.getByLabel('Layer fill colour', { exact: true });
  await expect(fill).toHaveValue('#0000ff');
  await fill.fill('#00ff00');
  await fill.press('Enter');
  await step();
  await expectColours(page, [icons[0]!], GREEN);
  await expectColours(page, [icons[1]!], BLUE);
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/nested-fill.png` });

  // The button's row closes and opens; the icon's Component menu swaps the icon.
  const toggle = page.getByTestId(`instance-layer-toggle-${inCard}`);
  await toggle.click();
  await expect(iconRow).toHaveCount(0);
  await toggle.click();
  await iconRow.click();
  const menu = page.getByLabel('Layer component', { exact: true });
  await expect(menu).toHaveValue(icon.id);
  await menu.selectOption(star.id);
  await step();
  // The star's own size, 40 × 20, at the icon's top left; its box has another name than the icon's,
  // so the green fill goes.
  await expectColours(page, [{ x: 65, y: 195 }], ORANGE);
  await expectColours(page, [{ x: 35, y: 215 }], GREY);
  await expectColours(page, [icons[1]!], BLUE);
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/nested-swap.png` });

  // A fill inside the star too, so that "Reset" on the button row has two changes to clear;
  // the focus on the icon's layer left its row open.
  await row(inCard, inButton, star.box).click();
  await fill.fill('#00ff00');
  await fill.press('Enter');
  await step();
  await expectColours(page, [{ x: 65, y: 195 }], GREEN);
  await row(inCard).click();
  await page
    .getByTestId('layer-controls')
    .getByRole('button', { name: 'Reset', exact: true })
    .click();
  await step();
  await expectColours(page, icons, BLUE);
  await expect(row(inCard)).not.toHaveAttribute('data-overridden', 'true');
  expect((await read(page)).nodes[cards[0]!]).not.toHaveProperty('overrides');

  // One undo brings both back.
  await ok(page, { type: 'undo' });
  await expectColours(page, [{ x: 65, y: 195 }], GREEN);
  expect(errors).toEqual([]);
});
