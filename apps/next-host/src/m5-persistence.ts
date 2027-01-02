import type { CommandResult, Editor, EditorEvent } from '@vector-studio/editor-core';
import {
  parseEnvelope,
  serializeEnvelope,
  type EnvelopeErrorCode,
  type ModelErrorCode,
  type PersistenceEnvelope,
} from '@vector-studio/model';
import {
  createAutosave,
  openDocumentStore,
  openVersionStore,
  type Autosave,
  type AutosaveTimers,
  type DocumentStore,
  type OpenResult,
  type PersistenceErrorCode,
  type ReadResult,
  type StoreFailure,
  type VersionStore,
  type VersionStoreOptions,
  type WriteResult,
} from '@vector-studio/persistence-idb';
import { formatMessage } from '@vector-studio/ui';
import { studioLayout } from './v25-layout';
import { STUDIO_EN, type StudioMessages } from './v162-studio-messages';

// M5-U4 (MVP M5 contract, sections 3, 4.3 and 5): the next-host persistence composition, kept
// free of React and the DOM so it is unit tested in Node with an injected IndexedDB factory.
// The adapter may not import `editor-core` (M5-Q8 (a)), so the event mapping, the envelope
// source and the restore live here; page.tsx only wires them to the page.

/** The page's database (section 5.3); the store's record key stays the adapter default. */
export const PERSIST_DATABASE_NAME = 'vector-studio-next-host';
/** The "Save file" download name (section 3). */
export const SAVE_FILE_NAME = 'document.vstudio.json';

type EditorFailureCode = Extract<CommandResult, { ok: false }>['code'];
export type PersistenceCode =
  PersistenceErrorCode | EnvelopeErrorCode | ModelErrorCode | EditorFailureCode;
export type RestoreResult =
  Readonly<{ ok: true }> | Readonly<{ ok: false; code: PersistenceCode; path: string }>;

/**
 * M5-S2 (M5-Q5 (a)): a committed document change (`command`, `gesture-commit`, `undo`, `redo`,
 * `load`) or an `activePage` change schedules a write; a gesture update or cancel, every other
 * session field and diagnostics schedule nothing.
 */
const COMMITTED_CAUSES: ReadonlySet<string> = new Set([
  'command',
  'gesture-commit',
  'undo',
  'redo',
  'load',
]);

export function schedulesWrite(event: EditorEvent): boolean {
  if (event.type === 'document') return COMMITTED_CAUSES.has(event.cause);
  if (event.type === 'session') return event.field === 'activePage';
  return false;
}

/**
 * The autosave and "Save file" source (M5-S2): the committed document, never a gesture update,
 * and the active page.
 */
export function persistenceEnvelope(editor: Editor): PersistenceEnvelope {
  return {
    document: editor.query({ type: 'committedDocument' }),
    lastOpenPageId: editor.getSnapshot().activePage,
  };
}

/** The "Save file" text: the envelope text of section 2, as stored. */
export function saveFileText(editor: Editor): string {
  return serializeEnvelope(persistenceEnvelope(editor));
}

/**
 * Steps 4 and 5 of section 5.2 on a parsed envelope: `loadDocument`, then `setActivePage`, then
 * `setSelection { ids: [] }` (section 5.1). A failed load changes nothing and raises no event.
 */
export function loadEnvelope(editor: Editor, envelope: PersistenceEnvelope): RestoreResult {
  const loaded = editor.execute({ type: 'loadDocument', document: envelope.document });
  // The editor's path points into the document; inside an envelope it gets the `/document`
  // prefix, as the parse codes of section 2.1 do.
  if (!loaded.ok) {
    return { ok: false, code: loaded.code, path: `/document${loaded.path ?? ''}` };
  }
  // Neither can fail after a successful parse and load (section 5.2, step 5); a failure is
  // still reported rather than ignored.
  for (const command of [
    { type: 'setActivePage', id: envelope.lastOpenPageId },
    { type: 'setSelection', ids: [] },
  ] as const) {
    const result = editor.execute(command);
    if (!result.ok) return { ok: false, code: result.code, path: result.path ?? '' };
  }
  return { ok: true };
}

