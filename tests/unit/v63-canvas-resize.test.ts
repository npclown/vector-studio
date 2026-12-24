import type { CanvasSize, RendererHandle } from '@vector-studio/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvasRenderer } from '../../packages/react/src/canvas-renderer.js';

// V-63 contract (docs/plans/viz-v63-canvas-resize-contract.md), V63-A1: the lifetime of a canvas's
// renderer when its size changes. The handle's `resize` is tested with the packaged factory
// (ar-u1-webgpu-host-lifecycle.test.ts), the studio in tests/v63-canvas-resize.

const SETTLE_MS = 120;
const size = (width: number, height = 100, devicePixelRatio = 1): CanvasSize => ({
  width,
  height,
  devicePixelRatio,
});

type Attempt = {
  size: CanvasSize;
  /** The canvas buffer the factory found. */
  found: string;
  finish: () => Promise<void>;
  fail: (error: Error) => Promise<void>;
};

let log: string[];
let attempts: Attempt[];
let canvas: HTMLCanvasElement;
/** What the handles' `resize` does; null leaves it out of the handle. */
let onResize: ((next: CanvasSize) => void) | null;

/** Lets the creation chain run on. */
const settle = () => vi.advanceTimersByTimeAsync(0);

function start(first: CanvasSize): CanvasRenderer {
  return new CanvasRenderer(
    {
      canvas,
      createRenderer: (target, wanted) =>
        new Promise<RendererHandle>((resolve, reject) => {
          const name = String(attempts.length + 1);
          log.push(`create ${name}`);
          const resize = onResize;
          const handle: RendererHandle = {
            renderer: { name } as never,
            dispose: () => log.push(`dispose ${name}`),
            ...(resize === null
              ? {}
              : {
                  resize: (next: CanvasSize) => {
                    resize(next);
                    log.push(
                      `resize ${name} ${next.width}x${next.height}@${next.devicePixelRatio}`,
                    );
                  },
                }),
          };
          attempts.push({
            size: wanted,
            found: `${target.width}x${target.height}`,
            finish: async () => {
              resolve(handle);
              await settle();
            },
            fail: async (error) => {
              reject(error);
              await settle();
            },
          });
        }),
      attach: (renderer) => {
        const { name } = renderer as unknown as { name: string };
        log.push(`attach ${name}`);
        return () => log.push(`detach ${name}`);
      },
      onReady: () => log.push('ready'),
      onError: (error) => log.push(`error ${(error as Error).message}`),
    },
    first,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  log = [];
  attempts = [];
  canvas = { width: 1, height: 1 } as HTMLCanvasElement;
  onResize = () => undefined;
});
afterEach(() => vi.useRealTimers());

