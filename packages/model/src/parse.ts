import { FORMAT_REVISION } from './format-revision.js';
import { isOverridePath, isOverridePathForm } from './override-path.js';
import { cyclicReference, storedReferences } from './symbol-cycle.js';
import { isCornerSmoothing } from './corners.js';
import { MAX_DEPTH, scanJson } from './json-scan.js';
import { IMAGE_ADJUST_KEYS } from './image-adjust.js';
import { LIMIT_KEYS } from './layout-limits.js';
import {
  BINDING_KEYS,
  MAX_LAYOUT_SPACING,
  MAX_COLOR_STYLES,
  MAX_TABLE_NAME_LENGTH,
  MAX_VARIABLE_MODES,
  MAX_VARIABLES,
  bindingHolds,
  isModeHolder,
  bindingKeyAllowed,
  bindingTarget,
  isVariableAlias,
  variableFailure,
  variableOutcomes,
  type BindingTables,
  MAX_EFFECT_STYLES,
  MAX_GRID_STYLES,
  MAX_TEXT_STYLES,
  variableModes,
} from './bindings.js';
import {
  followsTextStyle,
  isLetterSpacing,
  isTextCase,
  isTextLink,
  isTextWeight,
  LETTER_SPACING,
  LINE_HEIGHT_PX_RANGE,
  MAX_PARAGRAPH_SPACING,
  MAX_TEXT_LINES,
  ownRunFields,
  paragraphCount,
  paragraphsField,
  sameTextStyle,
  TEXT_FLAGS,
  textTraitsOf,
  OPTIONAL_TYPOGRAPHY_KEYS,
  TYPOGRAPHY_KEYS,
} from './text-style.js';
import { ARROWS, OLDER_ARROWS } from './arrows.js';
import { STROKE_SIDES } from './stroke-sides.js';
import type {
  BooleanNodeV6,
  BooleanOp,
  CornerRadii,
  AutoLayout,
  AxisSizing,
  LayoutFields,
  LayoutLimits,
  BindingKey,
  BindingRef,
  Bindings,
  BlendMode,
  ImageAsset,
  ImageMimeType,
  Color,
  ColorStyle,
  NamedTextStyle,
  Typography,
  ContainerBlendMode,
  Variable,
  VariableAlias,
  VariableSet,
  Constraint,
  Constraints,
  DocumentV1,
  DocumentV2,
  DocumentV3,
  DocumentV4,
  DocumentV5,
  DocumentV6,
  DocumentV7,
  DocumentV8,
  BandLayoutGrid,
  Effect,
  EffectStyle,
  GridStyle,
  ExportSetting,
  Fill,
  Guide,
  LayoutGrid,
  NodeV6,
  NodeV8,
  PageGrid,
  PageV8,
  ShapeRecipe,
  Dash,
  FillRule,
  Frame,
  Gradient,
  GradientStop,
  JsonValue,
  NodeV1,
  Paint,
  FillPaint,
  ContentFlip,
  ImageAdjust,
  ImageCrop,
  ImagePaint,
  ImageScaleMode,
  PageV1,
  PathData,
  PathNodeV8,
  PathStroke,
  PathVerb,
  RectStroke,
  Stroke,
  StrokeCap,
  StrokeJoin,
  StrokeSides,
  SectionNodeV6,
  SymbolSetNodeV6,
  ComponentProperty,
  NodeOverride,
  OverrideTypography,
  TextNode,
  TextListKind,
  TextListLevel,
  TextParagraph,
  PropertyRefs,
  PropertyValue,
  TextOverride,
  TextRun,
} from './types.js';

/**
 * Section 3.3 codes, then the schema v2 and v3 codes. `unknown-custom-type` and
 * `invalid-custom-data` are checked by `editor-core` on load, never by the model.
 */
export const DOCUMENT_ERROR_CODES = [
  'document.malformed-json',
  'document.unsupported-version',
  'document.invalid-field',
  'document.duplicate-id',
  'document.dangling-reference',
  'document.unknown-custom-type',
  'document.invalid-custom-data',
  // Schema v2 (MVP M1 contract, section 2).
  'document.cyclic-parent',
  'document.invalid-mask-source',
  // Schema v3 (MVP M7 contract, section 2).
  'document.invalid-symbol',
  // Schema v8 (V-37 contract, section 2).
  'document.invalid-variant',
  // V-121 contract, F3: a schema version or format revision above this build's.
  'document.newer-version',
  // V-122 contract, S2: a component that contains itself through its instances.
  'document.symbol-cycle',
] as const;

export type DocumentErrorCode = (typeof DOCUMENT_ERROR_CODES)[number];

/** The codes the model itself returns. */
export type ModelErrorCode = Exclude<
  DocumentErrorCode,
  'document.unknown-custom-type' | 'document.invalid-custom-data'
>;

/** `path` is a JSON Pointer (RFC 6901) to the offending field; `''` is the whole document. */
export type ModelFailure = Readonly<{ ok: false; code: ModelErrorCode; path: string }>;

/** The latest schema version, 8, which every validated document has (docs/plans/viz-schema-v8.md). */
export type ParseResult = Readonly<{ ok: true; document: DocumentV8 }> | ModelFailure;

/** The result of `migrateV5toV6`, the fifth step of the migration chain. */
export type ParseResultV6 = Readonly<{ ok: true; document: DocumentV6 }> | ModelFailure;
/** A migration step's v7 result. */
export type ParseResultV7 = Readonly<{ ok: true; document: DocumentV7 }> | ModelFailure;

/** The result of `migrateV1toV2`, the first step of the migration chain. */
export type ParseResultV2 = Readonly<{ ok: true; document: DocumentV2 }> | ModelFailure;

/** The result of `migrateV2toV3`, the second step of the migration chain. */
export type ParseResultV3 = Readonly<{ ok: true; document: DocumentV3 }> | ModelFailure;

/** The result of `migrateV3toV4`, the third step of the migration chain. */
export type ParseResultV4 = Readonly<{ ok: true; document: DocumentV4 }> | ModelFailure;

/** The result of `migrateV4toV5`, the fourth step of the migration chain. */
export type ParseResultV5 = Readonly<{ ok: true; document: DocumentV5 }> | ModelFailure;

/** The result of `validateFragmentTree`: a node map, never a document. */
export type FragmentTreeResult =
  | Readonly<{
      ok: true;
      nodes: Readonly<Record<string, NodeV8>>;
      /** V32-M4: the holder's `images`, normalized, when it carried any. */
      images?: Readonly<Record<string, ImageAsset>>;
    }>
  | ModelFailure;

export type NodeResult =
  | Readonly<{ ok: true; node: NodeV8 }>
  | Readonly<{ ok: false; code: 'document.invalid-field'; path: string }>;

/** Deepest container nesting of the node tree (ancestors that are containers). */
export const MAX_TREE_DEPTH = 256;

/** The most UTF-16 units of one text node's runs together (M6a-S4). */
export const MAX_TEXT_LENGTH = 16_384;

/** The greatest size of a text run, in page units (M6a-S2). */
export const MAX_TEXT_SIZE = 4096;

/** The most stops of one gradient (M4-S2); mirrors the contracts `SCENE_MAX_GRADIENT_STOPS`. */
export const MAX_GRADIENT_STOPS = 16;

/** The most entries of one dash pattern (M4-S4); mirrors the contracts `SCENE_MAX_DASH_ENTRIES`. */
export const MAX_DASH_ENTRIES = 16;

/** The most effects of one node (E41-S3), at most one of them a layer blur. */
export const MAX_EFFECTS = 8;
/** V35-S3: the most fills a node holds. */
export const MAX_FILLS = 16;
/** V86-S1: the most strokes of one node, `stroke` included. */
export const MAX_STROKES = 16;
/** V165-S1: the most export settings of one node. */
export const MAX_EXPORT_SETTINGS = 16;

/** V32-M1: the largest side of an image asset, in pixels. */
export const MAX_IMAGE_SIDE = 32768;
/** V32-M1: the most pixels of one image asset. */
export const MAX_IMAGE_PIXELS = 2 ** 26;
/** V32-M2: the most decoded bytes of one image asset. */
export const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
/** V32-M2: the most decoded bytes of a document's whole image table. */
export const MAX_IMAGE_TABLE_BYTES = 256 * 1024 * 1024;

/** The largest effect radius, and the largest shadow offset magnitude (E41-S3). */
export const MAX_EFFECT_RADIUS = 1000;
export const MAX_EFFECT_OFFSET = 10_000;
/** The largest magnitude of a shadow's spread (V109-S1). */
export const MAX_EFFECT_SPREAD = 1000;

/** The most guides of one page, and the largest guide value magnitude (V38-S1). */
export const MAX_GUIDES = 1000;
export const MAX_GUIDE_VALUE = 1e7;

/** V41-S1: the background of a page without `background`, the renderer's former clear colour. */
export const DEFAULT_PAGE_BACKGROUND: Color = Object.freeze({ r: 0, g: 0, b: 0, a: 1 });

/** V41-S2: the canvas grid of a page without `grid`. */
export const DEFAULT_PAGE_GRID: PageGrid = Object.freeze({
  size: 10,
  color: Object.freeze({ r: 0.5, g: 0.5, b: 0.5, a: 0.35 }),
});

/** The most layout grids of one frame or symbol (V38-S2), and their number bounds. */
export const MAX_LAYOUT_GRIDS = 16;
export const MAX_GRID_SIZE = 1e4;
export const MAX_GRID_COUNT = 1000;
export const MAX_GRID_VALUE = 1e7;

/**
 * IDs are opaque non-empty strings, unique across the document's pages and nodes, without
 * U+0000, which synthetic scene IDs use (M1-S4).
 */
export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !value.includes('\u0000');
}

/**
 * Parses JSON text of schema version 1 to 8 into a validated v8 document (M1 contract, section
 * 2.1; M7 contract, section 2.1; M6a contract, sections 2.1 and 9; M4 contract, section 2.1; E41
 * contract, section 3); older versions are migrated by `migrateV1toV2` to `migrateV7toV8`. No
 * partial document is ever returned.
 */
export function parseDocument(text: string): ParseResult {
  return parseDocumentAt(text, FORMAT_REVISION);
}

/** `parseDocument` by a reader of `formatRevision` (V121-F4's tests); not exported from the package. */
export function parseDocumentAt(text: string, formatRevision: number): ParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, code: 'document.malformed-json', path: '' };
  }
  const version = checkVersion(value, ANY_VERSION, formatRevision);
  if (!version.ok) return version;
  // JSON.parse keeps the last of two equal keys, which would silently drop an entity. The scan
  // also bounds nesting, so validation never recurses deeper than MAX_DEPTH.
  const finding = scanJson(text);
  if (finding !== null) {
    const nodeKey =
      finding.kind === 'duplicate-key' && finding.path.length === 2 && finding.path[0] === 'nodes';
    return {
      ok: false,
      code: nodeKey ? 'document.duplicate-id' : 'document.invalid-field',
      path: pointer(finding.path),
    };
  }
  return validateAnyDocumentAt(value, formatRevision);
}

/**
 * Validates an in-memory v8 document value and returns a normalized copy: negative zero becomes
 * 0, rotations are normalized, text override keys are in code unit order and nothing is shared
 * with the input. A v1 to v7 value is `document.unsupported-version`; `validateAnyDocument`
 * accepts every version.
 */
export function validateDocument(value: unknown): ParseResult {
  const version = checkVersion(value, [8], FORMAT_REVISION);
  if (!version.ok) return version;
  return guarded(() => readDocumentV8(version.record, V8));
}

/**
 * Validates an in-memory v1 to v8 value and returns a normalized v8 copy (older versions are
 * migrated).
 */
export function validateAnyDocument(value: unknown): ParseResult {
  return validateAnyDocumentAt(value, FORMAT_REVISION);
}

/** `validateAnyDocument` by a reader of `formatRevision`; not exported from the package. */
export function validateAnyDocumentAt(value: unknown, formatRevision: number): ParseResult {
  const version = checkVersion(value, ANY_VERSION, formatRevision);
  if (!version.ok) return version;
  const { record } = version;
  if (record.schemaVersion === 1) {
    let v1: DocumentV1;
    try {
      v1 = readDocumentV1(record);
    } catch (error) {
      if (error instanceof Failure) {
        return { ok: false, code: error.code, path: pointer(error.path) };
      }
      throw error;
    }
    const v2 = migrateV1toV2(v1);
    if (!v2.ok) return v2;
    const v3 = migrateV2toV3(v2.document);
    if (!v3.ok) return v3;
    const v4 = migrateV3toV4(v3.document);
    if (!v4.ok) return v4;
    const v5 = migrateV4toV5(v4.document);
    if (!v5.ok) return v5;
    const v6 = migrateV5toV6(v5.document);
    if (!v6.ok) return v6;
    const v7 = migrateV6toV7(v6.document);
    return v7.ok ? migrateV7toV8(v7.document) : v7;
  }
  // A v2 to v7 value is read once with its version's node types; the v8 result differs only in
  // its version, the empty `textOverrides` of every instance below v5 (`migrateV4toV5`), the
  // v6 strokes (`migrateV5toV6`) and the empty `effects` of every node (`migrateV6toV7`).
  const schema =
    record.schemaVersion === 2
      ? V2_TO_V7
      : record.schemaVersion === 3
        ? V3_TO_V7
        : record.schemaVersion === 4
          ? V4_TO_V7
          : record.schemaVersion === 5
            ? V5_TO_V7
            : record.schemaVersion === 6
              ? V6_TO_V7
              : record.schemaVersion === 7
                ? V7_TO_V8
                : V8;
  return guarded(() => readDocumentV8(record, schema));
}

/**
 * The model's tree rules for a clipboard fragment (M7 contract, section 6), on a holder document
 * value of the latest schema version, 8, whose pages hold the fragment
 * roots: `{ schemaVersion: 8, id, pages: [{ id, name, children: roots }], nodes }`, exactly the
 * four keys of a document, with `id` and the page ID not keys of `nodes` and each root's `parent`
 * the page ID (the caller rewrites the fragment's `""`). It runs every rule of `validateDocument`
 * except two, which the fragment rules and the paste resolve instead: M7-S2 (each instance names
 * a `symbol` of the same document, and with it the M7-T3 rule that each text override key names a
 * text node of the instance's source) and M7-S5 (the tree depth through an expansion). The
 * cycle rule (V122-S2) within the holder, the nesting of symbols and the base tree depth still run. Returns the normalized node map, never a document;
 * no document entry point skips these rules.
 */
export function validateFragmentTree(
  value: unknown,
  /**
   * V32-M4: an `images` table a previous `validateFragmentTree` returned, used as the holder's
   * table without validating it again. Any other object is validated like a holder's `images`.
   */
  checked?: Readonly<Record<string, ImageAsset>>,
): FragmentTreeResult {
  // V121-F3: a fragment keeps its codes, and `formatRevision` is an unknown key of its holder.
  const version = checkVersion(value, [8], null);
  if (!version.ok) return version;
  try {
    const holder = version.record;
    const tree = readTree(holder, V8, false);
    // V32-M4: image paints name entries of the fragment's own `images`.
    const images =
      checked !== undefined
        ? VALIDATED_TABLES.has(checked)
          ? checked
          : readImages(checked, ['images'])
        : Object.hasOwn(holder, 'images')
          ? readImages(holder.images, ['images'])
          : undefined;
    checkImageKeys(tree.nodes, images);
    return { ok: true, nodes: tree.nodes, ...(images === undefined ? {} : { images }) };
  } catch (error) {
    if (error instanceof Failure) return { ok: false, code: error.code, path: pointer(error.path) };
    throw error;
  }
}

/**
 * A paint by the model's rules (M4-S1, S2), normalized, or null (V-39: a style's paint and a
 * colour variable's value, which commands check before they write them).
 */
export function validatePaint(value: unknown): Paint | null {
  try {
    return readPaint(value, []);
  } catch (error) {
    if (error instanceof Failure) return null;
    throw error;
  }
}

/** Options of `validateNode`. */
export type ValidateNodeOptions = Readonly<{
  /**
   * The node comes from an input below v6 (an older clipboard fragment), already given the v8
   * fields: a container or instance opacity other than 1 fails at `/opacity`, in the field order
   * of an older document (M4 contract, M4-M2 and section 7).
   */
  olderInput?: boolean;
}>;

/**
 * Validates one v8 node with the field rules of `validateDocument`, so commands reject the values
 * a load would reject. `path` is relative to the node; references (M7-S2 and the M7-T3 override
 * keys among them) are not checked here.
 */
export function validateNode(value: unknown, options: ValidateNodeOptions = {}): NodeResult {
  const schema = options.olderInput === true ? V8_OLDER_OPACITY : V8;
  try {
    const id = isPlainObject(value) ? value.id : undefined;
    return { ok: true, node: readNode(typeof id === 'string' ? id : '', value, [], schema) };
  } catch (error) {
    if (error instanceof Failure) {
      return { ok: false, code: 'document.invalid-field', path: pointer(error.path) };
    }
    throw error;
  }
}

type Path = readonly (string | number)[];

class Failure extends Error {
  constructor(
    readonly code: ModelErrorCode,
    readonly path: Path,
  ) {
    super(`${code} at ${pointer(path)}`);
  }
}

function invalid(path: Path): never {
  throw new Failure('document.invalid-field', path);
}

function pointer(path: Path): string {
  return path
    .map((part) => `/${String(part).replaceAll('~', '~0').replaceAll('/', '~1')}`)
    .join('');
}

const ANY_VERSION: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8];
const LATEST_VERSION = 8;

const newer = (path: string): ModelFailure => ({ ok: false, code: 'document.newer-version', path });

/**
 * V121-F3: the newer-version answer of a document value, or null. It judges nothing else, so a
 * value that is not a document, or is an older or a damaged one, is null.
 */
export function newerDocument(
  value: unknown,
  formatRevision = FORMAT_REVISION,
): ModelFailure | null {
  if (!isPlainObject(value)) return null;
  const { schemaVersion, formatRevision: needed } = value;
  if (Number.isInteger(schemaVersion) && (schemaVersion as number) > LATEST_VERSION) {
    return newer('/schemaVersion');
  }
  return schemaVersion === LATEST_VERSION &&
    Number.isInteger(needed) &&
    (needed as number) > formatRevision
    ? newer('/formatRevision')
    : null;
}

/**
 * The checks that come before every other (V121-F3): a plain object, `schemaVersion`, then
 * `formatRevision`, which is dropped from the record the readers get. With `formatRevision`
 * null (a clipboard fragment) a version above the latest is unsupported, as any other, and the
 * key stays for the reader to refuse.
 */
function checkVersion(
  value: unknown,
  versions: readonly number[],
  formatRevision: number | null,
): ModelFailure | Readonly<{ ok: true; record: Record<string, unknown> }> {
  if (!isPlainObject(value)) return { ok: false, code: 'document.invalid-field', path: '' };
  if (formatRevision !== null) {
    const later = newerDocument(value, formatRevision);
    if (later !== null) return later;
  }
  if (!versions.includes(value.schemaVersion as number)) {
    return { ok: false, code: 'document.unsupported-version', path: '/schemaVersion' };
  }
  if (formatRevision === null || !Object.hasOwn(value, 'formatRevision')) {
    return { ok: true, record: value };
  }
  const { formatRevision: needed, ...record } = value;
  if (
    value.schemaVersion !== LATEST_VERSION ||
    !Number.isInteger(needed) ||
    (needed as number) < 1
  ) {
    return { ok: false, code: 'document.invalid-field', path: '/formatRevision' };
  }
  return { ok: true, record };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Requires exactly `keys`, reporting a missing key before an unknown one. */
function readRecord(value: unknown, keys: readonly string[], path: Path): Record<string, unknown> {
  if (!isPlainObject(value)) invalid(path);
  for (const key of keys) if (!Object.hasOwn(value, key)) invalid([...path, key]);
  for (const key of Object.keys(value)) if (!keys.includes(key)) invalid([...path, key]);
  return value;
}

function readNumber(value: unknown, path: Path, min = -Infinity, max = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    invalid(path);
  }
  return value === 0 ? 0 : value;
}

function readString(value: unknown, path: Path): string {
  if (typeof value !== 'string') invalid(path);
  return value;
}

