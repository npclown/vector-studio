// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md), V149-L0 (A04): the gesture that
// `Editor.beginGesture` gives a host's own controls.
import {
  createEditor,
  type Command,
  type Editor,
  type EditorEvent,
  type Extension,
  type InputEvent,
  type ToolGesture,
} from '@vector-studio/editor-core';
import { describe, expect, it } from 'vitest';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

const none = { shift: false, alt: false, ctrl: false, meta: false };
const BOX = { x: 0, y: 0, width: 100, height: 100 };
const fill = (r: number) => ({ r, g: 0, b: 0, a: 1 });

const ok = (editor: Editor, command: Command): readonly string[] => {
  const result = editor.execute(command);
  expect(result, command.type).toMatchObject({ ok: true });
  return result.ok ? result.ids : [];
};
const input = (editor: Editor, event: InputEvent) => editor.execute({ type: 'input', event });

function setup(extensions: readonly Extension[] = []) {
  const editor = createEditor({ extensions, textLayout: createFakeTextLayout() });
  const [a] = ok(editor, { type: 'createRectangle', frame: BOX });
  const [b] = ok(editor, { type: 'createRectangle', frame: { ...BOX, x: 200 } });
  ok(editor, { type: 'setStyle', ids: [a!, b!], style: { fill: fill(0) } });
  ok(editor, { type: 'setSelection', ids: [a!] });
  const red = (id: string) => {
    const node = editor.getSnapshot().document.nodes[id] as unknown as {
      fills: { paint: { r: number } }[];
    };
    return node.fills[0]!.paint.r;
  };
  const steps = () => editor.getSnapshot().history.undoDepth;
  const paint = (id: string, r: number) =>
    ({ type: 'setStyle', ids: [id], style: { fill: fill(r) } }) as const;
  return { editor, a: a!, b: b!, red, steps, paint };
}

