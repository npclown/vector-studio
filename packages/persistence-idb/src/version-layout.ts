import {
  ENVELOPE_VERSION,
  FORMAT_REVISION,
  requiredRevision,
  type PersistenceEnvelope,
} from '@vector-studio/model';
import type { PersistenceErrorCode } from './codes.js';
import { deleteImages } from './image-layout.js';

// V-158 contract, section 2: how the versions of a file lie in the object store `envelopes`
// beside the file's own entry. A version is two values under array keys, its info and its text.
// The reads below run inside the transaction of the caller; an exception in one of their
// callbacks aborts it.

/** V158-S5: the most versions a file has, automatic ones included. */
export const MAX_VERSIONS = 50;
/** V158-S2: the longest name of a version. */
export const MAX_VERSION_NAME_LENGTH = 100;

/** The info format this build writes and reads. A change it would misread raises it. */
const VERSION_FORMAT = 1;
/** The schema version this build writes; the type makes a new one fail to compile here. */
const SCHEMA_VERSION: PersistenceEnvelope['document']['schemaVersion'] = 8;

/** V158-S2: the stored info. */
type StoredInfo = Readonly<{
  versionFormat: number;
  name: string;
  saved: number;
  automatic: boolean;
  bytes: number;
  envelopeVersion: number;
  schemaVersion: number;
  formatRevision: number;
}>;

/** V158-P2: a version as listed. A newer or damaged one has no name, time or automatic mark. */
export type VersionInfo = Readonly<{
  id: string;
  name: string;
  /** The time it was made, in ms since the epoch. */
  saved: number;
  automatic: boolean;
  /** The length of the text in UTF-16 code units. */
  bytes: number;
  /** V158-S4, by the info and the keys alone: the text of a readable one may still be refused. */
  state: 'readable' | 'newer' | 'damaged';
  /** Whether a value is stored at the text key. */
  hasText: boolean;
}>;

/** V158-P6: the deleted keys and values of a file's versions, as stored, for `putBack`. */
export type TakenVersions = readonly Readonly<{ key: IDBValidKey; value: unknown }>[];

/** V158-P6: what becomes of a file's versions when its entry is cleared. */
export type ClearOptions = Readonly<{
  versions: 'take' | 'drop';
  /** The ids of the versions the caller listed; another set refuses the clear. */
  ids: readonly string[];
}>;

/** V158-S1. */
export const infoKey = (file: string, id: string): string[] => ['version', file, 'info', id];
export const textKey = (file: string, id: string): string[] => ['version', file, 'text', id];

/** The id of a key of the file's infos or texts, or null for any other key. */
function idIn(kind: 'info' | 'text', key: IDBValidKey): string | null {
  if (!Array.isArray(key) || key.length !== 4 || key[2] !== kind) return null;
  const id: unknown = key[3];
  return typeof id === 'string' ? id : null;
}

/** The info key that decides whether a taken value goes back: its version's, or its own key. */
export function guardKey(key: IDBValidKey): IDBValidKey {
  const id = idIn('text', key);
  return id === null ? key : infoKey((key as string[])[1]!, id);
}

export function infoFor(
  envelope: PersistenceEnvelope,
  text: string,
  { name, saved, automatic }: Pick<VersionInfo, 'name' | 'saved' | 'automatic'>,
): StoredInfo {
  return {
    versionFormat: VERSION_FORMAT,
    name,
    saved,
    automatic,
    bytes: text.length,
    envelopeVersion: ENVELOPE_VERSION,
    schemaVersion: envelope.document.schemaVersion,
    formatRevision: requiredRevision(envelope.document),
  };
}

const isLength = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0;
const isNumbering = (value: unknown): boolean => isLength(value) && value >= 1;
const isAbove = (value: unknown, own: number): boolean =>
  Number.isInteger(value) && Number(value) > own;

/** V158-S2, one check per key; the info has exactly these keys. */
const INFO_RULES: Readonly<Record<keyof StoredInfo, (value: unknown) => boolean>> = {
  versionFormat: (value) => value === VERSION_FORMAT,
  name: (value) => typeof value === 'string' && value.length <= MAX_VERSION_NAME_LENGTH,
  saved: Number.isFinite,
  automatic: (value) => typeof value === 'boolean',
  bytes: isLength,
  envelopeVersion: isNumbering,
  schemaVersion: isNumbering,
  formatRevision: isNumbering,
};

