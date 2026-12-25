import type { Command, Editor, NodeV8, PagePoint } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-110 contract (docs/plans/viz-v110-star-tool-contract.md), V110-A05: in the studio, a star
// drawn with the toolbar's Star tool and the mouse, read on the presented canvas, and its points
// and inner ratio changed in the panel. Runs in playwright.v110-star-tool.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type Hooks = Readonly<{
  __p5Host: Hook;
  __nextHostRenderer: Readonly<{ capture: () => Promise<Frame> }>;
}>;

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as Hooks).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as Hooks).__p5Host;
    const { history, selection, document, tool } = editor.getSnapshot();
    const stars = Object.values(document.nodes).filter(
      (node): node is Extract<NodeV8, { type: 'custom' }> => node.type === 'custom',
    );
    return {
      tool,
      undo: history.undoDepth,
      selected: selection.length === 1 && selection[0] === stars[0]?.id,
      stars: stars.map(({ customType, name, frame, data, stroke }) => ({
        customType,
        name,
        frame,
        data,
        stroke,
      })),
    };
  });

/** Whether the canvas shows the green of a new shape (#2B8A3E) at a page point. */
const green = (page: Page, at: PagePoint) =>
  page.evaluate(async (p) => {
    const hooks = window as unknown as Hooks;
    const { position, zoom } = hooks.__p5Host.editor.getSnapshot().viewport;
    const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
    if (frame === null) return false;
    const x = Math.floor((p.x - position.x) * zoom * frame.devicePixelRatio);
    const y = Math.floor((p.y - position.y) * zoom * frame.devicePixelRatio);
    const [r, g, b] = [0, 1, 2].map((lane) => frame.rgba[(y * frame.width + x) * 4 + lane]!);
    return Math.abs(r! - 43) < 12 && Math.abs(g! - 138) < 12 && Math.abs(b! - 62) < 12;
  }, at);

test('V110-A05 a star is drawn with the Star tool and changed in the panel', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => {
      const hooks = window as unknown as Partial<Hooks>;
      return hooks.__p5Host !== undefined && hooks.__nextHostRenderer !== undefined;
    },
    undefined,
    { timeout: 60_000 },
  );
  await ok(page, { type: 'setViewport', camera: { position: { x: -50, y: 0 }, zoom: 1 } });
  const canvas = page.locator('[data-testid="studio-canvas"] canvas').first();
  const box = (await canvas.boundingBox())!;
  const border = await canvas.evaluate((element) => element.clientLeft);
  const move = (p: PagePoint, steps = 1) =>
    page.mouse.move(box.x + border + p.x + 50, box.y + border + p.y, { steps });

  // The button stands between Polygon and Line, and no star panel shows yet.
  const button = page.getByTestId('tool-star');
  await expect(button).toHaveAccessibleName('Star');
  const order = await page
    .getByRole('group', { name: 'tool', exact: true })
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((element) => element.getAttribute('data-testid')));
  expect(order.slice(order.indexOf('tool-polygon'), order.indexOf('tool-line') + 1)).toEqual([
    'tool-polygon',
    'tool-star',
    'tool-line',
  ]);
  await expect(page.getByRole('textbox', { name: 'Points' })).toHaveCount(0);

  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  const before = (await state(page)).undo;
  await move({ x: 100, y: 100 });
  await page.mouse.down();
  await move({ x: 300, y: 300 }, 8);
  await page.mouse.up();
  expect(await state(page)).toEqual({
    // The studio's drawing tools hand over to Select.
    tool: 'select',
    undo: before + 1,
    selected: true,
    stars: [
      {
        customType: 'ext.star',
        name: 'Star',
        frame: { x: 100, y: 100, width: 200, height: 200 },
        data: { points: 5, innerRatio: 0.5 },
        stroke: null,
      },
    ],
  });
  // The centre and the top point are filled; the box's corner and the notch between the two
  // upper points are not.
  await expect.poll(() => green(page, { x: 200, y: 200 }), { timeout: 60_000 }).toBe(true);
  await expect.poll(() => green(page, { x: 200, y: 112 })).toBe(true);
  expect(await green(page, { x: 106, y: 106 })).toBe(false);
  expect(await green(page, { x: 250, y: 120 })).toBe(false);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('star.png') });

  // The panel: the arrow keys step the points, a typed inner ratio, in percent and as a calculation
  // (V-114), applies on Enter.
  const points = page.getByRole('textbox', { name: 'Points' });
  await expect(points).toHaveValue('5');
  await points.focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(points).toHaveValue('8');
  const ratio = page.getByRole('textbox', { name: 'Inner ratio' });
  await expect(ratio).toHaveValue('50');
  await ratio.fill('10*2');
  await ratio.press('Enter');
  await ratio.press('Shift+ArrowUp');
  await expect(ratio).toHaveValue('30');
  expect((await state(page)).stars[0]!.data).toEqual({ points: 8, innerRatio: 0.3 });
  // V-114: the layer list names the layer's type.
  const starId = await page.evaluate(() => {
    const { document } = (window as unknown as Hooks).__p5Host.editor.getSnapshot();
    return Object.values(document.nodes).find((node) => node.type === 'custom')!.id;
  });
  await expect(page.getByTestId(`layer-${starId}`)).toContainText('star');
  // Both fields lie inside the right column.
  const column = (await page.getByRole('complementary', { name: 'design' }).boundingBox())!;
  for (const field of [points, ratio]) {
    await field.scrollIntoViewIfNeeded();
    const place = (await field.boundingBox())!;
    expect(place.x).toBeGreaterThanOrEqual(column.x);
    expect(place.x + place.width).toBeLessThanOrEqual(column.x + column.width);
  }
  // With eight thin points the place between the top point and the next one is empty.
  await expect.poll(() => green(page, { x: 222, y: 112 }), { timeout: 60_000 }).toBe(false);
  await expect.poll(() => green(page, { x: 200, y: 112 })).toBe(true);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('star-8.png') });

  // Each change is one step back.
  expect((await state(page)).undo).toBe(before + 6);
  for (let i = 0; i < 5; i += 1) await ok(page, { type: 'undo' });
  expect((await state(page)).stars[0]!.data).toEqual({ points: 5, innerRatio: 0.5 });
  await ok(page, { type: 'undo' });
  expect((await state(page)).stars).toEqual([]);

  // The command search finds the tool.
  await ok(page, { type: 'runAction', action: 'showCommands' });
  const search = page.getByRole('combobox', { name: 'Search commands' });
  await expect(search).toBeFocused();
  await search.fill('star');
  await expect(page.getByRole('option', { name: /^Star/u })).toHaveCount(1);
  await search.press('Enter');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});
