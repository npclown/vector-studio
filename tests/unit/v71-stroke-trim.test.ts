import type { FillMeshRequest, StrokeMeshRequest } from '@vector-studio/contracts';
import {
  ResourceAccounting,
  type PrimitivePacket,
  type PrimitiveTarget,
} from '@vector-studio/renderer-core';
import { describe, expect, it } from 'vitest';

import {
  meshJointSteps,
  meshStencilPassReference,
  meshStencilPassState,
  type MeshCoverRule,
  type MeshTrimKind,
} from '../../packages/renderer-webgpu/src/mesh-pipeline.js';
import { createNativePrimitiveSceneCreation } from '../../packages/renderer-webgpu/src/native-primitive-scene.js';
import {
  composite,
  premultiplied,
  simulateJoint,
  type Rgba,
} from '../support/joint-stencil-model.js';
import { nativeFixture, nativeScene, submitted } from '../support/p4-native-fixture.js';
import {
  createStrokeHarness,
  ScriptedStrokeMeshPort,
  coverageMesh,
  pathStroke,
  strokedNode,
  strokeOk,
} from '../support/st-u6-stroke-harness.js';
import { okResult, ScriptedFillMeshPort } from '../support/v3a-path-harness.js';

// V-71 contract (docs/plans/viz-v71-stroke-position-contract.md), unit U2: the trim states
// (V71-K3), the per-sample simulation of V71-K2 (V71-A04), and the encoding and packet checks of
// V71-A05 over the fake device.

const RULES = ['nonzero', 'evenodd'] as const;
const ALIGNS = ['inside', 'outside'] as const;

describe('V71-K3 trim states', () => {
  it('clears the stroke bit where the count is on the other side, and nothing else', () => {
    const summary = (kind: MeshTrimKind) => {
      const state = meshStencilPassState(kind);
      expect(state.stencilBack).toEqual(state.stencilFront);
      expect(meshStencilPassReference(kind)).toBe(0);
      const { compare, passOp, failOp } = state.stencilFront!;
      return [compare, state.stencilReadMask, passOp, failOp, state.stencilWriteMask];
    };
    expect(summary('trim-inside-nonzero')).toEqual(['equal', 0x7f, 'zero', 'keep', 0x80]);
    expect(summary('trim-inside-evenodd')).toEqual(['equal', 0x01, 'zero', 'keep', 0x80]);
    expect(summary('trim-outside-nonzero')).toEqual(['not-equal', 0x7f, 'zero', 'keep', 0x80]);
    expect(summary('trim-outside-evenodd')).toEqual(['not-equal', 0x01, 'zero', 'keep', 0x80]);
  });

  it('encodes the both cover only when asked for', () => {
    const covers = (jointBoth?: true) =>
      meshJointSteps('nonzero', { strokeAlign: 'inside', ...(jointBoth ? { jointBoth } : {}) }).map(
        (step) => (step.stage === 'cover' ? step.cover : step.kind),
      );
    expect(covers()).toEqual([
      'joint-stroke',
      'joint-fill',
      'trim-inside-nonzero',
      'joint-fill-nonzero',
      'joint-stroke',
    ]);
    expect(covers(true)).toEqual([
      'joint-stroke',
      'joint-fill',
      'trim-inside-nonzero',
      'joint-both-nonzero',
      'joint-fill-nonzero',
      'joint-stroke',
    ]);
  });
});

describe('V71-A04 per-sample simulation of the aligned steps', () => {
  const s = premultiplied([1, 0.3, 0.1], 0.9);
  const opaque = premultiplied([1, 0.3, 0.1], 1);
  const background = premultiplied([0.1, 0.1, 0.1], 1);
  const fills: readonly (readonly [string, Rgba])[] = [
    ['a fill', premultiplied([0.2, 0.6, 1], 0.8)],
    ['no fill paint', [0, 0, 0, 0]],
  ];
  for (const rule of RULES) {
    for (const strokeAlign of ALIGNS) {
      it(`composites the cut stroke over the fill and ends at 0 (${rule}, ${strokeAlign})`, () => {
        let worst = 0;
        let cases = 0;
        for (const [name, f] of fills) {
          for (const paint of [s, opaque]) {
            for (const opacity of [0.25, 0.5, 1]) {
              for (let fill = -119; fill <= 119; fill += 1) {
                for (let stroke = 0; stroke <= 5; stroke += 1) {
                  const inFill = rule === 'nonzero' ? fill !== 0 : fill % 2 !== 0;
                  const inStroke = stroke > 0 && inFill === (strokeAlign === 'inside');
                  const expected = composite(inFill, inStroke, opacity, f, paint, background);
                  // A sample no triangle of a mesh crosses can lie outside its cover quad.
                  for (const fillQuad of fill === 0 ? [true, false] : [true]) {
                    for (const strokeQuad of stroke === 0 ? [true, false] : [true]) {
                      const result = simulateJoint({
                        rule,
                        fill,
                        stroke,
                        opacity,
                        f,
                        s: paint,
                        background,
                        fillQuad,
                        strokeQuad,
                        align: {
                          strokeAlign,
                          ...(strokeAlign === 'inside' && opacity < 1 ? { jointBoth: true } : {}),
                        },
                      });
                      cases += 1;
                      if (result.stencil !== 0)
                        throw new Error(`${name} o ${opacity} fill ${fill} stroke ${stroke} leaks`);
                      result.colour.forEach((channel, index) => {
                        worst = Math.max(worst, Math.abs(channel - expected[index]!));
                      });
                    }
                  }
                }
              }
            }
          }
        }
        expect(cases).toBeGreaterThan(17_000);
        expect(worst).toBeLessThan(1e-12);
      });
    }
  }
});

