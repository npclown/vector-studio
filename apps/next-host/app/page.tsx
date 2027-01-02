'use client';

import {
  type Editor,
  type EditorEvent,
  type PagePoint,
  type GradientOverlay,
  type ImageCropOverlay,
  type PathEditOverlay,
  type Platform,
  type TextStyle,
} from '@vector-studio/editor-core';
import {
  EditorCanvas,
  EditorProvider,
  createImageSource,
  subscribeImageNotices,
  useEditor,
  useEditorCommands,
  useEditorSelector,
} from '@vector-studio/react';
import {
  PageList,
  PanelProvider,
  focusInstanceAt,
  useInstanceFocus,
  ToolbarPrimaryRow,
  ToolbarSecondaryRow,
  usePanelErrors,
} from '@vector-studio/ui';
import { WebGpuUnavailableError } from '@vector-studio/webgpu-host';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { handleCursorAt, type HandleCursor } from '../src/m2-geometry';
import { cropCursorAt } from '../src/v83-image-crop';
import { gradientCursorAt } from '../src/v91-gradient-handles';
import { handleCursorCss } from '../src/v28-handle-cursor';
import { useStudioContextMenu } from '../src/v25-context-menu';
import {
  attachPersistence,
  createPressGate,
  inlineImages,
  keepsOtherCopy,
  newerPersistNote,
  offersDiscard,
  offersOverwrite,
  PERSIST_DATABASE_NAME,
  persistQuery,
  persistStatusLabel,
  studioPersistLabel,
  restoreEnvelope,
  saveFileText,
  SAVE_FILE_NAME,
  type PersistenceSession,
  type PersistStatus,
} from '../src/m5-persistence';
import {
  registerTestFont,
  runHostEffect,
  textFixtureQuery,
  textTestHook,
  type HostCompositionState,
  type TestFontStatus,
  type TextTestHook,
} from '../src/m6a-text-host';
import {
  createTextEditLog,
  TEXT_EDIT_TOOL_STYLE,
  textEditMarkers,
  type TextEditMarkers,
  type TextEditTestHook,
} from '../src/m6b-text-edit';
import {
  BENCH_CANVAS,
  benchAside,
  benchDatabaseName,
  benchComposition,
  benchTextFont,
  pageBench,
} from '../src/e26-bench';
import { CanvasSide, M8_LIST_CSS, hostContributions } from '../src/m8-layout';
import { faultPanelsQuery, testUiExtension } from '../src/m8-test-panels';
import { StudioShell, studioLayout, type StudioCanvasSize } from '../src/v25-studio';
import {
  canvasTextStyle,
  caretColour,
  readableStrokeColor,
  readableTextStyle,
} from '../src/v25-text-colour-default';
import { textEditBox } from '../src/v25-text-box';
import { NewFileButton } from '../src/v51-new-file-button';
import { browserFileRecords } from '../src/v66-file-records';
import {
  downloadText,
  FileSection,
  ranChange,
  useFileChanges,
  type FileChanges,
} from '../src/v66-files';
import { VersionHistory } from '../src/v158-version-history';
import { PageLocale, useStudioWords, useTitledPanels } from '../src/v162-locale';
import {
  attachStoredFiles,
  downloadName,
  fileStatus,
  NO_FILE_STATUS,
  UNTITLED,
  type FileStatus,
  type StoredFiles,
} from '../src/v66-stored-files';
import type { StudioMessages } from '../src/v162-studio-messages';
import { SelectionOverlay } from '../src/overlay';
import { GridsAndGuides, Rulers, useGuideDrag } from '../src/v38-rulers';
import { placePagePoint, useDistancePointer } from '../src/v100-distances';
import { cornerCursorAt } from '../src/v107-corner-handles';
import { spacingCursorAt, useSpacingPointer } from '../src/v148-spacing-handles';
import { arcCursorAt } from '../src/v131-arc-handles';
import { outlineColour, pageBackground } from '../src/v155-outline-model';
import { OutlineView } from '../src/v155-outline-view';
import { createWebGpuRenderer } from '../src/webgpu-renderer';
import type { ClusterRead, ClusterRect, FrameCrop, TextScene } from '../src/m6c-text-probe';
import type {
  FlowedReference,
  MinimumFontSize,
  PlacedReference,
  PlacedReferenceOptions,
} from '../src/m6c-text-reference';

