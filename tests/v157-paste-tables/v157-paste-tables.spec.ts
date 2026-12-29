import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { test as clipboardTest } from '../support/clipboard-keeper.js';
import { pickHex } from '../support/colour-picker.js';

// V-157 contract (docs/plans/viz-v157-paste-styles-across-files-contract.md), V157-A08 and A10: on
// the next-host studio page, layers with a colour style, a text style and a variable of two modes go
// into another file and stay connected. One test writes the system clipboard, which `clipboard-keeper` puts back
// (V104-T1); the others use the editor's own. Runs in playwright.v157-paste-tables.config.ts.

type Hook = Readonly<{ editor: Editor }>;
type Box = Readonly<{ x: number; y: number; width: number; height: number }>;
type Rgb = readonly [number, number, number];

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
/** Inside the rectangle, clear of its handles. */
const MIDDLE: Box = { x: 100, y: 90, width: 30, height: 30 };
/** Inside the frame that is bound to the variable. */
const TILE: Box = { x: 280, y: 90, width: 30, height: 30 };

async function open(page: Page, query = ''): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/?test=1&layout=studio${query}`);
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
  return errors;
}

async function ok(page: Page, command: Command): Promise<string> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { id: value.ids[0] ?? '', code: '' } : { id: '', code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.id;
}

const canvas = (page: Page) => page.locator('canvas[data-text-edit-focus]');
const panel = (page: Page) => page.getByTestId('styles-panel');
const layers = (page: Page) => page.getByTestId('layers').locator('[data-testid^="layer-name-"]');

/**
 * The names of the colour styles, the text styles and the variables, in the styles panel, which shows while
 * nothing is selected: this clears the selection.
 */
async function styles(page: Page): Promise<string[]> {
  await ok(page, { type: 'setSelection', ids: [] });
  await expect(panel(page)).toBeVisible();
  return panel(page)
    .getByRole('textbox', { name: /^(Style|Text style|Variable) \d+ name$/u })
    .evaluateAll((fields) => fields.map((field) => (field as HTMLInputElement).value));
}

/** The style or variable that each selected layer is bound to, by name. */
const links = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, selection } = editor.getSnapshot();
    const { colorStyles = [], textStyles = [], variables } = document;
    const all = [...colorStyles, ...textStyles, ...(variables?.items ?? [])];
    return selection.map((id) =>
      Object.values(document.nodes[id]!.bindings ?? {}).map(
        (ref) => all.find(({ id }) => id === ('style' in ref ? ref.style : ref.variable))?.name,
      ),
    );
  });

/** Whether the pixels of the page box `at` are all of `colour`, as the screen shows them. */
async function shows(page: Page, colour: Rgb, at: Box = MIDDLE): Promise<boolean> {
  const corner = await page.evaluate(
    ([px, py]) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { position, zoom } = editor.query({ type: 'viewport' });
      const box = document.querySelector('canvas[data-text-edit-focus]')!.getBoundingClientRect();
      return { x: box.x + (px! - position.x) * zoom, y: box.y + (py! - position.y) * zoom };
    },
    [at.x, at.y],
  );
  const png = await page.screenshot({ clip: { ...at, ...corner } });
  return page.evaluate(
    async ([data, wanted]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      context.drawImage(image, 0, 0);
      const { data: rgba } = context.getImageData(0, 0, image.width, image.height);
      return rgba.every((value, i) => i % 4 === 3 || Math.abs(value - wanted[i % 4]!) < 40);
    },
    [png.toString('base64'), colour] as const,
  );
}
/** The first drawing takes long where the processor draws. */
const expectShows = (page: Page, colour: Rgb, at = MIDDLE) =>
  expect.poll(() => shows(page, colour, at), { timeout: 45_000 }).toBe(true);

/** Runs the command search's entry `id`, found by `words`. */
async function search(page: Page, words: string, id: string) {
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+/');
  await expect(page.getByRole('combobox', { name: 'Search commands' })).toBeFocused();
  await page.keyboard.type(words);
  await page.getByTestId(`command-${id}`).click();
  await expect(page.getByTestId('command-dialog')).toBeHidden();
}
const undo = async (page: Page, key = 'ControlOrMeta+z') => {
  await canvas(page).focus();
  await page.keyboard.press(key);
};

/**
 * A red rectangle bound to "Brand", a text bound to "Heading" and a frame bound to "Tile", which is
 * red in "Mode 1" and blue in "Night", all selected.
 */
async function styled(page: Page): Promise<void> {
  const frame = { x: 60, y: 60, width: 120, height: 90 };
  const rect = await ok(page, { type: 'createRectangle', frame, fill: RED, stroke: null });
  const text = await ok(page, {
    type: 'createText',
    frame: { x: 60, y: 200, width: 0, height: 0 },
    runs: [{ text: 'Title', family: 'Arial', size: 32, color: BLACK }],
    sizing: 'autoWidth',
  });
  const colour = await ok(page, { type: 'createColorStyle', name: 'Brand', paint: RED });
  const type = { family: 'Arial', size: 32, letterSpacing: 0, lineHeight: 1.2 };
  const heading = await ok(page, { type: 'createTextStyle', name: 'Heading', style: type });
  await ok(page, { type: 'bindProperty', ids: [rect], key: 'fill', ref: { style: colour } });
  await ok(page, { type: 'bindProperty', ids: [text], key: 'textStyle', ref: { style: heading } });
  const tile = await ok(page, {
    type: 'createFrame',
    frame: { x: 240, y: 60, width: 120, height: 90 },
    fill: RED,
  });
  const variable = { type: 'createVariable', name: 'Tile', kind: 'color', value: RED } as const;
  const ink = await ok(page, variable);
  const night = await ok(page, { type: 'addVariableMode', name: 'Night' });
  await ok(page, { type: 'updateVariable', id: ink, values: { [night]: BLUE } });
  await ok(page, { type: 'bindProperty', ids: [tile], key: 'fill', ref: { variable: ink } });
  await ok(page, { type: 'setSelection', ids: [rect, text, tile] });
}

const NAMES = ['Brand', 'Heading', 'Tile'];
const LINKS = [['Brand'], ['Heading'], ['Tile']];
/** The mode menu of the styles panel, which shows while nothing is selected. */
const modes = (page: Page) => panel(page).getByLabel('Active mode', { exact: true });

test('layers pasted into a new file bring their styles and variables and follow them', async ({
  page,
}, info) => {
  const errors = await open(page, '&persist=1');
  await styled(page);
  await expectShows(page, [255, 0, 0]);
  await search(page, 'copy', 'copy');
  await page.getByTestId('new-file').click();
  await expect(page.getByTestId('files').locator('.vs-file-name')).toHaveText('Untitled 2');
  await expect(layers(page)).toHaveCount(0);
  expect(await styles(page)).toEqual([]);

  await search(page, 'paste', 'paste');
  await expect(layers(page)).toHaveCount(3);
  expect(await links(page)).toEqual(LINKS);
  expect(await styles(page)).toEqual(NAMES);
  await page.screenshot({ path: info.outputPath('pasted.png') });

  // A second paste finds them all, and its undo takes its layers only.
  await search(page, 'paste', 'paste');
  await expect(layers(page)).toHaveCount(6);
  expect(await links(page)).toEqual(LINKS);
  expect(await styles(page)).toEqual(NAMES);
  await undo(page);
  await expect(layers(page)).toHaveCount(3);
  expect(await styles(page)).toEqual(NAMES);

  // The rectangle follows its style.
  await expectShows(page, [255, 0, 0]);
  await pickHex(page, panel(page).getByTestId('style-1-colour'), '#0000ff');
  await expectShows(page, [0, 0, 255]);
  await page.screenshot({ path: info.outputPath('recoloured.png') });
  await undo(page);
  await expectShows(page, [255, 0, 0]);

  // The frame follows the mode of the file.
  await expectShows(page, [255, 0, 0], TILE);
  await expect(modes(page).locator('option')).toHaveText(['Mode 1', 'Night']);
  await modes(page).selectOption({ label: 'Night' });
  await expectShows(page, [0, 0, 255], TILE);
  await expectShows(page, [255, 0, 0]);
  await page.screenshot({ path: info.outputPath('night.png') });
  await undo(page);
  await expectShows(page, [255, 0, 0], TILE);

  // One step holds the layers, the styles and the variables.
  await undo(page);
  await expect(layers(page)).toHaveCount(0);
  expect(await styles(page)).toEqual([]);
  await undo(page, 'ControlOrMeta+Shift+z');
  await expect(layers(page)).toHaveCount(3);
  expect(await styles(page)).toEqual(NAMES);

  // Back in the first file, which has them all.
  await page.getByTestId('files').click();
  await page
    .getByRole('dialog', { name: 'Files in this browser' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: 'Rename Untitled', exact: true }) })
    .locator('.vs-file-open')
    .click();
  await expect(page.getByTestId('files').locator('.vs-file-name')).toHaveText('Untitled');
  await expect(layers(page)).toHaveCount(3);
  await search(page, 'paste', 'paste');
  await expect(layers(page)).toHaveCount(6);
  expect(await links(page)).toEqual(LINKS);
  expect(await styles(page)).toEqual(NAMES);
  expect(errors).toEqual([]);
});

test('a paste in the same file follows a style renamed since the copy', async ({ page }) => {
  const errors = await open(page);
  await styled(page);
  await search(page, 'copy', 'copy');
  expect(await styles(page)).toEqual(NAMES);
  const name = panel(page).getByRole('textbox', { name: 'Style 1 name', exact: true });
  await name.fill('Renamed');
  await name.press('Enter');
  await search(page, 'paste', 'paste');
  await expect(layers(page)).toHaveCount(6);
  expect(await links(page)).toEqual([['Renamed'], ['Heading'], ['Tile']]);
  expect(await styles(page)).toEqual(['Renamed', 'Heading', 'Tile']);
  expect(errors).toEqual([]);
});

clipboardTest(
  'Ctrl+C and Ctrl+V take the styles and variables to another tab',
  async ({ page, context }) => {
    await page.bringToFront();
    const errors = await open(page);
    await styled(page);
    await canvas(page).focus();
    await page.keyboard.press('ControlOrMeta+c');
    // The copy writes the clipboard on its own time.
    await expect
      .poll(() => page.evaluate(async () => (await navigator.clipboard.readText()).length))
      .toBeGreaterThan(500);

    const other = await context.newPage();
    await other.bringToFront();
    const more = await open(other);
    await expect(layers(other)).toHaveCount(0);
    await canvas(other).focus();
    await other.keyboard.press('ControlOrMeta+v');
    await expect(layers(other)).toHaveCount(3);
    expect(await links(other)).toEqual(LINKS);
    expect(await styles(other)).toEqual(NAMES);
    await other.keyboard.press('ControlOrMeta+v');
    await expect(layers(other)).toHaveCount(6);
    expect(await styles(other)).toEqual(NAMES);
    expect([...errors, ...more]).toEqual([]);
  },
);