describe('V149-A04 beginGesture (V149-L0)', () => {
  it('updates live, records one step on commit, and none on cancel or without a change', () => {
    const { editor, a, red, steps, paint } = setup();
    const start = steps();
    const first = editor.beginGesture()!;
    expect(first.update(paint(a, 0.2)).ok).toBe(true);
    expect(first.update(paint(a, 0.4)).ok).toBe(true);
    expect(red(a)).toBe(0.4);
    expect(steps()).toBe(start);
    const saved = editor.query({ type: 'committedDocument' }).nodes[a];
    expect(JSON.stringify(saved)).toContain('"r":0,');
    first.commit();
    expect(first.active).toBe(false);
    expect(steps()).toBe(start + 1);
    ok(editor, { type: 'undo' });
    expect(red(a)).toBe(0);
    ok(editor, { type: 'redo' });

    const second = editor.beginGesture()!;
    second.update(paint(a, 1));
    second.cancel();
    const third = editor.beginGesture()!;
    third.update(paint(a, 1));
    third.update(paint(a, 0.4));
    third.commit();
    expect(red(a)).toBe(0.4);
    expect(steps()).toBe(start + 1);
  });

  it('is refused during a gesture, a composition and a held press', () => {
    const { editor } = setup();
    const gesture = editor.beginGesture()!;
    expect(editor.beginGesture()).toBeNull();
    gesture.cancel();
    const down = { kind: 'pointerdown', point: { x: 900, y: 900 }, button: 0, modifiers: none };
    input(editor, down as InputEvent);
    expect(editor.beginGesture()).toBeNull();
    input(editor, { ...down, kind: 'pointerup' });
    editor.beginGesture()!.cancel();
    const [text] = ok(editor, {
      type: 'createText',
      frame: BOX,
      runs: [{ text: 'ab', family: 'Arial', size: 16, color: fill(0) }],
    });
    ok(editor, { type: 'enterTextEdit', id: text!, anchor: 2, focus: 2 });
    expect(input(editor, { kind: 'compositionstart' }).ok).toBe(true);
    expect(editor.beginGesture()).toBeNull();
  });

  it('a gesture that has ended changes nothing, also while another one runs', () => {
    const { editor, a, red, steps, paint } = setup();
    const gesture = editor.beginGesture()!;
    gesture.update(paint(a, 0.5));
    ok(editor, { type: 'setNodeProps', id: a, props: { opacity: 0.5 } });
    expect(gesture.active).toBe(false);
    expect(red(a)).toBe(0);
    const depth = steps();
    const other = editor.beginGesture()!;
    other.update(paint(a, 0.7));
    expect(gesture.active).toBe(false);
    expect(gesture.update(paint(a, 0.9))).toMatchObject({
      ok: false,
      code: 'editor.invalid-command',
    });
    gesture.cancel();
    gesture.commit();
    expect(other.active).toBe(true);
    expect(red(a)).toBe(0.7);
    other.commit();
    expect(steps()).toBe(depth + 1);
  });

  it.each<[string, (editor: Editor, b: string) => void]>([
    ['cancel', () => undefined],
    ['a command', (editor, b) => ok(editor, { type: 'deleteNodes', ids: [b] })],
    ['an undo', (editor) => ok(editor, { type: 'undo' })],
    ['a tool switch', (editor) => ok(editor, { type: 'setTool', tool: 'rectangle' })],
  ])('%s keeps a selection made meanwhile', (_, end) => {
    const { editor, a, b, red, paint } = setup();
    const [c] = ok(editor, { type: 'createRectangle', frame: { ...BOX, x: 400 } });
    ok(editor, { type: 'setSelection', ids: [a] });
    ok(editor, { type: 'setNodeProps', id: a, props: { opacity: 0.5 } });
    const gesture = editor.beginGesture()!;
    gesture.update(paint(a, 0.5));
    ok(editor, { type: 'setSelection', ids: [c!] });
    end(editor, b);
    gesture.cancel();
    expect(gesture.active).toBe(false);
    expect(red(a)).toBe(0);
    expect(editor.getSnapshot().selection).toEqual([c]);
  });

  it('a refused command, one without a change and an empty undo leave it running', () => {
    const { editor, a, red, paint } = setup();
    ok(editor, { type: 'loadDocument', document: editor.getSnapshot().document });
    const gesture = editor.beginGesture()!;
    gesture.update(paint(a, 0.5));
    expect(editor.execute({ type: 'undo' }).ok).toBe(false);
    expect(editor.execute({ type: 'deleteNodes', ids: ['gone'] }).ok).toBe(false);
    expect(gesture.active).toBe(true);
    // A canvas input that lost its pointer ends the canvas's press, not this gesture.
    input(editor, { kind: 'pointercancel' } as InputEvent);
    expect(gesture.active).toBe(true);
    expect(red(a)).toBe(0.5);
  });

  it('a command that ends it keeps a half-drawn path', () => {
    const { editor, a, paint } = setup();
    ok(editor, { type: 'setTool', tool: 'path' });
    for (const x of [500, 560]) {
      const point = { x, y: 500 };
      input(editor, { kind: 'pointerdown', point, button: 0, modifiers: none });
      input(editor, { kind: 'pointerup', point, button: 0, modifiers: none } as InputEvent);
    }
    const { overlay } = editor.getSnapshot();
    expect(overlay).not.toBeNull();
    const gesture = editor.beginGesture()!;
    gesture.update(paint(a, 0.5));
    ok(editor, paint(a, 0.6));
    expect(gesture.active).toBe(false);
    expect(editor.getSnapshot().overlay).toEqual(overlay);
  });

  it('holds events during a call, and a listener may end it there', () => {
    const { editor, a, paint } = setup();
    const gesture = editor.beginGesture()!;
    const causes: string[] = [];
    const stop = editor.subscribe((event: EditorEvent) => {
      if (event.type !== 'document') return;
      causes.push(event.cause);
      if (event.cause === 'gesture-update') ok(editor, paint(a, 0.8));
    });
    expect(gesture.update(paint(a, 0.5)).ok).toBe(true);
    expect(gesture.active).toBe(false);
    expect(causes).toEqual(['gesture-update', 'gesture-cancel', 'command']);
    stop();
  });

  it("an extension tool's gesture is inert meanwhile", () => {
    let last: ToolGesture | null = null;
    const { editor, a, red, paint } = setup([
      {
        id: 'ext.test',
        tools: [
          {
            id: 'ext.test.probe',
            input: (_, api) => {
              last = api.gesture;
              return true;
            },
            reset: () => undefined,
          },
        ],
      },
    ]);
    ok(editor, { type: 'setTool', tool: 'ext.test.probe' });
    const gesture = editor.beginGesture()!;
    gesture.update(paint(a, 0.5));
    input(editor, {
      kind: 'pointermove',
      point: { x: 1, y: 1 },
      modifiers: none,
    });
    const tool = last as ToolGesture | null;
    expect(tool!.active).toBe(true);
    expect(tool!.begin()).toBe(false);
    const refused = { ok: false, code: 'editor.gesture-active' };
    expect(tool!.update(paint(a, 1))).toMatchObject(refused);
    expect(tool!.replace([paint(a, 1)])).toMatchObject(refused);
    tool!.commit();
    tool!.cancel();
    expect(gesture.active).toBe(true);
    expect(red(a)).toBe(0.5);
    gesture.cancel();
    expect(tool!.begin()).toBe(true);
  });
});
