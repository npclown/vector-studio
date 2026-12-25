# V-114 contract: the star panel's fields and the star's name in the layer list

Status: ADOPTED 2026-12-25 (record in section 6). Full tier (two public functions of `ui`, user-visible behaviour). Visualization-track item [V-114](d9-visualization-track.md#status-index), a follow-up of [V-110](viz-v110-star-tool-contract.md), whose section 6 listed both points. The coordinator picked it under the user's request of 2026-12-24 to keep going overnight; the questions in section 4 take the recommended option (추천안 자동 채택 2026-12-25).

The star panel's two fields were plain text fields: they took one number, and the inner ratio as a factor such as 0.5, while the property panel's fields take calculations and show such values in percent (V-92, V-99). The layer list called a star "custom". The document format, the commands, the `ext.star` node type and its data stay as they are.

## 1. What a user can do

- **Inner ratio in percent.** The field shows 50 with "%" after it for a ratio of 0.5. A typed value is a percentage above 0 and below 100.
- **Calculations.** Both fields take what the property panel's number fields take: `10+5`, `25*3`, `(2+3)*2`. Points must come out as a whole number from 3 to 32.
- **Arrow keys** step a point, or one percent (ten with Shift), as V-110 set, now from a calculation too.
- **Layer list.** The row of a star says "star" where it said "custom".

## 2. Fields (`next-host`, `ui`)

**V114-F1 reading.** A field's text is read by `readNumberText` (V92-F2, F3) with the shown value as the current one: Points as kind `value`, Inner ratio as kind `percent`, so `20%` there is 20. No number gives an invalid field, as before. Points is valid as an integer from 3 to 32. A percentage `p` is stored as the ratio `p / 100` rounded to 12 significant digits, valid above 0 and below 1. The value the star already has sends nothing, however it is written.

**V114-F2 showing.** Inner ratio shows `innerRatio × 100` rounded to 12 significant digits, so 0.382 shows 38.2, and the shown text typed back gives the stored ratio. Points shows the number.

**V114-F3 stepping.** ArrowUp and ArrowDown use `stepNumber` (V92-F4) with the rules `{ step 1, 3 to 32 }` and `{ step 1, 1 to 99 }`, from the field's text when it gives a number and else from the shown value; Points is then rounded to a whole number. The rest is V110-U4: the press commits at once, a press that the range's end would turn against the arrow does nothing, nor does one with Ctrl, Alt or Meta.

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
- As V-95 and the items after it, the contract and the implementation are in one pull request and were reviewed together, by the coordinator's process for the overnight work (a deviation from the Full tier's review before implementation).