describe('V63-A1 canvas renderer lifetime', () => {
  it('resizes in place, at once, without a new renderer or another ready call', async () => {
    const renderer = start(size(200));
    await settle();
    await attempts[0]!.finish();
    log.length = 0;
    renderer.resize(size(300, 150, 2));
    renderer.resize(size(300, 150, 2));
    expect(log).toEqual(['resize 1 300x150@2']);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log).toEqual(['resize 1 300x150@2']);
    renderer.dispose();
    expect(log.slice(1)).toEqual(['detach 1', 'dispose 1']);
  });

  it('gives the canvas the CSS size before each creation', async () => {
    onResize = null;
    const renderer = start(size(200));
    await settle();
    expect(attempts[0]!.found).toBe('200x100');
    await attempts[0]!.finish();
    canvas.width = 400;
    renderer.resize(size(300));
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(attempts[1]!.found).toBe('300x100');
  });

  it('applies the newest size of a creation in progress before attaching', async () => {
    const renderer = start(size(200));
    await settle();
    renderer.resize(size(250));
    renderer.resize(size(300));
    await attempts[0]!.finish();
    expect(log).toEqual(['create 1', 'resize 1 300x100@1', 'attach 1', 'ready']);
  });

  it('does nothing when the size returns to the one being created', async () => {
    const renderer = start(size(200));
    await settle();
    renderer.resize(size(250));
    renderer.resize(size(200));
    await attempts[0]!.finish();
    expect(log).toEqual(['create 1', 'attach 1', 'ready']);
  });

  it.each([
    ['has no resize', null],
    [
      'throws in resize',
      () => {
        throw new Error('not ready');
      },
    ],
  ] as const)('recreates once sizes settle when the handle %s', async (_name, resize) => {
    onResize = resize;
    const renderer = start(size(200));
    await settle();
    await attempts[0]!.finish();
    log.length = 0;
    renderer.resize(size(250));
    await vi.advanceTimersByTimeAsync(SETTLE_MS - 1);
    renderer.resize(size(300));
    await vi.advanceTimersByTimeAsync(SETTLE_MS - 1);
    expect(log).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(log).toEqual(['detach 1', 'dispose 1', 'create 2']);
    expect(attempts[1]!.size.width).toBe(300);
    await attempts[1]!.finish();
    expect(log.slice(3)).toEqual(['attach 2', 'ready']);
  });

  it('keeps a renderer without resize when the size returns before the wait ends', async () => {
    onResize = null;
    const renderer = start(size(200));
    await settle();
    await attempts[0]!.finish();
    renderer.resize(size(300));
    renderer.resize(size(200));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log).toEqual(['create 1', 'attach 1', 'ready']);
  });

  it('resizes again when the size returns after a resize that threw', async () => {
    onResize = (next) => {
      canvas.width = next.width;
      if (next.width === 300) throw new Error('no attachment');
    };
    const renderer = start(size(200));
    await settle();
    await attempts[0]!.finish();
    log.length = 0;
    renderer.resize(size(300));
    renderer.resize(size(200));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log).toEqual(['resize 1 200x100@1']);
    expect(canvas.width).toBe(200);
  });

  it('recreates without attaching when a size changed during creation cannot be applied', async () => {
    onResize = null;
    const renderer = start(size(200));
    await settle();
    renderer.resize(size(300));
    await attempts[0]!.finish();
    expect(log).toEqual(['create 1', 'dispose 1', 'create 2']);
    expect(attempts[1]!.size.width).toBe(300);
  });

  it('reports a failure and tries again after a resize', async () => {
    const renderer = start(size(200));
    await settle();
    await attempts[0]!.fail(new Error('no adapter'));
    expect(log).toEqual(['create 1', 'error no adapter']);
    renderer.resize(size(300));
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    await attempts[1]!.finish();
    expect(log.slice(2)).toEqual(['create 2', 'attach 2', 'ready']);
  });

  it('tries again at once, unreported, when the size changed during a failing creation', async () => {
    const renderer = start(size(200));
    await settle();
    renderer.resize(size(300));
    await attempts[0]!.fail(new Error('no adapter'));
    expect(log).toEqual(['create 1', 'create 2']);
    await attempts[1]!.fail(new Error('no adapter'));
    expect(log).toEqual(['create 1', 'create 2', 'error no adapter']);
  });

  it('creates one renderer at a time per canvas, and none for a disposed owner', async () => {
    const first = start(size(200));
    await settle();
    first.dispose();
    const second = start(size(200));
    second.dispose();
    start(size(200));
    await settle();
    expect(log).toEqual(['create 1']);
    await attempts[0]!.finish();
    expect(log).toEqual(['create 1', 'dispose 1', 'create 2']);
  });

  it('ignores resizes and a pending recreation after dispose', async () => {
    onResize = null;
    const renderer = start(size(200));
    await settle();
    await attempts[0]!.finish();
    renderer.resize(size(300));
    renderer.dispose();
    renderer.resize(size(400));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log).toEqual(['create 1', 'attach 1', 'ready', 'detach 1', 'dispose 1']);
  });
});
