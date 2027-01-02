import type { Command } from '@vector-studio/react';
import { useMemo, useRef, type ReactNode } from 'react';
import { useClosedFolders } from './closed-folders.js';
import { DragHandle, dragMarks } from './drag-handle.js';
import { Row, TextField } from './fields.js';
import { useMessages } from './locale.js';
import { folderTree, treeEntries, type FolderItem, type NamedEntry } from './name-folders.js';
import { dropIndex, stepIndex } from './page-drag.js';
import type { RowPlace } from './row-focus.js';
import {
  entryId,
  folderId,
  folderKey,
  itemId,
  moveItemCommand,
  renameFolder,
  treeFolders,
  type TableName,
} from './table-list-model.js';
import { usePageDrag } from './use-page-drag.js';

// V-178 contract (docs/plans/viz-v178-style-variable-folders-contract.md), V178-P1 to P4: one list of
// the Styles panel, whose folders open and close and whose rows are moved by their handles.

/** The start of each table's message keys and of its rows' test IDs. */
const WORDS = {
  colorStyles: { keys: 'styles.colour', testId: 'style' },
  textStyles: { keys: 'styles.text', testId: 'text-style' },
  effectStyles: { keys: 'styles.effect', testId: 'effect-style' },
  gridStyles: { keys: 'styles.grid', testId: 'grid-style' },
  variables: { keys: 'variables', testId: 'variable' },
} as const;

/** V178-P1: how much further in each level stands, and how many levels do. */
const INDENT_PX = 12;
const MAX_INDENTS = 4;

/** A column, as the drag reads its direction. */
const LIST_STYLE = { display: 'flex', flexDirection: 'column' } as const;
/** V178-P1b: a name field gives the room for its row's handle and takes what its line has left. */
export const NAME_STYLE = { flex: '1 1 64px', minWidth: 64, boxSizing: 'border-box' } as const;
/**
 * V178-P1b: a row's 16 px handle hangs 8 px out to the left and takes 2 px of the gap, so handle, gap
 * and the field's 64 px need 74 px. The field alone took 81 px before with the fonts of Windows; where
 * it took 74 px or more, a handle adds no line, whatever else the row shows.
 */
const HANDLE_STYLE = { marginLeft: -8, marginRight: -2 } as const;
/** V178-P1: a folder, and a row in one, starts without a handle where it does with one. */
const NO_HANDLE_STYLE = { ...HANDLE_STYLE, flex: 'none', width: 16 } as const;
const TOGGLE_STYLE = {
  flex: 'none',
  width: 16,
  padding: 0,
  border: 'none',
  background: 'none',
  textAlign: 'center',
} as const;

/** What the rows of one table share. */
type List<T extends NamedEntry> = Readonly<{
  table: TableName;
  entries: readonly T[];
  run: (command: Command) => boolean;
  /** Runs a command that gives rows new names, and then finds the focused control's place again. */
  rename: (command: Command, placeOf?: RowPlace) => boolean;
  /** An entry's controls: its number from 1 in shown order, and its handle, which comes first. */
  children: (entry: T, n: number, handle: ReactNode) => ReactNode;
}>;

type Shown<T extends NamedEntry> = List<T> &
  Readonly<{
    /** The number of each entry and of each folder by its item ID, closed folders' content included. */
    numbers: ReadonlyMap<string, number>;
    closed: ReadonlySet<string>;
    setClosed: (keys: ReadonlySet<string>) => void;
  }>;

/** The entries of one table in shown order (V178-F2). */
export function TableList<T extends NamedEntry>(list: List<T>) {
  const { table, entries } = list;
  const items = useMemo(() => folderTree(entries), [entries]);
  const numbers = useMemo(
    () =>
      new Map([
        ...treeEntries(items).map(({ id }, index) => [entryId(id), index + 1] as const),
        ...treeFolders(items).map((path, index) => [folderId(path), index + 1] as const),
      ]),
    [items],
  );
  const [closed, setClosed] = useClosedFolders(table);
  return <Level list={{ ...list, numbers, closed, setClosed }} path={[]} items={items} />;
}

