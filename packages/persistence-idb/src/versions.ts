import { parseEnvelope, serializeEnvelope, type PersistenceEnvelope } from '@vector-studio/model';
import { fail, type StoreFailure } from './codes.js';
import {
  DEFAULT_KEY,
  OBJECT_STORE_NAME,
  openDatabase,
  type DocumentStoreOptions,
} from './store.js';
import {
  describeInfo,
  guardKey,
  infoFor,
  infoKey,
  MAX_VERSION_NAME_LENGTH,
  MAX_VERSIONS,
  readVersions,
  textKey,
  type TakenVersions,
  type VersionInfo,
} from './version-layout.js';

// V-158 contract, section 3: the named versions of one file, kept beside its entry.

export type VersionStoreOptions = Pick<DocumentStoreOptions, 'indexedDB' | 'databaseName' | 'key'>;

export type NewVersion = Readonly<{
  /** Made by the caller; not empty, and not one the file has. */
  id: string;
  /** At most `MAX_VERSION_NAME_LENGTH` characters. */
  name: string;
  /** The time, in ms since the epoch. */
  saved: number;
  /** Whether the host made it by itself. */
  automatic: boolean;
  envelope: PersistenceEnvelope;
  /** Write nothing when a readable version of the file has exactly this text. */
  unlessSame?: boolean;
}>;

type Done = Readonly<{ ok: true }> | StoreFailure;
export type VersionsResult =
  Readonly<{ ok: true; versions: readonly VersionInfo[] }> | StoreFailure;
/** `info` is the new version, or with `written: false` the one of equal text. */
export type AddVersionResult =
  Readonly<{ ok: true; written: boolean; info: VersionInfo }> | StoreFailure;
export type SameVersionResult = Readonly<{ ok: true; info: VersionInfo | null }> | StoreFailure;
export type ReadVersionResult =
  Readonly<{ ok: true; envelope: PersistenceEnvelope }> | StoreFailure;
export type VersionTextResult = Readonly<{ ok: true; text: string }> | StoreFailure;

/** The versions of one file. A failed call has changed nothing. */
export interface VersionStore {
  /** Newest first. */
  list(): Promise<VersionsResult>;
  add(version: NewVersion): Promise<AddVersionResult>;
  /** The version `unlessSame` would find, or null. */
  same(envelope: PersistenceEnvelope): Promise<SameVersionResult>;
  read(id: string): Promise<ReadVersionResult>;
  /** The text as stored, of a version in any state. */
  text(id: string): Promise<VersionTextResult>;
  /** Only a readable version. */
  rename(id: string, name: string): Promise<Done>;
  /** A readable or damaged version. */
  remove(id: string): Promise<Done>;
  /** Puts back what `DocumentStore.clear` took, but for a version whose id exists again. */
  putBack(taken: TakenVersions): Promise<Done>;
  close(): void;
}

export type OpenVersionsResult = Readonly<{ ok: true; versions: VersionStore }> | StoreFailure;

/** V158-P1: opens the versions of a file, on a connection of its own. */
export async function openVersionStore(
  options: VersionStoreOptions = {},
): Promise<OpenVersionsResult> {
  const database = await openDatabase(options);
  if (database === null) return fail('persistence.unavailable');
  return { ok: true, versions: createVersionStore(database, options.key ?? DEFAULT_KEY) };
}

/** The text `serializeEnvelope` writes, or null for an envelope it cannot write. */
function textOf(envelope: PersistenceEnvelope): string | null {
  try {
    return serializeEnvelope(envelope);
  } catch {
    return null;
  }
}

/** Finds the first readable version, in list order, that has exactly `text`, or null. */
function findSame(
  entries: IDBObjectStore,
  file: string,
  versions: readonly VersionInfo[],
  text: string,
  done: (info: VersionInfo | null) => void,
): void {
  const candidates = versions.filter(
    ({ state, bytes }) => state === 'readable' && bytes === text.length,
  );
  // One text at a time, since a text may be large.
  const next = (index: number): void => {
    const info = candidates[index];
    if (info === undefined) {
      done(null);
      return;
    }
    const stored = entries.get(textKey(file, info.id));
    stored.onsuccess = () => {
      if (stored.result === text) done(info);
      else next(index + 1);
    };
  };
  next(0);
}

