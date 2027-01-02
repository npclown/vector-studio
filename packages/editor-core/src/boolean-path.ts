import type { BooleanNode, DocumentV8, PathNodeV8 } from '@vector-studio/model';
import { contoursPath, repaint } from './boolean-command.js';
import type { BooleanOutcome, BooleanView, SourceLookup } from './boolean-result.js';
import type { Expansion, ExpansionCache } from './expansion.js';
import { apply, fitPoints, localTransform } from './geometry.js';
import { nodeStrokes, withStrokes } from './strokes.js';
import { ancestors, documentTree, instancesReaching } from './tree.js';

// V-129 contract (docs/plans/viz-v129-editable-booleans-contract.md): the paths that a boolean
// with an `ok` result draws, is hit and is measured as, and the booleans of an editor's state.
// Nothing here is written to a document.

type Ok = Extract<BooleanOutcome, { state: 'ok' }>;

const equalPaths = new WeakMap<BooleanNode, Readonly<{ outcome: Ok; path: PathNodeV8 }>>();

function pathNode(node: BooleanNode, path: Pick<PathNodeV8, 'frame' | 'path'>): PathNodeV8 {
  const { op, children, ...shared } = node;
  void [op, children];
  return { ...shared, type: 'path', ...path };
}

/**
 * The equal path of a boolean: its frame and style with the outline of `outcome`, or null without
 * an `ok` one. During a gesture the outline can pass the frame (D1), so its unit points can lie
 * outside 0 to 1. The same object while the node and the outcome are.
 */
export function equalPath(node: BooleanNode, outcome: BooleanOutcome): PathNodeV8 | null {
  if (outcome.state !== 'ok') return null;
  const known = equalPaths.get(node);
  if (known?.outcome === outcome) return known.path;
  const { width, height } = node.frame;
  let path: PathNodeV8;
  if (width > 0 && height > 0) {
    const { verbs, points } = contoursPath(outcome.contours);
    path = pathNode(node, {
      frame: node.frame,
      path: {
        verbs,
        points: points.map((value, i) => value / (i % 2 === 0 ? width : height)),
        fillRule: 'nonzero',
      },
    });
  } else {
    // A flat frame has no unit box to draw in: sources that were flat when a gesture began, or
    // level lines (V175-N1). The paints stay on the boolean's frame.
    const fitted = fittedPath(node, outcome);
    const paint = repaint(node, fitted);
    path = {
      ...withStrokes(fitted, nodeStrokes(fitted).map(paint.stroke)),
      fills: fitted.fills.map(paint.fill),
    };
  }
  equalPaths.set(node, { outcome, path });
  return path;
}

/**
 * The boolean's outline with the frame fitted to it in the boolean's own axes, control points
 * included (E3), for its bounds. Its paints still fit the boolean's frame.
 */
export function fittedPath(node: BooleanNode, outcome: Ok): PathNodeV8 {
  const { verbs, points } = contoursPath(outcome.contours);
  const matrix = localTransform(node.frame, node.rotation);
  const placed: number[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) {
    const p = apply(matrix, points[i]!, points[i + 1]!);
    placed.push(p.x, p.y);
  }
  const { frame, unit } = fitPoints(placed, node.rotation);
  return pathNode(node, { frame, path: { verbs, points: unit, fillRule: 'nonzero' } });
}

function* expandedBooleans(expansion: Expansion): Generator<readonly [BooleanView, SourceLookup]> {
  const lookup: SourceLookup = (id) => expansion.nodes.get(id);
  for (const node of expansion.nodes.values()) if (node.type === 'boolean') yield [node, lookup];
  for (const nested of expansion.nested.values()) yield* expandedBooleans(nested);
}

/**
 * Every boolean of `document`, on any page and in every instance's content, nested ones included,
 * each with the lookup of its sources: the state `BooleanResults.keep` takes (R4).
 */
export function* stateBooleans(
  document: DocumentV8,
  expansions: ExpansionCache,
): Generator<readonly [BooleanView, SourceLookup]> {
  const tree = documentTree(document);
  const lookup: SourceLookup = (id) => tree.node(id);
  const symbols = new Set<string>();
  for (const id in document.nodes) {
    if (!Object.hasOwn(document.nodes, id)) continue;
    const node = document.nodes[id]!;
    if (node.type !== 'boolean') continue;
    yield [node, lookup];
    const symbol = ancestors(tree, id).find((above) => above.type === 'symbol');
    if (symbol !== undefined) symbols.add(symbol.id);
  }
  for (const id of instancesReaching(document, symbols)) {
    const result = expansions.expand(document, id);
    if (result?.ok === true) yield* expandedBooleans(result.expansion);
  }
}
