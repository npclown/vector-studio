import path from 'node:path';
import {
  createEditor,
  type Command,
  type DocumentV8,
  type Editor,
} from '@vector-studio/editor-core';
import {
  FORMAT_REVISION,
  newerFormat,
  parseDocument,
  parseEnvelope,
  serializeDocument,
  serializeEnvelope,
  validateAnyDocument,
  validateDocument,
  validateFragmentTree,
} from '@vector-studio/model';
import { OBJECT_STORE_NAME, openDocumentStore } from '@vector-studio/persistence-idb';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import type * as PersistenceModule from '../../apps/next-host/src/m5-persistence';
import type * as RecordsModule from '../../apps/next-host/src/v66-file-records';
import type * as FilesModule from '../../apps/next-host/src/v66-stored-files';
import { requiredRevision, type RevisionRule } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { serializeDocumentWith } from '../../packages/model/src/serialize.js';

// V-121 (docs/plans/viz-v121-newer-documents-contract.md): a document saved by a newer version
// is told apart (A1), written with its revision (A2), and never discarded, replaced, opened or
// deleted by the store, the session or the stored files (A3 to A5); the sentences (A6).

const root = path.resolve(import.meta.dirname, '../..');
const host = (await import(
  path.join(root, 'apps/next-host/src/m5-persistence.ts')
)) as typeof PersistenceModule;
const { createFileRecords } = (await import(
  path.join(root, 'apps/next-host/src/v66-file-records.ts')
)) as typeof RecordsModule;
const { attachStoredFiles, failureText, fileStatusText } = (await import(
  path.join(root, 'apps/next-host/src/v66-stored-files.ts')
)) as typeof FilesModule;

const DB = 'v121';
const NEWER_DOCUMENT = { code: 'document.newer-version', path: '/document/formatRevision' };
const NEWER_ENVELOPE = { code: 'envelope.newer-version', path: '/envelopeVersion' };

