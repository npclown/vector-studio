import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

export const QUARTER_COLOURS = {
  red: [255, 0, 0],
  green: [0, 255, 0],
  blue: [0, 0, 255],
  white: [255, 255, 255],
};
export type QuarterColour = keyof typeof QUARTER_COLOURS;

/** A 200 x 100 PNG image asset of four colours: above left, above right, below left, below right. */
export function quarterPicture(quarters: readonly QuarterColour[]) {
  const [width, height] = [200, 100];
  const rows = Buffer.concat(
    Array.from({ length: height }, (_, y) =>
      Buffer.from([
        0,
        ...Array.from({ length: width }, (__, x) => {
          return QUARTER_COLOURS[quarters[(y < height / 2 ? 0 : 2) + (x < width / 2 ? 0 : 1)]!];
        }).flat(),
      ]),
    ),
  );
  const chunk = (type: string, body: Buffer) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(body.length);
    const data = Buffer.concat([Buffer.from(type, 'latin1'), body]);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(data));
    return Buffer.concat([size, data, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const bytes = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  const key = createHash('sha256').update(bytes).digest('hex');
  return { key, mimeType: 'image/png', width, height, data: bytes.toString('base64') } as const;
}
