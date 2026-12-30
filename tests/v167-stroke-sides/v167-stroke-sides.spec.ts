import type { Command, Editor, Stroke, StrokeSides } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), V167-A09: the sides of a stroke in the
// studio, from an empty canvas. Every key goes to the page and never to the system. Runs in
// playwright.v167-stroke-sides.config.ts. V167_SHOTS names a folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type Hooks = Readonly<{
  __p5Host?: Hook;
  __nextHostRenderer?: Readonly<{ capture: () => Promise<Frame> }>;
}>;

const SHOTS = process.env.V167_SHOTS;
if (SHOTS !== undefined) test.use({ deviceScaleFactor: 2 });

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

async function ready(page: Page) {
  await page.waitForFunction(() => {
    const hooks = window as unknown as Hooks;
    return hooks.__p5Host !== undefined && hooks.__nextHostRenderer !== undefined;
  });
  await expect(page.getByTestId('property-panel')).toBeVisible();
}
async function open(page: Page, query = '') {
  await page.goto(`/?test=1&layout=studio&persist=1${query}`);
  await ready(page);
}
async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const section = (page: Page) => page.locator('fieldset', { has: page.getByTestId('stroke-add') });
const menu = (page: Page) => page.getByTestId('stroke-sides');
const side = (page: Page, name: string) => page.getByTestId(`stroke-side-${name}`);
const width = (page: Page) => page.getByRole('textbox', { name: 'Stroke width', exact: true });
const enter = async (field: ReturnType<typeof width>, text: string) => {
  await field.fill(text);
  await field.press('Enter');
};

/** Draws a 200 × 100 rectangle or ellipse with its key and the mouse, and gives it a stroke. */
async function draw(page: Page, key: 'r' | 'o') {
  await canvas(page).focus();
  await page.keyboard.press(key);
  const at = (await canvas(page).boundingBox())!;
  await page.mouse.move(at.x + 200, at.y + 200);
  await page.mouse.down();
  await page.mouse.move(at.x + 400, at.y + 300, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('checkbox', { name: /^(Stroke|윤곽선)$/u }).check();
}

/** The bottom stroke of the selected layer, and the number of undo steps. */
const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, selection, history } = editor.getSnapshot();
    const { stroke } = document.nodes[selection[0]!] as unknown as { stroke: Stroke };
    return { width: stroke.width, sides: stroke.sides ?? null, steps: history.undoDepth };
  });
async function holds(page: Page, stored: number, sides: StrokeSides | null, steps: number) {
  await expect.poll(() => state(page)).toEqual({ width: stored, sides, steps });
}

/**
 * Whether the canvas is black 3 units inside each edge of the selected layer, as `trbl`, with `-`
 * for a side without the stroke: a centred stroke of 8 or more reaches there.
 */
const inked = (page: Page) =>
  page.evaluate(async () => {
    const hooks = window as unknown as Required<Hooks>;
    const { document, viewport, selection } = hooks.__p5Host.editor.getSnapshot();
    const { x, y, width: w, height: h } = document.nodes[selection[0]!]!.frame;
    const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
    if (frame === null) return '';
    const scale = viewport.zoom * frame.devicePixelRatio;
    const black = (px: number, py: number) => {
      const column = Math.floor((px - viewport.position.x) * scale);
      const row = Math.floor((py - viewport.position.y) * scale);
      const at = (row * frame.width + column) * 4;
      return frame.rgba[at]! + frame.rgba[at + 1]! + frame.rgba[at + 2]! < 12;
    };
    // Off the middle of an edge, where a handle of the selection is.
    return [
      black(x + w * 0.3, y + 3) ? 't' : '-',
      black(x + w - 3, y + h * 0.3) ? 'r' : '-',
      black(x + w * 0.3, y + h - 3) ? 'b' : '-',
      black(x + 3, y + h * 0.3) ? 'l' : '-',
    ].join('');
  });
const shows = (page: Page, sides: string) =>
  expect.poll(() => inked(page), { timeout: 60_000 }).toBe(sides);

const BOTTOM = { top: 0, right: 0, left: 0 };
const EVEN = { top: 10, right: 10, bottom: 10, left: 10 };

