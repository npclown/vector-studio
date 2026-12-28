import type { DocumentV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { pickHex } from '../support/colour-picker.js';
import {
  canvasPixels,
  exportPixels,
  open,
  run,
  type Hook,
  type Pixels,
} from '../support/text-style-page.js';

// V-138 contract (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md),
// V138-A10: in the studio, a frame set to the second mode recolours its content and an instance
// inside it, with real clicks and a real drag. Colours are read from PNG exports of both frames and,
// in the headed projects, from the WebGPU canvas. Runs in playwright.v39-styles.config.ts.

const FRAME = 160;
const SIZE = 40;
const LEFT = { x: 40, y: 80 };
const RIGHT = { x: 260, y: 80 };
/** In each frame a rectangle; in the right one an instance below it. */
const RECT = { x: 20, y: 20 };
const INSTANCE = { x: 20, y: 90 };
/** On the page, the rectangle that is dragged in, and where it lands in the right frame. */
const LOOSE = { x: 60, y: 300 };
const LANDED = { x: 100, y: 20 };
const RED = [255, 0, 0];
const BLUE = [0, 0, 255];
const GREEN = [0, 255, 0];

type Point = Readonly<{ x: number; y: number }>;
const plus = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y });
const MIDDLE = { x: SIZE / 2, y: SIZE / 2 };

const docOf = (page: Page): Promise<DocumentV8> =>
  page.evaluate(() =>
    (window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'document' }),
  );
const undoDepth = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'history' })
        .undoDepth,
  );
const select = (page: Page, ids: readonly string[]) =>
  run(page, { type: 'setSelection', ids: [...ids] });
