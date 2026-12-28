import { MAX_LAYOUT_SPACING, type DocumentV8 } from '@vector-studio/model';
import {
  arranged,
  canTidy,
  place,
  preorder,
  rootsOf,
  translated,
  unchangedResult,
  type Finish,
} from './arrange.js';
import type { BooleanResults } from './boolean-result.js';
import { Draft, fail, type Failure } from './draft.js';
import { success, type EditContext, type EditResult } from './edit-support.js';
import { boundsOf } from './hit-test.js';
import { documentTree, type TreeView } from './tree.js';
import type { DocumentCommand, SelectionSpacing } from './types.js';

// V-151 contract, sections 3 to 5: the columns and rows that several layers stand in, the commands
// that even them (`tidyNodes`) or set the space between them (`spaceNodes`), and that space.

/** How far the gaps of one axis may differ and still count as even (V151-R1). */
const EVEN = 1e-6;
/** An axis on which no layer would move farther than this stays as it is (V151, section 4). */
const STILL = 1e-7;
/** Above this many layers `selectionSpacing` is null (V151-Q0). */
const MAX_MEASURED = 500;

/** A layer's page-aligned box on one axis. */
type Extent = Readonly<{ min: number; max: number }>;
type Side = Extent & Readonly<{ id: string; centre: number; order: number }>;
/** The bands of one axis: the band of each root, and each band's extent. */
export type Bands = Readonly<{ of: ReadonlyMap<string, number>; extents: readonly Extent[] }>;

const extentOf = (sides: readonly Extent[]): Extent =>
  sides.reduce(({ min, max }, side) => ({
    min: Math.min(min, side.min),
    max: Math.max(max, side.max),
  }));

/** V151-R1: a band is a seed with every later layer whose centre lies in it, or its own in theirs. */
function bandsOf(sides: readonly Side[]): Bands {
  const step = (side: Side) => Math.round(side.centre * 1e6);
  let left = [...sides].sort((a, b) => step(a) - step(b) || a.order - b.order);
  const of = new Map<string, number>();
  const extents: Extent[] = [];
  while (left.length > 0) {
    const seed = left[0]!;
    const joins = (side: Side) =>
      side === seed || side.centre < seed.max || side.min <= seed.centre;
    const band = left.filter(joins);
    for (const { id } of band) of.set(id, extents.length);
    extents.push(extentOf(band));
    left = left.filter((side) => !of.has(side.id));
  }
  return { of, extents };
}

export type Arrangement = Readonly<{
  x: ReadonlyMap<string, Extent>;
  y: ReadonlyMap<string, Extent>;
  columns: Bands;
  rows: Bands;
}>;

/** The columns and rows of `roots`, each axis by itself. */
export function arrangementOf(
  document: DocumentV8,
  tree: TreeView,
  page: string,
  roots: readonly string[],
  booleans?: BooleanResults,
): Arrangement {
  const order = preorder(document, tree, page);
  const boxes = roots.map((id) => ({ id, box: boundsOf(document, [id], booleans)! }));
  const along = (low: 'x' | 'y', size: 'width' | 'height') =>
    boxes.map(({ id, box }): Side => {
      const min = box[low];
      const extent = box[size];
      return { id, min, max: min + extent, centre: min + extent / 2, order: order.get(id)! };
    });
  const byId = (sides: readonly Side[]) => new Map(sides.map((side) => [side.id, side] as const));
  const x = along('x', 'width');
  const y = along('y', 'height');
  return { x: byId(x), y: byId(y), columns: bandsOf(x), rows: bandsOf(y) };
}

/** The gap after each band but the last, negative where two bands overlap. */
export const gapsOf = ({ extents }: Bands): readonly number[] =>
  extents.slice(1).map((extent, band) => extent.min - extents[band]!.max);

const areEven = (gaps: readonly number[]) => Math.max(...gaps) - Math.min(...gaps) <= EVEN;

/** V151-C2: the gap a tidy gives an axis: an even one is kept, else the mean as a whole number. */
function chosenGap(gaps: readonly number[]): number {
  if (gaps.length === 0) return 0;
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  if (areEven(gaps) && mean >= 0 && mean <= MAX_LAYOUT_SPACING) return mean;
  return Math.min(Math.max(Math.round(mean), 0), MAX_LAYOUT_SPACING);
}

/** How far each root moves along one axis. */
type Moves = ReadonlyMap<string, number>;
const NO_MOVES: Moves = new Map();

/**
 * V151-C2 on one axis: each cell moves as one piece to the start of its band, and a band is as
 * wide as its widest cell.
 */
