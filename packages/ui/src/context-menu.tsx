import {
  copyAs,
  useEditor,
  useEditorCommands,
  useEditorSelector,
  type CommandResult,
  type Editor,
  type PagePoint,
} from '@vector-studio/react';
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type FocusEvent as ReactFocusEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  contextClickSelects,
  aimsAtSubmenu,
  contextMenuItems,
  withSubmenus,
  type ContextMenuItem,
  type ContextMenuModel,
} from './context-menu-model.js';
import { nextMenuIndex } from './editor-toolbar-model.js';
import { booleanNotice } from './boolean-model.js';
import { componentNotice } from './component-model.js';
import { useMessageTable, useMessages } from './locale.js';
import { EN_MESSAGES, type Messages } from './messages.js';
import { outlineNotice } from './path-model.js';

// V-25 slice 10 (editor UI usability): the canvas's right click menu (Figma). The host opens it
// from the canvas's `contextmenu` event: `selectForContextMenu` first gives the press the
// selection a left click there would (unless it lands on the selection box), then the host
// renders `CanvasContextMenu` at the press. Items run public commands only. The component
// carries `vs-*` class names and no colours, so a host styles it as it does the zoom menu.

const NO_MODIFIERS = { shift: false, alt: false, meta: false, ctrl: false } as const;

/**
 * Gives a right click at page `point` the selection a plain left click there would (a node
 * under it selected, empty canvas clearing the selection), by sending that click as `input`
 * events, when `contextClickSelects` says so: the select tool, no path or text edit mode, and
 * the press not on or near the current selection box. Returns whether it sent the click. A host
 * must not call it while a primary press is held: the click's release would end that gesture.
 */
export function selectForContextMenu(editor: Editor, point: PagePoint): boolean {
  const snapshot = editor.getSnapshot();
  if (!contextClickSelects(snapshot, editor.query({ type: 'handles' }), point)) return false;
  editor.execute({
    type: 'input',
    event: { kind: 'pointerdown', point, button: 0, modifiers: NO_MODIFIERS },
  });
  editor.execute({ type: 'input', event: { kind: 'pointerup', point, modifiers: NO_MODIFIERS } });
  return true;
}

/** Where the menu opens: CSS px in its offset parent, and the page point of the press. */
export type CanvasContextMenuAt = Readonly<{ left: number; top: number; point: PagePoint }>;

/** Props of `CanvasContextMenu`. */
export type CanvasContextMenuProps = Readonly<{
  /** Where the menu is open, or null when it is closed. */
  at: CanvasContextMenuAt | null;
  /**
   * Called when the menu closes. `refocus` is true after a pick, Escape, Tab or a wheel: the host
   * returns focus to the canvas, so its shortcuts keep working.
   */
  onClose: (refocus: boolean) => void;
}>;

/** `navigator.clipboard` when the page may use it; absent outside a secure page. */
function systemClipboard(): Clipboard | undefined {
  return typeof navigator === 'undefined' ? undefined : navigator.clipboard;
}

/** The system clipboard's text, or null when it is empty or cannot be read. */
async function systemText(): Promise<string | null> {
  try {
    return (await systemClipboard()?.readText()) || null;
  } catch {
    return null;
  }
}

/**
 * Runs an item. Copy and cut also write the in-memory text to the system clipboard; paste reads
 * the system clipboard's text first (as a Ctrl+V on the canvas pastes it) and falls back to the
 * in-memory clipboard when it cannot be read (no permission, or not a secure page), and "Paste to
 * replace" (V156-M1) likewise. All are best effort. A "Copy as" item (V104-M1) sends no command:
 * it copies the selection's export with `copyAs`, whose outcome goes to the subscribers of `subscribeCopyAsNotices`.
 */
export async function runItem(
  editor: Editor,
  execute: (command: Parameters<Editor['execute']>[0]) => CommandResult,
  entry: ContextMenuItem,
  point: PagePoint,
): Promise<CommandResult | null> {
  if (entry.run === null) return null;
  if (entry.copyAs !== undefined) {
    await copyAs(editor, entry.copyAs);
    return null;
  }
  if (entry.clipboard === 'paste') {
    const text = await systemText();
    return text === null
      ? entry.run(execute)
      : execute({ type: 'paste', text, at: point, pointer: point });
  }
  if (entry.replaces !== undefined) {
    const text = await systemText();
    return text === null
      ? entry.run(execute)
      : execute({ type: 'pasteReplace', ids: entry.replaces, text });
  }
  const result = entry.run(execute);
  if (entry.clipboard !== undefined && result?.ok === true && result.ids.length > 0) {
    const text = editor.query({ type: 'clipboard' });
    if (text !== null) {
      try {
        await systemClipboard()?.writeText(text);
      } catch {
        // The in-memory clipboard holds the copy; the system one is best effort.
      }
    }
  }
  return result;
}

