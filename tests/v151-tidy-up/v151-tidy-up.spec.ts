import path from 'node:path';
import type { Command } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  field,
  focused,
  ok,
  open,
  snapshot,
  steps,
  type Hook,
} from '../v149-colour-picker/studio.js';

// V-151 contract (docs/plans/viz-v151-tidy-up-spacing-contract.md), V151-A07 and A08: "Tidy up" and
// the fields of the space between layers, in the studio with real input. Runs in
// playwright.v151-tidy-up.config.ts.

type Place = readonly [number, number];

const SHOTS = process.env.V151_SHOTS;
const button = (page: Page) => page.getByTestId('tidy-up');
const horizontal = (page: Page) => page.getByTestId('spacing-horizontal');
const vertical = (page: Page) => page.getByTestId('spacing-vertical');
const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const refusal = (page: Page) => page.getByTestId('align-refusal');

/** Selected rectangles `size` wide and 20 high at these places. */
async function layers(page: Page, places: readonly Place[], size = 20, parent?: string) {
  const ids: string[] = [];
  for (const [x, y] of places) {
    const frame = { x, y, width: size, height: 20 };
    const command = { type: 'createRectangle', frame } as const;
    ids.push(...(await ok(page, parent === undefined ? command : { ...command, parent })));
  }
  await ok(page, { type: 'setSelection', ids });
  return ids;
}

const places = async (page: Page, ids: readonly string[]): Promise<readonly Place[]> => {
  const { nodes } = JSON.parse((await snapshot(page)).document) as {
    nodes: Record<string, { frame: { x: number; y: number } }>;
  };
  return ids.map((id) => [nodes[id]!.frame.x, nodes[id]!.frame.y]);
};
const xs = async (page: Page, ids: readonly string[]) => (await places(page, ids)).map(([x]) => x);

/** Records the arrange commands of the panel; the result reads and empties the list. */
async function recorded(page: Page): Promise<() => Promise<readonly Command[]>> {
  await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const execute = editor.execute.bind(editor);
    const list: Command[] = [];
    (window as unknown as { sent: Command[] }).sent = list;
    Object.defineProperty(editor, 'execute', {
      configurable: true,
      value: (command: Command) => {
        if (/^(?:tidy|space)Nodes$/u.test(command.type)) list.push(command);
        return execute(command);
      },
    });
  });
  return () => page.evaluate(() => (window as unknown as { sent: Command[] }).sent.splice(0));
}

test('V151-A07 each edit of a field and the button send one command', async ({ page }) => {
  const errors = await open(page);
  // The spaces are 10 and 30.
  const ids = await layers(page, [
    [0, 0],
    [30, 5],
    [80, 0],
  ]);
  const sent = await recorded(page);
  const space = (spacing: number) => [{ type: 'spaceNodes', ids, axis: 'horizontal', spacing }];
  const input = horizontal(page);
  await expect(input).toHaveAttribute('placeholder', 'mixed');
  await expect(vertical(page)).toHaveCount(0);
  const start = await steps(page);

  // A calculation without a current value is taken in a "mixed" field; the arrows do nothing.
  await input.press('ArrowUp');
  expect(await sent()).toEqual([]);
  await input.fill('10+2');
  await input.press('Enter');
  expect(await sent()).toEqual(space(12));
  await expect(input).toHaveValue('12');
  expect(await places(page, ids)).toEqual([
    [0, 0],
    [32, 5],
    [64, 0],
  ]);
  await input.fill('20');
  await input.press('Enter');
  expect(await sent()).toEqual(space(20));
  await input.fill('50%');
  await input.press('Enter');
  expect(await sent()).toEqual(space(10));
  await input.press('ArrowUp');
  expect(await sent()).toEqual(space(11));
  await input.press('Shift+ArrowDown');
  expect(await sent()).toEqual(space(1));
  await expect(input).toHaveValue('1');
  await expect(input).toBeFocused();
  expect(await steps(page)).toBe(start + 5);

  await button(page).click();
  expect(await sent()).toEqual([{ type: 'tidyNodes', ids }]);
  expect(await places(page, ids)).toEqual([
    [0, 0],
    [21, 0],
    [42, 0],
  ]);
  const after = await snapshot(page);
  expect(after.steps).toBe(start + 6);
  expect(after.selection).toEqual(ids);
  // A second tidy changes nothing and records nothing.
  await button(page).click();
  expect(await steps(page)).toBe(start + 6);
  expect(errors).toEqual([]);
});

