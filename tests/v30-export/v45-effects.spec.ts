import { mkdirSync, writeFileSync } from 'node:fs';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  backgroundBlurOracle,
  effectOracle,
  oracleImage,
  oracleLevels,
  type OracleImage,
  type OracleShadow,
} from '../support/e41-effect-oracle.js';

// V-45 contract (docs/plans/viz-v45-export-effects-contract.md), V45-A03 to A07 in the browser:
// PNG exports with effects against the CPU oracle of tests/support/e41-effect-oracle.ts, applied
// to a content capture exported without them, and the exported SVG as the browser draws it
// against the PNG. Every fixture is a frame without a fill, so the image keeps its size. Runs in
// playwright.v30-export.config.ts. Each comparison is logged, and the PNGs and SVGs are written
// under V45_OUTPUT_DIR when it is set.

type Hook = Readonly<{ editor: Editor }>;
type Rgb = Readonly<{ r: number; g: number; b: number; a: number }>;
type EffectInput = Readonly<{
  kind: 'dropShadow' | 'innerShadow' | 'layerBlur' | 'backgroundBlur';
  radius: number;
  offsetX?: number;
  offsetY?: number;
  color?: Rgb;
}>;
type Frame = Readonly<{ x: number; y: number; width: number; height: number }>;

const RED = { r: 1, g: 0, b: 0, a: 1 };
const TEAL = { r: 0.1, g: 0.7, b: 0.6, a: 1 };
const WHITE = { r: 1, g: 1, b: 1, a: 1 };
const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const HALF_AMBER = { r: 1, g: 0.6, b: 0, a: 0.5 };
const SHADE = { r: 0, g: 0, b: 0.2, a: 0.6 };
const GLASS = { r: 1, g: 1, b: 1, a: 0.3 };
const BOARD: Frame = { x: 0, y: 0, width: 200, height: 160 };

test.beforeEach(async ({ page }) => {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('export-panel')).toBeVisible();
});

async function ok(page: Page, command: Command): Promise<string> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { id: value.ids[0] ?? '', code: '' } : { id: '', code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.id;
}

async function board(page: Page, frame: Frame = BOARD, fill: Rgb | null = null): Promise<string> {
  return ok(page, { type: 'createFrame', frame, name: 'Board', fill, stroke: null });
}

async function rectangle(
  page: Page,
  parent: string,
  frame: Frame,
  fill: Rgb,
  rotation = 0,
): Promise<string> {
  return ok(page, { type: 'createRectangle', frame, fill, stroke: null, rotation, parent });
}

async function addEffects(page: Page, id: string, effects: readonly EffectInput[]) {
  for (const [index, { kind, ...patch }] of effects.entries()) {
    await ok(page, { type: 'addEffect', ids: [id], kind });
    await ok(page, { type: 'setEffect', ids: [id], index, patch });
  }
}

async function removeEffects(page: Page, id: string, count: number) {
  for (let i = 0; i < count; i += 1) {
    await ok(page, { type: 'removeEffect', ids: [id], index: 0 });
  }
}

const opacity = (page: Page, id: string, value: number) =>
  ok(page, { type: 'setNodeProps', id, props: { opacity: value } });
const visible = (page: Page, id: string, value: boolean) =>
  ok(page, { type: 'setNodeProps', id, props: { visible: value } });

/** Selects `id`, clicks the Export button and returns the downloaded file. */
async function exportFile(page: Page, id: string, format: 'png' | 'svg', scale = 1) {
  await ok(page, { type: 'setSelection', ids: [id] });
  await page.getByLabel('Export format').selectOption(format);
  if (format === 'png') await page.getByLabel('Export scale').selectOption(String(scale));
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-button').click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function save(name: string, data: Buffer) {
  const directory = process.env.V45_OUTPUT_DIR;
  if (directory === undefined) return;
  mkdirSync(directory, { recursive: true });
  writeFileSync(`${directory}/${name}`, data);
}

