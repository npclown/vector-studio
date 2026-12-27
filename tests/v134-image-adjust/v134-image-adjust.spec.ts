import path from 'node:path';
import {
  adjustColor,
  imageAdjustCoefficients,
  type SceneImageAdjust,
} from '@vector-studio/contracts';
import { expect, test, type Page } from '@playwright/test';
import { decodeFrame } from '../support/p4-clip-oracle.js';
import {
  ADJUST_KEYS,
  MIXED,
  SIDE,
  SQUARE,
  squareAt,
  squaresAsset,
} from '../support/v134-adjust.js';
import {
  box,
  canvas,
  documentOf,
  home,
  ok,
  open,
  paint,
  read,
  ready,
  type Hook,
} from '../v129-editable-booleans/support.js';
import { drawSvg, exportFile, pixels } from '../v30-export/support.js';

// V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md), V134-A10: an image's
// adjustments set in the studio's panel, the presented canvas read against `adjustColor` at the
// middle of each square of the fixture image. Runs in playwright.v134-image-adjust.config.ts
// (headed Chrome and Edge, or the headless smoke project). V134_SHOTS names a folder for the
// screenshots.

/** Of the canvas and a PNG (A04, A06), and of a picture that a browser filters (A08). */
const LIMIT = 2;
const FILTER_LIMIT = 6;
/** Where `home` puts the page's origin in the canvas. */
const ORIGIN = 40;
const BACKDROP = { r: 0.2, g: 0.6, b: 0.4, a: 1 };
const PLACES = {
  a: box(20, 20, SIDE, SIDE),
  b: box(180, 20, SIDE, SIDE),
  copy: box(340, 20, SIDE, SIDE),
} as const;
type Place = keyof typeof PLACES;

const { key: IMAGE, ...ASSET } = squaresAsset();
const FILE = {
  name: 'squares.png',
  mimeType: ASSET.mimeType,
  buffer: Buffer.from(ASSET.data, 'base64'),
};
const imageFill = (more: object = {}) => ({
  ...paint(BACKDROP),
  cornerRadii: [0, 0, 0, 0],
  fills: [
    {
      paint: { kind: 'image', image: IMAGE, scaleMode: 'fill', scale: 1, ...more },
      visible: true,
      opacity: 1,
      blendMode: 'normal',
    },
  ],
});

/** A green board; `a` is plain, `b` shows the image, and `copy` is an instance with it. */
function board() {
  const { add, document } = documentOf(['board', 'card']);
  add('board', 'page', 'frame', box(0, 0, 490, 170), {
    children: ['a', 'b', 'copy'],
    ...paint(BACKDROP),
  });
  add('a', 'board', 'rectangle', PLACES.a, { cornerRadii: [0, 0, 0, 0], ...paint(BACKDROP) });
  add('b', 'board', 'rectangle', PLACES.b, imageFill());
  add('copy', 'board', 'instance', PLACES.copy, { symbol: 'card', textOverrides: {} });
  add('card', 'page', 'symbol', box(0, 300, SIDE, SIDE), {
    children: ['inner'],
    fills: [],
    stroke: null,
  });
  add('inner', 'card', 'rectangle', box(0, 0, SIDE, SIDE), imageFill());
  return { ...document, images: { [IMAGE]: ASSET } };
}

type Rgb = readonly [number, number, number];
/** A square's colour by the rule, over the board, at `opacity`. */
function wanted(u: number, v: number, adjust: SceneImageAdjust, opacity = 1): Rgb {
  const [r, g, b, alpha] = squareAt(u, v).map((lane) => lane / 255) as [
    number,
    number,
    number,
    number,
  ];
  const a = alpha * opacity;
  const [red, green, blue] = adjustColor([r, g, b], imageAdjustCoefficients(adjust));
  return [
    (red * a + BACKDROP.r * (1 - a)) * 255,
    (green * a + BACKDROP.g * (1 - a)) * 255,
    (blue * a + BACKDROP.b * (1 - a)) * 255,
  ];
}
const MIDDLES = Array.from({ length: (SIDE / SQUARE) ** 2 }, (_, index) => ({
  u: ((index % (SIDE / SQUARE)) + 0.5) * SQUARE,
  v: (Math.floor(index / (SIDE / SQUARE)) + 0.5) * SQUARE,
}));

