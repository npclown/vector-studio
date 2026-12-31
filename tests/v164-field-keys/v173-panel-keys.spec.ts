import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  enter,
  expectClean,
  field,
  focused,
  send,
  state,
  steps,
  type,
  type Key,
} from '../support/field-keys-page.js';
import { open, run, setup } from '../support/text-style-page.js';

// V-173 contract (docs/plans/viz-v173-panel-undo-keys-contract.md), section 4: the undo keys on the
// controls of a panel that take no text, and in the fields of an extension's panel. Keys go to the
// page alone, and no test uses the clipboard. Runs in playwright.v164-field-keys.config.ts.

const UNDO = { key: 'z', code: 'KeyZ', ctrlKey: true } as const;
const FRAME = { x: 100, y: 100, width: 60, height: 40 };

const rectangle = async (page: Page) =>
  (await run(page, { type: 'createRectangle', frame: FRAME }))[0]!;

/** Undoes and redoes the last step from the focused `control`, which keeps the focus. */
async function expectUndo(page: Page, control: Locator) {
  const after = await state(page);
  await expect(control).toBeFocused();
  for (const redo of ['Control+Shift+z', 'Control+y']) {
    await page.keyboard.press('Control+z');
    expect(await steps(page)).toBe(after.steps - 1);
    await expect(control).toBeFocused();
    await page.keyboard.press(redo);
    expect(await state(page)).toEqual(after);
    await expect(control).toBeFocused();
  }
}

/** One undo from what has the focus. */
async function expectUndoOnly(page: Page) {
  const before = await steps(page);
  await page.keyboard.press('Control+z');
  expect(await steps(page)).toBe(before - 1);
}

/** The studio with two components and a selected instance of the first. */
async function instance(page: Page) {
  const errors = await open(page);
  const symbols: string[] = [];
  for (let at = 0; at < 2; at += 1) {
    const [symbol] = await run(page, { type: 'createSymbol', ids: [await rectangle(page)] });
    symbols.push(symbol!);
  }
  const [id] = await run(page, {
    type: 'createInstance',
    symbol: symbols[0]!,
    frame: { ...FRAME, x: 300 },
  });
  await run(page, { type: 'setSelection', ids: [id!] });
  return { errors, symbols, menu: page.getByRole('combobox', { name: 'Instance component' }) };
}

