import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  createEditor,
  type Command,
  type DocumentV8,
  type Editor,
} from '@vector-studio/editor-core';
import { listDocumentKeys, OBJECT_STORE_NAME } from '@vector-studio/persistence-idb';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as RecordsModule from '../../apps/next-host/src/v66-file-records';
import type * as FilesModule from '../../apps/next-host/src/v66-stored-files';

// V-66 (docs/plans/viz-v66-stored-files-contract.md): the key list (V66-A1), what a page load opens
// (A2, A3), the last view (A4), changing files (A5) and naming and deleting them (A6). V-76
// (docs/plans/viz-v76-file-names-contract.md): file names (V76-A1) and undoing a delete (V76-A2).

const root = path.resolve(import.meta.dirname, '../..');
const { createFileRecords } = (await import(
  path.join(root, 'apps/next-host/src/v66-file-records.ts')
)) as typeof RecordsModule;
const { attachStoredFiles, downloadName, openedName } = (await import(
  path.join(root, 'apps/next-host/src/v66-stored-files.ts')
)) as typeof FilesModule;
const { saveFileText } = (await import(
  path.join(root, 'apps/next-host/src/m5-persistence.ts')
)) as { saveFileText: (editor: Editor) => string };

type Files = FilesModule.StoredFiles;
const DB = 'v66';
const ORIGIN = { position: { x: 0, y: 0 }, zoom: 1 };
const AWAY = { position: { x: 300, y: -40 }, zoom: 4 };
const PREFIX = 'vector-studio-next-host:file:';

function ok(editor: Editor, command: Command): readonly string[] {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const draw = (editor: Editor, x = 0) =>
  ok(editor, { type: 'createRectangle', frame: { x, y: 0, width: 10, height: 10 } })[0]!;
const documentOf = (editor: Editor): DocumentV8 => editor.getSnapshot().document;
const count = (editor: Editor) => Object.keys(documentOf(editor).nodes).length;
const viewOf = (editor: Editor) => editor.getSnapshot().viewport;
const drawnText = (shapes = 1) => {
  const editor = createEditor();
  for (let index = 0; index < shapes; index += 1) draw(editor, index * 20);
  return saveFileText(editor);
};
const shapesIn = (text: unknown) =>
  Object.keys((JSON.parse(text as string) as { document: DocumentV8 }).document.nodes).length;

function storage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}
const blocked = (): never => {
  throw new Error('SecurityError');
};

/** Runs `use` on the entries; the database is created when absent. */
function entries<T>(factory: IDBFactory, use: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const opening = factory.open(DB, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(OBJECT_STORE_NAME);
    opening.onsuccess = () => {
      const tx = opening.result.transaction(OBJECT_STORE_NAME, 'readwrite');
      const request = use(tx.objectStore(OBJECT_STORE_NAME));
      tx.oncomplete = () => {
        opening.result.close();
        resolve(request.result);
      };
      tx.onerror = () => reject(new Error(String(tx.error)));
    };
  });
}

const open: Files[] = [];
afterEach(() => {
  open.splice(0).forEach((files) => files.dispose());
  vi.restoreAllMocks();
});

/** One browser: its database and `localStorage`; `tab()` loads the page in a tab. */
function browser() {
  const factory = new IDBFactory();
  const local = storage();
  let clock = 1000;
  const put = (key: string, value: unknown) => entries(factory, (store) => store.put(value, key));
  const get = (key: string) => entries<unknown>(factory, (store) => store.get(key));
  const attach = (
    session = storage(),
    options: { records?: RecordsModule.FileRecords; editor?: Editor } = {},
  ) => {
    const editor = options.editor ?? createEditor();
    const names: string[] = [];
    const files = attachStoredFiles(editor, {
      indexedDB: factory,
      databaseName: DB,
      records:
        options.records ??
        createFileRecords(
          () => local,
          () => session,
        ),
      onName: (name) => names.push(name),
      now: () => (clock += 1000),
    });
    open.push(files);
    return { editor, files, session, names };
  };
  const tab = async (...args: Parameters<typeof attach>) => {
    const attached = attach(...args);
    await attached.files.ready;
    return attached;
  };
  const listed = async (files: Files) => {
    const result = await files.list();
    if (!result.ok) throw new Error(result.code);
    return result.files;
  };
  const currentKey = async (files: Files) =>
    (await listed(files)).find((file) => file.current)!.key;
  return { factory, local, put, get, attach, tab, listed, currentKey };
}

/** Two stored files with one and two shapes; the tab shows the second. */
async function twoFiles() {
  const page = browser();
  const tab = await page.tab();
  draw(tab.editor);
  await tab.files.flush();
  expect(await tab.files.create()).toEqual({ ok: true });
  draw(tab.editor);
  draw(tab.editor, 20);
  await tab.files.flush();
  return { page, tab, first: 'default', second: await page.currentKey(tab.files) };
}

