import type {
  Command,
  CommandResult,
  CopyAsFormat,
  EditorSnapshot,
  KeyBinding,
  PagePoint,
  PathCommands,
  SelectionHandles,
} from '@vector-studio/react';
import { anyInBoolean, booleanActions, flattenAction } from './boolean-model.js';
import { actionShortcut, chordLabel, macKeymap, shortcutFor } from './editor-toolbar-model.js';
import { flipActions } from './flip-model.js';
import {
  isFrameNode,
  layerCommandsEnabled,
  lockedInTree,
  wrapsInSection,
} from './layer-command-model.js';
import { EN_MESSAGES, formatMessage, type MessageKey, type Messages } from './messages.js';
import { pathActions } from './path-model.js';
import { selectSameActions } from './select-same-model.js';
import { combineAction } from './variant-model.js';
import { autoLayoutMenuAction, runAddAutoLayout } from './layout-model.js';
import { runAction, symbolActions, type ActionButton } from './toolbar-model.js';

// V-25 slice 10 (editor UI usability): the pure parts of `CanvasContextMenu`, the canvas's right
// click menu (Figma). Every item runs a public command the toolbar, the layer tree or a keymap
// action already runs; the menu adds no editor behaviour.

/** What a clipboard item does besides its command: the system clipboard (best effort). */
export type ContextMenuClipboard = 'copy' | 'cut' | 'paste';

/** One menu item: test ID `context-<id>`, disabled when it would do nothing. */
export type ContextMenuItem = Readonly<{
  testId: string;
  label: string;
  /** The item's shortcut as a person reads it, or null. */
  shortcut: string | null;
  disabled: boolean;
  /** Set for copy, cut and paste: the component also reads or writes the system clipboard. */
  clipboard?: ContextMenuClipboard;
  /** V104-M1: the component copies the selection's export in this format; no command runs. */
  copyAs?: CopyAsFormat;
  /** Runs the item; null for a disabled item (nothing is sent) and for a submenu's item. */
  run: ((execute: (command: Command) => CommandResult) => CommandResult | null) | null;
  /**
   * V156-M1: set for "Paste to replace" to the layers it replaces: the component reads the system
   * clipboard's text for it first.
   */
  replaces?: readonly string[];
  /**
   * V117-S1: set for an item that opens a submenu of these items instead of running anything.
   * It is disabled when every one of them is.
   */
  children?: readonly ContextMenuItem[];
}>;

/** The menu: groups of items, shown with a separator between groups. */
export type ContextMenuModel = readonly (readonly ContextMenuItem[])[];

/** The editor state the menu depends on. */
export type ContextMenuInput = Readonly<{
  snapshot: EditorSnapshot;
  /** The page point the menu was opened at: where "Paste here" puts the paste. */
  point: PagePoint;
  /**
   * The `pathCommands` query's value (V177-K4); without it "Cut path at points", "Join" and "Join
   * paths" are disabled.
   */
  pathCommands?: PathCommands;
}>;

/**
 * The chord of the clipboard keymap action `action` when a layer binds it (the built-in
 * `copy`, `cut` and `paste` actions are unbound by default), else the browser's own chord for
 * `key`, which the canvas handles as a DOM clipboard event: ⌘ on a Mac keymap, Ctrl otherwise.
 */
export function clipboardChord(keymap: readonly KeyBinding[], action: string, key: string): string {
  return (
    shortcutFor(keymap, action) ??
    chordLabel(`${macKeymap(keymap) ? 'Meta' : 'Ctrl'}+Key${key}`, macKeymap(keymap))
  );
}

function item(
  testId: string,
  label: string,
  shortcut: string | null,
  run: ContextMenuItem['run'],
  clipboard?: ContextMenuClipboard,
): ContextMenuItem {
  return {
    testId: `context-${testId}`,
    label,
    shortcut,
    disabled: run === null,
    ...(clipboard === undefined ? {} : { clipboard }),
    run,
  };
}

