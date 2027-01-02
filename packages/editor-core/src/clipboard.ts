import { imageKeys } from './fills.js';
import {
  bindingHolds,
  OLDER_ARROWS,
  MAX_TREE_DEPTH,
  cyclicReference,
  isOverridePath,
  isValidId,
  scanJson,
  serializeDocument,
  storedReferences,
  tablesOf,
  TEXT_FLAGS,
  validateFragmentTree,
  validateNode,
  validateTables,
  variableModes,
  type BindingKey,
  type BindingRef,
  type BindingTables,
  type DocumentV8,
  type Frame,
  type ImageAsset,
  type InstanceNodeV8,
  type NodeV8,
  type SymbolNodeV8,
  type ValidateNodeOptions,
} from '@vector-studio/model';
import {
  addEntries,
  drawPasteIds,
  entryNames,
  NO_TABLES,
  planTables,
  refsOf,
  renameEntries,
  standInIds,
  STYLE_TABLES,
  unnamedEntry,
  usedTables,
  withoutUnusedStyles,
  type TablesPlan,
} from './carried-tables.js';
import { arranged, preorder, type Finish } from './arrange.js';
import { autoLayoutOf, isAbsolute, layoutSizingOf } from './auto-layout.js';
import {
  copiedPreferred,
  outsideSet,
  withoutExposed,
  withPreferred,
  withRefs,
} from './component-properties.js';
import { Draft, fail, withPosition, withSizing, type Failure } from './draft.js';
import {
  isPoint,
  placeholderIds,
  reportAt,
  success,
  type CustomRules,
  type EditContext,
  type EditResult,
} from './edit-support.js';
import {
  commandExpansions,
  MAX_EXPANDED_NODES,
  MAX_EXPANDED_NODES_TOTAL,
  type ExpansionCache,
} from './expansion.js';
import { withoutExportSettings } from './export-settings-command.js';
import { deepFreeze } from './freeze.js';
import {
  detachedFrame,
  detachedOriginals,
  detachedRefs,
  detachInto,
  detachment,
  orphanedInstances,
  removedSources,
  withDetach,
  withPlaceModes,
  type Detachment,
} from './symbols.js';
import { inMode, renamedReferences, withoutReferences, type NodeAt } from './override-paths.js';
import { contentCorners } from './content-box.js';
import { boundsOfPoints, IDENTITY, relocate } from './geometry.js';
import { boundsOf } from './hit-test.js';
import { documentModes, ownMode } from './shown-modes.js';
import { overrideNeeds } from './strokes.js';
import {
  childrenOf,
  documentTree,
  holdsSources,
  isContainer,
  outsideBooleans,
  isFrameLike,
  isSection,
  groundAt,
  nodePath,
  pageInstances,
  pageOf,
  sourceHeight,
  spaceOf,
  subtree,
  treeDepthViolation,
  type TreeView,
  unfitSource,
} from './tree.js';
import type { DocumentCommand } from './types.js';

/** The schema version that first has a frame or symbol `layoutGrids` (V38-S2). */
const LAYOUT_GRIDS_SINCE = 8;

// The clipboard fragment (MVP M2 contract, section 6; MVP M7 contract, section 6): `copy`
// serializes subtrees as marked text, `paste` parses it with the model's JSON and node rules plus
// the fragment rules and inserts the subtrees with fresh IDs (section 4.3, S8). Fragment version
// 2 also carries the source of every copied instance whose source was not copied, so that a
// paste can link the instance to it or paste it detached (M7-Q9 (a)). The in-memory clipboard
// and its generation are editor session state; this module only reads and writes text.

/** The first line of every fragment text. */
export const FRAGMENT_MARKER = 'vector-studio/fragment';
/** The fragment version `copy` writes (M7 contract, section 6). */
export const FRAGMENT_VERSION = 2;
const FRAGMENT_KEYS_V1: readonly string[] = ['fragmentVersion', 'schemaVersion', 'roots', 'nodes'];
const FRAGMENT_KEYS_V2: readonly string[] = [...FRAGMENT_KEYS_V1, 'sources', 'sourceNodes'];
/** V-32 (V32-E3): the optional key of a version 2 fragment holding the image entries it names. */
const FRAGMENT_KEY_IMAGES = 'images';
/** V157-F1: the optional key of a version 2 fragment holding the styles and variables its nodes use. */
const FRAGMENT_KEY_TABLES = 'tables';
const OPTIONAL_FRAGMENT_KEYS: readonly string[] = [FRAGMENT_KEY_IMAGES, FRAGMENT_KEY_TABLES];
const START = { horizontal: 'start', vertical: 'start' } as const;

export type Copied = Readonly<{
  text: string;
  /** The listed roots in document paint order. */
  roots: readonly string[];
  /** The carried source IDs (`sources` of the fragment). */
  sources: readonly string[];
}>;

type Fragment = Readonly<{
  /** In fragment order, which is the copied paint order. */
  roots: readonly string[];
  /** Validated nodes; a root's frame and rotation are in page space. */
  nodes: Readonly<Record<string, NodeV8>>;
  /** The carried source roots (fragment version 2; empty for version 1). */
  sources: readonly string[];
  /**
   * The carried sources' validated subtrees; a carried root keeps its own local placement and
   * names `sourceHolder` as its parent.
   */
  sourceNodes: Readonly<Record<string, NodeV8>>;
  sourceHolder: string;
  /** V32-E3: the image entries the fragment carries (validated), absent without any. */
  images?: Readonly<Record<string, ImageAsset>>;
  /** V157-F2: the styles and variables the fragment carries (validated), absent without any. */
  tables?: BindingTables;
}>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isSymbolType = (type: unknown): boolean => type === 'symbol' || type === 'instance';

/**
 * `node` of `nodes` as a copied root or carried source, which lands outside any set: a symbol
 * without its `variant` and with the properties its set holds for it (V122-P7).
 */
function standalone(nodes: Readonly<Record<string, NodeV8>>, node: NodeV8): NodeV8 {
  if (node.type !== 'symbol') return node;
  return outsideSet(node, Object.hasOwn(nodes, node.parent) ? nodes[node.parent] : undefined);
}

/** A JSON Pointer (RFC 6901) to a path inside the fragment. */
function pointer(path: readonly (string | number)[]): string {
  return path
    .map((part) => `/${String(part).replaceAll('~', '~0').replaceAll('/', '~1')}`)
    .join('');
}

/** The fragment path of a field of node `key` in the map `map` (`nodes` or `sourceNodes`). */
const mapPath = (map: string, key: string, field = '') => pointer([map, key]) + field;

/** The model's canonical node objects for `nodes`, in `serializeDocument` key order. */
function canonicalNodes(nodes: ReadonlyMap<string, NodeV8>): unknown {
  const text = serializeDocument({
    schemaVersion: 8,
    id: 'fragment',
    pages: [],
    // fromEntries defines own properties, so a "__proto__" ID stays data.
    nodes: Object.fromEntries(nodes),
  });
  return (JSON.parse(text) as { nodes: unknown }).nodes;
}

/** The tables that a fragment can carry (V157-F1), in its order. */
const CARRIED_TABLES: readonly string[] = [...STYLE_TABLES, 'variables'];

/** The tables `tables`, none empty, in `serializeDocument` key order. */
function canonicalTables(tables: BindingTables): unknown {
  const text = serializeDocument({
    schemaVersion: 8,
    id: 'fragment',
    ...tables,
    pages: [],
    nodes: {},
  });
  const document = JSON.parse(text) as Record<string, unknown>;
  return Object.fromEntries(
    CARRIED_TABLES.filter((table) => Object.hasOwn(document, table)).map((table) => [
      table,
      document[table],
    ]),
  );
}

/** The nodes of `wanted` in `pages` order, then page-tree pre-order. */
function inPageOrder(document: DocumentV8, tree: TreeView, wanted: ReadonlySet<string>): string[] {
  if (wanted.size === 0) return [];
  return document.pages.flatMap((page) =>
    page.children.flatMap((root) => subtree(tree, root).filter((id) => wanted.has(id))),
  );
}

/**
 * The fragment text of the subtrees of `ids` (nodes of `activePage` at any depth; a listed
 * descendant of a listed node is ignored): the marker line, then compact JSON of
 * `{ fragmentVersion: 2, schemaVersion: 8, roots, nodes, sources, sourceNodes }` with `roots` in
 * document paint order, each root's frame and rotation in page space and its parent `""`, and
 * the nodes and their keys in `serializeDocument` order. `sources` lists, once each and in
 * `pages` order then page-tree pre-order, every source that a copied node or a carried source
 * reaches through its instances and that is not among the copied nodes (V122-C5); `sourceNodes` holds their subtrees, each carried root with parent
 * `""` and its own local placement (M7 contract, section 6).
 */
