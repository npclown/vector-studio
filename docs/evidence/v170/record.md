# V-170 record: corner smoothing, rounded polygons and stars

Contract: [V-170](../../plans/viz-v170-corner-smoothing-rounded-polygons-contract.md).

## U1 (format, outline, drawing, hits, exports, copied CSS), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 24.22.1, on main 2dc998e3; synced with main 5e2ffa93 (V-169 U2) after the review.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v170-corner-smoothing.test.ts` | A01, A06 | 13 passed |
| `tests/unit/v170-box-outline.test.ts`: sections G2, G3 and G5 written a second time from the contract's text and compared over 4,000 seeded boxes; 20,000 boxes for short, reversed and noise pieces; the four committed outlines of `tests/fixtures/v170/box-outlines.json` | A02 | 13 passed; widest gap between 0.032 and 0.033 of the radius, between 0.012 and 0.0126 at 0.6 |
| `tests/unit/v170-corner-scene.test.ts` | A03, A07 | 20 passed |
| `tests/unit/v168-baseline.test.ts` (digests of the scenes and export scenes of every earlier committed document), `tests/unit/v135-paint-sets.test.ts` (`MOST_CHARACTERS`, pipeline totals), both unchanged | A03 | passed |
| `git diff --stat 2dc998e3 -- packages/contracts packages/renderer-core packages/renderer-webgpu packages/geometry-wasm` | A03 | empty |
| `tests/geometry/v170-corners-kernel.test.ts` on the kernel built here with Rust 1.94.1: fill, and strokes of 2 units centred, inside and outside with each join, at four sizes and three tolerances | A04 | 4 passed, no refusal |
| `tests/unit/v170-corner-readers.test.ts` | A05 | 21 passed |
| `test:v170-corners`, headless on SwiftShader | A08 | 4 passed ([plain](u1-plain.png), [smoothed](u1-smooth.png), [frame with a child](u1-frame-child.png)) |
| `test:v71-stroke-position`, `test:v87-frame-corners`, `test:v109-shadow-spread`, `test:v131-shapes`, `test:v160-copy-as-css`, `test:v167-stroke-sides`, `test:m8-next-host`, headless, before the sync | A09 | 1, 8, 28, 5, 7, 6 and 18 passed |
| `test:v30-export`, headless, before the sync | A09 | 125 passed, 6 failed: V45-A03/A05 (five scenes) and V45-A05b, the six that the [V-168 record](../v168/record.md) names as failing in this kind of container and passing on the main PC |
| `test:v107-corner-handles`, headless, before the sync | A09 | the rectangle's case passed; the frame's failed, see below |
| `vitest run`, the whole unit suite, after the sync | A09 | 13,531 passed, 20 skipped; "V157-A04" ran over its 5 s limit while two halves of the suite ran at once, and passed alone |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build`, after the sync | A09 | passed |
| [observations.json](observations.json) | A09b | FUNCTIONAL, no threshold: first frame 235 to 270 ms with 1,000 plain rounded rectangles and 476 to 523 ms with 1,000 smoothed ones; median step of a pan 115 to 124 ms and 231 to 240 ms, three runs each on SwiftShader |

The frame's case of `test:v107-corner-handles` waits 5 s for a red pixel after its first picture, and here that picture takes longer. Eight runs each, beside another suite: 8 failed at the parent commit 2dc998e3 and 6 with U1, all at that line. With 60 s in a temporary copy of the test, 4 of 4 passed with U1. The test is unchanged.

The first run of the new tests found that `FORMAT_REVISION` had stayed at 24 beside the new entry 25, so that a saved smoothed layer was refused on loading; corrected before the first commit.

### Second sync, with V-169 U3 (#832, 3ad7b32a)

Three conflicts, none in behavior: neighbouring import lines in `export-css.ts`, the track's rows and the amendment lines of V-160's contract. `expansion.ts` merged by itself: V-169 U3 reads boxes, strokes and baselines there, never the corners. After it `vitest run` in two shards: 13,554 passed, 20 skipped; `build`, `typecheck`, `lint`, `format:check` and `check:boundaries` passed; `test:v170-corners` headless: 4 passed.

### Review

The independent code review at 77123d3 was READY WITH FOLLOW-UPS, with no blocking finding. Its own model of section 4 agreed with `boxOutline` over 120,000 boxes within 5.5e-16 of the larger side, and the kernel refused none of 9,762 seeded outlines. Applied: a test of G2's upper threshold, which no test noticed when it was taken out; the exceptions of K4 in `docs/requirements.md`; a pointer in the V-167 contract; the copied style's sentence.

### Main PC

Headed Chrome and Edge at b50ce698 (before the second sync), in a fresh clone, 2026-12-31 03:46 to 04:23 KST: 418 of 418 passed, no test repeated.

| Suite | Chrome + Edge |
| --- | --- |
| `test:v170-corners` | 4 + 4 |
| `test:v30-export` | 131 + 131, with the six V-45 tests that fail in the cloud |
| `test:v71-stroke-position` | 1 + 1 |
| `test:v87-frame-corners` | 8 + 8 |
| `test:v107-corner-handles` | 2 + 2, with the frame's case |
| `test:v109-shadow-spread` | 28 + 28 |
| `test:v131-shapes` | 5 + 5 |
| `test:v160-copy-as-css` without V160-A6 | 6 + 6 |
| `test:v167-stroke-sides` | 6 + 6 |
| `test:m8-next-host` with the baseline | 18 + 18 |

It ran on ports 4196, 4217 and 4231, with `--trace off` and the geometry WASM of the main checkout. The suites where V-169 U3 and this unit meet (`v170-corners`, `v169-layout-options`, `v124-instance-layout`, `v160-copy-as-css` without V160-A6) run again at the synced head 29957e31 before the merge; their counts are in the description of [#833](https://github.com/npclown/vector-studio/pull/833).

NOT RUN: V160-A6, which writes to the system clipboard and waits for the user's yes (it passed headless in the cloud); the observation of A09b, which the contract asks for in the cloud only.

Nothing on screen changes in this unit, so there is no hand check: the controls are U3.

## U2 (corner radius of polygons and stars), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 24.22.1. Written on U1's branch at b50ce698, then moved onto U1 with V-169 U3 (a3032813, whose tree is that of main fc96258c); "after the move" says which runs are of the moved code.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v170-shape-radius.test.ts` | A10, A12, A13 | 25 passed, after the review |
| `tests/unit/v170-rounded-shapes.test.ts`: P3 written a second time from the contract's text and compared with `rounded`; 20,000 polygons and 20,000 stars on their grids; the five committed outlines of `tests/fixtures/v170/rounded-shapes.json` | A11 | passed, after the move |
| `tests/unit/v170-shape-radius-random.test.ts`: 1,000 seeded sequences of all document commands, with undo and redo | A12 | passed, after the move |
| `tests/unit/v131-shape-random.test.ts` as it was, before its command table moved to `tests/support/v131-random.ts`, and after | A12 | passed both times |
| `tests/unit/v114-star-panel.test.ts` | A13 (T2) | passed, after the move |
| `tests/geometry/v170-rounded-kernel.test.ts` and V-131's kernel file, on the kernel built here with Rust 1.94.1 | A13 | 30 passed, no refusal |
| Each of the four places of P4 (the step in `finish`, the step in `layOut`, both kinds of expansion copies) taken out alone | A12 | tests fail each time |
| `test:v108-scale-tool`, `test:v110-star-tool`, `test:v131-shapes`, `test:m8-next-host`, `test:v170-corners`, `test:v121-newer-documents`, headless on SwiftShader, after the move | A09 | 2, 1, 5, 18, 4 and 4 passed |
| `vitest run`, the whole unit suite in two shards, after the move | A09 | 13,595 passed, 20 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build`, after the move | A09 | passed |
| `git diff --stat fc96258c -- packages/contracts packages/renderer-core packages/renderer-webgpu packages/geometry-wasm` | K5 | empty |

V-114 has no browser suite; its panel's test is the unit file above.

### Review

The independent code review at c574583 was READY WITH FOLLOW-UPS, with no blocking finding. Its own model of P3 agreed with `rounded` over 60,000 seeded shapes (no verb differed, widest gap 4e-11). 4,000 random commands without the keys gave the same documents and scenes as the base, and 700 random handle drags left every rounded polygon and copy in step. Applied: tests for three faults that no test noticed (a radius changed between two values that draw alike, an equal recipe sent again, an instance that differs from its component in height only), stricter tests of a star in an instance and of a radius that is not finite, two clauses in `docs/requirements.md` and `docs/host-api.md`, and one computation of the outline less for each polygon written. After it the unit files of V-131 and V-170, `build`, `typecheck`, `lint` and `format:check` passed; the whole unit suite runs in CI.

### Main PC

Headed Chrome and Edge at 9fc49ed9, in a fresh clone, 2026-12-31 05:06 to 05:33 KST: 330 of 330 passed, no test repeated. Later heads change documents only.

| Suite | Chrome + Edge |
| --- | --- |
| `test:v170-corners` | 4 + 4 |
| `test:v131-shapes` | 5 + 5 |
| `test:v110-star-tool` | 1 + 1 |
| `test:v108-scale-tool` | 2 + 2 |
| `test:v121-newer-documents` | 4 + 4 |
| `test:m8-next-host` with the baseline | 18 + 18 |
| `test:v30-export` | 131 + 131 |

It ran on port 4196 (V-110 on 4233, V-121 on 4241), with `--trace off` and the geometry WASM of the main checkout, while the PC was locked. No suite touches the system clipboard. An earlier version of this section and the track's row named this run while it was still going, before its counts were in.

No browser test covers the radius of a polygon or a star yet: these suites show that nothing else moved, and A10 to A13 rest on the unit and geometry tests above. A browser case is left to U3.

Nothing on screen changes in this unit, so there is no hand check: the controls are U3.

## U3 (the controls), cloud, 2026-12-31 KST

Linux container, 4 cores, no GPU, Node 24.22.1, written on main b898b625.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v170-corner-panel.test.ts`: what the fields show and send, in English and Korean | A14, A15 | 8 passed |
| `tests/v170-corners/v170-panel.spec.ts`, headless on SwiftShader: the button and its line, commits, calculations, arrows, range, mixed state, a drag of the name, undo steps | A14, A15 | 3 passed |
| The same file: a rectangle of 400 x 300 with radius 80 at 60 %, a triangle with radius 12 stretched from 120 x 120 to 200 x 100, a star with radius 6 (all ten corners), each drawn with the mouse and set in the panel; pixels at the corners on the canvas at 8x, after a reload and in a PNG at 4x | A16 | 3 passed ([rectangle](u3-rectangle.png), [polygon](u3-polygon.png), [star](u3-star.png)) |
| The same file: at an inner width of 239 px the heading line of "Corner radii" does not wrap or overlap, and the two fields of "Polygon" share a line with their names whole, in both languages; the section is 88.6 px high closed and 124.8 px open | A17 | 2 passed ([English](u3-en.png), [Korean](u3-ko.png)) |
| `test:v146-panel-layout`, both scrollbar kinds | A17 | 28 passed; the four panels have the ratios they had (rectangle 0.722, with a stroke 0.772, and 0.737 without "Sides"); V149-A08 is among them |
| `test:v170-corners` (U1's four cases and the eight above), `test:v87-frame-corners`, `test:v110-star-tool`, `test:v131-shapes`, `test:m8-next-host`, `test:v62-panel-names` | A09 | 12, 8, 1, 5, 18 and 6 passed |
| `test:v150-label-drag`, whose fixed list of names that can be dragged (V150-A03) now holds the polygon's "Corner radius", `test:v92-number-fields`, `test:v164-field-keys` | A09 | 26, 10 and 22 passed |
| `test:v107-corner-handles` | A09 | the rectangle's case passed; the frame's failed at the wait that U1's section describes, which fails in this container on main too and passes on the main PC |
| `test:v162-theme` | A09 | 114 passed, 8 failed, all V162-A03 "Korean fits" with one finding: the letter "W" of Transform is 13 px wide in a box of 12. This unit does not touch that label, and the test is judged with the main PC's fonts; it was not run here on the base commit |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A09 | passed |

The browser case of a polygon's and a star's radius that U2 left open is A16 above. V-114 has no browser suite; its unit file passes.

The unit suite's list of number fields (V92-A3), the aside's committed markup (V62-A3) and V-146's control list hold the new controls.

The user's hand check (A18) is `v170/hand-checks-ko.md` in the project's files, in Korean, since the studio opens in Korean on the user's PC.

Independent code review (fresh context) of ad31ce74, NOT READY with one blocking finding and none in the product code: `test:v150-label-drag` failed, since its list of draggable names lacked the polygon's new field. Fixed in the fixture. Also applied: the star's probes at all ten corners, on the canvas and in the PNG; smoothing on a frame alone; a bound radius kept by a smoothing commit; the star panel's wrapping named in the contract's record.

Left open, both older than this unit or out of the panel's reach:

- The star panel's inputs do not use the property panel's field keys (V-164), so Ctrl+Z in them after Enter undoes the field's text and not the document, and leaving the field then commits that text as a new step. The new field behaves as "Points" and "Inner ratio" do.
- A radius below what a field shows (1e-7, from a host's command) reads as 0, and typing 0 then sends nothing.

Second review (fresh context) at e7b5ebd4, after the merge of main 83184112 (#836): READY WITH FOLLOW-UPS, none blocking; its notes on this record and on the hand check are applied. It ran `test:v170-corners` (12) and `test:v150-label-drag` (26) on a build of that head, all passed. The other browser counts above come from a build made before that merge.

### U3, headed on the main PC, 2026-12-31 KST

Run by the thread that owns the PC, reported to this one: a fresh clone at d9c76f80, headed Chrome and Edge, 07:13 to 07:34 KST, 490 of 490 passed without a repeat. The counts are for each browser.

| Suite | Passed | Suite | Passed |
| --- | --- | --- | --- |
| `test:v170-corners` | 12 | `test:v62-panel-names` | 5 |
| `test:v146-panel-layout` | 14 | `test:v87-frame-corners` | 8 |
| `test:v162-theme` | 122 | `test:v107-corner-handles` | 2 |
| `test:v150-label-drag` | 26 | `test:v110-star-tool` | 1 |
| `test:v92-number-fields` | 10 | `test:v131-shapes` | 5 |
| `test:v164-field-keys` | 22 | `test:m8-next-host`, with the baseline | 18 |

The two suites with failures in the cloud, `test:v162-theme` ("Korean fits" included) and `test:v107-corner-handles`, pass there. Differences from the committed setup: port 4196 for all but `v162`, `v107` and `v110`, `--trace off`, and the geometry WASM (570,676 bytes) copied from the main checkout. The PC was locked.

After the merge of main d4338021 (V-171 U2, #839) at 1c35a155, headless in the cloud on a build of that commit: `test:v170-corners` 12, `test:v150-label-drag` 26, `test:v146-panel-layout` 28 and `test:v171-exposed-preferred` 4 passed. The headed counts at that commit are in the pull request (#837).
