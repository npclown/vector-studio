# V-147 record: variables for spacing, sizes, text and visibility

Contract: [V-147](../../plans/viz-v147-variables-sizes-text-contract.md).

## U1 (spacing, sizes and font size on layers), cloud, 2026-12-28 KST

Linux container, no GPU, Node 24.22.1, main 5ec4e5e0 merged. No control changed, so there is no picture.

| Check | Criterion | Result |
| --- | --- | --- |
| The whole unit suite, `vitest run` in two shards, after the reviews' changes | A01, A02, A03, A05, A06, A12 | 11,014 passed, 20 skipped; new: `v147-number-model.test.ts` (42), `v147-number-commands.test.ts` (54), `v147-number-modes.test.ts` (80), `v147-number-random.test.ts` (14) |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A12 | passed |
| `pnpm test:v39-styles`, headless project (the export is read, the canvas is not) | A12 | 11 passed |
| The suites of A12 in headed Chrome and Edge | A12 | NOT RUN here: no GPU in the container; to be run on the main PC |

`v147-number-random.test.ts` holds 300 random sequences of 100 commands. It does not lay out again the frames that hold an instance that hugs, at any depth, which is more than the arrangements A05 exempts. Its second part compares gestures of 2 to 4 updates by `setVariableMode`, `setNodeVariableMode` or `updateVariable` with the last update alone, on 600 random trees each, and checks that gestures of mixed updates keep every binding on 300. The same comparison ran once with two seeds on 12,000 trees for each command: one of the 72,000 gestures differed, by 34 in the place of a layer in a tree of 14, and its cause was not looked for. The trees hold no groups and no rotation, and the mixed updates are checked for their bindings only, not for their boxes. Every binding was kept in all of them. Only a host's extension tool can send several such updates in one gesture; no tool of the studio does.

Before the reviews' changes, turning off each of these rules failed a test: the held constraints, also for a group; the sizes put back in a gesture, after a table change and after a bind; the later follow of layers a gesture puts back; the hug mark; the refit of a text. Reversing the order in which nested frames are written failed none, since the layout pass gives the same result. This was not repeated after them.

A06 is tested with this build's own reader held to revision 13. The reviewer also gave a document of revision 14 to the model built from main before this unit: `document.newer-version` at `/formatRevision`.
