# V-144 contract: shortcuts work as soon as the studio opens

Status: contract APPROVED 2026-12-28 (independent review r2 READY WITH FOLLOW-UPS, applied); implemented in [#755](https://github.com/npclown/vector-studio/pull/755). Full tier (user-visible behaviour). Visualization-track item [V-144](d9-visualization-track.md#status-index), the first item of the gap audit of 2026-12-28 (coordinator's pick). It extends [V-57](viz-v57-canvas-focus-contract.md), which covers focus after a pointer press.

## 1. Cause

`EditorCanvas` reads keys, copy, cut and paste only while its canvas or hidden text input has focus. Nothing gives the canvas focus when the page opens, so focus is on the body and no key reaches the editor before the first press. V-57 acts only after a press, V-58 only after a rename field closes. Reproduced on `5aaf3a9e` in the container's Chromium, on a first open and on a reload: the active element is the body, and `R` followed by a drag leaves the tool at Select and adds no layer. With the canvas focused by a script, `R` right after opening selects the rectangle tool.

## 2. Behaviour

**V144-O1 opening.** In next-host's studio layout, the canvas takes the focus, without scrolling, as soon as it is shown and the page no longer says "Opening saved work". It does not wait for WebGPU. This happens once each time the shell is mounted, which in production is once per page load, and not again when another file is opened later. When O2 or O3 keeps the focus where it is, the one chance is used.

It waits for the stored file because an edit made during that read keeps the file from opening: the status becomes a conflict, and "Save this version" would replace the stored work ([V43-H5](viz-v43-default-autosave-contract.md)). A paste right after a reload would do that if the canvas had the focus earlier. When the read ends in an error or a conflict the canvas takes the focus too.

**V144-O2 focus in use.** Nothing moves when something in the page already has focus, while a menu in the studio is open, or while text on the page is selected, as in V57-F1 and F2.

**V144-O3 inside another page.** When the studio page is shown in a frame, the canvas takes the focus only if the frame's document has it at that moment (`document.hasFocus()`). `focus()` in a frame would otherwise take the focus from a field of the page around it; reproduced in the container's Chromium. A page of its own always takes O1, also in a tab opened in the background, so its shortcuts work once the tab is shown.

**V144-O4 no ring.** The canvas shows no focus ring for the focus that O1 gave, until it loses that focus. Browsers would draw one, since no pointer was used, and it would stay through later presses on the canvas. When the user comes back to the canvas with Tab the ring shows as today. Switching to another window and back does not count as losing the focus.

**V144-O5 hosts.** `EditorCanvas` and `EditorProvider` still never take the focus when they are mounted. An embedded editor is one part of the host's page, and only the host knows whether the user came for it. `docs/host-api.md` says so and tells a host how to do what the studio does. No export, prop or type changes.

The legacy and bench layouts are unchanged.

## 3. Placement and alternatives

O1 to O4 are a second hook beside V-57's in `apps/next-host/src/v57-canvas-focus.ts`, used by `StudioShell`.

- An `autoFocus` prop on `EditorCanvas`, off by default: a new public prop for one line of host code (`canvas.focus()`), and O2 and O3 would still be the host's to decide. It can be added when a host asks.
- `EditorCanvas` always takes the focus: takes it from the host's page.
- Shortcuts read from the window: rejected in V-57, section 3.
- Focus only once the renderer is ready: the first drawing can take seconds, in which the keys would still be lost.
- Focus during "Opening saved work" with only the tool keys let through: a second set of key rules for a time that is normally well under a second.
- `focus({ focusVisible: false })` for O4: not in every browser the studio opens in.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V144-A1 | On a first open and on a reload with a stored file, with no press before: the canvas has focus, and `R` sets the rectangle tool before any press; a drag then adds one rectangle | `test:v57-canvas-focus` |
| V144-A2 | With the browser's storage held back on a reload: while the page says "Opening saved work" the canvas does not have focus and a paste changes nothing; then the stored file opens without a conflict, the canvas has focus and the same paste adds the copied layer. With a damaged stored file the canvas has focus after the error | `test:v57-canvas-focus` |
| V144-A3 | "Search layers", pressed while the storage is held back, still has focus after the file has opened. The same with the zoom menu open and focus on nothing: the canvas does not take it | `test:v57-canvas-focus` |
| V144-A4 | In a frame of the same origin, a field of the page around it keeps focus once the studio's canvas is shown and saved work is open; a frame whose document has the focus gives it to the canvas | `test:v57-canvas-focus` |
| V144-A5 | The legacy layout, which mounts `EditorCanvas` alone, leaves the focus on the body once its canvas is shown and saved work is open | `test:v57-canvas-focus` |
| V144-A6 | After opening, and after a press on the canvas, its computed outline is none; also after a `blur` that leaves it the active element, as a window switch sends; after Tab away and Shift+Tab back it has one | `test:v57-canvas-focus` |
| V144-A7 | The decision of O2 and O3 as a table, with an open menu, selected text, and the rows "own page without window focus: takes it" and "frame without focus: does not" | `tests/unit/v57-canvas-focus.test.ts` |
| V144-A8 | Still pass: the other cases of `test:v57-canvas-focus`, `test:v43-autosave`, `test:v48-layer-drag`, `test:v50-webgpu-guide`, `test:v51-new-document`, `test:v55-duplicate-page`, `test:v58-rename-pages`, `test:v63-canvas-resize`, `test:v66-stored-files`, `test:v93-select-inner`, `test:v94-shortcuts`, `test:v96-layer-search-menu`, `test:v97-page-reorder`, `test:v106-command-search-studio`, `test:v98-command-search`, `test:m8-next-host` | Headed Chrome and Edge on the main PC |

A1, A2 and A6 fail without the change, where they expect the canvas to have focus; A3 to A5 guard against taking too much, and A3 and A4 fail without O2 and O3. A1's drag needs a WebGPU adapter, because V-50's guide covers the canvas otherwise.

## 5. Limits

- Keys pressed before the canvas exists ("loading editor") or while saved work is being opened are still lost.
- A press on the canvas or on a panel (V57-F1) during "Opening saved work" gives the canvas the focus as before, with V43-H5's conflict if an edit follows.
- The first Tab after opening goes on from the canvas, to the panel on the right (or to the guide's button), instead of to "New file" at the start of the top bar; Shift+Tab goes back through the left sidebar. Nothing is selected then, so Tab is not taken for selecting layers (V93-K3).
- A screen reader starts on the canvas, which has no accessible name, as when it is reached by Tab today. A name belongs to `packages/react` and is a follow-up.
- A key held across a reload can act once the canvas has the focus: `R` of Ctrl+R, held on after Ctrl is let go (inferred from how a repeated key is handled, not reproduced).
- When WebGPU is unavailable, V-50's guide covers the canvas, which has the focus below it, as after a press on the toolbar. A shortcut then acts on a canvas that cannot be seen; undo works.
- After opening nothing shows a keyboard user where the focus is, until the first Tab (O4).
- In a frame without the focus, shortcuts work only after a press in the studio.

## 6. Amended documents

- `docs/requirements.md`, Editing behavior, "Configurable shortcuts": they also work right after the studio opens, without a press first.
- `docs/host-api.md`, The provider and the canvas: "Mounting the editor never takes the focus from the host's page. A host whose page is the editor calls `focus()` on the canvas once its document has loaded; next-host's studio does so unless something else has the focus, a menu is open, page text is selected, or it is shown in a frame that does not have the focus. The browser draws its focus ring around a canvas focused this way; the studio leaves it out until that focus is lost."
- [V-57](viz-v57-canvas-focus-contract.md): a pointer to this contract.

## 7. Record

- Cause and the frame behaviour reproduced 2026-12-28 in the container (section 1; O3 with a frame of the same origin).
- Contract review r1 (2026-12-28): NOT READY, two blocking findings: an edit during the opening of the stored file (now O1's wait and A2), and a focus ring that stays (now O4 and A6). Its five should-fix points and five nits are applied or listed in section 5.
- Contract review r2 (2026-12-28): READY WITH FOLLOW-UPS, no blocking finding; its four should-fix points and six nits are applied. That another file opened later does not act again follows from the hook, which runs once per mount.
- Cloud container, headless Chromium with a WebGPU adapter (2026-12-28, not headed evidence): `test:v57-canvas-focus` 21/21, seven of them new at d166a5c1, and every other suite of A8 passes: v43 5, v48 11 (1 skipped), v50 7, v51 6, v55 1 (1 skipped), v58 6, v63 4, v66 14, v93 4, v94 6, v96 9, v97 9, v98 10, v106 6, m8 18.
- The new cases can fail (same place, each on a changed build): without the hook A1, A2 (both), A4 and A6 fail; without the wait for saved work A2; without O2 A3; without O3 A4; without O4 A6 (the last four from the code review's runs). A5 fails only if `EditorCanvas` itself takes the focus, which was not tried.
- `pnpm check`'s parts in the same container (2026-12-28): format, lint, typecheck and boundaries pass; unit tests 10,805 passed, 20 skipped.
- Code review at d166a5c1 (2026-12-28): READY WITH FOLLOW-UPS, no blocking finding. Applied: A5 opens the legacy layout with saved work on, the ring is hidden only when the canvas did get the focus, the checks that focus stays elsewhere wait a moment first, and the record of which cases fail is corrected.
- Headed Chrome and Edge on the main PC at 8ff49642: the result is in the description of [#755](https://github.com/npclown/vector-studio/pull/755), which merges only if it is clean.
