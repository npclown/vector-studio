# V-149 record: the editor's own colour picker

Contract: [V-149](../../plans/viz-v149-colour-picker-contract.md).

## U1, the picker with colour only: cloud, 2026-12-29 (KST)

Linux container, no GPU: Node 24.22.1, headless Chromium, SwiftShader for WebGPU. First round on the working tree that became the branch's first commit, on main 8cf25737. Second round after the first review's fixes, with main b14f4c24 merged in.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:unit`, whole suite | A01 to A03, A05, A09 to A11 | First round: 11,047 passed, 20 skipped, 4 failed: the lists of the UI package's public exports did not name `ColourPicker` and its types. Named, and the files concerned then passed, 56 of 56. Second round: the V-146 and V-149 files, 144 passed; CI runs the rest |
| `pnpm typecheck`, `pnpm build` | A10, A12 | Passed in both rounds |
| `pnpm format:check`, `pnpm lint`, `pnpm check:boundaries` | A10, A12 | First round: passed. Second round: lint and format of the changed files; CI runs the rest |
| `pnpm test:v149-colour-picker` | A02, A03, A05, A09 to A12 | Second round: 15 passed, with the pictures (`V149_SHOTS` set; without it 14 and 1 skipped) |
| m4 and m8 next-host, v39, v57, v62, v77, v85, v91, v92, v99, v133, v146-panel-layout | A09, A10, A12 | Second round: 5, 18, 11, 21, 5, 3, 3, 4, 10, 3, 4 and 8 passed. In the first round v77 and v39 failed once, see below |

The V-77 failure was a fault of the product: with a layer inside an instance chosen, Escape in the picker also dropped that choice, because the listener of `instance-focus.ts` takes the key in the window's capture phase. It now leaves the Escape of an open dialog alone. The V-39 failures were tests that typed into the browser's colour input.

The first review (NOT READY) found that a text typed in the picker and a press in its area or on its bar right after it undid each other, and that a drag could end by another pointer or, with a second mouse button, not at all. Both are fixed, with tests. Two of the new tests failed at first while three suites shared the container, by mistakes of their own (a press aimed at the picker's place before it grew; a capture released before the browser had set it). They wait for both now. The second review (READY WITH FOLLOW-UPS) found that the undo keys did nothing after a press on an empty part of the picker, and that a held arrow key took the thumb from the pointer. Both are fixed after the second round, with tests; then `pnpm test:v149-colour-picker`, typecheck and build passed again, the other suites did not run again.

The merge of main at d10aa1c4 (V-146 U2, the "Layer" section and the corner rows) conflicted in one import line of `appearance-panel.tsx`. On the merged tree typecheck, lint of the UI package and build passed, the panel's unit files 697 of 697, and v149 15, v77 3, v146-panel-layout 12, v62 6, v99 3 and v57 21.

Pictures, looked at, from Chrome on the main PC at 89d2d0ec: [the picker of a fill](picker-fill.png), [the HSB fields](picker-hsb.png), [the picker of a text colour](picker-text.png). A12's third picture, a gradient stop, comes with U2, whose well it is.

## Where U1 differs from the contract's words

- `tests/v39-styles` changes in U1, not U3: its wells are buttons from now on.
- `ColourPicker` has no alpha in its props yet, and refuses 8 hex digits everywhere; both come with U2, as does the checkerboard of a half-transparent well.
- The window is an element of its own (`vs-colour-dialog`) around the picker (`vs-colour-picker`).
- The captions in the picker are labels styled by class, not `Captioned`, which sets fonts inline (A10).

- P4's extension of `tests/unit/v92-number-fields.test.ts` is in `tests/unit/v149-colour-picker.test.ts`, with the picker. `tests/unit/m8-u5-ui-property.test.ts` needed no change.
- P4: a press outside commits a typed text by focusing the well, not without moving focus. The well of a text run is in the text edit target, so `onLeave` does not run.
- P7: `onCommit` may return false for a refused colour; the picker then shows `value` again.

## Left for U2

When an undo pressed in the picker takes away its well (the undo of an added stroke), the picker closes and focus falls to the page body, so a second undo by the keyboard does nothing until the canvas is pressed.

Fixed in U2, below.

## Main PC

Headed Chrome and Edge, 2026-12-29 (KST), PC on its lock screen, port 4196, 4 workers, `--trace off`, `M8_N3_BASELINE` the main PC's headed file of 17a2b0a, `V149_SHOTS` set. Nothing failed and nothing was repeated.

| Commit | Suites, tests in each browser | Result |
| --- | --- | --- |
| 630477f6 | v149 15, v77 3, v39 11, v57 21, v92 10, v99 3, v91 4, v85 3, v62 5, v133 4, v146-panel-layout 4, m4 5, m8 18 | 212 of 212 |
| 757ee102, with V-146 U2 | v146-panel-layout 6, v149 15, v62 5 | 52 of 52 |

The pictures of 757ee102 showed a complete picker but an empty canvas: the test took them before a fresh page's first drawing. It now waits for the layer's colour on the canvas; at 89d2d0ec, in the cloud and in Chrome and Edge on the PC, the fill and the text show with the picker open. The black page in them is the default page background (V41-Q5).

The merge of main at 230f4c08 (V-148, spacing handles) after those runs conflicted in the track table only and changed no code of the panel. It was checked in the cloud, not by another headed run: typecheck, lint, boundaries and build passed, v149 15, v148 4, v146-panel-layout 12, v57 21 and 389 unit tests of the panel, V-148 and the public API.

## Hand checks of U1

NOT RUN yet, for the user: the real screen eyedropper from inside the picker, in Chrome or Edge.

## U2, live drag, alpha and gradient stops: cloud, 2026-12-29 (KST)

The same container and tools as U1, on main decb7a98.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:unit`, whole suite | A04 to A06, A12 | 11,418 passed, 20 skipped |
| `pnpm check`'s other parts, `pnpm build` | A12 | Passed: format, lint, typecheck, boundaries, build |
| `pnpm test:v149-colour-picker` | A02 to A06, A09 to A12 | 29 passed, with the pictures |
| The neighbouring suites | A12 | v77 3, v39 11, v57 21, v92 10, v99 3, v85 3, v62 6, v146-panel-layout 20, m4 5, v91 4, v133 4, m8 18, all passed |

