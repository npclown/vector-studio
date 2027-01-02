# V-177 contract: bend a segment, cut a path, join open paths

Status: DRAFT 2027-01-02 (KST), waiting for its independent contract review (section 12). Full tier (public commands, keymap actions, a select-tool gesture, user-visible behaviour). Planning only: this file is the contract, and the units of section 10 are implemented in their own threads from it. Visualization-track item [V-177](d9-visualization-track.md#status-index), item 2 of the ranked gap audit of 2027-01-02, taken by the coordinator under the user's instruction of 2027-01-02 to keep starting new work without asking. The questions of section 9 take the recommended option (추천안 자동 채택, recommended option auto-adopted, 2027-01-02).

Path editing can move anchors and handles, insert and remove anchors, and close or open a subpath ([M3 contract](mvp-m3-path-editing-contract.md)). M3 left out joining two ends and splitting a subpath (M3-Q5), and a segment can be curved only through its handles. This item adds three things: a drag that bends a segment, a cut at an anchor, and a join of two open ends, inside one path and between two path layers. The document format stays as it is: nothing new is stored, every result is a `path` node that documents hold today, and `FORMAT_REVISION` is not raised. The scene contract, the renderer and every threshold stay as they are. This file owns the commands `bendPathSegment`, `cutPathAnchors`, `joinPathEnds` and `joinPaths`, the actions `cutPath` and `joinPaths`, the select-tool state `bend` and criteria V177-A01 to A10. The M3 contract keeps the anchor model (M3-P1), the serializer (M3-P2), re-normalization and value provenance (its section 3.1), the failure order (3.5) and the edit mode, which section 3 to 6 use by name.

## 1. What a user can do

- **Bend.** In path edit mode, hold Ctrl (Command on a Mac) and drag a segment: the segment curves so that the pressed place follows the pointer, and its two end anchors stay. A straight segment becomes a curve. A drag without the key moves the segment with both anchors, as before.
- **Cut.** In path edit mode, select one or more anchors and choose "Cut path at points" (right click menu, command search). A closed outline opens at that anchor; an open line falls into two pieces, which stay in the same layer. To cut in the middle of a segment, double-click it first, which inserts and selects an anchor there.
- **Join inside a path.** In path edit mode, select two ends of open pieces and press Ctrl+J ("Join"): the ends are connected by a straight segment, or become one anchor when they lie at the same place, as right after a cut.
- **Join two layers.** Outside edit mode, select two path layers with open ends and press Ctrl+J: they become one path layer, connected by a straight segment between their two nearest ends. The lower layer keeps its name and style.
- Every one of these is one undo step; Escape during a bend restores the path.

## 2. Terms

As M3 section 2: subpath, anchor, segment `k` (from anchor `k` to anchor `(k + 1) mod n`), handles, explicit and implicit closing form, `PathAnchorRef`, node-local units. An **end** is anchor 0 or anchor `n − 1` of an open subpath; a one-anchor open subpath has one end, which is both. The **Mod key** is Meta on `platform: 'mac'` and Ctrl elsewhere, as the deep key of V-93. Two node-local points are **at one place** when `|Δx| ≤ 1e-6 · max(1, |x₁|, |x₂|)` and the same for y.

## 3. Commands in one path (`editor-core`)

The three commands are path commands in the sense of M3 section 3: document commands on a `path` node of the active page at any depth, one transaction with byte-identical undo and redo, `{ ok: true, ids: [id] }` on a change and `{ ok: true, ids: [] }` without a step when the result equals the stored node, relative commands that a gesture takes through `replace` only (`editor.invalid-command` in `update`), written back by M3-P2 and re-normalized by M3 section 3.1, with groups refitting as there. Like every point edit they end a shape recipe (V131, `plainPath`). Failure codes and their order are M3 section 3.5; no new code is added.

**V177-C1 `bendPathSegment { id, subpath, segment, t, dx, dy }`.** `t` finite with `0 < t < 1` (`editor.invalid-command` at `/t`), `dx`, `dy` finite (a page vector); `subpath` and `segment` a segment index of M3 section 2, the implicit closing segment included (`editor.invalid-path-ref` at `/subpath`, `/segment`). With `δ` the vector in node-local units (`toLocalVector`): when both components of `δ` are exactly 0 the command is a no-op, also on a line. Otherwise, with `P0`, `P3` the segment's ends and `P1`, `P2` its controls, where a `line` first becomes a `cubic` with `P1 = lerp(P0, P3, 1/3)` and `P2 = lerp(P0, P3, 2/3)` (computed values):

- `w = min(1, max(0, (6t − 1) / 4))`, so only the first control moves for `t ≤ 1/6`, only the second for `t ≥ 5/6`.
- `P1′ = P1 + ((1 − w) / (3·t·(1 − t)²)) · δ` and `P2′ = P2 + (w / (3·t²·(1 − t))) · δ`, per coordinate; a coordinate whose factor or `δ` component is exactly 0 is copied.
- So the segment's point at `t` moves by `δ` (to rounding), and `P0`, `P3` and every other segment keep their stored values. The handles of the neighbouring segments do not follow: a mirrored end anchor becomes independent (Q3).
- A bent implicit closing segment is written explicitly (M3-P2). A result whose controls equal the ends' stored values stays a `cubic`; only `setPathHandle`'s retraction makes lines.

**V177-C2 `cutPathAnchors { id, anchors: PathAnchorRef[] }`.** The list's shape and refs as `removePathAnchors` (`editor.invalid-command`, `editor.invalid-path-ref`). Per subpath, with its listed anchors in rising order:

- **Closed**, with at least one segment: it opens at its lowest listed anchor `c`: the result is open with anchors `A(c), A(c+1), …, A(c−1), A(c)″`, `n + 1` anchors, and all `n` segments in their order; an implicit closing segment is written as a `line`. `A(c)″` is a copy of `A(c)` (copied values), and carries the `in` handle of the segment that arrives there, while `A(c)` keeps its `out` handle. The other listed anchors then cut this open subpath as below. `move, close` without a segment is left as it is.
- **Open**: a listed end is left as it is. A listed inner anchor `a` splits the subpath into anchors `0..a` and `a..n − 1`; both pieces hold a copy of `A(a)`, the first with its `in` handle and the second with its `out` handle, and every segment is kept.
- The pieces take the subpath's place in their order, and later subpaths move up in index. When nothing is cut the command is a no-op. No coordinate is computed, so the frame and every stored value stay bit for bit (the box cannot change).

**V177-C3 `joinPathEnds { id, a: PathAnchorRef, b: PathAnchorRef }`.** Both refs valid and different (`editor.invalid-command` at `/b` for equal refs), and each an end of an open subpath (`editor.invalid-path-ref` at `/a`, then `/b`).

- **Same subpath**: the result is that of `closePathSubpath` on it, with one change: the last anchor merges into anchor 0 when the two are at one place (section 2), not only when their stored values are equal; anchor 0 keeps its stored point and takes the last anchor's `in` handle.
- **Different subpaths** `S` (the lower index) and `T`: the new subpath takes `S`'s place, `T` is removed and later subpaths move down. `S` keeps its direction: `S` then `T` when the refs are `S`'s last and `T`'s first anchor; `T` then `S` for `S`'s first and `T`'s last; `S` then reversed `T` for two last anchors; reversed `T` then `S` for two first anchors. Reversing a subpath reverses its anchors and segments and swaps `c1` with `c2` in each cubic. Between the two joined ends a `line` is added; when they are at one place they become one anchor instead, which keeps the stored point of the end that comes first in the new subpath, the `in` handle of that end and the `out` handle of the other. The result is open.
- A one-anchor subpath joins as its one end. No coordinate is computed.

## 4. `joinPaths` (two layers)

**V177-C4 `joinPaths { ids: [string, string] }`.** Two different `path` nodes of the active page (`editor.invalid-command` at `/ids` for another shape or a repeat, `editor.unknown-node`, `editor.not-a-path`) with one parent (`editor.not-siblings`) that is not a `boolean` (`editor.invalid-parent`), each with at least one end (`editor.invalid-path-ref` at `/ids/0` or `/ids/1`: a path of closed subpaths only). `A` is the one earlier in the parent's `children` (lower on the canvas), `B` the other.

- **The pair.** Over every end of `A` and every end of `B`, the pair with the smallest distance on the page (`pathGeometry`'s points); of equal distances the lowest `(subpath, anchor)` in `A`, then in `B`.
- **The result.** `A` keeps its ID, place in the tree, name, style, effects, bindings and every other field; its path becomes: `A`'s subpaths, with the chosen subpath of `A` joined to the chosen subpath of `B` by the rule of C3 for different subpaths (`A`'s subpath as `S`, so it keeps its direction and place; at one place is judged in `A`'s node-local units); then `B`'s other subpaths in their order. Every point of `B` is its page point mapped into `A`'s node-local units (`toLocal`), a computed value; `A`'s own coordinates are copied. `A`'s `fillRule` stays. Then M3-P2 and re-normalization as for a path command, and `A`'s recipe ends.
- **`B` is removed** as `deleteNodes { ids: [B] }` removes it, in the same transaction, with every upkeep that command has (instance overrides, group refit, mask groups). Its style, name and effects are lost.
- Returns `{ ok: true, ids: [A] }`; the selection becomes `[A]`. Inside a gesture it is treated as `deleteNodes` is there.

## 5. Actions and keys (`editor-core`)

- **V177-K1 `joinPaths`**, bound to `Mod+J`. In path edit mode: when the anchor selection is exactly two anchors that `joinPathEnds` accepts, it runs that command and then sets the anchor selection to the merged anchor, or to the two anchors of the added line; otherwise a consumed no-op. Outside edit mode it is a layer action (V94-K6): with a selection of exactly two nodes it runs `joinPaths` on them, and a refusal leaves everything as it is; with any other selection it does nothing.
- **V177-K2 `cutPath`**, unbound by default (Q6). In path edit mode with a non-empty anchor selection it runs `cutPathAnchors` on it, and after a change sets the anchor selection to the **arriving ends**: for each cut, the copy that carries the `in` side (the last anchor of the earlier piece, or of the opened subpath). Otherwise, and outside edit mode, a consumed no-op.
- Both are in the built-in action list with names in `ui`'s `shortcut-model.ts` ("Join paths", "Cut path at points"; Korean "패스 연결", "점에서 패스 자르기"), so the shortcut list and the command search show them (V94, V98 rules), and `Mod+J` gets its press in `tests/m2-next-host`. The command search offers `cutPath` only in path edit mode, as it does `togglePathClosed`.

## 6. Select tool: the bend drag

**V177-T1 press.** In path edit mode, a press whose target is a segment (M3 section 5, target 3), with the Mod key held and without Shift and Alt, starts a **bend**: the anchor selection becomes the segment's two ends (as a plain segment press, so their handles show), `t₀ = segmentParameter(...)` at the press point, limited to `[0.1, 0.9]`, and the tool state is `bend { id, subpath, segment, t: t₀, press }`. With Shift or Alt also held the press is the plain segment press of M3. On an anchor, a handle, the fill and empty canvas the Mod key changes nothing (on an anchor it still turns snapping off).

**V177-T2 drag.** Each move to `q` issues `replace([bendPathSegment { id, subpath, segment, t: t₀, dx: q.x − press.x, dy: q.y − press.y }])`. Nothing snaps. Releasing the Mod key during the drag changes nothing. A move back to the press point restores the press document (a delta of exactly 0), so no step is recorded.

**V177-T3 release.** One gesture, one undo step; Escape, `pointercancel` and blur cancel it and restore the document and the anchor selection (M2-I2). A release without movement leaves the two ends selected and records nothing. The anchor selection is kept through the drag, since a bend never changes the structure (M3 section 4).

## 7. Menus and host (`ui`, `next-host`)

- **V177-U1 path edit menu.** The canvas right click menu in path edit mode gains, after "Delete points": "Cut path at points" (disabled unless `cutPathAnchors` on the anchor selection would change the path) and "Join" with the `Mod+J` chord (disabled unless K1 would run `joinPathEnds`). Both run their action through `runAction`.
- **V177-U2 layer menus.** The layer and canvas right click menus outside edit mode gain "Join paths" with its chord where "Outline stroke" and "Simplify path" are (V117's grouping), shown when the selection is exactly two `path` nodes and disabled unless `joinPaths` would be accepted. A refusal by the key shows nothing.
- **V177-U3 host.** No overlay is added: the bend shows through the edited path, its outline (V-79) and its handles. `next-host` gets a page `v177` for the headed spec and no other change. [host-api.md](../host-api.md) lists the four commands and two actions where it lists the path commands and actions, and `requirements.md` (Path editing) gains one sentence for bend, cut and join with a link here, in U2, the first visible unit.

## 8. Acceptance criteria

| ID | Criterion | Evidence |
| --- | --- | --- |
| V177-A01 | C1: on a cubic and a line, page-root and in a rotated path inside a rotated group, at `t` = 0.1, 1/6, 0.5, 5/6 and 0.9, the controls are the formula's binary64 values and the point at `t` has moved by `δ` within `1e-9 · max(1, |coordinate|)`; ends and other segments bit for bit; a line becomes a cubic through the thirds; the implicit closing segment (written explicitly) and a one-anchor loop; a zero vector is a no-op on a line and a cubic; a mirrored end reads independent afterwards; a recipe ends; `t` = 0, 1, NaN and bad refs fail in M3's order; refused in gesture `update` | Unit, exact values |
| V177-A02 | C2: a closed subpath in both closing forms cut at anchor 0 and at an inner anchor (anchor order, `n + 1` anchors, handles on the right copies); two and three cuts in one closed subpath; an open subpath cut at an inner anchor, at an end (no-op) and at both; a one-anchor loop; `move, close` untouched; two subpaths cut in one command and the indices of later subpaths; frame and all values bit for bit | Unit, exact values |
| V177-A03 | C3: the four direction cases with cubics (handles swapped in a reversed piece); the added line; ends at one place merged with the stated point and handles, just inside and just outside the tolerance; same subpath equal to `closePathSubpath`, and with ends at one place but unequal stored values; a one-anchor subpath; a cut followed by the join of its two copies gives back the stored path byte for byte for an open subpath, and the same outline for a closed one; equal refs, an inner anchor and an end of a closed subpath fail | Unit, exact values |
| V177-A04 | C4: two page-root paths; a rotated `B` and both inside a rotated group (every point of `B` keeps its page place within the M1-A05 bound); the pair rule with a tie; `A` is the lower layer whichever order `ids` has; `A`'s fields kept, `B` gone, `B`'s other subpaths appended; ends at one place merged; an instance of a component that holds both follows, and an override that named `B` goes as after `deleteNodes`; every refusal of C4 in its order; undo and redo byte-identical | Unit |
| V177-A05 | Grammar and history: the seeded run of M3-A07 with `bendPathSegment`, `cutPathAnchors` and `joinPathEnds` added to its command mix (1,000 commands from each fixture): `validateDocument` passes, the scene mirror accepts the projection, undo and redo are byte-identical; the tables that list document commands (`v131-shape-random.test.ts` and those the type check names) hold the four commands | Unit (seeded) |
| V177-A06 | K1, K2: `Mod+J` in edit mode with two ends, with one, with three, with an inner anchor (consumed no-ops); the anchor selection after a join and after a cut; `Mod+J` on two path layers, on a path and a rectangle, on three paths, on two closed paths (nothing changes, no step); `cutPath` outside edit mode; the names in the shortcut list and the command search | Unit |
| V177-A07 | T1 to T3: a Mod press on a segment starts a bend and a plain press still moves both anchors (M3's tests unchanged); Mod+Shift and Mod+Alt are the plain press; `t₀` limited near an end; the segment's point under the press follows the pointer within 0.01 page units for a press at `t` in `[0.1, 0.9]`; one step per drag, none for out and back or a click; Escape, `pointercancel` and blur restore path and anchor selection; Meta on `platform: 'mac'`; Mod on an anchor still drags it without snapping | Unit, through `input` |
| V177-A08 | U1, U2: the items, their chords, when each is shown and disabled, in English and Korean; each runs its action | Unit (`ui` models) |
| V177-A09 | In the studio (headed, Chrome and Edge, `pnpm test:v177-path-bend-cut-join`): draw a two-segment line with the pen, enter edit mode, Ctrl-drag a segment and read the curve on the canvas (pixels off the straight line); cut at the middle anchor from the menu and drag one piece away; select the two ends and press Ctrl+J; leave edit mode, draw a second line, select both and press Ctrl+J, and the layer list holds one path; undo through all of it | Headed spec on the main PC |
| V177-A10 | No regression: the M3 unit and headed suites, `m2-next-host` (with the new chord), v75, v79, v131, v168 and v98/v94 unit tests pass; `FORMAT_REVISION` is unchanged and a document edited by all four commands loads in a build of main before U1 | Unit; headed on the main PC |

## 9. Questions (recommended option first; all adopted as (a) on 2027-01-02, 추천안 자동 채택)

- **V177-Q1 how a bend starts.** (a) Mod+drag on a segment, as Figma's bend key; the plain drag keeps moving the segment (M3). (b) The plain drag bends and the move goes to a key, which changes M3 behaviour users know. (c) A separate bend tool in the toolbar.
- **V177-Q2 the bend's arithmetic.** (a) The weighted formula of C1: the pressed place follows the pointer and a press near an end moves mainly that end's handle. (b) Both controls by the same vector, simpler, but a press near one end swings the far handle as much.
- **V177-Q3 mirrored neighbours.** (a) The neighbouring segments keep their shape and the end anchors become independent. (b) The opposite handles follow, which changes segments the user did not touch.
- **V177-Q4 where the pieces of a cut go.** (a) They stay in the layer as subpaths, so no layer is created and style, effects and instances are untouched. (b) Each piece becomes its own layer.
- **V177-Q5 what is cut.** (a) Selected anchors, with the existing double-click to put an anchor on a segment first. (b) A scissors tool that cuts where it clicks; backlog.
- **V177-Q6 keys.** (a) `Mod+J` for join, as Figma; no default key for cut, which has none there. (b) A key for cut as well.
- **V177-Q7 ends that are near but not at one place.** (a) A straight segment joins them, whatever the distance; only ends at one place (1e-6 relative) merge. (b) Merge within the pick radius, which would make the command depend on the zoom.
- **V177-Q8 joining two layers.** (a) One command that merges the two layers and connects the nearest ends; the lower layer's style wins. (b) Only inside one path, with a separate "combine paths" command first; two steps for the common case.
- **V177-Q9 which layers.** (a) Siblings only, not inside a boolean. (b) Any two paths of the page, which needs a rule for the parent and for clips.

Hard to undo later: the four command names and fields and the two action names (public API). Nothing is stored, so no document depends on any other choice.

## 10. Units

One thread and one pull request each, in this order, from a main that holds [#850](https://github.com/npclown/vector-studio/pull/850) (V-174 U2, which changes `tools.ts` and `editor.ts`).

- **U1 commands** (nothing visible): C1 to C4 in `packages/editor-core/src/paths.ts` and a new `join-command.ts`, the command types in `types.ts`, the dispatch in `edits.ts` and the command list in `editor.ts`, the exports of `react`, the entries of host-api.md; A01 to A05. Headed: none needed (no tool, screen or drawing change); CI.
- **U2 gesture and actions** (first visible unit): T1 to T3 in `tools.ts`, K1 and K2 in `keymap.ts` and `editor.ts`, the names in `ui`'s `shortcut-model.ts` and `messages-*.ts`, the chord's press in `tests/m2-next-host`, the requirements sentence, the M3 contract's amendment line; A06, A07. Headed on the main PC: m3, m2, m8, v79, v94, v98.
- **U3 menus and studio**: U1 to U3 of section 7 in `ui`'s `context-menu-model.ts` and `command-search-model.ts`, the `v177` page and spec, the hand check for the user; A08 to A10. Relaunch the editor on :4194 after U2 and after U3.

**Beside the running items.** U1 touches only `editor-core` command files and can run beside V-174 U3 (`ui`), V-174 U4 (studio), V-175 U2 (`ui`, boolean screens) and V-175 U3 (instances in booleans); with V-175 U3 it shares `edits.ts`, `types.ts` and `editor.ts` by a few added lines each, so whichever merges second syncs. U2 can run beside all four as well: it meets V-174 U3 and V-175 U2 only in the catalogues (`shortcut-model.ts`, `messages-en.ts`, `messages-ko.ts`, where each adds lines), and V-175 U3 in `editor.ts`. U3 changes `context-menu-model.ts` and `command-search-model.ts`, which V-174 U3 (section menus) and V-175 U2 (boolean items) change too: start it after V-174 U3 and V-175 U2 have merged; it can run beside V-174 U4 and V-175 U3.

## 11. Limits and backlog

- A bend needs the key; without it a segment drag moves the segment. No bend tool, no scissors tool, no cut on a segment in one step.
- A press nearer than a tenth of the segment to an end bends as if it were at a tenth, so the curve does not stay exactly under the pointer there. A bend makes the two end anchors independent.
- The pieces of a cut stay one layer and still fill as one shape (an open piece fills as if closed, as every open path does); moving a piece into its own layer is backlog ("split into layers").
- Two ends dragged close together do not merge: the join adds a short segment (Q7). Anchors do not snap to anchors of their own path (M3-Q6), so placing two ends exactly together by hand is not possible; backlog.
- Joining two layers keeps only the lower layer's style, name and effects, works on two sibling paths only, not on lines, rectangles or shapes inside a boolean, and always connects the nearest pair of ends. A reversed piece changes where a start arrowhead or a dash pattern begins, and can change a non-zero fill.
- The pen does not continue an existing open path from its end (M3-Q5's first part); backlog.
- No cost bound is claimed; a join of two very large paths maps every point once.
- Figma was not compared side by side; "as Figma" is from memory of its bend key and join shortcut.

## 12. Record

- 2027-01-02 (KST): written from main 7329d5b2 (V-175 U1), with #850 (V-174 U2) open; read for it: the M3 contract, `paths.ts`, `path-edit.ts`, the edit-mode part of `tools.ts`, `keymap.ts`, `ui`'s `path-model.ts` and `context-menu-model.ts`. The audit's expectation of no format change is confirmed: `FORMAT_REVISION` stays 30 on main. No product code and no test ran.
