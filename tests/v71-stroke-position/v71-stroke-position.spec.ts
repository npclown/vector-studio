import type { Command, Editor, Stroke } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-71 contract (docs/plans/viz-v71-stroke-position-contract.md), V71-A10: in the studio, move a
// rectangle's stroke inside and outside with the panel's menu, undo it, change a mixed selection,
// and see no menu for a line or an open path, checking the presented canvas. Runs in
// playwright.v71-stroke-position.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{
  width: number;
  devicePixelRatio: number;
  rgba: ArrayLike<number>;
}>;
type CaptureHook = Readonly<{ capture: () => Promise<Frame> }>;

const STROKE: Stroke = {
  color: { r: 0, g: 1, b: 0, a: 1 },
  width: 20,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
};
/** `F` the red fill, `S` the green stroke, `-` neither, 15 and 5 units outside, then inside. */
const CENTRED = '-SSF';
const INSIDE = '--SS';
const OUTSIDE = 'SSFF';

async function ok(page: Page, command: Command): Promise<string> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { id: value.ids[0] ?? '', code: '' } : { id: '', code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.id;
}

/** What the canvas shows across the left edge of node `id`, halfway down. */
async function across(page: Page, id: string): Promise<string> {
  return page.evaluate(async (node) => {
    const hooks = window as unknown as { __p5Host: Hook; __nextHostRenderer: CaptureHook };
    const { document, viewport } = hooks.__p5Host.editor.getSnapshot();
    const { x, y, height } = document.nodes[node]!.frame;
    const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
    if (frame === null) return '';
    const scale = viewport.zoom * frame.devicePixelRatio;
    return [-15, -5, 5, 15]
      .map((d) => {
        const px = Math.floor((x + d - viewport.position.x) * scale);
        const py = Math.floor((y + height / 2 - viewport.position.y) * scale);
        const at = (py * frame.width + px) * 4;
        const [r, g, b] = [frame.rgba[at]!, frame.rgba[at + 1]!, frame.rgba[at + 2]!];
        if (r === 255 && g === 0 && b === 0) return 'F';
        return r === 0 && g === 255 && b === 0 ? 'S' : '-';
      })
      .join('');
  }, id);
}
const shows = (page: Page, id: string, expected: string) =>
  expect.poll(() => across(page, id), { timeout: 60_000 }).toBe(expected);

test('V71-A10 the stroke position menu moves the drawn stroke', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => {
      const hooks = window as unknown as { __p5Host?: Hook; __nextHostRenderer?: CaptureHook };
      return hooks.__p5Host !== undefined && hooks.__nextHostRenderer !== undefined;
    },
    undefined,
    { timeout: 60_000 },
  );
  const rectangle = (x: number) =>
    ok(page, {
      type: 'createRectangle',
      frame: { x, y: 60, width: 120, height: 90 },
      fill: { r: 1, g: 0, b: 0, a: 1 },
      stroke: STROKE,
    });
  const a = await rectangle(60);
  const b = await rectangle(260);
  const menu = page.getByLabel('Stroke position');

  await ok(page, { type: 'setSelection', ids: [a] });
  await expect(menu).toHaveValue('center');
  await shows(page, a, CENTRED);
  await menu.selectOption('inside');
  await shows(page, a, INSIDE);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('inside.png') });
  await menu.selectOption('outside');
  await shows(page, a, OUTSIDE);
  await page.getByTestId('studio').screenshot({ path: test.info().outputPath('outside.png') });
  await ok(page, { type: 'undo' });
  await expect(menu).toHaveValue('inside');
  await shows(page, a, INSIDE);

  // A mixed selection shows neither value, and a choice sets every layer that takes one.
  const line = await ok(page, {
    type: 'createLine',
    start: { x: 60, y: 220 },
    end: { x: 200, y: 220 },
    stroke: STROKE,
  });
  await ok(page, { type: 'setSelection', ids: [a, b, line] });
  await expect(menu).not.toHaveValue(/center|inside|outside/u);
  await menu.selectOption('outside');
  await shows(page, a, OUTSIDE);
  await shows(page, b, OUTSIDE);
  const stored = await page.evaluate(
    (ids) => {
      const { nodes } = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot()
        .document;
      return ids.map((id) => (nodes[id] as { stroke: Stroke }).stroke.align ?? null);
    },
    [a, b, line],
  );
  expect(stored).toEqual(['outside', 'outside', null]);

  // A line and an open path have no position.
  await ok(page, { type: 'setSelection', ids: [line] });
  await expect(page.getByLabel('Stroke cap')).toBeVisible();
  await expect(menu).toHaveCount(0);
  const open = await ok(page, {
    type: 'createPath',
    verbs: ['move', 'line', 'line'],
    points: [260, 220, 380, 220, 320, 280],
    stroke: STROKE,
  });
  await ok(page, { type: 'setSelection', ids: [open] });
  await expect(page.getByLabel('Stroke cap')).toBeVisible();
  await expect(menu).toHaveCount(0);
  expect(errors).toEqual([]);
});
