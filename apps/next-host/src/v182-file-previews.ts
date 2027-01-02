import type { Editor } from '@vector-studio/editor-core';
import { exportPng } from '@vector-studio/react';
import { pageBackground } from './v155-outline-model';

// V-182 contract (docs/plans/viz-v182-file-previews-contract.md): a small picture of each stored
// file for the list of files. They lie in a database of their own, which is a cache: no save, open
// or delete of a file waits for it, and a failure only leaves a row without its picture.

/** V182-S1. */
export type FilePreview = Readonly<{
  /** Null for a page on which nothing draws. */
  image: Blob | null;
  /** The page's background, as a CSS colour. */
  background: string;
}>;

export type MadePreview = Readonly<{ key: string; preview: FilePreview }>;

const SIZE = { width: 192, height: 128 };
const PAUSE_MS = 5_000;
const SPACING_MS = 60_000;
const PAINT_DELAY_MS = 100;
const PRESS_RETRY_MS = 1_000;

/** Where previews are kept. Any of these may reject or never answer. */
export type PreviewStore = Readonly<{
  all(): Promise<ReadonlyMap<string, unknown>>;
  keys(): Promise<readonly string[]>;
  put(key: string, preview: FilePreview): Promise<void>;
  /** Puts the preview unless the file has one. */
  add(key: string, preview: FilePreview): Promise<void>;
  /** Deletes the preview and answers what it was. */
  take(key: string): Promise<unknown>;
  remove(keys: readonly string[]): Promise<void>;
}>;

const OBJECT_STORE = 'previews';

/** V182-S2: the browser's own, beside the database of the files. */
export function browserPreviewStore({
  indexedDB: factory,
  databaseName,
}: {
  indexedDB?: IDBFactory;
  databaseName: string;
}): PreviewStore {
  const open = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const request = (factory ?? indexedDB).open(`${databaseName}-previews`, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(OBJECT_STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('the previews cannot be opened'));
    });
  const run = async <T>(
    mode: IDBTransactionMode,
    use: (previews: IDBObjectStore) => () => T,
  ): Promise<T> => {
    const database = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = database.transaction(OBJECT_STORE, mode);
        const result = use(tx.objectStore(OBJECT_STORE));
        tx.oncomplete = () => resolve(result());
        tx.onabort = () => reject(new Error('the previews cannot be read or changed'));
      });
    } finally {
      database.close();
    }
  };
  return {
    all: () =>
      run('readonly', (previews) => {
        const keys = previews.getAllKeys();
        const values: IDBRequest<unknown[]> = previews.getAll();
        return () => new Map(keys.result.map((key, at) => [key as string, values.result[at]]));
      }),
    keys: () =>
      run('readonly', (previews) => {
        const keys = previews.getAllKeys();
        return () => keys.result as string[];
      }),
    put: (key, preview) =>
      run('readwrite', (previews) => {
        previews.put(preview, key);
        return () => undefined;
      }),
    add: (key, preview) =>
      run('readwrite', (previews) => {
        const present = previews.getKey(key);
        present.onsuccess = () => {
          if (present.result === undefined) previews.put(preview, key);
        };
        return () => undefined;
      }),
    take: (key) =>
      run('readwrite', (previews) => {
        const value: IDBRequest<unknown> = previews.get(key);
        previews.delete(key);
        return () => value.result;
      }),
    remove: (keys) =>
      run('readwrite', (previews) => {
        for (const key of keys) previews.delete(key);
        return () => undefined;
      }),
  };
}

/** A stored value as a preview; null when it is not one (V182-S3). */
function readPreview(value: unknown): FilePreview | null {
  if (typeof value !== 'object' || value === null) return null;
  const { image, background } = value as Record<string, unknown>;
  if (image !== null && !(image instanceof Blob)) return null;
  if (typeof background !== 'string' || !/^rgb\(\d{1,3} \d{1,3} \d{1,3}\)$/.test(background)) {
    return null;
  }
  return { image, background };
}

/** V182-S1: the picture of the active page; the scene is taken within the call. */
export const paintPreview = (
  editor: Editor,
  beforePaint: () => Promise<void>,
): Promise<Blob | null> => exportPng(editor, { fit: SIZE, beforePaint });

function backgroundOf(editor: Editor): string {
  const { document, activePage } = editor.getSnapshot();
  const { r, g, b } = pageBackground(document, activePage);
  return `rgb(${[r, g, b].map((channel) => Math.round(channel * 255)).join(' ')})`;
}

/** The file on screen, with the `used` time this tab last gave it. */
type ShownFile = Readonly<{ key: string; used: number }>;

export type FilePreviewsOptions = Readonly<{
  store: PreviewStore;
  paint: typeof paintPreview;
  /** V182-M1: the file on screen while its document is the stored one, or null. */
  file: () => ShownFile | null;
  /** Whether another tab has opened or saved the file since. */
  usedSince: (file: ShownFile) => boolean;
  /** The keys of the files that have an entry; null when they cannot be listed. */
  entries: () => Promise<readonly string[] | null>;
  pressed: () => boolean;
  timers: Readonly<{ set(run: () => void, ms: number): unknown; clear(handle: unknown): void }>;
  now: () => number;
}>;

