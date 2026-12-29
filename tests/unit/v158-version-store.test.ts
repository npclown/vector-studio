import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createEditor } from '@vector-studio/editor-core';
import * as model from '@vector-studio/model';
import {
  ENVELOPE_VERSION,
  FORMAT_REVISION,
  parseEnvelope,
  serializeEnvelope,
  type PersistenceEnvelope,
} from '@vector-studio/model';
import {
  DATABASE_VERSION,
  listDocumentKeys,
  MAX_VERSION_NAME_LENGTH,
  MAX_VERSIONS,
  OBJECT_STORE_NAME,
  openDocumentStore,
  openVersionStore,
  type DocumentStore,
  type TakenVersions,
  type VersionStore,
} from '@vector-studio/persistence-idb';
import { IDBDatabase, IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';

// V-158 U1 (docs/plans/viz-v158-named-versions-contract.md): the version store of the IndexedDB
// adapter against fake-indexeddb, V158-A01 to A04. Raw values are read past the adapter.

const DB = 'v158';
const FILE = 'default';
const root = path.resolve(import.meta.dirname, '../..');

/** An envelope of `shapes` rectangles; `words` adds a string variable (format revision 15). */
function envelope(shapes = 0, words = false): PersistenceEnvelope {
  const editor = createEditor();
  for (let index = 0; index < shapes; index += 1) {
    const frame = { x: index * 20, y: 0, width: 10, height: 10 };
    const drawn = editor.execute({ type: 'createRectangle', frame });
    if (!drawn.ok) throw new Error(drawn.code);
  }
  let { document } = editor.getSnapshot();
  if (words) {
    const variables = {
      modes: [{ id: 'm', name: 'Mode' }],
      mode: 'm',
      items: [{ id: 'v', name: 'Word', type: 'string', values: { m: 'ab' } }],
    };
    document = { ...document, variables } as unknown as typeof document;
  }
  const held = { document, lastOpenPageId: document.pages[0]!.id };
  const parsed = parseEnvelope(serializeEnvelope(held));
  if (!parsed.ok) throw new Error(`${parsed.code} at ${parsed.path}`);
  return parsed.envelope;
}

const textOf = (held: PersistenceEnvelope): string => serializeEnvelope(held);

/** Another document whose text has the same length. */
function sameLength(held: PersistenceEnvelope): PersistenceEnvelope {
  const [first, ...rest] = held.document.pages;
  const name = `${first!.name.slice(0, -1)}#`;
  const other = {
    ...held,
    document: { ...held.document, pages: [{ ...first!, name }, ...rest] },
  };
  expect(textOf(other)).toHaveLength(textOf(held).length);
  expect(textOf(other)).not.toBe(textOf(held));
  return other;
}

const infoKey = (id: string, file = FILE) => ['version', file, 'info', id];
const textKey = (id: string, file = FILE) => ['version', file, 'text', id];

const info = (changes: Record<string, unknown> = {}): Record<string, unknown> => ({
  versionFormat: 1,
  name: 'Kept',
  saved: 10,
  automatic: false,
  bytes: 4,
  envelopeVersion: 1,
  schemaVersion: 8,
  formatRevision: 1,
  ...changes,
});
const without = (key: string) => {
  const rest = info();
  delete rest[key];
  return rest;
};

const failed = (code: string, at = '') => ({ ok: false, code, path: at });
const UNAVAILABLE = failed('persistence.unavailable');

/** Runs `use` on the object store of the database, created when absent. */
function raw<T>(factory: IDBFactory, use: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const opening = factory.open(DB, DATABASE_VERSION);
    opening.onupgradeneeded = () => opening.result.createObjectStore(OBJECT_STORE_NAME);
    opening.onerror = () => reject(opening.error ?? new Error('open failed'));
    opening.onsuccess = () => {
      const tx = opening.result.transaction(OBJECT_STORE_NAME, 'readwrite');
      const request = use(tx.objectStore(OBJECT_STORE_NAME));
      tx.oncomplete = () => {
        opening.result.close();
        resolve(request.result);
      };
      tx.onabort = () => reject(tx.error ?? new Error('aborted'));
    };
  });
}