// P5-U6 (P5 plan, section 6): the P5 editor page. Its static module graph is React and the
// editor packages only; the renderer is created in the canvas effect (see webgpu-renderer.ts).
// M1-U5 (M1 contract, M1-A12): every M1 tool, the group commands, a page switcher, and the M1
// containers fixture with `?fixture=containers`, shown at zoom 2.
// M2-U8 (M2 contract, M2-A13): the default keymap and the DOM clipboard events through
// EditorCanvas, zoom controls with the current zoom, the snap overlay, the scope indicator and
// the rotate cursor; the toolbar's ungroup selects the released children as the `ungroup` action
// does (M2-U1 note 3). The toolbar lists the built-in tools only (M2-U7 note 8).
// M3-U4 (M3 contract, M3-A12): the path edit anchor overlay from the `pathOverlay` query, a
// toggle-closed button that runs what the unbound `togglePathClosed` action runs (M3-Q11), and
// the M3 path-edit fixture with `?fixture=path-edit`, shown at zoom 1.
// M5-U4 (M5 contract, sections 3 and 5.3): "Save file" and "Open file" (the envelope text), and
// where `persistQuery` turns it on (the studio by default, V-43) the IndexedDB restore and
// autosave (src/m5-persistence.ts), its status, "Discard stored document" after a failed restore,
// "Save this version" after a conflict, and the test hook's `persistence.flush`.
// M7-U6 (M7 contract, M7-A11): "symbol", "instance" and "detach" buttons for the `createSymbol`,
// `createInstance` and `detachInstances` commands beside the page switcher (no key is bound),
// and the M7 symbols fixture with `?fixture=symbols`, shown at zoom 2.
// M6a-U5 (M6a contract, section 5): the editor and its text-dom port are created together in a
// client effect (src/m6a-text-host.ts), never during render or prerender, and the effect's
// cleanup disposes the port, so the page prerenders a placeholder; `?fixture=text` registers the
// committed test font, waits for it to settle and loads the M6a text fixture at zoom 2; the test
// hook's `text` member exposes the port and the test font (M6a-A11).
// M4-U4 (M4 contract, section 8): the appearance panel (src/m4-appearance-panel.tsx) to the right
// of the canvas, so the toolbar rows and the canvas keep their place; one committed edit is one
// `setStyle` command. `?fixture=appearance` loads the M4 host fixture (H1 to H9, M4-A12) at zoom
// 1; the headed spec sets the camera to its pixel-centre position per DPR.
// E26-U1b (E26 contract, section 3.3): with `?bench=1` (src/e26-bench.ts) the canvas is the E26
// viewport, `doc=` loads a scenario document from `/e26-bench-doc.json` (exempt from the "persistence
// wins" rule), `persist=1` restores from a fresh per-run database and records every autosave
// write, and `window.__e26Bench` drives and measures the run. Without `?bench=1` none of it exists.
// M6b-U9 (M6b contract, sections 3.2, 4.5 and M6b-A12, A13): a "text" tool button (the `text`
// tool, `T`), the text edit caret, selection and composition underline drawn from the
// `textEditOverlay` query (src/m6b-text-edit.ts), re-read on every snapshot change and on each
// `textLayout` session event; `?fixture=text-edit` registers the test font, loads the M6b edit
// fixture at zoom 2 and sets the text tool style to the test font (M6b-Q7 (a)); the test hook's
// `textEdit` member logs DOM focus, prevention, key, input, composition and clipboard events.
// M6c-U2 (M6c contract, section 5): the renderer draws text (`text: 'atlas'`), so `?fixture=text`
// and `?fixture=text-edit` show their text; `?fixture=text-gpu` registers the test font and loads
// the M6c GPU text fixture at zoom 1 (page `agreement`, then `scene`); the test hook's `text`
// member gains `scene()`, `readCluster(id, index)` and `clusterRects(id)` from the cluster probe
// (src/m6c-text-probe.ts), which is imported only under `?test=1`.
// M6c-U3 (M6c contract, sections 5 and 6.1, U2 note 3): the hook's `text` member gains
// `reference(id)` (the flowed DOM block), `reference(id, index)` (the placed DOM cluster, read back
// by `readReference` from the spec's screenshot), `clearReference()` and `minimumFontSize()`, with
// text-dom's reference styles (src/m6c-text-reference.ts), also imported only under `?test=1`.
// M8-U6 (MVP M8 contract, section 8, M8-N1 to M8-N6): the page is composed from
// `@vector-studio/ui`: toolbar row 1 (`ToolbarPrimaryRow`: the built-in and extension tools and the
// edit actions, then the host's `star` button and file controls), row 2 (`PageList` on the left,
// then `ToolbarSecondaryRow`: zoom and symbols), and the canvas row's right column (src/m8-layout.tsx:
// `LayerTree`, `PropertyPanel` with the moved M4 Appearance section, then `EditorPanels` with the
// `ext.star` sample panel, src/m8-star-panel.tsx). The canvas origin is the 17a2b0a one (M8-N3).
// `?test=1&faults=1` also registers the `test.ui` fault panels (src/m8-test-panels.tsx); panel
// errors show in the status under `panel-error`. `?bench=1` keeps the 17a2b0a Appearance aside
// and mounts none of the M8 sections or panels (M8-N5).
// M9-U1 (M9 contract, section 4): `?bench=1&ui=1` mounts the right column (with the host's UI
// extensions) instead, the canvas keeping its size and origin; `?bench=1&doc=m9-v2` registers
// the test font before the bench load, with the test family as text-dom's fallback family, and
// hands the bench the registration for the font-load change.

const WIDTH = 960;
const HEIGHT = 640;
/** The `?fixture=` documents and the camera each is shown at. */
const FIXTURES: Readonly<
  Record<
    string,
    Readonly<{
      url: string;
      camera: { position: { x: number; y: number }; zoom: number };
      /** Waits for the test font registration before loading (M6a-U5). */
      font?: true;
      /** The text tool style set after loading (M6b-U9). */
      textStyle?: TextStyle;
    }>
  >
> = {
  containers: { url: '/m1-containers.json', camera: { position: { x: -20, y: -20 }, zoom: 2 } },
  'path-edit': { url: '/m3-path-edit.json', camera: { position: { x: 0, y: 0 }, zoom: 1 } },
  symbols: { url: '/m7-symbols.json', camera: { position: { x: -20, y: -20 }, zoom: 2 } },
  'v37-variants': {
    url: '/v37-variants.json',
    camera: { position: { x: -40, y: -40 }, zoom: 2 },
  },
  text: { url: '/m6a-text.json', camera: { position: { x: -20, y: -20 }, zoom: 2 }, font: true },
  'text-edit': {
    url: '/m6b-text-edit.json',
    camera: { position: { x: 0, y: 0 }, zoom: 2 },
    font: true,
    textStyle: TEXT_EDIT_TOOL_STYLE,
  },
  appearance: { url: '/m4-appearance.json', camera: { position: { x: 0, y: 0 }, zoom: 1 } },
  'text-gpu': {
    url: '/m6c-text-gpu.json',
    camera: { position: { x: 0, y: 0 }, zoom: 1 },
    font: true,
  },
};
/** `Mod` is Meta on macOS (M2 contract, section 7); the editor reads no browser global itself. */
function hostPlatform(): Platform {
  return typeof navigator !== 'undefined' && /^Mac/u.test(navigator.platform) ? 'mac' : 'other';
}

/**
 * Test hook for the headed P5, M1, M2, M3, M4, M5, M6a, M6b and M7 specs: present only with
 * `?test=1`.
 */
declare global {
  interface Window {
    __p5Host?: Readonly<{
      editor: Editor;
      events: readonly EditorEvent[];
      /** M5 contract, section 5.3; resolves at once without persistence or autosave. */
      persistence: Readonly<{ flush(): Promise<void> }>;
      /**
       * M6a contract, section 5: the editor's text-dom port and the test font; M6c contract,
       * section 5: the probe's members (null and a rejection while no renderer exists).
       */
      text: TextTestHook & TextProbeHook & TextReferenceHook;
      /** M6b-U9: the DOM event log of text edit mode. */
      textEdit: TextEditTestHook;
    }>;
  }
}

/** M6c-U2: the cluster probe's hook members; the module loads on first use. */
type TextProbeHook = Readonly<{
  scene(): Promise<TextScene | null>;
  readCluster(id: string, index: number): Promise<ClusterRead>;
  /** Test support for M6c-A04's per-cluster ink check: each cluster's port bitmap rectangle. */
  clusterRects(id: string): Promise<readonly ClusterRect[]>;
}>;

