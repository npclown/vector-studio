import type {
  SceneAffine,
  SceneEffect,
  ScenePathGeometry,
  SceneStrokeCap,
  SceneStrokeJoin,
} from '@vector-studio/contracts';
import { apply, boundsOfPoints } from './geometry.js';
import type { ExportNode } from './types.js';
import { strokeGrowth } from './visual-bounds.js';

// The boxes of export scene nodes: V-45 contract (docs/plans/viz-v45-export-effects-contract.md),
// V45-S3 and S4.

export type Box = Readonly<{ minX: number; minY: number; maxX: number; maxY: number }>;

function unionBox(a: Box | null, b: Box | null): Box | null {
  if (a === null || b === null) return a ?? b;
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

export function growBox(box: Box, by: number): Box {
  return {
    minX: box.minX - by,
    minY: box.minY - by,
    maxX: box.maxX + by,
    maxY: box.maxY + by,
  };
}

/** The box of a path's points, or null without any. */
export function pointsBox({ points }: ScenePathGeometry): Box | null {
  let box: Box | null = null;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i]!;
    const y = points[i + 1]!;
    box = unionBox(box, { minX: x, minY: y, maxX: x, maxY: y });
  }
  return box;
}

type Point = readonly [number, number];

/** The unit vector from `a` to the first of `points` that is not at `a`, or null. */
function towards(a: Point, points: readonly Point[]): Point | null {
  for (const [x, y] of points) {
    const length = Math.hypot(x - a[0], y - a[1]);
    if (length > 0) return [(x - a[0]) / length, (y - a[1]) / length];
  }
  return null;
}

/** Up to this miter limit `strokeBox` takes every point of a path for a corner cut by the limit. */
const PLAIN_MITER_LIMIT = 10;

/**
 * A box for what the centred `stroke` of a path paints, or null without a point. The box grows by
 * the miter limit up to `PLAIN_MITER_LIMIT`; a longer miter counts only where a corner has one,
 * since a high limit can be far more than the stroke reaches (V133-X2: the smaller a pattern's
 * tile, the truer a browser draws it). A browser may skip a very short segment or cut a dash beside
 * a corner, and then draws a miter that the path does not show; the box holds those up to
 * `PLAIN_MITER_LIMIT` only.
 */
export function strokeBox(
  geometry: ScenePathGeometry,
  stroke: Readonly<{
    width: number;
    cap: SceneStrokeCap;
    join: SceneStrokeJoin;
    miterLimit: number;
  }>,
): Box | null {
  const points = pointsBox(geometry);
  if (points === null) return null;
  const half = stroke.width / 2;
  const plain = strokeGrowth(
    { ...stroke, miterLimit: Math.min(stroke.miterLimit, PLAIN_MITER_LIMIT) },
    undefined,
  );
  let box: Box = growBox(points, plain);
  if (stroke.join !== 'miter' || stroke.miterLimit <= PLAIN_MITER_LIMIT) return box;
  /** The miter's tip where a stroke along unit vector `u` turns along `v`. */
  const corner = ([x, y]: Point, u: Point | null, v: Point | null) => {
    if (u === null || v === null) return;
    // 1 / sin of half the corner's angle; at a full turn there is no miter.
    const ratio = Math.SQRT2 / Math.sqrt(Math.max(0, 1 + u[0] * v[0] + u[1] * v[1]));
    const [dx, dy] = [u[0] - v[0], u[1] - v[1]];
    const length = Math.hypot(dx, dy);
    // A little over the limit counts, since the numbers in the file are rounded.
    if (length === 0 || !(ratio <= stroke.miterLimit * 1.001)) return;
    const by = (half * ratio) / length;
    const tip = { x: x + dx * by, y: y + dy * by };
    box = unionBox(box, { minX: tip.x, minY: tip.y, maxX: tip.x, maxY: tip.y })!;
  };
  const p = geometry.points;
  const pointAt = (i: number): Point => [p[i]!, p[i + 1]!];
  let at = 0;
  let start: Point = [0, 0];
  let last: Point = start;
  /** The directions of the subpath's first segment and of the one before. */
  let first: Point | null = null;
  let before: Point | null = null;
  /** One segment through `controls`, which end with its end. */
  const segment = (controls: readonly Point[]) => {
    const out = towards(last, controls);
    if (out === null) return;
    corner(last, before, out);
    first ??= out;
    const end = controls[controls.length - 1]!;
    const back = towards(end, [...controls.slice(0, -1).reverse(), last]);
    before = back === null ? null : [-back[0], -back[1]];
    last = end;
  };
  for (const verb of geometry.verbs) {
    switch (verb) {
      case 'move':
        start = pointAt(at);
        last = start;
        first = null;
        before = null;
        at += 2;
        break;
      case 'line':
        segment([pointAt(at)]);
        at += 2;
        break;
      case 'cubic':
        segment([pointAt(at), pointAt(at + 2), pointAt(at + 4)]);
        at += 6;
        break;
      case 'close':
        segment([start]);
        corner(start, before, first);
        first = null;
        before = null;
        break;
    }
  }
  return box;
}

