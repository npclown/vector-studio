import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Editor, TextNodeV8 } from '@vector-studio/editor-core';
import { open, run, setup, type Hook } from '../support/text-style-page.js';

// V-164 contract (docs/plans/viz-v164-field-keys-contract.md), section 4: undo keys and Escape in a
// panel field. A second `keyboard.down` without an `up` is the repeat of a held key; every key goes
// to the page and never to the system. Runs in playwright.v164-field-keys.config.ts.

type Text = Readonly<{ text: Readonly<{ registerTestFont(family?: string): Promise<string> }> }>;

const ADDRESS = 'https://example.com';
/** A web font registered by the test, so one listed family is the same on every machine. */
const FAMILY = 'Vector Test Sans';

const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const size = (page: Page) => field(page, 'Font size');
const link = (page: Page) => page.getByTestId('text-link');
const font = (page: Page) => page.getByRole('combobox', { name: 'Font family' });

const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: { editor: Editor } }).__p5Host;
    const { document: content, history, selection, textEdit } = editor.getSnapshot();
    return {
      steps: history.undoDepth,
      nodes: Object.keys(content.nodes).length,
      selection: [...selection],
      range: textEdit === null ? null : [textEdit.anchor, textEdit.focus],
      document: JSON.stringify(content),
    };
  });
const steps = async (page: Page) => (await state(page)).steps;

/** The first run of text `id`, and the links of all. */
const runsOf = (page: Page, id: string) =>
  page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { runs } = editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
    return {
      text: runs.map(({ text }) => text).join(''),
      size: runs[0]!.size,
      family: runs[0]!.family,
      links: runs.map((entry) => entry.link ?? ''),
    };
  }, id);

/** What has focus: `canvas`, `text` for the canvas's text input, else its name. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement as HTMLElement;
    if (active.tagName === 'CANVAS') return 'canvas';
    if (active.matches('textarea[data-text-edit-focus]')) return 'text';
    return active.getAttribute('aria-label') ?? active.tagName.toLowerCase();
  });

/** The studio with one selected text "HHHH" of size 60, outside text edit mode. */
async function selected(page: Page): Promise<string> {
  const id = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [id] });
  return id;
}

/** The same with a link on its first half, so its Link field is mixed. */
async function mixed(page: Page): Promise<string> {
  const id = await selected(page);
  await run(page, { type: 'setTextStyle', id, start: 0, end: 2, style: { link: ADDRESS } });
  await expect(link(page)).toHaveAttribute('placeholder', 'mixed');
  return id;
}

/** Gives `input` the text by keys, so that the browser can undo it, without a commit. */
async function type(page: Page, input: Locator, text: string) {
  await input.focus();
  await input.selectText();
  await page.keyboard.type(text);
}
const enter = async (page: Page, input: Locator, text: string) => {
  await type(page, input, text);
  await page.keyboard.press('Enter');
};

/** Types into the empty mixed Link field and empties it again. */
async function empty(page: Page, text: string) {
  await link(page).focus();
  await page.keyboard.type(text);
  for (let left = text.length; left > 0; left -= 1) await page.keyboard.press('Backspace');
  await expect(link(page)).toHaveValue('');
}

type Key = Readonly<{
  key: string;
  code: string;
  ctrlKey?: true;
  metaKey?: true;
  shiftKey?: true;
  repeat?: true;
  isComposing?: true;
  keyCode?: number;
}>;

/** Sends a made key event to what has focus; answers whether its default was prevented. */
const send = (page: Page, init: Key) =>
  page.evaluate(
    (given) =>
      !document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...given }),
      ),
    init,
  );

const expectClean = async (input: Locator, value: string) => {
  await expect(input).toHaveValue(value);
  await expect(input).toHaveAttribute('aria-invalid', 'false');
};

test('V164-A1 undo and redo after Enter in a number field', async ({ page }) => {
  const errors = await open(page);
  const id = await selected(page);
  const before = await steps(page);
  const expectSize = async (value: number, depth: number) => {
    await expectClean(size(page), String(value));
    expect((await runsOf(page, id)).size).toBe(value);
    expect(await steps(page)).toBe(depth);
    await expect(size(page)).toBeFocused();
  };
  await enter(page, size(page), '30');
  await expectSize(30, before + 1);
  await page.keyboard.press('Control+z');
  await expectSize(60, before);
  await page.keyboard.press('Control+Shift+z');
  await expectSize(30, before + 1);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await expectSize(30, before + 1);
  // As a Korean layout sends it, and with Meta.
  expect(await send(page, { key: 'ㅋ', code: 'KeyZ', ctrlKey: true })).toBe(true);
  await expectSize(60, before);
  expect(await send(page, { key: 'z', code: 'KeyZ', metaKey: true, shiftKey: true })).toBe(true);
  await expectSize(30, before + 1);
  await page.keyboard.press('Control+z');

  await size(page).evaluate((input) => (input as HTMLInputElement).blur());
  expect(await steps(page)).toBe(before);
  expect((await runsOf(page, id)).size).toBe(60);
  expect(errors).toEqual([]);
});

