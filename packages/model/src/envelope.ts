import { REVISION_RULES, requiredRevision } from './format-revision.js';
import { MAX_DEPTH, scanJson } from './json-scan.js';
import { isValidId, newerDocument, validateAnyDocument, type ModelErrorCode } from './parse.js';
import { orderedDocument } from './serialize.js';
import type { DocumentV8, ImageAsset } from './types.js';

// MVP M5 contract, section 2: the persistence envelope wraps a document beside, not inside, it
// (M5-E1). Its text form has its own version (M5-E2) and embeds the document as an object in the
// key order of `serializeDocument` (M5-E3, M5-Q1 (a)).

/** The `envelopeVersion` of the text form (M5-E2); the in-memory envelope has no version. */
export const ENVELOPE_VERSION = 1;

/**
 * V-179 contract, S2 and M1: the `envelopeVersion` of the split text, which lists the document's
 * images by key and leaves them to the store. One number space with `ENVELOPE_VERSION`.
 */
export const SPLIT_ENVELOPE_VERSION = 2;

/** Section 2.1 codes. They are not editor codes: the editor never sees an envelope. */
export const ENVELOPE_ERROR_CODES = [
  'envelope.malformed-json',
  'envelope.unsupported-version',
  'envelope.invalid-field',
  'envelope.unknown-page',
  // V-121 contract, F3: an envelope version above this build's.
  'envelope.newer-version',
  // V-179 contract, M4: an image a split text lists is not there.
  'envelope.missing-image',
] as const;

export type EnvelopeErrorCode = (typeof ENVELOPE_ERROR_CODES)[number];

export type PersistenceEnvelope = Readonly<{ document: DocumentV8; lastOpenPageId: string }>;

/** `path` is a JSON Pointer (RFC 6901) into the envelope text; `''` is the whole envelope. */
export type EnvelopeResult =
  | Readonly<{ ok: true; envelope: PersistenceEnvelope }>
  | Readonly<{ ok: false; code: EnvelopeErrorCode | ModelErrorCode; path: string }>;

type EnvelopeFailure = Extract<EnvelopeResult, { ok: false }>;

/** V179-M2: the split text and the images it lists. */
export type SplitEnvelope = Readonly<{
  text: string;
  images: Readonly<Record<string, ImageAsset>>;
}>;

/** V179-M3: a split text that was accepted so far. */
export type OpenedSplitEnvelope = Readonly<{
  ok: true;
  /** The listed image keys, in code unit order. */
  images: readonly string[];
  /**
   * V179-M4: the answer of `parseEnvelope` for the whole text of the same document, given one
   * value for each listed key, in list order; `undefined` is an image that is not there.
   */
  finish: (values: readonly unknown[]) => EnvelopeResult;
}>;

const KEYS = ['envelopeVersion', 'lastOpenPageId', 'document'] as const;
const SPLIT_KEYS = ['envelopeVersion', 'lastOpenPageId', 'images', 'document'] as const;
const SPLIT_HEAD = `{\n  "envelopeVersion": ${SPLIT_ENVELOPE_VERSION},\n`;
const IMAGE_KEY = /^[0-9a-f]{64}$/u;

/**
 * Emits the envelope text (M5-E3): `envelopeVersion`, `lastOpenPageId`, `document` in that order,
 * two-space indentation and a final newline. It validates nothing, as `serializeDocument`.
 */
export function serializeEnvelope(envelope: PersistenceEnvelope): string {
  const ordered = {
    envelopeVersion: ENVELOPE_VERSION,
    lastOpenPageId: envelope.lastOpenPageId,
    document: orderedDocument(envelope.document),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/**
 * Parses envelope text (M5-E4) in the order of section 2.1 and returns the first failure; no
 * partial envelope is ever returned. A v1 to v7 document inside is migrated to v8.
 */
export function parseEnvelope(text: string): EnvelopeResult {
  // (1) JSON.
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, code: 'envelope.malformed-json', path: '' };
  }
  // (2) A plain object.
  if (!isPlainObject(value)) return { ok: false, code: 'envelope.invalid-field', path: '' };
  // (3) The envelope version: missing or not exactly 1. Then V121-F3: a newer document, before
  // anything else of it or of the envelope is judged.
  const later = newerEnvelope(value);
  if (later !== null) return later;
  if (value.envelopeVersion !== ENVELOPE_VERSION) {
    return { ok: false, code: 'envelope.unsupported-version', path: '/envelopeVersion' };
  }
  // (4) and (5) The scan, the three keys and the page ID.
  const fault = checkFields(text, value, KEYS);
  if (fault !== null) return fault;
  return finishEnvelope(value.document, value.lastOpenPageId as string);
}

/**
 * Steps (4) and (5) of section 2.1 for an envelope value with the given keys, or null: the scan,
 * exactly the keys, a missing one before an unknown one, then `lastOpenPageId`.
 */
function checkFields(
  text: string,
  value: Record<string, unknown>,
  keys: readonly string[],
): EnvelopeFailure | null {
  // The scan goes one level deeper than a document alone, so a document accepted alone is
  // accepted inside an envelope.
  const finding = scanJson(text, { maxDepth: MAX_DEPTH + 1 });
  if (finding !== null) {
    const path = pointer(finding.path);
    if (finding.path.length >= 2 && finding.path[0] === 'document') {
      const nodeKey =
        finding.kind === 'duplicate-key' &&
        finding.path.length === 3 &&
        finding.path[1] === 'nodes';
      return {
        ok: false,
        code: nodeKey ? 'document.duplicate-id' : 'document.invalid-field',
        path,
      };
    }
    return { ok: false, code: 'envelope.invalid-field', path };
  }
  for (const key of keys) {
    if (!Object.hasOwn(value, key))
      return { ok: false, code: 'envelope.invalid-field', path: pointer([key]) };
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      return { ok: false, code: 'envelope.invalid-field', path: pointer([key]) };
    }
  }
  if (!isValidId(value.lastOpenPageId)) {
    return { ok: false, code: 'envelope.invalid-field', path: '/lastOpenPageId' };
  }
  return null;
}

