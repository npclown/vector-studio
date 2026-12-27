# V-77 contract: a field without one colour does not say "mixed" or show black

Status: DONE 2026-12-24 (#641). Full tier (user-visible behaviour). Visualization-track item [V-77](d9-visualization-track.md#status-index). The check of [V-62](viz-v62-panel-names-contract.md) on the main PC found it, and the user asked on 2026-12-24 that new work goes on with the recommended options. The independent contract review (NOT READY, one blocking finding, 2026-12-24) is applied. The choices in section 4 are adopted that way (추천안 자동 채택, recommended option auto-adopted).

## 1. Need

- In "Layer overrides", "Fill colour" shows the placeholder `mixed` when the layer's fill is an image or a gradient, and so does "Stroke colour" for a gradient stroke. `mixed` elsewhere means that the selected objects, or the runs of a text, differ; here there is one layer with one paint.
- A colour picker without a colour to show is black: in "Layer overrides" also for a layer without a fill or stroke, and in Fill and Stroke (all selected paints solid), Text and Effects when the selected colours differ.
- Effects and Text compare a colour together with its alpha. Two black shadows of 25 % and 50 % show the colour as `mixed`, a black and a red shadow of 25 % show the opacity as `mixed`, and text of one colour with two alphas shows the colour as `mixed`. Fill and Stroke compare the two apart.

The other fields of the panel were read for the same faults and have none.

## 2. Behaviour

**V77-N1 placeholder.** "Layer fill colour" and "Layer stroke colour" stay empty when the paint is no solid colour, and their placeholder names the paint with the words of the "Type" menu: None, Linear gradient, Radial gradient, Image. They have no `data-mixed`. What a typed colour, an emptied field and "Reset" do is unchanged. This replaces the sentence in [V68-C3](viz-v68-instance-image-fill-contract.md) that gives the field the `mixed` placeholder, and what V68-A04 and its unit test expect of it. A draft in the stroke field is dropped when the paint's kind changes, as in the fill field.

**V77-N2 picker.** A colour picker of the property panel that has no single colour is covered by a white field with a grey diagonal line, paler when the picker is disabled, and its accessible description is "No single colour". The cover lets the pointer through. It goes at the first colour picked in the open picker, whose colour then shows, and comes back when no colour is committed. A cancelled pick (Escape) reports only the hidden value again, which is therefore no pick; a covered picker cannot pick that one near-black, which can be typed. The `<input>` stays the same element throughout, since the browser's open picker and the commit's listener belong to it, and its hidden value is `#010101`: Chrome and Edge confirm no pick that ends on the starting value, so with `#000000` black could not be picked. It opens, picks and commits as before.

**V77-N3 colour and alpha apart.** Effects and Text show a colour as `mixed` only when its `#rrggbb` differs, and an effect's opacity only when the alphas differ. The opacity of effects with different colours is shown but stays read-only, since one command writes the whole colour. A colour written to several effects keeps their shared alpha, else it is opaque; before, it was opaque whenever anything differed. For text, a colour written over runs that differ in colour or alpha stays opaque as before.

**V77-N4 unchanged.** The Appearance aside (`?bench=1`, `PlainFields`) keeps its markup, black pickers included (V62-N3). The document, exports, names and test IDs do not change. No public API changes.

## 3. Acceptance

| ID     | Criterion                                                                                                                                                                                                                                                                                                            | Check                                                              |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| V77-A1 | For a layer with a solid colour, no fill, a linear and a radial gradient and an image, the fill field has the value or the placeholder of N1 and no `mixed`; the same for the stroke without the image                                                                                                               | Unit, panel markup                                                 |
| V77-A2 | A picker without a single colour has the cover and the description, one with a colour has neither: Layer overrides, two shapes with one different solid fill each, two different strokes, two different shadows, text runs of two colours                                                                            | Unit, panel markup                                                 |
| V77-A3 | N3 for two shadows and for text runs: equal colour with different alphas, different colours with an equal alpha, both different; the commands a colour writes in each case                                                                                                                                           | Unit                                                               |
| V77-A4 | The aside's fixtures of V62-A3 pass unchanged                                                                                                                                                                                                                                                                        | Unit                                                               |
| V77-A5 | In the studio, the unfocused picker over an image layer has no pixel below 117, one level under its cover's line (118), and the disabled one for two texts of different colours none below 199, one level under its paler line (200); amended 2026-12-27 (V-137, section 6). An `input` event shows the picked colour without the cover on the same element and leaves the document unchanged; `change` then replaces the image in one undo step, and undo brings back the image and the cover. A cancel, `input` with another colour and then `input` with the hidden value and no `change`, brings back the cover and leaves the document unchanged | Browser, `test:v77-no-colour`, headless and headed Chrome and Edge |
| V77-A6 | `pnpm check`, `test:v62-panel-names`, `test:v68-instance-image`, `test:m8-next-host`, `test:v57-canvas-focus`, `test:e41-next-host`, `test:v37-next-host` and `test:v49-text-styles` pass                                                                                                                            | Headless, then headed                                              |

## 4. Choices

- The placeholder names the paint. An empty field without a placeholder would look like a layer without a fill, the fault V-68 set out to avoid.
- The picker stays, with a line through it, rather than being hidden: it is the quick way to replace an image by a colour.
- The line shows for "none" as well as for differing values; the field beside the picker tells them apart.

## 5. Not included

- The opacity slider rests at 100 % when the selected values differ; the text beside it says `mixed`.
- Known limit: moving only the hue slider of a picker without a single colour, then confirming, picks black. Chrome and Edge round the hidden near-black to `#000000` after a few steps (main PC, 2026-12-24, by keyboard; a mouse drag was not tried). Any other grey would be picked the same way, so the value stays. Undo brings the paint back.

## 6. Record

- Diff review (2026-12-24): NOT READY, one blocking finding (the cover of a disabled picker let the black through), applied with its other findings. Re-review of `2fd00e36`: READY, its nits applied.

- V77-A1 to A4 (2026-12-24, cloud container, Node 22): `tests/unit/v77-no-colour.test.ts` and the aside's fixtures pass. The whole unit suite passes but for `p3-b0r-identity`, which fails on Node 22 on main too. Four existing expectations changed: the image placeholder in `v68-instance-image.test.ts` and the colour fields of the effect rows and run style in `e41-u7-effects-panel.test.ts` and `m8-u5-ui-property.test.ts`.
- V77-A5 and the browser case of V77-A3, headless: 3/3. [The panel for an image layer without a stroke](../evidence/v77/image-layer.png).
- V77-A6, headless: v62 5/5, v68 1/1, v57 11/11, e41 8/8, v37 1/1, v49 6/6, m8 18/18, run before that review's fix (the cover's opacity); v62 and v57 again after it.
- V77-A5 and A6, headed on the main PC (2026-12-24, at `33506183`): PASS, 53 of 53 each in Chrome and Edge: v77 3, v62 5, v68 1, m8 18, v57 11, e41 8, v37 1, v49 6.
- The hand check of that run found that Escape left the picker black without its cover, in both browsers. Fixed, with the event sequence it recorded as a test; headed again at `a5a7a2e2`: `test:v77-no-colour` 3/3 each in Chrome and Edge, and after Escape the cover comes back with the document unchanged, also the second time. The other suites were not rerun headed after the fix. Independent review of the fix at `5f20bc93`: READY; its asked test, black confirmed after another colour, is added.
- Black pick (2026-12-24, reviewed as #646, merged with #641): on the main PC at `a5a7a2e2`, another colour, then black, then Enter sent no event in Chrome or Edge. The hidden value is `#010101` since. Headless `test:v77-no-colour` 3/3, which sends its own events; headed on the main PC at `23924084`: `test:v77-no-colour` 3/3 each in Chrome and Edge, and in the real pickers, by keyboard, black commits at first and after another colour, Escape and closing without a pick (Enter, a click outside) change nothing. Independent review at `b6e3ce25`: READY, its notes applied.
- **V77-A5 amended (V-137, 2026-12-27 KST; 추천안 자동 채택, recommended option auto-adopted; the user may reverse it).** Both pickers were held to the line's own value, 118 (`#767676`).
  - The picker over an image layer: 117. On the main PC the test read 117 in Chrome and Edge, with and without V-133's U3. A probe there in version 159 of both ([record](../evidence/v77/gradient-rounding.md)) finds the cause in the browser: where it rasterizes on the GPU, some pixels of every gradient tried come out one level low, also on a page without the studio and in a gradient from `#767676` to `#767676`; without GPU rasterization none do. The cover draws its line with a gradient. The product stays as it is: nobody sees one level. A picker without its cover reads 1.
  - The disabled picker: 199. It is dimmed to 40 % as a whole, so its line is 200 on the panel's white, and even a black picker would read about 153: the old limit could not fail for a missing cover. The new one can.
  - Contract review of the amendment before the test changed: READY WITH FOLLOW-UPS, no blocking finding; the disabled picker's limit and the other findings applied.
  - V-137 is done when `test:v77-no-colour` passes headless and in headed Chrome and Edge on the main PC. Both pass (2026-12-27): 3 of 3 headless, and 3 of 3 each in headed Chrome and Edge at 9ce21964, on the first run.