type Read = (x: number, y: number) => Rgb;
/** The largest difference of `of` at the middles of the squares of the image in `place`. */
function worstAt(of: Read, { x, y }: { x: number; y: number }, adjust: SceneImageAdjust): number {
  return Math.max(
    ...MIDDLES.flatMap(({ u, v }) => {
      const seen = of(x + u, y + v);
      return wanted(u, v, adjust).map((lane, index) => Math.abs(lane - seen[index]!));
    }),
  );
}

/** The presented canvas by page point, or null while there is none. */
async function presented(page: Page): Promise<Read | null> {
  const frame = await page.evaluate(async () => {
    type Frame = Readonly<{ width: number; rgba: Uint8Array }>;
    const hooks = window as unknown as {
      __nextHostRenderer?: Readonly<{ capture: () => Promise<Frame> }>;
    };
    const seen = await hooks.__nextHostRenderer?.capture().catch(() => null);
    if (seen === null || seen === undefined) return null;
    let text = '';
    for (let at = 0; at < seen.rgba.length; at += 0x8000) {
      text += String.fromCharCode(...seen.rgba.subarray(at, at + 0x8000));
    }
    return { width: seen.width, bytes: btoa(text) };
  });
  if (frame === null) return null;
  const data = decodeFrame(frame.bytes);
  return (x, y) => {
    const from = ((y + ORIGIN) * frame.width + x + ORIGIN) * 4;
    return [data[from]!, data[from + 1]!, data[from + 2]!];
  };
}
/** Waits until the canvas shows each place with its values. */
async function drawn(page: Page, values: Partial<Record<Place, SceneImageAdjust>>, what: string) {
  let worst = 999;
  const look = async () => {
    const image = await presented(page);
    if (image === null) return worst;
    worst = Math.max(
      ...Object.entries(values).map(([place, adjust]) =>
        worstAt(image, PLACES[place as Place], adjust),
      ),
    );
    return worst;
  };
  await expect.poll(look, { message: what, timeout: 60_000 }).toBeLessThanOrEqual(LIMIT);
  console.log(`v134 ${what}: worst ${worst.toFixed(2)}`);
}

const field = (page: Page, key: string, start = 'Image') =>
  page.getByTestId('property-panel').getByLabel(`${start} ${key}`, { exact: true });
const reset = (page: Page) => page.getByTestId('fill-image-adjust-reset');
async function type(page: Page, key: string, text: string, start?: string) {
  await field(page, key, start).fill(text);
  await field(page, key, start).press('Enter');
}
async function typeAll(page: Page, values: SceneImageAdjust, start?: string) {
  for (const [key, value] of Object.entries(values)) {
    await type(page, key, String(Math.round(value * 100)), start);
  }
}
const undoDepth = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().history.undoDepth,
  );
type Filled = Readonly<{ fills: readonly { paint: { adjust?: SceneImageAdjust } }[] }>;
const adjustOf = async (page: Page, id: string) =>
  ((await read(page)).nodes[id] as unknown as Filled).fills[0]!.paint.adjust;

async function shoot(page: Page, name: string) {
  const folder = process.env.V134_SHOTS ?? test.info().outputPath();
  await page.screenshot({ path: path.join(folder, `${name}-${test.info().project.name}.png`) });
}

