import path from 'node:path';
import {
  createEditor,
  type Command,
  type DocumentV8,
  type Editor,
} from '@vector-studio/editor-core';
import { FORMAT_REVISION } from '@vector-studio/model';
import { OBJECT_STORE_NAME } from '@vector-studio/persistence-idb';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import type * as PersistenceModule from '../../apps/next-host/src/m5-persistence';
import type * as RecordsModule from '../../apps/next-host/src/v66-file-records';
import type * as FilesModule from '../../apps/next-host/src/v66-stored-files';

// V-158 U2: one browser (its database and `localStorage`) with tabs on the studio's stored files,
// over fake-indexeddb. Raw values are read past the adapter, and autosave runs only when a test
// flushes or runs the clock.

const root = path.resolve(import.meta.dirname, '../..');
export const host = (await import(
  path.join(root, 'apps/next-host/src/m5-persistence.ts')
)) as typeof PersistenceModule;
const { createFileRecords } = (await import(
  path.join(root, 'apps/next-host/src/v66-file-records.ts')
)) as typeof RecordsModule;
export const filesModule = (await import(
  path.join(root, 'apps/next-host/src/v66-stored-files.ts')
)) as typeof FilesModule;

export type Files = FilesModule.StoredFiles;
export const DB = 'v158-host';
export const RECORD = 'vector-studio-next-host:file:';

