import type { JsonValue, KeyBinding } from '@vector-studio/react';
import {
  ACTION_NAMES,
  TOOL_NAMES,
  argsMatch,
  chordLabel,
  macKeymap,
} from './editor-toolbar-model.js';

// V-94 contract, V94-U1 and U2: the shortcut list as a pure model over the live keymap.

/** One row: a name and the chords that do it, as a person reads them. */
export type ShortcutRow = Readonly<{ label: string; chords: readonly string[] }>;
export type ShortcutGroup = Readonly<{ title: string; rows: readonly ShortcutRow[] }>;

type Args = Readonly<Record<string, JsonValue>>;
/** A name for the bindings of `action` whose args hold `args`; the first entry that fits wins. */
type Entry = readonly [label: string, action: string, args?: Args];

const fits = (binding: KeyBinding, [, action, args = {}]: Entry) =>
  binding.action === action && argsMatch(binding.args, args);

const nudges = (label: string, by: number): Entry[] => [
  [label, 'nudge', { dx: -by, dy: 0 }],
  [label, 'nudge', { dx: by, dy: 0 }],
  [label, 'nudge', { dx: 0, dy: -by }],
  [label, 'nudge', { dx: 0, dy: by }],
];

/**
 * Rows with one label merge. `pan`, `placeImage` and `copyAsPng` stand for keys outside the
 * keymap (U2, V104-K2).
 */
const GROUPS: readonly (readonly [title: string, entries: readonly Entry[]])[] = [
  ['Tools', Object.entries(TOOL_NAMES).map(([tool, name]): Entry => [name, 'setTool', { tool }])],
  [
    'View',
    [
      ['Hold and drag to move the view', 'pan'],
      [ACTION_NAMES['zoom-in']!, 'zoomIn'],
      [ACTION_NAMES['zoom-out']!, 'zoomOut'],
      [ACTION_NAMES['zoom-fit']!, 'zoomToFit'],
      [ACTION_NAMES['zoom-selection']!, 'zoomToSelection'],
      [ACTION_NAMES['zoom-actual']!, 'zoomTo100'],
      ['Show or hide rulers', 'toggleRulers'],
      ['Show or hide layout grids', 'toggleLayoutGrids'],
      ['Show or hide outlines', 'toggleOutlineView'],
      ['Show or hide the pixel grid', 'togglePixelGrid'],
      ['Keyboard shortcuts', 'showShortcuts'],
      ['Search commands', 'showCommands'],
    ],
  ],
  [
    'Selection',
    [
      ['Select all', 'selectAll'],
      ['Edit or enter the layer', 'enterScope'],
      ['Leave, then clear the selection', 'exitScope'],
      ['Select the parent', 'selectParent'],
      ['Next layer beside it', 'selectSibling', { direction: 'next' }],
      ['Previous layer beside it', 'selectSibling', { direction: 'previous' }],
      ['Let Tab leave the canvas', 'releaseTab'],
    ],
  ],
  [
    'Edit',
    [
      [ACTION_NAMES.undo!, 'undo'],
      [ACTION_NAMES.redo!, 'redo'],
      ['Copy', 'copy'],
      ['Cut', 'cut'],
      ['Paste', 'paste'],
      ['Paste to replace', 'pasteReplace'],
      ['Duplicate', 'duplicate'],
      [ACTION_NAMES.delete!, 'delete'],
      ['Copy as PNG', 'copyAsPng'],
      ['Copy style', 'copyStyle'],
      ['Paste style', 'pasteStyle'],
      ['Rename', 'rename'],
      ['Show or hide', 'toggleVisible'],
      ['Lock or unlock', 'toggleLocked'],
      ['Place image', 'placeImage'],
      ['Find and replace text', 'showFind'],
    ],
  ],
  [
    'Arrange',
    [
      ...nudges('Move by 1', 1),
      ...nudges('Move by 10', 10),
      ['Move by another distance', 'nudge'],
      ['Bring to front', 'reorder', { op: 'front' }],
      ['Bring forward', 'reorder', { op: 'forward' }],
      ['Send backward', 'reorder', { op: 'backward' }],
      ['Send to back', 'reorder', { op: 'back' }],
      ['Align left', 'align', { edge: 'left' }],
      ['Align horizontal centres', 'align', { edge: 'hcenter' }],
      ['Align right', 'align', { edge: 'right' }],
      ['Align top', 'align', { edge: 'top' }],
      ['Align vertical centres', 'align', { edge: 'vcenter' }],
      ['Align bottom', 'align', { edge: 'bottom' }],
      ['Distribute horizontal spacing', 'distribute', { axis: 'horizontal' }],
      ['Distribute vertical spacing', 'distribute', { axis: 'vertical' }],
      ['Tidy up', 'tidy'],
      ['Flip horizontal', 'flip', { axis: 'horizontal' }],
      ['Flip vertical', 'flip', { axis: 'vertical' }],
      ['Rotate 90° right', 'rotate90', { direction: 'right' }],
      ['Rotate 90° left', 'rotate90', { direction: 'left' }],
      ['Resize to fit', 'fitFrame'],
    ],
  ],
  [
    'Groups and layout',
    [
      [ACTION_NAMES.group!, 'group'],
      [ACTION_NAMES.ungroup!, 'ungroup'],
      ['Frame selection', 'frameSelection'],
      [ACTION_NAMES.mask!, 'maskGroup'],
      ['Add auto layout', 'addAutoLayout'],
      ['Remove auto layout', 'removeAutoLayout'],
      [ACTION_NAMES['create-symbol']!, 'createComponent'],
      ['Go to main component', 'goToMainComponent'],
    ],
  ],
  [
    'Shape',
    [
      ['Opacity in tens, 0 for 100%', 'opacityDigit'],
      ['Swap fill and stroke', 'swapFillStroke'],
      ['Union', 'boolean', { op: 'union' }],
      ['Subtract', 'boolean', { op: 'subtract' }],
      ['Intersect', 'boolean', { op: 'intersect' }],
      ['Exclude', 'boolean', { op: 'exclude' }],
      ['Flatten', 'flatten'],
      ['Outline stroke', 'outlineStroke'],
      ['Simplify path', 'simplify'],
      [ACTION_NAMES['toggle-closed']!, 'togglePathClosed'],
    ],
  ],
  [
    'Text',
    [
      ['Bold', 'toggleTextStyle', { key: 'bold' }],
      ['Italic', 'toggleTextStyle', { key: 'italic' }],
      ['Underline', 'toggleTextStyle', { key: 'underline' }],
      ['Strikethrough', 'toggleTextStyle', { key: 'strikethrough' }],
      ['Increase text size', 'stepTextSize', { by: 1 }],
      ['Decrease text size', 'stepTextSize', { by: -1 }],
      ['Bullet list', 'toggleTextList', { list: 'bullet' }],
      ['Numbered list', 'toggleTextList', { list: 'number' }],
      ['Increase list level', 'shiftTextListLevel', { by: 1 }],
      ['Decrease list level', 'shiftTextListLevel', { by: -1 }],
    ],
  ],
];

