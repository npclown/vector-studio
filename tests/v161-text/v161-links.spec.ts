import type { TextNodeV8 } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';
import { LEFT, open, run, setup, TOP, type Hook } from '../support/text-style-page.js';

// V-161 contract (docs/plans/viz-v161-text-justify-links-spacing-contract.md), V161-A07: links of a
// text in the studio's panel, and the SVG export read and drawn by the browser. Runs in
// playwright.v161-text.config.ts. No test here uses the clipboard, and none follows a link.

const read = (page: Page, id: string) =>
  page.evaluate((nodeId: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const node = editor.query({ type: 'node', id: nodeId }) as TextNodeV8;
    return {
      runs: node.runs.map(({ text, link, underline }) => [text, link ?? '', underline === true]),
      steps: editor.query({ type: 'history' }).undoDepth,
      textEdit: editor.getSnapshot().textEdit !== null,
    };
  }, id);

const field = (page: Page) => page.getByTestId('text-link');
const opener = (page: Page) => page.getByTestId('text-link-open');
const SENTENCE = 'Enter a web address or an email address.';

/** Shows the Link row with its button where the text has no link (V161-K9). */
async function openField(page: Page) {
  if ((await field(page).count()) === 0) await page.getByTestId('text-link-button').click();
  await expect(field(page)).toBeVisible();
}

/** Types over what the field holds, and commits. */
async function enter(page: Page, typed: string) {
  await openField(page);
  await field(page).click();
  await field(page).fill(typed);
  await field(page).press('Enter');
}

/** The studio with one selected text "HHHH", outside text edit mode. */
async function selected(page: Page): Promise<string> {
  const id = await setup(page);
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [id] });
  return id;
}

