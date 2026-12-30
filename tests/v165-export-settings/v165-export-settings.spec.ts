import type { Editor, ExportSetting } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { readZip } from '../support/v72-zip.js';
import { exportFile, ok, pixels, type Hook } from '../v30-export/support.js';

// V-165 contract (docs/plans/viz-v165-export-settings-contract.md) in the studio: the rows of the
// Export section and what their controls store (V165-A06), the export by them (A07), and that of the
// whole page (A09). Every key goes to the page and never to the system. Runs in
// playwright.v165-export-settings.config.ts.
// V165_SHOTS names a folder for the screenshots.

const SHOTS = process.env.V165_SHOTS;
const ADDRESS = '/?test=1&layout=studio&persist=1';
const PNG: ExportSetting = { format: 'png' };
const PNG2: ExportSetting = { format: 'png', scale: 2, suffix: '@2x' };
const SVG: ExportSetting = { format: 'svg' };

const panel = (page: Page) => page.getByTestId('export-panel');
const button = (page: Page) => page.getByTestId('export-button');
const add = (page: Page) => panel(page).getByRole('button', { name: 'Add export setting' });
const message = (page: Page) => page.getByTestId('export-message');
const control = (page: Page, kind: 'scale' | 'suffix' | 'format', n: number) =>
  panel(page).getByLabel(`Export ${kind}, row ${n}`, { exact: true });
const remove = (page: Page, n: number) =>
  panel(page).getByRole('button', { name: `Remove export setting, row ${n}`, exact: true });

async function ready(page: Page) {
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(panel(page)).toBeVisible();
}
if (SHOTS !== undefined) test.use({ deviceScaleFactor: 2 });
test.beforeEach(async ({ page }) => {
  await page.goto(ADDRESS);
  await ready(page);
});

const rectangle = (page: Page, name: string, x = 0) =>
  ok(page, {
    type: 'createRectangle',
    frame: { x, y: 0, width: 60, height: 40 },
    fill: { r: 0.1, g: 0.7, b: 0.6, a: 1 },
    name,
  });
const select = (page: Page, ...ids: string[]) => ok(page, { type: 'setSelection', ids });
const store = (page: Page, id: string, ...settings: ExportSetting[]) =>
  ok(page, { type: 'setExportSettings', ids: [id], settings });
/** The rows of layer `id`, and the number of undo steps. */
const stored = (page: Page, id: string) =>
  page.evaluate((wanted: string) => {
    const { document, history } = (
      window as unknown as { __p5Host: { editor: Editor } }
    ).__p5Host.editor.getSnapshot();
    return { rows: document.nodes[wanted]!.exportSettings ?? [], steps: history.undoDepth };
  }, id);
/** Waits until `id` holds `rows` after `steps` undo steps. */
const holds = (page: Page, id: string, rows: readonly ExportSetting[], steps: number) =>
  expect.poll(() => stored(page, id)).toEqual({ rows, steps });

