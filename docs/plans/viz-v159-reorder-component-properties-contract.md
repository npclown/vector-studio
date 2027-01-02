# V-159 contract: change the order of a component's properties

Status: DONE 2026-12-29 (KST, #793), the user's hand check open; approved under the standing rule (independent review READY WITH FOLLOW-UPS, all applied; record in section 6), Full tier (a public command and user-visible behavior). Visualization-track item [V-159](d9-visualization-track.md#status-index), item 15 of the ranked gap audit of 2026-12-28, picked by the coordinator under the user's standing instruction of 2026-12-25 to keep going with the next step. The questions of section 5 take the recommended option (추천안 자동 채택, recommended option auto-adopted, 2026-12-29).

Amended 2026-12-31 by [V-171](viz-v171-exposed-properties-preferred-values-contract.md), unit U3: for a component with an instance swap property, the menu "Preferred values" and its checkbox list stand between the rows and "Add property", outside the element that holds the rows (U1; V171-V1). The rows and their drag are unchanged.

Amended 2027-01-02 by [V-178](viz-v178-style-variable-folders-contract.md), unit U2: the handle and the marks of a drag are in `drag-handle.tsx`, which the lists of styles and variables use too. Their look and rules are unchanged.

## 1. Need

A component's properties ([V-122](viz-v122-nested-instances-component-properties-contract.md), V122-P1) are the array `properties` of its `symbol` or `symbolSet`. The panel lists them in that order for the component, in a layer's reference menus and as the controls of every instance (V122-U3 to U5). A new property is appended, and nothing changes the order afterwards: a person has to remove a property, with its references and all values, and make it again.

The order is already stored, read and written as it stands, so this item changes no format, and `FORMAT_REVISION` stays 15.

## 2. Behavior

**V159-C1 command.** `moveComponentProperty { id, property, index }` moves `property` of the component `id` to `index` of the list without it, as `movePage` does for pages. `id` is a symbol outside a set, a set, or a variant, which stands for its set, on any page. The checks in order, without a path where none is named: `editor.invalid-command` (`id` or `property` is no string, at `/id` or `/property`), `editor.unknown-node`, `editor.not-a-symbol`, `editor.invalid-property` (an unknown property, at `/property`), `editor.invalid-index` (`index` is no integer from 0 to the number of the other properties). The place it already has records no step. Only the component changes: references, values and what any instance draws stay as they are. It returns empty `ids`, also where nothing moves.

**V159-U1 handle.** Each row of the panel section "Component" starts with a button with a grip mark, named `Move component property <name>`, with the tooltip "Drag to reorder, or press Alt+Up or Alt+Down". It shows when the component has two or more properties. The rest of a row keeps its names and actions, the row keeps its height, and it stays on one line at the studio's column width with a classic scrollbar (17 px wide, which leaves about 238 px); the name field gives the room.

**V159-U2 drag.** A press of the primary mouse button on a handle, without modifiers, drags that property under the rules of [V97-D1 and D3](viz-v97-page-reorder-contract.md#2-behavior) for a column: 4 px start it, the target is the nearest gap between rows, there is none beside the dragged row or more than 32 px outside the visible list, which is the rows without the "Add property" menu, and Escape, a lost pointer, a removed property or another selected component end it without a command. A release over a target sends one `moveComponentProperty`, one undo step. The dragged row is at half opacity, and a 2 px line in the drop colour marks the target gap on the row beside it, without moving anything. The drag and key code is shared with V-97, whose A5 to A7 cover the cases common to both. The marks are `data-property-dragged` and `data-property-drop` (`before` or `after`). A press on a handle without a drag does nothing.

**V159-U3 keyboard.** On a focused handle the keys of [V97-D4](viz-v97-page-reorder-contract.md#2-behavior) apply: with Alt alone, ArrowUp (or ArrowLeft) moves the property one place earlier, and ArrowDown (or ArrowRight) one place later, each one undo step. At the list's end the key does nothing. The default action is prevented, and the focus stays on the moved handle. These keys belong to the control and are not in the shortcut list.

## 3. Acceptance criteria

| ID | Criterion | Evidence |
| -- | -- | -- |
| V159-A1 | C1: a property moves to the first, a middle and the last place, for a symbol, a set and through a variant, also on another page; one undo step whose undo and redo restore the document exactly; references, instances and their stored values are the same objects' content as before, and the projected page is unchanged; the same place records no step; every code and path in order, `index` also as a fraction, a negative number, a string and one past the end | Unit |
| V159-A2 | A document with a changed order is written and read back in that order with the `formatRevision` it had before | Unit |
| V159-A3 | The panel model: the command for each gap and each key step of lists of one to four properties, null where nothing moves; `propertyControls` of an instance, of a nested instance and `layerReferences` options follow the new order; V97-A1's tests pass with unchanged expectations | Unit |
| V159-A4 | Studio, three properties: a drag of the third handle above the first row changes the order to 3, 1, 2 in one undo step; during it the half opacity, one `before` mark with its 2 px line and an unchanged list box are read and a screenshot is recorded; the instance's section "Properties" then lists the new order, with its set value kept; undo restores it; a reload keeps the changed order. A drag past the last row marks `after` and lands last | Browser |
| V159-A5 | Studio: Escape during a drag, a release beside the dragged row, one far outside, a movement under 4 px, and a press with Shift or the secondary button change neither the order nor the undo depth; removing the dragged property, or selecting a copy of the component, whose properties have the same IDs, by a command during a drag ends it without a command | Browser |
| V159-A6 | Studio, the handle focused by keyboard: Alt+ArrowUp and Alt+ArrowDown move by one place, one undo step each, and keep the focus on the moved handle; at the ends, without Alt and with Shift as well nothing moves; the default action of the keys with Alt alone, ArrowLeft and ArrowRight included, is prevented also at the ends; a name typed and not committed in another row is committed, not lost, when a handle is then dragged | Browser |
| V159-A7 | A component with one property has no handle. With several, each handle has U1's tooltip, a row is as high as it is without a handle and on one line, the name fields equally wide and at least 72 px, at the studio's width with a 17 px scrollbar; V-146's committed control list gains only the handles, and its height ratios pass | Browser and unit |
| V159-A8 | `pnpm check` passes. Headless in the cloud and headed in Chrome and Edge on the main PC: `test:v159-reorder-properties`, `test:v122-component-properties`, `test:v97-page-reorder`, `test:v146-panel-layout`, `test:v62-panel-names`, `test:v57-canvas-focus` | Runs |

## 4. Limits

- Mouse and keyboard only, as V-97: a touch or pen press starts no drag.
- In the studio a mouse press gives the focus back to the canvas (V-57), so the keys work on a handle reached with Tab.
- Variant properties (V-37) are a different list and keep their order. An instance cannot have an order of its own.
- A pasted instance is linked to a component of another file when the two are equal in content (M7 section 6, rule 2), and the order of the properties is content as their names are: after a reorder in one of two copies of a file, an instance pasted between them arrives as a plain frame with its look kept. Pasting inside one editor is not affected. A unit test records this.
- Properties of components that later join a set are still appended in V122-P7's order.

## 5. Questions (recommended option adopted, 2026-12-29)

- **V159-Q1 what is grabbed.** (a) a grip button at the start of each row (recommended: visible, focusable, and the name field keeps its text selection by mouse). (b) the row's type word, which needs no room but cannot be found or focused. Adopted (a).
- **V159-Q2 keys.** (a) Alt+arrows on the handle, as for pages (recommended: one rule for both lists). (b) plain arrows. Adopted (a).
- **V159-Q3 command.** (a) `moveComponentProperty` with an index (recommended: as `movePage`, `moveFill`). (b) a command that takes the whole order. Adopted (a).

## 6. Documents and record

This item updates `docs/requirements.md` (component properties), `docs/host-api.md` (the command and `PropertyPanel`), V-122's scope, P5, U3 and limits with a pointer here, and the V-159 track row. The user's hand check, in Korean, goes to the project files.

- Contract review r1 (2026-12-29): READY WITH FOLLOW-UPS, no blocking finding. Applied: the clipboard limit, criteria for the row height, the tooltip, the mark, a removed property and the prevented defaults, the V-122 pointers, the longer run list, and the smaller notes. No review ran after these edits.
- Implementation (2026-12-29, branch `claude/project-thread-6cea1h`): the command in `packages/editor-core/src/property-commands.ts`; the rows in `packages/ui/src/component-properties.tsx`; `usePageDrag` of V-97 now hands the gap to its caller, and `page-drag.ts` holds the index rules both lists use. A1 to A3 in `tests/unit/v159-reorder-properties.test.ts`, A4 to A7 in `tests/v159-reorder-properties`. The mark's line is an outer shadow, since the fields of a row would cover an inner one. Screenshots from the cloud's software renderer: [a drag](../evidence/v159/drag.png), [the instance afterwards](../evidence/v159/instance.png).
- Container run (2026-12-29, Node 24.22.1, headless Chromium), all PASS: `test:v159-reorder-properties` 4, `test:v97-page-reorder` 9, `test:v122-component-properties` 2, `test:v146-panel-layout` 28, `test:v62-panel-names` 6, `test:v57-canvas-focus` 21. `test:unit` 12,065 passed, 20 skipped; format, lint, typecheck and boundaries pass.
- Code review (2026-12-29, at `5b3814ea`): READY WITH FOLLOW-UPS, no blocking finding. Applied: the 17 px scrollbar in A7's test, a release beside the dragged row on its upper side too, what is owed, a pointer in the V-97 contract. Left: the shared hook keeps its page names. No review ran after these edits.
- Headed record (main PC, 2026-12-29 20:25 to 20:35 KST, at `3e251aaa`, port 4196, 4 workers, traces off), all PASS, 110 of 110: in Chrome and in Edge each `test:v159-reorder-properties` 4, `test:v97-page-reorder` 9, `test:v122-component-properties` 2, `test:v146-panel-layout` 14, `test:v62-panel-names` 5 and `test:v57-canvas-focus` 21. The mouse moved once at 20:27; the run stopped, and `test:v146-panel-layout`, 5 seconds in, was run again in full. V-146's height ratios, the same in both browsers: 0.723 rectangle, 0.738 rectangle with a stroke, 0.771 text, 0.806 auto-layout frame without "Selection colours". V159-A1 to A8 are met.
- Owed: the user's hand check.