test('V161-A07 a typed address links the text, and an empty field takes it off', async ({
  page,
}) => {
  const errors = await open(page);
  const id = await selected(page);
  await openField(page);
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toHaveAttribute('placeholder', 'https://');
  await expect(opener(page)).toHaveCount(0);
  const before = await read(page, id);

  await enter(page, 'example.com');
  await expect(field(page)).toHaveValue('https://example.com');
  const linked = await read(page, id);
  expect(linked.runs).toEqual([['HHHH', 'https://example.com', true]]);
  expect(linked.steps).toBe(before.steps + 1);
  await expect(page.getByTestId('text-underline')).toHaveAttribute('aria-pressed', 'true');
  await expect(opener(page)).toHaveText('Open');
  await expect(opener(page)).toHaveJSProperty('tagName', 'A');
  await expect(opener(page)).toHaveAttribute('href', 'https://example.com');
  await expect(opener(page)).toHaveAttribute('target', '_blank');
  await expect(opener(page)).toHaveAttribute('rel', 'noopener noreferrer');
  await page
    .getByTestId('property-panel')
    .screenshot({ path: test.info().outputPath('panel.png') });

  // One undo takes back the link and the underline.
  await run(page, { type: 'undo' });
  expect((await read(page, id)).runs).toEqual(before.runs);
  await expect(field(page)).toHaveValue('');
  await run(page, { type: 'redo' });

  // The same address again is no step; another one leaves the underline as it is.
  await enter(page, 'example.com');
  expect((await read(page, id)).steps).toBe(linked.steps);
  await expect(field(page)).toHaveValue('https://example.com');
  await run(page, {
    type: 'setTextStyle',
    id,
    start: 0,
    end: 4,
    style: { underline: false },
  });
  await enter(page, 'a@b.co');
  expect((await read(page, id)).runs).toEqual([['HHHH', 'mailto:a@b.co', false]]);
  await enter(page, 'localhost:3000');
  expect((await read(page, id)).runs).toEqual([['HHHH', 'https://localhost:3000', false]]);

  // An empty field takes the link off, and leaves an underline.
  await page.getByTestId('text-underline').click();
  await enter(page, '');
  expect((await read(page, id)).runs).toEqual([['HHHH', '', true]]);
  await expect(opener(page)).toHaveCount(0);
  await expect(page.getByText(SENTENCE)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('V161-A07 what is no address changes nothing and says so', async ({ page }) => {
  const errors = await open(page);
  const id = await selected(page);
  for (const held of ['', 'https://example.com']) {
    if (held !== '') await enter(page, held);
    const before = await read(page, id);
    for (const typed of [
      'javascript:alert(1)',
      'ftp://a.b',
      'tel:010-1234-5678',
      '//a.b',
      'two words',
    ]) {
      await enter(page, typed);
      await expect(page.getByText(SENTENCE), typed).toBeVisible();
      await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
      expect(await read(page, id), typed).toEqual(before);
    }
    // The sentence is under the field, inside the panel.
    const box = (await field(page).boundingBox())!;
    const sentence = (await page.getByText(SENTENCE).boundingBox())!;
    const panel = (await page.getByTestId('property-panel').boundingBox())!;
    expect(sentence.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
    expect(sentence.x + sentence.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
    await page.getByTestId('property-panel').screenshot({
      path: test.info().outputPath(`refused-${held === '' ? 'first' : 'linked'}.png`),
    });
    // What is stored, typed again, ends the refusal; the field had the focus all along.
    await expect(field(page)).toBeFocused();
    await enter(page, held);
    await expect(page.getByText(SENTENCE)).toHaveCount(0);
    await expect(field(page)).toHaveValue(held);
  }
  expect(errors).toEqual([]);
});

test('V161-A07 a selected part takes a link of its own', async ({ page }) => {
  const errors = await open(page);
  const id = await setup(page);
  await run(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  await enter(page, 'example.com');
  const part = await read(page, id);
  expect(part.runs).toEqual([
    ['H', '', false],
    ['HH', 'https://example.com', true],
    ['H', '', false],
  ]);
  // The field belongs to the canvas's text edit mode, as the Size field does.
  expect(part.textEdit).toBe(true);
  await expect(field(page)).toHaveValue('https://example.com');

  // At a caret the field is off, as the Size field is, and still shows the link.
  await run(page, { type: 'exitTextEdit' });
  await page.locator('[data-testid="canvas-host"] canvas').focus();
  await run(page, { type: 'enterTextEdit', id, anchor: 2 });
  await expect(page.getByLabel('Font size', { exact: true })).toBeDisabled();
  await expect(field(page)).toBeDisabled();
  await expect(field(page)).toHaveValue('https://example.com');

  // The whole text has a link and none.
  await run(page, { type: 'exitTextEdit' });
  await run(page, { type: 'setSelection', ids: [id] });
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toHaveAttribute('placeholder', 'mixed');
  await expect(opener(page)).toHaveCount(0);
  // Left as it was, the mixed field changes nothing; typed in and emptied, it takes the links off.
  const mixed = await read(page, id);
  await field(page).click();
  await field(page).press('Enter');
  expect(await read(page, id)).toEqual(mixed);
  await field(page).fill('x');
  await enter(page, '');
  expect((await read(page, id)).runs).toEqual([
    ['H', '', false],
    ['HH', '', true],
    ['H', '', false],
  ]);
  // Taken off with the field, the links leave it open.
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveAttribute('placeholder', 'https://');
  await run(page, { type: 'undo' });
  await expect(field(page)).toHaveAttribute('placeholder', 'mixed');
  await enter(page, 'other.com');
  // Some characters held a link before, so no underline is added.
  expect((await read(page, id)).runs).toEqual([
    ['H', 'https://other.com', false],
    ['HH', 'https://other.com', true],
    ['H', 'https://other.com', false],
  ]);
  expect(errors).toEqual([]);
});

test('V161-A07 the row is off for a locked and for an empty text', async ({ page }) => {
  const errors = await open(page);
  const id = await selected(page);
  await enter(page, 'example.com');
  await run(page, { type: 'setLayerState', ids: [id], locked: true });
  await run(page, { type: 'setSelection', ids: [id] });
  await expect(field(page)).toBeDisabled();
  await expect(field(page)).toHaveValue('https://example.com');
  await run(page, { type: 'setLayerState', ids: [id], locked: false });
  await run(page, { type: 'setSelection', ids: [id] });
  await expect(field(page)).toBeEnabled();
  await run(page, { type: 'setText', id, start: 0, end: 4, text: '' });
  expect((await read(page, id)).runs).toEqual([['', '', true]]);
  await expect(field(page)).toBeDisabled();
  await expect(field(page)).toHaveValue('');
  expect(errors).toEqual([]);
});

test('V161-A07 the exported SVG has its links and draws as without them', async ({ page }) => {
  const errors = await open(page);
  await setup(page);
  await run(page, { type: 'exitTextEdit' });
  const address = 'https://example.com/?a=1&b="2"';
  const color = { r: 0, g: 0, b: 0, a: 1 };
  const font = { family: 'Arial', size: 24, color };
  const make = (link: string | undefined) => {
    const own = link === undefined ? {} : { link };
    return {
      type: 'createText',
      frame: { x: LEFT, y: TOP, width: 150, height: 70 },
      runs: [
        { text: 'Read ', ...font },
        { text: 'the guide', ...font, underline: true, ...own },
        { text: ' and the many other pages', ...font },
      ],
      sizing: 'fixed',
      paragraphs: [{ list: 'bullet' }],
      truncate: true,
    } as const;
  };
  const [linked] = await run(page, make(address));
  const [plain] = await run(page, make(undefined));
  const result = await page.evaluate(
    async ([a, b]) => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const svgOf = (id: string) => editor.query({ type: 'exportSvg', ids: [id] })!;
      const parsed = new DOMParser().parseFromString(svgOf(a!), 'image/svg+xml');
      const pixels = async (svg: string) => {
        const image = new Image();
        image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        await image.decode();
        const canvas = new OffscreenCanvas(image.naturalWidth * 2, image.naturalHeight * 2);
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return context.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const [one, two] = [await pixels(svgOf(a!)), await pixels(svgOf(b!))];
      return {
        source: svgOf(a!),
        failed: parsed.querySelector('parsererror') !== null,
        links: [...parsed.querySelectorAll('a')].map((link) => ({
          href: link.getAttribute('href'),
          target: link.getAttribute('target'),
          rel: link.getAttribute('rel'),
          text: link.textContent,
          bars: link.querySelectorAll('rect').length,
        })),
        texts: [...parsed.querySelectorAll('text')].map((text) => [
          text.textContent,
          text.closest('a') !== null,
        ]),
        ink: one.filter((value, index) => index % 4 === 3 && value > 128).length,
        differ: one.filter((value, index) => value !== two[index]).length,
        sizes: [one.length, two.length],
      };
    },
    [linked, plain],
  );
  expect(result.failed).toBe(false);
  expect(result.source).toContain('href="https://example.com/?a=1&amp;b=&quot;2&quot;"');
  // One element per drawn run: the linked words take two lines.
  const ends = { href: address, target: '_blank', rel: 'noopener noreferrer', bars: 1 };
  expect(result.links.length).toBeGreaterThanOrEqual(1);
  for (const link of result.links) expect(link).toMatchObject(ends);
  expect(result.links.map(({ text }) => text).join('')).toBe('the guide');
  expect(result.texts[0]).toEqual(['•', false]);
  expect(result.texts.at(-1)).toEqual(['…', false]);
  for (const [text, inside] of result.texts) {
    expect(inside, String(text)).toBe(result.links.some((link) => link.text === text));
  }
  expect(result.ink).toBeGreaterThan(200);
  expect(result.sizes[0]).toBe(result.sizes[1]);
  expect(result.differ).toBe(0);
  expect(errors).toEqual([]);
});
