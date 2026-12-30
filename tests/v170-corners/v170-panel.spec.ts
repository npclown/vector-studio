import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { home, ok, pointAt, read, ready } from '../v129-editable-booleans/support.js';
import { png } from '../v30-export/support.js';

// V-170 contract (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), unit U3: the
// fields "Smoothing" and "Corner radius" pressed and typed in (V170-A14, A15), what they draw, store
// and export (A16), and the room of the heading line (A17). Each test starts from an empty canvas; every
// input goes to the page and never to the system. Runs in playwright.v170-corners.config.ts.
// V170_SHOTS names a folder for the screenshots.

type Capture = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type Hooks = Readonly<{
  __p5Host: Readonly<{ editor: Editor }>;
  __nextHostRenderer?: Readonly<{ capture: () => Promise<Capture> }>;
}>;
type Point = readonly [x: number, y: number];

const SHOTS = process.env.V170_SHOTS;
if (SHOTS !== undefined) test.use({ deviceScaleFactor: 2 });

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

async function drawable(page: Page) {
  await ready(page);
  await page.waitForFunction(
    () => (window as unknown as Hooks).__nextHostRenderer !== undefined,
    undefined,
    { timeout: 60_000 },
  );
  await ok(page, { type: 'setSnapping', enabled: false });
  await home(page);
}
async function open(page: Page, query = '') {
  await page.goto(`/?test=1&layout=studio&persist=1${query}`);
  await drawable(page);
}
/** Stores the document and opens the page again. */
async function reload(page: Page) {
  const { id, nodes } = await read(page);
  const written = () =>
    page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect.poll(written).toBe(true);
  await page.reload();
  await drawable(page);
  const after = await read(page);
  expect([after.id, after.nodes]).toEqual([id, nodes]);
}
const drag = async (page: Page, from: Point, to: Point) => {
  await page.mouse.move(...(await pointAt(page, ...from)));
  await page.mouse.down();
  await page.mouse.move(...(await pointAt(page, ...to)), { steps: 8 });
  await page.mouse.up();
};
/** Picks a tool in the toolbar and drags its box; the ID of what it drew. */
async function draw(page: Page, tool: string, from: Point, to: Point) {
  await page.getByTestId(`tool-${tool}`).click();
  await drag(page, from, to);
  const { selection } = await read(page);
  expect(selection).toHaveLength(1);
  return selection[0]!;
}
const select = (page: Page, ...ids: readonly string[]) => ok(page, { type: 'setSelection', ids });
const node = async (page: Page, id: string) =>
  (await read(page)).nodes[id] as unknown as Readonly<Record<string, unknown>>;
const depth = (page: Page) =>
  page.evaluate(() => (window as unknown as Hooks).__p5Host.editor.getSnapshot().history.undoDepth);

const field = (page: Page, name: string) =>
  page.locator('.vs-right').getByRole('textbox', { name, exact: true });
const toggle = (page: Page) => page.getByTestId('corner-smoothing-toggle');
const smoothing = (page: Page) => page.getByTestId('corner-smoothing');
const section = (page: Page) => page.locator('fieldset', { has: toggle(page) });

/** Types `text` in a field and presses Enter; it then shows `shown`, after `steps` undo steps. */
async function type(page: Page, name: string, text: string, shown = text, steps = 1) {
  const before = await depth(page);
  await field(page, name).fill(text);
  await field(page, name).press('Enter');
  await expect(field(page, name)).toHaveValue(shown);
  await expect(field(page, name)).toHaveAttribute('aria-invalid', 'false');
  expect(await depth(page), `${name} ${text}`).toBe(before + steps);
}
/** Types a text that the field refuses, and takes it back. */
async function refused(page: Page, name: string, text: string) {
  const before = await depth(page);
  const shown = await field(page, name).inputValue();
  await field(page, name).fill(text);
  await field(page, name).press('Enter');
  await expect(field(page, name)).toHaveAttribute('aria-invalid', 'true');
  expect(await depth(page), `${name} ${text}`).toBe(before);
  await field(page, name).press('Escape');
  await expect(field(page, name)).toHaveValue(shown);
}
async function shoot(page: Page, name: string) {
  if (SHOTS === undefined) return;
  await page.screenshot({ path: `${SHOTS}/u3-${name}-${test.info().project.name}.png` });
}

