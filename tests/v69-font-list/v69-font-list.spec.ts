import type { Command, Editor, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-69 contract (docs/plans/viz-v69-font-list-contract.md), V69-A3 to A5: choosing a font from the
// list in the studio. Runs in playwright.v69-font-list.config.ts.

type Hook = Readonly<{
  editor: Editor;
  text: Readonly<{ registerTestFont(family?: string): Promise<'loaded' | 'error'> }>;
}>;
type Stub = { queryLocalFonts?: unknown; __fontCalls?: number };

/** A web font registered by the test, so one listed family is the same on every machine. */
const FAMILY = 'Vector Test Sans';

async function run(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const value = (window as unknown as { __p5Host: Hook }).__p5Host.editor.execute(
      JSON.parse(text) as Command,
    );
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** A selected text node "Hello world" in Arial, with the test font registered. */
async function open(page: Page): Promise<string> {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.locator('canvas[data-text-edit-focus]')).toBeVisible();
  const loaded = await page.evaluate(
    (family) => (window as unknown as { __p5Host: Hook }).__p5Host.text.registerTestFont(family),
    FAMILY,
  );
  expect(loaded).toBe('loaded');
  const [id] = await run(page, {
    type: 'createText',
    frame: { x: 100, y: 100, width: 0, height: 0 },
    runs: [
      { text: 'Hello world', family: 'Arial', size: 40, color: { r: 0.5, g: 0.5, b: 0.5, a: 1 } },
    ],
    sizing: 'autoWidth',
  });
  await run(page, { type: 'setTool', tool: 'select' });
  await run(page, { type: 'setSelection', ids: [id!] });
  return id!;
}

const state = (page: Page, id: string) =>
  page.evaluate((nodeId) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { textEdit } = editor.getSnapshot();
    const node = editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
    return {
      runs: node.runs.map((entry) => `${entry.text}|${entry.family}`),
      width: node.frame.width,
      range: textEdit === null ? null : [textEdit.anchor, textEdit.focus],
    };
  }, id);

const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement as HTMLElement;
    return active.getAttribute('aria-label') ?? active.tagName.toLowerCase();
  });

const field = (page: Page) => page.getByRole('combobox', { name: 'Font family' });
const button = (page: Page) => page.getByTestId('font-list-button');
const list = (page: Page) => page.getByTestId('font-list');
const row = (page: Page, family: string) =>
  page.locator(`[data-testid="font-option"][data-family="${family}"]`);
const active = (page: Page) => list(page).locator('[data-active]');

/** Replaces the browser's own list of installed fonts, which would ask for a permission. */
const stub = (
  page: Page,
  answer: 'many' | 'other' | 'earlier' | 'refused' | 'empty',
  { granted = false, delay = 0 } = {},
) =>
  page.addInitScript(
    ([kind, allowed, wait]) => {
      const scope = window as unknown as Stub;
      scope.queryLocalFonts = async () => {
        scope.__fontCalls = (scope.__fontCalls ?? 0) + 1;
        await new Promise((resolve) => setTimeout(resolve, wait));
        if (kind === 'refused') throw new DOMException('no', 'NotAllowedError');
        if (kind === 'empty') return [];
        if (kind === 'earlier') return [{ family: 'Test Sans Other' }];
        if (kind === 'other') return [{ family: 'Vector Tested' }];
        return Array.from({ length: 1200 }, (_, index) => ({
          family: `Local ${String(Math.floor(index / 2)).padStart(3, '0')}`,
        }));
      };
      navigator.permissions.query = () =>
        Promise.resolve({ state: allowed ? 'granted' : 'prompt' } as PermissionStatus);
    },
    [answer, granted, delay] as const,
  );