test('V164-A1 a held undo key, and nothing left to undo', async ({ page }) => {
  await open(page);
  const id = await selected(page);
  for (const value of ['30', '31', '32']) await enter(page, size(page), value);
  const before = await steps(page);
  await page.keyboard.down('Control');
  await page.keyboard.down('z');
  await page.keyboard.down('z');
  await page.keyboard.up('z');
  await page.keyboard.up('Control');
  expect(await steps(page)).toBe(before - 2);
  await expectClean(size(page), '30');
  expect((await runsOf(page, id)).size).toBe(30);

  // A field that stays when all is undone: the canvas panel's.
  await run(page, { type: 'setSelection', ids: [] });
  const colour = field(page, 'Canvas background');
  await colour.focus();
  while ((await steps(page)) > 0) await run(page, { type: 'undo' });
  const start = await state(page);
  const shown = await colour.inputValue();
  await expect(colour).toBeFocused();
  await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual(start);
  await expectClean(colour, shown);
  await expect(colour).toBeFocused();
});

test('V164-A1 undo and redo after Enter in a field without a number', async ({ page }) => {
  await open(page);
  const colour = field(page, 'Canvas background');
  await enter(page, colour, '#112233');
  const before = await steps(page);
  await enter(page, colour, '#445566');
  await page.keyboard.press('Control+z');
  await expectClean(colour, '#112233');
  expect(await steps(page)).toBe(before);
  await page.keyboard.press('Control+y');
  await expectClean(colour, '#445566');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Tab');
  expect(await steps(page)).toBe(before);
  await expect(colour).toHaveValue('#112233');
});

test('V164-A2 the keys stay with a typed text', async ({ page }) => {
  await open(page);
  await selected(page);
  await enter(page, size(page), '30');
  const before = await state(page);
  await type(page, size(page), '45');
  await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual(before);

  // Held until the text is back: still the browser's.
  await page.keyboard.press('Escape');
  await expect(size(page)).toHaveValue('30');
  await size(page).selectText();
  await page.keyboard.type('45');
  await page.keyboard.down('Control');
  await page.keyboard.down('z');
  await expect(size(page)).toHaveValue('30');
  for (let i = 0; i < 6; i += 1) await page.keyboard.down('z');
  expect(await state(page)).toEqual(before);
  await page.keyboard.up('z');
  await page.keyboard.up('Control');

  // A refused text, then the document's own typed over it.
  await enter(page, size(page), 'abc');
  await expect(size(page)).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual(before);
  await type(page, size(page), 'abc');
  await page.keyboard.press('Enter');
  await type(page, size(page), '30');
  await expectClean(size(page), '30');
  await page.keyboard.press('Control+z');
  expect(await steps(page)).toBe(before.steps - 1);
  await expectClean(size(page), '60');
});

test('V164-A2 a held letter that becomes the undo key is typed text', async ({ page }) => {
  await open(page);
  await selected(page);
  for (const value of ['30', '31']) await enter(page, size(page), value);
  await page.keyboard.press('Control+z');
  const before = await state(page);
  await page.keyboard.press('End');
  await page.keyboard.down('z');
  await expect(size(page)).toHaveValue('30z');
  await page.keyboard.down('Control');
  await page.keyboard.down('z');
  await page.keyboard.up('z');
  await page.keyboard.up('Control');
  expect(await state(page)).toEqual(before);
});

test('V164-A2 a refused text that is not typed over keeps the keys', async ({ page }) => {
  await open(page);
  await selected(page);
  const before = await state(page);
  await enter(page, size(page), 'abc');
  expect(await send(page, { key: 'z', code: 'KeyZ', ctrlKey: true })).toBe(false);
  expect(await state(page)).toEqual(before);
  await expect(size(page)).toHaveValue('abc');
  // A repeat whose first key-down was elsewhere is the browser's too.
  await page.keyboard.press('Escape');
  expect(await send(page, { key: 'z', code: 'KeyZ', ctrlKey: true, repeat: true })).toBe(false);
  expect(await state(page)).toEqual(before);
});

