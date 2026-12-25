# V-124 contract: auto layout inside component instances

Status: DRAFT 2026-12-25, independent review pending (record in section 13), Full tier (document format, product behaviour, the rules of earlier contracts). Planning only: this file is the contract, and each unit of section 10 is implemented in its own thread from it. Visualization-track item [V-124](d9-visualization-track.md#status-index), picked by the coordinator as the limit that [V-122](viz-v122-nested-instances-component-properties-contract.md#11-disclosures-and-backlog) left open, under the user's standing instruction of 2026-12-25 to keep going with the next step. Questions V124-Q1 to Q14 (section 11) are adopted as recommended under the user's instruction of 2026-12-24 (추천안 자동 채택, recommended option auto-adopted, 2026-12-25).

Owners: this file owns the layout step of an instance expansion, auto layout on a component, the `hug` sizing of an instance, criteria V124-A01 to A18 and the units. The [V-34](viz-v34-auto-layout-contract.md), [V-78](viz-v78-auto-layout-options-contract.md), [M7](mvp-m7-symbols-contract.md), [V-37](viz-v37-variants-overrides-contract.md) and V-122 contracts stay in force except as section 2.2 lists. "Layout frame" means a node with `autoLayout`: a `frame` today, and a `symbol` from unit U2. "Plain component" means a source without `autoLayout`, "layout component" one with it. "Participant", "box", "main", "cross", "seed" and "settle" are V-34's, "absolute", "limits" and "wrap" V-78's, "effective source", "holder" and "path key" V-122's.

## 1. What a person sees

1. **Layers close up and make room inside an instance (part A).** When an instance hides a layer of an auto-layout frame (a visibility override or a boolean property), changes a text that sizes itself (a text override or a text property), or swaps a nested component for one of another size, the layers beside it move as they would in the component itself: the gap of a hidden icon closes, and a longer label pushes its neighbours.
2. **A component can have auto layout itself, and its instances follow their content (part B).** A component takes auto layout as a frame does. Its instance is as large as its content: a button grows with its label, and the row that holds the button makes room. An instance resized by hand keeps that size, and its content is laid out in it (a filling label stretches, the padding stays) in place of being scaled.

Out of scope: overriding a layout field per instance (gap, padding, the sizing or limits of a layer); auto layout on a `symbolSet`; measuring an overridden text that is not in the flow of a layout frame; instances of plain components following their component's size; baseline alignment and canvas handles (V-34's backlog).

## 2. Starting point and changes to earlier rules

### 2.1 Starting point (main at 869fec33)

- **An expansion has no layout step.** `ExpansionCache` (`packages/editor-core/src/expansion.ts`) copies the source's descendants per direct child (`expandSubtree`): overrides and property values first, in the source's space (`applyOverride`), then groups refit where a swapped nested instance changed size, then the scale map (`mapNode`, M7-Q4 (c): the content scales with the instance's size against its source's), then the mirror. At scale 1 without overrides the copies are the source's own node objects. A text is never measured there: the cache has no text layouter, and an overridden text keeps the source's frame.
- **The layout engine is separate from the edit draft.** `layoutFrame`, `settle` and the wrap and limit steps (`auto-layout.ts`) work on any `WritableTree` with a text layouter, and the expansion already builds such a tree (`localTree`). The pass that decides which frames lay out lives in `Draft.refit` (`draft.ts`), with the seeds of V-34 section 4.3.
- **Only a `frame` takes `autoLayout`** (`autoLayoutOf`, V34-S1, V34-Q2); `createSymbol` on a layout frame drops it, and `hug` is refused on every other node (`parse.ts`, V34-S3). So a component's own box never follows its content, and neither does an instance's.
- **An instance's size is stored** in its `frame` and is independent of its source: a fill share sets the frame and nothing else (`resizeFill`), `retarget` gives an unresized instance (size equal to its source's) the target's size, and V122-X2 does the same for a swapped nested instance.
- **Who reads an expansion:** the projector, hit testing, visual bounds, the SVG and PDF writers, detach and the deletion rule, paste, and the per-command checks (`expansionFailure`, which walks every page instance of a document that has one). The editor holds one cache and one text layouter (`editor.ts`); several helpers build a cache of their own without one (`visual-bounds.ts`, `clipboard.ts`, `projector.ts`, `edits.ts`, `tools.ts`).
- **Fonts.** A change of the text layout generation re-projects the stale texts (`relayout`); stored frames stay until the next edit (V-34 section 4.4).

