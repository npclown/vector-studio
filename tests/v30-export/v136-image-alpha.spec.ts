import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import type { Command, ImageAssetInput } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import type { OracleImage } from '../support/e41-effect-oracle.js';
import { addEffects, exportFile, ok, openStudio, pixels } from './support.js';

// V-136 (docs/plans/viz-v32-image-contract.md, V136-A01): a half-transparent image keeps its colour
// where an export shows it larger than its pixels. The image has one colour, so whatever a browser
// does to enlarge it, each pixel is that colour times the pixel's own alpha. Runs in
// playwright.v30-export.config.ts. Only a canvas on a real GPU showed the fault.

test.beforeEach(({ page }) => openStudio(page));

const COLOR = [20, 60, 220] as const;

/** 80 × 60 px of `COLOR`, its alpha falling evenly from 1 at the left to 1/4 at the right. */
async function image(page: Page): Promise<ImageAssetInput> {
  const data = await page.evaluate((color) => {
    const canvas = document.createElement('canvas');
    canvas.width = 80;
    canvas.height = 60;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    const drawn = context.createImageData(80, 60);
    for (let at = 0; at < 80 * 60; at += 1) {
      const alpha = Math.round(255 * (1 - (0.75 * (at % 80)) / 79));
      drawn.data.set([...color, alpha], at * 4);
    }
    context.putImageData(drawn, 0, 0);
    return canvas.toDataURL('image/png').split(',')[1]!;
  }, COLOR);
  const key = createHash('sha256').update(Buffer.from(data, 'base64')).digest('hex');
  return { key, mimeType: 'image/png', width: 80, height: 60, data };
}

type Scene = Readonly<{
  frame: object;
  rotation?: number;
  scaleMode: 'fill' | 'fit' | 'stretch' | 'tile';
  then?: (page: Page, id: string) => Promise<unknown>;
  /** The limit for PNG and PDF where a blur adds its own rounding; 2/255 elsewhere. */
  limit?: number;
}>;
const SCENES: Readonly<Record<string, Scene>> = {
  stretch: { frame: { x: 0, y: 0, width: 160, height: 120 }, scaleMode: 'stretch' },
  'fill, turned': {
    frame: { x: 0, y: 0, width: 120, height: 120 },
    rotation: 0.3,
    scaleMode: 'fill',
  },
  'cropped and flipped': {
    frame: { x: 0, y: 0, width: 120, height: 60 },
    scaleMode: 'fill',
    then: async (page, id) => {
      await ok(page, {
        type: 'setImagePaint',
        ids: [id],
        crop: { x: 0.8, y: 0.1, zoom: 1.5 },
      });
      await ok(page, { type: 'flipNodes', ids: [id], axis: 'horizontal' });
    },
  },
  fit: { frame: { x: 0, y: 0, width: 120, height: 140 }, scaleMode: 'fit' },
  'fit, blurred': {
    frame: { x: 0, y: 0, width: 120, height: 140 },
    scaleMode: 'fit',
    then: (page, id) => addEffects(page, id, [{ kind: 'layerBlur', radius: 6 }]),
    limit: 3,
  },
  tile: {
    frame: { x: 0, y: 0, width: 200, height: 150 },
    scaleMode: 'tile',
    then: (page, id) => ok(page, { type: 'setImagePaint', ids: [id], scale: 2 }),
  },
};

/** The images with a soft mask in a PDF, as RGB and alpha bytes. */
function masked(file: Buffer): { color: Buffer; alpha: Buffer }[] {
  const raw = file.toString('latin1');
  const stream = (id: string) => {
    const at = raw.indexOf(`\n${id} 0 obj`);
    const from = raw.indexOf('stream\n', at) + 7;
    const length = Number(/\/Length (\d+)/.exec(raw.slice(at, from))![1]);
    return inflateSync(file.subarray(from, from + length));
  };
  return [...raw.matchAll(/\n(\d+) 0 obj\n?<<[^\n]*\/SMask (\d+) 0 R/g)].map(
    ([, color, alpha]) => ({
      color: stream(color!),
      alpha: stream(alpha!),
    }),
  );
}

