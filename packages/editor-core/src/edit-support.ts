import {
  isPropertyText,
  isValidId,
  splitOverridePath,
  tableIds,
  type DocumentV8,
  type NodeV8,
  type PathData,
} from '@vector-studio/model';
import {
  definedPropertyIds,
  ownDefinitions,
  renamedValues,
  withDefinitions,
  withRenamedRefs,
} from './component-properties.js';
import type { CopiedStyle } from './copy-style.js';
import {
  fail,
  type AbsoluteStart,
  type Draft,
  type Failure,
  type GestureOrigin,
  type SizeStart,
} from './draft.js';
import type { BooleanResults } from './boolean-result.js';
import { expansionFailure, type ExpansionCache } from './expansion.js';
import { deepFreeze } from './freeze.js';
import { valuesAt, withValuesAt } from './override-paths.js';
import type { CustomDefaults, CustomFailure } from './extensions.js';
import { symbolCycle, type SymbolCycle } from './symbol-cycle.js';
import type { ScaledAxes, TextLayouter } from './text.js';
import {
  clipDepthViolation,
  documentTree,
  holdsSources,
  instanceClipViolation,
  instanceTreeViolation,
  isSection,
  isolationViolation,
  spreadClipChange,
  nestedSymbolViolation,
  nodePath,
  symbolChange,
  unfitSource,
} from './tree.js';
import type { IdSource, PagePoint } from './types.js';

// Shared support for the document edits (`edits.ts`) and the arrange commands (`arrange.ts`):
// result and context types, argument checks, the structural rules of M1 section 4.3.1 and ID
// drawing. Kept apart so that neither module imports the other.

export type EditResult =
  | Readonly<{
      ok: true;
      document: DocumentV8;
      /** Nodes created, changed or removed. */
      touched: readonly string[];
      /** Nodes or pages the command created. */
      created: readonly string[];
      /** The IDs the command returns when they are not `created` (the path commands, M3). */
      ids?: readonly string[];
      /** V145-D1: each root that `duplicateNodes` copied, with its copy. */
      copies?: readonly (readonly [original: string, copy: string])[];
      /** V-34 section 4.1: placement targets, which a gesture carries to its commit. */
      placed?: readonly string[];
      /** V48-E1: whether the last placement of a node keeps its index, carried likewise. */
      indexed?: readonly (readonly [string, boolean])[];
      /** V78-P2: the absolute children the edit mapped, for the gesture's next update. */
      starts?: ReadonlyMap<string, AbsoluteStart>;
      /** V147-E2: the frames that took a variable's size, likewise. */
      sizes?: ReadonlyMap<string, SizeStart>;
      /** V122-P5, P7: the stand-in IDs of properties whose own `withPropertyIds` draws. */
      properties?: readonly string[];
    }>
  | Failure;

/** The extension checks edits need (an `ExtensionRegistry`). */
export type CustomRules = Readonly<{
  check(node: NodeV8): CustomFailure | null;
  defaults(customType: string): CustomDefaults;
  /** Frame-local path geometry of a custom node, or null (E41 boolean inputs, section 2.1). */
  geometry?(node: NodeV8): PathData | null;
}>;

export type EditContext = Readonly<{
  ids: IdSource;
  custom?: CustomRules;
  /** Creation without `parent` uses this page's root. */
  activePage: string;
  /** False during a gesture update: groups refit only at commit (section 4.2). */
  refit?: boolean;
  /**
   * A gesture's pre-gesture document. A container resized during the gesture applies the resize
   * rules from its state there, so each update is independent of the ones before it.
   */
  resizeBase?: DocumentV8;
  /** Set while `setFrames` resizes by hand: the axes the handle scales. */
  resizing?: ScaledAxes;
  /** On a gesture update, where absolute children start from (V78-P2). */
  gestureOrigin?: GestureOrigin;
  /**
   * The session state `paste` reads (M2 contract, section 6): the in-memory clipboard, used when
   * the command has no `text`, and the scope and selection that pick its target parent.
   */
  clipboard?: string | null;
  /** Whether `clipboard` is the plain text of a text edit mode copy, which is no fragment. */
  clipboardPlain?: boolean;
  /**
   * The carried source IDs by which `paste` may link an instance of `clipboard` alone (M7
   * contract, section 6, rule (1)): those of the clipboard's fragment while it was copied in the
   * editor's current clipboard generation, with the default ID source, less every ID a command
   * has drawn since the copy. Absent or empty: rule (1) links nothing.
   */
  clipboardLinks?: ReadonlySet<string>;
  /**
   * V157-R1: whether `clipboard` is a fragment copied in the editor's current clipboard
   * generation, whatever the ID source, so that a paste of it can trust its table IDs.
   */
  clipboardInPlace?: boolean;
  /** The style `pasteStyle` applies (V54-E3), or null. */
  copiedStyle?: CopiedStyle | null;
  scope?: string | null;
  selection?: readonly string[];
  /**
   * V-25 slice 4 (`EditorOptions.adoptIntoFrames`): `insertImages` places its rectangles in the
   * innermost frame under `at` (V32-E2) instead of on the active page.
   */
  adoptIntoFrames?: boolean;
  /**
   * The editor's expansion cache (M7 contract, M7-X4), which the expansion checks of every
   * command use; without it a command uses a fresh cache with `custom`'s check.
   */
  expansions?: ExpansionCache;
  /** The editor's boolean results (V129-R4); without them a boolean's bounds are its frame. */
  booleans?: BooleanResults;
  /**
   * The editor's text layout through its cache (M6a contract, section 5); absent without a port,
   * so an edit that needs a layout fails with `editor.no-text-layout`.
   */
  layout?: TextLayouter | undefined;
}>;

