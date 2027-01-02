import type { DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { createEditor, type Command, type Editor } from '../../packages/editor-core/src/index.js';
import {
  contextMenuItems,
  layerMenuItems,
  withSubmenus,
  type ContextMenuModel,
} from '../../packages/ui/src/context-menu-model.js';
import { EN_MESSAGES, KO_MESSAGES, type Messages } from '../../packages/ui/src/messages.js';
import { ok } from '../support/v122-nested.js';
import { box, documentWith } from '../support/v129-documents.js';
import { drawn, expectPath } from '../support/v177-paths.js';

// V-177 U3 (docs/plans/viz-v177-path-bend-cut-join-contract.md, section 7): the cut and the joins
// in the canvas's menu and in a layer row's (A08).

const OPEN = 'M 0 0 L 0.5 1 L 1 0';
const CLOSED = 'M 0 0 L 1 0 L 1 1 Z';
const RIGHT = box(200, 0, 100, 100);

function editorOn(document: DocumentV8, platform: 'mac' | 'other' = 'other'): Editor {
  let count = 0;
  return createEditor({ document, ids: () => `n${++count}`, platform });
}
/** An editor in path edit mode on a path of `text` with `anchors` of its first subpath selected. */
function editing(text: string, ...anchors: number[]): Editor {
  const editor = editorOn(documentWith({ a: drawn(text) }));
  ok(editor, { type: 'enterPathEdit', id: 'a' });
  const refs = anchors.map((anchor) => ({ subpath: 0, anchor }));
  ok(editor, { type: 'setPathSelection', anchors: refs });
  return editor;
}
/** An editor with `ids` selected. */
function selecting(document: DocumentV8, ...ids: string[]): Editor {
  const editor = editorOn(document);
  ok(editor, { type: 'setSelection', ids });
  return editor;
}

const MENUS = {
  canvas: (editor: Editor, messages: Messages = EN_MESSAGES) =>
    contextMenuItems(
      {
        snapshot: editor.getSnapshot(),
        point: { x: 0, y: 0 },
        pathCommands: editor.query({ type: 'pathCommands' }),
      },
      messages,
    ),
  row: (editor: Editor, messages: Messages = EN_MESSAGES) =>
    layerMenuItems(
      editor.getSnapshot(),
      () => undefined,
      messages,
      editor.query({ type: 'pathCommands' }),
    ),
} as const;
const names = Object.keys(MENUS) as (keyof typeof MENUS)[];

const IDS = ['context-cut-path', 'context-join-points', 'context-join-paths'];
/** The items of this unit in a menu: their ID, label, chord and whether they can be picked. */
const added = (menu: ContextMenuModel) =>
  menu
    .flat()
    .filter(({ testId }) => IDS.includes(testId))
    .map(({ testId, label, shortcut, disabled }) => [testId, label, shortcut, !disabled]);
/** Picks the item and gives the commands it sent. */
function pick(editor: Editor, menu: ContextMenuModel, testId: string): Command[] {
  const sent: Command[] = [];
  menu.flat().find((entry) => entry.testId === testId)!.run!((command) => {
    sent.push(command);
    return editor.execute(command);
  });
  return sent;
}
const documentOf = (editor: Editor) => editor.query({ type: 'document' });

describe.each(names)('V177-A08 the %s menu in path edit mode', (name) => {
  const menu = MENUS[name];

  it('follows "Delete points" with the cut and the join, outside the submenus', () => {
    const shown = withSubmenus(menu(editing(OPEN, 1)));
    const group = shown[0]!.map(({ testId }) => testId);
    expect(group.slice(-3)).toEqual(['context-delete', 'context-cut-path', 'context-join-points']);
  });

  it('enables each where its action acts', () => {
    const cases = [
      [editing(OPEN), false, false],
      [editing(OPEN, 1), true, false],
      [editing(OPEN, 0), false, false],
      [editing(OPEN, 0, 2), false, true],
      [editing(OPEN, 0, 1, 2), true, false],
      [editing(CLOSED, 0), true, false],
      [editing(CLOSED, 0, 2), true, false],
    ] as const;
    for (const [editor, cut, join] of cases) {
      expect(added(menu(editor))).toEqual([
        ['context-cut-path', 'Cut path at points', null, cut],
        ['context-join-points', 'Join', 'Ctrl+J', join],
      ]);
    }
  });

  it('cuts and joins', () => {
    const editor = editing(OPEN, 1);
    expect(pick(editor, menu(editor), 'context-cut-path')).toEqual([
      { type: 'runAction', action: 'cutPath' },
    ]);
    expectPath(documentOf(editor), 'a', 'M 0 0 L 0.5 1 M 0.5 1 L 1 0');
    const ends = editing(OPEN, 0, 2);
    expect(pick(ends, menu(ends), 'context-join-points')).toEqual([
      { type: 'runAction', action: 'joinPaths' },
    ]);
    expectPath(documentOf(ends), 'a', `${OPEN} Z`);
  });
});

describe.each(names)('V177-A08 the %s menu outside path edit mode', (name) => {
  const menu = MENUS[name];
  const layers = () =>
    documentWith({
      a: drawn(OPEN),
      b: drawn(OPEN, RIGHT),
      closed: drawn(CLOSED, box(400, 0, 100, 100)),
      r: box(0, 200, 50, 50),
      f: {
        type: 'frame',
        ...box(0, 400, 200, 200),
        children: { inner: drawn(OPEN) },
      },
    });

  it('shows "Join paths" for two paths, in the Path submenu', () => {
    const shown = withSubmenus(menu(selecting(layers(), 'a', 'b')));
    const path = shown.flat().find(({ testId }) => testId === 'context-sub-path')!;
    expect(path.children!.map(({ testId }) => testId)).toEqual([
      ...['context-simplify', 'context-join-paths'],
      ...['union', 'subtract', 'intersect', 'exclude'].map((op) => `context-boolean-${op}`),
    ]);
  });

  it('enables it where the command takes the two', () => {
    const cases: readonly (readonly [ids: readonly string[], shown: boolean | null])[] = [
      [['a', 'b'], true],
      [['a', 'closed'], false],
      [['a', 'inner'], false],
      [['a'], null],
      [['a', 'r'], null],
      [['a', 'b', 'closed'], null],
    ];
    for (const [ids, enabled] of cases) {
      expect(added(menu(selecting(layers(), ...ids))), ids.join()).toEqual(
        enabled === null ? [] : [['context-join-paths', 'Join paths', 'Ctrl+J', enabled]],
      );
    }
  });

  it('joins them', () => {
    const editor = selecting(layers(), 'a', 'b');
    expect(pick(editor, menu(editor), 'context-join-paths')).toEqual([
      { type: 'runAction', action: 'joinPaths' },
    ]);
    expect(documentOf(editor).nodes.b).toBeUndefined();
    expect(editor.getSnapshot().selection).toEqual(['a']);
  });
});

describe('V177-A08 words and the optional input', () => {
  const two = () => documentWith({ a: drawn(OPEN), b: drawn(OPEN, RIGHT) });

  it('is Korean in a Korean editor', () => {
    for (const name of names) {
      expect(added(MENUS[name](editing(OPEN, 1), KO_MESSAGES))).toEqual([
        ['context-cut-path', '점에서 패스 자르기', null, true],
        ['context-join-points', '끝점 연결', 'Ctrl+J', false],
      ]);
      expect(added(MENUS[name](selecting(two(), 'a', 'b'), KO_MESSAGES))).toEqual([
        ['context-join-paths', '패스 연결', 'Ctrl+J', true],
      ]);
    }
  });

  it('shows the chord of a Mac', () => {
    const editor = editorOn(two(), 'mac');
    ok(editor, { type: 'setSelection', ids: ['a', 'b'] });
    expect(added(MENUS.canvas(editor))[0]![2]).toBe('⌘+J');
  });

  it('greys all three without the query', () => {
    const menus = (editor: Editor) => [
      contextMenuItems({ snapshot: editor.getSnapshot(), point: { x: 0, y: 0 } }),
      layerMenuItems(editor.getSnapshot(), () => undefined),
    ];
    for (const menu of [...menus(editing(OPEN, 0, 1, 2)), ...menus(editing(OPEN, 0, 2))]) {
      expect(added(menu).map((entry) => entry[3])).toEqual([false, false]);
    }
    for (const menu of menus(selecting(two(), 'a', 'b'))) {
      expect(added(menu).map((entry) => entry[3])).toEqual([false]);
    }
  });
});
