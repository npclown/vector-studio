import path from 'node:path';
import type { Color, Command } from '@vector-studio/editor-core';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  at,
  BLUE,
  field,
  focused,
  ok,
  open,
  pickerOf,
  RED,
  snapshot,
  steps,
  type Hook,
} from '../v149-colour-picker/studio.js';

// V-153 contract (docs/plans/viz-v153-selection-colours-contract.md), V153-A07 and A08: the section
// "Selection colours" in the studio with real input. Runs in playwright.v153-selection-colours.config.ts.

const SHOTS = process.env.V153_SHOTS;
const BLACK: Color = { r: 0, g: 0, b: 0, a: 1 };
const GREEN: Color = { r: 0, g: 1, b: 0, a: 1 };
const SIZE = 40;

const section = (page: Page) => page.getByTestId('selection-colours');
const rows = (page: Page) => section(page).getByRole('group');
const hexField = (page: Page, n: number) => page.getByTestId(`selection-colour-${n}`);
const alphaField = (page: Page, n: number) => page.getByTestId(`selection-colour-${n}-alpha`);
const picker = (page: Page, n: number) => pickerOf(page, `selection-colour-${n}-picker`);
const anyPicker = (page: Page) => page.getByRole('dialog', { name: /^Colour picker: / });
/** The hex texts of the rows that show. */
const hexes = (page: Page) =>
  section(page)
    .locator('input[aria-label^="Colour "]')
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));

/** The place of the rectangle `index`, six to a line. */
const place = (index: number) => ({
  x: 40 + (index % 6) * 60,
  y: 40 + Math.floor(index / 6) * 60,
  width: SIZE,
  height: SIZE,
});

/** A rectangle of each colour, all selected. */
async function rectangles(page: Page, colours: readonly Color[], parent?: string) {
  const ids: string[] = [];
  for (const [index, fill] of colours.entries()) {
    const frame = place(index);
    const more = parent === undefined ? {} : { parent };
    const [id] = await ok(page, { type: 'createRectangle', frame, ...more });
    await ok(page, { type: 'setStyle', ids: [id!], style: { fill } });
    ids.push(id!);
  }
  await ok(page, { type: 'setSelection', ids });
  return ids;
}

/** The colour of the top fill of each layer, as `#rrggbb` and its alpha. */
async function fills(page: Page, ids: readonly string[]) {
  const { nodes } = JSON.parse((await snapshot(page)).document) as {
    nodes: Record<string, { fills: { paint: Color }[] }>;
  };
  return ids.map((id) => {
    const { r, g, b, a } = nodes[id]!.fills.at(-1)!.paint;
    const hex = [r, g, b].map((value) =>
      Math.round(value * 255)
        .toString(16)
        .padStart(2, '0'),
    );
    return `#${hex.join('')} ${a}`;
  });
}

/** Records the panel's `replaceColor` commands; the result reads and empties the list. */
async function recorded(page: Page): Promise<() => Promise<readonly Command[]>> {
  await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const execute = editor.execute.bind(editor);
    const list: Command[] = [];
    (window as unknown as { sent: Command[] }).sent = list;
    Object.defineProperty(editor, 'execute', {
      configurable: true,
      value: (command: Command) => {
        if (command.type === 'replaceColor') list.push(command);
        return execute(command);
      },
    });
  });
  return () => page.evaluate(() => (window as unknown as { sent: Command[] }).sent.splice(0));
}

/** Presses `part` at the fractions `from` and moves to `to` without a release. */
async function hold(
  page: Page,
  part: Locator,
  from: readonly [number, number],
  to: readonly [number, number],
) {
  // Both before the press, which can move the row and so rename the part.
  const [start, end] = [await at(part, ...from), await at(part, ...to)];
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move(...end, { steps: 4 });
}
const move = async (page: Page, part: Locator, x: number, y: number) =>
  page.mouse.move(...(await at(part, x, y)), { steps: 4 });

