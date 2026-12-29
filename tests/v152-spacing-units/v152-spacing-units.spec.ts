import { expect, test, type Page } from '@playwright/test';
import {
  BOX,
  field,
  focused,
  ok,
  open,
  RED,
  snapshot,
  steps,
} from '../v149-colour-picker/studio.js';

// V-152 contract (docs/plans/viz-v152-text-spacing-units-contract.md), V152-A02 to A07: letter spacing
// and line height in percent and px. Since V-161 U4 a line height is stored in the unit it shows
// (V161-H5), so its button changes the document. Runs in playwright.v152-spacing-units.config.ts.

const SHOTS = process.env.V152_SHOTS;
type Kind = 'letterSpacing' | 'lineHeight' | 'lineHeightPx';

const createText = async (page: Page, sizes: readonly number[]) => {
  const runs = sizes.map((size, i) => ({ family: 'Arial', size, color: RED, text: `abc${i} ` }));
  const [id] = await ok(page, { type: 'createText', frame: BOX, runs });
  return id!;
};
const select = (page: Page, ...ids: string[]) => ok(page, { type: 'setSelection', ids });
const selected = async (page: Page, size = 32) => {
  const id = await createText(page, [size]);
  await select(page, id);
  return id;
};
const undo = (page: Page) => ok(page, { type: 'undo' });

/** The button of the unit after the field `label`. */
const unit = (page: Page, label: string) =>
  page.getByRole('button', { name: new RegExp(`^${label} unit: (percent|px)$`, 'u') });

/** The field shows `text` and `sign`. */
async function shows(page: Page, label: string, text: string, sign: '%' | 'px') {
  await expect(field(page, label)).toHaveValue(text);
  await expect(unit(page, label)).toHaveText(sign);
  const name = `${label} unit: ${sign === '%' ? 'percent' : 'px'}`;
  await expect(unit(page, label)).toHaveAccessibleName(name);
}

async function type(page: Page, label: string, text: string) {
  await field(page, label).fill(text);
  await page.keyboard.press('Enter');
}

const refused = (page: Page, label: string, yes: boolean) =>
  expect(field(page, label)).toHaveAttribute('aria-invalid', String(yes));

const stored = async (page: Page, id: string, kind: Kind) =>
  (JSON.parse((await snapshot(page)).document) as { nodes: Record<string, Record<Kind, number>> })
    .nodes[id]![kind];
/** The multiple and the px value of a text's line height. */
const line = async (page: Page, id: string) => [
  await stored(page, id, 'lineHeight'),
  await stored(page, id, 'lineHeightPx'),
];

