import type { Editor, PagePoint } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { BLACK, RED, WHITE, ok, openStudio, pixels, type Rgb } from '../v30-export/support.js';

// V-155 contract (docs/plans/viz-v155-outline-view-pixel-grid-contract.md), V155-A05 to A07: the
// outline view and the pixel grid in the studio, with real mouse and keyboard input; the outline
// canvas is read with `getImageData`. Runs in playwright.v155-outline-view.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Reads = Window & { __outlineReads?: number };

const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const DARK_LINE = [0x1e, 0x1e, 0x1e];
const LIGHT_LINE = [0xe6, 0xe6, 0xe6];

const outline = (page: Page) => page.getByTestId('outline-view');
const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const pixelGrid = (page: Page) => page.getByTestId('pixel-grid');

/** Two frames, so that a change made before has been drawn. */
const drawn = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );

async function setup(page: Page, background: Rgb | null = WHITE) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openStudio(page);
  if (background !== null) await paper(page, background);
  await look(page, { x: 0, y: 0 });
  return errors;
}

const activePage = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().activePage,
  );
const paper = async (page: Page, background: Rgb) =>
  ok(page, { type: 'setPageCanvas', page: await activePage(page), background });
/** Puts `position` at the canvas's top left. */
const look = (page: Page, position: PagePoint, zoom = 1) =>
  ok(page, { type: 'setViewport', camera: { position, zoom } });
const outlines = (page: Page, enabled = true) => ok(page, { type: 'setOutlineView', enabled });

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const rectangle = (
  page: Page,
  frame: ReturnType<typeof box>,
  fill: Rgb | null,
  more: object = {},
) => ok(page, { type: 'createRectangle', frame, fill, stroke: null, ...more });

const flags = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { outlineView, pixelGridVisible } = editor.getSnapshot();
    return [outlineView, pixelGridVisible];
  });

/** The outline canvas's pixels (RGB) of a box given in page units, row by row. */
async function read(page: Page, at: ReturnType<typeof box>): Promise<number[][][]> {
  await drawn(page);
  return page.evaluate((area) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { position, zoom } = editor.getSnapshot().viewport;
    const element = document.querySelector<HTMLCanvasElement>('[data-testid="outline-view"]')!;
    const ratio = element.width / element.clientWidth;
    const place = (value: number) => Math.round(value * zoom * ratio);
    const width = Math.max(1, place(area.width));
    const height = Math.max(1, place(area.height));
    const { data } = element
      .getContext('2d')!
      .getImageData(place(area.x - position.x), place(area.y - position.y), width, height);
    return Array.from({ length: height }, (_, row) =>
      Array.from({ length: width }, (_, column) => [
        ...data.slice((row * width + column) * 4, (row * width + column) * 4 + 3),
      ]),
    );
  }, at);
}

/** A05's line pixel: at least a quarter of the way from the background to the line colour. */
const isLine = (pixel: number[], background: number[], line: number[]) =>
  (pixel[0]! - background[0]!) / (line[0]! - background[0]!) >= 0.25;

async function linePixels(
  page: Page,
  at: ReturnType<typeof box>,
  background = [255, 255, 255],
  line = DARK_LINE,
) {
  const rows = await read(page, at);
  return rows.flat().filter((pixel) => isLine(pixel, background, line)).length;
}

/** A walk of `reach` CSS px to both sides of an edge at `at`, across it. */
async function expectEdge(
  page: Page,
  at: PagePoint,
  axis: 'x' | 'y',
  zoom: number,
  background: number[],
  line: number[],
) {
  const reach = 6 / zoom;
  const thin = 1 / zoom;
  const strip =
    axis === 'x'
      ? box(at.x - reach, at.y, 2 * reach, thin)
      : box(at.x, at.y - reach, thin, 2 * reach);
  const walk = (await read(page, strip)).flat();
  const hits = walk.flatMap((pixel, index) => (isLine(pixel, background, line) ? [index] : []));
  const where = `${axis} ${JSON.stringify(at)} at zoom ${zoom}: ${JSON.stringify(walk)}`;
  expect(hits.length, where).toBeGreaterThanOrEqual(1);
  expect(hits.length, where).toBeLessThanOrEqual(2);
  expect(hits.at(-1)! - hits[0]!, where).toBe(hits.length - 1);
  // In the middle of the walk, with nothing but background outside it.
  expect([5, 6], where).toContain(hits[0]);
  expect([walk.slice(0, 5), walk.slice(7)].flat(), where).toEqual(Array(10).fill(background));
}