test('V153-A07 every edit sends one command and is one step', async ({ page }) => {
  const errors = await open(page);
  const ids = await rectangles(page, [RED, BLUE, RED]);
  const sent = await recorded(page);
  const start = await steps(page);
  const command = (from: Color, to: Color) => [{ type: 'replaceColor', ids, from, to }];
  await expect(rows(page)).toHaveCount(2);

  await hexField(page, 1).fill('00ff00');
  await hexField(page, 1).press('Enter');
  expect(await sent()).toEqual(command(RED, GREEN));
  expect(await fills(page, ids)).toEqual(['#00ff00 1', '#0000ff 1', '#00ff00 1']);

  await alphaField(page, 1).fill('100/2');
  await alphaField(page, 1).press('Enter');
  expect(await sent()).toEqual(command(GREEN, { ...GREEN, a: 0.5 }));
  await expect(alphaField(page, 1)).toHaveValue('50');
  await alphaField(page, 1).press('Shift+ArrowUp');
  expect(await sent()).toEqual(command({ ...GREEN, a: 0.5 }, { ...GREEN, a: 0.6 }));
  await alphaField(page, 1).fill('33.33333');
  await alphaField(page, 1).press('Enter');
  expect(await sent()).toEqual(command({ ...GREEN, a: 0.6 }, { ...GREEN, a: 0.3333 }));
  expect(await steps(page)).toBe(start + 4);

  const { well, dialog, swatch } = picker(page, 1);
  await well.click();
  await expect(dialog).toBeVisible();
  // The lists of styles and variables do not show (V153-Q5).
  await ok(page, { type: 'createColorStyle', name: 'Brand', paint: RED });
  await expect(dialog.getByText('On this page')).toBeVisible();
  await expect(dialog.getByText('Colour styles')).toHaveCount(0);
  await swatch('#000000').click();
  expect(await sent()).toEqual(command({ ...GREEN, a: 0.3333 }, { ...BLACK, a: 0.3333 }));
  // "On this page" gives the alpha too; blue is of another row, so the two are one.
  await dialog.getByRole('button', { name: '#0000ff', exact: true }).first().click();
  expect(await sent()).toEqual(command({ ...BLACK, a: 0.3333 }, BLUE));
  await expect(rows(page)).toHaveCount(1);
  await expect(dialog).toBeVisible();
  expect(await fills(page, ids)).toEqual(['#0000ff 1', '#0000ff 1', '#0000ff 1']);
  // The style's own step is one of them.
  expect(await steps(page)).toBe(start + 7);
  expect((await snapshot(page)).selection).toEqual(ids);
  expect(errors).toEqual([]);
});

test('V153-A07 a drag of the name "Alpha" past another row changes its own row', async ({
  page,
}) => {
  const errors = await open(page);
  const faint = (a: number) => ({ ...RED, a });
  const ids = await rectangles(page, [faint(0.5), faint(0.52), faint(0.5)]);
  const before = await snapshot(page);
  // The second row, whose number goes when it reaches the first one's alpha.
  const name = section(page).getByText('Alpha').nth(1);
  const box = (await name.boundingBox())!;
  const [x, y] = [box.x + 8, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 5, y);
  await expect(rows(page)).toHaveCount(1);
  await page.mouse.move(x - 13, y);
  await expect(rows(page)).toHaveCount(2);
  expect(await fills(page, ids)).toEqual(['#ff0000 0.5', '#ff0000 0.42', '#ff0000 0.5']);
  expect(await steps(page)).toBe(before.steps);
  await page.mouse.up();
  expect(await fills(page, ids)).toEqual(['#ff0000 0.5', '#ff0000 0.42', '#ff0000 0.5']);
  expect(await steps(page)).toBe(before.steps + 1);
  await ok(page, { type: 'undo' });
  expect((await snapshot(page)).document).toBe(before.document);
  expect(errors).toEqual([]);
});

test('V153-A07 a refusal and a refused text go with the selection', async ({ page }) => {
  await open(page);
  const ids = await rectangles(page, [RED, BLUE, GREEN]);
  const refusal = page.getByTestId('property-refusal');
  await hexField(page, 1).fill('nonsense');
  await hexField(page, 1).press('Enter');
  await expect(hexField(page, 1)).toHaveAttribute('aria-invalid', 'true');
  await expect(refusal).toHaveCount(0);
  await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const execute = editor.execute.bind(editor);
    Object.defineProperty(editor, 'execute', {
      configurable: true,
      value: (command: Command) =>
        command.type === 'replaceColor'
          ? { ok: false, code: 'editor.refused', path: '/to' }
          : execute(command),
    });
  });
  await alphaField(page, 1).fill('40');
  await alphaField(page, 1).press('Enter');
  await expect(refusal).toHaveText('editor.refused /to');
  await expect(alphaField(page, 1)).toHaveAttribute('aria-invalid', 'true');
  await ok(page, { type: 'setSelection', ids: ids.slice(0, 2) });
  await expect(refusal).toHaveCount(0);
  await expect(hexField(page, 1)).toHaveValue('#ff0000');
  await expect(alphaField(page, 1)).toHaveValue('100');
  await expect(alphaField(page, 1)).toHaveAttribute('aria-invalid', 'false');
});

