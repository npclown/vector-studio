import type { DocumentV8, PathNodeV8 } from '@vector-studio/model';
import { isAbsolute } from '../../packages/editor-core/src/auto-layout.js';
import {
  contoursPath,
  inputOutline,
  outlineContours,
  remapPaint,
} from '../../packages/editor-core/src/boolean-command.js';
import {
  booleanOp,
  type BooleanFailure,
  type BooleanOp,
  type BShape,
} from '../../packages/editor-core/src/boolean/index.js';
import { withPosition } from '../../packages/editor-core/src/draft.js';
import { nodeFills } from '../../packages/editor-core/src/fills.js';
import { fitPoints, localTransform, multiply } from '../../packages/editor-core/src/geometry.js';
import { nodeStrokes, strokeFields } from '../../packages/editor-core/src/strokes.js';
import { childrenOf, documentTree } from '../../packages/editor-core/src/tree.js';
import { STARS } from './v129-documents.js';

// V129-A11's reference: the path that `booleanNodes` wrote before V-129 (E41 contract, section 2.3,
// B1 and B2; commit 18e7f939), moved here unchanged but for its checks and its document edit.

/** A node's unit box to its parent's space: the frame transform after a scale by the size. */
function unitBox(node: Pick<PathNodeV8, 'frame' | 'rotation'>) {
  const { width, height } = node.frame;
  return multiply(localTransform(node.frame, node.rotation), [width, 0, 0, height, 0, 0]);
}

/** The path that replaces the inputs `ids`, or the engine's code without one. */
export function destructiveBoolean(
  document: DocumentV8,
  ids: readonly string[],
  op: BooleanOp,
): Omit<PathNodeV8, 'id'> | BooleanFailure {
  const owner = document.nodes[ids[0]!]!.parent;
  const siblings = childrenOf(documentTree(document), owner);
  // Paint order, bottom first (section 2.2).
  const inputs = siblings.filter((child) => ids.includes(child)).map((id) => document.nodes[id]!);
  const shapes: BShape[] = [];
  for (const node of inputs) {
    const outline = node.visible ? inputOutline(node, STARS) : null;
    if (outline === null) throw new Error('not an input');
    shapes.push({
      contours: outlineContours(outline, localTransform(node.frame, node.rotation)),
      fillRule: outline.fillRule,
    });
  }
  const result = booleanOp(op, shapes);
  if (!result.ok) return result.code;
  const { verbs, points } = contoursPath(result.contours);
  const { frame, unit } = fitPoints(points, 0);
  const base = inputs[0]!;
  const from = unitBox(base);
  const to = unitBox({ frame, rotation: 0 });
  // V35-C4: the result takes A₀'s fills and blend mode (E41-B2's rule over the list).
  const fills = nodeFills(base).map((entry) => ({
    ...entry,
    paint: remapPaint(entry.paint, from, to),
  }));
  const strokes = nodeStrokes(base).map((stroke) => ({
    ...stroke,
    color: remapPaint(stroke.color, from, to),
  }));
  const node: Omit<PathNodeV8, 'id'> = {
    parent: owner,
    name: base.name,
    type: 'path',
    frame,
    rotation: 0,
    constraints: base.constraints,
    opacity: base.opacity,
    visible: true,
    effects: base.effects,
    path: { verbs, points: unit, fillRule: 'nonzero' },
    fills,
    ...strokeFields(strokes),
    blendMode: base.blendMode === 'passThrough' ? 'normal' : base.blendMode,
    ...(base.bindings === undefined ? {} : { bindings: base.bindings }),
  };
  return withPosition(node as PathNodeV8, inputs.every(isAbsolute));
}
