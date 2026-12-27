import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * The entries of the profile's WebGPU shader cache and their bytes, from the header of its index
 * (Chromium's `IndexHeader`, net/disk_cache/blockfile/disk_format.h), or null without one.
 */
export function shaderCache(profile) {
  const file = path.join(profile, 'Default', 'DawnWebGPUCache', 'index');
  if (!existsSync(file)) return null;
  const header = readFileSync(file);
  if (header.readUInt32LE(0) !== 0xc103cac3) return null;
  return { entries: header.readInt32LE(8), bytes: Number(header.readBigInt64LE(48)) };
}
