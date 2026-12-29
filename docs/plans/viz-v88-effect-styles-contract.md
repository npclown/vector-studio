# V-88 contract: effect styles, and updating a style from the selection

Amended 2026-12-28 by [V-138](viz-v138-variable-aliases-frame-modes-grid-styles-contract.md), part C: grid styles, a table that follows these rules. `gridStyles` stands between `effectStyles` and `variables`, in the document and in the order of IDs, and `gridStyle` is the last binding key (S2 to S4).

Status: ADOPTED 2026-12-24 (r2), Full tier (an optional document field, a binding key, commands, product behavior). Visualization-track item [V-88](d9-visualization-track.md#status-index). It takes the two follow-ups of the [V-81 contract](viz-v81-text-styles-contract.md) ("V-81" below): effect styles (V81-Q7) and "update style from this text" (its section 6). The user asked on 2026-12-24 that new work keep starting that day with recommended options and no approval step ("사용자 승인을 기다리지 말고, 추천사항으로 진행하고 추천사항으로 진행한건 따로 정리해줘. 오늘 25일 되기 전까지는 일을 하다면 새로운 일을 계속 진행해."). Questions V88-Q1 to Q7 (section 7) take the recommended option.

An effect style is a fourth table beside colour styles, text styles and variables, and applying one is a [V-39](viz-v39-styles-variables-contract.md) binding. Every V-39 rule holds for it unless this contract says otherwise. A bound layer keeps its concrete `effects`, so the projector, renderer and exports do not change.

## 1. What a user can do

- Save a layer's effects (shadows and blurs) as a named style, and apply it to other layers from a menu in the Effects section, which shows the style in use.
- Edit the style once in the Local styles panel: every layer that uses it changes, on every page.
- Change an effect on a layer directly: the layer leaves the style and keeps its look. Delete a style: its layers keep their look.
- After changing one text or layer directly, choose `Update a style` in the menu and pick a text or effect style: the style takes the new look, the text or layer uses the style again, and everything else that uses it follows.

## 2. Document (`model`, schema v8)

**V88-S1 the table.** `DocumentV8.effectStyles?`, 1 to 1,000 entries when present, in panel order, removed with its last entry: `type EffectStyle = { id: string; name: string; effects: readonly Effect[] }`. `effects` follows a node's rules (E41-S2, S3, V36-S1, S2: at most 8, one layer blur, one background blur) and has **at least one** entry. `id` and `name` follow V39-S3, and the IDs join its uniqueness set and the ID sources.

**V88-S2 the binding.** `BindingKey` gains `effectStyle`, last in the order, allowed on every node type. Its reference is `{ style }` naming an effect style. It binds the node's own `effects` list, equal when both lists have the same effects in the same order with every field equal, hidden effects included.

**V88-S3 validation.** As V81-S3 with the new table: its shape is checked after `textStyles`; IDs are claimed in the order colour styles, text styles, effect styles, variables, modes. A `{ style }` that names no style of any table is `document.dangling-reference`. Only `effectStyle` takes an effect style, and it takes nothing else; another existing target, or a value that differs, is `document.invalid-field` at the binding.

**V88-S4 serialization.** `effectStyles` follows `textStyles` and precedes `variables`. An entry's keys are `id`, `name`, `effects`, each effect as on a node. Documents without the field do not change bytes. It is read only at v8, and fragments carry no `effectStyles` key of their own (V39-S8); since [V-157](viz-v157-paste-styles-across-files-contract.md) the used styles are in their `tables` key.

## 3. Editor (`editor-core`)

**V88-E1 commands.** Each is one undo step, and none when nothing changes.

| Command | Effect | Returns |
| --- | --- | --- |
| `createEffectStyle { name, effects }` | appends a style | `[id]` |
| `updateEffectStyle { id, name?, effects?, ids? }` | renames it or replaces its whole list, binds `ids` to it, then resyncs (V39-E1) | the nodes of `ids` it changed |
| `updateTextStyle { id, name?, style?, ids? }` | V81-E1's command with the new `ids` | the nodes of `ids` it changed |
| `removeEffectStyle { id }` | removes it; its bindings are dropped and the layers keep their look | `[]` |
| `bindProperty { ids, key: 'effectStyle', ref }` | V39-E2 with the new key: replaces the layer's effects with the style's, or with `null` detaches | the nodes it changed |

**V88-E1b updating from nodes.** `ids` makes "update the style from this text" one command and one undo step. Each listed node that can carry the key is first bound to the style as it was, in the draft, and then follows the update with every other user. So a listed text ends in the style's new look, bound, and the instance texts that still had the style's old look follow by V81-E5, also when the listed text had been edited directly. Nothing of the state in between is seen or recorded. Without `ids` nothing changes in V-81's command.

**V88-E2 failures.** In V39-E3's order: a bad `name` (`editor.invalid-command` at `/name`); then `effects` that is not a list or is empty (`editor.invalid-command` at `/effects`), one with more than 8 entries or a second layer or background blur (`editor.effect-limit` at `/effects`, as `addEffect`), or a bad entry or field (`editor.invalid-command` at the model's own path under `/effects`, such as `/effects/0/color/r`, the first one in its reading order); then `ids` that is empty or not a list of different IDs (`editor.invalid-command` at `/ids`); then an unknown `id` (`editor.unknown-style`); then a listed ID that is not on the active page (`editor.unknown-node`) or a list without a node that takes the key (`editor.invalid-command` at `/ids`); then, on create, `editor.table-limit`; then the draft's checks, which can refuse a first visible effect on a deep layer with `editor.isolation-depth`. The length is checked before the entries, and a second blur where the model's reading meets it. An `undefined` field of the command counts as absent; one inside an effect fails at its key, as a missing one. An ID of another table is `editor.unknown-style` for update and remove. In `bindProperty` an ID in no table is `editor.unknown-style` and one in a table the key does not take is `editor.binding-type`; a `{ variable }` is `editor.unknown-variable` when it names none, else `editor.binding-type`.

