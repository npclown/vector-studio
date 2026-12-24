# V-87 record

## Main PC, 2026-12-24 (Windows, headed Chrome and Edge, `DESKTOP-DKVUSAV`)

At 6e9963e0, a fresh clone after install and build:

- **V87-A03** (`tests/gpu/v87-rounded-clip.spec.ts`): Chrome 2/2, Edge 2/2. 25 scenes at 1x and 4x against the CPU oracle, interior at most 1.00/255 (limit 2), edges at most 0.91/255 (limit 4), the same in both browsers.
- **V87-A04** (`tests/gpu/p4-clip-mask.spec.ts`): Chrome 9/9, Edge 9/9.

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
A05 v87-outside border: 0.00/255 at , 6.0 % excluded, draws 0.00
A10 outside border, canvas against PNG: 5.00/255 at (108, 159) channel 1: 5.0 for 0.0
A10 frame against rectangle: 0.00/255 at
A10 seam, white showing through of 255: {"png":{"corner":64,"elsewhere":0},"canvas":{"corner":83,"elsewhere":0}}
```

**The seam** (contract section 9). In a frame without a fill, whose image covers its whole box and whose border lies outside, the white board behind shows through the antialiased line between image and border along a round corner: at most 64 of 255 in the PNG and 83 of 255 on the canvas, within 1.5 units of the edge and nowhere else. A frame with a fill shows its own fill there.
