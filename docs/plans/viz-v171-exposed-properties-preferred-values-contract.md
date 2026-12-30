# V-171 contract: properties of nested instances on the outer instance, and preferred values for instance swap

Status: DRAFT 2026-12-31 (KST); Full tier (document format, public commands, product behaviour). Planning only: this file is the contract, and each unit of section 9 is implemented in its own thread from it. Visualization-track item [V-171](d9-visualization-track.md#status-index), item 25 of the ranked gap audit of 2026-12-28 ("exposed nested instance properties, preferred values"); the coordinator's pick under the user's standing instruction to keep going, not typed by the user. Questions V171-Q1 to Q9 (section 11) are adopted as recommended under the user's instruction of 2026-12-24 (추천안 자동 채택, recommended option auto-adopted, 2026-12-31).

Owners: this file owns the node key `exposed`, the key `preferred` of a component property, the commands `setInstanceExposed` and `setPreferredValues`, the controls of sections 6 and 7, criteria V171-A01 to A15 and the units. The [V-122 contract](viz-v122-nested-instances-component-properties-contract.md) keeps nested instances, override keys, component properties and their panel sections, [V-101](viz-v101-component-list-swap-contract.md) the component rows, [V-159](viz-v159-reorder-component-properties-contract.md) the order of properties, [V-121](viz-v121-newer-documents-contract.md) the format revision, [V-146](viz-v146-panel-order-contract.md) the panel's order and heights, [V-162](viz-v162-korean-ui-dark-theme-contract.md) the words on screen. They stay in force except as section 2.2 lists.

Terms, as in V-122. A **component** is a `symbol` outside a set, or a `symbolSet` with its variants; its **component ID** is that node's ID, which is what the rows of V101-L1 carry. A **nested instance** is an `instance` node with a `symbol` ancestor. An **exposed instance** is a nested instance that holds `exposed`. The **key** of a layer inside an instance is its override key (V122-K1).

## 1. What a person sees

1. **"Expose properties"**: inside a component, a nested instance (an icon inside a button) gets a switch. With it on, every instance of the button shows a section named after the icon, right below its own "Properties": the icon's component menu, its variant menus and its component properties. A person changes the icon of one button without opening the Layers list and looking for the icon. If the icon's own component exposes an instance, that one shows too.
2. **"Preferred values"**: an instance swap property gets a list of components that suit it (the icons, for an "Icon" property). The property's menu on an instance shows them first, under "Preferred", and every other component below.
3. Both are part of the document: there after a reload, in a copy and in a duplicate.
4. Nothing drawn changes. A value set in the new section is the override that the Layers list writes today, and a preferred value is a suggestion: any component can still be chosen.

Not in this item (section 10): exposing single properties of a nested instance; the order of the sections; thumbnails or a search in a menu; preferred values in the plain "Component" menus.

## 2. Starting point and changes to earlier rules

### 2.1 Starting point (main at fc96258c)

- **Values exist already.** An instance stores the values of a nested instance under that instance's key: `overrides[key].symbol` for its component or variant, `overrides[key].properties` for its component properties, by `setInstanceOverride` and `setInstanceProperty` with `node` (V122-K2, K4, P6). The expansion reads them (V122-X2, P4). Only the panel is missing: these controls show after the nested instance is focused in the "Layers of …" list (`NestedInstanceSection` and `ValuesSection` with `layer`, in `ui/property-panel.tsx` and `ui/component-properties.tsx`; models in `component-property-model.ts`, `variant-model.ts` and `nested-layers.ts`). V-122 section 11 discloses it.
- **Definitions.** A `ComponentProperty` is exactly `{ id, name, type }` (`model/types.ts`, read by `readComponentProperties` of `parse.ts`); another key is `document.invalid-field`. An unknown key on an instance node is refused too. So each new key is a format change by V121-F4. `FORMAT_REVISION` is 25; V-170 U2 takes 26.
- **Upkeep of `propertyRefs`.** The draft's last step drops a reference of a node that left every component or changed its type (`dropPropertyRefs` of `editor-core/draft.ts`, V122-P7); `copyFragment` writes none on a node without a copied `symbol` ancestor (V122-C5).
- **Menus.** A swap property's control is a `Choice` with the rows of `componentRows` (V101-L1), flat. The blend-mode menu of `ui/appearance-panel.tsx` is the one menu with `optgroup`s today.

### 2.2 Changes to earlier rules

- V121-F4: revision 27 (S3). U1 corrects the closing sentence of V121-F4 that names the latest revision.
- V-122 section 1 (out of scope) and section 11: "exposing a nested instance's properties" and "preferred values of a swap property" are supported by this file. V122-P1: a definition of the type `instanceSwap` may hold `preferred` (S2). V122-P2: a nested instance may hold `exposed` (S1). V122-P5 and P6: two more commands (section 4). V122-P7 and C3 to C5: upkeep of both keys (section 5). V122-U3 to U5: one button a swap property's row, one switch and the sections of an exposed instance (sections 6 and 7).
- V122-C5, rule (2) of M7 section 6: the comparison of a carried source with the target leaves `preferred` out on both sides (K4).
- V146-A2: the new controls join the committed control list where a listed selection shows them. The panel of a selection without an exposed instance, a nested instance or a swap property is exactly as tall as today.
- Each contract named here gets a dated pointer to this file in the unit that makes the change true, and `docs/requirements.md` (Symbols) and `docs/host-api.md` the sentences that unit makes true.
- Nothing changes for a document without the two keys: its text, its scene, its exports, every command's result and every other control are what they are today (A01, A03, A08).

## 3. Model and format (U1)

- **V171-S1 `exposed`.** A v8 `instance` node with a `symbol` ancestor may hold `exposed: true`. Absent means not exposed. Any other value, `false` included, and the key on an instance without a `symbol` ancestor are `document.invalid-field` at `<node path>/exposed`; on another node type the key is unknown, as today. It is written as the node's last key, after `properties`. In a fragment the rule holds in `nodes` and in `sourceNodes`, with the copied `symbol` ancestors of that map.
- **V171-S2 `preferred`.** A definition whose `type` is `instanceSwap` may hold `preferred`, written after `type`: a list of 1 to 64 distinct strings of the ID form, in the author's order. Not a list, an empty list, more than 64 entries, an entry of another form, a repeated entry (at the later one) and the key on a definition of another type are `document.invalid-field` at the place. An entry is meant to be a component ID. Whether it names one is not checked: an entry that names a variant stands for its set, and an entry that names no node, or a node that is no `symbol` and no `symbolSet`, is valid and has no effect (as V122-Q8 for references). An entry is not a stored reference of V122-S2: it makes no cycle, is not counted by a cap, and no fragment carries a component for it.
- **V171-S3 format revision (V121-F4).** U1 raises `FORMAT_REVISION` to 27 with the entry `{ revision: 27, item: 'V-171 exposed instances and preferred values', uses }`; `uses` is true when an instance holds `exposed` or a definition holds `preferred`, for the clipboard's holder too. A document without the keys is written byte for byte as before, with the stamp it had. No `schemaVersion` change and no migration. If another unit has taken 27 by then, U1 takes the next free number and renumbers this entry in the same pull request.
- **V171-S4 no effect on what is drawn.** The expansion, the projector, hit testing, bounds, exports, the cycle rule, the depth rules and the caps do not read either key. Two documents that differ only in these keys give the same scene and the same export text.
- **V171-S5 older and newer builds.** A build before U1 answers `document.newer-version` for a document with a key and keeps it (V121-F3, F5), and refuses a fragment with one as it refuses any fragment with a field it does not know. A build with U1 reads every older document unchanged.

## 4. Commands (U1)

Both join the public command union, `docs/host-api.md` and the export lists. A command that changes nothing records no step; each is one undo step.

- **V171-C1 `setInstanceExposed { ids, exposed }`.** `ids` is a list of one or more distinct node IDs of the active page, `exposed` a boolean. Codes in order: `editor.invalid-command` (at `/ids` or `/exposed`), `editor.unknown-node` (an ID that names no node of the active page), `editor.not-an-instance` (a node of another type), `editor.invalid-property` at `/ids/<index>` for the first instance without a `symbol` ancestor. `true` writes the key on each, `false` removes it.
- **V171-C2 `setPreferredValues { id, property, values }`.** `id` names a component as in V122-P5 (a `symbol` outside a set, a `symbolSet`, or a variant, which stands for its set; on any page), `property` one of its properties, `values` a list of strings. Codes in order: `editor.invalid-command` (shape, at `/id`, `/property`, `/values` or `/values/<index>` for an entry that is no string), `editor.unknown-node`, `editor.not-a-symbol`, `editor.invalid-property` at `/property` (unknown, or not of the type `instanceSwap`), `editor.not-a-symbol` at `/values/<index>` for the first entry that names no `symbol` and no `symbolSet` of the document, then `editor.invalid-property` at `/values` when more than 64 components remain. An entry that names a variant is stored as its set's ID; a component named twice is stored once, at its first place. The stored list replaces the property's whole list; an empty list removes the key. A component may list itself: a value that would close a cycle is refused when it is set (V122-P6), not when it is listed.

`addComponentProperty` is unchanged and makes a property without a list.

## 5. Upkeep (U1)

- **V171-K1 `exposed` follows its node.** A move inside a component or into another, a duplicate, a copy with its component and `combineAsVariants` keep it. It is removed in the same edit when its node stops being an instance with a `symbol` ancestor: a move out of every component, a detach (V122-C3, C4: the node that keeps its ID becomes a frame), a paste that detaches it, a paste outside a component. The draft's last step does this beside `dropPropertyRefs`. A copy that a detach makes of a nested instance (V122-C3) takes the flag of the node it copies and keeps it where the copy still has a `symbol` ancestor, so a card whose button is detached inside the card keeps showing the button's exposed icon. `copyFragment` writes no `exposed` on a node of `nodes` without a copied `symbol` ancestor. Overrides stored below an exposed instance are untouched by the flag coming or going.
- **V171-K2 `preferred` follows its definition.** `renameComponentProperty` and `moveComponentProperty` keep the list; `removeComponentProperty` removes it with the definition. In V122-P7: a symbol that leaves its set takes its copied definitions with their lists; of two definitions that merge as the same property the set's list stays; a definition appended with a fresh ID or a suffixed name keeps its list.
- **V171-K3 a removed component.** A command that removes a `symbol` or a `symbolSet` from the document removes that node's ID from every `preferred` list, in the same transaction, and a list left empty with it. One undo restores all of it byte for byte. A symbol that enters or leaves a set changes no list: an entry that names a variant stands for its set (S2).
- **V171-K4 clipboard and duplicate.** `copyFragment` writes a copied or carried component's definitions with their lists. On paste and on `duplicateNodes`, an entry that names a copied `symbol` or `symbolSet` is renamed to its copy, as V122-C5 renames a stored `symbol`; any other entry stays when a `symbol` or `symbolSet` of that ID is in the document after the command, and is removed otherwise. Rule (2) of M7 section 6 compares a carried source with the target without the `preferred` lists of either, so a list that differs between two documents never turns a pasted instance into a frame.

## 6. Panel: exposing (`ui`, U2)

- **V171-P1 the switch.** With one nested instance selected (the selection for which "Component properties" shows the "Swap property" menu, V122-U4), that section gains the switch "Expose properties" (`data-testid` `expose-properties`, `role="switch"`), on its own line below the menus. A press sends `setInstanceExposed` for that layer. It shows for every nested instance, also one whose component has no property and no variant, since a later swap can bring some.
- **V171-P2 the sections of exposed instances.** For the target instance of V-37 section 6.2 (the selected instance, or the focused one of a selected group), one section follows its "Properties" section, before "Layers of …", for each exposed instance of the component it shows, in the order of the rows of the Layers list. Each is followed, before the next, by the sections of the exposed instances of the component that the nested instance shows in this instance (V122-X2), and so on down while a key of at most 16 IDs exists (V122-K1). A section's legend is the nested instance's layer name, with the names of the nested instances above it joined by " / " before it at a deeper level.
- **V171-P3 what a section holds**, in this order, each as the focused nested instance shows it today and writing with the section's key as `node`: the Component menu (V122-U2, `setInstanceOverride` with `symbol`); the Variant menus when the shown component is a variant; one control a property of the shown component, with its "Reset" button (V122-U5, `setInstanceProperty`). Their accessible names carry the section's legend (C1 of section 8), so two sections with a property of one name stay apart. A section holds at least the Component menu.
- **V171-P4 a hidden instance has no section.** A section and those below it do not show while the nested instance is hidden in this instance: its own `visible`, or that of a layer above it inside the shown component, is false in effect (stored value, override or property value). Its stored values stay and show again with it.
- **V171-P5 a focused layer.** When a nested instance is focused in the Layers list, today's "Nested instance" and "Layer properties" sections are followed by the sections of the exposed instances of the component it shows, by P2 to P4 with the focused key before each key. A focused layer that is itself exposed shows in both places with the same values.
- **V171-P6 inside a component.** A nested instance selected inside its component is an instance, so P2 to P5 hold for it as for one on the page.
- **V171-P7 between units.** After U1 a host can set both keys by command and nothing shows. After U2 exposing is complete; after U3 preferred values are.

## 7. Panel: preferred values (`ui`, U3)

- **V171-V1 the list of a property.** In a component's property list (V122-U3), a row of the type "Instance swap" gains the button "Preferred values" (`data-testid` `component-property-preferred-<index>`, `aria-expanded`, the count of shown entries in its text when above 0). A press opens, below the row, one checkbox a component of the document: the preferred ones first in their stored order, then the others in V101-L1's order, with the labels of V101-L1. The list is at most eight rows tall and scrolls. Checking a component appends it to the list, unchecking removes it; each press sends one `setPreferredValues` with the whole list of shown preferred components, so an entry without effect (S2) is dropped by the first change. One row's list is open at a time, and it closes when the selection changes.
- **V171-V2 the menu of a value.** The Component menu of a swap property's control, in "Properties", "Layer properties" and a section of P3, shows two groups when the property has a preferred component in the document: "Preferred" with those components in the list's order, and "Other components" with the rest in V101-L1's order. Without one the menu is flat, as today. The chosen component shows in its group; the command is unchanged. `Choice` gains optional groups for this, drawn as `optgroup`s.
- **V171-V3 hand check.** U3's thread writes the user's hand check for the whole item, every step from an empty canvas with the exact words on screen, in the language the studio opens in on the user's PC.

## 8. Acceptance criteria

The studio criteria have a new spec, `tests/v171-exposed-preferred/`, with its own config and the script `test:v171-exposed-preferred`, which U2 creates and U3 extends. No test presses a system-level key.

**C1 words.** Keys added to both catalogues of `ui` (U2 the first six, U3 the rest):

| Key | English | Korean |
| --- | --- | --- |
| `property.expose` | Expose properties | 속성 노출 |
| `exposed.legend` | Properties of {layer} | {layer} 속성 |
| `exposed.component` | Component of {layer} | {layer} 컴포넌트 |
| `exposed.variant` | {layer} variant {name} | {layer} 배리언트 {name} |
| `exposed.value` | {layer} property {name} | {layer} 속성 {name} |
| `exposed.reset` | Reset {layer} property {name} | {layer} 속성 {name} 초기화 |
| `property.preferred` | Preferred values | 선호 값 |
| `property.preferredOf` | Preferred values of {name} | {name}의 선호 값 |
| `property.prefer` | Prefer {component} for {name} | {name}에 {component} 선호 |
| `property.group.preferred` | Preferred | 선호 |
| `property.group.other` | Other components | 다른 컴포넌트 |

| ID | Criterion | Evidence | Unit |
| --- | --- | --- | --- |
| V171-A01 | S1, S2, S5: both keys round-trip in their places; each bad value is refused with its path (`exposed: false`, `exposed` on a page-level instance and on a frame, `preferred` empty, with 65 entries, with a repeated entry, with a number, on a text property); lenient entries (no node, a rectangle, a variant) load; both keys are refused in a v7 document; committed fixtures without the keys are byte-equal | Unit (model) | U1 |
| V171-A02 | S3: revision 27 with either key alone, the old stamp without, the next number answers `document.newer-version`; the holder with no pages answers too | Unit (model) | U1 |
| V171-A03 | S4: for the three-level fixture of V-122 with every nested instance exposed and a preferred list on a swap property, the projection, the hit results on a grid, `visualBounds` and the SVG and PDF text equal those of the same document without the keys | Unit | U1 |
| V171-A04 | C1: sets and removes the key on one and on several nested instances; each code in order with its path; an instance on the page is refused and nothing is written; no step for no change; undo and redo byte for byte | Unit | U1 |
| V171-A05 | C2: a list is stored in order; a variant is stored as its set; a repeated component once; an empty list removes the key; each code in order with its path (a text property, an unknown entry, 65 components); `id` a symbol, a set and a variant; a component that lists itself; no step for no change; undo and redo | Unit | U1 |
| V171-A06 | K1: the flag stays through a move inside and between components, a duplicate, a copy of the component and `combineAsVariants`; it goes on a move to the page, on detach, on the deletion of its component, on a detached paste and on a paste outside a component; a button detached inside a card leaves an exposed icon instance in the card; a fragment's page-level instance carries none | Unit | U1 |
| V171-A07 | K2 to K4: the list through rename, move and removal of its property, through a symbol leaving and entering a set (the merge keeps the set's list); deleting a listed component, a listed set and a page that holds one removes the entries and an emptied key, and undo restores them; a card duplicated with its listed icon lists the copy; a card pasted into a document without the icon has no entry for it, with the icon has it; an instance copied to a document whose component differs only in `preferred` is pasted linked | Unit | U1 |
| V171-A08 | Nothing else moved: `pnpm check`, `pnpm build`, `pnpm test:unit` pass; the M8 export lists hold the new commands and types; the browser suites `test:v122-nested-instances`, `test:v122-component-properties`, `test:v159-reorder-properties`, `test:v101-component-list`, `test:v37-next-host`, `test:v121-newer-documents` and `test:m8-next-host` pass (U1 to U3), and `test:v146-panel-layout` and `test:v62-panel-names` with them (U2, U3) | CI; browser | U1, U2, U3 |
| V171-A09 | P1: the switch shows for a nested instance and for no other selection (a page instance, a frame in a component, two layers); its state follows the document; one command a press; both languages | Component | U2 |
| V171-A10 | P2 to P6 as a model, over the three-level fixture (card, button, icon) and random values: which sections show, in which order, with which legends and keys, for none, one and all levels exposed; a swapped button shows the sections of the component it shows; a hidden button (own value, an override, a boolean property) has no section, nor has its icon; a 17th level has none; a focused button gets its icon's section with the focused key before it; each control sends the command the focused layer's control sends today for that key, and shows the value `propertyControls` gives for it | Unit (ui) | U2 |
| V171-A11 | In the studio, cloud and headed (Chrome and Edge on the main PC): make an icon component with a text property and two variants, and a button component that holds an icon instance; switch "Expose properties" on; on one of two button instances pick the icon's other variant and type its text in the section named after the icon, without opening the Layers list; only that instance changes (canvas pixels at fixed points); undo twice returns it; reload shows the same; the switch off removes the section and keeps the picture; screenshots of panel and canvas attached | Browser; headed | U2 |
| V171-A12 | V1: the button shows on swap rows only; the open list's order and labels; a check appends and an uncheck removes with one command each; a list with an entry without effect is rewritten without it by the next change; the count; one list open at a time; both languages | Component | U3 |
| V171-A13 | V2: with a list the menu has the two groups in their orders, the chosen component in its group, and a choice from either group sends today's command; without a list, or with only entries without effect, the menu's options are today's, in "Properties", "Layer properties" and an exposed section | Component | U3 |
| V171-A14 | In the studio, cloud and headed: three icon components and a button with a swap property that its icon follows; mark two icons preferred; on a button instance the menu lists those two under "Preferred" and the third under "Other components"; choosing the third still swaps the icon (canvas pixels); reload shows the same list; delete a preferred icon and see the list one shorter; screenshots attached | Browser; headed | U3 |
| V171-A15 | The V-146 control list holds the new controls; at the right column's 239 px, in both languages, no legend or row of sections 6 and 7 is cut (a long layer name wraps); V3's hand check exists in the project's files and is linked in the record | Browser; record | U2, U3 |

## 9. Units

Each unit is one pull request from its own thread, with `pnpm check`, `pnpm build`, `pnpm test:unit` and CI, an independent review of the diff, and a headed run of A08's suites on the main PC (NOT RUN with the reason when the PC is not available).

| Unit | Holds | Criteria | A person sees |
| --- | --- | --- | --- |
| U1 | Both keys in `model` (types, parser, serializer, revision 27); the two commands; the upkeep of section 5 in `editor-core` (`draft.ts`, `symbols.ts`, `clipboard.ts`, `property-commands.ts`); `docs/host-api.md`, export lists, the pointers of 2.2 | A01 to A08 | Nothing in the studio |
| U2 | The switch and the sections of section 6, their models, the first six words, the spec, the requirements sentence | A08 to A11, A15 | **Exposed properties** |
| U3 | The list and the grouped menu of section 7, `Choice` groups, the other words, the hand check, the requirements sentence, the track row | A08, A12 to A15 | **Preferred values** |

Beside the work in progress (V-170 U2: `model` and `editor-core`, polygons and stars, being coded; V-170 U3: the corner controls in `ui`, next):

- **U1 can start now, beside V-170 U2 and U3.** It meets V-170 U2 in `format-revision.ts` (the next entry), a few separate places of `parse.ts` and `serialize.ts`, and the last step of the draft in `draft.ts`, where V-170 U2 adds its own step. U1 merges after V-170 U2, which takes 26, and syncs with main before its review. It touches nothing of V-170 U3.
- **U2 starts after U1 has merged, and can run beside V-170 U3.** The two meet only in the two catalogues, V-146's control list and the panel layout test; whichever merges second syncs first.
- **U3 starts after U2 has merged** (the same files: `component-properties.tsx`, `component-property-model.ts`, the catalogues), also beside V-170 U3.
- The studio at :4194 is relaunched after U2 and after U3, and is not rolled back below U1 once a document holds a key (V-121).

## 10. Limits to tell the user, and backlog

- Exposing changes the panel only. A value set in an exposed section is the override the Layers list writes; a document made before this item needs the switch turned on in its components before a section shows.
- A nested instance is exposed whole: its component menu, variants and all its properties. Single properties cannot be picked, and the sections follow the layer order.
- An exposed layer that is also focused in the Layers list shows its controls twice. Where an override of a layer stands over a property's value, the property's control still shows without effect until the layer is reset, as V-122 discloses; the Component menu of an exposed section writes such an override for an instance that follows a swap property.
- With several instances selected no section shows, as for "Properties" today.
- Preferred values are a suggestion. They are not used by the plain Component menus (an instance's own, "Layer component"), cannot be reordered but by unchecking and checking, and have no thumbnails or search.
- A component pasted into another document loses the preferred entries whose components are not there. IDs can repeat between two documents, so an entry can then name another component of that ID; it is only listed first, and nothing drawn depends on it.
- Builds before U1 refuse a document or a copied layer with a key and keep it (V-121).
- Not checked: how Figma shows exposed instances and preferred values; this file follows it from memory.
- Backlog: picking single properties; preferred values in the plain Component menus; reordering a list by dragging; thumbnails and search in component menus; a description of a property.

## 11. Questions (recommended option first; all (a) adopted, 추천안 자동 채택 2026-12-31)

- **V171-Q1 where exposing is stored.** (a) A flag on the nested instance node, as Figma's `isExposedInstance`: it moves, copies and goes with its node, with no list to keep in step. (b) An ordered list of node IDs on the component: an order of its own, but upkeep on every delete, move and copy. (c) Nothing stored, every nested instance always shows: no format change, but a card with ten nested instances floods the panel.
- **V171-Q2 what is exposed.** (a) The whole nested instance. (b) Single properties picked by the author: a second list and its upkeep; backlog.
- **V171-Q3 deeper levels.** (a) An exposed section is followed by the exposed instances of the component it shows, as that component's own instance shows them. (b) One level only: an icon inside a button inside a card would need the Layers list again.
- **V171-Q4 a hidden nested instance.** (a) No section while it is hidden, so "Show icon" off also removes the icon's controls. (b) Always shown: controls without a visible effect.
- **V171-Q5 where preferred values are stored.** (a) In the property's definition, as component IDs, not checked on load: no command or edit of another component can make a document invalid. (b) Checked on load with upkeep in every command that removes, converts or regroups a component. (c) A map beside the definitions: a second structure with the same upkeep.
- **V171-Q6 what a preferred list does.** (a) Lists those components first; every other stays available. (b) Shows only them, with a way to browse the rest: a menu of two states for no gain in a document's own components.
- **V171-Q7 a paste into another document.** (a) Keep an entry only where a component of that ID is there. (b) Carry the listed components with the copy: one copied button would bring every listed icon. (c) Remove every entry: a paste back into the same document would lose them.
- **V171-Q8 format revisions.** (a) One, in U1, for both keys: neither changes what a build draws, so no build between two units can meet a document it reads wrongly. (b) Two revisions and two model units.
- **V171-Q9 the command for a list.** (a) One command that sets the whole list: one undo step for any change. (b) Add, remove and move commands: three commands for a list the panel always holds whole.

Hard to undo once documents are saved: the name `exposed`, its only value `true`, and that it sits on the nested instance node and not on the component; the name `preferred`, its place in the definition, and that its entries are component IDs (a set's ID for a set) that are not checked on load; that revision 27 covers both. Easy to change later, since no document stores it: where and in which order the sections show, P4's hidden rule, P5, the menu's groups, K4's paste rule, every word.

## 12. Record

- 2026-12-31 (KST): drafted at main fc96258c. The starting point (2.1) was read in the code. Nothing was run.