### 2.2 Changes to earlier rules

- V-34 section 4.4 and V78-E8 ("expansions copy the fields and lay nothing out"), V-122 section 11 (first two entries): replaced by section 3.
- V34-S1, V34-S3, V34-Q2, V-34 section 4.2 (`createSymbol`, detach), section 5 (`addAutoLayout` rule 1) and section 6: a `symbol` takes `autoLayout` and `hug`, and an `instance` takes `hug` (section 4).
- M7-X1 (M7-Q4 (c)): an instance of a layout component is laid out in its box and not scaled (V124-X1). Instances of plain components keep M7-X1.
- V122-X2 (size of a swapped nested instance) and `retarget`'s unresized rule: an axis that hugs takes the content size (V124-N1, C3).
- V122-X4: the cache key gains the text layout generation (V124-L6).
- `docs/requirements.md` (Containers, Symbols): U1 and U3 each add their sentence in the PR that makes it true.

## 3. Part A: the layout step of an expansion

- **V124-L1 place.** At every level of an expansion, after the overrides and property values of that level are applied and before the scale map and the mirror, in the source's space. It uses the engine of V-34 section 3 and V-78 section 3 unchanged, so wrap, limits, absolute children, fill shares, hug and the settle step hold inside an instance as they do on a page.
- **V124-L2 measured participants.** Before any frame lays out, two kinds of node take a measured size, top-left kept (`refitFrame`, `anchoredResize`): (a) a text with `autoWidth` or `autoHeight` that is a participant of a layout frame and whose runs this instance set (a text override or a text property, from any holder); (b) a nested instance whose size V122-X2 or V124-N1 changes. A text elsewhere keeps the source's frame, as today (V124-Q13).
- **V124-L3 seeds.** A layout frame of the level's content is pending when, against the source's stored nodes, a child that is a participant before or after differs in `visible` or in the size of its box, or when the frame's own size differs (V124-X1, a fill share, a nested layout frame that changed). Absolute and hidden children seed nothing by their size (V78-E1). Nothing else seeds: there are no candidates, no drop order and no float, and `children` keeps the source's order.
- **V124-L4 the pass.** Pending frames lay out deepest first, each at most once from the pending set, with the inline settle of V-34 section 3.3. A frame whose own box changed makes its parent pending when that is a layout frame and the frame is in its flow, and refits its parent when that is a group; the absolute children of a frame whose size changed follow their constraints from the source's stored state to the final size (V78-P2). The pass ends because each node is pending once.
- **V124-L5 nothing pending, nothing changed.** A frame that is not pending keeps the source's stored child frames, also where they disagree with its layout (V34-S4). An instance with no override, property value or swap that changes a participant therefore shows exactly what it showed before V-124, and at scale 1 its copies stay the source's own objects.
- **V124-L6 text layouter and fonts.** Every cache that serves drawing, hit testing, bounds, export, detach, paste or a check uses the editor's text layouter, so all of them see one result; a helper that builds its own cache takes the layouter as an argument. A result that measured a text is kept only for the text layout generation it was made in, and the editor's relayout re-projects the instances whose result is dropped. Where no layouter exists, a text that L2 or the settle would measure keeps its size and the rest of the step runs (V124-Q10); an expansion never fails for a missing layouter.
- **V124-L7 scale, mirror, validity.** For a plain component the scale map and then the mirror (V67-E4, V78-P3) apply to the laid-out copies, so a resized instance shows the scaled picture of the layout in the source's space (V124-Q6). Copies that the step changed are checked as mapped copies are (M7-X3, `editor.invalid-expansion` naming the layer). The caps count as before.
- **V124-L8 readers.** The projector, hit testing (`instanceLayerAt`, `instanceLayerCorners`), bounds, the writers, detach, the deletion rule and a detached paste read the laid-out expansion and need no rule of their own. A detached instance's children are therefore the laid-out copies, and the detached frame projects as the instance did (M7-Q7).

