import type { Editor } from '@vector-studio/editor-core';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { ok, openStudio, RED } from '../v30-export/support.js';

// V-154 contract (docs/plans/viz-v154-find-replace-text-contract.md), V154-A06, with real mouse
// and keyboard input on the next-host studio page. Runs in playwright.v154-find-replace.config.ts.

type Hook = Readonly<{ editor: Editor }>;

const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const panel = (page: Page) => page.getByRole('search', { name: 'Find and replace' });
const find = (page: Page) => panel(page).getByRole('textbox', { name: 'Find', exact: true });
const replacement = (page: Page) => panel(page).getByRole('textbox', { name: 'Replace with' });
const button = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true });
const matchCase = (page: Page) => panel(page).getByRole('checkbox', { name: 'Match case' });
const where = (page: Page) => panel(page).getByRole('combobox', { name: 'Where' });
const status = (page: Page) => panel(page).getByRole('status');
const current = (page: Page) => page.getByTestId('find-current');

/** A text layer named `name` of 200 by 30 at a page point; the last one is the top one. */
const text = async (page: Page, name: string, words: string, x: number, y: number, more = {}) => {
  const id = await ok(page, {
    type: 'createText',
    frame: { x, y, width: 200, height: 30 },
    runs: [{ text: words, family: 'Arial', size: 20, color: { r: 0, g: 0, b: 0, a: 1 } }],
    sizing: 'fixed',
    ...more,
  });
  await ok(page, { type: 'setNodeProps', id, props: { name } });
  await ok(page, { type: 'setTool', tool: 'select' });
  await ok(page, { type: 'setSelection', ids: [] });
  return id;
};

const words = (page: Page, id: string) =>
  page.evaluate((key) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const node = editor.getSnapshot().document.nodes[key];
    return node?.type === 'text' ? node.runs.map((run) => run.text).join('') : null;
  }, id);

const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { selection, activePage, history, viewport, textEdit } = editor.getSnapshot();
    return {
      selection: [...selection],
      page: activePage,
      undo: history.undoDepth,
      camera: { ...viewport.position },
      zoom: viewport.zoom,
      editing: textEdit !== null,
    };
  });

/** Opens the studio with an empty panel: the canvas has the focus when it is ready (V-144). */
async function openByKey(page: Page) {
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+f');
  await expect(find(page)).toBeFocused();
}

/** An input method's key, then its half-made syllable. */
async function compose(cdp: CDPSession, composed: string) {
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key: 'Process',
    code: 'KeyG',
    windowsVirtualKeyCode: 229,
    nativeVirtualKeyCode: 229,
  });
  await cdp.send('Input.imeSetComposition', {
    text: composed,
    selectionStart: composed.length,
    selectionEnd: composed.length,
  });
}

test('Enter and Shift+Enter go through the matches of two pages', async ({ page }) => {
  await openStudio(page);
  const low = await text(page, 'Low', 'Pro plan and pro', 0, 100);
  const top = await text(page, 'Top', 'One Pro', 0, 0);
  const first = (await state(page)).page;
  const second = await ok(page, { type: 'addPage', name: 'Second' });
  await ok(page, { type: 'setActivePage', id: second });
  const other = await text(page, 'Other', 'my pro words', 0, 0);
  await ok(page, { type: 'setActivePage', id: first });
  const { undo } = await state(page);

  await openByKey(page);
  await expect(status(page)).toHaveText('');
  await page.keyboard.type('pro');
  await expect(status(page)).toHaveText('3 matches');
  await expect(current(page)).toHaveCount(0);
  expect((await state(page)).selection).toEqual([]);

  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('1 of 3');
  expect((await state(page)).selection).toEqual([top]);
  await expect(current(page)).toContainText('Top');
  await expect(current(page).locator('mark')).toHaveText('Pro');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('3 of 3');
  expect((await state(page)).selection).toEqual([low]);
  await expect(current(page)).toContainText('Pro plan and pro');
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('1 of 3');
  await page.keyboard.press('Shift+Enter');
  await expect(status(page)).toHaveText('3 of 3');

  // All pages: nothing is current and nothing moved; then the other page opens.
  await where(page).selectOption({ label: 'All pages' });
  await expect(status(page)).toHaveText('4 matches');
  await expect(find(page)).toBeFocused();
  expect(await state(page)).toMatchObject({ selection: [low], page: first });
  await page.keyboard.press('Shift+Enter');
  await expect(status(page)).toHaveText('4 of 4');
  expect(await state(page)).toMatchObject({ selection: [other], page: second });
  await button(page, 'Next match').click();
  await expect(status(page)).toHaveText('1 of 4');
  expect(await state(page)).toMatchObject({ selection: [top], page: first });
  await button(page, 'Previous match').click();
  expect(await state(page)).toMatchObject({ selection: [other], page: second, undo });

  await find(page).fill('nowhere');
  await expect(status(page)).toHaveText('No matches');
  await find(page).fill('plan');
  await where(page).selectOption({ label: 'This page' });
  await expect(status(page)).toHaveText('No matches');
});