const open: { close(): void }[] = [];
afterEach(() => {
  open.splice(0).forEach((store) => store.close());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** One browser's database. */
function browser() {
  const factory = new IDBFactory();
  const at = { indexedDB: factory, databaseName: DB };
  const get = (key: IDBValidKey) => raw<unknown>(factory, (store) => store.get(key));
  const put = (value: unknown, key: IDBValidKey) => raw(factory, (store) => store.put(value, key));
  /** Every key with its value, as text, so two states compare whole. */
  const dump = async () => {
    const keys = await raw(factory, (store) => store.getAllKeys());
    const values = await raw(factory, (store) => store.getAll());
    return new Map(keys.map((key, index) => [JSON.stringify(key), values[index] as unknown]));
  };
  const versions = async (key?: string): Promise<VersionStore> => {
    const result = await openVersionStore({ ...at, ...(key === undefined ? {} : { key }) });
    if (!result.ok) throw new Error(result.code);
    open.push(result.versions);
    return result.versions;
  };
  const file = async (key?: string): Promise<DocumentStore> => {
    const result = await openDocumentStore({
      ...at,
      detectConflicts: true,
      ...(key === undefined ? {} : { key }),
    });
    if (!result.ok) throw new Error(result.code);
    open.push(result.store);
    return result.store;
  };
  /** Puts a version past the adapter; `text` undefined stores none. */
  const putVersion = async (id: string, value: unknown, text?: unknown, key = FILE) => {
    await put(value, infoKey(id, key));
    if (text !== undefined) await put(text, textKey(id, key));
  };
  return { factory, at, get, put, dump, versions, file, putVersion };
}

/** A browser whose file has an entry, with a store for its versions. */
async function withFile() {
  const page = browser();
  await page.put(textOf(envelope()), FILE);
  return { ...page, store: await page.versions() };
}

type Version = Parameters<VersionStore['add']>[0];
const version = (id: string, changes: Partial<Version> = {}): Version => ({
  id,
  name: `Name ${id}`,
  saved: 1000,
  automatic: false,
  envelope: envelope(1),
  ...changes,
});

async function listed(store: VersionStore) {
  const result = await store.list();
  if (!result.ok) throw new Error(result.code);
  return result.versions;
}
const ids = async (store: VersionStore) => (await listed(store)).map(({ id }) => id);

/** The object store's methods, for a spy that calls the one it stands for. */
const methods = IDBObjectStore.prototype as unknown as Record<
  Method,
  (this: IDBObjectStore, ...args: unknown[]) => IDBRequest
>;
type Method = 'get' | 'getAllKeys' | 'count' | 'put' | 'delete';
/**
 * Aborts a transaction as the browser does: its `error` is still null in the `error` events of its
 * requests and set by the `abort` event, where fake-indexeddb sets it at once.
 */
function abortWith(transaction: IDBTransaction, name: string): void {
  const fake = transaction as unknown as {
    error: DOMException | null;
    _abort(name: string): void;
    addEventListener(type: 'abort', listener: () => void): void;
  };
  fake._abort(name);
  const { error } = fake;
  fake.error = null;
  fake.addEventListener('abort', () => (fake.error = error));
}

/** Aborts the transaction of the next `method` request as the browser does, with `name`. */
function abortNext(method: Method, name: string): void {
  const original = methods[method];
  vi.spyOn(methods, method).mockImplementationOnce(function (
    this: IDBObjectStore,
    ...args: unknown[]
  ) {
    const request = original.apply(this, args);
    abortWith(this.transaction, name);
    return request;
  });
}

describe('V158-A01 the stored values', () => {
  it('stores the info of S2, key for key, and the envelope text at the two array keys', async () => {
    const { store, get, dump } = await withFile();
    const held = envelope(2);
    const added = await store.add(version('a', { name: 'First', saved: 5, envelope: held }));
    const row = { id: 'a', name: 'First', saved: 5, automatic: false, bytes: textOf(held).length };
    expect(added).toEqual({
      ok: true,
      written: true,
      info: { ...row, state: 'readable', hasText: true },
    });
    const stored = (await get(infoKey('a'))) as object;
    expect(stored).toEqual({
      versionFormat: 1,
      name: 'First',
      saved: 5,
      automatic: false,
      bytes: textOf(held).length,
      envelopeVersion: 1,
      schemaVersion: 8,
      formatRevision: 1,
    });
    expect(await get(textKey('a'))).toBe(textOf(held));
    expect((await dump()).size).toBe(3);
  });

  it('is not seen by the key list or by a document store, which keeps its conflict check', async () => {
    const { store, at, file, get, put } = await withFile();
    const before = await listDocumentKeys(at);
    await store.add(version('a'));
    expect(await listDocumentKeys(at)).toEqual(before);
    expect(before).toEqual({ ok: true, keys: [FILE] });
    const first = await file();
    expect(await first.read()).toEqual({ ok: true, envelope: envelope() });
    expect(await first.write(envelope(3))).toEqual({ ok: true, written: true });
    expect(await get(FILE)).toBe(textOf(envelope(3)));
    await put(textOf(envelope(4)), FILE);
    expect(await first.write(envelope(5))).toEqual(failed('persistence.conflict'));
    expect(await get(FILE)).toBe(textOf(envelope(4)));
    expect(await ids(store)).toEqual(['a']);
  });

  it('keeps the database at version 1 with the one object store', async () => {
    const { store, factory } = await withFile();
    await store.add(version('a'));
    const database = await new Promise<IDBDatabase>((resolve) => {
      const opening = factory.open(DB);
      opening.onsuccess = () => resolve(opening.result);
    });
    expect([DATABASE_VERSION, database.version, [...database.objectStoreNames]]).toEqual([
      1,
      1,
      ['envelopes'],
    ]);
    database.close();
  });

  it('lists no version of a database of entries only, and leaves it unchanged', async () => {
    const page = browser();
    // What main bd6d633 stores: the envelope text under a string key, also one it cannot read.
    await page.put(textOf(envelope(1)), FILE);
    await page.put(textOf(envelope(2)), `file-${'0a'.repeat(16)}`);
    await page.put({ not: 'text' }, 'file-damaged');
    const before = await page.dump();
    for (const key of [FILE, `file-${'0a'.repeat(16)}`, 'file-damaged', 'file-absent']) {
      expect(await listed(await page.versions(key))).toEqual([]);
    }
    expect(await page.dump()).toEqual(before);
  });

  it('exports `requiredRevision` from the model, by one line of its index', async () => {
    expect(model.requiredRevision(envelope(0, true).document)).toBe(15);
    const index = await readFile(path.join(root, 'packages/model/src/index.ts'), 'utf8');
    expect(index).toContain(
      "export { FORMAT_REVISION, requiredRevision } from './format-revision.js';",
    );
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(15);
    expect(ENVELOPE_VERSION).toBe(1);
  });
});

describe('V158-A01 opening and closing (P1)', () => {
  const calls: [string, (store: VersionStore) => Promise<unknown>][] = [
    ['list', (store) => store.list()],
    ['add', (store) => store.add(version('b'))],
    ['add of a refused value', (store) => store.add(version(''))],
    ['same', (store) => store.same(envelope())],
    ['read', (store) => store.read('a')],
    ['text', (store) => store.text('a')],
    ['rename', (store) => store.rename('a', 'New')],
    ['remove', (store) => store.remove('a')],
    ['putBack', (store) => store.putBack([])],
  ];

  it('is unavailable with no factory, and uses the global one only then', async () => {
    expect(await openVersionStore()).toEqual(UNAVAILABLE);
    vi.stubGlobal('indexedDB', new IDBFactory());
    const result = await openVersionStore();
    if (!result.ok) throw new Error(result.code);
    expect(await result.versions.list()).toEqual({ ok: true, versions: [] });
    result.versions.close();
  });

  it('is unavailable after a failed open', async () => {
    const { factory, at } = browser();
    vi.spyOn(factory, 'open').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(await openVersionStore(at)).toEqual(UNAVAILABLE);
  });

  it.each(calls)('answers unavailable after close: %s', async (_name, call) => {
    const { store, dump } = await withFile();
    await store.add(version('a'));
    const before = await dump();
    store.close();
    store.close();
    expect(await call(store)).toEqual(UNAVAILABLE);
    expect(await dump()).toEqual(before);
  });

  it('closes on a versionchange', async () => {
    const { store, factory } = await withFile();
    const opening = factory.open(DB, 2);
    await new Promise<void>((resolve) => (opening.onsuccess = () => resolve()));
    opening.result.close();
    expect(await store.list()).toEqual(UNAVAILABLE);
  });
});

describe('V158-A02 add (P3)', () => {
  it('stores nothing for a file without an entry', async () => {
    const page = browser();
    await page.put(textOf(envelope()), 'other');
    const store = await page.versions();
    expect(await store.add(version('a'))).toEqual(failed('persistence.no-entry'));
    expect((await page.dump()).size).toBe(1);
  });

  it('answers no entry before it looks for an equal version', async () => {
    const page = browser();
    const store = await page.versions();
    const held = envelope(1);
    await page.putVersion('left', info({ bytes: textOf(held).length }), textOf(held));
    expect(await store.same(held)).toMatchObject({ info: { id: 'left' } });
    expect(await store.add(version('a', { envelope: held, unlessSame: true }))).toEqual(
      failed('persistence.no-entry'),
    );
  });

  it('keeps versions beside an entry that cannot be read', async () => {
    const page = browser();
    await page.put(null, FILE);
    expect(await (await page.versions()).add(version('a'))).toMatchObject({ written: true });
  });

  it('refuses the 51st version, damaged, newer and automatic ones counted', async () => {
    const { store, putVersion, put, dump } = await withFile();
    expect([MAX_VERSIONS, MAX_VERSION_NAME_LENGTH]).toEqual([50, 100]);
    await putVersion('newer', info({ versionFormat: 2 }));
    await putVersion('damaged', 'nothing');
    // Another file's versions and a text without an info do not count.
    await putVersion('a', info(), 'text', 'default-2');
    await put('text', textKey('alone'));
    for (let index = 2; index < 49; index += 1) await putVersion(`v${index}`, info(), 'text');
    expect(await store.add(version('last', { automatic: true }))).toMatchObject({ written: true });
    const before = await dump();
    expect(await store.add(version('more'))).toEqual(failed('persistence.version-limit'));
    // The limit is told before an id that exists.
    expect(await store.add(version('last'))).toEqual(failed('persistence.version-limit'));
    expect(await dump()).toEqual(before);
  });

  it('stores one of two that two stores add at 49 in one tick', async () => {
    const { store, versions, putVersion } = await withFile();
    for (let index = 0; index < 49; index += 1) await putVersion(`v${index}`, info(), 'text');
    const second = await versions();
    const answers = await Promise.all([store.add(version('x')), second.add(version('y'))]);
    expect(answers[0]).toMatchObject({ ok: true, written: true });
    expect(answers[1]).toEqual(failed('persistence.version-limit'));
    expect(await listed(store)).toHaveLength(50);
  });

  it('refuses an id that exists', async () => {
    const { store, dump } = await withFile();
    await store.add(version('a'));
    const before = await dump();
    expect(await store.add(version('a', { envelope: envelope(3) }))).toEqual(
      failed('persistence.write-failed'),
    );
    expect(await dump()).toEqual(before);
  });

  it('with `unlessSame` answers the first version of equal text, also at the limit', async () => {
    const { store, dump, putVersion } = await withFile();
    const held = envelope(2);
    await store.add(version('old', { saved: 1, envelope: held }));
    await store.add(version('new', { saved: 2, envelope: held }));
    for (let index = 2; index < 50; index += 1) await putVersion(`v${index}`, info(), 'text');
    const before = await dump();
    const again = await store.add(version('x', { envelope: held, unlessSame: true }));
    expect(again).toMatchObject({ ok: true, written: false, info: { id: 'new', saved: 2 } });
    expect(await dump()).toEqual(before);
    expect(await store.add(version('x', { envelope: held }))).toEqual(
      failed('persistence.version-limit'),
    );
  });

  it('with `unlessSame` writes for an equal length and another text', async () => {
    const { store } = await withFile();
    const held = envelope(2);
    await store.add(version('a', { envelope: held }));
    const other = version('b', { envelope: sameLength(held), unlessSame: true });
    expect(await store.add(other)).toMatchObject({ written: true });
    expect((await ids(store)).sort()).toEqual(['a', 'b']);
  });

  it('with `unlessSame` passes over damaged and newer versions and a text of another type', async () => {
    const { store, putVersion } = await withFile();
    const held = envelope(2);
    const bytes = textOf(held).length;
    await putVersion('damaged', info({ bytes, extra: 1 }), textOf(held));
    await putVersion('newer', info({ bytes, formatRevision: FORMAT_REVISION + 1 }), textOf(held));
    await putVersion('odd', info({ bytes }), { text: textOf(held) });
    expect(await store.same(held)).toEqual({ ok: true, info: null });
    expect(await store.add(version('a', { envelope: held, unlessSame: true }))).toMatchObject({
      written: true,
    });
  });

  it.each([
    ['QuotaExceededError', 'persistence.no-room'],
    ['UnknownError', 'persistence.write-failed'],
  ])('answers an abort with %s by its code and stores neither value', async (name, code) => {
    for (const passed of [0, 1]) {
      const { store, dump } = await withFile();
      const before = await dump();
      const put = methods.put;
      let calls = 0;
      // The first put is the info's or the text's; the transaction ends at either.
      vi.spyOn(methods, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
        const request = put.apply(this, args);
        if (calls === passed) abortWith(this.transaction, name);
        calls += 1;
        return request;
      });
      expect(await store.add(version('a'))).toEqual(failed(code));
      vi.restoreAllMocks();
      expect(await dump()).toEqual(before);
      expect(await store.add(version('a'))).toMatchObject({ written: true });
    }
  });

  it('refuses values that would damage an info, without a transaction', async () => {
    const { store, dump } = await withFile();
    const before = await dump();
    const transactions = vi.spyOn(IDBDatabase.prototype, 'transaction');
    const broken = { document: null, lastOpenPageId: 'p' } as unknown as PersistenceEnvelope;
    for (const changes of [
      { id: '' },
      { name: 'n'.repeat(101) },
      { saved: Number.NaN },
      { saved: Number.POSITIVE_INFINITY },
      { envelope: broken },
    ]) {
      expect(await store.add(version('a', changes))).toEqual(failed('persistence.write-failed'));
    }
    expect(transactions).toHaveBeenCalledTimes(0);
    vi.restoreAllMocks();
    expect(await dump()).toEqual(before);
    const widest = version('a', { name: 'n'.repeat(100), saved: 0 });
    expect(await store.add(widest)).toMatchObject({ written: true });
    expect(await listed(store)).toMatchObject([{ state: 'readable', name: 'n'.repeat(100) }]);
  });

  it('writes the revision the document needs', async () => {
    const { store, get } = await withFile();
    await store.add(version('words', { envelope: envelope(1, true) }));
    await store.add(version('plain', { envelope: envelope(1) }));
    const numbers = async (id: string) => {
      const { schemaVersion, formatRevision } = (await get(infoKey(id))) as Record<string, number>;
      return [schemaVersion, formatRevision];
    };
    expect([await numbers('words'), await numbers('plain')]).toEqual([
      [8, 15],
      [8, 1],
    ]);
    expect(await listed(store)).toMatchObject([{ state: 'readable' }, { state: 'readable' }]);
  });
});

describe('V158-A02 same (P3)', () => {
  it('answers the first version of equal text, or null, and writes nothing', async () => {
    const { store, dump } = await withFile();
    const held = envelope(2);
    expect(await store.same(held)).toEqual({ ok: true, info: null });
    await store.add(version('b', { envelope: held }));
    await store.add(version('a', { envelope: held }));
    const before = await dump();
    expect(await store.same(held)).toEqual({ ok: true, info: (await listed(store))[0] });
    expect(await store.same(held)).toMatchObject({ info: { id: 'a' } });
    expect(await store.same(sameLength(held))).toEqual({ ok: true, info: null });
    expect(await store.same(envelope(3))).toEqual({ ok: true, info: null });
    expect(await dump()).toEqual(before);
  });

  it('looks past a version of the same length, and only at versions of that length', async () => {
    const { store, putVersion } = await withFile();
    const held = envelope(2);
    const bytes = textOf(held).length;
    await store.add(version('newest', { saved: 3, envelope: sameLength(held) }));
    await putVersion('misnamed', info({ saved: 2, bytes: bytes + 1 }), textOf(held));
    expect(await store.same(held)).toEqual({ ok: true, info: null });
    await store.add(version('oldest', { saved: 1, envelope: held }));
    expect(await store.same(held)).toMatchObject({ info: { id: 'oldest' } });
  });
});

describe('V158-A03 list (P2)', () => {
  it('orders by time, newest first, then by id', async () => {
    const { store } = await withFile();
    for (const [id, saved] of [
      ['b', 5],
      ['late', 9],
      ['a', 5],
      ['B', 5],
      ['first', 1],
    ] as const) {
      await store.add(version(id, { saved }));
    }
    expect(await ids(store)).toEqual(['late', 'B', 'a', 'b', 'first']);
  });

  it.each([
    ['versionFormat', info({ versionFormat: 2 })],
    ['versionFormat of another shape', { versionFormat: 7, bytes: 4, images: [] }],
    ['envelopeVersion', info({ envelopeVersion: 2 })],
    ['schemaVersion', info({ schemaVersion: 9 })],
    ['formatRevision', info({ formatRevision: FORMAT_REVISION + 1 })],
    [
      'formatRevision beside a broken field',
      info({ formatRevision: FORMAT_REVISION + 1, name: 3 }),
    ],
  ])('says a version is newer by its %s', async (_name, value) => {
    const { store, putVersion } = await withFile();
    await putVersion('v', value, 'text');
    await putVersion('w', value);
    const row = { name: '', saved: 0, automatic: false, bytes: 4, state: 'newer' };
    expect(await listed(store)).toEqual([
      { ...row, id: 'v', hasText: true },
      { ...row, id: 'w', hasText: false },
    ]);
  });

  it.each<[string, unknown, number]>([
    ['no name', without('name'), 4],
    ['no versionFormat', without('versionFormat'), 4],
    ['no bytes', without('bytes'), 0],
    ['an unknown key', info({ extra: true }), 4],
    ['a name that is a number', info({ name: 3 }), 4],
    ['a name of 101 characters', info({ name: 'n'.repeat(101) }), 4],
    ['a time that is not finite', info({ saved: Number.POSITIVE_INFINITY }), 4],
    ['a time that is a text', info({ saved: '10' }), 4],
    ['an automatic of 1', info({ automatic: 1 }), 4],
    ['negative bytes', info({ bytes: -1 }), 0],
    ['bytes of 1.5', info({ bytes: 1.5 }), 0],
    ['a versionFormat of 0', info({ versionFormat: 0 }), 4],
    ['an envelopeVersion of 0', info({ envelopeVersion: 0 }), 4],
    ['a schemaVersion of "9"', info({ schemaVersion: '9' }), 4],
    ['a formatRevision in quotes', info({ formatRevision: String(FORMAT_REVISION + 1) }), 4],
    ['a formatRevision of 0', info({ formatRevision: 0 }), 4],
    ['a formatRevision of 15.5', info({ formatRevision: 15.5 }), 4],
    [
      'a formatRevision past the newest by a half',
      info({ formatRevision: FORMAT_REVISION + 1.5 }),
      4,
    ],
    ['null', null, 0],
    ['a text', 'info', 0],
    ['a list', [1], 0],
  ])('says a version is damaged with %s', async (_name, value, bytes) => {
    const { store, putVersion } = await withFile();
    await putVersion('v', value, 'text');
    const row = { id: 'v', name: '', saved: 0, automatic: false, bytes, hasText: true };
    expect(await listed(store)).toEqual([{ ...row, state: 'damaged' }]);
  });

  it('says a version without a text is damaged, and one with an odd text readable', async () => {
    const { store, putVersion } = await withFile();
    await putVersion('none', info());
    await putVersion('odd', info(), 7);
    expect(await listed(store)).toEqual([
      {
        id: 'odd',
        name: 'Kept',
        saved: 10,
        automatic: false,
        bytes: 4,
        state: 'readable',
        hasText: true,
      },
      {
        id: 'none',
        name: '',
        saved: 0,
        automatic: false,
        bytes: 4,
        state: 'damaged',
        hasText: false,
      },
    ]);
    expect(await store.read('odd')).toEqual(failed('persistence.version-damaged'));
    expect(await store.text('odd')).toEqual(failed('persistence.version-damaged'));
  });

  it('reads no text', async () => {
    const { store } = await withFile();
    await store.add(version('a'));
    await store.add(version('b'));
    const read: unknown[] = [];
    const get = methods.get;
    vi.spyOn(methods, 'get').mockImplementation(function (this: IDBObjectStore, key) {
      read.push(key);
      return get.call(this, key);
    });
    const all = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    const cursor = vi.spyOn(IDBObjectStore.prototype, 'openCursor');
    expect(await ids(store)).toEqual(['a', 'b']);
    expect(read).toEqual([infoKey('a'), infoKey('b')]);
    expect(all).toHaveBeenCalledTimes(0);
    expect(cursor).toHaveBeenCalledTimes(0);
  });

  it('keeps to its own file, also where one key begins with another', async () => {
    const { store, versions, putVersion } = await withFile();
    await putVersion('a', info(), 'text');
    await putVersion('b', info(), 'text', 'default-2');
    await putVersion('c', info(), 'text', 'defaul');
    expect(await ids(store)).toEqual(['a']);
    expect(await ids(await versions('default-2'))).toEqual(['b']);
  });

  it('takes no other key of the range for a version', async () => {
    const { store, put } = await withFile();
    await put(info(), ['version', FILE, 'info']);
    await put(info(), ['version', FILE, 'info', 7]);
    await put(info(), ['version', FILE, 'info', 'a', 'b']);
    await put('image', ['version', FILE, 'image', 'a']);
    expect(await ids(store)).toEqual([]);
  });
});

describe('V158-A03 read, text, rename and remove (P4, P5)', () => {
  const DAMAGED = info({ extra: 1 });
  const NEWER = info({ formatRevision: FORMAT_REVISION + 1 });

  it('reads a readable version', async () => {
    const { store } = await withFile();
    const held = envelope(2, true);
    await store.add(version('a', { envelope: held }));
    expect(await store.read('a')).toEqual({ ok: true, envelope: held });
    expect(await store.text('a')).toEqual({ ok: true, text: textOf(held) });
  });

  it('answers a missing id, also where only a text is stored', async () => {
    const { store, put, dump } = await withFile();
    await put('text', textKey('alone'));
    const before = await dump();
    const missing = failed('persistence.version-missing');
    for (const id of ['none', 'alone', '']) {
      expect(await store.read(id)).toEqual(missing);
      expect(await store.text(id)).toEqual(missing);
      expect(await store.rename(id, 'New')).toEqual(missing);
      expect(await store.remove(id)).toEqual(missing);
    }
    expect(await dump()).toEqual(before);
  });

  it('refuses to read a newer or damaged version, and gives its text as stored', async () => {
    const { store, putVersion } = await withFile();
    const text = `${textOf(envelope(1))}  \u00e9\n`;
    await putVersion('newer', NEWER, text);
    await putVersion('damaged', DAMAGED, text);
    await putVersion('later', { versionFormat: 2 });
    await putVersion('bare', info());
    expect(await store.read('newer')).toEqual(failed('persistence.version-newer'));
    expect(await store.read('damaged')).toEqual(failed('persistence.version-damaged'));
    expect(await store.read('later')).toEqual(failed('persistence.version-newer'));
    expect(await store.read('bare')).toEqual(failed('persistence.version-damaged'));
    expect(await store.text('newer')).toEqual({ ok: true, text });
    expect(await store.text('damaged')).toEqual({ ok: true, text });
    expect(await store.text('later')).toEqual(failed('persistence.version-damaged'));
    expect(await store.text('bare')).toEqual(failed('persistence.version-damaged'));
  });

  it("answers the parser's code and path for a readable info", async () => {
    const { store, putVersion } = await withFile();
    const value = JSON.parse(textOf(envelope(1))) as { document: object };
    const { schemaVersion, ...rest } = value.document as { schemaVersion: number };
    const later = {
      ...value,
      document: { schemaVersion, formatRevision: FORMAT_REVISION + 1, ...rest },
    };
    await putVersion('later', info(), JSON.stringify(later));
    await putVersion('odd', info(), '{}');
    await putVersion('broken', info(), 'text');
    expect(await store.read('later')).toEqual(
      failed('document.newer-version', '/document/formatRevision'),
    );
    expect(await store.read('odd')).toEqual(
      failed('envelope.unsupported-version', '/envelopeVersion'),
    );
    expect(await store.read('broken')).toEqual(failed('envelope.malformed-json'));
    expect(await listed(store)).toMatchObject(Array(3).fill({ state: 'readable' }));
  });

  it('renames a readable version and changes nothing else', async () => {
    const { store, get, dump } = await withFile();
    await store.add(version('a', { automatic: true }));
    await store.add(version('b'));
    const before = await dump();
    const stored = (await get(infoKey('a'))) as object;
    expect(await store.rename('a', 'n'.repeat(100))).toEqual({ ok: true });
    const renamed = { ...stored, name: 'n'.repeat(100) };
    expect(await dump()).toEqual(new Map([...before, [JSON.stringify(infoKey('a')), renamed]]));
    expect(await store.rename('a', 'n'.repeat(101))).toEqual(failed('persistence.write-failed'));
    expect(await get(infoKey('a'))).toEqual(renamed);
  });

  it('leaves a newer version as it is, and removes but does not rename a damaged one', async () => {
    const { store, putVersion, dump } = await withFile();
    await putVersion('newer', NEWER, 'later');
    await putVersion('keep', info(), 'text');
    const kept = await dump();
    await putVersion('damaged', DAMAGED, 'text');
    await putVersion('bare', info());
    const before = await dump();
    expect(await store.rename('newer', 'New')).toEqual(failed('persistence.version-newer'));
    expect(await store.remove('newer')).toEqual(failed('persistence.version-newer'));
    expect(await store.rename('damaged', 'New')).toEqual(failed('persistence.version-damaged'));
    expect(await store.rename('bare', 'New')).toEqual(failed('persistence.version-damaged'));
    expect(await dump()).toEqual(before);
    expect(await store.remove('damaged')).toEqual({ ok: true });
    expect(await store.remove('bare')).toEqual({ ok: true });
    expect(await dump()).toEqual(kept);
    expect(await store.remove('keep')).toEqual({ ok: true });
    expect(await ids(store)).toEqual(['newer']);
  });

  const taken: TakenVersions = [
    { key: infoKey('t'), value: info() },
    { key: textKey('t'), value: 'text' },
  ];
  const READ = 'persistence.read-failed';
  const WRITE = 'persistence.write-failed';
  const ROOM = 'persistence.no-room';
  it.each<[string, Method, (store: VersionStore) => Promise<unknown>, string, string]>([
    ['list', 'getAllKeys', (store) => store.list(), READ, READ],
    ['list, at an info', 'get', (store) => store.list(), READ, READ],
    ['same', 'get', (store) => store.same(envelope(1)), READ, READ],
    ['read', 'get', (store) => store.read('a'), READ, READ],
    ['text', 'get', (store) => store.text('a'), READ, READ],
    ['add, at a read', 'getAllKeys', (store) => store.add(version('b')), WRITE, ROOM],
    ['rename', 'put', (store) => store.rename('a', 'New'), WRITE, ROOM],
    ['remove', 'delete', (store) => store.remove('a'), WRITE, WRITE],
    ['putBack', 'put', (store) => store.putBack(taken), WRITE, ROOM],
  ])('answers a failed transaction: %s', async (_name, method, call, other, quota) => {
    const { store, dump } = await withFile();
    await store.add(version('a'));
    const before = await dump();
    for (const [name, code] of [
      ['UnknownError', other],
      ['QuotaExceededError', quota],
    ] as const) {
      abortNext(method, name);
      expect(await call(store)).toEqual(failed(code));
      vi.restoreAllMocks();
      expect(await dump()).toEqual(before);
    }
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => {
      throw new Error('InvalidStateError');
    });
    expect(await call(store)).toEqual(failed(other));
  });
});