## 4. Part B: layout components and instances that hug

### 4.1 The component

- **V124-S1.** A `symbol` may carry `autoLayout`, with V-34's and V-78's keys and limits, and `hug` on an axis while it has it. A `symbolSet` still refuses both; each variant carries its own, and a set follows its variants' boxes as it does today. Everything V-34 and V-78 say of an auto-layout frame holds for a layout component: the pass in the draft, its children's `fill`, `layoutPosition` and `layoutLimits`, `setLayout`, `removeAutoLayout`, and `addAutoLayout` rule 1, which now reads "frames or components" (so Shift+A on a selected component gives it auto layout and no longer wraps it in a frame).
- **V124-S2.** `createSymbol` on a single layout frame keeps `autoLayout` and its hug axes. Detaching an instance of a layout component gives the frame the source's `autoLayout`; the frame keeps the instance's `layoutSizing` with `hug` as it is, and the instance's `layoutLimits`, or the source's where the instance has none. The deletion rule and a detached paste follow.

### 4.2 The instance

- **V124-S3 `hug` on an instance.** `layoutSizing` may hold `hug` on an axis of an `instance`. It is **in effect** when the instance's effective source is a layout component, and otherwise stored and inert (the axis acts as fixed), as `fill` is outside a layout frame; no load rule ties it to the source.
- **V124-X1 content in a box.** The content of an instance of a layout component is its source's children, after overrides and property values, laid out by the source's `autoLayout` in a box of the instance's size with both axes taken as fixed and the source's own limits not applied. Nothing is scaled, whatever the two sizes are. The root is pending when the instance's size differs from the source's or a child seeds it (L3); otherwise L5 holds. The root's absolute children follow their constraints from the source's size to the instance's. The mirror applies last. A nested instance copy is such a box too: its size after the level's own step and scale map.
- **V124-X2 content size.** The content size of an instance is what the same root layout gives when, per axis, a hug axis in effect is left to the source's own sizing and limits (the source hugs: its content; otherwise the source's stored size) and any other axis is the instance's size. A hug height under a given width is measured at that width, as a text's is.
- **V124-P1 the stored size.** The instance's `frame` stays the truth for everything outside its content. The draft's pass treats an instance with a hug axis in effect as V-34 treats a self-sizing text: it sets the frame to the content size, top-left kept, and the instance then counts as a participant whose box changed. An expansion never changes an instance's size, so a stored size that disagrees (a font that loaded later) shows the content aligned in the stored box until the next edit that measures it.
- **V124-P2 what measures an instance.** In a command or gesture update: the instance is new; its `symbol`, `overrides`, `textOverrides`, `properties`, `layoutSizing` or size changed; a fill share gave it a size (then its other axis is measured again in the settle); or a node object changed in a source it reaches, in one step or several, on any page or inside any source. Instances inside sources are measured before the instances of those sources, in the order of stored references, which is finite by V122-S2. Each instance is measured at most once from the pending set. Loading, undo and redo take stored frames as they are.
- **V124-P3 hand resize.** V-34 section 4.2 holds: a hug axis whose size a command changed becomes `fixed`, in the same step; `setLayout` puts `hug` back.
- **V124-P4 one measure for equal instances.** Instances of one source that have no override, property value or swap and the same given sizes share one content size per state of the source, so a component with many plain instances is measured once per edit.
- **V124-C1 new instances.** `createInstance` of a layout component, by any route (command, Components list, paste as instance), gives the instance `hug` on both axes and its content size.
- **V124-C2 a component that gains auto layout.** `addAutoLayout` on a component gives `hug` on both axes to each of its instances in the document whose size equals the component's before the command, in the same undo step. Other instances keep their size and show the content laid out in it. `removeAutoLayout` changes no instance: its `hug` turns inert and the content scales again from sizes that are equal at that moment.
- **V124-C3 swap and variant.** In `swapInstance`, `setInstanceVariant` and a `symbol` override, an axis that hugs in effect before or after counts as unresized: after the change it takes the content size when the new source is a layout component (and gains `hug` when it had none and the instance was unresized), and the target's size otherwise, as today.
- **V124-N1 nested instances.** Inside an expansion a nested instance copy with a hug axis in effect is measured by X2 from its effective source and folded overrides (L2 (b)), which replaces V122-X2's size rule for that axis; its content is then laid out in its final box (X1). So a label changed through a path key grows the button and moves the card's layers, and the outer instance's own stored size follows by P1 when it hugs.

