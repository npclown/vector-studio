import type { AutoLayout, DocumentV8, NodeV8, TextNodeV8 } from '@vector-studio/model';
import { box, FIRST, ROOM, row, shape, sizing, stroke, words } from './v169-layout.js';
import type { Spec, Specs } from './v169-layout.js';

// V-169 contract, section 4: a second implementation of the baselines, written from the words of B1
// to B4 for the fake layouter, and random rows to hold the engine to it.

type Holder = NodeV8 & Readonly<{ autoLayout: AutoLayout; children: readonly string[] }>;
type Part = Readonly<{ node: NodeV8; y: number; w: number; h: number }>;

const sizingOf = (node: NodeV8) =>
  (node as { layoutSizing?: { horizontal: string; vertical: string } }).layoutSizing ?? {
    horizontal: 'fixed',
    vertical: 'fixed',
  };
const isHolder = (node: NodeV8): node is Holder => 'autoLayout' in node;

/** The box of `node`: the bounds of its turned frame. */
function part(node: NodeV8): Part {
  const { y, width, height } = node.frame;
  const [c, s] = [Math.abs(Math.cos(node.rotation)), Math.abs(Math.sin(node.rotation))];
  const h = node.rotation === 0 ? height : width * s + height * c;
  const w = node.rotation === 0 ? width : width * c + height * s;
  return { node, y: node.rotation === 0 ? y : y + (height - h) / 2, w, h };
}

const flow = (document: DocumentV8, holder: Holder): Part[] =>
  holder.children
    .map((id) => document.nodes[id]!)
    .filter((node) => node.visible && !('layoutPosition' in node))
    .map(part);

/** Whether the height of `node` is that of its line in row `holder`. */
function fills(holder: Holder, { node }: Part): boolean {
  const wraps = holder.autoLayout.wrap === true;
  const turned = node.rotation % Math.PI !== 0;
  if (sizingOf(node).vertical !== 'fill' || node.type === 'group' || turned) return false;
  return wraps || sizingOf(holder).vertical !== 'hug';
}

/** Lines broken where the next box passes the width. */
function linesOf(holder: Holder, parts: readonly Part[]): Part[][] {
  const { gap, padding, wrap } = holder.autoLayout;
  if (parts.length === 0) return [];
  if (wrap !== true) return [[...parts]];
  const hugs = sizingOf(holder).horizontal === 'hug';
  const room = hugs ? Infinity : holder.frame.width - padding[1] - padding[3];
  const lines: Part[][] = [[]];
  let end = -gap;
  for (const one of parts) {
    if (lines.at(-1)!.length > 0 && end + gap + one.w > room + 1e-6) {
      lines.push([]);
      end = -gap;
    }
    lines.at(-1)!.push(one);
    end += gap + one.w;
  }
  return lines;
}

/** The baseline of the first line of a text of the fake layouter, all of one run. */
function textBaseline(node: TextNodeV8): number {
  const { size, text } = node.runs[0]!;
  const line = size * node.lineHeight;
  const lines = text.split('\n').length;
  // A text too high for its box starts at the top.
  const free = Math.max(0, node.frame.height - lines * line);
  const shift = { middle: free / 2, bottom: free }[node.verticalAlign as 'middle' | 'bottom'] ?? 0;
  return (node.sizing === 'fixed' ? shift : 0) + (line - size) / 2 + 0.8 * size;
}

/** B1. */
function baseline(document: DocumentV8, { node, h }: Part): number {
  if (node.rotation !== 0) return h;
  if (node.type === 'text') return textBaseline(node);
  if (!isHolder(node)) return h;
  const parts = flow(document, node);
  if (parts.length === 0) return h;
  const isRow = node.autoLayout.direction === 'horizontal';
  const first = isRow ? linesOf(node, parts)[0]! : [parts[0]!];
  if (isRow && node.autoLayout.counterAlign === 'baseline') {
    const standing = first.filter((one) => !fills(node, one));
    if (standing.length > 0) {
      return node.autoLayout.padding[0] + Math.max(...standing.map((o) => baseline(document, o)));
    }
  }
  return first[0]!.y + baseline(document, first[0]!);
}

/** What B2 to B4 say of baseline row `id`: the tops of its boxes and the height of its content. */
export function expectedRow(
  document: DocumentV8,
  id: string,
): Readonly<{ tops: Readonly<Record<string, number>>; content: number | null }> {
  const holder = document.nodes[id] as Holder;
  const { autoLayout: layout } = holder;
  const lines = linesOf(holder, flow(document, holder));
  const tops: Record<string, number> = {};
  let y = layout.padding[0];
  let content = 0;
  for (const [index, line] of lines.entries()) {
    const standing = line.filter((one) => !fills(holder, one));
    const a = standing.map((one) => baseline(document, one));
    const above = Math.max(...a);
    const below = Math.max(...standing.map((one, i) => one.h - a[i]!));
    for (const one of line) tops[one.node.id] = y;
    standing.forEach((one, i) => (tops[one.node.id] = y + above - a[i]!));
    const extent = standing.length === 0 ? Math.max(...line.map(({ h }) => h)) : above + below;
    const height = Math.max(extent, 1);
    if (index > 0) content += layout.counterGap ?? layout.gap;
    content += standing.length === 0 ? extent : height;
    y += height + (layout.counterGap ?? layout.gap);
  }
  return { tops, content: lines.length === 0 ? null : content };
}