/** V178-P2: the siblings of one level, each one element of the column that the drag measures. */
function Level<T extends NamedEntry>({
  list,
  path,
  items,
}: {
  list: Shown<T>;
  /** The folder that holds the level; empty for the table itself. */
  path: readonly string[];
  items: readonly FolderItem<T>[];
}) {
  const t = useMessages();
  const { table, entries, run, numbers } = list;
  const { keys, testId } = WORDS[table];
  const column = useRef<HTMLDivElement | null>(null);
  const siblings = useMemo(() => items.map((item) => ({ id: itemId(item) })), [items]);
  const move = (id: string, index: number | null) => {
    const command = moveItemCommand(table, entries, path, id, index);
    if (command !== null) run(command);
  };
  const drag = usePageDrag({
    nav: column,
    pages: siblings,
    drop: (id, gap) => move(id, dropIndex(siblings, id, gap)),
  });
  return (
    <div
      ref={column}
      style={{
        ...LIST_STYLE,
        ...(path.length > 0 && path.length <= MAX_INDENTS ? { marginLeft: INDENT_PX } : {}),
      }}
    >
      {items.map((item, index) => {
        const id = itemId(item);
        const n = numbers.get(id)!;
        const { dragged, drop, style } = dragMarks(drag.view, id, index, items.length);
        const folder = item.kind === 'folder';
        const handle =
          items.length > 1 ? (
            <DragHandle
              id={id}
              label={
                folder
                  ? t(`${keys}.moveFolder`, { path: item.path.join(' / ') })
                  : t(`${keys}.move`, { n })
              }
              testId={`${testId}${folder ? '-folder' : ''}-${n}-grip`}
              style={HANDLE_STYLE}
              drag={drag}
              move={(step) => move(id, stepIndex(siblings, id, step))}
            />
          ) : (
            (folder || path.length > 0) && <span aria-hidden="true" style={NO_HANDLE_STYLE} />
          );
        return (
          <div
            key={id}
            data-table-row={folder ? undefined : `${table} ${id}`}
            data-table-dragged={dragged}
            data-table-drop={drop}
            style={style}
          >
            {folder ? (
              <Folder list={list} folder={item} n={n} handle={handle} />
            ) : (
              list.children(item.entry, n, handle)
            )}
          </div>
        );
      })}
    </div>
  );
}

/** V178-P1, P4: a folder's row, and its level while it is open. */
function Folder<T extends NamedEntry>({
  list,
  folder: { path, items },
  n,
  handle,
}: {
  list: Shown<T>;
  folder: Extract<FolderItem<T>, { kind: 'folder' }>;
  n: number;
  handle: ReactNode;
}) {
  const t = useMessages();
  const { table, entries, rename, closed, setClosed } = list;
  const { keys, testId: prefix } = WORDS[table];
  const testId = `${prefix}-folder-${n}`;
  const key = folderKey(path);
  const open = !closed.has(key);
  const label = t(`${keys}.folder`, { path: path.join(' / ') });
  return (
    <>
      <div data-table-row={`${table} ${folderId(path)}`}>
        <Row>
          {handle}
          <button
            type="button"
            aria-label={label}
            aria-expanded={open}
            data-testid={`${testId}-toggle`}
            style={TOGGLE_STYLE}
            onClick={() => {
              const next = new Set(closed);
              if (open) next.add(key);
              else next.delete(key);
              setClosed(next);
            }}
          >
            {open ? '▾' : '▸'}
          </button>
          <TextField
            identity={key}
            label={t('styles.nameFieldOf', { name: label })}
            testId={`${testId}-name`}
            value={path.at(-1)!}
            inputStyle={NAME_STYLE}
            commit={(text) => {
              const change = renameFolder(table, entries, path, text);
              if (change === null) return true;
              const done = rename(change.command, (row) => {
                const from = treeFolders(folderTree(entries)).find(
                  (folders) => row === `${table} ${folderId(folders)}`,
                );
                if (from === undefined) return row;
                const to = change.placeOf(from);
                return to === null ? null : `${table} ${folderId(to)}`;
              });
              if (done) setClosed(change.closedAfter(closed));
              return done;
            }}
          />
        </Row>
      </div>
      {open && <Level list={list} path={path} items={items} />}
    </>
  );
}
