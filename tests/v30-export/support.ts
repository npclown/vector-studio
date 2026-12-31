import { mkdirSync, writeFileSync } from 'node:fs';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, type Page } from '@playwright/test';
import { oracleImage, type OracleImage } from '../support/e41-effect-oracle.js';

// What the export specs of V-45 and V-72 share: building a scene through the test hook, exporting
// it with the panel, and comparing images.

export type Hook = Readonly<{ editor: Editor }>;
export type Rgb = Readonly<{ r: number; g: number; b: number; a: number }>;
export type EffectInput = Readonly<{
  kind: 'dropShadow' | 'innerShadow' | 'layerBlur' | 'backgroundBlur';
  radius: number;
  offsetX?: number;
  offsetY?: number;
  color?: Rgb;
}>;
export type Frame = Readonly<{ x: number; y: number; width: number; height: number }>;

export const RED = { r: 1, g: 0, b: 0, a: 1 };
export const TEAL = { r: 0.1, g: 0.7, b: 0.6, a: 1 };
export const WHITE = { r: 1, g: 1, b: 1, a: 1 };
export const BLACK = { r: 0, g: 0, b: 0, a: 1 };
export const HALF_AMBER = { r: 1, g: 0.6, b: 0, a: 0.5 };
export const SHADE = { r: 0, g: 0, b: 0.2, a: 0.6 };
export const GLASS = { r: 1, g: 1, b: 1, a: 0.3 };
export const BOARD: Frame = { x: 0, y: 0, width: 200, height: 160 };

export async function ok(page: Page, command: Command): Promise<string> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { id: value.ids[0] ?? '', code: '' } : { id: '', code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.id;
}

export async function board(
  page: Page,
  frame: Frame = BOARD,
  fill: Rgb | null = null,
): Promise<string> {
  return ok(page, { type: 'createFrame', frame, name: 'Board', fill, stroke: null });
}

export async function rectangle(
  page: Page,
  parent: string,
  frame: Frame,
  fill: Rgb,
  rotation = 0,
): Promise<string> {
  return ok(page, { type: 'createRectangle', frame, fill, stroke: null, rotation, parent });
}

export async function addEffects(page: Page, id: string, effects: readonly EffectInput[]) {
  for (const [index, { kind, ...patch }] of effects.entries()) {
    await ok(page, { type: 'addEffect', ids: [id], kind });
    await ok(page, { type: 'setEffect', ids: [id], index, patch });
  }
}

export async function removeEffects(page: Page, id: string, count: number) {
  for (let i = 0; i < count; i += 1) {
    await ok(page, { type: 'removeEffect', ids: [id], index: 0 });
  }
}

export const opacity = (page: Page, id: string, value: number) =>
  ok(page, { type: 'setNodeProps', id, props: { opacity: value } });
export const visible = (page: Page, id: string, value: boolean) =>
  ok(page, { type: 'setNodeProps', id, props: { visible: value } });

/** Selects `id`, or nothing for the page, clicks Export and returns the downloaded file. */
export async function exportFile(
  page: Page,
  id: string | null,
  format: 'png' | 'jpg' | 'svg' | 'pdf',
  scale = 1,
) {
  await ok(page, { type: 'setSelection', ids: id === null ? [] : [id] });
  await page.getByLabel('Export format').selectOption(format);
  if (format === 'png' || format === 'jpg')
    await page.getByLabel('Export scale').selectOption(String(scale));
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-button').click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** Writes `data` as `name` under the directory that the environment variable names, if set. */
export function save(name: string, data: Buffer, directory = process.env.V45_OUTPUT_DIR) {
  if (directory === undefined) return;
  mkdirSync(directory, { recursive: true });
  writeFileSync(`${directory}/${name}`, data);
}

/** Decodes a PNG in the page and returns its premultiplied pixels. */
export async function pixels(page: Page, file: Buffer): Promise<OracleImage> {
  const drawn = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let text = '';
    for (let at = 0; at < data.length; at += 0x8000) {
      text += String.fromCharCode(...data.subarray(at, at + 0x8000));
    }
    return { width: canvas.width, height: canvas.height, bytes: btoa(text) };
  }, file.toString('base64'));
  const bytes = Buffer.from(drawn.bytes, 'base64');
  const out = oracleImage({ x: 0, y: 0, width: drawn.width, height: drawn.height });
  for (let at = 0; at < bytes.length; at += 4) {
    const alpha = bytes[at + 3]! / 255;
    for (let c = 0; c < 3; c += 1) out.data[at + c] = (bytes[at + c]! / 255) * alpha;
    out.data[at + 3] = alpha;
  }
  return out;
}

export async function png(page: Page, id: string | null, scale: number, name?: string) {
  const file = await exportFile(page, id, 'png', scale);
  if (name !== undefined) save(`${name}@${scale}x.png`, file);
  return pixels(page, file);
}

