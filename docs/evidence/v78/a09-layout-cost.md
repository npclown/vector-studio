# V78-A09 layout cost

Contract: [viz-v78-auto-layout-options-contract.md](../../plans/viz-v78-auto-layout-options-contract.md), V78-A09.

## U2, wrap (2026-12-24)

**Result: PASS.** Bounds: 1,000 participants ≤ 5 ms, the 10-deep nest ≤ 1 ms, medians of 5.

| Run | 1,000 participants (100 fill) in lines | The same in one row (V34-A08) | 10-deep hug nest (V34-A08) |
| --- | ---: | ---: | ---: |
| 1 | 2.320 ms | 1.987 ms | 0.439 ms |
| 2 | 2.384 ms | 2.101 ms | 0.397 ms |
| 3 | 2.200 ms | 1.947 ms | 0.359 ms |

- Command: `npx vitest run tests/unit/v78-u2-wrap.test.ts tests/unit/v34-u2-auto-layout.test.ts --no-file-parallelism --reporter=verbose`, three runs, nothing else running.
- Machine: the cloud container (x86_64, 4 cores, Node 22.24.0), on the change that adds this record.
- The V34-A08 row is slower than its record of 2026-11-12 (1.0 to 1.1 ms). The change is not the cause: run right after each other, the old and the new `auto-layout.ts` and `draft.ts` gave 1.6 to 2.1 ms and 1.7 to 2.6 ms, which this container's noise does not tell apart.