/** The bounds of `box` mapped by `m`. */
export function mapBox({ minX, minY, maxX, maxY }: Box, m: SceneAffine): Box {
  const mapped = boundsOfPoints([
    apply(m, minX, minY),
    apply(m, maxX, minY),
    apply(m, maxX, maxY),
    apply(m, minX, maxY),
  ])!;
  return {
    minX: mapped.x,
    minY: mapped.y,
    maxX: mapped.x + mapped.width,
    maxY: mapped.y + mapped.height,
  };
}

/**
 * V45-S4: how far `effects` draw past their content (`output`), and how far away content can
 * change a pixel (`sample`, which counts inner shadows too), in the node's units.
 */
export function effectReach(effects: readonly SceneEffect[]): { output: number; sample: number } {
  let blur = 0;
  let output = 0;
  let sample = 0;
  for (const effect of effects) {
    if (effect.kind === 'layerBlur') blur = 3 * effect.sigma;
    if (effect.kind !== 'dropShadow' && effect.kind !== 'innerShadow') continue;
    const reach = 3 * effect.sigma + Math.max(Math.abs(effect.offsetX), Math.abs(effect.offsetY));
    sample = Math.max(sample, reach);
    if (effect.kind === 'dropShadow') output = Math.max(output, reach);
  }
  return { output: blur + output, sample: blur + sample };
}

/** V45-S3: the content box of node `id` in its own space, or null when it draws nothing. */
export function contentBox(
  nodes: ReadonlyMap<string, ExportNode>,
  id: string,
  memo: Map<string, Box | null>,
): Box | null {
  const held = memo.get(id);
  if (held !== undefined) return held;
  const node = nodes.get(id);
  let box: Box | null = null;
  switch (node?.kind) {
    case 'path': {
      const stroked = node.stroke !== null && node.stroke.width > 0;
      if (node.fill === null && !stroked) break;
      box = pointsBox(node.geometry);
      if (box !== null && stroked) {
        box = growBox(box, strokeGrowth(node.stroke, node.stroke.align));
      }
      break;
    }
    case 'text':
      // Glyph ink is not known here: twice the size on every side of the pen range covers it.
      for (const run of node.runs) {
        for (const { x, y, advance } of run.clusters) {
          const pen = {
            minX: Math.min(x, x + advance),
            minY: y,
            maxX: Math.max(x, x + advance),
            maxY: y,
          };
          box = unionBox(box, growBox(pen, 2 * run.size));
        }
      }
      break;
    case 'container': {
      const mask = node.clip?.kind === 'mask';
      if (mask && nodes.get(node.children[0] ?? '')?.kind !== 'path') break;
      for (const childId of mask ? node.children.slice(1) : node.children) {
        const drawn = drawnBox(nodes, childId, memo);
        if (drawn === null) continue;
        box = unionBox(box, mapBox(drawn, nodes.get(childId)!.transform));
      }
      if (box !== null && node.clip?.kind === 'rect') {
        const { x, y, width, height } = node.clip;
        const cut = {
          minX: Math.max(box.minX, x),
          minY: Math.max(box.minY, y),
          maxX: Math.min(box.maxX, x + width),
          maxY: Math.min(box.maxY, y + height),
        };
        box = cut.maxX > cut.minX && cut.maxY > cut.minY ? cut : null;
      }
      break;
    }
  }
  memo.set(id, box);
  return box;
}

/** What node `id` draws in its own space, its effects included, or null when it draws nothing. */
export function drawnBox(
  nodes: ReadonlyMap<string, ExportNode>,
  id: string,
  memo: Map<string, Box | null>,
): Box | null {
  const node = nodes.get(id);
  if (node === undefined || !(node.opacity > 0)) return null;
  const inner = contentBox(nodes, id, memo);
  return inner === null ? null : growBox(inner, effectReach(node.effects ?? []).output);
}
