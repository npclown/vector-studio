# V-127 contract: a layer moved or grouped without passing a visible one leaves the hidden layers in place

Status: DONE 2026-12-26 ([#712](https://github.com/npclown/vector-studio/pull/712)), approved 2026-12-26 (추천안 자동 채택). Full tier (user-visible behaviour of existing commands; no API or format change). Visualization-track item [V-127](d9-visualization-track.md#status-index), the limit [V-126](viz-v126-copied-layer-order-contract.md#3-out-of-scope) left open.

Amended 2026-12-28 by [V-147](viz-v147-variables-sizes-text-contract.md), unit U2: a layer that a variable of the new mode hides counts as shown for the drop, so it keeps the slot it was dropped in (E1).

## 1. The fault

In an auto-layout frame F that existed before the edit, with `h` and `i` hidden and `G` a new container. The order of the visible layers stays, yet a hidden one moves:

| Command inside F | Before | After, on main | With V-127 |
| --- | --- | --- | --- |
| nudge or drag of the only visible layer | `a h` | `h a` | `a h` |
| nudge of all visible layers | `a h b i` | `h i a b` | `a h b i` |
| nudge of `a` by 1 px, passing nothing | `a h b` | `h a b` | `a h b` |
| nudge of `b` by 1 px | `a b h` | `a h b` | `a b h` |
| `alignNodes` left on `a`, `b` (`a` does not move) | `a h b i` | `a h i b` | `a h b i` |
| `groupNodes` or `addAutoLayout` on `a`, `b` | `a h b i` | `h i G` | `h G i` |
| `groupNodes` on `a`, `b`, with `c` left | `a h b i c` | `h i G c` | `h G i c` |

**Cause.** [V-34 section 4.1](viz-v34-auto-layout-contract.md#41-order-by-drop-v34-q3) takes every candidate out of `children` and puts it back directly before the first remaining participant past its centre, else at the end, also when it was already in the right place among the participants. Hidden children between its old index and that participant then change sides with it.

## 2. The rule

Let L be F's `children` as the command left them (at a gesture's commit, the live list), and S the sequence of F's participants after the drop of V-34 section 4.1 and V78-E2 as they are. A participant is *remaining* when it is no candidate, and *new* when it is a candidate because it is new to F (V-34 section 4.1); a layer moved in with `order: 'index'` is neither a candidate nor new. In a gesture both are judged as candidates are: an update against the live document, the commit against the gesture's beginning.

**V127-E1.** When L already has the participants in the sequence S, `children` stays L: the candidates are where they belong, and hidden and absolute children do not change sides. One exception keeps V78-E2a's badge on top: let `p` be the last participant in L that is not new. When an absolute child, hidden or not, follows `p` in L, the new participants after the first such child move directly before it, in their order. Without a `p` nothing moves.

**V127-E2.** When L has another sequence and no participant remains, the participants take the indices participants have in L, in the sequence S; hidden and absolute children keep their indices, so a layer can come to lie on the other side of a badge. In a row or column this cannot occur, since several candidates keep their old order there; it occurs in a frame that wraps.

**V127-E3.** Otherwise the drop applies as it is.

E1 and E2 replace V78-E2a's "with none remaining, the candidates take the place of the first of them": moving `a` and `b` of `a z b`, `z` absolute, keeps `a z b`, where main gives `a b z`.

Consequences:

- The rule is in the draft, so it holds for every command with candidates: also `setFrames`, `distributeNodes`, `duplicateNodes`, `booleanNodes`, `createSymbol`, `combineAsVariants`, `ungroupNodes` and a committed gesture. Where one of them wraps layers, the container stays at the index the command gives it, the place of its topmost member, but for E1's exception; so grouping and ungrouping `a`, `b` of `a h b i` gives `h a b i`, and grouping `a`, `b` of `c h a z b` gives `c h G z`.
- The copy of one layer, by command or by Alt+drag, that passes nothing stays directly after its original, where `duplicateNodes` puts it: `a` of `a h b` gives `a a' h b`, main `a h a' b`. Copies of several layers are put after the topmost original, which seldom fits S, and then drop as on main: `a`, `b` of `a h b` give `a h a' b b'`. V126-A04's test pins the old index and changes with this item.
- `moveNodes` with `order: 'drop'` and the creating commands: the given index now counts among the hidden and absolute children when it fits S. `moveNodes` at index 0 into `h i` gives `x h i`; main ignores the index and gives `h i x`. The editor's own drop, create and paste give the end, where nothing changes. The comment on `moveNodes` in `types.ts` will say so.
- As before, swapping the places of all children of a row in one `setFrames` does not change their order.

Unchanged: which nodes are candidates, the sequence of the participants after every edit, seeds, sizes and the layout; V126-E1 and V125-D5.

## 3. Out of scope

- When a candidate passes a visible layer, every candidate of that edit goes where V-34 puts it, directly before the next participant or at the end, so it can pass hidden layers too: `a` dropped behind `b` in `a b h` gives `b h a`, and in `a h b c d`, with `a` moved by 1 px and `c` dropped behind `d` in one edit, the result is `h a b d c`. The user reorders there.
- S itself. In a frame that wraps, a gesture's commit judges the lines of the gesture's beginning with the live centres, so a layer that entered can take another place among the visible layers at the commit than after the last update, as on main.
- A host's gesture that takes a layer out and brings it back in separate updates: the layer entered at the index the host gave.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V127-A01 | Every row of section 1, by its command, on a frame, a component and a variant; hidden layers first, between and last; `a z b` with an absolute `z`; the same moves by a committed drag gesture; a gesture that changes nothing leaves no undo step (a command records one, as on main) | unit |
| V127-A02 | `booleanNodes`, `createSymbol`, `combineAsVariants` and `ungroupNodes` on all and on some of the visible layers of F: the result is at the index the command gives but for E1's exception; `groupNodes` on `a`, `b` of `c h a z b` gives `c h G z` | unit |
| V127-A03 | A wrapping F: a nudge that passes nothing keeps `children`; all visible layers moved so that two change lines take S, and hidden layers keep their indices, also with an absolute child between | unit |
| V127-A04 | `moveNodes` (`order: 'drop'`) and `createRectangle` at indices 0, 1 and the end, a paste and `duplicateNodes` of one and of two layers, into an F with hidden children only, and into one with a visible child that the index fits and does not fit; E1's exception: one and two layers moved in above an absolute child, and none before it touched; a new layer below an absolute child stays | unit |
| V127-A05 | Several updates in one gesture, in a row and in a wrapping F: a layer enters and another moves, in both sequences; a layer moved in with `order: 'index'` above an absolute child stays there when another moves. Where the commit's S is the live sequence, `children` stays the live list but for E1's exception; otherwise the sequence is S. The cases of section 3 are pinned | unit |
| V127-A06 | On random frames (hidden, absolute and rotated children, wrap) and random commands: the sequence of the participants equals main's drop; where it equals L's, `children` is L, or differs from it by E1's exception alone, computed in the test; where not, `children` is main's list (E3), or E2's. The oracle is a copy of the old drop in the test | unit |
| V127-A07 | The tests of V-34, V-48, V-78 and V-124 to V-126 pass unchanged, except V126-A04, whose copy takes index 1 instead of 2 | unit |
| V127-A08 | `pnpm check` | CI |
| V127-A09 | Tier 1 of `docs/validation.md`: `test:v34-next-host`, `test:v78-auto-layout`, `test:v125-layout-components` and `test:m2-next-host` pass on the main PC in Chrome and Edge, or are NOT RUN with the reason | headed |

## 5. Record

- 2026-12-26: contract review r1 (`reviewer`), before implementation: NOT READY. The first text covered only edits in which every participant is a candidate, and the same fault remained for a nudge of one layer of two, an align and a group beside another layer. The rule was widened to E1 to E3, and the other findings were applied (V78-E2 amended, commands named, `moveNodes` index, gesture and index cases).
- 2026-12-26: contract review r2 (`reviewer`), with a prototype and about 6,000 random gestures: NOT READY, for the text: duplicates change (now in section 2 and A07), and A05 asked more of a wrapping frame than S gives (now section 3). Applied with the rest: E1's exception moves only the new layers behind an absolute child and passes no hidden ones otherwise, and section 3 names what a mixed edit does.
- 2026-12-26: contract review r3 (`reviewer`), with a prototype and about 45,000 random runs: READY WITH FOLLOW-UPS, none blocking, all applied: copies of several layers, `order: 'index'`, V-48 amended, and exact wording for the badge.
- 2026-12-26: implemented in [#712](https://github.com/npclown/vector-studio/pull/712) (`Draft.dropOrder` and `keepOthers`). A01 to A06: `tests/unit/v127-drop-keeps-hidden.test.ts`, 80 cases, among them 6,000 random runs of which 4,685 make an edit, passes; 56 of the first 71 cases fail with the old rule. In the cloud container (Linux, Node 22.24) at `c955f903` `vitest run` gave 9,731 passed, 12 skipped and 1 failed: `p3-b0r-identity`, whose pinned digest needs Node 24 (see [V-126](viz-v126-copied-layer-order-contract.md#5-record)). A07: only V126-A04 changed. Typecheck, lint, format and boundaries pass.
- 2026-12-26: diff review r1 (`reviewer`) at `c955f903`, with 16 wrong rules tried against the tests: READY WITH FOLLOW-UPS, none blocking, applied: eight more cases (a hidden absolute child, a column, a commit beside a badge, creating, pasting, ungrouping and variants), no change of the code but a comment.
- A09, 2026-12-26 at `ffb70ae1` on the main PC, headed Chrome and Edge: 24 passed, 0 failed, no repeats (per browser `test:v34-next-host` 1, `test:v78-auto-layout` 3, `test:v125-layout-components` 2, `test:m2-next-host` 6). In a frame One, Two (hidden), Three, a nudge of One by 1 px keeps the order, by command and by arrow key, where `3eca9dcd` gives Two, One, Three; undo restores the document.
