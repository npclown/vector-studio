# V-167 record: a stroke width for each side of a box

Contract: [V-167](../../plans/viz-v167-stroke-sides-contract.md).

## U1 (format, drawing, hits, bounds, outlines, patches, exports, copied CSS), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, on main cc7beec8.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v167-stroke-sides.test.ts`, `v167-stroke-band.test.ts`, `v167-stroke-sides-scene.test.ts`, `v167-stroke-sides-shape.test.ts` | A01 to A05 | 184 passed |
| `tests/unit/v160-copy-as-css.test.ts`, with the cases of V167-A08 | A08 | 50 passed |
| `vitest run`, the whole unit suite, with the fixes of the first review | A10 | 13,056 passed, 20 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A10 | passed |
| `test:v71-swiftshader`, "V167-A06", 26 fixtures at two zooms | A06 | passed, every settled pixel within 2/255 ([pictures](u1-swiftshader.png)); "V71-K3c" passed beside it |
| `test:v30-export v71-stroke`, "V167-A07", PNG and SVG at 1x and 2x, and the SVG of a stroke on the bottom only | A07 | passed; worst settled difference 0.9/255 |
| `test:v30-export v72-formats` and `tooling/compare-export-pdf.py`, scene `sided-strokes` | A07 | passed; worst pixel 7.0/255, worst block 2.0/255; the other scenes passed too |
| `test:v160-copy-as-css`, headless, with the two sided layers in V160-A4 | A08 | 6 passed |
| `test:v86-multiple-strokes`, `test:v87-frame-corners`, `test:v75-outline-simplify`, `test:v53-flip`, `test:v54-copy-style`, `test:v109-shadow-spread`, `test:v39-styles`, `test:v37-next-host`, `test:m8-next-host`, headless | A10 | 1, 8, 5, 5, 1, 28, 14, 1 and 18 passed |

The first run of "V167-A07" failed on the turned box with radii of 12 and a stroke on the bottom only: pixels at the two ends of the crescent held 3 to 14 % of the stroke where the oracle expected none. The oracle calls a pixel settled when its middle and 16 points around it lie in one region, and the crescent's ends are thinner than the gaps between those points. A06 and A07 ask only for pixels more than 1 px from an edge of a region. So the oracle now tells the outside of the outer region from the hole at a corner where the band thins out to nothing, and no longer counts such a pixel as settled. The limits are unchanged, and the straight sides of width 0 are still checked for faint lines.

Main PC, headed Chrome and Edge at 432c9e8b, 2026-12-30 18:53 to 19:39 KST and shortly after for the last row, first run, 455 of 455 passed:

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/gpu/v71-stroke-position.spec.ts` with `playwright.gpu.config.ts` | A06 | 7 passed in Chrome; with `VS_GPU_EDGE=1` 7 and 7; "V167-A06" passed in both browsers |
| `test:v30-export`, with "V167-A07" | A07, A10 | 128 passed in each browser |
| `test:v71-stroke-position`, `test:v86-multiple-strokes`, `test:v87-frame-corners`, `test:v37-next-host`, `test:v39-styles`, `test:v109-shadow-spread`, `test:v75-outline-simplify`, `test:v53-flip`, `test:v54-copy-style`, `test:m8-next-host` (with `M8_N3_BASELINE`) | A10 | 1, 1, 8, 1, 14, 28, 5, 5, 1 and 18 passed in each browser |
| `test:v160-copy-as-css`, V160-A3 to A5 and V161-A14 | A08, A10 | 5 passed in each browser |
| "V160-A6" of `test:v160-copy-as-css` | A10 | NOT RUN: it uses the PC's clipboard and waits for the user's yes; it passed headless above |
| `test:v102-select-same`, for the changed key of "Select same stroke" | A10 | 2 passed in each browser |

Independent code review r1 at f4548388: NOT READY, one blocking finding. The region of the band was right (896,076 points over 5,998 boxes against the reviewer's own test of G1), but on about 30 % of boxes with fractional sizes and round corners the shared edges were not cut out, so "Outline stroke" of a stroke on one side had the size of the whole box: an arc's end was missed by a rounding of 1e-16. Applied: the end of an arc is found within 1e-12; an arc that the far side's inset cuts short is matched as a part of the outer one; two arcs that fill a side meet but for rounding; 8,000 seeded boxes with fractional sizes hold a stroke on one side to its side. "Select same stroke" compares the widths of the sides, and a box whose width is bound counts as expanding, since a mode of an instance can make its sides uneven. After these changes the unit suite, the static checks, "V167-A06", "V167-A07", scene `sided-strokes` and V160-A4 passed again; the other browser rows above are from before them.

Independent code review r2 at b8fbda8a: READY WITH FOLLOW-UPS, no blocking finding; all findings of r1 confirmed resolved, and no mismatch at about 2.5 million points over 60,000 boxes. Applied: a corner's arc is searched only for ends that can lie on it, and hit testing builds the band only for a point within its reach; a stroke thinner than a billionth of the box gives no band instead of an empty one; three texts of the contracts. After them the unit suite (13,056 passed, 20 skipped), the static checks, "V167-A06" and "V167-A07" passed again.

Nothing on screen changes in this unit, so there is no hand check: the controls are U2.

## U2 (the "Sides" menu and the four fields), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, headless Chromium on SwiftShader, on main 516316cb. The Stroke section of a rectangle in the six choices, in English and in Korean, from `V167_SHOTS=<folder> pnpm test:v167-stroke-sides` (looked at: no name or option is cut, and the four fields stand two to a line):

![The Stroke section](u2-stroke-section.png)

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v167-stroke-sides-panel.test.ts` | A09 | 30 passed |
| `test:v167-stroke-sides` | A09 | 6 passed; the pixels of the four edges were read from the drawn canvas |
| Height of the Stroke section with one stroke, read from a build of 516316cb and from this one | A09 | An ellipse 277.7 px in both; a rectangle 277.7 px, now 325.1 px, the 47.4 px of one line of menus. The same in both languages |
| `tests/unit/v146-panel-order.test.ts` and `v62-panel-aside.test.ts` with the menu in their lists, `v162-words.test.ts` with a layer on "Custom", so that every new word is read | A09, A10 | passed |
| `test:v146-panel-layout` | A10 | 28 passed, with "Custom" in the walk of the Tab key |
| `test:m8-next-host`, `test:v62-panel-names` | A10 | 18 and 6 passed |
| `test:v162-theme` | A10 | 114 passed, 8 failed: "Korean fits" finds the sign W too wide with this container's fonts, as V-162's and V-166's records say for main |
| `test:v71-stroke-position`, `test:v86-multiple-strokes`, `test:v92-number-fields`, `test:v150-label-drag` | the panel's neighbours | 1, 1, 10 and 26 passed |
| `vitest run`, the whole unit suite | A10 | 13,086 passed, 20 skipped |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A10 | passed |