describe('V66-A1 listDocumentKeys', () => {
  const at = (indexedDB: IDBFactory) => listDocumentKeys({ indexedDB, databaseName: DB });

  it('lists string keys in order, and nothing for a new database', async () => {
    const { factory, put } = browser();
    expect(await at(factory)).toEqual({ ok: true, keys: [] });
    await put('b', 'x');
    await put('a', 3);
    await entries(factory, (store) => store.put('x', 7));
    expect(await at(factory)).toEqual({ ok: true, keys: ['a', 'b'] });
  });

  it('reports a missing factory and a failed read', async () => {
    const unavailable = { ok: false, code: 'persistence.unavailable', path: '' };
    expect(await listDocumentKeys({ databaseName: DB })).toEqual(unavailable);
    const factory = new IDBFactory();
    // A database at this version without the object store.
    await new Promise<void>((resolve) => {
      const opening = factory.open(DB, 1);
      opening.onsuccess = () => {
        opening.result.close();
        resolve();
      };
    });
    expect(await at(factory)).toEqual({ ok: false, code: 'persistence.read-failed', path: '' });
  });
});

describe('V66-A2 work saved before this change', () => {
  it('is restored unchanged and listed as "Untitled"', async () => {
    const page = browser();
    const text = drawnText();
    await page.put('default', text);
    const { files, editor, names } = await page.tab();
    expect(files.status()).toEqual({ state: 'restored' });
    expect(count(editor)).toBe(1);
    expect(viewOf(editor)).toEqual(ORIGIN);
    await files.flush();
    expect(await page.get('default')).toBe(text);
    expect(names).toEqual(['Untitled']);
    expect(await page.listed(files)).toMatchObject([
      { key: 'default', name: 'Untitled', current: true, stored: true },
    ]);
  });

  it.each([
    'not json',
    'null',
    '[]',
    '{"name":3,"used":"x","camera":{"position":{"x":"1"},"zoom":2}}',
    '{"name":"","camera":{"position":null,"zoom":0}}',
  ])('is found with the record %s', async (record) => {
    const page = browser();
    await page.put('default', drawnText());
    await page.put('other', drawnText(2));
    page.local.setItem(`${PREFIX}default`, record);
    const { files, editor } = await page.tab();
    expect(count(editor)).toBe(1);
    expect(viewOf(editor)).toEqual(ORIGIN);
    expect((await page.listed(files)).map((file) => file.name)).toEqual(['Untitled', 'Untitled']);
  });

  it('is found when the browser blocks the storages', async () => {
    const page = browser();
    await page.put('default', drawnText());
    const { files, editor } = await page.tab(storage(), {
      records: createFileRecords(blocked, blocked),
    });
    expect(count(editor)).toBe(1);
    expect(files.rename('default', 'Logo')).toMatchObject({ code: 'file.name-not-saved' });
    expect(await files.create()).toEqual({ ok: true });
    expect(await page.listed(files)).toHaveLength(2);
  });

  it('keeps the name another tab gave it when this one records a view', async () => {
    const page = browser();
    await page.put('default', drawnText());
    const one = await page.tab();
    const two = await page.tab();
    ok(one.editor, { type: 'setViewport', camera: AWAY });
    expect(two.files.rename('default', 'Logo')).toEqual({ ok: true });
    await one.files.flush();
    expect(JSON.parse(page.local.getItem(`${PREFIX}default`)!)).toMatchObject({
      name: 'Logo',
      camera: AWAY,
    });
  });
});