export type FilePreviews = Readonly<{
  /** The stored pictures by file key; then drops those without a file (V182-M5). */
  stored(): Promise<ReadonlyMap<string, FilePreview>>;
  /** Starts the picture of the file on screen if it changed since the last. */
  update(): void;
  /** Calls `listener` with each picture as it is made; the answer ends that. */
  subscribe(listener: (made: MadePreview) => void): () => void;
  /** The file on screen was restored or saved. */
  saved(): void;
  /** Another file is about to take its place. */
  leave(): void;
  /** Another file has taken its place. */
  switched(): void;
  /** A press on the canvas has ended. */
  released(): void;
  /** The file was deleted; the answer puts its picture back. */
  remove(key: string): () => void;
  dispose(): void;
}>;

export function createFilePreviews(editor: Editor, options: FilePreviewsOptions): FilePreviews {
  const { store, timers, now } = options;
  let disposed = false;
  /** What the last try for the file on screen was of, and when it was. */
  let tried: Readonly<{ document: unknown; page: string }> | null = null;
  let triedAt = -Infinity;
  const listeners = new Set<(made: MadePreview) => void>();
  let quietSince = -Infinity;
  let releasedAt = -Infinity;
  let pause: Readonly<{ handle: unknown }> | null = null;
  /** Counts the tries; by file, the newest one stored or dropped (V182-M3). */
  let turn = 0;
  const settledTurn = new Map<string, number>();

  // V182-M5: the requests run in the order they were made.
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(run: () => Promise<T>, otherwise: T): Promise<T> => {
    const result = queue.then(run).catch(() => otherwise);
    queue = result;
    return result;
  };

  const changed = (): boolean => {
    const { document, activePage } = editor.getSnapshot();
    return tried === null || tried.document !== document || tried.page !== activePage;
  };

  /** V182-M4: resolves in a task of its own, 100 ms from now or from the end of a press. */
  const paintTime = (): Promise<void> =>
    new Promise((resolve, reject) => {
      let held = false;
      const wait = (): void => {
        timers.set(() => {
          if (disposed) {
            reject(new Error('the page is gone'));
            return;
          }
          const pressed = options.pressed();
          const again = pressed || held || now() - releasedAt < PAINT_DELAY_MS;
          held = pressed;
          if (again) wait();
          else resolve();
        }, PAINT_DELAY_MS);
      };
      wait();
    });

  const make = async (file: ShownFile, mine: number): Promise<void> => {
    try {
      const background = backgroundOf(editor);
      const image = await options.paint(editor, paintTime);
      if (disposed || options.usedSince(file) || mine <= (settledTurn.get(file.key) ?? 0)) {
        return;
      }
      settledTurn.set(file.key, mine);
      const preview = { image, background };
      void inOrder(() => store.put(file.key, preview), undefined);
      for (const listener of listeners) listener({ key: file.key, preview });
    } catch {
      // V182-S3: the row keeps its older picture, or none.
    }
  };
  /** Makes a preview if the document changed since the last try and is the stored one. */
  const tryNow = (): void => {
    if (disposed || !changed()) return;
    const file = options.file();
    if (file === null || options.usedSince(file)) return;
    const { document, activePage: page } = editor.getSnapshot();
    tried = { document, page };
    triedAt = now();
    turn += 1;
    void make(file, turn);
  };

  const stopPause = (): void => {
    if (pause !== null) timers.clear(pause.handle);
    pause = null;
  };
  const pauseFor = (ms: number): void => {
    pause = { handle: timers.set(onPause, ms) };
  };
  const onPause = (): void => {
    pause = null;
    // Without a stored document the next save starts the wait again.
    if (!changed() || options.file() === null) return;
    const due = Math.max(quietSince + PAUSE_MS, triedAt + SPACING_MS);
    const wait = Math.max(due - now(), options.pressed() ? PRESS_RETRY_MS : 0);
    if (wait > 0) pauseFor(wait);
    else tryNow();
  };
  const startPause = (): void => {
    if (!disposed && pause === null && changed()) pauseFor(PAUSE_MS);
  };
  const unsubscribe = editor.subscribe((event) => {
    quietSince = now();
    if (event.type === 'document' || (event.type === 'session' && event.field === 'activePage')) {
      startPause();
    }
  });

  const cleanUp = async (): Promise<void> => {
    // In this order, so that a file another tab has just created keeps its picture.
    const keys = await store.keys();
    const entries = await options.entries();
    if (entries === null) return;
    const files = new Set(entries);
    const gone = keys.filter((key) => !files.has(key));
    if (gone.length > 0) await store.remove(gone);
  };

  return {
    async stored() {
      const values = await inOrder(() => store.all(), new Map<string, unknown>());
      void inOrder(cleanUp, undefined);
      const previews = new Map<string, FilePreview>();
      for (const [key, value] of values) {
        const preview = readPreview(value);
        if (preview !== null) previews.set(key, preview);
      }
      return previews;
    },
    update: tryNow,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    saved: startPause,
    leave: tryNow,
    switched() {
      stopPause();
      tried = null;
      triedAt = -Infinity;
    },
    released() {
      releasedAt = now();
    },
    remove(key) {
      settledTurn.set(key, turn);
      const taken = inOrder(() => store.take(key), null);
      return () => {
        void taken.then((value) => {
          const preview = readPreview(value);
          if (preview !== null) void inOrder(() => store.add(key, preview), undefined);
        });
      };
    },
    dispose() {
      disposed = true;
      unsubscribe();
      stopPause();
      listeners.clear();
    },
  };
}
