# V-110 contract: a star tool

Status: ADOPTED 2026-12-25, done (#681; record in section 7). Full tier (a tool name, user-visible behaviour, the top bar's layout). Visualization-track item [V-110](d9-visualization-track.md#status-index). The coordinator picked it from the ranked inventory under the user's request of 2026-12-24 to keep going overnight; the questions in section 5 take the recommended option (추천안 자동 채택 2026-12-25).

Amended 2026-12-31 by [V-170](viz-v170-corner-smoothing-rounded-polygons-contract.md), unit U2: a star's data may hold a third key, `cornerRadius`, which `ext.star.create` takes and which rounds every corner of its outline (V170-P1, T1).

A star could be made only by the "Create star" button of the `ext.star` sample panel, which the studio hides since V-62. This item adds a Star tool beside the polygon tool. The document format, the commands, the `ext.star` node type and its data, the scene contract, the renderer and every threshold stay as they are.

## 1. What a user can do

- Pick **Star** in the studio's toolbar, between Polygon and Line, or find "Star" in the command search.
- **Drag** on the canvas: a five-pointed star fills the dragged box, with the fill of a new rectangle and no stroke. Shift makes the box square, Alt centres it on the press, the dragged corner snaps, and Escape drops it, all as for a rectangle. One drag is one undo step, and the new star is selected.
- With the star selected, the **Star** panel shows Points (3 to 32) and Inner ratio (above 0, below 1; shown in percent since V-114), as before. New: ArrowUp and ArrowDown in a field step the value and apply it at once.

## 2. The tool (`editor-core`)

**V110-T1 name.** `star` joins `ToolName`. The editor has the tool when an extension registered the custom node type `ext.star` (`starExtension` does); without it `setTool` answers `editor.unknown-tool`, as for any unknown name. The extension itself is unchanged: its summary lists no tool. As every built-in name, `star` is reserved in every editor: an extension cannot register a tool of that ID, with or without the node type. A host key binding to `setTool { tool: 'star' }` passes the keymap's check without the node type too, and then answers `editor.unknown-tool` when pressed.

**V110-T2 drag.** The tool is the box tool of the rectangle and ellipse (M2 section 4, V-47 section 2, V-25 slices 3 and 4) with another create command: `createCustomNode { customType: 'ext.star', name: 'Star', fill: <the default rectangle fill>, stroke: null }` and no `data`, so the star has the type's defaults (5 points, inner ratio 0.5). Everything else is the box tool's: nothing is created by a click, the frame follows the drag through `setFrames`, `adoptIntoFrames` puts the star in the frame under the press and `returnToSelect` hands over to the select tool.

**V110-T3 keys.** No default chord (Figma has none for its star tool; the polygon tool has none here). A host can bind `setTool { tool: 'star' }`.

## 3. Interface (`ui`, `next-host`)

**V110-U1 toolbar.** `EditorToolbar` shows the button `tool-star`, named "Star", after `tool-polygon` when the `extensions` query lists the node type `ext.star`. The M8 toolbar (`Toolbar`, `rowTools`) is unchanged: its row has no room for another tool (M8-N3).

**V110-U2 command search.** "Star" stands after "Polygon" in the Tools group and runs `runAction setTool { tool: 'star' }`; an editor without the tool does not list it. The shortcut list shows it when a host bound a chord.

**V110-U3 top bar (amends V46-A01, A02).** The button and its gap take about 34 px, so both V-46 breakpoints rise by 40 px, on top of V-108's 30 px: the name is hidden below 1660 px and the toolbar has its own row below 1560 px. With both new buttons the toolbar's row would wrap to a third row up to about 960 px, and with the polygon tool's Sides field up to about 1055 px, which includes 1024 px. So below 1100 px the toolbar's buttons are 29 px wide in place of 32 px (their height stays 32 px), and it wraps about where it did before the two buttons: in headless Chromium at about 880 px and below, and with the Sides field at about 973 px and below.

**V110-U4 star panel.** In a Points or Inner ratio field, ArrowUp and ArrowDown change the value by 1 point or 0.01 (ten times that with Shift), from the typed text when it is a number and else from the star's value, kept within 3 to 32 and 0.01 to 0.99 and rounded to a whole number or two decimals, and commit it as Enter does (one undo step per press). A press that the range's end would turn against the arrow (0.995 and ArrowUp) does nothing, and so does one with Ctrl, Alt or Meta. In the studio the two fields wrap inside the column, which was cutting the second one off. V-114 (`viz-v114-star-panel-contract.md`, F2 and F3) replaces the ratio's showing and stepping: the field is in percent, a press changes it by one percent and the result is no longer rounded to two decimals.

## 4. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V110-A01 | T2: a drag creates one `ext.star` node with the box as its frame, the default data, the rectangle's fill, no stroke and the name Star, selected, in one undo step; any drag direction; a click creates nothing; Escape; Shift and Alt, also pressed during the drag; snapping; `adoptIntoFrames`; `returnToSelect`; the panel's command changes the drawn star | Unit `v110-star-tool` |
| V110-A02 | T1, T3: without the extension `setTool star` is refused; no default chord, a host chord works; the extension summary is unchanged | Unit |
| V110-A03 | U1, U2: the tool order of `EditorToolbar` with and without the extension and with another extension's tool; the M8 row unchanged; the rendered button, pressed when active; the search entry, its place, that it runs, and its absence | Unit |
| V110-A04 | U4: the stepped text for both fields, the limits, Shift, text that is no number, another key; every stepped text is accepted by the panel | Unit |
| V110-A05 | In the studio: the button's place and name; a mouse drag draws a star that the canvas shows (centre and top point filled, the box's corner and the notch between two points empty); the tool hands over to Select; the arrow keys and a typed value change points and inner ratio and the canvas follows; both fields lie inside the column; undo; the command search starts the tool; a screenshot that was looked at | Browser `test:v110-star-tool`, headed Chrome and Edge |
| V110-A06 | `pnpm check` and `pnpm build` pass; `test:v46-topbar` passes with its boundary widths at 1660, 1659, 1560 and 1559 px, at 1100 and 1099 px, with 930 and 900 px wrapping only with the Sides field, and two more controls than before V-108; `test:v62-panel-names`, `test:v98-command-search`, `test:v47-drag-modifiers`, `test:m2-next-host` and `test:m8-next-host` pass | CI; headed |

