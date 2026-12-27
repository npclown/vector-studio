import type {
  FillMeshRequest,
  RenderNodeSnapshot,
  RenderSceneSnapshot,
  RendererDiagnostic,
  SceneEffect,
  StrokeMeshRequest,
} from '@vector-studio/contracts';
import {
  PrimitiveRendererService,
  type AnimationFrameClock,
  type PrimitivePacket,
  type PrimitiveTarget,
} from '@vector-studio/renderer-core';
import { WebGpuBackend } from '@vector-studio/renderer-webgpu';
import { afterEach, expect } from 'vitest';

import {
  createBrowserWebGpuPlatform,
  type WebGpuPrimitiveSceneOptions,
} from '../../packages/renderer-webgpu/src/webgpu-platform.js';
import { GpuRecorder, installRecordedBrowserGpu } from './e10-gpu-recorder.js';
import { FakeRaster, textNode } from './e28-text-harness.js';
import { ScriptedStrokeMeshPort, coverageMesh, strokeOk } from './st-u6-stroke-harness.js';
import { ScriptedFillMeshPort, identity, okResult, rectangleNode } from './v3a-path-harness.js';

// The backend over a recorded fake device whose pipelines settle only when the test releases their
// batch: for V-64's staged creation, V-71's trims (K3c) and V-135's paint sets.

export const GROUPS = ['clip', 'paint', 'layer', 'text', 'effect', 'blend'] as const;
type Group = (typeof GROUPS)[number];

/** Lets every queued promise reaction run. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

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

export const blur = (kind: 'layerBlur' | 'backgroundBlur'): SceneEffect => ({ kind, sigma: 4 });

export function box(
  id: string,
  x: number,
  extra: Partial<RenderNodeSnapshot> = {},
): RenderNodeSnapshot {
  return { ...rectangleNode(id, x), ...extra } as RenderNodeSnapshot;
}

export function container(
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

export const clipRect = { clip: { kind: 'rect', x: 0, y: 18, width: 5, height: 5 } };
export const child = (id: string, parentId: string) => box(id, 2, { parentId });

/** For each group, a scene whose packet needs it and no later group. */
export const SCENES: Readonly<Record<Group, readonly RenderNodeSnapshot[]>> = {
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
export const PLAIN = [box('plain', 0)];

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const action of cleanup.reverse()) action();
  cleanup = [];
});

export type Batch = Readonly<{ label: string; resolve: () => void; reject: () => void }>[];

/**
 * `test` asks for a test hook, so nothing is staged; `images` lets every image key be drawn;
 * `sceneOptions` changes what the backend asks a scene for.
 */
export function start(
  options: Readonly<{
    test?: boolean;
    images?: boolean;
    sceneOptions?: (options: WebGpuPrimitiveSceneOptions) => WebGpuPrimitiveSceneOptions;
  }> = {},
) {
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
  const { sceneOptions } = options;
  const platform = createBrowserWebGpuPlatform();
  if (sceneOptions !== undefined) {
    const requestAdapter = platform.requestAdapter.bind(platform);
    platform.requestAdapter = async (...args) => {
      const adapter = (await requestAdapter(...args))!;
      const requestDevice = adapter.requestDevice.bind(adapter);
      adapter.requestDevice = async () => {
        const device = await requestDevice();
        const create = device.createPrimitiveScene!.bind(device);
        device.createPrimitiveScene = (context, format, generation, resources, asked) =>
          create(context, format, generation, resources, sceneOptions(asked!));
        return device;
      };
      return adapter;
    };
  }
  const backend = new WebGpuBackend({
    platform,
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
    ...(options.images === true
      ? {
          paints: 'image' as const,
          imageSource: {
            portVersion: 0 as const,
            operationId: 'v64/images',
            request: () => ({
              status: 'ready' as const,
              width: 2,
              height: 2,
              pixels: new Uint8Array(16).fill(255),
            }),
            subscribe: () => () => undefined,
          },
        }
      : { paints: 'gradient' as const }),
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
    diagnostics,
    live,
    isReady: () => ready,
  };
}
