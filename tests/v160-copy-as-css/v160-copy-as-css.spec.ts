import type { Command, Editor } from '@vector-studio/editor-core';
import type { Page } from '@playwright/test';
import { clipboardText, expect, test } from '../support/clipboard-keeper';
import {
  box,
  documentOf,
  fill,
  gradient,
  GREEN,
  rectangle,
  RED,
  stroke,
} from '../support/v160-layers';

// V-160 contract (docs/plans/viz-v160-copy-as-css-contract.md), V160-A6: "Copy as CSS" in the
// studio, from the canvas menu, a layer row's menu and the command search. The tests write to the
// real system clipboard; the `clipboard-keeper` fixture puts back what it held (V104-T1).

type Hook = Readonly<{ editor: Editor }>;

async function ok(page: Page, command: Command): Promise<void> {
  const code = await page.evaluate((text: string) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const value = editor.execute(JSON.parse(text) as Command);
    return value.ok ? '' : value.code;
  }, JSON.stringify(command));
  expect(code, command.type).toBe('');
}

/** What must not change: the document, the undo depth and the editor's own clipboard. */
const stateOf = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { document, history } = editor.getSnapshot();
    return {
      document: JSON.stringify(document),
      history: JSON.stringify(history),
      clipboard: editor.query({ type: 'clipboard' }),
    };
  });

/** The clipboard holds what the query gives for `ids`, under `notice`. */
async function copied(page: Page, ids: readonly string[], notice: string): Promise<void> {
  await expect(page.getByTestId('copy-as-notice')).toHaveText(notice);
  const text = await page.evaluate((list) => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    return editor.query({ type: 'exportCss', ids: list })!.text;
  }, ids);
  expect(text).toMatch(/^\./u);
  // Polled: the Windows clipboard can be briefly locked by another reader. Its line ends too.
  const windows = text.replaceAll('\n', '\r\n');
  await expect
    .poll(async () => [await clipboardText(page, text), await clipboardText(page, windows)])
    .toContain('same');
}

/** The studio with a plain red layer, a green one with a gradient stroke, and a hidden one. */
async function open(page: Page): Promise<void> {
  await page.goto('/?test=1&layout=studio');
  await page.waitForFunction(
    () => (window as unknown as { __p5Host?: Hook }).__p5Host !== undefined,
  );
  await expect(page.getByTestId('studio')).toBeVisible();
  const striped = stroke(4, { color: gradient('linear', [1, 0, 0, 1, 0, 0]) });
  await ok(page, {
    type: 'loadDocument',
    document: documentOf({
      red: rectangle(box(100, 100, 80, 60), { fills: [fill(RED)] }),
      green: rectangle(box(200, 100, 40, 40), { fills: [fill(GREEN)], stroke: striped }),
      hidden: rectangle(box(300, 100, 40, 40), { visible: false }),
    }),
  });
  await page.bringToFront();
}

test('V160-A6 the canvas menu, a layer row and the search copy layers as CSS', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page);
  const before = await stateOf(page);

  const at = await page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: Hook }).__p5Host;
    const { position, zoom } = editor.getSnapshot().viewport;
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-testid="studio-canvas"] canvas',
    )!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + canvas.clientLeft + (140 - position.x) * zoom,
      y: rect.top + canvas.clientTop + (130 - position.y) * zoom,
    };
  });
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await page.getByTestId('context-sub-copy-paste-as').click();
  await expect(page.getByTestId('context-copy-as-css')).toHaveText('Copy as CSS');
  await page.getByTestId('context-copy-as-css').click();
  await copied(page, ['red'], 'Copied as CSS');

  // A layer row, for a layer with something CSS cannot say, then for a hidden one.
  const viaRow = async (id: string) => {
    await page.getByTestId(`layer-name-${id}`).click({ button: 'right' });
    await expect(page.getByTestId('layer-context-menu')).toBeVisible();
    await page.getByTestId('context-sub-copy-paste-as').click();
    await page.getByTestId('context-copy-as-css').click();
  };
  await viaRow('green');
  await copied(page, ['green'], 'Copied as CSS. 1 note in the text says what CSS cannot show');
  await viaRow('hidden');
  await copied(page, ['hidden'], 'Copied as CSS');

  // The command search, for two layers.
  await ok(page, { type: 'setSelection', ids: ['green', 'red'] });
  await page.getByTestId('commands').click();
  await page.keyboard.type('copy as css');
  await expect(page.getByTestId('command-copyAsCss')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('command-dialog')).toBeHidden();
  await copied(
    page,
    ['red', 'green'],
    'Copied as CSS. 1 note in the text says what CSS cannot show',
  );

  // No copy is an edit, and the canvas has the focus again: its keys work without a click.
  expect(await stateOf(page)).toEqual({ ...before, clipboard: null });
  await page.keyboard.press('Delete');
  expect((await stateOf(page)).document).not.toBe(before.document);
  expect(errors).toEqual([]);
});