/** A v1 ID: any non-empty string. U+0000 is rejected by the v2 rules after migration. */
function isValidIdV1(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function readId(value: unknown, path: Path): string {
  if (!isValidIdV1(value)) invalid(path);
  return value;
}

function readBoolean(value: unknown, path: Path): boolean {
  if (typeof value !== 'boolean') invalid(path);
  return value;
}

function readEnum<T extends string>(value: unknown, options: readonly T[], path: Path): T {
  if (!options.includes(value as T)) invalid(path);
  return value as T;
}

/** Reads every index, holes included: a sparse array fails on its first hole. */
function readArray<T>(
  value: unknown,
  path: Path,
  read: (entry: unknown, path: Path, index: number) => T,
): T[] {
  if (!Array.isArray(value)) invalid(path);
  const items: T[] = [];
  for (let index = 0; index < value.length; index += 1) {
    items.push(read(value[index], [...path, index], index));
  }
  return items;
}

function readColor(value: unknown, path: Path): Color {
  const record = readRecord(value, ['r', 'g', 'b', 'a'], path);
  return {
    r: readNumber(record.r, [...path, 'r'], 0, 1),
    g: readNumber(record.g, [...path, 'g'], 0, 1),
    b: readNumber(record.b, [...path, 'b'], 0, 1),
    a: readNumber(record.a, [...path, 'a'], 0, 1),
  };
}

function readNullable<T>(value: unknown, path: Path, read: (value: unknown, path: Path) => T) {
  return value === null ? null : read(value, path);
}

function readFrame(value: unknown, path: Path): Frame {
  const record = readRecord(value, ['x', 'y', 'width', 'height'], path);
  return {
    x: readNumber(record.x, [...path, 'x']),
    y: readNumber(record.y, [...path, 'y']),
    width: readNumber(record.width, [...path, 'width'], 0),
    height: readNumber(record.height, [...path, 'height'], 0),
  };
}

function readRectStroke(value: unknown, path: Path): RectStroke {
  const record = readRecord(value, ['color', 'width'], path);
  return {
    color: readColor(record.color, [...path, 'color']),
    width: readNumber(record.width, [...path, 'width'], 0),
  };
}

const CAPS: readonly StrokeCap[] = ['butt', 'round', 'square'];
const JOINS: readonly StrokeJoin[] = ['miter', 'round', 'bevel'];

function readPathStroke(value: unknown, path: Path): PathStroke {
  const record = readRecord(value, ['color', 'width', 'cap', 'join', 'miterLimit'], path);
  return {
    color: readColor(record.color, [...path, 'color']),
    width: readNumber(record.width, [...path, 'width'], 0),
    cap: readEnum(record.cap, CAPS, [...path, 'cap']),
    join: readEnum(record.join, JOINS, [...path, 'join']),
    miterLimit: readNumber(record.miterLimit, [...path, 'miterLimit'], 1),
  };
}

const VERBS: readonly PathVerb[] = ['move', 'line', 'cubic', 'close'];
const VERB_POINTS: Readonly<Record<PathVerb, number>> = { move: 1, line: 1, cubic: 3, close: 0 };
const FILL_RULES: readonly FillRule[] = ['nonzero', 'evenodd'];

function readPathData(value: unknown, path: Path): PathData {
  const record = readRecord(value, ['verbs', 'points', 'fillRule'], path);
  const verbsPath = [...path, 'verbs'];
  // The renderer's path grammar: move opens a subpath, line and cubic need one, close ends one.
  let open = false;
  let pointCount = 0;
  const verbs = readArray(record.verbs, verbsPath, (entry, entryPath) => {
    const verb = readEnum(entry, VERBS, entryPath);
    if (verb !== 'move' && !open) invalid(entryPath);
    open = verb !== 'close';
    pointCount += VERB_POINTS[verb];
    return verb;
  });
  const pointsPath = [...path, 'points'];
  const points = readArray(record.points, pointsPath, (entry, entryPath) =>
    readNumber(entry, entryPath, 0, 1),
  );
  if (points.length !== pointCount * 2) invalid(pointsPath);
  return { verbs, points, fillRule: readEnum(record.fillRule, FILL_RULES, [...path, 'fillRule']) };
}

const SHAPE_KINDS: readonly ShapeRecipe['kind'][] = ['polygon', 'arc'];
/** The fewest and the most sides of a polygon (V131-S1). */
const MIN_SIDES = 3;
const MAX_SIDES = 60;

/**
 * V131-S1: `kind`, then `sides` or `start, sweep, ratio`, then the flips, which are only `true`. A
 * polygon may hold a `radius` above 0 after its `sides` (V170-P1).
 */
function readShapeRecipe(value: unknown, path: Path): ShapeRecipe {
  if (!isPlainObject(value)) invalid(path);
  const kind = readEnum(value.kind, SHAPE_KINDS, [...path, 'kind']);
  const isRounded = kind === 'polygon' && Object.hasOwn(value, 'radius');
  const own =
    kind === 'polygon' ? ['sides', ...(isRounded ? ['radius'] : [])] : ['start', 'sweep', 'ratio'];
  const flips = FLIP_KEYS.filter((key) => Object.hasOwn(value, key));
  const record = readRecord(value, ['kind', ...own, ...flips], path);
  const number = (key: string, min: number, max: number) =>
    readNumber(record[key], [...path, key], min, max) + 0;
  let shape: ShapeRecipe;
  if (kind === 'polygon') {
    const sides = number('sides', MIN_SIDES, MAX_SIDES);
    if (!Number.isInteger(sides)) invalid([...path, 'sides']);
    shape = { kind, sides };
    if (isRounded) {
      const radius = number('radius', 0, Infinity);
      if (radius === 0) invalid([...path, 'radius']);
      shape = { ...shape, radius };
    }
  } else {
    const start = number('start', 0, 360);
    if (start === 360) invalid([...path, 'start']);
    const sweep = number('sweep', 0, 360);
    if (sweep === 0) invalid([...path, 'sweep']);
    const ratio = number('ratio', 0, 1);
    if (ratio === 1) invalid([...path, 'ratio']);
    shape = { kind, start, sweep, ratio };
  }
  for (const key of flips) if (record[key] !== true) invalid([...path, key]);
  return { ...shape, ...Object.fromEntries(flips.map((key) => [key, true])) };
}

// Custom data sits below the document, nodes and node containers, so in-memory values get the
// same nesting bound as text (MAX_DEPTH); this also stops a cyclic value.
const MAX_DATA_DEPTH = MAX_DEPTH - 3;

function readJson(value: unknown, path: Path, depth = 1): JsonValue {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') return readNumber(value, path);
  if (depth > MAX_DATA_DEPTH) invalid(path);
  if (Array.isArray(value)) {
    return readArray(value, path, (entry, entryPath) => readJson(entry, entryPath, depth + 1));
  }
  if (!isPlainObject(value)) invalid(path);
  // fromEntries defines own properties, so a "__proto__" key stays data.
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, readJson(entry, [...path, key], depth + 1)]),
  );
}

const BASE_KEYS = ['id', 'name', 'parent', 'frame', 'opacity', 'visible', 'type'] as const;
const NODE_KEYS = {
  rectangle: [...BASE_KEYS, 'fill', 'stroke'],
  path: [...BASE_KEYS, 'path', 'fill', 'stroke'],
  custom: [...BASE_KEYS, 'customType', 'data', 'fill', 'stroke'],
} as const;
type NodeType = keyof typeof NODE_KEYS;

/** The v1 node reader, used only to migrate v1 input (M1 contract, section 2.1). */
function readNodeV1(key: string, value: unknown, path: Path): NodeV1 {
  if (!isPlainObject(value)) invalid(path);
  const type = readEnum(value.type, Object.keys(NODE_KEYS) as NodeType[], [...path, 'type']);
  const record = readRecord(value, NODE_KEYS[type], path);
  if (!isValidIdV1(key) || record.id !== key) invalid([...path, 'id']);
  const base = {
    id: key,
    name: readString(record.name, [...path, 'name']),
    parent: readId(record.parent, [...path, 'parent']),
    frame: readFrame(record.frame, [...path, 'frame']),
    opacity: readNumber(record.opacity, [...path, 'opacity'], 0, 1),
    visible: readBoolean(record.visible, [...path, 'visible']),
  };
  switch (type) {
    case 'rectangle':
      return {
        ...base,
        type,
        fill: readNullable(record.fill, [...path, 'fill'], readColor),
        stroke: readNullable(record.stroke, [...path, 'stroke'], readRectStroke),
      };
    case 'path':
      return {
        ...base,
        type,
        path: readPathData(record.path, [...path, 'path']),
        fill: readNullable(record.fill, [...path, 'fill'], readColor),
        stroke: readNullable(record.stroke, [...path, 'stroke'], readPathStroke),
      };
    case 'custom':
      return {
        ...base,
        type,
        customType: readId(record.customType, [...path, 'customType']),
        data: readJson(record.data, [...path, 'data']),
        fill: readNullable(record.fill, [...path, 'fill'], readColor),
        stroke: readNullable(record.stroke, [...path, 'stroke'], readPathStroke),
      };
  }
}

function readPageV1(value: unknown, path: Path): PageV1 {
  const record = readRecord(value, ['id', 'name', 'children'], path);
  const childrenPath = [...path, 'children'];
  return {
    id: readId(record.id, [...path, 'id']),
    name: readString(record.name, [...path, 'name']),
    children: readArray(record.children, childrenPath, readId),
  };
}

/** The v1 document reader: exactly one page, v1 nodes; input of `migrateV1toV2` only. */
function readDocumentV1(value: Record<string, unknown>): DocumentV1 {
  const record = readRecord(value, ['schemaVersion', 'id', 'pages', 'nodes'], []);
  const id = readId(record.id, ['id']);
  if (!Array.isArray(record.pages) || record.pages.length !== 1) invalid(['pages']);
  const page = readPageV1(record.pages[0], ['pages', 0]);
  if (!isPlainObject(record.nodes)) invalid(['nodes']);
  const entries = Object.entries(record.nodes).map(
    ([key, node]) => [key, readNodeV1(key, node, ['nodes', key])] as const,
  );
  const nodes: Record<string, NodeV1> = Object.fromEntries(entries);

  if (Object.hasOwn(nodes, page.id)) {
    throw new Failure('document.duplicate-id', ['nodes', page.id]);
  }
  // Every node sits in exactly one children list, the one its parent owns.
  const owner = new Map<string, string>();
  page.children.forEach((child, index) => {
    const childPath = ['pages', 0, 'children', index];
    if (!Object.hasOwn(nodes, child) || owner.has(child)) {
      throw new Failure('document.dangling-reference', childPath);
    }
    owner.set(child, page.id);
  });
  for (const [key, node] of entries) {
    if (node.parent !== page.id && !Object.hasOwn(nodes, node.parent)) {
      throw new Failure('document.dangling-reference', ['nodes', key, 'parent']);
    }
    if (owner.get(key) !== node.parent) {
      throw new Failure('document.dangling-reference', ['nodes', key, 'parent']);
    }
  }
  return { schemaVersion: 1, id, pages: [page], nodes };
}

// Schemas v2 to v6 (MVP M1 contract, section 2; M7 contract, section 2; M6a contract, sections 2
// and 9; M4 contract, section 2): the migrations and the v2 to v6 readers.

/**
 * Adds `rotation: 0`, start constraints on every node and zero corner radii on rectangles, and
 * changes nothing else; the result is validated with the v2 rules (U+0000 in an ID fails).
 */
export function migrateV1toV2(document: DocumentV1): ParseResultV2 {
  const nodes = Object.fromEntries(
    Object.entries(document.nodes).map(([key, node]) => {
      const migrated: Record<string, unknown> = {
        ...node,
        rotation: 0,
        constraints: { horizontal: 'start', vertical: 'start' },
      };
      if (node.type === 'rectangle') migrated.cornerRadii = [0, 0, 0, 0];
      return [key, migrated];
    }),
  );
  try {
    const tree = readTree(
      {
        schemaVersion: 2,
        id: document.id,
        pages: document.pages.map((page) => ({ ...page, children: [...page.children] })),
        nodes,
      },
      V2,
      true,
    );
    // Read with the v2 node types only, so every node is a v2 node.
    return { ok: true, document: { schemaVersion: 2, ...tree } as DocumentV2 };
  } catch (error) {
    if (error instanceof Failure) return { ok: false, code: error.code, path: pointer(error.path) };
    throw error;
  }
}

/**
 * Changes `schemaVersion` to 3 and nothing else, since no v2 node changes (M7 contract, section
 * 2.1, M7-Q12 (a)); the input is validated with the v2 rules, so it holds no v3 node type.
 */
export function migrateV2toV3(document: DocumentV2): ParseResultV3 {
  try {
    // Read with the v2 node types only, so every node is a v3 node without a text node.
    const tree = readTree({ ...document, schemaVersion: 3 }, V2, true);
    return { ok: true, document: { schemaVersion: 3, ...tree } as DocumentV3 };
  } catch (error) {
    if (error instanceof Failure) return { ok: false, code: error.code, path: pointer(error.path) };
    throw error;
  }
}

/**
 * Changes `schemaVersion` to 4 and nothing else, since no v3 node changes (M6a contract, section
 * 2.1); the input is validated with the v3 rules, so it holds no `text` node.
 */
export function migrateV3toV4(document: DocumentV3): ParseResultV4 {
  try {
    // Read with the v3 node types only, so every node is a v4 node without a text node.
    const tree = readTree({ ...document, schemaVersion: 4 }, V3, true);
    return { ok: true, document: { schemaVersion: 4, ...tree } as DocumentV4 };
  } catch (error) {
    if (error instanceof Failure) return { ok: false, code: error.code, path: pointer(error.path) };
    throw error;
  }
}

/**
 * Changes `schemaVersion` to 5 and adds `textOverrides: {}` to every instance, and nothing else
 * (M6a contract, section 9, M7-T3, M7-Q11 (a)); the input is validated with the v4 rules, so an
 * instance holding `textOverrides` fails at that key.
 */
export function migrateV4toV5(document: DocumentV4): ParseResultV5 {
  return guarded(() => ({
    schemaVersion: 5,
    // Read with the v4 node types and strokes, so every node is a v5 node.
    ...(readTree({ ...document, schemaVersion: 5 }, V4_TO_V5, true) as Tree<DocumentV5>),
  }));
}

/**
 * Changes `schemaVersion` to 6 and rewrites every stroke, and nothing else (M4 contract, section
 * 2.1, M4-M1): a `{ color, width }` stroke of a rectangle, ellipse, frame or symbol becomes
 * `{ color, width, cap: 'butt', join: 'round', miterLimit: 4, dash: null }`, and a line, path or
 * custom stroke gains `dash: null`. The input is validated with the v5 rules, so a v6 stroke or
 * a gradient in it fails at its first v6 key, and a container or instance opacity other than 1
 * still fails (M4-M2).
 */
export function migrateV5toV6(document: DocumentV5): ParseResultV6 {
  return guarded(() => ({
    schemaVersion: 6,
    ...(readTree({ ...document, schemaVersion: 6 }, V5_TO_V6, true) as unknown as Tree<DocumentV6>),
  }));
}

/**
 * Changes `schemaVersion` to 7 and adds `effects: []` to every node, and nothing else (E41
 * contract, E41-S1).
 */
export function migrateV6toV7(document: DocumentV6): ParseResultV7 {
  return guarded(() => ({
    schemaVersion: 7,
    ...(readTree(
      { ...document, schemaVersion: 7 },
      V6_TO_V7_ONLY,
      true,
    ) as unknown as Tree<DocumentV7>),
  }));
}

/**
 * Changes `schemaVersion` to 8, and nothing else while v8 has v7's shape (the gap-list items
 * V-31 to V-40 each add their fields and defaults here).
 */
export function migrateV7toV8(document: DocumentV7): ParseResult {
  return guarded(() => readDocumentV8({ ...document, schemaVersion: 8 }, V7_TO_V8));
}

/** Normalizes radians to (−π, π], negative zero to 0 (contract M1-S1). */
export function normalizeRotation(theta: number): number {
  let t = theta - 2 * Math.PI * Math.round(theta / (2 * Math.PI));
  if (t <= -Math.PI) t += 2 * Math.PI;
  if (t > Math.PI) t -= 2 * Math.PI;
  return t === 0 ? 0 : t;
}

function guarded<D>(read: () => D): Readonly<{ ok: true; document: D }> | ModelFailure {
  try {
    return { ok: true, document: read() };
  } catch (error) {
    if (error instanceof Failure) return { ok: false, code: error.code, path: pointer(error.path) };
    throw error;
  }
}

function readIdV2(value: unknown, path: Path): string {
  if (!isValidId(value)) invalid(path);
  return value;
}

const CONSTRAINTS: readonly Constraint[] = ['start', 'end', 'startEnd', 'center', 'scale'];

function readConstraints(value: unknown, path: Path): Constraints {
  const record = readRecord(value, ['horizontal', 'vertical'], path);
  return {
    horizontal: readEnum(record.horizontal, CONSTRAINTS, [...path, 'horizontal']),
    vertical: readEnum(record.vertical, CONSTRAINTS, [...path, 'vertical']),
  };
}

function readTuple4(value: unknown, path: Path, min: number, max: number) {
  if (!Array.isArray(value) || value.length !== 4) invalid(path);
  const items = readArray(value, path, (entry, entryPath) =>
    readNumber(entry, entryPath, min, max),
  );
  return [items[0]!, items[1]!, items[2]!, items[3]!] as const;
}

const BASE_KEYS_V2 = [
  'id',
  'name',
  'parent',
  'frame',
  'rotation',
  'constraints',
  'opacity',
  'visible',
  'type',
] as const;
const NODE_KEYS_V2 = {
  rectangle: [...BASE_KEYS_V2, 'cornerRadii', 'fill', 'stroke'],
  ellipse: [...BASE_KEYS_V2, 'fill', 'stroke'],
  line: [...BASE_KEYS_V2, 'points', 'stroke', 'startArrow', 'endArrow'],
  path: [...BASE_KEYS_V2, 'path', 'fill', 'stroke'],
  custom: [...BASE_KEYS_V2, 'customType', 'data', 'fill', 'stroke'],
  group: [...BASE_KEYS_V2, 'children'],
  maskGroup: [...BASE_KEYS_V2, 'children'],
  frame: [...BASE_KEYS_V2, 'children', 'fill', 'stroke'],
  // Schema v3 (M7 contract, section 2.1): a symbol's keys are a frame's, an instance's the base
  // keys followed by `symbol`.
  symbol: [...BASE_KEYS_V2, 'children', 'fill', 'stroke'],
  instance: [...BASE_KEYS_V2, 'symbol'],
  // Schema v4 (M6a contract, section 2).
  text: [...BASE_KEYS_V2, 'runs', 'sizing', 'align', 'letterSpacing', 'lineHeight'],
} as const;
type NodeTypeKey = keyof typeof NODE_KEYS_V8;
/** Schema v8 (V-37-S1): a set's keys are a frame's. */
const NODE_KEYS_V8 = {
  ...NODE_KEYS_V2,
  symbolSet: NODE_KEYS_V2.frame,
  // V129-S1.
  boolean: [...BASE_KEYS_V2, 'op', 'children', 'fill', 'stroke'],
  // V174-S1.
  section: NODE_KEYS_V2.frame,
} as const;
/** Schema v5 (M6a contract, section 9, M7-T3): `textOverrides` follows `symbol`. */
const INSTANCE_KEYS_V5 = [...NODE_KEYS_V2.instance, 'textOverrides'] as const;

/**
 * How one read treats its input: the node types of its schema version (a value with a type of a
 * later version fails at its `type`); the instance's `textOverrides` (M7-T3): `none` before v5
 * (the key is unknown and none is added), `added` when an older input is read into v5 or later
 * (the key is unknown and an empty one is added, as `migrateV4toV5` does), `read` from v5; and
 * the appearance fields (M4 contract, section 2): `none` before v6 (fills are colours, strokes the
 * v5 `RectStroke` and `PathStroke`), `added` when an older input is read into v6 (read as before
 * v6, then each stroke rewritten as `migrateV5toV6` does, M4-M1), `read` at v6 (paints and the
 * one `Stroke`, M4-S1 to S4).
 */
