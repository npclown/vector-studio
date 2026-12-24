import { mkdirSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  addEffects,
  difference,
  exportFile,
  GLASS,
  matchesSvg,
  ok,
  opacity,
  openStudio,
  pixels,
  png,
  RED,
  rectangle,
  SHADE,
  TEAL,
  type EffectInput,
  type Rgb,
} from '../v30-export/support.js';

// V-84 contract (docs/plans/viz-v84-clip-content-contract.md), V84-A08 and A09, on the next-host
// studio page (`?test=1&layout=studio`). A group never clips, so a group of a rectangle and the same
// badge shows what an open frame must. Runs in playwright.v84-clip-content.config.ts; the files are
// written under V84_OUTPUT_DIR when it is set.

type Hook = Readonly<{ editor: Editor }>;
const CARD = { x: 100, y: 100, width: 100, height: 80 };
/** The badge hangs 20 units over the top right corner. */
const BADGE = { x: 80, y: -20, width: 40, height: 40 };
const DIRECTORY = process.env.V84_OUTPUT_DIR;

function save(name: string, data: Buffer) {
  if (DIRECTORY === undefined) return;
  mkdirSync(DIRECTORY, { recursive: true });
  writeFileSync(`${DIRECTORY}/${name}`, data);
}

async function card(page: Page, fill: Rgb = TEAL, x = CARD.x) {
  const frame = { ...CARD, x };
  const id = await ok(page, { type: 'createFrame', frame, name: 'Card', fill, stroke: null });
  // Page space, as every create command takes it.
  const placed = { ...BADGE, x: x + BADGE.x, y: CARD.y + BADGE.y };
  const badge = await rectangle(page, id, placed, RED);
  return { id, badge };
}

/** What an open card must look like: a group of its background and its badge. */
async function reference(page: Page, fill: Rgb = TEAL, x = CARD.x) {
  const ids = [];
  for (const [frame, color] of [
    [{ ...CARD, x }, fill],
    [{ ...BADGE, x: x + BADGE.x, y: CARD.y + BADGE.y }, RED],
  ] as const) {
    ids.push(await ok(page, { type: 'createRectangle', frame, fill: color, stroke: null }));
  }
  return ok(page, { type: 'groupNodes', ids, kind: 'group' });
}

const clip = (page: Page, id: string, clipContent: boolean) =>
  ok(page, { type: 'setNodeProps', id, props: { clipContent } });