export function ok(editor: Editor, command: Command): readonly string[] {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
export const draw = (editor: Editor, x = 0): string =>
  ok(editor, { type: 'createRectangle', frame: { x, y: 0, width: 10, height: 10 } })[0]!;
export const shown = (editor: Editor): DocumentV8 => editor.getSnapshot().document;
export const shapes = (editor: Editor): number => Object.keys(shown(editor).nodes).length;
export const textOf = (editor: Editor): string => host.saveFileText(editor);
export const drawnText = (count = 1, from = 0): string => {
  const editor = createEditor();
  for (let index = 0; index < count; index += 1) draw(editor, from + index * 20);
  return textOf(editor);
};
export const shapesIn = (text: unknown): number =>
  Object.keys((JSON.parse(text as string) as { document: DocumentV8 }).document.nodes).length;

/** An envelope text as a later build would write it. */
export function newerText(count = 1): string {
  const value = JSON.parse(drawnText(count)) as { document: Record<string, unknown> };
  const { schemaVersion, ...rest } = value.document;
  value.document = { schemaVersion, formatRevision: FORMAT_REVISION + 1, ...rest };
  return JSON.stringify(value);
}
export const DAMAGED = '{"envelopeVersion":1,"lastOpenPageId":"p","document":{"schemaVersion":8}}';

export const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
export async function idle(rounds = 60): Promise<void> {
  for (let round = 0; round < rounds; round += 1) await tick();
}

/** A clock that runs what is due only when told to. */
export function manualClock() {
  const due = new Map<number, () => void>();
  let next = 0;
  return {
    set(run: () => void): unknown {
      next += 1;
      due.set(next, run);
      return next;
    },
    clear: (handle: unknown) => void due.delete(handle as number),
    async run(): Promise<void> {
      for (let round = 0; round < 4; round += 1) {
        const all = [...due.values()];
        due.clear();
        for (const each of all) each();
        await idle(30);
      }
    },
  };
}

export function storage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

type Estimate = NonNullable<FilesModule.StoredFilesOptions['estimate']>;

const open: { dispose(): void }[] = [];
export const disposeAll = (): void => open.splice(0).forEach((session) => session.dispose());

export const infoKey = (id: string, file = 'default') => ['version', file, 'info', id];
export const textKey = (id: string, file = 'default') => ['version', file, 'text', id];

/** The stored info of a readable version of `text`, with `changes`. */
export const versionInfo = (id: string, text: unknown, changes: Record<string, unknown> = {}) => ({
  versionFormat: 1,
  name: `Name ${id}`,
  saved: 10,
  automatic: false,
  bytes: typeof text === 'string' ? text.length : 0,
  envelopeVersion: 1,
  schemaVersion: 8,
  formatRevision: 1,
  ...changes,
});

export function browser() {
  const factory = new IDBFactory();
  const local = storage();
  let clock = 1000;
  let versions = 0;

  const raw = <T>(use: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const opening = factory.open(DB, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(OBJECT_STORE_NAME);
      opening.onsuccess = () => {
        const tx = opening.result.transaction(OBJECT_STORE_NAME, 'readwrite');
        const request = use(tx.objectStore(OBJECT_STORE_NAME));
        tx.oncomplete = () => {
          opening.result.close();
          resolve(request.result);
        };
        tx.onabort = () => reject(new Error(String(tx.error)));
      };
    });
  const get = (key: IDBValidKey) => raw<unknown>((store) => store.get(key));
  const put = (key: IDBValidKey, value: unknown) => raw((store) => store.put(value, key));
  const drop = (key: IDBValidKey) => raw((store) => store.delete(key));
  /** Every key with its value, so two states compare whole. */
  const dump = async (): Promise<Map<string, unknown>> => {
    const keys = await raw((store) => store.getAllKeys());
    const values = await raw((store) => store.getAll());
    return new Map(keys.map((key, index) => [JSON.stringify(key), values[index] as unknown]));
  };
  /** Puts a readable version past the studio, or one with `changes` to its info. */
  const putVersion = async (
    id: string,
    text: unknown,
    changes: Record<string, unknown> = {},
    file = 'default',
  ) => {
    await put(infoKey(id, file), versionInfo(id, text, changes));
    if (text !== undefined) await put(textKey(id, file), text);
  };

  /** One studio tab; `session` is its `sessionStorage`, which a reload keeps. */
  const tab = async (
    options: {
      session?: ReturnType<typeof storage>;
      estimate?: Estimate;
      pressed?: () => boolean;
      splitImages?: boolean;
      editor?: Editor;
    } = {},
  ) => {
    const editor = options.editor ?? createEditor();
    const session = options.session ?? storage();
    const timers = manualClock();
    const names: string[] = [];
    const files = filesModule.attachStoredFiles(editor, {
      indexedDB: factory,
      databaseName: DB,
      timers,
      records: createFileRecords(
        () => local,
        () => session,
      ),
      onName: (name) => names.push(name),
      now: () => (clock += 1000),
      newId: () => `v${(versions += 1)}`,
      estimate: options.estimate ?? (() => Promise.resolve({})),
      ...(options.pressed === undefined ? {} : { pressed: options.pressed }),
      ...(options.splitImages === undefined ? {} : { splitImages: options.splitImages }),
    });
    open.push(files);
    await files.ready;
    return { editor, files, session, timers, names };
  };
  /** A page with one session on `default`, as the M8 layout has. */
  const plain = async (options: PersistenceModule.PersistenceOptions = {}) => {
    const editor = createEditor();
    const timers = manualClock();
    const session = host.attachPersistence(editor, {
      indexedDB: factory,
      databaseName: DB,
      timers,
      ...options,
    });
    open.push(session);
    await session.ready;
    return { editor, session, timers };
  };
  return { factory, local, raw, get, put, drop, dump, putVersion, tab, plain };
}
export type Browser = ReturnType<typeof browser>;
export type Tab = Awaited<ReturnType<Browser['tab']>>;

export async function versionsOf({ files }: Pick<Tab, 'files'>) {
  const listed = await files.versions.list();
  if (!listed.ok) throw new Error(listed.code);
  return listed.versions;
}
export async function versionNamed(tab: Pick<Tab, 'files'>, name: string) {
  const found = (await versionsOf(tab)).find((version) => version.name === name);
  if (found === undefined) throw new Error(`no version ${name}`);
  return found;
}
export async function filesOf({ files }: Pick<Tab, 'files'>) {
  const listed = await files.list();
  if (!listed.ok) throw new Error(listed.code);
  return listed.files;
}

/** Aborts the transaction of the next `put` as a browser does, its error set by the abort event. */
export function abortPut(name: string, skip = 0): () => void {
  const prototype = IDBObjectStore.prototype as unknown as {
    put: (this: IDBObjectStore, ...args: unknown[]) => IDBRequest;
  };
  const original = prototype.put;
  let left = skip;
  prototype.put = function (this: IDBObjectStore, ...args: unknown[]) {
    const request = original.apply(this, args);
    if (left > 0) {
      left -= 1;
      return request;
    }
    prototype.put = original;
    const fake = this.transaction as unknown as {
      error: DOMException | null;
      _abort(name: string): void;
      addEventListener(type: 'abort', listener: () => void): void;
    };
    fake._abort(name);
    const { error } = fake;
    fake.error = null;
    fake.addEventListener('abort', () => (fake.error = error));
    return request;
  };
  return () => {
    prototype.put = original;
  };
}
