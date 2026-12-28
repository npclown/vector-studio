import path from 'node:path';
import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Locator, type Page } from '@playwright/test';

// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md), U1: the editor's own colour picker in
// the studio (V149-A02, A03, A05, A09 to A11 without alpha and live drags). Runs in
// playwright.v149-colour-picker.config.ts.

type Hook = Readonly<{ editor: Editor }>;

const SHOTS = process.env.V149_SHOTS;
const BOX = { x: 40, y: 40, width: 120, height: 80 };
const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };

async function open(page: Page, query = '?test=1&layout=studio') {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/${query}`);
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.locator('canvas[data-text-edit-focus]')).toBeVisible();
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

/** A selected rectangle filled with `fill`. */
async function rectangle(page: Page, fill = RED): Promise<string> {
  const ids = await ok(page, { type: 'createRectangle', frame: BOX });
  await ok(page, { type: 'setStyle', ids, style: { fill } });
  await ok(page, { type: 'setSelection', ids });
  return ids[0]!;
}

const text = async (page: Page) => {
  const run = { family: 'Arial', size: 16, color: RED };
  const [id] = await ok(page, {
    type: 'createText',
    frame: BOX,
    runs: [{ ...run, text: 'abcdef' }],
  });
  return id!;
};

/** The top fill of layer `id` as `#rrggbb`, else its kind. */
const fillOf = (page: Page, id: string) =>
  page.evaluate((node) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { fills } = hook.editor.getSnapshot().document.nodes[node] as unknown as {
      fills: { paint: { r: number; g: number; b: number; kind?: string } }[];
    };
    const paint = fills.at(-1)!.paint;
    if (paint.kind !== undefined) return paint.kind;
    const byte = (value: number) =>
      Math.round(value * 255)
        .toString(16)
        .padStart(2, '0');
    return `#${byte(paint.r)}${byte(paint.g)}${byte(paint.b)}`;
  }, id);

const snapshot = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { history, selection, textEdit, document: content } = editor.getSnapshot();
    return {
      steps: history.undoDepth,
      selection: [...selection],
      textEdit: textEdit === null ? null : { anchor: textEdit.anchor, focus: textEdit.focus },
      document: JSON.stringify(content),
    };
  });
const steps = async (page: Page) => (await snapshot(page)).steps;

/** What has focus: a test ID, else a tag name. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement as HTMLElement;
    return (
      active.dataset.testid ?? active.getAttribute('aria-label') ?? active.tagName.toLowerCase()
    );
  });

const field = (within: Page | Locator, name: string) =>
  within.getByRole('textbox', { name, exact: true });

/** The well `testId`, its picker and the picker's parts. */
function pickerOf(page: Page, testId: string) {
  const dialog = page.getByTestId(`${testId}-dialog`);
  return {
    well: page.getByTestId(testId),
    dialog,
    area: page.getByTestId(`${testId}-dialog-area`),
    hue: page.getByTestId(`${testId}-dialog-hue`),
    hex: field(dialog, 'Hex'),
    swatch: (hex: string) => page.getByTestId(`${testId}-dialog-swatch-${hex.slice(1)}`),
  };
}

/** The point of `part` at the fractions `x` and `y`. */
async function at(part: Locator, x: number, y: number): Promise<[number, number]> {
  const box = (await part.boundingBox())!;
  return [box.x + x * box.width, box.y + y * box.height];
}

/** Waits for the picker's place after its height changed: level with its well or 8 px from the edge. */
const inside = (page: Page, dialog: Locator) =>
  expect
    .poll(async () => {
      const { y, height } = (await dialog.boundingBox())!;
      const well = (await page.getByTestId('fill-colour-picker').boundingBox())!;
      const top = Math.max(8, Math.min(well.y, page.viewportSize()!.height - 8 - height));
      return Math.abs(Math.round(y - top));
    })
    .toBe(0);