test('every layer is a thin line in one colour, covered, cut off or without paint', async ({
  page,
}, info) => {
  const errors = await setup(page);
  const red = await rectangle(page, box(200, 200, 100, 80), RED, {
    stroke: { color: BLUE, width: 8, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
  });
  await ok(page, { type: 'addEffect', ids: [red], kind: 'dropShadow' });
  await rectangle(page, box(140, 140, 240, 200), BLACK);
  const hidden = await rectangle(page, box(450, 200, 50, 50), RED);
  await ok(page, { type: 'setNodeProps', id: hidden, props: { visible: false } });
  const frame = await ok(page, {
    type: 'createFrame',
    frame: box(550, 200, 100, 100),
    name: 'Cut',
    fill: null,
    stroke: null,
  });
  await rectangle(page, box(620, 230, 80, 40), RED, { parent: frame });
  await ok(page, {
    type: 'createText',
    frame: box(200, 420, 200, 40),
    runs: [{ text: 'Letters', family: 'Arial', size: 30, color: RED }],
    sizing: 'fixed',
  });
  await ok(page, { type: 'setSelection', ids: [] });
  await expect(outline(page)).toHaveCount(0);
  await outlines(page);
  await drawn(page);
  await expect(outline(page)).toHaveAttribute('data-colour', '#1e1e1e');
  // Red, black, the frame, its child and the text; the hidden one has none.
  await expect(outline(page)).toHaveAttribute('data-items', '5');
  await page.screenshot({ path: info.outputPath('outline-view.png') });

  const white = [255, 255, 255];
  for (const [frame, name] of [
    [box(200, 200, 100, 80), 'red'],
    [box(140, 140, 240, 200), 'black'],
  ] as const) {
    const middle = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
    for (const zoom of [0.5, 1, 8]) {
      await look(page, { x: middle.x - 300 / zoom, y: middle.y - 300 / zoom }, zoom);
      expect((await read(page, box(middle.x, middle.y, 1, 1))).flat()[0], name).toEqual(white);
      const edges = [
        [{ x: frame.x, y: middle.y }, 'x'],
        [{ x: frame.x + frame.width, y: middle.y }, 'x'],
        [{ x: middle.x, y: frame.y }, 'y'],
        [{ x: middle.x, y: frame.y + frame.height }, 'y'],
      ] as const;
      for (const [at, axis] of edges) {
        // The edge in the middle of the view.
        await look(page, { x: at.x - 300 / zoom, y: at.y - 300 / zoom }, zoom);
        await expectEdge(page, at, axis, zoom, white, DARK_LINE);
      }
    }
  }
  await look(page, { x: 0, y: 0 });
  expect(await linePixels(page, box(445, 195, 60, 60))).toBe(0);
  // The child's far edge, 50 beyond the frame that cuts it.
  await expectEdge(page, { x: 700, y: 250 }, 'x', 1, white, DARK_LINE);
  await expectEdge(page, { x: 680, y: 230 }, 'y', 1, white, DARK_LINE);
  expect(await linePixels(page, box(200, 420, 120, 40))).toBeGreaterThan(100);

  const first = () =>
    page
      .getByTestId('canvas-host')
      .locator('canvas')
      .first()
      .evaluate((element) => element.hasAttribute('data-text-edit-focus'));
  expect(await first()).toBe(true);
  // The count is the query's.
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __p5Host: Hook }).__p5Host.editor.query({ type: 'outlineScene' })
          .items.length,
    ),
  ).toBe(5);
  await outlines(page, false);
  await expect(outline(page)).toHaveCount(0);
  await expect(canvas(page)).toBeVisible();
  expect(await first()).toBe(true);
  expect(errors).toEqual([]);
});