test('V164-A2 a mixed field that was emptied keeps the keys', async ({ page }) => {
  await open(page);
  await mixed(page);
  const before = await state(page);
  await empty(page, 'ab');
  expect(await send(page, { key: 'z', code: 'KeyZ', ctrlKey: true })).toBe(false);
  await page.keyboard.press('Control+z');
  expect(await state(page)).toEqual(before);

  await page.keyboard.press('Escape');
  await page.keyboard.type('ftp://a');
  await page.keyboard.press('Enter');
  await expect(link(page)).toHaveAttribute('aria-invalid', 'true');
  await link(page).selectText();
  await page.keyboard.press('Backspace');
  await expect(link(page)).toHaveValue('');
  expect(await send(page, { key: 'z', code: 'KeyZ', ctrlKey: true })).toBe(false);
  expect(await state(page)).toEqual(before);
});

test('V164-A3 Escape drops a typed and a refused text', async ({ page }) => {
  await open(page);
  await selected(page);
  const before = await state(page);
  for (const refused of [false, true]) {
    await type(page, size(page), refused ? 'abc' : '45');
    if (refused) await page.keyboard.press('Enter');
    await expect(size(page)).toHaveAttribute('aria-invalid', String(refused));
    // The rest of a held key does nothing.
    await page.keyboard.down('Escape');
    await page.keyboard.down('Escape');
    await page.keyboard.up('Escape');
    await expectClean(size(page), '60');
    await expect(size(page)).toBeFocused();
  }
  await page.keyboard.press('Tab');
  expect(await state(page)).toEqual(before);
});

test('V164-A3 Escape in the mixed Link field', async ({ page }) => {
  await open(page);
  const id = await mixed(page);
  const before = await state(page);
  await empty(page, 'ab');
  await page.keyboard.press('Escape');
  await expect(link(page)).toBeFocused();
  await expect(link(page)).toHaveAttribute('placeholder', 'mixed');

  await page.keyboard.type('ftp://a');
  await page.keyboard.press('Enter');
  const sentence = page.getByText('Enter a web address or an email address.');
  await expect(sentence).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sentence).toHaveCount(0);
  await expectClean(link(page), '');
  await expect(link(page)).toBeFocused();
  await link(page).evaluate((input) => (input as HTMLInputElement).blur());
  expect(await state(page)).toEqual(before);
  expect((await runsOf(page, id)).links).toEqual([ADDRESS, '']);
});

test('V164-A4 Escape after an accepted value goes to the canvas', async ({ page }) => {
  await open(page);
  const id = await selected(page);
  await enter(page, size(page), '30');
  const before = await state(page);
  await page.keyboard.down('Escape');
  expect(await focused(page)).toBe('canvas');
  await page.keyboard.down('Escape');
  await page.keyboard.down('Shift');
  await page.keyboard.down('Escape');
  await page.keyboard.up('Shift');
  await page.keyboard.up('Escape');
  expect(await state(page)).toEqual(before);
  expect(before.selection).toEqual([id]);

  await page.keyboard.press('Delete');
  expect((await state(page)).nodes).toBe(before.nodes - 1);
  await page.keyboard.press('Control+z');
  await run(page, { type: 'setSelection', ids: [id] });
  await size(page).focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect((await state(page)).selection).toEqual([]);
});

test('V164-A4 a held Escape keeps the inner layer of an instance', async ({ page }) => {
  await open(page);
  const [box] = await run(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 60, height: 40 },
  });
  const [symbol] = await run(page, { type: 'createSymbol', ids: [box!] });
  const [instance] = await run(page, {
    type: 'createInstance',
    symbol: symbol!,
    frame: { x: 300, y: 100, width: 60, height: 40 },
  });
  await run(page, { type: 'setSelection', ids: [instance!] });
  await page.getByTestId(`instance-layer-${box!}`).click();
  const inner = page.getByTestId('instance-focus');
  await expect(inner).toHaveCount(1);
  await enter(page, field(page, 'Layer opacity'), '50');
  await page.keyboard.down('Escape');
  expect(await focused(page)).toBe('canvas');
  await page.keyboard.down('Escape');
  await page.keyboard.down('Escape');
  await page.keyboard.up('Escape');
  await expect(inner).toHaveCount(1);
  expect((await state(page)).selection).toEqual([instance]);
  await page.keyboard.press('Escape');
  await expect(inner).toHaveCount(0);
  expect((await state(page)).selection).toEqual([instance]);
});

