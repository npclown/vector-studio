import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { pixels } from '../v30-export/support.js';

// V-124 contract (docs/plans/viz-v124-instance-auto-layout-contract.md), V124-A09 and A10: the layers of
// an instance close up and make room, on the next-host studio page. Runs in
// playwright.v124-instance-layout.config.ts (headed Chrome and Edge, or the headless smoke
// project). V124_SHOTS names a folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Colour = Readonly<{ r: number; g: number; b: number; a: number }>;
type Fields = Readonly<Record<string, unknown>>;
const SHOTS = process.env.V124_SHOTS;
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const ORANGE = { r: 1, g: 0.5, b: 0, a: 1 };
const GREEN = { r: 0, g: 1, b: 0, a: 1 };
const GREY = { r: 0.8, g: 0.8, b: 0.8, a: 1 };
/** Where the page's origin shows in the canvas, in px, at zoom 1. */
const ORIGIN = 40;
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/** The document: three components, and an instance of each below it. */
function example() {
  const nodes: Record<string, Fields> = {};
  const add = (id: string, parent: string, type: string, name: string, more: Fields) => {
    nodes[id] = {
      id,
      name,
      parent,
      type,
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
  const rect = (
    id: string,
    parent: string,
    name: string,
    frame: Fields,
    colour: Colour,
    more = {},
  ) =>
    add(id, parent, 'rectangle', name, {
      frame,
      cornerRadii: [0, 0, 0, 0],
      ...paint(colour),
      ...more,
    });
  const symbol = (id: string, name: string, frame: Fields, children: string[], more = {}) =>
    add(id, 'page', 'symbol', name, { frame, children, ...paint(GREY), ...more });
  const instance = (id: string, parent: string, name: string, frame: Fields, of: string) =>
    add(id, parent, 'instance', name, { frame, symbol: of, textOverrides: {} });
  const row = (id: string, parent: string, frame: Fields, children: string[], more: Fields) =>
    add(id, parent, 'frame', id, {
      frame,
      children,
      fills: [],
      stroke: null,
      layoutSizing: { horizontal: 'hug', vertical: 'hug' },
      ...more,
    });
  const layout = (direction: string, padding: number, more = {}) => ({
    autoLayout: {
      direction,
      gap: 10,
      padding: [padding, padding, padding, padding],
      primaryAlign: 'start',
      counterAlign: 'start',
      ...more,
    },
  });

  // A button: an icon above a label, and a property that shows the icon.
  symbol('button', 'Button', box(0, 0, 100, 90), ['stack'], {
    properties: [{ id: 'show', name: 'Show icon', type: 'boolean' }],
  });
  row('stack', 'button', box(0, 0, 80, 80), ['icon', 'label'], layout('vertical', 10));
  rect('icon', 'stack', 'Icon', box(10, 10, 30, 30), BLUE, { propertyRefs: { visible: 'show' } });
  rect('label', 'stack', 'Label', box(10, 50, 60, 20), ORANGE);
  // Three chips in lines of two.
  symbol('chips', 'Chips', box(130, 0, 110, 70), ['lines']);
  row('lines', 'chips', box(0, 0, 100, 60), ['first', 'second', 'third'], {
    ...layout('horizontal', 5, { wrap: true }),
    layoutSizing: { horizontal: 'fixed', vertical: 'hug' },
  });
  rect('first', 'lines', 'First', box(5, 5, 40, 20), BLUE);
  rect('second', 'lines', 'Second', box(55, 5, 40, 20), ORANGE);
  rect('third', 'lines', 'Third', box(5, 35, 40, 20), GREEN);
  // A card with a nested instance and a neighbour, and a wider component to swap it for.
  symbol('dot', 'Dot', box(270, 0, 20, 20), ['dot-box']);
  rect('dot-box', 'dot', 'Dot box', box(0, 0, 20, 20), BLUE);
  symbol('bar', 'Bar', box(270, 40, 50, 20), ['bar-box']);
  rect('bar-box', 'bar', 'Bar box', box(0, 0, 50, 20), GREEN);
  symbol('card', 'Card', box(350, 0, 130, 50), ['pair']);
  row('pair', 'card', box(0, 0, 60, 30), ['mark', 'beside'], layout('horizontal', 5));
  instance('mark', 'pair', 'Mark', box(5, 5, 20, 20), 'dot');
  rect('beside', 'pair', 'Beside', box(35, 5, 20, 20), ORANGE);
  instance('one', 'page', 'One', box(0, 150, 100, 90), 'button');
  instance('two', 'page', 'Two', box(130, 150, 110, 70), 'chips');
  instance('three', 'page', 'Three', box(350, 150, 130, 50), 'card');
  // A tag: a text that sizes itself, set by a property, before a block; and a sheet with a tag.
  symbol('tag', 'Tag', box(0, 280, 300, 40), ['line'], {
    properties: [{ id: 'words', name: 'Words', type: 'text' }],
  });
  row('line', 'tag', box(5, 0, 75, 34), ['word', 'end'], layout('horizontal', 5));
  add('word', 'line', 'text', 'Word', {
    frame: box(5, 5, 35, 24),
    runs: [{ text: 'Go', family: 'Inter', size: 20, color: { r: 0, g: 0, b: 0, a: 1 } }],
    align: 'left',
    letterSpacing: 0,
    lineHeight: 1.2,
    sizing: 'autoWidth',
    propertyRefs: { text: 'words' },
  });
  rect('end', 'line', 'End', box(50, 5, 20, 20), ORANGE);
  symbol('sheet', 'Sheet', box(320, 280, 320, 60), ['inner']);
  instance('inner', 'sheet', 'Inner', box(10, 10, 300, 40), 'tag');
  instance('four', 'page', 'Four', box(0, 360, 300, 40), 'tag');
  instance('five', 'page', 'Five', box(320, 360, 320, 60), 'sheet');
  const children = Object.values(nodes).flatMap(({ id, parent }) =>
    parent === 'page' ? [id as string] : [],
  );
  return { schemaVersion: 8, id: 'v124', pages: [{ id: 'page', name: 'Page 1', children }], nodes };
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
const panel = (page: Page) => page.getByTestId('property-panel');
const field = (page: Page, label: string) => panel(page).getByLabel(label, { exact: true });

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
  const { undo } = await read(page);
  await action();
  await expect.poll(async () => (await read(page)).undo).toBe(undo + 1);
  await shows(page, after);
  await ok(page, { type: 'undo' });
  await shows(page, before);
  await ok(page, { type: 'redo' });
  await shows(page, after);
}

/** Opens the studio with the document at zoom 1. */
async function start(page: Page) {
  await page.goto('/?test=1&layout=studio&persist=1');
  await ready(page);
  await ok(page, { type: 'loadDocument', document: example() });
  const position = { x: -ORIGIN, y: -ORIGIN };
  await ok(page, { type: 'setViewport', camera: { position, zoom: 1 } });
}
/** Reloads the page once the last edit is stored. */
async function reload(page: Page) {
  // "saved" also stands in the half second before the last edit is written, so ask what a closing
  // tab asks: the studio then saves at once, and prevents the event while an edit is unsaved.
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await ready(page);
}

test('V124-A09 the layers of an instance close up and make room', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await start(page);

  // The button's icon goes by its property, and the label moves up.
  await select(page, 'one');
  const button: readonly Spot[] = [
    [25, 175, BLUE],
    [40, 210, ORANGE],
  ];
  const plain: readonly Spot[] = [
    [15, 165, ORANGE],
    [65, 175, ORANGE],
    [40, 210, GREY],
  ];
  await step(page, button, plain, () => field(page, 'Property Show icon').click());

  // The first chip goes by the Layers list, and the lines break again.
  await select(page, 'two');
  const three: readonly Spot[] = [
    [155, 165, BLUE],
    [205, 165, ORANGE],
    [155, 195, GREEN],
  ];
  const pair: readonly Spot[] = [
    [155, 165, ORANGE],
    [205, 165, GREEN],
    [155, 195, GREY],
  ];
  await page.getByTestId('instance-layer-first').click();
  await step(page, three, pair, () => field(page, 'Layer visible').click());

  // Another nested component moves its neighbour.
  await select(page, 'three');
  const dot: readonly Spot[] = [
    [365, 165, BLUE],
    [395, 165, ORANGE],
    [425, 165, GREY],
  ];
  const bar: readonly Spot[] = [
    [360, 165, GREEN],
    [400, 165, GREEN],
    [425, 165, ORANGE],
  ];
  await page.getByTestId('instance-layer-mark').click();
  await step(page, dot, bar, () => field(page, 'Layer component').selectOption('bar'));
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/instance-layout.png` });

  // The components are as they were, and the page comes back from storage with the same picture.
  await shows(page, [
    [25, 25, BLUE],
    [155, 45, GREEN],
    [395, 15, ORANGE],
  ]);
  const { nodes } = await read(page);
  for (const id of ['stack', 'label', 'third', 'beside']) {
    expect(nodes[id]).toMatchObject({ frame: example().nodes[id]!.frame });
  }
  await reload(page);
  await expect.poll(async () => (await read(page)).nodes).toEqual(nodes);
  await ok(page, { type: 'setSelection', ids: [] });
  await shows(page, [...plain, ...pair, ...bar]);
  expect(errors).toEqual([]);
});

test('V124-A10 a longer text moves the layer beside it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await start(page);
  /** The left and right edge of a layer of an instance, on the page. */
  const edges = async (id: string, ...at: string[]) => {
    const corners = await page.evaluate(
      ([instance, node]) =>
        (window as unknown as { __p5Host: Hook }).__p5Host.editor.query({
          type: 'instanceLayerCorners',
          id: instance!,
          node: node!,
        }),
      [id, at.join('\u0000')],
    );
    const xs = corners!.map(({ x }) => x);
    return [Math.min(...xs), Math.max(...xs)] as const;
  };
  /** The block of an instance: orange inside its box, the component's grey right of it. */
  const block = async (y: number, id: string, ...at: string[]): Promise<Spot[]> => {
    const [left, right] = await edges(id, ...at);
    expect(right - left).toBeCloseTo(20, 6);
    return [
      [left + 4, y, ORANGE],
      [right - 4, y, ORANGE],
      [right + 6, y, GREY],
    ];
  };
  /** Runs `action`, which lengthens the text before a block, and checks it, undone and redone. */
  const longer = async (
    y: number,
    end: readonly [string, ...string[]],
    word: readonly [string, ...string[]],
    action: () => Promise<unknown>,
  ) => {
    const before = await block(y, ...end);
    const [stored] = await edges(...end);
    await shows(page, before);
    const { undo } = await read(page);
    await action();
    await expect.poll(async () => (await read(page)).undo).toBe(undo + 1);
    const after = await block(y, ...end);
    const [left] = await edges(...end);
    const [, right] = await edges(...word);
    // The gap of the row stands after the text, which is far longer than "Go".
    expect(left - right).toBeCloseTo(10, 6);
    expect(left).toBeGreaterThan(stored + 60);
    await shows(page, after);
    await ok(page, { type: 'undo' });
    expect(await block(y, ...end)).toEqual(before);
    await shows(page, before);
    await ok(page, { type: 'redo' });
    expect(await block(y, ...end)).toEqual(after);
    await shows(page, after);
    return after;
  };

  // By the text property of the tag.
  await select(page, 'four');
  await field(page, 'Property Words').fill('A much longer word');
  const tag = await longer(375, ['four', 'end'], ['four', 'word'], () =>
    field(page, 'Property Words').press('Enter'),
  );
  // Through the Layers list, on the tag inside the sheet.
  await select(page, 'five');
  await page.getByTestId('instance-layer-toggle-inner').click();
  await page.getByTestId('instance-layer-inner/word').click();
  await field(page, 'Layer text').fill('Another long text');
  const sheet = await longer(385, ['five', 'inner', 'end'], ['five', 'inner', 'word'], () =>
    field(page, 'Layer text').press('Tab'),
  );
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/instance-text.png` });

  // The components are as they were, and the page comes back from storage with the same picture.
  await shows(page, [[60, 295, ORANGE]]);
  const { nodes } = await read(page);
  for (const id of ['line', 'word', 'end', 'inner']) {
    expect(nodes[id]).toMatchObject({ frame: example().nodes[id]!.frame });
  }
  await reload(page);
  await expect.poll(async () => (await read(page)).nodes).toEqual(nodes);
  await ok(page, { type: 'setSelection', ids: [] });
  await shows(page, [...tag, ...sheet]);
  expect(errors).toEqual([]);
});
