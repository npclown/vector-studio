# V-165 record: export settings stored with a layer

Contract: [V-165](../../plans/viz-v165-export-settings-contract.md).

## U1 (format, command, who keeps the rows), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, on main 2f9d7d22.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v165-export-settings.test.ts` | A01, A02, A03 | 44 passed; before the change 43 failed |
| `vitest run`, the whole unit suite | A08, and the M8 lists of A10 | 12,640 passed, 20 skipped, 4 failed: the M8 lists asked for the type `NodeExportSettings` beside `ExportSetting`. It was added to the three entries and one type argument changed in the new command; then the M7, M8, V-75, V-122, V-131 and V-165 files passed, 1,277 tests |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A08 | passed |
| The studio of this build and of 2f9d7d22 in turn, on one origin and one profile, headless Chromium (steps below) | A04 | passed; the contract asks for it on the main PC too |
| `test:m5-next-host`, `test:m8-next-host`, `test:v66-stored-files`, headless | A08 | 5, 18 and 14 passed |
| `test:v30-export`, headless, unchanged tests | A08 | V30_RESULT |

The steps of A04, one server at a time on the same port:

1. This build: a rectangle is drawn and saved, two rows are written into its node in the stored text (U1 has no control for them), the page is reloaded and a second rectangle drawn. The build's own save holds the rows and `formatRevision` 20.
2. The build of 2f9d7d22: "Saved by a newer version of Vector Studio. Not opened; the stored copy is kept. Changes here are not saved: use New file.", no "Discard stored document"; after a rectangle is drawn there the stored text is the same, byte for byte.
3. This build opens the file, and the layer with the rows is deleted; the saved text has no `formatRevision`.
4. The build of 2f9d7d22 opens it, with its two layers.

Step 3 takes the last rows away with their layer; that the command and `null` do the same to the text is a unit test of A02.

Nothing on screen changes in this unit, so there is no screenshot and no hand check. V30-U1 and V72-U1 get their pointers in U2, which changes the section they describe.
