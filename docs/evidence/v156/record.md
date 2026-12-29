# V-156 record: layer commands

Contract: [V-156](../../plans/viz-v156-layer-commands-contract.md).

## U1, cloud, 2026-12-29 KST

Quarter turns, "Resize to fit" and "Go to main component". Linux container, no GPU, Node 24.22.1, headless Chromium with SwiftShader for WebGPU and a geometry WASM built in the container, main 3e96167c (V-155 U2) merged in.

| Check | Criterion | Result |
| --- | --- | --- |
| `v156-fit-frames.test.ts` (31) | A04; also 120 random documents of `v155-random-documents.ts` with every fitting frame listed (descendants keep their page corners, a second fit changes nothing), and that the menus' rule for a fitting frame is the command's | passed |
| `v156-layer-actions.test.ts` (23) | A05, the unit part of A07 | passed |
| `pnpm test:unit`, whole suite | CI | 11,914 passed, 20 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `test:v156-layer-commands` | A07 | 5 passed |
| `test:v96-layer-search-menu`, `test:v98-command-search`, `test:v94-shortcuts`, `test:v53-flip`, `test:v54-copy-style`, `test:m2-next-host`, `test:m8-next-host` | A09 | 9, 10, 6, 5, 1, 6 and 18 passed; m2 presses `Ctrl+Alt+Shift+F` |
| `git diff origin/main --name-only` | A09 | nothing under `contracts`, `model`, `renderer-*`, `webgpu-host`, `geometry-*` or `persistence-idb` |
| The headed suites in Chrome and Edge | A07, A09 | 118 of 120, see below |

Lists that hold the new entries: the tests of V-25, V-53, V-94, V-96, V-98, V-117, V-131 and the default keymap, and the browser spec of V-117 ("Arrange" now ends with "Rotate 90° left" for a rectangle).

Choice the contract leaves open: a frame counts as fitting already when its box and its children's agree within 1e-9 × (1 + the largest number), so that a second fit of a rotated frame records no step.

### Review, 2026-12-29 KST

Independent reviewer at f90b5649: READY WITH FOLLOW-UPS, no blocking finding. On 1,478 random documents of its own generator (nested auto layout, absolute children, size limits, rotation, hugging instances) no command failed, no document was invalid, the change event and the caches were right, undo was exact, and the menus' rule agreed with the command's. Applied:

- In a gesture of a host that mixes `fitFrames` with other commands, an absolute child with stretching constraints could stay squashed, because the command dropped what the gesture keeps about such children. It now returns it; the reviewer's case is a test.
- 300 frames in one auto layout row took 951 ms in the reviewer's run, one pass each. Consecutive frames of one parent now share a pass; a test counts one pass for 200 frames. Other frames still take a pass each (contract, C5 and section 8).
- A broken link in the M2 contract; tests for hidden frames in auto layout and for the code of a layer on another page.

Not applied: a test for "no change at all when a stage fails", which the reviewer confirmed by reading; and a commit of a gesture can move a coordinate by its last binary digit, because the commit lays out again. 
A second review of that fix at c664f07e: NOT READY. The shared pass held up (about 3,700 random cases), but the first fix also gave the passes a gesture's origin outside a gesture, which mapped a listed frame inside an absolute child twice and put a hugging instance there back to its component's old size. The passes now run without an origin, as in the first version, and what a gesture keeps is worked out from the document before and after. Both reproductions are tests, with 150 random auto layouts (nested, absolute children, hugging instances) in which a gesture gives what the direct command gives and every instance has its component's size. In 1,500 such layouts a pass per parent and a pass per frame gave the same frames (a comparison run once, not kept).

A third review at a37021d9: READY WITH FOLLOW-UPS, both defects confirmed gone, no wrong result for the direct command. It found three more cases of a host's gesture that mixes the command with others: an instance that only moved, a layer edited after an earlier update, and an entry of an earlier update that stayed behind a fitted frame. All three are fixed and tested; the test compares the fit with the same resize by `setFrames`. Its corrections of the contract and of this record are applied.

No review ran after these last edits. After them these ran in the cloud: the two V-156 unit files (54), `lint`, `format:check`, `typecheck`, `check:boundaries`, `build`, and the eight browser suites of the table with the counts given there. The whole unit suite passed at a37021d9 (11,921 passed, 20 skipped); CI runs it on the final code.

### Main PC, headed, U1, 2026-12-29 15:22 to 15:29 KST

At f691202c, a fresh clone with the geometry WASM, reported by the session that ran it: 118 of 120 passed in headed Chrome and Edge. Port 4196, 4 workers, `--trace off`, the PC on the Windows lock screen.

Each browser: `v156-layer-commands` 5, `v96-layer-search-menu` 9, `v98-command-search` 10, `v94-shortcuts` 6, `v53-flip` 5, `v54-copy-style` 1, `m2-next-host` 5 of 6, `m8-next-host` 18. The chord test of m2, which presses `Ctrl+Alt+Shift+F`, passed in both. The failure in each browser, the same when repeated once, is "M2-A13: copy, cut and paste through the system clipboard, also in a second tab", where the clipboard stayed empty. It failed the same way in earlier runs on the locked PC and passes headless in the cloud; it was not run on the base. **Owed:** that test headed on the unlocked PC.

