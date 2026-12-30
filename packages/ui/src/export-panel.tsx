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
  type ExportSetting,
} from '@vector-studio/react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  batchButtonLabel,
  batchFileNames,
  batchName,
  EXPORT_SCALES,
  exportButtonLabel,
  exportErrorText,
  exportFileName,
  exportTargetName,
  FORMAT_LABELS,
  hasScale,
  newExportSetting,
  pageHasSettings,
  PANEL_MAX_EXPORT_SETTINGS,
  paintOrder,
  readingOrder,
  scaleLabel,
  separateLabel,
  settingButtonLabel,
  settingDownloadName,
  settingFiles,
  settingLayers,
  sharedSettings,
  svgOmissionNote,
  type ExportFormat,
  type SettingFile,
} from './export-model.js';
import { ExportSettingRows } from './export-settings.js';
import { FieldOwner, Row } from './fields.js';
import { LabelDragHost, usePanelCommands } from './label-drag.js';
import { useMessages, useMessageTable } from './locale.js';
import type { Messages } from './messages.js';
import { writeZip } from './zip.js';

// V-30 export contract (docs/plans/viz-v30-export-contract.md), V30-U1: the Export section. It
// exports the selection, or the active page with nothing selected, as PNG at a scale or as SVG,
// and downloads the file through an object URL. It reads the editor through the public hooks
// and the `exportScene`/`exportSvg` queries only. V-72 contract
// (docs/plans/viz-v72-export-formats-contract.md): JPEG, PDF, and each target by itself. V-165
// contract (docs/plans/viz-v165-export-settings-contract.md): the export settings of the selected
// layers, and an export by them.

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

type Result = Readonly<{
  blob: Blob;
  /** The layers whose background blur the SVG leaves out. */
  omitted: readonly string[];
  /** The download's name, where only the export knows it. */
  name?: string;
}>;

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
    const omitted = editor.query({ type: 'exportSvgOmissions', ...target });
    return {
      blob: new Blob([svg], { type: 'image/svg+xml' }),
      omitted: omitted.map(({ id }) => id),
    };
  }
  const blob =
    format === 'pdf'
      ? await exportPdf(editor, target)
      : await (format === 'png' ? exportPng : exportJpeg)(editor, { ...target, scale });
  return blob === null ? null : { blob, omitted: [] };
}

/** A line of the panel, made when it is drawn so that it follows the language. */
type Line = (messages: Messages) => string | null;

/** A failure with the line that the panel shows for it. */
class ExportFailure extends Error {
  constructor(
    readonly line: Line,
    options?: ErrorOptions,
  ) {
    super('export failed', options);
  }
}

/** The layers of `ordered`, in paint order, that draw something, by position (V72-B1). */
function placed(editor: Editor, ordered: readonly string[]) {
  return readingOrder(
    ordered.flatMap((id) => {
      const bounds = editor.query({ type: 'exportScene', ids: [id] })?.bounds;
      const name = editor.query({ type: 'node', id })?.name ?? 'export';
      return bounds === undefined ? [] : [{ id, name, bounds }];
    }),
  );
}

