# V-73 contract: set opacity with the number keys

Status: DONE 2026-12-24 (#633; record in section 6), adopted 2026-12-24 (추천안 자동 채택, recommended option auto-adopted), Full tier (default shortcuts, an input field and user-visible behaviour). Visualization-track item [V-73](d9-visualization-track.md#status-index). The user asked on 2026-12-24 for the missing features on the coordinator's list, which names number keys for opacity.

Today opacity changes only through the slider in the Appearance panel. This item amends the [M2 contract](mvp-m2-interaction-contract.md) (sections 2 and 7), [`requirements.md`](../requirements.md) and [`host-api.md`](../host-api.md). The document schema, the commands and the panel do not change.

## 1. What the user can do

With one or more layers selected, a number key sets their opacity: `5` is 50%, `0` is 100%. Two digits typed quickly give an exact percentage: `4` then `5` is 45%, `0` then `5` is 5%, `0` then `0` is 0%. This follows Figma. One undo takes back the whole one- or two-digit number.

## 2. Behaviour

**V73-K1 action.** A keymap action `opacityDigit { digit }`, `digit` an integer from 0 to 9 (`editor.invalid-keymap` at `args` otherwise), bound by default from `0` to `9`. The number pad's digits produce the same key values, so they work too, except while an IME reports the key as `Process` (its `code` is then `Numpad5`, which matches no chord). A plain digit chord that matched by `code` (M2 contract, section 7) does not run the action when the key types a character other than a decimal digit: on a French layout the unshifted `é` key would otherwise set 20% while its neighbours do nothing. An extension's or the host's binding of a digit wins, as for every default. Shift, Ctrl, Meta and Alt with a digit stay what they are today.

**V73-K2 one digit.** It runs `setStyle { opacity }` on the whole selection at once, without waiting for a second digit: `digit / 10`, and 1 for `0`. All rules of `setStyle` apply: every node type takes it, a changed node loses a variable bound to its opacity, a failure changes nothing, and no changed value records no step.

**V73-K3 two digits.** An `opacityDigit` action completes the previous one when all of these hold: the previous one succeeded on a selection and did not itself complete a number; both events carry a `time` and the second is 0 to 1000 ms after the first; and between them the document and the selection did not change (an undo followed by its redo counts as a change) and no other keymap action ran, such as a zoom or a tool key. The result is then `(10 × first + second) / 100`. Otherwise the digit starts a new number. So `4 5 6` gives 45%, then 60%, and `1 0 0` gives 10%, then 100%, as two steps. Ignored repeats neither end a pair nor move its start.

**V73-K4 one undo step.** The second digit replaces the first one's step: it runs on the document from before the first digit, and the history then holds one step from that document to the result. Its document event has the cause `command` and lists the nodes either digit touched, because a node the second digit puts back must be drawn again too. When the result equals the document from before the first digit (a layer at 45% on which `4 5` is typed), the document returns to it and no step remains. A second digit that fails leaves the first digit's result and ends the pair. As with any edit, the first digit's change clears the redo stack, also when no step remains.

**V73-K5 no-ops.** With nothing selected a digit is consumed and does nothing. A key repeat is consumed and ignored, so holding `4` stays at 40%. During a pointer gesture the keymap does not run (M2-I2).

**V73-K6 modes.** While text is edited the digits type. In path editing they set the whole path's opacity, and the mode and the selected points stay. Locked layers change like unlocked ones, as with V53-E7. A selected instance changes itself, also when a layer of its content is focused in the panel. Fields and dialogs keep their digits, because the canvas does not have focus there.

**V73-I1 time.** The `keydown` input event gains an optional `time`: a finite number, the event's time in milliseconds on any steady clock (`editor.invalid-command` at `/event` when malformed, as for the event's other fields). `EditorCanvas` passes the native event's `timeStamp`. The editor reads no clock itself; without `time` every digit is a number of its own.

