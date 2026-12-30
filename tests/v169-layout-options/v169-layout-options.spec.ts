import { readFile } from 'node:fs/promises';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), V169-A10: the
// "Baseline" option and the two buttons of the section "Auto layout" in the studio, from an empty
// canvas. No key is a system key. Runs in playwright.v169-layout-options.config.ts. V169_SHOTS names a
// folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type Hooks = Readonly<{
  __p5Host?: Hook;
  __nextHostRenderer?: Readonly<{ capture: () => Promise<Frame> }>;
}>;
type Point = readonly [number, number];

const SHOTS = process.env.V169_SHOTS;
if (SHOTS !== undefined) test.use({ deviceScaleFactor: 2 });

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

async function ready(page: Page) {
  await page.waitForFunction(() => {
    const hooks = window as unknown as Hooks;
    return hooks.__p5Host !== undefined && hooks.__nextHostRenderer !== undefined;
  });
  await expect(page.getByTestId('property-panel')).toBeVisible();
}
async function open(page: Page, query = '') {
  await page.goto(`/?test=1&layout=studio&persist=1${query}`);
  await ready(page);
}
async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}
const select = (page: Page, ...ids: readonly string[]) => ok(page, { type: 'setSelection', ids });

const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const align = (page: Page) => page.getByTestId('auto-layout-counter');
const strokes = (page: Page) => page.getByTestId('auto-layout-strokes');
const first = (page: Page) => page.getByTestId('auto-layout-first-on-top');
const section = (page: Page) => page.locator('fieldset', { has: strokes(page) });

/** The frames of these layers, as x, y, width and height. */
const read = (page: Page, ids: readonly string[]) =>
  page.evaluate((all) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { nodes } = editor.getSnapshot().document;
    return all.map((id) => {
      const { x, y, width, height } = nodes[id]!.frame;
      return [x, y, width, height] as const;
    });
  }, ids);

const COLOURS = {
  red: { r: 1, g: 0, b: 0, a: 1 },
  lime: { r: 0, g: 1, b: 0, a: 1 },
  blue: { r: 0, g: 0, b: 1, a: 1 },
} as const;

/** Wraps `ids` in a frame that hugs them as a row, and selects it: Shift+A, then "→". */
async function row(page: Page, ids: readonly string[]): Promise<string> {
  await select(page, ...ids);
  await canvas(page).focus();
  await page.keyboard.press('Shift+A');
  await expect(strokes(page)).toBeVisible();
  await page.getByTestId('auto-layout-horizontal').click();
  await expect(page.getByTestId('auto-layout-horizontal')).toHaveAttribute('aria-pressed', 'true');
  return page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.getSnapshot().selection[0]!;
  });
}

const TEXTS = [12, 32] as const;
const texts = (page: Page) =>
  Promise.all(
    TEXTS.map(async (size, at) => {
      const [id] = await ok(page, {
        type: 'createText',
        frame: { x: 100 + at * 100, y: 100, width: 80, height: 40 },
        sizing: 'autoWidth',
        runs: [{ text: 'Label', family: 'Arial', size, color: COLOURS.red }],
      });
      return id!;
    }),
  );
/** Where the first line of each text stands in its parent. */
const lines = (page: Page, ids: readonly string[]) =>
  page.evaluate((all) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { nodes } = editor.getSnapshot().document;
    return all.map(
      (id) => nodes[id]!.frame.y + editor.query({ type: 'textLayout', id })!.lines[0]!.baseline,
    );
  }, ids);

/** Three rectangles of 60 in a row with a gap of −20: red, lime, blue. */
async function stack(page: Page) {
  const ids: string[] = [];
  for (const [at, color] of Object.values(COLOURS).entries()) {
    const frame = { x: 200 + at * 80, y: 200, width: 60, height: 60 };
    const [id] = await ok(page, { type: 'createRectangle', frame });
    await ok(page, { type: 'setStyle', ids: [id!], style: { fill: color } });
    ids.push(id!);
  }
  const holder = await row(page, ids);
  const gap = page.getByRole('textbox', { name: 'Gap', exact: true });
  await gap.fill('-20');
  await gap.press('Enter');
  await expect.poll(async () => (await read(page, [holder]))[0]![2]).toBe(140);
  return { ids, holder };
}

