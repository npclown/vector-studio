# V-178 contract: folders and order for styles and variables

Status: DRAFT 2027-01-02, waiting for the independent contract review; Full tier (two public commands and user-visible behavior). Visualization-track item [V-178](d9-visualization-track.md#status-index), item 3 of the ranked gap audit of 2027-01-02, picked by the coordinator under the user's instruction of 2027-01-02 to go on with new work without asking. The questions of section 8 take the recommended option (추천안 자동 채택, recommended option auto-adopted, 2027-01-02). Written from main `7329d5b`. This document plans; the code starts in new threads.

## 1. Need

A document holds five tables of named entries: `colorStyles` ([V-39](viz-v39-styles-variables-contract.md)), `textStyles` ([V-81](viz-v81-text-styles-contract.md)), `effectStyles` ([V-88](viz-v88-effect-styles-contract.md)), `gridStyles` and `variables.items` ([V-138](viz-v138-variable-aliases-frame-modes-grid-styles-contract.md)). The Styles panel lists each in table order, a new entry goes to the end, and no command moves one: the only way to reorder is to remove an entry, with every connection to it, and make it again. A file with fifty styles is one flat list.

This item reads "/" in a name as folders, shows each list as folders that open and close, and lets a person reorder entries and folders by dragging or by keys, and rename a folder with everything in it.

## 2. Starting point and format

Read at `7329d5b`:

- Each table is an array, written and read in its order (`packages/model/src/parse.ts`, `serialize.ts`). No reader sorts it. The alias check (`checkAliases`) reads types and loops from the whole set and does not depend on the order of `items`.
- A name is any valid text of 1 to 200 characters (`readTableName`, `validName`): "/" is allowed today and has no meaning.
- Names and order decide nothing that is drawn: bindings, aliases and overrides name entries by `id`.

**V178-S1 no format change.** The stored names and arrays stay as they are, `FORMAT_REVISION` stays what it is when each unit merges, and nothing new is stored: which folders are open is not part of the document. A document written after this item is read by every build that reads its revision today; an older build shows the names with their "/" in one flat list, in the stored order, and loses nothing when it saves. A document from an older build opens unchanged, and one without "/" in any name looks as it does today.

## 3. Folders (reading names)

**V178-F1 path.** The path of a name is the name split at every "/", each part trimmed of white space at both ends (`String.prototype.trim`), and empty parts left out. With two or more parts, the parts but the last are the entry's folders, the outermost first. With one part or none ("/", " / "), the entry is in no folder. Two entries are in the same folder when their folder parts are equal by code units, so "Brand / Blue" and "Brand/Red" share the folder "Brand", and "brand/Red" does not. The stored name is never rewritten by reading it.

**V178-F2 shown order.** Each table is shown as a tree. The siblings of one level are the entries directly in that folder and its direct sub-folders, mixed, and a sibling's place is the table position of its first entry (for a folder, the earliest entry anywhere inside it). The shown order of the table is this tree read depth first. A table without folders is shown in table order, and after V178-C1 has written a shown order to the table the two are equal. The five tables are apart: a style's folder and a variable's folder with the same name have nothing to do with each other.

F1 and F2 are pure functions of `ui` (a new file beside `styles-model.ts`), exported for hosts that build their own lists. The model and the commands know no folder.

## 4. Commands (U1)

`table` is one of `colorStyles`, `textStyles`, `effectStyles`, `gridStyles`, `variables`. Both commands join `TABLE_COMMANDS` and follow every rule the table commands have for when they run. Each is one undo step, changes only what it names, returns empty `ids`, and leaves every node, binding, alias, value and mode as it is, so nothing is drawn again.

**V178-C1 `reorderTable { table, ids }`.** Writes the table in the order of `ids`, which holds every ID of the table exactly once. The checks in order: `editor.invalid-command` at `/table` (not one of the five), then at `/ids` (no array of strings, a repeated ID, an ID the table does not hold, or an ID missing; a table the document does not hold has no IDs and takes only the empty list). The order it already has records no step.

**V178-C2 `renameTableEntries { table, names }`.** `names` is a list of 1 to 1,000 entries, each exactly `{ id, name }`. Every named entry takes its name, as the table's own update command does for a name alone, all together or not at all. The checks in order: `editor.invalid-command` at `/table`, at `/names` (no array, empty or too long, an entry that is not exactly the two keys with a string `id`, a repeated ID), at `/names/<i>/name` for the first name that is not valid, then `editor.unknown-style` or, for `variables`, `editor.unknown-variable` for an ID the table does not hold. When every name is the one the entry has, no step is recorded. U1's thread first reads that no update command does more on a name change than store the name, and reports a mismatch before it writes code.

The whole order is sent, not one entry and an index, because one dragged folder moves many entries, and because the order a person sees comes from F2: an index in the table would name a place the screen does not show (Q2).

## 5. Styles panel (U2)

**V178-P1 lists.** Each of the five lists of the Styles panel shows its table by F2. A folder is a row with a button that opens and closes it (`aria-expanded`, named `Folder <path>`, the path joined with " / "), then its name field; its entries and sub-folders follow, each level 12 px further in. Folders start open; which are closed is kept while the panel is mounted and is lost on reload. A folder that a rename or removal empties disappears. An entry's row keeps its controls and its name field shows the full stored name (Q1), so typing "/" into a name puts the entry into a folder, and the entry then shows at that folder's place without a change of the table. The numbers in the rows' accessible names and test IDs (`style-<n>`, `variable-<n>`, …) count the shown order, which is the table order for every document without folders.

**V178-P2 handles and drag.** Every entry row and folder row starts with V-159's grip button, named `Move <kind> <name>` (`Move folder <path>`), with V159-U1's tooltip, when its level has two or more siblings. A press drags the sibling among the siblings of its own level only, under V159-U2's rules (4 px, nearest gap, none beside itself or 32 px outside the level's rows, Escape, a lost pointer or a removed entry end it, half opacity, the 2 px line, one command on release). The drag and key code is `usePageDrag` and `page-drag.ts`, one per level, whose elements are that level's siblings; a folder's block (its row and everything in it) is one element. A release sends one `reorderTable` with the shown order after the move, so a folder's entries land together and the table equals what is shown. A closed folder is dragged like an open one. The marks are `data-table-dragged` and `data-table-drop`.

