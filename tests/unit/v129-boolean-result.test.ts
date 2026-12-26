import { describe, expect, it } from 'vitest';
import type { CustomRules } from '../../packages/editor-core/src/edit-support.js';
import {
  BooleanResults,
  type BooleanOutcome,
  type BooleanView,
} from '../../packages/editor-core/src/boolean-result.js';
import {
  BOOLEAN_MAX_SEGMENTS,
  type BooleanOp,
} from '../../packages/editor-core/src/boolean/index.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import {
  booleanNode,
  FIXTURES,
  frame,
  leaf,
  lookupIn,
  patched,
  randomSet,
  rootOf,
  setOf,
  STARS,
  wrongPoints,
  type SourceSet,
} from '../support/v129-sources.js';

// V-129 U1 (docs/plans/viz-v129-editable-booleans-contract.md): the result of a boolean from its
// sources (R1, R2) and the cache that keeps it (R4, C2).

const OPS: readonly BooleanOp[] = ['union', 'subtract', 'intersect', 'exclude'];
const newCache = () => new BooleanResults(STARS);
const read = (set: SourceSet, cache = newCache()): BooleanOutcome =>
  cache.result(rootOf(set), lookupIn(set));
const fixture = (name: string): SourceSet => FIXTURES[name]!;
const withOp = (set: SourceSet, op: BooleanOp) => patched(set, set.root, { op });

/** The result is `ok` and covers what oracle (1) says. */
function expectRegion(set: SourceSet): void {
  const outcome = read(set);
  expect(outcome.state).toBe('ok');
  if (outcome.state === 'ok') expect(wrongPoints(set, outcome.contours)).toBe(0);
}

describe('V129-A01 the result (R1)', () => {
  it.each(OPS)('combines two shapes by %s', (op) => expectRegion(fixture(op)));

  it.each(OPS)('combines a rounded rectangle, an ellipse and a turned path by %s', (op) =>
    expectRegion(withOp(fixture('mixed'), op)),
  );

  it.each(['nonzero', 'evenodd'])('reads a path under its own fill rule, %s', (fillRule) => {
    // A star drawn in one stroke, whose middle only `evenodd` leaves out.
    const points = [0, 2, 4, 1, 3].flatMap((i) => [
      0.5 + 0.5 * Math.sin(0.4 * Math.PI * i),
      0.5 - 0.5 * Math.cos(0.4 * Math.PI * i),
    ]);
    const path = { verbs: ['move', 'line', 'line', 'line', 'line', 'close'], points, fillRule };
    expectRegion(setOf('union', [leaf('path', frame(0, 0, 90, 90), 0, { path })]));
  });

  it('closes an open path with a line', () => expectRegion(fixture('openPath')));

  it('takes the outline of a custom source from its extension', () =>
    expectRegion(fixture('star')));

  it('leaves a custom source without an outline out', () => {
    const star = fixture('star');
    const result = new BooleanResults({}).result(rootOf(star), lookupIn(star));
    expect(result).toEqual(read(patched(star, 'a', { visible: false })));
    expect(result.state).toBe('ok');
  });

  it('leaves a hidden source out: the first visible one is the base', () => {
    expectRegion(fixture('hiddenBottom'));
  });

  it('counts a locked source', () => {
    const set = fixture('subtract');
    expect(read(patched(set, 'b', { locked: true }))).toEqual(read(set));
  });

  it.each(OPS)('gives one source its own region under %s', (op) =>
    expectRegion(withOp(fixture('single'), op)),
  );

  it('is empty without an input', () => {
    expect(read(fixture('allHidden'))).toEqual({ state: 'empty' });
  });

  it.each(OPS)('takes a turned nested boolean by its own result under %s', (op) =>
    expectRegion(withOp(fixture('nested'), op)),
  );

  it('leaves a hidden nested boolean out', () => expectRegion(fixture('hiddenNested')));

  it('keeps an empty nested boolean as an empty input', () => {
    for (const [name, empty] of [
      ['emptyNestedTop', ['intersect']],
      ['emptyNestedBottom', ['intersect', 'subtract']],
    ] as const) {
      for (const op of OPS) {
        const set = withOp(fixture(name), op);
        if ((empty as readonly string[]).includes(op)) {
          expect(read(set), `${name} ${op}`).toEqual({ state: 'empty' });
        } else expectRegion(set);
      }
    }
  });

  it('is unavailable where the engine fails, also through a nested boolean', () => {
    expect(read(fixture('failClosed'))).toEqual({ state: 'unavailable', code: 'failed' });
    expect(read(fixture('failedNested'))).toEqual({ state: 'unavailable', code: 'failed' });
    // A hidden one is no input.
    expect(read(patched(fixture('failedNested'), 'inner', { visible: false })).state).toBe('ok');
  });

  it('is unavailable over the size bound, and an outer boolean names its first such input', () => {
    // A saw of `n` lines over the unit box.
    const saw = (n: number) =>
      leaf('path', frame(0, 0, 4000, 10), 0, {
        path: {
          verbs: ['move', ...Array.from({ length: n - 1 }, () => 'line'), 'close'],
          points: Array.from({ length: n }, (_, i) =>
            i === n - 1 ? [1, 0] : [i / n, i % 2 === 0 ? 0.9 : 1],
          ).flat(),
          fillRule: 'nonzero',
        },
      });
    const tooLarge = { state: 'unavailable', code: 'too-large' };
    const over = setOf('union', [saw(BOOLEAN_MAX_SEGMENTS + 1)]);
    expect(read(over)).toEqual(tooLarge);
    expect(read(setOf('union', [saw(BOOLEAN_MAX_SEGMENTS)])).state).not.toBe('unavailable');

    const failing = fixture('failClosed');
    const outer = (children: readonly string[]): SourceSet => ({
      root: 'outer',
      nodes: {
        ...failing.nodes,
        s0: over.nodes.s0!,
        big: booleanNode('union', ['s0']),
        outer: booleanNode('union', children),
      },
    });
    expect(read(outer(['big', 'root']))).toEqual(tooLarge);
    expect(read(outer(['root', 'big']))).toEqual({ state: 'unavailable', code: 'failed' });
  });

  it.each([1, 2, 3, 4])(
    'agrees with the oracle on 500 random source sets, part %i',
    (part) => {
      const rand = mulberry32(0x129 * part);
      const wrong: number[] = [];
      const unavailable: number[] = [];
      const cache = newCache();
      for (let i = 0; i < 500; i += 1) {
        const set = randomSet(rand);
        const outcome = read(set, cache);
        if (outcome.state === 'unavailable') unavailable.push(i);
        else if (wrongPoints(set, outcome.state === 'ok' ? outcome.contours : []) > 0)
          wrong.push(i);
        cache.keep([]);
      }
      expect(wrong).toEqual([]);
      expect(unavailable).toEqual([]);
    },
    120_000,
  );
});

