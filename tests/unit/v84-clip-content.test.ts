import { parseDocument, serializeDocument, validateDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { DocumentCommand, Editor, PagePoint } from '../../packages/editor-core/src/index.js';
import { boundsOf, hitsAt, instanceLayerAt } from '../../packages/editor-core/src/hit-test.js';
import { projectPage } from '../../packages/editor-core/src/projector.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
import {
  box,
  documentOf,
  editorOf,
  frame,
  nodeIn,
  ok,
  rawDocument,
  rect,
  text,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-84 contract (docs/plans/viz-v84-clip-content-contract.md): V84-A01 to A04 and A06. The drop
// rules (A05) are in v84-clip-adoption.test.ts, the panel (A07) in v84-clip-panel.test.ts.

const OPEN = { clipContent: false };
const noCustom = () => null;
const grey = { r: 0.5, g: 0.5, b: 0.5, a: 1 };

/** A 100 × 100 card at (100, 100) whose 40 × 40 badge hangs 20 out at the top right. */
const card = (extra: Record<string, unknown> = {}, type = 'frame'): Loose[] => [
  { ...frame('f', 'p1', box(100, 100, 100, 100), ['a']), type, ...extra },
  rect('a', 'f', box(80, -20, 40, 40)),
];

function instance(id: string, bounds = box(400, 100, 100, 100), extra: object = {}): Loose {
  return {
    id,
    name: id,
    parent: 'p1',
    type: 'instance',
    symbol: 'f',
    frame: bounds,
    rotation: 0,
    constraints: { horizontal: 'start', vertical: 'start' },
    opacity: 1,
    visible: true,
    effects: [],
    textOverrides: {},
    ...extra,
  };
}

const documentIn = (target: Editor) => target.getSnapshot().document;
const clipOf = (target: Editor, id: string) =>
  (nodeIn(target, id) as { clipContent?: boolean }).clipContent;
const depth = (target: Editor) => target.getSnapshot().history.undoDepth;
const bounds = (nodes: readonly Loose[], id = 'f') => {
  const document = documentOf(nodes);
  return visualBounds(document, document.nodes[id]!);
};
const setClip = (id: string, clipContent: unknown): DocumentCommand =>
  ({ type: 'setNodeProps', id, props: { clipContent } }) as DocumentCommand;

describe('V84-A01 clipContent in the document', () => {
  it('round-trips on a frame and a symbol, written after layoutLimits', () => {
    for (const type of ['frame', 'symbol']) {
      const written = serializeDocument(
        documentOf(card({ ...OPEN, layoutLimits: { minWidth: 5 }, locked: true }, type)),
      );
      expect(written).toMatch(
        /"layoutLimits":\s*\{[^}]*\},\s*"clipContent":\s*false,\s*"locked":\s*true/,
      );
      const parsed = parseDocument(written);
      expect(parsed.ok && serializeDocument(parsed.document)).toBe(written);
    }
  });

  it('drops true, so a clipping frame is written as before', () => {
    expect(serializeDocument(documentOf(card({ clipContent: true })))).toBe(
      serializeDocument(documentOf(card())),
    );
  });

  it('refuses any other value at its path', () => {
    for (const value of [null, 0, 'false', {}]) {
      expect(validateDocument(rawDocument(card({ clipContent: value })))).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path: '/nodes/f/clipContent',
      });
    }
  });

  it('refuses the key on every other type', () => {
    const others: Loose[][] = [
      [rect('x', 'p1', box(0, 0, 10, 10), OPEN)],
      [text('x', 'p1', box(0, 0, 10, 20), 'x', OPEN)],
      [...card({}, 'symbol'), instance('x', undefined, OPEN)],
      [
        { ...rect('x', 'p1', box(0, 0, 10, 10), OPEN), type: 'group', children: ['y'] },
        rect('y', 'x', box(0, 0, 10, 10)),
      ].map((node) => {
        if (node.type !== 'group') return node;
        const { fill: _f, stroke: _s, cornerRadii: _c, ...rest } = node;
        void [_f, _s, _c];
        return rest;
      }),
    ];
    for (const nodes of others) {
      const open = validateDocument(rawDocument(nodes));
      expect(open.ok).toBe(false);
      expect(!open.ok && open.path).toContain('/nodes/x');
      const plain = nodes.map(({ ...node }) => {
        delete node.clipContent;
        return node;
      });
      expect(validateDocument(rawDocument(plain)).ok).toBe(true);
    }
  });

  it('refuses the key in a clipboard fragment before v8', () => {
    const target = editorOf(card(OPEN));
    ok(target, { type: 'copy', ids: ['f'] });
    const copied = target.query({ type: 'clipboard' }) as string;
    const older = copied.replace('"schemaVersion":8,', '"schemaVersion":7,');
    expect(older).not.toBe(copied);
    expect(target.execute({ type: 'paste', text: older })).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: expect.stringMatching(/clipContent$/u) as string,
    });
  });
});

