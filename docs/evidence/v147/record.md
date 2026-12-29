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

## U1, main PC, headed Chrome and Edge, 2026-12-29 02:08 to 02:14 KST

At edac3de4, port 4196, 4 workers, `--trace off`, the usual `M8_N3_BASELINE`; 72 of 74 passed. The PC stood on the Windows lock screen during every run, the time budget test of M8 included.

| Suite | Result |
| --- | --- |
| `test:v34-next-host` | 2 passed |
| `test:v39-styles` | 22 passed |
| `test:v122-component-properties` | 4 passed |
| `test:v125-layout-components` | 6 passed |
| `test:m8-next-host` | 36 passed |
| `test:v122-nested-instances` | 2 passed, 2 FAILED, the same on a repeat |

The failure is V122-A16 in both browsers: after Ctrl+V the selection does not change (line 136), so the steps after it did not run. It fails the same way at d1f5ff5f, which is main 5c6a8982 with tests and documents only and so has none of this unit. The likely cause is the lock screen, on which Windows refuses the clipboard; that is inferred, not proven.

V122-A16 is therefore UNVERIFIED in headed Chrome and Edge for this unit, and a run on the unlocked PC is owed. In the cloud container, at the same head, headless Chromium with SwiftShader and `pnpm build:kernel` (2026-12-29 KST): `test:v122-nested-instances` 2 passed, V122-A16 included with its paste and its pictures; `test:m2-next-host` 6 passed, copy, cut and paste through the system clipboard included.

## U2 (text and boolean variables on layers), cloud, 2026-12-28 KST

Linux container, no GPU, Node 24.22.1, on main b14f4c24. The only change on screen is that the Variables group can list such a variable, which no control creates yet, so there is no picture; its markup is tested.

| Check | Criterion | Result |
| --- | --- | --- |
| The whole unit suite, `vitest run` in two shards | A01, A04, A05, A06, A12 | 11,291 passed, 20 skipped; new: `v147-words-model.test.ts`, `v147-words-commands.test.ts`, `v147-words-ui.test.ts` (75 in all, the last three added after that run) |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A12 | passed |
| `pnpm test:v39-styles`, headless project (the export is read, the canvas is not) | A12 | 11 passed |
| The suites of A12 in headed Chrome and Edge | A12 | NOT RUN here: no GPU in the container; run on the main PC, below |

