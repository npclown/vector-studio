# V-104 contract: copy layers as PNG or SVG

Status: DONE 2026-12-25 (#675). Full tier (user-visible behavior, new exports of `@vector-studio/react`). Visualization-track item [V-104](d9-visualization-track.md#status-index), picked from the ranked gap list ("copy as PNG/SVG") under the user's instruction of 2026-12-24 to keep starting new work. Questions V104-Q1 to V104-Q6 (section 6) are adopted as recommended under the user's standing instruction of 2026-10-24 (recommended option auto-adopted).

## 1. Need

At main `a8e4149a` the selection leaves the studio as an image only through the Export section, as a downloaded file. Figma's "Copy as PNG" and "Copy as SVG" put it on the clipboard, ready to paste into a chat, a document or a code editor. The export code exists (V-30, V-45, V-72); only the way to the clipboard is missing.

## 2. Behavior

No command, query, schema or stored format changes. A copy is not an edit: the document, the undo history and the editor's own clipboard (what Ctrl+V pastes when the system clipboard cannot be read) stay as they were.

**V104-C1 `copyAs`.** `copyAs(editor, format, { ids, scale })` from `@vector-studio/react` copies the export of `ids` (default: the selection) to the system clipboard. As `png` it writes one `image/png` item, the image `exportPng` paints at `scale` (default 1), with a transparent background. As `svg` it writes the text of the `exportSvg` query as plain text.

**V104-C2 one export.** Several layers copy as one image or one SVG of them together, as the Export section's single file, with the bounds of the `exportScene` query.

**V104-C3 inside the user's action.** The PNG is handed to the clipboard as a promise, so the write begins in the key or click that asked for it and waits for the painting.

**V104-C4 outcome.** `copyAs` never rejects. It resolves a `CopyAsNotice`: `copied`; `empty` when the list is empty or its layers draw nothing (nothing is written); or `failed` with the error's message as `reason` (no clipboard on this page, a refused write, an image over the V30-P1 size limits). A copied SVG carries `omitted`, the count of the `exportSvgOmissions` query, when above 0. Every outcome also goes to the listeners of `subscribeCopyAsNotices(editor, listener)`, as image notices do (V32-H2).

**V104-M1 menus.** With a selection, the canvas menu and the layer row menu (V-96) show a group "Copy as PNG" (`context-copy-as-png`, with the chord of V104-K1) and "Copy as SVG" (`context-copy-as-svg`) after the clipboard group (in the layer row menu after its Rename group). Both are enabled whenever there is a selection. Picking one closes the menu, returns the focus as every item does and copies the selection.

**V104-M2 command search.** The command search (V-98) lists "Copy as PNG", with the chord of V104-K1, and "Copy as SVG" in the Edit group, greyed without a selection. Picking one copies the selection; no command is sent.

**V104-K1 key.** Ctrl or Cmd+Shift+C on the canvas copies the selection as a PNG. `EditorCanvas` takes the key from its keydown before the keymap, as it takes Place image (V32-H3): outside text edit mode and a composition, never with Alt, once per press, and always prevented. `copyAsPngShortcut={false}` leaves the key to the host and the keymap.

**V104-K2 shortcut list.** `ShortcutList` names it "Copy as PNG" in the Edit group; its `copyAsPngShortcut` prop follows the canvas's.

**V104-N1 notice.** `EditorToolbar` shows the outcome for 4 s in its notices (`copy-as-notice`): `Copied as PNG`, `Copied as SVG` (followed by the Export section's note when a background blur is left out), `Nothing to copy as PNG: the selection draws nothing`, or `Not copied as PNG: <reason>`. `data-outcome` is `copied` or `not-copied`; a success has the notice look, the others the refusal look.

**V104-T1 tests keep the clipboard.** The browser tests write to the real system clipboard, on a person's machine in the headed projects. A fixture (`tests/support/clipboard-keeper.ts`) reads the clipboard before each test and writes it back after it, also when the test fails. What it read stays in a page of the browser: only the types and sizes reach the test process, and the suite records no trace, so no file holds the content. Before the restore the page under test is closed, so a copy still pending there cannot land after it, and a refused restore is tried again for 10 s. The suite runs with one worker, Chrome and then Edge, and nothing else that uses the clipboard may run beside it. The tests compare clipboard text inside the page and bring back only whether it matched.

## 3. Acceptance criteria

- **V104-A1** unit, against a real editor and a stand-in clipboard: SVG copy writes exactly the `exportSvg` text of the selection or of `ids`, raises one notice and changes neither the document, the history nor the editor's clipboard; a hidden layer or an empty selection is `empty` for both formats and writes nothing; a refused write and a missing clipboard resolve `failed` with the reason; with a stand-in `write` and `ClipboardItem`, the PNG write is called in the same task with the image as a promise (V104-C3), and an out-of-range scale resolves `failed` with the painting's reason and not the write's; an unsubscribed or throwing listener does no harm.
- **V104-A2** unit: the menu group's IDs, labels, chords (also on a Mac keymap) and place in both menus; `runItem` copies without sending a command; the command search's two entries, greyed without a selection, send none either; the key runs the host's copy on Ctrl and Cmd+Shift+C, prevented, once per press, not through the editor, and is left alone for other chords, in text edit mode and when turned off.
- **V104-A3** unit: the notice texts, and the shortcut list's row with the rules of V94-U2 for a taken chord.
- **V104-A4** browser, studio: "Copy as PNG" on an 80 × 60 red rectangle leaves one `image/png` item of 80 × 60 px whose corners and centre are opaque red, and no text; "Copy as SVG" leaves the `exportSvg` text as plain text and no image; each shows its notice; the document, undo depth and editor clipboard are unchanged, and a key on the canvas works without a click afterwards.
- **V104-A5** browser: the key with two layers selected leaves one 140 × 60 px image with both colours and transparent pixels between them; the shortcut dialog lists "Copy as PNG"; a layer row's menu copies that layer as SVG; the command search shows both entries, and "copy as svg" with Enter copies the selection; a hidden layer shows the "Nothing to copy" notice and the clipboard keeps what it held.
- **V104-A6** V104-T1: the keeper restores plain text, HTML and a PNG image, and an empty clipboard as empty text (`clipboard-keeper.spec.ts`, headless only, since it replaces the clipboard unkept).
- **V104-A7** `pnpm check` passes; `test:v104-copy-as` passes headless in the cloud and headed in Chrome and Edge on the main PC; `test:v54-copy-style`, `test:v96-layer-search-menu`, `test:v94-shortcuts`, `test:v98-command-search` and `test:m8-next-host` pass headed, since they use these menus, the shortcut list, the command search and the toolbar.

## 4. Disclosures

- A real Ctrl+Shift+C opens the developer tools' element picker in Chrome and Edge unless the page prevents it. The canvas prevents it, and the tests send the key to the page only, so the real key with the canvas focused is a hand check for the user. With the focus elsewhere (a panel field) the browser's own shortcut runs.
- The clipboard keeper cannot keep what the web clipboard API cannot read: copied files and other applications' own formats are lost by a headed run, and HTML comes back sanitized. A browser that crashes mid-test restores nothing.
- Something the machine's owner copies while a headed run is going is overwritten by the tests or by the restore, which puts back the older content. A restored item is an ordinary one: a marker a password manager set to keep its copy out of the Windows clipboard history is not kept. A headed run makes about 16 clipboard writes, which with the Windows clipboard history on can push older unpinned entries out of it, and a restored password can enter that history or its cloud sync again after its manager cleared it: do not start a headed run with a password on the clipboard. A clipboard that reads as empty for 2 s (held by another program all that time) is restored as empty text. A failed assertion, or `--trace on` on the command line, shows the size and up to four pixels of the image the tests read, never the kept content.
- After "Copy as SVG", Ctrl+V in the studio imports that SVG as new layers (V-33), not as a copy of the layers; after "Copy as PNG" the system clipboard has no text, so Ctrl+V pastes the editor's own last copy.
- The menu shows the chord also when a host turned the key off, and both items are enabled for a selection that draws nothing; the notice then says so.
- Browsers re-encode a PNG written to the clipboard, so the tests compare size and pixels, not bytes. Not checked: pasting into other applications, browsers other than Chromium, and an image near the size limit.
- Not tested: the `copyAsPngShortcut={false}` wiring of `EditorCanvas`, `ShortcutList` and `CommandSearch`, the command search's chord on a Mac keymap, (the hook it clears and the list's rule are), a write refused for a PNG that painted (Node has no canvas, and the browser tests grant the permission), and whether the keeper's restore runs when the test runner itself is stopped (Ctrl+C).
- A host keymap that binds Ctrl or Cmd+Shift+C to another action does not get the key while the canvas takes it; the shortcut list leaves that binding out, but the command search and the menus still show the chord beside that action (Place image's key has the same gap since V-98).
- A copy from a menu or the command search of the M8 layout or of a host without `EditorToolbar` shows no notice unless the host subscribes.

## 5. Documents

This item updates `docs/requirements.md` (export), `docs/host-api.md` (Export, UI list) and the V-104 track row.

## 6. Questions (adopted as recommended, 2026-12-25)

- **V104-Q1 the SVG's clipboard type.** (a) plain text only (recommended: it is what Figma writes and what editors, chats and design tools paste; Chromium rewrites `image/svg+xml` when it sanitizes it). (b) also an `image/svg+xml` item. Adopted (a).
- **V104-Q2 PNG scale.** (a) 1x, with `scale` in the API (recommended: the Export section's default, and a pasted image has the layer's size). (b) 2x. Adopted (a).
- **V104-Q3 the key.** (a) Ctrl or Cmd+Shift+C for PNG as in Figma, taken by the canvas before the keymap like Place image, and no key for SVG (recommended: the write must start inside the key's user activation, which a keymap action's command cannot give). (b) menu only. Adopted (a).
- **V104-Q4 where the outcome shows.** (a) the toolbar's notices, fed by a subscription, for 4 s (recommended: one place for the menus and the key, the pattern of image notices). (b) beside the menu, as refusals. Adopted (a).
- **V104-Q5 nothing selected.** (a) no item and `empty` from the key (recommended: Figma's rule; the page copies through "Select all"). (b) the whole page. Adopted (a).
- **V104-Q6 tests and the real clipboard.** (a) write to it and restore what the web API can read (recommended: the Windows clipboard path is what the feature is for, and the project's coordinator asked for save and restore). (b) a stand-in clipboard in headed runs. Adopted (a).

## 7. Record

- Container run (2026-12-25, Node 22.24.0, headless Chromium), all PASS: `test:v104-copy-as` 3 of 3 (A4, A5, A6); `vitest run tests/unit/v104-copy-as.test.ts` 16 of 16 (after the sync with main). `pnpm check`: format, lint, typecheck and boundaries pass; `test:unit` passes but for `p3-b0r-identity`, the known Node 22 failure. Headed Chrome and Edge on the main PC: NOT RUN yet. Screenshots: [the menu](../evidence/v104/menu.png), [the notice](../evidence/v104/notice.png).
- Process: the contract, the implementation and the tests come in one PR and are reviewed together, as the project's coordinator runs items since 2026-12-24; there was no separate contract review before the implementation.
- Review of the contract and the diff (2026-12-25): NOT READY, two blocking findings in test code, no bug found in product code. Applied: the kept clipboard content no longer leaves the browser and the suite records no trace (it could have been written to a trace file of a failed run); the three new types moved from the frozen export baseline to the added list, so their comments are checked; the page under test is closed before the restore, which retries; tests of V104-C3 and of the PNG failure reason; this record of `pnpm check`; a corrected code comment and the row menu's group order above.
- Second review (2026-12-25): NOT READY, one blocking finding. Applied: one worker for the suite (Chrome and Edge in parallel could each have kept the other's seed and lost the owner's content); clipboard text is compared in the page; the restore runs also when the keeper page cannot come to the front; the keeper's own test never runs on Windows; the disclosures above on copies made during a run and on the clipboard history marker.
- Third review (2026-12-25): READY WITH FOLLOW-UPS, no blocking finding. Applied: an empty or zero-byte first read of the clipboard is read again for 2 s before it is believed, and the disclosures on the clipboard history.
- After the sync with main at `d3808a41` (2026-12-25), which brought the command search of V-98: its list is built from the shortcut list's names, so "Copy as PNG" had become an entry the editor refused. Section V104-M2 and its tests were added; reviewed as a fourth round.
- Fourth review (2026-12-25, at `a8e24302`): READY WITH FOLLOW-UPS, no blocking finding. Applied: the disclosures on a host binding of the same chord and on the untested parts, and a pointer in the V-98 contract. Container run after the sync: `test:v104-copy-as` 3 of 3 and `test:v98-command-search` 10 of 10, headless.
- Headed record (main PC, 2026-12-25 04:16 to 04:20 KST, at `ed2f715d`), all PASS in one round, 86 passed, 2 skipped, none failed: in Chrome and in Edge each `test:v54-copy-style` 1/1, `test:v96-layer-search-menu` 6/6, `test:v94-shortcuts` 6/6, `test:v98-command-search` 10/10, `test:m8-next-host` 18/18, and `test:v104-copy-as` run alone with V104-A4 and V104-A5 passed and V104-T1 skipped as designed. The server answered the geometry kernel's WASM (570,676 bytes). V104-A1 to A7 are met. Not verified on that PC: putting real clipboard content back, since V104-T1 never runs on Windows and the clipboard held no text, HTML, image or file during the run; the keeper's restore of content is shown only by V104-A6 in the container.
- Sync with main at `0dce0316` before the merge (V-100, V-102, V-103): the conflicts were list lines in documents and `package.json`, one code comment, the separator count of a unit test (now 10 with V-102's group) and the group positions in a V-102 unit test, which follow the "Copy as" group; no product code beyond that. The headed run on the main PC was before this sync; at the synced head only the container ran: the unit suite (the known Node 22 failure apart) and `test:v104-copy-as` 3 of 3, `test:v102-select-same` 2 of 2 and `test:v98-command-search` 10 of 10 headless.
