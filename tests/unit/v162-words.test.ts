import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type CommandResult,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import type { NodeV8 } from '@vector-studio/model';
import type { TextMatch } from '@vector-studio/react';
import { booleanNotice, booleanSign } from '../../packages/ui/src/boolean-model.js';
import {
  commandEntries,
  searchCommands,
  type CommandEntry,
} from '../../packages/ui/src/command-search-model.js';
import {
  contextMenuItems,
  layerMenuItems,
  withSubmenus,
} from '../../packages/ui/src/context-menu-model.js';
import { refusalText as menuRefusal } from '../../packages/ui/src/context-menu.js';
import {
  actionTitle,
  copyAsNoticeText,
  imageNoticeText,
  toolTitle,
} from '../../packages/ui/src/editor-toolbar-model.js';
import { ZoomMenuItems } from '../../packages/ui/src/editor-toolbar.js';
import { Choice, TextField } from '../../packages/ui/src/fields.js';
import { countText, endText, matchMarks, replacedText } from '../../packages/ui/src/find-model.js';
import {
  AppearancePanel,
  CanvasContextMenu,
  ColourPicker,
  CommandSearch,
  ComponentList,
  EN_MESSAGES,
  EditorProvider,
  EditorToolbar,
  ExportPanel,
  ImportPanel,
  FindReplace,
  KO_MESSAGES,
  LOCALES,
  LayerTree,
  PageList,
  PropertyPanel,
  ShortcutList,
  StylesPanel,
  ToolbarPrimaryRow,
  ToolbarSecondaryRow,
  UiLocaleProvider,
  ZoomMenu,
  formatMessage,
  getInstanceFocus,
  importMessages,
  setInstanceFocus,
  useMessages,
  type LayerTreeProps,
  type MessageKey,
  type Messages,
  type Translate,
  type UiLocaleProviderProps,
} from '../../packages/ui/src/index.js';
import {
  createLayerRowCache,
  layerRows,
  layerTypeName,
} from '../../packages/ui/src/layer-model.js';
import { refusalText } from '../../packages/ui/src/property-model.js';
import { instanceLayers } from '../../packages/ui/src/variant-model.js';
import {
  batchButtonLabel,
  exportButtonLabel,
  exportErrorText,
  separateLabel,
} from '../../packages/ui/src/export-model.js';
import { EffectAddButtons, EffectRowFields } from '../../packages/ui/src/effect-fields.js';
import { effectRows } from '../../packages/ui/src/effects-model.js';
import { GridAddButtons, GridRowFields } from '../../packages/ui/src/layout-grid-fields.js';
import { propertyValueCommand } from '../../packages/ui/src/component-property-model.js';
import { PickerHost } from '../../packages/ui/src/picker-host.js';
import { SelectionColours } from '../../packages/ui/src/selection-colours.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { LetterSpacingField, LineHeightField } from '../../packages/ui/src/spacing-field.js';
import {
  effectStyleActions,
  effectsText,
  gridsText,
  plainText,
  tablesOfDocument,
  typographyText,
} from '../../packages/ui/src/styles-model.js';
import { PANEL_CASES, shown } from '../support/v62-panel-cases.js';
import { autoLayout, ok } from '../support/v78-layout-documents.js';
import { editorOn } from '../support/v122-nested.js';
import { base } from '../support/v122-properties.js';
import {
  bool,
  box,
  documentWith,
  fill,
  pathSpec,
  shadow,
  stroke,
  two,
} from '../support/v129-documents.js';
import { MARK, MARKED, heard, latinWords, placesOf, withDigits } from '../support/v162-words.js';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), section 2 and V162-A02: the
// words of `ui` in English and Korean.

/**
 * The files of `packages/ui/src` whose words are in the catalogue (V162-A02). A new or changed word in
 * one of them needs its key in messages-en.ts and messages-ko.ts. A unit adds the files it converts.
 */
const CONVERTED = [
  'align-model.ts',
  'align-section.tsx',
  'appearance-model.ts',
  'appearance-panel.tsx',
  'boolean-model.ts',
  'canvas-model.ts',
  'canvas-panel.tsx',
  'color-controls.tsx',
  'colour-lists.ts',
  'colour-picker.tsx',
  'command-search-model.ts',
  'command-search.tsx',
  'component-list.tsx',
  'component-model.ts',
  'component-properties.tsx',
  'component-property-model.ts',
  'context-menu-model.ts',
  'context-menu.tsx',
  'editor-toolbar-model.ts',
  'editor-toolbar.tsx',
  'effect-fields.tsx',
  'effects-model.ts',
  'export-model.ts',
  'export-panel.tsx',
  'fields.tsx',
  'fill-model.ts',
  'find-model.ts',
  'find-replace.tsx',
  'flip-model.ts',
  'font-access.ts',
  'font-field.tsx',
  'font-model.ts',
  'gradient-model.ts',
  'icons.tsx',
  'image-adjust.tsx',
  'image-choice.ts',
  'import-model.ts',
  'import-panel.tsx',
  'label-drag.tsx',
  'layer-command-model.ts',
  'layer-model.ts',
  'layers.tsx',
  'layout-grid-fields.tsx',
  'layout-grid-model.ts',
  'layout-model.ts',
  'locale.tsx',
  'mode-model.ts',
  'nested-layers.ts',
  'panels.tsx',
  'path-model.ts',
  'picker-host.tsx',
  'property-model.ts',
  'property-panel.tsx',
  'select-same-model.ts',
  'selection-colours.tsx',
  'shape-model.ts',
  'shape-section.tsx',
  'shortcut-list.tsx',
  'shortcut-model.ts',
  'spacing-field.tsx',
  'spacing-units.ts',
  'stroke-model.ts',
  'style-controls.tsx',
  'styles-model.ts',
  'styles-panel.tsx',
  'toolbar-model.ts',
  'toolbar.tsx',
  'variant-model.ts',
  'zip.ts',
];

/** What holds a word (V162-A02): L3's attributes, and the fields' and tables' names. */
const WORDED = new Set([
  ...['aria-label', 'aria-description', 'aria-valuetext', 'title', 'placeholder', 'alt'],
  ...['caption', 'names', 'label', 'heading', 'empty', 'legend', 'line', 'lines'],
]);

