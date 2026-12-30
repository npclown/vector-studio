# V-165 contract: export settings stored with a layer

Status: DRAFT 2026-12-30 (KST), waiting for its independent contract review; Full tier (document format, a public command, product behaviour). Planning only: this file is the contract, and each unit of section 9 is implemented in its own thread from it. Visualization-track item [V-165](d9-visualization-track.md#status-index), item 19 of the ranked gap audit of 2026-12-28 ("export settings stored per layer"); the coordinator's pick under the user's standing instruction to keep going, not typed by the user. Questions V165-Q1 to Q10 (section 11) are adopted as recommended under the user's instruction of 2026-12-24 (추천안 자동 채택, recommended option auto-adopted, 2026-12-30).

Owners: this file owns the node key `exportSettings`, the command `setExportSettings`, the rows of the Export section, the file names of an export by rows, criteria V165-A01 to A10 and the units. The [V-30](viz-v30-export-contract.md), [V-45](viz-v45-export-effects-contract.md) and [V-72](viz-v72-export-formats-contract.md) contracts keep what an export holds (queries, painters, the PDF and ZIP writers, limits, messages) and the Export section without rows, [V-121](viz-v121-newer-documents-contract.md) the format revision, [V-162](viz-v162-korean-ui-dark-theme-contract.md) the words on screen, [V-146](viz-v146-panel-order-contract.md) and [V-164](viz-v164-field-keys-contract.md) the panel's order, heights and field keys, and [M8](mvp-m8-host-api-ui-contract.md) the packages' public exports. They stay in force except as section 2.2 lists.

Terms. A **row** is one export setting: a format, a scale and a suffix. A layer's **rows** are the list in its `exportSettings`. The **quick export** is the Export section as it is today: a format, a scale and a button, nothing stored. A layer **has rows** when its node holds the key.

## 1. What a person sees

1. **Rows kept with the layer.** The Export section of a selected layer has a button that adds a row: a scale (as `2x`), a suffix (as `@2x`) and a format (PNG, JPEG, SVG, PDF), with a button to remove it. A layer can hold several rows, for example PNG at 1x, PNG at 2x with `@2x` and SVG. The rows are part of the document: they are there after a reload, in a copy of the layer, and in a saved version, and adding or changing one is one undo step.
2. **One button exports every row.** For a layer with rows the Export button writes one file per row, named `<layer name><suffix>.<format>`. One file downloads as itself, several in one ZIP file. With several layers selected, each layer's rows are exported.
3. **The whole page at once.** With nothing selected, a second button exports every layer of the page that has rows, in one ZIP file.
4. A layer without rows exports as today, and so does the page with nothing selected: the quick export does not change.

Out of scope (section 10): a width or height in place of a scale, folders from a `/` in a suffix, rows on a page or on a layer inside an instance, a dialog that lists and ticks the files, a shortcut.

## 2. Starting point and changes to earlier rules

### 2.1 Starting point (main at 5a66e884)

- **Document.** No node key holds anything about export. The node reader refuses a key it does not know (`document.invalid-field`), so a new key is a format change by V121-F4. `FORMAT_REVISION` is 19 (V-161 U4). The serializer writes a node's optional keys in a fixed order that ends with `locked`, the flips, `variableMode` and `bindings`.
- **Export.** `exportScene { ids? }`, `exportSvg` and `exportSvgOmissions` of `editor-core`, and `exportPng`, `exportJpeg` (`{ ids?, scale? }`, scale in (0, 16], V30-P1) and `exportPdf` of `react`. Hidden targets draw nothing, and an export of only such targets is null.
- **Export section** (`ExportPanel` of `ui`, mounted only by the studio layout of `next-host`). A format choice, a scale choice (0.5x, 1x, 2x, 3x, 4x; disabled for SVG and PDF) and a button that exports the selection, or the page with nothing selected, as one file named by V30-S1 (`<name>.png`, `<name>@2x.png`). With two or more targets a checkbox exports each by itself into one ZIP file, or one PDF with a page each (V72-B1 to B3, U1). The choices live in React state: they are lost on reload and are the same for every layer. File names, the ZIP name and the order of targets are pure functions of `ui/export-model.ts`; the ZIP writer is `ui/zip.ts`.
- **Words.** Every word of `ui` is a key of the English and Korean catalogues (`messages-en.ts`, `messages-ko.ts`; `tests/unit/v162-words.test.ts` fails for a word without a key, V-162 L4). A line that follows from a result is kept as a function of the catalogue and written when drawn, so that it follows a change of language.
- **Copies.** `duplicateNodes`, `paste`, `pasteReplace` and `duplicatePage` make nodes with fresh IDs from whole nodes; `convertToPath`, `flattenNodes`, `createSymbol` of one frame and `detachInstances` keep the node's ID; `outlineStrokes` may replace a layer by a new one; `detachInstances` fills the frame with copies of the instance's expansion. An instance's inner layers are not nodes: they are drawn from the component's nodes and the instance's overrides, and `NodeOverride` has no key about export.

### 2.2 Changes to earlier rules

- V121-F4: revision 20 (S3).
- V30-U1 and V72-U1 (the Export section): they describe the section for a selection of which no layer has rows, and for no selection. Section 5 adds the add button to it, the rows for a selection with rows, and the page button. V30-S1 (file names) and V72-B2 (the ZIP and its names) hold for the quick export; an export by rows is named by section 4.
- V162's rule on words: the new words of section 5 enter both catalogues in the unit that shows them.
- `docs/requirements.md` (the export lines), `docs/host-api.md` (the command, the node key, how a host exports by rows with the existing functions): each unit adds the sentences it makes true, and a pointer to this file at V30-U1 and V72-U1.
- Nothing changes for a document without the key: its text, its scene and every export of it are what they are today, byte for byte (A01, A08).

## 3. Model, format and command (U1)

- **V165-S1 the key.** A node of any type may hold `exportSettings`, an array of 1 to 16 rows. A row is an object with the keys, in this order:
  - `format`, required: `'png'`, `'jpg'`, `'svg'` or `'pdf'`.
  - `scale`, optional: a finite number greater than 0 and at most 16 (V30-P1's range). A missing key means 1. It is kept for every format and used by PNG and JPEG only.
  - `suffix`, optional: a string of at most 64 UTF-16 code units with no character from U+0000 to U+001F, no U+007F and no surrogate without its pair. A missing key means the empty string.

  A reader accepts `scale: 1`, `suffix: ''` and an empty array and drops them, so a validated node has the key only with at least one row, and a row has `scale` and `suffix` only when they differ from the defaults. Anything else (not an array, more than 16 rows, a row that is not an object, a missing or other `format`, another key, a value outside the rules above) is `document.invalid-field` at its place, as `/nodes/<id>/exportSettings/1/scale`. Two equal rows are allowed. The model exports the type `ExportSetting` and the constant `MAX_EXPORT_SETTINGS` (16).
- **V165-S2 serializer.** `exportSettings` is written after the flips and immediately before `variableMode` and `bindings`, each row with its keys in S1's order.
- **V165-S3 format revision (V121-F4).** U1 raises `FORMAT_REVISION` to 20 with the entry `{ revision: 20, item: 'V-165 export settings', uses }`; `uses` is true when a node holds `exportSettings`. A document without one is written byte for byte as before, with the stamp it had. No `schemaVersion` change and no migration.
- **V165-C1 command.** `setExportSettings { ids: readonly string[]; settings: readonly ExportSetting[] | null }` replaces the rows of each listed node with `settings`, and removes them with `null` or an empty array. `ids` is checked as `setLayerState` checks its `ids` (nodes of the active page). `settings` is checked by S1's rules with `editor.invalid-command` at the path, as `/settings/1/scale`; a refusal changes nothing. The stored rows are the normalized ones of S1. The command is one undo step, and no step when every listed node already holds equal rows (equal in length and, row by row, in format, scale and suffix after S1's defaults). It returns empty `ids` and leaves the selection as it is. Like the other property commands it does not look at `locked`.
- **V165-C2 who keeps the rows.** A node that keeps its ID keeps its rows through every command, whatever else changes (`setFrames`, `convertToPath`, `flattenNodes`, `createSymbol` of one frame, `detachInstances` for the frame, `swapInstance`, a move to another parent or page). A copy with a fresh ID made from one whole node keeps them: `duplicateNodes`, `paste`, `pasteReplace` (the pasted layer's rows, not the replaced one's), `duplicatePage`. The layer by which `outlineStrokes` replaces one layer takes that layer's rows. A node made around or from several nodes starts without rows: `groupNodes`, `createFrame`, `createSymbol` that wraps, `booleanNodes`, `combineAsVariants`. `createInstance` makes an instance without rows, whatever its component holds (Q6).
- **V165-C3 instances.** An instance node holds its own rows as any node does. The expansion of an instance never holds the key: the nodes of an expansion are made without it, so the scene, the override machinery and `detachInstances`' copies of inner layers have none, and the rows of a component's inner layers belong to the component alone. Rows are no part of an override, a component property, a variant, a style, a variable binding, "Copy style" and "Paste style", "Select same", selection colours or copied CSS.
- **V165-C4 clipboard.** A copied layer carries the key in its node, so a paste in the same file or another one keeps the rows; the fragment's own version does not change. A tab on a build before U1 refuses such a fragment as it refuses every later addition and loses nothing (V-121 section 6).
- **V165-C5 older and newer builds.** A build before U1 answers `document.newer-version` for a document with rows and keeps it without writing over it (V121-F3, F5); a document from which the last row was removed is revision 19 or lower again and opens there. A build before V-121 refuses it as damaged, as for every addition since. A build with U1 reads every older document unchanged.

## 4. An export by rows (U2)

- **V165-X1 one file per row.** The file of a row of layer `id` is what the quick export gives for `ids: [id]` with the row's format, and for PNG and JPEG its scale: the same queries and functions, so the same bytes (V-30, V-45, V-72; a PDF is one file with one page). A layer whose export is null (hidden, or inside a hidden layer) gives no file.
- **V165-X2 targets and order.** For a selection: the selected layers that have rows, in V72-B1's order (rows of the page from top to bottom, left to right), and within a layer its rows in stored order. For the page button: every node of the active page that has rows, at any depth, a component's inner layers included, in the same order. A selected layer and a selected layer inside it both count.
- **V165-X3 file names.** A row's file is `<base><suffix>.<ext>`, with `ext` the format (`jpg` for JPEG) and no `@<scale>x` added by itself: the suffix is exactly what the person stored. `<base><suffix>` is made safe as V30-S1 makes a name safe, with the layer name cut first so that the whole is at most 100 units and the suffix stays whole; a `/` in a suffix becomes `_`. A name already taken in the same download, ignoring case and Unicode form as V72-B2 does, gets ` 2`, ` 3`, … after the base and before the suffix.
- **V165-X4 the download.** One file downloads as itself. Two or more go into one ZIP file by V72-B2's writer and limits: `<layer name>.zip` when all files are of one layer, `export.zip` for several layers, `<page name>.zip` for the page button.
- **V165-X5 failures and notes.** As V72-B3: if one file fails nothing downloads and the message ends with `: <file name>`; the messages for a too large image, PDF or ZIP are the existing ones. When no file comes out, the section says "Nothing to export". The note on background blurs left out of SVG files (V45-U1) counts the layers over all SVG files of the download.
- **V165-X6 where the functions live.** The names and the list of files are pure functions of `ui/export-model.ts` (`settingFiles`, exported, with TSDoc), given the targets, their names and their rows; `ExportPanel` runs them. No new query and no new function of `react` (Q9).

## 5. The Export section (U2, U3)

- **V165-P1 without rows.** For a selection of which no layer has rows, the section is today's quick export plus one button with the accessible name "Add export setting", placed in the row of the format and scale choices so that the section is no taller than today. With nothing selected the section is today's, plus P6's button.
- **V165-P2 adding.** "Add export setting" sends one `setExportSettings` for the selected layers with their rows and one more row. The new row is PNG at the smallest of 1, 2, 3 and 4 that no PNG row of the list uses, else 1, with the suffix `@<n>x` when `n` is not 1 and none when it is 1. With 16 rows the button is disabled. When the selected layers hold different lists (P5), the new list is the one new row alone for every selected layer.
- **V165-P3 with rows.** For a selection whose layers all hold equal lists, the section shows the rows in place of the quick export's format and scale choices and of the "separately" checkbox. Each row has, in this order: a scale choice (the five scales of the quick export, and the stored scale as a sixth choice when it is another number; disabled for SVG and PDF), a suffix text field, a format choice and a remove button. Their accessible names are "Export scale, row {n}", "Export suffix, row {n}", "Export format, row {n}" and "Remove export setting, row {n}". Below the rows stand "Add export setting" and the Export button.
- **V165-P4 changing.** A change of a choice, a committed suffix (Enter or leaving the field, with V-164's keys) and a remove each send one `setExportSettings` with the whole new list for all selected layers: one undo step, none without a change. A suffix that S1 refuses is not sent and the field shows the stored text again. Removing the last row returns the section to P1.
- **V165-P5 mixed.** When the selected layers hold different lists, some none included but at least one with rows, the section shows the line "Mixed export settings" in place of rows, with "Add export setting" (P2) and the Export button.
- **V165-P6 the buttons.** With rows in the selection (P3, P5) the Export button exports by section 4. Its text is "Export {name}" for one file, with the layer's name, and "Export {count} files" for more, counting the rows of the selected layers; its title is the download's file name. With nothing selected, a second button "Export all saved settings" stands under the page's Export button and exports by rows over the page (X2). It is always enabled on a page with layers and finds its targets when pressed, so no selector walks the page while a person works; with no row on the page it shows "No layer on this page has export settings".
- **V165-P7 words.** Every word above is a key of both catalogues (prefix `export.`), the Korean words by the terms of V-162's section 11; lines that follow from a result are kept as functions of the catalogue as today. Scale and format texts (`2x`, `PNG`) are the same in every language. The `aside` layout and `?bench=1` do not mount the section and do not change.
- **V165-P8 hand check.** U3's thread writes the user's hand check for the whole item, every step from an empty canvas with the exact words on screen.

## 6. Other readers

- The renderer, the projector, hit testing, snapping, auto layout, `visualBounds`, the export queries, "Copy as PNG/SVG/CSS", the SVG import, named versions and the stored-file list do not read the key. A named version and an autosaved file hold it as part of the document text.
- A host reads a layer's rows from its node (`useNode`, the `node` and `document` queries), writes them with `setExportSettings`, and exports a row with `exportPng`, `exportJpeg`, `exportSvg` or `exportPdf` as today.

## 7. Overlap with work in progress

- **V-162 L7** (language choice and the studio's own words) is being coded in `apps/next-host` and may touch `ui` where a kept line must follow the language. U1 adds no word and touches neither `apps/next-host` nor `ui`'s catalogues. U2 and U3 add keys to `messages-en.ts` and `messages-ko.ts`, change `export-panel.tsx` and `export-model.ts`, and add no file under `apps/next-host/src`; they start after L7 has merged, so that the catalogues and the word tests are L7's final ones. If L7 moves how `ExportPanel` keeps its result lines, U2 follows L7's form.
- **Format.** One format change is open at a time (V-121): U1 takes revision 20 only if no other unit has taken it by then, else the next free number, with S3's entry renumbered in the same pull request.

## 8. Acceptance criteria

The studio criteria have a new spec, `tests/v165-export-settings/`, with its own config and the script `test:v165-export-settings` (studio pages cannot sit in `tests/m8-next-host`, as for V-30). It reads downloads as `test:v30-export` does. No test presses a system-level key.

| ID | Criterion | Evidence |
| --- | --- | --- |
| V165-A01 | S1 to S3: the key parses, validates and serializes in order on a rectangle, a text, a frame, a component, an instance and a boolean; `scale: 1`, `suffix: ''` and `[]` are accepted and dropped; each refusal of S1 with its path (17 rows, unknown key, bad format, scale 0, 16.5, NaN and a string, a suffix of 65 units, with U+0007 and with a lone surrogate); revision 20 with the key, the old stamp without it, the next number answers `document.newer-version`; the committed fixtures without the key are byte-equal | Unit (model) |
| V165-A02 | C1: replace, remove by `null` and by `[]`, normalization, one step, no step for equal rows, each refusal with its path and nothing changed, `ids` refusals as `setLayerState`, a locked layer takes it, undo and redo | Unit (editor-core) |
| V165-A03 | C2 to C4: the rows after each command C2 names (kept, copied or absent as it says), one test a command; an instance's expansion and a detached instance's inner copies hold no key while the frame keeps the instance's; the scene and the export scene of a document are deep-equal with and without rows; a fragment with rows pasted into another document keeps them; "Paste style" does not carry them | Unit (editor-core) |
| V165-A04 | C5: the build of U1's parent commit opens a stored document with rows with the newer-version sentence and leaves the stored text untouched; after the last row is removed in the new build, the old build opens it | Once by hand steps of the V-121 record on the main PC, in U1's headed run |
| V165-A05 | X2 to X4, X6: `settingFiles` for one layer with one row, with three rows, two layers, equal rows (the counter), names that differ only in case, a 100-unit name with a suffix, a suffix with `/` and `:`, JPEG's `jpg`, no `@2x` by itself; the download name in the three cases of X4; the order by position and stored order | Unit (ui) |
| V165-A06 | P1 to P7: the section in the four states (no rows, rows, mixed, nothing selected) with its controls, accessible names and order; the command each control sends, and none without a change; P2's new row for lists with 1x, with 1x and 2x, with four PNG rows, with 16 rows, and for a mixed selection; a stored scale of 1.5 shown as a sixth choice; a refused suffix; the button texts and title; both catalogues hold every new key and the word test passes; the section's height without rows equals today's (measured in the studio spec) | Unit (ui); A07 for the height |
| V165-A07 | In the studio, Chrome and Edge headed: from an empty canvas a rectangle gets three rows (PNG 1x, PNG 2x `@2x`, SVG); the download is `<name>.zip` with exactly `<name>.png`, `<name>@2x.png`, `<name>.svg`; the PNG files have the sizes of 1x and 2x and equal the quick export's bytes for the same layer and scale; undo of each step; reload keeps the rows; a copy of the layer has them; a second layer with one row and both selected show "Mixed export settings" and export `export.zip` with four files; one row left gives one file, not a ZIP; a hidden layer gives "Nothing to export" | Browser `test:v165-export-settings`, headed |
| V165-A08 | Nothing else moved: `pnpm check`, `pnpm build`, `pnpm test:unit`, and headed on the main PC `test:v30-export` (unchanged tests, all passing), `test:m8-next-host`, `test:m5-next-host` and `test:v66-stored-files` in U1, the first two and `test:v104-copy-as` in U2 and U3. If a walk of the Tab key in a studio spec passes the section, the unit updates it and says so | Headed |
| V165-A09 | U3: with nothing selected, "Export all saved settings" on a page with rows on a top-level layer, on a layer inside a frame and on a component's inner layer downloads `<page name>.zip` with their files in X2's order; a hidden layer's rows are left out; on a page without rows the sentence shows and nothing downloads; another page's rows are not exported | Unit (ui) and browser `test:v165-export-settings`, headed |
| V165-A10 | In every unit: new exports carry TSDoc and enter the M8 export lists (`ExportSetting`, `MAX_EXPORT_SETTINGS`, `settingFiles`); `docs/host-api.md` and `docs/requirements.md` hold the sentences the unit makes true; a looked-at screenshot of the section in each state is in the unit's record (U2, U3) | M8 tests, review |

## 9. Units

Each unit is one pull request from its own thread, in this order, with its own independent code review and a headed run on the main PC.

| Unit | Holds | Criteria | A person sees |
| --- | --- | --- | --- |
| U1 | Model, parser, serializer, revision 20; `setExportSettings`; C2 to C4 in the commands, the expansion and the clipboard; type exports through `editor-core`, `react` and `ui` | A01 to A04, A08, A10 | Nothing in the studio; a host can store rows through the command |
| U2 | `settingFiles`, the rows in the Export section, the export by rows for a selection, the words, the studio spec | A05 to A08, A10 | **The first unit a person sees**: rows on a layer, kept in the file, exported by one button |
| U3 | "Export all saved settings" for the page; the user's hand check | A08 to A10 | Every layer with rows on the page in one ZIP file |

U2 needs U1 and starts after V-162 L7 has merged (section 7); U3 needs U2. The studio at :4194 is relaunched after U2 and U3, and after U1 it is not rolled back below U1 for a document with rows (V-121).

## 10. Limits to tell the user, and backlog

- A row has a scale, not a fixed width or height (Figma's `512w`), and a `/` in a suffix makes no folder. Scale is not used for SVG and PDF.
- A new instance does not take the rows of its component, and a layer inside an instance cannot hold rows; Figma copies a component's rows to its instances. The rows of a component's own inner layers are exported from the component, also by the page button.
- The page button exports the active page only and offers no list to tick; other pages are exported one at a time. No shortcut (Figma's Ctrl+Shift+E opens Edge's search panel).
- A suffix is exactly what is stored: changing a row's scale does not change its suffix, as in Figma.
- A layer with rows no longer offers the quick export; removing the rows brings it back. Several files always come as one ZIP file, a PDF row as a file of its own with one page.
- Builds before U1 refuse a document or a copied layer with rows and keep it (V-121); remove the rows to open it there.
- A selection of very many layers is compared row by row at each change, as the panel's other sections compare their values. Not measured.
- Backlog: width and height rows; folders by `/`; rows on a page; a list of files to tick before a page export, and all pages at once; a command search entry and a key; `exportBySettings` in `react` for hosts without `ui`; rows taken by new instances; per-row options (background colour for JPEG, "contents only").

## 11. Questions (recommended option first; all (a) adopted, 추천안 자동 채택 2026-12-30)

- **V165-Q1 where the rows live.** (a) An optional key on the node, like `locked`: they travel with copies and need no second table. (b) A table of the document keyed by node ID: every command that makes or deletes a node must keep it in step.
- **V165-Q2 what a row holds.** (a) Format, scale and suffix. (b) Also a width or height, colour profile and "contents only": more painter rules than the audit's item asks for.
- **V165-Q3 the quick export.** (a) It stays for layers without rows and for the page, and rows replace it only where a layer has them: every existing test and habit holds, and exporting once does not change the document. (b) Rows only, as in Figma: a person must store a row, an undo step and a save, before any export of a layer. (c) Both shown together: two export buttons for one layer.
- **V165-Q4 scale for SVG and PDF.** (a) Kept in the row and not used, so that a change of format and back keeps the scale. (b) Refused by the reader for those formats: a stricter format, and the panel must drop and restore the value.
- **V165-Q5 the suffix and the scale.** (a) The suffix is only what is stored, and a new row at 2x starts with `@2x`. (b) `@2x` is added by itself as in the quick export: a person cannot name a 2x file without it.
- **V165-Q6 instances.** (a) An instance starts without rows and has its own; expansions never hold the key. (b) Instances take their component's rows, as in Figma: the page button would write one file for every instance of every icon, and a rule for when an instance's rows stop following the component is needed.
- **V165-Q7 the command.** (a) One command that replaces the whole list. (b) Add, change, remove and move commands: four public commands for a list of at most 16 short rows.
- **V165-Q8 several files.** (a) One ZIP file, with V-72's writer. (b) A download per file: browsers ask for permission after the first and may block the rest.
- **V165-Q9 the page export.** (a) A button that finds its targets when pressed, over the active page. (b) A dialog that lists every file with a tick box, over all pages: backlog.
- **V165-Q10 a shortcut.** (a) None now. (b) Ctrl+Shift+E as in Figma: taken by Edge, and a test of it would press a browser-level key.

Hard to undo once documents are saved: the key name `exportSettings`, the row keys and their ranges, and that a missing `scale` means 1.

## 12. Record

- 2026-12-30 (KST): drafted at main 5a66e884.