test('light lines on the default black page, and a new background draws again', async ({
  page,
}) => {
  await setup(page, null);
  await rectangle(page, box(200, 200, 100, 80), RED);
  await ok(page, { type: 'setSelection', ids: [] });
  await outlines(page);
  await drawn(page);
  await expect(outline(page)).toHaveAttribute('data-colour', '#e6e6e6');
  await expectEdge(page, { x: 200, y: 240 }, 'x', 1, [0, 0, 0], LIGHT_LINE);
  await paper(page, { r: 0, g: 1, b: 0, a: 1 });
  await drawn(page);
  await expect(outline(page)).toHaveAttribute('data-colour', '#1e1e1e');
  expect((await read(page, box(240, 240, 1, 1))).flat()).toEqual([[0, 255, 0]]);
});

test('presses, the selection, guides and rulers are those of the normal view', async ({ page }) => {
  await setup(page);
  await rectangle(page, box(200, 200, 60, 60), RED);
  const black = await rectangle(page, box(160, 160, 200, 160), BLACK);
  await ok(page, { type: 'setSelection', ids: [] });
  const guides = [{ axis: 'x', value: 500 }] as const;
  await ok(page, { type: 'setGuides', page: await activePage(page), guides });
  await outlines(page);
  await drawn(page);
  const place = (await canvas(page).boundingBox())!;
  await page.mouse.click(place.x + 230, place.y + 230);
  const selection = await page.evaluate(() => [
    ...(window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().selection,
  ]);
  expect(selection).toEqual([black]);
  await page.mouse.move(place.x + 600, place.y + 500);
  await drawn(page);
  // On the screen (a guide at a whole place colours two pixels by half), over the outline canvas: the guide, the selection box and the ruler.
  const shot = await pixels(page, await page.screenshot());
  const near = (x: number, y: number, test: (r: number, g: number, b: number) => boolean) => {
    for (let v = Math.round(y) - 2; v <= y + 2; v += 1) {
      for (let u = Math.round(x) - 2; u <= x + 2; u += 1) {
        const index = (v * shot.width + u) * 4;
        const [r, g, b] = [0, 1, 2].map((c) => shot.data[index + c]! * 255);
        if (test(r!, g!, b!)) return true;
      }
    }
    return false;
  };
  expect(near(place.x + 500, place.y + 400, (r, g, b) => r > 200 && g < 200 && b < 190)).toBe(true);
  expect(near(place.x + 215, place.y + 160, (r, _, b) => b > 200 && r < 100)).toBe(true);
  const ruler = (place.y + 3) * shot.width + place.x + 330;
  expect(Math.round(shot.data[Math.round(ruler) * 4]! * 255)).toBeLessThan(255);
  await expect(page.getByTestId('ruler-top')).toBeVisible();
});

test('one drawing for many changes, and no read of the scene while it is off', async ({ page }) => {
  await setup(page);
  const id = await rectangle(page, box(200, 200, 60, 60), RED);
  await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const target = editor as { query: (query: { type: string }) => unknown };
    const query = target.query.bind(editor);
    (window as Reads).__outlineReads = 0;
    target.query = (asked) => {
      if (asked.type === 'outlineScene') (window as Reads).__outlineReads! += 1;
      return query(asked);
    };
  });
  const reads = () => page.evaluate(() => (window as Reads).__outlineReads!);
  const nudgeTen = async () => {
    await page.evaluate((node) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      for (let i = 0; i < 10; i += 1) {
        editor.execute({ type: 'nudgeNodes', ids: [node], dx: 1, dy: 0 });
      }
    }, id);
    await drawn(page);
  };
  const draws = async () => Number(await outline(page).getAttribute('data-draws'));
  await nudgeTen();
  await look(page, { x: 1, y: 1 });
  await drawn(page);
  expect(await reads()).toBe(0);
  await outlines(page);
  await drawn(page);
  const before = await draws();
  await nudgeTen();
  expect(await draws()).toBe(before + 1);
  expect(await reads()).toBeGreaterThan(0);
  // What changes nothing on it does not draw it.
  await ok(page, { type: 'setSelection', ids: [] });
  await drawn(page);
  expect(await draws()).toBe(before + 1);
  await outlines(page, false);
  const last = await reads();
  await nudgeTen();
  expect(await reads()).toBe(last);
});

