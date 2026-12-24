import { parseDocument, serializeDocument, validateDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type DocumentCommand,
  type Editor,
  type PagePoint,
} from '../../packages/editor-core/src/index.js';
import { boundsOf, hitsAt, paintHitAt } from '../../packages/editor-core/src/hit-test.js';
import {
  fillOutline,
  projectPage,
  rectangleOutline,
} from '../../packages/editor-core/src/projector.js';
import { backdropColor } from '../../apps/next-host/src/v25-text-colour-default.js';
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

// V-87 contract (docs/plans/viz-v87-frame-corners-contract.md): V87-A01, A02 (through the editor),
// A06 to A08 and the SVG part of A10. The renderer's part is in v87-rounded-clip.test.ts, the panel
// (A09) in v87-corner-panel.test.ts.

type Radii = readonly [number, number, number, number];
const ROUND = { cornerRadii: [10, 20, 30, 40] };
const noCustom = () => null;
const grey = { r: 0.5, g: 0.5, b: 0.5, a: 1 };
const black = { r: 0, g: 0, b: 0, a: 1 };
const stroke = (extra: object = {}) => ({
  color: black,
  width: 4,
  cap: 'butt',
  join: 'round',
  miterLimit: 4,
  dash: null,
  ...extra,
});

/** A 100 × 100 card at (100, 100) with a child over its whole box. */
const card = (extra: Record<string, unknown> = {}, type = 'frame'): Loose[] => [
  { ...frame('f', 'p1', box(100, 100, 100, 100), ['a'], { fill: grey, ...extra }), type },
  rect('a', 'f', box(0, 0, 100, 100)),
];
/** The card without its child, so that its background is hit. */
const empty = (extra: Record<string, unknown> = {}, type = 'frame'): Loose[] => [
  { ...card(extra, type)[0]!, children: [] },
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

const radiiOf = (target: Editor, id: string) =>
  (nodeIn(target, id) as { cornerRadii?: Radii }).cornerRadii;
const bindingOf = (target: Editor, id: string) =>
  (nodeIn(target, id) as { bindings?: { cornerRadius?: unknown } }).bindings?.cornerRadius;
const depth = (target: Editor) => target.getSnapshot().history.undoDepth;
const setRadii = (id: string, cornerRadii: unknown): DocumentCommand =>
  ({ type: 'setNodeProps', id, props: { cornerRadii } }) as DocumentCommand;

describe('V87-A01 cornerRadii in the document', () => {
  it('round-trips on a frame and a symbol, written after clipContent', () => {
    for (const type of ['frame', 'symbol']) {
      const written = serializeDocument(
        documentOf(card({ ...ROUND, clipContent: false, locked: true }, type)),
      );
      expect(written.replaceAll(/\s/gu, '')).toContain(
        '"clipContent":false,"cornerRadii":[10,20,30,40],"locked":true',
      );
      const parsed = parseDocument(written);
      expect(parsed.ok && serializeDocument(parsed.document)).toBe(written);
    }
  });

  it('drops four zeros, so a square frame is written as before', () => {
    expect(serializeDocument(documentOf(card({ cornerRadii: [0, 0, 0, 0] })))).toBe(
      serializeDocument(documentOf(card())),
    );
  });

  it('refuses other values with the code and path of a rectangle', () => {
    for (const value of [null, 4, [1, 2, 3], [1, 2, 3, 4, 5], [1, -1, 0, 0], ['1', 0, 0, 0]]) {
      const onFrame = validateDocument(rawDocument(card({ cornerRadii: value })));
      const onRect = validateDocument(
        rawDocument([rect('f', 'p1', box(0, 0, 10, 10), { cornerRadii: value })]),
      );
      expect(onFrame.ok).toBe(false);
      expect(onFrame).toEqual(onRect);
    }
  });

  it('refuses the key on every other type', () => {
    const others: Loose[][] = [
      [text('x', 'p1', box(0, 0, 10, 20), 'x', ROUND)],
      [...card({}, 'symbol'), instance('x', undefined, ROUND)],
      [
        { ...frame('x', 'p1', box(0, 0, 90, 90), ['v'], ROUND), type: 'symbolSet' },
        { ...frame('v', 'x', box(0, 0, 9, 9), []), type: 'symbol', variant: { Kind: 'One' } },
      ],
    ];
    for (const nodes of others) {
      expect(validateDocument(rawDocument(nodes))).toMatchObject({ ok: false });
      const plain = nodes.map(({ ...node }) => {
        if (node.id === 'x') delete node.cornerRadii;
        return node;
      });
      expect(validateDocument(rawDocument(plain))).toMatchObject({ ok: true });
    }
  });

  it('refuses it in a clipboard fragment before v8 on a frame, not on a rectangle', () => {
    const older = (nodes: readonly Loose[], id: string) => {
      const target = editorOf(nodes);
      ok(target, { type: 'copy', ids: [id] });
      const copied = target.query({ type: 'clipboard' }) as string;
      const before = copied.replace('"schemaVersion":8,', '"schemaVersion":7,');
      expect(before).not.toBe(copied);
      return target.execute({ type: 'paste', text: before });
    };
    expect(older(card(ROUND), 'f')).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: expect.stringMatching(/cornerRadii$/u) as string,
    });
    const round = older([rect('r', 'p1', box(0, 0, 50, 50), ROUND)], 'r');
    expect(round.ok).toBe(true);
  });

  it('S4: a variable drives the radii of a frame, also through 0', () => {
    const target = editorOf(card());
    const create = (value: number) =>
      ok(target, {
        type: 'createVariable',
        name: `r${value}`,
        kind: 'number',
        value,
      })[0]!;
    const zero = create(0);
    const bind = (id: string) =>
      ok(target, {
        type: 'bindProperty',
        ids: ['f'],
        key: 'cornerRadius',
        ref: { variable: id },
      });
    bind(zero);
    expect('cornerRadii' in nodeIn(target, 'f')).toBe(false);
    expect(bindingOf(target, 'f')).toEqual({ variable: zero });
    const steps = depth(target);
    bind(zero);
    expect(depth(target)).toBe(steps);

    const six = create(6);
    bind(six);
    expect(radiiOf(target, 'f')).toEqual([6, 6, 6, 6]);
    const mode = target.getSnapshot().document.variables!.mode;
    const set = (value: number) =>
      ok(target, { type: 'updateVariable', id: six, values: { [mode]: value } });
    set(0);
    expect('cornerRadii' in nodeIn(target, 'f')).toBe(false);
    expect(bindingOf(target, 'f')).toEqual({ variable: six });
    set(9);
    expect(radiiOf(target, 'f')).toEqual([9, 9, 9, 9]);
    ok(target, setRadii('f', [1, 9, 9, 9]));
    expect(bindingOf(target, 'f')).toBeUndefined();
  });
});