test('V152-A02 typed values and the unit', async ({ page }) => {
  const errors = await open(page);
  const id = await selected(page);
  await shows(page, 'Letter spacing', '0', '%');
  await shows(page, 'Line height', '120', '%');
  const first = await steps(page);
  await type(page, 'Letter spacing', '3');
  expect(await stored(page, id, 'letterSpacing')).toBe(0.03);
  await shows(page, 'Letter spacing', '3', '%');
  await type(page, 'Letter spacing', '3px');
  expect(await stored(page, id, 'letterSpacing')).toBe(0.09375);
  await shows(page, 'Letter spacing', '3', 'px');
  await shows(page, 'Line height', '120', '%');
  await type(page, 'Line height', '24px');
  expect(await line(page, id)).toEqual([1.2, 24]);
  await shows(page, 'Line height', '24', 'px');
  await type(page, 'Line height', '120%');
  expect(await line(page, id)).toEqual([1.2, undefined]);
  await shows(page, 'Line height', '120', '%');
  expect(await steps(page)).toBe(first + 4);

  // The button of a line height stores the same height in the other unit.
  await unit(page, 'Line height').click();
  await shows(page, 'Line height', '38.4', 'px');
  expect(await line(page, id)).toEqual([1.2, 38.4]);
  expect(await steps(page)).toBe(first + 5);
  // That of letter spacing shows the same value in the other unit and writes nothing.
  const before = await snapshot(page);
  await unit(page, 'Letter spacing').click();
  await shows(page, 'Letter spacing', '9.38', '%');
  // The same stored value: the unit changes alone.
  await type(page, 'Letter spacing', '3px');
  await shows(page, 'Letter spacing', '3', 'px');
  // A refused text changes neither.
  for (const text of ['2000%', '50000px', 'px', '24em']) {
    await type(page, 'Line height', text);
    await refused(page, 'Line height', true);
    await expect(unit(page, 'Line height')).toHaveText('px');
  }
  expect(await snapshot(page)).toEqual(before);

  // A value that only looks like the shown one is stored: 0.1253 em and 12.53125 % both show 4.01 px at 32.
  await ok(page, { type: 'setTextProps', id, letterSpacing: 0.1253 });
  await shows(page, 'Letter spacing', '4.01', 'px');
  await type(page, 'Letter spacing', '12.53125%');
  expect(await stored(page, id, 'letterSpacing')).toBe(0.1253125);
  await undo(page);
  await undo(page);
  await unit(page, 'Letter spacing').click();
  expect(await snapshot(page)).toEqual(before);

  // The units outlive other selections.
  const [box] = await ok(page, { type: 'createRectangle', frame: BOX });
  await select(page, box!);
  await expect(field(page, 'Line height')).toHaveCount(0);
  await select(page);
  await select(page, id);
  await refused(page, 'Line height', false);
  await shows(page, 'Line height', '38.4', 'px');
  await shows(page, 'Letter spacing', '3', 'px');
  expect(errors).toEqual([]);
});

test('V152-A03 the font sizes and px', async ({ page }) => {
  const errors = await open(page);
  const one = await selected(page);
  await unit(page, 'Line height').click();
  await shows(page, 'Line height', '38.4', 'px');
  await expect(unit(page, 'Line height')).toHaveAttribute('title', 'Change to percent');
  await unit(page, 'Letter spacing').click();
  await shows(page, 'Letter spacing', '0', 'px');
  await expect(unit(page, 'Letter spacing')).toHaveAttribute('title', 'Show in percent');

  const two = await createText(page, [20, 40]);
  await select(page, two);
  await shows(page, 'Letter spacing', '0', '%');
  await expect(unit(page, 'Letter spacing')).toBeDisabled();
  await expect(unit(page, 'Letter spacing')).toHaveAttribute(
    'title',
    'The text has several font sizes',
  );
  await type(page, 'Letter spacing', '3px');
  await refused(page, 'Letter spacing', true);
  expect(await stored(page, two, 'letterSpacing')).toBe(0);
  await type(page, 'Letter spacing', '5');
  expect(await stored(page, two, 'letterSpacing')).toBe(0.05);
  // A line height is in px for several sizes too (V161-H5).
  await shows(page, 'Line height', '120', '%');
  await type(page, 'Line height', '50px');
  expect(await line(page, two)).toEqual([1.2, 50]);
  await type(page, 'Line height', '110%');
  expect(await line(page, two)).toEqual([1.1, undefined]);

  // Several texts: disabled fields. The unit that letter spacing is shown in can change where all
  // have one size; that of the line height, which is stored, cannot.
  const same = await createText(page, [32]);
  await ok(page, { type: 'setTextProps', id: same, lineHeightPx: 38.4 });
  await select(page, one, same);
  await shows(page, 'Letter spacing', '0', 'px');
  await expect(field(page, 'Letter spacing')).toBeDisabled();
  await unit(page, 'Letter spacing').click();
  await shows(page, 'Letter spacing', '0', '%');
  await unit(page, 'Letter spacing').click();
  await shows(page, 'Line height', '38.4', 'px');
  await expect(field(page, 'Line height')).toBeDisabled();
  await expect(unit(page, 'Line height')).toBeDisabled();
  const before = await snapshot(page);
  await unit(page, 'Line height').click({ force: true });
  expect(await snapshot(page)).toEqual(before);
  await ok(page, { type: 'setTextProps', id: same, letterSpacing: 2, lineHeight: 2 });
  await expect(field(page, 'Letter spacing')).toHaveAttribute('data-mixed', 'true');
  await expect(unit(page, 'Letter spacing')).toHaveText('px');
  await expect(field(page, 'Line height')).toHaveAttribute('data-mixed', 'true');
  await expect(unit(page, 'Line height')).toBeDisabled();
  const other = await createText(page, [16]);
  await select(page, one, other);
  await shows(page, 'Letter spacing', '0', '%');
  await expect(unit(page, 'Letter spacing')).toBeDisabled();

  // A size that follows a variable: the px of letter spacing follow its mode, those stored do not.
  await select(page, one);
  await ok(page, { type: 'setTextProps', id: one, letterSpacing: 0.1 });
  const [size] = await ok(page, { type: 'createVariable', name: 's', kind: 'number', value: 32 });
  await ok(page, { type: 'bindProperty', ids: [one], key: 'fontSize', ref: { variable: size! } });
  const [mode] = await ok(page, { type: 'addVariableMode', name: 'Large' });
  await ok(page, { type: 'updateVariable', id: size!, values: { [mode!]: 50 } });
  await shows(page, 'Letter spacing', '3.2', 'px');
  await ok(page, { type: 'setVariableMode', id: mode! });
  await shows(page, 'Letter spacing', '5', 'px');
  await shows(page, 'Line height', '38.4', 'px');
  expect(errors).toEqual([]);
});

