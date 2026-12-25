import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-75 contract (docs/plans/viz-v75-outline-simplify-contract.md), V75-A08: on the next-host studio
// page (`?test=1&layout=studio`), Outline stroke by menu, key and panel leaves the canvas as it was,
// and Simplify lowers a pencil path's point count. Runs in playwright.v75-outline-simplify.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Shot = Readonly<{ width: number; height: number; rgba: Buffer }>;
type CaptureHook = Readonly<{
  capture: () => Promise<{
    width: number;
    height: number;
    devicePixelRatio: number;
    rgba: ArrayLike<number>;
  }>;
}>;
type Host = Window & { __p5Host?: Hook; __nextHostRenderer?: CaptureHook };

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const LINE = {
  color: BLUE,
  width: 8,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
} as const;
/** Each scene is drawn inside this page box, shown 1:1 from the canvas's corner. */
const BOX = 260;

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(() => (window as Host).__p5Host !== undefined);
  await expect(page.getByTestId('studio')).toBeVisible();
  // The smoke run renders in software, which takes a few seconds to start.
  await page.waitForFunction(() => (window as Host).__nextHostRenderer !== undefined, undefined, {
    timeout: 60_000,
  });
  await ok(page, { type: 'setViewport', camera: { position: { x: -40, y: -40 }, zoom: 1 } });
  return errors;
}

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const value = (window as Host).__p5Host!.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

const state = (page: Page) =>
  page.evaluate(() => {
    const { document, selection, history } = (window as Host).__p5Host!.editor.getSnapshot();
    return { json: JSON.stringify(document), document, selection, undo: history.undoDepth };
  });

const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');

/** The canvas's scene box with nothing selected, so no outline covers the layers. */
async function shot(page: Page): Promise<Shot> {
  await ok(page, { type: 'setSelection', ids: [] });
  const { width, height, text } = await page.evaluate(async (box) => {
    const hook = (window as Host).__nextHostRenderer!;
    let frame: Awaited<ReturnType<CaptureHook['capture']>> | null = null;
    for (let attempt = 0; frame === null; attempt += 1) {
      try {
        frame = await hook.capture();
      } catch (error) {
        if (attempt >= 60 || !String(error).includes('not-ready')) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    const size = Math.round((box + 80) * frame.devicePixelRatio);
    let binary = '';
    for (let y = 0; y < size; y += 1) {
      for (let i = y * frame.width * 4; i < (y * frame.width + size) * 4; i += 1) {
        binary += String.fromCharCode(frame.rgba[i]!);
      }
    }
    return { width: size, height: size, text: btoa(binary) };
  }, BOX);
  return { width, height, rgba: Buffer.from(text, 'base64') };
}

/**
 * The pixels of `after` more than 24 of 255 from `before` in a channel, outside a pixel of an edge:
 * a pixel is at an edge when its 3 × 3 neighbourhood in `before` spans more than 24 in a channel.
 * And the pixels compared that are not the canvas's plain background.
 */
function compare(before: Shot, after: Shot) {
  const { width, height } = before;
  expect([after.width, after.height]).toEqual([width, height]);
  let [moved, drawn] = [0, 0];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const at = (y * width + x) * 4;
      let [edge, differs, content] = [false, false, false];
      for (let c = 0; c < 3; c += 1) {
        let [low, high] = [255, 0];
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const value = before.rgba[at + (dy * width + dx) * 4 + c]!;
            low = Math.min(low, value);
            high = Math.max(high, value);
          }
        }
        edge ||= high - low > 24;
        differs ||= Math.abs(before.rgba[at + c]! - after.rgba[at + c]!) > 24;
        content ||= Math.abs(before.rgba[at + c]! - before.rgba[c]!) > 24;
      }
      if (edge) continue;
      if (differs) moved += 1;
      if (content) drawn += 1;
    }
  }
  return { moved, drawn };
}

type Scene = Readonly<{
  name: string;
  create: Command;
  then?: (id: string) => readonly Command[];
  /** A canvas point on the layer, for the menu. */
  at: Readonly<{ x: number; y: number }>;
  by: 'menu' | 'key' | 'panel';
  result: 'path' | 'group';
}>;