/** The canvas's zoom while its pixels are read: a corner of 1 px is 8 px wide there. */
const ZOOM = 8;
/** Whether the canvas shows the green of a new shape (V-60) at a page point, or nothing. */
async function drawn(page: Page, [x, y]: Point): Promise<string> {
  // The point stands 100 px from the canvas's corner, where no panel or ruler covers it.
  const camera = { position: { x: x - 100 / ZOOM, y: y - 100 / ZOOM }, zoom: ZOOM };
  await ok(page, { type: 'setViewport', camera });
  return page.evaluate(
    async ([px, py]) => {
      const { __p5Host, __nextHostRenderer } = window as unknown as Required<Hooks>;
      const { viewport } = __p5Host.editor.getSnapshot();
      const frame = await __nextHostRenderer.capture().catch(() => null);
      if (frame === null) return 'no frame';
      const scale = viewport.zoom * frame.devicePixelRatio;
      const column = Math.floor((px! - viewport.position.x) * scale);
      const row = Math.floor((py! - viewport.position.y) * scale);
      const at = (row * frame.width + column) * 4;
      const [r, g, b] = [0, 1, 2].map((lane) => frame.rgba[at + lane]!);
      const near = (wanted: readonly number[]) =>
        [r!, g!, b!].every((value, lane) => Math.abs(value - wanted[lane]!) <= 3);
      return near([43, 138, 62]) ? 'shape' : near([0, 0, 0]) ? 'canvas' : `${r} ${g} ${b}`;
    },
    [x, y],
  );
}
/** Expects these page points in the shape and outside it, on the canvas. */
async function shows(page: Page, within: readonly Point[], outside: readonly Point[]) {
  const { selection } = await read(page);
  await select(page);
  for (const [points, wanted] of [
    [within, 'shape'],
    [outside, 'canvas'],
  ] as const) {
    for (const point of points) {
      await expect
        .poll(() => drawn(page, point), { message: `${point.join()}`, timeout: 60_000 })
        .toBe(wanted);
    }
  }
  await home(page);
  await select(page, ...selection);
}
/** The same in the PNG of layer `id` at 4x, whose frame starts at `from`. */
async function exports(
  page: Page,
  id: string,
  from: Point,
  within: readonly Point[],
  outside: readonly Point[],
) {
  const image = await png(page, id, 4);
  const { width, height } = (await node(page, id)).frame as { width: number; height: number };
  expect([image.width, image.height]).toEqual([width * 4, height * 4]);
  const alpha = ([x, y]: Point) => {
    const [column, row] = [Math.floor((x - from[0]) * 4), Math.floor((y - from[1]) * 4)];
    return image.data[(row * image.width + column) * 4 + 3];
  };
  expect(within.map(alpha)).toEqual(within.map(() => 1));
  expect(outside.map(alpha)).toEqual(outside.map(() => 0));
}

/** The four mirror images of a point given from the top left corner of a box. */
const mirrored = ([x, y]: Point, width: number, height: number): readonly Point[] => [
  [x, y],
  [width - x, y],
  [width - x, height - y],
  [x, height - y],
];

test('V170-A16 a rectangle is rounded and smoothed in the panel, stored and exported', async ({
  page,
}) => {
  await open(page);
  const id = await draw(page, 'rectangle', [0, 0], [400, 300]);
  await type(page, 'Corner radius top left', '80');
  expect(await node(page, id)).toMatchObject({
    frame: { x: 0, y: 0, width: 400, height: 300 },
    cornerRadii: [80, 80, 80, 80],
  });
  // 73 px from the corner the plain edge lies 0.31 px below the top, the one at 60 % 1.31 px.
  const gap = mirrored([73.1, 0.8], 400, 300);
  const within = mirrored([73.1, 2.5], 400, 300);
  const outside = mirrored([20, 20], 400, 300);
  await shows(page, [...gap, ...within], outside);
  await exports(page, id, [0, 0], [...gap, ...within], outside);

  await toggle(page).click();
  await type(page, 'Smoothing', '60');
  expect(await node(page, id)).toMatchObject({ cornerSmoothing: 0.6 });
  await shoot(page, 'rectangle');
  await shows(page, within, [...gap, ...outside]);

  await reload(page);
  await shows(page, within, [...gap, ...outside]);
  await exports(page, id, [0, 0], within, [...gap, ...outside]);
  // The line opens by itself for a smoothed layer.
  await select(page, id);
  await expect(smoothing(page)).toHaveValue('60');
});

