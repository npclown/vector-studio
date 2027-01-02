// V-182 contract (docs/plans/viz-v182-file-previews-contract.md), V182-A1: `fit` and `beforePaint`
// of `exportPng` and `exportJpeg`, over a recording canvas.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditor, type Editor } from '../../packages/editor-core/src/index.js';
import { exportJpeg, exportPng } from '../../packages/react/src/export-image.js';
import { makeAsset } from '../support/v32-images.js';

let log: string[] = [];
let sizes: [number, number][] = [];
let scales: number[] = [];
let decodes: Record<string, unknown>[] = [];
let closed = 0;

beforeEach(() => {
  log = [];
  sizes = [];
  scales = [];
  decodes = [];
  closed = 0;
  const context = new Proxy<Record<string, unknown>>(
    {},
    {
      get: (held, name: string) =>
        held[name] ??
        ((...args: unknown[]) => {
          log.push(name);
          if (name === 'setTransform' && args[0] !== 1) scales.push(args[0] as number);
        }),
    },
  );
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(width: number, height: number) {
        sizes.push([width, height]);
      }
      getContext = () => context;
      convertToBlob = ({ type }: { type: string }) => Promise.resolve(new Blob(['x'], { type }));
    },
  );
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
      bezierCurveTo() {}
      closePath() {}
    },
  );
  vi.stubGlobal('DOMMatrix', class {});
  vi.stubGlobal('createImageBitmap', (_: Blob, options: Record<string, number>) => {
    log.push('decode');
    decodes.push(options);
    return Promise.resolve({
      width: options.resizeWidth ?? 64,
      height: options.resizeHeight ?? 32,
      close: () => (closed += 1),
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

const FIT = { width: 192, height: 128 };
function rectangle(width: number, height: number): Editor {
  const editor = createEditor();
  editor.execute({ type: 'createRectangle', frame: { x: 5, y: 7, width, height } });
  return editor;
}
function photo(side: [number, number]): Editor {
  const editor = createEditor();
  const result = editor.execute({
    type: 'insertImages',
    assets: [makeAsset(3, ...side)],
    at: { x: 0, y: 0 },
  });
  if (!result.ok) throw new Error(result.code);
  return editor;
}

describe('V182-A1 fit', () => {
  it.each([
    ['wide', 1920, 320, [192, 32], 0.1],
    ['tall', 320, 1280, [32, 128], 0.1],
    ['its own proportions', 384, 256, [192, 128], 0.5],
    ['tiny, at scale 16', 2, 1, [32, 16], 16],
    ['a side that rounds up past the limit', 187, 1, [192, 2], 192 / 187],
    ['a line of one pixel', 100_000, 1, [192, 1], 192 / 100_000],
  ])('%s', async (_, width, height, size, scale) => {
    await exportPng(rectangle(width, height), { fit: FIT });
    expect(sizes[0]).toEqual(size);
    expect(scales[0]).toBeCloseTo(scale, 12);
  });

  it('is never passed', async () => {
    for (let width = 1; width < 700; width += 3) {
      await exportPng(rectangle(width, 701 - width), { fit: FIT });
    }
    expect(Math.max(...sizes.map(([width]) => width))).toBe(192);
    expect(Math.max(...sizes.map(([, height]) => height))).toBe(128);
  });

  it('decodes an image to four times its longer side at most', async () => {
    await exportPng(photo([3000, 2000]), { fit: FIT });
    expect(decodes[0]).toMatchObject({ resizeWidth: 768, resizeHeight: 512 });
    await exportPng(photo([8000, 4000]), { fit: FIT });
    expect(decodes[1]).toMatchObject({ resizeWidth: 768, resizeHeight: 384 });
    await exportPng(photo([64, 32]), { fit: FIT });
    expect(decodes[2]).not.toHaveProperty('resizeWidth');
    await exportPng(photo([8000, 4000]), { scale: 0.01 });
    expect(decodes[3]).toMatchObject({ resizeWidth: 4096, resizeHeight: 2048 });
    expect(log.filter((name) => name === 'drawImage').length).toBeGreaterThanOrEqual(3);
  });

  it('refuses a wrong side, a scale beside it and too many pixels', async () => {
    for (const side of [0, -1, 1.5, NaN, Infinity, 16_385]) {
      await expect(exportPng(rectangle(9, 9), { fit: { ...FIT, width: side } })).rejects.toThrow(
        RangeError,
      );
      await expect(exportJpeg(rectangle(9, 9), { fit: { ...FIT, height: side } })).rejects.toThrow(
        RangeError,
      );
    }
    await expect(exportPng(rectangle(9, 9), { fit: FIT, scale: 1 })).rejects.toThrow(RangeError);
    const large = { width: 16_384, height: 16_384 };
    await expect(exportPng(rectangle(9000, 9000), { fit: large })).rejects.toThrow(/2\^27/);
  });
});

describe('V182-A1 beforePaint', () => {
  it('runs once after the decodes and before the first paint call', async () => {
    const beforePaint = () => Promise.resolve(void log.push('before'));
    await exportPng(photo([64, 32]), { beforePaint });
    expect(log.slice(0, 2)).toEqual(['decode', 'before']);
    expect(log.filter((name) => name === 'before')).toHaveLength(1);
    expect(log.length).toBeGreaterThan(2);
  });

  it('leaves the images to a later task than the call', async () => {
    const read = vi.spyOn(globalThis, 'atob');
    const done = exportPng(photo([64, 32]), { beforePaint: () => Promise.resolve() });
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
    expect(read).not.toHaveBeenCalled();
    await done;
    expect(read).toHaveBeenCalled();
    read.mockRestore();
  });

  it('ends the export when it rejects, and releases the images', async () => {
    const beforePaint = () => Promise.reject(new Error('no time'));
    await expect(exportPng(photo([64, 32]), { beforePaint })).rejects.toThrow('no time');
    expect(log).toEqual(['decode']);
    expect(closed).toBe(1);
  });

  it('is not called where nothing draws', async () => {
    const beforePaint = vi.fn(() => Promise.resolve());
    expect(await exportPng(createEditor(), { beforePaint })).toBeNull();
    expect(beforePaint).not.toHaveBeenCalled();
  });

  it('draws the document as it was at the call', async () => {
    const editor = rectangle(100, 50);
    const done = exportPng(editor, {
      beforePaint: () => {
        editor.execute({ type: 'createRectangle', frame: { x: 0, y: 0, width: 900, height: 900 } });
        return Promise.resolve();
      },
    });
    await done;
    expect(sizes).toEqual([[100, 50]]);
  });
});
