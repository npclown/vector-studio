import { mkdirSync } from 'node:fs';
import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { ok, openStudio, png, rectangle, RED, TEAL } from '../v30-export/support.js';

// V-170 contract (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), V170-A08: what a
// smoothed corner shows in the studio (`?test=1&layout=studio`). A box of 400 with a radius of 100 at
// 100 % leaves today's round corner by up to 3.3 px. 80 to 81 px from its corner today's edge is at
// most 2.1 px below the top and the smooth one at least 4.9 px, so the pixel at 3 px lies wholly between
// them. The key is set by command; every other input goes to the page and never to the system. Runs in
// playwright.v170-corners.config.ts. V170_SHOTS names a folder for the screenshots.

type Capture = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type Hooks = Readonly<{
  __p5Host: Readonly<{ editor: Editor }>;
  __nextHostRenderer?: Readonly<{ capture: () => Promise<Capture> }>;
}>;

const SHOTS = process.env.V170_SHOTS;
if (SHOTS !== undefined) test.use({ deviceScaleFactor: 2 });

const BOX = { x: 0, y: 0, width: 400, height: 400 };
const ROUND = { cornerRadii: [100, 100, 100, 100], cornerSmoothing: 1 } as const;
/** The middle of the probe pixel, and of the one 4 px further in. */
const PROBE = { x: 319.5, y: 3.5 };
const WITHIN = { x: 319.5, y: 7.5 };
/** Beyond the box and beyond today's round corner. */
const BESIDE = { x: 410.5, y: 3.5 };
const CORNER = { x: 398.5, y: 1.5 };

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openStudio(page);
  await page.waitForFunction(
    () => (window as unknown as Hooks).__nextHostRenderer !== undefined,
    undefined,
    { timeout: 60_000 },
  );
  await ok(page, { type: 'setSnapping', enabled: false });
  await ok(page, { type: 'setViewport', camera: { position: { x: -40, y: -40 }, zoom: 1 } });
});
test.afterEach(() => expect(errors).toEqual([]));

/** The canvas's colours at page points, 0 to 255. */
async function colours(page: Page, points: readonly { x: number; y: number }[]) {
  return page.evaluate(async (list) => {
    const { __p5Host, __nextHostRenderer } = window as unknown as Required<Hooks>;
    const { viewport } = __p5Host.editor.getSnapshot();
    const frame = await __nextHostRenderer.capture().catch(() => null);
    if (frame === null) return [];
    const scale = viewport.zoom * frame.devicePixelRatio;
    return list.map(({ x, y }) => {
      const column = Math.floor((x - viewport.position.x) * scale);
      const row = Math.floor((y - viewport.position.y) * scale);
      const at = (row * frame.width + column) * 4;
      return Array.from({ length: 3 }, (_, c) => frame.rgba[at + c]!).join();
    });
  }, points);
}
const text = ({ r, g, b }: typeof RED) => [r, g, b].map((v) => Math.round(v * 255)).join();

/** Whether each point shows the canvas (`-`), or a colour given by its letter. */
async function shows(page: Page, letters: Record<string, typeof RED>, wanted: string) {
  await ok(page, { type: 'setSelection', ids: [] });
  await expect
    .poll(
      async () => {
        const [beside, ...found] = await colours(page, [BESIDE, PROBE, WITHIN, CORNER]);
        return found
          .map((colour) => {
            if (colour === beside) return '-';
            const near = Object.entries(letters).find(([, value]) => {
              const [a, b] = [colour, text(value)].map((entry) => entry.split(',').map(Number));
              return a!.every((channel, i) => Math.abs(channel - b![i]!) <= 2);
            });
            return near?.[0] ?? `(${colour})`;
          })
          .join('');
      },
      { timeout: 60_000 },
    )
    .toBe(wanted);
}
async function shoot(page: Page, name: string) {
  if (SHOTS === undefined) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}
const style = (id: string, value: object) =>
  ({ type: 'setStyle', ids: [id], style: value }) as const;

