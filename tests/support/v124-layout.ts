import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  overridePath,
  validateDocument,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeV8,
  type TextNodeV8,
} from '@vector-studio/model';
import { autoLayoutOf, isAbsolute } from '../../packages/editor-core/src/auto-layout.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import {
  ExpansionCache,
  type Expansion,
  type ExpansionText,
} from '../../packages/editor-core/src/expansion.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { isGroup } from '../../packages/editor-core/src/tree.js';
import { createFakeTextLayout } from './fake-text-layout.js';

// V-124 (docs/plans/viz-v124-instance-auto-layout-contract.md, section 7): the sources of
// `tests/fixtures/v124/sources.json`, instances of them, and the oracle, which makes the changes of
// an instance in the source itself.

export const box = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});

/** A document read as a load reads it. */
export function loaded(value: unknown): DocumentV8 {
  const result = validateDocument(JSON.parse(JSON.stringify(value)));
  if (!result.ok) throw new Error(`fixture: ${result.code} ${result.path}`);
  return result.document;
}

export const SOURCES = loaded(
  JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, '../fixtures/v124/sources.json'), 'utf8'),
  ),
);

export const runsOf = (text: string) => [
  { text, family: 'Inter', size: 20, color: { r: 0, g: 0, b: 0, a: 1 } },
];

const port = createFakeTextLayout();
const layouts = new TextLayoutCache(port);
/** V-34's fake layouter: 10 units a character, lines 20 high. */
export const measure = (node: TextNodeV8) => layouts.layout(node);
export const TEXT: ExpansionText = { layout: measure, generation: () => port.generation };
export const newCache = () => new ExpansionCache(undefined, TEXT);

/** One change an instance makes: `at` are the IDs of an override key. */
export type Change = Readonly<{
  at: readonly string[];
  visible?: boolean;
  text?: string;
  symbol?: string;
  /** The component property that sets it, in place of an override. */
  property?: string;
}>;

/** `document` with `nodes` changed or added, a new one last on the page. */
export function withNodes(document: DocumentV8, nodes: Record<string, object>): DocumentV8 {
  const [page, ...rest] = document.pages;
  const added = Object.keys(nodes).filter((id) => !Object.hasOwn(document.nodes, id));
  return {
    ...document,
    pages: [{ ...page!, children: [...page!.children, ...added] }, ...rest],
    nodes: { ...document.nodes, ...(nodes as Record<string, NodeV8>) },
  };
}

export type Place = Readonly<{ sx?: number; sy?: number; flipX?: true; flipY?: true }>;

/** An instance `probe` of `source` with `changes`. */
export function probe(
  document: DocumentV8,
  source: string,
  changes: readonly Change[],
  { sx = 1, sy = 1, ...flips }: Place = {},
): InstanceNodeV8 {
  const { width, height } = document.nodes[source]!.frame;
  const texts: Record<string, object> = {};
  const overrides: Record<string, Record<string, unknown>> = {};
  const properties: Record<string, unknown> = {};
  for (const { at, visible, text, symbol, property } of changes) {
    const key = overridePath(at);
    if (property !== undefined) {
      properties[property] = visible ?? text ?? { symbol };
      continue;
    }
    if (text !== undefined) texts[key] = { runs: runsOf(text) };
    if (visible !== undefined) overrides[key] = { ...overrides[key], visible };
    if (symbol !== undefined) overrides[key] = { ...overrides[key], symbol };
  }
  return {
    id: 'probe',
    name: 'probe',
    parent: 'page-1',
    frame: box(50, 900, width * sx, height * sy),
    rotation: 0,
    constraints: { horizontal: 'start', vertical: 'start' },
    opacity: 1,
    visible: true,
    effects: [],
    blendMode: 'passThrough',
    type: 'instance',
    symbol: source,
    textOverrides: texts,
    ...(Object.keys(overrides).length === 0 ? {} : { overrides }),
    ...(Object.keys(properties).length === 0 ? {} : { properties }),
    ...flips,
  } as unknown as InstanceNodeV8;
}

