import type { DocumentV8 } from '@vector-studio/react';

// V-69 contract (docs/plans/viz-v69-font-list-contract.md): what the Font family field lists and
// what a typed text means. Pure; `font-access.ts` reads the browser.

/** Common families by platform; each is listed only where the browser can draw it (V69-F2). */
export const COMMON_FAMILIES: readonly string[] = Object.freeze([
  // Windows
  'Arial',
  'Arial Black',
  'Bahnschrift',
  'Calibri',
  'Cambria',
  'Candara',
  'Comic Sans MS',
  'Consolas',
  'Constantia',
  'Corbel',
  'Courier New',
  'Franklin Gothic Medium',
  'Gabriola',
  'Georgia',
  'Impact',
  'Lucida Console',
  'Lucida Sans Unicode',
  'Palatino Linotype',
  'Segoe Print',
  'Segoe Script',
  'Segoe UI',
  'Sitka Text',
  'Sylfaen',
  'Tahoma',
  'Times New Roman',
  'Trebuchet MS',
  'Verdana',
  // macOS
  'American Typewriter',
  'Avenir',
  'Avenir Next',
  'Baskerville',
  'Courier',
  'Didot',
  'Futura',
  'Geneva',
  'Gill Sans',
  'Helvetica',
  'Helvetica Neue',
  'Hoefler Text',
  'Menlo',
  'Monaco',
  'Optima',
  'Palatino',
  // Linux and common free families
  'DejaVu Sans',
  'DejaVu Sans Mono',
  'DejaVu Serif',
  'Fira Code',
  'Fira Sans',
  'Inter',
  'JetBrains Mono',
  'Lato',
  'Liberation Mono',
  'Liberation Sans',
  'Liberation Serif',
  'Montserrat',
  'Noto Sans',
  'Noto Serif',
  'Open Sans',
  'Poppins',
  'Roboto',
  'Roboto Mono',
  'Source Code Pro',
  'Source Sans Pro',
  'Ubuntu',
  // Korean, Japanese and Chinese
  'Malgun Gothic',
  'Batang',
  'BatangChe',
  'Dotum',
  'DotumChe',
  'Gulim',
  'GulimChe',
  'Gungsuh',
  'GungsuhChe',
  'Apple SD Gothic Neo',
  'AppleGothic',
  'AppleMyungjo',
  'Nanum Gothic',
  'Nanum Gothic Coding',
  'Nanum Myeongjo',
  'Nanum Brush Script',
  'Nanum Pen Script',
  'NanumGothic',
  'NanumMyeongjo',
  'NanumSquare',
  'Noto Sans KR',
  'Noto Sans CJK KR',
  'Noto Serif KR',
  'Noto Serif CJK KR',
  'Pretendard',
  'Spoqa Han Sans Neo',
  'Meiryo',
  'MS Gothic',
  'Yu Gothic',
  'Microsoft YaHei',
  'SimSun',
]);

/** Korean names of common families, for typing (V69-F3); keys are folded family names. */
const KOREAN_NAMES: ReadonlyMap<string, string> = new Map([
  ['malgun gothic', '맑은 고딕'],
  ['batang', '바탕'],
  ['batangche', '바탕체'],
  ['dotum', '돋움'],
  ['dotumche', '돋움체'],
  ['gulim', '굴림'],
  ['gulimche', '굴림체'],
  ['gungsuh', '궁서'],
  ['gungsuhche', '궁서체'],
  ['apple sd gothic neo', '애플 산돌고딕 네오'],
  ['applegothic', '애플고딕'],
  ['applemyungjo', '애플명조'],
  ['nanum gothic', '나눔고딕'],
  ['nanumgothic', '나눔고딕'],
  ['nanum gothic coding', '나눔고딕코딩'],
  ['nanum myeongjo', '나눔명조'],
  ['nanummyeongjo', '나눔명조'],
  ['nanum brush script', '나눔손글씨 붓'],
  ['nanum pen script', '나눔손글씨 펜'],
  ['nanumsquare', '나눔스퀘어'],
  ['noto sans kr', '본고딕'],
  ['noto serif kr', '본명조'],
  ['pretendard', '프리텐다드'],
]);

