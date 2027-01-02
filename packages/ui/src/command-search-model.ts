import type {
  Command,
  CommandResult,
  CopyAsFormat,
  EditorSnapshot,
  JsonValue,
  PathCommands,
} from '@vector-studio/react';
import { anyInBoolean, booleanTarget, flattenAction } from './boolean-model.js';
import { clipboardChord } from './context-menu-model.js';
import { actionShortcut, chordLabel, macKeymap, shortcutFor } from './editor-toolbar-model.js';
import { layerCommandsEnabled, wrapsInSection } from './layer-command-model.js';
import { EN_MESSAGES, formatMessage, nameOf, type MessageKey, type Messages } from './messages.js';
import { SAME_PROPERTIES, selectSameActions } from './select-same-model.js';
import { NAMED_ACTIONS, isNamed, ownName } from './shortcut-model.js';
import { runAction, symbolActions } from './toolbar-model.js';

// V-98 contract, V98-U1 to U3: the command search as a pure model over the editor's snapshot.

/** One command of the search: test ID `command-<id>`. */
export type CommandEntry = Readonly<{
  id: string;
  label: string;
  group: string;
  /** Its shortcut as a person reads it, or null. */
  shortcut: string | null;
  /** Whether it would do nothing now (V98-U2); a disabled entry does not run. */
  disabled: boolean;
  /** Other names it is found by, which are not shown (V162-L5). */
  keywords?: readonly string[];
  /** Its group in English where another is shown; found last, as a group is no name (V162-L5). */
  englishGroup?: string;
  /** Set for Place image, which opens a file picker in place of a command. */
  placeImage?: true;
  /** V-104: set for the "Copy as" entries, which copy the selection's export, no command. */
  copyAs?: CopyAsFormat;
  /** Runs it; null when nothing was sent. */
  run: (execute: (command: Command) => CommandResult) => CommandResult | null;
}>;

/**
 * A command of the host's own interface for the search (V-106 contract, V106-U1), such as the
 * studio's New file: test ID `command-host-<id>`.
 */
export type HostCommand = Readonly<{
  /** Unique among the host's commands. */
  id: string;
  label: string;
  group: string;
  /** Its shortcut as a person reads it. */
  shortcut?: string;
  /** Whether it would do nothing now; a disabled command is greyed and does not run. */
  disabled?: boolean;
  /**
   * V-162: other names it is found by, such as its English one; searched like the label, after
   * every match by the words shown, and never shown.
   */
  keywords?: readonly string[];
  run: () => void;
}>;

/** What the list depends on. */
export type CommandSearchInput = Pick<
  EditorSnapshot,
  | 'document'
  | 'activePage'
  | 'selection'
  | 'keymap'
  | 'history'
  | 'pathEdit'
  | 'imageCrop'
  | 'gradientEdit'
  | 'hasCopiedStyle'
  | 'snapping'
>;

/** V98-U1: the names of the shortcut list that are keys to hold or press, not commands to pick. */
export const NOT_SEARCHED: ReadonlySet<string> = new Set([
  'pan',
  'nudge',
  'opacityDigit',
  'releaseTab',
  'showCommands',
  // V145-K4 and V156-K3: listed with the component commands.
  'createComponent',
  'goToMainComponent',
]);

/** V98-U2: the actions that do nothing without a selected layer. */
export const NEEDS_SELECTION: ReadonlySet<string> = new Set([
  'zoomToSelection',
  'enterScope',
  'selectParent',
  'selectSibling',
  'copy',
  'cut',
  'duplicate',
  'delete',
  'copyStyle',
  'pasteStyle',
  'pasteReplace',
  'rename',
  'toggleVisible',
  'toggleLocked',
  'reorder',
  'align',
  'distribute',
  'tidy',
  'flip',
  'rotate90',
  'fitFrame',
  'goToMainComponent',
  'group',
  'ungroup',
  'frameSelection',
  'sectionSelection',
  'maskGroup',
  'addAutoLayout',
  'removeAutoLayout',
  'swapFillStroke',
  'boolean',
  'outlineStroke',
  'simplify',
  // In text edit mode the edited layer is the selection.
  'toggleTextStyle',
  'toggleTextList',
  'shiftTextListLevel',
  'stepTextSize',
]);

