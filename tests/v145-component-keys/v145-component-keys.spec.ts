import { expect, test, type Page } from '@playwright/test';
import { ok, openStudio, RED, type Frame, type Hook } from '../v30-export/support.js';
import { read } from '../v129-editable-booleans/support.js';

// V-145 contract (docs/plans/viz-v145-component-words-keys-contract.md), V145-A01 and A03 to A06,
// with real mouse and keyboard input in the next-host studio page. Runs in
// playwright.v145-component-keys.config.ts. The keys go to the page only, never to the system.

const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const host = (page: Page) => page.getByTestId('canvas-host');
const select = (page: Page, ...ids: string[]) => ok(page, { type: 'setSelection', ids });
const rectangle = (page: Page, frame: Frame) =>
  ok(page, { type: 'createRectangle', frame, fill: RED, stroke: null });
const nodeOf = async (page: Page, id: string) => (await read(page)).nodes[id]!;

/** The client point of a page point in the view as it is now. */
async function at(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = (await canvas(page).boundingBox())!;
  const { position, zoom } = await page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().viewport,
  );
  return [box.x + (x - position.x) * zoom, box.y + (y - position.y) * zoom];
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...(await at(page, ...from)));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, ...to)), { steps: 8 });
  await page.mouse.up();
}

/** Every visible text, tooltip and accessible name of the page that says "symbol". */
const symbolWords = (page: Page) =>
  page.evaluate(() => {
    const words = [...document.querySelectorAll<HTMLElement>('body *')].flatMap((element) => [
      element.title,
      element.getAttribute('aria-label') ?? '',
      element.getAttribute('placeholder') ?? '',
    ]);
    return [document.body.innerText, ...words].filter((word) => /symbol/iu.test(word));
  });

test('V145-A01, A06: Ctrl+Alt+K makes a component, and the studio says so everywhere', async ({
  page,
}, info) => {
  await openStudio(page);
  const box = await rectangle(page, { x: 0, y: 0, width: 60, height: 40 });
  await select(page, box);
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+Alt+k');
  const [component] = (await read(page)).selection;
  expect(await nodeOf(page, component!)).toMatchObject({ type: 'symbol', name: 'Component' });
  await expect(page.getByTestId(`layer-${component}`)).toContainText('component');
  await expect(page.getByRole('group', { name: 'Main component' })).toBeVisible();
  await expect(page.getByTestId('create-symbol')).toHaveAttribute('title', /^Create component/u);
  expect(await symbolWords(page)).toEqual([]);

  // An instance, its menu and the list of all shortcuts.
  await page.getByTestId('create-instance').click();
  expect(await symbolWords(page)).toEqual([]);
  await select(page, component!);
  await page.mouse.click(...(await at(page, 30, 20)), { button: 'right' });
  await page.getByTestId('context-sub-component').click();
  await expect(page.getByTestId('context-create-symbol')).toContainText('Create component');
  await expect(page.getByTestId('context-create-symbol')).toContainText('Ctrl+Alt+K');
  expect(await symbolWords(page)).toEqual([]);
  await page.screenshot({ path: info.outputPath('component-menu.png') });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await canvas(page).focus();
  await page.keyboard.press('Control+Shift+Slash');
  await expect(page.getByTestId('shortcut-list')).toContainText('Create component');
  expect(await symbolWords(page)).toEqual([]);
});

test('V145-A03: H and the Hand button move the view and nothing else', async ({ page }, info) => {
  await openStudio(page);
  const box = await rectangle(page, { x: 0, y: 0, width: 60, height: 40 });
  await select(page, box);
  await canvas(page).focus();
  await page.keyboard.press('h');
  await expect(page.getByTestId('tool-hand')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('tool-hand')).toHaveAttribute('title', 'Hand (H)');
  await expect(host(page)).toHaveAttribute('data-cursor', 'grab');
  const before = await read(page);
  const from = await at(page, 30, 20);
  await page.mouse.move(...from);
  await page.mouse.down();
  await expect(host(page)).toHaveAttribute('data-cursor', 'grabbing');
  await page.mouse.move(from[0] + 90, from[1] + 50, { steps: 6 });
  await page.screenshot({ path: info.outputPath('hand-tool.png') });
  await page.mouse.up();
  await expect(host(page)).toHaveAttribute('data-cursor', 'grab');
  // The view followed the pointer: the pressed page point is under it now.
  const moved = await at(page, 30, 20);
  expect(moved[0] - from[0]).toBeCloseTo(90, 3);
  expect(moved[1] - from[1]).toBeCloseTo(50, 3);
  const after = await read(page);
  expect(after.nodes).toEqual(before.nodes);
  expect(after.selection).toEqual([box]);
  // A click on the empty canvas keeps the selection too.
  await page.mouse.click(...(await at(page, 100, 100)));
  expect((await read(page)).selection).toEqual([box]);
  await page.keyboard.press('v');
  await expect(host(page)).not.toHaveAttribute('data-cursor', /grab/u);
  await page.getByTestId('tool-hand').click();
  await expect(host(page)).toHaveAttribute('data-cursor', 'grab');
});

