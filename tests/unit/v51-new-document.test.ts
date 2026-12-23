import path from 'node:path';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type DocumentV8,
  type Editor,
  type EditorEvent,
} from '@vector-studio/editor-core';
import { OBJECT_STORE_NAME } from '@vector-studio/persistence-idb';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';

// V-51 (docs/plans/viz-v51-new-document-contract.md): what counts as a blank document (V51-A1),
// starting a new one (V51-A2) and what happens to the stored work (V51-A3).

const root = path.resolve(import.meta.dirname, '../..');

type Result = Readonly<{ ok: true }> | Readonly<{ ok: false; code: string; path: string }>;
type Session = Readonly<{
  ready: Promise<void>;
  status(): unknown;
  flush(): Promise<void>;
  overwrite(): Promise<void>;
  dispose(): void;
}>;
const { isBlankDocument, startNewDocument } = (await import(
  path.join(root, 'apps/next-host/src/v51-new-document.ts')
)) as {
  isBlankDocument: (document: DocumentV8) => boolean;
  startNewDocument: (editor: Editor) => Result;
};
const host = (await import(path.join(root, 'apps/next-host/src/m5-persistence.ts'))) as {
  saveFileText(editor: Editor): string;
  attachPersistence(
    editor: Editor,
    options: { indexedDB: IDBFactory; databaseName: string },
  ): Session;
};

const ORIGIN = { position: { x: 0, y: 0 }, zoom: 1 };
const AWAY = { position: { x: 300, y: -40 }, zoom: 4 };