**V88-E3 detaching.** V39-E4 with S2's equality: `addEffect`, `setEffect` and `removeEffect` detach when they change the list. A resize, a scale, a flip, an opacity or a blend mode does not, since none of them writes `effects`.

**V88-E4 instances.** An instance can be bound like any layer; the binding is of its own list. An instance without effects of its own draws its component's (E41-S10), so it follows a style bound to the component with no binding. A layer inside an instance keeps its override of `effects` (V37-S3) when the style of its source changes, as colour overrides do in V-39.

**V88-E5 copies.**
- Duplicate, paste and boolean results (from their base) carry the binding and keep it only where it holds (V39-E4, E5).
- An instance that draws its component's effects gives the component's binding; one with a list of its own gives only its own binding, or none, even when the lists are equal. This holds for `detachInstances`, for a paste that detaches, and for copy style.
- `outlineStroke` gives the binding to the node that gets the effects: the outline path, or the group around the shape and its outline.
- Copy style (V-54) carries `effectStyle` with the effects: with the style's current list when it still exists, else with the copied list and no binding; a copied unbound layer clears the target's.
- V54-S5 stores no effects on an instance when they equal its component's. That now holds only when the pasted style has no `effectStyle` binding or the component has the same one; the instance is then unbound and follows its component. Otherwise the instance stores the list and the binding.

## 4. UI (`ui`)

**V88-U1 the Effects section.** Its first row is `Effect style` (test ID `effect-style`): V-39's chip with the name when every selected layer shares one, `Mixed` when they differ, and V-39's menu with the effect styles (name, then a summary such as `Drop shadow, Layer blur`), `Create style`, `Update a style` (U3) and `Detach`. It works on one or several layers, and is disabled with the rest of the section on a mask's shape. `Create style` takes the first selected layer's own effects, names the style `Effect style <n>` and binds the selected layers to it, in two undo steps as in V-39; it is left out when that layer has none. The effect rows stay visible and editable on a bound layer. `Layer effects`, for a layer inside an instance, has no such row, since overrides carry no binding. The mask rule is the section's: any selected mask's shape disables the row, `Detach` included. An instance that draws its component's effects shows no style and offers neither `Create style` nor `Update a style`; choosing a style gives it a list of its own. The empty menu says `No effect styles`.

**V88-U2 the Local styles panel.** An `Effect styles` group follows `Text styles`: a row per style with its name (editable), the summary, `Edit` and delete. `Edit` shows the Effects section's own controls for the style's list: the add buttons, and per effect visible, kind, colour, opacity, X, Y, blur and remove. Each edit is one `updateEffectStyle`. The add buttons use `addEffect`'s defaults and the kinds the host draws (the `effectKinds` query), and a kind change follows `setEffect`. A host that draws no effects gets no add buttons and no `+`. The remove button is disabled on the only effect. `+` adds a style `Effect style <n>` with one default drop shadow. A refusal by the effect limits shows the Effects section's notice, any other its code. Without styles the group says `No effect styles`.

