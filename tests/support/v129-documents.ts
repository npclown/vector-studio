import { readFileSync } from 'node:fs';
import path from 'node:path';
import { validateDocument, type DocumentV8, type NodeV8 } from '@vector-studio/model';
import { expect } from 'vitest';
import type { EditContext, EditResult } from '../../packages/editor-core/src/edit-support.js';
import { applyEdit } from '../../packages/editor-core/src/edits.js';
import { ExtensionRegistry } from '../../packages/editor-core/src/extensions.js';
import { apply } from '../../packages/editor-core/src/geometry.js';
import { starExtension } from '../../packages/editor-core/src/index.js';
import { documentTree, spaceOf } from '../../packages/editor-core/src/tree.js';
import type { DocumentCommand } from '../../packages/editor-core/src/types.js';
import { build } from './v122-nested.js';

// V-129 (docs/plans/viz-v129-editable-booleans-contract.md): documents that hold a boolean, built
// in memory, and commands on them.

/** A document with every fixture of the contract's section 11, as this version writes it. */
export const PAGE_TEXT = readFileSync(
  path.resolve(import.meta.dirname, '../fixtures/v129/page.json'),
  'utf8',
);

type Spec = Parameters<typeof build>[0][string];

export const box = (x: number, y: number, width: number, height: number) => ({
  frame: { x, y, width, height },
});
export const fill = (r: number, more: object = {}) => ({
  paint: { r, g: 0, b: 0, a: 1 },
  visible: true,
  opacity: 1,
  blendMode: 'normal',
  ...more,
});
export const stroke = (width: number, more: object = {}) => ({
  color: { r: 0, g: 0, b: 1, a: 1 },
  width,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
  ...more,
});
export const shadow = (more: object = {}) => ({
  kind: 'dropShadow',
  visible: true,
  color: { r: 0, g: 0, b: 0, a: 1 },
  offsetX: 2,
  offsetY: 3,
  radius: 4,
  ...more,
});
export const PATH = {
  verbs: ['move', 'line', 'cubic', 'close'],
  points: [0, 0, 1, 0, 1, 0.5, 0.5, 1, 0, 1],
  fillRule: 'nonzero',
};
export const pathSpec = (more: object = {}): Spec => ({ type: 'path', path: PATH, ...more });

/** A boolean whose frame the caller gives (S2: the bounds of its children's frames). */
export const bool = (children: Record<string, Spec>, more: object = {}): Spec => ({
  type: 'boolean',
  op: 'subtract',
  children,
  blendMode: 'normal',
  ...more,
});

/** Two overlapping sources with styles of their own, in a frame that fits them. */
export const TWO = (): Record<string, Spec> => ({
  a: {
    ...box(0, 0, 60, 40),
    fills: [fill(1)],
    stroke: stroke(3),
    opacity: 0.5,
    effects: [shadow()],
    blendMode: 'multiply',
  },
  b: { type: 'ellipse', ...box(30, 20, 50, 40), fills: [fill(0.5)] },
});
export const two = (more: object = {}): Spec =>
  bool(TWO(), { ...box(100, 200, 80, 60), fills: [fill(0.25)], ...more });

/** `document` as the model normalizes it, which every document a test makes must allow. */
export function valid(document: DocumentV8): DocumentV8 {
  const result = validateDocument(document);
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
}
export const documentWith = (...pages: Parameters<typeof build>): DocumentV8 =>
  valid(build(...pages));

export const STARS = new ExtensionRegistry([starExtension]);

export function edit(
  document: DocumentV8,
  command: DocumentCommand,
  context: Partial<EditContext> = {},
): EditResult {
  let count = 0;
  return applyEdit(document, command, {
    ids: () => `n${++count}`,
    activePage: 'page-1',
    custom: STARS,
    ...context,
  });
}

/** The document after `command`, which passes and leaves what the model takes. */
export function after(
  document: DocumentV8,
  command: DocumentCommand,
  context: Partial<EditContext> = {},
): DocumentV8 {
  const result = edit(document, command, context);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} at ${result.path}`);
  expect(valid(result.document)).toEqual(result.document);
  return result.document;
}

export function failure(result: EditResult): readonly [string, string | undefined] {
  if (result.ok) throw new Error('the command passed');
  return [result.code, result.path];
}

export function node<T extends NodeV8['type']>(
  document: DocumentV8,
  id: string,
  type: T,
): Extract<NodeV8, { type: T }> {
  const found = document.nodes[id];
  if (found?.type !== type) throw new Error(`${id} is ${found?.type}`);
  return found as Extract<NodeV8, { type: T }>;
}

/** The page position of three corners of a node's frame. */
export function corners(document: DocumentV8, id: string): readonly number[] {
  const { matrix } = spaceOf(documentTree(document), document.nodes[id]!.parent);
  const { frame, rotation } = document.nodes[id]!;
  const [cx, cy] = [frame.x + frame.width / 2, frame.y + frame.height / 2];
  return [
    [-1, -1],
    [1, -1],
    [-1, 1],
  ].flatMap(([sx, sy]) => {
    const [dx, dy] = [(sx! * frame.width) / 2, (sy! * frame.height) / 2];
    const x = cx + dx * Math.cos(rotation) - dy * Math.sin(rotation);
    const y = cy + dx * Math.sin(rotation) + dy * Math.cos(rotation);
    const p = apply(matrix, x, y);
    return [p.x, p.y];
  });
}

export function close(actual: readonly number[], expected: readonly number[], within = 1e-9) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, i) => {
    expect(Math.abs(value - expected[i]!)).toBeLessThanOrEqual(within);
  });
}

/** `document` with each boolean retyped as a group, whose structure it shares. */
export function grouped(document: DocumentV8): DocumentV8 {
  const nodes = Object.entries(document.nodes).map(([id, value]) => {
    if (value.type !== 'boolean') return [id, value];
    const { op, fills, stroke: _stroke, moreStrokes, blendMode, ...rest } = value;
    void [op, fills, _stroke, moreStrokes, blendMode];
    return [id, { ...rest, type: 'group', blendMode: 'passThrough' }];
  });
  return valid({ ...document, nodes: Object.fromEntries(nodes) as DocumentV8['nodes'] });
}

/** `document` with each outermost boolean replaced by a path of its box and style. */
export function flattened(document: DocumentV8): DocumentV8 {
  const nodes: Record<string, unknown> = {};
  const gone = new Set<string>();
  const drop = (ids: readonly string[]) => {
    for (const id of ids) {
      gone.add(id);
      const inner = document.nodes[id]!;
      if ('children' in inner) drop(inner.children);
    }
  };
  for (const value of Object.values(document.nodes)) {
    if (value.type === 'boolean') drop(value.children);
  }
  for (const [id, value] of Object.entries(document.nodes)) {
    if (gone.has(id)) continue;
    if (value.type !== 'boolean') nodes[id] = value;
    else {
      const { op, children, ...rest } = value;
      void [op, children];
      nodes[id] = { ...rest, type: 'path', path: PATH };
    }
  }
  return valid({ ...document, nodes } as DocumentV8);
}