/** Decodes a PNG in the page and returns its premultiplied pixels. */
async function pixels(page: Page, file: Buffer): Promise<OracleImage> {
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

async function png(page: Page, id: string, scale: number, name?: string) {
  const file = await exportFile(page, id, 'png', scale);
  if (name !== undefined) save(`${name}@${scale}x.png`, file);
  return pixels(page, file);
}

/** The largest channel difference in 1/255 over the pixels `skip` does not name. */
function difference(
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
function neighbours(image: OracleImage, x: number, y: number, c: number): [number, number] {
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
function edges(image: OracleImage, limit = 32) {
  return (x: number, y: number) => {
    for (let c = 0; c < 4; c += 1) {
      const [low, high] = neighbours(image, x, y, c);
      if ((high - low) * 255 > limit) return true;
    }
    return false;
  };
}

/** The oracle's `R` for `effects` on `content`, at the node's opacity. */
function expected(
  content: OracleImage,
  effects: readonly EffectInput[],
  scale: number,
  rotation = 0,
  alpha = 1,
): OracleImage {
  const [cos, sin] = [Math.cos(rotation) * scale, Math.sin(rotation) * scale];
  const cast = (kind: EffectInput['kind']): OracleShadow[] =>
    effects
      .filter((effect) => effect.kind === kind)
      .map(({ color, offsetX = 0, offsetY = 0, radius }) => ({
        color: color!,
        dx: cos * offsetX - sin * offsetY,
        dy: sin * offsetX + cos * offsetY,
        sigmaPx: (radius / 2) * scale,
      }));
  const blur = effects.find((effect) => effect.kind === 'layerBlur');
  const rect = { x: 0, y: 0, width: content.width, height: content.height };
  const out = effectOracle(content, rect, {
    shadows: cast('dropShadow'),
    innerShadows: cast('innerShadow'),
    blurSigmaPx: blur === undefined ? null : (blur.radius / 2) * scale,
    contentOpacity: 1,
  });
  for (let i = 0; i < out.data.length; i += 1) out.data[i]! *= alpha;
  return out;
}

const drop = (radius: number, offsetX: number, offsetY: number, color: Rgb = SHADE) =>
  ({ kind: 'dropShadow', radius, offsetX, offsetY, color }) as const;
const inner = (radius: number, offsetX: number, offsetY: number, color: Rgb = SHADE) =>
  ({ kind: 'innerShadow', radius, offsetX, offsetY, color }) as const;
const layerBlur = (radius: number) => ({ kind: 'layerBlur', radius }) as const;

const SHAPE: Frame = { x: 60, y: 50, width: 80, height: 50 };
const CASES: readonly Readonly<{
  name: string;
  fill: Rgb;
  effects: readonly EffectInput[];
  rotation?: number;
  opacity?: number;
}>[] = [
  { name: 'drop-shadow', fill: RED, effects: [drop(12, 6, 10)] },
  { name: 'inner-shadow-half-fill', fill: HALF_AMBER, effects: [inner(10, 4, 6)] },
  { name: 'inner-shadow-2-sigma', fill: TEAL, effects: [inner(10, 0, 10, BLACK)] },
  { name: 'layer-blur', fill: TEAL, effects: [layerBlur(12)] },
  {
    name: 'all-rotated',
    fill: TEAL,
    effects: [drop(10, 8, 4), inner(8, 3, 5, WHITE), layerBlur(4)],
    rotation: Math.PI / 6,
  },
  {
    name: 'offset-turned-45',
    fill: TEAL,
    effects: [drop(2, 40, 40)],
    rotation: Math.PI / 4,
  },
  { name: 'opacity', fill: RED, effects: [drop(12, 6, 10), inner(6, 2, 2)], opacity: 0.5 },
];

for (const { name, fill, effects, rotation = 0, opacity: alpha = 1 } of CASES) {
  test(`V45-A03/A05 ${name}: the PNG matches the oracle and the SVG matches the PNG`, async ({
    page,
  }) => {
    // A tall board for the turned offset, which lands 57 units under the node.
    const root = await board(page);
    const id = await rectangle(
      page,
      root,
      { ...SHAPE, y: rotation > 0.6 ? 25 : 50 },
      fill,
      rotation,
    );
    for (const scale of [1, 2]) {
      const content = await png(page, root, scale);
      await addEffects(page, id, effects);
      await opacity(page, id, alpha);
      const actual = await png(page, root, scale, name);
      const oracle = expected(content, effects, scale, rotation, alpha);
      const downsampled = effects.some(({ radius }) => oracleLevels((radius / 2) * scale) > 0);
      const result = difference(actual, oracle);
      console.log(`A03 ${name} ${scale}x: ${result.worst.toFixed(2)}/255 at ${result.at}`);
      expect(result.worst, result.at).toBeLessThanOrEqual(downsampled ? 6 : 4);
      // The effects change the image at all.
      expect(difference(actual, content).worst).toBeGreaterThan(20);
      if (scale === 1) await matchesSvg(page, root, name, actual, name === 'all-rotated');
      await removeEffects(page, id, effects.length);
      await opacity(page, id, 1);
    }
  });
}

/** How far `actual` leaves the range of `image`'s 3 × 3 neighbourhoods, in 1/255. */
function outsideNeighbours(actual: OracleImage, image: OracleImage) {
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
async function matchesSvg(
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
    `<style>html, body { margin: 0; background: transparent }</style><img style="display: block" src="data:image/svg+xml;base64,${svg.toString('base64')}">`,
  );
  await viewer.locator('img').evaluate((element: HTMLImageElement) => element.decode());
  // The first frame can still be a software one.
  await viewer.waitForTimeout(500);
  const shot = await viewer.screenshot({
    omitBackground: true,
    clip: { x: 0, y: 0, width: image.width, height: image.height },
  });
  await viewer.close();
  save(`${name}.svg.png`, shot);
  const drawn = await pixels(page, shot);
  const result = shifted ? outsideNeighbours(drawn, image) : difference(drawn, image, edges(image));
  console.log(
    `A05 ${name}: ${result.worst.toFixed(2)}/255 at ${result.at}, ${(result.skipped * 100).toFixed(1)} % excluded`,
  );
  expect(result.worst, result.at).toBeLessThanOrEqual(6);
  expect(result.skipped).toBeLessThanOrEqual(0.15);
}

const GLASS_CASES: readonly Readonly<{
  name: string;
  glass: Frame;
  opacity?: number;
  backdropAlpha?: number;
  clipped?: boolean;
}>[] = [
  { name: 'stripes', glass: { x: 60, y: 50, width: 80, height: 50 } },
  { name: 'half-backdrop', glass: { x: 60, y: 50, width: 80, height: 50 }, backdropAlpha: 0.5 },
  { name: 'glass-opacity', glass: { x: 60, y: 50, width: 80, height: 50 }, opacity: 0.5 },
  { name: 'under-a-clip', glass: { x: 60, y: 50, width: 80, height: 50 }, clipped: true },
  { name: 'image-edge', glass: { x: 0, y: 0, width: 80, height: 50 } },
];

for (const { name, glass, opacity: alpha = 1, backdropAlpha = 1, clipped } of GLASS_CASES) {
  test(`V45-A03 background blur, ${name}`, async ({ page }) => {
    const root = await board(page);
    const stripes: string[] = [];
    for (let x = 0; x < BOARD.width; x += 20) {
      for (const [dx, color] of [
        [0, BLACK],
        [10, WHITE],
      ] as const) {
        const frame = { x: x + dx, y: 0, width: 10, height: BOARD.height };
        stripes.push(await rectangle(page, root, frame, { ...color, a: backdropAlpha }));
      }
    }
    // A nested frame that cuts the glass at x = 100; without a fill it adds nothing itself.
    const cut = { x: 0, y: 0, width: 100, height: BOARD.height };
    const parent =
      clipped === true
        ? await ok(page, {
            type: 'createFrame',
            frame: cut,
            fill: null,
            stroke: null,
            parent: root,
          })
        : root;
    const id = await rectangle(page, parent, glass, GLASS);
    const radius = 12;
    for (const scale of [1, 2]) {
      await visible(page, id, false);
      const backdrop = await png(page, root, scale);
      await visible(page, id, true);
      for (const stripe of stripes) await visible(page, stripe, false);
      const content = await png(page, root, scale);
      for (const stripe of stripes) await visible(page, stripe, true);
      await addEffects(page, id, [{ kind: 'backgroundBlur', radius }]);
      await opacity(page, id, alpha);
      const actual = await png(page, root, scale, `glass-${name}`);

      const rect = { x: 0, y: 0, width: backdrop.width, height: backdrop.height };
      const sigma = (radius / 2) * scale;
      const blurred = backgroundBlurOracle(backdrop, rect, rect, sigma, content, 1);
      const oracle = oracleImage(rect);
      for (let at = 0; at < oracle.data.length; at += 4) {
        const k = Math.min(1, 127 * content.data[at + 3]!) * alpha;
        const over = 1 - content.data[at + 3]! * alpha;
        for (let c = at; c < at + 4; c += 1) {
          const under = blurred.data[c]! * alpha + backdrop.data[c]! * (1 - k);
          oracle.data[c] = content.data[c]! * alpha + under * over;
        }
      }
      const result = difference(actual, oracle);
      console.log(`A03 glass ${name} ${scale}x: ${result.worst.toFixed(2)}/255 at ${result.at}`);
      expect(result.worst, result.at).toBeLessThanOrEqual(oracleLevels(sigma) > 0 ? 6 : 4);
      await removeEffects(page, id, 1);
      await opacity(page, id, 1);
    }
  });
}

test('V45-A04 a caster outside the image casts into it, and a cut side makes no edge', async ({
  page,
}) => {
  const outside = { x: 210, y: 50, width: 60, height: 40 };
  const casters: readonly (readonly [string, Rgb | 'gradient', number])[] = [
    ['solid', RED, 1],
    ['gradient', 'gradient', 1],
    ['half', RED, 0.5],
  ];
  for (const [name, fill, alpha] of casters) {
    const root = await board(page);
    const id = await rectangle(page, root, outside, RED);
    if (fill === 'gradient') {
      await ok(page, {
        type: 'setStyle',
        ids: [id],
        style: {
          fill: {
            kind: 'linear',
            transform: [1, 0, 0, 1, 0, 0],
            stops: [
              { offset: 0, color: RED },
              { offset: 1, color: TEAL },
            ],
            spread: 'pad',
          },
        },
      });
    }
    // The shadow is a group's, so the child's paint and opacity are drawn inside its layer.
    const group = await ok(page, { type: 'groupNodes', ids: [id], kind: 'group' });
    await opacity(page, id, alpha);
    await addEffects(page, group, [drop(8, -50, 0, BLACK)]);
    const image = await png(page, root, 1, `outside-${name}`);
    // The shadow's middle is at x = 160 to 220: the point (185, 70) is deep inside it.
    const at = (70 * image.width + 185) * 4;
    expect(image.data[at + 3]! * 255, name).toBeGreaterThan(alpha * 255 - 4);
    expect(image.data[at + 3]! * 255, name).toBeLessThan(alpha * 255 + 2);
    await matchesSvg(page, root, `outside-${name}`, image);
    await ok(page, { type: 'deleteNodes', ids: [root] });
  }

  // Casters whose conservative box touches the image and whose ink does not (G4).
  const near = await board(page);
  const text = await ok(page, {
    type: 'createText',
    frame: { x: 210, y: 40, width: 100, height: 40 },
    runs: [{ text: 'HHH', family: 'Noto Sans KR', size: 32, color: RED }],
    parent: near,
  });
  const curve = await ok(page, {
    type: 'createPath',
    verbs: ['move', 'cubic', 'close'],
    points: [260, 90, 190, 90, 190, 150, 260, 150],
    fill: RED,
    parent: near,
  });
  for (const id of [text, curve]) await addEffects(page, id, [drop(4, -100, 0, BLACK)]);
  const cast = await png(page, near, 1, 'near');
  const ink = (y0: number, y1: number) => {
    let count = 0;
    for (let at = y0 * cast.width; at < y1 * cast.width; at += 1) {
      if (cast.data[at * 4 + 3]! > 0.3) count += 1;
    }
    return count;
  };
  expect(ink(40, 85)).toBeGreaterThan(50);
  expect(ink(90, 150)).toBeGreaterThan(500);
  await matchesSvg(page, near, 'near', cast);
  await ok(page, { type: 'deleteNodes', ids: [near] });

  const root = await board(page);
  const crossing = await rectangle(page, root, { x: 120, y: 40, width: 200, height: 80 }, WHITE);
  await addEffects(page, crossing, [inner(16, 0, 0, BLACK), layerBlur(10)]);
  const image = await png(page, root, 1, 'crossing');
  // Along the image's right edge the middle of the shape is still opaque white.
  for (const x of [170, 190, 199]) {
    const at = (80 * image.width + x) * 4;
    for (let c = 0; c < 4; c += 1) expect(image.data[at + c]! * 255).toBeGreaterThan(251);
  }
  await matchesSvg(page, root, 'crossing', image);
});

test('V45-A05 a mask group with its own shadow', async ({ page }) => {
  const root = await board(page);
  // A diamond in SHAPE's box: its lower corner is at (100, 100).
  const source = await ok(page, {
    type: 'createPath',
    verbs: ['move', 'line', 'line', 'line', 'close'],
    points: [100, 50, 140, 75, 100, 100, 60, 75],
    fill: RED,
    parent: root,
  });
  const content = await rectangle(page, root, { x: 40, y: 40, width: 120, height: 80 }, TEAL);
  const mask = await ok(page, { type: 'groupNodes', ids: [source, content], kind: 'maskGroup' });
  await addEffects(page, mask, [drop(8, 0, 20, BLACK)]);
  const image = await png(page, root, 1, 'mask-group');
  // Under the diamond's lower corner its own shadow, not the rectangle's.
  expect(image.data[(105 * image.width + 100) * 4 + 3]!).toBeGreaterThan(0.9);
  expect(image.data[(118 * image.width + 60) * 4 + 3]!).toBeLessThan(0.05);
  await matchesSvg(page, root, 'mask-group', image);
});

/** The integral of a Gaussian of standard deviation `sigma` at `x` over [`a`, `b`]. */
function gaussian(x: number, a: number, b: number, sigma: number): number {
  let sum = 0;
  const steps = 2000;
  for (let i = 0; i < steps; i += 1) {
    const t = (a + ((i + 0.5) * (b - a)) / steps - x) / sigma;
    sum += Math.exp((-t * t) / 2);
  }
  return (sum * (b - a)) / steps / (sigma * Math.sqrt(2 * Math.PI));
}

test('V45-A05b a wide blur is as wide as specified', async ({ page }) => {
  // σ 150 units is 600 px at 4x, above Chromium's own limit for `blur()`.
  const wide = await board(page, { x: 0, y: 0, width: 600, height: 400 });
  const id = await rectangle(page, wide, { x: 150, y: 100, width: 300, height: 200 }, RED);
  await addEffects(page, id, [layerBlur(300)]);
  const blurred = await png(page, wide, 4);
  let worst = 0;
  for (let x = 8; x < blurred.width; x += 101) {
    for (const y of [40, 500, 800, 1300]) {
      const want = gaussian(x, 600, 1800, 600) * gaussian(y, 400, 1200, 600);
      const got = blurred.data[(y * blurred.width + x) * 4 + 3]!;
      worst = Math.max(worst, Math.abs(got - want) * 255);
    }
  }
  console.log(`A05b layer blur: ${worst.toFixed(2)}/255`);
  expect(worst).toBeLessThanOrEqual(6);
  await ok(page, { type: 'deleteNodes', ids: [wide] });

  // An inner shadow of σ 150 px at 2x, offset by 2 σ, on a shape that fills the image.
  const tight = await board(page, { x: 0, y: 0, width: 400, height: 300 });
  const shape = await rectangle(page, tight, { x: 0, y: 0, width: 400, height: 300 }, WHITE);
  await addEffects(page, shape, [inner(150, 0, 150, BLACK)]);
  const shaded = await png(page, tight, 2);
  worst = 0;
  for (let x = 8; x < shaded.width; x += 79) {
    for (const y of [4, 60, 200, 330, 450, 595]) {
      const want = gaussian(x, 0, 800, 150) * gaussian(y, 300, 900, 150);
      worst = Math.max(worst, Math.abs(shaded.data[(y * shaded.width + x) * 4]! - want) * 255);
    }
  }
  console.log(`A05b inner shadow: ${worst.toFixed(2)}/255`);
  expect(worst).toBeLessThanOrEqual(6);
});

test('V45-A06 the panel reports a PNG that cannot be painted', async ({ page }) => {
  const root = await board(page);
  const id = await rectangle(page, root, { x: -9000, y: -9000, width: 19000, height: 19000 }, RED);
  await addEffects(page, id, [layerBlur(1000)]);
  await ok(page, {
    type: 'setFrames',
    frames: [{ id: root, frame: { ...BOARD, width: 3000, height: 3000 } }],
  });
  await ok(page, { type: 'setSelection', ids: [root] });
  await page.getByLabel('Export scale').selectOption('4');
  await page.getByTestId('export-button').click();
  const message = page.getByTestId('export-message');
  await expect(message).toHaveText('Image too large at 4x');

  await page.evaluate(() => {
    delete (CanvasRenderingContext2D.prototype as { filter?: string }).filter;
  });
  await page.getByLabel('Export scale').selectOption('1');
  await page.getByTestId('export-button').click();
  await expect(message).toHaveText(
    'Export failed: this browser cannot draw shadows and blurs in a PNG',
  );
});

test('V45-A06 the panel reports a background blur left out of an SVG', async ({ page }) => {
  const root = await board(page, BOARD, TEAL);
  const id = await rectangle(page, root, SHAPE, GLASS);
  await addEffects(page, id, [{ kind: 'backgroundBlur', radius: 12 }]);
  const message = page.getByTestId('export-message');
  await exportFile(page, root, 'svg');
  await expect(message).toHaveText(
    'Background blur is left out of SVG (1 layer). Use PNG to keep it.',
  );
  await exportFile(page, root, 'png');
  await expect(message).toHaveCount(0);
  await ok(page, { type: 'setEffect', ids: [id], index: 0, patch: { visible: false } });
  await exportFile(page, root, 'svg');
  await expect(message).toHaveCount(0);
});
