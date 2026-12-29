import type { TextLayoutRequest, TextLayoutResult } from '@vector-studio/contracts';
import { withoutLetterSpacing, type TextNodeV8, type TextParagraph } from '@vector-studio/model';
import { deepFreeze } from './freeze.js';

// Placed text layout (V-70 contract, docs/plans/viz-v70-text-formatting-contract.md, V70-L2 to
// L4, and V-112 contract, docs/plans/viz-v112-list-levels-contract.md, section 3): a node's lists
// composed from port layouts, then its vertical alignment. The port knows neither. Pure: the
// layout cache (`text.ts`) runs the requests.

/** V70-L3, V112-L1: a list level's indent and a bullet's slot, times the size of the run at the paragraph's start. */
export const LIST_INDENT = 1.5;
/** V112-L1: what a number's slot grows by for each character of its list's longest marker past two. */
export const LIST_NUMBER_STEP = 0.7;
/** V112-L4: the gap between a number and its text, times the size. */
export const LIST_NUMBER_GAP = 0.4;

/** V112-L3: the bullets of levels 1 to 5. */
const BULLETS = ['•', '◦', '▪', '•', '◦'] as const;

const ROMAN = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
] as const;

/** V112-L3: number `n` (1 or more) as a marker of `level`: decimal, letters or Roman numerals. */
export function numberMarker(n: number, level: number): string {
  const style = (level - 1) % 3;
  if (style === 1) {
    let letters = '';
    for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / 26)) {
      letters = String.fromCharCode(97 + ((rest - 1) % 26)) + letters;
    }
    return `${letters}.`;
  }
  if (style === 2 && n < 4000) {
    let rest = n;
    let numeral = '';
    for (const [value, letters] of ROMAN) {
      for (; rest >= value; rest -= value) numeral += letters;
    }
    return `${numeral}.`;
  }
  return `${n}.`;
}

/**
 * A list paragraph's marker text, its slot and its whole indent in ems (V112-L1 to L3); null for a
 * plain one.
 */
export type ListMarker = Readonly<{ text: string; slot: number; indent: number; number: boolean }>;

/** V112-L2, L3: the marker of each paragraph, numbers counted along their runs. */
export function listMarkers(paragraphs: readonly TextParagraph[]): readonly (ListMarker | null)[] {
  const markers: (Omit<ListMarker, 'indent'> | null)[] = paragraphs.map(() => null);
  // The open run of numbers at each level: its paragraphs so far.
  const open = new Map<number, number[]>();
  const close = (from: number) => {
    for (const [level, members] of open) {
      if (level < from) continue;
      open.delete(level);
      const texts = members.map((_, index) => numberMarker(index + 1, level));
      const longest = Math.max(...texts.map((text) => text.length));
      const slot = LIST_INDENT + LIST_NUMBER_STEP * Math.max(0, longest - 2);
      members.forEach((paragraph, index) => {
        markers[paragraph] = { text: texts[index]!, slot, number: true };
      });
    }
  };
  paragraphs.forEach(({ list, level = 1 }, index) => {
    if (list === undefined) return close(1);
    close(level + 1);
    if (list === 'bullet') {
      close(level);
      markers[index] = { text: BULLETS[level - 1]!, slot: LIST_INDENT, number: false };
      return;
    }
    const members = open.get(level) ?? [];
    open.set(level, members);
    members.push(index);
  });
  close(1);
  // V112-L1: the indent is the slots of the levels above, then the paragraph's own. A level above
  // takes the slot of the nearest list paragraph before it at that level, while no shallower or
  // plain paragraph stands between; a level without one takes a bullet's slot.
  const above: number[] = [];
  return markers.map((marker, index) => {
    if (marker === null) {
      above.length = 0;
      return null;
    }
    const level = paragraphs[index]!.level ?? 1;
    above.length = level - 1;
    let indent = marker.slot;
    for (let k = 0; k < level - 1; k += 1) indent += above[k] ?? LIST_INDENT;
    above[level - 1] = marker.slot;
    return { ...marker, indent };
  });
}

/**
 * V70-L3 rule 5, V112-L4: a list marker's clusters, in the style of run `run`, before line `line`.
 */
export type TextMarker = Readonly<{
  run: number;
  line: number;
  y: number;
  fontList: string;
  clusters: readonly Readonly<{ text: string; x: number; advance: number }>[];
  /** V115-T4: the ellipsis of a cut text, a run after its line's own. */
  after?: true;
}>;

/** V70-L3 rule 1, V112-L0: one list paragraph, or a maximal sequence of plain ones. */
type Segment = Readonly<{
  /** Its first offset. */
  start: number;
  /** The node's run index of each run of its request. */
  runs: readonly number[];
  request: TextLayoutRequest;
  indent: number;
  /** Whether it ends in a closing LF, whose extra empty last line is dropped. */
  closed: boolean;
  marker: Readonly<{
    run: number;
    request: TextLayoutRequest;
    text: string;
    /** The last part of the indent, which holds the marker (V112-L1). */
    slot: number;
    /** For a number, the gap before its text (V112-L4); null for a bullet. */
    gap: number | null;
  }> | null;
}>;

