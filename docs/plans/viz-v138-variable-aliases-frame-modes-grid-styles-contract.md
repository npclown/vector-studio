# V-138 contract: variable aliases, variable modes on frames, and grid styles

Status: DRAFT 2026-12-27 (KST), awaiting independent review (record in section 13); Full tier (document format, public commands, a binding key, product behaviour). Planning only: this file is the contract, and each unit of section 9 is implemented in its own thread from it. Visualization-track item [V-138](d9-visualization-track.md#status-index), the last line of the ranked gap audit of 2026-12-24 ("grid styles, variable aliases, per-frame modes"), taken by the coordinator under the user's standing instruction of 2026-12-25 to keep going with the next step. Questions V138-Q1 to Q13 (section 10) are adopted as recommended under the user's instruction of 2026-12-24 (추천안 자동 채택, recommended option auto-adopted, 2026-12-27).

Owners: this file owns the alias value of a variable, the `variableMode` field of a node, the grid style table and its binding key, criteria V138-A01 to A14 and the units. The [V-39](viz-v39-styles-variables-contract.md) contract keeps every other rule of variables, bindings and the Local styles panel, [V-88](viz-v88-effect-styles-contract.md) the pattern of a style table that part C follows, [V-38](viz-v38-rulers-guides-grids-contract.md) layout grids, [M7](mvp-m7-symbols-contract.md), [V-122](viz-v122-nested-instances-component-properties-contract.md) and [V-125](viz-v125-layout-components-contract.md) expansions, [M8](mvp-m8-host-api-ui-contract.md) the packages' public exports, and [V-121](viz-v121-newer-documents-contract.md) the format revision. They stay in force except as section 2.2 lists.

Terms. A variable's **stored value** in a mode is what the document holds: a colour, a number or an alias. Its **resolved value** in a mode is the colour or number reached by following aliases in that mode. A node's **effective mode** is defined in B-S2. The **mode holders** are frames, components (`symbol`) and instances.

## 1. What a person sees

1. **A variable that refers to another.** In the Local styles panel, a value of a variable can be set to another variable of the same type ("Use a variable"). It then shows that variable's name and follows its value, in that mode. This is how a token such as "Button background" points at a palette colour such as "Blue 500".
2. **A mode on a frame.** A frame, a component or an instance gets a "Variable mode" choice in the property panel: "Auto" or one of the document's modes. Everything inside it that is bound to a variable takes that mode's value, on the canvas and in every export, so that a Light and a Dark version of one design can sit side by side on one page. A layer moved or pasted into such a frame takes its mode. An instance shows its component in the mode of the place where the instance sits.
3. **Grid styles.** The layout grids of a frame can be saved as a named style, applied to other frames, and edited once for all of them, as colour, text and effect styles are.

Out of scope (section 11): variable collections, string and boolean variables, modes on groups or pages, variables inside a style, and a marker for the mode in the layer list.

## 2. Starting point and changes to earlier rules

### 2.1 Starting point (main at 61685489)

- **Variables.** `DocumentV8.variables` is `{ modes, mode, items }`, 1 to 16 modes, 1 to 1,000 variables, each with exactly one colour or number per mode (V39-S2). `mode` is the one active mode of the document. A bound property holds its concrete value beside the binding (V39-Q1), and the document is valid only if the two agree (V39-S5). `bindingHolds`, `resolvedValue` and `bindingRangeFits` of `packages/model/src/bindings.ts` read `variable.values[mode]` directly.
- **Passes.** A table command rewrites every bound node that no longer holds (`resync` of `table-commands.ts`, V39-E1). At the end of every draft, each touched node loses the bindings that no longer hold (`detachBindings` of `draft.ts`, V39-E4). So today a bound layer moved anywhere keeps its binding, since there is one mode.
- **Instances.** An expansion node is a copy of its source node, concrete values and `bindings` included (V39-S9); `expansion.ts` reads no table. `ExpansionCache` reuses expanded levels between instances of one component, and V-122 notes that "an instance can move without its content changing". The projector, hit test, eyedropper, visual bounds and every export read the same expansions.
- **Bound properties and layout.** The six variable keys bind fill, stroke colour, text colour, opacity, stroke width and corner radius. None of them is an input of auto layout, instance layout or text layout (`auto-layout.ts`, `instance-layout.ts` and `instance-sizes.ts` read no stroke). A unit that finds otherwise stops and reports.
- **Styles.** The tables are `colorStyles`, `textStyles`, `effectStyles`; `BINDING_KEYS` ends with `textStyle`, `effectStyle`. `layoutGrids` (1 to 16 grids) lives on frames and components, is edited through `setNodeProps`, is scaled by the scale tool (V-108), is given to the frame by `detachInstances`, is not drawn for instances and is not exported. Copy style (V-54) does not carry it.
- **Fragments** carry no table (V39-S8, Q6). `FORMAT_REVISION` is 9, and V-134's U1 takes 10.
- **Packages.** `ui` may import only `@vector-studio/react`, which re-exports `editor-core`'s types and some of its values (M8-T2, with the lists its tests pin).

### 2.2 Changes to earlier rules

- V39-S2 (a value is a colour or a number): or an alias (A-S1). V39-S5 and S6 (the value of a variable binding is the active mode's): the resolved value in the node's effective mode (A-S2, B-S3). V39-E1 (resync) and E2 (bind) use the same value. V39-E3 gains one code and two places (A-E2). V39-E4 (a touched node loses a binding whose value differs) keeps its rule but runs after the new follow pass (B-E2), and V39-E5 (paste keeps a binding only if the value holds) widens to B-E3.
- V39-S9 and V122 (an expansion node copies its source's values): variable-bound values are set again for the place of the instance (B-X1), so an expansion depends on where its instance sits.
- V39-S3, S4, S6, S7, U4 and V88-S3, S4: a fourth style table and a ninth binding key (part C). V38-U1: the Layout grid section gets a first row. V38-S2 (`detachInstances` gives the frame the component's grids): and the binding (C-E3).
- V39 section 8 loses the limits "no per-frame mode" and "no aliasing", and "grid styles" from its list of missing styles. Each earlier contract gets a pointer to this file in the unit that makes the change true, and `docs/requirements.md` and `docs/host-api.md` get the sentences that unit makes true.
- V121-F4: three revisions, one per unit that changes the format (section 9). M8-T2: the values `react` and `ui` re-export gain `resolvedVariableValue` (A-S2).
- Nothing changes for a document without an alias, a `variableMode` and a grid style: its text, its expansions (the same objects) and its exports are today's (A01, A05, A08, A11).

## 3. Part A: aliases

- **V138-A-S1 the value.** A value in a variable's `values` may be `{ alias: id }`, exactly that key, with a valid ID. The document check adds, after V39-S6 (3) and before the node bindings, for each variable in table order and each mode in mode order: an alias that names no variable is `document.dangling-reference`; one that names a variable of the other type, or whose chain in that mode comes back to a variable already on it (a loop, the variable itself included), is `document.invalid-field`; each at `/variables/items/<index>/values/<mode>`. Loops are judged per mode: A may refer to B in one mode and B to A in another. There is no other limit on a chain's length.
- **V138-A-S2 resolution.** `resolvedVariableValue(tables, id, mode)` of `model` follows aliases in `mode` to a colour or number, and answers `undefined` for a missing variable, mode or target and for a loop. `resolvedValue`, `bindingHolds` and `bindingRangeFits` use it, so V39-S5's range rule (a bound number variable is in range in every mode) reads resolved values. `editor-core` exports the function, and `react` and `ui` re-export it for the panel.
- **V138-A-S3 format.** A stored alias is written `{ "alias": "<id>" }` in the value's place. The unit raises `FORMAT_REVISION` by one with the entry `{ item: 'V-138 variable aliases', uses }`, true when any stored value is an alias.
- **V138-A-E1 commands.** `updateVariable { id, values }` takes `{ alias: id }` for a mode. `createVariable` keeps taking a colour or number. `addVariableMode` copies each variable's stored value of the active mode, an alias as an alias. After any change, resync (V39-E1) rewrites the users of every variable whose resolved value changed, which the existing scan of all nodes already does.
- **V138-A-E2 failures of `updateVariable`,** in V39-E3's order with these additions: a value that is neither a value of the variable's type nor exactly `{ alias: <valid ID> }` is `editor.invalid-command` at `/values/<mode>` (before an unknown mode, as today); then, after `editor.unknown-mode`: an alias naming no variable, `editor.unknown-variable`; one of the other type, `editor.binding-type`; one that closes a loop in that mode, `editor.alias-cycle` (new code); then `editor.binding-range` when, after the change, any variable whose resolved value changed has a value in some mode out of the range of a property bound to it. Today only the changed variable's own users are checked. A refusal changes nothing.
- **V138-A-E3 removing a target.** `removeVariable` first gives every stored value that names the removed variable that variable's own stored value of the same mode (a colour, a number, or its alias to a third variable), so no resolved value of another variable changes; then V39-Q7 applies to its own users. One undo step.
- **V138-A-U1 panel (`ui`).** In the Variables group of Local styles, each value cell gets a button after it, accessible name `Variable <n> mode <m> link`, test ID `variable-<n>-link-<mode>`, which opens V-39's menu with the heading "Use a variable", the other variables of the same type that would not close a loop in that mode (name, then swatch or number of the resolved value), and "Detach" when the cell is an alias. An empty list says "No other variables". Choosing one sends `updateVariable` with the alias. A cell that is an alias shows a chip with the target's name and the resolved value in place of the colour well or number field; "Detach" writes the resolved value as the stored value. The style and bind menus and the chips of bound rows show resolved values.

## 4. Part B: variable modes on frames, components and instances

- **V138-B-S1 the field.** A `frame`, `symbol` or `instance` may hold `variableMode`, a valid ID, written immediately before `bindings`. On another node type the key is `document.invalid-field`. A document check after V39-S6 (3): a `variableMode` naming no mode (or any, in a document without variables) is `document.dangling-reference` at `/nodes/<id>/variableMode`. Fragments run the node rule only. The unit raises `FORMAT_REVISION` by one with `{ item: 'V-138 variable modes on frames', uses }`, true when any node has the key.
- **V138-B-S2 effective mode.** Of a document node: its own `variableMode`, else that of its nearest ancestor that has one, else `variables.mode`. A component's own layers therefore show the mode of the component, or of the place where the component is defined.
- **V138-B-S3 consistency.** V39-S5 for a variable binding reads the resolved value in the node's effective mode. Style bindings are untouched.
- **V138-B-E1 setting it.** `setNodeProps` takes `variableMode`: a mode ID, or `null` to remove it, on mode holders only (`editor.invalid-command` at `/props/variableMode` on another type or for a value that is neither; `editor.unknown-mode` for an ID that names no mode). One undo step, none without a change. `bindProperty` (V39-E2) and resync (V39-E1, also for `setVariableMode`) write each node's value of its effective mode. `removeVariableMode` also removes `variableMode` from every node that names the removed mode, in the same step, before its resync.
- **V138-B-E2 follow pass.** At the end of every draft, before the draft's layout and text passes and before V39-E4: every node whose effective mode in the result differs from its effective mode in the draft's base (because it or an ancestor was moved to another parent, or a `variableMode` at or above it changed) gets, for each variable binding it had in the base whose property still has the base's value, the resolved value of the new effective mode. A binding whose property the draft also edited is left to V39-E4, which drops it. So a move between a Light and a Dark frame recolours, and a direct edit still detaches.
- **V138-B-E3 new bindings.** For a binding that a node did not have in the draft's base (a pasted, duplicated or detached node, or a key written by "Paste style"), other than one `bindProperty` wrote: when its value is the variable's resolved value in the node's effective mode it is kept; else when it is the resolved value in another mode (the first in mode order), the property takes the effective mode's value and the binding is kept; else V39-E4 drops it. A pasted node's `variableMode` that names no mode of the target document is removed.
- **V138-B-X1 instances.** The **place mode** of an expansion node is: the `variableMode` of the nearest mode holder strictly above it inside the shown component (the component's root left out), an inner instance's own key before its component's; else the instance's own `variableMode`; else its component's; else the effective mode of the instance where it sits (for a nested instance, its own place mode in the outer expansion). Each expansion node, and the instance's own appearance taken from the component (fills, strokes, radii), gets for each variable binding copied from its source the resolved value of its place mode, where that differs from the copied value. A property that an entry of `overrides`, a text override or a component property supplies is left as it is. The pass runs on the finished expansion (2.1: no bound property is a layout input). Reuse between instances in `ExpansionCache` must give the result of computing each instance alone; a document in which no node has `variableMode` takes none of this and returns today's objects.
- **V138-B-X2 detach.** `detachInstances` and a detaching paste give the frame the instance's `variableMode`, else the component's, and the copies the expansion's values, so their bindings hold.
- **V138-B-U1 panel (`ui`).** When every selected node is a mode holder and the document has two or more modes, the property panel shows the row "Variable mode": a select, accessible name `Variable mode`, test ID `variable-mode`, with "Auto (<name>)", naming the mode the first selected node would follow without its own key, then each mode by name, and "Mixed" when the selection differs. A choice is one `setNodeProps` over the selection. The "Active mode" select of Local styles stays the document's mode, which "Auto" follows outside every mode holder.

## 5. Part C: grid styles

Every rule of V-88 for effect styles holds for grid styles with the names below, except V88-E1b (`ids`), V88-E4 (instances draw no grids) and V88-U3.

- **V138-C-S1 table.** `DocumentV8.gridStyles?`, 1 to 1,000 entries, removed with its last: `type GridStyle = { id; name; grids: readonly LayoutGrid[] }`, `grids` with 1 to 16 entries under V38-S2's rules. It is read and written after `effectStyles` and before `variables`, and its IDs are claimed after the effect styles'.
- **V138-C-S2 binding.** `BindingKey` gains `gridStyle`, last in the order, allowed on `frame` and `symbol`, taking `{ style }` of a grid style and nothing else (V88-S3's codes). It binds the node's `layoutGrids`, equal when both lists have the same grids in order with every field equal, colour per channel and `visible` included; a node without grids has no value, so the binding does not hold.
- **V138-C-S3 format.** The unit raises `FORMAT_REVISION` by one with `{ item: 'V-138 grid styles', uses }`, true when the table is written.
- **V138-C-E1 commands.** `createGridStyle { name, grids }` (returns `[id]`), `updateGridStyle { id, name?, grids? }` (whole list, then resync), `removeGridStyle { id }` (users keep their grids) and `bindProperty { ids, key: 'gridStyle', ref }`. Failures follow V88-E2 with `/grids` for `/effects`: a list that is not a list, is empty or has more than 16 entries is `editor.invalid-command` at `/grids`; a bad grid at the model's path under `/grids`. Each is one undo step, none without a change.
- **V138-C-E2 detaching.** A `setNodeProps` that changes `layoutGrids` and the scale tool (which scales grid sizes) detach by V39-E4; a resize or a move does not.
- **V138-C-E3 copies.** Duplicate and paste keep the binding where it holds. `detachInstances` and a detaching paste give the frame the component's binding with its grids. Copy style does not carry grids or the binding, as today.
- **V138-C-U1 Layout grid section.** Its first row is "Grid style" (test ID `grid-style`): V-39's chip and menu with the grid styles (name, then a summary such as `Grid 10`, `5 columns`, `3 rows`, joined by commas), "Create style" (from the frame's grids, named `Grid style <n>`, then bound: two undo steps, as V-39; left out when the frame has no grids) and "Detach". An empty menu says "No grid styles". The grid rows stay editable on a bound frame.
- **V138-C-U2 Local styles.** A group "Grid styles" follows "Effect styles": per style its name (editable), the summary, "Edit" (the Layout grid section's controls on the style's list, each edit one `updateGridStyle`; remove is disabled on the only grid) and delete; `+` (accessible name `Add grid style`) adds `Grid style <n>` with V38-U1's default uniform grid. Test IDs follow V-88's with `grid-style-<n>-…`.

## 6. Other readers

- **Undo and redo** restore documents and run no pass (V39-E4). Each command above is one step.
- **Exports** (PNG, JPEG, SVG, PDF, "Copy as") read concrete values and expansions, so they show each frame's mode with no change of their own; an export holds no variable, alias or mode. Layout grids and their styles are not exported.
- **Copy and paste between documents.** Fragments still carry no table: in a document without the same variable or style the pasted layers keep their look and lose the binding (V39-E5), and B-E3 removes an unknown `variableMode`. Aliases never travel, since they live in the table.
- **Eyedropper, hit test, visual bounds, "Select same"** read documents and expansions and need no change.
- **No pipeline, shader, scene contract or renderer change** in any unit.

## 7. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V138-A01 | A-S1 to S3: an alias parses, validates and serializes; each refusal (unknown target, other type, a loop of one, two and three variables, a malformed alias) with its code and path; a loop in one mode only; opposite aliases in two modes accepted; the range rule through an alias; the revision is the new one with an alias and unchanged without; the next number answers `document.newer-version`; documents without one are byte-equal | Unit |
| V138-A02 | A-E1 to E3: set and replace an alias; each failure in order and no change on refusal; a bound layer follows a change of the target, across two pages and through a chain of three; `binding-range` for a dependent's user; `addVariableMode` copies the alias; `removeVariable` of the middle of a chain keeps the outer one's value and link; one undo step each; `validateDocument` passes after each | Unit |
| V138-A03 | A-U1: the button, the menu without looping candidates, the empty text, the chip, "Detach", resolved values in the style and bind menus; M8 export lists | Unit (ui) |
| V138-A04 | In the studio: two colour variables, one set to use the other, a rectangle bound to the first recolours when the second changes, in both modes; reload keeps it; a PNG export holds the colour | Browser `test:v39-styles`, headed Chrome and Edge |
| V138-A05 | B-S1 to S3: the key on each mode holder, refused elsewhere; a dangling mode; effective mode through three levels; S5 with a bound child in a Dark frame; the revision rule as A01; byte-equal documents without the key | Unit |
| V138-A06 | B-E1 to E3: set, change and remove the key (children at two depths and the frame's own fill follow, one step); `bindProperty` inside a Dark frame; `setVariableMode` leaves a Dark frame's content alone; `removeVariableMode` removes the key and its users follow; a drag and a layer-list move between Light and Dark recolour and keep the binding; a move with a direct edit in one draft detaches; duplicate into, paste into and "Paste style" onto another mode follow; a pasted value that matches no mode detaches; an unknown pasted `variableMode` is removed; undo of each; `validateDocument` passes after each | Unit |
| V138-A07 | B-X1, X2: one component with a colour, an opacity and a text binding, shown by instances in Light, in a Dark frame, with its own key, and under a component with a key; an inner frame with a key; a nested instance two levels deep; an override, a text override and a component property are left; detach gives the frame the key and bindings that hold; the PNG and SVG export of the Dark frame hold the Dark colours | Unit |
| V138-A08 | B-X1: in a document without `variableMode`, every expansion is the same object as on the unit's parent commit's code path (the cache's `computed` counts of the V-122 and V-125 reuse tests are unchanged); two instances of one component in different modes both come out right in either order of expansion, and again after a move of one | Unit |
| V138-A09 | B-U1: the row for one and several mode holders, hidden with one mode or another node type, "Auto (<name>)", "Mixed", the command sent | Unit (ui) |
| V138-A10 | In the studio: a frame set to the second mode recolours its bound content and an instance inside it, a rectangle dragged in from outside recolours, undo restores; PNG export of both frames; reload keeps it | Browser `test:v39-styles`, headed Chrome and Edge |
| V138-A11 | C-S1 to S3, C-E1 to E3: as V88-A1 to A3 and A5 for the new table, key and commands, with the scale tool, `detachInstances` and copy style cases; the revision rule as A01 | Unit |
| V138-A12 | C-U1, U2: models and markup, summaries, "Create style" in two steps and left out without grids, the only grid cannot be removed, each control one command | Unit (ui) |
| V138-A13 | In the studio: a style created from one frame's columns, applied to a second frame, edited in Local styles so that both frames' columns change on the canvas overlay; a direct edit detaches; reload keeps it | Browser `test:v39-styles`, headed Chrome and Edge |
| V138-A14 | In every unit: new exports carry TSDoc and enter the M8 lists; `docs/host-api.md` and `docs/requirements.md` hold the sentences the unit makes true; `pnpm check`, `pnpm build`; the V-39, V-81, V-88 and m8 browser suites still pass headed | M8 tests, review, headed |

Headed runs are the area tier on the main PC through the coordinator; the cloud check is the headless project of `test:v39-styles`. No planned check sends a key to the operating system: the browser specs use page-level mouse and keyboard input only.

## 8. Limits to tell the user

- One list of variables with one list of modes, colours and numbers only. A style's paint cannot use a variable.
- A mode can be set on frames, components and instances, not on groups, pages or single shapes. The layer list does not mark a frame that has one.
- Inside an instance, a colour that was overridden for that instance does not follow the mode; only untouched, variable-bound values do.
- A layer pasted with a value that matches the variable in some mode takes the mode of the place it lands in, even if the match is a coincidence; a value that matches no mode detaches.
- Pasting into another document keeps the look and drops variables, modes and styles, as today.
- A grid style is the whole grid list of a frame. "Update a style" is not offered for grid styles, grid numbers cannot use variables, and copy style does not carry grids.
- Builds before each unit refuse a document that uses its addition and keep it (V-121).
- Backlog: collections and other variable types; modes on pages; a mode marker in the layer list; "Update a style" for grids; variables in styles.

## 9. Units

Each unit is one pull request from its own thread, one at a time, in this order. The first starts after V-134's U1 (revision 10) has merged; each format unit takes the next free revision number when it merges (11, 12 and 13 if nothing else comes between).

| Unit | Holds | Criteria | A person sees |
| --- | --- | --- | --- |
| U1 | Part A: model, commands, panel, studio test | A01 to A04, A14 | A variable can use another variable |
| U2 | B-S1 to S3, B-E1 to E3 | A05, A06, A14 | Nothing in the studio; a host can set a frame's mode by command, and instances do not follow yet |
| U3 | B-X1, X2 | A07, A08, A14 | Nothing in the studio |
| U4 | B-U1, studio test | A09, A10, A14 | "Variable mode" on frames, components and instances |
| U5 | Part C | A11 to A13, A14 | Grid styles |

U2 accepts the key on instances although their content follows only from U3; no build is released between them and U4 is the first to show the control. U5 depends on no other unit and may be taken first if the coordinator prefers. The studio at :4194 is relaunched after U1, U4 and U5.

## 10. Questions (recommended option first; all (a) adopted, 추천안 자동 채택 2026-12-27)

- **V138-Q1 one contract or three.** (a) One contract with five units: the three parts amend the same paragraphs of V-39 (S3 to S7, E1 to E4), and A and B share one resolution rule. (b) Three contracts, with three sets of amendments to keep in step.
- **V138-Q2 what an alias is.** (a) A value of one mode refers to a variable, as Figma. (b) A whole variable refers to another, which cannot say "Light uses Blue, Dark uses Navy".
- **V138-Q3 loops.** (a) Refused by the command and invalid in a stored document. (b) Accepted and shown as an error value.
- **V138-Q4 removing a variable that others use.** (a) They take its stored value, so nothing changes colour. (b) Refuse while used. (c) They keep a dangling alias.
- **V138-Q5 where a mode can be set.** (a) Frames, components and instances. (b) Also groups and pages, each of which needs its own panel place.
- **V138-Q6 storage.** (a) Concrete values kept in step by commands (V39-Q1), so the projector, renderer and exports do not change. (b) Resolve at projection.
- **V138-Q7 moving a bound layer into another mode.** (a) It follows the new mode. (b) It detaches, which today's V39-E4 would do.
- **V138-Q8 instances.** (a) An instance follows the place where it sits; its own mode wins over its component's, which wins over the place. (b) An instance always shows its component's stored colours.
- **V138-Q9 overrides in an instance.** (a) Left alone (V88-Q6). (b) Rebound when they match a mode.
- **V138-Q10 pasted layers.** (a) Follow the landing mode when the value matches some mode. (b) Keep only what holds where they land, which detaches most pastes into a Dark frame.
- **V138-Q11 the command for a mode.** (a) A `setNodeProps` key (V38-Q7). (b) A new command.
- **V138-Q12 a grid style's extent.** (a) The whole list (V88-Q1). (b) One grid.
- **V138-Q13 "Update a style" for grids.** (a) Not now. (b) With `ids`, as V88-E1b.

## 11. Out of scope

Variable collections, string and boolean variables, scoping, modes on groups and pages, variables in styles, grid numbers bound to variables, tables carried by fragments, and any renderer or export change.

## 12. Hand checks for the user

The unit's thread corrects any word below that differs from the screen before it gives the steps to the user. Each starts from an empty canvas in the studio (http://127.0.0.1:4194, "New file").

**After U1 (aliases).**
1. Click an empty place on the canvas so that nothing is selected. The right column shows "Local styles".
2. Under "Variables", press "+ colour" twice. Two rows appear, "Color 1" and "Color 2".
3. Click the colour well of "Color 2" and choose a clear red.
4. In the row "Color 1", press the small button after the colour well (its tooltip is "Variable 1 mode 1 link"). A menu with the heading "Use a variable" opens. Choose "Color 2". The row now shows a chip "Color 2" in place of the colour well.
5. Choose the Rectangle tool and drag a rectangle on the canvas. With it selected, press the "Fill style" button (four dots) in the Fill row and choose "Color 1". The rectangle turns red.
6. Click an empty place, then change the colour of "Color 2" to blue. Expected: the rectangle turns blue.
7. Press the button after "Color 2" and open the menu. Expected: "Color 1" is not in the list ("No other variables"), since that would be a loop.
8. Press the "×" of "Color 2". Expected: the rectangle stays blue, and "Color 1" shows a blue colour well again.

**After U4 (modes on frames).**
1. Click an empty place. Under "Variables" press "+ colour", then "+ mode". The row "Color 1" now has two colour wells. Set the first to white and the second to black.
2. Choose the Frame tool and drag two frames side by side. In each, draw a rectangle with the Rectangle tool, select it, press "Fill style" and choose "Color 1". Both rectangles are white.
3. Select the second frame. In the property panel, find "Variable mode", which shows "Auto (Mode 1)", and choose "Mode 2". Expected: the rectangle in the second frame turns black; the first stays white.
4. Drag the white rectangle from the first frame into the second. Expected: it turns black as it lands. Press Ctrl+Z: it is back in the first frame and white.
5. Select the rectangle in the first frame, right-click, open "Component" and choose "Create symbol", then right-click the component, open "Component" and choose "Create instance". Drag the instance into the second frame. Expected: the instance's rectangle is black while the component's stays white.
6. Select the second frame and export it as PNG from the Export section. Expected: the picture shows the black rectangles.

**After U5 (grid styles).**
1. Choose the Frame tool and drag two frames. Select the first; in "Layout grid" press "+ Columns". Red columns show (turn on "Layout grids" in the top bar if they do not).
2. In the row "Grid style" at the top of that section, open the menu and choose "Create style". The row shows "Grid style 1".
3. Select the second frame, open "Grid style" and choose "Grid style 1". Expected: it gets the same columns.
4. Click an empty place. Under "Grid styles" in "Local styles", press "Edit" on "Grid style 1" and change the count from 5 to 3. Expected: both frames show 3 columns.
5. Select the first frame and change its gutter in "Layout grid". Expected: its "Grid style" row no longer shows the style; the second frame still does.

## 13. Record

- 2026-12-27 (KST): written from main 61685489. `FORMAT_REVISION` 9 there, 10 reserved by V-134's U1 (PR #732, open).
