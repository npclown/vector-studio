import {
  FORMAT_REVISION,
  isSplitEnvelopeText,
  parseEnvelope,
  serializeEnvelope,
  serializeSplitEnvelope,
  type ImageAsset,
  type PersistenceEnvelope,
} from '@vector-studio/model';
import {
  DATABASE_VERSION,
  listDocumentKeys,
  OBJECT_STORE_NAME,
  openDocumentStore,
  openVersionStore,
  type ClearOptions,
  type DocumentStore,
  type DocumentStoreOptions,
} from '@vector-studio/persistence-idb';
import { IDBDatabase, IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { image, withImages, type Images } from '../support/v179-images.js';

// V-179 U1 (docs/plans/viz-v179-stored-images-contract.md): the stored images of a file against
// fake-indexeddb, V179-A02 to A07. Raw values are read past the adapter.

const DB = 'v179';
const FILE = 'default';
/** Files whose keys are near the one under test; each test ends with them unchanged. */
const NEIGHBOURS = ['defaul', 'default-2', 'default,image'];

const [a, b, c] = [image(1), image(2), image(3)];
const keysOf = (images: Images) => images.map(([key]) => key).sort();
const whole = (held: PersistenceEnvelope) => serializeEnvelope(held);
const split = (held: PersistenceEnvelope) => serializeSplitEnvelope(held).text;
const imageKey = (hash: string, file = FILE) => ['image', file, hash];

const WRITTEN = { ok: true, written: true };
const UNCHANGED = { ok: true, written: false };
const failed = (code: string, path = '') => ({ ok: false, code, path });
const CONFLICT = failed('persistence.conflict');
const WRITE_FAILED = failed('persistence.write-failed');

type Method = 'get' | 'getAll' | 'getAllKeys' | 'count' | 'put' | 'delete';
const methods = IDBObjectStore.prototype as unknown as Record<
  Method,
  (this: IDBObjectStore, ...args: unknown[]) => IDBRequest
>;

/** Lists the requests made from now on, as `method key`; a listing has no key. */
function requests(): string[] {
  const log: string[] = [];
  for (const method of ['get', 'getAll', 'getAllKeys', 'count', 'put', 'delete'] as const) {
    const original = methods[method];
    vi.spyOn(methods, method).mockImplementation(function (
      this: IDBObjectStore,
      ...args: unknown[]
    ) {
      const key = method === 'put' ? args[1] : args[0];
      log.push(key === undefined ? method : `${method} ${JSON.stringify(key)}`);
      return original.apply(this, args);
    });
  }
  return log;
}

/** Aborts the transaction right after the first `method` request whose key `matches`. */
function abortAfter(method: Method, name: string, matches: (key: unknown) => boolean): void {
  const original = methods[method];
  let done = false;
  vi.spyOn(methods, method).mockImplementation(function (this: IDBObjectStore, ...args: unknown[]) {
    const request = original.apply(this, args);
    if (!done && matches(method === 'put' ? args[1] : args[0])) {
      done = true;
      (this.transaction as unknown as { _abort(name: string): void })._abort(name);
    }
    return request;
  });
}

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
const checks: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const check of checks.splice(0)) await check();
  open.splice(0).forEach((store) => store.close());
});

