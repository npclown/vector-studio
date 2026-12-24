import type { Command, Editor, Stroke } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-86 contract (docs/plans/viz-v86-multiple-strokes-contract.md), V86-A08: in the studio, give a
// rectangle a second and a third stroke, change each one's colour, width and position, reorder,
// remove and undo, and replace a mixed selection's strokes, checking the presented canvas. Runs in
// playwright.v86-multiple-strokes.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type CaptureHook = Readonly<{ capture: () => Promise<Frame> }>;

const WIDE: Stroke = {
  color: { r: 0, g: 1, b: 0, a: 1 },
  width: 20,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
};
/** Page units from the left edge, outside first. */
const DISTANCES = [-15, -7, -3, 3, 7, 15];

async function ok(page: Page, command: Command): Promise<string> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { id: value.ids[0] ?? '', code: '' } : { id: '', code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.id;
}

/** The canvas across the left edge of node `id`: Red, Green, Blue, or `-` for another colour. */
async function across(page: Page, id: string): Promise<string> {
  return page.evaluate(
    async ({ node, distances }) => {
      const hooks = window as unknown as { __p5Host: Hook; __nextHostRenderer: CaptureHook };
      const { document, viewport } = hooks.__p5Host.editor.getSnapshot();
      const { x, y, height } = document.nodes[node]!.frame;
      const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
      if (frame === null) return '';
      const scale = viewport.zoom * frame.devicePixelRatio;
      return distances
        .map((d) => {
          const px = Math.floor((x + d - viewport.position.x) * scale);
          const py = Math.floor((y + height / 2 - viewport.position.y) * scale);
          const at = (py * frame.width + px) * 4;
          const colour = [frame.rgba[at], frame.rgba[at + 1], frame.rgba[at + 2]].join();
          return { '255,0,0': 'R', '0,255,0': 'G', '0,0,255': 'B' }[colour] ?? '-';
        })
        .join('');
    },
    { node: id, distances: DISTANCES },
  );
}
const shows = (page: Page, id: string, expected: string) =>
  expect.poll(() => across(page, id), { timeout: 60_000 }).toBe(expected);

/** The widths of the node's strokes, bottom first. */
const widths = (page: Page, id: string) =>
  page.evaluate((node) => {
    const { nodes } = (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot()
      .document;
    const { stroke, moreStrokes } = nodes[node] as unknown as {
      stroke: Stroke | null;
      moreStrokes?: Stroke[];
    };
    return [...(stroke === null ? [] : [stroke]), ...(moreStrokes ?? [])].map(({ width }) => width);
  }, id);

test('V86-A08 the panel adds, changes, reorders and removes strokes', async ({ page }) => {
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
      stroke: WIDE,
    });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const enter = async (name: string, value: string) => {
    await field(name).fill(value);
    await field(name).press('Enter');
  };
  const picture = (name: string) =>
    page.getByTestId('studio').screenshot({ path: test.info().outputPath(`${name}.png`) });

  const a = await rectangle(60);
  const b = await rectangle(260);
  await ok(page, { type: 'setSelection', ids: [a] });
  await shows(page, a, '-GGGGR');

  // A second stroke on top: blue, 10 wide, then inside only.
  await page.getByTestId('stroke-add').click();
  await expect(page.getByTestId('stroke-row-1')).toBeVisible();
  await enter('Stroke width', '10');
  await enter('Stroke colour', '#0000ff');
  await shows(page, a, '-GBBGR');
  await field('Stroke position').selectOption('inside');
  await shows(page, a, '-GGBBR');
  expect(await widths(page, a)).toEqual([20, 10]);

  // The bottom one outside, so that it shows only there.
  await field('Stroke 2 position').selectOption('outside');
  await shows(page, a, 'GGGBBR');
  await field('Stroke 2 position').selectOption('center');

  // A third one, red and narrow.
  await page.getByTestId('stroke-add').click();
  await enter('Stroke width', '8');
  await enter('Stroke colour', '#ff0000');
  await shows(page, a, '-GRRBR');
  // Outside it covers -8 to 0, then back.
  await field('Stroke position').selectOption('outside');
  await shows(page, a, '-RRBBR');
  await field('Stroke position').selectOption('center');
  // The bottom one blue and 34 wide, then as it was.
  await enter('Stroke 3 colour', '#0000ff');
  await enter('Stroke 3 width', '34');
  await shows(page, a, 'BBRRBB');
  await enter('Stroke 3 colour', '#00ff00');
  await enter('Stroke 3 width', '20');
  await shows(page, a, '-GRRBR');
  await page.getByTestId('stroke-row-0').scrollIntoViewIfNeeded();
  await picture('three-strokes');

  // The bottom stroke up twice covers both others.
  await page.getByTestId('stroke-2-up').click();
  await shows(page, a, '-GRRGR');
  await page.getByTestId('stroke-1-up').click();
  await shows(page, a, '-GGGGR');
  expect(await widths(page, a)).toEqual([10, 8, 20]);
  await page.getByTestId('stroke-0-down').click();
  await shows(page, a, '-GRRGR');
  await page.getByTestId('stroke-0-remove').click();
  await shows(page, a, '-GGGGR');
  expect(await widths(page, a)).toEqual([10, 20]);

  // Layers that differ: the list is replaced on both.
  await ok(page, { type: 'setSelection', ids: [a, b] });
  await expect(page.getByTestId('stroke-mixed')).toBeVisible();
  await picture('mixed');
  await page.getByTestId('stroke-add').click();
  await expect(page.getByTestId('stroke-mixed')).toHaveCount(0);
  await enter('Stroke width', '8');
  await enter('Stroke colour', '#0000ff');
  await shows(page, a, '--BBRR');
  await shows(page, b, '--BBRR');
  expect([await widths(page, a), await widths(page, b)]).toEqual([[8], [8]]);
  expect(errors).toEqual([]);
});