function isInfo(value: Record<string, unknown>): value is StoredInfo {
  const rules = Object.entries(INFO_RULES);
  return (
    Object.keys(value).length === rules.length &&
    rules.every(([key, holds]) => Object.hasOwn(value, key) && holds(value[key]))
  );
}

/** V158-S4: whether a later build wrote the info. */
function isNewer(value: Record<string, unknown>): boolean {
  if (value.versionFormat !== VERSION_FORMAT) return isAbove(value.versionFormat, VERSION_FORMAT);
  return (
    isAbove(value.envelopeVersion, ENVELOPE_VERSION) ||
    isAbove(value.schemaVersion, SCHEMA_VERSION) ||
    isAbove(value.formatRevision, FORMAT_REVISION)
  );
}

/** V158-S4 and P2: a stored info as listed. */
export function describeInfo(id: string, stored: unknown, hasText: boolean): VersionInfo {
  const value =
    typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const newer = isNewer(value);
  if (!newer && hasText && isInfo(value)) {
    const { name, saved, automatic, bytes } = value;
    return { id, name, saved, automatic, bytes, state: 'readable', hasText };
  }
  return {
    id,
    name: '',
    saved: 0,
    automatic: false,
    bytes: isLength(value.bytes) ? value.bytes : 0,
    state: newer ? 'newer' : 'damaged',
    hasText,
  };
}

/** V158-P2: newest first, equal times by id. */
const byTime = (a: VersionInfo, b: VersionInfo): number =>
  b.saved - a.saved || (a.id < b.id ? -1 : 1);

/**
 * Reads the file's versions in list order, without a text, and every key of its range; `all` are
 * the keys of the whole object store (V179-P7). The keys are filtered here and not by an
 * `IDBKeyRange`, which would be a second browser global beside the factory (M5 contract, section
 * 4.2).
 */
export function readVersions(
  entries: IDBObjectStore,
  file: string,
  done: (
    versions: readonly VersionInfo[],
    keys: readonly IDBValidKey[],
    all: readonly IDBValidKey[],
  ) => void,
): void {
  const listing = entries.getAllKeys();
  listing.onsuccess = () => {
    const all = listing.result;
    const keys = all.filter((key) => Array.isArray(key) && key[0] === 'version' && key[1] === file);
    const ids = keys.map((key) => idIn('info', key)).filter((id) => id !== null);
    const texts = new Set(keys.map((key) => idIn('text', key)));
    const versions: VersionInfo[] = [];
    if (ids.length === 0) {
      done(versions, keys, all);
      return;
    }
    for (const id of ids) {
      const info = entries.get(infoKey(file, id));
      info.onsuccess = () => {
        versions.push(describeInfo(id, info.result, texts.has(id)));
        if (versions.length === ids.length) done(versions.sort(byTime), keys, all);
      };
    }
  };
}

/**
 * V158-P6: deletes the file's entry, its whole version range and its images (V179-P6), or answers
 * why not and changes nothing. `taken` is filled when `options.versions` is `'take'`, before the
 * transaction ends; it never holds an image.
 */
export function clearWithVersions(
  entries: IDBObjectStore,
  file: string,
  options: ClearOptions,
  taken: { key: IDBValidKey; value: unknown }[],
  refuse: (code: PersistenceErrorCode) => void,
): void {
  readVersions(entries, file, (versions, keys, all) => {
    if (versions.some(({ state }) => state === 'newer')) {
      refuse('persistence.version-newer');
      return;
    }
    const named = new Set(options.ids);
    if (named.size !== versions.length || !versions.every(({ id }) => named.has(id))) {
      refuse('persistence.versions-changed');
      return;
    }
    entries.delete(file);
    deleteImages(entries, file, all);
    for (const key of keys) {
      if (options.versions === 'take') {
        const value = entries.get(key);
        value.onsuccess = () => taken.push({ key, value: value.result as unknown });
      }
      entries.delete(key);
    }
  });
}
