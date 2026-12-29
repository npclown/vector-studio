import type { Command, Editor, PagePoint } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-148 contract (docs/plans/viz-v148-spacing-handles-contract.md), V148-A07: in the studio, the
// gap and padding handles dragged with the mouse and by touch, the presented canvas read where the
// children move, and what else a press on the frame does. Runs in
// playwright.v148-spacing-handles.config.ts.

type Capture = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type Hooks = Readonly<{
  __p5Host: Readonly<{ editor: Editor }>;
  __nextHostRenderer: Readonly<{ capture: () => Promise<Capture> }>;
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
    const node = document.nodes[key]!;
    const layout = node.type === 'frame' ? node.autoLayout : undefined;
    return {
      undo: history.undoDepth,
      selection: [...selection],
      place: [node.frame.x, node.frame.y],
      gap: layout?.gap ?? null,
      padding: layout === undefined ? null : [...layout.padding],
    };
  }, id);

/** Whether the canvas shows the red of the children at a page point. */
const red = async (page: Page, at: PagePoint) => {
  const read = await page.evaluate(async (p) => {
    const hooks = window as unknown as Hooks;
    const { position, zoom } = hooks.__p5Host.editor.getSnapshot().viewport;
    const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
    if (frame === null) return null;
    const x = Math.floor((p.x - position.x) * zoom * frame.devicePixelRatio);
    const y = Math.floor((p.y - position.y) * zoom * frame.devicePixelRatio);
    return [0, 1, 2].map((lane) => frame.rgba[(y * frame.width + x) * 4 + lane]!);
  }, at);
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
  const screen = (p: PagePoint) => ({ x: box.x + border + p.x + 50, y: box.y + border + p.y });
  const move = async (p: PagePoint, steps = 1) => {
    const { x, y } = screen(p);
    await page.mouse.move(x, y, { steps });
  };
  /** A press, a move and, unless `hold`, the release. */
  const drag = async (from: PagePoint, to: PagePoint, hold = false) => {
    await move(from);
    await page.mouse.down();
    await move(to, 6);
    if (!hold) await page.mouse.up();
  };
  return { errors, screen, move, drag };
}

/**
 * A white frame 300 × 200 at (100, 100) with paddings 20, 30, 40, 50, a gap of 40 and red
 * children of these widths, 60 high.
 */
async function rowOf(page: Page, widths: readonly number[], wrap = false) {
  const [frame] = await ok(page, {
    type: 'createFrame',
    frame: { x: 100, y: 100, width: 300, height: 200 },
    name: 'Row',
    fill: WHITE,
    stroke: null,
  });
  const children: string[] = [];
  for (const [i, width] of widths.entries()) {
    const [id] = await ok(page, {
      type: 'createRectangle',
      frame: { x: 110 + 60 * i, y: 110, width, height: 60 },
      fill: RED,
      stroke: null,
      parent: frame!,
    });
    children.push(id!);
  }
  await ok(page, { type: 'addAutoLayout', ids: [frame!] });
  await ok(page, {
    type: 'setLayout',
    ids: [frame!],
    autoLayout: { direction: 'horizontal', wrap, gap: 40, padding: [20, 30, 40, 50] },
    layoutSizing: { horizontal: 'fixed', vertical: 'fixed' },
  });
  await ok(page, {
    type: 'setFrames',
    frames: [{ id: frame!, frame: { x: 100, y: 100, width: 300, height: 200 } }],
  });
  await ok(page, { type: 'setSelection', ids: [frame!] });
  return { frame: frame!, children };
}

