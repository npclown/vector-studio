import type { Editor } from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { boundsOf } from '../../packages/editor-core/src/hit-test.js';
import { arrangementOf, gapsOf } from '../../packages/editor-core/src/tidy.js';
import { documentTree } from '../../packages/editor-core/src/tree.js';
import { documentIn } from './v145-input.js';
import type { Box } from './v78-layout-documents.js';

// V-151 (docs/plans/viz-v151-tidy-up-spacing-contract.md): what the unit tests read of layers.

/** The page-aligned box of `id`, as the commands read it. */
export const pageBox = (target: Editor, id: string): Box =>
  boundsOf(documentIn(target), [id], internalsOf(target).booleans)!;

/** The columns and rows of `ids`: their layers in listed order, their extents and their gaps. */
export function arrangement(target: Editor, ids: readonly string[]) {
  const document = documentIn(target);
  const { columns, rows } = arrangementOf(
    document,
    documentTree(document),
    target.getSnapshot().activePage,
    ids,
    internalsOf(target).booleans,
  );
  const lists = ({ of, extents }: typeof columns) =>
    extents.map((_, band) => ids.filter((id) => of.get(id) === band));
  return {
    columns: lists(columns),
    rows: lists(rows),
    x: columns.extents.map(({ min, max }) => [min, max]),
    y: rows.extents.map(({ min, max }) => [min, max]),
    gapsX: gapsOf(columns),
    gapsY: gapsOf(rows),
  };
}