## 3. Choices (adopted as recommended, 2026-12-24)

- **Pause between two digits.** (a) 1000 ms (recommended: slow typists still get 45%, and the first digit shows at once, so nothing waits). (b) 500 ms: trying `4`, then `5` half a second later gives 50%, but slow pairs fail. Adopted (a).
- **Where the time comes from.** (a) the input event (recommended: `editor-core` reads no browser global and tests stay exact). (b) a clock option of `createEditor`. Adopted (a).

## 4. Out of scope

Shift with digits for a fill's opacity, digits for the layer focused inside an instance, and a shortcut hint on the opacity slider. Layouts that need Shift for digits (French AZERTY) reach the action only from the number pad, or by a host binding of other chords.

## 5. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V73-A01 | K1, K2: the exact value for each of the ten digits, several layers, all changed in one step; a variable binding dropped; malformed `digit`; a host rebinding and unbinding; Shift, Ctrl and Alt with a digit do not run it; `é` on `Digit2` does not, `Process` on `Digit2` does, `¶` on a host's `Alt+7` does | Unit tests |
| V73-A02 | K3: through `input`, values and undo depth: 45, 05, 00 and 10 (one step), 456 and 100 (two steps); a pair at 1000 ms and across an ignored repeat; no pair at 1001 ms, with time going back, without `time`, or with a changed selection, an edit, an undo, an undo with its redo, or a zoom key between the digits | Unit tests |
| V73-A03 | K4: one step, undo restores the document from before the first digit, redo gives the result; a result equal to the start leaves no step, also with several layers of which some change, where the event lists both layers; a failing second digit | Unit tests |
| V73-A04 | K5, K6: empty selection, repeat, text editing, path editing, a locked layer, an instance | Unit tests |
| V73-A05 | I1: a malformed `time` is refused; `EditorCanvas` passes `timeStamp` | Unit tests; the component's own mapping of the DOM event in A06, where two digits only pair with it |
| V73-A06 | On the real studio page, `4` `5` typed on the canvas gives 45%, the panel shows it, and the drawn colour changes to match; one undo restores both; digits typed in a panel field change only the field | `pnpm test:v73-opacity-keys`, headed Chrome and Edge on the main PC |
| V73-A07 | `test:m2-next-host` (every default chord reaches the page; the spec gains the ten digits) and `test:m8-next-host` pass | Headed on the main PC |

## 6. Record

- Contract review, 2026-12-24: READY WITH FOLLOW-UPS, nothing blocking. Applied before implementation: the French layout rule, the touched nodes of the second digit, what ends a pair, the expected values in A02, and the limits of the number pad under an IME.
- Implementation, 2026-12-24, cloud container (Linux, Node 24.24.0): V73-A01 to A05 pass in `tests/unit/v73-opacity-keys.test.ts` and `m2-keymap.test.ts`. As headless Chromium smoke runs, which are not the headed evidence for A06 and A07: `test:v73-opacity-keys` 2/2 with pixel probes on SwiftShader, `test:m8-next-host` 18/18, `test:m2-next-host` 6/6 (one after a repair of the spec's own chord spelling for digits).
- Implementation review, 2026-12-24, at the first commit of #633: READY WITH FOLLOW-UPS, nothing blocking. Applied: the French layout rule covers only plain digit chords, so a host's `Alt+7` works on a Mac, and also covers ASCII characters while composing; an unneeded guard and reset removed; the field check in A06 reads the layer's width; wording here, in the M2 contract and in the track row.
- Headed run, 2026-12-24, main PC (Windows), at `31f84183`: Chrome and Edge each `test:v73-opacity-keys` 2/2 (V73-A06), `test:m2-next-host` 6/6 and `test:m8-next-host` 18/18 (V73-A07), none flaky or skipped. V73-A01 to A07 have evidence. A later sync with `main` was checked by unit tests and CI, not headed.