export const isBaselineRow = (node: NodeV8): boolean =>
  isHolder(node) &&
  node.autoLayout.direction === 'horizontal' &&
  node.autoLayout.counterAlign === 'baseline';

/** The top of the box of every participant of row `id`, and the row's height. */
export function rowOf(document: DocumentV8, id: string) {
  const holder = document.nodes[id] as Holder;
  return {
    tops: Object.fromEntries(flow(document, holder).map(({ node, y }) => [node.id, y])),
    height: holder.frame.height,
    padding: holder.autoLayout.padding[0] + holder.autoLayout.padding[2],
    hugs: sizingOf(holder).vertical === 'hug',
  };
}

// --- Random rows ---

type Next = () => number;
const pick = <T>(next: Next, list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
const whole = (next: Next, least: number, most: number) =>
  least + Math.floor(next() * (most - least + 1));

/** The auto layout of a random holder; `share` is how often it is a baseline row. */
export function randomLayout(next: Next, share: number): Partial<AutoLayout> {
  const based = next() < share;
  const wrap = next() < 0.35;
  return {
    direction: based || next() < 0.5 ? 'horizontal' : 'vertical',
    gap: whole(next, -2, 12),
    padding: [whole(next, 0, 9), whole(next, 0, 9), whole(next, 0, 9), whole(next, 0, 9)],
    primaryAlign: pick(next, ['start', 'center', 'end', 'spaceBetween']),
    counterAlign: based ? 'baseline' : pick(next, ['start', 'center', 'end']),
    ...(wrap ? { wrap: true } : {}),
    ...(wrap && next() < 0.5 ? { counterGap: whole(next, 0, 9) } : {}),
  };
}

function randomText(next: Next): Spec {
  const size = pick(next, [8, 12, 20, 32]);
  const value = pick(next, ['go', 'label', 'two\nlines']);
  const lineHeight = pick(next, [1, 1.5]);
  const longest = Math.max(...value.split('\n').map((line) => line.length));
  const height = value.split('\n').length * size * lineHeight;
  const frame = box(0, 0, (longest * size) / 2, height);
  const align = pick(next, [undefined, 'middle', 'bottom']);
  if (next() < 0.6) return words(value, size, { lineHeight, frame });
  return words(value, size, {
    ...{ lineHeight, sizing: 'fixed' },
    frame: { ...frame, width: frame.width + 8, height: height + whole(next, 0, 30) },
    ...(align === undefined ? {} : { verticalAlign: align }),
    ...(next() < 0.2 ? { rotation: Math.PI / 6 } : {}),
  });
}

/**
 * A random child, with holders `deep` levels down. Every child has a fixed width or hugs it, so a
 * line breaks by its boxes alone.
 */
function randomChild(next: Next, deep: number, id: string): Spec {
  const kind = next();
  const size = [whole(next, 4, 60), whole(next, 4, 60)] as const;
  if (kind < 0.35) return randomText(next);
  if (kind < 0.45) return shape(...size, { rotation: next() * 3 });
  if (kind < 0.55) return shape(...size, sizing('fixed', 'fill'));
  if (kind < 0.6) return { type: 'frame', frame: box(0, 0, ...size), children: {} };
  if (kind < 0.65) {
    return { type: 'group', frame: box(0, 0, ...size), children: { [`${id}g`]: shape(...size) } };
  }
  if (kind < 0.7 || deep === 0) return shape(...size, { visible: next() < 0.8 });
  const children = Object.fromEntries(
    Array.from({ length: whole(next, 0, 4) }, (_, i) => [
      `${id}${i}`,
      randomChild(next, deep - 1, `${id}${i}`),
    ]),
  );
  return row({ ...randomLayout(next, 0.5), ...randomMore(next) }, children, {
    frame: box(0, 0, whole(next, 40, 160), whole(next, 20, 90)),
    ...sizing(pick(next, ['hug', 'fixed']), pick(next, ['hug', 'hug', 'fixed', 'fill'])),
    ...(next() < 0.4 ? { stroke: stroke(whole(next, 1, 6), { align: 'inside' }) } : {}),
    blendMode: 'passThrough',
  });
}

let more: (next: Next) => Partial<AutoLayout> = () => ({});
const randomMore = (next: Next) => more(next);

/** A page with one baseline row `f`, holders up to three levels deep. */
export function randomRow(next: Next): Specs {
  const children = Object.fromEntries(
    Array.from({ length: whole(next, 1, 7) }, (_, i) => [`c${i}`, randomChild(next, 2, `c${i}`)]),
  );
  const layout = { ...randomLayout(next, 1), ...randomMore(next) };
  return {
    f: row(layout, children, {
      frame: box(10, 20, whole(next, 120, 400), whole(next, 60, 160)),
      ...sizing(pick(next, ['hug', 'fixed', 'fixed']), pick(next, ['hug', 'fixed'])),
    }),
  };
}

/** Runs `run` with the other two settings at random on every holder `randomRow` makes. */
export function withAllSettings<T>(run: () => T): T {
  more = (next) => ({ ...(next() < 0.4 ? ROOM : {}), ...(next() < 0.4 ? FIRST : {}) });
  try {
    return run();
  } finally {
    more = () => ({});
  }
}
