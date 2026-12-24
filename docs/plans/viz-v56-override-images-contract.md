# V-56 contract: images named only by an instance override

Status: DONE 2026-12-23 (#619); contract r2 (r1 review NOT READY; its findings are applied, section 5). Full tier (editor behaviour a host sees). Visualization-track item [V-56](d9-visualization-track.md#status-index). The user approved fixes of this kind on 2026-12-23 ("전체 진행해"); section 2 takes the recommended options under the standing rule (2026-12-23, 추천안 자동 채택). Both defects were found in the V-54 review and reproduced by `tests/unit/v56-override-images.test.ts` on 6ad3b2a.

## 1. Diagnosis

**Images.** V-37 lets `overrides[<node>].fills` of an instance hold any fill, an image paint included. V-32's rules (V32-M4, V32-E3) look for image paints in `node.fills` only, and an instance has no `fills`:

- `Draft.finish` drops the table entry as soon as a command that touches any image runs and no node's own fill names it. The override then draws nothing, and the next save has lost the bytes.
- Copy leaves the entry out of the fragment, and a paste into another document drops it.
- `setInstanceOverride` accepts a key the table does not hold.
- Removing the last such override leaves the entry in the table.

The studio's own "Layer overrides" controls write solid fills only, so the state is reached by a host's `setInstanceOverride` or by a loaded document.

**Component set.** `defaultBlendMode` in `editor-core/src/fills.ts` leaves out `symbolSet`, which the model's own list has. `setStyle { blendMode: 'passThrough' }` on a set fails with `editor.invalid-command`, although the panel offers the mode and uses that command.

## 2. Rules

**V56-R1 use.** The image paints of a node are those of its `fills` and, for an instance, of the `fills` of every entry of `overrides`. V32-M4's pruning (both its trigger and its scan) and V32-E3's fragment entries (copy, and the check that a fragment holds no unnamed entry) count all of them.

**V56-R2 dangling keys.** `setInstanceOverride` whose `props.fills` names a key the table does not hold fails with `editor.image-invalid` at `/nodes/<id>/overrides/<node>/fills/<index>/paint/image` (`<node>` escaped as in a JSON Pointer). The check follows V37-S3's values and applicability and precedes the expansion. `pasteStyle` checks it too when it changes an instance's fills ([V-68](viz-v68-instance-image-fill-contract.md), C2). Nothing else checks an override's key: `parseDocument`, `validateFragmentTree` and the other commands accept a dangling one, which draws as no fill, as today. Documents saved while the defect existed hold such keys, and refusing them would lock the user out of the whole file. A fragment copied by an older build can bring one along in the same way.

When an override becomes a node's own fill (`detachInstances`, the detach that deleting, cutting or removing a source's page causes, and a paste without the source), an image fill whose key the table does not hold is left out. It drew nothing, so no pixel changes (the interior it made clickable no longer is). Before, the command failed with `editor.image-invalid`, and one damaged instance could keep a component on another page from being deleted.

**V56-R3 set.** `defaultBlendMode('symbolSet')` is `passThrough`, so V35-C1's `passThrough` applies to a set.

The document schema, the fragment format and the public types do not change. An editor build older than this one refuses a fragment that carries an entry only an override names (`document.invalid-field`).

## 3. Acceptance

`tests/unit/v56-override-images.test.ts`, whose cases for the defects fail on 6ad3b2a:

| ID | Criterion |
| --- | --- |
| V56-A01 | The entry survives deleting the last node that names it, for an override of an inner layer and of the source itself, and survives a serialize and parse round trip |
| V56-A02 | The entry survives an `insertImages` and its removal; it goes with the last override that names it (reset, replaced fills, deleted instance, deleted layer); undo restores it; `setInstanceVariant` keeps it with a carried override and drops it with a dropped one |
| V56-A03 | Copy carries the entry, and a paste into an empty document keeps it, with the source carried and detached; cut then paste keeps it; `detachInstances` and deleting the source keep it |
| V56-A04 | R2: a dangling key is refused with the path above and no document change; a document that already holds one loads, moves, duplicates, copies, pastes and resets, and detaches, deletes the source and pastes detached without the lost fill |
| V56-A05 | R3: a set takes `passThrough` alone and in a mixed selection, where a leaf is skipped |

`pnpm check` and `pnpm build` pass. No headed run: no rendering, input or UI code changes.

## 4. Not in this item

- An image choice in the "Layer overrides" controls, and pasting an image style onto an instance (V54-S5 still leaves its fills unchanged). Done since by [V-68](viz-v68-instance-image-fill-contract.md).
- `editor.renderer-unsupported` for hosts without `projectImages` reads the source's own fills: an image override of the source itself raises nothing, and a source image that the override replaces still raises it. Changed since by [V-68](viz-v68-instance-image-fill-contract.md).
- Images already lost from a saved document. The key is the hash of the bytes, so inserting the original file again brings the entry back and the override draws again (without a reload since [V-68](viz-v68-instance-image-fill-contract.md)).

## 5. Review and record

- Contract r1 (2026-12-23, independent reviewer): NOT READY, one blocking finding: R2 kept the refusal for implicit detaches. Applied as R2's second paragraph (the reviewer's recommended option, 추천안 자동 채택). The five should-fix findings (amendments in the owning documents, the track row, the check order, dangling fragments, more acceptance cases) and the nits are applied.
- Implementation diff (2026-12-23, independent reviewer): no product code defect found; NOT READY for one lint error in the test. Applied with the should-fix findings (V-37 amendments, a `removePage` case) and the nits.
- Final review (2026-12-23, at 5b39eb4): ACCEPTED. CI passed at 5b39eb4. The later merge of `main` (V-53, V-54, V-55) changed only comments and documents of this item.
