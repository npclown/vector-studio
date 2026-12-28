# V-147 record: variables for spacing, sizes, text and visibility

Contract: [V-147](../../plans/viz-v147-variables-sizes-text-contract.md).

## U1 (spacing, sizes and font size on layers), cloud, 2026-12-28 KST

Linux container, no GPU, Node 24.22.1, main 279c835b merged. No control changed, so there is no picture.

| Check | Criterion | Result |
| --- | --- | --- |
| The whole unit suite, `vitest run` in two shards, after the reviews' changes | A01, A02, A03, A05, A06, A12 | 11,098 passed, 20 skipped, before the last test of `v147-number-modes.test.ts` was added; new: `v147-number-model.test.ts` (42), `v147-number-commands.test.ts` (54), `v147-number-modes.test.ts` (82), `v147-number-random.test.ts` (14) |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A12 | passed |
| `pnpm test:v39-styles`, headless project (the export is read, the canvas is not) | A12 | 11 passed |
| The suites of A12 in headed Chrome and Edge | A12 | NOT RUN here: no GPU in the container; to be run on the main PC |

`v147-number-random.test.ts` holds 300 random sequences of 100 commands. It does not lay out again the frames that hold an instance that hugs, at any depth, which is more than the arrangements A05 exempts. Its second part compares gestures of 2 to 4 updates by `setVariableMode`, `setNodeVariableMode` or `updateVariable` with the last update alone, on 600 random trees each, and checks that gestures of mixed updates keep every binding on 300. The trees hold fill and hug sizes, frames with a mode of their own, absolute children and measured texts, but no groups, instances, rotation or paint updates between the others; the mixed updates are checked for their bindings only. The same comparison ran once on 12,000 trees for each command: 6 of the 36,000 gestures differed in the place or size of a layer, all in trees of 19 layers or more, and none in a sizing or a binding. The third review's own trees, which do hold more, differed about once in 630 gestures before its finding was fixed, and once in 230 with paint updates between; the fourth review's trees, about 30% of them with paint updates between, differed 4 times in 4,531 gestures and, with groups, rotation and instances, 2 times in 3,873, never in a sizing or a binding. Only a host's extension tool can send several such updates in one gesture; no tool of the studio does.

Before the reviews' changes, turning off each of these rules failed a test: the held constraints, also for a group; the sizes put back in a gesture, after a table change and after a bind; the later follow of layers a gesture puts back; the hug mark; the refit of a text. Reversing the order in which nested frames are written failed none, since the layout pass gives the same result. This was not repeated after them.

A06 is tested with this build's own reader held to revision 13. The reviewer also gave a document of revision 14 to the model built from main before this unit: `document.newer-version` at `/formatRevision`.

Documents without the eight keys, against `editor-core` of main 5c6a8982, in random gestures of resizes, moves, modes and variable updates with paint bindings (once, outside the repository): 3 of 24,000 gestures of three updates and 9 of 12,000 of six ended differently. Most keep a hug or fill size that main drops, or a place that main maps twice, when a layer goes back to an earlier state of the gesture; not every case was judged. Reviews 2 and 3 found no difference in single commands and none in gestures of resizes alone.
