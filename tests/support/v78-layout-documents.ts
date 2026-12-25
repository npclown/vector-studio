import {
  validateDocument,
  type AutoLayout,
  type DocumentV8,
  type LayoutSizing,
  type NodeV8,
} from '@vector-studio/model';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { layoutFrame } from '../../packages/editor-core/src/auto-layout.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { held } from './v125-holders.js';
import { createFakeTextLayout } from './fake-text-layout.js';

// Documents and helpers for the V-78 unit tests (docs/plans/viz-v78-auto-layout-options-contract.md).

export type Loose = Record<string, unknown> & { id: string; parent: string };
export type Box = { x: number; y: number; width: number; height: number };

export const box = (x: number, y: number, width: number, height: number): Box => ({
  x,
  y,
  width,
  height,
});

export const sizing = (
  horizontal: LayoutSizing['horizontal'],
  vertical: LayoutSizing['vertical'],
): LayoutSizing => ({ horizontal, vertical });

const grey = { r: 0.5, g: 0.5, b: 0.5, a: 1 };

function base(id: string, parent: string, frame: Box): Loose {
  return {
    id,
    name: id,
    parent,
    frame,
    rotation: 0,
    constraints: { horizontal: 'start', vertical: 'start' },
    opacity: 1,
    visible: true,
    effects: [],
  };
}

export function rect(
  id: string,
  parent: string,
  frame: Box,
  extra: Record<string, unknown> = {},
): Loose {
  return {
    ...base(id, parent, frame),
    type: 'rectangle',
    cornerRadii: [0, 0, 0, 0],
    fill: grey,
    stroke: null,
    ...extra,
  };
}

export function frame(
  id: string,
  parent: string,
  bounds: Box,
  children: string[],
  extra: Record<string, unknown> = {},
): Loose {
  return {
    ...base(id, parent, bounds),
    type: 'frame',
    children,
    fill: null,
    stroke: null,
    ...extra,
  };
}

/** A text for the fake layouter: 10 units a character, lines 20 high. */
export function text(
  id: string,
  parent: string,
  bounds: Box,
  value: string,
  extra: Record<string, unknown> = {},
): Loose {
  return {
    ...base(id, parent, bounds),
    type: 'text',
    runs: [{ text: value, family: 'Inter', size: 20, color: grey }],
    sizing: 'autoWidth',
    align: 'left',
    letterSpacing: 0,
    lineHeight: 1,
    ...extra,
  };
}

export function autoLayout(patch: Partial<AutoLayout> = {}): AutoLayout {
  return {
    direction: 'horizontal',
    gap: 0,
    padding: [0, 0, 0, 0],
    primaryAlign: 'start',
    counterAlign: 'start',
    ...patch,
  };
}

/** The document value of `nodes`, unchecked. */
export function rawDocument(nodes: readonly Loose[]) {
  return {
    schemaVersion: 8,
    id: 'doc',
    pages: [
      {
        id: 'p1',
        name: 'Page 1',
        children: nodes.filter((n) => n.parent === 'p1').map((n) => n.id),
      },
    ],
    nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
  };
}

export function documentOf(nodes: readonly Loose[]): DocumentV8 {
  const result = validateDocument(rawDocument(held(nodes)));
  if (!result.ok) throw new Error(`fixture: ${result.code} ${result.path}`);
  return result.document;
}

/**
 * Lays out `id` of the fixture once and returns every node's frame; a second layout must change
 * nothing.
 */
export function laidOut(nodes: readonly Loose[], id = 'f'): Record<string, Box> {
  const draft = new Draft(documentOf(nodes));
  const text = createFakeTextLayout();
  const target = createEditor({ ids: createCounterIdSource('n'), textLayout: text });
  const env = { tree: draft, measure: measureOf(target) };
  layoutFrame(env, id);
  const first = JSON.stringify(draft.document());
  layoutFrame(env, id);
  if (JSON.stringify(draft.document()) !== first)
    throw new Error('a second pass changed the result');
  return Object.fromEntries(
    Object.values(draft.document().nodes).map((node) => [node.id, node.frame]),
  );
}

function measureOf(target: Editor) {
  return (target as unknown as { layout: Parameters<typeof layoutFrame>[0]['measure'] }).layout;
}

export function editorOf(nodes: readonly Loose[]): Editor {
  return createEditor({
    document: JSON.parse(JSON.stringify(documentOf(nodes))) as unknown,
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
}

export function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

export type LaidNode = NodeV8 & {
  autoLayout?: AutoLayout;
  layoutSizing?: LayoutSizing;
  children?: readonly string[];
};

export const nodeIn = (target: Editor, id: string) =>
  target.query({ type: 'node', id }) as LaidNode;

export const frameIn = (target: Editor, id: string): Box => nodeIn(target, id).frame;
