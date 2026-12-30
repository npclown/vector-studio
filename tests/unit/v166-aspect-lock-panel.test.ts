import type { DocumentV8 } from '@vector-studio/model';
import { EditorProvider, KO_MESSAGES, PropertyPanel, UiLocaleProvider } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEditor, type Editor } from '../../packages/editor-core/src/index.js';
import {
  aspectLockButton,
  selectedNodes,
  targetCommand,
  targetEditable,
  transformTarget,
  type TransformTarget,
} from '../../packages/ui/src/property-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { build, documentOf, nodeOf, ok, textOf } from '../support/v122-nested.js';
import { box, run, text } from '../support/v122-properties.js';

// V-166 contract (docs/plans/viz-v166-aspect-lock-contract.md), section 5 (V166-A06): W and H of a
// target locked in ratio, and the button. tests/v166-aspect-lock has the presses in the studio.

const LOCK = { aspectLock: true } as const;

function editorOn(specs: Parameters<typeof build>[0], selection: string[], more: object = {}) {
  const document = { ...build(specs), ...more } as unknown;
  const editor = createEditor({
    document: JSON.parse(JSON.stringify(document)) as DocumentV8,
    textLayout: createFakeTextLayout(),
  });
  ok(editor, { type: 'setSelection', ids: selection });
  return editor;
}
const nodesOf = (editor: Editor) =>
  selectedNodes(documentOf(editor), editor.getSnapshot().selection);
const targetOf = (editor: Editor): TransformTarget =>
  transformTarget(nodesOf(editor), editor.query({ type: 'handles' }), 'page-1')!;
const commandOf = (editor: Editor, key: 'width' | 'height', value: number) =>
  targetCommand(targetOf(editor), key, value);

/** Types `value` into W or H: one undo step, which undo takes back. */
function type(editor: Editor, key: 'width' | 'height', value: number) {
  const command = commandOf(editor, key, value);
  if (command === null) throw new Error(`no command for ${key}`);
  const before = textOf(editor);
  const depth = editor.getSnapshot().history.undoDepth;
  ok(editor, command);
  expect(editor.getSnapshot().history.undoDepth).toBe(depth + 1);
  ok(editor, { type: 'undo' });
  expect(textOf(editor)).toBe(before);
  ok(editor, { type: 'redo' });
}
const frameOf = (editor: Editor, id: string) => nodeOf(editor, id).frame;
function near(actual: object, wanted: object) {
  for (const [key, value] of Object.entries(wanted)) {
    expect((actual as Record<string, number>)[key], key).toBeCloseTo(value as number, 9);
  }
}

describe('V166-A06 one locked layer', () => {
  it('W and H each scale both axes, the top left corner staying', () => {
    const editor = editorOn({ r: { frame: box(10, 20, 200, 100), ...LOCK } }, ['r']);
    type(editor, 'width', 300);
    expect(frameOf(editor, 'r')).toEqual(box(10, 20, 300, 150));
    type(editor, 'height', 50);
    near(frameOf(editor, 'r'), box(10, 20, 100, 50));
  });

  it('a free layer changes on the typed axis alone', () => {
    const editor = editorOn({ r: { frame: box(10, 20, 200, 100) } }, ['r']);
    type(editor, 'width', 300);
    expect(frameOf(editor, 'r')).toEqual(box(10, 20, 300, 100));
    type(editor, 'height', 50);
    expect(frameOf(editor, 'r')).toEqual(box(10, 20, 300, 50));
  });

  it('a rotated layer keeps its turned corner', () => {
    const editor = editorOn({ r: { frame: box(10, 20, 200, 100), rotation: 0.5, ...LOCK } }, ['r']);
    const before = targetOf(editor).box;
    type(editor, 'width', 50);
    near(targetOf(editor).box, { x: before.x, y: before.y, width: 50, height: 25 });
    type(editor, 'height', 100);
    near(targetOf(editor).box, { x: before.x, y: before.y, width: 200, height: 100 });
  });

  it('a path scales by its curve box, which is inside its frame', () => {
    // The curve spans the lower three quarters of the frame.
    const path = {
      verbs: ['move', 'cubic'],
      points: [0, 1, 0, 0, 1, 0, 1, 1],
      fillRule: 'nonzero',
    };
    const editor = editorOn(
      { p: { type: 'path', path, frame: box(30, 40, 100, 80), rotation: 0.3, ...LOCK } },
      ['p'],
    );
    const before = targetOf(editor).box;
    expect(before.height).toBeCloseTo(60, 9);
    type(editor, 'height', 90);
    near(targetOf(editor).box, { x: before.x, y: before.y, width: 150, height: 90 });
    near(frameOf(editor, 'p'), { width: 150, height: 120 });
    type(editor, 'width', 50);
    near(targetOf(editor).box, { x: before.x, y: before.y, width: 50, height: 30 });
    near(frameOf(editor, 'p'), { width: 50, height: 40 });
  });

  it('takes the ratio from the size itself, not from the two decimals a field shows', () => {
    const editor = editorOn({ r: { frame: box(0, 0, 0.004, 1), ...LOCK } }, ['r']);
    type(editor, 'width', 0.008);
    near(frameOf(editor, 'r'), { width: 0.008, height: 2 });
  });

  it('a box of size 0 on the typed axis is as without the lock, and an axis of 0 stays 0', () => {
    const editor = editorOn({ r: { frame: box(0, 0, 100, 0), ...LOCK } }, ['r']);
    type(editor, 'width', 200);
    expect(frameOf(editor, 'r')).toEqual(box(0, 0, 200, 0));
    type(editor, 'height', 30);
    expect(frameOf(editor, 'r')).toEqual(box(0, 0, 200, 30));
  });

  it('0 makes both sizes 0, and then each axis takes a size by itself', () => {
    const editor = editorOn({ r: { frame: box(5, 6, 200, 100), ...LOCK } }, ['r']);
    type(editor, 'width', 0);
    expect(frameOf(editor, 'r')).toEqual(box(5, 6, 0, 0));
    type(editor, 'height', 40);
    expect(frameOf(editor, 'r')).toEqual(box(5, 6, 0, 40));
  });
});