/** Steps (6) and (7) of section 2.1: the document, then the page. */
function finishEnvelope(document: unknown, lastOpenPageId: string): EnvelopeResult {
  // (6) The document, v1 to v8, with its path under `/document`.
  const result = validateAnyDocument(document);
  if (!result.ok) return { ok: false, code: result.code, path: `/document${result.path}` };
  // (7) The page.
  if (!result.document.pages.some((page) => page.id === lastOpenPageId)) {
    return { ok: false, code: 'envelope.unknown-page', path: '/lastOpenPageId' };
  }
  return { ok: true, envelope: { document: result.document, lastOpenPageId } };
}

/**
 * V179-M2: the split form of the envelope of a document with images: the text of S2, and the
 * document's own `images`. It reads no asset's `data` and validates nothing; a document without
 * images has no split form and throws.
 */
export function serializeSplitEnvelope(envelope: PersistenceEnvelope): SplitEnvelope {
  const { images, ...document } = envelope.document;
  const keys = Object.keys(images ?? {}).sort();
  if (images === undefined || keys.length === 0) {
    throw new Error('a document without images has no split form');
  }
  // The image table counts for the format revision, though it is not in the text.
  const revision = requiredRevision(envelope.document);
  const ordered = {
    envelopeVersion: SPLIT_ENVELOPE_VERSION,
    lastOpenPageId: envelope.lastOpenPageId,
    images: keys,
    document: orderedDocument(document, REVISION_RULES, revision),
  };
  return { text: `${JSON.stringify(ordered, null, 2)}\n`, images };
}

/** V179-M3: whether `text` is in the split form, by its first characters alone. */
export function isSplitEnvelopeText(text: string): boolean {
  return text.startsWith(SPLIT_HEAD);
}

/** V179-M3: opens a split text, or answers its first failure, in the order of M3. */
export function openSplitEnvelope(text: string): OpenedSplitEnvelope | EnvelopeFailure {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, code: 'envelope.malformed-json', path: '' };
  }
  if (!isPlainObject(value)) return { ok: false, code: 'envelope.invalid-field', path: '' };
  const later = newerEnvelope(value, SPLIT_ENVELOPE_VERSION);
  if (later !== null) return later;
  if (value.envelopeVersion !== SPLIT_ENVELOPE_VERSION) {
    return { ok: false, code: 'envelope.unsupported-version', path: '/envelopeVersion' };
  }
  const fault = checkFields(text, value, SPLIT_KEYS) ?? checkImageList(value.images);
  if (fault !== null) return fault;
  const { document } = value;
  if (!isPlainObject(document)) {
    return { ok: false, code: 'document.invalid-field', path: '/document' };
  }
  if (Object.hasOwn(document, 'images')) {
    return { ok: false, code: 'envelope.invalid-field', path: '/document/images' };
  }
  const images = value.images as string[];
  const lastOpenPageId = value.lastOpenPageId as string;
  return {
    ok: true,
    images,
    finish: (values) => {
      if (values.length !== images.length) throw new Error('one value for each listed image');
      const missing = values.findIndex((image) => image === undefined);
      if (missing !== -1) {
        return { ok: false, code: 'envelope.missing-image', path: `/images/${missing}` };
      }
      const table = Object.fromEntries(images.map((key, index) => [key, values[index]]));
      return finishEnvelope({ ...document, images: table }, lastOpenPageId);
    },
  };
}

/** V179-S2: one or more image keys in ascending code unit order, each once. */
function checkImageList(list: unknown): EnvelopeFailure | null {
  const invalid = (path: string): EnvelopeFailure => ({
    ok: false,
    code: 'envelope.invalid-field',
    path,
  });
  if (!Array.isArray(list) || list.length === 0) return invalid('/images');
  const wrong = list.findIndex(
    (key: unknown, index) =>
      typeof key !== 'string' || !IMAGE_KEY.test(key) || (index > 0 && !(list[index - 1] < key)),
  );
  return wrong === -1 ? null : invalid(`/images/${wrong}`);
}

type Newer = Readonly<{
  ok: false;
  code: 'envelope.newer-version' | 'document.newer-version';
  path: string;
}>;

/**
 * The newer-version answer of an envelope value to a reader of envelope version `own`, or null; it
 * judges nothing else.
 */
function newerEnvelope(value: Record<string, unknown>, own = ENVELOPE_VERSION): Newer | null {
  const version = value.envelopeVersion;
  if (Number.isInteger(version) && (version as number) > own) {
    return { ok: false, code: 'envelope.newer-version', path: '/envelopeVersion' };
  }
  if (version !== own) return null;
  const document = newerDocument(value.document);
  return document === null
    ? null
    : { ok: false, code: 'document.newer-version', path: `/document${document.path}` };
}

/**
 * V121-F3: whether an envelope text was saved by a newer version, as the code and path
 * `parseEnvelope` answers for it, or null. Nothing else about the text is checked, so null says
 * only that it is not newer (V121-F5 asks this about an entry it is about to refuse).
 */
export function newerFormat(text: string): Newer | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return isPlainObject(value) ? newerEnvelope(value) : null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function pointer(path: readonly (string | number)[]): string {
  return path
    .map((part) => `/${String(part).replaceAll('~', '~0').replaceAll('/', '~1')}`)
    .join('');
}
