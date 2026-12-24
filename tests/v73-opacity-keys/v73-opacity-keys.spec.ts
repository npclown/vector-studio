import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-73 contract (docs/plans/viz-v73-opacity-keys-contract.md), V73-A06: the number keys set the
// opacity on the next-host studio page (`?test=1&layout=studio`), with pixel probes of the
// presented frame. Runs in playwright.v73-opacity-keys.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type CaptureHook = Readonly<{
  capture: () => Promise<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
}>;

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
  return errors;
}

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** A selected red square, 100 px from the canvas's corner at zoom 1. */
async function square(page: Page): Promise<string> {
  const ids = await ok(page, {
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 100, height: 100 },
    fill: { r: 1, g: 0, b: 0, a: 1 },
    stroke: null,
  });
  await ok(page, { type: 'setViewport', camera: { position: { x: -100, y: -100 }, zoom: 1 } });
  await ok(page, { type: 'setSelection', ids });
  return ids[0]!;
}

const state = (page: Page, id: string) =>
  page.evaluate((key) => {
    const { document, history } = (
      window as unknown as { __p5Host: Hook }
    ).__p5Host.editor.getSnapshot();
    const { opacity, frame } = document.nodes[key]!;
    return { opacity, width: frame.width, undo: history.undoDepth };
  }, id);

/** The colour at the page point, from the next presented frame (E10 capture hook). */
async function pixel(page: Page, at: Readonly<{ x: number; y: number }>): Promise<number[]> {
  return page.evaluate(async (p) => {
    const host = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { position, zoom } = host.editor.getSnapshot().viewport;
    const hook = (window as unknown as { __nextHostRenderer: CaptureHook }).__nextHostRenderer;
    let frame: Awaited<ReturnType<CaptureHook['capture']>> | null = null;
    for (let attempt = 0; frame === null; attempt += 1) {
      try {
        frame = await hook.capture();
      } catch (error) {
        if (attempt >= 60 || !String(error).includes('not-ready')) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    const px = Math.floor((p.x - position.x) * zoom * frame.devicePixelRatio);
    const py = Math.floor((p.y - position.y) * zoom * frame.devicePixelRatio);
    const offset = (py * frame.width + px) * 4;
    return [0, 1, 2].map((i) => frame.rgba[offset + i]!);
  }, at);
}

const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');

test('V73-A06 digits set the opacity, the panel follows, and one undo restores it', async ({
  page,
}) => {
  const errors = await open(page);
  const id = await square(page);
  const { undo } = await state(page, id);
  const shown = page.getByLabel('Opacity value', { exact: true });
  await expect(shown).toHaveValue('100');

  await canvas(page).focus();
  await page.keyboard.press('4');
  await page.keyboard.press('5');
  expect(await state(page, id)).toEqual({ opacity: 0.45, width: 100, undo: undo + 1 });
  await expect(shown).toHaveValue('45');
  await page.keyboard.press('ControlOrMeta+Z');
  expect(await state(page, id)).toEqual({ opacity: 1, width: 100, undo });
  await expect(shown).toHaveValue('100');

  // After a pause the next digit is a number of its own.
  await page.keyboard.press('4');
  await page.waitForTimeout(1200);
  await page.keyboard.press('5');
  expect(await state(page, id)).toEqual({ opacity: 0.5, width: 100, undo: undo + 2 });

  // A field keeps its digits.
  const width = page.getByLabel('W', { exact: true });
  await width.fill('');
  await width.pressSequentially('73');
  await expect(width).toHaveValue('73');
  expect(await state(page, id)).toEqual({ opacity: 0.5, width: 100, undo: undo + 2 });
  await width.press('Enter');
  expect(await state(page, id)).toEqual({ opacity: 0.5, width: 73, undo: undo + 3 });
  expect(errors).toEqual([]);
});

test('V73-A06 the drawn colour follows the digits', async ({ page }) => {
  const errors = await open(page);
  const smoke = test.info().project.name === 'smoke';
  const rendering = await page
    .waitForFunction(
      () =>
        (window as unknown as { __nextHostRenderer?: CaptureHook }).__nextHostRenderer !==
        undefined,
      undefined,
      { timeout: smoke ? 15_000 : 60_000 },
    )
    .then(
      () => true,
      () => false,
    );
  if (!rendering) {
    expect(smoke, 'the renderer started').toBe(true);
    test.skip(true, 'the smoke run had no renderer');
  }
  await square(page);
  const inside = { x: 50, y: 50 };
  const page0 = await pixel(page, { x: -50, y: 50 });
  expect(await pixel(page, inside)).toEqual([255, 0, 0]);

  // Red at 45% over the page's colour, within one step of an 8-bit channel.
  const blend = (alpha: number) => [255, 0, 0].map((c, i) => c * alpha + page0[i]! * (1 - alpha));
  const near = async (alpha: number) => {
    const drawn = await pixel(page, inside);
    blend(alpha).forEach((value, i) =>
      expect(Math.abs(drawn[i]! - value), `${alpha}: ${drawn.join()}`).toBeLessThanOrEqual(1),
    );
  };
  await canvas(page).focus();
  await page.keyboard.press('4');
  await page.keyboard.press('5');
  await near(0.45);
  await page.keyboard.press('ControlOrMeta+Z');
  await near(1);
  expect(errors).toEqual([]);
});
