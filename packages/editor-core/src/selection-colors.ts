import {
  isColor,
  isImagePaint,
  validateNode,
  type BindingRef,
  type Color,
  type DocumentV8,
  type FillPaint,
  type NodeV8,
} from '@vector-studio/model';
import { arranged, rootsOf, unchangedResult, type Finish } from './arrange.js';
import { Draft, fail } from './draft.js';
import { success, type CustomRules, type EditContext, type EditResult } from './edit-support.js';
import { deepFreeze } from './freeze.js';
import { nodeStrokes, withStrokes } from './strokes.js';
import { canonicalRuns } from './text.js';
import { ancestors, childrenOf, documentTree, inBoolean, nodePath, type TreeView } from './tree.js';
import type { ColorPlace, DocumentCommand, SelectionColors } from './types.js';

// V-153 contract, sections 2 to 4: the colours that the selected layers and their content use, and
// the command that changes one of them everywhere (`replaceColor`). The list and the change read a
// layer through the same `mapColors`, so they cannot drift apart.

/** Above this many visited layers `selectionColors` is null (V153-Q0). */
const MAX_VISITED = 5_000;

/**
 * Section 2: the children the walk goes to, without what lies in a boolean, which draws nothing of
 * its own (V175-N1), and a mask's source.
 */
function visitedChildren(tree: TreeView, node: NodeV8): readonly string[] {
  if (node.type === 'boolean' || (node.type === 'group' && inBoolean(tree, node.id))) return [];
  const children = childrenOf(tree, node.id);
  return node.type === 'maskGroup' ? children.slice(1) : children;
}

/** Section 2: the walk from the roots of `ids`, all on `page`, in document pre-order. */
function* walk(document: DocumentV8, page: string, ids: readonly string[]): Generator<NodeV8> {
  const tree = documentTree(document);
  const roots = new Set(rootsOf(tree, ids));
  // The way from the page to the roots, so that the rest of the page is not walked.
  const above = new Set([...roots].flatMap((id) => ancestors(tree, id).map((node) => node.id)));
  const stack = [{ id: page, inside: false }];
  while (stack.length > 0) {
    const { id, inside } = stack.pop()!;
    const visited = inside || roots.has(id);
    if (!visited && id !== page && !above.has(id)) continue;
    const node = id === page ? undefined : tree.node(id)!;
    if (visited) yield node!;
    const children = visited ? visitedChildren(tree, node!) : childrenOf(tree, id);
    for (let at = children.length - 1; at >= 0; at -= 1) {
      stack.push({ id: children[at]!, inside: visited });
    }
  }
}

/** What becomes of the colour at a place; `ref` is the style or variable it is bound to. */
type Change = (color: Color, place: ColorPlace, ref: BindingRef | undefined) => Color;

/** `list` with each entry mapped, the list itself when no entry changed. */
function mapped<T>(list: readonly T[], map: (entry: T, index: number) => T): readonly T[] {
  const next = list.map(map);
  return next.every((entry, index) => entry === list[index]) ? list : next;
}

/**
 * V153-T1, T2: `node` with the colour at each of its places changed, in their order; the node
 * itself when none changed.
 */
function mapColors(node: NodeV8, change: Change): NodeV8 {
  const paint = <P extends FillPaint>(held: P, slot: ColorPlace['slot'], ref?: BindingRef): P => {
    if (isImagePaint(held)) return held;
    const at = { node: node.id, slot };
    if (isColor(held)) return change(held, at, ref) as P;
    // A gradient that comes from a style has no place.
    if (ref !== undefined) return held;
    const stops = mapped(held.stops, (stop, index) => {
      const color = change(stop.color, { ...at, stop: index }, undefined);
      return color === stop.color ? stop : { ...stop, color };
    });
    return stops === held.stops ? held : { ...held, stops };
  };
  const { bindings } = node;
  if (node.type === 'text') {
    let offset = 0;
    const runs = mapped(node.runs, (run) => {
      const color = paint(run.color, { text: offset }, bindings?.text);
      offset += run.text.length;
      return color === run.color ? run : { ...run, color };
    });
    // Neighbouring runs of one style are one run (M6a-S2).
    return runs === node.runs ? node : { ...node, runs: canonicalRuns(runs, runs[0]!) };
  }
  let next: NodeV8 = node;
  if ('fills' in node) {
    const top = node.fills.length - 1;
    const fills = mapped(node.fills, (fill, index) => {
      const held = paint(fill.paint, { fill: index }, index === top ? bindings?.fill : undefined);
      return held === fill.paint ? fill : { ...fill, paint: held };
    });
    if (fills !== node.fills) next = { ...next, fills } as NodeV8;
  }
  const before = nodeStrokes(node);
  const strokes = mapped(before, (stroke, index) => {
    const ref = index === 0 ? bindings?.stroke : undefined;
    const color = paint(stroke.color, { stroke: index }, ref);
    return color === stroke.color ? stroke : { ...stroke, color };
  });
  return strokes === before ? next : (withStrokes(next, strokes) as NodeV8);
}

/** V153-T3: what the places of one row have in common. */
function rowKey(color: Color, ref: BindingRef | undefined): string {
  if (ref !== undefined) return 'style' in ref ? `style ${ref.style}` : `variable ${ref.variable}`;
  const channels = [color.r, color.g, color.b].map((channel) => Math.round(channel * 255));
  return `${channels.join(' ')} ${Math.round(color.a * 10_000)}`;
}

/** What `selectionColors` read: its result, and what tells the row of a place. */
export type ColorsRead = Readonly<{
  value: SelectionColors;
  /** The index of each row by its key. */
  rows: ReadonlyMap<string, number>;
  visited: ReadonlySet<string>;
}>;

