import type { AutoLayout, NodeV8 } from '@vector-studio/model';
import {
  EditorProvider,
  EN_MESSAGES,
  KO_MESSAGES,
  PropertyPanel,
  UiLocaleProvider,
} from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import {
  autoLayoutSection,
  layoutPatchCommand,
  layoutSwitchCommand,
} from '../../packages/ui/src/layout-model.js';
import { ok } from '../support/v122-nested.js';
import { sectionsOf } from '../support/v146-panel.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), section 10
// (V169-A10): the controls of "Auto layout". tests/v169-layout-options has the presses in the studio.

type Patch = Partial<AutoLayout>;

/** An editor with a selected frame for each patch; null for a frame without auto layout. */
function editorOf(...patches: readonly (Patch | null)[]): Editor {
  const editor = createEditor({ ids: createCounterIdSource('n') });
  const ids = patches.map((patch, at) => {
    const frame = { x: at * 200, y: 0, width: 100, height: 60 };
    const [id] = ok(editor, { type: 'createFrame', frame });
    if (patch !== null) {
      ok(editor, { type: 'addAutoLayout', ids: [id!] });
      ok(editor, { type: 'setLayout', ids: [id!], autoLayout: patch });
    }
    return id!;
  });
  ok(editor, { type: 'setSelection', ids });
  return editor;
}
const selected = (editor: Editor): NodeV8[] => {
  const { document, selection } = editor.getSnapshot();
  return selection.map((id) => document.nodes[id]!);
};
const layouts = (editor: Editor) =>
  selected(editor).map((node) => (node as { autoLayout?: AutoLayout }).autoLayout);
const state = (editor: Editor) => autoLayoutSection(selected(editor))!;
const markup = (editor: Editor, messages = EN_MESSAGES) =>
  renderToString(
    createElement(
      UiLocaleProvider,
      { messages },
      createElement(EditorProvider, { editor }, createElement(PropertyPanel)),
    ),
  );
const controls = (editor: Editor, messages = EN_MESSAGES) =>
  sectionsOf(markup(editor, messages)).find(
    ({ legend }) => legend === messages['panel.autoLayout'],
  )!.controls;
/** The menu's line in the control list, and its options as they are read. */
function menu(editor: Editor, messages = EN_MESSAGES) {
  const html = markup(editor, messages);
  const [, inner] = /<select[^>]*data-testid="auto-layout-counter"[^>]*>(.*?)<\/select>/su.exec(
    html,
  )!;
  return {
    line: controls(editor, messages).find((line) => line.includes('#auto-layout-counter'))!,
    options: [...inner!.matchAll(/<option[^>]*>([^<]*)<\/option>/gu)].map(([, text]) => text),
  };
}

const ROW = { direction: 'horizontal' } as const;
const COLUMN = { direction: 'vertical' } as const;
const BASELINE = { counterAlign: 'baseline' } as const;

describe('V169-P1 "Baseline"', () => {
  it.each<[string, readonly (Patch | null)[], string, readonly string[]]>([
    ['a row', [ROW], '= "start"', ['Start', 'Centre', 'End', 'Baseline']],
    [
      'a baseline row',
      [{ ...ROW, ...BASELINE }],
      '= "baseline"',
      ['Start', 'Centre', 'End', 'Baseline'],
    ],
    ['a column', [COLUMN], '= "start"', ['Start', 'Centre', 'End']],
    [
      'a column that stores it',
      [{ ...COLUMN, ...BASELINE }],
      '= "start"',
      ['Start', 'Centre', 'End'],
    ],
    [
      'two rows that differ',
      [ROW, { ...ROW, ...BASELINE }],
      'mixed = ""',
      ['mixed', 'Start', 'Centre', 'End', 'Baseline'],
    ],
    [
      'a baseline row with a column',
      [{ ...ROW, ...BASELINE }, COLUMN],
      'mixed = ""',
      ['mixed', 'Start', 'Centre', 'End'],
    ],
    [
      'a row with a column that stores it',
      [ROW, { ...COLUMN, ...BASELINE }],
      '= "start"',
      ['Start', 'Centre', 'End'],
    ],
    [
      'a baseline row with a frame without auto layout',
      [{ ...ROW, ...BASELINE }, null],
      '= "baseline"',
      ['Start', 'Centre', 'End', 'Baseline'],
    ],
  ])('%s', (_, patches, shown, options) => {
    const found = menu(editorOf(...patches));
    expect(found.line).toBe(`combobox "Cross alignment" #auto-layout-counter ${shown}`);
    expect(found.options).toEqual(options);
  });

  it('is stored for every row in one step', () => {
    const editor = editorOf(ROW, ROW);
    const { undoDepth } = editor.getSnapshot().history;
    ok(editor, layoutPatchCommand(state(editor), BASELINE));
    expect(layouts(editor).map((layout) => layout!.counterAlign)).toEqual(['baseline', 'baseline']);
    expect(editor.getSnapshot().history.undoDepth).toBe(undoDepth + 1);
  });
});