function ok(editor: Editor, command: Command): readonly string[] {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const draw = (editor: Editor, x = 0) =>
  ok(editor, { type: 'createRectangle', frame: { x, y: 0, width: 10, height: 10 } })[0]!;
const documentOf = (editor: Editor): DocumentV8 => editor.getSnapshot().document;
const count = (editor: Editor) => Object.keys(documentOf(editor).nodes).length;

/** A document with `shapes` rectangles, and its envelope text. */
function drawn(shapes = 1) {
  const editor = createEditor();
  for (let index = 0; index < shapes; index += 1) draw(editor, index * 20);
  return { document: documentOf(editor), text: host.saveFileText(editor) };
}
type Json = Record<string, unknown>;
const json = (text: string) => JSON.parse(text) as Json & { document: Json };

/** An envelope text as a later build would write it: a later revision and a key unknown here. */
function newerDocumentText(shapes = 1): string {
  const value = json(drawn(shapes).text);
  const { schemaVersion, ...rest } = value.document;
  const nodes = rest.nodes as Record<string, Json>;
  for (const node of Object.values(nodes)) node.futureKey = { anything: [1, 2, 3] };
  value.document = { schemaVersion, formatRevision: FORMAT_REVISION + 1, ...rest };
  return `${JSON.stringify(value, null, 2)}\n`;
}
/** An envelope text of a later envelope version, with a key unknown here. */
function newerEnvelopeText(shapes = 1): string {
  return `${JSON.stringify({ ...json(drawn(shapes).text), envelopeVersion: 2, camera: {} }, null, 2)}\n`;
}
const NEWER = [
  ['a later format revision', newerDocumentText, NEWER_DOCUMENT],
  ['a later envelope version', newerEnvelopeText, NEWER_ENVELOPE],
] as const;
const DAMAGED = '{"envelopeVersion":1,"lastOpenPageId":"p","document":{"schemaVersion":8}}';

const failure = (result: { ok: boolean; code?: string; path?: string }) =>
  result.ok ? null : { code: result.code, path: result.path };

describe('V121-A1 the readers tell a newer document', () => {
  const base = () => json(drawn().text).document;
  const readers = (value: Json) => [
    failure(parseDocument(JSON.stringify(value))),
    failure(validateDocument(value)),
    failure(validateAnyDocument(value)),
  ];
  const inEnvelope = (document: unknown, more: Json = {}) =>
    failure(
      parseEnvelope(
        JSON.stringify({ envelopeVersion: 1, lastOpenPageId: 'page', document, ...more }),
      ),
    );

  it.each([9, 100])('answers schemaVersion %i as newer, whatever else is wrong', (version) => {
    const at = { code: 'document.newer-version', path: '/schemaVersion' };
    for (const value of [
      { ...base(), schemaVersion: version },
      { schemaVersion: version },
      { schemaVersion: version, nodes: 7, surprise: true },
    ]) {
      expect(readers(value)).toEqual([at, at, at]);
      expect(inEnvelope(value)).toEqual({ ...at, path: '/document/schemaVersion' });
    }
  });

  it('answers a later formatRevision on v8 as newer, whatever else is wrong', () => {
    const at = { code: 'document.newer-version', path: '/formatRevision' };
    const later = FORMAT_REVISION + 1;
    for (const value of [
      { ...base(), formatRevision: later },
      { schemaVersion: 8, formatRevision: later },
      { schemaVersion: 8, formatRevision: later + 40, pages: 'x', surprise: true },
    ]) {
      expect(readers(value)).toEqual([at, at, at]);
      expect(inEnvelope(value)).toEqual(NEWER_DOCUMENT);
    }
  });

  it('answers newer before a duplicate key, too much depth, an extra envelope key or a bad page', () => {
    const later = FORMAT_REVISION + 1;
    const deep = `${'['.repeat(400)}${']'.repeat(400)}`;
    const document = `{"schemaVersion":8,"formatRevision":${later},"id":"a","id":"b","deep":${deep}}`;
    expect(failure(parseDocument(document))).toEqual({
      code: 'document.newer-version',
      path: '/formatRevision',
    });
    for (const envelope of [
      `{"envelopeVersion":1,"lastOpenPageId":"page","document":${document}}`,
      `{"envelopeVersion":1,"lastOpenPageId":7,"document":${document}}`,
      `{"envelopeVersion":1,"viewport":{},"document":${document}}`,
      `{"envelopeVersion":1,"document":{"schemaVersion":9},"document":${document}}`,
    ]) {
      expect(failure(parseEnvelope(envelope))).toEqual(NEWER_DOCUMENT);
      expect(newerFormat(envelope)).toEqual({ ok: false, ...NEWER_DOCUMENT });
    }
  });

  it('keeps document.unsupported-version for a version that is no version', () => {
    const at = { code: 'document.unsupported-version', path: '/schemaVersion' };
    for (const version of [0, -1, 8.5, '9', null, 9.5, Infinity]) {
      expect(readers({ ...base(), schemaVersion: version })).toEqual([at, at, at]);
      expect(inEnvelope({ ...base(), schemaVersion: version })).toEqual({
        ...at,
        path: '/document/schemaVersion',
      });
    }
    const absent = base();
    delete absent.schemaVersion;
    expect(readers(absent)).toEqual([at, at, at]);
  });

  it('accepts formatRevision 1 and leaves it out of the result', () => {
    const value = { ...base(), formatRevision: 1 };
    for (const result of [
      parseDocument(JSON.stringify(value)),
      validateDocument(value),
      validateAnyDocument(value),
    ]) {
      expect(result.ok && Object.keys(result.document)).toEqual([
        'schemaVersion',
        'id',
        'pages',
        'nodes',
      ]);
      expect(result.ok && serializeDocument(result.document)).toBe(
        serializeDocument(drawn().document),
      );
    }
    const envelope = parseEnvelope(
      JSON.stringify({
        envelopeVersion: 1,
        lastOpenPageId: drawn().document.pages[0]!.id,
        document: value,
      }),
    );
    expect(envelope.ok && 'formatRevision' in envelope.envelope.document).toBe(false);
  });

  it('refuses a formatRevision that is no revision, or is on an older document', () => {
    const at = { code: 'document.invalid-field', path: '/formatRevision' };
    for (const revision of [0, -3, 1.5, '2', null, true]) {
      expect(readers({ ...base(), formatRevision: revision })).toEqual([at, at, at]);
      expect(inEnvelope({ ...base(), formatRevision: revision })).toEqual({
        ...at,
        path: '/document/formatRevision',
      });
    }
    // An older version has no revisions; `validateDocument` reads only the latest version.
    const v7 = { ...base(), schemaVersion: 7, formatRevision: 1 };
    expect(readers(v7)).toEqual([
      at,
      { code: 'document.unsupported-version', path: '/schemaVersion' },
      at,
    ]);
    expect(readers({ ...v7, formatRevision: FORMAT_REVISION + 1 })[0]).toEqual(at);
  });

  it('reports a bad formatRevision before the scan in a document, after it in an envelope', () => {
    const document = '{"schemaVersion":8,"formatRevision":0,"id":"a","id":"b"}';
    expect(failure(parseDocument(document))).toEqual({
      code: 'document.invalid-field',
      path: '/formatRevision',
    });
    expect(
      failure(parseEnvelope(`{"envelopeVersion":1,"lastOpenPageId":"p","document":${document}}`)),
    ).toEqual({ code: 'document.invalid-field', path: '/document/id' });
  });

  it('tells a newer envelope from one of no version', () => {
    const value = json(drawn().text);
    const parse = (envelopeVersion: unknown) =>
      failure(parseEnvelope(JSON.stringify({ ...value, envelopeVersion })));
    expect(parse(2)).toEqual(NEWER_ENVELOPE);
    expect(parse(77)).toEqual(NEWER_ENVELOPE);
    for (const version of [0, '2', 1.5, null, -1]) {
      expect(parse(version)).toEqual({
        code: 'envelope.unsupported-version',
        path: '/envelopeVersion',
      });
    }
    // A newer envelope is judged no further, a newer document inside it included.
    expect(
      failure(
        parseEnvelope(JSON.stringify({ envelopeVersion: 2, document: { schemaVersion: 9 } })),
      ),
    ).toEqual(NEWER_ENVELOPE);
  });

  it('keeps the codes of a clipboard fragment', () => {
    const holder = base();
    const unsupported = { code: 'document.unsupported-version', path: '/schemaVersion' };
    expect(failure(validateFragmentTree({ ...holder, schemaVersion: 9 }))).toEqual(unsupported);
    expect(validateFragmentTree(holder).ok).toBe(true);
    for (const revision of [1, FORMAT_REVISION + 1]) {
      expect(failure(validateFragmentTree({ ...holder, formatRevision: revision }))).toEqual({
        code: 'document.invalid-field',
        path: '/formatRevision',
      });
    }
  });

  it('newerFormat answers only for a newer text', () => {
    for (const [, text, at] of NEWER) expect(newerFormat(text())).toEqual({ ok: false, ...at });
    const version9 = json(drawn().text);
    version9.document.schemaVersion = 9;
    expect(newerFormat(JSON.stringify(version9))).toEqual({
      ok: false,
      code: 'document.newer-version',
      path: '/document/schemaVersion',
    });
    const v7 = json(drawn().text);
    v7.document.schemaVersion = 7;
    for (const text of [drawn().text, JSON.stringify(v7), DAMAGED, '{', '[]', 'null', '7', '']) {
      expect(newerFormat(text)).toBeNull();
    }
  });
});

describe('V121-A2 the writers say which revision a document needs', () => {
  // A test-only addition: revision 2 is "a page is named Later", revision 3 "a page is named Last".
  const named = (name: string) => (document: DocumentV8) =>
    (document.pages ?? []).some((page) => page.name === name);
  const rules: readonly RevisionRule[] = [
    { revision: 2, item: 'test', uses: named('Later') },
    { revision: 3, item: 'test', uses: named('Last') },
  ];
  const withPage = (name: string): DocumentV8 => {
    const { document } = drawn();
    return { ...document, pages: document.pages.map((page) => ({ ...page, name })) };
  };

  it('writes no key at revision 1, with the committed list and with a test list', () => {
    expect(FORMAT_REVISION).toBe(1);
    const { document } = drawn();
    expect(requiredRevision(document)).toBe(1);
    expect(serializeDocument(document)).not.toContain('formatRevision');
    expect(serializeEnvelope({ document, lastOpenPageId: document.pages[0]!.id })).not.toContain(
      'formatRevision',
    );
    expect(serializeDocumentWith(document, rules)).toBe(serializeDocument(document));
  });

  it('writes the highest revision used, directly after schemaVersion', () => {
    for (const [name, revision] of [
      ['Later', 2],
      ['Last', 3],
    ] as const) {
      const document = withPage(name);
      expect(requiredRevision(document, rules)).toBe(revision);
      const text = serializeDocumentWith(document, rules);
      expect(Object.keys(JSON.parse(text) as Json).slice(0, 3)).toEqual([
        'schemaVersion',
        'formatRevision',
        'id',
      ]);
      expect((JSON.parse(text) as Json).formatRevision).toBe(revision);
      // A reader of that revision reads it back; the one before says it is newer.
      const read = parseDocumentAt(text, revision);
      expect(read.ok && read.document).toEqual(document);
      expect(read.ok && 'formatRevision' in read.document).toBe(false);
      expect(failure(parseDocumentAt(text, revision - 1))).toEqual({
        code: 'document.newer-version',
        path: '/formatRevision',
      });
    }
  });

  it('asks its rules about a holder without pages', () => {
    const holder: { pages?: unknown } = { ...drawn().document };
    delete holder.pages;
    expect(requiredRevision(holder as DocumentV8, rules)).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------
// One browser: a fake database, records, and timers run by hand.

function storage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}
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
async function idle(rounds = 60): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setImmediate(resolve));
}
function timers() {
  const due = new Map<number, () => void>();
  let next = 0;
  return {
    set(run: () => void): unknown {
      next += 1;
      due.set(next, run);
      return next;
    },
    clear: (handle: unknown) => void due.delete(handle as number),
    /** Runs everything that is due, and what that schedules, with the store's work between. */
    async run(): Promise<void> {
      for (let round = 0; round < 5; round += 1) {
        const all = [...due.values()];
        due.clear();
        for (const each of all) each();
        await idle();
      }
    },
  };
}

const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((close) => close()));

function browser() {
  const factory = new IDBFactory();
  const local = storage();
  const put = (key: string, value: unknown) => entries(factory, (store) => store.put(value, key));
  const get = (key: string) => entries<unknown>(factory, (store) => store.get(key));
  const keys = () => entries<IDBValidKey[]>(factory, (store) => store.getAllKeys());
  const store = async (key = 'default') => {
    const opened = await openDocumentStore({
      indexedDB: factory,
      databaseName: DB,
      key,
      detectConflicts: true,
    });
    if (!opened.ok) throw new Error(opened.code);
    closers.push(() => opened.store.close());
    return opened.store;
  };
  /** A page with one persistence session on `default`, as the M8 layout has. */
  const session = async (wrapStore?: PersistenceModule.PersistenceOptions['wrapStore']) => {
    const editor = createEditor();
    const clock = timers();
    const statuses: PersistenceModule.PersistStatus[] = [];
    const attached = host.attachPersistence(editor, {
      indexedDB: factory,
      databaseName: DB,
      timers: clock,
      onStatus: (status) => statuses.push(status),
      ...(wrapStore === undefined ? {} : { wrapStore }),
    });
    closers.push(() => attached.dispose());
    await attached.ready;
    return { editor, session: attached, clock, statuses };
  };
  /** A studio tab with its stored files. */
  const tab = async (tabStorage = storage()) => {
    const editor = createEditor();
    const clock = timers();
    let now = 1000;
    const files = attachStoredFiles(editor, {
      indexedDB: factory,
      databaseName: DB,
      timers: clock,
      records: createFileRecords(
        () => local,
        () => tabStorage,
      ),
      now: () => (now += 1000),
    });
    closers.push(() => files.dispose());
    await files.ready;
    return { editor, files, clock, tabStorage };
  };
  return { factory, put, get, keys, store, session, tab };
}

const envelopeOf = (text: string) => {
  const parsed = parseEnvelope(text);
  if (!parsed.ok) throw new Error(parsed.code);
  return parsed.envelope;
};

describe('V121-A4 the store never replaces a newer entry (F5)', () => {
  it.each(NEWER)('a store that never read: %s', async (_name, text, at) => {
    const page = browser();
    const raw = text();
    await page.put('default', raw);
    const store = await page.store();
    expect(await store.write(envelopeOf(drawn(2).text))).toEqual({ ok: false, ...at });
    expect(await store.clear()).toEqual({ ok: false, ...at });
    expect(await page.get('default')).toBe(raw);
  });

  it.each(NEWER)('after it read the entry: %s', async (_name, text, at) => {
    const page = browser();
    const raw = text();
    await page.put('default', raw);
    const store = await page.store();
    expect(await store.read()).toEqual({ ok: false, ...at });
    expect(await store.write(envelopeOf(drawn(2).text))).toEqual({ ok: false, ...at });
    expect(await store.clear()).toEqual({ ok: false, ...at });
    // Again: the refusals themselves did not make the entry the store's own.
    expect(await store.read()).toEqual({ ok: false, ...at });
    expect(await store.write(envelopeOf(drawn(3).text))).toEqual({ ok: false, ...at });
    expect(await page.get('default')).toBe(raw);
  });

  it.each(NEWER)('an entry replaced by a newer one since the read: %s', async (_name, text, at) => {
    const page = browser();
    await page.put('default', drawn().text);
    const store = await page.store();
    expect((await store.read()).ok).toBe(true);
    const raw = text();
    await page.put('default', raw);
    expect(await store.write(envelopeOf(drawn(2).text))).toEqual({ ok: false, ...at });
    expect(await store.clear()).toEqual({ ok: false, ...at });
    expect(await page.get('default')).toBe(raw);
  });

  it('keeps persistence.conflict, and the rest of V43-S1, for an entry it can read or a damaged one', async () => {
    const page = browser();
    const conflict = { ok: false, code: 'persistence.conflict', path: '' };
    await page.put('default', drawn().text);
    const store = await page.store();
    expect((await store.read()).ok).toBe(true);
    for (const other of [drawn(2).text, DAMAGED, 7]) {
      await page.put('default', other);
      expect(await store.write(envelopeOf(drawn(3).text))).toEqual(conflict);
      expect(await store.clear()).toEqual(conflict);
      expect(await page.get('default')).toBe(other);
    }
    // A damaged entry that was read is still the store's to replace or clear (M5-Q11, V43-H3).
    await page.put('default', DAMAGED);
    expect(await store.read()).toMatchObject({ ok: false, code: 'document.invalid-field' });
    expect(await store.write(envelopeOf(drawn(3).text))).toEqual({ ok: true, written: true });
    await page.put('default', DAMAGED);
    expect((await store.read()).ok).toBe(false);
    expect(await store.clear()).toEqual({ ok: true });
    expect(await page.get('default')).toBeUndefined();
  });
});

describe('V121-A3 a page load on a newer entry (H1)', () => {
  it.each(NEWER)('keeps %s, offers nothing and saves nothing', async (_name, text, at) => {
    const page = browser();
    const raw = text();
    await page.put('default', raw);
    const { editor, session, clock } = await page.session();
    const status = session.status();
    expect(status).toEqual({ state: 'error', stage: 'restore', ...at });
    expect(host.newerStatus(status)).toBe('stored');
    expect(host.offersDiscard(status)).toBe(false);
    expect(host.offersOverwrite(status)).toBe(false);
    expect(session.attached()).toBe(false);
    expect(count(editor)).toBe(0);

    await session.discard();
    await session.overwrite();
    draw(editor);
    await clock.run();
    await session.flush();
    await session.discard();
    await session.overwrite();
    await idle();
    expect(await page.get('default')).toBe(raw);
    expect(session.status()).toEqual(status);
    expect(session.attached()).toBe(false);
    expect(session.unsaved()).toBe(true);
  });

  it('still offers Discard for a damaged entry, and discards it', async () => {
    const page = browser();
    await page.put('default', DAMAGED);
    const { editor, session } = await page.session();
    expect(session.status()).toMatchObject({ stage: 'restore', code: 'document.invalid-field' });
    expect(host.newerStatus(session.status())).toBeNull();
    expect(host.offersDiscard(session.status())).toBe(true);
    await session.discard();
    expect(await page.get('default')).toBeUndefined();
    expect(session.attached()).toBe(true);
    draw(editor);
    await session.flush();
    expect(session.status()).toEqual({ state: 'saved', count: 1 });
  });

  it.each(NEWER)(
    'a damaged entry that became %s before Discard is kept',
    async (_name, text, at) => {
      const page = browser();
      await page.put('default', DAMAGED);
      const { editor, session, clock } = await page.session();
      expect(host.offersDiscard(session.status())).toBe(true);
      const raw = text();
      await page.put('default', raw);
      await session.discard();
      const status = session.status();
      expect(status).toEqual({ state: 'error', stage: 'write', ...at });
      expect(host.offersDiscard(status)).toBe(false);
      expect(host.offersOverwrite(status)).toBe(false);
      expect(host.newerStatus(status)).toBe('other-tab');
      await session.discard();
      draw(editor);
      await clock.run();
      await session.flush();
      expect(await page.get('default')).toBe(raw);
      expect(session.attached()).toBe(false);
    },
  );
});

describe('V121-A4 a newer version saved from another tab (H4)', () => {
  /** A session with stored work and one unsaved edit, and the entry then made newer. */
  async function overtaken(text: () => string) {
    const page = browser();
    await page.put('default', drawn().text);
    const loaded = await page.session();
    expect(loaded.session.status()).toEqual({ state: 'restored' });
    const raw = text();
    return { page, raw, ...loaded };
  }
  const expectStopped = async (
    at: { code: string; path: string },
    { page, raw, editor, session, clock }: Awaited<ReturnType<typeof overtaken>>,
  ) => {
    const status = session.status();
    expect(status).toEqual({ state: 'error', stage: 'write', ...at });
    expect(host.newerStatus(status)).toBe('other-tab');
    expect(host.offersOverwrite(status)).toBe(false);
    expect(host.offersDiscard(status)).toBe(false);
    expect(session.attached()).toBe(false);
    expect(session.unsaved()).toBe(true);
    // Nothing tries again: an edit with its timers, a flush, either button.
    draw(editor, 300);
    await clock.run();
    await session.flush();
    await session.overwrite();
    await session.discard();
    await idle();
    expect(await page.get('default')).toBe(raw);
    expect(session.status()).toEqual(status);
    expect(session.unsaved()).toBe(true);
  };

  it.each(NEWER)('an autosave write that meets %s stops the session', async (_name, text, at) => {
    const state = await overtaken(text);
    await state.page.put('default', state.raw);
    draw(state.editor, 100);
    await state.clock.run();
    await expectStopped(at, state);
  });

  it.each(NEWER)(
    '"Save this version" over an entry that became %s writes nothing',
    async (_name, text, at) => {
      const state = await overtaken(text);
      const { page, editor, session, clock } = state;
      // First an ordinary conflict: another tab saved a document this build reads.
      const other = drawn(4).text;
      await page.put('default', other);
      draw(editor, 100);
      await clock.run();
      expect(session.status()).toMatchObject({ stage: 'write', code: 'persistence.conflict' });
      expect(host.offersOverwrite(session.status())).toBe(true);
      expect(await page.get('default')).toBe(other);
      // Then the newer version saves, and the button is pressed with a write coming due.
      await page.put('default', state.raw);
      draw(editor, 200);
      const pressed = session.overwrite();
      await clock.run();
      await pressed;
      await expectStopped(at, state);
    },
  );

  it.each(NEWER)(
    '"Save this version" after edits during the restore (V43-H5) keeps %s',
    async (_name, text, at) => {
      const page = browser();
      await page.put('default', drawn().text);
      // An edit made while the entry is read: a restore-stage conflict, autosave never attached.
      const editor = createEditor();
      const clock = timers();
      const session = host.attachPersistence(editor, {
        indexedDB: page.factory,
        databaseName: DB,
        timers: clock,
      });
      closers.push(() => session.dispose());
      draw(editor);
      await session.ready;
      expect(session.status()).toMatchObject({ stage: 'restore', code: 'persistence.conflict' });
      expect(session.attached()).toBe(false);
      const raw = text();
      await page.put('default', raw);
      await session.overwrite();
      expect(session.status()).toEqual({ state: 'error', stage: 'write', ...at });
      expect(session.attached()).toBe(false);
      draw(editor, 40);
      await clock.run();
      await session.flush();
      expect(await page.get('default')).toBe(raw);
    },
  );

  it('a session that stopped during the read of "Save this version" stays stopped', async () => {
    // The read waits at a gate, so the entry can change between the press and the read.
    let gate: Promise<void> = Promise.resolve();
    const page = browser();
    await page.put('default', drawn().text);
    const state = await page.session((store) => ({
      ...store,
      read: async () => {
        await gate;
        return store.read();
      },
      write: (envelope) => store.write(envelope),
      clear: () => store.clear(),
      close: () => store.close(),
    }));
    const { editor, session, clock } = state;
    await page.put('default', drawn(4).text);
    draw(editor, 100);
    await clock.run();
    expect(host.offersOverwrite(session.status())).toBe(true);
    let open = (): void => undefined;
    gate = new Promise((resolve) => (open = resolve));
    const pressed = session.overwrite();
    // Meanwhile a newer version saves, and a due write of this tab is refused over it.
    await page.put('default', newerDocumentText());
    draw(editor, 200);
    await clock.run();
    expect(session.status()).toEqual({ state: 'error', stage: 'write', ...NEWER_DOCUMENT });
    expect(session.attached()).toBe(false);
    // Then the newer version stores a document this build reads; the held read finds that one.
    const readable = drawn(6).text;
    await page.put('default', readable);
    open();
    await pressed;
    await clock.run();
    expect(session.attached()).toBe(false);
    expect(session.status()).toEqual({ state: 'error', stage: 'write', ...NEWER_DOCUMENT });
    expect(await page.get('default')).toBe(readable);
  });

  it('a write result that arrives after the session stopped changes nothing', async () => {
    // The write's answer waits at a gate.
    let gate: Promise<void> = Promise.resolve();
    const page = browser();
    await page.put('default', drawn().text);
    const { editor, session, clock } = await page.session((store) => ({
      read: () => store.read(),
      write: async (envelope) => {
        const result = await store.write(envelope);
        await gate;
        return result;
      },
      clear: () => store.clear(),
      close: () => store.close(),
    }));
    await page.put('default', drawn(4).text);
    draw(editor, 100);
    await clock.run();
    expect(host.offersOverwrite(session.status())).toBe(true);
    // A second write is refused as a conflict, but its answer is held.
    let open = (): void => undefined;
    gate = new Promise((resolve) => (open = resolve));
    draw(editor, 200);
    await clock.run();
    const raw = newerDocumentText();
    await page.put('default', raw);
    await session.overwrite();
    const stopped = { state: 'error', stage: 'write', ...NEWER_DOCUMENT };
    expect(session.status()).toEqual(stopped);
    open();
    await idle();
    await clock.run();
    expect(session.status()).toEqual(stopped);
    expect(host.offersOverwrite(session.status())).toBe(false);
    expect(await page.get('default')).toBe(raw);
  });

  it('"Save this version" still writes over a readable entry', async () => {
    const state = await overtaken(newerDocumentText);
    const { page, editor, session, clock } = state;
    await page.put('default', drawn(4).text);
    draw(editor, 100);
    await clock.run();
    expect(host.offersOverwrite(session.status())).toBe(true);
    await session.overwrite();
    expect(session.status()).toMatchObject({ state: 'saved' });
    expect(json((await page.get('default')) as string).document).toEqual(
      json(host.saveFileText(editor)).document,
    );
  });
});

describe('V121-A5 the stored files and a newer file (H1, H2, H3, H5)', () => {
  /** A tab on a stored file of its own, and a second, newer file named "Plan". */
  async function withNewerFile(text: () => string) {
    const page = browser();
    const tab = await page.tab();
    draw(tab.editor);
    await tab.files.flush();
    const raw = text();
    await page.put('file-newer', raw);
    const listed = await tab.files.list();
    if (!listed.ok) throw new Error(listed.code);
    expect(listed.files.map((file) => file.key).sort()).toEqual(['default', 'file-newer']);
    expect(tab.files.rename('file-newer', 'Plan')).toEqual({ ok: true });
    return { page, tab, raw };
  }

  it.each(NEWER)('open: %s is not opened and stays', async (_name, text, at) => {
    const { page, tab, raw } = await withNewerFile(text);
    const before = documentOf(tab.editor);
    const result = await tab.files.open('file-newer');
    expect(result).toEqual({ ok: false, ...at, name: 'Plan' });
    expect(documentOf(tab.editor)).toBe(before);
    expect(tab.files.attached()).toBe(true);
    expect(tab.files.status()).toMatchObject({ state: 'saved' });
    // The current file is still the one written to.
    draw(tab.editor, 50);
    await tab.files.flush();
    expect(
      Object.keys(json((await page.get('default')) as string).document.nodes as Json),
    ).toHaveLength(2);
    expect(await page.get('file-newer')).toBe(raw);
    const listed = await tab.files.list();
    expect(listed.ok && listed.files.map((file) => [file.key, file.current])).toEqual(
      expect.arrayContaining([
        ['default', true],
        ['file-newer', false],
      ]),
    );
  });

  it.each(NEWER)('open after the Leave question: %s is still refused', async (_name, text, at) => {
    const { page, tab } = await withNewerFile(() => drawn(3).text);
    // A conflict leaves unsaved work, so the open asks first.
    await page.put('default', drawn(5).text);
    draw(tab.editor, 80);
    await tab.files.flush();
    const asked = await tab.files.open('file-newer');
    expect(asked).toMatchObject({ ok: false, code: 'file.unsaved' });
    const raw = text();
    await page.put('file-newer', raw);
    const leaving = !asked.ok && asked.code === 'file.unsaved' ? asked.document : undefined;
    expect(await tab.files.open('file-newer', leaving)).toEqual({ ok: false, ...at, name: 'Plan' });
    expect(documentOf(tab.editor)).toBe(leaving);
    expect(await page.get('file-newer')).toBe(raw);
  });

  it.each(NEWER)('delete: %s is not offered, and is kept', async (_name, text, at) => {
    const { page, tab, raw } = await withNewerFile(text);
    expect(await tab.files.askRemoval('file-newer')).toEqual({ ok: false, ...at, name: 'Plan' });
    expect(await page.get('file-newer')).toBe(raw);
    expect((await page.keys()).sort()).toEqual(['default', 'file-newer']);
  });

  it.each(NEWER)(
    'delete and undo: a file that became %s meanwhile is kept',
    async (_name, text, at) => {
      const { page, tab } = await withNewerFile(() => drawn(3).text);
      // Between the question and Delete.
      const first = await tab.files.askRemoval('file-newer');
      if (!first.ok) throw new Error(first.code);
      const raw = text();
      await page.put('file-newer', raw);
      expect(await first.confirm()).toEqual({ ok: false, ...at, name: 'Plan' });
      expect(await page.get('file-newer')).toBe(raw);
      // Between Delete and Undo.
      await page.put('file-newer', drawn(3).text);
      const second = await tab.files.askRemoval('file-newer');
      if (!second.ok) throw new Error(second.code);
      const removed = await second.confirm();
      if (!removed.ok || removed.undo === null) throw new Error('not removed');
      expect(await page.get('file-newer')).toBeUndefined();
      await page.put('file-newer', raw);
      expect(await removed.undo()).toEqual({ ok: false, ...at, name: 'Plan' });
      expect(await page.get('file-newer')).toBe(raw);
    },
  );

  it.each(NEWER)('page load on %s: kept, and New file goes elsewhere', async (_name, text, at) => {
    const page = browser();
    const raw = text();
    await page.put('default', raw);
    const tab = await page.tab();
    const status = tab.files.status();
    expect(status).toEqual({ state: 'error', stage: 'restore', ...at });
    expect(host.offersDiscard(status)).toBe(false);
    expect(tab.files.attached()).toBe(false);
    await tab.files.discard();
    await tab.files.overwrite();
    expect(await page.get('default')).toBe(raw);

    expect(await tab.files.create()).toEqual({ ok: true });
    draw(tab.editor);
    await tab.files.flush();
    expect(tab.files.status()).toMatchObject({ state: 'saved' });
    const all = await page.keys();
    expect(all).toHaveLength(2);
    expect(await page.get('default')).toBe(raw);
    // And back: the newer file is refused, the new file stays on screen.
    expect(await tab.files.open('default')).toMatchObject({ ok: false, ...at });
    expect(count(tab.editor)).toBe(1);
    expect(await page.get('default')).toBe(raw);
  });

  it.each(NEWER)(
    'a newer tab saves the open file (%s): every way out keeps it',
    async (_name, text, at) => {
      const { page, tab } = await withNewerFile(() => drawn(3).text);
      const raw = text();
      await page.put('default', raw);
      draw(tab.editor, 60);
      await tab.clock.run();
      expect(tab.files.status()).toEqual({ state: 'error', stage: 'write', ...at });
      expect(tab.files.attached()).toBe(false);
      // Each change of file first asks, because the work here is unsaved.
      const shown = documentOf(tab.editor);
      for (const leave of [
        (leaving?: DocumentV8) => tab.files.create(leaving),
        (leaving?: DocumentV8) => tab.files.openText(drawn(2).text, 'two.vstudio.json', leaving),
        (leaving?: DocumentV8) => tab.files.open('file-newer', leaving),
      ]) {
        expect(await leave()).toMatchObject({ ok: false, code: 'file.unsaved' });
        expect(await page.get('default')).toBe(raw);
      }
      // Agreed to: the file is left and its newer copy is still there.
      expect(await tab.files.create(shown)).toEqual({ ok: true });
      await tab.files.flush();
      await tab.clock.run();
      expect(await page.get('default')).toBe(raw);
    },
  );

  it.each(NEWER)(
    'a newer tab saves the open file (%s): Open file and another file, agreed to, keep it',
    async (_name, text, at) => {
      for (const leave of ['openText', 'open'] as const) {
        const { page, tab } = await withNewerFile(() => drawn(3).text);
        const raw = text();
        await page.put('default', raw);
        draw(tab.editor, 60);
        await tab.clock.run();
        expect(tab.files.status()).toEqual({ state: 'error', stage: 'write', ...at });
        const shown = documentOf(tab.editor);
        expect(
          leave === 'open'
            ? await tab.files.open('file-newer', shown)
            : await tab.files.openText(drawn(2).text, 'two.vstudio.json', shown),
        ).toEqual({ ok: true });
        expect(count(tab.editor)).toBe(leave === 'open' ? 3 : 2);
        draw(tab.editor, 90);
        await tab.files.flush();
        await tab.clock.run();
        expect(tab.files.status()).toMatchObject({ state: 'saved' });
        expect(await page.get('default')).toBe(raw);
      }
    },
  );

  it.each(NEWER)('Open file with %s changes nothing', async (_name, text, at) => {
    const page = browser();
    const tab = await page.tab();
    draw(tab.editor);
    await tab.files.flush();
    const before = documentOf(tab.editor);
    const stored = await page.get('default');
    expect(await tab.files.openText(text(), 'later.vstudio.json')).toEqual({ ok: false, ...at });
    expect(documentOf(tab.editor)).toBe(before);
    expect(await page.keys()).toEqual(['default']);
    expect(await page.get('default')).toBe(stored);
    // Without stored files (the M8 layout), the same text loads nothing either.
    const editor = createEditor();
    const empty = documentOf(editor);
    expect(host.restoreEnvelope(editor, text())).toEqual({ ok: false, ...at });
    expect(documentOf(editor)).toBe(empty);
  });
});

describe('V121-A6 the sentences', () => {
  const error = (stage: PersistenceModule.PersistStage, at: { code: string; path: string }) =>
    ({ state: 'error', stage, ...at }) as PersistenceModule.PersistStatus;

  it.each(NEWER)('the status for %s', (_name, _text, at) => {
    const stored = error('restore', at);
    expect(host.studioPersistLabel(stored)).toBe(
      'Saved by a newer version of Vector Studio. Not opened; the stored copy is kept. Changes here are not saved: use New file.',
    );
    expect(host.persistStatusLabel(stored)).toBe(`persist: error ${at.code} ${at.path}`);
    expect(host.newerPersistNote(stored)).toBe(
      'Saved by a newer version of Vector Studio. The stored copy is kept; changes here are not saved.',
    );
    const otherTab =
      'A newer version of Vector Studio saved this file in another tab. That copy is kept. Your changes here are not saved: use Save file to keep them.';
    for (const stage of ['write', 'discard'] as const) {
      const status = error(stage, at);
      expect(host.studioPersistLabel(status)).toBe(otherTab);
      expect(host.newerPersistNote(status)).toBe(otherTab);
      expect(host.newerStatus(status)).toBe('other-tab');
      expect(host.offersDiscard(status)).toBe(false);
      expect(host.offersOverwrite(status)).toBe(false);
    }
  });

  it('the Leave question says that the other copy is kept, for a conflict and for H4', () => {
    const conflict = error('write', { code: 'persistence.conflict', path: '' });
    expect(host.keepsOtherCopy(conflict)).toBe(true);
    for (const [, , at] of NEWER) {
      expect(host.keepsOtherCopy(error('write', at))).toBe(true);
      expect(host.keepsOtherCopy(error('discard', at))).toBe(true);
      // After a page load on a newer file nothing of this tab's was ever saved beside it.
      expect(host.keepsOtherCopy(error('restore', at))).toBe(false);
    }
    for (const status of [
      null,
      { state: 'saved', count: 1 },
      error('write', { code: 'persistence.write-failed', path: '' }),
      error('restore', { code: 'document.invalid-field', path: '/document/id' }),
    ] as (PersistenceModule.PersistStatus | null)[]) {
      expect(host.keepsOtherCopy(status)).toBe(false);
    }
  });

  it('no newer sentence for any other status', () => {
    for (const status of [
      null,
      { state: 'restored' },
      { state: 'saved', count: 2 },
      error('restore', { code: 'document.invalid-field', path: '/document/id' }),
      error('restore', { code: 'document.unsupported-version', path: '/document/schemaVersion' }),
      error('write', { code: 'persistence.conflict', path: '' }),
    ] as (PersistenceModule.PersistStatus | null)[]) {
      expect(host.newerStatus(status)).toBeNull();
      expect(host.newerPersistNote(status)).toBeNull();
    }
    expect(
      host.studioPersistLabel(error('restore', { code: 'document.invalid-field', path: '/x' })),
    ).toBe('Not saved: document.invalid-field /x');
  });

  it.each(NEWER)('the dialog and the file status for %s', (_name, _text, at) => {
    const named =
      '“Plan” was saved by a newer version of Vector Studio. It cannot be opened here and is kept as it is.';
    const fromDisk =
      'That file was saved by a newer version of Vector Studio and cannot be opened here.';
    // The Files dialog: open, Delete and Undo.
    expect(failureText({ ...at, name: 'Plan' })).toBe(named);
    // The file status: "Open file", and a stored file after the Leave question.
    expect(fileStatusText({ ok: false, ...at })).toBe(fromDisk);
    expect(fileStatusText({ ok: false, ...at, name: 'Plan' })).toBe(named);
  });

  it('keeps the other texts', () => {
    expect(failureText({ code: 'persistence.conflict', path: '' })).toBe(
      'Another tab has saved this file since. It was not deleted.',
    );
    expect(failureText({ code: 'document.invalid-field', path: '/a' })).toBe(
      'That did not work: document.invalid-field /a',
    );
    expect(fileStatusText({ ok: true })).toBe('');
    expect(fileStatusText({ ok: true }, 'opened')).toBe('opened');
    expect(fileStatusText({ ok: false, code: 'envelope.malformed-json', path: '' })).toBe(
      'error envelope.malformed-json',
    );
  });
});
