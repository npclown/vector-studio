import type { DocumentV8, NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import type { Command } from '../../packages/editor-core/src/index.js';
import { snapSet } from '../../packages/editor-core/src/snap.js';
import { documentTree, pageOf } from '../../packages/editor-core/src/tree.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { documentOf, nodeOf, ok } from '../support/v122-nested.js';
import { box, fill, shadow, stroke } from '../support/v129-documents.js';
import { newResults } from '../support/v129-oracle.js';
import { BLUE, documentWith, frame, rect, RED, run, text } from '../support/v153-colours.js';
import { itemsOf, randomDocument } from '../support/v155-random-documents.js';
import {
  expansionsOf,
  intoSections,
  oracle,
  placesDocument,
  section,
  sectionsOf,
  studioEditor,
} from '../support/v174-sections.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), unit U1, criterion A06: the readers
// of a document beside its drawing (D4, D5).

const PAGE = 'page-1';
const OUTER = box(300, 200, 400, 300).frame;

const visual = (document: DocumentV8, node: NodeV8) =>
  visualBounds(document, node, expansionsOf(), newResults());

describe('V174-A06 bounds (D4)', () => {
  it('boundsOf is the box, also with content outside it', () => {
    const document = placesDocument();
    expect(boundsOf(document, ['outer'])).toEqual(OUTER);
    expect(boundsOf(document, ['inner'])).toEqual(box(500, 350, 150, 120).frame);
    expect(boundsOf(document, ['leaf'])).toEqual(box(510, 360, 50, 50).frame);
    expect(boundsOf(document, ['free', 'dot'])).toEqual(box(0, 0, 740, 360).frame);
  });

  it('visualBounds is the box with its strokes and what its children draw', () => {
    // The stroke of 4 lies half outside; the ellipse hangs out to 740.
    const document = placesDocument();
    expect(visual(document, document.nodes.outer!)).toEqual(box(298, 198, 442, 304).frame);
    const more = { effects: [shadow({ offsetX: 0, offsetY: 0, radius: 0 })], stroke: stroke(6) };
    const wider = placesDocument({ dot: more, outer: { stroke: null } });
    expect(visual(wider, wider.nodes.outer!)).toEqual(box(300, 200, 443, 300).frame);
  });

  it('in random documents it is that of the group around the stand-in', () => {
    let compared = 0;
    for (let at = 0; at < 60; at += 1) {
      const next = mulberry32(174_500 + at);
      const document = intoSections(randomDocument(next), next);
      const tree = oracle(document);
      for (const { id } of sectionsOf(document)) {
        const wanted = visual(tree, tree.nodes[id]!);
        expect(visual(document, document.nodes[id]!), `case ${at} ${id}`).toEqual(wanted);
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(100);
  }, 30_000);
});

describe('V174-A06 snapping (D4)', () => {
  const candidates = (moving: string, scope: string | null = null, document = placesDocument()) =>
    snapSet(document, PAGE, scope, [moving])
      .candidates.map(({ id }) => id)
      .sort();

  it('of a layer moving on the page', () => {
    expect(candidates('free')).toEqual(['card', 'dot', 'inner', 'inside', 'leaf', 'outer']);
  });

  it('of a layer moving in the section, its own section included', () => {
    expect(candidates('dot')).toEqual(['card', 'free', 'inner', 'inside', 'leaf', 'outer']);
  });

  it('of a layer moving in the frame inside it', () => {
    expect(candidates('inside')).toEqual(['card', 'dot', 'free', 'inner', 'leaf', 'outer']);
  });

  it('a moving section takes its content along', () => {
    expect(candidates('outer')).toEqual(['free']);
    expect(candidates('inner')).toEqual(['card', 'dot', 'free', 'inside', 'outer']);
  });

  it('with a scope the sections around a moving layer stay candidates', () => {
    expect(candidates('inside', 'card')).toContain('outer');
  });

  it('the boxes are in page space', () => {
    const set = snapSet(placesDocument(), PAGE, null, ['free']);
    const boxes = Object.fromEntries(set.candidates.map(({ id, box: held }) => [id, held]));
    expect(boxes.outer).toEqual({ left: 300, top: 200, right: 700, bottom: 500 });
    expect(boxes.leaf).toEqual({ left: 510, top: 360, right: 560, bottom: 410 });
  });
});

describe('V174-A06 the walks (D4)', () => {
  it('the outline view draws the box of a section as that of a frame', () => {
    const items = itemsOf(studioEditor(placesDocument()));
    expect(items.map(({ id }) => id)).toEqual([
      ...['free', 'outer', 'card', 'inside', 'dot', 'inner', 'leaf'],
    ]);
    const framed = studioEditor(
      documentWith({ outer: frame({}, { ...box(300, 200, 400, 300), fills: [fill(1)] }) }),
    );
    expect(items[1]).toEqual(itemsOf(framed)[0]);
  });

  it('text search finds a text in a section, front first', () => {
    const words = (value: string) => text([run(value, RED)]);
    const editor = studioEditor(
      documentWith({
        one: words('a cat'),
        area: section({
          two: words('the cat'),
          in: section({ card: frame({ cat3: words('cat') }) }),
        }),
      }),
    );
    const found = editor.query({ type: 'findText', find: 'cat' });
    expect(found.map(({ id }) => id)).toEqual(['cat3', 'two', 'one']);
  });

  it('selection colours count its fills and strokes and those of its content', () => {
    const paints = (held: object) => ({ fills: [{ ...fill(0), paint: held }] });
    const line = (held: object) => ({ stroke: stroke(2, { color: held }) });
    const editor = studioEditor(
      documentWith({
        area: section({ dot: rect(BLUE) }, { ...paints(RED), ...line(BLUE) }),
        other: rect(RED),
      }),
    );
    ok(editor, { type: 'setSelection', ids: ['area'] });
    const colours = editor.query({ type: 'selectionColors' })!;
    expect(colours.layers).toBe(2);
    expect(colours.rows.map(({ color, uses }) => [color, uses])).toEqual([
      [RED, 1],
      [BLUE, 2],
    ]);
  });

  it('zoom to fit counts what hangs out of a section and is not hidden', () => {
    const right = (more: Parameters<typeof placesDocument>[0]) => {
      const editor = studioEditor(placesDocument(more));
      ok(editor, { type: 'setViewportSize', width: 1000, height: 800 });
      ok(editor, { type: 'zoomTo', target: 'fit' });
      const { position, zoom } = editor.query({ type: 'viewport' });
      // The page spans from 0, so the middle of the view is half of its width.
      return Math.round(2 * (position.x + 500 / zoom));
    };
    expect(right({})).toBe(740);
    expect(right({ dot: { visible: false } })).toBe(700);
    // From a section in a section, and nothing of a hidden one.
    const far = { leaf: box(400, 10, 50, 50) };
    expect(right(far)).toBe(950);
    expect(right({ ...far, inner: { visible: false } })).toBe(740);
    expect(right({ ...far, outer: { visible: false } })).toBe(50);
    const empty = studioEditor(documentWith({ area: section({}, { visible: false }) }));
    ok(empty, { type: 'setViewportSize', width: 1000, height: 800 });
    const before = empty.query({ type: 'viewport' });
    ok(empty, { type: 'zoomTo', target: 'fit' });
    expect(empty.query({ type: 'viewport' })).toEqual(before);
  });

  it('is on its page, and so is its content', () => {
    const document = placesDocument();
    const tree = documentTree(document);
    for (const id of Object.keys(document.nodes)) expect(pageOf(tree, id)).toBe(PAGE);
  });
});

describe('V174-A06 variables (D5)', () => {
  const ink = { fills: [{ ...fill(0), paint: RED }], bindings: { fill: { variable: 'ink' } } };
  const shown = (editor: ReturnType<typeof studioEditor>, id: string) => {
    const { fills } = nodeOf(editor, id) as unknown as { fills: { paint: unknown }[] };
    return fills[0]!.paint;
  };
  const document = () =>
    documentWith({
      area: section(
        { in: section({ dot: rect(RED, ink) }, ink), card: frame({}, { ...ink }) },
        ink,
      ),
    });

  it('a section and its content follow the mode of the page', () => {
    const editor = studioEditor(document());
    ok(editor, { type: 'setVariableMode', id: 'dark' });
    for (const id of ['area', 'in', 'dot', 'card']) expect(shown(editor, id), id).toEqual(BLUE);
  });

  it('a frame inside it may hold a mode of its own', () => {
    const editor = studioEditor(document());
    ok(editor, { type: 'setNodeVariableMode', ids: ['card'], mode: 'dark' });
    expect(shown(editor, 'card')).toEqual(BLUE);
    for (const id of ['area', 'in', 'dot']) expect(shown(editor, id), id).toEqual(RED);
  });

  it('binds its fill, stroke, width and visibility', () => {
    const editor = studioEditor(documentWith({ area: section({}, { stroke: stroke(1) }) }));
    const see = { variable: 'see' };
    ok(editor, { type: 'createVariable', name: 'Shown', kind: 'boolean', value: true });
    const flag = documentOf(editor).variables!.items.at(-1)!.id;
    ok(editor, { type: 'setStyle', ids: ['area'], style: { fills: [fill(1)] } } as Command);
    const bind = (key: string, ref: object) =>
      editor.execute({ type: 'bindProperty', ids: ['area'], key, ref } as never);
    expect(bind('fill', { variable: 'ink' })).toMatchObject({ ok: true });
    expect(bind('stroke', { style: 'brand' })).toMatchObject({ ok: true });
    expect(bind('strokeWidth', see)).toMatchObject({ ok: true });
    expect(bind('visible', { variable: flag })).toMatchObject({ ok: true });
    expect(nodeOf(editor, 'area')).toMatchObject({ stroke: { width: 0.5, color: RED } });
    for (const key of ['opacity', 'cornerRadius', 'width', 'height']) {
      expect(bind(key, see), key).toMatchObject({ ok: false });
    }
  });
});
