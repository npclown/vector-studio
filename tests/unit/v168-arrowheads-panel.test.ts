import type { Arrow, NodeV8 } from '@vector-studio/model';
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
  ARROWS,
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import {
  arrowCommand,
  endKind,
  endLayers,
  swapEndsCommand,
} from '../../packages/ui/src/property-model.js';
import { ok, textOf } from '../support/v122-nested.js';
import { sectionsOf } from '../support/v146-panel.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), section 8 (V168-A10): the section of
// line ends. tests/v168-arrowheads has the presses in the studio.

type Ends = Readonly<{ startArrow?: Arrow; endArrow?: Arrow }>;
const LAYERS = {
  line: (ends: Ends = {}): Command => ({
    type: 'createLine',
    start: { x: 0, y: 0 },
    end: { x: 40, y: 20 },
    ...ends,
  }),
  open: (ends: Ends = {}): Command => ({
    type: 'createPath',
    verbs: ['move', 'line', 'line'],
    points: [0, 0, 40, 20, 80, 0],
    ...ends,
  }),
  closed: (ends: Ends = {}): Command => ({
    type: 'createPath',
    verbs: ['move', 'line', 'line', 'close'],
    points: [0, 0, 40, 20, 80, 0],
    ...ends,
  }),
  // A closed part and an open one.
  both: (ends: Ends = {}): Command => ({
    type: 'createPath',
    verbs: ['move', 'line', 'line', 'close', 'move', 'line'],
    points: [0, 0, 40, 20, 80, 0, 100, 0, 140, 0],
    ...ends,
  }),
  rectangle: (): Command => ({
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 40, height: 20 },
  }),
} as const;
type Layer = keyof typeof LAYERS;

/** An editor with these layers, all selected. */
function editorOf(...layers: readonly (Layer | readonly [Layer, Ends])[]): Editor {
  const editor = createEditor({ ids: createCounterIdSource('n') });
  const ids = layers.flatMap((layer) => {
    const [kind, ends] = typeof layer === 'string' ? [layer, {}] : layer;
    return ok(editor, LAYERS[kind](ends));
  });
  ok(editor, { type: 'setSelection', ids });
  return editor;
}
const selected = (editor: Editor): NodeV8[] => {
  const { document, selection } = editor.getSnapshot();
  return selection.map((id) => document.nodes[id]!);
};
const markup = (editor: Editor, messages = EN_MESSAGES) =>
  renderToString(
    createElement(
      UiLocaleProvider,
      { messages },
      createElement(EditorProvider, { editor }, createElement(PropertyPanel)),
    ),
  );
/** The section of line ends, or undefined. */
const section = (editor: Editor, messages = EN_MESSAGES) =>
  sectionsOf(markup(editor, messages)).find(({ controls }) =>
    controls.some((line) => line.includes('#line-swap-ends')),
  );

describe('V168-P1 the section of line ends', () => {
  it.each<[string, readonly Layer[], string | undefined]>([
    ['a line', ['line'], 'Line'],
    ['two lines', ['line', 'line'], 'Line'],
    ['an open path', ['open'], 'Line ends'],
    ['a path with a closed part and an open one', ['both'], 'Line ends'],
    ['a line with an open path', ['line', 'open'], 'Line ends'],
    ['a line with a closed path', ['line', 'closed'], 'Line'],
    ['a line with a rectangle', ['line', 'rectangle'], 'Line'],
    ['a closed path', ['closed'], undefined],
    ['a rectangle', ['rectangle'], undefined],
  ])('%s', (_, layers, legend) => {
    expect(section(editorOf(...layers))?.legend).toBe(legend);
  });

  it('a closed path that keeps its kinds has none', () => {
    expect(section(editorOf(['closed', { endArrow: 'circle' }]))).toBeUndefined();
  });

  it('shows the two kinds, a missing one of a path as "None", then the button', () => {
    expect(section(editorOf(['open', { endArrow: 'diamond' }]))!.controls).toEqual([
      'combobox "Start arrow" = "none"',
      'combobox "End arrow" = "diamond"',
      'button "Swap start and end" #line-swap-ends',
    ]);
  });

  it('is read-only for several layers, and shows "mixed" where they differ', () => {
    const editor = editorOf(['line', { endArrow: 'circle' }], ['open', {}]);
    expect(section(editor)!.controls).toEqual([
      'combobox "Start arrow" disabled = "none"',
      'combobox "End arrow" disabled mixed = ""',
      'button "Swap start and end" #line-swap-ends disabled',
    ]);
    const other = editorOf(['open', { endArrow: 'circle' }], 'rectangle');
    for (const line of section(other)!.controls) expect(line).toContain('disabled');
  });

  it.each<Layer>(['line', 'open'])('the button of a %s is disabled for equal kinds', (layer) => {
    const button = (ends: Ends) => section(editorOf([layer, ends]))!.controls.at(-1)!;
    expect(button({})).toContain('disabled');
    expect(button({ startArrow: 'circle', endArrow: 'circle' })).toContain('disabled');
    expect(button({ startArrow: 'circle' })).not.toContain('disabled');
    expect(button({ startArrow: 'line', endArrow: 'triangle' })).not.toContain('disabled');
  });
});

