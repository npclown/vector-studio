import type { DocumentV8, NodeV8, SectionNode } from '@vector-studio/model';
import { validateDocument } from '@vector-studio/model';
import { expect } from 'vitest';
import { BooleanResults } from '../../packages/editor-core/src/boolean-result.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import {
  createEditor,
  starExtension,
  type Editor,
  type EditorOptions,
} from '../../packages/editor-core/src/index.js';
import { projectPage, sectionBoxId } from '../../packages/editor-core/src/projector.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { STARS, box, fill, stroke } from './v129-documents.js';
import { documentWith, frame, rect, type Spec } from './v153-colours.js';

// V-174 (docs/plans/viz-v174-sections-contract.md): documents with sections, and the oracle of
// V174-D1, the tree in which each section is a group around a stand-in frame and its children.

export const section = (children: Record<string, Spec>, more: object = {}): Spec => ({
  type: 'section',
  ...box(0, 0, 100, 100),
  children,
  ...more,
});

/**
 * The fixture of V174-A04, away from the page's origin. In page space: `outer` 300..700 by
 * 200..500, `card` 320..440 by 220..320 with `inside` 330..370 by 230..270, `dot` 680..740 by
 * 300..360 across the edge of `outer`, `inner` 500..650 by 350..470 with `leaf` 510..560 by
 * 360..410, and on the page `free` 0..50 by 0..50.
 */
export const PLACES = (more: Readonly<Record<string, object>> = {}): Record<string, Spec> => ({
  free: rect(undefined, { ...box(0, 0, 50, 50), ...more.free }),
  outer: section(
    {
      card: frame(
        { inside: rect(undefined, { ...box(10, 10, 40, 40), ...more.inside }) },
        { ...box(20, 20, 120, 100), fills: [fill(1)], ...more.card },
      ),
      dot: { type: 'ellipse', ...box(380, 100, 60, 60), fills: [fill(0.5)], ...more.dot },
      inner: section(
        { leaf: frame({}, { ...box(10, 10, 50, 50), fills: [fill(0.2)], ...more.leaf }) },
        { ...box(200, 150, 150, 120), fills: [fill(0.7)], ...more.inner },
      ),
    },
    { ...box(300, 200, 400, 300), fills: [fill(0.9)], stroke: stroke(4), ...more.outer },
  ),
});
export const placesDocument = (more?: Readonly<Record<string, object>>): DocumentV8 =>
  documentWith(PLACES(more));

/** V174-D1's tree. Never parsed: a group's frame need not fit its children there. */
export function oracle(document: DocumentV8): DocumentV8 {
  const nodes: Record<string, NodeV8> = {};
  for (const [id, node] of Object.entries(document.nodes)) {
    if (node.type !== 'section') {
      nodes[id] = node;
      continue;
    }
    const { fills, stroke: line, moreStrokes, bindings, children, ...rest } = node;
    void bindings;
    const box = sectionBoxId(id);
    nodes[id] = { ...rest, type: 'group', children: [box, ...children] };
    nodes[box] = {
      ...{ id: box, name: '', parent: id, type: 'frame', children: [], rotation: 0, opacity: 1 },
      ...{ frame: { x: 0, y: 0, width: node.frame.width, height: node.frame.height } },
      ...{ constraints: node.constraints, visible: true, fills, stroke: line },
      ...(moreStrokes === undefined ? {} : { moreStrokes }),
      ...{ effects: [], blendMode: 'passThrough' },
    } as unknown as NodeV8;
  }
  return { ...document, nodes };
}

export const sectionsOf = (document: DocumentV8): SectionNode[] =>
  Object.values(document.nodes).filter((node): node is SectionNode => node.type === 'section');

export const customOf = (node: Parameters<typeof STARS.geometry>[0]) => STARS.geometry(node);
const layouts = new TextLayoutCache(createFakeTextLayout());
export const layoutOf = (node: Parameters<typeof layouts.layout>[0]) => layouts.layout(node);