**V178-P3 keys.** On a focused grip, Alt+ArrowUp and Alt+ArrowDown (and Left, Right) move the sibling one place among its siblings, as V159-U3: one step each, nothing at the ends, the default prevented, the focus kept on the moved grip.

**V178-P4 folder name.** A folder row's field holds the folder's own part (its last). Committing a text renames the folder with one `renameTableEntries`: in every entry inside it, at any depth, the parts up to and including this folder are replaced by the parts of the outer folders followed by the typed text read by F1, and the name is written again as its parts joined with "/". So "Main" renames, "Core/Main" puts the folder into a new or existing folder "Core" beside it, and a text without parts (empty, "/") removes this level and leaves its content in the outer folder. A name that would pass 200 characters refuses the whole rename with the panel's usual status line, and the field shows the old name again. The field has V-164's keys.

**V178-P5 other lists.** Every menu and list that offers styles or variables (the Style, variable and alias menus of `BindMenu`, the text, effect and grid style menus, the colour picker's lists of V-149, the text style menu of instance layers of V-172) offers them in the shown order with full names. They gain no folder rows.

**V178-P6 words.** New keys in both catalogues of `ui` (English, Korean) for the folder button, the grip names of the five kinds and of a folder, and the folder name field; U2's thread lists them in the record.

## 6. Acceptance criteria

| ID | Criterion | Evidence | Unit |
| -- | -- | -- | -- |
| V178-A1 | C1 for each of the five tables: a reversed order, one entry moved, and the same order (no step); one undo step whose undo and redo restore the document exactly; the nodes and every other table are the same objects; the projected page is unchanged with bound fills, an alias chain and a mode on a frame; every code and path in order, with a repeated, unknown and missing ID, a non-array, and an empty list for an absent table | Unit | U1 |
| V178-A2 | C2 for each table: two names changed in one step, undo and redo exact; equal names record no step; a refused command (each code and path in order, also the 201st character and the 1,001st entry) leaves the document the same object; the result equals the update commands run one by one | Unit | U1 |
| V178-A3 | S1: a document with names that hold "/" and a changed order is written and read back equal with the `formatRevision` it had; the committed fixture of such a document parses with the parser of the tag before U1 (the test imports nothing new from the model); the random command test (`tests/support/v131-random.ts`) gains both commands, and every accepted command leaves a document that parses | Unit | U1 |
| V178-A4 | F1, F2 as a table of cases: no "/", one and three levels, spaces around parts, empty parts, "/" alone, a leading and a trailing "/", case, a folder whose entries are scattered in the table, a sub-folder met before its parent's own entries; the shown order of a table without folders is the table order; after `reorderTable` with the shown order, F2 of the new table is the identity | Unit | U2 |
| V178-A5 | The panel model: for each sibling and each gap and key step of trees of one to three levels, the `reorderTable` sent, null where nothing moves; for a folder rename the `renameTableEntries` sent for a plain name, a name with "/", an empty name, names with spaces, and the refusal past 200 characters; the option lists of P5 follow the shown order | Unit | U2 |
| V178-A6 | Studio, colour styles "Brand/Blue", "Grey", "Brand/Red": the list shows the folder "Brand" with Blue and Red, then Grey; closing the folder hides two rows and keeps Grey; a drag of Grey's grip above the folder gives the table Grey, Blue, Red in one undo step, with the half opacity, one mark and a recorded screenshot during it; a drag of Red above Blue inside the folder; undo restores each; a rectangle bound to Red keeps its fill and its chip throughout; a reload keeps names and order | Browser | U2 |
| V178-A7 | Studio: the same drag and key checks for a variable and for one of the text, effect and grid styles; Alt+ArrowDown on a folder's grip moves the whole folder one sibling down and keeps the focus; at the ends, without Alt and with Shift nothing moves; Escape, a release beside the dragged row and one outside the level change nothing; a grip is absent where a level has one sibling | Browser | U2 |
| V178-A8 | Studio: renaming the folder "Brand" to "Core" renames both entries in one undo step; "Core/Main" nests it; an empty name dissolves it; typing "Brand/Grey" into Grey's own field moves Grey into the folder without a `reorderTable`; a refusal shows the status line and the old name | Browser | U2 |
| V178-A9 | Studio: the fill Style menu, a variable menu and the colour picker's style list show the entries of A6 in the shown order with full names; with no "/" in any name, the Styles panel's control list (by accessible name) is today's plus the grips, and every row is as high as before and on one line at the studio's width with a 17 px scrollbar | Browser | U2 |
| V178-A10 | `pnpm check` passes. Headless in the cloud and headed in Chrome and Edge on the main PC, U2: the new suite `test:v178-table-folders`, and `test:v39-styles`, `test:v149-colour-picker`, `test:v157-paste-tables`, `test:v159-reorder-properties`, `test:v97-page-reorder`, `test:v164-field-keys`, `test:v162-theme`, `test:v146-panel-layout`, `test:v62-panel-names`, `test:v57-canvas-focus`, `test:v133-gradients`, `test:v150-label-drag`, `test:v152-spacing-units`, `test:v161-text`, `test:v92-number-fields`. U1 changes nothing a browser shows and runs `pnpm check` alone | Runs | U1, U2 |

## 7. Units and what runs beside them

- **U1 commands** (`packages/editor-core`: `table-commands.ts`, the command type in `types.ts`, the lists that name every command; `docs/host-api.md`; tests). Small.
- **U2 panel** (`packages/ui`: the new folder file, `styles-model.ts`, `styles-panel.tsx`, `colour-lists.ts`, the two word catalogues, the package's exports; `docs/requirements.md`, `docs/host-api.md`; tests; the user's hand check in Korean, every step from an empty canvas, to the project files; relaunch of :4194). After U1. Medium.

Both can run beside V-174 U3 and U4 and beside V-175 U2 and U3. U1 meets V-175 only where every command is listed (`types.ts`, the dispatch, the random test), a few lines each; V-175 adds no command, so the later merge takes both sides. U2 meets V-174 U3 and U4 in the two word catalogues and, if a unit there adds a panel control, in V-146's committed control list; it touches neither the toolbar, the layer list, the top bar nor `apps/next-host`. Neither unit takes a format revision, so neither waits for V-175 U3.

## 8. Questions (recommended option adopted, 2027-01-02)

- **V178-Q1 what an entry's field shows.** (a) the full name (recommended: one field, nothing hidden, and typing is the way into and out of any folder). (b) the last part only, which reads better but needs a drag between folders that renames and reorders in one step. Adopted (a); (b) is backlog.
- **V178-Q2 the reorder command.** (a) `reorderTable` with the whole order (recommended: section 4). (b) a move of one entry to an index, as `movePage`, which cannot move a folder in one step. Adopted (a).
- **V178-Q3 where the folder rule lives.** (a) in `ui`, with generic commands (recommended: no format or model change, and a host may read names another way). (b) in the model with a `renameTableFolder` command. Adopted (a).
- **V178-Q4 open and closed folders.** (a) kept while the panel is mounted (recommended: no format change). (b) stored in the document or the browser. Adopted (a).
- **V178-Q5 drag between folders.** (a) not in this item: a drag stays among siblings (recommended: the shared hook serves one list of siblings). (b) now. Adopted (a).

## 9. Limits to tell the user, and backlog

- An entry changes folder by typing its name, or with its whole folder by the folder's name field; no drag between folders (Q5), and rows inside a folder show the full name (Q1).
- Closed folders open again after a reload. Mouse and keyboard only, as V-159; after a mouse press the keys need Tab to the grip (V-57).
- Modes keep their order; no command moves one.
- Two folders that differ only in letter case are two folders. Renaming a folder writes its entries' names in the tidy form "A/B/C", without the spaces a person typed around "/".
- V-157's paste into another file finds an entry by name and value; among entries with the same name and value, which one it finds can change with the order.
- Menus outside the Styles panel show full names in the shown order, without folder rows or search.

## 10. Documents and record

U1 updates `docs/host-api.md` (the two commands). U2 updates `docs/requirements.md` (the section "Colour styles and variables"), `docs/host-api.md` (the panel and the exported functions), and pointers here from the V-39 and V-159 contracts. Each unit updates the V-178 track row and adds its record below.