describe('V168-P1 the commands', () => {
  /** Sends a command as the section does: one undo step, which undo takes back. */
  function send(editor: Editor, command: Command) {
    const before = textOf(editor);
    const { undoDepth } = editor.getSnapshot().history;
    ok(editor, command);
    expect(editor.getSnapshot().history.undoDepth).toBe(undoDepth + 1);
    ok(editor, { type: 'undo' });
    expect(textOf(editor)).toBe(before);
    ok(editor, { type: 'redo' });
  }
  const kinds = (editor: Editor) => {
    const [node] = endLayers(selected(editor));
    return [endKind(node!, 'startArrow'), endKind(node!, 'endArrow')];
  };

  it.each<Layer>(['line', 'open'])('each kind at each end of a %s', (layer) => {
    const editor = editorOf(layer);
    const node = () => selected(editor)[0]!;
    // From the second kind on, since the first is there already.
    for (const kind of [...ARROWS.slice(1), 'none'] as const) {
      send(editor, arrowCommand(node(), 'startArrow', kind));
      expect(kinds(editor)).toEqual([kind, 'none']);
    }
    for (const kind of ARROWS.slice(1)) {
      send(editor, arrowCommand(node(), 'endArrow', kind));
      expect(kinds(editor)).toEqual(['none', kind]);
    }
  });

  it.each<Layer>(['line', 'open'])(
    'the button exchanges the kinds of a %s in one step',
    (layer) => {
      const editor = editorOf([layer, { startArrow: 'line', endArrow: 'circle' }]);
      const [node] = endLayers(selected(editor));
      expect(swapEndsCommand(node!)).toEqual({
        type: 'setNodeProps',
        id: node!.id,
        props: { startArrow: 'circle', endArrow: 'line' },
      });
      send(editor, swapEndsCommand(node!));
      expect(kinds(editor)).toEqual(['circle', 'line']);

      const one = editorOf([layer, { endArrow: 'diamond' }]);
      send(one, swapEndsCommand(endLayers(selected(one))[0]!));
      expect(kinds(one)).toEqual(['diamond', 'none']);
    },
  );

  it('the layers that have ends, in the selection’s order', () => {
    const editor = editorOf('open', 'rectangle', 'closed', 'line', 'both');
    expect(endLayers(selected(editor)).map(({ id }) => id)).toEqual(
      [0, 3, 4].map((at) => selected(editor)[at]!.id),
    );
  });
});

describe('V168-P2 the words', () => {
  /** The options of the menu with this name, as they are read. */
  const options = (html: string, name: string) => {
    const menu = new RegExp(`<select aria-label="${name}"[^>]*>(.*?)</select>`, 'su').exec(html)!;
    return [...menu[1]!.matchAll(/<option[^>]*>([^<]*)<\/option>/gu)].map(([, text]) => text);
  };

  it('in English', () => {
    const html = markup(editorOf('open'));
    const words = ['None', 'Line', 'Triangle', 'Reversed triangle', 'Circle', 'Diamond'];
    expect(options(html, 'Start arrow')).toEqual(words);
    expect(options(html, 'End arrow')).toEqual(words);
  });

  it('in Korean', () => {
    const editor = editorOf(['open', { startArrow: 'circle' }]);
    const html = markup(editor, KO_MESSAGES);
    const words = ['없음', '선', '삼각형', '역삼각형', '원', '마름모'];
    expect(options(html, '시작 화살표')).toEqual(words);
    expect(options(html, '끝 화살표')).toEqual(words);
    expect(section(editor, KO_MESSAGES)).toMatchObject({ legend: '선 끝' });
    expect(section(editor, KO_MESSAGES)!.controls.at(-1)).toBe(
      'button "시작과 끝 맞바꾸기" #line-swap-ends',
    );
    expect(section(editorOf('line'), KO_MESSAGES)!.legend).toBe('선');
  });
});
