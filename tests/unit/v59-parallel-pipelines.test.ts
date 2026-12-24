import { ResourceAccounting } from '@vector-studio/renderer-core';
import { describe, expect, it, vi } from 'vitest';

import { createNativePrimitiveSceneCreation } from '../../packages/renderer-webgpu/src/native-primitive-scene.js';
import { nativeFixture } from '../support/p4-native-fixture.js';

// V-59 (docs/plans/d9-visualization-track.md): the scene creation asks for the pipelines of a
// group together, so the browser compiles them in parallel, and the first frame does not wait for
// the sum of all compile times. Here a pipeline settles only when the test releases it.

const OPTIONS = {
  meshPipeline: true,
  clipPipeline: true,
  paintPipeline: true,
  layerPipeline: true,
  textPipeline: true,
  effectPipeline: true,
  blendPipeline: true,
} as const;

/** Lets every queued promise reaction run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

type Held = Readonly<{ label: string; resolve: () => void; reject: () => void }>;

function heldCreation() {
  const { device, context, destroyed } = nativeFixture();
  let held: Held[] = [];
  device.createRenderPipelineAsync = vi.fn(
    ({ label = '' }: GPURenderPipelineDescriptor) =>
      new Promise<GPURenderPipeline>((resolve, reject) => {
        held.push({
          label,
          resolve: () => resolve({ label } as GPURenderPipeline),
          reject: () => reject(new Error('injected pipeline failure')),
        });
      }),
  );
  const accounting = new ResourceAccounting();
  const creation = createNativePrimitiveSceneCreation(
    device,
    context,
    'bgra8unorm',
    1,
    {
      track: (id, descriptor) => void accounting.track(id, descriptor),
      release: (id) => void accounting.release(id),
    },
    OPTIONS,
  );
  /** The pipelines asked for and not settled; the caller settles them. */
  const take = async () => {
    await settle();
    const taken = held;
    held = [];
    return taken;
  };
  const live = () => accounting.snapshot().byCategory['render-pipeline'].live;
  return { creation, accounting, take, live, destroyed };
}

describe('V-59 parallel pipeline creation', () => {
  it('asks for the 164 editor pipelines in one batch per group', async () => {
    const { creation, accounting, take, live } = heldCreation();
    const batches: number[] = [];
    for (let batch = await take(); batch.length > 0; batch = await take()) {
      batches.push(batch.length);
      for (const { resolve } of batch) resolve();
    }
    // Primitive, mesh, clip, paint, layer, text, effect, blend, V-71's trims.
    expect(batches).toEqual([1, 14, 15, 20, 40, 4, 57, 5, 8]);
    const { scene } = await creation.result;
    expect(scene).toMatchObject({
      meshPipelineAvailable: true,
      clipPipelineAvailable: true,
      paintPipelineAvailable: true,
      layerPipelineAvailable: true,
      textPipelineAvailable: true,
      effectPipelineAvailable: true,
      blendPipelineAvailable: true,
    });
    expect(live()).toBe(164);
    creation.dispose();
    expect(accounting.snapshot().live).toBe(0);
  });

  it.each([
    ['clip', 1 + 14, 92, (label: string) => label.endsWith('p3-mesh-fill-4x+clip-v0')],
    ['effect', 1 + 14 + 15 + 20 + 40 + 4, 101, (label: string) => label.endsWith('effect-blur')],
  ])(
    'a failure in the %s group keeps none of its pipelines, also those that finish later',
    async (group, before, after, fails) => {
      const { creation, accounting, take, live, destroyed } = heldCreation();
      let batch = await take();
      while (!batch.some(({ label }) => fails(label))) {
        for (const { resolve } of batch) resolve();
        batch = await take();
      }
      expect(live()).toBe(before);
      // Half of the group finishes in the same task as the failure, the rest after it.
      const failed = batch.find(({ label }) => fails(label))!;
      const others = batch.filter((entry) => entry !== failed);
      const half = others.length >> 1;
      for (const { resolve } of others.slice(0, half)) resolve();
      failed.reject();
      const next = await take();
      expect(live()).toBe(before);
      for (const { resolve } of others.slice(half)) resolve();
      await settle();
      expect(live()).toBe(before);
      for (let rest = next; rest.length > 0; rest = await take()) {
        for (const { resolve } of rest) resolve();
      }
      const { scene } = await creation.result;
      expect(group === 'clip' ? scene.clipPipelineAvailable : scene.effectPipelineAvailable).toBe(
        false,
      );
      // The later groups create the variants that need no pipeline of the failed group.
      expect(live()).toBe(after);
      expect(destroyed).toEqual(group === 'clip' ? ['primitive/1/clip-default-mask'] : []);
      creation.dispose();
      expect(accounting.snapshot().live).toBe(0);
    },
  );

  it('a disposal while a group is pending rejects the creation and keeps nothing', async () => {
    const { creation, accounting, take } = heldCreation();
    for (const { resolve } of await take()) resolve();
    const mesh = await take();
    expect(mesh).toHaveLength(14);
    creation.dispose();
    for (const { resolve } of mesh) resolve();
    await expect(creation.result).rejects.toThrow('completed after disposal');
    expect(accounting.snapshot().live).toBe(0);
  });
});
