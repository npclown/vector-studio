# V-165 record: export settings stored with a layer

Contract: [V-165](../../plans/viz-v165-export-settings-contract.md).

## U1 (format, command, who keeps the rows), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, on main 2f9d7d22.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v165-export-settings.test.ts` | A01, A02, A03 | 45 passed; before the change 43 of the first 44 failed |
| `vitest run`, the whole unit suite | A08, and the M8 lists of A10 | 12,640 passed, 20 skipped, 4 failed: the M8 lists asked for the type `NodeExportSettings` beside `ExportSetting`. It was added to the three entries and one type argument changed in the new command; then the M7, M8, V-75, V-122, V-131 and V-165 files passed, 1,277 tests. The whole suite on the committed revision is CI's |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A08 | passed |
| The studio of this build and of 2f9d7d22 in turn, on one origin and one profile, headless Chromium (steps below) | A04 | passed |
| `test:m5-next-host`, `test:m8-next-host`, `test:v66-stored-files`, headless | A08 | 5, 18 and 14 passed |
| `test:v30-export`, headless, unchanged tests | A08 | 119 of 125 passed; 6 of `v45-effects.spec.ts` (V45-A03/A05 and A05b, blurs) miss their pixel limits here, and miss them with the same numbers on 2f9d7d22 in this container |

Main PC, headed Chrome and Edge at c174c7c3, 2026-12-30 11:06 to 11:27 KST, first run, nothing left out:

| Check | Criterion | Result, each browser |
| --- | --- | --- |
| `test:v30-export` (with the V-45 blur tests), `test:m8-next-host` (with `M8_N3_BASELINE`), `test:m5-next-host`, `test:v66-stored-files` | A08 | 125, 18, 5 and 14 passed; 324 of 324 over both |
| The studio of c174c7c3 and of 2f9d7d22 in turn (steps below) | A04 | passed |

The PC's clone served the tests on port 4196 instead of 4194; its product files were unchanged.

The steps of A04, one server at a time on the same port:

1. This build: two rectangles are drawn, `setExportSettings` gives one two rows, and the studio saves. The stored text holds the rows and `formatRevision` 20.
2. The build of 2f9d7d22: "Saved by a newer version of Vector Studio. Not opened; the stored copy is kept. Changes here are not saved: use New file.", no "Discard stored document"; after a rectangle is drawn there the stored text is the same, byte for byte.
3. This build opens the file, a third rectangle is drawn, and `setExportSettings` with `null` takes the last rows away; the saved text has no `formatRevision`.
4. The build of 2f9d7d22 opens it, with its three layers.

Independent code review at 3b86ca39: READY with follow-ups, no blocking finding. Applied: tests for an extension that refuses the change, for a locked layer with rows in the content match and for U+001F in a suffix; two sentences in documents; A04 with the command itself.

Nothing on screen changes in this unit, so there is no screenshot and no hand check. V30-U1 and V72-U1 get their pointers in U2, which changes the section they describe.

## U2 (rows in the Export section, export by rows), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, headless Chromium, on main 0df4760c. The states without rows, with rows and with different lists, in English and Korean, from `V165_SHOTS=<folder> pnpm test:v165-export-settings`:

