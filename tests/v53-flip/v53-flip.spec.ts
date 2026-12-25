import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-53 contract (docs/plans/viz-v53-flip-contract.md), V53-A06 and A07: flipping a triangle on the
// next-host studio page (`?test=1&layout=studio`) by button, key and context menu, with pixel
// probes of the presented frame. V-67 contract (docs/plans/viz-v67-flip-content-contract.md),
// V67-A07 and A08: a flipped image, text and instance on the canvas and in both exports, and typing
// into a flipped text. Runs in playwright.v53-flip.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Rgb = readonly [number, number, number];
type Point = Readonly<{ x: number; y: number }>;
type CaptureHook = Readonly<{
  capture: () => Promise<{
    width: number;
    devicePixelRatio: number;
    rgba: ArrayLike<number>;
  }>;
}>;

const RED = { r: 1, g: 0, b: 0, a: 1 };
/** The triangle (0, 0), (100, 0), (100, 100) in its unit box, and its mirror images. */
const START = [0, 0, 1, 0, 1, 1];
const HORIZONTAL = [1, 0, 0, 0, 0, 1];
const VERTICAL = [0, 1, 1, 1, 1, 0];
const BLUE = { r: 0, g: 0, b: 1, a: 1 };

/** A 60 by 40 PNG: blue, with a red bar down the left and along the bottom. */
function picture() {
  const [width, height] = [60, 40];
  const rows = Buffer.alloc((1 + width * 3) * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * (1 + width * 3) + 1 + x * 3;
      rows[at + (x < 15 || y >= 30 ? 0 : 2)] = 255;
    }
  }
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

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
  return errors;
}

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** A selected red triangle, 100 px from the canvas's corner at zoom 1. */
async function triangle(page: Page): Promise<string> {
  const ids = await ok(page, {
    type: 'createPath',
    verbs: ['move', 'line', 'line', 'close'],
    points: [0, 0, 100, 0, 100, 100],
    fill: RED,
    stroke: null,
  });
  await ok(page, { type: 'setViewport', camera: { position: { x: -100, y: -100 }, zoom: 1 } });
  await ok(page, { type: 'setSelection', ids });
  return ids[0]!;
}

const points = (page: Page, id: string) =>
  page.evaluate((key) => {
    const { document } = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    const node = document.nodes[key]!;
    return node.type === 'path' ? [...node.path.points] : [];
  }, id);

