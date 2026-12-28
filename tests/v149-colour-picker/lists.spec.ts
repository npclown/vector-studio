import { expect, test, type Page } from '@playwright/test';
import {
  at,
  BLUE,
  field,
  fillOf,
  focused,
  ok,
  open,
  pickerOf,
  rectangle,
  RED,
  snapshot,
  steps,
  text,
} from './studio.js';

// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md), section 6: the lists in the picker
// (V149-A07) and the rows they shorten (V149-A08). Runs in playwright.v149-colour-picker.config.ts.

const FADE = {
  kind: 'linear',
  spread: 'pad',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: BLUE },
  ],
} as const;

/** The names in the list `label` of the open picker, the current one with a `*`. */
const listed = (page: Page, label: string) =>
  page
    .getByRole('dialog')
    .getByRole('group', { name: label, exact: true })
    .getByRole('button')
    .evaluateAll((entries) =>
      entries.map(
        (entry) =>
          `${entry.getAttribute('title')}${entry.getAttribute('aria-pressed') === 'true' ? '*' : ''}`,
      ),
    );

/** The entry `n` of the kind `kind` in the picker of `well`. */
const entry = (page: Page, well: string, kind: 'page' | 'style' | 'variable', n: number) =>
  page.getByTestId(`${well}-dialog-${kind}-${n}`);

const FILL = 'fill-colour-picker';

