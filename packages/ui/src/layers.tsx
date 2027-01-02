import {
  useActivePage,
  useEditor,
  useEditorCommands,
  useEditorQuery,
  useEditorSelector,
  usePages,
  useSelection,
  type Command,
  type CommandResult,
  type EditorSnapshot,
} from '@vector-studio/react';
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { booleanSign } from './boolean-model.js';
import { componentNotice } from './component-model.js';
import { ContextMenuView, refusalText, runItem } from './context-menu.js';
import { layerMenuItems, type ContextMenuItem } from './context-menu-model.js';
import {
  ancestorIds,
  createLayerRowCache,
  layerRows,
  layerSearchQuery,
  searchLayerRows,
  lockCommand,
  mountedIndexes,
  windowRange,
  type LayerRow,
  pageActions,
  pageButtons,
  renameNodeEdit,
  renamePageEdit,
  reorderActions,
  rowClickCommand,
  runPageAction,
  toggleExpanded,
  visibilityCommand,
  type FieldEdit,
} from './layer-model.js';
import { Icon } from './icons.js';
import { INDENT, insideAny } from './layer-drag.js';
import {
  DROP_COLOR,
  DROP_LINE_PX,
  dropEdge,
  pageDropCommand,
  pageKeyStep,
  pageStepCommand,
} from './page-drag.js';
import { useMessageTable, useMessages } from './locale.js';
import type { MessageKey } from './messages.js';
import { countRender } from './render-probe.js';
import { runAction, type ActionButton } from './toolbar-model.js';
import { useLayerDrag } from './use-layer-drag.js';
import { usePageDrag, type PageDragView } from './use-page-drag.js';

// MVP M8 contract, section 7.2 (M8-L2 to L4, M8-Q7 (a)): the page list and the layer tree. Each
// control commits through one public command, so a document edit is one undo step; an invalid
// name sends nothing and marks its textbox `aria-invalid`; a refused command shows its code.

const ROW = { display: 'flex', gap: 8 } as const;
// next-host's `Pages` nav at 17a2b0a had this padding; it now pads the whole page list.
const PAGES = { display: 'flex', gap: 8, padding: '0 8px' } as const;
// A rename textbox no wider than a typical page button, so row 2 keeps its width budget, in the
// browser's control font like the buttons around it, so row 2 keeps its height (M8-N3; M8-U6).
const NAME_INPUT = { width: '8em' } as const;
// M8-N3: the layer tree has a fixed height of 240 px by default; its list scrolls.
const TREE_HEIGHT = 240;
const LIST = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  margin: 0,
  padding: 0,
  position: 'relative',
  // V-48: a drag over the rows selects no text.
  userSelect: 'none',
} as const;
const LIST_ROWS = { margin: 0, padding: 0 } as const;
const SEARCH_INPUT = { flex: 1, minWidth: 0 } as const;

/**
 * V97-D2: the marks of entry `index` of the page list during a drag: the dragged page's button at
 * half opacity, and a line on the edge of the entry beside the target gap. The line is an inset
 * shadow, so the list keeps its size.
 */
function pageDragMarks(view: PageDragView | null, id: string, index: number, count: number) {
  if (view === null) return {};
  const edge = dropEdge(view.gap, index, count);
  if (edge === null)
    return view.id === id ? { 'data-page-dragged': '', style: { opacity: 0.5 } } : {};
  const sign = edge === 'before' ? 1 : -1;
  const offset = view.column ? `0 ${sign * DROP_LINE_PX}px` : `${sign * DROP_LINE_PX}px 0`;
  return { 'data-page-drop': edge, style: { boxShadow: `inset ${offset} 0 ${DROP_COLOR}` } };
}

const documentOf = (snapshot: EditorSnapshot) => snapshot.document;

type Refused = Readonly<{ result: Extract<CommandResult, { ok: false }>; fromMenu: boolean }>;

/**
 * Shows the code of the last refused command until the next command succeeds. A component put into
 * itself has other words (V122-U1), and so has a refusal `fromMenu`, those of the menu (V96-M4).
 */
function useRefusal(): [string | null, (result: CommandResult | null, fromMenu?: boolean) => void] {
  const messages = useMessageTable();
  const [refused, setRefused] = useState<Refused | null>(null);
  const textOf = ({ result, fromMenu }: Refused) =>
    fromMenu ? refusalText(result, messages) : (componentNotice(result, messages) ?? result.code);
  return [
    refused === null ? null : textOf(refused),
    (result, fromMenu = false) =>
      setRefused(result === null || result.ok ? null : { result, fromMenu }),
  ];
}

