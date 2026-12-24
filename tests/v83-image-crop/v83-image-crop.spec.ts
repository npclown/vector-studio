import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import type { Command, Editor, PagePoint } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-83 contract (docs/plans/viz-v83-image-crop-contract.md), V83-A08: an ellipse at page box
// (100, 100, 100 x 100) with a 200 x 100 picture of four colours is cropped with the mouse, the
// keyboard and the panel, and the presented canvas shows the expected colours. Runs in
// playwright.v83-image-crop.config.ts.

type Hook = Readonly<{
  editor: Editor;
  persistence: Readonly<{ flush: () => Promise<unknown> }>;
}>;
type Frame = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type CaptureHook = Readonly<{ capture: () => Promise<Frame> }>;

const COLOURS = { red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255], white: [255, 255, 255] };
type Name = keyof typeof COLOURS;
const ALL: readonly Name[] = ['red', 'green', 'blue', 'white'];

/** A 200 x 100 PNG: red and green above, blue and white below. */
function picture() {
  const [width, height] = [200, 100];
  const rows = Buffer.concat(
    Array.from({ length: height }, (_, y) =>
      Buffer.from([
        0,
        ...Array.from({ length: width }, (__, x) => {
          return COLOURS[ALL[(y < height / 2 ? 0 : 2) + (x < width / 2 ? 0 : 1)]!];
        }).flat(),
      ]),
    ),
  );
  const chunk = (type: string, body: Buffer) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(body.length);
    const data = Buffer.concat([Buffer.from(type, 'latin1'), body]);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(data));
    return Buffer.concat([size, data, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const bytes = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  const key = createHash('sha256').update(bytes).digest('hex');
  return { key, mimeType: 'image/png', width, height, data: bytes.toString('base64') } as const;
}

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

async function state(page: Page, id: string) {
  const text = await page.evaluate((key) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, history, imageCrop, selection, activePage } = editor.getSnapshot();
    const node = document.nodes[key] as unknown as { fills: { paint: { crop?: unknown } }[] };
    return JSON.stringify({
      crop: node.fills[0]!.paint.crop ?? null,
      mode: imageCrop?.id ?? null,
      selection,
      undo: history.undoDepth,
      guides: document.pages.find((page) => page.id === activePage)!.guides ?? [],
    });
  }, id);
  return JSON.parse(text) as {
    crop: { x: number; y: number; zoom: number } | null;
    mode: string | null;
    selection: string[];
    undo: number;
    guides: unknown[];
  };
}

/** The presented colours at page points, by name; anything else as its channels. */
async function colours(page: Page, at: readonly PagePoint[]): Promise<string[]> {
  const read = await page.evaluate(async (list) => {
    const hooks = window as unknown as { __p5Host: Hook; __nextHostRenderer: CaptureHook };
    const { position, zoom } = hooks.__p5Host.editor.getSnapshot().viewport;
    const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
    if (frame === null) return [];
    return list.map((p) => {
      const x = Math.floor((p.x - position.x) * zoom * frame.devicePixelRatio);
      const y = Math.floor((p.y - position.y) * zoom * frame.devicePixelRatio);
      const offset = (y * frame.width + x) * 4;
      return [frame.rgba[offset]!, frame.rgba[offset + 1]!, frame.rgba[offset + 2]!];
    });
  }, at);
  return read.map((rgb) => ALL.find((name) => COLOURS[name].join() === rgb.join()) ?? rgb.join());
}

/** The middles of the four quarters of a box: above left, above right, below left, below right. */
const quarters = (x: number, y: number, width: number, height: number): PagePoint[] =>
  [0.25, 0.75].flatMap((v) => [0.25, 0.75].map((u) => ({ x: x + u * width, y: y + v * height })));
const ELLIPSE = quarters(100, 100, 100, 100);
const shows = (page: Page, expected: readonly Name[], at = ELLIPSE) =>
  expect.poll(() => colours(page, at), { timeout: 60_000 }).toEqual(expected);