export const ID_ATTEMPTS = 1000;
export const PENDING_ID = 'pending';

export function freshId(document: DocumentV8, ids: IdSource): string | null {
  // V39-S3: style, variable and mode IDs are taken too.
  const tables = new Set(tableIds(document));
  for (let attempt = 0; attempt < ID_ATTEMPTS; attempt += 1) {
    const id = ids();
    if (
      isValidId(id) &&
      !document.pages.some((page) => page.id === id) &&
      !Object.hasOwn(document.nodes, id) &&
      !tables.has(id)
    ) {
      return id;
    }
  }
  return null;
}

/**
 * An ID for a new component property (V122-P5), which no node, page, table entry or property of
 * `document` has: `editor.duplicate-id` without one, and `editor.invalid-property` at `/id` for a
 * drawn ID that V122-P1 refuses.
 */
export function freshPropertyId(document: DocumentV8, ids: IdSource): string | Failure {
  const taken = definedPropertyIds(Object.values(document.nodes));
  for (let attempt = 0; attempt < ID_ATTEMPTS; attempt += 1) {
    const id = freshId(document, ids);
    if (id === null) break;
    if (taken.has(id)) continue;
    return isPropertyText(id) ? id : fail('editor.invalid-property', '/id');
  }
  return fail('editor.duplicate-id');
}

/**
 * `result` with a drawn ID for each new property (V122-P5) and for each one that a set took over
 * under a taken ID (V122-P7), also in the IDs the command returns: the edit gave those IDs that
 * nothing in the document has, so that a failed command draws none.
 */
export function withPropertyIds(result: EditResult, ids: IdSource): EditResult {
  if (!result.ok || result.properties === undefined) return result;
  let { document, ids: returned } = result;
  const { properties, ...rest } = result;
  for (const from of properties) {
    const to = freshPropertyId(document, ids);
    if (typeof to !== 'string') return to;
    const nodes = { ...document.nodes };
    for (const id of result.touched) {
      const node = nodeOf(document, id);
      if (node !== undefined) nodes[id] = renamedProperty(node, from, to);
    }
    document = deepFreeze({ ...document, nodes });
    returned = returned?.map((id) => (id === from ? to : id));
  }
  return { ...rest, document, ...(returned === undefined ? {} : { ids: returned }) };
}

/** `node` with property `from` named `to` in its definitions, references and values. */
function renamedProperty(node: NodeV8, from: string, to: string): NodeV8 {
  let next = node;
  const definitions = ownDefinitions(node);
  if (definitions.some(({ id }) => id === from)) {
    next = withDefinitions(
      next,
      definitions.map((entry) => (entry.id === from ? { ...entry, id: to } : entry)),
    );
  }
  next = withRenamedRefs(next, new Map([[from, to]]));
  if (next.type !== 'instance') return next;
  let instance = next;
  for (const key of [null, ...Object.keys(instance.overrides ?? {})]) {
    const at = key === null ? [] : splitOverridePath(key);
    const values = valuesAt(instance, at);
    if (values === undefined || !Object.hasOwn(values, from)) continue;
    instance = withValuesAt(instance, at, renamedValues(values, new Map([[from, to]])));
  }
  return instance;
}

export function uniqueIds(ids: unknown): readonly string[] | null {
  if (!Array.isArray(ids)) return null;
  const seen = new Set<string>();
  for (const id of ids as unknown[]) {
    if (typeof id !== 'string' || seen.has(id)) return null;
    seen.add(id);
  }
  return [...seen];
}