/** A JPEG's size and the colour of its pixel at `x`, `y`, as the browser decodes it. */
const jpegAt = (page: Page, file: Buffer, x: number, y: number) =>
  page.evaluate(
    async ({ base64, at }) => {
      const image = new Image();
      image.src = `data:image/jpeg;base64,${base64}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return [canvas.width, canvas.height, ...context.getImageData(at[0]!, at[1]!, 1, 1).data];
    },
    { base64: file.toString('base64'), at: [x, y] },
  );

/** The page box of a one-page PDF, and how often its content fills in the badge's red and clips. */
function pdfPage(file: Buffer) {
  const raw = file.toString('latin1');
  const streams = [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/gu)].map((match) => {
    const bytes = Buffer.from(match[1]!, 'latin1');
    try {
      return inflateSync(bytes).toString('latin1');
    } catch {
      return match[1]!;
    }
  });
  const content = streams.join('\n');
  return {
    size: /\/MediaBox \[([^\]]+)\]/u.exec(raw)?.[1],
    badges: content.match(/^1 0 0 rg$/gmu)?.length ?? 0,
    clips: content.match(/\bW\*?\s+n\b/gu)?.length ?? 0,
  };
}

test('V84-A08 exports hold the badge outside an open frame and cut it for a clipping one', async ({
  page,
}) => {
  await openStudio(page);
  const { id } = await card(page);
  const cut = await png(page, id, 1);
  expect([cut.width, cut.height]).toEqual([100, 80]);
  await matchesSvg(page, id, 'cut', cut);
  const cutJpeg = await jpegAt(page, await exportFile(page, id, 'jpg'), 90, 8);
  expect(cutJpeg.slice(0, 2)).toEqual([100, 80]);
  const cutPdf = await exportFile(page, id, 'pdf');
  expect(pdfPage(cutPdf)).toEqual({ size: '0 0 100 80', badges: 1, clips: 1 });
  await clip(page, id, false);
  const open = await png(page, id, 1);
  expect([open.width, open.height]).toEqual([120, 100]);
  // The clipping frame shows the open one's picture inside its box.
  const inside = { ...cut, data: new Float64Array(cut.data.length) };
  for (let y = 0; y < 80; y += 1) {
    const from = (y + 20) * open.width * 4;
    inside.data.set(open.data.subarray(from, from + 400), y * 400);
  }
  expect(difference(cut, inside).worst).toBeLessThanOrEqual(1);
  await matchesSvg(page, id, 'open', open);
  for (const format of ['png', 'jpg', 'svg', 'pdf'] as const) {
    save(`open.${format}`, await exportFile(page, id, format));
  }
  const jpeg = await jpegAt(page, await exportFile(page, id, 'jpg'), 110, 8);
  expect(jpeg.slice(0, 2)).toEqual([120, 100]);
  expect(jpeg[2]).toBeGreaterThan(240);
  expect(jpeg[3]).toBeLessThan(15);
  expect(pdfPage(await exportFile(page, id, 'pdf'))).toEqual({
    size: '0 0 120 100',
    badges: 1,
    clips: 0,
  });

  await ok(page, { type: 'setNodeProps', id, props: { visible: false } });
  const same = await png(page, await reference(page), 1);
  expect(difference(open, same).worst).toBeLessThanOrEqual(1);
});

const EFFECTS: Readonly<
  Record<string, { effects: readonly EffectInput[]; fill: Rgb; alpha: number }>
> = {
  'shadow at half opacity': {
    effects: [{ kind: 'dropShadow', radius: 12, offsetX: 6, offsetY: 10, color: SHADE }],
    fill: TEAL,
    alpha: 0.5,
  },
  'background blur': { effects: [{ kind: 'backgroundBlur', radius: 12 }], fill: GLASS, alpha: 1 },
};

for (const [name, { effects, fill, alpha }] of Object.entries(EFFECTS)) {
  test(`V84-A08 ${name} covers the part outside`, async ({ page }) => {
    await openStudio(page);
    // Stripes behind, for the background blur, on one artboard that is exported.
    const make = async (kind: 'open' | 'group') => {
      const board = await ok(page, {
        type: 'createFrame',
        frame: { x: 0, y: 0, width: 300, height: 260 },
        name: kind,
        fill: { r: 1, g: 1, b: 1, a: 1 },
        stroke: null,
      });
      for (let x = 0; x < 300; x += 40) {
        await rectangle(
          page,
          board,
          { x, y: 0, width: 20, height: 260 },
          { r: 0, g: 0, b: 1, a: 1 },
        );
      }
      const own = kind === 'open' ? (await card(page, fill)).id : await reference(page, fill);
      if (kind === 'open') await clip(page, own, false);
      await ok(page, { type: 'moveNodes', ids: [own], parent: board, index: 8 });
      await addEffects(page, own, effects);
      await opacity(page, own, alpha);
      return board;
    };
    const open = await make('open');
    const actual = await png(page, open, 1);
    save(`${name}.png`, await exportFile(page, open, 'png'));
    await matchesSvg(page, open, name, actual);
    await ok(page, { type: 'setNodeProps', id: open, props: { visible: false } });
    const result = difference(actual, await png(page, await make('group'), 1));
    console.log(`A08 ${name}: ${result.worst.toFixed(2)}/255 at ${result.at}`);
    expect(result.worst, result.at).toBeLessThanOrEqual(2);
  });
}

test('V84-A08 a batch entry is as large as frame and badge', async ({ page }) => {
  await openStudio(page);
  const { id } = await card(page);
  await clip(page, id, false);
  await card(page, TEAL, 400);
  await ok(page, { type: 'setSelection', ids: [] });
  await page.getByLabel('Export format').selectOption('pdf');
  await page.getByLabel('Each artboard separately').check();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-button').click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  const sizes = [
    ...Buffer.concat(chunks)
      .toString('latin1')
      .matchAll(/\/MediaBox \[([^\]]+)\]/gu),
  ];
  expect(sizes.map((match) => match[1])).toEqual(['0 0 120 100', '0 0 100 80']);
});

test('V84-A09 the switch in the panel: see, click and nudge the part outside, undo', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openStudio(page);
  const { id, badge } = await card(page);
  const canvas = page.locator('[data-testid="studio-canvas"] canvas');
  const client = (x: number, y: number) =>
    page.evaluate(
      (point) => {
        const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
        const { position, zoom } = editor.getSnapshot().viewport;
        const element = document.querySelector<HTMLCanvasElement>(
          '[data-testid="studio-canvas"] canvas',
        )!;
        const rect = element.getBoundingClientRect();
        return {
          x: rect.left + element.clientLeft + (point.x - position.x) * zoom,
          y: rect.top + element.clientTop + (point.y - position.y) * zoom,
        };
      },
      { x, y },
    );
  const read = () =>
    page.evaluate(
      (ids) => {
        const { selection, document } = (
          window as unknown as { __p5Host: Hook }
        ).__p5Host.editor.getSnapshot();
        const node = document.nodes[ids.badge]!;
        return {
          selection: [...selection],
          parent: node.parent,
          frame: node.frame,
          open: (document.nodes[ids.id] as { clipContent?: false }).clipContent === false,
        };
      },
      { id, badge },
    );
  /** Red minus green on the canvas at the outer part of the badge: 255 where it is drawn. */
  const redness = async () => {
    const at = await client(212, 88);
    const shot = await page.screenshot({ clip: { x: at.x - 2, y: at.y - 2, width: 4, height: 4 } });
    const image = await pixels(page, shot);
    const middle = ((image.height >> 1) * image.width + (image.width >> 1)) * 4;
    return Math.round((image.data[middle]! - image.data[middle + 1]!) * 255);
  };
  const undo = async () => {
    await canvas.focus();
    await page.keyboard.press('ControlOrMeta+Z');
  };

  await ok(page, { type: 'setSelection', ids: [id] });
  await ok(page, { type: 'zoomTo', target: 'selection' });
  await ok(page, { type: 'zoomBy', factor: 0.5 });
  await ok(page, { type: 'setSelection', ids: [] });
  // Wait for the first drawing: the badge's part inside the card is red.
  const inside = await client(190, 110);
  await expect
    .poll(
      async () => {
        const shot = await page.screenshot({
          clip: { x: inside.x - 2, y: inside.y - 2, width: 4, height: 4 },
        });
        return Math.round((await pixels(page, shot)).data[0]! * 255);
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(240);
  expect(await redness()).toBeLessThan(20);

  await ok(page, { type: 'setSelection', ids: [id] });
  const box = page.getByRole('checkbox', { name: 'Clip content' });
  await expect(box).toBeChecked();
  await box.uncheck();
  expect((await read()).open).toBe(true);
  await expect(box).not.toBeChecked();
  await ok(page, { type: 'setSelection', ids: [] });
  await expect.poll(redness, { timeout: 30_000 }).toBeGreaterThan(240);
  await ok(page, { type: 'setSelection', ids: [id] });
  save('canvas-open.png', await page.screenshot());
  await ok(page, { type: 'setSelection', ids: [] });

  // A click on the outer part selects the badge; a nudge by it leaves the badge in the card.
  const from = await client(212, 88);
  await page.mouse.click(from.x, from.y);
  expect((await read()).selection).toEqual([badge]);
  const to = await client(218, 84);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  const nudged = await read();
  expect(nudged.parent).toBe(id);
  expect(nudged.frame.x).toBeGreaterThan(BADGE.x);

  await undo();
  expect((await read()).frame).toEqual(BADGE);
  await undo();
  expect((await read()).open).toBe(false);
  await ok(page, { type: 'setSelection', ids: [] });
  await expect.poll(redness, { timeout: 30_000 }).toBeLessThan(20);
  expect(errors).toEqual([]);
});
