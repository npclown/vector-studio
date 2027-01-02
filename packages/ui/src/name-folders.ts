// V-178 contract (docs/plans/viz-v178-style-variable-folders-contract.md), section 3: the folders that
// "/" in the names of styles and variables stands for. Only the panels read names so: the document
// and its commands know no folder.

/** An entry of a table of styles or variables. */
export type NamedEntry = Readonly<{ id: string; name: string }>;

/** One place of a level: an entry, or a folder with the level inside it. */
export type FolderItem<T extends NamedEntry> =
  | Readonly<{ kind: 'entry'; entry: T }>
  | Readonly<{
      kind: 'folder';
      /** The folder's parts, the outermost first and its own last. */
      path: readonly string[];
      items: readonly FolderItem<T>[];
    }>;

/** The parts of a name between its "/", without white space around them and without empty ones. */
export const nameParts = (name: string): readonly string[] =>
  name
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part !== '');

/** V178-F1: the folders an entry of this name is in, the outermost first. */
export const nameFolders = (name: string): readonly string[] => nameParts(name).slice(0, -1);

/**
 * V178-F2: `entries`, a table in its order, as a tree. In each level, entries and folders stand in the
 * order in which the table first names them.
 */
export function folderTree<T extends NamedEntry>(entries: readonly T[]): readonly FolderItem<T>[] {
  type Level = { items: FolderItem<T>[]; folders: Map<string, Level> };
  const newLevel = (): Level => ({ items: [], folders: new Map() });
  const root = newLevel();
  for (const entry of entries) {
    let level = root;
    const folders = nameFolders(entry.name);
    folders.forEach((part, depth) => {
      let inner = level.folders.get(part);
      if (inner === undefined) {
        inner = newLevel();
        level.folders.set(part, inner);
        level.items.push({ kind: 'folder', path: folders.slice(0, depth + 1), items: inner.items });
      }
      level = inner;
    });
    level.items.push({ kind: 'entry', entry });
  }
  return root.items;
}

/** The entries of a tree in the order a person reads them: each folder's content at its place. */
export const treeEntries = <T extends NamedEntry>(items: readonly FolderItem<T>[]): readonly T[] =>
  items.flatMap((item) => (item.kind === 'entry' ? [item.entry] : treeEntries(item.items)));

/** V178-F2: the order in which a table is shown, which is its own while no name has a folder. */
export const shownEntries = <T extends NamedEntry>(entries: readonly T[]): readonly T[] =>
  treeEntries(folderTree(entries));