/** V153-Q0: the rows of the selection, null without one and above `MAX_VISITED` layers. */
export function readSelectionColors(
  document: DocumentV8,
  page: string,
  selection: readonly string[],
): ColorsRead | null {
  const visited = new Set<string>();
  const rows = new Map<string, SelectionColors['rows'][number]>();
  let layers = 0;
  for (const node of walk(document, page, selection)) {
    if (visited.size === MAX_VISITED) return null;
    visited.add(node.id);
    let holds = false;
    mapColors(node, (color, first, ref) => {
      holds = true;
      const key = rowKey(color, ref);
      const row = rows.get(key) ?? { color, uses: 0, first, ...(ref === undefined ? {} : { ref }) };
      rows.set(key, { ...row, uses: row.uses + 1 });
      return color;
    });
    if (holds) layers += 1;
  }
  if (rows.size === 0) return null;
  return {
    value: deepFreeze({ rows: [...rows.values()], layers }),
    rows: new Map([...rows.keys()].map((key, index) => [key, index] as const)),
    visited,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isIndex = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0;

const PLACE_KEYS = ['node', 'slot', 'stop'];
const SLOTS = ['fill', 'stroke', 'text'];

function isPlace(value: unknown): value is ColorPlace {
  if (isRecord(value) && Object.keys(value).some((key) => !PLACE_KEYS.includes(key))) return false;
  if (!isRecord(value) || typeof value.node !== 'string' || !isRecord(value.slot)) return false;
  const [slot, ...others] = Object.entries(value.slot);
  if (slot === undefined || others.length > 0) return false;
  if (!SLOTS.includes(slot[0]) || !isIndex(slot[1])) return false;
  return value.stop === undefined || isIndex(value.stop);
}

/** Whether `held`, a place of the same node, is the one `place` names. */
function samePlace(held: ColorPlace, place: ColorPlace, length: number): boolean {
  if (held.stop !== place.stop) return false;
  if ('text' in held.slot && 'text' in place.slot) {
    // The run that holds the offset; an empty text has one run without a character.
    const { text: start } = held.slot;
    const { text: offset } = place.slot;
    return offset >= start && (offset < start + length || (offset === 0 && length === 0));
  }
  if ('fill' in held.slot && 'fill' in place.slot) return held.slot.fill === place.slot.fill;
  return 'stroke' in held.slot && 'stroke' in place.slot && held.slot.stroke === place.slot.stroke;
}

/** V153-Q0b: the row that holds `place` and the colour there, or null. */
export function selectionColorAt(
  document: DocumentV8,
  read: ColorsRead | null,
  place: unknown,
): Readonly<{ row: number; color: Color }> | null {
  if (read === null || !isPlace(place) || !read.visited.has(place.node)) return null;
  const node = document.nodes[place.node]!;
  const lengths = new Map<number, number>();
  if (node.type === 'text') {
    let offset = 0;
    for (const { text } of node.runs) {
      lengths.set(offset, text.length);
      offset += text.length;
    }
  }
  let found: Readonly<{ row: number; color: Color }> | null = null;
  mapColors(node, (color, held, ref) => {
    const length = 'text' in held.slot ? lengths.get(held.slot.text)! : 0;
    if (samePlace(held, place, length)) found = { row: read.rows.get(rowKey(color, ref))!, color };
    return color;
  });
  return found;
}

const CHANNELS = ['r', 'g', 'b', 'a'] as const;

/** A colour of exactly four numbers in `[0, 1]`, without -0, or null. */
function givenColor(value: unknown): Color | null {
  if (!isRecord(value) || Object.keys(value).length !== CHANNELS.length) return null;
  const fits = CHANNELS.every((channel) => {
    const held = value[channel];
    return typeof held === 'number' && held >= 0 && held <= 1;
  });
  if (!fits) return null;
  const { r, g, b, a } = value as Color;
  return { r: r + 0, g: g + 0, b: b + 0, a: a + 0 };
}

function givenRef(value: unknown): BindingRef | null {
  if (!isRecord(value) || Object.keys(value).length !== 1) return null;
  if (typeof value.style === 'string') return { style: value.style };
  return typeof value.variable === 'string' ? { variable: value.variable } : null;
}

/** `replaceColor` (V153-C1, C2): one row's colour changed at every place of it. */
export function replaceColor(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'replaceColor' }>,
  context: EditContext,
  custom: CustomRules,
  finish: Finish,
): EditResult {
  const color = givenColor(command.from);
  const ref = color === null ? givenRef(command.from) : null;
  const to = givenColor(command.to);
  const checked = arranged(document, command.ids, context, () => {
    if (color === null && ref === null) return fail('editor.invalid-command', '/from');
    return to === null ? fail('editor.invalid-command', '/to') : null;
  });
  if ('ok' in checked) return checked;
  // The colour of a reference does not count.
  const from = rowKey(color ?? to!, ref ?? undefined);
  const same = (held: Color) => CHANNELS.every((channel) => held[channel] === to![channel]);
  const draft = new Draft(document);
  for (const node of walk(document, context.activePage, checked.roots)) {
    const next = mapColors(node, (held, _place, bound) =>
      rowKey(held, bound) === from && !same(held) ? to! : held,
    );
    if (next === node) continue;
    const result = validateNode(next);
    if (!result.ok) return fail(result.code, nodePath(node.id, result.path));
    const rejected = custom.check(deepFreeze(result.node));
    if (rejected !== null) return fail(rejected.code, nodePath(node.id, rejected.path));
    draft.setChecked(result.node, true);
  }
  if (draft.touched.size === 0) return unchangedResult(document);
  return success(finish(draft), draft, []);
}
