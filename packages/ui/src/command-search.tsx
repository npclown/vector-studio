import {
  copyAs,
  placeImagesFromPicker,
  useEditor,
  useEditorQuery,
  useEditorSelector,
  type EditorSnapshot,
} from '@vector-studio/react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  commandEntries,
  nextCommandIndex,
  searchCommands,
  type CommandEntry,
  type HostCommand,
} from './command-search-model.js';
import { hasStarTool } from './editor-toolbar-model.js';
import { useMessageTable } from './locale.js';

/** Props of `CommandSearch`. */
export type CommandSearchProps = Readonly<{
  /**
   * Called when an entry is picked, before it runs: the host closes its box and gives the focus
   * back here, so a command that asks for a field can take it after.
   */
  onRun: () => void;
  /** `EditorCanvas`'s prop of that name: whether Ctrl or Cmd+Shift+K places an image. */
  placeImageShortcut?: boolean;
  /** `EditorCanvas`'s prop of that name: whether Ctrl or Cmd+Shift+C copies as a PNG (V-104). */
  copyAsPngShortcut?: boolean;
  /**
   * V106-U1: the host's own commands, such as a file menu's, listed after the editor's named
   * entries and before "Other". Pass a
   * list that changes only when a command does.
   */
  commands?: readonly HostCommand[];
}>;

const NO_COMMANDS: readonly HostCommand[] = [];

const whole = (snapshot: EditorSnapshot) => snapshot;
const EXTENSIONS = { type: 'extensions' } as const;
const PATH_COMMANDS = { type: 'pathCommands' } as const;

/**
 * V-98 contract, V98-U4: a field that finds an editor command by name and runs it. The field keeps
 * the focus; the arrow keys move the active row and Enter runs it. It carries `vs-*` class names
 * and no colours, and no box of its own: the host puts it in a dialog.
 */
export function CommandSearch({
  onRun,
  placeImageShortcut = true,
  copyAsPngShortcut = true,
  commands = NO_COMMANDS,
}: CommandSearchProps) {
  const editor = useEditor();
  const snapshot = useEditorSelector(whole);
  const starTool = hasStarTool(useEditorQuery(EXTENSIONS));
  const pathCommands = useEditorQuery(PATH_COMMANDS);
  const messages = useMessageTable();
  const [query, setQuery] = useState('');
  const entries = useMemo(
    () =>
      commandEntries(
        snapshot,
        placeImageShortcut,
        copyAsPngShortcut,
        commands,
        starTool,
        messages,
        pathCommands,
      ),
    [snapshot, placeImageShortcut, copyAsPngShortcut, commands, starTool, messages, pathCommands],
  );
  const matches = useMemo(() => searchCommands(entries, query), [entries, query]);
  const [picked, setPicked] = useState<number | null>(null);
  // Until a key or the pointer picks a row, the first enabled match is the active one.
  const active =
    picked !== null && picked < matches.length ? picked : nextCommandIndex(matches, -1, 1);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const optionId = (index: number) => `${id}-${index}`;
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, matches]);

  const run = (entry: CommandEntry | undefined) => {
    if (entry === undefined || entry.disabled) return;
    onRun();
    if (entry.placeImage === true) void placeImagesFromPicker(editor).catch(() => undefined);
    // V-104: the outcome goes to the subscribers of `subscribeCopyAsNotices`.
    else if (entry.copyAs !== undefined) void copyAs(editor, entry.copyAs);
    else entry.run((command) => editor.execute(command));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // A key that an input method takes, to choose a candidate or to confirm, is not ours.
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setPicked(nextCommandIndex(matches, active, event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) run(matches[active]);
    }
  };
  return (
    <div
      className="vs-command-search"
      data-testid="command-search"
      // The field keeps the focus, whatever else is pressed.
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}
    >
      <input
        type="text"
        role="combobox"
        aria-label={messages['shortcut.commands']}
        aria-expanded
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={active < 0 ? undefined : optionId(active)}
        placeholder={messages['shortcut.commands']}
        autoComplete="off"
        spellCheck={false}
        autoFocus
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPicked(null);
        }}
        onKeyDown={onKeyDown}
      />
      <ul ref={list} id={`${id}-list`} role="listbox" aria-label={messages['command.list']}>
        {matches.map((entry, index) => (
          <li
            key={entry.id}
            id={optionId(index)}
            role="option"
            aria-selected={index === active}
            aria-disabled={entry.disabled}
            data-testid={`command-${entry.id}`}
            onMouseMove={() => {
              if (!entry.disabled && index !== active) setPicked(index);
            }}
            onClick={() => run(entry)}
          >
            <span className="vs-command-label">{entry.label}</span>
            <span className="vs-command-group">{entry.group}</span>
            {entry.shortcut === null ? null : <kbd>{entry.shortcut}</kbd>}
          </li>
        ))}
      </ul>
      {/* Always there, so that a screen reader says the text when it comes. */}
      <p className="vs-command-empty" role="status">
        {matches.length === 0 ? messages['command.none'] : ''}
      </p>
    </div>
  );
}