### 4.3 The cases named in the assignment

| Case | Rule |
| --- | --- |
| Nested instances | Each level runs its own step (L1); a nested copy is measured from below (N1) and laid out in its box (X1); the outer stored size follows (P1, P2) |
| An instance that was resized | Plain component: the step runs in the source's space and the result scales as today (L7). Layout component: the content is laid out in the box, nothing scales, and the resized axis is `fixed` (X1, P3) |
| Absolute layers | Take no space and seed nothing; they follow their constraints when their frame changes size (L3, L4, X1) |
| Wrap | Lines break again when a participant or the frame's width changed (L1); a resized instance of a layout component wraps again, one of a plain component does not (L7) |
| Minimum and maximum sizes | Clamp every size the step sets (L1); the component's own limits bound the content size (X2) but not a box given by hand or by a parent (X1) |
| An instance inside an auto-layout frame | A participant as before: `fill` gives it a box, `hug` measures it, and its frame change seeds the parent (P1, P2) |

## 5. Saved documents and format

- **No stored byte changes on load.** The step is derived. A document is rewritten only by edits, and an edit that measures an instance writes that instance's frame as any layout write.
- **Instances without a seed look the same** (L5): all existing fixtures and projections, and instances over frames whose stored child frames disagree with their layout.
- **Instances with a seed take the new look when opened (V124-Q4).** A document saved earlier in which an instance hides or shows a participant of a layout frame, replaces a self-sizing text there, or swaps a nested component of another size, shows the laid-out result from U1 on. That is the repair this item is for; no switch keeps the old picture. Such documents date from V-37 (2026-11-12) at the earliest. A build before U1 draws the same document the old way and refuses nothing, since part A writes nothing new.
- **Part A raises no format revision.** Part B raises two (V121-F4), each in the PR of its unit with its `REVISION_RULES` entry and the three tests of F4, taking the next free number (5 and 6 if nothing lands between): U2 "component auto layout", `uses` true when a `symbol` has `autoLayout`; U3 "instance hug", true when an `instance` has `hug` on an axis. `schemaVersion` stays 8, the canonical key order is unchanged (the fields exist), and a document without them carries no new marker. Clipboard fragments carry the fields as they carry them for frames; an older build refuses such a fragment, losing nothing.
- A build before U2 answers "saved by a newer version" for a document with a layout component and keeps it. The editor on the PC is not rolled back below a merged unit while documents using it exist.

## 6. Studio (`ui`, next-host)

- **U1:** no new control. The canvas, the instance's Layers list and its focus box show the laid-out content.
- **U2:** the "Auto layout" section, the "Resizing" selects with Hug, the context menu entries and Shift+A act on a selected component as on a frame. Fields follow V-62 and V-92.
- **U4:** the "Resizing" selects offer **Hug** for an instance whose component has auto layout, also for an instance inside an entered component; a hand resize shows Fixed (P3). Nothing is offered for a layer reached through a path key.