/** Seven colours, of which none is black or white. */
const SEVEN = Array.from({ length: 7 }, (_, index) => ({ ...RED, g: (index * 30) / 255 }));

test('V153-A07 the button shows all rows, and another selection six again', async ({ page }) => {
  const errors = await open(page);
  const ids = await rectangles(page, SEVEN);
  const all = page.getByTestId('selection-colours-all');
  await expect(rows(page)).toHaveCount(6);
  await expect(all).toHaveText('Show all 7 colours');
  await expect(all).toHaveAttribute('aria-expanded', 'false');
  await all.click();
  await expect(rows(page)).toHaveCount(7);
  await expect(all).toHaveText('Show fewer');
  await expect(all).toHaveAttribute('aria-expanded', 'true');
  // A write keeps it open; another selection does not.
  await alphaField(page, 7).fill('50');
  await alphaField(page, 7).press('Enter');
  await expect(rows(page)).toHaveCount(7);
  await ok(page, { type: 'setSelection', ids: ids.slice(0, 2) });
  await ok(page, { type: 'setSelection', ids });
  await expect(rows(page)).toHaveCount(6);
  expect(errors).toEqual([]);
});

test('V153-A08 an open picker keeps its row, also past the sixth', async ({ page }) => {
  const errors = await open(page);
  await rectangles(page, SEVEN);
  // Rows 1 and 2 are one, so the seventh colour is the sixth row.
  await hexField(page, 2).fill('#ff0000');
  await hexField(page, 2).press('Enter');
  await expect(rows(page)).toHaveCount(6);
  await expect(page.getByTestId('selection-colours-all')).toHaveCount(0);
  await picker(page, 6).well.click();
  await expect(picker(page, 6).hex).toHaveValue('#ffb400');
  await page.keyboard.press('Control+z');
  await expect(rows(page)).toHaveCount(7);
  await expect(picker(page, 7).dialog).toBeVisible();
  await expect(picker(page, 7).hex).toHaveValue('#ffb400');
  await expect(hexField(page, 7)).toHaveValue('#ffb400');
  await page.keyboard.press('Escape');
  await expect(anyPicker(page)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(6);
  // The seventh row went with its picker; the button that shows it has the focus.
  await expect(page.getByTestId('selection-colours-all')).toBeFocused();
  expect(errors).toEqual([]);
});

/** The colours of the canvas in the middle of the rectangles at these indexes. */
async function pixels(page: Page, indexes: readonly number[]) {
  const box = (await page.locator('.vs-canvas canvas').boundingBox())!;
  const png = (await page.screenshot({ clip: box })).toString('base64');
  const points = indexes.map((index) => {
    const { x, y } = place(index);
    return [x + SIZE / 2, y + SIZE / 2] as const;
  });
  return page.evaluate(
    async ([data, list]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      context.drawImage(image, 0, 0);
      return list.map(([x, y]) =>
        [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]
          .map((value) => (value > 215 ? 'f' : value < 40 ? '0' : '-'))
          .join(''),
      );
    },
    [png, points] as const,
  );
}

/** A frame without a fill: six rectangles, red and blue by turns, and a green text. */
async function scene(page: Page) {
  const frame = { x: 0, y: 0, width: 420, height: 200 };
  const [parent] = await ok(page, { type: 'createFrame', frame });
  await ok(page, { type: 'setStyle', ids: [parent!], style: { fill: null } });
  const ids = await rectangles(page, [RED, BLUE, RED, BLUE, RED, BLUE], parent);
  await ok(page, {
    type: 'createText',
    frame: { x: 40, y: 120, width: 200, height: 40 },
    runs: [{ text: 'abc', family: 'Arial', size: 24, color: GREEN }],
    parent: parent!,
  });
  await ok(page, { type: 'setSelection', ids: [parent!] });
  return ids;
}

test('V153-A08 the canvas follows a drag in the picker', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await open(page);
  const ids = await scene(page);
  await expect(rows(page)).toHaveCount(3);
  expect(await hexes(page)).toEqual(['#ff0000', '#0000ff', '#00ff00']);
  await expect
    .poll(() => pixels(page, [0, 2, 1]), { timeout: 45_000 })
    .toEqual(['f00', 'f00', '00f']);
  const { well, dialog, area } = picker(page, 1);
  await well.click();
  const before = await snapshot(page);
  // White is at the top left.
  await hold(page, area, [0.9, 0.1], [0, 0]);
  await expect
    .poll(() => pixels(page, [0, 2, 1]), { timeout: 45_000 })
    .toEqual(['fff', 'fff', '00f']);
  expect(await steps(page)).toBe(before.steps);
  await page.keyboard.press('Escape');
  await expect
    .poll(() => pixels(page, [0, 2, 1]), { timeout: 45_000 })
    .toEqual(['f00', 'f00', '00f']);
  await page.mouse.up();
  expect(await snapshot(page)).toEqual(before);
  await expect(dialog).toBeVisible();

  await hold(page, area, [0.9, 0.1], [0, 0]);
  await page.mouse.up();
  expect(await steps(page)).toBe(before.steps + 1);
  await expect(dialog).toBeVisible();
  const white = '#ffffff 1';
  const blue = '#0000ff 1';
  expect(await fills(page, ids)).toEqual([white, blue, white, blue, white, blue]);
  await page.keyboard.press('Control+z');
  expect((await snapshot(page)).document).toBe(before.document);
  await expect(dialog).toBeVisible();
  await expect
    .poll(() => pixels(page, [0, 2, 1]), { timeout: 45_000 })
    .toEqual(['f00', 'f00', '00f']);
  expect(errors).toEqual([]);
});