test('V134-A10 an image placed and each field set', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, board());
  await ok(page, { type: 'setSelection', ids: ['a'] });
  await expect(page.getByText('Reset adjustments')).toHaveCount(0);
  const chooser = page.waitForEvent('filechooser');
  await page
    .getByTestId('property-panel')
    .getByLabel('Fill type', { exact: true })
    .selectOption({ label: 'Image' });
  await (await chooser).setFiles(FILE);
  await drawn(page, { a: {}, b: {}, copy: {} }, 'placed');
  await expect(reset(page)).toBeDisabled();

  for (const key of ADJUST_KEYS) {
    for (const value of [60, -60]) {
      const steps = await undoDepth(page);
      await type(page, key, String(value));
      expect(await adjustOf(page, 'a')).toEqual({ [key]: value / 100 });
      expect(await undoDepth(page)).toBe(steps + 1);
      await drawn(page, { a: { [key]: value / 100 }, b: {} }, `${key} ${value}`);
      await ok(page, { type: 'undo' });
      await expect(field(page, key)).toHaveValue('0');
      await drawn(page, { a: {} }, `${key} undone`);
    }
  }

  // The keys and the limits of the field.
  const exposure = field(page, 'exposure');
  await exposure.focus();
  await exposure.press('ArrowUp');
  await expect(exposure).toHaveValue('1');
  for (let press = 0; press < 11; press += 1) await exposure.press('Shift+ArrowUp');
  await expect(exposure).toHaveValue('100');
  const steps = await undoDepth(page);
  await exposure.press('ArrowUp');
  await type(page, 'exposure', '101');
  await expect(exposure).toHaveAttribute('aria-invalid', 'true');
  expect(await adjustOf(page, 'a')).toEqual({ exposure: 1 });
  // A refused text does not follow the selection to a layer that shows the same value.
  await ok(page, { type: 'setImagePaint', ids: ['b'], adjust: { exposure: 1 } });
  await ok(page, { type: 'setSelection', ids: ['b'] });
  await expect(exposure).toHaveValue('100');
  await expect(exposure).toHaveAttribute('aria-invalid', 'false');
  await ok(page, { type: 'setImagePaint', ids: ['b'], adjust: null });
  await ok(page, { type: 'setSelection', ids: ['a'] });
  await type(page, 'exposure', '100');
  await expect(exposure).toHaveAttribute('aria-invalid', 'false');
  expect(await undoDepth(page)).toBe(steps + 2);
  await type(page, 'exposure', '50/4');
  await expect(exposure).toHaveValue('12.5');

  await typeAll(page, MIXED.M3);
  await drawn(page, { a: MIXED.M3, b: {}, copy: {} }, 'M3');
  // The thumbnail: the opaque squares, four px each, are the browser's reduced picture.
  const small = await pixels(
    page,
    await page.getByTestId('fill-image-thumbnail').screenshot({ scale: 'css' }),
  );
  const off = MIDDLES.filter(({ u, v }) => squareAt(u, v)[3] === 255).flatMap(({ u, v }) => {
    const index = (Math.floor(v / 4) * small.width + Math.floor(u / 4)) * 4;
    return wanted(u, v, MIXED.M3).map((lane, channel) =>
      Math.abs(small.data[index + channel]! * 255 - lane),
    );
  });
  console.log(`v134 thumbnail: ${Math.max(...off).toFixed(2)}`);
  expect(Math.max(...off)).toBeLessThanOrEqual(FILTER_LIMIT);
  await shoot(page, 'panel');
  await reset(page).click();
  expect(await adjustOf(page, 'a')).toBeUndefined();
  await expect(reset(page)).toBeDisabled();
  await drawn(page, { a: {} }, 'reset');
});