Panel heights. The new line makes the panel of a stroked rectangle 47.4 px taller. The base heights of `tests/v146-panel-layout/base-heights` were not recorded again, though A10 asked for it, since every limit is a ratio to them. A rectangle with one stroke, against the base, in the cloud, with either kind of scrollbar:

| Limit | With the "Sides" line | Without it |
| --- | --- | --- |
| V146-A8, Fill and Stroke, 0.77 | 0.757, within | 0.687 |
| V146-A10, the whole panel, 0.80 | 0.772, within | 0.737 |
| V149-A08, the whole panel, 0.7695 | 0.772, OVER by 0.0024 (about 3 px of 1,053) | 0.737, within |

So V149-A08 is missed as it was written. V146-A8 and A10 are tested with the line in. V149-A08 alone is tested without it, as it leaves out "Selection colours" (V153-P6); its number is unchanged. The other three panels have no such line. "Custom" adds two more lines, which no limit covers. At the reviewed revision all three checks left the line out; they were tightened after a question by the coordinator, who then accepted the exemption of V149-A08 (추천안 자동 채택, recommended option auto-adopted, 2026-12-30). Independent review of the changes from f6985642 to bf0b9d2f: READY WITH FOLLOW-UPS, no blocking finding; applied: V-149's contract says that its criterion is exceeded, and texts.

The user's hand check for the whole item (P5) is `v167/hand-checks-ko.md` in the project files. Its steps 1 to 5 and 8 were walked through in the Korean studio of this build, headless, and gave the values it names. Step 6 was wrong at first: after step 5 the focus is in the width field, where Ctrl+D is the browser's; it now begins with a press on the rectangle, and steps 6 and 7 were then walked through too (the content of the exported file was not looked at).

Main PC, headed Chrome and Edge, 2026-12-30 20:54 to 21:11 KST, first run, nothing left out: 406 of 406 passed at 2f127c92, and `test:v146-panel-layout` again at bf0b9d2f with the changed spec, 28 of 28 (the same build: only documents and that spec differ).

| Check | Criterion | Passed in each browser |
| --- | --- | --- |
| `test:v167-stroke-sides` | A09 | 6 |
| `test:v146-panel-layout`, `test:v162-theme`, `test:v62-panel-names`, `test:m8-next-host` (with `M8_N3_BASELINE`) | A10 | 14, 122 ("Korean fits" among them), 5 and 18 |
| `test:v71-stroke-position`, `test:v86-multiple-strokes`, `test:v92-number-fields`, `test:v150-label-drag` | the panel's neighbours | 1, 1, 10 and 26 |

The heights are the same in both browsers. The "Sides" line is 48.39 px there; the Stroke section is 280.52 px for an ellipse and 328.91 px for a rectangle, in both languages. A rectangle with one stroke: V146-A8 0.760 of 0.77, within; V146-A10 0.773 of 0.80, within; V149-A08 with the line 0.773 of 0.7695, OVER by about 5 px of 1,059, and 0.738 without it.

Independent code review at f6985642: READY WITH FOLLOW-UPS, no blocking finding. It broke 18 rules one at a time in a scratch copy, and dragged "Width" out of "Custom" with a rectangle and an ellipse selected. Applied: a browser case with a rectangle and an ellipse, since nothing noticed a menu or a field that writes to the wrong layers; the height of the "Sides" line is held to that of "Cap" and "Join"; step 6 of the hand check; texts of the V-146, V-149 and V-167 contracts and of this record.
