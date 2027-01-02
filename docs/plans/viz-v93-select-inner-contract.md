# V-93 contract: select inner layers directly

Status: implemented 2026-12-24, Full tier. Visualization-track item [V-93](d9-visualization-track.md#status-index), from the feature inventory of 2026-12-24 under the user's request to keep starting new work. Figma's behaviour is the model. The questions in section 5 take the recommended option (추천안 자동 채택 2026-12-24).

It amends the [M2 contract](mvp-m2-interaction-contract.md), sections 4.1, 4.2, 5 and 7, and the Tab lines of the [V-57 contract](viz-v57-canvas-focus-contract.md) (V57-F4 and section 5): one gesture of the select tool, three keymap actions and four default chords, all in `editor-core`. `docs/requirements.md` and `docs/host-api.md` say what is new. No change to the document, commands, renderer, other packages or dependencies.

## 1. What a user gets

- **Ctrl+click** (Cmd on a Mac) selects the layer under the pointer itself, however deep it lies in groups and frames. Before, it took several double-clicks.
- **Shift+Enter** selects the parent of the selected layer.
- **Tab** and **Shift+Tab** select the next and the previous layer beside it.
- A keyboard user can still go on with Tab from the canvas to the panels, with the selection kept (K3).
- After any of these, a plain click picks among the layers of the same container, as after a double-click.

## 2. Ctrl+click (`editor-core`, select tool)

- **V93-D1 key.** The deep key is the editor's `Mod`: Meta with `platform: 'mac'`, else Ctrl. Ctrl+click on a Mac stays the browser's right click, if the host gives `platform`. Alt with it is an Alt press, as today.
- **V93-D2 press.** A primary press with the deep key first tries the resize handles and the rotate zones, as today. Else, when a visible, unlocked node is hit, the scope node's own background included, the press waits for a release or a drag: no gesture begins, and selection, scope and document stay as they are (a mode that the press ends, D7, is the exception). With no node hit it is today's press.
- **V93-D3 drag.** Once the pointer has been 4 CSS px or more (at the current zoom) from the press, the press runs as today's, at its own point, and the drag goes on from there; coming back does not undo that. The release counts as a move first, as in other drags. So a Ctrl-drag still moves the selection or the outer layer under the pointer, or draws the scope's marquee from its background, without snapping; and Ctrl+Shift that is dragged does what it does today. Whether the key is still held does not matter for this rule; snapping reads it on every move, as today. Since V-174 (2027-01-02) such a drag from a section's own background or border is a marquee ([V174-E4](viz-v174-sections-contract.md)).
- **V93-D4 click.** A release before that selects the deepest node hit at the press point in the document of that moment: the topmost visible, unlocked leaf, or a frame, component or component set on its own background or border; with no hit any more, nothing. The session scope does not limit it. An instance is a leaf; its inner layers keep V-37's way in. A group or mask group is never hit itself (`selectParent` reaches it), and neither is a mask's source. A click on a V-29 resize edge, which replays the press without edges, ends here too.
- **V93-D5 with Shift** the node is toggled in the selection. When it is added, its selected ancestors leave the selection, because a selection cannot hold both; its selected descendants leave too, as `setSelection` does already.
- **V93-D6 scope.** After a click without Shift the scope becomes the node's nearest container ancestor that is not a top-level frame, symbol or symbol set, or null: the rule of `exitScope`. After one with Shift the scope stays when it contains every selected node, else it becomes null.
- **V93-D7 modes.** Path edit keeps every press that is its own today: the path's anchors, handles, segments and fill, also under another layer, and empty canvas or the scope's background (an anchor marquee). A press on another node, and one outside the edited text or the cropped image, or where V91-T1 ends gradient edit mode, ends the mode at the press, as today, and then follows D2; a cancel does not bring the mode back.
- **V93-D8 waiting.** Every key-down except Space is consumed by the tool while a press waits and does nothing, except Escape, which drops the press. `pointercancel`, a tool change and a page change drop it too.
- **V93-D9 double-click.** The second click of a Ctrl+double-click meets the scope that the first one set, so it opens the inner layer: a path or a text for editing, a nested frame on its background to enter. With Shift the clicks toggle twice, and the double-click does what it does today.

## 3. Keys (`editor-core`)

| Action | Default chord | Effect |
| --- | --- | --- |
| `selectParent` | `Shift+Enter` | K1 |
| `selectSibling { direction: 'next' }` | `Tab` | K2 |
| `selectSibling { direction: 'previous' }` | `Shift+Tab` | K2 |
| `releaseTab` | `Ctrl+M` | K3 |

- **V93-K1 parent.** Each selected node is replaced by its parent, and one whose parent is the page stays; of the result, a node inside another one drops out, as in every selection. The scope becomes the shared D6 scope of the new selection, else null. With nothing selected, or only children of the page, it is a consumed no-op, also in path edit, crop and gradient edit mode, which stay; otherwise the new selection ends those modes. In text edit mode Shift+Enter still breaks the line (M6b), and with anchors of an unfinished path the pen takes it as Enter, as today. A held key acts once.
- **V93-K2 sibling.** With the select tool, when the selected nodes share one parent, the selection becomes the nearest other sibling that is visible and not locked, itself or by an ancestor: with `next` from the last selected node on, with `previous` back from the first, round the end, and past the selected ones. The order is the layer list from top to bottom, and in an auto layout frame the order of `children`, absolute ones at their place. A hidden or locked selected node counts by its place; a mask's source is a sibling like any other. The scope follows K1's rule. The view does not move. A held key repeats, as the arrow keys do.
- **V93-K3 leaving the canvas.** `selectSibling` does not consume the key when it selects nothing: nothing selected, several parents, no sibling that K2 could take, another tool than select, path edit, crop or gradient edit mode; and never while Tab is **released**. (While a press waits, D8 consumes Tab.) The browser then moves the focus as it does today, and the selection stays. Tab is released
  - when the focus came to the canvas by Tab or Shift+Tab: the key-up of a Tab without Ctrl, Alt or Meta whose last key-down the editor did not consume, or a repeat of such a key (a menu that closes on Tab and hands the focus to the canvas gives the same key-up);
  - by `releaseTab`, a consumed key that changes nothing else (in text edit mode it does nothing at all, as every shortcut there);
  - until a pointer press on the canvas, a first key-down other than Tab, a modifier key or `releaseTab`, or the `pointercancel` that the host sends when the canvas or the window loses the focus, which also forgets a Tab still held.

  Focus that a program gives the canvas (V-57, V-58) does not release Tab. So whoever walks through the page with Tab passes the canvas as before; from a selection made on the canvas, `Ctrl+M` and then Tab goes on to the panels; and Escape until nothing is selected, then Tab, works without knowing that key. During a gesture Tab goes to the browser as today; a marquee is none, so there Tab acts by these rules; and text edit mode keeps M6b's rule.
- **V93-K4 hosts** rebind or unbind the actions like any other. `args` of another form are `editor.invalid-keymap`.

## 4. Acceptance

| ID | Check | Kind |
| --- | --- | --- |
| V93-A01 | D1 to D6: a click with Ctrl and with Meta on each platform; two groups deep, in a nested frame, on a frame's background, on the scope's own background, on an instance, in a top-level set and its variant, over a locked and a hidden node; with Shift on an inner node of a selected group, on a frame whose child is selected, and out of the scope; the scope afterwards and the next plain click | Unit |
| V93-A02 | D2, D3: a Ctrl-drag of 4 px and more gives the document of today's Ctrl-drag, from an unselected group, a selected one, a selected inner node, the scope's background and empty canvas, unsnapped, also when the release is the first move, and when the pointer comes back; below 4 px at zoom 1 and 2 it is a click; handles and rotate zones win, and a click on a resize edge is a deep click; nothing changes before the release | Unit |
| V93-A03 | D7 to D9: from path edit (another node; its own fill under another layer; the scope's background), text edit and crop mode; Escape, Delete, Tab, `pointercancel`, a tool change and a host's delete of the node while waiting; a Ctrl+double-click on an inner path, text and nested frame | Unit |
| V93-A04 | K1 and K2: every line of theirs, among them parents inside each other, both edit modes, round both ends, several and all siblings selected, an auto layout parent with an absolute child, page children, hidden and locked siblings, a locked parent, held keys | Unit |
| V93-A05 | K3, K4: `consumed` is false and the selection unchanged in each listed case, and true otherwise; each way to release Tab and to end that; out by Tab, back by Shift+Tab and out again; the key-up of a Ctrl+Tab; rebinding, unbinding, bad `args` | Unit |
| V93-A06 | In the studio with real keys: Ctrl+click on a layer two groups deep, then a plain click beside it, Tab, Shift+Tab and Shift+Enter; from a selection with siblings, `Ctrl+M` and Tab moves the focus out of the canvas towards the property panel with the selection kept; from the layer list, Tab passes the canvas with the selection kept, and Shift+Tab comes back through it; Escape until nothing is selected, then Tab leaves; the default keymap table of M2-A12 | Browser, `test:v93-select-inner` and `test:m2-next-host`; headed in Chrome and Edge |

## 5. Decisions

- **V93-Q1 a Ctrl press that becomes a drag.** (a) Acts as today, so only the click is new (recommended): moving without snapping keeps working, and no inner layer is torn out by accident. The one difference is that such a drag starts at 4 px. (b) Moves the inner layer. (c) Draws a marquee that reaches inner layers.
- **V93-Q2 leaving the canvas with Tab.** (a) Tab goes round the siblings, passes on when the focus came by Tab, and `Ctrl+M` lets it go on with the selection kept, as VS Code's key for the same purpose does (recommended). (b) Tab stops at the last sibling and then leaves the canvas: no key to learn, but the panels cannot be reached with another layer selected, and one press too many sends the next Delete to a button. (c) Only Escape frees Tab: the property panel would then have nothing to edit.
- **V93-Q3 the scope afterwards.** (a) The container of the selected layer (recommended), so a click beside it stays inside. (b) Unchanged, so the next click selects the outer group again.
- **V93-Q4 Tab order.** (a) The layer list from top to bottom, auto layout in flow order (recommended). (b) The paint order. Figma's own order was not verified.

## 6. Known limits

- No outline shows which inner layer a Ctrl+click would take before it is pressed.
- A selected sibling outside the view stays outside; `Shift+2` zooms to it.
- Only the studio's shortcut list ([V-94](viz-v94-shortcuts-contract.md)) and the host API document name `Ctrl+M`, so a host without that list has to tell keyboard users of it. In Edge on Windows Ctrl+M mutes the tab; on the canvas it no longer does. That Edge gives the page the key first is not shown by Playwright, which sends keys to the page: NOT RUN until tried by hand.
- Alt pressed while a press waits and let go after it reaches the browser, which may open its menu on Windows (not tried).
- After switching to another window and back, `Ctrl+M` is needed although the focus once came by Tab. A Ctrl+Tab whose Ctrl is let go before Tab counts as coming by Tab.
- After coming to the canvas by Tab, another key or a press is needed before Tab selects siblings.
- In a top-level frame that was entered by a double-click, a Ctrl+click, Tab or Shift+Enter sets the scope to the page, whose rules already reach that frame's children; a marquee then selects among the page's children.
- A Ctrl+click takes the front-most layer; layers behind it are reached with Alt+click, in the same container.

## 7. Record

- Review 1 of the contract (`reviewer`), 2026-12-24: NOT READY. Blocking: Tab could leave the canvas only without a selection, so the keyboard could not reach the property panel for a selected layer; K3 now has two ways that keep it. Its should-fix points on waiting presses, edit modes, the scope's background, groups, order, held keys and other tools are taken. The planned `aria-description` is dropped: hosts can rebind the keys, and the canvas has no role that would carry it.
- Review 2 of the contract (`reviewer`), 2026-12-24: READY WITH FOLLOW-UPS. Taken: what a lost focus does to the released state, Ctrl+Tab, focus given by a program, held keys and text edit mode in K3, and the limits on `Ctrl+M`.
- Implementation review (`reviewer`), 2026-12-24: READY WITH FOLLOW-UPS on 26a531c6. Taken: Tab inside a hidden container, Shift and Alt while a press waits, a Tab pressed during a gesture, and the missing tests.
- Review of the follow-ups (`reviewer`), 2026-12-24: READY WITH FOLLOW-UPS on e810c7a7. Taken: Tab counts as seen only when it was consumed, which also covers a marquee and a Tab held into a gesture; the wording of the M2 contract; the browser test names the property panel. V-91's gradient edit mode, merged meanwhile, follows the rules of crop mode.
- Main PC, 2026-12-24, headed Chrome and Edge at e810c7a7, before the merge with V-91: 176/176. Each browser: v93 4/4, m2 6/6, m3 1/1, m4 5/5, m6b 19/19, m8 18/18, v37 1/1, v38 7/7, v47 2/2, v57 12/12, v66 13/13.
- Cloud container, headless Chromium, after the merges with V-91 and V-92: `pnpm check` 8,079/8,079; after V-91 alone, `test:v93-select-inner` 4/4, `test:m2-next-host` 6/6, `test:v57-canvas-focus` 12/12. `test:v38-rulers` fails there in one test that captures a frame ("the backend is failed"), with and without V-93.
- Review of the merge with V-91 (`reviewer`), 2026-12-24: READY WITH FOLLOW-UPS; taken.
- Main PC, 2026-12-24, headed Chrome and Edge at 9d5169a7, after the merges with V-91 and V-92: 52/52. Each browser: v93 4/4, v57 12/12, v91 4/4, m2 6/6.
- NOT RUN: `Ctrl+M` in Edge from a physical keyboard, a hand check for the user; a Mac.