describe('V169-P2 the two buttons', () => {
  const BUTTONS = [
    ['strokesInLayout', 'auto-layout-strokes', 'Strokes take up space'],
    ['firstOnTop', 'auto-layout-first-on-top', 'First on top'],
  ] as const;

  it('stand first in the section, on the line of its heading', () => {
    const editor = editorOf(ROW);
    expect(controls(editor).slice(0, 3)).toEqual([
      ...BUTTONS.map(([, testId, label]) => `button "${label}" #${testId} pressed=false`),
      'button "→" #auto-layout-horizontal pressed=true',
    ]);
    const html = markup(editor);
    const line =
      /<legend>Auto layout<\/legend><div[^>]*><div data-heading-line=""[^>]*>(.*?)<\/div>/su;
    for (const [, testId, label] of BUTTONS) {
      expect(line.exec(html)![1]).toContain(`data-testid="${testId}"`);
      expect(html).toContain(`title="${label}"`);
    }
  });

  it('are absent without auto layout', () => {
    expect(controls(editorOf(null))).toEqual(['button "+ Auto layout" #auto-layout-add']);
  });

  it.each(BUTTONS)('%s: the three states, and what a press sends', (key, testId, label) => {
    const on = { [key]: true };
    for (const [patches, pressed, next] of [
      [[ROW, COLUMN], 'false', true],
      [[{ ...ROW, ...on }, COLUMN], 'mixed', true],
      [
        [
          { ...ROW, ...on },
          { ...COLUMN, ...on },
        ],
        'true',
        false,
      ],
      [[{ ...ROW, ...on }, null], 'true', false],
    ] as const) {
      const editor = editorOf(...patches);
      expect(controls(editor)).toContain(`button "${label}" #${testId} pressed=${pressed}`);
      const holders = selected(editor).filter((_, at) => patches[at] !== null);
      const command = layoutSwitchCommand(state(editor), key);
      expect(command).toEqual({
        type: 'setLayout',
        ids: holders.map(({ id }) => id),
        autoLayout: { [key]: next },
      });
      const { undoDepth } = editor.getSnapshot().history;
      ok(editor, command);
      expect(editor.getSnapshot().history.undoDepth).toBe(undoDepth + 1);
      for (const [at, layout] of layouts(editor).entries()) {
        if (patches[at] !== null) expect(layout![key]).toBe(next ? true : undefined);
      }
    }
  });

  it('one does not show or change the other', () => {
    const editor = editorOf({ ...ROW, firstOnTop: true });
    expect(state(editor).strokesInLayout).toEqual({ state: 'one', value: false });
    ok(editor, layoutSwitchCommand(state(editor), 'strokesInLayout'));
    expect(layouts(editor)[0]).toMatchObject({ strokesInLayout: true, firstOnTop: true });
  });
});

describe('V169-P3 the Korean words', () => {
  it('of the option and the buttons', () => {
    const editor = editorOf(ROW);
    expect(menu(editor, KO_MESSAGES).options).toEqual(['시작', '가운데', '끝', '기준선']);
    expect(controls(editor, KO_MESSAGES).slice(0, 2)).toEqual([
      'button "윤곽선을 크기에 포함" #auto-layout-strokes pressed=false',
      'button "첫 레이어를 맨 위에" #auto-layout-first-on-top pressed=false',
    ]);
  });
});
