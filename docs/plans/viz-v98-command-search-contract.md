# V-98 contract: command search

Status: ADOPTED 2026-12-25 (r2; reviews in section 8). [V-112](viz-v112-list-levels-contract.md) (V112-U2) adds three searched names. Full tier (a keymap action, a command, an event, user-visible behaviour). Deviation from the full tier of `AGENTS.md`: the contract was reviewed together with the code in one pull request, not before the implementation, on the coordinator's assignment for this item under the user's request to keep work going overnight. Visualization-track item [V-98](d9-visualization-track.md#status-index), from the feature inventory of 2026-12-24 under the user's request of that day to keep starting new work ("특별한 일 없으면 계속 진행해"). Figma's quick actions are the model. The questions in section 6 take the recommended option (추천안 자동 채택 2026-12-25).

It amends the default keymap of the [M2 contract](mvp-m2-interaction-contract.md), section 7, and builds on the names and the `request` event of the [V-94 contract](viz-v94-shortcuts-contract.md). No change to the document format, the renderer, the scene contract or dependencies.

## 1. What a user gets

- A **Commands** button in the studio's status bar, and `Ctrl+/` (`⌘/` on a Mac), open a search box over the canvas.
- Typing narrows a list of the editor's commands by name: tools, view, selection, edit, arrange, grouping, shape, text and component commands. Each row shows its group and its shortcut, when it has one.
- The arrow keys move through the list, Enter or a click runs the command, and Escape closes the box. A command that cannot act now, such as Group selection with nothing selected, is greyed and does not run.
- After a command runs, the canvas has the keys again.

## 2. Editor (`editor-core`)

| Addition | Form | Rule |
| --- | --- | --- |
| Action `showCommands` | default chords `Mod+/` and, for a key under an input method, `Mod+Slash` | E1 |
| Event | `{ type: 'request', request: 'showCommands' }` | E1 |
| Command `runAction` | `{ type: 'runAction', action, args? }` | E2 to E4 |

- **V98-E1 the key.** `showCommands` raises the request and changes nothing, as `showShortcuts` does (V94-E4, V94-K5): in every mode in which the keymap runs, once for a held key, not in text edit mode and not during a drag.
- **V98-E2 `runAction`** runs a built-in keymap action as the keymap runs it for a key, whether a chord is bound to it or not. `action` must be a built-in action, else `editor.invalid-command` at `/action`; its `args` follow the rules of a binding's, else `editor.invalid-command` at `/args`. An extension's command is run with `runCommand`, as before. The result is the action's own: a no-op of the key, such as `group` with nothing selected, is `{ ok: true, ids: [] }`, and a failure of the action's command is returned as it is. The result has no `consumed`.
- **V98-E3 state.** The action follows the rules of the mode the editor is in, as its key does: path edit, crop and gradient edit mode keep their own meaning of `delete`, `nudge`, `enterScope` and `exitScope`, and the layer actions of V94-K6 do nothing there. A composition in text edit mode is committed first. While a primary or middle press is held, whatever it does (a drag, a marquee, a pan, a press that waits for its release, V93-D8), the command fails with `editor.gesture-active` and changes nothing. What the active tool does with a key before the keymap sees it is the tool's and no action: `exitScope` and `enterScope` do not finish a pen path or leave the eyedropper, as Escape and Enter do there; they act on the selection. In text edit mode the action runs the command it stands for, as a toolbar button does there; only the text-style actions act on the edited text.
- **V98-E4 what a key adds does not apply.** `opacityDigit` sets tenths and never pairs two digits (V73-K3 needs the time between two presses). `selectSibling` without a sibling, and `copy` and `cut` with nothing selected, are `{ ok: true, ids: [] }`; `releaseTab` lets the next Tab leave the canvas, as its key. `rename`, `showShortcuts` and `showCommands` raise their request.

## 3. Interface

- **V98-U1 the list (`ui`, `commandEntries`)** is a pure model over the editor's snapshot. It holds one entry for every name of the shortcut list (V94-U1) that is a command to run, in that order and under those group names, bound or not, so Distribute, Simplify path and the Polygon tool are found too. Left out are keys that are no command to pick: Space for panning, the arrow-key moves, the opacity digits, "Let Tab leave the canvas" and Command search itself. It adds "Snapping on or off" (`setSnapping`) to View, and a group Components with the toolbar's Create symbol, Create instance and Detach instance. Bindings of the live keymap that have no name, such as an extension's command or tool, come last under "Other" with their ID and run as their key does. An entry shows the first chord of the live keymap that is bound to its action with its args, so not the chord of a host's Duplicate with an offset; Copy, Cut and Paste show the browser's chord unless the keymap binds them. Since V-104 it also holds "Copy as PNG" and "Copy as SVG", which copy the selection and send no command ([V104-M2](viz-v104-copy-as-contract.md#2-behavior)).
- **V98-U2 greyed entries.** An entry is disabled when its command would do nothing for a plain reason the model can see: no layer selected for a command on the selection (the text style commands too: in text edit mode the edited layer is selected), nothing to undo or redo, no path edit mode for "Open or close path", no kept style for Paste style, and the toolbar's own rules for the component entries. A disabled entry stays in the list, greyed, and neither Enter nor a click runs it. Other entries run and may still do nothing, as their keys.
- **V98-U3 search (`searchCommands`).** The query is split into words; case is ignored. An entry matches when every word is part of its name or its group's name. The order is: names that begin with the query, then names in which every word begins a word, then names that contain every word, then matches by the group's name; inside one class the list's order holds. An empty query gives the whole list.
- **V98-U4 `CommandSearch` (`ui`)** is a text field with the list below it, as a combobox with a listbox: the field keeps the focus, also after a press elsewhere in the box, Arrow down and up move the active row over enabled rows and wrap, Enter runs it, and a pointer move over a row makes it active. The first enabled match is active after each change of the query. A key that an input method takes, to choose a candidate or to confirm, runs and moves nothing. With no match the list says so. Running calls `onRun` first, so that the host closes its box and gives the focus back, and then executes the entry. It carries `vs-*` class names and no colours, and no box of its own. Place image opens the file picker of `placeImagesFromPicker`; `placeImageShortcut={false}` removes the entry's chord only.
- **V98-U5 the studio** shows it in a modal `dialog` near the top of the window. The request and the Commands button open it; while another dialog is open they do nothing. Opening clears a focused instance layer (V94-U3) and empties the query. Escape closes it. On close and before a command runs, the focus goes to the canvas, so a command that asks for a field, such as Rename, can take it after; a close by Escape after the button was pressed by key gives the focus back to the button (V-57). The Commands button stands before Shortcuts and is never cut off.
- **V98-U6 the shortcut list** shows "Search commands" under View, and the M2 default table has the chord.

## 4. Acceptance

| ID | Check | Kind |
| --- | --- | --- |
| V98-A01 | E1: `Ctrl+/` raises the event and changes no snapshot, document or history; as `⌘/` on a Mac; as a composing key by `Slash`; once for a held key; nothing in text edit mode and during a drag | Unit |
| V98-A02 | E2: for every default binding but the ones named in E4, `runAction` gives the document, selection and session state its key gives from the same start; unbound actions (`distribute`, `simplify`, `copy`, `paste`) run; an unknown action, an extension's command ID and bad `args` fail at their path and change nothing | Unit |
| V98-A03 | E3, E4: `delete` in path edit mode removes anchors; a layer action in crop mode does nothing; a drag, a pan, a marquee and a waiting press give `editor.gesture-active` and go on; a composition is committed first; `exitScope` in the eyedropper is the keymap's; `opacityDigit` twice sets the second tenth; `selectSibling`, `copy` and `cut` no-ops; the three requests | Unit |
| V98-A04 | U1: every built-in action is an entry or one of the named exclusions, so a new action must be placed; every entry's command is accepted by the editor; unbound entries have no chord, rebound ones the new chord, and a binding with other args is not shown; an extension's binding stands under Other and runs | Unit |
| V98-A05 | U2: each disabled rule; an entry that is disabled for an empty selection leaves the document, the selection and the history as they are when run anyway | Unit |
| V98-A06 | U3: the four classes in order, several words, case, a group's name, no match, the empty query | Unit |
| V98-A07 | In the studio with real keys: `Ctrl+/` opens the box with the field focused; typing "ali le" and Enter aligns two layers and the next arrow key nudges; Arrow down picks the second match; a greyed entry does not run and the box stays; Escape closes to the canvas; the button opens it and stays in view in a narrow window; Rename from the box opens the layer's name field; a click on a row runs it; the pointer makes a row active; a press on the box's edge leaves the focus in the field; composing keys run nothing; Place image opens the file picker; a focused instance layer does not take the Escape; a held Enter or Escape acts once; Keyboard shortcuts from the box opens that list; the default keymap table of M2-A13 | Browser, `test:v98-command-search` and `test:m2-next-host`; headed in Chrome and Edge |
| V98-A08 | `pnpm check`, `pnpm build`; m2, m8, v57 and v94 browser suites | As named |

## 5. Known limits

- That a browser gives the page `Ctrl+/` first is not shown by Playwright, which sends keys to the page: NOT RUN until tried by hand in Chrome and Edge.
- The key works while the canvas has the focus; from a panel's field only the button opens the box. Opening it ends text edit mode; the text is kept. It also drops a pen path that is not finished, as every loss of the canvas's focus does (the shortcut list too): finish the path with Enter first.
- On a keyboard layout where `/` needs Shift, such as the German one, neither default chord matches, because the key comes with Shift; the button works, and a host can bind another chord.
- A host's binding of an action with other args than an entry's, such as Duplicate with an offset, shows on no entry, and the shortcut list names it, so it is not under Other either.
- A host that removes its canvas during a press, or sends its own pointer events without the release, leaves `runAction` refused until the next release or `pointercancel`. A release names no button, so a host that sends a secondary button's release during a primary press ends the refusal early; `EditorCanvas` sends none.
- The text style entries are greyed for a new text that has no layer yet; the studio's box ends text edit mode before, so this shows only in a host's own menu.
- `runAction` in text edit mode runs the action's command, so `delete` removes the layer, where the Delete key removes a character.
- Commands of the studio's own controls are not in the list: New file, export, import, pages, styles and the property panel's fields. (Since [V-106](viz-v106-command-search-studio-contract.md) the file, import, export and page buttons are.)
- Paste from the box pastes what was copied in this editor; it does not read the system clipboard, as `Ctrl+V` and the right-click menu do.
- A command that fails, such as a boolean operation the kernel refuses, closes the box and shows nothing, as its key does.
- No list of recent commands, no fuzzy matching of misspelt words, and names in English only.

## 6. Decisions

- **V98-Q1 the key.** (a) `Mod+/` (recommended): one of Figma's two keys, free in Chrome, Edge and Firefox. (b) also `Mod+P`, Figma's other one: on the canvas it would take the browser's print away, and from a panel's field the same key would open the print dialog (the reasoning of V94-Q1).
- **V98-Q2 how a picked command runs.** (a) A public `runAction` command (recommended): one place holds what each action does, hosts can build their own menus on it, and unbound actions run. (b) The interface repeats each action's command and rules: two copies to keep equal. (c) The interface sends the bound chord as a key event: unbound actions could not run.
- **V98-Q3 commands that cannot act.** (a) Shown greyed (recommended), so a user learns that the command exists and needs a selection. (b) Hidden. (c) All enabled, doing nothing.
- **V98-Q4 where it opens.** (a) The status bar and the key (recommended), beside Shortcuts; the top bar has no room (V-46). (b) A top bar button.

## 7. Documents

`docs/requirements.md` (command search), `docs/host-api.md` (the command, the event, `CommandSearch`), the M2 contract's default table and action list, and the track's status row.

## 8. Record

Reviews and checks are in the [record](../evidence/v98/record.md).
