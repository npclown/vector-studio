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
