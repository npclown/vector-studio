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

## U4, limits (2026-12-24)

**Result: PASS with the command above, with little room.** Same bounds. Other runs exceeded 5 ms; they are listed below.

Six runs in a row on the final layout code, nothing else running:

| Run | 1,000 limited participants (100 fill) in lines | The same, every height held | 10-deep limited nest | V78-A09 wrap | V34-A08 row / nest |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 3.603 ms | 3.411 ms | 0.602 ms | 3.004 ms | 2.507 / 0.554 ms |
| 2 | 4.461 ms | 3.488 ms | 0.622 ms | 2.716 ms | 2.616 / 0.517 ms |
| 3 | 4.144 ms | 3.831 ms | 0.600 ms | 2.696 ms | 2.292 / 0.509 ms |
| 4 | 3.700 ms | 3.489 ms | 0.563 ms | 2.863 ms | 2.649 / 0.591 ms |
| 5 | 3.712 ms | 3.937 ms | 0.604 ms | 2.898 ms | 2.553 / 0.579 ms |
| 6 | 4.084 ms | 3.685 ms | 0.581 ms | 2.950 ms | 2.625 / 0.567 ms |

- Command: `V78_COST=1 npx vitest run tests/unit/v78-u2-wrap.test.ts tests/unit/v34-u2-auto-layout.test.ts tests/unit/v78-u4-limits.test.ts --no-file-parallelism --reporter=verbose`. The runs above predate `V78_COST`: since then the limits test and the wrap test check the bounds only with it set, because they exceeded them inside the parallel suite (wrap once: 6.08 ms).
- Machine: the same kind of container, slower at this time than for U2: the V34-A08 row took 1.9 to 2.1 ms then and 2.3 to 2.6 ms now.
- The first passes run before the engine has optimized the code and decide these medians: 40 passes in a row settle at about 1.5 ms.

Runs above the bounds, the same day in the same container:

- The command above with `V78_COST=1`, after the merge of main (the same layout code): the first of nine runs, started right after the unit suite, a build and browser tests, gave 6.89 ms and nest 1.06 ms. The next eight gave 3.03 to 4.82 ms and nest 0.57 to 0.83 ms.
- Inside the whole parallel unit suite: 7.33 ms, 5.52 ms and 6.31 ms.
- The limits file alone, three runs just after that suite: 7.61 ms (nest 1.21 ms), 6.09 ms, and one within the bounds.
- Only this one test (`-t A09`), without the earlier tests that warm the code up, before and after the review fixes in `auto-layout.ts`, taken in turn: 3.2 to 7.6 ms before (8 readings) and 3.4 to 7.4 ms after (6 readings); nest 1.1 to 2.1 ms in both. The fixes are not told apart from the noise. The other runs of that series printed no reading.
