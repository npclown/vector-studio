import type { TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  TEXT_CLIP_LAYER_SHADER,
  TEXT_CLIP_SHADER,
  TEXT_LAYER_SHADER,
  TEXT_SHADER,
} from '../../packages/renderer-webgpu/src/text-pipeline.js';
import {
  button,
  canvasInk,
  exportInk,
  LEFT,
  open,
  run,
  setup,
  TOP,
  type Hook,
} from '../support/text-style-page.js';

// V-49 contract (docs/plans/viz-v49-text-styles-contract.md), V49-A7: in the studio, bold, italic
// and underline by key and by button, at a selection and at a caret, checked in the document, a PNG
// export and, in the headed projects, the pixels of the WebGPU canvas. Runs in
// playwright.v49-text-styles.config.ts.

/** The node's runs as [text, flags]. */
async function runs(page: Page, id: string) {
  return page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const node = editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
    return node.runs.map((entry) => [
      entry.text,
      [
        entry.weight === 700 ? 'bold' : '',
        entry.italic === true ? 'italic' : '',
        entry.underline === true ? 'underline' : '',
      ]
        .filter((flag) => flag !== '')
        .join(' '),
    ]);
  }, id);
}

test('V49-A7 keys and buttons restyle a selection; canvas and export both draw it', async ({
  page,
}) => {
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

  const layout = await page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.query({ type: 'textLayout', id: nodeId })!;
    return { baseline: value.clusters[0]!.y, width: value.width, scale: devicePixelRatio };
  }, id);
  for (const source of ['canvas', 'exported'] as const) {
    const plain = results.plain[source];
    if (plain === null) continue;
    const bold = results.bold![source]!;
    const italic = results.italic![source]!;
    const underline = results.underline![source]!;
    expect(plain.total, source).toBeGreaterThan(100);
    expect(plain.bar, source).toBeNull();
    expect(bold.total, source).toBeGreaterThan(plain.total * 1.15);
    expect(Math.abs(italic.total - plain.total), source).toBeGreaterThan(1);
    // V49-R1: 0.08 × 60 = 4.8 under the baseline, 0.06 × 60 = 3.6 high, as wide as the text.
    const bar = underline.bar!;
    expect(Math.abs(bar.top - (layout.baseline + 4.8)), source).toBeLessThanOrEqual(1);
    const height = source === 'canvas' ? Math.round(3.6 * layout.scale) : 3;
    expect(Math.abs(bar.rows - height), source).toBeLessThanOrEqual(source === 'canvas' ? 0 : 1);
    expect(Math.abs(bar.left), source).toBeLessThanOrEqual(1);
    expect(Math.abs(bar.right - layout.width), source).toBeLessThanOrEqual(1);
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

test('V49-A7 a button pressed from a panel field commits the field first', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  await page.getByLabel('Font size', { exact: true }).fill('30');
  await button(page, 'bold').click();
  expect(await runs(page, id)).toEqual([['HHHH', 'bold']]);
  const size = await page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return (editor.query({ type: 'node', id: nodeId }) as TextNodeV8).runs[0]!.size;
  }, id);
  expect(size).toBe(30);
  expect(errors).toEqual([]);
});