test('V153-A08 two rows of one colour move together, and undo parts them', async ({ page }) => {
  const errors = await open(page);
  const ids = await scene(page);
  await hexField(page, 1).fill('#0000ff');
  await hexField(page, 1).press('Enter');
  await expect(rows(page)).toHaveCount(2);
  const joined = await snapshot(page);
  const { well, area } = picker(page, 1);
  await well.click();
  await hold(page, area, [0.5, 0.5], [0, 0]);
  await page.mouse.up();
  expect(new Set(await fills(page, ids))).toEqual(new Set(['#ffffff 1']));
  await page.keyboard.press('Control+z');
  expect((await snapshot(page)).document).toBe(joined.document);
  await page.keyboard.press('Control+z');
  await expect(rows(page)).toHaveCount(3);
  // The picker is on the first row, and the next write changes its three rectangles only.
  await expect(picker(page, 1).dialog).toBeVisible();
  await expect(picker(page, 1).hex).toHaveValue('#ff0000');
  await picker(page, 1).swatch('#000000').click();
  const [black, blue] = ['#000000 1', '#0000ff 1'];
  expect(await fills(page, ids)).toEqual([black, blue, black, blue, black, blue]);
  expect(errors).toEqual([]);
});

test('V153-A08 a drag through another row stays with its own places', async ({ page }) => {
  const errors = await open(page);
  // The bottom of the area is black, so a drag reaches the other row exactly. The dragged row is
  // once before the other and once after it.
  for (const [n, colours] of [
    [1, [RED, BLACK, RED]],
    [2, [BLACK, RED, BLACK]],
  ] as const) {
    const ids = await rectangles(page, colours);
    const before = await snapshot(page);
    const { well } = picker(page, n);
    await well.click();
    const area = page.locator('[data-testid$="-dialog-area"]');
    await hold(page, area, [0.9, 0.1], [0.5, 1]);
    await expect(rows(page)).toHaveCount(1);
    await expect(picker(page, 1).dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await snapshot(page)).toEqual(before);
    await expect(picker(page, n).dialog).toBeVisible();
    await expect(picker(page, n).hex).toHaveValue('#ff0000');

    await hold(page, area, [0.9, 0.1], [0.5, 1]);
    await expect(rows(page)).toHaveCount(1);
    await move(page, area, 0, 0);
    await expect(rows(page)).toHaveCount(2);
    await page.mouse.up();
    expect(await fills(page, ids)).toEqual(
      colours.map(({ r }) => (r === 1 ? '#ffffff 1' : '#000000 1')),
    );
    expect(await steps(page)).toBe(before.steps + 1);
    await page.keyboard.press('Control+z');
    expect((await snapshot(page)).document).toBe(before.document);

    // A release on the other row's colour joins them, and the picker stays with its place.
    await hold(page, area, [0.9, 0.1], [0.5, 1]);
    await page.mouse.up();
    await expect(rows(page)).toHaveCount(1);
    await expect(picker(page, 1).dialog).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(picker(page, n).dialog).toBeVisible();
    await expect(picker(page, n).hex).toHaveValue('#ff0000');
    await picker(page, n).swatch('#ffffff').click();
    expect(await fills(page, ids)).toEqual(
      colours.map(({ r }) => (r === 1 ? '#ffffff 1' : '#000000 1')),
    );
    await page.keyboard.press('Escape');
    await expect(anyPicker(page)).toHaveCount(0);
    expect(await focused(page)).toBe(`selection-colour-${n}-picker`);
    await ok(page, { type: 'deleteNodes', ids });
  }
  expect(errors).toEqual([]);
});

