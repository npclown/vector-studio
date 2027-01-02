import type {
  BooleanOp,
  Command,
  CommandResult,
  DocumentV8,
  NodeV8,
  PageV8,
  ReorderOp,
} from '@vector-studio/react';
import { EN_MESSAGES, type Messages } from './messages.js';
import type { ActionButton } from './toolbar-model.js';

// MVP M8 contract, section 7.2 (M8-L2 to L4): the layer panel's pure parts, internal to the
// package and unit-tested as functions with a real editor (M8-Q3 (a)). layers.tsx renders them.

/**
 * A text field's edit: `invalid` marks the field `aria-invalid` and sends nothing; otherwise
 * `command` is sent, or nothing when it is null (the value is unchanged).
 */
export type FieldEdit = Readonly<{ invalid: boolean; command: Command | null }>;

const UNCHANGED: FieldEdit = Object.freeze({ invalid: false, command: null });
const INVALID: FieldEdit = Object.freeze({ invalid: true, command: null });

/** A name is invalid when it is empty or only white space; it is committed as typed. */
const blank = (name: string): boolean => name.trim() === '';

// ---------------------------------------------------------------------------------------------
// Pages (M8-L2)

/** One page button: test ID `page-<id>`, the page name as its label, pressed when active. */
export type PageButton = Readonly<{
  id: string;
  testId: string;
  label: string;
  pressed: boolean;
  command: Command;
}>;

/** The page buttons, one per page in document order, the active one pressed (`setActivePage`). */
export function pageButtons(pages: readonly PageV8[], active: string): readonly PageButton[] {
  return pages.map((page) => ({
    id: page.id,
    testId: `page-${page.id}`,
    label: page.name,
    pressed: page.id === active,
    command: { type: 'setActivePage', id: page.id },
  }));
}

/** The rename of a page to `name` (`renamePage`): blank is invalid, the same name sends nothing. */
export function renamePageEdit(page: PageV8, name: string): FieldEdit {
  if (blank(name)) return INVALID;
  if (name === page.name) return UNCHANGED;
  return { invalid: false, command: { type: 'renamePage', id: page.id, name } };
}

/**
 * The buttons outside the page list: `add-page` (`addPage` at the end), `duplicate-page`
 * (`duplicatePage` of the active page, V-55), after either of which the new page becomes active,
 * and `remove-page` (`removePage` of the active page, disabled while it is the only page). None
 * sets the selection; `runPageAction` switches pages.
 */
export function pageActions(
  pages: readonly PageV8[],
  active: string,
  messages: Messages = EN_MESSAGES,
): readonly ActionButton[] {
  return [
    {
      testId: 'add-page',
      label: messages['pages.add'],
      disabled: false,
      command: { type: 'addPage' },
      selectAfter: null,
    },
    {
      testId: 'duplicate-page',
      label: messages['pages.duplicate'],
      disabled: false,
      command: { type: 'duplicatePage', id: active },
      selectAfter: null,
    },
    {
      testId: 'remove-page',
      label: messages['pages.remove'],
      disabled: pages.length < 2,
      command: pages.length < 2 ? null : { type: 'removePage', id: active },
      selectAfter: null,
    },
  ];
}

/**
 * Runs a page action; after a successful `addPage` or `duplicatePage` it activates the new page
 * (`setActivePage`, a session command, so the action stays one undo step). Returns the command's
 * result, or null for a disabled button (nothing is sent).
 */
