import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { pixels } from '../v30-export/support.js';

// V-125 contract (docs/plans/viz-v125-layout-components-contract.md), V125-A15: a component with
// auto layout, on the next-host studio page. Runs in playwright.v125-layout-components.config.ts
// (headed Chrome and Edge, or the headless smoke project). V125_SHOTS names a folder for the
// screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Colour = Readonly<{ r: number; g: number; b: number; a: number }>;
type Fields = Readonly<Record<string, unknown>>;
const SHOTS = process.env.V125_SHOTS;
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const ORANGE = { r: 1, g: 0.5, b: 0, a: 1 };
const GREY = { r: 0.8, g: 0.8, b: 0.8, a: 1 };
const WHITE = { r: 1, g: 1, b: 1, a: 1 };
/** Where the page's origin shows in the canvas, in px, at zoom 1. */
const ORIGIN = 40;
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/** A white artboard with a component, an icon left of a label, and an instance of it. */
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
      constraints: { horizontal: 'start', vertical: 'start' },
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
  const square = { cornerRadii: [0, 0, 0, 0] };
  add('board', 'page', 'frame', box(0, 0, 400, 300), {
    children: ['Button', 'Copy'],
    ...paint(WHITE),
  });
  add('Button', 'board', 'symbol', box(20, 20, 130, 60), {
    children: ['Icon', 'Label'],
    ...paint(GREY),
  });
  add('Icon', 'Button', 'rectangle', box(10, 10, 30, 40), { ...square, ...paint(BLUE) });
  add('Label', 'Button', 'rectangle', box(60, 10, 60, 40), { ...square, ...paint(ORANGE) });
  add('Copy', 'board', 'instance', box(20, 150, 130, 60), { symbol: 'Button', textOverrides: {} });
  const pages = [{ id: 'page', name: 'Page 1', children: ['board'] }];
  return { schemaVersion: 8, id: 'v125', pages, nodes };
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
const select = (page: Page, id: string) => ok(page, { type: 'setSelection', ids: [id] });
const read = (page: Page) =>
  page.evaluate(() => {
    const snapshot = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    return { nodes: snapshot.document.nodes, undo: snapshot.history.undoDepth };
  });
const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');
async function press(page: Page, chord: string) {
  await canvas(page).focus();
  await page.keyboard.press(chord);
}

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
/** Runs `action`, which records one undo step, and checks the picture after it, undone and redone. */
async function step(
  page: Page,
  before: readonly Spot[],
  after: readonly Spot[],
  action: () => Promise<unknown>,
) {
  await shows(page, before);
  const { undo, nodes } = await read(page);
  await action();
  await expect.poll(async () => (await read(page)).undo).toBe(undo + 1);
  await shows(page, after);
  await press(page, 'ControlOrMeta+Z');
  await expect.poll(async () => (await read(page)).nodes).toEqual(nodes);
  await shows(page, before);
  await press(page, 'ControlOrMeta+Shift+Z');
  await expect.poll(async () => (await read(page)).undo).toBe(undo + 1);
  await shows(page, after);
}

/** Reloads the page once the last edit is stored. */
async function reload(page: Page) {
  // A closing tab makes the studio save at once, and it prevents the event while an edit is unsaved.
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await ready(page);
}

