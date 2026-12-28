# V-55 contract: duplicate a page

Status: DONE 2026-12-23 (#616), Full tier (a public command and user-visible behavior). Visualization-track item [V-55](d9-visualization-track.md#status-index). The user approved duplicating a page on 2026-12-23 ("어 진행해", to the coordinator's proposal of the next items). Questions V55-Q1 to V55-Q4 (section 5) are adopted as recommended under the user's standing instruction of 2026-10-24 (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

A page can be added, renamed, moved and removed, but not copied. Copying its layers by hand loses the page's guides, background and grid, and leaves hidden or locked layers behind.

## 2. Behavior

**V55-C1 command.** `editor-core` gains the document command `duplicatePage { id }`. It adds a copy of the page `id` directly after it and returns the new page's ID as its only ID. It is one undo step and, like `addPage`, does not change the active page or the selection. A non-string `id` is `editor.invalid-command` at `/id`; an unknown page is `editor.unknown-page`. It is not a relative command. Like every document command it applies to the document before an active gesture and, on success, cancels that gesture.

**V55-C2 contents.** The copy holds every node of the page with a fresh ID and otherwise the same fields: placement, order, names, hidden and locked state, styles, bindings and image references. The page's `guides`, `background` and `grid` are copied. Nothing is refitted, laid out again or measured, so the copy draws exactly as the original and needs no text layout port. A custom node's `data` is copied as it is, so a node ID an extension stores there is not renamed (as in `duplicateNodes`). Styles, variables and the image table belong to the document and are shared, not copied.

**V55-C3 symbols.** As in `duplicateNodes` (M7 contract, section 6): a source on the page is copied as a new, independent source; an instance whose source is on the same page refers to that source's copy, its text and property overrides renamed to the copied nodes; an instance of a source on another page keeps its source. A component set is copied as a new set, its variants' values unchanged. Instances on other pages keep the original source.

**V55-C4 name.** The copy is named `<name> copy`, or `<name> copy 2`, `copy 3` and so on, the first that no page of the document has. A copy of `Page 1 copy` is `Page 1 copy copy`.

**V55-C5 failure.** The copy skips `Draft.finish` (refit, layout, normalization, and the per-node, extension and image checks), because every copied node is a renamed copy of a node that already passed them. It passes every check of `success`, with the editor's expansion cache set on the draft, which `finish` normally does. In practice only the document's total expansion cap (`editor.expansion-limit`) or an ID source that gives no fresh ID (`editor.duplicate-id`, checked last) can refuse it; every other failure draws no ID. The cap names the instance that crosses it in page order, which may be on a later page; a failure inside a copy is reported at its original node. IDs are drawn for the page, then its nodes in page-tree pre-order.

**V55-C6 undo.** Undoing the step while the copy is active activates the original page, instead of the page that is then at the copy's index (an exception to the M1 contract, section 3). Redo brings the copy back and, as for `addPage`, does not activate it. The page is chosen within the undo's own document change: one scene replacement, under the original page's identity, one `document` event and one `activePage` event. As for any page change the selection and scope are cleared, and the selection held before the button was pressed is not restored.

**V55-U1 button.** `PageList` gains a `duplicate page` button (test ID `duplicate-page`) between `add page` and `remove page`. It duplicates the active page and, on success, activates the copy with `setActivePage`; a refusal shows its code in `pages-refusal`. It is always enabled. Both next-host layouts get it. The camera stays, so the copy appears where the original was. Since [V-146](viz-v146-panel-order-contract.md#6-lists) (2026-12-29) the three buttons are icons under these accessible names.

No schema or stored format changes.

## 3. Acceptance criteria

- **V55-A1** C1, C2, C4: on a document with three pages, duplicating the first, which holds nested frames, a group, a mask group, an auto-layout frame, text, an image fill, a hidden and a locked node, style bindings, guides, a background and a grid, inserts a copy after it that equals the original with IDs renamed, although the editor has no text layout port. The other pages, the tables, the active page and the selection are unchanged; the result validates and survives a serialize and parse round trip. An empty page can be duplicated. The name rule holds for a second copy, for a copy of a copy and for a taken name. Unit test.
- **V55-A2** C3: a page with a source, its variant set, an instance of each with overrides, and an instance of a source on another page. Editing the copied source changes the copied instances only. Unit test.
- **V55-A3** C1, C5: unknown and non-string IDs, and a copy over the total expansion cap, return their codes, change nothing and draw no ID. Duplicating the last page over the cap names the original instance; duplicating an earlier page names the crossing instance on the later page. An exhausted ID source is `editor.duplicate-id`. Unit test.
- **V55-A4** C6: undo with the copy active returns to the original with pages after it, and to the original's exact document; undo with another page active stays there; redo restores the same document. With a recording renderer the undo gives exactly one snapshot, of the original page, and one event of each kind. Unit test.
- **V55-A5** U1: the button's place, command and activation, in the model and the markup, and its refusal in the model (the refusal output itself is the list's existing one) (`tests/unit/m8-u4-ui-layers.test.ts` lists the exact buttons and is updated). Unit test.
- **V55-A6** browser, on `/`: draw, add a second page, go back to the first and press `duplicate page`: three page rows, the copy second and pressed, with the same layers; moving a layer there leaves the original alone; undoing both steps returns to the first page with two rows; redoing both and saving, a reload restores the copy with its moved layer. Playwright spec `tests/v55-duplicate-page`, headless in the cloud and headed in Chrome and Edge on the main PC, where a canvas screenshot of the copy equals the original's, both with nothing selected, the same tool and the pointer off the canvas. The M8 page test presses the button once.
- **V55-A7** the unit suite passes, and `test:m8-next-host` passes headless and headed, since its layout budget (M8-N3) bounds the row that gains the button.

## 4. Disclosures

- Duplicating a page with a symbol source gives two sources of the same name, one per page.
- Copying can take a document past the 10,000-node target of `docs/requirements.md`; nothing refuses it. A large page doubles the stored document except for its images, which are shared.
- The buttons sit under the list, so a new page moves them down one row and a double-click on `duplicate page` can also press `add page`, as a double-click on `add page` can press the new page's row. Each is one undo step. Lifted by [V-58](viz-v58-rename-page-double-click-contract.md) (2026-12-23).
- The page list has no right-click menu, so the button acts on the active page only.

## 5. Questions (adopted as recommended, 2026-12-23)

- **V55-Q1 instances of a source on the page.** (a) refer to the copied source, as layer duplication does (recommended: one rule, and the copy is self-contained). (b) keep the original source. Adopted (a).
- **V55-Q2 name.** (a) `<name> copy`, numbered when taken (recommended: the page list tells the two apart). (b) the same name. Adopted (a).
- **V55-Q3 where the copy goes.** (a) directly after the original, and becomes active from the button (recommended). (b) at the end. Adopted (a).
- **V55-Q4 undo.** (a) return to the original page (recommended: undo leads back to where the button was pressed). (b) keep the M1 rule, which would land on the page after the original. Adopted (a).

## 6. Documents and record

This item updates `docs/requirements.md` (Editing behavior), `docs/host-api.md` (`PageList`), the M1 contract (section 3) and M8 contract (M8-L2), and the V-55 track row.

- Contract review r1 (2026-12-23): READY WITH FOLLOW-UPS, no blocking finding; its six should-fix items (the skipped expansion check, `duplicate-id`, the node the cap names, a contradiction in A6, the undo's events, the missing track row) and its nits are applied above.
- Container run (2026-12-23, Node 22.24.0, headless Chromium), all PASS: `test:v55-duplicate-page` 1 (the pixel test is skipped without WebGPU), `test:m8-next-host` 18. `test:unit`: every test but `p3-b0r-identity`, the known Node 22 failure. Screenshot: [page list](../evidence/v55/page-list.png).
- Diff review (2026-12-23, at `e159a76`): READY WITH FOLLOW-UPS, no product-code defect. Applied: the pixel test now reaches the copy through an empty page, A2 edits a copied source and has a second instance, A6 reads the moved layer after the reload, and the double-click is disclosed. Its mutation probes confirm that A1 fails when the copy is refitted or laid out.
- Headed record (main PC, 2026-12-23), all PASS: `test:v55-duplicate-page` 2/2 in Chrome and 2/2 in Edge at `fb13519`, and `test:m8-next-host` 18/18 in each at `e159a76`; the product code differs between the two only in comments. V55-A1 to A7 are met.
