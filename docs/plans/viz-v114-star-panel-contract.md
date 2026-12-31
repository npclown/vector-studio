# V-114 contract: the star panel's fields and the star's name in the layer list

Status: ADOPTED 2026-12-25 (record in section 6). Full tier (two public functions of `ui`, user-visible behaviour). Visualization-track item [V-114](d9-visualization-track.md#status-index), a follow-up of [V-110](viz-v110-star-tool-contract.md), whose section 6 listed both points. The coordinator picked it under the user's request of 2026-12-24 to keep going overnight; the questions in section 4 take the recommended option (추천안 자동 채택 2026-12-25).

Amended 2026-12-31 by [V-170](viz-v170-corner-smoothing-rounded-polygons-contract.md), unit U2: a change of "Points" or "Inner ratio" keeps the star's `cornerRadius` (V170-T2). Unit U3: the panel has a third field, "Corner radius", 0 or more in page units (V170-C3). Amended 2026-12-31 by [V-173](viz-v173-panel-undo-keys-contract.md): the undo keys and Escape in the fields act as in the property panel's.

The star panel's two fields were plain text fields: they took one number, and the inner ratio as a factor such as 0.5, while the property panel's fields take calculations and show such values in percent (V-92, V-99). The layer list called a star "custom". The document format, the commands, the `ext.star` node type and its data stay as they are.

## 1. What a user can do

- **Inner ratio in percent.** The field shows 50 with "%" after it for a ratio of 0.5. A typed value is a percentage above 0 and below 100.
- **Calculations.** Both fields take what the property panel's number fields take: `10+5`, `25*3`, `(2+3)*2`. Points must come out as a whole number from 3 to 32.
- **Arrow keys** step a point, or one percent (ten with Shift), as V-110 set, now from a calculation too.
- **Layer list.** The row of a star says "star" where it said "custom".

## 2. Fields (`next-host`, `ui`)

**V114-F1 reading.** A field's text is read by `readNumberText` (V92-F2, F3) with the shown value as the current one: Points as kind `value`, Inner ratio as kind `percent`, so `20%` there is 20. No number gives an invalid field, as before. Points is valid as an integer from 3 to 32. A percentage `p` is stored as the ratio `p / 100` rounded to 12 significant digits, valid above 0 and below 1. The value the star already has sends nothing, however it is written.

**V114-F2 showing.** Inner ratio shows `innerRatio × 100` rounded to 12 significant digits, so 0.382 shows 38.2. The shown text typed back sends nothing, also where it is a rounding of a longer stored ratio (1/3 shows 33.3333333333) or reads 100 (0.9999999999999). Points shows the number. When the star or its value changes in the document (an undo, another star selected), an unfinished text and its invalid mark are dropped, as in the property panel's fields.

**V114-F3 stepping.** ArrowUp and ArrowDown use `stepNumber` (V92-F4) with the rules `{ step 1, 3 to 32 }` and `{ step 1, 1 to 99 }`, from the field's text when it gives a number and else from the shown value; Points is then rounded to a whole number. The rest is V110-U4: the press commits at once, a press that the range's end would turn against the arrow does nothing, nor does one with Ctrl, Alt or Meta or while an input method is composing. This changes V110-U4's ratio step: it was 0.01 with the result rounded to two decimals (0.382 and ArrowUp gave 0.39) and is now one percent of the shown value, unrounded (38.2 gives 39.2, stored 0.392). Two differences from the property panel's fields are deliberate and kept from V-110: an arrow press on an empty or unreadable text steps from the star's value (the panel's fields do nothing), and Ctrl, Alt and Meta stop the step.

**V114-F4 public functions.** `@vector-studio/ui` exports `readNumberText`, `stepNumber` and the types `NumberRule` and `PercentKind`, so a host's own panel field reads and steps numbers as the built-in fields do. The star panel imports only `@vector-studio/ui` and `react` (M8-B3) and uses them. This amends M8-N2 for the sample panel: its inner ratio field is in percent in every layout of next-host.

## 3. Layer list (`ui`)

**V114-L1.** A layer row shows its `typeName`: the node's type, and `star` for a custom node of type `ext.star`. Other custom nodes still show `custom`. The row's `type`, which the list's rules use, is unchanged.

## 4. Questions (recommended option first)