function ok(editor: Editor, command: Command): readonly string[] {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const rect = (editor: Editor): string =>
  ok(editor, { type: 'createRectangle', frame: { x: 0, y: 0, width: 10, height: 10 } })[0]!;
const documentOf = (editor: Editor): DocumentV8 => editor.getSnapshot().document;

describe('V51-A1 a blank document', () => {
  const blank = documentOf(createEditor());
  const page = blank.pages[0]!;
  const black = { r: 0, g: 0, b: 0, a: 1 };

  it('is what a new editor starts with, whatever its IDs', () => {
    expect(isBlankDocument(blank)).toBe(true);
    expect(isBlankDocument(documentOf(createEditor({ ids: createCounterIdSource('n') })))).toBe(
      true,
    );
  });

  const drawn = createEditor();
  rect(drawn);
  it.each<[string, unknown]>([
    ['a node', documentOf(drawn)],
    ['a second page', { ...blank, pages: [page, { ...page, id: 'p2', name: 'Page 2' }] }],
    ['a renamed page', { ...blank, pages: [{ ...page, name: 'Cover' }] }],
    ['a background', { ...blank, pages: [{ ...page, background: black }] }],
    ['guides', { ...blank, pages: [{ ...page, guides: [{ axis: 'x', position: 5 }] }] }],
    ['a canvas grid', { ...blank, pages: [{ ...page, grid: { size: 8, color: black } }] }],
    ['a colour style', { ...blank, colorStyles: [{ id: 's', name: 'Ink' }] }],
    ['a variable', { ...blank, variables: { modes: [], variables: [] } }],
    ['an image', { ...blank, images: { i: {} } }],
  ])('is not one with %s', (_name, document) => {
    expect(isBlankDocument(document as DocumentV8)).toBe(false);
  });
});

describe('V51-A2 starting a new document', () => {
  it('leaves a blank page, nothing selected, no history and the camera at the origin', () => {
    const editor = createEditor();
    rect(editor);
    ok(editor, { type: 'addPage' });
    ok(editor, { type: 'setActivePage', id: documentOf(editor).pages[1]!.id });
    ok(editor, { type: 'setSelection', ids: [rect(editor)] });
    ok(editor, { type: 'setViewport', camera: AWAY });
    expect(startNewDocument(editor)).toMatchObject({ ok: true });
    const snapshot = editor.getSnapshot();
    expect(isBlankDocument(snapshot.document)).toBe(true);
    expect(snapshot.activePage).toBe(snapshot.document.pages[0]!.id);
    expect(snapshot.selection).toEqual([]);
    expect(editor.query({ type: 'history' })).toEqual({ undoDepth: 0, redoDepth: 0 });
    expect(snapshot.viewport).toEqual(ORIGIN);
    // The new document can be drawn on.
    const id = rect(editor);
    expect(documentOf(editor).nodes[id]).toBeDefined();
  });

  it('keeps a blank document and its redo step, and only resets the camera', () => {
    const editor = createEditor();
    rect(editor);
    ok(editor, { type: 'undo' });
    ok(editor, { type: 'setViewport', camera: AWAY });
    const events: EditorEvent[] = [];
    editor.subscribe((event) => events.push(event));
    expect(startNewDocument(editor)).toMatchObject({ ok: true });
    expect(events.filter((event) => event.type === 'document')).toEqual([]);
    expect(editor.query({ type: 'history' })).toMatchObject({ redoDepth: 1 });
    expect(editor.getSnapshot().viewport).toEqual(ORIGIN);
  });

  it('returns a refused load and changes nothing', () => {
    const editor = createEditor();
    rect(editor);
    ok(editor, { type: 'setViewport', camera: AWAY });
    const before = editor.getSnapshot();
    const refusing = Object.create(editor, {
      execute: {
        value: (command: Command) =>
          command.type === 'loadDocument'
            ? { ok: false, code: 'document.invalid', path: '/pages' }
            : editor.execute(command),
      },
    }) as Editor;
    expect(startNewDocument(refusing)).toEqual({
      ok: false,
      code: 'document.invalid',
      path: '/document/pages',
    });
    expect(editor.getSnapshot()).toBe(before);
  });
});

describe('V51-A3 the stored work', () => {
  const DB = 'v51';
  const attach = (factory: IDBFactory, editor = createEditor()) => ({
    editor,
    session: host.attachPersistence(editor, { indexedDB: factory, databaseName: DB }),
  });
  /** Reads the entry, or replaces it with `value` first. */
  const entry = (factory: IDBFactory, value?: string) =>
    new Promise<unknown>((resolve, reject) => {
      const opening = factory.open(DB, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(OBJECT_STORE_NAME);
      opening.onsuccess = () => {
        const entries = opening.result
          .transaction(OBJECT_STORE_NAME, 'readwrite')
          .objectStore(OBJECT_STORE_NAME);
        if (value !== undefined) entries.put(value, 'default');
        const read = entries.get('default');
        read.onsuccess = () => {
          opening.result.close();
          resolve(read.result);
        };
        read.onerror = () => reject(new Error(String(read.error)));
      };
    });
  const drawnText = () => {
    const editor = createEditor();
    rect(editor);
    return host.saveFileText(editor);
  };

  it('becomes the new document, which the next session restores', async () => {
    const factory = new IDBFactory();
    await entry(factory, drawnText());
    const first = attach(factory);
    await first.session.ready;
    expect(isBlankDocument(documentOf(first.editor))).toBe(false);
    startNewDocument(first.editor);
    await first.session.flush();
    first.session.dispose();
    const second = attach(factory);
    await second.session.ready;
    expect(second.session.status()).toEqual({ state: 'restored' });
    expect(isBlankDocument(documentOf(second.editor))).toBe(true);
    second.session.dispose();
  });

  it.each(['write', 'restore'])('stays in a %s conflict until asked', async (stage) => {
    const factory = new IDBFactory();
    const stored = drawnText();
    if (stage === 'restore') await entry(factory, stored);
    const { editor, session } = attach(factory);
    if (stage === 'restore') rect(editor);
    await session.ready;
    if (stage === 'write') {
      await entry(factory, stored);
      rect(editor);
      rect(editor);
      await session.flush();
    }
    const conflict = { state: 'error', stage, code: 'persistence.conflict' };
    expect(session.status()).toMatchObject(conflict);
    startNewDocument(editor);
    await session.flush();
    expect(session.status()).toMatchObject(conflict);
    expect(await entry(factory)).toBe(stored);
    await session.overwrite();
    expect(await entry(factory)).toBe(host.saveFileText(editor));
    expect(isBlankDocument(documentOf(editor))).toBe(true);
    session.dispose();
  });

  it('stays when it could not be restored', async () => {
    const factory = new IDBFactory();
    await entry(factory, 'not json');
    const { editor, session } = attach(factory);
    await session.ready;
    rect(editor);
    startNewDocument(editor);
    await session.flush();
    expect(session.status()).toMatchObject({ state: 'error', stage: 'restore' });
    expect(await entry(factory)).toBe('not json');
    session.dispose();
  });
});