test('V149-A02 every well opens its picker, one at a time, and a second press closes it', async ({
  page,
}) => {
  const errors = await open(page);
  const check = async (testId: string, name: string) => {
    const { well, dialog, area, hue, hex } = pickerOf(page, testId);
    await well.scrollIntoViewIfNeeded();
    await well.click();
    await expect(dialog, testId).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(dialog).toHaveAccessibleName(`Colour picker: ${name}`);
    await expect(well).toHaveAttribute('aria-expanded', 'true');
    await expect(area).toBeFocused();
    await expect(hue).toBeVisible();
    await expect(hex).toBeVisible();
    await expect(dialog.getByRole('group', { name: 'Palette' }).getByRole('button')).toHaveCount(
      12,
    );
    expect((await dialog.boundingBox())!.width).toBe(240);
    expect((await dialog.boundingBox())!.height).toBeLessThanOrEqual(420);
    return { well, dialog };
  };

  await ok(page, { type: 'createColorStyle', name: 'Brand', paint: RED });
  const [variable] = await ok(page, {
    type: 'createVariable',
    name: 'Accent',
    kind: 'color',
    value: BLUE,
  });
  const mode = await page.evaluate((id) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { variables } = editor.getSnapshot().document;
    return Object.keys(variables!.items.find((item) => item.id === id)!.values)[0]!;
  }, variable!);
  await check('canvas-background-picker', 'Canvas background');
  await check('canvas-grid-colour-picker', 'Canvas grid colour');
  // Two panels: a press on a well of one closes the picker of the other.
  await check('style-1-colour', 'Style 1 colour');
  await check(`variable-1-value-${mode}`, 'Variable 1 mode 1 value');

  const id = await rectangle(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await ok(page, { type: 'setStyle', ids: [id], style: { stroke: { color: BLUE, width: 2 } } });
  await ok(page, { type: 'addFill', ids: [id] });
  await ok(page, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
  await check('fill-colour-picker', 'Fill colour');
  await check('fill-2-colour-picker', 'Fill 2 colour');
  await check('stroke-colour-picker', 'Stroke colour');
  const effect = await check('effect-0-colour-picker', 'Effect 1 colour');
  await effect.well.click();
  await expect(effect.dialog).toHaveCount(0);
  await expect(effect.well).toHaveAttribute('aria-expanded', 'false');

  await ok(page, { type: 'setSelection', ids: [await text(page)] });
  await check('text-colour-picker', 'Text colour');
  const [frame] = await ok(page, { type: 'createFrame', frame: { ...BOX, x: 300 } });
  await ok(page, { type: 'setSelection', ids: [frame!] });
  await page.getByTestId('layout-grid-add-grid').click();
  await check('layout-grid-0-colour-picker', 'Layout grid 1 colour');

  const [symbol] = await ok(page, { type: 'createSymbol', ids: [id] });
  const instance = await ok(page, { type: 'createInstance', symbol: symbol! });
  await ok(page, { type: 'setSelection', ids: instance });
  await page.getByTestId(`instance-layer-${id}`).click();
  await check('layer-stroke-picker', 'Layer stroke colour');
  expect(errors).toEqual([]);
});

test('V149-A02 the picker follows its target: a new value shows, another target closes it', async ({
  page,
}) => {
  await open(page);
  const id = await rectangle(page);
  const other = await rectangle(page, BLUE);
  await ok(page, { type: 'setSelection', ids: [id] });
  const { well, dialog, hex } = pickerOf(page, 'fill-colour-picker');
  await well.click();
  await expect(hex).toHaveValue('#ff0000');
  // Opening and closing write nothing.
  const before = await snapshot(page);
  await well.click();
  await expect(dialog).toHaveCount(0);
  expect(await snapshot(page)).toEqual(before);

  await well.click();
  await ok(page, { type: 'setStyle', ids: [id], style: { fill: BLUE } });
  await expect(hex).toHaveValue('#0000ff');
  await ok(page, { type: 'undo' });
  await expect(hex).toHaveValue('#ff0000');
  await ok(page, { type: 'setSelection', ids: [other] });
  await expect(dialog).toHaveCount(0);
  // It stays closed when the first target comes back.
  await ok(page, { type: 'setSelection', ids: [id] });
  await expect(well).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog).toHaveCount(0);

  // Another fill index: a fill more puts another fill on top.
  await well.click();
  await expect(dialog).toBeVisible();
  await ok(page, { type: 'addFill', ids: [id] });
  await expect(dialog).toHaveCount(0);
  // The well goes with the fill.
  await well.click();
  await expect(dialog).toBeVisible();
  await ok(page, { type: 'setStyle', ids: [id], style: { fill: null } });
  await expect(dialog).toHaveCount(0);
});