describe('V87-A06 projection', () => {
  const sceneOf = (nodes: readonly Loose[]) => projectPage(documentOf(nodes), 'p1', noCustom).nodes;
  const clipIn = (nodes: readonly Loose[], id = 'f') => {
    const node = sceneOf(nodes).get(`${id}/content`) ?? [...sceneOf(nodes).values()][1]!;
    return node.kind === 'container' ? node.clip : undefined;
  };
  const drawnRadii = (nodes: readonly Loose[]) =>
    [...sceneOf(nodes).values()].flatMap((node) =>
      node.kind === 'primitive' && node.geometry.kind === 'rectangle'
        ? [node.geometry.cornerRadii]
        : [],
    );

  it('R1: a clipping frame rounds its clip and nothing else', () => {
    for (const type of ['frame', 'symbol']) {
      const square = [...sceneOf(card({}, type)).values()];
      const round = [...sceneOf(card(ROUND, type)).values()];
      const differing = round.filter((node, i) => {
        return JSON.stringify(node) !== JSON.stringify(square[i]);
      });
      expect(round).toHaveLength(square.length);
      expect(differing).toHaveLength(1);
      expect(differing[0]).toMatchObject({
        clip: { kind: 'rect', width: 100, height: 100, cornerRadii: [10, 20, 30, 40] },
      });
    }
    expect(clipIn(card())).toEqual({ kind: 'rect', x: 0, y: 0, width: 100, height: 100 });
  });

  it('R2: an open frame rounds its background instead', () => {
    const open = { ...ROUND, clipContent: false };
    expect(clipIn(card(open))).toBeNull();
    expect(drawnRadii(empty(open))).toEqual([[10, 20, 30, 40]]);
    expect(drawnRadii(empty(ROUND))).toEqual([[0, 0, 0, 0]]);
  });

  it('R3: the border is drawn as a rectangle of the same size and radii draws it', () => {
    for (const extra of [{}, { join: 'miter' }, { align: 'inside' }, { align: 'outside' }]) {
      const border = [...sceneOf(empty({ ...ROUND, fill: null, stroke: stroke(extra) })).values()]
        .filter((node) => node.kind !== 'container')
        .at(-1)!;
      const alone = [
        ...sceneOf([
          rect('r', 'p1', box(0, 0, 100, 100), { ...ROUND, fill: null, stroke: stroke(extra) }),
        ]).values(),
      ].at(-1)!;
      expect(border).toMatchObject({
        kind: alone.kind,
        geometry: (alone as { geometry: object }).geometry,
        style: (alone as { style: object }).style,
      });
    }
  });

  it('R3: every border of a frame, a component and an instance follows the corners (V-86)', () => {
    const strokes = { stroke: stroke(), moreStrokes: [stroke({ width: 2, align: 'outside' })] };
    const nodes = [...empty({ ...ROUND, fill: null, ...strokes }, 'symbol'), instance('i')];
    const borders = [...sceneOf(nodes).values()].filter((node) => node.kind !== 'container');
    expect(borders).toHaveLength(4);
    const outline = rectangleOutline(100, 100, [10, 20, 30, 40]);
    for (const border of borders) {
      if (border.kind === 'path') expect(border.geometry).toEqual(outline);
      else expect(border).toMatchObject({ geometry: { cornerRadii: [10, 20, 30, 40] } });
    }
  });

  it('R3: with an outside border the background is a rounded outline below the content', () => {
    const nodes = [...sceneOf(empty({ ...ROUND, stroke: stroke({ align: 'outside' }) })).values()];
    const paths = nodes.filter((node) => node.kind === 'path');
    expect(paths).toHaveLength(2);
    for (const path of paths) {
      expect(path.parentId).toBe('f');
      expect(path).toMatchObject({ geometry: rectangleOutline(100, 100, [10, 20, 30, 40]) });
    }
  });

  it('R6: an opaque outside border covers the edge of the clip, and only such a border', () => {
    const clipOf = (extra: object, more: object = {}) =>
      clipIn(card({ ...ROUND, stroke: stroke({ width: 8, align: 'outside', ...extra }), ...more }));
    const edge = { kind: 'rect', x: 0, y: 0, width: 100, height: 100 };
    const grown = { kind: 'rect', x: -4, y: -4, width: 108, height: 108 };
    expect(clipOf({})).toEqual({ ...grown, cornerRadii: [14, 24, 34, 44] });
    // A square corner stays inside the border whatever its join.
    expect(clipOf({ join: 'bevel' }, { cornerRadii: [10, 0, 0, 0] })).toEqual({
      ...grown,
      cornerRadii: [14, 4, 4, 4],
    });
    // Any one of several strokes does, and the widest counts.
    const thin = { moreStrokes: [stroke({ width: 2, align: 'outside' })] };
    expect(clipOf({}, thin)).toMatchObject(grown);
    const wide = { moreStrokes: [stroke({ width: 12, align: 'outside' })] };
    expect(clipOf({}, wide)).toMatchObject({ x: -6, width: 112 });
    const glass = { ...black, a: 0.5 };
    const clear = { moreStrokes: [stroke({ width: 12, align: 'outside', color: glass })] };
    expect(clipOf({}, clear)).toMatchObject(grown);
    const kept = { ...edge, cornerRadii: ROUND.cornerRadii };
    for (const extra of [
      { align: 'inside' },
      { color: { ...black, a: 0.5 } },
      { dash: { pattern: [4, 4], phase: 0 } },
    ]) {
      expect(clipOf(extra), JSON.stringify(extra)).toEqual(kept);
    }
    expect(clipIn(card({ ...ROUND, stroke: stroke({ width: 8 }) }))).toEqual(kept);
    // A square frame draws as before V-87.
    expect(clipIn(card({ stroke: stroke({ width: 8, align: 'outside' }) }))).toEqual(edge);
  });

  it('R6: an edit of the border moves the clip, for a component and its instance', () => {
    const outside = stroke({ width: 8, align: 'outside' });
    const target = editorOf([...card({ ...ROUND, stroke: outside }, 'symbol'), instance('i')]);
    const renderer = new RecordingRenderer();
    target.attachRenderer(renderer);
    const clips = (style: object) => {
      renderer.calls.length = 0;
      ok(target, { type: 'setStyle', ids: ['f'], style });
      return renderer.calls
        .filter((call) => call.method === 'applyChanges')
        .flatMap(({ input }) => input.updated)
        .flatMap((node) =>
          node.kind === 'container' && node.clip?.kind === 'rect' ? [node.clip.x] : [],
        );
    };
    expect(clips({ stroke: { width: 4 } })).toEqual([-2, -2]);
    expect(clips({ stroke: { color: { ...black, a: 0.5 } } })).toEqual([0, 0]);
  });

  it('S3: the drawn radii fit the box, the stored ones stay', () => {
    const nodes = card({ cornerRadii: [150, 50, 0, 0] });
    expect(clipIn(nodes)).toMatchObject({ cornerRadii: [75, 25, 0, 0] });
    expect(radiiOf(editorOf(nodes), 'f')).toEqual([150, 50, 0, 0]);
  });

  it('S2: an instance draws the radii of its source, unscaled, clamped in its own box', () => {
    const clip = (bounds: ReturnType<typeof box>, extra: object = {}) => {
      const scene = sceneOf([...card(ROUND, 'symbol'), instance('i', bounds, extra)]);
      const node = [...scene.values()].find(
        ({ parentId, kind }) => parentId === 'i' && kind === 'container',
      )!;
      return (node as { clip: { cornerRadii?: Radii } }).clip.cornerRadii;
    };
    expect(clip(box(400, 100, 200, 200))).toEqual([10, 20, 30, 40]);
    expect(clip(box(400, 100, 100, 100), { flipX: true })).toEqual([20, 10, 40, 30]);
    expect(clip(box(400, 100, 100, 100), { flipY: true })).toEqual([40, 30, 20, 10]);
    const small = clip(box(400, 100, 35, 200))!;
    small.forEach((radius, i) => expect(radius).toBeCloseTo(ROUND.cornerRadii[i]! / 2));
  });

  it('S2: a rounded frame inside a flipped instance swaps its corners', () => {
    const scene = sceneOf([
      { ...frame('f', 'p1', box(100, 100, 100, 100), ['g']), type: 'symbol' },
      frame('g', 'f', box(0, 0, 90, 90), [], ROUND),
      instance('i', undefined, { flipX: true }),
    ]);
    const clips = [...scene.values()].flatMap((node) =>
      node.kind === 'container' && node.clip?.kind === 'rect' && node.clip.cornerRadii !== undefined
        ? [node.clip.cornerRadii]
        : [],
    );
    expect(clips).toEqual([
      [10, 20, 30, 40],
      [20, 10, 40, 30],
    ]);
  });
});