test('a font chosen by click changes the text in one step', async ({ page }) => {
  await stub(page, 'many');
  const id = await open(page);
  const before = await state(page, id);
  await button(page).click();
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(list(page).getByRole('group', { name: 'In this document' })).toContainText('Arial');
  // The page's own web font is listed, and no request for the installed ones was made.
  await expect(row(page, FAMILY)).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as Stub).__fontCalls ?? 0)).toBe(0);

  await row(page, FAMILY).click();
  await expect(list(page)).toHaveCount(0);
  const after = await state(page, id);
  expect(after.runs).toEqual([`Hello world|${FAMILY}`]);
  expect(Math.abs(after.width - before.width)).toBeGreaterThan(1);
  await expect(field(page)).toHaveValue(FAMILY);
  await expect.poll(() => focused(page)).not.toBe('Show fonts');
  await page.keyboard.press('Control+z');
  expect(await state(page, id)).toEqual(before);
});

test('text editing goes on after a choice, with one step for a typed draft', async ({ page }) => {
  const id = await open(page);
  await run(page, { type: 'enterTextEdit', id, anchor: 0 });
  await run(page, { type: 'setTextSelection', anchor: 0, focus: 5 });
  await button(page).click();
  // A draft that is itself a listed font must not be committed on the way to the choice.
  await field(page).fill('vector test');
  await field(page).fill(FAMILY.toLowerCase());
  await row(page, FAMILY).click();
  await expect.poll(() => focused(page)).toBe('Text input');
  expect(await state(page, id)).toMatchObject({
    runs: [`Hello|${FAMILY}`, ' world|Arial'],
    range: [0, 5],
  });
  await page.keyboard.press('Control+z');
  expect((await state(page, id)).runs).toEqual(['Hello world|Arial']);
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.type('Bye');
  expect((await state(page, id)).runs).toEqual([`Bye|${FAMILY}`, ' world|Arial']);
});

test('choosing by keyboard, filtering and Escape', async ({ page }) => {
  const id = await open(page);
  await field(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(list(page)).toBeVisible();
  await expect(active(page)).toHaveAttribute('data-family', 'Arial');
  await page.keyboard.type('test sa');
  await expect(active(page)).toHaveAttribute('data-family', FAMILY);
  await expect(page.getByTestId('font-option')).toHaveCount(1);
  await expect(page.getByTestId('font-use')).toHaveText('Use "test sa"');
  await page.keyboard.press('Escape');
  await expect(list(page)).toHaveCount(0);
  await expect(field(page)).toHaveValue('Arial');

  // Enter takes the first match, and focus stays in the field.
  await field(page).fill('test sa');
  await page.keyboard.press('Enter');
  expect((await state(page, id)).runs).toEqual([`Hello world|${FAMILY}`]);
  await expect(field(page)).toBeFocused();
  await expect(list(page)).toHaveCount(0);

  // The arrow keys reach the row that uses the text as typed.
  await field(page).fill('Vector Test');
  await page.keyboard.press('ArrowDown');
  await expect(active(page)).toHaveAttribute('data-testid', 'font-use');
  await page.keyboard.press('Enter');
  expect((await state(page, id)).runs).toEqual(['Hello world|Vector Test']);
  await button(page).click();
  await expect(row(page, 'Vector Test')).toContainText('Missing');
});

test('the caption opens nothing and keeps the text edit selection', async ({ page }) => {
  const id = await open(page);
  await run(page, { type: 'enterTextEdit', id, anchor: 0 });
  await run(page, { type: 'setTextSelection', anchor: 0, focus: 5 });
  await page.locator('[data-caption]', { hasText: 'Family' }).click();
  await expect(field(page)).toBeFocused();
  await expect(list(page)).toHaveCount(0);
  expect((await state(page, id)).range).toEqual([0, 5]);
});

test('leaving the field drops a search and commits a name', async ({ page }) => {
  const id = await open(page);
  const canvas = page.locator('[data-testid="canvas-host"] canvas');
  await field(page).fill('test sa');
  await canvas.click({ position: { x: 120, y: 120 } });
  await expect(list(page)).toHaveCount(0);
  await expect(field(page)).toHaveValue('Arial');
  expect((await state(page, id)).runs).toEqual(['Hello world|Arial']);
  await field(page).fill('No Such Font Here');
  await page.locator('.vs-pages h2').click();
  expect((await state(page, id)).runs).toEqual(['Hello world|No Such Font Here']);
});

test('a window blur and a composition decide nothing', async ({ page }) => {
  const id = await open(page);
  await run(page, { type: 'enterTextEdit', id, anchor: 0 });
  await run(page, { type: 'setTextSelection', anchor: 0, focus: 5 });
  await button(page).click();
  await field(page).fill(FAMILY);
  const before = await state(page, id);
  // As the browser sends it when the window loses focus: the field is still the active element.
  await field(page).evaluate((element) => {
    element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
  await field(page).evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }),
    );
    // Safari's form.
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, keyCode: 229 }),
    );
  });
  await page.waitForTimeout(50);
  await expect(list(page)).toBeVisible();
  await expect(field(page)).toHaveValue(FAMILY);
  expect(await state(page, id)).toEqual(before);
  expect(before.range).toEqual([0, 5]);
});

