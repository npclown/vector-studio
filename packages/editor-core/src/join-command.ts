import type { DocumentV8, PathNodeV8 } from '@vector-studio/model';
import { Draft, fail, type Failure } from './draft.js';
import { nodeOf, success, uniqueIds, type EditContext, type EditResult } from './edit-support.js';
import { pathGeometry, type PathGeometry } from './path-edit.js';
import {
  endsOf,
  joinedSubpaths,
  localOf,
  localPoint,
  readAnchorModel,
  withModel,
  type EditPoint,
  type ModelSubpath,
} from './paths.js';
import { childrenOf, documentTree, inBoolean, pageOf } from './tree.js';
import type { DocumentCommand, PagePoint, PathAnchorRef } from './types.js';

// V-177 contract (docs/plans/viz-v177-path-bend-cut-join-contract.md), section 4: `joinPaths`
// makes one path layer of two, connected at their nearest ends.

/** The ends of a path (V-177 contract, section 2) with their page points, in rising order. */
function pageEnds({ subpaths }: PathGeometry): (PathAnchorRef & { point: PagePoint })[] {
  return subpaths.flatMap(({ model, anchors }, subpath) =>
    endsOf(model).map((anchor) => ({ subpath, anchor, point: anchors[anchor]! })),
  );
}

/** The model of `b` in the node-local units of `a`, every point through the page. */
function modelIn(a: PathGeometry, b: PathGeometry): ModelSubpath[] {
  const { width, height } = b.node.frame;
  const point = (from: EditPoint): EditPoint => {
    const { x, y } = a.toLocal(b.toPage(localOf(from, width, height)));
    return localPoint(x, y);
  };
  return b.subpaths.map(({ model }) => ({
    ...model,
    anchors: model.anchors.map(point),
    segments: model.segments.map((segment) =>
      segment.kind === 'line'
        ? segment
        : { kind: 'cubic', c1: point(segment.c1), c2: point(segment.c2) },
    ),
  }));
}

/**
 * The two paths of `joinPaths`, the lower one first, or the failure that refuses the command: the
 * checks of V177-C4 up to the ends.
 */
function siblingPaths(
  document: DocumentV8,
  ids: unknown,
  page: string,
): readonly [PathNodeV8, PathNodeV8] | Failure {
  const listed = uniqueIds(ids);
  if (listed?.length !== 2) return fail('editor.invalid-command', '/ids');
  const tree = documentTree(document);
  const paths: PathNodeV8[] = [];
  const nodes = listed.map((id) => (pageOf(tree, id) === page ? nodeOf(document, id) : undefined));
  if (nodes.includes(undefined)) return fail('editor.unknown-node');
  for (const node of nodes) {
    if (node?.type !== 'path') return fail('editor.not-a-path');
    paths.push(node);
  }
  const [one, two] = paths as [PathNodeV8, PathNodeV8];
  if (one.parent !== two.parent) return fail('editor.not-siblings');
  if (inBoolean(tree, one.id)) return fail('editor.invalid-parent', '/ids');
  const siblings = childrenOf(tree, one.parent);
  if (nodeOf(document, one.parent)?.type === 'maskGroup' && listed.includes(siblings[0]!)) {
    return fail('editor.invalid-parent', '/ids');
  }
  return siblings.indexOf(one.id) < siblings.indexOf(two.id) ? [one, two] : [two, one];
}

/** Whether `joinPaths` takes `ids` (V177-K4). */
export function canJoinPaths(
  document: DocumentV8,
  ids: readonly string[],
  activePage: string,
): boolean {
  const pair = siblingPaths(document, ids, activePage);
  if ('ok' in pair) return false;
  return pair.every(({ path }) =>
    readAnchorModel(path).some((subpath) => endsOf(subpath).length > 0),
  );
}

/**
 * `joinPaths` (V177-C4): the upper path's subpaths go into the lower one, the nearest pair of ends
 * joined as `joinPathEnds` joins them, and the upper layer is removed. Returns the lower one.
 */
export function joinPaths(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'joinPaths' }>,
  context: EditContext,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const pair = siblingPaths(document, command.ids, context.activePage);
  if ('ok' in pair) return pair;
  const [a, b] = pair.map((node) => pathGeometry(document, node)) as [PathGeometry, PathGeometry];
  const ends = { [a.node.id]: pageEnds(a), [b.node.id]: pageEnds(b) };
  const without = command.ids.findIndex((id) => ends[id]!.length === 0);
  if (without >= 0) return fail('editor.invalid-path-ref', `/ids/${without}`);
  let nearest: Readonly<{ s: PathAnchorRef; t: PathAnchorRef; d: number }> | null = null;
  for (const s of ends[a.node.id]!) {
    for (const t of ends[b.node.id]!) {
      const dx = t.point.x - s.point.x;
      const dy = t.point.y - s.point.y;
      const d = dx * dx + dy * dy;
      if (nearest === null || d < nearest.d) nearest = { s, t, d };
    }
  }
  const { s, t } = nearest!;
  const lower = a.subpaths.map(({ model }) => model);
  const upper = modelIn(a, b);
  const joined = joinedSubpaths(
    { subpath: lower[s.subpath]!, anchor: s.anchor },
    { subpath: upper[t.subpath]!, anchor: t.anchor },
    a.node.frame,
  );
  const draft = new Draft(document);
  draft.set(
    withModel(a.node, [
      ...lower.map((subpath, i) => (i === s.subpath ? joined : subpath)),
      ...upper.filter((_, i) => i !== t.subpath),
    ]),
  );
  // As `deleteNodes` does for a layer without layers below it, which no instance links to.
  const owner = b.node.parent;
  draft.setChildren(
    owner,
    childrenOf(draft, owner).filter((child) => child !== b.node.id),
  );
  draft.remove(b.node.id);
  const result = success(finish(draft), draft, []);
  return result.ok ? { ...result, ids: [a.node.id] } : result;
}
