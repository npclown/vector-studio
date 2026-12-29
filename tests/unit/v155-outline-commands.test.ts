import { describe, expect, it } from 'vitest';
import type { Command, Editor, EditorEvent } from '../../packages/editor-core/src/index.js';
import { ok, outlineEditor } from '../support/v155-random-documents.js';
import { documentWith, rect, run, text } from '../support/v153-colours.js';

// V-155 contract (docs/plans/viz-v155-outline-view-pixel-grid-contract.md), V155-A01: the two
// session flags, their commands and queries. The actions and keys come with unit U2.

const DOCUMENT = documentWith({ r: rect(), t: text([run('ab', { r: 1, g: 0, b: 0, a: 1 })]) }, {});

const FLAGS = [
  {
    field: 'outlineView',
    start: false,
    path: '/enabled',
    set: (enabled: unknown) => ({ type: 'setOutlineView', enabled }) as Command,
  },
  {
    field: 'pixelGridVisible',
    start: true,
    path: '/visible',
    set: (visible: unknown) => ({ type: 'setPixelGridVisible', visible }) as Command,
  },
] as const;

const state = (editor: Editor) => {
  const { document, revision, selection, history, tool } = editor.getSnapshot();
  return { document, revision, selection, history, tool };
};

describe.each(FLAGS)('V155-A01 $field', ({ field, start, path, set }) => {
  const read = (editor: Editor) => [editor.query({ type: field }), editor.getSnapshot()[field]];

  it('starts at its default and raises one session event for each change', () => {
    const editor = outlineEditor(DOCUMENT);
    ok(editor, { type: 'setSelection', ids: ['r'] });
    const before = state(editor);
    const seen: EditorEvent[] = [];
    editor.subscribe((event) => seen.push(event));
    expect(read(editor)).toEqual([start, start]);
    const snapshot = editor.getSnapshot();
    expect(editor.execute(set(start))).toEqual({ ok: true, ids: [] });
    expect(seen).toEqual([]);
    expect(editor.getSnapshot()).toBe(snapshot);
    for (const value of [!start, start]) {
      expect(editor.execute(set(value))).toEqual({ ok: true, ids: [] });
      expect(read(editor)).toEqual([value, value]);
      expect(seen.splice(0)).toEqual([{ type: 'session', field }]);
    }
    expect(state(editor)).toEqual(before);
  });

  it.each([1, 'true', null, undefined, {}])('refuses %j', (value) => {
    const editor = outlineEditor(DOCUMENT);
    const failure = { ok: false, code: 'editor.invalid-command', path };
    expect(editor.execute(set(value))).toEqual(failure);
    expect(read(editor)).toEqual([start, start]);
  });

  it('is taken during a gesture and in text edit mode, and ends neither', () => {
    const editor = outlineEditor(DOCUMENT);
    const gesture = editor.beginGesture()!;
    expect(gesture.update({ type: 'setNodeProps', id: 'r', props: { opacity: 0.5 } })).toEqual(
      expect.objectContaining({ ok: true }),
    );
    ok(editor, set(!start));
    expect(gesture.active).toBe(true);
    gesture.cancel();
    expect(read(editor)).toEqual([!start, !start]);
    ok(editor, { type: 'enterTextEdit', id: 't', anchor: 1 });
    const { textEdit } = editor.getSnapshot();
    ok(editor, set(start));
    expect(editor.getSnapshot().textEdit).toEqual(textEdit);
    expect(textEdit).not.toBeNull();
    expect(read(editor)).toEqual([start, start]);
  });

  it('is kept across pages, undo and a load', () => {
    const editor = outlineEditor(DOCUMENT);
    ok(editor, { type: 'setNodeProps', id: 'r', props: { opacity: 0.5 } });
    ok(editor, set(!start));
    ok(editor, { type: 'undo' });
    ok(editor, { type: 'setActivePage', id: 'page-2' });
    ok(editor, { type: 'loadDocument', document: DOCUMENT });
    expect(read(editor)).toEqual([!start, !start]);
  });
});
