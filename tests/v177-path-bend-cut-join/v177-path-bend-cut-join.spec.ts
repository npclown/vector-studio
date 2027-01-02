import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  box,
  canvas,
  documentOf,
  ok,
  open,
  paint,
  pointAt,
  read,
  shows,
  WHITE,
  type Fields,
} from '../v129-editable-booleans/support.js';

// V-177 contract (docs/plans/viz-v177-path-bend-cut-join-contract.md), V177-A09: bend, cut and join
// on the next-host studio page with the pen, a Ctrl drag, the right click menus and Ctrl+J. Every
// key goes to the page. Runs in playwright.v177-path-bend-cut-join.config.ts. V177_SHOTS names a
// folder for the screenshots.

const RED = { r: 1, g: 0, b: 0, a: 1 };

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

type Point = readonly [x: number, y: number];
const at = (page: Page, [x, y]: Point) => pointAt(page, x, y);
const press = async (page: Page, point: Point) => page.mouse.click(...(await at(page, point)));
const verbsOf = async (page: Page, id: string) =>
  ((await read(page)).nodes[id] as unknown as { path: { verbs: string[] } }).path.verbs.join(' ');
const undo = async (page: Page) => {
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+Z');
};
async function shoot(page: Page, name: string) {
  const folder = process.env.V177_SHOTS;
  if (folder === undefined) return;
  await page.screenshot({ path: path.join(folder, `${name}-${test.info().project.name}.png`) });
}
/** Draws an open line with the pen and gives its layer. */
async function draw(page: Page, ...points: Point[]): Promise<string> {
  await canvas(page).focus();
  await page.keyboard.press('p');
  for (const point of points) await press(page, point);
  await page.keyboard.press('Enter');
  await page.keyboard.press('v');
  const { selection } = await read(page);
  expect(selection).toHaveLength(1);
  return selection[0]!;
}
const row = (page: Page, id: string) => page.getByTestId(`layer-name-${id}`);
/** Selects the layers by their rows. */
async function pick(page: Page, ...ids: string[]) {
  for (const [index, id] of ids.entries()) {
    await row(page, id).click(index === 0 ? {} : { modifiers: ['ControlOrMeta'] });
  }
  await expect.poll(async () => [...(await read(page)).selection].sort()).toEqual([...ids].sort());
}
const pathRows = (page: Page) => page.getByTestId(/^layer-name-/u).filter({ hasText: /^Path/u });