test('V167-A09 one side, a width for each side, and all four again', async ({ page }) => {
  await open(page);
  await draw(page, 'r');
  await expect(menu(page)).toHaveValue('all');
  await enter(width(page), '10');
  await shows(page, 'trbl');
  const { steps } = await state(page);

  await menu(page).selectOption('bottom');
  await holds(page, 10, BOTTOM, steps + 1);
  await expect(width(page)).toHaveValue('10');
  await expect(side(page, 'top')).toHaveCount(0);
  await shows(page, '--b-');

  await menu(page).selectOption('custom');
  await holds(page, 10, { ...BOTTOM, bottom: 10 }, steps + 2);
  await expect(side(page, 'top')).toHaveValue('0');
  await expect(side(page, 'bottom')).toHaveValue('10');
  await expect(width(page)).toHaveValue('');
  await expect(width(page)).toHaveAttribute('placeholder', 'mixed');
  // A width of its own for each side ends the way of a variable.
  await expect(page.getByTestId('stroke-width-bind')).toHaveCount(0);
  await enter(side(page, 'top'), '8');
  await holds(page, 10, { ...BOTTOM, top: 8, bottom: 10 }, steps + 3);
  await shows(page, 't-b-');

  await menu(page).selectOption('all');
  await holds(page, 10, null, steps + 4);
  await expect(side(page, 'top')).toHaveCount(0);
  await shows(page, 'trbl');

  // Undo of each step.
  for (const [choice, sides, drawn] of [
    ['custom', { ...BOTTOM, top: 8, bottom: 10 }, 't-b-'],
    ['custom', { ...BOTTOM, bottom: 10 }, '--b-'],
    ['bottom', BOTTOM, '--b-'],
    ['all', null, 'trbl'],
  ] as const) {
    await ok(page, { type: 'undo' });
    await expect(menu(page)).toHaveValue(choice);
    expect((await state(page)).sides).toEqual(sides);
    await shows(page, drawn);
  }
});

test('V167-A09 "Width" ends "Custom", by typing and by a drag of its name', async ({ page }) => {
  await open(page);
  await draw(page, 'r');
  await enter(width(page), '10');
  await menu(page).selectOption('custom');
  const { steps } = await state(page);
  await expect(width(page)).toHaveValue('10');

  /** Drags the name of a field to the right by `by` steps of 1. */
  const drag = async (field: ReturnType<typeof width>, by: number) => {
    const name = field.locator('xpath=ancestor::label/span[1]');
    await name.scrollIntoViewIfNeeded();
    const at = (await name.boundingBox())!;
    const [x, y] = [at.x + 6, at.y + at.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    // The first 3 px are no drag yet.
    await page.mouse.move(x + 3 + by / 2, y, { steps: 4 });
    await page.mouse.move(x + 3 + by, y, { steps: 4 });
    await page.mouse.up();
  };
  await drag(side(page, 'left'), 6);
  await holds(page, 10, { ...EVEN, left: 16 }, steps + 1);
  await expect(menu(page)).toHaveValue('custom');
  await enter(side(page, 'left'), '10');

  // The four fields leave during the drag, whose last step still holds one width for all sides.
  await drag(width(page), 6);
  await holds(page, 16, null, steps + 3);
  await expect(menu(page)).toHaveValue('all');
  await ok(page, { type: 'undo' });
  await holds(page, 10, EVEN, steps + 2);

  await enter(side(page, 'left'), '2');
  await enter(width(page), '6');
  await holds(page, 6, null, steps + 4);
  await expect(menu(page)).toHaveValue('all');
});

test('V167-A09 with an ellipse selected too, the sides are the rectangle’s alone', async ({
  page,
}) => {
  await open(page);
  const add = async (type: 'createRectangle' | 'createEllipse', x: number) => {
    const ids = await ok(page, { type, frame: { x, y: 200, width: 100, height: 80 } });
    await ok(page, { type: 'setStyle', ids, style: { stroke: { width: 10 } } });
    return ids[0]!;
  };
  const ids = [await add('createRectangle', 100), await add('createEllipse', 300)];
  await ok(page, { type: 'setSelection', ids });
  const strokes = () =>
    page.evaluate((all) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { nodes } = editor.getSnapshot().document;
      return all.map((id) => {
        const { width, sides } = (nodes[id] as unknown as { stroke: Stroke }).stroke;
        return { width, sides: sides ?? null };
      });
    }, ids);
  const ellipse = { width: 10, sides: null };
  await menu(page).selectOption('bottom');
  expect(await strokes()).toEqual([{ width: 10, sides: BOTTOM }, ellipse]);
  await menu(page).selectOption('custom');
  await enter(side(page, 'top'), '4');
  expect(await strokes()).toEqual([
    { width: 10, sides: { ...BOTTOM, top: 4, bottom: 10 } },
    ellipse,
  ]);
  // "Width" is for both.
  await enter(width(page), '6');
  expect(await strokes()).toEqual([
    { width: 6, sides: null },
    { width: 6, sides: null },
  ]);
});