export function nodeOf(document: DocumentV8, id: unknown): NodeV8 | undefined {
  return typeof id === 'string' && Object.hasOwn(document.nodes, id)
    ? document.nodes[id]
    : undefined;
}

/**
 * V174-K3: `code` at `/ids/<n>` for the first section among `ids`, whose nodes exist, or null: a
 * section cannot hold what the command would store.
 */
export function refusedSection(document: DocumentV8, ids: readonly string[]): Failure | null {
  const at = ids.findIndex((id) => isSection(document.nodes[id]));
  return at < 0 ? null : fail('editor.invalid-command', `/ids/${at}`);
}

/** V174-C4: the refusal of a command that would put one of `ids` where no section can be. */
export function misplacedSection(document: DocumentV8, ids: readonly string[]): Failure | null {
  return ids.some((id) => isSection(document.nodes[id]))
    ? fail('editor.invalid-parent', '/ids')
    : null;
}

export function inserted<T>(list: readonly T[], index: number, items: readonly T[]): T[] {
  return [...list.slice(0, index), ...items, ...list.slice(index)];
}

/**
 * The structural rules checked after a command's document is built, in the section 4.3.1 table
 * order: every touched mask group keeps a path as its first child and no touched node, nor one below
 * it, is in a boolean that cannot be (V175-E2, `editor.invalid-parent` at its `/parent`), then no
 * `symbol` lands inside a `symbol` (M7 contract, section 5.3, `editor.nested-symbol` at the first such node's `/parent`),
 * then no source reaches itself (`cycle`, V122-S2, `editor.symbol-cycle` at the instance's
 * `/parent`), then the clip depth of the subtrees whose ancestry changed.
 */
export function structural(
  document: DocumentV8,
  touched: Iterable<string>,
  clipRoots: readonly string[],
  nestingRoots: readonly string[] = [],
  cycle: SymbolCycle | null = null,
): Failure | null {
  const tree = documentTree(document);
  for (const id of touched) {
    const node = nodeOf(document, id);
    if (node !== undefined && holdsSources(tree, id)) {
      const other = unfitSource(tree, id);
      if (other !== undefined) return fail('editor.invalid-parent', nodePath(other, '/parent'));
    }
    if (node?.type !== 'maskGroup') continue;
    if (document.nodes[node.children[0]!]?.type !== 'path') {
      return fail('editor.invalid-mask-source', nodePath(id, '/children/0'));
    }
  }
  const nested = nestingRoots.length === 0 ? null : nestedSymbolViolation(document, nestingRoots);
  if (nested !== null) return fail('editor.nested-symbol', nodePath(nested, '/parent'));
  if (cycle !== null) return fail('editor.symbol-cycle', nodePath(cycle.instance, '/parent'));
  // The M7-S5 clip depth of instances follows, in page order, in `success`.
  const deep = clipDepthViolation(tree, clipRoots, false);
  return deep === null ? null : fail('editor.clip-depth', nodePath(deep, '/parent'));
}

/**
 * The rules every command's result passes after `Draft.finish`, in the M1 section 4.3.1 order
 * extended by the M7 contract, section 5.5: the M7-S5 tree depth of the instances the change can
 * deepen (`document.invalid-field`), the structural rules (mask source, nesting, reference
 * cycles, the clip depth of the changed subtrees), the M7-S5 clip depth of the instances the change can deepen
 * (`editor.clip-depth`), the isolation count of the change (`editor.isolation-depth`, MVP M4
 * contract, section 4.3), then every expansion's validity and the caps. The depth checks visit
 * only the instances of `symbolChange` (section 5.3): those in a created, reparented or retyped
 * subtree and every instance that reaches a source that holds one, in one or several steps
 * (V122-S3), so a change that adds nothing to a source and moves no instance checks none. A
 * reference cycle (V122-S2) is looked for first, since the depths are finite only without one; when
 * there is one the depth checks are skipped and it is reported at its place among the rules.
 */
