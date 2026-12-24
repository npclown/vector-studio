# V-109 record

Contract: [viz-v109-shadow-spread-contract.md](../../plans/viz-v109-shadow-spread-contract.md).

## Cloud container, 2026-12-25 (Linux, headless Chromium on SwiftShader, Node 24.22.1)

On the branch merged with main at 0dce031:

- `pnpm check`: PASS. Format, lint, typecheck, 384 unit files with 8,464 tests, boundaries.
- `tests/unit/v109-shadow-spread.test.ts` (V109-A01 to A06): 35 of 35.
- `M8_NEXT_HOST_CHROMIUM=/opt/pw-browsers/chromium pnpm test:v109-shadow-spread --workers=2 --fully-parallel`: 28 of 28.

Worst difference per channel, of 255, outside the steep neighbourhoods (the excluded share was 1.5 to 9.3 %, limit 15 %):

| Scene             | A07 canvas against `box-shadow` (limit 6) | A08 PNG against `box-shadow` (limit 8) | A08 SVG against PNG |
| ----------------- | ----------------------------------------- | -------------------------------------- | ------------------- |
| drop              | 3                                         | 3                                      | 3                   |
| drop-hard-square  | 1                                         | 0                                      | 0                   |
| drop-negative     | 1                                         | 2                                      | 2                   |
| drop-small-radius | 2                                         | 4                                      | 2                   |
| inner             | 2                                         | 3                                      | 2                   |
| inner-negative    | 2                                         | 1                                      | 0                   |
| ellipse-drop      | 3                                         | 2                                      | 2                   |
| ellipse-inner     | 2                                         | 2                                      | 2                   |
| stroke            | 3                                         | 3                                      | 4                   |
| frame             | 3                                         | 3                                      | 4                   |
| turned            | 2                                         | 2                                      | 2                   |

- V109-A07b, the canvas with a spread of 0.001 against the same without (limit 6): two-drops 2, two-drops-half-fill 2, opacity-and-blur 2, multiply-fill 3.
- V109-A08 PDF, `python tooling/compare-v109-pdf.py <V109_OUTPUT_DIR>` (pypdfium2): drop 2 and inner 2 of 255 outside the PNG's 3 × 3 neighbourhood (limit 8).
- V109-A09 passed here on the software GPU; the headed run on the main PC is the one that counts.
- V109-A10: `git diff origin/main --stat -- packages/renderer-core packages/renderer-webgpu packages/contracts` is empty.

Two things the first runs showed, both settled in the spec and the contract before these numbers: the studio draws on the board's outermost pixels (the canvas comparison leaves 3 px out), and a fill under an outside stroke shows a seam at the box that exists without this item, so the stroke case uses a centred stroke in the fill's colour.

No frame time was measured and no performance claim is made.
