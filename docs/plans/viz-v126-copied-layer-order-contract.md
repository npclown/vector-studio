# V-126 contract: a copied auto-layout frame keeps the order of its layers

Status: DONE 2026-12-26 ([#710](https://github.com/npclown/vector-studio/pull/710)), approved 2026-12-26 (추천안 자동 채택). Full tier (user-visible behaviour of existing commands; no API or format change). Visualization-track item [V-126](d9-visualization-track.md#status-index), a fault found during [V-125 U2](viz-v125-layout-components-contract.md#15-record).

## 1. The fault

Reproduced at `46cda0ba` with a row `f` whose `children` are `a`, `h` (hidden), `b`, `i` (hidden):

| Command | Order of the result |
| --- | --- |
| `duplicateNodes`, `paste` of `f`, as a frame or a component | `h i a b` (wrong) |
| `addAutoLayout` on `a`, `h`, `b`, which wraps them in a new frame | `h a b` (wrong) |
| `duplicatePage`, `createSymbol`, `detachInstances`, paste of an instance into another document | `a h b i` |

`children` is the paint order and the layer list's order, so a hidden layer that is shown again in the copy sits in another place of the row, and under other layers than in the original.

**Cause.** [V-34 section 4.1](viz-v34-auto-layout-contract.md#41-order-by-drop-v34-q3) makes every node that is new to an auto-layout frame F a drop candidate. When the edit creates F too, all its children are new to it. The draft takes the visible ones out of the list and, with no visible child left to compare with, puts them back after the hidden ones, which stay in `children`. V78-E2a exempts a copied F only when it has absolute children, and V125-D5 exempts the copies of a detach.

## 2. The rule

**V126-E1.** The children of an auto-layout frame or component that the edit itself creates are never drop candidates: F keeps the `children` list the command gave it. F did not exist before the edit, so there is no order to drop into. This covers a duplicated, pasted or wrapping F, at any depth of a copied subtree, and replaces V78-E2a's exemption with its condition on absolute children. "Creates" means that `placementBase` does not hold F, as all of V-34 section 4.3 is judged, so a copy made in a gesture keeps its order at the commit too, and a layer moved into it later in that gesture keeps the place the update gave it.

A frame that takes the place of an instance has the instance's ID, so it existed before and this rule does not cover it. V125-D5 does, for every copy a detach makes, so V78-E2a's clause for instances goes too. One gesture that detaches an instance and then moves one of the copies makes that copy a candidate at its commit, now also beside an absolute child; no tool of the editor does this.

Unchanged: a copy put into an F that existed before is a candidate; V125-D5; the order, places and sizes of the visible layers of every copy (with all of them moving, the old rule kept their order too); seeds and the layout pass; stored documents, whose orders are not repaired, since a changed order cannot be told from a chosen one.

## 3. Out of scope

In an F that existed before, the same reordering remains whenever no visible child of F is left outside the moved, grouped or wrapped ones, because V-34 then puts them at the end of `children`: a nudge or drag of the only visible child (`a h` becomes `h a`) or of all of them, and `groupNodes` or `addAutoLayout` on all of them inside F (`h i Group`). These are drops into an existing order, not copies; taken up by [V-127](viz-v127-drop-keeps-hidden-contract.md).

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V126-A01 | Duplicate and paste of F with hidden layers first, between and last keep the order, for a frame, a component and a variant, with and without wrap and absolute children, and for an F nested in a copied frame; the visible layers' frames equal the original's (unrotated fixtures); each is one undo step. The same for a duplicate made in a gesture, after the update and after the commit, and a layer moved into the new F in that gesture keeps its place at the commit | unit |
| V126-A02 | `addAutoLayout` around several layers, some hidden, keeps the inferred order, which sorts all of them by position: `a h b` stays, and with `i` left of `h` the order is `a i h b` | unit |
| V126-A03 | `duplicatePage`, `createSymbol` on F, `detachInstances`, deleting the component, and a paste of an instance into another document keep the order (regression cases that pass before the change; the last three are V125-D5's), also of an auto-layout frame nested in the detached instance | unit |
| V126-A04 | A copy dropped into an existing F is still placed by its centre (its index in the test since [V-127](viz-v127-drop-keeps-hidden-contract.md#2-the-rule): directly after its original); the tests of V-34, V-78, V-124 and V-125 pass unchanged | unit |
| V126-A05 | `pnpm check` | CI |
| V126-A06 | Tier 1 of `docs/validation.md`: `test:v34-next-host`, `test:v78-auto-layout`, `test:v125-layout-components` and `test:m2-next-host` pass on the main PC in Chrome and Edge, or are NOT RUN with the reason. No new headed case: the unit cases run the editor's own commands | headed |

## 5. Record

- 2026-12-26: contract review r1 (`reviewer`) of the text before implementation: READY WITH FOLLOW-UPS, one of them blocking (the headed run may not be waived), all applied: A06, the limits in section 3, detach and gestures in E1, the cases of A01 to A03.
- 2026-12-26: implemented in [#710](https://github.com/npclown/vector-studio/pull/710) (`Draft.refit`). A01 to A04: `tests/unit/v126-copied-layer-order.test.ts` passes, and 22 of its first 46 cases fail with the old rule. In the cloud container (Linux, Node 22.24) at `5a06e8b0` `vitest run` gave 9,657 passed, 12 skipped and 1 failed: `p3-b0r-identity`, whose pinned digest depends on the Node version and which passes there on Node 24.24. Typecheck, lint, format and boundaries pass.
- 2026-12-26: diff review r1 (`reviewer`) at `5a06e8b0`: READY WITH FOLLOW-UPS, none blocking, applied: this record, the gesture limit in section 2, a detach beside an absolute child and a paste of a nested row in the tests.
- A06, 2026-12-26 at `7e96baa9` on the main PC, headed Chrome and Edge: 24 passed, 0 failed, no repeats (per browser `test:v34-next-host` 1, `test:v78-auto-layout` 3, `test:v125-layout-components` 2, `test:m2-next-host` 6). A document made on `46cda0ba` with a hidden second layer in a frame and in a component opens with the same picture and stored bytes, and its duplicates and pasted copies keep the order, where `46cda0ba` puts the hidden layer first.
