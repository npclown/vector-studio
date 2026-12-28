# V-146 contract: a shorter property panel with position, size and layout first

Status: DRAFT 2026-12-28 (KST), waiting for its independent review (record in section 12); Full tier (user-visible behaviour; amends rules of earlier contracts). Planning only: this file is the contract, and each unit of section 9 is implemented in its own thread from it. Visualization-track item [V-146](d9-visualization-track.md#status-index), item 2 of the gap audit of 2026-12-28, taken by the coordinator under the user's standing instruction of 2026-12-25 to keep going with the next step. Questions V146-Q1 to Q8 (section 10) are adopted as recommended under the user's instruction of 2026-12-24 (추천안 자동 채택, recommended option auto-adopted, 2026-12-28).

Owners: this file owns the order of the property panel's sections, the rows of the sections it names, the icon buttons of the page and layer lists, criteria V146-A1 to A12 and the units. [M8](mvp-m8-host-api-ui-contract.md) keeps the public components and their commands, [V-62](viz-v62-panel-names-contract.md) the names of fields and options, [V-92](viz-v92-number-fields-contract.md) the number fields, [V-42](viz-v42-align-buttons-contract.md) the align buttons, [V-131](viz-v131-editable-polygons-arcs-contract.md) the shape sections, and every other contract the fields of its own section. They stay in force except as section 2.2 lists.

Terms. The **panel** is what `PropertyPanel` of `packages/ui` renders. The **column** is the studio's right column (`aside.vs-right`), which scrolls. A **section** is one `fieldset` of the panel with its legend. A **control** is an input, a select, a button or a text area. The **inner width** is the column's `clientWidth` less the sections' side padding: 255 px with an overlay scrollbar and about 239 px with a classic one at a 1,280 px window.

## 1. What a person sees

1. **Position and size come first.** With a layer selected, the panel starts with the align buttons and then X, Y, W, H and the rotation. Corner radii, constraints, auto layout, the position in a layout and the resizing rules follow directly. The layer's name, opacity and blend mode come next, then what belongs to a component or instance, then text, fill, stroke, effects and layout grids.
2. **The panel is shorter.** Fields that took a line each share lines, and buttons that stood on a line of their own move into the line of the section's heading. A selected rectangle's panel ends inside the window at 1,280 × 900 px without scrolling.
3. **Nothing is hidden.** Every field and button that shows today still shows for the same selection, with the same name, and does the same thing.
4. **Icons in the lists.** The buttons that add, duplicate and remove a page, the four buttons that reorder layers and the button that hides or shows a layer are icons with a tooltip instead of words.

Out of scope (section 11): sections or rows that open and close, an own colour picker, variables on size and layout fields, a wider column, changes to the Local styles, Import and Export panels, new fields.

## 2. Starting point and changes to earlier rules

### 2.1 Starting point (main at 5aaf3a9e)

- **Composition.** `PropertyPanel` renders `AlignSection`, `ShapeSection` (Polygon or Arc), `AppearancePanel` with `layout="section"` (Fill, Stroke, Layer with opacity and blend mode, Corner radii, inside the landmark "Appearance", test ID `appearance-panel`), `PropertySections` and `CanvasSection`. `PropertySections` renders, in order: Transform, Name and visibility, Mode, Line, Constraints, Text, Auto layout, Position in layout, Resizing, Effects, Layout grid, Boolean, Path, Symbol or Instance, and the variant and component sections (Properties, Variant properties, Variant, Layers, Nested instance, Layer overrides, Component). All four components are public (M8-T2). The studio and the M8 layout (`?test=1`) of `next-host` render `PropertyPanel`; `?bench=1` renders `AppearancePanel` in its `aside` layout.
- **Measured for this plan** on 2026-12-28 in the cloud (Chromium 1243 with a software renderer, 1,280 × 900 px, studio layout, overlay scrollbar; a feasibility measurement, not a performance record). Heights in CSS px:

| Selection               | Panel | Sections in order, with heights                                                                                                                               |
| ----------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rectangle               | 975   | Align 60, Fill 281, Stroke 58, Layer 129, Corner radii 135, Transform 121, Name and visibility 88, Effects 103                                                |
| Rectangle with a stroke | 1,365 | as above with Stroke 389, and Path 58                                                                                                                         |
| Text                    | 1,052 | Align 60, Layer 129, Transform 121, Name and visibility 88, Text 552, Effects 103                                                                             |
| Frame with auto layout  | 1,345 | Align 60, Fill 281, Stroke 58, Layer 129, Corner radii 135, Transform 147, Name and visibility 88, Auto layout 152, Resizing 117, Effects 103, Layout grid 74 |

The column shows 812 px of it. Below the panel stand Import (56) and Export (79), which is how the audit counted 1,109 px for a rectangle. Transform is the sixth section of a rectangle.

- **Lists.** `PageList` shows the words "add page", "duplicate page" and "remove page"; `LayerTree` shows "forward", "backward", "front" and "back" and, per row, "hide" or "show". The lock button of a row is an icon already (V-31).

### 2.2 Changes to earlier rules

- M8 section 7.3 and M8-R1 to R5 (what the panel holds, in which order): section 3. V-42 ("the panel starts with Align") stands. V131-L1 (the shape section stands below Align and above the appearance): it stands below Corner radii (O1); V131-A15's "in view" stands.
- V62-N1 ("control order does not change" was that item's own promise): the order is section 3's. Its rule that a visible name is part of the accessible name gains a second exception beside °: the four corner marks of R2. Its table loses the row "Name and visibility", whose field "Name" moves under "Layer".
- V-138, record of U4 ("Mode" stands below "Name and visibility"): it stands directly below "Layer" (O1).
- M8-L2 and M8-L4 (the list buttons), V-55 (duplicate page) and V-31 (the visibility button): the buttons show icons (section 6). Their test IDs, accessible names, commands and disabled states stand.
- V62-A6 (nothing reaches past the column or overlaps) stands for every row of this contract, with a classic scrollbar too.
- M8-T1 to T3: no export is added or removed, and no public type changes. `docs/host-api.md` and the contracts named above: each unit corrects the sentences it makes untrue and adds a pointer to this file.
- No document format, command, query, scene or renderer change. `FORMAT_REVISION` stays.

## 3. Order

- **V146-O1 the order of the panel.** For any selection, the sections that show (each by today's rule for showing it) stand in this order:

| Group               | Sections, in order                                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 Position and size | Align; Transform; Corner radii; Polygon or Arc; Line; Constraints                                                                                            |
| 2 Layout            | Auto layout; Position in layout; Resizing                                                                                                                    |
| 3 Layer             | Layer (name and visibility, opacity, blend mode); Mode                                                                                                       |
| 4 Component         | Symbol or Instance; Properties; Variant properties; Variant; Component; Layers; Nested instance; Layer overrides (these keep today's order among themselves) |
| 5 Content and paint | Text; Fill; Stroke                                                                                                                                           |
| 6 After paint       | Effects; Layout grid; Boolean; Path                                                                                                                          |
| 7 Nothing selected  | Canvas                                                                                                                                                       |

- **V146-O2 one Layer section.** "Name and visibility" is no longer a section. The section "Layer" holds the name field and the "visible" checkbox, then the opacity (field, slider, variable button), then the blend mode. With several layers selected it shows as each part shows today.
- **V146-O3 the two messages.** The appearance's error (`appearance-error`) and the sections' refusal (`property-refusal`) keep their test IDs, texts and rules for showing. Each stands at the end of the group of the control that caused it, so that it is in view where the person acted, or at the end of the panel when a unit shows that this cannot be had without a public change; the unit's record says which.
- **V146-O4 the document order is the visible order.** The order on screen, the order of the markup and the Tab order are the same: no unit reorders by CSS.
- **V146-O5 the public pieces.** `PropertyPanel` is the only component whose composition changes. `PropertySections` rendered alone shows the sections it shows today less "Name and visibility", whose fields it shows in a section "Layer" without opacity and blend mode, in O1's order. `AppearancePanel` with `layout="section"` rendered alone shows Fill, Stroke, Layer (opacity and blend mode) and Corner radii as today, with the rows of section 4. In `PropertyPanel` the landmark "Appearance" (`appearance-panel`) wraps Fill and Stroke; the opacity, the blend mode and the corner radii stand outside it. How `PropertyPanel` takes the parts from the two files is the unit's choice, inside `packages/ui` and without a new export.
- **V146-O6 the `aside`.** `AppearancePanel` in its default `aside` layout keeps its markup, byte for byte (V62-N3, V62-A3), in every unit.

## 4. Rows

Each rule holds at both inner widths of the terms. "On the heading's line" means at the right end of the line that holds the section's legend, inside the section. Captions are V62-N1's: above a field, or beside it where this section says "beside".

- **V146-R1 Align.** The legend "Align" is in the markup and names the group, and is not shown; the eight buttons stand on one line.
- **V146-R2 Transform and Corner radii.** Transform keeps its two-column grid (X and Y, W and H, rotation and the flip buttons) and "Clip content" below it. In Corner radii the link button and the variable button stand on the heading's line; the four fields stand two to a line, each with a corner mark beside it (a quarter circle that shows which corner) instead of the words above it. The words stay the fields' accessible names and are their tooltips.
- **V146-R3 Layer.** Three lines: the caption "Name" beside its field with "visible" at the end; "Opacity" beside its field, the slider and the variable button; "Blend mode" beside its menu.
- **V146-R4 Fill.** The add button stands on the heading's line. One fill with a solid colour takes at most three lines and the palette: the visible checkbox, "Type", the fill's "Opacity" and the style button and remove button share a line; the colour well, eyedropper, "Colour" and "Alpha" share a line, with "Blend mode" on it or on a third line; the move up and move down buttons show on the first line only while the layer has two or more fills (today they show disabled for one fill). The palette colours stand on one line. Gradient and image controls keep their fields and may share lines two or three to a line.
- **V146-R5 Stroke.** The "stroke" checkbox and the add button stand on the heading's line. A stroke's paint follows R4. "Width" and "Position" share a line, "Cap" and "Join" share a line, and "Miter limit", "Dash pattern" and "Dash phase" share a line.
- **V146-R6 Text.** The text style button stands on the heading's line. "Sizing", "Align" and "Vertical" share a line; "Letter spacing", "Line height" and "Paragraph" share a line; the text colour follows R4.
- **V146-R7 Effects and Layout grid.** The style button stands on the heading's line, and the add buttons stand on one line.
- **V146-R8 what stays.** Every control that shows for a selection at 5aaf3a9e shows for it after every unit, with its accessible name, role, test ID, value, disabled state and commit rule, except the two move buttons of a single fill or stroke (R4). No control is added. A visible name that R2 to R7 do not name stays as V62-N1 has it. Section legends other than "Name and visibility" stay.

## 5. Room for two later items

- **V146-F1 an own colour picker** (gap audit item 4). The colour well, the eyedropper, "Colour" and "Alpha" of a paint are one group on one line (R4), in fills, strokes, text, effects, layout grids, the canvas and "Layer overrides" alike. The later item may replace the well by a button that opens its picker and may move the palette line and "Alpha" into the picker, without a change of the order or of another line. This contract keeps the browser's colour input and the palette.
- **V146-F2 variables on size and layout fields** (V-147, planned in parallel). In Transform, Auto layout and Corner radii, no line holds more than two number fields, and each such field is at least 72 px wide at the narrow inner width, so that a variable button of 20 px can stand at the end of any of them without a new line. The four minimum and maximum sizes of Resizing stay four to a line, as today; whether they take variables, and on how many lines, is V-147's to decide. V-147 owns that button, its place and its names; if it needs a rule of this section changed, it amends this file.

## 6. Lists

- **V146-L1 page buttons.** `add-page`, `duplicate-page` and `remove-page` show a plus, a copy and a minus icon. Their accessible names are today's words ("add page", "duplicate page", "remove page") and their tooltips the same words with a capital.
- **V146-L2 layer buttons.** `reorder-forward`, `reorder-backward`, `reorder-front` and `reorder-back` show icons (one step up, one step down, to the top, to the bottom); a row's visibility button shows an open eye for a visible layer and a struck eye for a hidden one, as the lock button shows a lock. Accessible names: "forward", "backward", "front", "back", and "hide" or "show", as today's words; the tooltips stay.
- **V146-L3** The icons come from `icons.tsx` of `ui`, drawn as the toolbar's are. Both layouts of `next-host` get them, since the components are shared. A row keeps exactly three Tab stops (V-20), and the row height and the list's windowing are unchanged.

## 7. Acceptance criteria

Heights are `getBoundingClientRect().height` of a section or of the panel, in the studio at 1,280 × 900 px, zoom 100 %. A **ratio** is a height after the unit divided by the height of the same selection, in the same browser and on the same machine, at the unit's base commit. The four **selections** are the rows of 2.1's table, made by the commands the measuring spec holds.

| ID       | Criterion                                                                                                                                                                                                                                                                                                                                  | Evidence                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| V146-A1  | O1 and O2: for each selection of V62-A1's list, and for a component set, a variant, an instance with a focused layer, a line, a polygon, an ellipse, a boolean and two layers, the legends of the rendered `PropertyPanel` are in O1's order, "Name and visibility" is absent and "Layer" holds the name field                             | Unit test over the rendered markup                                  |
| V146-A2  | R8: for the same selections, the set of controls of the rendered `PropertyPanel` (role, accessible name, test ID, disabled state, value) equals the set at 5aaf3a9e, from a committed list made at that commit; the only differences are the move buttons of R4                                                                            | Unit test against the committed list                                |
| V146-A3  | O6: V62-A3's fixture test passes unchanged                                                                                                                                                                                                                                                                                                 | Existing unit test                                                  |
| V146-A4  | O5: `PropertySections` alone and `AppearancePanel` with `layout="section"` alone show the sections O5 names, in order                                                                                                                                                                                                                      | Unit test                                                           |
| V146-A5  | In the studio, for each of the four selections, the top of Transform is at most 48 px below the top of the panel, and the sections of groups 1 and 2 all stand above "Layer"                                                                                                                                                               | `test:v146-panel-layout`                                            |
| V146-A6  | O4: from the first control of the panel, Tab visits its controls in the order of their positions (top to bottom, then left to right inside a line)                                                                                                                                                                                         | Same spec                                                           |
| V146-A7  | After U2, for the rectangle: the heights of Align, Transform, Corner radii and Layer together have a ratio of at most 0.76 to the heights of Align, Transform, Corner radii, Layer and Name and visibility at the base                                                                                                                     | Same spec; numbers in the unit's record                             |
| V146-A8  | After U3: Fill and Stroke together have a ratio of at most 0.72 for the rectangle and of at most 0.74 for the rectangle with a stroke                                                                                                                                                                                                      | Same                                                                |
| V146-A9  | After U4: Text has a ratio of at most 0.80 for the text; Effects (empty) at most 0.88 and Layout grid (empty) at most 0.82 for the frame                                                                                                                                                                                                   | Same                                                                |
| V146-A10 | After the last of U1 to U4: the panel's ratio to its height at U1's base commit is at most 0.76 for the rectangle and for the rectangle with a stroke and at most 0.80 for the text and for the frame with auto layout; and for the rectangle the bottom of Effects is inside the column's visible box with the column scrolled to the top | Same; screenshots of the four panels before and after in the record |
| V146-A11 | V62-A1 (with the corner marks as a second exception), V62-A6 and V62-A7 hold for the new rows, with an overlay and with a classic scrollbar; F2's 72 px holds for every number field of the three sections it names                                                                                                                        | `test:v62-panel-names`, extended; `test:v146-panel-layout`          |
| V146-A12 | L1 to L3: the eight kinds of button show an icon and no text, have the accessible names and tooltips of section 6 and send the same commands; the visibility icon follows the layer's state; a row has three Tab stops                                                                                                                     | Unit test of the lists; `test:v146-panel-layout`                    |

Every unit also needs: `pnpm check` and CI green; the suites of section 8 passing, in the cloud's headless project where a suite has one and in headed Chrome and Edge on the main PC through the coordinator (tier 1 for the suites a unit names, [validation](../validation.md#headed-run-tiers)); screenshots of the changed sections attached to its pull request; one independent review of the diff. U1 adds the measuring spec `test:v146-panel-layout` with its headless project and records each base height it will be judged by.

## 8. Tests and hand checks that depend on today's order

A unit changes a test only where an order, a position, a legend or a shown word that this contract moves is what the test reads, lists each change in its record, and changes no other assertion.

| Test                                                                                                                                                                                                      | What it reads                                                                                                                                                     | Unit                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `tests/unit/v131-shape-ui.test.ts` (V131-A15)                                                                                                                                                             | the first two legends are "Align" and the shape's                                                                                                                 | U1                                             |
| `tests/v131-shapes/v131-shapes.spec.ts` (V131-A15)                                                                                                                                                        | Align above Arc above Fill, Arc wholly in view; a screenshot                                                                                                      | U1                                             |
| `tests/unit/v42-align-buttons.test.ts`                                                                                                                                                                    | the markup directly after `property-panel` is `<legend>Align</legend>`                                                                                            | U2 (hidden legend)                             |
| `tests/unit/m8-u5-ui-property.test.ts`, `tests/unit/v37-ui.test.ts`, `tests/unit/v122-property-ui.test.ts`, `tests/unit/v129-boolean-ui.test.ts`, `tests/unit/e41-u7-effects-panel.test.ts`               | legends by exact markup, and orders among them                                                                                                                    | U1; U4 where a button joins the heading's line |
| `tests/unit/v62-panel-names.test.ts`, `tests/v62-panel-names/v62-panel-names.spec.ts`                                                                                                                     | a visible name for every field; overlaps; a click on a name                                                                                                       | U2 to U4                                       |
| `tests/v93-select-inner/v93-select-inner.spec.ts`                                                                                                                                                         | at most 20 Tab presses from the canvas reach `fill-0-visible`                                                                                                     | U1                                             |
| `tests/v57-canvas-focus/v57-canvas-focus.spec.ts`                                                                                                                                                         | the first enabled select, colour input, slider, variable button and text field of the column                                                                      | U1                                             |
| `tests/m4-next-host/m4-next-host.spec.ts`, `tests/m8-next-host/m8-next-host.spec.ts`, `tests/m6b-next-host/m6b-next-host.spec.ts`                                                                         | controls looked up inside the landmark "Appearance" or `appearance-panel` (O5 moves opacity, blend mode and radii out of it); Tab from one text field to the next | U1                                             |
| `tests/support/m8-n3-read.ts`                                                                                                                                                                             | the width of `appearance-panel`                                                                                                                                   | U1 (to be confirmed unchanged)                 |
| `tests/v99-opacity-percent/v99-opacity-percent.spec.ts`                                                                                                                                                   | the group "Layer" by exact name                                                                                                                                   | U1 (to be confirmed)                           |
| `tests/v69-font-list/v69-font-list.spec.ts`, `tests/v39-styles/v39-styles.spec.ts`, `tests/v110-star-tool/v110-star-tool.spec.ts`, `tests/v42-align/v42-align.spec.ts`, `tests/v53-flip/v53-flip.spec.ts` | scroll positions and boxes inside the column                                                                                                                      | U1 to U4                                       |
| `tests/m8-next-host/m8-next-host.spec.ts`                                                                                                                                                                 | the visibility button's text "hide" and "show"                                                                                                                    | U5                                             |
| `tests/unit/m8-u4-ui-layers.test.ts`, `tests/v55-duplicate-page`, `tests/v97-page-reorder`, `tests/v58-rename-pages`, `tests/v48-layer-drag`, `tests/v20/v20-render-count.spec.ts`                        | the list buttons' labels, sizes and Tab stops                                                                                                                     | U5                                             |

Every suite that opens the studio's right column runs for U1 (the `v*`, `m4`, `m6b`, `m7`, `m8` and `e41` next-host suites); a failure outside this table is treated by the rule above.

Hand checks the user has open or may be given again, whose steps name a place in the panel. The unit that moves the place corrects the words in the owning file, and tells the coordinator which steps changed:

- [V-138, section 12](viz-v138-variable-aliases-frame-modes-grid-styles-contract.md#12-hand-checks-for-the-user): the U1 check ("in the Fill row"), the U4 check (the group "Mode" and where it stands) and the U5 check (the Layout grid section's buttons).
- V-134 (the seven fields under an image fill) and V-133 (the gradient type menu): the steps given to the user in their threads.
- [V-122](viz-v122-nested-instances-component-properties-contract.md) (a text property field), [V-115](viz-v115-text-case-spacing-contract.md) and [V-69](viz-v69-font-list-contract.md) (the Text section's fields and font list).

New hand check, after the last unit, from an empty canvas in the studio (http://127.0.0.1:4194, "New file"); the last unit's thread corrects any word that differs from the screen:

1. Choose the Rectangle tool and drag a rectangle. Expected: the right column starts with the align buttons, then "Transform" with X, Y, W and H, and everything down to "Effects" shows without scrolling.
2. Choose the Frame tool, drag a frame beside the rectangle and, with the frame selected, press Shift+A. Expected: "Auto layout" and "Resizing" stand directly below "Transform" and "Corner radii", above "Layer".
3. Look at the left column. Expected: the page buttons and the layer order buttons are icons; resting the pointer on one shows its name.

## 9. Units

Each unit is one pull request that merges alone and leaves the studio usable. U1 goes first. U2, U3 and U4 change the same two files, so they run one at a time, in any order. U5 touches other files and can run at any time.

| Unit                            | Content                                                                             | Criteria        | Files (packages/ui/src unless said)                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------- |
| U1 order                        | O1 to O6; the measuring spec and the base heights; the committed control list of A2 | A1 to A6        | `property-panel.tsx`, `appearance-panel.tsx`; `tests/`, a Playwright config, `package.json` |
| U2 position, radii, layer       | R1 to R3; F2 for Transform and Corner radii                                         | A2, A3, A7, A11 | the same two files, `align-section.tsx`, `fields.tsx`                                       |
| U3 paint                        | R4, R5; F1; F2 does not apply                                                       | A2, A3, A8, A11 | `appearance-panel.tsx`, `color-controls.tsx`, `style-controls.tsx`                          |
| U4 text, effects, grids, layout | R6, R7; F2 for Auto layout                                                          | A2, A3, A9, A11 | `property-panel.tsx`, `effect-fields.tsx`, `layout-grid-fields.tsx`, `font-field.tsx`       |
| U5 list icons                   | L1 to L3                                                                            | A12             | `layers.tsx`, `layer-model.ts`, `icons.tsx`; `apps/next-host/src/v25-studio.tsx` (styles)   |

The last of U1 to U4 to merge also shows A10, gives the user the hand check of section 8 and writes the exit line in section 12. Each unit is Full tier under this contract: its code is reviewed after it, and no second contract review is needed unless it changes a rule here.

## 10. Questions (recommended options adopted 2026-12-28, 추천안 자동 채택)

- **V146-Q1 where the name goes.** (a) In "Layer", below the position and layout groups (recommended: the request is position, size and layout first, and the name is edited in the layer list too). (b) A line at the very top, as Figma has it.
- **V146-Q2 hidden parts.** (a) None: every control stays in view (recommended: no test or habit breaks, and the gain is still about a quarter). (b) Rarely used lines (miter and dash, min and max sizes, the palette) behind a button, for a panel about 40 % shorter; kept as a later item.
- **V146-Q3 the column's width.** (a) Unchanged (recommended: a wider column moves the canvas, and with it the positions in many headed suites). (b) 20 px wider.
- **V146-Q4 corner radii.** (a) Corner marks instead of the words above the four fields (recommended, saves two lines). (b) Words kept.
- **V146-Q5 component sections.** (a) Between "Layer" and "Text" (recommended: for an instance they are its main controls). (b) At the end, as today.
- **V146-Q6 list buttons.** (a) Icons in both layouts, names kept (recommended). (b) The studio only.
- **V146-Q7 how "shorter" is judged.** (a) By ratios to the height at the base commit in the same browser (recommended: fonts and menus differ in height between the cloud and the main PC). (b) Fixed pixel limits.
- **V146-Q8 the Align legend.** (a) Not shown, still the group's name (recommended). (b) Shown.

None of these is hard to undo: no format, command or export changes, and each is a layout choice inside `packages/ui`.

## 11. Limits and later items

- The gain is about a quarter of the height, not a half: without hidden parts (Q2) a rectangle with a stroke still needs scrolling, and so does a text and an auto-layout frame. The estimate behind the ratios comes from counting lines on screenshots, not from a prototype; a unit that cannot reach its ratio inside R1 to R8 stops and reports instead of weakening it.
- At the narrow inner width a line of R4 may wrap "Blend mode" to a third line; the ratios allow for it.
- Auto layout, Position in layout, Resizing, Constraints, Line, Boolean, Path and the component sections change their place only; their rows stay, except that F2's width must hold for Auto layout in U4.
- The M8 layout's column is 300 px wide and gets the same rows; nothing is measured there beyond the existing suites.
- Later items, not started here: sections that open and close (Q2 (b)); the own colour picker (F1); variables on size and layout fields (F2); dragging a field's name to change its value; the Local styles panel's rows; Import and Export moved out of the column.
- Not checked for this plan: the heights on the main PC (the base heights of U1 settle them), screen readers, and a zoomed browser.

## 12. Record

- 2026-12-28 (KST): drafted at main 5aaf3a9e from the measurements of 2.1; Q1 to Q8 adopted as recommended.
