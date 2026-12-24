import type { Command, Editor, NodeV8, PagePoint } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-107 contract (docs/plans/viz-v107-corner-handles-contract.md), V107-A05: in the studio, the
// corner radius handles dragged with the mouse, the presented canvas read at a corner, and the
// layers under the handles still reached. Runs in playwright.v107-corner-handles.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type Hooks = Readonly<{
  __p5Host: Hook;
  __nextHostRenderer: Readonly<{ capture: () => Promise<Frame> }>;
}>;

const RED = { r: 1, g: 0, b: 0, a: 1 };
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as Hooks).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

const state = (page: Page, id: string) =>
  page.evaluate((key) => {
    const { editor } = (window as unknown as Hooks).__p5Host;
    const { history, selection, document } = editor.getSnapshot();
    const node = document.nodes[key]! as NodeV8 & { cornerRadii?: readonly number[] };
    return {
      undo: history.undoDepth,
      selection: [...selection],
      radii: node.cornerRadii === undefined ? null : [...node.cornerRadii],
      place: [node.frame.x, node.frame.y],
    };
  }, id);

/** The presented colour at a page point. */
const pixel = (page: Page, at: PagePoint) =>
  page.evaluate(async (p) => {
    const hooks = window as unknown as Hooks;
    const { position, zoom } = hooks.__p5Host.editor.getSnapshot().viewport;
    const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
    if (frame === null) return null;
    const x = Math.floor((p.x - position.x) * zoom * frame.devicePixelRatio);
    const y = Math.floor((p.y - position.y) * zoom * frame.devicePixelRatio);
    return [0, 1, 2].map((lane) => frame.rgba[(y * frame.width + x) * 4 + lane]!);
  }, at);

/** Whether the canvas shows the red of the test's shapes at a page point. */
const red = async (page: Page, at: PagePoint) => {
  const read = await pixel(page, at);
  return read !== null && read[0]! > 200 && read[1]! < 60 && read[2]! < 60;
};

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => {
      const hooks = window as unknown as Partial<Hooks>;
      return hooks.__p5Host !== undefined && hooks.__nextHostRenderer !== undefined;
    },
    undefined,
    { timeout: 60_000 },
  );
  await ok(page, { type: 'setViewport', camera: { position: { x: -50, y: 0 }, zoom: 1 } });
  const canvas = page.locator('[data-testid="studio-canvas"] canvas').first();
  const box = (await canvas.boundingBox())!;
  const border = await canvas.evaluate((element) => element.clientLeft);
  const move = (p: PagePoint, steps = 1) =>
    page.mouse.move(box.x + border + p.x + 50, box.y + border + p.y, { steps });
  const drag = async (from: PagePoint, to: PagePoint) => {
    await move(from);
    await page.mouse.down();
    await move(to, 6);
    await page.mouse.up();
  };
  const press = async (p: PagePoint) => {
    await move(p);
    await page.mouse.down();
    await page.mouse.up();
  };
  return { errors, move, drag, press };
}

