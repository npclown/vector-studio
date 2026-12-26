import type { BooleanNode, DocumentV8 } from '@vector-studio/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import {
  buildExportScene,
  exportSceneToSvg,
  type ExportSource,
} from '../../packages/editor-core/src/export.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { documentOf, instance, ok, symbol } from '../support/v122-nested.js';
import { bool, box, documentWith, fill, shadow, stroke } from '../support/v129-documents.js';
import { custom, drawing, editorOn, equalOf, expectFresh, PAGE } from '../support/v129-oracle.js';

// V-129 unit U3 (docs/plans/viz-v129-editable-booleans-contract.md), criterion V129-A10: exports
// (X1, B2) and how often the engine runs (C2, R4).

const sceneOf = (document: DocumentV8, ids?: readonly string[]) =>
  buildExportScene(
    {
      document,
      pageId: 'page-1',
      custom,
      expansions: new ExpansionCache(),
      layout: undefined,
    } satisfies ExportSource,
    ids,
  );

/** Two squares of 100 that meet in 10, at (100, 100). */
const ten = (more: object = {}) =>
  bool(
    { a: box(0, 0, 100, 100), b: box(90, 90, 100, 100) },
    { ...box(100, 100, 190, 190), op: 'intersect', fills: [fill(1)], ...more },
  );
/** The same with squares that do not meet, far away. */
const none = () =>
  bool(
    { c: box(0, 0, 10, 10), d: box(90, 90, 10, 10) },
    { ...box(5000, 5000, 100, 100), op: 'intersect', fills: [fill(1)] },
  );

afterEach(() => vi.unstubAllGlobals());

describe('V129-A10 exports (X1)', () => {
  const roots = PAGE.pages[0]!.children.filter((id) => id !== 'whole');

  it('hold one path for a boolean, that of its equal path, in SVG and PDF', async () => {
    const scene = sceneOf(PAGE, roots)!;
    const equal = sceneOf(equalOf(PAGE), roots)!;
    const large = (id: string) => id.startsWith('large');
    const plain = (nodes: typeof scene.nodes) => new Map([...nodes].filter(([id]) => !large(id)));
    expect(plain(scene.nodes)).toEqual(plain(equal.nodes));

    // Without the resized instance, whose copies differ from scaled ones in the last bits.
    const some = roots.filter((id) => !large(id));
    const [mine, other] = [sceneOf(PAGE, some)!, sceneOf(equalOf(PAGE), some)!];
    const same = { ...mine, bounds: other.bounds };
    expect(exportSceneToSvg(same)).toBe(exportSceneToSvg(other));
    // The writer asks for a canvas that can filter, and paints on none for these shapes.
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
    const pdf = async (built: typeof same) =>
      new Uint8Array(
        await (await exportPdf({ query: () => built } as unknown as Editor))!.arrayBuffer(),
      );
    // The PDF of what it writes without a canvas: no effect, image or opacity of a layer.
    const vector = some.filter((id) => !['shadowed', 'pictured', 'bound'].includes(id));
    const built = sceneOf(PAGE, vector)!;
    const expected = sceneOf(equalOf(PAGE), vector)!;
    expect(await pdf({ ...built, bounds: expected.bounds })).toEqual(await pdf(expected));

    const single = editorOn(PAGE).query({ type: 'exportSvg', ids: ['nested'] })!;
    expect(single.match(/<path/gu)).toHaveLength(1);
  });

  it('are as large as what a boolean shows, not as its sources', () => {
    const boundsOf = (more: object = {}, extra: object = {}) =>
      sceneOf(documentWith({ b1: ten(more), ...extra }), ['b1'])!.bounds;
    expect(boundsOf()).toEqual(box(190, 190, 10, 10).frame);
    expect(boundsOf({ stroke: stroke(2) })).toEqual(box(186, 186, 18, 18).frame);
    const lit = boundsOf({ effects: [shadow({ offsetX: 20, offsetY: 0, radius: 0 })] });
    // The margin of effects is the same on every side, as for any node.
    expect(lit).toEqual(box(170, 170, 50, 50).frame);
    // In a group the group's own box counts, as for a path whose handles pass its curve.
    const grouped = documentWith({
      g: { type: 'group', ...box(100, 100, 190, 190), children: { b1: ten(box(0, 0, 190, 190)) } },
    });
    expect(sceneOf(grouped, ['b1'])!.bounds).toEqual(box(190, 190, 10, 10).frame);
  });

  it('leave out one with nothing to draw in open content', () => {
    const at = (more: object = {}) => ({ ...none(), ...box(300, 20, 60, 10), ...more });
    const editor = editorOn(
      documentWith({
        f: {
          type: 'frame',
          ...box(0, 0, 100, 100),
          clipContent: false,
          fills: [fill(1)],
          children: { none: at() },
        },
        s: symbol(
          { inside: at({ children: { e: box(0, 0, 10, 10), g: box(50, 0, 10, 10) } }) },
          {
            ...box(0, 200, 100, 100),
            clipContent: false,
          },
        ),
        i: instance('s', box(0, 400, 100, 100)),
      }),
    );
    for (const id of ['f', 's', 'i']) {
      expect(editor.query({ type: 'exportScene', ids: [id] })!.bounds.width, id).toBe(100);
    }
  });

  it('leave out one with nothing to draw, and are nothing for it or a source alone', () => {
    const document = documentWith({ r: { ...box(0, 0, 20, 20), fills: [fill(1)] }, b1: none() });
    expect(sceneOf(document)!.bounds).toEqual(box(0, 0, 20, 20).frame);
    expect(sceneOf(document, ['b1'])).toBeNull();
    expect(sceneOf(documentWith({ b1: ten() }), ['a'])).toBeNull();
    const editor = editorOn(document);
    for (const ids of [['b1'], ['c']]) {
      expect(editor.query({ type: 'exportScene', ids })).toBeNull();
      expect(editor.query({ type: 'exportSvg', ids })).toBeNull();
    }
  });
});