/** The bare words of a source file: JSX text and what is given to `WORDED`. */
function bareWords(file: string, source: string): string[] {
  const found: string[] = [];
  // A table may give a key of the catalogue as a name; on an element it would be shown as it stands.
  let keys = false;
  const report = (text: string) => {
    if (!keys || !Object.hasOwn(EN_MESSAGES, text)) found.push(...latinWords(text));
  };
  const texts = (node: ts.Node): void => {
    // The key of a message: `t('…')` and `messages['…']`; the values of its places are looked at.
    if (ts.isCallExpression(node) && node.expression.getText() === 't') {
      node.arguments.slice(1).forEach(texts);
    } else if (ts.isCallExpression(node) && node.expression.getText() === 'optionNames') {
      // It answers messages; its arguments are parts of their keys.
      return;
    } else if (ts.isElementAccessExpression(node)) texts(node.expression);
    else if (ts.isStringLiteralLike(node)) report(node.text);
    else if (ts.isTemplateExpression(node)) {
      report(node.head.text);
      for (const span of node.templateSpans) {
        texts(span.expression);
        report(span.literal.text);
      }
      // A compared word is not shown.
    } else if (ts.isBinaryExpression(node) && /^[!=]==?$/u.test(node.operatorToken.getText())) {
      return;
    } else ts.forEachChild(node, texts);
  };
  /** The texts a child `{…}` can show; elements in it are visited by themselves. */
  const shown = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) report(node.text);
    else if (ts.isTemplateExpression(node)) {
      report(node.head.text);
      for (const span of node.templateSpans) {
        shown(span.expression);
        report(span.literal.text);
      }
    } else if (ts.isConditionalExpression(node)) {
      shown(node.whenTrue);
      shown(node.whenFalse);
    } else if (ts.isBinaryExpression(node)) {
      if (/^(?:\?\?|\|\||\+)$/u.test(node.operatorToken.getText())) shown(node.left);
      if (/^(?:\?\?|\|\||&&|\+)$/u.test(node.operatorToken.getText())) shown(node.right);
    } else if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node)
    ) {
      shown(node.expression);
    } else if (ts.isCallExpression(node) && node.expression.getText() === 't') texts(node);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) report(node.text);
    if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent) && node.expression) {
      shown(node.expression);
    }
    if (ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) {
      const name = ts.isStringLiteral(node.name) ? node.name.text : node.name.getText();
      keys = ts.isPropertyAssignment(node);
      if (WORDED.has(name) && node.initializer !== undefined) texts(node.initializer);
      keys = false;
    }
    ts.forEachChild(node, visit);
  };
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind));
  return found;
}

describe('V162-A02 (1) no bare word in a converted file', () => {
  const UI = path.resolve(import.meta.dirname, '../../packages/ui/src');

  it.each(CONVERTED)('%s', (file) => {
    expect(bareWords(file, readFileSync(path.join(UI, file), 'utf8'))).toEqual([]);
  });

  it('finds each form of one', () => {
    const cases = [
      ['<b>Fill</b>', ['Fill']],
      ["<b>{'Fill'}</b>", ['Fill']],
      ['<b title="Zoom in" />', ['Zoom', 'in']],
      ["<b aria-label={a === 'fill' ? 'Fill' : `Stroke ${n}`} />", ['Fill', 'Stroke']],
      ["<b>{a ? 'Fill' : 'Stroke'}</b>", ['Fill', 'Stroke']],
      ["<b>{t('tool.select', { unit: 'percent' })}</b>", ['percent']],
      ["<b>{a === 'fill' && (b ?? 'none')}</b>", ['none']],
      ['<b>{`Zoom ${n}`}</b>', ['Zoom']],
      ['<b title="tool.select">{\'tool.select\'}</b>', ['tool', 'select', 'tool', 'select']],
      ["f({ label: 'tool.select' })", []],
      ["<b names={{ a: 'Left' }} />", ['Left']],
      ["f({ label: 'Left' })", ['Left']],
      ["f({ line: (words) => words['export.nothing'] ?? 'Nothing' })", ['Nothing']],
      ["<b names={optionNames(messages, 'stroke.cap', CAPS)} label={f('cap')} />", ['cap']],
      ["<b title={t(`tool.${id}`, { unit: 'percent' })} />", ['percent']],
      ["<b title={t('tool.select')} data-testid=\"abc\">{t('tool.select')} px</b>", []],
    ] as const;
    for (const [source, words] of cases) expect(bareWords('a.tsx', source), source).toEqual(words);
  });
});

const inWords = (messages: Partial<Messages> | undefined, children: ReactNode) =>
  createElement(UiLocaleProvider, messages === undefined ? {} : { messages }, children);

const drawn = (editor: Editor, element: ReactNode, messages?: Partial<Messages>) =>
  renderToString(createElement(EditorProvider, { editor }, inWords(messages, element)));

/** A colour in hex, which is the same in every language. */
const HEX = /#[0-9a-f]{6}\b/gu;
/** That, and a file name's end and default, which stay the same in every language. */
const FILE = /#[0-9a-f]{6}\b|\b(?:export)?\.(?:png|zip)\b/gu;

/** What no language may change in `html`: the elements with their test IDs, values and styles. */
const structure = (html: string) =>
  [...html.matchAll(/<[a-z][^>]*>/gu)].map(([tag]) =>
    tag.replace(
      / (?:aria-label|aria-description|aria-valuetext|title|placeholder|alt|label)="[^"]*"/gu,
      '',
    ),
  );