for (const typed of ['hex', 'hex of the other row', 'alpha'] as const) {
  test(`V153-A08 a drag right after a typed ${typed} starts from it`, async ({ page }) => {
    const errors = await open(page);
    for (const part of ['area', 'alphaBar'] as const) {
      const ids = await rectangles(page, [RED, BLUE, RED]);
      const start = await steps(page);
      const parts = picker(page, 1);
      await parts.well.click();
      // Not entered: the press in the picker writes it.
      if (typed === 'alpha') await parts.alpha.fill('50');
      else await parts.hex.fill(typed === 'hex' ? '#00ff00' : '#0000ff');
      await hold(page, parts[part], [0.9, 0.5], part === 'area' ? [0, 0] : [0.25, 0.5]);
      await page.mouse.up();
      const base = { hex: '#00ff00', 'hex of the other row': '#0000ff', alpha: '#ff0000' }[typed];
      const alpha = typed === 'alpha' ? 0.5 : 1;
      const wanted = part === 'area' ? `#ffffff ${alpha}` : `${base} 0.25`;
      // Once joined, the two rows are changed together.
      const other = typed === 'hex of the other row' ? wanted : '#0000ff 1';
      expect(await fills(page, ids), part).toEqual([wanted, other, wanted]);
      expect(await steps(page), part).toBe(start + 2);
      await expect(parts.hex).toHaveValue(wanted.slice(0, 7));
      await page.keyboard.press('Escape');
      await ok(page, { type: 'deleteNodes', ids });
    }
    expect(errors).toEqual([]);
  });
}

test('V153-A08 a drag right after a typed hex, on a bound row that moves', async ({ page }) => {
  const errors = await open(page);
  const ids = await rectangles(page, [BLUE, GREEN, RED]);
  const [style] = await ok(page, { type: 'createColorStyle', name: 'Brand', paint: RED });
  const ref = { style: style! };
  await ok(page, { type: 'bindProperty', ids: ids.slice(2), key: 'fill', ref });
  await expect(page.getByTestId('selection-colour-3-binding')).toHaveText('Brand');
  const start = await steps(page);
  await picker(page, 3).well.click();
  // The press writes the first row's colour: the row is plain and joins it.
  await picker(page, 3).hex.fill('#0000ff');
  await hold(page, picker(page, 3).area, [0.9, 0.5], [0, 0]);
  await page.mouse.up();
  expect(await fills(page, ids)).toEqual(['#ffffff 1', '#00ff00 1', '#ffffff 1']);
  expect(await steps(page)).toBe(start + 2);
  await expect(picker(page, 1).dialog).toBeVisible();
  expect(errors).toEqual([]);
});

test('V153-A08 an alpha drag past a stored alpha of many decimals goes on', async ({ page }) => {
  const errors = await open(page);
  const ids = await rectangles(page, [{ ...RED, a: 0.500004 }, RED]);
  const before = await snapshot(page);
  await picker(page, 2).well.click();
  const bar = page.locator('[data-testid$="-dialog-alpha"]');
  const box = (await bar.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.9, y);
  await page.mouse.down();
  // The middle gives 0.5, the first row's alpha to four decimals.
  await page.mouse.move(box.x + box.width / 2, y);
  await expect(rows(page)).toHaveCount(1);
  await expect(picker(page, 1).dialog).toBeVisible();
  await page.mouse.move(box.x + box.width / 4, y);
  await expect(rows(page)).toHaveCount(2);
  await page.mouse.up();
  expect(await fills(page, ids)).toEqual(['#ff0000 0.500004', '#ff0000 0.25']);
  expect(await steps(page)).toBe(before.steps + 1);
  expect(errors).toEqual([]);
});

