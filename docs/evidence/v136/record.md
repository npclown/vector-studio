# V-136 evidence: colours of half-transparent images in exports

Criteria V136-A01 and A02 of the [V-32 contract](../../plans/viz-v32-image-contract.md#11-record). Main PC, 2026-12-27: Windows, GTX 1660 SUPER, headed Chrome 159.0.8154.113 and Edge 159.0.4402.78, commit 1c83e8e1. Every reading is the same in both browsers.

## A01: `pnpm test:v30-export v136-image-alpha`

Worst difference in 1/255; the limits then were 2 for PNG and PDF and 6 for JPEG.

- **Without the change** (`export-painter.ts` of main): 10 failed, 2 passed, exactly as the contract expects. PNG 47.60 to 48.28 at every scale, JPEG 48.90 to 50.80, PDF 47.60 to 47.88 in the two `fit` tests; `tile` at most 1.62 (JPEG 5.00).
- **With the change**: 10 passed, 2 failed under these limits.
- **Repeat at the amended limits** (commit d762b948, the same build, since only documents and this test had changed): **12 of 12 passed**, with the readings below again. The blurred scene had 0.31 in 10,000 pixels over 2 at 3x, and 0.18 at 4x and in the PDF; the limit is 1.

| Scene | PNG 1x / 2x / 3x / 4x | JPEG 3x / 4x | PDF |
| --- | --- | --- | --- |
| stretch | 1.36 / 0.99 / 1.36 / 1.47 | 2.61 / 2.33 | 0.97 |
| fill, turned | 1.55 / 1.55 / 1.55 / 1.55 | 3.63 / 3.55 | 0.97 |
| cropped and flipped | 1.44 / 1.38 / 1.50 / 1.29 | 2.35 / 2.98 | 0.97 |
| fit | 1.38 / 0.99 / 1.38 / 1.36 | 2.69 / 2.61 | 1.36 |
| fit, blurred | 1.79 / 1.85 / **2.04** / **2.27** | 4.86 / 4.43 | **2.27** |
| tile | 1.29 / 0.99 / 1.29 / 0.99 | 4.94 / 4.78 | 0.99 |

## Why the blurred scene read over 2

A probe on the same PC ([script](blur-probe.mjs.txt), [readings](blur-probe-1c83e8e1.jsonl.txt), a line per file, once for both browsers since their rows were equal) exported the scene's PNG with other fills, blurs and decodes. Worst difference in 1/255 at any scale from 1x to 4x, with the most pixels over 2 in one file:

| Fill | no blur | blur 3 | blur 6 | blur 12 |
| --- | --- | --- | --- | --- |
| 80 px image, enlarged, repaired decode | 1.38 | 1.85 | 2.27 (4) | 2.32 (4) |
| 480 px image, not enlarged, repaired decode | 1.29 | 2.07 (2) | 1.86 | 2.47 (4) |
| 480 px image, not enlarged, old decode | 1.88 | 2.07 (2) | 2.14 (2) | 2.47 (6) |
| opaque 80 px image, enlarged, either decode | 0.00 | 1.44 | 1.91 | 2.13 (4) |
| gradient of the same colours, no image | 1.64 | 1.73 | 1.92 | 2.32 (36) |
| 80 px image, enlarged, old decode (the fault) | 48.22 | 48.75 | 47.81 | 47.88 |

- A blur passes 2 with no image or decode involved: the gradient at blur 12 and 4x in 36 of 284,096 pixels (1.3 in 10,000, so A01's rule on their number does not fit larger blurs). At blur 6 the gradient does not, so rounding is the likely cause and not a proven one.
- The blurred scene itself passes 2 in 4 of 127,544 pixels at 3x and 4 of 226,438 at 4x, none by more than 0.28. Its worst pixels do not look like the fault: at 4x blue is 215 where alpha is 116, and the fault leaves no channel above the alpha. The excess goes both ways (+2.04, -2.27), and the mean error of a channel is at most 0.08 (about 22 with the fault, which puts 160,416 of the same pixels over 2).
- The script needs a bundle of the editor's source beside it as `editor-bundle.js`, which is not committed: the exports of `createEditor` and its helpers, and of `exportPng`, as the global `VS`. It held the export code from before the change, and the script sets the alpha option itself. The unblurred and blurred `fit` readings equal those of A01 above.

The contract's amendment sets 3/255 for the blurred scene, with at most one pixel in 10,000 over 2.

## A02 and the whole suite

- `pnpm test:v30-export`: 222 of 224 passed; the two failures are the blurred scene above. V71-A09 passed in both browsers with its new limit of 600 s.
- `v72-formats` with V72_OUTPUT_DIR: 46 passed in each browser. `tooling/compare-export-pdf.py`, run in the cloud container on both sets (the PC has no Python): **26 of 26 scenes pass** for Chrome and for Edge. `images` reads pixel 13.0 and block 8.9 (28.1 and 27.2 before), `text-list` 11.0 and 7.5; limits 16.
- Against the files of #733, `images.pdf`, `images.png` (40 pixels, at most 2/255) and `text.png` (5 pixels, at most 1/255 of alpha) differ. `batch.zip` differs only in its timestamps. The scene `text` holds no image, so the change does not reach it; why it moved is not known.