/** `opening` counts the starts: a restart gets a new textbox, which takes the focus again. */
type Draft = Readonly<{ id: string; value: string; invalid: boolean; opening: number }>;

/**
 * A rename textbox's state: `start` opens it on a target, `commit` (Enter or blur) applies the
 * edit once, `cancel` (Escape) closes it without sending.
 */
function useRename(
  edit: (id: string, value: string) => FieldEdit,
  send: (command: Command) => void,
) {
  const [draft, setDraft] = useState<Draft | null>(null);
  // Enter closes the textbox, and the browser may then blur it: commit only once per opening.
  const open = useRef<string | null>(null);
  const openings = useRef(0);
  return {
    draft,
    start: (id: string, value: string) => {
      open.current = id;
      openings.current += 1;
      setDraft({ id, value, invalid: false, opening: openings.current });
    },
    change: (value: string) => {
      setDraft((current) => (current === null ? null : { ...current, value, invalid: false }));
    },
    commit: () => {
      if (draft === null || open.current !== draft.id) return;
      const result = edit(draft.id, draft.value);
      if (result.invalid) {
        setDraft({ ...draft, invalid: true });
        return;
      }
      open.current = null;
      setDraft(null);
      if (result.command !== null) send(result.command);
    },
    cancel: () => {
      open.current = null;
      setDraft(null);
    },
  };
}

function NameInput({
  label,
  draft,
  onChange,
  onCommit,
  onCancel,
  marks = {},
}: Readonly<{
  label: string;
  draft: Draft;
  /** V97-D2: the drop mark of a page's textbox. */
  marks?: Readonly<{ 'data-page-drop'?: string; style?: CSSProperties }>;
  onChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}>) {
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // V58-R2: this key belongs to the input method; a plain Enter may follow it.
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') onCommit();
    else if (event.key === 'Escape') onCancel();
  };
  return (
    <input
      type="text"
      aria-label={label}
      aria-invalid={draft.invalid}
      // A double-click opened it to type in.
      autoFocus
      value={draft.value}
      {...marks}
      style={{ ...NAME_INPUT, ...marks.style }}
      // V94-U4: typing replaces the name.
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={onCommit}
    />
  );
}

/** V146-L1, L2: the tooltips of the icon buttons, by test ID. */
const TOOLTIPS: Readonly<Record<string, MessageKey>> = {
  'add-page': 'pages.addTitle',
  'duplicate-page': 'pages.duplicateTitle',
  'remove-page': 'pages.removeTitle',
  'reorder-forward': 'menu.forward',
  'reorder-backward': 'menu.backward',
  'reorder-front': 'menu.front',
  'reorder-back': 'menu.back',
};

/** One icon button per action, named by its label (V146-L1, L2). */
function Actions({
  buttons,
  onRun,
}: Readonly<{
  buttons: readonly ActionButton[];
  onRun: (button: ActionButton, event: MouseEvent) => void;
}>) {
  const t = useMessages();
  return buttons.map((button) => (
    <button
      key={button.testId}
      type="button"
      data-testid={button.testId}
      aria-label={button.label}
      title={t(TOOLTIPS[button.testId]!)}
      disabled={button.disabled}
      onClick={(event) => onRun(button, event)}
    >
      <Icon name={button.testId} />
    </button>
  ));
}

/**
 * The page list (MVP M8 contract, M8-L2): exactly one button per page, in order, inside one
 * element (`data-testid="pages"`), the active one pressed (`setActivePage`); a double-click
 * replaces that page's button with a rename textbox (`renamePage` on Enter or blur, Escape
 * cancels). The add, duplicate and remove icon buttons (`add-page`, `duplicate-page`, `remove-page`)
 * sit outside that element; a refused command shows its code (`pages-refusal`).
 *
 * The list grows and shrinks under a pointer that has not moved, so the later clicks of a
 * double-click can land on another control (V-58 contract, V58-P1 and P2). Their `detail` goes on
 * counting: a page action ignores them, and a row takes them only if the first click was its own.
 */
