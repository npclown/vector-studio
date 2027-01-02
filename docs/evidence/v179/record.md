# V-179 record: images of a stored file kept apart

Contract: [V-179](../../plans/viz-v179-stored-images-contract.md). U1 (model and `persistence-idb`, A01 to A07) is recorded in its section 11.

## U2, cloud, 2027-01-02

The studio (`apps/next-host`): `splitImages` in the persistence session and the stored files (H1), the way back `?images=inline` (H3), on main 1061c15d. Linux container, 4 cores, no GPU, Node 24.22.1, headless Chromium 159 (Playwright build 1243). From this unit on a file with images is split at its next save.

| Check | Criterion | Result |
| --- | --- | --- |
| `v179-host.test.ts` (21) | A08 to A10, A12 | passed; with 200 random sequences of 30 steps (below) |
| `v179-stored-images.test.ts` | U1's follow-up | passed, one test added: without conflict detection an equal text is skipped again once a read has ended, whether it failed or not |
| `test:v179-stored-images` (10), headless | A08 to A10, A12 | passed |
| [two-builds.mjs](two-builds.mjs), this build and main 7329d5b on one profile and one origin | A11 | 8 steps passed (below) |
| [measure-saves.mjs](measure-saves.mjs) `--split` | A13 | below; the bound holds |
| `test:m5-next-host` 5, `test:v158-versions` 18, `test:v43-autosave` 5, `test:v66-stored-files` 14 (with V-76), `test:v121-newer-documents` 4, `test:v51-new-document` 6, `test:v55-duplicate-page` 1 (1 skipped), `test:v57-canvas-focus` 21, `test:v106-command-search-studio` 6, `test:v32-swiftshader` 6, headless | A14 | passed |
| Whole unit suite, three shards at once | A14 | 14,374 passed, 23 skipped, 15 timed out under that load in 13 files this unit does not touch; those files run again alone passed (420) |

The bench (`?bench=1`) passes `splitImages: false`; its start in a browser needs a GPU and is NOT RUN here. `v158-file-removal.test.ts` checks that a session with the bench's options makes the requests it made before.

**Random sequences (A08 to A10 in any order).** Two tabs of one browser place, draw, delete, undo, redo, save, stop a save in the middle, overwrite, open and create files, add, restore and open versions, delete a file with and without Undo, and reload with and without `?images=inline`. After every step each file in the browser has exactly the images its entry lists and can be read, and a file just saved is what the editor shows.

**An interrupted move, for real** (scratch script, not committed): the studio opened a whole file with six pictures, a rectangle was drawn, and the browser was killed with SIGKILL 0 to 78 ms after the save began, 14 times. Afterwards 8 entries were the old whole one without image keys and 6 the complete split one, none in between, and the studio opened all 14 with six pictures. With SwiftShader a reopened split file draws its pictures (screenshot looked at, not kept).

**Two builds (A11)**, run once:

1. This build stored "Untitled" with a picture (split) and "Untitled 2" without one (whole).
2. The earlier build opens and saves "Untitled 2".
3. It lists "Untitled", does not open it, and says that a newer version saved it.
4. Its Delete is refused; the entry and the picture are what they were.
5. This build opens "Untitled" again with its picture.
6. After `?images=inline` the earlier build opens "Untitled" with its picture.
7. A tab of the earlier build that was left open while this build split its file is refused, offers neither "Save this version" nor "Discard stored document", and changes nothing.
8. The tab of this build goes on saving, and opens again with the picture.

**Measurement (A13).** An observation of one machine, not a performance claim; the main PC is NOT RUN. Medians of 5 saves after the first, with the same script in the same hour on both builds; "before" is main 7329d5b. Section 1 of the contract has the numbers of the first script (150, 622 and 1,980 ms for the three cases with Korean text).

| Document | Page blocked per save, before | after | Text put, before | after |
| --- | --- | --- | --- | --- |
| 1,000 layers | under 50 ms | under 50 ms | 0.9 Mi chars | 0.9 Mi chars |
| 10,000 layers | 107 ms | 123 ms (101 ms in an earlier run) | 9.0 Mi chars | 9.0 Mi chars |
| 3 photos, Korean text | 145 ms | under 50 ms | 13.0 Mi chars | 0.017 Mi chars |
| 10 photos, no Korean | 202 ms | under 50 ms | 43.3 Mi chars | 0.024 Mi chars |
| 10 photos, Korean text | 640 ms | under 50 ms | 43.3 Mi chars | 0.024 Mi chars |
| 30 photos, Korean text | 2,072 ms | under 50 ms | 129.7 Mi chars | 0.044 Mi chars |

**Assertions of earlier tests that changed (A14).** No suite's assertion about a stored entry had to change.

- U1: the code list of `m5-envelope.test.ts` has `envelope.missing-image`; the file list of `m5-persistence-boundary.test.ts` has `image-layout.ts`; V-121's unit fixture of a later envelope takes `envelopeVersion` 3.
- U2: the same fixture in the browser suite of V-121 takes 3, since 2 is now this build's own form ("Open file" takes no split text, so 2 is refused there as well). The bench case of `v158-file-removal.test.ts` passes `splitImages: false`, as the page does for the bench.

Choices where the contract leaves room:

- The way back reports `restored` and then, in the same turn, `restoring`: the stored files then bring back the page and the camera as for any restore, and the screen shows "Opening saved work" only.
- When a newer build's tab takes the file during the way back, `unsaved()` is false again: that file is no longer this tab's to write.

Not checked: headed Chrome and Edge, Firefox and Safari, a real full disk with the studio (the unit tests abort with `QuotaExceededError`).

## Steps on the PC that holds real work

Before the editor there is replaced by a build with this unit:

1. Close every tab of the editor. A tab left open keeps its work, but it can no longer save a file that the new build has split.
2. For a copy outside the browser, open each file with pictures in the old build and press "Save file". The files download whole and every build since V-121 (#693) opens them.
3. Start the new build on the same address (`http://127.0.0.1:4194`), since the browser keeps files per address. Nothing is converted at the start: a file moves at its next save.

Before going back to an earlier build, which must be #693 or later:

1. With the new build still running, open `http://127.0.0.1:4194/?images=inline`.
2. Open each file with pictures from "All files" and wait until the status bar at the bottom left no longer says "Opening saved work" but "Autosave on (this browser)". If it says "Not saved", do not go back; press "Save file" for that file.
3. Close every tab of the editor, then replace the build. Opening a file again without `?images=inline` and changing it splits it again.

Automated runs use a browser profile of their own (Playwright makes one for each test) and other ports, never the person's.
