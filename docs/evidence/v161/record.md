# V-161 record: justified text, links, run letter spacing, px line height

Contract: [V-161](../../plans/viz-v161-text-justify-links-spacing-contract.md).

## U1 (justify), cloud, 2026-12-29 KST

Linux container, no GPU, on main 1addbae5. The browser suites were run with Node 22.24.0; the unit suite and the last run of `test:v161-text` with the pinned 24.22.1, after main cf7130ca was merged.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v161-main-texts.test.ts` | A01 | 40 texts of the M6a, V-70, V-112 and V-115 unit tests: bytes, port requests, placed layouts and SVG equal those written on main 1addbae5 before the change (`main-1addbae5-texts.json`) |
| `tests/unit/v161-justify.test.ts` | A02, A03, A05, A14 (the declaration) | 17 passed; A03 runs 200 seeded texts |
| `pnpm test:v161-text`, headless project (the export is read, the canvas is not) | A04 | 1 passed |
| The same spec on SwiftShader, which draws the canvas (temporary config, not committed) | A04 with the canvas | 1 passed; the picture below |
| `pnpm test:v160-copy-as-css v160-drawn`, headless | A14 (the words in Chromium), V160-A3 to A5 | 4 passed |
| `pnpm test:v115-text-case-spacing`, `test:v70-text-formatting`, `test:v152-spacing-units`, headless | A16 | 4, 6 and 6 passed |
| `pnpm run test:unit` (`vitest run`) | A16 | 12,348 passed, 20 skipped, 0 failed (with Node 22 one pinned hash, `p3-b0r-identity.test.ts`, differs, on main too) |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A16 | passed |

![Three justified paragraphs in the studio: the wrapped lines reach both edges of the box, the last line of each paragraph does not](u1-justified.png)

Independent code review at 5b431454: READY WITH FOLLOW-UPS, applied.

## U1 (justify), main PC, headed Chrome and Edge, 2026-12-29 KST

At 48dfbbc4, 23:20:12 to 23:29:21 KST, on a fresh clone, as reported by the main PC's session: 112 passed, 0 failed, no repeats. The PC was locked. Differences from the commit: port 4196 instead of 4194 (m6b keeps 4189), `--trace off`, `--grep-invert` for the clipboard tests below.

| Check | Chrome / Edge |
| --- | --- |
| `pnpm test:v161-text` | 1 / 1 |
| `pnpm test:m6b-next-host` | 17 / 17 |
| `pnpm test:m8-next-host`, with `M8_N3_BASELINE` | 18 / 18 |
| `pnpm test:v70-text-formatting` | 6 / 6 |
| `pnpm test:v115-text-case-spacing` | 4 / 4 |
| `pnpm test:v152-spacing-units` | 6 / 6 |
| `pnpm test:v160-copy-as-css` | 4 / 4 |

V161-A04 compared both the canvas and the exported picture in these runs. Its loop passes over a missing picture, but `canvasPixels` (`tests/support/text-style-page.ts`) gives none only in the headless project named `smoke`; in the projects `chrome` and `edge` a canvas that cannot be read throws, and the export always gives a picture or throws.

NOT RUN, owed on the unlocked PC, since they use the system clipboard: "M6b-A13: real keys follow rules 1 to 6, Tab keeps focus, the clipboard chords run", "M6b-A13: a DOM paste of text/plain with HTML reads the plain text, in and outside edit mode" and "V160-A6 the canvas menu, a layer row and the search copy layers as CSS". Also owed: the user's hand check.

## U2 (links), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, on main 74dde1c3. Browser suites ran headless in the pinned Chromium.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v161-main-texts.test.ts`, fixture unchanged | A01 | passed: 40 texts without a link give the bytes, port requests, layouts and SVG of main 1addbae5 |
| `tests/unit/v161-links.test.ts` | A02, A06, A14, A15, K1, K6, K7 | 28 passed; the address rule against 7 valid and 51 other values, in the reader, in an instance override and in the four commands |
| `pnpm test:v161-text`, headless project | A07 | 5 passed (and A04, 1 passed) |
| The same specs on SwiftShader, which draws the canvas (temporary config, not committed) | A04, A07 | 6 passed; the picture below |
| `pnpm test:m8-next-host` (its Tab walk now has the Link field), `test:m6b-next-host`, `test:v70-text-formatting`, `test:v115-text-case-spacing`, `test:v152-spacing-units`, `test:v160-copy-as-css`, headless | A16 | 18, 19, 6, 4, 6 and 5 passed |
| `pnpm run test:unit` (`vitest run`) | A16 | 12,373 passed, 20 skipped, 0 failed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A16 | passed |