test('follows typing, the pen, a drag and its Escape, pan, zoom and the window', async ({
  page,
}) => {
  const errors = await setup(page);
  await rectangle(page, box(200, 200, 100, 80), RED);
  await outlines(page);
  const place = (await canvas(page).boundingBox())!;
  const at = (x: number, y: number) => [place.x + x, place.y + y] as const;
  const white = [255, 255, 255];

  // A drag, before its release; then Escape.
  await ok(page, { type: 'setSnapping', enabled: false });
  await page.mouse.move(...at(250, 240));
  await page.mouse.down();
  await page.mouse.move(...at(300, 240), { steps: 5 });
  expect(await linePixels(page, box(195, 230, 10, 10))).toBe(0);
  await expectEdge(page, { x: 250, y: 260 }, 'x', 1, white, DARK_LINE);
  await page.keyboard.press('Escape');
  await expectEdge(page, { x: 200, y: 240 }, 'x', 1, white, DARK_LINE);
  await page.mouse.up();

  // Letters and the caret.
  await canvas(page).focus();
  await page.keyboard.press('t');
  await page.mouse.click(...at(450, 250));
  await expect(page.getByTestId('text-caret')).toHaveAttribute('stroke', '#1e1e1e');
  const words = box(451, 240, 200, 40);
  const caretOnly = await linePixels(page, words);
  await page.keyboard.type('outlines');
  await expect.poll(() => linePixels(page, words)).toBeGreaterThan(caretOnly + 50);
  await page.keyboard.press('Escape');

  // A pen path shows when it is committed.
  await ok(page, { type: 'setSelection', ids: [] });
  await ok(page, { type: 'setTool', tool: 'path' });
  await canvas(page).focus();
  const legs = box(500, 445, 20, 10);
  await page.mouse.click(...at(450, 450));
  await page.mouse.click(...at(550, 450));
  await page.mouse.click(...at(550, 550));
  expect(await linePixels(page, legs)).toBe(0);
  await page.keyboard.press('Enter');
  await expect.poll(() => linePixels(page, legs)).toBeGreaterThanOrEqual(20);

  // Pan and zoom.
  await look(page, { x: 100, y: 100 });
  await expectEdge(page, { x: 200, y: 240 }, 'x', 1, white, DARK_LINE);
  await look(page, { x: 150, y: 150 }, 2);
  await expectEdge(page, { x: 200, y: 240 }, 'x', 2, white, DARK_LINE);

  // A smaller window: the canvas's own size, still one backing pixel for a device pixel.
  const wide = await canvas(page).evaluate((element) => element.clientWidth);
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect.poll(() => canvas(page).evaluate((element) => element.clientWidth)).toBe(wide - 180);
  const sizes = () =>
    outline(page).evaluate((element) => {
      const { width, height, clientWidth, clientHeight } = element as HTMLCanvasElement;
      const under = element.parentElement!.parentElement!.querySelector('canvas')!;
      return [width / devicePixelRatio, height / devicePixelRatio, clientWidth, clientHeight].map(
        (value, index) => value - (index % 2 === 0 ? under.clientWidth : under.clientHeight),
      );
    });
  await expect.poll(sizes).toEqual([0, 0, 0, 0]);
  await expectEdge(page, { x: 200, y: 240 }, 'x', 2, white, DARK_LINE);
  expect(errors).toEqual([]);
});