const name = ([r, g, b]: readonly number[]) =>
  r! > 200 && g! < 60 && b! < 60
    ? 'red'
    : r! < 60 && g! > 200 && b! < 60
      ? 'lime'
      : r! < 60 && g! < 60 && b! > 200
        ? 'blue'
        : `${r} ${g} ${b}`;
/** The colours of the canvas at places of the holder's own space. */
const drawn = async (page: Page, holder: string, points: readonly Point[]) => {
  const [x, y] = (await read(page, [holder]))[0]!;
  const pixels = await page.evaluate(
    async (places) => {
      const hooks = window as unknown as Required<Hooks>;
      const { viewport } = hooks.__p5Host.editor.getSnapshot();
      const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
      if (frame === null) return [];
      const scale = viewport.zoom * frame.devicePixelRatio;
      return places.map(([px, py]) => {
        const column = Math.floor((px - viewport.position.x) * scale);
        const line = Math.floor((py - viewport.position.y) * scale);
        const at = (line * frame.width + column) * 4;
        return [frame.rgba[at]!, frame.rgba[at + 1]!, frame.rgba[at + 2]!];
      });
    },
    points.map(([px, py]) => [x + px, y + py] as const),
  );
  return pixels.map(name);
};
/** Inside each rectangle alone, then the overlaps of the first two and of the last two. */
const PLACES: readonly Point[] = [
  [15, 20],
  [70, 20],
  [125, 20],
  [50, 20],
  [90, 20],
];
const ORDER = {
  last: ['red', 'lime', 'blue', 'lime', 'blue'],
  first: ['red', 'lime', 'blue', 'red', 'lime'],
} as const;
const shows = (page: Page, holder: string, order: keyof typeof ORDER) =>
  expect.poll(() => drawn(page, holder, PLACES), { timeout: 60_000 }).toEqual(ORDER[order]);

/** The colours of the exported PNG of the selected layer at the same places. */
async function exported(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-button').click(),
  ]);
  const file = await readFile(await download.path());
  expect(file.subarray(1, 4).toString()).toBe('PNG');
  const pixels = await page.evaluate(
    async ({ base64, places }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const scale = image.naturalWidth / 140;
      const context = new OffscreenCanvas(image.naturalWidth, image.naturalHeight).getContext(
        '2d',
      )!;
      context.drawImage(image, 0, 0);
      return places.map(([x, y]) => [...context.getImageData(x * scale, y * scale, 1, 1).data]);
    },
    { base64: file.toString('base64'), places: PLACES },
  );
  return pixels.map(name);
}

test('V169-A10 "Baseline" stands two texts of a row on one line', async ({ page }) => {
  await open(page);
  const ids = await texts(page);
  await row(page, ids);
  await expect(align(page)).toHaveValue('start');
  const before = await read(page, ids);
  const [small, large] = await lines(page, ids);
  expect(Math.abs(small! - large!)).toBeGreaterThan(5);

  await align(page).selectOption({ label: 'Baseline' });
  await expect(align(page)).toHaveValue('baseline');
  const [low, high] = await lines(page, ids);
  expect(Math.abs(low! - high!)).toBeLessThan(0.5);
  await ok(page, { type: 'undo' });
  await expect(align(page)).toHaveValue('start');
  expect(await read(page, ids)).toEqual(before);

  // A column has no such option.
  await page.getByTestId('auto-layout-vertical').click();
  await expect(align(page).locator('option')).toHaveText(['Start', 'Centre', 'End']);
});

test('V169-A10 a hugging frame grows by its inside stroke', async ({ page }) => {
  await open(page);
  const frame = { x: 200, y: 200, width: 60, height: 40 };
  const [child] = await ok(page, { type: 'createRectangle', frame });
  const holder = await row(page, [child!]);
  const stroke = { color: COLOURS.red, width: 8, align: 'inside' } as const;
  await ok(page, { type: 'setStyle', ids: [holder], style: { stroke } });
  const both = [holder, child!];
  const [outer, inner] = await read(page, both);

  await strokes(page).click();
  await expect(strokes(page)).toHaveAttribute('aria-pressed', 'true');
  const [grown, moved] = await read(page, both);
  expect([grown![2] - outer![2], grown![3] - outer![3]]).toEqual([16, 16]);
  expect([moved![0] - inner![0], moved![1] - inner![1]]).toEqual([8, 8]);
  await strokes(page).click();
  await expect(strokes(page)).toHaveAttribute('aria-pressed', 'false');
  expect((await read(page, both))[0]!.slice(2)).toEqual(outer!.slice(2));
});

