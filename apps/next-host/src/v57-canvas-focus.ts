import { eventChord } from '@vector-studio/editor-core';
import { useEditor } from '@vector-studio/react';
import { useEffect, useRef, type RefObject } from 'react';

// V-57 (docs/plans/viz-v57-canvas-focus-contract.md): the editor reads its shortcuts from the
// canvas, so a mouse press on a panel button, which leaves focus on that button, made the next
// shortcut do nothing. After a pointer press anywhere in the studio, focus goes back to the canvas
// unless it is somewhere that takes keys itself. Keyboard use of a control never moves focus, except
// when Enter or Escape closes the text field it was pressed in (V-58,
// docs/plans/viz-v58-rename-page-double-click-contract.md).

/** Controls that have nothing left to do with the keyboard once a pointer has pressed them. */
const PRESSED =
  'button, summary, input[type="button"], input[type="checkbox"], input[type="radio"], input[type="file"]';
const DIALOG = 'dialog, [role="dialog"]';
/** V-50's guide, which stands in for the canvas and has text to copy. */
const GUIDE = '.vs-guide';
/** Controls that a pointer goes on using after the press; they give focus back on `change`. */
const PICKERS = 'select, input[type="color"], input[type="range"]';
/** An open menu, or the button of one that has nothing to show (as V173-K3); for keys only. */
const OPEN_MENU = '[role="menu"], [aria-haspopup="menu"][aria-expanded="true"]';
/** What a repeated mouse press does something in; elsewhere it only selects text. */
const PRESSABLE = 'button, summary, label, input, select, textarea, canvas';

/** What takes a text, whose Ctrl+A is its own; the same controls as `TEXT` of ui's field-keys.ts. */
const TEXT =
  'textarea, input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="button"], [type="file"])';

/** What `returnsFocus` reads of an element. */
type FocusedLike = Readonly<{
  matches(selector: string): boolean;
  closest(selector: string): unknown;
}>;

/** What else decides where focus goes. */
export type FocusSituation = Readonly<{
  /** Text on the page is selected. */
  textSelected: boolean;
  /** A menu is open, wherever focus is. */
  menuOpen: boolean;
  /** The control with focus is a `PICKERS` control that has just changed. */
  picked: boolean;
}>;

/**
 * Whether focus on `active` goes back to the canvas after a pointer press: from a pressed control,
 * and from nowhere (`null`, for the body: an empty part of a panel, or a button that became
 * disabled or went away) unless text on the page is selected.
 */
export function returnsFocus(
  active: FocusedLike | null,
  { textSelected, menuOpen, picked }: FocusSituation,
): boolean {
  if (menuOpen) return false;
  if (active === null) return !textSelected;
  if (active.closest(DIALOG) !== null) return false;
  return active.matches(PRESSED) || (picked && active.matches(PICKERS));
}

/**
 * V-144 (docs/plans/viz-v144-focus-on-open-contract.md), O2 and O3: whether the canvas takes the
 * focus when the studio has opened. `framed`: the page is shown inside another one, whose focus
 * `focus()` would take unless the frame's document has it.
 */
export function takesFocusOnOpen(
  active: FocusedLike | null,
  situation: FocusSituation,
  { framed, documentFocused }: Readonly<{ framed: boolean; documentFocused: boolean }>,
): boolean {
  return active === null && returnsFocus(null, situation) && (!framed || documentFocused);
}

/** What has focus in `document`; null for nothing, which browsers report as the body. */
const focusedIn = ({ activeElement, body }: Document): Element | null =>
  activeElement === body ? null : activeElement;

const situationIn = (root: HTMLElement, picked: boolean): FocusSituation => ({
  textSelected: root.ownerDocument.getSelection()?.isCollapsed === false,
  menuOpen: root.querySelector('[role="menu"]') !== null,
  picked,
});

const canvasIn = (root: HTMLElement): HTMLElement | null =>
  root.querySelector<HTMLElement>('.vs-canvas canvas');

/**
 * V-144: gives the studio's canvas the focus once, when `ready` first holds: the canvas is shown
 * and no saved work is being opened, which an edit made meanwhile would stop (V43-H5).
 */