export function copyFragment(
  document: DocumentV8,
  ids: unknown,
  activePage: string,
): Copied | Failure {
  const checked = arranged(document, ids, { activePage }, () => null);
  if ('ok' in checked) return checked;
  const { tree } = checked;
  const order = preorder(document, tree, activePage);
  const roots = [...checked.roots].sort((a, b) => order.get(a)! - order.get(b)!);
  const nodes = new Map<string, NodeV8>();
  const symbols = new Set<string>();
  const refer = (node: InstanceNodeV8) => {
    for (const { target } of storedReferences(node)) symbols.add(target);
  };
  for (const root of roots) {
    // V122-C5, V171-K1: a reference and `exposed` are written below a copied symbol only.
    const inside = new Set<string>();
    for (const id of subtree(tree, root)) {
      const node = document.nodes[id]!;
      if (node.type === 'instance') refer(node);
      if (node.type === 'symbol' || (id !== root && inside.has(node.parent))) inside.add(id);
      const below = id !== root && inside.has(node.parent);
      nodes.set(id, below ? node : withoutExposed(withRefs(node, undefined)));
    }
    const node = nodes.get(root)!;
    let placement = { frame: node.frame, rotation: node.rotation };
    if (tree.page(node.parent) === undefined) {
      const space = spaceOf(tree, node.parent);
      placement = relocate(node.frame, node.rotation, space.matrix, space.rotation, IDENTITY, 0);
    }
    nodes.set(root, { ...standalone(document.nodes, node), ...placement, parent: '' });
  }
  // A source added during the walk is visited by it; one that is copied brings its own instances.
  for (const symbol of symbols) {
    if (nodes.has(symbol)) continue;
    for (const id of subtree(tree, symbol)) {
      const node = document.nodes[id]!;
      if (node.type === 'instance') refer(node);
    }
  }
  for (const id of nodes.keys()) symbols.delete(id);
  const sources = inPageOrder(document, tree, symbols);
  const carried = new Map<string, NodeV8>();
  for (const source of sources) {
    for (const id of subtree(tree, source)) carried.set(id, document.nodes[id]!);
    carried.set(source, { ...standalone(document.nodes, document.nodes[source]!), parent: '' });
  }
  // V32-E3: the table entries the copied and carried nodes name, in key order; absent without.
  const named = new Set<string>();
  for (const map of [nodes, carried]) {
    for (const node of map.values()) for (const key of imageKeys(node)) named.add(key);
  }
  const table = document.images ?? {};
  // An override may name a key the table does not hold (V56-R2).
  const held = [...named].filter((key) => Object.hasOwn(table, key)).sort(byCodeUnits);
  const images =
    held.length === 0 ? {} : { images: Object.fromEntries(held.map((key) => [key, table[key]!])) };
  // V157-F1: the styles and variables their bindings name; absent without.
  const used = usedTables(tablesOf(document), [...nodes.values(), ...carried.values()]);
  const tables =
    Object.keys(used).length === 0 ? {} : { [FRAGMENT_KEY_TABLES]: canonicalTables(used) };
  const body = JSON.stringify({
    fragmentVersion: FRAGMENT_VERSION,
    schemaVersion: 8,
    roots,
    nodes: canonicalNodes(nodes),
    sources,
    sourceNodes: canonicalNodes(carried),
    ...images,
    ...tables,
  });
  return { text: `${FRAGMENT_MARKER}\n${body}`, roots, sources };
}

/** An ID that is not a key of `nodes`, for the page that holds the fragment roots in checks. */
function holderId(nodes: Record<string, unknown>): string {
  let id = 'fragment';
  for (let n = 1; Object.hasOwn(nodes, id); n += 1) id = `fragment-${n}`;
  return id;
}

/** One node map of a fragment after its field rules: entries in map order, roots `""`-parented. */
type ReadMap = Readonly<{
  read: readonly (readonly [string, NodeV8])[];
  unparented: ReadonlySet<string>;
  holder: string;
}>;

/** The v5 stroke of each type with one: `shape` is `{ color, width }`, `path` five keys. */
const OLDER_STROKES: Readonly<Record<string, 'shape' | 'path'>> = {
  rectangle: 'shape',
  ellipse: 'shape',
  frame: 'shape',
  symbol: 'shape',
  line: 'path',
  path: 'path',
  custom: 'path',
};
/** The optional v8 key of the types that have one (V-37 contract, section 2). */
const OPTIONAL_KEYS: Readonly<Record<string, string>> = {
  symbol: 'variant',
  instance: 'overrides',
};
const COLOR_KEYS = ['r', 'g', 'b', 'a'];
const SHAPE_STROKE_KEYS = ['color', 'width'];
const PATH_STROKE_KEYS = ['color', 'width', 'cap', 'join', 'miterLimit'];

/**
 * The model's `readRecord` key rule at `path` (relative to a node): an object with exactly
 * `keys`, a missing key reported before an unknown one; the failing path or null.
 */
function keyFailure(value: unknown, keys: readonly string[], path: string): string | null {
  if (!isRecord(value)) return path;
  for (const key of keys) if (!Object.hasOwn(value, key)) return `${path}${pointer([key])}`;
  for (const key of Object.keys(value)) if (!keys.includes(key)) return `${path}${pointer([key])}`;
  return null;
}

/**
 * A node of a fragment below schema v6 read as a v5 document reads it, then given the v6 stroke
 * of `migrateV5toV6` (M4 contract, sections 2.1 and 7, M4-M1): a rectangle, ellipse, frame or
 * symbol stroke `{ color, width }` gains `cap: 'butt'`, `join: 'round'`, `miterLimit: 4` and
 * `dash: null`, a line, path or custom stroke `dash: null`. The v5 rules read a fill and a
 * stroke colour as a colour only and a stroke with its v5 keys only, so a gradient or a v6 stroke
 * key fails as it does in a v5 document, in the v5 reading order: the fields before the fill,
 * the fill, the stroke, then a line's arrows. Returns the v6 candidate or the failing path
 * relative to the node.
 */
function olderAppearance(
  raw: Record<string, unknown>,
  candidate: Record<string, unknown>,
  options: ValidateNodeOptions,
):
  | Readonly<{ candidate: Record<string, unknown> }>
  | Readonly<{ code: 'document.invalid-field'; path: string }> {
  const shape = OLDER_STROKES[raw.type as string];
  if (shape === undefined) return { candidate };
  // The fields read before the appearance, and the node's own keys, with the appearance and a
  // line's later arrows set to valid values.
  const neutral = { ...candidate };
  for (const key of ['fill', 'stroke']) if (Object.hasOwn(raw, key)) neutral[key] = null;
  if (raw.type === 'line') {
    for (const key of ['startArrow', 'endArrow'])
      if (Object.hasOwn(raw, key)) neutral[key] = 'none';
  }
  const probe = validateNode(neutral, options);
  if (!probe.ok) return probe;
  if (Object.hasOwn(raw, 'fill') && raw.fill !== null) {
    const keys = keyFailure(raw.fill, COLOR_KEYS, '/fill');
    if (keys !== null) return { code: 'document.invalid-field', path: keys };
    const values = validateNode({ ...neutral, fill: raw.fill }, options);
    if (!values.ok) return values;
  }
  if (!Object.hasOwn(raw, 'stroke') || raw.stroke === null) return { candidate };
  const stroke = raw.stroke;
  const keys =
    keyFailure(stroke, shape === 'shape' ? SHAPE_STROKE_KEYS : PATH_STROKE_KEYS, '/stroke') ??
    keyFailure((stroke as Record<string, unknown>).color, COLOR_KEYS, '/stroke/color');
  if (keys !== null) return { code: 'document.invalid-field', path: keys };
  const added =
    shape === 'shape' ? { cap: 'butt', join: 'round', miterLimit: 4, dash: null } : { dash: null };
  return { candidate: { ...candidate, stroke: { ...(stroke as object), ...added } } };
}

/**
 * The model's field rules on each node of `map` (`nodes` or `sourceNodes`), at the fragment's
 * `schemaVersion`, each older node given each later bump's node change (M7 contract, section 6,
 * Versions): `textOverrides: {}` below v5, the v6 strokes below v6 (`olderAppearance`).
 */