test('all installed fonts on request, by click and by keyboard', async ({ page }) => {
  await stub(page, 'many');
  const id = await open(page);
  await button(page).click();
  await page.getByTestId('font-installed').click();
  await expect(row(page, 'Local 599')).toHaveCount(1);
  await expect(field(page)).toBeFocused();
  await expect(page.getByTestId('font-installed')).toHaveCount(0);
  await field(page).fill('599');
  await page.keyboard.press('Enter');
  expect((await state(page, id)).runs).toEqual(['Hello world|Local 599']);

  await page.reload();
  await open(page);
  await field(page).focus();
  await page.keyboard.press('ArrowDown');
  await field(page).fill('zzz');
  await page.keyboard.press('ArrowDown');
  await expect(active(page)).toHaveAttribute('data-testid', 'font-installed');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('font-installed')).toHaveCount(0);
  await field(page).fill('local 00');
  await expect(page.getByTestId('font-option')).toHaveCount(10);
});

test('an earlier permission loads the installed fonts on opening', async ({ page }) => {
  await stub(page, 'many', { granted: true });
  await open(page);
  await button(page).click();
  await expect(row(page, 'Local 000')).toHaveCount(1);
  await expect(page.getByTestId('font-installed')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as Stub).__fontCalls)).toBe(1);
});

test('fonts that arrive late keep the highlighted row', async ({ page }) => {
  await stub(page, 'many', { granted: true, delay: 700 });
  const id = await open(page);
  await field(page).focus();
  await page.keyboard.press('ArrowDown');
  while ((await active(page).getAttribute('data-family')) !== FAMILY) {
    await page.keyboard.press('ArrowUp');
  }
  await expect(row(page, 'Local 000')).toHaveCount(1);
  await expect(active(page)).toHaveAttribute('data-family', FAMILY);
  // Highlighted without typing, Enter takes the row.
  await page.keyboard.press('Enter');
  expect((await state(page, id)).runs).toEqual([`Hello world|${FAMILY}`]);
});

test('fonts that arrive late keep what a typed text highlighted', async ({ page }) => {
  await stub(page, 'earlier', { granted: true, delay: 700 });
  const id = await open(page);
  await field(page).fill('test sa');
  await expect(active(page)).toHaveAttribute('data-family', FAMILY);
  // The new font starts with the text, so it is listed first.
  await expect(page.getByTestId('font-option').first()).toHaveText(/^Test Sans Other/u);
  await expect(active(page)).toHaveAttribute('data-family', FAMILY);
  await page.keyboard.press('Enter');
  expect((await state(page, id)).runs).toEqual([`Hello world|${FAMILY}`]);
});