type Schema = Readonly<{
  types: readonly NodeTypeKey[];
  overrides: 'none' | 'added' | 'read';
  appearance: 'none' | 'added' | 'read';
  /**
   * The opacity of a container or instance: `one` below v6 (M1-S5, M7-S4, kept for older inputs
   * by M4-M2), `any` at v6 (M4-L1), where M4-S5's `[0, 1]` applies as to every node.
   */
  containerOpacity: 'one' | 'any';
  /**
   * The node's `effects` (E41 contract, section 3): `none` before v7 (the key is unknown and none
   * is added), `added` when an older input is read into v7 (`[]`, as `migrateV6toV7` does),
   * `read` at v7 (E41-S2, S3).
   */
  effects: 'none' | 'added' | 'read';
  /** The effect kinds `read` accepts: E41's at v7, V-36's too at v8 (V36-S2). */
  effectKinds: 'v7' | 'v8';
  /**
   * V-39 (V39-S1 to S6): `read` reads a node's optional `bindings` and a document's optional
   * `colorStyles`, `textStyles` (V-81), `effectStyles` (V-88), `gridStyles` (V-138) and `variables`; absent (every older
   * input) means none, which is their default.
   */
  tables?: 'read';
  /**
   * The node's `fills` and `blendMode` (V-35 contract, V35-S1): `none` before v8 (a node has
   * v6's `fill`), `added` when an older input is read into v8 (`fill` becomes `fills`, the default
   * `blendMode` is added, as `migrateV7toV8` does), `read` at v8 (V35-S2, S3, with the unreleased
   * v8's legacy `fill`).
   */
  fills: 'none' | 'added' | 'read';
  /**
   * The node's optional `locked` (V-31 contract, V31-S1): `read` at v8 only. Its default is no
   * key (unlocked), so `added` (an older input read into v8) and `none` both add nothing and a
   * `locked` key in an older input fails as unknown.
   */
  locked: 'none' | 'added' | 'read';
  /**
   * The optional page `guides` and frame or symbol `layoutGrids` (V-38 contract, V38-S1, S2):
   * read only at v8 (`V8`); every schema that reads an older input leaves it unset, so there the
   * keys are unknown and their default (absent, no guides or grids) is what the v8 result holds.
   */
  layout?: 'read';
  /**
   * A symbol's `variant` and an instance's `overrides` (V-37 contract, section 2), both optional:
   * `none` before v8 (the keys are unknown), `added` when an older input is read into v8 (nothing
   * is added, an absent field meaning none), `read` at v8 (V37-S2, S3).
   */
  variants: 'none' | 'added' | 'read';
  /**
   * V-34's optional `autoLayout` and `layoutSizing` (contract, section 2; viz-schema-v8.md): read
   * only at v8 (`V8`). Every schema that reads an older input leaves it unset, so there the keys
   * are unknown and their default (absent: no auto layout, fixed sizing) is what the v8 result
   * holds.
   */
  autoLayout?: 'read';
  /**
   * V-32 (V32-M1): the document's optional `images` table, read only at v8 (`V8`). Every other
   * schema leaves it unset, so there the key is unknown and an absent table stays absent in the v8 result.
   */
  images?: 'read';
  /**
   * V-49 and V-70 (V49-S3, V70-S6): the runs' optional weight and flags, and a text's
   * `verticalAlign` and `paragraphs`, read only at v8.
   */
  textStyles?: 'read';
  /** V-67 (V67-S2): the optional `flipX` and `flipY` of a text and an instance, read only at v8. */
  flips?: 'read';
  /** V-71 (V71-S2), V-167 (V167-S1): a stroke's optional `align` and `sides`, read only at v8. */
  strokeAlign?: 'read';
  /** V-122 (V122-S1): an instance inside a symbol, accepted only at v8. */
  nesting?: 'read';
  /** V-131 (V131-S1): a path's optional `shape`, read only at v8. */
  shapes?: 'read';
  /** V-165 (V165-S1): the optional `exportSettings` of any node, read only at v8. */
  exportSettings?: 'read';
  /** V-166 (V166-S1): the optional `aspectLock` of any node, read only at v8. */
  aspectLock?: 'read';
  /** V-168 (V168-S1, S2): the newer line ends, and a path's optional two, read only at v8. */
  arrows?: 'read';
}>;

const V4_TYPES = Object.keys(NODE_KEYS_V2) as (keyof typeof NODE_KEYS_V2)[];
const V3_TYPES = V4_TYPES.filter((type) => type !== 'text');
const V2_TYPES = V3_TYPES.filter((type) => type !== 'symbol' && type !== 'instance');
const OLDER = { containerOpacity: 'one' } as const;
const NO_EFFECTS = { effects: 'none', effectKinds: 'v7', fills: 'none', locked: 'none' } as const;
const ADD_EFFECTS = {
  effects: 'added',
  effectKinds: 'v7',
  fills: 'added',
  locked: 'added',
} as const;
const NO_VARIANTS = { variants: 'none' } as const;
const ADD_VARIANTS = { variants: 'added' } as const;
const V2: Schema = {
  types: V2_TYPES,
  overrides: 'none',
  appearance: 'none',
  ...OLDER,
  ...NO_EFFECTS,
  ...NO_VARIANTS,
};
const V3: Schema = { ...V2, types: V3_TYPES };
const V4_TO_V5: Schema = { ...V2, types: V4_TYPES, overrides: 'added' };
const V5_TO_V6: Schema = {
  types: V4_TYPES,
  overrides: 'read',
  appearance: 'added',
  ...OLDER,
  ...NO_EFFECTS,
  ...NO_VARIANTS,
};
const V2_TO_V7: Schema = {
  types: V2_TYPES,
  overrides: 'added',
  appearance: 'added',
  ...OLDER,
  ...ADD_EFFECTS,
  ...ADD_VARIANTS,
};
const V3_TO_V7: Schema = { ...V2_TO_V7, types: V3_TYPES };
const V4_TO_V7: Schema = { ...V2_TO_V7, types: V4_TYPES };
const V5_TO_V7: Schema = { ...V4_TO_V7, overrides: 'read' };
const V6_TO_V7: Schema = {
  types: V4_TYPES,
  overrides: 'read',
  appearance: 'read',
  containerOpacity: 'any',
  ...ADD_EFFECTS,
  ...ADD_VARIANTS,
};
/** `migrateV6toV7` only: a v7 result keeps v6's `fill`. */
const V6_TO_V7_ONLY: Schema = { ...V6_TO_V7, fills: 'none' };
/**
 * A v7 input read into v8 (V35-S1, V31-S1): v7's fields and effect kinds. V8 adds V-36's effect
 * kinds and the V-38 `layout` keys, which every schema that reads an older input leaves unset, so
 * their default (absent) is what that input gets. An item adding a v8 field adds its dimension to
 * every schema that reads into v8 (`V2_TO_V7` to `V6_TO_V7` too, which `validateAnyDocument` uses
 * for older inputs); see docs/plans/viz-schema-v8.md, Where a field addition goes.
 */
const V7: Schema = { ...V6_TO_V7, effects: 'read' };
const V7_TO_V8: Schema = { ...V7, fills: 'added', locked: 'added' };
const V8: Schema = {
  ...V7,
  types: [...V4_TYPES, 'symbolSet', 'boolean', 'section'],
  effectKinds: 'v8',
  fills: 'read',
  locked: 'read',
  layout: 'read',
  tables: 'read',
  variants: 'read',
  autoLayout: 'read',
  images: 'read',
  textStyles: 'read',
  flips: 'read',
  strokeAlign: 'read',
  nesting: 'read',
  shapes: 'read',
  exportSettings: 'read',
  aspectLock: 'read',
  arrows: 'read',
};
/** v8 nodes of an input below v6, already migrated: v8 fields, the older opacity rule. */
const V8_OLDER_OPACITY: Schema = { ...V8, ...OLDER };

const GRADIENT_KINDS: readonly Gradient['kind'][] = ['linear', 'radial', 'angular', 'diamond'];
const SPREADS: readonly Gradient['spread'][] = ['pad', 'reflect', 'repeat'];
const COLOR_KEYS = ['r', 'g', 'b', 'a'] as const;
const GRADIENT_KEYS = ['kind', 'transform', 'stops', 'spread'] as const;

/** Whether `value` is a plain object with exactly `keys`, in any order. */
function hasExactKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (!isPlainObject(value)) return false;
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

/**
 * M4-S1: exactly `r, g, b, a` is a colour, exactly `kind, transform, stops, spread` a gradient;
 * anything else fails at the paint's own path.
 */
function readPaint(value: unknown, path: Path): Paint {
  if (hasExactKeys(value, COLOR_KEYS)) return readColor(value, path);
  if (hasExactKeys(value, GRADIENT_KEYS)) return readGradient(value, path);
  invalid(path);
}

const IMAGE_PAINT_KEYS = ['kind', 'image', 'scaleMode', 'scale'] as const;
const FLIP_KEYS = ['flipX', 'flipY'] as const;

/** V67-S1: the flips that are `true`; an absent or `false` one normalizes to no key. */
function readFlip(record: Record<string, unknown>, path: Path): ContentFlip {
  const out: { flipX?: true; flipY?: true } = {};
  for (const key of FLIP_KEYS) {
    if (Object.hasOwn(record, key) && readBoolean(record[key], [...path, key])) out[key] = true;
  }
  return out;
}

const IMAGE_SCALE_MODES: readonly ImageScaleMode[] = ['fill', 'fit', 'stretch', 'tile'];
export const MIN_IMAGE_SCALE = 0.01;
export const MAX_IMAGE_SCALE = 100;
const CROP_KEYS = ['x', 'y', 'zoom'] as const;
const MAX_CROP_ZOOM = 100;

/** V83-S1, S2: the crop as a member, or nothing when it is absent or the default. */
function readCrop(record: Record<string, unknown>, path: Path): { crop?: ImageCrop } {
  if (!Object.hasOwn(record, 'crop')) return {};
  const at = [...path, 'crop'];
  const value = record.crop;
  if (!hasExactKeys(value, CROP_KEYS)) invalid(at);
  const x = readNumber(value.x, [...at, 'x'], 0, 1) + 0;
  const y = readNumber(value.y, [...at, 'y'], 0, 1) + 0;
  const zoom = readNumber(value.zoom, [...at, 'zoom'], 1, MAX_CROP_ZOOM);
  return x === 0.5 && y === 0.5 && zoom === 1 ? {} : { crop: { x, y, zoom } };
}

/** V134-S1: the values other than 0 as a member, or nothing without one. */
function readAdjust(record: Record<string, unknown>, path: Path): { adjust?: ImageAdjust } {
  if (!Object.hasOwn(record, 'adjust')) return {};
  const at = [...path, 'adjust'];
  const value = record.adjust;
  if (!isPlainObject(value)) invalid(at);
  const keys: readonly string[] = IMAGE_ADJUST_KEYS;
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined) invalid([...at, unknown]);
  const adjust: { -readonly [K in keyof ImageAdjust]: ImageAdjust[K] } = {};
  for (const key of IMAGE_ADJUST_KEYS) {
    if (!Object.hasOwn(value, key)) continue;
    const read = readNumber(value[key], [...at, key], -1, 1);
    if (read !== 0) adjust[key] = read;
  }
  return Object.keys(adjust).length === 0 ? {} : { adjust };
}

/**
 * V32-M3: a fill slot's paint, a `Paint` or an image paint (exactly `kind, image, scaleMode,
 * scale`, and the optional `flipX` and `flipY`, V67-S1, `crop`, V83-S1, and `adjust`, V134-S1).
 * Whether `image` names a table entry is checked with the document (V32-M4).
 */
function readFillPaint(value: unknown, path: Path): FillPaint {
  if (!isPlainObject(value) || value.kind !== 'image') return readPaint(value, path);
  // V67-S1, V83-S1, V134-S1: the optional keys; any other key set fails at the paint.
  const optional = [...FLIP_KEYS, 'crop', 'adjust'].filter((key) => Object.hasOwn(value, key));
  if (!hasExactKeys(value, [...IMAGE_PAINT_KEYS, ...optional])) invalid(path);
  if (typeof value.image !== 'string' || !IMAGE_KEY.test(value.image)) {
    invalid([...path, 'image']);
  }
  return {
    kind: 'image',
    image: value.image,
    scaleMode: readEnum(value.scaleMode, IMAGE_SCALE_MODES, [...path, 'scaleMode']),
    scale: readNumber(value.scale, [...path, 'scale'], MIN_IMAGE_SCALE, MAX_IMAGE_SCALE),
    ...readFlip(value, path),
    ...readCrop(value, path),
    ...readAdjust(value, path),
  };
}

/** V32-M3: whether a fill paint is an image paint. */
export function isImagePaint(paint: FillPaint): paint is ImagePaint {
  return 'kind' in paint && paint.kind === 'image';
}

/**
 * V32-M4: every image paint of `nodes` names an entry of `images` (absent means none), else
 * `document.invalid-field` at the paint's `image`.
 */
function checkImageKeys(nodes: DocumentV8['nodes'], images: DocumentV8['images']): void {
  for (const [key, node] of Object.entries(nodes)) {
    if (!('fills' in node)) continue;
    node.fills.forEach((fill, index) => {
      if (
        isImagePaint(fill.paint) &&
        !(images !== undefined && Object.hasOwn(images, fill.paint.image))
      ) {
        invalid(['nodes', key, 'fills', index, 'paint', 'image']);
      }
    });
  }
}

/**
 * M4-S2, mirroring E23-S2, in key order: `kind`; `transform` (six finite numbers, then the
 * binary64 determinant finite and non-zero and the binary64 inverse finite, at `transform`);
 * `stops` (1 to MAX_GRADIENT_STOPS entries at `stops`, then each `{ offset, color }` in order, an
 * offset in `[0, 1]` and not below the previous one); `spread`.
 */
function readGradient(record: Record<string, unknown>, path: Path): Gradient {
  const kind = readEnum(record.kind, GRADIENT_KINDS, [...path, 'kind']);
  const transformPath = [...path, 'transform'];
  if (!Array.isArray(record.transform) || record.transform.length !== 6) invalid(transformPath);
  const t = readArray(record.transform, transformPath, (entry, entryPath) =>
    readNumber(entry, entryPath),
  );
  const [a, b, c, d, e, f] = [t[0]!, t[1]!, t[2]!, t[3]!, t[4]!, t[5]!];
  const determinant = a * d - b * c;
  if (determinant === 0 || !Number.isFinite(determinant)) invalid(transformPath);
  const inverse = [
    d / determinant,
    -b / determinant,
    -c / determinant,
    a / determinant,
    (c * f - d * e) / determinant,
    (b * e - a * f) / determinant,
  ];
  if (!inverse.every(Number.isFinite)) invalid(transformPath);
  const stopsPath = [...path, 'stops'];
  if (
    !Array.isArray(record.stops) ||
    record.stops.length === 0 ||
    record.stops.length > MAX_GRADIENT_STOPS
  ) {
    invalid(stopsPath);
  }
  let previous = 0;
  const stops = readArray(record.stops, stopsPath, (entry, entryPath): GradientStop => {
    const stop = readRecord(entry, ['offset', 'color'], entryPath);
    const offset = readNumber(stop.offset, [...entryPath, 'offset'], previous, 1);
    previous = offset;
    return { offset, color: readColor(stop.color, [...entryPath, 'color']) };
  });
  const spread = readEnum(record.spread, SPREADS, [...path, 'spread']);
  return { kind, transform: [a, b, c, d, e, f], stops, spread };
}

/**
 * M4-S4, mirroring E24-S1: `pattern` holds 1 to MAX_DASH_ENTRIES entries (at `pattern`), each
 * finite and at least 0 (at its index), at least one above 0 and a finite binary64 period summed
 * left to right, doubled for an odd count (at `pattern`); `phase` finite.
 */
function readDash(value: unknown, path: Path): Dash {
  const record = readRecord(value, ['pattern', 'phase'], path);
  const patternPath = [...path, 'pattern'];
  if (
    !Array.isArray(record.pattern) ||
    record.pattern.length === 0 ||
    record.pattern.length > MAX_DASH_ENTRIES
  ) {
    invalid(patternPath);
  }
  const pattern = readArray(record.pattern, patternPath, (entry, entryPath) =>
    readNumber(entry, entryPath, 0),
  );
  let period = 0;
  for (const entry of pattern) period += entry;
  if (pattern.length % 2 === 1) for (const entry of pattern) period += entry;
  if (!pattern.some((entry) => entry > 0) || !Number.isFinite(period)) invalid(patternPath);
  return { pattern, phase: readNumber(record.phase, [...path, 'phase']) };
}

const STROKE_KEYS = ['color', 'width', 'cap', 'join', 'miterLimit', 'dash'] as const;
const STROKE_ALIGNS = ['center', 'inside', 'outside'] as const;

/** V167-S1: the own widths of a stroke's sides, in the order top, right, bottom, left. */
function readStrokeSides(value: unknown, path: Path): StrokeSides {
  if (!isPlainObject(value)) invalid(path);
  const known: readonly string[] = STROKE_SIDES;
  for (const key of Object.keys(value)) if (!known.includes(key)) invalid([...path, key]);
  const sides: { -readonly [K in keyof StrokeSides]: StrokeSides[K] } = {};
  for (const side of STROKE_SIDES) {
    if (Object.hasOwn(value, side)) sides[side] = readNumber(value[side], [...path, side], 0);
  }
  return sides;
}

/**
 * V71-S1, V167-S1: a v8 stroke, with the optional `align` and `sides` last; `'center'` and an
 * empty `sides` normalize to no key.
 */
function readStrokeV8(value: unknown, path: Path): Stroke {
  if (!isPlainObject(value)) return readStroke(value, path);
  const { align: written, sides: own, ...rest } = value;
  const stroke = readStroke(rest, path);
  const align = Object.hasOwn(value, 'align')
    ? readEnum(written, STROKE_ALIGNS, [...path, 'align'])
    : 'center';
  const sides = Object.hasOwn(value, 'sides') ? readStrokeSides(own, [...path, 'sides']) : {};
  return {
    ...stroke,
    ...(align === 'center' ? {} : { align }),
    ...(Object.keys(sides).length === 0 ? {} : { sides }),
  };
}

/** V86-S1, S2: the strokes above `stroke`, bottom first. */
function readMoreStrokes(value: unknown, path: Path): Stroke[] {
  if (!Array.isArray(value) || value.length >= MAX_STROKES) invalid(path);
  return readArray(value, path, readStrokeV8);
}

/** M4-S3: the one v6 stroke, in the key order `color, width, cap, join, miterLimit, dash`. */
function readStroke(value: unknown, path: Path): Stroke {
  const record = readRecord(value, STROKE_KEYS, path);
  return {
    color: readPaint(record.color, [...path, 'color']),
    width: readNumber(record.width, [...path, 'width'], 0),
    cap: readEnum(record.cap, CAPS, [...path, 'cap']),
    join: readEnum(record.join, JOINS, [...path, 'join']),
    miterLimit: readNumber(record.miterLimit, [...path, 'miterLimit'], 1),
    dash: readNullable(record.dash, [...path, 'dash'], readDash),
  };
}

type Readers = Readonly<{
  shape: (value: unknown, path: Path) => Stroke | RectStroke;
  path: (value: unknown, path: Path) => Stroke | PathStroke;
  fill: (value: unknown, path: Path) => Paint;
}>;

/** The fill and stroke readers at v6: paints and the one stroke (M4-S1 to S4). */
const READ_V6: Readers = { shape: readStroke, path: readStroke, fill: readPaint };
/** At v8: a stroke may hold `align` (V71-S2) and `sides` (V167-S1). */
const READ_V8: Readers = { ...READ_V6, shape: readStrokeV8, path: readStrokeV8 };
/** Before v6: colours and the v5 `RectStroke` and `PathStroke`. */
const READ_V5: Readers = { shape: readRectStroke, path: readPathStroke, fill: readColor };
/** The v5 readers, each stroke given the keys `migrateV5toV6` adds (M4-M1). */
const READ_V5_TO_V6: Readers = {
  shape: (value, path) => ({
    ...readRectStroke(value, path),
    cap: 'butt',
    join: 'round',
    miterLimit: 4,
    dash: null,
  }),
  path: (value, path) => ({ ...readPathStroke(value, path), dash: null }),
  fill: readColor,
};

/** The fill and stroke readers of one schema. */
function strokeReaders(schema: Schema): Readers {
  if (schema.strokeAlign === 'read') return READ_V8;
  if (schema.appearance === 'read') return READ_V6;
  return schema.appearance === 'none' ? READ_V5 : READ_V5_TO_V6;
}

function isContainerType(type: string): boolean {
  return (
    type === 'group' ||
    type === 'maskGroup' ||
    type === 'frame' ||
    type === 'symbol' ||
    type === 'symbolSet' ||
    type === 'section'
  );
}