test('V170-A16 a polygon is rounded in the panel, stretched, stored and exported', async ({
  page,
}) => {
  await open(page);
  const id = await draw(page, 'polygon', [0, 0], [120, 120]);
  // The top corner of a triangle, and a place below it.
  await shows(page, [[60, 8]], []);
  await type(page, 'Corner radius', '12');
  const shape = { kind: 'polygon', sides: 3, radius: 12 };
  const frame = { x: 0, y: 0, width: 120, height: 120 };
  expect(await node(page, id)).toMatchObject({ shape, frame });
  await shows(page, [[60, 20]], [[60, 8]]);

  // Stretched by the handle at its lower right corner, the corners stay circular.
  await drag(page, [120, 120], [200, 100]);
  expect(await node(page, id)).toMatchObject({
    shape,
    frame: { ...frame, width: 200, height: 100 },
  });
  const within: readonly Point[] = [
    [100, 7],
    [177, 97],
    [23, 97],
  ];
  // Inside the sharp triangle and outside the rounded one.
  const outside: readonly Point[] = [
    [100, 3],
    [194, 98.5],
    [6, 98.5],
  ];
  await shows(page, within, outside);
  await shoot(page, 'polygon');

  await reload(page);
  await shows(page, within, outside);
  await exports(page, id, [0, 0], within, outside);
  await select(page, id);
  await expect(field(page, 'Corner radius')).toHaveValue('12');
  await type(page, 'Corner radius', '0');
  expect((await node(page, id)).shape).toEqual({ kind: 'polygon', sides: 3 });
  await shows(page, [...within, ...outside], []);
});

test('V170-A16 a star is rounded in the panel, stored and exported', async ({ page }) => {
  await open(page);
  const id = await draw(page, 'star', [0, 0], [200, 200]);
  // Inside each sharp tip, and just outside each sharp inner corner (the first is at (129.39,
  // 59.55)), which the radius fills in by 0.78 px.
  const around = ([x, y]: Point) =>
    [0, 1, 2, 3, 4].map((corner): Point => {
      const [sin, cos] = [Math.sin((corner * Math.PI) / 2.5), Math.cos((corner * Math.PI) / 2.5)];
      return [100 + (x - 100) * cos - (y - 100) * sin, 100 + (x - 100) * sin + (y - 100) * cos];
    });
  const tips = around([100, 4]);
  const notches = around([129.62, 59.23]);
  const middles = around([100, 12]);
  await shows(page, [...middles, ...tips], notches);
  await exports(page, id, [0, 0], [...middles, ...tips], notches);
  await type(page, 'Corner radius', '6');
  expect((await node(page, id)).data).toEqual({ points: 5, innerRatio: 0.5, cornerRadius: 6 });
  await shows(page, [...middles, ...notches], tips);
  await shoot(page, 'star');

  await reload(page);
  await shows(page, [...middles, ...notches], tips);
  await exports(page, id, [0, 0], [...middles, ...notches], tips);
  await select(page, id);
  await expect(field(page, 'Corner radius')).toHaveValue('6');
  await type(page, 'Corner radius', '0');
  expect((await node(page, id)).data).toEqual({ points: 5, innerRatio: 0.5 });
  await shows(page, [...middles, ...tips], notches);
});

