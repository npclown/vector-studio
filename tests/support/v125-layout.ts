import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { DocumentV8, InstanceNodeV8, NodeV8 } from '@vector-studio/model';
import { autoLayoutOf } from '../../packages/editor-core/src/auto-layout.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { mirrorSymbolChild } from '../../packages/editor-core/src/resize.js';
import { isContainer, subtree } from '../../packages/editor-core/src/tree.js';
import {
  expansionOf,
  inSource,
  loaded,
  measure,
  probe,
  readsText,
  runsOf,
  withNodes,
  type Change,
} from './v124-layout.js';

// V-125 (docs/plans/viz-v125-layout-components-contract.md, section 11): the components of
// `tests/fixtures/v125/sources.json`, instances of them in boxes of any size, and the oracle: a
// frame with the component's children and auto layout, in the instance's box.

export const SOURCES = loaded(
  JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, '../fixtures/v125/sources.json'), 'utf8'),
  ),
);

/** The box and the flips of an instance; an absent size is the component's. */
export type Box = Readonly<{
  width?: number;
  height?: number;
  rotation?: number;
  flipX?: true;
  flipY?: true;
}>;

/** An instance `probe` of `source` with `changes` in that box. */
export function boxed(
  document: DocumentV8,
  source: string,
  changes: readonly Change[],
  { width, height, rotation = 0, ...flips }: Box = {},
): InstanceNodeV8 {
  const node = probe(document, source, changes, flips);
  const frame = {
    ...node.frame,
    width: width ?? node.frame.width,
    height: height ?? node.frame.height,
  };
  return { ...node, frame, rotation };
}

/** `document` with that instance, as a load reads it. */
export const withBox = (
  document: DocumentV8,
  source: string,
  changes: readonly Change[] = [],
  place: Box = {},
): DocumentV8 => loaded(withNodes(document, { probe: boxed(document, source, changes, place) }));

/** The nodes of the content of an instance of `source`, a component with auto layout. */
function equalFrame(
  document: DocumentV8,
  source: string,
  changes: readonly Change[],
  { frame: { width, height }, flipX, flipY }: InstanceNodeV8,
): NodeV8[] {
  const {
    variant: _variant,
    properties: _properties,
    ...symbol
  } = document.nodes[source] as unknown as Record<string, unknown> & NodeV8;
  void [_variant, _properties];
  const size = symbol.frame;
  const held = {
    ...symbol,
    type: 'frame',
    parent: document.pages[0]!.id,
    frame: { ...size, x: 0, y: 0 },
  } as unknown as NodeV8;
  const draft = new Draft(withNodes(document, { [source]: held }));
  const {
    layoutSizing: _sizing,
    layoutLimits: _limits,
    ...fixed
  } = held as NodeV8 & Record<'layoutSizing' | 'layoutLimits', unknown>;
  void [_sizing, _limits];
  draft.set({ ...fixed, frame: { x: 0, y: 0, width, height } });
  for (const { at, visible, symbol: swapped } of changes) {
    const node = draft.node(at[0]!)!;
    if (visible !== undefined) draft.set({ ...node, visible });
    if (swapped === undefined || node.type !== 'instance') continue;
    // A nested instance of its component's size takes the size of the new one (V122-X2).
    const stored = document.nodes[node.symbol]!.frame;
    const unsized = node.frame.width === stored.width && node.frame.height === stored.height;
    const next = unsized ? document.nodes[swapped]!.frame : node.frame;
    draft.set({
      ...draft.node(node.id)!,
      symbol: swapped,
      frame: { ...node.frame, width: next.width, height: next.height },
    } as NodeV8);
  }
  for (const { at, text } of changes) {
    if (text === undefined) continue;
    draft.set({ ...draft.node(at[0]!)!, runs: runsOf(text) } as NodeV8);
    if (readsText((id) => draft.node(id), at[0]!)) draft.markTextRefit(at[0]!);
  }
  const result = draft.finish(() => null, { refit: true, layout: measure });
  if ('ok' in result) throw new Error(`oracle: ${result.code} ${result.path}`);
  const nodes = new Map(Object.entries(result.nodes));
  const tree = {
    node: (id: string) => nodes.get(id),
    page: () => undefined,
    set: (node: NodeV8) => void nodes.set(node.id, node),
  };
  const { children } = result.nodes[source] as NodeV8 & { children: readonly string[] };
  if (flipX === true || flipY === true) {
    for (const child of children) {
      mirrorSymbolChild(tree, child, width, height, flipX === true, flipY === true);
    }
  }
  return children.flatMap((child) => subtree(tree, child)).map((id) => nodes.get(id)!);
}

/**
 * What the content of `instance`, of a component of `document`, shows with `changes`, by the
 * oracle, in the form of `geometry`: level by level, an instance in it from its own component in
 * the box the level above gave it.
 */
export function oracle(
  document: DocumentV8,
  instance: InstanceNodeV8,
  changes: readonly Change[],
  above = '',
): Record<string, unknown> {
  const source = instance.symbol;
  const own = changes.filter(({ at }) => at.length === 1);
  let nodes: readonly NodeV8[];
  if (autoLayoutOf(document.nodes[source]) !== null) {
    nodes = equalFrame(document, source, own, instance);
  } else {
    // A plain component maps its content by the two sizes (V124's oracle).
    const { textOverrides: _texts, overrides: _overrides, properties: _values, ...bare } = instance;
    void [_texts, _overrides, _values];
    const placed = { ...bare, id: 'probe', parent: 'page-1', textOverrides: {} };
    const made = withNodes(inSource(document, source, own), { probe: placed });
    nodes = [...expansionOf(made).nodes.values()];
  }
  const out: Record<string, unknown> = {};
  for (const node of nodes) {
    const { frame, rotation, visible } = node;
    const sizing = node.type === 'text' ? { sizing: node.sizing } : {};
    out[above + node.id] = { frame, rotation, visible, ...sizing };
    if (node.type !== 'instance') continue;
    const below = changes.filter(({ at }) => at.length > 1 && at[0] === node.id);
    const inner = below.map((change) => ({ ...change, at: change.at.slice(1) }));
    Object.assign(out, oracle(document, node, inner, `${above}${node.id}/`));
  }
  return out;
}

/** A layer of `source` and those in it, itself left out, in pre-order. */
export function layersOf(document: DocumentV8, source: string): NodeV8[] {
  const node = document.nodes[source]!;
  if (!isContainer(node)) return [];
  return node.children.flatMap((id) => [document.nodes[id]!, ...layersOf(document, id)]);
}
