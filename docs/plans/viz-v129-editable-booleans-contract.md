# V-129 contract: editable (non-destructive) boolean shapes

Status: DRAFT 2026-12-26 (KST), waiting for the independent contract review; Full tier (document format, a new node type, product behaviour, a rule of the E41 contract reversed). Planning only: this file is the contract, and each unit of section 12 is implemented in its own thread from it. Visualization-track item [V-129](d9-visualization-track.md#status-index), picked by the coordinator from the gap audit of 2026-12-24 ("non-destructive booleans") under the user's standing instruction of 2026-12-25 to keep going with the next step. Questions V129-Q1 to Q13 (section 13) are adopted as recommended under the user's instruction of 2026-12-24 (추천안 자동 채택, recommended option auto-adopted, 2026-12-26).

Owners: this file owns the `boolean` node, its derived result, criteria V129-A01 to A17 and the units. The [E41 contract](d9-e41-boolean-effects-contract.md) keeps the operations (section 2.2), the engine (section 2.4) and the rules of a flattened result (E41-B1, B2). The [M1](mvp-m1-document-v2-contract.md), [M7](mvp-m7-symbols-contract.md), V-26 ([M1 section 4.4](mvp-m1-document-v2-contract.md#44-resize-rules)), [V-93](viz-v93-select-inner-contract.md), [V-121](viz-v121-newer-documents-contract.md), [V-122](viz-v122-nested-instances-component-properties-contract.md), [V-124](viz-v124-instance-auto-layout-contract.md) and [V-125](viz-v125-layout-components-contract.md) contracts stay in force except as section 2.2 lists.

Terms. A **boolean** is a node of type `boolean`. Its **sources** are its children. A source **contributes** when it is visible and has an outline (R1). The **result** is the region R1 derives; its **state** is `ok`, `empty` or `unavailable`. The **equal path** of a boolean with an `ok` result is a `path` node with the boolean's frame, rotation and every field a path and a boolean share, whose outline in that frame's space is the result with fill rule `nonzero`. "Scope", "gesture update", "placement base" and "refit" are M1's and M2's; "expansion", "copy" and "plain result" are M7's and V-124's.

## 1. What a person sees

1. **A boolean keeps its shapes.** Union, subtract, intersect and exclude (the toolbar buttons, the menus, Ctrl+Alt+U, S, I, X) no longer replace the selected shapes with one path. They put them, as they are, inside a new layer that draws their combination with one fill, stroke and effect list.
2. **The shapes stay editable.** Inside the layer each shape can be selected (double-click, Ctrl+click, the layer list), moved, resized, rotated, hidden, reshaped (corner radius, path points), reordered, deleted or joined by another shape, and the combination follows, while a shape is dragged too.
3. **The operation can change, and the layer can be given up.** The property panel and the menu switch the operation. **Flatten** (Ctrl+E) turns the layer into the single path that booleans gave before; **Ungroup** (Ctrl+Shift+G) releases the shapes with their own colours.
4. It works inside frames, auto-layout frames, components and their instances, and in every export format.

Out of scope (section 13 lists them as disclosures and backlog): text, lines, groups, frames and instances as sources; an operation overridden per instance; a boolean as a mask source; corner radius on the result; converting the paths that earlier booleans left back into editable ones.

## 2. Starting point and changes to earlier rules

### 2.1 Starting point (main at 39de6ca2)

- **`booleanNodes` is destructive** (`boolean-command.ts`, E41-Q1 (a)): it builds each input's outline (`inputOutline`: rectangle with clamped radii, ellipse, path, `custom` with a path projection), runs `booleanOp` in the shared parent's space, and replaces the inputs with one `path` that takes the bottom input's style (E41-B2, `remapPaint`). It refuses an empty result, a failed one and one over the size bound (E41-B4, B5).
- **The engine** (`editor-core/src/boolean/`) is synchronous TypeScript over plain data, takes any number of shapes, fails closed (`failed`, `too-large`) and reports `empty`. Its bounds are 4,096 input segments and 16,384 intersections. E41's corpus found no wrong result and a few closed failures, all on near-coincident self-crossing curves or a copy turned by less than 1e-6 rad.
- **Containers that refit** are `group` and `maskGroup` (`isGroup`, `tree.ts`): their frame is fitted to their children's frames at a commit, not on a gesture update (`Draft.refit`), and their children live in their space. Both readers refuse one without children.
- **The projector** walks a page and each expansion with the same shape: a container projects its children, any other node goes through `projectLeaf`; a leaf's memo entry holds while its node object is the same (`reusedFrom`). **Export** (`export.ts`) writes SVG, PDF and images from the scene snapshots, not from document nodes. **Hit testing** (`hit-test.ts`) and the **content box** (`content-box.ts`, V-26) read document nodes and expansion copies.
- **Format.** `FORMAT_REVISION` is 6; a new node type needs the next revision (V121-F4).

### 2.2 Changes to earlier rules

- E41-Q1 (a) (destructive boolean), E41 section 1 ("the result is one new path node that replaces the inputs") and its backlog entry "non-destructive boolean groups": reversed by E1. E41 section 2.1 (inputs): also a `boolean`. E41-B1 and B2 now describe the path that `flattenNodes` writes (E3); E41-B3 (transaction, selection) holds for E1 and E3; E41-B4 and B5 (refusals for an empty, failed or oversized result) hold for `flattenNodes` only, since `booleanNodes` no longer runs the engine. E41 section 6 (buttons, menu, keys): they run E1, and L4 adds to them.
- The [ARCHITECTURE.md](../../ARCHITECTURE.md) pointer of 2026-11-09 ("an edit-time document operation, not a render-path geometry request"): the engine also runs when a document is projected, hit or measured, still inside `editor-core`, synchronous and outside the geometry port. Unit U2 amends the pointer in the same PR; no dependency and no port changes.
- M1 section 4.2 (the containers that refit), M1's scope rules and V-93 (inner selection): a `boolean` is a container of that kind (S2, L1). V-26 (content box of a path and of a group): B2. V-37 section 2.1 (no path directly in a set): nor a boolean. P4 (a mask source is a `path`): unchanged, so a boolean is refused there.
- M7 section 4.1 (caps), M7-X1 (the map), V124-L2 and L3 (participants): a boolean counts and maps as a group does, and its sources are never participants (I1).
- V-75 (`outlineStroke`, `simplifyPath`) and M3 (path edit mode): unchanged; they do not take a boolean (E6).
- V121-F4: revision 7 (S4). `docs/requirements.md` (lines on boolean operations and on the deferral) and `docs/host-api.md`: each unit adds the sentences it makes true.

## 3. Model and format

- **V129-S1 the node.** A `boolean` has every field of a `path` node except `path` (so `fills`, `stroke`, `moreStrokes` with a path's stroke fields, the leaf blend mode, `effects`, lock, property references, bindings, sizing, constraints), plus `op`, one of `union`, `subtract`, `intersect`, `exclude`, and `children`, a non-empty list of node IDs. A child is a `rectangle`, `ellipse`, `path`, `custom` or `boolean`; any other type is invalid (`document.invalid-parent` at the child's `parent`). A boolean may sit wherever a `path` may, except as the first child of a `maskGroup`.
- **V129-S2 its frame.** The frame is fitted to the frames of all its children, visible or not, and the children live in its space, exactly as a `group`'s (M1 section 4.2). Nothing in the model depends on the result.
- **V129-S3 the sources keep their own fields.** A source stores its fills, strokes, opacity, effects and blend mode as any node does. Inside a boolean they are not drawn (D1); a release gives them back (E4).
- **V129-S4 format revision (V121-F4).** The reader and writer accept the type in unit U2, which raises `FORMAT_REVISION` to 7 with the entry "V-129 boolean node", `uses` true when any node has type `boolean`, and F4's three tests. If another item takes 7 first, this takes the next free number. `schemaVersion` stays 8; a document without a boolean carries no new marker and no new key. A clipboard fragment carries a boolean as it carries a group; an earlier build refuses such a fragment and loses nothing.

## 4. The result

- **V129-R1 definition.** The inputs of a boolean are its contributing sources in child order, bottom first. A source's outline is E41 section 2.1's (its fill area under its own fill rule, strokes ignored, open subpaths closed), in its own space, mapped by its frame and rotation into the boolean's space. A source that is a boolean contributes its own result, fill rule `nonzero`, mapped the same way; it contributes nothing when that result is `empty`. A hidden source, and a `custom` source without a path projection, contribute nothing. The result is `booleanOp(op, inputs)` by E41 section 2.2 with `A₀` the first input: `ok` with the engine's contours, `empty` when the engine says so or there is no input, `unavailable` when the engine answers `failed` or `too-large`, or when a contributing nested boolean is `unavailable`. With one input the result is the engine's union of it.
- **V129-R2 derived, never stored.** The result is a function of `op` and of the ordered inputs' type, geometry fields, frame and rotation, and of nothing else: not the boolean's own frame or style, not the page, zoom or renderer. No document field holds it. One function computes it for a page node and for an expansion copy.
- **V129-R3 validity never reads it.** Loading, every command's checks, the caps and an instance's validity are decided without the engine. No command is refused because a result is `empty` or `unavailable`, except `flattenNodes` (E3).
- **V129-R4 one computation per state.** A cache keyed by `op` and the identity of the input node objects (through nested booleans) serves the projector, hit testing, bounds, the selection outline and `flattenNodes`; a result is computed once while those objects stay the same, so moving or restyling the boolean itself, or editing anything outside it, computes nothing. The cache counts engine runs and reuses (section 9).
- **V129-R5 the query.** `editor.booleanState(id)` answers `ok`, `empty`, `failed` or `too-large` for a boolean on the current page, for the studio's signs (F2).

## 5. Drawing, hits and bounds

- **V129-D1 drawing.** A boolean with an `ok` result projects exactly the snapshots of its equal path, under its own scene ID; its sources project nothing, on a page and in an expansion. With an `empty` or `unavailable` result it projects nothing. A leaf memo entry for a boolean holds only while R4's key holds. On a gesture update the frame is not refitted (S2), so the result can pass the frame until the commit; a gradient or image fill keeps the box of the frame it has.
- **V129-D2 hits.** Outside its scope a boolean is hit as its equal path is (fill region when it has a visible fill, the stroke band), and the hit names the boolean; with no `ok` result it is not hit on the canvas. Where a hit looks inside it (its scope is open, or the deep pick of V-93), each visible source is hit by its own outline as if filled, topmost first, whether or not that area is part of the result, so a subtracted shape can be picked. A double-click on a boolean opens its scope and selects the topmost source whose outline holds the point, or none.
- **V129-B1 frame readers.** Everything that reads a frame reads S2's: auto layout, constraints, the paint box of gradients and images, the size fields of the panel.
- **V129-B2 content readers.** Everything that reads a path's content box (V-26: selection box, snapping, alignment, distances, marquee) and its visual bounds reads the equal path's; with no `ok` result it reads the frame. The outline drawn for a selected or hovered boolean is its result's; a selected source shows its own.
- **V129-X1 export.** PNG, JPEG, PDF and SVG, and "Copy as", write what the scene holds, so a boolean is one path with its result. A boolean without an `ok` result writes nothing and is listed where the writer lists omissions.

## 6. Editing

- **V129-E1 create.** `booleanNodes { ids, op }` keeps E41 section 2.1's qualification (now with `boolean` inputs), E41-Q3 (one parent) and the mask-source refusal, and no longer calls the engine. In one undo step it wraps the inputs, in their order and with every field unchanged, in a new `boolean` placed as `groupNodes` places a `group` (the topmost input's slot, the fitted frame, rotation 0). The boolean is named after its operation ("Union", "Subtract", "Intersect", "Exclude") and takes fills, strokes, opacity, effects, blend mode and constraints from the bottom input (E41-B2, paints re-mapped by `remapPaint` to its frame). The selection becomes the boolean.
- **V129-E2 change the operation.** `setNodeProps` takes `op` for a boolean (a no-op when equal). A boolean's other props are a path's.
- **V129-E3 flatten.** `flattenNodes { ids }`, every ID a boolean, else `editor.boolean-unsupported`. Each becomes, in one undo step, a `path` with the boolean's ID, name, slot and shared fields, its geometry by E41-B1 from the result, its paints re-mapped as E41-B2 does so that they cover the same page pixels; its sources are removed. If any result is `empty`, `failed` or over the size bound, the command changes nothing and answers `editor.boolean-empty`, `editor.boolean-failed` or `editor.boolean-too-large`. `booleanNodes` followed by `flattenNodes` gives the node E41 gave, except its ID and name. Key action `flatten`, default chord `Mod+E`.
- **V129-E4 release.** `ungroup` on a boolean does what it does on a group: the sources take its slot in its parent with their own fields and the same page geometry, and the boolean and its style are gone.
- **V129-E5 membership.** A command that would make a node of another type a child of a boolean (a move with an explicit parent, a layer-list drop, a paste into its scope, `groupNodes` or `createSymbol` inside it) fails with `editor.invalid-parent` and changes nothing; `booleanNodes` on sources inside a boolean nests. No tool or drop picks a boolean as the parent by the pointer: for drawing and dropping it is a leaf. Removing its last child removes the boolean, as for a group.
- **V129-E6 everything else.** A source is edited by every command as a child of a group is (move, resize, rotate, flip, radii, path edit mode, style, hide, lock, rename, reorder, duplicate, delete), and the boolean refits at the commit. The boolean itself is transformed as a group is (its sources are mapped; the scale tool also scales its own strokes and effects as a path's) and styled as a path is (fills, strokes and their position, dashes, effects, blend, styles, variables, copy and paste style, eyedropper). `outlineStroke`, `simplifyPath` and path edit mode do not take a boolean; flatten first.
- **V129-E7 auto layout.** A boolean is a participant as a group is; its sources never are. Its size in a row is S2's frame, not the result's box (disclosed).

## 7. Components and instances

- **V129-I1 expansion.** An expansion copies a boolean and its sources as it copies a group and its children: the map of M7-X1, the caps of M7 section 4.1 (the boolean and each source count), V-124's step and V-125's layout (the boolean a participant, its sources not). The copy's result is R1 over the copies, so it follows a source that an override or a `visible` property hides or shows, and the geometry the map gives each source.
- **V129-I2 overrides.** A boolean takes the override fields a `path` takes. `op` is not overridable. An override of a source's style is stored and not drawn.
- **V129-I3 sharing and validity.** An instance whose expansion returns its source's own node objects shares the source's result (R4). An instance's validity is the plain result's as before; the engine is never consulted (R3).
- **V129-I4 detach, variants, clipboard.** A detached, pasted or duplicated boolean is a boolean with its sources, by the rules for a group and its children.

## 8. Old documents, older builds and failure

- **V129-O1 earlier documents keep their bytes and their look.** No document written before U2 holds a `boolean`, and every rule here applies only to that type. The paths that earlier booleans left stay paths.
- **V129-O2 older builds.** A build from V-121 on and before U2 answers "saved by a newer version" for a document with a boolean and keeps it. A build before V-121 calls it damaged and offers Discard (unchanged by this item, disclosed). The editor on the PC is not rolled back below U2 while documents use booleans.
- **V129-O3 between units.** After U1 nothing changes for a document. After U2 the type is valid, drawn and edited by every existing command, and no command or control creates one. After U3 the buttons create it.
- **V129-O4 a host that calls `booleanNodes`** gets a boolean where it got a path; `flattenNodes` on the result gives the earlier outcome. `docs/host-api.md` says so in U3.
- **V129-F1 a result that cannot be computed.** A boolean whose result is `unavailable` draws nothing (D1), keeps its frame, its place in the layer list and its sources, which stay selectable (D2) and editable, so that moving a source out of the failing position brings the result back. The same holds for `empty`, which is no fault. Nothing is refused (R3) and nothing stale is shown: the picture is a function of the document.
- **V129-F2 signs.** The layer row of a boolean that is not `ok` carries a mark with a title, and the panel a sentence, each naming the case: "The shapes leave nothing to draw" (`empty`), "These shapes cannot be combined as they are; move or reshape one" (`failed`), "Too many curves to combine" (`too-large`).
- **V129-F3 engine changes.** Documents hold no result, so a later engine change alters the picture of an existing document exactly where the earlier result was `unavailable` or wrong. A change that alters any other result of E41's corpus is a behaviour change and needs its own contract.

## 9. Cost

- **V129-C1 live below a bound, held above it.** On a gesture update a boolean with at most `BOOLEAN_LIVE_SEGMENTS = 128` input segments (lines and cubics of the inputs' outlines, nested ones included, of the outermost boolean) is computed from the update's state. Above the bound, while a gesture changes one of its contributing descendants, it keeps the result of the gesture's placement base for drawing, hits and bounds; the dragged sources show their selection outlines at the pointer. The commit and a cancel compute it by R1. Commands outside a gesture always compute (unit U4; U2 and U3 are live at every size).
- **V129-C2 counters (deterministic).** Engine runs and reuses per cache. A command that changes no contributing descendant of a boolean runs the engine 0 times. One state of a boolean is computed once for the projector, hits and bounds together. A page with instances that share their source's objects runs once per boolean of the source.
- **V129-C3 timings**, median of 5 after one warm-up as E41-A04, in the CI container, behind a `V129_COST=1` switch: (T1) the result of two overlapping ellipses, at most 2 ms; (T2) of ten overlapping turned ellipses (40 segments), at most 8 ms; (T3) of 16 overlapping rounded rectangles (128 segments), at most 16 ms; (T4) of 50 overlapping rounded rectangles (400 segments), at most 100 ms; (T5) the first projection of a page with 1,000 instances, each resized to its own size, of a component holding a two-ellipse boolean, at most 2,000 ms above the same page with the boolean replaced by its equal path. The bounds are about three times this draft's measurements of the engine alone (section 14: 0.6, 2.7 and 36 ms for T1, T2 and T4); T3 and T5 are estimates. A unit whose first measurement misses a bound stops and reports before it changes a rule or a bound.

## 10. Studio (`ui`, next-host)

- **V129-L1 layer list.** A boolean row shows an icon for its operation and opens like a group to its sources, which are ordinary rows (eye, lock, rename, drag to reorder, search). A drop of an ineligible layer into it is refused as E5 says, and the row shows no drop target for it.
- **V129-L2 canvas.** A click selects the boolean; double-click, Ctrl+click, Tab, Shift+Enter and Escape act as on a group (V-93) with D2's hits.
- **V129-L3 panel.** A selected boolean shows an "Operation" select with the four operations, the Fill, Stroke and Effects sections of a path, and a "Flatten" button; no corner radius and no path fields. New fields are named by V-62's rule.
- **V129-L4 buttons, menus, keys.** The four toolbar buttons, the menu items and the chords run E1 on two or more qualifying layers, and E2 when the selection is exactly one boolean. The canvas and layer menus gain "Flatten" (shown for booleans) by V-117's rules; the command search and the shortcut list gain it by V-98's and V-94's. If a browser keeps Ctrl+E from the page in the headed run, `flatten` ships without a default chord.

## 11. Fixtures, oracle and acceptance criteria

Fixtures live under `tests/fixtures/v129/`: two overlapping shapes under each operation; a rounded rectangle, an ellipse and a turned path; a hidden bottom source; a single source; a boolean inside a boolean; a boolean inside an auto-layout frame; a component holding a boolean with a source that a `visible` property hides, with instances at the source's size and resized; E41's fail-closed fixture "seed 11 case 621" as sources; inputs over the size bound.

**Oracles.** (1) *Region*: on a 256 × 256 grid, a point is in the result exactly when E41 section 2.2 says so of the sources' own fills, each tested by the test's own point-in-fill, as E41-A02's oracle does. (2) *Equal path*: everything a boolean projects, hits and measures equals what its equal path does, the path built by the test from the result. (3) *Fresh state*: after any command sequence, the result, the snapshots and the bounds equal those of a new editor on the same document.

| ID | Criterion | Check | Unit |
| --- | --- | --- | --- |
| V129-A01 | R1's cases: each operation, hidden and single sources, no input, nesting, an unavailable nested result, the size bound; oracle (1) over 2,000 random source sets | Unit | U1 |
| V129-A02 | R4 and C2: the counters for a moved boolean, a restyled one, an edit elsewhere, a moved source | Unit | U1, U2 |
| V129-A03 | T1 to T4 within their bounds, with a record under `docs/evidence/v129/` | Timing | U1 |
| V129-A04 | S1 to S4: the reader accepts and refuses per S1, the writer round-trips, revision 7 with F4's three tests, every earlier fixture keeps its bytes and gets no marker | Unit | U2 |
| V129-A05 | D1: oracle (2) for the snapshots, on a page and in an expansion; a boolean that is not `ok` projects nothing | Unit | U2 |
| V129-A06 | D2, B1, B2: hits, the in-scope source hits, content box, visual bounds and marquee by oracle (2); the frame is S2's | Unit | U2 |
| V129-A07 | E4 to E7 and I4: refit, resize, rotate, flip, release (each source's page geometry and fields as before a create), last child, membership refusals, clipboard, duplicate, detach; oracle (3) over 2,000 random commands | Unit | U2 |
| V129-A08 | I1 to I3: a hidden source in an instance, a resized instance, shared results, validity with an engine stub that always fails | Unit | U2 |
| V129-A09 | R3 and F1: with the fail-closed fixture and with the stub, the document loads, every command of A07 passes, nothing is drawn, `booleanState` names the case | Unit | U2 |
| V129-A10 | X1: SVG and PDF of a page with a boolean hold one path equal to the equal path's; T5 | Unit, timing | U2 |
| V129-A11 | E1 to E3: create, undo, selection, style from the bottom input, `op` change, flatten and its three refusals; create then flatten equals E41's result node on E41's fixtures except ID and name | Unit | U3 |
| V129-A12 | L1 to L4 and F2 in the studio, headed Chrome and Edge on the main PC: create a union of two shapes, drag a source and probe a pixel that changes during the drag, change the operation, pick a subtracted source, hide one, flatten, release, undo, reload; the mark and the sentence for an empty result. A screenshot is attached | Headed | U3 |
| V129-A13 | C1: above the bound the engine runs 0 times during a gesture and once at its commit; at or below it once per update; cancel restores | Unit, counters | U4 |
| V129-A14 | Headed: a boolean inside a component, an instance with a source hidden by a property, an SVG export with one path, path edit of a source | Headed | U4 |
| V129-A15 | Earlier headed suites pass unchanged in each unit that touches the editor: E41 (adapted to E1 in U3), M8, V-93, V-96, V-122, V-124, V-125 | Headed | U2 to U4 |
| V129-A16 | Documents saved by main before U2 open with the same bytes and picture; a document with a boolean opens in that main as "saved by a newer version" and is kept | Headed, main PC | U2 |
| V129-A17 | `docs/requirements.md`, `docs/host-api.md`, the ARCHITECTURE pointer and the track row say what is true after each unit | Review | each |

## 12. Units

Each unit is one PR that merges on its own, in this order, each in a new thread; a unit starts after the one before is merged.

| Unit | Content | Format | A person sees |
| --- | --- | --- | --- |
| U1 | The result as a pure module in `editor-core` (R1, R2, R4 on plain node data), its cache and counters, oracle (1), fixtures, T1 to T4. No model change | none | nothing |
| U2 | The node: model and revision 7 (S1 to S4), the container rules (S2, E4 to E7), projection on a page and in expansions (D1, I1 to I4), hits and bounds (D2, B1, B2), export (X1), `booleanState` (R5), the ARCHITECTURE pointer, T5 | revision 7 | nothing; documents with the node open and draw |
| U3 | The commands (E1 to E3), the layer list, panel, buttons, menus and key (L1 to L4), the signs (F2), requirements and host API sentences. **The first unit a person sees** | none | editable booleans |
| U4 | The held result above the live bound (C1), path edit of a source and the remaining headed cases, the track row Done | none | smooth drags on heavy booleans |

## 13. Questions (adopted as recommended, 2026-12-26, 추천안 자동 채택) and disclosures

Each question lists the recommended and adopted option first.

- **V129-Q1 where the result lives.** (a) Derived from the sources whenever it is read, cached in memory. (b) Stored on the node and kept by the edit draft: an instance with a hidden source or another size needs its own result anyway, loading would trust a stored copy that can be stale, and documents grow.
- **V129-Q2 the node.** (a) A new type `boolean` that is a group for structure and a path for style. (b) A flag and fill fields on `group`: every reader of a group would have to ask whether it draws its children.
- **V129-Q3 its frame.** (a) Fitted to the sources' frames, as a group; the content box comes from the result. (b) Fitted to the result: the model would depend on the engine, and a failed result would leave no frame.
- **V129-Q4 which layers can be sources.** (a) E41's inputs and booleans. (b) Also text, lines, groups, frames and instances: each needs an outline rule (glyphs, stroke outlines, nested content) of its own.
- **V129-Q5 what the buttons do.** (a) Create the editable layer, with Flatten for the single path (Figma). (b) Keep the destructive result and add a second set of commands: two meanings for one word.
- **V129-Q6 a source's own style.** (a) Kept and not drawn, so a release restores the shapes. (b) Cleared at creation.
- **V129-Q7 a result the engine cannot compute.** (a) Draw nothing, show a sign, refuse nothing. (b) Refuse the edit that causes it: a drag would stop at an invisible wall, and loading would need the engine. (c) Draw the sources stacked: a wrong picture that also exports.
- **V129-Q8 an empty result at creation.** (a) Accepted with the sign, since a later edit can empty it anyway. (b) Refused as E41-B4.
- **V129-Q9 cost while a source is dragged.** (a) Live up to 128 input segments, the gesture's first result held above. (b) Always live: a boolean of 400 segments costs about 36 ms per pointer move. (c) Always held: the common two-shape case would lose its live picture for nothing.
- **V129-Q10 instances.** (a) The result is computed from the expansion's copies; `op` cannot be overridden. (b) The component's result mapped into the instance: wrong where a source is hidden per instance, and where radii do not scale with the box.
- **V129-Q11 flatten's ID.** (a) The path keeps the boolean's ID, so overrides and property references that name it still apply. (b) A new ID.
- **V129-Q12 format.** (a) One revision, in the unit that draws the node. (b) A revision for the reader before anything draws it: a document could open and show nothing.
- **V129-Q13 another approach.** None was found clearly better than the one asked for. The first version is smaller than Figma's in the ways the disclosures list, chosen so that no outline rule beyond E41's is new.

Disclosures and backlog:

- Sources are rectangles, ellipses, paths, stars and booleans only (Q4). A boolean cannot be a mask source, has no corner radius, and takes no outline-stroke, simplify or path edit until flattened. An instance cannot change `op`.
- A boolean's size in auto layout, constraints and gradient fills is the box of all its sources, hidden and subtracted ones included, not the box of what shows (Q3, B1). Figma uses the result's box.
- A source's fill and stroke fields stay editable in the panel and change nothing on the canvas until a release (S3).
- A result can be unavailable for near-coincident self-crossing curves and for a copy turned by less than 1e-6 rad (E41's record); the boolean then draws nothing until a source moves (F1). During a drag this can show as one missing frame.
- Above the live bound the picture does not follow a drag until release (C1, from U4); before U4 a heavy boolean drags slowly.
- A page with many resized instances of a component that holds a boolean pays one engine run per instance when first drawn (T5).
- The paths that E41's booleans left cannot be turned back. Builds before V-121 offer Discard for a document with a boolean (O2).
- Backlog: text, lines and groups as sources; `op` and source geometry in overrides; a boolean as a mask source; a frame that follows the result; corner radius on the result.

## 14. Record

- Contract drafted 2026-12-26 (KST) in the cloud at main `39de6ca2`; no product code. Read for it: the E41 contract (sections 1, 2) and its U2 evidence, `boolean-command.ts`, the engine's entry (`booleanOp`, `run`), `format-revision.ts`, `tree.ts` (`isContainer`, `isGroup`), `Draft.refit` (its head), `content-box.ts` (`innerBox`), the projector's page and expansion walks with `projectLeaf` and the leaf memo, the head of `hit-test.ts`, the group rules of `parse.ts`, the `PROPS` table of `edits.ts`, the keymap, and the V-125 contract for form. Not read in depth: `groupNodes` and `ungroup`, the selection outline, the gesture path of the projector (C1), the layer list and panel code, the scale command, the clipboard, `mapCopies`; the unit that touches each confirms its rule there first and reports a mismatch before it codes around it.
- Measured for section 9 (cloud container, Node 22.24.0, vitest 4.1.12, a throwaway test that is not committed; `booleanOp` alone on outlines from `rectangleOutline`, `ellipseOutline` and `outlineContours`, median of 60 runs, or 20 for the two largest, each with one input moved a little as a drag would): two ellipses 0.6 ms; a rounded rectangle, an ellipse and a turned rectangle 0.8 ms; ten turned ellipses (40 segments) 2.7 ms; 50 rounded rectangles (400 segments) 36 ms, 54 ms at worst; a 200-segment ring with five ellipses 3.1 ms. No run failed, also not for a copy slid from 1e-9 to 13 units off an ellipse in 400 steps, or a rounded rectangle slid along a copy with shared edges.
