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

## Main PC

Headed Chrome and Edge, 2026-12-29 (KST), PC on its lock screen, port 4196, 4 workers, `--trace off`, `M8_N3_BASELINE` the main PC's headed file of 17a2b0a, `V149_SHOTS` set. Nothing failed and nothing was repeated.

| Commit | Suites, tests in each browser | Result |
| --- | --- | --- |
| 630477f6 | v149 15, v77 3, v39 11, v57 21, v92 10, v99 3, v91 4, v85 3, v62 5, v133 4, v146-panel-layout 4, m4 5, m8 18 | 212 of 212 |
| 757ee102, with V-146 U2 | v146-panel-layout 6, v149 15, v62 5 | 52 of 52 |

The pictures of 757ee102 showed a complete picker but an empty canvas: the test took them before a fresh page's first drawing. It now waits for the layer's colour on the canvas; at 89d2d0ec, in the cloud and in Chrome and Edge on the PC, the fill and the text show with the picker open. The black page in them is the default page background (V41-Q5).

The merge of main at 230f4c08 (V-148, spacing handles) after those runs conflicted in the track table only and changed no code of the panel. It was checked in the cloud, not by another headed run: typecheck, lint, boundaries and build passed, v149 15, v148 4, v146-panel-layout 12, v57 21 and 389 unit tests of the panel, V-148 and the public API.

## Hand checks

NOT RUN yet, for the user: the real screen eyedropper from inside the picker, in Chrome or Edge.