/** Presses the Export button, or `target`, and returns the download. */
async function press(page: Page, target = button(page)): Promise<{ name: string; data: Buffer }> {
  const [download] = await Promise.all([page.waitForEvent('download'), target.click()]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return { name: download.suggestedFilename(), data: Buffer.concat(chunks) };
}

async function shot(page: Page, name: string) {
  if (SHOTS === undefined) return;
  await panel(page).scrollIntoViewIfNeeded();
  await panel(page).screenshot({ path: `${SHOTS}/${name}.png` });
}

test('V165-A07 a layer exports each of its rows', async ({ page }) => {
  const id = await rectangle(page, 'Icon');
  const alone = [await exportFile(page, id, 'png', 1), await exportFile(page, id, 'png', 2)];
  const { steps } = await stored(page, id);
  await add(page).click();
  await holds(page, id, [PNG], steps + 1);
  await add(page).click();
  await holds(page, id, [PNG, PNG2], steps + 2);
  await add(page).click();
  await control(page, 'format', 3).selectOption('svg');
  await control(page, 'suffix', 3).fill('');
  await control(page, 'suffix', 3).press('Enter');
  const rows: ExportSetting[] = [PNG, PNG2, { format: 'svg', scale: 3 }];
  await holds(page, id, rows, steps + 5);
  await expect(control(page, 'scale', 3)).toBeDisabled();

  await expect(button(page)).toHaveText('Export 3 files');
  await expect(button(page)).toHaveAttribute('title', 'Icon.zip');
  const zip = await press(page);
  expect(zip.name).toBe('Icon.zip');
  const entries = readZip(zip.data);
  expect(entries.map(({ name }) => name)).toEqual(['Icon.png', 'Icon@2x.png', 'Icon.svg']);
  for (const [index, scale] of [1, 2].entries()) {
    expect(entries[index]!.data.equals(alone[index]!), `${scale}x`).toBe(true);
    const { width, height } = await pixels(page, entries[index]!.data);
    expect([width, height]).toEqual([60 * scale, 40 * scale]);
  }
  expect(entries[2]!.data.toString()).toMatch(/^(?:<\?xml[^>]*>\s*)?<svg /u);

  // Undo of each step, and back.
  const back = [
    [PNG, PNG2, { format: 'svg', scale: 3, suffix: '@3x' }],
    [PNG, PNG2, { format: 'png', scale: 3, suffix: '@3x' }],
    [PNG, PNG2],
    [PNG],
    [],
  ] as const;
  for (const [index, before] of back.entries()) {
    await ok(page, { type: 'undo' });
    await holds(page, id, before, steps + 4 - index);
  }
  await expect(panel(page).getByLabel('Export format')).toBeVisible();
  for (let step = 0; step < 5; step += 1) await ok(page, { type: 'redo' });
  await holds(page, id, rows, steps + 5);

  // A copy has them, and they are there after a reload.
  const copy = await ok(page, { type: 'duplicateNodes', ids: [id] });
  expect((await stored(page, copy)).rows).toEqual(rows);
  await ok(page, { type: 'undo' });
  // Longer than the autosave's delay, so "saved" is about the last change.
  await page.waitForTimeout(1_500);
  await expect(page.getByTestId('studio-persist')).toHaveAttribute('data-persist', 'saved');
  await page.reload();
  await ready(page);
  await expect.poll(async () => (await stored(page, id)).rows).toEqual(rows);
  await select(page, id);
  await expect(control(page, 'suffix', 2)).toHaveValue('@2x');
  await expect(control(page, 'format', 3)).toHaveValue('svg');
});

test('V165-A07 several layers, one file, and none', async ({ page }) => {
  const icon = await rectangle(page, 'Icon');
  await store(page, icon, PNG, PNG2, SVG);
  const other = await rectangle(page, 'Other', 100);
  await store(page, other, { format: 'pdf' });
  await select(page, other, icon);
  await expect(panel(page)).toContainText('Mixed export settings. Adding one replaces them.');
  await expect(button(page)).toHaveText('Export 4 files');
  const zip = await press(page);
  expect(zip.name).toBe('export.zip');
  expect(readZip(zip.data).map(({ name }) => name)).toEqual([
    ...['Icon.png', 'Icon@2x.png', 'Icon.svg'],
    'Other.pdf',
  ]);

  await select(page, other);
  await expect(button(page)).toHaveText('Export Other');
  await expect(button(page)).toHaveAttribute('title', 'Other.pdf');
  const one = await press(page);
  expect(one.name).toBe('Other.pdf');
  expect(one.data.subarray(0, 5).toString()).toBe('%PDF-');

  // A hidden layer is left out, also by the count.
  await ok(page, { type: 'setNodeProps', id: icon, props: { visible: false } });
  await expect(button(page)).toBeEnabled();
  await select(page, icon, other);
  await expect(button(page)).toHaveText('Export Other');
  expect((await press(page)).name).toBe('Other.pdf');
  await select(page, icon);
  await expect(button(page)).toBeDisabled();
});

test('V165-A06 each control stores one step', async ({ page }) => {
  const id = await rectangle(page, 'Icon');
  await store(page, id, PNG, { ...PNG2, scale: 1.5 }, { format: 'jpg', suffix: '-b' });
  await select(page, id);
  const { steps } = await stored(page, id);
  const scales = control(page, 'scale', 2).locator('option');
  await expect(scales).toHaveText(['0.5x', '1x', '1.5x', '2x', '3x', '4x']);
  await control(page, 'scale', 2).selectOption('2');
  await expect(scales).toHaveText(['0.5x', '1x', '2x', '3x', '4x']);
  const JPG: ExportSetting = { format: 'jpg', suffix: '-b' };
  await holds(page, id, [PNG, PNG2, JPG], steps + 1);
  // The value it has makes no step.
  await control(page, 'suffix', 2).focus();
  await page.keyboard.press('Enter');
  await control(page, 'suffix', 3).focus();
  await holds(page, id, [PNG, PNG2, JPG], steps + 1);
  // Leaving the field stores its text, as typed.
  await control(page, 'suffix', 3).fill(' /c ');
  await control(page, 'suffix', 1).focus();
  const slash: ExportSetting = { format: 'jpg', suffix: ' /c ' };
  await holds(page, id, [PNG, PNG2, slash], steps + 2);
  await control(page, 'format', 1).selectOption('pdf');
  await holds(page, id, [{ format: 'pdf' }, PNG2, slash], steps + 3);
  await remove(page, 2).click();
  await holds(page, id, [{ format: 'pdf' }, slash], steps + 4);
  await expect(control(page, 'suffix', 2)).toHaveValue(' /c ');

  // A change of the rows takes the line of the last export away.
  await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: { editor: Editor } }).__p5Host;
    const query = editor.query.bind(editor) as (asked: { type: string }) => unknown;
    (editor as { query: unknown }).query = (asked: { type: string }) =>
      asked.type === 'exportScene' ? null : query(asked);
  });
  await button(page).click();
  await expect(message(page)).toHaveText('Nothing to export');
  await remove(page, 2).click();
  await expect(message(page)).toHaveCount(0);
  await remove(page, 1).click();
  await holds(page, id, [], steps + 6);
  await expect(panel(page).getByLabel('Export format')).toBeVisible();
});