describe('V66-A3 the file a page load opens', () => {
  it("is the tab's own, then the last used, then default, then any", async () => {
    const page = browser();
    await page.put('a', drawnText(1));
    await page.put('b', drawnText(2));
    const own = storage();
    const shapes = async (session = storage()) => {
      const { files, editor } = await page.tab(session);
      files.dispose();
      return count(editor);
    };
    // No record and no `default`: any other entry.
    expect(await shapes()).toBe(1);
    page.local.items.clear();
    await page.put('default', drawnText(3));
    expect(await shapes()).toBe(3);
    page.local.setItem(`${PREFIX}b`, '{"used":9000000}');
    expect(await shapes(own)).toBe(2);
    page.local.setItem(`${PREFIX}a`, '{"used":9900000}');
    expect(await shapes()).toBe(1);
    // The first tab stays on `b`, until that is deleted elsewhere.
    expect(await shapes(own)).toBe(2);
    await entries(page.factory, (store) => store.delete('b'));
    expect(await shapes(own)).toBe(1);
  });

  it('lets two tabs work on two files', async () => {
    const { page, tab, first, second } = await twoFiles();
    const other = await page.tab();
    expect(await other.files.open(first)).toEqual({ ok: true });
    draw(other.editor, 40);
    draw(tab.editor, 40);
    await Promise.all([other.files.flush(), tab.files.flush()]);
    expect([tab.files.status().state, other.files.status().state]).toEqual(['saved', 'saved']);
    expect(shapesIn(await page.get(first))).toBe(2);
    expect(shapesIn(await page.get(second))).toBe(3);
  });

  it('keeps an edit made while the files are listed, and counts it as unsaved', async () => {
    const page = browser();
    const text = drawnText(2);
    await page.put('default', text);
    const { files, editor } = page.attach();
    expect(files.status()).toEqual({ state: 'restoring' });
    expect(files.unsaved()).toBe(false);
    draw(editor);
    expect(files.unsaved()).toBe(true);
    await files.ready;
    expect(files.status()).toMatchObject({ stage: 'restore', code: 'persistence.conflict' });
    expect(count(editor)).toBe(1);
    expect(await page.get('default')).toBe(text);
  });

  it('attaches nothing once disposed, during the listing or a change', async () => {
    const page = browser();
    await page.put('default', drawnText());
    const early = page.attach();
    early.files.dispose();
    await early.files.ready;
    expect(count(early.editor)).toBe(0);
    const late = await page.tab();
    const making = late.files.create();
    late.files.dispose();
    expect(await making).toMatchObject({ code: 'file.busy' });
    expect(count(late.editor)).toBe(1);
    expect(await listDocumentKeys({ indexedDB: page.factory, databaseName: DB })).toEqual({
      ok: true,
      keys: ['default'],
    });
  });
});

describe('V66-A4 the last view', () => {
  it('comes back for each file, without waiting for the timer', async () => {
    const { page, tab, first, second } = await twoFiles();
    ok(tab.editor, { type: 'setViewport', camera: AWAY });
    // Leaving the file at once records its view under its own key.
    await tab.files.open(first);
    expect(viewOf(tab.editor)).toEqual(ORIGIN);
    const near = { position: { x: 5, y: 6 }, zoom: 2 };
    ok(tab.editor, { type: 'setViewport', camera: near });
    await tab.files.open(second);
    expect(viewOf(tab.editor)).toEqual(AWAY);
    await tab.files.open(first);
    expect(viewOf(tab.editor)).toEqual(near);
    ok(tab.editor, { type: 'setViewport', camera: AWAY });
    void tab.files.flush();
    const reloaded = await page.tab(tab.session);
    expect(viewOf(reloaded.editor)).toEqual(AWAY);
    expect(reloaded.files.unsaved()).toBe(false);
  });

  it('is recorded a moment after the camera moves', async () => {
    const { page, tab, second } = await twoFiles();
    ok(tab.editor, { type: 'setViewport', camera: AWAY });
    await expect
      .poll(() => JSON.parse(page.local.getItem(PREFIX + second)!) as unknown)
      .toMatchObject({ camera: AWAY });
  });

  it('survives a restore that fails', async () => {
    const page = browser();
    await page.put('default', 'not json');
    const record = JSON.stringify({ name: 'Logo', camera: AWAY });
    page.local.setItem(`${PREFIX}default`, record);
    const { files, editor } = await page.tab();
    expect(viewOf(editor)).toEqual(ORIGIN);
    ok(editor, { type: 'setViewport', camera: { ...ORIGIN, zoom: 2 } });
    await files.flush();
    expect(page.local.getItem(`${PREFIX}default`)).toBe(record);
  });
});