test('keys, the zoom menu, the status bar and the command search', async ({ page }, info) => {
  const errors = await setup(page);
  const status = page.getByTestId('outline-view-status');
  const item = (name: string) => page.getByRole('menuitemcheckbox', { name });
  await canvas(page).focus();
  await expect(status).toHaveCount(0);
  await page.keyboard.press('Shift+O');
  expect(await flags(page)).toEqual([true, true]);
  await expect(outline(page)).toHaveCount(1);
  await expect(status).toHaveText('Outline view');
  await expect(status).toHaveAttribute('title', 'Turn the outline view off (Shift+O)');
  await page.keyboard.press('Shift+Quote');
  expect(await flags(page)).toEqual([true, false]);

  // The menu follows the flags; a pick changes one and closes it.
  await page.getByTestId('zoom').click();
  await expect(item('Outlines')).toHaveAttribute('aria-checked', 'true');
  await expect(item('Outlines')).toContainText('Shift+O');
  await expect(item('Pixel grid')).toHaveAttribute('aria-checked', 'false');
  await expect(item('Pixel grid')).toContainText("Shift+'");
  await page.screenshot({ path: info.outputPath('zoom-menu.png') });
  await item('Pixel grid').click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await flags(page)).toEqual([true, true]);
  // The press gave the focus back to the canvas.
  await page.keyboard.press('Shift+Quote');
  expect(await flags(page)).toEqual([true, false]);

  // By the keyboard: up from the first item is the last one, then the one before it.
  await page.getByTestId('zoom').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('zoom-in')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(item('Pixel grid')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(item('Outlines')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByTestId('zoom-actual')).toBeFocused();
  await page.keyboard.press('End');
  await expect(item('Pixel grid')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByTestId('zoom')).toBeFocused();
  expect(await flags(page)).toEqual([true, true]);

  // The status bar's button, by the mouse and by a key; the canvas has the focus after both.
  for (const press of [() => status.click(), () => status.press('Enter')]) {
    await ok(page, { type: 'setOutlineView', enabled: true });
    await press();
    expect(await flags(page)).toEqual([false, true]);
    await expect(status).toHaveCount(0);
    await expect(outline(page)).toHaveCount(0);
    await expect(canvas(page)).toBeFocused();
  }

  for (const [action, name, after] of [
    ['toggleOutlineView', 'Show or hide outlines', [true, true]],
    ['togglePixelGrid', 'Show or hide the pixel grid', [true, false]],
  ] as const) {
    await page.getByTestId('commands').click();
    await page.keyboard.type(name);
    await expect(page.getByTestId(`command-${action}`)).toContainText(name);
    await page.keyboard.press('Enter');
    expect(await flags(page)).toEqual(after);
  }
  expect(errors).toEqual([]);
});

