import type { Command, DocumentCommand } from '@vector-studio/react';
import {
  folderTree,
  nameFolders,
  nameParts,
  treeEntries,
  type FolderItem,
  type NamedEntry,
} from './name-folders.js';
import type { StyleTables } from './styles-model.js';

// V-178 contract (docs/plans/viz-v178-style-variable-folders-contract.md), section 5: what the lists
// of the Styles panel send for a move and for a new folder name, internal to the package.

/** One of the five tables. */
export type TableName = Extract<DocumentCommand, { type: 'reorderTable' }>['table'];

/** The entries of `table`, in its order. */
export const tableEntries = (tables: StyleTables, table: TableName): readonly NamedEntry[] =>
  (table === 'variables' ? tables.variables?.items : tables[table]) ?? [];

/** One string for a folder's path. */
export const folderKey = (path: readonly string[]): string => JSON.stringify(path);

/** What names an item among its siblings; an entry and a folder never share one. */
export const itemId = <T extends NamedEntry>(item: FolderItem<T>): string =>
  item.kind === 'entry' ? entryId(item.entry.id) : folderId(item.path);
export const entryId = (id: string): string => `entry ${id}`;
export const folderId = (path: readonly string[]): string => `folder ${folderKey(path)}`;

/** Whether `path` is the folder `outer` or one inside it. */
const isWithin = (path: readonly string[], outer: readonly string[]): boolean =>
  outer.every((part, index) => path[index] === part);

/** Every folder of a tree, those inside others included, in shown order. */
export const treeFolders = <T extends NamedEntry>(
  items: readonly FolderItem<T>[],
): readonly (readonly string[])[] =>
  items.flatMap((item) => (item.kind === 'entry' ? [] : [item.path, ...treeFolders(item.items)]));

/** V178-P2, P3: moves the item `id` of the level inside folder `path` to `index` of that level. */
export function moveItemCommand(
  table: TableName,
  entries: readonly NamedEntry[],
  path: readonly string[],
  id: string,
  index: number | null,
): Command | null {
  if (index === null) return null;
  const moved = (
    items: readonly FolderItem<NamedEntry>[],
    depth: number,
  ): readonly FolderItem<NamedEntry>[] => {
    if (depth < path.length) {
      return items.map((item) =>
        item.kind === 'folder' && item.path[depth] === path[depth]
          ? { ...item, items: moved(item.items, depth + 1) }
          : item,
      );
    }
    const item = items.find((one) => itemId(one) === id);
    if (item === undefined) return items;
    const others = items.filter((one) => one !== item);
    return [...others.slice(0, index), item, ...others.slice(index)];
  };
  const ids = treeEntries(moved(folderTree(entries), 0)).map((entry) => entry.id);
  return { type: 'reorderTable', table, ids };
}

/** V178-P4: what a new text for a folder's name does. */
export type FolderRename = Readonly<{
  command: Command;
  /** Where a folder of before is now, or null for the one that the rename dissolves. */
  placeOf: (path: readonly string[]) => readonly string[] | null;
  /** The keys of the closed folders after it, from those of before. */
  closedAfter: (closed: ReadonlySet<string>) => ReadonlySet<string>;
}>;

/** V178-P4: gives folder `path` the name `text`, or null for the name it has. */
export function renameFolder(
  table: TableName,
  entries: readonly NamedEntry[],
  path: readonly string[],
  text: string,
): FolderRename | null {
  const parts = nameParts(text);
  if (parts.length === 1 && parts[0] === path.at(-1)) return null;
  const target = [...path.slice(0, -1), ...parts];
  const within = (folders: readonly string[]) => isWithin(folders, path);
  const replaced = (folders: readonly string[]) => [...target, ...folders.slice(path.length)];
  const placeOf: FolderRename['placeOf'] = (folders) =>
    !within(folders)
      ? folders
      : folders.length === path.length && parts.length === 0
        ? null
        : replaced(folders);
  return {
    command: {
      type: 'renameTableEntries',
      table,
      names: entries
        .filter(({ name }) => within(nameFolders(name)))
        .map(({ id, name }) => ({ id, name: replaced(nameParts(name)).join('/') })),
    },
    placeOf,
    closedAfter: (closed) => {
      const before = treeFolders(folderTree(entries));
      // A folder the rename leaves where it is keeps its own state, also when others join it.
      const kept = before.filter((folders) => !within(folders)).map(folderKey);
      const moved = before
        .filter((folders) => within(folders) && closed.has(folderKey(folders)))
        .map(placeOf)
        .filter((folders) => folders !== null)
        .map(folderKey);
      return new Set([
        ...kept.filter((key) => closed.has(key)),
        ...moved.filter((key) => !kept.includes(key)),
      ]);
    },
  };
}
