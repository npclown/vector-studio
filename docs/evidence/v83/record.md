# V-83 image crop: browser evidence, 2026-12-24

Contract: [V-83](../../plans/viz-v83-image-crop-contract.md#7-acceptance-criteria), A06, A08 and A09. Functional evidence, no performance claim.

## Headed runs on the main PC

A fresh clone after install and `pnpm build`, headed Chrome and Edge. The first run was at `5f615376`. The second, at `7cf1db6a`, came after the merge of V-71's strokes (#644) and repeated `test:v30-export` only.

| Suite | Revision | Chrome | Edge |
| --- | --- | --- | --- |
| `pnpm test:v83-image-crop` (A08) | `5f615376` | 1/1 | 1/1 |
| `pnpm test:v68-instance-image` | `5f615376` | 1/1 | 1/1 |
| `pnpm test:v53-flip` | `5f615376` | 5/5 | 5/5 |
| `pnpm test:v38-rulers` | `5f615376` | 7/7 | 7/7 |
| `pnpm test:m3-next-host` | `5f615376` | 1/1 | 1/1 |
| `pnpm test:m8-next-host` | `5f615376` | 18/18 | 18/18 |
| `pnpm test:e41-next-host` (whole suite) | `5f615376` | 8/8 | 8/8 |
| `pnpm test:v30-export` | `5f615376` | 48/49 | 48/49 |
| `pnpm test:v30-export` | `7cf1db6a` | 53/53 | 53/53 |

The failure of the first run was A06's SVG comparison, 6/255 at a limit of 6: a JPEG's half-resolution colour, enlarged at different moments by the two paths, not the crop ([contract, section 11](../../plans/viz-v83-image-crop-contract.md#11-record)). With the same picture as a PNG and the same limit, the second run read 1.00/255 in both browsers, on the first draw.

**By hand**, at `5f615376` in both browsers: small JPEGs with EXIF orientations 1, 2, 3, 6 and 8 showed the faint picture turned as the one inside the shape. Orientations 4, 5 and 7 were not tried.

## Container

Headless Chromium on SwiftShader, the merge of #644 included. `V72_OUTPUT_DIR=<dir> pnpm test:v30-export` for the image and stroke scenes: 7/7. `tooling/compare-export-pdf.py`, with PDFium against the 2x PNG: `cropped-images` 14.0/255 outside its neighbourhood (limit 16), block 6.2 (limit 16). It is drawn 8 times larger and reduced, as `flipped-content` is and for the same reason; at the plain size it reads 23.0/255.

After the merge of #641 and V-78 (#650), which change the panel and the resize gesture: `pnpm test:v83-image-crop` 1/1 and `pnpm test:v68-instance-image` 1/1 in the container. NOT RUN: a headed repeat on that tree.

![Crop mode in the studio: the whole picture faint around an ellipse, with four corner handles](crop-mode.png)
