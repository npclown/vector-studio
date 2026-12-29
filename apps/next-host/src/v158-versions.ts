import type { Editor } from '@vector-studio/editor-core';
import { serializeEnvelope, type PersistenceEnvelope } from '@vector-studio/model';
import {
  MAX_VERSION_NAME_LENGTH,
  MAX_VERSIONS,
  type AutosaveTimers,
  type VersionInfo,
  type VersionStore,
  type VersionStoreOptions,
} from '@vector-studio/persistence-idb';
import {
  isNewerCode,
  loadEnvelope,
  persistenceEnvelope,
  withVersions,
  type PersistenceSession,
} from './m5-persistence';
import { isBlankDocument } from './v51-new-document';
import type { Failure, FileResult, LeaveResult } from './v66-stored-files';

// V-158 contract (docs/plans/viz-v158-named-versions-contract.md), H2 to H7, H10 and H11: the
// versions of the file on screen. Free of React and the DOM. A restore must never lose what is on
// the canvas; its cases are listed in docs/evidence/v158/u2-restore-cases.md.

const UNTITLED_VERSION = 'Untitled version';
/** How long a request waits for the browser's estimate, since it holds up every change of file. */
const ESTIMATE_WAIT_MS = 1000;

/** What the browser says about its storage, as `navigator.storage.estimate` does. */
export type StorageRoom = Readonly<{ usage?: number; quota?: number }>;

export type VersionList = Readonly<{ ok: true; versions: readonly VersionInfo[] }> | Failure;
export type VersionDownload = Readonly<{ ok: true; text: string; fileName: string }> | Failure;

/**
 * The versions of the file on screen. A call that fails has changed nothing the person made, and
 * `versionFailureText` says why. `add`, `restore`, `open` and `remove` answer `file.busy` while
 * another of them or a change of file runs (V158-H11).
 */
export type FileVersions = Readonly<{
  /** The key of the file on screen, whose versions these are. */
  file(): string;
  /** V158-H2: whether versions can be added and restored: the file is being saved here. */
  available(): boolean;
  /** Newest first. */
  list(): Promise<VersionList>;
  /** V158-H3: keeps the document and the page shown at the call. */
  add(name: string): Promise<FileResult>;
  /** V158-H4: shows a version, after what is on the canvas is kept as one. */
  restore(version: VersionInfo): Promise<FileResult>;
  /** V158-H5: may answer `file.unsaved`, as `StoredFiles.open` does. */
  open(version: VersionInfo, leaving?: PersistenceEnvelope['document']): Promise<LeaveResult>;
  /** V158-H6: the version's text as stored, and the name to save it under. */
  download(version: VersionInfo): Promise<VersionDownload>;
  /** V158-H7: an empty name changes nothing. */
  rename(id: string, name: string): Promise<FileResult>;
  remove(id: string): Promise<FileResult>;
  /** V158-H1: what the browser says about its room; empty when it says nothing. */
  room(): Promise<StorageRoom>;
}>;

/** What the versions need of the stored files they belong to (v66-stored-files.ts). */
export type FileVersionsHost = Readonly<{
  place: Omit<VersionStoreOptions, 'key'>;
  /** The file on screen. */
  file(): Readonly<{ key: string; name: string }>;
  session(): PersistenceSession | null;
  disposed(): boolean;
  /** Whether a canvas press is in progress. */
  pressed(): boolean;
  /** Runs one request, or answers `file.busy` while another runs. */
  exclusive<T>(run: () => Promise<T>): Promise<T | Failure>;
  /** V66-H6: opens what `read` answers in a new file named after `name`. */
  openNew(
    read: () => Promise<Readonly<{ ok: true; envelope: PersistenceEnvelope }> | Failure>,
    name: string,
    leaving: PersistenceEnvelope['document'] | undefined,
  ): Promise<LeaveResult>;
  /** V-128: writes the page shown to the file's record. */
  recordPage(): void;
  cleanName(name: string): string;
  downloadName(name: string): string;
  now(): number;
  newId(): string;
  timers: AutosaveTimers;
  estimate(): Promise<StorageRoom> | undefined;
}>;

