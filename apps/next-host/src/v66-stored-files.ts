import type { DocumentV8, Editor } from '@vector-studio/editor-core';
import { parseEnvelope, type PersistenceEnvelope } from '@vector-studio/model';
import {
  DEFAULT_KEY,
  listDocumentKeys,
  openDocumentStore,
  type DocumentStore,
  type TakenVersions,
} from '@vector-studio/persistence-idb';
import { formatMessage } from '@vector-studio/ui';
import {
  attachPersistence,
  isNewerCode,
  loadEnvelope,
  PERSIST_DATABASE_NAME,
  withVersions,
  type OpenedStore,
  type PersistenceCode,
  type PersistenceOptions,
  type PersistenceSession,
  type PersistStatus,
} from './m5-persistence';
import { BLANK_ENVELOPE, isBlankDocument, ORIGIN_CAMERA } from './v51-new-document';
import type { Camera, FileRecord, FileRecords } from './v66-file-records';
import {
  browserPreviewStore,
  createFilePreviews,
  paintPreview,
  type FilePreviews,
  type PreviewStore,
} from './v182-file-previews';
import { createFileVersions, type FileVersions, type StorageRoom } from './v158-versions';
import { STUDIO_EN, type StudioMessageKey, type StudioMessages } from './v162-studio-messages';

// V-66 contract (docs/plans/viz-v66-stored-files-contract.md): several files in one browser, each
// an entry of the page's database under its own key, with one persistence session at a time on the
// file on screen. Free of React and the DOM; the section and its dialog are in v66-files.tsx.

export { sizeText, textRefusal, versionFailureText, versionsRoomText } from './v158-versions';

export const UNTITLED = 'Untitled';
export const MAX_NAME_LENGTH = 100;
const VIEW_DELAY_MS = 200;
/** V158-H8: the most UTF-16 code units of versions held in memory for Undo, 64 Mi. */
const MAX_TAKEN_UNITS = 64 * 1024 * 1024;

export type StoredFile = Readonly<{
  key: string;
  name: string;
  /** When it was last opened or saved, in ms since the epoch; null when that is not known. */
  used: number | null;
  current: boolean;
  /** Whether it has an entry; only the current file is listed without one. */
  stored: boolean;
}>;

export type Failure = Readonly<{
  ok: false;
  code:
    | PersistenceCode
    | 'file.busy'
    | 'file.missing'
    | 'file.current'
    | 'file.name-not-saved'
    // V158-H8: the path is the store's code.
    | 'file.versions-unlisted'
    | 'file.versions-not-back'
    | 'version.not-saving'
    | 'version.blank'
    | 'version.press'
    | 'version.changed';
  path: string;
  /** V121-H2: the name of the stored file a newer-version code is about. */
  name?: string;
}>;
/** Work would be lost; `document` is what "Leave" then covers (V66-H7). */
export type Unsaved = Readonly<{ ok: false; code: 'file.unsaved'; document: DocumentV8 }>;
export type FileResult = Readonly<{ ok: true }> | Failure;
export type LeaveResult = FileResult | Unsaved;
export type FileList = Readonly<{ ok: true; files: readonly StoredFile[] }> | Failure;
/** The question before a delete, which holds the entry as it was when asked. */
export type Removal =
  | Readonly<{
      ok: true;
      /** V158-H8: how many versions are deleted with the file. */
      versions: number;
      /** Whether it can be undone: the entry could be read and the versions fit in memory. */
      undoable: boolean;
      confirm(): Promise<Removed>;
      cancel(): void;
    }>
  | Failure;
/** V76-H3: `undo` stores the file again; after a failed write it can be run again. */
export type Removed = Readonly<{ ok: true; undo: (() => Promise<FileResult>) | null }> | Failure;