describe('V129-A02 the cache (R4, C2)', () => {
  /** The engine runs that `after` costs once `before` has been read. */
  const runsAfter = (before: SourceSet, after: SourceSet): number => {
    const cache = newCache();
    read(before, cache);
    const { runs, reuses } = cache;
    const outcome = read(after, cache);
    expect(outcome).toEqual(read(after));
    if (cache.runs === runs) expect(cache.reuses).toBeGreaterThan(reuses);
    return cache.runs - runs;
  };
  const moved = (set: SourceSet, id: string) => {
    const box = set.nodes[id]!.frame;
    return patched(set, id, { frame: { ...box, x: box.x + 5 } });
  };

  it('computes one state once', () => {
    const cache = newCache();
    const first = read(fixture('nested'), cache);
    expect([cache.runs, cache.reuses]).toEqual([2, 0]);
    expect(read(fixture('nested'), cache)).toBe(first);
    expect([cache.runs, cache.reuses]).toEqual([2, 1]);
    // The nested boolean was computed on the way.
    const set = fixture('nested');
    cache.result(set.nodes.inner as BooleanView, lookupIn(set));
    expect([cache.runs, cache.reuses]).toEqual([2, 2]);
  });

  it.each(['mixed', 'nested', 'star'])(
    'computes nothing when the boolean moves, turns, resizes or is restyled (%s)',
    (name) => {
      const set = fixture(name);
      expect(runsAfter(set, moved(set, 'root'))).toBe(0);
      const other = { frame: frame(9, 9, 7, 7), rotation: 1, fills: [], opacity: 0.5, name: 'x' };
      expect(runsAfter(set, patched(set, 'root', other))).toBe(0);
    },
  );

  it('computes nothing for an edit elsewhere, a restyled or renamed source, or a hidden one', () => {
    const set = fixture('hiddenBottom');
    const elsewhere = { ...set, nodes: { ...set.nodes, z: leaf('ellipse', frame(0, 0, 9, 9), 0) } };
    expect(runsAfter(set, elsewhere)).toBe(0);
    expect(runsAfter(set, patched(set, 'b', { fills: [], opacity: 0.2, name: 'x' }))).toBe(0);
    expect(runsAfter(set, moved(set, 'a'))).toBe(0);
  });

  it('computes nothing for equal values in other objects', () => {
    for (const set of Object.values(FIXTURES)) {
      const copy = structuredClone(set);
      expect(runsAfter(set, copy)).toBe(0);
    }
  });

  it('computes again for every value that R2 lists', () => {
    const mixed = fixture('mixed');
    const star = fixture('star');
    const pen = mixed.nodes.c as unknown as { path: { points: number[]; verbs: string[] } };
    const points = [...pen.path.points];
    points[2] = 0.75;
    const changes: [string, SourceSet, SourceSet][] = [
      ['op', mixed, withOp(mixed, 'union')],
      ['x', mixed, moved(mixed, 'a')],
      ['y', mixed, patched(mixed, 'a', { frame: { ...mixed.nodes.a!.frame, y: 9 } })],
      ['width', mixed, patched(mixed, 'a', { frame: { ...mixed.nodes.a!.frame, width: 99 } })],
      ['height', mixed, patched(mixed, 'a', { frame: { ...mixed.nodes.a!.frame, height: 99 } })],
      ['rotation', mixed, patched(mixed, 'a', { rotation: 0.1 })],
      ['radii', mixed, patched(mixed, 'a', { cornerRadii: [1, 2, 3, 4] })],
      ['type', mixed, patched(mixed, 'a', { type: 'ellipse' })],
      ['points', mixed, patched(mixed, 'c', { path: { ...pen.path, points } })],
      ['fill rule', mixed, patched(mixed, 'c', { path: { ...pen.path, fillRule: 'nonzero' } })],
      [
        'verbs',
        mixed,
        patched(mixed, 'c', { path: { ...pen.path, verbs: ['move', 'cubic', 'close'] } }),
      ],
      ['custom data', star, patched(star, 'a', { data: { points: 6, innerRatio: 0.5 } })],
      ['order', mixed, patched(mixed, 'root', { children: ['b', 'a', 'c'] })],
      ['visibility', mixed, patched(mixed, 'a', { visible: false })],
      ['removal', mixed, patched(mixed, 'root', { children: ['a', 'b'] })],
    ];
    // The size of a turned nested boolean moves its result, which turns about the frame's centre.
    const nested = fixture('nested');
    const inner = nested.nodes.inner!.frame;
    const sharp = patched(mixed, 'a', { cornerRadii: [0, 0, 0, 0] });
    changes.push(
      ['nested width', nested, patched(nested, 'inner', { frame: { ...inner, width: 99 } })],
      ['nested height', nested, patched(nested, 'inner', { frame: { ...inner, height: 99 } })],
      ['sharp rectangle to ellipse', sharp, patched(sharp, 'a', { type: 'ellipse' })],
      ['rotation of an ellipse', mixed, patched(mixed, 'b', { rotation: 0.1 })],
      ['rotation of a path', mixed, patched(mixed, 'c', { rotation: 0.1 })],
      ['rotation of a custom node', star, patched(star, 'a', { rotation: 0.1 })],
    );
    for (const [what, before, after] of changes) expect(runsAfter(before, after), what).toBe(1);
  });

  it('computes both booleans when an inner source moves, the outer one alone when the inner one does', () => {
    const set = fixture('nested');
    expect(runsAfter(set, moved(set, 'b'))).toBe(2);
    expect(runsAfter(set, moved(set, 'inner'))).toBe(1);
    expect(runsAfter(set, patched(set, 'inner', { rotation: 1 }))).toBe(1);
    expect(runsAfter(set, withOp({ ...set, root: 'inner' }, 'exclude'))).toBe(1);
  });

  it('sees a changed source behind the same boolean object', () => {
    const set = fixture('nested');
    const cache = newCache();
    read(set, cache);
    const after = moved(set, 'b');
    expect(after.nodes.root).toBe(set.nodes.root);
    expect(read(after, cache)).toEqual(read(after));
  });

  it('takes a custom outline from its extension once per node object, and compares it by value', () => {
    let calls = 0;
    const counting: Pick<CustomRules, 'geometry'> = {
      geometry: (node) => {
        calls += 1;
        return STARS.geometry(node);
      },
    };
    const cache = new BooleanResults(counting);
    const set = fixture('star');
    read(set, cache);
    read(moved(set, 'b'), cache);
    expect([calls, cache.runs]).toEqual([1, 2]);
    // Another object of the same values: the extension builds a new outline, equal to the old one.
    read(structuredClone(set), cache);
    expect([calls, cache.runs]).toEqual([2, 2]);
  });

  it('keeps the results of the last two states and no more', () => {
    const cache = newCache();
    const set = fixture('nested');
    const state = (at: SourceSet) =>
      ['root', 'inner'].map((id) => [at.nodes[id] as BooleanView, lookupIn(at)] as const);
    let last = set;
    for (let i = 0; i < 200; i += 1) {
      last = moved(last, 'a');
      cache.keep(state(last));
      read(last, cache);
      // The outer boolean of this state and the one before; the inner one is the same in both.
      expect(cache.size).toBe(i === 0 ? 2 : 3);
    }
    expect(cache.runs).toBe(201);
    // A boolean that no one read still uses its result, and one state back is an undo away.
    const { runs } = cache;
    const other = moved(last, 'b');
    cache.keep(state(other));
    cache.keep(state(last));
    read(last, cache);
    expect(cache.runs).toBe(runs);
    cache.keep([]);
    cache.keep([]);
    expect(cache.size).toBe(0);
  });
});