/**
 * V104-M1: a "Copy as" item. Its `run` sends nothing; `runItem` copies the selection's export.
 * Never disabled with a selection: whether the selection draws is known only by exporting it.
 */
function copyAsItem(
  format: CopyAsFormat,
  shortcut: string | null,
  messages: Messages,
): ContextMenuItem {
  const label = formatMessage(messages['menu.copyAs'], { format: format.toUpperCase() });
  return { ...item(`copy-as-${format}`, label, shortcut, () => null), copyAs: format };
}

/** An item that runs one command, or none (disabled) when `command` is null. */
function single(command: Command | null): ContextMenuItem['run'] {
  return command === null ? null : (execute) => execute(command);
}

/** An item that runs a toolbar button (its command, then its selection follow-up). */
function fromButton(button: ActionButton): ContextMenuItem['run'] {
  return button.command === null ? null : (execute) => runAction(execute, button);
}

/** A command, then on success the selection of the IDs it returned (as the toolbar does). */
function thenSelect(command: Command): NonNullable<ContextMenuItem['run']> {
  return (execute) => {
    const result = execute(command);
    if (result.ok) execute({ type: 'setSelection', ids: result.ids });
    return result;
  };
}

/**
 * The delete item. In path edit mode it removes the selected anchors, as the Delete key does
 * there (removing every anchor deletes the path, M3-Q4), and is disabled with none selected;
 * otherwise it deletes the selected nodes.
 */
function deleteItem(
  snapshot: EditorSnapshot,
  shortcut: string | null,
  messages: Messages,
): ContextMenuItem {
  const edit = snapshot.pathEdit;
  if (edit === null) {
    return item(
      'delete',
      messages['action.delete'],
      shortcut,
      single({ type: 'deleteNodes', ids: snapshot.selection }),
    );
  }
  return item(
    'delete',
    messages['menu.deletePoints'],
    shortcut,
    edit.anchors.length === 0
      ? null
      : (execute) => {
          const result = execute({ type: 'removePathAnchors', id: edit.id, anchors: edit.anchors });
          if (result.ok || result.code !== 'editor.empty-path') return result;
          return execute({ type: 'deleteNodes', ids: [edit.id] });
        },
  );
}

/**
 * V177-U1: the cut at the selected points and the join of two selected ends, in path edit mode
 * only. Both run their keymap action.
 */
function pathEditItems(
  { keymap, pathEdit }: EditorSnapshot,
  commands: PathCommands | undefined,
  messages: Messages,
): ContextMenuItem[] {
  if (pathEdit === null) return [];
  const entry = (id: string, label: string, action: string, enabled: boolean | undefined) =>
    item(
      id,
      label,
      shortcutFor(keymap, action),
      single(enabled === true ? { type: 'runAction', action } : null),
    );
  return [
    entry('cut-path', messages['menu.cutPath'], 'cutPath', commands?.cut),
    entry('join-points', messages['menu.joinPoints'], 'joinPaths', commands?.join),
  ];
}

/** The paste item: the in-memory clipboard pasted with its bounds centred on `point`. */
function pasteItem(
  keymap: readonly KeyBinding[],
  point: PagePoint,
  messages: Messages,
): ContextMenuItem {
  return item(
    'paste',
    messages['menu.pasteHere'],
    clipboardChord(keymap, 'paste', 'V'),
    (execute) => execute({ type: 'paste', at: point, pointer: point }),
    'paste',
  );
}

