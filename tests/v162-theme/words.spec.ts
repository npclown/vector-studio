import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build, type Rolldown } from 'vite';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), V162-L2, L4 and S2: the words
// follow a language that changes while the components are mounted, and the page follows `?lang=`.

const ENTRY = 'virtual:v162-words';
const SOURCE = `
import { raiseImageNotice } from '@vector-studio/react';
import {
  AppearancePanel, CanvasContextMenu, CommandSearch, ComponentList, EditorProvider, EditorToolbar,
  ExportPanel, FindReplace, ImportPanel, LayerTree, PageList, PropertyPanel, ShortcutList, StylesPanel,
  UiLocaleProvider, useMessages,
} from '@vector-studio/ui';
import { createTextDom } from ${JSON.stringify(path.resolve('packages/text-dom/src/index.ts'))};
import { createElement as h, memo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createEditor } from ${JSON.stringify(path.resolve('packages/editor-core/src/index.ts'))};
const editor = createEditor({ textLayout: createTextDom({ document }) });
const box = { type: 'createShape', frame: { x: 0, y: 0, width: 10, height: 10 } };
const { ids } = editor.execute({ ...box, shape: { kind: 'polygon', sides: 5 } });
const [component] = editor.execute({ type: 'createSymbol', ids }).ids;
editor.execute({ type: 'setSelection', ids: [component] });
editor.execute({ type: 'createColorStyle', name: '1', paint: { r: 1, g: 0, b: 0, a: 1 } });
const execute = editor.execute;
window.selectShape = () => execute.call(editor, { type: 'setSelection', ids });
// From here every command is refused with a sentence.
editor.execute = () => window.answer ?? { ok: false, code: 'editor.symbol-cycle' };
// An SVG export fails, until the test gives its text; it leaves out one blur.
const query = editor.query;
editor.query = (asked) => {
  if (asked.type === 'exportSvg') {
    if (window.svg === undefined) throw new Error('1');
    return window.svg;
  }
  if (asked.type === 'exportSvgOmissions') return ['x'];
  return query.call(editor, asked);
};
window.setText = () => {
  editor.execute = execute;
  const style = { family: 'Arial', size: 16, letterSpacing: 0, lineHeight: 1.2 };
  editor.execute({ type: 'createTextStyle', name: '2', style });
  const run = { text: 'ab', family: 'Arial', size: 16, color: { r: 1, g: 0, b: 0, a: 1 } };
  const frame = { x: 0, y: 50, width: 60, height: 20 };
  const made = editor.execute({ type: 'createText', frame, runs: [run, { ...run, text: ' ab', family: 'No such font' }] });
  if (!made.ok) throw new Error(made.code + ' ' + made.path);
};
window.raiseNotice = () => raiseImageNotice(editor, ['1.txt']);
window.seen = [];
const Probe = memo(() => { window.seen.push(useMessages()('tool.select')); return null; });
const probe = h(Probe);
function CanvasMenu() {
  const [at, setAt] = useState(null);
  window.openMenu = () => setAt({ left: 0, top: 0, point: { x: 0, y: 0 } });
  return h(CanvasContextMenu, { at, onClose: () => setAt(null) });
}
function FindPanel() {
  const [open, setOpen] = useState(false);
  window.openFind = () => setOpen(true);
  return open ? h(FindReplace, { onClose: () => setOpen(false) }) : null;
}
function Host() {
  const [{ locale, own }, setWords] = useState({ locale: 'en' });
  // The property panel stands in place of the appearance panel, which has the same controls.
  const [properties, setProperties] = useState(false);
  window.setWords = setWords;
  window.showProperties = () => setProperties(true);
  // A new object in every render.
  const messages = own === undefined ? {} : { 'tool.select': own };
  return h(EditorProvider, { editor },
    h(UiLocaleProvider, { locale, messages }, probe, h(EditorToolbar), h(PageList),
      h(LayerTree, { search: true, rowMenu: true }), h(ComponentList), h(CanvasMenu),
      h(ShortcutList), h(CommandSearch, { onRun: () => undefined }),
      properties
        ? [PropertyPanel, ExportPanel, ImportPanel].map((part, key) => h(part, { key }))
        : h(AppearancePanel, { layout: 'section' }),
      h(StylesPanel), h(FindPanel)));
}
createRoot(document.getElementById('root')).render(h(Host));
`;