test('Replace shows a match first, then replaces it and goes on', async ({ page }) => {
  await openStudio(page);
  const low = await text(page, 'Low', 'Pro and pro', 0, 100);
  const top = await text(page, 'Top', 'Pro', 0, 0);
  await openByKey(page);
  await page.keyboard.type('pro');
  await replacement(page).click();
  await page.keyboard.type('Pro Max');
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('1 of 3');
  expect(await words(page, top)).toBe('Pro');
  await expect(replacement(page)).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await words(page, top)).toBe('Pro Max');
  // The new words hold the old ones and stay in the list.
  await expect(status(page)).toHaveText('2 of 3');
  expect((await state(page)).selection).toEqual([low]);
  await button(page, 'Replace').click();
  expect(await words(page, low)).toBe('Pro Max and pro');
  await expect(status(page)).toHaveText('3 of 3');
  await button(page, 'Replace').click();
  expect(await words(page, low)).toBe('Pro Max and Pro Max');
  await expect(status(page)).toHaveText('Reached the end, 3 matches left');
  await expect(current(page)).toHaveCount(0);

  // The press left the focus in "Find", where Ctrl+Z takes back one replacement after another.
  await expect(find(page)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await words(page, low)).toBe('Pro Max and pro');
  await expect(status(page)).toHaveText('3 matches');
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await words(page, low)).toBe('Pro and pro');
  expect(await words(page, top)).toBe('Pro');
  // With none left it is the field's own: the document stays.
  const { undo } = await state(page);
  await page.keyboard.press('ControlOrMeta+z');
  expect((await state(page)).undo).toBe(undo);
});