export type StoredFiles = PersistenceSession &
  Readonly<{
    list(): Promise<FileList>;
    /** Each may answer `file.unsaved`; `leaving` is that answer's document once agreed to. */
    open(key: string, leaving?: DocumentV8): Promise<LeaveResult>;
    create(leaving?: DocumentV8): Promise<LeaveResult>;
    openText(text: string, fileName: string, leaving?: DocumentV8): Promise<LeaveResult>;
    rename(key: string, name: string): FileResult;
    askRemoval(key: string): Promise<Removal>;
    /** V-158: the named versions of the file on screen. */
    versions: FileVersions;
    /** V-182: the pictures of the list. */
    previews: Pick<FilePreviews, 'stored' | 'update' | 'subscribe'>;
  }>;

export type StoredFilesOptions = Pick<
  PersistenceOptions,
  'indexedDB' | 'databaseName' | 'timers' | 'baseDocument' | 'onStatus' | 'pressed' | 'splitImages'
> & {
  records: FileRecords;
  /** The name of the file on screen, whenever it changes. */
  onName?: (name: string) => void;
  now?: () => number;
  /** The id of a new version; random by default. */
  newId?: () => string;
  /** V158-H10; the browser's own estimate by default. */
  estimate?: () => Promise<StorageRoom> | undefined;
  /** V-182: where the previews lie, how one is painted and their clock. */
  previewStore?: PreviewStore;
  paintPreview?: typeof paintPreview;
  previewNow?: () => number;
};

const fail = (code: Failure['code'], path = '', name?: string): Failure => ({
  ok: false,
  code,
  path,
  ...(name === undefined ? {} : { name }),
});

type Failed = Readonly<{ code: string; path: string; name?: string }>;

/**
 * V121-H2, H5: the sentence for a newer version's file, stored (it has a name), which this version
 * cannot open, delete or put back, or from disk.
 */
const newerText = ({ name }: Failed, messages: StudioMessages): string =>
  name === undefined ? messages['newer.file'] : formatMessage(messages['newer.named'], { name });

/** The sentences of the Files dialog; `path` and `name` fill their places. */
const SENTENCES: Readonly<Record<string, StudioMessageKey>> = {
  'file.missing': 'files.missing',
  'file.name-not-saved': 'files.nameNotSaved',
  'persistence.conflict': 'files.conflict',
  'file.busy': 'files.busy',
  'persistence.versions-changed': 'files.versionsChanged',
  'persistence.version-newer': 'files.versionNewer',
  'file.versions-unlisted': 'files.versionsUnlisted',
  'file.versions-not-back': 'files.versionsNotBack',
};

/** The Files dialog's sentence for a failure. */
export function failureText(failure: Failed, messages: StudioMessages = STUDIO_EN): string {
  if (isNewerCode(failure.code)) return newerText(failure, messages);
  const { code, path, name = UNTITLED } = failure;
  const key = Object.hasOwn(SENTENCES, code) ? SENTENCES[code]! : 'failure.other';
  const text = formatMessage(messages[key], { code, path, name });
  return key === 'failure.other' ? text.trimEnd() : text;
}

/** V66-H4, V158-H8: the question before the file `name` is deleted. */
export function removalQuestion(
  name: string,
  { versions, undoable }: Pick<Extract<Removal, { ok: true }>, 'versions' | 'undoable'>,
  messages: StudioMessages = STUDIO_EN,
): string {
  const key =
    versions === 0
      ? 'files.remove'
      : versions === 1
        ? 'files.removeWithVersions.one'
        : 'files.removeWithVersions.other';
  const question = formatMessage(messages[key], { name, count: versions });
  return undoable ? question : `${question} ${messages['files.noUndo']}`;
}

/**
 * What the last action on a file came to. A `whole` sentence stands alone in the studio's status
 * bar, and anything else follows the word "File"; an empty text is no status.
 */
export type FileStatus = Readonly<{ text: string; whole: boolean }>;

export const NO_FILE_STATUS: FileStatus = { text: '', whole: false };

/** The file status after a change of file: `done`, the M5 `error code path`, or V-121's sentence. */
export const fileStatusText = (
  result: Readonly<{ ok: true }> | (Failed & Readonly<{ ok: false }>),
  done = '',
  messages: StudioMessages = STUDIO_EN,
): string =>
  result.ok
    ? done
    : isNewerCode(result.code)
      ? newerText(result, messages)
      : formatMessage(messages['fileStatus.error'], {
          code: result.code,
          path: result.path,
        }).trimEnd();

