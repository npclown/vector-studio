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

## Main PC, 2026-12-24

Windows, Ryzen 7 3700X, GeForce GTX 1660 SUPER (driver 32.0.16.1088), headed Chrome and Edge, at 4467ca6d. The merged head was not run there again: the merges of V-86 and #657 came later and were checked in the cloud only (above; after #657 the v85 and v39 specs again). The user was using the PC during both runs.

A7 and A4: 382 of 382 passed, per browser v85 3, v39-styles 5, v49 6, v54 1, v70 6, v77 3, m6b 19, m6c 54, m8 18, v30-export 56, v33 3, and the GPU specs v85 3 and E28 14. Worst distances: studio canvas 0.55/255 and PNG export 0.98/255 (limit 6), GPU spec 0.73/255 (limit 3).

A8, first drawing in ms, `tooling/measure-first-draw.mjs`, five runs per side in alternation after one discarded warm-up ([raw output](first-draw-4467ca6d.jsonl.txt); a third side measured in the same rounds, for another pull request, is left out):

| Browser | Profile | Main e62757a3, median (range) | V-85 4467ca6d, median (range) | Difference |
| --- | --- | --- | --- | --- |
| Chrome | new | 1260 (1217 to 1310) | 1291 (1259 to 1331) | +31 |
| Chrome | reopened | 510 (501 to 595) | 559 (546 to 575) | +49 |
| Edge | new | 1259 (1221 to 1344) | 1255 (1203 to 1262) | -4 |
| Edge | reopened | 550 (537 to 593) | 602 (594 to 634) | +52 |

156 pipelines and 42 shader modules on both sides. Within the limit of 100 ms, so gradient text keeps the shared pipelines. The reopened page draws about 50 ms later in both browsers, so that cost is probably real; the longer text shader is the likely cause, which was not tested.