/** One browser's database, with the neighbour files already split. */
async function browser() {
  const factory = new IDBFactory();
  const at = { indexedDB: factory, databaseName: DB };
  const get = (key: IDBValidKey) => raw<unknown>(factory, (store) => store.get(key));
  const put = (value: unknown, key: IDBValidKey) => raw(factory, (store) => store.put(value, key));
  const remove = (key: IDBValidKey) => raw(factory, (store) => store.delete(key));
  /** Every key with its value, neighbours apart. */
  const all = async (near: boolean) => {
    const keys = await raw(factory, (store) => store.getAllKeys());
    const values = await raw(factory, (store) => store.getAll());
    return new Map(
      keys
        .map((key, index) => [key, values[index] as unknown] as const)
        .filter(
          ([key]) => near === NEIGHBOURS.includes((Array.isArray(key) ? key[1] : key) as string),
        )
        .map(([key, value]) => [JSON.stringify(key), value]),
    );
  };
  const dump = () => all(false);
  const open_ = async (options: Omit<DocumentStoreOptions, 'indexedDB' | 'databaseName'>) => {
    const result = await openDocumentStore({ ...at, ...options });
    if (!result.ok) throw new Error(result.code);
    open.push(result.store);
    return result.store;
  };
  /** The studio's store after U2, and the one of today. */
  const splitting = (key = FILE) => open_({ key, detectConflicts: true, splitImages: true });
  const plain = (key = FILE) => open_({ key, detectConflicts: true });
  const versions = async () => {
    const result = await openVersionStore({ ...at, key: FILE });
    if (!result.ok) throw new Error(result.code);
    open.push(result.versions);
    return result.versions;
  };
  /** S4: the image keys of the file are exactly its entry's list. */
  const invariant = async () => {
    const entry = await get(FILE);
    const listed =
      typeof entry === 'string' && isSplitEnvelopeText(entry)
        ? (JSON.parse(entry) as { images: string[] }).images
        : [];
    const stored = [...(await dump()).keys()].filter((key) => key.startsWith('["image"'));
    expect(stored).toEqual(listed.map((hash) => JSON.stringify(imageKey(hash))));
  };
  for (const key of NEIGHBOURS) {
    await (await splitting(key)).write(withImages([a, b], { name: key }));
  }
  const near = await all(true);
  expect(near.size).toBe(NEIGHBOURS.length * 3);
  checks.push(async () => {
    expect(await all(true)).toEqual(near);
    const keys = await raw(factory, (store) => store.getAllKeys());
    // A07: no string key but the files' own.
    for (const key of keys) {
      if (typeof key === 'string') expect([FILE, ...NEIGHBOURS]).toContain(key);
    }
  });
  return {
    factory,
    at,
    get,
    put,
    remove,
    dump,
    open: open_,
    splitting,
    plain,
    versions,
    invariant,
  };
}

type Page = Awaited<ReturnType<typeof browser>>;

async function envelopeIn(store: DocumentStore): Promise<PersistenceEnvelope | null> {
  const result = await store.read();
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.envelope;
}

/** A file split with images `a` and `b`, and the store that wrote it. */
async function splitFile() {
  const page = await browser();
  const held = withImages([a, b]);
  const store = await page.splitting();
  expect(await store.write(held)).toEqual(WRITTEN);
  return { ...page, held, store };
}

describe('V179-A02 the stored layout (S1 to S4)', () => {
  it('stores the split text and each image under its own key', async () => {
    const { held, get, dump, invariant } = await splitFile();
    expect(await get(FILE)).toBe(split(held));
    for (const [key, asset] of [a, b]) {
      const value = (await get(imageKey(key))) as ImageAsset;
      expect(value).toEqual(asset);
      expect(Object.keys(value)).toEqual(['mimeType', 'width', 'height', 'data']);
    }
    expect((await dump()).size).toBe(3);
    await invariant();
  });

  it('stores a document without images whole, also where its table is empty', async () => {
    const page = await browser();
    const store = await page.splitting();
    const bare = withImages([]);
    expect(await store.write(bare)).toEqual(WRITTEN);
    expect(await page.dump()).toEqual(new Map([['"default"', whole(bare)]]));
    expect(await store.read()).toEqual({ ok: true, envelope: bare });
    const empty = { ...bare, document: { ...bare.document, images: {} } };
    expect(await store.write(empty)).toEqual(UNCHANGED);
  });

  it('goes from whole to split and back as the images come and go', async () => {
    const page = await browser();
    const store = await page.splitting();
    for (const images of [[], [a], [], [a, b], [c], []] as Images[]) {
      const held = withImages(images);
      expect(await store.write(held)).toEqual(WRITTEN);
      expect(await page.get(FILE)).toBe(images.length === 0 ? whole(held) : split(held));
      await page.invariant();
      expect(await envelopeIn(await page.splitting())).toEqual(held);
    }
  });

  it('keeps an image no layer uses', async () => {
    const page = await browser();
    const held = withImages([a], { unused: [c] });
    expect(await (await page.splitting()).write(held)).toEqual(WRITTEN);
    await page.invariant();
    expect(await envelopeIn(await page.splitting())).toEqual(held);
  });

  it('is not seen by the key list, and leaves the database as it was made', async () => {
    const { at, factory } = await splitFile();
    expect(await listDocumentKeys(at)).toEqual({ ok: true, keys: [...NEIGHBOURS, FILE].sort() });
    const database = await new Promise<IDBDatabase>((resolve) => {
      const opening = factory.open(DB);
      opening.onsuccess = () => resolve(opening.result);
    });
    expect([database.version, [...database.objectStoreNames]]).toEqual([1, [OBJECT_STORE_NAME]]);
    database.close();
  });

  it('leaves the versions as before', async () => {
    const { held, store, versions, get, invariant } = await splitFile();
    const kept = await versions();
    const added = { id: 'v', name: 'Kept', saved: 1, automatic: false, envelope: held };
    expect(await kept.add(added)).toMatchObject({ ok: true, written: true });
    expect(await get(['version', FILE, 'text', 'v'])).toBe(whole(held));
    expect(await store.write(withImages([]))).toEqual(WRITTEN);
    expect(await kept.list()).toMatchObject({ ok: true, versions: [{ id: 'v' }] });
    expect(await kept.read('v')).toEqual({ ok: true, envelope: held });
    // A restored version brings its images along.
    expect(await store.write(held)).toEqual(WRITTEN);
    await invariant();
  });
});