/** The ranges of a text's or a text style's letter spacing and line height, in em. */
const LINE_HEIGHT = [0.1, 10] as const;
/** V129-S1. */
const BOOLEAN_OPS: readonly BooleanOp[] = ['union', 'subtract', 'intersect', 'exclude'];
const BOOLEAN_SOURCES: ReadonlySet<string> = new Set([
  'rectangle',
  'ellipse',
  'path',
  'custom',
  'boolean',
  'line',
  'group',
]);

/** V129-S1, V175-S1: whether a node of `type` can lie in a boolean, at any depth. */
export function isBooleanSource(type: string): boolean {
  return BOOLEAN_SOURCES.has(type);
}

const SIZINGS: readonly TextNode['sizing'][] = ['autoWidth', 'autoHeight', 'fixed'];
const ALIGNS: readonly TextNode['align'][] = ['left', 'center', 'right', 'justify'];

/** A C0 or C1 control (DEL, U+007F, is neither). */
function isControl(unit: number): boolean {
  return unit <= 0x1f || (unit >= 0x80 && unit <= 0x9f);
}

/** The index of the first lone surrogate of `text`, or -1. */
function loneSurrogate(text: string): number {
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) i += 1;
      else return i;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return i;
    }
  }
  return -1;
}

/**
 * Whether M6a-S1 rejects the UTF-16 code unit `unit` in run text on its own: a control other
 * than LF, a line or paragraph separator, or a bidi control. Surrogates are not judged here,
 * since only a lone one is rejected (`isValidRunText`).
 */
export function isRejectedRunTextUnit(unit: number): boolean {
  if (unit === 0x0a) return false;
  if (isControl(unit)) return true;
  if (unit === 0x2028 || unit === 0x2029) return true;
  if (unit === 0x200e || unit === 0x200f || unit === 0x061c) return true;
  return (unit >= 0x202a && unit <= 0x202e) || (unit >= 0x2066 && unit <= 0x2069);
}

/**
 * M6a-S1: LF is the only control; no line or paragraph separator, no bidi control and no lone
 * surrogate.
 */
export function isValidRunText(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    if (isRejectedRunTextUnit(text.charCodeAt(i))) return false;
  }
  return loneSurrogate(text) === -1;
}

/** M6a-S3: one family name of 1 to 128 UTF-16 units, without a control or a lone surrogate. */
function readFamily(value: unknown, path: Path): string {
  const family = readString(value, path);
  if (family.length === 0 || family.length > 128) invalid(path);
  for (let i = 0; i < family.length; i += 1) if (isControl(family.charCodeAt(i))) invalid(path);
  if (loneSurrogate(family) !== -1) invalid(path);
  return family;
}

/**
 * `styles`: whether the schema reads the optional keys of V-49, V-70, V-115 and V-161 (V49-S3) and
 * a gradient as the colour (V85-S1, S2); a default is dropped. `bold`, which `weight` replaced
 * before any release, still reads (V70-S2).
 */
function readRun(value: unknown, path: Path, styles: boolean): TextRun {
  const present =
    styles && isPlainObject(value)
      ? ['weight', 'bold', ...TEXT_FLAGS, 'case', 'link', 'letterSpacing'].filter((key) =>
          Object.hasOwn(value, key),
        )
      : [];
  const record = readRecord(value, ['text', 'family', 'size', 'color', ...present], path);
  const text = readString(record.text, [...path, 'text']);
  const family = readFamily(record.family, [...path, 'family']);
  const size = readNumber(record.size, [...path, 'size'], 0, MAX_TEXT_SIZE);
  if (size === 0) invalid([...path, 'size']);
  const gradient = styles && isPlainObject(record.color) && Object.hasOwn(record.color, 'kind');
  const color = (gradient ? readPaint : readColor)(record.color, [...path, 'color']);
  const traits: Record<string, unknown> = {};
  let own: Pick<TextRun, 'link' | 'letterSpacing'> = {};
  for (const key of present) {
    if (key === 'weight') {
      if (!isTextWeight(record.weight)) invalid([...path, 'weight']);
      traits.weight = record.weight;
    } else if (key === 'bold') {
      const bold = readBoolean(record.bold, [...path, 'bold']);
      if (present.includes('weight')) invalid([...path, 'bold']);
      if (bold) traits.weight = 700;
    } else if (key === 'case') {
      // V115-S1.
      if (!isTextCase(record.case)) invalid([...path, 'case']);
      traits.case = record.case;
    } else if (key === 'link') {
      // V161-K1. Read once, so that what is checked is what is stored, whatever the object does.
      const { link: value } = record;
      if (!isTextLink(value)) invalid([...path, 'link']);
      own = { ...own, link: value };
    } else if (key === 'letterSpacing') {
      // V161-R1, read once as well.
      const { letterSpacing } = record;
      if (!isLetterSpacing(letterSpacing)) invalid([...path, 'letterSpacing']);
      own = { ...own, letterSpacing };
    } else {
      traits[key] = readBoolean(record[key], [...path, key]);
    }
  }
  return { text, family, size, color, ...textTraitsOf(traits), ...ownRunFields(own) };
}

const VERTICAL_ALIGNS = ['top', 'middle', 'bottom'] as const;

/** V70-S3 and S4: a text's optional vertical alignment and lists, each dropped at its default. */
function readTextLayoutStyles(
  record: Record<string, unknown>,
  runs: readonly TextRun[],
  path: Path,
): Pick<
  TextNode,
  'lineHeightPx' | 'verticalAlign' | 'paragraphs' | 'paragraphSpacing' | 'truncate' | 'maxLines'
> {
  // V161-H1.
  const lineHeightPx = Object.hasOwn(record, 'lineHeightPx')
    ? readNumber(record.lineHeightPx, [...path, 'lineHeightPx'], ...LINE_HEIGHT_PX_RANGE)
    : undefined;
  const align = Object.hasOwn(record, 'verticalAlign')
    ? readEnum(record.verticalAlign, VERTICAL_ALIGNS, [...path, 'verticalAlign'])
    : 'top';
  const at = [...path, 'paragraphs'];
  let paragraphs: TextParagraph[] | undefined;
  if (Object.hasOwn(record, 'paragraphs')) {
    if (!Array.isArray(record.paragraphs) || record.paragraphs.length !== paragraphCount(runs)) {
      invalid(at);
    }
    paragraphs = readArray(record.paragraphs, at, (entry, entryPath) => {
      // V112-S1: `list` is judged first, then `level`, which only a list paragraph may hold.
      const keys = ['list', 'level'].filter(
        (key) => isPlainObject(entry) && Object.hasOwn(entry, key),
      );
      const { list, level } = readRecord(entry, keys, entryPath);
      if (keys.includes('list') && list !== 'bullet' && list !== 'number') {
        invalid([...entryPath, 'list']);
      }
      if (!keys.includes('level'))
        return keys.includes('list') ? { list: list as TextListKind } : {};
      if (
        !keys.includes('list') ||
        !Number.isInteger(level) ||
        (level as number) < 1 ||
        (level as number) > 5
      ) {
        invalid([...entryPath, 'level']);
      }
      return level === 1
        ? { list: list as TextListKind }
        : { list: list as TextListKind, level: level as TextListLevel };
    });
  }
  // V115-S2: an input 0 is dropped.
  const spacing = Object.hasOwn(record, 'paragraphSpacing')
    ? readNumber(record.paragraphSpacing, [...path, 'paragraphSpacing'], 0, MAX_PARAGRAPH_SPACING)
    : 0;
  // V115-S5: an input `false` is dropped; `maxLines` needs `truncate`.
  const truncate =
    Object.hasOwn(record, 'truncate') && readBoolean(record.truncate, [...path, 'truncate']);
  let maxLines: number | undefined;
  if (Object.hasOwn(record, 'maxLines')) {
    const at = [...path, 'maxLines'];
    maxLines = readNumber(record.maxLines, at, 1, MAX_TEXT_LINES);
    if (!truncate || !Number.isInteger(maxLines)) invalid(at);
  }
  return {
    ...(lineHeightPx === undefined ? {} : { lineHeightPx }),
    ...(align === 'top' ? {} : { verticalAlign: align }),
    ...paragraphsField(paragraphs),
    ...(spacing === 0 ? {} : { paragraphSpacing: spacing }),
    ...(truncate ? { truncate: true as const } : {}),
    ...(maxLines === undefined ? {} : { maxLines }),
  };
}

/**
 * A text node's runs in the M6a contract's section 2 order: the array shape, each run's fields,
 * M6a-S4 over the whole node, the M6a-S1 scan run by run, then M6a-S2 run by run.
 */
function readRuns(value: unknown, path: Path, styles: boolean): TextRun[] {
  if (!Array.isArray(value) || value.length === 0) invalid(path);
  const runs = readArray(value, path, (run, at) => readRun(run, at, styles));
  let length = 0;
  for (const run of runs) length += run.text.length;
  if (length > MAX_TEXT_LENGTH) invalid(path);
  runs.forEach((run, index) => {
    if (!isValidRunText(run.text)) invalid([...path, index, 'text']);
  });
  runs.forEach((run, index) => {
    if (run.text.length === 0 && runs.length > 1) invalid([...path, index]);
    if (run.text.length === 0 && run.link !== undefined) invalid([...path, index, 'link']);
    if (index > 0 && sameTextStyle(runs[index - 1]!, run)) invalid([...path, index]);
  });
  return runs;
}

/**
 * M7-T3: an override map, each value exactly `{ runs }` with runs as a text node's (M6a-S1 to S4),
 * read in UTF-16 code unit order of the keys and returned in that order. Whether each key names a
 * text node of the instance's source is a tree rule (`readTree`).
 */
function readOverrides(
  value: unknown,
  path: Path,
  styles: boolean,
  paths: boolean,
): Record<string, TextOverride> {
  if (!isPlainObject(value)) invalid(path);
  const keys = Object.keys(value).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  // fromEntries defines own properties, so a "__proto__" key stays data.
  return Object.fromEntries(
    keys.map((key) => {
      if (paths) checkOverridePath(key, [...path, key]);
      const record = readRecord(value[key], ['runs'], [...path, key]);
      return [key, { runs: readRuns(record.runs, [...path, key, 'runs'], styles) }];
    }),
  );
}

/** V122-K3: a path key has 2 to 16 non-empty IDs; whether it resolves is not checked. */
function checkOverridePath(key: string, at: Path): void {
  if (isOverridePath(key) && !isOverridePathForm(key)) invalid(at);
}

/** The most entries of one variant, and the most UTF-16 units of a name or a value (V37-S2). */
const MAX_VARIANT_ENTRIES = 16;
const MAX_VARIANT_TEXT = 64;

/** A name or value of 1 to 64 units without a control or a lone surrogate (V37-S2). */
function isVariantText(text: string): boolean {
  if (text.length === 0 || text.length > MAX_VARIANT_TEXT) return false;
  for (let i = 0; i < text.length; i += 1) if (isControl(text.charCodeAt(i))) return false;
  return loneSurrogate(text) === -1;
}

/** V122-P1: whether `text` is the ID or the name of a component property. */
export const isPropertyText = isVariantText;

/** V122-P1: the most properties of one component. */
export const MAX_COMPONENT_PROPERTIES = 64;
/** V171-S2: the most preferred components of one instance swap property. */
export const MAX_PREFERRED_VALUES = 64;
const PROPERTY_TYPES = ['text', 'boolean', 'instanceSwap'] as const;

function readPropertyText(value: unknown, path: Path): string {
  const text = readString(value, path);
  if (!isPropertyText(text)) invalid(path);
  return text;
}

/** V122-P1, the list alone: 1 to 64 entries with distinct IDs and names; an empty one is absent. */
function readComponentProperties(value: unknown, path: Path): ComponentProperty[] {
  if (!Array.isArray(value) || value.length > MAX_COMPONENT_PROPERTIES) invalid(path);
  const seen = { id: new Set<string>(), name: new Set<string>() };
  return readArray(value, path, (entry, at) => {
    const listed = isPlainObject(entry) && Object.hasOwn(entry, 'preferred');
    const record = readRecord(entry, ['id', 'name', 'type', ...(listed ? ['preferred'] : [])], at);
    const own = {
      id: readPropertyText(record.id, [...at, 'id']),
      name: readPropertyText(record.name, [...at, 'name']),
      type: readEnum(record.type, PROPERTY_TYPES, [...at, 'type']),
    };
    if (listed && own.type !== 'instanceSwap') invalid([...at, 'preferred']);
    const property: ComponentProperty = listed
      ? { ...own, preferred: readPreferred(record.preferred, [...at, 'preferred']) }
      : own;
    if (seen.id.has(property.id) || seen.name.has(property.name)) invalid(at);
    seen.id.add(property.id);
    seen.name.add(property.name);
    return property;
  });
}

/** V171-S2: 1 to MAX_PREFERRED_VALUES distinct IDs; whether one names a component is not checked. */
function readPreferred(value: unknown, path: Path): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PREFERRED_VALUES) {
    invalid(path);
  }
  const seen = new Set<string>();
  return readArray(value, path, (entry, at) => {
    const id = readIdV2(entry, at);
    if (seen.has(id)) invalid(at);
    seen.add(id);
    return id;
  });
}

/** V122-P2: the references of a node of `type`, each a property ID; no component has any. */
function readPropertyRefs(value: unknown, type: string, path: Path): PropertyRefs {
  if (type === 'symbol' || type === 'symbolSet' || !isPlainObject(value)) invalid(path);
  const record = readRecord(
    value,
    (['text', 'visible', 'symbol'] as const).filter((field) => Object.hasOwn(value, field)),
    path,
  );
  const refs: { -readonly [K in keyof PropertyRefs]: PropertyRefs[K] } = {};
  for (const field of ['text', 'visible', 'symbol'] as const) {
    if (!Object.hasOwn(record, field)) continue;
    const at = [...path, field];
    if (!propertyRefFits(field, type)) invalid(at);
    refs[field] = readPropertyText(record[field], at);
  }
  return refs;
}

/** V122-P2: whether a node of `type` can refer to a property by `field`. */
export function propertyRefFits(field: keyof PropertyRefs, type: string): boolean {
  if (type === 'symbol' || type === 'symbolSet') return false;
  return field === 'visible' || type === (field === 'text' ? 'text' : 'instance');
}

/**
 * V122-P3, the form: values by property ID in code unit order, a text by the rule of a run's text.
 * Whether a component is named is a tree rule (`readTree`); an unknown ID has no effect.
 */
function readPropertyValues(value: unknown, path: Path): Record<string, PropertyValue> {
  if (!isPlainObject(value)) invalid(path);
  return Object.fromEntries(
    Object.keys(value)
      .sort(compareCodeUnits)
      .map((key): [string, PropertyValue] => {
        const at = [...path, key];
        if (!isPropertyText(key)) invalid(at);
        const entry = value[key];
        if (typeof entry === 'boolean') return [key, entry];
        if (typeof entry === 'string') {
          return [key, readWords(entry, at)];
        }
        const record = readRecord(entry, ['symbol'], at);
        return [key, { symbol: readIdV2(record.symbol, [...at, 'symbol']) }];
      }),
  );
}

/**
 * V122-P1 to P3 over the tree: no variant has a definition, and no property of a set the name of
 * one of its variant properties; a reference and an exposed instance (V171-S1) sit inside a symbol;
 * with `references`, a component that a value names is a symbol of the document.
 */
function checkProperties(
  entries: readonly (readonly [string, NodeV8])[],
  nodes: Readonly<Record<string, NodeV8>>,
  symbolAbove: ReadonlyMap<string, string>,
  setAbove: ReadonlySet<string>,
  references: boolean,
): void {
  for (const [key, node] of entries) {
    if (node.type !== 'symbol' && node.type !== 'symbolSet') continue;
    if (node.properties === undefined) continue;
    const at = ['nodes', key, 'properties'];
    if (node.type === 'symbol' && setAbove.has(key)) invalid(at);
    const first = node.type === 'symbolSet' ? nodes[node.children[0]!] : undefined;
    const variant = first?.type === 'symbol' ? first.variant : undefined;
    const clash = node.properties.findIndex(({ name }) => Object.hasOwn(variant ?? {}, name));
    if (clash >= 0) invalid([...at, clash]);
  }
  for (const [key, node] of entries) {
    if ('propertyRefs' in node && node.propertyRefs !== undefined && !symbolAbove.has(key)) {
      invalid(['nodes', key, 'propertyRefs']);
    }
    if (node.type === 'instance' && node.exposed === true && !symbolAbove.has(key)) {
      invalid(['nodes', key, 'exposed']);
    }
  }
  if (!references) return;
  for (const [key, node] of entries) {
    if (node.type !== 'instance') continue;
    for (const { target, field } of storedReferences(node)) {
      if (field[0] !== 'properties' && field[2] !== 'properties') continue;
      const type = Object.hasOwn(nodes, target) ? nodes[target]!.type : undefined;
      const at = ['nodes', key, ...field];
      if (type === undefined) throw new Failure('document.dangling-reference', at);
      if (type !== 'symbol') throw new Failure('document.invalid-symbol', at);
    }
  }
}

/**
 * V37-S2 for one set whose children are symbols: each has 1 to 16 valid entries (at `variant` or
 * the entry), then every later child has the first child's names and values no earlier child
 * has (`document.invalid-variant` at its `variant`).
 */
function readSetVariants(children: readonly string[], nodes: Record<string, NodeV8>): void {
  const variantOf = (child: string) => {
    const node = nodes[child]!;
    return node.type === 'symbol' ? node.variant : undefined;
  };
  for (const child of children) {
    const variant = variantOf(child);
    const path = ['nodes', child, 'variant'];
    if (variant === undefined) invalid(path);
    const names = Object.keys(variant);
    if (names.length < 1 || names.length > MAX_VARIANT_ENTRIES) invalid(path);
    for (const name of names) {
      if (!isVariantText(name) || name.includes('=') || name.includes(','))
        invalid([...path, name]);
      if (!isVariantText(variant[name]!)) invalid([...path, name]);
    }
  }
  const first = variantOf(children[0]!)!;
  const names = Object.keys(first);
  const seen = new Set<string>();
  children.forEach((child, index) => {
    const variant = variantOf(child)!;
    const own = Object.keys(variant);
    if (
      index > 0 &&
      (own.length !== names.length || !names.every((name) => Object.hasOwn(variant, name)))
    ) {
      throw new Failure('document.invalid-variant', ['nodes', child, 'variant']);
    }
    const tuple = JSON.stringify(names.map((name) => variant[name]));
    if (seen.has(tuple)) throw new Failure('document.invalid-variant', ['nodes', child, 'variant']);
    seen.add(tuple);
  });
}

/**
 * V37-S3 for one instance: each key names a node of the source subtree, the source included
 * (`document.invalid-symbol`, as M7-T3), and each field applies to it (`document.invalid-field`):
 * `fills` and `stroke` to a node with that field, the rest to a descendant only.
 */
function readOverrideTargets(
  key: string,
  source: string,
  overrides: Readonly<Record<string, NodeOverride>>,
  nodes: Record<string, NodeV8>,
  symbolAbove: ReadonlyMap<string, string>,
): void {
  for (const [name, override] of Object.entries(overrides)) {
    // V122-K3: a path key may name nothing; only the component it shows must exist.
    if (isOverridePath(name)) {
      readOverrideSymbol(key, name, override, nodes);
      continue;
    }
    const target = Object.hasOwn(nodes, name) ? nodes[name]! : undefined;
    const isSource = name === source;
    if (target === undefined || (!isSource && symbolAbove.get(name) !== source)) {
      throw new Failure('document.invalid-symbol', ['nodes', key, 'overrides', name]);
    }
    for (const field of OVERRIDE_FIELDS) {
      if (!Object.hasOwn(override, field)) continue;
      // V86-S3: `moreStrokes` applies to every node with a `stroke`, whether it has a list or not.
      const needed = field === 'moreStrokes' ? 'stroke' : field;
      const own = needed === 'fills' || needed === 'stroke';
      const fits =
        field === 'symbol' || field === 'properties'
          ? target.type === 'instance'
          : field === 'typography'
            ? target.type === 'text'
            : own
              ? needed in target
              : !isSource;
      if (!fits) {
        throw new Failure('document.invalid-field', ['nodes', key, 'overrides', name, field]);
      }
    }
    readOverrideSymbol(key, name, override, nodes);
  }
}