describe('V84-A02 projection', () => {
  const nodesOf = (nodes: readonly Loose[]) => [
    ...projectPage(documentOf(nodes), 'p1', noCustom).nodes.values(),
  ];

  it('an open frame, symbol and instance differ from clipping ones only in one null clip', () => {
    const scenes = [
      (extra: Record<string, unknown>) => card({ ...extra, fill: grey }),
      (extra: Record<string, unknown>) => card({ ...extra, fill: grey }, 'symbol'),
      (extra: Record<string, unknown>) => [
        ...card({ ...extra, fill: grey }, 'symbol'),
        instance('i'),
      ],
    ];
    for (const scene of scenes) {
      const clipping = nodesOf(scene({}));
      const open = nodesOf(scene(OPEN));
      expect(open).toHaveLength(clipping.length);
      let opened = 0;
      open.forEach((node, index) => {
        const before = clipping[index]!;
        if (JSON.stringify(node) === JSON.stringify(before)) return;
        opened += 1;
        expect(before.kind === 'container' && before.clip).toMatchObject({ kind: 'rect' });
        expect(node).toEqual({ ...before, clip: null });
      });
      expect(opened).toBe(scene === scenes[2] ? 2 : 1);
    }
  });

  it('a toggle sends one container update for the frame and one for its instance', () => {
    const target = editorOf([...card({}, 'symbol'), instance('i')]);
    const renderer = new RecordingRenderer();
    target.attachRenderer(renderer);
    renderer.calls.length = 0;
    ok(target, setClip('f', false));
    const changes = renderer.calls.filter((call) => call.method === 'applyChanges');
    expect(changes).toHaveLength(1);
    expect(changes[0]!.result.status).toBe('applied');
    const input = changes[0]!.input;
    expect(input).toMatchObject({ inserted: [], removed: [], orders: [] });
    expect(input.updated.map((node) => node.kind === 'container' && node.clip)).toEqual([
      null,
      null,
    ]);
  });
});

