# V-138 record: variable aliases, variable modes on frames, grid styles

Contract: [V-138](../../plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md).

## U1 (aliases), cloud, 2026-12-28 KST

Linux container, no GPU, Node 24.22.1, on main f8996715.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm run test:unit` | A01 to A03, A15 | 10,649 passed, 20 skipped; new: `v138-aliases.test.ts` (27) and `v138-aliases-ui.test.ts` (5) |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A15 | passed |
| `pnpm test:v39-styles`, headless project (the export is read, the canvas is not) | A03 (the open menu), A04, and the V-39, V-81 and V-88 suites | 9 passed |

![Left: the menu "Use a variable" of Color 1 with the choice Color 2. Right: Color 1 with the chip Color 2 in both modes](u1-link-menu-and-chips.png)

After the review's changes: `typecheck`, lint of the changed files, `pnpm build`, the V-39, V-88, V-138 and m8 unit files (299 passed) and `pnpm test:v39-styles` (9 passed) again; the whole unit suite runs in CI.

## U1 (aliases), main PC, headed Chrome and Edge, 2026-12-28 KST

At 81f4bc49, 06:27:38 to 06:30:14 KST, as reported by the main PC's session: 54 passed, 0 failed, no repeats. The only difference from the commit was port 4196 instead of 4194 in the Playwright configs, since the user's editor holds 4194. Nothing was run on the base commit.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v39-styles` | A04 (the canvas is read too), A15 | 18 passed over 4 spec files, `v138-aliases.spec.ts` included |
| `pnpm test:m8-next-host`, with the usual `M8_N3_BASELINE` | A15 | 36 passed |

## U2 (modes for layers), cloud, 2026-12-28 KST

Linux container, no GPU, Node 24.22.1, at 303eaaa0 (main a34a1029 merged; the unit and browser suites ran one commit earlier, which differs by a type assertion only). No control changed, so there is no picture.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm run test:unit` | A05, A06, A15 | 10,716 passed, 20 skipped; new: `v138-modes.test.ts` (43) |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A15 | passed |
| `pnpm test:v39-styles`, headless project (the export is read, the canvas is not) | A15, the V-39, V-81, V-88 and U1 suites | 9 passed |

`v138-modes.test.ts` holds 60 random sequences of 30 commands (modes, moves, moves with a resize in one gesture, pastes, duplicates, groups, components, detaches, undo): every document validates, and no move or change of a mode loses a binding. Turning off the rule for layers a gesture update puts back, the rule for copies or the exception for detached nodes each fails a test.

## U2 (modes for layers), main PC, headed Chrome and Edge, 2026-12-28 KST

At 32cd6b24, 07:59:28 to 08:02:18 KST, as reported by the main PC's session: 54 passed, 0 failed, no repeats. The only difference from the commit was port 4196 instead of 4194 in the Playwright configs. Nothing was run on the base commit.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v39-styles` | A15 | 18 passed |
| `pnpm test:m8-next-host`, with the usual `M8_N3_BASELINE` | A15 | 36 passed |

## U3 (modes inside instances), cloud, 2026-12-28 KST

Linux container, no GPU, on main b6e968b5. No control changed, so there is no picture.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm run test:unit` in CI at 1568bd53 (Node 24.22.1), with V-142 merged | A07, A08, A14, A15 | 452 test files passed, 4 skipped; new: `v138-instance-modes.test.ts` (38). After the review's changes the V-138, V-122, V-37, V-39, V-7x, V-14x and E26 files again: 1,454 passed, 8 skipped; the whole suite runs in CI |
| `pnpm run format:check`, `lint` (`packages/editor-core/src` and the new test files), `typecheck`, `check:boundaries`, `pnpm build` | A15 | passed |
| `pnpm test:v39-styles`, headless project (the export is read, the canvas is not), Node 24.22.1 | A15, the V-39, V-81, V-88 and U1 suites | 9 passed |
| `pnpm test:v39-styles` and `pnpm test:m8-next-host`, headed Chrome and Edge | A15 | NOT RUN here: no GPU in the container; run on the main PC, below |

After every command `v138-instance-modes.test.ts` loads the document again and compares the editor's expansions, their levels and the scene in the renderer's mirror with fresh ones, through undo, redo, gesture updates, commit, cancel and page switches. It holds 12 random sequences of 30 commands; 220 more of 40 commands were run once and passed. The reuse counts (`computed`) that the V-122 and V-125 tests pin are unchanged. Of twelve rules turned off one at a time (the refresh after a mode or a value changed, the check of every instance, the shown levels, the carried text overrides, the place mode in a detach, the shown root in detach, copy style and hit test, the comparison after recolouring), eleven each fail a test and the twelfth was no change of behaviour. Two U2 tests changed with B-X5: a detached frame now has the mode of its instance or component, so its bindings stay.

## U3 (modes inside instances), main PC, headed Chrome and Edge, 2026-12-28 KST

At 8809349f, 09:09:15 to 09:13:41 KST, as reported by the main PC's session: 62 passed, 0 failed, no repeats. The only difference from the commit was port 4196 instead of 4194 in the Playwright configs. Nothing was run on the base commit.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v39-styles` | A15 | 18 passed |
| `pnpm test:v122-nested-instances` | nested instances still draw and edit as before | 4 passed |
| `pnpm test:v122-component-properties` | component properties still draw and edit as before | 4 passed |
| `pnpm test:m8-next-host`, with the usual `M8_N3_BASELINE` | A15 | 36 passed |

