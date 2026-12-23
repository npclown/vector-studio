import path from 'node:path';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { parseEnvelope, serializeEnvelope, type PersistenceEnvelope } from '@vector-studio/model';
import {
  OBJECT_STORE_NAME,
  openDocumentStore,
  type DocumentStore,
} from '@vector-studio/persistence-idb';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';

// V-43 (docs/plans/viz-v43-default-autosave-contract.md): persistence on by default in the studio
// (V43-A1), the store's conflict check (V43-A2), what counts as unsaved work (V43-A3), the choice
// after a conflict or an early edit (V43-A4) and the studio's status text (V43-A5).

const root = path.resolve(import.meta.dirname, '../..');

type Status =
  | Readonly<{ state: 'restoring' | 'restored' | 'empty' }>
  | Readonly<{ state: 'saved'; count: number }>
  | Readonly<{ state: 'error'; stage: string; code: string; path: string }>;
type Session = Readonly<{
  ready: Promise<void>;
  status(): Status;
  attached(): boolean;
  unsaved(): boolean;
  flush(): Promise<void>;
  overwrite(): Promise<void>;
  discard(): Promise<void>;
  dispose(): void;
}>;
const host = (await import(path.join(root, 'apps/next-host/src/m5-persistence.ts'))) as {
  persistQuery(search: string): Readonly<{ persist: boolean; fixtureIgnored: boolean }>;
  studioPersistLabel(status: Status): string;
  offersOverwrite(status: Status | null): boolean;
  offersDiscard(status: Status | null): boolean;
  saveFileText(editor: Editor): string;
  attachPersistence(
    editor: Editor,
    options: { indexedDB?: IDBFactory; databaseName: string; detectConflicts?: boolean },
  ): Session;
};

const DB = 'v43';
const KEY = 'default';
const CONFLICT = { ok: false, code: 'persistence.conflict', path: '' };
const modifiers = { shift: false, alt: false, meta: false, ctrl: false };

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error(String(request.error)));
  });
}

