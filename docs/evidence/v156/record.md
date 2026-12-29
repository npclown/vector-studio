# V-156 record: layer commands

Contract: [V-156](../../plans/viz-v156-layer-commands-contract.md).

## U1, cloud, 2026-12-29 KST

Quarter turns, "Resize to fit" and "Go to main component". Linux container, no GPU, Node 24.22.1, headless Chromium with SwiftShader for WebGPU and a geometry WASM built in the container, main 3e96167c (V-155 U2) merged in.

| Check | Criterion | Result |
| --- | --- | --- |
| `v156-fit-frames.test.ts` (26) | A04; also 120 random documents of `v155-random-documents.ts` with every fitting frame listed (descendants keep their page corners, a second fit changes nothing), and that the menus' rule for a fitting frame is the command's | passed |
| `v156-layer-actions.test.ts` (23) | A05, the unit part of A07 | passed |
| `pnpm test:unit`, whole suite | CI | 11,914 passed, 20 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `test:v156-layer-commands` | A07 | 5 passed |
| `test:v96-layer-search-menu`, `test:v98-command-search`, `test:v94-shortcuts`, `test:v53-flip`, `test:v54-copy-style`, `test:m2-next-host`, `test:m8-next-host` | A09 | 9, 10, 6, 5, 1, 6 and 18 passed; m2 presses `Ctrl+Alt+Shift+F` |
| `git diff origin/main --name-only` | A09 | nothing under `contracts`, `model`, `renderer-*`, `webgpu-host`, `geometry-*` or `persistence-idb` |
| The headed suites in Chrome and Edge | A07, A09 | not run yet |

Lists that hold the new entries: the tests of V-25, V-53, V-94, V-96, V-98, V-117, V-131 and the default keymap, and the browser spec of V-117 ("Arrange" now ends with "Rotate 90° left" for a rectangle).

Choice the contract leaves open: a frame counts as fitting already when its box and its children's agree within 1e-9 × (1 + the largest number), so that a second fit of a rotated frame records no step.

### Review, 2026-12-29 KST

Independent reviewer at f90b5649: READY WITH FOLLOW-UPS, no blocking finding. On 1,478 random documents of its own generator (nested auto layout, absolute children, size limits, rotation, hugging instances) no command failed, no document was invalid, the change event and the caches were right, undo was exact, and the menus' rule agreed with the command's. Applied:

- In a gesture of a host that mixes `fitFrames` with other commands, an absolute child with stretching constraints could stay squashed, because the command dropped what the gesture keeps about such children. It now takes and returns it; the reviewer's case is a test.
- 300 frames in one auto layout row took 951 ms in the reviewer's run, one pass each. Frames of one parent now share a pass; a test counts one pass for 200 frames. Frames with a parent each still take one pass each (contract, section 8).
- A broken link in the M2 contract; tests for hidden frames in auto layout and for the code of a layer on another page.

Not applied: a test for "no change at all when a stage fails", which the reviewer confirmed by reading; and a commit of a gesture can move a coordinate by its last binary digit, because the commit lays out again. The reviewer did not see the change made for these findings. After it these ran again: the V-156 unit files (49), those of V-34, V-78, V-131, V-147, M2 and M8 (1,896 passed, 8 skipped), `lint`, `typecheck`, `build`, `test:v156-layer-commands` (5) and `test:m2-next-host` (6); CI runs the whole unit suite.