test('V169-A10 "First on top" on the canvas, in a PNG and under a click', async ({ page }) => {
  await open(page);
  const { ids, holder } = await stack(page);
  await shows(page, holder, 'last');
  expect(await exported(page)).toEqual(ORDER.last);
  const places = await read(page, ids);

  await first(page).click();
  await expect(first(page)).toHaveAttribute('aria-pressed', 'true');
  await shows(page, holder, 'first');
  expect(await exported(page)).toEqual(ORDER.first);
  expect(await read(page, ids)).toEqual(places);

  // A click picks the frame, and one with Ctrl the layer inside it.
  await select(page);
  const at = (await canvas(page).boundingBox())!;
  const point = await page.evaluate((id) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, viewport } = editor.getSnapshot();
    const { x, y } = document.nodes[id]!.frame;
    return [
      (x + 50 - viewport.position.x) * viewport.zoom,
      (y + 20 - viewport.position.y) * viewport.zoom,
    ] as const;
  }, holder);
  await page.mouse.click(at.x + point[0], at.y + point[1]);
  await page.keyboard.down('Control');
  await page.mouse.click(at.x + point[0], at.y + point[1]);
  await page.keyboard.up('Control');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
        return editor.getSnapshot().selection;
      }),
    )
    .toEqual([ids[0]]);
});

test('V169-A10 a reload keeps the three', async ({ page }) => {
  await open(page);
  const { holder } = await stack(page);
  await align(page).selectOption('baseline');
  await strokes(page).click();
  await first(page).click();
  // Longer than the autosave's delay, so "saved" is about the last change.
  await page.waitForTimeout(1_500);
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'saved');
  await page.reload();
  await ready(page);
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
        return Object.hasOwn(editor.getSnapshot().document.nodes, id);
      }, holder),
    )
    .toBe(true);
  await select(page, holder);
  await expect(align(page)).toHaveValue('baseline');
  await expect(strokes(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(first(page)).toHaveAttribute('aria-pressed', 'true');
  await shows(page, holder, 'first');
});

for (const [language, legend, option, names] of [
  ['en', 'Auto layout', 'Baseline', ['Strokes take up space', 'First on top']],
  ['ko', '자동 레이아웃', '기준선', ['윤곽선을 크기에 포함', '첫 레이어를 맨 위에']],
] as const) {
  test(`V169-A10 the words and the room of the heading line, ${language}`, async ({ page }) => {
    await open(page, `&lang=${language}`);
    await row(page, await texts(page));
    await align(page).selectOption({ label: option });
    const heading = section(page).locator('legend');
    await expect(heading).toHaveText(legend);
    const box = (await section(page).boundingBox())!;
    const words = (await heading.boundingBox())!;
    const direction = (await page.getByTestId('auto-layout-horizontal').boundingBox())!;
    let left = words.x + words.width;
    for (const [at, button] of [strokes(page), first(page)].entries()) {
      await expect(button).toHaveAccessibleName(names[at]!);
      await expect(button).toHaveAttribute('title', names[at]!);
      const place = (await button.boundingBox())!;
      // Right of the words, inside the section, above its first line.
      expect(place.x).toBeGreaterThanOrEqual(left);
      left = place.x + place.width;
      expect(left).toBeLessThanOrEqual(box.x + box.width);
      expect(place.y).toBeGreaterThanOrEqual(box.y - 4);
      expect(place.y + place.height).toBeLessThanOrEqual(direction.y);
    }
    console.log(`V169 ${language}: section ${box.height} px`);
    if (SHOTS === undefined) return;
    for (const theme of ['light', 'dark'] as const) {
      await open(page, `&lang=${language}&theme=${theme}`);
      await row(page, await texts(page));
      await align(page).selectOption({ label: option });
      await first(page).click();
      await page.mouse.move(400, 500);
      await section(page).screenshot({ path: `${SHOTS}/${language}-${theme}.png` });
    }
  });
}
