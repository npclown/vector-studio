import type { RenderNodeSnapshot } from '@vector-studio/contracts';
import {
  parseDocument,
  type BooleanNode,
  type DocumentV8,
  type NodeV8,
  type PathNodeV8,
} from '@vector-studio/model';
import { expect } from 'vitest';
import { contoursPath } from '../../packages/editor-core/src/boolean-command.js';
import {
  BooleanResults,
  type BooleanOutcome,
} from '../../packages/editor-core/src/boolean-result.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import { createEditor, starExtension, type Editor } from '../../packages/editor-core/src/index.js';
import { projectPage } from '../../packages/editor-core/src/projector.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { RecordingRenderer } from './p5-recording-renderer.js';
import { PAGE_TEXT, STARS } from './v129-documents.js';

// V-129 (docs/plans/viz-v129-editable-booleans-contract.md, section 11): oracle (2), the equal path
// of a boolean, and oracle (3), a fresh reading of an editor's document.

const read = parseDocument(PAGE_TEXT);
if (!read.ok) throw new Error(`${read.code} at ${read.path}`);
export const PAGE: DocumentV8 = read.document;

/** An editor on `document` with what the studio turns on. */
export function editorOn(document: DocumentV8): Editor {
  let count = 0;
  return createEditor({
    document,
    ids: () => `n${(count += 1)}`,
    extensions: [starExtension],
    projectEffects: 'v1',
    projectBlend: true,
    projectImages: true,
  });
}

export const custom = (node: Parameters<typeof STARS.geometry>[0]) => STARS.geometry(node);
export const newResults = () => new BooleanResults(STARS);

type Lookup = (id: string) => NodeV8 | undefined;

export function outcomeIn(document: DocumentV8, id: string): BooleanOutcome {
  return newResults().result(document.nodes[id] as BooleanNode, (key) => document.nodes[key]);
}

/** The path with a boolean's frame and style and its result's outline, or null without one. */
export function equalPathOf(node: BooleanNode, lookup: Lookup): PathNodeV8 | null {
  const outcome = newResults().result(node, lookup);
  if (outcome.state !== 'ok') return null;
  const { verbs, points } = contoursPath(outcome.contours);
  const { width, height } = node.frame;
  const { op, children, ...shared } = node;
  void [op, children];
  const unit = points.map((value, lane) => value / (lane % 2 === 0 ? width : height));
  return { ...shared, type: 'path', path: { verbs, points: unit, fillRule: 'nonzero' } };
}

/**
 * `document` with each outermost boolean replaced by its equal path, and left out without one. Not
 * validated: an equal path of a gesture's state can pass its box.
 */
export function equalOf(document: DocumentV8): DocumentV8 {
  const nodes: Record<string, NodeV8> = {};
  const gone = new Set<string>();
  const copy = (ids: readonly string[]): string[] =>
    ids.filter((id) => {
      const node = document.nodes[id]!;
      if (node.type === 'boolean') {
        const path = equalPathOf(node, (key) => document.nodes[key]);
        if (path === null) {
          gone.add(id);
          return false;
        }
        nodes[id] = path;
      } else if ('children' in node) {
        nodes[id] = { ...node, children: copy(node.children) };
      } else nodes[id] = node;
      return true;
    });
  const pages = document.pages.map((page) => ({ ...page, children: copy(page.children) }));
  return { ...document, pages, nodes };
}

/** Asserts that two values are equal, their numbers within `within`. */
export function near(actual: unknown, expected: unknown, within: number, at = ''): void {
  if (typeof actual === 'number' && typeof expected === 'number') {
    if (Math.abs(actual - expected) <= within) return;
  } else if (ArrayBuffer.isView(actual) && ArrayBuffer.isView(expected)) {
    near([...(actual as Float64Array)], [...(expected as Float64Array)], within, at);
    return;
  } else if (
    typeof actual === 'object' &&
    typeof expected === 'object' &&
    actual !== null &&
    expected !== null
  ) {
    expect(Object.keys(actual), at).toEqual(Object.keys(expected));
    for (const key of Object.keys(actual)) {
      const [a, e] = [actual, expected] as Record<string, unknown>[];
      near(a![key], e![key], within, `${at}/${key}`);
    }
    return;
  }
  expect(actual, at).toBe(expected);
}

/** What `document` draws on `page`, read with caches of its own. */
export const drawn = (document: DocumentV8, page = 'page-1') =>
  projectPage(
    document,
    page,
    custom,
    new Set(),
    undefined,
    new ExpansionCache(),
    undefined,
    undefined,
    'v1',
    true,
    true,
    newResults(),
  );

/** A renderer attached to `editor`, and the scene that it was sent; `more` adds ports to it. */
export function drawing(
  editor: Editor,
  more: ConstructorParameters<typeof RecordingRenderer>[1] = {},
) {
  const renderer = new RecordingRenderer('supported', {
    paints: 'image',
    dashes: 'supported',
    groupOpacity: 'supported',
    blend: 'v0',
    effects: 'v1',
    ...more,
  });
  editor.attachRenderer(renderer);
  const nodes = new Map<string, RenderNodeSnapshot>();
  let rootOrder: readonly string[] = [];
  let read = 0;
  return {
    renderer,
    scene() {
      for (; read < renderer.calls.length; read += 1) {
        const call = renderer.calls[read]!;
        if (call.method === 'setCamera') continue;
        expect(call.result.status, JSON.stringify(call.result)).toBe('applied');
        if (call.method === 'replaceSnapshot') {
          nodes.clear();
          for (const node of call.input.nodes) nodes.set(node.id, node);
          rootOrder = call.input.rootOrder;
          continue;
        }
        const { removed, inserted, updated, orders } = call.input;
        for (const id of removed) nodes.delete(id);
        for (const node of [...inserted, ...updated]) nodes.set(node.id, node);
        rootOrder = orders.find((order) => order.parentId === null)?.children ?? rootOrder;
      }
      return { nodes, rootOrder };
    },
  };
}

/** Oracle (3): the results, the snapshots and the bounds are those of a new editor. */
export function expectFresh(editor: Editor, held: ReturnType<typeof drawing>, at: string): void {
  const { document } = editor.getSnapshot();
  const page = editor.query({ type: 'activePage' });
  const fresh = drawn(document, page);
  const scene = held.scene();
  expect([...scene.nodes.keys()].sort(), at).toEqual([...fresh.nodes.keys()].sort());
  expect(scene.rootOrder, at).toEqual(fresh.rootOrder);
  for (const [id, node] of fresh.nodes) expect(scene.nodes.get(id), `${at}: ${id}`).toEqual(node);
  const { booleans, expansions } = internalsOf(editor);
  const results = newResults();
  for (const node of Object.values(document.nodes)) {
    if (node.type !== 'boolean') continue;
    const lookup: Lookup = (id) => document.nodes[id];
    const label = `${at}: ${node.id}`;
    expect(booleans.result(node, lookup), label).toEqual(results.result(node, lookup));
    expect(boundsOf(document, [node.id], booleans), label).toEqual(
      boundsOf(document, [node.id], results),
    );
    expect(visualBounds(document, node, expansions, booleans), label).toEqual(
      visualBounds(document, node, new ExpansionCache(), results),
    );
  }
}
