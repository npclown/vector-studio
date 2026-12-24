import type { FillMeshRequest, StrokeMeshRequest } from '@vector-studio/contracts';
import { describe, expect, it } from 'vitest';

import {
  disablePathReuseForTesting,
  reusedPathsForTesting,
} from '../../packages/renderer-core/src/path-mesh-pipeline.js';
import { useFullDerivationForTesting } from '../../packages/renderer-core/src/primitive-scene-source.js';
import {
  coverageMesh,
  createStrokeHarness,
  pathStroke,
  ScriptedStrokeMeshPort,
  strokedNode,
  strokeFailed,
  strokeOk,
} from '../support/st-u6-stroke-harness.js';
import {
  failedResult,
  identity,
  okResult,
  ScriptedFillMeshPort,
  squareMesh,
  type PathNode,
} from '../support/v3a-path-harness.js';

// V-71 contract (docs/plans/viz-v71-stroke-position-contract.md), unit U2, V71-A05: over many
// frames of edits, camera moves and evictions, a pipeline that reuses its kept outcomes serves
// aligned strokes exactly as one that evaluates every path in every frame.

/** The mesh outcome of a path follows from its tag, so both twins meet the same ones. */
const TAGS = {
  plain: 0,
  failedFill: 10,
  emptyFill: 20,
  partitionFill: 30,
  failedStroke: 40,
  emptyStroke: 50,
  partitionStroke: 60,
} as const;

const empty = (request: { requestId: number; toleranceExponent: number }) =>
  ({
    requestId: request.requestId,
    toleranceExponent: request.toleranceExponent,
    status: 'empty',
  }) as const;

function twin(nodes: readonly PathNode[], reuse: boolean, byteBudget: number) {
  const fillPort = new ScriptedFillMeshPort({
    request: (request: FillMeshRequest, tag) =>
      tag === TAGS.failedFill
        ? failedResult(request, 'work-limit')
        : tag === TAGS.emptyFill
          ? empty(request)
          : okResult(
              request,
              tag === TAGS.partitionFill ? squareMesh() : coverageMesh(tag, 'winding'),
            ),
  });
  const strokePort = new ScriptedStrokeMeshPort({
    request: (request: StrokeMeshRequest, tag) =>
      tag === TAGS.failedStroke
        ? strokeFailed(request, 'invalid-stroke')
        : tag === TAGS.emptyStroke
          ? empty(request)
          : tag === TAGS.partitionStroke
            ? strokeOk(request, tag)
            : strokeOk(request, tag, coverageMesh(tag, 'union')),
  });
  const h = createStrokeHarness({ fillPort, strokePort, nodes, limits: { byteBudget } });
  if (!reuse) {
    disablePathReuseForTesting(h.pipeline);
    useFullDerivationForTesting(h.source);
  }
  let revision = 1;
  return {
    h,
    /** One node changed by a change set, which the reusing twin serves as a delta frame. */
    update: (node: PathNode) => {
      const result = h.mirror.applyChanges({
        identity,
        baseRevision: revision,
        revision: revision + 1,
        inserted: [],
        updated: [node],
        removed: [],
        orders: [],
      });
      if (result.status !== 'applied') throw new Error(JSON.stringify(result));
      revision += 1;
    },
    frame: () => {
      const { draws, notices } = h.prepare();
      return {
        draws: draws.map(({ nodeId, paint, fill, opacity, coverage, ...draw }) => ({
          nodeId,
          paint,
          fill,
          opacity,
          coverage,
          composite: draw.composite,
          strokeAlign: draw.strokeAlign,
          jointBoth: draw.jointBoth,
          toleranceExponent: draw.toleranceExponent,
        })),
        notices,
        calls: [fillPort.callCount, strokePort.callCount],
      };
    },
  };
}

/** A small seeded generator (xorshift), so a failure repeats. */
function randomOf(seed: number) {
  let state = (seed * 2654435761) >>> 0 || 1;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 2 ** 32;
  };
  return {
    next,
    pick: <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)]!,
  };
}

function randomNode({ next, pick }: ReturnType<typeof randomOf>, id: string): PathNode {
  const align = pick(['inside', 'outside', undefined] as const);
  return strokedNode(id, pick([TAGS.plain, TAGS.plain, ...Object.values(TAGS)]), {
    opacity: pick([0, 0.5, 1, 1]),
    ...(next() < 0.5 ? { fill: null } : {}),
    stroke:
      next() < 0.2
        ? null
        : pathStroke({ width: pick([0, 2, 6]), ...(align === undefined ? {} : { align }) }),
  });
}

describe('V71-A05 reuse over frames', () => {
  it.each([
    ['fill', TAGS.partitionFill],
    ['stroke', TAGS.partitionStroke],
  ] as const)('keeps the fill when an edit meets a partition %s mesh (V71-K5)', (_, tag) => {
    const { h, update, frame } = twin([strokedNode('a', tag), strokedNode('b', 0)], true, 1e9);
    frame();
    frame();
    update(strokedNode('a', tag, { stroke: pathStroke({ align: 'inside' }) }));
    for (let i = 0; i < 3; i += 1) {
      expect(h.drawn()).toEqual(['a:fill', 'b:fill', 'b:stroke']);
    }
  });

  it('serves what a pipeline without reuse serves', () => {
    let reused = 0;
    let aligned = 0;
    let unsupported = 0;
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = randomOf(seed);
      const { next, pick } = random;
      const ids = ['a', 'b', 'c', 'd'];
      const nodes = ids.map((id) => randomNode(random, id));
      const byteBudget = pick([1, 900, 1e9]);
      const twins = [twin(nodes, true, byteBudget), twin(nodes, false, byteBudget)] as const;
      for (let step = 0; step < 40; step += 1) {
        const action = next();
        if (action < 0.4) {
          const node = randomNode(random, pick(ids));
          for (const { update } of twins) update(node);
        } else if (action < 0.6) {
          const zoom = pick([1, 1, 4, 64]);
          const position = { x: pick([-10, 0, 12, 90]), y: 0 };
          for (const { h } of twins) h.setZoom(zoom, position);
        }
        const [kept, fresh] = twins.map(({ frame }) => frame());
        expect(kept, `seed ${seed} step ${step}`).toEqual(fresh);
        aligned += kept!.draws.filter((draw) => draw.strokeAlign !== undefined).length;
        unsupported += kept!.notices.filter(
          (notice) => notice.failureCode === 'stroke-align-unsupported',
        ).length;
      }
      reused += reusedPathsForTesting(twins[0].h.pipeline);
    }
    // The runs reach what they are for.
    expect(Math.min(reused, aligned)).toBeGreaterThan(500);
    expect(unsupported).toBeGreaterThan(50);
  });
});
