import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-99 contract (docs/plans/viz-v99-opacity-percent-contract.md), V99-A2 to A4: the layer opacity
// as a percent field on the next-host studio page (`?test=1&layout=studio`). Runs in
// playwright.v99-opacity-percent.config.ts.

type Hook = Readonly<{ editor: Editor }>;

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
  return errors;
}

async function ok(page: Page, command: Command): Promise<readonly string[]> {
  const result = await page.evaluate((text: string) => {
    const hook = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = hook.editor.execute(JSON.parse(text) as Command);
    return value.ok ? { ids: [...value.ids], code: '' } : { ids: [], code: value.code };
  }, JSON.stringify(command));
  expect(result.code, command.type).toBe('');
  return result.ids;
}

async function square(page: Page, x = 0): Promise<string> {
  const ids = await ok(page, {
    type: 'createRectangle',
    frame: { x, y: 0, width: 100, height: 100 },
    fill: { r: 1, g: 0, b: 0, a: 1 },
    stroke: null,
  });
  await ok(page, { type: 'setSelection', ids });
  return ids[0]!;
}

const state = (page: Page, ids: readonly string[]) =>
  page.evaluate((keys) => {
    const { document, history } = (
      window as unknown as { __p5Host: Hook }
    ).__p5Host.editor.getSnapshot();
    return { opacity: keys.map((key) => document.nodes[key]!.opacity), undo: history.undoDepth };
  }, ids);

const field = (page: Page) => page.getByRole('textbox', { name: 'Opacity value', exact: true });
const slider = (page: Page) => page.getByRole('slider', { name: 'Opacity', exact: true });

async function enter(page: Page, text: string) {
  await field(page).fill(text);
  await field(page).press('Enter');
}

test('V99-A2 the opacity is shown and typed in percent', async ({ page }) => {
  const errors = await open(page);
  const id = await square(page);
  const { undo } = await state(page, [id]);
  await expect(field(page)).toHaveValue('100');
  await expect(field(page)).toHaveAttribute('data-number', 'percent 1 0 100');
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '100%');

  await enter(page, '50');
  expect(await state(page, [id])).toEqual({ opacity: [0.5], undo: undo + 1 });
  await expect(field(page)).toHaveValue('50');
  await expect(field(page)).toHaveAttribute('aria-invalid', 'false');
  await expect(slider(page)).toHaveValue('0.5');
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '50%');
  await page
    .getByRole('group', { name: 'Layer', exact: true })
    .screenshot({ path: test.info().outputPath('layer-section.png') });

  await enter(page, '25%');
  expect(await state(page, [id])).toEqual({ opacity: [0.25], undo: undo + 2 });
  await expect(field(page)).toHaveValue('25');
  await enter(page, '25*2');
  expect(await state(page, [id])).toEqual({ opacity: [0.5], undo: undo + 3 });
  await expect(field(page)).toHaveValue('50');

  await field(page).press('ArrowUp');
  expect(await state(page, [id])).toEqual({ opacity: [0.51], undo: undo + 4 });
  await field(page).press('Shift+ArrowDown');
  expect(await state(page, [id])).toEqual({ opacity: [0.41], undo: undo + 5 });
  await expect(field(page)).toHaveValue('41');

  await enter(page, '12.5');
  expect(await state(page, [id])).toEqual({ opacity: [0.125], undo: undo + 6 });
  await expect(field(page)).toHaveValue('12.5');
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '12.5%');

  await ok(page, { type: 'undo' });
  await expect(field(page)).toHaveValue('41');
  expect(await state(page, [id])).toEqual({ opacity: [0.41], undo: undo + 5 });

  // A blur commits a typed text as Enter does.
  await field(page).fill('70');
  await field(page).blur();
  expect(await state(page, [id])).toEqual({ opacity: [0.7], undo: undo + 6 });
  await expect(field(page)).toHaveValue('70');
  expect(errors).toEqual([]);
});

test('V99-A3 a text that is no percentage from 0 to 100 sends nothing', async ({ page }) => {
  const errors = await open(page);
  const id = await square(page);
  await enter(page, '60');
  const before = await state(page, [id]);
  expect(before.opacity).toEqual([0.6]);
  for (const text of ['150', '-1', 'abc']) {
    await enter(page, text);
    await expect(field(page), text).toHaveAttribute('aria-invalid', 'true');
    expect(await state(page, [id]), text).toEqual(before);
  }
  await enter(page, '100');
  const full = await state(page, [id]);
  expect(full).toEqual({ opacity: [1], undo: before.undo + 1 });
  await field(page).press('ArrowUp');
  await expect(field(page)).toHaveValue('100');
  expect(await state(page, [id])).toEqual(full);

  // A refused text does not stay for another layer of the same opacity.
  const other = await square(page, 200);
  await ok(page, { type: 'setSelection', ids: [id] });
  await enter(page, 'abc');
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
  await ok(page, { type: 'setSelection', ids: [other] });
  await expect(field(page)).toHaveValue('100');
  await expect(field(page)).toHaveAttribute('aria-invalid', 'false');
  await ok(page, { type: 'setSelection', ids: [id] });
  await expect(field(page)).toHaveValue('100');
  expect((await state(page, [id, other])).opacity).toEqual([1, 1]);
  expect(errors).toEqual([]);
});

test('V99-A4 the stored value is kept, the slider is followed, mixed values are replaced', async ({
  page,
}) => {
  const errors = await open(page);
  const first = await square(page);
  await ok(page, { type: 'setStyle', ids: [first], style: { opacity: 0.123456789 } });
  const kept = await state(page, [first]);
  expect(kept.opacity).toEqual([0.123456789]);
  await expect(field(page)).toHaveValue('12.3457');
  await field(page).focus();
  await field(page).press('Enter');
  await field(page).blur();
  expect(await state(page, [first])).toEqual(kept);
  await expect(field(page)).toHaveAttribute('aria-invalid', 'false');

  await ok(page, { type: 'setStyle', ids: [first], style: { opacity: 0.8 } });
  await slider(page).focus();
  await page.keyboard.press('ArrowLeft');
  expect(await state(page, [first])).toEqual({ opacity: [0.79], undo: kept.undo + 2 });
  await expect(field(page)).toHaveValue('79');

  const second = await square(page, 200);
  await ok(page, { type: 'setSelection', ids: [first, second] });
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toHaveAttribute('placeholder', 'mixed');
  await expect(slider(page)).toHaveAttribute('aria-valuetext', 'mixed');
  const mixed = await state(page, [first, second]);
  expect(mixed.opacity).toEqual([0.79, 1]);
  await enter(page, '30');
  expect(await state(page, [first, second])).toEqual({ opacity: [0.3, 0.3], undo: mixed.undo + 1 });
  await expect(field(page)).toHaveValue('30');
  expect(errors).toEqual([]);
});