describe('V179-A03 what a save asks of the store (P3, P4)', () => {
  const putText = `put "${FILE}"`;
  const getText = `get "${FILE}"`;
  const key = (hash: string) => JSON.stringify(imageKey(hash));

  it('puts the text alone after an edit, of the same length for small and large images', async () => {
    const lengths = [];
    for (const bytes of [1000, 4_000_000]) {
      const page = await browser();
      const images = [image(1, bytes), image(2, bytes)];
      const store = await page.splitting();
      await store.write(withImages(images));
      const log = requests();
      expect(await store.write(withImages(images, { name: 'Page 2' }))).toEqual(WRITTEN);
      expect(log).toEqual([getText, 'getAllKeys', putText]);
      vi.restoreAllMocks();
      lengths.push(((await page.get(FILE)) as string).length);
    }
    expect(lengths[1]).toBe(lengths[0]);
  });

  it('puts and deletes the one image that comes or goes', async () => {
    const { store, invariant } = await splitFile();
    const log = requests();
    const step = async (images: Images, change: string) => {
      log.length = 0;
      expect(await store.write(withImages(images))).toEqual(WRITTEN);
      expect(log).toEqual([getText, 'getAllKeys', change, putText]);
    };
    await step([a, b, c], `put ${key(c[0])}`);
    await step([a, c], `delete ${key(b[0])}`);
    await step([a, b, c], `put ${key(b[0])}`);
    vi.restoreAllMocks();
    await invariant();
  });

  it('puts nothing for an equal text', async () => {
    const { held, store } = await splitFile();
    const log = requests();
    expect(await store.write(held)).toEqual(UNCHANGED);
    expect(log).toEqual([getText]);
  });

  it("reads an asset's data once, at its put", async () => {
    const page = await browser();
    const reads: string[] = [];
    const counting = (images: Images, name: string): PersistenceEnvelope => {
      const held = withImages(images, { name });
      const table = Object.entries(held.document.images!).map(([hash, asset]) => [
        hash,
        {
          ...asset,
          get data() {
            reads.push(hash);
            return asset.data;
          },
        },
      ]);
      return {
        ...held,
        document: {
          ...held.document,
          images: Object.fromEntries(table) as Record<string, ImageAsset>,
        },
      };
    };
    const store = await page.splitting();
    expect(await store.write(counting([a, b], 'One'))).toEqual(WRITTEN);
    expect([...reads].sort()).toEqual(keysOf([a, b]));
    expect(await store.write(counting([a, b], 'Two'))).toEqual(WRITTEN);
    expect(reads).toHaveLength(2);
    expect(await store.write(counting([a, b, c], 'Two'))).toEqual(WRITTEN);
    expect(reads.slice(2)).toEqual([c[0]]);
    await page.invariant();
  });
});