function readFields(
  name: string,
  map: Record<string, unknown>,
  version: 1 | 2,
  schemaVersion: number,
): ReadMap | Failure {
  // The empty parent of a fragment root stands for the holder page.
  const holder = holderId(map);
  const read: [string, NodeV8][] = [];
  // Nodes whose parent is written as `""`: only these may be roots, whatever the holder is.
  const unparented = new Set<string>();
  // Below schema v6 a container or instance opacity other than 1 still fails (M4-M2).
  const options: ValidateNodeOptions = { olderInput: schemaVersion < 6 };
  for (const [key, raw] of Object.entries(map)) {
    // Fragment version 1 holds v2 node types only (schema v2 has no `symbol` or `instance`),
    // reported as the model's field rule reports an unknown type, before the node's other fields.
    if (version === 1 && isRecord(raw) && isSymbolType(raw.type)) {
      return fail('document.invalid-field', mapPath(name, key, '/type'));
    }
    // A `text` node is a v4 type: below schema v4 it fails the same way (M6a contract, section 8).
    if (schemaVersion < 4 && isRecord(raw) && raw.type === 'text') {
      return fail('document.invalid-field', mapPath(name, key, '/type'));
    }
    // A `symbolSet` is a v8 type: below schema v8 it fails the same way (V-37 contract, section 2).
    // So are a `boolean` (V129-S4) and a `section` (V174-C5).
    if (
      schemaVersion < 8 &&
      isRecord(raw) &&
      (raw.type === 'symbolSet' || raw.type === 'boolean' || raw.type === 'section')
    ) {
      return fail('document.invalid-field', mapPath(name, key, '/type'));
    }
    // Below schema v5 an instance has no `textOverrides`, which the v4 to v5 migration adds empty
    // (M6a contract, section 9, M7-T3); a key written there is unknown at that version.
    const older = schemaVersion < 5 && isRecord(raw) && raw.type === 'instance';
    const empty = isRecord(raw) && raw.parent === '';
    if (empty) unparented.add(key);
    let candidate: unknown = empty ? { ...raw, parent: holder } : raw;
    // Below schema v7 a node has no `effects`, which the v6 to v7 migration adds empty (E41-S1).
    const effectsWritten = schemaVersion < 7 && isRecord(raw) && Object.hasOwn(raw, 'effects');
    if (schemaVersion < 7 && isRecord(candidate)) candidate = { ...candidate, effects: [] };
    // Below LAYOUT_GRIDS_SINCE a frame or symbol has no `layoutGrids` key (V38-S2).
    const gridsWritten =
      schemaVersion < LAYOUT_GRIDS_SINCE && isRecord(raw) && Object.hasOwn(raw, 'layoutGrids');
    // Below schema v8 a symbol has no `variant` and an instance no `overrides`: absent there,
    // and an unknown key if written (V-37 contract, section 2).
    const optionalKey =
      raw && isRecord(raw) && schemaVersion < 8 ? OPTIONAL_KEYS[raw.type as string] : undefined;
    const optionalWritten =
      optionalKey !== undefined && isRecord(raw) && Object.hasOwn(raw, optionalKey);
    if (optionalWritten && isRecord(candidate)) {
      const rest = { ...candidate };
      delete rest[optionalKey];
      candidate = rest;
    }
    // Below schema v8 a node has no `autoLayout` or `layoutSizing` (V-34 contract, section 2):
    // both are unknown keys there, and absent means no auto layout and fixed sizing. So are a
    // text's and an instance's flips (V67-S2), a frame's `clipContent` (V84-S1), a
    // `variableMode` (V138-B-S1), `exportSettings` (V165-S1), an `aspectLock` (V166-S1),
    // `cornerSmoothing` (V170-S1) and a frame's `cornerRadii`, which a rectangle had before (V87-S1), `moreStrokes` (V86-S2), a path's `shape` (V131-S1) and line ends (V168-S2), and the component property fields (V122-P1 to P3, V171-S1).
    const layoutWritten =
      schemaVersion < 8 && isRecord(raw)
        ? (
            [
              'autoLayout',
              'layoutSizing',
              'layoutPosition',
              'layoutLimits',
              'clipContent',
              'variableMode',
              'exportSettings',
              'aspectLock',
              'cornerSmoothing',
              ...(raw.type === 'rectangle' ? [] : (['cornerRadii'] as const)),
              'flipX',
              'flipY',
              'moreStrokes',
              'shape',
              ...(raw.type === 'line' ? [] : (['startArrow', 'endArrow'] as const)),
              'propertyRefs',
              'properties',
              'exposed',
            ] as const
          ).find((field) => Object.hasOwn(raw, field))
        : undefined;
    // So are a stroke's `align` (V71-S2) and `sides` (V167-S1).
    const ofStroke = schemaVersion < 8 && isRecord(raw) && isRecord(raw.stroke) ? raw.stroke : {};
    const strokeWritten = ['align', 'sides'].find((field) => Object.hasOwn(ofStroke, field));
    if (older) {
      const rest = { ...(candidate as Record<string, unknown>) };
      delete rest.textOverrides;
      candidate = { ...rest, textOverrides: {} };
      if (Object.hasOwn(raw, 'textOverrides')) {
        // As a v4 document reads it: a missing key comes before the unknown `textOverrides`.
        const probe = validateNode(candidate, options);
        if (!probe.ok) {
          const field = probe.path.slice(1);
          if (field !== '' && !field.includes('/') && !Object.hasOwn(raw, field)) {
            return fail(probe.code, mapPath(name, key, probe.path));
          }
        }
        return fail('document.invalid-field', mapPath(name, key, '/textOverrides'));
      }
    }
    // Below schema v6 the v5 fills and strokes, migrated (M4 contract, section 7, M4-M1).
    if (schemaVersion < 6 && isRecord(raw)) {
      const migrated = olderAppearance(raw, candidate as Record<string, unknown>, options);
      if (!('candidate' in migrated)) {
        return fail(migrated.code, mapPath(name, key, migrated.path));
      }
      candidate = migrated.candidate;
    }
    const result = validateNode(candidate, options);
    if (!result.ok) return fail(result.code, mapPath(name, key, result.path));
    // As an older document reads it, `effects` is an unknown key there.
    if (effectsWritten) return fail('document.invalid-field', mapPath(name, key, '/effects'));
    if (gridsWritten) return fail('document.invalid-field', mapPath(name, key, '/layoutGrids'));
    // Below schema v8 an effect kind V-36 adds is unknown, as a v7 document reads it (V36-S2).
    if (schemaVersion < 8) {
      const index = result.node.effects.findIndex(
        (effect) => effect.kind === 'innerShadow' || effect.kind === 'backgroundBlur',
      );
      if (index >= 0) {
        return fail('document.invalid-field', mapPath(name, key, `/effects/${index}/kind`));
      }
    }
    if (optionalWritten) {
      return fail('document.invalid-field', mapPath(name, key, `/${optionalKey}`));
    }
    if (layoutWritten !== undefined) {
      return fail('document.invalid-field', mapPath(name, key, `/${layoutWritten}`));
    }
    if (strokeWritten !== undefined) {
      return fail('document.invalid-field', mapPath(name, key, `/stroke/${strokeWritten}`));
    }
    // So are the kinds of line end V-168 adds (V168-S1).
    if (schemaVersion < 8 && result.node.type === 'line') {
      const { node: line } = result;
      const newer = (['startArrow', 'endArrow'] as const).find(
        (field) => !OLDER_ARROWS.includes(line[field]),
      );
      if (newer !== undefined) {
        return fail('document.invalid-field', mapPath(name, key, `/${newer}`));
      }
    }
    // So is a shadow's `spread` (V109-S2), read from what was written: the model drops a 0.
    if (schemaVersion < 8 && isRecord(raw) && Array.isArray(raw.effects)) {
      const index = raw.effects.findIndex(
        (effect: unknown) => isRecord(effect) && Object.hasOwn(effect, 'spread'),
      );
      if (index >= 0) {
        return fail('document.invalid-field', mapPath(name, key, `/effects/${index}/spread`));
      }
    }
    const styleWritten = schemaVersion < 8 && isRecord(raw) ? textStyleKeyIn(raw) : null;
    if (styleWritten !== null) {
      return fail('document.invalid-field', mapPath(name, key, styleWritten));
    }
    if (result.node.id !== key) return fail('document.invalid-field', mapPath(name, key, '/id'));
    read.push([key, result.node]);
  }
  return { read, unparented, holder };
}

/**
 * The path in a valid node of the first text key that schema v8 adds (V49-S3, V70-S6), in its runs,
 * its own fields or its text overrides, or of a run's gradient, as an older document reads it
 * (V85-S2); null when it has none.
 */
function textStyleKeyIn(node: Record<string, unknown>): string | null {
  const inRuns = (runs: unknown, path: string): string | null => {
    if (!Array.isArray(runs)) return null;
    for (const [index, run] of (runs as readonly object[]).entries()) {
      const key = ['weight', 'bold', ...TEXT_FLAGS, 'case', 'link', 'letterSpacing'].find((field) =>
        Object.hasOwn(run, field),
      );
      if (key !== undefined) return `${path}/runs/${index}/${key}`;
      const at = `${path}/runs/${index}/color`;
      const color = keyFailure((run as { color: unknown }).color, COLOR_KEYS, at);
      if (color !== null) return color;
    }
    return null;
  };
  if (node.type === 'text') {
    const key = [
      'lineHeightPx',
      'verticalAlign',
      'paragraphs',
      'paragraphSpacing',
      'truncate',
      'maxLines',
    ].find((field) => Object.hasOwn(node, field));
    return inRuns(node.runs, '') ?? (key === undefined ? null : `/${key}`);
  }
  if (node.type !== 'instance' || !isRecord(node.textOverrides)) return null;
  for (const [id, override] of Object.entries(node.textOverrides)) {
    const found = inRuns((override as { runs: unknown }).runs, `/textOverrides${pointer([id])}`);
    if (found !== null) return found;
  }
  return null;
}

/**
 * The fragment's reference rules on one map: every root written with parent `""`, every other
 * node claimed by exactly one container's `children` and naming it as its parent, every node
 * reachable from a root. With `symbolRoots` (`sourceNodes`), every root must be a `symbol`.
 */
function checkReferences(
  name: string,
  map: Record<string, unknown>,
  { read, unparented }: ReadMap,
  roots: ReadonlySet<string>,
  symbolRoots: boolean,
): Failure | null {
  const byId = new Map(read);
  const owner = new Map<string, string>();
  for (const [key, node] of read) {
    if (!isContainer(node)) continue;
    for (let i = 0; i < node.children.length; i += 1) {
      const child = node.children[i]!;
      if (!Object.hasOwn(map, child) || roots.has(child) || owner.has(child)) {
        return fail('editor.invalid-clipboard', mapPath(name, key, `/children/${i}`));
      }
      owner.set(child, key);
    }
  }
  for (const [key, node] of read) {
    if (symbolRoots && roots.has(key) && node.type !== 'symbol') {
      return fail('editor.invalid-clipboard', mapPath(name, key, '/type'));
    }
    // V-37: a root or carried root lands outside any set, so it has no `variant`.
    if (roots.has(key) && node.type === 'symbol' && node.variant !== undefined) {
      return fail('editor.invalid-clipboard', mapPath(name, key, '/variant'));
    }
    const consistent = roots.has(key)
      ? unparented.has(key)
      : !unparented.has(key) && node.parent === owner.get(key);
    if (!consistent) return fail('editor.invalid-clipboard', mapPath(name, key, '/parent'));
    // V174-S2: a section is a root or in a section.
    if (isSection(node) && !roots.has(key) && !isSection(byId.get(node.parent))) {
      return fail('editor.invalid-clipboard', mapPath(name, key, '/parent'));
    }
  }
  const reached = new Set<string>();
  const stack = [...roots];
  while (stack.length > 0) {
    const id = stack.pop()!;
    reached.add(id);
    const node = byId.get(id)!;
    if (isContainer(node)) stack.push(...node.children);
  }
  for (const [key] of read) {
    // A node claimed and claiming consistently but never reached is on a cycle.
    if (!reached.has(key)) return fail('editor.invalid-clipboard', mapPath(name, key, '/parent'));
  }
  return null;
}

/**
 * M7-S3 in one map: the first `symbol` node, or below schema v8 `instance` node (V122-S1), in map
 * order, with a `symbol` ancestor. A text node may be inside one (M6a contract, section 9, M7-T1).
 */
