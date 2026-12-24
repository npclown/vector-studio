import { crc32, deflateSync } from 'node:zlib';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-68 contract (docs/plans/viz-v68-instance-image-fill-contract.md), V68-A06: in the studio with
// the V-37 fixture (`inst` at page frame (0, 100, 100 x 40), an instance of `sA`, which its red
// rectangle `rA` fills), choose an image file for a layer from "Layer overrides", change its scale
// mode, reset it, and paste an image style onto the instance, checking the presented canvas. Runs
// in playwright.v68-instance-image.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{
  width: number;
  devicePixelRatio: number;
  rgba: ArrayLike<number>;
}>;
type CaptureHook = Readonly<{ capture: () => Promise<Frame> }>;
type Rgb = readonly [number, number, number];

const BLUE: Rgb = [0, 0, 255];
const YELLOW: Rgb = [255, 255, 0];
const RED: Rgb = [255, 0, 0];
const BLACK: Rgb = [0, 0, 0];
const SIZE = 100;

/** A 100 x 100 PNG, blue on the left half and yellow on the right. */
function png(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.from([
    0,
    ...Array.from({ length: SIZE }, (_, x) => (x < SIZE / 2 ? BLUE : YELLOW)).flat(),
  ]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: SIZE }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const FILE = { name: 'halves.png', mimeType: 'image/png', buffer: png() };

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

async function state(page: Page) {
  const text = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, history } = editor.getSnapshot();
    const inst = document.nodes.inst as unknown as { overrides?: unknown };
    return JSON.stringify({
      overrides: inst.overrides ?? null,
      images: Object.keys(document.images ?? {}),
      undoDepth: history.undoDepth,
    });
  });
  return JSON.parse(text) as {
    overrides: Record<string, { fills: { paint: { image: string; scaleMode: string } }[] }> | null;
    images: string[];
    undoDepth: number;
  };
}

/** The presented colours at page points of the instance: near its left edge, then left and right. */
async function colours(page: Page): Promise<Rgb[]> {
  return page.evaluate(async () => {
    const hooks = window as unknown as { __p5Host: Hook; __nextHostRenderer: CaptureHook };
    const { position, zoom } = hooks.__p5Host.editor.getSnapshot().viewport;
    const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
    if (frame === null) return [];
    return [10, 35, 65].map((x) => {
      const px = Math.floor((x - position.x) * zoom * frame.devicePixelRatio);
      const py = Math.floor((120 - position.y) * zoom * frame.devicePixelRatio);
      const offset = (py * frame.width + px) * 4;
      return [frame.rgba[offset]!, frame.rgba[offset + 1]!, frame.rgba[offset + 2]!] as const;
    });
  });
}
const shows = (page: Page, expected: readonly Rgb[]) =>
  expect.poll(() => colours(page), { timeout: 60_000 }).toEqual(expected);

test('V68-A06 choose, scale and reset a layer image, and paste an image style', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio&fixture=v37-variants');
  await page.waitForFunction(
    () => {
      const hooks = window as unknown as { __p5Host?: Hook; __nextHostRenderer?: CaptureHook };
      return (
        hooks.__p5Host?.editor.getSnapshot().document.nodes.inst !== undefined &&
        hooks.__nextHostRenderer !== undefined
      );
    },
    undefined,
    { timeout: 60_000 },
  );
  await shows(page, [RED, RED, RED]);

  // Focus the layer from the panel's list and choose a file for it.
  await ok(page, { type: 'setSelection', ids: ['inst'] });
  await page.getByTestId('instance-layer-rA').click();
  const start = await state(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('layer-fill-image-choose').click();
  await (await chooser).setFiles(FILE);
  const mode = page.getByLabel('Layer fill scale mode');
  await expect(mode).toHaveValue('fill');
  await expect(page.getByTestId('layer-fill-image-thumbnail')).toBeVisible();
  const chosen = await state(page);
  expect(chosen.undoDepth).toBe(start.undoDepth + 1);
  expect(chosen.images).toHaveLength(1);
  expect(chosen.overrides!.rA!.fills[0]!.paint.image).toBe(chosen.images[0]);
  await shows(page, [BLUE, BLUE, YELLOW]);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('layer-image.png') });

  // Fit: the 40 x 40 image is centred, and the page shows beside it.
  await mode.selectOption('fit');
  await shows(page, [BLACK, BLUE, YELLOW]);
  expect((await state(page)).undoDepth).toBe(start.undoDepth + 2);

  // Reset: the component's red again, and the image is gone from the document.
  await page
    .getByTestId('layer-controls')
    .getByRole('button', { name: 'Reset', exact: true })
    .click();
  await shows(page, [RED, RED, RED]);
  expect(await state(page)).toMatchObject({ overrides: null, images: [] });

  // Undo brings the image back; Remove fill leaves the layer without one.
  await ok(page, { type: 'undo' });
  await shows(page, [BLACK, BLUE, YELLOW]);
  await page.getByTestId('layer-fill-remove').click();
  await shows(page, [BLACK, BLACK, BLACK]);
  await ok(page, { type: 'undo' });

  // An image style pasted onto the instance fills the component's background, seen with the
  // rectangle above it hidden.
  const [plain] = await ok(page, {
    type: 'createRectangle',
    frame: { x: 0, y: 300, width: 100, height: 40 },
  });
  const paint = (await state(page)).overrides!.rA!.fills[0]!.paint;
  await ok(page, {
    type: 'setStyle',
    ids: [plain!],
    style: { fill: { ...paint, scaleMode: 'fill' } } as never,
  });
  await ok(page, { type: 'resetInstanceOverrides', id: 'inst' });
  await ok(page, {
    type: 'setInstanceOverride',
    id: 'inst',
    node: 'rA',
    props: { visible: false },
  });
  await shows(page, [BLACK, BLACK, BLACK]);
  await ok(page, { type: 'setSelection', ids: [plain!] });
  const canvas = page.locator('[data-testid="studio-canvas"] canvas').first();
  await canvas.focus();
  await page.keyboard.press('ControlOrMeta+Alt+c');
  await ok(page, { type: 'setSelection', ids: ['inst'] });
  await page.keyboard.press('ControlOrMeta+Alt+v');
  await shows(page, [BLUE, BLUE, YELLOW]);
  expect((await state(page)).overrides!.sA!.fills[0]!.paint).toEqual({
    ...paint,
    scaleMode: 'fill',
  });

  // A document that lost the image: no thumbnail, and a refused edit shows its code.
  await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { images: _images, ...lost } = structuredClone(editor.getSnapshot().document);
    void _images;
    delete (lost.nodes as Record<string, unknown>)[lost.pages[0]!.children.at(-1)!];
    const page = { ...lost.pages[0]!, children: lost.pages[0]!.children.slice(0, -1) };
    editor.execute({ type: 'loadDocument', document: { ...lost, pages: [page] } });
  });
  expect((await state(page)).images).toEqual([]);
  await ok(page, { type: 'setSelection', ids: ['inst'] });
  await page.getByTestId('instance-layer-sA').click();
  await expect(page.getByTestId('layer-fill-image-thumbnail')).toHaveCount(0);
  await mode.selectOption('fit');
  await expect(page.getByTestId('property-refusal')).toContainText('editor.image-invalid');
  expect(errors).toEqual([]);
});