test('V125-A15 a component takes auto layout, its gap, and closes up round a hidden layer', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio&persist=1');
  await ready(page);
  await ok(page, { type: 'loadDocument', document: example() });
  const position = { x: -ORIGIN, y: -ORIGIN };
  await ok(page, { type: 'setViewport', camera: { position, zoom: 1 } });

  // Shift+A gives the component itself the layout it already shows.
  await select(page, 'Button');
  const drawn: readonly Spot[] = [
    [40, 50, BLUE],
    [70, 50, GREY],
    [85, 50, ORANGE],
    [135, 50, ORANGE],
    [160, 70, WHITE],
  ];
  await expect(page.getByTestId('auto-layout-add')).toBeVisible();
  await step(page, drawn, drawn, () => press(page, 'Shift+A'));
  expect((await read(page)).nodes.Button).toMatchObject({
    type: 'symbol',
    frame: box(20, 20, 130, 60),
    autoLayout: { direction: 'horizontal', gap: 20, padding: [10, 10, 10, 10] },
    layoutSizing: { horizontal: 'hug', vertical: 'hug' },
  });
  await expect(page.getByTestId('resizing-horizontal')).toHaveValue('hug');

  // A wider gap moves the label and widens the component.
  const wide: readonly Spot[] = [
    [40, 50, BLUE],
    [85, 50, GREY],
    [115, 50, ORANGE],
    [155, 50, ORANGE],
    [165, 70, GREY],
    [175, 70, WHITE],
  ];
  const gap = page.getByTestId('property-panel').getByLabel('Gap', { exact: true });
  await gap.fill('40');
  await step(page, drawn, wide, () => gap.press('Enter'));
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/layout-component.png` });

  // Without its icon the component is as wide as its label, 10 around it.
  await select(page, 'Icon');
  const alone: readonly Spot[] = [
    [25, 50, GREY],
    [40, 50, ORANGE],
    [85, 50, ORANGE],
    [95, 50, GREY],
    [105, 50, WHITE],
  ];
  await step(page, wide, alone, () => press(page, 'ControlOrMeta+Shift+H'));
  expect((await read(page)).nodes.Copy).toMatchObject({ frame: box(20, 150, 130, 60) });

  // The page comes back from storage with the same document and picture.
  const { nodes } = await read(page);
  await reload(page);
  await expect.poll(async () => (await read(page)).nodes).toEqual(nodes);
  await ok(page, { type: 'setSelection', ids: [] });
  await shows(page, alone);
  expect(errors).toEqual([]);
});

const AUTO = {
  autoLayout: {
    direction: 'horizontal',
    gap: 20,
    padding: [10, 10, 10, 10],
    primaryAlign: 'start',
    counterAlign: 'start',
  },
  layoutSizing: { horizontal: 'hug', vertical: 'hug' },
};

/** The example with auto layout on the component, whose label fills it, and a card that holds one. */
function laidOut() {
  const { nodes, ...rest } = example();
  const { Button, Label, Copy, board } = nodes;
  const card = { ...Button, id: 'Card', name: 'Card', frame: box(20, 220, 150, 70) };
  const copies = { children: ['Button', 'Copy', 'Card', 'CardCopy'] };
  return {
    ...rest,
    nodes: {
      ...nodes,
      board: { ...board, ...copies },
      Button: { ...Button, ...AUTO },
      Label: { ...Label, layoutSizing: { horizontal: 'fill', vertical: 'fixed' } },
      Copy: { ...Copy, frame: box(20, 100, 130, 60) },
      Card: { ...card, children: ['Inner'], fills: [] },
      Inner: { ...Copy, id: 'Inner', name: 'Inner', parent: 'Card', frame: box(10, 5, 130, 60) },
      CardCopy: {
        ...Copy,
        id: 'CardCopy',
        name: 'CardCopy',
        symbol: 'Card',
        frame: box(200, 10, 150, 70),
      },
    },
  };
}

test('V125-A15 a stretched instance lays its content out, also inside a card, and detaches so', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio&persist=1');
  await ready(page);
  await ok(page, { type: 'loadDocument', document: laidOut() });
  const position = { x: -ORIGIN, y: -ORIGIN };
  await ok(page, { type: 'setViewport', camera: { position, zoom: 1 } });
  /** A button at `x`, `y`: its icon 30 wide, its label as wide as `width` leaves, both 40 high. */
  const drawn = (x: number, y: number, width: number, height: number): readonly Spot[] => [
    [x + 5, y + 5, GREY],
    [x + 13, y + 30, BLUE],
    [x + 37, y + 30, BLUE],
    [x + 50, y + 30, GREY],
    [x + 63, y + 30, ORANGE],
    [x + width - 13, y + 47, ORANGE],
    [x + width - 5, y + 30, GREY],
    [x + width / 2, y + height - 5, GREY],
    [x + width + 5, y + 5, WHITE],
  ];

  // A hand pulls the right edge 110 further.
  await select(page, 'Copy');
  const at = (await canvas(page).boundingBox())!;
  const point = (x: number, y: number) => [at.x + ORIGIN + x, at.y + ORIGIN + y] as const;
  const wide = drawn(20, 100, 240, 60);
  await step(page, drawn(20, 100, 130, 60), wide, async () => {
    await page.mouse.move(...point(150, 130));
    await page.mouse.down();
    await page.mouse.move(...point(200, 130), { steps: 4 });
    await page.mouse.move(...point(260, 130), { steps: 4 });
    await page.mouse.up();
  });
  expect((await read(page)).nodes.Copy!.frame).toEqual(box(20, 100, 240, 60));

  // The card is twice as large, so the box of its button is, and the button's layers are not.
  const frames = [{ id: 'CardCopy', frame: box(270, 100, 300, 140) }];
  await ok(page, { type: 'setFrames', frames: [{ id: 'board', frame: box(0, 0, 640, 300) }] });
  await step(page, drawn(210, 15, 130, 60), drawn(290, 110, 260, 120), () =>
    ok(page, { type: 'setFrames', frames }),
  );
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/instance-box.png` });

  // Detached, both keep their picture; the button is a frame with the component's auto layout.
  const both = [...wide, ...drawn(290, 110, 260, 120)];
  await step(page, both, both, () => ok(page, { type: 'detachInstances', ids: ['Copy'] }));
  expect((await read(page)).nodes.Copy).toMatchObject({
    type: 'frame',
    frame: box(20, 100, 240, 60),
    autoLayout: AUTO.autoLayout,
  });

  const { nodes } = await read(page);
  await reload(page);
  await expect.poll(async () => (await read(page)).nodes).toEqual(nodes);
  await ok(page, { type: 'setSelection', ids: [] });
  await shows(page, both);
  expect(errors).toEqual([]);
});
