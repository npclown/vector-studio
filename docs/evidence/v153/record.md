# V-153 record: the colours of the selection

Contract: [V-153](../../plans/viz-v153-selection-colours-contract.md).

## U1, cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, base main 470cdfc2 (the contract, [#777](https://github.com/npclown/vector-studio/pull/777)).

| Check | Criterion | Result |
| --- | --- | --- |
| `v153-selection-colours.test.ts` (53) | A01 to A05 | passed |
| `v153-selection-colours-random.test.ts` (1) | A06: 400 random documents with fixed seeds, of which at least 300 must hold a colour in the selection; the rows, the places and the document after `replaceColor` are compared with sections 2 and 3 of the contract written a second time in the test support | passed |
| `v131-shape-random.test.ts` with a generator for `replaceColor`; `m8-u2-react-api.test.ts` and `m8-u6-host-api.test.ts` with the new queries and types | A01, A06 | passed |
| The whole unit suite, `vitest run`, before the review and the merge of main 8e561790 (V-152); after them the V-153 and M8 unit files, 223 tests, and CI | CI | 11,712 passed, 20 skipped; 223 passed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |

No browser test ran: nothing on the screen uses the command or the queries before U2. No cost was measured, and none is claimed.

## Review, 2026-12-29 KST

Independent reviewer at 6e4957a9: READY WITH FOLLOW-UPS, no defect in the code. In a copy it changed the code in twelve ways. The tests caught six; six survived: the model's and the custom rules' checks on a written node (two changes), which a valid colour cannot fail today, a redundant normalisation of -0, and three with no effect on the result. Applied: a layer with an image fill is now a case of A01 and so of A03 too, a place with an unknown key counts as malformed, and three document lines are more exact.

## U2, cloud, 2026-12-29 KST

The section "Selection colours" of the property panel. Linux container, no GPU: Node 24.22.1, headless Chromium, SwiftShader for WebGPU, base main 2fb93ce9 (U1).

| Check | Criterion | Result |
| --- | --- | --- |
| `v153-panel.test.ts` (12) | A07, markup | passed |
| `v92-number-fields`, `v146-panel-order`, with their lists and `controls.json` changed as section 9 says | A07 | passed |
| The whole unit suite, `vitest run`, before those lists were changed | CI | 11,733 passed, 20 skipped, 22 failed: only the two files above, on the new fields; both passed after the change |
| `test:v153-selection-colours` | A07 (edits, drag of the name, refusals, seven colours), A08 | 13 passed; 16 after the review's fixes; 17 after the merge below |
| `test:v146-panel-layout` (base heights and limits untouched), `test:v149-colour-picker`, `test:v150-label-drag`, `test:v92-number-fields`, `test:m4-next-host`, `test:m8-next-host` | A08 | 28, 40 (1 skipped), 26, 10, 5 and 18 passed |
| `test:v62-panel-names`, `test:v151-tidy-up`, `test:v77-no-colour` | panel | 6, 10 and 3 passed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A08 | passed |

### The frame panel's height, both ways (V153-Q8)

The frame with auto layout and one rectangle has two colours, so its panel gets the section, 135 px high. The other three panels of V146-A10 do not get it.

| Ratio to the base of V-146 | Overlay scrollbar | Classic scrollbar | Limits |
| --- | --- | --- | --- |
| Without the section (what the test measures) | 0.806 | 0.773 | 0.85 (V146-A10), 0.821 (V149-A08) |
| With the section | 0.907 | 0.870 | none; it would be above both |

### Trial with 2,000 layers

A08 asks for a trial by hand; the cloud has no screen, so it was done by a script, not kept, and the user's hand check covers the feel of a drag with a few layers only. The script selected a frame of 2,000 rectangles in three colours in the headless studio (its canvas drawn by SwiftShader, so slow) and dragged in the picker and then the frame on the canvas, 40 moves each. The canvas and the row followed the picker drag, and one undo put the 667 rectangles back. The time between frames of the canvas drag was about the same with the section and with its query switched off (median 150 to 167 ms against 133 to 150 ms). No limit is claimed.

The section was looked at in pictures of the studio: with six rows and the button, beside an overlay and a 16 px scrollbar, with a bound row of a long name, and during a drag in the picker. Each row is one line. A long name of a style or variable is cut without an ellipsis, as every chip of the panel is; its tooltip has it whole.

A script went once through the steps of the user's hand check in the headless studio, before the review's fixes, and is not kept. Each gave what the text says.

The suites of A08 in headed Chrome and Edge are in the main PC section below.

### Review of U2, 2026-12-29 KST

Independent reviewer at 78976ac0: NOT READY, one blocking defect, fixed: a value typed in the picker and not entered was written by the press that began a drag, and the drag then still started from the colour before it. That colour had no place any more, so the drag was lost without a message. The section now reads the row from the editor at the press. A new test (hex, the other row's hex and alpha, each followed by a drag in the area and on the alpha bar) failed before the fix, at its first part, the area, and passes after it.

Also applied: when the picker of a row past the sixth closes, the row goes and its focus went to the page; it now goes to "Show all", with a check that failed before. This record names what is owed and where the trial differs from A08. Two nits stay as they are: the ellipsis above, and that `to` takes its missing part from the colour of the press, as P4 says, where the reviewer found no case with another result.

A second review of the fix at a58c429e: READY. Its own probes with real input (bound rows, rows that join on the press, held keys, the eyedropper, undo) found no further defect. Of its nits applied: a test with a bound row that moves on the press, two limits in section 10 of the contract, and this record's wording. No review ran after these last edits.

The other browser suites of the table ran before the review's fixes, which are inside the new section. After them the branch took main 2a436056 (V-154, V-155's contract); there `test:v153-selection-colours` (17), `test:v146-panel-layout` (28), the unit files of v62, v92, v146 and v153, `format:check`, `lint`, `typecheck`, `check:boundaries` and `pnpm build` passed.

After the headed run below the branch took main 4208289e (V-155 U1, engine only) without conflicts. There, in the cloud, `test:v153-selection-colours` (17), the unit files of v62, v92, v146, v153, v155, m8-u2 and m8-u6 (434 tests), `format:check`, `typecheck`, `check:boundaries` and `pnpm build` passed.

## U2, headed on the main PC, 2026-12-29 KST

Commit 20809e52f863f5f9b60116b57a78baca160955d9 in a fresh clone, after `pnpm install --frozen-lockfile` and `pnpm build`, 13:06:55 to 13:17:57, the PC locked. Port 4196 instead of 4194, 4 workers, `--trace off`, `M8_N3_BASELINE` set, `V146_RECORD` not set, the variables for the pictures set. 298 of 298 passed at the first try, none skipped or repeated. The numbers are as the PC's session reported them.

| Suite | Chrome | Edge |
| --- | --- | --- |
| `test:v153-selection-colours` | 17 | 17 |
| `test:v146-panel-layout` | 14 | 14 |
| `test:v149-colour-picker` | 41 | 41 |
| `test:v150-label-drag` | 26 | 26 |
| `test:v92-number-fields` | 10 | 10 |
| `test:m4-next-host` | 5 | 5 |
| `test:m8-next-host` | 18 | 18 |
| `test:v62-panel-names` | 5 | 5 |
| `test:v151-tidy-up` | 10 | 10 |
| `test:v77-no-colour` | 3 | 3 |

The frame panel's ratio there is 0.806 without the section and 0.907 with its 135.34 px, in both browsers, as in the cloud.

Seen in the pictures: a long name of a style or variable is cut at the edge of its chip without an ellipsis. Every chip of the panel does this and its tooltip has the whole name, so it is left for the backlog.
