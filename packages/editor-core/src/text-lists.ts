import type { TextLayoutRequest, TextLayoutResult } from '@vector-studio/contracts';
import type { TextNodeV8 } from '@vector-studio/model';
import { deepFreeze } from './freeze.js';

// Placed text layout (V-70 contract, docs/plans/viz-v70-text-formatting-contract.md, V70-L2 to
// L4): a node's bullet lists composed from port layouts, then its vertical alignment. The port
// knows neither. Pure: the layout cache (`text.ts`) runs the requests.

/** V70-L3: a bullet paragraph's indent, times the size of the run at its start. */
export const LIST_INDENT = 1.5;

const MARKER = '•';

/** V70-L3 rule 5: a list marker's one cluster, in the style of run `run`, before line `line`. */
export type TextMarker = Readonly<{
  text: string;
  run: number;
  line: number;
  x: number;
  y: number;
  advance: number;
  fontList: string;
}>;

/** V70-L3 rule 1: one bullet paragraph, or a maximal sequence of plain ones. */
type Segment = Readonly<{
  /** Its first offset. */
  start: number;
  /** The node's run index of each run of its request. */
  runs: readonly number[];
  request: TextLayoutRequest;
  indent: number;
  /** Whether it ends in a closing LF, whose extra empty last line is dropped. */
  closed: boolean;
  marker: Readonly<{ run: number; request: TextLayoutRequest }> | null;
}>;

const ANCHOR = { left: 0, center: 0.5, right: 1 } as const;

const markersOf = new WeakMap<TextLayoutResult, readonly TextMarker[]>();

/** The list markers of a layout from the editor's cache, in line order; none on the port's own. */
export function layoutMarkers(layout: TextLayoutResult): readonly TextMarker[] {
  return markersOf.get(layout) ?? [];
}

/** The segments of a node with lists, `whole` its request without them. */
export function listSegments(node: TextNodeV8, whole: TextLayoutRequest): readonly Segment[] {
  const text = node.runs.map((run) => run.text).join('');
  const starts: number[] = [];
  let offset = 0;
  for (const run of node.runs) {
    starts.push(offset);
    offset += run.text.length;
  }
  const segments: Segment[] = [];
  let at = 0;
  let index = 0;
  let firstRun = 0;
  const lists = node.paragraphs!;
  while (index < lists.length) {
    const start = at;
    const bullet = lists[index]!.list === 'bullet';
    // Past the paragraph's LF, or past the text for the last one.
    do {
      const lf = text.indexOf('\n', at);
      at = lf === -1 ? text.length + 1 : lf + 1;
      index += 1;
    } while (!bullet && index < lists.length && lists[index]!.list === undefined);
    const closed = index < lists.length;
    const end = Math.min(at, text.length);
    const runs: number[] = [];
    const pieces: TextLayoutRequest['runs'][number][] = [];
    for (let k = firstRun; k < whole.runs.length && starts[k]! < end; k += 1) {
      const run = whole.runs[k]!;
      const from = Math.max(start, starts[k]!);
      const to = Math.min(end, starts[k]! + run.text.length);
      if (from >= to) continue;
      runs.push(k);
      pieces.push({ ...run, text: run.text.slice(from - starts[k]!, to - starts[k]!) });
      firstRun = k;
    }
    if (runs.length === 0) {
      // The last paragraph, empty.
      runs.push(whole.runs.length - 1);
      pieces.push({ ...whole.runs.at(-1)!, text: '' });
    }
    const first = whole.runs[runs[0]!]!;
    const indent = bullet ? LIST_INDENT * first.size : 0;
    segments.push({
      start,
      runs,
      request: {
        ...whole,
        runs: pieces,
        width: whole.width === null ? null : Math.max(0, whole.width - indent),
        align: 'left',
      },
      indent,
      closed,
      marker: bullet
        ? {
            run: runs[0]!,
            request: {
              runs: [{ ...first, text: MARKER }],
              width: null,
              align: 'left',
              letterSpacing: 0,
              lineHeight: whole.lineHeight,
            },
          }
        : null,
    });
  }
  return segments;
}

