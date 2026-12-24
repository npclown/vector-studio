# V-87 record

## Main PC, 2026-12-24 (Windows, headed Chrome and Edge, `DESKTOP-DKVUSAV`)

At 6e9963e0, a fresh clone after install and build:

- **V87-A03** (`tests/gpu/v87-rounded-clip.spec.ts`): Chrome 2/2, Edge 2/2. 25 scenes at 1x and 4x against the CPU oracle, interior at most 1.00/255 (limit 2), edges at most 0.91/255 (limit 4), the same in both browsers.
- **V87-A04** (`tests/gpu/p4-clip-mask.spec.ts`): Chrome 9/9, Edge 9/9.

At 256e13ef, all suites, 264 of 264 (each browser): `test:v87-frame-corners` 8/8, `test:v84-clip-content` 5/5, `test:v83-image-crop` 1/1, `test:v53-flip` 5/5, `test:v54-copy-style` 1/1, `test:v39-styles` 5/5, `test:v62-panel-names` 5/5, `test:v37-next-host` 1/1, m1 1/1, m2 6/6, m4 5/5, m7 2/2, m8 18/18, `test:v30-export` 58/58, and the GPU specs `v87-rounded-clip` 2/2 (interior 1.00, edges 0.91 of 255) and `p4-clip-mask` 9/9. SVG against PNG at most 2.00 of 255, canvas against PNG at most 5.00.

That run showed a seam between an image and an outside border at a round corner: white of 82 on the canvas and 63 in the PNG. V87-R6, added after that run, removes it.

At d238f730, with V87-R6, 156 of 156 (each browser): `test:v87-frame-corners` 8/8, `test:v84-clip-content` 5/5, `test:v86-multiple-strokes` 1/1, `test:v30-export` 64/64. The seam is 0 on the canvas and in the PNG, as for a rounded rectangle. Canvas against PNG, of 255, the same in both browsers: plain 1.00, drop shadow 4.00, inner shadow 5.00, outside border 1.00, frame against rectangle 0.00. SVG against PNG at most 2.00.

### First draw (V87-A05)

`tooling/measure-first-draw.mjs`, main e62757a3 (before V-85, V-86 and V-87) and the branch alternating, two rounds with the server ports swapped, ten runs per side after a discarded warm-up. AMD Ryzen 7 3700X, GeForce GTX 1660 SUPER. Medians of `firstDrawn` in ms; both sides create 156 pipelines from 42 modules.

| Browser, profile | Main | f5867b0c | Main | 256e13ef |
| --- | --- | --- | --- | --- |
| Chrome, new | 1264 | 1275 (+12) | 1295 | 1284 (−11) |
| Chrome, reopened | 517 | 576 (+59) | 513 | 517 (+4) |
| Edge, new | 1287 | 1256 (−31) | 1292 | 1315 (+23) |
| Edge, reopened | 567 | 634 (+68) | 571 | 546 (−25) |

f5867b0c has the first shader code with the shorter corners, 256e13ef also the box distance in closed form. Both are inside the limit of 100 ms; at 256e13ef there is no measurable difference from main. Raw output: [f5867b0c](first-draw-f5867b0c.jsonl.txt), [256e13ef](first-draw-256e13ef.jsonl.txt).

## Cloud runs, 2026-12-24 (software GPU, Chromium)

These runs do not replace the main PC's.

- **V87-A03** (`test:v87-swiftshader`): 25 scenes at 1x and 4x against the CPU oracle, interior 0.00/255 (limit 2), edges 1.16/255 at 1x and 1.20/255 at 4x (limit 4).
- **V87-A04**: the SHA-256 of every P4 rect, mask, nesting and opacity scene at 1x and 4x is the same before and after the renderer change (3f9577c9 against the renderer commit of this branch). The throwaway spec and its hashes were not kept, so the main PC's `p4-clip-mask.spec.ts` above is the repeatable part of A04. After the shorter shader code (contract, K2's amendment of 2026-12-24) the comparison was repeated: the 176 frames that the images tests of `p4-clip-mask.spec.ts` capture at DPR 1, 1x and 4x, have the same SHA-256 each with the code of f5867b0c and with the new code (the list of them hashes to `ddd06ce842a0b5d71ae139d6725d66637809b8fd4ed46bacb0c474a51fa6675f`), and both tests pass.
- **V87-A10 and A11** (`test:v87-frame-corners`): 8/8. The printed `A05` label is the export suite's own (the SVG against the PNG, V-45), not V87-A05.

```text
A05 v87-plain: 0.00/255 at , 3.8 % excluded, draws 0.00
A10 plain, canvas against PNG: 1.00/255 at (52, 81) channel 1: 178.0 for 179.0
A05 v87-drop shadow: 3.00/255 at (201, 145) channel 2: 170.0 for 173.0, 4.5 % excluded, draws 3.00
A10 drop shadow, canvas against PNG: 5.00/255 at (194, 164) channel 0: 218.0 for 223.0
A05 v87-inner shadow: 1.00/255 at (60, 83) channel 2: 147.0 for 148.0, 4.3 % excluded, draws 1.00
A10 inner shadow, canvas against PNG: 5.00/255 at (82, 46) channel 0: 139.0 for 134.0
A05 v87-outside border: 0.00/255 at , 5.7 % excluded, draws 0.00
A10 outside border, canvas against PNG: 1.00/255 at (52, 81) channel 1: 178.0 for 179.0
A10 frame against rectangle: 0.00/255 at
A10 seam, white showing through of 255: {"png":{"corner":0,"elsewhere":0},"canvas":{"corner":0,"elsewhere":0}}
A10 seam of a rectangle: {"png":{"corner":0,"elsewhere":0},"canvas":{"corner":0,"elsewhere":0}}
```

**The seam.** In these cloud runs, before V87-R6 up to 64 of 255 showed through in the PNG and 83 on the canvas, within 1.5 units of the edge; with it nothing does, as for a rounded rectangle with the same image and border.
