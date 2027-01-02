import { readFileSync, writeFileSync } from 'node:fs';
import type { RenderNodeSnapshot } from '@vector-studio/contracts';
import type { Arrow, DocumentV8, InstanceNodeV8, NodeV8 } from '@vector-studio/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { ExpansionCache, overrideExtra } from '../../packages/editor-core/src/expansion.js';
import { buildExportScene } from '../../packages/editor-core/src/export.js';
import { leafSceneCount } from '../../packages/editor-core/src/fills.js';
import {
  expandedId,
  fillLeafId,
  forgetHeadedOutlines,
  projectPage,
  strokeLeafId,
} from '../../packages/editor-core/src/projector.js';
import { strokeOutline } from '../../packages/editor-core/src/stroke-outline.js';
import { documentTree, isolates } from '../../packages/editor-core/src/tree.js';
import {
  build,
  documentOf,
  editorOn,
  instance,
  nodeOf,
  ok,
  symbol,
} from '../support/v122-nested.js';
import { box, solid } from '../support/v122-properties.js';
import { KINDS } from '../support/v168-arrowheads.js';
import { sided } from '../support/v167-band.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md): what a path with heads projects as
// (V168-A03, section 5) and the table its outlines are kept in (A05, K4). The region of the
// geometry is `v168-region.test.ts`.

type Specs = Parameters<typeof build>[0];
const docOf = (nodes: Specs) => JSON.parse(JSON.stringify(build(nodes))) as DocumentV8;
const scene = (document: DocumentV8, united = false) => {
  const { nodes, invalid } = projectPage(
    ...([
      document,
      'page-1',
      () => null,
      new Set<string>(),
      undefined,
      new ExpansionCache(),
    ] as const),
    ...([undefined, undefined, false, true, false, undefined, united] as const),
  );
  expect(invalid).toEqual([]);
  return nodes;
};
type PathNode = Extract<RenderNodeSnapshot, { kind: 'path' }>;
const pathAt = (nodes: ReadonlyMap<string, RenderNodeSnapshot>, id: string) =>
  nodes.get(id) as PathNode;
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
const OPEN = { verbs: ['move', 'line', 'line'], points: [0, 0, 1, 0, 1, 1], fillRule: 'nonzero' };
const DASH = { pattern: [6, 4], phase: 0 };
const STROKE = sided(undefined);
const pathSpec = (more: object = {}) => ({
  ...{ type: 'path', frame: FRAME, path: OPEN, stroke: STROKE },
  ...more,
});
/** A zigzag of `count` lines. */
const zigzag = (count: number) => ({
  verbs: ['move', ...Array.from({ length: count }, () => 'line')],
  points: Array.from({ length: count + 1 }, (_, i) => [i / count, i % 2]).flat(),
  fillRule: 'nonzero',
});
const keys = (start: Arrow, end: Arrow) => ({
  ...(start === 'none' ? {} : { startArrow: start }),
  ...(end === 'none' ? {} : { endArrow: end }),
});
/** The scene of the same path without its keys. */
const without = (spec: ReturnType<typeof pathSpec>) => {
  const { startArrow, endArrow, ...rest } = spec as typeof spec & Record<string, unknown>;
  void [startArrow, endArrow];
  return scene(docOf({ p: rest }));
};
const counted = (document: DocumentV8, id = 'p') => leafSceneCount(document.nodes[id]!);

