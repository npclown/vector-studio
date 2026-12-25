# V-124 contract: auto layout inside component instances

Status: DRAFT 2026-12-25, independent review r1 NOT READY (applied by narrowing the scope, section 12), r2 pending; Full tier (product behaviour, the rules of earlier contracts). Planning only: this file is the contract, and each unit of section 9 is implemented in its own thread from it. Visualization-track item [V-124](d9-visualization-track.md#status-index), picked by the coordinator as the limit that [V-122](viz-v122-nested-instances-component-properties-contract.md#11-disclosures-and-backlog) left open, under the user's standing instruction of 2026-12-25 to keep going with the next step. Questions V124-Q1 to Q9 (section 10) are adopted as recommended under the user's instruction of 2026-12-24 (추천안 자동 채택, recommended option auto-adopted, 2026-12-25).

Owners: this file owns the layout step of an instance expansion, criteria V124-A01 to A12 and the units. The [V-34](viz-v34-auto-layout-contract.md), [V-78](viz-v78-auto-layout-options-contract.md), [M7](mvp-m7-symbols-contract.md), [V-37](viz-v37-variants-overrides-contract.md) and V-122 contracts stay in force except as section 2.2 lists. "Layout frame" means a `frame` with `autoLayout`. "Participant", "box", "seed" and "settle" are V-34's, "absolute", "limits" and "wrap" V-78's, "effective source", "holder" and "path key" V-122's.

## 1. What a person sees

When an instance hides or shows a layer of an auto-layout frame (a visibility override or a boolean property), changes a text that sizes itself (a text override or a text property), or swaps a nested component for one of another size, the layers beside it move as they would if the same change were made in the component: the gap of a hidden icon closes, a longer label pushes its neighbours, a row wraps again, and a frame that hugs grows or shrinks with them.

**What this item does not do (V124-Q1).** The instance's own box does not change, because a component cannot have auto layout itself today (V34-Q2): only frames inside it can. So a button whose label sits in an inner hugging frame shows that frame growing inside a box that stays, and the row that holds the button does not make room. A button that grows as a whole needs auto layout on the component and instances that follow their content. Section 11 records that as the next item, with the direction and the points its own contract must settle.

Also out of scope: overriding a layout field per instance (gap, padding, the sizing or limits of a layer); measuring an overridden text whose box no layout frame reads (V124-Q7); laying out again inside a resized instance at its scaled sizes (V124-Q5).

## 2. Starting point and changes to earlier rules

### 2.1 Starting point (main at 869fec33)

- **An expansion has no layout step.** `ExpansionCache` (`packages/editor-core/src/expansion.ts`) copies the source's descendants per direct child of the source (`expandSubtree`): overrides and property values first, in the source's space (`applyOverride`), then groups refit where a swapped nested instance changed size (`refitChanged`), then the scale map (`mapNode`, M7-Q4 (c): the content scales with the instance's size against its source's), then the mirror. At scale 1 without overrides the copies are the source's own node objects. A text is never measured there: the cache has no text layouter, and an overridden text keeps the source's frame.
- **The layout engine is separate from the edit draft.** `layoutFrame`, `settle` and the wrap and limit steps (`auto-layout.ts`) work on any `WritableTree` with a text layouter, and the expansion already builds such a tree (`localTree`). The pass that decides which frames lay out lives in `Draft.refit` (`draft.ts`), with the seeds of V-34 section 4.3, in one pending set with the group refit.
- **Only a `frame` takes `autoLayout`** (`autoLayoutOf`, V34-S1); a source's own box is never a layout frame, so no layout crosses two direct children of a source, and an instance's stored `frame` never depends on its content.
- **Reuse.** A recomputed expansion reuses each direct child's copies while that child's node objects, the scale, the mirror and its overrides are equal (`level`, M7-X4, V122-X4); the overrides carry the sizes V122-X2 reads for a swapped nested instance.
- **Who reads an expansion:** the projector, hit testing, visual bounds, the SVG and PDF writers, detach and the deletion rule, paste, and the per-command checks (`expansionFailure`). The editor holds one cache and one text layouter (`editor.ts`); helpers build a cache of their own without one when none is passed (`hit-test.ts`, `visual-bounds.ts`, `clipboard.ts`, `projector.ts`, `edits.ts`, `tools.ts`, `expandInstance`).
- **Fonts.** A change of the text layout generation re-projects the stale texts (`relayout`); stored frames stay until the next edit (V-34 section 4.4).

### 2.2 Changes to earlier rules

- V-34 section 4.4 and V78-E8 ("expansions copy the fields and lay nothing out"): replaced by section 3. Their sentence on a resized instance stays true (L7).
- V-122 section 11, first two entries (no layout inside an instance; nothing moves around a swapped nested instance): replaced by section 3 for layers inside layout frames.
- M7-X4 and V122-X4: the reuse key gains the text layout generation for copies that measured a text (L6). Nothing else joins the key (L8).
- M7-X3: the step never makes an expansion invalid (L7).
- `docs/requirements.md` (Symbols): U1 adds its sentence in the PR that makes it true.

## 3. The layout step of an expansion

- **V124-L1 place.** At every level of an expansion, for each direct child of the source, after the overrides and property values of that level are applied and before the scale map and the mirror, in the source's space. It uses the engine of V-34 section 3 and V-78 section 3 unchanged, so wrap, limits, absolute children, fill shares, hug and the settle step hold inside an instance as they do on a page. It replaces the group refit that runs there today and includes it (L4).
- **V124-L2 measured texts.** Before any frame lays out, a text with `autoWidth` or `autoHeight` whose runs this instance set (a text override or a text property, from any holder) takes its measured frame (`refitFrame`, as `Draft.refitText` does) when it is **in a flow**: visible after the overrides, not absolute, and a child of a layout frame directly or through groups whose members are all visible and not absolute. Every other text keeps the source's frame, as today (V124-Q7).
- **V124-L3 seeds.** A layout frame of the child's content is pending when, against the source's stored nodes, a child of it that is a participant before or after the overrides differs in `visible` or in the size of its box (a measured text, a nested instance whose size V122-X2 changed, a group or frame that the step changed). A group is pending when a child of it changed placement or `visible`. Absolute children, and children hidden before and after, seed nothing. Nothing else seeds: there are no candidates, no drop order and no float, and `children` keeps the source's order.
- **V124-L4 the pass.** Layout frames and groups form one pending set and are handled deepest first, each at most once, as in `Draft.refit`: a layout frame lays out with the inline settle of V-34 section 3.3, a group refits. A node whose own box changed makes its parent pending when the parent is a group, or is a layout frame and the node is in its flow. The absolute children of a frame whose size changed follow their constraints from the source's stored state to the final size (V78-P2). The pass ends because each node is handled once from the set.
- **V124-L5 nothing pending, nothing changed.** A frame that is not pending keeps the source's stored child frames, also where they disagree with its layout (V34-S4). An instance with no override, property value or swap that seeds a frame therefore shows exactly what it showed before V-124, and at scale 1 its copies stay the source's own objects.
- **V124-L6 text layouter and fonts.** From U2, every cache that serves drawing, hit testing, bounds, export, detach, paste or a check measures with the editor's text layouter, so all of them see one result; a helper that builds its own cache takes the layouter as an argument. Copies that measured a text are reused only within the text layout generation they were made in, and the editor's relayout re-projects the instances whose copies are dropped. Where no layouter exists (every cache in U1), a text that L2 or the settle would measure keeps its size and the rest of the step runs (V124-Q6).
- **V124-L7 scale, mirror, validity.** The scale map and then the mirror (V67-E4, V78-P3) apply to the laid-out copies, so a resized instance shows the scaled picture of the layout in the source's space (V124-Q5). Copies that the step changed are checked as mapped copies are (`validateNode`, the extension check). If one fails, the step's changes to that direct child are dropped and its copies stand as they were before the step, so a document that loaded before V-124 still loads (V124-Q8); a counter on the cache records it. The caps count as before.
- **V124-L8 reuse.** A direct child's copies stay a function of its node objects, the scale, the mirror and its overrides, plus the generation of L6, because the step never reads outside that child's subtree: a source's own box is no layout frame (2.1), and a nested instance's size comes from the overrides' `sizes`. The reuse rule of M7-X4 and V122-X4 therefore holds as it is, and an override change recomputes only the children it names.
- **V124-L9 readers.** The projector, hit testing (`instanceLayerAt`, `instanceLayerCorners`), bounds, the writers, detach, the deletion rule and a detached paste read the laid-out expansion and need no rule of their own. A detached instance's children are the laid-out copies.

### 3.1 The cases named in the assignment

| Case | Rule |
| --- | --- |
| Nested instances | Each level runs its own step on its folded overrides (L1), so a label changed through a path key moves the layers inside the button. A nested instance's box changes only by V122-X2 (a swap), which seeds the frame around it (L3) |
| An instance that was resized | The step runs in the source's space and the result scales as today (L7); inner frames do not lay out again at the scaled sizes |
| Absolute layers | Take no space and seed nothing; they follow their constraints when their frame changes size (L3, L4) |
| Wrap | Lines break again when a participant changed or the frame's width did (L1) |
| Minimum and maximum sizes | Clamp every size the step sets (L1) |
| An instance inside an auto-layout frame | Unchanged: its stored box does not depend on its content, so its parent is not laid out again by this item (section 1, section 11) |

## 4. Saved documents and format

- **No stored byte changes on load, and no format change.** The step is derived; nothing new is written, so no format revision is raised (V121-F4) and builds before U1 open every document a build after it saves.
- **Instances without a seed look the same** (L5): all existing fixtures and projections, and instances over frames whose stored child frames disagree with their layout.
- **Instances with a seed take the new look when opened (V124-Q4).** A document saved earlier in which an instance hides or shows a participant of a layout frame, replaces a self-sizing text in a flow, or swaps a nested component of another size inside a layout frame, shows the laid-out result from U1 on (texts are measured from U2 on). That is the repair this item is for; no switch keeps the old picture. Such documents date from V-37 (2026-11-12) at the earliest. A build before U1 draws the same document the old way.
- **A detach, a deletion of the component or a detached paste** of a seeded instance writes the laid-out frames, as it writes every expanded frame.
- **Loading never fails by the step** (L7).

## 5. Studio

No new control, command, query or code. The canvas, the instance's Layers list, its focus box, hit testing and export show the laid-out content.

## 6. Cost

- **What is paid where.** An instance without overrides, property values or swaps pays nothing: only a node the override step changed can seed (L3), and that step already runs only for instances that have them. A seeded instance pays one layout of its pending frames when its expansion is recomputed, and the cache keeps the result. A command that changes no instance and no source expands nothing, as today.
- **Counters (deterministic).** The cache counts the frames it laid out, the texts it measured and the steps it dropped (L7), read by tests as `computed` is today.
- **Timings**, with V34-Q8's method (30 untimed passes, then the lowest of five medians of five), V-34's fake layouter, the CI container, behind a `V124_COST=1` switch as V-78's are: (T1) one `expand` of a card instance (a plain card with a hugging row that holds a nested plain button instance whose own hugging row holds an icon instance and a label; 24 layers in all) on a document that differs from the cached one by one path-key text override on the label, at most 1 ms; (T2) `expand` of each of 1,000 instances of a plain chip component (a hugging row of icon, label and badge), each with its own text override, on a new cache, at most 150 ms in all. The bounds come from estimates (a layout of a few participants costs tens of microseconds beside the copy checks an override already pays), not from a measurement. A unit whose first measurement misses a bound stops and reports; it does not loosen the bound. Values, the command and the rule for rerunning it (whenever `expansion.ts` or `auto-layout.ts` changes) go to `docs/evidence/v124/`; no performance claim is made beyond them.

## 7. Fixtures and oracle

Fixtures live under `tests/fixtures/v124/` and use V-34's fake layouter (10 units a character, lines 20 high). Sources, all plain components: a card holding a hug row (icon, self-sizing label, badge) inside a hug column; a column with a fill-width `autoHeight` text; a wrapping row with a minimum width; a row with an absolute badge constrained `end`; a rotated participant; a label inside a group inside a row; a row inside a plain frame inside a row; a card holding a nested button instance in a row, with button variants of different sizes; the two sources of T1 and T2.

**The oracle is the component itself.** The expansion of an instance equals the source's subtree after the same change is made to the source by commands (hide or show the layer, set the text, swap the nested instance), then mapped by M7-X1 and mirrored. A few cases also state the numbers. The two sides legitimately differ, and the comparison leaves out, in these places: a text that the instance set and L2 does not measure (hidden, absolute, or under a plain frame or a group with such a member) is compared with the source's stored frame instead, and the generator gives it no layout frame that reads its box; the command side's drop order and float never apply, since the commands move nothing. Random runs (a seeded generator over these sources, overrides, property values, swaps, scales and flips) compare the two sides exactly; the generator makes only sources whose stored frames agree with their layout.

## 8. Acceptance criteria

| ID | Unit | Criterion | Evidence |
| --- | --- | --- | --- |
| V124-A01 | U1 | L3, L4: each seed alone (a participant hidden and shown, by override and by boolean property; a swapped nested instance of another size; a group member hidden) lays out its frame and the frames and groups above it, once each; a change that seeds nothing (an absolute child, a child hidden before and after, a colour override, a change under a plain frame) leaves the source's objects | unit |
| V124-A02 | U1 | The oracle of section 7 without a layouter (texts keep their size, L6): every fixture at scale 1, at a uniform and a non-uniform scale, and flipped; wrap, limits, absolute children, nested layout frames and nested instances included; 2,000 random runs | unit |
| V124-A03 | U1 | L5: an instance without a seed over a frame whose stored child frames disagree with its layout keeps them; every existing unit, projection and SwiftShader test passes unchanged, except tests that pin the old picture of a seeded instance, each named in the PR | unit, CI |
| V124-A04 | U1 | L7: a laid-out copy that the field rules or an extension's check refuse drops the step for its direct child only, the expansion stays valid and equal to the one before V-124 there, and the counter says so; `loadDocument` opens such a document | unit |
| V124-A05 | U1 | L8, section 6: an unseeded instance lays out nothing; one override change recomputes only the direct children it names; a command that touches no instance and no source expands nothing; timings T1 and T2 | unit, unit timing, `docs/evidence/v124/` |
| V124-A06 | U2 | L2 with the layouter: a longer and a shorter text, by override and by text property, on `autoWidth` and on fill-width `autoHeight` text, directly in a row and inside a group; a path-key text override inside a card's button; a text L2 leaves out keeps its frame; the oracle of section 7 with texts, 2,000 random runs | unit |
| V124-A07 | U2 | L6, L9: the canvas projection, hit testing, visual bounds, SVG, PDF, detach, the deletion rule and a detached paste give the same frames for a seeded instance with a measured text; no helper builds a cache without the layouter where the editor has one | unit |
| V124-A08 | U2 | L6 fonts: a generation change drops only copies that measured a text, the instance is drawn again with the new measure, and an instance without a measured text is not recomputed | unit |
| V124-A09 | U2 | In the studio: a boolean property hides a button's icon and the label moves up; a text property lengthens a label and its neighbour moves; the same inside a card through the Layers list; a hidden chip makes a wrapping row break again; undo each; save, reload, same picture | headed `test:v124-instance-layout`, Chrome and Edge |
| V124-A10 | all | `pnpm check`, `pnpm build`, `pnpm test:unit` and CI pass; the headed suites of V-34, V-37, V-78 and V-122 pass on the main PC in Chrome and Edge, or are NOT RUN with the reason; an independent review of each unit's diff | CI, PC, review record |
| V124-A11 | U1 | `docs/requirements.md` (Symbols) says that layers inside an instance are laid out again, and names what section 1 says it does not do | diff |
| V124-A12 | U2 | The track row says Done with the PR links, and section 12 holds each unit's record | diff |

## 9. Units

Each unit is one PR that merges on its own, in this order, each in a new thread; U2 starts after U1 is merged. Neither changes the format, a public type, a command or a code.

| Unit | Content |
| --- | --- |
| U1 | editor-core: the step in the expansion (L1, L3 to L5, L7, L8) with no layouter in any cache, so texts keep their size and every reader agrees; counters, fixtures, the oracle, timings; the requirements sentence. After U1 a hidden layer's gap closes and a swapped nested instance moves its neighbours |
| U2 | The text layouter in every cache (L2, L6), the generation rule, the readers (L9), the headed spec, the track row. After U2 a changed text moves its neighbours |

## 10. Questions (adopted as recommended, 2026-12-25, 추천안 자동 채택)

Each lists the recommended and adopted option first.

- **V124-Q1 scope.** (a) This item lays out again inside an instance and leaves the instance's box; auto layout on a component, with instances that follow their content, is the next item with its own contract (section 11). (b) Both in one contract: the first review found seven blocking points in that second half and none in the first, so one contract would hold the repair back. (c) Never: a button could not grow with its label.
- **V124-Q2 where results live.** (a) Derived in the expansion, as all instance content is. (b) Stored per instance: large documents and a second truth.
- **V124-Q3 which frames lay out.** (a) Only seeded ones, as V-34's pass. (b) Every layout frame of every expansion: changes pictures where stored frames disagree, and costs every instance.
- **V124-Q4 earlier documents with a seeded instance.** (a) They take the new look when opened. (b) A marker in the document keeps the old look: a second behaviour to keep for a picture that was a known limit. (c) A marker per instance.
- **V124-Q5 a resized instance.** (a) The step runs in the source's space and the result scales: no earlier picture of an unseeded instance changes. (b) Lay out inner frames at the scaled sizes: changes every resized instance that holds a layout frame.
- **V124-Q6 no text layouter.** (a) Texts keep their size and the rest runs. (b) Fail: a document that loaded before would stop loading. (c) Skip the whole step: the canvas and a helper without a layouter would disagree about a hidden layer.
- **V124-Q7 an overridden text whose box no layout frame reads.** (a) Not measured, as today: its picture, box and hits stay. (b) Measured everywhere: changes earlier documents for no layout gain.
- **V124-Q8 a laid-out copy that fails a check.** (a) Drop the step for that part and keep the earlier copies. (b) An invalid expansion: a document that loaded before could stop loading.
- **V124-Q9 cost evidence.** (a) Counters for what must not run, and absolute bounds for two cases. (b) Timings only: they do not show work that should not happen at all.

## 11. Disclosures, and the next item

- An earlier document with a seeded instance changes its picture when opened in a build with U1, and again for texts with U2 (section 4).
- The instance's own box does not follow its content, and neither does the frame that holds the instance (section 1).
- A resized instance scales the laid-out content; its inner frames do not wrap or share space again at the new size (Q5).
- An overridden text that no layout frame reads keeps the source's box (Q7).
- A font that loads later changes the measured texts of an expansion without any edit (L6); stored frames are not involved.
- An instance cannot override gap, padding or a layer's sizing.
- Cost beyond T1 and T2 is not bounded: a source edit still re-expands every instance that reaches it (V-122 section 11).

**Next item: layout components (not part of this contract, no rule here binds it).** Direction from the first draft: a `symbol` takes `autoLayout`; an instance of such a component is laid out in its box in place of being scaled; an instance may hug, with its stored size kept by the edit pass as a self-sizing text's is; two format revisions. Its contract must settle what review r1 found open: (1) detach, the deletion rule and a detached paste keeping the picture (sizing per axis, whose limits, the root under a flip, a nested copy in a scaled instance); (2) fill children staying inert on an axis that both the instance and the component hug; (3) one order of measuring over frames, instances and sources, also when a component's size comes from its parent frame; (4) the cycle, depth and cap checks before any measuring; (5) when a nested hugging copy is measured; (6) the cache key once a layout crosses a source's direct children and reads nested sources; (7) the scale tool (V108-E7, E8) on a hugging instance; and the smaller points on empty content, an instance's own limits, constraints, `fill` kept by the commands, inert `hug`, removing auto layout, nested swaps, a missing layouter inside an edit, and a set's box.

## 12. Record

- Contract drafted 2026-12-25 in the cloud at main `869fec33`; no product code. Read for it: `expansion.ts`, `auto-layout.ts`, `draft.ts` (the pass), `symbols.ts`, `variants.ts`, `edits.ts` (`createSymbol`), `format-revision.ts`, `layout-model.ts`. Not read in depth: the projector's relayout path and the SVG and PDF writers; U2 confirms L6 and L9 there first.
- Contract review r1 (2026-12-25, fresh `reviewer`, at 0082f6d, the first draft with both halves): NOT READY, seven blocking findings, all in the half on layout components (detach changes the picture; fixed axes wake fill children that the component keeps inert; the measuring order is not well founded when a component fills its parent; measuring ran before the cycle and cap checks; when a nested hugging copy is measured; the cache key; the scale tool). It found the layout step itself close, the starting point true to the code, and the format plan right. Applied by V124-Q1: the layout-component half left this contract and its findings are the list of section 11. Of the thirteen should-fix findings, those on the step are applied: the oracle's legitimate differences and texts inside groups (section 7, L2), groups in the one pending set (L3, L4), loading (L7, Q8), the timing cases defined and their rerun rule (section 6), the helper list (2.1), `refitFrame`'s anchor (L2). The others concern layout components and are in section 11.
