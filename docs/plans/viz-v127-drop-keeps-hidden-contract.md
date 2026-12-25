# V-127 contract: moving every visible layer of an auto-layout frame leaves its hidden layers in place

Status: proposed 2026-12-26 (추천안 자동 채택). Full tier (user-visible behaviour of existing commands; no API or format change). Visualization-track item [V-127](d9-visualization-track.md#status-index), the limit [V-126](viz-v126-copied-layer-order-contract.md#3-out-of-scope) left open.

## 1. The fault

A frame F that existed before the edit, with `h` and `i` hidden:

| Command inside F | Before | After, on main |
| --- | --- | --- |
| nudge or drag of the only visible layer | `a h` | `h a` |
| nudge or drag of all visible layers | `a h b i` | `h i a b` |
| `groupNodes` or `addAutoLayout` on `a`, `b` | `a h b i` | `h i G` |

**Cause.** [V-34 section 4.1](viz-v34-auto-layout-contract.md#41-order-by-drop-v34-q3) takes the candidates out of `children` and puts each before the first remaining participant past its centre, else at the end. With no participant remaining there is nothing to compare with, so all go to the end, after the hidden children. V78-E2a has a special case for a frame with absolute children only.

## 2. The rule

**V127-E1.** When every participant of F is a candidate, hidden and absolute children keep their indices, and the candidates share out the indices that the candidates have in the list the command left. Their sequence is today's: in a row or column the one of that list, so `children` does not change at all; in a frame that wraps before and after the edit the one of their lines and centres (V78-E2).

This replaces V78-E2a's "with none remaining, the candidates take the place of the first of them". So with an absolute `z`, moving `a` and `b` of `a z b` keeps `a z b`, where main gives `a b z`. A node that enters an F without other participants stays at the index its command gave it, as V78-E2a already has it for a frame with absolute children; the editor's paste, drop and create give the end.

Unchanged: every edit that leaves a participant which is no candidate; candidates, seeds, sizes and the layout; V126-E1 and V125-D5.

## 3. Out of scope

One layer moved past another visible one goes directly before or after it, so it can still pass hidden layers between them (`a h b` with `a` dropped behind `b` gives `h b a`): the user reorders there, and either place of `h` is defensible.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V127-A01 | Nudge, `setFrames` and a committed drag gesture of the only visible layer and of all visible layers keep `children`, with hidden layers first, between and last, with and without an absolute child, on a frame, a component and a variant; one undo step or, with nothing changed, none | unit |
| V127-A02 | `groupNodes`, `addAutoLayout` and `ungroupNodes` on all visible layers of F: the new container, or the members, stay at the index the command gave, also with an absolute child | unit |
| V127-A03 | In a wrapping F, all visible layers moved so that two change lines take their new sequence, and the hidden layers keep their indices | unit |
| V127-A04 | A layer created in, pasted into and moved into (`order: 'drop'`) an F with hidden children only stays at the index of its command | unit |
| V127-A05 | The tests of V-34, V-48, V-78 and V-124 to V-126 pass; one that pins the replaced clause of V78-E2a changes only with a reference to V127-E1 | unit |
| V127-A06 | `pnpm check` | CI |
| V127-A07 | Tier 1 of `docs/validation.md`: `test:v34-next-host`, `test:v78-auto-layout`, `test:v125-layout-components` and `test:m2-next-host` pass on the main PC in Chrome and Edge, or are NOT RUN with the reason | headed |

## 5. Record
