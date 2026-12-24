import { mkdirSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { oracleImage, type OracleImage } from '../support/e41-effect-oracle.js';
import { quarterPicture } from '../support/quarter-picture.js';
import {
  addEffects,
  board,
  difference,
  edges,
  exportFile,
  matchesSvg,
  ok,
  openStudio,
  png,
  rectangle,
  RED,
  SHADE,
  TEAL,
  visible,
  WHITE,
  type EffectInput,
  type Rgb,
} from '../v30-export/support.js';

// V-87 contract (docs/plans/viz-v87-frame-corners-contract.md), V87-A10 and A11, on the next-host
// studio page (`?test=1&layout=studio`). A rounded rectangle shows what a rounded frame whose
// content covers it must look like. Runs in playwright.v87-frame-corners.config.ts; the files are
// written under V87_OUTPUT_DIR when it is set.

type Hook = Readonly<{ editor: Editor }>;
type Capture = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type CaptureHook = Readonly<{ capture: () => Promise<Capture> }>;
type Radii = readonly [number, number, number, number];

const BOARD = { x: 0, y: 0, width: 260, height: 220 };
const CARD = { x: 50, y: 40, width: 150, height: 120 };
const RADII: Radii = [48, 0, 24, 60];
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const DIRECTORY = process.env.V87_OUTPUT_DIR;

function save(name: string, data: Buffer) {
  if (DIRECTORY === undefined) return;
  mkdirSync(DIRECTORY, { recursive: true });
  writeFileSync(`${DIRECTORY}/${name}`, data);
}

const SHADOW: readonly EffectInput[] = [
  { kind: 'dropShadow', radius: 8, offsetX: 4, offsetY: 6, color: SHADE },
];
const INNER: readonly EffectInput[] = [
  { kind: 'innerShadow', radius: 8, offsetX: 4, offsetY: 6, color: SHADE },
];
const border = (color: Rgb, width: number) => ({ color, width, align: 'outside' }) as const;

async function openCanvas(page: Page) {
  await openStudio(page);
  await page.waitForFunction(
    () => (window as unknown as { __nextHostRenderer?: unknown }).__nextHostRenderer !== undefined,
    undefined,
    { timeout: 60_000 },
  );
}

/** A rounded card on `parent`: a coloured child over its upper corners, an image over the lower. */
async function card(page: Page, parent: string, radii: Radii = RADII) {
  const id = await ok(page, {
    type: 'createFrame',
    frame: CARD,
    name: 'Card',
    fill: TEAL,
    stroke: null,
    parent,
  });
  await rectangle(page, id, { x: 40, y: 30, width: 170, height: 50 }, RED);
  const image = await rectangle(page, id, { x: 40, y: 110, width: 170, height: 60 }, WHITE);
  await ok(page, {
    type: 'setImageFill',
    ids: [image],
    asset: quarterPicture(['green', 'blue', 'blue', 'green']),
  });
  if (radii.some((radius) => radius !== 0)) {
    await ok(page, { type: 'setNodeProps', id, props: { cornerRadii: radii } });
  }
  return id;
}

/** The board as the canvas presents it at 100 %, one pixel per unit. */
async function onCanvas(page: Page): Promise<OracleImage> {
  await ok(page, { type: 'setSelection', ids: [] });
  await ok(page, { type: 'setViewport', camera: { position: { x: -20, y: -20 }, zoom: 1 } });
  const read = async () => {
    const values = await page.evaluate(async ({ width, height }) => {
      const hook = (window as unknown as { __nextHostRenderer: CaptureHook }).__nextHostRenderer;
      const frame = await hook.capture().catch(() => null);
      if (frame === null || frame.devicePixelRatio !== 1) return null;
      const out: number[] = [];
      for (let y = 0; y < height; y += 1) {
        const from = ((y + 20) * frame.width + 20) * 4;
        for (let i = 0; i < width * 4; i += 1) out.push(frame.rgba[from + i]!);
      }
      return out;
    }, BOARD);
    if (values === null) return null;
    const image = oracleImage(BOARD);
    values.forEach((value, at) => (image.data[at] = value / 255));
    return image;
  };
  // Images decode and staged pipelines arrive late, so the picture must hold still first.
  let last: OracleImage | null = null;
  await expect
    .poll(
      async () => {
        const next = await read();
        const still = last !== null && next !== null && difference(next, last).worst === 0;
        last = next;
        return still && at(next, 125, 145)[2]! + at(next, 125, 145)[1]! > 200;
      },
      { timeout: 60_000, intervals: [500] },
    )
    .toBe(true);
  return last!;
}

/** The channels of one pixel, 0 to 255. */
function at(image: OracleImage, x: number, y: number): number[] {
  const from = (y * image.width + x) * 4;
  return [...image.data.subarray(from, from + 4)].map((value) => Math.round(value * 255));
}

/** What PDF page content draws, uncompressed. */
function pdfContent(file: Buffer): string {
  const raw = file.toString('latin1');
  return [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/gu)]
    .map((match) => {
      try {
        return inflateSync(Buffer.from(match[1]!, 'latin1')).toString('latin1');
      } catch {
        return '';
      }
    })
    .join('\n');
}