export function useCanvasFocusOnOpen(root: RefObject<HTMLElement | null>, ready: boolean): void {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    const element = root.current;
    const canvas = element === null ? null : canvasIn(element);
    if (element === null || canvas === null) return;
    const takes = takesFocusOnOpen(focusedIn(document), situationIn(element, false), {
      framed: window.parent !== window,
      documentFocused: document.hasFocus(),
    });
    if (!takes) return;
    canvas.focus({ preventScroll: true });
    // Under an open dialog nothing can take the focus.
    if (document.activeElement !== canvas) return;
    // V144-O4: no focus ring, which browsers draw for focus given before any pointer press, until
    // this focus is lost. A window switch also sends `blur`, but the canvas stays active.
    canvas.style.outline = 'none';
    const onBlur = () => {
      if (document.activeElement === canvas) return;
      canvas.style.outline = '';
      canvas.removeEventListener('blur', onBlur);
    };
    canvas.addEventListener('blur', onBlur);
  }, [root, ready]);
}

/**
 * V-57: gives focus back to the studio's canvas after pointer presses in `root`. V-58: also after
 * Enter or Escape closed a text field there.
 */
export function useCanvasFocusReturn(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    const document = element.ownerDocument;
    /** Whether the last press began in the studio, outside the guide. */
    let inside = false;
    /** Whether a pointer, not a key, was used last. */
    let pointer = false;
    /** The text field in the studio that the current key-down went to. */
    let field: HTMLInputElement | null = null;
    /** The `code` of the key that closed a text field, while it is held. */
    let closedBy: string | null = null;
    /** Whether the current series of mouse presses began on a button. */
    let onButton = false;
    /**
     * V-120: what had focus when the handlers of the last press were done. Focus that something
     * gives afterwards (a host's own code) is not the press's to take; focus that falls to
     * nowhere afterwards (a control that went away) still goes to the canvas.
     */
    let ended: { focus: Element | null } | null = null;
    const settle = (picked: boolean) => {
      const active = focusedIn(document);
      if (active !== null && !element.contains(active)) return;
      if (!returnsFocus(active, situationIn(element, picked))) return;
      // In text edit mode `EditorCanvas` passes the focus on to its text input.
      canvasIn(element)?.focus({ preventScroll: true });
    };
    /** The settles still to run after the events they follow. */
    const due = new Set<() => void>();
    const settleLater = (run: () => void) => {
      due.add(run);
      setTimeout(() => {
        if (due.delete(run)) run();
      });
    };
    const onPointerDown = (event: PointerEvent) => {
      const { target } = event;
      inside =
        target instanceof Element && element.contains(target) && target.closest(GUIDE) === null;
      pointer = true;
    };
    // V58-R1: the canvas has focus once the field is gone, so the rest of a held key would reach it
    // (a held Enter would open the renamed text layer and type over it).
    const onKeyDown = (event: KeyboardEvent) => {
      pointer = false;
      // A busy page can deliver a key before the timer of the press before it. The press settles
      // first, so it cannot take the focus that the key gives (Escape in a menu).
      for (const run of due) run();
      due.clear();
      // Another key pressed meanwhile does not end the hold.
      if (event.code === closedBy) {
        if (event.repeat) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        closedBy = null;
      }
      const { target } = event;
      field =
        (event.key === 'Enter' || event.key === 'Escape') &&
        target instanceof HTMLInputElement &&
        element.contains(target)
          ? target
          : null;
    };
    // The window's bubble phase comes after React has handled the key and removed the field.
    const onKeyDownHandled = (event: KeyboardEvent) => {
      if (field === null || field.isConnected) return;
      closedBy = event.code;
      const active = document.activeElement;
      if (active === null || active === document.body) settle(false);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === closedBy) closedBy = null;
    };
    // V58-P3: a page action can move the layout, so the second press of a double-click on it lands
    // on a heading. That is no wish to select its text, which would keep focus off the canvas.
    const onMouseDown = (event: MouseEvent) => {
      const { target } = event;
      if (!(target instanceof Element) || !element.contains(target)) {
        onButton = false;
        return;
      }
      if (event.detail <= 1) onButton = target.closest('button') !== null;
      else if (onButton && target.closest(PRESSABLE) === null) event.preventDefault();
    };
    // The window's bubble phase comes after React's handlers and the focus changes they make (a
    // menu that opens, a dialog that closes). A click made by a key has detail 0.
    const onClick = (event: MouseEvent) => {
      if (inside && event.detail > 0) settle(false);
      if (ended !== null) ended.focus = document.activeElement;
    };
    // A press can end without a click: a layer row drag, a disabled button.
    const onPointerUp = (event: PointerEvent) => {
      if (!inside || event.button !== 0) return;
      const press = { focus: document.activeElement };
      ended = press;
      settleLater(() => {
        if (ended === press) ended = null;
        const active = document.activeElement;
        if (active === press.focus || active === null || active === document.body) settle(false);
      });
    };
    // After the handlers of the release, which can move focus themselves.
    const onPointerUpHandled = (event: PointerEvent) => {
      if (ended !== null && event.button === 0) ended.focus = document.activeElement;
    };
    const onChange = ({ target }: Event) => {
      if (!pointer) return;
      // A `change` can come late, or while the next press is held (a field that was edited):
      // whatever has taken focus since keeps it.
      settleLater(() => {
        if (document.activeElement === target) settle(true);
      });
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keydown', onKeyDownHandled);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('click', onClick);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointerup', onPointerUpHandled);
    element.addEventListener('change', onChange, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keydown', onKeyDownHandled);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('click', onClick);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointerup', onPointerUpHandled);
      element.removeEventListener('change', onChange, true);
    };
  }, [root]);
}

