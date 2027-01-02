# V-175 U1: cost of a boolean with a line or a group (2027-01-02)

The timings T7 to T9 of the [V-175 contract](../../plans/viz-v175-boolean-sources-contract.md), section 9 (V175-A09). **Result: all three within their bounds in each of three runs.** This is a unit timing of `editor-core` alone, not a benchmark under [`docs/benchmarks/README.md`](../../benchmarks/README.md), and no claim beyond the table is made.

| Run | T7, an ellipse and a solid line (bound 3 ms) | T8, the same with 20 dashes (bound 10 ms) | T9, a rectangle minus a group of ten ellipses (bound 20 ms) |
| --- | ---: | ---: | ---: |
| 1 | 1.20 ms | 1.56 ms | 4.38 ms |
| 2 | 1.11 ms | 1.58 ms | 4.36 ms |
| 3 | 1.33 ms | 1.61 ms | 4.39 ms |

- The first five passes of a new process, which no bound covers, took 1.78 to 11.48 ms for T7, 2.08 to 5.61 ms for T8 and 4.89 to 7.70 ms for T9.
- V-129's timings in the same three runs, whose code this unit changed, are within their bounds: T1 0.99 to 1.02 ms (2), T2 2.42 to 3.27 ms (12), T3 2.45 to 3.65 ms (8), T4 24.41 to 25.29 ms (100), T5 1,154 to 1,212 ms (2,000), T6 1.19 to 1.74 ms (4). T4 and T5 read a little higher than in the records of 2026-12-26 (20 to 23 ms, 1,034 to 1,067 ms). The base commit was not timed on this machine, so whether the change or the machine is the cause is not known.
- Command: `V129_COST=1 pnpm exec vitest run tests/unit/v175-region-cost.test.ts tests/unit/v129-result-cost.test.ts tests/unit/v129-draw-cost.test.ts --no-file-parallelism --reporter=verbose`, three runs in a row. Without `V129_COST=1` the tests are skipped.
- Method: 30 untimed passes, then the median of five, each with a new cache, so it pays for the key, the stroke's region, the group's union and the engine.
- Machine: the cloud container, Intel Xeon at 2.10 GHz, 4 cores, Node 24.22.1. Code: the first commit of unit U1 that holds this file.
- **Rerun** it whenever `packages/editor-core/src/boolean-result.ts`, `stroke-region.ts` or `packages/editor-core/src/boolean/` changes; no routine run checks it.
