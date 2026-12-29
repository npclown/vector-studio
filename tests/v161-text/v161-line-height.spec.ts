import type { TextLayoutPort, TextLayoutRequest, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import type { FlowedReference } from '../../apps/next-host/src/m6c-text-reference';
import { layoutTerm } from '../m6c-next-host/m6c-agreement.js';
import { LEFT, open, run, setup, TOP, type Hook } from '../support/text-style-page.js';

// V-161 contract (docs/plans/viz-v161-text-justify-links-spacing-contract.md), unit U4: a line
// height in px in the real layout port (V161-A11) and in the studio's panel (A13). Runs in
// playwright.v161-text.config.ts. No test here uses the clipboard.

type TextHook = Readonly<{
  text: Readonly<{
    port: TextLayoutPort;
    reference(id: string): Promise<FlowedReference>;
  }>;
}>;
type Part = Readonly<{ text: string; size: number }>;

const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const PX = 30;
const PARTS: readonly Part[] = [
  { text: 'Small words and ', size: 12 },
  { text: 'large ones ', size: 48 },
  { text: 'then small words again to the end of it', size: 12 },
];

const layout = (page: Page, request: TextLayoutRequest) =>
  page.evaluate((value: TextLayoutRequest) => {
    const { port } = (window as unknown as { __p5Host: TextHook }).__p5Host.text;
    const { lines, height } = port.layout(value);
    return { height, lines: lines.map((line) => ({ ...line })) };
  }, request);

const request = (parts: readonly Part[], more: Partial<TextLayoutRequest>): TextLayoutRequest => ({
  runs: parts.map((part) => ({ ...part, family: 'Arial' })),
  ...{ width: null, align: 'left', letterSpacing: 0, lineHeight: 1.2 },
  ...more,
});

/** Half of what a font of size 1 rises above the baseline more than it falls below it. */
const lift = (page: Page) =>
  page.evaluate(() => {
    const context = document.createElement('canvas').getContext('2d')!;
    context.font = '1000px Arial';
    const { fontBoundingBoxAscent, fontBoundingBoxDescent } = context.measureText('x');
    return (fontBoundingBoxAscent - fontBoundingBoxDescent) / 2000;
  });

/**
 * The baseline in a line of `px` by H3, from CSS alone: each size's box of `px` stands around its
 * font's middle, the line holds them and the baseline, and its middle comes to that of the line.
 */
function baselineOf(sizes: readonly number[], px: number, up: number): number {
  const above = Math.max(0, ...sizes.map((size) => px / 2 + up * size));
  const below = Math.max(0, ...sizes.map((size) => px / 2 - up * size));
  return px / 2 + (above - below) / 2;
}

type Line = Readonly<{ start: number; end: number; top: number; height: number; baseline: number }>;

function expectLines(lines: readonly Line[], parts: readonly Part[], px: number, up: number) {
  let at = 0;
  const ranges = parts.map(({ text, size }) => ({ size, from: at, to: (at += text.length) }));
  lines.forEach((line, index) => {
    const sizes = ranges
      .filter(({ from, to }) => from < line.end && to > line.start)
      .map(({ size }) => size);
    expect(sizes.length, `line ${index}`).toBeGreaterThan(0);
    expect(Math.abs(line.top - index * px), `top of line ${index}`).toBeLessThan(0.05);
    expect(Math.abs(line.height - px), `height of line ${index}`).toBeLessThan(0.05);
    const wanted = index * px + baselineOf(sizes, px, up);
    expect(Math.abs(line.baseline - wanted), `baseline of line ${index}`).toBeLessThan(0.05);
  });
}

for (const ratio of [1, 2]) {
  test(`V161-A11 every line has the height, at ratio ${ratio}`, async ({ browser, baseURL }) => {
    const page = await browser.newPage({
      ...{ baseURL: baseURL!, deviceScaleFactor: ratio, viewport: { width: 1280, height: 900 } },
    });
    const errors = await open(page);
    expect(await page.evaluate(() => window.devicePixelRatio)).toBe(ratio);
    const up = await lift(page);

    // The port: a line of both sizes, lines of one, below and above their size.
    for (const px of [PX, 60]) {
      const { lines, height } = await layout(
        page,
        request(PARTS, { width: 150, lineHeightPx: px }),
      );
      expect(lines.length).toBeGreaterThan(3);
      expectLines(lines, PARTS, px, up);
      expect(Math.abs(height - lines.length * px)).toBeLessThan(0.05);
    }

    // The editor: a list, and a text that ends in an ellipsis.
    const query = async (more: object) => {
      const [id] = await run(page, {
        type: 'createText',
        frame: { x: LEFT, y: TOP, width: 150, height: 400 },
        runs: PARTS.map((part) => ({ ...part, family: 'Arial', color: BLACK })),
        ...{ sizing: 'fixed', lineHeightPx: PX, ...more },
      });
      return page.evaluate((node) => {
        const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
        const { lines } = editor.query({ type: 'textLayout', id: node })!;
        return lines.map((line) => ({ ...line }));
      }, id!);
    };
    const list = await query({ paragraphs: [{ list: 'bullet' }] });
    expect(list.length).toBeGreaterThan(3);
    expectLines(list, PARTS, PX, up);
    const cut = await query({ truncate: true, maxLines: 2 });
    expect(cut).toHaveLength(2);
    expectLines(cut, PARTS, PX, up);
    expect(errors).toEqual([]);
    await page.close();
  });
}

test('V161-A11 sizes, close lines and many high lines', async ({ page }) => {
  const errors = await open(page);
  // Another size of a part leaves the tops.
  const three = (size: number) =>
    layout(
      page,
      request(
        [
          { text: 'one\n', size: 12 },
          { text: 'two', size },
          { text: '\nthree', size: 12 },
        ],
        { lineHeightPx: PX },
      ),
    );
  const [small, large] = [await three(12), await three(48)];
  const tops = ({ lines }: typeof small) => lines.map(({ top }) => top);
  expect(tops(small)).toEqual([0, PX, 2 * PX]);
  expect(tops(large)).toEqual(tops(small));

  // Lines much closer than the text is high are still told apart.
  const words = [{ text: 'Several words of a large text\nand\n\nan empty line', size: 48 }];
  const ends = ({ lines }: typeof small) => lines.map(({ start, end }) => [start, end]);
  const usual = await layout(page, request(words, { width: 200 }));
  expect(usual.lines.length).toBeGreaterThan(6);
  for (const px of [30, 10, 1, 0.1]) {
    const close = await layout(page, request(words, { width: 200, lineHeightPx: px }));
    expect(ends(close), `${px} px`).toEqual(ends(usual));
    close.lines.forEach(({ top, height }, index) => {
      expect(Math.abs(top - index * px), `${px} px, line ${index}`).toBeLessThan(0.05);
      expect(Math.abs(height - px)).toBeLessThan(0.05);
    });
  }

  // 300 lines of 2,000 px: 600,000 px.
  const many = await layout(
    page,
    request([{ text: `${'a\n'.repeat(299)}a`, size: 12 }], { lineHeightPx: 2000 }),
  );
  expect(many.lines).toHaveLength(300);
  expect(many.lines[299]!.top).toBe(299 * 2000);
  expect(many.height).toBe(300 * 2000);
  expect(errors).toEqual([]);
});

test('V161-A11 a text of one size agrees with the flowed DOM', async ({ page }) => {
  test.skip(test.info().project.name === 'smoke', 'No renderer, so no projected text to compare.');
  const errors = await open(page);
  const first = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'deleteNodes', ids: [first] });
  const [id] = await run(page, {
    type: 'createText',
    frame: { x: LEFT, y: TOP, width: 260, height: 300 },
    runs: [
      {
        ...{ family: 'Arial', size: 24, color: BLACK },
        text: 'Words in lines of a height of their own, whatever the size of the text is.',
      },
    ],
    ...{ lineHeightPx: 41, sizing: 'fixed' },
  });
  const flowed = () =>
    page.evaluate(
      (node: string) =>
        (window as unknown as { __p5Host: TextHook }).__p5Host.text.reference(node).then(
          (value) => value,
          () => null,
        ),
      id!,
    );
  // The leaf is there once the renderer has drawn a frame with it.
  await expect.poll(flowed, { timeout: 60_000 }).not.toBeNull();
  const reference = (await flowed())!;
  const term = layoutTerm(reference, await page.evaluate(() => window.devicePixelRatio));
  console.log(
    `V161-A11 dx ${term.maxAbsDx} px, baseline ${term.maxAbsDBaseline} px, ${reference.lines} lines`,
  );
  expect(reference.lines).toBeGreaterThan(2);
  expect(term.sameLines).toBe(true);
  expect(term.maxAbsDx).toBeLessThan(0.5);
  // The browser rounds line metrics to whole px, the port does not (M6c contract, section 1.2).
  expect(term.maxAbsDBaseline).toBeLessThan(1.5);
  expect(errors).toEqual([]);
});