## 7. Cost

- **What is paid where.** An instance without overrides pays nothing new in part A: only an overridden node can seed (L3), and the override step already runs only for those instances. A seeded instance pays one layout of its pending frames when its expansion is recomputed, and the cache keeps the result (V122-X4). In part B a command that changes neither an instance nor a node inside a source measures nothing; an edit inside a component measures the instances that reach it and writes those whose size changed, beside the re-expansion that such an edit already causes (V-122 section 11).
- **Counters (deterministic).** Tests read counters of layouts and measures on the cache, as `computed` is read today (V124-A09).
- **Timings.** Bounds, with V34-Q8's method (30 untimed passes, then the lowest of five medians of five) and behind a `V124_COST=1` switch as V-78's are, in the CI container: (T1) re-expanding one card instance of three nested levels and 24 layers after one override change, at most 1 ms; (T2) the first expansion of 1,000 button instances that each override the label, at most 150 ms; (T3) one command that changes the label inside a layout component with 100 hugging instances in 10 rows, each with its own label override, at most 16 ms, and with 1,000 in 100 rows at most 160 ms; (T4) the same with 1,000 instances without overrides at most 40 ms (P4). The bounds come from estimates (a layout of a few participants costs tens of microseconds beside the copy checks an override already pays), not from a measurement. A unit whose first measurement misses a bound stops and reports; it does not loosen the bound. Values go to `docs/evidence/v124/`, and no performance claim is made beyond them.
- **Disclosed.** A component with thousands of hugging instances that each hold overrides is slow to edit, live on every gesture update (V124-Q14). Sharing one expansion between equal instances is backlog.

## 8. Fixtures and oracle

Fixtures live under `tests/fixtures/v124/` and use V-34's fake layouter (10 units a character, lines 20 high). Sources: a plain card holding a hug row (icon, self-sizing label, badge), a column with a fill-width `autoHeight` text, a wrapping row with a minimum width, a row with an absolute badge constrained `end`, a rotated participant, a group inside a row; a layout button (hug both axes) and a layout card that holds it; variants of the button of different sizes.

**The oracle is the component itself.** For part A, the expansion of an instance equals the source's subtree after the same change is made to the source by commands (hide the layer, set the text, swap the nested instance), mapped by M7-X1; a few cases also state the numbers. For part B, the content in a box of size S equals the component's children after the component is set to S with fixed sizing, and the content size equals the component's size after the same changes under its own sizing. Random runs (a seeded generator over these sources, overrides, property values, swaps, sizes and flips) compare the two sides exactly; the generator makes only sources whose stored frames agree with their layout.

## 9. Acceptance criteria