test('V149-A07 the colours on the page: a click writes one with its alpha, in one step', async ({
  page,
}) => {
  const errors = await open(page);
  const half = { ...BLUE, a: 0.5 };
  await rectangle(page, half);
  await rectangle(page, half);
  const id = await rectangle(page);
  const { well, dialog, hex, alpha } = pickerOf(page, FILL);
  await well.click();
  expect(await listed(page, 'On this page')).toEqual(['#0000ff, alpha 50 %', '#ff0000*']);
  await expect(dialog.getByRole('group')).toHaveCount(2);
  const start = await steps(page);
  await entry(page, FILL, 'page', 1).click();
  await expect(hex).toHaveValue('#0000ff');
  await expect(alpha).toHaveValue('50');
  expect(await steps(page)).toBe(start + 1);
  // The picker's own write reads the page again; another's does not.
  await expect.poll(() => listed(page, 'On this page')).toEqual(['#0000ff, alpha 50 %*']);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(hex).toHaveValue('#ff0000');
  expect(await fillOf(page, id)).toBe('#ff0000');
  expect(await listed(page, 'On this page')).toEqual(['#0000ff, alpha 50 %']);
  await page.keyboard.press('Escape');

  // One Tab stop, whose arrow keys move within the list only.
  await well.click();
  await entry(page, FILL, 'page', 2).focus();
  await page.keyboard.press('ArrowRight');
  expect(await focused(page)).toBe(`${FILL}-dialog-page-1`);
  await page.keyboard.press('Enter');
  await expect.poll(() => fillOf(page, id)).toBe('#0000ff');
  await page.keyboard.press('Tab');
  expect(await focused(page)).toBe(`${FILL}-dialog-swatch-000000`);
  await page.keyboard.press('Escape');

  // A well without alpha has each colour once, and keeps the alpha it has.
  await ok(page, { type: 'setStyle', ids: [id], style: { fill: RED } });
  await rectangle(page, { ...RED, a: 0.25 });
  const node = await text(page);
  await ok(page, { type: 'setSelection', ids: [node] });
  await page.getByTestId('text-colour-picker').click();
  expect(await listed(page, 'On this page')).toEqual(['#ff0000*', '#0000ff']);
  await entry(page, 'text-colour-picker', 'page', 2).click();
  await expect(field(page, 'Text colour')).toHaveValue('#0000ff');
  await page.keyboard.press('Escape');
  await ok(page, { type: 'setSelection', ids: [] });
  await page.getByTestId('canvas-background-picker').click();
  expect((await listed(page, 'On this page')).slice(0, 2)).toEqual(['#0000ff', '#ff0000']);
  await expect(page.getByRole('dialog').getByRole('group')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('V149-A07 a style and a variable: bound as by the row, and the picker stays', async ({
  page,
}) => {
  const errors = await open(page);
  const id = await rectangle(page);
  await ok(page, { type: 'setStyle', ids: [id], style: { stroke: { color: RED, width: 2 } } });
  await ok(page, { type: 'createColorStyle', name: 'Brand', paint: { ...BLUE, a: 0.5 } });
  await ok(page, { type: 'createColorStyle', name: 'Sky', paint: FADE });
  const green = { r: 0, g: 1, b: 0, a: 1 };
  await ok(page, { type: 'createVariable', name: 'Accent', kind: 'color', value: green });
  await ok(page, { type: 'createVariable', name: 'Gap', kind: 'number', value: 8 });
  const content = async () => (await snapshot(page)).document;

  for (const row of ['fill', 'stroke'] as const) {
    const { well, dialog, hex, area } = pickerOf(page, `${row}-colour-picker`);
    const kinds = [
      ['style', 1, '#0000ff', 'Brand', 1],
      ['variable', 1, '#00ff00', 'Accent', 3],
    ] as const;
    for (const [kind, n, value, name, option] of kinds) {
      await page.getByTestId(`${row}-bind`).click();
      await page.getByTestId(`${row}-option-${option}`).click();
      const byRow = await content();
      await ok(page, { type: 'undo' });

      await well.click();
      expect(await listed(page, 'Colour styles')).toEqual(['Brand', 'Sky']);
      expect(await listed(page, 'Colour variables')).toEqual(['Accent']);
      const start = await steps(page);
      await entry(page, `${row}-colour-picker`, kind, n).click();
      await expect(page.getByTestId(`${row}-binding`)).toHaveText(name);
      expect(await content()).toBe(byRow);
      expect(await steps(page)).toBe(start + 1);
      await expect(dialog).toBeVisible();
      await expect(hex).toHaveValue(value);
      await expect(entry(page, `${row}-colour-picker`, kind, n)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(await focused(page)).toBe(`${row}-colour-picker-dialog-${kind}-${n}`);
      // A drag ends the binding, in its own step (V39-E4).
      await page.mouse.move(...(await at(area, 0.9, 0.1)));
      await page.mouse.down();
      await page.mouse.move(...(await at(area, 0.5, 0.5)), { steps: 3 });
      await page.mouse.up();
      await expect(page.getByTestId(`${row}-binding`)).toHaveCount(0);
      await expect(dialog.locator('.vs-colour-entry[aria-pressed="true"]')).toHaveCount(0);
      expect(await steps(page)).toBe(start + 2);
      await page.keyboard.press('Control+z');
      await expect(page.getByTestId(`${row}-binding`)).toHaveText(name);
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
    // A gradient style takes the well with it, and the canvas gets the focus.
    await well.click();
    await entry(page, `${row}-colour-picker`, 'style', 2).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId(`${row}-binding`)).toHaveText('Sky');
    await expect.poll(() => focused(page)).toMatch(/canvas/u);
    await page.keyboard.press('Control+z');
    await expect(well).toBeVisible();
  }

  // Not for a lower fill, a further stroke or an effect, which take no binding. The binding of a
  // stroke is the first one's, and that is the lowest row.
  await ok(page, { type: 'addFill', ids: [id] });
  await ok(page, { type: 'addStroke', ids: [id] });
  await ok(page, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
  for (const well of ['fill-2-colour-picker', 'stroke-colour-picker', 'effect-0-colour-picker']) {
    await page.getByTestId(well).click();
    await expect(page.getByRole('dialog').getByRole('group')).toHaveCount(2);
    await page.keyboard.press('Escape');
  }
  expect(errors).toEqual([]);
});

test('V149-A07 two layers with different fills are bound together', async ({ page }) => {
  await open(page);
  const a = await rectangle(page);
  const b = await rectangle(page, { r: 0, g: 1, b: 0, a: 1 });
  await ok(page, { type: 'createColorStyle', name: 'Brand', paint: BLUE });
  await ok(page, { type: 'setSelection', ids: [a, b] });
  const { well, dialog, hex } = pickerOf(page, FILL);
  await well.click();
  expect(await listed(page, 'On this page')).toEqual(['#ff0000', '#00ff00']);
  await entry(page, FILL, 'style', 1).click();
  await expect(hex).toHaveValue('#0000ff');
  await expect(dialog).toBeVisible();
  expect(await Promise.all([a, b].map((id) => fillOf(page, id)))).toEqual(['#0000ff', '#0000ff']);
  await expect(page.getByTestId('fill-binding')).toHaveText('Brand');
});

test('V149-A07 during a text edit a colour goes to the range, a style to the whole text', async ({
  page,
}) => {
  const errors = await open(page);
  await rectangle(page, BLUE);
  await ok(page, { type: 'createColorStyle', name: 'Brand', paint: { r: 0, g: 1, b: 0, a: 1 } });
  const id = await text(page);
  const runs = async () => {
    const { nodes } = JSON.parse((await snapshot(page)).document) as {
      nodes: Record<string, { runs: { text: string; color: typeof RED }[] }>;
    };
    return nodes[id]!.runs.map(
      ({ text: words, color }) => `${words} ${color.r}${color.g}${color.b}`,
    );
  };
  await ok(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  const well = 'text-colour-picker';
  const { dialog } = pickerOf(page, well);
  await page.getByTestId(well).click();
  await entry(page, well, 'page', 1).click();
  await expect.poll(runs).toEqual(['a 100', 'bc 001', 'def 100']);
  expect((await snapshot(page)).textEdit).toEqual({ anchor: 1, focus: 3 });
  await expect(dialog).toBeVisible();

  await entry(page, well, 'style', 1).click();
  await expect.poll(runs).toEqual(['abcdef 010']);
  expect((await snapshot(page)).textEdit).toBeNull();
  await expect(page.getByTestId('text-colour-binding')).toHaveText('Brand');
  // The range was its target (P6); the shortcuts work.
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => focused(page)).toMatch(/canvas/u);
  await page.keyboard.press('Control+z');
  await expect.poll(runs).toEqual(['a 100', 'bc 001', 'def 100']);

  // Of the whole text it stays open.
  await ok(page, { type: 'setTextStyle', id, start: 0, end: 6, style: { color: RED } });
  await page.getByTestId(well).click();
  await entry(page, well, 'style', 1).click();
  await expect.poll(runs).toEqual(['abcdef 010']);
  await expect(dialog).toBeVisible();
  expect(errors).toEqual([]);
});

test('V149-A07 a click on an entry counts when its press first writes a typed text or a held key', async ({
  page,
}) => {
  await open(page);
  const green = { r: 0, g: 1, b: 0, a: 1 };
  for (const fill of [RED, RED, BLUE, BLUE, green]) await rectangle(page, fill);
  const id = await rectangle(page);
  const { well, hex, area, swatch } = pickerOf(page, FILL);
  await well.click();
  expect(await listed(page, 'On this page')).toEqual(['#ff0000*', '#0000ff', '#00ff00']);
  const start = await steps(page);
  // The typed text leaves red with two uses as blue has, and adds a colour.
  await hex.fill('#123456');
  await entry(page, FILL, 'page', 2).click();
  await expect.poll(() => fillOf(page, id)).toBe('#0000ff');
  expect(await steps(page)).toBe(start + 2);
  await expect.poll(() => listed(page, 'On this page')).toEqual(['#0000ff*', '#ff0000', '#00ff00']);
  // A held key: its colour would come last, and its layer's present one lose a use.
  await area.focus();
  await page.keyboard.down('ArrowDown');
  await entry(page, FILL, 'page', 2).click();
  await page.keyboard.up('ArrowDown');
  await expect.poll(() => fillOf(page, id)).toBe('#ff0000');
  expect(await steps(page)).toBe(start + 4);

  // Nine colours fill a line; the tenth would move the palette down.
  for (let n = 1; n <= 6; n += 1) await rectangle(page, { r: 0, g: 0, b: n / 255, a: 1 });
  await ok(page, { type: 'setSelection', ids: [id] });
  await well.click();
  expect(await listed(page, 'On this page')).toHaveLength(9);
  await hex.fill('#123456');
  await swatch('#ffffff').click();
  await expect.poll(() => fillOf(page, id)).toBe('#ffffff');
  await expect.poll(async () => (await listed(page, 'On this page')).length).toBe(10);
});

test('long lists scroll inside the picker, below its fields', async ({ page }) => {
  await open(page);
  await rectangle(page);
  for (let n = 1; n <= 30; n += 1) {
    const name = n === 30 ? 'A colour style with a name that is far too long for it' : `Style ${n}`;
    await ok(page, { type: 'createColorStyle', name, paint: BLUE });
  }
  const { well, dialog, area, hex } = pickerOf(page, FILL);
  await well.click();
  expect((await dialog.boundingBox())!.height).toBeLessThanOrEqual(420);
  const before = (await area.boundingBox())!;
  const last = entry(page, FILL, 'style', 30);
  await entry(page, FILL, 'style', 1).focus();
  await page.keyboard.press('ArrowUp');
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
  expect(await area.boundingBox()).toEqual(before);
  await expect(hex).toBeInViewport();
  expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollTop === 0)).toBe(
    true,
  );
  // In a low window everything can still be reached.
  await page.setViewportSize({ width: 1280, height: 300 });
  for (const part of [last, area]) {
    await part.scrollIntoViewIfNeeded();
    await expect(part).toBeInViewport({ ratio: 0.9 });
  }
});

test('V149-A08 a palette stays only where the row has no well', async ({ page }) => {
  await open(page);
  const id = await rectangle(page);
  const palette = page.getByTestId('fill-swatches');
  const well = page.getByTestId(FILL);
  await expect(well).toBeVisible();
  await expect(palette).toHaveCount(0);
  await expect(page.getByTestId(`${FILL}-screen-pick`)).toHaveCount(0);
  await ok(page, { type: 'setStyle', ids: [id], style: { fill: null } });
  await expect(well).toHaveCount(0);
  await page.getByTestId('fill-swatch-0d99ff').click();
  await expect.poll(() => fillOf(page, id)).toBe('#0d99ff');
  await expect(palette).toHaveCount(0);

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('combobox', { name: 'Fill type', exact: true }).selectOption('image');
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await (
    await chooser
  ).setFiles({ name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect.poll(() => fillOf(page, id)).toBe('image');
  await page.getByTestId('fill-swatch-14ae5c').click();
  await expect.poll(() => fillOf(page, id)).toBe('#14ae5c');

  // A filled layer and one without a fill: no gradient, and no well either.
  const other = await rectangle(page);
  await ok(page, { type: 'setStyle', ids: [other], style: { fill: null } });
  await ok(page, { type: 'setSelection', ids: [id, other] });
  await expect(well).toHaveCount(0);
  await page.getByTestId('fill-swatch-000000').click();
  for (const node of [id, other]) await expect.poll(() => fillOf(page, node)).toBe('#000000');
  await expect(well).toBeVisible();

  await ok(page, { type: 'setSelection', ids: [await text(page)] });
  await expect(page.getByTestId('text-colour-picker')).toBeVisible();
  await expect(page.getByTestId('text-swatches')).toHaveCount(0);
  await expect(page.getByTestId('text-colour-picker-screen-pick')).toHaveCount(0);
});