const field = (page: Page, label = 'Line height') => page.getByLabel(label, { exact: true });
const unit = (page: Page, label = 'Line height') =>
  page.getByRole('button', { name: new RegExp(`^${label} unit: (percent|px)$`, 'u') });

async function enter(page: Page, typed: string, label?: string) {
  await field(page, label).fill(typed);
  await field(page, label).press('Enter');
}

/** The multiple and the px value of a text, its height, and the undo steps. */
const read = (page: Page, id: string) =>
  page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { lineHeight, lineHeightPx, frame } = editor.query({
      ...{ type: 'node', id: nodeId },
    }) as TextNodeV8;
    const { undoDepth: steps } = editor.query({ type: 'history' });
    return { held: [lineHeight, lineHeightPx ?? null], height: frame.height, steps };
  }, id);

const create = async (page: Page, ...sizes: number[]) => {
  const [id] = await run(page, {
    type: 'createText',
    frame: { x: LEFT, y: TOP, width: 0, height: 0 },
    runs: sizes.map((size, k) => ({ text: `line ${k}\n`, family: 'Arial', size, color: BLACK })),
    sizing: 'autoWidth',
  });
  await run(page, { type: 'setSelection', ids: [id!] });
  return id!;
};

test('V161-A13 the field and its button store px and percent', async ({ page }) => {
  const errors = await open(page);
  const id = await create(page, 20, 40);
  const { steps } = await read(page, id);
  await expect(unit(page)).toHaveText('%');
  await expect(unit(page)).toHaveAttribute('title', 'Change to px');
  // By the first part's size, in one step.
  await unit(page).click();
  await expect(field(page)).toHaveValue('24');
  await expect(unit(page)).toHaveText('px');
  await expect(unit(page)).toHaveAttribute('title', 'Change to percent');
  expect(await read(page, id)).toEqual({ held: [1.2, 24], height: 72, steps: steps + 1 });
  await enter(page, '30');
  expect(await read(page, id)).toEqual({ held: [1.2, 30], height: 90, steps: steps + 2 });
  await page.getByTestId('property-panel').screenshot({ path: test.info().outputPath('px.png') });
  await unit(page).click();
  await expect(field(page)).toHaveValue('150');
  expect(await read(page, id)).toMatchObject({ held: [1.5, null], steps: steps + 3 });
  // One undo each.
  await run(page, { type: 'undo' });
  await expect(field(page)).toHaveValue('30');
  await expect(unit(page)).toHaveText('px');
  await run(page, { type: 'redo' });
  await enter(page, '24px');
  expect(await read(page, id)).toEqual({ held: [1.5, 24], height: 72, steps: steps + 4 });
  await enter(page, '120%');
  expect(await read(page, id)).toMatchObject({ held: [1.2, null], steps: steps + 5 });
  await enter(page, '0.05px');
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
  expect(await read(page, id)).toMatchObject({ held: [1.2, null], steps: steps + 5 });
  await field(page).press('Escape');
  await enter(page, '24px');

  // A text in the other unit beside it: mixed, and nothing to press.
  const other = await create(page, 20);
  await run(page, { type: 'setSelection', ids: [id, other] });
  await expect(field(page)).toHaveAttribute('data-mixed', 'true');
  await expect(field(page)).toHaveAttribute('placeholder', 'mixed');
  await expect(field(page)).toBeDisabled();
  await expect(unit(page)).toHaveAttribute('aria-disabled', 'true');
  expect(errors).toEqual([]);
});

