# V-94 contract: more shortcuts, and a list of them

Status: ADOPTED 2026-12-24 (r2; review in section 9). [V-112](viz-v112-list-levels-contract.md) (V112-U2) adds three names and two fixed keys to the list. Full tier (keymap actions, a command, an event, user-visible behaviour). Visualization-track item [V-94](d9-visualization-track.md#status-index), from the feature inventory of 2026-12-24 under the user's request of that day to keep starting new work ("새로운 일을 계속 진행해"). Figma is the model. The questions in section 7 take the recommended option (추천안 자동 채택 2026-12-24).

It amends the default keymap of the [M2 contract](mvp-m2-interaction-contract.md), section 7, and closes the limit of the [V-93 contract](viz-v93-select-inner-contract.md) that no list shows `Ctrl+M`. It builds on V-93. No change to the document format, the renderer, the scene contract or dependencies.

## 1. What a user gets

- A **Shortcuts** button at the right end of the studio's status bar, and `Ctrl+Shift+?`, open a list of every shortcut that works on the canvas.
- `Alt+A`, `Alt+D`, `Alt+W`, `Alt+S`, `Alt+H`, `Alt+V` align the selection left, right, top, bottom, to the horizontal and to the vertical centres. The buttons' tooltips show them.
- `F2` renames the selected layer in the layer list.
- `Ctrl+Alt+G` puts the selection in a new frame. The right click menu has it too.
- `Shift+X` swaps the fill and the stroke.

## 2. Keymap (`editor-core`)

| Action | Default chord | Effect |
| --- | --- | --- |
| `align { edge }`, exists since M2 | `Alt+A` left, `Alt+D` right, `Alt+W` top, `Alt+S` bottom, `Alt+H` hcenter, `Alt+V` vcenter | K1 |
| `rename` | `F2` | K2 |
| `frameSelection` | `Mod+Alt+G` | K3 |
| `swapFillStroke` | `Shift+X` | K4 |
| `showShortcuts` | `Ctrl+Shift+?` on every platform, as Figma, and the same key by its `code`, `Ctrl+Shift+Slash` | K5 |

- **V94-K1 align.** The key does what the button does (V42-U3): where the button is disabled, because the selection has too few layers or auto layout places them, the key is a consumed no-op. Without this, the key would change the order of an auto layout's children. `editor-core` gets the rule as `canAlign`; the panel keeps its own `alignEnabled`, because `ui` sees `editor-core` only through `react`, which passes on types but no functions (M8-T2), and a test holds the two together. This also holds for hosts that bind `align` already; the command `alignNodes` stays as it is.
- **V94-K2 rename.** With exactly one layer selected, the editor raises the event `{ type: 'request', request: 'rename', id }`; otherwise the key is a consumed no-op. Nothing changes until the name is entered. A locked or hidden layer can be renamed, as by a double-click on its row.
- **V94-K3 frame.** `groupNodes` with `kind: 'frame'` (E1), then the new frame is selected, as `group` does.
- **V94-K4 swap.** `swapFillStroke` on the selection (E2); without a layer in it that has both properties, a consumed no-op. Locked layers change like others, as with the panel's fields.
- **V94-K5 list.** The event `{ type: 'request', request: 'showShortcuts' }`, in every mode in which the keymap runs.
- **V94-K6.** `rename`, `frameSelection` and `swapFillStroke` are consumed no-ops with nothing selected and in path edit, crop and gradient edit mode. All but `align` act once for a held key. The keymap's own rules stay: none of these runs in text edit mode, during a drag, or while a V-93 press waits. A letter chord works under a Korean input method and with a Mac's Alt characters by its `code` (M2-Q3).

## 3. Editor (`editor-core`)

- **V94-E1 `groupNodes { ids, kind: 'frame' }`** makes a frame in place of a group, by the same rules (siblings of one parent, place of the topmost, not directly in a component set, failures, one undo step). A frame counts as a clip level also when it does not clip (V84-S3), so the depth limit of a mask group holds for it. Its box is the union of the members' frames, as a group's. It is named "Frame", has no fill and no stroke, and does not clip (`clipContent: false`, V-84), so no layer looks different. In an auto-layout frame it takes the members' place, as a group does (V78-E4).
- **V94-E2 `swapFillStroke { ids }`** is a document command, one undo step for all listed layers. It takes layers that have both properties (rectangle, ellipse, path, custom, frame, component, component set); the others in the list stay as they are, and with none it is `editor.invalid-command` at `/ids`. An unknown ID, or one on another page, is `editor.unknown-node`. For each layer, F is the top fill when it is visible, and S the top stroke:
  - F and S: they exchange their paints. All else stays: F's opacity and blend mode, S's width, position, dash and ends, and the fills and strokes below.
  - F alone: F goes, and a default stroke of the layer's type with F's paint is added; F's opacity goes into the paint's alpha, for a gradient into every stop's.
  - S alone: S goes, and a fill with S's paint is added on top.
  - Neither: no change.
  - F with an image: no change, because a stroke cannot hold one. A layer with 16 fills whose top one is hidden, and a stroke, is `editor.fill-limit`, as in `addFill`.
- **V94-E3 bindings** (V-39). When the layer had one stroke at most, the bindings of the top fill's and of the stroke's paint go along with their paints. With more strokes the bottom one keeps its bindings, since it never changes places, and the fill's is dropped. A new fill on top takes the stroke's binding or none, never that of the hidden fill under it. A binding whose paint changed, because F's opacity went into it, is dropped. A width binding goes with its stroke when that is removed.
- **V94-E4 events.** `EditorEvent` gains the two `request` events. A request asks the host's interface for something that is not the editor's state: it changes no snapshot, no document and no history, and a host that ignores it loses nothing but the key. Listeners must ignore event types they do not know. Persistence, which saves on `document` events, is not touched, and the hooks return the values they had.

## 4. Interface

- **V94-U1 `ShortcutList` (`ui`)** shows the live `keymap` of the editor, so rebound, unbound and extension shortcuts are right without more work. Rows are grouped (Tools, View, Selection, Edit, Arrange, Groups and layout, Shape, Text), with a name and one or more chords, written as in the tooltips (`chordLabel`). Bindings with one name share a row (`Del`, `Backspace`); a chord that reads the same twice shows once; the opacity digits show as `0` to `9` in one chord when all ten are bound to their own digit. A binding without a name of its own, such as an extension's command, stands under "Other" with its action's ID.
- **V94-U2 fixed rows.** Copy, cut and paste (the browser's chords, unless bound), Place image (`Ctrl+Shift+K`) and Space for panning are not in the keymap; they are added by name. Space and Place image come before the keymap, so a binding on their chord never runs and is not listed; a clipboard row goes when the keymap uses its chord or its action. A host that turns the Place image key off passes `placeImageShortcut={false}`, as to `EditorCanvas`.
- **V94-U3 the studio** shows it in a modal `dialog` with a heading, the scrolling list in two columns (one on a narrow window) and a Close button. Opening it clears a focused instance layer, which would take the first Escape (as V-51 does). Escape or Close closes it. The focus then goes to the canvas, unless the button was pressed by key, where it goes back to the button; Close pressed with the mouse gives it to the canvas in both cases (V-57). While another dialog is open the request does nothing. The status bar button works in every state of the canvas and is never cut off; the messages beside it shrink instead.
- **V94-U4 `LayerTree`** answers the `rename` request: it opens the containers above the layer, brings the row into view and opens its name field, as a double-click on the row does. Enter and Escape go back to the canvas (V-58). The whole name is selected when a name field of the layer or the page list opens, also after a double-click, so typing replaces it.
- **V94-U5 `CanvasContextMenu`** has "Frame selection" after "Group selection". Tooltips and menus read their chords from the keymap already.

## 5. Acceptance

| ID | Check | Kind |
| --- | --- | --- |
| V94-A01 | K1: each chord gives the document of its button, on both platforms, with `å` and `ㅁ` as the key too; a layer in auto layout, one page layer and an empty selection: consumed, no change, no undo step | Unit |
| V94-A02 | K2 to K6, E4: the event and its ID for one layer, none for no layer and several; no-ops of `F2`, `Ctrl+Alt+G` and `Shift+X` with nothing selected, with text only, and in the three modes; `Ctrl+Shift+?` also as `Process` with `Slash`; no snapshot, document or history change; one event for a held key; nothing in text edit mode and during a drag | Unit |
| V94-A03 | E1: rotated members, place in the parent, a group's failures, no clip, no pixels change by projection of the same shapes, an auto layout parent, one horizontal line, the clip depth limit, undo, save and load | Unit |
| V94-A04 | E2: each case, twice in a row gives the first document back with F and S and no binding, gradient paints, several fills and strokes, a hidden top fill, an image, a mixed selection, unknown IDs, one undo step, save and load | Unit |
| V94-A05 | E3: a style and a variable on the fill, on the stroke, on both, and with several strokes; on a fill at 50 % that stands alone; on a hidden fill under a new one; a width binding; the style changed after the swap | Unit |
| V94-A06 | U1, U2: every default binding, on both platforms, and every built-in action has a name, so "Other" is empty; a rebound, an unbound and an extension's chord; `Ctrl+M` is listed | Unit |
| V94-A07 | In the studio with real keys: `Ctrl+Shift+?` opens the list, Escape closes it and the next shortcut works, also after the button and with a focused instance layer before; the button stays in view in a narrow window with a long message; `F2` on a layer two containers deep and outside the list's view opens its field with the name selected, typing and Enter rename it, and the next shortcut works; each align key, `Ctrl+Alt+G` and `Shift+X` work; the default keymap table of M2-A13 | Browser, `test:v94-shortcuts` and `test:m2-next-host`; headed in Chrome and Edge |
| V94-A08 | `pnpm check`, `pnpm build`; m2, m8, v42 and v58 browser suites | As named |

## 6. Known limits

- `F2` is a brightness key on most Mac keyboards; there it needs `fn`, or a host binds another chord.
- That a browser gives the page `Alt+D` (its address bar) and `Ctrl+Shift+?` first is not shown by Playwright, which sends keys to the page: NOT RUN until tried by hand.
- The keys work while the canvas has the focus, as all shortcuts do; from a panel's field only the button opens the list.
- Opening the list with the button ends text edit mode; the text is kept.
- Mouse gestures with keys (Ctrl+click, Alt+drag) are not listed, except Space for panning.
- Renaming several layers at once, distribute, and shortcuts that the user can change in the studio are not included.
- With several fills and no stroke, or several strokes and no visible top fill, further presses exchange the two paints now on top and never give back the first state; undo does.
- Swapping twice does not give back a stroke's width and position when the layer had only a stroke, nor a fill's own opacity and blend mode when it had only a fill.

## 7. Decisions

- **V94-Q1 the rename key.** (a) `F2` (recommended): the rename key of Windows, most Linux desktops and spreadsheets, free in browsers. (b) `Ctrl+R` as in Figma: it would take the browser's reload away on the canvas and only there, and the same key would reload the page and end the undo history as soon as the focus is in a panel.
- **V94-Q2 several fills and strokes.** (a) The top fill and the top stroke exchange paints (recommended): nothing else changes, and with one fill and one stroke a second press undoes the first. (b) The whole lists change places: fills have opacity, blend modes and images that strokes cannot hold, so things would be lost.
- **V94-Q3 clipping of the new frame.** (a) Off (recommended), so strokes and shadows at its edge stay visible. (b) On, as for a drawn frame. What Figma does was not verified.
- **V94-Q4 where the list opens.** (a) The status bar and the key (recommended); the top bar has no room (V-46). (b) A top bar button.
- **V94-Q5 how the keys reach the interface.** (a) A `request` event of the editor (recommended): the chords stay in the one keymap, so hosts can rebind them and the list shows them. (b) Key listeners in the studio, beside the keymap.

## 8. Documents

`docs/requirements.md` (shortcuts), `docs/host-api.md` (the events, the commands, `ShortcutList`), the M2 contract's default table and action list, and the notes in the V-42 and V-93 contracts that this item makes out of date.

## 9. Record

- Contract review r1 (2026-12-24, independent reviewer): READY WITH FOLLOW-UPS, no blocking finding, ten should-fix and eight nits, all applied in r2.
- Implementation reviews (`reviewer`, 2026-12-24): READY WITH FOLLOW-UPS at f7e314af (`F2` on a name field that is still open, extension bindings with string or list args, missing tests) and at 3413a67d (this wording and the record), no blocking finding; all taken.
- Checks: the [record](../evidence/v94/record.md).