test('V165-A06 a refused suffix stays with its mark until Escape', async ({ page }) => {
  const id = await rectangle(page, 'Icon');
  await store(page, id, PNG, PNG2);
  await select(page, id);
  let { steps } = await stored(page, id);
  const suffix = control(page, 'suffix', 2);
  const long = 'x'.repeat(65);
  await suffix.fill(long);
  await suffix.press('Enter');
  await expect(suffix).toHaveAttribute('aria-invalid', 'true');
  await expect(suffix).toHaveValue(long);
  await holds(page, id, [PNG, PNG2], steps);
  // It stays with its row through a change of that row, a new row and a removal of another.
  await control(page, 'scale', 2).selectOption('3');
  await add(page).click();
  await holds(page, id, [PNG, { ...PNG2, scale: 3 }, PNG2], steps + 2);
  await expect(suffix).toHaveValue(long);
  await remove(page, 1).click();
  await expect(control(page, 'suffix', 1)).toHaveValue(long);
  await expect(control(page, 'suffix', 1)).toHaveAttribute('aria-invalid', 'true');
  await expect(suffix).toHaveValue('@2x');
  await remove(page, 1).click();
  await expect(control(page, 'suffix', 1)).toHaveValue('@2x');
  await store(page, id, PNG, PNG2);
  steps = (await stored(page, id)).steps;
  await suffix.fill(long);
  await suffix.press('Enter');
  await suffix.press('Escape');
  await expect(suffix).toHaveAttribute('aria-invalid', 'false');
  await expect(suffix).toHaveValue('@2x');
  await expect(suffix).toBeFocused();
  // V-164's keys: undo from the field, and a second Escape to the canvas.
  await suffix.fill('-big');
  await suffix.press('Enter');
  await holds(page, id, [PNG, { ...PNG2, suffix: '-big' }], steps + 1);
  await suffix.press('Control+z');
  await holds(page, id, [PNG, PNG2], steps);
  await expect(suffix).toHaveValue('@2x');
  await suffix.press('Escape');
  await expect(page.locator('canvas[data-text-edit-focus]')).toBeFocused();
  // Another layer with the same row does not get the text.
  await suffix.fill(long);
  const other = await rectangle(page, 'Other', 100);
  await store(page, other, PNG, PNG2);
  await select(page, other);
  await expect(suffix).toHaveValue('@2x');
  expect((await stored(page, id)).rows).toEqual([PNG, PNG2]);
});