![The Export section](u2-export-section.png)

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v165-export-settings-ui.test.ts` | A05; A06, what is rendered and the rules of a new row | passed |
| `test:v165-export-settings` | A06, what each control stores, the refused suffix, the layer that draws nothing, the height; A07 | 9 passed |
| `tests/unit/v162-words.test.ts`, and `words.spec.ts` of `test:v162-theme` | A06 (P7) | passed; `words.spec.ts` presses the Export button by its test ID now, since the section has a second button |
| `test:m8-next-host`, `test:v104-copy-as`, `test:v57-canvas-focus`, `test:v62-panel-names`, `test:v164-field-keys`, `test:v106-command-search-studio`, `test:v146-panel-layout` at a9e9334c | A08 | 18, 3, 21, 6, 22, 6 and 28 passed. The walk of the Tab key in v146 stays in the property panel, so it needed no change |
| `test:v162-theme` at a9e9334c | A08 | 114 passed, 8 failed: "Korean fits" finds the sign W 13 px wide in a box of 12 px with this container's fonts, as V-162's record says for main |
| `test:v30-export`, unchanged tests | A08 | 119 of 125 passed, run in parts by file; the 6 are the blur tests of `v45-effects.spec.ts` that fail on main in this container too (U1 above) |

Main PC, headed Chrome and Edge at f6b2eb9f, 2026-12-30 14:41 to 15:09 KST, first run:

| Check | Criterion | Result, each browser |
| --- | --- | --- |
| `test:v165-export-settings` | A06, A07 | 9 passed |
| `test:v30-export`, `test:m8-next-host` (with `M8_N3_BASELINE`), `test:v146-panel-layout`, `test:v162-theme` | A08 | 125, 18, 14 and 122 passed, "Korean fits" and the V-45 blur tests among them; with the line above 576 of 576 over both |
| `test:v104-copy-as` | A08 | NOT RUN: its tests write to the system clipboard, which waits for the user's yes; it goes with the owed clipboard runs |

The commits after a9e9334c change only the Export section, its tests and documents, and merge main 8cf5ada4 (V-166 U1).

Independent code review at a9e9334c: READY WITH FOLLOW-UPS, no blocking finding. Applied: a refused suffix stays with its row when the row's scale or format changes, a row is added or another row is removed; a change of the rows clears the result line for different lists too; the focus after the sixteenth row and after a removal by keyboard. Left as it is: while the selection has rows, each document change walks the page's visible layers once to count the files (the reviewer timed a copy of the walk at about 1.2 ms for 20,000 layers; not a benchmark).

## U3 (the page button), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, headless Chromium, on main 811dd920. The section with nothing selected, after a press on a page without export settings, in English and Korean:

![The Export section with nothing selected](u3-page-button.png)

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v165-export-settings-ui.test.ts`, `tests/unit/v162-words.test.ts` | A09, the layers and the names; P7 | passed |
| `test:v165-export-settings` | A09, and U2's tests | 11 passed |
| `test:v30-export`, unchanged tests | A08 | 119 of 125 passed; the 6 are the blur tests of `v45-effects.spec.ts` that fail on main in this container too (U1 above) |
| `test:m8-next-host`, `test:v104-copy-as`, `test:v146-panel-layout`, `test:v106-command-search-studio`, `test:v57-canvas-focus`, `test:v62-panel-names` | A08 | 18, 3, 28, 6, 21 and 6 passed |
| `test:v162-theme` | A08 | 114 of 122 passed; the 8 are "Korean fits", which fail with this container's fonts (U2 above) |

The first form of that change broke the section in the container's Chromium, where `scrollIntoView` returns a promise and React took it for a cleanup; `test:v165-export-settings`, `v72-formats.spec.ts` and `words.spec.ts` found it, and the failed tests of all three pass with the repaired form.

The user's hand check for U1 to U3 (P8) is outside the repository, in the project's files. Its steps were pressed once in the Korean studio of this build by a script, with real mouse and key events of the page: the files and the words were those it names.

`pnpm check` and the whole of `pnpm test:unit`: NOT RUN here as one, CI runs them on the committed revision. Format, lint, types, boundaries and `pnpm build` passed here, with the V-30, V-72, V-146, V-162, V-165 and M8 unit files.

Independent code review at e0796a4a: READY WITH FOLLOW-UPS, no blocking finding. Applied: an export by rows stops with a sentence when a file no longer comes out because the page or a layer changed meanwhile, where it gave a download without that file; the contract's words on the result line; every browser suite of the table again on the final code, whose results the table gives. A second review of those changes at 48110eef: READY WITH FOLLOW-UPS, no blocking finding; applied, with that whole run. Left as it is: the batch of the quick export (V-72) still leaves out such a file.

Main PC, headed Chrome and Edge at bb4b2cea, 2026-12-30 16:12 to 16:40 KST, first run:

| Check | Criterion | Result, each browser |
| --- | --- | --- |
| `test:v165-export-settings` | A09, and A06, A07 | 11 passed |
| `test:v30-export`, `test:m8-next-host` (with `M8_N3_BASELINE`), `test:v146-panel-layout`, `test:v162-theme` | A08 | 125, 18, 14 and 122 passed, the V-45 blur tests and "Korean fits" among them; with the line above 580 of 580 over both |
| `test:v104-copy-as` | A08 | NOT RUN: it writes to the system clipboard, which waits for the user's yes |

The commits after bb4b2cea change this unit's documents only, and merge main a63435a9 (V-166 U2), whose changes to `ui` are in other files but for the message catalogues.