/** V174-P1: the actions whose command refuses a selection that holds a section. */
const REFUSES_SECTIONS: ReadonlySet<string> = new Set([
  'group',
  'frameSelection',
  'maskGroup',
  'boolean',
  'outlineStroke',
  'addAutoLayout',
  'removeAutoLayout',
]);
/** V175-L2: the actions whose command refuses a layer in a boolean. */
const REFUSES_SOURCES: ReadonlySet<string> = new Set([
  'frameSelection',
  'maskGroup',
  'addAutoLayout',
]);
const holdsSection = ({ document, selection }: CommandSearchInput): boolean =>
  selection.some((id) => document.nodes[id]?.type === 'section');

// V106-U2: the menu's "Select same ..." items come after the last searched name of Selection.
const LAST_SELECTION = NAMED_ACTIONS.filter(
  ({ title, action }) => title === 'shortcuts.selection' && !NOT_SEARCHED.has(action),
).at(-1);

const CLIPBOARD_KEYS: Readonly<Record<string, string>> = { copy: 'C', cut: 'X', paste: 'V' };

const NO_PATH_COMMANDS: PathCommands = { cut: false, join: false };

function disabled(
  input: CommandSearchInput,
  action: string,
  path: PathCommands,
  args: Args = {},
): boolean {
  if (NEEDS_SELECTION.has(action) && input.selection.length === 0) return true;
  if (REFUSES_SECTIONS.has(action) && holdsSection(input)) return true;
  if (REFUSES_SOURCES.has(action) && anyInBoolean(input.document, input.selection)) return true;
  switch (action) {
    // V175-L1, greyed as in the menus.
    case 'boolean': {
      const target = booleanTarget(input.document, input.selection);
      return target === null || (target.type === 'change' && target.op === args.op);
    }
    case 'undo':
      return input.history.undoDepth === 0;
    case 'redo':
      return input.history.redoDepth === 0;
    case 'togglePathClosed':
      return input.pathEdit === null;
    // V177-K4.
    case 'cutPath':
      return !path.cut;
    case 'joinPaths':
      return !path.join;
    case 'pasteStyle':
      return !input.hasCopiedStyle;
    case 'flatten':
      // V129-L4.
      return flattenAction(input.document, input.selection, input.keymap) === null;
    // V156-K3.
    case 'pasteReplace':
      return !layerCommandsEnabled(input).replace;
    case 'rotate90':
      return !layerCommandsEnabled(input).rotate;
    case 'fitFrame':
      return !layerCommandsEnabled(input).fit;
    case 'goToMainComponent':
      return !layerCommandsEnabled(input).goToMain;
    // V174-K3: the action leaves the sections of the selection out.
    case 'flip':
      return input.selection.every((id) => input.document.nodes[id]?.type === 'section');
    case 'sectionSelection':
      return !wrapsInSection(input.document, input.selection);
    default:
      return false;
  }
}

type Args = Readonly<Record<string, JsonValue>>;

/**
 * The chord of `action` with exactly `args`: a host's binding of the action with other args, such
 * as a duplicate with an offset, does something else than the entry.
 */
function exactShortcut(input: CommandSearchInput, action: string, args: Args = {}): string | null {
  const wanted = JSON.stringify(Object.entries(args).sort());
  const same = (value: JsonValue | undefined) =>
    value === undefined || value === null
      ? wanted === '[]'
      : typeof value === 'object' &&
        !Array.isArray(value) &&
        JSON.stringify(Object.entries(value).sort()) === wanted;
  return shortcutFor(
    input.keymap.filter((binding) => binding.action !== action || same(binding.args)),
    action,
    args,
  );
}

const slug = (action: string, args: Args = {}) =>
  [action, ...Object.values(args).map(String)].join('-');