/** The same as a status, for the bar that shows it. */
export const fileStatus = (
  result: Parameters<typeof fileStatusText>[0],
  messages: StudioMessages,
  done = '',
): FileStatus => ({
  text: fileStatusText(result, done, messages),
  whole: !result.ok && isNewerCode(result.code),
});

/** Random, so that two tabs never pick the same key; `randomUUID` needs a secure context. */
function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** `name`, or `name 2` and so on when that is taken. */
function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  let count = 2;
  while (taken.has(`${name} ${count}`)) count += 1;
  return `${name} ${count}`;
}

const cleanName = (name: string): string => name.trim().slice(0, MAX_NAME_LENGTH).trim();

/** V76-H1: the download name of a file called `name`. */
export const downloadName = (name: string): string =>
  `${name.replace(/[\\/:*?"<>|\p{Cc}]/gu, '-')}.vstudio.json`;

/** V76-H2: the name of a file opened from `fileName`, which a browser may have numbered. */
export const openedName = (fileName: string): string =>
  fileName.replace(/(\.vstudio( ?\(\d+\))?)?\.json$/iu, '');

/** V66-H2: the file a page load opens. */
function firstFile(keys: readonly string[], records: FileRecords): string {
  const tab = records.tabFile();
  if (tab !== null && keys.includes(tab)) return tab;
  let last: string | null = null;
  let time = -Infinity;
  for (const key of keys) {
    const { used } = records.get(key);
    if (used !== undefined && used > time) [last, time] = [key, used];
  }
  return last ?? (keys.includes(DEFAULT_KEY) ? DEFAULT_KEY : (keys[0] ?? DEFAULT_KEY));
}

/** V-128: `envelope` opening on the recorded page, if its document has that page. */
const onPage = (envelope: PersistenceEnvelope, page: string | undefined): PersistenceEnvelope =>
  page !== undefined && envelope.document.pages.some(({ id }) => id === page)
    ? { ...envelope, lastOpenPageId: page }
    : envelope;

/** A file ready to be shown: its store is open and read. */
type Target = Readonly<{
  key: string;
  name: string;
  envelope: PersistenceEnvelope;
  camera: Camera;
  opened: OpenedStore;
  /** It has no entry yet, so it is written at once and is unsaved until then. */
  fresh: boolean;
}>;