/** V122-K2: the component an override shows is a symbol of the document (as M7-S2). */
function readOverrideSymbol(
  key: string,
  name: string,
  { symbol }: NodeOverride,
  nodes: Readonly<Record<string, NodeV8>>,
): void {
  if (symbol === undefined) return;
  const at = ['nodes', key, 'overrides', name, 'symbol'];
  const target = Object.hasOwn(nodes, symbol) ? nodes[symbol]! : undefined;
  if (target === undefined) throw new Failure('document.dangling-reference', at);
  if (target.type !== 'symbol') throw new Failure('document.invalid-symbol', at);
}

/** V174-S1: the keys of a section, in the order the serializer writes them. */
const SECTION_KEYS: readonly string[] = [
  ...BASE_KEYS_V2,
  'children',
  'fills',
  'stroke',
  'moreStrokes',
  'blendMode',
  'effects',
  'locked',
  'exportSettings',
  'bindings',
];

/**
 * V174-S1: a section has no other key, not even one that every other type takes, no legacy `fill`,
 * and one allowed value for four of its keys.
 */
function checkSectionFields(value: Record<string, unknown>, path: Path): void {
  for (const key of Object.keys(value)) if (!SECTION_KEYS.includes(key)) invalid([...path, key]);
  for (const key of ['fills', 'blendMode']) if (!Object.hasOwn(value, key)) invalid([...path, key]);
  if (value.rotation !== 0) invalid([...path, 'rotation']);
  if (value.opacity !== 1) invalid([...path, 'opacity']);
  if (value.blendMode !== 'passThrough') invalid([...path, 'blendMode']);
  if (!Array.isArray(value.effects) || value.effects.length > 0) invalid([...path, 'effects']);
}

/**
 * One node of any schema from v2 on, read with `schema`; the result is a v6 node when
 * `schema.appearance` is not `none`, else typed by the caller's version.
 */
function readNode(key: string, value: unknown, path: Path, schema: Schema): NodeV8 {
  if (isPlainObject(value) && value.type === 'section' && schema.types.includes('section')) {
    checkSectionFields(value, path);
  }
  // V39-S4: an optional `bindings`, read after the node's own fields.
  let raw = value;
  let bindings: unknown;
  const hasBindings =
    schema.tables === 'read' && isPlainObject(value) && Object.hasOwn(value, 'bindings');
  if (hasBindings) {
    const { bindings: own, ...rest } = value;
    raw = rest;
    bindings = own;
  }
  // V138-B-S1: on a mode holder the optional `variableMode`, elsewhere an unknown key.
  let mode: unknown;
  const hasMode =
    schema.tables === 'read' &&
    isPlainObject(raw) &&
    ['frame', 'symbol', 'instance'].includes(raw.type as string) &&
    Object.hasOwn(raw, 'variableMode');
  if (hasMode) {
    const { variableMode, ...rest } = raw as Record<string, unknown>;
    raw = rest;
    mode = variableMode;
  }
  // V165-S1: on any node the optional `exportSettings`, read after the node's own fields.
  let settings: unknown;
  const hasSettings =
    schema.exportSettings === 'read' && isPlainObject(raw) && Object.hasOwn(raw, 'exportSettings');
  if (hasSettings) {
    const { exportSettings, ...rest } = raw as Record<string, unknown>;
    raw = rest;
    settings = exportSettings;
  }
  // V166-S1: on any node the optional `aspectLock`, read after the node's own fields.
  let ratio: unknown;
  const hasRatio =
    schema.aspectLock === 'read' && isPlainObject(raw) && Object.hasOwn(raw, 'aspectLock');
  if (hasRatio) {
    const { aspectLock, ...rest } = raw as Record<string, unknown>;
    raw = rest;
    ratio = aspectLock;
  }
  // V122-P1 to P3, V171-S1: the optional keys of component properties, read after the node's own
  // fields. `properties` and `exposed` on another type stay unknown keys.
  const propertyKeys: Record<string, unknown> = {};
  if (schema.nesting === 'read' && isPlainObject(raw)) {
    const holds = ['symbol', 'symbolSet', 'instance'].includes(raw.type as string);
    let own: Record<string, unknown> = raw;
    const fields = [
      'propertyRefs',
      ...(holds ? ['properties'] : []),
      ...(raw.type === 'instance' ? ['exposed'] : []),
    ];
    for (const field of fields) {
      if (!Object.hasOwn(own, field)) continue;
      const { [field]: value, ...rest } = own;
      propertyKeys[field] = value;
      own = rest;
    }
    raw = own;
  }
  // V-34 (contract, section 2): v8's optional layout fields (V78-S2 too), read apart from the
  // node's own fields and checked last (V34-S1 to S3).
  let autoLayout: unknown;
  let layoutSizing: unknown;
  let layoutPosition: unknown;
  let layoutLimits: unknown;
  let open = false;
  let corners: CornerRadii | null = null;
  let smoothing: number | null = null;
  const layoutKeys = schema.autoLayout === 'read' && isPlainObject(raw);
  if (layoutKeys) {
    const {
      autoLayout: own,
      layoutSizing: sizing,
      layoutPosition: position,
      layoutLimits: limits,
      ...rest
    } = raw as Record<string, unknown>;
    raw = rest;
    const frameLike = rest.type === 'frame' || rest.type === 'symbol';
    autoLayout = own;
    layoutSizing = sizing;
    layoutPosition = position;
    layoutLimits = limits;
    // V84-S1: on a frame or symbol only, an unknown key elsewhere; `true` is the default.
    if (frameLike && Object.hasOwn(rest, 'clipContent')) {
      const { clipContent, ...others } = rest;
      open = !readBoolean(clipContent, [...path, 'clipContent']);
      raw = others;
    }
    // V87-S1: four zeros are the default.
    if (frameLike && Object.hasOwn(rest, 'cornerRadii')) {
      const { cornerRadii, ...others } = raw as Record<string, unknown>;
      const radii = readTuple4(cornerRadii, [...path, 'cornerRadii'], 0, Infinity);
      if (radii.some((radius) => radius !== 0)) corners = radii;
      raw = others;
    }
    // V170-S1: on a rectangle too; an unknown key elsewhere.
    if (
      (frameLike || rest.type === 'rectangle') &&
      Object.hasOwn(raw as object, 'cornerSmoothing')
    ) {
      const { cornerSmoothing, ...others } = raw as Record<string, unknown>;
      if (!isCornerSmoothing(cornerSmoothing)) invalid([...path, 'cornerSmoothing']);
      smoothing = cornerSmoothing;
      raw = others;
    }
  }
  const legacy = schema.fills === 'read' ? readFillsShim(raw, path) : null;
  const node = readNodeFields(key, legacy === null ? raw : legacy.shim, path, schema);
  if (schema.effects === 'none') return node as unknown as NodeV8;
  const record = raw as Record<string, unknown>;
  const effects =
    schema.effects === 'read'
      ? readEffects(
          record.effects,
          [...path, 'effects'],
          schema.effectKinds === 'v8' ? EFFECT_KINDS_V8 : EFFECT_KINDS_V7,
        )
      : [];
  if (schema.fills === 'none') return { ...node, effects } as unknown as NodeV8;
  // `fills` takes `fill`'s place, so the value's key order is the written one (V35-S2).
  const withFills: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(node)) {
    if (key !== 'fill') {
      withFills[key] = field;
      continue;
    }
    const fill = field as Paint | null;
    withFills.fills =
      legacy !== null && legacy.fills
        ? readFills(record.fills, [...path, 'fills'])
        : fill === null
          ? []
          : [defaultFill(fill)];
  }
  const blendMode =
    legacy !== null && legacy.blend
      ? readBlendMode(record.blendMode, node.type, [...path, 'blendMode'])
      : defaultBlendMode(node.type);
  // V31-S1: absent or `false` is unlocked and normalizes to no key.
  const lock =
    schema.locked === 'read' &&
    Object.hasOwn(record, 'locked') &&
    readBoolean(record.locked, [...path, 'locked'])
      ? { locked: true as const }
      : {};
  const flip = schema.flips === 'read' && takesFlip(node.type) ? readFlip(record, path) : {};
  // V-37: a symbol's `variant` or an instance's non-empty `overrides` (read at v8 only).
  const optional = schema.variants === 'read' ? readOptional(node.type, record, path, schema) : {};
  const own = readPropertyFields(propertyKeys, node.type, path);
  if (hasMode && !(typeof mode === 'string' && isValidId(mode))) invalid([...path, 'variableMode']);
  const shown = hasMode ? { variableMode: mode as string } : {};
  const rows = hasSettings ? readExportSettings(settings, [...path, 'exportSettings']) : [];
  const exported = rows.length === 0 ? {} : { exportSettings: rows };
  // As `locked`: `false` normalizes to no key.
  const kept =
    hasRatio && readBoolean(ratio, [...path, 'aspectLock']) ? { aspectLock: true as const } : {};
  const result = {
    ...withFills,
    blendMode,
    effects,
    ...lock,
    ...kept,
    ...flip,
    ...optional,
    ...own,
    ...exported,
    ...shown,
  };
  const bound = (hasBindings
    ? { ...result, bindings: readBindings(bindings, node.type, [...path, 'bindings']) }
    : result) as unknown as NodeV8;
  if (!layoutKeys) return bound;
  const laidOut = readLayoutFields(
    bound,
    value as Record<string, unknown>,
    { autoLayout, layoutSizing, layoutPosition, layoutLimits },
    path,
  );
  if (!open && corners === null && smoothing === null) return laidOut;
  return {
    ...laidOut,
    ...(open ? { clipContent: false } : {}),
    ...(corners === null ? {} : { cornerRadii: corners }),
    ...(smoothing === null ? {} : { cornerSmoothing: smoothing }),
  };
}

const EXPORT_FORMATS: readonly ExportSetting['format'][] = ['png', 'jpg', 'svg', 'pdf'];
/** V165-S1: V30-P1's largest scale. */
const MAX_EXPORT_SCALE = 16;
const MAX_EXPORT_SUFFIX_LENGTH = 64;

/** V165-S1: at most MAX_EXPORT_SETTINGS rows, each without the keys that have their default. */
function readExportSettings(value: unknown, path: Path): ExportSetting[] {
  if (!Array.isArray(value) || value.length > MAX_EXPORT_SETTINGS) invalid(path);
  return readArray(value, path, (entry, at) => {
    if (!isPlainObject(entry)) invalid(at);
    const optional = ['scale', 'suffix'].filter((key) => Object.hasOwn(entry, key));
    const record = readRecord(entry, ['format', ...optional], at);
    const format = readEnum(record.format, EXPORT_FORMATS, [...at, 'format']);
    const scale = Object.hasOwn(record, 'scale')
      ? readNumber(record.scale, [...at, 'scale'], 0, MAX_EXPORT_SCALE)
      : 1;
    if (scale === 0) invalid([...at, 'scale']);
    const suffix = Object.hasOwn(record, 'suffix')
      ? readExportSuffix(record.suffix, [...at, 'suffix'])
      : '';
    return {
      format,
      ...(scale === 1 ? {} : { scale }),
      ...(suffix === '' ? {} : { suffix }),
    };
  });
}

/** V165-S1: a suffix without U+0000 to U+001F, U+007F and lone surrogates. */
function readExportSuffix(value: unknown, path: Path): string {
  const suffix = readString(value, path);
  if (suffix.length > MAX_EXPORT_SUFFIX_LENGTH || loneSurrogate(suffix) !== -1) invalid(path);
  for (let i = 0; i < suffix.length; i += 1) {
    const unit = suffix.charCodeAt(i);
    if (unit <= 0x1f || unit === 0x7f) invalid(path);
  }
  return suffix;
}

/**
 * V122-P1 to P3: `propertyRefs` and `properties` as written, each absent when empty; then V171-S1's
 * `exposed`, which is `true` or not there.
 */
function readPropertyFields(written: Record<string, unknown>, type: string, path: Path): object {
  const out: Record<string, unknown> = {};
  if (Object.hasOwn(written, 'propertyRefs')) {
    out.propertyRefs = readPropertyRefs(written.propertyRefs, type, [...path, 'propertyRefs']);
  }
  if (Object.hasOwn(written, 'properties')) {
    const read = type === 'instance' ? readPropertyValues : readComponentProperties;
    out.properties = read(written.properties, [...path, 'properties']);
  }
  const exposed = Object.hasOwn(written, 'exposed');
  if (exposed && written.exposed !== true) invalid([...path, 'exposed']);
  return {
    ...Object.fromEntries(
      Object.entries(out).filter(([, field]) => Object.keys(field as object).length > 0),
    ),
    ...(exposed ? { exposed: true } : {}),
  };
}

/** The optional fields of a v8 node: a symbol's `variant`, an instance's non-empty `overrides`. */
function readOptional(
  type: string,
  value: Record<string, unknown>,
  path: Path,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the schema is already v8 here
  _schema: Schema,
) {
  if (type === 'symbol' && Object.hasOwn(value, 'variant')) {
    return { variant: readVariant(value.variant, [...path, 'variant']) };
  }
  if (type === 'instance' && Object.hasOwn(value, 'overrides')) {
    const overrides = readNodeOverrides(value.overrides, [...path, 'overrides']);
    return Object.keys(overrides).length === 0 ? {} : { overrides };
  }
  return {};
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * V37-S2, the shape only: a plain object of strings, its keys read in UTF-16 code unit order. The
 * entry count, the name and value rules and the set rules are tree rules (`readTree`).
 */
function readVariant(value: unknown, path: Path): Record<string, string> {
  if (!isPlainObject(value)) invalid(path);
  return Object.fromEntries(
    Object.keys(value)
      .sort(compareCodeUnits)
      .map((name) => [name, readString(value[name], [...path, name])]),
  );
}

const OVERRIDE_FIELDS = [
  'fill',
  'fills',
  'stroke',
  'moreStrokes',
  'opacity',
  'visible',
  'effects',
  'symbol',
  'properties',
  'typography',
] as const;

/**
 * V37-S3, the values: each override a non-empty object of the fields above, read in that order
 * with the node field's own rules, keys in UTF-16 code unit order. Whether each key names a node
 * of the instance's source and each field applies to it is a tree rule (`readTree`).
 */
function readNodeOverrides(value: unknown, path: Path): Record<string, NodeOverride> {
  if (!isPlainObject(value)) invalid(path);
  return Object.fromEntries(
    Object.keys(value)
      .sort(compareCodeUnits)
      .map((key) => {
        const entry = value[key];
        const at = [...path, key];
        checkOverridePath(key, at);
        if (!isPlainObject(entry)) invalid(at);
        for (const field of Object.keys(entry)) {
          if (!(OVERRIDE_FIELDS as readonly string[]).includes(field)) invalid([...at, field]);
        }
        if (Object.keys(entry).length === 0) invalid(at);
        const result: { -readonly [K in keyof NodeOverride]: NodeOverride[K] } = {};
        // V37-S4: `fills` is the node field's list. An override written as `fill` by a v8 build
        // before V-35 reads as V-35 reads a node's `fill`: null is no fills, a paint one fill; both
        // keys fail at `fill`.
        if (Object.hasOwn(entry, 'fill')) {
          if (Object.hasOwn(entry, 'fills')) invalid([...at, 'fill']);
          const old = readNullable(entry.fill, [...at, 'fill'], readPaint);
          result.fills = old === null ? [] : [defaultFill(old)];
        } else if (Object.hasOwn(entry, 'fills')) {
          result.fills = readFills(entry.fills, [...at, 'fills']);
        }
        if (Object.hasOwn(entry, 'stroke')) {
          result.stroke = readNullable(entry.stroke, [...at, 'stroke'], readStrokeV8);
        }
        if (Object.hasOwn(entry, 'moreStrokes')) {
          result.moreStrokes = readMoreStrokes(entry.moreStrokes, [...at, 'moreStrokes']);
        }
        if (Object.hasOwn(entry, 'opacity')) {
          result.opacity = readNumber(entry.opacity, [...at, 'opacity'], 0, 1);
        }
        if (Object.hasOwn(entry, 'visible')) {
          result.visible = readBoolean(entry.visible, [...at, 'visible']);
        }
        if (Object.hasOwn(entry, 'effects')) {
          result.effects = readEffects(entry.effects, [...at, 'effects'], EFFECT_KINDS_V8);
        }
        if (Object.hasOwn(entry, 'symbol')) {
          result.symbol = readIdV2(entry.symbol, [...at, 'symbol']);
        }
        if (Object.hasOwn(entry, 'properties')) {
          const values = readPropertyValues(entry.properties, [...at, 'properties']);
          if (Object.keys(values).length > 0) result.properties = values;
        }
        if (Object.hasOwn(entry, 'typography')) {
          result.typography = readOverrideTypography(entry.typography, [...at, 'typography']);
        }
        return [key, result] as const;
      })
      // V122-P3: an empty value map is not written, so an override of one alone is none.
      .filter(([, override]) => Object.keys(override).length > 0),
  );
}

/** V35-S2: the node types that hold `fills`. */
const FILL_TYPES: ReadonlySet<string> = new Set([
  'rectangle',
  'ellipse',
  'path',
  'boolean',
  'custom',
  'frame',
  'symbol',
  'symbolSet',
  'section',
]);
/** V35-S2: the node types that take `passThrough`. */
const CONTAINER_BLEND_TYPES: ReadonlySet<string> = new Set([
  'group',
  'maskGroup',
  'frame',
  'symbol',
  'symbolSet',
  'section',
  'instance',
]);
const BLEND_MODES: readonly BlendMode[] = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'colorDodge',
  'colorBurn',
  'hardLight',
  'softLight',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
];
const CONTAINER_BLEND_MODES: readonly ContainerBlendMode[] = [...BLEND_MODES, 'passThrough'];

/** V35-S1: `passThrough` on containers and instances, `normal` on leaves. */
function defaultBlendMode(type: string): ContainerBlendMode {
  return CONTAINER_BLEND_TYPES.has(type) ? 'passThrough' : 'normal';
}

/** V35-S1: the one fill a v7 `fill` becomes. */
function defaultFill(paint: Paint): Fill {
  return { paint, visible: true, opacity: 1, blendMode: 'normal' };
}

function readBlendMode(value: unknown, type: string, path: Path): ContainerBlendMode {
  return readEnum(
    value,
    CONTAINER_BLEND_TYPES.has(type) ? CONTAINER_BLEND_MODES : BLEND_MODES,
    path,
  );
}

/** V35-S2, S3: at most MAX_FILLS entries, each `paint, visible, opacity, blendMode`. */
function readFills(value: unknown, path: Path): Fill[] {
  if (!Array.isArray(value) || value.length > MAX_FILLS) invalid(path);
  return readArray(value, path, (entry, entryPath): Fill => {
    const record = readRecord(entry, ['paint', 'visible', 'opacity', 'blendMode'], entryPath);
    return {
      paint: readFillPaint(record.paint, [...entryPath, 'paint']),
      visible: readBoolean(record.visible, [...entryPath, 'visible']),
      opacity: readNumber(record.opacity, [...entryPath, 'opacity'], 0, 1),
      blendMode: readEnum(record.blendMode, BLEND_MODES, [...entryPath, 'blendMode']),
    };
  });
}
const DIRECTIONS: readonly AutoLayout['direction'][] = ['horizontal', 'vertical'];
const PRIMARY_ALIGNS: readonly AutoLayout['primaryAlign'][] = [
  'start',
  'center',
  'end',
  'spaceBetween',
];
const COUNTER_ALIGNS: readonly AutoLayout['counterAlign'][] = [
  'start',
  'center',
  'end',
  'baseline',
];
/** The greatest size limit (V78-S3). */
export const MAX_LAYOUT_LIMIT = 100000;
const LAYOUT_POSITIONS = ['auto', 'absolute'] as const;
const AXIS_SIZINGS: readonly AxisSizing[] = ['fixed', 'hug', 'fill'];

/**
 * V34-S1 to S3, V78-S1 and V125-S1: `autoLayout` on a frame or symbol only, exact keys;
 * `layoutSizing` exact keys, `hug` only on a node with `autoLayout` or, whatever its source, on an
 * instance (V125-S2), fixed on both axes normalized away.
 */
