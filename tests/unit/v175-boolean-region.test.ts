import { serializeDocument } from '@vector-studio/model';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BooleanResults } from '../../packages/editor-core/src/boolean-result.js';
import type { BooleanOutcome, BooleanView } from '../../packages/editor-core/src/boolean-result.js';
import type { BooleanOp } from '../../packages/editor-core/src/boolean/index.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import {
  booleanNode,
  frame,
  leaf,
  lookupIn,
  patched,
  randomSet,
  rootOf,
  setOf,
  STARS,
  wrongPoints,
  type SourceNode,
  type SourceSet,
} from '../support/v129-sources.js';
import { stroke } from '../support/v129-documents.js';
import { fixturePage, PAGE_FILE, readPage, setIn } from '../support/v175-documents.js';

// V-175 U1 (docs/plans/viz-v175-boolean-sources-contract.md): the regions of lines and groups in a
// boolean (A02) and the cache that keeps them (A03).

const OPS: readonly BooleanOp[] = ['union', 'subtract', 'intersect', 'exclude'];
const newCache = () => new BooleanResults(STARS);
const read = (set: SourceSet, cache = newCache()): BooleanOutcome =>
  cache.result(rootOf(set), lookupIn(set));
const contoursOf = (outcome: BooleanOutcome) => (outcome.state === 'ok' ? outcome.contours : []);

/** The result covers what oracle (1) says, 0.02 page units about each boundary aside. */
function expectRegion(set: SourceSet, at = ''): void {
  const outcome = read(set);
  expect(outcome.state, at).not.toBe('unavailable');
  expect(wrongPoints(set, contoursOf(outcome), 256, 0.02), at).toBe(0);
}

if (process.env.V175_WRITE === '1') {
  mkdirSync(path.dirname(PAGE_FILE), { recursive: true });
  writeFileSync(PAGE_FILE, `${serializeDocument(fixturePage())}\n`);
}
const PAGE = readPage();
const fixture = (id: string): SourceSet => setIn(PAGE, id);
const BOOLEANS = Object.values(PAGE.nodes)
  .filter((node) => node.type === 'boolean')
  .map((node) => node.id);

const bar = (more: object = {}): SourceNode =>
  leaf('line', frame(0, 0, 100, 60), 0, {
    ...{ points: [0, 0, 1, 1], startArrow: 'none', endArrow: 'none' },
    stroke: stroke(8),
    ...more,
  });
const square = leaf('rectangle', frame(10, 10, 60, 40), 0, { cornerRadii: [0, 0, 0, 0] });

