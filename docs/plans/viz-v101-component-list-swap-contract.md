# V-101 contract: component list and instance swap

Status: DONE 2026-12-25 (#669), Full tier (a new public command and user-visible behavior). Visualization-track item [V-101](d9-visualization-track.md#status-index), picked from the ranked gap list under the user's instruction of 2026-12-24 to keep starting new work. Questions V101-Q1 to V101-Q6 (section 6) are adopted as recommended under the user's standing instruction of 2026-10-24 (recommended option auto-adopted).

## 1. Need

An instance can be made only from the source that is selected on the canvas ("Create instance", the toolbar's `instance`), so a component on another page, or one out of view, has to be found and selected first. An instance can change to another variant of its set (`setInstanceVariant`), but not to another component: the user deletes it and places a new one, losing its place, size and overrides.

## 2. Command

No schema or stored format changes. One `DocumentCommand` is added.

**V101-C1 `swapInstance { id, symbol }`.** Makes instance `id` of the active page refer to the source `symbol`, which may be on any page. A `symbolSet` stands for its default variant, its first child, as in `createInstance`. One undo step; returns empty `ids`; the selection is unchanged. A command naming the instance's current source changes nothing and records no step.

**V101-C2 checks, in order.** The shape (`editor.invalid-command` at `/id` or `/symbol`: not a string), `editor.unknown-node` (the instance missing or off the active page, or `symbol` naming no node), `editor.not-an-instance`, `editor.not-a-symbol` (`symbol` is neither a symbol nor a set), then the checks every edited instance passes (the model's rules and the expansion's caps).

**V101-C3 what carries.** The rules are those of a variant switch (V-37 contract, section 4.1, V37-Q3; for one that hugs [V-125](viz-v125-layout-components-contract.md), H9), through the same code:

- Place, rotation, flips, opacity, visibility, blend mode, effects, constraints and layout fields of the instance stay.
- Size: an instance that has its old source's width and height takes the new source's; a resized instance keeps its frame.
- Property and text overrides move by layer path: the path from the old source to the overridden layer, each step a layer name and its place among the siblings of that name, is looked up from the new source. An override whose path the new source lacks is dropped; so is a field the found layer cannot take or that equals its own value; a text override moves to a text layer only.
- Name: an instance whose name is its old source's name, or that of another variant of the old source's set (a variant switch keeps the name), takes the new source's name; any other name is the user's and stays.

## 3. Component list

**V101-L1 rows.** `ComponentList` (`@vector-studio/ui`) lists the document's components: every `symbol` outside a set and every `symbolSet`, of every page, in `pages` order and then in the page tree's order front first (as the layer list). A set is one row. A row shows the component's name; a component on another page than the active one also shows that page's name. The list renders nothing while the document has no component.

**V101-L2 place.** Each row is a button named `Insert <name>`. Pressing it sends one `createInstance { symbol, frame }` with the source's size (a set's default variant's), centred on the viewport's centre and rounded to whole units, on the active page, then selects the new instance. Without a known viewport size the command carries no `frame`, and the instance lands at `createInstance`'s default place. One undo step. A refused command shows its code under the list (`role="status"`).

**V101-L3 studio.** next-host's studio shows the list as a "Components" section in the left sidebar between Artboards and Layers, at most 200 CSS px or a fifth of the sidebar's height, whichever is less, with its own scrolling. The legacy layout does not mount it.

## 4. Swap control

**V101-S1 menu.** For the target instance of the property panel (the one selected instance, or the focused one of a selected group, as the Variant section), the Instance section shows a menu captioned "Component" (accessible name `Instance component`) with one option per row of V101-L1, the instance's own component selected (its set, for a variant). Choosing another option sends `swapInstance { id, symbol }`. The Variant menus and the Layers list show the new source. A focused layer belongs to the old source, so the existing focus rule drops the focus: for a selected instance the layer controls close, and for the focused instance of a selected group the Instance section closes until a layer of it is focused again.

**V101-S2 names.** The menu's options read as the list's rows (V101-L1), so two components with one name on different pages are told apart by the page name; on one page they read the same and keep their order.

## 5. Acceptance criteria

- **V101-A1** C1 to C3, unit (`tests/unit/v101-swap-instance.test.ts`): each check's code and path in order; a swap to a free symbol, to a variant and to a set (its first child); one undo step, undo and redo restore the documents; the same source records no step; an unresized instance takes the new size, a resized one keeps its frame; overrides carried by path, dropped without a path, dropped when equal to the layer's own value, a text override kept on a text layer only; the name rule both ways and after a variant switch; a source on another page; the other fields of the instance unchanged; a source too deep for the instance's place refused by the model's rule with the document unchanged.
- **V101-A2** L1, L2, S1, S2 models, unit (`tests/unit/v101-component-list.test.ts`): the rows and their order for free symbols, sets and several pages; the page suffix; the centred frame for a given viewport and none without a size; the menu's options and current value for an instance of a free symbol and of a variant; the swap command.
- **V101-A3** browser, studio (`tests/v101-component-list`): a blank document shows no Components section; after making two components the section lists both; pressing a row's button adds one instance of that component centred in the canvas, selected, in one undo step; with another page active the row shows the first page's name and the instance lands on the active page, and the Component menu reads as the rows; a list too long for its section scrolls inside it and the layer list keeps its room; the legacy layout shows no list.
- **V101-A4** browser, studio: with an instance of component A selected, whose inner layer has a fill override, the Component menu lists the list's rows with A chosen; choosing component B makes it an instance of B at the same top-left, with B's size and name, the override kept on B's layer of the same name, still selected; one undo restores A. A screenshot of the panel and the list is recorded ([swap.png](../evidence/v101/swap.png)).
- **V101-A5** `pnpm check` passes; `test:v101-component-list` passes headless in the cloud and headed in Chrome and Edge on the main PC; `test:v37-next-host`, `test:m7-next-host`, `test:m8-next-host`, `test:v96-layer-search-menu` and `test:v48-layer-drag` pass headed, since they use the Instance section or the left sidebar.

## 6. Questions (adopted as recommended, 2026-12-25)

- **V101-Q1 where the list is.** (a) A section of the left sidebar, shown only while the document has a component (recommended: no new navigation, and documents without components keep their layer list's height). (b) A second tab beside Layers, as Figma's Assets. Adopted (a).
- **V101-Q2 how an instance is placed.** (a) A press places it at the centre of the view (recommended: works with keyboard and mouse, and the instance is always visible). (b) Drag from the list onto the canvas. Adopted (a); a drag is left for later.
- **V101-Q3 overrides on a swap.** (a) Carry by layer path, as a variant switch (recommended: one rule for both, and Figma keeps overrides of layers with matching names). (b) Drop all. Adopted (a).
- **V101-Q4 size on a swap.** (a) An unresized instance takes the new component's size, a resized one keeps its own (recommended: the variant rule). (b) Always keep. Adopted (a).
- **V101-Q5 name on a swap.** (a) The name follows the component unless the user renamed the instance (recommended). (b) Never change. Adopted (a).
- **V101-Q6 a set in the list.** (a) One row that places its default variant; the Variant menus pick another (recommended: short list). (b) A row per variant. Adopted (a).

## 7. Disclosures

- The list has no thumbnails, search or folders, and a row cannot be dragged onto the canvas.
- One instance is swapped at a time; several selected instances show no menu.
- An instance swapped to a set always becomes its default variant, also when it was a variant of another set with the same property values.
- Overrides a swap drops do not return when the instance is swapped back; undo restores them.
- Swapping the focused instance of a selected group closes its Instance section (V101-S1).
- An instance the user named exactly as a variant of its set counts as not renamed.
- No automated test: the refusal text under the list (a `createInstance` built from the live list is not refused; the diff review checks the call), and a swap inside an auto-layout frame (the independent review probed it: valid documents, reflow and exact undo).
- An instance that was resized to exactly its old source's size counts as unresized. Since 2026-12-26 an axis that hugs counts as unresized too, and an unresized instance hugs where the new component does ([V-125](viz-v125-layout-components-contract.md), H9).
- A document with a symbol and a set of the same name on one page shows two rows that read the same.

## 8. Documents and record

This item updates `docs/requirements.md` (Symbols), `docs/host-api.md` (the command and `ComponentList`) and the V-101 track row.

- Review r1 (2026-12-25, independent, contract and diff): READY WITH FOLLOW-UPS, no blocking finding. Applied: the name rule covers a name kept through a variant switch (with a test); the focus sentence of V101-S1 corrected and disclosed; the component section's height bound to a fifth of the sidebar so the layer list keeps room (with a browser check); the component scan done once per document value; tests for the unchanged fields, the depth refusal, the menu's page names and the legacy layout; the host-api paragraph and the track row moved; the `test:v37-next-host` script name.
- Container run (2026-12-25, Node 22.24.0, headless Chromium), all PASS: `test:v101-component-list` 3, `test:m8-next-host` 18, `test:v96-layer-search-menu` 6, `test:v48-layer-drag` 11 (1 skipped). `pnpm check`: format, lint, typecheck and boundaries pass; `test:unit` passes but for `p3-b0r-identity`, the known Node 22 failure. The screenshot's canvas is blank in the container; it records the list and the panel.
- Headed record (main PC, 2026-12-25 02:52 to 02:56 KST, at `f9286904`), all PASS in one round, 84 of 84: in Chrome and in Edge each `test:v101-component-list` 3/3, `test:v37-next-host` 1/1, `test:m7-next-host` 2/2, `test:v96-layer-search-menu` 6/6, `test:v48-layer-drag` 12/12 and `test:m8-next-host` 18/18. The server answered the geometry kernel's WASM (570,676 bytes), and nobody used the PC during the run. V101-A1 to A5 are met.
