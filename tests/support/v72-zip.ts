import { crc32 } from 'node:zlib';

/** The entries of a ZIP of stored files, read from its directory, with every field checked. */
export function readZip(file: Buffer): { name: string; data: Buffer; date: number }[] {
  const check = (actual: unknown, expected: unknown, what: string) => {
    if (actual !== expected)
      throw new Error(`ZIP ${what}: ${String(actual)}, not ${String(expected)}`);
  };
  const end = file.length - 22;
  check(file.readUInt32LE(end), 0x06054b50, 'end record');
  const count = file.readUInt16LE(end + 10);
  check(file.readUInt16LE(end + 8), count, 'count');
  let at = file.readUInt32LE(end + 16);
  check(at + file.readUInt32LE(end + 12), end, 'directory size');
  const out: { name: string; data: Buffer; date: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    check(file.readUInt32LE(at), 0x02014b50, 'directory entry');
    const nameLength = file.readUInt16LE(at + 28);
    const size = file.readUInt32LE(at + 24);
    const local = file.readUInt32LE(at + 42);
    check(file.readUInt32LE(local), 0x04034b50, 'local entry');
    // Version to the extra field's length are the same in both places.
    check(
      file.subarray(at + 6, at + 32).equals(file.subarray(local + 4, local + 30)),
      true,
      'headers alike',
    );
    check(file.readUInt16LE(at + 8), 0x0800, 'UTF-8 flag');
    const name = file.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    check(file.subarray(local + 30, local + 30 + nameLength).toString('utf8'), name, 'name');
    const data = file.subarray(local + 30 + nameLength, local + 30 + nameLength + size);
    check(crc32(data), file.readUInt32LE(at + 16), 'checksum');
    out.push({ name, data, date: file.readUInt16LE(at + 14) });
    at += 46 + nameLength;
  }
  check(at, end, 'directory end');
  return out;
}