export function attachStoredFiles(editor: Editor, options: StoredFilesOptions): StoredFiles {
  const { records } = options;
  const now = options.now ?? Date.now;
  const timers = options.timers ?? {
    set: (run: () => void, ms: number): unknown => setTimeout(run, ms),
    clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
  const place = {
    ...(options.indexedDB === undefined ? {} : { indexedDB: options.indexedDB }),
    databaseName: options.databaseName ?? PERSIST_DATABASE_NAME,
  };
  // V179-H1: every store of a file is opened alike.
  const { splitImages = true } = options;
  const openFile = (at: string): ReturnType<typeof openDocumentStore> =>
    openDocumentStore({ ...place, key: at, detectConflicts: true, splitImages });
  const committed = (): DocumentV8 => editor.query({ type: 'committedDocument' });
  const shown = (): DocumentV8 => editor.query({ type: 'document' });
  const baseDocument = options.baseDocument ?? committed();

  let disposed = false;
  /** The page load has settled on a file and restored it, or failed to. */
  let settled = false;
  /** A change of file or a request about versions is running (V158-H11). */
  let changing = false;
  /** The editor is being given another file's document and camera. */
  let loading = false;
  let session: PersistenceSession | null = null;
  let key = DEFAULT_KEY;
  let name = UNTITLED;
  /** The file has an entry, as far as this tab knows, though maybe not the document on screen. */
  let exists = false;
  /** The document on screen came from that entry or was saved to it. */
  let stored = false;
  /** V182-M1: the `used` time this tab last wrote for the file. */
  let used = 0;
  /**
   * V182-M1: by file, the first and last of the `used` times with no other tab's between them, so
   * that a picture still being made outlives this tab's own saves.
   */
  const ours = new Map<string, Readonly<{ first: number; last: number }>>();
  let viewTimer: { handle: unknown } | null = null;

  const setName = (next: string): void => {
    name = next;
    options.onName?.(next);
  };
  const setCamera = (camera: Camera): void => {
    if (!editor.execute({ type: 'setViewport', camera }).ok) {
      editor.execute({ type: 'setViewport', camera: ORIGIN_CAMERA });
    }
  };

  /** All a record says about the view: where on which page. */
  const view = (): FileRecord => {
    const { viewport, activePage } = editor.getSnapshot();
    return { camera: viewport, page: activePage };
  };
  // V66-H3: the view of the file on screen.
  const recordView = (): void => {
    if (viewTimer === null) return;
    timers.clear(viewTimer.handle);
    viewTimer = null;
    // A session that stopped saving meanwhile (V121-H4) records no view either.
    if (session?.attached() !== true) return;
    records.update(key, { camera: editor.getSnapshot().viewport });
  };
  const unsubscribe = editor.subscribe((event) => {
    if (event.type !== 'session') return;
    if (event.field !== 'viewport' && event.field !== 'activePage') return;
    if (loading || !stored || session?.attached() !== true) return;
    if (event.field === 'activePage') {
      // V-128: at once, because a reload may come before the entry is saved with it.
      records.update(key, { page: editor.getSnapshot().activePage });
      return;
    }
    if (viewTimer !== null) timers.clear(viewTimer.handle);
    viewTimer = { handle: timers.set(recordView, VIEW_DELAY_MS) };
  });

  const previews = createFilePreviews(editor, {
    store: options.previewStore ?? browserPreviewStore(place),
    paint: options.paintPreview ?? paintPreview,
    file: () =>
      stored &&
      session?.attached() === true &&
      session.status().state !== 'error' &&
      !session.unsaved()
        ? { key, used }
        : null,
    usedSince: (file) => {
      const own = ours.get(file.key);
      const known = own !== undefined && file.used >= own.first ? own.last : file.used;
      return (records.get(file.key).used ?? 0) > known;
    },
    entries: async () => {
      const listed = await listDocumentKeys(place);
      return listed.ok ? listed.keys : null;
    },
    pressed: () => options.pressed?.() ?? false,
    timers,
    now: options.previewNow ?? Date.now,
  });

  /** Takes the time of a restore or save; `alone`: no other tab had the file since the last. */
  const markUsed = (alone: boolean): void => {
    used = now();
    ours.set(key, { first: (alone ? ours.get(key)?.first : undefined) ?? used, last: used });
  };

  const onStatus = (status: PersistStatus): void => {
    if (status.state === 'restored') {
      markUsed((records.get(key).used ?? 0) <= (ours.get(key)?.last ?? -1));
      records.update(key, { used });
      exists = stored = true;
    } else if (status.state === 'saved') {
      // The first save of a document that was not restored: what the record says is about the
      // work it replaces, or about an entry that is gone.
      const nameless = !exists || records.get(key).name === undefined;
      // A save is refused when another tab has saved the file, or this tab's work replaces it.
      markUsed(true);
      records.update(key, {
        used,
        ...(nameless ? { name } : {}),
        ...(stored ? {} : view()),
      });
      exists = stored = true;
    } else if (status.state === 'empty') exists = stored = false;
    else if (status.state === 'error' && status.stage === 'restore') exists = true;
    options.onStatus?.(status);
    if (status.state === 'restored' || status.state === 'saved') previews.saved();
  };
  const sessionOptions = (): PersistenceOptions => ({
    ...place,
    key,
    splitImages,
    onStatus,
    ...(options.timers === undefined ? {} : { timers: options.timers }),
    ...(options.pressed === undefined ? {} : { pressed: options.pressed }),
  });

  const start = async (): Promise<void> => {
    options.onStatus?.({ state: 'restoring' });
    const listed = await listDocumentKeys(place);
    if (disposed) return;
    key = firstFile(listed.ok ? listed.keys : [], records);
    records.setTabFile(key);
    const { name: recorded, camera, page } = records.get(key);
    setName(recorded ?? UNTITLED);
    const load: PersistenceOptions = {
      ...sessionOptions(),
      baseDocument,
      onStatus: (status) => {
        if (status.state === 'restored' && !settled) {
          // Refused, and the entry's page stays, when the document has no such page.
          if (page !== undefined) editor.execute({ type: 'setActivePage', id: page });
          if (camera !== undefined) setCamera(camera);
        }
        onStatus(status);
      },
    };
    session = attachPersistence(editor, load);
    await session.ready;
    settled = true;
  };
  const ready = start();

  const openStore = async (at: string): Promise<OpenedStore> => {
    const open = await openFile(at);
    if (!open.ok) return { open };
    return { open, read: await open.store.read() };
  };
  const closeStore = ({ open }: OpenedStore): void => {
    if (open.ok) open.store.close();
  };

  /** Nothing would be lost by leaving, or the person agreed to lose exactly this document. */
  const mayLeave = (leaving: DocumentV8 | undefined): boolean => {
    const document = shown();
    return document === leaving || isBlankDocument(document) || session?.unsaved() !== true;
  };

  /** V66-H5 step 3; runs in one task, so no edit falls between the check and the change. */
  const show = (target: Target): FileResult => {
    const before = shown();
    recordView();
    // V182-M2: takes what is drawn now; the rest follows on its own.
    previews.leave();
    loading = true;
    try {
      const loaded = loadEnvelope(editor, target.envelope);
      if (!loaded.ok) return loaded;
      setCamera(target.camera);
    } finally {
      loading = false;
    }
    // The load has just scheduled a write under the old key; this drops it.
    session?.dispose();
    key = target.key;
    exists = stored = false;
    previews.switched();
    records.setTabFile(key);
    setName(target.name);
    // A blank document that cannot be stored is nothing to lose.
    const unsaved = target.fresh && (target.opened.open.ok || !isBlankDocument(shown()));
    session = attachPersistence(editor, {
      ...sessionOptions(),
      opened: target.opened,
      ...(unsaved ? { baseDocument: before } : {}),
    });
    if (target.fresh) void session.flush();
    return { ok: true };
  };

  /** V158-H11: runs one request, or answers `file.busy` while another runs. */
  const exclusive = async <T>(run: () => Promise<T>): Promise<T | Failure> => {
    if (disposed || !settled || changing) return fail('file.busy');
    changing = true;
    try {
      return await run();
    } finally {
      changing = false;
    }
  };

  /** V66-H5: one change at a time, from the target's read to its display. */
  const change = (
    prepare: () => Promise<Target | Failure>,
    leaving: DocumentV8 | undefined,
  ): Promise<LeaveResult> =>
    exclusive(async () => {
      let target: Target | null = null;
      let used = false;
      try {
        const prepared = await prepare();
        if ('ok' in prepared) return prepared;
        target = prepared;
        if (!disposed) await session?.flush();
        if (disposed) return fail('file.busy');
        if (!mayLeave(leaving)) return { ok: false, code: 'file.unsaved', document: shown() };
        const result = show(target);
        used = result.ok;
        return result;
      } finally {
        if (target !== null && !used) closeStore(target.opened);
      }
    });

  const list = async (): Promise<FileList> => {
    const listed = await listDocumentKeys(place);
    if (!listed.ok) return fail(listed.code, listed.path);
    const recorded = exists ? records.get(key).name : undefined;
    if (recorded !== undefined && recorded !== name) setName(recorded);
    const files = [...new Set([key, ...listed.keys])].map((at): StoredFile => {
      const record = records.get(at);
      return {
        key: at,
        name: at === key ? name : (record.name ?? UNTITLED),
        used: record.used ?? null,
        current: at === key,
        stored: listed.keys.includes(at),
      };
    });
    return { ok: true, files: files.sort((a, b) => (b.used ?? 0) - (a.used ?? 0)) };
  };

  /** V76-H3: stores a deleted file again, unless another tab has done so. */
  const putEntryBack = async (
    at: string,
    envelope: PersistenceEnvelope,
    record: FileRecord,
  ): Promise<FileResult> => {
    const open = await openFile(at);
    if (!open.ok) return fail(open.code, open.path);
    // A new store knows an absent entry, so an entry that is there again is a conflict.
    const written = await open.store.write(envelope);
    open.store.close();
    if (!written.ok) return fail(written.code, written.path, record.name ?? UNTITLED);
    // The same document was there again: a record beside it is the other tab's.
    if (!written.written && Object.keys(records.get(at)).length > 0) return { ok: true };
    return records.update(at, record) ? { ok: true } : fail('file.name-not-saved');
  };

  /** V76-H3 and V158-H8: the file, then its versions beside whatever entry is there. */
  const putBack = async (
    at: string,
    envelope: PersistenceEnvelope,
    record: FileRecord,
    taken: TakenVersions,
    putPreviewBack: () => void,
  ): Promise<FileResult> => {
    const entry = await putEntryBack(at, envelope, record);
    if (entry.ok || entry.code === 'file.name-not-saved') putPreviewBack();
    const stored =
      entry.ok ||
      entry.code === 'file.name-not-saved' ||
      entry.code === 'persistence.conflict' ||
      isNewerCode(entry.code);
    if (!stored || taken.length === 0) return entry;
    const back = await withVersions({ ...place, key: at }, (store) => store.putBack(taken));
    return back.ok ? entry : fail('file.versions-not-back', back.code);
  };

  const fresh = async (envelope: PersistenceEnvelope, wanted: string): Promise<Target> => {
    const at = `file-${randomId()}`;
    const [opened, listed] = await Promise.all([openStore(at), list()]);
    const names = new Set(listed.ok ? listed.files.map((file) => file.name) : [name]);
    const free = freeName(cleanName(wanted) || UNTITLED, names);
    return { key: at, name: free, envelope, camera: ORIGIN_CAMERA, opened, fresh: true };
  };

  const versions = createFileVersions(editor, {
    place,
    file: () => ({ key, name }),
    session: () => session,
    disposed: () => disposed,
    pressed: () => options.pressed?.() ?? false,
    exclusive,
    openNew: (read, wanted, leaving) =>
      change(async () => {
        const result = await read();
        return result.ok ? fresh(result.envelope, wanted) : result;
      }, leaving),
    recordPage: () => {
      // The first save of a document that was not restored writes the whole view instead.
      if (stored) records.update(key, { page: editor.getSnapshot().activePage });
    },
    cleanName,
    downloadName,
    now,
    newId: options.newId ?? randomId,
    timers,
    estimate: options.estimate ?? (() => globalThis.navigator?.storage?.estimate()),
  });

  return {
    ready,
    versions,
    previews,
    status: () => session?.status() ?? { state: 'restoring' },
    attached: () => session?.attached() ?? false,
    flush: () => {
      recordView();
      return session?.flush() ?? Promise.resolve();
    },
    unsaved: () => session?.unsaved() ?? (committed() !== baseDocument || shown() !== committed()),
    overwrite: () => session?.overwrite() ?? Promise.resolve(),
    discard: () => session?.discard() ?? Promise.resolve(),
    release: () => {
      previews.released();
      session?.release();
    },
    dispose(): void {
      if (disposed) return;
      recordView();
      disposed = true;
      unsubscribe();
      previews.dispose();
      session?.dispose();
    },
    list,
    open(at, leaving) {
      if (at === key) return Promise.resolve({ ok: true });
      return change(async () => {
        const opened = await openStore(at);
        if (!opened.open.ok) return fail(opened.open.code, opened.open.path);
        const { read } = opened as Extract<OpenedStore, { read: object }>;
        const gone = read.ok && read.envelope === null;
        if (gone || (!read.ok && read.code.startsWith('persistence.'))) {
          closeStore(opened);
          return read.ok ? fail('file.missing') : fail(read.code, read.path);
        }
        const record = records.get(at);
        // V121-H2: a newer version's file is not opened, not even as a blank canvas.
        if (!read.ok && isNewerCode(read.code)) {
          closeStore(opened);
          return fail(read.code, read.path, record.name ?? UNTITLED);
        }
        return {
          key: at,
          name: record.name ?? UNTITLED,
          // An entry that cannot be parsed opens over a blank canvas, with M5's choices.
          envelope: onPage((read.ok ? read.envelope : null) ?? BLANK_ENVELOPE, record.page),
          camera: (read.ok ? record.camera : undefined) ?? ORIGIN_CAMERA,
          opened,
          fresh: false,
        };
      }, leaving);
    },
    create(leaving) {
      const kept = session?.attached() === true && session.status().state !== 'error';
      if (kept && settled && !changing && isBlankDocument(shown())) {
        setCamera(ORIGIN_CAMERA);
        return Promise.resolve({ ok: true });
      }
      return change(() => fresh(BLANK_ENVELOPE, UNTITLED), leaving);
    },
    async openText(text, fileName, leaving) {
      const parsed = parseEnvelope(text);
      if (!parsed.ok) return fail(parsed.code, parsed.path);
      return change(() => fresh(parsed.envelope, openedName(fileName)), leaving);
    },
    rename(at, wanted) {
      const next = cleanName(wanted);
      if (next === '') return { ok: true };
      // The record of a file without an entry begins with its first save, which adds the name.
      const later = at === key && !exists;
      if (!later && !records.update(at, { name: next })) return fail('file.name-not-saved');
      if (at === key) setName(next);
      return { ok: true };
    },
    async askRemoval(at) {
      if (at === key) return fail('file.current');
      const opened = await openStore(at);
      if (!opened.open.ok) return fail(opened.open.code, opened.open.path);
      const store: DocumentStore = opened.open.store;
      const { read } = opened as Extract<OpenedStore, { read: object }>;
      if (read.ok ? read.envelope === null : read.code.startsWith('persistence.')) {
        store.close();
        return read.ok ? fail('file.missing') : fail(read.code, read.path);
      }
      const named = (): string => records.get(at).name ?? UNTITLED;
      // V121-H3: a newer version's file is not offered for deletion.
      if (!read.ok && isNewerCode(read.code)) {
        store.close();
        return fail(read.code, read.path, named());
      }
      const listed = await withVersions({ ...place, key: at }, (each) => each.list());
      const newer = listed.ok && listed.versions.some(({ state }) => state === 'newer');
      if (!listed.ok || newer) {
        store.close();
        return listed.ok
          ? fail('persistence.version-newer', '', named())
          : fail('file.versions-unlisted', listed.code);
      }
      const ids = listed.versions.map(({ id }) => id);
      const units = listed.versions.reduce((sum, { bytes }) => sum + bytes, 0);
      const envelope = read.ok && units <= MAX_TAKEN_UNITS ? read.envelope : null;
      // One of V158-H11's requests: a file being opened would be shown with nothing stored.
      const remove = async (): Promise<Removed> => {
        if (at === key) return fail('file.current');
        const cleared = await store.clear({ versions: envelope === null ? 'drop' : 'take', ids });
        // Another tab saved the file or changed its versions since the question: all is kept.
        if (!cleared.ok) return fail(cleared.code, cleared.path, named());
        const record = records.get(at);
        records.remove(at);
        const putPreviewBack = previews.remove(at);
        const taken = cleared.taken ?? [];
        return {
          ok: true,
          undo:
            envelope === null ? null : () => putBack(at, envelope, record, taken, putPreviewBack),
        };
      };
      const confirm = async (): Promise<Removed> => {
        try {
          return await exclusive(remove);
        } finally {
          store.close();
        }
      };
      let confirmed: Promise<Removed> | undefined;
      return {
        ok: true,
        versions: ids.length,
        undoable: envelope !== null,
        // Once: a second press would find the record gone and undo without the name.
        confirm: () => (confirmed ??= confirm()),
        cancel: () => store.close(),
      };
    },
  };
}