/**
 * The menu for the editor state (V-25 slice 10). With a selection: clipboard and edit items
 * (copy, cut, paste here, duplicate, delete), copy as PNG and as SVG (V-104), copy and paste
 * style (V-54), paste to replace (V-156), select same fill, stroke, effects, font, text
 * properties or component (V-102, for one selected layer), arrange (bring to
 * front, forward, send backward, to back), flip horizontal and vertical (V-53), quarter turns and resize to fit (V-156), outline
 * stroke and simplify path (V-75, only for a stroke or a path), join paths (V-177, only for two
 * paths), grouping (group,
 * frame, section for layers on the page or in a section (V174-P1), ungroup for one selected group,
 * mask group, boolean or section, mask for two or more), booleans (union, subtract, intersect, exclude, only when the selection qualifies or is
 * one boolean, E41, V-129) and flatten (only with a selected boolean), show or hide (hide when any
 * selected node is visible) and lock or unlock (lock when any
 * selected node is unlocked, V31-U2), symbols (the toolbar's symbol,
 * instance and detach rules, V-37's "Combine as variants" and V-156's "Go to main component") and zoom to selection.
 * With a section, or a layer in a boolean (V175-L2), selected the items whose command refuses one
 * are disabled. Without a selection (empty canvas): paste here,
 * select all (the scope's visible unlocked children, else the page's), zoom to fit and zoom to 100%.
 * In path edit mode "Delete points" stands for delete, followed by "Cut path at points" and "Join"
 * (V-177).
 */
