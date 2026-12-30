import type { Arrow, Command, Editor, NodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), V168-A10: the ends of a line and of an
// open path in the studio, from an empty canvas. Every key goes to the page and never to the system.
// Runs in playwright.v168-arrowheads.config.ts. V168_SHOTS names a folder for the screenshots.

type Hook = Readonly<{ editor: Editor }>;
type Frame = Readonly<{ width: number; devicePixelRatio: number; rgba: ArrayLike<number> }>;
type Hooks = Readonly<{
  __p5Host?: Hook;
  __nextHostRenderer?: Readonly<{ capture: () => Promise<Frame> }>;
}>;
type Point = readonly [number, number];

const SHOTS = process.env.V168_SHOTS;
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
const swap = (page: Page) => page.getByTestId('line-swap-ends');
const section = (page: Page) => page.locator('fieldset', { has: swap(page) });
const menu = (page: Page, end: 'start' | 'end') =>
  page.getByRole('combobox', {
    name: end === 'start' ? /^(Start arrow|시작 화살표)$/u : /^(End arrow|끝 화살표)$/u,
  });

/** Draws an open path with the pen, one press a point. */
async function pen(page: Page, points: readonly Point[]) {
  await canvas(page).focus();
  await page.keyboard.press('p');
  const at = (await canvas(page).boundingBox())!;
  for (const [x, y] of points) await page.mouse.click(at.x + x, at.y + y);
  await page.keyboard.press('Enter');
  await page.keyboard.press('v');
}
/** Draws a line with its tool. */
async function line(page: Page, [x0, y0]: Point, [x1, y1]: Point) {
  await canvas(page).focus();
  await page.keyboard.press('l');
  const at = (await canvas(page).boundingBox())!;
  await page.mouse.move(at.x + x0, at.y + y0);
  await page.mouse.down();
  await page.mouse.move(at.x + x1, at.y + y1, { steps: 5 });
  await page.mouse.up();
}
/** Makes the stroke of the selected layer red and 10 wide, so a head is 40 long and wide. */
async function paint(page: Page) {
  const box = page.getByRole('checkbox', { name: /^(Stroke|윤곽선)$/u });
  if (!(await box.isChecked())) await box.check();
  for (const [name, text] of [
    [/^(Stroke colour|윤곽선 색상)$/u, '#ff0000'],
    [/^(Stroke width|윤곽선 두께)$/u, '10'],
  ] as const) {
    const field = page.getByRole('textbox', { name });
    await field.fill(text);
    await field.press('Enter');
  }
}

/** The kinds of the selected layer, a missing one as `none`, and the number of undo steps. */
const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, selection, history } = editor.getSnapshot();
    const { startArrow, endArrow } = document.nodes[selection[0]!] as Extract<
      NodeV8,
      { type: 'path' }
    >;
    return { ends: [startArrow ?? 'none', endArrow ?? 'none'], steps: history.undoDepth };
  });
async function holds(page: Page, start: Arrow, end: Arrow, steps: number) {
  await expect.poll(() => state(page)).toEqual({ ends: [start, end], steps });
  await expect(menu(page, 'start')).toHaveValue(start);
  await expect(menu(page, 'end')).toHaveValue(end);
}

/**
 * Which of five places beside each end of the selected layer are red, as `start|end`. A place is a
 * way back from the tip and one to the side, on a head 40 long and wide with a shaft of 10.
 */
const PLACES = { a: [36, 14], b: [3, 14], c: [10, 13], d: [20, 16], e: [36, 10] } as const;
/** The places inside each kind, by section 4's table. */
const INSIDE: Readonly<Record<Arrow, string>> = {
  none: '',
  line: 'a',
  triangle: 'ae',
  reversedTriangle: 'bc',
  circle: 'cde',
  diamond: 'd',
};
const inked = (page: Page) =>
  page.evaluate(
    async (places) => {
      const hooks = window as unknown as Required<Hooks>;
      const { document, viewport, selection } = hooks.__p5Host.editor.getSnapshot();
      const node = document.nodes[selection[0]!] as Extract<NodeV8, { type: 'path' | 'line' }>;
      const { x, y, width, height } = node.frame;
      const flat = node.type === 'line' ? node.points : node.path.points;
      const points = Array.from({ length: flat.length / 2 }, (_, i) => ({
        x: x + flat[i * 2]! * width,
        y: y + flat[i * 2 + 1]! * height,
      }));
      const frame = await hooks.__nextHostRenderer.capture().catch(() => null);
      if (frame === null) return 'no frame';
      const scale = viewport.zoom * frame.devicePixelRatio;
      const red = (px: number, py: number) => {
        const column = Math.floor((px - viewport.position.x) * scale);
        const row = Math.floor((py - viewport.position.y) * scale);
        const at = (row * frame.width + column) * 4;
        return frame.rgba[at]! > 200 && frame.rgba[at + 1]! < 60 && frame.rgba[at + 2]! < 60;
      };
      const at = (tip: { x: number; y: number }, before: { x: number; y: number }) => {
        const length = Math.hypot(tip.x - before.x, tip.y - before.y);
        const u = { x: (tip.x - before.x) / length, y: (tip.y - before.y) / length };
        return Object.entries(places)
          .filter(([, [back, side]]) =>
            // Both sides of the axis.
            [side, -side].every((n) =>
              red(tip.x - back * u.x - n * u.y, tip.y - back * u.y + n * u.x),
            ),
          )
          .map(([name]) => name)
          .join('');
      };
      return `${at(points[0]!, points[1]!)}|${at(points.at(-1)!, points.at(-2)!)}`;
    },
    PLACES as Readonly<Record<string, readonly [number, number]>>,
  );