test('a drag shows in the picker and writes one step on release', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const { well, area, hue, hex } = pickerOf(page, 'fill-colour-picker');
  await well.click();
  const start = await steps(page);
  await page.mouse.move(...(await at(area, 0.9, 0.1)));
  await page.mouse.down();
  await page.mouse.move(...(await at(area, 0.5, 0.5)), { steps: 5 });
  await expect(hex).toHaveValue('#804040');
  expect(await fillOf(page, id)).toBe('#ff0000');
  // Outside the area it stays at the edge.
  await page.mouse.move(...(await at(area, 1.4, -0.3)), { steps: 3 });
  await expect(hex).toHaveValue('#ff0000');
  await page.mouse.move(...(await at(area, 0.5, 0.5)), { steps: 3 });
  await page.mouse.up();
  await expect.poll(() => fillOf(page, id)).toBe('#804040');
  expect(await steps(page)).toBe(start + 1);

  // A press without a move writes the pressed point.
  await page.mouse.click(...(await at(hue, 1 / 3, 0.5)));
  await expect.poll(() => fillOf(page, id)).toMatch(/^#4[01]804[01]$/u);
  expect(await steps(page)).toBe(start + 2);

  // The hue stays through black and white.
  await page.mouse.click(...(await at(area, 0.5, 1.2)));
  expect(await fillOf(page, id)).toMatch(/^#4/u);
  const [x, y] = await at(area, 0.5, 0.5);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 200, { steps: 3 });
  await page.mouse.up();
  await expect.poll(() => fillOf(page, id)).toBe('#000000');
  await expect(hue).toHaveAttribute('aria-valuenow', '120');
  await page.mouse.move(...(await at(area, 0.5, 0.95)));
  await page.mouse.down();
  await page.mouse.move(...(await at(area, 1.5, -0.5)), { steps: 3 });
  await page.mouse.up();
  await expect.poll(() => fillOf(page, id)).toMatch(/^#0[0-2]ff0[0-2]$/u);

  // Escape puts the drag back, and the release writes nothing.
  const green = await snapshot(page);
  const shown = await hex.inputValue();
  await page.mouse.move(...(await at(area, 0.5, 0.5)));
  await page.mouse.down();
  await page.mouse.move(...(await at(area, 0.2, 0.2)), { steps: 3 });
  await expect(hex).not.toHaveValue(shown);
  await page.keyboard.press('Escape');
  await expect(hex).toHaveValue(shown);
  await page.mouse.move(...(await at(area, 0.3, 0.3)), { steps: 3 });
  await page.mouse.up();
  await expect(area).toBeVisible();
  await expect(hex).toHaveValue(shown);
  expect(await snapshot(page)).toEqual(green);
  // So does a cancelled pointer; a drag back to the start writes no step.
  await page.mouse.move(...(await at(area, 0.5, 0.5)));
  await page.mouse.down();
  await area.dispatchEvent('pointercancel', { pointerId: 1 });
  await page.mouse.up();
  await expect(hex).toHaveValue(shown);
  await page.mouse.move(...(await at(area, 0.5, 0.5)));
  await page.mouse.down();
  await page.mouse.move(...(await at(area, 1.5, -0.5)), { steps: 3 });
  await expect(hex).toHaveValue(shown);
  await page.mouse.up();
  expect(await snapshot(page)).toEqual(green);
});

test('V149-A03 the keyboard: arrows, held keys, Tab, Escape, undo and redo', async ({ page }) => {
  await open(page);
  const id = await rectangle(page, { r: 0, g: 0.5, b: 0.5, a: 1 });
  const { well, dialog, area, hue, hex, swatch } = pickerOf(page, 'fill-colour-picker');
  await well.focus();
  await page.keyboard.press('Enter');
  await expect(area).toBeFocused();
  await expect(area).toHaveAttribute('aria-valuetext', 'Saturation 100 %, brightness 50 %');
  const start = await steps(page);
  const says = (value: string) => expect(area).toHaveAttribute('aria-valuetext', value);
  await page.keyboard.press('ArrowLeft');
  await says('Saturation 99 %, brightness 50 %');
  await page.keyboard.press('Shift+ArrowUp');
  await says('Saturation 99 %, brightness 60 %');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('ArrowUp');
  await says('Saturation 100 %, brightness 51 %');
  expect(await steps(page)).toBe(start + 5);

  // A held key is one step, written when it comes up.
  const held = await fillOf(page, id);
  await page.keyboard.down('ArrowDown');
  await page.keyboard.down('ArrowDown');
  await page.keyboard.down('ArrowDown');
  await says('Saturation 100 %, brightness 48 %');
  expect(await fillOf(page, id)).toBe(held);
  await page.keyboard.up('ArrowDown');
  expect(await steps(page)).toBe(start + 6);
  expect(await fillOf(page, id)).not.toBe(held);

  // The first Escape gives up a held key only.
  await page.keyboard.down('ArrowDown');
  await page.keyboard.press('Escape');
  await page.keyboard.up('ArrowDown');
  await expect(dialog).toBeVisible();
  await says('Saturation 100 %, brightness 48 %');
  expect(await steps(page)).toBe(start + 6);

  // Tab goes through the picker and stays inside; the palette is one stop.
  await page.keyboard.press('Tab');
  await expect(hue).toBeFocused();
  await page.keyboard.press('End');
  await expect(hue).toHaveAttribute('aria-valuenow', '360');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(hue).toHaveAttribute('aria-valuenow', '350');
  await page.keyboard.press('Home');
  await expect(hue).toHaveAttribute('aria-valuenow', '0');
  expect(await steps(page)).toBe(start + 9);
  const visited: string[] = [];
  for (let i = 0; i < 12 && !(await area.evaluate((e) => e === document.activeElement)); i += 1) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((e) => e.contains(document.activeElement))).toBe(true);
    visited.push(await focused(page));
  }
  expect(visited.filter((name) => !name.endsWith('screen-pick'))).toEqual([
    'Colour model',
    'Hex',
    'fill-colour-picker-dialog-swatch-000000',
    'fill-colour-picker-dialog-area',
  ]);
  await page.keyboard.press('Shift+Tab');
  await expect(swatch('#000000')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(swatch('#ffffff')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(swatch('#ff24bd')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => fillOf(page, id)).toBe('#ff24bd');
  await expect(swatch('#ff24bd')).toHaveAttribute('aria-pressed', 'true');

  // The editor's undo and redo, outside a text field.
  await page.keyboard.press('Control+z');
  await expect(hex).not.toHaveValue('#ff24bd');
  await page.keyboard.press('Control+Shift+z');
  await expect(hex).toHaveValue('#ff24bd');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await expect(hex).toHaveValue('#ff24bd');
  // An undo ends a held key, which then writes nothing.
  await area.focus();
  const depth = await steps(page);
  await page.keyboard.down('ArrowDown');
  await page.keyboard.press('Control+z');
  await page.keyboard.up('ArrowDown');
  expect(await steps(page)).toBe(depth - 1);

  // A held key is written when its thumb loses focus.
  await page.keyboard.down('ArrowDown');
  await hue.focus();
  expect(await steps(page)).toBe(depth);
  await page.keyboard.up('ArrowDown');
  expect(await steps(page)).toBe(depth);

  // A press on an empty part keeps focus inside; Escape closes and focuses the well.
  const box = (await dialog.boundingBox())!;
  await page.mouse.click(box.x + 3, box.y + 3);
  await expect.poll(() => focused(page)).toBe('fill-colour-picker-dialog');
  // The undo and redo keys work from there too.
  const there = await hex.inputValue();
  await page.keyboard.press('Control+z');
  expect(await steps(page)).toBe(depth - 1);
  await expect(hex).not.toHaveValue(there);
  await page.keyboard.press('Control+Shift+z');
  expect(await steps(page)).toBe(depth);
  await expect(hex).toHaveValue(there);
  await page.keyboard.press('Shift+Tab');
  expect(await dialog.evaluate((e) => e.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(well).toBeFocused();
});

test('V149-A03 typed values, by Enter, by a press outside and dropped by Escape', async ({
  page,
}) => {
  await open(page);
  const id = await rectangle(page);
  const other = await rectangle(page, BLUE);
  await ok(page, { type: 'setSelection', ids: [id] });
  const { well, dialog, hex } = pickerOf(page, 'fill-colour-picker');
  await well.click();
  const start = await steps(page);
  await hex.fill('0a0');
  await hex.press('Enter');
  await expect(hex).toHaveValue('#00aa00');
  expect(await fillOf(page, id)).toBe('#00aa00');
  await hex.fill('#00aa0080');
  await hex.press('Enter');
  await expect(hex).toHaveAttribute('aria-invalid', 'true');
  await hex.fill('#00aa00');
  await hex.press('Enter');
  expect(await steps(page)).toBe(start + 1);

  const model = dialog.getByRole('combobox', { name: 'Colour model' });
  const type = async (name: string, value: string) => {
    await field(dialog, name).fill(value);
    await field(dialog, name).press('Enter');
  };
  await model.selectOption('rgb');
  await type('Red', '200+20');
  await expect.poll(() => fillOf(page, id)).toBe('#dcaa00');
  await type('Blue', '256');
  await expect(field(dialog, 'Blue')).toHaveAttribute('aria-invalid', 'true');
  await type('Blue', '12.5');
  await expect(field(dialog, 'Blue')).toHaveAttribute('aria-invalid', 'true');
  await type('Blue', '0');
  await field(dialog, 'Green').press('Shift+ArrowDown');
  await expect.poll(() => fillOf(page, id)).toBe('#dca000');

  await model.selectOption('hsb');
  await type('Hue', '240');
  await type('Saturation', '50');
  await type('Brightness', '100');
  await expect.poll(() => fillOf(page, id)).toBe('#8080ff');
  await type('Saturation', '0');
  await expect.poll(() => fillOf(page, id)).toBe('#ffffff');
  await expect(field(dialog, 'Hue')).toHaveValue('240');
  await type('Saturation', '100');
  await expect.poll(() => fillOf(page, id)).toBe('#0000ff');
  await model.selectOption('hsl');
  await type('Lightness', '25');
  await expect.poll(() => fillOf(page, id)).toBe('#000080');
  await expect(field(dialog, 'Saturation')).toHaveValue('100');

  // The model stays for the page's lifetime.
  await page.keyboard.press('Escape');
  await well.click();
  await expect(model).toHaveValue('hsl');
  await model.selectOption('hex');

  // Escape drops a typed text; a press outside writes it to the layer it was typed for.
  const kept = await steps(page);
  await hex.fill('#123456');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await steps(page)).toBe(kept);
  await well.click();
  await hex.fill('#123456');
  await page.getByTestId(`layer-name-${other}`).click();
  await expect(dialog).toHaveCount(0);
  expect((await snapshot(page)).selection).toEqual([other]);
  expect(await fillOf(page, id)).toBe('#123456');
  expect(await fillOf(page, other)).toBe('#0000ff');
  expect(await steps(page)).toBe(kept + 1);

  // A key held during a press outside is written too.
  await well.click();
  await page.keyboard.down('ArrowLeft');
  await page.getByTestId(`layer-name-${id}`).click();
  await page.keyboard.up('ArrowLeft');
  await expect(dialog).toHaveCount(0);
  expect(await fillOf(page, other)).toBe('#0303ff');
  expect(await steps(page)).toBe(kept + 2);
});

test('V149-A03 a press in the area or on the bar first writes a typed text', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const { well, dialog, area, hue, hex } = pickerOf(page, 'fill-colour-picker');
  await well.click();
  const model = dialog.getByRole('combobox', { name: 'Colour model' });
  const start = await steps(page);
  // The press does not change the typed field: the drag goes on from the typed hue.
  await model.selectOption('hsb');
  await field(dialog, 'Hue').fill('240');
  await inside(page, dialog);
  await page.mouse.move(...(await at(area, 0.9, 0.9)));
  await page.mouse.down();
  await expect.poll(() => fillOf(page, id)).toBe('#0000ff');
  await page.mouse.move(...(await at(area, 0.5, 0.5)), { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => fillOf(page, id)).toBe('#404080');
  await expect(field(dialog, 'Hue')).toHaveValue('240');
  expect(await steps(page)).toBe(start + 2);

  // The press changes the typed field: the bar turns the typed colour.
  await model.selectOption('hex');
  await hex.fill('#800000');
  await inside(page, dialog);
  await page.mouse.click(...(await at(hue, 1 / 3, 0.5)));
  await expect.poll(() => fillOf(page, id)).toMatch(/^#0[01]800[01]$/u);
  expect(await steps(page)).toBe(start + 4);
  await ok(page, { type: 'undo' });
  await expect.poll(() => fillOf(page, id)).toBe('#800000');

  // A refused text is dropped, and Escape in the drag goes back to the written colour.
  await hex.fill('red');
  await page.mouse.move(...(await at(area, 0.5, 0.5)));
  await page.mouse.down();
  await expect(hex).toHaveValue('#804040');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(hex).toHaveValue('#800000');
  await hex.fill('#008000');
  await page.mouse.down();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(hex).toHaveValue('#008000');
  expect(await fillOf(page, id)).toBe('#008000');
  // So is a key held on the bar written before a press in the area.
  await hue.focus();
  await page.keyboard.down('Home');
  await page.mouse.move(...(await at(area, 0.5, 0.5)));
  await page.mouse.down();
  // The key that is still down does not move the pressed thumb.
  await page.keyboard.down('Shift');
  await page.keyboard.down('ArrowLeft');
  await expect(hex).toHaveValue('#804040');
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.up('Shift');
  await page.keyboard.up('Home');
  await expect.poll(() => fillOf(page, id)).toBe('#800000');
  await page.mouse.up();
  await expect.poll(() => fillOf(page, id)).toBe('#804040');
});

test('V149-A03 only the pointer that pressed ends a drag, by its last button', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const { well, area, hue, hex } = pickerOf(page, 'fill-colour-picker');
  await well.click();
  const start = await steps(page);
  await page.mouse.move(...(await at(area, 0.5, 0.5)));
  await page.mouse.down();
  await expect(hex).toHaveValue('#804040');
  const [clientX, clientY] = await at(hue, 0.7, 0.5);
  await hue.dispatchEvent('pointerup', { pointerId: 7, clientX, clientY });
  await hue.dispatchEvent('pointercancel', { pointerId: 7 });
  await expect(hex).toHaveValue('#804040');
  expect(await steps(page)).toBe(start);
  await page.mouse.down({ button: 'right' });
  await page.mouse.up();
  await page.mouse.up({ button: 'right' });
  await expect.poll(() => fillOf(page, id)).toBe('#804040');
  expect(await steps(page)).toBe(start + 1);
  // A capture that is lost without a release gives the drag up.
  await page.mouse.move(...(await at(area, 0.2, 0.2)));
  await page.mouse.down();
  await expect(hex).not.toHaveValue('#804040');
  // The capture is set with the first event after the press.
  await page.mouse.move(...(await at(area, 0.25, 0.25)));
  await expect.poll(() => area.evaluate((e) => e.hasPointerCapture(1))).toBe(true);
  await area.evaluate((e) => e.releasePointerCapture(1));
  await page.mouse.move(...(await at(area, 0.3, 0.3)), { steps: 2 });
  await page.mouse.up();
  await expect(hex).toHaveValue('#804040');
  expect(await steps(page)).toBe(start + 1);
});

test('the Appearance aside keeps the browser input: one step on its change event', async ({
  page,
}) => {
  await page.goto('/?bench=1&test=1');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  const id = await rectangle(page);
  const input = page.locator('input[type="color"][data-testid="fill-colour-picker"]');
  await expect(input).toHaveValue('#ff0000');
  const start = await steps(page);
  /** What the browser's window sends: `input` for each colour shown, `change` for the choice. */
  const send = (type: 'input' | 'change', hex: string) =>
    input.evaluate(
      (element: HTMLInputElement, [name, next]) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
        setter.set!.call(element, next);
        element.dispatchEvent(new Event(name!, { bubbles: true }));
      },
      [type, hex],
    );
  await input.focus();
  await send('input', '#00ff00');
  await send('input', '#ff8a00');
  await expect(input).toHaveValue('#ff8a00');
  expect(await steps(page)).toBe(start);
  await send('change', '#ff8a00');
  await expect.poll(() => fillOf(page, id)).toBe('#ff8a00');
  expect(await steps(page)).toBe(start + 1);
});

test('V149-A03 the picker stands beside the column and inside the window', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  await ok(page, { type: 'setStyle', ids: [id], style: { stroke: { width: 2 } } });
  await ok(page, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
  const check = async (testId: string) => {
    const { well, dialog } = pickerOf(page, testId);
    await expect(dialog).toBeVisible();
    const view = page.viewportSize()!;
    await expect
      .poll(async () => {
        const column = (await page.locator('.vs-right').boundingBox())!;
        const box = (await dialog.boundingBox())!;
        const button = (await well.boundingBox())!;
        const top = Math.max(8, Math.min(button.y, view.height - 8 - box.height));
        return [Math.round(column.x - box.x - box.width), Math.round(box.y - top)];
      }, testId)
      .toEqual([8, 0]);
    // Nothing covers it.
    const [x, y] = await at(dialog, 0.5, 0.02);
    expect(
      await dialog.evaluate((e, point) => e.contains(document.elementFromPoint(...point)), [
        x,
        y,
      ] as [number, number]),
    ).toBe(true);
  };
  const right = page.locator('.vs-right');
  await right.evaluate((e) => e.scrollTo(0, 0));
  await page.getByTestId('fill-colour-picker').click();
  await check('fill-colour-picker');
  await page.setViewportSize({ width: 1100, height: 600 });
  await check('fill-colour-picker');
  // It stays while its well is scrolled away.
  await right.evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await check('fill-colour-picker');
  await right.evaluate((e) => e.scrollTo(0, 0));
  await check('fill-colour-picker');
  await page.keyboard.press('Escape');
  await page.getByTestId('effect-0-colour-picker').scrollIntoViewIfNeeded();
  await page.getByTestId('effect-0-colour-picker').click();
  await check('effect-0-colour-picker');
});

test('V149-A05 several layers: the picker stays over the write that redraws the row', async ({
  page,
}) => {
  await open(page);
  const a = await rectangle(page);
  const b = await rectangle(page, { ...BLUE, a: 0.5 });
  await ok(page, { type: 'setStyle', ids: [a, b], style: { stroke: { width: 1 } } });
  await ok(page, { type: 'setStyle', ids: [b], style: { fill: { ...BLUE, a: 1 } } });
  await ok(page, { type: 'setSelection', ids: [a, b] });
  const { well, dialog, area, hue, hex } = pickerOf(page, 'fill-colour-picker');
  await expect(page.getByTestId('fill-colour-picker-none')).toBeVisible();
  await well.click();
  await expect(hex).toHaveValue('');
  await expect(area.locator('.vs-colour-thumb')).toHaveCount(0);
  await expect(area).toHaveAttribute('aria-valuetext', 'No single colour');
  // The hue bar moves only the picker's own hue.
  const before = await snapshot(page);
  await page.mouse.click(...(await at(hue, 2 / 3, 0.5)));
  await expect(hue).toHaveAttribute('aria-valuenow', '240');
  await expect(hex).toHaveValue('');
  await hue.press('Home');
  await expect(hue).toHaveAttribute('aria-valuenow', '0');
  await page.mouse.click(...(await at(hue, 1 / 3, 0.5)));
  expect(await snapshot(page)).toEqual(before);

  await page.mouse.move(...(await at(area, 0.5, 0.5)));
  await page.mouse.down();
  await page.mouse.move(...(await at(area, 1.2, -0.2)), { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => fillOf(page, a)).toMatch(/^#0[0-2]ff0[0-2]$/u);
  expect(await fillOf(page, b)).toBe(await fillOf(page, a));
  expect(await steps(page)).toBe(before.steps + 1);
  // The Fill section now shows its list; the picker is the same one, with its focus.
  await expect(page.getByTestId('fill-row-0')).toBeVisible();
  await expect(dialog).toBeVisible();
  await expect(area).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('fill-row-0')).toHaveCount(0);
  await expect(hex).toHaveValue('');
  // An arrow key counts from white.
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => fillOf(page, a)).toBe('#e6e6e6');
  await expect(area).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(well).toBeFocused();
});

test('V149-A05 a well without alpha keeps the alpha it finds', async ({ page }) => {
  await open(page);
  const id = await rectangle(page, { r: 1, g: 0.5004, b: 0, a: 0.25 });
  const { well, dialog, swatch } = pickerOf(page, 'fill-colour-picker');
  const before = await snapshot(page);
  await well.click();
  await page.keyboard.press('Escape');
  expect(await snapshot(page)).toEqual(before);
  await well.click();
  await swatch('#0d99ff').click();
  await expect.poll(() => fillOf(page, id)).toBe('#0d99ff');
  await expect(field(page, 'Fill alpha')).toHaveValue('0.25');
  await expect(dialog).toBeVisible();
});

test('V149-A09 shortcuts work after the picker closes, and a text edit survives a pick', async ({
  page,
}) => {
  const errors = await open(page);
  const id = await rectangle(page);
  const { well, dialog, swatch } = pickerOf(page, 'fill-colour-picker');
  const canvas = page.locator('.vs-canvas canvas');
  // By a press on a panel, on an empty part of one, on a button and on the canvas.
  const presses: (() => Promise<void>)[] = [
    () => page.locator('.vs-pages h2').click(),
    () => page.getByTestId(`layer-name-${id}`).click(),
    () => well.click(),
    () => canvas.click({ position: { x: 200, y: 400 } }),
  ];
  for (const press of presses) {
    await ok(page, { type: 'setSelection', ids: [id] });
    await well.click();
    await swatch('#14ae5c').click();
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((e) => e.contains(document.activeElement))).toBe(true);
    await press();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => focused(page)).toMatch(/canvas/u);
    await page.keyboard.press('Control+z');
    await expect.poll(() => fillOf(page, id)).toBe('#ff0000');
  }
  await ok(page, { type: 'setSelection', ids: [id] });
  await well.click();
  await page.keyboard.press('Escape');
  await expect(well).toBeFocused();
  await page.locator('.vs-pages h2').click();
  await expect.poll(() => focused(page)).toMatch(/canvas/u);

  const node = await text(page);
  await ok(page, { type: 'enterTextEdit', id: node, anchor: 1, focus: 3 });
  const colour = pickerOf(page, 'text-colour-picker');
  const editing = async () => (await snapshot(page)).textEdit;
  const runs = () =>
    page.evaluate((key) => {
      const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
      const value = hook.editor.getSnapshot().document.nodes[key] as unknown as {
        runs: { text: string; color: { r: number } }[];
      };
      return value.runs.map((run) => `${run.text} ${Math.round(run.color.r * 255)}`);
    }, node);
  await colour.well.click();
  await expect(colour.area).toBeFocused();
  expect(await editing()).toEqual({ anchor: 1, focus: 3 });
  await colour.swatch('#0d99ff').click();
  await expect.poll(runs).toEqual(['a 255', 'bc 13', 'def 255']);
  expect(await editing()).toEqual({ anchor: 1, focus: 3 });
  await colour.hex.fill('#000000');
  await colour.dialog.getByRole('combobox', { name: 'Colour model' }).focus();
  await expect.poll(runs).toEqual(['a 255', 'bc 0', 'def 255']);
  await page.keyboard.press('Escape');
  await expect(colour.dialog).toHaveCount(0);
  expect(await editing()).toEqual({ anchor: 1, focus: 3 });
  // V149-A02: it closes when its well becomes disabled, here by a caret between two colours.
  await ok(page, { type: 'enterTextEdit', id: node, anchor: 0, focus: 3 });
  await expect(colour.well).toBeEnabled();
  await colour.well.click();
  await expect(colour.dialog).toBeVisible();
  await ok(page, { type: 'enterTextEdit', id: node, anchor: 2, focus: 2 });
  await expect(colour.well).toBeDisabled();
  await expect(colour.dialog).toHaveCount(0);
  await ok(page, { type: 'enterTextEdit', id: node, anchor: 1, focus: 3 });
  // Focus that leaves the well and the picker for a control elsewhere ends the edit mode.
  await colour.well.click();
  await field(page, 'Name').click();
  await expect(colour.dialog).toHaveCount(0);
  await expect.poll(editing).toBeNull();
  // The canvas keeps it.
  await ok(page, { type: 'enterTextEdit', id: node, anchor: 1, focus: 3 });
  await colour.well.click();
  await colour.hex.fill('#0d99ff');
  // On the text: the studio opens at 100 % with the page's origin in the canvas's corner.
  await canvas.click({ position: { x: BOX.x + 6, y: BOX.y + 10 } });
  await expect(colour.dialog).toHaveCount(0);
  await expect.poll(runs).toEqual(['a 255', 'bc 13', 'def 255']);
  expect(await editing()).not.toBeNull();
  expect(errors).toEqual([]);
});