function nestingFailure(name: string, { read }: ReadMap, schemaVersion: number): Failure | null {
  const byId = new Map(read);
  for (const [key, node] of read) {
    if (node.type !== 'symbol' && (node.type !== 'instance' || schemaVersion >= 8)) continue;
    // The reference rules hold, so every parent chain ends at a root, whose parent is the holder.
    for (let up = byId.get(node.parent); up !== undefined; up = byId.get(up.parent)) {
      if (up.type === 'symbol') {
        return fail('document.invalid-symbol', mapPath(name, key, '/parent'));
      }
    }
  }
  return null;
}

/**
 * V122-S2 over both maps of a fragment: `document.symbol-cycle` at the first reference that is part
 * of a cycle, `nodes` before `sourceNodes`, each in S2's order. Every reference names a copied
 * symbol or a carried source, and no ID is both.
 */
function joinedCycle(main: ReadMap, side: ReadMap): Failure | null {
  const references = [
    ['nodes', main],
    ['sourceNodes', side],
  ] as const;
  const held = references.flatMap(([name, { read }]) => {
    const byId = new Map(read);
    return read.flatMap(([key, node]) => {
      if (node.type !== 'instance') return [];
      let up = byId.get(node.parent);
      while (up !== undefined && up.type !== 'symbol') up = byId.get(up.parent);
      if (up === undefined) return [];
      const holder = up.id;
      return storedReferences(node).map(({ target, field }) => ({
        holder,
        target,
        path: mapPath(name, key, pointer(field)),
      }));
    });
  });
  const found = cyclicReference(held);
  return found === null ? null : fail('document.symbol-cycle', found.path);
}

/**
 * Whether `id` is a text node of `map` with the `symbol` node `symbol` among its ancestors. The
 * reference rules hold, so every parent chain ends at a root.
 */
function inSource(map: ReadonlyMap<string, NodeV8>, id: string, symbol: string): boolean {
  const node = map.get(id);
  if (node?.type !== 'text') return false;
  for (let up = map.get(node.parent); up !== undefined; up = map.get(up.parent)) {
    if (up.id === symbol) return up.type === 'symbol';
  }
  return false;
}

/**
 * V37-S3 against the source `symbol` in `map`: the path, relative to the instance, of the first
 * override key naming no node of the source's subtree, or else of its first field that does not
 * apply to the node (`fill` and `stroke` need that field, the rest a node below the source).
 */
function overrideFailure(
  map: ReadonlyMap<string, NodeV8>,
  symbol: string,
  overrides: NonNullable<InstanceNodeV8['overrides']>,
): string | null {
  const below = (id: string): boolean => {
    for (let up = map.get(map.get(id)?.parent ?? ''); up !== undefined; up = map.get(up.parent)) {
      if (up.id === symbol) return up.type === 'symbol';
    }
    return false;
  };
  for (const name of Object.keys(overrides)) {
    // V122-K3: a path key may name nothing.
    if (isOverridePath(name)) continue;
    const at = `/overrides/${pointer([name]).slice(1)}`;
    const target = map.get(name);
    if (target === undefined || (name !== symbol && !below(name))) return at;
    for (const field of Object.keys(overrides[name]!)) {
      const needs = overrideNeeds(field);
      if (needs === null ? name === symbol : !(needs in target)) return `${at}/${field}`;
    }
  }
  return null;
}

/** The model's tree rules on one map, on a holder page holding `roots` (paths into `name`). */
function treeRules(
  name: string,
  { read, holder }: ReadMap,
  roots: readonly string[],
  images: Readonly<Record<string, ImageAsset>> | undefined,
): Readonly<{ nodes: Readonly<Record<string, NodeV8>> }> | Failure {
  const tree = validateFragmentTree(
    {
      schemaVersion: 8,
      id: holder,
      pages: [{ id: holder, name: '', children: [...roots] }],
      nodes: Object.fromEntries(read),
      // V32-M4: image paints name entries of the fragment's own `images` (validated once by the
      // caller).
    },
    images,
  );
  if (tree.ok) return { nodes: tree.nodes };
  const path = tree.path.startsWith('/nodes/') ? `/${name}${tree.path.slice(6)}` : tree.path;
  return fail(tree.code, path);
}

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Parses fragment text in the order of the M7 contract, section 6 (extending M2 section 6): the
 * marker line (text without it is `editor.unsupported-clipboard`; a marker not followed by a
 * line feed is `editor.invalid-clipboard`), the model's JSON rules, the top-level keys (six for
 * fragment version 2, else four), `fragmentVersion` (1 or 2), `roots` (a non-empty array of
 * distinct IDs, each a key of `nodes`) and `nodes` (an object), then for version 2 `sources`
 * (distinct IDs, each a key of `sourceNodes` and none of `nodes`) and `sourceNodes` (an object),
 * then `schemaVersion` (2 for version 1, 3 to 7 for version 2), each node's model field rules
 * in `nodes` then `sourceNodes` (a `text` node below v4 failing at its type; an instance below
 * v5 read with `textOverrides: {}` added, a written one failing at that key; a fill or stroke
 * below v6 read with the v5 rules and its stroke migrated, M4-M1), the reference
 * rules of each map (every carried root a `symbol`), M7-S3 nesting in both maps, every
 * instance naming a copied or carried `symbol`, its override keys, the model's tree rules
 * (`validateFragmentTree`, V122-S2 in each map among them) on two holder documents, `nodes` then
 * `sourceNodes`, V122-S2 over both maps, then each custom
 * node's extension check in ID order, `nodes` then `sourceNodes`. Paths are into the fragment
 * JSON.
 */
export function parseFragment(text: string, custom: CustomRules): Fragment | Failure {
  if (!text.startsWith(FRAGMENT_MARKER)) return fail('editor.unsupported-clipboard');
  if (text[FRAGMENT_MARKER.length] !== '\n') return fail('editor.invalid-clipboard', '');
  const body = text.slice(FRAGMENT_MARKER.length + 1);
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return fail('document.malformed-json', '');
  }
  // As `parseDocument`: a repeated key would silently drop an entity, and nesting is bounded.
  const finding = scanJson(body);
  if (finding !== null) {
    const nodeKey =
      finding.kind === 'duplicate-key' &&
      finding.path.length === 2 &&
      (finding.path[0] === 'nodes' || finding.path[0] === 'sourceNodes');
    return fail(
      nodeKey ? 'document.duplicate-id' : 'document.invalid-field',
      pointer(finding.path),
    );
  }
  if (!isRecord(value)) return fail('editor.invalid-clipboard', '');
  // V32-E3, V157-F2: a version 2 fragment may carry `images` and `tables`.
  const second = value.fragmentVersion === 2;
  const keys = second ? FRAGMENT_KEYS_V2 : FRAGMENT_KEYS_V1;
  const optional = second ? OPTIONAL_FRAGMENT_KEYS : [];
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) return fail('editor.invalid-clipboard', pointer([key]));
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key) && !optional.includes(key))
      return fail('editor.invalid-clipboard', pointer([key]));
  }
  // The fragment's own shape first, roots' and sources' references included, then the version.
  const version = value.fragmentVersion;
  if (version !== 1 && version !== 2) {
    return fail('editor.invalid-clipboard', '/fragmentVersion');
  }
  const { roots, nodes } = value;
  if (!Array.isArray(roots) || roots.length === 0) {
    return fail('editor.invalid-clipboard', '/roots');
  }
  if (!isRecord(nodes)) return fail('editor.invalid-clipboard', '/nodes');
  const rootSet = new Set<string>();
  for (let i = 0; i < roots.length; i += 1) {
    const root: unknown = roots[i];
    if (!isValidId(root) || rootSet.has(root) || !Object.hasOwn(nodes, root)) {
      return fail('editor.invalid-clipboard', `/roots/${i}`);
    }
    rootSet.add(root);
  }
  const sourceSet = new Set<string>();
  let sourceNodes: Record<string, unknown> = {};
  if (version === 2) {
    const { sources } = value;
    const carried = value.sourceNodes;
    if (!Array.isArray(sources)) return fail('editor.invalid-clipboard', '/sources');
    for (let i = 0; i < sources.length; i += 1) {
      const source: unknown = sources[i];
      if (
        !isValidId(source) ||
        sourceSet.has(source) ||
        !isRecord(carried) ||
        !Object.hasOwn(carried, source) ||
        Object.hasOwn(nodes, source)
      ) {
        return fail('editor.invalid-clipboard', `/sources/${i}`);
      }
      sourceSet.add(source);
    }
    if (!isRecord(carried)) return fail('editor.invalid-clipboard', '/sourceNodes');
    sourceNodes = carried;
  }
  // Every fragment-shape failure comes before every model code. Fragment version 1 is read at
  // schema v2 only and version 2 at v3 to v6 (section 6, Versions; M6a contract, sections 8 and
  // 9; M4 contract, section 7): v3 and v4 changed only the version, v5 adds an empty
  // `textOverrides` to instances and v6 rewrites the strokes (M4-M1), which `readFields` applies;
  // v7 adds empty `effects` (E41-S1); v8 has v7's shape so far; copy writes version 2 at v8.
  const schemaVersion = value.schemaVersion;
  const supported =
    version === 1
      ? schemaVersion === 2
      : typeof schemaVersion === 'number' && [3, 4, 5, 6, 7, 8].includes(schemaVersion);
  if (!supported) return fail('document.unsupported-version', '/schemaVersion');

  const main = readFields('nodes', nodes, version, schemaVersion as number);
  if ('ok' in main) return main;
  const side = readFields('sourceNodes', sourceNodes, version, schemaVersion as number);
  if ('ok' in side) return side;
  const references =
    checkReferences('nodes', nodes, main, rootSet, false) ??
    checkReferences('sourceNodes', sourceNodes, side, sourceSet, true);
  if (references !== null) return references;
  const nested =
    nestingFailure('nodes', main, schemaVersion as number) ??
    nestingFailure('sourceNodes', side, schemaVersion as number);
  if (nested !== null) return nested;
  // Every instance, a carried source's included (V122-C5), names a copied symbol or a carried
  // source, in its overrides too, and its override keys follow M7-T3 and V37-S3 against that source.
  const byId = new Map(main.read);
  const sideById = new Map(side.read);
  const maps = [
    ['nodes', main.read],
    ['sourceNodes', side.read],
  ] as const;
  const holding = (symbol: string) => (byId.get(symbol)?.type === 'symbol' ? byId : sideById);
  for (const [map, read] of maps) {
    for (const [key, node] of read) {
      if (node.type !== 'instance') continue;
      for (const { target, field } of storedReferences(node)) {
        if (byId.get(target)?.type !== 'symbol' && !sourceSet.has(target)) {
          return fail('editor.invalid-clipboard', mapPath(map, key, pointer(field)));
        }
      }
    }
  }
  // M7-T3: every override key names a text node of the copied or carried source's subtree.
  for (const [map, read] of maps) {
    for (const [key, node] of read) {
      if (node.type !== 'instance') continue;
      for (const name of Object.keys(node.textOverrides)) {
        // V122-K3: a path key of a v8 fragment may name nothing.
        if ((schemaVersion as number) >= 8 && isOverridePath(name)) continue;
        if (!inSource(holding(node.symbol), name, node.symbol)) {
          const at = `/textOverrides/${pointer([name]).slice(1)}`;
          return fail('document.invalid-symbol', mapPath(map, key, at));
        }
      }
    }
  }
  // V37-S3: every key of `overrides` names a node of the copied or carried source's subtree
  // (the source itself included) and every field applies to it.
  for (const [map, read] of maps) {
    for (const [key, node] of read) {
      if (node.type !== 'instance' || node.overrides === undefined) continue;
      const failed = overrideFailure(holding(node.symbol), node.symbol, node.overrides);
      if (failed !== null) return fail('editor.invalid-clipboard', mapPath(map, key, failed));
    }
  }

  // The model's tree rules, each map on its own holder page, never one merged node map.
  // V32-E3: the fragment's `images`, validated once (the model's table rules).
  let images: Readonly<Record<string, ImageAsset>> | undefined;
  if (Object.hasOwn(value, FRAGMENT_KEY_IMAGES)) {
    const table = validateFragmentTree({
      schemaVersion: 8,
      id: main.holder,
      pages: [{ id: main.holder, name: '', children: [] }],
      nodes: {},
      images: value[FRAGMENT_KEY_IMAGES],
    });
    if (!table.ok) return fail(table.code, table.path);
    images = table.images;
  }
  const validated = treeRules('nodes', main, [...rootSet], images);
  if ('ok' in validated) return validated;
  const validatedSources = treeRules('sourceNodes', side, [...sourceSet], images);
  if ('ok' in validatedSources) return validatedSources;
  const cyclic = joinedCycle(main, side);
  if (cyclic !== null) return cyclic;
  // V32-E3: the table holds only the entries the nodes and the carried sources name; one nothing
  // names is `document.invalid-field` at its entry, so a paste merges no unnamed entry.
  if (images !== undefined) {
    const named = new Set<string>();
    for (const map of [validated.nodes, validatedSources.nodes]) {
      for (const node of Object.values(map)) for (const key of imageKeys(node)) named.add(key);
    }
    for (const key of Object.keys(images)) {
      if (!named.has(key)) return fail('document.invalid-field', pointer(['images', key]));
    }
  }
  let tables: BindingTables | undefined;
  if (Object.hasOwn(value, FRAGMENT_KEY_TABLES)) {
    const read = readTables(value[FRAGMENT_KEY_TABLES], [validated.nodes, validatedSources.nodes]);
    if ('ok' in read) return read;
    tables = deepFreeze(read);
  }
  const frozen = deepFreeze(validated.nodes);
  const frozenSources = deepFreeze(validatedSources.nodes);
  for (const [name, map] of [
    ['nodes', frozen],
    ['sourceNodes', frozenSources],
  ] as const) {
    for (const key of Object.keys(map).sort(byCodeUnits)) {
      const rejected = custom.check(map[key]!);
      if (rejected !== null) return fail(rejected.code, mapPath(name, key, rejected.path));
    }
  }
  return {
    roots: [...rootSet],
    nodes: frozen,
    sources: [...sourceSet],
    sourceNodes: frozenSources,
    sourceHolder: side.holder,
    ...(images === undefined ? {} : { images }),
    ...(tables === undefined ? {} : { tables }),
  };
}