describe('V162-A02 (2) nothing bare on the screen', () => {
  /** The components whose files are all converted. A unit adds a component with its last file. */
  const PARTS: readonly (readonly [string, ComponentType])[] = [
    ['the toolbar', EditorToolbar],
    ['row 1', ToolbarPrimaryRow],
    ['row 2', ToolbarSecondaryRow],
    ['the zoom button', ZoomMenu],
    ['the zoom menu', () => createElement(ZoomMenuItems, { view: true, onPick: () => undefined })],
    ['the layer list', LayerListWithAll],
    ['the page list', PageList],
    ['the component list', ComponentList],
    ['the shortcut list', ShortcutList as ComponentType],
    ['the command search', () => createElement(CommandSearch, { onRun: () => undefined })],
    ['the find panel', () => createElement(FindReplace, { onClose: () => undefined })],
    ['the canvas menu', () => createElement(CanvasContextMenu, { at: PRESS, onClose: () => {} })],
  ];
  const selections = [['button'], ['chips'], ['chipL'], ['one'], ['label'], ['button', 'star'], []];

  function LayerListWithAll() {
    return createElement(LayerTree as ComponentType<LayerTreeProps>, {
      search: true,
      rowMenu: true,
    });
  }
  const PRESS = { left: 0, top: 0, point: { x: 0, y: 0 } };

  it.each(PARTS)('in %s', (_, component) => {
    const editor = editorOn(withDigits(base()));
    for (const tool of ['select', 'polygon'] as const) {
      ok(editor, { type: 'setTool', tool });
      for (const ids of selections) {
        ok(editor, { type: 'setSelection', ids });
        const words = heard(drawn(editor, createElement(component), MARKED));
        expect(
          words.filter((word) => latinWords(word).length > 0),
          ids.join(),
        ).toEqual([]);
        expect(words.some((word) => word.includes(MARK))).toBe(true);
      }
    }
  });

  /** Layers for every item of the menus and every mark of a row. */
  const layered = () =>
    editorOn(
      withDigits(
        documentWith({
          union: two(),
          empty: bool({ gone: { visible: false } }, box(0, 100, 10, 10)),
          rect1: { ...box(300, 0, 40, 40), fills: [fill(1)], stroke: stroke(3), locked: true },
          rect2: { ...box(320, 0, 40, 40), fills: [fill(1)], stroke: stroke(3), visible: false },
          path: pathSpec(box(400, 0, 40, 40)),
          frame: { type: 'frame', ...box(0, 400, 50, 50), children: { c: {} } },
          auto: {
            type: 'frame',
            ...box(0, 500, 50, 50),
            autoLayout: autoLayout(),
            children: {},
          },
        }),
      ),
    );

  it('in the shortcut list and the command search', () => {
    const editor = editorOn(withDigits(base()));
    const keymap = [
      ...editor.query({ type: 'keymap' }),
      { chord: 'F6', action: 'nudge', args: { dx: 3, dy: 0 } },
      { chord: 'F8', action: '8' },
      { chord: 'F9', action: 'setTool', args: { tool: '9' } },
    ];
    const snapshot = { ...editor.getSnapshot(), keymap };
    const listIn = (messages: Messages) => shortcutGroups(keymap, true, true, messages);
    const searchIn = (messages: Messages) =>
      commandEntries(snapshot, true, true, [], true, messages);
    const listed = (messages: Messages) =>
      listIn(messages).flatMap(({ title, rows }) => [title, ...rows.map(({ label }) => label)]);
    const searched = (messages: Messages) =>
      searchIn(messages).flatMap(({ label, group }) => [label, group]);
    // The actions without a name, which show their ID.
    const own = ['8', '9'];
    for (const word of [...listed(MARKED), ...searched(MARKED)]) {
      if (own.includes(word)) continue;
      expect(word).toContain(MARK);
      expect(latinWords(word)).toEqual([]);
    }
    const chords = listIn(MARKED).flatMap(({ rows }) => rows.flatMap((row) => row.chords));
    expect(chords.filter((chord) => chord.includes(MARK))).toHaveLength(1);
    // Each word is its key: every key of the two is read, and nothing else is shown.
    const KEYS = Object.fromEntries(
      Object.keys(EN_MESSAGES).map((key) => [key, key]),
    ) as unknown as Messages;
    const html = drawn(editor, createElement(CommandSearch, { onRun: () => undefined }), KEYS);
    const read = new Set([...listed(KEYS), ...searched(KEYS), ...heard(html), 'shortcut.digits']);
    const keys = Object.keys(EN_MESSAGES).filter((key) =>
      /^(?:shortcuts?|command|align|text)\./u.test(key),
    );
    // Said only when nothing matches, which the browser test looks at.
    expect(keys.filter((key) => !read.has(key))).toEqual(['command.none']);
    expect(
      [...listed(KEYS), ...searched(KEYS)].filter(
        (word) => !own.includes(word) && !Object.hasOwn(EN_MESSAGES, word),
      ),
    ).toEqual([]);

    // The same rows and entries in both languages, and no two alike in Korean.
    const shape = (messages: Messages) =>
      listIn(messages).map(({ rows }) => rows.map((row) => row.chords.length));
    expect(shape(KO_MESSAGES)).toEqual(shape(EN_MESSAGES));
    const state = ({ id, shortcut, disabled }: CommandEntry) => [id, shortcut, disabled].join();
    expect(searchIn(KO_MESSAGES).map(state)).toEqual(searchIn(EN_MESSAGES).map(state));
    for (const { title, rows } of listIn(KO_MESSAGES)) {
      expect(new Set(rows.map(({ label }) => label)).size, title).toBe(rows.length);
    }
    const labels = searchIn(KO_MESSAGES).map(({ label }) => label);
    expect(labels.filter((label, at) => labels.indexOf(label) !== at)).toEqual([]);
  });

  it('two names a host writes alike stay two rows', () => {
    const messages = { ...EN_MESSAGES, 'menu.copy': 'Take', 'menu.cut': 'Take' };
    const groups = shortcutGroups(editorOn(base()).query({ type: 'keymap' }), true, true, messages);
    const rows = groups.flatMap((group) => group.rows).filter(({ label }) => label === 'Take');
    expect(rows.map(({ chords }) => chords)).toEqual([['Ctrl+C'], ['Ctrl+X']]);
  });

  it('in the menus, for every selection of one or two layers', () => {
    // Each word is its key, so what a menu shows names the keys it reads.
    const KEYS = Object.fromEntries(
      Object.keys(EN_MESSAGES).map((key) => [key, key]),
    ) as unknown as Messages;
    const read = new Set<string>();
    for (const editor of [editorOn(withDigits(base())), layered()]) {
      const ids = Object.keys(editor.getSnapshot().document.nodes);
      const picks = [[], ...ids.map((id) => [id]), ...ids.slice(1).map((id, at) => [ids[at]!, id])];
      for (const pick of [...picks, 'path']) {
        const command: Command =
          typeof pick === 'string'
            ? { type: 'enterPathEdit', id: pick }
            : { type: 'setSelection', ids: pick };
        if (!editor.execute(command).ok) continue;
        const snapshot = editor.getSnapshot();
        const inWord = (messages: Messages) =>
          [
            contextMenuItems({ snapshot, point: PRESS.point }, messages),
            layerMenuItems(snapshot, () => undefined, messages),
          ].flatMap((menu) => [...menu.flat(), ...withSubmenus(menu, messages).flat()]);
        for (const { label, testId } of inWord(MARKED)) {
          expect(label, testId).toContain(MARK);
          expect(latinWords(label), testId).toEqual([]);
        }
        for (const { label } of inWord(KEYS)) read.add(label);
        // The items, their order and what they do are the same in every language.
        const state = ({ testId, shortcut, disabled }: ReturnType<typeof inWord>[number]) =>
          [testId, shortcut, disabled].join();
        expect(inWord(KO_MESSAGES).map(state)).toEqual(inWord(EN_MESSAGES).map(state));
      }
    }
    // Every label is a key, none a word of its own, and every word of the menus was read. The two
    // names of the menus themselves are in the components above.
    expect([...read].filter((label) => !Object.hasOwn(EN_MESSAGES, label))).toEqual([]);
    const words = Object.keys(EN_MESSAGES).filter((key) => key.startsWith('menu.'));
    expect(words.filter((key) => !read.has(key))).toEqual(['menu.canvas', 'menu.layer']);
  });

  it('in the rows of the layer list, and why a boolean draws nothing', () => {
    const editor = layered();
    expect(heard(drawn(editor, createElement(LayerTree), MARKED)).flatMap(latinWords)).toEqual([]);
    // Every kind, also those the fixture has no layer of.
    const kind = (type: string, more: object = {}) =>
      layerTypeName({ type, ...more } as unknown as NodeV8, MARKED);
    for (const type of ['rectangle', 'ellipse', 'line', 'path', 'text', 'frame', 'group']) {
      expect(kind(type), type).toBe(MARK);
    }
    for (const type of ['maskGroup', 'boolean', 'symbol', 'symbolSet', 'instance', 'custom']) {
      expect(kind(type), type).toBe(MARK);
    }
    expect(kind('custom', { customType: 'ext.star' })).toBe(MARK);
    expect(kind('path', { shape: { kind: 'polygon' } })).toBe(MARK);
    expect(kind('path', { shape: { kind: 'arc' } })).toBe(MARK);
    for (const state of ['empty', 'failed', 'too-large'] as const) {
      expect(booleanSign(state, MARKED)).toBe(MARK);
      expect(booleanSign(state, KO_MESSAGES)).toMatch(/[가-힣]/u);
    }
    // A kept row is made again when the language changes, and only then.
    const { document, activePage } = editor.getSnapshot();
    const cache = createLayerRowCache();
    const rows = (messages?: Messages) =>
      layerRows(document, activePage, new Set(), [], cache, messages);
    const english = rows();
    expect(rows(EN_MESSAGES)[0]).toBe(english[0]);
    const typeOf = (list: typeof english, id: string) =>
      list.find((row) => row.id === id)?.typeName;
    expect(typeOf(english, 'frame')).toBe('frame');
    expect(typeOf(rows(KO_MESSAGES), 'frame')).toBe('프레임');
    expect(typeOf(rows(KO_MESSAGES), 'union')).toBe('부울');
    expect(rows()).toEqual(english);
  });

  it('in the shared fields', () => {
    const none = () => false;
    const fields = createElement(
      'div',
      null,
      createElement(TextField, { label: '1', value: null, commit: none }),
      createElement(Choice, { label: '2', value: null, options: ['3'], onChange: none }),
      ...[10, null].map((size, key) =>
        createElement(LetterSpacingField, {
          ...{ key, label: '4', stored: 1.2, size, identity: '', commit: none },
        }),
      ),
      ...(['%', 'px'] as const).map((unit) =>
        createElement(LineHeightField, {
          ...{ key: unit, label: '5', stored: 1.2, unit, size: 10, identity: '', commit: none },
        }),
      ),
    );
    const editor = editorOn(withDigits(base()));
    expect(heard(drawn(editor, fields, MARKED)).flatMap(latinWords)).toEqual([]);
    // In English the words of before.
    const english = drawn(editor, fields);
    for (const part of [
      'placeholder="mixed"',
      '>mixed</option>',
      '>Line height</span>',
      'aria-label="4 unit: percent" title="Show in px"',
      'title="The text has several font sizes"',
    ]) {
      expect(english).toContain(part);
    }
  });

  it('in the appearance sections, for every selection of the panel', () => {
    let twoFills = '';
    for (const [name, make] of Object.entries(PANEL_CASES)) {
      const editor = make();
      for (const layout of ['aside', 'section'] as const) {
        const panel = createElement(AppearancePanel, { layout });
        const words = heard(drawn(editor, panel, MARKED));
        // A swatch is named by its colour in hex, which latinWords would read as words.
        const bare = words.filter((word) => latinWords(word.replace(HEX, '')).length > 0);
        expect(bare, `${name}, ${layout}`).toEqual([]);
        const korean = drawn(editor, panel, KO_MESSAGES);
        if (name === 'two fills' && layout === 'section') twoFills = korean;
        // The language changes no test ID, no value and no option's own value.
        expect(structure(korean), name).toEqual(structure(drawn(editor, panel)));
      }
    }
    expect(heard(twoFills)).toEqual(expect.arrayContaining(['채우기', '채우기 2', '혼합 모드']));
  });

  // V162-L3: font families and weights keep their names.
  const KEPT =
    /\bInter\b|\b(?:Thin|(?:Extra )?[Ll]ight|Regular|Medium|Semibold|(?:Extra )?[Bb]old|Black) [1-9]00\b/gu;

  /** Layers of the panel's rarer rows: modes, a mask, unseen effects, several paints. */
  const rare = () => {
    const size = box(0, 0, 9, 9);
    const blur = { kind: 'backgroundBlur', visible: true, radius: 3 };
    const variant = (id: string) => ({
      ...{ type: 'symbol', ...box(0, 0, 20, 20), variant: { 1: id } },
      children: { [`in${id}`]: size },
    });
    const document = documentWith({
      group: {
        ...{ type: 'group', ...box(200, 0, 40, 40), opacity: 0.5 },
        children: { inner: { ...size, effects: [shadow({ spread: 4 }), blur] } },
      },
      mask: {
        ...{ type: 'maskGroup', ...box(300, 0, 40, 40) },
        children: { shape: pathSpec({ ...size, effects: [shadow()] }), masked: size },
      },
      set: {
        ...{ type: 'symbolSet', ...box(0, 100, 50, 50) },
        children: { small: variant('2'), large: variant('3') },
      },
      card: {
        ...{ type: 'symbol', ...box(100, 100, 50, 50) },
        children: {
          many: { ...size, fills: [fill(1), fill(0)], stroke: stroke(1), moreStrokes: [stroke(2)] },
          nested: { type: 'instance', symbol: 'small', ...box(0, 20, 20, 20) },
        },
      },
      frame1: { type: 'frame', ...box(0, 300, 9, 9), children: {} },
      frame2: { type: 'frame', ...box(20, 300, 9, 9), children: {} },
      polygon: pathSpec({ ...box(0, 200, 9, 9), shape: { kind: 'polygon', sides: 5 } }),
      use: { type: 'instance', symbol: 'card', ...box(200, 100, 50, 50) },
    });
    const editor = editorOn(withDigits(document));
    ok(editor, { type: 'createVariable', name: '6', kind: 'number', value: 8 });
    const { mode } = editor.getSnapshot().document.variables!;
    ok(editor, { type: 'renameVariableMode', id: mode, name: '7' });
    ok(editor, { type: 'addVariableMode', name: '8' });
    ok(editor, { type: 'setNodeVariableMode', ids: ['frame2'], mode });
    return editor;
  };

  /** Editors on each selection the panel has a section for. */
  function* panelEditors(): Generator<readonly [string, Editor]> {
    for (const [name, make] of Object.entries(PANEL_CASES)) {
      const made = make();
      const { document, selection } = made.getSnapshot();
      const focus = getInstanceFocus(made);
      const editor = editorOn(withDigits(document));
      ok(editor, { type: 'setSelection', ids: selection });
      if (focus !== null) setInstanceFocus(editor, focus.instance, focus.layer);
      yield [name, editor];
    }
    const components = editorOn(withDigits(base()));
    // A value of a nested instance, which its own Reset clears.
    ok(components, propertyValueCommand('big', 'btn', 'b', false));
    for (const [name, editor] of [
      ['components', components],
      ['shapes', layered()],
      ['rare', rare()],
    ] as const) {
      const { nodes } = editor.getSnapshot().document;
      const ids = Object.keys(nodes);
      const picks = [
        ...[[], ...ids.map((id) => [id])],
        ...ids.slice(1).map((id, at) => [ids[at]!, id]),
      ];
      for (const pick of picks) {
        if (!editor.execute({ type: 'setSelection', ids: pick }).ok) continue;
        yield [`${name}: ${pick.join()}`, editor];
        if (pick.length !== 1 || nodes[pick[0]!]!.type !== 'instance') continue;
        for (const { id } of instanceLayers(editor.getSnapshot().document, pick[0]!)) {
          setInstanceFocus(editor, pick[0]!, id);
          yield [`${name}: ${pick[0]} at ${id}`, editor];
        }
      }
    }
  }

  it('in the property panel, Export, Import and the styles, for every selection', () => {
    // Each word is its key, so what is drawn names the keys it reads.
    const KEYS = Object.fromEntries(
      Object.keys(EN_MESSAGES).map((key) => [
        key,
        `${key} ${placesOf(EN_MESSAGES[key as MessageKey]).join(' ')}`,
      ]),
    ) as unknown as Messages;
    const read = new Set<string>();
    const look = (name: string, editor: Editor, element: ReactNode) => {
      const words = heard(drawn(editor, element, MARKED));
      const bare = words.filter(
        (word) => latinWords(word.replace(FILE, '').replace(KEPT, '')).length > 0,
      );
      expect(bare, name).toEqual([]);
      expect(structure(drawn(editor, element, KO_MESSAGES)), name).toEqual(
        structure(drawn(editor, element)),
      );
      for (const [key] of drawn(editor, element, KEYS).matchAll(/[a-zA-Z]+(?:\.[a-zA-Z]+)+/gu)) {
        read.add(key);
      }
    };
    for (const [name, editor] of panelEditors()) {
      for (const part of [PropertyPanel, ExportPanel, ImportPanel, StylesPanel]) {
        look(name, editor, createElement(part));
      }
    }
    // The fields of an effect style and a grid style, which the Styles panel opens on a press.
    const RED = { r: 1, g: 0, b: 0, a: 1 };
    const grids = [{ type: 'grid', visible: true, color: RED, size: 8 }] as const;
    const effects = [shadow({ spread: 0 })] as unknown as NodeV8['effects'];
    const of = { owner: { label: '1', testId: 'x' }, run: () => true };
    const holders = [{ id: '1', effects }];
    const node = { id: '1', layoutGrids: grids };
    for (const element of [
      createElement(EffectAddButtons, { ...of, nodes: holders, offered: ['dropShadow'] }),
      createElement(EffectRowFields, {
        ...{ ...of, nodes: holders, row: effectRows(holders)[0]!, offered: ['dropShadow'] },
      }),
      createElement(GridAddButtons, { ...of, node }),
      createElement(GridRowFields, { ...of, node, grid: grids[0], index: 0 }),
    ]) {
      look('a style', editorOn(base()), createElement(PickerHost, null, element));
    }

    // Every word of the panel is read, but for these.
    const elsewhere = [
      // Shown after a press; the next test and the browser test look at them, at the ZIP file's only the
      // source test above.
      ...['path.simplifyNote', 'export.artboards', 'export.nothing', 'export.failed'],
      ...['export.pdfTooLarge', 'export.imageTooLarge', 'export.zipTooLarge'],
      // A path of one point, and a flip of a layer whose type an extension draws.
      ...['path.points.one', 'transform.flipNote'],
    ];
    const NOTICES = /^(?:import\.(?!button)|export\.svgWithoutBlur|boolean\.(?:failed|tooLarge))/u;
    const PARTS =
      /^(?:panel|field|gaps|transform|fontSize|layer|mode|arc|line|constraint|boolean|path|autoLayout|placement|sizing|property|variant|instance|effects|layoutGrid|canvas|import|export)\./u;
    const unread = Object.keys(EN_MESSAGES).filter(
      (key) => PARTS.test(key) && !NOTICES.test(key) && !read.has(key),
    );
    expect(unread.sort()).toEqual(elsewhere.sort());
  }, 30_000);

  it('in what Export says', () => {
    const say = (messages: Messages) => [
      exportButtonLabel([], '1', messages),
      exportButtonLabel(['a'], '1', messages),
      exportButtonLabel(['a', 'b'], '1', messages),
      separateLabel([], messages),
      separateLabel(['a'], messages),
      batchButtonLabel([], 2, messages),
      batchButtonLabel(['a'], 2, messages),
      exportErrorText(new Error('1'), 'png', 2, undefined, messages),
      exportErrorText(new RangeError('no word of it is shown'), 'pdf', 2, '3', messages),
      exportErrorText(new RangeError('no word of it is shown'), 'jpg', 2, '3', messages),
    ];
    for (const line of say(MARKED)) {
      expect(line).toContain(MARK);
      expect(latinWords(line)).toEqual([]);
    }
    expect(say(KO_MESSAGES)).toEqual([
      '페이지 내보내기: 1',
      '내보내기: 1',
      '레이어 2개 내보내기',
      '아트보드마다 따로 내보내기',
      '레이어마다 따로 내보내기',
      '아트보드 2개 내보내기',
      '레이어 2개 내보내기',
      '내보내기 실패: 1',
      'PDF로 만들기에는 너무 큽니다: 3',
      '2x 배율에서는 이미지가 너무 큽니다: 3',
    ]);
  });

  /** The Text section of the panel. */
  const textSection = (editor: Editor, messages: Messages = EN_MESSAGES) => {
    const html = drawn(editor, createElement(PropertyPanel), messages);
    const start = html.indexOf(`<legend>${messages['textPanel.title']}</legend>`);
    expect(start).toBeGreaterThan(0);
    return html.slice(start, html.indexOf('</fieldset>', start));
  };

  it('in the Text section, for one text, several and one not yet made', () => {
    const RED = { r: 1, g: 0, b: 0, a: 1 };
    const run = { text: '123', family: 'Inter', size: 16, color: RED };
    const text = (target: Editor, more: object = {}, props: object = { align: 'left' }) => {
      const frame = { x: 0, y: 0, width: 60, height: 40 };
      const ids = ok(target, { type: 'createText', frame, runs: [{ ...run, ...more }] });
      ok(target, { type: 'setTextProps', id: ids[0]!, ...props } as unknown as Command);
      return ids;
    };
    const stop = (offset: number) => ({ offset, color: RED });
    const gradient = {
      ...{ kind: 'linear', stops: [stop(0), stop(1)], spread: 'pad' },
      transform: [1, 0, 0, 1, 0, 0],
    };
    const cases: Readonly<Record<string, () => Editor>> = {
      one: () => shown((target) => text(target)),
      'a link in a box of a fixed size': () =>
        shown((target) =>
          text(
            target,
            { link: 'https://1.2/', underline: true },
            { sizing: 'fixed', truncate: true, align: 'justify', lineHeightPx: 20 },
          ),
        ),
      'a gradient': () => shown((target) => text(target, { color: gradient })),
      several: () =>
        shown((target) => [
          ...text(target),
          ...text(target, { size: 20, case: 'upper', color: gradient }, { align: 'right' }),
        ]),
      'one not yet made': () => {
        const target = shown(() => []);
        ok(target, { type: 'setTool', tool: 'text' });
        const point = { x: 5, y: 5 };
        const modifiers = { shift: false, alt: false, ctrl: false, meta: false };
        for (const kind of ['pointerdown', 'pointerup'] as const) {
          target.execute({ type: 'input', event: { kind, point, modifiers } });
        }
        expect(target.getSnapshot().textEdit?.pending).not.toBeNull();
        return target;
      },
    };
    for (const [name, make] of Object.entries(cases)) {
      const editor = make();
      const words = heard(textSection(editor, MARKED)).map((word) =>
        word
          .replace(HEX, '')
          .replace(/https:\/\/\S*/gu, '')
          .replace(KEPT, ''),
      );
      expect(words.length, name).toBeGreaterThan(5);
      expect(
        words.filter((word) => latinWords(word).length > 0),
        name,
      ).toEqual([]);
      expect(structure(textSection(editor, KO_MESSAGES)), name).toEqual(
        structure(textSection(editor)),
      );
    }
    // The letters on the buttons are signs, not the first letters of the words.
    const korean = textSection(cases['one']!(), KO_MESSAGES);
    expect(korean).toMatch(/aria-label="굵게"[^>]*>B</u);
    expect(korean).toMatch(/aria-label="취소선"[^>]*>S</u);
  });

  it('in the lines of the find panel', () => {
    const match = (text: string, blocked: 'locked' | 'variable' | null = null) =>
      ({ text, start: 0, end: 1, hidden: true, blocked }) as TextMatch;
    const free = [match('1'), match('2')];
    const held = [match('3', 'locked'), match('4', 'variable')];
    const lines = (messages: Messages) => [
      ...[0, 1, 2].map((count) => countText('1', count, -1, messages)),
      countText('1', 7, 2, messages),
      ...[0, 1, 2].map((left) => endText(left, messages)),
      ...[free, free.slice(1), [...free, ...held], held].map((list) =>
        replacedText(list, '5', messages),
      ),
      ...held.flatMap((one) => matchMarks(one, messages)),
    ];
    for (const line of lines(MARKED)) {
      expect(line).toContain(MARK);
      expect(latinWords(line)).toEqual([]);
    }
    for (const line of lines(KO_MESSAGES)) expect(line).toMatch(/[가-힣]/u);
    expect(countText('1', 7, 2, KO_MESSAGES)).toBe('7개 중 3번째');
    expect(replacedText([...free, ...held], '5', KO_MESSAGES)).toBe(
      '2개를 바꿨습니다. 2개는 잠겼거나 변수에서 온 텍스트라 바꾸지 않았습니다',
    );
  });

  it('in the styles, the colours of a selection and the colour picker', () => {
    const editor = createEditor({ ids: createCounterIdSource('n') });
    const RED = { r: 1, g: 0, b: 0, a: 1 };
    const shadow = { kind: 'dropShadow', visible: true, color: RED } as const;
    const numbers = { offsetX: 1, offsetY: 2, radius: 3, spread: 0 };
    const grid = { type: 'grid', visible: true, color: RED, size: 8 } as const;
    const typography = { family: 'Inter', size: 16, letterSpacing: 0.1, lineHeight: 1.2 };
    ok(editor, { type: 'createColorStyle', name: '1', paint: RED });
    const effects = [{ ...shadow, ...numbers }];
    ok(editor, { type: 'createEffectStyle', name: '2', effects });
    ok(editor, { type: 'createTextStyle', name: '3', style: { ...typography, italic: true } });
    ok(editor, { type: 'createGridStyle', name: '4', grids: [grid] });
    for (const [kind, value] of [
      ['color', RED],
      ['number', 8],
      ['string', '5'],
      ['boolean', true],
    ] as const) {
      ok(editor, { type: 'createVariable', name: '6', kind, value });
    }
    const mode = editor.getSnapshot().document.variables!.mode;
    ok(editor, { type: 'renameVariableMode', id: mode, name: '7' });
    const ids = [0, 40].flatMap((x) =>
      ok(editor, { type: 'createRectangle', frame: { x, y: 0, width: 9, height: 9 }, fill: RED }),
    );
    const tables = tablesOfDocument(editor.getSnapshot().document);
    ok(editor, { type: 'setSelection', ids });
    const parts: ReactNode[] = [
      createElement(StylesPanel),
      createElement(
        PickerHost,
        null,
        createElement(SelectionColours, { selection: ids, tables, run: () => true }),
      ),
      createElement(ColourPicker, {
        ...{ value: { hex: '#336699', alpha: 0.5 }, alpha: true, testId: 'x' },
        ...{ onCommit: () => true, onBind: () => undefined },
        lists: {
          page: [{ ...RED, a: 0.5 }],
          palette: ['#00ff00'],
          styles: [{ id: 's', name: '1', paint: RED }],
          variables: [{ id: 'v', name: '6', color: RED }],
        },
      }),
    ];
    for (const part of parts) {
      const words = heard(drawn(editor, part, MARKED)).map((word) =>
        // V162-L3: a font family and its weight keep their names.
        word.replace(HEX, '').replace(/\bInter\b|\bRegular\b/gu, ''),
      );
      expect(words.length).toBeGreaterThan(1);
      expect(words.filter((word) => latinWords(word).length > 0)).toEqual([]);
      expect(structure(drawn(editor, part, KO_MESSAGES))).toEqual(structure(drawn(editor, part)));
    }

    // What a style or a variable is, in words; without messages they are the English of before.
    expect(typographyText(tables.textStyles![0]!)).toBe('Inter 16 Italic');
    expect(typographyText(tables.textStyles![0]!, KO_MESSAGES)).toBe('Inter 16 기울임꼴');
    expect(effectsText(effects)).toBe('Drop shadow');
    expect(effectsText(effects, KO_MESSAGES)).toBe('그림자');
    expect(gridsText([grid])).toBe('Grid 8');
    expect(gridsText([grid], KO_MESSAGES)).toBe('그리드 8');
    expect(plainText(true)).toBe('True');
    expect(plainText(true, KO_MESSAGES)).toBe('참');
    const layer = { id: '8', effects } as unknown as NodeV8;
    const heading = (count: number, messages?: Messages) =>
      effectStyleActions(tables, Array<NodeV8>(count).fill(layer), messages).update?.heading;
    expect(heading(1)).toBe('Update from this layer');
    expect(heading(2, KO_MESSAGES)).toBe('첫 번째 레이어로 업데이트');
  });

  const refused = (code: string) => ({ ok: false, code }) as CommandResult;
  const CODES = [
    ...['boolean-unsupported', 'boolean-empty', 'boolean-too-large', 'boolean-failed'],
    ...['symbol-cycle', 'nested-symbol', 'not-a-symbol', 'effect-limit'],
    ...['no-stroke', 'outline-too-large', 'outline-failed'],
  ].map((code) => `editor.${code}`);

  it('in a refusal that has a sentence', () => {
    for (const code of [...CODES, 'document.symbol-cycle', 'document.invalid-symbol']) {
      expect(refusalText(refused(code), MARKED), code).toBe(MARK);
      expect(refusalText(refused(code), KO_MESSAGES), code).toMatch(/[가-힣]/u);
      // The canvas menu has no words for an effect.
      expect(menuRefusal(refused(code), MARKED), code).toBe(
        code === 'editor.effect-limit' ? code : MARK,
      );
    }
    // The others are their code in every language.
    expect(refusalText(refused('editor.locked'), KO_MESSAGES)).toBe('editor.locked');
    expect(booleanNotice(refused('editor.locked'), KO_MESSAGES)).toBeNull();
  });

  it('in the notices and the import lines', () => {
    const copied = { outcome: 'copied' } as const;
    const lines = [
      imageNoticeText(['1'], undefined, MARKED),
      imageNoticeText(['1'], '2', MARKED),
      copyAsNoticeText({ format: 'png', outcome: 'empty' }, MARKED),
      copyAsNoticeText({ format: 'css', outcome: 'empty' }, MARKED),
      copyAsNoticeText({ format: 'png', outcome: 'failed' }, MARKED),
      copyAsNoticeText({ format: 'svg', ...copied }, MARKED),
      copyAsNoticeText({ format: 'svg', ...copied, omitted: 1 }, MARKED),
      copyAsNoticeText({ format: 'svg', ...copied, omitted: 2 }, MARKED),
      copyAsNoticeText({ format: 'css', ...copied, notes: 1 }, MARKED),
      copyAsNoticeText({ format: 'css', ...copied, notes: 2 }, MARKED),
      ...importMessages([], MARKED),
    ];
    const done = { name: '1', skipped: ['2'], result: { ok: true, ids: [] } } as const;
    const failed = { name: '3', skipped: [], result: refused('4') } as never;
    for (const files of [[done], [done, done], [done, failed], [failed]]) {
      lines.push(...importMessages(files, MARKED));
    }
    for (const line of lines) {
      expect(line).toContain(MARK);
      expect(latinWords(line)).toEqual([]);
    }
    expect(copyAsNoticeText({ format: 'svg', ...copied, omitted: 2 }, KO_MESSAGES)).toBe(
      'SVG 형식으로 복사했습니다. SVG에는 배경 흐림이 포함되지 않습니다(레이어 2개). 유지하려면 PNG를 사용하세요.',
    );
  });
});

