import type { TextLayoutResult, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  canvasPixels,
  exportPixels,
  inkBox,
  LEFT,
  open,
  run,
  setup,
  TOP,
  type Hook,
} from '../support/text-style-page.js';

// V-115 contract (docs/plans/viz-v115-text-case-spacing-contract.md), V115-A7: in the studio, the
// letter case menu and the paragraph spacing field, checked in the document, a PNG and an SVG
// export and, in the headed projects, the pixels of the WebGPU canvas. Runs in
// playwright.v115-text-case-spacing.config.ts. Every key goes through Playwright to its own page.

const BOX = { width: 320, height: 400 };
const SIZE = 40;

/** A fixed 320 × 400 text at (200, 200) with the given text, selected. */
async function fixedText(page: Page, text: string): Promise<string> {
  const first = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'deleteNodes', ids: [first] });
  const [id] = await run(page, {
    type: 'createText',
    frame: { x: LEFT, y: TOP, ...BOX },
    runs: [{ text, family: 'Arial', size: SIZE, color: { r: 0, g: 0, b: 0, a: 1 } }],
    sizing: 'fixed',
  });
  await run(page, { type: 'setTool', tool: 'select' });
  await run(page, { type: 'setSelection', ids: [id!] });
  return id!;
}

const layoutOf = (page: Page, id: string): Promise<TextLayoutResult> =>
  page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.query({ type: 'textLayout', id: nodeId })!;
  }, id);

const nodeOf = (page: Page, id: string) =>
  page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
  }, id);

const svgOf = (page: Page, id: string) =>
  page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return JSON.stringify(editor.query({ type: 'exportSvg', ids: [nodeId] }));
  }, id);

/** The text box on the canvas (headed only) and in a PNG export, each with its origin. */
async function pictures(page: Page, id: string) {
  await run(page, { type: 'setSelection', ids: [] });
  const canvas = await canvasPixels(page);
  await run(page, { type: 'setSelection', ids: [id] });
  const exported = await exportPixels(page, BOX.width, BOX.height);
  return [
    ...(canvas === null ? [] : [['canvas', canvas, [LEFT, TOP]] as const]),
    ['exported', exported, [0, 0]] as const,
  ];
}

/** The ink of each line's band, over the box's width. */
async function lineInk(page: Page, id: string) {
  const { lines } = await layoutOf(page, id);
  const found = [];
  for (const [source, pixels, origin] of await pictures(page, id)) {
    const boxes = lines.map((line) =>
      inkBox(pixels, origin, {
        left: 0,
        right: BOX.width,
        top: line.top,
        bottom: line.top + line.height,
      })!,
    );
    found.push({ source, pixels, origin, boxes });
  }
  return { lines, found };
}

test('V115-A7 upper case from the panel draws and exports capitals', async ({ page }) => {
  const errors = await open(page);
  const id = await fixedText(page, 'hnhn\nHNHN');
  const typed = await lineInk(page, id);
  for (const { source, boxes } of typed.found) {
    // Small letters are narrower than the capitals of the second line.
    expect(boxes[1]!.right - boxes[0]!.right, source).toBeGreaterThan(0.3 * SIZE);
  }
  const menu = page.getByLabel('Letter case');
  await expect(menu).toHaveValue('none');
  await menu.selectOption('upper');
  const node = await nodeOf(page, id);
  // The typed characters stay in the document.
  expect(node.runs).toMatchObject([{ text: 'hnhn\nHNHN', case: 'upper' }]);
  await expect(menu).toHaveValue('upper');
  const cased = await lineInk(page, id);
  for (const { source, boxes } of cased.found) {
    // Both lines now show the same capitals.
    expect(Math.abs(boxes[0]!.right - boxes[1]!.right), source).toBeLessThanOrEqual(1);
    expect(Math.abs(boxes[0]!.left - boxes[1]!.left), source).toBeLessThanOrEqual(1);
    const height = (k: number) => boxes[k]!.bottom - boxes[k]!.top;
    expect(Math.abs(height(0) - height(1)), source).toBeLessThanOrEqual(1);
  }
  const svg = await svgOf(page, id);
  expect(svg.match(/>H<\/tspan>/gu)).toHaveLength(4);
  expect(svg.match(/>N<\/tspan>/gu)).toHaveLength(4);
  expect(svg).not.toMatch(/>[hn]<\/tspan>/u);

  await menu.selectOption('title');
  expect((await nodeOf(page, id)).runs).toMatchObject([{ text: 'hnhn\nHNHN', case: 'title' }]);
  expect(await svgOf(page, id)).toMatch(/>H<\/tspan><tspan[^>]*>n<\/tspan>/u);
  await menu.selectOption('none');
  expect((await nodeOf(page, id)).runs[0]).not.toHaveProperty('case');
  // One undo step a choice.
  await run(page, { type: 'undo' });
  expect((await nodeOf(page, id)).runs[0]!.case).toBe('title');
  expect(errors).toEqual([]);
});

