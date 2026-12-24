import type { TextLayoutResult, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  button,
  canvasInk,
  canvasPixels,
  exportInk,
  exportPixels,
  LEFT,
  open,
  run,
  setup,
  TOP,
  type Hook,
  type Pixels,
} from '../support/text-style-page.js';

// V-70 contract (docs/plans/viz-v70-text-formatting-contract.md), V70-A8: in the studio, the
// strikethrough by key and button, the weight and the vertical alignment by menu and the bullet list by
// button and key, checked in the document, a PNG export
// and, in the headed projects, the pixels of the WebGPU canvas. Runs in
// playwright.v70-text-formatting.config.ts.

const FAMILY = 'V70 Test';

/** The node's runs as [text, weight, strikethrough]. */
async function runs(page: Page, id: string) {
  return page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const node = editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
    return node.runs.map((entry) => [
      entry.text,
      entry.weight ?? 400,
      entry.strikethrough === true,
    ]);
  }, id);
}

/** The ink of the text outside edit mode, on the canvas and in a PNG export. */
async function measure(page: Page, id: string) {
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [] });
  const canvas = await canvasInk(page);
  await run(page, { type: 'setSelection', ids: [id] });
  return { canvas, exported: await exportInk(page) };
}

test('V70-A8 the strikethrough by key and by button, over the glyphs', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  await expect(button(page, 'strikethrough')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+Shift+x');
  expect(await runs(page, id)).toEqual([['HHHH', 400, true]]);
  await expect(button(page, 'strikethrough')).toHaveAttribute('aria-pressed', 'true');
  // By button: focus stays on the canvas, so the key still reaches it.
  await button(page, 'strikethrough').click();
  expect(await runs(page, id)).toEqual([['HHHH', 400, false]]);
  await page.keyboard.press('Control+Shift+x');
  const struck = await measure(page, id);
  await button(page, 'strikethrough').click();
  const plain = await measure(page, id);
  await test.info().attach('ink', { body: JSON.stringify({ plain, struck }, null, 1) });

  const layout = await page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.query({ type: 'textLayout', id: nodeId })!;
    return { baseline: value.clusters[0]!.y, width: value.width, scale: devicePixelRatio };
  }, id);
  for (const source of ['canvas', 'exported'] as const) {
    if (plain[source] === null) continue;
    expect(plain[source].bar, source).toBeNull();
    // V70-R1: 0.33 × 60 = 19.8 over the baseline, 0.06 × 60 = 3.6 high, as wide as the text.
    const bar = struck[source]!.bar!;
    expect(Math.abs(bar.top - (layout.baseline - 19.8)), source).toBeLessThanOrEqual(1);
    const height = source === 'canvas' ? Math.round(3.6 * layout.scale) : 3;
    expect(Math.abs(bar.rows - height), source).toBeLessThanOrEqual(source === 'canvas' ? 0 : 1);
    expect(Math.abs(bar.left), source).toBeLessThanOrEqual(1);
    expect(Math.abs(bar.right - layout.width), source).toBeLessThanOrEqual(1);
  }
  expect(errors).toEqual([]);
});

test('V70-A8 the weight menu restyles the text selection', async ({ page }) => {
  const errors = await open(page);
  // A family with a regular face and a black one, so that 900 is its own face.
  await page.evaluate(async (family: string) => {
    const faces = [
      new FontFace(family, "local('Arial'), local('Liberation Sans')", { weight: '400' }),
      new FontFace(family, "local('Arial Black'), local('Liberation Sans Bold')", {
        weight: '900',
      }),
    ];
    for (const face of faces) document.fonts.add(await face.load());
  }, FAMILY);
  const id = await setup(page);
  const menu = page.getByLabel('Font weight', { exact: true });
  await expect(menu).toHaveValue('400');
  await run(page, { type: 'setTextStyle', id, start: 0, end: 4, style: { family: FAMILY } });
  await menu.selectOption('900');
  expect(await runs(page, id)).toEqual([['HHHH', 900, false]]);
  await expect(button(page, 'bold')).toHaveAttribute('aria-pressed', 'true');
  const black = await measure(page, id);
  await menu.selectOption('400');
  expect(await runs(page, id)).toEqual([['HHHH', 400, false]]);
  await expect(button(page, 'bold')).toHaveAttribute('aria-pressed', 'false');
  const regular = await measure(page, id);
  await test.info().attach('ink', { body: JSON.stringify({ regular, black }, null, 1) });
  for (const source of ['canvas', 'exported'] as const) {
    if (regular[source] === null) continue;
    expect(regular[source].total, source).toBeGreaterThan(100);
    expect(black[source]!.total, source).toBeGreaterThan(regular[source].total * 1.15);
  }
  await run(page, { type: 'undo' });
  expect(await runs(page, id)).toEqual([['HHHH', 900, false]]);
  expect(errors).toEqual([]);
});

