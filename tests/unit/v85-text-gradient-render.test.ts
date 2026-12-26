import { createHash } from 'node:crypto';
import type {
  SceneAffine,
  SceneColor,
  SceneGradient,
  SceneTextRun,
} from '@vector-studio/contracts';
import { describe, expect, it } from 'vitest';
import { RetainedSceneMirror } from '@vector-studio/renderer-core';
import {
  GlyphAtlasPlan,
  planTextFrame,
  repeatTextFrame,
  TEXT_GRADIENT_SLOTS,
  TEXT_INSTANCE_FLOATS,
  type TextLeaf,
} from '../../packages/renderer-core/src/text-atlas.js';
import { FakeRaster, textNode } from '../support/e28-text-harness.js';

// V-85 contract (docs/plans/viz-v85-text-gradient-contract.md), V85-A2 (the scene part) and A3:
// the validation of a run's gradient and the records and instances of the atlas plan. The pixels
// (A4) are in tests/gpu/v85-text-gradient.spec.ts.

const IDENTITY: SceneAffine = [1, 0, 0, 1, 0, 0];
const RED: SceneColor = { r: 1, g: 0, b: 0, a: 1 };
const HALF_BLUE: SceneColor = { r: 0, g: 0, b: 1, a: 0.5 };
const LINEAR: SceneGradient = {
  kind: 'linear',
  transform: [100, 0, 0, 100, 10, 0],
  stops: [
    { offset: 0.25, color: RED },
    { offset: 0.75, color: HALF_BLUE },
  ],
  spread: 'reflect',
};
const RADIAL: SceneGradient = { ...LINEAR, kind: 'radial', spread: 'repeat' };

const target = { generation: 1, width: 640, height: 360, devicePixelRatio: 1 };
const camera = { position: { x: 0, y: 0 }, zoom: 1 };

/** A leaf of one run per entry of `runs`, each one `a` at x 10, 40, … and baseline 20. */
function leaf(
  runs: readonly Partial<SceneTextRun>[],
  { id = 't', world = IDENTITY, opacity = 1 } = {},
): TextLeaf {
  const base = textNode(id, [['a', 10]], { size: 20, color: RED });
  if (base.kind !== 'text') throw new Error('text');
  const node = {
    ...base,
    opacity,
    runs: runs.map((run, index) => ({
      ...base.runs[0]!,
      clusters: [{ text: 'a', x: 10 + 30 * index, y: 20, advance: 10 }],
      ...run,
    })),
  };
  return { id, node, world };
}

function plan(leaves: readonly TextLeaf[], atlas = new GlyphAtlasPlan(new FakeRaster())) {
  const frame = planTextFrame(atlas, leaves, true, camera, target);
  const slot = (index: number) => [
    ...frame.instances.subarray(index * TEXT_INSTANCE_FLOATS, (index + 1) * TEXT_INSTANCE_FLOATS),
  ];
  /** The instances the draws cover, in draw order. */
  const drawn = frame.draws.flatMap((list) =>
    list.flatMap(({ first, count }) => Array.from({ length: count }, (_, i) => slot(first + i))),
  );
  return { frame, slots: frame.instances.length / TEXT_INSTANCE_FLOATS, slot, drawn };
}

/** The record at slot `at` as its parts. */
function record(slot: (index: number) => number[], at: number) {
  const lanes = Array.from({ length: TEXT_GRADIENT_SLOTS }, (_, i) => slot(at + i)).flat();
  return {
    header: lanes.slice(0, 4),
    map: lanes.slice(4, 10),
    offsets: lanes.slice(12, 28),
    colors: lanes.slice(28, 92),
    rest: [...lanes.slice(10, 12), ...lanes.slice(92)],
  };
}
const padded = (values: readonly number[], length: number) => [
  ...values,
  ...new Array<number>(length - values.length).fill(0),
];

const bar = { x: 10, width: 20 };

