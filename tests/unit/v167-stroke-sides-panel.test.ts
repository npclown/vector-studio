import type { DocumentV8, NodeV8, Stroke, StrokeSides } from '@vector-studio/model';
import type { StrokePatch } from '@vector-studio/editor-core';
import {
  AppearancePanel,
  EditorProvider,
  EN_MESSAGES,
  KO_MESSAGES,
  PropertyPanel,
  UiLocaleProvider,
} from '@vector-studio/ui';
import { createElement, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEditor, type Editor } from '../../packages/editor-core/src/index.js';
import { styleCommand } from '../../packages/ui/src/appearance-model.js';
import { pathActions } from '../../packages/ui/src/path-model.js';
import {
  setStrokeCommand,
  SIDE_CHOICES,
  sideChoice,
  sideChoicePatch,
  sidesView,
  strokesOf,
  strokeWidthPatch,
  type SideChoice,
} from '../../packages/ui/src/stroke-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { build, documentOf, nodeOf, ok, textOf } from '../support/v122-nested.js';
import { box, run, text } from '../support/v122-properties.js';
import { sectionsOf } from '../support/v146-panel.js';

// V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), section 8 (V167-A09): the "Sides" menu,
// the four fields and "Width". tests/v167-stroke-sides has the presses in the studio.

const S = (width: number, sides?: StrokeSides): Stroke => ({
  color: { r: 0, g: 0, b: 0, a: 1 },
  width,
  cap: 'butt',
  join: 'round',
  miterLimit: 4,
  dash: null,
  ...(sides === undefined ? {} : { sides }),
});
const all = (width: number): StrokeSides => ({
  top: width,
  right: width,
  bottom: width,
  left: width,
});
const BOTTOM: StrokeSides = { top: 0, right: 0, left: 0 };
const UNEVEN: StrokeSides = { top: 8, right: 2, bottom: 0, left: 4 };
const layer = (stroke: Stroke | null, more: object = {}) => ({
  frame: box(0, 0, 100, 80),
  stroke,
  ...more,
});
const ellipse = (stroke: Stroke) => layer(stroke, { type: 'ellipse' });

function editorOn(specs: Parameters<typeof build>[0], selection = Object.keys(specs)): Editor {
  const editor = createEditor({
    document: JSON.parse(JSON.stringify(build(specs))) as DocumentV8,
    textLayout: createFakeTextLayout(),
  });
  ok(editor, { type: 'setSelection', ids: selection });
  return editor;
}
const selected = (editor: Editor): NodeV8[] =>
  editor.getSnapshot().selection.map((id) => nodeOf(editor, id));
const viewOf = (editor: Editor) => {
  const nodes = selected(editor);
  return sidesView(
    nodes,
    nodes.map((node) => strokesOf(node)[0]!),
  );
};
/** Sends a patch as the section does: one undo step, which undo takes back. */
function send(editor: Editor, nodes: readonly NodeV8[], patch: StrokePatch) {
  const before = textOf(editor);
  const { undoDepth } = editor.getSnapshot().history;
  ok(
    editor,
    styleCommand(
      nodes.map(({ id }) => id),
      { stroke: patch },
    ),
  );
  expect(editor.getSnapshot().history.undoDepth).toBe(undoDepth + 1);
  ok(editor, { type: 'undo' });
  expect(textOf(editor)).toBe(before);
  ok(editor, { type: 'redo' });
}
const choose = (editor: Editor, choice: SideChoice) => {
  const view = viewOf(editor);
  send(editor, view.boxes, sideChoicePatch(view, choice));
};
const typeWidth = (editor: Editor, width: number) =>
  send(editor, selected(editor), strokeWidthPatch(viewOf(editor), width));
/** The stored width and own numbers of the bottom stroke. */
const held = (editor: Editor, id: string) => {
  const { width, sides } = strokesOf(nodeOf(editor, id))[0]!;
  return sides === undefined ? { width } : { width, sides };
};

const markup = (editor: Editor, part: ComponentType = PropertyPanel, messages = EN_MESSAGES) =>
  renderToString(
    createElement(
      UiLocaleProvider,
      { messages },
      createElement(EditorProvider, { editor }, createElement(part)),
    ),
  );
const strokeControls = (editor: Editor, part?: ComponentType) =>
  sectionsOf(markup(editor, part)).find(({ legend }) => legend === 'Stroke')?.controls ?? [];