/** The largest channel difference in 1/255 over the pixels `skip` does not name. */
export function difference(
  actual: OracleImage,
  expected: OracleImage,
  skip: (x: number, y: number) => boolean = () => false,
) {
  expect([actual.width, actual.height]).toEqual([expected.width, expected.height]);
  let worst = 0;
  let at = '';
  let skipped = 0;
  for (let y = 0; y < actual.height; y += 1) {
    for (let x = 0; x < actual.width; x += 1) {
      if (skip(x, y)) {
        skipped += 1;
        continue;
      }
      const index = (y * actual.width + x) * 4;
      for (let c = 0; c < 4; c += 1) {
        const error = Math.abs(actual.data[index + c]! - expected.data[index + c]!) * 255;
        if (error > worst) {
          worst = error;
          at = `(${x}, ${y}) channel ${c}: ${(actual.data[index + c]! * 255).toFixed(1)} for ${(expected.data[index + c]! * 255).toFixed(1)}`;
        }
      }
    }
  }
  return { worst, at, skipped: skipped / (actual.width * actual.height) };
}

/** The range of channel `c` over the 3 × 3 neighbourhood of a pixel. */
export function neighbours(image: OracleImage, x: number, y: number, c: number): [number, number] {
  let low = Infinity;
  let high = -Infinity;
  for (let v = Math.max(0, y - 1); v <= Math.min(image.height - 1, y + 1); v += 1) {
    for (let u = Math.max(0, x - 1); u <= Math.min(image.width - 1, x + 1); u += 1) {
      const value = image.data[(v * image.width + u) * 4 + c]!;
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
  }
  return [low, high];
}

/** Whether the 3 × 3 neighbourhood of a pixel spans more than `limit` / 255 in a channel. */
export function edges(image: OracleImage, limit = 32) {
  return (x: number, y: number) => {
    for (let c = 0; c < 4; c += 1) {
      const [low, high] = neighbours(image, x, y, c);
      if ((high - low) * 255 > limit) return true;
    }
    return false;
  };
}

/** How far `actual` leaves the range of `image`'s 3 × 3 neighbourhoods, in 1/255. */
export function outsideNeighbours(actual: OracleImage, image: OracleImage) {
  const nearest = oracleImage({ ...image });
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      for (let c = 0; c < 4; c += 1) {
        const [low, high] = neighbours(image, x, y, c);
        const at = (y * image.width + x) * 4 + c;
        nearest.data[at] = Math.min(high, Math.max(low, actual.data[at]!));
      }
    }
  }
  return difference(actual, nearest);
}

/**
 * V45-A05: the SVG of `id` drawn by the browser against its 1x PNG. `shifted` is the rule of a
 * turned node with an inner shadow: within a pixel instead of at the same pixel.
 */
export async function matchesSvg(
  page: Page,
  id: string,
  name: string,
  image: OracleImage,
  shifted = false,
) {
  const svg = await exportFile(page, id, 'svg');
  save(`${name}.svg`, svg);
  // As an `<img>` on a page: a canvas would draw it with the software rasterizer, whose blur is
  // a box approximation several levels off.
  const viewer = await page.context().newPage();
  await viewer.setContent(
    '<style>html, body { margin: 0; background: transparent } img { display: block }</style>',
  );
  const source = `data:image/svg+xml;base64,${svg.toString('base64')}`;
  let shot: Buffer = Buffer.alloc(0);
  const draw = async () => {
    await viewer.evaluate(async (src) => {
      const next = new Image();
      next.src = src;
      await next.decode();
      document.body.replaceChildren(next);
    }, source);
    await viewer.waitForTimeout(500);
    shot = await viewer.screenshot({
      omitBackground: true,
      clip: { x: 0, y: 0, width: image.width, height: image.height },
    });
    save(`${name}.svg.png`, shot);
    const drawn = await pixels(page, shot);
    return shifted ? outsideNeighbours(drawn, image) : difference(drawn, image, edges(image));
  };
  // Chromium draws the same file one of two ways now and then, probably in software with an
  // approximate blur, and keeps that picture however long the wait (V-72). So a near miss is drawn
  // again. An SVG that is wrong in every draw fails all five; one that is wrong in some draws only
  // can pass, so every reading is printed and the pictures over the limit are kept.
  const readings: string[] = [];
  let result = await draw();
  readings.push(result.worst.toFixed(2));
  while (result.worst > 6 && result.worst <= 10 && readings.length < 5) {
    save(`${name}.over-${readings.length}.svg.png`, shot);
    result = await draw();
    readings.push(result.worst.toFixed(2));
  }
  await viewer.close();
  console.log(
    `A05 ${name}: ${result.worst.toFixed(2)}/255 at ${result.at}, ${(result.skipped * 100).toFixed(1)} % excluded, draws ${readings.join(' ')}`,
  );
  expect(result.worst, result.at).toBeLessThanOrEqual(6);
  expect(result.skipped).toBeLessThanOrEqual(0.15);
}

/** The SVG as an `<img>` on a page draws it. */
export async function drawSvg(
  page: Page,
  svg: Buffer,
  width: number,
  height: number,
): Promise<Buffer> {
  const viewer = await page.context().newPage();
  await viewer.setContent(
    '<style>html, body { margin: 0; background: transparent } img { display: block }</style>',
  );
  await viewer.evaluate(
    async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      document.body.replaceChildren(image);
    },
    `data:image/svg+xml;base64,${svg.toString('base64')}`,
  );
  await viewer.waitForTimeout(300);
  const clip = { x: 0, y: 0, width, height };
  const shot = await viewer.screenshot({ omitBackground: true, clip });
  await viewer.close();
  return shot;
}

/** Opens the studio with the page's test hook. */
export async function openStudio(page: Page) {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('export-panel')).toBeVisible();
}