The tests found one fault of the product: over two layers whose fills differ, the first write of a drag moves the row of the well, and the picker, which was placed again at every render, went from under the pointer. It is now placed on opening and by the events that P1b names, and not during a drag. The unit suite and the neighbouring suites ran before that fix, `pnpm test:v149-colour-picker`, typecheck, lint of the changed files and the build after it.

Which path each well's command takes in a drag (L2), as `live.spec.ts` checks it: live, one step on release, for the canvas background and grid colour, fills and strokes at any place of their lists, gradient stops of fills, strokes and text, the text colour, effects (also as an instance layer's overrides), layout grids, and the fill and stroke of "Layer overrides". Written once on release: every well of the Local styles panel (colour styles, colour variables, the effects of effect styles and the grids of grid styles), and every well while a text composition is active.

Pictures, from Chrome on the main PC at 5b718025: [the picker of a gradient stop](picker-stop.png), which U1 had left for this unit, and [a fill with the alpha bar and HSB fields](picker-alpha.png).

Tests changed besides those section 9 names: V-146's control list (percent alphas, four stop wells), and in U1's spec what U2 changes: the canvas follows before the release, a hex of 8 digits is taken, "Alpha" is a Tab stop.

The independent review of e1fe8337: READY WITH FOLLOW-UPS, nothing blocking. Fixed: an arrow key whose hold something else had ended stayed recorded as held when it came up elsewhere, so a later key did not commit; a drag whose later preview was refused wrote nothing on release, and `ColourPicker` did not tell a host that another value had ended its drag; a window resize or a scroll during a drag was not caught up after it. Added: A06's cases of rounding for the alpha fields, and in A05 the comparison with the row's field for two layers. After the fixes: `pnpm test:v149-colour-picker` 32 passed, its unit file 42 passed, typecheck, lint of the changed files and build passed; the neighbouring suites did not run again in the cloud.

