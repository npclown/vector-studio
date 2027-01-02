import type { WebGpuUnavailableError } from '@vector-studio/webgpu-host';
import {
  ComponentList,
  EditorPanels,
  EditorToolbar,
  ExportPanel,
  ImportPanel,
  LayerTree,
  PageList,
  PropertyPanel,
  StylesPanel,
  VS_THEMES,
  ZoomMenu,
  shortcutFor,
  useEditorCommands,
  useEditorSelector,
  usePanelErrors,
  withShortcut,
  type ThemeName,
} from '@vector-studio/ui';
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ArtboardLabels, ArtboardList, ArtboardPresets } from './v25-artboards';
import { starData } from './m8-star-panel';
import { studioDebug } from './v25-layout';
import { PathDebugPanel } from './v25-path-debug';
import { ViewToggles } from './v38-rulers';
import { WebGpuGuidePanel } from './v50-webgpu-guide';
import { useCanvasFocusOnOpen, useCanvasFocusReturn, useSelectAllKey } from './v57-canvas-focus';
import { useShortcutsDialog } from './v94-shortcuts';
import { useCommandSearchDialog } from './v98-command-search';
import { COLOUR_PICKER_CSS } from './v149-colour-picker-css';
import { useFindReplace } from './v154-find-replace';
import type { FileStatus } from './v66-stored-files';
import { useStudioMessages } from './v162-locale';
import { useShownPreferences } from './v162-preferences';
import { usePreferencesDialog } from './v162-preferences-dialog';

export { studioLayout } from './v25-layout';

// V-25 (editor UI usability, slice 1): next-host's full-window "studio" layout, the default for a
// person opening the page. The canvas fills the space between a top bar (file controls, the
// icon toolbar, the zoom menu), a left sidebar (pages, artboards, the components since V-101, then the layer tree filling the
// rest; slice 2 adds the artboards, src/v25-artboards.tsx) and
// a right sidebar (properties, import and export; the extension panels only as V-62 says), with a
// one-line status bar below.
// `?test=1`, `?bench=1` and `?layout=legacy` keep the M8 layout, so every headed spec, the
// M8-N3 budget and the bench measurements see the page they were written for. V-30:
// `?test=1&layout=studio` shows the studio with the test hook, for the studio's own specs.

/** A canvas size in whole CSS px. */
export type StudioCanvasSize = Readonly<{ width: number; height: number }>;

/** The smallest canvas the studio creates, so a collapsed window keeps a renderer. */
const MIN_CANVAS = 64;

/** The whole-pixel canvas size for a cell of `width` × `height` CSS px. */
export function canvasSizeFor(width: number, height: number): StudioCanvasSize {
  return {
    width: Math.max(MIN_CANVAS, Math.floor(width)),
    height: Math.max(MIN_CANVAS, Math.floor(height)),
  };
}

