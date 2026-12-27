import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import type { DocumentV8, ImageAdjust, ImagePaint } from '@vector-studio/model';
import type { AssetInput } from './v32-images.js';
import { build, instance, symbol } from './v122-nested.js';
import { box, fill, pathSpec, valid } from './v129-documents.js';

// V-134 (docs/plans/viz-v134-image-adjustments-contract.md): the fixture image of section 9, the
// mixed sets of values, and documents with an adjusted image in each place a document stores one.

export const ADJUST_KEYS = [
  'exposure',
  'contrast',
  'saturation',
  'temperature',
  'tint',
  'highlights',
  'shadows',
] as const satisfies readonly (keyof ImageAdjust)[];

/** The mixed sets M1 to M3 of section 9. */
export const MIXED = {
  M1: { exposure: 0.25, contrast: 0.3, saturation: -0.4 },
  M2: { temperature: 0.6, tint: -0.5, highlights: 0.5, shadows: -0.5 },
  M3: {
    exposure: -0.3,
    contrast: 0.5,
    saturation: 0.5,
    temperature: -0.4,
    tint: 0.3,
    highlights: -0.6,
    shadows: 0.6,
  },
} as const satisfies Readonly<Record<string, ImageAdjust>>;

type Rgba = readonly [number, number, number, number];

export const SQUARE = 16;
export const SIDE = 128;
const GREYS = [32, 64, 96, 128, 160, 192, 224];
/** The squares in rows of eight, straight RGBA8; the rest of the image repeats them. */
export const SQUARES: readonly Rgba[] = [
  [0, 0, 0, 255],
  [255, 255, 255, 255],
  [255, 0, 0, 255],
  [0, 255, 0, 255],
  [0, 0, 255, 255],
  [255, 255, 0, 255],
  [0, 255, 255, 255],
  [255, 0, 255, 255],
  ...GREYS.map((grey): Rgba => [grey, grey, grey, 255]),
  [0, 0, 0, 0],
  [40, 120, 200, 255],
  [200, 120, 40, 255],
  [120, 200, 40, 255],
  [120, 40, 200, 255],
  // Channels in multiples of 5: at alpha 153 and 51 their premultiplied numbers are whole.
  [200, 100, 50, 153],
  [50, 150, 250, 153],
  [255, 255, 255, 153],
  [100, 200, 100, 153],
  [200, 100, 50, 51],
  [50, 150, 250, 51],
  [255, 255, 255, 51],
  [150, 50, 200, 51],
];

/** The square at image pixel `(x, y)`. */
export const squareAt = (x: number, y: number): Rgba =>
  SQUARES[(Math.floor(y / SQUARE) * (SIDE / SQUARE) + Math.floor(x / SQUARE)) % SQUARES.length]!;

/** The fixture image's straight RGBA8 pixels. */
export function squaresImage(): Uint8Array {
  const pixels = new Uint8Array(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y += 1) {
    for (let x = 0; x < SIDE; x += 1) pixels.set(squareAt(x, y), (y * SIDE + x) * 4);
  }
  return pixels;
}

/** The fixture image as a PNG file, for documents. */
export function squaresAsset(): AssetInput {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIDE, 0);
  header.writeUInt32BE(SIDE, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const pixels = squaresImage();
  const rows = Array.from({ length: SIDE }, (_, y) =>
    Buffer.concat([Buffer.of(0), pixels.subarray(y * SIDE * 4, (y + 1) * SIDE * 4)]),
  );
  const bytes = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return {
    key: createHash('sha256').update(bytes).digest('hex'),
    mimeType: 'image/png',
    width: SIDE,
    height: SIDE,
    data: bytes.toString('base64'),
  };
}

/** A JPEG's header of the fixture image's size, for tests whose decoder is a stand-in. */
export function squaresJpegHeader(): AssetInput {
  const bytes = Buffer.from([
    ...[0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, SIDE, 0, SIDE, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0],
    ...[0xff, 0xda, 0, 12, 3, 1, 0, 2, 0, 3, 0, 0, 63, 0, 0xff, 0xd9],
  ]);
  return {
    key: createHash('sha256').update(bytes).digest('hex'),
    mimeType: 'image/jpeg',
    width: SIDE,
    height: SIDE,
    data: bytes.toString('base64'),
  };
}

const { key: KEY, ...ASSET } = squaresAsset();
export const imagePaint = (adjust?: ImageAdjust, more: Partial<ImagePaint> = {}): ImagePaint => ({
  kind: 'image',
  image: KEY,
  scaleMode: 'fill',
  scale: 1,
  ...more,
  ...(adjust === undefined ? {} : { adjust }),
});

type Spec = Parameters<typeof build>[0][string];

const built = (page: Record<string, Spec>): DocumentV8 =>
  valid({ ...build(page), images: { [KEY]: ASSET } });

/** Each place of V134-S3: a document whose only image paint there is `paint`. */
export const PLACES: Readonly<Record<string, (paint: ImagePaint) => DocumentV8>> = {
  'a fill': (paint) => built({ a: { fills: [{ ...fill(1), paint }] } }),
  'a lower fill': (paint) => built({ a: { fills: [{ ...fill(1), paint }, fill(1)] } }),
  "an override's fill": (paint) =>
    built({
      card: symbol({ inner: box(0, 0, 40, 40) }, box(0, 0, 100, 50)),
      copy: instance('card', {
        ...box(200, 0, 100, 50),
        overrides: { inner: { fills: [{ ...fill(1), paint }] } },
      }),
    }),
};

/** Adjusted images in every place, for the committed fixture and the check with an older build. */
export function pageDocument(): DocumentV8 {
  const page: Record<string, Spec> = {};
  Object.entries(MIXED).forEach(([name, adjust], row) => {
    const at = (x: number, more: object = {}) => ({ ...box(x, 160 * row, 128, 128), ...more });
    const image = (more: Partial<ImagePaint> = {}) => [
      { ...fill(1), paint: imagePaint(adjust, more) },
    ];
    page[`${name}-plain`] = at(0, { fills: [{ ...fill(1), paint: imagePaint() }] });
    page[`${name}-fill`] = at(160, { fills: image() });
    page[`${name}-tile`] = at(320, { fills: image({ scaleMode: 'tile', scale: 0.5 }) });
    page[`${name}-crop`] = at(480, {
      rotation: 0.3,
      fills: image({ flipX: true, crop: { x: 0.3, y: 0.5, zoom: 2 } }),
    });
    page[`${name}-path`] = pathSpec(at(640, { fills: [...image(), fill(1, { opacity: 0.2 })] }));
    page[`${name}-card`] = symbol({ [`${name}-inner`]: box(0, 0, 100, 100) }, at(800));
    page[`${name}-copy`] = instance(`${name}-card`, {
      ...at(960),
      overrides: { [`${name}-inner`]: { fills: image() } },
    });
  });
  return built(page);
}
