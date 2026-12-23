import type { Command, Editor, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-49 contract (docs/plans/viz-v49-text-styles-contract.md), V49-A7: in the studio, bold, italic
// and underline by key and by button, at a selection and at a caret, checked in the document, a PNG
// export and, in the headed projects, the pixels of the WebGPU canvas. Runs in
// playwright.v49-text-styles.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{
  width: number;
  height: number;
  devicePixelRatio: number;
  rgba: Uint8Array;
}>;
type Capture = Readonly<{ capture: () => Promise<Frame> }>;

const SIZE = 60;
const LEFT = 200;
const TOP = 200;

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

async function run(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** The node's runs as [text, flags]. */
async function runs(page: Page, id: string) {
  return page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const node = editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
    return node.runs.map((entry) => [
      entry.text,
      [
        entry.bold === true ? 'bold' : '',
        entry.italic === true ? 'italic' : '',
        entry.underline === true ? 'underline' : '',
      ]
        .filter((flag) => flag !== '')
        .join(' '),
    ]);
  }, id);
}

/** A black "HHHH" on a white page at (200, 200), zoom 1, in edit mode with everything selected. */
async function setup(page: Page): Promise<string> {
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

type Ink = Readonly<{
  /** Total ink in the text box, in px of full coverage at DPR 1. */
  total: number;
  /** Rows, in page units from the box top, that are black over the middle of the text's width. */
  bars: readonly number[];
}>;

/** The ink of the text box in a captured frame, read outside edit mode and selection. */
function inkOf(rgba: ArrayLike<number>, width: number, scale: number, x0: number, y0: number): Ink {
  const columns = Math.floor(150 * scale);
  const rows = Math.floor(SIZE * 1.3 * scale);
  let total = 0;
  const bars: number[] = [];
  for (let y = 0; y < rows; y += 1) {
    let black = true;
    for (let x = 0; x < columns; x += 1) {
      const offset = ((y0 + y) * width + x0 + x) * 4;
      const ink = 1 - rgba[offset]! / 255;
      total += ink;
      if (x > 10 * scale && x < 140 * scale && ink < 0.98) black = false;
    }
    if (black) bars.push(y / scale);
  }
  return { total: total / (scale * scale), bars };
}

/** The canvas's ink, or null in the smoke project (no WebGPU canvas). */
async function canvasInk(page: Page): Promise<Ink | null> {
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
  const rgba = Buffer.from(frame.base64, 'base64');
  const { scale } = frame;
  return inkOf(rgba, frame.width, scale, Math.round(LEFT * scale), Math.round(TOP * scale));
}

/** The ink of a 1x PNG export of the selection, composited on white. */
async function exportInk(page: Page): Promise<Ink> {
  await page.getByLabel('Export format').selectOption('png');
  await page.getByLabel('Export scale').selectOption('1');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-button').click(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const image = await page.evaluate(async (base64: string) => {
    const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([data], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 100;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, 200, 100);
    context.drawImage(bitmap, 0, 0);
    return [...context.getImageData(0, 0, 200, 100).data];
  }, Buffer.concat(chunks).toString('base64'));
  return inkOf(image, 200, 1, 0, 0);
}

const button = (page: Page, key: string) => page.getByTestId(`text-${key}`);

