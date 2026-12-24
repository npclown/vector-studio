import { cssFamily, foldName } from './font-model.js';

// V-69 contract (docs/plans/viz-v69-font-list-contract.md), V69-F2 and F4: what the browser says
// about fonts. Called from event handlers and effects; only the test `createCanDraw` returns may run
// while rendering, since it always gives the same answer.

const SAMPLE = 'mmmmmmmmmmlliWQ@&029';

/** `FontFace.family` may come back as the quoted CSS string it was declared with. */
const unquote = (family: string) => family.replace(/^(["'])(.*)\1$/u, '$2');

/** The families of the page's web fonts that have loaded. */
export function webFamilies(document: Document): string[] {
  const families: string[] = [];
  document.fonts?.forEach((face) => {
    if (face.status === 'loaded') families.push(unquote(face.family));
  });
  return families;
}

/**
 * A test for whether the browser draws a family itself: its text is not as wide as the fallback's
 * for `monospace` or for `serif`. One generic would miss the family that it stands for. The answers
 * are kept for the life of the test.
 */
export function createCanDraw(document: Document): (family: string) => boolean {
  const context = document.createElement('canvas').getContext('2d');
  if (context === null) return () => false;
  const width = (font: string) => {
    context.font = `72px ${font}`;
    return context.measureText(SAMPLE).width;
  };
  const generics = ['monospace', 'serif'].map((name) => ({ name, width: width(name) }));
  const known = new Map<string, boolean>();
  return (family) => {
    const key = foldName(family);
    let drawn = known.get(key);
    if (drawn === undefined) {
      const quoted = cssFamily(family);
      drawn = generics.some((generic) => width(`${quoted}, ${generic.name}`) !== generic.width);
      known.set(key, drawn);
    }
    return drawn;
  };
}

type FontWindow = Readonly<{
  queryLocalFonts?: () => Promise<readonly Readonly<{ family: string }>[]>;
}>;

/** Whether the browser can list the installed fonts (Chromium). */
export const canListInstalled = (): boolean =>
  typeof (globalThis as FontWindow).queryLocalFonts === 'function';

let installed: readonly string[] | null = null;

/** The installed families, once `loadInstalled` got them; kept for the life of the page. */
export const installedFamilies = (): readonly string[] | null => installed;

type LoadResult = 'loaded' | 'blocked' | 'failed';
let pending: Promise<LoadResult> | null = null;

/** Asks the browser for the installed families, once at a time; it may ask the user first. */
export function loadInstalled(): Promise<LoadResult> {
  pending ??= askInstalled().finally(() => {
    pending = null;
  });
  return pending;
}

async function askInstalled(): Promise<LoadResult> {
  try {
    const fonts = await (globalThis as FontWindow).queryLocalFonts!();
    if (fonts.length === 0) return 'failed';
    installed = [...new Set(fonts.map((font) => font.family))];
    return 'loaded';
  } catch (error) {
    return error instanceof DOMException && error.name === 'NotAllowedError' ? 'blocked' : 'failed';
  }
}

/** Whether the user allowed the list earlier; false where the browser cannot say. */
export async function installedAllowed(): Promise<boolean> {
  try {
    const name = 'local-fonts' as PermissionName;
    return (await navigator.permissions.query({ name })).state === 'granted';
  } catch {
    return false;
  }
}