/** Canvas pixels at page points, from the next presented frame (E10 capture hook). */
async function pixels(page: Page, at: readonly Point[]): Promise<Rgb[]> {
  return page.evaluate(async (list) => {
    const host = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { position, zoom } = host.editor.getSnapshot().viewport;
    const hook = (window as unknown as { __nextHostRenderer: CaptureHook }).__nextHostRenderer;
    let frame: Awaited<ReturnType<CaptureHook['capture']>> | null = null;
    for (let attempt = 0; frame === null; attempt += 1) {
      try {
        frame = await hook.capture();
      } catch (error) {
        if (attempt >= 60 || !String(error).includes('not-ready')) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    return list.map((p) => {
      const px = Math.floor((p.x - position.x) * zoom * frame.devicePixelRatio);
      const py = Math.floor((p.y - position.y) * zoom * frame.devicePixelRatio);
      const offset = (py * frame.width + px) * 4;
      return [frame.rgba[offset]!, frame.rgba[offset + 1]!, frame.rgba[offset + 2]!] as const;
    });
  }, at);
}

const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');

test('V53-A06 buttons, keys and menu items flip a triangle, and undo restores it', async ({
  page,
}) => {
  const errors = await open(page);
  const id = await triangle(page);

  // Both buttons share the rotation field's row, inside the column.
  const rotation = (await page.getByLabel('Rotation', { exact: true }).boundingBox())!;
  const inner = await page
    .getByRole('complementary', { name: 'design' })
    .evaluate((column) => column.getBoundingClientRect().left + column.clientWidth);
  for (const name of ['Flip horizontal', 'Flip vertical']) {
    const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
    expect([box.width, box.height]).toEqual([26, 26]);
    expect(box.x).toBeGreaterThan(rotation.x + rotation.width);
    expect(box.x + box.width).toBeLessThanOrEqual(inner);
    const middle = rotation.y + rotation.height / 2;
    expect(Math.abs(box.y + box.height / 2 - middle)).toBeLessThan(4);
  }

  const undone = async () => {
    await ok(page, { type: 'undo' });
    expect(await points(page, id)).toEqual(START);
  };
  await page.getByTestId('flip-horizontal').click();
  expect(await points(page, id)).toEqual(HORIZONTAL);
  await undone();
  await page.getByTestId('flip-vertical').click();
  expect(await points(page, id)).toEqual(VERTICAL);
  await undone();
  await expect(page.getByTestId('flip-note')).toHaveCount(0);

  await canvas(page).focus();
  await page.keyboard.press('Shift+H');
  expect(await points(page, id)).toEqual(HORIZONTAL);
  await undone();
  await page.keyboard.press('Shift+V');
  expect(await points(page, id)).toEqual(VERTICAL);
  await undone();

  const box = (await canvas(page).boundingBox())!;
  for (const [item, expected] of [
    ['context-flip-horizontal', HORIZONTAL],
    ['context-flip-vertical', VERTICAL],
  ] as const) {
    await page.mouse.click(box.x + 175, box.y + 125, { button: 'right' });
    // V-117: the flips stand in the Arrange submenu.
    await page.getByTestId('context-sub-arrange').click();
    await page.getByTestId(item).click();
    expect(await points(page, id)).toEqual(expected);
    await undone();
  }
  expect(errors).toEqual([]);
});

test('V67-A07 a flipped image shows no note', async ({ page }) => {
  const errors = await open(page);
  const [image] = await ok(page, {
    type: 'insertImages',
    assets: [picture()],
    at: { x: 200, y: 200 },
  });
  await ok(page, { type: 'setSelection', ids: [image!] });
  await page.getByTestId('flip-horizontal').click();
  await expect(page.getByTestId('flip-note')).toHaveCount(0);
  await expect(page.getByTestId('property-refusal')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** Waits for the renderer; the smoke run skips the test without one. */
async function renderer(page: Page) {
  const smoke = test.info().project.name === 'smoke';
  const rendering = await page
    .waitForFunction(
      () =>
        (window as unknown as { __nextHostRenderer?: CaptureHook }).__nextHostRenderer !==
        undefined,
      undefined,
      { timeout: smoke ? 15_000 : 60_000 },
    )
    .then(
      () => true,
      () => false,
    );
  if (!rendering) {
    expect(smoke, 'the renderer started').toBe(true);
    test.skip(true, 'the smoke run had no renderer');
  }
}

test('V53-A07 the drawn triangle is mirrored', async ({ page }) => {
  const errors = await open(page);
  await renderer(page);
  await triangle(page);
  // One probe well inside each corner: top left, top right, bottom left, bottom right.
  const corners = [
    { x: 15, y: 15 },
    { x: 85, y: 15 },
    { x: 15, y: 85 },
    { x: 85, y: 85 },
  ];
  // The diagonal runs through two corners, so only the other two are compared.
  const drawn = async (indices: readonly [number, number]) => {
    const probes = await pixels(page, corners);
    return indices.map((i) => {
      const [r, g, b] = probes[i]!;
      return Math.hypot(r - 255, g, b) < 8;
    });
  };
  // The start covers the top right and not the bottom left.
  expect(await drawn([1, 2])).toEqual([true, false]);
  await page.getByTestId('flip-horizontal').click();
  expect(await drawn([0, 3])).toEqual([true, false]);
  await page.getByTestId('flip-vertical').click();
  expect(await drawn([1, 2])).toEqual([false, true]);
  await page.getByTestId('flip-horizontal').click();
  expect(await drawn([0, 3])).toEqual([false, true]);
  expect(errors).toEqual([]);
});

type Box = Readonly<{ x: number; y: number; width: number; height: number }>;
/** The colours of a box, a character per pixel: red `r`, blue `b`, anything else `.`. */
type Picture = readonly string[];

const pointsOf = (box: Box): Point[] =>
  Array.from({ length: box.width * box.height }, (_, i) => ({
    x: box.x + (i % box.width) + 0.5,
    y: box.y + Math.floor(i / box.width) + 0.5,
  }));

function picturesOf(boxes: readonly Box[], colours: readonly Rgb[]): Picture[] {
  let at = 0;
  return boxes.map(({ width, height }) =>
    Array.from({ length: height }, () => {
      const row = colours.slice(at, at + width);
      at += width;
      return row
        .map(([r, g, b]) => (r > 160 && g < 96 && b < 96 ? 'r' : b > 160 && r < 96 ? 'b' : '.'))
        .join('');
    }),
  );
}

/** The export of `id` as the Export button downloads it, drawn over white at page scale. */
async function exported(page: Page, id: string, format: 'png' | 'svg', at: readonly Point[]) {
  await ok(page, { type: 'setSelection', ids: [id] });
  await page.getByLabel('Export format').selectOption(format);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-button').click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  const type = format === 'png' ? 'image/png' : 'image/svg+xml';
  return page.evaluate(
    async ({ source, list }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.fillStyle = 'white';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      return list.map((p) => {
        const offset = (Math.floor(p.y) * canvas.width + Math.floor(p.x)) * 4;
        return [data[offset]!, data[offset + 1]!, data[offset + 2]!] as const;
      });
    },
    { source: `data:${type};base64,${Buffer.concat(chunks).toString('base64')}`, list: [...at] },
  );
}

/** The share of the pixels that are `colour` in one picture and not in the other. */
function difference(a: Picture, b: Picture, colour: 'r' | 'b'): number {
  let count = 0;
  a.forEach((row, y) =>
    [...row].forEach((value, x) => {
      if ((value === colour) !== (b[y]![x] === colour)) count += 1;
    }),
  );
  return count / (a.length * a[0]!.length);
}

const rightmost = (picture: Picture, colour: 'r' | 'b') =>
  Math.max(...picture.map((row) => row.lastIndexOf(colour)));

test('V67-A07 an image, a text and an instance are drawn and exported mirrored', async ({
  page,
}) => {
  const errors = await open(page);
  await renderer(page);
  // Everything stands in a board at the page origin, so export pixels are page points.
  const [board] = await ok(page, {
    type: 'createFrame',
    frame: { x: 0, y: 0, width: 400, height: 120 },
    fill: { r: 1, g: 1, b: 1, a: 1 },
    stroke: null,
  });
  const [image] = await ok(page, {
    type: 'insertImages',
    assets: [picture()],
    at: { x: 50, y: 60 },
  });
  // An F: its stem is on the left and its bars point right.
  const [text] = await ok(page, {
    type: 'createText',
    frame: { x: 120, y: 5, width: 100, height: 110 },
    sizing: 'fixed',
    runs: [{ text: 'F', family: 'Arial', size: 90, color: RED }],
  });
  await ok(page, { type: 'addEffect', ids: [text!], kind: 'dropShadow' });
  await ok(page, {
    type: 'setEffect',
    ids: [text!],
    index: 0,
    patch: { color: BLUE, offsetX: 6, offsetY: 0, radius: 0 },
  });
  // A symbol, off the board, of a triangle and a bar; its instance is on the board.
  const [symbol] = await ok(page, {
    type: 'createFrame',
    frame: { x: 0, y: 300, width: 100, height: 60 },
    fill: { r: 1, g: 1, b: 1, a: 1 },
    stroke: null,
  });
  await ok(page, {
    type: 'createPath',
    verbs: ['move', 'line', 'line', 'close'],
    points: [0, 300, 40, 300, 40, 340],
    fill: RED,
    stroke: null,
    parent: symbol!,
  });
  await ok(page, {
    type: 'createRectangle',
    frame: { x: 60, y: 340, width: 20, height: 20 },
    fill: BLUE,
    stroke: null,
    parent: symbol!,
  });
  await ok(page, { type: 'createSymbol', ids: [symbol!] });
  const [instance] = await ok(page, {
    type: 'createInstance',
    symbol: symbol!,
    frame: { x: 260, y: 30, width: 100, height: 60 },
  });
  await ok(page, {
    type: 'moveNodes',
    ids: [image!, text!, instance!],
    parent: board!,
    index: 0,
  });
  await ok(page, { type: 'setViewport', camera: { position: { x: -60, y: -60 }, zoom: 1 } });

  const names = ['image', 'text', 'instance'] as const;
  const boxes: Box[] = [
    { x: 20, y: 40, width: 60, height: 40 },
    { x: 120, y: 5, width: 100, height: 110 },
    { x: 260, y: 30, width: 100, height: 60 },
  ];
  const at = boxes.flatMap(pointsOf);
  // The canvas is read with nothing selected, so no outline covers the layers.
  const shots = async () => {
    await ok(page, { type: 'setSelection', ids: [] });
    return {
      canvas: picturesOf(boxes, await pixels(page, at)),
      png: picturesOf(boxes, await exported(page, board!, 'png', at)),
      svg: picturesOf(boxes, await exported(page, board!, 'svg', at)),
    };
  };
  // An inserted image decodes in the background, and frames until then are drawn without it.
  await ok(page, { type: 'setSelection', ids: [] });
  await expect
    .poll(
      async () =>
        picturesOf(boxes, await pixels(page, at)).every((shown) => rightmost(shown, 'r') >= 0),
      { message: 'every layer is on the canvas', timeout: 30_000 },
    )
    .toBe(true);
  const before = await shots();
  for (const axis of ['horizontal', 'vertical'] as const) {
    for (const id of [image!, text!, instance!]) {
      await ok(page, { type: 'setSelection', ids: [id] });
      await page.getByTestId(`flip-${axis}`).click();
      await expect(page.getByTestId('flip-note')).toHaveCount(0);
    }
    const after = await shots();
    for (const surface of ['canvas', 'png', 'svg'] as const) {
      boxes.forEach((_box, i) => {
        const label = `${names[i]!} on ${surface}, ${axis}`;
        const start = before[surface][i]!;
        const left = start.map((row) => [...row].reverse().join(''));
        const mirrored = axis === 'horizontal' ? left : [...left].reverse();
        const now = after[surface][i]!;
        expect(difference(start, left, 'r'), `${label}: asymmetric`).toBeGreaterThan(0.05);
        expect(difference(now, mirrored, 'r'), `${label}: red`).toBeLessThan(0.02);
        if (names[i] !== 'text') {
          expect(difference(now, mirrored, 'b'), `${label}: blue`).toBeLessThan(0.02);
          return;
        }
        // The shadow keeps its side: 6 px to the right of the glyph, never to its left.
        for (const shown of [start, now]) {
          const gap = rightmost(shown, 'b') - rightmost(shown, 'r');
          expect(Math.abs(gap - 6), `${label}: shadow`).toBeLessThanOrEqual(1);
        }
      });
    }
  }
  expect(errors).toEqual([]);
});

test('V67-A08 a click into a flipped text types at the clicked character', async ({ page }) => {
  const errors = await open(page);
  const [text] = await ok(page, {
    type: 'createText',
    frame: { x: 0, y: 0, width: 200, height: 60 },
    sizing: 'fixed',
    runs: [{ text: 'abcd', family: 'Arial', size: 40, color: RED }],
  });
  await ok(page, { type: 'setViewport', camera: { position: { x: -100, y: -100 }, zoom: 1 } });
  await ok(page, { type: 'setSelection', ids: [text!] });
  await page.getByTestId('flip-horizontal').click();
  const box = (await canvas(page).boundingBox())!;
  const written = () =>
    page.evaluate((id) => {
      const { document } = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
      const node = document.nodes[id]!;
      return node.type === 'text' ? node.runs.map((run) => run.text).join('') : '';
    }, text!);
  // The text now starts at the box's right edge.
  await page.mouse.dblclick(box.x + 100 + 190, box.y + 100 + 25);
  await page.waitForTimeout(600);
  await page.mouse.click(box.x + 100 + 197, box.y + 100 + 25);
  await page.keyboard.type('X');
  await expect.poll(written).toBe('Xabcd');
  await page.waitForTimeout(600);
  await page.mouse.click(box.x + 100 + 20, box.y + 100 + 25);
  await page.keyboard.type('Y');
  await expect.poll(written).toBe('XabcdY');
  expect(errors).toEqual([]);
});
