import {
  createCounterIdSource,
  createEditor,
  strokeBand,
  type Command,
  type DocumentV8,
  type Fill,
  type Stroke,
} from '@vector-studio/editor-core';
import type { RenderNodeSnapshot } from '@vector-studio/contracts';
import { parseDocument, serializeDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { leafSceneCount } from '../../packages/editor-core/src/fills.js';
import {
  expandedId,
  fillLeafId,
  frameBackgroundId,
  frameBorderId,
  frameContentId,
  projectPage,
  strokeLeafId,
} from '../../packages/editor-core/src/projector.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
import { build, instance, symbol } from '../support/v122-nested.js';
import { box, drawn, solid } from '../support/v122-properties.js';
import { four, random, sided } from '../support/v167-band.js';

// V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), V167-A03: what a sided stroke
// projects as (section 5).

type Specs = Parameters<typeof build>[0];
const docOf = (nodes: Specs) => JSON.parse(JSON.stringify(build(nodes))) as DocumentV8;
const scene = (document: DocumentV8) => {
  const { nodes, invalid } = projectPage(
    document,
    'page-1',
    () => null,
    new Set(),
    undefined,
    new ExpansionCache(),
    undefined,
    undefined,
    false,
    true,
  );
  expect(invalid).toEqual([]);
  return nodes;
};
const childrenOf = (nodes: ReadonlyMap<string, RenderNodeSnapshot>, id: string) => {
  const node = nodes.get(id)!;
  return node.kind === 'container' ? node.children : null;
};

const RED = { r: 1, g: 0, b: 0, a: 1 };
const LINEAR = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
  ],
  spread: 'pad',
} as const;
const FRAME = box(10, 20, 100, 60);
const SIZE = { width: 100, height: 60 };
const RADII = [12, 0, 30, 6] as const;
const SIDES = four(8, 2, 0, 4);
/** What a sided stroke projects as. */
const band = (stroke: Stroke, radii: readonly number[] = RADII, size = SIZE) => ({
  kind: 'path',
  geometry: strokeBand(size, radii as never, stroke),
  style: { fill: stroke.color, stroke: null },
});

