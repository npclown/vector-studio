import type { Editor } from '@vector-studio/editor-core';
import { exportPng } from './export-image.js';

// V-104 contract (docs/plans/viz-v104-copy-as-contract.md), section 2: the export of some layers
// written to the system clipboard, as a PNG image or as SVG text. The outcome is also raised as a
// notice to the subscribers of the editor, so one place of a host shows it whatever started the
// copy (a menu, the canvas's key).

/** What `copyAs` writes: a PNG image, or the SVG markup or a style sheet as plain text. */
export type CopyAsFormat = 'png' | 'svg' | 'css';

/** What `copyAs` copies. */
export type CopyAsOptions = Readonly<{
  /** The nodes, as the `exportScene` query takes them. Omitted: the selection. */
  ids?: readonly string[];
  /** PNG only: the export scale, in (0, 16]; default 1. */
  scale?: number;
}>;

/**
 * The outcome of one `copyAs` (V104-C4): `copied`; `empty` when the layers draw nothing (nothing
 * was written; as `css`, only without a layer); `failed` with the error's message as `reason` (the
 * clipboard keeps what it had, as far as the browser tells). `omitted` counts the layers whose
 * background blur the SVG leaves out (the `exportSvgOmissions` query), and `notes` the comments of
 * the CSS that name what it cannot show (`CssExport`); each is present only when above 0.
 */
export type CopyAsNotice = Readonly<{
  format: CopyAsFormat;
  outcome: 'copied' | 'empty' | 'failed';
  reason?: string;
  omitted?: number;
  notes?: number;
}>;

const listeners = new WeakMap<Editor, Set<(notice: CopyAsNotice) => void>>();

/**
 * Calls `listener` with the outcome of each `copyAs` for `editor`; returns the unsubscribe
 * function. The notice is not an editor event: the editor never sees the clipboard.
 */
export function subscribeCopyAsNotices(
  editor: Editor,
  listener: (notice: CopyAsNotice) => void,
): () => void {
  let set = listeners.get(editor);
  if (set === undefined) {
    set = new Set();
    listeners.set(editor, set);
  }
  set.add(listener);
  return () => {
    listeners.get(editor)?.delete(listener);
  };
}

function raise(editor: Editor, notice: CopyAsNotice): CopyAsNotice {
  for (const listener of [...(listeners.get(editor) ?? [])]) {
    try {
      listener(notice);
    } catch {
      // A subscriber's throw reaches neither the others nor the caller.
    }
  }
  return notice;
}

const reasonOf = (error: unknown): string =>
  error instanceof Error && error.message !== '' ? error.message : String(error);

/** Writes the PNG of `ids` as one `image/png` clipboard item. */
async function writePng(editor: Editor, ids: readonly string[], scale: number): Promise<void> {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (typeof clipboard?.write !== 'function' || typeof ClipboardItem === 'undefined') {
    throw new Error('this page cannot write images to the clipboard');
  }
  // The item takes the image as a promise, so the write starts inside the user's key or click
  // and waits for the painting (V104-C3).
  let failure: unknown;
  const image = exportPng(editor, { ids, scale }).then((blob) => {
    if (blob === null) throw new Error('nothing to draw');
    return blob;
  });
  image.catch((error: unknown) => {
    failure = error;
  });
  try {
    await clipboard.write([new ClipboardItem({ 'image/png': image })]);
  } catch (error) {
    // The painting's own error says more than the write's refusal of it.
    await image.catch(() => undefined);
    throw failure ?? error;
  }
}

async function writeText(text: string): Promise<void> {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (typeof clipboard?.writeText !== 'function') {
    throw new Error('this page cannot write to the clipboard');
  }
  await clipboard.writeText(text);
}

/**
 * Copies the export of `options.ids` (default: the selection) to the system clipboard (V-104
 * contract, section 2): as `png`, the image `exportPng` paints at `options.scale`, as one
 * `image/png` item; as `svg`, the text of the `exportSvg` query as plain text; as `css` (V-160),
 * that of the `exportCss` query, for hidden layers too. It never rejects: the outcome resolves as
 * a `CopyAsNotice`, which the subscribers of `subscribeCopyAsNotices` get first. The editor's own
 * clipboard and the document do not change. Call it from a key or click handler in a secure page;
 * a browser may refuse a write that no user action started.
 */
export async function copyAs(
  editor: Editor,
  format: CopyAsFormat,
  options: CopyAsOptions = {},
): Promise<CopyAsNotice> {
  try {
    const ids = options.ids ?? editor.getSnapshot().selection;
    if (format === 'css') {
      const css = editor.query({ type: 'exportCss', ids });
      if (css === null) return raise(editor, { format, outcome: 'empty' });
      await writeText(css.text);
      const { notes } = css;
      return raise(editor, { format, outcome: 'copied', ...(notes > 0 ? { notes } : {}) });
    }
    if (ids.length === 0 || editor.query({ type: 'exportScene', ids }) === null) {
      return raise(editor, { format, outcome: 'empty' });
    }
    if (format === 'png') {
      await writePng(editor, ids, options.scale ?? 1);
      return raise(editor, { format, outcome: 'copied' });
    }
    const svg = editor.query({ type: 'exportSvg', ids });
    if (svg === null) return raise(editor, { format, outcome: 'empty' });
    await writeText(svg);
    const omitted = editor.query({ type: 'exportSvgOmissions', ids }).length;
    return raise(editor, { format, outcome: 'copied', ...(omitted > 0 ? { omitted } : {}) });
  } catch (error) {
    return raise(editor, { format, outcome: 'failed', reason: reasonOf(error) });
  }
}
