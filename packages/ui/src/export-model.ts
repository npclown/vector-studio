import type { DocumentV8, ExportSetting } from '@vector-studio/react';
import { EN_MESSAGES, formatMessage, type Messages } from './messages.js';

// V-30 export contract (docs/plans/viz-v30-export-contract.md), sections 1 and 4: the export
// panel's choices and file names, without React. V-165 contract
// (docs/plans/viz-v165-export-settings-contract.md), sections 4 and 5: the export settings of layers.

export type ExportFormat = 'png' | 'jpg' | 'svg' | 'pdf';

/** Whether a format has pixels, and so a scale. */
export function hasScale(format: ExportFormat): boolean {
  return format === 'png' || format === 'jpg';
}

/** V30-U1: the PNG scales the panel offers. */
export const EXPORT_SCALES = [0.5, 1, 2, 3, 4] as const;

/** The names of the formats, the same in every language. */
export const FORMAT_LABELS: Readonly<Record<ExportFormat, string>> = {
  png: 'PNG',
  jpg: 'JPEG',
  svg: 'SVG',
  pdf: 'PDF',
};

/** A scale choice's option text: `0.5x`, `1x`, … */
export function scaleLabel(scale: number): string {
  return `${scale}x`;
}

/** The first `length` units of `text`, without the first half of a character of two units. */
const cut = (text: string, length: number) => text.slice(0, length).replace(/[\uD800-\uDBFF]$/, '');

/** `text` with `_` for each path or reserved character. */
const withoutReserved = (text: string) =>
  // eslint-disable-next-line no-control-regex
  text.replace(/[\u0000-\u001F\u007F/\\:*?"<>|]/g, '_');

/** What two names of one file share: one name in two Unicode forms is one file on macOS. */
const fileKey = (file: string) => file.normalize('NFC').toLowerCase();

/** A name safe as a download file name: no path or reserved characters, at most 100 units. */
export function safeFileName(name: string): string {
  const cleaned = cut(withoutReserved(name).trim(), 100);
  const stripped = cleaned.replace(/^\.+/, '').trim();
  return stripped === '' ? 'export' : stripped;
}

/**
 * V30-S1 file names: `<name>.png` at 1x and `<name>@<scale>x.png` otherwise, `.jpg` alike, and
 * `<name>.svg` or `<name>.pdf`.
 */
export function exportFileName(name: string, format: ExportFormat, scale: number): string {
  const base = safeFileName(name);
  return scale === 1 || !hasScale(format) ? `${base}.${format}` : `${base}@${scale}x.${format}`;
}

/**
 * V30-S1: the name of what the panel exports: the one selected node's name, `export` for
 * several, the page's name with no selection.
 */
export function exportTargetName(
  selection: readonly string[],
  nodeName: string | undefined,
  pageName: string | undefined,
): string {
  if (selection.length === 0) return pageName ?? 'page';
  if (selection.length === 1) return nodeName ?? 'export';
  return 'export';
}

/** V45-U1: the note after an SVG that leaves out the background blur of `count` layers, or null. */
export function svgOmissionNote(count: number, messages: Messages = EN_MESSAGES): string | null {
  if (count === 0) return null;
  const key = count === 1 ? 'export.svgWithoutBlur.one' : 'export.svgWithoutBlur.other';
  return formatMessage(messages[key], { count });
}

/** The button text: what is exported. */
export function exportButtonLabel(
  selection: readonly string[],
  name: string,
  messages: Messages = EN_MESSAGES,
): string {
  if (selection.length === 0) return formatMessage(messages['export.page'], { name });
  if (selection.length === 1) return formatMessage(messages['export.layer'], { name });
  return formatMessage(messages['export.layers'], { count: selection.length });
}

/** V72-B2: one file name per name, in order; a name already taken gets ` 2`, ` 3`, … */
export function batchFileNames(
  names: readonly string[],
  format: ExportFormat,
  scale: number,
): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const base = safeFileName(name);
    let file = exportFileName(base, format, scale);
    for (let count = 2; taken.has(fileKey(file)); count += 1) {
      const suffix = ` ${count}`;
      file = exportFileName(`${cut(base, 100 - suffix.length)}${suffix}`, format, scale);
    }
    taken.add(fileKey(file));
    return file;
  });
}