test('V165-A06 adding: the next scale, sixteen rows, and different lists', async ({ page }) => {
  const id = await rectangle(page, 'Icon');
  const other = await rectangle(page, 'Other', 100);
  const bare = await rectangle(page, 'Bare', 200);
  await store(page, id, ...Array<ExportSetting>(15).fill(PNG));
  await store(page, other, SVG);
  await select(page, id);
  const { steps } = await stored(page, id);
  await add(page).click();
  await holds(page, id, [...Array<ExportSetting>(15).fill(PNG), PNG2], steps + 1);
  await expect(add(page)).toBeDisabled();
  await select(page, id, other, bare);
  await expect(add(page)).toBeEnabled();
  await add(page).click();
  for (const each of [id, other, bare]) await holds(page, each, [PNG], steps + 2);
  await expect(button(page)).toHaveText('Export 3 files');
  await ok(page, { type: 'undo' });
  expect((await stored(page, other)).rows).toEqual([SVG]);
  expect((await stored(page, bare)).rows).toEqual([]);
});

test('V165-A06 by keys the focus stays in the section', async ({ page }) => {
  const id = await rectangle(page, 'Icon');
  await select(page, id);
  await add(page).focus();
  await page.keyboard.press('Enter');
  await expect(control(page, 'scale', 1)).toBeVisible();
  await expect(add(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(remove(page, 2)).toBeVisible();
  await remove(page, 1).focus();
  await page.keyboard.press('Enter');
  await expect(remove(page, 2)).toHaveCount(0);
  await expect(add(page)).toBeFocused();
  await remove(page, 1).focus();
  await page.keyboard.press('Enter');
  await expect(add(page)).toBeFocused();
  expect((await stored(page, id)).rows).toEqual([]);
  // The sixteenth row disables the button.
  await store(page, id, ...Array<ExportSetting>(15).fill(PNG));
  await add(page).focus();
  await page.keyboard.press('Enter');
  await expect(add(page)).toBeDisabled();
  await expect(button(page)).toBeFocused();
  await store(page, id);
  // After a press of the mouse the canvas has it, as after every button (V-57).
  await add(page).click();
  await expect(page.locator('canvas[data-text-edit-focus]')).toBeFocused();
});

test('V165-A06 a layer that draws nothing, a failure, and the note on blurs', async ({ page }) => {
  const icon = await rectangle(page, 'Icon');
  const lost = await rectangle(page, 'Lost', 100);
  await store(page, icon, SVG, { ...SVG, suffix: '-b' });
  await store(page, lost, PNG);
  await select(page, icon, lost);
  // As a text without a layout port, and as the 17th glass over others.
  await page.evaluate(
    ([gone, blurred]) => {
      const scope = window as unknown as { __p5Host: { editor: Editor }; fails: boolean };
      const { editor } = scope.__p5Host;
      type Asked = { type: string; ids?: readonly string[] };
      const query = editor.query.bind(editor) as (asked: Asked) => unknown;
      (editor as { query: unknown }).query = (asked: Asked) => {
        if (asked.type === 'exportScene' && asked.ids?.[0] === gone) return null;
        if (asked.type === 'exportSvgOmissions') return [{ id: blurred, effect: 'backgroundBlur' }];
        if (asked.type === 'exportSvg' && scope.fails) throw new Error('no');
        return query(asked);
      };
    },
    [lost, icon] as const,
  );
  await expect(button(page)).toHaveText('Export 3 files');
  const zip = await press(page);
  // The files are of one layer, so the ZIP file has its name (X4).
  expect(zip.name).toBe('Icon.zip');
  expect(readZip(zip.data).map(({ name }) => name)).toEqual(['Icon.svg', 'Icon-b.svg']);
  await expect(message(page)).toHaveText(
    'Background blur is left out of SVG (1 layer). Use PNG to keep it.',
  );
  await page.evaluate(() => ((window as unknown as { fails: boolean }).fails = true));
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await button(page).click();
  await expect(message(page)).toHaveText('Export failed: no: Icon.svg');
  expect(downloads).toBe(0);
  await select(page, lost);
  await button(page).click();
  await expect(message(page)).toHaveText('Nothing to export');
});

test('V165-A09 the page button exports every layer with rows', async ({ page }) => {
  const saved = page.getByTestId('export-saved');
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await expect(saved).toBeDisabled();
  const layers = {
    bare: await rectangle(page, 'Bare', 600),
    // Made in another order than they stand in.
    part: await rectangle(page, 'Part', 400),
    inner: await rectangle(page, 'Inner', 200),
    top: await rectangle(page, 'Top', 0),
    hidden: await rectangle(page, 'Hidden', 800),
    within: await rectangle(page, 'Within', 1000),
  };
  await select(page, layers.part);
  await ok(page, { type: 'createSymbol', ids: [layers.part] });
  await select(page, layers.inner);
  await ok(page, { type: 'groupNodes', kind: 'group', ids: [layers.inner] });
  const group = await ok(page, { type: 'groupNodes', kind: 'group', ids: [layers.within] });
  await ok(page, { type: 'setNodeProps', id: group, props: { visible: false } });
  await select(page);

  await expect(saved).toHaveText('Export all saved settings');
  await saved.click();
  await expect(message(page)).toHaveText('No layer on this page has export settings');
  await expect(message(page)).toBeInViewport({ ratio: 1 });
  await expect(saved).toBeEnabled();

  // Rows that are all hidden give no file.
  await store(page, layers.within, PNG);
  await store(page, layers.hidden, PNG);
  await ok(page, { type: 'setNodeProps', id: layers.hidden, props: { visible: false } });
  await select(page);
  await saved.click();
  await expect(message(page)).toHaveText('Nothing to export');
  expect(downloads).toBe(0);

  // One file comes as itself.
  await store(page, layers.part, SVG);
  await select(page);
  expect((await press(page, saved)).name).toBe('Part.svg');
  await expect(message(page)).toHaveCount(0);

  await store(page, layers.inner, PNG);
  await store(page, layers.top, PNG, PNG2);
  await select(page);
  const zip = await press(page, saved);
  const pageName = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: { editor: Editor } }).__p5Host;
    return editor.getSnapshot().document.pages[0]!.name;
  });
  expect(zip.name).toBe(`${pageName}.zip`);
  const entries = readZip(zip.data);
  expect(entries.map(({ name }) => name)).toEqual([
    ...['Top.png', 'Top@2x.png', 'Inner.png'],
    'Part.svg',
  ]);
  // The files are those of the layer's own export.
  await select(page, layers.top);
  await expect(saved).toHaveCount(0);
  const own = readZip((await press(page)).data);
  expect(own.map(({ name }) => name)).toEqual(['Top.png', 'Top@2x.png']);
  own.forEach(({ data }, index) => expect(data.equals(entries[index]!.data)).toBe(true));

  // Another page has none of them, and its line goes with it.
  const second = await ok(page, { type: 'addPage' });
  await ok(page, { type: 'setActivePage', id: second });
  await expect(saved).toBeDisabled();
  await rectangle(page, 'Alone');
  await select(page);
  await saved.click();
  await expect(message(page)).toHaveText('No layer on this page has export settings');
  const first = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: { editor: Editor } }).__p5Host;
    return editor.getSnapshot().document.pages[0]!.id;
  });
  await ok(page, { type: 'setActivePage', id: first });
  await expect(message(page)).toHaveCount(0);
  expect(downloads).toBe(3);
});