test('V149-A10 the picker works without the studio rules, and in the M8 layout', async ({
  page,
}) => {
  await open(page);
  const id = await rectangle(page);
  await page.evaluate(() => {
    for (const sheet of document.styleSheets) {
      for (let i = sheet.cssRules.length - 1; i >= 0; i -= 1) {
        if (sheet.cssRules[i]!.cssText.includes('.vs-colour-')) sheet.deleteRule(i);
      }
    }
  });
  const { well, dialog, area, hue, hex, swatch } = pickerOf(page, 'fill-colour-picker');
  await well.click();
  expect(await dialog.evaluate((e) => getComputedStyle(e).boxShadow)).toBe('none');
  for (const part of [area, hue, hex, swatch('#ff24bd')]) await expect(part).toBeInViewport();
  await page.mouse.click(...(await at(area, 0.5, 0.5)));
  await expect.poll(() => fillOf(page, id)).toBe('#804040');
  await page.mouse.click(...(await at(hue, 2 / 3, 0.5)));
  await expect.poll(() => fillOf(page, id)).toMatch(/^#4[01]4[01]80$/u);
  await hex.fill('#010203');
  await hex.press('Enter');
  await expect.poll(() => fillOf(page, id)).toBe('#010203');
  await swatch('#ff24bd').click();
  await expect.poll(() => fillOf(page, id)).toBe('#ff24bd');

  await open(page, '?test=1');
  const other = await rectangle(page);
  await well.click();
  await expect(dialog).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate((e) => getComputedStyle(e).boxShadow)).not.toBe('none');
  await swatch('#ff24bd').click();
  await expect.poll(() => fillOf(page, other)).toBe('#ff24bd');
});