/** V72-B2: the name of the one file of a batch: a ZIP, or a PDF with a page per target. */
export function batchName(
  selection: readonly string[],
  pageName: string | undefined,
  format: ExportFormat,
): string {
  const base = selection.length === 0 ? safeFileName(pageName ?? 'page') : 'export';
  return `${base}.${format === 'pdf' ? 'pdf' : 'zip'}`;
}

type Placed = Readonly<{
  bounds: Readonly<{ x: number; y: number; width: number; height: number }>;
}>;

/** `ids` in paint order: parents before their children, siblings as listed (V72-B1's ties). */
export function paintOrder(
  roots: readonly string[],
  childrenOf: (id: string) => readonly string[],
  ids: readonly string[],
): string[] {
  const wanted = new Set(ids);
  const out: string[] = [];
  const stack = [...roots].reverse();
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (wanted.has(id)) out.push(id);
    for (const child of [...childrenOf(id)].reverse()) stack.push(child);
  }
  return out;
}

/**
 * V72-B1: `items` (in paint order) by position: rows from top to bottom, left to right in a row.
 * An item starts a new row when its top is at or below the middle of the row's first item.
 */
export function readingOrder<Item extends Placed>(items: readonly Item[]): Item[] {
  const byTop = [...items].sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x);
  const rows: Item[][] = [];
  for (const item of byTop) {
    const row = rows[rows.length - 1];
    const first = row?.[0]?.bounds;
    if (first === undefined || item.bounds.y >= first.y + first.height / 2) rows.push([item]);
    else row!.push(item);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.bounds.x - b.bounds.x));
}

/** The label of the choice to export each target by itself (V72-U1). */
export function separateLabel(
  selection: readonly string[],
  messages: Messages = EN_MESSAGES,
): string {
  return messages[selection.length === 0 ? 'export.eachArtboard' : 'export.eachLayer'];
}

/** The button text of a batch of `count` targets (V72-U1). */
export function batchButtonLabel(
  selection: readonly string[],
  count: number,
  messages: Messages = EN_MESSAGES,
): string {
  const key = selection.length === 0 ? 'export.artboards' : 'export.layers';
  return formatMessage(messages[key], { count });
}

/** V72-B3: the message of a failed export; `target` names the failed one of a batch. */
export function exportErrorText(
  error: unknown,
  format: ExportFormat,
  scale: number,
  target?: string,
  messages: Messages = EN_MESSAGES,
): string {
  const reason = error instanceof Error ? error.message : String(error);
  let text = formatMessage(messages['export.failed'], { reason });
  if (error instanceof RangeError) {
    if (format === 'pdf') text = messages['export.pdfTooLarge'];
    else if (hasScale(format)) text = formatMessage(messages['export.imageTooLarge'], { scale });
  }
  return target === undefined ? text : `${text}: ${target}`;
}

/** V165-S1: the most export settings of a layer. */
export const PANEL_MAX_EXPORT_SETTINGS = 16;

const NO_SETTINGS: readonly ExportSetting[] = [];

const sameSettings = (a: readonly ExportSetting[], b: readonly ExportSetting[]) =>
  a === b ||
  (a.length === b.length &&
    a.every((row, index) => {
      const other = b[index]!;
      return (
        row.format === other.format && row.scale === other.scale && row.suffix === other.suffix
      );
    }));

/**
 * The export settings that all of `ids` hold: an empty list when none has any, null when their
 * lists differ (V165-P5). The list is the first layer's own, so it stays the same object while that
 * layer keeps it.
 */
export function sharedSettings(
  nodes: DocumentV8['nodes'],
  ids: readonly string[],
): readonly ExportSetting[] | null {
  const settingsOf = (id: string | undefined) =>
    (id === undefined ? undefined : nodes[id]?.exportSettings) ?? NO_SETTINGS;
  const first = settingsOf(ids[0]);
  return ids.every((id) => sameSettings(settingsOf(id), first)) ? first : null;
}

/** V165-P2: the row that "Add export setting" adds to `rows`. */
export function newExportSetting(rows: readonly ExportSetting[]): ExportSetting {
  const taken = (scale: number) =>
    rows.some((row) => row.format === 'png' && (row.scale ?? 1) === scale);
  const scale = [1, 2, 3, 4].find((value) => !taken(value)) ?? 1;
  return scale === 1 ? { format: 'png' } : { format: 'png', scale, suffix: `@${scale}x` };
}