type Words = Readonly<{ locale: string; own?: string }>;
type Scope = {
  seen: string[];
  raiseNotice: () => void;
  openMenu: () => void;
  openFind: () => void;
  setText: () => void;
  selectShape: () => void;
  showProperties: () => void;
  answer?: object;
  svg?: string | null;
  setWords: (words: Words) => void;
};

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
  // The refusal and the notice show for 4 s, so the page's time stands still.
  await page.clock.install({ time: 0 });
  await page.goto('about:blank');
  // It runs until here, however long the page takes to open; the hour is past any such time.
  await page.clock.pauseAt(3_600_000);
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
  await expect(notices).toContainText('건너뜀: 1.txt');
  await expect(refusal).toHaveText(/^컴포넌트.*[가-힣]/u);
  await expect(select).toHaveAttribute('aria-label', '선택 (V)');
  expect(await page.evaluate(() => (window as unknown as Scope).seen)).toEqual([
    'Select',
    'Pick',
    '선택',
  ]);
});

test('V162-L2 the lists, their menus and their refusals follow the language', async ({ page }) => {
  await page.goto('about:blank');
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: script });
  const row = page.locator('[data-testid^="layer-name-"]');
  const item = page.locator('[data-testid^="layer-"][data-depth]');
  await expect(item).toContainText('component');
  // A refused click on a row, on a page and on a component.
  await row.click();
  await page.getByTestId('add-page').click();
  await page.locator('[data-testid="components"] button').click();
  await page.evaluate(() => (window as unknown as Scope).openMenu());
  await page.getByTestId('context-group').click();
  await page.getByTestId('layer-search').fill('Comp');
  const lines = ['layers-refusal', 'pages-refusal', 'components-refusal', 'context-refusal'];
  for (const id of lines) {
    await expect(page.getByTestId(id)).toHaveText('A component cannot contain itself.');
  }
  await expect(page.getByTestId('layer-search-count')).toHaveText('1 found');
  await row.click({ button: 'right' });
  const menu = page.getByTestId('layer-context-menu');
  // The pointer opens it; it can then cover the item, so a click could wait for ever.
  await page.getByTestId('context-sub-arrange').hover();
  const submenu = page.getByTestId('context-sub-arrange-menu');
  await expect(menu.getByTestId('context-copy')).toContainText('Copy');
  await expect(submenu).toContainText('Bring to front');

  // Everything on screen is drawn again, the open menu and its submenu too.
  await setWords(page, { locale: 'ko' });
  for (const id of lines) await expect(page.getByTestId(id)).toHaveText(/^컴포넌트.*[가-힣]/u);
  await expect(page.getByTestId('layer-search-count')).toHaveText('1개 찾음');
  await expect(page.getByTestId('layer-search')).toHaveAttribute('placeholder', '레이어 검색');
  await expect(item).toContainText('컴포넌트');
  await expect(page.getByTestId('add-page')).toHaveAccessibleName('페이지 추가');
  await expect(menu).toHaveAccessibleName('레이어');
  await expect(menu.getByTestId('context-copy')).toContainText('복사');
  await expect(submenu).toHaveAccessibleName('배치');
  await expect(submenu).toContainText('맨 앞으로 가져오기');
  // A name in the document is no word of the package.
  await expect(row).toHaveText('Component');
});

test('V162-L2, L5 the shortcut list and the command search follow the language', async ({
  page,
}) => {
  await page.goto('about:blank');
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: script });
  const list = page.getByTestId('shortcut-list');
  const search = page.getByTestId('command-search');
  const field = search.getByRole('combobox');
  const align = page.getByTestId('command-align-left');
  await expect(list.locator('h3').first()).toHaveText('Tools');
  await expect(list).toContainText('0 to 9');
  await expect(field).toHaveAccessibleName('Search commands');
  await field.fill('align left');
  await expect(align).toContainText('Align left');
  await expect(search.getByRole('option')).toHaveCount(1);

  // The text in the field stays, and finds the command by its English name.
  await setWords(page, { locale: 'ko' });
  await expect(align).toContainText('왼쪽 정렬');
  await expect(align).toContainText('배치');
  await expect(search.getByRole('option')).toHaveCount(1);
  await expect(field).toHaveAccessibleName('명령 검색');
  await expect(field).toHaveAttribute('placeholder', '명령 검색');
  await expect(search.getByRole('listbox')).toHaveAccessibleName('명령');
  await expect(list.locator('h3').first()).toHaveText('도구');
  await expect(list).toContainText('0부터 9까지');
  await field.fill('왼쪽 정렬');
  await expect(align).toHaveAttribute('aria-selected', 'true');
  await field.fill('없는 명령');
  await expect(search.getByRole('status')).toHaveText('일치하는 명령이 없습니다');
  await setWords(page, { locale: 'en' });
  await expect(search.getByRole('status')).toHaveText('No command matches');
});