test('Replace all is one step, taken back in the panel and on the canvas', async ({ page }) => {
  await openStudio(page);
  const low = await text(page, 'Low', 'Pro and pro', 0, 100);
  const top = await text(page, 'Top', 'Pro', 0, 0);
  const { undo } = await state(page);
  await openByKey(page);
  await page.keyboard.type('pro');
  await replacement(page).fill('Max');
  await button(page, 'Replace all').click();
  await expect(status(page)).toHaveText('Replaced 3 matches');
  expect([await words(page, low), await words(page, top)]).toEqual(['Max and Max', 'Max']);
  expect((await state(page)).undo).toBe(undo + 1);
  await expect(button(page, 'Replace all')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('ControlOrMeta+z');
  expect([await words(page, low), await words(page, top)]).toEqual(['Pro and pro', 'Pro']);
  await expect(status(page)).toHaveText('3 matches');

  // With the keyboard the focus stays on the button.
  await button(page, 'Replace all').focus();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('Replaced 3 matches');
  await expect(button(page, 'Replace all')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(canvas(page)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  expect([await words(page, low), await words(page, top)]).toEqual(['Pro and pro', 'Pro']);
});

test('Ctrl+Z after typing is the field’s, and a change of nothing does not count', async ({
  page,
}) => {
  await openStudio(page);
  const only = await text(page, 'Only', 'aaa', 0, 0);
  await openByKey(page);
  await page.keyboard.type('a');
  await replacement(page).fill('b');
  await button(page, 'Replace all').click();
  expect(await words(page, only)).toBe('bbb');
  const { undo } = await state(page);
  await find(page).click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(find(page)).toHaveValue('a');
  expect(await words(page, only)).toBe('bbb');
  expect((await state(page)).undo).toBe(undo);

  await find(page).fill('b');
  await replacement(page).fill('c');
  await button(page, 'Replace').click();
  await button(page, 'Replace').click();
  expect(await words(page, only)).toBe('cbb');
  await find(page).focus();
  // The same words again: no step, and the replacement before it is what Ctrl+Z takes back.
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('c');
  await button(page, 'Replace all').click();
  await expect(status(page)).toHaveText('Nothing to change');
  expect((await state(page)).undo).toBe(undo + 1);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await words(page, only)).toBe('cbb');
});

test('Match case, locked and hidden layers, and a refused command', async ({ page }) => {
  await openStudio(page);
  const locked = await text(page, 'Kept', 'pro', 0, 200);
  const hidden = await text(page, 'Secret', 'pro', 0, 100);
  const top = await text(page, 'Top', 'PRO', 0, 0);
  await ok(page, { type: 'setNodeProps', id: locked, props: { locked: true } });
  await ok(page, { type: 'setNodeProps', id: hidden, props: { visible: false } });
  await openByKey(page);
  await page.keyboard.type('pro');
  await expect(status(page)).toHaveText('3 matches');
  // A press on the words of the checkbox too leaves the focus in "Find".
  await panel(page).getByText('Match case').click();
  await expect(matchCase(page)).toBeChecked();
  await expect(find(page)).toBeFocused();
  await expect(status(page)).toHaveText('2 matches');
  await page.keyboard.press('Enter');
  expect((await state(page)).selection).toEqual([hidden]);
  await expect(current(page)).toContainText('Hidden');
  await page.keyboard.press('Enter');
  await expect(current(page)).toContainText('Locked');
  await expect(button(page, 'Replace')).toHaveAttribute('aria-disabled', 'true');
  await expect(button(page, 'Replace all')).toHaveAttribute('aria-disabled', 'false');
  // Enter in "Replace with" does nothing here, and neither does a press on the disabled button.
  await replacement(page).focus();
  await page.keyboard.press('Enter');
  await button(page, 'Replace').click({ force: true });
  await expect(find(page)).toBeFocused();
  await expect(status(page)).toHaveText('2 of 2');
  await replacement(page).fill('Max');
  await button(page, 'Replace all').click();
  await expect(status(page)).toHaveText(
    'Replaced 1 match, 1 not replaced: locked or from a variable',
  );
  expect(await words(page, hidden)).toBe('Max');
  expect(await words(page, locked)).toBe('pro');
  expect(await words(page, top)).toBe('PRO');

  const long = await text(page, 'Long', 'q'.repeat(9000), 0, 300);
  const { undo } = await state(page);
  await find(page).fill('q');
  await replacement(page).fill('qq');
  await button(page, 'Replace all').click();
  await expect(status(page)).toContainText('document.invalid-field');
  expect(await state(page)).toMatchObject({ undo });
  expect(await words(page, long)).toHaveLength(9000);
});

test('Replace passes over a locked first match, and stops when only locked ones are left', async ({
  page,
}) => {
  await openStudio(page);
  const free = await text(page, 'Free', 'pro', 0, 100);
  const locked = await text(page, 'Kept', 'pro', 0, 0);
  await ok(page, { type: 'setNodeProps', id: locked, props: { locked: true } });
  await openByKey(page);
  await page.keyboard.type('pro');
  await replacement(page).fill('Max');
  await button(page, 'Replace').click();
  await expect(status(page)).toHaveText('2 of 2');
  expect((await state(page)).selection).toEqual([free]);
  await button(page, 'Replace').click();
  await expect(status(page)).toHaveText('Reached the end, 1 match left');
  expect([await words(page, free), await words(page, locked)]).toEqual(['Max', 'pro']);
  await expect(button(page, 'Replace')).toHaveAttribute('aria-disabled', 'true');
  await expect(button(page, 'Replace all')).toHaveAttribute('aria-disabled', 'true');
});

test('a result line does not come back, and layouts keep their own keys', async ({ page }) => {
  await openStudio(page);
  const only = await text(page, 'Only', 'a b', 0, 0);
  await openByKey(page);
  await page.keyboard.type('a b');
  // A pasted tab is a space, as in the document.
  await replacement(page).fill('a\tb');
  await expect(replacement(page)).toHaveValue('a b');
  await button(page, 'Replace all').click();
  await expect(status(page)).toHaveText('Nothing to change');
  await replacement(page).fill('c');
  await button(page, 'Replace all').click();
  await expect(status(page)).toHaveText('Replaced 1 match');
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(status(page)).toHaveText('1 match');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  expect(await words(page, only)).toBe('c');
  await expect(status(page)).toHaveText('No matches');

  // Playwright types on a US layout; these are the events of other ones and of an input method.
  const press = (key: string, code: string, isComposing = false) =>
    replacement(page).evaluate(
      (input, init) => {
        const event = new KeyboardEvent('keydown', {
          ...init,
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        });
        input.dispatchEvent(event);
        return event.defaultPrevented;
      },
      { key, code, isComposing },
    );
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+z');
  await replacement(page).fill('d');
  await button(page, 'Replace all').click();
  expect(await words(page, only)).toBe('d');
  // German: Y is where Z is on a US layout, and Z where Y is.
  expect(await press('y', 'KeyZ')).toBe(false);
  expect(await words(page, only)).toBe('d');
  expect(await press('z', 'KeyY')).toBe(true);
  expect(await words(page, only)).toBe('a b');
  // Dvorak: F is on another key, and U where F is.
  await replacement(page).focus();
  expect(await press('u', 'KeyF')).toBe(false);
  await expect(replacement(page)).toBeFocused();
  // In a composition the browser's search stays closed and the composition goes on.
  expect(await press('Process', 'KeyF', true)).toBe(true);
  await expect(replacement(page)).toBeFocused();
  expect(await press('f', 'KeyY')).toBe(true);
  await expect(find(page)).toBeFocused();
});

test('the words an instance stores are found and replaced', async ({ page }) => {
  await openStudio(page);
  const label = await text(page, 'Label', 'Buy', 0, 0);
  const symbol = await ok(page, { type: 'createSymbol', ids: [label] });
  const instance = await ok(page, { type: 'createInstance', symbol });
  const runs = [{ text: 'Pro now', family: 'Arial', size: 20, color: RED }];
  await ok(page, { type: 'setInstanceText', id: instance, node: label, runs });
  await openByKey(page);
  await page.keyboard.type('pro');
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('1 of 1');
  expect((await state(page)).selection).toEqual([instance]);
  await replacement(page).fill('Max');
  await button(page, 'Replace').click();
  await expect(status(page)).toHaveText('Reached the end');
  const stored = await page.evaluate(
    ([id, key]) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const node = editor.getSnapshot().document.nodes[id!]!;
      return node.type === 'instance' ? node.textOverrides[key!]!.runs[0]!.text : null;
    },
    [instance, label],
  );
  expect(stored).toBe('Max now');
  expect(await words(page, label)).toBe('Buy');
});

test('Escape and Close give the keys back to the canvas', async ({ page }) => {
  await openStudio(page);
  const only = await text(page, 'Only', 'pro', 0, 0);
  await openByKey(page);
  await page.keyboard.type('pro');
  await page.keyboard.press('Enter');
  // A held Escape would clear the selection on the canvas.
  await page.keyboard.down('Escape');
  await page.keyboard.down('Escape');
  await page.keyboard.down('Escape');
  await page.keyboard.up('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(canvas(page)).toBeFocused();
  expect((await state(page)).selection).toEqual([only]);
  await page.keyboard.press('Escape');
  expect((await state(page)).selection).toEqual([]);

  // It opens empty.
  await openByKey(page);
  await expect(find(page)).toHaveValue('');
  await button(page, 'Close').click();
  await expect(panel(page)).toHaveCount(0);
  await expect(canvas(page)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  expect((await state(page)).selection).toEqual([only]);
  await openByKey(page);
  await button(page, 'Close').focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toHaveCount(0);
  await expect(canvas(page)).toBeFocused();
});

test('the key again selects the words of Find, from everywhere, held and rebound', async ({
  page,
}) => {
  await openStudio(page);
  await text(page, 'Only', 'pro', 0, 0);
  await openByKey(page);
  await page.keyboard.type('pro');
  const selected = () =>
    find(page).evaluate((input: HTMLInputElement) =>
      input.value.slice(input.selectionStart!, input.selectionEnd!),
    );
  // Whether the browser would have opened its own search.
  await page.evaluate(() => {
    const seen: boolean[] = [];
    (window as unknown as { __left: boolean[] }).__left = seen;
    window.addEventListener('keydown', (event) => {
      if (event.code === 'KeyF' && event.ctrlKey) seen.push(event.defaultPrevented);
    });
  });
  const places = [
    find(page),
    replacement(page),
    matchCase(page),
    where(page),
    ...['Previous match', 'Next match', 'Close', 'Replace', 'Replace all'].map((name) =>
      button(page, name),
    ),
    canvas(page),
  ];
  for (const place of places) {
    await place.focus();
    await page.keyboard.down('Control');
    await page.keyboard.down('f');
    await page.keyboard.down('f');
    await page.keyboard.up('f');
    await page.keyboard.up('Control');
    await expect(find(page)).toBeFocused();
    expect(await selected()).toBe('pro');
  }
  const left = await page.evaluate(() => (window as unknown as { __left: boolean[] }).__left);
  expect(left).toHaveLength(places.length * 2);
  expect(left).not.toContain(false);

  await ok(page, {
    type: 'setKeymap',
    bindings: [
      { chord: 'Mod+F', action: null },
      { chord: 'Alt+J', action: 'showFind' },
    ],
  });
  await button(page, 'Next match').focus();
  await page.keyboard.press('Alt+j');
  await expect(find(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+j');
  await expect(find(page)).toBeFocused();
});

test('opening ends text edit mode and keeps the typed words', async ({ page }) => {
  await openStudio(page);
  const only = await text(page, 'Only', 'pro', 0, 0);
  const edit = async () => {
    await canvas(page).focus();
    await ok(page, { type: 'enterTextEdit', id: only });
    await expect.poll(async () => (await state(page)).editing).toBe(true);
    await page.keyboard.press('End');
  };
  await edit();
  await page.keyboard.type(' plan');
  await page.keyboard.press('ControlOrMeta+f');
  await expect(find(page)).toBeFocused();
  expect((await state(page)).editing).toBe(false);
  expect(await words(page, only)).toBe('pro plan');
  await page.keyboard.type('plan');
  await expect(status(page)).toHaveText('1 match');
  await page.keyboard.press('Escape');

  // During a composition, which is committed.
  await edit();
  const cdp = await page.context().newCDPSession(page);
  await compose(cdp, '하');
  await page.keyboard.press('ControlOrMeta+f');
  await expect(find(page)).toBeFocused();
  expect((await state(page)).editing).toBe(false);
  expect(await words(page, only)).toBe('pro plan하');
  await expect(find(page)).toHaveValue('');

  // With the panel open, words typed on the canvas are there before a replacement.
  await page.keyboard.type('pro');
  await replacement(page).fill('Max');
  await edit();
  await page.keyboard.type(' pro');
  await button(page, 'Replace all').click();
  await expect(status(page)).toHaveText('Replaced 2 matches');
  expect(await words(page, only)).toBe('Max plan하 Max');
  expect((await state(page)).editing).toBe(false);
});

test('Korean words through an input method', async ({ page }) => {
  await openStudio(page);
  const only = await text(page, 'Only', '가격 안내, 가격표', 0, 0);
  await openByKey(page);
  const cdp = await page.context().newCDPSession(page);
  await compose(cdp, '가');
  await expect(status(page)).toHaveText('2 matches');
  // The Enter that an input method takes moves nothing.
  await find(page).evaluate((input) =>
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
    ),
  );
  await expect(status(page)).toHaveText('2 matches');
  await cdp.send('Input.insertText', { text: '가' });
  await compose(cdp, '격');
  await cdp.send('Input.insertText', { text: '격' });
  await expect(find(page)).toHaveValue('가격');
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('1 of 2');
  await replacement(page).click();
  await compose(cdp, '요금');
  await cdp.send('Input.insertText', { text: '요금' });
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('1 of 1');
  expect(await words(page, only)).toBe('요금 안내, 가격표');
});

test('the command search opens it, and nothing opens over a dialog', async ({ page }) => {
  await openStudio(page);
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+/');
  await page.keyboard.type('find and');
  await expect(page.getByTestId('command-showFind')).toContainText('Find and replace text');
  // Over the dialog the key opens nothing.
  await ok(page, { type: 'runAction', action: 'showFind' });
  await page.waitForTimeout(100);
  await expect(panel(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('command-dialog')).toBeHidden();
  await expect(find(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(canvas(page)).toBeFocused();
});

test('the names, the roles and the order of the Tab key', async ({ page }) => {
  await openStudio(page);
  await openByKey(page);
  const order = [
    find(page),
    button(page, 'Previous match'),
    button(page, 'Next match'),
    button(page, 'Close'),
    replacement(page),
    button(page, 'Replace'),
    button(page, 'Replace all'),
    matchCase(page),
    where(page),
  ];
  for (const [index, control] of order.entries()) {
    if (index > 0) await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
  }
  await expect(where(page).getByRole('option')).toHaveText(['This page', 'All pages']);
  await expect(where(page)).toHaveValue('page');
  await expect(matchCase(page)).not.toBeChecked();
});

test('a press in the panel leaves the focus in a field', async ({ page }) => {
  await openStudio(page);
  const only = await text(page, 'Only', 'pro pro', 0, 0);
  await openByKey(page);
  // Disabled buttons, with nothing to find.
  for (const name of ['Previous match', 'Next match', 'Replace', 'Replace all']) {
    await expect(button(page, name)).toHaveAttribute('aria-disabled', 'true');
    await button(page, name).click({ force: true });
    await expect(find(page)).toBeFocused();
  }
  await page.keyboard.type('pro');
  await replacement(page).click();
  await expect(replacement(page)).toBeFocused();
  await page.keyboard.type('Max');
  const box = (await panel(page).boundingBox())!;
  const presses = [
    () => button(page, 'Next match').click(),
    () => button(page, 'Previous match').click(),
    () => matchCase(page).click(),
    () => status(page).click(),
    () => page.mouse.click(box.x + box.width / 2, box.y + box.height - 2),
  ];
  for (const press of presses) {
    await replacement(page).focus();
    await press();
    // Longer than the canvas takes to ask for the focus after a press (V-57).
    await page.waitForTimeout(150);
    await expect(find(page)).toBeFocused();
  }
  // So Enter is the panel's, and does not open the selected text.
  await page.keyboard.press('Enter');
  expect(await state(page)).toMatchObject({ selection: [only], editing: false });
  await where(page).selectOption({ label: 'All pages' });
  await expect(find(page)).toBeFocused();
  // Chosen with the keyboard, the menu keeps the focus.
  await where(page).focus();
  await page.keyboard.press('ArrowUp');
  await expect(where(page)).toHaveValue('page');
  await expect(where(page)).toBeFocused();
});

test('a held Enter replaces once', async ({ page }) => {
  await openStudio(page);
  const only = await text(page, 'Only', 'a a a', 0, 0);
  await openByKey(page);
  await page.keyboard.type('a');
  await page.keyboard.press('Enter');
  await replacement(page).fill('b');
  for (const place of [replacement(page), button(page, 'Replace')]) {
    await place.focus();
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
  }
  expect(await words(page, only)).toBe('b b a');
});

test('a match outside the canvas comes to its centre at the same zoom', async ({ page }, info) => {
  await openStudio(page);
  await text(page, 'Far', 'Pro far away', 5000, 3000);
  await text(page, 'Near', 'Our Pro plan costs less than you think it does today', 0, 0);
  await ok(page, { type: 'setViewport', camera: { position: { x: -100, y: -200 }, zoom: 1.5 } });
  await openByKey(page);
  await page.keyboard.type('pro');
  await page.keyboard.press('Enter');
  expect(await state(page)).toMatchObject({ camera: { x: -100, y: -200 }, zoom: 1.5 });
  await page.screenshot({ path: info.outputPath('find-replace.png') });
  await page.keyboard.press('Enter');
  const size = (await canvas(page).boundingBox())!;
  const { camera, zoom } = await state(page);
  expect(zoom).toBe(1.5);
  expect(camera.x + size.width / 2 / zoom).toBeCloseTo(5100, 0);
  expect(camera.y + size.height / 2 / zoom).toBeCloseTo(3015, 0);
});

test('the matches follow the document', async ({ page }) => {
  await openStudio(page);
  const low = await text(page, 'Low', 'pro', 0, 100);
  const top = await text(page, 'Top', 'pro', 0, 0);
  await openByKey(page);
  await page.keyboard.type('pro');
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('1 of 2');
  await ok(page, { type: 'deleteNodes', ids: [top] });
  await expect(status(page)).toHaveText('1 match');
  await find(page).focus();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('1 of 1');
  expect((await state(page)).selection).toEqual([low]);
  const matches = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.query({ type: 'findText', find: 'PRO' });
  });
  expect(matches).toEqual([
    expect.objectContaining({ id: low, start: 0, end: 3, hidden: false, blocked: null }),
  ]);
});
