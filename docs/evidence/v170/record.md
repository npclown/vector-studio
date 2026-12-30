# V-170 record: corner smoothing, rounded polygons and stars

Contract: [V-170](../../plans/viz-v170-corner-smoothing-rounded-polygons-contract.md).

## U1 (format, outline, drawing, hits, exports, copied CSS), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 24.22.1, on main 2dc998e3.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v170-corner-smoothing.test.ts` | A01, A06 | 13 passed |
| `tests/unit/v170-box-outline.test.ts`: sections G2, G3 and G5 written a second time from the contract's text and compared over 4,000 seeded boxes; 20,000 boxes for short, reversed and noise pieces; the four committed outlines of `tests/fixtures/v170/box-outlines.json` | A02 | 12 passed; widest gap between 0.032 and 0.033 of the radius, between 0.012 and 0.0126 at 0.6 |
| `tests/unit/v170-corner-scene.test.ts` | A03, A07 | 20 passed |
| `tests/unit/v168-baseline.test.ts` (digests of the scenes and export scenes of every earlier committed document), `tests/unit/v135-paint-sets.test.ts` (`MOST_CHARACTERS`, pipeline totals), both unchanged | A03 | passed |
| `git diff --stat 2dc998e3 -- packages/contracts packages/renderer-core packages/renderer-webgpu packages/geometry-wasm` | A03 | empty |
| `tests/geometry/v170-corners-kernel.test.ts` on the kernel built here with Rust 1.94.1: fill, and strokes of 2 units centred, inside and outside with each join, at four sizes and three tolerances | A04 | 4 passed, no refusal |
| `tests/unit/v170-corner-readers.test.ts` | A05 | 21 passed |