/** Drags the name of `label` by `pixels` beyond the first three. */
async function drag(page: Page, label: string, pixels: number) {
  const name = field(page, label).locator('xpath=ancestor::label[1]/*[1]');
  await name.scrollIntoViewIfNeeded();
  const box = (await name.boundingBox())!;
  const [x, y] = [box.x + 20, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + pixels / 2, y);
  await page.mouse.move(x + pixels + Math.sign(pixels) * 3, y);
  await page.mouse.up();
}

test('V152-A04 arrow keys and drags step in the shown unit', async ({ page }) => {
  const errors = await open(page);
  const id = await selected(page);
  const press = async (label: string, key: string) => {
    await field(page, label).focus();
    await page.keyboard.press(key);
  };
  await press('Letter spacing', 'ArrowUp');
  await shows(page, 'Letter spacing', '1', '%');
  await press('Letter spacing', 'Shift+ArrowUp');
  await shows(page, 'Letter spacing', '11', '%');
  await press('Line height', 'ArrowDown');
  await shows(page, 'Line height', '119', '%');
  await press('Line height', 'Shift+ArrowUp');
  await shows(page, 'Line height', '129', '%');
  // A text in the other unit is stepped in the shown one.
  await field(page, 'Line height').fill('24px');
  await page.keyboard.press('ArrowUp');
  await shows(page, 'Line height', '76', '%');
  let before = await steps(page);
  await drag(page, 'Letter spacing', 20);
  await shows(page, 'Letter spacing', '31', '%');
  await drag(page, 'Line height', -20);
  await shows(page, 'Line height', '56', '%');
  expect(await steps(page)).toBe(before + 2);

  await type(page, 'Letter spacing', '2px');
  await press('Letter spacing', 'ArrowUp');
  await shows(page, 'Letter spacing', '2.1', 'px');
  await press('Letter spacing', 'Shift+ArrowDown');
  await shows(page, 'Letter spacing', '1.1', 'px');
  await type(page, 'Line height', '30px');
  await press('Line height', 'ArrowUp');
  await shows(page, 'Line height', '31', 'px');
  await press('Line height', 'Shift+ArrowUp');
  await shows(page, 'Line height', '41', 'px');
  before = await steps(page);
  await drag(page, 'Letter spacing', -20);
  await shows(page, 'Letter spacing', '-0.9', 'px');
  await drag(page, 'Line height', 20);
  await shows(page, 'Line height', '46', 'px');
  expect(await steps(page)).toBe(before + 2);
  await undo(page);
  await shows(page, 'Line height', '41', 'px');

  // A text in px that the drag commits first: the drag goes on in px.
  await unit(page, 'Letter spacing').click();
  await expect(unit(page, 'Letter spacing')).toHaveText('%');
  await field(page, 'Letter spacing').fill('3px');
  await drag(page, 'Letter spacing', 10);
  await shows(page, 'Letter spacing', '4', 'px');
  expect(await stored(page, id, 'letterSpacing')).toBe(0.125);
  expect(errors).toEqual([]);
});