test('V134-A10 crop mode shows the adjusted picture', async ({ page }) => {
  const at = { x: 150, y: 110 };
  const { add, document } = documentOf(['board']);
  add('board', 'page', 'frame', box(0, 0, 440, 350), { children: ['a'], ...paint(BACKDROP) });
  add('a', 'board', 'rectangle', box(at.x, at.y, SIDE, SIDE), {
    ...imageFill({ crop: { x: 0.5, y: 0.5, zoom: 2 } }),
  });
  await open(page, { ...document, images: { [IMAGE]: ASSET } });
  await ok(page, { type: 'setSelection', ids: ['a'] });
  await typeAll(page, MIXED.M3);
  await page.getByTestId('fill-image-crop').click();
  await expect(page.getByTestId('image-crop-ghost')).toBeVisible();
  // The picture is twice the shape about its middle: a frame of its squares lies outside, at 40 %.
  const origin = { x: at.x - SIDE / 2, y: at.y - SIDE / 2 };
  const seen = { inside: 999, outside: 999 };
  const look = async (adjust: SceneImageAdjust) => {
    const from = (await canvas(page).boundingBox())!;
    const shot = await pixels(page, await page.screenshot({ scale: 'css' }));
    seen.inside = seen.outside = 0;
    for (const { u, v } of MIDDLES) {
      const [x, y] = [origin.x + 2 * u, origin.y + 2 * v];
      const inside = x > at.x && x < at.x + SIDE && y > at.y && y < at.y + SIDE;
      const index =
        (Math.round(from.y + ORIGIN + y) * shot.width + Math.round(from.x + ORIGIN + x)) * 4;
      const place = inside ? 'inside' : 'outside';
      wanted(u, v, adjust, inside ? 1 : 0.4).forEach((lane, channel) => {
        seen[place] = Math.max(seen[place], Math.abs(shot.data[index + channel]! * 255 - lane));
      });
    }
    return Math.max(seen.inside, seen.outside);
  };
  const shows = async (adjust: SceneImageAdjust, what: string) => {
    await expect
      .poll(() => look(adjust), { message: what, timeout: 60_000 })
      .toBeLessThanOrEqual(FILTER_LIMIT);
    console.log(`v134 crop, ${what}: ${JSON.stringify(seen)}`);
  };
  await shows(MIXED.M3, 'M3');
  await shoot(page, 'crop');
  // A value typed in the mode, and the reset, change both parts.
  await type(page, 'exposure', '40');
  await shows({ ...MIXED.M3, exposure: 0.4 }, 'a value typed');
  await reset(page).click();
  await shows({}, 'reset');
  await page.getByTestId('fill-image-crop').click();
  await expect(page.getByTestId('image-crop')).toHaveCount(0);
});

test('V134-A10 two layers, an instance, the exports and a reload', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, board());
  await ok(page, {
    type: 'setStyle',
    ids: ['a'],
    style: { fill: imageFill().fills[0]!.paint } as never,
  });
  // One image with different values.
  await ok(page, { type: 'setSelection', ids: ['a'] });
  await typeAll(page, MIXED.M1);
  await ok(page, { type: 'setSelection', ids: ['b'] });
  await typeAll(page, MIXED.M2);
  await ok(page, { type: 'setSelection', ids: ['a', 'b'] });
  await expect(field(page, 'exposure')).toHaveAttribute('placeholder', 'mixed');

  // The instance's layer, and then another file for it: the values stay.
  await ok(page, { type: 'setSelection', ids: ['copy'] });
  await page.getByTestId('instance-layer-inner').click();
  await typeAll(page, MIXED.M3, 'Layer fill image');
  const values = { a: MIXED.M1, b: MIXED.M2, copy: MIXED.M3 };
  await drawn(page, values, 'three sets of values');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('layer-fill-image-choose').click();
  await (await chooser).setFiles(FILE);
  await expect(field(page, 'tint', 'Layer fill image')).toHaveValue('30');
  await drawn(page, values, 'the file chosen again');
  await shoot(page, 'layers');

  // The files from the panel.
  const byPoint = (picture: Awaited<ReturnType<typeof pixels>>): Read => {
    const lane = (x: number, y: number, index: number) =>
      picture.data[(y * picture.width + x) * 4 + index]! * 255;
    return (x, y) => [lane(x, y, 0), lane(x, y, 1), lane(x, y, 2)];
  };
  const png = byPoint(await pixels(page, await exportFile(page, 'board', 'png')));
  const svg = await exportFile(page, 'board', 'svg');
  const viewed = byPoint(await pixels(page, await drawSvg(page, svg, 490, 170)));
  for (const [place, adjust] of Object.entries(values)) {
    const at = PLACES[place as Place];
    const worst = [worstAt(png, at, adjust), worstAt(viewed, at, adjust)] as const;
    console.log(`v134 ${place}: PNG ${worst[0].toFixed(2)}, SVG ${worst[1].toFixed(2)}`);
    expect(worst[0], place).toBeLessThanOrEqual(LIMIT);
    expect(worst[1], place).toBeLessThanOrEqual(FILTER_LIMIT);
  }
  expect(svg.toString('utf8').match(/<filter /gu)).toHaveLength(3);
  // Each set of values is a picture of its own in the PDF.
  const pdf = (await exportFile(page, 'board', 'pdf')).toString('latin1');
  expect(pdf.slice(0, 5)).toBe('%PDF-');
  expect(pdf.match(/\/SMask \d+ 0 R/gu)).toHaveLength(3);

  // Stored and read back.
  const before = await read(page);
  await page.evaluate(() =>
    (
      window as unknown as { __p5Host: { persistence: { flush: () => Promise<unknown> } } }
    ).__p5Host.persistence.flush(),
  );
  await page.reload();
  await ready(page);
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'restored');
  await home(page);
  expect((await read(page)).nodes).toEqual(before.nodes);
  await drawn(page, values, 'read back');
  await ok(page, { type: 'setSelection', ids: ['a'] });
  await expect(field(page, 'saturation')).toHaveValue('-40');
});