test('V145-A06: the keys that distribute and that size text', async ({ page }) => {
  await openStudio(page);
  const a = await rectangle(page, { x: 0, y: 0, width: 20, height: 20 });
  const b = await rectangle(page, { x: 30, y: 25, width: 20, height: 20 });
  const c = await rectangle(page, { x: 100, y: 80, width: 20, height: 20 });
  await select(page, a, b, c);
  await canvas(page).focus();
  await page.keyboard.press('Alt+Shift+h');
  expect((await nodeOf(page, b)).frame).toMatchObject({ x: 50, y: 25 });
  await page.keyboard.press('Alt+Shift+v');
  expect((await nodeOf(page, b)).frame).toMatchObject({ x: 50, y: 40 });

  const text = await ok(page, {
    type: 'createText',
    frame: { x: 0, y: 120, width: 120, height: 30 },
    runs: [{ text: 'ab', family: 'sans-serif', size: 16, color: RED }],
  });
  await select(page, text);
  await page.keyboard.press('ControlOrMeta+Shift+Period');
  await page.keyboard.press('ControlOrMeta+Shift+Period');
  expect(await nodeOf(page, text)).toMatchObject({ runs: [{ size: 18 }] });
  await page.keyboard.press('ControlOrMeta+Shift+Comma');
  expect(await nodeOf(page, text)).toMatchObject({ runs: [{ size: 17 }] });
});

test('V145-A04: Ctrl+D goes on with the distance of the last copy', async ({ page }) => {
  await openStudio(page);
  const box = await rectangle(page, { x: 0, y: 0, width: 20, height: 20 });
  await select(page, box);
  await canvas(page).focus();
  const chosenX = async () => {
    const { nodes, selection } = await read(page);
    expect(selection).toHaveLength(1);
    return (nodes[selection[0]!]!.frame as Frame).x;
  };
  await page.keyboard.press('ControlOrMeta+d');
  expect(await chosenX()).toBe(0);
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('ControlOrMeta+d');
  expect(await chosenX()).toBe(60);
  await page.keyboard.press('ControlOrMeta+d');
  expect(await chosenX()).toBe(90);

  // An Alt-drag makes the first copy as well. Snapping off, so the distance is the pointer's;
  // away from the rulers, which cover the first 20 pixels.
  const low = await rectangle(page, { x: 100, y: 60, width: 20, height: 20 });
  await ok(page, { type: 'setSnapping', enabled: false });
  await select(page, low);
  await page.keyboard.down('Alt');
  await drag(page, [110, 70], [145, 70]);
  await page.keyboard.up('Alt');
  const first = await chosenX();
  expect(first).toBeCloseTo(135, 3);
  await page.keyboard.press('ControlOrMeta+d');
  expect(await chosenX()).toBeCloseTo(2 * first - 100, 6);
});

test('V145-A05: a double-click opens the points of a shape, and Escape gives it back', async ({
  page,
}, info) => {
  await openStudio(page);
  const box = await rectangle(page, { x: 0, y: 0, width: 80, height: 60 });
  const round = await ok(page, {
    type: 'createEllipse',
    frame: { x: 100, y: 0, width: 80, height: 60 },
    fill: RED,
    stroke: null,
  });
  const before = (await read(page)).nodes;
  await page.mouse.dblclick(...(await at(page, 40, 30)));
  await expect(page.getByTestId('path-edit')).toHaveAttribute('data-path', box);
  await expect(page.getByTestId(`layer-${box}`)).toContainText('path');
  await page.screenshot({ path: info.outputPath('rectangle-points.png') });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('path-edit')).toHaveCount(0);
  expect((await read(page)).nodes).toEqual(before);

  // Enter opens the ellipse; a moved point keeps the path, and undo gives the ellipse back.
  await select(page, round);
  await canvas(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('path-edit')).toHaveAttribute('data-path', round);
  await ok(page, { type: 'setSnapping', enabled: false });
  await drag(page, [180, 30], [200, 30]);
  await page.keyboard.press('Escape');
  expect((await nodeOf(page, round)).type).toBe('path');
  expect((await nodeOf(page, round)).frame).toMatchObject({ x: 100 });
  expect(((await nodeOf(page, round)).frame as Frame).width).toBeCloseTo(100, 3);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await nodeOf(page, round)).toEqual(before[round]);
});