/** ASCII case folding, as CSS matches family names. */
export const foldName = (name: string): string =>
  name.replace(/[A-Z]/gu, (letter) => letter.toLowerCase());

/** A family name as a CSS string. */
export const cssFamily = (family: string): string =>
  `"${family.replace(/["\\]/gu, (character) => `\\${character}`)}"`;

export type FontEntry = Readonly<{ family: string; missing: boolean }>;

/** What the list shows (V69-F2). */
export type FontList = Readonly<{
  /** Families of the document's text layers. */
  used: readonly FontEntry[];
  /** Every other source, the drawable ones only. */
  all: readonly FontEntry[];
}>;

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/** `names` sorted, the first spelling kept of those equal but for ASCII case. */
function distinct(names: Iterable<string>): string[] {
  const kept = new Map<string, string>();
  for (const name of names) if (!kept.has(foldName(name))) kept.set(foldName(name), name);
  return [...kept.values()].sort(byName);
}

/** The families of the document's text layers, on every page and in symbols. */
export function documentFamilies(document: DocumentV8): string[] {
  const families = new Set<string>();
  for (const node of Object.values(document.nodes)) {
    if (node.type === 'text') for (const run of node.runs) families.add(run.family);
  }
  return distinct(families);
}

export function fontList({
  used,
  web,
  installed,
  canDraw,
}: {
  used: readonly string[];
  /** Loaded web fonts of the page. */
  web: readonly string[];
  /** Every installed family once the browser gave them (V69-F4), else null. */
  installed: readonly string[] | null;
  /** Whether a family that is neither of those can be drawn. */
  canDraw: (family: string) => boolean;
}): FontList {
  const present = new Set([...web, ...(installed ?? [])].map(foldName));
  const drawable = (family: string) => present.has(foldName(family)) || canDraw(family);
  return {
    used: distinct(used).map((family) => ({ family, missing: !drawable(family) })),
    all: distinct([...web, ...(installed ?? COMMON_FAMILIES.filter(drawable))]).map((family) => ({
      family,
      missing: false,
    })),
  };
}

/** The list without groups, in name order, in the document's spelling first. */
function flat(list: FontList): FontEntry[] {
  const entries = new Map<string, FontEntry>();
  for (const entry of [...list.used, ...list.all]) {
    const key = foldName(entry.family);
    if (!entries.has(key)) entries.set(key, entry);
  }
  return [...entries.values()].sort((a, b) => byName(a.family, b.family));
}

/** V69-F3: the families that contain `text`, those that start with it first. */
export function matchFonts(list: FontList, text: string): FontEntry[] {
  const query = foldName(text.trim());
  const starts: FontEntry[] = [];
  const contains: FontEntry[] = [];
  for (const entry of flat(list)) {
    const name = foldName(entry.family);
    const korean = KOREAN_NAMES.get(name) ?? '';
    if (name.startsWith(query) || korean.startsWith(query)) starts.push(entry);
    else if (name.includes(query) || korean.includes(query)) contains.push(entry);
  }
  return [...starts, ...contains];
}

/** What a typed text means (the V69-F5 table, without the unchanged and highlighted rows). */
export type TypedFont =
  | Readonly<{ kind: 'name'; family: string }>
  /** Part of a listed name; `first` is the first match. */
  | Readonly<{ kind: 'search'; first: string }>
  | Readonly<{ kind: 'empty' }>;

export function typedFont(
  text: string,
  list: FontList,
  canDraw: (family: string) => boolean,
): TypedFont {
  const typed = text.trim();
  if (typed === '') return { kind: 'empty' };
  const query = foldName(typed);
  const matches = matchFonts(list, typed);
  const exact =
    matches.find((entry) => foldName(entry.family) === query) ??
    matches.find((entry) => KOREAN_NAMES.get(foldName(entry.family)) === query);
  if (exact !== undefined) return { kind: 'name', family: exact.family };
  if (matches.length === 0 || canDraw(typed)) return { kind: 'name', family: typed };
  return { kind: 'search', first: matches[0]!.family };
}
