import type { BooleanNode, DocumentV8 } from '@vector-studio/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contentBox } from '../../packages/editor-core/src/content-box.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { buildExportScene, exportSceneToSvg } from '../../packages/editor-core/src/export.js';
import { rotatedBounds } from '../../packages/editor-core/src/geometry.js';
import { boundsOf, hitsAt, paintHitAt } from '../../packages/editor-core/src/hit-test.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { nodeOf, ok } from '../support/v122-nested.js';
import { after, valid } from '../support/v129-documents.js';
import { custom, drawn, editorOn, newResults } from '../support/v129-oracle.js';
import {
  copies,
  pageDocument,
  pathNode,
  polygon,
  SHAPES,
  twinNode,
  twinOf,
} from '../support/v131-shapes.js';
import { shapePath } from '../../packages/editor-core/src/shape-recipe.js';

// V-131 unit U1 (docs/plans/viz-v131-editable-polygons-arcs-contract.md), criteria V131-A08 (R1,
// R2: a recipe path and its plain twin) and A09 (O3: a path out of step with its recipe).

const PAGE = pageDocument();
const TWIN = twinOf(PAGE);
const ROOTS = PAGE.pages[0]!.children;
const lookup = (document: DocumentV8) => (id: string) => document.nodes[id];

const sceneOf = (document: DocumentV8, ids?: readonly string[]) => {
  const expansions = new ExpansionCache();
  const source = { document, pageId: 'page-1', custom, expansions, layout: undefined };
  const scene = buildExportScene(source, ids);
  if (scene === null) throw new Error(`nothing to export of ${ids?.join()}`);
  return scene;
};

afterEach(() => vi.unstubAllGlobals());

describe('V131-A08 a recipe path reads as its plain twin (R1)', () => {
  it('has a twin with the same paths and no recipe', () => {
    expect(valid(TWIN)).toEqual(TWIN);
    const shaped = Object.values(PAGE.nodes).filter((n) => n.type === 'path' && n.shape);
    expect(shaped).toHaveLength(4 * Object.keys(SHAPES).length + 5);
    expect(JSON.stringify(TWIN)).not.toContain('"shape"');
  });

  it('in the scene, on the page and in instances', () => {
    expect(drawn(PAGE)).toEqual(drawn(TWIN));
  });

  it('in the hits of a grid of 64 by 64 points over each layer', () => {
    const only = (document: DocumentV8, id: string): DocumentV8 => ({
      ...document,
      pages: [{ ...document.pages[0]!, children: [id] }],
    });
    for (const id of ROOTS) {
      const [document, twin] = [only(PAGE, id), only(TWIN, id)];
      const [cache, twinCache] = [new ExpansionCache(), new ExpansionCache()];
      const [results, twinResults] = [newResults(), newResults()];
      const area = rotatedBounds(PAGE.nodes[id]!);
      const hits: string[] = [];
      const twinHits: string[] = [];
      for (let i = 0; i < 64; i += 1) {
        for (let j = 0; j < 64; j += 1) {
          const x = area.x - 6 + ((i + 0.5) / 64) * (area.width + 12);
          const y = area.y - 6 + ((j + 0.5) / 64) * (area.height + 12);
          const at = { x, y };
          hits.push(hitsAt(document, 'page-1', at, 1, custom, cache, results).join());
          twinHits.push(hitsAt(twin, 'page-1', at, 1, custom, twinCache, twinResults).join());
        }
      }
      expect(hits, id).toEqual(twinHits);
      // A thin slice or a hairline band lies between most of the points.
      expect(hits.filter((ids) => ids !== '').length, id).toBeGreaterThan(
        id.startsWith('thin') ? 0 : 200,
      );
      const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
      const found = paintHitAt(document, 'page-1', middle, 1, custom, cache, undefined, results);
      const twinFound = paintHitAt(
        ...([twin, 'page-1', middle, 1, custom, twinCache, undefined, twinResults] as const),
      );
      expect(found && { ...found, node: twinNode(found.node) }).toEqual(twinFound);
    }
  }, 30_000);

  it('in the bounds with strokes and effects', () => {
    const [cache, twinCache] = [new ExpansionCache(), new ExpansionCache()];
    for (const node of Object.values(PAGE.nodes)) {
      expect(visualBounds(PAGE, node, cache, newResults()), node.id).toEqual(
        visualBounds(TWIN, TWIN.nodes[node.id]!, twinCache, newResults()),
      );
    }
  });

  it('as the source of a boolean', () => {
    const [results, twinResults] = [newResults(), newResults()];
    for (const node of Object.values(PAGE.nodes)) {
      if (node.type !== 'boolean') continue;
      const outcome = results.result(node, lookup(PAGE));
      expect(outcome.state, node.id).toBe('ok');
      const twin = TWIN.nodes[node.id] as BooleanNode;
      expect(outcome, node.id).toEqual(twinResults.result(twin, lookup(TWIN)));
    }
  });

  it('in the copies of an instance, which keep the recipe', () => {
    for (const id of ['same', 'resized', 'stretched', 'flipped']) {
      const [result, twin] = [PAGE, TWIN].map((document) => {
        const made = new ExpansionCache().expand(document, id);
        if (made?.ok !== true) throw new Error(`${id} does not expand`);
        return [...copies(made.expansion)];
      });
      expect(result!.map(twinNode), id).toEqual(twin);
      const kept = result!.filter((node) => node.type === 'path' && node.shape !== undefined);
      // The turned polygon of the stretched instance has points of its own (E4).
      expect(kept, id).toHaveLength(id === 'stretched' ? 1 : 2);
    }
  });

  it('in an export: the scene, the SVG text and the PDF', async () => {
    const [scene, twin] = [sceneOf(PAGE), sceneOf(TWIN)];
    expect(scene).toEqual(twin);
    expect(exportSceneToSvg(scene)).toBe(exportSceneToSvg(twin));
    for (const id of ['band-turned', 'band-boolean', 'styled-arc', 'stretched']) {
      expect(sceneOf(PAGE, [id]), id).toEqual(sceneOf(TWIN, [id]));
    }
    // The writer asks for a canvas that can filter; the layer effects it would paint are left out.
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return new Proxy(
            { filter: 'none' },
            {
              get: (of, name) => (name === 'filter' ? of.filter : () => undefined),
              set: () => true,
            },
          );
        }
      },
    );
    const pdf = async (document: DocumentV8) => {
      const nodes = Object.fromEntries(
        Object.entries(document.nodes).map(([id, node]) => [id, { ...node, effects: [] }]),
      );
      const built = sceneOf({ ...document, nodes });
      const blob = await exportPdf({ query: () => built } as unknown as Editor);
      return Buffer.from(await blob!.arrayBuffer());
    };
    const written = await pdf(PAGE);
    expect(written.length).toBeGreaterThan(5000);
    expect(written.equals(await pdf(TWIN))).toBe(true);
  });
});