describe('V85-A3 the atlas plan', () => {
  it('keeps the instances of solid text as they were (pinned on the base commit)', () => {
    const { frame, slots, drawn } = plan([
      leaf([{}, { color: HALF_BLUE, underline: bar }, { weight: 700, strikethrough: bar }], {
        opacity: 0.5,
      }),
      leaf([{ underline: bar }, { size: 400 }], { id: 'r', world: [0.6, 0.8, -0.8, 0.6, 200, 50] }),
      leaf([{}], { id: 'far', world: [1, 0, 0, 1, 5000, 0] }),
    ]);
    expect(drawn).toHaveLength(slots);
    const hash = createHash('sha256')
      .update(new Uint8Array(frame.instances.buffer))
      .update(JSON.stringify(frame.draws))
      .digest('hex');
    expect(hash).toBe('23f0ea5a2349b83274f4b33c99f50302d9ff4d73a835bba2be3faaff0ee9a087');
  });

  it('puts one record per distinct gradient of a leaf before the instances', () => {
    const { frame, slots, slot, drawn } = plan([
      leaf([
        { color: LINEAR, underline: bar },
        { color: { ...LINEAR } },
        { color: RADIAL },
        { color: RED },
      ]),
      leaf([{ color: LINEAR }], { id: 'second', opacity: 0.25 }),
    ]);
    // Three records: two of the first leaf, and the second leaf's own.
    expect(slots).toBe(3 * TEXT_GRADIENT_SLOTS + 6);
    const linear = record(slot, 0);
    expect(linear.header).toEqual([0, 1, 2, 0]);
    // Pixel (10, 0) is the gradient's origin and (110, 0) its end.
    [0.01, 0, 0, 0.01, -0.1, 0].forEach((lane, i) => expect(linear.map[i]).toBeCloseTo(lane, 7));
    expect(linear.offsets).toEqual(padded([0.25, 0.75], 16));
    expect(linear.colors).toEqual(padded([1, 0, 0, 1, 0, 0, 0.5, 0.5], 64));
    expect(linear.rest.every((lane) => lane === 0)).toBe(true);
    expect(record(slot, 6).header).toEqual([1, 2, 2, 0]);
    expect(record(slot, 12)).toEqual(linear);
    // The bar, three gradient glyphs, a solid one and the second leaf's: mode, then colour lanes.
    expect(drawn.map((lanes) => lanes.slice(11))).toEqual([
      [6, 0, 1, 0, 0],
      [4, 0, 1, 0, 0],
      [4, 0, 1, 0, 0],
      [4, 6, 1, 0, 0],
      [0, 1, 0, 0, 1],
      [4, 12, 0.25, 0, 0],
    ]);
    expect(frame.draws).toEqual([
      [{ first: 18, count: 5, page: 0 }],
      [{ first: 23, count: 1, page: 0 }],
    ]);
  });

  it('V133-K2: writes the kind codes of a paint record', () => {
    const kinds = ['linear', 'radial', 'angular', 'diamond'] as const;
    const { slot } = plan([leaf(kinds.map((kind) => ({ color: { ...LINEAR, kind } })))]);
    expect(kinds.map((_, at) => record(slot, at * TEXT_GRADIENT_SLOTS).header[0])).toEqual([
      0, 1, 3, 4,
    ]);
  });

  it('places gradient glyphs and bars as solid ones, snapped and general', () => {
    for (const world of [IDENTITY, [0.6, 0.8, -0.8, 0.6, 200, 50]] as SceneAffine[]) {
      const runs = [{ underline: bar }, { strikethrough: bar, size: 30 }];
      const solid = plan([leaf(runs, { world })]).drawn;
      const drawn = plan([
        leaf(
          runs.map((run) => ({ ...run, color: RADIAL })),
          { world },
        ),
      ]).drawn;
      expect(drawn.map((lanes) => lanes.slice(0, 11))).toEqual(
        solid.map((lanes) => lanes.slice(0, 11)),
      );
      expect(drawn.map((lanes) => lanes[11]! - 4)).toEqual(solid.map((lanes) => lanes[11]));
    }
  });

  it('maps pixels through the world, the camera and the pixel ratio', () => {
    const atlas = new GlyphAtlasPlan(new FakeRaster());
    const { node, world } = leaf([{ color: LINEAR }], { world: [0, 1, -1, 0, 50, 5] });
    const frame = planTextFrame(
      atlas,
      [{ id: 't', node, world }],
      true,
      { position: { x: 3, y: 4 }, zoom: 2 },
      { ...target, devicePixelRatio: 1.5 },
    );
    const [a, b, c, d, e, f] = frame.instances.subarray(4, 10);
    // The node point (60, 25), at gradient (0.5, 0.25), is the page point (25, 65).
    const x = (25 - 3) * 3;
    const y = (65 - 4) * 3;
    expect(a! * x + c! * y + e!).toBeCloseTo(0.5, 5);
    expect(b! * x + d! * y + f!).toBeCloseTo(0.25, 5);
  });

  it('writes no record for a run that draws nothing', () => {
    const empty = [{ text: ' ', x: 10, y: 20, advance: 5 }];
    for (const one of [
      leaf([{ color: LINEAR, clusters: empty }]),
      leaf([{ color: LINEAR }], { world: [1, 0, 0, 1, 5000, 0] }),
      leaf([{ color: LINEAR, size: 0.1 }]),
    ]) {
      expect(plan([one]).slots).toBe(0);
    }
    // Beside a solid run its instances are the solid run's alone.
    const { slots, drawn } = plan([leaf([{ color: LINEAR, clusters: empty }, {}])]);
    expect(slots).toBe(1);
    expect(drawn[0]!.slice(11)).toEqual([0, 1, 0, 0, 1]);
  });

  it('draws nothing for a gradient out of binary32 range (E23-K8)', () => {
    const tiny: SceneGradient = { ...LINEAR, transform: [1e-45, 0, 0, 1e-45, 0, 0] };
    const { slots, drawn } = plan([leaf([{ color: tiny, underline: bar }, {}])]);
    expect(slots).toBe(1);
    expect(drawn[0]![11]).toBe(0);
  });

  it('points every gradient instance at a record over many leaves', () => {
    const leaves = Array.from({ length: 40 }, (_, i) => {
      const color = { ...LINEAR, transform: [100 + (i % 7), 0, 0, 100, 0, 0] as SceneAffine };
      return leaf([{ color }, {}, { color: RADIAL, underline: bar }], { id: `t${i}` });
    });
    const { slot, drawn } = plan(leaves);
    const gradients = drawn.filter((lanes) => lanes[11]! >= 4);
    expect(gradients).toHaveLength(120);
    expect(new Set(gradients.map((lanes) => lanes[12])).size).toBe(80);
    for (const lanes of gradients) {
      expect(lanes[12]! % TEXT_GRADIENT_SLOTS).toBe(0);
      expect(record(slot, lanes[12]!).header[2]).toBe(2);
    }
  });

  it('repeats a frame with its records', () => {
    const atlas = new GlyphAtlasPlan(new FakeRaster());
    const { frame } = plan([leaf([{ color: LINEAR }])], atlas);
    atlas.acknowledge(frame.atlas, { pages: [Symbol('page')], clears: 0, uploads: 1 });
    const again = repeatTextFrame(atlas, frame, null)!;
    expect(again.instances).toEqual(frame.instances);
    expect(again.instances).not.toBe(frame.instances);
    expect(again.draws).toEqual(frame.draws);
  });
});