function readLayoutFields(
  node: NodeV8,
  value: Record<string, unknown>,
  {
    autoLayout,
    layoutSizing,
    layoutPosition,
    layoutLimits,
  }: Readonly<Record<keyof LayoutFields, unknown>>,
  path: Path,
): NodeV8 {
  let out: NodeV8 & LayoutFields = node;
  if (Object.hasOwn(value, 'autoLayout')) {
    const at = [...path, 'autoLayout'];
    if (node.type !== 'frame' && node.type !== 'symbol') invalid(at);
    // V78-S1: `wrap` and `counterGap` are optional, and so are `strokesInLayout` and `firstOnTop`
    // (V169-S2); a false flag is dropped.
    if (!isPlainObject(autoLayout)) invalid(at);
    const { wrap, counterGap, strokesInLayout, firstOnTop, ...required } = autoLayout;
    const record = readRecord(
      required,
      ['direction', 'gap', 'padding', 'primaryAlign', 'counterAlign'],
      at,
    );
    const flag = (key: 'wrap' | 'strokesInLayout' | 'firstOnTop', stored: unknown) =>
      Object.hasOwn(autoLayout, key) && readBoolean(stored, [...at, key]);
    const wraps = flag('wrap', wrap);
    const padding = record.padding;
    if (!Array.isArray(padding) || padding.length !== 4) invalid([...at, 'padding']);
    const pad = readArray(padding, [...at, 'padding'], (entry, entryPath) =>
      readNumber(entry, entryPath, 0, MAX_LAYOUT_SPACING),
    );
    out = {
      ...out,
      autoLayout: {
        direction: readEnum(record.direction, DIRECTIONS, [...at, 'direction']),
        gap: readNumber(record.gap, [...at, 'gap'], -MAX_LAYOUT_SPACING, MAX_LAYOUT_SPACING),
        padding: [pad[0]!, pad[1]!, pad[2]!, pad[3]!],
        primaryAlign: readEnum(record.primaryAlign, PRIMARY_ALIGNS, [...at, 'primaryAlign']),
        counterAlign: readEnum(record.counterAlign, COUNTER_ALIGNS, [...at, 'counterAlign']),
        ...(wraps ? { wrap: true as const } : {}),
        ...(Object.hasOwn(autoLayout, 'counterGap')
          ? {
              counterGap: readNumber(
                counterGap,
                [...at, 'counterGap'],
                -MAX_LAYOUT_SPACING,
                MAX_LAYOUT_SPACING,
              ),
            }
          : {}),
        ...(flag('strokesInLayout', strokesInLayout) ? { strokesInLayout: true as const } : {}),
        ...(flag('firstOnTop', firstOnTop) ? { firstOnTop: true as const } : {}),
      },
    };
  }
  if (Object.hasOwn(value, 'layoutSizing')) {
    const at = [...path, 'layoutSizing'];
    const record = readRecord(layoutSizing, ['horizontal', 'vertical'], at);
    const sizing = {
      horizontal: readEnum(record.horizontal, AXIS_SIZINGS, [...at, 'horizontal']),
      vertical: readEnum(record.vertical, AXIS_SIZINGS, [...at, 'vertical']),
    };
    const hugs = node.type === 'instance' || out.autoLayout !== undefined;
    for (const axis of ['horizontal', 'vertical'] as const) {
      if (sizing[axis] === 'hug' && !hugs) invalid([...at, axis]);
    }
    if (sizing.horizontal !== 'fixed' || sizing.vertical !== 'fixed') {
      out = { ...out, layoutSizing: sizing };
    }
  }
  // V78-S2: `auto` is the default and is dropped.
  if (
    Object.hasOwn(value, 'layoutPosition') &&
    readEnum(layoutPosition, LAYOUT_POSITIONS, [...path, 'layoutPosition']) === 'absolute'
  ) {
    out = { ...out, layoutPosition: 'absolute' };
  }
  // V78-S3: any of the four keys; an empty object is dropped.
  if (Object.hasOwn(value, 'layoutLimits')) {
    const at = [...path, 'layoutLimits'];
    if (!isPlainObject(layoutLimits)) invalid(at);
    const present = LIMIT_KEYS.filter((key) => Object.hasOwn(layoutLimits, key));
    const record = readRecord(layoutLimits, present, at);
    const limits: { -readonly [K in keyof LayoutLimits]: number } = {};
    for (const key of present) {
      const least = key === 'minWidth' || key === 'minHeight' ? 0 : 1;
      limits[key] = readNumber(record[key], [...at, key], least, MAX_LAYOUT_LIMIT);
    }
    if (present.length > 0) out = { ...out, layoutLimits: limits };
  }
  return out;
}

/**
 * V35-S1 at v8: a node value with `fills` and `blendMode` taken out (`fill: null` standing in for
 * `fills`, so the v7 field reader runs unchanged), and which of the two it carried. A node with
 * both `fill` and `fills` fails at `fill`; `fills` or `blendMode` on a type without them fails
 * at that key, as an unknown key does.
 */
function readFillsShim(
  value: unknown,
  path: Path,
): { shim: unknown; fills: boolean; blend: boolean } | null {
  if (!isPlainObject(value)) return null;
  const fills = Object.hasOwn(value, 'fills');
  const blend = Object.hasOwn(value, 'blendMode');
  const shim: Record<string, unknown> = { ...value };
  delete shim.fills;
  delete shim.blendMode;
  if (fills) {
    if (Object.hasOwn(value, 'fill')) invalid([...path, 'fill']);
    if (!FILL_TYPES.has(value.type as string)) invalid([...path, 'fills']);
    shim.fill = null;
  }
  return { shim, fills, blend };
}

/**
 * V39-S6's node rule: a non-empty object whose keys are binding keys the node's type has a field
 * for, each exactly `{ style }` or `{ variable }` with a valid ID, returned in V39-S7 key order.
 */
function readBindings(value: unknown, type: string, path: Path): Bindings {
  if (!isPlainObject(value) || Object.keys(value).length === 0) invalid(path);
  for (const key of Object.keys(value)) {
    if (!(BINDING_KEYS as readonly string[]).includes(key)) invalid([...path, key]);
    if (!bindingKeyAllowed(type, key as BindingKey)) invalid([...path, key]);
  }
  const out: Partial<Record<BindingKey, BindingRef>> = {};
  for (const key of BINDING_KEYS) {
    if (!Object.hasOwn(value, key)) continue;
    const entry = value[key];
    const entryPath = [...path, key];
    if (hasExactKeys(entry, ['style'])) {
      out[key] = { style: readBindingId(entry.style, entryPath) };
    } else if (hasExactKeys(entry, ['variable'])) {
      out[key] = { variable: readBindingId(entry.variable, entryPath) };
    } else {
      invalid(entryPath);
    }
  }
  return out;
}

/** A binding's reference ID (V39-S6): a valid ID, else `invalid-field` at the binding. */
function readBindingId(value: unknown, path: Path): string {
  if (typeof value !== 'string' || !isValidId(value)) invalid(path);
  return value;
}

/** V39-S3: a table name, 1 to 200 UTF-16 units of valid run text. */
function readTableName(value: unknown, path: Path): string {
  const name = readString(value, path);
  if (name.length === 0 || name.length > MAX_TABLE_NAME_LENGTH || !isValidRunText(name)) {
    invalid(path);
  }
  return name;
}

/** V39-S1: 1 to 1,000 styles, each exactly `id, name, paint`. */
function readColorStyles(value: unknown, path: Path): ColorStyle[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_COLOR_STYLES) {
    invalid(path);
  }
  return readArray(value, path, (entry, entryPath) => {
    const record = readRecord(entry, ['id', 'name', 'paint'], entryPath);
    return {
      id: readIdV2(record.id, [...entryPath, 'id']),
      name: readTableName(record.name, [...entryPath, 'name']),
      paint: readPaint(record.paint, [...entryPath, 'paint']),
    };
  });
}

/** One field of a typography (V81-S1), by the rules of the text field it names. */
function readTypographyField(key: keyof Typography, value: unknown, path: Path): unknown {
  switch (key) {
    case 'family':
      return readFamily(value, path);
    case 'size': {
      const size = readNumber(value, path, 0, MAX_TEXT_SIZE);
      if (size === 0) invalid(path);
      return size;
    }
    case 'weight':
      if (!isTextWeight(value)) invalid(path);
      return value;
    case 'italic':
      return readBoolean(value, path);
    case 'letterSpacing':
      return readNumber(value, path, ...LETTER_SPACING);
    case 'lineHeight':
      return readNumber(value, path, ...LINE_HEIGHT);
    case 'lineHeightPx':
      return readNumber(value, path, ...LINE_HEIGHT_PX_RANGE);
  }
}

/**
 * V172-S1, S2: a non-empty record of `style` and the keys of a typography; one with `style` holds
 * every key that a style always gives. The style it names is judged with the tables.
 */
function readOverrideTypography(value: unknown, path: Path): OverrideTypography {
  if (!isPlainObject(value)) invalid(path);
  const keys = Object.keys(value);
  if (keys.length === 0) invalid(path);
  for (const key of keys) {
    if (key !== 'style' && !(TYPOGRAPHY_KEYS as readonly string[]).includes(key)) {
      invalid([...path, key]);
    }
  }
  const fields: Record<string, unknown> = {};
  if (Object.hasOwn(value, 'style')) {
    fields.style = readBindingId(value.style, [...path, 'style']);
  }
  for (const key of TYPOGRAPHY_KEYS) {
    if (Object.hasOwn(value, key)) {
      fields[key] = readTypographyField(key, value[key], [...path, key]);
    } else if (fields.style !== undefined && key !== 'lineHeightPx') {
      invalid([...path, 'style']);
    }
  }
  return fields;
}

/** The fields of a typography with `weight` 400 and `italic` false dropped, in key order. */
function typographyFrom(fields: Readonly<Record<string, unknown>>): Typography {
  const entries = TYPOGRAPHY_KEYS.map((key) => [key, fields[key]] as const);
  return Object.fromEntries(
    entries.filter(
      ([key, value]) =>
        value !== undefined &&
        !(key === 'weight' && value === 400) &&
        !(key === 'italic' && value === false),
    ),
  ) as Typography;
}

/**
 * V81-E1, E2: the typography `base` with the given fields of `style` over it, normalized, or the
 * first field, in key order, that is bad or that nothing gives. Unknown keys are not judged. A
 * `lineHeightPx` of null, or a `lineHeight` without one, removes that of `base` (V161-H2, H4).
 */
export function validateTypography(
  style: Readonly<Record<string, unknown>>,
  base: Typography | null,
): Typography | Readonly<{ bad: keyof Typography }> {
  const fields: Record<string, unknown> = { ...base };
  if (style.lineHeight !== undefined) delete fields.lineHeightPx;
  for (const key of TYPOGRAPHY_KEYS) {
    const value = style[key];
    if (value === undefined) {
      if (fields[key] === undefined && !OPTIONAL_TYPOGRAPHY_KEYS.has(key)) return { bad: key };
      continue;
    }
    if (key === 'lineHeightPx' && value === null) {
      delete fields[key];
      continue;
    }
    try {
      fields[key] = readTypographyField(key, value, []);
    } catch (error) {
      if (error instanceof Failure) return { bad: key };
      throw error;
    }
  }
  return typographyFrom(fields);
}

/** V81-S1: 1 to 1,000 text styles, each `id`, `name` and a typography. */
function readTextStyles(value: unknown, path: Path): NamedTextStyle[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_TEXT_STYLES) {
    invalid(path);
  }
  return readArray(value, path, (entry, entryPath) => {
    const keys = TYPOGRAPHY_KEYS.filter(
      (key) =>
        !OPTIONAL_TYPOGRAPHY_KEYS.has(key) || (isPlainObject(entry) && Object.hasOwn(entry, key)),
    );
    const record = readRecord(entry, ['id', 'name', ...keys], entryPath);
    const id = readIdV2(record.id, [...entryPath, 'id']);
    const name = readTableName(record.name, [...entryPath, 'name']);
    const fields = Object.fromEntries(
      keys.map((key) => [key, readTypographyField(key, record[key], [...entryPath, key])]),
    );
    return { id, name, ...typographyFrom(fields) };
  });
}

/** V88-S1: 1 to 1,000 effect styles, each `id`, `name` and one or more effects. */
function readEffectStyles(value: unknown, path: Path): EffectStyle[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_EFFECT_STYLES) {
    invalid(path);
  }
  return readArray(value, path, (entry, entryPath) => {
    const record = readRecord(entry, ['id', 'name', 'effects'], entryPath);
    const id = readIdV2(record.id, [...entryPath, 'id']);
    const name = readTableName(record.name, [...entryPath, 'name']);
    const at = [...entryPath, 'effects'];
    const effects = readEffects(record.effects, at, EFFECT_KINDS_V8);
    if (effects.length === 0) invalid(at);
    return { id, name, effects };
  });
}

/**
 * V88-E2: a style's effect list from a command, normalized, or why not: `limit` for more than
 * MAX_EFFECTS entries or a second blur of a kind, else the pointer of the bad part in the list.
 */
export function validateStyleEffects(
  value: unknown,
): readonly Effect[] | Readonly<{ bad: 'limit' } | { bad: 'field'; path: string }> {
  if (!Array.isArray(value) || value.length === 0) return { bad: 'field', path: '' };
  if (value.length > MAX_EFFECTS) return { bad: 'limit' };
  try {
    return readEffects(value, [], EFFECT_KINDS_V8);
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    // `readEffects` refuses a well-formed entry as a whole only for the blur limit.
    const { path } = error;
    if (path.length === 1 && isPlainObject(value[Number(path[0])])) return { bad: 'limit' };
    return { bad: 'field', path: pointer(path) };
  }
}

/** V138-C-S1: 1 to 1,000 grid styles, each `id`, `name` and one or more grids. */
function readGridStyles(value: unknown, path: Path): GridStyle[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_GRID_STYLES) {
    invalid(path);
  }
  return readArray(value, path, (entry, entryPath) => {
    const record = readRecord(entry, ['id', 'name', 'grids'], entryPath);
    const id = readIdV2(record.id, [...entryPath, 'id']);
    const name = readTableName(record.name, [...entryPath, 'name']);
    const at = [...entryPath, 'grids'];
    const grids = readLayoutGrids(record.grids, at);
    if (grids.length === 0) invalid(at);
    return { id, name, grids };
  });
}

/**
 * V138-C-E1: a style's grid list from a command, normalized, or the pointer of its bad part, `''`
 * for a value that is no list, an empty one or one of more than MAX_LAYOUT_GRIDS grids.
 */
export function validateStyleGrids(
  value: unknown,
): readonly LayoutGrid[] | Readonly<{ bad: string }> {
  try {
    const grids = readLayoutGrids(value, []);
    return grids.length === 0 ? { bad: '' } : grids;
  } catch (error) {
    if (error instanceof Failure) return { bad: pointer(error.path) };
    throw error;
  }
}

const VARIABLE_TYPES: readonly Variable['type'][] = ['color', 'number', 'string', 'boolean'];

/**
 * V39-S2: exactly `modes, mode, items`; 1 to 16 modes (`id, name`), 1 to 1,000 variables (`id,
 * name, type, values`), each `values` exactly one key per mode, read in code-unit key order.
 * Whether `mode` names a mode is checked with the IDs (V39-S6 (3)), and what an alias names after
 * that (`checkAliases`).
 */
function readVariables(value: unknown, path: Path): VariableSet {
  const record = readRecord(value, ['modes', 'mode', 'items'], path);
  const modesPath = [...path, 'modes'];
  if (
    !Array.isArray(record.modes) ||
    record.modes.length === 0 ||
    record.modes.length > MAX_VARIABLE_MODES
  ) {
    invalid(modesPath);
  }
  const modes = readArray(record.modes, modesPath, (entry, entryPath) => {
    const mode = readRecord(entry, ['id', 'name'], entryPath);
    return {
      id: readIdV2(mode.id, [...entryPath, 'id']),
      name: readTableName(mode.name, [...entryPath, 'name']),
    };
  });
  const mode = readIdV2(record.mode, [...path, 'mode']);
  const itemsPath = [...path, 'items'];
  if (
    !Array.isArray(record.items) ||
    record.items.length === 0 ||
    record.items.length > MAX_VARIABLES
  ) {
    invalid(itemsPath);
  }
  const modeIds = modes.map((entry) => entry.id);
  const items = readArray(record.items, itemsPath, (entry, entryPath): Variable => {
    const item = readRecord(entry, ['id', 'name', 'type', 'values'], entryPath);
    const id = readIdV2(item.id, [...entryPath, 'id']);
    const name = readTableName(item.name, [...entryPath, 'name']);
    const type = readEnum(item.type, VARIABLE_TYPES, [...entryPath, 'type']);
    const valuesPath = [...entryPath, 'values'];
    if (!isPlainObject(item.values)) invalid(valuesPath);
    const values = item.values;
    const keys = Object.keys(values).sort(compareUnits);
    if (keys.length !== modeIds.length || modeIds.some((key) => !Object.hasOwn(values, key))) {
      invalid(valuesPath);
    }
    const read = <T>(own: (value: unknown, path: Path) => T): Record<string, T | VariableAlias> =>
      Object.fromEntries(
        keys.map((key) => {
          const at = [...valuesPath, key];
          return [key, readAlias(values[key], at) ?? own(values[key], at)];
        }),
      );
    switch (type) {
      case 'color':
        return { id, name, type, values: read(readColor) };
      case 'number':
        return { id, name, type, values: read((own, at) => readNumber(own, at)) };
      case 'string':
        return { id, name, type, values: read(readWords) };
      case 'boolean':
        return { id, name, type, values: read(readBoolean) };
    }
  });
  return { modes, mode, items };
}

/** V147-S1: a string that a text layer may hold as its whole text. */
export function isTextValue(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_TEXT_LENGTH && isValidRunText(value);
}

function readWords(value: unknown, path: Path): string {
  if (!isTextValue(value)) invalid(path);
  return value;
}

/** V138-A-S1: an object with `alias` is exactly `{ alias }` with a valid ID; null without it. */
function readAlias(value: unknown, path: Path): VariableAlias | null {
  if (!isPlainObject(value) || !Object.hasOwn(value, 'alias')) return null;
  if (!hasExactKeys(value, ['alias'])) invalid(path);
  return { alias: readBindingId(value.alias, path) };
}

/**
 * V138-A-S1: for each variable in table order and each mode in mode order, an alias names a
 * variable, of the same type, and its chain in that mode is no loop.
 */
function checkAliases(set: VariableSet): void {
  const types = new Map(set.items.map((item) => [item.id, item.type]));
  set.items.forEach(({ id, type, values }, index) => {
    for (const { id: mode } of set.modes) {
      const value = values[mode]!;
      if (!isVariableAlias(value)) continue;
      const path = ['variables', 'items', index, 'values', mode];
      const target = types.get(value.alias);
      if (target === undefined) throw new Failure('document.dangling-reference', path);
      const loops = variableFailure(variableOutcomes(set, mode).get(id)!) === 'loop';
      if (target !== type || loops) invalid(path);
    }
  });
}

function compareUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const EFFECT_KINDS_V7: readonly Effect['kind'][] = ['dropShadow', 'layerBlur'];
const EFFECT_KINDS_V8: readonly Effect['kind'][] = [
  ...EFFECT_KINDS_V7,
  'innerShadow',
  'backgroundBlur',
];

/**
 * E41-S2, S3 and V36-S1, S2 in key order: at most MAX_EFFECTS entries (at `effects`), each `kind`
 * first (one of `kinds`), then a shadow's `visible, color, offsetX, offsetY, radius` or a blur's
 * `visible, radius`; a second layer blur or background blur fails at its own index.
 */
