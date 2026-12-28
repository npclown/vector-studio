import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-57 contract (docs/plans/viz-v57-canvas-focus-contract.md): in the studio, shortcuts work right
// after a pointer press on a panel, while fields, menus and keyboard use of buttons keep focus.
// Runs in playwright.v57-canvas-focus.config.ts.

type Hook = Readonly<{ editor: Editor }>;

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

/** Two rectangles, both selected, with their left edges at 100 and 180. */
async function open(page: Page): Promise<readonly string[]> {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.locator('canvas[data-text-edit-focus]')).toBeVisible();
  const ids: string[] = [];
  for (const [x, y] of [
    [100, 100],
    [180, 200],
  ] as const) {
    ids.push(
      ...(await run(page, {
        type: 'createRectangle',
        frame: { x, y, width: 60, height: 40 },
      })),
    );
  }
  await run(page, { type: 'setSelection', ids });
  return ids;
}

const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, selection, textEdit } = editor.getSnapshot();
    const nodes = Object.values(document.nodes) as { frame: { x: number }; name: string }[];
    return {
      x: nodes.map((node) => node.frame.x).sort((a, b) => a - b),
      count: nodes.length,
      selected: selection.length,
      editing: textEdit !== null,
    };
  });

/** What has focus: a test ID, else a tag name. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement as HTMLElement;
    return active.dataset.testid ?? active.tagName.toLowerCase();
  });

test('undo and redo work right after a panel button', async ({ page }) => {
  await open(page);
  await page.getByTestId('align-left').click();
  expect((await state(page)).x).toEqual([100, 100]);
  await page.keyboard.press('Control+z');
  expect((await state(page)).x).toEqual([100, 180]);
  await page.keyboard.press('Control+Shift+z');
  expect((await state(page)).x).toEqual([100, 100]);
  expect(await focused(page)).toBe('canvas');
});

test('shortcuts work after a layer row, an empty part of a panel and a disabled button', async ({
  page,
}) => {
  const [first] = await open(page);
  await page.getByTestId(`layer-name-${first!}`).click();
  expect((await state(page)).selected).toBe(1);
  await page.keyboard.press('Delete');
  expect((await state(page)).count).toBe(1);

  await page.locator('.vs-pages h2').click();
  await page.keyboard.press('Control+z');
  expect((await state(page)).count).toBe(2);

  await run(page, { type: 'setSelection', ids: [first!] });
  await expect(page.getByTestId('distribute-horizontal')).toBeDisabled();
  await page.getByTestId('zoom').focus();
  await page.getByTestId('distribute-horizontal').click({ force: true });
  await expect.poll(() => focused(page)).toBe('canvas');
  await page.keyboard.press('Delete');
  expect((await state(page)).count).toBe(1);
});

test('a layer row drag gives the keyboard back', async ({ page }) => {
  const [first, second] = await open(page);
  // Only the dragged row moves.
  await run(page, { type: 'setSelection', ids: [] });
  const from = (await page.getByTestId(`layer-name-${second!}`).boundingBox())!;
  const to = (await page.getByTestId(`layer-name-${first!}`).boundingBox())!;
  const order = () =>
    page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { document, activePage } = editor.getSnapshot();
      return [...document.pages.find((entry) => entry.id === activePage)!.children];
    });
  const before = await order();
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y + to.height - 2, { steps: 5 });
  await page.mouse.up();
  expect(await order()).toEqual([...before].reverse());
  await expect.poll(() => focused(page)).toBe('canvas');
  await page.keyboard.press('Control+z');
  expect(await order()).toEqual(before);
});

test('menus, dialogs and selects return focus once they are done', async ({ page }) => {
  await open(page);
  await page.getByTestId('zoom').click();
  await expect(page.getByRole('menu', { name: 'zoom' })).toBeVisible();
  await expect.poll(() => focused(page)).not.toBe('canvas');
  await page.keyboard.press('ArrowDown');
  expect(await focused(page)).not.toBe('canvas');
  await page.getByRole('menuitem').first().click();
  await expect.poll(() => focused(page)).toBe('canvas');

  await page.getByTestId('new-file').click();
  await expect(page.getByTestId('new-file-dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => focused(page)).toBe('canvas');

  const select = page.locator('.vs-right select:enabled').first();
  const values = await select
    .locator('option')
    .evaluateAll((all) => all.map((option) => (option as HTMLOptionElement).value));
  const value = await select.inputValue();
  const other = values.find((entry) => entry !== value && entry !== '')!;
  // Chosen with the keyboard, the select keeps focus; with the pointer, the canvas gets it.
  await select.focus();
  await page.keyboard.press('ArrowDown');
  expect(await select.inputValue()).not.toBe(value);
  await page.waitForTimeout(50);
  expect(await focused(page)).not.toBe('canvas');
  await select.dispatchEvent('pointerdown');
  await select.selectOption(other);
  await expect.poll(() => focused(page)).toBe('canvas');
});

test('a button that disables itself gives the keyboard back', async ({ page }) => {
  await open(page);
  const undo = page.getByTestId('undo');
  while (await undo.isEnabled()) await undo.click();
  expect((await state(page)).count).toBe(0);
  await expect.poll(() => focused(page)).toBe('canvas');
  await page.keyboard.press('Control+Shift+z');
  expect((await state(page)).count).toBe(1);
});

test('a late change of one control leaves focus on the one pressed since', async ({ page }) => {
  await open(page);
  const select = page.locator('.vs-right select:enabled').first();
  // The colour wells are buttons since V-149, so the other control of the kind is the slider.
  const slider = page.locator('.vs-right input[type="range"]:enabled').first();
  await slider.dispatchEvent('pointerdown');
  await select.focus();
  await slider.dispatchEvent('change');
  await page.waitForTimeout(50);
  expect(await select.evaluate((element) => element === document.activeElement)).toBe(true);
  // The same for a button pressed since.
  const zoom = page.getByTestId('zoom');
  await zoom.focus();
  await slider.dispatchEvent('change');
  await page.waitForTimeout(50);
  await expect(zoom).toBeFocused();
  // Its own change gives focus back.
  await slider.focus();
  await slider.dispatchEvent('change');
  await expect.poll(() => focused(page)).toBe('canvas');
});

test('nothing moves while a menu is open, also after a press on its edge', async ({ page }) => {
  await open(page);
  await page.getByTestId('zoom').click();
  const menu = page.getByRole('menu', { name: 'zoom' });
  const box = (await menu.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 1);
  await page.waitForTimeout(50);
  await expect(menu).toBeVisible();
  await page.keyboard.press('Delete');
  expect((await state(page)).count).toBe(2);
});

test('a slider and a style menu return focus after a change', async ({ page }) => {
  await open(page);
  const slider = page.locator('.vs-right input[type="range"]').first();
  const opacities = () =>
    page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      return Object.values(editor.getSnapshot().document.nodes).map((node) => node.opacity);
    });
  await slider.scrollIntoViewIfNeeded();
  const track = (await slider.boundingBox())!;
  await page.mouse.move(track.x + track.width - 8, track.y + track.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2, { steps: 3 });
  await page.mouse.up();
  expect((await opacities())[0]).toBeLessThan(0.9);
  await expect.poll(() => focused(page)).toBe('canvas');
  await page.keyboard.press('Control+z');
  expect(await opacities()).toEqual([1, 1]);

  // Its menu ends with "Create style", which the variable menus above it do not have.
  const bind = page.getByTestId('fill-bind');
  await bind.click();
  await expect(page.getByRole('menu')).toBeVisible();
  const create = page.getByRole('menuitem').last();
  await expect(create).toBeFocused();
  await create.click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect.poll(() => focused(page)).toBe('canvas');
});

test('selected text on the page keeps focus off the canvas', async ({ page }) => {
  await open(page);
  // A field edited just before sends its `change` while the mouse is down on the text.
  await page
    .locator('.vs-right input:not([type]):enabled, .vs-right input[type="text"]:enabled')
    .first()
    .fill('50');
  const heading = page.locator('.vs-pages h2');
  const box = (await heading.boundingBox())!;
  await page.mouse.move(box.x + 12, box.y + box.height / 2 + 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + box.height / 2 + 2, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(50);
  expect(await page.evaluate(() => String(getSelection()))).not.toBe('');
  expect(await focused(page)).toBe('body');
});

test('fields and keyboard presses keep focus', async ({ page }) => {
  const [first] = await open(page);
  // A button pressed by keyboard keeps focus, so it can be pressed again.
  const align = page.getByTestId('align-left');
  await align.focus();
  await page.keyboard.press('Enter');
  expect((await state(page)).x).toEqual([100, 100]);
  await page.waitForTimeout(50);
  expect(await focused(page)).toBe('align-left');
  await page.keyboard.press('Space');
  await page.waitForTimeout(50);
  expect(await focused(page)).toBe('align-left');

  // So does a slider moved by arrow keys.
  const slider = page.locator('.vs-right input[type="range"]').first();
  await slider.focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(50);
  expect(await slider.evaluate((element) => element === document.activeElement)).toBe(true);

  // A pressed field keeps focus, and a shortcut key typed there stays text.
  await run(page, { type: 'setSelection', ids: [first!] });
  const field = page
    .locator('.vs-right input[type="text"]:enabled, .vs-right input:not([type]):enabled')
    .first();
  await field.click();
  await page.waitForTimeout(50);
  expect(await focused(page)).not.toBe('canvas');
  await page.keyboard.press('Delete');
  expect((await state(page)).count).toBe(2);

  // A swatch never takes focus, so it leaves the field where it was. A row without a well has them
  // (V149-D5), here a layer without a fill.
  await run(page, { type: 'setStyle', ids: [first!], style: { fill: null } });
  const inField = await page.evaluateHandle(() => document.activeElement);
  await page.locator('[data-testid*="-swatch-"]:enabled').first().click();
  await page.waitForTimeout(50);
  expect(await inField.evaluate((element) => element === document.activeElement)).toBe(true);

  // Renaming a layer by double-click keeps its field.
  await page.getByTestId(`layer-name-${first!}`).dblclick();
  await page.waitForTimeout(50);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Box');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId(`layer-name-${first!}`)).toHaveText('Box');
});

test('typing goes on after Bold is pressed from a panel field', async ({ page }) => {
  await open(page);
  const [id] = await run(page, {
    type: 'createText',
    frame: { x: 300, y: 300, width: 0, height: 0 },
    runs: [{ text: 'HHHH', family: 'Arial', size: 40, color: { r: 0, g: 0, b: 0, a: 1 } }],
    sizing: 'autoWidth',
  });
  await run(page, { type: 'setTool', tool: 'select' });
  await run(page, { type: 'enterTextEdit', id: id! });
  await page.keyboard.press('Control+a');
  const size = page.getByLabel('Font size', { exact: true });
  await size.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('30');
  await page.getByTestId('text-bold').click();
  await expect.poll(() => focused(page)).toBe('textarea');
  expect((await state(page)).editing).toBe(true);
  await page.keyboard.type('ab');
  const runs = await page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return (editor.getSnapshot().document.nodes[nodeId] as { runs?: unknown }).runs;
  }, id!);
  expect(runs).toEqual([expect.objectContaining({ text: 'ab', size: 30, weight: 700 })]);
});

test('a press settles before the next key, however late its timer runs', async ({ page }) => {
  const [first] = await open(page);
  await run(page, { type: 'setSelection', ids: [first!] });
  // A busy page runs input before timers: here timers without a delay run 1 s late.
  await page.evaluate(() => {
    const later = window.setTimeout.bind(window);
    window.setTimeout = ((handler: () => void, delay = 0) =>
      later(handler, delay === 0 ? 1000 : delay)) as typeof window.setTimeout;
  });
  await page.getByTestId('fill-bind').click();
  await expect(page.getByTestId('fill-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fill-menu')).toBeHidden();
  // V57-F4: Escape gave focus to the menu's button, and the press before it takes it no more.
  await page.waitForTimeout(1200);
  expect(await focused(page)).toBe('fill-bind');
});

test('focus given after a press ended stays, however late the press settles', async ({ page }) => {
  const [first, second] = await open(page);
  await run(page, { type: 'setSelection', ids: [first!] });
  await page.evaluate(() => {
    const later = window.setTimeout.bind(window);
    window.setTimeout = ((handler: () => void, delay = 0) =>
      later(handler, delay === 0 ? 1000 : delay)) as typeof window.setTimeout;
  });
  // V57-F1, corrected by V-120: the press on an empty part of the top bar is over, and then code,
  // not a pointer or a key, gives the focus to a layer row, as a host's own code can.
  await page.locator('.vs-topbar').click({ position: { x: 4, y: 4 } });
  await page.getByTestId(`layer-name-${second!}`).focus();
  await page.waitForTimeout(1200);
  expect(await focused(page)).toBe(`layer-name-${second!}`);
  // The key goes to the row, not to the canvas: the row's menu opens.
  await page.keyboard.press('Shift+F10');
  await expect(page.getByTestId('layer-context-menu')).toBeVisible();
  expect((await state(page)).selected).toBe(1);
});

test('focus that falls to nowhere after a press still goes to the canvas', async ({ page }) => {
  await open(page);
  // A host's button that removes itself and keeps its click to itself, so only the timer of the
  // release settles the press (V57-F1: focus that is nowhere goes to the canvas).
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.dataset.testid = 'v120-gone';
    button.textContent = 'Go';
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      button.remove();
    });
    document.querySelector('.vs-topbar')!.append(button);
  });
  await page.getByTestId('v120-gone').click();
  await expect(page.getByTestId('v120-gone')).toHaveCount(0);
  await expect.poll(() => focused(page)).toBe('canvas');
  await page.keyboard.press('Delete');
  expect((await state(page)).count).toBe(0);
});
