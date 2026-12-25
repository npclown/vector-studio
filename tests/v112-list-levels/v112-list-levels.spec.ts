import type { TextLayoutResult, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  button,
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

// V-112 contract (docs/plans/viz-v112-list-levels-contract.md), V112-A7: in the studio, the
// numbered list by button and key and its levels by Tab, checked in the document, a PNG and an
// SVG export and, in the headed projects, the pixels of the WebGPU canvas. Runs in
// playwright.v112-list-levels.config.ts. Every key goes through Playwright to its own page.

const BOX = { width: 320, height: 400 };
const SIZE = 24;
/** V112-L1: a level at this size. */
const LEVEL = 1.5 * SIZE;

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

const paragraphsOf = (page: Page, id: string) =>
  page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return (editor.query({ type: 'node', id: nodeId }) as TextNodeV8).paragraphs;
  }, id);

const editing = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __p5Host: Hook }).__p5Host.editor.getSnapshot().textEdit !== null,
  );

/** The text box on the canvas (headed only) and in a PNG export, each with its origin. */
async function pictures(page: Page, id: string) {
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [] });
  const canvas = await canvasPixels(page);
  await run(page, { type: 'setSelection', ids: [id] });
  const exported = await exportPixels(page, BOX.width, BOX.height);
  return [
    ...(canvas === null ? [] : [['canvas', canvas, [LEFT, TOP]] as const]),
    ['exported', exported, [0, 0]] as const,
  ];
}

const number = { list: 'number' };

test('V112-A7 the numbered list by button and key, levels by Tab', async ({ page }) => {
  const errors = await open(page);
  const id = await fixedText(page, 'HH\nHH\nHH\nHH');
  const list = button(page, 'numbered-list');
  await expect(list).toHaveAttribute('aria-pressed', 'false');
  await list.click();
  await expect(list).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'bullet-list')).toHaveAttribute('aria-pressed', 'false');
  // Focus stays on the canvas, so the key reaches it.
  await page.keyboard.press('Control+Shift+7');
  await expect(list).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+Shift+7');
  expect(await paragraphsOf(page, id)).toEqual([number, number, number, number]);

  // Tab in edit mode: the second item one level in, the third two, and one back out.
  await run(page, { type: 'enterTextEdit', id, anchor: 4, focus: 4 });
  await page.keyboard.press('Tab');
  await run(page, { type: 'enterTextEdit', id, anchor: 7, focus: 7 });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  expect(await editing(page)).toBe(true);
  expect(await paragraphsOf(page, id)).toEqual([
    number,
    { ...number, level: 2 },
    { ...number, level: 3 },
    number,
  ]);
  // The text still takes typing: Tab did not move the focus away.
  await page.keyboard.type('H');
  await page.keyboard.press('Backspace');

  const { lines } = await layoutOf(page, id);
  expect(lines.map(({ left }) => left)).toEqual([LEVEL, 2 * LEVEL, 3 * LEVEL, LEVEL]);
  for (const [source, pixels, origin] of await pictures(page, id)) {
    lines.forEach((line, k) => {
      const band = { top: line.top, bottom: line.top + line.height };
      const text = inkBox(pixels, origin, { left: line.left, right: BOX.width, ...band })!;
      // An H of Arial or Liberation Sans stands 0.08 em inside its advance.
      expect(Math.abs(text.left - line.left - 2), `${source} line ${k}`).toBeLessThanOrEqual(1.5);
      // The number is in the slot beside the text, a gap before it, and nothing left of the slot.
      const marker = inkBox(pixels, origin, {
        left: line.left - LEVEL,
        right: line.left - 1,
        ...band,
      })!;
      expect(marker, `${source} marker ${k}`).not.toBeNull();
      expect(marker.right, `${source} marker ${k}`).toBeLessThan(line.left - 0.3 * SIZE);
      expect(marker.right, `${source} marker ${k}`).toBeGreaterThan(line.left - 0.75 * SIZE);
      if (line.left > LEVEL) {
        const before = inkBox(pixels, origin, { left: 0, right: line.left - LEVEL - 1, ...band });
        expect(before, `${source} before ${k}`).toBeNull();
      }
    });
  }
  const svg = await page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return JSON.stringify(editor.query({ type: 'exportSvg', ids: [nodeId] }));
  }, id);
  // A marker is a text of its own, one tspan a character.
  for (const marker of ['1', 'a', 'i', '2']) {
    expect(svg).toMatch(new RegExp(`>${marker}</tspan><tspan[^>]*>\\.</tspan></text>`, 'u'));
  }

  // Enter on an empty item at the second level moves it out, then ends the list.
  await run(page, { type: 'enterTextEdit', id, anchor: 5, focus: 5 });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  const ended = await paragraphsOf(page, id);
  expect(ended?.[2]).toEqual({});
  await run(page, { type: 'exitTextEdit' });
  // Outside edit mode Tab is the canvas's key and changes no level.
  await page.keyboard.press('Tab');
  expect(await paragraphsOf(page, id)).toEqual(ended);
  expect(errors).toEqual([]);
});

test('V112-A7 a list of ten items keeps 10. inside the text box', async ({ page }) => {
  const errors = await open(page);
  const id = await fixedText(page, Array.from({ length: 10 }, () => 'HH').join('\n'));
  await page.keyboard.press('Control+Shift+7');
  const { lines } = await layoutOf(page, id);
  expect(lines).toHaveLength(10);
  // V112-L1: three characters give every item of the list the wider slot.
  const left = (1.5 + 0.7) * SIZE;
  for (const line of lines) expect(Math.abs(line.left - left)).toBeLessThan(1e-9);
  for (const [source, pixels, origin] of await pictures(page, id)) {
    const band = (k: number) => ({ top: lines[k]!.top, bottom: lines[k]!.top + lines[k]!.height });
    const one = inkBox(pixels, origin, { left: 0, right: left - 1, ...band(0) })!;
    const ten = inkBox(pixels, origin, { left: 0, right: left - 1, ...band(9) })!;
    // Both end the same gap before the text; "10." is wider and starts inside the box.
    expect(Math.abs(one.right - ten.right), source).toBeLessThanOrEqual(1);
    expect(ten.left, source).toBeGreaterThan(1);
    expect(ten.right - ten.left, source).toBeGreaterThan(one.right - one.left + 0.4 * SIZE);
    const text = inkBox(pixels, origin, { left, right: BOX.width, ...band(9) })!;
    expect(Math.abs(text.left - left - 2), source).toBeLessThanOrEqual(1.5);
  }
  expect(errors).toEqual([]);
});

test('V112-A7 Korean typed into a numbered item, then Tab', async ({ page }) => {
  const errors = await open(page);
  const id = await fixedText(page, 'HH\nHH');
  await page.keyboard.press('Control+Shift+7');
  await run(page, { type: 'enterTextEdit', id, anchor: 5, focus: 5 });
  const session = await page.context().newCDPSession(page);
  await session.send('Input.imeSetComposition', { text: 'ㅎ', selectionStart: 1, selectionEnd: 1 });
  await session.send('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
  await session.send('Input.insertText', { text: '한' });
  await page.keyboard.press('Tab');
  const node = await page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
    return [value.runs.map(({ text }) => text).join(''), value.paragraphs];
  }, id);
  expect(node).toEqual(['HH\nHH한', [number, { ...number, level: 2 }]]);
  expect(await editing(page)).toBe(true);
  expect(errors).toEqual([]);
});