export function contextMenuItems(
  { snapshot, point, pathCommands }: ContextMenuInput,
  messages: Messages = EN_MESSAGES,
): ContextMenuModel {
  const { selection, keymap, document } = snapshot;
  const shortcut = (action: string, args = {}) => shortcutFor(keymap, action, args);
  if (selection.length === 0) {
    const parent =
      snapshot.scope === null
        ? document.pages.find((page) => page.id === snapshot.activePage)?.children
        : (document.nodes[snapshot.scope] as { children?: readonly string[] } | undefined)
            ?.children;
    // V31-E3: as the `selectAll` action, hidden and locked nodes are left out.
    const all = (parent ?? []).filter((id) => {
      const node = document.nodes[id];
      return node !== undefined && node.visible && node.locked !== true;
    });
    return [
      [pasteItem(keymap, point, messages)],
      [
        item(
          'select-all',
          messages['menu.selectAll'],
          shortcut('selectAll'),
          all.length === 0 ? null : single({ type: 'setSelection', ids: all }),
        ),
      ],
      [
        item(
          'zoom-fit',
          messages['action.zoom-fit'],
          shortcut('zoomToFit'),
          single({ type: 'zoomTo', target: 'fit' }),
        ),
        item(
          'zoom-actual',
          messages['action.zoom-actual'],
          shortcut('zoomTo100'),
          single({ type: 'zoomTo', target: 'actual' }),
        ),
      ],
    ];
  }
  const ids = selection;
  const nodes = ids.map((id) => document.nodes[id]);
  const first = nodes[0];
  const types = nodes.map((node) => node?.type ?? '');
  const reorder = (op: 'front' | 'forward' | 'backward' | 'back') =>
    item(
      op,
      messages[`menu.${op}`],
      shortcut('reorder', { op }),
      single({ type: 'reorderNodes', ids, op }),
    );
  const able = layerCommandsEnabled(snapshot);
  // V174-P1: what the commands refuse for a section, alone or beside other layers (C4, E7, K3).
  const section = types.includes('section');
  const unlessSection = (run: ContextMenuItem['run']) => (section ? null : run);
  // V175-L2: what they refuse for a layer in a boolean.
  const sources = anyInBoolean(document, ids);
  const unlessSource = (run: ContextMenuItem['run']) => (sources ? null : unlessSection(run));
  const unlocked = ids.filter((id) => !lockedInTree(document, id));
  /** An item that runs a keymap action, disabled where that does nothing. */
  const actionItem = (
    id: string,
    label: string,
    action: string,
    enabled: boolean,
    args?: Readonly<Record<string, string>>,
  ) =>
    item(
      id,
      label,
      shortcut(action, args),
      enabled
        ? single({ type: 'runAction', action, ...(args === undefined ? {} : { args }) })
        : null,
    );
  const rotate = (direction: 'right' | 'left') =>
    actionItem(
      `rotate-${direction}`,
      messages[direction === 'right' ? 'menu.rotateRight' : 'menu.rotateLeft'],
      'rotate90',
      able.rotate && !section,
      { direction },
    );
  const group =
    first !== undefined &&
    (first.type === 'group' ||
      first.type === 'maskGroup' ||
      first.type === 'boolean' ||
      first.type === 'section');
  const anyVisible = nodes.some((node) => node?.visible !== false);
  const anyUnlocked = nodes.some((node) => node?.locked !== true);
  const symbols = new Map(
    symbolActions(ids, types, messages, sources).map((button) => [button.testId, button]),
  );
  const booleans = booleanActions(document, ids, keymap, messages);
  const flatten = flattenAction(document, ids, keymap);
  const combine = combineAction(document, ids, messages);
  const { outline, simplify } = pathActions(document, ids, keymap, snapshot.viewport.zoom);
  const twoPaths = types.length === 2 && types.every((type) => type === 'path');
  const layoutAction = autoLayoutMenuAction(nodes, messages);
  const sames = selectSameActions(document, snapshot.activePage, ids, messages);
  const symbolItem = (id: 'create-symbol' | 'create-instance' | 'detach') =>
    item(
      id,
      messages[`action.${id}`],
      actionShortcut(id, keymap),
      unlessSection(fromButton(symbols.get(id)!)),
    );
  return [
    [
      item(
        'copy',
        messages['menu.copy'],
        clipboardChord(keymap, 'copy', 'C'),
        single({ type: 'copy', ids }),
        'copy',
      ),
      item(
        'cut',
        messages['menu.cut'],
        clipboardChord(keymap, 'cut', 'X'),
        single({ type: 'cut', ids }),
        'cut',
      ),
      pasteItem(keymap, point, messages),
      item(
        'duplicate',
        messages['menu.duplicate'],
        shortcut('duplicate'),
        // V145-D3: as its key, it repeats the move of the last copy and selects the copies.
        single({ type: 'runAction', action: 'duplicate' }),
      ),
      deleteItem(snapshot, shortcut('delete'), messages),
      ...pathEditItems(snapshot, pathCommands, messages),
    ],
    // V-104 contract, V104-M1: the chord is the canvas's own key (V104-K1), not a keymap action.
    [
      copyAsItem(
        'png',
        chordLabel(`${macKeymap(keymap) ? 'Meta' : 'Ctrl'}+Shift+KeyC`, macKeymap(keymap)),
        messages,
      ),
      copyAsItem('svg', null, messages),
      copyAsItem('css', null, messages),
    ],
    // V-54 contract, V54-U1: without IDs, so both act as their keys do.
    [
      item(
        'copy-style',
        messages['menu.copyStyle'],
        shortcut('copyStyle'),
        ids.length === 1 ? single({ type: 'copyStyle' }) : null,
      ),
      item(
        'paste-style',
        messages['menu.pasteStyle'],
        shortcut('pasteStyle'),
        snapshot.hasCopiedStyle && unlocked.length > 0 ? single({ type: 'pasteStyle' }) : null,
      ),
      // V-156 contract, V156-M1.
      {
        ...item(
          'paste-replace',
          messages['menu.pasteReplace'],
          shortcut('pasteReplace'),
          able.replace ? single({ type: 'pasteReplace', ids: unlocked }) : null,
        ),
        replaces: unlocked,
      },
    ],
    // V-102 contract, V102-M1: one item for each property the one selected layer has.
    ...(sames.length === 0
      ? []
      : [
          sames.map((same) =>
            item(
              `select-same-${same.property}`,
              same.label,
              null,
              same.ids === null ? null : single({ type: 'setSelection', ids: same.ids }),
            ),
          ),
        ]),
    [reorder('front'), reorder('forward'), reorder('backward'), reorder('back')],
    // V-53 contract, V53-U3.
    [
      ...flipActions(ids, keymap, messages).map((flip) =>
        item(flip.id, flip.label, flip.shortcut, unlessSection(single(flip.command))),
      ),
      // V-156 contract, V156-M1.
      rotate('right'),
      rotate('left'),
      ...(ids.some((id) => isFrameNode(document, id))
        ? [actionItem('fit-frame', messages['menu.fitFrame'], 'fitFrame', able.fit && !section)]
        : []),
    ],
    // V-75 contract, V75-U1: each only when the selection holds a layer it takes. V177-U2: "Join
    // paths" only for two paths.
    ...(outline === null && simplify === null && !twoPaths
      ? []
      : [
          [
            ...(outline === null
              ? []
              : [
                  item(
                    'outline-stroke',
                    messages['menu.outlineStroke'],
                    outline.shortcut,
                    unlessSection(single(outline.command)),
                  ),
                ]),
            ...(simplify === null
              ? []
              : [
                  item(
                    'simplify',
                    messages['menu.simplify'],
                    simplify.shortcut,
                    single(simplify.command),
                  ),
                ]),
            ...(twoPaths
              ? [
                  actionItem(
                    'join-paths',
                    messages['menu.joinPaths'],
                    'joinPaths',
                    pathCommands?.join === true,
                  ),
                ]
              : []),
          ],
        ]),
    [
      item(
        'group',
        messages['action.group'],
        shortcut('group'),
        unlessSection(thenSelect({ type: 'groupNodes', ids, kind: 'group' })),
      ),
      // V94-U5.
      item(
        'frame-selection',
        messages['menu.frameSelection'],
        shortcut('frameSelection'),
        unlessSource(thenSelect({ type: 'groupNodes', ids, kind: 'frame' })),
      ),
      ...(wrapsInSection(document, ids)
        ? [
            item(
              'section-selection',
              messages['menu.sectionSelection'],
              shortcut('sectionSelection'),
              thenSelect({ type: 'groupNodes', ids, kind: 'section' }),
            ),
          ]
        : []),
      item(
        'ungroup',
        messages['action.ungroup'],
        shortcut('ungroup'),
        ids.length === 1 && group
          ? (execute) => {
              const released = first.children;
              const result = execute({ type: 'ungroupNodes', id: first.id });
              if (result.ok) execute({ type: 'setSelection', ids: released });
              return result;
            }
          : null,
      ),
      item(
        'mask',
        messages['action.mask'],
        shortcut('maskGroup'),
        ids.length >= 2
          ? unlessSource(thenSelect({ type: 'groupNodes', ids, kind: 'maskGroup' }))
          : null,
      ),
    ],
    // E41 contract, section 6, V129-L4: the four booleans, shown for a selection that qualifies
    // and for one boolean, and Flatten, shown when the selection holds a boolean.
    ...(booleans.length === 0 && flatten === null
      ? []
      : [
          [
            ...booleans.map(({ op, label, shortcut: chord, command, current }) =>
              item(`boolean-${op}`, label, chord, current ? null : single(command)),
            ),
            ...(flatten === null
              ? []
              : [
                  item(
                    'flatten',
                    messages['menu.flatten'],
                    flatten.shortcut,
                    single(flatten.command),
                  ),
                ]),
          ],
        ]),
    // V-34 contract, section 6: add auto layout (a wrapping frame becomes the selection), or
    // remove it when a selected frame has it.
    [
      item(
        `auto-layout-${layoutAction.kind}`,
        layoutAction.label,
        shortcut(layoutAction.action),
        layoutAction.kind === 'add'
          ? unlessSource((execute) => runAddAutoLayout(execute, ids))
          : unlessSection(single({ type: 'removeAutoLayout', ids })),
      ),
    ],
    [
      // V31-U2: the `toggleVisible` and `toggleLocked` rules, one `setLayerState` (one step).
      item(
        'visibility',
        messages[anyVisible ? 'menu.hide' : 'menu.show'],
        shortcut('toggleVisible'),
        single({ type: 'setLayerState', ids, visible: !anyVisible }),
      ),
      item(
        'lock',
        messages[anyUnlocked ? 'menu.lock' : 'menu.unlock'],
        shortcut('toggleLocked'),
        single({ type: 'setLayerState', ids, locked: anyUnlocked }),
      ),
    ],
    [
      symbolItem('create-symbol'),
      symbolItem('create-instance'),
      symbolItem('detach'),
      // V-37 section 6.1: two or more symbols, none in a set, become a component set.
      item(
        'combine-variants',
        messages['menu.combineVariants'],
        null,
        combine === null ? null : thenSelect(combine.command),
      ),
      ...(types.includes('instance')
        ? [actionItem('go-to-main', messages['menu.goToMain'], 'goToMainComponent', able.goToMain)]
        : []),
    ],
    [
      item(
        'zoom-selection',
        messages['action.zoom-selection'],
        shortcut('zoomToSelection'),
        single({ type: 'zoomTo', target: 'selection' }),
      ),
    ],
  ];
}