// ---------------------------------------------------------------------------------------------

type Draw = NonNullable<PrimitivePacket['mesh']>['draws'][number];

const harness = (options: Partial<Parameters<typeof createStrokeHarness>[0]>) =>
  createStrokeHarness({
    fillPort: new ScriptedFillMeshPort({
      request: (request: FillMeshRequest, tag: number) =>
        okResult(request, coverageMesh(tag, 'winding')),
    }),
    strokePort: new ScriptedStrokeMeshPort({
      request: (request: StrokeMeshRequest, tag: number) =>
        strokeOk(request, tag, coverageMesh(tag, 'union')),
    }),
    ...options,
  });

const meshCalls = (calls: readonly (readonly unknown[])[]) =>
  calls.flatMap((call): unknown[] => {
    if (call[0] === 'beginRenderPass') return [`pass ${String(call[1])}`];
    if (call[0] === 'setPipeline') return [String(call[1])];
    if (call[0] === 'setStencilReference') return [`ref ${String(call[1])}`];
    if (call[0] === 'draw') return [call.slice(1)];
    return [];
  });

const tri = (draw: Draw) => [
  3 * (draw.triangleCount - 2),
  1,
  3 * draw.firstTriangle,
  draw.instance,
];
const quad = (draw: Draw) => [
  6,
  1,
  3 * (draw.firstTriangle + draw.triangleCount - 2),
  draw.instance,
];

/** V71-K2's calls, with the pass's stencil format and the covers' label parts. */
function alignedSteps(
  fill: Draw,
  stroke: Draw,
  rule: MeshCoverRule,
  { format = 'bgra8unorm', cover = 'vector-studio/p3-mesh-cover-', suffix = '' } = {},
) {
  const stencil = (kind: string) => `vector-studio/e39-mesh-stencil-${kind}-${format}-4x`;
  return [
    stencil('joint-stroke'),
    'ref 128',
    tri(stroke),
    stencil('joint-fill'),
    'ref 0',
    tri(fill),
    stencil(`trim-${fill.strokeAlign!}-${rule}`),
    'ref 0',
    quad(stroke),
    ...(fill.jointBoth === true
      ? [
          `${cover}joint-both-${rule}-4x${suffix}`,
          `ref ${rule === 'nonzero' ? 128 : 129}`,
          quad(fill),
        ]
      : []),
    `${cover}joint-fill-${rule}-4x${suffix}`,
    `ref ${rule === 'nonzero' ? 0 : 1}`,
    quad(fill),
    `${cover}joint-stroke-4x${suffix}`,
    'ref 128',
    quad(stroke),
  ];
}

/** The calls from the first joint stroke stencil pass at or after `from`. */
function jointCalls(calls: readonly unknown[], from: number, length: number, format: string) {
  const start = calls.indexOf(`vector-studio/e39-mesh-stencil-joint-stroke-${format}-4x`, from);
  expect(start).toBeGreaterThan(from);
  return calls.slice(start, start + length);
}