test('V148-A07 a padding is dragged on the canvas', async ({ page }) => {
  const { errors, move, drag } = await open(page);
  const bars = page.getByTestId('spacing-handle');
  const bands = page.getByTestId('spacing-band');
  const label = page.getByTestId('spacing-label');
  const host = page.getByTestId('canvas-host');

  // A plain frame and one that is small on the screen have no bars under the pointer.
  const [plain] = await ok(page, {
    type: 'createFrame',
    frame: { x: 500, y: 100, width: 100, height: 100 },
    name: 'Plain',
    fill: WHITE,
    stroke: null,
  });
  await ok(page, { type: 'setSelection', ids: [plain!] });
  await move({ x: 550, y: 150 });
  await expect(page.getByTestId('handle')).not.toHaveCount(0);
  await expect(bars).toHaveCount(0);
  await ok(page, { type: 'addAutoLayout', ids: [plain!] });
  await expect(bars).toHaveCount(4);
  await ok(page, { type: 'setViewport', camera: { position: { x: -50, y: 0 }, zoom: 0.6 } });
  await move({ x: 550 * 0.6 - 20, y: 90 });
  await expect(bars).toHaveCount(0);
  await ok(page, { type: 'setViewport', camera: { position: { x: -50, y: 0 }, zoom: 1 } });

  // The bars show with the pointer over the frame, and go with it.
  const { frame } = await rowOf(page, [40, 50]);
  await move({ x: 450, y: 350 });
  await expect(bars).toHaveCount(0);
  await move({ x: 300, y: 230 });
  await expect(bars).toHaveCount(5);
  await expect(bands).toHaveCount(0);
  await expect(host).toHaveAttribute('data-cursor', 'default');
  await expect.poll(() => red(page, { x: 155, y: 150 }), { timeout: 60_000 }).toBe(true);

  // Over the left padding's bar: its cursor and its area.
  await move({ x: 125, y: 200 });
  await expect(host).toHaveAttribute('data-cursor', 'spacing');
  expect(await host.evaluate((element) => getComputedStyle(element).cursor)).toContain('ew-resize');
  await expect(bands).toHaveCount(1);
  await expect(bands).toHaveAttribute('data-index', '3');
  await expect(label).toHaveCount(0);

  // The drag moves the children on the canvas, and the field shows the value.
  const before = (await state(page, frame)).undo;
  await drag({ x: 125, y: 200 }, { x: 155, y: 200 }, true);
  await expect(label).toHaveText('80');
  await expect(bands).toHaveCount(1);
  await expect(bars).toHaveCount(5);
  await expect(page.getByLabel('Padding left', { exact: true })).toHaveValue('80');
  await expect.poll(() => red(page, { x: 155, y: 150 }), { timeout: 60_000 }).toBe(false);
  await expect.poll(() => red(page, { x: 215, y: 150 })).toBe(true);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('padding.png') });

  // With Alt the opposite side too, both tinted.
  await page.keyboard.down('Alt');
  await expect(bands).toHaveCount(2);
  expect((await state(page, frame)).padding).toEqual([20, 80, 40, 80]);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('both.png') });
  await page.keyboard.up('Alt');
  await expect(bands).toHaveCount(1);
  await page.mouse.up();
  await expect(label).toHaveCount(0);
  expect(await state(page, frame)).toMatchObject({
    undo: before + 1,
    selection: [frame],
    place: [100, 100],
    padding: [20, 30, 40, 80],
  });
  await ok(page, { type: 'undo' });
  expect((await state(page, frame)).padding).toEqual([20, 30, 40, 50]);
  await expect.poll(() => red(page, { x: 155, y: 150 }), { timeout: 60_000 }).toBe(true);
  expect(errors).toEqual([]);
});