const SIDE = /sides"|(?:top|right|bottom|left) width"/u;
const sideControls = (editor: Editor, part?: ComponentType) =>
  strokeControls(editor, part).filter((line) => SIDE.test(line));

describe('V167-P1 the choice of a stroke', () => {
  it.each<[SideChoice, StrokeSides | undefined]>([
    ['all', undefined],
    ['bottom', BOTTOM],
    ['top', { right: 0, bottom: 0, left: 0 }],
    ['right', { top: 0, bottom: 0, left: 0 }],
    ['left', { top: 0, right: 0, bottom: 0 }],
    ['custom', UNEVEN],
    ['custom', all(3)],
    ['custom', all(0)],
    ['custom', { top: 8 }],
    ['custom', { top: 0 }],
    ['custom', { top: 0, right: 0 }],
    ['custom', { ...BOTTOM, bottom: 5 }],
    ['custom', { top: 0, right: 0, left: 1 }],
  ])('%s for %o', (choice, sides) => {
    expect(sideChoice(S(5, sides))).toBe(choice);
  });
});

describe('V167-P1 to P3 what the controls show', () => {
  it('one layer', () => {
    const shown = (stroke: Stroke) => {
      const { choice, width, sides } = viewOf(editorOn({ r: layer(stroke) }));
      return { choice, width, sides };
    };
    expect(shown(S(5))).toEqual({ choice: 'all', width: 5, sides: all(5) });
    // One side alone shows the width it takes.
    expect(shown(S(5, BOTTOM))).toEqual({
      choice: 'bottom',
      width: 5,
      sides: { ...BOTTOM, bottom: 5 },
    });
    expect(shown(S(1, UNEVEN))).toEqual({ choice: 'custom', width: null, sides: UNEVEN });
    expect(shown(S(1, all(8)))).toEqual({ choice: 'custom', width: 8, sides: all(8) });
    expect(shown(S(5, { top: 9 }))).toEqual({
      choice: 'custom',
      width: null,
      sides: { ...all(5), top: 9 },
    });
  });

  it('several layers', () => {
    const shown = (...strokes: Stroke[]) =>
      viewOf(editorOn(Object.fromEntries(strokes.map((stroke, i) => [`r${i}`, layer(stroke)]))));
    expect(shown(S(5), S(5, BOTTOM))).toMatchObject({ choice: null, custom: false, width: 5 });
    expect(shown(S(5), S(1, all(5)))).toMatchObject({ choice: null, custom: true, width: 5 });
    expect(shown(S(1, UNEVEN), S(1, { ...UNEVEN, top: 9 }))).toMatchObject({
      choice: 'custom',
      width: null,
      sides: { ...UNEVEN, top: null },
    });
    expect(shown(S(1, all(8)), S(2, all(6)))).toMatchObject({ choice: 'custom', width: null });
  });

  it('a rectangle and an ellipse, whose own numbers have no effect', () => {
    const editor = editorOn({ r: layer(S(1, all(8))), e: ellipse(S(8, UNEVEN)) });
    const view = viewOf(editor);
    expect(view).toMatchObject({ choice: 'custom', width: 8, sides: all(8) });
    expect(view.boxes.map(({ id }) => id)).toEqual(['r']);
  });
});