describe('V84-A03 visual bounds', () => {
  it('an open frame reaches as far as its badge, a clipping one to its box', () => {
    expect(bounds(card())).toEqual(box(100, 100, 100, 100));
    expect(bounds(card(OPEN))).toEqual(box(100, 80, 120, 120));
  });

  it('a hidden child does not count, a shadow of the frame does', () => {
    const [f, a] = card(OPEN);
    expect(bounds([f!, { ...a!, visible: false }])).toEqual(box(100, 100, 100, 100));
    const shadow = {
      kind: 'dropShadow',
      color: { r: 0, g: 0, b: 0, a: 1 },
      offsetX: 10,
      offsetY: 0,
      radius: 0,
      visible: true,
    };
    const grown = bounds([{ ...f!, effects: [shadow] }, a!]);
    expect(grown.x + grown.width).toBeGreaterThanOrEqual(230);
  });

  it('a nested open frame passes its overhang on, a nested clipping one does not', () => {
    const nested = (extra: Record<string, unknown>) => [
      frame('o', 'p1', box(0, 0, 300, 90), ['f'], OPEN),
      { ...card(extra)[0]!, parent: 'o', frame: box(250, 0, 100, 50) },
      card()[1]!,
    ];
    expect(bounds(nested(OPEN), 'o')).toEqual(box(0, -20, 370, 110));
    expect(bounds(nested({}), 'o')).toEqual(box(0, 0, 350, 90));
  });

  it('turns with the frame', () => {
    const turned = bounds(card({ ...OPEN, rotation: Math.PI }));
    expect(turned.x).toBeCloseTo(80);
    expect(turned.y).toBeCloseTo(100);
    expect(turned.width).toBeCloseTo(120);
    expect(turned.height).toBeCloseTo(120);
  });

  it('an instance reaches as far as the badge its expansion places', () => {
    const symbol = card(OPEN, 'symbol').map((node) =>
      node.id === 'a' ? { ...node, constraints: { horizontal: 'scale', vertical: 'scale' } } : node,
    );
    const of = (extra: object, size = box(400, 100, 100, 100)) =>
      bounds([...symbol, instance('i', size, extra)], 'i');
    expect(of({})).toEqual(box(400, 80, 120, 120));
    expect(of({}, box(400, 100, 200, 100))).toEqual(box(400, 80, 240, 120));
    expect(of({ overrides: { a: { visible: false } } })).toEqual(box(400, 100, 100, 100));
    expect(of({ flipX: true })).toEqual(box(380, 80, 120, 120));
  });

  it('an open frame inside a component counts in its instance as in the component', () => {
    const nodes = (inner: Record<string, unknown>) => [
      { ...frame('f', 'p1', box(100, 100, 100, 100), ['g'], OPEN), type: 'symbol' },
      frame('g', 'f', box(50, 50, 50, 50), ['a'], inner),
      rect('a', 'g', box(40, 40, 40, 40)),
      instance('i'),
    ];
    expect(bounds(nodes(OPEN), 'i')).toEqual(box(400, 100, 130, 130));
    expect(bounds(nodes({}), 'i')).toEqual(box(400, 100, 100, 100));
  });

  it('an export is as large as the frame and its badge', () => {
    const area = (extra: Record<string, unknown>) => {
      const scene = editorOf(card(extra)).query({ type: 'exportScene', ids: ['f'] })!;
      return [scene.bounds.width, scene.bounds.height];
    };
    expect(area({})).toEqual([100, 100]);
    expect(area(OPEN)).toEqual([120, 120]);
  });

  it('a component made around an open frame, and a set of open components, hold the badge', () => {
    const target = editorOf([...card(OPEN), rect('b', 'p1', box(100, 150, 10, 10))]);
    const [symbol] = ok(target, { type: 'createSymbol', ids: ['f', 'b'] });
    expect(nodeIn(target, symbol!).frame).toEqual(box(100, 80, 120, 120));
    expect(clipOf(target, symbol!)).toBeUndefined();

    const two = editorOf([
      ...card(OPEN, 'symbol'),
      { ...frame('g', 'p1', box(300, 100, 50, 50), []), type: 'symbol' },
    ]);
    const [set] = ok(two, { type: 'combineAsVariants', ids: ['f', 'g'] });
    const around = nodeIn(two, set!).frame;
    expect(around.y).toBeLessThanOrEqual(80);
  });
});

