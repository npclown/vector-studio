import { readFile } from 'node:fs/promises';
import { PATH_VERB_CODES } from '@vector-studio/contracts';
import type { CornerRadii } from '@vector-studio/model';
import { beforeAll, describe, expect, it } from 'vitest';
import { boxOutline } from '../../packages/editor-core/src/box-outline.js';
import {
  createFillMeshPort,
  createStrokeMeshPort,
} from '../../packages/geometry-wasm/src/index.js';
import { fixtures, type Fixture } from '../support/v170-corners.js';

// V170-A04 (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md): the real kernel
// builds the fill and a 2-unit stroke of every fixture outline at each size.

let fillPort: Awaited<ReturnType<typeof createFillMeshPort>>;
let strokePort: Awaited<ReturnType<typeof createStrokeMeshPort>>;
beforeAll(async () => {
  if (!process.env.P2_WASM_PATH) throw new Error('Run through pnpm test:geometry');
  const bytes = new Uint8Array(await readFile(process.env.P2_WASM_PATH));
  const module = await WebAssembly.compile(bytes);
  fillPort = await createFillMeshPort(module);
  strokePort = await createStrokeMeshPort(module);
});

/** The width of the box; its height and radii follow. */
const SIZES = [1, 37.3, 120, 4096];
const EXPONENTS = [-4, -3, -2];
/** The renderer meshes a stroke inside or outside the edge at twice its width and cuts it (V71-K1). */
const WIDTHS = { centre: 2, 'inside or outside': 4 };

/** What the kernel answers for each part of the outline that has no triangles, by its place. */
function refusals(fixture: Fixture): string[] {
  const out: string[] = [];
  for (const size of SIZES) {
    const scale = size / fixture.width;
    const radii = fixture.radii.map((r) => r * scale) as unknown as CornerRadii;
    const outline = boxOutline(size, fixture.height * scale, radii, fixture.smoothing);
    expect(outline.verbs).toEqual(fixture.verbs);
    const verbs = Uint8Array.from(outline.verbs, (verb) => PATH_VERB_CODES[verb]);
    const points = Float64Array.from(outline.points);
    for (const toleranceExponent of EXPONENTS) {
      const request = { requestId: 0, verbs, points, toleranceExponent };
      const strokes = Object.entries(WIDTHS).flatMap(([place, width]) =>
        (['miter', 'round', 'bevel'] as const).map((join) => {
          const stroke = { ...request, width, cap: 'butt', join, miterLimit: 4 } as const;
          return [`${join} stroke ${place}`, strokePort.buildStrokeMeshes([stroke])] as const;
        }),
      );
      const fill = fillPort.buildFillMeshes([{ ...request, fillRule: 'nonzero' }]);
      for (const [part, result] of [['fill', fill] as const, ...strokes]) {
        const first = result.status === 'ok' ? result.results[0]! : result;
        if (first.status === 'ok' && first.mesh.indices.length > 0) continue;
        const answer = first.status === 'ok' ? 'no triangles' : JSON.stringify(first);
        out.push(`${part} at ${size}, 2^${toleranceExponent}: ${answer}`);
      }
    }
  }
  return out;
}

describe('V170-A04 the outlines of smoothed boxes on the real kernel', () => {
  it.each(fixtures.map((fixture) => [fixture.name, fixture] as const))('%s', (_, fixture) => {
    expect(refusals(fixture)).toEqual([]);
  });
});
