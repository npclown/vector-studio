import type { TextLayoutResult, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import {
  canvasPixels,
  exportPixels,
  LEFT,
  open,
  run,
  setup,
  TOP,
  type Hook,
  type Pixels,
} from '../support/text-style-page.js';

// V-161 contract (docs/plans/viz-v161-text-justify-links-spacing-contract.md), V161-A04: in the
// studio, a text justified by the panel, checked in its layout, by a press in text edit mode, in a
// PNG export and, in the headed projects, in the pixels of the WebGPU canvas. Runs in
// playwright.v161-text.config.ts. No test here uses the clipboard.

const BOX = { width: 320, height: 420 };
const PARAGRAPHS = [
  'The quick brown fox jumps over the lazy dog while the slow cat sleeps in the sun.',
  '양쪽 정렬은 낱말 사이의 빈칸을 늘려서 줄의 양쪽 끝을 상자에 맞춥니다.',
  'A last paragraph with a few more words, so that it wraps as well.',
];
const TEXT = PARAGRAPHS.join('\n');

async function fixedText(page: Page): Promise<string> {
  const first = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'deleteNodes', ids: [first] });
  const [id] = await run(page, {
    type: 'createText',
    frame: { x: LEFT, y: TOP, ...BOX },
    runs: [{ text: TEXT, family: 'Arial', size: 24, color: { r: 0, g: 0, b: 0, a: 1 } }],
    sizing: 'fixed',
  });
  await run(page, { type: 'setTool', tool: 'select' });
  await run(page, { type: 'setSelection', ids: [id!] });
  return id!;
}

const read = (page: Page, id: string) =>
  page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return {
      layout: editor.query({ type: 'textLayout', id: nodeId })!,
      node: editor.query({ type: 'node', id: nodeId }) as TextNodeV8,
      textEdit: editor.getSnapshot().textEdit,
    };
  }, id);

/** How many pixels of the text box differ clearly, and the greatest column with ink in each. */
function compare(a: Pixels, b: Pixels, [x0, y0]: readonly [number, number]) {
  let differ = 0;
  const right = [0, 0];
  for (let y = 0; y < BOX.height * a.scale; y += 1) {
    for (let x = 0; x < BOX.width * a.scale; x += 1) {
      const at = ((y0 * a.scale + y) * a.width + x0 * a.scale + x) * 4;
      if (Math.abs(a.rgba[at]! - b.rgba[at]!) > 64) differ += 1;
      [a, b].forEach(({ rgba }, k) => {
        if (rgba[at]! < 128) right[k] = Math.max(right[k]!, (x + 1) / a.scale);
      });
    }
  }
  return { differ, right };
}

/** Whether the line ends by a wrap, not by an LF or the end of the text. */
const wraps = ({ end }: TextLayoutResult['lines'][number]) =>
  end < TEXT.length && TEXT[end] !== '\n';

test('V161-A04 Justify from the panel fills the wrapped lines', async ({ page }) => {
  const errors = await open(page);
  const id = await fixedText(page);
  const picture = async () => {
    await run(page, { type: 'setSelection', ids: [] });
    const canvas = await canvasPixels(page);
    await run(page, { type: 'setSelection', ids: [id] });
    return { canvas, exported: await exportPixels(page, BOX.width, BOX.height) };
  };
  const before = await read(page, id);
  const left = await picture();
  const menu = page.getByLabel('Text align', { exact: true });
  await expect(menu.locator('option')).toHaveText(['Left', 'Centre', 'Right', 'Justify']);
  await menu.selectOption({ label: 'Justify' });
  await expect(menu).toHaveValue('justify');

  const { layout, node } = await read(page, id);
  expect(node.align).toBe('justify');
  expect(layout.lines.map(({ start, end, top }) => [start, end, top])).toEqual(
    before.layout.lines.map(({ start, end, top }) => [start, end, top]),
  );
  const wrapped = layout.lines.filter(wraps);
  const last = layout.lines.filter((line) => !wraps(line));
  expect(wrapped.length).toBeGreaterThanOrEqual(5);
  expect(last).toHaveLength(3);
  for (const line of wrapped) expect(line.width).toBeCloseTo(BOX.width, 6);
  for (const line of last) expect(line.width).toBeLessThan(BOX.width - 1);

  // Pictures: the letters moved, and the ink now reaches the right edge.
  const justified = await picture();
  const pairs = [
    ['exported', left.exported, justified.exported, [0, 0]],
    ['canvas', left.canvas, justified.canvas, [LEFT, TOP]],
  ] as const;
  for (const [name, was, now, origin] of pairs) {
    if (was === null || now === null) continue;
    const { differ, right } = compare(was, now, origin);
    expect(differ, name).toBeGreaterThan(1000);
    expect(right[1], name).toBeGreaterThan(BOX.width - 4);
    expect(right[1], name).toBeGreaterThan(right[0]!);
  }
  await page.locator('[data-testid="canvas-host"]').screenshot({
    path: test.info().outputPath('justified.png'),
  });

  // A press on each side of a stretched space's middle puts the caret on that side of it.
  const space = layout.clusters.find(
    ({ start, line }) => line === 1 && TEXT[start] === ' ' && start > layout.lines[1]!.start,
  )!;
  const grown = before.layout.clusters.find(({ start }) => start === space.start)!;
  expect(space.advance).toBeGreaterThan(grown.advance + 1);
  const { top, height } = layout.lines[1]!;
  const canvas = page.locator('[data-testid="canvas-host"] canvas');
  await run(page, { type: 'enterTextEdit', id, anchor: 0 });
  for (const [part, offset] of [
    [0.25, space.start],
    [0.75, space.end],
  ] as const) {
    await canvas.click({
      position: { x: LEFT + space.x + part * space.advance, y: TOP + top + height / 2 },
    });
    await expect
      .poll(async () => (await read(page, id)).textEdit)
      .toMatchObject({ id, anchor: offset, focus: offset });
    // Far enough apart in time not to be a double press.
    await page.waitForTimeout(700);
  }
  await run(page, { type: 'exitTextEdit' });

  await run(page, { type: 'undo' });
  expect((await read(page, id)).layout).toEqual(before.layout);
  expect(errors).toEqual([]);
});