| ID | Unit | Criterion | Evidence |
| --- | --- | --- | --- |
| V124-A01 | U1 | L2, L3: each seed alone (hidden and shown participant by override and by boolean property, a longer and a shorter text by override and by text property on `autoWidth` and on `autoHeight` fill text, a swapped nested instance of another size) lays out its frame and the frames above it; a change that seeds nothing (an absolute or hidden child, a text in a group, a colour override) leaves the source's objects | unit |
| V124-A02 | U1 | The oracle of section 8 for part A on every fixture, at scale 1, at a uniform and a non-uniform scale, and flipped; wrap, limits, absolute children and nested layout frames included; 2,000 random runs | unit |
| V124-A03 | U1 | L5: an instance without a seed over a frame whose stored child frames disagree with its layout keeps them; every existing unit, projection and SwiftShader test passes unchanged, except tests that pin the old picture of a seeded instance, each named in the PR | unit, CI |
| V124-A04 | U1 | L6: the canvas, hit testing, visual bounds, SVG, PDF, detach and a detached paste give the same frames for a seeded instance; without a layouter the text keeps its size and the gap of a hidden layer still closes; a generation change drops only results that measured a text, and the instance is drawn again | unit |
| V124-A05 | U1 | L7, L8: a copy the step makes invalid answers `editor.invalid-expansion` with the layer's path key; a detached seeded instance projects as the instance did; nested levels (a path-key text override inside a card's button moves the card's layers) | unit |
| V124-A06 | U2 | S1, S2: model round trip and refusals for `autoLayout` and `hug` on a `symbol` and on a `symbolSet`; every V-34 and V-78 command and pass case repeated on a component; `createSymbol` keeps the fields; Shift+A on a component; the F4 tests of the revision | unit |
| V124-A07 | U2 | X1: the oracle of section 8 for a box, for instance sizes below, equal to and above the component's, with fill children, wrap, limits, absolute children, a flip, and a nested layout button inside a scaled plain card; nothing is scaled | unit |
| V124-A08 | U3 | S3, X2, P1 to P3, C1 to C3, N1: the content-size oracle; a new instance hugs; an override, a property value, a variant and an edit of the component each resize every hugging instance that reaches it, on other pages and inside other components, in one undo step; the parent row reflows; a fill width with a hug height; a hand resize turns the axis fixed and `setLayout` restores it; `addAutoLayout` on a component with resized and unresized instances; detach (S2); inert `hug` on an instance of a plain component; the F4 tests; 2,000 random runs | unit |
| V124-A09 | U1, U3 | Counters: an unseeded instance runs no layout; one override change lays out that instance only and reuses its unchanged child subtrees; a command that touches no instance and no source measures nothing; P4's single measure | unit |
| V124-A10 | U1, U3 | The timings T1, T2 (U1) and T3, T4 (U3) of section 7 | unit timing, `docs/evidence/v124/` |
| V124-A11 | U2, U4 | Panel models: the sections for a component, Hug for an instance of a layout component and not for another, the mixed state, one command per edit, V-62's name test | unit (ui) |
| V124-A12 | U1 | In the studio: a boolean property hides a button's icon and the label moves up; a text property lengthens a label and its neighbour moves; the same inside a card through the Layers list; undo each | headed `test:v124-instance-layout`, Chrome and Edge |
| V124-A13 | U2 | In the studio: Shift+A on a component, its gap changed, an instance stretched by hand lays out and does not scale | the same headed spec |
| V124-A14 | U4 | In the studio: a label typed in a text property grows the button and the row beside it; Hug put back after a hand resize; the component's label edited while two pages hold instances; save, reload, same picture | the same headed spec |
| V124-A15 | all | `pnpm check`, `pnpm build`, `pnpm test:unit` and CI pass; the headed suites of V-34, V-37, V-78 and V-122 pass on the main PC in Chrome and Edge, or are NOT RUN with the reason | CI, PC |
| V124-A16 | all | Each unit: an independent review of the diff; `docs/host-api.md` and the export lists name what the unit made public | review record |
| V124-A17 | U1, U3 | `docs/requirements.md` gains the sentence the unit makes true | diff |
| V124-A18 | U4 | The track row says Done with the PR links, and section 13 holds each unit's record | diff |

## 10. Units

Each unit is one PR that merges on its own, in this order, each in a new thread; a later unit starts after the one before is merged. U2 to U4 are useful only together, and U1 stands alone.

| Unit | Content | Format |
| --- | --- | --- |
| U1 | Part A whole: the step in the expansion (L1 to L8), the layouter in every cache, the generation key, counters, fixtures, timings T1 and T2, the headed spec's first cases, the requirements sentence | none |
| U2 | Layout components: model (S1), the draft's pass and the layout commands on a `symbol`, `createSymbol` (S2), content in a box (X1), the panel for a component, headed cases | revision "component auto layout" |
| U3 | Instances that hug: model (S3), content size (X2), the pass (P1 to P4), commands (C1 to C3), nested (N1), detach (S2), timings T3 and T4, the requirements sentence | revision "instance hug" |
| U4 | Studio: Hug for instances, the remaining headed cases, the track row | none |

Between U2 and U3 an instance of a layout component is a fixed box with laid-out content; documents made then stay valid and their instances gain `hug` only by `setLayout` or C2.

