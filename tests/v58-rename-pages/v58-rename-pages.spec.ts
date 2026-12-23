import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Locator, type Page } from '@playwright/test';

// V-58 contract (docs/plans/viz-v58-rename-page-double-click-contract.md): in the studio, shortcuts
// work after a rename field closes, and a double-click on a page list button acts once.
// Runs in playwright.v58-rename-pages.config.ts.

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

async function open(page: Page) {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.locator('canvas[data-text-edit-focus]')).toBeVisible();
}

async function rectangle(page: Page): Promise<string> {
  const [id] = await run(page, {
    type: 'createRectangle',
    frame: { x: 100, y: 100, width: 60, height: 40 },
  });
  return id!;
}

const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, selection, scope, textEdit } = editor.getSnapshot();
    return {
      nodes: Object.keys(document.nodes).length,
      selection: [...selection],
      scope,
      editing: textEdit !== null,
    };
  });

const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement as HTMLElement;
    return active.dataset.testid ?? active.tagName.toLowerCase();
  });

const layer = (page: Page, id: string) => page.getByTestId(`layer-name-${id}`);
const pageRows = (page: Page) => page.getByTestId('pages').getByRole('button');
const layerField = (page: Page) => page.getByRole('textbox', { name: 'layer name' });
const pageField = (page: Page) => page.getByRole('textbox', { name: 'page name' });

/** Opens a rename field and lets the timers of its double-click run out. */
async function rename(page: Page, row: Locator, field: Locator) {
  await row.dblclick();
  await expect(field).toBeFocused();
  await page.waitForTimeout(50);
}

/** Two clicks of one series at the same place, whatever is there by the second. */
async function doubleClickInPlace(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (const clickCount of [1, 2]) {
    await page.mouse.down({ clickCount });
    await page.mouse.up({ clickCount });
    await page.waitForTimeout(60);
  }
}

test('V58-A1: shortcuts work after a layer or page rename', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const before = await layer(page, id).innerText();
  await rename(page, layer(page, id), layerField(page));
  await layerField(page).fill('Box');
  await page.keyboard.press('Enter');
  await expect(layer(page, id)).toHaveText('Box');
  expect(await focused(page)).toBe('canvas');
  await page.keyboard.press('Control+z');
  await expect(layer(page, id)).toHaveText(before);

  for (const [key, name] of [
    ['Enter', 'First'],
    ['Escape', 'First'],
  ] as const) {
    await rename(page, pageRows(page).first(), pageField(page));
    await pageField(page).fill(key === 'Enter' ? name : 'Dropped');
    await page.keyboard.press(key);
    await expect(pageRows(page)).toHaveText([name]);
    expect(await focused(page), key).toBe('canvas');
  }

  await rename(page, layer(page, id), layerField(page));
  await layerField(page).fill('Dropped');
  await page.keyboard.press('Escape');
  await expect(layer(page, id)).toHaveText(before);
  expect(await focused(page)).toBe('canvas');
  await page.keyboard.press('Delete');
  expect((await state(page)).nodes).toBe(0);
});

test('V58-A2: a field that stays open keeps focus', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  await rename(page, layer(page, id), layerField(page));
  await layerField(page).fill('');
  await page.keyboard.press('Enter');
  await expect(layerField(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(layerField(page)).toBeFocused();
  await page.keyboard.press('Escape');

  const x = page.getByTestId('property-panel').getByRole('textbox', { name: 'X', exact: true });
  await x.click();
  await x.fill('50');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(50);
  await expect(x).toBeFocused();
});

test('V58-A3: Enter and Escape of an input method leave the field open', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const [board] = await run(page, {
    type: 'createFrame',
    frame: { x: 200, y: 200, width: 200, height: 100 },
  });
  const label = page.getByTestId('artboard-labels');
  for (const [row, field] of [
    [layer(page, id), layerField(page)],
    [pageRows(page).first(), pageField(page)],
    [label.getByRole('button').first(), label.getByRole('textbox')],
  ] as const) {
    await rename(page, row, field);
    await field.fill('한글');
    for (const key of ['Enter', 'Escape']) {
      await field.dispatchEvent('keydown', { key, code: key, isComposing: true, bubbles: true });
      await expect(field).toHaveValue('한글');
    }
    await page.keyboard.press('Enter');
    await expect(field).toHaveCount(0);
    expect(await focused(page)).toBe('canvas');
  }
  await expect(layer(page, id)).toHaveText('한글');
  await expect(layer(page, board!)).toHaveText('한글');
  await expect(pageRows(page)).toHaveText(['한글']);
});

