// V-72 contract (docs/plans/viz-v72-export-formats-contract.md), V72-B2: a ZIP file of stored
// (uncompressed) entries, since the exports inside are mostly compressed already.

const MAX_ENTRIES = 0xffff;
const MAX_SIZE = 0xffffffff;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Little-endian fields of 2 or 4 bytes. */
function fields(...values: readonly (readonly [size: 2 | 4, value: number])[]) {
  const bytes = new Uint8Array(values.reduce((sum, [size]) => sum + size, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const [size, value] of values) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return bytes;
}

/**
 * A ZIP of `files`, all dated `at` in local time. Rejects with a `RangeError` over 65,535 files
 * or 4 GiB, which need another version of the format.
 */
export async function writeZip(
  files: readonly Readonly<{ name: string; blob: Blob }>[],
  at: Date,
): Promise<Blob> {
  if (files.length > MAX_ENTRIES) throw new RangeError(`a ZIP cannot hold ${files.length} files`);
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  // The format's first year is 1980.
  const year = Math.min(127, Math.max(0, at.getFullYear() - 1980));
  const date = (year << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const encoder = new TextEncoder();
  const body: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let directorySize = 0;
  for (const { name, blob } of files) {
    const encoded = encoder.encode(name);
    const start = offset;
    offset += 30 + encoded.length + blob.size;
    if (offset > MAX_SIZE) throw new RangeError('a ZIP cannot hold over 4 GiB');
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    // Version 2.0, UTF-8 names (flag bit 11), stored, then the time, checksum and sizes.
    const common = [
      [2, 20],
      [2, 0x0800],
      [2, 0],
      [2, time],
      [2, date],
      [4, crc],
      [4, blob.size],
      [4, blob.size],
      [2, encoded.length],
      [2, 0],
    ] as const;
    body.push(fields([4, 0x04034b50], ...common), encoded, blob);
    directory.push(
      fields([4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, start]),
      encoded,
    );
    directorySize += 46 + encoded.length;
  }
  if (offset + directorySize > MAX_SIZE) throw new RangeError('a ZIP cannot hold over 4 GiB');
  const end = fields(
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, files.length],
    [2, files.length],
    [4, directorySize],
    [4, offset],
    [2, 0],
  );
  return new Blob([...body, ...directory, end], { type: 'application/zip' });
}