const scenes: readonly Scene[] = [
  {
    name: 'a stroked rectangle by menu',
    create: {
      type: 'createRectangle',
      frame: { x: 20, y: 20, width: 160, height: 100 },
      fill: RED,
      stroke: LINE,
    },
    at: { x: 120, y: 100 },
    by: 'menu',
    result: 'group',
  },
  {
    name: 'a dashed curve by key',
    create: {
      type: 'createPath',
      verbs: ['move', 'cubic', 'cubic'],
      points: [10, 100, 10, -40, 120, -40, 120, 100, 120, 240, 240, 240, 240, 100],
      fill: null,
      stroke: { ...LINE, cap: 'round', dash: { pattern: [24, 14], phase: 5 } },
    },
    at: { x: 0, y: 0 },
    by: 'key',
    result: 'path',
  },
  {
    name: 'an arrow by panel',
    create: {
      type: 'createLine',
      start: { x: 20, y: 30 },
      end: { x: 220, y: 160 },
      stroke: LINE,
      startArrow: 'line',
      endArrow: 'triangle',
    },
    at: { x: 0, y: 0 },
    by: 'panel',
    result: 'path',
  },
  {
    name: 'a rotated translucent shape with a shadow by panel',
    create: {
      type: 'createEllipse',
      frame: { x: 50, y: 60, width: 150, height: 90 },
      fill: { ...RED, a: 0.5 },
      stroke: { ...LINE, width: 14, color: { ...BLUE, a: 0.6 } },
    },
    then: (id) => [
      { type: 'setStyle', ids: [id], style: { opacity: 0.5 } },
      { type: 'addEffect', ids: [id], kind: 'dropShadow' },
      {
        type: 'setEffect',
        ids: [id],
        index: 0,
        patch: { color: { r: 0, g: 0, b: 0, a: 1 }, offsetX: 20, offsetY: 10, radius: 6 },
      },
      { type: 'rotateNodes', ids: [id], angle: 0.5 },
    ],
    at: { x: 0, y: 0 },
    by: 'panel',
    result: 'group',
  },
];

for (const scene of scenes) {
  test(`V75-A08 ${scene.name} keeps the canvas, and one undo restores it`, async ({ page }) => {
    const errors = await open(page);
    const [id] = await ok(page, scene.create);
    for (const command of scene.then?.(id!) ?? []) await ok(page, command);
    const before = await state(page);
    const drawn = await shot(page);
    await test
      .info()
      .attach('before', { body: await canvas(page).screenshot(), contentType: 'image/png' });

    await ok(page, { type: 'setSelection', ids: [id!] });
    if (scene.by === 'menu') {
      const box = (await canvas(page).boundingBox())!;
      await page.mouse.click(box.x + scene.at.x, box.y + scene.at.y, { button: 'right' });
      // V-117: the item stands in the Path submenu.
      await page.getByTestId('context-sub-path').click();
      await page.getByTestId('context-outline-stroke').click();
    } else if (scene.by === 'key') {
      await canvas(page).focus();
      await page.keyboard.press('Control+Alt+O');
    } else {
      await page.getByTestId('path-outline').click();
    }

    const after = await state(page);
    expect(after.undo).toBe(before.undo + 1);
    const [replaced] = after.selection;
    const node = after.document.nodes[replaced!]!;
    expect(node.type).toBe(scene.result);
    // A path takes the stroke's place; a group holds the shape without it, and the outline above.
    const outline = 'children' in node ? after.document.nodes[node.children[1]!]! : node;
    expect(outline).toMatchObject({ type: 'path', stroke: null });
    if (scene.result === 'group') expect(after.document.nodes[id!]).toMatchObject({ stroke: null });

    const result = compare(drawn, await shot(page));
    expect(result.drawn, 'the layer is on the canvas').toBeGreaterThan(300);
    expect(result.moved, 'pixels changed away from an edge').toBe(0);
    await test
      .info()
      .attach('after', { body: await canvas(page).screenshot(), contentType: 'image/png' });

    await ok(page, { type: 'undo' });
    expect((await state(page)).json).toBe(before.json);
    expect(errors).toEqual([]);
  });
}

test('V75-A08 Simplify lowers the point count of a pencil path', async ({ page }) => {
  const errors = await open(page);
  const box = (await canvas(page).boundingBox())!;
  await canvas(page).focus();
  await page.keyboard.press('Shift+P');
  const at = (i: number) =>
    [box.x + 80 + i * 4, box.y + 200 + 60 * Math.sin(i / 7) + (i % 2 === 0 ? 3 : -3)] as const;
  await page.mouse.move(...at(0));
  await page.mouse.down();
  for (let i = 1; i <= 90; i += 1) await page.mouse.move(...at(i));
  await page.mouse.up();
  await page.keyboard.press('V');

  const before = await state(page);
  expect(before.document.nodes[before.selection[0]!]!.type).toBe('path');
  const count = async () =>
    Number.parseInt((await page.getByTestId('path-points').textContent())!, 10);
  const points = await count();
  // Zoomed out, a screen pixel is two page units.
  await ok(page, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 0.5 } });
  await page.getByTestId('path-simplify').click();
  expect(await count()).toBeLessThan(points);
  expect((await state(page)).undo).toBe(before.undo + 1);
  await expect(page.getByTestId('path-note')).toHaveCount(0);
  // Again until nothing more goes: the note says so, and no step is added.
  await expect(async () => {
    await page.getByTestId('path-simplify').click();
    await expect(page.getByTestId('path-note')).toBeVisible({ timeout: 200 });
  }).toPass();
  while ((await state(page)).undo > before.undo) await ok(page, { type: 'undo' });
  expect((await state(page)).json).toBe(before.json);
  expect(await count()).toBe(points);
  expect(errors).toEqual([]);
});