/** One name of the list with its group; `pan`, `placeImage` and `copyAsPng` are keys outside the keymap. */
export type NamedAction = Readonly<{ group: string; label: string; action: string; args?: Args }>;

/** V98-U1: every name of the list, in its order. */
export const NAMED_ACTIONS: readonly NamedAction[] = GROUPS.flatMap(([group, entries]) =>
  entries.map(([label, action, args]) => ({
    group,
    label,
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
): readonly ShortcutGroup[] {
  const mac = macKeymap(keymap);
  const left = new Set(workingBindings(keymap, placeImage, copyAsPng));
  const allDigits = keymap.filter(plainDigit).length === 10;
  const take = (rows: Map<string, Set<string>>, label: string, binding: KeyBinding) => {
    left.delete(binding);
    const chords = rows.get(label) ?? new Set();
    rows.set(label, chords);
    chords.add(allDigits && plainDigit(binding) ? '0 to 9' : chordLabel(binding.chord, mac));
  };
  const listed = (rows: ReadonlyMap<string, ReadonlySet<string>>): ShortcutRow[] =>
    [...rows].map(([label, chords]) => ({ label, chords: [...chords] }));
  const rowsOf = (entries: readonly Entry[]): ShortcutRow[] => {
    const rows = new Map<string, Set<string>>();
    for (const entry of entries) {
      for (const binding of left) if (fits(binding, entry)) take(rows, entry[0], binding);
    }
    return listed(rows);
  };
  const groups = GROUPS.map(([title, entries]) => ({ title, rows: rowsOf(entries) }));
  const other = new Map<string, Set<string>>();
  for (const binding of left) take(other, ownName(binding), binding);
  return [...groups, { title: 'Other', rows: listed(other) }].filter(({ rows }) => rows.length > 0);
}
