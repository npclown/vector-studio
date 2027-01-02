import { describe, expect, it } from 'vitest';
import { BooleanResults } from '../../packages/editor-core/src/boolean-result.js';
import { stroke } from '../support/v129-documents.js';
import {
  booleanNode,
  frame,
  leaf,
  lookupIn,
  rootOf,
  setOf,
  type SourceNode,
  type SourceSet,
} from '../support/v129-sources.js';

// V175-A09, the timings T7 to T9 of C2 (docs/plans/viz-v175-boolean-sources-contract.md), measured
// as V129-C3 says. They run only with V129_COST=1, by the command in docs/evidence/v175: beside other
// work they measure that work.

const ellipse = leaf('ellipse', frame(0, 0, 100, 80), 0);
const across = (more: object = {}): SourceNode =>
  leaf('line', frame(-20, 10, 140, 60), 0, {
    ...{ points: [0, 0, 1, 1], startArrow: 'none', endArrow: 'none' },
    stroke: stroke(4, more),
  });
/** Half of each of 20 periods is a dash. */
const period = Math.hypot(140, 60) / 20;
const ten = Array.from({ length: 10 }, (_, i) =>
  leaf('ellipse', frame(40 * i, 15 * (i % 3), 70, 60), 0.2 * i),
);
const grouped = (): SourceSet => {
  const inner = Object.fromEntries(ten.map((node, i) => [`e${i}`, { ...node, id: `e${i}` }]));
  return {
    root: 'root',
    nodes: {
      ...(inner as unknown as Record<string, SourceNode>),
      base: leaf('rectangle', frame(0, 0, 430, 90), 0, { cornerRadii: [0, 0, 0, 0] }),
      group: leaf('group', frame(0, 0, 430, 90), 0, { children: Object.keys(inner) }),
      root: booleanNode('subtract', ['base', 'group']),
    },
  };
};

const CASES: readonly (readonly [string, number, SourceSet, number])[] = [
  ['T7', 3, setOf('union', [ellipse, across()]), 1],
  [
    'T8',
    10,
    setOf('union', [ellipse, across({ dash: { pattern: [period / 2, period / 2], phase: 0 } })]),
    1,
  ],
  ['T9', 20, grouped(), 1],
];

describe.runIf(process.env.V129_COST === '1')('V175-A09 cost of a result', () => {
  it.each(CASES)('%s within %d ms', (name, bound, set, regions) => {
    const pass = () => {
      const cache = new BooleanResults({});
      const start = performance.now();
      const outcome = cache.result(rootOf(set), lookupIn(set));
      const spent = performance.now() - start;
      expect([outcome.state, cache.runs, cache.regions]).toEqual(['ok', 1, regions]);
      return spent;
    };
    const five = () => Array.from({ length: 5 }, pass);
    const first = five();
    for (let round = 5; round < 30; round += 1) pass();
    const runs = five();
    const median = [...runs].sort((a, b) => a - b)[2]!;
    const text = (times: readonly number[]) => times.map((t) => t.toFixed(2)).join(' ');
    console.log(
      `V175-A09 ${name}: ${median.toFixed(2)} ms (${text(runs)}; first runs ${text(first)})`,
    );
    expect(median).toBeLessThanOrEqual(bound);
  });
});
