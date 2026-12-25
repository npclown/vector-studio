# V-125 U3: cost of an expansion with instances that hug (2026-12-26)

The timings T1 and T2 of the [V-125 contract](../../plans/viz-v125-layout-components-contract.md), section 10, repeated after unit U3 changed the files they depend on. **Result: both within their bounds.** This is a unit timing of `editor-core` alone, not a benchmark under [`docs/benchmarks/README.md`](../../benchmarks/README.md), and no claim beyond the tables is made.

| Run | T1, one label in a button of a width set by hand (bound 1 ms) | T2, 1,000 buttons as wide as their labels, new cache (bound 150 ms) |
| --- | ---: | ---: |
| 1 | 0.149 ms | 84.9 ms |
| 2 | 0.291 ms | 88.1 ms |
| 3 | 0.190 ms | 81.9 ms |
| 4 | 0.166 ms | 83.3 ms |
| 5 | 0.176 ms | 96.1 ms |
| 6 | 0.162 ms | 88.0 ms |

| Run of V-124 | T1 (bound 1 ms) | T2 (bound 150 ms) |
| --- | ---: | ---: |
| 1 | 0.235 ms | 69.0 ms |
| 2 | 0.241 ms | 62.8 ms |
| 3 | 0.256 ms | 68.8 ms |

- Commands: `V125_COST=1 npx vitest run tests/unit/v125-layout-cost.test.ts --no-file-parallelism --reporter=verbose`, six runs in a row, then `V124_COST=1` with `tests/unit/v124-layout-cost.test.ts`, three runs; nothing else running.
- Method and scenario: as in the [record of U2](u2-layout-cost.md). None of the instances in T1 and T2 hugs; what an edit of many hugging instances costs is T3 and T4, with U4.
- Machine: the cloud container, Intel Xeon at 2.10 GHz, 4 cores, Node 24.22.1. The record of U2 names a processor of 2.30 GHz, so the two records do not compare the units.
- **Rerun** it whenever `packages/editor-core/src/expansion.ts`, `instance-layout.ts` or `auto-layout.ts` changes; no routine run checks it.