/** A place, quotes or brackets that close after it, then a Korean particle (V162-L7). */
const PARTICLE =
  /\}["'”’」』)\]]*(?:은|는|이|가|을|를|과|와|로|으로|의|에|에서|에게|에는|에서는|도|만|까지|부터|보다|처럼|이나|나|이라|라|이라는|라는|으로는|로는|와의|과의|까지는|에도)(?![가-힣(])/u;

describe('V162-A02 (3) the catalogues', () => {
  const keys = Object.keys(EN_MESSAGES) as MessageKey[];

  it('hold the same keys, frozen', () => {
    expect(Object.keys(KO_MESSAGES)).toEqual(keys);
    for (const part of [EN_MESSAGES, KO_MESSAGES, LOCALES])
      expect(Object.isFrozen(part)).toBe(true);
    expect(LOCALES).toEqual(['en', 'ko']);
  });

  it('are in Korean, with the places of the English and no particle after one', () => {
    for (const key of keys) {
      const korean = KO_MESSAGES[key];
      expect(korean.trim(), key).not.toBe('');
      expect(placesOf(korean), key).toEqual(placesOf(EN_MESSAGES[key]));
      expect(latinWords(korean.replace(/\{\w+\}/gu, '')), key).toEqual([]);
      if (korean !== EN_MESSAGES[key]) expect(korean, key).toMatch(/[가-힣]/u);
      expect(korean, key).not.toMatch(PARTICLE);
    }
  });

  it('have a pair for a number', () => {
    for (const key of keys) {
      const [, stem, end] = /^(.*)\.(one|other)$/u.exec(key) ?? [];
      if (stem !== undefined) expect(keys).toContain(`${stem}.${end === 'one' ? 'other' : 'one'}`);
    }
  });

  it('finds a particle', () => {
    for (const bad of ['{name}을 지웁니다', '“{name}”은', '{a}로', '{name}이라는 이름'])
      expect(bad).toMatch(PARTICLE);
    for (const good of ['{name}을(를)', '{count}개', '{format} 형식으로', '{a}이름']) {
      expect(good).not.toMatch(PARTICLE);
    }
  });
});

describe('V162-L1, L2 the words in use', () => {
  it('fills the places that have a value', () => {
    expect(formatMessage('{a} and {b}, {a}', { a: 1, b: '{a}' })).toBe('1 and {a}, 1');
    expect(formatMessage('{a} {toString}', { b: 1 })).toBe('{a} {toString}');
    expect(formatMessage('{a}')).toBe('{a}');
  });

  let seen: Translate[] = [];
  const Probe = () => {
    seen.push(useMessages());
    return null;
  };
  const words = (...levels: UiLocaleProviderProps[]) => {
    seen = [];
    renderToString(
      levels.reduceRight<ReactNode>(
        (children, props) => createElement(UiLocaleProvider, props, children),
        createElement(Probe),
      ),
    );
    return seen[0]!;
  };

  it('are English without a provider, else those of the language with the host words over them', () => {
    expect(words()('tool.select')).toBe('Select');
    expect(words({})).toBe(words());
    expect(words({ locale: 'en' })).toBe(words());
    expect(words({ locale: 'ko' })('tool.select')).toBe('선택');
    const own = words({ locale: 'ko', messages: { 'tool.select': 'Wahl' } });
    expect(own('tool.select')).toBe('Wahl');
    expect(own('tool.scale')).toBe('크기 조절');
    expect(own('import.done.other', { count: 3 })).toBe('파일 3개를 가져왔습니다');
    // The inner of two stands alone.
    expect(words({ locale: 'ko' }, {})('tool.select')).toBe('Select');
  });

  it('ignore what is no message, and a language the package has not', () => {
    const odd = { 'tool.nope': 'x', toString: 'y', 'tool.scale': undefined };
    expect(words({ messages: odd as unknown as Partial<Messages> })).toBe(words());
    expect(words({ locale: 'fr' as never })).toBe(words());
    expect(words({ locale: 'toString' as never })).toBe(words());
    // A key of an older version, in a host without types.
    expect(words()('tool.nope' as never)).toBe('tool.nope');
  });

  it('give the toolbar its Korean names with the shortcuts', () => {
    const editor = editorOn(base());
    const keymap = editor.query({ type: 'keymap' });
    expect(toolTitle('rectangle', keymap, KO_MESSAGES)).toBe('사각형 (R)');
    expect(toolTitle('acme.pin', keymap, KO_MESSAGES)).toBe('acme.pin');
    expect(actionTitle('group', keymap, KO_MESSAGES)).toBe('그룹 만들기 (Ctrl+G)');
    const html = drawn(editor, createElement(EditorToolbar), KO_MESSAGES);
    expect(html).toContain('aria-label="사각형 (R)"');
    expect(html).toContain('data-testid="tool-rectangle"');
  });
});

describe('V162-L5 a command is found by its keywords', () => {
  const entry = (id: string, label: string, group: string, keywords?: string[]): CommandEntry => ({
    ...{ id, label, group, shortcut: null, disabled: false, run: () => null },
    ...(keywords === undefined ? {} : { keywords }),
  });
  const entries = [
    entry('a', '새 파일', '파일', ['New file', 'File']),
    entry('b', '파일 열기', '파일', ['Open file', 'File']),
    entry('c', 'Renew', 'Other'),
    entry('d', 'Plain', 'New things'),
  ];
  const found = (query: string) => searchCommands(entries, query).map(({ id }) => id);

  it('after every match by the words shown', () => {
    expect(found('new')).toEqual(['c', 'd', 'a']);
    expect(found('NEW FILE')).toEqual(['a']);
    expect(found('파일')).toEqual(['b', 'a']);
    // Among themselves in the order of a match by name; words can stand in several names.
    expect(found('file')).toEqual(['a', 'b']);
    expect(found('열기 open')).toEqual(['b']);
    expect(found('nothing')).toEqual([]);
  });

  it('the package finds its own by the English name and group, in Korean', () => {
    const snapshot = editorOn(base()).getSnapshot();
    const entriesIn = (messages: Messages) =>
      commandEntries(snapshot, true, true, [], true, messages);
    const ids = (messages: Messages, query: string) =>
      searchCommands(entriesIn(messages), query).map(({ id }) => id);
    expect(entriesIn(EN_MESSAGES).filter(({ keywords }) => keywords !== undefined)).toEqual([]);
    for (const { id, label, group } of entriesIn(EN_MESSAGES)) {
      expect(ids(KO_MESSAGES, label), label).toContain(id);
      expect(ids(KO_MESSAGES, group), group).toContain(id);
    }
    const aligned = ['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'].map(
      (edge) => `align-${edge}`,
    );
    expect(ids(KO_MESSAGES, 'align')).toEqual(ids(EN_MESSAGES, 'align'));
    expect(ids(KO_MESSAGES, 'align')).toEqual(aligned);
    // A match by the English group comes after those by the English name.
    for (const query of ['layout', 'text', 'select', 'edit']) {
      expect(ids(KO_MESSAGES, query), query).toEqual(ids(EN_MESSAGES, query));
    }
    expect(ids(KO_MESSAGES, '정렬')).toEqual(aligned);
    expect(ids(KO_MESSAGES, '왼쪽 정렬')).toEqual(['align-left']);
    // A host's own word for one command keeps its English name.
    expect(ids({ ...EN_MESSAGES, 'action.group': 'Bundle' }, 'group sel')).toContain('group');
  });
});