export function runPageAction(
  execute: (command: Command) => CommandResult,
  button: ActionButton,
): CommandResult | null {
  if (button.command === null) return null;
  const result = execute(button.command);
  const adds = button.command.type === 'addPage' || button.command.type === 'duplicatePage';
  if (result.ok && adds && result.ids[0] !== undefined) {
    execute({ type: 'setActivePage', id: result.ids[0] });
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Layer tree (M8-L3, L4)

/** One row of the layer tree. */
export type LayerRow = Readonly<{
  id: string;
  /** Test ID `layer-<id>`. */
  testId: string;
  name: string;
  type: NodeV8['type'];
  /** V-114: the word the row shows for its type (`layerTypeName`). */
  typeName: string;
  /** 0 for a child of the page, one more per container above it. */
  depth: number;
  /** A group, mask group, boolean, frame, symbol or section: a node with children. */
  expandable: boolean;
  /** Expanded (React state, never document or history); false for a node without children. */
  expanded: boolean;
  selected: boolean;
  visible: boolean;
  /** V31-U1: the node's own lock. */
  locked: boolean;
  /** V31-U1: the row is inside a locked (first) or hidden ancestor, else null. */
  inherited: 'locked' | 'hidden' | null;
  /** The icon of a component set (V-37), a section (V174-P1) or a boolean's operation (V129-L1). */
  icon: 'symbol-set' | 'section' | `boolean-${BooleanOp}` | null;
  /** V32-H3: the node's topmost fill is an image paint (the row shows an image icon). */
  image: boolean;
}>;

/** V-114, V131-L2, V145-W1: the word a layer row shows for the node's type, or for its shape. */
export function layerTypeName(node: NodeV8, messages: Messages = EN_MESSAGES): string {
  if (node.type === 'path' && node.shape !== undefined) {
    return messages[node.shape.kind === 'polygon' ? 'layerType.polygon' : 'layerType.ellipse'];
  }
  if (node.type === 'custom' && node.customType === 'ext.star') return messages['layerType.star'];
  return messages[`layerType.${node.type}`];
}

function layerIcon(node: NodeV8): LayerRow['icon'] {
  if (node.type === 'symbolSet') return 'symbol-set';
  if (node.type === 'section') return 'section';
  return node.type === 'boolean' ? `boolean-${node.op}` : null;
}

/** Whether the node's topmost fill (V-35 fills are bottom first) is an image paint. */
function hasImageFill(node: NodeV8): boolean {
  if (!('fills' in node)) return false;
  const paint = node.fills.at(-1)?.paint;
  return paint !== undefined && 'kind' in paint && paint.kind === 'image';
}

const childrenOf = (node: NodeV8): readonly string[] | null =>
  'children' in node ? node.children : null;

/**
 * The rows of the active page, front first (the last child on top) and depth first: an expanded
 * container's children follow its row, also front first, one level deeper. An instance is a
 * leaf: its expansion is no document node and is not listed (M7). An unknown page gives none.
 */
export function layerRows(
  document: DocumentV8,
  activePage: string,
  expanded: ReadonlySet<string>,
  selection: readonly string[],
  cache: LayerRowCache | null = null,
  messages: Messages = EN_MESSAGES,
): readonly LayerRow[] {
  return walkRows(document, activePage, selection, cache, expanded, null, messages);
}

/**
 * V96-S2: the query of a search text: without surrounding white space, in Unicode form NFC and
 * lower case. Empty means no search.
 */
export function layerSearchQuery(text: string): string {
  return text.trim().normalize('NFC').toLowerCase();
}

/**
 * V96-S3: the rows of a search. Every node of the active page whose name contains `query` (a
 * non-empty `layerSearchQuery`), at any depth and whatever is expanded, in the tree's order. The
 * rows are flat: depth 0 and not expandable. Instance content is not listed, as in the tree.
 */
export function searchLayerRows(
  document: DocumentV8,
  activePage: string,
  query: string,
  selection: readonly string[],
  cache: LayerRowCache | null = null,
  messages: Messages = EN_MESSAGES,
): readonly LayerRow[] {
  return walkRows(document, activePage, selection, cache, null, query, messages);
}

/** The walk of `layerRows` (`expanded` set, `query` null) and of `searchLayerRows` (the reverse). */
function walkRows(
  document: DocumentV8,
  activePage: string,
  selection: readonly string[],
  cache: LayerRowCache | null,
  expanded: ReadonlySet<string> | null,
  query: string | null,
  messages: Messages,
): readonly LayerRow[] {
  const page = document.pages.find((entry) => entry.id === activePage);
  if (page === undefined) return [];
  const selected = new Set(selection);
  const rows: LayerRow[] = [];
  const next: LayerRowCache['entries'] = new Map();
  const visit = (ids: readonly string[], level: number, inherited: 'locked' | 'hidden' | null) => {
    for (let index = ids.length - 1; index >= 0; index -= 1) {
      const node = document.nodes[ids[index]!];
      if (node === undefined) continue;
      const children = childrenOf(node);
      const open = children !== null && expanded !== null && expanded.has(node.id);
      const listed = query === null || layerSearchQuery(node.name).includes(query);
      if (listed) {
        const depth = query === null ? level : 0;
        const expandable = query === null && children !== null;
        const isSelected = selected.has(node.id);
        const typeName = layerTypeName(node, messages);
        const previous = cache?.entries.get(node.id);
        const row =
          previous !== undefined &&
          previous.node === node &&
          previous.row.depth === depth &&
          previous.row.expandable === expandable &&
          previous.row.expanded === open &&
          previous.row.selected === isSelected &&
          previous.row.inherited === inherited &&
          previous.row.typeName === typeName
            ? previous.row
            : {
                id: node.id,
                testId: `layer-${node.id}`,
                name: node.name,
                type: node.type,
                typeName,
                depth,
                expandable,
                expanded: open,
                selected: isSelected,
                visible: node.visible,
                locked: node.locked === true,
                inherited,
                icon: layerIcon(node),
                image: hasImageFill(node),
              };
        if (cache !== null) next.set(node.id, { node, row });
        rows.push(row);
      }
      if (children !== null && (open || query !== null)) {
        const below =
          inherited === 'locked' || node.locked === true
            ? 'locked'
            : (inherited ?? (node.visible ? null : 'hidden'));
        visit(children, level + 1, below);
      }
    }
  };
  visit(page.children, 0, null);
  if (cache !== null) cache.entries = next;
  return rows;
}

/** The containers above the node `id`, nearest first; none for a child of the page. */
export function ancestorIds(document: DocumentV8, id: string): readonly string[] {
  const above: string[] = [];
  const start = document.nodes[id];
  if (start === undefined) return above;
  for (let up = document.nodes[start.parent]; up !== undefined; up = document.nodes[up.parent]) {
    above.push(up.id);
  }
  return above;
}

/**
 * V-20 contract, lever L2: the rows of the last `layerRows` call that used this cache. A row whose
 * node object, depth, expandable, expanded, selected and inherited state and type name (V-162: the
 * language) are unchanged is returned as the same object, so a memoized row component skips its
 * render. The walk itself runs on every call.
 */
export type LayerRowCache = { entries: Map<string, Readonly<{ node: NodeV8; row: LayerRow }>> };

/** An empty row cache, one per layer tree. */
export function createLayerRowCache(): LayerRowCache {
  return { entries: new Map() };
}

// ---------------------------------------------------------------------------------------------
// The windowed list (V-20 contract, lever L3 and section 4)

/** Rows mounted before the row height is measured, and when there is no layout. */
export const UNMEASURED_ROWS = 32;
/** Rows mounted beyond each edge of the list's viewport. */
export const OVERSCAN_ROWS = 8;

/**
 * The half-open range `[start, end)` of row indexes the list mounts: the rows that intersect the
 * viewport `[scrollTop, scrollTop + viewportHeight)` plus `OVERSCAN_ROWS` on each side, clamped to
 * the rows. Before a measurement (`rowHeight` null or not positive) the first `UNMEASURED_ROWS`.
 * Pinned rows (an open rename, the focused row) are mounted besides this range.
 */
export function windowRange(
  count: number,
  rowHeight: number | null,
  scrollTop: number,
  viewportHeight: number,
): Readonly<{ start: number; end: number }> {
  if (rowHeight === null || !(rowHeight > 0)) {
    return { start: 0, end: Math.min(count, UNMEASURED_ROWS) };
  }
  // Clamped to the scroll range the browser will settle on, so a list that just got shorter
  // (a collapse, a page change) shows its last rows before the browser's own clamp scrolls.
  const top = Math.max(0, Math.min(scrollTop, count * rowHeight - Math.max(0, viewportHeight)));
  const first = Math.floor(top / rowHeight);
  const last = Math.ceil((top + Math.max(0, viewportHeight)) / rowHeight);
  return {
    start: Math.max(0, Math.min(count, first - OVERSCAN_ROWS)),
    end: Math.max(0, Math.min(count, last + OVERSCAN_ROWS)),
  };
}

/** The expanded set after the row's expand or collapse toggle (React state). */
export function toggleExpanded(expanded: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(expanded);
  if (!next.delete(id)) next.add(id);
  return next;
}

/**
 * A row click (M8-L3): selects the row alone (`setSelection [id]`); with Shift or Mod (Ctrl or
 * Meta, as the canvas reads them) it toggles the row in the selection, keeping the others in
 * order and appending a newly added row.
 */
export function rowClickCommand(
  selection: readonly string[],
  id: string,
  toggle: boolean,
): Command {
  if (!toggle) return { type: 'setSelection', ids: [id] };
  return {
    type: 'setSelection',
    ids: selection.includes(id) ? selection.filter((other) => other !== id) : [...selection, id],
  };
}

/** The row's visibility toggle (M8-L4): `setNodeProps visible` with the opposite value. */
export function visibilityCommand(row: LayerRow): Command {
  return { type: 'setNodeProps', id: row.id, props: { visible: !row.visible } };
}

/** V31-U1: the row's lock toggle, `setNodeProps locked` with the opposite value. */
export function lockCommand(row: LayerRow): Command {
  return { type: 'setNodeProps', id: row.id, props: { locked: !row.locked } };
}

/** The rename of a row's node (`setNodeProps name`): blank is invalid, the same name sends nothing. */
export function renameNodeEdit(row: LayerRow, name: string): FieldEdit {
  if (blank(name)) return INVALID;
  if (name === row.name) return UNCHANGED;
  return { invalid: false, command: { type: 'setNodeProps', id: row.id, props: { name } } };
}

const REORDER: readonly ReorderOp[] = ['forward', 'backward', 'front', 'back'];

/**
 * The reorder buttons on the selection (M8-L4, M8-Q7 (a)): `reorder-forward`, `reorder-backward`,
 * `reorder-front` and `reorder-back`, each one `reorderNodes`, disabled with no selection. A
 * reorder that moves nothing records no step (editor-core).
 */
export function reorderActions(
  selection: readonly string[],
  messages: Messages = EN_MESSAGES,
): readonly ActionButton[] {
  return REORDER.map((op) => ({
    testId: `reorder-${op}`,
    label: messages[`layers.${op}`],
    disabled: selection.length === 0,
    command: selection.length === 0 ? null : { type: 'reorderNodes', ids: selection, op },
    selectAfter: null,
  }));
}

/**
 * The row indexes the list mounts, ascending: the window `range`, and once the row height is
 * measured also the first and the last row (so Tab and Shift+Tab into the list from outside reach
 * row 1 and the last row, as with every row mounted), the focused row with its neighbours (so
 * Tab and Shift+Tab inside the list always find the next row) and the row of an open rename.
 */
export function mountedIndexes(
  range: Readonly<{ start: number; end: number }>,
  count: number,
  measured: boolean,
  focused: number | null,
  draft: number | null,
): readonly number[] {
  const mounted = new Set<number>();
  for (let index = range.start; index < range.end; index += 1) mounted.add(index);
  if (measured && count > 0) {
    mounted.add(0);
    mounted.add(count - 1);
    if (focused !== null) {
      for (let index = focused - 1; index <= focused + 1; index += 1) {
        if (index >= 0 && index < count) mounted.add(index);
      }
    }
    if (draft !== null && draft >= 0 && draft < count) mounted.add(draft);
  }
  return [...mounted].sort((a, b) => a - b);
}