const fail = (code: Failure['code']): Failure => ({ ok: false, code, path: '' });
const DONE = { ok: true } as const;

export function createFileVersions(editor: Editor, host: FileVersionsHost): FileVersions {
  const withStore = <T>(key: string, use: (store: VersionStore) => Promise<T>) =>
    withVersions({ ...host.place, key }, use);

  /** Why a request may not go on: its session has ended (H11) or saves nothing (H2). */
  const stopped = (): Failure | null =>
    host.disposed()
      ? fail('file.busy')
      : host.session()?.attached() === true
        ? null
        : fail('version.not-saving');

  /** The browser's estimate; empty when there is none or it does not come in time. */
  const room = async (): Promise<StorageRoom> => {
    let timer: unknown;
    const late = new Promise<undefined>((resolve) => {
      timer = host.timers.set(() => resolve(undefined), ESTIMATE_WAIT_MS);
    });
    try {
      return (await Promise.race([host.estimate(), late])) ?? {};
    } catch {
      return {};
    } finally {
      host.timers.clear(timer);
    }
  };

  /** V158-H10: whether the version and the next autosave would fit, as far as the browser says. */
  const checkRoom = async (envelope: PersistenceEnvelope): Promise<FileResult> => {
    const { usage, quota } = await room();
    // Without an estimate the add is tried.
    if (usage === undefined || quota === undefined) return DONE;
    let units = 0;
    try {
      units = serializeEnvelope(envelope).length;
    } catch {
      // The add reports a document it cannot write.
    }
    return usage + 4 * units <= quota ? DONE : fail('persistence.no-room');
  };

  const newVersion = (name: string, automatic: boolean, envelope: PersistenceEnvelope) => ({
    id: host.newId(),
    name,
    saved: host.now(),
    automatic,
    envelope,
  });

  return {
    file: () => host.file().key,

    available: () => stopped() === null,

    list: () => withStore(host.file().key, (store) => store.list()),

    add: (name) =>
      host.exclusive(async () => {
        const { key } = host.file();
        const envelope = persistenceEnvelope(editor);
        const refused = stopped();
        if (refused !== null) return refused;
        if (isBlankDocument(envelope.document)) return fail('version.blank');
        // A file drawn in a moment ago gets its entry; a flush that fails changes nothing here.
        await host.session()?.flush();
        const ended = stopped();
        if (ended !== null) return ended;
        const fits = await checkRoom(envelope);
        if (!fits.ok) return fits;
        const version = newVersion(host.cleanName(name) || UNTITLED_VERSION, false, envelope);
        const added = await withStore(key, (store) => store.add(version));
        return added.ok ? DONE : added;
      }),

    restore: (version) =>
      host.exclusive(async () => {
        /** The document and page on screen, which must be on screen still when the version loads. */
        const held = persistenceEnvelope(editor);
        const check = (): Failure | null => {
          const refused = stopped();
          if (refused !== null) return refused;
          const shown = editor.query({ type: 'document' });
          if (host.pressed() || shown !== editor.query({ type: 'committedDocument' })) {
            return fail('version.press');
          }
          return shown === held.document ? null : fail('version.changed');
        };
        /** Every awaited step: what happened meanwhile comes before its answer. */
        const step = async <T>(running: Promise<T>): Promise<T | Failure> => {
          const result = await running;
          return check() ?? result;
        };
        const keep = async (store: VersionStore): Promise<FileResult> => {
          // H4: a state that a version holds needs no room and no second copy.
          const same = await step(store.same(held));
          if (!same.ok) return same;
          if (same.info !== null) return DONE;
          const fits = await step(checkRoom(held));
          if (!fits.ok) return fits;
          const name = `Before restoring “${version.name}”`.slice(0, MAX_VERSION_NAME_LENGTH);
          return step(store.add({ ...newVersion(name, true, held), unlessSame: true }));
        };

        const refused = check();
        if (refused !== null) return refused;
        return withStore(host.file().key, async (store): Promise<FileResult> => {
          const read = await step(store.read(version.id));
          if (!read.ok) return read;
          const flushed = await step(
            (host.session()?.flush() ?? Promise.resolve()).then(() => DONE),
          );
          if (!flushed.ok) return flushed;
          if (!isBlankDocument(held.document)) {
            const kept = await keep(store);
            if (!kept.ok) return kept;
          }
          // From here to the load nothing else runs.
          const late = check();
          if (late !== null) return late;
          const loaded = loadEnvelope(editor, read.envelope);
          if (!loaded.ok) return loaded;
          host.recordPage();
          return DONE;
        });
      }),

    open: (version, leaving) => {
      const { key, name } = host.file();
      return host.openNew(
        () => withStore(key, (store) => store.read(version.id)),
        `${name} (${version.name})`,
        leaving,
      );
    },

    async download(version) {
      const { key, name } = host.file();
      const read = await withStore(key, (store) => store.text(version.id));
      if (!read.ok) return read;
      const own = version.state === 'readable' ? version.name : 'version';
      return { ok: true, text: read.text, fileName: host.downloadName(`${name} - ${own}`) };
    },

    rename(id, wanted) {
      const name = host.cleanName(wanted);
      if (name === '') return Promise.resolve(DONE);
      return withStore(host.file().key, (store) => store.rename(id, name));
    },

    // One of the requests, since the version may be the one that holds the canvas for a restore.
    remove: (id) => host.exclusive(() => withStore(host.file().key, (store) => store.remove(id))),

    room,
  };
}