export function PageList() {
  const execute = useEditorCommands();
  const pages = usePages();
  const active = useActivePage();
  const [refusal, show] = useRefusal();
  const t = useMessages();
  const messages = useMessageTable();
  const rename = useRename(
    (id, value) => {
      const page = pages.find((entry) => entry.id === id);
      return page === undefined ? { invalid: false, command: null } : renamePageEdit(page, value);
    },
    (command) => show(execute(command)),
  );
  const { draft } = rename;
  /** The row that took the first click of the current series, if one did. */
  const clicked = useRef<string | null>(null);
  /** V97-D3: a drag ended the click series, so the next click on a row counts as a first one. */
  const fresh = useRef(false);
  /** The click after a drag opens no rename, whatever its count. */
  const single = useRef(false);
  const nav = useRef<HTMLElement | null>(null);
  const drag = usePageDrag({
    nav,
    pages,
    drop: (id, gap) => {
      const command = pageDropCommand(pages, id, gap);
      if (command !== null) show(execute(command));
    },
    onStart: () => {
      clicked.current = null;
      fresh.current = true;
    },
  });
  return (
    <div role="group" aria-label={t('pages.list')} style={PAGES}>
      <nav ref={nav} data-testid="pages" style={ROW}>
        {pageButtons(pages, active).map((button, index) =>
          draft !== null && draft.id === button.id ? (
            <NameInput
              key={button.testId}
              label={t('pages.name')}
              draft={draft}
              onChange={rename.change}
              onCommit={rename.commit}
              onCancel={rename.cancel}
              marks={pageDragMarks(drag.view, button.id, index, pages.length)}
            />
          ) : (
            <button
              key={button.testId}
              type="button"
              data-testid={button.testId}
              aria-pressed={button.pressed}
              {...pageDragMarks(drag.view, button.id, index, pages.length)}
              onPointerDown={(event) => drag.onPointerDown(event, button.id)}
              onKeyDown={(event) => {
                const step = pageKeyStep(event);
                if (step === 0) return;
                // Alt+ArrowLeft and Alt+ArrowRight are the browser's back and forward.
                event.preventDefault();
                const command = pageStepCommand(pages, button.id, step);
                // React keeps the focus on the button it moves.
                if (command !== null) show(execute(command));
              }}
              onClick={(event) => {
                if (event.detail <= 1 || fresh.current) clicked.current = button.id;
                // The browser may count this click as the second of the series the drag was in.
                single.current = fresh.current && event.detail > 1;
                fresh.current = false;
                if (clicked.current === button.id) show(execute(button.command));
              }}
              onDoubleClick={() => {
                if (single.current) single.current = false;
                else if (clicked.current === button.id) rename.start(button.id, button.label);
              }}
            >
              {button.label}
            </button>
          ),
        )}
      </nav>
      <Actions
        buttons={pageActions(pages, active, messages)}
        onRun={(button, event) => {
          // A press on an action starts or continues a series of its own (V97-D3).
          fresh.current = false;
          if (event.detail > 1) return;
          clicked.current = null;
          show(runPageAction(execute, button));
        }}
      />
      {refusal === null ? null : (
        <output role="status" data-testid="pages-refusal">
          {refusal}
        </output>
      )}
    </div>
  );
}

/** Props of `LayerTree` (V-25). */
export type LayerTreeProps = Readonly<{
  /** The tree's CSS height: 240 px by default (M8-N3), or e.g. `'100%'` to fill its parent. */
  height?: number | string;
  /** V96-S1: a field above the list that finds layers by name. Off by default. */
  search?: boolean;
  /** V96-M1: a right click menu on the rows, styled as `CanvasContextMenu`. Off by default. */
  rowMenu?: boolean;
}>;

/** Shift or Mod (Ctrl or Meta), as the canvas reads them, toggles a row in the selection. */
const toggles = (event: MouseEvent) => event.shiftKey || event.ctrlKey || event.metaKey;

/** What a row's controls call; one stable object per tree, reading the latest state from refs. */
type RowActions = Readonly<{
  toggle: (id: string) => void;
  click: (id: string, event: MouseEvent) => void;
  startRename: (id: string, name: string) => void;
  toggleVisible: (row: LayerRow) => void;
  toggleLocked: (row: LayerRow) => void;
  renameChange: (value: string) => void;
  renameCommit: () => void;
  renameCancel: () => void;
}>;

