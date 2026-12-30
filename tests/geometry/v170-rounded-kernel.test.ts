import { readFile } from 'node:fs/promises';
import { PATH_VERB_CODES } from '@vector-studio/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { starExtension } from '../../packages/editor-core/src/star.js';
import { shapePath } from '../../packages/editor-core/src/shape-recipe.js';
import {
  createFillMeshPort,
  createStrokeMeshPort,
} from '../../packages/geometry-wasm/src/index.js';

// V170-A13 (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md): the real kernel
// builds the fill and a 2-unit stroke of rounded polygons and stars at each frame size.

let fillPort: Awaited<ReturnType<typeof createFillMeshPort>>;
let strokePort: Awaited<ReturnType<typeof createStrokeMeshPort>>;
beforeAll(async () => {
  if (!process.env.P2_WASM_PATH) throw new Error('Run through pnpm test:geometry');
  const bytes = new Uint8Array(await readFile(process.env.P2_WASM_PATH));
  const module = await WebAssembly.compile(bytes);
  fillPort = await createFillMeshPort(module);
  strokePort = await createStrokeMeshPort(module);
});

const FRAMES = [...[1, 37.3, 120, 4096].map((size) => [size, size] as const), [300, 40] as const];
const EXPONENTS = [-4, -3, -2];
/** The renderer meshes a stroke inside or outside the edge at twice its width and cuts it (V71-K1). */
const WIDTHS = { centre: 2, 'inside or outside': 4 };
/** Radii by the frame's smaller side: small, common, and past what the shape has room for. */
const RADII = [0.02, 0.1, 10];

type Outline = Readonly<{ verbs: readonly string[]; points: readonly number[] }>;

function polygon(sides: number, width: number, height: number, radius: number): Outline {
  const { verbs, points } = shapePath({ kind: 'polygon', sides, radius }, { width, height });
  return { verbs, points: points.map((value, i) => value * (i % 2 === 0 ? width : height)) };
}
const star = (count: number, width: number, height: number, cornerRadius: number): Outline =>
  starExtension.nodeTypes![0]!.toScene(
    { points: count, innerRatio: 0.5, cornerRadius },
    { x: 0, y: 0, width, height },
  );

/** What the kernel answers for each part of the outline that has no triangles, by its place. */
function refusals(outlineOf: (width: number, height: number, radius: number) => Outline) {
  const out: string[] = [];
  for (const [width, height] of FRAMES) {
    for (const share of RADII) {
      const outline = outlineOf(width, height, share * Math.min(width, height));
      expect(outline.verbs).toContain('cubic');
      const verbs = Uint8Array.from(
        outline.verbs,
        (verb) => PATH_VERB_CODES[verb as keyof typeof PATH_VERB_CODES],
      );
      const points = Float64Array.from(outline.points);
      for (const toleranceExponent of EXPONENTS) {
        const request = { requestId: 0, verbs, points, toleranceExponent };
        const strokes = Object.entries(WIDTHS).map(([place, width]) => {
          const stroke = { ...request, width, cap: 'butt', join: 'miter', miterLimit: 4 } as const;
          return [`stroke ${place}`, strokePort.buildStrokeMeshes([stroke])] as const;
        });
        const fill = fillPort.buildFillMeshes([{ ...request, fillRule: 'nonzero' }]);
        for (const [part, result] of [['fill', fill] as const, ...strokes]) {
          const first = result.status === 'ok' ? result.results[0]! : result;
          if (first.status === 'ok' && first.mesh.indices.length > 0) continue;
          const answer = first.status === 'ok' ? 'no triangles' : JSON.stringify(first);
          out.push(
            `${part} at ${width} x ${height}, r ${share}, 2^${toleranceExponent}: ${answer}`,
          );
        }
      }
    }
  }
  return out;
}

describe('V170-A13 rounded polygons and stars on the real kernel', () => {
  it.each([3, 5, 8])('a polygon of %i sides', (sides) => {
    expect(refusals((...frame) => polygon(sides, ...frame))).toEqual([]);
  });

  it.each([5, 12])('a star of %i points', (count) => {
    expect(refusals((...frame) => star(count, ...frame))).toEqual([]);
  });
});