/** Props of `ContextMenuView`. */
type ContextMenuViewProps = Readonly<{
  /** Where the menu is open, in CSS px, or null when it is closed. */
  at: Readonly<{ left: number; top: number }> | null;
  /**
   * False: `at` is in the menu's offset parent, and the menu is kept inside it (the canvas menu).
   * True: `at` is in the window, and the menu has a fixed position kept inside it (V96-M1).
   */
  fixed: boolean;
  /** The menu's accessible name and test ID. */
  label: string;
  testId: string;
  groups: ContextMenuModel;
  onClose: (refocus: boolean) => void;
  onPick: (entry: ContextMenuItem) => void;
}>;

/** V118-P1: how long, in ms, an item entered on the way to a submenu waits for its turn. */
const AIM_WAIT = 300;

/** The placing of a menu: CSS px, and the height it may take before it scrolls. */
type Placing = Readonly<{ left: number; top: number; maxHeight?: number }>;

/** An element's size in whole CSS px, rounded up, so a placing by it never overflows by a part. */
function boxSize(element: HTMLElement): Readonly<{ width: number; height: number }> {
  const box = element.getBoundingClientRect();
  return { width: Math.ceil(box.width), height: Math.ceil(box.height) };
}

/** The `menuitem` buttons of a menu element, in order. */
function menuButtons(menu: HTMLElement | null): HTMLButtonElement[] {
  return [...(menu?.querySelectorAll<HTMLButtonElement>(':scope > [role="menuitem"]') ?? [])];
}

/** One item's button. */
function ItemButton({
  entry,
  expanded,
  controls,
  onPick,
  onPointerEnter,
  onPointerMove,
}: Readonly<{
  entry: ContextMenuItem;
  /** For an item with a submenu: whether it is open, and then the submenu element's ID. */
  expanded?: boolean;
  controls?: string;
  onPick: () => void;
  onPointerEnter?: (event: ReactPointerEvent) => void;
  onPointerMove?: (event: ReactPointerEvent) => void;
}>) {
  const submenu = entry.children !== undefined;
  return (
    <button
      type="button"
      role="menuitem"
      className="vs-menu-item"
      data-testid={entry.testId}
      tabIndex={-1}
      disabled={entry.disabled}
      aria-haspopup={submenu ? 'menu' : undefined}
      aria-expanded={submenu ? expanded === true : undefined}
      aria-controls={expanded === true ? controls : undefined}
      onClick={onPick}
      onPointerEnter={onPointerEnter}
      onPointerMove={onPointerMove}
    >
      <span>{entry.label}</span>
      <span className="vs-menu-shortcut" aria-hidden={submenu ? true : undefined}>
        {submenu ? '\u25B8' : (entry.shortcut ?? '')}
      </span>
    </button>
  );
}

/**
 * The menu both context menus show (V-25 slice 10, V96-M3), with the submenus of `withSubmenus`
 * (V-117). The first enabled item takes focus, ArrowUp, ArrowDown, Home and End move between
 * enabled items, Escape, Tab or a wheel closes it (`onClose(true)`), and a press outside or a
 * window blur closes it (`onClose(false)`). A menu taller than its bounds scrolls. Keys do not
 * leave it.
 *
 * An item with a submenu opens it beside itself when the pointer comes over it or it is pressed,
 * and with ArrowRight, Enter or Space, which also move focus to its first enabled item. In the
 * submenu the same keys move between items; ArrowLeft or Escape closes it and returns focus to
 * its item, and Tab closes the whole menu. The pointer over another item of the menu closes it,
 * unless the pointer is on its way to the submenu (V118-P1, `aimsAtSubmenu`): then that item
 * waits until the pointer leaves that way or rests for `AIM_WAIT`.
 */
