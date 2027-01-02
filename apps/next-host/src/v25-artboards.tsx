import type { Command, DocumentV8, EditorSnapshot, Frame } from '@vector-studio/editor-core';
import {
  useActivePage,
  useEditorCommands,
  useEditorSelector,
  useSelection,
  useTool,
  useViewport,
} from '@vector-studio/react';
import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { nodePageCorners } from './m2-geometry';
import { useStudioMessages } from './v162-locale';

// V-25 slice 2 (artboards): an artboard is a top-level frame of the active page, as in Figma; no
// new node type or schema field (V-25 plan). The studio layout shows each artboard's name above
// its top-left corner on the canvas (click selects, Shift or Mod toggles, double-click renames),
// lists the artboards in the left sidebar (click selects and zooms to it), and offers size presets
// while the frame tool is active (a click creates the artboard beside the others). Every edit is
// one public command, so one undo step; the zoom and selection are session commands.
//
// V-174 (V174-L1, L2): a frame whose parents are all sections is an artboard too, and a section has
// its name on the canvas as an artboard has, but no row in the list.

/** One artboard: a top-level frame of the active page, or a frame in its sections (V174-L2). */
export type Artboard = Readonly<{
  id: string;
  name: string;
  /** Its box in page space (the frame's own rotation left out). */
  frame: Frame;
  /**
   * V-31: present when the frame or a section around it is locked; its canvas label then selects
   * nothing.
   */
  locked?: true;
}>;

/** A frame or section with a name on the canvas (V174-L1). */
export type CanvasArea = Artboard &
  Readonly<{
    type: 'frame' | 'section';
    /** Present when it shows no name: a hidden section, and all that a hidden section holds. */
    unnamed?: true;
  }>;

/**
 * The sections of a page at any depth and the frames that lie on the page or in them, front first,
 * each section before what it holds. A section has no rotation (V174-S1), so a page-space box is
 * the node's own, moved by the origins of the sections around it.
 */
export function canvasAreasOf(document: DocumentV8, page: string): readonly CanvasArea[] {
  const areas: CanvasArea[] = [];
  const walk = (
    ids: readonly string[],
    around: Readonly<{ x: number; y: number; locked: boolean; hidden: boolean }>,
  ) => {
    for (const id of [...ids].reverse()) {
      const node = document.nodes[id];
      if (node?.type !== 'frame' && node?.type !== 'section') continue;
      const { type, name } = node;
      const frame = { ...node.frame, x: around.x + node.frame.x, y: around.y + node.frame.y };
      const locked = around.locked || node.locked === true;
      const hidden = around.hidden || (type === 'section' && !node.visible);
      areas.push({
        ...{ type, id, name, frame },
        ...(locked ? { locked } : {}),
        ...(hidden ? { unnamed: hidden } : {}),
      });
      if (type === 'section') walk(node.children, { x: frame.x, y: frame.y, locked, hidden });
    }
  };
  walk(document.pages.find((entry) => entry.id === page)?.children ?? [], {
    ...{ x: 0, y: 0, locked: false, hidden: false },
  });
  return areas;
}

/** The active page's artboards, front first like the layer tree. */
export function artboardsOf(document: DocumentV8, page: string): readonly CanvasArea[] {
  return canvasAreasOf(document, page).filter(({ type }) => type === 'frame');
}

/**
 * A frame size preset. Its name is stored as the frame's, in English, and names the preset in the
 * code; the list shows it in the studio's language (V162-L3).
 */
export type ArtboardPreset = Readonly<{
  name: 'Desktop' | 'Laptop' | 'Tablet' | 'Phone' | 'A4' | 'Letter' | 'Square';
  width: number;
  height: number;
}>;

/** The frame tool's size presets, in page units (CSS px for screens, points for paper). */
export const ARTBOARD_PRESETS: readonly ArtboardPreset[] = Object.freeze([
  { name: 'Desktop', width: 1440, height: 1024 },
  { name: 'Laptop', width: 1280, height: 832 },
  { name: 'Tablet', width: 834, height: 1194 },
  { name: 'Phone', width: 393, height: 852 },
  { name: 'A4', width: 595, height: 842 },
  { name: 'Letter', width: 612, height: 792 },
  { name: 'Square', width: 1080, height: 1080 },
]);

/** The gap between a new artboard and the ones beside it, in page units. */
export const ARTBOARD_GAP = 100;