/** What the browser shows of the page, overlay included, at client points. */
async function screen(page: Page, at: readonly PagePoint[]): Promise<number[][]> {
  const shot = (await page.screenshot()).toString('base64');
  return page.evaluate(
    async ({ source, list }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const ratio = image.naturalWidth / window.innerWidth;
      return list.map(({ x, y }) => [
        ...context
          .getImageData(Math.floor(x * ratio), Math.floor(y * ratio), 1, 1)
          .data.slice(0, 3),
      ]);
    },
    { source: `data:image/png;base64,${shot}`, list: [...at] },
  );
}

test('V83-A08 crop a picture with the mouse, the keyboard and the panel', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio&persist=1');
  await page.waitForFunction(
    () => {
      const hooks = window as unknown as { __p5Host?: Hook; __nextHostRenderer?: CaptureHook };
      return hooks.__p5Host !== undefined && hooks.__nextHostRenderer !== undefined;
    },
    undefined,
    { timeout: 60_000 },
  );
  const [id] = await ok(page, {
    type: 'createEllipse',
    frame: { x: 100, y: 100, width: 100, height: 100 },
  });
  await ok(page, { type: 'setImageFill', ids: [id!], asset: picture() });
  // Another shape under the scaled picture, for the right click.
  await ok(page, { type: 'createRectangle', frame: { x: 320, y: 100, width: 50, height: 50 } });
  const pageId = await page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().activePage,
  );
  const guides = [{ axis: 'x', value: 120 }] as const;
  await ok(page, { type: 'setGuides', page: pageId, guides });
  await ok(page, { type: 'setSelection', ids: [] });
  await ok(page, { type: 'setViewport', camera: { position: { x: -50, y: 0 }, zoom: 1 } });
  await shows(page, ALL);

  const canvas = page.locator('[data-testid="studio-canvas"] canvas').first();
  const box = (await canvas.boundingBox())!;
  const border = await canvas.evaluate((element) => element.clientLeft);
  const client = (p: PagePoint) => ({ x: box.x + border + p.x + 50, y: box.y + border + p.y });
  const move = (p: PagePoint, steps = 1) => {
    const { x, y } = client(p);
    return page.mouse.move(x, y, { steps });
  };
  const drag = async (from: PagePoint, to: PagePoint) => {
    await move(from);
    await page.mouse.down();
    await move(to, 6);
    await page.mouse.up();
  };

  // A double-click starts the mode, records nothing and replaces the selection's handles.
  const start = await state(page, id!);
  await page.mouse.dblclick(client({ x: 150, y: 150 }).x, client({ x: 150, y: 150 }).y);
  expect(await state(page, id!)).toEqual({ ...start, mode: id, selection: [id] });
  await expect(page.getByTestId('image-crop-handle')).toHaveCount(4);
  await expect(page.getByTestId('handle')).toHaveCount(0);
  await expect(page.getByTestId('image-crop-ghost')).toBeVisible();
  // The faint picture shows outside the ellipse, in its box's corner too, and not on the ellipse.
  const [beside, corner, inside] = await screen(
    page,
    [
      { x: 70, y: 130 },
      { x: 106, y: 108 },
      { x: 135, y: 135 },
    ].map(client),
  );
  for (const [r, g, b] of [beside!, corner!]) {
    expect(r).toBeGreaterThan(60);
    expect(r).toBeLessThan(200);
    expect(Math.max(g!, b!)).toBeLessThan(60);
  }
  expect(inside![0]).toBeGreaterThan(220);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('crop-mode.png') });

  // A drag that starts on the ruler guide moves the picture: its left half fills the ellipse.
  const host = page.getByTestId('canvas-host');
  await move({ x: 121, y: 150 });
  await expect(host).toHaveCSS('cursor', 'move');
  await drag({ x: 120, y: 150 }, { x: 170, y: 150 });
  await shows(page, ['red', 'red', 'blue', 'blue']);
  const moved = await state(page, id!);
  expect(moved.crop).toEqual({ x: 0.25, y: 0.5, zoom: 1 });
  expect(moved).toMatchObject({ undo: start.undo + 1, guides, mode: id });

  // The picture spans (100, 100) to (300, 200): its lower right corner doubles it.
  await move({ x: 300, y: 200 });
  await expect(host).toHaveAttribute('data-cursor', 'resize');
  await drag({ x: 300, y: 200 }, { x: 500, y: 300 });
  await shows(page, ['red', 'red', 'red', 'red']);
  const scaled = await state(page, id!);
  expect(scaled.crop).toEqual({ x: 0.125, y: 0.25, zoom: 2 });
  expect(scaled.undo).toBe(start.undo + 2);

  // A right click over another shape opens the menu for the cropped one.
  await page.mouse.click(client({ x: 340, y: 120 }).x, client({ x: 340, y: 120 }).y, {
    button: 'right',
  });
  await expect(page.getByTestId('context-menu')).toBeVisible();
  expect(await state(page, id!)).toEqual(scaled);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('context-menu')).toHaveCount(0);

  // Escape ends the mode with the shape still selected; each drag is one undo.
  await canvas.focus();
  await page.keyboard.press('Escape');
  expect(await state(page, id!)).toEqual({ ...scaled, mode: null });
  await expect(page.getByTestId('image-crop')).toHaveCount(0);
  await expect(page.getByTestId('handle').first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await shows(page, ['red', 'red', 'blue', 'blue']);
  await page.keyboard.press('ControlOrMeta+z');
  await shows(page, ALL);
  expect((await state(page, id!)).crop).toBeNull();

  // The panel: the zoom field, the reset, and the button that starts and ends the mode.
  const zoom = page.getByLabel('Image zoom');
  await zoom.fill('400');
  await zoom.press('Enter');
  expect((await state(page, id!)).crop).toEqual({ x: 0.5, y: 0.5, zoom: 4 });
  await page.getByTestId('fill-image-crop-reset').click();
  expect((await state(page, id!)).crop).toBeNull();
  await expect(page.getByTestId('fill-image-crop-reset')).toHaveCount(0);
  const toggle = page.getByTestId('fill-image-crop');
  await expect(toggle).toHaveText('Crop image');
  await toggle.click();
  await expect(toggle).toHaveText('Done');
  await drag({ x: 150, y: 150 }, { x: 100, y: 150 });
  await shows(page, ['green', 'green', 'white', 'white']);
  await toggle.click();
  expect(await state(page, id!)).toMatchObject({
    crop: { x: 0.75, y: 0.5, zoom: 1 },
    mode: null,
  });

  // Twice as wide, the shape has room for the whole picture, and the crop is kept for later.
  await drag({ x: 200, y: 150 }, { x: 300, y: 150 });
  await shows(page, ALL, quarters(100, 100, 200, 100));
  expect((await state(page, id!)).crop).toEqual({ x: 0.75, y: 0.5, zoom: 1 });
  await canvas.focus();
  await page.keyboard.press('ControlOrMeta+z');
  await shows(page, ['green', 'green', 'white', 'white']);

  // A reload keeps the crop.
  await page.evaluate(() => (window as unknown as { __p5Host: Hook }).__p5Host.persistence.flush());
  await page.reload();
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'restored');
  await page.waitForFunction(
    () => (window as unknown as { __nextHostRenderer?: CaptureHook }).__nextHostRenderer,
    undefined,
    { timeout: 60_000 },
  );
  await shows(page, ['green', 'green', 'white', 'white']);
  expect((await state(page, id!)).crop).toEqual({ x: 0.75, y: 0.5, zoom: 1 });
  expect(errors).toEqual([]);
});