/** A white artboard. */
function board(children: readonly string[] = []) {
  const made = documentOf(['board']);
  const white: Fields = { children, ...paint(WHITE) };
  made.add('board', 'page', 'frame', box(0, 0, 440, 340), white);
  return made;
}
/** An open red line through points of its box, from 0 to 1. */
const line = (points: readonly number[]): Fields => ({
  path: {
    verbs: points.slice(0, points.length / 2).map((_, index) => (index === 0 ? 'move' : 'line')),
    points,
    fillRule: 'nonzero',
  },
  fills: [],
  stroke: { color: RED, width: 16, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
});

test('V177-A09 a line is bent, cut at a point, pulled apart and joined again', async ({ page }) => {
  await open(page, board().document);
  await page.getByTestId('layer-toggle-board').click();
  const steps = [(await read(page)).nodes];
  /** Notes the document after a step, to come back to by undo. */
  const step = async () => {
    const { nodes } = await read(page);
    expect(nodes).not.toEqual(steps.at(-1));
    steps.push(nodes);
  };

  const first = await draw(page, [60, 240], [180, 80], [300, 240]);
  expect(await verbsOf(page, first)).toBe('move line line');
  await step();
  await ok(page, {
    type: 'setStyle',
    ids: [first],
    style: { stroke: { color: RED, width: 16 } },
  });
  await step();

  // The points are read beside the middle of the stroke, where the outline of the edited path lies.
  await page.mouse.dblclick(...(await at(page, [120, 160])));
  await expect.poll(async () => (await read(page)).nodes[first]!.type).toBe('path');
  const editing = () =>
    page.evaluate(() => {
      const { editor } = (
        window as unknown as { __p5Host: { editor: import('@vector-studio/editor-core').Editor } }
      ).__p5Host;
      return editor.query({ type: 'pathEdit' });
    });
  await expect.poll(async () => (await editing())?.id).toBe(first);
  // The second press put a point there (M3); the line of two segments is wanted.
  if ((await verbsOf(page, first)) !== 'move line line') await undo(page);
  expect(await verbsOf(page, first)).toBe('move line line');

  await page.keyboard.down('Control');
  await page.mouse.move(...(await at(page, [120, 160])));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, [80, 120])), { steps: 8 });
  const bent = [
    [76, 117, RED],
    [120, 160, WHITE],
    [244, 157, RED],
  ] as const;
  await shows(page, bent);
  await page.mouse.up();
  await page.keyboard.up('Control');
  expect(await verbsOf(page, first)).toBe('move cubic line');
  await step();
  await shoot(page, 'bent');

  // Cut at the middle point, from the menu of the canvas.
  await press(page, [180, 80]);
  await page.mouse.click(...(await at(page, [180, 80])), { button: 'right' });
  await expect(page.getByTestId('context-join-points')).toBeDisabled();
  await expect(page.getByTestId('context-cut-path')).toBeEnabled();
  await shoot(page, 'cut-menu');
  await page.getByTestId('context-cut-path').click();
  await expect(page.getByTestId('context-menu')).toBeHidden();
  expect(await verbsOf(page, first)).toBe('move cubic move line');
  await step();

  // The end that arrives there is selected, and a drag takes the bent piece away.
  await page.mouse.move(...(await at(page, [180, 80])));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, [100, 40])), { steps: 8 });
  await page.mouse.up();
  await step();
  const apart = [
    [142, 56, WHITE],
    [244, 157, RED],
  ] as const;
  await shows(page, apart);
  await expect(pathRows(page)).toHaveCount(1);

  // The menu offers the join for the two ends, and the key runs it.
  await page.keyboard.down('Shift');
  await press(page, [180, 80]);
  await page.keyboard.up('Shift');
  expect((await editing())?.anchors).toHaveLength(2);
  await row(page, first).click({ button: 'right' });
  await expect(page.getByTestId('context-join-points')).toBeEnabled();
  await expect(page.getByTestId('context-cut-path')).toBeDisabled();
  await shoot(page, 'join-menu');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('layer-context-menu')).toBeHidden();
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+J');
  expect(await verbsOf(page, first)).toBe('move cubic line line');
  await step();
  await shows(page, [
    [142, 56, RED],
    [244, 157, RED],
  ]);

  // A second line, and both layers become one.
  await page.keyboard.press('Escape');
  await expect.poll(editing).toBeNull();
  const second = await draw(page, [340, 240], [400, 200]);
  await step();
  await expect(pathRows(page)).toHaveCount(2);
  await shows(page, [[320, 240, WHITE]]);
  await pick(page, first, second);
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+J');
  await expect(pathRows(page)).toHaveCount(1);
  expect((await read(page)).selection).toEqual([first]);
  expect(await verbsOf(page, first)).toBe('move cubic line line line line');
  await step();
  await page.keyboard.press('Escape');
  await shows(page, [
    [320, 240, RED],
    [370, 220, RED],
  ]);
  await shoot(page, 'joined');

  for (const nodes of steps.slice(0, -1).reverse()) {
    await undo(page);
    expect((await read(page)).nodes).toEqual(nodes);
  }
});

test('V177-A09 two layers are joined from the menus of the canvas and of a row', async ({
  page,
}) => {
  const { add, document } = board(['Left', 'Right', 'Box']);
  add('Left', 'board', 'path', box(40, 60, 120, 80), line([0, 1, 1, 0]));
  add('Right', 'board', 'path', box(240, 60, 120, 80), line([0, 0, 1, 1]));
  add('Box', 'board', 'frame', box(40, 200, 200, 100), { children: ['Inner'], ...paint(WHITE) });
  add('Inner', 'Box', 'path', box(20, 20, 100, 40), line([0, 0, 1, 1]));
  await open(page, document);
  await page.getByTestId('layer-toggle-board').click();
  await page.getByTestId('layer-toggle-Box').click();
  const before = (await read(page)).nodes;
  const joined = async () => {
    expect((await read(page)).nodes.Right).toBeUndefined();
    expect((await read(page)).selection).toEqual(['Left']);
    expect(await verbsOf(page, 'Left')).toBe('move line line line');
    await shows(page, [[200, 64, RED]]);
    await undo(page);
    expect((await read(page)).nodes).toEqual(before);
    await shows(page, [[200, 64, WHITE]]);
  };

  await pick(page, 'Left', 'Right');
  await page.mouse.click(...(await at(page, [200, 100])), { button: 'right' });
  await page.getByTestId('context-sub-path').click();
  await expect(page.getByTestId('context-join-paths')).toBeEnabled();
  await shoot(page, 'layers-menu');
  await page.getByTestId('context-join-paths').click();
  await joined();

  await pick(page, 'Left', 'Right');
  await row(page, 'Right').click({ button: 'right' });
  await page.getByTestId('context-sub-path').click();
  await page.getByTestId('context-join-paths').click();
  await joined();

  // Paths of two containers are not joined.
  await pick(page, 'Left', 'Inner');
  await row(page, 'Inner').click({ button: 'right' });
  await page.getByTestId('context-sub-path').click();
  await expect(page.getByTestId('context-join-paths')).toBeDisabled();
});