test('V165-A09 a page that changes during the export gives no part of it', async ({ page }) => {
  for (const [index, name] of ['One', 'Two'].entries()) {
    await store(page, await rectangle(page, name, index * 100), SVG);
  }
  await select(page);
  const second = await ok(page, { type: 'addPage' });
  await page.evaluate((id) => {
    const { editor } = (window as unknown as { __p5Host: { editor: Editor } }).__p5Host;
    const query = editor.query.bind(editor) as (asked: { type: string }) => unknown;
    (editor as { query: unknown }).query = (asked: { type: string }) => {
      const answer = query(asked);
      // After the first file.
      if (asked.type === 'exportSvgOmissions') editor.execute({ type: 'setActivePage', id });
      return answer;
    };
  }, second);
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await page.getByTestId('export-saved').click();
  await expect(message(page)).toHaveText('Export stopped: the page or a layer changed: Two.svg');
  expect(downloads).toBe(0);
});

for (const language of ['en', 'ko'] as const) {
  test(`V165-A06, A10 how the section looks, ${language}`, async ({ page }) => {
    await page.goto(`${ADDRESS}&lang=${language}`);
    await ready(page);
    const height = () => panel(page).evaluate((box) => box.getBoundingClientRect().height);
    const id = await rectangle(page, 'Icon');
    await select(page);
    await page.getByTestId('export-saved').click();
    await expect(message(page)).toBeVisible();
    // Under the page's Export button, inside the panel.
    const places = await panel(page).evaluate((box) =>
      ['export-button', 'export-saved', 'export-message'].map((id) => {
        const { top, bottom, right } = box
          .querySelector(`[data-testid="${id}"]`)!
          .getBoundingClientRect();
        return { top, bottom, inside: right <= box.getBoundingClientRect().right };
      }),
    );
    expect(places.map(({ inside }) => inside)).toEqual([true, true, true]);
    expect(places[1]!.top).toBeGreaterThanOrEqual(places[0]!.bottom);
    expect(places[2]!.top).toBeGreaterThanOrEqual(places[1]!.bottom);
    await shot(page, `${language}-0-page`);
    await select(page, id);
    // Without rows the section is as high as without the button (P1).
    const plus = page.getByTestId('export-add');
    const withButton = await height();
    await plus.evaluate((element) => (element.style.display = 'none'));
    expect(withButton).toBe(await height());
    await plus.evaluate((element) => (element.style.display = ''));
    await shot(page, `${language}-1-none`);

    await store(page, id, PNG, PNG2, { format: 'jpg', scale: 1.5, suffix: '-large' }, SVG);
    for (let row = 0; row < 4; row += 1) {
      const middles = await page.getByTestId(`export-setting-${row}`).evaluate((line) =>
        [...line.querySelectorAll('input, select, button')].map((element) => {
          const box = element.getBoundingClientRect();
          return { middle: Math.round(box.y + box.height / 2), width: box.width, right: box.right };
        }),
      );
      expect(middles).toHaveLength(4);
      // One line, inside the panel.
      for (const { middle } of middles)
        expect(Math.abs(middle - middles[0]!.middle)).toBeLessThan(3);
      expect(middles[1]!.width).toBeGreaterThanOrEqual(60);
      const inner = await panel(page).evaluate((box) => box.getBoundingClientRect().right - 12);
      expect(middles[3]!.right).toBeLessThanOrEqual(inner + 0.5);
    }
    await shot(page, `${language}-2-rows`);
    const other = await rectangle(page, 'Other', 100);
    await select(page, id, other);
    await expect(page.getByTestId('export-mixed')).toBeVisible();
    await shot(page, `${language}-3-mixed`);
  });
}