describe('V-128 the last page', () => {
  /** `twoFiles` with a second, saved page in the second file; the first page is on screen. */
  async function twoPages() {
    const files = await twoFiles();
    const { editor } = files.tab;
    const firstPage = editor.getSnapshot().activePage;
    const [secondPage] = ok(editor, { type: 'addPage' });
    ok(editor, { type: 'setActivePage', id: firstPage });
    await files.tab.files.flush();
    return { ...files, firstPage, secondPage: secondPage! };
  }
  const pageOf = (editor: Editor) => editor.getSnapshot().activePage;

  it('comes back after a reload before the save, and is not unsaved work', async () => {
    const { page, tab, second, firstPage, secondPage } = await twoPages();
    const entry = await page.get(second);
    ok(tab.editor, { type: 'setActivePage', id: secondPage });
    expect(tab.files.unsaved()).toBe(false);
    // The save has not run: the entry still names the page before.
    expect(await page.get(second)).toBe(entry);
    expect(JSON.parse(entry as string)).toMatchObject({ lastOpenPageId: firstPage });
    const reloaded = await page.tab(tab.session);
    expect(pageOf(reloaded.editor)).toBe(secondPage);
    expect(reloaded.files.status()).toEqual({ state: 'restored' });
    expect(reloaded.files.unsaved()).toBe(false);
    expect(reloaded.editor.query({ type: 'history' })).toEqual({ undoDepth: 0, redoDepth: 0 });
  });

  it('comes back with its view, for each file opened from the list', async () => {
    const { page, tab, first, second, secondPage } = await twoPages();
    await tab.files.open(first);
    // As after a reload that kept the page out of the entry.
    const record = JSON.parse(page.local.getItem(PREFIX + second)!) as object;
    page.local.setItem(
      PREFIX + second,
      JSON.stringify({ ...record, page: secondPage, camera: AWAY }),
    );
    await tab.files.open(second);
    expect(pageOf(tab.editor)).toBe(secondPage);
    expect(viewOf(tab.editor)).toEqual(AWAY);
  });

  it('stays with its own file when the list opens another', async () => {
    const { page, tab, first, second, secondPage } = await twoPages();
    ok(tab.editor, { type: 'setActivePage', id: secondPage });
    await tab.files.open(first);
    expect(JSON.parse(page.local.getItem(PREFIX + second)!)).toMatchObject({ page: secondPage });
    await tab.files.open(second);
    expect(pageOf(tab.editor)).toBe(secondPage);
  });

  it('follows the page shown after the active one is removed', async () => {
    const { page, tab, firstPage, secondPage } = await twoPages();
    ok(tab.editor, { type: 'setActivePage', id: secondPage });
    ok(tab.editor, { type: 'removePage', id: secondPage });
    await tab.files.flush();
    expect(pageOf((await page.tab(tab.session)).editor)).toBe(firstPage);
  });

  it.each(['gone', 7, ''])('falls back to the saved page for the record %j', async (recorded) => {
    const { page, tab, first, second, firstPage } = await twoPages();
    const text = JSON.stringify({ page: recorded, camera: AWAY });
    page.local.setItem(PREFIX + second, text);
    const reloaded = await page.tab(tab.session);
    expect(pageOf(reloaded.editor)).toBe(firstPage);
    expect(viewOf(reloaded.editor)).toEqual(AWAY);
    await reloaded.files.open(first);
    page.local.setItem(PREFIX + second, text);
    expect(await reloaded.files.open(second)).toEqual({ ok: true });
    expect(pageOf(reloaded.editor)).toBe(firstPage);
  });

  it('is written with the first save, over what the record said before', async () => {
    const page = browser();
    page.local.setItem(`${PREFIX}default`, '{"page":"old"}');
    const { editor, files, session } = await page.tab();
    draw(editor);
    const [added] = ok(editor, { type: 'addPage' });
    ok(editor, { type: 'setActivePage', id: added! });
    expect(JSON.parse(page.local.getItem(`${PREFIX}default`)!)).toEqual({ page: 'old' });
    await files.flush();
    expect(JSON.parse(page.local.getItem(`${PREFIX}default`)!)).toMatchObject({ page: added });
    expect(pageOf((await page.tab(session)).editor)).toBe(added);
  });

  it('is not recorded once a newer version has saved the file', async () => {
    const { page, tab, second, secondPage } = await twoPages();
    const newer = JSON.parse((await page.get(second)) as string) as { envelopeVersion: number };
    await page.put(second, JSON.stringify({ ...newer, envelopeVersion: 99 }));
    draw(tab.editor, 60);
    await tab.files.flush();
    expect(tab.files.attached()).toBe(false);
    const record = page.local.getItem(PREFIX + second);
    ok(tab.editor, { type: 'setActivePage', id: secondPage });
    expect(page.local.getItem(PREFIX + second)).toBe(record);
  });

  it('is not recorded after a restore that failed', async () => {
    const page = browser();
    await page.put('default', 'not json');
    const record = JSON.stringify({ name: 'Logo', page: 'theirs' });
    page.local.setItem(`${PREFIX}default`, record);
    const { editor } = await page.tab();
    const [added] = ok(editor, { type: 'addPage' });
    ok(editor, { type: 'setActivePage', id: added! });
    expect(page.local.getItem(`${PREFIX}default`)).toBe(record);
  });
});

