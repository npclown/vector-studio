import type { Command, Editor } from '@vector-studio/editor-core';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/clipboard-keeper';

// V-104 contract (docs/plans/viz-v104-copy-as-contract.md), V104-A4 and A5: the selection copied
// to the system clipboard as a PNG image or as SVG text, in the studio on the next-host page
// (`?test=1&layout=studio`), from the canvas menu, a layer row's menu and the key. Runs in
// playwright.v104-copy-as.config.ts. The tests write to the real system clipboard; the
// `clipboard-keeper` fixture puts back what it held (V104-T1).

type Hook = Readonly<{ editor: Editor }>;

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

/** What must not change: the document, the undo depth and the editor's own clipboard. */
async function stateOf(page: Page) {
  return page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, history } = editor.getSnapshot();
    return {
      document: JSON.stringify(document),
      history: JSON.stringify(history),
      clipboard: editor.query({ type: 'clipboard' }),
    };
  });
}

/** The SVG export and the export bounds of `ids`, as the editor's queries give them. */
async function exportOf(page: Page, ids: readonly string[]) {
  return page.evaluate((list: readonly string[]) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const scene = editor.query({ type: 'exportScene', ids: list });
    return { svg: editor.query({ type: 'exportSvg', ids: list }), bounds: scene?.bounds ?? null };
  }, ids);
}

/** The client point of the page point `(x, y)` on the studio canvas. */
async function client(page: Page, x: number, y: number) {
  return page.evaluate(
    (point) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const { position, zoom } = editor.getSnapshot().viewport;
      const canvas = document.querySelector<HTMLCanvasElement>(
        '[data-testid="studio-canvas"] canvas',
      )!;
      const rect = canvas.getBoundingClientRect();
      return {
        x: rect.left + canvas.clientLeft + (point.x - position.x) * zoom,
        y: rect.top + canvas.clientTop + (point.y - position.y) * zoom,
      };
    },
    { x, y },
  );
}

type Held = Readonly<{
  types: readonly string[];
  /**
   * Whether its plain text is the expected one, or null without text. The text itself stays in
   * the page: on a person's machine it may be something they copied during the run.
   */
  textIs: boolean | null;
  /** The PNG's size and the RGBA of the pixels asked for, or null without an image. */
  image: Readonly<{ width: number; height: number; pixels: readonly number[][] }> | null;
}>;

/**
 * What the system clipboard holds; `at` are pixels of its image to read, and `expected` the
 * text to compare its plain text with (line ends apart: Windows writes its own).
 */