/**
 * V96-M2: the menu of a layer row. The canvas menu's items for the selection, without "Paste
 * here" (a row names no place on the page), and after the first group "Rename"
 * (`context-rename`), enabled for exactly one selected layer, with the chord of the keymap's
 * `rename` action; it calls `rename` with the layer's ID and sends no command. Empty without a
 * selection. `pathCommands` is as in `ContextMenuInput`.
 */
export function layerMenuItems(
  snapshot: EditorSnapshot,
  rename: (id: string) => void,
  messages: Messages = EN_MESSAGES,
  pathCommands?: PathCommands,
): ContextMenuModel {
  const { selection } = snapshot;
  if (selection.length === 0) return [];
  const [edit, ...rest] = contextMenuItems(
    { snapshot, point: { x: 0, y: 0 }, ...(pathCommands === undefined ? {} : { pathCommands }) },
    messages,
  );
  const only = selection.length === 1 ? selection[0]! : null;
  return [
    edit!.filter((entry) => entry.clipboard !== 'paste'),
    [
      item(
        'rename',
        messages['menu.rename'],
        shortcutFor(snapshot.keymap, 'rename'),
        only === null
          ? null
          : () => {
              rename(only);
              return null;
            },
      ),
    ],
    ...rest,
  ];
}

/** V117-S1: the submenus, in the order they are looked up; `match` takes an item's test ID. */
const SUBMENUS: readonly Readonly<{ id: string; label: MessageKey; match: RegExp }>[] = [
  {
    id: 'copy-paste-as',
    label: 'menu.copyPasteAs',
    match: /^context-(?:copy-as-.+|copy-style|paste-style|paste-replace)$/u,
  },
  { id: 'select-same', label: 'menu.selectSame', match: /^context-select-same-.+$/u },
  {
    id: 'arrange',
    label: 'menu.arrange',
    match:
      /^context-(?:front|forward|backward|back|flip-horizontal|flip-vertical|rotate-right|rotate-left|fit-frame)$/u,
  },
  {
    id: 'path',
    label: 'menu.path',
    match: /^context-(?:outline-stroke|simplify|join-paths|flatten|boolean-.+)$/u,
  },
  {
    id: 'component',
    label: 'menu.component',
    match: /^context-(?:create-symbol|create-instance|detach|combine-variants|go-to-main)$/u,
  },
];

