import { expect, test, type Page } from '@playwright/test';

// V-64 contract (docs/plans/viz-v64-staged-first-draw-contract.md), V64-A7: on `/`, without a test
// hook, the first frame does not wait for the pipelines after the mesh group; content that needs
// one of them changes no pixel until it exists, and then shows what a page that held nothing
// back shows. Runs in playwright.v64-first-draw.config.ts.

/** The primitive and mesh pipelines, which the ready state waits for. */
const FIRST_PIPELINES = 15;

type Hold = { hold: boolean; held: number; release: () => void };
const state = (page: Page) =>
  page.evaluate(() => {
    const { hold, held } = (globalThis as unknown as { __v64: Hold }).__v64;
    return { hold, held };
  });
const release = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __v64: Hold }).__v64.release());

/** Holds back every pipeline after a device's first ones, when the address has `#hold`. */
function holdPipelines(first: number) {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  const log: Hold = {
    hold: location.hash === '#hold',
    held: 0,
    release: () => {
      log.hold = false;
      open();
    },
  };
  (globalThis as unknown as { __v64: Hold }).__v64 = log;
  if (typeof GPUDevice === 'undefined') return;
  const seen = new WeakMap<GPUDevice, number>();
  const prototype = GPUDevice.prototype;
  // eslint-disable-next-line @typescript-eslint/unbound-method -- applied to its device below
  const create = prototype.createRenderPipelineAsync;
  prototype.createRenderPipelineAsync = async function (this: GPUDevice, descriptor) {
    const count = (seen.get(this) ?? 0) + 1;
    seen.set(this, count);
    if (count > first && log.hold) {
      log.held += 1;
      await opened;
    }
    return create.call(this, descriptor);
  };
}

const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas').first();

async function open(page: Page, hash = '') {
  // A hash alone would not load the page again.
  await page.goto('about:blank');
  await page.goto(`/${hash}`);
  await expect(page.getByTestId('studio')).toBeVisible();
}

/** Drags a tool over a square of `size` px at an offset of the canvas. */
async function draw(page: Page, tool: string, at: number, size: number) {
  await canvas(page).focus();
  const box = (await canvas(page).boundingBox())!;
  await page.keyboard.press(tool);
  await page.mouse.move(box.x + at, box.y + at);
  await page.mouse.down();
  await page.mouse.move(box.x + at + size, box.y + at + size, { steps: 4 });
  await page.mouse.up();
}

/** Left out on each side of a screenshot: the canvas's focus outline comes and goes. */
const INSET = 4;

/**
 * The canvas as shown, without the SVG selection overlay: the browser blends its edges one colour
 * level apart from page to page, with or without held pipelines.
 */
async function shot(page: Page) {
  const { x, y, width, height } = (await canvas(page).boundingBox())!;
  return page.screenshot({
    style: 'svg { visibility: hidden !important; }',
    clip: {
      x: x + INSET,
      y: y + INSET,
      width: width - 2 * INSET,
      height: height - 2 * INSET,
    },
  });
}

/** The colour the page shows at an offset of the canvas. */
async function colourAt(page: Page, at: number) {
  const png = (await shot(page)).toString('base64');
  return page.evaluate(
    async ([data, offset]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const target = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      target.drawImage(image, 0, 0);
      const pixel = offset * devicePixelRatio;
      return [...target.getImageData(pixel, pixel, 1, 1).data.slice(0, 3)];
    },
    [png, at - INSET] as const,
  );
}

/** Waits until two screenshots in a row are the same, and returns it. */
async function steady(page: Page) {
  let last = await shot(page);
  await expect
    .poll(
      async () => {
        const next = await shot(page);
        const same = next.equals(last);
        last = next;
        return same;
      },
      { intervals: [300] },
    )
    .toBe(true);
  return last;
}

const GREEN = [43, 138, 62];
const near = (colour: readonly number[]) =>
  colour.every((value, index) => Math.abs(value - GREEN[index]!) <= 6);

test('V64-A7: plain shapes draw first; an added blur and blend mode wait, then show', async ({
  page,
}) => {
  await page.addInitScript(holdPipelines, FIRST_PIPELINES);
  const edit = async () => {
    await draw(page, 'r', 120, 120);
    await expect.poll(async () => near(await colourAt(page, 180)), { timeout: 30_000 }).toBe(true);
  };
  const add = async () => {
    await page.getByTestId('effects-add-blur').click();
    await page.getByTestId('layer-blend').selectOption('screen');
  };
  await open(page, '#hold');
  await edit();
  // The renderer drew although the first later group (clip) still waits.
  expect((await state(page)).held).toBeGreaterThan(0);
  const plain = await steady(page);
  await add();
  await page.waitForTimeout(500);
  expect((await shot(page)).equals(plain)).toBe(true);
  expect((await state(page)).hold).toBe(true);
  await release(page);
  await expect.poll(async () => (await shot(page)).equals(plain), { timeout: 30_000 }).toBe(false);
  const late = await steady(page);

  const other = await page.context().browser()!.newContext({ viewport: page.viewportSize() });
  const reference = await other.newPage();
  await reference.addInitScript(holdPipelines, FIRST_PIPELINES);
  page = reference;
  await open(page);
  await edit();
  const before = await steady(page);
  await add();
  await expect.poll(async () => (await shot(page)).equals(before), { timeout: 30_000 }).toBe(false);
  expect((await steady(page)).equals(late)).toBe(true);
  await other.close();
});

test('V64-A7: a stored document shows nothing until all it needs is ready', async ({ page }) => {
  await page.addInitScript(holdPipelines, FIRST_PIPELINES);
  await open(page);
  const empty = await expect
    .poll(async () => (await colourAt(page, 180)).join(), { timeout: 30_000 })
    .not.toBe('232,232,232')
    .then(() => steady(page));
  await draw(page, 'r', 120, 120);
  await page.getByTestId('effects-add-blur').click();
  await draw(page, 'o', 200, 100);
  await page.getByTestId('layer-blend').selectOption('screen');
  await draw(page, 't', 330, 90);
  await page.keyboard.type('Vector');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('studio-status')).toContainText('3 layers');
  // `saved` stays up until the next save starts, so wait past the autosave delay (500 ms) first.
  await page.waitForTimeout(1_000);
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'saved');

  await open(page);
  await expect(page.getByTestId('studio-status')).toContainText('3 layers');
  await expect.poll(async () => near(await colourAt(page, 180)), { timeout: 30_000 }).toBe(true);
  const expected = await steady(page);
  expect(expected.equals(empty)).toBe(false);

  await open(page, '#hold');
  await expect(page.getByTestId('studio-status')).toContainText('3 layers');
  await expect.poll(async () => (await state(page)).held, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  // Nothing at all: neither the page background nor the shapes without the blur or the text.
  expect(await colourAt(page, 60)).toEqual([232, 232, 232]);
  expect(await colourAt(page, 180)).toEqual([232, 232, 232]);
  await release(page);
  await expect.poll(async () => near(await colourAt(page, 180)), { timeout: 30_000 }).toBe(true);
  // It ends as the page that held nothing back; that no frame comes before is a unit test's.
  expect((await steady(page)).equals(expected)).toBe(true);
});
