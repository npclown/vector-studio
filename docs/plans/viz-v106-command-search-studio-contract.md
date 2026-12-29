# V-106 contract: studio commands in the command search

Status: ADOPTED 2026-12-25. Full tier (a public prop of `CommandSearch`, user-visible behaviour). Deviation from the full tier of `AGENTS.md`, as for V-98: the contract is reviewed together with the code in one pull request, on the coordinator's assignment under the user's request to keep work going overnight ("특별한 일 없으면 계속 진행해"). Visualization-track item [V-106](d9-visualization-track.md#status-index), a follow-up of the [V-98 contract](viz-v98-command-search-contract.md), whose limit "Commands of the studio's own controls are not in the list" it lifts in part. The questions in section 5 take the recommended option (추천안 자동 채택 2026-12-25).

No change to the editor (`editor-core`), the document format, the keymap, the renderer or dependencies.

## 1. What a user gets

- The search box of V-98 also finds what the studio's own buttons do: New file, Save file, Open file, the list of files in the browser, Import SVG, Export, and Add, Duplicate and Remove page.
- It also finds the "Select same …" items of the right-click menu ([V-102 contract](viz-v102-select-same-contract.md)): same fill, stroke, effects, font, text properties and component.
- A studio command does exactly what its button does, with the same question before a document is replaced. One that its button would not do now is greyed.

## 2. Interface

- **V106-U1 host commands (`ui`).** `CommandSearch` takes an optional `commands`: a list of `HostCommand`, each `{ id, label, group, shortcut?, disabled?, run }`. They are entries like the editor's own: searched by name and group by the rules of V98-U3, greyed and not run when `disabled`, shown with `shortcut` as given. They come after the editor's named entries and before "Other", in the order given; an entry's test ID is `command-host-<id>`. Picking one calls `onRun` first and then `run()`, with no editor command sent by the search itself. A command's `id` is unique among the host's. Without the prop the list holds the editor's entries only.
- **V106-U2 "Select same …" (`ui`, `commandEntries`).** One entry for each property of V102, in the menu's order and with the menu's labels, under Selection after its named entries; test ID `command-select-same-<property>`. All six are always listed. An entry is disabled when the menu has no such item or a disabled one (V102-M1: not exactly one layer selected, the layer does not have the property, or no other layer shares it), and runs what the item runs: `setSelection` with the item's layers.
- **V106-U3 the studio's commands (`next-host`).** The studio gives the search one command for each of these controls, read when the box opens:

  | Entry | Group | Control (test ID) |
  | --- | --- | --- |
  | New file | File | `new-file` |
  | Save file | File | `save-file` |
  | Open file… | File | `open-file-button` |
  | Show all files | File | `files` |
  | Version history (since 2026-12-29, [V-158](viz-v158-named-versions-contract.md)) | File | `version-history` |
  | Import SVG… | File | `import-button` |
  | the export button's own text, such as "Export page Page 1" | File | `export-button` |
  | Add page | Pages | `add-page` |
  | Duplicate page | Pages | `duplicate-page` |
  | Remove page | Pages | `remove-page` |

  A command presses its control (`click()`), so every rule of the control holds: the question before New file replaces a document, the leave question of stored files, the export panel's chosen format and scale. It is greyed when the control was disabled as the box opened, and absent while the studio does not show the control (the file list without browser storage). The control is looked up again when the command runs; if it is gone or disabled by then, nothing happens.
- **V106-U4 focus.** As for every command (V98-U5), the box closes and the canvas takes the focus before the control is pressed. A dialog the control opens (the New file question, the file list) then opens over the canvas and gives the focus back to the canvas when it closes. A file picker (Open file, Import SVG) opens from the Enter or click that picked the entry.

## 3. Acceptance

| ID | Check | Kind |
| --- | --- | --- |
| V106-A01 | U1: host commands are in the list after the named entries and before Other, in order; found by name and by group; a disabled one is greyed and skipped by the arrow keys; the given shortcut shows; without the prop the list has no host entry and is the same list without them | Unit |
| V106-A02 | U2: six entries in the menu's order with its labels; disabled with none or two layers selected, for a property the layer does not have and when no other layer matches; running one selects what the menu's item selects | Unit |
| V106-A03 | U3: the studio's list from a document fragment: the nine entries (ten since V-158) with their groups; the export entry carries the button's text; a disabled control gives a greyed entry; a missing control gives none; running presses the control once and does nothing when it has gone or is disabled | Unit |
| V106-A04 | In the studio with real keys: "new file" and Enter on a document with a layer opens the question, and Cancel gives the keys back to the canvas; "save" downloads the file; "open file" and "import" open a file picker; "export" downloads with the panel's format; "add page" adds a page and "remove page" is greyed with one page; "same fill" selects the two layers of one fill; the file list and the New file question give the focus back to the canvas; the V-98 suite passes unchanged | Browser, `test:v106-command-search-studio` and `test:v98-command-search`; headed in Chrome and Edge |
| V106-A05 | `pnpm check`, `pnpm build`; the m8, v51, v66 and v102 browser suites | As named |

## 4. Known limits

- The list is read when the box opens and not again. A control that background work changes while the box is open, such as the end of an export, an import or the loading of stored work, keeps its entry as it was: one that was disabled stays greyed until the box is opened again, and one that has become disabled does nothing when picked.
- Not tested through the search: the leave question of stored files (it is the control's own, V-66), and that `onRun` is called before a host command's `run`, which is the one code path of every entry.
- Still not in the list: the style and variable buttons of the Local styles panel, the frame presets, the pages by name, the files by name, the export format and scale, and the property panel's fields.
- The right-click menu's other items that have no key are in the list only where V-98 or this contract names them. An item added to the menu later is added to the search by its own change.
- A host other than the studio gets no studio commands; it passes its own through `commands`.
- Names in English only, as the controls.

## 5. Decisions

- **V106-Q1 how a studio command runs.** (a) It presses the studio's existing control (recommended): one place holds each control's rules, questions and disabled state, and the entry cannot drift from the button. (b) Each control's handler is lifted into a shared registry: the same result with a larger change across the page's file, storage and export code, and two call paths to keep equal.
- **V106-Q2 how the search gets them.** (a) A `commands` prop on `CommandSearch` (recommended): the `ui` package stays free of the studio, and any host can add its own menu commands. (b) The studio renders a second list of its own in the box: two lists with two sets of keys.
- **V106-Q3 which controls.** (a) The file, import, export and page buttons (recommended): commands a person looks for by name. (b) Every button of the studio, the style panel and presets too: many entries that depend on what a panel shows at the moment.

## 6. Documents

`docs/requirements.md` (command search), `docs/host-api.md` (`CommandSearch`'s `commands`), the limits of the V-98 and V-102 contracts, and the track's status row. Reviews and checks are in the [record](../evidence/v106/record.md).