describe('V167-A03 a rectangle (K1 to K3)', () => {
  const rect = (more: object) =>
    scene(docOf({ r: { frame: FRAME, cornerRadii: RADII, fills: solid(1, 0, 0), ...more } }));

  it('is a container of its fill and its band', () => {
    const stroke = sided(SIDES);
    const nodes = rect({ stroke, opacity: 0.5 });
    expect(childrenOf(nodes, 'r')).toEqual([fillLeafId('r', 0), strokeLeafId('r')]);
    expect(nodes.get('r')).toMatchObject({ opacity: 0.5 });
    expect(nodes.get(strokeLeafId('r'))).toMatchObject({
      parentId: 'r',
      opacity: 1,
      ...band(stroke),
    });
    expect(nodes.get(fillLeafId('r', 0))).toMatchObject({
      ...{ kind: 'primitive', style: { fill: RED, stroke: null } },
    });
  });

  it('has the leaves of its fills and strokes in paint order', () => {
    const stroke = sided(SIDES);
    const plain = sided(undefined, { join: 'round', width: 6 });
    expect(childrenOf(rect({ stroke, fills: [] }), 'r')).toEqual([strokeLeafId('r')]);
    const fills = [...solid(1, 0, 0), ...solid(0, 1, 0)];
    expect(childrenOf(rect({ stroke, fills }), 'r')).toEqual([
      ...[fillLeafId('r', 0), fillLeafId('r', 1), strokeLeafId('r')],
    ]);
    for (const [first, second] of [
      [stroke, plain],
      [plain, stroke],
    ] as const) {
      const nodes = rect({ stroke: first, moreStrokes: [second] });
      const [low, high] = [strokeLeafId('r', 0), strokeLeafId('r', 1)];
      expect(childrenOf(nodes, 'r')).toEqual([fillLeafId('r', 0), low, high]);
      expect(nodes.get(first === stroke ? low : high)).toMatchObject(band(stroke));
      expect(nodes.get(first === stroke ? high : low)).toMatchObject({
        ...{ kind: 'primitive', style: { fill: null, stroke: { width: 6 } } },
      });
    }
  });

  it('draws the fill as the outline beside a position, and writes no position', () => {
    for (const align of ['inside', 'outside'] as const) {
      const stroke = sided(SIDES, { align });
      const nodes = rect({ stroke });
      expect(nodes.get(fillLeafId('r', 0))!.kind).toBe('path');
      expect(nodes.get(strokeLeafId('r'))).toMatchObject(band(stroke));
      expect(JSON.stringify([...nodes.values()])).not.toContain('"align"');
    }
  });

  it('composes the paint in the box, as a fill’s', () => {
    const nodes = rect({
      stroke: sided(SIDES, { color: LINEAR }),
      fills: [{ ...solid(1, 0, 0)[0], paint: LINEAR }],
    });
    const paint = (id: string) => (nodes.get(id) as { style?: { fill?: unknown } }).style?.fill;
    expect(paint(strokeLeafId('r'))).toMatchObject({ kind: 'linear' });
    expect(paint(strokeLeafId('r'))).toEqual(paint(fillLeafId('r', 0)));
  });

  it('draws no band on an empty box', () => {
    for (const frame of [box(0, 0, 0, 40), box(0, 0, 40, 0)]) {
      const nodes = rect({ stroke: sided(SIDES, { align: 'inside' }), frame });
      expect(nodes.has(strokeLeafId('r'))).toBe(false);
    }
  });

  it('is counted as it is drawn', () => {
    const stroke = sided(SIDES);
    for (const more of [
      { stroke },
      { stroke, fills: [] },
      { stroke, moreStrokes: [stroke, sided(undefined)] },
      { stroke: sided(four(8, 8, 8, 8)) },
      { type: 'ellipse', cornerRadii: undefined, stroke },
    ]) {
      const document = docOf({ r: { frame: FRAME, fills: solid(1, 0, 0), ...more } });
      expect(leafSceneCount(document.nodes.r!)).toBe(scene(document).size);
    }
  });

  it('is counted as expanding when a variable can make its even sides uneven', () => {
    const stroke = sided({ top: 4, right: 4, bottom: 4 });
    const { r } = docOf({ r: { frame: FRAME, fills: solid(1, 0, 0), stroke } }).nodes;
    const counted = (more: object) => leafSceneCount({ ...r!, ...more });
    expect(counted({})).toBe(1);
    expect(counted({ bindings: { strokeWidth: { variable: 'w' } } })).toBe(3);
  });
});

