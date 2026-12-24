import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-63 contract (docs/plans/viz-v63-canvas-resize-contract.md): a window resize keeps the renderer
// and draws the new size in the frame that shows it. Runs in playwright.v63-canvas-resize.config.ts.

type ResizeLog = {
  devices: number;
  pipelines: number;
  /** Submissions and canvas buffer size changes, in order, with the animation frame they fell in. */
  sizes: { frame: number; at: number; width: number; height: number }[];
  submits: { frame: number; at: number }[];
};

/** Runs before the page's scripts: counts renderer creation, buffer size changes and submissions. */
function instrument(): void {
  const log: ResizeLog = { devices: 0, pipelines: 0, sizes: [], submits: [] };
  (window as unknown as { __resizeLog: ResizeLog }).__resizeLog = log;
  let frame = 0;
  // True while an animation callback or a resize observer runs: the parts of producing a frame that
  // run scripts. A size set there is shown by that frame, any other by the next one.
  let rendering = false;
  const during =
    <A extends unknown[]>(callback: (...args: A) => void) =>
    (...args: A) => {
      rendering = true;
      try {
        callback(...args);
      } finally {
        rendering = false;
      }
    };
  const request = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => request(during(callback));
  window.ResizeObserver = class extends ResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      super(during(callback));
    }
  };
  // Registered first, so it runs before the renderer's own callback of the same frame.
  const tick = () => {
    frame += 1;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  if (!navigator.gpu) return;
  const around = <T extends object, K extends keyof T>(target: T, name: K, before: () => void) => {
    const original = target[name] as unknown as (...args: unknown[]) => unknown;
    target[name] = function (this: unknown, ...args: unknown[]) {
      before();
      return original.apply(this, args);
    } as unknown as T[K];
  };
  around(GPUAdapter.prototype, 'requestDevice', () => (log.devices += 1));
  around(GPUDevice.prototype, 'createRenderPipelineAsync', () => (log.pipelines += 1));
  around(GPUQueue.prototype, 'submit', () => log.submits.push({ frame, at: performance.now() }));
  const changed = (canvas: HTMLCanvasElement) => {
    if (!canvas.isConnected || !canvas.hasAttribute('data-text-edit-focus')) return;
    const { width, height } = canvas;
    log.sizes.push({ frame: rendering ? frame : frame + 1, at: performance.now(), width, height });
  };
  // React writes attributes, the renderer properties; each write clears the canvas.
  const setAttribute = Object.getOwnPropertyDescriptor(Element.prototype, 'setAttribute')!
    .value as (this: Element, name: string, value: string) => void;
  Element.prototype.setAttribute = function (name: string, value: string) {
    setAttribute.call(this, name, value);
    if (this instanceof HTMLCanvasElement && (name === 'width' || name === 'height')) changed(this);
  };
  for (const side of ['width', 'height'] as const) {
    const own = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, side)!;
    Object.defineProperty(HTMLCanvasElement.prototype, side, {
      ...own,
      set(this: HTMLCanvasElement, value: number) {
        own.set!.call(this, value);
        changed(this);
      },
    });
  }
}

/** Whether a frame was submitted after a size change, in the frame that shows it. */
const drawn = (log: ResizeLog, change: ResizeLog['sizes'][number]) =>
  log.submits.some((submit) => submit.frame === change.frame && submit.at >= change.at);

const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const readLog = (page: Page) =>
  page.evaluate(() => (window as unknown as { __resizeLog: ResizeLog }).__resizeLog);

async function run(page: Page, command: Command): Promise<void> {
  const ok = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: { editor: Editor } }).__p5Host;
    return editor.execute(JSON.parse(text) as Command).ok;
  }, JSON.stringify(command));
  expect(ok, command.type).toBe(true);
}

/** The studio with one green rectangle near the top left, once its first frame is drawn. */
async function open(page: Page): Promise<void> {
  await page.addInitScript(instrument);
  await page.goto('/?test=1&layout=studio');
  await expect
    .poll(async () => (await readLog(page)).submits.length, { timeout: 60_000 })
    .toBeGreaterThan(0);
  await run(page, {
    type: 'createRectangle',
    frame: { x: 60, y: 60, width: 200, height: 160 },
  });
  await run(page, { type: 'setSelection', ids: [] });
  await page.waitForTimeout(500);
}

