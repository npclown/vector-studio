import type { SceneAffine, SceneEffect, ScenePathGeometry } from '@vector-studio/contracts';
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
