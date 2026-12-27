# V-68 contract: image fills on component instances

Status: DONE 2026-12-24 (#629); contract r2 (r1 review NOT READY; its findings are applied, section 7). Full tier (public command field, user-visible behaviour). Visualization-track item [V-68](d9-visualization-track.md#status-index). The user asked on 2026-12-24 for the missing features of the gap list to be built ("빠진 기능들도 ... 가능하면 동시에 작업해"); this is its item "image fills on instances". The choices in section 2 are the recommended options under the standing rule (추천안 자동 채택 2026-12-24).

## 1. Need

A document may hold an image fill as an instance override (V-37, V-32), it draws, and since [V-56](viz-v56-override-images-contract.md) its image is kept. The studio cannot make one:

- "Layer overrides" has a colour field only, and shows an image override as an empty field, as if the layer had no fill.
- Pasting a style with an image fill onto an instance leaves its fills unchanged (V54-S5).
- `setInstanceOverride` can name only an image the table already holds, so a host cannot bring a new image in one undo step.

## 2. Behaviour

**V68-C1 command.** `setInstanceOverride` takes an optional `assets: readonly ImageAssetInput[]`: images that `props.fills` names and the command adds to the table (V32-E1). An entry the table holds with the same data is a no-op. Checks, all without a change:

- not an array (an explicit `undefined` included), or an array without `props.fills`: `editor.invalid-command` at `/assets`, with the other shape checks; an empty array is allowed;
- after V37-S3's values and applicability and before V56-R2, the entries in index order, each for these three in turn: no valid asset, a key the table or an earlier entry holds with other data, a key no fill of `props.fills` names. The first failure is `editor.image-invalid` at `/assets/<index>`;
- V56-R2 then checks the fills against the table with the assets added;
- a table over its limit after the command is `editor.image-too-large` at `/images` (V32-M2).

The command is one undo step, and undo removes the image too. A command that only restores a lost image (same fills, key missing from the table) is a step, and every instance whose override names that image draws it at once, as undo stops drawing it. The projector keeps what it built by node object and override value, which an image table change does not touch, so today a restored image stays undrawn until a reload (contract review, B1). The rule that a value equal to the source node's own is no override stays; an image nothing names afterwards is not kept (V56-R1).

**V68-C2 paste.** V54-S5's exception ends: a style with an image fill becomes an instance's override of the symbol's root layer like any other fills, and brings its images into the table. If the paste changes the instance's fills to ones that name an image neither the table nor the style has (a style copied from a damaged document), the whole paste fails with `editor.image-invalid` at the override's `/image` path, as it does for a shape. A style image whose key the table holds with other data fails the paste too when a target takes fills, for shapes as well, with `editor.image-invalid` at `/images/<key>`; before, it replaced the image other layers draw.

**V68-C3 panel.** With a focused layer that takes fills and shows at most one fill, "Layer overrides" has one "Choose image…" button below the colour field. It opens the file chooser; the chosen image becomes the layer's fill by C1. As with `setImageFill`, a shown fill keeps its visibility, opacity and blend mode, a shown image keeps its scale mode (else `fill`), its flips ([V-67](viz-v67-flip-content-contract.md), E2) and its adjustments ([V-134](viz-v134-image-adjustments-contract.md), S2), and the scale is 1 without a crop. For an image in mode Fill the section also has the zoom and "Reset crop" ([V-83](viz-v83-image-crop-contract.md), U2), and for any image the adjustments (V-134, P2). The fill is read when the file has been read, not at the click; if the instance or layer is gone or has several fills by then, nothing is written. A file that is no supported image raises the notice a shape's chooser raises. A refused command shows its code in the panel while the selection is unchanged.

While the layer shows an image, the section also has its thumbnail, the scale mode and, for Tile, the scale, as the Fill section of a shape has. Each edit is one `setInstanceOverride`. A lost image has no thumbnail, and its mode and scale are refused until an image is chosen. The colour field is blank with the placeholder "Image" ([V77-N1](viz-v77-no-colour-contract.md); "mixed" before V-77); a colour typed or picked replaces the image, a "Remove fill" button leaves the layer without a fill, and "Reset" returns the component's own fill. This works for the component's background (its root layer) and for inner layers.

**V68-C4 diagnostic.** For a host without `projectImages`, `editor.renderer-unsupported` (V32-S4) reads an instance's effective root fills instead of its source's: an image override of the root counts, and a source image that the override replaces does not. V-56 listed this as not done; the studio could not reach it then.

The document schema, the fragment format and the renderer do not change.

## 3. Alternatives

- `setImageFill` and `setImagePaint` with an optional layer: two commands grow instead of one, and a host still could not set several fills with new images at once.
- Letting `setImageFill` take an instance and write its root override: inner layers would still need another way, and a mixed selection would silently make overrides.

## 4. Acceptance

| ID | Criterion | Evidence |
| --- | --- | --- |
| V68-A01 | C1: an asset and its override, for the root and an inner layer, are one step; undo and redo take both; save and load keep them; the lost image case; each refusal with its code, path, order and no change; the size limit | Unit |
| V68-A02 | C2: rectangle to instance, instance to instance and instance to rectangle with an image, in one step with its image, after the source layer is deleted; equal to the symbol's own is no override; a dangling image and a key with other data are refused with no change. Replaces the V-54 test that asserts the old exception | Unit |
| V68-A03 | An override made by C1 projects as an image paint for the root and an inner layer, and SVG export writes it; through an attached renderer, a lost image restored by C1 draws for the root, an inner layer and a second instance that names it, and undo takes it away, in scoped and whole-page projection | Unit |
| V68-A04 | C3: the model builds the commands (kept visibility, opacity, blend mode and scale mode; scale; removal; layer gone; several fills); the fill changes or gains a second entry while the file is read; an unsupported file raises the notice and writes nothing; one undo removes the image and its override; the panel's markup for a colour, an image, no fill, several fills and a layer without fills | Unit |
| V68-A05 | C4, both directions | Unit |
| V68-A06 | In the studio: focus a layer, choose a file, see the image's colours on the canvas, change the scale mode, reset; paste an image style onto an instance; a lost image has no thumbnail, and its refused edit shows the code | Headed `test:v68-instance-image`, Chrome and Edge |
| V68-A07 | `pnpm check` and `pnpm build` pass; `test:v37-next-host`, `test:v54-copy-style` and `test:m8-next-host` pass | CI; headed |

## 5. Not in this item

- Editing one of several fills of a layer: the section keeps showing "Multiple fills" (V35-S5). Such overrides can come from a pasted style.
- Dropping or pasting an image file onto an instance to fill it; it still places a new image.
- A gradient choice in "Layer overrides", and pasting onto a layer inside an instance (V-54, section 6).

## 6. Amended documents

V37's `setInstanceOverride` entry and panel paragraph, V54-S5, its E2 and A03, V32-E2 and S4, V56-R2 and its section 4, `docs/host-api.md` and `docs/requirements.md` (images).

## 7. Record

- Contract review r1 (2026-12-24, independent reviewer): NOT READY, one blocking finding (B1: a restored image was not drawn), six should-fix and ten nits. All applied in r2 in the reviewer's wording or with its proposed fix. The Primary accepted r2 without another contract review; the diff review checks the changes again.
- Cloud container (2026-12-24, Chromium headless on SwiftShader, Node 24.22.1): `test:unit` 6,936 of 6,936; `test:v68-instance-image` 1/1 with its pixel checks, `test:v37-next-host` 1/1, `test:v54-copy-style` 1/1, `test:v35-next-host` 3/3 and `test:m8-next-host` 18/18. Without the projector's image table check the three V68-A03 cases for a restored image fail.
- Diff review (2026-12-24, on `5b9f636`): READY WITH FOLLOW-UPS, no blocking finding; two should-fix (a lost image's empty thumbnail, a test of the size limit) and five nits, all applied.
- Headed on the main PC (2026-12-24, `30eb616`): 42 of 42, 21 each in Chrome and Edge, none skipped or flaky: `test:v68-instance-image` 1/1, `test:v37-next-host` 1/1, `test:v54-copy-style` 1/1, `test:m8-next-host` 18/18 per browser. Suite results only; no separate walk through the panel by hand.
