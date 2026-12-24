# V-72 development check in the container, 2026-12-24

The PDF comparison of [V72-A03](../../plans/viz-v72-export-formats-contract.md#7-acceptance-criteria) and the headless smoke run of the export specs. This is the evidence for A03. For the other browser criteria the evidence is the headed run on the reference PC.

- Environment: Linux container without a GPU, Node 24.22.1, the Playwright Chromium (headless, Canvas 2D on SwiftShader's Vulkan), `pypdfium2` 5.16.0.
- Commands: `V72_OUTPUT_DIR=<dir> M8_NEXT_HOST_CHROMIUM=<chromium> pnpm test:v30-export`, then `python tooling/compare-export-pdf.py <dir>`.
- Source: `8126b62` (the fixes of implementation review 1, `da7cf11`, merged with `main`). The flipped scenes were added, and everything was run again, after the merge of V-67 (`5e5b6534`).

## A03: PDFs drawn by PDFium against the 2x PNG

"Outside" is the largest distance of a channel from the range of its neighbourhood in the PNG, and "block" the largest difference of a 16 × 16 block's mean, both in 1/255. The limits are 8 (16 for text and images) and 16.

| Scene | Outside | Block |
| --- | --- | --- |
| clips-and-mask | 0.0 | 0.5 |
| flipped-content (drawn finer, limit 16) | 10.0 | 7.0 |
| glass-edge-opacity | 3.0 | 3.6 |
| glass-middle | 3.0 | 2.1 |
| glass-over-glass | 1.0 | 1.4 |
| glass-turned | 3.0 | 4.5 |
| gradient-hard-stop | 4.0 | 15.8 |
| gradients-linear | 4.0 | 5.2 |
| gradients-radial-stroke | 2.0 | 3.6 |
| images | 14.0 | 8.9 |
| layer-blur | 2.0 | 1.4 |
| opacity-and-blend | 1.0 | 1.0 |
| shadow-over-blend | 1.4 | 1.0 |
| shadows | 1.0 | 5.6 |
| strokes | 0.0 | 2.4 |
| text | 15.0 | 11.2 |

## Smoke run

- A01: flat blocks within 4.00/255 at 1x and 2x; block means within 8.96/255 (1x) and 11.13/255 (2x).
- A06: the ten glass scenes within 5.00/255, at most 10.4 % of an image excluded.
- V-45's specs pass. `inner-shadow-2-sigma` first read 7/255 in some runs although its PNG and SVG were byte-identical to those of `main`: the spec took the picture of the SVG before Chromium's final frame. The wait went from 500 to 1,500 ms, after which it read 1/255 each time.

## Not checked

PDF viewers other than PDFium, and printing.