describe('V167-A03 a frame, a component, a set and an instance (K1, K5, K6)', () => {
  const stroke = sided(SIDES, { align: 'outside' });
  const inside = { frame: box(5, 5, 20, 10), stroke };

  it('draws the border of each as its band, over the content', () => {
    const look = { frame: FRAME, fills: solid(1, 0, 0), stroke, moreStrokes: [sided(undefined)] };
    const nodes = scene(
      docOf({
        f: { type: 'frame', children: {}, cornerRadii: RADII, ...look },
        c: symbol({ r: inside }, { cornerRadii: RADII, ...look }),
        s: {
          type: 'symbolSet',
          children: { v: symbol({}, { variant: { Size: 'S' } }) },
          ...look,
        },
        i: instance('c', { frame: box(0, 200, 100, 60) }),
      }),
    );
    for (const id of ['f', 'c', 's', 'i']) {
      expect(childrenOf(nodes, id), id).toEqual([
        ...[frameBackgroundId(id), frameContentId(id), frameBorderId(id, 0), frameBorderId(id, 1)],
      ]);
      expect(nodes.get(frameBorderId(id)), id).toMatchObject(
        band(stroke, id === 's' ? [0, 0, 0, 0] : RADII),
      );
    }
    const size = { width: 20, height: 10 };
    for (const id of ['r', expandedId('i', 'r')]) {
      expect(nodes.get(strokeLeafId(id)), id).toMatchObject(band(stroke, [0, 0, 0, 0], size));
    }
  });

  it('draws an instance’s own strokes in place of the component’s', () => {
    const other = sided(four(0, 0, 5, 0));
    const nodes = scene(
      docOf({
        c: symbol(
          { r: inside, q: { ...inside, stroke: sided(undefined) } },
          { frame: FRAME, stroke },
        ),
        i: instance('c', {
          frame: FRAME,
          overrides: {
            c: { stroke: other },
            r: { stroke: sided(undefined) },
            q: { stroke: other },
          },
        }),
      }),
    );
    expect(nodes.get(frameBorderId('i'))).toMatchObject(band(other, [0, 0, 0, 0]));
    expect(nodes.get(expandedId('i', 'r'))).toMatchObject({ style: { stroke: { width: 4 } } });
    expect(nodes.get(strokeLeafId(expandedId('i', 'q')))).toMatchObject(
      band(other, [0, 0, 0, 0], { width: 20, height: 10 }),
    );
  });

  it('leaves the clip of a rounded frame at its edge, unless the widths are equal', () => {
    const clip = (sides: Stroke['sides'], moreStrokes: readonly Stroke[] = []) =>
      (
        scene(
          docOf({
            f: {
              ...{
                type: 'frame',
                children: { r: {} },
                frame: FRAME,
                cornerRadii: [10, 10, 10, 10],
              },
              stroke: sided(sides, { width: 30, align: 'outside' }),
              ...(moreStrokes.length === 0 ? {} : { moreStrokes }),
            },
          }),
        ).get(frameContentId('f')) as { clip: unknown }
      ).clip;
    const edge = {
      kind: 'rect',
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      cornerRadii: [10, 10, 10, 10],
    };
    expect(clip(four(0, 0, 8, 0))).toEqual(edge);
    expect(clip({ top: 0 })).toEqual(edge);
    const grown = { ...edge, x: -4, y: -4, width: 108, height: 68, cornerRadii: [14, 14, 14, 14] };
    expect(clip(four(8, 8, 8, 8))).toEqual(grown);
    expect(clip({ top: 0 }, [sided(undefined, { width: 8, align: 'outside' })])).toEqual(grown);
  });
});

describe('V167-A03 a stroke whose widths are equal', () => {
  it.each([undefined, 'inside', 'outside'] as const)(
    'draws as the plain one, position %s',
    (align) => {
      const place = align === undefined ? {} : { align };
      for (const more of [
        { join: 'round' },
        { join: 'miter' },
        { join: 'round', dash: { pattern: [6, 3], phase: 1 } },
        { color: LINEAR },
      ] as const) {
        const page = (stroke: Stroke) =>
          docOf({
            r: { frame: FRAME, cornerRadii: RADII, fills: solid(1, 0, 0), stroke },
            c: symbol({ x: { stroke } }, { frame: FRAME, cornerRadii: RADII, stroke }),
            i: instance('c', { frame: FRAME }),
          });
        const own = page(sided(four(8, 8, 8, 8), { width: 1, ...place, ...more }));
        const plain = page(sided(undefined, { width: 8, ...place, ...more }));
        for (const id of ['r', 'c', 'i']) expect(drawn(own, id)).toEqual(drawn(plain, id));
      }
    },
  );

  it('has no effect on an ellipse', () => {
    const page = (stroke: Stroke) => docOf({ e: { type: 'ellipse', frame: FRAME, stroke } });
    expect(drawn(page(sided(SIDES)), 'e')).toEqual(drawn(page(sided(undefined)), 'e'));
  });
});

const OPTIONS = { projectBlend: true, projectEffects: 'v1', projectImages: true } as const;
const renderer = () =>
  new RecordingRenderer('supported', {
    ...{ effects: 'v1', blend: 'v0', dashes: 'supported', groupOpacity: 'supported' },
    paints: 'image',
  });
const sceneOf = ({ mirror }: RecordingRenderer) => {
  const held = mirror.readRetainedScene()!;
  return { root: held.rootOrder, nodes: new Map(held.nodes.map((node) => [node.id, node])) };
};