describe('V168-A03 the scene of a path (K1, K2)', () => {
  const pairs = KINDS.flatMap((start) => KINDS.map((end) => [start, end] as const)).slice(1);

  it.each(pairs)('%s and %s, solid and dashed', (start, end) => {
    for (const dash of [null, DASH]) {
      const spec = pathSpec({ ...keys(start, end), stroke: { ...STROKE, dash } });
      const document = docOf({ p: spec });
      const nodes = scene(document);
      expect([...nodes.keys()].sort()).toEqual(['p', strokeLeafId('p')].sort());
      expect(childrenOf(nodes, 'p')).toEqual([strokeLeafId('p')]);
      expect(counted(document)).toBe(2);
      const { geometry, style } = pathAt(nodes, strokeLeafId('p'));
      const lines = [start, end].filter((kind) => kind === 'line').length;
      const filled = [start, end].some((kind) => kind !== 'none' && kind !== 'line');
      if (filled || dash !== null) {
        expect(style).toEqual({ fill: STROKE.color, stroke: null });
        expect(geometry).toMatchObject({ fillRule: 'nonzero' });
        expect(new Set(geometry.verbs)).toContain('close');
      } else {
        // The path, then an open polyline of three points a head.
        expect(style).toMatchObject({ fill: null, stroke: { width: 4 } });
        expect(style.stroke).not.toHaveProperty('dash');
        expect(geometry.verbs).toEqual([
          ...OPEN.verbs,
          ...Array.from({ length: lines }, () => OPEN.verbs).flat(),
        ]);
        expect(geometry.points.slice(0, 6)).toEqual([0, 0, 100, 0, 100, 60]);
        const head = geometry.points.slice(6, 12);
        expect(head).toEqual(start === 'line' ? [16, -8, 0, 0, 16, 8] : [92, 44, 100, 60, 108, 44]);
      }
    }
  });

  it('draws its fills, then a leaf for each stroke', () => {
    const thin = sided(undefined, { width: 1, color: LINEAR });
    const spec = pathSpec({ endArrow: 'triangle', fills: solid(1, 0, 0), moreStrokes: [thin] });
    const document = docOf({ p: { ...spec, opacity: 0.5 } });
    const nodes = scene(document);
    const [low, high] = [strokeLeafId('p', 0), strokeLeafId('p', 1)];
    expect(childrenOf(nodes, 'p')).toEqual([fillLeafId('p', 0), low, high]);
    expect(nodes.get('p')).toMatchObject({ opacity: 0.5 });
    expect(pathAt(nodes, fillLeafId('p', 0))).toMatchObject({
      geometry: { verbs: OPEN.verbs },
      style: { fill: RED, stroke: null },
    });
    // The heads of the thin one are its own size; its paint is composed in the box.
    const reach = (id: string) => Math.max(...pathAt(nodes, id).geometry.points);
    expect([reach(low), reach(high)]).toEqual([108, 102]);
    const { fill } = pathAt(nodes, high).style;
    const box = scene(
      docOf({ r: { frame: FRAME, fills: [{ ...solid(1, 0, 0)[0], paint: LINEAR }] } }),
    );
    expect(fill).toEqual((box.get('r') as unknown as { style: { fill: unknown } }).style.fill);
    expect(counted(document)).toBe(nodes.size);
  });

  it('draws as without the keys where no head shows', () => {
    const closed = { ...OPEN, verbs: [...OPEN.verbs, 'close'] };
    for (const more of [
      { path: closed },
      { stroke: null, fills: solid(1, 0, 0) },
      { stroke: sided(undefined, { width: 0 }) },
      { path: { ...OPEN, points: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] } },
    ]) {
      const spec = pathSpec({ startArrow: 'circle', endArrow: 'line', ...more });
      const nodes = scene(docOf({ p: spec }));
      expect(nodes).toEqual(without(spec));
      expect(counted(docOf({ p: spec }))).toBe(nodes.size);
    }
  });

  it('draws a mask source by its fill area only', () => {
    const page = (more: object) =>
      docOf({
        m: {
          type: 'maskGroup',
          children: { p: pathSpec({ fills: solid(1, 0, 0), ...more }), r: {} },
        },
      });
    expect(scene(page({ endArrow: 'triangle' })).get('p')).toEqual(scene(page({})).get('p'));
  });
});