const shows = (page: Page, start: Arrow, end: Arrow) =>
  expect.poll(() => inked(page), { timeout: 60_000 }).toBe(`${INSIDE[start]}|${INSIDE[end]}`);

const KINDS = ['line', 'triangle', 'reversedTriangle', 'circle', 'diamond'] as const;

test('V168-A10 a pen path takes a triangle, and the button moves it to the other end', async ({
  page,
}) => {
  await open(page);
  await expect(swap(page)).toHaveCount(0);
  await pen(page, [
    [150, 400],
    [300, 250],
    [450, 420],
  ]);
  await expect(section(page).locator('legend')).toHaveText('Line ends');
  await expect(swap(page)).toBeDisabled();
  await paint(page);
  await shows(page, 'none', 'none');
  const { steps } = await state(page);

  await menu(page, 'end').selectOption('triangle');
  await holds(page, 'none', 'triangle', steps + 1);
  await shows(page, 'none', 'triangle');
  await swap(page).click();
  await holds(page, 'triangle', 'none', steps + 2);
  await shows(page, 'triangle', 'none');

  // Undo of each step.
  await ok(page, { type: 'undo' });
  await holds(page, 'none', 'triangle', steps + 1);
  await shows(page, 'none', 'triangle');
  await ok(page, { type: 'undo' });
  await holds(page, 'none', 'none', steps);
  await shows(page, 'none', 'none');
  await expect(swap(page)).toBeDisabled();
});

test('V168-A10 each kind on a line', async ({ page }) => {
  await open(page);
  await line(page, [150, 300], [450, 380]);
  await expect(section(page).locator('legend')).toHaveText('Line');
  await paint(page);
  let { steps } = await state(page);
  for (const [index, kind] of KINDS.entries()) {
    await menu(page, 'end').selectOption(kind);
    await holds(page, 'none', kind, (steps += 1));
    await shows(page, 'none', kind);
    await ok(page, { type: 'undo' });
    await holds(page, 'none', index === 0 ? 'none' : KINDS[index - 1]!, steps - 1);
    await ok(page, { type: 'redo' });
  }
  await menu(page, 'start').selectOption('circle');
  await holds(page, 'circle', 'diamond', steps + 1);
  await shows(page, 'circle', 'diamond');
  await swap(page).click();
  await holds(page, 'diamond', 'circle', steps + 2);
  await shows(page, 'diamond', 'circle');
});

test('V168-A10 a closed path has no section', async ({ page }) => {
  await open(page);
  const closed = await ok(page, {
    type: 'createPath',
    verbs: ['move', 'line', 'line', 'close'],
    points: [100, 100, 200, 100, 150, 200],
    endArrow: 'circle',
  });
  await ok(page, { type: 'setSelection', ids: closed });
  await expect(page.getByTestId('path-outline')).toBeVisible();
  await expect(swap(page)).toHaveCount(0);
});

test('V168-A10 a reload keeps the kinds', async ({ page }) => {
  await open(page);
  await pen(page, [
    [150, 400],
    [300, 250],
    [450, 420],
  ]);
  await paint(page);
  await menu(page, 'start').selectOption('reversedTriangle');
  await menu(page, 'end').selectOption('diamond');
  // Longer than the autosave's delay, so "saved" is about the last change.
  await page.waitForTimeout(1_500);
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'saved');
  await page.reload();
  await ready(page);
  const layers = () =>
    page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { nodes } = editor.getSnapshot().document;
      return Object.values(nodes).flatMap(({ id, type }) => (type === 'path' ? id : []));
    });
  await expect.poll(async () => (await layers()).length).toBe(1);
  await ok(page, { type: 'setSelection', ids: await layers() });
  await expect(menu(page, 'start')).toHaveValue('reversedTriangle');
  await expect(menu(page, 'end')).toHaveValue('diamond');
  await shows(page, 'reversedTriangle', 'diamond');
});