/**
 * Every command of the search for the editor's state (V98-U1, U2), in the shortcut list's order:
 * its names, then snapping, the component commands, the host's commands (V106-U1) and the keymap's
 * bindings without a name. `placeImage` false leaves Place image without its chord, and
 * `copyAsPng` false Copy as PNG (V-104); "Copy as SVG" and "Copy as CSS" are listed after it. `starTool` false leaves
 * the Star tool out, for an editor without it (V-110). `path` is the `pathCommands` query's value
 * (V177-K4); without it the two path commands are greyed.
 */
export function commandEntries(
  input: CommandSearchInput,
  placeImage = true,
  copyAsPng = true,
  host: readonly HostCommand[] = [],
  starTool = true,
  messages: Messages = EN_MESSAGES,
  path: PathCommands = NO_PATH_COMMANDS,
): CommandEntry[] {
  const { keymap, selection, document } = input;
  const mac = macKeymap(keymap);
  const entries: CommandEntry[] = [];
  /** An entry's words, with the English ones to find it by where they are others (V162-L5). */
  const words = (label: string, title: MessageKey, english = label) => {
    const group = messages[title];
    const englishGroup = EN_MESSAGES[title];
    return {
      label,
      group,
      ...(english === label ? {} : { keywords: [english] }),
      ...(englishGroup === group ? {} : { englishGroup }),
    };
  };
  const named = (name: MessageKey, title: MessageKey, format = 'PNG') => {
    const [label, english] = [messages, EN_MESSAGES].map((table) =>
      formatMessage(table[name], { format }),
    );
    return words(label!, title, english);
  };
  const sames = selectSameActions(document, input.activePage, selection);
  for (const entry of NAMED_ACTIONS) {
    const { title, name, action, args } = entry;
    if (NOT_SEARCHED.has(action)) continue;
    if (!starTool && action === 'setTool' && args?.tool === 'star') continue;
    if (action === 'placeImage') {
      entries.push({
        id: action,
        ...named(name, title),
        shortcut: placeImage ? chordLabel(`${mac ? 'Meta' : 'Ctrl'}+Shift+KeyK`, mac) : null,
        disabled: false,
        placeImage: true,
        run: () => null,
      });
      continue;
    }
    if (action === 'copyAsPng') {
      const chord = copyAsPng ? chordLabel(`${mac ? 'Meta' : 'Ctrl'}+Shift+KeyC`, mac) : null;
      for (const [format, shortcut] of [
        ['png', chord],
        ['svg', null],
        ['css', null],
      ] as const) {
        entries.push({
          id: { png: action, svg: 'copyAsSvg', css: 'copyAsCss' }[format],
          ...named(name, title, format.toUpperCase()),
          shortcut,
          disabled: selection.length === 0,
          copyAs: format,
          run: () => null,
        });
      }
      continue;
    }
    const key = CLIPBOARD_KEYS[action];
    entries.push({
      id: slug(action, args),
      ...named(name, title),
      shortcut:
        key === undefined
          ? exactShortcut(input, action, args)
          : clipboardChord(keymap, action, key),
      disabled: disabled(input, action, path, args),
      run: (execute) =>
        execute({ type: 'runAction', action, ...(args === undefined ? {} : { args }) }),
    });
    if (action === 'toggleLayoutGrids') {
      entries.push({
        id: 'setSnapping',
        ...named('command.snapping', title),
        shortcut: null,
        disabled: false,
        run: (execute) => execute({ type: 'setSnapping', enabled: !input.snapping }),
      });
    }
    if (entry === LAST_SELECTION) {
      for (const property of SAME_PROPERTIES) {
        const ids = sames.find((same) => same.property === property)?.ids ?? null;
        entries.push({
          id: `select-same-${property}`,
          ...named(`menu.selectSame.${property}`, title),
          shortcut: null,
          disabled: ids === null,
          run: (execute) => (ids === null ? null : execute({ type: 'setSelection', ids })),
        });
      }
    }
  }
  const types = selection.map((id) => document.nodes[id]?.type ?? '');
  const sources = anyInBoolean(document, selection);
  for (const button of symbolActions(selection, types, EN_MESSAGES, sources)) {
    entries.push({
      id: button.testId,
      ...words(
        nameOf(messages, 'action', button.testId),
        'shortcuts.components',
        nameOf(EN_MESSAGES, 'action', button.testId),
      ),
      shortcut: actionShortcut(button.testId, keymap),
      disabled: button.disabled || holdsSection(input),
      run: (execute) => runAction(execute, button),
    });
  }
  entries.push({
    id: 'goToMainComponent',
    ...named('menu.goToMain', 'shortcuts.components'),
    shortcut: exactShortcut(input, 'goToMainComponent'),
    disabled: disabled(input, 'goToMainComponent', path),
    run: (execute) => execute({ type: 'runAction', action: 'goToMainComponent' }),
  });
  for (const command of host) {
    entries.push({
      id: `host-${command.id}`,
      label: command.label,
      group: command.group,
      shortcut: command.shortcut ?? null,
      disabled: command.disabled === true,
      ...(command.keywords === undefined ? {} : { keywords: command.keywords }),
      run: () => {
        command.run();
        return null;
      },
    });
  }
  for (const binding of keymap) {
    if (binding.action === null || isNamed(binding)) continue;
    const { action, args, chord } = binding;
    // Without a name it is an extension's tool, which `setTool` takes, or its command.
    const command: Command =
      action === 'setTool'
        ? { type: 'runAction', action, ...(args === undefined ? {} : { args }) }
        : { type: 'runCommand', id: action, ...(args === undefined ? {} : { args }) };
    entries.push({
      id: `other-${chord}`,
      ...words(ownName(binding), 'shortcuts.unnamed'),
      shortcut: chordLabel(chord, mac),
      disabled: false,
      run: (execute) => execute(command),
    });
  }
  return entries;
}