/**
 * Where a new artboard of `width` × `height` goes: right of the bounds of the page's artboards and
 * sections (axis-aligned, rotation ignored), top-aligned with them, `ARTBOARD_GAP` apart; with none,
 * centred in the view (or at the origin before the view has a size).
 */
export function newArtboardFrame(
  areas: readonly Pick<Artboard, 'frame'>[],
  width: number,
  height: number,
  view: Readonly<{ x: number; y: number; zoom: number; width: number; height: number }> | null,
): Frame {
  if (areas.length > 0) {
    const right = Math.max(...areas.map(({ frame }) => frame.x + frame.width));
    const top = Math.min(...areas.map(({ frame }) => frame.y));
    return { x: right + ARTBOARD_GAP, y: top, width, height };
  }
  if (view === null) return { x: 0, y: 0, width, height };
  const cx = view.x + view.width / view.zoom / 2;
  const cy = view.y + view.height / view.zoom / 2;
  return { x: Math.round(cx - width / 2), y: Math.round(cy - height / 2), width, height };
}

/** The commands that create a preset artboard: the frame, then (session) select it and fit. */
export function presetCommands(
  preset: ArtboardPreset,
  frame: Frame,
): Readonly<{ create: Command; after: (id: string) => readonly Command[] }> {
  return {
    create: { type: 'createFrame', frame, name: preset.name },
    after: (id) => [
      { type: 'setSelection', ids: [id] },
      { type: 'setTool', tool: 'select' },
      { type: 'zoomTo', target: 'selection' },
    ],
  };
}

/** A selection click on an artboard: Shift or Mod toggles it in the selection, else selects it. */
export function artboardClickIds(
  selection: readonly string[],
  id: string,
  toggle: boolean,
): readonly string[] {
  if (!toggle) return [id];
  return selection.includes(id) ? selection.filter((entry) => entry !== id) : [...selection, id];
}

/** A rename: the trimmed name, or null when it is empty or unchanged (nothing is sent). */
export function renameCommand(board: Artboard, value: string): Command | null {
  const name = value.trim();
  if (name === '' || name === board.name) return null;
  return { type: 'setNodeProps', id: board.id, props: { name } };
}

/**
 * The rename guard: `open` starts an opening for an artboard; the first `close` of that opening
 * returns its command (`value` null cancels, giving null) and ends it, so a later close of the
 * same opening (the blur of a textbox that Enter or Escape already closed) returns null.
 */
export function createRenameGuard() {
  let open: string | null = null;
  return {
    open(id: string): void {
      open = id;
    },
    close(board: Artboard, value: string | null): Command | null {
      if (open !== board.id) return null;
      open = null;
      return value === null ? null : renameCommand(board, value);
    },
  };
}

const documentOf = (snapshot: EditorSnapshot) => snapshot.document;
const toggles = (event: MouseEvent) => event.shiftKey || event.ctrlKey || event.metaKey;

function useCanvasAreas(read = canvasAreasOf): readonly CanvasArea[] {
  const document = useEditorSelector(documentOf);
  const page = useActivePage();
  return read(document, page);
}

/**
 * The artboard and section names over the canvas, each at its box's top-left corner in canvas CSS px
 * (rotated artboards included, label unrotated), above the canvas overlay. Only the labels take
 * pointer events.
 */
