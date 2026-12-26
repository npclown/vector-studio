import type { Editor } from '@vector-studio/editor-core';

// V-66 contract (docs/plans/viz-v66-stored-files-contract.md), V66-H1: what the browser remembers
// about a stored file besides its document. The IndexedDB entries alone decide which files exist;
// a record that is missing or unreadable only loses a name, a time or a view.

export type Camera = ReturnType<Editor['getSnapshot']>['viewport'];

export type FileRecord = Readonly<{
  name?: string;
  /** When the file was last opened or saved, in ms since the epoch. */
  used?: number;
  camera?: Camera;
  /** V-128: the page last shown, which may be newer than the entry's `lastOpenPageId`. */
  page?: string;
}>;

export type RecordStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type FileRecords = Readonly<{
  get(key: string): FileRecord;
  /** Changes the given fields and keeps the others as they are stored; false when refused. */
  update(key: string, fields: FileRecord): boolean;
  remove(key: string): void;
  /** The file this tab shows, which a reload opens again. */
  tabFile(): string | null;
  setTabFile(key: string): void;
}>;

const PREFIX = 'vector-studio-next-host:file:';
const TAB_FILE = 'vector-studio-next-host:tab-file';

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function readRecord(text: string | null): FileRecord {
  let value: unknown;
  try {
    value = JSON.parse(text ?? '{}');
  } catch {
    return {};
  }
  if (typeof value !== 'object' || value === null) return {};
  const { name, used, camera, page } = value as Record<string, unknown>;
  const { position, zoom } = (camera ?? {}) as {
    position?: Partial<Camera['position']>;
    zoom?: unknown;
  };
  return {
    ...(typeof name === 'string' && name !== '' ? { name } : {}),
    ...(isNumber(used) ? { used } : {}),
    ...(isNumber(position?.x) && isNumber(position.y) && isNumber(zoom) && zoom > 0
      ? { camera: { position: { x: position.x, y: position.y }, zoom } }
      : {}),
    ...(typeof page === 'string' ? { page } : {}),
  };
}

/**
 * The records over `local` and the tab's file over `tab`. The storages are read through functions
 * because a browser that blocks them throws at the access itself.
 */
export function createFileRecords(
  local: () => RecordStorage,
  tab: () => RecordStorage,
): FileRecords {
  const attempt = <T>(run: () => T, otherwise: T): T => {
    try {
      return run();
    } catch {
      return otherwise;
    }
  };
  const get = (key: string): FileRecord =>
    readRecord(attempt(() => local().getItem(PREFIX + key), null));
  return {
    get,
    update: (key, fields) =>
      attempt(() => {
        local().setItem(PREFIX + key, JSON.stringify({ ...get(key), ...fields }));
        return true;
      }, false),
    remove: (key) => attempt(() => local().removeItem(PREFIX + key), undefined),
    tabFile: () => attempt(() => tab().getItem(TAB_FILE), null),
    setTabFile: (key) => attempt(() => tab().setItem(TAB_FILE, key), undefined),
  };
}

/** The records of this page. */
export const browserFileRecords = (): FileRecords =>
  createFileRecords(
    () => window.localStorage,
    () => window.sessionStorage,
  );
