import type { ScenePathGeometry } from '@vector-studio/contracts';
import type { DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { boxOutline } from '../../packages/editor-core/src/box-outline.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { deepestHit, hitsAt } from '../../packages/editor-core/src/hit-test.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { fillOutline } from '../../packages/editor-core/src/projector.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';
import {
  build,
  documentOf,
  editorOn,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
} from '../support/v122-nested.js';
import { box, solid } from '../support/v122-properties.js';
import { inGeometry, sided } from '../support/v167-band.js';
import { fixtures, gapOf, insideOutline, type Box } from '../support/v170-corners.js';

// V-170 contract (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), V170-A05: where
// a smoothed layer is hit (R1), and the readers that take its outline (R2).

type Specs = Parameters<typeof build>[0];
const docOf = (nodes: Specs) => JSON.parse(JSON.stringify(build(nodes))) as DocumentV8;
const editorOf = (nodes: Specs) => editorOn(docOf(nodes));
const RED = solid(1, 0, 0);
const BLUE = solid(0, 0, 1);
/** Where the layers stand on the page. */
const AT = { x: 300, y: 200 };
const NONE = () => null;
/** So close that the reach of 4 px around an outline (V71-E2) is below every distance tested. */
const CLOSE = 128;

const layer = ({ width, height, radii, smoothing }: Box, more: object = {}) => ({
  ...{ frame: box(AT.x, AT.y, width, height), fills: RED },
  ...{ cornerRadii: radii, cornerSmoothing: smoothing },
  ...more,
});
const outlineOf = ({ width, height, radii, smoothing }: Box) =>
  boxOutline(width, height, radii, smoothing);
const plain = (box: Box): Box => ({ ...box, smoothing: 0 });
const each = fixtures.map((fixture) => [fixture.name, fixture] as const);
const WHOLE = fixtures.find(({ name }) => name === 'whole')!;
const on = ([x, y]: readonly [number, number]) => ({ x: x + AT.x, y: y + AT.y });
/** `undefined` for a smoothing of 0, as a document holds it. */
const stored = (spec: ReturnType<typeof layer>) =>
  spec.cornerSmoothing === 0 ? { ...spec, cornerSmoothing: undefined } : spec;

describe('V170-A05 hits (R1)', () => {
  it.each(each)('%s: fills and backgrounds are hit in the smooth outline', (_, fixture) => {
    const { inside, distance } = insideOutline(outlineOf(fixture));
    const pages = {
      rectangle: docOf({ a: layer(fixture) }),
      frame: docOf({ a: layer(fixture, { type: 'frame', children: {} }) }),
      instance: docOf({
        a: instance('c', { frame: layer(fixture).frame }),
        c: symbol({}, layer(fixture, { frame: box(900, 0, fixture.width, fixture.height) })),
      }),
    };
    const caches: Record<string, ExpansionCache> = {};
    for (const name of Object.keys(pages)) caches[name] = new ExpansionCache();
    let tested = 0;
    const wrong: string[] = [];
    for (let i = 0; i < 64; i += 1) {
      for (let j = 0; j < 64; j += 1) {
        const point = [
          ((i + 0.5) * fixture.width) / 64,
          ((j + 0.5) * fixture.height) / 64,
        ] as const;
        if (distance(point) <= 0.05) continue;
        tested += 1;
        for (const [name, document] of Object.entries(pages)) {
          const hit = hitsAt(document, 'page-1', on(point), CLOSE, NONE, caches[name]).includes(
            'a',
          );
          if (hit !== inside(point)) wrong.push(`${name} ${point.join()}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(tested).toBeGreaterThan(4000);
  });

  it.each(each)('%s: the gap is not the layer’s, as it was before', (_, fixture) => {
    const { middle, gap } = gapOf(fixture);
    expect(gap).toBeGreaterThan(0.15);
    for (const more of [{}, { type: 'frame', children: {} }]) {
      const hit = (box: Box) =>
        hitsAt(docOf({ a: stored(layer(box, more)) }), 'page-1', on(middle), CLOSE, NONE);
      expect([hit(plain(fixture)), hit(fixture)]).toEqual([['a'], []]);
    }
  });

  it('a stroke is hit along the smooth outline', () => {
    const { smooth, plain: today, gap } = gapOf(WHOLE);
    const stroke = sided(undefined, { width: gap / 2 });
    for (const more of [{}, { type: 'frame', children: {} }]) {
      const page = docOf({ a: layer(WHOLE, { fills: [], stroke, ...more }) });
      const hit = (point: readonly [number, number]) =>
        deepestHit(page, 'page-1', on(point), CLOSE, NONE);
      expect([hit(smooth), hit(today)]).toEqual(['a', null]);
    }
  });

  it('a child of a clipping frame is hit in the gap, its background is not (K3)', () => {
    const { middle } = gapOf(WHOLE);
    const child = { r: { frame: box(0, 0, 200, 200), fills: BLUE } };
    for (const type of ['frame', 'symbol']) {
      const page = (children: object) => docOf({ a: layer(WHOLE, { type, children }) });
      expect(hitsAt(page({}), 'page-1', on(middle), CLOSE, NONE)).toEqual([]);
      expect(hitsAt(page(child), 'page-1', on(middle), CLOSE, NONE)[0]).toBe('r');
      // Beyond today's corner nothing is.
      expect(hitsAt(page(child), 'page-1', on([199, 1]), 1, NONE)).toEqual([]);
    }
  });

  it('the eyedropper reads what lies behind the gap', () => {
    const { middle } = gapOf(WHOLE);
    const colour = (spec: ReturnType<typeof layer>, behind: boolean) => {
      const editor = editorOf({
        ...(behind ? { back: { frame: box(0, 0, 900, 900), fills: BLUE } } : {}),
        a: stored(spec),
      });
      ok(editor, { type: 'setViewportSize', width: 800, height: 600 });
      return editor.query({ type: 'sampleColor', point: on(middle) });
    };
    for (const more of [{}, { type: 'frame', children: {} }]) {
      expect(colour(layer(plain(WHOLE), more), true)).toEqual(RED[0]!.paint);
      expect(colour(layer(WHOLE, more), true)).toEqual(BLUE[0]!.paint);
      expect(colour(layer(WHOLE, more), false)).toBeNull();
    }
  });

  it.each(each)('%s: the bounds are as without the key', (_, fixture) => {
    const stroke = sided(undefined, { width: 6, align: 'outside' });
    const bounds = (box: Box, more: object) => {
      const editor = editorOf({ a: stored(layer(box, { stroke, ...more })) });
      return [
        visualBounds(documentOf(editor), nodeOf(editor, 'a')),
        editor.query({ type: 'exportScene', ids: ['a'] })!.bounds,
      ];
    };
    for (const more of [{}, { type: 'frame', children: {} }]) {
      expect(bounds(fixture, more)).toEqual(bounds(plain(fixture), more));
    }
  });
});

describe('V170-A05 outlines (R2)', () => {
  /** The path of a node in page units from the layer's place. */
  const drawnPath = (editor: Editor, id: string): ScenePathGeometry => {
    const { frame, path } = nodeOf(editor, id) as unknown as {
      frame: ReturnType<typeof box>;
      path: Omit<ScenePathGeometry, 'kind'>;
    };
    const points = path.points.map((value, i) =>
      i % 2 === 0 ? value * frame.width + frame.x - AT.x : value * frame.height + frame.y - AT.y,
    );
    return { kind: 'path', ...path, points };
  };

  it.each(each)('%s: the outline view and a rectangle turned into a path', (_, fixture) => {
    const wanted = outlineOf(fixture);
    const editor = editorOf({
      a: layer(fixture),
      f: layer(fixture, { type: 'frame', children: {} }),
      c: symbol({}, layer(fixture)),
      i: instance('c', { frame: layer(fixture).frame }),
    });
    expect(fillOutline(nodeOf(editor, 'a') as never, NONE as never)).toEqual(wanted);
    const { items } = editor.query({ type: 'outlineScene' });
    for (const id of ['a', 'f', 'c', 'i']) {
      const item = items.find((held) => held.id === id);
      expect(item, id).toMatchObject({ kind: 'path', geometry: wanted });
    }
    oneStep(editor, { type: 'convertToPath', id: 'a' });
    const path = drawnPath(editor, 'a');
    expect(path.verbs).toEqual(wanted.verbs);
    path.points.forEach((value, i) => expect(value).toBeCloseTo(wanted.points[i]!, 9));
  });

  it('a boolean takes the smooth outline, also when only the smoothing changes', () => {
    const { middle, smooth } = gapOf(WHOLE);
    const editor = editorOf({
      a: stored(layer(plain(WHOLE))),
      b: { frame: box(AT.x, AT.y + 100, 60, 200), fills: RED },
    });
    const [united] = ok(editor, { type: 'booleanNodes', ids: ['a', 'b'], op: 'union' });
    const covers = (point: readonly [number, number]) => {
      const items = editor.query({ type: 'outlineScene' }).items;
      const item = items.find(({ id }) => id === united);
      if (item?.kind !== 'path') throw new Error('no path');
      const [a, b, c, d, e, f] = item.transform;
      const points = item.geometry.points.map((value, i, all) =>
        i % 2 === 0
          ? a * value + c * all[i + 1]! + e - AT.x
          : b * all[i - 1]! + d * value + f - AT.y,
      );
      return inGeometry({ ...item.geometry, points })(point).nonzero;
    };
    const within = [smooth[0] - 1, smooth[1] + 1] as const;
    expect([covers(middle), covers(within), covers([30, 290])]).toEqual([true, true, true]);
    ok(editor, { type: 'setStyle', ids: ['a'], style: { cornerSmoothing: 1 } });
    expect([covers(middle), covers(within), covers([30, 290])]).toEqual([false, true, true]);
    const [flat] = ok(editor, { type: 'flattenNodes', ids: [united!] });
    const inside = inGeometry(drawnPath(editor, flat!));
    expect([inside(middle).nonzero, inside(within).nonzero]).toEqual([false, true]);
  });

  it('"Outline stroke" follows the smooth outline', () => {
    const { smooth, plain: today, gap } = gapOf(WHOLE);
    const stroke = sided(undefined, { width: gap / 2 });
    const inside = (box: Box) => {
      const editor = editorOf({ a: stored(layer(box, { fills: [], stroke })) });
      const [path] = oneStep(editor, { type: 'outlineStrokes', ids: ['a'] });
      const region = inGeometry(drawnPath(editor, path!));
      return [region(smooth).nonzero, region(today).nonzero];
    };
    expect(inside(WHOLE)).toEqual([true, false]);
    expect(inside(plain(WHOLE))).toEqual([false, true]);
  });
});