## 11. Questions (adopted as recommended, 2026-12-25, 추천안 자동 채택)

Each lists the recommended and adopted option first.

- **V124-Q1 scope.** (a) Both parts, the reflow first. (b) The reflow of inner frames only. A button can grow with its label only if the component itself has auto layout, which nothing allows today.
- **V124-Q2 where results live.** (a) Inner layers are derived in the expansion; the instance's own size is stored and kept by the edit pass. (b) Derive the instance's size too: selection, snapping and the parent's layout would each need the expansion. (c) Store laid-out frames per instance: large documents and a second truth.
- **V124-Q3 which frames lay out.** (a) Only seeded ones, as V-34's pass. (b) Every layout frame of every expansion: changes pictures where stored frames disagree, and costs every instance.
- **V124-Q4 earlier documents with a seeded instance.** (a) They take the new look when opened. (b) A marker in the document keeps the old look: a second behaviour to keep for a picture that was a known limit. (c) A marker per instance.
- **V124-Q5 a resized instance of a layout component.** (a) Laid out in its box (Figma). (b) Scaled, as M7-Q4: a stretched button would stretch its text.
- **V124-Q6 a resized instance of a plain component.** (a) The step runs in the source's space and the result scales: no earlier picture changes. (b) Lay out inner frames at the scaled sizes: changes every resized instance that holds a layout frame.
- **V124-Q7 how an instance says it follows its content.** (a) `hug` in its `layoutSizing`, the field frames use. (b) Implied by a size equal to the source's: fails once the content differs. (c) A new field.
- **V124-Q8 `hug` on an axis the component does not hug.** (a) The instance takes the component's stored size there, so it follows a later resize of the component. (b) Inert.
- **V124-Q9 instances of a component that gains auto layout.** (a) Unresized ones get `hug` in the same step. (b) All stay fixed: they stop matching the component at its next change.
- **V124-Q10 no text layouter.** (a) Texts keep their size and the rest runs. (b) Fail: a document that loaded before would stop loading.
- **V124-Q11 format.** (a) No revision for part A, one each for U2 and U3. (b) One for both: U2 could not merge alone.
- **V124-Q12 cost evidence.** (a) Counters for what must not run, and absolute bounds for four cases. (b) Timings only: they do not show work that should not happen at all.
- **V124-Q13 an overridden text outside a layout frame.** (a) Not measured, as today: its picture stays. (b) Measured everywhere: changes boxes and hits of earlier documents for no layout gain.
- **V124-Q14 instances during a gesture inside their component.** (a) Measured on every update, so the canvas is right while dragging. (b) At the commit only: cheaper, and instances overflow during the drag.

## 12. Disclosures and backlog

- An earlier document with a seeded instance changes its picture when opened in a build with U1 (section 5).
- A plain component's resized instance still scales its content, and its inner frames do not wrap again; only a layout component's instance lays out in its box. So giving a component auto layout changes the picture of its resized instances in that step (C2).
- A nested layout instance inside a scaled plain instance is laid out in its scaled box and not scaled, while the layers beside it are.
- An overridden text that is not a participant of a layout frame keeps the source's box (Q13).
- A font that loads later changes the drawn content but no stored size, until the next edit that measures the instance (P1).
- An instance cannot override gap, padding or a layer's sizing; a set has no auto layout.
- Cost: section 7's last entry. Backlog: one expansion shared by equal instances; layout fields in overrides; `hug` for instances of plain components.

## 13. Record

- Contract drafted 2026-12-25 in the cloud at main `869fec33`; no product code. Read for it: `expansion.ts`, `auto-layout.ts`, `draft.ts` (the pass), `symbols.ts`, `variants.ts`, `edits.ts` (`createSymbol`), `format-revision.ts`, `layout-model.ts`. Not read in depth: the projector's relayout path and the SVG and PDF writers; U1 confirms L6 and L8 there first.
