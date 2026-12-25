# V-124 U1: cost of the layout step (2026-12-25)

The timings T1 and T2 of the [V-124 contract](../../plans/viz-v124-instance-auto-layout-contract.md), section 6. **Result: both within their bounds.** This is a unit timing of `editor-core` alone, not a benchmark under [`docs/benchmarks/README.md`](../../benchmarks/README.md), and no claim beyond the table is made.

| Run | T1, one label in the button of a card (bound 1 ms) | T2, 1,000 chips on a new cache (bound 150 ms) |
| --- | ---: | ---: |
| 1 | 0.357 ms | 57.8 ms |
| 2 | 0.403 ms | 52.4 ms |
| 3 | 0.365 ms | 59.5 ms |
| 4 | 0.391 ms | 53.7 ms |
| 5 | 0.215 ms | 68.3 ms |
| 6 | 0.415 ms | 62.9 ms |

- Command: `V124_COST=1 npx vitest run tests/unit/v124-layout-cost.test.ts --no-file-parallelism --reporter=verbose`, six runs in a row, nothing else running. Without `V124_COST=1` the tests are skipped.
- Method (V34-Q8): 30 untimed passes, then the lowest of five medians of five. The cache holds V-34's fake layouter behind the editor's text cache. T1 writes a new label in every pass; T2 starts every pass with an empty text cache, so each pass measures 1,000 texts.
- Machine: the cloud container, Intel Xeon at 2.10 GHz, 4 cores, Node 24.22.1.
- Both times include the plain run and the laid-out run (V124-L7). The fake layouter costs less than a browser's text layout, which unit U2 brings in.
- **U2 (2026-12-25):** `expansion.ts` changed only in how it calls the layouter. Three more runs of the same command on the same kind of container: T1 0.263, 0.338 and 0.413 ms, T2 68.8, 67.6 and 66.5 ms, both within their bounds. The editor now gives its cache the browser's text layout, whose cost these timings do not hold.
- **Rerun** it whenever `packages/editor-core/src/expansion.ts` or `auto-layout.ts` changes; no routine run checks it.