describe('V166-A06 several layers', () => {
  const pair = (lock: object) => ({
    a: { frame: box(100, 100, 40, 20), ...lock },
    b: { frame: box(160, 130, 40, 70) },
  });

  it('one locked member scales all of them about the box’s top left corner', () => {
    const editor = editorOn(pair(LOCK), ['a', 'b']);
    type(editor, 'width', 200);
    near(frameOf(editor, 'a'), box(100, 100, 80, 40));
    near(frameOf(editor, 'b'), box(220, 160, 80, 140));
    type(editor, 'height', 50);
    near(frameOf(editor, 'a'), box(100, 100, 20, 10));
    near(frameOf(editor, 'b'), box(130, 115, 20, 35));
  });

  it('free ones change on the typed axis alone', () => {
    const editor = editorOn(pair({}), ['a', 'b']);
    type(editor, 'width', 200);
    expect(frameOf(editor, 'a')).toEqual(box(100, 100, 80, 20));
    expect(frameOf(editor, 'b')).toEqual(box(220, 130, 80, 70));
    type(editor, 'height', 50);
    expect(frameOf(editor, 'a')).toEqual(box(100, 100, 80, 10));
    expect(frameOf(editor, 'b')).toEqual(box(220, 115, 80, 35));
  });

  it('after 0 both fields are read-only', () => {
    const editor = editorOn(pair(LOCK), ['a', 'b']);
    type(editor, 'height', 0);
    for (const key of ['width', 'height'] as const) {
      expect(targetOf(editor).box[key]).toBe(0);
      expect(targetEditable(targetOf(editor), key)).toBe(false);
      expect(commandOf(editor, key, 10)).toBeNull();
    }
  });

  it('a rotated member keeps the fields read-only', () => {
    const { a, b } = pair(LOCK);
    const editor = editorOn({ a, b: { ...b, rotation: 1 } }, ['a', 'b']);
    expect(targetEditable(targetOf(editor), 'width')).toBe(false);
    expect(commandOf(editor, 'width', 10)).toBeNull();
  });
});