it.each([1, 4, 7, 10, 13, 16, 19, 22])(
  'V167-A03 keeps a live scene equal to a fresh one, seeds from %i',
  (first) => {
    let bands = 0;
    for (let seed = first; seed < first + 3; seed += 1) {
      const next = random(seed);
      const pick = <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)]!;
      const editor = createEditor({ ids: createCounterIdSource('n'), ...OPTIONS });
      const live = renderer();
      editor.attachRenderer(live);
      const run = (command: Command): string => {
        const result = editor.execute(command);
        return result.ok ? (result.ids[0] ?? '') : '';
      };
      const width = () => pick([0, 0, 3, 8]);
      const sides = () =>
        pick([undefined, { bottom: width() }, four(width(), width(), width(), 8)]);
      const stroke = (): Stroke =>
        sided(sides(), {
          width: pick([0, 3, 8]),
          join: pick(['round', 'miter']),
          dash: next() < 0.2 ? { pattern: [3, 2], phase: 0 } : null,
          ...(next() < 0.5 ? { align: pick(['inside', 'outside']) } : {}),
        });
      const fills = (): Fill[] => (next() < 0.3 ? [] : solid(next(), 0, 0));
      const frame = { x: 0, y: 0, width: 80, height: 60 };
      const outer = run({ type: 'createFrame', frame, stroke: stroke() });
      const small = { x: 7, y: 7, width: 20, height: 9 };
      run({ type: 'createRectangle', frame: small, parent: outer, stroke: stroke() });
      const source = run({ type: 'createFrame', frame: { ...frame, x: 200 }, stroke: stroke() });
      const inner = run({
        ...{ type: 'createRectangle', frame: { ...small, x: 210 }, parent: source },
        stroke: stroke(),
      });
      const component = run({ type: 'createSymbol', ids: [source] });
      const placed = run({
        type: 'createInstance',
        symbol: component,
        frame: { ...frame, x: 300 },
      });

      const edits: ((id: string) => Command)[] = [
        (id) => ({
          ...{ type: 'setStroke', ids: [id], index: pick([0, 0, 1]) },
          patch: {
            sides: pick([null, 'own', { top: pick([null, 0, 8]) }, { left: pick([null, 0, 8]) }]),
          },
        }),
        (id) => ({ type: 'setStyle', ids: [id], style: { stroke: { sides: sides() ?? null } } }),
        (id) => ({ type: 'setStyle', ids: [id], style: { stroke: { width: width() } } }),
        (id) => ({ type: 'setStyle', ids: [id], style: { strokes: [stroke(), stroke()] } }),
        (id) => ({ type: 'removeStroke', ids: [id], index: 0 }),
        (id) => ({ type: 'setStyle', ids: [id], style: { fills: fills() } }),
        (id) => ({ type: 'flipNodes', ids: [id], axis: pick(['horizontal', 'vertical']) }),
        (id) => ({
          ...{ type: 'setNodeProps', id },
          props: { cornerRadii: pick([[0, 0, 0, 0], RADII]) },
        }),
        (id) => ({
          type: 'setFrames',
          frames: [{ id, frame: { ...frame, width: pick([0, 20, 50]), height: pick([1, 30]) } }],
        }),
        () => ({
          ...{ type: 'setInstanceOverride', id: placed, node: pick([component, inner]) },
          props: { stroke: pick([stroke(), null]) },
        }),
        () => ({ type: pick(['undo', 'redo']) }),
      ];
      for (let step = 0; step < 25; step += 1) {
        const { nodes } = editor.query({ type: 'document' });
        run(pick(edits)(pick(Object.keys(nodes))));
        const edited = editor.query({ type: 'document' });
        const again = createEditor({ ids: createCounterIdSource('z'), ...OPTIONS });
        expect(again.execute({ type: 'loadDocument', document: edited }).ok).toBe(true);
        const fresh = renderer();
        again.attachRenderer(fresh);
        const held = sceneOf(live);
        expect(held, `seed ${seed}, step ${step}`).toEqual(sceneOf(fresh));
        for (const node of held.nodes.values()) {
          if (
            node.kind === 'path' &&
            node.style.stroke === null &&
            /stroke|border/u.test(node.id)
          ) {
            bands += 1;
          }
        }
        const text = serializeDocument(edited);
        const parsed = parseDocument(text);
        if (!parsed.ok) throw new Error(parsed.code);
        expect(serializeDocument(parsed.document)).toBe(text);
      }
      expect(live.calls.filter(({ result }) => result.status === 'invalid-scene')).toEqual([]);
    }
    expect(bands).toBeGreaterThan(50);
  },
);