describe('V158-A04 deleting a file (P6)', () => {
  /** A file with two versions and a bare text, and two files whose keys are near it. */
  async function files() {
    const page = await withFile();
    await page.store.add(version('a', { saved: 1 }));
    await page.putVersion('b', info({ extra: 1 }), 'text');
    await page.put('text', textKey('alone'));
    for (const key of ['default-2', 'defaul']) {
      await page.put(textOf(envelope(1)), key);
      await page.putVersion('a', info(), 'text', key);
    }
    const file = await page.file();
    await file.read();
    return { ...page, file };
  }
  const own = (key: string) => key === '"default"' || key.startsWith('["version","default",');

  it('leaves every version without the argument', async () => {
    const { file, dump } = await files();
    const before = await dump();
    expect(await file.clear()).toEqual({ ok: true });
    before.delete('"default"');
    expect(await dump()).toEqual(before);
  });

  it.each(['drop', 'take'] as const)(
    'deletes the entry and its versions in one transaction: %s',
    async (versions) => {
      const { file, dump } = await files();
      const before = await dump();
      const transactions = vi.spyOn(IDBDatabase.prototype, 'transaction');
      const answer = await file.clear({ versions, ids: ['b', 'a'] });
      expect(transactions).toHaveBeenCalledTimes(1);
      vi.restoreAllMocks();
      const rest = new Map([...before].filter(([key]) => !own(key)));
      expect(rest.size).toBe(6);
      expect(await dump()).toEqual(rest);
      if (versions === 'drop') expect(answer).toEqual({ ok: true });
      else {
        if (!answer.ok) throw new Error(answer.code);
        const pairs = answer.taken!.map(({ key, value }) => [JSON.stringify(key), value] as const);
        const gone = [...before].filter(([key]) => own(key) && key !== '"default"');
        expect(new Map(pairs)).toEqual(new Map(gone));
        expect(pairs).toHaveLength(5);
      }
      expect(await file.write(envelope(3))).toEqual({ ok: true, written: true });
    },
  );

  it('answers an empty list for a file without versions', async () => {
    const { file } = await withFile();
    const store = await file();
    await store.read();
    expect(await store.clear({ versions: 'take', ids: [] })).toEqual({ ok: true, taken: [] });
  });

  it('works for a store without the conflict check', async () => {
    const { at, store, dump } = await withFile();
    await store.add(version('a'));
    const result = await openDocumentStore(at);
    if (!result.ok) throw new Error(result.code);
    open.push(result.store);
    expect(await result.store.clear({ versions: 'drop', ids: [] })).toEqual(
      failed('persistence.versions-changed'),
    );
    expect(await result.store.clear({ versions: 'drop', ids: ['a'] })).toEqual({ ok: true });
    expect((await dump()).size).toBe(0);
  });

  it('refuses a conflict before it looks at the versions', async () => {
    const { file, put, dump } = await files();
    await put(textOf(envelope(4)), FILE);
    const before = await dump();
    expect(await file.clear({ versions: 'take', ids: [] })).toEqual(failed('persistence.conflict'));
    expect(await dump()).toEqual(before);
  });

  it('refuses a file with a newer version, whatever ids are named', async () => {
    const { file, putVersion, dump } = await files();
    await putVersion('n', info({ versionFormat: 2 }));
    const before = await dump();
    for (const named of [
      ['a', 'b'],
      ['a', 'b', 'n'],
    ]) {
      expect(await file.clear({ versions: 'drop', ids: named })).toEqual(
        failed('persistence.version-newer'),
      );
    }
    expect(await dump()).toEqual(before);
  });

  it('refuses ids that are not the stored ones, and then deletes with the right ones', async () => {
    const { file, store, versions, dump } = await files();
    const other = await versions();
    await other.add(version('c'));
    const before = await dump();
    const changed = failed('persistence.versions-changed');
    expect(await file.clear({ versions: 'take', ids: ['a', 'b'] })).toEqual(changed);
    expect(await file.clear({ versions: 'take', ids: ['a', 'b', 'd'] })).toEqual(changed);
    expect(await file.clear({ versions: 'take', ids: ['a', 'a', 'b'] })).toEqual(changed);
    expect(await dump()).toEqual(before);
    await other.remove('c');
    const fewer = await dump();
    expect(await file.clear({ versions: 'take', ids: ['a', 'b', 'c'] })).toEqual(changed);
    expect(await dump()).toEqual(fewer);
    expect(await file.clear({ versions: 'take', ids: ['a', 'b'] })).toMatchObject({ ok: true });
    expect(await listed(store)).toEqual([]);
  });

  it('answers a failed transaction with nothing deleted', async () => {
    const { file, dump } = await files();
    const before = await dump();
    abortNext('delete', 'UnknownError');
    expect(await file.clear({ versions: 'take', ids: ['a', 'b'] })).toEqual(
      failed('persistence.write-failed'),
    );
    vi.restoreAllMocks();
    expect(await dump()).toEqual(before);
    expect(await file.clear({ versions: 'take', ids: ['a', 'b'] })).toMatchObject({ ok: true });
  });
});