describe('V166-A06 what the command does after a typed size (P2)', () => {
  const AUTO = {
    ...{ direction: 'horizontal', gap: 0, padding: [0, 0, 0, 0] },
    ...{ primaryAlign: 'start', counterAlign: 'start' },
  };
  const inside = (layer: object) => ({
    f: {
      ...{ type: 'frame', frame: box(0, 0, 400, 200), autoLayout: AUTO },
      children: { r: { frame: box(0, 0, 100, 50), ...LOCK, ...layer } },
    },
  });

  it('a layer that fills ends fixed on both axes', () => {
    const fill = { layoutSizing: { horizontal: 'fill', vertical: 'fill' } };
    const editor = editorOn(inside({ ...fill, frame: box(0, 0, 400, 200) }), ['r']);
    type(editor, 'width', 200);
    expect(nodeOf(editor, 'r')).not.toHaveProperty('layoutSizing');
    expect(frameOf(editor, 'r')).toEqual(box(0, 0, 200, 100));
  });

  it('a frame that hugs ends fixed on both axes', () => {
    const editor = editorOn(
      {
        f: {
          ...{ type: 'frame', frame: box(0, 0, 100, 50), autoLayout: AUTO, ...LOCK },
          layoutSizing: { horizontal: 'hug', vertical: 'hug' },
          children: { r: { frame: box(0, 0, 100, 50) } },
        },
      },
      ['f'],
    );
    type(editor, 'height', 100);
    expect(nodeOf(editor, 'f')).not.toHaveProperty('layoutSizing');
    expect(frameOf(editor, 'f')).toEqual(box(0, 0, 200, 100));
  });

  it('a maximum width holds that axis alone', () => {
    const editor = editorOn(inside({ layoutLimits: { maxWidth: 110 } }), ['r']);
    type(editor, 'height', 100);
    expect(frameOf(editor, 'r')).toMatchObject({ width: 110, height: 100 });
  });

  it('a height given by a variable ends when W is typed', () => {
    const variables = {
      modes: [{ id: 'm', name: 'M' }],
      mode: 'm',
      items: [{ id: 'v', name: 'V', type: 'number', values: { m: 50 } }],
    };
    const bound = { frame: box(0, 0, 100, 50), bindings: { height: { variable: 'v' } } };
    const editor = editorOn({ r: { ...bound, ...LOCK } }, ['r'], { variables });
    type(editor, 'width', 200);
    expect(nodeOf(editor, 'r')).not.toHaveProperty('bindings');
    expect(frameOf(editor, 'r')).toEqual(box(0, 0, 200, 100));
  });

  it('a text ends its automatic height', () => {
    const words = text([run('aaaa aaaa', { family: 'Test' })], { sizing: 'autoHeight', ...LOCK });
    const editor = editorOn({ t: words }, ['t']);
    const { width, height } = frameOf(editor, 't');
    type(editor, 'width', width * 2);
    expect(nodeOf(editor, 't')).toMatchObject({ sizing: 'fixed' });
    near(frameOf(editor, 't'), { width: width * 2, height: height * 2 });
  });
});

describe('V166-A06 the button', () => {
  /** The button's tag and what it holds. */
  const button = (editor: Editor, messages?: typeof KO_MESSAGES) => {
    const html = renderToString(
      createElement(
        UiLocaleProvider,
        messages === undefined ? {} : { messages },
        createElement(EditorProvider, { editor }, createElement(PropertyPanel)),
      ),
    );
    const group = /<div data-testid="flip-buttons".*?<\/div>/su.exec(html)![0];
    expect([...group.matchAll(/data-testid="([^"]*)"/gu)].map(([, id]) => id)).toEqual([
      ...['flip-buttons', 'aspect-lock', 'flip-horizontal', 'flip-vertical'],
    ]);
    const [, tag, icon] = /(<button[^>]*data-testid="aspect-lock"[^>]*>)(.*?)<\/button>/su.exec(
      group,
    )!;
    const value = (name: string) => new RegExp(` ${name}="([^"]*)"`, 'u').exec(tag!)?.[1];
    expect(tag).not.toContain('disabled');
    expect(value('title')).toBe(value('aria-label'));
    return { name: value('aria-label'), pressed: value('aria-pressed'), icon };
  };
  const states = [
    ['none', [], false],
    ['some', ['a'], false],
    ['all', ['a', 'b'], true],
  ] as const;

  it.each(states)('with %s of the selected layers locked', (_name, locked, pressed) => {
    const lock = (id: string) => (locked.includes(id as never) ? LOCK : {});
    const editor = editorOn({ a: lock('a'), b: lock('b'), c: {} }, ['a', 'b']);
    const english = button(editor);
    expect(english).toMatchObject({
      name: pressed ? 'Unlock aspect ratio' : 'Lock aspect ratio',
      pressed: String(pressed),
    });
    // The closed lock's shackle comes down on both sides, the open one's on one.
    expect(english.icon!.includes('10.5 5 V7')).toBe(pressed);
    expect(button(editor, KO_MESSAGES)).toEqual({
      ...english,
      name: pressed ? '가로세로 비율 잠금 해제' : '가로세로 비율 잠그기',
    });

    const { command } = aspectLockButton(nodesOf(editor));
    expect(command).toEqual({ type: 'setAspectLock', ids: ['a', 'b'], lock: !pressed });
    ok(editor, command);
    expect(['a', 'b'].map((id) => nodeOf(editor, id).aspectLock === true)).toEqual([
      ...[!pressed, !pressed],
    ]);
    expect(nodeOf(editor, 'c')).not.toHaveProperty('aspectLock');
  });

  it('shows the selected layer’s lock, not another one’s', () => {
    const editor = editorOn({ a: LOCK, b: {} }, ['b']);
    expect(button(editor).pressed).toBe('false');
    ok(editor, { type: 'setSelection', ids: ['a'] });
    expect(button(editor).pressed).toBe('true');
  });
});