describe('V179-A04 moving an existing file (S6)', () => {
  /** A database of main 7329d5b: the whole entry of a document with images. */
  async function old() {
    const page = await browser();
    const held = withImages([a, b], { name: '첫 페이지' });
    await (await page.plain()).write(held);
    expect(await page.dump()).toEqual(new Map([['"default"', whole(held)]]));
    return { ...page, held };
  }
  const edited = withImages([a, b, c], { name: '둘째' });

  it('reads it, leaves it, and splits it at the next changed save', async () => {
    const page = await old();
    const before = await page.dump();
    const store = await page.splitting();
    const read = await store.read();
    expect(read).toEqual({ ok: true, envelope: page.held });
    expect(await page.dump()).toEqual(before);
    expect(await store.write(edited)).toEqual(WRITTEN);
    expect(await page.get(FILE)).toBe(split(edited));
    await page.invariant();
    expect(await envelopeIn(await page.splitting())).toEqual(edited);
  });

  const text = (key: unknown) => key === FILE;
  const lastImage = (key: unknown) => Array.isArray(key) && key[2] === keysOf([a, b, c])[2];
  it.each<[string, string, (key: unknown) => boolean]>([
    ['after the image puts', 'AbortError', lastImage],
    ["after the text's put", 'AbortError', text],
    ['after the image puts, no room', 'QuotaExceededError', lastImage],
    ["after the text's put, no room", 'QuotaExceededError', text],
  ])('leaves the whole entry when the move is stopped %s', async (_name, error, matches) => {
    const page = await old();
    const store = await page.splitting();
    await store.read();
    const before = await page.dump();
    abortAfter('put', error, matches);
    const log: unknown[] = [];
    const put = methods.put;
    vi.spyOn(methods, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      log.push(args[1]);
      return put.apply(this, args);
    });
    expect(await store.write(edited)).toEqual(WRITE_FAILED);
    // The images came before the text, so the stop was where its name says.
    expect(log.map((key) => Array.isArray(key)).slice(0, 3)).toEqual([true, true, true]);
    vi.restoreAllMocks();
    expect(await page.dump()).toEqual(before);
    expect(await envelopeIn(await page.splitting())).toEqual(page.held);
    expect(await store.write(edited)).toEqual(WRITTEN);
    await page.invariant();
    expect(await envelopeIn(await page.splitting())).toEqual(edited);
  });

  it('keeps a split entry and its images when a later save is stopped', async () => {
    const page = await splitFile();
    const before = await page.dump();
    abortAfter('put', 'AbortError', text);
    // It would delete b and put c.
    expect(await page.store.write(withImages([a, c]))).toEqual(WRITE_FAILED);
    vi.restoreAllMocks();
    expect(await page.dump()).toEqual(before);
    expect(await page.store.write(withImages([a, c]))).toEqual(WRITTEN);
    await page.invariant();
  });
});

describe('V179-A05 two stores on one file', () => {
  const clears: (ClearOptions | undefined)[] = [undefined, { versions: 'take', ids: [] }];

  it.each(['splitting', 'plain'] as const)(
    'refuses with a conflict over another tab’s split entry: %s',
    async (kind) => {
      const page = await splitFile();
      const before = await page.dump();
      const other = await page[kind]();
      const log = requests();
      expect(await other.write(withImages([c]))).toEqual(CONFLICT);
      for (const options of clears) expect(await other.clear(options)).toEqual(CONFLICT);
      expect(log).toEqual([getText(), getText(), getText()]);
      vi.restoreAllMocks();
      expect(await page.dump()).toEqual(before);
    },
  );
  const getText = () => `get "${FILE}"`;

  it('stores an image again that the other tab’s save removed', async () => {
    const page = await splitFile();
    const other = await page.splitting();
    const held = await envelopeIn(other);
    expect(await page.store.write(withImages([a]))).toEqual(WRITTEN);
    expect(await page.get(imageKey(b[0]))).toBeUndefined();
    expect(await other.write(held!)).toEqual(CONFLICT);
    await envelopeIn(other);
    expect(await other.write(held!)).toEqual(WRITTEN);
    await page.invariant();
    expect(await envelopeIn(page.store)).toEqual(held);
  });

  it('reads one of two documents whole between two saves', async () => {
    const page = await splitFile();
    const other = await page.splitting();
    const next = withImages([c]);
    const [, before, , between] = await Promise.all([
      page.store.write(page.held),
      other.read(),
      page.store.write(next),
      other.read(),
    ]);
    for (const read of [before, between]) {
      expect(read.ok).toBe(true);
      if (read.ok) expect([page.held, next]).toContainEqual(read.envelope);
    }
    expect(await envelopeIn(other)).toEqual(next);
  });

  const newer = (held: PersistenceEnvelope): [string, string][] => [
    [
      split(held).replace('"envelopeVersion": 2', '"envelopeVersion": 3'),
      'envelope.newer-version /envelopeVersion',
    ],
    [
      split(held).replace(
        '"schemaVersion": 8',
        `"schemaVersion": 8,\n    "formatRevision": ${FORMAT_REVISION + 1}`,
      ),
      'document.newer-version /document/formatRevision',
    ],
  ];
  it.each([
    ['splitting', 0],
    ['splitting', 1],
    ['plain', 0],
    ['plain', 1],
  ] as const)('never replaces a newer entry: %s, %i', async (kind, index) => {
    const page = await splitFile();
    const [text, answer] = newer(page.held)[index]!;
    await page.put(text, FILE);
    const before = await page.dump();
    const store = await page[kind]();
    const [code, path] = answer.split(' ');
    for (const attempt of [
      () => store.write(withImages([c])),
      () => store.clear(),
      () => store.clear({ versions: 'drop', ids: [] }),
      () => store.read(),
      () => store.write(withImages([c])),
      () => store.clear(),
      // A store that had known the entry before the newer build saved it.
      () => page.store.write(withImages([c])),
      () => page.store.clear(),
    ]) {
      expect(await attempt()).toEqual(failed(code!, path));
    }
    expect(await page.dump()).toEqual(before);
  });
});