`v147-number-random.test.ts` now also binds words and visibility, in the 300 sequences of 100 commands and in the comparison of gestures with their last update. That comparison leaves out the boxes of layers that are hidden in an auto layout (see the contract's record). It found one fault, fixed: a hugging frame whose only layer an update hid kept the size of the update before.

A06: this build's own reader held to revision 14 answers `document.newer-version` at `/formatRevision`, and so did the model source of main b14f4c24, given a document with a string variable (once, outside the repository).

Turning off each of these rules fails a test: the drop slot of a layer that an earlier update hid, the size of an emptied hugging frame, the pass over the frame around it, the scaling of such a frame, the refit of changed words, the resync, and the `visible` binding left out of a new boolean and of a detached frame.

`test:v122-nested-instances` in the cloud, headless Chromium with SwiftShader and `pnpm build:kernel`, at 8d287b4a: 2 passed, V122-A16 with its paste included.

## U2, main PC, headed Chrome and Edge, 2026-12-29 04:01 to 04:08 KST

At b28420e8, port 4196, 4 workers, `--trace off`, the usual `M8_N3_BASELINE`, the PC on the Windows lock screen; 72 of 74 passed.

| Suite | Result |
| --- | --- |
| `test:v34-next-host` | 2 passed |
| `test:v39-styles` | 22 passed |
| `test:v122-component-properties` | 4 passed |
| `test:v125-layout-components` | 6 passed |
| `test:m8-next-host` | 36 passed |
| `test:v122-nested-instances` | 2 passed, 2 FAILED, the same on a repeat |

The failure is again V122-A16 after its Ctrl+V (line 136), once per browser, as in U1's run. V122-A16 is UNVERIFIED in headed Chrome and Edge for this unit too; the rerun on the unlocked PC that U1 owes covers both.

## U3 (instances in the mode of their place), cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.24.0, built on main d0883f7b; decb7a98 (V-146 U3) is merged in at the end. No control changed, so there is no picture.

| Check | Criterion | Result |
| --- | --- | --- |
| The suites of V-34, V-37, V-54, V-56, V-116, V-12x, V-138, V-147, M6a and M7, before any change and after it | A08 | 2,212 passed before; after it every test passed unchanged but the two of U1 and U2 that pinned the stored layout "until U3", which now hold the new one. The tests of the `computed`, layout, root and measure counts were not edited |
| The whole unit suite, `vitest run` in two shards | A07, A08, A11, A12 | 11,462 passed, 20 skipped, after the changes of the three reviews and with main decb7a98 merged; new: `v147-instances.test.ts` (37), `v147-instances-random.test.ts` (18), `v147-instance-exports.test.ts` (4) |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A12 | passed, at the same state |
| The suites of A12 in headed Chrome and Edge | A12 | run on the main PC, below |

The oracle of X1 is `tests/support/v147-instances.ts`: each component is copied once per mode it is shown in, inner ones first, the copy gets the mode by `setNodeVariableMode`, and the instance becomes one of the copy. `v147-instances-random.test.ts` compares 240 random pairs of components, one holding the other, in twelve instances each, with it; and in 30 random sequences of commands, gestures, undo and redo, the editor's cache and scene with fresh ones after every change, an instance with the oracle, and the stored size of every instance that hugs with a new measure. The oracle holds no override key that is a path and copies no component that an override names; the tests of those compare with fresh work and written numbers only: directed ones, and 36 random documents in which an override, a property or a command swaps a component two levels down, compared after each of 14 commands and once more after a font that arrives (240 documents once, none differed).

Both parts also ran once with more seeds (1,440 pairs, 150 sequences). The sequences held; the comparison of sizes was added after the first review and also ran once on 150 sequences. Eight of the 1,440 pairs met a difference, none judged a fault of the expansion: in five a layer hidden in an auto layout, or a hugging frame with nothing shown in it, had another box, which the oracle moves while it writes one component after the other; in two the oracle's own document was refused, since a stretched instance of the copy is invalid with its values stored; and in one the fixture itself held a component whose stored height was not that of its content (V-125's stale size). The comparison in the sequences leaves out the boxes of what is hidden for the first reason.

Turning off each of these rules fails a test: the mark of an instance by its mode, the wait of changed values for the end of a gesture, the size of changed words, "only a binding that holds counts", the root's own `visible`, the fallback to the plain result at both places, the check that a kept expansion still shows its mode, the measure of a nested instance that hugs, and what the reviews found missing: the mode key of a component's root in the mark, a binding that holds for changed words, the font and the values below a kept layout step, a new expansion after an invalid one, and the present mode where a kept level was made for another with the same values.

Cost, measured once in this container and not a benchmark record: with 160 instances that hug a component of 400 bound layers, shown in another mode than it stores, a change of the mode, a value or the gap takes about 1 s, against 0.15 s for a gap edit without variables. Each instance is then checked at its size as a resized one (V147-X6), which copies its layers. Edits that touch neither cost what they did.

`pnpm run lint` runs in two processes since this unit, first all but `tests/`, then `tests/`. One process held 3,950 MB after a full collection on main f637b37d with a limit of 4,096 MB, and at 1d33904c it stopped there with "heap out of memory", as it did in CI; the two hold 2,283 and 2,732 MB and lint the same 1,631 files.

## U3, main PC, headed Chrome and Edge, 2026-12-29 07:34 to 07:41 KST

At 1d33904c, port 4196, 4 workers, `--trace off`, the usual `M8_N3_BASELINE`, the PC on the Windows lock screen; 72 of 74 passed. The commits after it change the lint command and documents only.

| Suite | Result |
| --- | --- |
| `test:v34-next-host` | 2 passed |
| `test:v39-styles` | 22 passed |
| `test:v122-component-properties` | 4 passed |
| `test:v125-layout-components` | 6 passed |
| `test:m8-next-host` | 36 passed |
| `test:v122-nested-instances` | 2 passed, 2 FAILED, the same on a repeat |

The failure is V122-A16 after its Ctrl+V (line 136), once per browser, as in the runs of U1 and U2, and what follows the paste did not run. At the same commit the suite passed whole (2 of 2) in the cloud container, headless Chromium with SwiftShader. V122-A16 is UNVERIFIED in headed Chrome and Edge; the one rerun on the unlocked PC covers the three units.

