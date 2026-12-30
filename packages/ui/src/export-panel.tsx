import {
  exportJpeg,
  exportPdf,
  exportPng,
  useActivePage,
  useEditor,
  useEditorSelector,
  useNode,
  usePages,
  useSelection,
  type DocumentV8,
  type Editor,
} from '@vector-studio/react';
import { useState } from 'react';
import {
  batchButtonLabel,
  batchFileNames,
  batchName,
  EXPORT_SCALES,
  exportButtonLabel,
  exportErrorText,
  exportFileName,
  exportTargetName,
  hasScale,
  paintOrder,
  readingOrder,
  separateLabel,
  svgOmissionNote,
  type ExportFormat,
} from './export-model.js';
import { Row } from './fields.js';
import { useMessages, useMessageTable } from './locale.js';
import type { Messages } from './messages.js';
import { writeZip } from './zip.js';

// V-30 export contract (docs/plans/viz-v30-export-contract.md), V30-U1: the Export section. It
// exports the selection, or the active page with nothing selected, as PNG at a scale or as SVG,
// and downloads the file through an object URL. It reads the editor through the public hooks
// and the `exportScene`/`exportSvg` queries only. V-72 contract
// (docs/plans/viz-v72-export-formats-contract.md): JPEG, PDF, and each target by itself.

/** Starts a download of `blob` as `name` in the page's document. */
function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // After the click has started the download; revoking at once can cancel it in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The scale choice's option text: `0.5x`, `1x`, … */
function scaleLabel(scale: number): string {
  return `${scale}x`;
}

const FORMAT_LABELS: Readonly<Record<ExportFormat, string>> = {
  png: 'PNG',
  jpg: 'JPEG',
  svg: 'SVG',
  pdf: 'PDF',
};

type Result = Readonly<{ blob: Blob; omitted: number }>;

/** The export of `ids` (or the page) as one file, or null when nothing would draw. */
async function exportOne(
  editor: Editor,
  format: ExportFormat,
  scale: number,
  ids: readonly string[] | undefined,
): Promise<Result | null> {
  const target = ids === undefined ? {} : { ids };
  if (format === 'svg') {
    const svg = editor.query({ type: 'exportSvg', ...target });
    if (svg === null) return null;
    const omitted = editor.query({ type: 'exportSvgOmissions', ...target }).length;
    return { blob: new Blob([svg], { type: 'image/svg+xml' }), omitted };
  }
  const blob =
    format === 'pdf'
      ? await exportPdf(editor, target)
      : await (format === 'png' ? exportPng : exportJpeg)(editor, { ...target, scale });
  return blob === null ? null : { blob, omitted: 0 };
}

/** A line of the panel, made when it is drawn so that it follows the language. */
type Line = (messages: Messages) => string | null;

/** A failure with the line that the panel shows for it. */
class ExportFailure extends Error {
  constructor(
    readonly line: Line,
    options: ErrorOptions,
  ) {
    super('export failed', options);
  }
}

/** V72-B1 to B3: `ids` each by itself, in one ZIP, or in one PDF with a page each. */
async function exportEach(
  editor: Editor,
  format: ExportFormat,
  scale: number,
  ids: readonly string[],
): Promise<Result | null> {
  const { nodes, pages } = editor.query({ type: 'document' });
  const active = editor.query({ type: 'activePage' });
  const ordered = paintOrder(
    pages.find(({ id }) => id === active)?.children ?? [],
    (id) => {
      const node = nodes[id];
      return node !== undefined && 'children' in node ? node.children : [];
    },
    ids,
  );
  const targets = readingOrder(
    ordered.flatMap((id) => {
      const bounds = editor.query({ type: 'exportScene', ids: [id] })?.bounds;
      const name = editor.query({ type: 'node', id })?.name ?? 'export';
      return bounds === undefined ? [] : [{ id, name, bounds }];
    }),
  );
  if (targets.length === 0) return null;
  const failure = (error: unknown, index: number) =>
    new ExportFailure(
      (messages) => exportErrorText(error, format, scale, targets[index]?.name, messages),
      { cause: error },
    );
  if (format === 'pdf') {
    try {
      const blob = await exportPdf(editor, { pages: targets.map(({ id }) => [id]) });
      return blob === null ? null : { blob, omitted: 0 };
    } catch (error) {
      throw failure(error, (error as { page?: number }).page ?? -1);
    }
  }
  const names = batchFileNames(
    targets.map(({ name }) => name),
    format,
    scale,
  );
  const files: { name: string; blob: Blob }[] = [];
  let omitted = 0;
  for (const [index, { id }] of targets.entries()) {
    try {
      const result = await exportOne(editor, format, scale, [id]);
      if (result === null) continue;
      files.push({ name: names[index]!, blob: result.blob });
      omitted += result.omitted;
    } catch (error) {
      throw failure(error, index);
    }
  }
  try {
    return files.length === 0 ? null : { blob: await writeZip(files, new Date()), omitted };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new ExportFailure((messages) => messages['export.zipTooLarge'], { cause: error });
  }
}