function tidyMoves(sides: ReadonlyMap<string, Extent>, bands: Bands, across: Bands): Moves {
  const cells = new Map<string, { band: number; ids: string[] }>();
  for (const [id, band] of bands.of) {
    const key = `${band} ${across.of.get(id)!}`;
    const cell = cells.get(key) ?? { band, ids: [] };
    cell.ids.push(id);
    cells.set(key, cell);
  }
  const pieces = [...cells.values()].map(({ band, ids }) => ({
    band,
    ids,
    extent: extentOf(ids.map((id) => sides.get(id)!)),
  }));
  const widths = bands.extents.map(() => 0);
  for (const { band, extent } of pieces) {
    widths[band] = Math.max(widths[band]!, extent.max - extent.min);
  }
  const gap = chosenGap(gapsOf(bands));
  const starts = [bands.extents[0]!.min];
  for (const width of widths.slice(0, -1)) starts.push(starts.at(-1)! + width + gap);
  return new Map(
    pieces.flatMap(({ band, ids, extent }) =>
      ids.map((id) => [id, starts[band]! - extent.min] as const),
    ),
  );
}

/** V151-C1: each band moves as one piece so that the gap before it is `spacing`. */
function spaceMoves(bands: Bands, spacing: number): Moves {
  const moves = [0];
  let end = bands.extents[0]!.max;
  for (const { min, max } of bands.extents.slice(1)) {
    const move = end + spacing - min;
    moves.push(move);
    end = max + move;
  }
  return new Map([...bands.of].map(([id, band]) => [id, moves[band]!] as const));
}

/** Moves the roots by page vectors; an axis on which none moves noticeably stays as it is. */
function moved(
  document: DocumentV8,
  tree: TreeView,
  roots: readonly string[],
  x: Moves,
  y: Moves,
  finish: Finish,
): EditResult {
  const noticed = (moves: Moves) =>
    [...moves.values()].some((move) => Math.abs(move) > STILL) ? moves : NO_MOVES;
  const dx = noticed(x);
  const dy = noticed(y);
  const draft = new Draft(document);
  // V-34 section 4.1: the targets are drop-order candidates in an auto-layout frame.
  for (const id of roots) draft.markPlaced(id);
  for (const id of roots) {
    const node = document.nodes[id]!;
    const frame = translated(tree, node, dx.get(id) ?? 0, dy.get(id) ?? 0);
    // Without -0, which a rotated parent's space can give.
    place(draft, node, { ...frame, x: frame.x + 0, y: frame.y + 0 });
  }
  if (draft.touched.size === 0) return unchangedResult(document);
  return success(finish(draft), draft, []);
}

/** The shared checks, then the least number of roots (V151, section 4). */
function atLeastTwo(
  document: DocumentV8,
  ids: unknown,
  context: EditContext,
  fields: () => Failure | null,
) {
  const checked = arranged(document, ids, context, fields);
  return !('ok' in checked) && checked.roots.length < 2 ? fail('editor.too-few-nodes') : checked;
}

/** `tidyNodes` (V151-C2): even columns and rows, each cell at its column's left and row's top. */
export function tidyNodes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'tidyNodes' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const checked = atLeastTwo(document, command.ids, context, () => null);
  if ('ok' in checked) return checked;
  const { tree, roots } = checked;
  const { x, y, columns, rows } = arrangementOf(
    document,
    tree,
    context.activePage,
    roots,
    context.booleans,
  );
  const dx = tidyMoves(x, columns, rows);
  const dy = tidyMoves(y, rows, columns);
  return moved(document, tree, roots, dx, dy, finish);
}

/** `spaceNodes` (V151-C1): one space between the columns, or the rows; the first one stays. */
export function spaceNodes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'spaceNodes' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { axis, spacing } = command;
  const checked = atLeastTwo(document, command.ids, context, () => {
    if (axis !== 'horizontal' && axis !== 'vertical') {
      return fail('editor.invalid-command', '/axis');
    }
    const fits = Number.isFinite(spacing) && Math.abs(spacing) <= MAX_LAYOUT_SPACING;
    return fits ? null : fail('editor.invalid-command', '/spacing');
  });
  if ('ok' in checked) return checked;
  const { tree, roots } = checked;
  const { columns, rows } = arrangementOf(
    document,
    tree,
    context.activePage,
    roots,
    context.booleans,
  );
  const horizontal = axis === 'horizontal';
  const moves = spaceMoves(horizontal ? columns : rows, spacing);
  return moved(
    document,
    tree,
    roots,
    horizontal ? moves : NO_MOVES,
    horizontal ? NO_MOVES : moves,
    finish,
  );
}

/** V151-Q0: the `selectionSpacing` query. */
export function selectionSpacing(
  document: DocumentV8,
  page: string,
  selection: readonly string[],
  booleans: BooleanResults,
): SelectionSpacing | null {
  if (!canTidy(document, selection)) return null;
  const tree = documentTree(document);
  const roots = rootsOf(tree, selection);
  if (roots.length > MAX_MEASURED) return null;
  const { columns, rows } = arrangementOf(document, tree, page, roots, booleans);
  const spacing = (bands: Bands) => {
    const gaps = gapsOf(bands);
    return gaps.length > 0 && areEven(gaps) ? gaps[0]! + 0 : null;
  };
  return {
    columns: columns.extents.length,
    rows: rows.extents.length,
    horizontal: spacing(columns),
    vertical: spacing(rows),
  };
}
