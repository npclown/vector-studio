import { useEditor, type Editor } from '@vector-studio/react';
import { useSyncExternalStore } from 'react';
import { folderTree, type NamedEntry } from './name-folders.js';
import { tablesOfDocument } from './styles-model.js';
import { folderKey, tableEntries, treeFolders, type TableName } from './table-list-model.js';

// V-178 contract, V178-P1: which folders of the Styles panel are closed, kept for each editor while
// the page is loaded, also while no panel shows them.

/** The keys of a table's closed folders, and the entries they were last checked with. */
type Closed = Readonly<{ keys: ReadonlySet<string>; entries: readonly NamedEntry[] }>;
const NONE: ReadonlySet<string> = new Set();

class ClosedFolders {
  private readonly tables = new Map<TableName, Closed>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly editor: Editor) {
    editor.subscribe(() => this.drop());
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  readonly get = (table: TableName): ReadonlySet<string> => this.tables.get(table)?.keys ?? NONE;

  readonly set = (table: TableName, keys: ReadonlySet<string>): void => {
    if (keys.size === 0) this.tables.delete(table);
    else this.tables.set(table, { keys, entries: this.entriesOf(table) });
    for (const listener of [...this.listeners]) listener();
  };

  private entriesOf(table: TableName): readonly NamedEntry[] {
    return tableEntries(tablesOfDocument(this.editor.getSnapshot().document), table);
  }

  /** Forgets the folders that are gone, so that one an undo brings back is open. */
  private drop(): void {
    for (const [table, { keys, entries }] of [...this.tables]) {
      const now = this.entriesOf(table);
      if (now === entries) continue;
      const folders = new Set(treeFolders(folderTree(now)).map(folderKey));
      const left = [...keys].filter((key) => folders.has(key));
      if (left.length < keys.size) this.set(table, new Set(left));
      else this.tables.set(table, { keys, entries: now });
    }
  }
}

const stores = new WeakMap<Editor, ClosedFolders>();

/** The keys of the closed folders of `table`, and what replaces them. */
export function useClosedFolders(
  table: TableName,
): readonly [ReadonlySet<string>, (keys: ReadonlySet<string>) => void] {
  const editor = useEditor();
  let store = stores.get(editor);
  if (store === undefined) {
    store = new ClosedFolders(editor);
    stores.set(editor, store);
  }
  const { get, set, subscribe } = store;
  const read = () => get(table);
  return [useSyncExternalStore(subscribe, read, read), (keys) => set(table, keys)];
}