test('V170-A14 the button opens and closes the line, which a smoothed layer keeps open', async ({
  page,
}) => {
  await open(page);
  const plain = await draw(page, 'rectangle', [0, 0], [100, 80]);
  const other = await draw(page, 'rectangle', [150, 0], [250, 80]);
  const shown = async (open: boolean) => {
    await expect(toggle(page)).toHaveAttribute('aria-expanded', String(open));
    await expect(smoothing(page)).toHaveCount(open ? 1 : 0);
  };
  await shown(false);
  await toggle(page).click();
  await shown(true);
  await expect(smoothing(page)).toHaveValue('0');
  await toggle(page).click();
  await shown(false);

  // Smoothed, the line stays; an undo or a 0 that takes the smoothing away leaves it and the focus.
  await toggle(page).click();
  await type(page, 'Smoothing', '30*2', '60');
  await toggle(page).click();
  await shown(true);
  await select(page, plain);
  await shown(false);
  await select(page, other);
  await shown(true);
  await type(page, 'Smoothing', '0');
  await shown(true);
  await expect(smoothing(page)).toBeFocused();
  expect(await node(page, other)).not.toHaveProperty('cornerSmoothing');
  await toggle(page).click();
  await shown(false);
  await toggle(page).click();
  await select(page, plain);
  await shown(false);
});

test('V170-A14 the field’s arrows, range, drag, and one step for several layers', async ({
  page,
}) => {
  await open(page);
  const box = await draw(page, 'rectangle', [0, 0], [100, 80]);
  const frame = await draw(page, 'frame', [150, 0], [250, 80]);
  const round = await draw(page, 'ellipse', [0, 120], [100, 200]);
  const stored = async () =>
    Promise.all([box, frame, round].map(async (id) => (await node(page, id)).cornerSmoothing));
  await select(page, box);
  await toggle(page).click();
  await type(page, 'Smoothing', '98');
  await smoothing(page).press('ArrowUp');
  await expect(smoothing(page)).toHaveValue('99');
  await smoothing(page).press('Shift+ArrowUp');
  await expect(smoothing(page)).toHaveValue('100');
  for (const text of ['101', '-1', 'abc', '']) await refused(page, 'Smoothing', text);
  await type(page, 'Smoothing', '50+10%', '60');
  await type(page, 'Smoothing', '60', '60', 0);

  await select(page, frame);
  await toggle(page).click();
  await type(page, 'Smoothing', '40');
  expect(await stored()).toEqual([0.6, 0.4, undefined]);
  await ok(page, { type: 'undo' });

  // The rectangle at 60 and the frame at none are mixed; one command sets both and not the ellipse.
  await select(page, box, frame, round);
  await expect(smoothing(page)).toHaveAttribute('data-mixed', 'true');
  await expect(smoothing(page)).toHaveValue('');
  await type(page, 'Smoothing', '25');
  expect(await stored()).toEqual([0.25, 0.25, undefined]);
  await ok(page, { type: 'undo' });
  expect(await stored()).toEqual([0.6, undefined, undefined]);
  await ok(page, { type: 'redo' });

  // A drag of the name down to 0 and up again, in one step.
  const before = await depth(page);
  const name = (await section(page).getByText('Smoothing', { exact: true }).boundingBox())!;
  const [x, y] = [name.x + name.width / 2, name.y + name.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 45, y, { steps: 9 });
  await expect(smoothing(page)).toHaveValue('0');
  await page.mouse.move(x + 10, y, { steps: 9 });
  await expect(smoothing(page)).not.toHaveValue('0');
  await page.mouse.up();
  const value = Number(await smoothing(page).inputValue());
  expect(value).toBeGreaterThan(25);
  expect(await stored()).toEqual([value / 100, value / 100, undefined]);
  expect(await depth(page)).toBe(before + 1);
});

test('V170-A15 the radius of a polygon and of a star', async ({ page }) => {
  await open(page);
  const polygon = await draw(page, 'polygon', [0, 0], [120, 120]);
  const star = await draw(page, 'star', [150, 0], [270, 120]);
  const ellipse = await draw(page, 'ellipse', [0, 150], [120, 270]);
  await expect(field(page, 'Corner radius')).toHaveCount(0);
  for (const [id, other] of [
    [polygon, 'Sides'],
    [star, 'Points'],
  ] as const) {
    await select(page, id);
    await expect(field(page, 'Corner radius')).toHaveValue('0');
    await type(page, 'Corner radius', '0', '0', 0);
    await type(page, 'Corner radius', '4*2', '8');
    await type(page, 'Corner radius', '8', '8', 0);
    await field(page, 'Corner radius').press('ArrowUp');
    await expect(field(page, 'Corner radius')).toHaveValue('9');
    await field(page, 'Corner radius').press('Shift+ArrowDown');
    await expect(field(page, 'Corner radius')).toHaveValue('0');
    await type(page, 'Corner radius', '7');
    // The other field keeps it.
    await type(page, other, '6');
    await expect(field(page, 'Corner radius')).toHaveValue('7');
    await expect(field(page, 'Corner radius')).toBeInViewport({ ratio: 1 });
  }
  expect((await node(page, polygon)).shape).toEqual({ kind: 'polygon', sides: 6, radius: 7 });
  expect((await node(page, star)).data).toEqual({ points: 6, innerRatio: 0.5, cornerRadius: 7 });
  await select(page, polygon);
  await refused(page, 'Corner radius', '-1');
  await select(page, polygon, ellipse);
  await expect(field(page, 'Corner radius')).toHaveCount(0);
});

