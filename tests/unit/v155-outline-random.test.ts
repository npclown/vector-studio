import type { DocumentV8, InstanceNodeV8, NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { expandInstance, type Expansion } from '../../packages/editor-core/src/expansion.js';
import { multiply, type Matrix } from '../../packages/editor-core/src/geometry.js';
import type { ExportScene, OutlineItem } from '../../packages/editor-core/src/index.js';
import {
  clampedRadii,
  expandedId,
  fillLeafId,
  rectangleOutline,
} from '../../packages/editor-core/src/projector.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { itemsOf, outlineEditor, randomDocument } from '../support/v155-random-documents.js';

// V-155 contract (docs/plans/viz-v155-outline-view-pixel-grid-contract.md), V155-A03: over random
// documents the outline scene holds the same shapes, texts and boxes as the export scene, which
// other code builds.

const SEED = 1550;
const CASES = 400;
const PARTS = 4;

type Radii = readonly [number, number, number, number];
/** A layer that shows, by its scene ID, with the radii of its box where it has one. */
type Shown = Readonly<{ id: string; node: NodeV8; box?: Radii }>;

const SQUARE: Radii = [0, 0, 0, 0];

/** The corner radii of a component as `instance` shows them. */
function mirrored([tl, tr, br, bl]: Radii, { flipX, flipY }: InstanceNodeV8): Radii {
  const sides: Radii = flipX === true ? [tr, tl, bl, br] : [tl, tr, br, bl];
  return flipY === true ? [sides[3], sides[2], sides[1], sides[0]] : sides;
}

/** The layers that show, in pre-order: every one of them and above them is visible (S2). */
function shownLayers(document: DocumentV8): Shown[] {
  const out: Shown[] = [];
  const copy = (id: string, node: InstanceNodeV8, content: Expansion) => {
    const source = document.nodes[node.symbol] as Extract<NodeV8, { type: 'symbol' }>;
    out.push({ id, node, box: mirrored(source.cornerRadii ?? SQUARE, node) });
    walk(
      content.children,
      (inner) => content.nodes.get(inner)!,
      (inner) => expandedId(id, inner),
      (inner) => content.nested.get(inner.id)!,
    );
  };
  function walk(
    ids: readonly string[],
    at: (id: string) => NodeV8,
    name: (id: string) => string,
    content: (node: InstanceNodeV8) => Expansion | null,
  ) {
    for (const id of ids) {
      const node = at(id);
      if (!node.visible) continue;
      if (node.type === 'instance') {
        const inner = content(node);
        if (inner !== null) copy(name(id), node, inner);
        continue;
      }
      const boxed = node.type === 'frame' || node.type === 'symbol' || node.type === 'symbolSet';
      const radii = node.type === 'symbolSet' || !boxed ? SQUARE : (node.cornerRadii ?? SQUARE);
      out.push({ id: name(id), node, ...(boxed ? { box: radii } : {}) });
      if ('children' in node && node.type !== 'boolean') walk(node.children, at, name, content);
    }
  }
  const layouts = new TextLayoutCache(createFakeTextLayout());
  walk(
    document.pages[0]!.children,
    (id) => document.nodes[id]!,
    (id) => id,
    (node) => {
      const result = expandInstance(document, node.id, undefined, (text) => layouts.layout(text));
      return result?.ok === true ? result.expansion : null;
    },
  );
  return out;
}

/** The page transform of every node of the export scene: the product from the root down. */
function pageTransforms(scene: ExportScene): Map<string, Matrix> {
  const out = new Map<string, Matrix>();
  const visit = (id: string, above: Matrix | null) => {
    const node = scene.nodes.get(id);
    if (node === undefined) return;
    const at = above === null ? node.transform : multiply(above, node.transform);
    out.set(id, at);
    if (node.kind === 'container') for (const child of node.children) visit(child, at);
  };
  for (const id of scene.rootOrder) visit(id, null);
  return out;
}

const near = (actual: Matrix, expected: Matrix) =>
  actual.every((value, at) => Math.abs(value - expected[at]!) <= 1e-9 * (1 + Math.abs(value)));

/** What the cases held, so that a generator that makes nothing of a kind fails the test. */
type Seen = Record<string, number>;

function check(document: DocumentV8, seen: Seen): void {
  const note = (what: string) => (seen[what] = (seen[what] ?? 0) + 1);
  const editor = outlineEditor(document);
  const stored = editor.query({ type: 'document' });
  const items = itemsOf(editor);
  const scene = editor.query({ type: 'exportScene' });
  const byId = new Map<string, OutlineItem>(items.map((item) => [item.id, item]));
  expect(byId.size, 'no ID twice').toBe(items.length);
  const layers = shownLayers(stored);
  // No item names a layer that does not show, and the items are in paint order.
  const order = layers.map(({ id }) => id);
  expect(items.map(({ id }) => id)).toEqual(order.filter((id) => byId.has(id)));
  if (scene === null) {
    note('null scene');
    expect(items).toEqual([]);
    return;
  }
  const transforms = pageTransforms(scene);
  const matches = (item: OutlineItem, at: string) => {
    if (!near(item.transform, transforms.get(at)!)) {
      expect(item.transform, `transform of ${item.id}`).toEqual(transforms.get(at));
    }
  };
  // S3 from the other side: every fill path of a layer that shows is one compared below.
  const compared = new Set<string>();
  for (const { id, node, box } of layers) {
    const item = byId.get(id);
    const inside = id === node.id ? '' : 'copied ';
    if (box !== undefined) {
      const { width, height } = node.frame;
      if (width === 0 && height === 0) {
        note('flat box');
        expect(item, `flat box ${id}`).toBeUndefined();
        continue;
      }
      expect(item, `box ${id}`).toMatchObject({
        kind: 'path',
        geometry: rectangleOutline(width, height, clampedRadii([...box], width, height)),
      });
      matches(item!, id);
      note(`${inside}${node.type}`);
      if (node.type === 'instance' && (node.flipX === true || node.flipY === true)) note('flipped');
      if (box.some((radius) => radius > 0)) note('rounded');
    } else if (node.type === 'text') {
      const drawn = scene.nodes.get(id);
      if (drawn?.kind !== 'text') throw new Error(`text ${id} is ${drawn?.kind}`);
      expect(item, `text ${id}`).toMatchObject({ kind: 'text', lang: drawn.lang });
      expect((item as typeof drawn).runs, `runs of ${id}`).toEqual(drawn.runs);
      matches(item!, id);
      note(`${inside}text`);
    } else if (node.type === 'line') {
      expect(item, `line ${id}`).toMatchObject({ geometry: { verbs: ['move', 'line'] } });
      matches(item!, id);
      note(`${inside}line`);
    } else if (node.type === 'group' || node.type === 'maskGroup') {
      expect(item, `group ${id}`).toBeUndefined();
      note(node.type);
    } else {
      const paths = [id, ...Array.from({ length: 16 }, (_, at) => fillLeafId(id, at))];
      for (const path of paths) {
        const drawn = scene.nodes.get(path);
        compared.add(path);
        if (drawn?.kind !== 'path' || drawn.fill === null) continue;
        if (drawn.geometry.verbs.every((verb) => verb === 'move' || verb === 'close')) {
          note('flat path');
          expect(item, `flat ${id}`).toBeUndefined();
          continue;
        }
        expect(item?.kind === 'path' && item.geometry, `shape ${id}`).toEqual(drawn.geometry);
        matches(item!, path);
        note(`${inside}${node.type}`);
      }
    }
  }
  const shapes = new Map(layers.map(({ id, node }) => [id, node.type]));
  for (const [id, drawn] of scene.nodes) {
    if (drawn.kind !== 'path' || drawn.fill === null || compared.has(id)) continue;
    // Backgrounds, spread shadows and the filled heads of lines are no fill paths.
    const parts = id.split('\u0000');
    const role = parts.length > 1 && !parts.at(-1)!.startsWith('@') ? parts.pop()! : null;
    if (role !== null && !role.startsWith('fill')) continue;
    const owner = parts.join('\u0000');
    if (shapes.get(owner) === 'line') continue;
    // The one fill path of a layer that does not show: a hidden mask source, which still clips.
    expect(shapes.get(owner), `fill path ${id}`).toBeUndefined();
    const layer = document.nodes[parts.at(-1)!.replace('@', '')]!;
    expect(layer.visible, `fill path ${id}`).toBe(false);
    expect(document.nodes[layer.parent]?.type).toBe('maskGroup');
  }
}

describe('V155-A03 random documents', () => {
  const seen: Seen = {};
  for (let part = 0; part < PARTS; part += 1) {
    it(`the outlines are the shapes of the export scene, part ${part + 1}`, () => {
      for (let at = part; at < CASES; at += PARTS) {
        const document = randomDocument(mulberry32(SEED + at));
        try {
          check(document, seen);
        } catch (error) {
          throw new Error(`case ${SEED + at}: ${(error as Error).message}`, { cause: error });
        }
      }
    }, 60_000);
  }

  it('the cases held every kind of layer', () => {
    const kinds = ['rectangle', 'ellipse', 'path', 'custom', 'boolean', 'line', 'text', 'instance'];
    const wanted = [
      ...kinds.flatMap((kind) => [kind, `copied ${kind}`]),
      ...['frame', 'copied frame', 'symbol', 'symbolSet', 'group', 'maskGroup'],
      ...['null scene', 'flat box', 'flat path', 'flipped', 'rounded'],
    ];
    expect(wanted.filter((kind) => !((seen[kind] ?? 0) >= 5))).toEqual([]);
  });
});
