import type { DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { sectionBoxId } from '../../packages/editor-core/src/projector.js';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { chain, documentOf, nodeOf, ok } from '../support/v122-nested.js';
import { box, fill, stroke } from '../support/v129-documents.js';
import { drawing } from '../support/v129-oracle.js';
import { documentWith, editorOn, frame, plainDocument, rect } from '../support/v153-colours.js';
import { randomDocument } from '../support/v155-random-documents.js';
import {
  expectOracle,
  intoSections,
  oracle,
  placesDocument,
  projected,
  refusal,
  section,
  sectionsOf,
  studioEditor,
} from '../support/v174-sections.js';

// V-174 contract (docs/plans/viz-v174-sections-contract.md), unit U1, criterion A03: a section
// draws as the group around a stand-in frame and its children, from nothing and after edits.

const CASES = 200;
const SEED = 174_000;
const PARTS = 4;

const drawn = (editor: Editor) => drawing(editor, { textNodes: 'supported' });

/** What the renderer was sent is the projection of the document from nothing. */
function fresh(editor: Editor, held: ReturnType<typeof drawing>, at: string): void {
  const page = editor.query({ type: 'activePage' });
  const wanted = projected(documentOf(editor), page);
  const { nodes, rootOrder } = held.scene();
  expect(rootOrder, at).toEqual(wanted.rootOrder);
  expect([...nodes.keys()].sort(), at).toEqual(wanted.nodes.map(([id]) => id).sort());
  for (const [id, node] of wanted.nodes) expect(nodes.get(id), `${at}: ${id}`).toEqual(node);
}

const depth = (document: DocumentV8, id: string): number =>
  document.nodes[id]?.type === 'section' ? 1 + depth(document, document.nodes[id].parent) : 0;

describe('V174-A03 the oracle (D1)', () => {
  const seen: Record<string, number> = {};
  for (let part = 0; part < PARTS; part += 1) {
    it(`random documents project as their oracles, part ${part + 1}`, () => {
      for (let at = part; at < CASES; at += PARTS) {
        const next = mulberry32(SEED + at);
        const document = intoSections(randomDocument(next), next);
        const held = new Set(sectionsOf(document).map(({ id }) => id));
        for (const id of held) {
          const levels = `depth ${depth(document, id)}`;
          seen[levels] = (seen[levels] ?? 0) + 1;
        }
        for (const node of Object.values(document.nodes)) {
          if (held.has(node.parent)) seen[node.type] = (seen[node.type] ?? 0) + 1;
        }
        expectOracle(document, `case ${SEED + at}`);
      }
    }, 60_000);
  }

  it('the cases held every kind of layer in a section, three deep', () => {
    const wanted = [
      ...['depth 1', 'depth 2', 'depth 3', 'section', 'frame', 'group', 'maskGroup', 'boolean'],
      ...['symbol', 'symbolSet', 'instance', 'text', 'rectangle', 'line'],
    ];
    expect(wanted.filter((kind) => !((seen[kind] ?? 0) >= 5))).toEqual([]);
  });

  it('draws the group under its ID, then the stand-in, then the children', () => {
    const { nodes, rootOrder } = projected(placesDocument());
    expect(rootOrder).toEqual(['free', 'outer']);
    const byId = new Map(nodes);
    expect(byId.get('outer')).toMatchObject({ kind: 'container' });
    const children = nodes.filter(([, node]) => node.parentId === 'outer').map(([id]) => id);
    expect(children[0]).toContain(sectionBoxId('outer'));
    expect(children.slice(-3)).toEqual(['card', 'dot', 'inner']);
    // Nothing of a section clips or isolates.
    expect(JSON.stringify(byId.get('outer'))).toContain('"clip":null');
  });

  it('a bound fill follows the page (D5)', () => {
    const bindings = {
      ...{ bindings: { fill: { variable: 'ink' } } },
      fills: [{ ...fill(1), paint: { r: 1, g: 0, b: 0, a: 1 } }],
    };
    const document = placesDocument({ outer: bindings, inner: bindings });
    expectOracle(document);
    const editor = studioEditor(document);
    const held = drawn(editor);
    const before = JSON.stringify([...held.scene().nodes]);
    ok(editor, { type: 'setVariableMode', id: 'dark' });
    expect(JSON.stringify([...held.scene().nodes])).not.toBe(before);
    fresh(editor, held, 'dark');
    for (const id of ['outer', 'inner']) {
      expect(nodeOf(editor, id)).toMatchObject({ fills: [{ paint: { r: 0, g: 0, b: 1, a: 1 } }] });
    }
  });
});

describe('V174-A03 edits of a drawn document (D2)', () => {
  const BLUE = { r: 0, g: 0, b: 1, a: 1 };
  const place = { x: 310, y: 190, width: 400, height: 300 };
  const moved = (id: string, x: number, y: number): Command => ({
    type: 'nudgeNodes',
    ids: [id],
    dx: x,
    dy: y,
  });
  const EDITS: Record<string, Command> = {
    'a move of a section': moved('outer', 7, -3),
    'a move of a section in a section': moved('inner', 7, -3),
    'a resize': { type: 'setFrames', frames: [{ id: 'outer', frame: { ...place, width: 500 } }] },
    'a hide': { type: 'setNodeProps', id: 'outer', props: { visible: false } },
    'a hide of the inner one': { type: 'setNodeProps', id: 'inner', props: { visible: false } },
    'a lock': { type: 'setLayerState', ids: ['outer'], locked: true },
    'a fill': { type: 'setStyle', ids: ['outer'], style: { fills: [fill(0.1), fill(0.4)] } },
    'no fill': { type: 'setStyle', ids: ['inner'], style: { fills: [] } },
    'a stroke': { type: 'setStyle', ids: ['inner'], style: { stroke: stroke(9) } } as Command,
    'an edit of a layer inside': moved('leaf', 3, 3),
    'a fill of a layer in a frame': {
      type: 'setStyle',
      ids: ['inside'],
      style: { fills: [{ ...fill(1), paint: BLUE }] },
    } as Command,
    'a layer into a section': { type: 'moveNodes', ids: ['free'], parent: 'inner', index: 1 },
    'a layer out of a section': { type: 'moveNodes', ids: ['dot'], parent: 'page-1', index: 0 },
    'a section out of a section': { type: 'moveNodes', ids: ['inner'], parent: 'page-1', index: 0 },
    'a delete inside': { type: 'deleteNodes', ids: ['leaf'] },
    'a delete': { type: 'deleteNodes', ids: ['inner'] },
    'a delete of all': { type: 'deleteNodes', ids: ['outer'] },
    'another order': { type: 'reorderNodes', ids: ['inner'], op: 'back' },
  } as Record<string, Command>;

  it.each(Object.keys(EDITS))('%s, its undo and its redo', (name) => {
    const editor = studioEditor(placesDocument());
    const held = drawn(editor);
    fresh(editor, held, 'start');
    const before = documentOf(editor);
    ok(editor, EDITS[name]!);
    expect(documentOf(editor)).not.toBe(before);
    fresh(editor, held, name);
    ok(editor, { type: 'undo' });
    fresh(editor, held, 'undo');
    ok(editor, { type: 'redo' });
    fresh(editor, held, 'redo');
    expectOracle(documentOf(editor), name);
  });

  it('a moved section is one changed snapshot', () => {
    const editor = studioEditor(placesDocument());
    const held = drawn(editor);
    const calls = held.renderer.calls.length;
    ok(editor, EDITS['a move of a section']!);
    const sent = held.renderer.calls.slice(calls).filter(({ method }) => method !== 'setCamera');
    expect(sent).toHaveLength(1);
    const patch = sent[0]!.input as unknown as { updated: { id: string }[]; inserted: unknown[] };
    expect(patch.updated.map(({ id }) => id)).toEqual(['outer']);
    expect(patch.inserted).toEqual([]);
  });

  it('every page of a random document stays right through moves of its sections', () => {
    for (let at = 0; at < 25; at += 1) {
      const next = mulberry32(SEED + 1000 + at);
      const editor = studioEditor(intoSections(randomDocument(next), next));
      const held = drawn(editor);
      for (const { id } of sectionsOf(documentOf(editor)).slice(0, 4)) {
        editor.execute(moved(id, 11, 5));
        editor.execute({ type: 'setNodeProps', id, props: { visible: next() < 0.5 } });
      }
      fresh(editor, held, `case ${at}`);
    }
  }, 60_000);
});

describe('V174-A03 the clip limit (S3)', () => {
  /** `levels` frames in each other, at the page or inside two sections. */
  const frames = (levels: number, inner = {}) => {
    let held = inner;
    for (let at = levels; at > 0; at -= 1) held = { [`f${at}`]: frame(held) };
    return held;
  };
  const LIMIT = 32;
  const twice = (held: ReturnType<typeof chain>) => ({ a: section({ b: section(held) }) });

  it('a section is no clip level', () => {
    const opens = (held: ReturnType<typeof chain>) => {
      try {
        editorOn(documentWith(held));
        return true;
      } catch {
        return false;
      }
    };
    expect(refusal(plainDocument(twice(frames(LIMIT + 1, { x: rect() }))))).toBeNull();
    expect(opens(frames(LIMIT, { x: rect() }))).toBe(true);
    expect(opens(frames(LIMIT + 1, { x: rect() }))).toBe(false);
    expect(opens(twice(frames(LIMIT, { x: rect() })))).toBe(true);
    expect(opens(twice(frames(LIMIT + 1, { x: rect() })))).toBe(false);
  });

  it('a layer enters the deepest frame in two sections as it does on the page', () => {
    const answer = (held: ReturnType<typeof chain>) => {
      const editor = editorOn(
        documentWith({ ...held, late: frame({ y: rect() }, box(0, 0, 9, 9)) }),
      );
      const { type } = nodeOf(editor, 'late');
      expect(type).toBe('frame');
      const result = editor.execute({
        type: 'moveNodes',
        ids: ['late'],
        parent: `f${LIMIT}`,
        index: 0,
      });
      return result.ok ? 'moved' : result.code;
    };
    expect(answer(twice(frames(LIMIT)))).toBe(answer(frames(LIMIT)));
    expect(answer(frames(LIMIT))).toBe('editor.clip-depth');
    expect(oracle(documentWith(twice({}))).nodes.a?.type).toBe('group');
  });
});