/** The probe's pixels in the PNG of layer `id`: its alpha in the gap and 4 px further in. */
async function exported(page: Page, id: string) {
  const image = await png(page, id, 1);
  expect([image.width, image.height]).toEqual([400, 400]);
  return [PROBE, WITHIN].map(({ x, y }) => {
    const at = (Math.floor(y) * image.width + Math.floor(x)) * 4;
    return image.data[at + 3];
  });
}

test('V170-A08 a rectangle shows the canvas in the gap, and in its PNG nothing', async ({
  page,
}) => {
  const layer = await onPage(page);
  await ok(page, style(layer, { cornerRadii: ROUND.cornerRadii }));
  await shows(page, { T: TEAL }, 'TT-');
  expect(await exported(page, layer)).toEqual([1, 1]);
  await shoot(page, 'rectangle-plain');
  await ok(page, style(layer, { cornerSmoothing: 1 }));
  await shows(page, { T: TEAL }, '-T-');
  expect(await exported(page, layer)).toEqual([0, 1]);
  await shoot(page, 'rectangle-smooth');
  await ok(page, { type: 'undo' });
  await shows(page, { T: TEAL }, 'TT-');
});
const onPage = (page: Page) =>
  ok(page, { type: 'createRectangle', frame: BOX, fill: TEAL, stroke: null });

test('V170-A08 a frame’s background is smooth, its content cut by the round corner', async ({
  page,
}) => {
  const frame = { type: 'createFrame', frame: BOX, fill: TEAL, stroke: null } as const;
  const id = await ok(page, frame);
  await ok(page, style(id, ROUND));
  await shows(page, { T: TEAL }, '-T-');
  expect(await exported(page, id)).toEqual([0, 1]);
  await rectangle(page, id, BOX, RED);
  await shows(page, { T: TEAL, R: RED }, 'RR-');
  await shoot(page, 'frame-with-child');
});

test('V170-A08 an instance shows its component’s corners', async ({ page }) => {
  const id = await ok(page, {
    ...{ type: 'createFrame', frame: { ...BOX, x: 1000 }, fill: TEAL, stroke: null },
  });
  await ok(page, style(id, ROUND));
  const component = await ok(page, { type: 'createSymbol', ids: [id] });
  const instance = await ok(page, { type: 'createInstance', symbol: component, frame: BOX });
  await shows(page, { T: TEAL }, '-T-');
  expect(await exported(page, instance)).toEqual([0, 1]);
});

test('V170-A08 a text made in the gap takes the colour it takes on the layer', async ({ page }) => {
  const id = await onPage(page);
  await ok(page, style(id, ROUND));
  await shows(page, { T: TEAL }, '-T-');
  const canvas = page.locator('canvas[data-text-edit-focus]');
  const place = (await canvas.boundingBox())!;
  /** The colour of a text made with the text tool at a page point. */
  const made = async ({ x, y }: typeof PROBE) => {
    await ok(page, { type: 'setSelection', ids: [] });
    await canvas.focus();
    await page.keyboard.press('t');
    await page.mouse.click(place.x + x + 40, place.y + y + 40);
    await expect(page.getByTestId('text-caret')).toHaveCount(1);
    await page.keyboard.type('a');
    await page.keyboard.press('Escape');
    return page.evaluate(() => {
      const { editor } = (window as unknown as Hooks).__p5Host;
      const { document, selection } = editor.getSnapshot();
      const node = document.nodes[selection[0]!]!;
      if (node.type !== 'text') return node.type;
      const { color } = node.runs[0]!;
      return 'r' in color ? [color.r, color.g, color.b].join() : 'no colour';
    });
  };
  const [inGap, onLayer, onCanvas] = [
    await made(PROBE),
    await made({ x: 200, y: 200 }),
    await made(CORNER),
  ];
  expect(inGap).toBe(onLayer);
  expect(onCanvas).not.toBe(onLayer);
});