/**
 * V157-F2: the `tables` of a fragment with the nodes `maps`: an object of one or more tables and
 * nothing else, by the model's rules, where the nodes' IDs are taken, and no entry that nothing
 * names.
 */
function readTables(
  value: unknown,
  maps: readonly Readonly<Record<string, NodeV8>>[],
): BindingTables | Failure {
  const at = [FRAGMENT_KEY_TABLES];
  if (!isRecord(value) || Object.keys(value).length === 0) {
    return fail('editor.invalid-clipboard', pointer(at));
  }
  for (const key of Object.keys(value)) {
    if (!CARRIED_TABLES.includes(key)) {
      return fail('editor.invalid-clipboard', pointer([...at, key]));
    }
  }
  const read = validateTables(
    value,
    maps.flatMap((nodes) => Object.keys(nodes)),
  );
  if (!read.ok) return fail(read.code, pointer(at) + read.path);
  const lone = unnamedEntry(
    read.tables,
    maps.flatMap((nodes) => Object.values(nodes)),
  );
  if (lone !== null) return fail('document.invalid-field', pointer([...at, ...lone]));
  return read.tables;
}

/**
 * The paste target (section 6): the scope, else a single selected frame or symbol (frame-like,
 * M7 contract, section 1.2) or section (V174-C5), else the page.
 */
function pasteTarget(tree: TreeView, context: EditContext, symbolsOnly = false): string {
  const { scope, selection = [], activePage } = context;
  const scoped = typeof scope === 'string' ? tree.node(scope) : undefined;
  if (isContainer(scoped) && pageOf(tree, scoped.id) === activePage) {
    // A set holds symbols only and never takes a paste from its scope: its parent does (V-37
    // contract, section 2.1). Neither does a boolean, at any depth (V129-E5).
    return scoped.type === 'symbolSet' ? scoped.parent : outsideBooleans(tree, scoped.id);
  }
  const only = selection.length === 1 ? tree.node(selection[0]!) : undefined;
  if (only?.type === 'symbol' && symbolsOnly && tree.node(only.parent)?.type === 'symbolSet') {
    // A variant is no target (a symbol does not nest): symbols paste beside it, into its set.
    return only.parent;
  }
  if ((isFrameLike(only) || isSection(only)) && pageOf(tree, only.id) === activePage) {
    // A selected set is the target only for a fragment of symbols alone.
    return only.type === 'symbolSet' && !symbolsOnly ? only.parent : only.id;
  }
  return activePage;
}

/** The nodes of `fragment`, its roots on no page. */
const fragmentTree = ({ nodes }: Fragment): TreeView =>
  documentTree({ schemaVersion: 8, id: '', pages: [], nodes });

/** The node objects of the subtree of `root` in `nodes`, in pre-order. */
function subtreeOf(nodes: Readonly<Record<string, NodeV8>>, root: string): NodeV8[] {
  const out: NodeV8[] = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = nodes[stack.pop()!]!;
    out.push(node);
    if (!isContainer(node)) continue;
    for (let i = node.children.length - 1; i >= 0; i -= 1) stack.push(node.children[i]!);
  }
  return out;
}

/**
 * The content of a source for the content match of section 6, rule (2), as canonical text: its
 * size, `fill`, `stroke`, `opacity` (M4-Q18 (a): it reaches every instance under M4-Q15 (a)),
 * children and every descendant; its placement, name, constraints and visibility do not count,
 * nor the lock (V31-S2), the export settings (V165-C4), the ratio lock (V166-C4) or the `exposed` of
 * any node, nor the preferred components of its properties (V171-K4). `all` holds the set of a variant, which is compared as the fragment writer writes it: without its `variant`, with its
 * set's properties (V122-C5).
 */
function contentText(nodes: readonly NodeV8[], all: Readonly<Record<string, NodeV8>>): string {
  const [root, ...rest] = nodes as [SymbolNodeV8, ...NodeV8[]];
  const normalized: NodeV8 = {
    ...withPreferred(standalone(all, root) as SymbolNodeV8, () => []),
    name: '',
    parent: '',
    frame: { x: 0, y: 0, width: root.frame.width, height: root.frame.height },
    rotation: 0,
    constraints: START,
    visible: true,
  };
  // V31-S2, V165-C4, V166-C4, V171-K4: no node's lock, export settings, ratio lock or `exposed`
  // count in the match.
  const matched = [normalized, ...rest].map((node) => {
    const n = withoutExposed(node);
    if (n.locked === undefined && n.aspectLock === undefined) return withoutExportSettings(n);
    const copy: Record<string, unknown> = { ...n };
    delete copy.locked;
    delete copy.aspectLock;
    return withoutExportSettings(copy as NodeV8);
  });
  return JSON.stringify(canonicalNodes(new Map(matched.map((n) => [n.id, n]))));
}

/** How a pasted instance names its source (M7 contract, section 6, M7-Q9 (a)). */
type Resolution =
  | Readonly<{ kind: 'copied' }>
  | Readonly<{ kind: 'linked' }>
  | Readonly<{ kind: 'detached'; source: SymbolNodeV8; planned: Detachment | null }>;

/** The scene nodes the instances of `page` and of the whole document add (section 4.1). */
function expandedCounts(
  document: DocumentV8,
  page: string,
  cache: ExpansionCache,
): { page: number; total: number } {
  let onPage = 0;
  let total = 0;
  pageInstances(document).forEach((ids, index) => {
    for (const id of ids) {
      const instance = document.nodes[id] as InstanceNodeV8;
      const count = cache.count(document, instance.symbol, instance);
      total += count;
      if (document.pages[index]!.id === page) onPage += count;
    }
  });
  return { page: onPage, total };
}

