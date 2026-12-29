import { expect, test, type Page } from '@playwright/test';
import type { TextNodeV8 } from '@vector-studio/editor-core';
import { open, run, setup, type Hook } from '../support/text-style-page.js';

// V161-K9 and V161-A17 (V-163): the Link row of the Text section takes no height until it is needed.
// Runs in playwright.v161-text.config.ts. No test here uses the clipboard.

const button = (page: Page) => page.getByTestId('text-link-button');
const field = (page: Page) => page.getByTestId('text-link');
const ADDRESS = 'https://example.com';
const SENTENCE = 'Enter a web address or an email address.';

const state = (page: Page, id: string) =>
  page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { textEdit } = editor.getSnapshot();
    const node = editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
    return {
      links: node.runs.map(({ text, link }) => [text, link ?? '']),
      range: textEdit === null ? null : [textEdit.anchor, textEdit.focus],
    };
  }, id);

/** The studio with one selected text "HHHH", outside text edit mode. */
async function selected(page: Page): Promise<string> {
  const id = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [id] });
  return id;
}

const expectHidden = async (page: Page) => {
  await expect(field(page)).toHaveCount(0);
  await expect(button(page)).toHaveAttribute('aria-expanded', 'false');
};
const expectShown = async (page: Page) => {
  await expect(field(page)).toBeVisible();
  await expect(button(page)).toHaveAttribute('aria-expanded', 'true');
};

test('V161-A17 the button opens and closes the field', async ({ page }) => {
  const errors = await open(page);
  await selected(page);
  await expectHidden(page);
  await expect(button(page)).toHaveAccessibleName('Add or edit link');
  await expect(button(page)).toHaveAttribute('title', 'Add or edit link');
  await expect(button(page)).not.toHaveAttribute('aria-pressed');
  const panel = page.getByTestId('property-panel');
  await panel.screenshot({ path: test.info().outputPath('closed.png') });
  // The seven buttons stand on one line.
  const tops = await page
    .getByRole('group', { name: 'Text formatting' })
    .getByRole('button')
    .evaluateAll((all) => all.map((each) => each.getBoundingClientRect().y));
  expect(tops).toHaveLength(7);
  expect(new Set(tops).size).toBe(1);

  await button(page).click();
  await expectShown(page);
  await expect(field(page)).toBeFocused();
  await panel.screenshot({ path: test.info().outputPath('open.png') });
  await button(page).click();
  await expectHidden(page);

  for (const key of ['Enter', 'Space']) {
    await button(page).focus();
    await page.keyboard.press(key);
    await expectShown(page);
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(button(page)).toBeFocused();
    await page.keyboard.press(key);
    await expectHidden(page);
    await expect(button(page)).toBeFocused();
  }
  expect(errors).toEqual([]);
});

