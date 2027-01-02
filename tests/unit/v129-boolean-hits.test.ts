import type { DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { dropAdoption } from '../../packages/editor-core/src/adopt.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { rotatedBounds } from '../../packages/editor-core/src/geometry.js';
import {
  boundsOf,
  hitsAt,
  instanceLayerAt,
  marqueeHits,
  openScopes,
  paintHitAt,
} from '../../packages/editor-core/src/hit-test.js';
import type { Editor, Modifiers, PagePoint } from '../../packages/editor-core/src/index.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { createEditor } from '../../packages/editor-core/src/index.js';
import { documentOf, instance, nodeOf, ok, symbol } from '../support/v122-nested.js';
import {
  bool,
  box,
  documentWith,
  edit,
  fill,
  node,
  shadow,
  stroke,
} from '../support/v129-documents.js';
import { custom, editorOn, equalOf, near, newResults, PAGE } from '../support/v129-oracle.js';

// V-129 unit U3 (docs/plans/viz-v129-editable-booleans-contract.md), criterion V129-A08: how a
// boolean and its sources are hit (D2), and the boxes that readers get (B1, B2).

const EQUAL = equalOf(PAGE);
/** The instance whose property hides a source, which the equal document does not follow. */
const inWhole = ({ x, y }: PagePoint) => x >= 800 && y >= 1140;
const ID = (document: DocumentV8) =>
  Object.values(document.nodes)
    .filter((entry) => entry.type === 'boolean')
    .map((entry) => entry.id);

describe('V129-A08 hits outside a scope (D2)', () => {
  it('hits a boolean where its equal path is, on the page and in an instance', () => {
    const [expansions, equalExpansions, results] = [
      new ExpansionCache(),
      new ExpansionCache(),
      newResults(),
    ];
    const seen = new Set<string>();
    for (let x = -30; x < 1180; x += 23.3) {
      for (let y = -30; y < 1400; y += 21.7) {
        const point = { x, y };
        if (inWhole(point)) continue;
        const at = `${x} ${y}`;
        const hits = hitsAt(PAGE, 'page-1', point, 1, custom, expansions, results);
        expect(hits, at).toEqual(hitsAt(EQUAL, 'page-1', point, 1, custom, equalExpansions));
        for (const id of hits) seen.add(id);
        const found = paintHitAt(PAGE, 'page-1', point, 1, custom, expansions, undefined, results);
        const equal = paintHitAt(EQUAL, 'page-1', point, 1, custom, equalExpansions);
        expect([found?.node.id, found?.part, found?.unit], at).toEqual([
          equal?.node.id,
          equal?.part,
          equal?.unit,
        ]);
        const layer = instanceLayerAt(
          PAGE,
          'page-1',
          'large',
          point,
          1,
          custom,
          expansions,
          results,
        );
        expect(layer, at).toBe(
          instanceLayerAt(EQUAL, 'page-1', 'large', point, 1, custom, equalExpansions),
        );
        if (layer !== null) seen.add(`layer ${layer}`);
      }
    }
    for (const id of ['union', 'intersect', 'nested', 'shadowed', 'stroked', 'inRow', 'large']) {
      expect(seen).toContain(id);
    }
    expect(seen).toContain('layer cut');
    for (const id of ['allHidden', 'failClosed', 'k1a', 'layer base', 'layer hole']) {
      expect(seen).not.toContain(id);
    }
  });
});

/** A square with a corner cut out by a second one, whose stroke and hidden mate are not drawn. */
const CUT = (more: object = {}) =>
  documentWith({
    under: { ...box(0, 0, 200, 200), fills: [fill(1)] },
    f: {
      type: 'frame',
      ...box(300, 0, 200, 200),
      children: {
        b1: bool(
          {
            base: box(0, 0, 100, 100),
            hole: { ...box(50, 50, 100, 100), stroke: stroke(40), ...more },
            off: { ...box(0, 0, 40, 40), visible: false },
          },
          { ...box(20, 20, 150, 150), fills: [fill(1)] },
        ),
      },
    },
  });

const NONE: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const send = (
  editor: Editor,
  kind: 'pointerdown' | 'pointermove' | 'pointerup' | 'doubleclick',
  point: PagePoint,
  modifiers = NONE,
) => editor.execute({ type: 'input', event: { kind, point, modifiers } });
const click = (editor: Editor, point: PagePoint, modifiers = NONE) => {
  send(editor, 'pointerdown', point, modifiers);
  send(editor, 'pointerup', point, modifiers);
};
const doubleClick = (editor: Editor, point: PagePoint) => {
  click(editor, point);
  click(editor, point);
  send(editor, 'doubleclick', point);
};
const selected = (editor: Editor) => editor.query({ type: 'selection' });
const scope = (editor: Editor) => editor.query({ type: 'scope' });
/** Points in the frame at (300, 0) with the boolean at (20, 20). */
const BASE = { x: 330, y: 90 };
const HOLE = { x: 440, y: 140 };
const BOTH = { x: 400, y: 100 };

describe('V129-A08 hits that look inside (D2)', () => {
  const hit = (document: DocumentV8, open: string | null, point: PagePoint) =>
    hitsAt(
      document,
      'page-1',
      point,
      1,
      custom,
      undefined,
      undefined,
      open === 'all' ? open : openScopes(document, open),
    );

  it('finds each source as if filled, topmost first, then the boolean', () => {
    const document = CUT();
    for (const open of ['b1', 'all'] as const) {
      expect(hit(document, open, BASE), open).toEqual(['base', 'b1']);
      // The cut out part belongs to no result, but to both sources.
      expect(hit(document, open, BOTH), open).toEqual(['hole', 'base']);
      expect(hit(document, open, HOLE), open).toEqual(['hole']);
      // Its undrawn stroke is not hit.
      expect(hit(document, open, { x: 485, y: 140 }), open).toEqual([]);
    }
    for (const open of [null, 'f', 'under']) {
      expect(hit(document, open, BASE), String(open)).toEqual(['b1']);
      expect(hit(document, open, HOLE), String(open)).toEqual([]);
    }
  });

  it('skips a locked source, which still cuts, and a locked boolean whole', () => {
    const document = CUT({ locked: true });
    expect(hit(document, 'b1', BOTH)).toEqual(['base']);
    expect(hit(document, 'b1', HOLE)).toEqual([]);
    expect(hit(document, null, BOTH)).toEqual([]);
    const locked = { ...document.nodes.b1!, locked: true } as never;
    const whole = { ...document, nodes: { ...document.nodes, b1: locked } };
    expect(hit(whole, 'all', BASE)).toEqual([]);
  });

  it('never looks inside an instance, whose layer is the boolean', () => {
    const document = documentWith({
      s: symbol(
        {
          b1: bool(
            { base: box(0, 0, 100, 100), hole: box(50, 50, 100, 100) },
            { ...box(0, 0, 150, 150), fills: [fill(1)] },
          ),
        },
        box(0, 500, 150, 150),
      ),
      i: instance('s', box(0, 0, 150, 150)),
    });
    expect(hit(document, 'all', { x: 20, y: 20 })).toEqual(['i']);
    expect(hit(document, 'all', { x: 75, y: 75 })).toEqual([]);
  });

  it('looks into a boolean in a boolean from its own scope, a scope below and a deep pick', () => {
    const document = PAGE;
    const { nested, inner } = {
      nested: PAGE.nodes.nested!.frame,
      inner: PAGE.nodes['nested-inner']!.frame,
    };
    const corner = { x: nested.x + inner.x + inner.width / 2, y: nested.y + inner.y + 50 };
    const within = (open: string) => hit(document, open, corner);
    expect(within('all').some((id) => ['nested-b', 'nested-c'].includes(id))).toBe(true);
    expect(within('nested-inner')).toEqual(within('all'));
    expect(within('nested')).not.toEqual(within('all'));
    expect(within('nested')[0]).toBe('nested-inner');
  });

  it('opens on a double-click and selects the topmost source there', () => {
    const editor = editorOn(CUT());
    click(editor, BASE);
    expect(selected(editor)).toEqual(['b1']);
    doubleClick(editor, BASE);
    expect([scope(editor), selected(editor)]).toEqual(['b1', ['base']]);
    // The scope is open now, so a click takes a source, also where nothing shows.
    click(editor, HOLE);
    expect([scope(editor), selected(editor)]).toEqual(['b1', ['hole']]);
    click(editor, BOTH);
    expect(selected(editor)).toEqual(['hole']);
    ok(editor, { type: 'nudgeNodes', ids: ['hole'], dx: 10, dy: 0 });
    expect(nodeOf(editor, 'hole').parent).toBe('b1');
  });

  it('selects none when only the stroke of the boolean is there', () => {
    const document = CUT();
    const wide = { ...document.nodes.b1!, stroke: stroke(20) } as never;
    const editor = editorOn({ ...document, nodes: { ...document.nodes, b1: wide } });
    doubleClick(editor, { x: 312, y: 70 });
    expect([scope(editor), selected(editor)]).toEqual(['b1', []]);
  });

  it('takes a source by a deep click, also a cut out one', () => {
    const editor = editorOn(CUT());
    const deep = { ...NONE, ctrl: true };
    click(editor, HOLE, deep);
    expect(selected(editor)).toEqual(['hole']);
  });
});

describe('V129-A08 the boxes of a boolean (B1, B2)', () => {
  it('has the content box, bounds and visual bounds of its paths', () => {
    const results = newResults();
    const [expansions, equalExpansions] = [new ExpansionCache(), new ExpansionCache()];
    for (const id of ID(PAGE)) {
      const other = EQUAL.nodes[id];
      if (other === undefined) continue;
      near(boundsOf(PAGE, [id], results), boundsOf(EQUAL, [id]), 1e-9, id);
      expect(visualBounds(PAGE, PAGE.nodes[id]!, expansions, results), id).toEqual(
        visualBounds(EQUAL, other, equalExpansions),
      );
    }
    // Containers of one read it too.
    for (const id of ['group', 'badge', 'row', 'large']) {
      near(boundsOf(PAGE, [id], results), boundsOf(EQUAL, [id]), 1e-9, id);
    }
  });

  it('counts what it draws in open content, as its equal path', () => {
    const union = (a: string, b: string) =>
      bool(
        { [a]: box(0, 0, 60, 40), [b]: box(30, 0, 60, 40) },
        { ...box(50, 20, 90, 40), op: 'union', fills: [fill(1)], stroke: stroke(20) },
      );
    const open = (y: number) => ({ ...box(0, y, 100, 80), clipContent: false });
    const document = documentWith({
      s: symbol({ b1: union('a', 'b') }, open(0)),
      t: symbol({ b2: union('c', 'd') }, open(200)),
      i: instance('s', box(400, 0, 150, 80)),
    });
    const equal = equalOf(document);
    const [bounds, equalBounds] = [
      visualBounds(document, document.nodes.i!, new ExpansionCache(), newResults()),
      visualBounds(equal, equal.nodes.i!, new ExpansionCache()),
    ];
    near(bounds, equalBounds, 1e-9);
    expect(bounds).not.toEqual(visualBounds(document, document.nodes.i!, new ExpansionCache()));
    // The frame of a set is around what its variants draw.
    const setOf = (from: DocumentV8) => {
      const editor = editorOn(from);
      ok(editor, { type: 'combineAsVariants', ids: ['s', 't'] });
      return Object.values(documentOf(editor).nodes).find((n) => n.type === 'symbolSet')!.frame;
    };
    near(setOf(document), setOf(equal), 1e-9);
  });

  it('answers the frame to a reader without the results', () => {
    for (const id of ['intersect', 'shadowed', 'nested']) {
      const { nodes } = PAGE;
      near(boundsOf(PAGE, [id]), rotatedBounds(nodes[id]!), 1e-9, id);
      expect(visualBounds(PAGE, nodes[id]!, new ExpansionCache()), id).toBeDefined();
    }
    near(boundsOf(PAGE, ['intersect']), PAGE.nodes.intersect!.frame, 1e-9);
  });

  it('is taken by a marquee as its equal path is', () => {
    const rand = mulberry32(0x29);
    const results = newResults();
    let hits = 0;
    for (let i = 0; i < 400; i += 1) {
      const area = box(rand() * 1000, rand() * 1300, rand() * 150, rand() * 150).frame;
      const found = marqueeHits(PAGE, 'page-1', area, null, results);
      const shown = found.filter((id) => EQUAL.nodes[id] !== undefined);
      expect(shown).toEqual(marqueeHits(EQUAL, 'page-1', area));
      hits += shown.length;
    }
    expect(hits).toBeGreaterThan(100);
  });
});

/** Two squares of 100 that meet in 10, as an intersection at (100, 100), and a square beside. */
const TEN = (more: object = {}) =>
  documentWith({
    b1: bool(
      { a: box(0, 0, 100, 100), b: box(90, 90, 100, 100) },
      { ...box(100, 100, 190, 190), op: 'intersect', fills: [fill(1)], ...more },
    ),
    r: { ...box(400, 0, 20, 20), fills: [fill(1)] },
  });

describe('V129-A08 commands and tools read the box that shows (B2)', () => {
  it('shows it as the selection box', () => {
    const editor = editorOn(TEN());
    ok(editor, { type: 'setSelection', ids: ['b1'] });
    const handles = editor.query({ type: 'handles' })!;
    near(handles.content, box(90, 90, 10, 10).frame, 1e-9);
    near(handles.corners[0], { x: 190, y: 190 }, 1e-9);
    near(handles.corners[2], { x: 200, y: 200 }, 1e-9);
  });

  it('aligns, distributes, scales, turns and fits by it', () => {
    const start = TEN();
    const after = (command: Parameters<Editor['execute']>[0]) => {
      const editor = editorOn(start);
      ok(editor, command);
      const document = documentOf(editor);
      return boundsOf(document, ['b1'], internalsOf(editor).booleans)!;
    };
    near(
      after({ type: 'alignNodes', ids: ['b1', 'r'], edge: 'top' }),
      box(190, 0, 10, 10).frame,
      1e-9,
    );
    near(after({ type: 'alignNodes', ids: ['b1', 'r'], edge: 'right' }).x, 410, 1e-9);
    near(
      after({ type: 'rotateNodes', ids: ['b1'], angle: Math.PI }),
      box(190, 190, 10, 10).frame,
      1e-9,
    );
    near(
      after({ type: 'flipNodes', ids: ['b1'], axis: 'vertical' }),
      box(190, 190, 10, 10).frame,
      1e-9,
    );
    // Without an origin, about the centre of the box.
    near(after({ type: 'scaleNodes', ids: ['b1'], factor: 2 }), box(185, 185, 20, 20).frame, 1e-9);
  });

  /** An intersection of 10 at (190, 190), whose frame of 150 at (100, 100) has another centre. */
  const ASIDE = (more: object = {}) =>
    documentWith({
      b1: bool(
        { a: box(0, 0, 100, 100), b: box(90, 90, 60, 60) },
        { ...box(100, 100, 150, 150), op: 'intersect', fills: [fill(1)], ...more },
      ),
      r: { ...box(400, 0, 20, 20), fills: [fill(1)] },
      q: { ...box(800, 400, 20, 20), fills: [fill(1)] },
    });

  it('flips, scales, distributes, turns several and zooms by its own centre', () => {
    const after = (command: Parameters<Editor['execute']>[0]) => {
      const editor = editorOn(ASIDE());
      ok(editor, { type: 'setViewportSize', width: 1000, height: 1000 });
      ok(editor, { type: 'setSelection', ids: ['b1'] });
      ok(editor, command);
      const { booleans } = internalsOf(editor);
      const at = (id: string) => boundsOf(documentOf(editor), [id], booleans)!;
      return { b1: at('b1'), r: at('r'), camera: editor.query({ type: 'viewport' }) };
    };
    const here = box(190, 190, 10, 10).frame;
    near(after({ type: 'flipNodes', ids: ['b1'], axis: 'horizontal' }).b1, here, 1e-9);
    const double = after({ type: 'scaleNodes', ids: ['b1'], factor: 2 }).b1;
    near(double, box(185, 185, 20, 20).frame, 1e-9);
    // From 190 to 820: three boxes of 50 together, so two gaps of 290.
    const ids = ['b1', 'r', 'q'];
    near(after({ type: 'distributeNodes', ids, axis: 'horizontal' }).r.x, 490, 1e-9);
    // Half a turn about the centre of (190, 0) to (420, 200).
    const turned = after({ type: 'rotateNodes', ids: ['b1', 'r'], angle: Math.PI }).b1;
    near(turned, box(410, 0, 10, 10).frame, 1e-9);
    const { camera } = after({ type: 'zoomTo', target: 'selection' });
    near(camera.position.x + 500 / camera.zoom, 195, 1e-9);
  });

  it('has its handles on a turned one', () => {
    const editor = editorOn(ASIDE({ rotation: Math.PI / 2 }));
    ok(editor, { type: 'setSelection', ids: ['b1'] });
    const { corners } = editor.query({ type: 'handles' })!;
    // (190, 190) to (200, 200) turned by a quarter about (175, 175).
    near(corners[0], { x: 160, y: 190 }, 1e-9);
    near(corners[2], { x: 150, y: 200 }, 1e-9);
  });

  it('is selected by a marquee drawn over what shows, not over its frame', () => {
    const editor = editorOn(ASIDE());
    const draw = (from: PagePoint, to: PagePoint) => {
      send(editor, 'pointerdown', from);
      send(editor, 'pointermove', to);
      send(editor, 'pointerup', to);
      return editor.query({ type: 'selection' });
    };
    expect(draw({ x: 90, y: 90 }, { x: 150, y: 150 })).toEqual([]);
    expect(draw({ x: 180, y: 180 }, { x: 195, y: 195 })).toEqual(['b1']);
  });

  it('measures distances to it', () => {
    const editor = editorOn(TEN());
    ok(editor, { type: 'setViewportSize', width: 1000, height: 1000 });
    ok(editor, { type: 'setSelection', ids: ['r'] });
    const overlay = editor.query({ type: 'distances', point: { x: 195, y: 195 } });
    expect(overlay?.target).toBe('b1');
    near(overlay?.to, box(190, 190, 10, 10).frame, 1e-9);
  });

  it('resizes by the handles of it: the edge follows the pointer and the other side stays', () => {
    const editor = editorOn(TEN());
    ok(editor, { type: 'setSelection', ids: ['b1'] });
    send(editor, 'pointerdown', { x: 200, y: 200 });
    send(editor, 'pointermove', { x: 215, y: 215 });
    send(editor, 'pointermove', { x: 220, y: 230 });
    const { booleans } = internalsOf(editor);
    near(boundsOf(documentOf(editor), ['b1'], booleans), box(190, 190, 30, 40).frame, 1e-6);
    send(editor, 'pointerup', { x: 220, y: 230 });
    near(boundsOf(documentOf(editor), ['b1'], booleans), box(190, 190, 30, 40).frame, 1e-6);
  });

  it('snaps to it and by it, not to the frame', () => {
    // A layer dragged to 2 beside the edge that shows, and one to 3 beside that of the frame.
    const dropped = (x: number) => {
      const editor = editorOn(TEN());
      send(editor, 'pointerdown', { x: 410, y: 10 });
      send(editor, 'pointermove', { x: 420, y: 700 });
      send(editor, 'pointermove', { x: x + 10, y: 710 });
      send(editor, 'pointerup', { x: x + 10, y: 710 });
      return nodeOf(editor, 'r').frame.x;
    };
    expect(dropped(202)).toBe(200);
    expect(dropped(97)).toBe(97);
    // The boolean itself, by the edge that shows: from 190 to 399 beside the layer at 400.
    const editor = editorOn(TEN());
    send(editor, 'pointerdown', { x: 195, y: 195 });
    send(editor, 'pointermove', { x: 210, y: 600 });
    send(editor, 'pointermove', { x: 404, y: 700 });
    send(editor, 'pointerup', { x: 404, y: 700 });
    near(boundsOf(documentOf(editor), ['b1'], internalsOf(editor).booleans)!.x, 400, 1e-9);
    // A copy pulled off with Alt, too.
    const pulls = editorOn(TEN());
    const alt = { ...NONE, alt: true };
    send(pulls, 'pointerdown', { x: 195, y: 195 }, alt);
    send(pulls, 'pointermove', { x: 210, y: 600 }, alt);
    send(pulls, 'pointermove', { x: 404, y: 700 }, alt);
    send(pulls, 'pointerup', { x: 404, y: 700 }, alt);
    const [copy] = pulls.query({ type: 'selection' });
    expect(copy).not.toBe('b1');
    near(boundsOf(documentOf(pulls), [copy!], internalsOf(pulls).booleans)!.x, 400, 1e-9);
    // An anchor of a path that is edited.
    const edits = editorOn(
      documentWith({
        b1: bool(
          { a: box(0, 0, 100, 100), b: box(90, 90, 100, 100) },
          { ...box(100, 100, 190, 190), op: 'intersect', fills: [fill(1)] },
        ),
        p: {
          type: 'path',
          ...box(100, 600, 20, 20),
          fills: [fill(1)],
          path: {
            verbs: ['move', 'line', 'line', 'close'],
            points: [0, 0, 1, 0, 1, 1],
            fillRule: 'nonzero',
          },
        },
      }),
    );
    ok(edits, { type: 'enterPathEdit', id: 'p' });
    send(edits, 'pointerdown', { x: 120, y: 600 });
    send(edits, 'pointermove', { x: 150, y: 550 });
    send(edits, 'pointermove', { x: 187, y: 500 });
    send(edits, 'pointerup', { x: 187, y: 500 });
    expect(nodeOf(edits, 'p').frame.width).toBeCloseTo(90, 9);
    // And a box drawn beside it.
    const draws = editorOn(TEN());
    ok(draws, { type: 'setTool', tool: 'rectangle' });
    send(draws, 'pointerdown', { x: 150, y: 700 });
    send(draws, 'pointermove', { x: 170, y: 720 });
    send(draws, 'pointermove', { x: 187, y: 750 });
    send(draws, 'pointerup', { x: 187, y: 750 });
    const [drawn] = draws.query({ type: 'selection' });
    expect(nodeOf(draws, drawn!).frame).toEqual(box(150, 700, 40, 50).frame);
  });

  it('leaves an open frame that only its frame still meets', () => {
    const document = documentWith({
      f: {
        type: 'frame',
        ...box(0, 0, 150, 150),
        clipContent: false,
        children: {
          b1: bool(
            { a: box(0, 0, 100, 100), b: box(90, 90, 100, 100) },
            { ...box(100, 100, 190, 190), op: 'intersect', fills: [fill(1)] },
          ),
        },
      },
    });
    const drop = (results?: ReturnType<typeof newResults>) =>
      dropAdoption(
        document,
        'page-1',
        null,
        ['b1'],
        { x: 196, y: 196 },
        { x: 195, y: 195 },
        results,
      );
    expect(drop(newResults())).toEqual([{ ids: ['b1'], parent: 'page-1' }]);
    expect(drop()).toEqual([]);
  });

  it('gives a component the size of its sources', () => {
    const editor = editorOn(TEN({ effects: [] }));
    const [id] = ok(editor, { type: 'createSymbol', ids: ['b1'] });
    expect(nodeOf(editor, id!).frame).toEqual(box(100, 100, 190, 190).frame);
    // With a shadow, that of the equal path.
    const lit = TEN({ effects: [shadow()] });
    const other = editorOn(lit);
    const [wide] = ok(other, { type: 'createSymbol', ids: ['b1'] });
    expect(nodeOf(other, wide!).frame).toEqual(
      visualBounds(equalOf(lit), equalOf(lit).nodes.b1!, new ExpansionCache()),
    );
    // A command without the editor's results falls back to the frame.
    const plain = edit(TEN(), { type: 'createSymbol', ids: ['b1'] });
    expect(plain.ok && node(plain.document, plain.created[0]!, 'symbol').frame).toEqual(
      box(100, 100, 190, 190).frame,
    );
  });

  it('samples the colour that shows, not that of a source', () => {
    const editor = editorOn(CUT({ fills: [fill(0.5)] }));
    const at = (point: PagePoint) => editor.query({ type: 'sampleColor', point });
    expect(at(BASE)).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect([at(HOLE), at(BOTH)]).toEqual([null, null]);
  });
});

describe('V129-E5 text typed while the scope of a boolean is open', () => {
  it('goes to the nearest parent that is no boolean', () => {
    let count = 0;
    const editor = createEditor({
      document: CUT(),
      ids: () => `n${(count += 1)}`,
      textLayout: createFakeTextLayout(),
    });
    ok(editor, { type: 'setScope', id: 'b1' });
    ok(editor, { type: 'setTool', tool: 'text' });
    // Beside every layer's outline, inside the frame.
    click(editor, { x: 310, y: 190 });
    const state = editor.query({ type: 'textEdit' });
    expect(state?.pending).toMatchObject({ parent: 'f', index: 1 });
    editor.execute({ type: 'input', event: { kind: 'textinput', text: 'Hi' } });
    ok(editor, { type: 'exitTextEdit' });
    const typed = Object.values(documentOf(editor).nodes).find((entry) => entry.type === 'text');
    expect(typed?.parent).toBe('f');
  });
});