test('V115-A7 the paragraph spacing field moves the paragraphs apart', async ({ page }) => {
  const errors = await open(page);
  const id = await fixedText(page, 'HH\nHH\nHH');
  const before = await lineInk(page, id);
  const field = page.getByLabel('Paragraph spacing');
  await expect(field).toHaveValue('0');
  await field.fill('30');
  await field.press('Enter');
  expect((await nodeOf(page, id)).paragraphSpacing).toBe(30);
  const after = await lineInk(page, id);
  expect(after.lines.map((line) => line.top)).toEqual(
    before.lines.map((line, k) => line.top + 30 * k),
  );
  after.found.forEach(({ source, pixels, origin, boxes }, n) => {
    boxes.forEach((box, k) => {
      // Each line's ink moved down by the spacing before it, and by nothing else.
      const was = before.found[n]!.boxes[k]!;
      expect(Math.abs(box.top - was.top - 30 * k), `${source} line ${k}`).toBeLessThanOrEqual(1);
      expect(Math.abs(box.left - was.left), `${source} line ${k}`).toBeLessThanOrEqual(1);
      expect(Math.abs(box.right - was.right), `${source} line ${k}`).toBeLessThanOrEqual(1);
    });
    // The gap between two paragraphs holds no ink.
    for (const k of [0, 1]) {
      const line = after.lines[k]!;
      const gap = inkBox(pixels, origin, {
        left: 0,
        right: BOX.width,
        top: line.top + line.height,
        bottom: after.lines[k + 1]!.top,
      });
      expect(gap, `${source} gap ${k}`).toBeNull();
    }
  });
  // The arrow keys step the field by one (V-92).
  await field.press('ArrowUp');
  expect((await nodeOf(page, id)).paragraphSpacing).toBe(31);
  await field.fill('0');
  await field.press('Enter');
  expect(await nodeOf(page, id)).not.toHaveProperty('paragraphSpacing');
  expect(errors).toEqual([]);
});

