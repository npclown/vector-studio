# V-143 contract: the active page during a gesture that adds or removes pages

Status: APPROVED 2026-12-28 (추천안 자동 채택). Full tier (`setActivePage` refuses a call it accepted; no type, document format or built-in tool change). Visualization-track item [V-143](d9-visualization-track.md#status-index), a fault found by a random run in the review of [V-138 U3](viz-v138-variable-aliases-frame-modes-grid-styles-contract.md#13-record).

## 1. The fault

A gesture shows a live document and keeps the one from before it (the base). A command from outside the gesture is applied to the base and, when it succeeds, ends the gesture ([M2 contract](mvp-m2-interaction-contract.md)). The active page follows the live document only. When the gesture duplicates the active page and removes the original, the copy becomes active, and the base does not hold it. Reproduced at `4781de3d`:

| Call | Result |
| --- | --- |
| `paste` during that gesture | Throws `draft: n1 owns no children` instead of answering |
| `createRectangle` without `parent`, `duplicateNodes` and `cut` of a layer the base holds | `editor.unknown-node` |
| `setActivePage` to a page that the gesture added | Answers ok, but it cancels the gesture first, so `activePage` then names a page that no longer exists |

`paste` throws in the same way at `3c8cf1b9`, before V-138 U3. From the code, a second `gesture.replace` has the same fault, because it starts from the base again, and so has a command that follows the removal of the active page in one `replace`.

**Reach.** The studio never gets there: no built-in tool runs a page command in a gesture, and the studio registers no extension tool. A host's own extension tool can, because the public `ToolGesture.update` and `replace` accept every document command.

## 2. The rules

**V143-P1.** The *base page* is the page that cancelling the gesture now would leave active: the active page if the base holds it, else the page of the base at the index the active page has in the live document, else the last one ([M1 contract, section 3](mvp-m1-document-v2-contract.md)). Without a gesture it is the active page.

**V143-P2.** A command from outside the gesture that is judged on the base uses the base page as its active page: every document command, `cut`, every form of `paste` outside text edit, `enterTextEdit`, `enterPathEdit`, `enterImageCrop` and `enterGradientEdit`. The selection and the scope stay the live ones, as in every gesture, so a command that reads them may act differently than after a cancel, which restores the selection from before the gesture. `GestureControl.edit`, which also starts from the base, is left as it is: no extension tool has it, and no built-in tool runs a page command.

**V143-P3.** `gesture.replace` starts with the base page. When one of its commands removes the page that is active for it, the next commands use the page now at that index, else the last one. The page that the commands ended on becomes the active page, so a layer made without `parent` lands on the page that is shown. Limit: the base page depends on the live page list, so the same `replace` sent twice may end on another page when it also reorders pages, or adds or removes one in front of the active page. Starting from the page that was active at `begin` would avoid that, but it would also change gestures that work today.

**V143-P4.** `setActivePage` during a gesture needs a page that both the live document and the base hold. Any other ID, also that of the live active page, fails with `editor.unknown-page` and leaves the gesture, the document and the active page as they were.

Consequence: `activePage` always names a page of the `document` that the editor answers.

Unchanged: every call outside a gesture, and every call during a gesture whose active page the base holds, except P4 for a page the gesture added, and a `replace` that removes the active page, which now follows P3 step by step instead of taking the page at the old index of the final list; page commands stay allowed in gestures; the refusal codes; undo and redo; the page a cancel leaves active, which after a gesture that removed the active page may not be the original one.

## 3. Choice

추천안 자동 채택 2026-12-28 (coordinator, on the recommendation of this item): repair the active page instead of only recording the fault, because a host of the SDK must not be left on a page that does not exist. Refusing page commands in gestures was rejected: it narrows the public API. Letting `setActivePage` succeed by committing or keeping the gesture was rejected: M1 says it cancels one.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V143-A01 | Through a public extension tool, with a gesture begun with no selection and no scope that duplicated the active page and removed the original: `paste` of a fragment, of SVG text and of plain text, `createRectangle` without `parent`, `duplicateNodes`, `cut` with `ids`, and the four edit mode commands give the result, document and active page that the same command gives after `gesture.cancel()` in a second editor with the same ID source and calls; `paste` is also tested with the active page last, and beyond the base's pages (the gesture also added two pages in front) | unit |
| V143-A02 | `replace` twice in one gesture, and `replace` with a creation or paste after the removal of the active page, succeed, and the new layer is on the active page, also when the host's ID source repeats an ID that the first `replace` drew. With pages 1, 2, 3 and page 1 active, `[remove 1, move 2 to index 1]` and `[remove 1, add at index 0]` both end on page 2, and with four pages and page 2 active `[remove 2, remove 1]` ends on page 3 | unit |
| V143-A03 | `setActivePage` to a page the gesture added, active or not, fails with `editor.unknown-page`, changes nothing, and the gesture can still commit; to a page of both documents it cancels the gesture and switches, as before | unit |
| V143-A04 | Random sequences with fixed seeds of page, layer, clipboard, history and gesture calls, page commands in gestures included, never throw, and after every call `activePage` is a page of the document, and the scope and the selected layers are on it; the test also requires at least 500 outside commands and 100 second `replace` calls made while the base lacks the live active page | unit |
| V143-A05 | A01 to A04 fail without the change, except the part of A03 marked as before; every other unit test passes unchanged; `pnpm check` | unit, CI |
| V143-A06 | Tier 1 of `docs/validation.md` for `editor-core`: `test:m1-next-host` and `test:m2-next-host` in headed Chrome and Edge on the main PC, or NOT RUN with the reason. No new headed case: the studio cannot reach the fault | headed |

## 5. Record

- 2026-12-28: contract review r1 (`reviewer`) before implementation: NOT READY, two blocking (A01 could not hold with a selection; the "Unchanged" paragraph contradicted P3), all findings applied: the limits in P2, the exception in "Unchanged", P3 without a condition, the index cases of A01, the cases of A02, the minimum in A04, and the M2 amendment.
- 2026-12-28: contract review r2 (`reviewer`): READY WITH FOLLOW-UPS, none blocking, applied: "Unchanged" excepts every `replace` that removes the active page, the limit of a repeated `replace` in P3, the numbers in A04.
- 2026-12-28: implemented (`basePage`, `followPage` and `replaceGesture` in `editor.ts`). `tests/unit/v143-active-page-gesture.test.ts` holds A01 to A04: 19 passed, and with the old `editor.ts` 18 failed, all but the part of A03 marked as before. In the cloud container (Linux, Node 24.22.1) the whole unit suite gave 10,779 passed and 20 skipped, and format, lint, typecheck and boundaries pass.
- 2026-12-28: diff review r1 (`reviewer`) at `5b1337f9`: READY WITH FOLLOW-UPS, none blocking, applied: the wording of the limit in P3, a scope inside a copied page in A04, a check in A01 that the edit modes were entered.
- A06, 2026-12-28 at `df01bc60` (merge base `4781de3d`) on the main PC, headed Chrome and Edge: 14 passed, 0 failed, no repeats (per browser `test:m1-next-host` 1, `test:m2-next-host` 6). The run was not repeated at the later heads, which add only a test's time limit, this record and merges of main.
- 2026-12-28: CI at `df01bc60` failed on one test that this item does not touch, the random sequences of V138-A08, which took 5.4 s against the default limit of 5 s; the push run of main at `4781de3d` failed on it too (7.6 s). It took 2.7 to 4.6 s in the runs that passed and now has the 30 s limit of the other long tests; its cases and checks are unchanged.
