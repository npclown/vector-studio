# V-62 contract: names in the property panel, no demo panels, the eyedropper icon

Status: DONE 2026-12-24 (#635). Full tier (user-visible behaviour). Visualization-track item [V-62](d9-visualization-track.md#status-index). The user asked for it on 2026-12-24 ("남은 불편들을 해결하고": fix the remaining inconveniences), items 1 to 3 of the list they were given. The choices in section 4 are adopted as recommended under the user's standing instruction of 2026-10-24 (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

- Most fields of the property panel have only an accessible name. On screen, a selected rectangle shows a column of unnamed boxes, and one has to guess which is the stroke's miter limit.
- Several menus show the document format's own words: `autoWidth`, `butt`, `startEnd`, `pad`.
- The studio shows a sample panel ("Star", with "Create star") at all times and a debugging box ("Path data") for every selected path. Neither is a product feature.
- The eyedropper button shows the clipped word "dro…". `EditorToolbar` looks its icon and name up by the M8 row's short label `dropper`, which neither table has.

## 2. Behaviour

**V62-N1 field names.** In the property panel each text field and menu has a short visible name next to or above it. Those that already have one (X, Y, W, H and ° in Transform, the padding letters, effect X, Y and Blur, gap, layout grid numbers, a variant's values, an instance's Variant menus) keep it. New names:

| Section | Names |
| --- | --- |
| Align, several layers ([V-151](viz-v151-tidy-up-spacing-contract.md), P2) | Horizontal, Vertical |
| Fill, stroke paint | Type, Colour, Alpha, Stop _n_ with Colour and Alpha, Angle, Spread, Scale mode, Tile scale; for an image also Exposure, Contrast, Saturation, Temperature, Tint, Highlights and Shadows ([V-134](viz-v134-image-adjustments-contract.md), P1); for a fill row also Opacity and Blend mode |
| Stroke | Width, Cap, Join, Miter limit, Dash pattern, Dash phase |
| Selection colours ([V-153](viz-v153-selection-colours-contract.md), P2) | Colour, Alpha |
| Layer | Name, Opacity, Blend mode |
| Corner radii | A corner mark each since V-146 U2 ([V146-R2](viz-v146-panel-order-contract.md#4-rows)); the words Top left, Top right, Bottom left and Bottom right are the tooltips |
| Line, Constraints | Start arrow, End arrow; Horizontal, Vertical |
| Text | Sizing, Align, Letter spacing, Line height, Family, Size, Colour |
| Auto layout | Main alignment, Cross alignment |
| Resizing | Width, Height; the options lose their W and H prefix |
| Effects | Kind, Colour, Opacity |
| Layout grids | Type, Alignment, Colour, Opacity |
| Properties (component set) | Name |
| Layer overrides | Fill colour, Stroke colour, Opacity |
| Canvas (nothing selected) | Background, Grid colour, Grid opacity, Grid size |

A visible name is part of the control's accessible name, ignoring case, so speech control finds it (WCAG 2.5.3); the symbol ° of Rotation and, since V-146 U2, the four corner marks are the exceptions. Accessible names, roles, test IDs, control order and commit rules do not change with this item; since 2026-12-28 the order of the sections is [V146-O1](viz-v146-panel-order-contract.md#3-order)'s.

Clicking a name focuses its field. Pressing a new name does not take focus away first, so the name of a text run field (Family, Size, Colour) keeps the text edit selection as the field itself does (M8-R4).

**V62-N2 option names.** Menus show words instead of stored values:

| Menu | Shown |
| --- | --- |
| Paint type | None, Solid, Linear gradient, Radial gradient, since 2026-12-27 Angular gradient and Diamond gradient ([V-133](viz-v133-angular-diamond-gradients-contract.md), P1), Image |
| Gradient spread | Pad, Reflect, Repeat |
| Stroke cap; join | Butt, Round, Square; Miter, Round, Bevel |
| Arrows | None, Line, Triangle; since 2026-12-30 also Reversed triangle, Circle, Diamond ([V168-P2](viz-v168-arrowheads-contract.md#8-the-panel-ui-u2)) |
| Constraints | Left, Right, Left and right, Centre, Scale; Top, Bottom, Top and bottom, Centre, Scale |
| Text sizing; align | Auto width, Auto height, Fixed size; Left, Centre, Right |
| Layout grid type | Grid, Columns, Rows |
| Layout grid alignment | Stretch, Left, Centre, Right for columns; Stretch, Top, Centre, Bottom for rows |

The option values, and so the stored document, are unchanged.

**V62-N3 bench page.** `AppearancePanel` with `layout="aside"`, its default, keeps its markup and option text, so `?bench=1` is unchanged ([M8-N5](mvp-m8-host-api-ui-contract.md)). This amends M8-R1, under which `layout` changed the outer box only: the `section` form now also has the names of N1 and N2. Since 2026-12-27 its paint type lists have the two options of [V133-P1](viz-v133-angular-diamond-gradients-contract.md) too, shown as `angular` and `diamond`. Since 2026-12-30 its strokes of boxes have the "Sides" menu and fields of [V167-P1](viz-v167-stroke-sides-contract.md#8-the-stroke-section-ui-u2), and since 2026-12-31 its corner radii the "Smoothing" field of [V170-C1](viz-v170-corner-smoothing-rounded-polygons-contract.md#9-controls-ui-and-appsnext-host-u3).

**V62-N4 other hosts.** `PropertyPanel`, `PropertySections`, `CanvasSection` and `EditorToolbar` are public, so every host gets the names and option words, and taller sections. next-host's M8 layout (`?test=1`, `?layout=legacy`) gets them too; its right column scrolls by itself, so the M8-N3 budget is unaffected.

**V62-D1 demo panels.** Without `?debug=1` the studio shows no path data box, and shows the Star panel only while exactly one star is selected, with that star's Points and Inner ratio and without "Create star"; a star in an existing document can so still be edited. With `?debug=1` the studio is as before: the Star panel always, the path data box for one selected path. This hides every extension panel by default, which is acceptable because the studio registers only `ext.star`. The M8 layout keeps the full Star panel. The `ext.star` extension stays registered, so documents with stars open and draw as before.

**V62-E1 eyedropper.** `EditorToolbar` takes each tool's icon and name from its tool ID. The button shows the pipette icon and is named "Eyedropper (I)", the one accessible name this item changes. The M8 row keeps `dropper`.

## 3. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V62-A1 | Every text input and select of the rendered `PropertyPanel` has a visible name contained in its accessible name (° and the four corner marks excepted), for: nothing selected; a rectangle with a stroke and a dash; two fills; an image fill; linear and radial gradients; a line; a path; a text; a frame with auto layout and each layout grid type, and its child; each effect kind; a component set, a variant and an instance with a focused layer | Unit test over the rendered markup |
| V62-A2 | The menus of the N2 table show its words, and their option values are the model's | Unit test |
| V62-A3 | `AppearancePanel` in its `aside` layout renders the same markup as at `c9133e2` for a stroked solid, a gradient, two fills and a mixed selection | Unit test against a committed fixture, regenerated on 2026-12-27 for V-133's two options alone |
| V62-A4 | Studio: no "Create star" and no path data box with nothing, a rectangle or a path selected; one selected star shows its two fields, and an edit applies; with `?debug=1`, "Create star" shows with nothing selected and the path data box for one selected path | `test:v62-panel-names` |
| V62-A5 | Studio: every built-in tool button shows an icon and no text; the eyedropper's name is "Eyedropper (I)" | Same spec |
| V62-A6 | No field, name or button of the panel reaches past the right column's `clientWidth` or overlaps another, for the A1 selections, in the studio with a visible (classic) scrollbar and in the M8 layout | Same spec; screenshots looked at |
| V62-A7 | In the studio, clicking a name focuses its text field or menu; with three letters selected in text edit, clicking "Size" and typing a size resizes those letters only | Same spec |
| V62-A8 | `pnpm check` passes, and in headed Chrome and Edge on the main PC `test:v62-panel-names` and the suites that use the panel or toolbar: m4, m6b, m8, e41, v34, v35, v37, v38, v39, v42, v46, v49, v53, v57 | CI; main PC |

Two unit tests of `m8-u5-ui-property.test.ts` change on purpose: the one that compares the `section` and `aside` markup (N3; A3's fixture replaces the `aside` half, and the test then compares the controls and their accessible names), and the option text of "Horizontal constraint" (N2).

## 4. Choices (adopted as recommended, 2026-12-24)

- **Where the name sits.** (a) above the field, two or more fields to a line (recommended: fits 280 px with names such as "Letter spacing"). (b) left of the field: one field to a line, about twice as tall. Adopted (a).
- **Demo panels.** (a) hide them behind `?debug=1` and keep the star's fields for a selected star (recommended). (b) delete them: the path data box was added at the user's request on 2026-11-06 for reporting drawing defects, and the star is the documented sample of the extension API. Adopted (a).
- **Language.** (a) English, like the rest of the editor (recommended). (b) Korean: a separate decision about localization, which M8 left out of scope. Adopted (a).

## 5. Limits

- The panel gets taller, so more of it needs scrolling.
- An extension tool still shows its ID as text: extensions have no icon field.
- The Star panel opens expanded again at each selection of a star.
- The mode menu of the Local styles panel still has no visible name; that panel is not part of this item.
- The corner radii kept their clockwise order with this item; since V-146 U2 Bottom left stands under Top left.
- A gradient stop's first field is named Stop 1, not that it is an offset.
- Alpha is still 0 to 1 while the opacity fields are percentages.

## 6. Documents

This item updates [`docs/host-api.md`](../host-api.md) (names, option words, the `aside` form, the toolbar's eyedropper), [`docs/requirements.md`](../requirements.md) (the panel names its fields; no demo panels by default), the M8 contract (M8-R1 amendment), the `AppearancePanelProps` comment and the track row, and the README's line on the intermittent drag bug.

It also records what the user reported on 2026-12-24 after trying both on the main PC ("둘다 정상 동작", both work): a drag through a real Alt+Tab, in the [V-44 contract](viz-v44-drag-focus-loss-contract.md) (A6), and releasing the real Alt key after a resize, in the [V-47 contract](viz-v47-drag-modifiers-contract.md).

## 7. Record

- Contract review r1 (2026-12-24): NOT READY, four blocking findings (fields missing from the N1 table, the M8-R1 amendment not named, two unit tests that change, a name press ending text edit), nine should-fix and five nits. All applied.
- Order: the revised contract was reviewed together with the implementation, not before it, which differs from the Full tier's order in `AGENTS.md`.
- Review r2 (2026-12-24, contract and diff together): contract READY; diff NOT ACCEPTED on two points of evidence (A6 did not cover every A1 selection; V-44 was marked Done without A6's details) and no product defect. Applied, with its six should-fix and the nits, except the two now listed in section 5 and the icon's identity in A5, which the [toolbar screenshot](../evidence/v62/toolbar-studio.png) shows.
- Re-review of the corrections (2026-12-24): ACCEPTED, no blocking item.
- Cloud container (2026-12-24, headless Chromium on SwiftShader with classic scrollbars, Node 22.24.0): `test:v62-panel-names` 5/5; [the panel in the studio](../evidence/v62/panel-studio.png) for a rectangle (two parts), a text, a frame and an instance. Also passing: m8 18/18, e41 8/8, v34 1/1, v35 3/3, v37 1/1, v42 2/2, v46 17/17, v49 6/6, v53 3/3, v57 11/11. `test:unit`: every test but `p3-b0r-identity`, the known Node 22 failure.
- One test each of `test:v38-rulers` (the software renderer fails, so a frame cannot be captured) and `test:v39-styles` (a focus check in a page that has no window focus) fails in the container, with the same errors at `c9133e2`.
- V62-A8, headed on the main PC (2026-12-24, at `6678acb6`): PASS, 107 of 107 each in Chrome and Edge, none skipped: v62 5, m4 5, m6b 19, m8 18, e41 8, v34 1, v35 3, v37 1, v38 7, v39 1, v42 2, v46 17, v49 6, v53 3, v57 11. The two tests that fail in the container pass there.
- That run's screenshot showed a fill row's up button on another line than down and remove. They now wrap together, and the spec checks it. The sync with V-68 also gave its two new "Layer overrides" fields their names. Both changes were checked in the container only.