test('V162-L2 the appearance sections, the colour picker and the styles follow the language', async ({
  page,
}) => {
  await page.goto('about:blank');
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: script });
  await page.evaluate(() => (window as unknown as Scope).selectShape());
  const panel = page.getByTestId('appearance-panel');
  const styles = page.getByTestId('styles-panel');
  const refusal = page.getByTestId('styles-error');
  await page.getByTestId('add-style').click();
  await expect(refusal).toHaveText('A component cannot contain itself.');
  await expect(panel).toHaveAccessibleName('Appearance');

  // A refusal of these sections shows its code and path, which are no words (V162-L3).
  const colour = panel.getByRole('textbox', { name: 'Fill colour', exact: true });
  await colour.fill('#00ff00');
  await colour.press('Enter');
  const coded = panel.getByTestId('appearance-error');
  await expect(coded).toHaveText(/^editor\.symbol-cycle/u);
  const code = await coded.textContent();

  // The open picker is drawn again, and stays open.
  await page.getByTestId('fill-colour-picker').click();
  const picker = page.getByTestId('fill-colour-picker-dialog');
  await expect(picker).toHaveAccessibleName('Colour picker: Fill colour');
  await expect(picker).toContainText('Palette');
  await setWords(page, { locale: 'ko' });
  await expect(picker).toHaveAccessibleName('색상 선택기: 채우기 색상');
  await expect(picker).toContainText('팔레트');
  await expect(panel).toHaveAccessibleName('모양');
  await expect(panel.locator('legend').first()).toHaveText('채우기');
  await expect(styles).toHaveAccessibleName('로컬 스타일');
  await expect(refusal).toHaveText(/^컴포넌트.*[가-힣]/u);
  await expect(coded).toHaveText(code!);

  // So is an open list of styles; the name of a style is the document's.
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await page.getByTestId('fill-bind').click();
  const menu = page.getByTestId('fill-menu');
  await expect(menu).toHaveAccessibleName('채우기 스타일');
  await expect(menu).toContainText('스타일 만들기');
  await setWords(page, { locale: 'en' });
  await expect(menu).toHaveAccessibleName('Fill style');
  await expect(menu).toContainText('Create style');
  await expect(menu.getByTestId('fill-option-1')).toContainText('1');
  await expect(refusal).toHaveText('A component cannot contain itself.');
});

test('V162-L2 the property panel, Export and Import follow the language', async ({ page }) => {
  await page.goto('about:blank');
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: script });
  await page.evaluate(() => {
    const scope = window as unknown as Scope;
    scope.selectShape();
    scope.showProperties();
  });
  const panel = page.getByTestId('property-panel');
  const sides = panel.getByRole('textbox', { name: 'Sides', exact: true });
  const width = panel.getByRole('textbox', { name: 'W', exact: true });
  const exporter = page.getByTestId('export-panel');
  const REFUSED = 'A component cannot contain itself.';
  const legends = panel.locator('legend');
  await expect(legends.filter({ hasText: /^Transform$/u })).toHaveCount(1);
  // A refusal in the panel, in Align and in the shape's section, and an import that fails.
  await width.fill('55');
  await width.press('Enter');
  await panel.getByTestId('align-left').click();
  await sides.fill('7');
  await sides.press('Enter');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('import-button').click();
  await (
    await chooser
  ).setFiles({ name: '1.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<') });
  const refusals = panel.getByText(REFUSED);
  await expect(refusals).toHaveCount(3);
  await exporter.getByLabel('Export format').selectOption('svg');
  await exporter.getByTestId('export-button').click();
  const said = exporter.getByRole('status');
  await expect(said).toHaveText('Export failed: 1');
  const imported = page.getByTestId('import-message').first();
  await expect(imported).toHaveText('Import failed: editor.invalid-svg');

  await setWords(page, { locale: 'ko' });
  await expect(imported).toHaveText(/^[가-힣].*: editor\.invalid-svg$/u);
  await expect(legends.filter({ hasText: /^변형$/u })).toHaveCount(1);
  await expect(panel).toHaveAccessibleName('속성');
  await expect(refusals).toHaveCount(0);
  await expect(panel.getByText(/^컴포넌트.*\.$/u)).toHaveCount(3);
  await expect(said).toHaveText('내보내기 실패: 1');
  await setWords(page, { locale: 'en' });
  await expect(refusals).toHaveCount(3);
  await expect(said).toHaveText('Export failed: 1');

  // Nothing to export, an export without its blur, and a path with nothing to simplify.
  const note = panel.getByTestId('path-note');
  await page.evaluate(() => {
    const scope = window as unknown as Scope;
    scope.answer = { ok: true, ids: [] };
    scope.svg = null;
  });
  await panel.getByTestId('path-simplify').click();
  await expect(note).toHaveText('No points to remove at this zoom');
  await exporter.getByTestId('export-button').click();
  await expect(said).toHaveText('Nothing to export');
  await setWords(page, { locale: 'ko' });
  await expect(note).toHaveText('이 확대 비율에서는 제거할 점이 없습니다');
  await expect(said).toHaveText('내보낼 내용이 없습니다');
  await page.evaluate(() => ((window as unknown as Scope).svg = '<svg/>'));
  await exporter.getByTestId('export-button').click();
  await expect(said).toHaveText(/^SVG에는 배경 흐림이 포함되지 않습니다/u);
  await setWords(page, { locale: 'en' });
  await expect(said).not.toHaveText(/[가-힣]/u);
});