describe('V175-A02 the regions of lines and groups (G2, G3, R1)', () => {
  it('reads the committed fixture', () => {
    expect(serializeDocument(PAGE)).toBe(serializeDocument(fixturePage()));
  });

  it.each(BOOLEANS)('covers what its sources say: %s', (id) => {
    for (const op of OPS) expectRegion(patched(fixture(id), id, { op }), op);
  });

  it('takes every stroke that draws, whatever its colour, and no other', () => {
    const clear = stroke(20, { color: { r: 0, g: 0, b: 0, a: 0 } });
    const set = setOf('union', [bar({ moreStrokes: [stroke(0), clear] })]);
    expect(read(set)).toEqual(read(setOf('union', [bar({ moreStrokes: [clear] })])));
    expect(read(set)).not.toEqual(read(setOf('union', [bar()])));
  });

  it.each([
    ['a line without a stroke', bar({ stroke: null })],
    ['a line of width 0', bar({ stroke: stroke(0) })],
    ['a line of no length with butt ends', bar({ points: [0, 0, 0, 0] })],
    ['a group of a hidden child', null],
  ])('keeps an empty region as an input: %s', (_, source) => {
    const empty = source ?? leaf('group', frame(0, 0, 9, 9), 0, { children: ['hidden'] });
    const held = (op: BooleanOp, sources: readonly SourceNode[]) => {
      const set = setOf(op, sources);
      const hidden = leaf('ellipse', frame(0, 0, 9, 9), 0, { visible: false });
      return { ...set, nodes: { ...set.nodes, hidden } };
    };
    for (const op of OPS) {
      const [below, above] = [held(op, [empty, square]), held(op, [square, empty])];
      for (const set of [below, above]) expectRegion(set, op);
      expect(read(below).state, op).toBe(op === 'subtract' || op === 'intersect' ? 'empty' : 'ok');
      expect(read(above).state, op).toBe(op === 'intersect' ? 'empty' : 'ok');
    }
    // A hidden one is no input at all.
    expect(read(held('intersect', [square, { ...empty, visible: false }])).state).toBe('ok');
  });

  it('leaves a custom child without an outline out of its group', () => {
    const set: SourceSet = {
      root: 'root',
      nodes: {
        star: leaf('custom', frame(0, 0, 50, 50), 0, {
          customType: 'ext.star',
          data: { points: 5, innerRatio: 0.5 },
        }),
        square,
        g: leaf('group', frame(0, 0, 90, 90), 0, { children: ['star', 'square'] }),
        root: booleanNode('union', ['g']),
      },
    };
    const without = new BooleanResults({}).result(rootOf(set), lookupIn(set));
    expect(without).toEqual(read(patched(set, 'star', { visible: false })));
    expect(without).not.toEqual(read(set));
  });

  it('is unavailable with the code of a line that is too large, the first in paint order', () => {
    const many = bar({
      frame: frame(0, 0, 9000, 0),
      points: [0, 0, 1, 0],
      stroke: stroke(2, { dash: { pattern: [1, 1], phase: 0 } }),
    });
    const tooLarge = { state: 'unavailable', code: 'too-large' };
    expect(read(setOf('union', [square, many]))).toEqual(tooLarge);
    const grouped = setOf('union', [
      square,
      leaf('group', frame(0, 0, 9, 9), 0, { children: ['m'] }),
    ]);
    const nodes = { ...grouped.nodes, m: many };
    expect(read({ ...grouped, nodes })).toEqual(tooLarge);
    expect(read(patched({ ...grouped, nodes }, 'm', { visible: false })).state).toBe('ok');
  });

  it.each([1, 2, 3, 4])(
    'agrees with the oracle on 500 random source sets with lines and groups, part %i',
    (part) => {
      const rand = mulberry32(0x175 * part);
      const wrong: number[] = [];
      const unavailable: string[] = [];
      const seen = { line: 0, group: 0, deep: 0, ok: 0 };
      const cache = newCache();
      for (let i = 0; i < 500; i += 1) {
        const set = randomSet(rand, true);
        const nodes = Object.values(set.nodes);
        seen.line += nodes.some(({ type }) => type === 'line') ? 1 : 0;
        const groups = nodes.flatMap((node) =>
          node.type === 'group' ? [node as unknown as BooleanView] : [],
        );
        seen.group += groups.length > 0 ? 1 : 0;
        const holds = (ids: readonly string[]) => ids.some((id) => set.nodes[id]!.type === 'group');
        seen.deep += groups.some(({ children }) => holds(children)) ? 1 : 0;
        const outcome = read(set, cache);
        seen.ok += outcome.state === 'ok' ? 1 : 0;
        if (outcome.state === 'unavailable') unavailable.push(`${i} ${outcome.code}`);
        else if (wrongPoints(set, contoursOf(outcome), 256, 0.02) > 0) wrong.push(i);
        cache.keep([]);
      }
      expect({ wrong, unavailable }).toEqual({ wrong: [], unavailable: [] });
      for (const count of Object.values(seen)) expect(count).toBeGreaterThan(50);
    },
    120_000,
  );
});

