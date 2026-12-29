import { expect, test, type Page } from '@playwright/test';
import { clipboardText, test as clipboardTest } from '../support/clipboard-keeper.js';

// V-50 contract (docs/plans/viz-v50-webgpu-guide-contract.md), A03 to A07: the studio's guide when
// WebGPU is unavailable. The two tests that write
// the system clipboard put it back (V104-T1). Runs in playwright.v50-webgpu-guide.config.ts.

const STUDIO = '/?test=1&layout=studio';
const ERROR = 'WebGpuUnavailableError';
const CODE = 'capability.adapter-unavailable';

/** Makes `requestAdapter` answer null until the page sets `__adapterBack`. */
const withoutAdapter = (page: Page) =>
  page.addInitScript(() => {
    const request = navigator.gpu.requestAdapter.bind(navigator.gpu);
    navigator.gpu.requestAdapter = (options) =>
      '__adapterBack' in window ? request(options) : Promise.resolve(null);
  });

const guide = (page: Page) => page.getByTestId('webgpu-guide');
const address = (page: Page) => page.getByTestId('webgpu-guide-address');
const copy = (page: Page) => page.getByTestId('webgpu-guide-copy');
const selected = (page: Page) => page.evaluate(() => String(window.getSelection()));

clipboardTest(
  'V50-A03: a missing adapter shows the steps and copies the address',
  async ({ page }, info) => {
    await withoutAdapter(page);
    await page.goto(STUDIO);
    await expect(guide(page)).toContainText('Turn on graphics acceleration');
    await expect(guide(page)).toHaveText(/capability\.adapter-unavailable: [^:]+$/);
    await expect(page.getByTestId('studio-status')).not.toContainText(ERROR);
    expect(await guide(page).boundingBox()).toEqual(
      await page.getByTestId('studio-canvas').boundingBox(),
    );
    const expected =
      info.project.name === 'edge'
        ? 'edge://settings/system/manageSystem'
        : 'chrome://settings/system';
    await expect(address(page)).toHaveText(expected);
    await copy(page).click();
    await expect(copy(page)).toHaveText('Copied');
    await expect(guide(page).getByRole('status')).toHaveText('Copied');
    expect(await clipboardText(page, expected)).toBe('same');
    await expect(copy(page)).toHaveText('Copy address');
    // Presses on the panel stay the browser's own.
    await address(page).click();
    expect((await selected(page)).trim()).toBe(expected);
    const prevented = page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          window.addEventListener('contextmenu', (event) => resolve(event.defaultPrevented), {
            once: true,
          });
        }),
    );
    await address(page).click({ button: 'right' });
    expect(await prevented).toBe(false);
    await expect(page.getByRole('menu')).toHaveCount(0);
  },
);

clipboardTest('V50-A04: a refused clipboard selects the address for Ctrl+C', async ({ page }) => {
  await withoutAdapter(page);
  await page.addInitScript(() => {
    Clipboard.prototype.writeText = () => Promise.reject(new Error('refused'));
  });
  await page.goto(STUDIO);
  // V57-F2: a selected layer is not copied instead, since the guide keeps focus.
  await page.waitForFunction(() => '__p5Host' in window);
  await page.evaluate(() => {
    const { editor } = (
      window as unknown as {
        __p5Host: { editor: { execute(command: object): { ids: string[] } } };
      }
    ).__p5Host;
    const frame = { x: 0, y: 0, width: 10, height: 10 };
    const { ids } = editor.execute({ type: 'createRectangle', frame });
    editor.execute({ type: 'setSelection', ids });
  });
  await copy(page).click();
  await expect(copy(page)).toHaveText(/^Press /);
  const expected = await address(page).innerText();
  expect((await selected(page)).trim()).toBe(expected);
  await page.keyboard.press('ControlOrMeta+c');
  await expect
    .poll(() =>
      page.evaluate(
        async (wanted) => (await navigator.clipboard.readText()).trim() === wanted,
        expected,
      ),
    )
    .toBe(true);
});

for (const [name, text, prepare] of [
  [
    'an insecure page',
    'https://',
    () => Object.defineProperty(window, 'isSecureContext', { value: false }),
  ],
  [
    'no WebGPU API',
    'does not offer',
    () => Object.defineProperty(Navigator.prototype, 'gpu', { value: undefined }),
  ],
] as const) {
  test(`V50-A05: ${name} is not told to turn on acceleration`, async ({ page }) => {
    await page.addInitScript(prepare);
    await page.goto(STUDIO);
    await expect(guide(page)).toContainText(text);
    await expect(guide(page)).not.toContainText('acceleration');
    await expect(address(page)).toHaveCount(0);
    await expect(copy(page)).toHaveCount(0);
  });
}

test('V50-A06: the guide goes away when a resize finds an adapter', async ({ page }) => {
  await withoutAdapter(page);
  await page.goto(STUDIO);
  await expect(guide(page)).toBeVisible();
  await page.evaluate(() => Object.assign(window, { __adapterBack: true }));
  await page.setViewportSize({ width: 1200, height: 800 });
  // A software adapter (the smoke project) takes several seconds to start.
  await expect(guide(page)).toHaveCount(0, { timeout: 30_000 });
});

test('V50-A06: no guide with an adapter, nor in the M8 layout', async ({ page }) => {
  await page.goto(STUDIO);
  await page.waitForFunction(() => '__nextHostRenderer' in window);
  await page.waitForTimeout(1_000);
  await expect(guide(page)).toHaveCount(0);
  await withoutAdapter(page);
  await page.goto('/?test=1');
  await expect(page.getByTestId('panel-error').or(page.getByText(ERROR)).first()).toBeVisible();
  await expect(guide(page)).toHaveCount(0);
});

test('V50-A07: a small window reaches all of the card and Save file', async ({ page }) => {
  await withoutAdapter(page);
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto(STUDIO);
  const cell = (await page.getByTestId('studio-canvas').boundingBox())!;
  for (const part of [guide(page).getByRole('heading'), copy(page), guide(page).getByText(CODE)]) {
    await part.scrollIntoViewIfNeeded();
    const box = (await part.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(cell.x);
    expect(box.x + box.width).toBeLessThanOrEqual(cell.x + cell.width);
    expect(box.y).toBeGreaterThanOrEqual(cell.y);
    expect(box.y + box.height).toBeLessThanOrEqual(cell.y + cell.height);
  }
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save file' }).click();
  await download;
});