const BOX = { width: 250, height: 300 };
const LIST_SIZE = 40;

/** A fixed 250 × 300 text at (200, 200) with the given text, selected. */
async function fixedText(page: Page, text: string): Promise<string> {
  const first = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'deleteNodes', ids: [first] });
  const [id] = await run(page, {
    type: 'createText',
    frame: { x: LEFT, y: TOP, ...BOX },
    runs: [{ text, family: 'Arial', size: LIST_SIZE, color: { r: 0, g: 0, b: 0, a: 1 } }],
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

type Box = Readonly<{ left: number; right: number; top: number; bottom: number }>;

/** The bounds of the ink in a part of the text box, in page units from the box, or null. */
function inkBox(pixels: Pixels, origin: readonly [number, number], part: Box): Box | null {
  const { rgba, width, scale } = pixels;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let y = Math.round(part.top * scale); y < Math.round(part.bottom * scale); y += 1) {
    for (let x = Math.round(part.left * scale); x < Math.round(part.right * scale); x += 1) {
      const px = Math.round(origin[0] * scale) + x;
      const py = Math.round(origin[1] * scale) + y;
      if (rgba[(py * width + px) * 4]! < 128) {
        xs.push(x);
        ys.push(y);
      }
    }
  }
  if (xs.length === 0) return null;
  const bound = (values: number[]) =>
    values.reduce(([low, high], v) => [Math.min(low!, v), Math.max(high!, v)], [Infinity, -1]);
  const [left, right] = bound(xs);
  const [top, bottom] = bound(ys);
  return {
    left: left! / scale,
    right: (right! + 1) / scale,
    top: top! / scale,
    bottom: (bottom! + 1) / scale,
  };
}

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

test('V70-A8 the bullet list by button and key: markers and hanging wraps', async ({ page }) => {
  const errors = await open(page);
  // 242 wide on one line, so only the indent of 60 wraps the second paragraph.
  const id = await fixedText(page, 'HH\nHHHH HHHH\nHH');
  const list = button(page, 'bullet-list');
  await expect(list).toHaveAttribute('aria-pressed', 'false');
  expect((await layoutOf(page, id)).lines).toHaveLength(3);
  await list.click();
  await expect(list).toHaveAttribute('aria-pressed', 'true');
  // Focus stays on the canvas, so the key reaches it.
  await page.keyboard.press('Control+Shift+8');
  await expect(list).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+Shift+8');
  await expect(list).toHaveAttribute('aria-pressed', 'true');

  const { lines } = await layoutOf(page, id);
  expect(lines.map(({ start, left }) => [start, left])).toEqual([
    [0, 60],
    [3, 60],
    [8, 60],
    [13, 60],
  ]);
  for (const [source, pixels, origin] of await pictures(page, id)) {
    lines.forEach((line, k) => {
      const band = { top: line.top, bottom: line.top + line.height };
      const text = inkBox(pixels, origin, { left: 60, right: BOX.width, ...band })!;
      // An H of Arial or Liberation Sans stands 0.08 em inside its advance.
      expect(Math.abs(text.left - 63), `${source} line ${k}`).toBeLessThanOrEqual(1.5);
      const marker = inkBox(pixels, origin, { left: 0, right: 59, ...band });
      if (k === 2) {
        expect(marker, `${source} wrapped line`).toBeNull();
        return;
      }
      const middle = (marker!.left + marker!.right) / 2;
      expect(Math.abs(middle - 30), `${source} marker ${k}`).toBeLessThanOrEqual(1.5);
      expect(marker!.top, source).toBeGreaterThan(text.top);
      expect(marker!.bottom, source).toBeLessThan(text.bottom);
    });
  }

  // Typing: Enter continues the list, and a second one ends it.
  await run(page, { type: 'enterTextEdit', id, anchor: 15, focus: 15 });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  const ended = await page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const node = editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
    return [node.runs.map(({ text }) => text).join(''), node.paragraphs];
  }, id);
  const bullet = { list: 'bullet' };
  expect(ended).toEqual(['HH\nHHHH HHHH\nHH\nx', [bullet, bullet, bullet, {}]]);
  expect(errors).toEqual([]);
});

test('V70-A8 the vertical alignment menu moves the text of a fixed box', async ({ page }) => {
  const errors = await open(page);
  const id = await fixedText(page, 'HHHH');
  const menu = page.getByLabel('Vertical align', { exact: true });
  await expect(menu).toBeEnabled();
  const { height } = await layoutOf(page, id);
  const tops: Record<string, number> = {};
  for (const [value, k] of [
    ['top', 0],
    ['middle', 0.5],
    ['bottom', 1],
  ] as const) {
    if (value !== 'top') await menu.selectOption(value);
    await expect(menu).toHaveValue(value);
    for (const [source, pixels, origin] of await pictures(page, id)) {
      const ink = inkBox(pixels, origin, { left: 0, right: 240, top: 0, bottom: BOX.height })!;
      tops[source] ??= ink.top;
      const moved = ink.top - tops[source];
      expect(Math.abs(moved - (BOX.height - height) * k), `${source} ${value}`).toBeLessThanOrEqual(
        1,
      );
    }
  }
  await run(page, { type: 'setTextProps', id, sizing: 'autoHeight' });
  await expect(menu).toBeDisabled();
  expect(errors).toEqual([]);
});

