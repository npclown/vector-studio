import {
  newerFormat,
  parseEnvelope,
  serializeEnvelope,
  type PersistenceEnvelope,
} from '@vector-studio/model';
import type { PersistenceErrorCode, StoreFailure } from './codes.js';

// MVP M5 contract, section 4.2 (M5-Q10 (a)): one database at IndexedDB version 1, one object
// store `envelopes`, one record under the host's key holding the envelope text of
// `serializeEnvelope`, so a store entry and a saved file share one format and one parser.

export const DEFAULT_DATABASE_NAME = 'vector-studio';
export const DEFAULT_KEY = 'default';
export const OBJECT_STORE_NAME = 'envelopes';
/** The database layout version; not the envelope or document version. */
export const DATABASE_VERSION = 1;

export type DocumentStoreOptions = {
  indexedDB?: IDBFactory;
  databaseName?: string;
  key?: string;
  /**
   * V43-S1: refuse a `write` or `clear` with `persistence.conflict` when the entry is no longer
   * the one this store last read or wrote (another tab changed it). A new store knows an absent
   * entry, so read before writing over an existing one. Default false: the last write wins.
   * V121-F5: an entry saved by a newer version never becomes the known one, and a `write` or
   * `clear` refused over it answers its newer-version code, so it is never replaced or cleared.
   */
  detectConflicts?: boolean;
};

export type ReadResult =
  Readonly<{ ok: true; envelope: PersistenceEnvelope | null }> | StoreFailure;
export type WriteResult = Readonly<{ ok: true; written: boolean }> | StoreFailure;
export type ClearResult = Readonly<{ ok: true }> | StoreFailure;

export interface DocumentStore {
  read(): Promise<ReadResult>;
  write(envelope: PersistenceEnvelope): Promise<WriteResult>;
  clear(): Promise<ClearResult>;
  close(): void;
}

/** V-66: the keys of the stored entries, in key order. */
export type KeysResult = Readonly<{ ok: true; keys: readonly string[] }> | StoreFailure;

export type OpenResult = Readonly<{ ok: true; store: DocumentStore }> | StoreFailure;

function fail(code: PersistenceErrorCode): StoreFailure {
  return { ok: false, code, path: '' };
}

/**
 * Opens the store. The injected factory is used when given; only when none is injected is
 * `globalThis.indexedDB` read, the package's only browser global. No factory, an `open` error
 * or a `blocked` open is `persistence.unavailable` at `''`.
 */
export async function openDocumentStore(options: DocumentStoreOptions = {}): Promise<OpenResult> {
  const database = await openDatabase(options);
  if (database === null) return fail('persistence.unavailable');
  const key = options.key ?? DEFAULT_KEY;
  return { ok: true, store: createStore(database, key, options.detectConflicts ?? false) };
}

/**
 * V-66: the keys that have an entry, on a connection of its own. A key that is not a string is
 * left out, since no store can be opened on it.
 */
export async function listDocumentKeys(
  options: Pick<DocumentStoreOptions, 'indexedDB' | 'databaseName'> = {},
): Promise<KeysResult> {
  const database = await openDatabase(options);
  if (database === null) return fail('persistence.unavailable');
  const result = await new Promise<KeysResult>((resolve) => {
    const failed = (): void => resolve(fail('persistence.read-failed'));
    try {
      const tx = database.transaction(OBJECT_STORE_NAME, 'readonly');
      const request = tx.objectStore(OBJECT_STORE_NAME).getAllKeys();
      tx.onerror = failed;
      tx.onabort = failed;
      tx.oncomplete = () =>
        resolve({
          ok: true,
          keys: request.result.filter((key): key is string => typeof key === 'string'),
        });
    } catch {
      failed();
    }
  });
  database.close();
  return result;
}

/** Opens the database and creates its object store; null when it is unavailable. */
function openDatabase(
  options: Pick<DocumentStoreOptions, 'indexedDB' | 'databaseName'>,
): Promise<IDBDatabase | null> {
  const factory =
    options.indexedDB ?? (globalThis as { indexedDB?: IDBFactory | undefined }).indexedDB;
  const databaseName = options.databaseName ?? DEFAULT_DATABASE_NAME;
  if (factory === undefined || factory === null) return Promise.resolve(null);
  return new Promise<IDBDatabase | null>((resolve) => {
    let settled = false;
    const settle = (result: IDBDatabase | null): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(databaseName, DATABASE_VERSION);
    } catch {
      settle(null);
      return;
    }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(OBJECT_STORE_NAME)) {
        database.createObjectStore(OBJECT_STORE_NAME);
      }
    };
    request.onerror = (event) => {
      event.preventDefault();
      settle(null);
    };
    request.onblocked = () => {
      settle(null);
    };
    request.onsuccess = () => {
      const database = request.result;
      // A connection that still opens after `blocked` (or after any earlier failure) is closed
      // at once: the caller was already told the store is unavailable.
      if (settled) {
        database.close();
        return;
      }
      settle(database);
    };
  });
}

/** V43-S1: an entry as compared; `undefined` is an absent entry and null one that is not a string. */
function comparable(value: unknown): string | null | undefined {
  return value === undefined || typeof value === 'string' ? value : null;
}

const isNewer = (code: string): boolean =>
  code === 'envelope.newer-version' || code === 'document.newer-version';

/** V121-F5: the answer to a write or clear over an entry that is not the known one. */
function refused(entry: string | null | undefined): StoreFailure {
  return (typeof entry === 'string' ? newerFormat(entry) : null) ?? fail('persistence.conflict');
}

