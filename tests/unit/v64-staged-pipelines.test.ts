import type {
  FillMeshRequest,
  RenderNodeSnapshot,
  RenderSceneSnapshot,
  RendererDiagnostic,
  SceneEffect,
  StrokeMeshRequest,
} from '@vector-studio/contracts';
import { DIAGNOSTIC_CODES } from '@vector-studio/contracts';
import {
  PrimitiveRendererService,
  type AnimationFrameClock,
  type PrimitivePacket,
  type PrimitiveTarget,
} from '@vector-studio/renderer-core';
import { WebGpuBackend } from '@vector-studio/renderer-webgpu';
import { afterEach, describe, expect, it } from 'vitest';

import { GpuRecorder, installRecordedBrowserGpu } from '../support/e10-gpu-recorder.js';
import { FakeRaster, textNode } from '../support/e28-text-harness.js';
import {
  ScriptedStrokeMeshPort,
  coverageMesh,
  pathStroke,
  strokeOk,
  strokedNode,
} from '../support/st-u6-stroke-harness.js';
import {
  ScriptedFillMeshPort,
  identity,
  okResult,
  rectangleNode,
} from '../support/v3a-path-harness.js';

// V-64 contract (docs/plans/viz-v64-staged-first-draw-contract.md): the renderer is ready with the
// primitive and mesh pipelines, a frame that needs a later group waits for it, and nothing is
// drawn without content that is only late. The backend runs over a recorded fake device whose
// pipelines settle only when the test releases their batch.

const GROUPS = ['clip', 'paint', 'layer', 'text', 'effect', 'blend'] as const;
type Group = (typeof GROUPS)[number];
const BATCHES = [15, 20, 40, 4, 57, 5];

/** Lets every queued promise reaction run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

class ManualClock implements AnimationFrameClock {
  #callback: ((timestampMs: number) => void) | undefined;
  #now = 0;
  public request(callback: (timestampMs: number) => void): number {
    this.#callback = callback;
    return 1;
  }
  public cancel(): void {
    this.#callback = undefined;
  }
  public get asked(): boolean {
    return this.#callback !== undefined;
  }
  public tick(): void {
    const callback = this.#callback;
    this.#callback = undefined;
    this.#now += 16;
    callback?.(this.#now);
  }
}

const blur = (kind: 'layerBlur' | 'backgroundBlur'): SceneEffect => ({ kind, sigma: 4 });

function box(id: string, x: number, extra: Partial<RenderNodeSnapshot> = {}): RenderNodeSnapshot {
  return { ...rectangleNode(id, x), ...extra } as RenderNodeSnapshot;
}

function container(
  id: string,
  children: readonly string[],
  extra: Record<string, unknown>,
): RenderNodeSnapshot {
  return {
    id,
    parentId: null,
    transform: [1, 0, 0, 1, 0, 0],
    visible: true,
    opacity: 1,
    kind: 'container',
    clip: null,
    children,
    ...extra,
  };
}

const clipRect = { clip: { kind: 'rect', x: 0, y: 18, width: 5, height: 5 } };
const child = (id: string, parentId: string) => box(id, 2, { parentId });

/** For each group, a scene whose packet needs it and no later group. */
const SCENES: Readonly<Record<Group, readonly RenderNodeSnapshot[]>> = {
  clip: [box('plain', 0), container('frame', ['inside'], clipRect), child('inside', 'frame')],
  paint: [
    box('plain', 0),
    box('ramp', 20, {
      style: {
        fill: {
          kind: 'linear',
          transform: [10, 0, 0, 10, 0, 0],
          stops: [
            { offset: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
            { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
          ],
          spread: 'pad',
        },
        stroke: null,
      },
    }),
  ],
  layer: [
    box('plain', 0),
    container('faded', ['one', 'two'], { opacity: 0.5 }),
    child('one', 'faded'),
    child('two', 'faded'),
  ],
  text: [box('plain', 0), textNode('words', [['a', 0]])],
  effect: [box('plain', 0), box('soft', 20, { effects: [blur('layerBlur')] })],
  blend: [box('plain', 0), box('blended', 4, { blendMode: 'multiply' })],
};
const PLAIN = [box('plain', 0)];

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const action of cleanup.reverse()) action();
  cleanup = [];
});