describe('V71-A05 aligned encoding (main, layer and count passes)', () => {
  for (const rule of RULES) {
    for (const align of ALIGNS) {
      for (const opacity of [0.5, 1]) {
        it(`draws the main pass's steps (${rule}, ${align}, opacity ${opacity})`, async () => {
          const fixture = nativeFixture();
          const { scene, creation, target } = await nativeScene(fixture, { meshPipeline: true });
          const h = harness({
            nodes: [
              strokedNode('a', 120, { opacity, fillRule: rule, stroke: pathStroke({ align }) }),
            ],
          });
          const packet = h.source.prepare(target)!;
          const [fill, stroke] = packet.mesh!.draws;
          expect(fill).toMatchObject({ composite: 'joint-fill', strokeAlign: align });
          expect(fill!.jointBoth).toBe(align === 'inside' && opacity < 1 ? true : undefined);
          submitted(scene.submitPrimitivePacket(packet));
          const expected = alignedSteps(fill!, stroke!, rule);
          expect(
            jointCalls(meshCalls(fixture.calls), 0, expected.length + 3, 'bgra8unorm'),
          ).toEqual(expected);
          creation.dispose();
        });
      }
    }
  }

  it('draws a layer tile pass with the layer covers and the plain trim', async () => {
    const fixture = nativeFixture();
    const { scene, creation, target } = await nativeScene(fixture, {
      meshPipeline: true,
      clipPipeline: true,
      paintPipeline: true,
      layerPipeline: true,
    });
    const h = harness({
      clips: 'rect',
      groupOpacity: 'supported',
      nodes: [
        {
          id: 'g',
          parentId: null,
          transform: [1, 0, 0, 1, 0, 0],
          visible: true,
          opacity: 0.5,
          kind: 'container',
          clip: null,
          children: ['a', 'x'],
        },
        strokedNode('a', 120, { parentId: 'g', stroke: pathStroke({ align: 'outside' }) }),
        strokedNode('x', 160, { parentId: 'g' }),
      ],
    });
    const packet = h.source.prepare(target)!;
    const [fill, stroke] = packet.layers!.layers[0]!.meshDraws;
    expect(fill).toMatchObject({ composite: 'joint-fill', strokeAlign: 'outside' });
    submitted(scene.submitPrimitivePacket(packet));
    const calls = meshCalls(fixture.calls);
    const expected = alignedSteps(fill!, stroke!, 'nonzero', { suffix: '+layer-v0' });
    expect(
      jointCalls(
        calls,
        calls.indexOf('pass vector-studio/layer-pass/0'),
        expected.length,
        'bgra8unorm',
      ),
    ).toEqual(expected);
    creation.dispose();
  });

  it('replays the steps in the count pass with the count covers', async () => {
    const fixture = nativeFixture();
    const creation = createNativePrimitiveSceneCreation(
      fixture.device,
      fixture.context,
      'bgra8unorm',
      1,
      new ResourceAccounting(),
      { meshPipeline: true, countPass: true },
    );
    const { scene } = await creation.result;
    const target: PrimitiveTarget = {
      generation: 1,
      surfaceRevision: 1,
      width: 640,
      height: 360,
      devicePixelRatio: 1,
      sampleCount: scene.sampleCount,
      targetFormat: 'bgra8unorm',
    };
    scene.setTarget(target);
    const h = harness({
      nodes: [strokedNode('a', 120, { opacity: 0.5, stroke: pathStroke({ align: 'inside' }) })],
    });
    const packet = h.source.prepare(target)!;
    const [fill, stroke] = packet.mesh!.draws;
    const settled = new Promise<void>((resolve) => {
      scene.captureNextSubmissionForTesting!({
        counts: true,
        encoded: () => resolve(),
        resolve: () => undefined,
        reject: () => undefined,
      });
    });
    submitted(scene.submitPrimitivePacket(packet));
    await settled;
    const calls = meshCalls(fixture.calls);
    const expected = alignedSteps(fill!, stroke!, 'nonzero', {
      format: 'rgba16float',
      cover: 'vector-studio/e39-count-cover-',
    });
    expect(
      jointCalls(
        calls,
        calls.indexOf('pass vector-studio/e10-count-pass'),
        expected.length,
        'rgba16float',
      ),
    ).toEqual(expected);
    creation.dispose();
  });
});

describe('V71-K3b packet validation', () => {
  it('rejects the fields anywhere but on a winding joint draw', async () => {
    const fixture = nativeFixture();
    const { scene, creation, target } = await nativeScene(fixture, { meshPipeline: true });
    const h = harness({
      nodes: [
        strokedNode('a', 120, { opacity: 0.5, stroke: pathStroke({ align: 'inside' }) }),
        strokedNode('x', 140),
      ],
    });
    const packet = h.source.prepare(target)!;
    const [fill, stroke, plain, plainStroke] = packet.mesh!.draws;
    const reject = (draws: readonly unknown[]) =>
      expect(
        scene.submitPrimitivePacket({
          ...packet,
          mesh: { ...packet.mesh!, draws },
        } as unknown as PrimitivePacket),
      ).toEqual({ status: 'failed', reason: 'invalid-packet' });
    const rest = [plain, plainStroke];
    reject([{ ...fill!, strokeAlign: 'center' }, stroke, ...rest]);
    reject([{ ...fill!, jointBoth: false }, stroke, ...rest]);
    reject([{ ...fill!, strokeAlign: 'outside' }, stroke, ...rest]);
    reject([{ ...fill!, strokeAlign: undefined }, stroke, ...rest]);
    reject([fill, { ...stroke!, strokeAlign: 'inside' }, ...rest]);
    reject([fill, stroke, { ...plain!, strokeAlign: 'inside' }, plainStroke]);
    reject([fill, stroke, { ...plain!, jointBoth: true }, plainStroke]);
    expect(submitted(scene.submitPrimitivePacket(packet)).mesh).toMatchObject({
      status: 'submitted',
    });
    creation.dispose();
  });
});
