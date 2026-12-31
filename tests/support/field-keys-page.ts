import { expect, type Locator, type Page } from '@playwright/test';
import type { Editor } from '@vector-studio/editor-core';

// What the V-164 and V-173 specs share: a panel's field, the keys sent to it, and the editor's state.

export const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });

export const state = (page: Page) =>
  page.evaluate(() => {
    const { editor } = (window as unknown as { __p5Host: { editor: Editor } }).__p5Host;
    const { document: content, history, selection, textEdit, tool } = editor.getSnapshot();
    return {
      steps: history.undoDepth,
      nodes: Object.keys(content.nodes).length,
      selection: [...selection],
      tool,
      range: textEdit === null ? null : [textEdit.anchor, textEdit.focus],
      document: JSON.stringify(content),
    };
  });
export const steps = async (page: Page) => (await state(page)).steps;

/** What has focus: `canvas`, `text` for the canvas's text input, else its name. */
export const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement as HTMLElement;
    if (active.tagName === 'CANVAS') return 'canvas';
    if (active.matches('textarea[data-text-edit-focus]')) return 'text';
    return active.getAttribute('aria-label') ?? active.tagName.toLowerCase();
  });

/** Gives `input` the text by keys, so that the browser can undo it, without a commit. */
export async function type(page: Page, input: Locator, text: string) {
  await input.focus();
  await input.selectText();
  await page.keyboard.type(text);
}
export const enter = async (page: Page, input: Locator, text: string) => {
  await type(page, input, text);
  await page.keyboard.press('Enter');
};

export type Key = Readonly<{
  key: string;
  code: string;
  ctrlKey?: true;
  metaKey?: true;
  shiftKey?: true;
  repeat?: true;
  isComposing?: true;
  keyCode?: number;
}>;

/** Sends a made key event to what has focus; answers whether its default was prevented. */
export const send = (page: Page, init: Key) =>
  page.evaluate(
    (given) =>
      !document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...given }),
      ),
    init,
  );

export const expectClean = async (input: Locator, value: string) => {
  await expect(input).toHaveValue(value);
  await expect(input).toHaveAttribute('aria-invalid', 'false');
};