![The Link field of the Text section: left, a linked text with its Open link; right, the sentence under a refused text](u2-link-field.png)

The field shows "mixed" in lower case for characters with different links, the word every panel field uses; K6 writes "Mixed". `svgToFragment` reads the words of our own exported links, and of other files' `<a>`, and drops the address (section 7).

NOT RUN: headed Chrome and Edge, and following a link from "Open" (the spec reads its attributes; the user's hand check opens one).

Independent code review at 55c2e0ef: READY WITH FOLLOW-UPS, applied (contract, section 12). After the fixes: `tests/unit` files of V-161, V-152, V-92, V-146, V-122 (nested), V-49, V-70, V-115, M8 and M6a, 1,260 passed; `test:v161-text` 6 and `test:v152-spacing-units` 6 passed; `lint`, `format:check`, `typecheck`, `build` passed. The whole unit suite then ran in CI only.

## U2 (links), main PC, headed Chrome and Edge, 2026-12-30 KST

At fd9cbf25, 00:29:33 to 00:38:46 KST, on a fresh clone with a frozen install and `pnpm build`, as reported by the main PC's session: 122 passed, 0 failed, first attempt. Differences from the commit: port 4196 instead of 4194 (m6b keeps 4189), `--trace off`, `M8_N3_BASELINE` set, `--grep-invert` for the clipboard tests below.

| Check | Chrome / Edge |
| --- | --- |
| `pnpm test:v161-text` | 6 / 6 |
| `pnpm test:m6b-next-host` | 17 / 17 |
| `pnpm test:m8-next-host` | 18 / 18 |
| `pnpm test:v70-text-formatting` | 6 / 6 |
| `pnpm test:v115-text-case-spacing` | 4 / 4 |
| `pnpm test:v152-spacing-units` | 6 / 6 |
| `pnpm test:v160-copy-as-css` | 4 / 4 |

In the pictures of a refused text the panel's right edge is cut by about a scrollbar's width. That is the picture, not the page: measured with visible scrollbars in headless Chromium, the panel has no overflow and the field and "Open" keep their places when the sentence appears.

NOT RUN, owed on the unlocked PC, since they use the system clipboard: the same two M6b-A13 tests and V160-A6 as for U1. Also owed: the user's hand check.

The run was at fd9cbf25. The branch then joined main 72a367ff (V-162 T1) at 23df929c, where the only product line of U2 that changed is the colour of the sentence under a refused link (`#b00` to `var(--vs-danger, #c4302b)`), so the coordinator took the run as covering it. In headless Chromium at 23df929c `test:v162-theme` 25 and `test:v161-text` 6 passed. NOT RUN: `test:v162-theme` on Windows with the Link row; it runs with V-162 T2.

## U3 (letter spacing of a part), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, on main 4db81390. Browser suites ran headless in the pinned Chromium.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v161-main-texts.test.ts`, fixture unchanged | A01 | passed: 40 texts without the key give the bytes, port requests, layouts and SVG of main 1addbae5 |
| `tests/unit/v161-run-spacing.test.ts` | A02, A09, A14, A15, R6, R7 | 24 passed |
| `pnpm test:v161-text`, headless project | A08 (the port), A10 | 9 passed, 1 skipped (the flowed DOM reference needs a drawn canvas) |
| The same specs on SwiftShader, which draws the canvas (temporary config, not committed) | A08, A10 | 10 passed; against the flowed DOM the clusters differ by at most 0.02 px in x and 0.73 px in the baseline, on 4 lines |
| `test:m6c-next-host` on SwiftShader (temporary flags): the DOM reference this unit changed | A16 | 27 passed; with the committed smoke flags the renderer does not start in this container and 23 of 27 fail |
| `test:m6a-next-host`, `test:m6b-next-host`, `test:v70-text-formatting`, `test:v115-text-case-spacing`, `test:v152-spacing-units`, `test:v160-copy-as-css`, `test:v162-theme`, headless | A16 | 11 (2 skipped), 19, 6, 4, 6, 5 and 25 passed |
| `test:m8-next-host`, headless | A16 | 16 of 18 passed; the other 2 (one test, two window sizes) left text edit mode through "Letter spacing", which now stays in it (R6), and passed once the test used "Line height" |
| `test:v92-number-fields`, headless | A16 | 9 of 10 passed; the other typed `?` as a refused text into the Link field of U2, which takes it as `https://?` (K6), and passed once it typed `/?` there |
| `pnpm run test:unit` (`vitest run`) | A16 | 12,430 passed, 20 skipped, 1 failed: a wrong fixture in the new file, corrected, after which the file passed; the whole suite then runs in CI |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A16 | passed |

![The word "spaced" selected in a text and given 30 % letter spacing in the Text section; the words around it keep theirs](u3-letter-spacing-of-a-part.png)

The baseline limit of A08's comparison is 1.5 px, since the browser rounds line metrics to whole px and the port does not (M6c contract, section 1.2). The black page is the software renderer's picture of a page without a colour.

NOT RUN: headed Chrome and Edge.

Independent code review at c2163f39: READY WITH FOLLOW-UPS, applied (contract, section 12). After the fixes, headless: `test:v161-text` 9 (1 skipped), `test:m8-next-host` 18, `test:v92-number-fields` 10, `test:v70-text-formatting` 6, `test:v115-text-case-spacing` 4 and `test:v152-spacing-units` 6 passed; the unit files of V-161, V-92, V-146, V-152 and the M8 property panel, 347 passed; `build` passed. The fixes were not reviewed again.

The branch then joined main 0f0d9344 (V-162 L1). Only the unit button of the spacing field needed merging by hand (its words now come from the catalogues); U3 adds no word. After it, headless: `test:v161-text` 9 (1 skipped), `test:v152-spacing-units` 6, `test:v162-theme` 28 and `test:m8-next-host` 18 passed; the unit files of V-161, V-162, V-92, V-146, V-152 and M8, 569 passed; `format:check`, `lint`, `typecheck` and `build` passed.

## U3 (letter spacing of a part), main PC, headed Chrome and Edge, 2026-12-30 KST

At 405881c7, 01:53:35 to 02:18:30 KST, on a fresh clone with a frozen install, `pnpm build` and the geometry WASM, as reported by the main PC's session: 284 passed, 0 failed, first attempt. Differences from the commit: port 4196 instead of 4194 (the M6 suites keep theirs), `--trace off`, `M8_N3_BASELINE` set, `--grep-invert` for the clipboard tests below.

| Check | Chrome / Edge |
| --- | --- |
| `pnpm test:v161-text` | 10 / 10 |
| `pnpm test:m6a-next-host` | 13 / 13 |
| `pnpm test:m6b-next-host` | 17 / 17 |
| `pnpm test:m6c-next-host`, one worker, device pixel ratios 1 and 2 | 54 / 54 |
| `pnpm test:m8-next-host` | 18 / 18 |
| `pnpm test:v70-text-formatting` | 6 / 6 |
| `pnpm test:v92-number-fields` | 10 / 10 |
| `pnpm test:v115-text-case-spacing` | 4 / 4 |
| `pnpm test:v152-spacing-units` | 6 / 6 |
| `pnpm test:v160-copy-as-css` | 4 / 4 |

NOT RUN, owed on the unlocked PC, since they use the system clipboard: the same two M6b-A13 tests and V160-A6 as for U1 and U2. Also owed: the user's hand check. The run was before the join with main 0f0d9344, which changed no product line of U3 but the source of the unit button's words.

## U4 (line height in px), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, on main 36fccc11. Browser suites ran headless in the pinned Chromium.

| Check | Criterion | Result |
| --- | --- | --- |
| `tests/unit/v161-main-texts.test.ts`, fixture unchanged | A01 | passed: 40 texts without the key give the bytes, port requests, layouts and SVG of main 1addbae5 |
| `tests/unit/v161-line-height-px.test.ts` | A02, A11 (without probes, extent bound), A12, A14, A15, H3, H5 | 24 passed |
| `pnpm test:v161-text`, headless project | A11 (the port, device pixel ratios 1 and 2), A13 | 14 passed, 2 skipped (the flowed DOM references need a drawn canvas) |
| The same specs on SwiftShader, which draws the canvas (temporary config, not committed) | A11, A13 | 16 passed; at 24 px text in 41 px lines the clusters differ from the flowed DOM by at most 0.02 px in x and 0.19 px in the baseline, on 4 lines |
| `test:v160-copy-as-css`, headless, with the new case of the lines' places (their middles, equal to tops for one size) | A14, A16 | 6 passed |
| `test:m6c-next-host` on SwiftShader (temporary flags): the DOM reference this unit changed | A16 | 27 passed |
| `test:m6a-next-host`, `test:m6b-next-host`, `test:m8-next-host`, `test:v70-text-formatting`, `test:v115-text-case-spacing`, `test:v152-spacing-units`, headless | A16 | 11 (2 skipped), 19, 18, 6, 4 and 6 passed |
| `test:v92-number-fields`, `test:v39-styles`, `test:v150-label-drag`, `test:v157-paste-tables`, `test:v162-theme`, headless | | 10, 14, 26, 3 and 28 passed |
| `test:v146-panel-layout`, headless | | 24 of 28 passed; the other 4 (V146-A9 and A10, two scrollbar kinds) fail with the same heights on main 36fccc11, so not by this unit: the text panel is 858.94 px high, ratio 0.816 against 0.7905, and its Text section 0.834 against 0.82. A known failure on main since the Link row of U2 (#801), confirmed headed on the main PC, as its session reported: the Text section grew from 415.25 to 462.83 px (limit 455.3), the panel from 814.14 to 861.72 px (limit 834.6). V-163 mends it after this unit |
| `pnpm run test:unit` | A16 | 12,498 passed, 20 skipped, 1 failed: the source check `m9-u1-text-field` named the lines of `TextField` this unit changed; updated, after which the file passed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `build` | A16 | passed |

![Two texts of 18 and 44 px words. The left one has a line height of 120 percent and lines of unequal height; the right one, selected, has 44 px in the Line height field and lines of one height](u4-line-height-in-px.png)

The limit of section 10 on close lines is confirmed with the real port: a 48 px text with an empty line and wrapped lines keeps the same line breaks and distinct lines at 30, 10, 1 and 0.1 px a line. The baselines of a line that mixes sizes are compared with a value computed from the font's ascent and descent alone.

NOT RUN: headed Chrome and Edge.

Independent code review at 3a4175cc: READY WITH FOLLOW-UPS, nits only, applied (contract, section 12). They changed one test and documents, no product code; `v161-line-height-px` 24 passed after them. The fixes were not reviewed again.

The branch then joined main 2c634614 (V-162 L2). Two conflicts, both by hand: the import lines of `tests/unit/v162-words.test.ts` and the neighbouring rows of the track table; no product line of U4 changed, and L2 changes only where words come from. After it, headless: `test:v161-text` 14 (2 skipped), `test:v152-spacing-units` 6 and `test:m8-next-host` 18 passed. `test:v162-theme` passed 29 of 29 run alone; beside two other suites one test of L2 (words.spec.ts, the lists and their menus) timed out, because the submenu opened by hover over the item it was about to press. The unit files of V-161, V-162, V-92, V-102, V-146, V-152 and M8, 625 passed; `format:check`, `lint`, `typecheck` and `build` passed.

## U4 (line height in px), main PC, headed Chrome and Edge, 2026-12-30 KST

At 1aa19ca1, 03:36:09 to 04:03:38 KST, on a fresh clone with a frozen install, `pnpm build` and the geometry WASM, as reported by the main PC's session: 322 passed, 4 failed. The four are V146-A9 and V146-A10 in both browsers, the known failure on main named above. Differences from the commit: port 4196 instead of 4194 (the M6 suites keep theirs), `--trace off`, `M8_N3_BASELINE` set, `--grep-invert` for the clipboard tests below.

| Check | Chrome / Edge |
| --- | --- |
| `pnpm test:v161-text` | 16 / 16 |
| `pnpm test:m6a-next-host` | 13 / 13 |
| `pnpm test:m6b-next-host` | 17 / 17 |
| `pnpm test:m6c-next-host`, one worker, device pixel ratios 1 and 2 | 54 / 54 |
| `pnpm test:m8-next-host` | 18 / 18 |
| `pnpm test:v70-text-formatting` | 6 / 6 |
| `pnpm test:v92-number-fields` | 10 / 10 |
| `pnpm test:v115-text-case-spacing` | 4 / 4 |
| `pnpm test:v152-spacing-units` | 6 / 6 |
| `pnpm test:v160-copy-as-css` | 5 / 5 |
| `pnpm test:v146-panel-layout` | 12 / 12, 2 / 2 failed: a text's panel 861.72 px, ratio 0.8161, limit 0.7905; its Text section 0.8336, limit 0.82; the same heights as main |

NOT RUN, owed on the unlocked PC, since they use the system clipboard: the same two M6b-A13 tests and V160-A6 as for U1 to U3. Also owed: the user's hand check. The run was before the join with main 2c634614.

## V-163 (the link button), cloud, 2026-12-30 KST

Linux container, no GPU, Node 24.22.1, on main 54af93f2. Browser suites ran headless in the pinned Chromium 1243.

| Check | Criterion | Result |
| --- | --- | --- |
| `pnpm test:v146-panel-layout`, overlay and classic scrollbar, limits and base heights unchanged | A17, V146-A9, A10, V149-A08 | 28 of 28 passed (24 of 28 on main). Text section 0.748 of its base (limit 0.82, 0.834 on main); a text's panel 811.36 px, 0.771 (limits 0.84 and 0.7905, 0.816 on main); frame with auto layout, which main's failing test never reached, 0.806 and 0.773 (limits 0.85 and 0.821); rectangle 0.722; rectangle with a stroke 0.737 |
| `pnpm test:v161-text`, with the new `v163-link-button.spec.ts` | A17, A07 | 21 passed, 2 skipped (they need a drawn canvas) |
| `pnpm test:v92-number-fields`; its test of refused texts now names Link | A17 | 10 passed |
| `test:v57-canvas-focus`, `test:v62-panel-names`, `test:v162-theme`, `test:m8-next-host` | A17 | 21, 6, 29 and 18 passed |
| `test:m6b-next-host`, `test:v39-styles`, `test:v69-font-list`, `test:v70-text-formatting`, `test:v85-text-gradient`, `test:v115-text-case-spacing`, `test:v149-colour-picker`, `test:v150-label-drag`, `test:v152-spacing-units`, `test:v160-copy-as-css` | A16 | 19, 14, 16 (1 skipped), 6, 3, 4, 40 (1 skipped), 26, 6 and 6 passed |
| `pnpm run check` (format, lint, typecheck, unit tests, boundaries) and `pnpm build` | A16 | passed; unit tests: 12,513 passed, 20 skipped |

`tests/v162-theme/light-colours.json` is U2's renumbering undone: only paths changed, no colour.

Independent code review at 58de3c5e: READY WITH FOLLOW-UPS, no blocking finding. Applied: tests of the keys in text edit mode and of a button that is off beside a row that shows, the row marked as opened only after the link is really gone, and this record's gaps. After them `test:v161-text`, `test:v146-panel-layout` and `test:v160-copy-as-css` ran again, with the unit files of V-92, V-146, V-161, V-162 and M8 (563 passed); the other rows are of 58de3c5e. The fixes were not reviewed again. Kept: when the host's own code removes a link while its field has the focus, the row goes and the focus is nowhere until the next press; Tab from a linked field that was just emptied loses the focus as since U2, because "Open" goes.

![The Text section of a text without a link: closed with the link button at the end of the style buttons, and with the field opened by it](v163-link-button.png)

NOT RUN here: headed Chrome and Edge (next section), and the clipboard tests named under U4 (two M6b-A13, V160-A6).

The branch then joined main 31e58b01 (V-162 L3). One conflict, neighbouring rows of the track table. L3's test keeps the prefix `text.` for the words of the shortcut list, so the button's message key became `link.button`; its words did not change. After it: 12,522 unit tests passed (20 skipped), `test:v161-text` 21 (2 skipped) and `test:v162-theme` 30 passed, with `format:check`, `lint`, `typecheck` and `build`; `test:v162-theme` ran before the key's change.

## V-163 (the link button), main PC, headed Chrome and Edge, 2026-12-30 KST

At 6ae7eeee, 05:02:34 to 05:18:19 KST, on a fresh clone with a frozen install, `pnpm build` and the geometry WASM, as reported by the main PC's session: 316 of 316 passed at the first attempt. Differences from the commit: port 4196 instead of 4194, `--trace off`, `M8_N3_BASELINE` set, `--grep-invert` for the clipboard tests below. The run was before the join with main 31e58b01.

| Check | Chrome / Edge |
| --- | --- |
| `pnpm test:v146-panel-layout` | 14 / 14 |
| `pnpm test:v161-text` | 23 / 23 |
| `pnpm test:v92-number-fields` | 10 / 10 |
| `pnpm test:v57-canvas-focus` | 21 / 21 |
| `pnpm test:v62-panel-names` | 5 / 5 |
| `pnpm test:v162-theme` | 29 / 29 |
| `pnpm test:m8-next-host` | 18 / 18 |
| `pnpm test:m6b-next-host` | 17 / 17 |
| `pnpm test:v70-text-formatting` | 6 / 6 |
| `pnpm test:v115-text-case-spacing` | 4 / 4 |
| `pnpm test:v152-spacing-units` | 6 / 6 |
| `pnpm test:v160-copy-as-css` | 5 / 5 |

Heights, the same in both browsers: Text section 0.748 (limit 0.82); a text's panel 814.14 px, 0.771 (0.7905); frame with auto layout 1,222.78 px, 0.806 without "Selection colours" (0.821); rectangle 706.19 px, 0.723 (0.743); rectangle with a stroke 1,010.89 px, 0.738 (0.7695).

NOT RUN, owed on the unlocked PC, since they use the system clipboard: two M6b-A13 tests and V160-A6. Also owed: the user's hand check.
