# V-109 record

Contract: [viz-v109-shadow-spread-contract.md](../../plans/viz-v109-shadow-spread-contract.md).

## Cloud container, 2026-12-25 (Linux, headless Chromium on SwiftShader, Node 24.22.1)

On the branch merged with main at 0dce031:

- `pnpm check`: PASS. Format, lint, typecheck, 384 unit files with 8,483 tests, boundaries; again after the merge with main at b888bd4, 389 files with 8,550 tests.
- `tests/unit/v109-shadow-spread.test.ts` (V109-A01 to A06): 54 of 54.
- `M8_NEXT_HOST_CHROMIUM=/opt/pw-browsers/chromium pnpm test:v109-shadow-spread --workers=2 --fully-parallel`: 28 of 28.

Worst difference per channel, of 255, outside the steep neighbourhoods (the excluded share was 1.5 to 9.3 %, limit 15 %):

| Scene             | A07 canvas against `box-shadow` (limit 6) | A08 PNG against `box-shadow` (limit 6) | A08 SVG against PNG |
| ----------------- | ----------------------------------------- | -------------------------------------- | ------------------- |
| drop              | 3                                         | 3                                      | 3                   |
| drop-hard-square  | 1                                         | 0                                      | 0                   |
| drop-negative     | 1                                         | 2                                      | 2                   |
| drop-small-radius | 2                                         | 4                                      | 2                   |
| inner             | 2                                         | 3                                      | 2                   |
| inner-negative    | 2                                         | 3                                      | 2                   |
| ellipse-drop      | 3                                         | 2                                      | 2                   |
| ellipse-inner     | 2                                         | 2                                      | 2                   |
| stroke            | 3                                         | 3                                      | 3                   |
| frame             | 3                                         | 3                                      | 4                   |
| turned            | 2                                         | 2                                      | 2                   |

- V109-A07b, the canvas with a spread of 0.001 against the same without (limit 6): two-drops 2, two-drops-half-fill 2, opacity-and-blur 2, multiply-fill 3.
- V109-A08 PDF, `python tooling/compare-v109-pdf.py <V109_OUTPUT_DIR>` (pypdfium2): drop 2 and inner 2 of 255 outside the PNG's 3 × 3 neighbourhood (limit 8).
- V109-A07 and A09 need headed Chrome and Edge on the main PC; the numbers above are from the software GPU, where A09 also passed. The main PC run is recorded below.
- V109-A10, diff: `git diff origin/main --stat -- packages/renderer-core packages/renderer-webgpu packages/contracts` is empty.
- V109-A10, `M8_NEXT_HOST_CHROMIUM=/opt/pw-browsers/chromium pnpm test:v30-export --workers=2 --fully-parallel`: 58 of 64. The six that fail are V-45's effect cases (`all-rotated`, `drop-shadow`, `inner-shadow-2-sigma`, `layer-blur`, `offset-turned-45`, A05b), which compare the software 2D canvas blur with the oracle. The same six fail the same way on main at 0dce031 in this container (`pnpm test:v30-export v45-effects`: 10 of 16), so this is the container and not this change; the headed run on the main PC decides.
- V109-A10, not run here: `test:m4-next-host` (no headless project) and the E41 and V-36 GPU effect specs (no GPU). They ran on the main PC, below.

Three things the runs and reviews showed, all settled in the spec and the contract before these numbers: the studio draws on the board's outermost pixels (the canvas comparison leaves 3 px out); a fill under an outside stroke shows a seam at the box that exists without this item, so the stroke case uses a centred stroke in the fill's colour; and the second review showed that the first `inner-negative` case (blur 6, no offset) would have passed with no shadow at all, so it now has an offset and blur 12.

No frame time was measured and no performance claim is made.

## Main PC, 2026-12-25 KST (Windows, headed Chrome and Edge, `DESKTOP-DKVUSAV`)

At 402b9dde, as reported by the thread that ran it: 274 of 274, none repeated.

- 06:52 to 07:11, Chrome and Edge each: `test:v109-shadow-spread` 28/28 (V109-A07, A07b, A08, A09), `test:v30-export` 64/64, `test:m4-next-host` 5/5, `test:e41-next-host` 8/8, m8 18/18.
- 07:11 to 07:24, `tests/gpu/e41-effects.spec.ts` (E41 and V-36 effect specs), one worker: 14/14 in each browser.
- A document saved by main at b888bd42 (a rectangle with a drop and an inner shadow, an ellipse with an inner shadow, a frame with a drop shadow) opens in this build with the same canvas picture byte for byte and the same stored effects; typing a spread of 20 then works and is stored.

Not checked: opening a document that has a spread in a build before this item (the older build refuses the unknown key, as for every new schema 8 key); the per-scene pixel numbers of the headed run were not reported, only pass counts.
