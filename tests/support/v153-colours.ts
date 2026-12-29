import type {
  BindingRef,
  Color,
  DocumentV8,
  Gradient,
  NodeV8,
  TextRun,
} from '@vector-studio/model';
import {
  createEditor,
  type ColorPlace,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { build } from './v122-nested.js';
import { makeAsset } from './v32-images.js';
import { box, fill, stroke, valid } from './v129-documents.js';
import { color, gradient } from './v133-gradients.js';

// V-153 (docs/plans/viz-v153-selection-colours-contract.md): documents with colours in every slot,
// and the contract's sections 2 and 3 written a second time over plain JSON, without the product's
// walk, rows or command.

export type Spec = Parameters<typeof build>[0][string];

export const RED = color(1, 0, 0);
export const BLUE = color(0, 0, 1);
export const GREEN = color(0, 1, 0);
export const GREY = color(0.5, 0.5, 0.5);
/** A colour that no document of the tests holds. */
export const FRESH = color(0.2, 0.4, 0.6, 0.8);

export const paint = (held: unknown, more: object = {}) => ({ ...fill(0), paint: held, ...more });
export const line = (held: unknown, more: object = {}) => stroke(2, { color: held, ...more });
export const rect = (held: unknown = RED, more: object = {}): Spec => ({
  ...box(0, 0, 40, 40),
  fills: held === null ? [] : [paint(held)],
  ...more,
});
export const run = (text: string, held: unknown, more: object = {}) => ({
  text,
  family: 'Arial',
  size: 20,
  color: held,
  ...more,
});
export const text = (runs: readonly object[], more: object = {}): Spec => ({
  type: 'text',
  ...box(0, 0, 100, 40),
  ...{ align: 'left', lineHeight: 1.2, letterSpacing: 0, sizing: 'fixed', runs, ...more },
});
export const frame = (children: Record<string, Spec>, more: object = {}): Spec => ({
  type: 'frame',
  ...box(0, 0, 100, 100),
  children,
  ...more,
});
export const blend = (...colors: readonly Color[]): Gradient =>
  gradient('linear', {
    stops: colors.map((held, at) => ({ offset: at / (colors.length - 1), color: held })),
  });

/** Ink is red in Light and blue in Dark. */
export const TABLES = {
  colorStyles: [
    { id: 'brand', name: 'Brand', paint: RED },
    { id: 'fade', name: 'Fade', paint: blend(RED, BLUE) },
  ],
  variables: {
    modes: [
      { id: 'light', name: 'Light' },
      { id: 'dark', name: 'Dark' },
    ],
    mode: 'light',
    items: [
      { id: 'ink', name: 'Ink', type: 'color', values: { light: RED, dark: BLUE } },
      { id: 'see', name: 'See', type: 'number', values: { light: 0.5, dark: 1 } },
    ],
  },
};

const { key: IMAGE_KEY, ...ASSET } = makeAsset(1);
/** An image paint, whose image `documentWith` adds. */
export const IMAGE = { kind: 'image', image: IMAGE_KEY, scaleMode: 'fill', scale: 1 };

/** `build` with the fields each type has: a text and a line have no fills, a text no stroke. */
export function plainDocument(...pages: Record<string, Spec>[]): DocumentV8 {
  const document = build(...pages);
  const nodes = Object.entries(document.nodes).map(([id, node]) => {
    const { fills: _fills, ...rest } = node as unknown as Record<string, unknown>;
    void _fills;
    if (node.type === 'line') return [id, rest];
    if (node.type !== 'text') return [id, node];
    delete rest.stroke;
    return [id, rest];
  });
  return {
    ...document,
    ...(JSON.stringify(nodes).includes(IMAGE_KEY) ? { images: { [IMAGE_KEY]: ASSET } } : {}),
    nodes: Object.fromEntries(nodes) as DocumentV8['nodes'],
  };
}

/** The document of `pages` with the tables. */
export const documentWith = (...pages: Record<string, Spec>[]): DocumentV8 =>
  valid({ ...plainDocument(...pages), ...TABLES } as DocumentV8);

export function editorOn(document: DocumentV8, ...selection: readonly string[]): Editor {
  let count = 0;
  const editor = createEditor({
    document,
    ids: () => `n${++count}`,
    textLayout: createFakeTextLayout(),
  });
  if (selection.length > 0) execute(editor, { type: 'setSelection', ids: selection });
  return editor;
}
export function execute(editor: Editor, command: Command): void {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
}

/** A place with what is stored there. */
export type Held = Readonly<{ place: ColorPlace; color: Color; ref?: BindingRef }>;
type Plain = {
  type: string;
  children?: string[];
  fills?: { paint: object }[];
  stroke?: { color: object } | null;
  moreStrokes?: { color: object }[];
  runs?: { text: string; color: object }[];
  bindings?: Record<string, BindingRef>;
};

/** T1, T2: the places of one layer, in order. */
function placesIn(id: string, node: NodeV8): Held[] {
  const { fills, stroke: first, moreStrokes, runs, bindings } = node as unknown as Plain;
  const out: Held[] = [];
  const add = (slot: ColorPlace['slot'], held: object, ref: BindingRef | undefined) => {
    if ('r' in held) {
      const bound = ref === undefined ? {} : { ref };
      out.push({ place: { node: id, slot }, color: held as Color, ...bound });
    } else if ('stops' in held && ref === undefined) {
      (held as Gradient).stops.forEach((entry, stop) => {
        out.push({ place: { node: id, slot, stop }, color: entry.color });
      });
    }
  };
  fills?.forEach((entry, at) => {
    add({ fill: at }, entry.paint, at === fills.length - 1 ? bindings?.fill : undefined);
  });
  if (first) add({ stroke: 0 }, first.color, bindings?.stroke);
  moreStrokes?.forEach((entry, at) => add({ stroke: at + 1 }, entry.color, undefined));
  let offset = 0;
  for (const entry of runs ?? []) {
    add({ text: offset }, entry.color, bindings?.text);
    offset += entry.text.length;
  }
  return out;
}

/** Section 2: the layers the walk visits from `ids`, on the first page. */
export function visitedFrom(document: DocumentV8, ids: readonly string[]): string[] {
  const out: string[] = [];
  const visit = (id: string, inside: boolean) => {
    const node = document.nodes[id]! as unknown as Plain;
    const visited = inside || ids.includes(id);
    if (visited) out.push(id);
    (node.children ?? []).forEach((child, at) => {
      if (visited && (node.type === 'boolean' || (node.type === 'maskGroup' && at === 0))) return;
      visit(child, visited);
    });
  };
  for (const id of document.pages[0]!.children) visit(id, false);
  return out;
}

export const placesOf = (document: DocumentV8, ids: readonly string[]): Held[] =>
  visitedFrom(document, ids).flatMap((id) => placesIn(id, document.nodes[id]!));

/** T3: whether two places are in one row. */
export function together(a: Held, b: Held): boolean {
  if (a.ref !== undefined || b.ref !== undefined) {
    return JSON.stringify(a.ref) === JSON.stringify(b.ref);
  }
  const step = ({ color: { r, g, b: blue, a: alpha } }: Held) =>
    [r * 255, g * 255, blue * 255, alpha * 10_000].map(Math.round).join();
  return step(a) === step(b);
}

/** T3: the places in rows, in the order of their first places. */
export function rowsOf(places: readonly Held[]): Held[][] {
  const rows: Held[][] = [];
  for (const held of places) {
    const row = rows.find(([first]) => together(first!, held));
    if (row === undefined) rows.push([held]);
    else row.push(held);
  }
  return rows;
}

export const same = (a: Color, b: Color) =>
  a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;

/** The run of `runs` that starts at `offset`. */
function runAt(runs: readonly TextRun[], offset: number): number {
  let start = 0;
  return runs.findIndex((entry) => {
    const found = start === offset;
    start += entry.text.length;
    return found;
  });
}

/** C2: `document` with `to` at the places of `row`, equal runs joined and lost bindings gone. */
export function recoloured(document: DocumentV8, row: readonly Held[], to: Color): DocumentV8 {
  const copy = JSON.parse(JSON.stringify(document)) as DocumentV8;
  for (const { place, color: held } of row) {
    if (same(held, to)) continue;
    const node = copy.nodes[place.node]! as unknown as Plain;
    const { slot, stop } = place;
    const [owner, key, binding] =
      'fill' in slot
        ? ([
            node.fills![slot.fill]!,
            'paint',
            slot.fill === node.fills!.length - 1 && 'fill',
          ] as const)
        : 'stroke' in slot
          ? ([
              slot.stroke === 0 ? node.stroke! : node.moreStrokes![slot.stroke - 1]!,
              'color',
              slot.stroke === 0 && 'stroke',
            ] as const)
          : ([node.runs![runAt(node.runs as TextRun[], slot.text)]!, 'color', 'text'] as const);
    const target = owner as Record<string, unknown>;
    if (stop === undefined) target[key] = { ...to };
    else (target[key] as { stops: { color: Color }[] }).stops[stop]!.color = { ...to };
    if (binding !== false && node.bindings?.[binding] !== undefined) {
      delete node.bindings[binding];
      if (Object.keys(node.bindings).length === 0) delete node.bindings;
    }
  }
  for (const node of Object.values(copy.nodes) as unknown as Plain[]) {
    if (node.runs === undefined) continue;
    const style = ({ text: _text, ...rest }: { text: string }) => {
      void _text;
      return JSON.stringify(Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1)));
    };
    node.runs = node.runs.reduce<{ text: string; color: object }[]>((out, entry) => {
      const last = out.at(-1);
      if (last !== undefined && style(last) === style(entry)) last.text += entry.text;
      else out.push({ ...entry });
      return out;
    }, []);
  }
  return copy;
}