/** The operators of each clip path in PDF page content: a rectangle's `re`, or an outline's. */
const pdfClips = (content: string) =>
  [...content.matchAll(/((?:^[-\d. ]+(?:m|l|c)\n|^h\n)+|^[-\d. ]+re )W\*? n$/gmu)].map((match) =>
    match[1]!.replaceAll(/[-\d. \n]/gu, ''),
  );

const jpegAt = (page: Page, file: Buffer, points: readonly (readonly [number, number])[]) =>
  page.evaluate(
    async ({ base64, list }) => {
      const image = new Image();
      image.src = `data:image/jpeg;base64,${base64}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return list.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]);
    },
    { base64: file.toString('base64'), list: points },
  );

const SCENES: Readonly<
  Record<string, { effects: readonly EffectInput[]; stroke: ReturnType<typeof border> | null }>
> = {
  plain: { effects: [], stroke: null },
  'drop shadow': { effects: SHADOW, stroke: null },
  'inner shadow': { effects: INNER, stroke: null },
  'outside border': { effects: [], stroke: border(BLUE, 6) },
};

for (const [name, { effects, stroke }] of Object.entries(SCENES)) {
  test(`V87-A10 ${name}: canvas, PNG and SVG cut the content alike`, async ({ page }) => {
    await openCanvas(page);
    const own = await board(page, BOARD, WHITE);
    const id = await card(page, own);
    await addEffects(page, id, effects);
    if (stroke !== null) await ok(page, { type: 'setStyle', ids: [id], style: { stroke } });
    const image = await png(page, own, 1);
    save(`${name}.png`, await exportFile(page, own, 'png', 2));
    // Just inside and outside the 48 unit corner, in the red child; out of the inner shadow's reach.
    expect(at(image, name === 'inner shadow' ? 100 : 72, 62)).toEqual([255, 0, 0, 255]);
    if (name === 'plain') expect(at(image, 54, 44)).toEqual([255, 255, 255, 255]);
    await matchesSvg(page, own, `v87-${name}`, image);
    const shown = await onCanvas(page);
    // The canvas grid draws a dot at the board's corner, which an export leaves out.
    const contrast = edges(image);
    const skip = (x: number, y: number) =>
      contrast(x, y) || (x > BOARD.width - 4 && y > BOARD.height - 4);
    const result = difference(shown, image, skip);
    console.log(`A10 ${name}, canvas against PNG: ${result.worst.toFixed(2)}/255 at ${result.at}`);
    expect(result.worst, result.at).toBeLessThanOrEqual(6);
  });
}

test('V87-A10 content over the whole frame looks like a rounded rectangle', async ({ page }) => {
  await openCanvas(page);
  const make = async (kind: 'frame' | 'rectangle') => {
    const own = await board(page, BOARD, WHITE);
    const id =
      kind === 'frame'
        ? await ok(page, {
            type: 'createFrame',
            frame: CARD,
            fill: null,
            stroke: null,
            parent: own,
          })
        : await rectangle(page, own, CARD, RED);
    if (kind === 'frame') {
      await rectangle(page, id, { x: 0, y: 0, width: 260, height: 220 }, RED);
    }
    await ok(page, { type: 'setNodeProps', id, props: { cornerRadii: RADII } });
    await addEffects(page, id, SHADOW);
    const image = await png(page, own, 2);
    await visible(page, own, false);
    return image;
  };
  const result = difference(await make('frame'), await make('rectangle'));
  console.log(`A10 frame against rectangle: ${result.worst.toFixed(2)}/255 at ${result.at}`);
  expect(result.worst, result.at).toBeLessThanOrEqual(2);
});

test('V87-A10 JPEG and PDF cut with the same outline', async ({ page }) => {
  await openCanvas(page);
  const own = await board(page, BOARD, WHITE);
  const id = await card(page, own);
  const [cut, inside] = await jpegAt(page, await exportFile(page, own, 'jpg'), [
    [54, 44],
    [90, 62],
  ]);
  expect(Math.min(...cut!)).toBeGreaterThan(240);
  expect(inside![0]).toBeGreaterThan(240);
  expect(inside![1]).toBeLessThan(15);
  const file = await exportFile(page, own, 'pdf');
  save('plain.pdf', file);
  // The square board clips with a rectangle, the card with lines and three curves.
  const rounded = pdfClips(pdfContent(file));
  expect(rounded.filter((clip) => (clip.match(/c/gu) ?? []).length === 3)).toHaveLength(1);
  await ok(page, { type: 'setNodeProps', id, props: { cornerRadii: [0, 0, 0, 0] } });
  const square = pdfClips(pdfContent(await exportFile(page, own, 'pdf')));
  expect(square).toHaveLength(rounded.length);
  expect(square.filter((clip) => clip.includes('c'))).toEqual([]);
  expect(square.filter((clip) => clip === 're')).toHaveLength(2);
});

test('V87-A10 no seam shows between an image and an outside border', async ({ page }) => {
  await openCanvas(page);
  const own = await board(page, BOARD, WHITE);
  const asset = quarterPicture(['blue', 'blue', 'blue', 'blue']);
  const radii = [48, 48, 48, 48] as const;
  const dress = async (id: string) => {
    await ok(page, { type: 'setNodeProps', id, props: { cornerRadii: radii } });
    await ok(page, { type: 'setStyle', ids: [id], style: { stroke: border(BLUE, 10) } });
  };
  const id = await ok(page, {
    type: 'createFrame',
    frame: CARD,
    fill: null,
    stroke: null,
    parent: own,
  });
  const image = await rectangle(page, id, CARD, WHITE);
  await ok(page, { type: 'setImageFill', ids: [image], asset });
  await dress(id);
  // Everything within the border's outer edge is blue, so red is the white board showing through.
  const seam = (picture: OracleImage) => {
    let [corner, elsewhere] = [0, 0];
    const centre = { x: CARD.x + 48, y: CARD.y + 48 };
    for (let y = CARD.y - 8; y < centre.y; y += 1) {
      for (let x = CARD.x - 8; x < centre.x; x += 1) {
        const from = Math.hypot(centre.x - x - 0.5, centre.y - y - 0.5) - 48;
        if (from > 8) continue;
        const red = at(picture, x, y)[0]!;
        if (Math.abs(from) < 1.5) corner = Math.max(corner, red);
        else elsewhere = Math.max(elsewhere, red);
      }
    }
    return { corner, elsewhere };
  };
  save('seam.png', await exportFile(page, own, 'png', 2));
  const found = { png: seam(await png(page, own, 1)), canvas: seam(await onCanvas(page)) };
  save('seam-canvas.png', await page.screenshot());
  // The same picture as a rounded rectangle with an image fill and the same border.
  await visible(page, id, false);
  const alone = await rectangle(page, own, CARD, WHITE);
  await ok(page, { type: 'setImageFill', ids: [alone], asset });
  await dress(alone);
  const same = { png: seam(await png(page, own, 1)), canvas: seam(await onCanvas(page)) };
  console.log(`A10 seam, white showing through of 255: ${JSON.stringify(found)}`);
  console.log(`A10 seam of a rectangle: ${JSON.stringify(same)}`);
  for (const { corner, elsewhere } of [found.png, found.canvas]) {
    expect(Math.max(corner, elsewhere)).toBeLessThanOrEqual(2);
  }
});

test('V87-A11 the fields in the panel: type a radius, see and click the cut corner, undo', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openCanvas(page);
  const id = await ok(page, {
    type: 'createFrame',
    frame: CARD,
    name: 'Card',
    fill: TEAL,
    stroke: null,
  });
  await rectangle(page, id, { ...CARD, width: 80, height: 80 }, RED);
  const canvas = page.locator('[data-testid="studio-canvas"] canvas').first();
  const read = () =>
    page.evaluate((card) => {
      const { selection, document } = (
        window as unknown as { __p5Host: Hook }
      ).__p5Host.editor.getSnapshot();
      return {
        selection: [...selection],
        radii: (document.nodes[card] as { cornerRadii?: unknown }).cornerRadii ?? null,
      };
    }, id);
  /** Whether the red child is presented 4 units inside the card's upper left corner. */
  const cornerIsRed = async () => {
    const [red, green] = at(await onCanvas(page), CARD.x + 4, CARD.y + 4);
    return red! > 240 && green! < 15;
  };
  const clickCorner = async () => {
    const box = (await canvas.boundingBox())!;
    await page.mouse.click(box.x + 20 + CARD.x + 4, box.y + 20 + CARD.y + 4);
    return (await read()).selection;
  };

  expect(await cornerIsRed()).toBe(true);
  expect(await clickCorner()).not.toEqual([]);
  await ok(page, { type: 'setSelection', ids: [id] });
  const field = page.getByLabel('Corner radius top left', { exact: true });
  await expect(field).toHaveValue('0');
  await field.fill('40');
  await field.press('Enter');
  expect((await read()).radii).toEqual([40, 40, 40, 40]);
  await expect(page.getByLabel('Corner radius bottom right', { exact: true })).toHaveValue('40');
  save('panel.png', await page.screenshot());
  expect(await cornerIsRed()).toBe(false);
  expect(await clickCorner()).toEqual([]);

  await canvas.focus();
  await page.keyboard.press('ControlOrMeta+Z');
  expect((await read()).radii).toBeNull();
  expect(await cornerIsRed()).toBe(true);
  expect(await clickCorner()).not.toEqual([]);
  expect(errors).toEqual([]);
});
