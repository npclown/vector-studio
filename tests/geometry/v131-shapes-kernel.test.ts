import { readFile } from 'node:fs/promises';
import { PATH_VERB_CODES } from '@vector-studio/contracts';
import { validateShapeRecipe, type ShapeRecipe } from '@vector-studio/model';
import { beforeAll, describe, expect, it } from 'vitest';
import { shapePath } from '../../packages/editor-core/src/shape-recipe.js';
import {
  createFillMeshPort,
  createStrokeMeshPort,
} from '../../packages/geometry-wasm/src/index.js';
import SHAPES from '../fixtures/v131/shapes.json' with { type: 'json' };

// V131-A04 (docs/plans/viz-v131-editable-polygons-arcs-contract.md): the real kernel builds the
// fill and a 2-unit stroke of every fixture shape, in a square and a 3 to 1 frame of each size.

let fillPort: Awaited<ReturnType<typeof createFillMeshPort>>;
let strokePort: Awaited<ReturnType<typeof createStrokeMeshPort>>;
beforeAll(async () => {
  if (!process.env.P2_WASM_PATH) throw new Error('Run through pnpm test:geometry');
  const bytes = new Uint8Array(await readFile(process.env.P2_WASM_PATH));
  const module = await WebAssembly.compile(bytes);
  fillPort = await createFillMeshPort(module);
  strokePort = await createStrokeMeshPort(module);
});

const SIZES = [1, 37.3, 120, 4096];
const EXPONENTS = [-4, -3, -2];

const recipe = (name: string): ShapeRecipe => {
  const read = validateShapeRecipe(SHAPES[name as keyof typeof SHAPES]);
  if (!read.ok) throw new Error(`${name}: ${read.path}`);
  return read.value;
};

/** What the kernel answers for each part of the shape that has no triangles, by its place. */
function refusals(name: string): string[] {
  const { verbs: names, points: unit } = shapePath(recipe(name));
  const verbs = Uint8Array.from(names, (verb) => PATH_VERB_CODES[verb]);
  const out: string[] = [];
  for (const size of SIZES) {
    for (const [width, height] of [
      [size, size],
      [size, size / 3],
    ] as const) {
      const points = Float64Array.from(unit, (value, i) => value * (i % 2 === 0 ? width : height));
      for (const toleranceExponent of EXPONENTS) {
        const request = { requestId: 0, verbs, points, toleranceExponent };
        const fill = fillPort.buildFillMeshes([{ ...request, fillRule: 'nonzero' }]);
        const stroke = strokePort.buildStrokeMeshes([
          { ...request, width: 2, cap: 'butt', join: 'miter', miterLimit: 4 },
        ]);
        for (const [part, result] of [
          ['fill', fill],
          ['stroke', stroke],
        ] as const) {
          const first = result.status === 'ok' ? result.results[0]! : result;
          if (first.status === 'ok' && first.mesh.indices.length > 0) continue;
          const at = `${width} x ${Number(height.toFixed(3))} at 2^${toleranceExponent}`;
          out.push(
            `${part} ${at}: ${JSON.stringify(first.status === 'ok' ? 'no triangles' : first)}`,
          );
        }
      }
    }
  }
  return out;
}

describe('V131-A04 fixture shapes on the real kernel', () => {
  it.each(Object.keys(SHAPES))('%s', (name) => {
    expect(refusals(name)).toEqual([]);
  });
});