/** Runs one request on the entry, beside the adapter. */
async function raw<T>(
  factory: IDBFactory,
  action: (entries: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const opening = factory.open(DB, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(OBJECT_STORE_NAME);
  const database = await done(opening);
  const entries = database
    .transaction(OBJECT_STORE_NAME, 'readwrite')
    .objectStore(OBJECT_STORE_NAME);
  const value = await done(action(entries));
  database.close();
  return value;
}
const entry = (factory: IDBFactory): Promise<unknown> => raw(factory, (s) => s.get(KEY));
const put = (factory: IDBFactory, value: unknown) => raw(factory, (s) => s.put(value, KEY));

function newEditor(): Editor {
  return createEditor({ ids: createCounterIdSource('n') });
}
function ok(editor: Editor, command: Command): readonly string[] {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
function rect(editor: Editor, x = 0): string {
  return ok(editor, { type: 'createRectangle', frame: { x, y: 0, width: 10, height: 10 } })[0]!;
}
function envelope(...xs: number[]): PersistenceEnvelope {
  const editor = newEditor();
  for (const x of xs) rect(editor, x);
  const parsed = parseEnvelope(host.saveFileText(editor));
  if (!parsed.ok) throw new Error(parsed.code);
  return parsed.envelope;
}

async function open(
  factory: IDBFactory,
  options: { detectConflicts?: boolean } = { detectConflicts: true },
): Promise<DocumentStore> {
  const result = await openDocumentStore({ indexedDB: factory, databaseName: DB, ...options });
  if (!result.ok) throw new Error(result.code);
  return result.store;
}

async function attached(factory: IDBFactory, editor = newEditor()) {
  const session = host.attachPersistence(editor, { indexedDB: factory, databaseName: DB });
  await session.ready;
  return { editor, session };
}

/** Aborts the transaction of the next `put` or `get`. */
function abortNext(method: 'put' | 'get'): void {
  const prototype = IDBObjectStore.prototype as unknown as Record<
    typeof method,
    (this: IDBObjectStore, ...args: unknown[]) => IDBRequest
  >;
  const original = prototype[method];
  vi.spyOn(IDBObjectStore.prototype, method).mockImplementationOnce(function (
    this: IDBObjectStore,
    ...args: unknown[]
  ) {
    const request = original.apply(this, args);
    this.transaction.abort();
    return request;
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('V43-A1 when persistence is on', () => {
  it.each([
    ['', true, false],
    ['?persist=0', false, false],
    ['?persist=', false, false],
    ['?persist=1', true, false],
    ['?test=1', false, false],
    ['?test=1&persist=1', true, false],
    ['?test=1&layout=studio', false, false],
    ['?test=1&layout=studio&persist=1', true, false],
    ['?bench=1', false, false],
    ['?bench=1&persist=1', true, false],
    ['?layout=legacy', false, false],
    ['?fixture=x', false, false],
    ['?fixture=', false, false],
    ['?persist=1&fixture=x', true, true],
  ])('%s', (search, persist, fixtureIgnored) => {
    expect(host.persistQuery(search)).toEqual({ persist, fixtureIgnored });
  });
});

describe('V43-A2 the store refuses to replace an entry it does not know', () => {
  const [one, two, three] = [envelope(1), envelope(2), envelope(3)];

  it('refuses a write over another store’s, until it reads it', async () => {
    const factory = new IDBFactory();
    const [a, b] = [await open(factory), await open(factory)];
    await a.read();
    await b.read();
    expect(await a.write(one)).toEqual({ ok: true, written: true });
    expect(await b.write(two)).toEqual(CONFLICT);
    expect(await b.write(two)).toEqual(CONFLICT);
    expect(await entry(factory)).toBe(serializeEnvelope(one));
    // The same text is no loss, and is known from then on.
    expect(await b.write(one)).toEqual({ ok: true, written: false });
    expect(await b.write(two)).toEqual({ ok: true, written: true });
    expect(await a.write(one)).toEqual(CONFLICT);
    await a.read();
    expect(await a.write(three)).toEqual({ ok: true, written: true });
    expect(await entry(factory)).toBe(serializeEnvelope(three));
  });

  it('knows absence at first, and keeps the known entry over a failed write', async () => {
    const factory = new IDBFactory();
    const a = await open(factory);
    expect(await a.write(one)).toEqual({ ok: true, written: true });
    expect(await (await open(factory)).write(two)).toEqual(CONFLICT);
    expect(await entry(factory)).toBe(serializeEnvelope(one));
    abortNext('put');
    expect(await a.write(two)).toMatchObject({ ok: false, code: 'persistence.write-failed' });
    expect(await entry(factory)).toBe(serializeEnvelope(one));
    expect(await a.write(two)).toEqual({ ok: true, written: true });
    expect(await entry(factory)).toBe(serializeEnvelope(two));
  });

  it('compares overlapping writes with the one before', async () => {
    const factory = new IDBFactory();
    const a = await open(factory);
    expect(await Promise.all([a.write(one), a.write(two), a.write(two)])).toEqual([
      { ok: true, written: true },
      { ok: true, written: true },
      { ok: true, written: false },
    ]);
    expect(await entry(factory)).toBe(serializeEnvelope(two));
  });

  it('refuses to clear an entry it does not know, corrupt ones included', async () => {
    const factory = new IDBFactory();
    const [a, b] = [await open(factory), await open(factory)];
    await put(factory, 42);
    expect(await a.write(one)).toEqual(CONFLICT);
    expect(await a.clear()).toEqual(CONFLICT);
    expect(await entry(factory)).toBe(42);
    expect(await a.read()).toMatchObject({ ok: false });
    await b.read();
    expect(await a.clear()).toEqual({ ok: true });
    expect(await entry(factory)).toBeUndefined();
    expect(await a.write(one)).toEqual({ ok: true, written: true });
    expect(await b.clear()).toEqual(CONFLICT);
    expect(await entry(factory)).toBe(serializeEnvelope(one));
  });

  it('is off by default: the last write wins', async () => {
    const factory = new IDBFactory();
    const [a, b] = [await open(factory, {}), await open(factory, {})];
    await a.write(one);
    expect(await b.write(two)).toEqual({ ok: true, written: true });
  });
});

describe('V43-A3 unsaved work', () => {
  it('follows edits, writes and a restore; a page switch is not work', async () => {
    const factory = new IDBFactory();
    const { editor, session } = await attached(factory);
    expect(session.unsaved()).toBe(false);
    rect(editor);
    expect(session.unsaved()).toBe(true);
    await session.flush();
    expect(session.unsaved()).toBe(false);
    ok(editor, { type: 'addPage' });
    await session.flush();
    const other = editor
      .getSnapshot()
      .document.pages.find((page) => page.id !== editor.getSnapshot().activePage)!;
    ok(editor, { type: 'setActivePage', id: other.id });
    expect(session.unsaved()).toBe(false);
    await put(factory, serializeEnvelope(envelope(9)));
    await session.flush();
    expect(session.status()).toMatchObject({ code: 'persistence.conflict' });
    expect(session.unsaved()).toBe(false);
    session.dispose();

    const again = await attached(factory);
    expect(again.session.status()).toEqual({ state: 'restored' });
    expect(again.session.unsaved()).toBe(false);
    again.session.dispose();
  });

  it('stays true after a failed write, until one succeeds', async () => {
    const { editor, session } = await attached(new IDBFactory());
    rect(editor);
    abortNext('put');
    await session.flush();
    expect(session.status()).toMatchObject({ state: 'error', stage: 'write' });
    expect(session.unsaved()).toBe(true);
    await session.flush();
    expect(session.unsaved()).toBe(false);
    session.dispose();
  });

  it('is true for an undo back to the saved document while the undone one is written', async () => {
    const { editor, session } = await attached(new IDBFactory());
    rect(editor);
    await session.flush();
    rect(editor, 50);
    const writing = session.flush();
    ok(editor, { type: 'undo' });
    expect(session.unsaved()).toBe(true);
    await writing;
    expect(session.unsaved()).toBe(false);
    session.dispose();
  });

  it('is true during a drag', async () => {
    const { editor, session } = await attached(new IDBFactory());
    ok(editor, { type: 'setSnapping', enabled: false });
    ok(editor, { type: 'setTool', tool: 'rectangle' });
    const input = (kind: 'pointerdown' | 'pointermove', x: number) =>
      ok(editor, { type: 'input', event: { kind, point: { x, y: x }, modifiers } });
    input('pointerdown', 0);
    input('pointermove', 40);
    expect(session.unsaved()).toBe(true);
    ok(editor, { type: 'input', event: { kind: 'keydown', key: 'Escape', modifiers } });
    expect(session.unsaved()).toBe(false);
    session.dispose();
  });

  it('counts only edits after a failed open or restore', async () => {
    const corrupt = new IDBFactory();
    await put(corrupt, 'not json');
    const broken = {
      open: () => {
        throw new Error('no');
      },
    } as unknown as IDBFactory;
    for (const [factory, stage] of [
      [corrupt, 'restore'],
      [broken, 'open'],
    ] as const) {
      const { editor, session } = await attached(factory);
      expect(session.status()).toMatchObject({ state: 'error', stage });
      expect(session.unsaved()).toBe(false);
      rect(editor);
      expect(session.unsaved()).toBe(true);
      session.dispose();
    }
  });
});

describe('V43-A4 "Save this version"', () => {
  it('replaces the other tab’s save only when asked', async () => {
    const factory = new IDBFactory();
    const [a, b] = [await attached(factory), await attached(factory)];
    rect(a.editor, 1);
    await a.session.flush();
    const saved = await entry(factory);
    for (const x of [2, 3]) {
      rect(b.editor, x);
      await b.session.flush();
      expect(b.session.status()).toMatchObject({ stage: 'write', code: 'persistence.conflict' });
      expect(b.session.unsaved()).toBe(true);
      expect(await entry(factory)).toBe(saved);
    }
    await b.session.overwrite();
    expect(b.session.status()).toEqual({ state: 'saved', count: 1 });
    expect(await entry(factory)).toBe(host.saveFileText(b.editor));
    rect(b.editor, 4);
    await b.session.flush();
    expect(await entry(factory)).toBe(host.saveFileText(b.editor));
    rect(a.editor, 5);
    await a.session.flush();
    expect(a.session.status()).toMatchObject({ code: 'persistence.conflict' });
    // Over an entry corrupted meanwhile, too.
    await put(factory, 'not json');
    await a.session.overwrite();
    expect(await entry(factory)).toBe(host.saveFileText(a.editor));
    a.session.dispose();
    b.session.dispose();
  });

  it('keeps an edit made before the restore ended, and the saved work, until asked', async () => {
    const factory = new IDBFactory();
    const text = serializeEnvelope(envelope(7));
    await put(factory, text);
    const editor = newEditor();
    const session = host.attachPersistence(editor, { indexedDB: factory, databaseName: DB });
    const id = rect(editor);
    await session.ready;
    expect(session.status()).toMatchObject({ stage: 'restore', code: 'persistence.conflict' });
    expect(session.attached()).toBe(false);
    expect(editor.getSnapshot().document.nodes[id]).toBeDefined();
    expect(session.unsaved()).toBe(true);
    await session.discard();
    expect(await entry(factory)).toBe(text);
    // A failed read changes nothing, and the button works again.
    abortNext('get');
    await session.overwrite();
    expect(session.status()).toMatchObject({ stage: 'restore', code: 'persistence.conflict' });
    expect(session.attached()).toBe(false);
    expect(await entry(factory)).toBe(text);
    await session.overwrite();
    expect(session.attached()).toBe(true);
    expect(await entry(factory)).toBe(host.saveFileText(editor));
    session.dispose();
  });

  it('restores as usual when the early edit was undone', async () => {
    const factory = new IDBFactory();
    await put(factory, serializeEnvelope(envelope(7)));
    const editor = newEditor();
    const session = host.attachPersistence(editor, { indexedDB: factory, databaseName: DB });
    rect(editor);
    ok(editor, { type: 'undo' });
    await session.ready;
    expect(session.status()).toEqual({ state: 'restored' });
    session.dispose();
  });

  it('refuses to discard what another tab saved since the failed restore', async () => {
    const factory = new IDBFactory();
    await put(factory, 'not json');
    const [a, b] = [await attached(factory), await attached(factory)];
    await b.session.discard();
    rect(b.editor);
    await b.session.flush();
    const saved = await entry(factory);
    await a.session.discard();
    expect(a.session.status()).toMatchObject({ stage: 'discard', code: 'persistence.conflict' });
    expect(await entry(factory)).toBe(saved);
    rect(a.editor, 30);
    await a.session.overwrite();
    expect(await entry(factory)).toBe(host.saveFileText(a.editor));
    a.session.dispose();
    b.session.dispose();
  });
});

describe('V43-A5 the studio status text and its buttons', () => {
  const error = (stage: string, code: string, at = '') =>
    ({ state: 'error', stage, code, path: at }) as const;
  it.each<[Status, string, boolean, boolean]>([
    [{ state: 'restoring' }, 'Opening saved work', false, false],
    [{ state: 'empty' }, 'Autosave on (this browser)', false, false],
    [{ state: 'restored' }, 'Autosave on (this browser)', false, false],
    [{ state: 'saved', count: 3 }, 'Autosave on (this browser)', false, false],
    [error('write', 'persistence.conflict'), 'Not saved: changed in another tab', true, false],
    [error('discard', 'persistence.conflict'), 'Not saved: changed in another tab', true, false],
    [error('restore', 'persistence.conflict'), 'Not saved: earlier saved work exists', true, false],
    [
      error('restore', 'envelope.unknown-page', '/lastOpenPageId'),
      'Not saved: envelope.unknown-page /lastOpenPageId',
      false,
      true,
    ],
    [error('open', 'persistence.unavailable'), 'Not saved: persistence.unavailable', false, false],
  ])('%j', (status, text, overwrite, discard) => {
    expect(host.studioPersistLabel(status)).toBe(text);
    expect(host.offersOverwrite(status)).toBe(overwrite);
    expect(host.offersDiscard(status)).toBe(discard);
  });
});