export function ArtboardLabels() {
  const t = useStudioMessages();
  const execute = useEditorCommands();
  const document = useEditorSelector(documentOf);
  const areas = useCanvasAreas();
  const selection = useSelection();
  const { position, zoom } = useViewport();
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);
  // Enter or Escape closes the textbox, and the browser then blurs it as it unmounts: the guard
  // lets only the first close of an opening act (as `useRename` in packages/ui/src/layers.tsx).
  const [guard] = useState(createRenameGuard);
  const layer = useRef<HTMLDivElement>(null);
  /**
   * Gives the keyboard back to the canvas, so shortcuts work after a label click or rename. The
   * labels are mounted as the canvas host's sibling inside the studio's canvas cell (v25-studio.tsx),
   * so the cell holds the one canvas.
   */
  const focusCanvas = () => layer.current?.parentElement?.querySelector('canvas')?.focus();
  /** Ends a rename; `refocus` (Enter, Escape, or a blur to nowhere) returns focus to the canvas. */
  const close = (board: Artboard, value: string | null, refocus: boolean) => {
    const command = guard.close(board, value);
    setRenaming(null);
    if (command !== null) execute(command);
    if (refocus) focusCanvas();
  };
  return (
    <div
      ref={layer}
      className="vs-artboard-labels"
      data-testid="artboard-labels"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}
    >
      {areas.map((board) => {
        if (board.unnamed === true) return null;
        const section = board.type === 'section';
        const corner = nodePageCorners(document, board.id)?.[0];
        if (corner === undefined) return null;
        const left = (corner.x - position.x) * zoom;
        const top = (corner.y - position.y) * zoom;
        const style = {
          position: 'absolute',
          left,
          top,
          transform: 'translateY(-100%)',
          pointerEvents: 'auto',
          maxWidth: Math.max(48, board.frame.width * zoom),
        } as const;
        if (renaming?.id === board.id) {
          return (
            <input
              key={board.id}
              aria-label={t(section ? 'sections.name' : 'artboards.name')}
              className="vs-artboard-input"
              autoFocus
              value={renaming.value}
              style={style}
              onChange={(event) => setRenaming({ id: board.id, value: event.target.value })}
              onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                // V58-R2: this key belongs to the input method; a plain Enter may follow it.
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter') close(board, renaming.value, true);
                else if (event.key === 'Escape') close(board, null, true);
              }}
              // A blur to another control (a field the user clicked) leaves focus there.
              onBlur={(event) => close(board, renaming.value, event.relatedTarget === null)}
            />
          );
        }
        return (
          <button
            key={board.id}
            type="button"
            className="vs-artboard-label"
            data-testid={`${section ? 'section' : 'artboard'}-label-${board.id}`}
            aria-pressed={selection.includes(board.id)}
            title={`${board.name} (${board.frame.width} × ${board.frame.height})`}
            style={style}
            // The label never takes focus from the canvas, so the canvas shortcuts keep working.
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              // V31-E1: a locked one is not picked on the canvas (the layer tree still can).
              if (board.locked === true) return;
              execute({
                type: 'setSelection',
                ids: artboardClickIds(selection, board.id, toggles(event)),
              });
              focusCanvas();
            }}
            onDoubleClick={() => {
              guard.open(board.id);
              setRenaming({ id: board.id, value: board.name });
            }}
          >
            {board.name}
          </button>
        );
      })}
    </div>
  );
}

/** The left sidebar's artboard list: a click selects the artboard and zooms to it. */
export function ArtboardList() {
  const t = useStudioMessages();
  const execute = useEditorCommands();
  const boards = useCanvasAreas(artboardsOf);
  const selection = useSelection();
  if (boards.length === 0) {
    return <p className="vs-empty">{t('artboards.none')}</p>;
  }
  return (
    <ul className="vs-artboard-list" aria-label={t('artboards.list')}>
      {boards.map((board) => (
        <li key={board.id}>
          <button
            type="button"
            data-testid={`artboard-${board.id}`}
            aria-pressed={selection.includes(board.id)}
            onClick={() => {
              execute({ type: 'setSelection', ids: [board.id] });
              execute({ type: 'zoomTo', target: 'selection' });
            }}
          >
            <span>{board.name}</span>
            <span className="vs-muted">
              {Math.round(board.frame.width)} × {Math.round(board.frame.height)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The frame tool's size presets, shown at the top of the right sidebar while it is active. */
export function ArtboardPresets() {
  const t = useStudioMessages();
  const execute = useEditorCommands();
  const tool = useTool();
  const areas = useCanvasAreas();
  const viewport = useViewport();
  const size = useEditorSelector((snapshot) => snapshot.viewportSize);
  if (tool !== 'frame') return null;
  const view =
    size === null
      ? null
      : { x: viewport.position.x, y: viewport.position.y, zoom: viewport.zoom, ...size };
  return (
    <section className="vs-presets" aria-label={t('presets.name')} data-testid="artboard-presets">
      <h2 className="vs-heading">{t('presets.heading')}</h2>
      <p className="vs-hint">{t('presets.hint')}</p>
      {ARTBOARD_PRESETS.map((preset) => (
        <button
          key={preset.name}
          type="button"
          data-testid={`artboard-preset-${preset.name}`}
          onClick={() => {
            const { create, after } = presetCommands(
              preset,
              newArtboardFrame(areas, preset.width, preset.height, view),
            );
            const result = execute(create);
            if (!result.ok) return;
            for (const command of after(result.ids[0]!)) execute(command);
          }}
        >
          <span>{t(`preset.${preset.name}`)}</span>
          <span className="vs-muted">
            {preset.width} × {preset.height}
          </span>
        </button>
      ))}
    </section>
  );
}