function readEffects(value: unknown, path: Path, kinds: readonly Effect['kind'][]): Effect[] {
  if (!Array.isArray(value) || value.length > MAX_EFFECTS) invalid(path);
  const blurs = { layerBlur: 0, backgroundBlur: 0 };
  return readArray(value, path, (entry, entryPath): Effect => {
    if (!isPlainObject(entry)) invalid(entryPath);
    const kind = readEnum(entry.kind, kinds, [...entryPath, 'kind']);
    if (kind === 'layerBlur' || kind === 'backgroundBlur') {
      const record = readRecord(entry, ['kind', 'visible', 'radius'], entryPath);
      blurs[kind] += 1;
      if (blurs[kind] > 1) invalid(entryPath);
      return {
        kind,
        visible: readBoolean(record.visible, [...entryPath, 'visible']),
        radius: readNumber(record.radius, [...entryPath, 'radius'], 0, MAX_EFFECT_RADIUS),
      };
    }
    // V109-S1: the optional `spread`, after `radius`, at v8 only; 0 normalizes to no key.
    const spreads = kinds === EFFECT_KINDS_V8 && Object.hasOwn(entry, 'spread');
    const record = readRecord(
      entry,
      ['kind', 'visible', 'color', 'offsetX', 'offsetY', 'radius', ...(spreads ? ['spread'] : [])],
      entryPath,
    );
    const spread = () =>
      spreads
        ? readNumber(record.spread, [...entryPath, 'spread'], -MAX_EFFECT_SPREAD, MAX_EFFECT_SPREAD)
        : 0;
    return {
      kind,
      visible: readBoolean(record.visible, [...entryPath, 'visible']),
      color: readColor(record.color, [...entryPath, 'color']),
      offsetX: readNumber(
        record.offsetX,
        [...entryPath, 'offsetX'],
        -MAX_EFFECT_OFFSET,
        MAX_EFFECT_OFFSET,
      ),
      offsetY: readNumber(
        record.offsetY,
        [...entryPath, 'offsetY'],
        -MAX_EFFECT_OFFSET,
        MAX_EFFECT_OFFSET,
      ),
      radius: readNumber(record.radius, [...entryPath, 'radius'], 0, MAX_EFFECT_RADIUS),
      ...spreadField(spread()),
    };
  });
}

const spreadField = (spread: number) => (spread === 0 ? {} : { spread });

/** V67-S1: the node types with `flipX` and `flipY`. */
function takesFlip(type: string): boolean {
  return type === 'text' || type === 'instance';
}

/** One node's fields before `effects`; typed as v6 whatever the schema. */
function readNodeFields(
  key: string,
  value: unknown,
  path: Path,
  schema: Schema,
): NodeV6 | SymbolSetNodeV6 | BooleanNodeV6 | SectionNodeV6 {
  if (!isPlainObject(value)) invalid(path);
  const type = readEnum(value.type, schema.types, [...path, 'type']);
  const typeKeys =
    type === 'instance' && schema.overrides === 'read' ? INSTANCE_KEYS_V5 : NODE_KEYS_V8[type];
  const keys: string[] = [...typeKeys];
  // V38-S2: `layoutGrids` is optional, after `stroke` and before `effects`.
  if (
    schema.layout === 'read' &&
    (type === 'frame' || type === 'symbol') &&
    Object.hasOwn(value, 'layoutGrids')
  ) {
    keys.push('layoutGrids');
  }
  // V131-S1: a path's optional `shape`, after `path`.
  const shaped = schema.shapes === 'read' && type === 'path' && Object.hasOwn(value, 'shape');
  if (shaped) keys.push('shape');
  // V86-S1: `moreStrokes` is optional, after `stroke`.
  const listed =
    schema.strokeAlign === 'read' && keys.includes('stroke') && Object.hasOwn(value, 'moreStrokes');
  if (listed) keys.push('moreStrokes');
  // V168-S2: a path's optional line ends, after `moreStrokes`.
  const ended = (['startArrow', 'endArrow'] as const).filter(
    (field) => schema.arrows === 'read' && type === 'path' && Object.hasOwn(value, field),
  );
  keys.push(...ended);
  // V70-S3 and S4: a text's optional keys, after `lineHeight`.
  if (schema.textStyles === 'read' && type === 'text') {
    keys.push(
      ...[
        'lineHeightPx',
        'verticalAlign',
        'paragraphs',
        'paragraphSpacing',
        'truncate',
        'maxLines',
      ].filter((key) => Object.hasOwn(value, key)),
    );
  }
  if (schema.effects === 'read') keys.push('effects');
  // V31-S1: the optional `locked` key at v8, after every other field.
  if (schema.effects === 'read' && schema.locked === 'read' && Object.hasOwn(value, 'locked')) {
    keys.push('locked');
  }
  // V67-S2: a text's and an instance's flips, after `locked`.
  if (schema.flips === 'read' && takesFlip(type)) {
    keys.push(...FLIP_KEYS.filter((key) => Object.hasOwn(value, key)));
  }
  // V-37: a symbol's `variant` and an instance's `overrides`, after the flips.
  const optionalKey = type === 'symbol' ? 'variant' : type === 'instance' ? 'overrides' : null;
  if (schema.variants === 'read' && optionalKey !== null && Object.hasOwn(value, optionalKey)) {
    keys.push(optionalKey);
  }
  const record = readRecord(value, keys, path);
  if (!isValidId(key) || record.id !== key) invalid([...path, 'id']);
  const base = {
    id: key,
    name: readString(record.name, [...path, 'name']),
    parent: readIdV2(record.parent, [...path, 'parent']),
    frame: readFrame(record.frame, [...path, 'frame']),
    rotation: normalizeRotation(readNumber(record.rotation, [...path, 'rotation'])),
    constraints: readConstraints(record.constraints, [...path, 'constraints']),
    opacity: readNumber(record.opacity, [...path, 'opacity'], 0, 1),
    visible: readBoolean(record.visible, [...path, 'visible']),
  };
  // Container opacity other than 1 (M1-S5, and M7-S4 for an instance) is lifted at v6 (M4
  // contract, M4-L1 and M4-S5); an input below v6 still fails, since no build wrote one (M4-M2).
  if (
    schema.containerOpacity === 'one' &&
    (isContainerType(type) || type === 'instance') &&
    base.opacity !== 1
  ) {
    invalid([...path, 'opacity']);
  }
  const readers = strokeReaders(schema);
  const fill = () => readNullable(record.fill, [...path, 'fill'], readers.fill);
  const strokes = (reader: Readers['shape'] | Readers['path']) => {
    const stroke = readNullable(record.stroke, [...path, 'stroke'], reader) as Stroke | null;
    if (!listed) return { stroke };
    const at = [...path, 'moreStrokes'];
    const moreStrokes = readMoreStrokes(record.moreStrokes, at);
    if (moreStrokes.length === 0) return { stroke };
    if (stroke === null) invalid(at);
    return { stroke, moreStrokes };
  };
  const shapeStrokes = () => strokes(readers.shape);
  const pathStrokes = () => strokes(readers.path);
  const arrow = (field: 'startArrow' | 'endArrow') =>
    readEnum(record[field], schema.arrows === 'read' ? ARROWS : OLDER_ARROWS, [...path, field]);
  const pathArrows = (): Pick<PathNodeV8, 'startArrow' | 'endArrow'> =>
    // V168-S2: `none` is the default and is dropped.
    Object.fromEntries(
      ended.flatMap((field) => {
        const kind = arrow(field);
        return kind === 'none' ? [] : [[field, kind]];
      }),
    );
  const children = () =>
    readArray(record.children, [...path, 'children'], (entry, entryPath) =>
      readIdV2(entry, entryPath),
    );
  switch (type) {
    case 'rectangle':
      return {
        ...base,
        type,
        cornerRadii: readTuple4(record.cornerRadii, [...path, 'cornerRadii'], 0, Infinity),
        fill: fill(),
        ...shapeStrokes(),
      };
    case 'ellipse':
      return {
        ...base,
        type,
        fill: fill(),
        ...shapeStrokes(),
      };
    case 'line':
      return {
        ...base,
        type,
        points: readTuple4(record.points, [...path, 'points'], 0, 1),
        ...pathStrokes(),
        startArrow: arrow('startArrow'),
        endArrow: arrow('endArrow'),
      };
    case 'path':
      return {
        ...base,
        type,
        path: readPathData(record.path, [...path, 'path']),
        ...(shaped ? { shape: readShapeRecipe(record.shape, [...path, 'shape']) } : {}),
        fill: fill(),
        ...pathStrokes(),
        ...pathArrows(),
      };
    case 'custom':
      return {
        ...base,
        type,
        customType: readId(record.customType, [...path, 'customType']),
        data: readJson(record.data, [...path, 'data']),
        fill: fill(),
        ...pathStrokes(),
      };
    case 'group':
    case 'maskGroup':
      return { ...base, type, children: children() };
    case 'boolean':
      return {
        ...base,
        type,
        op: readEnum(record.op, BOOLEAN_OPS, [...path, 'op']),
        children: children(),
        fill: fill(),
        ...pathStrokes(),
      };
    case 'frame':
    case 'symbol':
    case 'symbolSet':
    case 'section': {
      const container = {
        ...base,
        type,
        children: children(),
        fill: fill(),
        ...shapeStrokes(),
      };
      if (!keys.includes('layoutGrids')) return container;
      const layoutGrids = readLayoutGrids(record.layoutGrids, [...path, 'layoutGrids']);
      return layoutGrids.length === 0
        ? container
        : ({ ...container, layoutGrids } as unknown as NodeV6);
    }
    case 'instance': {
      const symbol = readIdV2(record.symbol, [...path, 'symbol']);
      // Before v5 the node has no overrides; the result is typed by the caller's version.
      if (schema.overrides === 'none') return { ...base, type, symbol } as unknown as NodeV6;
      const textOverrides =
        schema.overrides === 'read'
          ? readOverrides(
              record.textOverrides,
              [...path, 'textOverrides'],
              schema.textStyles === 'read',
              schema.nesting === 'read',
            )
          : {};
      return { ...base, type, symbol, textOverrides };
    }
    case 'text': {
      const runs = readRuns(record.runs, [...path, 'runs'], schema.textStyles === 'read');
      return {
        ...base,
        type,
        runs,
        sizing: readEnum(record.sizing, SIZINGS, [...path, 'sizing']),
        align: readEnum(record.align, ALIGNS, [...path, 'align']),
        letterSpacing: readNumber(
          record.letterSpacing,
          [...path, 'letterSpacing'],
          ...LETTER_SPACING,
        ),
        lineHeight: readNumber(record.lineHeight, [...path, 'lineHeight'], ...LINE_HEIGHT),
        ...readTextLayoutStyles(record, runs, path),
      };
    }
  }
}

function readPage(value: unknown, path: Path, schema: Schema): PageV8 {
  const keys = ['id', 'name', 'children'];
  // V38-S1 and V41-S3: the optional page keys, read only at v8 (unknown, so refused, before).
  if (schema.layout === 'read' && isPlainObject(value)) {
    for (const key of ['guides', 'background', 'grid']) {
      if (Object.hasOwn(value, key)) keys.push(key);
    }
  }
  const record = readRecord(value, keys, path);
  let page: PageV8 = {
    id: readIdV2(record.id, [...path, 'id']),
    name: readString(record.name, [...path, 'name']),
    children: readArray(record.children, [...path, 'children'], (entry, entryPath) =>
      readIdV2(entry, entryPath),
    ),
  };
  if (keys.includes('guides')) {
    const guides = readGuides(record.guides, [...path, 'guides']);
    if (guides.length > 0) page = { ...page, guides };
  }
  if (keys.includes('background')) {
    page = { ...page, background: readPageBackground(record.background, [...path, 'background']) };
  }
  if (keys.includes('grid')) page = { ...page, grid: readPageGrid(record.grid, [...path, 'grid']) };
  return page;
}

/** V41-S1: an opaque colour (`a` exactly 1). */
function readPageBackground(value: unknown, path: Path): Color {
  const color = readColor(value, path);
  if (color.a !== 1) invalid([...path, 'a']);
  return color;
}

/** V41-S2: `size` in (0, MAX_GRID_SIZE], then `color`. */
function readPageGrid(value: unknown, path: Path): PageGrid {
  const record = readRecord(value, ['size', 'color'], path);
  const size = readNumber(record.size, [...path, 'size'], 0, MAX_GRID_SIZE);
  if (size === 0) invalid([...path, 'size']);
  return { size, color: readColor(record.color, [...path, 'color']) };
}

/** The result of `validatePageBackground` and `validatePageGrid`. */
export type PageCanvasResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: 'document.invalid-field'; path: string }>;

function validateWith<T>(read: (value: unknown, path: Path) => T, value: unknown) {
  try {
    return { ok: true, value: read(value, []) } as const;
  } catch (error) {
    if (error instanceof Failure) {
      return { ok: false, code: 'document.invalid-field', path: pointer(error.path) } as const;
    }
    throw error;
  }
}

/** V41-S3: a page background with the rules of `validateDocument`; `path` is relative to it. */
export function validatePageBackground(value: unknown): PageCanvasResult<Color> {
  return validateWith(readPageBackground, value);
}

/** V41-S3: a page grid with the rules of `validateDocument`; `path` is relative to it. */
export function validatePageGrid(value: unknown): PageCanvasResult<PageGrid> {
  return validateWith(readPageGrid, value);
}

/** V131-S1: a path's `shape` with the rules of `validateDocument`; `path` is relative to it. */
export function validateShapeRecipe(value: unknown): PageCanvasResult<ShapeRecipe> {
  return validateWith(readShapeRecipe, value);
}

/**
 * V165-S1: a node's `exportSettings` with the rules of `validateDocument`, its rows without the
 * keys that have their default; an empty list is accepted. `path` is relative to it.
 */
export function validateExportSettings(value: unknown): PageCanvasResult<readonly ExportSetting[]> {
  return validateWith(readExportSettings, value);
}

const GUIDE_AXES: readonly Guide['axis'][] = ['x', 'y'];
const BAND_ALIGNS: readonly BandLayoutGrid['align'][] = ['stretch', 'start', 'center', 'end'];

/** V38-S1: at most MAX_GUIDES guides, each `axis, value`. */
function readGuides(value: unknown, path: Path): Guide[] {
  if (!Array.isArray(value) || value.length > MAX_GUIDES) invalid(path);
  return readArray(value, path, (entry, entryPath) => {
    const record = readRecord(entry, ['axis', 'value'], entryPath);
    return {
      axis: readEnum(record.axis, GUIDE_AXES, [...entryPath, 'axis']),
      value: readNumber(record.value, [...entryPath, 'value'], -MAX_GUIDE_VALUE, MAX_GUIDE_VALUE),
    };
  });
}

/** V38-S2: at most MAX_LAYOUT_GRIDS grids in their key order. */
function readLayoutGrids(value: unknown, path: Path): LayoutGrid[] {
  if (!Array.isArray(value) || value.length > MAX_LAYOUT_GRIDS) invalid(path);
  return readArray(value, path, (entry, entryPath): LayoutGrid => {
    if (!isPlainObject(entry)) invalid(entryPath);
    const type = readEnum(entry.type, LAYOUT_GRID_TYPES, [...entryPath, 'type']);
    if (type === 'grid') {
      const record = readRecord(entry, ['type', 'size', 'color', 'visible'], entryPath);
      const size = readNumber(record.size, [...entryPath, 'size'], 0, MAX_GRID_SIZE);
      if (size === 0) invalid([...entryPath, 'size']);
      return {
        type,
        size,
        color: readColor(record.color, [...entryPath, 'color']),
        visible: readBoolean(record.visible, [...entryPath, 'visible']),
      };
    }
    const record = readRecord(
      entry,
      ['type', 'count', 'align', 'size', 'gutter', 'offset', 'color', 'visible'],
      entryPath,
    );
    const count = readNumber(record.count, [...entryPath, 'count'], 1, MAX_GRID_COUNT);
    if (!Number.isInteger(count)) invalid([...entryPath, 'count']);
    const align = readEnum(record.align, BAND_ALIGNS, [...entryPath, 'align']);
    const size = readNumber(record.size, [...entryPath, 'size'], 0, MAX_GRID_VALUE);
    if (size === 0) invalid([...entryPath, 'size']);
    return {
      type,
      count,
      align,
      size,
      gutter: readNumber(record.gutter, [...entryPath, 'gutter'], 0, MAX_GRID_VALUE),
      offset: readNumber(record.offset, [...entryPath, 'offset'], 0, MAX_GRID_VALUE),
      color: readColor(record.color, [...entryPath, 'color']),
      visible: readBoolean(record.visible, [...entryPath, 'visible']),
    };
  });
}

const LAYOUT_GRID_TYPES: readonly LayoutGrid['type'][] = ['grid', 'columns', 'rows'];

/** The result of `validateGuides`. */
export type GuidesResult =
  | Readonly<{ ok: true; guides: readonly Guide[] }>
  | Readonly<{ ok: false; code: 'document.invalid-field'; path: string }>;

/**
 * Validates a page's guides with the rules of `validateDocument` (V38-S1), for the `setGuides`
 * command; `path` is relative to the array.
 */
export function validateGuides(value: unknown): GuidesResult {
  try {
    return { ok: true, guides: readGuides(value, []) };
  } catch (error) {
    if (error instanceof Failure) {
      return { ok: false, code: 'document.invalid-field', path: pointer(error.path) };
    }
    throw error;
  }
}

/** A document's `id`, `pages` and `nodes`, typed as those of `D` (v8 unless migrating). */
type Tree<D extends { pages: unknown; nodes: unknown } = DocumentV8> = Readonly<{
  id: string;
  /** V-39: present only when read at v8 and given. */
  colorStyles?: readonly ColorStyle[];
  textStyles?: readonly NamedTextStyle[];
  effectStyles?: readonly EffectStyle[];
  gridStyles?: readonly GridStyle[];
  variables?: VariableSet;
  pages: D['pages'];
  nodes: D['nodes'];
}>;

/** A v8 document read with the schema of its source version (an older one when migrating). */
function readDocumentV8(value: Record<string, unknown>, schema: Schema): DocumentV8 {
  const { id, colorStyles, textStyles, effectStyles, gridStyles, variables, pages, nodes } =
    readTree(value, schema, true);
  // V32-M1: absent stays absent, which means no images.
  const images =
    schema.images === 'read' && Object.hasOwn(value, 'images')
      ? readImages(value.images, ['images'])
      : undefined;
  checkImageKeys(nodes, images);
  return {
    schemaVersion: 8,
    id,
    ...(colorStyles === undefined ? {} : { colorStyles }),
    ...(textStyles === undefined ? {} : { textStyles }),
    ...(effectStyles === undefined ? {} : { effectStyles }),
    ...(gridStyles === undefined ? {} : { gridStyles }),
    ...(variables === undefined ? {} : { variables }),
    pages,
    nodes,
    ...(images === undefined ? {} : { images }),
  };
}

const IMAGE_KEY = /^[0-9a-f]{64}$/u;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/u;
const IMAGE_MIME_TYPES: readonly ImageMimeType[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
];
const IMAGE_ASSET_KEYS = ['mimeType', 'width', 'height', 'data'] as const;

/**
 * V32-M1, M2: the image table, keys in code unit order. Each key is 64 lowercase hex characters
 * (not re-hashed); each asset has exactly `mimeType`, `width`, `height`, `data`; the base64 is
 * checked for alphabet, padding and length, and only its first 16 bytes are decoded, for the
 * format's magic bytes. The decoded sizes are bounded per asset and for the table.
 */
/** Tables `readImages` returned, which `validateFragmentTree` may take without re-reading. */
const VALIDATED_TABLES = new WeakSet<object>();

function readImages(value: unknown, path: Path): Record<string, ImageAsset> {
  if (!isPlainObject(value)) invalid(path);
  const images: Record<string, ImageAsset> = {};
  let total = 0;
  for (const key of Object.keys(value).sort(compareKeys)) {
    const assetPath = [...path, key];
    if (!IMAGE_KEY.test(key)) invalid(assetPath);
    const record = readRecord(value[key], IMAGE_ASSET_KEYS, assetPath);
    const mimeType = record.mimeType as ImageMimeType;
    if (!IMAGE_MIME_TYPES.includes(mimeType)) invalid([...assetPath, 'mimeType']);
    const width = readImageSide(record.width, [...assetPath, 'width']);
    const height = readImageSide(record.height, [...assetPath, 'height']);
    if (width * height > MAX_IMAGE_PIXELS) invalid([...assetPath, 'height']);
    const dataPath = [...assetPath, 'data'];
    const data = readString(record.data, dataPath);
    const bytes = base64Length(data);
    if (bytes === null || bytes === 0 || bytes > MAX_IMAGE_BYTES) invalid(dataPath);
    if (!hasImageMagic(mimeType, data)) invalid(dataPath);
    total += bytes;
    if (total > MAX_IMAGE_TABLE_BYTES) invalid(assetPath);
    images[key] = { mimeType, width, height, data };
  }
  VALIDATED_TABLES.add(images);
  return images;
}

/**
 * V32-E1: one asset of the image table checked with the rules of `parseDocument` (V32-M1, M2) for
 * its key and fields, or null. The returned asset is a normalized copy.
 */
