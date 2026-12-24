import type { RenderNodeSnapshot, RenderSceneSnapshot, SceneClip } from '@vector-studio/contracts';
import { describe, expect, it } from 'vitest';

import {
  ClipStateTable,
  extendClipChain,
  type ClipChain,
} from '../../packages/renderer-core/src/clip-resolution.js';
import { PathMeshPipeline } from '../../packages/renderer-core/src/path-mesh-pipeline.js';
import { PrimitiveSceneSource } from '../../packages/renderer-core/src/primitive-scene-source.js';
import { RetainedSceneMirror } from '../../packages/renderer-core/src/scene-mirror.js';
import {
  CLIP_MAX_RECTS,
  CLIP_RADII_OFFSET,
  CLIP_STATE_HEADER_SIZE,
  CLIP_STATE_SIZE,
  clipStateStride,
  packClipState,
} from '../../packages/renderer-webgpu/src/clip-pipeline.js';
import { createCountingPort, pathNode, target } from '../support/v3a-path-harness.js';

// V-87 contract (docs/plans/viz-v87-frame-corners-contract.md), A02: the rounded rect clip of the
// scene (K1), its state record (K3) and what a changed radius rewrites (K5).

type Radii = readonly [number, number, number, number];
const box = { kind: 'rect', x: 0, y: 0, width: 100, height: 60 } as const;
const rounded = (cornerRadii: unknown): SceneClip => ({ ...box, cornerRadii }) as SceneClip;

function container(clip: SceneClip, id = 'c'): Extract<RenderNodeSnapshot, { kind: 'container' }> {
  return {
    id,
    parentId: null,
    transform: [1, 0, 0, 1, 0, 0],
    visible: true,
    opacity: 1,
    kind: 'container',
    clip,
    children: [],
  };
}

const snapshot = (clip: SceneClip, revision = 1): RenderSceneSnapshot => ({
  identity: { documentId: 'v87', pageId: 'page' },
  revision,
  rootOrder: ['c'],
  nodes: [container(clip)],
});

function replace(clip: SceneClip) {
  const mirror = new RetainedSceneMirror(undefined, { pathNodes: 'supported', clips: 'rect' });
  const result = mirror.replaceSnapshot(snapshot(clip));
  return result.status === 'invalid-scene' ? result.reason : result.status;
}

const chainOf = (clip: SceneClip, parent: ClipChain | null = null, id = 'c') =>
  extendClipChain(parent, container(clip, id), [1, 0, 0, 1, 0, 0], undefined, null)!;

function recordOf(chain: ClipChain) {
  const table = new ClipStateTable();
  table.begin();
  table.stateOf(chain);
  return table.end()[0]!;
}

describe('V87-K1 scene', () => {
  it('takes four finite radii of at least 0 with `clips: rect`', () => {
    expect(replace(rounded([0, 1, 2.5, 1e9]))).toBe('applied');
    for (const bad of [[1, 2, 3], [1, 2, 3, 4, 5], [-1, 0, 0, 0], [NaN, 0, 0, 0], 4, null]) {
      expect(replace(rounded(bad)), JSON.stringify(bad)).toBe('invalid-value');
    }
  });

  it('replays absent and four zeros as equal, and not another radius', () => {
    const replayed = (first: SceneClip, second: SceneClip) => {
      const mirror = new RetainedSceneMirror(undefined, { pathNodes: 'supported', clips: 'rect' });
      mirror.replaceSnapshot(snapshot(first));
      return mirror.replaceSnapshot(snapshot(second)).status;
    };
    const same = replayed(box, box);
    expect(replayed(box, rounded([0, 0, 0, 0]))).toBe(same);
    expect(replayed(rounded([1, 2, 3, 4]), rounded([1, 2, 3, 4]))).toBe(same);
    expect(replayed(box, rounded([1, 0, 0, 0]))).not.toBe(same);
    expect(replayed(rounded([1, 2, 3, 4]), rounded([1, 2, 3, 5]))).not.toBe(same);
  });
});