function createStore(database: IDBDatabase, key: string, detectConflicts: boolean): DocumentStore {
  let closed = false;
  // The last text known to be the entry's value; null means unknown, so the next write runs.
  let lastText: string | null = null;
  // Writes and clears created but not yet ended. The cache is consulted only when none is
  // pending, so a write is never skipped against a value a pending transaction may replace.
  let pending = 0;
  // V43-S1: the entry this store last read or wrote; absent at first.
  let known: string | null | undefined;

  const close = (): void => {
    if (closed) return;
    closed = true;
    lastText = null;
    database.close();
  };
  // Another connection asks for a newer layout: give way and become unavailable.
  database.onversionchange = () => close();

  const transaction = (mode: IDBTransactionMode): IDBTransaction =>
    database.transaction(OBJECT_STORE_NAME, mode);

  return {
    read(): Promise<ReadResult> {
      if (closed) return Promise.resolve(fail('persistence.unavailable'));
      return new Promise<ReadResult>((resolve) => {
        let request: IDBRequest;
        let tx: IDBTransaction;
        try {
          tx = transaction('readonly');
          request = tx.objectStore(OBJECT_STORE_NAME).get(key);
        } catch {
          resolve(fail('persistence.read-failed'));
          return;
        }
        let settled = false;
        const failed = (): void => {
          if (settled) return;
          settled = true;
          resolve(fail('persistence.read-failed'));
        };
        tx.onerror = failed;
        tx.onabort = failed;
        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          const value: unknown = request.result;
          // V121-F5: a newer entry stays someone else's, so no write or clear replaces it.
          const text = typeof value === 'string' ? value : null;
          const parsed = text === null ? null : parseEnvelope(text);
          if (parsed === null || parsed.ok || !isNewer(parsed.code)) known = comparable(value);
          if (value === undefined) {
            // No record: nothing is known to be stored.
            if (pending === 0) lastText = null;
            resolve({ ok: true, envelope: null });
            return;
          }
          if (parsed === null) {
            resolve({ ok: false, code: 'envelope.malformed-json', path: '' });
            return;
          }
          if (!parsed.ok) {
            resolve({ ok: false, code: parsed.code, path: parsed.path });
            return;
          }
          if (pending === 0) lastText = text;
          resolve({ ok: true, envelope: parsed.envelope });
        };
      });
    },

    write(envelope: PersistenceEnvelope): Promise<WriteResult> {
      if (closed) return Promise.resolve(fail('persistence.unavailable'));
      let text: string;
      try {
        text = serializeEnvelope(envelope);
      } catch {
        // A value the serializer cannot write fails like a write, without a transaction.
        lastText = null;
        return Promise.resolve(fail('persistence.write-failed'));
      }
      if (!detectConflicts && pending === 0 && lastText !== null && text === lastText) {
        return Promise.resolve({ ok: true, written: false });
      }
      return new Promise<WriteResult>((resolve) => {
        let tx: IDBTransaction;
        let outcome: 'written' | 'unchanged' | 'conflict' = 'written';
        let found: string | null | undefined;
        try {
          tx = transaction('readwrite');
          const entries = tx.objectStore(OBJECT_STORE_NAME);
          if (detectConflicts) {
            const current = entries.get(key);
            // An exception here aborts the transaction, which reports a failed write.
            current.onsuccess = () => {
              const entry = comparable(current.result);
              if (entry === text) outcome = 'unchanged';
              else if (entry === known) entries.put(text, key);
              else {
                outcome = 'conflict';
                found = entry;
              }
            };
          } else entries.put(text, key);
        } catch {
          lastText = null;
          resolve(fail('persistence.write-failed'));
          return;
        }
        pending += 1;
        let settled = false;
        const failed = (): void => {
          if (settled) return;
          settled = true;
          pending -= 1;
          lastText = null;
          resolve(fail('persistence.write-failed'));
        };
        tx.onerror = failed;
        tx.onabort = failed;
        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          pending -= 1;
          if (outcome === 'conflict') {
            resolve(refused(found));
            return;
          }
          known = text;
          // Read-write transactions on one store complete in creation order, so the last one
          // to complete leaves its text in the cache.
          if (!closed) lastText = text;
          resolve({ ok: true, written: outcome === 'written' });
        };
      });
    },

    clear(): Promise<ClearResult> {
      if (closed) return Promise.resolve(fail('persistence.unavailable'));
      lastText = null;
      return new Promise<ClearResult>((resolve) => {
        let tx: IDBTransaction;
        let conflict = false;
        let found: string | null | undefined;
        try {
          tx = transaction('readwrite');
          const entries = tx.objectStore(OBJECT_STORE_NAME);
          if (detectConflicts) {
            const current = entries.get(key);
            current.onsuccess = () => {
              const entry = comparable(current.result);
              if (entry === known) entries.delete(key);
              else {
                conflict = true;
                found = entry;
              }
            };
          } else entries.delete(key);
        } catch {
          resolve(fail('persistence.write-failed'));
          return;
        }
        pending += 1;
        let settled = false;
        const end = (result: ClearResult): void => {
          if (settled) return;
          settled = true;
          pending -= 1;
          lastText = null;
          resolve(result);
        };
        tx.onerror = () => end(fail('persistence.write-failed'));
        tx.onabort = () => end(fail('persistence.write-failed'));
        tx.oncomplete = () => {
          if (conflict) {
            end(refused(found));
            return;
          }
          known = undefined;
          end({ ok: true });
        };
      });
    },

    close,
  };
}