const wordsOf = (text: string) => text.toLowerCase().split(/\s+/u).filter(Boolean);

/** How well one name matches (V98-U3), lower first, or null. */
function nameClass(name: string, words: readonly string[]): number | null {
  const label = name.toLowerCase();
  if (label.startsWith(words.join(' '))) return 0;
  const labelWords = wordsOf(label);
  if (words.every((word) => labelWords.some((part) => part.startsWith(word)))) return 1;
  return words.every((word) => label.includes(word)) ? 2 : null;
}

/** The class of a match, lower first, or null: by the words shown, then by `keywords` (V162-L5). */
function matchClass(entry: CommandEntry, words: readonly string[]): number | null {
  const shown = nameClass(entry.label, words);
  if (shown !== null) return shown;
  /** Whether every word is in one of `names`, not all in the same. */
  const spread = (names: readonly string[]) =>
    words.every((word) => names.some((name) => name.toLowerCase().includes(word)));
  if (spread([entry.label, entry.group])) return 3;
  const { keywords = [], englishGroup } = entry;
  const classes = keywords.map((name) => nameClass(name, words)).filter((rank) => rank !== null);
  if (classes.length > 0) return 4 + Math.min(...classes);
  const others = englishGroup === undefined ? keywords : [...keywords, englishGroup];
  return others.length > 0 && spread([entry.label, entry.group, ...others]) ? 7 : null;
}

/** The entries that match `query`, best first (V98-U3); all of them for an empty query. */
export function searchCommands(
  entries: readonly CommandEntry[],
  query: string,
): readonly CommandEntry[] {
  const words = wordsOf(query);
  if (words.length === 0) return entries;
  return entries
    .map((entry, index) => ({ entry, index, rank: matchClass(entry, words) }))
    .filter((match): match is typeof match & { rank: number } => match.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ entry }) => entry);
}

/** The enabled entry `step` rows from `active` (-1 for none), wrapping; -1 when none is enabled. */
export function nextCommandIndex(
  entries: readonly CommandEntry[],
  active: number,
  step: 1 | -1,
): number {
  const count = entries.length;
  const from = active < 0 && step < 0 ? count : active;
  for (let i = 1; i <= count; i += 1) {
    const index = (((from + step * i) % count) + count) % count;
    if (!entries[index]!.disabled) return index;
  }
  return -1;
}
