import type { ImageAsset } from '@vector-studio/model';

// V-179 contract, sections 2 and 4: how the images of a split entry lie in the object store
// `envelopes` beside it, one value under an array key each. The requests below are made inside the
// transaction of the caller, together with the one that puts or deletes the entry (S4).

/** V179-S3: the key of the image `hash` of a file. */
export const imageKey = (file: string, hash: string): string[] => ['image', file, hash];

/** The hash of an image key of the file, or null for any other key. */
function hashIn(file: string, key: IDBValidKey): string | null {
  if (!Array.isArray(key) || key.length !== 3 || key[0] !== 'image' || key[1] !== file) return null;
  const hash: unknown = key[2];
  return typeof hash === 'string' ? hash : null;
}

/**
 * V179-P3: makes the file's stored images those of `images`, where `keys` are the keys of the
 * object store: puts each one that is absent, or with `every` all of them, and deletes each one
 * that `images` does not name. A stored image is not read or compared.
 */
export function storeImages(
  entries: IDBObjectStore,
  file: string,
  keys: readonly IDBValidKey[],
  images: Readonly<Record<string, ImageAsset>>,
  every = false,
): void {
  const stored = new Set(keys.map((key) => hashIn(file, key)).filter((hash) => hash !== null));
  for (const [hash, asset] of Object.entries(images)) {
    if (every || !stored.has(hash)) entries.put(asset, imageKey(file, hash));
  }
  for (const hash of stored) {
    if (!Object.hasOwn(images, hash)) entries.delete(imageKey(file, hash));
  }
}

/** V179-P5, P6: deletes every stored image of the file. */
export function deleteImages(
  entries: IDBObjectStore,
  file: string,
  keys: readonly IDBValidKey[],
): void {
  storeImages(entries, file, keys, {});
}
