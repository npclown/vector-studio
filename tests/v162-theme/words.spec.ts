import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build, type Rolldown } from 'vite';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-L2, L4 and S2: the words
// follow a language that changes while the components are mounted, and the page follows `?lang=`.

const ENTRY = 'virtual:v162-words';
const SOURCE = `
import { raiseImageNotice } from '@vector-studio/react';
import { EditorProvider, EditorToolbar, UiLocaleProvider, useMessages } from '@vector-studio/ui';
import { createElement as h, memo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createEditor } from ${JSON.stringify(path.resolve('packages/editor-core/src/index.ts'))};
// Every command is refused with a sentence.
const editor = createEditor();
editor.execute = () => ({ ok: false, code: 'editor.symbol-cycle' });
window.raiseNotice = () => raiseImageNotice(editor, ['1.txt']);
window.seen = [];
const Probe = memo(() => { window.seen.push(useMessages()('tool.select')); return null; });
const probe = h(Probe);
function Host() {
  const [{ locale, own }, setWords] = useState({ locale: 'en' });
  window.setWords = setWords;
  // A new object in every render.
  const messages = own === undefined ? {} : { 'tool.select': own };
  return h(EditorProvider, { editor },
    h(UiLocaleProvider, { locale, messages }, probe, h(EditorToolbar)));
}
createRoot(document.getElementById('root')).render(h(Host));
`;

type Words = Readonly<{ locale: string; own?: string }>;
type Scope = { seen: string[]; raiseNotice: () => void; setWords: (words: Words) => void };

let script = '';
test.beforeAll(async () => {
  const file = path.resolve('v162-words.js');
  const result = (await build({
    configFile: false,
    logLevel: 'error',
    root: path.resolve('.'),
    define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [
      {
        name: 'v162-words',
        resolveId: (id) => (id === ENTRY ? file : null),
        load: (id) => (id === file ? SOURCE : null),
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

const setWords = (page: Page, words: Words) =>
  page.evaluate((next) => (window as unknown as Scope).setWords(next), words);

test('V162-L2 a mounted toolbar and its lines follow the language', async ({ page }) => {
  await page.goto('about:blank');
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: script });
  const select = page.getByTestId('tool-select');
  await expect(select).toHaveAttribute('aria-label', 'Select (V)');

  // Equal words in a new object are no change for the components below.
  await setWords(page, { locale: 'en' });
  await setWords(page, { locale: 'en', own: 'Pick' });
  await setWords(page, { locale: 'en', own: 'Pick' });
  await expect(select).toHaveAttribute('aria-label', 'Pick (V)');
  await select.click();
  await page.evaluate(() => (window as unknown as Scope).raiseNotice());
  const refusal = page.getByTestId('toolbar-refusal');
  const notices = page.locator('.vs-notices');
  await expect(refusal).toHaveText('A component cannot contain itself.');
  await expect(notices).toContainText('Skipped: 1.txt');
  await setWords(page, { locale: 'ko' });
  await expect(notices).toContainText('건너뜀: 1.txt', { timeout: 1000 });
  await expect(refusal).toHaveText(/^컴포넌트.*[가-힣]/u, { timeout: 1000 });
  await expect(select).toHaveAttribute('aria-label', '선택 (V)');
  expect(await page.evaluate(() => (window as unknown as Scope).seen)).toEqual([
    'Select',
    'Pick',
    '선택',
  ]);
});

for (const layout of ['studio', 'legacy'] as const) {
  test(`V162-S2 the ${layout} layout follows ?lang= and is English without it`, async ({
    page,
  }) => {
    const rectangle = page.getByTestId('tool-rectangle');
    const name = layout === 'studio' ? ' (R)' : '';
    for (const [lang, word] of [
      ['&lang=ko', '사각형'],
      ['', layout === 'studio' ? 'Rectangle' : 'rectangle'],
    ] as const) {
      await page.goto(`/?layout=${layout}${lang}`);
      await expect(rectangle).toHaveAccessibleName(`${word}${name}`);
      if (layout === 'studio') {
        await expect(page.locator('.vs-studio')).toHaveAttribute('lang', lang === '' ? 'en' : 'ko');
      }
    }
  });
}
