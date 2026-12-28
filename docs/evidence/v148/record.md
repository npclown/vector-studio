# V-148 record: gap and padding handles on the canvas

Contract: [V-148](../../plans/viz-v148-spacing-handles-contract.md).

## U1, cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, base main b14f4c24 (V-147 U1, [#757](https://github.com/npclown/vector-studio/pull/757)).

| Check | Criterion | Result |
| --- | --- | --- |
| `v148-spacing-handles.test.ts` (23), `v148-spacing-drag.test.ts` (46) | A01 to A06 | 69 passed |
| `v148-spacing-handles-ui.test.ts` (7) | section 5, the drawing | 7 passed |
| The whole unit suite, `vitest run` | CI | 11,289 passed, 20 skipped, 2 failed: the lists of public types in `m8-u2-react-api.test.ts` lacked `SpacingDrag` and `SpacingHandle`. After the two exports were added, that file and `m8-u6-host-api.test.ts` gave 35 passed; the whole suite was not run again here, CI runs it |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A07 | passed |
| `pnpm test:v148-spacing-handles`, headless Chromium with SwiftShader | A07 | 4 passed |
| `test:v107-corner-handles`, `test:v95-drag-inside-selected`, `test:v34-next-host`, `test:v100-distances`, `test:m2-next-host`, `test:m8-next-host` and `test:v131-shapes`, headless Chromium with SwiftShader | A07 | passed. A first try of three did not start (two shared port 4194 with another suite, one asked for a headed browser); each passed when run again |
| The suites of A07 in headed Chrome and Edge | A07 | 68 of 70 passed on the main PC, see below |

A04 compares the direction of each drag with the way the handle really moves when the gap grows by one, read from a second editor, in fourteen arrangements.

The left padding dragged with Alt held, which writes the right one too, and the gap dragged from 40 to 70 (headless, looked at):

![The left padding of a row dragged with Alt: both sides tinted, the value beside the pointer](padding-alt.png)

![The gap of a row dragged: the space tinted, the value beside the pointer](gap.png)

Choices within the contract: a value that is not whole shows at most two decimals in the label, as V-100's distances do; the label is to the lower right of the pointer and can be cut off at the canvas's right and bottom edges.

## Review, 2026-12-29 KST

Independent reviewer at 5c7c9da6: READY WITH FOLLOW-UPS, no product defect. Two should-fix, both cases of A02 without an effective test: the press seven pixels outside the box was beyond the handle's reach, and the marquee and the rotation at the place of an outside space were missing. Both are added and pass. Of seven nits four are applied: a test of a press with the scale tool, a test of a gap that is not whole, the sides named when a key changes without a movement (H4), and a trial that keeps its drawn IDs apart (no test covers this one, since nothing visible depends on it today). Not applied: the text edit case of A01 can be null because the selection moved; a host that changes the selection during a drag gets a null query without an event, until it selects the frame again; and the whole `pnpm check` comes from CI. After these changes the unit tests of V-148 and V-107, `typecheck`, `eslint` on the changed files, `pnpm build` and `test:v148-spacing-handles` (headless) passed; the other browser suites above ran before them.

Second independent review, of f332b009 alone: READY. Its nits on two tests and on the wording of this record are applied.

Not checked by the review: headed browsers, a real pen or touch device, a drag that leaves the canvas, frames with very many children.

## Main PC, headed, 2026-12-29 03:40 to 03:45 KST

At f332b009, reported by the session that ran it: 68 of 70 passed. The PC was on the Windows lock screen. Port 4196 instead of 4194 (`v148` on its own 4262), 4 workers, `--trace off`, the usual `M8_N3_BASELINE`.

| Suite | Chrome | Edge |
| --- | --- | --- |
| `test:v148-spacing-handles` | 4 of 4 | 4 of 4 |
| `test:v107-corner-handles` | 2 of 2 | 2 of 2 |
| `test:v95-drag-inside-selected` | 2 of 2 | 2 of 2 |
| `test:v34-next-host` | 1 of 1 | 1 of 1 |
| `test:v100-distances` | 2 of 2 | 2 of 2 |
| `test:m2-next-host` | 5 of 6 | 5 of 6 |
| `test:m8-next-host` | 18 of 18 | 18 of 18 |

The failure in each browser, the same when repeated once, is "M2-A13: copy, cut and paste through the system clipboard", which needs an unlocked PC. It passes headless in the cloud. **Owed:** `test:m2-next-host` headed at main on the unlocked PC; until then that part of A07 is unverified headed.