describe('V179-A06 a store without the option, and the clears (P2, P5, P6)', () => {
  const entry = `"${FILE}"`;

  it('reads a split entry, says so, and writes it whole', async () => {
    const page = await splitFile();
    const store = await page.plain();
    const read = await store.read();
    expect(read).toEqual({ ok: true, envelope: page.held, split: true });
    // The same document: only its form differs.
    expect(await store.write(page.held)).toEqual(WRITTEN);
    expect(await page.dump()).toEqual(new Map([[entry, whole(page.held)]]));
    const again = await store.read();
    expect(again).toEqual({ ok: true, envelope: page.held });
    expect(again).not.toHaveProperty('split');
    expect(parseEnvelope((await page.get(FILE)) as string).ok).toBe(true);
  });

  it('says split for a split entry alone', async () => {
    const page = await splitFile();
    expect(await page.store.read()).toEqual({ ok: true, envelope: page.held, split: true });
    await page.store.write(withImages([]));
    expect(await page.store.read()).not.toHaveProperty('split');
    await page.store.clear();
    expect(await page.store.read()).toEqual({ ok: true, envelope: null });
  });

  it.each([true, false])(
    'asks what it asked before for a file that was never split, conflicts %s',
    async (detectConflicts) => {
      const page = await browser();
      const store = await page.open({ detectConflicts });
      const first = detectConflicts ? [`get ${entry}`] : [];
      const log = requests();
      const asks = async (run: () => Promise<unknown>, expected: string[]) => {
        log.length = 0;
        expect(await run()).toMatchObject({ ok: true });
        expect(log).toEqual(expected);
      };
      await asks(() => store.write(withImages([a])), [...first, `put ${entry}`]);
      await asks(() => store.read(), [`get ${entry}`]);
      await asks(() => store.write(withImages([a])), first);
      await asks(() => store.write(withImages([a, b])), [...first, `put ${entry}`]);
      await asks(() => store.clear(), [...first, `delete ${entry}`]);
      await asks(() => store.write(withImages([a])), [...first, `put ${entry}`]);
      await asks(
        () => store.clear({ versions: 'drop', ids: [] }),
        [...first, 'getAllKeys', `delete ${entry}`],
      );
    },
  );

  it('works without the conflict check, for a known split entry', async () => {
    for (const ends of ['write', 'clear'] as const) {
      const page = await splitFile();
      const store = await page.open({});
      expect(await store.read()).toMatchObject({ ok: true, split: true });
      if (ends === 'clear') {
        expect(await store.clear()).toEqual({ ok: true });
        expect((await page.dump()).size).toBe(0);
      } else {
        expect(await store.write(withImages([a]))).toEqual(WRITTEN);
        expect((await page.dump()).size).toBe(1);
      }
    }
    const page = await browser();
    const store = await page.open({ splitImages: true });
    for (const images of [[a, b], [b, c], []] as Images[]) {
      expect(await store.write(withImages(images))).toEqual(WRITTEN);
      expect(await store.write(withImages(images))).toEqual(UNCHANGED);
      await page.invariant();
    }
  });

  it.each<[string, 'splitting' | 'plain', ClearOptions | undefined]>([
    ['without the argument', 'splitting', undefined],
    ['without the argument, by a store without the option', 'plain', undefined],
    ['with the versions', 'splitting', { versions: 'take', ids: ['v'] }],
    ['with the versions, by a store without the option', 'plain', { versions: 'take', ids: ['v'] }],
    ['with the versions dropped', 'plain', { versions: 'drop', ids: ['v'] }],
  ])('clears the entry with its images in one transaction: %s', async (_name, kind, options) => {
    const page = await splitFile();
    const kept = await page.versions();
    await kept.add({ id: 'v', name: 'V', saved: 1, automatic: false, envelope: page.held });
    const store = await page[kind]();
    await store.read();
    const before = await page.dump();
    const transactions = vi.spyOn(IDBDatabase.prototype, 'transaction');
    const log = requests();
    const answer = await store.clear(options);
    expect(transactions).toHaveBeenCalledTimes(1);
    expect(log.filter((request) => request === 'getAllKeys')).toHaveLength(1);
    expect(log.filter((request) => request.startsWith('get ["image"'))).toEqual([]);
    vi.restoreAllMocks();
    const versions = new Map([...before].filter(([key]) => key.startsWith('["version"')));
    expect(versions.size).toBe(2);
    expect(await page.dump()).toEqual(options === undefined ? versions : new Map());
    if (options?.versions !== 'take') {
      expect(answer).toEqual({ ok: true });
      return;
    }
    if (!answer.ok) throw new Error(answer.code);
    const taken = answer.taken!.map(({ key, value }) => [JSON.stringify(key), value] as const);
    expect(new Map(taken)).toEqual(versions);
    // The Undo of a delete: the entry from memory, then the versions.
    const undo = await page.splitting();
    expect(await undo.write(page.held)).toEqual(WRITTEN);
    expect(await kept.putBack(answer.taken!)).toEqual({ ok: true });
    expect(await page.dump()).toEqual(before);
    expect(await envelopeIn(undo)).toEqual(page.held);
  });

  it('leaves every key when a clear is refused or fails', async () => {
    const page = await splitFile();
    const kept = await page.versions();
    await kept.add({ id: 'v', name: 'V', saved: 1, automatic: false, envelope: page.held });
    const stranger = await page.splitting();
    const before = await page.dump();
    for (const options of [undefined, { versions: 'drop', ids: ['v'] } as const]) {
      expect(await stranger.clear(options)).toEqual(CONFLICT);
    }
    expect(await page.store.clear({ versions: 'drop', ids: [] })).toEqual(
      failed('persistence.versions-changed'),
    );
    for (const options of [undefined, { versions: 'drop', ids: ['v'] } as const]) {
      abortAfter('delete', 'AbortError', (key) => Array.isArray(key) && key[2] === a[0]);
      expect(await page.store.clear(options)).toEqual(WRITE_FAILED);
      vi.restoreAllMocks();
    }
    expect(await page.dump()).toEqual(before);
    await page.put({ versionFormat: 2 }, ['version', FILE, 'info', 'n']);
    expect(await page.store.clear({ versions: 'drop', ids: ['v', 'n'] })).toEqual(
      failed('persistence.version-newer'),
    );
    await page.remove(['version', FILE, 'info', 'n']);
    expect(await page.dump()).toEqual(before);
  });

  const first = keysOf([a, b])[0]!;
  const damage: [string, (page: Page) => Promise<unknown>, string, string][] = [
    ['missing', (page) => page.remove(imageKey(first)), 'envelope.missing-image', '/images/0'],
    [
      'no asset',
      (page) => page.put({ broken: true }, imageKey(first)),
      'document.invalid-field',
      `/document/images/${first}/`,
    ],
  ];

  it.each(damage)('reads an entry whose image is %s as damaged, and clears it', async (...row) => {
    const [, harm, code, path] = row;
    for (const kind of ['splitting', 'plain'] as const) {
      const page = await splitFile();
      await harm(page);
      const store = await page[kind]();
      const read = await store.read();
      expect(read).toMatchObject({ ok: false, code });
      expect(!read.ok && read.path.startsWith(path)).toBe(true);
      expect(await store.clear()).toEqual({ ok: true });
      expect((await page.dump()).size).toBe(0);
    }
  });

  it.each(damage)(
    'replaces an image that was %s when the entry is written again',
    async (...row) => {
      const [, harm] = row;
      const other = withImages([a, b], { name: 'Other' });
      // The entry's own text, then another that lists the same images.
      for (const next of [withImages([a, b]), other]) {
        const page = await splitFile();
        await harm(page);
        const store = await page.splitting();
        expect((await store.read()).ok).toBe(false);
        expect(await store.write(next)).toEqual(WRITTEN);
        await page.invariant();
        expect(await envelopeIn(await page.splitting())).toEqual(next);
        // The state has ended: an equal text is not written again.
        expect(await store.write(next)).toEqual(UNCHANGED);
      }
    },
  );

  it('stays unsure after a successful read and after a write that failed', async () => {
    const page = await splitFile();
    const good = await page.get(imageKey(first));
    await page.remove(imageKey(first));
    const store = await page.splitting();
    expect((await store.read()).ok).toBe(false);
    await page.put(good, imageKey(first));
    expect((await store.read()).ok).toBe(true);
    abortAfter('put', 'AbortError', (key) => key === FILE);
    expect(await store.write(page.held)).toEqual(WRITE_FAILED);
    vi.restoreAllMocks();
    const log = requests();
    expect(await store.write(page.held)).toEqual(WRITTEN);
    expect(log.filter((request) => request.startsWith('put ["image"'))).toHaveLength(2);
  });

  it('is unsure inside the transaction, for a write made during the failing read', async () => {
    for (const detectConflicts of [true, false]) {
      const page = await splitFile();
      await page.put({ broken: true }, imageKey(first));
      const store = await page.open({ detectConflicts, splitImages: true });
      // Without the check a store knows no entry; with it, the read makes the entry known.
      const [read, written] = await Promise.all([
        store.read(),
        store.write(withImages([a, b], { name: 'Other' })),
      ]);
      expect([read.ok, written]).toEqual([false, WRITTEN]);
      expect((await (await page.splitting()).read()).ok).toBe(true);
    }
  });

  it('puts every image in a store without the conflict check too, during and after a failing read', async () => {
    for (const during of [true, false]) {
      const page = await browser();
      const held = withImages([a, b]);
      const store = await page.open({ splitImages: true });
      expect(await store.write(held)).toEqual(WRITTEN);
      await page.remove(imageKey(first));
      const reading = store.read();
      if (!during) await reading;
      // The text is the last one this store wrote.
      expect(await store.write(held)).toEqual(WRITTEN);
      expect((await reading).ok).toBe(false);
      await page.invariant();
      expect(await envelopeIn(store)).toEqual(held);
    }
  });

  it('without the conflict check, skips an equal text once a read has ended', async () => {
    for (const fails of [false, true]) {
      const page = await splitFile();
      const store = await page.open({ splitImages: true });
      expect(await store.write(page.held)).toEqual(WRITTEN);
      if (fails) {
        const { get } = methods;
        vi.spyOn(methods, 'get').mockImplementation(function (this: IDBObjectStore, key) {
          const request = get.call(this, key);
          if (Array.isArray(key)) {
            (this.transaction as unknown as { _abort(name: string): void })._abort('AbortError');
          }
          return request;
        });
      }
      expect((await store.read()).ok).toBe(!fails);
      vi.restoreAllMocks();
      expect(await store.write(page.held)).toEqual(UNCHANGED);
    }
    // A store without the option has no such state, so a read under way changes nothing.
    const page = await browser();
    const store = await page.open({});
    expect(await store.write(withImages([a]))).toEqual(WRITTEN);
    const reading = store.read();
    expect(await store.write(withImages([a]))).toEqual(UNCHANGED);
    expect((await reading).ok).toBe(true);
  });

  it('while unsure, takes an entry equal to its text for the known one', async () => {
    const page = await splitFile();
    const broken = '{"envelopeVersion":1}';
    await page.put(broken, FILE);
    const store = await page.splitting();
    expect((await store.read()).ok).toBe(false);
    // Another tab repairs the file with the same document.
    await page.put(split(page.held), FILE);
    await page.put({ broken: true }, imageKey(first));
    expect(await store.write(page.held)).toEqual(WRITTEN);
    await page.invariant();
    expect(await envelopeIn(store)).toEqual(page.held);
  });

  it('removes images no entry lists in the next write or clear of a store with the option', async () => {
    for (const ends of ['write', 'clear'] as const) {
      const page = await browser();
      const store = await page.splitting();
      await store.write(withImages([]));
      await page.put(a[1], imageKey(a[0]));
      const next = withImages([], { name: 'Other' });
      const answer = await (ends === 'write' ? store.write(next) : store.clear());
      expect(answer.ok).toBe(true);
      await page.invariant();
    }
  });

  it('is not made unsure by a newer entry', async () => {
    const page = await splitFile();
    const text = split(page.held);
    await page.put(text.replace('"envelopeVersion": 2', '"envelopeVersion": 3'), FILE);
    expect((await page.store.read()).ok).toBe(false);
    await page.put(text, FILE);
    expect(await page.store.write(page.held)).toEqual(UNCHANGED);
  });

  it('answers a failed read when one image cannot be read, and keeps what it knew', async () => {
    const page = await splitFile();
    const readFailed = failed('persistence.read-failed');
    const isSecond = (key: unknown) => Array.isArray(key) && key[2] === keysOf([a, b])[1];
    // A store that knew the entry still does, and is not unsure of the images.
    abortAfter('get', 'UnknownError', isSecond);
    expect(await page.store.read()).toEqual(readFailed);
    vi.restoreAllMocks();
    const log = requests();
    expect(await page.store.write(withImages([a, b], { name: 'Other' }))).toEqual(WRITTEN);
    expect(log.filter((request) => request.startsWith('put ["image"'))).toEqual([]);
    vi.restoreAllMocks();
    // One that did not know it still does not.
    const stranger = await page.splitting();
    abortAfter('get', 'UnknownError', isSecond);
    expect(await stranger.read()).toEqual(readFailed);
    vi.restoreAllMocks();
    expect(await stranger.write(withImages([c]))).toEqual(CONFLICT);
  });

  it('adopts a split text it cannot read, so that it can be discarded', async () => {
    const page = await splitFile();
    await page.put(
      split(page.held).replace('"lastOpenPageId": "page"', '"lastOpenPageId": 1'),
      FILE,
    );
    const store = await page.splitting();
    expect(await store.read()).toEqual(failed('envelope.invalid-field', '/lastOpenPageId'));
    expect(await store.write(page.held)).toEqual(WRITTEN);
    await page.invariant();
    expect(await envelopeIn(store)).toEqual(page.held);
  });
});