describe('V131-A08 content boxes (R2)', () => {
  it('are the frame for an arc and those of the plain twin for a polygon', () => {
    let inner = 0;
    for (const node of Object.values(PAGE.nodes)) {
      if (node.type !== 'path' || node.shape === undefined) continue;
      const box = contentBox(node, lookup(PAGE));
      const twin = contentBox(TWIN.nodes[node.id]!, lookup(TWIN));
      if (node.shape.kind === 'polygon') expect(box, node.id).toEqual(twin);
      else {
        expect(box, node.id).toEqual({ ...node.frame, x: 0, y: 0 });
        if (twin.width < node.frame.width) inner += 1;
      }
    }
    // The slices' twins have smaller boxes, so the rule shows.
    expect(inner).toBeGreaterThan(10);
  });

  it('stay the same while the sweep changes, in the selection too', () => {
    const slice = after(PAGE, {
      type: 'setNodeShape',
      id: 'circle-wide',
      shape: { kind: 'arc', start: 10, sweep: 40, ratio: 0.5 },
    });
    const { frame } = PAGE.nodes['circle-wide']!;
    for (const document of [PAGE, slice]) {
      expect(boundsOf(document, ['circle-wide'], newResults())).toEqual(frame);
    }
  });
});

describe('V131-A09 a path out of step with its recipe (O3)', () => {
  const ID = 'out-of-step';

  it('loads and draws its stored path', () => {
    const { path, shape } = pathNode(PAGE, ID);
    expect(shape).toEqual(polygon(4));
    expect(path).toEqual(shapePath(polygon(3)));
    const scene = drawn(PAGE);
    expect(scene.nodes.get(ID)).toEqual(drawn(TWIN).nodes.get(ID));
    expect(JSON.stringify([...drawn(PAGE).nodes].filter(([id]) => id.startsWith(ID)))).toContain(
      '"verbs"',
    );
  });

  it.each([
    ['an equal recipe', polygon(4)],
    ['another one', polygon(7)],
  ])('takes the generated path with %s', (_, shape) => {
    const editor = editorOn(PAGE);
    ok(editor, { type: 'setNodeShape', id: ID, shape });
    expect(nodeOf(editor, ID)).toMatchObject({ shape, path: shapePath(shape) });
    expect(editor.getSnapshot().history.undoDepth).toBe(1);
    // Now it is in step, and an equal recipe changes nothing.
    ok(editor, { type: 'setNodeShape', id: ID, shape });
    expect(editor.getSnapshot().history.undoDepth).toBe(1);
  });

  it('is as far out of step after a flip', () => {
    const flipped = pathNode(after(PAGE, { type: 'flipNodes', ids: [ID], axis: 'vertical' }), ID);
    expect(flipped.shape).toEqual(polygon(4, { flipY: true }));
    expect(flipped.path).toEqual(shapePath(polygon(3, { flipY: true })));
  });
});
