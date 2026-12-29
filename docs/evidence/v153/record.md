# V-153 record: the colours of the selection

Contract: [V-153](../../plans/viz-v153-selection-colours-contract.md).

## U1, cloud, 2026-12-29 KST

Linux container, no GPU, Node 24.22.1, base main 470cdfc2 (the contract, [#777](https://github.com/npclown/vector-studio/pull/777)).

| Check | Criterion | Result |
| --- | --- | --- |
| `v153-selection-colours.test.ts` (53) | A01 to A05 | passed |
| `v153-selection-colours-random.test.ts` (1) | A06: 400 random documents with fixed seeds, of which at least 300 must hold a colour in the selection; the rows, the places and the document after `replaceColor` are compared with sections 2 and 3 of the contract written a second time in the test support | passed |
| `v131-shape-random.test.ts` with a generator for `replaceColor`; `m8-u2-react-api.test.ts` and `m8-u6-host-api.test.ts` with the new queries and types | A01, A06 | passed |
| The whole unit suite, `vitest run`, before the review and the merge of main 8e561790 (V-152); after them the V-153 and M8 unit files, 223 tests, and CI | CI | 11,712 passed, 20 skipped; 223 passed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | CI | passed |

No browser test ran: nothing on the screen uses the command or the queries before U2. No cost was measured, and none is claimed.

## Review, 2026-12-29 KST

Independent reviewer at 6e4957a9: READY WITH FOLLOW-UPS, no defect in the code. In a copy it changed the code in twelve ways. The tests caught six; six survived: the model's and the custom rules' checks on a written node (two changes), which a valid colour cannot fail today, a redundant normalisation of -0, and three with no effect on the result. Applied: a layer with an image fill is now a case of A01 and so of A03 too, a place with an unknown key counts as malformed, and three document lines are more exact.

## U2, cloud, 2026-12-29 KST

The section "Selection colours" of the property panel. Linux container, no GPU: Node 24.22.1, headless Chromium, SwiftShader for WebGPU, base main 2fb93ce9 (U1).

| Check | Criterion | Result |
| --- | --- | --- |
| `v153-panel.test.ts` (12) | A07, markup | passed |
| `v92-number-fields`, `v146-panel-order`, with their lists and `controls.json` changed as section 9 says | A07 | passed |
| The whole unit suite, `vitest run`, before those lists were changed | CI | 11,733 passed, 20 skipped, 22 failed: only the two files above, on the new fields; both passed after the change |
| `test:v153-selection-colours` | A07 (edits, drag of the name, refusals, seven colours), A08 | 13 passed |
| `test:v146-panel-layout` (base heights and limits untouched), `test:v149-colour-picker`, `test:v150-label-drag`, `test:v92-number-fields`, `test:m4-next-host`, `test:m8-next-host` | A08 | 28, 40 (1 skipped), 26, 10, 5 and 18 passed |
| `test:v62-panel-names`, `test:v151-tidy-up`, `test:v77-no-colour` | panel | 6, 10 and 3 passed |
| `format:check`, `lint`, `typecheck`, `check:boundaries`, `pnpm build` | A08 | passed |

### The frame panel's height, both ways (V153-Q8)

The frame with auto layout and one rectangle has two colours, so its panel gets the section, 135 px high. The other three panels of V146-A10 do not get it.

| Ratio to the base of V-146 | Overlay scrollbar | Classic scrollbar | Limits |
| --- | --- | --- | --- |
| Without the section (what the test measures) | 0.806 | 0.773 | 0.85 (V146-A10), 0.821 (V149-A08) |
| With the section | 0.907 | 0.870 | none; it would be above both |

### Trial with 2,000 layers

A script, not kept, selected a frame of 2,000 rectangles in three colours in the headless studio (its canvas drawn by SwiftShader, so slow) and dragged in the picker and then the frame on the canvas, 40 moves each. The canvas and the row followed the picker drag, and one undo put the 667 rectangles back. The time between frames of the canvas drag was about the same with the section and with its query switched off (median 150 to 167 ms against 133 to 150 ms). No limit is claimed.