describe('V66-A5 changing files', () => {
  it('keeps the file left, with an edit still pending, and clears undo', async () => {
    const { page, tab, first, second } = await twoFiles();
    draw(tab.editor, 40);
    const left = saveFileText(tab.editor);
    expect(await tab.files.open(first)).toEqual({ ok: true });
    expect(await page.get(second)).toBe(left);
    expect(count(tab.editor)).toBe(1);
    expect(tab.editor.query({ type: 'history' })).toEqual({ undoDepth: 0, redoDepth: 0 });
    expect(tab.files.status()).toEqual({ state: 'restored' });
    // Later edits go to the opened file alone.
    draw(tab.editor, 60);
    await tab.files.flush();
    expect(shapesIn(await page.get(first))).toBe(2);
    expect(await page.get(second)).toBe(left);
  });

  it.each(['open', 'create', 'openText'] as const)(
    'loses no edit made at any moment of %s',
    async (kind) => {
      for (let turns = 0; turns < 60; turns += 6) {
        const { page, tab, first, second } = await twoFiles();
        const changing =
          kind === 'open'
            ? tab.files.open(first)
            : kind === 'create'
              ? tab.files.create()
              : tab.files.openText(drawnText(), 'a.json');
        let done = false;
        void changing.then(() => (done = true));
        for (let turn = 0; turn < turns && !done; turn += 1) {
          await new Promise((resolve) => setImmediate(resolve));
        }
        const before = !done;
        draw(tab.editor, 80);
        expect(await changing).toEqual({ ok: true });
        await tab.files.flush();
        const shown = await page.currentKey(tab.files);
        expect(shown).not.toBe(second);
        expect(shapesIn(await page.get(second))).toBe(before ? 3 : 2);
        expect(shapesIn(await page.get(shown))).toBe(count(tab.editor));
        tab.files.dispose();
      }
    },
  );

  it('stores a new file at once, under a free name', async () => {
    const { page, tab, second } = await twoFiles();
    expect(tab.names.at(-1)).toBe('Untitled 2');
    await tab.files.create();
    expect(tab.files.unsaved()).toBe(true);
    await tab.files.flush();
    expect(tab.files.unsaved()).toBe(false);
    expect(tab.names.at(-1)).toBe('Untitled 3');
    const key = await page.currentKey(tab.files);
    expect(key).not.toBe(second);
    expect(shapesIn(await page.get(key))).toBe(0);
    // A blank file is not made twice.
    ok(tab.editor, { type: 'setViewport', camera: AWAY });
    expect(await tab.files.create()).toEqual({ ok: true });
    expect(viewOf(tab.editor)).toEqual(ORIGIN);
    expect(await page.listed(tab.files)).toHaveLength(3);
    const reloaded = await page.tab(tab.session);
    expect(count(reloaded.editor)).toBe(0);
  });

  it('stores an opened text as a file named after it', async () => {
    const { page, tab } = await twoFiles();
    ok(tab.editor, { type: 'setViewport', camera: AWAY });
    expect(await tab.files.openText(drawnText(5), 'Logo.vstudio.json')).toEqual({ ok: true });
    expect(tab.files.unsaved()).toBe(true);
    expect(viewOf(tab.editor)).toEqual(ORIGIN);
    await tab.files.flush();
    expect(tab.names.at(-1)).toBe('Logo');
    expect(shapesIn(await page.get(await page.currentKey(tab.files)))).toBe(5);
    expect(await page.listed(tab.files)).toHaveLength(3);
  });

  it('keeps an opened text on screen, unsaved, when its first write fails', async () => {
    const { page, tab, second } = await twoFiles();
    const kept = await page.get(second);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    put.mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(await tab.files.openText(drawnText(5), 'Big.json')).toEqual({ ok: true });
    await tab.files.flush();
    expect(tab.files.status()).toMatchObject({ code: 'persistence.write-failed' });
    expect(tab.files.unsaved()).toBe(true);
    expect(count(tab.editor)).toBe(5);
    expect(await page.listed(tab.files)).toContainEqual(
      expect.objectContaining({ name: 'Big', current: true, stored: false }),
    );
    put.mockRestore();
    expect(await page.get(second)).toBe(kept);
    // A reload opens a file that has an entry.
    expect(count((await page.tab(tab.session)).editor)).toBe(2);
  });

  it('asks before unsaved work is left, and the other version stays', async () => {
    const { page, tab, first, second } = await twoFiles();
    const theirs = drawnText(7);
    await page.put(second, theirs);
    draw(tab.editor, 40);
    const mine = documentOf(tab.editor);
    for (const change of [
      (leaving?: DocumentV8) => tab.files.open(first, leaving),
      (leaving?: DocumentV8) => tab.files.create(leaving),
      (leaving?: DocumentV8) => tab.files.openText(drawnText(), 'a.json', leaving),
    ]) {
      expect(await change()).toEqual({ ok: false, code: 'file.unsaved', document: mine });
    }
    expect(documentOf(tab.editor)).toBe(mine);
    expect(tab.files.attached()).toBe(true);
    // Agreeing covers that document only.
    draw(tab.editor, 60);
    expect(await tab.files.open(first, mine)).toMatchObject({ code: 'file.unsaved' });
    // The chosen file was saved elsewhere while the question was open: the newer version opens.
    await page.put(first, drawnText(4));
    expect(await tab.files.open(first, documentOf(tab.editor))).toEqual({ ok: true });
    expect(count(tab.editor)).toBe(4);
    expect(await page.get(second)).toBe(theirs);
  });

  it('asks after a refused write, too', async () => {
    const { tab, first } = await twoFiles();
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    draw(tab.editor, 40);
    expect(await tab.files.open(first)).toMatchObject({ code: 'file.unsaved' });
    expect(tab.files.status()).toMatchObject({ code: 'persistence.write-failed' });
    put.mockRestore();
    // The write now goes through, so there is nothing to ask.
    expect(await tab.files.open(first)).toEqual({ ok: true });
  });

  it('goes on without storage, and keeps an opened text unsaved', async () => {
    const page = browser();
    vi.spyOn(IDBFactory.prototype, 'open').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const { files, editor } = await page.tab();
    const unavailable = { stage: 'open', code: 'persistence.unavailable' };
    expect(files.status()).toMatchObject(unavailable);
    expect(await files.list()).toMatchObject({ code: 'persistence.unavailable' });
    expect(await files.openText(drawnText(2), 'a.json')).toEqual({ ok: true });
    expect(files.status()).toMatchObject(unavailable);
    expect([count(editor), files.unsaved()]).toEqual([2, true]);
    expect(await files.create()).toMatchObject({ code: 'file.unsaved' });
    expect(await files.create(documentOf(editor))).toEqual({ ok: true });
    expect([count(editor), files.unsaved()]).toEqual([0, false]);
  });

  it('changes nothing for the current file, a missing one or a refused document', async () => {
    const { page, tab, second } = await twoFiles();
    draw(tab.editor, 40);
    const before = documentOf(tab.editor);
    expect(await tab.files.open(second)).toEqual({ ok: true });
    expect(await tab.files.open('gone')).toMatchObject({ code: 'file.missing' });
    expect(await tab.files.openText('{}', 'a.json')).toMatchObject({ ok: false });
    // The model accepts an unknown custom node type; the editor's own load check refuses it.
    const refused = await readFile(
      path.join(root, 'tests/fixtures/m5-persistence/ext-star.envelope.json'),
      'utf8',
    );
    expect(await tab.files.openText(refused, 'a.json')).toMatchObject({
      code: 'document.unknown-custom-type',
    });
    expect(documentOf(tab.editor)).toBe(before);
    expect(tab.editor.query({ type: 'history' }).undoDepth).toBeGreaterThan(0);
    draw(tab.editor, 60);
    await tab.files.flush();
    expect(tab.files.status().state).toBe('saved');
    expect(shapesIn(await page.get(second))).toBe(4);
  });

  it('opens a corrupt entry over a blank canvas and keeps it', async () => {
    const { page, tab, first, second } = await twoFiles();
    const kept = await page.get(second);
    await page.put(first, 'not json');
    expect(await tab.files.open(first)).toEqual({ ok: true });
    expect(tab.files.status()).toMatchObject({ stage: 'restore', code: 'envelope.malformed-json' });
    expect(count(tab.editor)).toBe(0);
    // A new file from there is stored; the corrupt entry and the file left stay.
    expect(await tab.files.create()).toEqual({ ok: true });
    draw(tab.editor);
    await tab.files.flush();
    expect(tab.files.status().state).toBe('saved');
    expect(await page.get(first)).toBe('not json');
    expect(await page.get(second)).toBe(kept);
  });

  it('runs one change at a time', async () => {
    const { page, tab, first } = await twoFiles();
    const [one, two] = await Promise.all([tab.files.open(first), tab.files.create()]);
    expect(one).toEqual({ ok: true });
    expect(two).toMatchObject({ code: 'file.busy' });
    expect(await page.currentKey(tab.files)).toBe(first);
  });
});

