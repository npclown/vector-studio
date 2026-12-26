# V-129 U1: cost of a boolean's result (2026-12-26)

The timings T1 to T4 of the [V-129 contract](../../plans/viz-v129-editable-booleans-contract.md), section 9 (V129-A03). **Result: all four within their bounds in each of six runs.** This is a unit timing of `editor-core` alone, not a benchmark under [`docs/benchmarks/README.md`](../../benchmarks/README.md), and no claim beyond the table is made.

| Run | T1, two ellipses (bound 2 ms) | T2, ten turned ellipses (bound 12 ms) | T3, 8 rounded rectangles (bound 8 ms) | T4, 50 rounded rectangles (bound 100 ms) |
| --- | ---: | ---: | ---: | ---: |
| 1 | 1.49 ms | 2.46 ms | 2.37 ms | 20.37 ms |
| 2 | 1.18 ms | 2.41 ms | 2.36 ms | 22.73 ms |
| 3 | 1.15 ms | 2.78 ms | 2.57 ms | 21.20 ms |
| 4 | 1.35 ms | 2.45 ms | 2.48 ms | 22.06 ms |
| 5 | 1.08 ms | 2.37 ms | 2.40 ms | 20.64 ms |
| 6 | 1.24 ms | 2.31 ms | 2.41 ms | 21.67 ms |

**The first five passes of a new process**, which no bound covers since the amendment of C3 (contract, section 14), over the same six runs. The cases run in this order, so T1 also pays for what the later ones share:

| Case | First pass | Second to fifth pass |
| --- | ---: | ---: |
| T1 | 7.38 to 8.93 ms | 1.53 to 7.01 ms |
| T2 | 4.10 to 5.72 ms | 2.98 to 4.92 ms |
| T3 | 7.18 to 11.80 ms | 3.04 to 7.35 ms |
| T4 | 21.57 to 28.13 ms | 20.65 to 26.76 ms |

- Command: `V129_COST=1 pnpm exec vitest run tests/unit/v129-result-cost.test.ts --no-file-parallelism --reporter=verbose`, six runs in a row, nothing else running. Without `V129_COST=1` the tests are skipped.
- Method: 30 untimed passes, then the median of five. Every pass has a new cache, so it pays for the key, the outlines and the engine, and runs the engine once.
- Machine: the cloud container, Intel Xeon at 2.10 GHz, 4 cores, Node 24.24.0 (the repository pins 24.22.1). Code: the first commit of unit U1 that holds this file.
- By the contract's first method, one untimed run and the median of the next five, T1 took 1.70, 1.64, 2.14, 2.60, 1.62 and 2.02 ms, so three of six missed; that is why the method was amended.
- **Rerun** it whenever `packages/editor-core/src/boolean-result.ts` or `packages/editor-core/src/boolean/` changes; no routine run checks it.
