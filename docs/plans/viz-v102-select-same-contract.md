# V-102 contract: select layers with a matching property

Status: DONE 2026-12-25 (#672), Full tier (user-visible behavior). Visualization-track item [V-102](d9-visualization-track.md#status-index), picked from the ranked gap list ("select same") under the user's instruction of 2026-12-24 to keep starting new work. Figma's "Select all with same ..." is the model. Questions V102-Q1 to V102-Q6 (section 5) are adopted as recommended under the user's standing instruction of 2026-10-24 (recommended option auto-adopted).

Amended 2026-12-30 by [V-167](viz-v167-stroke-sides-contract.md): "Select same stroke" compares the width of each side that a rectangle, frame, component or component set draws (P2; V167-S5).

Amended 2026-12-30 by [V-161](viz-v161-text-justify-links-spacing-contract.md) U4: "Select same text properties" compares `lineHeightPx` as well as `lineHeight` (P5; V161-H6).

Amended 2026-12-30 by [V-161](viz-v161-text-justify-links-spacing-contract.md) U3: "Select same text properties" compares the letter spacing the characters have, their own or the text's, and a text whose characters differ in it has no such item (P5; V161-R7).

## 1. Need

At main `8e872e5e` a user who wants every layer with one colour, one font or one component has to click them one by one, in every group and frame. Figma's Edit menu selects them from one selected layer.

## 2. Behavior

No command, keymap action, schema or stored format changes. The items are built in `packages/ui` (`select-same-model.ts`) and send the existing session command `setSelection`, so they add no undo step. The scope, the view and the tool stay as they are; path edit, crop and gradient edit mode end, as with every `setSelection`.

**V102-M1 items.** With exactly one layer selected, the canvas's right click menu, and so the menu of a layer row (V-96), has a group after "Copy style" and "Paste style" with one item for each property below that the layer has, in this order. An item is disabled when no other layer would be selected. With no such property (an empty group, a shape without fill and stroke), and with none or several layers selected, the group is absent. The items have no shortcut.

| Test ID | Label | The selected layer has it when |
| --- | --- | --- |
| `context-select-same-fill` | Select same fill | P1 |
| `context-select-same-stroke` | Select same stroke | P2 |
| `context-select-same-effect` | Select same effects | P3 |
| `context-select-same-font` | Select same font | P4 |
| `context-select-same-text` | Select same text properties | P5 |
| `context-select-same-component` | Select same component | P6 |

**Properties.** Two layers share a property when both have it and the values below are equal. Values compare as stored: numbers exactly, colours per channel, gradients by kind, transform, stops and spread, images by image, scale mode, scale, flips, crop and, since 2026-12-27, `adjust` ([V-134](viz-v134-image-adjustments-contract.md), 2.2).

- **V102-P1 fill.** The visible fills in order, each by paint, opacity and blend mode; hidden fills do not count. A layer has it with at least one visible fill. A text whose characters all have one colour has it as one plain fill of that colour (opacity 100%, normal), so it matches a shape filled with that colour alone.
- **V102-P2 stroke.** Every stroke in order (V-86), each by paint, width, position (inside, centre, outside) and dashes (pattern and phase). Caps, joins and the miter limit do not count. A layer has it with at least one stroke.
- **V102-P3 effects.** The visible effects in order, each by kind and its values. A layer has it with at least one visible effect.
- **V102-P4 font.** For a text: the set of fonts its characters use, each a family, a weight and upright or italic. Sizes, colours, underline and strikethrough do not count.
- **V102-P5 text properties.** For a text whose characters all have one family, size, weight and slant: these four, the letter spacing and the line height (the fields of a text style, V-81). A text with several of them has no such item.
- **V102-P6 component.** For an instance: its component (`symbol`). Overrides do not count.

**V102-S1 where.** Layers of the active page at any depth, in groups, frames, components and sets. A hidden or locked layer is not taken, and nothing inside it. The content of an instance is not a layer and is never taken. The selected layer itself may be hidden or locked.

**V102-S2 result.** The new selection is the selected layer first, then the matches in the layer list's order from the top. A selection cannot hold a layer and one inside it, so: layers around the selected layer and inside it are not taken, and of two matches inside each other the outer one is. Every listed layer is then selected by `setSelection`.

## 3. Acceptance criteria

| ID | Check | Kind |
| --- | --- | --- |
| V102-A01 | P1 to P6: each line, among them several fills and their order, a hidden fill, opacity and blend mode, equal gradients built apart and gradients that differ in one field (images are not tested), a text's colour against a shape, mixed text colours, strokes that differ in width, position, dashes, colour and count but not in caps, a line against a rectangle, hidden effects, fonts in another order, sizes, letter spacing and line height, instances of two components | Unit, `tests/unit/v102-select-same.test.ts` |
| V102-A02 | S1, S2: depth, hidden and locked layers and their content, another page, a hidden or locked selected layer, a filled frame around and beside the selected layer, also two levels up, a layer in a component, the content of an instance, and `setSelection` keeps every listed ID; none, several and unknown selected layers give no item | Unit |
| V102-A03 | M1: the group's place, test IDs, labels, disabled state and absence; a run changes the selection and not the undo depth; the layer row menu has the items | Unit |
| V102-A04 | In the studio with the real mouse: a right click on a red square and "Select same fill" selects the other red layers, also one inside a group and a red text, and not another colour, a hidden or a locked one, with no undo step; the stroke item is disabled when no other layer has that stroke; from an instance, "Select same component"; the same item from a layer row's menu. A screenshot of the menu is recorded | Browser, `test:v102-select-same`; headed in Chrome and Edge |
| V102-A05 | `pnpm check` passes; `test:v96-layer-search-menu`, `test:v54-copy-style` and `test:m8-next-host` pass headed, since they open these menus | Commands |

## 4. Disclosures

- The reference is one layer. With several selected there is no item, also when they agree.
- A layer inside a matching frame or component is not selected when that container matches too (S2).
- The session scope is not changed. After the items a plain click follows the scope of before.
- A property bound to a style or a variable compares by its present value, not by the binding. So layers with the colour of a style match whether bound or not.
- An instance's fills, strokes and texts come from its component and its overrides; they are not compared. An instance matches by effects of its own and by component only.
- A text with characters of several colours has no fill item. Paragraph settings, alignment and sizing are not text properties here.
- Values compare as stored also where they have no visible effect: a stroke's position on lines and open paths, an image's tile scale in another scale mode.
- Instances of another variant of the same component set do not match: each variant is a component of its own.
- The layer that serves as the mask of a mask group is taken like any other, although its own fill is not drawn.
- Not built: "same properties" (everything at once), same layer type, same name, instances from a selected component, a shortcut, and an entry in the command search (V-98 is being built in parallel; it can call `selectSameActions`). (Since [V-106](viz-v106-command-search-studio-contract.md) the command search has the entries.)
- The work is one walk of the page's layers when the menu opens and on each change of the editor's state while it is open; nothing runs while it is closed. Not measured on a large document.

## 5. Questions (adopted as recommended, 2026-12-25)

- **V102-Q1 where the items live.** (a) the right click menus, shown only for the properties the layer has (recommended: no top menu exists here, and the menus already hold "Copy style"). (b) buttons in the property panel's sections. (c) keymap actions with a new command. Adopted (a).
- **V102-Q2 what a fill match is.** (a) the whole list of visible fills (recommended: predictable, and "same fill" then means "looks filled the same"). (b) any one shared paint. Adopted (a).
- **V102-Q3 what a stroke match is.** (a) paint, width, position and dashes of every stroke, not caps and joins (recommended: those differ by layer type from their defaults, so a line and a rectangle drawn alike would not match). (b) every field. (c) the paint alone. Adopted (a).
- **V102-Q4 hidden and locked layers.** (a) not taken (recommended: as "Select all" and Tab; the next edit would otherwise change layers the user protected or cannot see). (b) taken. Adopted (a).
- **V102-Q5 nested matches.** (a) the outer one, but never at the cost of the selected layer (recommended: `setSelection`'s own rule, and the layer the user started from stays selected). (b) the inner ones. Adopted (a).
- **V102-Q6 several selected layers.** (a) no items (recommended: one clear reference; Figma's rule for several was not verified). (b) items when they agree. Adopted (a).

## 6. Record

This item updates `docs/requirements.md` (Selection), `docs/host-api.md` (`CanvasContextMenu`) and the V-102 track row.

- Process: the contract, the implementation and the tests come in one PR and are reviewed together, as the project's coordinator runs items since 2026-12-24; there was no separate contract review before the implementation.
- Cloud container (2026-12-25, Linux, Node 24.22.1, headless Chromium with SwiftShader): `test:v102-select-same` 2/2 after `pnpm build`. The geometry kernel's WASM is not built there, so the canvas shows no shapes; the hit test and the menus do not need it. Screenshot: [the menu on a red square](../evidence/v102/menu.png).
- `pnpm check` in the same container: PASS at 9e1ef5c, 8,263 unit tests, format, lint, type check and boundaries.
- Review of the contract and the diff (`reviewer`), 2026-12-25: READY WITH FOLLOW-UPS on 9e1ef5c, no blocking finding. Taken: tests for a hidden selected layer, the order of fills, strokes and effects, a hidden effect beside a visible one, gradient fields, equal lists of strokes, dash phase, nesting over two levels, components and instance content; the disclosures on variants, mask sources, stored values without effect, edit modes and when the work runs. Left: image fills have no test (the comparison is the same code as for every paint); the menu was already longer than a 900 px window and scrolls.
- Headed record (main PC, 2026-12-25 03:33 to 03:36 KST, at `c2ceaa53`), all PASS in one round, 54 of 54: in Chrome and in Edge each `test:v102-select-same` 2/2, `test:v96-layer-search-menu` 6/6, `test:v54-copy-style` 1/1 and `test:m8-next-host` 18/18. The server answered the geometry kernel's WASM (570,676 bytes), and nobody used the PC during the run. This was before the merge with main `20553c8b` (V-98, V-100, V-101), which changed no file of V-102 but the track table and merged `context-menu-model.ts` without a conflict. V102-A01 to A05 are met.
- NOT RUN: the headed suites after that merge; Figma's own rules were not verified.