test('V152-A05 the button, a typed text and the focus', async ({ page }) => {
  const errors = await open(page);
  const id = await selected(page);
  // A typed number is meant in the unit that is chosen after it.
  await field(page, 'Line height').fill('24');
  await unit(page, 'Line height').click();
  await shows(page, 'Line height', '24', 'px');
  expect(await line(page, id)).toEqual([1.2, 38.4]);
  await expect(field(page, 'Line height')).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await line(page, id)).toEqual([1.2, 24]);

  // Also after a refusal: 5 % is too little, 5 px is not.
  await unit(page, 'Line height').click();
  await shows(page, 'Line height', '75', '%');
  await type(page, 'Line height', '5');
  await refused(page, 'Line height', true);
  await unit(page, 'Line height').click();
  await shows(page, 'Line height', '5', 'px');
  await page.keyboard.press('Enter');
  await refused(page, 'Line height', false);
  expect(await line(page, id)).toEqual([0.75, 5]);

  // A refused text of a field without the focus keeps its mark; an undo clears it.
  await field(page, 'Line height').fill('50000');
  await page.keyboard.press('Tab');
  await refused(page, 'Line height', true);
  await expect(unit(page, 'Line height')).toBeFocused();
  await page.keyboard.press('Space');
  await shows(page, 'Line height', '50000', '%');
  await refused(page, 'Line height', true);
  await undo(page);
  await shows(page, 'Line height', '5', 'px');
  await refused(page, 'Line height', false);

  // The shown number typed again is no typed text any more.
  await field(page, 'Line height').fill('7');
  await field(page, 'Line height').fill('5');
  await page.keyboard.press('Enter');
  await unit(page, 'Line height').click();
  await shows(page, 'Line height', '15.63', '%');

  // After a press on the unit alone, the canvas has the keys.
  await page.getByTestId('property-panel').evaluate(() => {
    document.querySelector<HTMLElement>('.vs-canvas canvas')!.focus();
  });
  await unit(page, 'Letter spacing').click();
  await expect(unit(page, 'Letter spacing')).toHaveText('px');
  await page.keyboard.press('Delete');
  expect((await snapshot(page)).document).not.toContain(`"${id}"`);
  await undo(page);

  // Text edit mode and its selection stay.
  await select(page, id);
  await ok(page, { type: 'enterTextEdit', id, anchor: 1, focus: 3 });
  await expect.poll(() => focused(page)).toBe('Text input');
  await unit(page, 'Letter spacing').click();
  await expect(unit(page, 'Letter spacing')).toHaveText('%');
  expect((await snapshot(page)).textEdit).toEqual({ anchor: 1, focus: 3 });
  expect(await focused(page)).toBe('Text input');

  // So they do over a press on the button that a text of several sizes disables.
  const mixed = await createText(page, [20, 40]);
  await select(page, mixed);
  await ok(page, { type: 'enterTextEdit', id: mixed, anchor: 1, focus: 7 });
  await expect.poll(() => focused(page)).toBe('Text input');
  await unit(page, 'Letter spacing').click({ force: true });
  await expect(unit(page, 'Letter spacing')).toHaveText('%');
  expect((await snapshot(page)).textEdit).toEqual({ anchor: 1, focus: 7 });
  expect(await focused(page)).toBe('Text input');
  // And over one that stores another unit.
  await unit(page, 'Line height').click();
  await shows(page, 'Line height', '24', 'px');
  expect((await snapshot(page)).textEdit).toEqual({ anchor: 1, focus: 7 });
  expect(await focused(page)).toBe('Text input');
  expect(errors).toEqual([]);
});

