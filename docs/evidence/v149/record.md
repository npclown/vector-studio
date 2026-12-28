# V-149 record: the editor's own colour picker

Contract: [V-149](../../plans/viz-v149-colour-picker-contract.md).

## U1, the picker with colour only: cloud, 2026-12-28

Linux container, no GPU: Node 24.22.1, headless Chromium, SwiftShader for WebGPU. Run on the working tree that became the branch's first commit, on main 8cf25737.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:unit`, whole suite | A01 to A03, A09, A10 | 11,047 passed, 20 skipped, 4 failed: the lists of the UI package's public exports did not name `ColourPicker` and its types. Named, and the files concerned then passed, 56 of 56 |
| `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, `pnpm check:boundaries`, `pnpm build` | A10 | Passed |
| `pnpm test:v149-colour-picker` | A01 to A03, A09, A10 | 11 passed, 1 skipped (the pictures, which run only when asked for and passed then) |
| v77, v39 | A09, A10 | First round 2 of 3 and 8 of 11, see below; then 3 and 11 passed |
| m4 and m8 next-host, v57, v62, v85, v91, v92, v99, v133, v146-panel-layout | A09, A10 | 5, 18, 21, 5, 3, 4, 10, 3, 4 and 8 passed. They ran before the fix of the fault below, except m4 |

The V-77 failure was a fault of the product: with a layer inside an instance chosen, Escape in the picker also dropped that choice, because the listener of `instance-focus.ts` takes the key in the window's capture phase. It now leaves the Escape of an open dialog alone. The V-39 failures were tests that typed into the browser's colour input.

Pictures, looked at: [the picker of a fill](picker-fill.png), [the HSB fields](picker-hsb.png). Headless screenshots show the canvas itself empty.

## Where U1 differs from the contract's words

- `tests/v39-styles` changes in U1, not U3: its wells are buttons from now on.
- `ColourPicker` has no alpha in its props yet, and refuses 8 hex digits everywhere; both come with U2, as does the checkerboard of a half-transparent well.
- The window is an element of its own (`vs-colour-dialog`) around the picker (`vs-colour-picker`).
- The captions in the picker are labels styled by class, not `Captioned`, which sets fonts inline (A10).

## Main PC

NOT RUN yet.

## Hand checks

NOT RUN yet, for the user: the real screen eyedropper from inside the picker, in Chrome or Edge.
