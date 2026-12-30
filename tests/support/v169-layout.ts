import type {
  AutoLayout,
  DocumentV8,
  InstanceNodeV8,
  NodeV8,
  TextNodeV8,
} from '@vector-studio/model';
import { expect } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import {
  autoLayoutOf,
  hugsInEffect,
  layoutFrame,
} from '../../packages/editor-core/src/auto-layout.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { commandExpansions } from '../../packages/editor-core/src/expansion.js';
import { documentTree, treeDepth } from '../../packages/editor-core/src/tree.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { build } from './v122-nested.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md): documents with
// the three settings, and what they are held to.

export type Specs = Parameters<typeof build>[0];
export type Spec = Specs[string];

const port = createFakeTextLayout();
const layouts = new TextLayoutCache(port);
/** Letters half the size wide, lines `lineHeight` sizes high, the baseline 0.8 sizes into a line. */
export const measure = (node: TextNodeV8) => layouts.layout(node);

export const box = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});
export const INK = { r: 0, g: 0, b: 0, a: 1 };
export const BASELINE = { counterAlign: 'baseline' } as const;
export const ROOM = { strokesInLayout: true } as const;
export const FIRST = { firstOnTop: true } as const;

export const auto = (patch: Partial<AutoLayout> = {}): AutoLayout => ({
  direction: 'horizontal',
  gap: 0,
  padding: [0, 0, 0, 0],
  primaryAlign: 'start',
  counterAlign: 'start',
  ...patch,
});
export const sizing = (horizontal: string, vertical: string) => ({
  layoutSizing: { horizontal, vertical },
});
export const HUG = sizing('hug', 'hug');

export const stroke = (width: number, more: object = {}) => ({
  color: INK,
  width,
  dash: null,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  ...more,
});

/** A frame of `width` by `height` with the auto layout `patch`. */
export const row = (
  patch: Partial<AutoLayout>,
  children: Specs,
  more: Record<string, unknown> = {},
): Spec => ({
  type: 'frame',
  frame: box(0, 0, 400, 100),
  autoLayout: auto(patch),
  children,
  ...more,
});
export const shape = (width: number, height: number, more: Record<string, unknown> = {}): Spec => ({
  frame: box(0, 0, width, height),
  ...more,
});
/** A text that sizes itself, of `size`: 0.5 `size` a letter wide, `size` high. */
export const words = (value: string, size: number, more: Record<string, unknown> = {}): Spec => ({
  type: 'text',
  frame: box(0, 0, (value.length * size) / 2, size),
  runs: [{ text: value, family: 'Inter', size, color: INK }],
  sizing: 'autoWidth',
  align: 'left',
  letterSpacing: 0,
  lineHeight: 1,
  fills: undefined,
  stroke: undefined,
  ...more,
});

/** As a load gives it, without undefined fields. */
export const docOf = (...pages: Specs[]): DocumentV8 =>
  JSON.parse(JSON.stringify(build(...pages))) as DocumentV8;
export const editorOf = (document: unknown, measured = true): Editor =>
  createEditor({
    document,
    ids: createCounterIdSource('n'),
    ...(measured ? { textLayout: port } : {}),
  });

/** `document` with every auto layout laid out once more, the deepest first. */
export function relaid(document: DocumentV8): DocumentV8 {
  const draft = new Draft(document);
  const tree = documentTree(document);
  const holders = Object.keys(document.nodes)
    .filter((id) => autoLayoutOf(document.nodes[id]) !== null)
    .sort((a, b) => treeDepth(tree, b) - treeDepth(tree, a));
  const expansions = commandExpansions(() => null, measure);
  const env = {
    tree: draft,
    measure,
    // What the components of `document` give, so a component inside another takes one more run.
    shown: (node: InstanceNodeV8) => expansions.shown(document, node),
    hugs: (node: NodeV8) =>
      hugsInEffect(node, node.type === 'instance' ? document.nodes[node.symbol] : undefined),
  };
  for (const id of holders) layoutFrame(env, id);
  const nodes = Object.fromEntries(
    Object.keys(document.nodes).map((id) => [id, draft.node(id)!] as const),
  );
  return { ...document, nodes };
}

export const frameOf = (document: DocumentV8, id: string) => {
  const { x, y, width, height } = document.nodes[id]!.frame;
  return [x, y, width, height] as const;
};

/** Expects a fresh layout of every holder to leave every frame of `document` where it is. */
export function settled(document: DocumentV8, what: string): void {
  const again = relaid(document);
  const off = Object.keys(document.nodes).flatMap((id) => {
    const [now, then] = [frameOf(document, id), frameOf(again, id)];
    return now.some((value, i) => Math.abs(value - then[i]!) > 1e-9)
      ? [`${id}: ${now.join(' ')} | ${then.join(' ')}`]
      : [];
  });
  expect(off, what).toEqual([]);
}

/** The pages `pages`, every holder of theirs laid out: what an edit leaves. */
export const laidOut = (...pages: Specs[]): DocumentV8 => relaid(relaid(relaid(docOf(...pages))));

export { random } from './packing-primitives.js';
