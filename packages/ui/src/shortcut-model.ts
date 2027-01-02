import type { JsonValue, KeyBinding } from '@vector-studio/react';
import { NAMED_TOOLS, argsMatch, chordLabel, macKeymap } from './editor-toolbar-model.js';
import { EN_MESSAGES, formatMessage, type MessageKey, type Messages } from './messages.js';

// V-94 contract, V94-U1 and U2: the shortcut list as a pure model over the live keymap.

/** One row: a name and the chords that do it, as a person reads them. */
export type ShortcutRow = Readonly<{ label: string; chords: readonly string[] }>;
export type ShortcutGroup = Readonly<{ title: string; rows: readonly ShortcutRow[] }>;

type Args = Readonly<Record<string, JsonValue>>;
/** A name for the bindings of `action` whose args hold `args`; the first entry that fits wins. */
type Entry = readonly [name: MessageKey, action: string, args?: Args];

const fits = (binding: KeyBinding, [, action, args = {}]: Entry) =>
  binding.action === action && argsMatch(binding.args, args);

const nudges = (name: MessageKey, by: number): Entry[] => [
  [name, 'nudge', { dx: -by, dy: 0 }],
  [name, 'nudge', { dx: by, dy: 0 }],
  [name, 'nudge', { dx: 0, dy: -by }],
  [name, 'nudge', { dx: 0, dy: by }],
];

/**
 * Rows with one name merge; a name that is also a menu item's or a button's has the key of that.
 * `pan`, `placeImage` and `copyAsPng` stand for keys outside the keymap (U2, V104-K2).
 */
