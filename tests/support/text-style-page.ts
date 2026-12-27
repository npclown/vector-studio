import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// The studio page of the V-49 and V-70 headed specs: one black "HHHH" text, and its ink in the
// WebGPU canvas and in a PNG export.

export type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{
  width: number;
  height: number;
  devicePixelRatio: number;
  rgba: Uint8Array;
}>;
type Capture = Readonly<{ capture: () => Promise<Frame> }>;

export const SIZE = 60;
export const LEFT = 200;
export const TOP = 200;

/** Opens the studio; `query` adds parameters, as `&persist=1`. */
export async function open(page: Page, query = '') {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/?test=1&layout=studio${query}`);
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
  return errors;
}

export async function run(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** A black "HHHH" on a white page at (200, 200), zoom 1, in edit mode with everything selected. */
export async function setup(page: Page): Promise<string> {
  await run(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
  const panel = page.getByTestId('canvas-panel');
  const background = panel.getByLabel('Canvas background', { exact: true });
  await background.fill('#ffffff');
  await background.press('Enter');
  const [id] = await run(page, {
    type: 'createText',
    frame: { x: LEFT, y: TOP, width: 0, height: 0 },
    runs: [{ text: 'HHHH', family: 'Arial', size: SIZE, color: { r: 0, g: 0, b: 0, a: 1 } }],
    sizing: 'autoWidth',
  });
  await run(page, { type: 'setTool', tool: 'select' });
  const canvas = page.locator('[data-testid="canvas-host"] canvas');
  await canvas.dblclick({ position: { x: LEFT + 20, y: TOP + SIZE / 2 } });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().textEdit?.id ??
          null,
      ),
    )
    .toBe(id);
  await page.keyboard.press('Control+a');
  return id!;
}

/** The underline bar: its rows, and its ends on the middle row, in page units from the text box. */
type Bar = Readonly<{ top: number; rows: number; left: number; right: number }>;
type Ink = Readonly<{
  /** Total ink in the text box, in px of full coverage at DPR 1. */
  total: number;
  /** The rows black over the middle of the text's width, or null; `rows` counts device rows. */
  bar: Bar | null;
}>;

/** The ink of the text box in a captured frame, read outside edit mode and selection. */
function inkOf(rgba: ArrayLike<number>, width: number, scale: number, x0: number, y0: number): Ink {
  const columns = Math.floor(190 * scale);
  const rows = Math.floor(SIZE * 1.3 * scale);
  const at = (x: number, y: number) => 1 - rgba[((y0 + y) * width + x0 + x) * 4]! / 255;
  let total = 0;
  const bars: number[] = [];
  for (let y = 0; y < rows; y += 1) {
    let black = true;
    for (let x = 0; x < columns; x += 1) {
      const ink = at(x, y);
      total += ink;
      if (x > 10 * scale && x < 140 * scale && ink < 0.98) black = false;
    }
    if (black) bars.push(y);
  }
  let bar: Bar | null = null;
  if (bars.length > 0) {
    // One bar: its rows touch.
    expect(bars.at(-1)! - bars[0]!).toBe(bars.length - 1);
    const middle = bars[Math.floor(bars.length / 2)]!;
    const inked = Array.from({ length: columns }, (_, x) => x).filter((x) => at(x, middle) > 0.5);
    expect(inked.length).toBe(inked.at(-1)! - inked[0]! + 1);
    bar = {
      top: bars[0]! / scale,
      rows: bars.length,
      left: inked[0]! / scale,
      right: (inked.at(-1)! + 1) / scale,
    };
  }
  return { total: total / (scale * scale), bar };
}

/** RGBA rows; `scale` is device px per page unit. */
export type Pixels = Readonly<{ rgba: ArrayLike<number>; width: number; scale: number }>;

/** The canvas's pixels, or null in the smoke project (no WebGPU canvas). */
export async function canvasPixels(page: Page): Promise<Pixels | null> {
  if (test.info().project.name === 'smoke') return null;
  const frame = await page.evaluate(async () => {
    const hook = (window as unknown as { __nextHostRenderer: Capture }).__nextHostRenderer;
    await new Promise((resolve) => setTimeout(resolve, 300));
    for (let attempt = 0; ; attempt += 1) {
      try {
        const value = await hook.capture();
        let text = '';
        for (let at = 0; at < value.rgba.length; at += 8192) {
          text += String.fromCharCode(...value.rgba.subarray(at, at + 8192));
        }
        return { width: value.width, scale: value.devicePixelRatio, base64: btoa(text) };
      } catch (error) {
        if (attempt >= 60 || !String(error).includes('not-ready')) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  });
  return { rgba: Buffer.from(frame.base64, 'base64'), width: frame.width, scale: frame.scale };
}

/** The canvas's ink, or null in the smoke project (no WebGPU canvas). */
export async function canvasInk(page: Page): Promise<Ink | null> {
  const pixels = await canvasPixels(page);
  if (pixels === null) return null;
  const { rgba, width, scale } = pixels;
  return inkOf(rgba, width, scale, Math.round(LEFT * scale), Math.round(TOP * scale));
}

/** The top left `width` × `height` px of a 1x PNG export of the selection, on white. */
export async function exportPixels(page: Page, width: number, height: number): Promise<Pixels> {
  await page.getByLabel('Export format').selectOption('png');
  await page.getByLabel('Export scale').selectOption('1');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-button').click(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const rgba = await page.evaluate(
    async ([base64, w, h]) => {
      const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([data], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, w, h);
      context.drawImage(bitmap, 0, 0);
      return [...context.getImageData(0, 0, w, h).data];
    },
    [Buffer.concat(chunks).toString('base64'), width, height] as const,
  );
  return { rgba, width, scale: 1 };
}

/** The ink of a 1x PNG export of the selection, composited on white. */
export async function exportInk(page: Page): Promise<Ink> {
  const { rgba, width } = await exportPixels(page, 200, 100);
  return inkOf(rgba, width, 1, 0, 0);
}

export const button = (page: Page, key: string) => page.getByTestId(`text-${key}`);

export type Box = Readonly<{ left: number; right: number; top: number; bottom: number }>;

/** The bounds of the ink in a part of the text box, in page units from the box, or null. */
export function inkBox(pixels: Pixels, origin: readonly [number, number], part: Box): Box | null {
  const { rgba, width, scale } = pixels;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let y = Math.round(part.top * scale); y < Math.round(part.bottom * scale); y += 1) {
    for (let x = Math.round(part.left * scale); x < Math.round(part.right * scale); x += 1) {
      const px = Math.round(origin[0] * scale) + x;
      const py = Math.round(origin[1] * scale) + y;
      if (rgba[(py * width + px) * 4]! < 128) {
        xs.push(x);
        ys.push(y);
      }
    }
  }
  if (xs.length === 0) return null;
  const bound = (values: number[]) =>
    values.reduce(([low, high], v) => [Math.min(low!, v), Math.max(high!, v)], [Infinity, -1]);
  const [left, right] = bound(xs);
  const [top, bottom] = bound(ys);
  return {
    left: left! / scale,
    right: (right! + 1) / scale,
    top: top! / scale,
    bottom: (bottom! + 1) / scale,
  };
}
