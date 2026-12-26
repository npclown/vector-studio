# V-125 U4: cost of an edit that keeps the sizes of instances (2026-12-26)

The timings T1 to T4 of the [V-125 contract](../../plans/viz-v125-layout-components-contract.md), section 10. **Result: all within their bounds.** This is a unit timing of `editor-core` alone, not a benchmark under [`docs/benchmarks/README.md`](../../benchmarks/README.md), and no claim beyond the tables is made.

| Run | T1 (bound 1 ms) | T2 (bound 150 ms) | T3, 1,000 instances (bound 300 ms) | T3, 100 instances (bound 30 ms) | T4 (bound 60 ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 0.122 ms | 75.5 ms | 100.6 ms | 9.6 ms | 30.4 ms |
| 2 | 0.125 ms | 86.5 ms | 86.0 ms | 10.0 ms | 31.4 ms |
| 3 | 0.094 ms | 85.5 ms | 86.2 ms | 8.2 ms | 26.4 ms |
| 4 | 0.174 ms | 89.3 ms | 86.8 ms | 8.3 ms | 26.9 ms |
| 5 | 0.126 ms | 86.6 ms | 86.4 ms | 10.2 ms | 31.3 ms |
| 6 | 0.131 ms | 77.4 ms | 99.7 ms | 9.8 ms | 30.0 ms |

| Run of V-124 | T1 (bound 1 ms) | T2 (bound 150 ms) |
| --- | ---: | ---: |
| 1 | 0.200 ms | 58.5 ms |
| 2 | 0.296 ms | 61.6 ms |
| 3 | 0.342 ms | 61.7 ms |

- T1 and T2: as in the [record of U2](u2-layout-cost.md). T3: one `setText` on the label inside the button component while its hugging instances, each with its own label, sit ten to a row in auto-layout rows. T4: the same with 1,000 instances without overrides. The time is that of `editor.execute`, without a drawing. In T3 no instance changes its size, since each has its own label; in T4 every pass changes the size of each, and every row moves. Each pass measures every instance once, which the test checks.
- Commands: `V125_COST=1 npx vitest run tests/unit/v125-layout-cost.test.ts --no-file-parallelism --reporter=verbose`, six runs in a row, then `V124_COST=1` with `tests/unit/v124-layout-cost.test.ts`, three runs; nothing else running. Method: V34-Q8, 30 untimed passes, then the lowest of five medians of five, with V-34's fake layouter, which costs less than a browser's.
- Machine: the cloud container, Intel Xeon at 2.10 GHz, 4 cores, Node 24.22.1.
- **Rerun** it whenever `packages/editor-core/src/expansion.ts`, `instance-layout.ts`, `instance-sizes.ts`, `auto-layout.ts` or the layout pass of `draft.ts` changes; no routine run checks it.