/** The whole projection of a page, from nothing, with everything that a studio draws. */
export function projected(document: DocumentV8, page = document.pages[0]!.id) {
  const { nodes, rootOrder } = projectPage(
    ...([document, page, customOf, new Set<string>(), undefined, expansionsOf()] as const),
    ...([undefined, layoutOf, 'v1', true, true, new BooleanResults(STARS)] as const),
  );
  return { rootOrder, nodes: [...nodes] };
}
export const expansionsOf = () =>
  new ExpansionCache((node) => STARS.check(node), { layout: layoutOf, generation: () => 0 });

/** An editor on `document` with what the studio turns on, texts included. */
export function studioEditor(document: DocumentV8, more: Partial<EditorOptions> = {}): Editor {
  let count = 0;
  return createEditor({
    ...{ document, ids: () => `n${(count += 1)}`, extensions: [starExtension] },
    ...{ projectEffects: 'v1', projectBlend: true, projectImages: true },
    textLayout: createFakeTextLayout(),
    ...more,
  });
}

/** As `studioEditor`, set up for pointer input at one page unit to a pixel, without snapping. */
export function toolEditor(document: DocumentV8, more: Partial<EditorOptions> = {}): Editor {
  const editor = studioEditor(document, { adoptIntoFrames: true, returnToSelect: true, ...more });
  for (const command of [
    { type: 'setViewportSize', width: 1200, height: 800 },
    { type: 'setSnapping', enabled: false },
  ] as const) {
    expect(editor.execute(command).ok).toBe(true);
  }
  return editor;
}

/** V174-A03: the projection of every page is the oracle's, snapshot for snapshot and in order. */
export function expectOracle(document: DocumentV8, at = ''): void {
  const tree = oracle(document);
  for (const { id } of document.pages) {
    expect(projected(document, id), `${at} page ${id}`).toEqual(projected(tree, id));
  }
}

/** The refusal of a document as `[code, path]`, or null for a valid one. */
export function refusal(document: unknown): readonly [string, string | undefined] | null {
  const result = validateDocument(document);
  return result.ok ? null : [result.code, result.path];
}

/**
 * `document` with runs of the children of each page taken into sections of random boxes, up to
 * three deep; the layers move with them.
 */
export function intoSections(document: DocumentV8, next: () => number): DocumentV8 {
  const nodes: Record<string, NodeV8> = { ...document.nodes };
  let made = 0;
  const whole = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  const paints = () => Array.from({ length: whole(0, 2) }, () => fill(next(), { opacity: next() }));
  const wrap = (children: readonly string[], parent: string, depth: number): string[] => {
    const out: string[] = [];
    for (let at = 0; at < children.length;) {
      if (depth === 3 || next() < 0.4) {
        out.push(children[at]!);
        nodes[children[at]!] = { ...nodes[children[at]!]!, parent };
        at += 1;
        continue;
      }
      const id = `section-${(made += 1)}`;
      const count = whole(0, 4);
      const held = wrap(children.slice(at, at + count), id, depth + 1);
      const lines = Array.from({ length: whole(0, 2) }, () => stroke(whole(1, 6)));
      const [first = null, ...more] = lines;
      nodes[id] = {
        ...{ id, name: id, parent, type: 'section', rotation: 0, opacity: 1, children: held },
        ...box(whole(-100, 100), whole(-100, 100), whole(1, 400), whole(1, 400)),
        ...{ constraints: { horizontal: 'start', vertical: 'start' }, visible: next() > 0.1 },
        ...{ fills: paints(), stroke: first, ...(more.length > 0 ? { moreStrokes: more } : {}) },
        ...{ blendMode: 'passThrough', effects: [], ...(next() < 0.1 ? { locked: true } : {}) },
      } as unknown as NodeV8;
      out.push(id);
      at += count;
    }
    return out;
  };
  const pages = document.pages.map((page) => ({
    ...page,
    children: wrap(page.children, page.id, 0),
  }));
  const result = validateDocument({ ...document, pages, nodes });
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
}
