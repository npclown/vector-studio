import type { FillMeshRequest, SceneClip, StrokeMeshRequest } from '@vector-studio/contracts';
import { describe, expect, it } from 'vitest';

import type { PathMeshNotice } from '../../packages/renderer-core/src/path-mesh-pipeline.js';
import { RetainedSceneMirror } from '../../packages/renderer-core/src/scene-mirror.js';
import { getPathLocalStrokeBounds } from '../../packages/renderer-core/src/scene-numeric.js';
import {
  coverageMesh,
  createStrokeHarness,
  pathStroke,
  ScriptedStrokeMeshPort,
  strokeFailed,
  strokedNode,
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

// V-71 contract (docs/plans/viz-v71-stroke-position-contract.md), unit U2: the scene field
// (V71-R1, acceptance V71-A03), the meshes, draws and notices of a path with an aligned stroke
// (V71-K1, K2 and K5, V71-A05), and the renderer's bounds and culling (V71-G2, V71-A07).

const aligned = (align: 'inside' | 'outside', overrides: Parameters<typeof strokedNode>[2] = {}) =>
  strokedNode('a', 0, { stroke: pathStroke({ align }), ...overrides });

function mirrorOf(options: Partial<{ fills: boolean; strokes: boolean }> = {}) {
  const support = (on = true) => (on ? 'supported' : 'unsupported');
  return new RetainedSceneMirror(undefined, {
    pathNodes: 'supported',
    pathFills: support(options.fills),
    pathStrokes: support(options.strokes),
    dashes: 'supported',
  });
}

const apply = (mirror: RetainedSceneMirror, node: unknown, revision = 1) => {
  const result = mirror.replaceSnapshot({
    identity,
    revision,
    nodes: [node as PathNode],
    rootOrder: ['a'],
  });
  return result.status === 'invalid-scene' ? result.reason : result.status;
};

const withAlign = (align: unknown, stroke: Record<string, unknown> = {}) => {
  const node = strokedNode('a', 0);
  return { ...node, style: { ...node.style, stroke: { ...pathStroke(), ...stroke, align } } };
};

describe('V71-A03 scene field', () => {
  it('accepts the two values, with a dash and at width 0, and rejects others', () => {
    for (const align of ['inside', 'outside']) {
      expect(apply(mirrorOf(), withAlign(align))).toBe('applied');
      expect(apply(mirrorOf(), withAlign(align, { width: 0 }))).toBe('applied');
      expect(apply(mirrorOf(), withAlign(align, { dash: { pattern: [2, 1], phase: 0 } }))).toBe(
        'applied',
      );
    }
    for (const align of ['center', 'Inside', '', null, undefined, 1]) {
      expect(apply(mirrorOf(), withAlign(align)), String(align)).toBe('invalid-value');
    }
  });

  it('rejects a doubled width that is not finite', () => {
    const node = (extra: Record<string, unknown>) => ({
      ...withAlign('inside', { width: Number.MAX_VALUE, join: 'bevel', ...extra }),
      geometry: { ...strokedNode('a', 0).geometry, verbs: [], points: [] },
    });
    expect(apply(mirrorOf(), node({}))).toBe('invalid-value');
    expect(apply(mirrorOf(), node({ width: Number.MAX_VALUE / 2 }))).toBe('applied');
  });

  it('needs both ports, whatever the fill, at a width above 0', () => {
    const noFill = aligned('inside', { fill: null });
    expect(apply(mirrorOf({ fills: false }), noFill)).toBe('unsupported-feature');
    expect(apply(mirrorOf({ strokes: false }), noFill)).toBe('unsupported-feature');
    expect(apply(mirrorOf(), noFill)).toBe('applied');
    expect(apply(mirrorOf({ fills: false }), strokedNode('a', 0, { fill: null }))).toBe('applied');
    const zero = aligned('inside', {
      fill: null,
      stroke: pathStroke({ align: 'inside', width: 0 }),
    });
    expect(apply(mirrorOf({ fills: false }), zero)).toBe('applied');
  });

  it('takes part in scene equality', () => {
    const mirror = mirrorOf();
    expect(apply(mirror, aligned('inside'))).toBe('applied');
    expect(apply(mirror, aligned('inside'))).toBe('replayed');
    expect(apply(mirror, aligned('outside'))).not.toBe('replayed');
    expect(apply(mirror, strokedNode('a', 0))).not.toBe('replayed');
  });
});

describe('V71-G2 bounds', () => {
  it('keeps an inside stroke in the points box and grows an outside one as a doubled stroke', () => {
    const points = [0, 0, 10, 0, 10, 10];
    const box = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    for (const style of [{}, { join: 'round' as const, cap: 'square' as const }]) {
      expect(getPathLocalStrokeBounds(points, pathStroke({ ...style, align: 'inside' }))).toEqual(
        box,
      );
      expect(
        getPathLocalStrokeBounds(points, pathStroke({ ...style, width: 3, align: 'outside' })),
      ).toEqual(getPathLocalStrokeBounds(points, pathStroke({ ...style, width: 6 })));
    }
    expect(getPathLocalStrokeBounds(points, pathStroke({ align: 'inside', width: 0 }))).toBeNull();
    expect(getPathLocalStrokeBounds([], pathStroke({ align: 'inside' }))).toBeNull();
  });
});

type MeshCase = Readonly<{
  fill?: (request: FillMeshRequest) => ReturnType<typeof okResult>;
  stroke?: (request: StrokeMeshRequest) => ReturnType<typeof strokeOk>;
}>;

function harness(node: PathNode, meshes: MeshCase = {}) {
  const fillPort = new ScriptedFillMeshPort({
    request: (request, tag) =>
      meshes.fill?.(request) ?? okResult(request, coverageMesh(tag, 'winding')),
  });
  const strokePort = new ScriptedStrokeMeshPort({
    request: (request, tag) =>
      meshes.stroke?.(request) ?? strokeOk(request, tag, coverageMesh(tag, 'union')),
  });
  const h = createStrokeHarness({ fillPort, strokePort, nodes: [node], clips: 'supported' });
  const calls = () => [fillPort.callCount, strokePort.callCount];
  const shape = () =>
    h
      .prepare()
      .draws.map((draw) =>
        [
          draw.paint ?? 'fill',
          ...(draw.composite === undefined ? [] : [draw.composite]),
          ...(draw.strokeAlign === undefined ? [] : [draw.strokeAlign]),
          ...(draw.jointBoth === true ? ['both'] : []),
        ].join(' '),
      );
  return { h, fillPort, strokePort, calls, shape };
}

describe('V71-A05 meshes and draws', () => {
  it('meshes the stroke at twice its width and moves it to the other side without a call', () => {
    const { h, strokePort, calls, shape } = harness(aligned('inside'));
    expect(shape()).toEqual(['fill joint-fill inside', 'stroke']);
    expect(strokePort.calls[0]!.map((request) => request.width)).toEqual([4]);
    h.replace([aligned('outside')]);
    expect(shape()).toEqual(['fill joint-fill outside', 'stroke']);
    h.setZoom(1, { x: 3, y: 2 });
    expect(shape()).toEqual(['fill joint-fill outside', 'stroke']);
    expect(calls()).toEqual([1, 1]);
    // A centred stroke of twice the width is the same mesh.
    h.replace([strokedNode('a', 0, { stroke: pathStroke({ width: 4 }) })]);
    expect(shape()).toEqual(['fill', 'stroke']);
    expect(calls()).toEqual([1, 1]);
  });

  it('asks for the both cover only inside and between opacity 0 and 1', () => {
    for (const [align, opacity, expected] of [
      ['inside', 0.5, 'fill joint-fill inside both'],
      ['inside', 1, 'fill joint-fill inside'],
      // 1 as the 32-bit float the shader reads.
      ['inside', 0.99999999, 'fill joint-fill inside'],
      ['inside', 0, 'fill joint-fill inside'],
      ['outside', 0.5, 'fill joint-fill outside'],
    ] as const) {
      expect(harness(aligned(align, { opacity })).shape()).toEqual([expected, 'stroke']);
    }
  });

  it('meshes a missing fill paint and draws it transparent', () => {
    const { h, fillPort } = harness(aligned('outside', { fill: null }));
    const [fill, stroke] = h.prepare().draws;
    expect(fill).toMatchObject({ composite: 'joint-fill', fill: { r: 0, g: 0, b: 0, a: 0 } });
    expect(stroke).toMatchObject({ paint: 'stroke' });
    expect(fillPort.callCount).toBe(1);
  });

  it('draws a width-0 aligned stroke as the fill alone', () => {
    const { shape, calls } = harness(
      aligned('inside', { stroke: pathStroke({ align: 'inside', width: 0 }) }),
    );
    expect(shape()).toEqual(['fill']);
    expect(calls()).toEqual([1, 0]);
  });

  it('V71-A07: draws both when only the outside stroke is in view, and culls an inside one', () => {
    // The outline spans x in [0, 10]; the stroke reaches 2 * 4 = 8 units further.
    const { h, shape } = harness(aligned('outside'));
    h.setZoom(1, { x: 15, y: 0 });
    expect(shape()).toEqual(['fill joint-fill outside', 'stroke']);
    h.setZoom(1, { x: 25, y: 0 });
    expect(shape()).toEqual([]);
    h.replace([aligned('inside')]);
    h.setZoom(1, { x: 15, y: 0 });
    expect(shape()).toEqual([]);
    h.setZoom(1, { x: 5, y: 0 });
    expect(shape()).toEqual(['fill joint-fill inside', 'stroke']);
  });
});

const empty = (request: { requestId: number; toleranceExponent: number }) =>
  ({
    requestId: request.requestId,
    toleranceExponent: request.toleranceExponent,
    status: 'empty',
  }) as const;

describe('V71-K5 special meshes', () => {
  it('an empty fill region has no inside, and everything is outside it', () => {
    expect(harness(aligned('inside'), { fill: empty }).shape()).toEqual([]);
    expect(harness(aligned('outside'), { fill: empty }).shape()).toEqual(['stroke']);
  });

  it('an empty stroke mesh leaves the fill, or nothing without a fill paint', () => {
    for (const align of ['inside', 'outside'] as const) {
      expect(harness(aligned(align), { stroke: empty }).shape()).toEqual(['fill']);
      expect(harness(aligned(align, { fill: null }), { stroke: empty }).shape()).toEqual([]);
    }
  });

  const notice: PathMeshNotice = {
    nodeId: 'a',
    failureScope: 'renderer',
    failureCode: 'stroke-align-unsupported',
    toleranceExponent: null,
    paint: 'stroke',
  };
  it.each([
    ['fill', { fill: (request: FillMeshRequest) => okResult(request, squareMesh()) }],
    ['stroke', { stroke: (request: StrokeMeshRequest) => strokeOk(request) }],
  ] as const)('a partition %s mesh drops the stroke with one notice', (_, meshes) => {
    const { h, shape } = harness(aligned('inside', { opacity: 0.5 }), meshes);
    const first = h.prepare();
    expect(first.draws.map((draw) => [draw.paint, draw.composite])).toEqual([['fill', undefined]]);
    expect(first.notices).toEqual([notice]);
    // On the transition only; again after the path left the state.
    expect(h.prepare().notices).toEqual([]);
    h.replace([strokedNode('a', 0)]);
    expect(shape()).toEqual(['fill', 'stroke']);
    h.replace([aligned('outside')]);
    expect(h.prepare().notices).toEqual([notice]);
    // Losing the stroke leaves the state too, with a fill paint or without.
    for (const fill of [undefined, null]) {
      h.replace([aligned('outside', { stroke: null, ...(fill === null ? { fill } : {}) })]);
      expect(h.prepare().notices).toEqual([]);
      h.replace([aligned('outside')]);
      expect(h.prepare().notices).toEqual([notice]);
    }
    h.replace([aligned('outside', { fill: null })]);
    expect(shape()).toEqual([]);
  });

  it('notifies again after the path was a mask source', () => {
    const inside = aligned('inside', { parentId: 'm' });
    const { h } = harness(strokedNode('unused', 0), {
      fill: (request) => okResult(request, squareMesh()),
    });
    const show = (clip: SceneClip) => {
      const result = h.replace([
        {
          id: 'm',
          parentId: null,
          transform: [1, 0, 0, 1, 0, 0],
          visible: true,
          opacity: 1,
          kind: 'container',
          clip,
          children: ['a', 'b'],
        },
        inside,
        strokedNode('b', 0, { parentId: 'm', stroke: null }),
      ]);
      expect(result.status).toBe('applied');
      return h.prepare().notices;
    };
    expect(show(null)).toEqual([notice]);
    expect(show({ kind: 'mask' })).toEqual([]);
    expect(show(null)).toEqual([notice]);
  });

  it('a failed fill mesh hides a path without a fill paint (O1)', () => {
    const { h } = harness(aligned('outside', { fill: null }), {
      fill: (request) => failedResult(request, 'work-limit'),
    });
    const frame = h.prepare();
    expect(frame.draws).toEqual([]);
    expect(frame.notices).toMatchObject([{ failureCode: 'work-limit', paint: 'fill' }]);
    // The kept failure is replayed in the frames after it.
    for (let i = 0; i < 4; i += 1) expect(h.prepare()).toEqual({ draws: [], notices: [] });
  });

  it('a failed stroke mesh without a fill paint stays hidden over a zoom', () => {
    const { h } = harness(aligned('outside', { fill: null }), {
      stroke: (request) => strokeFailed(request, 'invalid-stroke'),
    });
    for (const zoom of [1, 64]) {
      h.setZoom(zoom);
      for (let i = 0; i < 4; i += 1) expect(h.prepare().draws).toEqual([]);
    }
  });
});