With main f637b37 (V-146 U4) merged in, without a conflict: typecheck and build passed, v149 31 (without the pictures), v146-panel-layout 28, v62 6, v57 21, v85 3, and the 2,411 unit tests of the files that use the UI package.

`pnpm test:m2-next-host` in the cloud at 0e3c2096: 6 passed, M2-A13 with the system clipboard included, which the main PC cannot run on its lock screen.

A second independent review, of the fixes and of `beginGesture` at 0e3c2096: READY WITH FOLLOW-UPS, nothing blocking, the built-in panels sound. Fixed: `ColourPicker` alone reported no end of a drag when it unmounted, or when a host answered the first preview with another value; the documents now say that a gesture always has to be ended, and what the canvas does until then. `alone.spec.ts` is new for these. After it: `pnpm test:v149-colour-picker` 33 passed (without the pictures), typecheck, boundaries, lint of the changed files and build passed.

With main 2aff83cd (V-147 U3) merged in, without a conflict and without a change of the panel: typecheck and build passed, the V-149, V-147 and host API unit files 385 of 385, v149 33 (without the pictures).

### Main PC, U2

Headed Chrome and Edge at 5b718025, 2026-12-29 07:54 to 08:08 (KST), PC on its lock screen, port 4196, 4 workers, `--trace off`, `M8_N3_BASELINE` as in U1, `V149_SHOTS` set. In each browser: v149 34, with the pictures, v77 3, v39 11, v57 21, v92 10, v99 3, v91 4, v85 3, v62 5, v133 4, v146-panel-layout 14, m4 5 and m8 18, all passed; m2 5 of 6. Together 280 of 282.

The two that failed are M2-A13 with the system clipboard (`m2-next-host.spec.ts:933`) in both browsers, also when repeated: the lock screen refuses the clipboard. It counts as NOT RUN there, with the rerun owed since V-146 U1; it passed in the cloud, above. The panel's heights are those of V-146 U4's run.

All eight pictures were looked at: the picker is complete in both browsers, and a stop row stays on one line beside the 16 px scrollbar.

### Where U2 differs from the contract's words

- The least widths of a gradient stop's fields changed: 44 px for the offset and 64 px for the hex text, 56 px each before, so that the row stays on one line with its well and the hex text is whole, also beside a scrollbar of 16 px.
- P7's `value.alpha` may be left out, and is then null.
- P3's four decimals hold for an alpha typed or dragged in the picker; the panel's own field stores what is typed, as V-99's does.
- An alpha change over layers that show one hex and store channels less than one level apart gives all of them the first layer's channels, as the row's field did before.
- A code that the panel shows for a refused command stays there through a live drag that succeeds, until the next command that is not a drag's.

### Hand checks of U2

NOT RUN yet, for the user: how a drag feels on a real screen, in Chrome or Edge.

## U3, the lists and the shorter rows: cloud, 2026-12-29 (KST)