test('the pixel grid marks the whole page units from zoom 8 on', async ({ page }, info) => {
  const errors = await setup(page);
  const camera = { x: 100.25, y: 50.5 };
  await look(page, camera, 7.99);
  await expect(page.getByTestId('grids-and-guides')).toHaveCount(1);
  await expect(pixelGrid(page)).toHaveCount(0);
  const size = await canvas(page).evaluate(({ clientWidth, clientHeight }) => ({
    width: clientWidth,
    height: clientHeight,
  }));
  for (const zoom of [8, 64]) {
    await look(page, camera, zoom);
    const d = (await pixelGrid(page).getAttribute('d'))!;
    const places = (origin: number, extent: number) => {
      const found: number[] = [];
      for (let unit = Math.ceil(origin); (unit - origin) * zoom <= extent; unit += 1) {
        found.push(Math.round((unit - origin) * zoom) + 0.5);
      }
      return found;
    };
    const expected = [
      ...places(camera.x, size.width).map((px) => `M${px} 0V${size.height}`),
      ...places(camera.y, size.height).map((px) => `M0 ${px}H${size.width}`),
    ];
    expect(d).toBe(expected.join(''));
    await expect(pixelGrid(page)).toHaveAttribute('stroke-width', '1');
  }
  await look(page, camera, 8);
  await expect(pixelGrid(page)).toHaveAttribute('stroke', 'rgba(0, 0, 0, 0.14)');
  await paper(page, BLACK);
  await expect(pixelGrid(page)).toHaveAttribute('stroke', 'rgba(255, 255, 255, 0.14)');

  await canvas(page).focus();
  await page.keyboard.press('Shift+Quote');
  await expect(pixelGrid(page)).toHaveCount(0);
  await page.getByTestId('zoom').click();
  await page.getByTestId('view-pixel-grid').click();
  await expect(pixelGrid(page)).toHaveCount(1);

  // Not the Rulers and Grids switches; only a canvas grid with the same lines leaves it out.
  await page.getByTestId('toggle-rulers').click();
  await expect(page.getByTestId('ruler-top')).toHaveCount(0);
  await expect(pixelGrid(page)).toHaveCount(1);
  const color = { r: 0.5, g: 0.5, b: 0.5, a: 0.35 };
  for (const [step, count] of [
    [1, 0],
    [2, 1],
  ] as const) {
    await ok(page, {
      type: 'setPageCanvas',
      page: await activePage(page),
      grid: { size: step, color },
    });
    await expect(pixelGrid(page)).toHaveCount(1);
    await page.getByTestId('toggle-layout-grids').click();
    await expect(page.getByTestId('canvas-grid')).toHaveAttribute('data-step', String(step));
    await expect(pixelGrid(page)).toHaveCount(count);
    await page.getByTestId('toggle-layout-grids').click();
    await expect(page.getByTestId('canvas-grid')).toHaveCount(0);
  }

  // Over the outline canvas too: after it in the document, and to be seen.
  await rectangle(page, box(110, 60, 20, 10), RED);
  await ok(page, { type: 'setSelection', ids: [] });
  await outlines(page);
  await expect(pixelGrid(page)).toHaveCount(1);
  await drawn(page);
  await page.screenshot({ path: info.outputPath('pixel-grid.png') });
  const follows = await outline(page).evaluate(
    (element) =>
      (element.compareDocumentPosition(document.querySelector('[data-testid="pixel-grid"]')!) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
      0,
  );
  expect(follows).toBe(true);
  expect(errors).toEqual([]);
});

// V155-A08: an observation for the record, without a limit.
test('observation: the cost for 1,000 and 10,000 rectangles', async ({ page }) => {
  await setup(page);
  const seed = await rectangle(page, box(0, 0, 8, 8), RED);
  for (const count of [1_000, 10_000]) {
    const result = await page.evaluate(
      async ({ seed, count }) => {
        const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
        const { document, activePage } = editor.getSnapshot();
        const ids = Array.from({ length: count }, (_, index) => `r${index}`);
        const nodes = Object.fromEntries(
          ids.map((id, index) => {
            const node = structuredClone(document.nodes[seed]!);
            const frame = { x: 10 * (index % 100), y: 10 * Math.floor(index / 100) };
            return [id, { ...node, id, frame: { ...node.frame, ...frame } }];
          }),
        );
        const pages = document.pages.map((entry) =>
          entry.id === activePage ? { ...entry, children: [seed, ...ids] } : entry,
        );
        const loaded = editor.execute({
          type: 'loadDocument',
          document: { ...document, pages, nodes: { [seed]: document.nodes[seed], ...nodes } },
        });
        if (!loaded.ok) throw new Error(`${loaded.code} ${loaded.path ?? ''}`);
        // All of them in view.
        const zoom = Math.min(0.7, 7_000 / count);
        const camera = (x: number) => ({ position: { x, y: 0 }, zoom });
        editor.execute({ type: 'setViewport', camera: camera(0) });
        editor.execute({ type: 'setOutlineView', enabled: true });
        const original = window.requestAnimationFrame.bind(window);
        const draws = () => {
          const found = window.document.querySelector<HTMLElement>('[data-testid="outline-view"]');
          return found?.dataset.draws ?? '';
        };
        const times: number[] = [];
        window.requestAnimationFrame = (callback) =>
          original((now) => {
            const before = draws();
            const start = performance.now();
            callback(now);
            if (draws() !== before) times.push(performance.now() - start);
          });
        const frame = () => new Promise((resolve) => original(resolve));
        const median = (values: number[]) =>
          Number([...values].sort((a, b) => a - b)[values.length >> 1]!.toFixed(2));
        for (let i = 0; i < 5; i += 1) await frame();
        const scenes: number[] = [];
        const nudged: number[] = [];
        const panned: number[] = [];
        for (let i = 0; i < 20; i += 1) {
          editor.execute({ type: 'nudgeNodes', ids: ['r0'], dx: 1, dy: 0 });
          const start = performance.now();
          editor.query({ type: 'outlineScene' });
          scenes.push(performance.now() - start);
          await frame();
          await frame();
        }
        nudged.push(...times.splice(0));
        for (let i = 1; i <= 20; i += 1) {
          editor.execute({ type: 'setViewport', camera: camera(i) });
          await frame();
          await frame();
        }
        panned.push(...times.splice(0));
        window.requestAnimationFrame = original;
        return {
          count,
          draws: [nudged.length, panned.length],
          sceneAfterNudgeMs: median(scenes),
          redrawAfterNudgeMs: median(nudged),
          redrawAfterPanMs: median(panned),
        };
      },
      { seed, count },
    );
    console.log(`V155-A08 observation: ${JSON.stringify(result)}`);
    expect(Math.min(...result.draws)).toBeGreaterThan(0);
  }
});
