import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  validateShapeRecipe,
  type DocumentV8,
  type Frame,
  type NodeV8,
  type PathNodeV8,
  type ShapeRecipe,
} from '@vector-studio/model';
import { expect } from 'vitest';
import { ExpansionCache, type Expansion } from '../../packages/editor-core/src/expansion.js';
import { inStep, shapePath } from '../../packages/editor-core/src/shape-recipe.js';
import { instance, symbol } from './v122-nested.js';
import { bool, box, documentWith, fill, shadow, stroke } from './v129-documents.js';

// V-131 (docs/plans/viz-v131-editable-polygons-arcs-contract.md, section 10): the fixture shapes,
// the page that holds them, and oracles (1) and (3).

const fixture = (name: string) =>
  readFileSync(path.resolve(import.meta.dirname, '../fixtures/v131', name), 'utf8');

/** The recipes of section 10 by name. */
export const SHAPES: Readonly<Record<string, ShapeRecipe>> = Object.fromEntries(
  Object.entries(JSON.parse(fixture('shapes.json')) as Record<string, unknown>).map(
    ([name, value]) => {
      const read = validateShapeRecipe(value);
      if (!read.ok) throw new Error(`${name}: ${read.path}`);
      return [name, read.value];
    },
  ),
);

/** The committed text of `pageDocument()`. */
export const PAGE_TEXT = fixture('page.json');

export const arc = (start: number, sweep: number, ratio = 0, flips: object = {}): ShapeRecipe => ({
  kind: 'arc',
  start,
  sweep,
  ratio,
  ...flips,
});
export const polygon = (sides: number, flips: object = {}): ShapeRecipe => ({
  kind: 'polygon',
  sides,
  ...flips,
});

/** A recipe of any kind; every other one of whole degrees. */
export function randomRecipe(next: () => number): ShapeRecipe {
  const flips = {
    ...(next() < 0.3 ? { flipX: true } : {}),
    ...(next() < 0.3 ? { flipY: true } : {}),
  };
  if (next() < 0.2) return polygon(3 + Math.floor(next() * 58), flips);
  const whole = next() < 0.5;
  const degrees = (value: number) => (whole ? Math.floor(value) : value);
  const pick = next();
  return arc(
    degrees(next() * 360),
    pick < 0.2 ? 360 : pick < 0.3 ? 90 : Math.max(degrees(next() * 360), whole ? 1 : 1e-6),
    next() < 0.4 ? 0 : next() * 0.999,
    flips,
  );
}

type Spec = Parameters<typeof documentWith>[0][string];

/** A recipe path in step with the frame in `more`, green unless `more` says otherwise. */
export const shaped = (shape: ShapeRecipe, more: object = {}): Spec => ({
  type: 'path',
  path: shapePath(shape, (more as { frame?: Frame }).frame),
  shape,
  fills: [fill(0.5)],
  ...more,
});

const TURN = Math.PI / 6;
const gradient = {
  kind: 'linear',
  transform: [0.8, 0.1, 0, 1, 0.1, 0.3],
  stops: [
    { offset: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
    { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
  ],
  spread: 'pad',
};
/** A gradient, a dashed outside stroke, a second stroke and a shadow. */
export const STYLED = {
  fills: [{ ...fill(1), paint: gradient }],
  stroke: stroke(4, { align: 'outside', dash: { pattern: [6, 3], phase: 1 } }),
  moreStrokes: [stroke(1)],
  effects: [shadow()],
};

/** The bounds of a 40 by 24 box turned by 30 degrees, at the origin. */
const TURNED = box(0.6699872981077812, 8.392304845413264, 40, 24);

/** Every fixture of section 10 on one page; each shape's nodes are named after it. */
export function pageDocument(): DocumentV8 {
  const page: Record<string, Spec> = {};
  Object.entries(SHAPES).forEach(([name, shape], row) => {
    const y = 120 * row;
    page[`${name}-square`] = shaped(shape, box(0, y, 60, 60));
    page[`${name}-wide`] = shaped(shape, box(100, y, 90, 30));
    page[`${name}-turned`] = shaped(shape, { ...box(230, y, 80, 50), rotation: TURN });
    page[`${name}-boolean`] = bool(
      {
        [`${name}-source`]: shaped(shape, box(0, 0, 60, 60)),
        [`${name}-other`]: box(30, 30, 60, 60),
      },
      { ...box(350, y, 90, 90), op: 'union', fills: [fill(1)] },
    );
  });
  page['styled-polygon'] = shaped(polygon(5), { ...box(500, 0, 80, 60), ...STYLED });
  page['styled-arc'] = shaped(arc(30, 200, 0.4), { ...box(500, 120, 80, 60), ...STYLED });
  page.card = symbol(
    {
      'card-polygon': shaped(polygon(6), {
        ...TURNED,
        rotation: TURN,
        constraints: { horizontal: 'scale', vertical: 'scale' },
      }),
      'card-arc': shaped(arc(300, 120, 0.3), {
        ...box(60, 10, 30, 20),
        constraints: { horizontal: 'scale', vertical: 'scale' },
      }),
    },
    box(500, 240, 100, 50),
  );
  page.same = instance('card', box(650, 240, 100, 50));
  page.resized = instance('card', box(650, 320, 150, 75));
  page.stretched = instance('card', box(650, 440, 150, 50));
  page.flipped = instance('card', { ...box(650, 520, 100, 50), flipX: true });
  // V131-O3: the path of a triangle beside the recipe of a square.
  page['out-of-step'] = {
    ...shaped(polygon(4), box(500, 600, 60, 60)),
    path: shapePath(polygon(3)),
  };
  return documentWith(page);
}

export function pathNode(document: DocumentV8, id: string): PathNodeV8 {
  const node = document.nodes[id];
  if (node?.type !== 'path') throw new Error(`${id} is ${node?.type}`);
  return node;
}

/** Oracle (1): the node without `shape`. */
export function twinNode(node: NodeV8): NodeV8 {
  if (node.type !== 'path') return node;
  const { shape: _shape, ...twin } = node;
  void _shape;
  return twin;
}
export const twinOf = (document: DocumentV8): DocumentV8 => ({
  ...document,
  nodes: Object.fromEntries(
    Object.entries(document.nodes).map(([id, node]) => [id, twinNode(node)]),
  ),
});

/** The nodes of an expansion and of the ones nested in it. */
export function* copies(expansion: Expansion): Generator<NodeV8> {
  yield* expansion.nodes.values();
  for (const nested of expansion.nested.values()) yield* copies(nested);
}

/** Oracle (3): asserts S3 on the document and its expansions; the number of recipe paths seen. */
export function expectInStep(document: DocumentV8, at = ''): number {
  let seen = 0;
  const check = (node: NodeV8, where: string) => {
    if (node.type !== 'path' || node.shape === undefined) return;
    seen += 1;
    if (!inStep(node.path, node.shape, node.frame))
      expect.fail(`${at}: ${where} ${node.id} is out of step`);
  };
  const cache = new ExpansionCache();
  for (const node of Object.values(document.nodes)) {
    check(node, 'node');
    if (node.type !== 'instance') continue;
    const result = cache.expand(document, node.id);
    if (result?.ok === true) for (const copy of copies(result.expansion)) check(copy, node.id);
  }
  return seen;
}
