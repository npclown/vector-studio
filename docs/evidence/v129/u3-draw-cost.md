# V-129 U3: cost of drawing booleans (2026-12-26)

The timings T5 and T6 of the [V-129 contract](../../plans/viz-v129-editable-booleans-contract.md), section 9 (V129-A10). **Result: both within their bounds in each of three runs.** This is a unit timing of `editor-core` with a renderer that draws nothing, not a benchmark under [`docs/benchmarks/README.md`](../../benchmarks/README.md), and supports no claim about frame rate.

Each figure is the median of five differences between a page with booleans and the same page with their equal paths.

| Run | T5, first projection of 1,000 resized instances (bound 2,000 ms) | T6, one move of a source beside 200 other booleans (bound 4 ms) |
| --- | ---: | ---: |
| 1 | 1,046 ms | 1.26 ms |
| 2 | 1,067 ms | 1.25 ms |
| 3 | 1,034 ms | 2.20 ms |

- In T5 the page with booleans took about 1,090 to 1,170 ms and the page with paths 72 to 98 ms; the untimed first pass took 1,330 to 1,370 ms. In T6 the first five passes, which no bound covers, took 9.5 to 10.1 ms for the first and 2.0 to 2.4 ms for the others.
- Command: `V129_COST=1 pnpm exec vitest run tests/unit/v129-draw-cost.test.ts --no-file-parallelism --reporter=verbose`, three runs in a row, nothing else running. Without `V129_COST=1` the tests are skipped.
- Method: T5 goes from a document to an attached renderer (`createEditor` and `attachRenderer`) with empty caches, the two pages in turn, after one untimed pass. T6 is one `gesture.replace` on each page in turn, after 30 untimed passes. The test-only check that compares a scoped projection with a full one is off while timing.
- Machine: the cloud container, 4 cores, Node 24.22.1. Code: the first commit of unit U3 that holds this file.
- The review of the unit timed two cases that no bound covers, with 1,000 resized instances: moving an unrelated layer took 5.7 ms a step against 2.9 ms on the page with paths, and 4.7 against 2.3 ms with the instances on another page. No engine runs then; the time is the walk over the booleans.
- **Rerun** it whenever the projector, the leaf memo or `packages/editor-core/src/boolean-result.ts` changes; no routine run checks it.
