import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  BLUE,
  box,
  canvas,
  documentOf,
  home,
  ok,
  open,
  ORANGE,
  paint,
  pointAt,
  read,
  ready,
  shoot,
  shows,
  states,
  WHITE,
  type Hook,
  type Spot,
} from './support.js';

// V-129 contract (docs/plans/viz-v129-editable-booleans-contract.md), unit U3: a document that holds
// booleans, on the next-host studio page: opened, drawn, edited, exported, stored and opened again.
// Runs in playwright.v129-editable-booleans.config.ts (headed Chrome and Edge, or the headless smoke
// project). V129_SHOTS names a folder for the screenshots.

const EVERY = readFileSync(path.resolve(import.meta.dirname, '../fixtures/v129/page.json'), 'utf8');

/**
 * A white artboard with a square that another one cuts, a component with an intersection, and an
 * instance of it at twice the size. The sources are orange, which never shows.
 */
function example() {
  const { add, document } = documentOf(['board']);
  const square = { cornerRadii: [0, 0, 0, 0], ...paint(ORANGE) };
  add('board', 'page', 'frame', box(0, 0, 440, 340), {
    children: ['Cut', 'Badge', 'Copy'],
    ...paint(WHITE),
  });
  add('Cut', 'board', 'boolean', box(20, 20, 150, 150), {
    op: 'subtract',
    children: ['Base', 'Hole'],
    ...paint(BLUE),
  });
  add('Base', 'Cut', 'rectangle', box(0, 0, 100, 100), square);
  add('Hole', 'Cut', 'rectangle', box(50, 50, 100, 100), square);
  add('Badge', 'board', 'symbol', box(20, 200, 90, 90), {
    children: ['Meet'],
    ...paint(WHITE),
  });
  add('Meet', 'Badge', 'boolean', box(0, 0, 90, 90), {
    op: 'intersect',
    children: ['Left', 'Right'],
    ...paint(BLUE),
  });
  add('Left', 'Meet', 'rectangle', box(0, 0, 60, 60), square);
  add('Right', 'Meet', 'rectangle', box(30, 30, 60, 60), square);
  add('Copy', 'board', 'instance', box(220, 130, 180, 180), {
    symbol: 'Badge',
    textOverrides: {},
  });
  return document;
}

/** The two booleans of `example` and the instance's, which is twice as large. */
const PICTURE: readonly Spot[] = [
  [30, 30, BLUE],
  [110, 60, BLUE],
  [100, 100, WHITE],
  [150, 150, WHITE],
  [65, 245, BLUE],
  [30, 210, WHITE],
  [310, 220, BLUE],
  [260, 170, WHITE],
  [370, 280, WHITE],
];

test('V129-A16 a document with booleans draws, is edited by a drag, and is there after a reload', async ({
  page,
}) => {
  await open(page, example());
  await shows(page, PICTURE);
  expect(await states(page)).toEqual({ Cut: 'ok', Meet: 'ok' });

  // A click where it shows takes the boolean; a double-click goes inside, to its topmost source.
  await page.mouse.click(...(await pointAt(page, 30, 30)));
  await expect.poll(async () => (await read(page)).selection).toEqual(['Cut']);
  await page.mouse.dblclick(...(await pointAt(page, 30, 30)));
  await expect.poll(async () => (await read(page)).selection).toEqual(['Base']);

  // The hole is picked where nothing shows, and the picture follows it during the drag.
  await page.mouse.move(...(await pointAt(page, 150, 150)));
  await page.mouse.down();
  await page.mouse.move(...(await pointAt(page, 160, 160)), { steps: 4 });
  await page.mouse.move(...(await pointAt(page, 210, 150)), { steps: 8 });
  await expect.poll(async () => (await read(page)).selection).toEqual(['Hole']);
  await shows(page, [
    [100, 100, BLUE],
    [30, 30, BLUE],
    [150, 150, WHITE],
  ]);
  await page.mouse.up();
  await shows(page, [
    [100, 100, BLUE],
    [150, 150, WHITE],
  ]);
  await shoot(page, 'v129-u3-drag');
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+Z');
  // Its handles lie over the points that are read.
  await ok(page, { type: 'setSelection', ids: [] });
  await shows(page, PICTURE);

  // Stored with the revision that an earlier build refuses, and read back.
  const before = await read(page);
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await ready(page);
  const after = await read(page);
  expect([after.id, after.nodes]).toEqual([before.id, before.nodes]);
  await home(page);
  await shows(page, PICTURE);
});

test('V129-A16 every fixture of the contract opens, and exports one path for a boolean', async ({
  page,
}) => {
  await open(page, JSON.parse(EVERY));
  const found = await states(page);
  expect(found).toMatchObject({
    union: 'ok',
    star: 'ok',
    shadowed: 'ok',
    pictured: 'ok',
    cut: 'ok',
    allHidden: 'empty',
    failClosed: 'failed',
    failedNested: 'failed',
  });
  const svg = (id: string) =>
    page.evaluate((ids) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      return editor.query({ type: 'exportSvg', ids: [ids] });
    }, id);
  expect((await svg('nested'))!.match(/<path/gu)).toHaveLength(1);
  expect(await svg('failClosed')).toBeNull();

  await shows(page, [[40, 40, { r: 0, g: 0.5, b: 1, a: 1 }]]);
  await ok(page, { type: 'zoomTo', target: 'fit' });
  if (process.env.V129_SHOTS !== undefined) {
    // The next frames, with the images.
    await page.waitForTimeout(1500);
    await shoot(page, 'v129-u3-every');
  }
  await ok(page, { type: 'setActivePage', id: 'page-2' });
  expect(await states(page)).toEqual({ heavy: 'too-large' });
});
