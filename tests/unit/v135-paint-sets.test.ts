import type { RenderNodeSnapshot, RenderChangeSet, ScenePaint } from '@vector-studio/contracts';
import { DIAGNOSTIC_CODES } from '@vector-studio/contracts';
import { describe, expect, it, vi } from 'vitest';

import { derivationCountsForTesting } from '../../packages/renderer-core/src/primitive-scene-source.js';
import { PipelineCache } from '../../packages/renderer-webgpu/src/pipeline-cache.js';
import { createStrokeHarness, pathStroke, strokedNode } from '../support/st-u6-stroke-harness.js';
import {
  GROUPS,
  PLAIN,
  SCENES,
  blur,
  box,
  child,
  clipRect,
  container,
  settle,
  start,
  type Batch,
} from '../support/v64-staged-harness.js';
import { createCountingPort, identity, pathNode, target } from '../support/v3a-path-harness.js';

// V-135 contract (docs/plans/viz-v135-paint-pipelines-on-demand-contract.md): the paint variants
// of the layer and effect groups are created when a packet first needs them. The packet is held
// meanwhile, and a failure leaves out the painted draws of the layers its set serves.

type Harness = ReturnType<typeof start>;
type Extra = Record<string, unknown>;

const LAYER = '+layer-v0';
const SHIFTED = `${LAYER}+shift-v0`;
const SET = 20;
const setOf = (label: string) =>
  !label.includes('+paint-') || !label.includes(LAYER)
    ? null
    : label.endsWith(SHIFTED)
      ? 'effect-paint'
      : 'layer-paint';
/** The set each pipeline of a batch belongs to, once per set, and how many it has. */
const sets = (batch: Batch) => {
  const counts: Record<string, number> = {};
  for (const { label } of batch) {
    const set = setOf(label) ?? 'other';
    counts[set] = (counts[set] ?? 0) + 1;
  }
  return counts;
};
const resolveAll = async (batch: Batch) => {
  for (const { resolve } of batch) resolve();
  await settle();
};
const rejectOne = async (batch: Batch, at = 1) => {
  batch[at]!.reject();
  await resolveAll(batch);
};
const pipelines = (h: Harness) => h.backend.getStatistics().pipelinesCreated;
const livePipelines = (h: Harness) =>
  h.backend.getStatistics().resources.byCategory['render-pipeline'].live;