test('V49-A7 keys and buttons restyle a selection; canvas and export agree', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  const measure = async () => {
    await run(page, { type: 'exitTextEdit' });
    await run(page, { type: 'setSelection', ids: [] });
    const canvas = await canvasInk(page);
    await run(page, { type: 'setSelection', ids: [id] });
    const exported = await exportInk(page);
    return { canvas, exported };
  };
  const results: Record<string, Awaited<ReturnType<typeof measure>>> = {};

  await expect(button(page, 'bold')).toHaveAttribute('aria-pressed', 'false');
  // In edit mode, by key.
  await page.keyboard.press('Control+b');
  expect(await runs(page, id)).toEqual([['HHHH', 'bold']]);
  await expect(button(page, 'bold')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+b');
  // By button: focus and the text selection stay on the canvas, so Ctrl+U still reaches it.
  await button(page, 'italic').click();
  expect(await runs(page, id)).toEqual([['HHHH', 'italic']]);
  await page.keyboard.press('Control+u');
  expect(await runs(page, id)).toEqual([['HHHH', 'italic underline']]);
  await expect(button(page, 'italic')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'underline')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'italic').click();
  await button(page, 'underline').click();
  expect(await runs(page, id)).toEqual([['HHHH', '']]);

  results.plain = await measure();
  // Outside edit mode, on the selected node, by button.
  for (const key of ['bold', 'italic', 'underline']) {
    await button(page, key).click();
    expect(await runs(page, id)).toEqual([['HHHH', key]]);
    results[key] = await measure();
    await button(page, key).click();
  }
  await test.info().attach('ink', { body: JSON.stringify(results, null, 1) });

  for (const source of ['canvas', 'exported'] as const) {
    const plain = results.plain[source];
    if (plain === null) continue;
    const bold = results.bold![source]!;
    const italic = results.italic![source]!;
    const underline = results.underline![source]!;
    expect(plain.total, source).toBeGreaterThan(100);
    expect(plain.bars, source).toEqual([]);
    expect(bold.total, source).toBeGreaterThan(plain.total * 1.15);
    expect(Math.abs(italic.total - plain.total), source).toBeGreaterThan(1);
    // The bar is 0.06 × 60 = 3.6 px, 4.8 px under the baseline: 3 or 4 full rows.
    const rows = underline.bars.length;
    expect(rows, source).toBeGreaterThanOrEqual(2);
    // A 72 px line box (1.2 × 60): the baseline is near 0.95 × 60 with Arial's ascent.
    expect(underline.bars[0]!, source).toBeGreaterThan(SIZE * 0.95);
    expect(underline.bars[0]!, source).toBeLessThan(SIZE * 1.2);
  }
  expect(errors).toEqual([]);
});

test('V49-A7 a caret takes a typing style, in the panel and in the next text', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  await page.keyboard.press('End');
  await page.keyboard.press('Control+b');
  await expect(button(page, 'bold')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'underline').click();
  await expect(button(page, 'underline')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.type('ab');
  expect(await runs(page, id)).toEqual([
    ['HHHH', ''],
    ['ab', 'bold underline'],
  ]);
  await page.keyboard.press('Control+a');
  await expect(button(page, 'bold')).toHaveAttribute('aria-pressed', 'mixed');
  await page.keyboard.press('Control+b');
  expect(await runs(page, id)).toEqual([
    ['HHHH', 'bold'],
    ['ab', 'bold underline'],
  ]);
  await page.keyboard.press('Control+z');
  expect(await runs(page, id)).toEqual([
    ['HHHH', ''],
    ['ab', 'bold underline'],
  ]);
  expect(errors).toEqual([]);
});

// The raster port (canvas-glyph-raster.ts) sizes a bitmap by the measured ink box plus 2 px. A
// synthesized bold or slanted face must not paint outside that box, or its glyphs would be cut.
test('V49-A7 synthesized faces stay inside the measured ink box', async ({ page }) => {
  await page.goto('/?test=1&layout=studio');
  const cut = await page.evaluate(() => {
    const extent = 700;
    const pen = 200;
    const canvas = new OffscreenCanvas(extent, extent);
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    const found: string[] = [];
    let inked = 0;
    for (const family of ['"Arial"', '"Malgun Gothic"', '"Times New Roman"', 'sans-serif']) {
      for (const face of ['', 'bold ', 'italic ', 'italic bold ']) {
        for (const size of [12, 16.25, 60, 256]) {
          for (const text of ['H', 'f', 'j', 'W', 'g', '한', '를', '/']) {
            context.clearRect(0, 0, extent, extent);
            context.font = `${face}${size}px ${family}`;
            const box = context.measureText(text);
            context.fillText(text, pen, 400);
            const { data } = context.getImageData(0, 0, extent, extent);
            const left = pen - Math.ceil(box.actualBoundingBoxLeft) - 2;
            const right = pen + Math.ceil(box.actualBoundingBoxRight) + 2;
            const top = 400 - Math.ceil(box.actualBoundingBoxAscent) - 2;
            const bottom = 400 + Math.ceil(box.actualBoundingBoxDescent) + 2;
            let outside = false;
            for (let y = 0; y < extent; y += 1) {
              for (let x = 0; x < extent; x += 1) {
                if (data[(y * extent + x) * 4 + 3] === 0) continue;
                inked += 1;
                if (x < left || x >= right || y < top || y >= bottom) outside = true;
              }
            }
            if (outside) found.push(`${context.font} ${text}`);
          }
        }
      }
    }
    return { found, inked };
  });
  expect(cut.inked).toBeGreaterThan(0);
  expect(cut.found).toEqual([]);
});