test('V167-A09 a reload keeps the choice', async ({ page }) => {
  await open(page);
  await draw(page, 'r');
  await menu(page).selectOption('bottom');
  // Longer than the autosave's delay, so "saved" is about the last change.
  await page.waitForTimeout(1_500);
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'saved');
  await page.reload();
  await ready(page);
  const layers = () =>
    page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { nodes } = editor.getSnapshot().document;
      return Object.values(nodes).flatMap(({ id, type }) => (type === 'rectangle' ? id : []));
    });
  await expect.poll(async () => (await layers()).length).toBe(1);
  await ok(page, { type: 'setSelection', ids: await layers() });
  await expect(menu(page)).toHaveValue('bottom');
});

for (const [language, name, options, fields] of [
  [
    'en',
    'Stroke sides',
    ['All', 'Top', 'Right', 'Bottom', 'Left', 'Custom'],
    ['Stroke top width', 'Stroke right width', 'Stroke bottom width', 'Stroke left width'],
  ],
  [
    'ko',
    '윤곽선 변',
    ['전체', '위쪽', '오른쪽', '아래쪽', '왼쪽', '사용자 지정'],
    ['윤곽선 위쪽 두께', '윤곽선 오른쪽 두께', '윤곽선 아래쪽 두께', '윤곽선 왼쪽 두께'],
  ],
] as const) {
  test(`V167-A09 the names and the room of the controls, ${language}`, async ({ page }) => {
    await open(page, `&lang=${language}`);
    const height = async () => (await section(page).boundingBox())!.height;
    await draw(page, 'o');
    await expect(menu(page)).toHaveCount(0);
    const ellipse = await height();

    await draw(page, 'r');
    await expect(menu(page)).toHaveAccessibleName(name);
    expect(await menu(page).locator('option').allTextContents()).toEqual(options);
    // One line more than an ellipse, which has the section of before this unit: 277.7 px in the
    // cloud, at the parent commit and here.
    const caps = page.getByRole('combobox', { name: /^(Stroke cap|윤곽선 끝 모양)$/u });
    const line = async (control: ReturnType<typeof caps.first>) => (await control.boundingBox())!.y;
    const step = (await line(caps)) - (await line(menu(page)));
    expect((await height()) - ellipse).toBeCloseTo(step, 0);
    // The line is within 3 px of the height of that of "Cap" and "Join".
    const miter = page.getByRole('textbox', { name: /^(Miter limit|마이터 제한)$/u });
    expect(Math.abs(step - ((await line(miter)) - (await line(caps))))).toBeLessThan(3);
    console.log(`V167 ${language}: ellipse ${ellipse} px, rectangle ${await height()} px`);

    for (const choice of ['all', 'top', 'right', 'bottom', 'left', 'custom']) {
      await menu(page).selectOption(choice);
      await expect(menu(page)).toHaveValue(choice);
      if (SHOTS === undefined) continue;
      await page.mouse.move(400, 500);
      await section(page).screenshot({ path: `${SHOTS}/${language}-${choice}.png` });
    }
    const boxes = await Promise.all(
      fields.map(async (label) => {
        const field = page.getByRole('textbox', { name: label, exact: true });
        await expect(field).toBeVisible();
        return (await field.boundingBox())!;
      }),
    );
    // Top beside Right, then Bottom beside Left.
    const [top, right, bottom, left] = boxes;
    expect([top!.y, bottom!.y]).toEqual([right!.y, left!.y]);
    expect(bottom!.y).toBeGreaterThan(top!.y);
    expect([top!.x, right!.x]).toEqual([bottom!.x, left!.x]);
  });
}