describe('V129-A10 the engine runs once for a value (C2, R4)', () => {
  /** A component of a boolean beside a layer, with instances of its size and of two others. */
  const document = () =>
    documentWith({
      s: symbol(
        {
          b1: bool(
            {
              a: box(20, 20, 60, 40),
              b: { type: 'ellipse', ...box(40, 30, 50, 40) },
              off: { ...box(0, 0, 90, 70), visible: false },
            },
            { ...box(5, 5, 90, 70), fills: [fill(1)] },
          ),
          r: { ...box(100, 0, 20, 20), fills: [fill(1)] },
        },
        box(0, 0, 200, 100),
      ),
      i1: instance('s', box(300, 0, 200, 100)),
      i2: instance('s', box(600, 0, 300, 150)),
      i3: instance('s', box(1000, 0, 100, 100)),
      p1: { ...box(0, 300, 50, 50), fills: [fill(1)] },
    });
  const opened = () => {
    const editor = editorOn(document());
    const held = drawing(editor);
    const { booleans } = internalsOf(editor);
    /** The engine runs that `act` causes, hits and bounds read too. */
    const runs = (act: () => void): number => {
      const before = booleans.runs;
      act();
      ok(editor, { type: 'setSelection', ids: ['b1'] });
      editor.query({ type: 'handles' });
      editor.query({ type: 'exportScene' });
      editor.query({ type: 'sampleColor', point: { x: 350, y: 50 } });
      const { runs: now } = booleans;
      expectFresh(editor, held, 'after');
      expect(booleans.runs).toBe(now);
      return now - before;
    };
    return { editor, booleans, runs };
  };

  it('for the source and the instance of its size together, and per other size', () => {
    const { booleans } = opened();
    expect([booleans.runs, booleans.size]).toEqual([3, 3]);
  });

  it('not at all for an edit elsewhere, of the boolean itself or of the copies around it', () => {
    const { editor, runs } = opened();
    const none = (command: Parameters<Editor['execute']>[0]) =>
      expect(
        runs(() => ok(editor, command)),
        JSON.stringify(command),
      ).toBe(0);
    none({ type: 'nudgeNodes', ids: ['p1'], dx: 5, dy: 0 });
    none({ type: 'setStyle', ids: ['b1'], style: { opacity: 0.5 } });
    none({ type: 'nudgeNodes', ids: ['b1'], dx: 5, dy: 5 });
    none({ type: 'setStyle', ids: ['a'], style: { opacity: 0.5 } });
    // Re-makes the copies of the resized instances with the same values.
    none({ type: 'nudgeNodes', ids: ['r'], dx: 5, dy: 0 });
    none({ type: 'nudgeNodes', ids: ['i2'], dx: 5, dy: 0 });
    none({ type: 'setLayerState', ids: ['b'], locked: true });
    none({ type: 'undo' });
  });

  it('not at all either for a copy in an instance inside an instance', () => {
    const inner = instance('s', box(0, 0, 100, 50));
    const editor = editorOn(
      documentWith({
        s: symbol({ b1: ten(box(0, 0, 190, 190)) }, box(0, 0, 200, 200)),
        outer: symbol({ inner }, box(400, 0, 100, 50)),
        i: instance('outer', box(600, 0, 300, 100)),
        r: box(0, 500, 10, 10),
      }),
    );
    drawing(editor);
    const { booleans } = internalsOf(editor);
    // Of the component, of the instance in the other one, and of that one's instance.
    expect([booleans.runs, booleans.size]).toEqual([3, 3]);
    for (const dx of [1, 2, 3]) ok(editor, { type: 'nudgeNodes', ids: ['r'], dx, dy: 0 });
    ok(editor, { type: 'nudgeNodes', ids: ['i'], dx: 1, dy: 0 });
    editor.query({ type: 'exportScene' });
    expect([booleans.runs, booleans.size]).toEqual([3, 3]);
  });

  it('once per size for a moved source, and for a refit that shifts the origins', () => {
    const { editor, runs } = opened();
    expect(runs(() => ok(editor, { type: 'nudgeNodes', ids: ['b'], dx: 1, dy: 0 }))).toBe(3);
    // Back to a state that is still kept.
    expect(runs(() => ok(editor, { type: 'undo' }))).toBe(0);
    // The hidden source passes the left edge: the frame grows and every origin moves.
    expect(runs(() => ok(editor, { type: 'nudgeNodes', ids: ['off'], dx: -10, dy: 0 }))).toBe(3);
    // It moves inside: nothing that counts changes.
    expect(
      runs(() => ok(editor, { type: 'setFrames', frames: [{ id: 'off', ...box(0, 0, 80, 60) }] })),
    ).toBe(0);
  });

  it('and a long drag leaves the results of the last two states only', () => {
    const { editor, booleans } = opened();
    const { gesture } = internalsOf(editor);
    gesture.begin();
    for (let step = 1; step <= 200; step += 1) {
      const result = gesture.replace([
        { type: 'nudgeNodes', ids: ['b'], dx: step / 10, dy: step / 20 },
      ]);
      expect(result.ok).toBe(true);
      // Three sizes, in this state and the one before it.
      expect(booleans.size).toBeLessThanOrEqual(6);
    }
    const { runs } = booleans;
    expect(runs).toBeGreaterThanOrEqual(400);
    gesture.commit();
    expect(booleans.size).toBeLessThanOrEqual(6);
  });

  it('and keeps one result when the last boolean goes', () => {
    const editor = editorOn(documentWith({ b1: ten(), r: {} }));
    drawing(editor);
    const { booleans } = internalsOf(editor);
    expect(booleans.size).toBe(1);
    ok(editor, { type: 'deleteNodes', ids: ['b1'] });
    // Undo finds the state before it.
    expect(booleans.size).toBe(1);
    ok(editor, { type: 'nudgeNodes', ids: ['r'], dx: 1, dy: 0 });
    expect(booleans.size).toBe(0);
    ok(editor, { type: 'undo' });
    ok(editor, { type: 'undo' });
    expect(editor.booleanState('b1')).toBe('ok');
    expect((documentOf(editor).nodes.b1 as BooleanNode).children).toEqual(['a', 'b']);
  });

  it('begins one state for one change, and none without a change', () => {
    const editor = editorOn(document());
    drawing(editor);
    const { booleans, gesture } = internalsOf(editor);
    let states = 0;
    const keep = booleans.keep.bind(booleans);
    booleans.keep = (state) => {
      states += 1;
      keep(state);
    };
    const count = (act: () => void) => {
      const before = states;
      act();
      return states - before;
    };
    expect(count(() => ok(editor, { type: 'nudgeNodes', ids: ['b'], dx: 1, dy: 0 }))).toBe(1);
    expect(count(() => ok(editor, { type: 'nudgeNodes', ids: ['b'], dx: 0, dy: 0 }))).toBe(0);
    expect(count(() => ok(editor, { type: 'setSelection', ids: ['b'] }))).toBe(0);
    gesture.begin();
    const move = { type: 'nudgeNodes', ids: ['b'], dx: 5, dy: 0 } as const;
    expect(count(() => gesture.replace([move]))).toBe(1);
    expect(count(() => gesture.replace([]))).toBe(1);
    expect(count(() => gesture.replace([]))).toBe(0);
    expect(count(() => gesture.replace([move]))).toBe(1);
    expect(count(() => gesture.update({ ...move, dx: 0 }))).toBe(0);
    expect(count(() => gesture.cancel())).toBe(1);
    expect(count(() => ok(editor, { type: 'loadDocument', document: document() }))).toBe(1);
  });
});