const textProbeHook: TextProbeHook = {
  scene: async () => (await import('../src/m6c-text-probe')).textScene(),
  readCluster: async (id, index) => (await import('../src/m6c-text-probe')).readCluster(id, index),
  clusterRects: async (id) => (await import('../src/m6c-text-probe')).clusterRects(id),
};

/** M6c-U3: the DOM reference's hook members; the module loads on first use. */
type TextReferenceHook = Readonly<{
  /** The flowed DOM block of a projected leaf (the layout term, recorded). */
  reference: {
    (id: string): Promise<FlowedReference>;
    /** Shows the placed DOM cluster `index`; screenshot its `clip`, then `readReference`. */
    (id: string, index: number, options?: PlacedReferenceOptions): Promise<PlacedReference>;
  };
  /** The shown placed cluster's screenshot (PNG, base64) as a device px crop; removes it. */
  readReference(pngBase64: string): Promise<FrameCrop>;
  clearReference(): Promise<void>;
  /** M6-S0's minimum-font-size probe in a font list and `lang`, with text-dom's styles. */
  minimumFontSize(fontList: string, lang: string): Promise<MinimumFontSize>;
}>;

function textReferenceHook(editor: Editor): TextReferenceHook {
  const load = () => import('../src/m6c-text-reference');
  async function reference(id: string): Promise<FlowedReference>;
  async function reference(
    id: string,
    index: number,
    options?: PlacedReferenceOptions,
  ): Promise<PlacedReference>;
  async function reference(id: string, index?: number, options?: PlacedReferenceOptions) {
    const loaded = await load();
    return index === undefined
      ? loaded.flowedReference(editor, id)
      : loaded.placeReference(editor, id, index, options);
  }
  return {
    reference,
    readReference: async (png) => (await load()).readReference(png),
    clearReference: async () => (await load()).clearReference(),
    minimumFontSize: async (fontList, lang) => (await load()).minimumFontSize(fontList, lang),
  };
}

/** The page's persistence state for the toolbar and status (section 5.3). */
type PersistenceView = Readonly<{
  /** null where persistence is off (`persistQuery`). */
  status: PersistStatus | null;
  discard(): void;
  /** V43-H3: "Save this version" over another tab's entry. */
  overwrite(): void;
  /** E26-U6a: the canvas press state; a release starts a write the press held. */
  onPressChange(pressed: boolean): void;
  /** V-66: the files stored in this browser, and the open one's name; null outside the studio. */
  files: Readonly<{ stored: StoredFiles; name: string }> | null;
}>;

/**
 * The `pathOverlay` query for the current document and path edit state. The query computes a new
 * value on each call (M3-U2 note 10), so it is memoized on its inputs rather than read through a
 * snapshot selector, which would see a new value on every read.
 */
function usePathOverlay(): PathEditOverlay | null {
  const editor = useEditor();
  const pathEdit = useEditorSelector((snapshot) => snapshot.pathEdit);
  const content = useEditorSelector((snapshot) => snapshot.document);
  const page = useEditorSelector((snapshot) => snapshot.activePage);
  return useMemo(
    () => (pathEdit === null ? null : editor.query({ type: 'pathOverlay' })),
    // The query reads the editor's current state, which these values identify.
    [editor, pathEdit, content, page],
  );
}

/** The `imageCropOverlay` query for the current document and crop mode (V-83), as above. */
function useImageCropOverlay(): ImageCropOverlay | null {
  const editor = useEditor();
  const crop = useEditorSelector((snapshot) => snapshot.imageCrop);
  const content = useEditorSelector((snapshot) => snapshot.document);
  return useMemo(
    () => (crop === null ? null : editor.query({ type: 'imageCropOverlay' })),
    // The query reads the editor's current state, which these values identify.
    [editor, crop, content],
  );
}

/** The `gradientOverlay` query for the current document and gradient edit mode (V-91), as above. */
function useGradientOverlay(): GradientOverlay | null {
  const editor = useEditor();
  const edit = useEditorSelector((snapshot) => snapshot.gradientEdit);
  const content = useEditorSelector((snapshot) => snapshot.document);
  return useMemo(
    () => (edit === null ? null : editor.query({ type: 'gradientOverlay' })),
    // The query reads the editor's current state, which these values identify.
    [editor, edit, content],
  );
}

/**
 * The `textEditOverlay` query in CSS px, recomputed on every snapshot change and on each
 * `textLayout` session event: a font load moves the caret with no snapshot change (M6b
 * contract, section 4.5), so the generation is counted from the editor's events.
 */
function useTextEditMarkers(): TextEditMarkers | null {
  const editor = useEditor();
  const snapshot = useEditorSelector((value) => value);
  const [layouts, setLayouts] = useState(0);
  useEffect(
    () =>
      editor.subscribe((event) => {
        if (event.type === 'session' && event.field === 'textLayout') setLayouts((n) => n + 1);
      }),
    [editor],
  );
  return useMemo(
    () =>
      snapshot.textEdit === null
        ? null
        : textEditMarkers(editor.query({ type: 'textEditOverlay' }), snapshot.viewport),
    // The query reads the editor's current state, which the snapshot and the count identify.
    [editor, snapshot, layouts],
  );
}

/**
 * The host's `star` button (P5-U6), placed in toolbar row 1 after the UI package's controls: it
 * runs `ext.star.create` with the frame the P5 spec expects.
 */
function StarButton() {
  const execute = useEditorCommands();
  return (
    <button
      type="button"
      data-testid="star"
      onClick={() =>
        execute({
          type: 'runCommand',
          id: 'ext.star.create',
          args: { frame: { x: 360, y: 220, width: 160, height: 160 } },
        })
      }
    >
      star
    </button>
  );
}

/**
 * M8-N3 rule 1 (M8-U6): keeps toolbar row 1 at its 17a2b0a height, so the canvas origin is
 * unchanged. At 17a2b0a row 1 was wider than the viewport, so its flex items shrank and the
 * two-word labels ("toggle closed", "Save file", "Open file") wrapped onto two lines; the row now
 * fits, its labels stay on one line, and this hidden, zero-width element holds the row's height
 * at that of a wrapped button: two lines in the browser's control font (`-webkit-small-control`,
 * the user-agent font of a button) with a button's 1 px padding and 2 px border above and below.
 * It is not interactive and has no name.
 */
function RowHeightStrut() {
  return (
    <span
      aria-hidden
      data-testid="row-1-strut"
      style={{
        display: 'inline-block',
        visibility: 'hidden',
        width: 0,
        overflow: 'hidden',
        font: '-webkit-small-control',
        lineHeight: 'normal',
        paddingBlock: 1,
        borderBlock: '2px solid transparent',
        boxSizing: 'border-box',
      }}
    >
      &nbsp;
      <br />
      &nbsp;
    </span>
  );
}