test('V161-A13 a text style in Local styles', async ({ page }) => {
  const errors = await open(page);
  const id = await create(page, 20);
  const style = { family: 'Arial', size: 20, letterSpacing: 0, lineHeight: 1.2 };
  const [ref] = await run(page, { type: 'createTextStyle', name: 'T', style });
  await run(page, { type: 'bindProperty', ids: [id], key: 'textStyle', ref: { style: ref! } });
  await run(page, { type: 'setSelection', ids: [] });
  await page.getByTestId('text-style-1-edit').click();
  const label = 'Text style 1 line height';
  const { steps } = await read(page, id);
  await unit(page, label).click();
  await expect(field(page, label)).toHaveValue('24');
  expect(await read(page, id)).toEqual({ held: [1.2, 24], height: 48, steps: steps + 1 });
  await enter(page, '30px', label);
  expect(await read(page, id)).toEqual({ held: [1.2, 30], height: 60, steps: steps + 2 });
  await unit(page, label).click();
  await expect(field(page, label)).toHaveValue('150');
  expect(await read(page, id)).toMatchObject({ held: [1.5, null], steps: steps + 3 });
  await enter(page, '24px', label);
  // The text still follows its style.
  const bound = await page.evaluate((node) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.query({ type: 'node', id: node })!.bindings;
  }, id);
  expect(bound).toEqual({ textStyle: { style: ref! } });
  expect((await read(page, id)).held).toEqual([1.5, 24]);
  expect(errors).toEqual([]);
});
