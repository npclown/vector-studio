# V-154 contract: find and replace text

Status: APPROVED 2026-12-29 (KST) under the standing rule (independent review r1 NOT READY, r2 READY WITH FOLLOW-UPS, all applied; section 8), Full tier (a public query, command, event and component, a default shortcut, user-visible behaviour). Visualization-track item [V-154](d9-visualization-track.md#status-index), item 11 of the gap audit of 2026-12-28, taken by the coordinator under the user's standing instruction to keep going with the recommended order. The questions of section 6 take option (a) (추천안 자동 채택, recommended option auto-adopted, 2026-12-29).

A user who wants to change a product name in twenty text layers has to open each of them. The layer list's search ([V-96](viz-v96-layer-search-menu-contract.md)) reads layer names only. This item finds words in the texts of a document and replaces them, one by one or all at once.

It amends the default keymap of the [M2 contract](mvp-m2-interaction-contract.md), section 7, the actions of text edit mode ([M6b](mvp-m6b-text-editing-contract.md), section 5.1), and V96-Q1, which left `Ctrl+F` to the browser (Q1 below). It uses the names and the `request` event of [V-94](viz-v94-shortcuts-contract.md) and the command search of [V-98](viz-v98-command-search-contract.md). The document format, the renderer and the dependencies do not change.

## 1. What the user can do

- `Ctrl+F` (`⌘F` on a Mac) on the canvas, or "Find and replace text" in the command search, opens a small panel at the top right of the canvas. The canvas stays usable beside it.
- Type words in "Find": the panel says how many there are. Enter goes to the next one, Shift+Enter to the previous one: its layer is selected and brought into view, and a line of the panel shows the words around it.
- "Replace" changes the one that is shown and goes on to the next. "Replace all" changes all of them as one undo step.
- "Match case" tells capitals from small letters. A menu picks "This page" or "All pages".

## 2. What is searched

- **V154-S1 places.** A match lies in one of three places where a document stores words that a user typed: a text layer; the text that a component instance stores for one of its layers (`textOverrides`); the value that an instance stores for a text property of its component (V-122), its own or one for an instance nested in it (`overrides[key].properties`). The second counts only when its key names a text layer of the instance, the third only when the shown component defines a text property of that ID. Words that an instance merely shows from its component are found once, in the component.
- **V154-S2 matching.** The words compared are the stored ones, across the pieces with different styles of one text. Without `matchCase`, letters compare by Unicode simple case folding; nothing else is folded. Matches do not overlap and are found from the start of each place. No match begins or ends inside a surrogate pair. `find` and `with` are first normalized as typed text is (M6b, section 9.1: a tab becomes a space, line breaks one form, control characters go). An empty `find` matches nothing.
- **V154-S3 order.** Pages in their order; on a page the layers in the layer list's order from the top, a container before its content; in one instance the stored texts, then its own property values, then those for nested instances, each in the stored key order; in one place by offset.
- **V154-S4 what cannot be replaced.** A match is `blocked`:
  - `'locked'`: its layer, or a container above it, is locked;
  - `'variable'`: its layer's words follow a text variable (a `characters` binding, V-147), so they are the variable's and not the layer's. Only a text layer can have this.

  Where both hold it is `'locked'`. A hidden layer (itself or a container above it) is searched and replaced like any other, and its match says `hidden: true`.

## 3. Editor (`editor-core`)

- **V154-E1 query** `{ type: 'findText', find, matchCase?, page? }` gives the matches in S3's order; without `page`, of all pages. A wrong argument type or an unknown page gives `[]`. The result is the same array while the document and the arguments are the same (one result is kept).

  ```ts
  type TextMatch = Readonly<{
    page: string;
    /** The text layer, or the instance. */
    id: string;
    /** For an instance's stored text: its key in `textOverrides`. */
    layer?: string;
    /** For a property value: the property, and the key in `overrides` for a nested instance. */
    property?: Readonly<{ id: string; nested?: string }>;
    /** The whole text of the place, and the match in it. */
    text: string;
    start: number;
    end: number;
    hidden: boolean;
    blocked: 'locked' | 'variable' | null;
  }>;
  ```

- **V154-E2 command** `{ type: 'replaceText', find, with, matchCase?, page?, match? }` replaces the matches that E1 gives for the same arguments and that are not blocked, or with `match` that one alone (named by `id`, `layer`, `property` and `start`). It is one document command: one undo step, all or nothing. It returns the changed layers' IDs in S3's order.
- **V154-E3 the words.** The new words take the style of the first replaced character (`setText` alone would take that of the character before), whatever its size. Every other character keeps its style, and every paragraph its list and level, by `setText`'s rules (V70-E6). A text layer that sizes itself is fitted again, and auto layout and instances follow, as after `setText`. An instance's stored text stays stored even where it becomes equal to the component's. An empty `with` removes the words; a layer or value left without words stays.
- **V154-E4 no step.** `{ ok: true, ids: [] }` without a step when nothing matches, `match` is blocked, or the new words equal the old ones everywhere.
- **V154-E5 failures,** in this order, each changing nothing: `editor.invalid-command` at `/find` (no string, or empty once normalized), `/with` (no string), `/matchCase`, `/page`, `/match` (no object of that form); `editor.unknown-page`; `editor.invalid-command` at `/match` when no match stands there now; the model's code at the node's path when a text would pass its limits; `editor.no-text-layout` as for `setText`.
- **V154-E6 key.** The action `showFind`, by default `Mod+F`, raises `{ type: 'request', request: 'showFind' }` and changes nothing, as `showCommands` does (V98-E1): once for a held key, not during a drag. Unlike `showCommands` it also works in text edit mode, where the editor itself does not touch a composition (the studio then ends the mode, U9). It is named "Find and replace text" in the group Edit of the shortcut list and the command search.

- **V154-E7 view.** `zoomTo` takes the target `reveal`: when the selection's box, hidden and locked layers included, is not wholly inside the view, the view is centred on it at the same zoom; otherwise, and with nothing selected, nothing happens. It needs a viewport size, as the other targets do.

## 4. Interface

- **V154-U1 `FindReplace` (`ui`)** has the prop `onClose` and is a `role="search"` region named "Find and replace". It carries `vs-*` class names, no colours and no box of its own. It holds, in Tab order: "Find" (text field, focused when it appears), previous and next (icon buttons "Previous match", "Next match"), "Close" (icon button), "Replace with" (text field), "Replace", "Replace all", "Match case" (checkbox), "Where" (menu: "This page", "All pages"). It starts with empty fields, without "Match case", on "This page".
- **V154-U2 count.** A status line says "No matches", "1 match" or "7 matches"; while a match is current "3 of 7"; with an empty "Find" nothing.
- **V154-U3 stepping.** Typing, "Match case" and "Where" make no match current and move nothing. Next takes the first match, or the one after the current; previous the last, or the one before; both wrap. The new current match's page is opened if it is another one, its layer is selected, and if the layer's box is not wholly inside the canvas the view moves, at the same zoom, so that the box's centre is the canvas's. In "Find", Enter is next and Shift+Enter previous; in "Replace with", Enter is "Replace". Keys that an input method takes do nothing (the chord of `showFind` only keeps the browser's own find closed), a held Enter replaces once, and Enter does nothing where "Replace" is disabled. A current match is known by its place, its `start` and the place's whole text.
- **V154-U4 the current match** has a line below the fields: the layer's name, the words around the match with the match marked (up to 24 characters on each side, a line break as a space), and "Hidden", "Locked" or "From a variable" where that holds.
- **V154-U5 replacing.** "Replace" without a current match goes to the first one that is not blocked and changes nothing. With one it replaces it, and the next match that begins behind the new words and is not blocked becomes current. It never wraps: with none left behind, no match is current and the status line says "Reached the end", with ", 2 matches left" where some are, blocked ones included; it goes away as U6's text does. So words that contain the searched ones ("Pro" by "Pro Max") are not replaced again without being shown first. "Replace all" replaces every match of "Where" that is not blocked, makes none current and leaves the selection. "Replace" is disabled on a blocked current match, and both are when no match can be replaced.
- **V154-U6 the result.** The status line then says "Replaced 5 matches", with ", 2 not replaced: locked or from a variable" where some were blocked, or "Nothing to change" when the new words equal the old ones, until the next action in the panel or change of the document. A refused command shows its code, as the panels do.
- **V154-U7 changes elsewhere.** The matches follow the document, undo included. A current match that is no longer there (U3), also because its text was edited, stops being current; next then goes on from its place in the list.
- **V154-U8 text edit mode** ends before the panel selects a layer or replaces, so typed text is committed first.
- **V154-U9 focus.** A pointer press on anything in the panel but "Close" leaves the focus in the panel: in the text field or menu that was pressed, else in "Find", also from a disabled button or an empty part; a pick in "Where" gives it to "Find". So Enter after a press on "Next" or "Match case" is the panel's and cannot open the selected text for typing. With the keyboard the focus stays on the control; the buttons say that they are disabled (`aria-disabled`) and keep the focus, so it is never lost. In the panel, `Ctrl+Z` (`⌘Z`) right after a replacement takes that replacement back, and so on for the ones before it, while the document is as the panel left it and nothing was typed in the panel since; otherwise it is the field's own. A replacement that made no step does not count.
- **V154-U10 the studio** opens the panel on the request, over the canvas at its top right; while a dialog is open it does nothing. Opening ends text edit mode, which commits a composition. With the panel open, the chord that the live keymap binds to `showFind` puts the focus in "Find" and selects its words, from the canvas and from every control of the panel; a held key goes nowhere else. Escape in the panel, or "Close", closes it and gives the focus to the canvas; the rest of a held Escape does nothing there.

## 5. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V154-A01 | S1 to S4, E1: matches in text layers over several styles, in stored instance texts (own and nested keys), in property values (own and nested); a stale key and an unknown property give none; a shown but not stored text gives one match, in the component; case folding with Korean, `ß`, `İ`, emoji and regular-expression characters; "aa" in "aaaa"; order over pages, frames and instances; locked, bound and hidden, by the layer itself and by a container; bad arguments; the same array for the same document | Unit |
| V154-A02 | E2, E3: one undo step whose undo gives the first document; styles at a match that spans pieces, begins a piece, or is the whole text; lists and levels kept, with a line break in `find` or `with`; an auto-width text gets the width that `setText` gives; a hugging instance follows its new words; the stored forms of the three places; replacing all gives the same document as `setText`, `setInstanceText` and `setInstanceProperty` for each match from the last to the first, over random documents, apart from a stored text that became equal to its component's. `setText` is given the first replaced character's full style, and each property command runs on its instance's page; a size below `setText`'s floor is kept. Words, styles and lists compare exactly and frames within 1e-6, since one step fits a text once and several do so one by one | Unit |
| V154-A03 | E2 with `match`, E4, E5: each code and path in order; a match that has moved; blocked; too long a text changes nothing anywhere | Unit |
| V154-A04 | E6: the key on Windows and Mac, on a Korean layout, once for a held key, in text edit mode and during a composition, not during a drag; the event changes no snapshot; the names in the shortcut list and the command search; E7 for a box inside, partly outside and larger than the view, a rotated, a hidden and a locked layer, nothing selected | Unit |
| V154-A05 | U2 to U5, U7: the pure model of the panel: labels, wrap, the position after a replacement: "a" by "aa" in one and in several texts to the end of the pass, the single match "Pro" by "Pro Max" (no match current, then shown and not changed by the next Enter), blocked matches passed over; after an edit before the match in the same text, after an undo and after a deleted layer, the words around a match at both ends, over a line break and at a surrogate pair | Unit |
| V154-A06 | In the studio with real mouse and keys: open by the key, find over two pages, Enter and Shift+Enter with the selection, page and view that follow; "Replace"; "Replace all" and `Ctrl+Z` right after it, in the panel and on the canvas; "Match case"; a locked and a hidden layer; an instance's text; Escape, "Close"; the key again from "Find", a button and the menu, held, and rebound; opening from text edit mode keeps the typed text; opening from the command search; the names, roles and Tab order of U1; the focus after a pointer press on each control, a pick in "Where", a disabled button and an empty part, and after a keyboard "Replace all"; `Ctrl+Z` in "Find" after two replacements, after typing and after a replacement that changed nothing; a held Escape; a held Enter; an off-screen match centred at the same zoom; the texts of U5 and U6 and a refused command's code; nothing opens over a dialog; opening during a composition; Korean text through an input-method composition; a screenshot | Browser, `test:v154-find-replace` |
| V154-A07 | `pnpm check` and `pnpm build` pass; the suites `m2`, `m6b`, `m8` next-host, `v57`, `v94`, `v96`, `v98` and `v106` pass | CI; browser, headed Chrome and Edge on the main PC |
| V154-A08 | [Requirements](../requirements.md), the [host API guide](../host-api.md), the M2 keymap table, M6b section 5.1, a note at V96-Q1 and the hand checks for the user are written | Diff; the PR |

No performance claim is made. No test sends real system-level keys on the user's PC. One unit, one pull request.

## 6. Questions (option (a) adopted 2026-12-29, 추천안 자동 채택)

- **V154-Q1 the key.** (a) `Mod+F` on the canvas, in place of the browser's own find, which cannot see the canvas's text. V96-Q1 refused `Ctrl+F` for the layer list, since a browser user expects it to search the page and it would differ in the panels; here it does what that user expects, search the document's words, and the difference in the panels stays a limit. (b) No key, the command search alone.
- **V154-Q2 text in instances.** (a) What an instance stores itself is found and replaced. (b) Text layers only: a card whose title was typed in the card would keep the old name without a word.
- **V154-Q3 hidden and locked layers.** (a) Hidden ones are replaced and marked; locked ones are found and not replaced, since a lock is there to protect them. (b) Neither is found, as "Select same" (V102-S1): the old name would come back when a layer is shown again.
- **V154-Q4 words from a variable.** (a) Found, not replaced; the user changes the variable. (b) Replaced in the layer, which ends its binding. (c) Replaced in the variable, which also changes layers that were not found.
- **V154-Q5 where it searches at first.** (a) This page. (b) All pages, where "Replace all" changes things the user is not looking at.
- **V154-Q6 whole words only.** (a) Not offered: Korean words carry their particles, so it would miss most of them. (b) A second checkbox.

None is hard to undo: nothing new is stored.

## 7. Limits

- The canvas shows the match's layer, not the words in it, and at a small zoom they can be too small to read. A layer that lies under the panel counts as in view.
- Matching reads the stored words, so with "Match case" a text shown in capitals by its letter case (V-115) is found as it was typed.
- Korean stored in a decomposed form, as some Mac programs give it, is not found by composed Korean.
- A stored property value is found also where another setting hides it, such as a stored text over the same layer. For words inside an instance, "Hidden" and "Locked" are the instance's, not the inner layer's.
- "This page" is about where words are stored. Replacing them in a component also changes its instances on other pages; and a page that shows words of a component on another page, or words of another variable mode, does not find them there.
- Words cut off by truncation (V-115) are found and cannot be seen.
- Where one text would pass its limit of 16,384 characters, "Replace all" changes nothing, and the panel shows the code without the layer.
- Opening the panel drops an unfinished pen path, as every loss of the canvas's focus does (V-98). Escape on the canvas does not close the panel.
- Variable values, layer names, component property names and page names are not searched.
- From a side panel's field `Ctrl+F` is the browser's own find, as for `Ctrl+/` (V-98). That a browser gives the page the key first is not shown by Playwright: a hand check.
- After typing in the panel, `Ctrl+Z` there takes back the typing; on the canvas it takes back the replacement. Redo in the panel is the field's own.
- Where new words join the text behind them to a match that begins inside them, one pass of "Replace" says "Reached the end" with that match left: four spaces, with two replaced by one, become three. Another press starts a new pass; "Replace all" would make them two at once.
- The panel forgets its words when it is closed. Line breaks cannot be typed in it; the command takes them.
- The search reads the whole document after each change while the panel is open, so for each step of a drag too; not measured on a large one.

## 8. Record

- 2026-12-29: written from main 308b8a2e. No product code and no test ran.
- Review r1 (2026-12-29, independent reviewer): NOT READY. Two blocking findings: a pass of "Replace" could begin again inside its own new words after the wrap, and A02's comparison with `setText` contradicted E3's style. Eleven should-fix and seven nits. All applied, but for one: the item stays one unit and one pull request, since the editor part is one new module that nothing else uses before the panel, and the coordinator sized it for one thread.
- Review r2 (2026-12-29, independent reviewer): READY WITH FOLLOW-UPS, no blocking finding. Four should-fix (the tolerance in A02, a held Enter that moved to "Find", the focus after "Where" and disabled buttons, an undo after a replacement without a step) and seven nits, all applied.
- 2026-12-29, in the code: V154-E7 was added for U3, since no public query gives the box of a hidden or locked layer; A04 tests it.
- Review of the code (2026-12-29, independent reviewer, at 558498f5): READY WITH FOLLOW-UPS, no blocking finding; what was applied is in the [record](../evidence/v154/record.md). U3 now says what the key does in a composition, and section 7 has the limit of a pass over joined words.