const home = (page: Page) =>
  run(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
const pixel = ({ rgba, width, scale }: Pixels, { x, y }: Point) => {
  const at = (Math.round(y * scale) * width + Math.round(x * scale)) * 4;
  return [rgba[at]!, rgba[at + 1]!, rgba[at + 2]!];
};

test('V138-A10 a frame has a variable mode of its own', async ({ page }) => {
  // Persistence on: the last part reloads the page.
  const errors = await open(page, '&persist=1');
  await home(page);
  const panel = page.getByTestId('styles-panel');
  const mode = page.getByTestId('variable-mode');

  // One colour variable, red in the first mode and blue in the second.
  await panel.getByTestId('add-colour-variable').click();
  await panel.getByLabel('Add mode').click();
  const { modes, items } = (await docOf(page)).variables!;
  const [first, second] = modes.map(({ id }) => id) as [string, string];
  const well = (id: string) => panel.getByTestId(`variable-1-value-${id}`);
  await pickHex(page, well(first), '#ff0000');
  await pickHex(page, well(second), '#0000ff');

  const frameAt = async (at: Point) =>
    (await run(page, { type: 'createFrame', frame: { ...at, width: FRAME, height: FRAME } }))[0]!;
  const left = await frameAt(LEFT);
  const right = await frameAt(RIGHT);
  /** A rectangle bound to the variable. */
  const rectAt = async (at: Point, parent?: string) => {
    const [id] = await run(page, {
      type: 'createRectangle',
      frame: { ...at, width: SIZE, height: SIZE },
      fill: { r: 0, g: 0, b: 0, a: 1 },
      ...(parent === undefined ? {} : { parent }),
    });
    await run(page, {
      type: 'bindProperty',
      ids: [id!],
      key: 'fill',
      ref: { variable: items[0]!.id },
    });
    return id!;
  };
  await rectAt(plus(LEFT, RECT), left);
  const inner = await rectAt(plus(RIGHT, RECT), right);
  const loose = await rectAt(LOOSE);
  const source = await rectAt({ x: 200, y: 300 });
  const [component] = await run(page, { type: 'createSymbol', ids: [source] });
  const [instance] = await run(page, {
    type: 'createInstance',
    symbol: component!,
    frame: { ...plus(RIGHT, INSTANCE), width: SIZE, height: SIZE },
    parent: right,
  });

  /** The colours in both frames, in exports of them and on the canvas (headed only). */
  const shows = async (
    lefts: readonly number[],
    rights: readonly number[],
    landed: readonly number[] | null = null,
  ) => {
    const spots = [
      ['left', LEFT, RECT, lefts],
      ['right', RIGHT, RECT, rights],
      ['instance', RIGHT, INSTANCE, rights],
      ...(landed === null ? [] : [['landed', RIGHT, LANDED, landed] as const]),
    ] as const;
    for (const [frame, origin] of [
      [left, LEFT],
      [right, RIGHT],
    ] as const) {
      await select(page, [frame]);
      const pixels = await exportPixels(page, FRAME, FRAME);
      for (const [name, at, spot, colour] of spots) {
        if (at !== origin) continue;
        expect(pixel(pixels, plus(spot, MIDDLE)), `export, ${name}`).toEqual(colour);
      }
    }
    await select(page, []);
    const canvas = await canvasPixels(page);
    if (canvas === null) return;
    for (const [name, at, spot, colour] of spots) {
      expect(pixel(canvas, plus(plus(at, spot), MIDDLE)), `canvas, ${name}`).toEqual(colour);
    }
  };
  /** One action is one undo step. */
  const step = async (edit: () => Promise<unknown>) => {
    const before = await undoDepth(page);
    await edit();
    await expect.poll(() => undoDepth(page)).toBe(before + 1);
  };
  const undo = () => run(page, { type: 'undo' });
  const redo = () => run(page, { type: 'redo' });

  await shows(RED, RED);

  // The row, and the second mode for the right frame.
  await select(page, [inner]);
  await expect(mode).toHaveCount(0);
  await select(page, [right]);
  await expect(mode.locator('option')).toHaveText(['Auto (Mode 1)', 'Mode 1', 'Mode 2']);
  await expect(mode.locator('option:checked')).toHaveText('Auto (Mode 1)');
  await step(() => mode.selectOption({ label: 'Mode 2' }));
  await expect(mode.locator('option:checked')).toHaveText('Mode 2');
  await shows(RED, BLUE);
  await undo();
  await shows(RED, RED);
  await redo();
  await shows(RED, BLUE);

  // Inside it, a bound row shows the second value, and an instance's Auto names the mode.
  await select(page, [inner]);
  await expect(page.getByTestId('fill-binding').locator('span')).toHaveCSS(
    'background-color',
    'rgb(0, 0, 255)',
  );
  await select(page, [instance!]);
  await expect(mode.locator('option:checked')).toHaveText('Auto (Mode 2)');
  await select(page, [left, right]);
  await expect(mode.locator('option:checked')).toHaveText('Mixed');

  // A change of the second value reaches the instance.
  await select(page, []);
  await step(() => pickHex(page, well(second), '#00ff00'));
  await shows(RED, GREEN);
  await undo();
  await shows(RED, BLUE);

  // A colour edit of the instance's layer keeps the stroke width shown there, not the component's.
  const [wide] = await run(page, {
    type: 'createVariable',
    name: 'Wide',
    kind: 'number',
    value: 2,
  });
  await run(page, { type: 'updateVariable', id: wide!, values: { [second]: 6 } });
  for (const [key, variable] of [
    ['stroke', items[0]!.id],
    ['strokeWidth', wide!],
  ] as const) {
    await run(page, { type: 'bindProperty', ids: [source], key, ref: { variable } });
  }
  await select(page, [instance!]);
  await page.getByTestId(`instance-layer-${source}`).click();
  const stroke = page.getByLabel('Layer stroke colour', { exact: true });
  await stroke.fill('#00ff00');
  await step(() => stroke.press('Enter'));
  expect((await docOf(page)).nodes[instance!]).toMatchObject({
    overrides: { [source]: { stroke: { width: 6, color: { r: 0, g: 1, b: 0, a: 1 } } } },
  });
  await shows(RED, BLUE);

  // A rectangle dragged in from the page takes the mode, and undo gives it back.
  const canvas = (await page.locator('[data-testid="canvas-host"] canvas').boundingBox())!;
  const from = plus(plus(canvas, LOOSE), MIDDLE);
  const to = plus(plus(plus(canvas, RIGHT), LANDED), MIDDLE);
  await step(async () => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
  });
  expect((await docOf(page)).nodes[loose]).toMatchObject({
    parent: right,
    bindings: { fill: { variable: items[0]!.id } },
  });
  await shows(RED, BLUE, BLUE);
  await undo();
  expect((await docOf(page)).nodes[loose]).toMatchObject({
    fills: [{ paint: { r: 1, g: 0, b: 0, a: 1 } }],
  });
  await redo();

  // Stored and read back.
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await expect
    .poll(async () => (await docOf(page)).nodes[right])
    .toMatchObject({
      variableMode: second,
    });
  await home(page);
  await shows(RED, BLUE, BLUE);
  await select(page, [right]);
  await expect(mode.locator('option:checked')).toHaveText('Mode 2');

  // Auto again.
  await step(() => mode.selectOption({ label: 'Auto (Mode 1)' }));
  await shows(RED, RED, RED);
  expect(errors).toEqual([]);
});
