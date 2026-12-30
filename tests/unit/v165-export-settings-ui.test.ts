import { ExportPanel, KO_MESSAGES } from '@vector-studio/ui';
import { describe, expect, it } from 'vitest';
import type { Editor, ExportSetting } from '../../packages/editor-core/src/index.js';
import {
  isExportSuffix,
  newExportSetting,
  pageHasSettings,
  PANEL_MAX_EXPORT_SETTINGS,
  settingButtonLabel,
  settingDownloadName,
  settingFiles,
  settingLayers,
  settingScales,
  sharedSettings,
} from '../../packages/ui/src/export-model.js';
import { MAX_EXPORT_SETTINGS, validateExportSettings } from '../../packages/model/src/index.js';
import { box, documentWith } from '../support/v129-documents.js';
import { editorOn } from '../support/v122-nested.js';
import { ok } from '../support/v62-panel-cases.js';
import { markupOf, sectionsOf } from '../support/v146-panel.js';

// V-165 contract (docs/plans/viz-v165-export-settings-contract.md), V165-A05 and the rendered half of
// A06: the files of an export by rows, and the Export section. tests/v165-export-settings has the
// presses, the commands they send and the downloads.

const PNG: ExportSetting = { format: 'png' };
const PNG2: ExportSetting = { format: 'png', scale: 2, suffix: '@2x' };
const SVG: ExportSetting = { format: 'svg' };

const layer = (name: string, ...settings: ExportSetting[]) => ({ id: name, name, settings });
const names = (...layers: ReturnType<typeof layer>[]) =>
  settingFiles(layers).map(({ name }) => name);

describe('V165-A05 the files', () => {
  it.each<readonly [string, ReturnType<typeof layer>[], string[], string]>([
    ['one row', [layer('Icon', PNG)], ['Icon.png'], 'Icon.png'],
    [
      'three rows',
      [layer('Icon', PNG, PNG2, SVG)],
      ['Icon.png', 'Icon@2x.png', 'Icon.svg'],
      'Icon.zip',
    ],
    ['two layers', [layer('A', PNG), layer('B', PNG)], ['A.png', 'B.png'], 'export.zip'],
    [
      'equal rows',
      [layer('Icon', PNG2, PNG2, PNG2)],
      ['Icon@2x.png', 'Icon 2@2x.png', 'Icon 3@2x.png'],
      'Icon.zip',
    ],
    [
      'names that differ in case',
      [layer('a', PNG), layer('A', PNG)],
      ['a.png', 'A 2.png'],
      'export.zip',
    ],
    [
      'names in two Unicode forms',
      [layer('\u00E9', PNG), layer('e\u0301', PNG)],
      ['\u00E9.png', 'e\u0301 2.png'],
      'export.zip',
    ],
    ['no scale by itself', [layer('A', { format: 'png', scale: 3 })], ['A.png'], 'A.png'],
    ['JPEG', [layer('A', { format: 'jpg' })], ['A.jpg'], 'A.jpg'],
    ['a suffix with / and :', [layer('A', { ...PNG, suffix: '/x:y' })], ['A_x_y.png'], 'A_x_y.png'],
    [
      'a suffix that ends in a space',
      [layer('A', { ...PNG, suffix: '-b ' })],
      ['A-b .png'],
      'A-b .png',
    ],
    ['an empty name', [layer('', PNG2)], ['export@2x.png'], 'export@2x.png'],
    ['a name that ends in a space', [layer('A ', PNG2)], ['A@2x.png'], 'A@2x.png'],
    [
      'two layers of one name',
      [
        { ...layer('A', PNG), id: '1' },
        { ...layer('A', PNG), id: '2' },
      ],
      ['A.png', 'A 2.png'],
      'export.zip',
    ],
  ])('%s', (_, layers, wanted, download) => {
    const files = settingFiles(layers);
    expect(files.map(({ name }) => name)).toEqual(wanted);
    expect(settingDownloadName(files)).toBe(download);
  });

  it('cuts the name for the suffix and the counter, not through a pair', () => {
    const long = 'n'.repeat(100);
    expect(names(layer(long, PNG2, PNG2))).toEqual([
      `${'n'.repeat(97)}@2x.png`,
      `${'n'.repeat(95)} 2@2x.png`,
    ]);
    expect(names(layer(`${'n'.repeat(96)}😀`, PNG2))).toEqual([`${'n'.repeat(96)}@2x.png`]);
  });

  it('keeps the format and the scale of each row, 1 without one', () => {
    expect(settingFiles([layer('A', PNG, { format: 'svg', scale: 3 })])).toEqual([
      { id: 'A', layer: 'A', format: 'png', scale: 1, name: 'A.png' },
      { id: 'A', layer: 'A', format: 'svg', scale: 3, name: 'A.svg' },
    ]);
  });

  it('names no file twice when a counter meets a suffix', () => {
    const files = names(layer('A', { ...PNG, suffix: ' 2' }, PNG, PNG));
    expect(files).toEqual(['A 2.png', 'A.png', 'A 3.png']);
  });

  it('is of the selected layers that show and have rows, in paint order (X2)', () => {
    const rows = { exportSettings: [PNG] };
    const document = documentWith({
      top: { ...box(0, 0, 9, 9), ...rows },
      bare: box(0, 0, 9, 9),
      hidden: { ...box(0, 0, 9, 9), ...rows, visible: false },
      closed: {
        ...{ type: 'frame', ...box(0, 0, 50, 50), ...rows, visible: false },
        children: { within: { ...box(0, 0, 9, 9), ...rows } },
      },
      open: {
        ...{ type: 'frame', ...box(0, 0, 50, 50), ...rows },
        children: { inner: { ...box(0, 0, 9, 9), ...rows } },
      },
    });
    const page = document.pages[0]!.id;
    const all = ['inner', 'open', 'within', 'closed', 'hidden', 'bare', 'top', 'gone'];
    expect(settingLayers(document, page, all)).toEqual(['top', 'open', 'inner']);
    expect(settingLayers(document, page, ['open'])).toEqual(['open']);
    expect(settingLayers(document, page, ['bare'])).toEqual([]);
    expect(settingLayers(document, 'other', all)).toEqual([]);
  });
});