for (const [language, legend, words, radius] of [
  ['en', 'Corner radii', ['Corner smoothing', 'Smoothing'], 'Corner radius'],
  ['ko', '모서리 반경', ['모서리 스무딩', '스무딩'], '모서리 반경'],
] as const) {
  test(`V170-A17 the words and the room of the lines, ${language}`, async ({ page }) => {
    await open(page, `&lang=${language}`);
    await draw(page, 'rectangle', [0, 0], [100, 80]);
    const column = page.locator('.vs-right');
    // The width of the column beside a scrollbar that takes room.
    await page.getByTestId('property-panel').evaluate((panel) => (panel.style.width = '239px'));
    await expect(section(page).locator('legend')).toHaveText(legend);
    await expect(toggle(page)).toHaveAccessibleName(words[0]);
    await expect(toggle(page)).toHaveAttribute('title', words[0]);
    const closed = (await section(page).boundingBox())!;
    const boxes = await section(page).evaluate((element) => {
      const controls = [...element.querySelectorAll('[data-heading-line] button')];
      return [element.querySelector('legend')!, ...controls].map((each) => {
        const { left, right, top, height } = each.getBoundingClientRect();
        return { left, right, middle: top + height / 2 };
      });
    });
    expect(boxes).toHaveLength(4);
    boxes.forEach((each, at) => {
      if (at > 0) expect(each.left).toBeGreaterThanOrEqual(boxes[at - 1]!.right);
      expect(Math.abs(each.middle - boxes[1]!.middle)).toBeLessThan(6);
      expect(each.right).toBeLessThanOrEqual(closed.x + closed.width);
    });
    await toggle(page).click();
    await expect(smoothing(page)).toHaveAccessibleName(words[1]);
    await expect(section(page).getByText(words[1], { exact: true })).toBeVisible();
    const open_ = (await section(page).boundingBox())!;
    console.log(`V170-A17 ${language}: ${closed.height} px closed, ${open_.height} px open`);
    if (SHOTS !== undefined)
      await section(page).screenshot({ path: `${SHOTS}/u3-${language}.png` });

    // The fields of a polygon share a line, and no name is cut.
    await draw(page, 'polygon', [150, 0], [250, 80]);
    await expect(field(page, radius)).toHaveCount(1);
    const fields = page.locator('fieldset', { has: page.getByTestId('shape-corner-radius') });
    const places = await fields.locator('input').evaluateAll((inputs) =>
      inputs.map((input) => {
        const caption = input.closest('label')!.querySelector('[data-caption]')!;
        return [input.getBoundingClientRect().y, caption.scrollWidth - caption.clientWidth];
      }),
    );
    expect(places).toHaveLength(2);
    expect(places[0]![0]).toBe(places[1]![0]);
    expect(places.map(([, cut]) => cut)).toEqual([0, 0]);
    if (SHOTS !== undefined)
      await fields.screenshot({ path: `${SHOTS}/u3-polygon-${language}.png` });

    await draw(page, 'star', [300, 0], [400, 80]);
    const star = field(page, radius);
    await star.scrollIntoViewIfNeeded();
    const [place, room] = [(await star.boundingBox())!, (await column.boundingBox())!];
    expect(place.x).toBeGreaterThanOrEqual(room.x);
    expect(place.x + place.width).toBeLessThanOrEqual(room.x + room.width);
    if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/u3-star-${language}.png` });
  });
}