type RowProps = Readonly<{
  row: LayerRow;
  /** 0-based position in the list; `aria-posinset` is one more. */
  index: number;
  count: number;
  /** The measured row height, or null before the measurement (rows in normal flow). */
  height: number | null;
  /** The rename draft when it names this row, otherwise null. */
  draft: Draft | null;
  /** V48-D4: the row moves with the drag; a drop would land inside it. */
  dragging: boolean;
  dropInside: boolean;
  /** V129-F2: why the row's boolean draws nothing, else null. */
  sign: string | null;
  actions: RowActions;
}>;

/**
 * One row (V-20 contract, lever L2): memoized, so it renders only when its row object (reused by
 * the row cache while its node, depth, expansion and selection are unchanged), its position, the
 * row count, the measured height, its boolean's sign or its own rename draft change. Its handlers
 * are stable.
 */
const LayerRowItem = memo(function LayerRowItem({
  row,
  index,
  count,
  height,
  draft,
  dragging,
  dropInside,
  sign,
  actions,
}: RowProps) {
  countRender('layer-row');
  const t = useMessages();
  const placed =
    height === null
      ? null
      : ({ position: 'absolute', top: index * height, left: 0, right: 0, height } as const);
  return (
    <li
      data-testid={row.testId}
      data-depth={row.depth}
      data-selected={row.selected}
      data-hidden={!row.visible}
      data-locked={row.locked}
      data-inherited={row.inherited ?? undefined}
      data-dragging={dragging ? '' : undefined}
      data-drop={dropInside ? 'inside' : undefined}
      data-index={index}
      aria-setsize={count}
      aria-posinset={index + 1}
      style={{
        ...ROW,
        ...placed,
        boxSizing: 'border-box',
        listStyle: 'none',
        paddingLeft: row.depth * INDENT,
        opacity: (row.visible && row.inherited === null ? 1 : 0.5) * (dragging ? 0.5 : 1),
        ...(dropInside ? { outline: `2px solid ${DROP_COLOR}`, outlineOffset: -2 } : null),
      }}
    >
      {row.expandable ? (
        <button
          type="button"
          data-testid={`layer-toggle-${row.id}`}
          aria-expanded={row.expanded}
          aria-label={t(row.expanded ? 'layers.collapse' : 'layers.expand')}
          onClick={() => actions.toggle(row.id)}
        >
          {row.expanded ? '▾' : '▸'}
        </button>
      ) : null}
      {draft !== null ? (
        <NameInput
          key={draft.opening}
          label={t('layers.name')}
          draft={draft}
          onChange={actions.renameChange}
          onCommit={actions.renameCommit}
          onCancel={actions.renameCancel}
        />
      ) : (
        <button
          type="button"
          data-testid={`layer-name-${row.id}`}
          aria-pressed={row.selected}
          onClick={(event) => actions.click(row.id, event)}
          onDoubleClick={() => actions.startRename(row.id, row.name)}
        >
          {row.name}
        </button>
      )}
      {row.image ? (
        <span
          data-testid={`layer-image-${row.id}`}
          title={t('layers.imageFillTitle')}
          aria-label={t('layers.imageFill')}
        >
          <Icon name="image" />
        </span>
      ) : null}
      {row.icon === null ? null : (
        <span data-testid={`layer-icon-${row.id}`} data-icon={row.icon}>
          <Icon name={row.icon} />
        </span>
      )}
      {sign === null ? null : (
        <span data-testid={`layer-sign-${row.id}`} role="img" title={sign} aria-label={sign}>
          <Icon name="warning" />
        </span>
      )}
      <span>{row.typeName}</span>
      <button
        type="button"
        data-testid={`layer-lock-${row.id}`}
        data-layer-flag=""
        data-active={row.locked}
        aria-pressed={row.locked}
        aria-label={t(row.locked ? 'layers.unlock' : 'layers.lock')}
        title={t(row.locked ? 'menu.unlock' : 'menu.lock')}
        onClick={() => actions.toggleLocked(row)}
      >
        <Icon name={row.locked ? 'lock' : 'unlock'} />
      </button>
      <button
        type="button"
        data-testid={`layer-visible-${row.id}`}
        data-layer-flag=""
        data-active={!row.visible}
        aria-label={t(row.visible ? 'layers.hide' : 'layers.show')}
        title={t(row.visible ? 'menu.hide' : 'menu.show')}
        onClick={() => actions.toggleVisible(row)}
      >
        <Icon name={row.visible ? 'eye' : 'eye-off'} />
      </button>
    </li>
  );
});

const PATH_COMMANDS = { type: 'pathCommands' } as const;

