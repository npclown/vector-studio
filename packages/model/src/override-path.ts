// V122-K1: a key of an instance's `textOverrides` or `overrides` is one node ID, or a path of
// node IDs joined by U+0000, which no ID holds.

const SEPARATOR = '\u0000';

/** The most IDs one override key holds (V122-K1). */
export const MAX_OVERRIDE_PATH = 16;

/**
 * The override key that names a layer inside nested instances (V122-K1): every ID but the last
 * names an instance, the first in the holder's component, each next one in the component that the
 * instance before it shows; the last names the layer. One ID gives the plain key of today.
 */
export function overridePath(ids: readonly string[]): string {
  return ids.join(SEPARATOR);
}

/** The IDs of an override key, one for a key that is no path (V122-K1). */
export function splitOverridePath(key: string): readonly string[] {
  return key.split(SEPARATOR);
}

/** Whether a key is a path: it names a layer inside a nested instance. */
export function isOverridePath(key: string): boolean {
  return key.includes(SEPARATOR);
}

/** K3: whether a path key has 2 to 16 IDs, none of them empty. */
export function isOverridePathForm(key: string): boolean {
  const ids = splitOverridePath(key);
  return ids.length >= 2 && ids.length <= MAX_OVERRIDE_PATH && !ids.includes('');
}