describe('V158-A04 putting versions back (P7)', () => {
  /** A file whose entry and versions were just taken. */
  async function deleted() {
    const page = await withFile();
    await page.store.add(version('a'));
    await page.putVersion('b', info({ extra: 1 }), { odd: [1] });
    await page.putVersion('bare', info());
    const before = await page.dump();
    const file = await page.file();
    await file.read();
    const answer = await file.clear({ versions: 'take', ids: ['a', 'b', 'bare'] });
    if (!answer.ok) throw new Error(answer.code);
    return { ...page, before, taken: answer.taken! };
  }

  it('answers no entry, then gives equal raw values, a version of one value included', async () => {
    const { store, taken, put, dump, before } = await deleted();
    expect(await store.putBack(taken)).toEqual(failed('persistence.no-entry'));
    expect((await dump()).size).toBe(0);
    await put(textOf(envelope()), FILE);
    expect(await store.putBack(taken)).toEqual({ ok: true });
    expect(await dump()).toEqual(before);
    expect(await store.putBack(taken)).toEqual({ ok: true });
    expect(await dump()).toEqual(before);
  });

  it('skips a version whose id exists again', async () => {
    const { store, taken, put, get } = await deleted();
    await put(textOf(envelope()), FILE);
    await store.add(version('a', { name: 'Again', envelope: envelope(3) }));
    await store.putBack(taken);
    expect(await get(infoKey('a'))).toMatchObject({ name: 'Again' });
    expect(await get(textKey('a'))).toBe(textOf(envelope(3)));
    expect((await ids(store)).sort()).toEqual(['a', 'b', 'bare']);
  });

  it('skips the text of a version that exists again without one', async () => {
    const { store, taken, put, get } = await deleted();
    await put(textOf(envelope()), FILE);
    await put(info({ name: 'Bare' }), infoKey('a'));
    await store.putBack(taken);
    expect(await get(textKey('a'))).toBeUndefined();
  });

  it('passes the limit', async () => {
    const { store, taken, put, putVersion } = await deleted();
    await put(textOf(envelope()), FILE);
    for (let index = 0; index < 50; index += 1) await putVersion(`v${index}`, info(), 'text');
    expect(await store.putBack(taken)).toEqual({ ok: true });
    expect(await listed(store)).toHaveLength(53);
  });

  it.each<[string, unknown]>([
    ['another text', textOf(envelope(4))],
    ["a newer build's", '{"envelopeVersion":2}'],
    ['a value that is not a text', { odd: 1 }],
  ])('puts them beside an entry that is %s, which stays', async (_name, entry) => {
    const { store, taken, put, get, dump, before } = await deleted();
    await put(entry, FILE);
    expect(await store.putBack(taken)).toEqual({ ok: true });
    expect(await get(FILE)).toEqual(entry);
    expect((await dump()).size).toBe(before.size);
  });
});