/** Where the row menu is open: CSS px in the window, and the row it was opened on. */
type RowMenuAt = Readonly<{ left: number; top: number; id: string }>;

/**
 * The menu of a layer row (V96-M2 to M4), mounted while it is open: the canvas menu's items for
 * the selection and "Rename". `onDone` follows every close that returns the focus, after a
 * picked command has run; `renamed` is true when the pick opened a name field instead.
 */
function LayerRowMenu({
  at,
  onClose,
  onDone,
  onRename,
  report,
}: Readonly<{
  at: RowMenuAt;
  onClose: () => void;
  onDone: (renamed: boolean) => void;
  onRename: (id: string) => void;
  report: (result: CommandResult | null, fromMenu: boolean) => void;
}>) {
  const editor = useEditor();
  const execute = useEditorCommands();
  const snapshot = useEditorSelector((value) => value);
  const t = useMessages();
  const messages = useMessageTable();
  const renamed = useRef(false);
  const groups = layerMenuItems(
    snapshot,
    (id) => {
      renamed.current = true;
      onRename(id);
    },
    messages,
    useEditorQuery(PATH_COMMANDS),
  );
  // Stable while the menu is open: the view listens for outside presses with it.
  const latest = useRef({ onClose, onDone });
  useLayoutEffect(() => {
    latest.current = { onClose, onDone };
  });
  const [close] = useState(() => (refocus: boolean) => {
    latest.current.onClose();
    if (refocus) latest.current.onDone(false);
  });
  // Something else emptied the selection under the menu: nothing is left to act on.
  const empty = groups.length === 0;
  useEffect(() => {
    if (empty) latest.current.onClose();
  }, [empty]);
  const pick = (entry: ContextMenuItem) => {
    onClose();
    // Whether the row still had the focus when the command ran: only of use to "Paste to replace",
    // which waits for the clipboard first and then takes the row, with its focus, away.
    let onRow = false;
    const running = runItem(
      editor,
      (command) => {
        const active = document.activeElement?.getAttribute('data-testid');
        onRow = active === `layer-name-${at.id}`;
        return execute(command);
      },
      entry,
      { x: 0, y: 0 },
    );
    // Any other command runs before the first pause of `runItem`, so `onDone` sees its result.
    onDone(renamed.current);
    void running.then((result) => {
      if (onRow) onDone(false);
      if (!renamed.current) report(result, true);
    });
  };
  return (
    <ContextMenuView
      at={at}
      fixed
      label={t('menu.layer')}
      testId="layer-context-menu"
      groups={groups}
      onClose={close}
      onPick={pick}
    />
  );
}

/** The index of the row that contains `target`, from its `data-index`, or null. */
function rowIndexOf(target: EventTarget | null): number | null {
  if (!(target instanceof Element)) return null;
  const item = target.closest('li[data-index]');
  if (item === null) return null;
  const index = Number(item.getAttribute('data-index'));
  return Number.isInteger(index) ? index : null;
}

/**
 * The layer tree (MVP M8 contract, M8-L3 and L4; fixed height 240 px, M8-N3): the active page's
 * nodes front first, indented by depth, each row (`layer-<id>`) with its name and type. A
 * container's caret (`layer-toggle-<id>`) expands or collapses it (React state); an instance's
 * expansion is not listed. Clicking a name selects the node (`setSelection [id]`), with Shift or
 * Mod it toggles it; selected rows are marked (`data-selected`, a pressed name). A double-click,
 * or the canvas's `rename` key (V94-U4), renames (`setNodeProps name` on Enter or blur),
 * `layer-visible-<id>` hides or shows the node
 * (`setNodeProps visible`), `layer-lock-<id>` locks or unlocks it (`setNodeProps locked`, V31-U1;
 * both buttons carry `data-layer-flag`, and `data-active` when the row is hidden or locked, so a
 * host stylesheet can reveal the inactive ones on hover by opacity), and the forward, backward, front and back icon buttons reorder the
 * selection (`reorderNodes`). A refused command shows its code (`layers-refusal`).
 *
 * V-20 contract (levers L2 and L3, section 4): the list is windowed. Every row has one height,
 * measured once from the first mounted row; rows sit at index × height inside a list of
 * count × height, so the scroll range is that of every row. Only the rows in the viewport plus
 * `OVERSCAN_ROWS` on each side are mounted, with the first and last rows, the row of an open
 * rename and the focused row (and its neighbours, so Tab and Shift+Tab always find the next
 * row). Before the measurement, and in `renderToString`, the first `UNMEASURED_ROWS` rows are
 * mounted in normal flow.
 *
 * V-48: dragging a row moves it, or the selection it is in, to the shown line or into the outlined
 * container, with one `moveNodes` (contract docs/plans/viz-v48-layer-drag-contract.md).
 *
 * V-96 (contract docs/plans/viz-v96-layer-search-menu-contract.md): with `search`, a field above
 * the list (`layer-search`) shows the layers of the page whose name contains its text, flat and in
 * the tree's order, with their number (`layer-search-count`); emptying it opens the tree at the
 * selection. With `rowMenu`, a right click on a row selects it, unless it is selected, and opens
 * a menu (`layer-context-menu`) with the canvas menu's items and "Rename".
 *
 * V-25: `height` sets the tree's height (default 240 px, M8-N3); a host that sizes the tree
 * itself passes `'100%'` and gives the parent a definite height.
 */