async function held(
  page: Page,
  at: readonly (readonly [number, number])[] = [],
  expected: string | null = null,
): Promise<Held> {
  return page.evaluate(
    async ({ points, wanted }) => {
      const [item] = await navigator.clipboard.read();
      if (item === undefined) return { types: [], textIs: null, image: null };
      const textIs = item.types.includes('text/plain')
        ? (await (await item.getType('text/plain')).text()).replaceAll('\r\n', '\n') === wanted
        : null;
      if (!item.types.includes('image/png')) return { types: [...item.types], textIs, image: null };
      const bitmap = await createImageBitmap(await item.getType('image/png'), {
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(bitmap, 0, 0);
      const pixels = points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
      return {
        types: [...item.types],
        textIs,
        image: { width: bitmap.width, height: bitmap.height, pixels },
      };
    },
    { points: at, wanted: expected },
  );
}

const notice = (page: Page) => page.getByTestId('copy-as-notice');
const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const SEED = 'v104 seed';

/** The studio with a red 80 × 60 and a blue 40 × 40 rectangle, 20 apart, without strokes. */
async function open(page: Page) {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
  const [red] = await ok(page, {
    type: 'createRectangle',
    name: 'red',
    frame: { x: 100, y: 100, width: 80, height: 60 },
  });
  const [blue] = await ok(page, {
    type: 'createRectangle',
    name: 'blue',
    frame: { x: 200, y: 100, width: 40, height: 40 },
  });
  await ok(page, { type: 'setStyle', ids: [red!], style: { fill: RED, stroke: null } });
  await ok(page, { type: 'setStyle', ids: [blue!], style: { fill: BLUE, stroke: null } });
  await ok(page, { type: 'setSelection', ids: [] });
  await page.bringToFront();
  await page.evaluate((text) => navigator.clipboard.writeText(text), SEED);
  return { red: red!, blue: blue! };
}

test('V104-A4 the canvas menu copies the layer as a PNG image and as SVG text', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { red } = await open(page);
  const before = await stateOf(page);
  const at = await client(page, 140, 130);
  const menuItem = async (id: string) => {
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect(page.getByTestId('context-menu')).toBeVisible();
    // V-117: both items stand in the "Copy/Paste as" submenu.
    await page.getByTestId('context-sub-copy-paste-as').click();
    await page.getByTestId(id).click();
    await expect(page.getByTestId('context-menu')).toBeHidden();
  };

  await menuItem('context-copy-as-png');
  await expect(notice(page)).toHaveText('Copied as PNG');
  await expect(notice(page)).toHaveAttribute('data-outcome', 'copied');
  // Polled: the Windows clipboard can be briefly locked by another reader.
  await expect.poll(async () => (await held(page)).types).toContain('image/png');
  const png = await held(page, [
    [0, 0],
    [40, 30],
    [79, 59],
  ]);
  expect(png.types).not.toContain('text/plain');
  expect(png.image).toEqual({
    width: 80,
    height: 60,
    pixels: [
      [255, 0, 0, 255],
      [255, 0, 0, 255],
      [255, 0, 0, 255],
    ],
  });

  await menuItem('context-copy-as-svg');
  await expect(notice(page)).toHaveText('Copied as SVG');
  const { svg } = await exportOf(page, [red]);
  expect(svg).toMatch(/^<svg /u);
  await expect.poll(async () => (await held(page, [], svg)).textIs).toBe(true);
  expect((await held(page)).types).not.toContain('image/png');

  // Neither copy is an edit, and the editor's own clipboard (Ctrl+V's fallback) stays empty.
  expect(await stateOf(page)).toEqual({ ...before, clipboard: null });
  // The canvas has the focus again: its keys work without a click.
  await page.keyboard.press('Delete');
  expect((await stateOf(page)).document).not.toBe(before.document);
  expect(errors).toEqual([]);
});

test('V104-A5 the key, a layer row and a selection that draws nothing', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { red, blue } = await open(page);

  // The key on the canvas, for two layers picked with real clicks: one image of both.
  const first = await client(page, 140, 130);
  const second = await client(page, 220, 120);
  await page.mouse.click(first.x, first.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(second.x, second.y);
  await page.keyboard.up('Shift');
  const before = await stateOf(page);
  await page.keyboard.press('ControlOrMeta+Shift+c');
  await expect(notice(page)).toHaveText('Copied as PNG');
  await expect.poll(async () => (await held(page)).types).toContain('image/png');
  const both = await held(page, [
    [40, 30],
    [120, 20],
    [90, 30],
    [120, 50],
  ]);
  expect((await exportOf(page, [red, blue])).bounds).toEqual({
    x: 100,
    y: 100,
    width: 140,
    height: 60,
  });
  expect(both.image).toEqual({
    width: 140,
    height: 60,
    pixels: [
      [255, 0, 0, 255],
      [0, 0, 255, 255],
      // Between the two and under the shorter one: transparent.
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
  });
  expect(await stateOf(page)).toEqual(before);
  // The list of shortcuts names the key.
  await page.getByTestId('shortcuts').click();
  await expect(page.getByTestId('shortcut-list')).toContainText('Copy as PNG');
  await page.keyboard.press('Escape');

  // A layer row's menu copies that row's layer (a row of a multiple selection keeps it, V-96).
  await ok(page, { type: 'setSelection', ids: [] });
  await page.getByTestId(`layer-name-${blue}`).click({ button: 'right' });
  await expect(page.getByTestId('layer-context-menu')).toBeVisible();
  await page.getByTestId('context-sub-copy-paste-as').click();
  await page.getByTestId('context-copy-as-svg').click();
  await expect(notice(page)).toHaveText('Copied as SVG');
  const { svg } = await exportOf(page, [blue]);
  await expect.poll(async () => (await held(page, [], svg)).textIs).toBe(true);

  // The command search (V-98) has both; a typed name and Enter copy the selection.
  await ok(page, { type: 'setSelection', ids: [red] });
  await page.getByTestId('commands').click();
  await page.keyboard.type('copy as');
  await expect(page.getByTestId('command-copyAsPng')).toContainText('Ctrl+Shift+C');
  await page.keyboard.type(' svg');
  await expect(page.getByTestId('command-copyAsSvg')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('command-dialog')).toBeHidden();
  const viaSearch = (await exportOf(page, [red])).svg;
  await expect.poll(async () => (await held(page, [], viaSearch)).textIs).toBe(true);
  await expect(notice(page)).toHaveText('Copied as SVG');

  // A hidden layer draws nothing: a notice, and the clipboard keeps what it held.
  await ok(page, { type: 'setLayerState', ids: [blue], visible: false });
  await page.getByTestId(`layer-name-${blue}`).click({ button: 'right' });
  await page.getByTestId('context-sub-copy-paste-as').click();
  await page.getByTestId('context-copy-as-png').click();
  await expect(notice(page)).toHaveText('Nothing to copy as PNG: the selection draws nothing');
  await expect(notice(page)).toHaveAttribute('data-outcome', 'not-copied');
  expect((await held(page, [], viaSearch)).textIs).toBe(true);
  expect(errors).toEqual([]);
});