/** Whether a layer can hold `text` as a suffix (V165-S1). */
export function isExportSuffix(text: string): boolean {
  // eslint-disable-next-line no-control-regex -- with the `u` flag a surrogate matches only without its pair.
  return text.length <= 64 && !/[\u0000-\u001F\u007F\p{Surrogate}]/u.test(text);
}

/** The scale choices of a row: the quick export's, and the stored one when it is another (V165-P3). */
export function settingScales(scale: number): readonly number[] {
  return (EXPORT_SCALES as readonly number[]).includes(scale)
    ? EXPORT_SCALES
    : [...EXPORT_SCALES, scale].sort((a, b) => a - b);
}

/**
 * V165-X2: those of `ids` on `page` that an export by rows writes: with export settings, visible, and
 * in no hidden layer. In paint order. Without `ids`, those of all layers of the page.
 */
export function settingLayers(
  { nodes, pages }: Pick<DocumentV8, 'nodes' | 'pages'>,
  page: string,
  ids: readonly string[] = Object.keys(nodes),
): string[] {
  const wanted = ids.filter((id) => {
    const node = nodes[id];
    return node?.exportSettings !== undefined && node.visible;
  });
  if (wanted.length === 0) return wanted;
  return paintOrder(
    pages.find(({ id }) => id === page)?.children ?? [],
    (id) => {
      const node = nodes[id];
      return node?.visible === true && 'children' in node ? node.children : [];
    },
    wanted,
  );
}

/** The visible frames of `page`, those in its visible sections at any depth too (V174-P5). */
export function artboards(
  { nodes, pages }: Pick<DocumentV8, 'nodes' | 'pages'>,
  page: string,
): string[] {
  const framesIn = (ids: readonly string[]): string[] =>
    ids.flatMap((id) => {
      const node = nodes[id];
      if (node?.visible !== true) return [];
      return node.type === 'section' ? framesIn(node.children) : node.type === 'frame' ? [id] : [];
    });
  return framesIn(pages.find(({ id }) => id === page)?.children ?? []);
}

/** Whether a layer of `page` has export settings, a hidden one too (V165-P6). */
export function pageHasSettings(
  { nodes, pages }: Pick<DocumentV8, 'nodes' | 'pages'>,
  page: string,
): boolean {
  const pending = [...(pages.find(({ id }) => id === page)?.children ?? [])];
  while (pending.length > 0) {
    const node = nodes[pending.pop()!];
    if (node?.exportSettings !== undefined) return true;
    if (node !== undefined && 'children' in node) for (const id of node.children) pending.push(id);
  }
  return false;
}

/** One file of an export by rows. */
export type SettingFile = Readonly<{
  /** The layer, and its name. */
  id: string;
  layer: string;
  format: ExportFormat;
  scale: number;
  /** The file's name in the download, no two alike. */
  name: string;
}>;

/** V165-X3: a file per row of each of `layers`, in order. */
export function settingFiles(
  layers: readonly Readonly<{
    id: string;
    name: string;
    settings: readonly ExportSetting[];
  }>[],
): SettingFile[] {
  const taken = new Set<string>();
  return layers.flatMap(({ id, name: layer, settings }) => {
    const base = safeFileName(layer);
    return settings.map(({ format, scale = 1, suffix = '' }) => {
      const end = withoutReserved(suffix);
      const named = (counter: string) =>
        `${cut(base, 100 - end.length - counter.length)}${counter}${end}.${format}`;
      let name = named('');
      for (let count = 2; taken.has(fileKey(name)); count += 1) name = named(` ${count}`);
      taken.add(fileKey(name));
      return { id, layer, format, scale, name };
    });
  });
}

/**
 * V165-X4: the name of the download of `files`: the one file's own, else a ZIP file's, which for an
 * export of the whole page is `pageName`.
 */
export function settingDownloadName(files: readonly SettingFile[], pageName?: string): string {
  const [first] = files;
  if (files.length === 1) return first!.name;
  if (pageName !== undefined) return `${safeFileName(pageName)}.zip`;
  const oneLayer = files.every(({ id }) => id === first?.id);
  return `${first !== undefined && oneLayer ? safeFileName(first.layer) : 'export'}.zip`;
}

/** V165-P6: the button text of an export of one file or more by rows. */
export function settingButtonLabel(
  files: readonly SettingFile[],
  messages: Messages = EN_MESSAGES,
): string {
  return files.length === 1
    ? formatMessage(messages['export.layer'], { name: files[0]!.layer })
    : formatMessage(messages['export.files'], { count: files.length });
}