test('V162-L2 the list of fonts and the find panel follow the language', async ({ page }) => {
  await page.goto('about:blank');
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: script });
  await page.evaluate(() => (window as unknown as Scope).setText());
  await page.getByRole('button', { name: 'Edit text style 1' }).click();
  await page.getByRole('button', { name: 'Show fonts' }).click();
  const fonts = page.getByTestId('font-list');
  const used = fonts.getByRole('group').first();
  await expect(fonts.getByRole('listbox')).toHaveAccessibleName('Fonts');
  await expect(used).toHaveAccessibleName('In this document');
  await setWords(page, { locale: 'ko' });
  await expect(fonts.getByRole('listbox')).toHaveAccessibleName('글꼴 목록');
  await expect(used).toHaveAccessibleName('이 문서에서 사용');
  await expect(used).toContainText('Arial');
  await expect(used.locator('[data-family="No such font"]')).toContainText('사용할 수 없음');
  // The highlighted row stays when the words change, since a row is not known by them.
  await page.keyboard.press('ArrowDown');
  const active = fonts.locator('[data-active]');
  const index = await active.getAttribute('data-index');
  await setWords(page, { locale: 'en' });
  await expect(fonts).toContainText('All fonts');
  await expect(active).toHaveAttribute('data-index', index!);
  // Part of a listed name offers itself too.
  await page.keyboard.type('Aria');
  await expect(fonts.getByTestId('font-use')).toHaveText('Use "Aria"');
  await setWords(page, { locale: 'ko' });
  await expect(fonts.getByTestId('font-use')).toHaveText('“Aria” 사용');
  await page.keyboard.press('Escape');

  await page.evaluate(() => (window as unknown as Scope).openFind());
  const status = page.getByTestId('find-status');
  await expect(page.getByTestId('find-replace')).toHaveAccessibleName('찾기 및 바꾸기');
  await page.getByTestId('find-text').fill('ab');
  await expect(status).toHaveText('일치 항목 2개');
  await page.getByTestId('find-next').click();
  await expect(status).toHaveText('2개 중 1번째');
  await page.getByTestId('find-replacement').fill('c');
  await page.getByTestId('find-replace-all').click();
  // What a replacement said is written again in the other language.
  await expect(status).toHaveText('2개를 바꿨습니다');
  await setWords(page, { locale: 'en' });
  await expect(status).toHaveText('Replaced 2 matches');
  await expect(page.getByTestId('find-text')).toHaveAttribute('placeholder', 'Find');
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
      await expect(page.getByTestId('layers')).toHaveAttribute(
        'aria-label',
        lang === '' ? 'layers' : '레이어',
      );
      if (layout === 'studio') {
        await expect(page.locator('.vs-studio')).toHaveAttribute('lang', lang === '' ? 'en' : 'ko');
      }
    }
  });
}