/**
 * V117-S1: the menu as it is shown. The items of each submenu leave their groups and stand, in
 * their order, under one item `context-sub-<id>` at the place of the first of them; a group left
 * empty goes, and neighbouring groups that hold submenu items only become one group. An item no
 * submenu takes stays where it is, so a menu without such items (the empty canvas's) is
 * unchanged. `contextMenuItems` and `layerMenuItems` keep giving the flat list.
 */
export function withSubmenus(
  model: ContextMenuModel,
  messages: Messages = EN_MESSAGES,
): ContextMenuModel {
  const taken = new Map<string, ContextMenuItem[]>();
  const groups = model.map((group) =>
    group.flatMap((entry): ContextMenuItem[] => {
      const submenu = SUBMENUS.find(({ match }) => match.test(entry.testId));
      if (submenu === undefined) return [entry];
      const children = taken.get(submenu.id);
      if (children !== undefined) {
        children.push(entry);
        return [];
      }
      const first = [entry];
      taken.set(submenu.id, first);
      return [
        {
          testId: `context-sub-${submenu.id}`,
          label: messages[submenu.label],
          shortcut: null,
          disabled: false,
          run: null,
          children: first,
        },
      ];
    }),
  );
  const shown: ContextMenuItem[][] = [];
  let lastOnlySubmenus = false;
  for (const group of groups) {
    if (group.length === 0) continue;
    const entries = group.map((entry) =>
      entry.children === undefined
        ? entry
        : { ...entry, disabled: entry.children.every((child) => child.disabled) },
    );
    const onlySubmenus = entries.every((entry) => entry.children !== undefined);
    if (onlySubmenus && lastOnlySubmenus) shown[shown.length - 1]!.push(...entries);
    else shown.push(entries);
    lastOnlySubmenus = onlySubmenus;
  }
  return shown;
}