describe('V167-P2 a choice', () => {
  it('sends one patch', () => {
    const view = viewOf(editorOn({ r: layer(S(5)) }));
    expect(SIDE_CHOICES.map((choice) => sideChoicePatch(view, choice))).toEqual([
      { sides: null },
      { sides: { top: null, right: 0, bottom: 0, left: 0 } },
      { sides: { top: 0, right: null, bottom: 0, left: 0 } },
      { sides: { top: 0, right: 0, bottom: null, left: 0 } },
      { sides: { top: 0, right: 0, bottom: 0, left: null } },
      { sides: 'own' },
    ]);
  });

  it('keeps each layer’s own width, and leaves an ellipse alone', () => {
    const editor = editorOn({ a: layer(S(5)), b: layer(S(3)), e: ellipse(S(2)) });
    choose(editor, 'bottom');
    expect(held(editor, 'a')).toEqual({ width: 5, sides: BOTTOM });
    expect(held(editor, 'b')).toEqual({ width: 3, sides: BOTTOM });
    choose(editor, 'custom');
    expect(held(editor, 'a')).toEqual({ width: 5, sides: { ...BOTTOM, bottom: 5 } });
    expect(held(editor, 'b')).toEqual({ width: 3, sides: { ...BOTTOM, bottom: 3 } });
    // One side of each, not the others.
    const view = viewOf(editor);
    send(editor, view.boxes, { sides: { top: 9 } });
    expect(held(editor, 'a')).toEqual({ width: 5, sides: { ...BOTTOM, top: 9, bottom: 5 } });
    expect(held(editor, 'b')).toEqual({ width: 3, sides: { ...BOTTOM, top: 9, bottom: 3 } });
    choose(editor, 'all');
    expect(held(editor, 'a')).toEqual({ width: 5 });
    expect(held(editor, 'b')).toEqual({ width: 3 });
    expect(held(editor, 'e')).toEqual({ width: 2 });
  });

  it('from "Custom" keeps the one width shown, else returns to the stored width', () => {
    const after = (sides: StrokeSides, choice: SideChoice) => {
      const editor = editorOn({ r: layer(S(1, sides)) });
      choose(editor, choice);
      return held(editor, 'r');
    };
    expect(after(all(8), 'all')).toEqual({ width: 8 });
    expect(after(all(8), 'bottom')).toEqual({ width: 8, sides: BOTTOM });
    expect(after(UNEVEN, 'all')).toEqual({ width: 1 });
    expect(after(UNEVEN, 'bottom')).toEqual({ width: 1, sides: BOTTOM });
  });
});

describe('V167-P3 "Width"', () => {
  it('sends the width alone without "Custom"', () => {
    const editor = editorOn({ a: layer(S(5, BOTTOM)), e: ellipse(S(2)) });
    typeWidth(editor, 7);
    expect(held(editor, 'a')).toEqual({ width: 7, sides: BOTTOM });
    expect(held(editor, 'e')).toEqual({ width: 7 });
  });

  it('ends the sides of every layer when one is on "Custom"', () => {
    const editor = editorOn({
      a: layer(S(5, UNEVEN)),
      b: layer(S(5, BOTTOM)),
      c: layer(S(5)),
      e: ellipse(S(2)),
    });
    expect(viewOf(editor)).toMatchObject({ choice: null, custom: true, width: null });
    typeWidth(editor, 7);
    for (const id of ['a', 'b', 'c', 'e']) expect(held(editor, id), id).toEqual({ width: 7 });
    expect(viewOf(editor).choice).toBe('all');
  });

  it('one own number is "Custom" too', () => {
    const editor = editorOn({ a: layer(S(5, { top: 9 })) });
    typeWidth(editor, 7);
    expect(held(editor, 'a')).toEqual({ width: 7 });
  });

  it('offers a variable while a layer can follow it', () => {
    const offered = (specs: Parameters<typeof build>[0]) =>
      strokeControls(editorOn(specs)).some((line) => line.includes('#stroke-width-bind'));
    expect(offered({ r: layer(S(5)) })).toBe(true);
    expect(offered({ r: layer(S(5, BOTTOM)) })).toBe(true);
    expect(offered({ r: layer(S(5, { top: 1 })) })).toBe(true);
    expect(offered({ r: layer(S(5, all(5))) })).toBe(false);
    expect(offered({ r: layer(S(5, all(5))), b: layer(S(5)) })).toBe(true);
    expect(offered({ e: ellipse(S(5, all(5))) })).toBe(true);
  });

  it('shows no chip of a stored variable that has no effect', () => {
    const editor = editorOn({ r: layer(S(5)) });
    const [w] = ok(editor, { type: 'createVariable', name: 'W', kind: 'number', value: 3 });
    ok(editor, { type: 'bindProperty', ids: ['r'], key: 'strokeWidth', ref: { variable: w! } });
    expect(markup(editor)).toContain('data-testid="stroke-width-binding"');
    choose(editor, 'bottom');
    expect(markup(editor)).toContain('data-testid="stroke-width-binding"');
    const stored = JSON.parse(textOf(editor)) as { nodes: Record<string, { stroke: Stroke }> };
    stored.nodes.r!.stroke = S(3, all(5));
    const both = createEditor({
      document: stored as unknown as DocumentV8,
      textLayout: createFakeTextLayout(),
    });
    ok(both, { type: 'setSelection', ids: ['r'] });
    expect(nodeOf(both, 'r').bindings?.strokeWidth).toBeDefined();
    expect(markup(both)).not.toContain('stroke-width-bind');
  });
});