## 5. Questions (recommended option first)

- **V110-Q1 what the tool draws.** (a) The existing `ext.star` node, so points and inner ratio stay editable and no format changes. (b) A plain path, as the polygon tool: simpler, but the points could not be changed afterwards.
- **V110-Q2 where the tool lives.** (a) A built-in tool that exists with the node type, shown by `EditorToolbar` only. (b) A tool contributed by `starExtension`: it would get only the extension tool API (no snapping, frame adoption or return to Select), show in the M8 row, which has no room, and change every recorded extension summary.
- **V110-Q3 the first shape.** (a) The node type's defaults, 5 points and ratio 0.5, the star "Create star" has always made. (b) Figma's thinner 0.382, which would give the tool and the `ext.star.create` command different stars.
- **V110-Q4 a key.** (a) None. (b) A chord of our own.

## 6. Limits and backlog

- The star does not touch all four sides of its box: its points lie on the ellipse inscribed in it, so a five-pointed star ends above the box's lower side (as `ext.star` always drew it).
- A drag straight along one axis makes a star without width or height, which is selected and draws nothing, as the rectangle tool makes such a rectangle (the polygon tool makes nothing there).
- The shortcut list shows a host's chord for the tool also in an editor without it.
- The number of points and the ratio are not changed during the drag, and the tool does not remember the last star's values.
- The Star panel stands below Effects, its fields are plain ones. (Calculations, the ratio in percent and the layer list's word came with [V-114](viz-v114-star-panel-contract.md).)
- A star has no corner radius, no path editing and no boolean without first being outlined, as before.
- Below 1100 px the toolbar's buttons are 3 px narrower than above it (section 3, U3).

## 7. Record

- As V-95 and the items after it, the contract and the implementation are in one pull request and were reviewed together, by the coordinator's process for the overnight work (a deviation from the Full tier's review before implementation).
- Review r1 (2026-12-25, independent reviewer, bbfb556): READY WITH FOLLOW-UPS, no blocking finding; the generalised box tool sends the same commands as before for the existing tools, and stars of zero, one-pixel and extreme sizes raised no renderer diagnostic. Applied: the requirement line in [requirements.md](../requirements.md), the reserved name and the host chord without the node type (T1), an arrow press that would move against its direction or carries Ctrl, Alt or Meta does nothing (U4), a flat drag and the shortcut list in section 6, tests for Shift pressed late and the reserved name. Left as is: `commandEntries` lists the tool unless told otherwise.
- Cloud (2026-12-25, 67e3840): `pnpm check` (389 unit files, 8537 tests, lint, typecheck, format, boundaries) and `pnpm build` pass. Headless on SwiftShader: `test:v110-star-tool` 1/1 with both screenshots looked at, `test:v46-topbar` 18/18, `test:v62-panel-names` 5/5, `test:v98-command-search` 10/10, `test:v47-drag-modifiers` 2/2. `test:m2-next-host` and `test:m8-next-host` NOT RUN in the cloud (headed suites).
- Merge of main 8247ea63 (V-108, the scale tool) at e063a45, 2026-12-25. Decided by hand: the breakpoints are V-52's plus 30 px for Scale and 40 px for Star, 1660 and 1560 px; the toolbar's buttons are 29 px wide below 1100 px (U3), which replaces the wider wrapping range that review r1 had recorded; the tool count and order with `scale`. Review r2 of these changes (independent reviewer): READY WITH FOLLOW-UPS, no blocking finding; a sweep from 1700 to 640 px at three pixel ratios found the bar always 44, 64 or 98 px high, about 51 px spare at 1024 px with the Sides field and 20 px at 900 px. Its follow-ups are applied (the measured widths in U3, this entry, a narrower text fallback in the narrow buttons). [V-108's contract](viz-v108-scale-tool-contract.md) keeps its own numbers, 1620 and 1520 px and a wrap at 900 px with every tool, as its record; this item supersedes them.
- Cloud at the merge: `pnpm check` (392 unit files, 8659 tests) and `pnpm build` pass. Headless: `test:v110-star-tool` 1/1, `test:v46-topbar` 20/20, `test:v62-panel-names` 5/5, `test:v108-scale-tool` 2/2, `test:v98-command-search` 10/10, `test:v47-drag-modifiers` 2/2.
- Main PC (2026-12-25 08:22 to 08:28 KST, 57ad1617, WASM present): 128 of 128 headed in one round, in Chrome and in Edge each `test:v110-star-tool` 1/1, `test:v108-scale-tool` 2/2, `test:v46-topbar` 20/20, `test:v62-panel-names` 5/5, `test:v98-command-search` 10/10, `test:v47-drag-modifiers` 2/2, `test:m8-next-host` 18/18, `test:m2-next-host` 6/6. The run was reported by the PC thread through the coordinator.
- 2027-01-02, [V-174](viz-v174-sections-contract.md) U3: the Section button moves both wide breakpoints up by 40 px, to 1740 and 1640 px, and the one below which the toolbar's buttons are narrower from 1100 to 1140 px ([measured widths](../evidence/v174/record.md#u3-layer-list-panel-toolbar-menus-cloud-2027-01-02-kst)).