/**
 * `restoreEnvelope(editor, text)` (section 5.2, steps 3 to 5), shared by "Open file" and, after
 * the store's own parse, the IndexedDB restore: `parseEnvelope`, then `loadEnvelope`. The first
 * failure is returned and nothing is loaded.
 */
export function restoreEnvelope(editor: Editor, text: string): RestoreResult {
  const parsed = parseEnvelope(text);
  if (!parsed.ok) return { ok: false, code: parsed.code, path: parsed.path };
  return loadEnvelope(editor, parsed.envelope);
}

/** V158-P1: runs `use` on the named versions of a file, on a connection for this request. */
export async function withVersions<T>(
  file: VersionStoreOptions,
  use: (store: VersionStore) => Promise<T>,
): Promise<T | StoreFailure> {
  const opened = await openVersionStore(file);
  if (!opened.ok) return opened;
  try {
    return await use(opened.versions);
  } finally {
    opened.versions.close();
  }
}

/** Where a persistence failure happened; only a failed restore or discard offers "Discard". */
export type PersistStage = 'open' | 'restore' | 'write' | 'discard';
export type PersistStatus =
  | Readonly<{ state: 'restoring' | 'restored' | 'empty' }>
  | Readonly<{ state: 'saved'; count: number }>
  | Readonly<{ state: 'error'; stage: PersistStage; code: PersistenceCode; path: string }>;

/** The section 5.3 status text: `persist: restoring | restored | empty | saved <n> | error <code> <path>`. */
export function persistStatusLabel(status: PersistStatus): string {
  switch (status.state) {
    case 'saved':
      return `persist: saved ${status.count}`;
    case 'error':
      return `persist: error ${status.code} ${status.path}`.trimEnd();
    default:
      return `persist: ${status.state}`;
  }
}

/** V-121: the code of a file saved by a newer version, which is kept and never replaced. */
export function isNewerCode(code: string): boolean {
  return code === 'document.newer-version' || code === 'envelope.newer-version';
}

/** V-121: the stored file is a newer version's (H1), or one a newer tab saved meanwhile (H4). */
export function newerStatus(status: PersistStatus | null): 'stored' | 'other-tab' | null {
  if (status?.state !== 'error' || !isNewerCode(status.code)) return null;
  return status.stage === 'restore' ? 'stored' : 'other-tab';
}

/** V121-H1 and H4 in the M8 layout, after its `persist: error` line; null for any other status. */
export function newerPersistNote(status: PersistStatus | null): string | null {
  const newer = newerStatus(status);
  if (newer === null) return null;
  return newer === 'stored'
    ? 'Saved by a newer version of Vector Studio. The stored copy is kept; changes here are not saved.'
    : STUDIO_EN['newer.otherTab'];
}

/** V43-H4: the studio's status bar text. */
export function studioPersistLabel(
  status: PersistStatus,
  messages: StudioMessages = STUDIO_EN,
): string {
  if (status.state === 'restoring') return messages['persist.opening'];
  if (status.state !== 'error') return messages['persist.on'];
  const newer = newerStatus(status);
  if (newer !== null) return messages[newer === 'stored' ? 'newer.stored' : 'newer.otherTab'];
  if (offersOverwrite(status)) {
    return messages[status.stage === 'restore' ? 'persist.earlier' : 'persist.otherTab'];
  }
  const { code, path } = status;
  return formatMessage(messages['persist.failed'], { code, path }).trimEnd();
}

/** V43-H3: "Save this version" is offered while the stored entry holds other work. */
export function offersOverwrite(status: PersistStatus | null): boolean {
  return status?.state === 'error' && status.code === 'persistence.conflict';
}

/** V66-H7, V121-H4: the browser holds another saved version of this file, which leaving keeps. */
export function keepsOtherCopy(status: PersistStatus | null): boolean {
  return offersOverwrite(status) || newerStatus(status) === 'other-tab';
}