const GROUPS: readonly (readonly [title: MessageKey, entries: readonly Entry[]])[] = [
  ['shortcuts.tools', NAMED_TOOLS.map((tool): Entry => [`tool.${tool}`, 'setTool', { tool }])],
  [
    'shortcuts.view',
    [
      ['shortcut.pan', 'pan'],
      ['action.zoom-in', 'zoomIn'],
      ['action.zoom-out', 'zoomOut'],
      ['action.zoom-fit', 'zoomToFit'],
      ['action.zoom-selection', 'zoomToSelection'],
      ['action.zoom-actual', 'zoomTo100'],
      ['shortcut.rulers', 'toggleRulers'],
      ['shortcut.layoutGrids', 'toggleLayoutGrids'],
      ['shortcut.outlines', 'toggleOutlineView'],
      ['shortcut.pixelGrid', 'togglePixelGrid'],
      ['shortcut.shortcuts', 'showShortcuts'],
      ['shortcut.commands', 'showCommands'],
    ],
  ],
  [
    'shortcuts.selection',
    [
      ['menu.selectAll', 'selectAll'],
      ['shortcut.enter', 'enterScope'],
      ['shortcut.leave', 'exitScope'],
      ['shortcut.selectParent', 'selectParent'],
      ['shortcut.nextSibling', 'selectSibling', { direction: 'next' }],
      ['shortcut.previousSibling', 'selectSibling', { direction: 'previous' }],
      ['shortcut.releaseTab', 'releaseTab'],
    ],
  ],
  [
    'shortcuts.edit',
    [
      ['action.undo', 'undo'],
      ['action.redo', 'redo'],
      ['menu.copy', 'copy'],
      ['menu.cut', 'cut'],
      ['shortcut.paste', 'paste'],
      ['menu.pasteReplace', 'pasteReplace'],
      ['menu.duplicate', 'duplicate'],
      ['action.delete', 'delete'],
      ['menu.copyAs', 'copyAsPng'],
      ['menu.copyStyle', 'copyStyle'],
      ['menu.pasteStyle', 'pasteStyle'],
      ['menu.rename', 'rename'],
      ['shortcut.toggleVisible', 'toggleVisible'],
      ['shortcut.toggleLocked', 'toggleLocked'],
      ['toolbar.placeImage', 'placeImage'],
      ['shortcut.find', 'showFind'],
    ],
  ],
  [
    'shortcuts.arrange',
    [
      ...nudges('shortcut.moveBy1', 1),
      ...nudges('shortcut.moveBy10', 10),
      ['shortcut.moveByOther', 'nudge'],
      ['menu.front', 'reorder', { op: 'front' }],
      ['menu.forward', 'reorder', { op: 'forward' }],
      ['menu.backward', 'reorder', { op: 'backward' }],
      ['menu.back', 'reorder', { op: 'back' }],
      ['align.left', 'align', { edge: 'left' }],
      ['align.hcenter', 'align', { edge: 'hcenter' }],
      ['align.right', 'align', { edge: 'right' }],
      ['align.top', 'align', { edge: 'top' }],
      ['align.vcenter', 'align', { edge: 'vcenter' }],
      ['align.bottom', 'align', { edge: 'bottom' }],
      ['align.distributeHorizontal', 'distribute', { axis: 'horizontal' }],
      ['align.distributeVertical', 'distribute', { axis: 'vertical' }],
      ['align.tidy', 'tidy'],
      ['menu.flipHorizontal', 'flip', { axis: 'horizontal' }],
      ['menu.flipVertical', 'flip', { axis: 'vertical' }],
      ['menu.rotateRight', 'rotate90', { direction: 'right' }],
      ['menu.rotateLeft', 'rotate90', { direction: 'left' }],
      ['menu.fitFrame', 'fitFrame'],
    ],
  ],
  [
    'shortcuts.groupsAndLayout',
    [
      ['action.group', 'group'],
      ['action.ungroup', 'ungroup'],
      ['menu.frameSelection', 'frameSelection'],
      ['menu.sectionSelection', 'sectionSelection'],
      ['action.mask', 'maskGroup'],
      ['menu.addAutoLayout', 'addAutoLayout'],
      ['menu.removeAutoLayout', 'removeAutoLayout'],
      ['action.create-symbol', 'createComponent'],
      ['menu.goToMain', 'goToMainComponent'],
    ],
  ],
  [
    'shortcuts.shape',
    [
      ['shortcut.opacity', 'opacityDigit'],
      ['shortcut.swapFillStroke', 'swapFillStroke'],
      ['menu.union', 'boolean', { op: 'union' }],
      ['menu.subtract', 'boolean', { op: 'subtract' }],
      ['menu.intersect', 'boolean', { op: 'intersect' }],
      ['menu.exclude', 'boolean', { op: 'exclude' }],
      ['menu.flatten', 'flatten'],
      ['menu.outlineStroke', 'outlineStroke'],
      ['menu.simplify', 'simplify'],
      ['action.toggle-closed', 'togglePathClosed'],
      ['menu.joinPaths', 'joinPaths'],
      ['menu.cutPath', 'cutPath'],
    ],
  ],
  [
    'shortcuts.text',
    [
      ['text.bold', 'toggleTextStyle', { key: 'bold' }],
      ['text.italic', 'toggleTextStyle', { key: 'italic' }],
      ['text.underline', 'toggleTextStyle', { key: 'underline' }],
      ['text.strikethrough', 'toggleTextStyle', { key: 'strikethrough' }],
      ['shortcut.textLarger', 'stepTextSize', { by: 1 }],
      ['shortcut.textSmaller', 'stepTextSize', { by: -1 }],
      ['text.bulletList', 'toggleTextList', { list: 'bullet' }],
      ['text.numberedList', 'toggleTextList', { list: 'number' }],
      ['shortcut.listDeeper', 'shiftTextListLevel', { by: 1 }],
      ['shortcut.listShallower', 'shiftTextListLevel', { by: -1 }],
    ],
  ],
];

/** The words of a name: "Copy as PNG" is the one with a place. */
const nameIn = (messages: Messages, name: MessageKey) =>
  formatMessage(messages[name], { format: 'PNG' });

/**
 * One name of the list with its group, as keys of the catalogue and in English; `pan`, `placeImage`
 * and `copyAsPng` are keys outside the keymap.
 */
export type NamedAction = Readonly<{
  title: MessageKey;
  name: MessageKey;
  group: string;
  label: string;
  action: string;
  args?: Args;
}>;

/** V98-U1: every name of the list, in its order. */
export const NAMED_ACTIONS: readonly NamedAction[] = GROUPS.flatMap(([title, entries]) =>
  entries.map(([name, action, args]) => ({
    title,
    name,
    group: EN_MESSAGES[title],
    label: nameIn(EN_MESSAGES, name),
    action,
    ...(args === undefined ? {} : { args }),
  })),
);

