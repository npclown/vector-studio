# V-158 U2: the restore, case by case

Written before the code, as section 7 of the [contract](../../plans/viz-v158-named-versions-contract.md) asks. It lists H4's steps with what each leaves behind. D is the document shown when "Restore" was confirmed, with the page shown; V is the version chosen. "Kept" means: the shown document, the undo and redo history and the entry's raw value are what they were before the step, apart from what the flush of step 2 stores (D itself).

The steps, in order. `awaits` marks the places where anything else may run. After every one of them the same **check** runs first, before the awaited answer is looked at: not disposed (`file.busy`), autosave still attached (`version.not-saving`), no press, no composition and no gesture that changed the document (`version.press`), and the shown document still D (`version.changed`). So a restore stops at the first await during which anything happened.

| Step | What runs |
| --- | --- |
| 0 | One request at a time (H11), deleting a version included: busy ends here. The check, which also takes D: the document and the page shown, one envelope for every later step |
| 1 | `awaits` V is read |
| 2a | `awaits` the session is flushed |
| 2b | D is blank: go to 3. `awaits` `same(D)`: a version holds it: go to 3 |
| 2c | `awaits` the browser's estimate (H10); `awaits` `add(D, automatic, unlessSame)` |
| 3 | In the task of the last answer, after its check: the load, the version's page, the record's page |
| 4 | Autosave writes V under V-43's rules |

| Case | Ends in | Canvas | History | Entry | Versions | Answer |
| --- | --- | --- | --- | --- | --- | --- |
| Another request runs | 0 | kept | kept | kept | same | `file.busy` |
| An add, a version's delete, "Open as new file" or a change of file is asked for while a restore runs | | | | | same | that one answers `file.busy` |
| Autosave not attached | 0 | kept | kept | kept | same | `version.not-saving` |
| A press or composition in progress | 0 | the gesture's | kept | kept | same | `version.press` |
| V missing, newer, damaged, or its text refused by the parser | 1 | kept | kept | kept | same | that code |
| V cannot be read | 1 | kept | kept | kept | same | `persistence.read-failed` or `unavailable` |
| The flush meets a newer build's entry | 2a | kept | kept | the newer one | same | `version.not-saving` |
| The flush fails, or is refused as a conflict | goes on | | | as the flush left it, here and below | | |
| D is blank | goes on to 3 | | | | no automatic one | |
| A readable version holds exactly D's text | goes on to 3 | | | | no automatic one, also with 50 versions or no room | |
| `same` fails | 2b | kept | kept | D | same | its code |
| The estimate leaves no room (absent, throwing or later than a second: the add is tried) | 2c | kept | kept | D | same | `persistence.no-room` |
| 50 versions | 2c | kept | kept | D | same | `persistence.version-limit` |
| The file has no entry (deleted by another tab) | 2c | kept | kept | none | same | `persistence.no-entry` |
| The disk is full, or the write fails | 2c | kept | kept | D | same | `persistence.no-room`, `persistence.write-failed` |
| An edit, undo or load during any `awaits` | that check | with that edit | with that edit | as autosave leaves it | the automatic one stays if it was added | `version.changed` |
| A press during any `awaits` that is not over | that check | the press's | kept | D | the same | `version.press` |
| Autosave stopped during any `awaits` | that check | kept | kept | the newer one | the same | `version.not-saving` |
| The session is disposed during any `awaits` | that check | kept | kept | kept | the automatic one only when disposed during its add | `file.busy` |
| The page shown changes during any `awaits` | goes on | | | | D is kept with the page of step 0 | |
| The editor refuses V's document | 3 | kept | kept | D | the automatic one stays | the editor's code |
| All steps pass | 4 | V, on V's page, camera kept | empty | V after the flush | V unchanged; D held by a version unless blank | ok |
| Then V's write fails | 4 | V | empty | D | as above | ok; the status is "not saved" and the next edit or flush tries again |
| Then V's write meets another tab's save, or did in 2a | 4 | V | empty | the other tab's, until "Save this version" stores V | as above | ok; the status is a conflict |
| Then V's write meets a newer build's entry | 4 | V | empty | the newer one | as above | ok; autosave stops (V121-H4) |
| The same version again | 4 | V | empty | V | no automatic one, unless the page was changed in between | ok |
| A reload after it | | the entry, on the recorded page if its document has it | | | | |

What the table adds to H4's words:

- D is taken at the press and not after the flush, because A06 wants an edit during *any* awaited step to stop the restore.
- Deleting a version is one of H11's requests. Otherwise a version deleted in this tab between `same` and the load could be the only holder of D. Another tab can still do that (section 8).
- An edit undone during one awaited step gives back D itself, so the restore goes on and only that redo step is lost.
- Points of a pen path between two presses are not in the document (they are the tool's), so no check sees them, and a load drops them, as "Open file" does today. In the studio the dialog takes the focus from the canvas, which ends such a path first.