test('V151-A07 a refusal and a refused text go with the selection', async ({ page }) => {
  const errors = await open(page);
  const first = await layers(page, [
    [0, 0],
    [30, 0],
    [80, 0],
  ]);
  const second = await layers(page, [
    [0, 100],
    [35, 100],
    [90, 100],
  ]);
  const input = horizontal(page);
  await input.fill('10001');
  await input.press('Enter');
  await expect(refusal(page)).toHaveText('editor.invalid-command /spacing');
  await expect(page.getByTestId('property-refusal')).toHaveCount(0);
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await ok(page, { type: 'setSelection', ids: first });
  await expect(refusal(page)).toHaveCount(0);
  await expect(input).toHaveValue('');
  await expect(input).toHaveAttribute('aria-invalid', 'false');

  // A text that is no number sends nothing; a percentage has nothing to start from.
  const before = await steps(page);
  for (const text of ['wide', '50%']) {
    await input.fill(text);
    await input.press('Enter');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(refusal(page)).toHaveCount(0);
  }
  await ok(page, { type: 'setSelection', ids: second });
  await expect(input).toHaveValue('');
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  expect(await steps(page)).toBe(before);

  // A success clears a refusal of the same selection.
  await input.fill('-10001');
  await input.press('Enter');
  await expect(refusal(page)).toBeVisible();
  await button(page).click();
  await expect(refusal(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('V151-A07 the focus when an edit takes its own field away', async ({ page }) => {
  const errors = await open(page);
  // One pixel closer and each centre lies on the other layer's edge: one column.
  const ids = await layers(page, [
    [100, 100],
    [111, 100],
  ]);
  const input = horizontal(page);
  await expect(input).toHaveValue('-9');
  await input.focus();
  await page.keyboard.down('ArrowDown');
  await expect(input).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  // The key is still held and nudges nothing.
  for (let repeat = 0; repeat < 3; repeat += 1) await page.keyboard.down('ArrowDown');
  await page.keyboard.up('ArrowDown');
  expect(await places(page, ids)).toEqual([
    [100, 100],
    [110, 100],
  ]);

  await ok(page, { type: 'undo' });
  await expect(input).toHaveValue('-9');
  await input.fill('-10');
  await input.press('Tab');
  await expect(input).toHaveCount(0);
  expect(await xs(page, ids)).toEqual([100, 110]);
  await expect(field(page, 'X')).toBeFocused();

  // With Enter the field still had the focus.
  await ok(page, { type: 'undo' });
  await input.fill('-10');
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test('V151-A07 a drag of the name past the place where its field goes away', async ({ page }) => {
  const errors = await open(page);
  const ids = await layers(page, [
    [100, 100],
    [115, 100],
  ]);
  const input = horizontal(page);
  await expect(input).toHaveValue('-5');
  const before = await snapshot(page);
  const box = (await page.getByTestId('tidy-row').getByText('Horizontal').boundingBox())!;
  const [x, y] = [box.x + 20, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 13, y);
  await expect(input).toHaveCount(0);
  expect(await xs(page, ids)).toEqual([100, 105]);
  // The first three pixels do not count, on the side where the drag began.
  await page.mouse.move(x + 23, y);
  await expect(input).toHaveValue('21');
  await page.mouse.move(x - 13, y);
  await expect(input).toHaveCount(0);
  await page.mouse.up();
  expect(await xs(page, ids)).toEqual([100, 105]);
  expect(await steps(page)).toBe(before.steps + 1);
  await ok(page, { type: 'undo' });
  expect((await snapshot(page)).document).toBe(before.document);
  expect(errors).toEqual([]);
});

for (const [axis, layout] of [
  ['horizontal', 'studio'],
  ['vertical', 'studio'],
  // Without the studio, whose host stops the repeats of a key itself.
  ['horizontal', 'default'],
] as const) {
  test(`V151-A07 Enter runs one edit that takes its field away: ${axis}, ${layout}`, async ({
    page,
  }) => {
    const errors = await open(page, layout === 'studio' ? undefined : '?test=1');
    // At the crossing axis the layers stand apart, so a tidy that ran as well would move one.
    const turn = ([x, y]: Place): Place => (axis === 'horizontal' ? [x, y] : [y, x]);
    const start: readonly Place[] = [
      [100, 100],
      [111, 150],
    ];
    const ids = await layers(page, start.map(turn));
    const sent = await recorded(page);
    const before = await steps(page);
    const [input, other] =
      axis === 'horizontal'
        ? [horizontal(page), vertical(page)]
        : [vertical(page), horizontal(page)];
    await expect(input).toHaveValue('-9');
    await input.fill('-10');
    // Held long enough to repeat.
    await page.keyboard.down('Enter');
    await expect(input).toHaveCount(0);
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(other).toHaveValue('30');
    await expect(button(page)).toBeFocused();
    expect(await sent()).toEqual([{ type: 'spaceNodes', ids, axis, spacing: -10 }]);
    expect(await places(page, ids)).toEqual([turn([100, 100]), turn([110, 150])]);
    expect(await steps(page)).toBe(before + 1);
    // On the button, Enter is a tidy.
    await page.keyboard.press('Enter');
    expect(await sent()).toEqual([{ type: 'tidyNodes', ids }]);
    expect(await places(page, ids)).toEqual([turn([100, 100]), turn([100, 150])]);

    // Tab goes on to the control that follows, and the other field stays.
    await ok(page, { type: 'undo' });
    await ok(page, { type: 'undo' });
    await input.fill('-10');
    await input.press('Tab');
    await expect(input).toHaveCount(0);
    await expect(axis === 'horizontal' ? other : field(page, 'X')).toBeFocused();
    expect(await steps(page)).toBe(before + 1);
    expect(errors).toEqual([]);
  });
}

/** The colours of the canvas at these points of the page. */
async function pixels(page: Page, points: readonly Place[]) {
  const box = (await canvas(page).boundingBox())!;
  const png = (await page.screenshot({ clip: box })).toString('base64');
  return page.evaluate(
    async ([data, list]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      context.drawImage(image, 0, 0);
      return list.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]);
    },
    [png, points] as const,
  );
}
/** V-60's colour of a new shape. */
const isGreen = ([r, g, b]: readonly number[]) =>
  Math.abs(r! - 0x2b) < 24 && Math.abs(g! - 0x8a) < 24 && Math.abs(b! - 0x3e) < 24;

test('V151-A08 six drawn rectangles are tidied and spaced', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page);
  await ok(page, { type: 'setSnapping', enabled: false });
  const box = (await canvas(page).boundingBox())!;
  const drawnIds: string[] = [];
  const start: readonly Place[] = [
    [60, 60],
    [200, 72],
    [330, 55],
    [66, 180],
    [190, 170],
    [345, 190],
  ];
  for (const [x, y] of start) {
    await page.keyboard.press('r');
    await page.mouse.move(box.x + x, box.y + y);
    await page.mouse.down();
    await page.mouse.move(box.x + x + 100, box.y + y + 60, { steps: 4 });
    await page.mouse.up();
    drawnIds.push((await snapshot(page)).selection[0]!);
  }
  expect(await places(page, drawnIds)).toEqual(start);
  // One layer has no line.
  await expect(button(page)).toHaveCount(0);
  await page.keyboard.press('Control+a');
  await expect(horizontal(page)).toHaveAttribute('placeholder', 'mixed');
  await expect(vertical(page)).toHaveValue('38');
  const [column, row, between] = [
    [190, 58],
    [320, 158],
    [163, 200],
  ] as const;
  const greens = async () => (await pixels(page, [column, row, between])).map(isGreen);
  await expect.poll(greens, { timeout: 60_000 }).toEqual([false, false, true]);

  // The gaps 24 and 30 of the columns [60, 166], [190, 300] and [330, 445] become 27.
  const tidied: readonly Place[] = [
    [60, 55],
    [187, 55],
    [314, 55],
    [60, 153],
    [187, 153],
    [314, 153],
  ];
  const before = await snapshot(page);
  await button(page).click();
  expect(await places(page, drawnIds)).toEqual(tidied);
  await expect(horizontal(page)).toHaveValue('27');
  await expect(vertical(page)).toHaveValue('38');
  await expect.poll(greens).toEqual([true, true, false]);
  expect((await snapshot(page)).steps).toBe(before.steps + 1);
  if (SHOTS !== undefined) {
    const name = `tidied-${test.info().project.name}.png`;
    await page.screenshot({ path: path.join(SHOTS, name) });
  }

  await horizontal(page).fill('40');
  await horizontal(page).press('Enter');
  expect(await places(page, drawnIds)).toEqual(
    tidied.map(([x, y]) => [({ 60: 60, 187: 200, 314: 340 } as Record<number, number>)[x], y]),
  );
  await canvas(page).focus();
  await page.keyboard.press('Control+z');
  expect(await places(page, drawnIds)).toEqual(tidied);
  await page.keyboard.press('Control+z');
  expect((await snapshot(page)).document).toBe(before.document);
  await page.keyboard.press('Control+Alt+Shift+t');
  expect(await places(page, drawnIds)).toEqual(tidied);
  expect(errors).toEqual([]);
});

test('V151-A08 an uneven row says "mixed" and is evened by a value', async ({ page }) => {
  const errors = await open(page);
  const ids = await layers(page, [
    [40, 40],
    [70, 60],
    [130, 40],
  ]);
  await expect(horizontal(page)).toHaveValue('');
  await expect(horizontal(page)).toHaveAttribute('placeholder', 'mixed');
  await horizontal(page).fill('16');
  await horizontal(page).press('Enter');
  await expect(horizontal(page)).toHaveValue('16');
  // Only the space changes: the second layer is still lower.
  expect(await places(page, ids)).toEqual([
    [40, 40],
    [76, 60],
    [112, 40],
  ]);
  expect(errors).toEqual([]);
});

test('V151-A08 the line: where it shows, its one row and its widths', async ({ page }) => {
  const errors = await open(page);
  const [frame] = await ok(page, {
    type: 'createFrame',
    frame: { x: 0, y: 200, width: 300, height: 100 },
  });
  const inside = await layers(
    page,
    [
      [0, 0],
      [40, 0],
    ],
    20,
    frame,
  );
  await expect(button(page)).toBeVisible();
  await ok(page, { type: 'addAutoLayout', ids: [frame!] });
  await ok(page, { type: 'setSelection', ids: inside });
  await expect(page.getByTestId('align-row')).toBeVisible();
  await expect(page.getByTestId('tidy-row')).toHaveCount(0);

  // Uneven columns, so a field also shows its longest word.
  await layers(page, [
    [0, 0],
    [30, 0],
    [80, 0],
    [0, 45],
    [30, 45],
    [80, 45],
  ]);
  const right = page.locator('.vs-right');
  for (const scrollbar of [0, 16]) {
    // A scrollbar that takes its own width, as V-149's check has it.
    await right.evaluate((column: HTMLElement, px) => {
      const bar = column.offsetWidth - column.clientWidth;
      const { paddingRight } = getComputedStyle(column);
      if (px > bar) column.style.paddingRight = `calc(${paddingRight} + ${px - bar}px)`;
    }, scrollbar);
    const [tidy, columns, rows, line] = (await Promise.all(
      [button(page), horizontal(page), vertical(page), page.getByTestId('align-row')].map((part) =>
        part.boundingBox(),
      ),
    )) as { x: number; y: number; width: number; height: number }[];
    const name = `${scrollbar} px`;
    const bottoms = [tidy!, columns!, rows!].map(({ y, height }) => y + height);
    expect(Math.max(...bottoms) - Math.min(...bottoms), name).toBeLessThan(4);
    expect(tidy!.x, name).toBe(line!.x);
    expect(tidy!.y, name).toBeGreaterThanOrEqual(line!.y + line!.height);
    expect([tidy!.width, tidy!.height], name).toEqual([26, 26]);
    expect(columns!.x, name).toBeGreaterThanOrEqual(tidy!.x + 26);
    expect(rows!.x, name).toBeGreaterThanOrEqual(columns!.x + columns!.width);
    for (const { width } of [columns!, rows!]) expect(width, name).toBeGreaterThanOrEqual(72);
    const inner = await right.evaluate((column) => {
      const { left } = column.getBoundingClientRect();
      const { paddingRight, borderLeftWidth } = getComputedStyle(column);
      return left + parseFloat(borderLeftWidth) + column.clientWidth - parseFloat(paddingRight);
    });
    expect(rows!.x + rows!.width, name).toBeLessThanOrEqual(inner + 0.5);
    if (SHOTS !== undefined) {
      const file = `line-${scrollbar}-${test.info().project.name}.png`;
      await page.getByTestId('property-panel').screenshot({ path: path.join(SHOTS, file) });
    }
  }
  expect(await focused(page)).not.toBe('tidy-up');
  expect(errors).toEqual([]);
});
