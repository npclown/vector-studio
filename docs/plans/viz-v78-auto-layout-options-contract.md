# V-78 contract: wrapping, absolute children and size limits in auto layout

Status: ADOPTED 2026-12-24 (r3), Full tier (optional document fields, a command, product behavior). Visualization-track item [V-78](d9-visualization-track.md#status-index). It takes three entries from the backlog of the [V-34 contract](viz-v34-auto-layout-contract.md#10-units) ("V-34" below) and lifts their deferral in [requirements](../requirements.md#containers). The user asked on 2026-12-24 to keep starting new work and to go with the recommended options ("추천사항으로 진행하고 … 새로운 일을 계속 진행해"); the item was picked under that request. The questions in section 9 take the recommended option (추천안 자동 채택).

Amended 2026-12-28 by [V-147](viz-v147-variables-sizes-text-contract.md), unit U1: no constraint changes a size that a variable gives: `startEnd` and `scale` act as `start` for such an absolute child (P2).

Amended 2026-12-30 by [V-169](viz-v169-layout-baseline-strokes-stacking-contract.md), unit U1: the layout takes three more settings (V78-S1), which `setLayout` patches (V78-E7); W1 to W5 read the padding with the room of the strokes, and W3 and W5 place the lines of a baseline row by V169-B4.

It adds to V-34's rules and changes none of them for a document without the new fields. It changes no scene contract, renderer, port or threshold: a document keeps storing resolved child frames. "F" is an auto-layout frame, and "participant", "box", "main" and "cross" are V-34's (section 3.1).

## 1. What a user can do

- **Wrap.** A horizontal auto-layout frame can wrap: children that do not fit the width go on to the next line. The space between lines has its own value.
- **Absolute position.** A child of an auto-layout frame can leave the flow, such as a badge on a card's corner. It stays where it is put, takes no space, can be dragged and aligned freely, and follows its constraints when the frame changes size.
- **Size limits.** An auto-layout frame, and any layer it places, can have a minimum and a maximum width and height. Hug and Fill stay inside them, and so does resizing by hand. A filling child with a minimum width wraps to a new line when the frame gets too narrow, which gives a responsive grid.

## 2. Document (`model`, schema v8)

All fields are optional additions under the [v8 rule](viz-schema-v8.md), read only at v8 as V-34's are. Absent means today's behavior, and no existing document changes bytes.

**V78-S1 wrap.** `AutoLayout` gains, after `counterAlign`:

- `wrap?: true`. An input `false` is accepted and dropped. It takes effect only while `direction` is `horizontal`; under `vertical` it stays stored and does nothing.
- `counterGap?: number`, the space between lines, finite in `[−10000, 10000]`, `−0` read as `0`. Absent means the same as `gap`. It takes effect only with wrap.

**V78-S2 position.** Every node may carry `layoutPosition?: 'absolute'`, written after `layoutSizing`. An input `'auto'` is accepted and dropped. It takes effect only when the parent is an auto-layout frame; elsewhere it stays stored and does nothing, as `fill` does.

**V78-S3 limits.** Every node may carry `layoutLimits?`, written after `layoutPosition`, with any of `minWidth`, `maxWidth`, `minHeight`, `maxHeight` in this order and no other key. A minimum is finite in `[0, 100000]`, `−0` read as `0`, a maximum in `[1, 100000]`. An empty object is accepted and dropped. A minimum above the maximum is valid, and the minimum wins, as in CSS. Limits take effect where L1 says and are inert elsewhere.

**V78-S4 errors.** A wrong value, type or key is `document.invalid-field` at its path. A frame's stored size may disagree with its limits, as V34-S4 allows for any layout; the next edit that lays it out resolves it.

## 3. Layout

### 3.1 Limits

**V78-L1 where they apply.** A node *takes limits* on an axis when it is an auto-layout frame, whatever its parent and rotation, or a participant of one that V-34 would let fill on that axis (section 3.3 and `takesFill`: not a group or mask group, rotation 0 or π, not a path, line or custom node of size 0 on the axis). A text does not take limits on an axis it sizes itself (both for `autoWidth`, the height for `autoHeight`), except on an axis it fills (and the fill is not inert), its basis in W1 included, since V-34 4.2 then ends that automatic sizing; an effective height fill ends it on both axes. An absolute child takes them only when it is itself an auto-layout frame.

**V78-L2 the clamp.** `clamp(s) = max(min, min(max, s))`, with an absent minimum 0 and an absent maximum infinite. `clamp` of an axis without limits, or that does not take them, is the identity.

**V78-L3 in the steps of V-34 3.2.** Before step 1, F's own main and cross sizes are clamped, and each participant is clamped on each axis on which it does not fill, width first, by V-34 3.3's resize (top-left kept, then settle). A fill axis that is inert (V-34 3.2) counts as not filling; with wrap, height fill is never inert (W3). Then:

- step 1 gives a cross-fill child `clamp(max(1, cross − pc))`;
- steps 2 and 4 clamp F's hug size;
- step 3 shares the free space under the limits: all main-fill children start unfrozen; each round gives every unfrozen child an equal share of what is left, which is V-34's free space minus the frozen sizes in child order, and computes its size `clamp(max(1, share))`. With `d = size − share` per child and `D` the sum of the `d` in child order, the children with `d > 0` freeze at their size when `D > 0`, those with `d < 0` when `D < 0`, and all of them when `D = 0`. So each round freezes at least one child (CSS flexible lengths with basis 0). Without limits this is V-34's `max(1, free / k)`, bit for bit.

A hugging F held at a limit is larger or smaller than its content; step 5 aligns the content in it as in a fixed frame, and its fill children stay inert.

### 3.2 Wrap

With wrap in effect, V-34 3.2 is replaced, after L3's clamps, by these steps. `gap` is on the main axis, `lineGap` is `counterGap` or `gap`.

**V78-W1 breaking.** A participant's *basis* is its box width, or `clamp(1)` when it fills the width and F's width is not hug. The *line limit* is `main − pm`, or for an F that hugs its width its clamped maximum minus `pm` (no maximum: no limit, one line). Participants go into lines in order; one starts a new line when the line is not empty and `used + gap + basis > limit + 1e−6`. The tolerance keeps a line whose sizes add up to the width exactly from breaking on a rounding error. A participant wider than the limit gets a line of its own and overflows. An auto-layout participant that hugs its width and fills the height is laid out before the breaking, since W3 lays it out and a loaded document may hold an old width for it (V34-S4).

**V78-W2 widths.** If F hugs its width and has participants, `main = clamp(max(0, pm + widest line))`, a line being its boxes and gaps. Otherwise each line shares its own free space among its width-fill children (L3).

**V78-W3 heights.** They are measured after W2, since a text's height follows its width. A line's height is the largest box height of its participants that do not fill the height, and at least `clamp(1)` of those that do; each height-fill child then gets the clamped line height. In a line where every participant fills the height, each first takes `clamp` of its own height (V-34 3.3's resize) and keeps it, and the line is as high as the tallest; such a child keeps the height it last had, also in a gesture that moves it from line to line (disclosed). This holds also when F hugs its height, because a line's height does not depend on F's.

**V78-W4 F's height.** With `H = Σ line heights + lineGap · (lines − 1)`, an F that hugs its height and has participants gets `clamp(max(0, pc + H))`.

**V78-W5 positions.** Horizontally, V-34 3.4 applies to each line by itself: `spaceBetween` spreads each line, and a line of one child starts at the start. Vertically, the lines together are placed in the frame's inner height by `counterAlign`, and each child in its line's height by `counterAlign` too. A frame whose children fit one line therefore looks as without wrap, except that height-fill children take the line's height instead of the frame's.

**V78-W6 fixed point.** A second pass over the result changes nothing: breaking reads bases and the limit, neither of which the pass changes.

### 3.3 Absolute children

**V78-P1.** An absolute child is not a participant, as a hidden one is not. It keeps its place in `children`, which is its paint order.

**V78-P2 constraints.** When F's size changes, by a command, a parent's layout or its own hug, F's absolute children, hidden ones included, follow their constraints as `applyConstraints` maps them, and the subtree they change settles (V-34 3.3). Participants still skip constraints. The map goes from a *start* to F's final size and never through a size in between, such as a typed width the pass then clamps, or a first of two layouts:

- the start is the child's state and F's size before the edit first resized F; on a gesture update F's size in the start is its size at the beginning of the gesture, also when the update itself places or resizes the child;
- if the edit itself changes the child after that (a mirror, a move), the start is instead, on a gesture update too, the child's state and F's size at that point; the two edits of a mirroring update count as one;
- on a gesture update that does not itself change the child, the child's state in the start is the one at the beginning of the gesture, or, when an earlier update changed the child itself, the one that update left, so updates do not add up. A child that enters F during a gesture starts each update from F's size after the one before. A gesture that resizes F already restores F's content from there. The commit starts from the last update.

The mapping counts as part of the pass: it turns no axis fixed, so an absolute child that hugs keeps hugging.

An edit that sets a child's `layoutPosition`, or puts the child into F, does not map that child, so it stays where it is put although a hugging F shrinks around it. `addAutoLayout` on a frame with a stored absolute child does map it.

**V78-P3 mirroring in expansions.** V67-E4 turns the children of an auto-layout frame over in their slots. An absolute child has no slot and is reflected in the frame's box, as a plain frame's child is.

## 4. Editing

**V78-E1 absolute children move freely.** They are never candidates, never float and never seed F by moving (V-34 4.1, 4.3); their `fill` axes do not turn fixed. A flip turns an absolute child over as a free root (V53-E2). Layers that reach F only through an absolute group are free too, for flips and the align buttons.

**V78-E2a paint order.** In an F with absolute children, a candidate that V-34's rule or E2 would put at the end of `children` goes right after F's last remaining participant instead, or, with none remaining, the candidates take the place of the first of them (replaced 2026-12-26 by [V127-E1 and E2](viz-v127-drop-keeps-hidden-contract.md#2-the-rule): `children` stays as the command left it when the participants keep their sequence, and then only new layers go behind a badge). Several candidates that go there keep their old order. So a child dropped into a row does not cover a badge above it; the first child of a frame without participants stays where the command put it. The children of an auto-layout frame with absolute children that the edit created as part of a copied, pasted or detached subtree are not candidates and keep the copied order (since 2026-12-26 this holds for every auto-layout frame the edit created, with or without absolute children, by [V126-E1](viz-v126-copied-layer-order-contract.md#2-the-rule), and for a detach by V125-D5).

**V78-E2 dropping into lines.** With wrap in effect before and after the edit, a V-34 4.1 candidate goes to a line first. The lines are F's participants in `placementBase` as W1 breaks them, each spanning from its highest box top to its lowest bottom there. The candidate takes the first line whose bottom plus half the distance to the next line's top is below the candidate's centre, or the last line. In it, it goes before the first remaining participant whose centre is right of its own, else right after the line's last remaining one; if none remains, before the first remaining participant of a later line, else to the end. Several candidates are inserted one after another in their old order; an inserted one counts as a remaining participant of its line for those after it. Without wrap or without a participant in `placementBase`, V-34's rule applies. This gives the sequence of the participants; since 2026-12-26 [V127-E1 to E3](viz-v127-drop-keeps-hidden-contract.md#2-the-rule) say where hidden and absolute children go.

**V78-E3 seeds.** A change of a node's `layoutLimits` seeds the node when it is an auto-layout frame, and its parent when that is one. A change of `layoutPosition` seeds the parent. A child that returns to the flow keeps its index in `children`.

**V78-E4 where `layoutPosition` is dropped and carried.** Before the layout pass of an edit, a node the edit gave another parent, and the root of each subtree it created, pasted or duplicated, loses the field unless its parent is an auto-layout frame. Nodes inside a copied subtree keep theirs, so a copy is exact; so do the copies a detach puts into the instance's frame. A stored, inert field takes effect when its node next enters an auto-layout frame. So a badge dragged to another card stays absolute, and one dragged to the page or grouped does not. A container or result that replaces nodes of one parent (group, mask group, symbol, component set, boolean result, Shift+A's wrapping frame) takes the field when every node it replaces has it, and the replaced members lose it; ungrouping an absolute group makes its children absolute. Detaching keeps `layoutPosition` and `layoutLimits`, as `layoutSizing`.

**V78-E5 resizing by hand.** Resizing one node with a handle stops at its limits with the opposite edge (with Alt, the centre) in place, each axis by itself, so with Shift the proportions give way at a limit. The limit applies to the size, not to its sign: a box dragged past the fixed point turns over there, and at a minimum it jumps from one side to the other. Every other resize, typed or of several nodes, is held to the limits by the pass, from the top-left corner. V-34 4.2 still applies: an axis whose size the user changed becomes fixed, and a node resized by hand is no candidate and does not float, also when a limit holds its size. A text held at a limit ends its automatic sizing as if the size had changed (M6-T4); a `fill` or `hug` axis held at its limit has not changed and stays. The text rule holds for every handle resize, so outside auto layout too a text flipped to exactly its old size becomes `autoHeight` (width) or `fixed` (height), where it kept its mode before.

**V78-E6 `addAutoLayout`** on a frame infers from the children that are not absolute; its wrapping frame infers from every listed node, since the members lose the field (E4). It does not infer wrap. `removeAutoLayout` leaves the children's fields stored and inert.

**V78-E7 `setLayout`.** The `autoLayout` patch also takes `wrap: boolean` and `counterGap: number | null` (`null` removes it). New members, each patching every listed node: `layoutPosition: 'auto' | 'absolute'`, where `'absolute'` also turns the node's fill axes fixed, and `layoutLimits`, an object with any of the four keys, each a number or `null` to remove it. `layoutPosition` applies after `layoutSizing`, so `'absolute'` wins over a `fill` in the same command; a later `fill` on an absolute node is stored and inert. An empty `layoutLimits` is `editor.invalid-command` at `/layoutLimits`, as for the two older members. A key outside these is `editor.invalid-command` at its path; a value the model refuses refuses the command with the model's code. It stays one transaction and one undo step. `AutoLayout`, `LayoutLimits` and the command's type are exported where V-34's are, and [host-api.md](../host-api.md) lists them.

**V78-E8 instances.** Expansions copy the fields and lay nothing out, as V-34 4.4 says; an instance resized against its source does not wrap again (disclosed). [V-124](viz-v124-instance-auto-layout-contract.md), section 3, replaces the first part for the frames around a layer that an instance changes, and [V-125](viz-v125-layout-components-contract.md), X2, both for an instance of a component with auto layout.

## 5. Panel (`ui`)

- **Auto layout section:** a "Wrap" check box when all selected holders are horizontal, and with wrap on in all of them a "Line gap" field, which shows `gap` while `counterGap` is absent. An emptied field removes `counterGap`.
- **Placement:** a select "Placement" with "In layout" and "Absolute" when every selected node is a child of an auto-layout frame. With "Absolute", X and Y can be edited, the constraints and the align buttons work, and Fill is not offered.
- **Resizing section:** "Min width", "Max width", "Min height", "Max height" when every selected node is an auto-layout frame or a child of one that is not absolute, and none is a group or mask group; an empty field means no limit, and emptying it removes the limit. A field is disabled when a selected node does not take limits on its axis now (rotated, flat, or a text that sizes itself; a hidden child counts as if it were visible).
- Fields follow V-62 (`caption`, option names) and show the mixed state the section's other fields show. Each edit is one `setLayout`.

No canvas handles, menu entries or key bindings are added.

## 6. Acceptance criteria

| ID | Criterion | Unit | Evidence |
| --- | --- | --- | --- |
| V78-A01 | S1 to S4 per field: round trip, key order, dropped defaults, bounds, unknown keys, v7 and older-fragment refusal, inert storage, unchanged bytes of existing fixtures | U2 to U4 | Unit (model, clipboard) |
| V78-A02 | Wrap layouts of section 7: each frame equals the value the test computes from section 3, exactly; a second pass changes nothing. The layouts that need a minimum or maximum come with U4 | U2, U4 | Unit |
| V78-A03 | E2: drops into the same, an earlier and a later line, past a line's end, a line emptied by the drag, two candidates, a paste; one undo step | U2 | Unit |
| V78-A04 | P1 to P3, E1, E3, E4, E6, E8 and detach: each listed command, a copied card without auto layout whose badge keeps its field; layers inside an absolute group; E2a's drop of one and of two children past the last one and a duplicated and a pasted card with a badge on top; a participant and an `end` badge resized together in a hugging F, in one update and in several, with equal results; an absolute hugging `startEnd` child; F resized by hand, by its parent, by its own hug and at a commit that changes a hugging F; a gesture that shrinks F until a stretched child is 0 wide and back, and one that drags F's handle past the opposite side and back with a `center` and a `startEnd` child, both returning the child; an instance, resized and not. With U4: a typed width below the minimum, detach with limits, the limits' seed, an instance with limits | U3, U4 | Unit |
| V78-A05 | L1 to L3, E5: limit layouts of section 7, handles on every side with Alt, Shift, a flip and rotation, a typed size, a min above a max | U4 | Unit |
| V78-A06 | E7: each patch, removal, refusal and its path, several nodes as one step, no step without a change | U2 to U4 | Unit |
| V78-A07 | Panel models: visibility, mixed, disabled, one command per edit; V-62's name test | U2 to U4 | Unit (ui) |
| V78-A08 | Every V-34 unit test passes unchanged, but for the one that used `wrap` as its example of an unknown key; documents without the new fields give equal results | U2 to U4 | CI |
| V78-A09 | V34-A08's bounds hold with wrap and with limits: 1,000 participants (100 fill, all limited) in lines ≤ 5 ms, the 10-deep nest ≤ 1 ms, median of 5; record in `docs/evidence/v78/` | U2, U4 | Unit timing |
| V78-A10 | In the studio: turn wrap on and narrow the frame, set the line gap, drag a child to another line; make a child absolute, drag it, resize the frame; give fill children a minimum width and narrow the frame until they wrap; undo each | U2 to U4 | Headed `test:v78-auto-layout`, Chrome and Edge |

## 7. Fixtures

Wrap: five fixed children on three lines with different heights; the same with each main and cross alignment in a taller frame; a line that fits exactly with sizes of 100/3; one child wider than the frame; hug height; hug width without and with a maximum; fill children with and without a minimum; an `autoHeight` text that fills the width; height fill beside a taller child, alone in its line, and under a hugging F; line gap absent, set, 0 and negative; negative gap; no participants; hidden children; a rotated child; `wrap` stored on a vertical frame; a wrapping frame that fills a hugging column.

Limits: hug held at a minimum and a maximum with each alignment; fill children where one meets its maximum, one its minimum, and both in one row so that freezing takes two rounds; six children sharing 8 units (a sum of shares that rounds); a loaded `autoWidth` text with `fill` and a maximum, and in a wrapping frame with a minimum; a height-fill child alone in its line with a maximum; free space below 0; cross fill with a maximum; a fixed child outside its limits; a limited frame inside a filling frame; a text in each sizing; groups, rotated children and flat lines, which ignore limits.

## 8. Units

| Unit | Scope | Gate |
| --- | --- | --- |
| U1 | This contract, `requirements.md`, the track row | Independent review READY |
| U2 | Wrap: S1, W1 to W6, E2, its part of E7 and the panel | A01 to A03, A06 to A10 for wrap |
| U3 | Absolute children: S2, P1 to P3, E1, E2a, E3, E4, E6, E8, its part of E7, the Placement select | A01, A04, A06 to A08, A10 |
| U4 | Limits: S3, L1 to L3, E3, E5, its part of E7, the four fields | A01, A02, A04 to A10 |

U2 to U4 are one pull request with a commit for each, after the document change before it (V-71 U3); they were planned as three, and were joined on 2026-12-24 once all were reviewed, to save merge slots and headed runs. Until U4, `clamp` is the identity, so U2's fill children have a basis of 1 and an F that hugs its width stays on one line.

## 9. Questions (recommended option first)

- **V78-Q1 which direction wraps.** (a) Horizontal only, as Figma. (b) Both; a wrapping column would need heights that depend on widths that depend on the breaks.
- **V78-Q2 space between lines.** (a) Follows the gap until set. (b) Always its own value.
- **V78-Q3 lines in a taller frame.** (a) Packed together and placed by the cross alignment. (b) Stretched or spread over the height; backlog.
- **V78-Q4 a minimum above a maximum.** (a) Accepted, the minimum wins. (b) Refused, which makes the order of two edits matter.
- **V78-Q5 text that sizes itself.** (a) Ignores limits on that axis; Fill or a fixed width makes them apply. (b) An automatic width that starts to wrap at the maximum, which needs a new text sizing mode; backlog.
- **V78-Q6 an absolute child in a new place.** (a) Stays absolute in another auto-layout frame, joins the page or a group as a normal layer. (b) Always returns to the flow.
- **V78-Q7 limits on layers outside auto layout.** (a) No effect, as Figma, which offers them only there. (b) Apply to every resize.

## 10. Risks and backlog

- Figma's exact handling of a height-fill child in a wrapped line and of a held hug frame is not documented; W3 and L3 follow CSS where it defines the case.
- E4 touches every command that replaces nodes. V-75's outline stroke keeps `layoutPosition` and drops `layoutLimits` (V75-O8).
- A frame in a plain frame with `startEnd` and a minimum drifts when its parent shrinks past the minimum and grows again in two edits, as V-34's stretch does at 0.
- A frame always clips its content, so the part of an absolute child outside its frame is not drawn and cannot be clicked, as in a plain frame; a badge that hangs over a card's edge needs a switch for clipping, which is backlog.
- P2 starts the commit from the last update, where a dragged child floats out of the row. So a `startEnd` child of a hugging F that the float shrank to 0 stays 0 wide at the drop.
- Backlog: lines spread or stretched over the height, limits on self-sizing text, reflow inside resized instances, wrap inferred by Shift+A, a key for "Absolute", canvas handles.

## 11. Record

- 2026-12-24 r1 (`reviewer`): NOT READY, 3 blocking (start state of absolute children, a freeze loop that rounding could keep running, limits of a line of height-fill children) and 15 others. r2 takes all of them.
- r2 (`reviewer`): NOT READY, 2 blocking (paint order of absolute children under drops and copies, gesture updates that resize a child and a badge together) and 9 others. r3 takes all of them.
- r3 (`reviewer`): READY WITH FOLLOW-UPS, applied: order of several candidates in E2a, precedence of a mirror in P2, and three clarifications. The questions of section 9 take option (a), 추천안 자동 채택 2026-12-24.
- U2 (wrap), 2026-12-24: implemented. Unit tests `tests/unit/v78-u2-wrap.test.ts` (A01 to A03, A06, A07, A09), cost record [a09-layout-cost.md](../evidence/v78/a09-layout-cost.md), studio flow `test:v78-auto-layout` (A10; headed run on the main PC in the pull request).
- U3 (absolute children), 2026-12-24: implemented. Unit tests `tests/unit/v78-u3-absolute.test.ts` (A01, A04, A06, A07), studio flow `test:v78-auto-layout` (A10; headed run on the main PC in the pull request). A copied frame that the same edit lays out again maps its absolute children from the copy (P2's start for a created frame). Review of U3 (`reviewer`): NOT READY for the live content of an absolute auto-layout child during its resize; fixed, with P2's clause on children an earlier update changed.
- U4 (limits), 2026-12-24: implemented. Independent review found that a child held at a limit while its handle was dragged could change its place in the row, and that a held height kept a text automatic; both are fixed with tests, and the confirming review was READY WITH FOLLOW-UPS, applied. V-34 4.2 is corrected with it: the commit of a resize no longer fixes a size that the layout gave. No routine run checks A09's bounds with wrap or limits: rerun the command in the cost record when `auto-layout.ts` changes. Backlog: within a gesture, an update that sends back a size the layout gave still counts it as the user's (V-34 4.2), and a hug width dragged out and back to its start stays fixed. Unit tests `tests/unit/v78-u4-limits.test.ts` (A01, A02, A04 to A07, A09), cost record as for U2, studio flow `test:v78-auto-layout` (A10; headed run on the main PC in the pull request).
- A10, 2026-12-24: headed Chrome and Edge on the main PC at be1fdf5f, a fresh clone after install and build, 34/34 each: `test:v78-auto-layout` 3/3, `test:v34-next-host` 1/1, `test:v62-panel-names` 5/5, `test:m1-next-host` 1/1, `test:m2-next-host` 6/6, `test:m8-next-host` 18/18.
