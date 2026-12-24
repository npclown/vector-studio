import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-108 contract (docs/plans/viz-v108-scale-tool-contract.md), V108-A07 and A08: the scale tool on
// the next-host studio page (`?test=1&layout=studio`), by key, button and a handle drag, with
// pixel probes of the presented frame. Runs in playwright.v108-scale-tool.config.ts.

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
const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const STROKE = { color: BLACK, width: 4, cap: 'butt', join: 'miter', miterLimit: 4, dash: null };
const SHADOW = {
  kind: 'dropShadow',
  visible: true,
  color: BLACK,
  offsetX: 2,
  offsetY: 3,
  radius: 4,
};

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

/**
 * A selected red square of 100 px with a 4 px black stroke, 100 px from the canvas's corner at
 * zoom 1; `fields` are merged into it through a document load.
 */
async function square(page: Page, fields: Record<string, unknown> = {}): Promise<string> {
  const ids = await ok(page, {
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 100, height: 100 },
    fill: RED,
    stroke: STROKE,
  } as Command);
  if (Object.keys(fields).length > 0) {
    await page.evaluate(
      ([id, text]) => {
        const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
        const { document } = editor.getSnapshot();
        const node = { ...document.nodes[id!]!, ...(JSON.parse(text!) as object) };
        const result = editor.execute({
          type: 'loadDocument',
          document: { ...document, nodes: { ...document.nodes, [id!]: node } },
        });
        if (!result.ok) throw new Error(result.code);
      },
      [ids[0]!, JSON.stringify(fields)],
    );
  }
  await ok(page, { type: 'setViewport', camera: { position: { x: -100, y: -100 }, zoom: 1 } });
  await ok(page, { type: 'setSelection', ids });
  return ids[0]!;
}

const read = (page: Page, id: string) =>
  page.evaluate((key) => {
    const snapshot = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot();
    const node = snapshot.document.nodes[key]!;
    if (node.type !== 'rectangle') throw new Error(node.type);
    return {
      tool: snapshot.tool,
      frame: { ...node.frame },
      width: node.stroke?.width,
      radii: [...node.cornerRadii],
      effects: node.effects.map((effect) => ({ ...effect })),
      undo: snapshot.history.undoDepth,
    };
  }, id);

const canvas = (page: Page) => page.locator('[data-testid="studio-canvas"] canvas');

/** Drags from page point `from` to `to` in steps, so the tool sees real moves. */
async function drag(page: Page, from: Point, to: Point) {
  const box = (await canvas(page).boundingBox())!;
  const at = (p: Point) => [box.x + p.x + 100, box.y + p.y + 100] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  for (let step = 1; step <= 5; step += 1) {
    const t = step / 5;
    await page.mouse.move(
      ...at({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }),
    );
  }
  await page.mouse.up();
}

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

/** Waits for the renderer; the smoke run skips the test without one. */
async function renderer(page: Page) {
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
}

test('V108-A07 K and the button set the tool, a corner drag scales every value, undo restores', async ({
  page,
}) => {
  const errors = await open(page);
  const id = await square(page, { cornerRadii: [8, 8, 8, 8], effects: [SHADOW] });
  const start = await read(page, id);
  expect(start).toMatchObject({ tool: 'select', width: 4, radii: [8, 8, 8, 8] });

  // The button stands right after Select and names its shortcut.
  const button = page.getByTestId('tool-scale');
  await expect(button).toHaveAttribute('title', 'Scale (K)');
  const select = (await page.getByTestId('tool-select').boundingBox())!;
  const scale = (await button.boundingBox())!;
  const rectangle = (await page.getByTestId('tool-rectangle').boundingBox())!;
  expect(scale.x).toBeGreaterThan(select.x);
  expect(scale.x).toBeLessThan(rectangle.x);
  await button.click();
  expect((await read(page, id)).tool).toBe('scale');
  await expect(button).toHaveAttribute('aria-pressed', 'true');

  await canvas(page).focus();
  await page.keyboard.press('v');
  expect((await read(page, id)).tool).toBe('select');
  await page.keyboard.press('k');
  expect((await read(page, id)).tool).toBe('scale');

  // The bottom-right handle, to twice the size: the top-left corner stays.
  await drag(page, { x: 100, y: 100 }, { x: 200, y: 200 });
  const scaled = await read(page, id);
  expect(scaled.frame).toEqual({ x: 0, y: 0, width: 200, height: 200 });
  expect(scaled.width).toBe(8);
  expect(scaled.radii).toEqual([16, 16, 16, 16]);
  expect(scaled.effects).toEqual([{ ...SHADOW, offsetX: 4, offsetY: 6, radius: 8 }]);
  expect(scaled.undo).toBe(start.undo + 1);
  // The tool stays, although the studio returns to Select after drawing.
  expect(scaled.tool).toBe('scale');

  await page.keyboard.press('ControlOrMeta+z');
  const undone = await read(page, id);
  expect(undone).toMatchObject({ ...start, tool: 'scale' });
  expect(errors).toEqual([]);
});

test('V108-A08 the scaled stroke is drawn thicker', async ({ page }) => {
  const errors = await open(page);
  await renderer(page);
  await square(page);
  const black = ([r, g, b]: Rgb) => Math.hypot(r, g, b) < 60;
  const red = ([r, g, b]: Rgb) => Math.hypot(r - 255, g, b) < 60;
  // A 4 px stroke centred on the left edge ends 2 px inside it.
  const before = await pixels(page, [
    { x: 1, y: 50 },
    { x: 3, y: 50 },
  ]);
  expect([black(before[0]!), red(before[1]!)]).toEqual([true, true]);
  await ok(page, { type: 'setTool', tool: 'scale' });
  await drag(page, { x: 100, y: 100 }, { x: 200, y: 200 });
  // Twice the size: the stroke is 8 px wide and ends 4 px inside.
  const after = await pixels(page, [
    { x: 3, y: 100 },
    { x: 6, y: 100 },
  ]);
  expect([black(after[0]!), red(after[1]!)]).toEqual([true, true]);
  expect(errors).toEqual([]);
});