describe('V84-A04 hits', () => {
  const OUT: PagePoint = { x: 210, y: 90 };
  const hit = (nodes: readonly Loose[], point = OUT) =>
    hitsAt(documentOf(nodes), 'p1', point, 1, noCustom);

  it('the badge is hit outside an open frame only', () => {
    expect(hit(card())).toEqual([]);
    expect(hit(card(OPEN))).toEqual(['a']);
  });

  it('a clipping frame above still hides it', () => {
    const inside = (extra: Record<string, unknown>) => [
      frame('o', 'p1', box(0, 0, 200, 300), ['f'], extra),
      { ...card(OPEN)[0]!, parent: 'o' },
      card()[1]!,
    ];
    expect(hit(inside({}))).toEqual([]);
    expect(hit(inside(OPEN))).toEqual(['a']);
  });

  it('a mask above still hides it', () => {
    const under = (extra: Record<string, unknown>) => {
      const { fill: _f, stroke: _s, ...plain } = frame('m', 'p1', box(0, 0, 215, 300), ['k', 'f']);
      void [_f, _s];
      const { cornerRadii: _c, ...mask } = rect('k', 'm', box(0, 0, 215, 300));
      void _c;
      return [
        { ...plain, type: 'maskGroup' } as Loose,
        {
          ...mask,
          type: 'path',
          path: {
            verbs: ['move', 'line', 'line', 'line', 'close'],
            points: [0, 0, 1, 0, 1, 1, 0, 1],
            fillRule: 'nonzero',
          },
        },
        { ...card(extra)[0]!, parent: 'm' },
        card()[1]!,
      ];
    };
    expect(hit(under(OPEN))).toEqual(['a']);
    expect(hit(under(OPEN), { x: 218, y: 90 })).toEqual([]);
    expect(hit(under({}))).toEqual([]);
  });

  it('an instance shows and hits what its component does', () => {
    const point = { x: 510, y: 90 };
    const nodes = (extra: Record<string, unknown>) => [...card(extra, 'symbol'), instance('i')];
    expect(hit(nodes({}), point)).toEqual([]);
    expect(hit(nodes(OPEN), point)).toEqual(['i']);
    const layer = (extra: Record<string, unknown>) =>
      instanceLayerAt(documentOf(nodes(extra)), 'p1', 'i', point, 1, noCustom);
    expect(layer({})).toBeNull();
    expect(layer(OPEN)).toBe('a');
  });

  it('the eyedropper reads the badge outside', () => {
    const color = (extra: Record<string, unknown>) =>
      editorOf(card(extra)).query({ type: 'sampleColor', point: OUT });
    expect(color(OPEN)).toMatchObject({ r: 0.5, g: 0.5, b: 0.5 });
    expect(color({})).not.toEqual(color(OPEN));
  });
});