describe('V66-A6 naming and deleting', () => {
  it('renames, trims and limits, and ignores an empty name', async () => {
    const { page, tab, first, second } = await twoFiles();
    expect(tab.files.rename(second, '  Poster ')).toEqual({ ok: true });
    expect(tab.names.at(-1)).toBe('Poster');
    tab.files.rename(first, 'x'.repeat(150));
    tab.files.rename(second, '   ');
    const names = Object.fromEntries(
      (await page.listed(tab.files)).map((file) => [file.key, file.name]),
    );
    expect(names).toEqual({ [first]: 'x'.repeat(100), [second]: 'Poster' });
    expect((await page.tab(tab.session)).names).toEqual(['Poster']);
  });

  it('keeps the name given to a file before its first save', async () => {
    const page = browser();
    const { files, editor } = await page.tab();
    expect(await page.listed(files)).toMatchObject([{ stored: false, current: true }]);
    files.rename('default', 'Sketch');
    draw(editor);
    await files.flush();
    expect(await page.listed(files)).toMatchObject([{ name: 'Sketch', stored: true }]);
  });

  it('renames a file whose entry could not be restored', async () => {
    const page = browser();
    await page.put('default', 'not json');
    page.local.setItem(`${PREFIX}default`, '{"name":"Old"}');
    const { files, session } = await page.tab();
    expect(files.rename('default', 'New')).toEqual({ ok: true });
    expect(await page.listed(files)).toMatchObject([{ name: 'New', stored: true }]);
    files.dispose();
    expect((await page.tab(session)).names).toEqual(['New']);
  });

  it.each(['discard', 'overwrite'] as const)(
    'drops the old name and view once %s has replaced the work',
    async (choice) => {
      const page = browser();
      await page.put('default', choice === 'discard' ? 'not json' : drawnText(3));
      page.local.setItem(`${PREFIX}default`, JSON.stringify({ name: 'Old', camera: AWAY }));
      const { files, editor, session } = page.attach();
      if (choice === 'overwrite') draw(editor);
      await files.ready;
      expect(files.status()).toMatchObject({ stage: 'restore' });
      if (choice === 'discard') await files.discard();
      files.rename('default', 'New');
      const here = { position: { x: 5000, y: 0 }, zoom: 1 };
      ok(editor, { type: 'setViewport', camera: here });
      if (choice === 'overwrite') await files.overwrite();
      else draw(editor);
      await files.flush();
      files.dispose();
      const reloaded = await page.tab(session);
      expect(reloaded.names).toEqual(['New']);
      expect(viewOf(reloaded.editor)).toEqual(here);
      expect(count(reloaded.editor)).toBe(1);
    },
  );

  it('deletes another file, never the current one', async () => {
    const { page, tab, first, second } = await twoFiles();
    expect(await tab.files.askRemoval(second)).toMatchObject({ code: 'file.current' });
    expect(await tab.files.askRemoval('gone')).toMatchObject({ code: 'file.missing' });
    const kept = await tab.files.askRemoval(first);
    if (!kept.ok) throw new Error(kept.code);
    kept.cancel();
    expect(await page.get(first)).toBeDefined();
    const removal = await tab.files.askRemoval(first);
    if (!removal.ok) throw new Error(removal.code);
    expect(await removal.confirm()).toMatchObject({ ok: true });
    expect(await page.get(first)).toBeUndefined();
    expect(page.local.getItem(PREFIX + first)).toBeNull();
  });

  it('refuses to delete what another tab saved since the question', async () => {
    const { page, tab, first } = await twoFiles();
    const removal = await tab.files.askRemoval(first);
    if (!removal.ok) throw new Error(removal.code);
    const newer = drawnText(9);
    await page.put(first, newer);
    expect(await removal.confirm()).toMatchObject({ code: 'persistence.conflict' });
    expect(await page.get(first)).toBe(newer);
    expect(page.local.getItem(PREFIX + first)).not.toBeNull();
  });

  it('lets a tab store a file again, by name, after another deleted it', async () => {
    const { page, tab, first, second } = await twoFiles();
    tab.files.rename(second, 'Poster');
    const other = await page.tab();
    await other.files.open(first);
    const removal = await other.files.askRemoval(second);
    if (!removal.ok) throw new Error(removal.code);
    await removal.confirm();
    draw(tab.editor, 40);
    await tab.files.flush();
    expect(tab.files.status()).toMatchObject({ code: 'persistence.conflict' });
    await tab.files.overwrite();
    expect(shapesIn(await page.get(second))).toBe(3);
    expect(await page.listed(other.files)).toContainEqual(
      expect.objectContaining({ key: second, name: 'Poster', stored: true }),
    );
  });
});

