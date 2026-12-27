// V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md), unit U2: the filters of the
// SVG (A07), and the painter's adjusted copies with their cache and the PDF's images (the unit half
// of A06). The pixels a browser draws are in tests/v30-export/v134-adjust.spec.ts.
import { inflateSync } from 'node:zlib';
import { adjustColor, imageAdjustCoefficients } from '@vector-studio/contracts';
import type { ImageAdjust } from '@vector-studio/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  svgToFragment,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { exportPng } from '../../packages/react/src/export-image.js';
import { exportPdf } from '../../packages/react/src/export-pdf.js';
import { parseSvg } from '../support/svg-parse.js';
import {
  ADJUST_KEYS,
  MIXED,
  SIDE,
  squaresAsset,
  squaresImage,
  squaresJpegHeader,
} from '../support/v134-adjust.js';

function ok(target: Editor, command: Command): string {
  const result = target.execute(command);
  expect(result.ok ? '' : `${result.code} ${result.path ?? ''}`, command.type).toBe('');
  return result.ok ? (result.ids[0] ?? '') : '';
}

const editor = () => createEditor({ ids: createCounterIdSource('n') });

type Options = Readonly<{
  adjust?: ImageAdjust;
  scaleMode?: 'fill' | 'stretch' | 'tile';
  asset?: ReturnType<typeof squaresAsset>;
}>;
let column = 0;
/** One more layer that shows the fixture image, right of the ones before; returns its id. */
function image(
  target: Editor,
  { adjust, scaleMode = 'stretch', asset = squaresAsset() }: Options = {},
): string {
  const id = ok(target, {
    type: 'createRectangle',
    frame: { x: 200 * column++, y: 0, width: 100, height: 50 },
    fill: { r: 1, g: 1, b: 1, a: 1 },
    stroke: null,
  });
  ok(target, { type: 'setImageFill', ids: [id], asset, scaleMode });
  if (adjust !== undefined) ok(target, { type: 'setImagePaint', ids: [id], adjust });
  return id;
}
beforeEach(() => {
  column = 0;
});

