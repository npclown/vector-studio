import { createHash } from 'node:crypto';
import {
  parseEnvelope,
  serializeEnvelope,
  type DocumentV8,
  type ImageAsset,
  type PersistenceEnvelope,
} from '@vector-studio/model';

// V-179 (docs/plans/viz-v179-stored-images-contract.md): envelopes with images for the unit tests.

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A PNG asset of about `bytes` bytes, told apart by `seed`, with its key. */
export function image(seed: number, bytes = 32): readonly [string, ImageAsset] {
  const content = Buffer.alloc(Math.max(bytes, 16), seed % 251);
  content.set(PNG);
  content.writeUInt32BE(seed, 8);
  const key = createHash('sha256').update(content).digest('hex');
  return [key, { mimeType: 'image/png', width: 64, height: 32, data: content.toString('base64') }];
}

export type Images = readonly (readonly [string, ImageAsset])[];

/**
 * A valid envelope with one image layer for each of `images`, and a table entry without a layer
 * for each of `unused`. `name` names the page.
 */
export function withImages(
  images: Images,
  { name = 'Page 1', unused = [] }: { name?: string; unused?: Images } = {},
): PersistenceEnvelope {
  const layers = images.map(([key], index) => ({
    id: `n${index}`,
    name: 'Image',
    parent: 'page',
    frame: { x: index * 10, y: 0, width: 8, height: 4 },
    rotation: 0,
    constraints: { horizontal: 'start', vertical: 'start' },
    opacity: 1,
    visible: true,
    blendMode: 'normal',
    effects: [],
    type: 'rectangle',
    fills: [
      {
        paint: { kind: 'image', image: key, scaleMode: 'fill', scale: 1 },
        visible: true,
        opacity: 1,
        blendMode: 'normal',
      },
    ],
    stroke: null,
    cornerRadii: [0, 0, 0, 0],
  }));
  const table = [...images, ...unused];
  const document = {
    schemaVersion: 8,
    id: 'doc',
    pages: [{ id: 'page', name, children: layers.map(({ id }) => id) }],
    nodes: Object.fromEntries(layers.map((layer) => [layer.id, layer])),
    ...(table.length === 0 ? {} : { images: Object.fromEntries(table) }),
  } as unknown as DocumentV8;
  const parsed = parseEnvelope(serializeEnvelope({ document, lastOpenPageId: 'page' }));
  if (!parsed.ok) throw new Error(`${parsed.code} at ${parsed.path}`);
  return parsed.envelope;
}
