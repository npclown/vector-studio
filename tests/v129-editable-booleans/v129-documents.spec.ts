import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { pixels } from '../v30-export/support.js';

// V-129 contract (docs/plans/viz-v129-editable-booleans-contract.md), unit U3: a document that holds
// booleans, on the next-host studio page: opened, drawn, edited, exported, stored and opened again.
// Runs in playwright.v129-editable-booleans.config.ts (headed Chrome and Edge, or the headless smoke
// project). V129_SHOTS names a folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Colour = Readonly<{ r: number; g: number; b: number; a: number }>;
type Fields = Readonly<Record<string, unknown>>;
const SHOTS = process.env.V129_SHOTS;
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const ORANGE = { r: 1, g: 0.5, b: 0, a: 1 };
const WHITE = { r: 1, g: 1, b: 1, a: 1 };
/** Where the page's origin shows in the canvas, in px, at zoom 1. */
const ORIGIN = 40;
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const EVERY = readFileSync(path.resolve(import.meta.dirname, '../fixtures/v129/page.json'), 'utf8');

/**
 * A white artboard with a square that another one cuts, a component with an intersection, and an
 * instance of it at twice the size. The sources are orange, which never shows.
 */
function example() {
  const nodes: Record<string, Fields> = {};
  const add = (id: string, parent: string, type: string, frame: Fields, more: Fields) => {
    nodes[id] = {
      id,
      name: id,
      parent,
      type,
      frame,
      rotation: 0,
      constraints: { horizontal: 'scale', vertical: 'scale' },
      opacity: 1,
      visible: true,
      effects: [],
      ...more,
    };
  };
  const paint = (colour: Colour) => ({
    fills: [{ paint: colour, visible: true, opacity: 1, blendMode: 'normal' }],
    stroke: null,
  });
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
  const pages = [{ id: 'page', name: 'Page 1', children: ['board'] }];
  return { schemaVersion: 8, id: 'v129', pages, nodes };
}

async function ready(page: Page) {
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
}
async function ok(page: Page, command: Command) {
  const code = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? '' : `${value.code} ${value.path ?? ''}`;
  }, JSON.stringify(command));
  expect(code, command.type).toBe('');
}
const read = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const snapshot = editor.getSnapshot();
    const { nodes, id } = snapshot.document;
    return { id, nodes, selection: editor.query({ type: 'selection' }) };
  });
const states = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const ids = Object.keys(editor.getSnapshot().document.nodes);
    return Object.fromEntries(
      ids.flatMap((id) => {
        const state = editor.booleanState(id);
        return state === undefined ? [] : [[id, state]];
      }),
    );
  });
const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');

type Spot = readonly [x: number, y: number, colour: Colour];
/** Waits until the canvas shows each colour at its page point. */
async function shows(page: Page, spots: readonly Spot[]) {
  const worst = async () => {
    const at = (await canvas(page).boundingBox())!;
    const shot = await pixels(page, await page.screenshot({ scale: 'css' }));
    const differences = spots.flatMap(([x, y, { r, g, b }]) => {
      const from = (Math.round(at.y + ORIGIN + y) * shot.width + Math.round(at.x + ORIGIN + x)) * 4;
      return [r, g, b].map(
        (wanted, channel) => Math.abs(shot.data[from + channel]! - wanted) * 255,
      );
    });
    return Math.max(...differences);
  };
  await expect.poll(worst, { timeout: 45_000 }).toBeLessThanOrEqual(3);
}
const home = (page: Page) =>
  ok(page, { type: 'setViewport', camera: { position: { x: -ORIGIN, y: -ORIGIN }, zoom: 1 } });
async function open(page: Page, document: unknown) {
  await page.goto('/?test=1&layout=studio&persist=1');
  await ready(page);
  await ok(page, { type: 'loadDocument', document });
  await home(page);
}
async function pointAt(page: Page, x: number, y: number) {
  const at = (await canvas(page).boundingBox())!;
  return [at.x + ORIGIN + x, at.y + ORIGIN + y] as const;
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
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/v129-u3-drag.png` });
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
  if (SHOTS !== undefined) {
    // The next frames, with the images.
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${SHOTS}/v129-u3-every.png` });
  }
  await ok(page, { type: 'setActivePage', id: 'page-2' });
  expect(await states(page)).toEqual({ heavy: 'too-large' });
});