for (const [language, legends, options, button] of [
  [
    'en',
    ['Line', 'Line ends'],
    ['None', 'Line', 'Triangle', 'Reversed triangle', 'Circle', 'Diamond'],
    'Swap start and end',
  ],
  [
    'ko',
    ['선', '선 끝'],
    ['없음', '선', '삼각형', '역삼각형', '원', '마름모'],
    '시작과 끝 맞바꾸기',
  ],
] as const) {
  test(`V168-A10 the words and the room of the section, ${language}`, async ({ page }) => {
    await open(page, `&lang=${language}`);
    const check = async (legend: string, file: string) => {
      await expect(section(page).locator('legend')).toHaveText(legend);
      await expect(swap(page)).toHaveText(button);
      for (const end of ['start', 'end'] as const) {
        expect(await menu(page, end).locator('option').allTextContents()).toEqual(options);
        // The longest word is not cut: the menu is as wide as it wants to be, or wider.
        await menu(page, end).selectOption('reversedTriangle');
        const [has, wants] = await menu(page, end).evaluate((select) => {
          const copy = select.cloneNode(true) as HTMLSelectElement;
          copy.value = (select as HTMLSelectElement).value;
          copy.style.cssText = 'width: auto; field-sizing: content; position: absolute';
          select.parentElement!.append(copy);
          const widths = [select, copy].map((menu) => menu.getBoundingClientRect().width);
          copy.remove();
          return widths;
        });
        expect(has!, `${end} ${language}`).toBeGreaterThanOrEqual(wants!);
      }
      const places = () =>
        Promise.all(
          [menu(page, 'start'), menu(page, 'end'), swap(page), section(page)].map(
            async (part) => (await part.boundingBox())!,
          ),
        );
      const inside = async () => {
        const [start, end, below, all] = await places();
        for (const { x, width } of [start!, end!, below!]) {
          expect(x).toBeGreaterThanOrEqual(all!.x);
          expect(x + width).toBeLessThanOrEqual(all!.x + all!.width);
        }
        expect(below!.y).toBeGreaterThanOrEqual(end!.y + end!.height);
      };
      await inside();
      const height = async () => (await places())[3]!.height;
      const long = await height();
      if (SHOTS !== undefined) {
        await section(page).screenshot({ path: `${SHOTS}/${language}-${file}-long.png` });
      }
      // With shorter words the two menus stand on one line.
      await menu(page, 'start').selectOption('none');
      await menu(page, 'end').selectOption('triangle');
      await inside();
      const [start, end] = await places();
      expect(start!.y).toBe(end!.y);
      expect(end!.x).toBeGreaterThanOrEqual(start!.x + start!.width);
      console.log(
        `V168 ${language} ${file}: ${await height()} px, ${long} px with the longest words`,
      );
      if (SHOTS === undefined) return;
      await section(page).screenshot({ path: `${SHOTS}/${language}-${file}.png` });
    };
    await line(page, [150, 200], [400, 200]);
    await check(legends[0], 'line');
    await pen(page, [
      [150, 400],
      [300, 250],
      [450, 420],
    ]);
    await check(legends[1], 'path');
  });
}

test('V168-A10 a picture of the five kinds', async ({ page }) => {
  test.skip(SHOTS === undefined, 'only for the record');
  await open(page);
  for (const [index, kind] of KINDS.entries()) {
    const y = 120 + index * 110;
    await line(page, [80, y], [280, y]);
    await paint(page);
    await menu(page, 'end').selectOption(kind);
    await menu(page, 'start').selectOption(KINDS[(index + 1) % 5]!);
    await pen(page, [
      [340, y + 30],
      [430, y - 30],
      [560, y + 20],
    ]);
    await paint(page);
    await menu(page, 'end').selectOption(kind);
    await menu(page, 'start').selectOption(KINDS[(index + 1) % 5]!);
    await shows(page, KINDS[(index + 1) % 5]!, kind);
  }
  await ok(page, { type: 'setSelection', ids: [] });
  await page.waitForTimeout(500);
  await canvas(page).screenshot({ path: `${SHOTS}/kinds.png` });
});