/** "Discard stored document" is offered after a failed restore (M5-Q11 (a)) or a failed discard. */
export function offersDiscard(status: PersistStatus | null): boolean {
  return (
    status?.state === 'error' &&
    !offersOverwrite(status) &&
    // V121-H1, H4: a newer version's file is never offered for discard, whatever the stage.
    !isNewerCode(status.code) &&
    (status.stage === 'restore' || status.stage === 'discard')
  );
}

/**
 * V43-H1 (amends M5-Q12): `?persist=1` turns persistence on and wins over `?fixture=`; any other
 * `persist` value turns it off; without one it is on in the studio a person opens, not under
 * `?test=1` or with a `?fixture=`.
 */
export function persistQuery(
  search: string,
): Readonly<{ persist: boolean; fixtureIgnored: boolean }> {
  const params = new URLSearchParams(search);
  const asked = params.get('persist');
  const persist =
    asked === null
      ? studioLayout(search) && params.get('test') !== '1' && !params.has('fixture')
      : asked === '1';
  return { persist, fixtureIgnored: persist && params.get('fixture') !== null };
}

/** V179-H3: `?images=inline` stores files whole again, for going back to an earlier build. */
export function inlineImages(search: string): boolean {
  return new URLSearchParams(search).get('images') === 'inline';
}

export type PersistenceOptions = {
  /** The IndexedDB factory; tests inject a fake. Absent, the adapter reads `globalThis.indexedDB`. */
  indexedDB?: IDBFactory;
  databaseName?: string;
  key?: string;
  delayMs?: number;
  maxWaitMs?: number;
  timers?: AutosaveTimers;
  /** The document when the page loaded; defaults to the document at the call. */
  baseDocument?: PersistenceEnvelope['document'];
  /** V43-S1; default true. The bench turns it off, so its writes keep the measured M5 path. */
  detectConflicts?: boolean;
  /**
   * V179-H1: whether images are stored apart from their document; default true. Without it a
   * restored entry that has them apart is stored whole again at once (V179-H3).
   */
  splitImages?: boolean;
  onStatus?: (status: PersistStatus) => void;
  /** E26-U1b: the bench's write-start hook wraps the opened store (`?bench=1` only). */
  wrapStore?: (store: DocumentStore) => DocumentStore;
  /**
   * E26-U6a: whether a canvas press is in progress. While it reads true a due autosave write
   * waits (the autosave's `holdWhile`); the host calls `release()` when the press ends.
   */
  pressed?: () => boolean;
  /**
   * V66-H5: a store the caller has opened and read, and whose document it has just loaded into
   * the editor (a blank one when `read` failed). The session then starts within the call.
   */
  opened?: OpenedStore;
};

/** V-66: an entry opened ahead of its session; a failed open has no `read`. */
export type OpenedStore =
  | Readonly<{ open: Extract<OpenResult, { ok: true }>; read: ReadResult }>
  | Readonly<{ open: Extract<OpenResult, { ok: false }>; read?: undefined }>;

export type PersistenceSession = Readonly<{
  /** Resolves when the open and restore have finished or failed (and autosave is attached, if it is). */
  ready: Promise<void>;
  status(): PersistStatus;
  /** Whether autosave is attached (after a failed restore, only by a choice). */
  attached(): boolean;
  flush(): Promise<void>;
  /** V43-H2: whether leaving the page now would lose work. */
  unsaved(): boolean;
  /** V43-H3 "Save this version": writes this document over the entry. Only after a conflict. */
  overwrite(): Promise<void>;
  /**
   * "Discard stored document": `clear`, or with named versions a write of this document over the
   * entry (V158-H9); then autosave attaches. Only after a failed restore.
   */
  discard(): Promise<void>;
  /** E26-U6a: the press ended; starts a write the press held, if any. No-op otherwise. */
  release(): void;
  /** Unsubscribes, disposes the autosave and closes the store; safe under a strict-mode remount. */
  dispose(): void;
}>;