describe('V76-A1 file names', () => {
  it.each([
    ['Logo', 'Logo.vstudio.json', 'Logo'],
    ['Untitled', 'Untitled.vstudio.json', 'Untitled'],
    ['포스터 2', '포스터 2.vstudio.json', '포스터 2'],
    [
      'a\\b/c:d*e?f"g<h>i|j\tk\u007f',
      'a-b-c-d-e-f-g-h-i-j-k-.vstudio.json',
      'a-b-c-d-e-f-g-h-i-j-k-',
    ],
    ['data.json', 'data.json.vstudio.json', 'data.json'],
    ['Logo.vstudio (1)', 'Logo.vstudio (1).vstudio.json', 'Logo.vstudio (1)'],
  ])('downloads %j as %j', (name, file, opened) => {
    expect(downloadName(name)).toBe(file);
    expect(openedName(file)).toBe(opened);
  });

  it.each([
    ['Logo.json', 'Logo'],
    ['LOGO.VSTUDIO.JSON', 'LOGO'],
    ['Logo.vstudio (1).json', 'Logo'],
    ['Logo.vstudio(12).json', 'Logo'],
    ['Logo (1).json', 'Logo (1)'],
    ['.json', ''],
  ])('opens %j as %j', (file, name) => expect(openedName(file)).toBe(name));

  it('names a numbered download after its document, and one without a name "Untitled"', async () => {
    const { tab } = await twoFiles();
    await tab.files.openText(drawnText(), 'Logo.vstudio (1).json');
    expect(tab.names.at(-1)).toBe('Logo');
    await tab.files.openText(drawnText(), 'Logo.vstudio.json');
    expect(tab.names.at(-1)).toBe('Logo 2');
    await tab.files.openText(drawnText(), '.json');
    expect(tab.names.at(-1)).toBe('Untitled 3');
  });
});