describe('V84-A06 commands and edits', () => {
  it('sets and clears the field in one undo step each', () => {
    const target = editorOf(card());
    const start = depth(target);
    ok(target, setClip('f', false));
    expect(clipOf(target, 'f')).toBe(false);
    expect(depth(target)).toBe(start + 1);
    ok(target, setClip('f', true));
    expect('clipContent' in nodeIn(target, 'f')).toBe(false);
    ok(target, { type: 'undo' });
    expect(clipOf(target, 'f')).toBe(false);
  });

  it('setStyle sets it on the frames of a mixed selection', () => {
    const target = editorOf([...card(), rect('b', 'p1', box(0, 0, 10, 10))]);
    const start = depth(target);
    ok(target, { type: 'setStyle', ids: ['f', 'b'], style: { clipContent: false } });
    expect(clipOf(target, 'f')).toBe(false);
    expect('clipContent' in nodeIn(target, 'b')).toBe(false);
    expect(depth(target)).toBe(start + 1);
    ok(target, { type: 'setStyle', ids: ['f', 'b'], style: { clipContent: false } });
    expect(depth(target)).toBe(start + 1);
  });

  it('refuses other values and other nodes', () => {
    const target = editorOf(card());
    for (const value of [null, 'no', 0]) {
      expect(target.execute(setClip('f', value))).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path: '/nodes/f/clipContent',
      });
    }
    expect(target.execute(setClip('a', false))).toMatchObject({
      ok: false,
      code: 'editor.invalid-command',
      path: '/props/clipContent',
    });
    expect(
      target.execute({ type: 'setStyle', ids: ['a'], style: { clipContent: false } }),
    ).toMatchObject({ ok: false, code: 'editor.invalid-command', path: '/style/clipContent' });
  });

  it("the frame's own box is what is selected, as before", () => {
    expect(boundsOf(documentOf(card(OPEN)), ['f'])).toEqual(box(100, 100, 100, 100));
  });

  it('stays through copy, duplicate, page copy, resize and auto layout', () => {
    const target = editorOf(card(OPEN));
    ok(target, { type: 'copy', ids: ['f'] });
    expect(clipOf(target, ok(target, { type: 'paste' })[0]!)).toBe(false);
    expect(clipOf(target, ok(target, { type: 'duplicateNodes', ids: ['f'] })[0]!)).toBe(false);
    ok(target, { type: 'setFrames', frames: [{ id: 'f', frame: box(0, 0, 50, 50) }] });
    ok(target, { type: 'addAutoLayout', ids: ['f'] });
    expect((nodeIn(target, 'f') as { autoLayout?: object }).autoLayout).toBeDefined();
    expect(clipOf(target, 'f')).toBe(false);
    ok(target, { type: 'removeAutoLayout', ids: ['f'] });
    expect(clipOf(target, 'f')).toBe(false);
    ok(target, { type: 'duplicatePage', id: 'p1' });
    const document = documentIn(target);
    const copy = document.pages[1]!.children.map((id) => document.nodes[id]!);
    expect(copy.every((node) => (node as { clipContent?: false }).clipContent === false)).toBe(
      true,
    );
  });

  it('goes to the component made of one frame', () => {
    const target = editorOf(card(OPEN));
    ok(target, { type: 'createSymbol', ids: ['f'] });
    expect(nodeIn(target, 'f').type).toBe('symbol');
    expect(clipOf(target, 'f')).toBe(false);
  });

  it('goes to the frame a detached instance becomes, by all three ways', () => {
    const nodes = [...card(OPEN, 'symbol'), instance('i')];
    const byCommand = editorOf(nodes);
    ok(byCommand, { type: 'detachInstances', ids: ['i'] });
    expect(nodeIn(byCommand, 'i').type).toBe('frame');
    expect(clipOf(byCommand, 'i')).toBe(false);

    const byDelete = editorOf(nodes);
    ok(byDelete, { type: 'copy', ids: ['i'] });
    const copied = byDelete.query({ type: 'clipboard' }) as string;
    ok(byDelete, { type: 'deleteNodes', ids: ['f'] });
    expect(nodeIn(byDelete, 'i').type).toBe('frame');
    expect(clipOf(byDelete, 'i')).toBe(false);

    const byPaste = editorOf([rect('b', 'p1', box(0, 0, 10, 10))]);
    const [pasted] = ok(byPaste, { type: 'paste', text: copied });
    expect(nodeIn(byPaste, pasted!).type).toBe('frame');
    expect(clipOf(byPaste, pasted!)).toBe(false);
  });

  it('an open frame still counts as a clip level', () => {
    const chain = (levels: number, extra: Record<string, unknown>) =>
      Array.from({ length: levels }, (_, i) =>
        frame(
          `f${i}`,
          i === 0 ? 'p1' : `f${i - 1}`,
          box(0, 0, 10, 10),
          i === levels - 1 ? [] : [`f${i + 1}`],
          extra,
        ),
      );
    const least = (extra: Record<string, unknown>) => {
      for (let n = 1; n < 60; n += 1) {
        if (!validateDocument(rawDocument(chain(n, extra))).ok) return n;
      }
      return null;
    };
    const editorLimit = (extra: Record<string, unknown>) => {
      for (let n = 1; n < 60; n += 1) {
        const target = editorOf(chain(n, extra));
        const result = target.execute({
          type: 'createFrame',
          frame: box(0, 0, 5, 5),
          parent: `f${n - 1}`,
        });
        if (!result.ok) return n;
      }
      return null;
    };
    expect(least(OPEN)).toBe(least({}));
    expect(editorLimit({})).not.toBeNull();
    expect(editorLimit(OPEN)).toBe(editorLimit({}));
  });
});