test('V115-U1 the menu changes the letters of gradient edit mode only', async ({ page }) => {
  const errors = await open(page);
  const id = await fixedText(page, 'abcd');
  const color = {
    kind: 'linear',
    transform: [1, 0, 0, 1, 0, 0],
    stops: [
      { offset: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
      { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
    ],
    spread: 'pad',
  } as const;
  await run(page, { type: 'setTextStyle', id, start: 1, end: 3, style: { color } });
  await run(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  const toggle = page.getByTestId('text-gradient-edit');
  await toggle.click();
  await expect(toggle).toHaveText('Done');
  const mode = () =>
    page.evaluate(() => {
      const { gradientEdit, textEdit } = (
        window as unknown as { __p5Host: Hook }
      ).__p5Host.editor.getSnapshot();
      return { paint: gradientEdit?.paint ?? null, textEdit };
    });
  // Text edit has ended (V91-U2), so the menu's range is the mode's, not a text selection.
  expect(await mode()).toEqual({ paint: { kind: 'text', start: 1, end: 3 }, textEdit: null });
  const menu = page.getByLabel('Letter case');
  await expect(menu).toBeEnabled();
  await expect(menu).toHaveValue('none');
  await menu.selectOption('upper');
  await expect(menu).toHaveValue('upper');
  const runs = (await nodeOf(page, id)).runs;
  expect(runs.map((part) => [part.text, part.case ?? null])).toEqual([
    ['a', null],
    ['bc', 'upper'],
    ['d', null],
  ]);
  expect(runs[1]!.color).toMatchObject({ kind: 'linear' });
  expect((await mode()).paint).toEqual({ kind: 'text', start: 1, end: 3 });
  expect((await svgOf(page, id)).replace(/<[^>]*>/gu, '')).toContain('aBCd');
  await run(page, { type: 'undo' });
  expect((await nodeOf(page, id)).runs.some((part) => 'case' in part)).toBe(false);
  expect(errors).toEqual([]);
});

test('V115-A13 truncation by the panel cuts the canvas and the exports', async ({ page }) => {
  const errors = await open(page);
  const id = await fixedText(page, 'HH\nHH\nHH\nHH\nHH');
  const whole = await layoutOf(page, id);
  expect(whole.lines).toHaveLength(5);
  const box = page.getByLabel('Truncate text');
  const limit = page.getByLabel('Max lines');
  await expect(box).not.toBeChecked();
  await expect(limit).toBeDisabled();
  await box.check();
  expect((await nodeOf(page, id)).truncate).toBe(true);
  // Every line fits the 400 high box, so nothing is cut yet.
  expect((await layoutOf(page, id)).lines).toHaveLength(5);
  await expect(limit).toBeEnabled();
  await expect(limit).toHaveValue('');
  await limit.fill('2.5');
  await limit.press('Enter');
  expect(await nodeOf(page, id)).not.toHaveProperty('maxLines');
  await limit.fill('2');
  await limit.press('Enter');
  expect((await nodeOf(page, id)).maxLines).toBe(2);
  const cut = await layoutOf(page, id);
  expect(cut.lines).toHaveLength(2);
  expect(cut.lines[1]!.width).toBeGreaterThan(whole.lines[1]!.width);
  /** Ink below `top` and, on the last kept line, right of the letters (the ellipsis). */
  const inks = async (top: number, kept: number) => {
    const found = [];
    for (const [source, pixels, origin] of await pictures(page, id)) {
      const line = whole.lines[kept - 1]!;
      found.push({
        source,
        below: inkBox(pixels, origin, { left: 0, right: BOX.width, top, bottom: BOX.height }),
        dots: inkBox(pixels, origin, {
          left: line.left + line.width + 1,
          right: BOX.width,
          top: line.top,
          bottom: line.top + line.height,
        }),
      });
    }
    return found;
  };
  for (const { source, below, dots } of await inks(cut.height, 2)) {
    expect(below, source).toBeNull();
    expect(dots, source).not.toBeNull();
  }
  const text = (await svgOf(page, id)).replace(/<[^>]*>/gu, '');
  expect(text.match(/H/gu)).toHaveLength(4);
  expect(text).toContain('…');

  // The arrow keys step the limit, and an empty field clears it.
  await limit.press('ArrowUp');
  expect((await nodeOf(page, id)).maxLines).toBe(3);
  await limit.fill('');
  await limit.press('Enter');
  expect(await nodeOf(page, id)).not.toHaveProperty('maxLines');
  expect((await layoutOf(page, id)).lines).toHaveLength(5);

  // A lower box cuts by its height.
  const line = whole.lines[0]!.height;
  await run(page, {
    type: 'setFrames',
    frames: [{ id, frame: { x: LEFT, y: TOP, width: BOX.width, height: line * 3 + 2 } }],
  });
  expect((await layoutOf(page, id)).lines).toHaveLength(3);
  for (const { source, below, dots } of await inks(line * 3 + 2, 3)) {
    expect(below, source).toBeNull();
    expect(dots, source).not.toBeNull();
  }

  // In text edit the canvas shows the whole text again (headed projects only).
  await run(page, { type: 'setSelection', ids: [id] });
  await run(page, { type: 'enterTextEdit', id, anchor: 0 });
  const editing = await canvasPixels(page);
  if (editing !== null) {
    const below = { left: 0, right: BOX.width, top: line * 3 + 2, bottom: BOX.height };
    expect(inkBox(editing, [LEFT, TOP], below)).not.toBeNull();
  }
  await run(page, { type: 'exitTextEdit' });
  for (const { source, below } of await inks(line * 3 + 2, 3)) expect(below, source).toBeNull();

  await run(page, { type: 'setSelection', ids: [id] });
  await box.uncheck();
  const plain = await nodeOf(page, id);
  expect('truncate' in plain || 'maxLines' in plain).toBe(false);
  expect(errors).toEqual([]);
});