/** A JPEG of the layer against `COLOR` laid on white by the PNG's alpha, away from edges. */
async function jpegOf(page: Page, id: string, scale: number, png: OracleImage) {
  const { width, height, data } = png;
  const jpeg = await pixels(page, await exportFile(page, id, 'jpg', scale));
  expect([jpeg.width, jpeg.height]).toEqual([width, height]);
  const around = [-16, 0, 16];
  const painted = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3]! > 0.2;
  let worst = 0;
  let seen = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!around.every((dy) => around.every((dx) => painted(x + dx, y + dy)))) continue;
      seen += 1;
      const at = (y * width + x) * 4;
      COLOR.forEach((value, c) => {
        const wanted = 255 - (255 - value) * data[at + 3]!;
        worst = Math.max(worst, Math.abs(jpeg.data[at + c]! * 255 - wanted));
      });
    }
  }
  expect(seen).toBeGreaterThan(20_000);
  return { what: `JPEG ${scale}x`, worst, limit: 6 };
}

for (const [name, scene] of Object.entries(SCENES)) {
  test(`V136-A01 ${name}`, async ({ page }) => {
    const id = await ok(page, {
      type: 'createRectangle',
      frame: scene.frame,
      fill: { r: 1, g: 1, b: 1, a: 1 },
      stroke: null,
      rotation: scene.rotation ?? 0,
    } as Command);
    const { scaleMode } = scene;
    await ok(page, {
      type: 'setImageFill',
      ids: [id],
      asset: await image(page),
      scaleMode,
    });
    await scene.then?.(page, id);

    const limit = scene.limit ?? 2;
    /**
     * The scales or pictures with their worst difference and the limit it is held to. For PNG and
     * PDF, `over` is the share of painted pixels over 2, at most one in 10,000.
     */
    const readings: { what: string; worst: number; limit: number; over?: number }[] = [];
    for (const scale of [1, 2, 3, 4]) {
      const png = await pixels(page, await exportFile(page, id, 'png', scale));
      let worst = 0;
      let painted = 0;
      let over = 0;
      for (let at = 0; at < png.data.length; at += 4) {
        const alpha = png.data[at + 3]!;
        if (alpha > 0) painted += 1;
        const errors = COLOR.map((value, c) => Math.abs(png.data[at + c]! * 255 - value * alpha));
        worst = Math.max(worst, ...errors);
        if (Math.max(...errors) > 2) over += 1;
      }
      expect(painted).toBeGreaterThan(5000 * scale * scale);
      readings.push({ what: `PNG ${scale}x`, worst, limit, over: over / painted });
      if (scale >= 3) readings.push(await jpegOf(page, id, scale, png));
    }
    const images = masked(await exportFile(page, id, 'pdf'));
    expect(images).toHaveLength(1);
    images.forEach(({ color, alpha }) => {
      let worst = 0;
      let painted = 0;
      let over = 0;
      alpha.forEach((a, at) => {
        if (a > 0) painted += 1;
        const errors = COLOR.map((value, c) => (Math.abs(color[at * 3 + c]! - value) * a) / 255);
        worst = Math.max(worst, ...errors);
        if (Math.max(...errors) > 2) over += 1;
      });
      readings.push({
        what: `PDF image of ${alpha.length} px`,
        worst,
        limit,
        over: over / painted,
      });
    });
    console.log(
      `V136 ${name}: ${readings.map(({ what, worst, over }) => `${what} ${worst.toFixed(2)}${over ? ` (${(over * 1e4).toFixed(2)} in 10,000 over 2)` : ''}`).join('; ')}`,
    );
    for (const { what, worst, limit, over = 0 } of readings) {
      expect.soft(worst, what).toBeLessThanOrEqual(limit);
      expect.soft(over, `${what}, share over 2`).toBeLessThanOrEqual(1e-4);
    }
  });
}