/**
 * The Export section (V30-U1): a format choice (PNG, JPEG, SVG, PDF), a scale for PNG and JPEG
 * (0.5x to 4x) and a button that exports the selection, or the page when nothing is selected, as
 * one file. With two or more visible artboards on the page, or layers selected, a checkbox
 * exports each by itself, in one ZIP file or one PDF with a page each (V72-U1). The button is
 * disabled with nothing selected on an empty page; an export that draws nothing (every target
 * hidden) shows "Nothing to export", and an SVG that leaves out a background blur says so
 * (V45-U1).
 */
export function ExportPanel() {
  const t = useMessages();
  const messages = useMessageTable();
  const editor = useEditor();
  const selection = useSelection();
  const activePage = useActivePage();
  const pages = usePages();
  const single = useNode(selection.length === 1 ? selection[0]! : '');
  const pageEmpty = useEditorSelector(
    (snapshot) =>
      snapshot.document.pages.find((page) => page.id === snapshot.activePage)?.children.length ===
      0,
  );
  /** V72-B1: the visible targets of a batch, in document or selection order. */
  const targets = (document: DocumentV8, page: string): readonly string[] => {
    const nodes = document.nodes;
    if (selection.length > 0) return selection.filter((id) => nodes[id]?.visible === true);
    const children = document.pages.find(({ id }) => id === page)?.children ?? [];
    return children.filter((id) => nodes[id]?.type === 'frame' && nodes[id].visible);
  };
  const targetCount = useEditorSelector(
    (snapshot) => targets(snapshot.document, snapshot.activePage).length,
  );
  const [format, setFormat] = useState<ExportFormat>('png');
  const [scale, setScale] = useState<number>(1);
  const [separate, setSeparate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Readonly<{ line: Line }> | null>(null);

  // A message belongs to the export that showed it: a new selection clears it.
  const [shownFor, setShownFor] = useState(selection);
  if (shownFor !== selection) {
    setShownFor(selection);
    setShown(null);
  }

  const pageName = pages.find((page) => page.id === activePage)?.name;
  const name = exportTargetName(selection, single?.name, pageName);
  const batch = separate && targetCount >= 2;
  const label = batch
    ? batchButtonLabel(selection, targetCount, messages)
    : exportButtonLabel(selection, name, messages);
  const file = batch ? batchName(selection, pageName, format) : exportFileName(name, format, scale);
  const message = shown?.line(messages) ?? null;
  const disabled = busy || (selection.length === 0 && pageEmpty);

  const run = async () => {
    setShown(null);
    setBusy(true);
    try {
      const ids = selection.length === 0 ? undefined : selection;
      const result = batch
        ? await exportEach(
            editor,
            format,
            scale,
            targets(editor.query({ type: 'document' }), editor.query({ type: 'activePage' })),
          )
        : await exportOne(editor, format, scale, ids);
      if (result === null) {
        setShown({ line: (words) => words['export.nothing'] });
        return;
      }
      download(result.blob, file);
      setShown({ line: (words) => svgOmissionNote(result.omitted, words) });
    } catch (error) {
      setShown({
        line:
          error instanceof ExportFailure
            ? error.line
            : (words) => exportErrorText(error, format, scale, undefined, words),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset className="vs-export" data-testid="export-panel">
      <legend>{t('panel.export')}</legend>
      <Row>
        <select
          aria-label={t('export.format')}
          value={format}
          onChange={(event) => {
            setFormat(event.currentTarget.value as ExportFormat);
            setShown(null);
          }}
        >
          {Object.entries(FORMAT_LABELS).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
        <select
          aria-label={t('export.scale')}
          value={String(scale)}
          disabled={!hasScale(format)}
          onChange={(event) => {
            setScale(Number(event.currentTarget.value));
            setShown(null);
          }}
        >
          {EXPORT_SCALES.map((value) => (
            <option key={value} value={String(value)}>
              {scaleLabel(value)}
            </option>
          ))}
        </select>
      </Row>
      {targetCount >= 2 && (
        <label>
          <input
            type="checkbox"
            data-testid="export-separate"
            checked={separate}
            onChange={(event) => {
              setSeparate(event.currentTarget.checked);
              setShown(null);
            }}
          />{' '}
          {separateLabel(selection, messages)}
        </label>
      )}
      <button
        type="button"
        data-testid="export-button"
        disabled={disabled}
        onClick={() => void run()}
        title={file}
      >
        {label}
      </button>
      {message !== null && (
        <span role="status" data-testid="export-message">
          {message}
        </span>
      )}
    </fieldset>
  );
}