test('V58-A4: a double-click on a page action acts once', async ({ page }) => {
  await open(page);
  const names = ['Page 1'];
  await expect(pageRows(page)).toHaveText(names);
  for (const [action, after, active] of [
    ['duplicate-page', ['Page 1', 'Page 1 copy'], 1],
    ['add-page', ['Page 1', 'Page 2'], 1],
  ] as const) {
    await doubleClickInPlace(page, page.getByTestId(action));
    await expect(pageRows(page)).toHaveText([...after]);
    await expect(pageField(page)).toHaveCount(0);
    await expect(pageRows(page).nth(active)).toHaveAttribute('aria-pressed', 'true');
    expect(await focused(page), action).toBe('canvas');
    await page.keyboard.press('Control+z');
    await expect(pageRows(page)).toHaveText(names);
  }

  await page.getByTestId('add-page').click();
  await page.getByTestId('add-page').click();
  await expect(pageRows(page)).toHaveCount(3);
  await doubleClickInPlace(page, page.getByTestId('remove-page'));
  await expect(pageRows(page)).toHaveCount(2);
  await expect(pageField(page)).toHaveCount(0);
  expect(await focused(page)).toBe('canvas');
  await page.keyboard.press('Control+z');
  await expect(pageRows(page)).toHaveCount(3);
});

test('V58-A5: a page row is renamed by double-click, and page actions work by keyboard', async ({
  page,
}) => {
  await open(page);
  await page.getByTestId('add-page').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(pageRows(page)).toHaveCount(3);
  expect(await focused(page)).toBe('add-page');
  await rename(page, pageRows(page).first(), pageField(page));
  await expect(pageField(page)).toHaveValue('Page 1');
});

test('V58-A6: the rest of a held key does nothing', async ({ page }) => {
  await open(page);
  const [text] = await run(page, {
    type: 'createText',
    frame: { x: 300, y: 300, width: 0, height: 0 },
    runs: [{ text: 'hello', family: 'Arial', size: 40, color: { r: 0, g: 0, b: 0, a: 1 } }],
    sizing: 'autoWidth',
  });
  const [board] = await run(page, {
    type: 'createFrame',
    frame: { x: 100, y: 100, width: 200, height: 100 },
  });
  await run(page, { type: 'setTool', tool: 'select' });
  const label = page.getByTestId('artboard-labels');
  for (const [id, row, field, key] of [
    [text!, layer(page, text!), layerField(page), 'Enter'],
    [board!, layer(page, board!), layerField(page), 'Enter'],
    [board!, label.getByRole('button').first(), label.getByRole('textbox'), 'Enter'],
    [board!, layer(page, board!), layerField(page), 'Escape'],
  ] as const) {
    await rename(page, row, field);
    const { scope } = await state(page);
    for (let press = 0; press < 3; press += 1) await page.keyboard.down(key);
    // Another key pressed meanwhile does not end the hold.
    await page.keyboard.press('Shift');
    for (let press = 0; press < 2; press += 1) await page.keyboard.down(key);
    await page.keyboard.up(key);
    await expect(field).toHaveCount(0);
    expect(await focused(page)).toBe('canvas');
    expect(await state(page)).toEqual({ nodes: 2, selection: [id], scope, editing: false });
  }
  const content = await page.evaluate((id: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return (editor.getSnapshot().document.nodes[id] as { runs?: { text: string }[] }).runs;
  }, text!);
  expect(content).toEqual([expect.objectContaining({ text: 'hello' })]);

  // Once released, the key works again.
  await page.keyboard.press('Escape');
  expect((await state(page)).selection).toEqual([]);
});