describe('V134-A07 SVG', () => {
  const svgOf = (target: Editor) => {
    const text = target.query({ type: 'exportSvg' })!;
    const elements = parseSvg(text);
    const ids = elements.flatMap(({ attributes }) => attributes.id ?? []);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [, id] of text.matchAll(/(?:url\(#|href="#)([^")]+)/g)) expect(ids).toContain(id);
    return { text, elements };
  };
  const named = (elements: ReturnType<typeof parseSvg>, name: string) =>
    elements.filter((element) => element.name === name);

  it('writes the three primitives with their numbers, for the original image', () => {
    const target = editor();
    image(target, { adjust: MIXED.M3 });
    const { text, elements } = svgOf(target);
    // exposure -0.3, contrast 0.5, saturation 0.5, temperature -0.4, tint 0.3, highlights -0.6,
    // shadows 0.6: 2^-0.3 = 0.8122524, times 1.5 = 1.2183786, times 0.9, 0.925 and 1.1.
    expect(/<filter .*?<\/filter>/.exec(text)![0].replace(/ id="f\d+"/, '')).toBe(
      '<filter x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">' +
        '<feComponentTransfer>' +
        '<feFuncR type="linear" slope="1.09654" intercept="-0.25"/>' +
        '<feFuncG type="linear" slope="1.127" intercept="-0.25"/>' +
        '<feFuncB type="linear" slope="1.34022" intercept="-0.25"/>' +
        '</feComponentTransfer>' +
        '<feColorMatrix type="matrix" values="1.3935 -0.3575 -0.036 0 0 -0.1065 1.1425 -0.036 0 0 -0.1065 -0.3575 1.464 0 0 0 0 0 1 0"/>' +
        '<feComponentTransfer>' +
        '<feFuncR type="table" tableValues="0 0.325 0.5 0.675 1"/>' +
        '<feFuncG type="table" tableValues="0 0.325 0.5 0.675 1"/>' +
        '<feFuncB type="table" tableValues="0 0.325 0.5 0.675 1"/>' +
        '</feComponentTransfer>' +
        '</filter>',
    );
    const [shown] = named(elements, 'image');
    expect(shown!.attributes.href).toBe(`data:image/png;base64,${squaresAsset().data}`);
    expect(shown!.attributes.filter).toBeUndefined();
  });

  it('writes all three primitives for each value alone', () => {
    for (const key of ADJUST_KEYS) {
      const target = editor();
      image(target, { adjust: { [key]: 1 } });
      const names = svgOf(target).elements.map(({ name }) => name);
      expect(names.filter((name) => /^fe(Component|Color)/.test(name))).toEqual([
        'feComponentTransfer',
        'feColorMatrix',
        'feComponentTransfer',
      ]);
    }
  });

  it('names the filter on the `<use>` in a clip group and in a pattern, one for equal values', () => {
    const target = editor();
    image(target, { adjust: MIXED.M1 });
    image(target, { adjust: MIXED.M1, scaleMode: 'tile' });
    image(target, { adjust: MIXED.M2 });
    image(target);
    const { text, elements } = svgOf(target);
    expect(named(elements, 'image')).toHaveLength(1);
    const filters = named(elements, 'filter').map(({ attributes }) => `url(#${attributes.id})`);
    expect(filters).toHaveLength(2);
    expect(named(elements, 'use').map(({ attributes }) => attributes.filter)).toEqual([
      // The pattern is in `<defs>`, before the shapes.
      filters[0],
      filters[0],
      filters[1],
      undefined,
    ]);
    expect(text).toMatch(/<pattern [^>]*><use [^>]*filter="url\(#f\d+\)"\/><\/pattern>/);
    expect(text).toMatch(/<g clip-path="[^"]+"><use [^>]*transform="[^"]+" filter="url\(#f\d+\)"/);
  });

  it('writes nothing for an image without values', () => {
    const target = editor();
    image(target);
    image(target, { scaleMode: 'tile' });
    expect(svgOf(target).text).not.toMatch(/filter/);
  });

  it('is pasted back without the image, as before (X3)', () => {
    const target = editor();
    image(target, { adjust: MIXED.M1 });
    ok(target, {
      type: 'createRectangle',
      frame: { x: 0, y: 100, width: 10, height: 10 },
      fill: { r: 1, g: 0, b: 0, a: 1 },
      stroke: null,
    });
    const result = svgToFragment(svgOf(target).text);
    if (!result.ok) throw new Error(result.code);
    expect(result.skipped).toEqual(['filter', 'image']);
    // The rectangle came, so the fragment is the drawing's.
    expect(result.fragment).toMatch(/"type":\s*"path"/);
    expect(result.fragment).not.toMatch(/"kind":\s*"image"/);
  });
});

/** A canvas whose pixels are the fixture image's until others are put, and what was drawn. */
class FakeCanvas {
  static made: FakeCanvas[] = [];
  /** What each `drawImage` and `createPattern` drew, but for the first draw into a copy. */
  static drawn: unknown[] = [];
  static most = 0;
  put: Uint8ClampedArray | null = null;
  constructor(
    public width: number,
    public height: number,
  ) {
    FakeCanvas.made.push(this);
  }
  static copies = () => FakeCanvas.made.filter(({ put }) => put !== null);
  static alive = () => FakeCanvas.copies().filter(({ width }) => width > 0);
  getContext() {
    const draw = (source: unknown) => void FakeCanvas.drawn.push(source);
    const held: Record<string, unknown> = {
      filter: 'none',
      drawImage: (source: unknown) => {
        draw(source);
        // A drawn copy hands its pixels on, as in the PDF's own surface.
        if (source instanceof FakeCanvas) this.shown = source.put;
      },
      createPattern: (source: unknown) => {
        draw(source);
        return { setTransform: () => undefined };
      },
      getImageData: (_x: number, _y: number, width: number, height: number) => ({
        width,
        height,
        data:
          this.shown ??
          Uint8ClampedArray.from(
            width === SIDE && height === SIDE ? squaresImage() : new Uint8Array(4 * width * height),
          ),
      }),
      putImageData: ({ data }: { data: Uint8ClampedArray }) => {
        this.put = data;
        FakeCanvas.most = Math.max(FakeCanvas.most, FakeCanvas.alive().length);
      },
    };
    return new Proxy(held, { get: (of, name: string) => of[name] ?? (() => undefined) });
  }
  shown: Uint8ClampedArray | null = null;
  convertToBlob({ type }: { type: string }) {
    return Promise.resolve(new Blob(['x'], { type }));
  }
}

/** The pixels of the fixture image with `adjust`, straight RGBA8. */
function adjusted(adjust: ImageAdjust): Uint8ClampedArray {
  const coefficients = imageAdjustCoefficients(adjust);
  const out = Uint8ClampedArray.from(squaresImage());
  for (let at = 0; at < out.length; at += 4) {
    const color = adjustColor(
      [out[at]! / 255, out[at + 1]! / 255, out[at + 2]! / 255],
      coefficients,
    );
    out.set(
      color.map((lane) => lane * 255),
      at,
    );
  }
  return out;
}

describe('V134-A06 adjusted copies', () => {
  let aliveAtDecode: number[] = [];
  let bitmaps: { width: number; height: number; close(): void }[] = [];
  beforeEach(() => {
    FakeCanvas.made = [];
    FakeCanvas.drawn = [];
    FakeCanvas.most = 0;
    bitmaps = [];
    aliveAtDecode = [];
    vi.stubGlobal('OffscreenCanvas', FakeCanvas);
    vi.stubGlobal('DOMMatrix', class {});
    vi.stubGlobal(
      'Path2D',
      class {
        moveTo() {}
        lineTo() {}
        closePath() {}
      },
    );
    vi.stubGlobal('createImageBitmap', () => {
      const bitmap = { width: SIDE, height: SIDE, close: () => undefined };
      bitmaps.push(bitmap);
      aliveAtDecode.push(FakeCanvas.alive().length);
      return Promise.resolve(bitmap);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  /** The adjusted copies in the order they were drawn, by their number of making. */
  const order = () => {
    const copies = FakeCanvas.copies();
    return FakeCanvas.drawn.flatMap((source) => {
      const index = copies.indexOf(source as FakeCanvas);
      return index < 0 ? [] : [index];
    });
  };

  it('draws a copy with the rule applied to every pixel, and the image itself without values', async () => {
    const target = editor();
    image(target, { adjust: MIXED.M1 });
    image(target, { adjust: MIXED.M2, scaleMode: 'tile' });
    image(target);
    await exportPng(target);
    const copies = FakeCanvas.copies();
    expect(copies).toHaveLength(2);
    expect(Buffer.compare(Buffer.from(copies[0]!.put!), Buffer.from(adjusted(MIXED.M1)))).toBe(0);
    expect(Buffer.compare(Buffer.from(copies[1]!.put!), Buffer.from(adjusted(MIXED.M2)))).toBe(0);
    expect(order()).toEqual([0, 1]);
    // Twice to make the copies, and once for the layer without values.
    expect(FakeCanvas.drawn.filter((source) => source === bitmaps[0])).toHaveLength(3);
  });

  it('makes no copy without values', async () => {
    const target = editor();
    image(target);
    await exportPng(target);
    expect(FakeCanvas.copies()).toEqual([]);
  });

  it('keeps at most four copies, drops the least recently drawn and releases all at the end', async () => {
    const target = editor();
    const [a, b, c, d, e, f] = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6];
    // `a` is drawn again before `e` needs room, so `b` goes; then `f` takes the place of `c`.
    for (const exposure of [a, b, c, d, a, e, a, f, d, b]) {
      image(target, { adjust: { exposure } });
    }
    await exportPng(target);
    expect(order()).toEqual([0, 1, 2, 3, 0, 4, 0, 5, 3, 6]);
    expect(FakeCanvas.most).toBe(4);
    expect(FakeCanvas.alive()).toEqual([]);
  });

  it('shares a copy with the inner painter of an effect layer', async () => {
    const target = editor();
    image(target, { adjust: MIXED.M1 });
    const shadowed = image(target, { adjust: MIXED.M1 });
    ok(target, { type: 'addEffect', ids: [shadowed], kind: 'dropShadow' });
    image(target, { adjust: MIXED.M1 });
    await exportPng(target);
    expect(order()).toEqual([0, 0, 0]);
  });

  it('releases the copies when the export fails', async () => {
    const target = editor();
    image(target, { adjust: MIXED.M1 });
    image(target, { adjust: MIXED.M2 });
    vi.stubGlobal(
      'OffscreenCanvas',
      class extends FakeCanvas {
        override getContext() {
          if (FakeCanvas.copies().length === 1) throw new Error('no memory');
          return super.getContext();
        }
      },
    );
    await expect(exportPng(target)).rejects.toThrow('no memory');
    expect(FakeCanvas.copies()).toHaveLength(1);
    expect(FakeCanvas.alive()).toEqual([]);
  });

  /** The dictionary and bytes of each colour image of a PDF. */
  const imagesOf = async (blob: Blob) => {
    const file = Buffer.from(await blob.arrayBuffer());
    const raw = file.toString('latin1');
    return [...raw.matchAll(/<<([^\n]*\/Subtype \/Image[^\n]*\/DeviceRGB[^\n]*)>>\nstream\n/g)].map(
      (match) => {
        const from = match.index + match[0].length;
        const length = Number(/\/Length (\d+)/.exec(match[1]!)![1]);
        return { head: match[1]!, data: file.subarray(from, from + length) };
      },
    );
  };

  it('writes one PDF image for each pair of image and values, over the pages', async () => {
    const target = editor();
    const pages = [
      [image(target, { adjust: MIXED.M1 }), image(target)],
      [image(target, { adjust: MIXED.M2 }), image(target, { adjust: MIXED.M1 }), image(target)],
    ];
    const blob = (await exportPdf(target, { pages }))!;
    const images = await imagesOf(blob);
    expect(images).toHaveLength(3);
    // The colours of the painted pixels; a transparent pixel takes a neighbour's (V72-P3).
    const own = squaresImage();
    const colors = (pixels: ArrayLike<number>, lanes: number) =>
      Array.from({ length: SIDE * SIDE }, (_, at) =>
        own[at * 4 + 3] === 0 ? '' : [0, 1, 2].map((lane) => pixels[at * lanes + lane]).join(),
      );
    [adjusted(MIXED.M1), own, adjusted(MIXED.M2)].forEach((expected, index) => {
      expect(colors(inflateSync(images[index]!.data), 3)).toEqual(colors(expected, 4));
    });
    // Each page has its own copies, released before the next page's images decode.
    expect(aliveAtDecode).toEqual([0, 0]);
    expect(FakeCanvas.alive()).toEqual([]);
  });

  it("shares a page's copies with the pictures of the PDF", async () => {
    const target = editor();
    image(target, { adjust: MIXED.M1 });
    // A repeating image is a picture of the node (V72-P2).
    const tiled = image(target, { adjust: MIXED.M1, scaleMode: 'tile' });
    ok(target, { type: 'setImagePaint', ids: [tiled], scale: 0.25 });
    await exportPdf(target);
    expect(order()).toEqual([0, 0]);
  });

  it('writes the adjusted copy of a JPEG as a JPEG', async () => {
    const target = editor();
    image(target, { adjust: MIXED.M1, asset: squaresJpegHeader() });
    const [only, ...others] = await imagesOf((await exportPdf(target))!);
    expect(others).toEqual([]);
    expect(only!.head).toContain('/DCTDecode');
    expect(order()).toEqual([0]);
  });
});
