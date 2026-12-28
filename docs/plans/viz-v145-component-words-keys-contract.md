# V-145 contract: one word for components, and the missing keys

Status: DONE 2026-12-28 (#756), adopted the same day; the hand checks of section 8 are open. Full tier (new keymap actions and a tool, a command that accepts more, user-visible words). Visualization-track item [V-145](d9-visualization-track.md#status-index), item 3 of the inventory of 2026-12-28 with the small gaps listed for it, picked by the coordinator. Figma is the model. The questions in section 7 take the recommended option (추천안 자동 채택 2026-12-28).

It amends the default keymap of the [M2 contract](mvp-m2-interaction-contract.md) (section 7), `enterPathEdit` of the [M3 contract](mvp-m3-path-editing-contract.md) (section 4), and the names of [V-94](viz-v94-shortcuts-contract.md), [V-98](viz-v98-command-search-contract.md) and [V-117](viz-v117-menu-submenus-contract.md). No document format, dependency or renderer change. V-146 plans the order of the property panel; this item changes words there only.

## 1. What a user gets

- The studio says "component" everywhere: menus, tooltips, the command search, the layer list, the property panel, messages, and the name of a new component.
- `Ctrl+Alt+K` makes a component of the selection.
- `H` picks the hand tool: a drag moves the view. It has a toolbar button.
- `Alt+Shift+H` and `Alt+Shift+V` distribute the horizontal and vertical spacing. `Ctrl+Shift+>` and `Ctrl+Shift+<` make the text one unit larger or smaller.
- After a copy was made and moved, `Ctrl+D` makes the next one at the same distance.
- A double-click on a rectangle or an ellipse, or Enter with it selected, edits its points.

## 2. Words (`ui`, and one default name in `editor-core`)

- **V145-W1.** "Symbol" becomes "Component" in every text a user can see or a screen reader says: "Create component" (toolbar, both menus, command search); the group labels of the toolbar and of the M8 row; the M8 row's `component` button; the words `component` and `component set` for the type in the layer list, whose search reads names only, as before; the property panel's "Symbol" section, now "Main component", because a "Component" section with the properties already stands below it. A test renders the studio's menus, panels, toolbars and shortcut list and finds no "symbol" in visible text, `title` or `aria-label`.
- **V145-W2.** A component that `createSymbol` wraps around layers is named "Component". Layers in existing documents keep their names, and a frame made a component keeps its own.
- **V145-W3.** Refusals whose code holds the word show a sentence, as `editor.symbol-cycle` does since V-122: `editor.nested-symbol` "A component cannot be inside another component. Use an instance of it.", `editor.not-a-symbol` "This needs a component.", `document.symbol-cycle` the sentence of `editor.symbol-cycle`, `document.invalid-symbol` "A component in this content is not valid.". File and storage errors, which show a code with a path for diagnosis, stay codes, and so do paths such as `/symbol`, which only a malformed command of a host can bring up.
- **V145-W4.** Unchanged: node types, `createSymbol` and other command names, codes, test IDs, exported names, and the documents.

## 3. Keys and actions (`editor-core`)

| Action | Default chord | Effect |
| --- | --- | --- |
| `createComponent` | `Mod+Alt+K` | K1 |
| `setTool { tool: 'hand' }` | `H` | T1 |
| `distribute { axis }`, exists since M2 | `Alt+Shift+H` horizontal, `Alt+Shift+V` vertical | K2 |
| `stepTextSize { by: 1 or -1 }` | `Mod+Shift+>` larger, `Mod+Shift+<` smaller; by key `Mod+Shift+Period`, `Mod+Shift+Comma` under an input method | K3 |

- **V145-K1.** Runs `createSymbol` on the selection and selects the result, as the button does. It joins `LAYER_ACTIONS` (V94-K6: a consumed no-op with nothing selected and in path, crop and gradient edit mode) and acts once for a held key. A refusal of a key shows nowhere, as for every key.
- **V145-K2.** The key does what the button does (V42-U3), as V94-K1 has it for `align`: `canDistribute` in `editor-core` is the button's rule, and where it says no the key is a consumed no-op. This holds also for hosts that bind `distribute` already. The command stays as it is.
- **V145-K3.** Adds 1 to the size of every run, one undo step, never below 1 or above 4,096. Going down, a run of 1 or less stays. Outside text edit mode it takes every selected, unlocked text layer, whole. In text edit mode it takes the selected range, or the whole text when there is only a caret; for a text not yet typed, its starting size. Without text a consumed no-op. A held key goes on. It writes through `setTextStyle`, so a text style's link ends as it does for the Size field. In text edit mode the mode, the range and the caret stay, also through undo. Each repeat of a held key is a step of its own, as for a nudge.
- **V145-K4 names.** The shortcut list and the command search name the new actions (Hand, Create component, Increase text size, Decrease text size). The search keeps one "Create component" entry, the existing one, which now shows its key; so do the menus and the toolbar's tooltip.

**V145-K5 what the browsers take.** Checked on 2026-12-28 against [Chrome's list](https://support.google.com/chrome/answer/157179) and [Edge's configurable commands](https://learn.microsoft.com/en-us/deployedge/edge-learnmore-configurable-edge-commands) for Windows:

| Chord | Chrome | Edge |
| --- | --- | --- |
| `H`, `Ctrl+Alt+K`, `Alt+Shift+H`, `Alt+Shift+V` | free | free |
| `Ctrl+Shift+>` (`Ctrl+Shift+.`) | free | not on the list; said to open the Copilot side panel, not confirmed |
| `Ctrl+Shift+<` (`Ctrl+Shift+,`) | free | turns vertical tabs on or off |

The canvas consumes both keys, but whether Edge lets the page have them first only a physical keyboard proves: a hand check (section 8). Should Edge keep one, the command search and the Size field do the same. With two Windows input languages, Windows itself uses a bare `Alt+Shift` press; with a letter it should not switch, also a hand check.

## 4. The hand tool (`editor-core`, `ui`, studio)

- **V145-T1.** `hand` is a built-in `ToolName`. While it is active a primary press and drag pans, by the same code as Space and drag. A press, a click or a double-click selects and changes nothing, and the selection stays. The arrow keys and all other shortcuts act as with any tool. The tool stays until another is picked, or a command picks one (Enter on a path or shape); Escape does what it does with other tools. Like every other tool but `select`, picking it ends path, crop, gradient and text edit mode.
- **V145-T2.** Its button "Hand (H)" stands after Scale in `EditorToolbar`. The M8 row leaves it out, as Scale (no room, M8-N3). The pointer over the canvas is an open hand, and a closed one while pressed.
- **V145-T3.** The toolbar is one button longer (30 to 34 px), so the two widths of V-46 at which the studio's bar changes go up by 40 px, rounded up: the name goes below 1,700 px and the second row starts below 1,600 px. Below 1,100 px the buttons are narrowed enough that the toolbar wraps no earlier than now.

## 5. Repeating a copy (`editor-core`)

- **V145-D1.** The editor remembers, as session state, the originals and copies of the last `duplicateNodes` that succeeded (`Ctrl+D`, an Alt-drag, the menu, a host). A selection change to anything but exactly those copies forgets them, so a cancelled Alt-drag, which selects the originals again, does too; so does a load. Selecting the copies after the command, as the action and the drag do, keeps them.
- **V145-D2.** The `duplicate` action without an `offset` of its own then passes an offset when the selection is exactly those copies: the vector in page space from the frame origin (`frame.x`, `frame.y` in the parent's space) of each original to that of its copy. The new copies and what they were copied from are remembered in turn, so the next press goes on. Every original and copy must still exist on the page, and the vectors of all pairs must agree with the first pair's within 1e-6 page units on each axis, which is then used; else, and for a vector of zero, the copies land in place, as now. They do so too when the parent of an original and the parent of its copy are turned by different angles on the page (by more than 1e-9 degrees), because a frame origin then moves with the turn and not only with the layer. A layer that auto layout places has no vector: the copies land as now.
- **V145-D3.** The menus' "Duplicate" runs the action, so it repeats too. The command `duplicateNodes` stays as it is.

## 6. Editing a shape's points (`editor-core`)

- **V145-P1.** `convertToPath { id }` is a document command: a `rectangle` or `ellipse` of the active page becomes a `path` of the same ID, frame, name, place, paints, strokes and effects, with the outline the renderer draws for it, corner radii included, in the unit box of a path. The path has no `shape` recipe (V-131), so the layer list calls it a path. With a width or height of zero the corners are square. A corner radius binding is dropped, other bindings stay. Another type is `editor.not-a-shape`, a new code; an unknown ID, or one on another page, `editor.unknown-node`. The overrides of instances stay valid, since every field an instance can override applies to a path too.
- **V145-P2.** `enterPathEdit { id }` accepts a rectangle or an ellipse: it converts it (one undo step) and enters. Any other non-path stays `editor.not-a-path`.
- **V145-P3.** The conversion is *untouched* until the document changes in any other way: a command, a committed gesture that changed something, an undo or a redo. A gesture that is cancelled, or commits nothing, leaves it untouched. Edited and then undone is touched. What happens at the end of the mode:

| Conversion | How the mode ends | Document | Undo steps | Redo steps |
| --- | --- | --- | --- | --- |
| Untouched | Any end not named below: Escape, Enter, a click elsewhere, another selection, scope, tool or page, `exitPathEdit`, or crop, gradient or text edit mode taking over | The shape again | As before entering | As before entering |
| Untouched | Undo | The shape again, and nothing before it is undone | As before entering | As before entering |
| Untouched | `exitPathEdit`, `setSelection` or `setScope` while a gesture is still open (only a host can do this). The ends that cancel an open gesture first (undo, a tool, a page, another `enterPathEdit`) follow the rows above | The path stays | The conversion | None |
| Touched | Any but the next row | The path stays | The conversion and the edits still done | As history has them |
| Touched | Undo past the edits, which undoes the conversion | The shape again | As before entering | The conversion and the edits |
| Any | Load | The loaded document | None | None |

  Entering another shape or path ends the mode on the first, and takes an untouched conversion back, before the second is converted; the refusals of `enterPathEdit`, a conversion that cannot be made among them, are checked before both. Entering a shape raises a `document` event with the cause `command`, then the selection, then `pathEdit`. While an untouched conversion is open there is nothing to redo. The take-back raises the session event `pathEdit`, then a `document` event with the cause `undo`, so autosave writes the shape again. By then the mode and the memory of the conversion are cleared, and a mode that takes over is set after it. The memory ends with the mode in every case, so a conversion that is redone later is an ordinary step.
- **V145-P4.** A double-click with the select tool on a rectangle or ellipse, and Enter with one selected, do this where they did nothing before. A shape filled with an image still opens the crop mode (V83-T6). The double-click and Enter leave locked layers alone; `enterPathEdit` itself does not look at the lock, as for a path today. A held Enter acts once, so that it does not open and close the points in turn. A corner radius or arc handle does not guard its shape: a double-click on one opens the points, as anywhere else on the shape.

## 7. Questions, taken as recommended on 2026-12-28

- **Q1 the panel section's name.** (a, taken) "Main component", so that it differs from "Component" below it. (b) "Component" twice. (c) Merge the two: V-146's concern.
- **Q2 a hand button.** (a, taken) In the studio toolbar, so that a user who pressed H by mistake sees which tool is active. (b) Key only, with no change of the bar's widths.
- **Q3 when a shape becomes a path.** (a, taken) On entering, taken back when nothing was edited. (b) At the first edit, as Figma: path edit mode would have to work on a layer that is no path, in the overlay, the tools and every path command. (c) On entering for good: a double-click would lose the corner radii.
- **Q4 `Ctrl+Shift+<` and `Ctrl+Shift+>` in Edge.** (a, taken) Figma's key, with a hand check. (b) Another key, which no Figma user knows.
- **Q5 text size with a caret only.** (a, taken) The whole text. (b) The next typed characters: the typing style holds no size today. (c) Nothing.

## 8. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V145-A01 | W1 to W4: the words of every place, no "symbol" in what the studio renders (menus, toolbar, panels for a component, set, variant and instance, layer list, shortcut list, command search), the default name, the sentences | Unit `v145-component-words`; browser |
| V145-A02 | K1 to K4: each chord by its character and by its key under an input method, the no-op cases, one step, held keys, the two rules for distribute held together, the limits of the text size, mixed sizes, range, caret, pending text and several layers | Unit `v145-keys` |
| V145-A03 | T1: a drag pans as Space and drag does, no selection or document change, a cancelled pointer ends it; T2, T3: the button, the pointer, the bar at the widths of V-46 with nothing cut off | Unit `v145-keys`; browser `test:v145-component-keys`, `test:v46-topbar` |
| V145-A04 | D1 to D3: a row of three by `Ctrl+D`, move, `Ctrl+D`, `Ctrl+D`, and by an Alt-drag; several layers; in a rotated group, in a frame the copy was dropped into, and in a turned frame it was dropped into (in place); forgotten after another selection, a load, an undone copy; in place without a move; in auto layout | Unit `v145-duplicate`; browser |
| V145-A05 | P1 to P4: the outline equals the renderer's for square, rounded and clamped corners and an ellipse, also with zero width; bindings and instances; untouched leave by Escape, a click elsewhere, a drag of another layer, another tool and another page, and undo, restore the document, undo depth and redo, with the events in order; every row of P3's table; shape to shape; a resized instance keeps a valid document; an edit keeps the path; undo and redo; the crop and gradient modes taking over; image fill, locked layer, scale tool | Unit `v145-shape-points`; browser |
| V145-A06 | In the studio with real key presses in the page: the keys of section 3, the double-click and the words of the menus | Browser `test:v145-component-keys`, headed Chrome and Edge |
| V145-A07 | `pnpm check` and `pnpm build` pass; the suites that touch what changed pass: `test:m2-next-host`, `test:m3-next-host`, `test:m7-next-host`, `test:m8-next-host`, `test:v46-topbar`, `test:v94-shortcuts`, `test:v96-layer-search-menu`, `test:v98-command-search`, `test:v83-image-crop`, `test:v107-corner-handles`, `test:v131-shapes`, `test:v47-drag-modifiers`, `test:v101-component-list`, `test:v122-nested-instances`, `test:v122-component-properties`, `test:v129-editable-booleans`, `test:v91-gradient-handles` | CI; headed |

Hand checks for the user, since no test sends system-level keys: every key of section 3 with a physical keyboard in Chrome and Edge, above all `Ctrl+Shift+<` and `Ctrl+Shift+>` in Edge, and `Alt+Shift+H` with two input languages.

## 9. Documents changed with it

`docs/requirements.md` (the words of its Symbols section, the keys, the hand tool, the repeated copy, points of rectangles and ellipses), `docs/host-api.md` (the actions, `hand` as a reserved tool name, `convertToPath`, `enterPathEdit`, the `document` event with the cause `undo` that ending the mode can raise, the chords of `distribute`), and the row of the [visualization track](d9-visualization-track.md).

## 10. Limits

- A shadow's spread shows on rectangles and ellipses, not on paths (V-109), so it no longer shows once a shape's points are edited.
- A rectangle whose points were edited has no corner radius fields. Undo is the way back. Its corners are part of the outline, so a later resize, by hand, by auto layout, by constraints or in an instance of another size, stretches them.
- While points are being edited the document holds the path, and autosave stores it: a tab closed in the mode reopens with a path, without the way back.
- Stars and other extension shapes, frames and components do not open for point editing.
- Existing documents may still hold layers named "Symbol", and importing an SVG `<symbol>` without an `id` names its group after that element.
- The text size keys go by the typed character outside an input method. On layouts where Shift with the comma and period keys types others, as on a German keyboard, those keys do not act; the Size field and the command search do.

## 11. Record

- **Contract review r1 (2026-12-28, fresh-context `reviewer`, before any code): NOT READY.** Blocking: P3 did not cover an open gesture, an edit that was undone, the order when one shape is entered from another, or the events. Now the table and text of P3. Taken too: D1 and D2 made exact, zero sizes, no recipe, the limits of resize and autosave, Edge's possible use of `Ctrl+Shift+.`, more suites, the owning documents.
- **Contract review r2 (2026-12-28, fresh-context `reviewer`, before any code): READY WITH FOLLOW-UPS.** All taken: which ends of the mode cancel an open gesture, undo past the conversion, crop and gradient modes taking over, a copy dropped into a turned parent, a double-click on a handle, the entry events, two more suites. NOT RUN by the reviewer: the browsers' own lists, not reachable for it.
- **Diff review r1 (2026-12-28, fresh-context `reviewer`, at 09028b88): READY WITH FOLLOW-UPS**, no blocking finding in the code. Taken: the last copy is forgotten only by a selection change, not by any change of the document; the comment on `enterPathEdit`; tests for the ends of the mode with an open gesture; a held Enter acts once; the closed hand for a middle-button drag; two limits in section 10. Validation: [record](../evidence/v145/record.md).
