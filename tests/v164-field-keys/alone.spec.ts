import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build, type Rolldown } from 'vite';

// V164-A9: the fields of `ColourPicker` alone in a page, outside a panel and an editor: the undo
// keys call `onUndo` and `onRedo`, and are the browser's without them.

const ENTRY = 'virtual:v164-alone';
const FILE = path.resolve('v164-alone.js');
const SOURCE = `
import { ColourPicker } from '@vector-studio/ui';
import { createElement as h, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
window.calls = [];
function Host() {
  const [hex, setHex] = useState('#ff0000');
  const [keys, setKeys] = useState({});
  window.withKeys = () => flushSync(() => setKeys({
    onUndo: () => { window.calls.push('undo'); setHex('#123456'); },
    onRedo: () => { window.calls.push('redo'); },
  }));
  return h(ColourPicker, {
    value: { hex }, testId: 'own', ...keys, onCommit: (change) => setHex(change.hex),
  });
}
createRoot(document.getElementById('root')).render(h(Host));
`;

let script = '';
test.beforeAll(async () => {
  const result = (await build({
    configFile: false,
    logLevel: 'error',
    root: path.resolve('.'),
    define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [
      {
        name: 'v164-alone',
        resolveId: (id) => (id === ENTRY ? FILE : null),
        load: (id) => (id === FILE ? SOURCE : null),
      },
    ],
    build: {
      write: false,
      minify: false,
      rollupOptions: { input: ENTRY, output: { format: 'iife' } },
    },
  })) as Rolldown.RolldownOutput;
  script = result.output[0].code;
});

const prevented = (page: Page) =>
  page.evaluate(
    () =>
      !document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          key: 'z',
          code: 'KeyZ',
          ctrlKey: true,
        }),
      ),
  );

test('V164-A9 the picker alone', async ({ page }) => {
  await page.goto('about:blank');
  await page.setContent('<div id="root" style="width: 240px"></div>');
  await page.addScriptTag({ content: script });
  const hex = page.getByRole('textbox', { name: 'Hex', exact: true });
  await hex.fill('#00ff00');
  await hex.press('Enter');
  expect(await prevented(page)).toBe(false);
  await expect(hex).toHaveValue('#00ff00');
  await expect(hex).toBeFocused();

  // Drawn by the end of the call, so the next key finds the picker with its new props.
  await page.evaluate(() => (window as unknown as { withKeys: () => void }).withKeys());
  await page.keyboard.press('Control+z');
  // The host's answer, which the browser's own undo cannot give.
  await expect(hex).toHaveValue('#123456');
  await expect(hex).toBeFocused();
  await page.keyboard.press('Control+y');
  expect(await page.evaluate(() => (window as unknown as { calls: string[] }).calls)).toEqual([
    'undo',
    'redo',
  ]);
});
