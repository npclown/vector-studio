import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build, type Rolldown } from 'vite';

// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md), V149-P7 and A10: `ColourPicker` alone
// in a page of its own, outside a panel and an editor, reports one end for every drag it began.

const ENTRY = 'virtual:v149-alone';
const SOURCE = `
import { ColourPicker } from '@vector-studio/ui';
import { createElement as h, StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
window.calls = [];
function Host() {
  const [value, setValue] = useState({ hex: '#ff0000', alpha: 1 });
  const [shown, setShown] = useState(true);
  window.setValue = setValue;
  window.setShown = setShown;
  return shown && h(ColourPicker, {
    value, alpha: true, testId: 'own',
    onPreview: (change) => {
      window.calls.push('preview');
      if (window.answer) setValue(window.answer);
      else if (window.follow) setValue((now) => ({ ...now, ...change }));
    },
    onCommit: (change) => { window.calls.push('commit'); setValue((now) => ({ ...now, ...change })); },
    onCancel: () => { window.calls.push('cancel'); },
  });
}
createRoot(document.getElementById('root')).render(h(StrictMode, null, h(Host)));
`;

type Value = Readonly<{ hex: string; alpha: number }>;
type Scope = {
  calls: string[];
  follow?: boolean;
  answer?: Value;
  setValue: (value: Value) => void;
  setShown: (shown: boolean) => void;
};

let script = '';
test.beforeAll(async () => {
  const result = (await build({
    configFile: false,
    logLevel: 'error',
    root: path.resolve('.'),
    define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [
      {
        name: 'v149-alone',
        resolveId: (id) => (id === ENTRY ? path.resolve('v149-alone.js') : null),
        load: (id) => (id === path.resolve('v149-alone.js') ? SOURCE : null),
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

async function open(page: Page) {
  await page.goto('about:blank');
  await page.setContent('<div id="root" style="width: 240px"></div>');
  await page.addScriptTag({ content: script });
  const box = (await page.getByTestId('own-dialog-area').boundingBox())!;
  const at = (x: number, y: number) =>
    page.mouse.move(box.x + x * box.width, box.y + y * box.height);
  /** The calls without the previews that repeat. */
  const calls = () =>
    page.evaluate(() =>
      (window as unknown as Scope).calls.filter((call, i, all) => call !== all[i - 1]),
    );
  return { at, calls };
}

test('V149-A10 alone: a drag that the value follows, or not, commits once', async ({ page }) => {
  const { at, calls } = await open(page);
  for (const follow of [false, true]) {
    await page.evaluate((on) => {
      const scope = window as unknown as Scope;
      scope.follow = on;
      scope.calls = [];
    }, follow);
    await at(0.5, 0.5);
    await page.mouse.down();
    await at(0.3, follow ? 0.6 : 0.3);
    await page.mouse.up();
    expect(await calls()).toEqual(['preview', 'commit']);
  }
  await page.mouse.down();
  await at(0.8, 0.8);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await calls()).toEqual(['preview', 'commit', 'preview', 'cancel']);
});

test('V149-A10 alone: another value and an unmount end a drag with one cancel', async ({
  page,
}) => {
  const blue = { hex: '#0000ff', alpha: 1 };
  for (const way of ['value', 'first preview', 'unmount'] as const) {
    const { at, calls } = await open(page);
    if (way === 'first preview') {
      await page.evaluate((value) => {
        (window as unknown as Scope).answer = value;
      }, blue);
    }
    await at(0.5, 0.5);
    await page.mouse.down();
    await expect.poll(calls).toContain('preview');
    await page.evaluate(
      ([end, value]) => {
        const scope = window as unknown as Scope;
        if (end === 'value') scope.setValue(value);
        if (end === 'unmount') scope.setShown(false);
      },
      [way, blue] as const,
    );
    await expect.poll(calls, way).toEqual(['preview', 'cancel']);
    await at(0.3, 0.3);
    await page.mouse.up();
    expect(await calls(), way).toEqual(['preview', 'cancel']);
  }
});