test('V164-A5 undo and Escape while a text is edited', async ({ page }) => {
  await open(page);
  const id = await setup(page);
  await run(page, { type: 'enterTextEdit', id, anchor: 1, focus: 4 });
  const range = [1, 4];
  await enter(page, size(page), '30');
  await page.keyboard.press('Control+z');
  await expectClean(size(page), '60');
  await expect(size(page)).toBeFocused();
  expect((await state(page)).range).toEqual(range);
  await page.keyboard.press('Control+y');
  await expectClean(size(page), '30');

  await page.keyboard.down('Escape');
  expect(await focused(page)).toBe('text');
  await page.keyboard.down('Escape');
  await page.keyboard.down('Escape');
  await page.keyboard.up('Escape');
  expect((await state(page)).range).toEqual(range);
  await page.keyboard.type('x');
  await expect.poll(async () => (await runsOf(page, id)).text).toBe('Hx');
  expect((await state(page)).range).toEqual([2, 2]);
  await page.keyboard.press('Escape');
  expect((await state(page)).range).toBeNull();
});

test('V164-A6 an undo that takes the field away', async ({ page }) => {
  await open(page);
  const id = await selected(page);
  await enter(page, size(page), '30');
  await run(page, { type: 'setTextStyle', id, start: 0, end: 4, style: { link: ADDRESS } });
  const before = await steps(page);
  await link(page).focus();
  await page.keyboard.press('Control+z');
  await expect(link(page)).toHaveCount(0);
  expect(await focused(page)).toBe('canvas');
  expect(await steps(page)).toBe(before - 1);
  await page.keyboard.press('Control+z');
  expect(await steps(page)).toBe(before - 2);
  expect((await runsOf(page, id)).size).toBe(60);
});

test('V164-A6 an undo that disables the field', async ({ page }) => {
  await open(page);
  const [id] = await run(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 60, height: 40 },
  });
  await run(page, { type: 'addStroke', ids: [id!] });
  await run(page, { type: 'setSelection', ids: [id!] });
  const before = await steps(page);
  await enter(page, field(page, 'Dash pattern'), '4 2');
  const phase = field(page, 'Dash phase');
  await expect(phase).toBeEnabled();
  await phase.focus();
  await page.keyboard.press('Control+z');
  await expect(phase).toBeDisabled();
  expect(await focused(page)).toBe('canvas');
  expect(await steps(page)).toBe(before);
  await page.keyboard.press('Control+z');
  expect(await steps(page)).toBe(before - 1);
});

/** The studio with one selected text and the test font. */
async function openFont(page: Page): Promise<string> {
  await open(page);
  expect(
    await page.evaluate(
      (family) => (window as unknown as { __p5Host: Text }).__p5Host.text.registerTestFont(family),
      FAMILY,
    ),
  ).toBe('loaded');
  return selected(page);
}

test('V164-A6 the host moves the focus when its field goes', async ({ page }) => {
  await open(page);
  const id = await selected(page);
  await run(page, { type: 'setTextStyle', id, start: 0, end: 4, style: { link: ADDRESS } });
  await link(page).focus();
  await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    editor.subscribe(() =>
      document.querySelector<HTMLElement>('[data-testid="add-page"]')!.focus(),
    );
  });
  await page.keyboard.press('Control+z');
  await expect(link(page)).toHaveCount(0);
  await expect(page.getByTestId('add-page')).toBeFocused();
});