describe('V175-A03 the cache of the regions (R2, R3, C1)', () => {
  /** The runs and the regions that reading `after` costs once `before` has been read. */
  const cost = (before: SourceSet, after: SourceSet): [number, number] => {
    const cache = newCache();
    read(before, cache);
    const { runs, regions } = cache;
    expect(read(after, cache)).toEqual(read(after));
    return [cache.runs - runs, cache.regions - regions];
  };
  const moved = (set: SourceSet, id: string) => {
    const box = set.nodes[id]!.frame;
    return patched(set, id, { frame: { ...box, x: box.x + 5 } });
  };
  const deep = fixture('deep');

  it('builds each once', () => {
    const cache = newCache();
    read(deep, cache);
    // The line, the inner group and the group.
    expect([cache.runs, cache.regions]).toEqual([1, 3]);
    read(deep, cache);
    read(structuredClone(deep), cache);
    expect([cache.runs, cache.regions]).toEqual([1, 3]);
  });

  it('costs nothing for what the region does not depend on', () => {
    const colour = {
      stroke: { ...stroke(4, { cap: 'square' }), color: { r: 1, g: 1, b: 0, a: 0.1 } },
    };
    for (const [id, patch] of [
      ['dL', colour],
      ['dL', { opacity: 0.1, name: 'x', locked: true }],
      ['dE', { fills: [], opacity: 0.1 }],
      ['dG', { opacity: 0.1, blendMode: 'multiply', effects: [], name: 'x' }],
      ['deep', { frame: frame(9, 9, 99, 99), rotation: 1 }],
    ] as const) {
      expect(cost(deep, patched(deep, id, patch)), id).toEqual([0, 0]);
    }
  });

  it('runs the boolean alone when a group or a line moves or turns in it', () => {
    expect(cost(deep, moved(deep, 'dG'))).toEqual([1, 0]);
    expect(cost(deep, patched(deep, 'dG', { rotation: 1 }))).toEqual([1, 0]);
    expect(cost(fixture('solid'), moved(fixture('solid'), 'solidL'))).toEqual([1, 0]);
    // A line that moves in its group: the group's region, and not the line's.
    expect(cost(deep, moved(deep, 'dL'))).toEqual([1, 1]);
    expect(cost(deep, moved(deep, 'dE'))).toEqual([1, 2]);
  });

  it('builds the line and the groups around it for a new width, and for each value of R2', () => {
    const plain = stroke(4, { cap: 'square' });
    const line = deep.nodes.dL!.frame;
    for (const [what, patch] of Object.entries({
      width: { stroke: { ...plain, width: 5 } },
      cap: { stroke: { ...plain, cap: 'round' } },
      dash: { stroke: { ...plain, dash: { pattern: [5, 4], phase: 0 } } },
      join: { stroke: { ...plain, join: 'bevel' } },
      miterLimit: { stroke: { ...plain, miterLimit: 1 } },
      second: { moreStrokes: [stroke(9)] },
      points: { points: [0, 1, 1, 0] },
      startArrow: { startArrow: 'triangle' },
      endArrow: { endArrow: 'line' },
      size: { frame: { ...line, width: 20 } },
    })) {
      expect(cost(deep, patched(deep, 'dL', patch)), what).toEqual([1, 2]);
    }
  });

  it('shares the region of two groups equal in value', () => {
    const copies: Record<string, SourceNode> = { ...fixture('groupUnion').nodes };
    const group = copies.uG as SourceNode & { children: readonly string[] };
    const children = group.children.map((id) => `${id}-copy`);
    group.children.forEach((id, i) => {
      copies[children[i]!] = structuredClone(copies[id]!);
    });
    copies.other = { ...group, frame: frame(0, 30, 100, 24), children } as SourceNode;
    copies.groupUnion = booleanNode('union', ['uR', 'uG', 'other']);
    const cache = newCache();
    read({ root: 'groupUnion', nodes: copies }, cache);
    expect([cache.runs, cache.regions]).toEqual([1, 1]);
  });

  it('sees a changed child behind the same group and boolean objects', () => {
    const cache = newCache();
    read(deep, cache);
    for (const after of [
      patched(deep, 'dL', { stroke: stroke(9) }),
      moved(deep, 'dE'),
      patched(deep, 'dP', { visible: false }),
    ]) {
      expect(read(after, cache)).toEqual(read(after));
      expect(read(after)).not.toEqual(read(deep));
    }
  });

  it('keeps the regions of the last two states', () => {
    const cache = newCache();
    const state = (set: SourceSet) => cache.keep([[rootOf(set), lookupIn(set)]]);
    state(deep);
    read(deep, cache);
    expect(cache.size).toBe(4);
    for (const _ of [1, 2, 3]) {
      void _;
      state(deep);
    }
    expect(cache.size).toBe(4);
    state(setOf('union', []));
    expect(cache.size).toBe(4);
    state(setOf('union', []));
    expect(cache.size).toBe(0);
  });
});