const SENTENCES: Readonly<Partial<Record<Failure['code'], string>>> = {
  'file.busy': 'Something else is still running. Try again in a moment.',
  'version.not-saving':
    'Changes to this file are not being saved in this browser, so versions cannot be added or restored.',
  'version.blank': 'There is nothing on the canvas to keep.',
  'version.press': 'Finish what you are drawing or typing, then restore again.',
  'version.changed': 'The canvas changed in the meantime, so the version was not restored.',
  'persistence.version-limit': 'This file has 50 versions. Delete one to add another.',
  'persistence.no-room':
    'The browser does not have enough room for this version. Delete versions or save the file to disk.',
  'persistence.no-entry': 'This file is not stored in this browser yet.',
  'persistence.version-missing': 'This version is no longer in this browser.',
  'persistence.version-newer': 'Saved by a newer version of Vector Studio',
  'persistence.version-damaged': 'This version cannot be read',
};

/**
 * V158-S4: what the dialog shows a version as once its text was refused on a read; null for any
 * other failure. The last two codes are the editor's own, about a document the parser took.
 */
export function textRefusal(code: string): 'newer' | 'damaged' | null {
  if (isNewerCode(code)) return 'newer';
  if (code === 'persistence.version-damaged' || code.startsWith('envelope.')) return 'damaged';
  const editors = ['document.unknown-custom-type', 'document.invalid-custom-data'];
  return code.startsWith('document.') && !editors.includes(code) ? 'damaged' : null;
}

/** The Version history dialog's sentence for a failure. */
export function versionFailureText({ code, path }: Failure): string {
  if (isNewerCode(code)) return SENTENCES['persistence.version-newer']!;
  const what =
    textRefusal(code) === 'damaged' ? 'This version cannot be read' : 'That did not work';
  return SENTENCES[code] ?? `${what}: ${code} ${path}`.trimEnd();
}

/** V158-H1: a number of bytes in whole kB, or in MB or GB with one decimal. */
export function sizeText(bytes: number): string {
  if (bytes < 999_500) return `${Math.ceil(bytes / 1000)} kB`;
  return bytes < 999_950_000 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
}

/** V158-H1: what the versions take, at two bytes a UTF-16 code unit, and the room there is. */
export function versionsRoomText(
  versions: readonly Pick<VersionInfo, 'bytes'>[],
  { usage, quota }: StorageRoom,
): string {
  const units = versions.reduce((sum, { bytes }) => sum + bytes, 0);
  const own = `These versions use ${sizeText(2 * units)} in this browser. A file keeps at most ${MAX_VERSIONS}.`;
  return usage === undefined || quota === undefined
    ? own
    : `${own} This site uses ${sizeText(usage)} of the ${sizeText(quota)} the browser gives it.`;
}