export function validateImageAsset(key: unknown, value: unknown): ImageAsset | null {
  if (typeof key !== 'string') return null;
  try {
    const table = readImages(Object.fromEntries([[key, value]]), []);
    return Object.hasOwn(table, key) ? table[key]! : null;
  } catch (error) {
    if (error instanceof Failure) return null;
    throw error;
  }
}

/**
 * V32-M2: the decoded size in bytes of an asset's base64 `data`, which must already be valid (a
 * parsed document's or a command's checked asset); other strings give a meaningless size.
 */
export function imageDataBytes(data: string): number {
  // From the length and padding only: callers pass data a parse or command already validated.
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.max(0, (data.length / 4) * 3 - padding);
}

function readImageSide(value: unknown, path: Path): number {
  const side = readNumber(value, path, 1, MAX_IMAGE_SIDE);
  if (!Number.isInteger(side)) invalid(path);
  return side;
}

/** The decoded length of padded standard base64, or null when the text is not such base64. */
function base64Length(data: string): number | null {
  if (data.length % 4 !== 0 || !BASE64.test(data)) return null;
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return (data.length / 4) * 3 - padding;
}

const BASE64_DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Decodes padded standard base64 already checked by `base64Length` (the model has no DOM). */
function decodeBase64(data: string): number[] {
  const bytes: number[] = [];
  for (let index = 0; index + 4 <= data.length; index += 4) {
    const digits = [...data.slice(index, index + 4)].map((char) =>
      char === '=' ? 0 : BASE64_DIGITS.indexOf(char),
    );
    const value = (digits[0]! << 18) | (digits[1]! << 12) | (digits[2]! << 6) | digits[3]!;
    bytes.push((value >> 16) & 0xff);
    if (data[index + 2] !== '=') bytes.push((value >> 8) & 0xff);
    if (data[index + 3] !== '=') bytes.push(value & 0xff);
  }
  return bytes;
}

/** V32-M2: the first bytes of the decoded data match the format. */
function hasImageMagic(mimeType: ImageMimeType, data: string): boolean {
  const head = decodeBase64(data.slice(0, 24));
  const byte = (index: number) => head[index] ?? -1;
  const text = (from: number, to: number) =>
    String.fromCharCode(...head.slice(from, Math.min(to, head.length)));
  switch (mimeType) {
    case 'image/png':
      return byte(0) === 0x89 && text(1, 4) === 'PNG';
    case 'image/jpeg':
      return byte(0) === 0xff && byte(1) === 0xd8 && byte(2) === 0xff;
    case 'image/gif':
      return text(0, 4) === 'GIF8';
    case 'image/webp':
      return text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP';
  }
}

function compareKeys(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * The document rules in the M7 contract's section 2 order: fields, ownership, M7-S2, the cycle
 * walk with the base tree depth, V122-S2, M7-S3 (V122-S1) together with V37-S1, V37-S2, the M7-T3 override keys with
 * V37-S3, V122-P1 to P3, the M7-S5 tree depth, then the group and mask rules.
 * `references` false skips only M7-S2, the override keys (M7-T3 and V37-S3) and M7-S5, for
 * `validateFragmentTree`.
 */
function readTree(value: Record<string, unknown>, schema: Schema, references: boolean): Tree {
  // V39-S1, S2, V81-S1, V88-S1 and V138-C-S1: a v8 document (not a fragment) may add its tables.
  const optional =
    schema.tables === 'read' && references && isPlainObject(value)
      ? (['colorStyles', 'textStyles', 'effectStyles', 'gridStyles', 'variables'] as const).filter(
          (key) => Object.hasOwn(value, key),
        )
      : [];
  // V32-M1: a v8 document may carry `images`, which `readDocumentV8` reads.
  const images = schema.images === 'read' && isPlainObject(value) && Object.hasOwn(value, 'images');
  const record = readRecord(
    value,
    ['schemaVersion', 'id', ...optional, 'pages', 'nodes', ...(images ? ['images'] : [])],
    [],
  );
  const id = readIdV2(record.id, ['id']);
  if (!Array.isArray(record.pages) || record.pages.length === 0) invalid(['pages']);
  const pages = readArray(record.pages, ['pages'], (entry, entryPath) =>
    readPage(entry, entryPath, schema),
  );
  if (!isPlainObject(record.nodes)) invalid(['nodes']);
  const entries = Object.entries(record.nodes).map(
    ([key, node]) => [key, readNode(key, node, ['nodes', key], schema)] as const,
  );
  const nodes: Record<string, NodeV8> = Object.fromEntries(entries);

  const pageIds = new Set<string>();
  pages.forEach((page, index) => {
    if (pageIds.has(page.id)) throw new Failure('document.duplicate-id', ['pages', index, 'id']);
    if (Object.hasOwn(nodes, page.id))
      throw new Failure('document.duplicate-id', ['nodes', page.id]);
    pageIds.add(page.id);
  });

  // Every node sits in exactly one children list, the one its parent owns.
  const owner = new Map<string, string>();
  const claim = (ownerId: string, list: readonly string[], listPath: Path) => {
    list.forEach((child, index) => {
      if (!Object.hasOwn(nodes, child) || owner.has(child)) {
        throw new Failure('document.dangling-reference', [...listPath, index]);
      }
      owner.set(child, ownerId);
    });
  };
  pages.forEach((page, index) => claim(page.id, page.children, ['pages', index, 'children']));
  for (const [key, node] of entries) {
    if ('children' in node) claim(key, node.children, ['nodes', key, 'children']);
  }
  for (const [key, node] of entries) {
    if (!pageIds.has(node.parent) && !Object.hasOwn(nodes, node.parent)) {
      throw new Failure('document.dangling-reference', ['nodes', key, 'parent']);
    }
    if (owner.get(key) !== node.parent) {
      throw new Failure('document.dangling-reference', ['nodes', key, 'parent']);
    }
  }

  // M7-S2: an instance names a symbol of this document, on any page.
  if (references) {
    for (const [key, node] of entries) {
      if (node.type !== 'instance') continue;
      const target = Object.hasOwn(nodes, node.symbol) ? nodes[node.symbol]! : undefined;
      if (target === undefined) {
        throw new Failure('document.dangling-reference', ['nodes', key, 'symbol']);
      }
      if (target.type !== 'symbol') {
        throw new Failure('document.invalid-symbol', ['nodes', key, 'symbol']);
      }
    }
  }

  // Walk down from the pages: a node never reached is on a parent cycle. The walk is iterative
  // and bounds the container depth, so later tree algorithms are bounded too. It also records
  // each node's depth and its innermost symbol ancestor, for V122-S2, M7-S3 and M7-S5.
  const reached = new Set<string>();
  const depthOf = new Map<string, number>();
  const symbolAbove = new Map<string, string>();
  const setAbove = new Set<string>();
  const stack: [string, number, string | null, boolean][] = [];
  for (const page of pages) for (const child of page.children) stack.push([child, 0, null, false]);
  while (stack.length > 0) {
    const [key, depth, above, inSet] = stack.pop()!;
    reached.add(key);
    depthOf.set(key, depth);
    if (above !== null) symbolAbove.set(key, above);
    if (inSet) setAbove.add(key);
    const node = nodes[key]!;
    if (depth > MAX_TREE_DEPTH) invalid(['nodes', key, 'parent']);
    if ('children' in node) {
      const inner = node.type === 'symbol' ? key : above;
      const innerSet = inSet || node.type === 'symbolSet';
      for (const child of node.children) stack.push([child, depth + 1, inner, innerSet]);
    }
  }
  for (const [key] of entries) {
    if (!reached.has(key)) throw new Failure('document.cyclic-parent', ['nodes', key, 'parent']);
  }

  // V174-S2: a section sits on a page or in a section.
  for (const [key, node] of entries) {
    if (node.type !== 'section' || pageIds.has(node.parent)) continue;
    if (nodes[node.parent]!.type !== 'section') invalid(['nodes', key, 'parent']);
  }

  // V122-S1: an instance may sit inside a symbol in a v8 document; below v8 M7-S3 holds. S2: no
  // symbol then reaches itself through the instances it holds, in map order.
  const nesting = schema.nesting === 'read';
  const held = entries.flatMap(([key, node]) => {
    const holder = symbolAbove.get(key);
    if (node.type !== 'instance' || holder === undefined) return [];
    const target = Object.hasOwn(nodes, node.symbol) ? nodes[node.symbol] : undefined;
    return target?.type === 'symbol' ? [{ key, holder, target: node.symbol }] : [];
  });
  // V122-S2 reads the components of overrides too, an instance's own `symbol` first.
  const stored = entries.flatMap(([key, node]) => {
    const holder = symbolAbove.get(key);
    if (node.type !== 'instance' || holder === undefined) return [];
    return storedReferences(node).map(({ target, field }) => ({
      holder,
      target,
      at: ['nodes', key, ...field],
    }));
  });
  const cyclic = nesting ? cyclicReference(stored) : null;
  if (cyclic !== null) throw new Failure('document.symbol-cycle', cyclic.at);

  // M7-S3: no symbol inside a symbol. A text node may be (M7-T1). V37-S1, in the same pass: a set
  // holds only symbols and is never inside a symbol or a set.
  for (const [key, node] of entries) {
    if (node.type === 'symbolSet') {
      if (symbolAbove.has(key) || setAbove.has(key)) {
        throw new Failure('document.invalid-symbol', ['nodes', key, 'parent']);
      }
      if (node.children.length === 0) invalid(['nodes', key, 'children']);
      for (const child of node.children) {
        if (nodes[child]!.type !== 'symbol') {
          throw new Failure('document.invalid-symbol', ['nodes', child, 'parent']);
        }
      }
      continue;
    }
    const nested = node.type === 'symbol' || (node.type === 'instance' && !nesting);
    if (nested && symbolAbove.has(key)) {
      throw new Failure('document.invalid-symbol', ['nodes', key, 'parent']);
    }
  }

  // V37-S2: variants of a set's symbols, then none outside a set.
  for (const [, node] of entries) {
    if (node.type === 'symbolSet') readSetVariants(node.children, nodes);
  }
  for (const [key, node] of entries) {
    if (node.type === 'symbol' && node.variant !== undefined && !setAbove.has(key)) {
      invalid(['nodes', key, 'variant']);
    }
  }

  // M7-T3: each override key names a text node of the instance's source subtree.
  if (references) {
    for (const [key, node] of entries) {
      if (node.type !== 'instance' || !('textOverrides' in node)) continue;
      for (const name of Object.keys(node.textOverrides)) {
        // V122-K3: a path key may name nothing.
        if (nesting && isOverridePath(name)) continue;
        const target = Object.hasOwn(nodes, name) ? nodes[name]! : undefined;
        if (target?.type !== 'text' || symbolAbove.get(name) !== node.symbol) {
          throw new Failure('document.invalid-symbol', ['nodes', key, 'textOverrides', name]);
        }
      }
    }
    // V37-S3, after the M7-T3 keys of every instance.
    for (const [key, node] of entries) {
      if (node.type === 'instance' && node.overrides !== undefined) {
        readOverrideTargets(key, node.symbol, node.overrides, nodes, symbolAbove);
      }
    }
  }

  checkProperties(entries, nodes, symbolAbove, setAbove, references);

  // M7-S5 tree depth: an expanded node sits at the instance's depth plus its depth below the
  // source, so the deepest one is the instance's depth plus the source subtree's height. No symbol
  // is inside another, so each node has at most one symbol ancestor.
  if (references) {
    const height = sourceHeights(symbolAbove, depthOf, held);
    for (const [key, node] of entries) {
      if (node.type !== 'instance') continue;
      if (depthOf.get(key)! + (height.get(node.symbol) ?? 0) > MAX_TREE_DEPTH) {
        invalid(['nodes', key, 'parent']);
      }
    }
  }

  for (const [key, node] of entries) {
    if (node.type !== 'group' && node.type !== 'maskGroup' && node.type !== 'boolean') continue;
    if (node.children.length === 0) invalid(['nodes', key, 'children']);
    if (node.type === 'boolean') {
      // V129-S1, V175-S1: through its groups; a boolean in it has an entry of its own.
      const holders = [key];
      while (holders.length > 0) {
        const holder = holders.pop()!;
        const { children } = nodes[holder] as typeof node;
        const other = children.findIndex((child) => !isBooleanSource(nodes[child]!.type));
        if (other >= 0) invalid(['nodes', holder, 'children', other]);
        holders.push(...children.filter((child) => nodes[child]!.type === 'group'));
      }
    }
    if (node.type === 'maskGroup' && nodes[node.children[0]!]!.type !== 'path') {
      throw new Failure('document.invalid-mask-source', ['nodes', key, 'children', 0]);
    }
  }
  if (schema.tables !== 'read' || !references) return { id, pages, nodes };
  const { colorStyles, textStyles, effectStyles, gridStyles, variables } = readTables(
    record,
    id,
    pages,
    nodes,
  );
  return {
    id,
    ...(colorStyles === undefined ? {} : { colorStyles }),
    ...(textStyles === undefined ? {} : { textStyles }),
    ...(effectStyles === undefined ? {} : { effectStyles }),
    ...(gridStyles === undefined ? {} : { gridStyles }),
    ...(variables === undefined ? {} : { variables }),
    pages,
    nodes,
  };
}

/**
 * The height of each symbol's subtree, an instance inside it adding the height of the symbol it
 * names (V122-S3); a symbol without an entry has height 0. `held` are the instances inside
 * symbols, which hold no cycle (V122-S2), so each symbol is measured after those it names; the
 * walk does not recurse, so a chain of any length is safe.
 */
function sourceHeights(
  symbolAbove: ReadonlyMap<string, string>,
  depthOf: ReadonlyMap<string, number>,
  held: readonly Readonly<{ key: string; holder: string; target: string }>[],
): ReadonlyMap<string, number> {
  const height = new Map<string, number>();
  const raise = (source: string, below: number) => {
    if (below > (height.get(source) ?? 0)) height.set(source, below);
  };
  const levelOf = (key: string, source: string) => depthOf.get(key)! - depthOf.get(source)!;
  for (const [key, source] of symbolAbove) raise(source, levelOf(key, source));
  const users = new Map<string, (readonly [string, number])[]>();
  const waiting = new Map<string, number>();
  for (const { key, holder, target } of held) {
    const list = users.get(target) ?? [];
    list.push([holder, levelOf(key, holder)]);
    users.set(target, list);
    waiting.set(holder, (waiting.get(holder) ?? 0) + 1);
  }
  const ready = [...users.keys()].filter((source) => !waiting.has(source));
  while (ready.length > 0) {
    const source = ready.pop()!;
    for (const [holder, below] of users.get(source) ?? []) {
      raise(holder, below + (height.get(source) ?? 0));
      const left = waiting.get(holder)! - 1;
      waiting.set(holder, left);
      if (left === 0) ready.push(holder);
    }
  }
  return height;
}

/**
 * The tables of `record` by V39-S6's rules (1) to (3), without what the nodes name: the shapes of
 * the present ones, then the IDs, none of which `taken` may hold, then the active mode and the
 * aliases. The IDs join `taken`.
 */
function readTableEntries(record: Record<string, unknown>, taken: Set<string>): BindingTables {
  const colorStyles = Object.hasOwn(record, 'colorStyles')
    ? readColorStyles(record.colorStyles, ['colorStyles'])
    : undefined;
  const textStyles = Object.hasOwn(record, 'textStyles')
    ? readTextStyles(record.textStyles, ['textStyles'])
    : undefined;
  const effectStyles = Object.hasOwn(record, 'effectStyles')
    ? readEffectStyles(record.effectStyles, ['effectStyles'])
    : undefined;
  const gridStyles = Object.hasOwn(record, 'gridStyles')
    ? readGridStyles(record.gridStyles, ['gridStyles'])
    : undefined;
  const variables = Object.hasOwn(record, 'variables')
    ? readVariables(record.variables, ['variables'])
    : undefined;
  const claim = (key: string, path: Path) => {
    if (taken.has(key)) throw new Failure('document.duplicate-id', path);
    taken.add(key);
  };
  colorStyles?.forEach((style, index) => claim(style.id, ['colorStyles', index, 'id']));
  textStyles?.forEach((style, index) => claim(style.id, ['textStyles', index, 'id']));
  effectStyles?.forEach((style, index) => claim(style.id, ['effectStyles', index, 'id']));
  gridStyles?.forEach((style, index) => claim(style.id, ['gridStyles', index, 'id']));
  variables?.items.forEach((item, index) => claim(item.id, ['variables', 'items', index, 'id']));
  variables?.modes.forEach((mode, index) => claim(mode.id, ['variables', 'modes', index, 'id']));
  if (variables !== undefined && !variables.modes.some((mode) => mode.id === variables.mode)) {
    throw new Failure('document.dangling-reference', ['variables', 'mode']);
  }
  if (variables !== undefined) checkAliases(variables);
  const tables: BindingTables = {
    ...(colorStyles === undefined ? {} : { colorStyles }),
    ...(textStyles === undefined ? {} : { textStyles }),
    ...(effectStyles === undefined ? {} : { effectStyles }),
    ...(gridStyles === undefined ? {} : { gridStyles }),
    ...(variables === undefined ? {} : { variables }),
  };
  return tables;
}

/** The result of `validateTables`: the tables, normalized. */
export type TablesResult = Readonly<{ ok: true; tables: BindingTables }> | ModelFailure;

/**
 * The document's rules for the style and variable tables on the tables of a clipboard fragment
 * (V157-F2): their shapes, then the IDs against each other and `taken`, then the active mode and
 * the aliases. Paths are into `value`. Another key of `value` is not judged.
 */
export function validateTables(
  value: Readonly<Record<string, unknown>>,
  taken: Iterable<string>,
): TablesResult {
  try {
    return { ok: true, tables: readTableEntries(value, new Set(taken)) };
  } catch (error) {
    if (error instanceof Failure) return { ok: false, code: error.code, path: pointer(error.path) };
    throw error;
  }
}

/**
 * V39-S6's document checks after every node and tree rule: (1) the tables' shapes; (2) ID
 * uniqueness across the document, pages, nodes and tables; (3) the active mode, then the aliases of
 * the variables (V138-A-S1), then the modes that nodes name (V138-B-S1); (4) each node's
 * bindings in code-unit ID order and S4 key order: a missing target, then the kind, type, null
 * field, value and range (V39-S5), the value in the node's effective mode (V138-B-S3); (5) the
 * text style that an override of an instance names, and its values (V172-S2).
 */
function readTables(
  record: Record<string, unknown>,
  id: string,
  pages: readonly PageV8[],
  nodes: Readonly<Record<string, NodeV8>>,
): BindingTables {
  // The document ID is not in the set: an older document may share it with a node.
  void id;
  const tables = readTableEntries(
    record,
    new Set([...pages.map((page) => page.id), ...Object.keys(nodes)]),
  );
  const { variables } = tables;
  const keys = Object.keys(nodes).sort(compareUnits);
  for (const key of keys) {
    const node = nodes[key]!;
    if (!isModeHolder(node) || node.variableMode === undefined) continue;
    if (variables?.modes.some((mode) => mode.id === node.variableMode) !== true) {
      throw new Failure('document.dangling-reference', ['nodes', key, 'variableMode']);
    }
  }
  const modeOf = variableModes(
    (at) => (Object.hasOwn(nodes, at) ? nodes[at] : undefined),
    variables?.mode,
  );
  for (const key of keys) {
    const node = nodes[key]!;
    if (node.bindings === undefined) continue;
    for (const name of BINDING_KEYS) {
      const ref = node.bindings[name];
      if (ref === undefined) continue;
      const path = ['nodes', key, 'bindings', name];
      if (bindingTarget(tables, ref) === null) {
        throw new Failure('document.dangling-reference', path);
      }
      if (!bindingHolds(node, name, ref, tables, modeOf(key))) invalid(path);
    }
  }
  const styles = new Map(tables.textStyles?.map((style) => [style.id, style]));
  for (const key of keys) {
    const node = nodes[key]!;
    if (node.type !== 'instance' || node.overrides === undefined) continue;
    for (const [name, { typography }] of Object.entries(node.overrides)) {
      if (typography?.style === undefined) continue;
      const path = ['nodes', key, 'overrides', name, 'typography', 'style'];
      const style = styles.get(typography.style);
      if (style === undefined) throw new Failure('document.dangling-reference', path);
      if (!followsTextStyle(typography, style)) invalid(path);
    }
  }
  return tables;
}