describe('V165-A09 the page', () => {
  const rows = { exportSettings: [PNG] };
  const document = documentWith({
    top: { ...box(0, 0, 9, 9), ...rows },
    hidden: { ...box(0, 0, 9, 9), ...rows, visible: false },
    closed: {
      ...{ type: 'frame', ...box(0, 0, 50, 50), visible: false },
      children: { within: { ...box(0, 0, 9, 9), ...rows } },
    },
    open: {
      ...{ type: 'frame', ...box(0, 0, 50, 50) },
      children: { inner: { ...box(0, 0, 9, 9), ...rows } },
    },
    card: {
      ...{ type: 'symbol', ...box(0, 0, 50, 50) },
      children: { part: { ...box(0, 0, 9, 9), ...rows } },
    },
  });
  const page = document.pages[0]!;
  /** The document with `children` as its page, beside another page that has the rest. */
  const showing = (...children: string[]) => ({
    ...document,
    pages: [
      { ...page, id: 'shown', children },
      { ...page, children: page.children.filter((id) => !children.includes(id)) },
    ],
  });

  it('is of every layer that shows and has rows, at any depth, and of no other page', () => {
    expect(settingLayers(document, page.id)).toEqual(['top', 'inner', 'part']);
    expect(settingLayers(showing('open'), 'shown')).toEqual(['inner']);
    expect(settingLayers(showing(), 'shown')).toEqual([]);
  });

  it('tells a page without rows from one whose rows are hidden (P6, X5)', () => {
    for (const id of ['top', 'hidden', 'closed', 'open', 'card']) {
      expect(pageHasSettings(showing(id), 'shown'), id).toBe(true);
    }
    expect(settingLayers(showing('hidden', 'closed'), 'shown')).toEqual([]);
    expect(pageHasSettings(showing(), 'shown')).toBe(false);
    expect(pageHasSettings(document, 'gone')).toBe(false);
    const bare = documentWith({ bare: box(0, 0, 9, 9) });
    expect(pageHasSettings(bare, bare.pages[0]!.id)).toBe(false);
  });

  it('names the ZIP file after the page, and one file by itself (X4)', () => {
    const files = settingFiles([layer('Icon', PNG, SVG)]);
    expect(settingDownloadName(files, 'Home / 1')).toBe('Home _ 1.zip');
    expect(settingDownloadName(files, '')).toBe('export.zip');
    expect(settingDownloadName(files.slice(0, 1), 'Home')).toBe('Icon.png');
  });
});