/** A point in CSS px. */
type MenuPoint = Readonly<{ x: number; y: number }>;

/**
 * V118-P1: whether a pointer at `point`, which was last over a submenu's item at `anchor`, is on
 * its way to that submenu: `point` lies in the triangle of `anchor` and the two corners of the
 * submenu's side that faces the anchor, and not on the anchor's side of the anchor itself. A
 * submenu that the anchor lies inside, above or below (no side faces it) is never aimed at.
 */
export function aimsAtSubmenu(
  anchor: MenuPoint,
  point: MenuPoint,
  submenu: Readonly<{ left: number; right: number; top: number; bottom: number }>,
): boolean {
  const x =
    anchor.x <= submenu.left ? submenu.left : anchor.x >= submenu.right ? submenu.right : null;
  if (x === null) return false;
  const corners = [
    { x, y: submenu.top },
    { x, y: submenu.bottom },
  ] as const;
  const side = (a: MenuPoint, b: MenuPoint) =>
    (point.x - b.x) * (a.y - b.y) - (a.x - b.x) * (point.y - b.y);
  const signs = [side(anchor, corners[0]), side(corners[0], corners[1]), side(corners[1], anchor)];
  const inside = !(signs.some((value) => value < 0) && signs.some((value) => value > 0));
  // Progress toward the submenu: a pointer that has not moved sideways is not aiming.
  return inside && (x > anchor.x ? point.x > anchor.x : point.x < anchor.x);
}

/** Page units, at zoom 1, around the selection box that still count as inside it. */
const BOX_MARGIN = 8;

/** Whether `point` lies inside the (possibly rotated) handle box grown by `margin`. */
export function insideSelectionBox(
  handles: SelectionHandles,
  point: PagePoint,
  margin: number,
): boolean {
  const [origin, right, , bottom] = handles.corners;
  const width = Math.hypot(right.x - origin.x, right.y - origin.y);
  const height = Math.hypot(bottom.x - origin.x, bottom.y - origin.y);
  const cos = Math.cos(handles.rotation);
  const sin = Math.sin(handles.rotation);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const x = dx * cos + dy * sin;
  const y = -dx * sin + dy * cos;
  return x >= -margin && x <= width + margin && y >= -margin && y <= height + margin;
}

/**
 * Whether a right click at `point` first selects what lies under it, as a plain left click
 * there would (Figma): with the select tool, outside path edit, text edit, crop and gradient edit
 * mode, unless it lands on or within `8 / zoom` page units of the selection box, where the selection stays (so a
 * right click on one node of a multiple selection keeps the whole selection).
 */
export function contextClickSelects(
  snapshot: EditorSnapshot,
  handles: SelectionHandles | null,
  point: PagePoint,
): boolean {
  const { tool, pathEdit, textEdit, imageCrop, gradientEdit } = snapshot;
  const modes = [pathEdit, textEdit, imageCrop, gradientEdit];
  // V108-T2: the scale tool selects as the select tool does.
  if ((tool !== 'select' && tool !== 'scale') || modes.some((mode) => mode !== null)) return false;
  if (handles === null || snapshot.selection.length === 0) return true;
  return !insideSelectionBox(handles, point, BOX_MARGIN / snapshot.viewport.zoom);
}