## U4 (the "Variable mode" row), cloud, 2026-12-28 KST

Linux container, no GPU, Node 24.22.1, on main 4781de3d.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm run test:unit` | A09, A15 | 10,773 passed, 20 skipped; new: `v138-mode-ui.test.ts` (13) |
| `pnpm test:v39-styles`, headless project (the exports are read, the canvas is not) | A10, A15, the V-39, V-81, V-88 and U1 suites | 10 passed; new: `v138-modes.spec.ts` |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A15 | passed |
| The hand check of section 12 done by a script with page-level mouse and keyboard input, the canvas drawn by a software renderer | A10 | every expected colour seen; the PNG of the second frame holds the blue instance |
| `pnpm test:v39-styles` and `pnpm test:m8-next-host`, headed Chrome and Edge | A10, A15 | NOT RUN here: no GPU in the container; run on the main PC, below |

After the review's changes and the merge of main 3149fec9 (U5): `typecheck`, `lint` of the changed files, `check:boundaries`, `format:check`, `pnpm build`, 53 unit files of V-138 and the items beside it (1,279 passed) and `pnpm test:v39-styles` (11 passed) again; the whole unit suite runs in CI.

The fill and stroke that a colour edit starts from (`shownPaint` of `ui`) equal those of the editor's own expansion for every layer of five instances in eight documents, nested instances, their backgrounds and swapped components included. With the old line put back in the panel, `v138-modes.spec.ts` fails with a stored width of 2 for 6.

![Two frames with the same content; the second is selected, has "Variable mode" set to "Mode 2" and shows its rectangle, an instance and the instance text "Sell" in blue](u4-variable-mode-row.png)

## U4 (the "Variable mode" row), main PC, headed Chrome and Edge, 2026-12-28 KST

At 8faab046, with main 3149fec9 (U5) merged in, 10:09:09 to 10:13:39 KST, as reported by the main PC's session: 74 passed, 0 failed, no repeats. The only difference from the commit was the port in the Playwright configs, 4196 (4197 for V-37) instead of 4194; `--trace off`, `VS_HEADED_WORKERS=4`. Nothing was run on the base commit.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v39-styles` | A10 (the canvas is read too), A15 | 22 passed, `v138-modes.spec.ts` included |
| `pnpm test:v37-next-host` | layer overrides still edit as before | 2 passed |
| `pnpm test:v122-nested-instances` | nested instances still draw and edit as before | 4 passed |
| `pnpm test:v62-panel-names` | the panel's names | 10 passed |
| `pnpm test:m8-next-host`, with the usual `M8_N3_BASELINE` | A15 | 36 passed |

## U5 (grid styles), cloud, 2026-12-28 KST

Linux container, no GPU, Node 24.22.1, on main 3c8cf1b9.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm run test:unit` | A11, A12, A15 | 10,745 passed, 20 skipped; new: `v138-grid-styles.test.ts` (17) and `v138-grid-styles-ui.test.ts` (6), and the three commands in the random sequences of `v131-shape-random.test.ts` |
| `pnpm run format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A15 | passed |
| `pnpm test:v39-styles`, headless project | A12 (the open menu, the fields under "Edit"), A13, and the V-39, V-81, V-88 and U1 suites | 10 passed |
| After the merge of main 4781de3d (U3), where only documents conflicted: `typecheck`, `check:boundaries` and the V-138, V-122, V-131, V-88, V-81, V-54, V-39, V-38 and `m8-u6` unit files | A11, A12, A15 | passed; 994 tests in 40 files. The whole suite runs in CI |
| Headed Chrome and Edge on the main PC: `test:v39-styles`, `test:v38-rulers`, `test:m8-next-host` | A13, A15 | NOT RUN here: the container has neither a GPU nor the two browsers; run on the main PC, below |

The overlay that draws layout grids is SVG over the canvas, so the headless project counts the columns too.

![Two frames with three red columns each, after "Count" of Grid style 1 was changed to 3 in Local styles](u5-grid-style-two-frames.png)

## U5 (grid styles), main PC, headed Chrome and Edge, 2026-12-28 KST

At 8f622d90, with main 4781de3d merged in, 09:40:31 to 09:44:14 KST, as reported by the main PC's session: 70 passed, 0 failed, no repeats. The only difference from the commit was port 4196 instead of 4194 in the Playwright configs; `--trace off`, `VS_HEADED_WORKERS=4`. Nothing was run on the base commit.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v39-styles` | A13, A15 | 20 passed |
| `pnpm test:v38-rulers` | layout grids still draw and edit as before | 14 passed |
| `pnpm test:m8-next-host`, with the usual `M8_N3_BASELINE` | A15 | 36 passed |