The same kind of container, on main e5124d22, with Node 24.24.0.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:unit`, whole suite in parts | A07, A08, A12 | 11,536 passed, 20 skipped |
| `pnpm typecheck`, `pnpm build`, lint and format of the changed packages and tests, boundaries | A12 | Passed |
| `pnpm test:v149-colour-picker` | A02 to A12 | 40, with the pictures: 39 passed in the first run; the other, a mistake of the new test, passed after its correction |
| `pnpm test:v146-panel-layout`, overlay and classic scrollbar | A08 | 28 passed |
| The neighbouring suites | A09, A12 | v39 11, v57 21, v62 6, v77 3, v85 3, v91 4, v92 10, v99 3, v133 4, m4 5, m8 18, all passed; one test of v57 looked for a palette that a filled layer has no longer, and passed after its change |

Heights of V-146's four panels, as ratios to its base (V149-A08; the limit is what V-146 left, now asserted in `v146-panel-layout.spec.ts`):

| Selection | V-146, overlay (classic) scrollbar | U3, overlay (classic) |
| --- | --- | --- |
| Rectangle | 0.742 | 0.722 |
| Rectangle with a stroke | 0.768 | 0.737 |
| Text | 0.790 | 0.771 |
| Frame with auto layout | 0.813 (0.821) | 0.798 (0.807) |

Pictures, from the cloud's Chromium: [the picker with its lists](picker-lists.png) and [the same scrolled to the end](picker-lists-end.png).

Tests changed besides those section 9 names: V-146's control list (384 palette lines left, nothing else) and the lines of its fill and stroke, `m8-u5-ui-property.test.ts` (the section has no palette beside a well, the aside has), `v25-text-colour.test.ts`. `tests/v57-canvas-focus` presses the palette of a layer without a fill, whose row still has one; focus inside the picker is A09's.

### Where U3 differs from the contract's words

- D3 and P6 meet in text edit mode: a click on a style or a variable ends the text edit, so the range that the picker wrote to is gone, and the picker closes (P6). For a text that is not being edited it stays open.
- P7's `lists` also has `bound`, the style or variable that the colour follows, without which an entry could not show that it is the current one (D4).
- P7's class names also include `vs-colour-lists`, `vs-colour-heading` and `vs-colour-entry`.
- A colour with an alpha below 1 is named by its hex text and its alpha ("#0000ff, alpha 50 %"), since two entries may differ in it alone.
- D1's list has no colours of a component instance's content, which is no layer of the page, as in V-102; a component on the page itself is listed.

- D1's list is read after the picker's own writes only, so after an undo in the picker the current colour can be missing from it.

The independent review of 82fc1f90: READY WITH FOLLOW-UPS, nothing blocking. Fixed: a press on a list entry that first wrote a typed text could lose its click, because the list "On this page" was read again between press and release and the entry moved; the list now waits for the end of the press, with a test for a typed text and for a held key. Corrected: the sentence on the palette in the requirements, and the shapes of the lists in `host-api.md`. After it, headless in the cloud: `test:v39-styles` 11 passed, `test:v57-canvas-focus` 21 and `test:v77-no-colour` 3; merged with main 69d08e9 (V-151 U1), `test:v149-colour-picker` 40 passed and 1 skipped (the pictures), `test:v146-panel-layout` 28, and 653 unit tests in the 29 files on the picker, the panel, V-25, the keys and V-151; typecheck, ESLint and Prettier pass.

### Headed run of U3

Headed Chrome and Edge at 7a0f6c35, 2026-12-29 09:12 to 09:24 (KST), PC on its lock screen, port 4196, 4 workers, `--trace off`, `M8_N3_BASELINE` as in U1, `V149_SHOTS` set. In each browser: v149 41, with the pictures, v146-panel-layout 14, v39 11, v57 21, v62 5, v77 3, v85 3, v91 4, v92 10, v99 3, v133 4, m4 5 and m8 18. Together 284 of 284, nothing skipped or repeated.

The panel is the same height in both browsers: 0.723 of the base for a rectangle, 0.738 with a stroke, 0.771 for a text and 0.799 for a frame with auto layout. In a window 900 px high the lists show about 140 px at a time and scroll; the picker's own height is at most 420 px, as the contract says.

After the headed run the branch was merged with main a6e5202c (V-150), which touched the same product code only in the imports of `picker-host.tsx`. On that tree, headless in the cloud: `test:v149-colour-picker` 40 passed and 1 skipped (the pictures), `test:v150-label-drag` 26, `test:v146-panel-layout` 28, and 462 unit tests in 34 files; typecheck, build, ESLint and Prettier pass. NOT RUN headed on that tree.

### Hand checks of U3

NOT RUN yet, for the user: the whole picker, with the open checks of U1 and U2.
