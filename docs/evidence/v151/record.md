# V-151 record: tidy up and the space between several layers

Contract: [V-151](../../plans/viz-v151-tidy-up-spacing-contract.md).

## U1, cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, base main 14e099d4 (the contract, [#770](https://github.com/npclown/vector-studio/pull/770)).

| Check | Criterion | Result |
| --- | --- | --- |
| `v151-tidy.test.ts` (74) | A01 to A04, A06 | passed |
| `v151-tidy-random.test.ts` (2) | A05: 300 counted cases for C3 (1) and (3) together, 300 for C3 (2), fixed seeds; every case also compares the bands with R1 written out a second time in the test | passed |
| The whole unit suite, `vitest run` | CI | 11,530 passed, 20 skipped, 1 failed: `m2-keymap.test.ts` had no case for the new default chord. With the case added that file passes (189); the whole suite was not run again here, CI runs it |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `test:m2-next-host`, headless Chromium with SwiftShader, with one press of `Ctrl+Alt+Shift+T` | A06 | 6 passed; the chord reaches the page and is consumed there |
| `test:v94-shortcuts`, `test:v98-command-search`, `test:m8-next-host`, headless | the action in the lists | 6, 10 and 18 passed |
| `test:m2-next-host` in headed Chrome and Edge | A06 | the chord test passed in both on the main PC, see below |

## Review, 2026-12-29 KST

Independent reviewer at 67c7c84b: READY WITH FOLLOW-UPS, no defect in the product code. Its probes on the real editor (400 random documents with rotated layers, groups, rotated frames, a boolean and a curve) agreed with C2 written a second time. Four should-fix, all in the tests and this record, are applied: a layer inside a later column's extent is now a case of A01 (the first version of this record wrongly said that it cannot occur); both random tests compare the bands with R1 written out again (before, one did, though the record said both); A02 tidies every case of A01 with more than one cell and the rotated layer, line, group, curve and boolean; and the auto layout case of A04 has a real move that the layout takes back, and a drop that changes the order. Of three nits one is applied (the random coordinates stay within ±100,000). Not applied: a command on children of an auto layout frame whose move the layout takes back still records a step, as `alignNodes` does; and the test for `-0` may not be able to fail.

Not checked by the review: headed browsers, instances and texts as roots, and `spaceNodes` on groups, paths and booleans by themselves.

After the review the branch took main e5124d22 (V-149 U2). There 29 unit files (V-151, M2, M8, V-94, V-98, V-131 random, V-149; 1,096 tests), `lint`, `typecheck`, `pnpm build` and `test:m2-next-host` (headless, 6) passed.

## Main PC, headed, 2026-12-29 08:42 to 08:44 KST

`test:m2-next-host` at 4982dfb5, reported by the session that ran it: 5 of 6 in Chrome and 5 of 6 in Edge, the same when repeated once. The PC was on the Windows lock screen. The suite's own port 4178, 4 workers, `--trace off`.

"M2-A13 section 7: every default chord reaches the editor", which presses `Ctrl+Alt+Shift+T`, passed in both browsers both times, so A06 is met. The failure in each browser is "M2-A13: copy, cut and paste through the system clipboard", which needs an unlocked PC; it passes headless in the cloud. **Owed:** that test headed at main on the unlocked PC.

## U2, cloud, 2026-12-29 KST

The button "Tidy up" and the fields "Horizontal" and "Vertical" of the property panel. Linux container, no GPU: Node 24.22.1, headless Chromium, SwiftShader for WebGPU, base main 899fc17d.

| Check | Criterion | Result |
| --- | --- | --- |
| `v151-panel.test.ts` (16) | A07, markup and commands | passed |
| `v42-align-buttons`, `v129-boolean-ui`, `v92-number-fields`, `v146-panel-order`, `v62-panel-names`, with their lists changed as section 9 says | A07 | passed |
| `pnpm test:unit`, whole suite | CI | 11,653 passed, 20 skipped, at 02eb8621, before the review's fix; CI runs it on the final code |
| `pnpm test:v151-tidy-up` | A07 (edits, refusals, focus), A08 | 10 passed, on the final code |
| `test:v42-align`, `test:v146-panel-layout` (base heights untouched), `test:v92-number-fields`, `test:v94-shortcuts`, `test:v98-command-search`, `test:v62-panel-names`, `test:v150-label-drag`, `test:m8-next-host` | A08 | 2, 28, 10, 6, 10, 6, 26 and 18 passed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A08 | passed |

A screenshot of the studio after a tidy was looked at: the line stands under the align buttons, on one row. The picture kept is the one of the headed run below.

The fields can also be dragged by their names (V-150), which the contract did not foresee: a test drags past the place where the layers become one column, where the field goes away, and back. `tests/fixtures/v150-names.json` has the new field for its selection of two layers.

A script went once through the steps of the user's hand check in the headless studio, before the review's fix, and is not kept: six rough rectangles drawn after "New file", all selected, tidied by the button, 40 typed into Horizontal, the name Vertical dragged, three undos by the toolbar button, then a tidy by the chord with one undo and one by the command search. Each gave what the text says.

### Review of U2, 2026-12-29 KST

Independent reviewer at 02eb8621: NOT READY, one blocking defect, fixed: when a value typed with Enter took its own field away, the focus moved to "Tidy up" during the same key press, so the browser pressed that button too and a second, unasked step tidied the layers. The first version of the suite missed it because its two layers stood in one row, where a tidy moves nothing. The spacing line now cancels that key press; new tests (Horizontal and Vertical, layers that stand apart on the other axis, a held Enter) read the commands sent, the positions and the steps, and failed before the fix. They also cover a field that goes while the other stays, by Enter and by Tab.

Also applied: the focus is matched by the element and not by its test ID, and four corrections of documents. After the fix `test:v151-tidy-up`, the unit files of v42, v62, v92, v146 and v151 (297), `lint`, `typecheck` and `build` passed; the other browser suites did not run again in the cloud, since the change is inside the new line.

A second review of the fix at 4990a69e: READY WITH FOLLOW-UPS. Outside the studio, whose host stops repeated keys itself, a held Enter still pressed "Tidy up" by its repeats. Fixed: the line cancels repeated Enters too, and a third case of the new test runs in the page without the studio layout, where it failed before. Three nits on wording applied. No review ran after these last edits.

### Main PC, headed, U2, 2026-12-29 10:46 to 10:53 KST

At e870e003 (main 51b3dce9 with V-147 U4 merged in), a fresh clone, reported by the session that ran it: 202 of 202 passed the first time in headed Chrome and Edge, nothing skipped or repeated. Port 4196, 4 workers, `--trace off`, the PC on the Windows lock screen.

Each browser: `v151-tidy-up` 10, `v42-align` 2, `v146-panel-layout` 14, `v92-number-fields` 10, `v94-shortcuts` 6, `v98-command-search` 10, `v62-panel-names` 5, `v150-label-drag` 26, `m8-next-host` 18. The panel's ratios to V-146's base are the same in both: rectangle 0.723, rectangle with a stroke 0.738, text 0.771, frame with auto layout 0.806.

[The studio after a tidy](tidied.png) in Chrome; it and Edge's were looked at. There the column's scrollbar takes its own width, so the line was measured beside a real one; an overlay scrollbar was measured in the cloud only. With this A07 and A08 are met.

Open: the user's hand check of all of V-151, and U1's owed `m2` clipboard rerun on the unlocked PC.
