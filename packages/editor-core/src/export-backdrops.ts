import type { SceneAffine } from '@vector-studio/contracts';
import { contentBox, drawnBox, mapBox, type Box } from './export-boxes.js';
import { multiply } from './geometry.js';
import type { ExportNode, ExportScene } from './types.js';

// V-72 contract (docs/plans/viz-v72-export-formats-contract.md), section 5: which nodes the SVG
// draws again, blurred, under each node with a background blur. Pure data; the SVG writer in
// export.ts turns it into elements.

/** V72-G3: the most leaves that all backdrops of one SVG draw. */
export const MAX_BACKDROP_LEAVES = 20_000;

/** One copy of the backdrop: the image itself, or its reflection past an edge (V72-G2). */
export type BackdropTile = Readonly<{
  /** Null for the image itself. */
  mirror: SceneAffine | null;
  /** Per ancestor level, outermost first, the nodes painted before the glass, in paint order. */
  levels: readonly (readonly string[])[];
}>;

/** The blurred backdrop of one node (V72-G1). */
export type Backdrop = Readonly<{
  /** The node's ancestors inside the export, outermost first. */
  ancestors: readonly string[];
  /** The standard deviation in page units. */
  sigma: number;
  /** The page-space box that the blur reads. */
  read: Box;
  /** Whether the tiles are cut to the image, which they are when `read` passes its edge. */
  clipped: boolean;
  tiles: readonly BackdropTile[];
}>;

export type BackdropPlan = Readonly<{
  backdrops: ReadonlyMap<string, Backdrop>;
  /** The nodes whose blur is left out (V72-G3), in paint order. */
  omitted: readonly string[];
}>;

/** The children of a container that paint: a mask source does not (P4-S2). */
export function paintedChildren(
  scene: ExportScene,
  node: Extract<ExportNode, { kind: 'container' }>,
): readonly string[] {
  if (node.clip?.kind !== 'mask') return node.children;
  const source = scene.nodes.get(node.children[0] ?? '');
  return source?.kind === 'path' ? node.children.slice(1) : [];
}

function meets(a: Box, b: Box): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

/** `x → 2 at − x` on an axis with an `at`, for the reflections of V72-G2. */
function reflection(x: number | null, y: number | null): SceneAffine | null {
  if (x === null && y === null) return null;
  return [
    x === null ? 1 : -1,
    0,
    0,
    y === null ? 1 : -1,
    x === null ? 0 : 2 * x,
    y === null ? 0 : 2 * y,
  ];
}

export function planBackdrops(scene: ExportScene): BackdropPlan {
  const { nodes, bounds } = scene;
  const image: Box = {
    minX: bounds.x,
    minY: bounds.y,
    maxX: bounds.x + bounds.width,
    maxY: bounds.y + bounds.height,
  };
  const backdrops = new Map<string, Backdrop>();
  const omitted: string[] = [];
  const contents = new Map<string, Box | null>();
  const pageBoxes = new Map<string, Box | null>();
  const costs = new Map<string, number>();
  /** The leaves that each kept backdrop draws. */
  const backdropCosts = new Map<string, number>();
  let total = 0;

  /** The page box of what `id` draws, under its parent's page matrix. */
  const pageBox = (id: string, parent: SceneAffine): Box | null => {
    let box = pageBoxes.get(id);
    if (box === undefined) {
      const drawn = drawnBox(nodes, id, contents);
      box = drawn === null ? null : mapBox(drawn, multiply(parent, nodes.get(id)!.transform));
      pageBoxes.set(id, box);
    }
    return box;
  };
  /** The leaves that drawing `id` draws. Only asked for nodes painted before the current one. */
  const cost = (id: string): number => {
    let sum = costs.get(id);
    if (sum === undefined) {
      const node = nodes.get(id);
      sum = backdropCosts.get(id) ?? 0;
      if (node !== undefined && drawnBox(nodes, id, contents) !== null) {
        if (node.kind === 'container') {
          for (const child of paintedChildren(scene, node)) sum += cost(child);
        } else sum += 1;
      }
      costs.set(id, sum);
    }
    return sum;
  };

  type Level = Readonly<{ earlier: readonly string[]; parent: SceneAffine }>;
  const plan = (id: string, node: ExportNode, ancestors: readonly string[], levels: Level[]) => {
    const blur = node.effects?.find(({ kind }) => kind === 'backgroundBlur');
    if (blur === undefined || !(blur.sigma > 0)) return;
    const content = contentBox(nodes, id, contents);
    if (content === null) return;
    const page = multiply(levels[levels.length - 1]!.parent, node.transform);
    const glass = mapBox(content, page);
    if (!meets(glass, image)) return;
    const sigma = blur.sigma * Math.hypot(page[0], page[1]);
    const by = 3 * sigma;
    const read = {
      minX: glass.minX - by,
      minY: glass.minY - by,
      maxX: glass.maxX + by,
      maxY: glass.maxY + by,
    };
    const xs = [
      null,
      ...(read.minX < image.minX ? [image.minX] : []),
      ...(read.maxX > image.maxX ? [image.maxX] : []),
    ];
    const ys = [
      null,
      ...(read.minY < image.minY ? [image.minY] : []),
      ...(read.maxY > image.maxY ? [image.maxY] : []),
    ];
    const tiles: BackdropTile[] = [];
    let leaves = 0;
    for (const y of ys) {
      for (const x of xs) {
        const mirror = reflection(x, y);
        // What the tile shows of the image: the read box, reflected back.
        const region = mirror === null ? read : mapBox(read, mirror);
        if (!meets(region, image)) continue;
        const uses = levels.map(({ earlier, parent }) =>
          earlier.filter((other) => {
            const box = pageBox(other, parent);
            return box !== null && meets(box, region);
          }),
        );
        if (uses.every((level) => level.length === 0)) continue;
        for (const other of uses.flat()) leaves += cost(other);
        tiles.push({ mirror, levels: uses });
      }
    }
    if (tiles.length === 0) return;
    if (total + leaves > MAX_BACKDROP_LEAVES) {
      omitted.push(id);
      return;
    }
    total += leaves;
    backdropCosts.set(id, leaves);
    const clipped = xs.length + ys.length > 2;
    backdrops.set(id, { ancestors, sigma, read, clipped, tiles });
  };

  const visit = (
    ids: readonly string[],
    parent: SceneAffine,
    ancestors: readonly string[],
    outer: readonly Level[],
  ): void => {
    ids.forEach((id, index) => {
      const node = nodes.get(id);
      if (node === undefined || drawnBox(nodes, id, contents) === null) return;
      const levels = [...outer, { earlier: ids.slice(0, index), parent }];
      plan(id, node, ancestors, levels);
      if (node.kind === 'container') {
        const page = multiply(parent, node.transform);
        visit(paintedChildren(scene, node), page, [...ancestors, id], levels);
      }
    });
  };
  const blurred = [...nodes.values()].some(({ effects }) =>
    effects?.some(({ kind }) => kind === 'backgroundBlur'),
  );
  if (blurred) visit(scene.rootOrder, [1, 0, 0, 1, 0, 0], [], []);
  return { backdrops, omitted };
}