test('V173-A1 undo and redo from the Component menu', async ({ page }) => {
  const { errors, symbols, menu } = await instance(page);
  await expect(menu).toHaveValue(symbols[0]!);
  await run(page, { type: 'setTool', tool: 'rectangle' });
  const before = await state(page);
  expect(before.tool).toBe('rectangle');
  await menu.focus();
  await menu.selectOption(symbols[1]!);
  await expect(menu).toHaveValue(symbols[1]!);
  await expectUndo(page, menu);
  await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual(before);
  await expect(menu).toHaveValue(symbols[0]!);
  await page.keyboard.press('Tab');
  expect(await state(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('V173-A1 a held key, a Korean layout and Meta', async ({ page }) => {
  const { symbols, menu } = await instance(page);
  await menu.focus();
  for (const at of [1, 0, 1]) await menu.selectOption(symbols[at]!);
  const before = await steps(page);
  await page.keyboard.down('Control');
  await page.keyboard.down('z');
  await page.keyboard.down('z');
  await page.keyboard.up('z');
  await page.keyboard.up('Control');
  expect(await steps(page)).toBe(before - 2);
  await expect(menu).toHaveValue(symbols[1]!);
  expect(await send(page, { key: 'ㅋ', code: 'KeyZ', ctrlKey: true })).toBe(true);
  expect(await steps(page)).toBe(before - 3);
  expect(await send(page, { key: 'z', code: 'KeyZ', metaKey: true, shiftKey: true })).toBe(true);
  expect(await steps(page)).toBe(before - 2);
  // A repeat whose first key-down was elsewhere, after a press that the menu took.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await page.locator('canvas[data-text-edit-focus]').focus();
  await menu.focus();
  const now = await state(page);
  expect(await send(page, { key: 'y', code: 'KeyY', ctrlKey: true, repeat: true })).toBe(false);
  for (const composing of [{ isComposing: true }, { keyCode: 229 }] as const) {
    expect(await send(page, { ...UNDO, ...composing })).toBe(false);
  }
  expect(await send(page, { key: 'z', code: 'KeyZ' })).toBe(false);
  expect(await state(page)).toEqual(now);
});

test('V173-A2 every kind of control of the panels', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  await run(page, { type: 'setSelection', ids: [id] });
  const panel = page.getByTestId('property-panel');

  const visible = panel.getByRole('checkbox', { name: 'Visible', exact: true });
  await visible.focus();
  await page.keyboard.press('Space');
  await expectUndo(page, visible);

  const slider = panel.getByRole('slider', { name: 'Opacity', exact: true });
  await slider.focus();
  await page.keyboard.press('ArrowLeft');
  await expectUndo(page, slider);
  await page.keyboard.press('Control+z');
  await expect(slider).toHaveValue('1');

  const flip = panel.getByTestId('flip-vertical');
  await flip.focus();
  await page.keyboard.press('Enter');
  await expectUndo(page, flip);

  const blend = panel.getByTestId('layer-blend');
  await blend.focus();
  await blend.selectOption('multiply');
  await expectUndo(page, blend);

  const well = panel.getByTestId('fill-colour-picker');
  await well.focus();
  await expectUndo(page, well);

  await run(page, {
    type: 'setExportSettings',
    ids: [id],
    settings: [{ format: 'png' }],
  });
  const format = page.getByRole('combobox', { name: 'Export format, row 1', exact: true });
  await format.focus();
  await format.selectOption('jpg');
  await expectUndo(page, format);
  const importButton = page.getByTestId('import-button');
  await importButton.focus();
  await expectUndo(page, importButton);

  // Nothing selected: the Canvas section's colour well and the local styles.
  await run(page, { type: 'setSelection', ids: [] });
  await enter(page, field(page, 'Canvas background'), '#112233');
  const canvasWell = page.getByTestId('canvas-background-picker');
  await canvasWell.focus();
  await expectUndo(page, canvasWell);
  const add = page.getByTestId('add-style');
  await add.focus();
  await page.keyboard.press('Enter');
  await expectUndo(page, add);
});

test('V173-A2 the plain Appearance panel', async ({ page }) => {
  await page.goto('/?test=1&bench=1');
  await page.waitForFunction(() => '__p5Host' in window);
  const id = await rectangle(page);
  await run(page, { type: 'setSelection', ids: [id] });
  const blend = page.locator('aside').getByRole('combobox').first();
  await blend.focus();
  await blend.selectOption('multiply');
  await expectUndo(page, blend);
  // Then the step that made the rectangle.
  await expectUndoOnly(page);
  await expectUndoOnly(page);
  await expect(page.locator('aside').getByRole('combobox')).toHaveCount(0);
});

test('V173-A2 a slider that the mouse holds', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  await run(page, { type: 'setSelection', ids: [id] });
  const slider = page.getByRole('slider', { name: 'Opacity', exact: true });
  await slider.focus();
  await page.keyboard.press('ArrowLeft');
  const before = await state(page);
  const box = (await slider.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.75, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, y, { steps: 4 });
  const held = await slider.inputValue();
  const nothing = async (expected: typeof before) => {
    for (const key of [
      UNDO,
      { ...UNDO, shiftKey: true },
      { key: 'y', code: 'KeyY', ctrlKey: true },
    ]) {
      expect(await send(page, key as Key)).toBe(true);
    }
    await page.keyboard.press('Control+z');
    expect(await state(page)).toEqual(expected);
    await expect(slider).toHaveValue(held);
  };
  await nothing(before);
  // Tab moves the focus on, which commits the value, while the mouse still holds the slider.
  await page.keyboard.press('Tab');
  await expect(slider).not.toBeFocused();
  expect(await focused(page)).not.toBe('canvas');
  await page.getByTestId('layer-blend').focus();
  const left = await state(page);
  expect(left.steps).toBe(before.steps + 1);
  await nothing(left);
  await page.mouse.up();
  expect(await steps(page)).toBe(before.steps + 1);
  await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual(before);
});

test('V173-A2 nothing left to undo', async ({ page }) => {
  await open(page);
  const button = page.getByTestId('canvas-background-picker');
  await button.focus();
  while ((await steps(page)) > 0) await run(page, { type: 'undo' });
  const start = await state(page);
  expect(await send(page, UNDO)).toBe(true);
  expect(await state(page)).toEqual(start);
  await expect(button).toBeFocused();
});

test('V173-A3 an undo that takes the control away', async ({ page }) => {
  await open(page);
  const [frame] = await run(page, { type: 'createFrame', frame: { ...FRAME, width: 200 } });
  await run(page, { type: 'setSelection', ids: [frame!] });
  const before = await steps(page);
  await page.getByTestId('auto-layout-add').click();
  expect(await steps(page)).toBe(before + 1);
  const menu = page.getByRole('combobox', { name: 'Main alignment', exact: true });
  await menu.focus();
  await page.keyboard.press('Control+z');
  await expect(menu).toHaveCount(0);
  expect(await focused(page)).toBe('canvas');
  await page.keyboard.press('Control+z');
  expect(await steps(page)).toBe(before - 1);
});

test('V173-A3 an undo that disables the control', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  for (const format of ['svg', 'png'] as const) {
    await run(page, { type: 'setExportSettings', ids: [id], settings: [{ format }] });
  }
  await run(page, { type: 'setSelection', ids: [id] });
  const before = await steps(page);
  const scale = page.getByRole('combobox', { name: 'Export scale, row 1', exact: true });
  await scale.focus();
  await page.keyboard.press('Control+z');
  await expect(scale).toBeDisabled();
  expect(await focused(page)).toBe('canvas');
  await page.keyboard.press('Control+z');
  expect(await steps(page)).toBe(before - 2);
});

test('V173-A4 Escape and a held letter on a menu', async ({ page }) => {
  const { symbols, menu } = await instance(page);
  await menu.focus();
  await menu.selectOption(symbols[1]!);
  const before = await state(page);
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  // A plain Z that becomes the undo key when Ctrl goes down.
  expect(await send(page, { key: 'z', code: 'KeyZ' })).toBe(false);
  expect(await send(page, { ...UNDO, repeat: true })).toBe(false);
  expect(await state(page)).toEqual(before);
});

test('V173-A4 a text field, an open menu and the picker keep their own rules', async ({ page }) => {
  await open(page);
  const id = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setTextStyle', id, start: 0, end: 4, style: { size: 30 } });
  await run(page, { type: 'setSelection', ids: [id] });
  const before = await state(page);
  // Typed and not accepted: the browser's, although the field is inside the panel.
  await type(page, field(page, 'Font size'), '45');
  expect(await send(page, UNDO)).toBe(false);
  expect(await state(page)).toEqual(before);
  await page.keyboard.press('Escape');

  const button = page.getByTestId('text-style-bind');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('text-style-menu')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  expect(await send(page, UNDO)).toBe(false);
  expect(await state(page)).toEqual(before);
  await page.keyboard.press('Escape');

  // A menu without a variable leaves the focus on its button.
  const size = page.getByTestId('bind-font-size');
  await size.focus();
  await page.keyboard.press('Enter');
  await expect(size).toHaveAttribute('aria-expanded', 'true');
  await expect(size).toBeFocused();
  expect(await send(page, UNDO)).toBe(false);
  expect(await state(page)).toEqual(before);
  await page.keyboard.press('Escape');

  // One press in the picker is one step.
  await page.getByTestId('text-colour-picker').click();
  const model = page.getByRole('dialog').getByRole('combobox');
  await model.focus();
  await page.keyboard.press('Control+z');
  expect(await steps(page)).toBe(before.steps - 1);
  await expect(model).toBeFocused();
});

test('V173-A4 the layer text of an instance keeps the keys', async ({ page }) => {
  await open(page);
  const text = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  const [symbol] = await run(page, { type: 'createSymbol', ids: [text] });
  const [id] = await run(page, { type: 'createInstance', symbol: symbol!, frame: FRAME });
  await run(page, { type: 'setSelection', ids: [id!] });
  await page.getByTestId(`instance-layer-${text}`).click();
  const before = await state(page);
  await page.getByRole('textbox', { name: 'Layer text' }).focus();
  expect(await send(page, UNDO)).toBe(false);
  expect(await state(page)).toEqual(before);
});

test('V173-A5 a menu keeps text edit mode', async ({ page }) => {
  await open(page);
  const id = await setup(page);
  await run(page, { type: 'enterTextEdit', id, anchor: 1, focus: 4 });
  const weight = page.getByRole('combobox', { name: 'Font weight' });
  await weight.focus();
  const before = await steps(page);
  await weight.selectOption('700');
  const { range } = await state(page);
  expect(range).toEqual([1, 4]);
  await page.keyboard.press('Control+z');
  expect((await state(page)).range).toEqual(range);
  await expect(weight).toBeFocused();
  expect((await state(page)).steps).toBe(before);
});

const STAR = { points: 5, innerRatio: 0.5 };
/** Selects a new star; `layout` is `studio` or empty for the M8 layout. */
async function star(page: Page, layout: string) {
  if (layout === 'studio') await open(page);
  else {
    await page.goto('/?test=1');
    await page.waitForFunction(() => '__p5Host' in window);
  }
  const [id] = await run(page, {
    type: 'createCustomNode',
    customType: 'ext.star',
    frame: { x: 100, y: 100, width: 120, height: 120 },
    data: STAR,
  } as never);
  await run(page, { type: 'setSelection', ids: [id!] });
  const panel = page.locator('section[data-panel="ext.star"]');
  return (name: string) => panel.getByRole('textbox', { name, exact: true });
}

for (const layout of ['studio', '']) {
  test(`V173-A6 the star's fields${layout === '' ? ' in the M8 layout' : ''}`, async ({ page }) => {
    const input = await star(page, layout);
    for (const [name, shown, typed] of [
      ['Points', '5', '8'],
      ['Inner ratio', '50', '30'],
      ['Corner radius', '0', '6'],
    ] as const) {
      const at = input(name);
      const before = await state(page);
      await expectClean(at, shown);
      await enter(page, at, typed);
      const after = await state(page);
      expect(after.steps).toBe(before.steps + 1);
      await page.keyboard.press('Control+z');
      await expectClean(at, shown);
      expect(await state(page)).toEqual(before);
      await expect(at).toBeFocused();
      for (const redo of ['Control+Shift+z', 'Control+y']) {
        await page.keyboard.press(redo);
        await expectClean(at, typed);
        expect(await state(page)).toEqual(after);
        await page.keyboard.press('Control+z');
      }
      await page.keyboard.press('Tab');
      expect(await state(page)).toEqual(before);
    }
    // An arrow key's step too.
    const points = input('Points');
    await points.focus();
    await page.keyboard.press('ArrowUp');
    await expectClean(points, '6');
    await page.keyboard.press('Control+z');
    await expectClean(points, '5');
  });
}

for (const layout of ['studio', '']) {
  const where = layout === '' ? ' in the M8 layout' : '';
  test(`V173-A7 typed and refused text of a star field${where}`, async ({ page }) => {
    const input = await star(page, layout);
    const points = input('Points');
    await enter(page, points, '8');
    const before = await state(page);
    await type(page, points, '9');
    expect(await send(page, UNDO)).toBe(false);
    await page.keyboard.press('Escape');
    await expectClean(points, '8');
    await expect(points).toBeFocused();

    await enter(page, points, '2');
    await expect(points).toHaveAttribute('aria-invalid', 'true');
    expect(await send(page, UNDO)).toBe(false);
    expect(await state(page)).toEqual(before);
    await page.keyboard.press('Escape');
    await expectClean(points, '8');
    // The document's own text typed again is no typed text.
    await enter(page, points, '2');
    await type(page, points, '8');
    await page.keyboard.press('Control+z');
    await expectClean(points, '5');
    await page.keyboard.press('Control+y');

    await page.keyboard.press('Escape');
    expect(await focused(page)).toBe('canvas');
    expect(await state(page)).toEqual(before);
  });
}

test('V173-A7 an undo that takes the star away', async ({ page }) => {
  const input = await star(page, 'studio');
  await run(page, { type: 'setSelection', ids: [] });
  await run(page, { type: 'undo' });
  await run(page, { type: 'redo' });
  const [id] = await page.evaluate(() => {
    const { editor } = (
      window as unknown as {
        __p5Host: { editor: { getSnapshot(): { document: { nodes: object } } } };
      }
    ).__p5Host;
    return Object.keys(editor.getSnapshot().document.nodes);
  });
  await run(page, { type: 'setSelection', ids: [id!] });
  await input('Points').focus();
  await page.keyboard.press('Control+z');
  await expect(input('Points')).toHaveCount(0);
  expect(await focused(page)).toBe('canvas');
});
