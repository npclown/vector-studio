# V-125 U2: cost of laying an instance out in its box (2026-12-26)

The timings T1 and T2 of the [V-125 contract](../../plans/viz-v125-layout-components-contract.md), section 10. **Result: both within their bounds.** This is a unit timing of `editor-core` alone, not a benchmark under [`docs/benchmarks/README.md`](../../benchmarks/README.md), and no claim beyond the table is made.

| Run | T1, one label in a button of a width set by hand (bound 1 ms) | T2, 1,000 buttons as wide as their labels, new cache (bound 150 ms) |
| --- | ---: | ---: |
| 1 | 0.134 ms | 75.7 ms |
| 2 | 0.136 ms | 75.6 ms |
| 3 | 0.128 ms | 76.1 ms |
| 4 | 0.130 ms | 75.2 ms |
| 5 | 0.132 ms | 75.7 ms |
| 6 | 0.136 ms | 79.4 ms |

- Command: `V125_COST=1 npx vitest run tests/unit/v125-layout-cost.test.ts --no-file-parallelism --reporter=verbose`, six runs in a row, nothing else running. Without `V125_COST=1` the tests are skipped.
- Method (V34-Q8): 30 untimed passes, then the lowest of five medians of five. The cache holds V-34's fake layouter behind the editor's text cache. T1 writes a new label in every pass; T2 starts every pass with an empty text cache, so each pass measures 1,000 texts. In T2 the stored size of each button is its content size, as unit U4 will keep it; every button still pays both runs.
- Machine: the cloud container, Intel Xeon at 2.30 GHz, 4 cores, Node 24.22.1.
- Both times include the plain run and the laid-out run (V125-X6). The fake layouter costs less than a browser's text layout.
- The timings of V-124 on the same machine, three runs after this change: T1 0.243, 0.373 and 0.285 ms (bound 1), T2 63.3, 63.9 and 63.3 ms (bound 150).
- **Rerun** it whenever `packages/editor-core/src/expansion.ts`, `instance-layout.ts` or `auto-layout.ts` changes; no routine run checks it.
