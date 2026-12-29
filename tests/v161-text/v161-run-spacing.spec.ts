import type { TextLayoutPort, TextLayoutRequest, TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import type { FlowedReference } from '../../apps/next-host/src/m6c-text-reference';
import { layoutTerm } from '../m6c-next-host/m6c-agreement.js';
import { LEFT, open, run, setup, TOP, type Hook } from '../support/text-style-page.js';

// V-161 contract (docs/plans/viz-v161-text-justify-links-spacing-contract.md), unit U3: the letter
// spacing of a part of a text in the real layout port (V161-A08) and in the studio's panel (A10).
// Runs in playwright.v161-text.config.ts. No test here uses the clipboard.

type TextHook = Readonly<{
  text: Readonly<{
    port: TextLayoutPort;
    reference(id: string): Promise<FlowedReference>;
  }>;
}>;

const read = (page: Page, id: string) =>
  page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const node = editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
    const edit = editor.getSnapshot().textEdit;
    return {
      node: node.letterSpacing,
      runs: node.runs.map(({ text, letterSpacing }) => [text, letterSpacing ?? null]),
      steps: editor.query({ type: 'history' }).undoDepth,
      selection: edit === null ? null : [edit.anchor, edit.focus],
    };
  }, id);

const field = (page: Page) => page.getByLabel('Letter spacing', { exact: true });
const unit = (page: Page) =>
  page.getByRole('button', { name: /^Letter spacing unit: (percent|px)$/u });

async function enter(page: Page, typed: string) {
  await field(page).click();
  await field(page).fill(typed);
  await field(page).press('Enter');
}

/** Text edit mode with the canvas focused, on `[anchor, focus)`. */
async function select(page: Page, id: string, anchor: number, focus: number) {
  await run(page, { type: 'exitTextEdit' });
  await page.locator('[data-testid="canvas-host"] canvas').focus();
  await run(page, { type: 'enterTextEdit', id, anchor, focus });
}

test('V161-A08 the layout port spaces one word alone', async ({ page }) => {
  const errors = await open(page);
  const size = 24;
  const words = ['One ', 'middle', ' word, 한글 too'];
  const starts = [words[0]!.length, words[0]!.length + words[1]!.length] as const;
  for (const width of [null, 90]) {
    const results = await page.evaluate(
      ([texts, fontSize, wrap]) => {
        const { port } = (window as unknown as { __p5Host: TextHook }).__p5Host.text;
        const layout = (own: number | undefined) => {
          const request: TextLayoutRequest = {
            runs: texts.map((text, index) => ({
              text,
              family: 'Arial',
              size: fontSize,
              ...(index === 1 && own !== undefined ? { letterSpacing: own } : {}),
            })),
            width: wrap,
            align: 'left',
            letterSpacing: 0.05,
            lineHeight: 1.2,
          };
          return port.layout(request).clusters.map((value) => ({ ...value }));
        };
        return { plain: layout(undefined), same: layout(0.05), spaced: layout(0.55) };
      },
      [words, size, width] as const,
    );
    const { plain, same, spaced } = results;
    expect(same).toEqual(plain);
    expect(spaced).toHaveLength(plain.length);
    let own = 0;
    spaced.forEach((cluster, index) => {
      const inside = cluster.start >= starts[0] && cluster.start < starts[1];
      if (inside) own += 1;
      const more = cluster.advance - plain[index]!.advance;
      expect(Math.abs(more - (inside ? 0.5 * size : 0)), `cluster ${index}`).toBeLessThan(0.05);
    });
    expect(own).toBe(words[1]!.length);
  }
  expect(errors).toEqual([]);
});

test('V161-A08 a text of two spacings agrees with the flowed DOM', async ({ page }) => {
  test.skip(test.info().project.name === 'smoke', 'No renderer, so no projected text to compare.');
  const errors = await open(page);
  const first = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'deleteNodes', ids: [first] });
  const font = { family: 'Arial', size: 24, color: { r: 0, g: 0, b: 0, a: 1 } };
  const [id] = await run(page, {
    type: 'createText',
    frame: { x: LEFT, y: TOP, width: 260, height: 200 },
    runs: [
      { text: 'Words as they are, ', ...font },
      { text: 'words apart ', ...font, letterSpacing: 0.3 },
      { text: 'and words close', ...font, letterSpacing: -0.06 },
      { text: ' and as they are.', ...font },
    ],
    letterSpacing: 0.02,
    sizing: 'fixed',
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
    `V161-A08 dx ${term.maxAbsDx} px, baseline ${term.maxAbsDBaseline} px, ${reference.lines} lines`,
  );
  expect(term.clusters.length).toBeGreaterThan(50);
  expect(reference.lines).toBeGreaterThan(2);
  expect(term.sameLines).toBe(true);
  expect(term.maxAbsDx).toBeLessThan(0.5);
  // The browser rounds line metrics to whole px, the port does not (M6c contract, section 1.2).
  expect(term.maxAbsDBaseline).toBeLessThan(1.5);
  expect(errors).toEqual([]);
});

