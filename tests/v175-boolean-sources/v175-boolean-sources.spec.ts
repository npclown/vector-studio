import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  BLUE,
  box,
  canvas,
  documentOf,
  home,
  open,
  ORANGE,
  paint,
  pointAt,
  read,
  ready,
  shows,
  states,
  WHITE,
  type Spot,
} from '../v129-editable-booleans/support.js';

// V-175 contract (docs/plans/viz-v175-boolean-sources-contract.md), V175-A12: lines and groups
// combined on the next-host studio page with its buttons, menus, panel and layer list. Every key goes
// to the page. Runs in playwright.v175-boolean-sources.config.ts. V175_SHOTS names a folder for the
// screenshots.

/** The fill of a shape as the studio draws it (V-60). */
const GREEN = { r: 43 / 255, g: 138 / 255, b: 62 / 255, a: 1 };

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

type Point = readonly [x: number, y: number];
const at = (page: Page, [x, y]: Point) => pointAt(page, x, y);
const press = async (page: Page, point: Point) => page.mouse.click(...(await at(page, point)));
const selected = (page: Page) => expect.poll(async () => (await read(page)).selection);
const nodeOf = async (page: Page, id: string) => (await read(page)).nodes[id]!;
/** Presses at the first point and moves to the second, without a release. */
async function drag(page: Page, from: Point, to: Point) {
  await page.mouse.move(...(await at(page, from)));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, [from[0] + 6, from[1] + 6])), { steps: 3 });
  await page.mouse.move(...(await at(page, to)), { steps: 8 });
}
const undo = async (page: Page) => {
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+Z');
};
async function shoot(page: Page, name: string) {
  const folder = process.env.V175_SHOTS;
  if (folder === undefined) return;
  await page.screenshot({ path: path.join(folder, `${name}-${test.info().project.name}.png`) });
}
const row = (page: Page, id: string) => page.getByTestId(`layer-name-${id}`);
const toggle = (page: Page, id: string) => page.getByTestId(`layer-toggle-${id}`).click();
/** Selects the layers by their rows. */
async function pick(page: Page, ...ids: string[]) {
  for (const [index, id] of ids.entries()) {
    await row(page, id).click(index === 0 ? {} : { modifiers: ['ControlOrMeta'] });
  }
  await expect.poll(async () => [...(await read(page)).selection].sort()).toEqual([...ids].sort());
}
/** Takes the selection away, so that no handle lies over the points that are read. */
async function clear(page: Page) {
  await press(page, [600, 500]);
  await selected(page).toEqual([]);
}
async function sees(page: Page, ...spots: Spot[]) {
  await clear(page);
  await shows(page, spots);
}

test('V175-A12 a line drawn across a rectangle cuts a slot, which widens with the line', async ({
  page,
}) => {
  const { add, document } = documentOf(['board']);
  add('board', 'page', 'frame', box(0, 0, 440, 340), { children: [], ...paint(WHITE) });
  await open(page, document);

  await page.getByTestId('tool-rectangle').click();
  await drag(page, [60, 60], [260, 220]);
  await page.mouse.up();
  const [shape] = (await read(page)).selection as [string];
  await page.getByTestId('tool-line').click();
  await drag(page, [30, 130], [330, 130]);
  await page.mouse.up();
  const [line] = (await read(page)).selection as [string];
  expect([(await nodeOf(page, shape)).type, (await nodeOf(page, line)).type]).toEqual([
    'rectangle',
    'line',
  ]);
  const width = page.getByRole('textbox', { name: /^(Stroke width|윤곽선 두께)$/u });
  await width.fill('12');
  await width.press('Enter');

  // Both are selected on the canvas, and the button that was grey for the line is on.
  const subtract = page.getByTestId('boolean-subtract');
  await expect(subtract).toBeDisabled();
  await press(page, [80, 80]);
  await page.keyboard.down('Shift');
  await press(page, [320, 130]);
  await page.keyboard.up('Shift');
  await selected(page).toEqual([shape, line]);
  await expect(subtract).toBeEnabled();
  await expect(page.getByTestId('property-boolean-subtract')).toBeVisible();
  await shoot(page, 'v175-u2-line-before');
  await subtract.click();
  const [cut] = (await read(page)).selection as [string];
  expect(await nodeOf(page, cut)).toMatchObject({
    ...{ type: 'boolean', op: 'subtract', children: [shape, line] },
  });
  await sees(
    page,
    [100, 130, WHITE],
    [200, 133, WHITE],
    [100, 145, GREEN],
    [200, 110, GREEN],
    [310, 130, WHITE],
  );

  // The line in the boolean is made thicker in the panel, and the slot follows.
  await toggle(page, 'board');
  await toggle(page, cut);
  await pick(page, line);
  await width.fill('50');
  await width.press('Enter');
  await shoot(page, 'v175-u2-line-after');
  await sees(
    page,
    [100, 130, WHITE],
    [100, 145, WHITE],
    [200, 110, WHITE],
    [100, 175, GREEN],
    [200, 85, GREEN],
  );
  expect(await states(page)).toEqual({ [cut]: 'ok' });
});