/** V161-J3: a justified text is placed as a left one. */
export const ANCHOR = { left: 0, center: 0.5, right: 1, justify: 0 } as const;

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
  const markers = listMarkers(lists);
  while (index < lists.length) {
    const start = at;
    const marker = markers[index]!;
    const listed = marker !== null;
    // Past the paragraph's LF, or past the text for the last one.
    do {
      const lf = text.indexOf('\n', at);
      at = lf === -1 ? text.length + 1 : lf + 1;
      index += 1;
    } while (!listed && index < lists.length && lists[index]!.list === undefined);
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
    const indent = marker === null ? 0 : marker.indent * first.size;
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
      marker:
        marker === null
          ? null
          : {
              run: runs[0]!,
              text: marker.text,
              slot: marker.slot * first.size,
              gap: marker.number ? LIST_NUMBER_GAP * first.size : null,
              request: {
                // V161-R3: a marker is spaced by 0, whatever its run holds.
                runs: [{ ...withoutLetterSpacing(first), text: marker.text }],
                width: null,
                align: 'left',
                letterSpacing: 0,
                lineHeight: whole.lineHeight,
                ...(whole.lineHeightPx === undefined ? {} : { lineHeightPx: whole.lineHeightPx }),
              },
            },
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

export type Placed = {
  layout: TextLayoutResult;
  markers: readonly TextMarker[];
  /** V112-L1: each line's indent, from `composeLists`; absent when every one is 0. */
  indents?: readonly number[];
};

/**
 * V115-L3: `placed` with `spacing` page units between the paragraphs of the node text `text`:
 * each line after a paragraph's last (the one with an LF at its end offset) moves down, with its
 * clusters and marker, and the height grows by the whole. `placed` itself for no spacing.
 */
export function spacedParagraphs(placed: Placed, text: string, spacing: number): Placed {
  const { layout, markers } = placed;
  if (!(spacing > 0)) return placed;
  let shift = 0;
  const shifts = layout.lines.map((line) => {
    const own = shift;
    if (text.charCodeAt(line.end) === 10) shift += spacing;
    return own;
  });
  if (shift === 0) return placed;
  return {
    layout: {
      ...layout,
      height: layout.height + shift,
      lines: layout.lines.map((line, index) => ({
        ...line,
        top: line.top + shifts[index]!,
        baseline: line.baseline + shifts[index]!,
      })),
      clusters: layout.clusters.map((cluster) => ({
        ...cluster,
        y: cluster.y + shifts[cluster.line]!,
      })),
    },
    markers: markers.map((marker) => ({ ...marker, y: marker.y + shifts[marker.line]! })),
    ...(placed.indents === undefined ? {} : { indents: placed.indents }),
  };
}

/** V115-T2: the character a cut text ends in. */
export const ELLIPSIS = '\u2026';

/** V115-T1: how many leading lines of `lines` a truncated `node` keeps. */
export function keptLines(node: TextNodeV8, lines: TextLayoutResult['lines']): number {
  let kept = Math.min(lines.length, node.maxLines ?? Infinity);
  if (node.sizing === 'fixed') {
    const limit = node.frame.height * (1 + 1e-6);
    let fit = 0;
    while (fit < kept && lines[fit]!.top + lines[fit]!.height <= limit) fit += 1;
    kept = Math.min(kept, Math.max(1, fit));
  }
  return kept;
}

/**
 * V115-T1 to T3: `placed` cut for the truncated `node`, whose display text is `text`: the lines
 * after the last kept one go, and that line ends in an ellipsis, measured by `measure` in the
 * style of node run `run`. `placed` itself when every line is kept.
 */
export function cutLines(
  placed: Placed,
  node: TextNodeV8,
  text: string,
  measure: (run: number) => TextLayoutResult,
): Placed {
  const { layout, markers, indents } = placed;
  const kept = keptLines(node, layout.lines);
  if (kept >= layout.lines.length) return placed;
  const last = kept - 1;
  const line = layout.lines[last]!;
  const before = layout.clusters.filter((cluster) => cluster.line < last);
  const own = layout.clusters.filter((cluster) => cluster.line === last);
  const blank = (cluster: (typeof own)[number]) =>
    /^\s+$/u.test(text.slice(cluster.start, cluster.end));
  const trim = () => {
    while (own.length > 0 && blank(own[own.length - 1]!)) own.pop();
  };
  const content = () =>
    Math.max(0, ...own.map((cluster) => cluster.x + cluster.advance - line.left));
  // The run of the last kept cluster, or of the line's start offset.
  const runAt = (offset: number) => {
    let end = 0;
    const index = node.runs.findIndex((run) => (end += run.text.length) > offset);
    return index === -1 ? node.runs.length - 1 : index;
  };
  const styleOf = () => (own.length > 0 ? own[own.length - 1]!.run : runAt(line.start));
  const indent = indents?.[last] ?? 0;
  const room = layout.width - indent;
  trim();
  let run = styleOf();
  let ellipsis = measure(run);
  const widthOf = (result: TextLayoutResult) =>
    Math.max(
      0,
      result.clusters.reduce((sum, cluster) => sum + cluster.advance, 0),
    );
  while (own.length > 0 && content() + widthOf(ellipsis) > room) {
    own.pop();
    trim();
    const next = styleOf();
    if (next !== run) {
      run = next;
      ellipsis = measure(run);
    }
  }
  const c = content();
  const width = c + widthOf(ellipsis);
  const left = indent + Math.max(0, (room - width) * ANCHOR[node.align]);
  const dx = left - line.left;
  const first = ellipsis.clusters[0];
  const dots: TextMarker = {
    run,
    line: last,
    y: line.baseline,
    fontList: ellipsis.fontLists[0]!,
    clusters: ellipsis.clusters.map((cluster) => ({
      text: ELLIPSIS.slice(cluster.start, cluster.end),
      x: left + c + cluster.x - (first?.x ?? 0),
      advance: cluster.advance,
    })),
    after: true,
  };
  return {
    layout: {
      ...layout,
      generation: Math.max(layout.generation, ellipsis.generation),
      height: line.top + line.height,
      lines: [...layout.lines.slice(0, last), { ...line, left, width }],
      clusters: [...before, ...own.map((cluster) => ({ ...cluster, x: cluster.x + dx }))],
    },
    markers: [
      ...markers
        .filter((marker) => marker.line <= last)
        .map((marker) =>
          marker.line === last
            ? {
                ...marker,
                clusters: marker.clusters.map((cluster) => ({ ...cluster, x: cluster.x + dx })),
              }
            : marker,
        ),
      dots,
    ],
  };
}

/**
 * V161-J2: `placed` with each line that ends by a wrap, but the cut one, stretched to the layout's
 * right edge: the room left goes in equal parts to the spaces of the line's content (U+0020 and
 * U+00A0, not its last cluster). The content ends before the spaces that the port hangs. `text`
 * is the node's text; `placed` itself when no line changes.
 */
export function justifiedLines(placed: Placed, text: string): Placed {
  const { layout, markers } = placed;
  const cutLine = markers.find((marker) => marker.after === true)?.line;
  const own: number[][] = layout.lines.map(() => []);
  layout.clusters.forEach((cluster, index) => own[cluster.line]!.push(index));
  const textOf = (index: number) => {
    const { start, end } = layout.clusters[index]!;
    return text.slice(start, end);
  };
  const clusters = [...layout.clusters];
  let changed = false;
  const lines = layout.lines.map((line, k) => {
    if (k === cutLine || line.end >= text.length || text.charCodeAt(line.end) === 10) return line;
    const members = own[k]!;
    let last = members.length - 1;
    while (last >= 0 && [' ', '\u3000'].includes(textOf(members[last]!))) last -= 1;
    const points = new Set(
      members
        .slice(0, Math.max(0, last))
        .filter((index) => [' ', '\u00a0'].includes(textOf(index))),
    );
    const room = layout.width - line.left;
    const extra = room - line.width;
    if (!(extra > 0) || points.size === 0) return line;
    changed = true;
    const step = extra / points.size;
    let before = 0;
    for (const index of members) {
      const { x, advance, ...rest } = layout.clusters[index]!;
      const grows = points.has(index);
      clusters[index] = {
        ...rest,
        x: x + before * step,
        advance: grows ? advance + step : advance,
      };
      if (grows) before += 1;
    }
    return { ...line, width: room };
  });
  return changed ? { ...placed, layout: { ...layout, lines, clusters } } : placed;
}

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
      const { slot, gap } = marker;
      // V112-L4: a bullet centred in its slot by its first cluster, a number ending a gap before
      // the text unless that would leave the slot.
      const width = markerPart!.clusters.reduce((sum, cluster) => sum + cluster.advance, 0);
      const x =
        gap === null
          ? line.left - slot + (slot - glyph.advance) / 2
          : Math.max(line.left - slot, line.left - gap - width);
      markers.push({
        run: marker.run,
        line: firstLine,
        y: line.baseline,
        fontList: markerPart!.fontLists[0]!,
        clusters: markerPart!.clusters.map((cluster) => ({
          text: marker.text.slice(cluster.start, cluster.end),
          x: x + cluster.x - glyph.x,
          advance: cluster.advance,
        })),
      });
    }
    y += height;
  });
  const { lang } = results[0]!.layout;
  const indents = segments.flatMap(({ indent }, k) => keptOf[k]!.map(() => indent));
  return {
    layout: { generation, lang, width, height: y, fontLists, lines, clusters },
    markers,
    indents,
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