describe('V165-A06 the rules of the rows', () => {
  it.each<readonly [string, ExportSetting[], ExportSetting]>([
    ['none', [], PNG],
    ['1x', [PNG], PNG2],
    ['1x and 2x', [PNG, PNG2], { format: 'png', scale: 3, suffix: '@3x' }],
    ['2x alone', [PNG2], PNG],
    ['1x of another format', [{ format: 'jpg' }], PNG],
    ['all four', [1, 2, 3, 4].map((scale) => ({ format: 'png' as const, scale })), PNG],
  ])('a new row beside %s', (_, rows, wanted) => {
    expect(newExportSetting(rows)).toEqual(wanted);
  });

  it('takes the suffixes that the model takes', () => {
    const texts = ['', '@2x', ' ', '/:', '한글', '😀', 'x'.repeat(64), '😀'.repeat(32)];
    const refused = [
      'x'.repeat(65),
      'a\u0007',
      '\u001F',
      '\u007F',
      '\uD83D',
      'a\uDE00',
      '\uDE00\uD83D',
    ];
    for (const suffix of [...texts, ...refused]) {
      expect(isExportSuffix(suffix), JSON.stringify(suffix)).toBe(texts.includes(suffix));
      expect(validateExportSettings([{ format: 'png', suffix }]).ok).toBe(texts.includes(suffix));
    }
    expect(PANEL_MAX_EXPORT_SETTINGS).toBe(MAX_EXPORT_SETTINGS);
  });

  it('offers a stored scale beside the five', () => {
    expect(settingScales(2)).toEqual([0.5, 1, 2, 3, 4]);
    expect(settingScales(1.5)).toEqual([0.5, 1, 1.5, 2, 3, 4]);
  });

  it('shares equal lists, and none when they differ', () => {
    const row = (...rows: ExportSetting[]) => ({ ...box(0, 0, 9, 9), exportSettings: rows });
    const { nodes } = documentWith({
      a: row(PNG, PNG2),
      b: row({ ...PNG }, { ...PNG2 }),
      c: row(PNG),
      d: row(PNG, { ...PNG2, suffix: '-2' }),
      e: row(PNG, { ...PNG2, scale: 3 }),
      f: row(PNG, { ...PNG2, format: 'jpg' }),
      none: box(0, 0, 9, 9),
    });
    expect(sharedSettings(nodes, ['a', 'b'])).toBe(nodes.a!.exportSettings);
    for (const other of ['c', 'd', 'e', 'f', 'none']) {
      expect(sharedSettings(nodes, ['a', other]), other).toBeNull();
      expect(sharedSettings(nodes, [other, 'a']), other).toBeNull();
    }
    expect(sharedSettings(nodes, ['none'])).toEqual([]);
    expect(sharedSettings(nodes, [])).toEqual([]);
  });

  it('names one file by its layer and several by their number', () => {
    expect(settingButtonLabel(settingFiles([layer('A', PNG2)]))).toBe('Export A');
    expect(settingButtonLabel(settingFiles([layer('A', PNG, SVG)]))).toBe('Export 2 files');
    expect(settingButtonLabel(settingFiles([layer('A', PNG, SVG)]), KO_MESSAGES)).toBe(
      '파일 2개 내보내기',
    );
  });
});