/** A white artboard with a blue rectangle, three orange circles over it, and a text. */
function circles() {
  const { add, document } = documentOf(['board']);
  const round = (id: string, x: number) =>
    add(id, 'board', 'ellipse', box(x, 80, 60, 60), paint(ORANGE));
  add('board', 'page', 'frame', box(0, 0, 440, 340), {
    children: ['Plate', 'One', 'Two', 'Three', 'Words'],
    ...paint(WHITE),
  });
  add('Plate', 'board', 'rectangle', box(20, 40, 340, 140), {
    cornerRadii: [0, 0, 0, 0],
    ...paint(BLUE),
  });
  round('One', 50);
  round('Two', 150);
  round('Three', 250);
  add('Words', 'board', 'text', box(20, 260, 120, 30), {
    ...{ sizing: 'fixed', align: 'left', letterSpacing: 0, lineHeight: 1.2 },
    runs: [{ text: 'Hi', family: 'Arial', size: 16, color: { r: 0, g: 0, b: 0, a: 1 } }],
  });
  return document;
}

test('V175-A12 a group of circles cuts holes, and its circles are edited inside the boolean', async ({
  page,
}) => {
  await open(page, circles());
  await toggle(page, 'board');
  await pick(page, 'One', 'Two', 'Three');
  await page.getByTestId('group').click();
  const [holes] = (await read(page)).selection as [string];
  await pick(page, 'Plate', holes);

  // From the menu of the canvas.
  await page.mouse.click(...(await at(page, [30, 50])), { button: 'right' });
  await page.getByTestId('context-sub-path').click();
  await expect(page.getByTestId('context-boolean-subtract')).toBeVisible();
  await shoot(page, 'v175-u2-group-menu');
  await page.getByTestId('context-boolean-subtract').click();
  const [cut] = (await read(page)).selection as [string];
  expect(await nodeOf(page, cut)).toMatchObject({ type: 'boolean', children: ['Plate', holes] });
  const picture: readonly Spot[] = [
    [80, 110, WHITE],
    [180, 110, WHITE],
    [280, 110, WHITE],
    [130, 110, BLUE],
    [30, 50, BLUE],
  ];
  await sees(page, ...picture);

  // The group opens in the layer list, and the hole follows its circle before the release.
  await toggle(page, cut);
  await toggle(page, holes);
  await pick(page, 'Three');
  await drag(page, [280, 110], [320, 110]);
  await shows(page, [
    [340, 110, WHITE],
    [255, 110, BLUE],
    [80, 110, WHITE],
  ]);
  await shoot(page, 'v175-u2-group-drag');
  await page.mouse.up();
  expect((await nodeOf(page, 'Three')).parent).toBe(holes);
  await undo(page);
  await sees(page, ...picture);

  // "Group selection" works in the boolean, and what would make another kind of layer is greyed.
  await pick(page, 'One', 'Two');
  await expect(page.getByTestId('mask')).toBeDisabled();
  await expect(page.getByTestId('create-symbol')).toBeDisabled();
  await row(page, 'Two').click({ button: 'right' });
  await expect(page.getByTestId('context-frame-selection')).toBeDisabled();
  await expect(page.getByTestId('context-mask')).toBeDisabled();
  await expect(page.getByTestId('context-auto-layout-add')).toBeDisabled();
  await shoot(page, 'v175-u2-inside-menu');
  await page.getByTestId('context-group').click();
  const [pair] = (await read(page)).selection as [string];
  expect(await nodeOf(page, pair)).toMatchObject({ type: 'group', parent: holes });
  await sees(page, ...picture);

  // A text finds no place in the boolean or in a group in it; a drop below does nothing.
  const from = (await row(page, 'Words').boundingBox())!;
  const before = await read(page);
  await page.mouse.move(from.x + 10, from.y + from.height / 2);
  await page.mouse.down();
  for (const id of [cut, holes, pair]) {
    const over = (await page.getByTestId(`layer-${id}`).boundingBox())!;
    await page.mouse.move(from.x + 10, over.y + over.height / 2, { steps: 3 });
    await expect(page.locator('[data-drop="inside"]')).toHaveCount(0);
    await expect(page.getByTestId('layer-drop-line')).toHaveCount(0);
  }
  await page.mouse.up();
  expect((await read(page)).nodes).toEqual(before.nodes);

  // Two sources of the boolean itself in one group: nothing is left to subtract.
  await pick(page, 'Plate', holes);
  await page.getByTestId('group').click();
  await sees(page, [80, 110, BLUE], [130, 110, BLUE], [30, 50, BLUE]);
  await undo(page);
  await sees(page, ...picture);

  // Flatten, undo, release, undo.
  await pick(page, cut);
  await page.getByTestId('property-flatten').click();
  expect((await nodeOf(page, cut)).type).toBe('path');
  await sees(page, ...picture);
  await undo(page);
  expect((await nodeOf(page, cut)).type).toBe('boolean');
  await pick(page, cut);
  await page.getByTestId('ungroup').click();
  expect((await read(page)).nodes[cut]).toBeUndefined();
  expect(await nodeOf(page, holes)).toMatchObject({ type: 'group', parent: 'board' });
  await sees(page, [80, 110, ORANGE], [130, 110, BLUE], [280, 110, ORANGE]);
  await undo(page);
  await sees(page, ...picture);

  // Read back after a reload.
  const stored = await read(page);
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await ready(page);
  const again = await read(page);
  expect([again.id, again.nodes]).toEqual([stored.id, stored.nodes]);
  await home(page);
  await shows(page, picture);
});