/** Downloads the envelope text of the committed document and the active page. */
function downloadFile(
  editor: Editor,
  fileName: string,
  onFileStatus: (status: FileStatus) => void,
  messages: StudioMessages,
) {
  downloadText(saveFileText(editor), fileName);
  onFileStatus({ text: messages['fileStatus.saved'], whole: false });
}

/**
 * M5 contract, section 3: "Save file" downloads the envelope text of the committed document and
 * the active page; "Open file" restores a file through `restoreEnvelope` (section 5.2) and shows
 * `code path` on failure, loading nothing. The studio adds "New file" (V-51), and where the
 * browser stores files both make a new one (V66-H6).
 */
function FileControls({
  saveName = SAVE_FILE_NAME,
  onFileStatus,
  studio,
}: {
  /** The download name of "Save file". */
  saveName?: string;
  onFileStatus: (status: FileStatus) => void;
  /** Absent outside the studio, which alone has "New file". */
  studio?: Readonly<{
    /** Saved work is being opened. */
    opening: boolean;
    files: StoredFiles | null;
    changes: FileChanges;
  }>;
}) {
  const editor = useEditor();
  const { t, messages } = useStudioWords();
  const input = useRef<HTMLInputElement>(null);
  const save = () => downloadFile(editor, saveName, onFileStatus, messages);
  const files = studio?.files ?? null;
  const create = async () => {
    const result = await studio?.changes.run((leaving) => files!.create(leaving));
    if (result === undefined || !ranChange(result)) return;
    onFileStatus(fileStatus(result, messages));
  };
  const open = async (file: File) => {
    let text: string;
    try {
      text = await file.text();
    } catch {
      // A host-local status in the `code path` style; not a persistence code.
      onFileStatus(fileStatus({ ok: false, code: 'file.read-failed', path: '' }, messages));
      return;
    }
    const result =
      files === null || studio === undefined
        ? restoreEnvelope(editor, text)
        : await studio.changes.run((leaving) => files.openText(text, file.name, leaving));
    if (!ranChange(result)) return;
    onFileStatus(fileStatus(result, messages, messages['fileStatus.opened']));
  };
  return (
    <span role="group" aria-label={t('file.group')} style={{ display: 'flex', gap: 8 }}>
      {studio !== undefined && (
        <NewFileButton
          opening={studio.opening}
          onNew={files === null ? undefined : () => void create()}
          onSave={save}
          onFileStatus={onFileStatus}
        />
      )}
      <button type="button" data-testid="save-file" onClick={save}>
        {t('file.save')}
      </button>
      <button
        type="button"
        data-testid="open-file-button"
        disabled={studio?.opening === true}
        onClick={() => input.current?.click()}
      >
        {t('file.open')}
      </button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        data-testid="open-file"
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          // Clear the input so the same file can be opened again.
          event.currentTarget.value = '';
          if (file !== undefined) void open(file);
        }}
      />
    </span>
  );
}

/** V-25: the persistence status and its discard control, for the studio's status bar. */
function StudioPersistence({ persistence }: { persistence: PersistenceView }) {
  const { t, messages } = useStudioWords();
  const { status } = persistence;
  if (status === null) return null;
  return (
    <span
      data-testid="studio-persist"
      data-persist={status.state}
      data-code={status.state === 'error' ? status.code : ''}
      {...(status.state === 'error' ? { className: 'vs-error', role: 'alert' } : {})}
    >
      {studioPersistLabel(status, messages)}{' '}
      {offersOverwrite(status) && (
        <button type="button" onClick={persistence.overwrite}>
          {t('persist.overwrite')}
        </button>
      )}
      {offersDiscard(status) && (
        <button type="button" onClick={persistence.discard}>
          {t('persist.discard')}
        </button>
      )}
    </span>
  );
}

function Status({
  errors,
  renderer,
  fixture,
  file,
  persistence,
  textFont,
}: {
  errors: readonly string[];
  renderer: string;
  fixture: string;
  file: string;
  persistence: PersistenceView;
  textFont: TestFontStatus;
}) {
  const revision = useEditorSelector((snapshot) => snapshot.revision);
  const page = useEditorSelector((snapshot) => snapshot.activePage);
  const count = useEditorSelector(
    (snapshot) =>
      snapshot.document.pages.find((value) => value.id === snapshot.activePage)?.children.length ??
      0,
  );
  const selected = useEditorSelector((snapshot) => snapshot.selection.length);
  const scope = useEditorSelector((snapshot) => snapshot.scope);
  const scopeName = useEditorSelector((snapshot) =>
    snapshot.scope === null ? null : (snapshot.document.nodes[snapshot.scope]?.name ?? null),
  );
  // M8-N2: panel errors under their own test ID, never `error`.
  const panelErrors = usePanelErrors();
  return (
    <p
      data-testid="status"
      data-revision={revision}
      data-page={page}
      data-nodes={count}
      data-selected={selected}
      data-renderer={renderer}
      data-fixture={fixture}
      data-scope={scope ?? ''}
      data-text-font={textFont}
      style={{ padding: 8 }}
    >
      revision {revision}, {count} nodes, {selected} selected
      <span data-testid="scope-label" style={{ display: 'block' }}>
        scope: {scope === null ? 'page' : `${scopeName ?? ''} (${scope})`}
      </span>
      {fixture === 'ignored' && (
        <span data-testid="fixture-ignored" style={{ display: 'block' }}>
          fixture ignored: persist=1 wins over fixture=
        </span>
      )}
      {persistence.status !== null && (
        <span
          data-testid="persist-status"
          data-persist={persistence.status.state}
          data-code={persistence.status.state === 'error' ? persistence.status.code : ''}
          data-path={persistence.status.state === 'error' ? persistence.status.path : ''}
          style={{ display: 'block' }}
        >
          {persistStatusLabel(persistence.status)}{' '}
          {offersDiscard(persistence.status) && (
            <button type="button" data-testid="persist-discard" onClick={persistence.discard}>
              Discard stored document
            </button>
          )}
          {offersOverwrite(persistence.status) && (
            <button type="button" data-testid="persist-overwrite" onClick={persistence.overwrite}>
              Save this version
            </button>
          )}
          {newerPersistNote(persistence.status) !== null && (
            <span data-testid="persist-newer" style={{ display: 'block' }}>
              {newerPersistNote(persistence.status)}
            </span>
          )}
        </span>
      )}
      {file !== '' && (
        <span data-testid="file-status" style={{ display: 'block' }}>
          file: {file}
        </span>
      )}
      {errors.map((error) => (
        <span key={error} data-testid="error" style={{ display: 'block', color: '#b00' }}>
          {error}
        </span>
      ))}
      {panelErrors.map((error) => (
        <span
          key={`${error.code} ${error.panel}`}
          data-testid="panel-error"
          data-code={error.code}
          data-panel={error.panel}
          style={{ display: 'block', color: '#b00' }}
        >
          {error.code} {error.panel}
        </span>
      ))}
    </p>
  );
}