/** What else decides whether the studio takes the key for "select all". */
export type SelectAllSituation = Readonly<{
  menuOpen: boolean;
  modalOpen: boolean;
  /** V-50's guide is shown. */
  guideShown: boolean;
}>;

/**
 * V-181 (docs/plans/viz-v181-page-selection-rows-contract.md), K1 and K3: whether the key for
 * "select all", pressed with the focus on `active` of the studio or nowhere (`null`), is the
 * editor's.
 */
export function takesSelectAll(
  active: FocusedLike | null,
  { menuOpen, modalOpen, guideShown }: SelectAllSituation,
): boolean {
  if (menuOpen) return false;
  if (active === null) return !modalOpen && !guideShown;
  // The canvas reads its keys itself.
  return !active.matches(`canvas, ${TEXT}`) && active.closest(`${DIALOG}, ${GUIDE}`) === null;
}

/**
 * V-181: outside the canvas too, the key for "select all" selects the layers and not the page's
 * text, once `ready` holds as for `useCanvasFocusOnOpen`. The focus goes to the canvas (K2).
 */
export function useSelectAllKey(root: RefObject<HTMLElement | null>, ready: boolean): void {
  const editor = useEditor();
  useEffect(() => {
    const element = root.current;
    if (element === null || !ready) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      const keydown = {
        kind: 'keydown',
        key: event.key,
        code: event.code,
        repeat: event.repeat,
        composing: false,
        modifiers: {
          shift: event.shiftKey,
          alt: event.altKey,
          meta: event.metaKey,
          ctrl: event.ctrlKey,
        },
      } as const;
      const chord = eventChord(keydown, keydown.modifiers);
      const { keymap } = editor.getSnapshot();
      if (keymap.find((binding) => binding.chord === chord)?.action !== 'selectAll') return;
      const active = focusedIn(document);
      const canvas = canvasIn(element);
      if (canvas === null || (active !== null && !element.contains(active))) return;
      const situation = {
        menuOpen: element.querySelector(OPEN_MENU) !== null,
        modalOpen: document.querySelector('dialog:modal') !== null,
        guideShown: element.querySelector(GUIDE) !== null,
      };
      if (!takesSelectAll(active, situation)) return;
      event.preventDefault();
      // A pointer holds a slider, whose release would write to the new selection (as V173-K1).
      if (element.querySelector('input[type="range"]:active') !== null) return;
      document.getSelection()?.removeAllRanges();
      // First, so that a value not written yet goes to the layers selected until now.
      canvas.focus({ preventScroll: true });
      editor.execute({ type: 'input', event: keydown });
    };
    // The bubble phase comes after React's handlers, the canvas's included.
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editor, root, ready]);
}