test('late fonts do not turn a typed name into another font', async ({ page }) => {
  await stub(page, 'earlier', { granted: true, delay: 700 });
  const id = await open(page);
  await field(page).fill('Sans Ot');
  await expect(active(page)).toHaveCount(0);
  await expect(row(page, 'Test Sans Other')).toHaveCount(1);
  await expect(active(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  expect((await state(page, id)).runs).toEqual(['Hello world|Arial']);
  // Typing makes it a search.
  await page.keyboard.type('h');
  await page.keyboard.press('Enter');
  expect((await state(page, id)).runs).toEqual(['Hello world|Test Sans Other']);
});

test('a highlighted row that the late fonts leave out is not replaced', async ({ page }) => {
  await stub(page, 'other', { delay: 700 });
  const id = await open(page);
  await field(page).fill('vector test');
  await page.keyboard.press('ArrowDown');
  await expect(active(page)).toHaveAttribute('data-testid', 'font-use');
  // Asked twice, the browser is called once; its answer removes the highlighted row.
  await page.keyboard.press('ArrowDown');
  await expect(active(page)).toHaveAttribute('data-testid', 'font-installed');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Vector Tested')).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as Stub).__fontCalls)).toBe(1);
  await expect(active(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  expect((await state(page, id)).runs).toEqual(['Hello world|Arial']);
  await expect(list(page)).toBeVisible();
  // The arrow keys start again from the top.
  await page.keyboard.press('ArrowDown');
  await expect(active(page)).toHaveAttribute('data-index', '0');
});

test('Enter on an unchanged field, and a highlight that is left', async ({ page }) => {
  const id = await open(page);
  await field(page).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(list(page)).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  // Past Arial's row among all fonts, which follows the one of the document.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(active(page)).not.toHaveAttribute('data-family', 'Arial');
  await page.locator('.vs-pages h2').click();
  await expect(list(page)).toHaveCount(0);
  expect((await state(page, id)).runs).toEqual(['Hello world|Arial']);

  // A search whose list was closed: Enter opens it again, and Escape restores the field.
  await field(page).fill('test sa');
  await page.setViewportSize({ width: 1270, height: 900 });
  await expect(list(page)).toHaveCount(0);
  await field(page).press('Enter');
  await expect(active(page)).toHaveAttribute('data-family', FAMILY);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(list(page)).toHaveCount(0);
  await field(page).press('Escape');
  await expect(field(page)).toHaveValue('Arial');
  expect((await state(page, id)).runs).toEqual(['Hello world|Arial']);
});

for (const [answer, note] of [
  ['refused', 'Allow them in the site settings'],
  ['empty', 'did not list the fonts'],
] as const) {
  test(`a request that is ${answer} keeps the list and says so`, async ({ page }) => {
    await stub(page, answer);
    await open(page);
    await button(page).click();
    await page.getByTestId('font-installed').click();
    await expect(page.getByTestId('font-note')).toContainText(note);
    await expect(row(page, FAMILY)).toHaveCount(1);
    await expect(page.getByTestId('font-installed')).toHaveCount(1);
  });
}

test('the list stays inside a short window', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await open(page);
  await button(page).click();
  await expect(list(page)).toBeVisible();
  const box = (await list(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(1280);
  expect(box.y + box.height).toBeLessThanOrEqual(420);
  // Its own scrolling keeps it open; the panel's closes it.
  await list(page).evaluate((element) => element.scrollTo(0, 60));
  await page.waitForTimeout(50);
  await expect(list(page)).toBeVisible();
  await page.locator('.vs-right').evaluate((element) => element.scrollBy(0, 40));
  await expect(list(page)).toHaveCount(0);
});

test('the browser lists the installed fonts once it is allowed to', async ({ page, context }) => {
  test.skip(test.info().project.name === 'smoke', 'needs the real font list of a desktop browser');
  await context.grantPermissions(['local-fonts']);
  await open(page);
  await button(page).click();
  await expect(page.getByTestId('font-installed')).toHaveCount(0);
  const listed = await page.getByTestId('font-option').count();
  const fonts = await page.evaluate(async () => {
    const all = await (
      window as unknown as { queryLocalFonts(): Promise<{ family: string }[]> }
    ).queryLocalFonts();
    return [...new Set(all.map((font) => font.family))];
  });
  test.info().annotations.push({ type: 'fonts', description: `${fonts.length}: ${fonts.join()}` });
  expect(fonts.length).toBeGreaterThan(20);
  expect(listed).toBeGreaterThanOrEqual(fonts.length);
});