test('V161-A17 a range in text edit mode stays', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  await run(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  await button(page).click();
  await expect(field(page)).toBeFocused();
  expect((await state(page, id)).range).toEqual([1, 3]);
  await button(page).click();
  await expectHidden(page);
  expect((await state(page, id)).range).toEqual([1, 3]);
  // The focus is back at the text: what is typed replaces the range.
  await page.keyboard.type('x');
  await expect.poll(async () => (await state(page, id)).links).toEqual([['HxH', '']]);

  // By a key too, with the focus on the button after closing.
  await run(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  await button(page).press('Enter');
  await expect(field(page)).toBeFocused();
  expect((await state(page, id)).range).toEqual([1, 3]);
  await button(page).press('Enter');
  await expectHidden(page);
  await expect(button(page)).toBeFocused();
  expect((await state(page, id)).range).toEqual([1, 3]);

  // Opened, the row stays for another range and outside text edit mode.
  await run(page, { type: 'enterTextEdit', id, anchor: 0, focus: 2 });
  await button(page).click();
  await run(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  await expectShown(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [id] });
  await expectShown(page);
  expect(errors).toEqual([]);
});

test('V161-A17 the press that follows an address, and a refused text', async ({ page }) => {
  const errors = await open(page);
  const id = await selected(page);
  await button(page).click();
  await field(page).fill('example.com');
  await button(page).click();
  await expect(field(page)).toHaveValue(ADDRESS);
  await expect(field(page)).toBeFocused();
  expect((await state(page, id)).links).toEqual([['HHHH', ADDRESS]]);
  // The row stays opened without the link.
  await run(page, { type: 'undo' });
  await expect(field(page)).toHaveValue('');
  await field(page).fill('ftp://a.b');
  await field(page).press('Enter');
  await expect(page.getByText(SENTENCE)).toBeVisible();
  await button(page).click();
  await expectHidden(page);
  await expect(page.getByText(SENTENCE)).toHaveCount(0);
  await button(page).click();
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toHaveAttribute('aria-invalid', 'false');
  expect((await state(page, id)).links).toEqual([['HHHH', '']]);
  expect(errors).toEqual([]);
});

test('V161-A17 a link shows the row by itself', async ({ page }) => {
  const errors = await open(page);
  const id = await selected(page);
  await expectHidden(page);
  const link = (start: number, end: number, value: string | null) =>
    run(page, { type: 'setTextStyle', id, start, end, style: { link: value } });
  for (const [end, shown] of [
    [4, ADDRESS],
    [2, ''],
  ] as const) {
    await link(0, end, ADDRESS);
    await expectShown(page);
    await expect(field(page)).toHaveValue(shown);
    await button(page).click();
    await expect(field(page)).toBeFocused();
    await expectShown(page);
    await link(0, 4, null);
    await expectHidden(page);
  }
  await link(0, 2, ADDRESS);
  // A caret in the link, and one outside it.
  await run(page, { type: 'enterTextEdit', id, anchor: 1 });
  await expectShown(page);
  await expect(field(page)).toBeDisabled();
  await run(page, { type: 'enterTextEdit', id, anchor: 4 });
  await expectHidden(page);

  // Taken off with the field, the link leaves the row and the focus.
  await run(page, { type: 'enterTextEdit', id, anchor: 0, focus: 2 });
  await field(page).fill('');
  await field(page).press('Enter');
  expect((await state(page, id)).links).toEqual([['HHHH', '']]);
  await expectShown(page);
  await expect(field(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test('V161-A17 another selection closes the row', async ({ page }) => {
  const errors = await open(page);
  const id = await selected(page);
  const [other] = await run(page, {
    type: 'createText',
    frame: { x: 200, y: 400, width: 0, height: 0 },
    runs: [{ text: 'Two', family: 'Arial', size: 20, color: { r: 0, g: 0, b: 0, a: 1 } }],
    sizing: 'autoWidth',
  });
  await run(page, { type: 'setSelection', ids: [id] });
  await button(page).click();
  await expectShown(page);
  await run(page, { type: 'setSelection', ids: [other!] });
  await expectHidden(page);
  await run(page, { type: 'setSelection', ids: [id] });
  await expectHidden(page);
  expect(errors).toEqual([]);
});

test('V161-A17 the button is off where the field is', async ({ page }) => {
  const errors = await open(page);
  const id = await selected(page);
  const isOff = async () => {
    await expect(button(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(button(page)).toHaveCSS('opacity', '0.4');
    // Playwright waits for `aria-disabled` to end before a plain click.
    await button(page).click({ force: true });
    await expectHidden(page);
  };
  await expect(button(page)).not.toHaveAttribute('aria-disabled');
  await expect(button(page)).toHaveCSS('opacity', '1');

  await run(page, { type: 'enterTextEdit', id, anchor: 2 });
  await isOff();
  expect((await state(page, id)).range).toEqual([2, 2]);
  await page.keyboard.type('x');
  await expect.poll(async () => (await state(page, id)).links).toEqual([['HHxHH', '']]);

  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setLayerState', ids: [id], locked: true });
  await run(page, { type: 'setSelection', ids: [id] });
  await isOff();
  await run(page, { type: 'setLayerState', ids: [id], locked: false });
  const [copy] = await run(page, { type: 'duplicateNodes', ids: [id] });
  await run(page, { type: 'setSelection', ids: [id, copy!] });
  await isOff();
  await run(page, { type: 'setSelection', ids: [id] });
  await run(page, { type: 'setText', id, start: 0, end: 5, text: '' });
  await isOff();
  expect(errors).toEqual([]);
});

test('V161-A17 the button that is off leaves a row that shows', async ({ page }) => {
  const errors = await open(page);
  const id = await selected(page);
  const isOff = async (value: string) => {
    await expect(button(page)).toHaveAttribute('aria-disabled', 'true');
    await button(page).click({ force: true });
    await expectShown(page);
    await expect(field(page)).toBeDisabled();
    await expect(field(page)).toHaveValue(value);
  };
  // An opened row, at a caret and on a locked text.
  await button(page).click();
  await expectShown(page);
  await run(page, { type: 'enterTextEdit', id, anchor: 2 });
  await isOff('');
  expect((await state(page, id)).range).toEqual([2, 2]);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setLayerState', ids: [id], locked: true });
  await run(page, { type: 'setSelection', ids: [id] });
  await isOff('');
  await run(page, { type: 'setLayerState', ids: [id], locked: false });

  // Two texts with one link, and with two.
  await run(page, { type: 'setTextStyle', id, start: 0, end: 4, style: { link: ADDRESS } });
  const [copy] = await run(page, { type: 'duplicateNodes', ids: [id] });
  await run(page, { type: 'setSelection', ids: [id, copy!] });
  await isOff(ADDRESS);
  await run(page, {
    type: 'setTextStyle',
    id: copy!,
    start: 0,
    end: 4,
    style: { link: 'https://other.com' },
  });
  await isOff('');
  await expect(field(page)).toHaveAttribute('placeholder', 'mixed');
  expect(errors).toEqual([]);
});