describe('V168-A03 the limits of fill mode (K3)', () => {
  const headed = (count: number, more: object = {}) =>
    pathSpec({ path: zigzag(count), endArrow: 'triangle', ...more });

  it('shows no filled head over 64 segments, and `line` heads always', () => {
    const at = docOf({ p: headed(64) });
    expect(scene(at).size).toBe(2);
    expect(counted(at)).toBe(2);
    const over = docOf({ p: headed(65) });
    expect(scene(over)).toEqual(without(headed(65)));
    expect(counted(over)).toBe(1);
    const line = docOf({ p: headed(65, { endArrow: 'line' }) });
    expect(pathAt(scene(line), strokeLeafId('p')).style.stroke).not.toBeNull();
    expect(counted(line)).toBe(2);
    const dashed = headed(65, { endArrow: 'line', stroke: { ...STROKE, dash: DASH } });
    expect(scene(docOf({ p: dashed }))).toEqual(without(dashed));
    // One stroke can show its heads beside one that cannot.
    const both = docOf({ p: { ...dashed, moreStrokes: [STROKE] } });
    const styles = [0, 1].map((i) => pathAt(scene(both), strokeLeafId('p', i)));
    expect(styles.map(({ geometry }) => geometry.verbs.length)).toEqual([66, 69]);
  });

  it('draws today’s stroke in the container for more dashes than the limit', () => {
    // 4,097 dashes of 0.01 and gaps of 0.01.
    const path = { verbs: ['move', 'line'], points: [0, 0, 1, 0], fillRule: 'nonzero' };
    const dashes = (length: number) => {
      const stroke = { ...STROKE, dash: { pattern: [0.01, 0.01], phase: 0 } };
      return pathSpec({ path, frame: box(0, 0, length, 60), stroke, endArrow: 'triangle' });
    };
    const over = docOf({ p: dashes(0.02 * 4096 + 0.005) });
    const nodes = scene(over);
    expect(childrenOf(nodes, 'p')).toEqual([strokeLeafId('p')]);
    expect(pathAt(nodes, strokeLeafId('p'))).toMatchObject({
      geometry: { verbs: ['move', 'line'] },
      style: { fill: null, stroke: { width: 4, dash: { pattern: [0.01, 0.01] } } },
    });
    expect(counted(over)).toBe(2);
    const within = scene(docOf({ p: dashes(0.02 * 4095 + 0.005) }));
    expect(pathAt(within, strokeLeafId('p')).style.stroke).toBeNull();
  });

  it('draws the heads alone when the dashes leave nothing', () => {
    const stroke = { ...STROKE, dash: { pattern: [1, 1000], phase: 500 } };
    const nodes = scene(docOf({ p: pathSpec({ endArrow: 'diamond', stroke }) }));
    const { verbs } = pathAt(nodes, strokeLeafId('p')).geometry;
    expect(verbs).toEqual(['move', 'line', 'line', 'line', 'close']);
  });
});

describe('V168-A03 instances and counts (K7)', () => {
  it('draws the source’s kinds by the effective stroke', () => {
    const wide = sided(undefined, { width: 8 });
    const document = docOf({
      c: symbol({ p: pathSpec({ startArrow: 'circle' }) }, { frame: box(0, 0, 200, 100) }),
      i: instance('c', { frame: box(0, 200, 200, 100), overrides: { p: { stroke: wide } } }),
    });
    const nodes = scene(document);
    const id = expandedId('i', 'p');
    expect(childrenOf(nodes, id)).toEqual([strokeLeafId(id)]);
    const top = (of: string) => {
      const { points } = pathAt(nodes, strokeLeafId(of)).geometry;
      return Math.min(...points.filter((_, i) => i % 2 === 1));
    };
    expect([top('p'), top(id)]).toEqual([-8, -16]);
  });

  it('counts a path under an override that gives or takes its stroke', () => {
    for (const [own, other] of [
      [null, STROKE],
      [STROKE, null],
    ] as const) {
      const source = pathSpec({ endArrow: 'triangle', stroke: own });
      const document = docOf({
        c: symbol({ p: source }, { frame: box(0, 0, 200, 100) }),
        i: instance('c', { frame: box(0, 200, 200, 100), overrides: { p: { stroke: other } } }),
      });
      const nodes = scene(document);
      const drawn = [...nodes.keys()].filter((id) => id.startsWith(expandedId('i', 'p'))).length;
      expect(counted(document)).toBe(own === null ? 1 : 2);
      expect(leafSceneCount({ ...document.nodes.p!, stroke: other } as NodeV8)).toBe(drawn);
      expect(drawn).toBe(other === null ? 1 : 2);
      const extra = overrideExtra(document.nodes.i as InstanceNodeV8, (id) => document.nodes[id]);
      // What an override takes away is not subtracted (V37-X1).
      expect(extra).toBe(other === null ? 0 : 1);
    }
  });

  /** `levels` see-through groups in each other around `inner`. */
  const faded = (levels: number, inner: Specs): Specs =>
    levels === 0
      ? inner
      : { [`g${levels}`]: { type: 'group', opacity: 0.5, children: faded(levels - 1, inner) } };
  const see = { type: 'setNodeProps', id: 'p', props: { endArrow: 'line' } } as const;
  const code = 'editor.isolation-depth';

  it('counts a half opaque path with one head and no fill as a layer of its own', () => {
    const isolated = (more: object) => {
      const document = docOf({ p: pathSpec({ opacity: 0.5, ...more }) });
      return isolates(documentTree(document), document.nodes.p!);
    };
    expect([isolated({}), isolated({ endArrow: 'triangle' })]).toEqual([false, true]);
    const inner = { p: pathSpec({ opacity: 0.5 }) };
    ok(editorOn(docOf(faded(31, inner))), see);
    expect(editorOn(docOf(faded(32, inner))).execute(see)).toMatchObject({ ok: false, code });
    // Opening a closed path with a key gives it its ends.
    const closed = { ...OPEN, verbs: [...OPEN.verbs, 'close'] };
    const shut = editorOn(
      docOf(faded(32, { p: pathSpec({ opacity: 0.5, path: closed, endArrow: 'line' }) })),
    );
    const open = { type: 'openPathSubpath', id: 'p', subpath: 0 } as const;
    expect(shut.execute(open)).toMatchObject({ ok: false, code });
  });

  it('counts a bound width as expanded in every mode, also where it is 0', () => {
    const path = pathSpec({
      ...{ endArrow: 'triangle', bindings: { strokeWidth: { variable: 'w' } } },
      stroke: sided(undefined, { width: 0 }),
    });
    const variables = {
      modes: [
        { id: 'light', name: 'Light' },
        { id: 'dark', name: 'Dark' },
      ],
      mode: 'light',
      items: [{ id: 'w', name: 'W', type: 'number', values: { light: 0, dark: 4 } }],
    };
    const editor = editorOn({
      ...docOf({ f: { type: 'frame', children: { q: path } }, p: path }),
      variables,
    });
    ok(editor, { type: 'setNodeVariableMode', ids: ['f'], mode: 'dark' });
    const document = documentOf(editor);
    const nodes = scene(document);
    const drawn = (id: string) =>
      [...nodes.keys()].filter((key) => key === id || key.startsWith(`${id}\u0000`)).length;
    expect([counted(document, 'p'), counted(document, 'q')]).toEqual([2, 2]);
    expect([drawn('p'), drawn('q')]).toEqual([1, 2]);
  });
});