/** The canvas buffer and the size its box needs, in device pixels. */
const buffer = (page: Page) =>
  canvas(page).evaluate((element: HTMLCanvasElement) => ({
    width: element.width,
    height: element.height,
    boxWidth: Math.round(element.clientWidth * devicePixelRatio),
    boxHeight: Math.round(element.clientHeight * devicePixelRatio),
  }));

/** The colour shown at a canvas point, from a screenshot. */
async function pixel(page: Page, x: number, y: number): Promise<number[]> {
  const box = (await canvas(page).boundingBox())!;
  const shot = await page.screenshot({
    clip: { x: Math.round(box.x + x), y: Math.round(box.y + y), width: 1, height: 1 },
  });
  return page.evaluate(
    async (data: string) => {
      const bitmap = await createImageBitmap(await (await fetch(data)).blob());
      const context = new OffscreenCanvas(1, 1).getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    },
    `data:image/png;base64,${shot.toString('base64')}`,
  );
}

const SHAPE = [43, 138, 62];
const PAGE = [0, 0, 0];
const STEPS = [
  { width: 1400, height: 950 },
  { width: 1100, height: 800 },
  { width: 1101, height: 800 },
  { width: 1500, height: 1000 },
] as const;

test('V63-A3 to A5: window resizes keep the renderer and never show an undrawn canvas', async ({
  page,
}) => {
  await open(page);
  const before = await readLog(page);
  const first = await buffer(page);
  const measured: number[] = [];
  for (const size of STEPS) {
    const known = (await readLog(page)).sizes.length;
    await page.setViewportSize(size);
    await expect
      .poll(
        async () => {
          const log = await readLog(page);
          const at = log.sizes.at(-1)!.at;
          return log.sizes.length > known && log.submits.some((submit) => submit.at > at);
        },
        { timeout: 60_000 },
      )
      .toBe(true);
    const log = await readLog(page);
    const at = log.sizes.at(-1)!.at;
    measured.push(Math.round(log.submits.find((submit) => submit.at > at)!.at - at));
  }
  await page.waitForTimeout(300);
  const after = await readLog(page);
  const undrawn = after.sizes.slice(before.sizes.length).filter((change) => !drawn(after, change));
  const result = {
    devices: after.devices - before.devices,
    pipelines: after.pipelines - before.pipelines,
    undrawn: undrawn.length,
  };
  console.log(JSON.stringify({ ...result, resizeToSubmitMs: measured }));
  expect(result).toEqual({ devices: 0, pipelines: 0, undrawn: 0 });

  const last = await buffer(page);
  expect(last.width).toBeGreaterThan(first.width);
  expect([last.width, last.height]).toEqual([last.boxWidth, last.boxHeight]);
  // The rectangle kept its place, and the area the last resize added shows the page.
  for (const [x, y, colour] of [
    [64, 64, SHAPE],
    [255, 215, SHAPE],
    [55, 55, PAGE],
    [265, 225, PAGE],
  ] as const) {
    expect(await pixel(page, x, y), `${x}, ${y}`).toEqual(colour);
  }
  const box = (await canvas(page).boundingBox())!;
  expect(await pixel(page, box.width - 20, box.height - 20)).toEqual(PAGE);
});

test('V63-A6: the canvas follows size changes in consecutive frames', async ({ page }) => {
  await open(page);
  const before = await readLog(page);
  // Drives the canvas cell itself, as a window drag does, one step per frame.
  const steps = 30;
  const during = await page.evaluate(async (count: number) => {
    const cell = document.querySelector<HTMLElement>('[data-testid="studio-canvas"]')!;
    const log = (window as unknown as { __resizeLog: ResizeLog }).__resizeLog;
    const from = log.sizes.length;
    const width = cell.clientWidth;
    for (let step = 1; step <= count; step += 1) {
      cell.style.width = `${width - step * 5}px`;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return new Set(log.sizes.slice(from).map((entry) => entry.width)).size;
  }, steps);
  await page.waitForTimeout(500);
  const after = await readLog(page);
  const changes = after.sizes.slice(before.sizes.length);
  const undrawn = changes.filter((change) => !drawn(after, change));
  console.log(JSON.stringify({ steps, followedDuring: during, undrawn: undrawn.length }));
  expect(during).toBeGreaterThan(steps / 2);
  expect(undrawn).toEqual([]);
  expect([after.devices, after.pipelines]).toEqual([before.devices, before.pipelines]);
  const last = await buffer(page);
  expect([last.width, last.height]).toEqual([last.boxWidth, last.boxHeight]);
});
