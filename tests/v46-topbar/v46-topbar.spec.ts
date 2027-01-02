import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-46 contract (docs/plans/viz-v46-narrow-topbar-contract.md), A01 to A04: the studio's top bar
// (`?test=1&layout=studio`) from 640 to 1920 px. Runs in playwright.v46-topbar.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Box = Readonly<{ x: number; y: number; width: number; height: number }>;

const HEIGHT = 800;
// V-108's Scale button, V-110's Star button, V-145's Hand button and V-174's Section button raised
// both boundaries by 30, 40, 40 and 40 px, to 1740 and 1640 px. Below 1140 px the toolbar's buttons
// are narrower (V110-U3, V174-P4).
const ONE_ROW = [1920, 1740, 1739, 1640];
const TWO_ROWS = [1639, 1600, 1440, 1400, 1370, 1366, 1280, 1140, 1139, 1100, 1099, 1024];
/** Here the toolbar wraps, at 930 px only with the Sides field. */
const SIDES_ONLY = [930];
const WRAPPED = [...SIDES_ONLY, 900, 768, 640];

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: HEIGHT });
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio-canvas')).toBeVisible();
}

const boxOf = async (page: Page, testId: string): Promise<Box> =>
  (await page.getByTestId(testId).boundingBox())!;

/** The bar's height, the canvas cell's top, and each visible control with its box and whether it is hit. */
const barOf = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector('.vs-topbar')!;
    const controls = [...bar.querySelectorAll<HTMLElement>('button, input')].filter(
      (element) => element.getClientRects().length > 0,
    );
    return {
      height: bar.getBoundingClientRect().height,
      toolbarBelow:
        document.querySelector('.vs-toolbar')!.getBoundingClientRect().top >=
        document.querySelector('.vs-topbar-start')!.getBoundingClientRect().bottom,
      canvasTop: document.querySelector('[data-testid="studio-canvas"]')!.getBoundingClientRect()
        .top,
      controls: controls.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const points = [
          [width / 2, height / 2],
          [3, 3],
          [width - 3, 3],
          [3, height - 3],
          [width - 3, height - 3],
        ];
        return {
          name: element.dataset.testid ?? element.textContent,
          box: { x, y, width, height },
          inside: x >= 0 && x + width <= window.innerWidth,
          hit: points.every(([dx, dy]) =>
            element.contains(document.elementFromPoint(x + dx!, y + dy!)),
          ),
        };
      }),
    };
  });

for (const width of [...ONE_ROW, ...TWO_ROWS, ...WRAPPED]) {
  test(`V46-A01, A02: every top bar control is reachable at ${width} px`, async ({ page }) => {
    await open(page, width);
    for (const tool of ['tool-select', 'tool-polygon']) {
      await page.getByTestId(tool).click();
      await expect(page.getByTestId('polygon-sides')).toHaveCount(tool === 'tool-polygon' ? 1 : 0);
      const bar = await barOf(page);
      // File (3), tools, history, grouping, components, edit, booleans, image, view (3) and zoom.
      expect(bar.controls.length).toBeGreaterThanOrEqual(tool === 'tool-polygon' ? 37 : 36);
      expect(
        bar.controls.filter((control) => !control.inside || !control.hit),
        `${tool}: covered or outside`,
      ).toEqual([]);
      expect(bar.canvasTop).toBe(bar.height);
      const wrapped =
        WRAPPED.includes(width) && !(SIDES_ONLY.includes(width) && tool === 'tool-select');
      expect(bar.height).toBe(ONE_ROW.includes(width) ? 44 : wrapped ? 98 : 64);
      expect(bar.toolbarBelow).toBe(!ONE_ROW.includes(width));
    }
  });
}

for (const width of [1280, 768]) {
  test(`V46-A03: notices move nothing at ${width} px`, async ({ page }) => {
    await open(page, width);
    // The polygon tool from the start, so its Sides field is in every measurement.
    await page.getByTestId('tool-polygon').click();
    const boxes = async () => (await barOf(page)).controls.map((control) => control.box);
    const canvas = await boxOf(page, 'studio-canvas');
    const before = await boxes();

    const check = async (testId: string) => {
      const notice = await boxOf(page, testId);
      expect(await boxes(), testId).toEqual(before);
      expect(await boxOf(page, 'studio-canvas')).toEqual(canvas);
      expect(notice.y, testId).toBeGreaterThanOrEqual(canvas.y);
      expect(notice.x, testId).toBeGreaterThanOrEqual(0);
      expect(notice.x + notice.width, testId).toBeLessThanOrEqual(width);
      const hit = await page.evaluate(
        ([id, x, y]) => {
          const element = document.elementFromPoint(x, y);
          return {
            notice: element?.closest(`[data-testid="${id}"]`) !== null,
            canvas: element?.closest('[data-testid="studio-canvas"]') !== null,
          };
        },
        [testId, notice.x + notice.width / 2, notice.y + notice.height / 2] as const,
      );
      expect(hit.notice, `${testId} takes the press`).toBe(false);
      if (width === 1280 && testId !== 'zoom-refusal') expect(hit.canvas, testId).toBe(true);
    };

    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('place-image').click();
    await (
      await chooser
    ).setFiles({
      name: `${'a-long-unsupported-file-name-'.repeat(8)}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from('not an image'),
    });
    await expect(page.getByTestId('image-notice')).toBeVisible();
    await check('image-notice');
    await expect(page.getByTestId('image-notice')).toHaveCount(0, { timeout: 6000 });

    const refuse = async () => {
      await page.getByTestId('polygon-sides').fill('2');
      await page.getByTestId('polygon-sides').press('Enter');
    };
    await refuse();
    await expect(page.getByTestId('toolbar-refusal')).toBeVisible();
    await check('toolbar-refusal');
    // A repeat restarts the 4 s: the refusal is still there 5 s after the first, then goes.
    await page.waitForTimeout(2500);
    await refuse();
    await page.waitForTimeout(2500);
    await expect(page.getByTestId('toolbar-refusal')).toBeVisible();
    await expect(page.getByTestId('toolbar-refusal')).toHaveCount(0, { timeout: 4000 });

    // The zoom items hardly ever fail with a working camera, so the page's next one is made to.
    await page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const execute = editor.execute.bind(editor);
      editor.execute = (command: Command) => {
        if (command.type !== 'zoomBy') return execute(command);
        editor.execute = execute;
        return { ok: false, code: 'editor.invalid-camera' };
      };
    });
    await page.getByTestId('zoom').click();
    await page.getByTestId('zoom-in').click();
    await expect(page.getByTestId('zoom-refusal')).toBeVisible();
    await check('zoom-refusal');
    await expect(page.getByTestId('zoom-refusal')).toHaveCount(0, { timeout: 6000 });
  });
}

test('V46-A04: the zoom menu opens above the canvas at 1024 px', async ({ page }) => {
  await open(page, 1024);
  await page.getByTestId('zoom').click();
  const hits = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLButtonElement>('.vs-zoom [role="menuitem"]:enabled')].map(
      (item) => {
        const { x, y, width, height } = item.getBoundingClientRect();
        return item.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      },
    ),
  );
  expect(hits).toEqual([true, true, true, true]);
  await page.getByTestId('zoom-in').click();
  await expect(page.getByTestId('zoom')).toHaveText(/200%/);
});