describe('V87-A02 a radius edit reaches the renderer', () => {
  it('as one container update for a borderless frame, and one for its instance', () => {
    const target = editorOf([...card({}, 'symbol'), instance('i')]);
    const renderer = new RecordingRenderer();
    target.attachRenderer(renderer);
    const edit = (radii: Radii) => {
      renderer.calls.length = 0;
      ok(target, setRadii('f', radii));
      const changes = renderer.calls.filter((call) => call.method === 'applyChanges');
      expect(changes).toHaveLength(1);
      expect(changes[0]!.result.status).toBe('applied');
      expect(changes[0]!.input).toMatchObject({ inserted: [], removed: [], orders: [] });
      return changes[0]!.input.updated.map((node) => node.kind === 'container' && node.clip);
    };
    const clip = { kind: 'rect', x: 0, y: 0, width: 100, height: 100 };
    expect(edit([8, 8, 8, 8])).toEqual([
      { ...clip, cornerRadii: [8, 8, 8, 8] },
      { ...clip, cornerRadii: [8, 8, 8, 8] },
    ]);
    expect(edit([8, 8, 8, 9])).toHaveLength(2);
    expect(edit([0, 0, 0, 0])).toEqual([clip, clip]);
  });
});

describe('V87-A07 hits', () => {
  const big = { cornerRadii: [50, 0, 0, 0] };
  const CORNER: PagePoint = { x: 105, y: 105 };
  const INSIDE: PagePoint = { x: 130, y: 130 };
  const hit = (nodes: readonly Loose[], point: PagePoint, zoom = 1) =>
    hitsAt(documentOf(nodes), 'p1', point, zoom, noCustom);

  it('the background and the content are missed in the cut corner', () => {
    expect(hit(empty(), CORNER)).toEqual(['f']);
    expect(hit(empty(big), CORNER)).toEqual([]);
    expect(hit(empty(big), INSIDE)).toEqual(['f']);
    expect(hit(card(big), CORNER)).toEqual([]);
    expect(hit(card(big), INSIDE)).toEqual(['a', 'f']);
    // The other corners are square.
    expect(hit(card(big), { x: 197, y: 197 })).toEqual(['a', 'f']);
  });

  it('the eyedropper reads what lies behind the corner', () => {
    const nodes = [rect('back', 'p1', box(0, 0, 300, 300)), ...empty(big)];
    const read = (point: PagePoint) =>
      paintHitAt(documentOf(nodes), 'p1', point, 1, noCustom)?.node.id;
    expect(read(CORNER)).toBe('back');
    expect(read(INSIDE)).toBe('f');
  });

  it('what lies behind the corner is hit there', () => {
    const nodes = [rect('back', 'p1', box(0, 0, 300, 300)), ...card(big)];
    expect(hit(nodes, CORNER)).toEqual(['back']);
  });

  it('an open frame still shows its content there, not its background', () => {
    expect(hit(card({ ...big, clipContent: false }), CORNER)).toEqual(['a']);
  });

  it('a nested frame, an instance and a turned frame are cut too', () => {
    const nested = [
      frame('o', 'p1', box(100, 100, 200, 200), ['f'], big),
      { ...card()[0]!, parent: 'o', frame: box(0, 0, 100, 100) },
      card()[1]!,
    ];
    expect(hit(nested, CORNER)).toEqual([]);
    expect(hit(nested, INSIDE)).toEqual(['a', 'f']);
    const placed = [...card(big, 'symbol'), instance('i')];
    expect(hit(placed, { x: 405, y: 105 })).toEqual([]);
    expect(hit(placed, { x: 430, y: 130 })).toContain('i');
    const flipped = [...card(big, 'symbol'), instance('i', undefined, { flipX: true })];
    expect(hit(flipped, { x: 405, y: 105 })).toContain('i');
    expect(hit(flipped, { x: 495, y: 105 })).toEqual([]);
    const turned = card({ ...big, rotation: Math.PI / 2 });
    expect(hit(turned, CORNER)).toEqual(['a', 'f']);
    expect(hit(turned, { x: 195, y: 105 })).toEqual([]);
  });

  it('the border is hit along the curve, on the side it lies', () => {
    // The curve's middle is 50 - 50/√2 = 14.6 from both edges.
    const at = (inward: number): PagePoint => ({
      x: 100 + 14.64 + inward / Math.SQRT2,
      y: 100 + 14.64 + inward / Math.SQRT2,
    });
    const border = (align?: string) =>
      empty({ ...big, fill: null, stroke: stroke({ width: 12, ...(align && { align }) }) });
    const near = 4 / 8;
    expect(hit(border(), at(5), 8)).toEqual(['f']);
    expect(hit(border(), at(-5), 8)).toEqual(['f']);
    expect(hit(border(), at(8), 8)).toEqual([]);
    expect(hit(border('inside'), at(11), 8)).toEqual(['f']);
    expect(hit(border('inside'), at(-near - 1), 8)).toEqual([]);
    expect(hit(border('outside'), at(-11), 8)).toEqual(['f']);
    expect(hit(border('outside'), at(near + 1), 8)).toEqual([]);
    expect(hit(border(), { x: 101, y: 101 }, 8)).toEqual([]);
  });

  it('E5: the studio reads the text colour only inside the outline', () => {
    const colour = (nodes: readonly Loose[], point: PagePoint) =>
      backdropColor(documentOf(nodes), 'p1', point);
    expect(colour(empty(big), INSIDE)).toEqual(grey);
    expect(colour(empty(big), CORNER)).not.toEqual(grey);
    expect(colour(empty(), CORNER)).toEqual(grey);
    const round = [rect('r', 'p1', box(100, 100, 100, 100), big)];
    expect(colour(round, CORNER)).not.toEqual(grey);
    expect(colour(round, INSIDE)).toEqual(grey);
  });

  it("E6: the crop overlay's outline is the rounded one", () => {
    const node = documentOf(empty(ROUND)).nodes.f!;
    expect(fillOutline(node as Parameters<typeof fillOutline>[0], noCustom)).toEqual(
      rectangleOutline(100, 100, [10, 20, 30, 40]),
    );
  });
});