/** What a paste does with an instance of one source of the fragment (section 6). */
type SourceChoice = Resolution['kind'];

/**
 * The choice for each source a fragment instance names, at any level (V122-C5): `copied` when the
 * source is among the copied nodes; else `linked` when `document` has a `symbol` of the carried
 * source's ID and either rule (1) holds for that ID (`links`: this editor's own clipboard, same
 * generation, default ID source, and no command has drawn the ID since the copy) or rule (2)
 * does: its content, and that of every source it reaches in the fragment, serializes equal to the
 * document's symbol of the same ID; else `detached`. A symbol of `leaving`, which the command
 * removes, counts as absent (V156-C2).
 */
function sourceChoices(
  document: DocumentV8,
  fragment: Fragment,
  links: ReadonlySet<string>,
  leaving: ReadonlySet<string>,
): (symbol: string) => SourceChoice {
  const tree = documentTree(document);
  const choices = new Map<string, SourceChoice>();
  const equal = new Map<string, boolean>();
  const isEqual = (symbol: string, nodes: readonly NodeV8[]) => {
    let same = equal.get(symbol);
    if (same === undefined) {
      const local = () => subtree(tree, symbol).map((id) => document.nodes[id]!);
      const read = Object.hasOwn(fragment.nodes, symbol) ? fragment.nodes : fragment.sourceNodes;
      same =
        tree.node(symbol)?.type === 'symbol' &&
        contentText(local(), document.nodes) === contentText(nodes, read);
      equal.set(symbol, same);
    }
    return same;
  };
  const matches = (source: string) => {
    // A source added during the walk is visited by it.
    const reached = new Set([source]);
    for (const symbol of reached) {
      const nodes = sourceSubtree(fragment, symbol);
      if (!isEqual(symbol, nodes)) return false;
      for (const node of nodes) {
        if (node.type !== 'instance') continue;
        for (const { target } of storedReferences(node)) reached.add(target);
      }
    }
    return true;
  };
  return (symbol) => {
    let choice = choices.get(symbol);
    if (choice === undefined) {
      if (Object.hasOwn(fragment.nodes, symbol)) choice = 'copied';
      else if (tree.node(symbol)?.type !== 'symbol' || leaving.has(symbol)) choice = 'detached';
      else choice = links.has(symbol) || matches(symbol) ? 'linked' : 'detached';
      choices.set(symbol, choice);
    }
    return choice;
  };
}

/** The nodes of source `symbol` of a fragment, copied or carried, in pre-order. */
function sourceSubtree(fragment: Fragment, symbol: string): NodeV8[] {
  return subtreeOf(
    Object.hasOwn(fragment.nodes, symbol) ? fragment.nodes : fragment.sourceNodes,
    symbol,
  );
}

/**
 * A fragment's nodes as the override rules read them: a component is a copied symbol, else a
 * carried source, and a layer is looked for where its component is.
 */
function fragmentNodes({ nodes, sourceNodes }: Fragment): NodeAt {
  return (id, source = id) => {
    const map = Object.hasOwn(nodes, source) ? nodes : sourceNodes;
    return Object.hasOwn(map, id) ? map[id] : undefined;
  };
}

/**
 * The components of a fragment as one document without pages, for counts and expansions: the
 * carried sources and the copied symbols. IDs can repeat between the two maps of a fragment that
 * no copy wrote; a copied symbol whose subtree then repeats a carried ID is left out, and its
 * instances are checked in the pasted document only.
 */
function fragmentSources(fragment: Fragment): DocumentV8 {
  const nodes: Record<string, NodeV8> = Object.fromEntries(Object.entries(fragment.sourceNodes));
  for (const [id, node] of Object.entries(fragment.nodes)) {
    if (node.type !== 'symbol') continue;
    const members = subtreeOf(fragment.nodes, id);
    if (members.some((member) => Object.hasOwn(fragment.sourceNodes, member.id))) continue;
    for (const member of members) nodes[member.id] = member;
    // The set of a copied variant is not here, so the variant holds its properties itself.
    nodes[id] = standalone(fragment.nodes, node);
  }
  return { schemaVersion: 8, id: fragment.sourceHolder, pages: [], nodes };
}

/**
 * Each instance of `fragment.nodes`, in fragment order (`order`), resolved against `document` by
 * `choose`; a detached one with its expansion from the carried subtree (null when invalid, M7-X3),
 * its nested instances detached in turn by the same choice (V122-C5). Before any expansion, each
 * detached instance counts the scene nodes it would add as an instance against the caps of section
 * 4.1, on top of the target page's and the document's instances: the first that crosses one fails
 * the paste with `editor.expansion-limit` at its fragment path, and the instances after it are not
 * resolved further. One whose content alone passes the tree depth fails before it is expanded too,
 * since the expansion recurses once per nested level (V122-S3). The fragment is pasted `times`
 * times, which the counts hold together (V156-C2).
 */
function resolveInstances(
  document: DocumentV8,
  fragment: Fragment,
  order: readonly string[],
  choose: (symbol: string) => SourceChoice,
  context: EditContext,
  custom: CustomRules,
  times: number,
): Map<string, Resolution> | Failure {
  const resolved = new Map<string, Resolution>();
  const check = (n: NodeV8) => custom.check(n);
  const holder = fragmentSources(fragment);
  const holderTree = documentTree(holder);
  // Measuring as the editor's cache does, so that the copies are what an instance shows (V124-L9).
  const cache = commandExpansions(check, context.layout);
  let counts: { page: number; total: number } | null = null;
  const detached: string[] = [];
  for (const key of order) {
    const node = fragment.nodes[key]!;
    if (node.type !== 'instance') continue;
    const kind = choose(node.symbol);
    if (kind !== 'detached') {
      resolved.set(key, { kind });
      continue;
    }
    if (sourceHeight(holderTree, node.symbol) > MAX_TREE_DEPTH) {
      return fail('document.invalid-field', mapPath('nodes', key, '/parent'));
    }
    // The caps, before this instance is expanded.
    counts ??= expandedCounts(
      document,
      context.activePage,
      context.expansions ?? commandExpansions(check, context.layout),
    );
    const added = times * cache.count(holder, node.symbol, node);
    counts.page += added;
    counts.total += added;
    if (counts.page > MAX_EXPANDED_NODES || counts.total > MAX_EXPANDED_NODES_TOTAL) {
      return fail('editor.expansion-limit', mapPath('nodes', key));
    }
    detached.push(key);
  }
  if (detached.length === 0) return resolved;
  // One document for every detached instance, each under a key no valid ID has (U+0000).
  const nodes: Record<string, NodeV8> = { ...holder.nodes };
  detached.forEach((key, i) => {
    nodes[`\u0000${i}`] = { ...fragment.nodes[key]!, id: `\u0000${i}` };
  });
  const expanded: DocumentV8 = { ...holder, nodes };
  const sourceOf = (symbol: string) => fragment.sourceNodes[symbol] as SymbolNodeV8;
  detached.forEach((key, i) => {
    const node = fragment.nodes[key] as InstanceNodeV8;
    const result = cache.expand(expanded, `\u0000${i}`);
    const planned =
      result?.ok === true
        ? detachment(node, result.expansion, sourceOf, (symbol) => choose(symbol) === 'detached')
        : null;
    resolved.set(key, { kind: 'detached', source: sourceOf(node.symbol), planned });
  });
  return resolved;
}

/**
 * The text a `paste` reads (M2 contract, section 6; MVP M6b contract, sections 9.3 and 9.4)
 * after its shape checks in field order (`/text` a string, `/at` and `/pointer` points): `text`
 * when given, else the in-memory clipboard (fragment or plain text), else
 * `editor.empty-clipboard`.
 */
export function pasteSource(
  command: Extract<DocumentCommand, { type: 'paste' }>,
  clipboard: string | null | undefined,
): string | Failure {
  const { text, at, pointer } = command as { text?: unknown; at?: unknown; pointer?: unknown };
  if (text !== undefined && typeof text !== 'string') {
    return fail('editor.invalid-command', '/text');
  }
  if (at !== undefined && !isPoint(at)) return fail('editor.invalid-command', '/at');
  if (pointer !== undefined && !isPoint(pointer)) {
    return fail('editor.invalid-command', '/pointer');
  }
  const source = text ?? clipboard ?? null;
  return source === null ? fail('editor.empty-clipboard') : source;
}

/** Whether `text` is fragment text (it starts with the marker line's marker, section 6). */
export function isFragmentText(text: string): boolean {
  return text.startsWith(FRAGMENT_MARKER);
}

/**
 * The plain text of a fragment pasted in text edit mode (MVP M6b contract, section 9.2,
 * M6b-Q8 (a)): the texts of its `text` nodes in paint order (the roots in fragment order, each
 * subtree in pre-order) joined by LF. The carried sources' nodes (`sourceNodes`) and instance
 * overrides are not read. A fragment that fails `parseFragment` fails with its code; one with no
 * text node fails with `editor.unsupported-clipboard`.
 */
export function fragmentPlainText(text: string, custom: CustomRules): string | Failure {
  const fragment = parseFragment(text, custom);
  if ('ok' in fragment) return fragment;
  const texts: string[] = [];
  for (const root of fragment.roots) {
    for (const node of subtreeOf(fragment.nodes, root)) {
      if (node.type === 'text') texts.push(node.runs.map((run) => run.text).join(''));
    }
  }
  return texts.length === 0 ? fail('editor.unsupported-clipboard') : texts.join('\n');
}

/**
 * The paste target (section 6) of `context`: the scope, else a single selected frame or symbol,
 * else the active page; also the parent of a plain-text paste (MVP M6b contract, section 9.3).
 */
export function pasteTargetOf(document: DocumentV8, context: EditContext): string {
  return pasteTarget(documentTree(document), context);
}