**V88-U3 update from the selection.** The `Text style` and `Effect style` menus get the item `Update a style`, shown when their table has a style and `Create style` is offered (V81-U1's and U1's conditions). It replaces the menu's items with the heading `Update from this text` or `Update from this layer` (`Update from the first text`, `Update from the first layer` for several), the styles, and `Back`. Choosing one is one `updateTextStyle` or `updateEffectStyle` with the selected nodes as `ids` and the first selected node's look: all six typography fields of its first run and node, `weight: 400` and `italic: false` included, or its own effects. Focus goes to the first style when the list opens and to `Update a style` after `Back`; arrow keys work as in the menu, and Escape closes it.

Labels and captions follow V-62, and test IDs follow V-81's: `effect-style-<n>-…`, `add-effect-style`, `<row>-update`, `<row>-update-<n>` and `<row>-update-back`. The controls of a style's effects are named `Effect style <n> effect <i> …`, with test IDs `effect-style-<n>-effect-<i>-…` (`i` from 0, as in the Effects section) and `effect-style-<n>-add-…`.

## 5. Acceptance criteria

- **V88-A1** S1 to S4: round trips and key order; each bad value's path; an empty list, nine effects and a second blur; IDs shared with every other table, page and node refused; each S3 code; a v7 document and a fragment with the field refused; unchanged bytes without it.
- **V88-A2** E1, E2: every command, every failure in order, one undo step, none without a change; a style edit and a bind refused by `editor.isolation-depth` change nothing; `validateDocument` passes after each command. E1b on both tables: `ids` of several nodes and types, already bound or not, and a component text that was edited directly whose instances' own words follow; `updateTextStyle` without `ids` as before.
- **V88-A3** E1, E3: a style edit changes layers of several types on two pages; each detaching and non-detaching edit, also in a gesture; undo and redo.
- **V88-A4** E4: an instance with and without its own effects, a bound component, a layer inside an instance that follows its source, an overridden one inside an instance that keeps its effects.
- **V88-A5** E5: duplicate, paste in the document and into another one, a boolean result, detach instance and a detaching paste with own effects (also equal to the component's and unbound) and with the component's, `outlineStroke` in both forms, copy style in its three cases, onto and from an instance, twice in a row without a second step, and across a `loadDocument`.
- **V88-A6** U1, U2: models and markup for one, several, mixed, masked and effect-less layers, and an instance that draws its component's effects; no row in `Layer effects`; each control's command is one undo step; all four kinds and a kind change; the limits' notice; the only effect cannot be removed.
- **V88-A7** U3: both menus, for a detached text and layer, on several nodes, on a style already in use, without styles, for a text below 0.5, and for a layer without effects; a regular text into a bold italic style; keyboard use, focus and `Back`; one undo step.
- **V88-A8** the new types and commands are exported with TSDoc, and a package's own ones are in the API list tests (types re-exported from `model` are not listed there); `host-api.md` and `requirements.md` describe them.
- **V88-A9** headed, main PC, Chrome and Edge, through the coordinator: in the studio, create an effect style from one rectangle, apply it to a second, edit the shadow in the panel and check that both change on the canvas and in a PNG export; change one directly and update the style from it; the same update for a text style. The V-39 suite (with V-81), V-54, V-62, V-70, E-41 effects and m8 specs still pass.

## 6. Disclosures

- A layer has one effect style, which is its whole list; two styles cannot be combined on one layer, and a layer cannot add its own effect beside the style's.
- An empty style is not possible: on an instance an empty list means "draw the component's effects" (E41-S10).
- An overridden layer inside an instance does not follow a style, even when it looks the same, unlike V81-E5's texts, because there the user overrode the effects themselves.
- `Update a style` asks which style to update; the editor does not remember which style a text or layer left.
- `Create style` and `Update a style` use the first run of the first selected text, or the first selected layer, and give that look to the whole of every selected one: a text with one bold word becomes uniform.
- An instance that draws its component's effects shows no style in the panel, though it follows the component's.
- `ids` counts a listed text as a user of the style before the update: words of its instances that have the style's old look change with it, even if that text never used the style.
- In a host without a text layout port, `updateTextStyle` with an auto-sized text in `ids` is refused with `editor.no-text-layout`, also when that text already has the new look.
- `Create style` stays two undo steps, as in V-39.
- Styles cannot be reordered or grouped, and a style's field cannot be bound to a variable. A layer copied into another document lost the binding (V39-Q6) until 2026-12-29; since then the effect style comes along ([V-157](viz-v157-paste-styles-across-files-contract.md)).
- A build from before this change rejects documents with the new keys. No build has been released.

## 7. Questions (adopted as recommended, 2026-12-24)

- **V88-Q1 extent.** (a) The whole effect list of a layer, as Figma (recommended). (b) A style per single effect. Adopted (a).
- **V88-Q2 direct edits.** (a) Detach (recommended: V39-Q2, V81-Q3). (b) Lock the rows of a bound layer. Adopted (a).
- **V88-Q3 the update command.** (a) The style's whole list (recommended: one rule for add, remove and edit). (b) Commands per effect index. Adopted (a).
- **V88-Q4 which style `Update a style` changes.** (a) The user picks it (recommended: a direct edit has already detached the text). (b) Remember the style that was left. Adopted (a).
- **V88-Q5 undo steps of an update.** (a) One, by `ids` on the update commands (recommended: with two commands, the instance texts of a directly edited text stay behind). (b) Two, as `Create style`. Adopted (a).
- **V88-Q6 effects of layers inside instances.** (a) Overrides never follow (recommended: V-39's rule). (b) Follow when they look alike, as V81-E5. Adopted (a).
- **V88-Q7 colour styles.** (a) Leave `Update a style` out of the colour menus (recommended: a colour style is changed with one well in the panel). (b) Add it there. Adopted (a).

## 8. Amended documents and unit

This contract owns its changes to V-39 (S3 to S7, E1 to E4, U2, U4 and the limits in section 8), V-81 (E1, U1, Q7 and section 6), V-54 (S5, S6), the `outlineStroke` bindings of V-75, and the Effects section of E41 and V-36. They get a pointer here, and `requirements.md` and `host-api.md` are updated with the code. The work is one unit and one PR. Its document change merges after those of V-85 (gradient text), V-86 (several strokes) and V-87 (rounded frame corners), which run in parallel PRs. The panel's list edits replace the helper behind `Layer effects` (`effectOverrideCommand`), which adds a layer blur for an inner shadow and ignores a kind change today; sharing one helper fixes that.

## 9. Record

- 2026-12-24, independent review of r1: NOT READY, one blocking item (updating a style from a directly edited component text left the instances' own words behind), nine should-fix and eight nits. All applied in r2; the blocking one by E1b, one command instead of two. r2 was not reviewed again before the implementation; its review covers E1b.
- 2026-12-24, independent review of the implementation and of E1b: READY WITH FOLLOW-UPS, no blocking item. Applied: `ids` naming a user of the style whose keys are in another order (a locked layer) no longer records an undo step; tests for gestures, scale and blend mode (A3), the depth limit with `ids`, a second listed text of another look, one undo step per panel control, and all kinds in `Layer effects`; the two `ids` limits are in section 6; A8's wording. Not applied: a listed text that already has the new look is still laid out again. `bindProperty` still records a step for the same reordered keys, as before this change. The changes made after the review were not reviewed again.
- V88-A1 to A8: `tests/unit/v88-effect-styles.test.ts`, `tests/unit/v88-effect-styles-ui.test.ts`, `tests/unit/v37-ui.test.ts` and `tests/unit/m8-u6-host-api.test.ts` pass, and `tests/v39-styles/v88-effect-styles.spec.ts` passes in headless Chromium, with the shadows measured in the PNG export.
- Synced with V-85, V-86, V-90, V-91 and V-92 (2026-12-24): each outline of several strokes stays unbound in the group, which holds the effect style, and the number fields of a style's effects take V-92's rules. The merges were not reviewed again.
- V88-A9, 2026-12-24, main PC at 402a96dea866409a3b6df7f89d1f22d399fa3418: 102 of 102 passed. Chrome and Edge each: v39-styles 8/8 (the V-88 tests among them), v54-copy-style 1/1, v62-panel-names 5/5, v70-text-formatting 6/6, v92-number-fields 5/5, e41-studio 8/8, m8 18/18. The PC had real input during the run.