test('V49-A7 a pending text node takes a style from the panel', async ({ page }) => {
  const errors = await open(page);
  await run(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
  await run(page, { type: 'setTool', tool: 'text' });
  await page.locator('[data-testid="canvas-host"] canvas').click({ position: { x: LEFT, y: TOP } });
  await button(page, 'bold').click();
  await expect(button(page, 'bold')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.type('ab');
  const id = await page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().selection[0]!,
  );
  expect(await runs(page, id)).toEqual([['ab', 'bold']]);
  expect(errors).toEqual([]);
});

/** V49-R4's record of a bar at `(x, y)` with the width and height vectors `X` and `Y`. */
function record([x, y]: number[], [xx, xy]: number[], [yx, yy]: number[]): number[] {
  const X = Math.hypot(xx!, xy!);
  const Y = Math.hypot(yx!, yy!);
  const [ux, uy, vx, vy] = [xx! / X, xy! / X, yx! / Y, yy! / Y];
  const origin = [x! - ux - vx, y! - uy - vy];
  const axes = [xx! + 2 * ux, xy! + 2 * uy, yx! + 2 * vx, yy! + 2 * vy];
  return [...origin, ...axes, 0, 0, X + 2, Y + 2, 0, 2, 1, 1, 1, 1];
}

// V49-A4: the four WGSL variants compile, and the solid mode covers the bar's area at 1x and 4x.
test('V49-A4 the solid mode compiles and has the box-filter coverage', async ({ page }) => {
  await page.goto('/?test=1&layout=studio');
  const bars = {
    snapped: { record: record([5, 5], [10, 0], [0, 3]), area: 30 },
    thin: { record: record([4.3, 6.2], [9.5, 0], [0, 0.6]), area: 5.7 },
    flipped: { record: record([15.25, 9], [-10, 0], [0, -1.5]), area: 15 },
    rotated: { record: record([6, 6], [8.66, 5], [-1, 1.732]), area: 20 },
  };
  const out = await page.evaluate(
    async ({ sources, records }) => {
      const adapter = await navigator.gpu?.requestAdapter();
      if (adapter == null) return null;
      const device = await adapter.requestDevice();
      const messages: string[] = [];
      for (const code of sources) {
        const info = await device.createShaderModule({ code }).getCompilationInfo();
        messages.push(...info.messages.map((entry) => `${entry.type}: ${entry.message}`));
      }
      const extent = 24;
      const code = sources[0]!;
      const module = device.createShaderModule({ code });
      const layout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: 3, buffer: { type: 'read-only-storage' } },
          { binding: 1, visibility: 2, texture: {} },
          { binding: 2, visibility: 2, sampler: {} },
          { binding: 3, visibility: 3, buffer: { type: 'uniform' } },
        ],
      });
      const texture = device.createTexture({ size: [4, 4], format: 'r8unorm', usage: 4 });
      const target = device.createBuffer({ size: 16, usage: 0x48 });
      device.queue.writeBuffer(target, 0, new Float32Array([extent, extent, 0, 0]));
      const pixels: number[][] = [];
      for (const values of records) {
        for (const count of [1, 4]) {
          const pipeline = device.createRenderPipeline({
            layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
            vertex: { module, entryPoint: 'textVertexMain' },
            fragment: {
              module,
              entryPoint: 'textFragmentMain',
              targets: [{ format: 'rgba8unorm' }],
            },
            multisample: { count },
          });
          const instances = device.createBuffer({ size: 64, usage: 0x88 });
          device.queue.writeBuffer(instances, 0, new Float32Array(values));
          const group = device.createBindGroup({
            layout,
            entries: [
              { binding: 0, resource: { buffer: instances } },
              { binding: 1, resource: texture.createView() },
              { binding: 2, resource: device.createSampler() },
              { binding: 3, resource: { buffer: target } },
            ],
          });
          const size = [extent, extent];
          const single = device.createTexture({ size, format: 'rgba8unorm', usage: 0x11 });
          const multi =
            count === 1
              ? null
              : device.createTexture({ size, format: 'rgba8unorm', sampleCount: 4, usage: 0x10 });
          const encoder = device.createCommandEncoder();
          const pass = encoder.beginRenderPass({
            colorAttachments: [
              {
                view: (multi ?? single).createView(),
                ...(multi === null ? {} : { resolveTarget: single.createView() }),
                loadOp: 'clear',
                storeOp: 'store',
              },
            ],
          });
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, group);
          pass.draw(6);
          pass.end();
          const read = device.createBuffer({ size: 256 * extent, usage: 9 });
          encoder.copyTextureToBuffer(
            { texture: single },
            { buffer: read, bytesPerRow: 256 },
            size,
          );
          device.queue.submit([encoder.finish()]);
          await read.mapAsync(1);
          const bytes = new Uint8Array(read.getMappedRange());
          pixels.push(
            Array.from(
              { length: extent * extent },
              (_, index) => bytes[Math.floor(index / extent) * 256 + (index % extent) * 4]! / 255,
            ),
          );
        }
      }
      device.destroy();
      return { messages, pixels };
    },
    {
      sources: [TEXT_SHADER, TEXT_CLIP_SHADER, TEXT_LAYER_SHADER, TEXT_CLIP_LAYER_SHADER],
      records: Object.values(bars).map((bar) => bar.record),
    },
  );
  if (out === null) throw new Error('no WebGPU adapter');
  expect(out.messages).toEqual([]);
  Object.entries(bars).forEach(([name, { area }], index) => {
    const single = out.pixels[index * 2]!;
    const multi = out.pixels[index * 2 + 1]!;
    const sum = single.reduce((total, value) => total + value, 0);
    expect(Math.abs(sum - area), name).toBeLessThan(area * 0.02);
    const apart = Math.max(...single.map((value, at) => Math.abs(value - multi[at]!)));
    expect(apart, name).toBeLessThanOrEqual(2 / 255);
  });
  // Snapped: whole pixels, 10 × 3 at (5, 5).
  const full = out.pixels[0]!.flatMap((value, at) =>
    value > 0 ? [[at % 24, Math.floor(at / 24)]] : [],
  );
  expect(full).toHaveLength(30);
  expect([full[0], full.at(-1)]).toEqual([
    [5, 5],
    [14, 7],
  ]);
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