// V-140 (light tier, docs/plans/d9-visualization-track.md): the two older fields of an image fill.
for (const { scaleMode, name, override } of [
  { scaleMode: 'fill', name: 'Image zoom', override: 'Layer fill image zoom' },
  { scaleMode: 'tile', name: 'Tile scale', override: 'Layer fill tile scale' },
] as const) {
  test(`V140 a refused "${name}" stays with its layer`, async ({ page }) => {
    const { add, document } = documentOf(['a', 'b', 'copy', 'card']);
    add('a', 'page', 'rectangle', PLACES.a, imageFill({ scaleMode }));
    add('b', 'page', 'rectangle', PLACES.b, imageFill({ scaleMode }));
    add('copy', 'page', 'instance', PLACES.copy, { symbol: 'card', textOverrides: {} });
    add('card', 'page', 'symbol', box(0, 300, SIDE, SIDE), {
      children: ['one', 'two'],
      fills: [],
      stroke: null,
    });
    add('one', 'card', 'rectangle', box(0, 0, 60, SIDE), imageFill({ scaleMode }));
    add('two', 'card', 'rectangle', box(68, 0, 60, SIDE), imageFill({ scaleMode }));
    await open(page, { ...document, images: { [IMAGE]: ASSET } });
    const refuse = async (label: string) => {
      const edited = page.getByTestId('property-panel').getByLabel(label, { exact: true });
      const steps = await undoDepth(page);
      await edited.fill('0');
      await edited.press('Enter');
      await expect(edited).toHaveValue('0');
      await expect(edited).toHaveAttribute('aria-invalid', 'true');
      expect(await undoDepth(page)).toBe(steps);
      return edited;
    };

    await ok(page, { type: 'setSelection', ids: ['a'] });
    const own = await refuse(name);
    await ok(page, { type: 'setSelection', ids: ['b'] });
    await expect(own).toHaveValue('100');
    await expect(own).toHaveAttribute('aria-invalid', 'false');

    await ok(page, { type: 'setSelection', ids: ['copy'] });
    await page.getByTestId('instance-layer-one').click();
    const inner = await refuse(override);
    await page.getByTestId('instance-layer-two').click();
    await expect(inner).toHaveValue('100');
    await expect(inner).toHaveAttribute('aria-invalid', 'false');
  });
}
