# V-156 record: layer commands

Contract: [V-156](../../plans/viz-v156-layer-commands-contract.md).

## U1, cloud, 2026-12-29 KST

Quarter turns, "Resize to fit" and "Go to main component". Linux container, no GPU, Node 24.22.1, headless Chromium with SwiftShader for WebGPU and a geometry WASM built in the container, main 3e96167c (V-155 U2) merged in.

| Check | Criterion | Result |
| --- | --- | --- |
| `v156-fit-frames.test.ts` (22) | A04; also 120 random documents of `v155-random-documents.ts` with every fitting frame listed (descendants keep their page corners, a second fit changes nothing), and that the menus' rule for a fitting frame is the command's | passed |
| `v156-layer-actions.test.ts` (23) | A05, the unit part of A07 | passed |
| `pnpm test:unit`, whole suite | CI | 11,914 passed, 20 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |
| `test:v156-layer-commands` | A07 | 5 passed |
| `test:v96-layer-search-menu`, `test:v98-command-search`, `test:v94-shortcuts`, `test:v53-flip`, `test:v54-copy-style`, `test:m2-next-host`, `test:m8-next-host` | A09 | 9, 10, 6, 5, 1, 6 and 18 passed; m2 presses `Ctrl+Alt+Shift+F` |
| `git diff origin/main --name-only` | A09 | nothing under `contracts`, `model`, `renderer-*`, `webgpu-host`, `geometry-*` or `persistence-idb` |
| The headed suites in Chrome and Edge | A07, A09 | not run yet |

Lists that hold the new entries: the tests of V-25, V-53, V-94, V-96, V-98, V-117, V-131 and the default keymap, and the browser spec of V-117 ("Arrange" now ends with "Rotate 90° left" for a rectangle).

Choices the contract leaves open: a frame counts as fitting already when its box and its children's agree within 1e-9 × (1 + the largest number), so that a second fit of a rotated frame records no step; the frames that stand directly on the page are fitted in one pass, since none of them can move another.