- **V114-Q1 how the panel gets the number rules.** (a) Two pure functions exported from `ui`. (b) A public number field component: a larger surface, and the sample panel's markup is pinned by M8 tests. (c) A star section inside the property panel: it would also show in the M8 layout, whose height is bounded (M8-N3).
- **V114-Q2 the layer word.** (a) `star`, lower case as `rectangle` and `ellipse` are. (b) `Star`.
- **V114-Q3 `n%` in the ratio field.** (a) n percent, as the opacity field (V92-F3 kind `percent`). (b) n percent of the shown value.

## 5. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V114-A01 | F1, F2: shown percentages for ratios with binary noise; typed numbers and calculations for both fields and what is stored; the present value sends nothing; a shown value typed back; refused texts; the commands pass the editor | Unit `v114-star-panel` |
| V114-A02 | F3, F4: the stepped texts in percent, from a calculation and from text that is no number, the limits (unit `v110-star-tool`); the exported functions give what the property panel's give; the export lists of `ui` | Unit |
| V114-A03 | L1: `star` for an `ext.star` node, the type otherwise, also for another custom type; the rendered row | Unit |
| V114-A04 | In the studio: the ratio field shows 50 and "%"; a typed calculation and an arrow press change the star on the canvas; the layer row says star | Browser `test:v110-star-tool`, headed Chrome and Edge |
| V114-A05 | `pnpm check` and `pnpm build` pass; `test:v62-panel-names`, `test:v96-layer-search-menu`, `test:m8-next-host` pass | CI; headed |

## 6. Limits and record

- The fields keep their plain look and their place below Effects; they do not carry the property panel's captions.
- The layer search (V-96) still finds a star by its name only, as every layer.
- The star fields are still the sample panel's own inputs, not `TextField`: they have no `data-number` attribute and no caption.
- As V-95 and the items after it, the contract and the implementation are in one pull request and were reviewed together, by the coordinator's process for the overnight work (a deviation from the Full tier's review before implementation).
- **Review r1 (2026-12-25, fresh-context `reviewer`, at 6cb55ff): READY WITH FOLLOW-UPS**, nothing blocking. Taken: the shown text typed back sends nothing for long ratios too (F2); the draft is dropped when the document value changes; no step while composing; the changed ratio step and the kept differences are written in F3; pointers in the V-110 contract and at M8-N2; host-facing comments on the four exported names; smaller test and markup points.
- **Cloud checks (2026-12-25, headless Chromium with SwiftShader, not headed evidence).** `test:v110-star-tool` 1/1 and `test:v62-panel-names` 5/5. `test:v96-layer-search-menu` 5 of 6: V96-A05 fails in this container on unchanged main afdbe6e as well (`context-zoom-selection` outside the viewport), so it is left to the headed run. `test:m8-next-host` NOT RUN in the cloud. The headed result follows.
- **Headed run on the main PC (2026-12-25, at 459a96d, Chrome and Edge, as reported by the PC thread through the coordinator).** 60 run, 58 passed, 2 failed; WASM 200 (570,676 bytes). Per browser: `test:v110-star-tool` 1/1, `test:v62-panel-names` 5/5, `test:m8-next-host` 18/18, `test:v96-layer-search-menu` 5/6. The failure is V96-A05 "the menu stays in the window" in both browsers (`context-zoom-selection` not in the viewport). It is not from V-114: repeated alone it also fails on main b888bd42 and 8247ea63 (0/2 each) and passed on main 3b93a652 (2/2). The likely cause is the two "Copy as" items of V-104 (#675), which was not run alone: the layer menu has 28 items and is 958 px high in the 900 px window, so it fills the window and scrolls, and the last item starts below the edge. The wheel and the End key reach it.
- **Test change for that failure.** V96-A05 now presses End before it expects the last item in the viewport, and still checks that the menu's box lies inside the window. With it the suite passes 6/6 headless in the cloud at this branch synced with main d4c5d83. Headed rerun on the main PC at b4d56ba (2026-12-25 09:48 to 09:49 KST, Chrome and Edge, as reported through the coordinator): 20/20 in one round, `test:v96-layer-search-menu` 6/6, `test:v112-list-levels` 3/3 and `test:v110-star-tool` 1/1 per browser; `test:v62-panel-names` and `test:m8-next-host` were not repeated after 459a96d. Making the menu shorter is V-117.
