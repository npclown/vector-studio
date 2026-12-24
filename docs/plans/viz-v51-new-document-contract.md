# V-51 contract: a "New file" button in the studio

Status: DONE 2026-12-23 (#613), Full tier (user-visible behavior). Visualization-track item [V-51](d9-visualization-track.md#status-index). The user approved the button on 2026-12-23 ("어 진행해", to the coordinator's proposal of a new-document button). Questions V51-Q1 to V51-Q3 (section 5) are adopted as recommended under the user's standing instruction of 2026-10-24 (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

Since V-43 the studio at `/` saves and restores the last document, so a reload no longer gives an empty one. Starting fresh needs deleting everything by hand. The browser holds one document per profile, so a new document replaces the saved one usually within about half a second, and clears undo. It must therefore never do so unasked.

## 2. Behavior

*V-66 amendment (2026-12-24, [V-66 contract](viz-v66-stored-files-contract.md)):* where the browser stores files, "New file" adds a file, leaves the current one stored, and asks only when work is not stored (V66-H6, H7). H3 and H4 below stay for a studio without persistence (`?persist=0`); H1, H2 and H5 are unchanged, except that a new file is also made from a blank canvas after a failed restore.

**V51-H1 button.** The studio's file controls gain **New file** (accessible name "New file") before "Save file". The M8 layout does not get it: its first row has no width left. It is disabled while saved work is being opened (`restoring`), since a new document then would meet V43-H5's conflict.

**V51-H2 blank document.** A document is blank when it equals the one the studio starts with, IDs aside: one page named "Page 1" with no background, guides or other setting, no nodes, no styles, variables or images (a unit test holds the host's copy equal to a new editor's document). The check runs at the press, on the live document. On a blank document New file asks nothing and leaves the document and its undo history alone (an undone drawing can still be redone); it only resets the camera and clears the file status.

**V51-H3 question.** Otherwise it opens a modal dialog, "Start a new file?", saying that the current document will be replaced and that this cannot be undone, with three buttons:

- **Save file** downloads the document as the top bar's button does. The dialog stays open and says that the download has started and to check it first. The browser does not tell a page whether a download was kept, so saving never starts the new document by itself.
- **Cancel** (or Escape) closes the dialog and changes nothing. Opening the dialog clears a focused instance layer (V-37), whose Escape would otherwise take the first press.
- **Start new** does H4.

While the persistence status is a conflict the dialog also says that other saved work exists in this browser and is kept unless "Save this version" is pressed. Focus starts on "Save file", so Enter does not discard anything and a held Enter presses only once, and returns to the New file button on closing. Amended by [V-57](viz-v57-canvas-focus-contract.md): after a pointer press on Cancel or Start new it goes on to the canvas.

**V51-H4 new document.** The studio loads the blank document through `loadDocument`, as "Open file" does: undo, selection and scope are cleared and the first page is active. The camera goes to the origin at 100%. A stale file status ("File opened") is cleared; a refused load shows its code there. The persistence session needs no change. With autosave attached and no conflict, the load schedules the usual write. In a conflict (V43-H3, V43-H5) the stored entry stays until "Save this version" is pressed, which then replaces it with the new document. After a failed open or restore autosave stays off, the stored entry stays and the new document is not saved, as the status bar already says.

**V51-H5 top bar.** The V-46 layout keeps its three arrangements and its guarantee. The button and its gap take about 68 px, so both breakpoints rise by 70 px: the name is hidden below 1540 px and the toolbar moves to its own row below 1440 px (V-46: 1470 and 1370).

No package, command, schema or stored format changes. The change is in `apps/next-host`.

## 3. Acceptance criteria

- **V51-A1** H2: a new editor's document is blank; with one of a node, a second page, a renamed page, a page background, guides, a canvas grid, a colour style, a variable or an image table entry it is not. Unit test.
- **V51-A2** H4: starting new over a document with two pages, a selection and an undo history gives a blank document with its page active, nothing selected, no undo or redo, and the camera at the origin at zoom 1. On a blank document with a redo step and a moved camera, the step stays, no document event is raised and the camera is at the origin at zoom 1. A refused load returns its code and changes nothing. Unit test.
- **V51-A3** persistence: with a stored document, starting new and a flush store a blank document, and a second session restores it. The stored entry's raw value is unchanged after starting new and a flush in each of a write conflict, a restore-stage conflict (V43-H5) and a corrupt entry; in both conflicts `overwrite()` then stores the new document. Unit test (fake IndexedDB).
- **V51-A4** browser, on `/`: on an empty document New file opens no dialog. After drawing it opens the dialog with focus on Save file; Cancel and Escape keep the drawing, and Escape returns focus to New file (a pointer Cancel gives it to the canvas, V-57); Save file downloads the document with the drawing, shows the message and keeps the dialog open; Start new empties the page, clears the "File …" status, and after the save a reload restores the empty document with no prompt. In a conflict the dialog shows the extra sentence. While the restore is held (an init script delays the database open) the button is disabled. With the test hook: one Escape closes the dialog while an instance layer is focused; `?test=1` without `layout=studio` has no New file button. Playwright spec `tests/v51-new-document`, headless in the cloud and in headed Chrome and Edge on the main PC.
- **V51-A5** H5 (amends V46-A01 and A02): `test:v46-topbar` passes with its boundary widths at 1540, 1539, 1440 and 1439 px, 1400 and 1370 px among the two-row widths, and one more control counted; headless in the cloud and in headed Chrome and Edge on the main PC, whose fonts decide.
- **V51-A6** the unit suite, `test:v43-autosave`, `test:m8-next-host` and `test:v30-export` pass. The other studio suites run at 1280 px, where the bar keeps its two rows, so they are not repeated.

## 4. Disclosures

- There is still one stored document per browser profile. A list of documents is a separate, larger item, done since as V-66.
- "Start new" cannot be undone. The dialog and the file are the protection.
- Another open tab still shows the old document and does not warn on closing; an edit there becomes a conflict.
- An unfinished pen path ends when focus leaves the canvas, as with any other control, and is in neither the file nor the question. An image still being read when the dialog opens may be missing from the file, or land in the new document.
- Windows between 1370 and 1439 px now show the two-row bar, and those between 1470 and 1539 px lose the "Vector Studio" name.

## 5. Questions (adopted as recommended, 2026-12-23)

- **V51-Q1 protection.** (a) ask, with a save-to-file button (recommended: nothing hidden, no new storage). (b) keep the previous document in a second browser entry with a "bring back" control: a second New file would silently drop it, so it would need the question as well. (c) many stored documents with a list: the right long-term shape, but a product step of its own. Adopted (a).
- **V51-Q2 saving in the dialog.** (a) save and stay in the dialog (recommended). (b) one "Save and start new" button: a cancelled or blocked download would lose the work. Adopted (a).
- **V51-Q3 shortcut.** (a) none (recommended: browsers keep Ctrl+N for themselves). (b) another key. Adopted (a).

## 6. Documents and record

This item updates `docs/requirements.md` (Persistence), the V-43 contract's "New document" disclosure, the V-46 contract (section 2 ranges, A01 and A02 widths) and the V-51 track row.

- Contract review r1 (2026-12-23): NOT READY, one blocking finding (what happens to the stored work in a conflict or after a failed restore), five should-fix and eight nits; all applied in r2, mostly in the reviewer's wording. The should-fix items: Escape under a focused instance layer (H3), the button's real width (H5), where A5 runs and its 1400 px width, unfinished work (H2, section 4), and behaviours without a criterion (A2, A4).
- The Primary accepted r2 without another contract review, since the changes are the reviewer's own proposals; the diff review checks them again.
- Container run (2026-12-23, Node 22.24.0, headless Chromium), all PASS: `test:v51-new-document` 6, `test:v46-topbar` 16, `test:v43-autosave` 5, `test:m8-next-host` 18, `test:v30-export` 18. `test:unit`: every test but `p3-b0r-identity`, the known Node 22 failure. Screenshot at 1280 px, after Save file: [dialog](../evidence/v51/dialog-1280.png); the canvas shows no fill because the container has no geometry kernel or GPU.
- Diff review (2026-12-23, at `430d3b7`): READY WITH FOLLOW-UPS, nits only; applied: a held Enter pressed the dialog's buttons, the dialog had no accessible description, and wording here.
- Headed record (main PC, 2026-12-23), all PASS, the same counts in Chrome and in Edge: at `430d3b7` `test:v51-new-document` 6, `test:v46-topbar` 16, `test:v43-autosave` 5 and `test:m8-next-host` 18; at `b6cc76f`, whose only product change is in the button and its dialog, `test:v51-new-document` 6. V51-A1 to A6 are met, with `test:v30-export` headless only (18).
- With the polygon tool on, the gap between "Open file" and the toolbar is 8 px at 1540 px and 9 px at 1440 px on the main PC. Corrected by V-52 (2026-12-23): that gap is the bar's fixed minimum, not its spare room, which was about 45 px at 1540 px and 41 px at 1440 px.