async function zipOf(files: readonly { name: string; blob: Blob }[]): Promise<Blob> {
  try {
    return await writeZip(files, new Date());
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new ExportFailure((messages) => messages['export.zipTooLarge'], { cause: error });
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
  const targets = placed(editor, ordered);
  if (targets.length === 0) return null;
  const failure = (error: unknown, index: number) =>
    new ExportFailure(
      (messages) => exportErrorText(error, format, scale, targets[index]?.name, messages),
      { cause: error },
    );
  if (format === 'pdf') {
    try {
      const blob = await exportPdf(editor, { pages: targets.map(({ id }) => [id]) });
      return blob === null ? null : { blob, omitted: [] };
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
  const omitted: string[] = [];
  for (const [index, { id }] of targets.entries()) {
    try {
      const result = await exportOne(editor, format, scale, [id]);
      if (result === null) continue;
      files.push({ name: names[index]!, blob: result.blob });
      omitted.push(...result.omitted);
    } catch (error) {
      throw failure(error, index);
    }
  }
  return files.length === 0 ? null : { blob: await zipOf(files), omitted };
}

/**
 * V165-X1 to X5: a file for each export setting of `ids`, or of every layer of the active page, several
 * in one ZIP.
 */
async function exportBySettings(editor: Editor, ids?: readonly string[]): Promise<Result | null> {
  const document = editor.query({ type: 'document' });
  const page = editor.query({ type: 'activePage' });
  const pageName =
    ids === undefined ? (document.pages.find(({ id }) => id === page)?.name ?? 'page') : undefined;
  const layers = settingLayers(document, page, ids);
  const out: { name: string; blob: Blob }[] = [];
  const written: SettingFile[] = [];
  const omitted = new Set<string>();
  const files = settingFiles(
    placed(editor, layers).map(({ id, name }) => {
      const { exportSettings: settings = [] } = document.nodes[id]!;
      return { id, name, settings };
    }),
  );
  for (const file of files) {
    const { id, name, format, scale } = file;
    try {
      const result = await exportOne(editor, format, scale, [id]);
      // `placed` found something to draw, so the layer or the active page has changed since.
      if (result === null) {
        throw new ExportFailure((messages) => `${messages['export.changed']}: ${name}`);
      }
      out.push({ name, blob: result.blob });
      written.push(file);
      for (const layer of result.omitted) omitted.add(layer);
    } catch (error) {
      if (error instanceof ExportFailure) throw error;
      throw new ExportFailure((messages) => exportErrorText(error, format, scale, name, messages), {
        cause: error,
      });
    }
  }
  if (out.length === 0) return null;
  const blob = out.length === 1 ? out[0]!.blob : await zipOf(out);
  return { blob, name: settingDownloadName(written, pageName), omitted: [...omitted] };
}

/**
 * The Export section (V30-U1): a format choice (PNG, JPEG, SVG, PDF), a scale for PNG and JPEG
 * (0.5x to 4x) and a button that exports the selection, or the page when nothing is selected, as
 * one file. With two or more visible artboards on the page, or layers selected, a checkbox
 * exports each by itself, in one ZIP file or one PDF with a page each (V72-U1). The button is
 * disabled with nothing selected on an empty page; an export that draws nothing (every target
 * hidden) shows "Nothing to export", and an SVG that leaves out a background blur says so
 * (V45-U1).
 *
 * Selected layers with export settings show those in place of the choices, and the button writes a
 * file for each (V165-P1 to P6). With nothing selected a second button writes the files of every
 * layer of the page that has them.
 */
export function ExportPanel() {
  const selection = useSelection();
  return (
    // For the undo keys and Escape in the suffix fields (V-164).
    <LabelDragHost>
      <FieldOwner value={JSON.stringify(selection)}>
        <ExportFields />
      </FieldOwner>
    </LabelDragHost>
  );
}

function ExportFields() {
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
  const execute = usePanelCommands();
  const settings = useEditorSelector(({ document }) => sharedSettings(document.nodes, selection));
  /** V165-P1: without export settings the section is the quick export. */
  const quick = settings !== null && settings.length === 0;
  const document = useEditorSelector((snapshot) => (quick ? null : snapshot.document));
  const files = useMemo(
    () =>
      document === null
        ? []
        : settingFiles(
            settingLayers(document, activePage, selection).map((id) => {
              const { name, exportSettings = [] } = document.nodes[id]!;
              return { id, name, settings: exportSettings };
            }),
          ),
    [document, activePage, selection],
  );
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Readonly<{ line: Line }> | null>(null);

  // A message belongs to what it was shown for: a new selection, another page or a changed row
  // clears it. That of an export still running then comes when the export ends.
  const rows = settings ?? files.map((file) => `${file.name} ${file.scale}`).join('\n');
  const [shownFor, setShownFor] = useState({ selection, activePage, rows });
  if (
    shownFor.selection !== selection ||
    shownFor.activePage !== activePage ||
    shownFor.rows !== rows
  ) {
    setShownFor({ selection, activePage, rows });
    setShown(null);
  }

  // A press of a button that this takes away or puts elsewhere leaves the focus on "Add", or on
  // "Export" where the list is full.
  const add = useRef<HTMLButtonElement>(null);
  const exporter = useRef<HTMLButtonElement>(null);
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    const button = add.current;
    if (button === null) return;
    const { activeElement, body } = button.ownerDocument;
    if (activeElement === null || activeElement === body || activeElement === button) {
      (button.disabled ? exporter.current : button)?.focus();
    }
  }, [settings]);
  // The section stands last in the studio's panel, so its line can be out of view there.
  const said = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    // No return: new browsers give a promise, which React would take for a cleanup.
    said.current?.scrollIntoView({ block: 'nearest' });
  }, [shown]);
  const setSettings = (next: readonly ExportSetting[]) =>
    execute({ type: 'setExportSettings', ids: selection, settings: next }).ok;
  /** `setSettings` for a button. */
  const pressSettings = (next: readonly ExportSetting[]) => {
    pressed.current = setSettings(next);
  };
  const addButton = (
    <button
      ref={add}
      type="button"
      aria-label={t('export.add')}
      title={quick ? t('export.add') : undefined}
      data-testid="export-add"
      disabled={settings !== null && settings.length >= PANEL_MAX_EXPORT_SETTINGS}
      onClick={() => {
        const list = settings ?? [];
        pressSettings([...list, newExportSetting(list)]);
      }}
    >
      {quick ? '+' : `+ ${t('export.add')}`}
    </button>
  );

  const pageName = pages.find((page) => page.id === activePage)?.name;
  const name = exportTargetName(selection, single?.name, pageName);
  const batch = separate && targetCount >= 2;
  const label =
    files.length > 0
      ? settingButtonLabel(files, messages)
      : quick && batch
        ? batchButtonLabel(selection, targetCount, messages)
        : exportButtonLabel(selection, name, messages);
  const quickFile = batch
    ? batchName(selection, pageName, format)
    : exportFileName(name, format, scale);
  const file = quick ? quickFile : files.length === 0 ? undefined : settingDownloadName(files);
  const message = shown?.line(messages) ?? null;
  const disabled = busy || (quick ? selection.length === 0 && pageEmpty : files.length === 0);

  const exportShown = () => {
    if (!quick) return exportBySettings(editor, selection);
    if (!batch) {
      return exportOne(editor, format, scale, selection.length === 0 ? undefined : selection);
    }
    const document = editor.query({ type: 'document' });
    return exportEach(
      editor,
      format,
      scale,
      targets(document, editor.query({ type: 'activePage' })),
    );
  };
  const run = async (work: () => Promise<Result | null>) => {
    setShown(null);
    setBusy(true);
    try {
      const result = await work();
      if (result === null) {
        setShown({ line: (words) => words['export.nothing'] });
        return;
      }
      download(result.blob, result.name ?? quickFile);
      setShown({ line: (words) => svgOmissionNote(result.omitted.length, words) });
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

  /** V165-P6: looks for the page's export settings only now, so that no change of the page does. */
  const runSaved = () => {
    const document = editor.query({ type: 'document' });
    if (pageHasSettings(document, editor.query({ type: 'activePage' }))) {
      void run(() => exportBySettings(editor));
    } else setShown({ line: (words) => words['export.noneSaved'] });
  };

  return (
    <fieldset className="vs-export" data-testid="export-panel">
      <legend>{t('panel.export')}</legend>
      {quick ? (
        <>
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
            {selection.length > 0 && addButton}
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
        </>
      ) : (
        <>
          {settings === null ? (
            <p data-testid="export-mixed" style={{ margin: 0 }}>
              {t('export.mixed')}
            </p>
          ) : (
            <ExportSettingRows rows={settings} change={setSettings} remove={pressSettings} />
          )}
          <Row>{addButton}</Row>
        </>
      )}
      <button
        ref={exporter}
        type="button"
        data-testid="export-button"
        disabled={disabled}
        onClick={() => void run(exportShown)}
        title={file}
      >
        {label}
      </button>
      {selection.length === 0 && (
        <Row>
          <button
            type="button"
            data-testid="export-saved"
            disabled={busy || pageEmpty}
            onClick={runSaved}
          >
            {t('export.saved')}
          </button>
        </Row>
      )}
      {message !== null && (
        <span ref={said} role="status" data-testid="export-message">
          {message}
        </span>
      )}
    </fieldset>
  );
}