export function success(
  document: DocumentV8 | Failure,
  draft: Draft,
  created: readonly string[],
  clipRoots: readonly string[] = [],
): EditResult {
  if ('ok' in document) return document;
  const change = symbolChange(draft.base, document, draft.touched);
  const tree = documentTree(document);
  const cycle = symbolCycle(document, change.references);
  const tall = cycle === null ? instanceTreeViolation(tree, change.instances) : null;
  if (tall !== null) return fail('document.invalid-field', nodePath(tall, '/parent'));
  // V109-R5b: a rectangle's or ellipse's first inner shadow with spread adds a clip level.
  const spread = spreadClipChange(draft.base, document, draft.touched);
  const rejected = structural(
    document,
    draft.touched,
    spread.roots.length === 0 ? clipRoots : [...clipRoots, ...spread.roots],
    change.roots,
    cycle,
  );
  if (rejected !== null) return rejected;
  const deep = instanceClipViolation(
    tree,
    spread.instances.length === 0 ? change.instances : [...change.instances, ...spread.instances],
  );
  if (deep !== null) return fail('editor.clip-depth', nodePath(deep, '/parent'));
  // The isolation count right after the clip depth (MVP M4 contract, sections 4.3 and 4.4).
  const isolated = isolationViolation(draft.base, document, draft.touched);
  if (isolated !== null) return fail('editor.isolation-depth', nodePath(isolated, '/parent'));
  // Then the expansions of every instance (M7 contract, sections 3 and 4.1, order of 5.5).
  const expansion =
    draft.expansions === undefined
      ? null
      : expansionFailure(document, draft.expansions, { base: draft.base, touched: draft.touched });
  if (expansion !== null) return expansion;
  const starts = draft.absoluteStarts();
  const sizes = draft.sizeStarts();
  const result = {
    ok: true as const,
    document,
    touched: [...draft.touched],
    created,
    ...(starts.size === 0 ? {} : { starts }),
    ...(sizes.size === 0 ? {} : { sizes }),
    ...(draft.properties.length === 0 ? {} : { properties: draft.properties }),
  };
  // V-34 section 4.1: a gesture accumulates its placement targets.
  if (draft.placed.size === 0 && draft.indexed.size === 0) return result;
  return {
    ...result,
    placed: [...draft.placed],
    indexed: [...draft.indexed],
  };
}

export function isPoint(value: unknown): value is PagePoint {
  const point = value as PagePoint | null;
  return (
    typeof point === 'object' &&
    point !== null &&
    typeof point.x === 'number' &&
    Number.isFinite(point.x) &&
    typeof point.y === 'number' &&
    Number.isFinite(point.y)
  );
}

/**
 * `count` placeholder IDs (`pending-1`, `pending-2`, ...) that no page or node of `document` has,
 * for the trial build a creating command checks before it draws any ID (M2 contract, S8).
 */
export function placeholderIds(document: DocumentV8, count: number): string[] {
  const placeholders: string[] = [];
  const tables = new Set(tableIds(document));
  for (let n = 1; placeholders.length < count; n += 1) {
    const id = `${PENDING_ID}-${n}`;
    if (
      !document.pages.some((page) => page.id === id) &&
      !Object.hasOwn(document.nodes, id) &&
      !tables.has(id)
    ) {
      placeholders.push(id);
    }
  }
  return placeholders;
}

/** A trial failure inside the copy `from[i]` reported at the fragment path `to[i]`. */
export function reportAt(
  failure: Failure,
  from: readonly string[],
  to: readonly string[],
): Failure {
  const path = failure.path;
  for (let i = 0; path !== undefined && i < from.length; i += 1) {
    const prefix = nodePath(from[i]!);
    if (path === prefix || path.startsWith(`${prefix}/`)) {
      return fail(failure.code, to[i]! + path.slice(prefix.length));
    }
  }
  return failure;
}

/** As `reportAt`, for a failure reported at node `to[i]` instead. */
export function remapFailure(
  failure: Failure,
  from: readonly string[],
  to: readonly string[],
): Failure {
  return reportAt(
    failure,
    from,
    to.map((id) => nodePath(id)),
  );
}

/**
 * Draws `count` fresh IDs (M2 contract, S8) in call order: each must be a valid ID that no page,
 * node or table entry (V39-S3) of `document` has and that this draw has not returned; at most
 * `ID_ATTEMPTS` calls per ID. Null when an ID cannot be drawn (`editor.duplicate-id`). Callers run every other check
 * first, so a failed command draws no ID.
 */
export function drawIds(document: DocumentV8, ids: IdSource, count: number): string[] | null {
  const drawn: string[] = [];
  // V39-S3: style, variable and mode IDs are taken too.
  const seen = new Set<string>(tableIds(document));
  for (let i = 0; i < count; i += 1) {
    let id: string | null = null;
    for (let attempt = 0; attempt < ID_ATTEMPTS && id === null; attempt += 1) {
      const next = ids();
      if (
        isValidId(next) &&
        !seen.has(next) &&
        !document.pages.some((page) => page.id === next) &&
        !Object.hasOwn(document.nodes, next)
      ) {
        id = next;
      }
    }
    if (id === null) return null;
    seen.add(id);
    drawn.push(id);
  }
  return drawn;
}