test('V149-A11 the screen eyedropper, stubbed, commits one step', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { EyeDropper: unknown }).EyeDropper = class {
      open = () => Promise.resolve({ sRGBHex: '#14AE5C' });
    };
  });
  await open(page);
  const id = await rectangle(page);
  const { well, dialog, hex } = pickerOf(page, 'fill-colour-picker');
  const pick = page.getByTestId('fill-colour-picker-dialog-screen-pick');
  await well.click();
  const start = await steps(page);
  await pick.click();
  await expect(hex).toHaveValue('#14ae5c');
  expect(await fillOf(page, id)).toBe('#14ae5c');
  expect(await steps(page)).toBe(start + 1);
  await expect(dialog).toBeVisible();

  await page.addInitScript(() => {
    delete (window as unknown as { EyeDropper?: unknown }).EyeDropper;
  });
  await open(page);
  await rectangle(page);
  await well.click();
  await expect(dialog).toBeVisible();
  await expect(pick).toHaveCount(0);
});

/** Waits until the canvas shows a pixel of about `colour` where the layer in `BOX` is. */
async function drawn(page: Page, colour: readonly [number, number, number]) {
  const canvas = (await page.locator('.vs-canvas canvas').boundingBox())!;
  const clip = { x: canvas.x + BOX.x + 4, y: canvas.y + BOX.y + 4, width: 40, height: 12 };
  await expect
    .poll(
      async () => {
        const png = (await page.screenshot({ clip })).toString('base64');
        return page.evaluate(
          async ([data, wanted]) => {
            const image = new Image();
            image.src = `data:image/png;base64,${data}`;
            await image.decode();
            const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
            context.drawImage(image, 0, 0);
            const { data: rgba } = context.getImageData(0, 0, image.width, image.height);
            for (let at = 0; at < rgba.length; at += 4) {
              if (wanted.every((value, k) => Math.abs(rgba[at + k]! - value) <= 40)) return true;
            }
            return false;
          },
          [png, colour] as const,
        );
      },
      { timeout: 45_000 },
    )
    .toBe(true);
}

test('screenshots of the open picker', async ({ page }) => {
  test.skip(SHOTS === undefined, 'V149_SHOTS is not set');
  await open(page);
  const shoot = async (name: string) => {
    await page.screenshot({ path: path.join(SHOTS!, `${test.info().project.name}-${name}.png`) });
    await page.keyboard.press('Escape');
  };
  const id = await rectangle(page, { r: 0.2, g: 0.5, b: 0.8, a: 1 });
  await page.getByTestId('fill-colour-picker').click();
  // The first drawing of a fresh page comes after its first controls.
  await drawn(page, [51, 128, 204]);
  await shoot('fill');
  await page.getByTestId('fill-colour-picker').click();
  await page.getByRole('combobox', { name: 'Colour model' }).selectOption('hsb');
  await shoot('hsb');
  await ok(page, { type: 'deleteNodes', ids: [id] });
  await ok(page, { type: 'setSelection', ids: [await text(page)] });
  await page.getByTestId('text-colour-picker').click();
  await drawn(page, [255, 0, 0]);
  await shoot('text');
});