type Batch = Readonly<{ label: string; resolve: () => void; reject: () => void }>[];

function start(options: Readonly<{ test?: boolean }> = {}) {
  const recorder = new GpuRecorder();
  const installed = installRecordedBrowserGpu(recorder, 'bgra8unorm');
  let held: Batch = [];
  recorder.intercept = ({ method, args }) => {
    if (method !== 'createRenderPipelineAsync') return undefined;
    const { label = '' } = args[0] as GPURenderPipelineDescriptor;
    return {
      value: new Promise((resolve, reject) => {
        held.push({
          label,
          resolve: () => resolve(recorder.object(`pipeline ${label} `)),
          reject: () => reject(new Error('injected pipeline failure')),
        });
      }),
    };
  };
  const take = async () => {
    await settle();
    const taken = held;
    held = [];
    return taken;
  };
  const clock = new ManualClock();
  const backend = new WebGpuBackend({
    animationFrameClock: clock,
    now: () => 0,
    ...(options.test === true ? { sampleCountForTesting: 4 as const } : {}),
  });
  const diagnostics: RendererDiagnostic[] = [];
  backend.subscribeDiagnostics((diagnostic) => diagnostics.push(diagnostic));
  const service = new PrimitiveRendererService(backend, {
    fillMesh: new ScriptedFillMeshPort({
      request: (request: FillMeshRequest, tag: number) =>
        okResult(request, coverageMesh(tag, 'winding')),
    }),
    strokeMesh: new ScriptedStrokeMeshPort({
      request: (request: StrokeMeshRequest, tag: number) =>
        strokeOk(request, tag, coverageMesh(tag, 'union')),
    }),
    clips: 'all',
    paints: 'gradient',
    groups: 'isolated',
    text: 'atlas',
    glyphRaster: new FakeRaster(),
    effects: 'v1',
    blend: 'v0',
  });
  const targets: PrimitiveTarget[] = [];
  const packets: PrimitivePacket[] = [];
  const prepare = service.prepare.bind(service);
  service.prepare = (target) => {
    targets.push(target);
    const packet = prepare(target);
    if (packet !== null) packets.push(packet);
    return packet;
  };
  backend.attachPrimitiveFrameSource(service);
  cleanup.push(() => {
    backend.dispose();
    service.dispose();
    installed.restore();
  });
  let ready = false;
  const initialized = backend
    .initialize({
      canvas: installed.canvas,
      cssSize: { width: 64, height: 32 },
      devicePixelRatio: 1,
    })
    .then(() => (ready = true));
  let revision = 0;
  const show = (nodes: readonly RenderNodeSnapshot[]) => {
    revision += 1;
    const scene: RenderSceneSnapshot = {
      identity,
      revision,
      nodes,
      rootOrder: nodes.filter((node) => node.parentId === null).map((node) => node.id),
    };
    expect(service.replaceSnapshot(scene).status).toBe('applied');
  };
  service.setCamera({ position: { x: 0, y: 0 }, zoom: 1 });
  /**
   * One animation frame: whether it was submitted, and its GPU calls up to the submission, without
   * object numbers and glyph bytes (the fake raster never repeats them).
   */
  const frame = () => {
    const before = backend.getStatistics().framesSubmitted;
    const from = recorder.log.length;
    clock.tick();
    const calls = recorder.log
      .slice(from)
      .map((entry) => JSON.stringify(entry).replaceAll(/#\d+/g, ''))
      .map((call) =>
        call.includes('.writeTexture') ? call.replace(/bytes:[^"]*/, 'bytes') : call,
      );
    const submit = calls.findIndex((call) => call.startsWith('["queue.submit"'));
    return {
      submitted: backend.getStatistics().framesSubmitted - before,
      calls: submit < 0 ? calls : calls.slice(0, submit + 1),
    };
  };
  const release = async () => {
    for (const { resolve } of await take()) resolve();
    await settle();
  };
  /** Releases the primitive and mesh batches: the renderer is then ready. */
  const base = async () => {
    await release();
    await release();
    await initialized;
  };
  const codes = () => diagnostics.map(({ code }) => code);
  const live = () => backend.getStatistics().resources.live;
  return {
    recorder,
    installed,
    clock,
    backend,
    service,
    targets,
    packets,
    take,
    release,
    base,
    show,
    frame,
    codes,
    live,
    isReady: () => ready,
  };
}

describe('V-64 staged pipelines', () => {
  it('is ready and draws plain shapes with the first two batches; the rest follows (A1)', async () => {
    const h = start();
    expect(await h.take().then((b) => (b.forEach((p) => p.resolve()), b.length))).toBe(1);
    const mesh = await h.take();
    expect(mesh).toHaveLength(14);
    expect(h.isReady()).toBe(false);
    for (const { resolve } of mesh) resolve();
    await settle();
    expect(h.isReady()).toBe(true);
    expect(h.backend.getStatistics().pipelinesCreated).toBe(15);
    h.show(PLAIN);
    expect(h.frame().submitted).toBe(1);
    const batches: number[] = [];
    for (let batch = await h.take(); batch.length > 0; batch = await h.take()) {
      batches.push(batch.length);
      for (const { resolve } of batch) resolve();
    }
    expect(batches).toEqual(BATCHES);
    // A settled group asks for no frame when none was held (A3).
    expect(h.clock.asked).toBe(false);
    expect(h.backend.blendPipelineAvailable).toBe(true);
    expect(h.backend.getStatistics().pipelinesCreated).toBe(156);
    expect(h.codes()).toEqual([]);
  });

  it.each(GROUPS)(
    'holds a frame that needs the %s group until it settles (A2, A3)',
    async (group) => {
      const reference = start();
      await reference.base();
      for (let index = 0; index < GROUPS.length; index += 1) await reference.release();
      reference.show(PLAIN);
      expect(reference.frame().submitted).toBe(1);
      reference.show(SCENES[group]);
      const expected = reference.frame();
      expect(expected.submitted).toBe(1);

      const h = start();
      await h.base();
      h.show(PLAIN);
      expect(h.frame().submitted).toBe(1);
      h.show(SCENES[group]);
      for (const next of GROUPS) {
        const held = h.frame();
        expect(held, `before ${next}`).toEqual({ submitted: 0, calls: [] });
        expect(h.targets.at(-1)).toMatchObject({
          offTargetEffectLayers: true,
          blendLayers: true,
          backdropSnapshots: true,
        });
        expect(h.clock.asked).toBe(false);
        await h.release();
        expect(h.clock.asked, `after ${next}`).toBe(true);
        if (next === group) break;
      }
      const drawn = h.frame();
      expect(drawn.submitted).toBe(1);
      expect(drawn.calls).toEqual(expected.calls);
      await h.release();
      expect(h.clock.asked).toBe(false);
      expect(h.codes()).toEqual([]);
    },
  );

  it('holds a background blur until the snapshot pipelines are there too (A2)', async () => {
    const h = start();
    await h.base();
    h.show([box('plain', 0), box('glass', 4, { effects: [blur('backgroundBlur')] })]);
    for (const group of GROUPS) {
      expect(h.frame().submitted, `before ${group}`).toBe(0);
      await h.release();
    }
    expect(h.frame().submitted).toBe(1);
    expect(h.backend.getBackgroundBlurSkippedForTesting()).toBe(0);
  });

  it('a resize while a frame is held holds the next one too, then draws at the new size (A3, V-63)', async () => {
    const reference = start();
    await reference.base();
    for (let group = 0; group < GROUPS.length; group += 1) await reference.release();
    reference.backend.resize({ width: 80, height: 40 }, 1);
    reference.show(SCENES.blend);
    const expected = reference.frame();
    expect(expected.submitted).toBe(1);

    const h = start();
    await h.base();
    h.show(SCENES.blend);
    expect(h.frame().submitted).toBe(0);
    h.backend.resize({ width: 80, height: 40 }, 1);
    expect(h.clock.asked).toBe(true);
    expect(h.frame().submitted).toBe(0);
    for (let group = 0; group < GROUPS.length; group += 1) await h.release();
    expect(h.clock.asked).toBe(true);
    expect(h.frame()).toEqual(expected);
  });

  it('asks for no redraw once a later frame has replaced the held one (A3)', async () => {
    const h = start();
    await h.base();
    h.show(SCENES.clip);
    expect(h.frame().submitted).toBe(0);
    h.show(PLAIN);
    expect(h.frame().submitted).toBe(1);
    await h.release();
    expect(h.clock.asked).toBe(false);
  });

  it('gives the attachment made while blending is pending the usage a snapshot needs (A3)', async () => {
    const h = start();
    await h.base();
    const usage = h.recorder.log.flatMap(([name, value]) => {
      const descriptor = value as { label?: string; usage?: number; sampleCount?: number };
      return String(name).endsWith('.createTexture') && descriptor.label?.includes('/attachment-')
        ? [descriptor.usage]
        : [];
    });
    expect(usage).toEqual([0x14]);
  });

  it.each([
    ['clip', [DIAGNOSTIC_CODES.CLIP_UNAVAILABLE]],
    ['paint', [DIAGNOSTIC_CODES.PAINT_UNAVAILABLE]],
    ['layer', []],
    ['text', [DIAGNOSTIC_CODES.TEXT_UNAVAILABLE]],
    ['effect', []],
    ['blend', []],
  ] as const)('a %s group that fails late falls back, reported once (A4)', async (group, codes) => {
    const h = start();
    await h.base();
    h.show(SCENES[group]);
    expect(h.frame().submitted).toBe(0);
    for (const next of GROUPS) {
      const batch = await h.take();
      expect(h.codes()).toEqual([]);
      if (next === group) batch[0]!.reject();
      for (const { resolve } of batch) resolve();
      await settle();
      if (next === group) break;
      h.frame();
    }
    expect(h.codes()).toEqual(codes);
    expect(h.clock.asked).toBe(true);
    const drawn = h.frame();
    expect(drawn.submitted).toBe(1);
    // The plain shape is drawn; what needed the group is not drawn with it.
    expect(drawn.calls.some((call) => call.includes('.drawIndexed'))).toBe(true);
    // The later groups settle too, each with the pipelines it can still have.
    for (let batch = await h.take(); batch.length > 0; batch = await h.take()) {
      for (const { resolve } of batch) resolve();
    }
    expect(h.codes()).toEqual(codes);
    expect(h.targets.at(-1)!.blendLayers).toBe(group === 'blend' ? undefined : true);
  });

  it('plans a clipped effect root afresh when the effect group fails late (A4)', async () => {
    // The mask level is planned for a chain rebased at the effect root, or for the whole chain.
    const nodes = [
      container('frame', ['shape', 'soft'], { clip: { kind: 'mask' } }),
      child('shape', 'frame'),
      container('soft', ['cover', 'inside'], {
        parentId: 'frame',
        clip: { kind: 'mask' },
        effects: [blur('layerBlur')],
      }),
      child('cover', 'soft'),
      child('inside', 'soft'),
    ];
    const run = async (early: boolean) => {
      const h = start();
      await h.base();
      if (!early) {
        h.show(nodes);
        expect(h.frame().submitted).toBe(0);
      }
      for (const next of GROUPS) {
        const batch = await h.take();
        if (next === 'effect') batch[0]!.reject();
        for (const { resolve } of batch) resolve();
        await settle();
        if (!early && next !== 'effect' && next !== 'blend') expect(h.frame().submitted).toBe(0);
      }
      if (early) h.show(nodes);
      const drawn = h.frame();
      expect(drawn.submitted).toBe(1);
      const { clip, layers } = h.packets.at(-1)!;
      // State indices are not compared: a held packet used some up.
      return {
        masks: clip!.masks.map(({ id, parent, device }) => ({ id, parent, device })),
        states: clip!.states.map(({ rects, masks }) => ({ rects, masks })),
        bounds: layers?.layers.map(({ nodeId, bound }) => ({ nodeId, bound })),
      };
    };
    const late = await run(false);
    expect(late.masks.map(({ parent }) => parent === null)).toEqual([true, false]);
    expect(late).toEqual(await run(true));
  });

  it('a disposal at any stage keeps nothing and reports nothing (A5)', async () => {
    for (let stage = 0; stage <= GROUPS.length; stage += 1) {
      const h = start();
      await h.base();
      h.show(SCENES.blend);
      h.frame();
      for (let index = 0; index < stage; index += 1) await h.release();
      const pending = await h.take();
      expect(h.live()).toBeGreaterThan(0);
      h.backend.dispose();
      expect(h.live()).toBe(0);
      for (const { resolve } of pending) resolve();
      expect(await h.take()).toEqual([]);
      expect(h.live()).toBe(0);
      expect(h.codes()).toEqual([DIAGNOSTIC_CODES.DISPOSAL_COMPLETED]);
      expect(h.clock.asked).toBe(false);
    }
  });

  it('a disposal between the last pipeline and the settling destroys everything (A5)', async () => {
    // A group settles 6 to 14 microtasks after its last pipeline: before, within and after that.
    for (const [index, group] of GROUPS.entries()) {
      for (const microtasks of [0, 2, 4, 8, 12, 16]) {
        const h = start();
        await h.base();
        for (let before = 0; before < index; before += 1) await h.release();
        for (const { resolve } of await h.take()) resolve();
        for (let turn = 0; turn < microtasks; turn += 1) await Promise.resolve();
        h.backend.dispose();
        await settle();
        const at = `${group}, ${microtasks} microtasks`;
        expect(h.live(), at).toBe(0);
        const names = h.recorder.log.map(([name]) => String(name));
        const created = names.filter((name) => /\.create(Texture|Buffer)$/.test(name)).length;
        const destroyed = new Set(
          names.filter((name) => /^(Texture|Buffer)#\d+\.destroy$/.test(name)),
        );
        expect(destroyed.size, at).toBe(created);
        expect(h.codes(), at).toEqual([DIAGNOSTIC_CODES.DISPOSAL_COMPLETED]);
      }
    }
  });

  it('a device lost while groups are pending recovers in stages (A5)', async () => {
    const h = start();
    await h.base();
    h.show(SCENES.effect);
    expect(h.frame().submitted).toBe(0);
    const stale = await h.take();
    h.installed.loseDevice();
    await settle();
    for (const { resolve } of stale) resolve();
    // The next generation: primitive and mesh, then a held frame until the effect group is there.
    await h.release();
    await h.release();
    await settle();
    expect(h.backend.state).toBe('ready');
    expect(h.backend.generation).toBe(2);
    let submitted = h.frame().submitted;
    for (let index = 0; index < 5; index += 1) {
      expect(submitted).toBe(0);
      await h.release();
      submitted = h.frame().submitted;
    }
    expect(submitted).toBe(1);
    expect(h.codes()).toEqual([
      DIAGNOSTIC_CODES.DEVICE_LOST,
      DIAGNOSTIC_CODES.RECOVERY_STARTED,
      DIAGNOSTIC_CODES.RECOVERY_SUCCEEDED,
    ]);
  });

  it('a test hook gets every group with the ready state (K6)', async () => {
    const h = start({ test: true });
    // The two base batches, six groups, then V-71's trims.
    for (let index = 0; index < 8; index += 1) await h.release();
    expect(h.isReady()).toBe(false);
    await h.release();
    expect(h.isReady()).toBe(true);
    expect(h.backend.blendPipelineAvailable).toBe(true);
  });
});

describe('V71-K3c trims on demand', () => {
  const aligned = (id: string, x: number, align: 'inside' | 'outside', extra = {}) =>
    ({ ...strokedNode(id, x, { stroke: pathStroke({ align }) }), ...extra }) as RenderNodeSnapshot;
  const TRIMS = ['inside-nonzero', 'inside-evenodd', 'outside-nonzero', 'outside-evenodd'];
  const label = (suffix = '') =>
    TRIMS.map((kind) => `vector-studio/e39-mesh-stencil-trim-${kind}-bgra8unorm-4x${suffix}`);
  const SHIFTED = '+layer-v0+shift-v0';
  /** A renderer with every other group settled. */
  const settled = async () => {
    const h = start();
    await h.base();
    for (let index = 0; index < GROUPS.length; index += 1) await h.release();
    return h;
  };
  const requested = async (h: Awaited<ReturnType<typeof settled>>) => {
    const batch = await h.take();
    return { labels: batch.map((pipeline) => pipeline.label), batch };
  };

  it('no other scene asks for them, a centred stroke included', async () => {
    const h = await settled();
    for (const nodes of [
      ...Object.values(SCENES),
      [strokedNode('centred', 20, { opacity: 0.5, stroke: pathStroke() })],
    ]) {
      h.show(nodes);
      expect(h.frame().submitted).toBe(1);
    }
    expect((await requested(h)).labels).toEqual([]);
    expect(h.backend.getStatistics().pipelinesCreated).toBe(156);
  });

  it('the first frame that needs them waits, then draws; later frames ask for nothing', async () => {
    const h = await settled();
    h.show([aligned('a', 20, 'inside')]);
    expect(h.frame()).toEqual({ submitted: 0, calls: [] });
    expect(h.clock.asked).toBe(false);
    const { labels, batch } = await requested(h);
    expect(labels).toEqual(label());
    // A frame without one is drawn meanwhile; the next one with one asks no second time.
    h.show(PLAIN);
    expect(h.frame().submitted).toBe(1);
    h.show([aligned('a', 20, 'outside')]);
    expect(h.frame().submitted).toBe(0);
    expect((await requested(h)).labels).toEqual([]);
    for (const { resolve } of batch) resolve();
    await settle();
    expect(h.clock.asked).toBe(true);
    const drawn = h.frame();
    expect(drawn.submitted).toBe(1);
    expect(drawn.calls.filter((call) => call.includes('-trim-outside-nonzero-'))).toHaveLength(1);
    expect(h.backend.getStatistics().pipelinesCreated).toBe(160);
    h.show([aligned('a', 20, 'inside')]);
    expect(h.frame().submitted).toBe(1);
    expect((await requested(h)).labels).toEqual([]);
    expect(h.codes()).toEqual([]);
  });

  it('a layer inside an effect asks for the shifted trims, also after the plain ones', async () => {
    const soft = aligned('soft', 20, 'inside', { effects: [blur('layerBlur')] });
    const both = await settled();
    both.show([soft]);
    expect(both.frame().submitted).toBe(0);
    const first = await requested(both);
    expect(first.labels).toEqual([...label(), ...label(SHIFTED)]);
    for (const { resolve } of first.batch) resolve();
    await settle();
    const drawn = both.frame();
    expect(drawn.submitted).toBe(1);
    expect(drawn.calls.some((call) => call.includes(label(SHIFTED)[0]!))).toBe(true);
    expect(both.backend.getStatistics().pipelinesCreated).toBe(164);

    const later = await settled();
    later.show([aligned('a', 20, 'inside')]);
    later.frame();
    await later.release();
    expect(later.frame().submitted).toBe(1);
    later.show([soft]);
    expect(later.frame().submitted).toBe(0);
    const second = await requested(later);
    expect(second.labels).toEqual(label(SHIFTED));
    for (const { resolve } of second.batch) resolve();
    await settle();
    const passes = (calls: readonly string[]) =>
      calls.filter((call) => /setPipeline|setStencilReference|\.draw/.test(call));
    expect(passes(later.frame().calls)).toEqual(passes(drawn.calls));
  });

  it('waits for the pending groups of its frame first', async () => {
    const h = start();
    await h.base();
    h.show([aligned('soft', 20, 'inside', { effects: [blur('layerBlur')] })]);
    for (const group of ['clip', 'paint', 'layer', 'text', 'effect']) {
      expect(h.frame().submitted).toBe(0);
      const { labels, batch } = await requested(h);
      expect(labels.filter((name) => name.includes('-trim-'))).toEqual([]);
      for (const { resolve } of batch) resolve();
      await settle();
      expect(h.clock.asked, group).toBe(true);
    }
    expect(h.frame().submitted).toBe(0);
    const { labels, batch } = await requested(h);
    expect(labels.filter((name) => name.includes('-trim-'))).toEqual([
      ...label(),
      ...label(SHIFTED),
    ]);
    for (const { resolve } of batch) resolve();
    await settle();
    expect(h.frame().submitted).toBe(1);
  });

  it('a failure leaves the path out, keeps nothing and asks no second time', async () => {
    const h = await settled();
    const live = h.backend.getStatistics().resources.byCategory['render-pipeline'].live;
    h.show([box('plain', 0), aligned('a', 20, 'inside')]);
    expect(h.frame().submitted).toBe(0);
    const { batch } = await requested(h);
    batch[1]!.reject();
    for (const { resolve } of batch) resolve();
    await settle();
    const drawn = h.frame();
    expect(drawn.submitted).toBe(1);
    expect(drawn.calls.some((call) => call.includes('-joint-'))).toBe(false);
    h.show([aligned('a', 20, 'outside')]);
    expect(h.frame().submitted).toBe(1);
    expect((await requested(h)).labels).toEqual([]);
    expect(h.backend.getStatistics().resources.byCategory['render-pipeline'].live).toBe(live);
    expect(h.backend.getStatistics().pipelinesCreated).toBe(156);
  });

  it('the shifted trims needed while the plain ones are pending follow them, and may fail', async () => {
    const h = await settled();
    h.show([aligned('a', 20, 'inside')]);
    h.frame();
    const plain = await requested(h);
    h.show([aligned('soft', 20, 'inside', { effects: [blur('layerBlur')] })]);
    expect(h.frame().submitted).toBe(0);
    expect((await requested(h)).labels).toEqual([]);
    for (const { resolve } of plain.batch) resolve();
    await settle();
    expect(h.clock.asked).toBe(true);
    expect(h.frame().submitted).toBe(0);
    const shifted = await requested(h);
    expect(shifted.labels).toEqual(label(SHIFTED));
    for (const { reject } of shifted.batch) reject();
    await settle();
    expect(h.frame().submitted).toBe(1);
    expect(h.backend.getStatistics().pipelinesCreated).toBe(160);
    // The plain set still serves the paths outside effects.
    h.show([aligned('a', 20, 'outside')]);
    const drawn = h.frame();
    expect(drawn.calls.some((call) => call.includes(label()[2]!))).toBe(true);
    expect((await requested(h)).labels).toEqual([]);
  });

  it('a disposal while they are pending keeps nothing', async () => {
    for (const microtasks of [0, 2, 4, 6, 8, 12]) {
      const h = await settled();
      h.show([aligned('a', 20, 'inside')]);
      h.frame();
      const { batch } = await requested(h);
      for (const { resolve } of batch) resolve();
      for (let turn = 0; turn < microtasks; turn += 1) await Promise.resolve();
      h.backend.dispose();
      await settle();
      expect(h.live()).toBe(0);
      expect(h.codes()).toEqual([DIAGNOSTIC_CODES.DISPOSAL_COMPLETED]);
    }
  });

  it('a recovered device creates them again when its first frame needs them', async () => {
    const h = await settled();
    h.show([aligned('a', 20, 'inside')]);
    h.frame();
    await h.release();
    expect(h.frame().submitted).toBe(1);
    h.installed.loseDevice();
    await settle();
    await h.release();
    await h.release();
    await settle();
    expect(h.backend.generation).toBe(2);
    expect(h.frame().submitted).toBe(0);
    const { labels, batch } = await requested(h);
    expect(labels.filter((name) => name.includes('-trim-'))).toEqual(label());
    for (const { resolve } of batch) resolve();
    await settle();
    expect(h.frame().submitted).toBe(1);
  });
});