describe('V179-A02 to A06 in any order', () => {
  /** A seeded generator (mulberry32), so a failure is found again by its seed. */
  const random = (seed: number) => {
    let state = seed;
    return (below: number) => {
      state = (state + 0x6d2b79f5) | 0;
      let value = Math.imul(state ^ (state >>> 15), 1 | state);
      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
      return ((value ^ (value >>> 14)) >>> 0) % below;
    };
  };
  const pool = [1, 2, 3, 4].map((seed) => image(seed));

  it.each(Array.from({ length: 30 }, (_, seed) => seed))(
    'keeps S4 and the last saved document through saves, clears and stops, seed %i',
    async (seed) => {
      const pick = random(seed);
      const page = await browser();
      // Two tabs of this build and one in the mode of the way back.
      const tabs = [await page.splitting(), await page.splitting(), await page.plain()];
      let saved: PersistenceEnvelope | null = null;
      for (let step = 0; step < 40; step += 1) {
        const tab = tabs[pick(tabs.length)]!;
        if (pick(2) === 0) expect(await envelopeIn(tab)).toEqual(saved);
        const before = await page.dump();
        const stops = pick(3) === 0;
        if (stops) {
          let left = pick(4);
          abortAfter((['put', 'delete'] as const)[pick(2)]!, 'AbortError', () => left-- === 0);
        }
        const images = pool.filter(() => pick(2) === 0);
        const next = withImages(images, { name: `Page ${pick(3)}` });
        const clears = pick(5) === 0;
        const answer = clears ? await tab.clear() : await tab.write(next);
        vi.restoreAllMocks();
        if (answer.ok) saved = clears ? null : next;
        else {
          expect(['persistence.conflict', 'persistence.write-failed']).toContain(answer.code);
          if (!stops) expect(answer.code).toBe('persistence.conflict');
          expect(await page.dump()).toEqual(before);
        }
        await page.invariant();
        expect(await envelopeIn(await page.splitting())).toEqual(saved);
      }
    },
  );
});
