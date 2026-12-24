# V-85 record: gradient fills on text

Contract: [V-85](../../plans/viz-v85-text-gradient-contract.md).

## Cloud, 2026-12-24

Linux container, no GPU: Chromium from Playwright, SwiftShader for WebGPU.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v85-swiftshader` | A4, limit 3/255 | 3 passed; worst 0.73/255 over straight, rotated, zoomed, clipped and layered text at pixel ratios 1 and 1.5 |
| `pnpm test:v85-text-gradient` (headless smoke) | A7, PNG export, limit 6/255 | 3 passed; worst 0.99/255 |
| The same spec with SwiftShader WebGPU, before the review fixes | A7, studio canvas | passed; canvas worst 0.50/255 |
| `pnpm test:v30-export -g V85` (headless smoke) | A7, SVG against PNG with V-30's limits | 1 passed |
| `pnpm test:m8-next-host -g A14` (headless smoke) | A7, Tab order | 18 passed |
| v49, v54, v70 and v77 specs (headless smoke), before the review fixes | A7 | all passed; v77 again after them |
| `pnpm test:v39-styles` (headless smoke) | A7 | passes, with one existing intermittent failure: line 237 (focus back on the Fill style button after Escape) failed 3 of 15 runs here and 3 of 20 on `origin/main` at 261352d |

## Main PC

NOT RUN yet: the headed Chrome and Edge specs of A7, A4 on a GPU, and the first-draw timing of A8.