## U4 (panel), cloud, 2026-12-29 KST

The usual cloud container, Node 24.22.1; browser suites in headless Chromium with SwiftShader. Main e5124d2 (V-149 U2) merged in.

| Check | Criterion | Result |
| --- | --- | --- |
| The whole unit suite, `vitest run` in two shards | A09, A12 | 11495 passed, 20 skipped; new: `v147-panel.test.ts` |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A12 | passed |
| `pnpm test:v39-styles` | A09, A10 | 14 passed; new: `v147-variables.spec.ts` (3). The colours were probed in the PNG exports only: the headless project has no WebGPU canvas to read, so the canvas probes of A10 are NOT RUN here |
| `pnpm test:v146-panel-layout`, overlay and classic scrollbar | V146-A6 to A10 | 28 passed |
| `pnpm test:v62-panel-names` | the names of the new buttons | 6 passed |
| `test:m8-next-host`, `test:v92-number-fields`, `test:v49-text-styles`, `test:v149-colour-picker`, `test:v148-spacing-handles` | A12 | 18, 10, 6, 33 (1 skipped) and 4 passed |
| Section 12 of the contract, followed by a script from "New file" at 1440 x 1000 | A13 | every expected result was seen on screen; the words that differed are corrected in the contract. The review followed the Korean guide literally with mouse and keyboard and found that a tool key pressed right after Enter in a value field is typed there, so both texts now say to click an empty place first |

Height of the panel against V-146's base (overlay scrollbar, nothing bound), the same as before U4: rectangle 0.742, rectangle with a stroke 0.768, text 0.790, auto-layout frame 0.821; the last is 0.788 with a classic scrollbar, where the padding fields no longer wrap. A bound field adds one line for its chip.

Tests of other items that changed, each for a reason a person can see: m8's "a text style over a text edit selection" presses Tab once more, since "Font size variable" stands between the size and the weight; the V-148 and V-49 specs look "Gap" and "Font size" up with an exact label; `v146-panel/controls.json` lists the new buttons.

The headed suites of A10 and A12 are below.

After the merge of main 899fc17 (V-149 U3, V-150, V-151 U1), whose only conflict was in `property-panel.tsx`: 11,641 unit tests passed, 20 skipped; `format:check`, `lint`, `typecheck`, `check:boundaries` and `pnpm build` passed; on the same source `test:v39-styles` 14, `test:v146-panel-layout` 28, `test:v62-panel-names` 6 and `test:v149-colour-picker` 40 (1 skipped) passed headless.

## U4, main PC, headed Chrome and Edge, 2026-12-29 10:00 to 10:16 KST

At dbaa6828, port 4196, 4 workers, `--trace off`, the usual `M8_N3_BASELINE`, `V149_SHOTS` set, the PC on the Windows lock screen; 332 of 334 passed. The commits after it change documents only.

| Suite | Result |
| --- | --- |
| `test:v39-styles`, with the canvas probes of A10 | 28 passed |
| `test:v146-panel-layout` | 28 passed |
| `test:v62-panel-names` | 10 passed |
| `test:m8-next-host` | 36 passed |
| `test:v150-label-drag` | 52 passed |
| `test:v149-colour-picker` | 82 passed |
| `test:v34-next-host` | 2 passed |
| `test:v122-component-properties` | 4 passed |
| `test:v125-layout-components` | 6 passed |
| `test:v148-spacing-handles` | 8 passed |
| `test:v92-number-fields` | 20 passed |
| `test:v49-text-styles` | 12 passed |
| `test:v57-canvas-focus` | 42 passed |
| `test:v122-nested-instances` | 2 passed, 2 FAILED, the same on a repeat |

The failure is V122-A16 once per browser, the clipboard test of the runs of U1 to U3; it passed at the same commit in the cloud container. It is UNVERIFIED in headed Chrome and Edge; the one rerun on the unlocked PC covers the four units.

Panel heights, the same in both browsers: rectangle 706 px (0.723 of the base), with a stroke 1,011 px (0.738), text 814 px (0.771), auto-layout frame 1,087 px (0.806), all inside V146-A10. The frame's panel is 10 px higher than in the run of V-149 U3 before this unit, where the cloud had measured no difference.