[The "Arrange" submenu in a 720 px high window](arrange-menu.png), Chrome. With this A07 is met, and A09 but for the owed test and the user's hand check.

## U2, cloud, 2026-12-29 KST

"Paste to replace". The same kind of container as U1's, branched from main 0183e62e (V-156 U1).

| Check | Criterion | Result |
| --- | --- | --- |
| `v156-paste-replace.test.ts` (30) | A01, A02, A03 (300 random documents) | passed; failed before the command existed (27 of 27 then, one meaningless case dropped since) |
| `v156-layer-actions.test.ts` (35, 12 of them new) | A06, the unit part of A08 | passed |
| `pnpm test:unit`, whole suite | CI | 11,961 passed, 20 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `test:v156-layer-commands` | A08 | 7 passed, two of them new, and the 1280 × 720 check now opens "Copy/Paste as" too |
| `test:v96-layer-search-menu`, `test:v98-command-search`, `test:v94-shortcuts`, `test:v53-flip`, `test:v54-copy-style`, `test:m2-next-host`, `test:m8-next-host` | A09 | 9, 10, 6, 5, 1, 6 and 18 passed |
| `git diff origin/main --name-only` | A09 | nothing under `contracts`, `model`, `renderer-*`, `webgpu-host`, `geometry-*` or `persistence-idb` |
| The headed suites in Chrome and Edge | A08, A09 | 122 of 124, see below |

[The "Copy/Paste as" submenu in a 720 px high window](paste-replace-menu.png), Chrome on the main PC.

- A03's generator makes groups whose stored frames do not fit their children. Any edit under such a group refits it, so the test refits them first and compares from there.
- One browser test (`"Paste to replace" puts the copied ellipse in the place of a rectangle`) writes the system clipboard, by `Ctrl+C`, so it runs with `clipboard-keeper` and the suite has one worker and no trace. The others copy with the command and leave the system clipboard alone. On a locked PC the system clipboard stays empty and the menu item falls back to the editor's own, so the reading of the system clipboard counts as checked headed only on the unlocked PC.
- Lists that hold the new entry: the tests of V-25, V-54, V-96, V-102, V-117 and V-131, and the browser spec of V-117 ("Copy/Paste as" has five items).

### Review, U2, 2026-12-29 KST

Independent reviewer at 15265d80: READY WITH FOLLOW-UPS, no blocking finding. On its own random documents (nested auto layout, absolute children, masks, booleans, variant sets, hugging and nested instances, bindings) `paste` and `deleteNodes` gave the same results, IDs and failures before and after the change in about 11,000 operations, and about 4,900 successful and 1,700 refused `pasteReplace` runs broke no rule. Applied:

- From the menu of a layer's row the focus was lost, because the item waits for the system clipboard and then takes the focused row away. Picked by keyboard, the focus now goes to the row of the copy, as V96-M4 says, and after the mouse to the canvas (V57-F1); the browser test covers the keyboard and fails without the fix.
- Four rules of C2 and C3 had no test that failed without them: the limit over all targets, instances of the target inside other components and in overrides, images from another file, an invalid expansion. Each has one now, seen to fail with its line of code taken out.
- The contract's words on how the limits count and on the selection inside a gesture, one limit in its section 8, a doubled "and" in host-api.md, a comment in the keymap.

No review ran after these last edits. After them these ran in the cloud: the unit files of V-156, V-94, V-96, V-98 and the M2 keymap (453), `lint`, `format:check`, `typecheck`, `check:boundaries`, `build`, `test:v156-layer-commands` (7) and `test:v96-layer-search-menu` (9). The other browser suites ran at 15265d80; CI runs the whole unit suite on the final code.

### Main PC, headed, U2, 2026-12-29 16:45 to 16:53 KST

At 2cd4ccb9, a fresh clone with the geometry WASM, reported by the session that ran it: 122 of 124 passed in headed Chrome and Edge. Port 4196, 4 workers (each suite's own config still sets one where it is serial), `--trace off`, the PC on the Windows lock screen.

Each browser: `v156-layer-commands` 7, `v96-layer-search-menu` 9, `v98-command-search` 10, `v94-shortcuts` 6, `v53-flip` 5, `v54-copy-style` 1, `m2-next-host` 5 of 6, `m8-next-host` 18. The failure in each, the same when repeated once, is again M2-A13, where the clipboard stayed empty.

**Owed on the unlocked PC, both browsers:** M2-A13, and `"Paste to replace" puts the copied ellipse in the place of a rectangle`. The second passed, but the clipboard read as empty before it, so the item most likely used the editor's own clipboard; the reading of the system clipboard is shown only headless in the cloud. With this A08 is met but for that, and A09 but for M2-A13 and the user's hand check.

The run showed a fault of `tests/support/clipboard-keeper.ts`: a clipboard that reads as empty, as on the lock screen, was "restored" as empty text, which could wipe what the owner copied before. It now writes nothing back then (V104-T1 amended); `clipboard-keeper.spec.ts` covers it and failed before the fix. Run in the cloud only: `test:v104-copy-as`, `test:v156-layer-commands` and `test:v122-nested-instances`, the suites that use it: 3, 7 and 2 passed.