describe('V85-A2 the scene', () => {
  const snapshot = (color: unknown) => ({
    identity: { documentId: 'd', pageId: 'p' },
    revision: 1,
    nodes: [leaf([{ color: color as SceneColor }]).node],
    rootOrder: ['t'],
  });
  const mirror = (paints: 'solid' | 'gradient') =>
    new RetainedSceneMirror(undefined, {
      pathNodes: 'unsupported',
      textNodes: 'supported',
      paints,
    });
  const status = (color: unknown, paints: 'solid' | 'gradient' = 'gradient') => {
    const result = mirror(paints).replaceSnapshot(snapshot(color));
    return result.status === 'invalid-scene' ? result.reason : result.status;
  };

  it('takes a colour or a gradient and refuses the rest', () => {
    expect(status(RED)).toBe('applied');
    expect(status(LINEAR)).toBe('applied');
    expect(status(RADIAL)).toBe('applied');
    const image = {
      kind: 'image',
      image: 'k',
      transform: IDENTITY,
      wrapX: 'decal',
      wrapY: 'decal',
    };
    for (const bad of [
      image,
      { ...LINEAR, stops: [] },
      { ...LINEAR, transform: [1, 0, 1, 0, 0, 0] },
      { ...LINEAR, extra: 1 },
      { ...LINEAR, spread: 'none' },
    ]) {
      expect(status(bad), JSON.stringify(bad)).toBe('invalid-value');
    }
  });

  it('gates gradients as a shape does', () => {
    expect(status(RED, 'solid')).toBe('applied');
    expect(status(LINEAR, 'solid')).toBe('unsupported-feature');
    const stops = Array.from({ length: 17 }, (_, i) => ({ offset: i / 16, color: RED }));
    expect(status({ ...LINEAR, stops })).toBe('unsupported-feature');
  });

  it('compares gradients by value', () => {
    const held = mirror('gradient');
    expect(held.replaceSnapshot(snapshot(LINEAR)).status).toBe('applied');
    expect(held.replaceSnapshot(snapshot(structuredClone(LINEAR))).status).toBe('replayed');
    const moved = held.replaceSnapshot(snapshot({ ...LINEAR, spread: 'pad' }));
    expect(moved).toMatchObject({ status: 'invalid-scene', reason: 'revision-conflict' });
  });
});