/** Whether the list has a name for `binding`; one without stands under "Other". */
export function isNamed(binding: KeyBinding): boolean {
  return GROUPS.some(([, entries]) => entries.some((entry) => fits(binding, entry)));
}

/**
 * The bindings that work on the canvas, with the keys that need none (V94-U2): the clipboard's,
 * unless the keymap uses the action or the chord, and Space, Place image and Copy as PNG
 * (V104-K2), which come before it.
 */
function workingBindings(
  keymap: readonly KeyBinding[],
  placeImage: boolean,
  copyAsPng: boolean,
): KeyBinding[] {
  const mod = macKeymap(keymap) ? 'Meta' : 'Ctrl';
  const clipboard = [
    ['copy', 'C'],
    ['cut', 'X'],
    ['paste', 'V'],
  ] as const;
  // The canvas takes these before the keymap; Place image and Copy as PNG with Ctrl and Meta on
  // every platform.
  const before = [
    'Space',
    ...(placeImage ? ['Ctrl+Shift+KeyK', 'Meta+Shift+KeyK'] : []),
    ...(copyAsPng ? ['Ctrl+Shift+KeyC', 'Meta+Shift+KeyC'] : []),
  ];
  return [
    ...keymap.filter(({ chord }) => !before.includes(chord)),
    { chord: 'Space', action: 'pan' },
    ...clipboard
      .map(([action, key]) => ({ chord: `${mod}+Key${key}`, action }))
      .filter(
        ({ chord, action }) =>
          !keymap.some((binding) => binding.action === action || binding.chord === chord),
      ),
    ...(placeImage ? [{ chord: `${mod}+Shift+KeyK`, action: 'placeImage' }] : []),
    ...(copyAsPng ? [{ chord: `${mod}+Shift+KeyC`, action: 'copyAsPng' }] : []),
    // V112-U2: text edit mode takes these without a binding.
    { chord: 'Tab', action: 'shiftTextListLevel', args: { by: 1 } },
    { chord: 'Shift+Tab', action: 'shiftTextListLevel', args: { by: -1 } },
  ];
}

const plainDigit = ({ chord, action, args }: KeyBinding) =>
  action === 'opacityDigit' && chord === `Digit${(args as { digit: number }).digit}`;

/** The name of a binding that no entry names: an extension's tool or command. */
export function ownName({ action, args }: KeyBinding): string {
  return action === 'setTool' ? (args as { tool: string }).tool : (action ?? '');
}

/**
 * Every shortcut of `keymap` (the `keymap` query's form) and the fixed ones, in groups; a group
 * without a shortcut is left out, and what has no name here stands under "Other".
 */
export function shortcutGroups(
  keymap: readonly KeyBinding[],
  placeImage = true,
  copyAsPng = true,
  messages: Messages = EN_MESSAGES,
): readonly ShortcutGroup[] {
  const mac = macKeymap(keymap);
  const left = new Set(workingBindings(keymap, placeImage, copyAsPng));
  const allDigits = keymap.filter(plainDigit).length === 10;
  // By key, so that two names that a language or a host writes alike stay two rows.
  type Rows = Map<string, { label: string; chords: Set<string> }>;
  const take = (rows: Rows, key: string, label: string, binding: KeyBinding) => {
    left.delete(binding);
    const row = rows.get(key) ?? { label, chords: new Set() };
    rows.set(key, row);
    row.chords.add(
      allDigits && plainDigit(binding)
        ? messages['shortcut.digits']
        : chordLabel(binding.chord, mac),
    );
  };
  const listed = (rows: Rows): ShortcutRow[] =>
    [...rows.values()].map(({ label, chords }) => ({ label, chords: [...chords] }));
  const rowsOf = (entries: readonly Entry[]): ShortcutRow[] => {
    const rows: Rows = new Map();
    for (const entry of entries) {
      for (const binding of left) {
        if (fits(binding, entry)) take(rows, entry[0], nameIn(messages, entry[0]), binding);
      }
    }
    return listed(rows);
  };
  const groups = GROUPS.map(([title, entries]) => ({
    title: messages[title],
    rows: rowsOf(entries),
  }));
  const other: Rows = new Map();
  for (const binding of left) take(other, ownName(binding), ownName(binding), binding);
  return [...groups, { title: messages['shortcuts.unnamed'], rows: listed(other) }].filter(
    ({ rows }) => rows.length > 0,
  );
}