test('V152-A06 a text style', async ({ page }) => {
  const errors = await open(page);
  const id = await createText(page, [20]);
  const style = { family: 'Arial', size: 20, letterSpacing: 0, lineHeight: 1.2 };
  const [ref] = await ok(page, { type: 'createTextStyle', name: 'T', style });
  await ok(page, { type: 'bindProperty', ids: [id], key: 'textStyle', ref: { style: ref! } });
  await select(page);
  await page.getByTestId('text-style-1-edit').click();
  const [letter, height] = ['Text style 1 letter spacing', 'Text style 1 line height'];
  await shows(page, letter, '0', '%');
  await shows(page, height, '120', '%');
  await type(page, letter, '5');
  expect(await stored(page, id, 'letterSpacing')).toBe(0.05);
  await type(page, height, '30px');
  await shows(page, height, '30', 'px');
  expect(await line(page, id)).toEqual([1.2, 30]);
  await type(page, 'Text style 1 size', '40');
  await shows(page, height, '30', 'px');
  await unit(page, height).click();
  await shows(page, height, '75', '%');
  expect(await line(page, id)).toEqual([0.75, undefined]);
  await unit(page, height).click();
  if (SHOTS !== undefined) {
    await page.getByTestId('styles-panel').screenshot({ path: `${SHOTS}/style.png` });
  }
  // The Text section shows what the text has from its style.
  await select(page, id);
  await shows(page, 'Line height', '30', 'px');
  await shows(page, 'Letter spacing', '5', '%');
  expect(errors).toEqual([]);
});

test('V152-A07 the line keeps its height and cuts nothing', async ({ page }) => {
  const errors = await open(page);
  await selected(page);
  for (const narrow of [false, true]) {
    // The right column with a classic scrollbar, as on Windows, has 16 px less.
    if (narrow) await page.addStyleTag({ content: '.vs-right { padding-right: 16px !important }' });
    for (const [text, sign] of [
      ['-12.75', 'px'],
      ['1000', '%'],
    ] as const) {
      await type(page, 'Letter spacing', `${text}${sign}`);
      await type(page, 'Line height', sign === 'px' ? '123.75px' : '1000%');
      await shows(page, 'Letter spacing', text, sign);
      const found = await page.getByTestId('property-panel').evaluate((panel) => {
        const labels = ['Letter spacing', 'Line height', 'Paragraph spacing'];
        const fields = labels.map((label) => {
          const input = panel.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
          const box = input.closest('label')!;
          const caption = box.querySelector('[data-caption]')!;
          const button = box.querySelector('button');
          const edge = box.getBoundingClientRect();
          return {
            top: input.getBoundingClientRect().top,
            height: edge.height,
            cut:
              input.scrollWidth > input.clientWidth ||
              caption.scrollWidth > caption.clientWidth ||
              (button !== null &&
                (button.scrollWidth > button.clientWidth ||
                  button.getBoundingClientRect().right > edge.right + 0.5)),
          };
        });
        return { fields, width: panel.getBoundingClientRect().width };
      });
      console.log(`V152-A07 ${sign}: panel ${found.width} px`);
      expect(new Set(found.fields.map(({ top }) => top)).size).toBe(1);
      expect(new Set(found.fields.map(({ height }) => height)).size).toBe(1);
      expect(found.fields.map(({ cut }) => cut)).toEqual([false, false, false]);
      if (SHOTS !== undefined) {
        const file = `${SHOTS}/text-${narrow ? 'narrow' : 'wide'}-${sign === '%' ? 'percent' : 'px'}.png`;
        await page.getByRole('group', { name: 'Text', exact: true }).screenshot({ path: file });
      }
    }
  }
  expect(errors).toEqual([]);
});