describe('V87-A08 commands and edits', () => {
  it('sets and clears the radii in one undo step each, and none without a change', () => {
    const target = editorOf(card());
    const start = depth(target);
    // As for a rectangle, `setStyle` records no step without a change.
    ok(target, { type: 'setStyle', ids: ['f'], style: { cornerRadii: [0, 0, 0, 0] } });
    expect(depth(target)).toBe(start);
    ok(target, setRadii('f', [1, 2, 3, 4]));
    expect(radiiOf(target, 'f')).toEqual([1, 2, 3, 4]);
    expect(depth(target)).toBe(start + 1);
    ok(target, setRadii('f', [0, 0, 0, 0]));
    expect('cornerRadii' in nodeIn(target, 'f')).toBe(false);
    ok(target, { type: 'undo' });
    expect(radiiOf(target, 'f')).toEqual([1, 2, 3, 4]);
  });

  it('setStyle sets them on the frames and rectangles of a selection in one step', () => {
    const target = editorOf([...card(), text('t', 'p1', box(0, 0, 10, 20), 'x')]);
    const start = depth(target);
    const cornerRadii: Radii = [5, 5, 5, 5];
    ok(target, { type: 'setStyle', ids: ['f', 'a', 't'], style: { cornerRadii } });
    expect(radiiOf(target, 'f')).toEqual(cornerRadii);
    expect(radiiOf(target, 'a')).toEqual(cornerRadii);
    expect('cornerRadii' in nodeIn(target, 't')).toBe(false);
    expect(depth(target)).toBe(start + 1);
    ok(target, { type: 'setStyle', ids: ['f', 'a'], style: { cornerRadii } });
    expect(depth(target)).toBe(start + 1);
  });

  it('refuses bad values and other nodes', () => {
    const target = editorOf([...card({}, 'symbol'), instance('i')]);
    expect(target.execute(setRadii('f', [1, 2, 3, -4]))).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: '/nodes/f/cornerRadii/3',
    });
    expect(target.execute(setRadii('i', [1, 1, 1, 1]))).toMatchObject({
      ok: false,
      code: 'editor.invalid-command',
      path: '/props/cornerRadii',
    });
    expect(
      target.execute({ type: 'setStyle', ids: ['i'], style: { cornerRadii: [1, 1, 1, 1] } }),
    ).toMatchObject({ ok: false, code: 'editor.invalid-command', path: '/style/cornerRadii' });
  });

  it('E2: the box is what is selected, and a cut corner still takes a new node', () => {
    const nodes = empty({ cornerRadii: [50, 50, 50, 50] });
    expect(boundsOf(documentOf(nodes), ['f'])).toEqual(box(100, 100, 100, 100));
    const target = createEditor({
      document: JSON.parse(JSON.stringify(documentOf(nodes))) as unknown,
      ids: createCounterIdSource('n'),
      adoptIntoFrames: true,
    });
    ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
    ok(target, { type: 'setTool', tool: 'rectangle' });
    for (const [kind, x] of [
      ['pointerdown', 102],
      ['pointermove', 140],
      ['pointerup', 140],
    ] as const) {
      const modifiers = { shift: false, alt: false, meta: false, ctrl: false };
      ok(target, { type: 'input', event: { kind, point: { x, y: x }, modifiers } });
    }
    expect(nodeIn(target, target.getSnapshot().selection[0]!)).toMatchObject({
      type: 'rectangle',
      parent: 'f',
    });
  });

  it('E3: stays through copy, duplicate, page copy, resize and auto layout', () => {
    const target = editorOf(card(ROUND));
    const kept = (id: string) => expect(radiiOf(target, id)).toEqual(ROUND.cornerRadii);
    ok(target, { type: 'copy', ids: ['f'] });
    kept(ok(target, { type: 'paste' })[0]!);
    kept(ok(target, { type: 'duplicateNodes', ids: ['f'] })[0]!);
    ok(target, { type: 'setFrames', frames: [{ id: 'f', frame: box(0, 0, 50, 50) }] });
    kept('f');
    ok(target, { type: 'addAutoLayout', ids: ['f'] });
    kept('f');
    ok(target, { type: 'removeAutoLayout', ids: ['f'] });
    kept('f');
    ok(target, { type: 'duplicatePage', id: 'p1' });
    const { document } = target.getSnapshot();
    for (const id of document.pages[1]!.children) kept(id);
    ok(target, { type: 'createSymbol', ids: ['f'] });
    expect(nodeIn(target, 'f').type).toBe('symbol');
    kept('f');
  });

  it('E3: a flip swaps the corners of the frame and of a frame in it', () => {
    const target = editorOf([
      frame('o', 'p1', box(0, 0, 200, 200), ['f'], ROUND),
      { ...empty(ROUND)[0]!, parent: 'o', frame: box(10, 10, 50, 50) },
    ]);
    ok(target, { type: 'flipNodes', ids: ['o'], axis: 'horizontal' });
    expect(radiiOf(target, 'o')).toEqual([20, 10, 40, 30]);
    expect(radiiOf(target, 'f')).toEqual([20, 10, 40, 30]);
    ok(target, { type: 'flipNodes', ids: ['o'], axis: 'vertical' });
    expect(radiiOf(target, 'o')).toEqual([30, 40, 10, 20]);
  });

  it('E3: a detached instance keeps them as drawn before clamping, by all three ways', () => {
    const small = box(400, 100, 30, 30);
    for (const [extra, expected] of [
      [ROUND, [20, 10, 40, 30]],
      [{}, undefined],
    ] as const) {
      const nodes = [...card(extra, 'symbol'), instance('i', small, { flipX: true })];
      const byCommand = editorOf(nodes);
      ok(byCommand, { type: 'detachInstances', ids: ['i'] });
      expect(radiiOf(byCommand, 'i')).toEqual(expected);
      expect('cornerRadii' in nodeIn(byCommand, 'i')).toBe(expected !== undefined);

      const byDelete = editorOf(nodes);
      ok(byDelete, { type: 'copy', ids: ['i'] });
      const copied = byDelete.query({ type: 'clipboard' }) as string;
      ok(byDelete, { type: 'deleteNodes', ids: ['f'] });
      expect(radiiOf(byDelete, 'i')).toEqual(expected);

      const byPaste = editorOf([rect('b', 'p1', box(0, 0, 10, 10))]);
      const [pasted] = ok(byPaste, { type: 'paste', text: copied });
      expect(nodeIn(byPaste, pasted!).type).toBe('frame');
      expect(radiiOf(byPaste, pasted!)).toEqual(expected);
    }
  });

  it('E4: a copied style carries the radii between frames, components and rectangles', () => {
    const paste = (nodes: readonly Loose[], from: string, to: string) => {
      const target = editorOf(nodes);
      ok(target, { type: 'copyStyle', id: from });
      ok(target, { type: 'pasteStyle', ids: [to] });
      return radiiOf(target, to);
    };
    const round = rect('r', 'p1', box(0, 0, 50, 50), { cornerRadii: [1, 2, 3, 4] });
    expect(paste([...card(), round], 'r', 'f')).toEqual([1, 2, 3, 4]);
    expect(paste([...card(ROUND), round], 'f', 'r')).toEqual(ROUND.cornerRadii);
    expect(paste([...card(), round], 'f', 'r')).toEqual([0, 0, 0, 0]);
    const placed = [...card(ROUND, 'symbol'), instance('i', undefined, { flipX: true }), round];
    expect(paste(placed, 'i', 'r')).toEqual([20, 10, 40, 30]);
    expect(paste(placed, 'r', 'i')).toBeUndefined();
    const square = rect('q', 'p1', box(0, 0, 50, 50));
    expect(paste([...card(ROUND), square], 'q', 'f')).toBeUndefined();
  });

  it('E3 and E4: a radius binding goes along with a copied style and a detach', () => {
    const target = editorOf([
      ...card({}, 'symbol'),
      instance('i'),
      rect('r', 'p1', box(0, 0, 50, 50)),
    ]);
    const [variable] = ok(target, {
      type: 'createVariable',
      name: 'Radius',
      kind: 'number',
      value: 12,
    });
    const ref = { variable: variable! };
    ok(target, { type: 'bindProperty', ids: ['f'], key: 'cornerRadius', ref });
    ok(target, { type: 'copyStyle', id: 'i' });
    ok(target, { type: 'pasteStyle', ids: ['r'] });
    ok(target, { type: 'detachInstances', ids: ['i'] });
    for (const id of ['f', 'i', 'r']) {
      expect(nodeIn(target, id), id).toMatchObject({
        cornerRadii: [12, 12, 12, 12],
        bindings: { cornerRadius: ref },
      });
    }
    const { mode } = target.query({ type: 'document' }).variables!;
    ok(target, { type: 'updateVariable', id: variable!, values: { [mode]: 0 } });
    expect(['f', 'i', 'r'].map((id) => radiiOf(target, id))).toEqual([
      undefined,
      undefined,
      [0, 0, 0, 0],
    ]);
  });
});

describe('V87-A10 exports', () => {
  it('the export scene holds the outline of a rounded clip only', () => {
    const containers = (nodes: readonly Loose[]) => {
      const scene = editorOf(nodes).query({ type: 'exportScene', ids: ['f'] })!;
      return [...scene.nodes.values()].filter(
        (node) => node.kind === 'container' && node.clip !== null,
      );
    };
    expect(containers(card())[0]).not.toHaveProperty('clipOutline');
    expect(containers(card(ROUND))[0]).toMatchObject({
      clipOutline: rectangleOutline(100, 100, [10, 20, 30, 40]),
    });
  });

  it('the SVG clips with a path for a rounded frame and with a rect for a square one', () => {
    const svg = (nodes: readonly Loose[]) =>
      editorOf(nodes).query({ type: 'exportSvg', ids: ['f'] })!;
    const clip = (markup: string) => /<clipPath[^>]*>(.*?)<\/clipPath>/u.exec(markup)?.[1];
    expect(clip(svg(card()))).toBe('<rect x="0" y="0" width="100" height="100"/>');
    expect(clip(svg(card(ROUND)))).toMatch(/^<path d="M10 0L80 0C[^"]*Z"\/>$/u);
  });
});
