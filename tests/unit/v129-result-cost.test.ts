import { describe, expect, it } from 'vitest';
import { BooleanResults } from '../../packages/editor-core/src/boolean-result.js';
import { frame, leaf, lookupIn, rootOf, setOf, type SourceSet } from '../support/v129-sources.js';

// V129-A03, the timings T1 to T4 of C3 (docs/plans/viz-v129-editable-booleans-contract.md). They
// run only with V129_COST=1, by the command in docs/evidence/v129: beside other work they measure
// that work. Rerun them when `boolean-result.ts` or the engine under `boolean/` changes.

const ellipses = (boxes: readonly (readonly [number, number, number, number])[], turn = 0) =>
  boxes.map((box, i) => leaf('ellipse', frame(...box), turn * i));

const rounded = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    leaf('rectangle', frame(45 * (i % 10), 45 * Math.floor(i / 10), 60, 60), 0.05 * i, {
      cornerRadii: [8, 8, 8, 8],
    }),
  );

const CASES: readonly (readonly [string, number, SourceSet])[] = [
  [
    'T1',
    2,
    setOf(
      'union',
      ellipses([
        [0, 0, 100, 80],
        [30, 20, 90, 90],
      ]),
    ),
  ],
  [
    'T2',
    12,
    setOf(
      'union',
      ellipses(
        Array.from({ length: 10 }, (_, i) => [40 * i, 15 * (i % 3), 70, 60] as const),
        0.2,
      ),
    ),
  ],
  ['T3', 8, setOf('union', rounded(8))],
  ['T4', 100, setOf('union', rounded(50))],
];

describe.runIf(process.env.V129_COST === '1')('V129-A03 cost of a result', () => {
  it.each(CASES)('%s within %d ms', (name, bound, set) => {
    // Key, outlines and engine: a new cache for each run.
    const pass = () => {
      const cache = new BooleanResults({});
      const start = performance.now();
      const outcome = cache.result(rootOf(set), lookupIn(set));
      const spent = performance.now() - start;
      expect([outcome.state, cache.runs]).toEqual(['ok', 1]);
      return spent;
    };
    const five = () => Array.from({ length: 5 }, pass);
    const middle = (times: readonly number[]) => [...times].sort((a, b) => a - b)[2]!;
    // 30 untimed passes, of which the first five are printed, then the median of five.
    const first = five();
    for (let round = 5; round < 30; round += 1) pass();
    const runs = five();
    const median = middle(runs);
    const text = (times: readonly number[]) => times.map((t) => t.toFixed(2)).join(' ');
    console.log(
      `V129-A03 ${name}: ${median.toFixed(2)} ms (${text(runs)}; first runs ${text(first)})`,
    );
    expect(median).toBeLessThanOrEqual(bound);
  });
});