test('V153-A08 a field that joins another row hands the focus to it', async ({ page }) => {
  const errors = await open(page);
  await rectangles(page, [RED, BLUE, GREEN, BLACK]);
  await hexField(page, 3).fill('#ff0000');
  await hexField(page, 3).press('Enter');
  await expect(rows(page)).toHaveCount(3);
  expect(await hexes(page)).toEqual(['#ff0000', '#0000ff', '#000000']);
  await expect(hexField(page, 1)).toBeFocused();
  await ok(page, { type: 'undo' });
  await expect(rows(page)).toHaveCount(4);

  // Tab writes and goes to the alpha, which is then the first row's.
  await hexField(page, 3).fill('#ff0000');
  await hexField(page, 3).press('Tab');
  await expect(rows(page)).toHaveCount(3);
  await expect(alphaField(page, 1)).toBeFocused();
  // Out of the section the focus stays where it goes.
  await hexField(page, 2).fill('#ff0000');
  await field(page, 'X').click();
  await expect(rows(page)).toHaveCount(2);
  await expect(field(page, 'X')).toBeFocused();
  expect(errors).toEqual([]);
});

test('V153-A08 a row of a variable is recoloured and detached', async ({ page }) => {
  const errors = await open(page);
  const [variable] = await ok(page, {
    type: 'createVariable',
    name: 'A rather long name of a colour variable',
    kind: 'color',
    value: RED,
  });
  const ids = await rectangles(page, [RED, RED, RED]);
  const bound = ids.slice(0, 2);
  await ok(page, { type: 'bindProperty', ids: bound, key: 'fill', ref: { variable: variable! } });
  await expect(rows(page)).toHaveCount(2);
  const chip = page.getByTestId('selection-colour-1-binding');
  await expect(chip).toHaveText('A rather long name of a colour variable');
  await expect(hexField(page, 1)).toHaveCount(0);
  if (SHOTS !== undefined) {
    const file = `bound-${test.info().project.name}.png`;
    await section(page).screenshot({ path: path.join(SHOTS, file) });
  }
  const before = await snapshot(page);
  const { well, alphaBar } = picker(page, 1);
  await well.click();
  // An alpha alone takes the channels of the press through the whole drag.
  await hold(page, alphaBar, [0.9, 0.5], [0.5, 0.5]);
  await expect(chip).toHaveCount(0);
  await move(page, alphaBar, 0.25, 0.5);
  await page.mouse.up();
  await expect(picker(page, 1).dialog).toBeVisible();
  expect(await fills(page, ids)).toEqual(['#ff0000 0.25', '#ff0000 0.25', '#ff0000 1']);
  expect(await steps(page)).toBe(before.steps + 1);
  await page.keyboard.press('Escape');
  await ok(page, { type: 'setSelection', ids: [ids[0]!] });
  await expect(page.getByTestId('fill-binding')).toHaveCount(0);
  await expect(field(page, 'Fill colour')).toHaveValue('#ff0000');
  await ok(page, { type: 'undo' });
  expect((await snapshot(page)).document).toBe(before.document);
  await expect(page.getByTestId('fill-binding')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('V153-A07 another selection closes the picker', async ({ page }) => {
  await open(page);
  const ids = await rectangles(page, [RED, BLUE, GREEN]);
  await picker(page, 1).well.click();
  await expect(anyPicker(page)).toBeVisible();
  await ok(page, { type: 'setSelection', ids: ids.slice(0, 2) });
  await expect(anyPicker(page)).toHaveCount(0);
});

test('V153-A08 a row is one line', async ({ page }) => {
  const errors = await open(page);
  await rectangles(page, [{ ...RED, a: 0.1235 }, ...SEVEN]);
  const right = page.locator('.vs-right');
  for (const scrollbar of [0, 16]) {
    // A scrollbar that takes its own width, as V-149's check has it.
    await right.evaluate((column: HTMLElement, px) => {
      const bar = column.offsetWidth - column.clientWidth;
      const { paddingRight } = getComputedStyle(column);
      if (px > bar) column.style.paddingRight = `calc(${paddingRight} + ${px - bar}px)`;
    }, scrollbar);
    const boxes = await Promise.all(
      [picker(page, 1).well, hexField(page, 1), alphaField(page, 1)].map(
        async (part) => (await part.boundingBox())!,
      ),
    );
    const bottoms = boxes.map(({ y, height }) => y + height);
    expect(Math.max(...bottoms) - Math.min(...bottoms), `${scrollbar} px`).toBeLessThan(4);
    for (const input of [hexField(page, 1), alphaField(page, 1)]) {
      const cut = await input.evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(cut, `${scrollbar} px`).toBeLessThanOrEqual(0);
    }
    if (SHOTS !== undefined) {
      const file = `section-${scrollbar}-${test.info().project.name}.png`;
      await section(page).scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, file) });
    }
  }
  expect(errors).toEqual([]);
});
