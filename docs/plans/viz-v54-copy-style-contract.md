# V-54 contract: copy and paste layer styles

Amended 2026-12-30 by [V-168](viz-v168-arrowheads-contract.md): a path that holds an arrowhead gives its two kinds to a copied style, and a path takes a style's kinds as a line does (V168-E2).

Status: DONE 2026-12-23 (#618; record in section 8), amended by [V-115](viz-v115-text-case-spacing-contract.md) (V115-E4: the copied text style holds the letter case and the paragraph spacing), Full tier (two editor commands, a snapshot field, two default key bindings, user-visible behavior). Visualization-track item [V-54](d9-visualization-track.md#status-index). The user approved the item on 2026-12-23 ("어 진행해", to the coordinator's list that names "스타일 복사"). Questions V54-Q1 to Q6 (section 6) take the recommended option under the user's standing rule of 2026-10-24 (추천안 자동 채택, recommended option auto-adopted).

Amended 2026-12-24 by [V-81](viz-v81-text-styles-contract.md): a copied text carries its text style's binding, and pasting it reaches instance texts of the target (S6, E2).

Amended 2026-12-24 by [V-70](viz-v70-text-formatting-contract.md): a copied text style carries the weight, the strikethrough and the vertical alignment (S2).

Amended 2026-12-24 by [V-85](viz-v85-text-gradient-contract.md): a gradient crosses between fills and text (V54-S4), so the limit in section 7 that says otherwise no longer holds.

Amended 2026-12-24 by [V-88](viz-v88-effect-styles-contract.md): a copied layer carries its effect style's binding (S5, S6).

Amended 2026-12-28 by [V-138](viz-v138-variable-aliases-frame-modes-grid-styles-contract.md), B-E4: a copied variable binding is written with the value of the mode each target shows (S6, E2), and an instance is read and compared as it shows its component (S5, S6).

Amended 2026-12-28 by [V-147](viz-v147-variables-sizes-text-contract.md), unit U1: a copied style carries no binding of a gap, padding, size or font size; the font size travels as a value or through a text style, and pasting it ends the target's own `fontSize` binding (S6).

Amended 2026-12-28 by [V-147](viz-v147-variables-sizes-text-contract.md), unit U2: nor does it carry a binding of the words or the visibility (S6).

## 1. What a user can do

- Select one layer and choose **Copy style** in the right click menu, or press Ctrl+Alt+C (⌥⌘C on a Mac).
- Select one or more layers and choose **Paste style**, or press Ctrl+Alt+V (⌥⌘V). They take the copied look and keep their position, size, shape, text and name (an auto-sized text whose font changes is laid out again). One undo step brings the old look back.
- Paste the same style as often as wanted, also on another page.

## 2. The copied style

**V54-S1 fields.** A style is taken from one node as it is at the copy; later edits of that node do not change it.

| Part | Taken from | Applied to |
| --- | --- | --- |
| Opacity, effects | every node | every node |
| Blend mode | every node | every node (S3) |
| Fills: the whole list | nodes with `fills`, instances (S5), text (S4) | nodes with `fills`, instances (S5), text (S4) |
| Stroke: paint, width, caps, joins, dash, or none | nodes with a `stroke` field, instances (S5) | the same types |
| Corner radii | rectangles; since [V-87](viz-v87-frame-corners-contract.md) frames, components and instances | rectangles; since V-87 frames and components |
| Line arrows | lines | lines |
| Text: family, size, weight, italic, underline, strikethrough of the first run; alignment, vertical alignment, letter spacing, line height | text | text, over all its runs |
| Colour style and variable bindings | S6 | S6 |

A part the source's type does not have leaves the target's own value. Except as S2, S4 and S5 say, a part it has but which is empty (no fill, no stroke, no effect) empties the target's, so the target ends up looking like the source. A target that takes no part is skipped without an error. When a part is not applied, the target's own bindings of it stay. Name, frame, rotation, constraints, visibility, lock, layout, layout grids, path data and a text's sizing mode and characters are never part of a style.

**V54-S2 lines keep a stroke.** A copied "no stroke" does not apply to a line, which would vanish.

**V54-S3 blend mode.** A container here is a type that takes `passThrough` in the model: group, mask group, frame, symbol, component set and instance. `passThrough` on a container and `normal` on any other node are the same default ("no blending"). Between two containers, or two other nodes, the mode is copied as it is. From a container to another node `passThrough` becomes `normal`; from another node to a container `normal` becomes `passThrough`. Every other mode is copied as it is.

**V54-S4 text and fills.** A text's colour stands for one fill. From a text, the fills are one visible `normal` fill at opacity 1 with the first run's colour. To a text, every run takes the colour of the topmost visible fill, its alpha multiplied by the fill's opacity; when there is no visible fill, or that fill is a gradient or an image, the text keeps its colours. Text to text copies the first run's colour.

**V54-S5 instances.** For fills, stroke and effects an instance counts as the frame it draws. From an instance, the fills and stroke are the source symbol's with the instance's overrides, and the effects are its own or, when it has none, the symbol's. To an instance, fills and stroke become its override of the symbol's root layer. A value equal to the symbol's own is no override; the comparison uses the symbol as it is after the paste, whatever the order of `ids`. Effects equal to the symbol's likewise leave the instance without its own, so it keeps following the symbol (E41-S10). Overrides of inner layers stay. A style with an image fill is applied like any other since [V-68](viz-v68-instance-image-fill-contract.md) (C2); before, it left an instance's fills unchanged. Paints of a mirrored instance are copied and compared as drawn ([V-67](viz-v67-flip-content-contract.md), E6).

**V54-S6 bindings.** The source's bindings are copied with their parts (from an instance, the symbol's fill, stroke and stroke width bindings for what the instance does not override, and the instance's own opacity binding); `fill` on a shape and `text` on a text correspond when S4 passes the paint on unchanged (the topmost fill, visible, at opacity 1). At the paste each binding that the document still resolves, and that the target can carry, sets the property to the *current* value of the style or variable and binds it. Any other binding is dropped and the copied value stays. A successful `loadDocument` drops every copied binding and keeps the values, since another document may use the same IDs for other styles (as V39-Q6). A target's own binding of a part that the paste writes is replaced or removed. Instances carry no fill or stroke bindings (V-39), so there the current value is written without one. A paint that the instance's mirror changes is copied without its binding ([V-67](viz-v67-flip-content-contract.md), E6).

**V54-S7 images.** A style with image fills carries their image table entries, so it still pastes after the source layer is deleted.

## 3. Editor (`editor-core`)

**V54-E1 `copyStyle { id? }`** is a session command: no undo step and no document change. `id` names a node of the active page (`editor.invalid-command` at `/id` when not a string, else `editor.unknown-node`). Without `id` it takes the one selected node; with none or several selected it does nothing. During a drag it reads the live document and leaves the drag alone, as `copy` does. It returns the copied node's ID, or no ID when it did nothing.

**V54-E2 `pasteStyle { ids? }`** is a document command: one undo step, or none when nothing changes. The checks in order: a copied style exists (`editor.empty-clipboard`), then `ids` as `setStyle` checks them. Without `ids` it applies to the selected nodes that are not locked, by themselves or by an ancestor, and does nothing when none is left; listed `ids` are all applied, locked or not (V31-E4). Each changed node passes the model's and its extension's checks, and the document its usual ones; any failure refuses the whole paste. So does a style image whose key the document holds with other data, when a target takes fills: `editor.image-invalid` at `/images/<key>` ([V-68](viz-v68-instance-image-fill-contract.md), C2). An auto-sized text whose typography changes is laid out again (`editor.no-text-layout` without a port); a copied size below the authored minimum, which only scaling can give, is written as it is. The selection stays.

**V54-E3 session state.** The copied style lives in the editor's memory, apart from the clipboard of `copy`, `cut` and `paste`: neither replaces the other. It survives page changes, undo and `loadDocument`, and ends with the editor. The snapshot gains `hasCopiedStyle: boolean`, with a query of the same name and a `session` event `hasCopiedStyle` when it turns true.

**V54-E4 keys.** Built-in actions `copyStyle` and `pasteStyle`, bound by default to `Mod+Alt+C` and `Mod+Alt+V` (Figma's). They run E1 and E2 without arguments. Outside text edit mode both are always consumed; with no copied style the paste key reports `editor.empty-clipboard` and changes nothing. In text edit mode M6b's key rules apply and the actions never run.

## 4. Menu (`ui`)

**V54-U1.** With a selection, the context menu gets a group of its own after the clipboard group: `context-copy-style` "Copy style", enabled with exactly one selected node, and `context-paste-style` "Paste style", enabled when `hasCopiedStyle` is true and a selected node is not locked, by itself or by an ancestor. Each shows its shortcut and runs the command without arguments, so it equals the key.

## 5. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V54-A01 | S1 to S3: every part between two rectangles, with frame, rotation, name, lock and visibility kept; emptying fills, stroke and effects; a rectangle to a line, path, ellipse, frame and group, and back; line arrows; a line keeps its stroke; the blend mode table, with a component set to and from a rectangle and a frame | Unit |
| V54-A02 | S4: shape to text (solid, faded, hidden top fill, gradient, no fill), text to shape, text to text with several runs, refit of an auto-sized text, no port | Unit |
| V54-A03 | S5: instance to rectangle, rectangle to instance, instance to instance of one symbol (no override left when equal), a symbol and its instance together in both orders; inner overrides stay; an image fill becomes the instance's override ([V-68](viz-v68-instance-image-fill-contract.md)) | Unit |
| V54-A04 | S6, S7: a bound fill, stroke, opacity and radius stay bound; a style changed or removed between copy and paste; text and fill bindings cross over; a target's binding is removed; an instance of a bound symbol; an image fill after its layer is deleted; a paste after `loadDocument` of a document whose style has the same ID gives the copied colour and no binding | Unit |
| V54-A05 | E1 to E4: each check and code, the locked rule, one undo step and none for no change, multiple targets, another page, a later edit of the source, independence from `copy` and `paste`, the snapshot field and event, both keys on both platforms, unbinding, neither acting in text edit mode | Unit |
| V54-A06 | U1: place, enabling, shortcuts and commands | Unit |
| V54-A07 | In the studio: copying the style of one rectangle by menu and pasting it onto two others by menu, and the same by keys, changes the document as S1 says; one undo restores both; "Paste style" is disabled before the first copy | `tests/v54-copy-style`, `pnpm test:v54-copy-style`, headed Chrome and Edge on the main PC |
| V54-A08 | `test:m2-next-host` presses both new default chords and passes | Headed on the main PC |

## 6. Questions (adopted as recommended, 2026-12-23)

- **V54-Q1 several selected at copy.** (a) Do nothing, the menu item disabled (recommended: no guess about which layer is meant; Figma does the same). (b) Take the topmost. Adopted (a).
- **V54-Q2 opacity and blend mode.** (a) Part of the style (recommended: they are in the Appearance panel). (b) Left out. Adopted (a).
- **V54-Q3 storage.** (a) The editor's memory (recommended: Ctrl+C content stays available beside it, and no new clipboard format). (b) The system clipboard, which would work across tabs but replace what the user copied. Adopted (a).
- **V54-Q4 text size and font.** (a) Part of a text's style (recommended, as Figma). (b) Colour only. Adopted (a).
- **V54-Q5 groups.** (a) A group takes opacity, blend mode and effects as one layer (recommended: it is what the group's own panel shows). (b) Apply to every layer inside. Adopted (a).
- **V54-Q6 changed colour style.** (a) A paste uses the style's current value (recommended: the layer is bound to the style, not to an old colour). (b) The value at the copy, unbound. Adopted (a).

## 7. Disclosures

- The copied style does not reach another tab or survive a reload.
- Copying from a layer inside an instance, or pasting onto one, is not offered; the instance itself is the layer.
- A text with several styles gives its first run's style, and a pasted text style makes the whole text uniform.
- A gradient or image fill cannot colour a text (the text model has solid colours only). A binding copied from a text is dropped when its colour style has since become a gradient, also for a shape.
- An instance's opacity is copied as its own value, not the product with the symbol's that detaching gives.
- Pasting a style without effects onto an instance clears its own effects; it then draws its symbol's, if any (E41-S10).
- Found during review and not fixed here: an image fill set as an instance override (V-37, V-32) is not counted as a use of the image table, so its image is dropped when no node uses it, and a style copied from that instance is then refused by shapes (`editor.image-invalid`). Fixed separately by [V-56](viz-v56-override-images-contract.md).
- The Mac key chords are covered by unit tests only.

## 8. Documents and record

The implementation updates [`requirements.md`](../requirements.md), [`host-api.md`](../host-api.md) (commands, snapshot, menu) and the V-54 track row.

- Contract review r1 (2026-12-23): NOT READY, three blocking findings (component sets in S3, image fills on instances in S5, bindings after `loadDocument` in S6), six should-fix and six nits. All applied in r2, mostly in the reviewer's wording; for image fills the option that stays inside this item was taken. The Primary accepted r2 without another contract review, since the changes are the reviewer's own proposals; the diff review checks them again.
- Diff review (2026-12-23, at `28cddf3`): READY WITH FOLLOW-UPS, applied: a text is laid out again only when its typography changes, an instance keeps following its symbol's effects (S5 amended), four missing test cases, and wording. Also noted for a separate fix: `setStyle` refuses `passThrough` on a component set.
- Container run (2026-12-23, Node 24.22.1, headless Chromium), all PASS: `test:unit` 6,821 tests, `test:v54-copy-style` 1, `test:m2-next-host` 6, `test:m8-next-host` 18. [Menu at 1280 × 900](../evidence/v54/context-menu-1280.png); at 720 px it scrolls, as before.
- Headed record (main PC, 2026-12-23, at `cafb25c`), all PASS, the same in Chrome and in Edge: `test:v54-copy-style` 1, `test:m2-next-host` 6 and `test:m8-next-host` 18 (V54-A07, A08). On the real canvas, by script, the two keys drew two grey rectangles in the copied red and one undo turned both back. V54-A01 to A08 are met. NOT RUN: whether another program on a real desktop takes these chords first.