/** `document` with that instance, as a load reads it. */
export const withProbe = (
  document: DocumentV8,
  source: string,
  changes: readonly Change[],
  place?: Place,
): DocumentV8 => loaded(withNodes(document, { probe: probe(document, source, changes, place) }));

/** Whether an auto-layout frame reads the box of text `id` as `node` gives the layers (V124-L2). */
export function readsText(node: (id: string) => NodeV8 | undefined, id: string): boolean {
  const chain: NodeV8[] = [node(id)!];
  while (isGroup(node(chain.at(-1)!.parent))) chain.push(node(chain.at(-1)!.parent)!);
  const outer = chain.at(-1)!;
  return (
    chain.every(({ visible }) => visible) &&
    autoLayoutOf(node(outer.parent)) !== null &&
    !isAbsolute(outer)
  );
}

/**
 * The oracle: `document` with `changes` made in the layers of the sources themselves, in one draft
 * and one `finish`, and an instance of `source` at `place` without any. Only a text that a layout
 * frame reads is measured (V124-Q7).
 */
export function inSource(
  document: DocumentV8,
  source: string,
  changes: readonly Change[],
  place?: Place,
): DocumentV8 {
  const draft = new Draft(withNodes(document, { probe: probe(document, source, [], place) }));
  const last = (at: readonly string[]) => at.at(-1)!;
  for (const { at, visible, symbol } of changes) {
    const node = draft.node(last(at))!;
    if (visible !== undefined) draft.set({ ...node, visible });
    if (symbol === undefined || node.type !== 'instance') continue;
    // A nested instance of its component's size takes the size of the new one (V122-X2).
    const stored = document.nodes[node.symbol]!.frame;
    const unsized = node.frame.width === stored.width && node.frame.height === stored.height;
    const { width, height } = unsized ? document.nodes[symbol]!.frame : node.frame;
    draft.set({
      ...draft.node(node.id)!,
      symbol,
      frame: { ...node.frame, width, height },
    } as NodeV8);
  }
  for (const { at, text } of changes) {
    if (text === undefined) continue;
    draft.set({ ...draft.node(last(at))!, runs: runsOf(text) } as NodeV8);
    if (readsText((id) => draft.node(id), last(at))) draft.markTextRefit(last(at));
  }
  const result = draft.finish(() => null, { refit: true, layout: measure });
  if ('ok' in result) throw new Error(`oracle: ${result.code} ${result.path}`);
  return result;
}

/** What an expansion shows of each layer that a layout can change, nested ones included. */
export function geometry(expansion: Expansion): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const visit = ({ nodes, nested }: Expansion, above: string) => {
    for (const node of nodes.values()) {
      const { frame, rotation, visible } = node;
      out[above + node.id] = {
        frame,
        rotation,
        visible,
        ...(node.type === 'text' ? { sizing: node.sizing } : {}),
      };
      const inner = nested.get(node.id);
      if (inner !== undefined) visit(inner, `${above}${node.id}/`);
    }
  };
  visit(expansion, '');
  return out;
}

export function expansionOf(
  document: DocumentV8,
  cache: ExpansionCache = newCache(),
  id = 'probe',
): Expansion {
  const result = cache.expand(document, id);
  if (result === null || !result.ok) throw new Error(`no expansion of ${id}: ${result?.node}`);
  return result.expansion;
}

/** The frame of a layer of an expansion as `[x, y, width, height]`; `at` may be a path. */
export function frameIn(expansion: Expansion, ...at: readonly string[]): number[] {
  let inner = expansion;
  for (const id of at.slice(0, -1)) inner = inner.nested.get(id)!;
  const { x, y, width, height } = inner.nodes.get(at.at(-1)!)!.frame;
  return [x, y, width, height];
}
