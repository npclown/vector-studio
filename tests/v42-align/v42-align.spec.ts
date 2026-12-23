import type { Command, Editor } from '@vector-studio/editor-core';
import { expect, test, type Page } from '@playwright/test';

// V-42 contract (docs/plans/viz-v42-align-buttons-contract.md), V42-A03 and A05: the property
// panel's align and distribute buttons in the studio on the next-host page
// (`?test=1&layout=studio`), with real clicks. Runs in playwright.v42-align.config.ts.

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

/** Three rectangles with x and y ranges [0, 20], [30, 40] and [100, 130], selected. */
async function threeSelected(page: Page): Promise<readonly string[]> {
  const ids: string[] = [];
  for (const [at, size] of [
    [0, 20],
    [30, 10],
    [100, 30],
  ] as const) {
    const frame = { x: at, y: at, width: size, height: size };
    ids.push(...(await ok(page, { type: 'createRectangle', frame })));
  }
  await ok(page, { type: 'setSelection', ids });
  return ids;
}

/** The nodes' `[x, y]`, and the selection. */
async function stateOf(page: Page, ids: readonly string[]) {
  return page.evaluate((list: readonly string[]) => {
    const { document, selection } = (
      window as unknown as { __p5Host: Hook }
    ).__p5Host.editor.getSnapshot();
    const at = list.map((id) => [document.nodes[id]!.frame.x, document.nodes[id]!.frame.y]);
    return { at, selection: [...selection] };
  }, ids);
}

test('V42-A03 align left and distribute horizontally, undo, one row', async ({ page }) => {
  const errors = await open(page);
  await expect(page.getByTestId('align-row')).toHaveCount(0);
  const ids = await threeSelected(page);
  const start = [
    [0, 0],
    [30, 30],
    [100, 100],
  ];

  // The section is on screen without scrolling, on one line, inside the 280 px column.
  const row = page.getByTestId('align-row');
  await expect(row).toBeInViewport({ ratio: 1 });
  const boxes = await row.getByRole('button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const box = button.getBoundingClientRect();
      return { top: box.top, right: box.right, width: box.width };
    }),
  );
  expect(boxes).toHaveLength(8);
  expect(new Set(boxes.map((box) => box.top)).size).toBe(1);
  expect(new Set(boxes.map((box) => box.width))).toEqual(new Set([26]));
  const inner = await page
    .getByRole('complementary', { name: 'design' })
    .evaluate((column) => column.getBoundingClientRect().left + column.clientWidth);
  expect(boxes[7]!.right).toBeLessThanOrEqual(inner);

  await page.getByTestId('distribute-horizontal').click();
  expect(await stateOf(page, ids)).toEqual({
    at: [
      [0, 0],
      [55, 30],
      [100, 100],
    ],
    selection: ids,
  });
  await ok(page, { type: 'undo' });
  expect((await stateOf(page, ids)).at).toEqual(start);

  await page.getByRole('button', { name: 'Align left' }).click();
  expect((await stateOf(page, ids)).at).toEqual([
    [0, 0],
    [0, 30],
    [0, 100],
  ]);
  await ok(page, { type: 'undo' });
  expect((await stateOf(page, ids)).at).toEqual(start);

  await ok(page, { type: 'setSelection', ids: ids.slice(0, 2) });
  await expect(page.getByTestId('align-left')).toBeEnabled();
  await expect(page.getByTestId('distribute-horizontal')).toBeDisabled();
  await ok(page, { type: 'setSelection', ids: ids.slice(0, 1) });
  await expect(page.getByTestId('align-left')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('V42-A05 a refusal shows its code until the selection changes or a click succeeds', async ({
  page,
}) => {
  const errors = await open(page);
  const ids = await threeSelected(page);
  // The buttons send nothing the editor refuses, so the next align is refused by a stub.
  const refuseNext = () =>
    page.evaluate(() => {
      const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
      const execute = editor.execute.bind(editor);
      Object.defineProperty(editor, 'execute', {
        configurable: true,
        writable: true,
        value: (command: Command) => {
          if (command.type !== 'alignNodes') return execute(command);
          Object.defineProperty(editor, 'execute', {
            configurable: true,
            writable: true,
            value: execute,
          });
          return { ok: false, code: 'editor.gesture-active' };
        },
      });
    });
  const refusal = page.getByTestId('align-refusal');

  await refuseNext();
  await page.getByTestId('align-top').click();
  await expect(refusal).toHaveText('editor.gesture-active');
  await expect(page.getByTestId('property-refusal')).toHaveCount(0);
  await page.getByTestId('align-top').click();
  await expect(refusal).toHaveCount(0);

  await refuseNext();
  await page.getByTestId('align-left').click();
  await expect(refusal).toBeVisible();
  await ok(page, { type: 'setSelection', ids: ids.slice(0, 2) });
  await expect(refusal).toHaveCount(0);
  await ok(page, { type: 'setSelection', ids });
  await expect(page.getByTestId('distribute-horizontal')).toBeEnabled();
  await expect(refusal).toHaveCount(0);
  expect(errors).toEqual([]);
});