export function LayerTree({
  height = TREE_HEIGHT,
  search = false,
  rowMenu = false,
}: LayerTreeProps = {}) {
  countRender('layers');
  const execute = useEditorCommands();
  const document = useEditorSelector(documentOf);
  const active = useActivePage();
  const selection = useSelection();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [refusal, show] = useRefusal();
  const t = useMessages();
  const messages = useMessageTable();
  const [cache] = useState(createLayerRowCache);
  // V96-S2: the search text (React state, as the expansions) and its query; '' shows the tree.
  const [text, setText] = useState('');
  const query = search ? layerSearchQuery(text) : '';
  const rows = useMemo(
    () =>
      query === ''
        ? layerRows(document, active, expanded, selection, cache, messages)
        : searchLayerRows(document, active, query, selection, cache, messages),
    [document, active, expanded, selection, cache, query, messages],
  );
  const rename = useRename(
    (id, value) => {
      const row = rows.find((entry) => entry.id === id);
      return row === undefined ? { invalid: false, command: null } : renameNodeEdit(row, value);
    },
    (command) => show(execute(command)),
  );
  const { draft } = rename;

  // The latest values for the stable row actions.
  // Assigned after commit, so a render React discards never leaves its values here.
  const latest = useRef({ execute, selection, show, rename });
  useLayoutEffect(() => {
    latest.current = { execute, selection, show, rename };
  });
  const [actions] = useState<RowActions>(() => ({
    toggle: (id) => setExpanded((current) => toggleExpanded(current, id)),
    click: (id, event) => {
      const { execute: run, selection: current, show: report } = latest.current;
      report(run(rowClickCommand(current, id, toggles(event))));
    },
    startRename: (id, name) => latest.current.rename.start(id, name),
    toggleVisible: (row) => {
      const { execute: run, show: report } = latest.current;
      report(run(visibilityCommand(row)));
    },
    toggleLocked: (row) => {
      const { execute: run, show: report } = latest.current;
      report(run(lockCommand(row)));
    },
    renameChange: (value) => latest.current.rename.change(value),
    renameCommit: () => latest.current.rename.commit(),
    renameCancel: () => latest.current.rename.cancel(),
  }));

  // V94-U4: the canvas's rename key opens the row's field, inside whatever holds the layer; the
  // field takes the focus, which scrolls it into view.
  const editor = useEditor();
  useEffect(
    () =>
      editor.subscribe((event) => {
        if (event.type !== 'request' || event.request !== 'rename') return;
        const current = editor.getSnapshot().document;
        const node = current.nodes[event.id]!;
        const above = ancestorIds(current, node.id);
        // V96-S6: the row shows in the tree, not among the results of a search.
        setText('');
        setExpanded((open) => new Set([...open, ...above]));
        latest.current.rename.start(node.id, node.name);
      }),
    [editor],
  );

  // The window: the measured row height, the list's scroll offset and height, the focused row.
  const list = useRef<HTMLDivElement | null>(null);
  const [rowHeight, setRowHeight] = useState<number | null>(null);
  const [view, setView] = useState({ scrollTop: 0, height: 0 });
  // The focused row by ID, so it stays pinned when rows above it are added or removed.
  const [focusedId, setFocusedId] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (rowHeight !== null) return;
    const element = list.current;
    const first = element?.querySelector('li');
    if (element === null || element === undefined || first === null || first === undefined) return;
    const height = first.getBoundingClientRect().height;
    if (!(height > 0)) return;
    setRowHeight(height);
    setView({ scrollTop: element.scrollTop, height: element.clientHeight });
  });
  const onScroll = () => {
    const element = list.current;
    if (element === null) return;
    setView({ scrollTop: element.scrollTop, height: element.clientHeight });
  };
  // A list that changes height (a refusal shown or cleared, a resized column) or that was hidden
  // at mount updates its viewport; the render after it measures the row height if still unset.
  useEffect(() => {
    const element = list.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      setView((current) =>
        current.height === element.clientHeight && current.scrollTop === element.scrollTop
          ? current
          : { scrollTop: element.scrollTop, height: element.clientHeight },
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // V96-S5: when the query becomes empty the tree opens at the selection, and the topmost
  // selected row is brought into view once its rows are laid out.
  const searchField = useRef<HTMLInputElement | null>(null);
  const reveal = useRef(false);
  const changeSearch = (value: string) => {
    if (value === text) return;
    // An open name field would take the focus when its row comes back.
    if (draft !== null) rename.cancel();
    if (query !== '' && layerSearchQuery(value) === '') {
      const above = selection.flatMap((id) => ancestorIds(document, id));
      setExpanded((open) => new Set([...open, ...above]));
      reveal.current = true;
    }
    // New results show from their first row.
    if (search && layerSearchQuery(value) !== query && layerSearchQuery(value) !== '') {
      if (list.current !== null) list.current.scrollTop = 0;
    }
    setText(value);
  };
  useLayoutEffect(() => {
    if (!reveal.current || query !== '' || rowHeight === null) return;
    reveal.current = false;
    const element = list.current;
    const index = rows.findIndex((row) => row.selected);
    if (element === null || index < 0) return;
    const top = index * rowHeight;
    if (top < element.scrollTop || top + rowHeight > element.scrollTop + element.clientHeight) {
      element.scrollTop = Math.max(0, top - (element.clientHeight - rowHeight) / 2);
    }
  });

  // V96-M1 and M4: the row menu, and the row that gets the focus once it has closed.
  const [menu, setMenu] = useState<RowMenuAt | null>(null);
  const [refocus, setRefocus] = useState<Readonly<{ id: string }> | null>(null);
  useLayoutEffect(() => {
    if (refocus === null) return;
    setRefocus(null);
    const names = [
      ...(list.current?.querySelectorAll<HTMLElement>('button[data-testid^="layer-name-"]') ?? []),
    ];
    const target =
      names.find((name) => name.getAttribute('data-testid') === `layer-name-${refocus.id}`) ??
      names.find((name) => name.getAttribute('aria-pressed') === 'true');
    target?.focus({ preventScroll: true });
  }, [refocus]);

  const { view: drag, onPointerDown } = useLayerDrag({
    list,
    document,
    page: active,
    rows,
    rowHeight,
    open: (id) => setExpanded((current) => (current.has(id) ? current : new Set([...current, id]))),
    show,
  });
  const drop = drag?.drop ?? null;
  const onContextMenu = (event: MouseEvent<HTMLUListElement>) => {
    const { target } = event;
    // An open name field keeps the browser's menu for its text, as does the list below the rows.
    if (!(target instanceof Element) || target.closest('input') !== null) return;
    const item = target.closest('li[data-index]');
    const index = rowIndexOf(item);
    const row = index === null ? undefined : rows[index];
    if (item === null || row === undefined) return;
    event.preventDefault();
    // No menu, the browser's neither, in the middle of a row press or drag (a Mac Ctrl+click
    // holds the primary button too, and opens it).
    if (drag !== null || ((event.buttons & 1) !== 0 && !event.ctrlKey)) return;
    if (!row.selected) {
      const result = execute(rowClickCommand(selection, row.id, false));
      show(result);
      if (!result.ok) return;
    }
    // The menu key or Shift+F10 on a focused control: no pointer position (a right button press
    // reports button 2; a Mac Ctrl+click button 0 with Ctrl). The menu opens below the row.
    const keyboard = event.button !== 2 && !event.ctrlKey;
    const box = item.getBoundingClientRect();
    setMenu({
      id: row.id,
      left: keyboard ? box.left + row.depth * INDENT + 16 : event.clientX,
      top: keyboard ? box.bottom : event.clientY,
    });
  };

  const count = rows.length;
  const range = windowRange(count, rowHeight, view.scrollTop, view.height);
  const indexOf = (id: string | null) => {
    if (id === null) return null;
    const index = rows.findIndex((row) => row.id === id);
    return index < 0 ? null : index;
  };
  const indexes = mountedIndexes(
    range,
    count,
    rowHeight !== null,
    indexOf(focusedId),
    indexOf(draft?.id ?? null),
  );

  return (
    <section
      aria-label={t('layers.panel')}
      data-testid="layers"
      style={{ display: 'flex', flexDirection: 'column', height, boxSizing: 'border-box' }}
    >
      <div role="toolbar" aria-label={t('layers.arrange')} className="vs-arrange" style={ROW}>
        <Actions
          buttons={reorderActions(selection, messages)}
          onRun={(button) => show(runAction(execute, button))}
        />
      </div>
      {search ? (
        <div role="search" data-testid="layer-search-row" style={ROW}>
          <input
            ref={searchField}
            type="text"
            data-testid="layer-search"
            aria-label={t('layers.search')}
            placeholder={t('layers.search')}
            autoComplete="off"
            spellCheck={false}
            value={text}
            style={SEARCH_INPUT}
            onChange={(event) => changeSearch(event.target.value)}
            onKeyDown={(event) => {
              // The key belongs to the input method (as V58-R2).
              if (event.nativeEvent.isComposing || event.key !== 'Escape' || text === '') return;
              event.preventDefault();
              changeSearch('');
            }}
          />
          {text === '' ? null : (
            <button
              type="button"
              data-testid="layer-search-clear"
              aria-label={t('layers.clearSearch')}
              title={t('layers.clearSearch')}
              onClick={() => {
                changeSearch('');
                searchField.current?.focus();
              }}
            >
              ×
            </button>
          )}
        </div>
      ) : null}
      {query === '' ? null : (
        <output role="status" data-testid="layer-search-count">
          {rows.length === 0
            ? t('layers.foundNone')
            : t(rows.length === 1 ? 'layers.found.one' : 'layers.found.other', {
                count: rows.length,
              })}
        </output>
      )}
      {refusal === null ? null : (
        <output role="status" data-testid="layers-refusal">
          {refusal}
        </output>
      )}
      <div ref={list} data-testid="layer-list-viewport" style={LIST} onScroll={onScroll}>
        <ul
          aria-label={t('layers.list')}
          style={
            rowHeight === null
              ? LIST_ROWS
              : { ...LIST_ROWS, position: 'relative', height: count * rowHeight }
          }
          // V96-S4: a drop position among results names no place in the tree.
          onPointerDown={query === '' ? onPointerDown : undefined}
          onContextMenu={rowMenu ? onContextMenu : undefined}
          onFocus={(event) => {
            const index = rowIndexOf(event.target);
            setFocusedId(index === null ? null : (rows[index]?.id ?? null));
          }}
          onBlur={(event) => {
            if (rowIndexOf(event.relatedTarget) === null) setFocusedId(null);
          }}
        >
          {indexes.map((index) => {
            const row = rows[index]!;
            return (
              <LayerRowItem
                key={row.id}
                row={row}
                index={index}
                count={count}
                height={rowHeight}
                draft={draft !== null && draft.id === row.id ? draft : null}
                dragging={drag !== null && insideAny(document, drag.moved, row.id)}
                sign={booleanSign(editor.booleanState(row.id), messages)}
                dropInside={drop !== null && drop.kind === 'inside' && drop.parent === row.id}
                actions={actions}
              />
            );
          })}
        </ul>
        {drop === null || drop.kind !== 'gap' || rowHeight === null ? null : (
          <div
            data-testid="layer-drop-line"
            data-gap={drop.gap}
            data-depth={drop.depth}
            style={{
              position: 'absolute',
              top: Math.max(
                0,
                Math.min(drop.gap * rowHeight - 1, count * rowHeight - DROP_LINE_PX),
              ),
              left: drop.depth * INDENT,
              right: 0,
              height: DROP_LINE_PX,
              background: DROP_COLOR,
              pointerEvents: 'none',
            }}
          />
        )}
      </div>
      {menu === null ? null : (
        <LayerRowMenu
          at={menu}
          onClose={() => setMenu(null)}
          onDone={(renamed) => setRefocus(renamed ? null : { id: menu.id })}
          onRename={(id) => {
            const row = rows.find((entry) => entry.id === id);
            if (row !== undefined) rename.start(row.id, row.name);
          }}
          report={show}
        />
      )}
    </section>
  );
}