function Surface({
  persistence,
  testFont,
  textFont,
}: {
  persistence: PersistenceView;
  testFont: Promise<'loaded' | 'error'> | null;
  textFont: TestFontStatus;
}) {
  const editor = useEditor();
  const execute = useEditorCommands();
  const snapshot = useEditorSelector((value) => value);
  const [errors, setErrors] = useState<readonly string[]>([]);
  // V-50: set while the canvas has no WebGPU; the studio's guide shows it instead of the status bar.
  const [webGpuError, setWebGpuError] = useState<WebGpuUnavailableError | null>(null);
  const [renderer, setRenderer] = useState('pending');
  const [fixture, setFixture] = useState('none');
  const [file, setFile] = useState(NO_FILE_STATUS);
  const { messages } = useStudioWords();
  // V-32 (V32-H1): the image source over the editor's document, and the renderer factory that
  // gives the service it, so image fills draw. One per editor, stable across renders.
  const imageSource = useMemo(
    () => createImageSource(() => editor.getSnapshot().document),
    [editor],
  );
  const createRenderer = useMemo(() => createWebGpuRenderer(imageSource), [imageSource]);
  // The source is released when the editor changes or the page unmounts. A development remount
  // (strict mode) runs the cleanup and the effect back to back, so the release waits a task and
  // the effect cancels it.
  const releasing = useRef<{
    source: typeof imageSource;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  useEffect(() => {
    // Only a release of this same source is cancelled: another source's is left to run.
    if (releasing.current?.source === imageSource) clearTimeout(releasing.current.timer);
    return () => {
      releasing.current = {
        source: imageSource,
        timer: setTimeout(() => imageSource.dispose(), 0),
      };
    };
  }, [imageSource]);
  // V32-H2: files a paste, drop or picker skipped show as a file status line.
  useEffect(
    () =>
      subscribeImageNotices(editor, (notice) =>
        setFile({
          text: `${notice.code}${notice.reason === undefined ? '' : ` (${notice.reason})`}: ${notice.files.join(', ')}`,
          whole: false,
        }),
      ),
    [editor],
  );
  const bench = useMemo(() => pageBench(), []);
  const width = bench === null ? WIDTH : BENCH_CANVAS.width;
  const height = bench === null ? HEIGHT : BENCH_CANVAS.height;
  useEffect(() => {
    // E26-U1b: the bench loader, for `?bench=1&doc=` only; persistence does not win over it.
    const doc = bench?.query.doc ?? null;
    if (doc === null) return;
    let live = true;
    setFixture('loading');
    void (async () => {
      try {
        // M9-U1: the v2 document lays out with the registered test font from its first layout;
        // a failed registration fails the load rather than laying out in system fallbacks.
        if (doc === 'm9-v2') {
          const font = testFont === null ? 'none' : await testFont;
          if (font !== 'loaded') throw new Error(`m9-v2: the test font did not load (${font})`);
        }
        if (!live) return;
        const url = `/e26-bench-doc.json?doc=${doc}`;
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
        const document: unknown = await response.json();
        if (!live) return;
        const result = execute({ type: 'loadDocument', document });
        if (!result.ok) throw new Error(`loadDocument: ${result.code} ${result.path ?? ''}`);
        setFixture('bench-loaded');
      } catch (error) {
        if (!live) return;
        setFixture('error');
        setErrors((list) => [...list, String(error)]);
      }
    })();
    return () => {
      live = false;
    };
  }, [bench, execute, testFont]);
  useEffect(() => {
    if (bench !== null) return;
    // Section 5.3: with `?persist=1` the fixture is ignored, and the status says so.
    if (persistQuery(window.location.search).fixtureIgnored) {
      setFixture('ignored');
      return;
    }
    const name = new URLSearchParams(window.location.search).get('fixture');
    const entry = name === null || !Object.hasOwn(FIXTURES, name) ? undefined : FIXTURES[name];
    if (entry === undefined) return;
    const { url, camera, font, textStyle } = entry;
    let live = true;
    setFixture('loading');
    void (async () => {
      try {
        // M6a-U5: the fixture loads after the test font settles, loaded or not (the status shows
        // which), so its first layouts see the registered face.
        if (font === true && testFont !== null) await testFont;
        if (!live) return;
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
        const document: unknown = await response.json();
        if (!live) return;
        const result = execute({ type: 'loadDocument', document });
        if (!result.ok) throw new Error(`loadDocument: ${result.code} ${result.path ?? ''}`);
        execute({ type: 'setViewport', camera });
        if (textStyle !== undefined) execute({ type: 'setTextToolStyle', style: textStyle });
        setFixture('loaded');
      } catch (error) {
        if (!live) return;
        setFixture('error');
        setErrors((list) => [...list, String(error)]);
      }
    })();
    return () => {
      live = false;
    };
  }, [bench, execute, testFont]);
  // V-25: the studio layout for a person opening the page; the M8 layout for specs and benches.
  const studio = useMemo(() => bench === null && studioLayout(window.location.search), [bench]);
  // V-66: opening, making and leaving the files stored in this browser.
  // V76-H1: a stored file's download carries its name.
  const saveName =
    persistence.files === null ? SAVE_FILE_NAME : downloadName(persistence.files.name);
  const fileChanges = useFileChanges({
    conflict: keepsOtherCopy(persistence.status),
    onSave: () => downloadFile(editor, saveName, setFile, messages),
    onFileStatus: setFile,
  });
  // The handle box follows the snapshot: this component re-renders on every editor change.
  const handles = editor.query({ type: 'handles' });
  // V-107: so do the corner radius handles, which also follow the zoom and the tool.
  const cornerHandles = editor.query({ type: 'cornerHandles' });
  // V-148: and the gap and padding handles, which also follow their own drag.
  const spacingHandles = editor.query({ type: 'spacingHandles' });
  const spacingPointer = useSpacingPointer();
  // V-131: and the arc handles.
  const arcHandles = editor.query({ type: 'arcHandles' });
  const pathOverlay = usePathOverlay();
  const imageCrop = useImageCropOverlay();
  const gradient = useGradientOverlay();
  const textEdit = useTextEditMarkers();
  // V-37 section 6.3: the focused layer of an instance, outlined in the overlay.
  const instanceFocus = useInstanceFocus();
  const focusBox =
    instanceFocus === null
      ? null
      : editor.query({
          type: 'instanceLayerCorners',
          id: instanceFocus.instance,
          node: instanceFocus.layer,
        });
  // V-28: the resize cursor over a handle and the rotate cursor over a rotate zone, both turned to
  // the box, while no button is held; during the drag a press there starts it stays at its
  // press-time angle (the hover does not run while a button is held).
  const [handleCursor, setHandleCursor] = useState<HandleCursor | null>(null);
  // V145-T2: the hand tool's pointer is a closed hand while a press is held.
  const [grabbing, setGrabbing] = useState(false);
  // V-83, V-91: the cursors of crop and gradient edit mode do not outlast them.
  const cropping = snapshot.imageCrop !== null;
  const grading = snapshot.gradientEdit !== null;
  useEffect(() => setHandleCursor(null), [cropping, grading]);
  const [penCursor, setPenCursor] = useState<PagePoint | null>(null);
  const hover = (event: PointerEvent<HTMLDivElement>) => {
    const canvas = event.currentTarget.querySelector('canvas');
    // V-25 slice 8: no pen segment to the pointer while a button is held (a handle drag).
    if (event.buttons !== 0) setPenCursor(null);
    if (canvas === null || event.buttons !== 0) return;
    const current = editor.getSnapshot();
    const box = editor.query({ type: 'handles' });
    // V-25 slice 8: the pen previews its next segment to the pointer.
    if (current.overlay?.kind === 'path') {
      const { position, zoom } = current.viewport;
      const rect = canvas.getBoundingClientRect();
      setPenCursor({
        x: position.x + (event.clientX - rect.left - canvas.clientLeft) / zoom,
        y: position.y + (event.clientY - rect.top - canvas.clientTop) / zoom,
      });
    } else setPenCursor(null);
    let zone: HandleCursor | null = null;
    // V108-T2: the scale tool has the select tool's handles and cursors.
    const selects = current.tool === 'select' || current.tool === 'scale';
    if (selects && (box !== null || imageCrop !== null || gradient !== null)) {
      const { position, zoom } = current.viewport;
      const rect = canvas.getBoundingClientRect();
      const point = {
        x: position.x + (event.clientX - rect.left - canvas.clientLeft) / zoom,
        y: position.y + (event.clientY - rect.top - canvas.clientTop) / zoom,
      };
      // V-83, V-91: crop and gradient edit mode have cursors of their own, no selection handles.
      if (imageCrop !== null) zone = cropCursorAt(imageCrop, point, zoom);
      else if (gradient !== null) zone = gradientCursorAt(gradient, point, zoom);
      else if (box !== null) {
        // V107-U2, V131-H2, V148-U3: a corner radius, arc or spacing handle lies inside the box,
        // where a resize handle in reach wins, and a corner radius handle over a spacing handle.
        const corners = editor.query({ type: 'cornerHandles' });
        const arc = editor.query({ type: 'arcHandles' });
        const spacing = editor.query({ type: 'spacingHandles' });
        // V174-E7: a selection with a section has no rotate zone.
        const turns = !current.selection.some(
          (id) => current.document.nodes[id]?.type === 'section',
        );
        zone =
          handleCursorAt(box, point, zoom, turns) ??
          (corners === null ? null : cornerCursorAt(corners, point, zoom)) ??
          (arc === null ? null : arcCursorAt(arc, point, zoom)) ??
          (spacing === null ? null : spacingCursorAt(spacing, point, zoom));
      }
    }
    // Set only when it changes, so a hover does not re-render the page on every move.
    setHandleCursor((previous) =>
      previous?.kind === zone?.kind && previous?.angle === zone?.angle ? previous : zone,
    );
  };
  // V-25 slice 7: the empty canvas is black, so the studio starts the text tool white (a plain-text
  // paste outside text edit mode uses it too); a press then picks black or white from its backdrop.
  useEffect(() => {
    if (!studio) return;
    const style = canvasTextStyle(editor.getSnapshot().textStyle);
    if (style !== null) editor.execute({ type: 'setTextToolStyle', style });
  }, [editor, studio]);
  // V-25 slice 7: before a text tool press reaches the canvas, the studio switches the text tool
  // between black and white so new text reads against what lies under the press.
  const readableText = (event: PointerEvent<HTMLDivElement>) => {
    const current = editor.getSnapshot();
    const canvas = event.currentTarget.querySelector('canvas');
    if (event.button !== 0 || current.tool !== 'text' || current.textEdit !== null) return;
    if (canvas === null) return;
    const { position, zoom } = current.viewport;
    const rect = canvas.getBoundingClientRect();
    const point = {
      x: position.x + (event.clientX - rect.left - canvas.clientLeft) / zoom,
      y: position.y + (event.clientY - rect.top - canvas.clientTop) / zoom,
    };
    const style = readableTextStyle(current.document, current.activePage, point, current.textStyle);
    if (style !== null) editor.execute({ type: 'setTextToolStyle', style });
  };
  // V-25 slice 7: the caret contrasts with what lies under it (the empty canvas is black).
  const studioCaretColour = () => {
    if (textEdit?.caret == null) return undefined;
    // V155-H4: the outline view draws no fill that the caret could lie on.
    if (snapshot.outlineView) {
      return outlineColour(pageBackground(snapshot.document, snapshot.activePage));
    }
    const { position, zoom } = snapshot.viewport;
    const { x1, y1, x2, y2 } = textEdit.caret;
    const point = {
      x: position.x + (x1 + x2) / 2 / zoom,
      y: position.y + (y1 + y2) / 2 / zoom,
    };
    return caretColour(snapshot.document, snapshot.activePage, point);
  };
  // V-25 slice 10: the studio's right click menu on the canvas.
  const contextMenu = useStudioContextMenu(editor, studio);
  // V-38: rulers on in the studio from the start; guides dragged from them (V38-H1, H2).
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const guideDrag = useGuideDrag(editor, canvasHostRef);
  useEffect(() => {
    if (studio) editor.execute({ type: 'setRulersVisible', visible: true });
    // V-41 contract, V41-H2: the studio starts with the canvas and layout grids hidden.
    if (studio) editor.execute({ type: 'setLayoutGridsVisible', visible: false });
  }, [editor, studio]);
  // V-100: the distances from the selection to the layer under the pointer while Alt is held,
  // asked for the pointer's place under this render's camera (V100-H2).
  const distancePointer = useDistancePointer(editor, hostPlatform());
  const distances =
    distancePointer.place === null
      ? null
      : editor.query({
          type: 'distances',
          point: placePagePoint(distancePointer.place, snapshot.viewport),
          deep: distancePointer.place.deep,
        });
  const measured = distances !== null;
  useEffect(() => {
    if (measured) distancePointer.drawn();
  });
  // V-25: the canvas host, at the fixed size of the M8 layout or the studio's measured size.
  const canvasHost = (size: StudioCanvasSize) => (
    <div
      ref={canvasHostRef}
      data-testid="canvas-host"
      data-cursor={
        snapshot.tool === 'eyedropper'
          ? 'eyedropper'
          : snapshot.tool === 'hand'
            ? grabbing
              ? 'grabbing'
              : 'grab'
            : (handleCursor?.kind ?? 'default')
      }
      style={{
        width: size.width,
        // V-39 contract, E7: a crosshair while the eyedropper is active.
        cursor:
          snapshot.tool === 'eyedropper'
            ? 'crosshair'
            : (guideDrag.cursor ??
              // V145-T2.
              (snapshot.tool === 'hand'
                ? grabbing
                  ? 'grabbing'
                  : 'grab'
                : handleCursorCss(handleCursor))),
      }}
      onPointerMove={(event) => {
        hover(event);
        spacingPointer.onPointer(event);
        distancePointer.onPointerMove(event);
        if (studio) guideDrag.onPointerMove(event);
      }}
      onPointerDownCapture={
        studio
          ? (event) => {
              guideDrag.onPointerDownCapture(event);
              if (!event.isPropagationStopped()) readableText(event);
            }
          : undefined
      }
      onPointerDown={(event) => {
        spacingPointer.onPointer(event);
        if (event.button === 0 || event.button === 1) setGrabbing(true);
      }}
      onPointerUp={(event) => {
        spacingPointer.onPointer(event);
        setGrabbing(false);
      }}
      onPointerCancel={() => {
        spacingPointer.onPointerLeave();
        setGrabbing(false);
      }}
      onContextMenu={contextMenu.onContextMenu}
      onPointerLeave={() => {
        setHandleCursor(null);
        setPenCursor(null);
        spacingPointer.onPointerLeave();
        distancePointer.onPointerLeave();
        guideDrag.onPointerLeave();
      }}
    >
      <EditorCanvas
        width={size.width}
        height={size.height}
        createRenderer={createRenderer}
        onRendererError={(error) => {
          setRenderer('error');
          const unavailable = error instanceof WebGpuUnavailableError;
          setWebGpuError(unavailable ? error : null);
          if (!studio || !unavailable) setErrors((list) => [...list, String(error)]);
        }}
        onRendererReady={() => {
          setRenderer('ready');
          setWebGpuError(null);
        }}
        onPressChange={persistence.onPressChange}
        onCanvasDoubleClick={(point) => focusInstanceAt(editor, point)}
        style={{ border: '1px solid #ccc' }}
      >
        {studio ? <OutlineView width={size.width} height={size.height} /> : null}
        {studio ? (
          <GridsAndGuides width={size.width} height={size.height} drag={guideDrag.drag} />
        ) : null}
        <SelectionOverlay
          snapshot={snapshot}
          handles={handles}
          instanceFocus={focusBox}
          pathOverlay={pathOverlay}
          imageCrop={imageCrop}
          gradient={gradient}
          cornerHandles={cornerHandles}
          spacing={
            spacingHandles === null ? null : { handles: spacingHandles, pointer: spacingPointer }
          }
          arcHandles={arcHandles}
          textEdit={textEdit}
          textBox={studio ? textEditBox(snapshot) : null}
          caretColour={(studio ? studioCaretColour() : undefined) ?? '#000'}
          penCursor={snapshot.overlay?.kind === 'path' ? penCursor : null}
          distances={distances}
          width={size.width}
          height={size.height}
        />
        {studio ? (
          <Rulers width={size.width} height={size.height} handles={handles} host={canvasHostRef} />
        ) : null}
      </EditorCanvas>
      {contextMenu.menu}
    </div>
  );
  if (studio) {
    const opening = persistence.status?.state === 'restoring';
    const { files } = persistence;
    return (
      <StudioShell
        canvas={canvasHost}
        fileControls={
          <FileControls
            saveName={saveName}
            onFileStatus={setFile}
            studio={{ opening, files: files?.stored ?? null, changes: fileChanges }}
          />
        }
        files={
          files === null ? null : (
            <>
              <FileSection
                files={files.stored}
                name={files.name}
                opening={opening}
                changes={fileChanges}
                onFileStatus={setFile}
              >
                {/* Keyed, so that a file opened meanwhile never shows this one's versions. */}
                <VersionHistory
                  key={files.stored.versions.file()}
                  versions={files.stored.versions}
                  fileName={files.name}
                  opening={opening}
                  changes={fileChanges}
                  onFileStatus={setFile}
                />
              </FileSection>
              {fileChanges.question}
            </>
          )
        }
        webGpuError={webGpuError}
        opening={opening}
        errors={errors}
        file={file}
        persistence={<StudioPersistence persistence={persistence} />}
      />
    );
  }
  return (
    <>
      <style>{M8_LIST_CSS}</style>
      <ToolbarPrimaryRow>
        <StarButton />
        <FileControls onFileStatus={setFile} />
        <RowHeightStrut />
      </ToolbarPrimaryRow>
      <div style={{ display: 'flex', gap: 8 }}>
        <PageList />
        <ToolbarSecondaryRow />
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        {canvasHost({ width, height })}
        <CanvasSide bench={benchAside(bench?.query ?? null)} height={height} />
      </div>
      <Status
        errors={errors}
        renderer={renderer}
        fixture={fixture}
        file={file.text}
        persistence={persistence}
        textFont={textFont}
      />
    </>
  );
}

/**
 * Section 5.3 and V-43: where persistence is on, open the store, restore, then attach autosave.
 * The effect's cleanup unsubscribes, disposes the autosave and closes the store, so a strict-mode remount
 * leaves one subscription and one connection. A hidden page flushes, best effort, and leaving with
 * unsaved work asks first (V43-H2).
 */
function usePersistence(
  editor: Editor,
  baseDocument: ReturnType<Editor['getSnapshot']>['document'],
): PersistenceView & Readonly<{ session: { current: PersistenceSession | null } }> {
  const [status, setStatus] = useState<PersistStatus | null>(null);
  const session = useRef<PersistenceSession | null>(null);
  const [stored, setStored] = useState<StoredFiles | null>(null);
  const [name, setName] = useState(UNTITLED);
  // E26-U6a: no autosave write starts while a canvas press is in progress.
  const gate = useMemo(() => createPressGate(() => session.current), []);
  useEffect(() => {
    if (!persistQuery(window.location.search).persist) return;
    // E26-U1b: a bench run restores from its own empty database and records its writes.
    const bench = pageBench();
    const shared = {
      baseDocument,
      onStatus: setStatus,
      pressed: gate.pressed,
      // V179-H1: the bench keeps the measured M5 path.
      splitImages: bench === null && !inlineImages(window.location.search),
    };
    // V-66: the studio keeps several files; elsewhere there is the one entry `default`.
    const files =
      bench === null && studioLayout(window.location.search)
        ? attachStoredFiles(editor, { ...shared, records: browserFileRecords(), onName: setName })
        : null;
    const current =
      files ??
      attachPersistence(editor, {
        ...shared,
        ...(bench === null
          ? {}
          : {
              databaseName: benchDatabaseName(PERSIST_DATABASE_NAME),
              detectConflicts: false,
              wrapStore: (store) => bench.wrapStore(store),
            }),
      });
    setStored(files);
    session.current = current;
    const hidden = () => {
      if (document.visibilityState === 'hidden') void current.flush();
    };
    document.addEventListener('visibilitychange', hidden);
    const leaving = (event: BeforeUnloadEvent) => {
      if (!current.unsaved()) return;
      void current.flush();
      event.preventDefault();
    };
    if (bench === null) window.addEventListener('beforeunload', leaving);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('beforeunload', leaving);
      gate.cancel();
      current.dispose();
      if (session.current === current) session.current = null;
    };
  }, [editor, baseDocument, gate]);
  return {
    status,
    discard: () => void session.current?.discard(),
    overwrite: () => void session.current?.overwrite(),
    onPressChange: gate.onPressChange,
    files: stored === null ? null : { stored, name },
    session,
  };
}