/**
 * The persistence composition (section 5.3, V-43): open the store, restore (section 5.2), then create
 * the autosave and subscribe, in that order, so no autosave runs before the restore has finished
 * or failed. After a failed restore autosave stays off until "Discard stored document"; after a
 * restore that met earlier edits (V43-H5), until "Save this version".
 */
export function attachPersistence(
  editor: Editor,
  options: PersistenceOptions = {},
): PersistenceSession {
  const { detectConflicts = true, splitImages = true } = options;
  const committed = (): PersistenceEnvelope['document'] =>
    editor.query({ type: 'committedDocument' });
  const baseDocument = options.baseDocument ?? committed();
  // V43-H2: the document last loaded or saved, and the one a write in flight holds.
  let baseline = baseDocument;
  let writing: PersistenceEnvelope['document'] | null = null;
  let disposed = false;
  let store: DocumentStore | null = null;
  let autosave: Autosave | null = null;
  let unsubscribe: (() => void) | null = null;
  let saved = 0;
  let choosing = false;
  // V121-H4: set once a write, a clear or a read met a newer version's entry.
  let detached = false;
  // V179-H3: the restored entry has its images apart and is not stored whole yet.
  let movingBack = false;
  let current: PersistStatus = { state: 'restoring' };

  const report = (status: PersistStatus): void => {
    if (disposed) return;
    current = status;
    options.onStatus?.(status);
  };
  const failed = (stage: PersistStage, result: { code: PersistenceCode; path: string }): void =>
    report({ state: 'error', stage, code: result.code, path: result.path });

  /** V121-H4: the entry is a newer version's, so this session stops saving for good. */
  const detach = (): void => {
    unsubscribe?.();
    unsubscribe = null;
    autosave?.dispose();
    autosave = null;
    detached = true;
  };
  const failedNewer = (
    stage: PersistStage,
    result: { code: PersistenceCode; path: string },
  ): void => {
    detach();
    writing = null;
    movingBack = false;
    failed(stage, result);
  };

  const onResult = (result: WriteResult): void => {
    // A result that arrives after the session stopped saving changes nothing.
    if (detached) return;
    if (!result.ok && isNewerCode(result.code)) {
      failedNewer('write', result);
      return;
    }
    if (result.ok && writing !== null) baseline = writing;
    writing = null;
    if (result.ok) {
      movingBack = false;
      saved += 1;
      report({ state: 'saved', count: saved });
    } else failed('write', result);
  };

  /** Creates the autosave and subscribes; `unsaved` saves what is on screen now. */
  const attach = (target: DocumentStore, unsaved: boolean): void => {
    const scheduler = createAutosave({
      store: target,
      envelope: () => {
        const envelope = persistenceEnvelope(editor);
        writing = envelope.document;
        return envelope;
      },
      ...(options.delayMs === undefined ? {} : { delayMs: options.delayMs }),
      ...(options.maxWaitMs === undefined ? {} : { maxWaitMs: options.maxWaitMs }),
      ...(options.timers === undefined ? {} : { timers: options.timers }),
      ...(options.pressed === undefined ? {} : { holdWhile: options.pressed }),
      onResult,
    });
    autosave = scheduler;
    unsubscribe = editor.subscribe((event) => {
      if (schedulesWrite(event)) scheduler.schedule();
    });
    if (unsaved) scheduler.schedule();
  };
  /** With no entry: whether edits were made since the page loaded, or before the discard. */
  const edited = (): boolean => editor.query({ type: 'document' }) !== baseDocument;

  /** The entry could not be read, or there is none. */
  const settleWithout = (target: DocumentStore, read: ReadResult): void => {
    if (!read.ok) {
      failed('restore', read);
      return;
    }
    report({ state: 'empty' });
    attach(target, edited());
  };

  /** The entry `read` answered is on screen. */
  const settleWith = (target: DocumentStore, read: ReadResult): void => {
    baseline = committed();
    report({ state: 'restored' });
    movingBack = !splitImages && read.ok && read.split === true;
    // V179-H3: the restore is over once the entry is whole again, so this follows at once.
    if (movingBack) report({ state: 'restoring' });
    attach(target, movingBack);
  };

  /** V66-H5: the caller has done the open, the read and the load. */
  const adopt = ({ open, read }: OpenedStore): void => {
    if (!open.ok) {
      failed('open', open);
      return;
    }
    store = open.store;
    if (read === undefined || !read.ok || read.envelope === null) {
      settleWithout(store, read ?? { ok: true, envelope: null });
      return;
    }
    settleWith(store, read);
  };

  const place = {
    ...(options.indexedDB === undefined ? {} : { indexedDB: options.indexedDB }),
    databaseName: options.databaseName ?? PERSIST_DATABASE_NAME,
    ...(options.key === undefined ? {} : { key: options.key }),
  };

  /** V158-H9: whether the file has named versions; true also when they cannot be listed. */
  const hasVersions = async (): Promise<boolean> => {
    const listed = await withVersions(place, (store) => store.list());
    return !listed.ok || listed.versions.length > 0;
  };

  /**
   * "Discard stored document" on the entry of `target`. V158-H9: a file with versions keeps an
   * entry, the document on screen, since without one its versions could not be reached. Answers
   * the envelope written, or null for a cleared entry. Once the session is disposed `target` is
   * closed, so nothing of a file shown later goes over this entry.
   */
  const discardEntry = async (
    target: DocumentStore,
  ): Promise<Readonly<{ ok: true; written: PersistenceEnvelope | null }> | StoreFailure> => {
    // The bench has no versions and keeps the measured M5 path.
    if (!detectConflicts || !(await hasVersions())) {
      const cleared = await target.clear(
        detectConflicts ? { versions: 'drop', ids: [] } : undefined,
      );
      if (cleared.ok) return { ok: true, written: null };
      // Another tab has added a version since the listing.
      const added =
        cleared.code === 'persistence.versions-changed' ||
        cleared.code === 'persistence.version-newer';
      if (!added) return cleared;
    }
    const envelope = persistenceEnvelope(editor);
    const written = await target.write(envelope);
    return written.ok ? { ok: true, written: envelope } : written;
  };

  const start = async (): Promise<void> => {
    report({ state: 'restoring' });
    const opened = await openDocumentStore({ ...place, detectConflicts, splitImages });
    if (disposed) {
      if (opened.ok) opened.store.close();
      return;
    }
    if (!opened.ok) {
      failed('open', opened);
      return;
    }
    store = options.wrapStore === undefined ? opened.store : options.wrapStore(opened.store);
    const read = await store.read();
    if (disposed) return;
    if (!read.ok || read.envelope === null) {
      settleWithout(store, read);
      return;
    }
    if (editor.query({ type: 'document' }) !== baseDocument) {
      // V43-H5: edits made during the read are never replaced; the person chooses.
      failed('restore', { code: 'persistence.conflict', path: '' });
      return;
    }
    const loaded = loadEnvelope(editor, read.envelope);
    if (!loaded.ok) {
      failed('restore', loaded);
      return;
    }
    settleWith(store, read);
  };

  // A throw from the adapter or the editor ends the restore as a failure, never as an unhandled
  // rejection; autosave stays off as after any failed restore.
  let ready = Promise.resolve();
  if (options.opened !== undefined) adopt(options.opened);
  else {
    ready = start().catch(() => {
      failed('restore', { code: 'persistence.read-failed', path: '' });
    });
  }

  return {
    ready,
    status: () => current,
    attached: () => autosave !== null,
    flush: () => (autosave === null || disposed ? Promise.resolve() : autosave.flush()),
    unsaved(): boolean {
      const document = committed();
      return (
        movingBack ||
        document !== baseline ||
        (writing !== null && writing !== document) ||
        editor.query({ type: 'document' }) !== document
      );
    },
    async overwrite(): Promise<void> {
      const target = store;
      if (disposed || choosing || target === null || !offersOverwrite(current)) return;
      choosing = true;
      try {
        const read = await target.read();
        // The conflict stays, so the button can be pressed again.
        if (!read.ok && read.code.startsWith('persistence.')) return;
        // V121-H4: a session that stopped saving during the read stays stopped.
        if (disposed || detached) return;
        // V121-H4: the entry became a newer version's; it is kept and nothing is written.
        if (!read.ok && isNewerCode(read.code)) {
          failedNewer('write', read);
          return;
        }
        if (autosave === null) attach(target, false);
        autosave?.schedule();
        await autosave?.flush();
      } finally {
        choosing = false;
      }
    },
    async discard(): Promise<void> {
      const target = store;
      if (disposed || choosing || target === null || autosave !== null) return;
      if (!offersDiscard(current)) return;
      choosing = true;
      let result: Awaited<ReturnType<typeof discardEntry>>;
      try {
        result = await discardEntry(target);
      } catch {
        result = { ok: false, code: 'persistence.write-failed', path: '' };
      } finally {
        choosing = false;
      }
      if (disposed) return;
      if (!result.ok) {
        // V121-H4: a newer tab saved over the damaged entry meanwhile.
        if (isNewerCode(result.code)) failedNewer('write', result);
        else failed('discard', result);
        return;
      }
      const { written } = result;
      if (written === null) {
        report({ state: 'empty' });
        attach(target, edited());
        return;
      }
      baseline = written.document;
      saved += 1;
      report({ state: 'saved', count: saved });
      // An edit or a change of page made during the write is saved next.
      const now = persistenceEnvelope(editor);
      attach(
        target,
        now.document !== written.document || now.lastOpenPageId !== written.lastOpenPageId,
      );
    },
    release(): void {
      if (!disposed) autosave?.release();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsubscribe?.();
      unsubscribe = null;
      autosave?.dispose();
      store?.close();
    },
  };
}