/** A fragment made ready to be pasted into a document, once or several times. */
type Prepared = Readonly<{
  /** The target before the command. */
  document: DocumentV8;
  fragment: Fragment;
  /** The nodes of the fragment, root by root, each subtree in pre-order. */
  originals: readonly string[];
  choose: (symbol: string) => SourceChoice;
  resolved: ReadonlyMap<string, Resolution>;
  /** The document's image table with the fragment's entries. */
  images: DocumentV8['images'];
  /**
   * The fragment path at which a failure inside each copy is reported, in the order the copies' IDs
   * are drawn: each root in pre-order, a detached instance followed by its copies in the order of
   * `detachedOriginals`.
   */
  slots: readonly string[];
  /** The failure of the first detached instance with an invalid expansion (M7-X3), or null. */
  invalid: Failure | null;
  /** What the carried styles and variables become, once for all copies (V157-R3 to R5). */
  tables: TablesPlan;
}>;

/**
 * Resolves the instances of `fragment`, read from `source`, for `times` pastes into `document`, and
 * joins its images, styles and variables to the document's; the nodes of `leaving` go with the
 * same command.
 */
function prepare(
  document: DocumentV8,
  fragment: Fragment,
  source: string,
  context: EditContext,
  custom: CustomRules,
  times = 1,
  leaving: ReadonlySet<string> = new Set(),
): Prepared | Failure {
  const tree = fragmentTree(fragment);
  const originals = fragment.roots.flatMap((root) => subtree(tree, root));
  // Rule (1) of section 6: this editor's own clipboard text, in the generation it was copied in,
  // for the carried IDs no command has drawn since the copy.
  const own = typeof context.clipboard === 'string' && source === context.clipboard;
  const links = (own ? context.clipboardLinks : undefined) ?? new Set<string>();
  const choose = sourceChoices(document, fragment, links, leaving);
  const resolved = resolveInstances(document, fragment, originals, choose, context, custom, times);
  if ('ok' in resolved) return resolved;

  // V32-E3: the fragment's image entries join the table; an entry under a key the document holds
  // with other content is `editor.image-invalid` (at the fragment's entry), and the table's size
  // is checked by `finish` (`editor.image-too-large`).
  // The table is copied once and keys are added to the copy (never a spread per entry).
  let images = document.images;
  let copy: Record<string, ImageAsset> | undefined;
  for (const [key, asset] of Object.entries(fragment.images ?? {})) {
    const held = images !== undefined && Object.hasOwn(images, key) ? images[key] : undefined;
    if (held === undefined) {
      copy ??= { ...images };
      copy[key] = asset;
      images = copy;
    } else if (JSON.stringify(held) !== JSON.stringify(asset)) {
      return fail('editor.image-invalid', pointer(['images', key]));
    }
  }
  const slots: string[] = [];
  let invalid: Failure | null = null;
  for (const id of originals) {
    slots.push(mapPath('nodes', id));
    const how = resolved.get(id);
    if (how?.kind !== 'detached') continue;
    if (how.planned === null) invalid ??= fail('editor.invalid-expansion', mapPath('nodes', id));
    else for (const key of detachedOriginals(how.planned)) slots.push(mapPath('sourceNodes', key));
  }
  // V157-R1: the own clipboard in its generation names the document's own entries. Else, by R2,
  // those count that the nodes to be written name.
  const inPlace = own && context.clipboardInPlace === true;
  const named = originals.flatMap((id) => {
    const how = resolved.get(id);
    if (how?.kind !== 'detached') return refsOf(fragment.nodes[id]!);
    return how.planned === null ? [] : detachedRefs(how.planned);
  });
  const tables =
    inPlace || fragment.tables === undefined
      ? NO_TABLES
      : planTables(document, fragment.tables, named, [
          ...Object.values(fragment.nodes),
          ...Object.values(fragment.sourceNodes),
        ]);
  return { document, fragment, originals, choose, resolved, images, slots, invalid, tables };
}

/** Joins the images of `prepared`, and its new entries under `entryIds`, to those of `draft`. */
function addTables(draft: Draft, prepared: Prepared, entryIds: readonly string[]): void {
  draft.setImages(prepared.images);
  addEntries(draft, prepared.tables, entryIds);
}

/**
 * The nodes of a fragment as the paste into `target` shows them, for what the overrides of an
 * instance are compared with (V172-K1): with the variables of `draft`, the added ones included.
 * `placed` gives a node that the paste writes its variables and mode there; a linked component is
 * the document's own, so its names are too. `modeOf` answers undefined for a mode that goes away.
 */
function pastedNodes(
  draft: Draft,
  { document, fragment, choose, tables }: Prepared,
  entryIds: readonly string[],
  target: string,
) {
  const nodeAt = fragmentNodes(fragment);
  const { variables } = draft.tables;
  if (variables === undefined) {
    return { nodeAt, placed: <T extends NodeV8>(node: T) => node, modeOf: () => undefined };
  }
  const known = new Set(variables.modes.map(({ id }) => id));
  const named = entryNames(tables, entryIds);
  const modeOf = (mode: string | undefined) => {
    const now = mode === undefined ? undefined : named.modeOf(mode);
    return now !== undefined && known.has(now) ? now : undefined;
  };
  const placed = <T extends NodeV8>(node: T): T => {
    let next: NodeV8 = node;
    if (node.bindings !== undefined) {
      const refs = Object.entries<BindingRef>(node.bindings).flatMap(([key, ref]) => {
        if ('style' in ref) return [[key, ref] as const];
        const now = named.refOf(ref);
        // A copy follows a variable that has its value in some mode, else it loses the binding
        // (`Draft.followCopies`).
        const follows = variables.modes.some(({ id }) =>
          bindingHolds(node, key as BindingKey, now, draft.tables, id),
        );
        return follows ? [[key, now] as const] : [];
      });
      next = { ...next, bindings: Object.fromEntries(refs) };
    }
    const mode = ownMode(node);
    return (mode === undefined ? next : { ...next, variableMode: modeOf(mode) }) as T;
  };
  const shown = (id: string, source = id) => {
    const node = nodeAt(id, source);
    const linked = !Object.hasOwn(fragment.nodes, source) && choose(source) === 'linked';
    return node === undefined || linked ? node : placed(node);
  };
  const written = (id: string) => (Object.hasOwn(fragment.nodes, id) ? shown(id) : undefined);
  const at = variableModes(written, documentModes(document)(target) ?? variables.mode);
  const copies = {
    has: (source: string) => Object.hasOwn(fragment.nodes, source),
    original: nodeAt,
  };
  return { nodeAt: Object.assign(shown, { modes: { variables, at }, copies }), placed, modeOf };
}

/**
 * Writes one copy of the fragment into `draft`, with `ids` in the order of `slots` and the added
 * entries under `entryIds`. `targetOf` names the parent of a root's copy, whose list of children
 * the caller sets, and `placed` gives the copy its place there. Returns the copies of the roots.
 */
function writeCopies(
  draft: Draft,
  prepared: Prepared,
  ids: readonly string[],
  entryIds: readonly string[],
  targetOf: (root: NodeV8) => string,
  placed: (root: NodeV8) => NodeV8,
): readonly string[] {
  const { document, fragment, originals, choose, resolved, tables } = prepared;
  const rootSet = new Set(fragment.roots);
  const shownIn = new Map<string, ReturnType<typeof pastedNodes>>();
  // Those of the root that is being written.
  let target = '';
  let pasted!: ReturnType<typeof pastedNodes>;
  let nodeAt!: NodeAt;
  const copyOf = new Map<string, string>();
  const firstSlot = new Map<string, number>();
  let next = 0;
  for (const id of originals) {
    copyOf.set(id, ids[next++]!);
    firstSlot.set(id, next);
    const how = resolved.get(id);
    if (how?.kind === 'detached' && how.planned !== null) {
      next += detachedOriginals(how.planned).length;
    }
  }
  // With its source copied, an instance refers to the copy, and its overrides name the copies of
  // the source's nodes; a linked one keeps its source and keys (M6a contract, section 9, M7-T3).
  // So does each level its keys go through, and an override that shows a component which is
  // neither copied nor linked is removed (V122-C5).
  const link = (node: InstanceNodeV8, mode = nodeAt.modes?.at(node.id)): InstanceNodeV8 => {
    const own = pasted.placed(node);
    let kept = withoutReferences(
      inMode(nodeAt, mode),
      own,
      (symbol) => choose(symbol) === 'detached',
    );
    // `renameEntries` gives the copies their names, once.
    if (own !== node) {
      const { bindings, variableMode } = node;
      kept = {
        ...kept,
        ...(bindings === undefined ? {} : { bindings }),
        ...(variableMode === undefined ? {} : { variableMode }),
      };
    }
    return renamedReferences(nodeAt, kept, copyOf);
  };
  for (const id of originals) {
    const node = fragment.nodes[id]!;
    const root = rootSet.has(id);
    if (root) {
      target = targetOf(node);
      pasted = shownIn.get(target) ?? pastedNodes(draft, prepared, entryIds, target);
      shownIn.set(target, pasted);
      nodeAt = pasted.nodeAt;
    }
    const own = copyOf.get(id)!;
    const parent = root ? target : copyOf.get(node.parent)!;
    const how = resolved.get(id);
    if (how?.kind === 'detached') {
      // A frame as `detachInstances` makes one (section 5.2), from the carried subtree; with
      // an invalid expansion the trial builds it empty, and the paste fails after it.
      let slot = firstSlot.get(id)!;
      const frame =
        how.planned === null
          ? detachedFrame(node as InstanceNodeV8, how.source, own, parent, [])
          : detachInto(
              draft,
              withPlaceModes(how.planned, pasted.modeOf, nodeAt.modes?.at(node.parent)),
              own,
              parent,
              () => ids[slot++]!,
              link,
            );
      // The frame's own size: that of its content where the instance hugs (V125-D1).
      draft.setDetached(root ? placed(frame) : frame);
      continue;
    }
    const copy: Record<string, unknown> = {
      ...(node.type === 'instance'
        ? link(node)
        : copiedPreferred(node, fragment.nodes, copyOf, document)),
      id: own,
      parent,
    };
    if (isContainer(node)) copy.children = node.children.map((child) => copyOf.get(child)!);
    draft.markCopied(own);
    // A root's mapped placement is validated again; the rest is as the fragment checks left it.
    if (root) draft.set(placed(copy as NodeV8));
    else draft.setChecked(copy as NodeV8, true);
  }
  renameEntries(draft, tables, entryIds, ids);
  return fragment.roots.map((id) => copyOf.get(id)!);
}

