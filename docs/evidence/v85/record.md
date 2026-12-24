# V-85 record: gradient fills on text

Contract: [V-85](../../plans/viz-v85-text-gradient-contract.md).

## Cloud, 2026-12-24

Linux container, no GPU: Chromium from Playwright, SwiftShader for WebGPU.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v85-swiftshader` | A4, limit 3/255 | 3 passed; worst 0.73/255 over straight, rotated, zoomed, clipped and layered text at pixel ratios 1 and 1.5 |
| `pnpm test:v85-text-gradient` (headless smoke) | A7, PNG export, limit 6/255 | 3 passed; worst 0.99/255 |
| The same spec with SwiftShader WebGPU, at the revision before the implementation review | A7, studio canvas | passed; canvas worst 0.50/255 |
| `pnpm test:v30-export -g V85` (headless smoke) | A7, SVG against PNG, limit 6/255 | 3 passed; worst 1.00/255, 5 to 7 % of the picture left out as edges |
| `pnpm test:m6c-next-host`, its launch flags changed for SwiftShader WebGPU | A7, solid text pixels | 27 passed (without those flags the renderer fails here and so do 23 of them) |
| `pnpm test:m8-next-host -g A14` (headless smoke), at 4635b508 | A7, Tab order | 18 passed |
| m6b, v33, v49, v54, v70 and v77 specs (headless smoke) | A7 | 19, 3, 6, 1, 6 and 3 passed |
| `pnpm test:v39-styles` (headless smoke), at 4635b508 | A7 | 5 passed; an existing intermittent failure at line 237 (focus back on the Fill style button after Escape) was seen in 3 of 15 runs of this branch and 3 of 20 on `origin/main` at 261352d, and is fixed there by #657 |
| v85, v86, v54, v33 specs and `test:v30-export -g "V8[356]"` (headless smoke), at 4635b508 | A7 | 3, 1, 1, 3 and 5 passed |

## Main PC

NOT RUN yet: the headed Chrome and Edge specs of A7 (with the full v30 and m8 suites and the E28 GPU spec), A4 on a GPU, and the first-draw timing of A8.
