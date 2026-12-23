import { createHash } from 'node:crypto';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-53 contract (docs/plans/viz-v53-flip-contract.md), V53-A06 and A07: flipping a triangle on the
// next-host studio page (`?test=1&layout=studio`) by button, key and context menu, with pixel
// probes of the presented frame. Runs in playwright.v53-flip.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Rgb = readonly [number, number, number];
type Point = Readonly<{ x: number; y: number }>;
type CaptureHook = Readonly<{
  capture: () => Promise<{
    width: number;
    devicePixelRatio: number;
    rgba: ArrayLike<number>;
  }>;
}>;

const RED = { r: 1, g: 0, b: 0, a: 1 };
/** The triangle (0, 0), (100, 0), (100, 100) in its unit box, and its mirror images. */
const START = [0, 0, 1, 0, 1, 1];
const HORIZONTAL = [1, 0, 0, 0, 0, 1];
const VERTICAL = [0, 1, 1, 1, 1, 0];
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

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

/** A selected red triangle, 100 px from the canvas's corner at zoom 1. */
async function triangle(page: Page): Promise<string> {
  const ids = await ok(page, {
    type: 'createPath',
    verbs: ['move', 'line', 'line', 'close'],
    points: [0, 0, 100, 0, 100, 100],
    fill: RED,
    stroke: null,
  });
  await ok(page, { type: 'setViewport', camera: { position: { x: -100, y: -100 }, zoom: 1 } });
  await ok(page, { type: 'setSelection', ids });
  return ids[0]!;
}

const points = (page: Page, id: string) =>
  page.evaluate((key) => {
    const { document } = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    const node = document.nodes[key]!;
    return node.type === 'path' ? [...node.path.points] : [];
  }, id);

/** Canvas pixels at page points, from the next presented frame (E10 capture hook). */
async function pixels(page: Page, at: readonly Point[]): Promise<Rgb[]> {
  return page.evaluate(async (list) => {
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
    return list.map((p) => {
      const px = Math.floor((p.x - position.x) * zoom * frame.devicePixelRatio);
      const py = Math.floor((p.y - position.y) * zoom * frame.devicePixelRatio);
      const offset = (py * frame.width + px) * 4;
      return [frame.rgba[offset]!, frame.rgba[offset + 1]!, frame.rgba[offset + 2]!] as const;
    });
  }, at);
}

const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');

test('V53-A06 buttons, keys and menu items flip a triangle, and undo restores it', async ({
  page,
}) => {
  const errors = await open(page);
  const id = await triangle(page);

  // Both buttons share the rotation field's row, inside the column.
  const rotation = (await page.getByLabel('Rotation', { exact: true }).boundingBox())!;
  const inner = await page
    .getByRole('complementary', { name: 'design' })
    .evaluate((column) => column.getBoundingClientRect().left + column.clientWidth);
  for (const name of ['Flip horizontal', 'Flip vertical']) {
    const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
    expect([box.width, box.height]).toEqual([26, 26]);
    expect(box.x).toBeGreaterThan(rotation.x + rotation.width);
    expect(box.x + box.width).toBeLessThanOrEqual(inner);
    const middle = rotation.y + rotation.height / 2;
    expect(Math.abs(box.y + box.height / 2 - middle)).toBeLessThan(4);
  }

  const undone = async () => {
    await ok(page, { type: 'undo' });
    expect(await points(page, id)).toEqual(START);
  };
  await page.getByTestId('flip-horizontal').click();
  expect(await points(page, id)).toEqual(HORIZONTAL);
  await undone();
  await page.getByTestId('flip-vertical').click();
  expect(await points(page, id)).toEqual(VERTICAL);
  await undone();
  await expect(page.getByTestId('flip-note')).toHaveCount(0);

  await canvas(page).focus();
  await page.keyboard.press('Shift+H');
  expect(await points(page, id)).toEqual(HORIZONTAL);
  await undone();
  await page.keyboard.press('Shift+V');
  expect(await points(page, id)).toEqual(VERTICAL);
  await undone();

  const box = (await canvas(page).boundingBox())!;
  for (const [item, expected] of [
    ['context-flip-horizontal', HORIZONTAL],
    ['context-flip-vertical', VERTICAL],
  ] as const) {
    await page.mouse.click(box.x + 175, box.y + 125, { button: 'right' });
    await page.getByTestId(item).click();
    expect(await points(page, id)).toEqual(expected);
    await undone();
  }
  expect(errors).toEqual([]);
});

test('V53-A06 an image shows the note until the selection changes', async ({ page }) => {
  const errors = await open(page);
  const id = await triangle(page);
  const key = createHash('sha256').update(Buffer.from(PNG, 'base64')).digest('hex');
  const [image] = await ok(page, {
    type: 'insertImages',
    assets: [{ key, mimeType: 'image/png', width: 1, height: 1, data: PNG }],
    at: { x: 200, y: 200 },
  });
  await ok(page, { type: 'setSelection', ids: [image!] });
  const note = page.getByTestId('flip-note');
  await expect(note).toHaveCount(0);
  await page.getByTestId('flip-horizontal').click();
  await expect(note).toHaveText('Images, text, instances and custom shapes keep their direction.');
  await expect(page.getByTestId('property-refusal')).toHaveCount(0);
  await ok(page, { type: 'setSelection', ids: [id] });
  await expect(note).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('V53-A07 the drawn triangle is mirrored', async ({ page }) => {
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
  await triangle(page);
  // One probe well inside each corner: top left, top right, bottom left, bottom right.
  const corners = [
    { x: 15, y: 15 },
    { x: 85, y: 15 },
    { x: 15, y: 85 },
    { x: 85, y: 85 },
  ];
  // The diagonal runs through two corners, so only the other two are compared.
  const drawn = async (indices: readonly [number, number]) => {
    const probes = await pixels(page, corners);
    return indices.map((i) => {
      const [r, g, b] = probes[i]!;
      return Math.hypot(r - 255, g, b) < 8;
    });
  };
  // The start covers the top right and not the bottom left.
  expect(await drawn([1, 2])).toEqual([true, false]);
  await page.getByTestId('flip-horizontal').click();
  expect(await drawn([0, 3])).toEqual([true, false]);
  await page.getByTestId('flip-vertical').click();
  expect(await drawn([1, 2])).toEqual([false, true]);
  await page.getByTestId('flip-horizontal').click();
  expect(await drawn([0, 3])).toEqual([false, true]);
  expect(errors).toEqual([]);
});