describe('V168-A05 the kept outlines (K4)', () => {
  beforeEach(forgetHeadedOutlines);
  const editorOf = (more: object = {}) =>
    editorOn(docOf({ p: pathSpec({ endArrow: 'circle', ...more }) }));
  const geometry = (document: DocumentV8, united = false) =>
    pathAt(scene(document, united), strokeLeafId('p')).geometry;

  it('come back for the same values in new objects', () => {
    const editor = editorOf();
    const first = geometry(documentOf(editor));
    const frames = [{ id: 'p', frame: { ...FRAME, x: 300 }, rotation: 1 }];
    ok(editor, { type: 'setFrames', frames });
    expect(nodeOf(editor, 'p')).toMatchObject({ rotation: 1 });
    expect(geometry(JSON.parse(JSON.stringify(documentOf(editor))) as DocumentV8)).toBe(first);
  });

  it('are made again for another width, path, size, kind or style', () => {
    const first = geometry(docOf({ p: pathSpec({ endArrow: 'circle' }) }));
    for (const more of [
      { stroke: sided(undefined, { width: 5 }) },
      { stroke: sided(undefined, { cap: 'round' }) },
      { stroke: { ...STROKE, dash: DASH } },
      { path: { ...OPEN, points: [0, 0, 1, 0, 0.5, 1] } },
      { frame: { ...FRAME, width: 101 } },
      { endArrow: 'diamond' },
      { startArrow: 'line' },
    ]) {
      const other = geometry(docOf({ p: pathSpec({ endArrow: 'circle', ...more }) }));
      expect(other).not.toBe(first);
      expect(other).not.toEqual(first);
    }
  });

  it('are 64, the one used longest ago out first', () => {
    const at = (width: number) =>
      geometry(docOf({ p: pathSpec({ endArrow: 'circle', stroke: sided(undefined, { width }) }) }));
    const kept = Array.from({ length: 64 }, (_, i) => at(i + 1));
    expect(at(1)).toBe(kept[0]);
    at(65);
    expect(at(1)).toBe(kept[0]);
    expect(at(2)).not.toBe(kept[1]);
  });

  it('are pieces for the canvas and united for an export', () => {
    const document = docOf({ p: pathSpec({ startArrow: 'triangle', endArrow: 'circle' }) });
    const pieces = geometry(document);
    const drawn = () => {
      const source = { document, pageId: 'page-1', custom: () => null };
      const { nodes } = buildExportScene(
        { ...source, expansions: new ExpansionCache(), layout: undefined },
        ['p'],
      )!;
      return (nodes.get(strokeLeafId('p')) as unknown as PathNode).geometry;
    };
    const united = drawn();
    expect(united.verbs.filter((verb) => verb === 'move')).toHaveLength(1);
    expect(pieces.verbs.filter((verb) => verb === 'move').length).toBeGreaterThan(2);
    expect(geometry(document, true)).toEqual(united);
    expect(geometry(document)).toBe(pieces);
    expect(drawn()).toEqual(united);
  });

  it('unite a line with a newer head for an export, and keep one with the older kinds', () => {
    const lineOf = (startArrow: Arrow, endArrow: Arrow, dash: typeof DASH | null = null) =>
      docOf({
        p: {
          ...{ type: 'line', frame: FRAME, points: [0, 0, 1, 1], startArrow, endArrow },
          stroke: { ...STROKE, dash },
        },
      });
    const drawn = (document: DocumentV8, united = false) => pathAt(scene(document, united), 'p');
    for (const [start, end] of [
      ['triangle', 'reversedTriangle'],
      ['circle', 'diamond'],
      ['diamond', 'none'],
    ] as const) {
      const document = lineOf(start, end);
      const pieces = drawn(document);
      const united = drawn(document, true);
      expect(pieces.geometry.verbs.filter((verb) => verb === 'move').length).toBeGreaterThan(1);
      expect(united.geometry.verbs.filter((verb) => verb === 'move')).toHaveLength(1);
      expect(united.style).toEqual(pieces.style);
      expect(drawn(document, true).geometry).toBe(united.geometry);
      expect(drawn(document)).toEqual(pieces);
    }
    for (const document of [
      lineOf('triangle', 'triangle'),
      lineOf('triangle', 'line', DASH),
      lineOf('line', 'line'),
      lineOf('circle', 'diamond', { pattern: [0.1, 0.1], phase: 0 }),
    ]) {
      expect(drawn(document, true)).toEqual(drawn(document));
    }
  });

  it('take at most half of the time of the united outline', { timeout: 60_000 }, () => {
    const fixture = JSON.parse(
      readFileSync(new URL('../fixtures/v168/zigzag.json', import.meta.url), 'utf8'),
    ) as { frame: { width: number; height: number }; path: typeof OPEN; dash: typeof DASH };
    const { frame, path } = fixture;
    // V168-Q10: the two sides in turn, after WARM_UP rounds that are not counted, so that both are
    // timed in optimized code and a burst of other work on the machine hits both.
    const WARM_UP = 5;
    const cold = (run: () => void) => {
      forgetHeadedOutlines();
      const start = performance.now();
      run();
      return performance.now() - start;
    };
    const medians = (count: number, pieces: () => void, united: () => void) => {
      const rounds = Array.from({ length: WARM_UP + count }, () => [cold(pieces), cold(united)]);
      const [a, b] = [0, 1].map((side) => {
        const counted = rounds.slice(WARM_UP).map((round) => round[side]!);
        return counted.sort((x, y) => x - y)[count >> 1]!;
      });
      return { pieces: a!, united: b! };
    };
    const times: Record<string, { pieces: number; united: number }> = {};
    for (const [name, dash, count] of [
      ['16 and 8', fixture.dash, 15],
      ['solid', null, 5],
      ['4 and 4', { pattern: [4, 4], phase: 0 }, 5],
    ] as const) {
      const stroke = sided(undefined, { width: 8, dash });
      const document = docOf({
        p: {
          type: 'path',
          frame: box(0, 0, frame.width, frame.height),
          path,
          stroke,
          ...keys('triangle', 'triangle'),
        },
      });
      const source = {
        ...{ verbs: path.verbs, fillRule: 'nonzero' as const },
        points: path.points.map((value, i) => value * (i % 2 === 0 ? frame.width : frame.height)),
      };
      expect(geometry(document).verbs.length).toBeGreaterThan(64);
      times[name] = medians(
        count,
        () => scene(document),
        () => expect(strokeOutline(source, stroke).ok).toBe(true),
      );
    }
    const line = Object.entries(times).map(
      ([name, { pieces, united }]) =>
        `${name}: ${pieces.toFixed(1)} / ${united.toFixed(1)} ms (${(pieces / united).toFixed(3)})`,
    );
    console.log(`V168-A05 pieces / united, ${line.join(', ')}`);
    if (process.env.V168_TIMES !== undefined) {
      writeFileSync(process.env.V168_TIMES, JSON.stringify(times));
    }
    const { pieces, united } = times['16 and 8']!;
    expect(pieces).toBeLessThanOrEqual(united / 2);
  });
});
