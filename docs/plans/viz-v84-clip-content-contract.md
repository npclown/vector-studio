# V-84: a "Clip content" switch for frames

Status: done, 2026-12-24 (#651). Full tier: it changes the document format, a public command and what the user sees. Picked under the user's request of 2026-12-24 to go on with recommended work; the questions of section 7 take their recommended option (추천안 자동 채택 2026-12-24).

## 1. Goal and scope

A frame always cuts its content off at its edges ([M1 section 5](mvp-m1-document-v2-contract.md#5-projection)). So a badge that hangs over a card's corner, which V-78's absolute children make easy to place, is cut. As in Figma, a frame gets a switch "Clip content". It is on by default, and with it on everything stays as it is today.

In scope: the document field, drawing, hit testing, drawing into and dropping onto frames, exports, components and their instances, the panel. No renderer change: a container without a clip exists already (a group).

Out of scope: rounded frame corners, a switch on component sets or on one instance, shortcuts.

## 2. Document

- **V84-S1.** A v8 `frame` or `symbol` may carry `clipContent?: false`, written after `layoutLimits`. An input `true` is accepted and dropped, any other value is `document.invalid-field` at `/clipContent`, and on any other node type the key is unknown, as before. Absent means that the frame clips. No migration, and documents without the key serialize byte for byte as before. Clipboard data that says a schema below 8 and carries the key is refused, as V-78's fields are.
- **V84-S2.** An instance has no field of its own: it clips as its source does. A component set always clips.
- **V84-S3 clip depth.** A frame or symbol counts as one clip level (M1 section 4.3) whether it clips or not. So the switch can never fail for depth, and an old rule keeps its meaning.

"An **open** frame" below is a frame or symbol with `clipContent: false`, or an instance of such a symbol.

## 3. Drawing and exports

- **V84-R1.** An open frame's content container (`frameContentId`) has `clip: null` instead of the rectangle. Nothing else of the projection changes: IDs, order, background and border stay, so a border is still drawn above the content.
- **V84-R2 opacity, blend modes and effects** apply to the frame with all that it draws, so the content outside takes part: a drop shadow and an inner shadow follow the outline of frame and badge together, and a background blur also shows behind the see-through parts of what hangs out. This is what a group does today.
- **V84-R3 visual bounds.** `visualBounds` of an open frame is the union of its own box (border included) and the visual bounds of its visible children, grown by the frame's effects. For an instance the children are those of its expansion, read through the editor's expansion cache, so its scale, flips and overrides (a hidden child too) count; an invalid expansion counts as empty. A clipping frame keeps today's rule, and so does a group, which counts its hidden children. The callers follow:
  - an export of an open frame (PNG, JPEG, PDF, SVG, alone or in a batch) is as large as what it draws;
  - a component made around an open frame, and a component set made of open components, do not cut it.
- Exports draw from the same projection, so each format shows what the canvas shows.

## 4. Editing

- **V84-E1 hit testing.** What an open frame shows outside its box is hit there, in every walk of `visitHits` (selection, the overlap stack, the eyedropper); clips of other ancestors still hold. The frame itself is hit only on its own background and border.
- **V84-E2 the frame's own box** (selection box, handles, snapping, alignment, marquee, auto layout, zoom to fit) stays its frame. Content outside does not enlarge it.
- **V84-E3 owner of a new or dropped node** (V-25 slice 4):
  - A frame takes a node only when the point is inside the frame's own box, open or not; this holds for a frame that is the session scope too. A group scope still takes any point that no ancestor hides.
  - An ancestor frame hides a point outside its box only if it clips. So the search for the innermost frame goes on into an open frame's children also when the point is outside it: front first, as today, and the open frame itself is no answer there. With an open frame as the scope, its children are searched so before the page.
  - An artboard still moves into a frame only when its whole box lies inside that frame's own box, open or not, and no clipping ancestor of that frame hides a corner.
  - **Drag by the outside part.** A dragged node keeps its open parent frame when the press was outside that frame's box, the node's page bounds still meet the frame's, and the innermost owner at the release is the one at the press, or an ancestor of the parent, or the page. So nudging a badge by the part that hangs out leaves it in its card, also across an artboard's edge; dragging it clear of the card, or into another frame, moves it out. The copies of an Alt-drag follow the same rule, only the copies left out of the search. A component that joins a set (V-37) does so first.
  - Otherwise as today: a badge pressed inside the card and dropped with the pointer outside leaves the card.
  - Components and instances are entered no more than today. A set takes a dragged component (V-37) wherever the set shows and is the front-most frame or set under the pointer, so also on the part that hangs out of an open frame, and over a frame behind it (V-90, 2026-12-24). With a session scope, the scope's content is searched before the page, for sets as for frames. A set that is locked, or in a locked group, takes none, as a locked frame does (V31-E4).
- **V84-E4 kept by edits.** The field stays with the frame through copy, duplicate and page copies, `createSymbol` of one frame (the symbol gets it), detaching an instance by command, by deleting its component, or by pasting it where its component is missing (the frame gets the source's), auto layout on or off, and every resize. A symbol made around several nodes clips, as today.

## 5. Command and panel

- **V84-C1.** `clipContent: boolean` is a property of `setNodeProps` and of `setStyle`'s `style`, for frames and symbols: `true` removes the key. `setStyle` changes all listed frames in one undo step, leaves other nodes unchanged, and records no step when no value changes, as for its other keys. A value that is not a boolean is `document.invalid-field` at the node's `/clipContent`; the key on another node type is `editor.invalid-command` at `/props/clipContent`, and at `/style/clipContent` when no listed node takes it. "Copy style" does not carry it: it is a setting of the frame, not its look.
- **V84-C2 panel.** A checkbox "Clip content" shows when the selection has a frame or a component (not a set or an instance), below the size. Frames that differ show the mixed state, and a click then turns it on for all. One click is one command.

## 6. Acceptance criteria

| ID | Criterion | Method |
| --- | --- | --- |
| V84-A01 | S1: round trip, `true` dropped, invalid values with their path, unknown on every other type, below schema 8 refused in the clipboard; a document without the key is byte-identical | Unit |
| V84-A02 | R1: an open frame, symbol and instance project `clip: null`; everything else of the projection equals the clipping frame's, and toggling sends one container update through the renderer's own mirror, for an instance too | Unit |
| V84-A03 | R3: visual bounds and export bounds with a hanging child, nested open and clipping frames, rotation, a hidden child, a shadow; an instance that is scaled, flipped, or hides the child by an override; `createSymbol` around an open frame and a set of open components | Unit |
| V84-A04 | E1: hits outside an open frame, not outside a clipping one, through a clipping ancestor, a mask group and an instance; the eyedropper | Unit |
| V84-A05 | E3, each line: drawing and dropping at points inside, outside and in a frame that hangs out of an open frame; an open frame and a group in one as the scope; an artboard half over an open frame; the outside part nudged, nudged across an artboard's edge both ways, dragged clear, and dragged into another frame; an Alt-drag; a clipping parent keeps today's rule | Unit |
| V84-A06 | E2, E4, S3, C1: the frame's box, every edit of E4 with all three ways to detach, depth 32 with open frames, one undo step, no step without a change, refusals | Unit |
| V84-A07 | C2: when the checkbox shows, mixed, one command per click, V-62's name test | Unit (ui) |
| V84-A08 | The canvas, PNG, JPEG, PDF and SVG show the content outside an open frame and cut it for a clipping one, compared by pixels at the badge; also with a drop shadow and opacity 0.5, and with a background blur; a batch entry is as large as frame and badge | Browser, `test:v84-clip-content` |
| V84-A09 | In the studio: place a badge over a card's corner, turn the switch off, see, click and nudge the part outside, undo | Headed `test:v84-clip-content`, Chrome and Edge |

All existing unit tests pass unchanged, but for the style table of `m4-u4-next-host.test.ts`, whose type asks for one entry per `setStyle` key.

## 7. Questions (recommended option first)

- **V84-Q1 default of new frames.** (a) Clips, as today and as Figma's frame tool. (b) Open.
- **V84-Q2 size of an export.** (a) As large as what is drawn, as Figma. (b) The frame's box, which would cut the badge.
- **V84-Q3 a badge dropped with the pointer outside its card.** (a) Leaves the card when it was pressed inside, as today; pressed on the part outside, it stays while it touches the card. (b) Always stays in an open frame.
- **V84-Q4 one instance.** (a) Follows its component. (b) An override per instance; backlog.

## 8. Risks

- An open frame's instance is expanded for hit tests anywhere on the page, not only inside its box. The expansion is cached, so the cost is the walk through its nodes.
- Content far outside an open frame makes its opacity, blend or effect layer larger, as with a group.
- A component set always clips, so on the canvas a variant's hanging part can be cut there while its instances show it whole.
- Text that runs over its own box is drawn past an open frame's edge but not counted in the size of an export, as in a group today.
- Zoom to fit uses the frames' boxes, so a page's outermost hanging content can lie outside the view.

## 9. Units and record

One pull request: this contract, `requirements.md` (section on frames), `host-api.md` (`setNodeProps`, `setStyle`, `instanceLayerAt`), a pointer in V-25's frame rules, the track row, code and tests.

- 2026-12-24 r1 (`reviewer`): NOT READY, 2 blocking (a badge dragged by its outside part left its card; the rule for hidden points broke artboard nesting and open scopes) and 5 others. r2 takes all of them.
- r2 (`reviewer`): READY WITH FOLLOW-UPS, applied: the outside drag holds for open parents only and across an artboard's edge, and artboards keep today's check of clipping ancestors. The questions of section 7 take option (a), 추천안 자동 채택 2026-12-24.
- Implementation, 2026-12-24. Unit tests: `tests/unit/v84-clip-content.test.ts` (A01 to A04, A06), `v84-clip-adoption.test.ts` (A05), `v84-clip-panel.test.ts` (A07). A08 and A09: `tests/v84-clip-content/`, passed headless in the cloud container (software WebGPU). The open frame's PNG equals that of a group of the same background and badge in every pixel, also with a shadow at opacity 0.5 and with a background blur; the SVG is within 3/255 away from edges. The PDF, drawn at 72 dpi with `pdftoppm`, is within 1/255 of the PNG in every pixel; the suite itself checks the PDF's page size, and in its content that the badge is filled and whether a clip is set.
- Review of the implementation (`reviewer`), 2026-12-24: READY WITH FOLLOW-UPS, applied: the studio's automatic text, caret and pen colour (V-25 slice 7) also reads layers outside an open frame, the mask group case of A04, and exports of the clipping frame in A08.
- A08 and A09, 2026-12-24: headed Chrome and Edge on the main PC at d5b401ea, 5/5 each, with eight neighbouring suites ([record](../evidence/v84/record.md)).
- V-90 (2026-12-24): E3's last line amended; a set takes a dragged component on its part outside an open frame too. Unit tests send the pointer events of the drop. Headed on the main PC at `66ab35b3`: `test:v84-clip-content` 5 of 5, `test:v37-next-host` 1 of 1 and `test:m7-next-host` 2 of 2, in Chrome and in Edge each. These suites do not make this drop, and it has not been made with a real mouse yet.