// V-82 contract (docs/plans/viz-v82-dragged-text-box-contract.md), V82-A3.
test('V82-A3 a dragged text box keeps its size and aligns vertically', async ({ page }) => {
  const errors = await open(page);
  const first = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'deleteNodes', ids: [first] });
  await run(page, { type: 'setSnapping', enabled: false });
  await page.getByTestId('tool-text').click();
  const canvas = (await page.locator('[data-testid="canvas-host"] canvas').boundingBox())!;
  await page.mouse.move(canvas.x + LEFT, canvas.y + TOP);
  await page.mouse.down();
  await page.mouse.move(canvas.x + LEFT + 100, canvas.y + TOP + 100);
  await page.mouse.move(canvas.x + LEFT + BOX.width, canvas.y + TOP + BOX.height);
  await page.mouse.up();
  await page.keyboard.type('HHHH');
  const node = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.query({ type: 'node', id: editor.getSnapshot().selection[0]! }) as TextNodeV8;
  });
  expect(node.sizing).toBe('fixed');
  const { x, y, width, height } = node.frame;
  for (const [actual, expected] of [
    [x, LEFT],
    [y, TOP],
    [width, BOX.width],
    [height, BOX.height],
  ] as const) {
    expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1);
  }
  const menu = page.getByLabel('Vertical align', { exact: true });
  await expect(menu).toBeEnabled();
  await run(page, { type: 'exitTextEdit' });
  const line = (await layoutOf(page, node.id)).height;
  const tops: Record<string, number> = {};
  for (const value of ['top', 'bottom']) {
    if (value === 'bottom') await menu.selectOption(value);
    for (const [source, pixels, origin] of await pictures(page, node.id)) {
      const ink = inkBox(pixels, origin, { left: 0, right: 240, top: 0, bottom: BOX.height })!;
      if (value === 'top') tops[source] = ink.top;
      else expect(Math.abs(ink.top - tops[source]! - (height - line)), source).toBeLessThan(2);
    }
  }
  expect(errors).toEqual([]);
});

test('V70-A8 text laid out in segments keeps the lines of one request', async ({ page }) => {
  const errors = await open(page);
  const count = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const color = { r: 0, g: 0, b: 0, a: 1 };
    const wrong: string[] = [];
    let lines = 0;
    for (const size of [9, 13.3, 16, 27.7, 60, 100]) {
      // Short paragraphs 0, 2 and 5 become the bullet in turn, so that no line count changes.
      const runs = [
        { text: 'ab\nThe quick brown fox jumps', family: 'Arial', size, color },
        { text: ' over 다람쥐 헌 쳇바퀴에\n가', family: 'Georgia', size: size * 0.7, color },
        {
          text: '\n\nlazy dogs, again and again\n',
          family: 'Arial',
          size,
          color,
          weight: 700 as const,
        },
        { text: 'x', family: 'Arial', size, color },
      ];
      const layoutWith = (bullet: number | null) => {
        const result = editor.execute({
          type: 'createText',
          frame: { x: 0, y: 0, width: size * 9.37, height: 100 },
          runs,
          sizing: 'fixed',
          ...(bullet === null
            ? {}
            : {
                paragraphs: Array.from({ length: 6 }, (_, k) =>
                  k === bullet ? { list: 'bullet' as const } : {},
                ),
              }),
        });
        if (!result.ok) throw new Error(result.code);
        return editor.query({ type: 'textLayout', id: result.ids[0]! })!.lines;
      };
      const whole = layoutWith(null);
      for (const bullet of [0, 2, 5]) {
        const cut = layoutWith(bullet);
        if (cut.length !== whole.length) wrong.push(`${size}/${bullet}: ${cut.length} lines`);
        cut.forEach((line, k) => {
          const other = whole[k]!;
          lines += 1;
          const near = (['top', 'baseline', 'width', 'height'] as const).every(
            (key) => Math.abs(line[key] - other[key]) <= 0.1,
          );
          if (line.start !== other.start || line.end !== other.end || !near) {
            wrong.push(`${size}/${bullet}/${k}: ${JSON.stringify([line, other])}`);
          }
        });
      }
    }
    return { wrong, lines };
  });
  expect(count.wrong).toEqual([]);
  expect(count.lines).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});