describe('V76-A2 undoing a delete', () => {
  /** "Logo", with its own page and view, deleted from the list of a tab that shows another file. */
  async function deleted(options: Parameters<ReturnType<typeof browser>['tab']>[1] = {}) {
    const page = browser();
    const maker = createEditor();
    draw(maker);
    const [secondPage] = ok(maker, { type: 'addPage' });
    ok(maker, { type: 'setActivePage', id: secondPage! });
    draw(maker, 50);
    const text = saveFileText(maker);
    expect(maker.getSnapshot().activePage).toBe(secondPage);
    const record = JSON.stringify({ name: 'Logo', used: 5000, camera: AWAY });
    await page.put('other', drawnText(3));
    page.local.setItem(`${PREFIX}other`, '{"used":9000}');
    await page.put('logo', text);
    page.local.setItem(`${PREFIX}logo`, record);
    const tab = await page.tab(storage(), options);
    const removal = await tab.files.askRemoval('logo');
    if (!removal.ok) throw new Error(removal.code);
    expect(removal.undoable).toBe(true);
    const removed = await removal.confirm();
    if (!removed.ok || removed.undo === null) throw new Error('no undo');
    expect(await page.get('logo')).toBeUndefined();
    expect(page.local.getItem(`${PREFIX}logo`)).toBeNull();
    return { page, tab, text, record, undo: removed.undo };
  }

  it('brings back the document, its page, name, last use and view', async () => {
    const { page, tab, text, record, undo } = await deleted();
    expect(await undo()).toEqual({ ok: true });
    expect(JSON.parse((await page.get('logo')) as string)).toEqual(JSON.parse(text));
    expect(JSON.parse(page.local.getItem(`${PREFIX}logo`)!)).toEqual(JSON.parse(record));
    expect(await page.listed(tab.files)).toContainEqual({
      key: 'logo',
      name: 'Logo',
      used: 5000,
      current: false,
      stored: true,
    });
    expect(await tab.files.open('logo')).toEqual({ ok: true });
    expect(viewOf(tab.editor)).toEqual(AWAY);
  });

  it('keeps what another tab stored again, with its record', async () => {
    const { page, undo } = await deleted();
    const theirs = drawnText(7);
    await page.put('logo', theirs);
    page.local.setItem(`${PREFIX}logo`, '{"name":"Theirs"}');
    expect(await undo()).toMatchObject({ code: 'persistence.conflict' });
    expect(await page.get('logo')).toBe(theirs);
    expect(page.local.getItem(`${PREFIX}logo`)).toBe('{"name":"Theirs"}');
  });

  it("keeps another tab's record beside the same document", async () => {
    const { page, undo } = await deleted();
    const back = await undo();
    expect(back).toEqual({ ok: true });
    page.local.setItem(`${PREFIX}logo`, '{"name":"Theirs"}');
    expect(await undo()).toEqual({ ok: true });
    expect(page.local.getItem(`${PREFIX}logo`)).toBe('{"name":"Theirs"}');
  });

  it('keeps the name when the delete is confirmed twice', async () => {
    const { page, tab, first } = await twoFiles();
    tab.files.rename(first, 'Logo');
    const removal = await tab.files.askRemoval(first);
    if (!removal.ok) throw new Error(removal.code);
    const [, second] = await Promise.all([removal.confirm(), removal.confirm()]);
    if (!second.ok || second.undo === null) throw new Error('no undo');
    expect(await second.undo()).toEqual({ ok: true });
    expect(await page.listed(tab.files)).toContainEqual(expect.objectContaining({ name: 'Logo' }));
  });

  it('can be run again after a failed write', async () => {
    const { page, record, undo } = await deleted();
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(await undo()).toMatchObject({ code: 'persistence.write-failed' });
    expect(page.local.getItem(`${PREFIX}logo`)).toBeNull();
    put.mockRestore();
    expect(await undo()).toEqual({ ok: true });
    expect(await page.get('logo')).toBeDefined();
    expect(JSON.parse(page.local.getItem(`${PREFIX}logo`)!)).toEqual(JSON.parse(record));
  });

  it('reports a record the browser refuses, with the file back', async () => {
    const { page, undo } = await deleted();
    page.local.setItem = blocked;
    expect(await undo()).toMatchObject({ code: 'file.name-not-saved' });
    expect(await page.get('logo')).toBeDefined();
  });

  it('is not offered for an entry that cannot be read', async () => {
    const { page, tab, first } = await twoFiles();
    await page.put(first, 'not json');
    const removal = await tab.files.askRemoval(first);
    if (!removal.ok) throw new Error(removal.code);
    expect(removal.undoable).toBe(false);
    expect(await removal.confirm()).toEqual({ ok: true, undo: null });
    expect(await page.get(first)).toBeUndefined();
  });
});