/** The joint page box of the fragment's roots, a path by its curve, not its handles (V-26). */
function rootsBox({ roots, nodes }: Fragment): Frame {
  return boundsOfPoints(
    roots.flatMap((id) => contentCorners(nodes[id]!, (child) => nodes[child])),
  )!;
}

/** `node` from the page, moved by the page vector `(dx, dy)`, in the space of `target`. */
function placedIn(tree: TreeView, target: string, node: NodeV8, dx: number, dy: number): NodeV8 {
  const frame =
    dx === 0 && dy === 0
      ? node.frame
      : { ...node.frame, x: node.frame.x + dx, y: node.frame.y + dy };
  if (tree.page(target) !== undefined) return { ...node, frame };
  const space = spaceOf(tree, target);
  return {
    ...node,
    ...relocate(frame, node.rotation, IDENTITY, 0, space.matrix, space.rotation),
  };
}

/**
 * `paste` (section 6): the fragment from `text`, else the in-memory clipboard. Its roots go on top
 * of the target (a section on top of the nearest ground there, V174-C5) in fragment order, each at
 * its page placement mapped into the target's space, moved first by the page vector that brings the
 * roots' joint page bounds centre to `at`. A copied source becomes a new, independent `symbol`
 * (M7-Q10 (a)); a copied instance refers to the copy of its copied source, else is linked to its
 * carried source or pasted detached (M7-Q9 (a), M7 contract, section 6). Every check, the target's
 * tree and clip depth included, runs on a build with placeholder IDs first, so a failed paste draws
 * no ID (S8); IDs are then drawn root by root in paint order, each subtree in pre-order, a detached
 * instance's copies right after the instance in the source's pre-order, nested detached ones
 * likewise (V122-C5), and last those of the modes, styles and variables the paste adds (V157-R6).
 * Failures inside a pasted node are reported at its fragment path (a detached copy's at its carried
 * node in `sourceNodes`).
 */
export function paste(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'paste' }>,
  context: EditContext,
  custom: CustomRules,
  finish: Finish,
): EditResult {
  const source = pasteSource(command, context.clipboard);
  if (typeof source !== 'string') return source;
  const { at } = command;
  const fragment = parseFragment(source, custom);
  if ('ok' in fragment) return fragment;
  const prepared = prepare(document, fragment, source, context, custom);
  if ('ok' in prepared) return prepared;
  const { slots } = prepared;
  const tree = documentTree(document);
  const symbolsOnly = fragment.roots.every((root) => fragment.nodes[root]!.type === 'symbol');
  const target = pasteTarget(tree, context, symbolsOnly);
  let dx = 0;
  let dy = 0;
  if (at !== undefined) {
    const bounds = rootsBox(fragment);
    dx = at.x - (bounds.x + bounds.width / 2);
    dy = at.y - (bounds.y + bounds.height / 2);
  }
  const ground = groundAt(tree, target);
  const targetOf = (root: NodeV8) => (isSection(root) ? ground : target);
  const build = (ids: readonly string[], entryIds: readonly string[]): EditResult => {
    const draft = new Draft(document);
    addTables(draft, prepared, entryIds);
    const parents: string[] = [];
    const copies = writeCopies(draft, prepared, ids, entryIds, targetOf, (root) => {
      parents.push(root.parent);
      return placedIn(tree, root.parent, root, dx, dy);
    });
    for (const parent of new Set(parents)) {
      const pasted = copies.filter((_, index) => parents[index] === parent);
      draft.setChildren(parent, [...childrenOf(tree, parent), ...pasted]);
    }
    const deep = treeDepthViolation(draft, copies);
    if (deep !== null) return fail('document.invalid-field', nodePath(deep, '/parent'));
    return success(withoutUnusedStyles(finish(draft), draft), draft, copies, copies);
  };
  const placeholders = placeholderIds(document, slots.length);
  const standIns = standInIds(document, prepared.tables);
  const trial = build(placeholders, standIns);
  if (!trial.ok) return reportAt(trial, placeholders, slots);
  // An invalid expansion of a detached instance (M7-X3) fails after the paste's own checks, as
  // in the source deletion rule (section 5.4), at the instance's fragment path.
  if (prepared.invalid !== null) return prepared.invalid;
  const { tables } = prepared;
  const drawn = drawPasteIds(document, context.ids, slots.length, tables, standIns, trial.document);
  return 'ok' in drawn ? drawn : build(drawn.nodes, drawn.entries);
}

/**
 * Whether the root `root` of the tree `from` may be a child of `owner`, a page or a container, by
 * the rules `moveNodes` applies.
 */
function takes(tree: TreeView, owner: string, from: TreeView, root: string): boolean {
  const parent = tree.node(owner);
  const { type } = from.node(root)!;
  if (type === 'section') return parent === undefined || isSection(parent);
  if (parent?.type === 'symbolSet') return type === 'symbol';
  return !holdsSources(tree, owner) || unfitSource(from, root) === undefined;
}

/**
 * The copy `node` of a root in the place of `target`, a child of an auto-layout frame (V156-C2): it
 * takes the target's `layoutPosition`, and out of the flow no axis fills (V78-E7).
 */
function positionedAs(target: NodeV8, node: NodeV8): NodeV8 {
  const absolute = isAbsolute(target);
  if (!absolute) return withPosition(node, false);
  const { horizontal, vertical } = layoutSizingOf(node);
  const sized = withSizing(node, {
    horizontal: horizontal === 'fill' ? 'fixed' : horizontal,
    vertical: vertical === 'fill' ? 'fixed' : vertical,
  });
  return withPosition(sized, true);
}

/**
 * `pasteReplace` (V-156 contract, C1 to C3): each listed node without a listed ancestor gives its
 * place among its siblings and the top left corner of its page box to a copy of the fragment, and
 * is removed as `deleteNodes` removes it, in one edit. As in `paste`, a trial with placeholder IDs
 * runs every check first; the IDs of the copies are drawn target by target in paint order, then
 * those of the instances that lose their component, then those of the entries that the command adds
 * once for all targets (V157-R6).
 */
export function pasteReplace(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'pasteReplace' }>,
  context: EditContext,
  custom: CustomRules,
  expansions: ExpansionCache,
  finish: Finish,
): EditResult {
  const checked = arranged(document, command.ids, context, () => null);
  if ('ok' in checked) return checked;
  const { text } = command as { text?: unknown };
  if (text !== undefined && typeof text !== 'string') {
    return fail('editor.invalid-command', '/text');
  }
  const source = text ?? context.clipboard ?? null;
  if (source === null) return fail('editor.empty-clipboard');
  // The plain text of a text edit mode copy is no fragment, whatever it starts with.
  if (text === undefined && context.clipboardPlain === true) {
    return fail('editor.unsupported-clipboard');
  }
  const fragment = parseFragment(source, custom);
  if ('ok' in fragment) return fragment;
  const { tree } = checked;
  const content = fragmentTree(fragment);
  const refused = command.ids.findIndex(
    (id) =>
      checked.roots.includes(id) &&
      fragment.roots.some((root) => !takes(tree, tree.node(id)!.parent, content, root)),
  );
  if (refused >= 0) return fail('editor.invalid-parent', `/ids/${refused}`);

  const order = preorder(document, tree, context.activePage);
  const targets = [...checked.roots].sort((a, b) => order.get(a)! - order.get(b)!);
  const removed = new Set(targets.flatMap((id) => subtree(tree, id)));
  const gone = removedSources(document, removed);
  const prepared = prepare(document, fragment, source, context, custom, targets.length, gone);
  if ('ok' in prepared) return prepared;
  const box = rootsBox(fragment);
  const count = prepared.slots.length;
  const copies: string[] = [];
  return withDetach(
    document,
    orphanedInstances(document, removed),
    gone,
    context.ids,
    expansions,
    (draft, ids, entryIds) => {
      copies.length = 0;
      addTables(draft, prepared, entryIds);
      const inPlaceOf = new Map<string, readonly string[]>();
      targets.forEach((id, index) => {
        const target = document.nodes[id]!;
        const { parent } = target;
        const { x, y } = boundsOf(document, [id])!;
        const flows = autoLayoutOf(tree.node(parent)) !== null;
        const own = ids.slice(index * count, (index + 1) * count);
        const made = writeCopies(
          draft,
          prepared,
          own,
          entryIds,
          () => parent,
          (root) => {
            const placed = placedIn(tree, parent, root, x - box.x, y - box.y);
            return flows ? positionedAs(target, placed) : placed;
          },
        );
        // The slot is the copies', whatever their size (V48-E1).
        for (const copy of made) draft.keepIndex(copy, true);
        inPlaceOf.set(id, made);
        copies.push(...made);
      });
      for (const parent of new Set(targets.map((id) => document.nodes[id]!.parent))) {
        const children = childrenOf(tree, parent);
        draft.setChildren(
          parent,
          children.flatMap((child) => inPlaceOf.get(child) ?? [child]),
        );
      }
      for (const id of removed) draft.remove(id);
    },
    (draft) => {
      const deep = treeDepthViolation(draft, copies);
      if (deep !== null) return fail('document.invalid-field', nodePath(deep, '/parent'));
      return success(withoutUnusedStyles(finish(draft), draft), draft, [...copies], copies);
    },
    {
      slots: targets.flatMap(() => prepared.slots),
      invalid: prepared.invalid,
      tables: prepared.tables,
    },
  );
}