/** E26-U6a: the frame and task scheduling of the press release; tests inject their own. */
export type PressReleaseScheduler = Readonly<{
  requestFrame(callback: () => void): unknown;
  cancelFrame(handle: unknown): void;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}>;

const browserScheduler: PressReleaseScheduler = {
  requestFrame: (callback) => requestAnimationFrame(() => callback()),
  cancelFrame: (handle) => cancelAnimationFrame(handle as number),
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type PressGate = Readonly<{
  /** `PersistenceOptions.pressed`: whether a canvas press is in progress. */
  pressed: () => boolean;
  /** `EditorCanvasProps.onPressChange`. */
  onPressChange: (pressed: boolean) => void;
  /** Cancels a pending release (the persistence effect's cleanup). */
  cancel: () => void;
}>;

/**
 * E26-U6a (E26 contract, section 5): the host side of the autosave hold. A press sets the flag;
 * its end clears the flag, then releases the session after the next animation frame and one
 * task, so the held write serializes the document in the frame after the commit, not in the
 * pointerup task before its paint. A press that starts within that deferral keeps the write
 * held (the release then does nothing, and the second press's end releases it). With no
 * session, nothing is scheduled. A frame never comes in a hidden tab; the host's
 * `visibilitychange` flush, which is not held, writes then.
 */
export function createPressGate(
  session: () => PersistenceSession | null,
  scheduler: PressReleaseScheduler = browserScheduler,
): PressGate {
  let pressed = false;
  let frame: { handle: unknown } | null = null;
  let task: { handle: unknown } | null = null;
  const cancel = (): void => {
    if (frame !== null) scheduler.cancelFrame(frame.handle);
    if (task !== null) scheduler.clearTimeout(task.handle);
    frame = null;
    task = null;
  };
  return {
    pressed: () => pressed,
    onPressChange: (next: boolean): void => {
      pressed = next;
      if (next || session() === null) return;
      // The flag clears before the release, so the autosave reads the press as over.
      cancel();
      frame = {
        handle: scheduler.requestFrame(() => {
          frame = null;
          task = {
            handle: scheduler.setTimeout(() => {
              task = null;
              session()?.release();
            }, 0),
          };
        }),
      };
    },
    cancel,
  };
}