test('V164-A7 Escape in the font field', async ({ page }) => {
  const id = await openFont(page);
  const list = page.getByTestId('font-list');
  await font(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(font(page)).toBeFocused();
  await page.keyboard.press('Escape');
  expect(await focused(page)).toBe('canvas');
  expect((await state(page)).selection).toEqual([id]);

  await type(page, font(page), 'vect');
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expectClean(font(page), 'Arial');
  await expect(font(page)).toBeFocused();

  // A refused text: the emptied field.
  await font(page).selectText();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await expect(font(page)).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Escape');
  await expectClean(font(page), 'Arial');
  await expect(font(page)).toBeFocused();
});

test('V164-A7 undo and redo of a font', async ({ page }) => {
  const id = await openFont(page);
  const before = await steps(page);
  const list = page.getByTestId('font-list');
  await enter(page, font(page), FAMILY.toLowerCase());
  await expectClean(font(page), FAMILY);
  expect((await runsOf(page, id)).family).toBe(FAMILY);
  await page.keyboard.press('Control+z');
  await expectClean(font(page), 'Arial');
  await expect(font(page)).toBeFocused();
  expect(await steps(page)).toBe(before);
  await page.keyboard.press('Control+y');
  // With the list open it stays open.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Control+z');
  await expect(font(page)).toHaveValue('Arial');
  await expect(list).toBeVisible();
  expect(await steps(page)).toBe(before);
});

test('V164-A8 keys of an input method are left alone', async ({ page }) => {
  await open(page);
  await selected(page);
  await enter(page, size(page), '30');
  const before = await state(page);
  const keys = [
    { key: 'z', code: 'KeyZ', ctrlKey: true },
    { key: 'Escape', code: 'Escape' },
  ] as const;
  for (const text of ['30', '45']) {
    if (text !== '30') await type(page, size(page), text);
    for (const key of keys) {
      for (const composing of [{ isComposing: true }, { keyCode: 229 }] as const) {
        expect(await send(page, { ...key, ...composing })).toBe(false);
        expect(await state(page)).toEqual(before);
        await expect(size(page)).toHaveValue(text);
        await expect(size(page)).toBeFocused();
      }
    }
  }
});

test('V164-A9 the picker’s fields', async ({ page }) => {
  await open(page);
  const [id] = await run(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 60, height: 40 },
  });
  await run(page, { type: 'setStyle', ids: [id!], style: { fill: { r: 1, g: 0, b: 0, a: 1 } } });
  await run(page, { type: 'setSelection', ids: [id!] });
  const well = page.getByTestId('fill-colour-picker');
  const dialog = page.getByTestId('fill-colour-picker-dialog');
  const hex = dialog.getByRole('textbox', { name: 'Hex', exact: true });
  await well.click();
  const before = await steps(page);
  await enter(page, hex, '#00ff00');
  expect(await steps(page)).toBe(before + 1);
  await page.keyboard.press('Control+z');
  await expectClean(hex, '#ff0000');
  await expect(hex).toBeFocused();
  expect(await steps(page)).toBe(before);
  await page.keyboard.press('Control+Shift+z');
  await expectClean(hex, '#00ff00');
  // V164-A13 for the one field that takes three digits.
  await enter(page, hex, '0F0');
  await expectClean(hex, '#00ff00');
  expect(await steps(page)).toBe(before + 1);
  await page.keyboard.press('Control+z');
  await expectClean(hex, '#ff0000');
  await page.keyboard.press('Control+y');
  // A typed text goes with the closed picker.
  await type(page, hex, '#0000ff');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(well).toBeFocused();
  expect(await steps(page)).toBe(before + 1);
});

test('V164-A10 Escape without a canvas near the field', async ({ page }) => {
  await open(page);
  await selected(page);
  await page
    .locator('canvas[data-text-edit-focus]')
    .evaluate((canvas) => canvas.removeAttribute('data-text-edit-focus'));
  await size(page).focus();
  await page.keyboard.press('Escape');
  await expect(size(page)).toBeFocused();
  expect(await send(page, { key: 'Escape', code: 'Escape' })).toBe(false);
});

test('V164-A13 an accepted text that changes nothing', async ({ page }) => {
  await open(page);
  const colour = field(page, 'Canvas background');
  await enter(page, colour, '#112233');
  await enter(page, colour, '#ff0000');
  const before = await state(page);
  for (const key of ['Enter', 'Tab']) {
    await type(page, colour, 'FF0000');
    await page.keyboard.press(key);
    await expectClean(colour, '#ff0000');
    expect(await state(page)).toEqual(before);
    await colour.focus();
    await page.keyboard.press('Control+z');
    await expectClean(colour, '#112233');
    await page.keyboard.press('Control+y');
    await expectClean(colour, '#ff0000');
    await type(page, colour, 'FF0000');
    await page.keyboard.press(key);
    await colour.focus();
    await page.keyboard.press('Escape');
    expect(await focused(page)).toBe('canvas');
    expect(await state(page)).toEqual(before);
  }

  const [id] = await run(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 60, height: 40 },
  });
  await run(page, { type: 'addStroke', ids: [id!] });
  await run(page, { type: 'setSelection', ids: [id!] });
  const dash = field(page, 'Dash pattern');
  const plain = await dash.inputValue();
  await enter(page, dash, '4 2');
  const depth = await steps(page);
  await enter(page, dash, '4, 2');
  await expectClean(dash, '4 2');
  expect(await steps(page)).toBe(depth);
  await page.keyboard.press('Control+z');
  await expectClean(dash, plain);
  expect(await steps(page)).toBe(depth - 1);
});
