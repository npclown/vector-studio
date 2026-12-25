// V-112 contract (docs/plans/viz-v112-list-levels-contract.md), V112-A8: draws one text with bullets
// in the studio of a running next-host and prints the SHA-256 of the canvas's pixels, so that a build
// of `main` and a build of the branch can be compared. With a third argument of `1` it also draws
// numbered and nested lists, for a picture of the feature, and with `2` the letter cases and the
// paragraph spacing of V-115 (docs/plans/viz-v115-text-case-spacing-contract.md, V115-A8).
//
//   node tooling/v112-canvas-capture.mjs <origin> <output path without extension> [1 | 2]
//
// Needs the geometry kernel (`pnpm build:kernel`) and a `next start` of apps/next-host at <origin>.
// Chromium draws with SwiftShader, so no GPU is needed; M8_NEXT_HOST_CHROMIUM may name its executable. Writes <output>.rgba and <output>.png (the
// canvas from (100, 100), 640 x 620 CSS px).
/* global window, setTimeout */
import { Buffer } from 'node:buffer';
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const [url, out, withNumbers] = process.argv.slice(2);
const browser = await chromium.launch({
  // As the next-host Playwright configs: a Chromium executable other than Playwright's own.
  executablePath: process.env.M8_NEXT_HOST_CHROMIUM,
  args: [
    '--enable-unsafe-webgpu',
    '--use-vulkan=swiftshader',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--enable-features=Vulkan',
  ],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`${url}/?test=1&layout=studio`);
await page.waitForFunction(() => window.__p5Host !== undefined);
const run = (command) =>
  page.evaluate((c) => {
    const r = window.__p5Host.editor.execute(c);
    if (!r.ok) throw new Error(r.code + ' ' + r.path);
    return [...r.ids];
  }, command);
await run({ type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
const background = page
  .getByTestId('canvas-panel')
  .getByLabel('Canvas background', { exact: true });
await background.fill('#ffffff');
await background.press('Enter');
const color = { r: 0, g: 0, b: 0, a: 1 };
const B = { list: 'bullet' };
await run({
  type: 'createText',
  frame: { x: 120, y: 120, width: 300, height: 300 },
  sizing: 'fixed',
  runs: [
    {
      text: 'Plain line\nFirst bullet wraps onto a second line here\n',
      family: 'Arial',
      size: 24,
      color,
    },
    { text: 'Bold 한글 item\n', family: 'Arial', size: 32, color, weight: 700 },
    {
      text: 'last',
      family: 'Georgia',
      size: 18,
      color: { r: 0.8, g: 0, b: 0, a: 1 },
      italic: true,
    },
  ],
  paragraphs: [{}, B, B, B],
});
if (withNumbers === '1') {
  const N = (level) => (level ? { list: 'number', level } : { list: 'number' });
  const Bl = (level) => ({ list: 'bullet', level });
  await run({
    type: 'createText',
    frame: { x: 110, y: 400, width: 360, height: 300 },
    sizing: 'fixed',
    runs: [
      {
        text: 'Plan the trip\nBook flights\nOutbound\nReturn\nPack\nClothes\nShoes and a coat for the cold evenings\nPassport\nDone',
        family: 'Arial',
        size: 22,
        color,
      },
    ],
    paragraphs: [N(), N(2), N(3), N(3), N(2), Bl(3), Bl(3), Bl(4), N()],
  });
  await run({
    type: 'createText',
    frame: { x: 500, y: 120, width: 200, height: 340 },
    sizing: 'fixed',
    runs: [
      {
        text: Array.from({ length: 11 }, (_, k) => `Item ${k + 1}`).join('\n'),
        family: 'Arial',
        size: 20,
        color,
      },
    ],
    paragraphs: Array.from({ length: 11 }, () => N()),
  });
}
if (withNumbers === '2') {
  // V-115: letter cases and a space between paragraphs, for a picture of the feature.
  const cased = (text, mode) => ({ text, family: 'Arial', size: 22, color, case: mode });
  await run({
    type: 'createText',
    frame: { x: 440, y: 120, width: 280, height: 200 },
    sizing: 'fixed',
    runs: [
      cased('upper case text\n', 'upper'),
      cased('LOWER Case Text\n', 'lower'),
      cased("title case isn't hard\n", 'title'),
      { text: 'As typed', family: 'Arial', size: 22, color },
    ],
  });
  await run({
    type: 'createText',
    frame: { x: 110, y: 430, width: 360, height: 280 },
    sizing: 'fixed',
    paragraphSpacing: 24,
    runs: [
      {
        text: 'First paragraph wraps onto a second line of its own\nSecond paragraph\nThird item\nFourth item',
        family: 'Arial',
        size: 22,
        color,
      },
    ],
    paragraphs: [{}, {}, { list: 'number' }, { list: 'number' }],
  });
}
await run({ type: 'setTool', tool: 'select' });
await run({ type: 'setSelection', ids: [] });
await page.waitForFunction(() => window.__nextHostRenderer !== undefined, null, { timeout: 60000 });
const frame = await page.evaluate(async () => {
  const hook = window.__nextHostRenderer;
  await new Promise((r) => setTimeout(r, 1500));
  for (let attempt = 0; ; attempt += 1) {
    try {
      const value = await hook.capture();
      return { width: value.width, height: value.height, rgba: Array.from(value.rgba) };
    } catch (error) {
      if (attempt >= 60 || !String(error).includes('not-ready')) throw error;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
});
const bytes = Buffer.from(frame.rgba);
let ink = 0;
for (let i = 0; i < bytes.length; i += 4) if (bytes[i] < 128) ink += 1;
console.log(
  JSON.stringify({
    url,
    width: frame.width,
    height: frame.height,
    ink,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }),
);
writeFileSync(`${out}.rgba`, bytes);
const box = await page.locator('[data-testid="canvas-host"] canvas').boundingBox();
await page.screenshot({
  path: `${out}.png`,
  clip: { x: box.x + 100, y: box.y + 100, width: 640, height: 620 },
});
await browser.close();