/** The next double above a finite non-negative `value`. */
function nextUp(value: number): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  view.setBigInt64(0, view.getBigInt64(0) + 1n);
  return view.getFloat64(0);
}

/** V70-L3 rule 3: the least width that still holds `width` beside `indent`. */
function widthFor(indent: number, width: number): number {
  let total = indent + width;
  while (total - indent < width) total = nextUp(total);
  return total;
}

type Placed = { layout: TextLayoutResult; markers: TextMarker[] };

/** V70-L3: the segments' layouts stacked into one of the node, and its markers. */
export function composeLists(
  node: TextNodeV8,
  segments: readonly Segment[],
  results: readonly Readonly<{ layout: TextLayoutResult; marker: TextLayoutResult | null }>[],
): Placed {
  const fontLists: string[] = [];
  const lines: TextLayoutResult['lines'][number][] = [];
  const clusters: TextLayoutResult['clusters'][number][] = [];
  const markers: TextMarker[] = [];
  const keptOf = segments.map(({ closed }, k) => {
    const all = results[k]!.layout.lines;
    return closed ? all.slice(0, -1) : all;
  });
  let width = node.sizing === 'autoWidth' ? 0 : node.frame.width;
  if (node.sizing === 'autoWidth') {
    segments.forEach(({ indent }, k) => {
      for (const line of keptOf[k]!) width = Math.max(width, widthFor(indent, line.width));
    });
  }
  let generation = 0;
  let y = 0;
  segments.forEach(({ start, runs, indent, marker }, k) => {
    const { layout: part, marker: markerPart } = results[k]!;
    const firstLine = lines.length;
    generation = Math.max(generation, part.generation, markerPart?.generation ?? 0);
    runs.forEach((run, index) => {
      fontLists[run] = part.fontLists[index]!;
    });
    let height = 0;
    const shifts = keptOf[k]!.map((line) => {
      const free = Math.max(0, (width - indent - line.width) * ANCHOR[node.align]);
      const left = indent + free;
      lines.push({
        ...line,
        start: start + line.start,
        end: start + line.end,
        top: y + line.top,
        baseline: y + line.baseline,
        left,
      });
      height += line.height;
      return left - line.left;
    });
    for (const cluster of part.clusters) {
      clusters.push({
        start: start + cluster.start,
        end: start + cluster.end,
        line: firstLine + cluster.line,
        run: runs[cluster.run]!,
        x: cluster.x + shifts[cluster.line]!,
        y: y + cluster.y,
        advance: cluster.advance,
      });
    }
    const glyph = markerPart?.clusters[0];
    if (marker !== null && glyph !== undefined) {
      const line = lines[firstLine]!;
      markers.push({
        text: MARKER,
        run: marker.run,
        line: firstLine,
        x: line.left - indent + (indent - glyph.advance) / 2,
        y: line.baseline,
        advance: glyph.advance,
        fontList: markerPart!.fontLists[0]!,
      });
    }
    y += height;
  });
  const { lang } = results[0]!.layout;
  return {
    layout: { generation, lang, width, height: y, fontLists, lines, clusters },
    markers,
  };
}

/** V70-L4: how far down a node's text of height `height` starts in its box. */
export function verticalShift(node: TextNodeV8, height: number): number {
  if (node.sizing !== 'fixed' || node.verticalAlign === undefined) return 0;
  return Math.max(0, (node.frame.height - height) * (node.verticalAlign === 'middle' ? 0.5 : 1));
}

/** `placed` moved down by `dy`, frozen, its markers held for `layoutMarkers`. */
export function finishPlaced({ layout, markers }: Placed, dy: number): TextLayoutResult {
  const moved: TextLayoutResult =
    dy === 0
      ? layout
      : {
          ...layout,
          lines: layout.lines.map((line) => ({
            ...line,
            top: line.top + dy,
            baseline: line.baseline + dy,
          })),
          clusters: layout.clusters.map((cluster) => ({ ...cluster, y: cluster.y + dy })),
        };
  deepFreeze(moved);
  if (markers.length > 0) {
    markersOf.set(moved, deepFreeze(markers.map((marker) => ({ ...marker, y: marker.y + dy }))));
  }
  return moved;
}
