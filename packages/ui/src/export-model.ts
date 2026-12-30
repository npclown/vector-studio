import { EN_MESSAGES, formatMessage, type Messages } from './messages.js';

// V-30 export contract (docs/plans/viz-v30-export-contract.md), sections 1 and 4: the export
// panel's choices and file names, without React.

export type ExportFormat = 'png' | 'jpg' | 'svg' | 'pdf';

/** Whether a format has pixels, and so a scale. */
export function hasScale(format: ExportFormat): boolean {
  return format === 'png' || format === 'jpg';
}

/** V30-U1: the PNG scales the panel offers. */
export const EXPORT_SCALES = [0.5, 1, 2, 3, 4] as const;

/** The first `length` units of `text`, without the first half of a character of two units. */
const cut = (text: string, length: number) => text.slice(0, length).replace(/[\uD800-\uDBFF]$/, '');

/** A name safe as a download file name: no path or reserved characters, at most 100 units. */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = cut(name.replace(/[\u0000-\u001F\u007F/\\:*?"<>|]/g, '_').trim(), 100);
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
  // One name in two Unicode forms is one file on macOS.
  const key = (file: string) => file.normalize('NFC').toLowerCase();
  return names.map((name) => {
    const base = safeFileName(name);
    let file = exportFileName(base, format, scale);
    for (let count = 2; taken.has(key(file)); count += 1) {
      const suffix = ` ${count}`;
      file = exportFileName(`${cut(base, 100 - suffix.length)}${suffix}`, format, scale);
    }
    taken.add(key(file));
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