/** The page once its editor exists: the persistence, the test hook and the surface. */
function Host({ state, textFont }: { state: HostCompositionState; textFont: TestFontStatus }) {
  const { editor } = state.composition;
  // The document when the page loaded: edits made during the read are saved or kept (V43-H5).
  const baseDocument = useMemo(() => editor.getSnapshot().document, [editor]);
  const persistence = usePersistence(editor, baseDocument);
  const { session } = persistence;
  useEffect(() => {
    const bench = pageBench();
    if (bench === null) return;
    bench.setEditor(editor);
    // M9-U1: the font-load change registers the committed test font on this page's port.
    const { textDom } = state.composition;
    bench.setFontPort({
      register: (family) => registerTestFont(textDom, family),
      generation: () => textDom.generation,
      subscribe: (listener) => textDom.subscribe(listener),
    });
    return () => {
      bench.setEditor(null);
      bench.setFontPort(null);
    };
  }, [editor, state]);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('test') !== '1') return;
    const events: EditorEvent[] = [];
    const unsubscribe = editor.subscribe((event) => events.push(event));
    const textEdit = createTextEditLog(window, () => document.activeElement);
    window.__p5Host = {
      editor,
      events,
      persistence: { flush: () => session.current?.flush() ?? Promise.resolve() },
      text: { ...textTestHook(state), ...textProbeHook, ...textReferenceHook(editor) },
      textEdit: textEdit.hook,
    };
    return () => {
      unsubscribe();
      textEdit.dispose();
      delete window.__p5Host;
    };
  }, [editor, session, state]);
  // M8-P1: the host's UI extensions, fixed for the page's lifetime (none with `?bench=1`).
  const contributions = useMemo(
    () => hostContributions(window.location.search, benchAside(pageBench()?.query ?? null)),
    [],
  );
  const titled = useTitledPanels(contributions);
  return (
    <EditorProvider editor={editor}>
      <PageLocale>
        <PanelProvider contributions={titled}>
          <main>
            <Surface persistence={persistence} testFont={state.testFont} textFont={textFont} />
          </main>
        </PanelProvider>
      </PageLocale>
    </EditorProvider>
  );
}