test('V107-A05 a rectangle is rounded by its handles', async ({ page }) => {
  const { errors, move, drag } = await open(page);
  const [id] = await ok(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 200, height: 160 },
    fill: RED,
    stroke: null,
  });
  const [small] = await ok(page, {
    type: 'createRectangle',
    frame: { x: 400, y: 100, width: 40, height: 160 },
    fill: RED,
    stroke: null,
  });
  // Unselected, and selected but too small: no handles.
  await ok(page, { type: 'setSelection', ids: [] });
  await expect(page.getByTestId('corner-handle')).toHaveCount(0);
  await ok(page, { type: 'setSelection', ids: [small!] });
  await expect(page.getByTestId('handle')).not.toHaveCount(0);
  await expect(page.getByTestId('corner-handle')).toHaveCount(0);

  await ok(page, { type: 'setSelection', ids: [id!] });
  const handles = page.getByTestId('corner-handle');
  await expect(handles).toHaveCount(4);
  // Just inside the corner the canvas shows the rectangle.
  const corner = { x: 103, y: 103 };
  await expect.poll(() => red(page, corner), { timeout: 60_000 }).toBe(true);

  // The cursor over a handle, and beside it.
  const host = page.getByTestId('canvas-host');
  await move({ x: 116, y: 116 });
  await expect(host).toHaveAttribute('data-cursor', 'corner');
  await expect(host).toHaveCSS('cursor', 'pointer');
  await move({ x: 150, y: 150 });
  await expect(host).toHaveAttribute('data-cursor', 'default');

  // A drag along the diagonal rounds all four corners, and the canvas follows.
  const before = (await state(page, id!)).undo;
  await drag({ x: 116, y: 116 }, { x: 156, y: 156 });
  expect(await state(page, id!)).toEqual({
    undo: before + 1,
    selection: [id],
    radii: [40, 40, 40, 40],
    place: [100, 100],
  });
  await expect.poll(() => red(page, corner), { timeout: 60_000 }).toBe(false);
  await expect.poll(() => red(page, { x: 140, y: 140 })).toBe(true);
  await expect(handles.first()).toHaveAttribute('data-radius', '40');
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('rounded.png') });

  // With Alt only the dragged corner changes.
  await move({ x: 260, y: 220 });
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await move({ x: 280, y: 240 }, 6);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  expect((await state(page, id!)).radii).toEqual([40, 40, 20, 40]);
  await expect(handles.nth(2)).toHaveAttribute('data-radius', '20');

  // Each drag was one step.
  await ok(page, { type: 'undo' });
  expect((await state(page, id!)).radii).toEqual([40, 40, 40, 40]);
  await ok(page, { type: 'undo' });
  expect((await state(page, id!)).radii).toEqual([0, 0, 0, 0]);
  await expect.poll(() => red(page, corner), { timeout: 60_000 }).toBe(true);
  expect(errors).toEqual([]);
});

test('V107-A05 a frame is rounded, and its layers stay in reach', async ({ page }) => {
  const { errors, drag, press } = await open(page);
  const [frame] = await ok(page, {
    type: 'createFrame',
    frame: { x: 100, y: 100, width: 240, height: 200 },
    name: 'Board',
    fill: WHITE,
    stroke: null,
  });
  // The command takes the rectangle's place on the page.
  const [layer] = await ok(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 240, height: 200 },
    fill: RED,
    stroke: null,
    parent: frame!,
  });
  await ok(page, { type: 'setSelection', ids: [frame!] });
  await expect(page.getByTestId('corner-handle')).toHaveCount(4);
  const before = (await state(page, frame!)).undo;

  // The handle wins over the layer under it; the frame clips the layer to the new corners.
  await drag({ x: 116, y: 116 }, { x: 150, y: 150 });
  expect(await state(page, frame!)).toEqual({
    undo: before + 1,
    selection: [frame],
    radii: [34, 34, 34, 34],
    place: [100, 100],
  });
  expect((await state(page, layer!)).place).toEqual([0, 0]);
  await expect.poll(() => red(page, { x: 103, y: 103 }), { timeout: 60_000 }).toBe(false);
  await expect.poll(() => red(page, { x: 220, y: 200 })).toBe(true);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('frame.png') });

  // Away from the handles a drag from the layer still moves the frame (V-95).
  await drag({ x: 220, y: 200 }, { x: 250, y: 210 });
  expect(await state(page, frame!)).toMatchObject({ selection: [frame], place: [130, 110] });
  expect((await state(page, layer!)).place).toEqual([0, 0]);

  // A click on a handle selects the layer under it.
  await press({ x: 164, y: 144 });
  expect((await state(page, frame!)).selection).toEqual([layer]);
  expect((await state(page, frame!)).radii).toEqual([34, 34, 34, 34]);
  expect(errors).toEqual([]);
});