describe('V165-A06 the section', () => {
  const rect = (more: object = {}) => ({ ...box(0, 0, 9, 9), ...more });
  const on = (...ids: string[]): Editor => {
    const editor = editorOn(
      documentWith({
        bare: rect(),
        other: rect(),
        rows: rect({ name: 'Icon', exportSettings: [PNG, { ...PNG2, scale: 1.5 }, SVG] }),
        one: rect({ name: 'One', exportSettings: [PNG2] }),
        hidden: rect({ name: 'Hidden', exportSettings: [PNG, SVG], visible: false }),
        full: rect({ exportSettings: Array<ExportSetting>(16).fill(PNG) }),
      }),
    );
    ok(editor, { type: 'setSelection', ids });
    return editor;
  };
  const html = (editor: Editor) => markupOf(editor, ExportPanel);
  const controls = (...ids: string[]) => sectionsOf(html(on(...ids)))[0]!.controls;
  const title = (...ids: string[]) =>
    / title="([^"]*)"/u.exec(
      /<button[^>]*data-testid="export-button"[^>]*>/u.exec(html(on(...ids)))![0],
    )?.[1];
  const QUICK = ['combobox "Export format" = "png"', 'combobox "Export scale" = "1"'];
  const ADD = 'button "Add export setting" #export-add';

  it('without rows is the quick export and the add button (P1)', () => {
    expect(controls('bare')).toEqual([...QUICK, ADD, expect.stringContaining('#export-button')]);
    expect(controls('bare', 'other')).toEqual([
      ...[...QUICK, ADD],
      expect.stringContaining('#export-separate'),
      'button "Export 2 layers" #export-button',
    ]);
    expect(controls()).toEqual([
      ...QUICK,
      expect.stringContaining('#export-button'),
      'button "Export all saved settings" #export-saved',
    ]);
    const empty = editorOn(documentWith({}));
    expect(sectionsOf(html(empty))[0]!.controls.at(-1)).toMatch(/#export-saved disabled$/u);
  });

  it('with rows shows them in place of the choices (P3, P6)', () => {
    const row = (n: number, scale: string, suffix: string, format: string, off = '') => [
      `combobox "Export scale, row ${n}"${off} = "${scale}"`,
      `textbox "Export suffix, row ${n}" = "${suffix}"`,
      `combobox "Export format, row ${n}" = "${format}"`,
      `button "Remove export setting, row ${n}" #export-setting-${n - 1}-remove`,
    ];
    expect(controls('rows')).toEqual([
      ...row(1, '1', '', 'png'),
      ...row(2, '1.5', '@2x', 'png'),
      ...row(3, '1', '', 'svg', ' disabled'),
      ADD,
      'button "Export 3 files" #export-button',
    ]);
    expect(html(on('rows')).match(/<option value="1.5"[^>]*>1.5x</gu)).toHaveLength(1);
    expect(title('rows')).toBe('Icon.zip');
    expect(controls('one').at(-1)).toBe('button "Export One" #export-button');
    expect(title('one')).toBe('One@2x.png');
  });

  it('with different lists says so (P5)', () => {
    for (const ids of [
      ['rows', 'one'],
      ['bare', 'rows', 'one'],
      ['hidden', 'rows', 'one'],
    ]) {
      expect(controls(...ids), ids.join()).toEqual([ADD, 'button "Export 4 files" #export-button']);
      expect(title(...ids)).toBe('export.zip');
      expect(html(on(...ids))).toContain('Mixed export settings. Adding one replaces them.');
    }
    expect(controls('bare', 'one').at(-1)).toBe('button "Export One" #export-button');
    expect(title('bare', 'one')).toBe('One@2x.png');
  });

  it('is disabled where it has nothing to write, and full at 16 rows', () => {
    expect(controls('hidden').at(-1)).toBe('button "Export Hidden" #export-button disabled');
    expect(title('hidden')).toBeUndefined();
    expect(controls('full').at(-2)).toBe(`${ADD} disabled`);
  });
});