/**
 * M6a contract, section 5: the editor and its text-dom port are created in a client effect, so
 * the server and the first client render show a placeholder; the cleanup disposes the pair (under
 * strict mode the first pair is disposed and the second kept).
 */
export default function Page() {
  const [state, setState] = useState<HostCompositionState | null>(null);
  const [textFont, setTextFont] = useState<TestFontStatus>('none');
  const [hostError, setHostError] = useState<string | null>(null);
  useEffect(() => {
    let published: HostCompositionState | null = null;
    const cleanup = runHostEffect(
      {
        document,
        platform: hostPlatform(),
        // M8-N2: the `test.ui` editor extension owns the fault panels of `?test=1&faults=1`.
        extraExtensions: faultPanelsQuery(window.location.search) ? [testUiExtension] : [],
        // V-25 slice 3: in the studio layout a drawing tool hands over to Select after a shape.
        returnToSelect: studioLayout(window.location.search),
        // V-25 slice 4: and drawing or dropping a shape on a frame puts it inside the frame.
        adoptIntoFrames: studioLayout(window.location.search),
        // V-25 slice 8: and a new line or path is stroked to read on what lies under it.
        ...(studioLayout(window.location.search) ? { drawStrokeColor: readableStrokeColor } : {}),
        textFixture:
          textFixtureQuery(window.location.search) || benchTextFont(window.location.search),
        // M9-U1: `?bench=1&doc=m9-v2` lists the test family as the fallback family.
        ...benchComposition(window.location.search),
        publish: (value) => {
          published = value;
          setState(value);
        },
        onFontStatus: setTextFont,
      },
      setHostError,
    );
    return () => {
      cleanup();
      // No render keeps the disposed pair: a replacement published in the same flush wins.
      setState((current) => (current === published ? null : current));
    };
  }, []);
  if (state === null) {
    return (
      <main>
        <p
          data-testid="host-pending"
          data-host-error={hostError ?? undefined}
          style={{ padding: 8 }}
        >
          {hostError === null ? 'loading editor' : `editor failed: ${hostError}`}
        </p>
      </main>
    );
  }
  // Keyed per composition, so a replaced editor (Fast Refresh) resets the surface's state.
  return <Host key={state.id} state={state} textFont={textFont} />;
}