export function ContextMenuView({
  at,
  fixed,
  label,
  testId,
  groups: flat,
  onClose,
  onPick,
}: ContextMenuViewProps) {
  const menu = useRef<HTMLDivElement>(null);
  const submenu = useRef<HTMLDivElement>(null);
  const submenuId = useId();
  const latestSettle = useRef<(apply: boolean) => void>(() => undefined);
  const [offset, setOffset] = useState<Placing | null>(null);
  const [bounds, setBounds] = useState({ width: Infinity, height: Infinity });
  // The open submenu: its item's test ID, and whether its first item takes focus once placed.
  const [open, setOpen] = useState<Readonly<{ testId: string; focus: boolean }> | null>(null);
  const [subOffset, setSubOffset] = useState<Placing | null>(null);
  const groups = withSubmenus(flat, useMessageTable());
  const items = groups.flat();
  const enabled = items.map((entry) => !entry.disabled);
  const parent = open === null ? undefined : items.find((entry) => entry.testId === open.testId);
  const children = parent?.disabled === false ? (parent.children ?? []) : [];
  // Kept inside its bounds: to the left of the press when it would overflow on the right, moved
  // up when it would overflow at the bottom, then clamped to the top-left corner.
  useLayoutEffect(() => {
    setOpen(null);
    // A new opening knows no place of the pointer yet (V118-P1).
    anchor.current = null;
    if (at === null || menu.current === null) {
      setOffset(null);
      return;
    }
    const element = menu.current;
    const container = element.offsetParent as HTMLElement | null;
    const root = element.ownerDocument.documentElement;
    const width = fixed ? root.clientWidth : (container?.clientWidth ?? Infinity);
    const height = fixed ? root.clientHeight : (container?.clientHeight ?? Infinity);
    const size = boxSize(element);
    const left = at.left + size.width > width ? at.left - size.width : at.left;
    const top = at.top + size.height > height ? height - size.height : at.top;
    setBounds({ width, height });
    // Bounds shorter than the menu cap its height; the menu then scrolls.
    setOffset({
      left: Math.max(0, left),
      top: Math.max(0, top),
      ...(Number.isFinite(height) ? { maxHeight: height } : {}),
    });
  }, [at, fixed]);
  // V117-S3: the submenu stands to the right of the menu at its item's height, to the left when
  // it would overflow on the right, moved up when it would overflow at the bottom.
  useLayoutEffect(() => {
    const element = submenu.current;
    const main = menu.current;
    if (open === null || offset === null || element === null || main === null) {
      setSubOffset(null);
      return;
    }
    const button = main.querySelector<HTMLElement>(`[data-testid="${open.testId}"]`);
    if (button === null) {
      setSubOffset(null);
      return;
    }
    const down = button.getBoundingClientRect().top - main.getBoundingClientRect().top;
    const size = boxSize(element);
    const right = offset.left + boxSize(main).width;
    const left = right + size.width > bounds.width ? offset.left - size.width : right;
    const top =
      offset.top + down + size.height > bounds.height
        ? bounds.height - size.height
        : offset.top + down;
    setSubOffset({
      left: Math.max(0, left),
      top: Math.max(0, top),
      ...(Number.isFinite(bounds.height) ? { maxHeight: bounds.height } : {}),
    });
  }, [open, offset, bounds]);
  // Once placed (a hidden menu cannot take focus), the first enabled item takes focus.
  useEffect(() => {
    if (at === null || offset === null) return;
    const first = nextMenuIndex(enabled, -1, 'ArrowDown');
    if (first !== null) menuButtons(menu.current)[first]?.focus();
    // Only on opening; the items' enable state is read again on each key press.
  }, [offset]);
  useEffect(() => {
    if (subOffset === null || open === null || !open.focus) return;
    const first = nextMenuIndex(
      children.map((entry) => !entry.disabled),
      -1,
      'ArrowDown',
    );
    if (first !== null) menuButtons(submenu.current)[first]?.focus();
    // Only when the submenu is placed.
  }, [subOffset]);
  // An item that waits has no turn once the submenu it waited on is gone, or the menu is.
  const openId = open?.testId;
  useEffect(() => () => latestSettle.current(false), [openId, at]);
  // The document changed under an open submenu so that nothing in it can be picked: it closes,
  // and a focus that went with its buttons returns to the menu.
  const emptied = open !== null && children.length === 0;
  useEffect(() => {
    if (!emptied) return;
    setOpen(null);
    if (menu.current?.contains(document.activeElement) !== true) {
      const first = nextMenuIndex(enabled, -1, 'ArrowDown');
      if (first !== null) menuButtons(menu.current)[first]?.focus({ preventScroll: true });
    }
  }, [emptied]);
  useEffect(() => {
    if (at === null) return;
    // A press outside focuses its own target; a wheel focuses nothing, so the host refocuses.
    const outside = (event: Event) => {
      const inside = (element: HTMLElement | null) =>
        event.target instanceof Node && element?.contains(event.target) === true;
      if (!inside(menu.current) && !inside(submenu.current)) onClose(event.type === 'wheel');
    };
    const blur = () => onClose(false);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('wheel', outside, true);
    window.addEventListener('blur', blur);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('wheel', outside, true);
      window.removeEventListener('blur', blur);
    };
  }, [at, onClose]);
  /** Escape and Tab in either menu; true when the key was one of them. */
  const closes = (event: ReactKeyboardEvent<HTMLDivElement>, escape: () => void): boolean => {
    // Keys stay in the menu: the canvas's shortcuts must not run under it.
    event.stopPropagation();
    if (event.key !== 'Escape' && event.key !== 'Tab') return false;
    // Both hand focus back to the host, so its shortcuts keep working.
    event.preventDefault();
    if (event.key === 'Escape') escape();
    else onClose(true);
    return true;
  };
  const moveFocus = (
    event: ReactKeyboardEvent<HTMLDivElement>,
    element: HTMLElement | null,
    states: readonly boolean[],
  ) => {
    const buttons = menuButtons(element);
    const next = nextMenuIndex(
      states,
      buttons.indexOf(document.activeElement as HTMLButtonElement),
      event.key,
    );
    if (next === null) return;
    event.preventDefault();
    buttons[next]?.focus();
  };
  const button = (id: string | undefined) =>
    id === undefined
      ? null
      : (menu.current?.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`) ?? null);
  /**
   * Closes the open submenu, or replaces it with `next`'s. A focus inside it would be lost with
   * its buttons, so it first moves to `to` when that item is enabled, else to the submenu's item.
   */
  const leave = (to: ContextMenuItem | null, next: ContextMenuItem | null = null) => {
    if (submenu.current?.contains(document.activeElement) === true) {
      const target = to !== null && !to.disabled ? button(to.testId) : button(open?.testId);
      target?.focus({ preventScroll: true });
    }
    setOpen(next === null ? null : { testId: next.testId, focus: false });
  };
  // V118-P1: where the pointer last was over the open submenu's item, and the item it has entered
  // since on its way to the submenu, whose turn comes when the pointer stops aiming or waits.
  const anchor = useRef<Readonly<{ testId: string; x: number; y: number }> | null>(null);
  const waiting = useRef<Readonly<{
    entry: ContextMenuItem;
    timer: number;
    /** Where the pointer last was over the waiting item. */
    x: number;
    y: number;
    /** The pointer has left the menu since, and not into the submenu. */
    gone: boolean;
  }> | null>(null);
  const settle = (apply: boolean) => {
    const held = waiting.current;
    if (held === null) return;
    waiting.current = null;
    window.clearTimeout(held.timer);
    if (!apply) return;
    const { entry } = held;
    // A pointer that is gone from the menu opens nothing: the submenu only closes.
    if (held.gone) leave(null);
    else if (entry.children === undefined || entry.disabled) leave(entry);
    else {
      leave(entry, entry);
      // The pointer was last over this item, whose submenu now opens.
      anchor.current = { testId: entry.testId, x: held.x, y: held.y };
    }
  };
  latestSettle.current = settle;
  const aiming = (event: ReactPointerEvent): boolean => {
    const box = submenu.current?.getBoundingClientRect();
    return (
      anchor.current !== null &&
      anchor.current.testId === open?.testId &&
      box !== undefined &&
      aimsAtSubmenu(anchor.current, { x: event.clientX, y: event.clientY }, box)
    );
  };
  const setAnchor = (entry: ContextMenuItem, event: ReactPointerEvent) => {
    anchor.current = { testId: entry.testId, x: event.clientX, y: event.clientY };
  };
  const wait = (entry: ContextMenuItem, event: ReactPointerEvent) => {
    const timer = window.setTimeout(() => latestSettle.current(true), AIM_WAIT);
    waiting.current = { entry, timer, x: event.clientX, y: event.clientY, gone: false };
  };
  /** The pointer came over `entry`, another item than the open submenu's. */
  const enter = (entry: ContextMenuItem, event: ReactPointerEvent) => {
    settle(false);
    if (event.pointerType === 'mouse' && aiming(event)) wait(entry, event);
    else if (entry.children === undefined) leave(entry);
    else leave(entry, entry.disabled ? null : entry);
  };
  /**
   * The pointer moved over an item that waits: its turn comes at once when the pointer stops
   * aiming, and `AIM_WAIT` after the pointer's last move while it aims.
   */
  const move = (event: ReactPointerEvent) => {
    const held = waiting.current;
    if (held === null) return;
    if (!aiming(event)) {
      settle(true);
      return;
    }
    window.clearTimeout(held.timer);
    wait(held.entry, event);
  };
  /** A held Enter must not pick the first item of the submenu it has just opened. */
  const repeated = (event: ReactKeyboardEvent<HTMLDivElement>): boolean => {
    if (event.key !== 'Enter' || !event.repeat) return false;
    event.preventDefault();
    return true;
  };
  /**
   * A press on a disabled item or between items takes the focus to the page, where no key would
   * reach the menu: the item that had it takes it back.
   */
  const keepFocus = (event: ReactFocusEvent<HTMLDivElement>) => {
    const left = event.target;
    if (event.relatedTarget !== null) return;
    setTimeout(() => {
      const active = left.ownerDocument.activeElement;
      if (left.isConnected && (active === null || active === left.ownerDocument.body)) {
        left.focus({ preventScroll: true });
      }
    });
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // A key takes over from a pointer on its way: the item that waited has no turn.
    settle(false);
    if (closes(event, () => onClose(true)) || repeated(event)) return;
    const focused = items[menuButtons(menu.current).indexOf(document.activeElement as never)];
    if (event.key === 'ArrowRight' && focused?.children !== undefined && !focused.disabled) {
      event.preventDefault();
      setOpen({ testId: focused.testId, focus: true });
      return;
    }
    moveFocus(event, menu.current, enabled);
  };
  const toParent = () => {
    const index = items.findIndex((entry) => entry.testId === open?.testId);
    setOpen(null);
    menuButtons(menu.current)[index]?.focus();
  };
  const onSubmenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (closes(event, toParent) || repeated(event)) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      toParent();
      return;
    }
    moveFocus(
      event,
      submenu.current,
      children.map((entry) => !entry.disabled),
    );
  };
  if (at === null) return null;
  const placed = (position: Placing | null, fallback: Readonly<{ left: number; top: number }>) =>
    ({
      position: fixed ? 'fixed' : 'absolute',
      left: position?.left ?? fallback.left,
      top: position?.top ?? fallback.top,
      maxHeight: position?.maxHeight,
      overflowY: 'auto',
      boxSizing: 'border-box',
      margin: 0,
      visibility: position === null ? 'hidden' : 'visible',
    }) as const;
  return (
    <>
      <div
        ref={menu}
        role="menu"
        aria-label={label}
        className="vs-menu vs-context-menu"
        data-testid={testId}
        onKeyDown={onKeyDown}
        onBlur={keepFocus}
        onScroll={() => {
          if (open !== null) leave(null);
        }}
        onPointerLeave={(event) => {
          const held = waiting.current;
          const to = event.relatedTarget;
          if (held === null || (to instanceof Node && submenu.current?.contains(to) === true))
            return;
          waiting.current = { ...held, gone: true };
        }}
        onContextMenu={(event) => event.preventDefault()}
        style={{ ...placed(offset, at), zIndex: 20 }}
      >
        {groups.map((group, index) => (
          <Fragment key={group[0]!.testId}>
            {index === 0 ? null : <div role="separator" className="vs-menu-separator" />}
            {group.map((entry) =>
              entry.children === undefined ? (
                <ItemButton
                  key={entry.testId}
                  entry={entry}
                  onPick={() => onPick(entry)}
                  onPointerEnter={(event) => {
                    if (open !== null) enter(entry, event);
                  }}
                  onPointerMove={move}
                />
              ) : (
                <ItemButton
                  key={entry.testId}
                  entry={entry}
                  expanded={open?.testId === entry.testId}
                  onPick={() => setOpen({ testId: entry.testId, focus: true })}
                  controls={submenuId}
                  onPointerEnter={(event) => {
                    if (open?.testId === entry.testId) settle(false);
                    else if (open !== null) enter(entry, event);
                    else leave(entry, entry.disabled ? null : entry);
                    // Its own submenu is open or opening, unless the item waits for its turn.
                    if (waiting.current === null) setAnchor(entry, event);
                  }}
                  onPointerMove={(event) => {
                    if (waiting.current !== null) move(event);
                    if (waiting.current === null) setAnchor(entry, event);
                  }}
                />
              ),
            )}
          </Fragment>
        ))}
      </div>
      {parent === undefined || children.length === 0 ? null : (
        <div
          ref={submenu}
          id={submenuId}
          role="menu"
          aria-label={parent.label}
          className="vs-menu vs-context-menu vs-submenu"
          data-testid={`${parent.testId}-menu`}
          onKeyDown={onSubmenuKeyDown}
          onPointerEnter={() => settle(false)}
          onBlur={keepFocus}
          onContextMenu={(event) => event.preventDefault()}
          style={{ ...placed(subOffset, offset ?? at), zIndex: 21 }}
        >
          {children.map((entry) => (
            <ItemButton key={entry.testId} entry={entry} onPick={() => onPick(entry)} />
          ))}
        </div>
      )}
    </>
  );
}

/** What a refused menu command shows: a boolean's, an outline's or a cycle's notice, else its code. */
export function refusalText(
  result: CommandResult | null,
  messages: Messages = EN_MESSAGES,
): string | null {
  return result !== null && !result.ok
    ? (booleanNotice(result, messages) ??
        outlineNotice(result, messages) ??
        componentNotice(result, messages) ??
        result.code)
    : null;
}

/**
 * The canvas context menu (V-25 slice 10), at `at` in its offset parent and kept inside it.
 * With a selection: copy, cut, paste here, duplicate, delete (in path edit mode delete, cut and
 * join points, V-177); bring to front, forward, send backward, to back; group, ungroup, use as
 * mask; hide or show; create symbol, instance, detach; zoom to selection. On empty canvas: paste here, select all, zoom to fit, zoom to 100%. Each
 * item shows its shortcut from the `keymap` query (copy, cut and paste the browser's chords)
 * and is disabled when it would do nothing. It follows the menu pattern: the first enabled item
 * takes focus, ArrowUp, ArrowDown, Home and End move between enabled items, Escape, Tab, a pick
 * or a wheel closes it (`onClose(true)`), and a press outside or a window blur closes it
 * (`onClose(false)`). Since V-117 some items stand in submenus (`withSubmenus`, `ContextMenuView`).
 * A menu taller than its offset parent scrolls. A refused command shows its
 * code (`context-refusal`) after it closes; a refused boolean or outline shows its notice (E41-U3b,
 * V75-U2).
 */
export function CanvasContextMenu({ at, onClose }: CanvasContextMenuProps) {
  const editor = useEditor();
  const execute = useEditorCommands();
  const snapshot = useEditorSelector((value) => value);
  const t = useMessages();
  const messages = useMessageTable();
  const [result, setResult] = useState<CommandResult | null>(null);
  const refusal = refusalText(result, messages);
  // V177-K4: the path commands are read only while the menu is open; the snapshot above renders
  // this again on every change they depend on.
  const groups =
    at === null
      ? []
      : contextMenuItems(
          { snapshot, point: at.point, pathCommands: editor.query({ type: 'pathCommands' }) },
          messages,
        );
  // A new opening clears the last refusal.
  useEffect(() => {
    if (at !== null) setResult(null);
  }, [at]);
  const pick = (entry: ContextMenuItem) => {
    if (at === null) return;
    const point = at.point;
    onClose(true);
    void runItem(editor, execute, entry, point).then(setResult);
  };
  return (
    <>
      <ContextMenuView
        at={at}
        fixed={false}
        label={t('menu.canvas')}
        testId="context-menu"
        groups={groups}
        onClose={onClose}
        onPick={pick}
      />
      {refusal === null ? null : (
        <output
          role="status"
          className="vs-refusal"
          data-testid="context-refusal"
          style={{ position: 'absolute', left: 8, bottom: 8, zIndex: 20 }}
        >
          {refusal}
        </output>
      )}
    </>
  );
}