function createVersionStore(database: IDBDatabase, file: string): VersionStore {
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    database.close();
  };
  database.onversionchange = () => close();

  /**
   * Runs `body` in one transaction and answers what it gave to `answer`, once the transaction
   * has completed. An abort is told apart in its own event, since `transaction.error` is not set
   * yet in the `error` event before it, and only a `write` answers that there is no room (V158-P3).
   */
  const run = <T>(
    kind: 'read' | 'write' | 'delete',
    body: (entries: IDBObjectStore, answer: (result: T | StoreFailure) => void) => void,
  ): Promise<T | StoreFailure> => {
    if (closed) return Promise.resolve(fail('persistence.unavailable'));
    const failure = fail(kind === 'read' ? 'persistence.read-failed' : 'persistence.write-failed');
    return new Promise((resolve) => {
      let result: T | StoreFailure = failure;
      try {
        const tx = database.transaction(
          OBJECT_STORE_NAME,
          kind === 'read' ? 'readonly' : 'readwrite',
        );
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => {
          const full = kind === 'write' && tx.error?.name === 'QuotaExceededError';
          resolve(full ? fail('persistence.no-room') : failure);
        };
        body(tx.objectStore(OBJECT_STORE_NAME), (value) => {
          result = value;
        });
      } catch {
        resolve(failure);
      }
    });
  };

  /** Reads one info inside a transaction; null when the version has none. */
  const readInfo = (
    entries: IDBObjectStore,
    id: string,
    done: (info: VersionInfo | null, stored: unknown) => void,
  ): void => {
    const exists = entries.count(infoKey(file, id));
    const hasText = entries.count(textKey(file, id));
    const stored = entries.get(infoKey(file, id));
    // Requests of one transaction succeed in the order they were made.
    stored.onsuccess = () => {
      const value: unknown = stored.result;
      done(exists.result === 0 ? null : describeInfo(id, value, hasText.result > 0), value);
    };
  };

  return {
    list: () =>
      run<VersionsResult>('read', (entries, answer) => {
        readVersions(entries, file, (versions) => answer({ ok: true, versions }));
      }),

    add({ id, name, saved, automatic, envelope, unlessSame = false }) {
      if (closed) return Promise.resolve(fail('persistence.unavailable'));
      const text = textOf(envelope);
      if (
        text === null ||
        id === '' ||
        name.length > MAX_VERSION_NAME_LENGTH ||
        !Number.isFinite(saved)
      ) {
        return Promise.resolve(fail('persistence.write-failed'));
      }
      const stored = infoFor(envelope, text, { name, saved, automatic });
      return run<AddVersionResult>('write', (entries, answer) => {
        const entry = entries.count(file);
        readVersions(entries, file, (versions) => {
          if (entry.result === 0) {
            answer(fail('persistence.no-entry'));
            return;
          }
          const write = (): void => {
            if (versions.length >= MAX_VERSIONS) {
              answer(fail('persistence.version-limit'));
              return;
            }
            // An id that exists is refused with the code of a failed write, the default answer.
            if (versions.some((version) => version.id === id)) return;
            entries.put(stored, infoKey(file, id));
            entries.put(text, textKey(file, id));
            answer({ ok: true, written: true, info: describeInfo(id, stored, true) });
          };
          if (!unlessSame) {
            write();
            return;
          }
          findSame(entries, file, versions, text, (info) => {
            if (info === null) write();
            else answer({ ok: true, written: false, info });
          });
        });
      });
    },

    same(envelope) {
      if (closed) return Promise.resolve(fail('persistence.unavailable'));
      const text = textOf(envelope);
      if (text === null) return Promise.resolve(fail('persistence.read-failed'));
      return run<SameVersionResult>('read', (entries, answer) => {
        readVersions(entries, file, (versions) => {
          findSame(entries, file, versions, text, (info) => answer({ ok: true, info }));
        });
      });
    },

    async read(id) {
      const found = await run<VersionTextResult>('read', (entries, answer) => {
        readInfo(entries, id, (info) => {
          if (info === null) answer(fail('persistence.version-missing'));
          else if (info.state !== 'readable') answer(fail(`persistence.version-${info.state}`));
          else readText(entries, id, answer);
        });
      });
      return found.ok ? parseEnvelope(found.text) : found;
    },

    text: (id) =>
      run<VersionTextResult>('read', (entries, answer) => {
        readInfo(entries, id, (info) => {
          if (info === null) answer(fail('persistence.version-missing'));
          else readText(entries, id, answer);
        });
      }),

    rename(id, name) {
      if (closed) return Promise.resolve(fail('persistence.unavailable'));
      if (name.length > MAX_VERSION_NAME_LENGTH) {
        return Promise.resolve(fail('persistence.write-failed'));
      }
      return run<Done>('write', (entries, answer) => {
        readInfo(entries, id, (info, stored) => {
          if (info === null) answer(fail('persistence.version-missing'));
          else if (info.state !== 'readable') answer(fail(`persistence.version-${info.state}`));
          else {
            entries.put({ ...(stored as object), name }, infoKey(file, id));
            answer({ ok: true });
          }
        });
      });
    },

    remove: (id) =>
      run<Done>('delete', (entries, answer) => {
        readInfo(entries, id, (info) => {
          if (info === null) answer(fail('persistence.version-missing'));
          else if (info.state === 'newer') answer(fail('persistence.version-newer'));
          else {
            entries.delete(infoKey(file, id));
            entries.delete(textKey(file, id));
            answer({ ok: true });
          }
        });
      }),

    putBack: (taken) =>
      run<Done>('write', (entries, answer) => {
        const entry = entries.count(file);
        // Every look comes before the first put, so an info put back does not keep its text out.
        const free = taken.map(({ key }) => entries.count(guardKey(key)));
        const last = free.at(-1) ?? entry;
        last.onsuccess = () => {
          if (entry.result === 0) {
            answer(fail('persistence.no-entry'));
            return;
          }
          taken.forEach(({ key, value }, index) => {
            if (free[index]!.result === 0) entries.put(value, key);
          });
          answer({ ok: true });
        };
      }),

    close,
  };

  function readText(
    entries: IDBObjectStore,
    id: string,
    answer: (result: VersionTextResult) => void,
  ): void {
    const stored = entries.get(textKey(file, id));
    stored.onsuccess = () => {
      const text: unknown = stored.result;
      answer(typeof text === 'string' ? { ok: true, text } : fail('persistence.version-damaged'));
    };
  }
}
