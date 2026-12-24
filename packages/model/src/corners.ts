import type { CornerRadii, NodeV8 } from './types.js';

// V-87 contract (docs/plans/viz-v87-frame-corners-contract.md), S1: the corner radii of a node
// that takes them. A rectangle always holds four; a frame or symbol holds none when square.

const SQUARE: CornerRadii = Object.freeze([0, 0, 0, 0] as const);

type Cornered = Extract<NodeV8, { type: 'rectangle' | 'frame' | 'symbol' }>;

export function takesCorners(node: NodeV8): node is Cornered {
  return node.type === 'rectangle' || node.type === 'frame' || node.type === 'symbol';
}

/** The stored radii of `node`, four zeros for a square frame, or null when it takes none. */
export function cornerRadiiOf(node: NodeV8): CornerRadii | null {
  return takesCorners(node) ? (node.cornerRadii ?? SQUARE) : null;
}

/** `node` with `radii`; a frame or symbol drops four zeros. */
export function withCornerRadii<N extends Cornered>(node: N, radii: CornerRadii): N {
  if (node.type === 'rectangle' || radii.some((radius) => radius !== 0)) {
    return { ...node, cornerRadii: radii };
  }
  const square = { ...node };
  delete (square as { cornerRadii?: CornerRadii }).cornerRadii;
  return square;
}