describe('V167-A09 the section', () => {
  it('four fields with "Custom" alone, in both layouts', () => {
    const MENU = 'combobox "Stroke sides" #stroke-sides';
    const fields = [
      'textbox "Stroke top width" #stroke-side-top = "8"',
      'textbox "Stroke right width" #stroke-side-right = "2"',
      'textbox "Stroke bottom width" #stroke-side-bottom = "0"',
      'textbox "Stroke left width" #stroke-side-left = "4"',
    ];
    for (const part of [PropertyPanel, AppearancePanel]) {
      const of = (stroke: Stroke) => sideControls(editorOn({ r: layer(stroke) }), part);
      expect(of(S(5))).toEqual([`${MENU} = "all"`]);
      expect(of(S(5, BOTTOM))).toEqual([`${MENU} = "bottom"`]);
      expect(of(S(5, UNEVEN))).toEqual([`${MENU} = "custom"`, ...fields]);
    }
  });

  it('mixed states', () => {
    expect(sideControls(editorOn({ a: layer(S(5)), b: layer(S(5, BOTTOM)) }))).toEqual([
      'combobox "Stroke sides" #stroke-sides mixed = ""',
    ]);
    expect(
      sideControls(editorOn({ a: layer(S(5, UNEVEN)), b: layer(S(5, { ...UNEVEN, top: 1 })) }))[1],
    ).toBe('textbox "Stroke top width" #stroke-side-top mixed = ""');
  });

  it('shows for boxes only', () => {
    const LINE = { fills: undefined, points: [0, 0, 1, 1], startArrow: 'none', endArrow: 'none' };
    const path = { verbs: ['move', 'line'], points: [0, 0, 1, 1], fillRule: 'nonzero' };
    const shown = (more: object) => sideControls(editorOn({ n: layer(S(5, BOTTOM), more) }));
    expect(shown({ type: 'frame', children: {} })).toHaveLength(1);
    expect(shown({ type: 'symbol', children: {} })).toHaveLength(1);
    expect(shown({ type: 'ellipse' })).toEqual([]);
    expect(shown({ type: 'line', ...LINE })).toEqual([]);
    expect(shown({ type: 'path', path })).toEqual([]);
    expect(sideControls(editorOn({ t: text([run('a')]) }))).toEqual([]);
    expect(sideControls(editorOn({ r: layer(S(5)), e: ellipse(S(5)) }))).toHaveLength(1);
  });

  it('one menu for each of two strokes, each with its own sides', () => {
    const editor = editorOn({ r: layer(S(5), { moreStrokes: [S(3, BOTTOM)] }) });
    // The top one of the list is the last one of the document.
    expect(sideControls(editor)).toEqual([
      'combobox "Stroke sides" #stroke-sides = "bottom"',
      'combobox "Stroke 2 sides" #stroke-2-sides = "all"',
    ]);
    const nodes = selected(editor);
    ok(editor, setStrokeCommand(nodes, 0, { sides: 'own' }));
    expect(strokesOf(nodeOf(editor, 'r'))).toEqual([S(5, all(5)), S(3, BOTTOM)]);
    expect(sideControls(editor)).toContain('textbox "Stroke 2 top width" #stroke-2-side-top = "5"');
  });

  it('in Korean', () => {
    const html = markup(editorOn({ r: layer(S(5, UNEVEN)) }), PropertyPanel, KO_MESSAGES);
    const menu = /<select aria-label="윤곽선 변".*?<\/select>/su.exec(html)![0];
    expect([...menu.matchAll(/<option[^>]*>([^<]*)</gu)].map((match) => match[1])).toEqual([
      ...['전체', '위쪽', '오른쪽', '아래쪽', '왼쪽', '사용자 지정'],
    ]);
    for (const side of ['위쪽', '오른쪽', '아래쪽', '왼쪽']) {
      expect(html).toContain(`aria-label="윤곽선 ${side} 두께"`);
    }
  });
});

describe('V167-S3 "Outline stroke"', () => {
  const offered = (spec: ReturnType<typeof layer>) => {
    const editor = editorOn({ n: spec });
    return pathActions(documentOf(editor), ['n'], [], 1).outline !== null;
  };
  it('is offered for a stroke with one wide side', () => {
    expect(offered(layer(S(0, { top: 8 })))).toBe(true);
    expect(offered(layer(S(0)))).toBe(false);
    expect(offered(layer(S(5, all(0))))).toBe(false);
    expect(offered(ellipse(S(0, { top: 8 })))).toBe(false);
    expect(offered(ellipse(S(5, all(0))))).toBe(true);
  });
});