test('V161-A10 the field changes the selected characters alone', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  await expect(field(page)).toHaveValue('0');
  const before = await read(page, id);
  await select(page, id, 1, 3);
  await enter(page, '50');
  const part = await read(page, id);
  expect(part.runs).toEqual([
    ['H', null],
    ['HH', 0.5],
    ['H', null],
  ]);
  expect(part.node).toBe(0);
  expect(part.steps).toBe(before.steps + 1);
  // The field belongs to the canvas's text edit mode, and so does its button.
  expect(part.selection).toEqual([1, 3]);
  await expect(field(page)).toHaveValue('50');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(unit(page)).toBeFocused();
  expect((await read(page, id)).selection).toEqual([1, 3]);
  await field(page).focus();
  await page.keyboard.press('ArrowUp');
  expect((await read(page, id)).runs[1]).toEqual(['HH', 0.51]);
  await enter(page, '50');
  await page.getByTestId('property-panel').screenshot({ path: test.info().outputPath('part.png') });

  // Other characters, and some of both.
  await select(page, id, 0, 1);
  await expect(field(page)).toHaveValue('0');
  await select(page, id, 0, 2);
  await expect(field(page)).toHaveAttribute('placeholder', 'mixed');

  // At a caret it works on the whole text, whose parts then have no value of their own.
  await select(page, id, 2, 2);
  await expect(field(page)).toBeEnabled();
  await expect(field(page)).toHaveAttribute('placeholder', 'mixed');
  await enter(page, '10');
  expect(await read(page, id)).toMatchObject({ node: 0.1, runs: [['HHHH', null]] });
  await run(page, { type: 'undo' });
  // A press on the empty canvas accepts what was typed there, as before V-161.
  await select(page, id, 2, 2);
  await field(page).click();
  await field(page).fill('70');
  await page.mouse.click(600, 600);
  expect(await read(page, id)).toMatchObject({ node: 0.7, runs: [['HHHH', null]] });
  await run(page, { type: 'undo' });

  // So does the selected layer outside text edit mode.
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [id] });
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toHaveAttribute('data-mixed', 'true');
  // Left as it was, the mixed field changes nothing.
  const mixed = await read(page, id);
  await field(page).click();
  await field(page).press('Enter');
  expect(await read(page, id)).toEqual(mixed);
  await enter(page, '20');
  expect(await read(page, id)).toMatchObject({ node: 0.2, runs: [['HHHH', null]] });
  await expect(field(page)).toHaveValue('20');

  // All characters selected: the text's own value.
  await select(page, id, 0, 4);
  await enter(page, '30');
  expect(await read(page, id)).toMatchObject({ node: 0.3, runs: [['HHHH', null]] });

  // Focus that leaves for a field of the whole layer ends text edit mode, as from the Size field.
  await page.getByLabel('Paragraph spacing', { exact: true }).click();
  expect((await read(page, id)).selection).toBeNull();
  expect(errors).toEqual([]);
});

test('V161-A10 px is shown where the characters have one size', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  await run(page, { type: 'setTextStyle', id, start: 2, end: 4, style: { size: 20 } });
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [id] });
  // The whole text has two sizes.
  await expect(unit(page)).toHaveText('%');
  await expect(unit(page)).toHaveAttribute('aria-disabled', 'true');
  await select(page, id, 2, 4);
  await expect(unit(page)).not.toHaveAttribute('aria-disabled', 'true');
  await unit(page).click();
  await expect(unit(page)).toHaveText('px');
  // A press on the button alone changes nothing and keeps the selection.
  expect((await read(page, id)).selection).toEqual([2, 4]);
  await enter(page, '5');
  expect((await read(page, id)).runs).toEqual([
    ['HH', null],
    ['HH', 0.25],
  ]);
  await select(page, id, 0, 2);
  await expect(field(page)).toHaveValue('0');
  await enter(page, '6');
  expect((await read(page, id)).runs[0]).toEqual(['HH', 0.1]);
  await select(page, id, 1, 3);
  await expect(unit(page)).toHaveText('%');
  await expect(unit(page)).toHaveAttribute('aria-disabled', 'true');
  expect(errors).toEqual([]);
});