test('V148-A07 a gap is dragged, and the rest of the frame acts as before', async ({ page }) => {
  const { errors, move, drag } = await open(page);
  const bands = page.getByTestId('spacing-band');
  const host = page.getByTestId('canvas-host');
  const { frame, children } = await rowOf(page, [40, 50]);
  await expect.poll(() => red(page, { x: 235, y: 150 }), { timeout: 60_000 }).toBe(true);

  await drag({ x: 210, y: 150 }, { x: 240, y: 150 }, true);
  await expect(page.getByTestId('spacing-label')).toHaveText('70');
  await expect(bands).toHaveAttribute('data-kind', 'gap');
  await expect(page.getByLabel('Gap', { exact: true })).toHaveValue('70');
  await expect.poll(() => red(page, { x: 235, y: 150 }), { timeout: 60_000 }).toBe(false);
  await expect.poll(() => red(page, { x: 305, y: 150 })).toBe(true);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('gap.png') });
  await page.mouse.up();
  expect((await state(page, frame)).gap).toBe(70);
  await ok(page, { type: 'undo' });
  expect((await state(page, frame)).gap).toBe(40);

  // With Alt before a press the distances show, during the drag they do not.
  // The left padding's bar lies over the first child here.
  await ok(page, {
    type: 'setLayout',
    ids: [frame],
    autoLayout: { counterAlign: 'center', padding: [0, 0, 0, 0] },
  });
  await move({ x: 118, y: 200 });
  await page.keyboard.down('Alt');
  await move({ x: 116, y: 200 });
  await expect(page.getByTestId('distances')).toHaveCount(1);
  await expect(page.getByTestId('spacing-handle')).toHaveCount(5);
  await drag({ x: 116, y: 200 }, { x: 131, y: 200 }, true);
  await expect(page.getByTestId('distances')).toHaveCount(0);
  await expect(bands).toHaveCount(2);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  expect((await state(page, frame)).padding).toEqual([0, 15, 0, 15]);
  await ok(page, { type: 'undo' });
  await ok(page, { type: 'undo' });

  // Away from the bars a drag from a child moves the frame (V-95).
  await drag({ x: 170, y: 130 }, { x: 180, y: 140 });
  expect(await state(page, frame)).toMatchObject({ selection: [frame], place: [110, 110] });
  expect((await state(page, children[0]!)).place).toEqual([50, 20]);
  await ok(page, { type: 'undo' });

  // The corner radius handles still work.
  await drag({ x: 116, y: 116 }, { x: 126, y: 126 });
  await expect(page.getByTestId('corner-handle').first()).toHaveAttribute('data-radius', '10');
  await ok(page, { type: 'undo' });

  // A gap's bar on the bottom edge: nothing where the resize handle or no handle wins.
  await ok(page, {
    type: 'setLayout',
    ids: [frame],
    autoLayout: { direction: 'vertical', gap: 40, padding: [120, 30, 40, 50] },
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { editor } = (window as unknown as Hooks).__p5Host;
        return editor.query({ type: 'spacingHandles' })!.gaps.map(({ point }) => point);
      }),
    )
    .toEqual([{ x: 175, y: 300 }]);
  await move({ x: 175, y: 299 });
  await expect(host).toHaveAttribute('data-cursor', 'spacing');
  await expect(bands).toHaveCount(1);
  await move({ x: 175, y: 307 });
  await expect(host).toHaveAttribute('data-cursor', 'default');
  await expect(bands).toHaveCount(0);
  await expect(page.getByTestId('spacing-handle')).toHaveCount(5);
  await move({ x: 175, y: 300 });
  await expect(host).toHaveAttribute('data-cursor', 'resize');
  await expect(bands).toHaveCount(0);

  // Where a corner radius handle lies on a padding's bar.
  await ok(page, {
    type: 'setLayout',
    ids: [frame],
    autoLayout: { padding: [0, 0, 0, 200] },
  });
  await ok(page, {
    type: 'setStyle',
    ids: [frame],
    style: { cornerRadii: [100, 100, 100, 100] },
  });
  await move({ x: 200, y: 200 });
  await expect(host).toHaveAttribute('data-cursor', 'corner');
  await expect(bands).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('V148-A07 the value stays when the dragged space is gone', async ({ page }) => {
  const { errors, drag } = await open(page);
  const { frame } = await rowOf(page, [50, 50, 40], true);
  // The third child goes to a second line.
  await drag({ x: 310, y: 150 }, { x: 340, y: 150 }, true);
  await expect(page.getByTestId('spacing-label')).toHaveText('70');
  expect(
    await page.evaluate(() => {
      const { editor } = (window as unknown as Hooks).__p5Host;
      const { drag: held, gaps } = editor.query({ type: 'spacingHandles' })!;
      return [held?.index, gaps.map(({ index }) => index)];
    }),
  ).toEqual([1, [0]]);
  await expect(page.getByTestId('spacing-band')).toHaveAttribute('data-index', '0');
  await page.mouse.up();
  expect((await state(page, frame)).gap).toBe(70);
  expect(errors).toEqual([]);
});

test('V148-A07 a touch shows the bars from the press to the release', async ({ page }) => {
  const { errors, screen } = await open(page);
  const { frame } = await rowOf(page, [40, 50]);
  const bars = page.getByTestId('spacing-handle');
  await expect(bars).toHaveCount(0);
  const client = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: PagePoint) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: p === undefined ? [] : [{ id: 0, ...screen(p) }],
    });
  await touch('touchStart', { x: 125, y: 200 });
  await expect(bars).toHaveCount(5);
  await touch('touchMove', { x: 135, y: 200 });
  await touch('touchMove', { x: 145, y: 200 });
  await expect(page.getByTestId('spacing-label')).toHaveText('70');
  await touch('touchEnd');
  await expect(bars).toHaveCount(0);
  expect((await state(page, frame)).padding).toEqual([20, 30, 40, 70]);
  expect(errors).toEqual([]);
});
