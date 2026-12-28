# V-147 record: variables for spacing, sizes, text and visibility

Contract: [V-147](../../plans/viz-v147-variables-sizes-text-contract.md).

## U1 (spacing, sizes and font size on layers), cloud, 2026-12-28 KST

Linux container, no GPU, Node 24.22.1. No control changed, so there is no picture. The unit suite ran on main 82b39f37 before main 5ec4e5e0 (V-144 and V-146, no package changed) was merged in.

| Check | Criterion | Result |
| --- | --- | --- |
| The whole unit suite, `vitest run` in two shards | A01, A02, A03, A05, A06, A12 | 10,992 passed, 20 skipped; new: `v147-number-model.test.ts` (42), `v147-number-commands.test.ts` (54), `v147-number-modes.test.ts` (70), `v147-number-random.test.ts` (10) |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A12 | passed |
| `pnpm test:v39-styles`, headless project (the export is read, the canvas is not) | A12 | 11 passed |
| The suites of A12 in headed Chrome and Edge | A12 | NOT RUN here: no GPU in the container; to be run on the main PC |

`v147-number-random.test.ts` holds 300 random sequences of 100 commands. Turning off each of these rules fails a test: the held constraints, also for a group; the sizes put back in a gesture, after a table change and after a bind; the later follow of layers a gesture puts back; the hug mark; the refit of a text. Reversing the order in which nested frames are written fails none, since the layout pass gives the same result.
