# V-127 contract: a layer moved or grouped without passing a visible one leaves the hidden layers in place

Status: proposed 2026-12-26 (추천안 자동 채택). Full tier (user-visible behaviour of existing commands; no API or format change). Visualization-track item [V-127](d9-visualization-track.md#status-index), the limit [V-126](viz-v126-copied-layer-order-contract.md#3-out-of-scope) left open.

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

Let L be F's `children` as the command left them, and S the sequence of F's participants after the drop of V-34 section 4.1 and V78-E2 as they are. A *remaining* participant is one that is no candidate.

**V127-E1.** When L already has the participants in the sequence S, `children` stays L: the candidates are where they belong, and hidden and absolute children do not change sides. One exception keeps V78-E2a's badge on top: when some participant remains, and an absolute child lies in L between the last remaining participant and a candidate that is new to F, the drop applies as it is.

**V127-E2.** When L has another sequence and no participant remains, the participants take the indices participants have in L, in the sequence S; hidden and absolute children keep their indices. In a row or column this cannot occur, since several candidates keep their old order there; it occurs in a frame that wraps.

**V127-E3.** Otherwise the drop applies as it is.

E1 and E2 replace V78-E2a's "with none remaining, the candidates take the place of the first of them": moving `a` and `b` of `a z b`, `z` absolute, keeps `a z b`, where main gives `a b z`.

Consequences:

- The rule is in the draft, so it holds for every command with candidates: also `setFrames`, `distributeNodes`, `booleanNodes`, `createSymbol`, `combineAsVariants`, `ungroupNodes` and a committed gesture. Where one of them wraps layers, the container stays at the index the command gives it, the place of its topmost member; so grouping and ungrouping `a`, `b` of `a h b i` gives `h a b i`.
- `moveNodes` with `order: 'drop'` and `createNode`: the given index now counts among the hidden and absolute children when it fits S. `moveNodes` at index 0 into `h i` gives `x h i`; main ignores the index and gives `h i x`. The editor's own drop, create and paste give the end, where nothing changes. The comment on `moveNodes` says so.
- As before, swapping the places of all children of a row in one `setFrames` does not change their order.

Unchanged: which nodes are candidates, the sequence of the participants after every edit, seeds, sizes and the layout; V126-E1 and V125-D5.

## 3. Out of scope

A candidate that does pass a visible layer goes where V-34 puts it, directly before the next participant or at the end, so it can pass hidden layers too: `a` dropped behind `b` in `a b h` gives `b h a`. The user reorders there. Repairing stored orders.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V127-A01 | Every row of section 1, by its command, on a frame, a component and a variant; hidden layers first, between and last; `a z b` with an absolute `z`; the same moves by a committed drag gesture; no undo step when nothing changed | unit |
| V127-A02 | `booleanNodes`, `createSymbol`, `combineAsVariants` and `ungroupNodes` on all and on some of the visible layers of F: the result is at the index the command gives | unit |
| V127-A03 | A wrapping F: a nudge that passes nothing keeps `children`; all visible layers moved so that two change lines take S, and hidden layers keep their indices | unit |
| V127-A04 | `moveNodes` (`order: 'drop'`) and `createNode` at indices 0, 1 and the end, and a paste, into an F with hidden children only, and into one with a visible child that the index fits and does not fit; E1's exception for a layer moved in above an absolute child | unit |
| V127-A05 | Several updates in one gesture, in a row and in a wrapping F: a layer enters and another moves, in both sequences, and a layer leaves and comes back; the commit keeps the order of the last update | unit |
| V127-A06 | On random frames (hidden, absolute and rotated children, wrap) and random commands, the sequence of the participants equals main's drop, and where it equals L's, `children` is L but for E1's exception; the oracle is a copy of the old drop in the test | unit |
| V127-A07 | The tests of V-34, V-48, V-78 and V-124 to V-126 pass unchanged | unit |
| V127-A08 | `pnpm check` | CI |
| V127-A09 | Tier 1 of `docs/validation.md`: `test:v34-next-host`, `test:v78-auto-layout`, `test:v125-layout-components` and `test:m2-next-host` pass on the main PC in Chrome and Edge, or are NOT RUN with the reason | headed |

## 5. Record

- 2026-12-26: contract review r1 (`reviewer`), before implementation: NOT READY. The first text covered only edits in which every participant is a candidate, and the same fault remained for a nudge of one layer of two, an align and a group beside another layer. The rule was widened to E1 to E3, and the other findings were applied (V78-E2 amended, commands named, `moveNodes` index, gesture and index cases).