describe('V87-K3 state record', () => {
  const lanes = (bytes: Uint8Array, offset: number, count: number) =>
    Array.from({ length: count }, (_, lane) =>
      new DataView(bytes.buffer).getFloat32(offset + lane * 4, true),
    );
  const bits = (bytes: Uint8Array) => new DataView(bytes.buffer).getUint32(24, true);

  it('has room for 32 radii after the rects', () => {
    expect(CLIP_RADII_OFFSET).toBe(1056);
    expect(CLIP_STATE_SIZE).toBe(1056 + CLIP_MAX_RECTS * 16);
    expect(clipStateStride(256)).toBe(1792);
  });

  it('marks the rounded levels and writes their radii, normalized, beside unchanged rects', () => {
    const square = chainOf(box);
    const both = chainOf(rounded([80, 40, 0, 10]), square, 'd');
    const record = recordOf(both);
    const bytes = packClipState(record, { x: 0, y: 0 })!;
    expect(bits(bytes)).toBe(0b10);
    expect(lanes(bytes, CLIP_RADII_OFFSET, 4)).toEqual([0, 0, 0, 0]);
    // 80 + 10 on the left side of 60: every radius times 2/3.
    const factor = 60 / 90;
    expect(lanes(bytes, CLIP_RADII_OFFSET + 16, 4)).toEqual(
      [80 * factor, 40 * factor, 0, 10 * factor].map(Math.fround),
    );
    const plain = packClipState(recordOf(chainOf(box, square, 'd')), { x: 0, y: 0 })!;
    expect(bits(plain)).toBe(0);
    expect(lanes(bytes, CLIP_STATE_HEADER_SIZE, 16)).toEqual(
      lanes(plain, CLIP_STATE_HEADER_SIZE, 16),
    );
    expect(plain.subarray(CLIP_RADII_OFFSET).every((byte) => byte === 0)).toBe(true);
  });

  it('gives an unrounded level the record it had, also for four zeros', () => {
    const record = recordOf(chainOf(box));
    expect(Object.keys(record.rects[0]!)).toEqual(['toLocal', 'width', 'height']);
    expect(recordOf(chainOf(rounded([0, 0, 0, 0])))).toEqual(record);
  });

  it('sets the bit of the last of 32 levels', () => {
    let chain: ClipChain | null = null;
    for (let i = 0; i < CLIP_MAX_RECTS; i += 1) {
      chain = chainOf(i === 31 ? rounded([5, 5, 5, 5]) : box, chain, `c${i}`);
    }
    const bytes = packClipState(recordOf(chain!), { x: 0, y: 0 })!;
    expect(bits(bytes)).toBe(0x80000000);
    expect(lanes(bytes, CLIP_STATE_SIZE - 16, 4)).toEqual([5, 5, 5, 5]);
  });

  it('refuses a radius that is negative or no finite binary32', () => {
    const record = recordOf(chainOf(rounded([5, 5, 5, 5])));
    const withRadii = (radii: Radii) => ({ ...record, rects: [{ ...record.rects[0]!, radii }] });
    expect(packClipState(withRadii([-1, 0, 0, 0]), { x: 0, y: 0 })).toBeNull();
    expect(packClipState(withRadii([1e300, 0, 0, 0]), { x: 0, y: 0 })).toBeNull();
  });
});

describe('V87-K5 invalidation', () => {
  it('writes the state record again when only a radius changes, and freezes its radii', () => {
    const table = new ClipStateTable();
    const frame = (clip: SceneClip) => {
      table.begin();
      table.stateOf(chainOf(clip));
      return table.end()[0]!;
    };
    frame(rounded([4, 4, 4, 4]));
    expect(table.writes).toBe(1);
    frame(rounded([4, 4, 4, 4]));
    expect(table.writes).toBe(1);
    const record = frame(rounded([4, 4, 4, 5]));
    expect(table.writes).toBe(2);
    expect(Object.isFrozen(record.rects[0]!.radii)).toBe(true);
  });

  it('changes the key of a mask below it, and builds no geometry', () => {
    const mirror = new RetainedSceneMirror(undefined, {
      pathNodes: 'supported',
      pathFills: 'supported',
      clips: 'supported',
    });
    const port = createCountingPort();
    const source = new PrimitiveSceneSource(mirror, new PathMeshPipeline({ port }));
    let revision = 0;
    const key = (clip: SceneClip) => {
      revision += 1;
      const points = [0, 0, 80, 0, 0, 50];
      const result = mirror.replaceSnapshot({
        ...snapshot(clip, revision),
        nodes: [
          { ...container(clip), children: ['m'] },
          { ...container({ kind: 'mask' }, 'm'), parentId: 'c', children: ['s', 'p'] },
          pathNode('s', 0, { parentId: 'm', points }),
          pathNode('p', 10, { parentId: 'm', points, fill: { r: 1, g: 0, b: 0, a: 1 } }),
        ],
      });
      expect(result.status).toBe('applied');
      return source.prepare(target)!.clip!.masks[0]!.key;
    };
    const square = key(box);
    const built = port.calls.flat().length;
    expect(built).toBeGreaterThan(0);
    expect(key(rounded([0, 0, 0, 0]))).toBe(square);
    const four = key(rounded([4, 4, 4, 4]));
    expect(four).not.toBe(square);
    expect(key(rounded([4, 4, 4, 5]))).not.toBe(four);
    expect(port.calls.flat()).toHaveLength(built);
  });
});