const RAMP: ScenePaint = {
  kind: 'linear',
  transform: [10, 0, 0, 10, 0, 0],
  stops: [
    { offset: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
    { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
  ],
  spread: 'pad',
};
const IMAGE: ScenePaint = {
  kind: 'image',
  image: 'k1',
  transform: [10, 0, 0, 10, 0, 0],
  wrapX: 'extend',
  wrapY: 'extend',
};

type Painted = (id: string, parentId: string | null) => RenderNodeSnapshot;
/** Moves a path to where `clipRect` cuts it. */
const transform = [1, 0, 0, 1, 0, 15] as const;
/** A stroke takes no image (V-32). */
const PAINTED: Readonly<Record<string, Painted>> = {
  'analytic gradient fill': (id, parentId) =>
    box(id, 2, { parentId, style: { fill: RAMP, stroke: null } }),
  'analytic gradient stroke': (id, parentId) =>
    box(id, 2, { parentId, style: { fill: null, stroke: { color: RAMP, width: 2 } } }),
  'analytic image fill': (id, parentId) =>
    box(id, 2, { parentId, style: { fill: IMAGE, stroke: null } }),
  'mesh gradient fill': (id, parentId) => pathNode(id, 2, { transform, parentId, fill: RAMP }),
  'mesh image fill': (id, parentId) => pathNode(id, 2, { transform, parentId, fill: IMAGE }),
  'mesh gradient stroke alone': (id, parentId) =>
    strokedNode(id, 2, { transform, parentId, fill: null, stroke: pathStroke({ color: RAMP }) }),
  'joint draw with a gradient stroke': (id, parentId) =>
    strokedNode(id, 2, { transform, parentId, opacity: 0.5, stroke: pathStroke({ color: RAMP }) }),
};
const ramp = PAINTED['analytic gradient fill']!;

/** `content` beside a solid sibling in a container that is drawn as a layer. */
const layered = (id: string, extra: Extra, content: Painted, clipped = false) => [
  container(id, [`${id}-solid`, clipped ? `${id}-frame` : `${id}-painted`], extra),
  child(`${id}-solid`, id),
  ...(clipped ? [{ ...container(`${id}-frame`, [`${id}-painted`], clipRect), parentId: id }] : []),
  content(`${id}-painted`, clipped ? `${id}-frame` : id),
];
const faded = { opacity: 0.5 };
const soft = { effects: [blur('layerBlur')] };

/** The layers a painted draw can lie in, and the set its pass draws through. */
const LAYERS: Readonly<
  Record<string, readonly [string, (content: Painted, clipped: boolean) => RenderNodeSnapshot[]]>
> = {
  'a layer': ['layer-paint', (content, clipped) => layered('faded', faded, content, clipped)],
  'a layer with an effect': [
    'effect-paint',
    (content, clipped) => layered('soft', soft, content, clipped),
  ],
  'a layer inside an effect root': [
    'effect-paint',
    (content, clipped) => {
      const [inner, ...rest] = layered('faded', faded, content, clipped);
      return [
        container('soft', ['soft-solid', 'faded'], soft),
        child('soft-solid', 'soft'),
        { ...inner!, parentId: 'soft' },
        ...rest,
      ];
    },
  ],
  'a layer with a blend mode': [
    'layer-paint',
    (content, clipped) => layered('blended', { blendMode: 'multiply' }, content, clipped),
  ],
  'a layer with a background blur': [
    'effect-paint',
    (content, clipped) => layered('glass', { effects: [blur('backgroundBlur')] }, content, clipped),
  ],
};
const plainFirst = (nodes: readonly RenderNodeSnapshot[]) => [box('plain', 20), ...nodes];
const LAYER_RAMP = plainFirst(LAYERS['a layer']![1](ramp, false));
const EFFECT_RAMP = plainFirst(LAYERS['a layer with an effect']![1](ramp, false));
const BOTH_RAMPS = [...LAYER_RAMP, ...LAYERS['a layer with an effect']![1](ramp, false)];

/** A staged renderer with every group settled that is created without a request. */
const settled = async () => {
  const h = start({ images: true });
  await h.base();
  for (let index = 0; index < GROUPS.length; index += 1) await h.release();
  return h;
};
/** A renderer whose pipelines all came with it. */
const unstaged = async () => {
  const h = start({ images: true, test: true });
  for (let index = 0; index < 9; index += 1) await h.release();
  expect(h.isReady()).toBe(true);
  return h;
};

describe('V-135 what a staged creation requests (A01)', () => {
  it('leaves out the paint variants of layers, and counts a set when it settles', async () => {
    const h = start({ images: true });
    await h.base();
    const batches: Batch[] = [];
    for (let batch = await h.take(); batch.length > 0; batch = await h.take()) {
      batches.push(batch);
      await resolveAll(batch);
    }
    expect(batches.map((batch) => batch.length)).toEqual([15, 20, 20, 4, 37, 5]);
    expect(batches.flat().filter(({ label }) => setOf(label) !== null)).toEqual([]);
    const { pipelinesCreated, shaderModulesCreated } = h.backend.getStatistics();
    expect([pipelinesCreated, shaderModulesCreated]).toEqual([116, 34]);
    expect(livePipelines(h)).toBe(116);

    h.show(BOTH_RAMPS);
    expect(h.frame().submitted).toBe(0);
    expect(pipelines(h)).toBe(116);
    await resolveAll(await h.take());
    const after = h.backend.getStatistics();
    expect([after.pipelinesCreated, after.shaderModulesCreated]).toEqual([156, 42]);
    expect(livePipelines(h)).toBe(156);
  });
});

describe('V-135 sets on demand (A02)', () => {
  const cases = Object.entries(LAYERS).flatMap(([layer, [set, nodes]]) =>
    Object.entries(PAINTED).flatMap(([draw, content]) =>
      [false, true].map(
        (clipped) =>
          [
            `${draw}${clipped ? ', clipped,' : ''} in ${layer}`,
            set,
            plainFirst(nodes(content, clipped)),
          ] as const,
      ),
    ),
  );

  it.each(cases)('%s waits for its set and is drawn as without staging', async (_, set, nodes) => {
    const reference = await unstaged();
    reference.show(PLAIN);
    reference.frame();
    reference.show(nodes);
    const expected = reference.frame();
    expect(expected.submitted).toBe(1);

    const h = await settled();
    h.show(PLAIN);
    expect(h.frame().submitted).toBe(1);
    h.show(nodes);
    const held = h.frame();
    expect(held.submitted).toBe(0);
    // The set's modules and layouts, and no upload or pass.
    expect(held.calls.filter((call) => !call.startsWith('["device.create'))).toEqual([]);
    expect(h.clock.asked).toBe(false);
    const batch = await h.take();
    expect(sets(batch)).toEqual({ [set]: SET });
    await resolveAll(batch);
    expect(h.clock.asked).toBe(true);
    const drawn = h.frame();
    expect(drawn.submitted).toBe(1);
    expect(drawn.calls).toEqual(expected.calls);
    expect(drawn.calls.some((call) => setOf(call.split(' ')[1] ?? '') === set)).toBe(true);
    h.show(nodes);
    expect(h.frame().submitted).toBe(1);
    expect(await h.take()).toEqual([]);
    expect(h.codes()).toEqual([]);
  });

  it('draws other frames meanwhile, and asks no second time', async () => {
    const h = await settled();
    h.show(LAYER_RAMP);
    expect(h.frame().submitted).toBe(0);
    const batch = await h.take();
    h.show(PLAIN);
    expect(h.frame().submitted).toBe(1);
    h.show(LAYER_RAMP);
    expect(h.frame().submitted).toBe(0);
    expect(await h.take()).toEqual([]);
    await resolveAll(batch);
    expect(h.frame().submitted).toBe(1);
  });

  it('asks for nothing for other content', async () => {
    const h = await settled();
    for (const nodes of [
      ...Object.values(SCENES),
      ...Object.values(PAINTED).map((content) => [content('alone', null)]),
      // A gradient beside a layer without one.
      [...SCENES.paint, ...SCENES.layer.slice(1)],
    ]) {
      h.show(nodes);
      expect(h.frame().submitted).toBe(1);
      expect(await h.take()).toEqual([]);
    }
    expect(pipelines(h)).toBe(116);
  });

  it('leaves a malformed packet to the packet check', async () => {
    const h = await settled();
    h.show(LAYER_RAMP);
    const prepare = h.service.prepare.bind(h.service);
    for (const spoil of [
      { draws: null },
      { draws: [null] },
      { meshDraws: null },
      { meshDraws: [null] },
    ]) {
      h.service.prepare = (target) => {
        const packet = prepare(target)!;
        const layers = packet.layers!.layers.map((layer) => ({ ...layer, draws: [], ...spoil }));
        return { ...packet, layers: { ...packet.layers!, layers } } as unknown as typeof packet;
      };
      h.backend.invalidate({ reason: 'scene' });
      expect(h.frame().submitted, JSON.stringify(spoil)).toBe(0);
      expect(await h.take()).toEqual([]);
    }
    expect(h.codes().length).toBeGreaterThan(0);
  });

  it('asks for both sets at once, or for one while the other is pending', async () => {
    const both = await settled();
    both.show(BOTH_RAMPS);
    expect(both.frame().submitted).toBe(0);
    const batch = await both.take();
    expect(sets(batch)).toEqual({ 'layer-paint': SET, 'effect-paint': SET });
    await resolveAll(batch);
    const drawn = both.frame();
    expect(drawn.submitted).toBe(1);

    const h = await settled();
    h.show(LAYER_RAMP);
    h.frame();
    const first = await h.take();
    expect(sets(first)).toEqual({ 'layer-paint': SET });
    h.show(BOTH_RAMPS);
    expect(h.frame().submitted).toBe(0);
    const second = await h.take();
    expect(sets(second)).toEqual({ 'effect-paint': SET });
    await resolveAll(second);
    // The first set still holds the frame.
    expect(h.frame().submitted).toBe(0);
    await resolveAll(first);
    expect(h.frame().submitted).toBe(1);
    expect(pipelines(h)).toBe(156);
  });

  const aligned = (parentId: string) =>
    ({
      ...strokedNode('cut', 2, { stroke: pathStroke({ align: 'inside' }) }),
      parentId,
    }) as RenderNodeSnapshot;
  const withTrims = () => {
    const [root, ...rest] = layered('soft', soft, ramp);
    return [
      box('plain', 20),
      { ...root!, children: ['soft-solid', 'soft-painted', 'cut'] } as RenderNodeSnapshot,
      ...rest,
      aligned('soft'),
    ];
  };

  it('asks for the trims of the same packet beside it: one hold', async () => {
    const h = await settled();
    h.show(withTrims());
    expect(h.frame().submitted).toBe(0);
    const batch = await h.take();
    expect(sets(batch)).toEqual({ 'effect-paint': SET, other: 8 });
    expect(batch.filter(({ label }) => label.includes('-trim-'))).toHaveLength(8);
    await resolveAll(batch);
    expect(h.frame().submitted).toBe(1);
    expect(await h.take()).toEqual([]);
  });

  it('is asked for while trims are pending', async () => {
    const h = await settled();
    h.show([{ ...aligned('x'), parentId: null }]);
    h.frame();
    const trims = await h.take();
    expect(trims).toHaveLength(4);
    h.show(LAYER_RAMP);
    expect(h.frame().submitted).toBe(0);
    const batch = await h.take();
    expect(sets(batch)).toEqual({ 'layer-paint': SET });
    await resolveAll(batch);
    // The trims are not this packet's.
    expect(h.frame().submitted).toBe(1);
  });

  it('is asked for as soon as its own groups have settled, beside a later one', async () => {
    const h = start({ images: true });
    await h.base();
    h.show(plainFirst(LAYERS['a layer with a blend mode']![1](ramp, false)));
    for (const group of ['clip', 'paint', 'layer']) {
      expect(h.frame().submitted, group).toBe(0);
      const batch = await h.take();
      expect(sets(batch)).not.toHaveProperty('layer-paint');
      await resolveAll(batch);
    }
    expect(h.frame().submitted).toBe(0);
    const beside = await h.take();
    // The text group's 4 beside it.
    expect(sets(beside)).toEqual({ other: 4, 'layer-paint': SET });
    await resolveAll(beside);
    for (const group of ['effect', 'blend']) {
      expect(h.frame().submitted, group).toBe(0);
      await h.release();
    }
    expect(h.frame().submitted).toBe(1);
    expect(h.codes()).toEqual([]);
  });
});

describe('V-135 a set that fails (A03)', () => {
  const layersOf = (calls: readonly string[]) => calls.filter((call) => setOf(call) !== null);

  it.each([
    ['layer-paint', LAYER_RAMP],
    ['effect-paint', EFFECT_RAMP],
  ] as const)('%s: its painted draws are left out, with one diagnostic', async (set, nodes) => {
    const h = await settled();
    const before = h.backend.getStatistics();
    const live = before.resources.byCategory;
    h.show(nodes);
    expect(h.frame().submitted).toBe(0);
    await rejectOne(await h.take());
    expect(h.codes()).toEqual([DIAGNOSTIC_CODES.PAINT_UNAVAILABLE]);
    expect(h.diagnostics[0]!.message).toContain('in layers');
    expect(h.diagnostics[0]).not.toHaveProperty('context');
    expect(h.clock.asked).toBe(true);
    const drawn = h.frame();
    expect(drawn.submitted).toBe(1);
    expect(layersOf(drawn.calls)).toEqual([]);
    // The solid sibling, the layer and its effect are drawn.
    const names = drawn.calls.filter((call) => call.includes('setPipeline')).join('\n');
    expect(names).toContain('composite');
    if (set === 'effect-paint') expect(names).toContain('effect-');
    expect(await h.take()).toEqual([]);
    const after = h.backend.getStatistics();
    expect(after.pipelinesCreated).toBe(before.pipelinesCreated);
    expect(after.shaderModulesCreated).toBe(before.shaderModulesCreated);
    for (const category of ['render-pipeline', 'shader-module', 'pipeline-layout'] as const) {
      expect(after.resources.byCategory[category].live, category).toBe(live[category].live);
    }
    // The other set is not touched by it.
    h.show(BOTH_RAMPS);
    expect(h.frame().submitted).toBe(0);
    const other = await h.take();
    expect(Object.keys(sets(other))).toEqual([
      set === 'layer-paint' ? 'effect-paint' : 'layer-paint',
    ]);
    await resolveAll(other);
    expect(h.frame().submitted).toBe(1);
    expect(h.codes()).toHaveLength(1);
  });

  it('both: still one diagnostic', async () => {
    const h = await settled();
    h.show(BOTH_RAMPS);
    h.frame();
    const batch = await h.take();
    for (const { reject } of batch) reject();
    await settle();
    expect(h.codes()).toEqual([DIAGNOSTIC_CODES.PAINT_UNAVAILABLE]);
    const drawn = h.frame();
    expect(drawn.submitted).toBe(1);
    expect(layersOf(drawn.calls)).toEqual([]);
    expect(await h.take()).toEqual([]);
    expect(livePipelines(h)).toBe(116);
  });

  it('keeps no pipeline in the cache, and is reported again after a recovery', async () => {
    const caches = vi.spyOn(PipelineCache.prototype, 'getOrCreate');
    const h = await settled();
    const cache = caches.mock.contexts[0] as PipelineCache<unknown>;
    const entries = () => {
      const { readyEntries, pendingEntries } = cache.snapshot();
      return readyEntries + pendingEntries;
    };
    const before = entries();
    h.show(LAYER_RAMP);
    h.frame();
    const batch = await h.take();
    expect(entries()).toBe(before + SET);
    await rejectOne(batch);
    expect(entries()).toBe(before);
    caches.mockRestore();

    h.installed.loseDevice();
    await settle();
    const failures = () =>
      h.codes().filter((code) => code === DIAGNOSTIC_CODES.PAINT_UNAVAILABLE).length;
    expect(failures()).toBe(1);
    for (let turn = 0; turn < 12 && failures() < 2; turn += 1) {
      h.frame();
      const next = await h.take();
      if ('layer-paint' in sets(next)) {
        await rejectOne(
          next,
          next.findIndex(({ label }) => setOf(label) !== null),
        );
      } else await resolveAll(next);
    }
    expect(h.backend.generation).toBe(2);
    expect(failures()).toBe(2);
  });

  /** Settles the groups in order and fails `failed`. */
  const withoutGroup = async (h: Harness, failed: string, nodes: readonly RenderNodeSnapshot[]) => {
    await h.base();
    h.show(nodes);
    const asked: Record<string, number>[] = [];
    for (let turn = 0; turn < 8; turn += 1) {
      h.frame();
      const batch = await h.take();
      if (batch.length === 0) break;
      asked.push(sets(batch));
      if (batch.some(({ label }) => label.includes(failed))) await rejectOne(batch, 0);
      else await resolveAll(batch);
    }
    return asked.filter((counts) => Object.keys(counts).some((name) => name !== 'other'));
  };

  it('effect-paint waits for the effect group, and is layer-paint when that failed', async () => {
    const ok = start({ images: true });
    expect(await withoutGroup(ok, 'none', EFFECT_RAMP)).toEqual([
      // Beside the blend group's 5.
      { other: 5, 'effect-paint': SET },
    ]);
    ok.show(EFFECT_RAMP);
    expect(ok.frame().submitted).toBe(1);

    const h = start({ images: true });
    const [asked, ...more] = await withoutGroup(h, 'effect-blur', EFFECT_RAMP);
    expect(asked).toMatchObject({ 'layer-paint': SET });
    expect(more).toEqual([]);
    h.show(EFFECT_RAMP);
    const drawn = h.frame();
    expect(drawn.submitted).toBe(1);
    expect(layersOf(drawn.calls).length).toBeGreaterThan(0);
  });

  it.each(['+paint-v2', 'layer-composite'])(
    'nothing is asked for without the %s pipelines',
    async (failed) => {
      const h = start({ images: true });
      expect(await withoutGroup(h, failed, BOTH_RAMPS)).toEqual([]);
      h.show(BOTH_RAMPS);
      expect(h.frame().submitted).toBe(1);
    },
  );
});

describe('V-135 disposal, device loss and test hooks (A04)', () => {
  it('a disposal while a set is pending keeps nothing', async () => {
    for (const [microtasks, fails] of [
      ...[0, 2, 4, 6, 8, 12].map((turns) => [turns, false] as const),
      [0, true] as const,
    ]) {
      const h = await settled();
      h.show(BOTH_RAMPS);
      h.frame();
      const batch = await h.take();
      expect(batch).toHaveLength(2 * SET);
      if (fails) {
        h.backend.dispose();
        batch[1]!.reject();
      }
      for (const { resolve } of batch) resolve();
      for (let turn = 0; turn < microtasks; turn += 1) await Promise.resolve();
      if (!fails) h.backend.dispose();
      await settle();
      expect(h.live()).toBe(0);
      expect(h.codes()).toEqual([DIAGNOSTIC_CODES.DISPOSAL_COMPLETED]);
    }
  });

  it('a recovered device asks for its set again', async () => {
    const h = await settled();
    h.show(LAYER_RAMP);
    h.frame();
    const stale = await h.take();
    h.installed.loseDevice();
    await settle();
    await rejectOne(stale);
    let last: Batch = [];
    for (let turn = 0; turn < 12 && h.frame().submitted === 0; turn += 1) {
      const batch = await h.take();
      if (Object.keys(sets(batch)).includes('layer-paint')) last = batch;
      await resolveAll(batch);
    }
    expect(h.backend.generation).toBe(2);
    expect(sets(last)).toMatchObject({ 'layer-paint': SET });
    expect(h.codes()).not.toContain(DIAGNOSTIC_CODES.PAINT_UNAVAILABLE);
  });

  it('an unexpected creation error leaves a pending set to its request', async () => {
    let reads = 0;
    const h = start({
      images: true,
      sceneOptions: (options) =>
        Object.defineProperty({ ...options }, 'effectPipeline', {
          // Read for the list of pending groups, then where the effect group starts.
          get: () => {
            reads += 1;
            if (reads === 2) throw new Error('injected');
            return true;
          },
        }),
    });
    await h.base();
    for (let index = 0; index < 3; index += 1) await h.release();
    h.show(LAYER_RAMP);
    expect(h.frame().submitted).toBe(0);
    const batch = await h.take();
    const set = batch.filter(({ label }) => setOf(label) !== null);
    expect(set).toHaveLength(SET);
    await resolveAll(batch.filter(({ label }) => setOf(label) === null));
    expect(reads).toBe(2);
    expect(await h.take()).toEqual([]);
    expect(h.frame().submitted).toBe(0);
    await resolveAll(set);
    expect(h.frame().submitted).toBe(1);
    expect(pipelines(h)).toBe(15 + 15 + 20 + 20 + 4 + SET);
    // The effect and blend groups are settled without pipelines, so nothing waits for them.
    h.show(EFFECT_RAMP);
    expect(h.frame().submitted).toBe(1);
  });

  it('without staging every pipeline is there at once', async () => {
    const h = await unstaged();
    expect(pipelines(h)).toBe(164);
    expect(h.backend.getStatistics().shaderModulesCreated).toBe(42);
    h.show(BOTH_RAMPS);
    expect(h.frame().submitted).toBe(1);
    expect(await h.take()).toEqual([]);
  });
});

describe('V-135 what the scene source says of the page (A09)', () => {
  /** The packets' part after each of `scenes`, on one renderer whose groups have settled. */
  const parts = async (...scenes: (readonly RenderNodeSnapshot[])[]) => {
    const h = await unstaged();
    return scenes.map((nodes) => {
      h.show(nodes);
      expect(h.frame().submitted).toBe(1);
      return h.packets.at(-1)!.paintedLayers;
    });
  };

  it('names painted content in each kind of layer, in and out of view', async () => {
    const h = await unstaged();
    for (const [layer, [set, nodes]] of Object.entries(LAYERS)) {
      for (const [content, node] of Object.entries(PAINTED)) {
        for (const x of [0, 5_000]) {
          h.service.setCamera({ position: { x, y: 0 }, zoom: 1 });
          h.show(plainFirst(nodes(node, false)));
          expect(h.frame().submitted).toBe(1);
          expect(h.packets.at(-1)!.paintedLayers, `${content} in ${layer} at ${x}`).toEqual({
            layer: set === 'layer-paint',
            effect: set === 'effect-paint',
          });
        }
      }
    }
    h.show(BOTH_RAMPS);
    h.frame();
    expect(h.packets.at(-1)!.paintedLayers).toEqual({ layer: true, effect: true });
  });

  it('names a leaf that is a layer itself', async () => {
    const leaf = (extra: Extra) => [{ ...ramp('leaf', null), ...extra } as RenderNodeSnapshot];
    expect(await parts(leaf(soft), leaf({ blendMode: 'multiply' }), leaf(faded))).toEqual([
      { layer: false, effect: true },
      { layer: true, effect: false },
      undefined,
    ]);
  });

  it('is absent without painted content in a layer', async () => {
    const hidden = LAYER_RAMP.map((node) =>
      node.id === 'faded-painted' ? { ...node, visible: false } : node,
    );
    const mask = (source: Painted) => [
      container('faded', ['group'], faded),
      {
        ...container('group', ['source', 'shown'], { clip: { kind: 'mask' } }),
        parentId: 'faded',
      },
      source('source', 'group'),
      child('shown', 'group'),
    ];
    const none = await parts(PLAIN, SCENES.paint, SCENES.layer, SCENES.effect, hidden);
    none.push(
      ...(await parts(mask(ramp))),
      // A path source is not hidden, as a rectangle is.
      ...(await parts(mask(PAINTED['mesh gradient fill']!))),
    );
    expect(none).toEqual(none.map(() => undefined));
  });

  it('follows changes: a patch looks at the written leaves, a deletion derives anew', () => {
    const many = Array.from({ length: 1_000 }, (_, index) => child(`n${index}`, 'faded'));
    const path = (fill?: ScenePaint) =>
      pathNode('path', 2, { parentId: 'faded', ...(fill === undefined ? {} : { fill }) });
    const children = [...many.map(({ id }) => id), 'path'];
    const root = container('faded', children, faded);
    const { mirror, source } = createStrokeHarness({
      nodes: [root, ...many, path()],
      fillPort: createCountingPort(),
      paints: 'gradient',
      groupOpacity: 'supported',
    });
    const part = () => source.prepare(target)!.paintedLayers;
    let revision = 1;
    const change = (fields: Partial<RenderChangeSet>) => {
      const result = mirror.applyChanges({
        identity,
        baseRevision: revision,
        revision: revision + 1,
        inserted: [],
        updated: [],
        removed: [],
        orders: [],
        ...fields,
      });
      expect(result.status).toBe('applied');
      revision += 1;
    };
    expect(part()).toBeUndefined();
    const before = derivationCountsForTesting(source);
    change({ updated: [ramp('n500', 'faded')] });
    expect(part()).toEqual({ layer: true, effect: false });
    const after = derivationCountsForTesting(source);
    expect([after.full - before.full, after.leaves - before.leaves]).toEqual([0, 1]);
    change({ updated: [child('n500', 'faded')] });
    expect(part()).toBeUndefined();
    change({ updated: [path(RAMP)] });
    expect(part()).toEqual({ layer: true, effect: false });
    change({ updated: [path()] });
    expect(part()).toBeUndefined();
    expect(derivationCountsForTesting(source).full).toBe(before.full);
    change({ updated: [ramp('n500', 'faded')] });
    change({ updated: [{ ...root, opacity: 0.4 }] });
    expect(part()).toEqual({ layer: true, effect: false });
    change({
      removed: ['n500'],
      orders: [{ parentId: 'faded', children: children.filter((id) => id !== 'n500') }],
    });
    expect(part()).toBeUndefined();
  });
});

describe('V-135 one set ahead (A09)', () => {
  /** Moves the view away from everything the scenes of this file hold, or back. */
  const look = (h: Harness, away: boolean) =>
    h.service.setCamera({ position: { x: away ? 5_000 : 0, y: 0 }, zoom: 1 });
  const askedFor = async (h: Harness) => {
    const batch = await h.take();
    return { batch, sets: sets(batch) };
  };

  it.each([
    ['layer-paint', LAYER_RAMP],
    ['effect-paint', EFFECT_RAMP],
    ['effect-paint', BOTH_RAMPS],
  ] as const)('asks for %s after a frame, and holds nothing later', async (set, nodes) => {
    const h = await settled();
    look(h, true);
    h.show(nodes);
    expect(await h.take()).toEqual([]);
    expect(h.frame().submitted).toBe(1);
    const { batch, sets: asked } = await askedFor(h);
    expect(asked).toEqual({ [set]: SET });
    await resolveAll(batch);
    // No frame was held, so none is asked for; and there is no second set ahead.
    expect(h.clock.asked).toBe(false);
    expect(pipelines(h)).toBe(136);
    h.backend.invalidate({ reason: 'scene' });
    expect(h.frame().submitted).toBe(1);
    expect(await h.take()).toEqual([]);
    look(h, false);
    expect(h.frame().submitted).toBe(nodes === BOTH_RAMPS ? 0 : 1);
    expect((await askedFor(h)).sets).toEqual(nodes === BOTH_RAMPS ? { 'layer-paint': SET } : {});
    expect(h.codes()).toEqual([]);
  });

  it('waits for the last group, and holds a frame that comes before the set', async () => {
    const h = start({ images: true });
    await h.base();
    look(h, true);
    h.show(EFFECT_RAMP);
    expect(h.frame().submitted).toBe(1);
    for (const group of GROUPS) {
      const { batch, sets: asked } = await askedFor(h);
      expect(Object.keys(asked), group).toEqual(['other']);
      await resolveAll(batch);
    }
    const { batch, sets: asked } = await askedFor(h);
    expect(asked).toEqual({ 'effect-paint': SET });
    look(h, false);
    expect(h.frame().submitted).toBe(0);
    expect(await h.take()).toEqual([]);
    await resolveAll(batch);
    expect(h.clock.asked).toBe(true);
    expect(h.frame().submitted).toBe(1);
  });

  it('is not made ahead after a set was asked for, also on another page', async () => {
    const h = await settled();
    h.show(LAYER_RAMP);
    h.frame();
    await h.release();
    expect(h.frame().submitted).toBe(1);
    look(h, true);
    h.show(EFFECT_RAMP);
    expect(h.frame().submitted).toBe(1);
    expect(await h.take()).toEqual([]);
    look(h, false);
    expect(h.frame().submitted).toBe(0);
    expect((await askedFor(h)).sets).toEqual({ 'effect-paint': SET });
  });

  it('nothing is made for a page without one, or for a malformed part', async () => {
    const h = await settled();
    look(h, true);
    h.show([...SCENES.paint, ...SCENES.layer.slice(1), ...SCENES.effect.slice(1)]);
    expect(h.frame().submitted).toBe(1);
    expect(await h.take()).toEqual([]);
    const prepare = h.service.prepare.bind(h.service);
    for (const paintedLayers of [null, 1, {}, { layer: 'yes', effect: 1 }]) {
      h.service.prepare = (next) => ({ ...prepare(next)!, paintedLayers }) as never;
      h.backend.invalidate({ reason: 'scene' });
      expect(h.frame().submitted, JSON.stringify(paintedLayers)).toBe(1);
      expect(await h.take()).toEqual([]);
    }
  });

  it('is layer-paint for an effect layer when the effect group failed', async () => {
    const h = start({ images: true });
    await h.base();
    look(h, true);
    h.show(EFFECT_RAMP);
    expect(h.frame().submitted).toBe(1);
    for (const group of GROUPS) {
      const batch = await h.take();
      if (group === 'effect') await rejectOne(batch, 0);
      else await resolveAll(batch);
    }
    const { batch, sets: asked } = await askedFor(h);
    expect(asked).toEqual({ 'layer-paint': SET });
    await resolveAll(batch);
    look(h, false);
    expect(h.frame().submitted).toBe(1);
    expect(await h.take()).toEqual([]);
  });

  it('a failure is reported when it happens', async () => {
    const h = await settled();
    look(h, true);
    h.show(LAYER_RAMP);
    h.frame();
    await rejectOne(await h.take());
    expect(h.codes()).toEqual([DIAGNOSTIC_CODES.PAINT_UNAVAILABLE]);
    expect(h.clock.asked).toBe(false);
  });

  it('a disposal while it is pending keeps nothing; a recovered device makes it again', async () => {
    const gone = await settled();
    look(gone, true);
    gone.show(LAYER_RAMP);
    gone.frame();
    const batch = await gone.take();
    gone.backend.dispose();
    await resolveAll(batch);
    expect(gone.live()).toBe(0);
    expect(gone.codes()).toEqual([DIAGNOSTIC_CODES.DISPOSAL_COMPLETED]);

    const h = await settled();
    look(h, true);
    h.show(LAYER_RAMP);
    h.frame();
    await h.release();
    h.installed.loseDevice();
    await settle();
    await h.release();
    await h.release();
    expect(h.frame().submitted).toBe(1);
    for (let index = 0; index < GROUPS.length; index += 1) await h.release();
    expect((await askedFor(h)).sets).toEqual({ 'layer-paint': SET });
  });
});

/**
 * V135-K6: the budget is 5,200,000 bytes of the browser's shader cache for an empty document, which a unit
 * test cannot measure. This is a rough guard over the shader text of the pipelines created up
 * front.
 */
// 1,536,804 characters when written; 5,200,000 / 4,385,664 of that, rounded down. The bytes were
// measured on the main PC for the prototype D (docs/evidence/v135/record.md), whose paint shader is
// longer. A06 measures these pipelines.
const MOST_CHARACTERS = 1_822_159;
describe('V-135 shader text created up front (A05)', () => {
  it('stays below the text that would fill the budget; if not, run `pnpm test:v64-first-draw`', async () => {
    const h = start({ images: true });
    const characters = new Map<unknown, number>();
    let sum = 0;
    const read = h.recorder.intercept!;
    h.recorder.intercept = (call) => {
      if (call.method === 'createShaderModule') {
        const module = h.recorder.object('ShaderModule');
        characters.set(module, (call.args[0] as GPUShaderModuleDescriptor).code.length);
        return { value: module };
      }
      if (call.method === 'createRenderPipelineAsync') {
        sum += characters.get((call.args[0] as GPURenderPipelineDescriptor).vertex.module)!;
      }
      return read(call);
    };
    await h.base();
    for (let index = 0; index < GROUPS.length; index += 1) await h.release();
    expect(pipelines(h)).toBe(116);
    expect(sum).toBeLessThanOrEqual(MOST_CHARACTERS);
  });
});