/** The element's content size, following every resize; null before it is measured. */
function useElementSize(): [(element: HTMLDivElement | null) => void, StudioCanvasSize | null] {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState<StudioCanvasSize | null>(null);
  useEffect(() => {
    if (element === null) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const measure = () => {
      const next = canvasSizeFor(element.clientWidth, element.clientHeight);
      setSize((current) =>
        current !== null && current.width === next.width && current.height === next.height
          ? current
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(() => {
      // V63-D4: measured in a task of its own, so the canvas changes between two frames. A change
      // made here, after the frame's animation callbacks, would show the cleared canvas once.
      timer ??= setTimeout(() => {
        timer = null;
        measure();
      }, 0);
    });
    observer.observe(element);
    return () => {
      if (timer !== null) clearTimeout(timer);
      observer.disconnect();
    };
  }, [element]);
  return [setElement, size];
}

/** What the status bar shows besides the editor's own state; repeated errors show once. */
export type StudioStatusProps = Readonly<{
  errors: readonly string[];
  /** The persistence status label and its discard control, when there is one. */
  persistence: ReactNode;
  /** The last file action's status. */
  file: FileStatus;
}>;

function StudioStatus({
  errors,
  persistence,
  file,
  onShortcuts,
  onCommands,
  onPreferences,
  onOutlineOff,
}: StudioStatusProps &
  Readonly<{
    onShortcuts: (event: MouseEvent) => void;
    onCommands: (event: MouseEvent) => void;
    onPreferences: (event: MouseEvent) => void;
    onOutlineOff: () => void;
  }>) {
  const t = useStudioMessages();
  const count = useEditorSelector(
    (snapshot) =>
      snapshot.document.pages.find((value) => value.id === snapshot.activePage)?.children.length ??
      0,
  );
  const selected = useEditorSelector((snapshot) => snapshot.selection.length);
  const scopeName = useEditorSelector((snapshot) =>
    snapshot.scope === null ? null : (snapshot.document.nodes[snapshot.scope]?.name ?? ''),
  );
  const panelErrors = usePanelErrors();
  const outlineView = useEditorSelector((snapshot) => snapshot.outlineView);
  const keymap = useEditorSelector((snapshot) => snapshot.keymap);
  return (
    <footer className="vs-status" data-testid="studio-status">
      <div className="vs-status-messages">
        <span>
          {t(count === 1 ? 'status.layers.one' : 'status.layers.other', { count })}
          {selected > 0 ? `, ${t('status.selected', { count: selected })}` : ''}
        </span>
        {scopeName === null ? null : <span>{t('status.inside', { name: scopeName })}</span>}
        {persistence}
        {/* V-121: a status that is a whole sentence (a newer version's file) stands alone. */}
        {file.text === '' ? null : (
          <span data-testid="studio-file-status">
            {file.whole ? file.text : t('fileStatus.line', { status: file.text })}
          </span>
        )}
        {[
          ...new Set([...errors, ...panelErrors.map((error) => `${error.code} ${error.panel}`)]),
        ].map((error) => (
          <span key={error} className="vs-error">
            {error}
          </span>
        ))}
      </div>
      {/* V155-H5. */}
      {outlineView && (
        <button
          type="button"
          data-testid="outline-view-status"
          title={withShortcut(t('status.outlineOff'), shortcutFor(keymap, 'toggleOutlineView'))}
          onClick={onOutlineOff}
        >
          {t('status.outline')}
        </button>
      )}
      <button type="button" data-testid="commands" aria-haspopup="dialog" onClick={onCommands}>
        {t('status.commands')}
      </button>
      <button type="button" data-testid="shortcuts" aria-haspopup="dialog" onClick={onShortcuts}>
        {t('status.shortcuts')}
      </button>
      <button
        type="button"
        data-testid="studio-preferences"
        aria-haspopup="dialog"
        onClick={onPreferences}
      >
        {t('preferences.title')}
      </button>
    </footer>
  );
}

const componentScans = new WeakMap<object, boolean>();

/** Whether the document has a symbol or a set; scanned once per document value. */
function holdsComponent(document: Readonly<{ nodes: Readonly<Record<string, { type: string }>> }>) {
  let found = componentScans.get(document);
  if (found === undefined) {
    found = false;
    for (const id in document.nodes) {
      const type = document.nodes[id]!.type;
      if (type === 'symbol' || type === 'symbolSet') {
        found = true;
        break;
      }
    }
    componentScans.set(document, found);
  }
  return found;
}

/** Props of `StudioShell`. */
export type StudioShellProps = StudioStatusProps &
  Readonly<{
    /** The canvas host for a canvas of `size`. */
    canvas: (size: StudioCanvasSize) => ReactNode;
    /** The host's file controls, at the start of the top bar. */
    fileControls: ReactNode;
    /** V-66: the "File" section at the top of the left sidebar, where the browser stores files. */
    files: ReactNode;
    /** V-50: why the canvas has no WebGPU, or null; shown over the canvas. */
    webGpuError: WebGpuUnavailableError | null;
    /** Saved work is being opened; the canvas takes the focus once it is not (V-144). */
    opening: boolean;
  }>;

/** The studio layout (V-25); see the module comment. */
export function StudioShell({
  canvas,
  fileControls,
  files,
  webGpuError,
  opening,
  ...status
}: StudioShellProps) {
  const [cell, size] = useElementSize();
  const root = useRef<HTMLDivElement>(null);
  useCanvasFocusReturn(root);
  useCanvasFocusOnOpen(root, size !== null && !opening);
  useSelectAllKey(root, size !== null && !opening);
  const shortcuts = useShortcutsDialog();
  const commands = useCommandSearchDialog();
  const preferences = usePreferencesDialog();
  const findReplace = useFindReplace(root);
  const execute = useEditorCommands();
  const focusCanvas = () =>
    root.current?.querySelector<HTMLElement>('.vs-canvas canvas')?.focus({ preventScroll: true });
  // The button goes away with the view, so the canvas takes its focus, also from the keyboard.
  const outlineOff = () => {
    focusCanvas();
    execute({ type: 'setOutlineView', enabled: false });
  };
  // A status bar dialog gives the focus back to where it was: after a pointer press, the canvas.
  const opens = (show: () => void) => (event: MouseEvent) => {
    if (event.detail > 0) focusCanvas();
    show();
  };
  // V-39 U4: the Local styles panel takes the right column when nothing is selected.
  const nothingSelected = useEditorSelector((snapshot) => snapshot.selection.length === 0);
  // V-62, V62-D1: the sample extension's panel shows for a selected star only, and the path data
  // box not at all, unless `?debug=1` asks for both. The studio mounts in the browser only.
  const [debug] = useState(() => studioDebug(window.location.search));
  const starSelected = useEditorSelector(
    ({ selection, document }) =>
      selection.length === 1 && starData(document.nodes[selection[0]!] ?? null) !== null,
  );
  // V101-L3: the Components section shows while the document has a symbol or a set.
  const hasComponents = useEditorSelector(({ document }) => holdsComponent(document));
  const { locale, theme } = useShownPreferences();
  const t = useStudioMessages();
  return (
    <div ref={root} className="vs-studio" data-testid="studio" data-theme={theme} lang={locale}>
      <style>{STUDIO_CSS + COLOUR_PICKER_CSS}</style>
      <header className="vs-topbar">
        <div className="vs-topbar-start">
          <strong className="vs-brand">Vector Studio</strong>
          {fileControls}
        </div>
        <EditorToolbar />
        <div className="vs-topbar-end">
          <ViewToggles />
          <ZoomMenu view />
        </div>
      </header>
      <aside className="vs-left" aria-label={t('studio.left')}>
        {files}
        <section className="vs-pages">
          <h2 className="vs-heading">{t('studio.pages')}</h2>
          <PageList />
        </section>
        <section className="vs-artboards">
          <h2 className="vs-heading">{t('studio.artboards')}</h2>
          <ArtboardList />
        </section>
        {hasComponents && (
          <section className="vs-components">
            <h2 className="vs-heading">{t('studio.components')}</h2>
            <ComponentList />
          </section>
        )}
        <section className="vs-layers">
          <h2 className="vs-heading">{t('studio.layers')}</h2>
          <LayerTree height="100%" search rowMenu />
        </section>
      </aside>
      <div ref={cell} className="vs-canvas" data-testid="studio-canvas">
        {size === null ? null : canvas(size)}
        {size === null ? null : <ArtboardLabels />}
        {webGpuError === null ? null : <WebGpuGuidePanel error={webGpuError} />}
      </div>
      {findReplace}
      <aside className="vs-right" aria-label={t('studio.right')}>
        <ArtboardPresets />
        <PropertyPanel />
        {nothingSelected && <StylesPanel />}
        {debug && <PathDebugPanel />}
        {(debug || starSelected) && <EditorPanels />}
        <ImportPanel />
        <ExportPanel />
      </aside>
      <StudioStatus
        {...status}
        onShortcuts={opens(shortcuts.show)}
        onCommands={opens(commands.show)}
        onPreferences={opens(preferences.show)}
        onOutlineOff={outlineOff}
      />
      {shortcuts.dialog}
      {commands.dialog}
      {preferences.dialog}
    </div>
  );
}

// The studio's styles, scoped under `.vs-studio`. The UI package's components carry inline
// layout styles only, so these give them the studio's look: flat controls, one accent colour,
// compact rows. V-162: every interface colour is a theme property; what stays a literal lies on the
// page's own colours (V162-T5).

/** The declarations of a theme (V162-S3). */
const themeCss = (theme: ThemeName) =>
  [
    `color-scheme: ${theme};`,
    ...Object.entries(VS_THEMES[theme]).map(([name, value]) => `${name}: ${value};`),
  ].join('\n  ');

const STUDIO_CSS = `
.vs-studio {
  ${themeCss('light')}
  position: fixed;
  inset: 0;
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr) 280px;
  grid-template-rows: auto minmax(0, 1fr) 24px;
  grid-template-areas: 'top top top' 'left canvas right' 'status status status';
  background: var(--vs-bg);
  color: var(--vs-text);
  font: 12px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif;
}
.vs-studio[data-theme='dark'] {
  ${themeCss('dark')}
}
/* A Korean line breaks between words, not inside one. */
/* A name typed without spaces still breaks where it would leave its box. */
.vs-studio:lang(ko) { word-break: keep-all; overflow-wrap: break-word; }
/* The light look keeps the browser's own colours for these two (V162-T3); on dark they are faint. */
.vs-studio[data-theme='dark'] a { color: var(--vs-accent); }
.vs-studio[data-theme='dark'] ::placeholder { color: var(--vs-muted); }
.vs-studio button {
  font: inherit;
  color: inherit;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
  padding: 2px 6px;
  cursor: pointer;
}
.vs-studio button:hover:not(:disabled) { background: var(--vs-hover); }
.vs-studio button:disabled { color: var(--vs-disabled); cursor: default; }
.vs-studio button[aria-pressed='true'] { background: var(--vs-accent-soft); color: var(--vs-accent); }
.vs-studio button:focus-visible { outline: 2px solid var(--vs-accent); outline-offset: -2px; }
.vs-studio input, .vs-studio select {
  font: inherit;
  color: inherit;
  border: 1px solid var(--vs-border);
  border-radius: 4px;
  padding: 2px 4px;
  background: var(--vs-bg);
  min-width: 0;
}
.vs-studio input:hover, .vs-studio select:hover { border-color: var(--vs-border-strong); }
.vs-studio input:focus, .vs-studio select:focus { outline: none; border-color: var(--vs-accent); }
.vs-studio input[aria-invalid='true'] { border-color: var(--vs-danger); }
.vs-studio fieldset { border: 0; border-top: 1px solid var(--vs-border); margin: 0; padding: 8px 12px; }
.vs-studio legend { font-weight: 600; padding: 0; }
.vs-studio h2 { font-size: inherit; }

.vs-topbar {
  /* V-46: the side groups never shrink below their content; the toolbar shrinks and wraps. */
  grid-area: top;
  position: relative;
  box-sizing: border-box;
  min-height: 44px;
  display: grid;
  grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);
  align-items: center;
  gap: 8px;
  padding: 0 8px;
  border-bottom: 1px solid var(--vs-border);
}
.vs-topbar-start, .vs-topbar-end { display: flex; align-items: center; gap: 4px; }
.vs-toolbar { flex-wrap: wrap; }
.vs-topbar-end { justify-content: flex-end; }
.vs-topbar-start button { white-space: nowrap; }
.vs-brand { font-size: 13px; margin-right: 8px; white-space: nowrap; }
.vs-icon-button { width: 32px; height: 32px; display: grid; place-items: center; padding: 0 !important; }
.vs-icon-text { font-size: 11px; max-width: 30px; overflow: hidden; text-overflow: ellipsis; }
.vs-divider { width: 1px; height: 20px; margin: 0 4px; background: var(--vs-border); }
.vs-refusal { color: var(--vs-danger); margin-left: 8px; white-space: nowrap; }
/* V-46: notices lie just below the bar, out of the flow, so they never move a control. */
.vs-notices, .vs-topbar-end > .vs-refusal {
  position: absolute;
  top: calc(100% + 4px);
  z-index: 9;
  box-sizing: border-box;
  width: max-content;
  padding: 4px 8px;
  background: var(--vs-bg);
  border: 1px solid var(--vs-border);
  border-radius: 4px;
  pointer-events: none;
}
.vs-notices {
  left: 50%;
  transform: translateX(-50%);
  max-width: min(480px, calc(100% - 16px));
  display: flex;
  flex-direction: column;
}
.vs-notices > output, .vs-topbar-end > .vs-refusal { margin: 0; white-space: normal; overflow-wrap: anywhere; }
.vs-topbar-end > .vs-refusal { right: 8px; max-width: min(280px, calc(100% - 16px)); }
/* V-46: a narrower bar drops the name, then puts the toolbar on its own row. */
@media (max-width: 1739px) {
  .vs-brand { display: none; }
}
@media (max-width: 1639px) {
  .vs-brand { display: inline; }
  .vs-topbar { grid-template-columns: 1fr auto; row-gap: 0; padding-block: 4px 3px; }
  /* A bar of exactly 64 px (98 when wrapped): whole, so pointer events meet the canvas exactly,
     and even, so the canvas keeps the parity it has under the 44 px bar. */
  .vs-topbar-start, .vs-topbar-end { height: 24px; }
  .vs-toolbar { grid-row: 2; grid-column: 1 / -1; }
  .vs-toolbar .vs-divider { margin: 0 1px; }
}
/* V-110, V-145, V-174: with the Scale, Star, Hand and Section buttons the toolbar's row is 136 px
   longer, so below 1140 px its buttons are 4 px narrower (the height stays): wider buttons would
   wrap there with the polygon's Sides field. */
@media (max-width: 1139px) {
  .vs-toolbar .vs-icon-button { width: 28px; }
  .vs-toolbar .vs-icon-text { max-width: 26px; }
}
.vs-zoom-button { min-width: 64px; }
.vs-menu {
  display: flex;
  flex-direction: column;
  min-width: 200px;
  margin-top: 4px;
  padding: 4px;
  background: var(--vs-menu-bg);
  color: var(--vs-menu-text);
  border-radius: 6px;
  box-shadow: 0 4px 16px var(--vs-shadow);
}
.vs-menu .vs-menu-item { display: flex; justify-content: space-between; gap: 16px; padding: 6px 8px; text-align: left; }
.vs-menu .vs-menu-item:hover:not(:disabled) { background: var(--vs-accent); color: var(--vs-on-accent); }
.vs-menu .vs-menu-item:disabled { color: var(--vs-menu-muted); }
.vs-menu-shortcut { opacity: 0.6; }
.vs-menu-separator { height: 1px; margin: 4px 0; background: var(--vs-menu-border); }
.vs-context-menu { min-width: 220px; }
/* V-174: with "Wrap in new section" the longest menu still fits a 720 px window (V-117). */
.vs-context-menu .vs-menu-item { padding-block: 5px; }

.vs-left, .vs-right { min-height: 0; overflow-y: auto; background: var(--vs-bg); }
.vs-left {
  grid-area: left;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-right: 1px solid var(--vs-border);
}
.vs-right { grid-area: right; border-left: 1px solid var(--vs-border); }
.vs-path-debug { border-top: 1px solid var(--vs-border); padding: 4px 12px 8px; }
.vs-path-debug .vs-heading { display: flex; justify-content: space-between; padding: 6px 0; }
.vs-path-debug textarea { width: 100%; box-sizing: border-box; font: 11px/1.3 ui-monospace, monospace; resize: vertical; }
.vs-heading { margin: 0; padding: 10px 12px 6px; font-weight: 600; }
.vs-pages { border-bottom: 1px solid var(--vs-border); padding-bottom: 6px; max-height: 40%; overflow-y: auto; }
/* No rule selects by a word on screen (V162-L6): the group is the one that holds the page list.
   The list, then the icon buttons side by side (V-146), then a refusal. */
.vs-pages [role='group']:has(> [data-testid='pages']) { flex-wrap: wrap; gap: 0 !important; padding: 0 4px !important; }
.vs-pages [role='group']:has(> [data-testid='pages']) > :not(button) { flex: 0 0 100%; min-width: 0; }
.vs-pages nav { flex-direction: column; gap: 0 !important; }
.vs-pages nav button { text-align: left; padding: 4px 8px; }
.vs-pages [role='group']:has(> [data-testid='pages']) > button, .vs-layers [role='toolbar'].vs-arrange button {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  padding: 0;
}
.vs-pages [role='group']:has(> [data-testid='pages']) > button:not(:disabled), .vs-layers [role='toolbar'].vs-arrange button:not(:disabled) { color: var(--vs-muted); }
.vs-artboards { border-bottom: 1px solid var(--vs-border); padding-bottom: 6px; max-height: 30%; overflow-y: auto; }
.vs-artboard-list { list-style: none; margin: 0; padding: 0 4px; }
.vs-artboard-list button, .vs-presets button { display: flex; width: 100%; justify-content: space-between; gap: 8px; text-align: left; padding: 4px 8px; }
.vs-muted { color: var(--vs-muted); font-size: 11px; }
.vs-empty, .vs-hint { margin: 0; padding: 0 12px 6px; color: var(--vs-muted); }
.vs-presets { border-bottom: 1px solid var(--vs-border); padding: 0 4px 8px; }
.vs-components { border-bottom: 1px solid var(--vs-border); padding-bottom: 6px; max-height: min(200px, 20%); box-sizing: border-box; overflow-y: auto; }
.vs-components ul { padding: 0 4px !important; }
.vs-components li button { padding: 4px 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vs-components li button:hover { background: var(--vs-hover); }
.vs-components output { display: block; padding: 0 12px; color: var(--vs-danger); }
.vs-components output:empty { display: none; }
.vs-presets .vs-heading { padding-left: 8px; padding-right: 8px; }
.vs-presets .vs-hint { padding: 0 8px 4px; }
/* The labels lie on the page's colours, so they are the same in every theme (V162-T5). */
.vs-artboard-label {
  font-size: 11px !important;
  color: #737373 !important;
  background: transparent !important;
  padding: 0 0 2px !important;
  border: 0 !important;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vs-artboard-label:hover, .vs-artboard-label[aria-pressed='true'] { color: #0d99ff !important; }
.vs-studio .vs-artboard-label:focus-visible { outline-color: #0d99ff; }
.vs-artboard-input { font-size: 11px !important; padding: 0 2px !important; }
.vs-layers { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.vs-layers > [data-testid='layers'] { flex: 1; min-height: 0; }
.vs-layers [role='toolbar'].vs-arrange { padding: 0 8px 4px; gap: 2px !important; flex-wrap: wrap; }
.vs-layers [role='search'] { padding: 0 8px 4px; gap: 2px !important; align-items: center; }
.vs-layers [data-testid='layer-search-count'] { padding: 0 8px 4px; color: var(--vs-muted); font-size: 11px; }
.vs-layers li { align-items: center; gap: 4px !important; padding-right: 4px; }
.vs-layers li:hover { background: var(--vs-hover); }
.vs-layers li[data-selected='true'] { background: var(--vs-accent-soft); }
.vs-layers li > button[data-testid^='layer-name-'] {
  flex: 1;
  min-width: 0;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  background: transparent !important;
  color: inherit !important;
}
.vs-layers li > button[data-testid^='layer-name-']:first-child { margin-left: 16px; }
.vs-layers li > button[data-testid^='layer-toggle-'] { width: 16px; padding: 0; color: var(--vs-muted); }
.vs-layers li > span { color: var(--vs-muted); font-size: 11px; }
/* V31-U1: lock and eye buttons, revealed on hover or focus by opacity; an active one stays. */
.vs-layers li > button[data-layer-flag] {
  width: 20px;
  height: 20px;
  padding: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--vs-muted);
  background: transparent !important;
  opacity: 0;
}
.vs-layers li:hover > button[data-layer-flag],
.vs-layers li:focus-within > button[data-layer-flag],
.vs-layers li > button[data-layer-flag][data-active='true'] { opacity: 1; }
.vs-layers li > button[data-layer-flag]:hover { color: inherit; }
.vs-layers li > input { flex: 1; width: auto !important; }
/* A refusal of the canvas's context menu lies on the page, whose colour is the document's: the dark
   look's light red needs a box of its own there. */
.vs-studio[data-theme='dark'] .vs-canvas .vs-refusal {
  margin: 0;
  padding: 4px 8px;
  background: var(--vs-bg);
  border: 1px solid var(--vs-border);
  border-radius: 4px;
}
/* A hidden layer's row is half transparent in the light look; on dark that is too faint to read, so
   its name takes the muted colour instead. */
.vs-studio[data-theme='dark'] .vs-layers li:is([data-hidden='true'], [data-inherited]):not([data-dragging]) {
  opacity: 1 !important;
  color: var(--vs-muted);
}

.vs-right [data-testid='appearance-panel'] > p, .vs-right [data-testid='appearance-error'] { padding: 12px; color: var(--vs-muted); margin: 0; }
.vs-right section[data-panel] button { text-align: left; }
[data-testid='styles-panel'] { padding: 4px 12px 8px; }
.vs-right section[data-panel] { border-top: 1px solid var(--vs-border); padding: 4px 12px 8px; }
.vs-right section[data-panel] > h2 button { padding: 6px 0; font-weight: 600; }

.vs-canvas {
  grid-area: canvas;
  position: relative;
  overflow: hidden;
  background: var(--vs-canvas-bg);
}
.vs-canvas canvas { border: 0 !important; }
/* V-50: over the canvas, rulers and artboard labels; the card scrolls in a small cell. */
.vs-guide {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  overflow: auto;
  padding: 16px;
  background: var(--vs-canvas-bg);
}
.vs-guide-card {
  box-sizing: border-box;
  width: 100%;
  max-width: 460px;
  margin: auto;
  padding: 20px 24px;
  background: var(--vs-bg);
  border: 1px solid var(--vs-border);
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.5;
}
.vs-guide-card h2 { margin: 0 0 8px; font-size: 16px; }
.vs-guide-card p { margin: 0 0 12px; }
.vs-guide-card ol { margin: 0 0 12px; padding-left: 20px; }
.vs-guide-card li { margin-bottom: 8px; word-break: keep-all; }
.vs-guide-address { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; }
.vs-guide-address code {
  padding: 4px 8px;
  background: var(--vs-hover);
  border-radius: 4px;
  user-select: all;
  overflow-wrap: anywhere;
}
.vs-studio .vs-guide-address button { padding: 4px 12px; background: var(--vs-inverse-bg); color: var(--vs-inverse-text); }
.vs-studio .vs-guide-address button:hover { background: var(--vs-inverse-hover); }
.vs-guide-said { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.vs-guide-card .vs-guide-detail { margin: 0; color: var(--vs-muted); font-size: 11px; overflow-wrap: anywhere; }

.vs-dialog {
  box-sizing: border-box;
  width: min(380px, calc(100vw - 32px));
  padding: 16px;
  border: 1px solid var(--vs-border);
  border-radius: 8px;
  background: var(--vs-bg);
  color: var(--vs-text);
  box-shadow: 0 8px 32px var(--vs-shadow);
}
/* The fallback is for a browser whose backdrops inherit no properties (Chrome before 122). */
.vs-dialog::backdrop { background: var(--vs-backdrop, rgba(0, 0, 0, 0.32)); }
.vs-dialog h2 { margin: 0 0 8px; font-size: 14px; font-weight: 600; }
.vs-dialog p { margin: 0 0 8px; }
.vs-dialog-actions { display: flex; gap: 8px; margin-top: 16px; }
.vs-dialog-actions button { padding: 5px 12px; border-color: var(--vs-border); }
.vs-dialog-actions button:first-child { margin-right: auto; }
.vs-studio .vs-dialog-danger { background: var(--vs-danger); border-color: var(--vs-danger); color: var(--vs-on-danger); }
.vs-studio .vs-dialog-danger:hover:not(:disabled) { background: var(--vs-danger-hover); }

.vs-files { border-bottom: 1px solid var(--vs-border); padding: 0 4px 6px; }
.vs-files > .vs-heading { padding-left: 8px; }
.vs-files > button, .vs-studio .vs-file-open { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; text-align: left; padding: 4px 8px; }
.vs-files > button { width: 100%; }
.vs-file-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vs-files .vs-muted { flex: none; }
.vs-files-dialog { width: min(520px, calc(100vw - 32px)); }
.vs-files-dialog ul { list-style: none; margin: 0 0 8px; padding: 0; max-height: 50vh; overflow-y: auto; }
.vs-files-dialog li { display: flex; align-items: center; gap: 4px; min-height: 32px; border-radius: 4px; }
.vs-files-dialog li:hover { background: var(--vs-hover); }
.vs-files-dialog li[data-current='true'] { background: var(--vs-accent-soft); }
.vs-files-dialog li > .vs-file-name { flex: 1; padding-left: 8px; }
.vs-files-dialog li > input { flex: 1; margin-left: 4px; }
.vs-studio .vs-file-open { flex: 1; min-width: 0; align-items: center; }
.vs-file-open > .vs-file-name { flex: 1; }
.vs-files-dialog li > .vs-file-preview { margin: 4px 0 4px 8px; }
.vs-file-preview { box-sizing: border-box; flex: none; display: flex; align-items: center; justify-content: center; width: 72px; height: 48px; padding: 3px; overflow: hidden; border: 1px solid var(--vs-border); border-radius: 4px; color: var(--vs-muted); }
.vs-file-preview img { width: 100%; height: 100%; object-fit: contain; }
/* V-158: a row holds the version's name, when and how large it is, and its buttons below. */
.vs-studio .vs-versions-dialog { width: min(560px, calc(100vw - 32px)); }
.vs-versions-dialog h2 + p { overflow-wrap: anywhere; }
.vs-versions-add { display: flex; gap: 8px; margin-bottom: 8px; }
.vs-versions-add input { flex: 1; padding: 5px 8px; }
.vs-studio .vs-versions-dialog form button, .vs-studio .vs-version-actions button:not(.vs-dialog-danger) { border-color: var(--vs-border); }
.vs-versions-dialog ul { list-style: none; margin: 0 0 8px; padding: 0; max-height: 45vh; overflow-y: auto; border-block: 1px solid var(--vs-border); }
.vs-versions-dialog li { padding: 8px; }
.vs-versions-dialog li + li { border-top: 1px solid var(--vs-border); }
.vs-version-head { display: flex; align-items: center; gap: 8px; min-height: 24px; }
.vs-version-head > input, .vs-version-head > .vs-file-name { flex: 1; }
.vs-version-head > .vs-muted { flex: none; }
.vs-version-question { margin: 0; overflow-wrap: anywhere; }
.vs-version-actions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }

.vs-studio .vs-command-dialog { width: min(520px, calc(100vw - 32px)); margin-top: 12vh; padding: 8px; }
.vs-command-search input { box-sizing: border-box; width: 100%; padding: 7px 10px; border: 1px solid var(--vs-border); border-radius: 6px; font: inherit; font-size: 13px; color: inherit; background: var(--vs-bg); }
.vs-command-search input:focus-visible { outline: 2px solid var(--vs-accent); outline-offset: -1px; }
.vs-command-search ul { list-style: none; margin: 8px 0 0; padding: 0; max-height: min(420px, calc(76vh - 80px)); overflow-y: auto; }
.vs-command-search li { display: flex; align-items: center; gap: 8px; padding: 5px 10px; border-radius: 4px; cursor: default; }
.vs-command-search li[aria-selected='true'] { background: var(--vs-accent-soft); }
.vs-command-search li[aria-disabled='true'] { color: var(--vs-muted); opacity: 0.6; }
.vs-command-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vs-command-group { color: var(--vs-muted); font-size: 11px; white-space: nowrap; }
.vs-command-search kbd { padding: 1px 5px; border: 1px solid var(--vs-border); border-radius: 4px; background: var(--vs-hover); font: inherit; font-size: 11px; white-space: nowrap; }
.vs-command-empty { margin: 8px 10px 4px; color: var(--vs-muted); }
.vs-command-empty:empty { margin: 0; }
/* V-154: over the canvas and its labels, at its top right. */
.vs-find-box { grid-area: canvas; justify-self: end; align-self: start; z-index: 4; box-sizing: border-box; width: 340px; max-width: calc(100% - 16px); margin: 8px; padding: 8px; background: var(--vs-bg); border: 1px solid var(--vs-border); border-radius: 8px; box-shadow: 0 4px 16px var(--vs-shadow); }
.vs-find-row { display: flex; align-items: center; gap: 4px; margin-bottom: 6px; }
.vs-find-row input[type='text'] { flex: 1; padding: 4px 6px; }
.vs-find-row button { flex: none; padding: 4px 6px; }
.vs-find-row button > svg { display: block; }
.vs-studio .vs-find button[aria-disabled='true'] { color: var(--vs-disabled); cursor: default; background: transparent; }
.vs-find-row label { flex: 1; display: flex; align-items: center; gap: 4px; }
.vs-find-status { margin: 0; min-height: 17px; color: var(--vs-muted); }
.vs-find-current { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; margin: 4px 0 0; overflow-wrap: anywhere; }
.vs-find-layer { color: var(--vs-muted); }
.vs-find-current mark { background: var(--vs-accent-soft); color: inherit; font-weight: 600; }
.vs-find-mark { padding: 0 4px; border: 1px solid var(--vs-border); border-radius: 4px; color: var(--vs-muted); font-size: 11px; }
.vs-preferences-dialog fieldset { display: flex; flex-direction: column; gap: 6px; padding: 8px 0 0; border: 0; }
.vs-preferences-dialog legend { margin-bottom: 2px; }
.vs-preferences-dialog label { display: flex; align-items: center; gap: 6px; }
.vs-preferences-dialog input { margin: 0; }
.vs-studio .vs-preferences-dialog input:focus-visible { outline: 2px solid var(--vs-accent); outline-offset: 1px; }
.vs-preferences-dialog p { margin: 12px 0 0; color: var(--vs-muted); }
.vs-preferences-dialog fieldset ~ fieldset { margin-top: 12px; }
.vs-shortcuts-dialog { width: min(760px, calc(100vw - 32px)); }
.vs-shortcuts-scroll { max-height: calc(100vh - 160px); overflow-y: auto; }
.vs-shortcuts-scroll:focus-visible { outline: 2px solid var(--vs-accent); outline-offset: 2px; }
.vs-shortcuts { columns: 2 280px; column-gap: 32px; padding: 4px 8px; }
.vs-shortcuts h3 { margin: 0 0 4px; font-size: 12px; font-weight: 600; break-after: avoid; }
.vs-shortcuts dl { margin: 0 0 16px; }
.vs-shortcuts dl > div { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; padding: 3px 0; break-inside: avoid; }
.vs-shortcuts dt { flex: 1 0 auto; margin-right: 8px; }
.vs-shortcuts dd { margin: 0; }
.vs-shortcuts kbd { padding: 1px 5px; border: 1px solid var(--vs-border); border-radius: 4px; background: var(--vs-hover); font: inherit; font-size: 11px; white-space: nowrap; }

.vs-status {
  grid-area: status;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 12px;
  border-top: 1px solid var(--vs-border);
  color: var(--vs-muted);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
}
.vs-status-messages { flex: 1; min-width: 0; display: flex; align-items: center; gap: 16px; overflow: hidden; }
.vs-status > button { flex: none; }
.vs-status button { font-size: 11px; padding: 0 4px; border: 1px solid var(--vs-border); }
.vs-error { color: var(--vs-danger); }
`;
