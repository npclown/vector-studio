import { useEffect, type RefObject } from 'react';

// V-57 (docs/plans/viz-v57-canvas-focus-contract.md): the editor reads its shortcuts from the
// canvas, so a mouse press on a panel button, which leaves focus on that button, made the next
// shortcut do nothing. After a pointer press anywhere in the studio, focus goes back to the canvas
// unless it is somewhere that takes keys itself. Keyboard use of a control never moves focus.

/** Controls that have nothing left to do with the keyboard once a pointer has pressed them. */
const PRESSED =
  'button, summary, input[type="button"], input[type="checkbox"], input[type="radio"], input[type="file"]';
const DIALOG = 'dialog, [role="dialog"]';
/** V-50's guide, which stands in for the canvas and has text to copy. */
const GUIDE = '.vs-guide';
/** Controls that a pointer goes on using after the press; they give focus back on `change`. */
const PICKERS = 'select, input[type="color"], input[type="range"]';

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

/** V-57: gives focus back to the studio's canvas after pointer presses in `root`. */
export function useCanvasFocusReturn(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    const document = element.ownerDocument;
    /** Whether the last press began in the studio, outside the guide. */
    let inside = false;
    /** Whether a pointer, not a key, was used last. */
    let pointer = false;
    const settle = (picked: boolean) => {
      const active = document.activeElement;
      const nowhere = active === null || active === document.body;
      if (!nowhere && !element.contains(active)) return;
      const situation = {
        textSelected: document.getSelection()?.isCollapsed === false,
        menuOpen: element.querySelector('[role="menu"]') !== null,
        picked,
      };
      if (!returnsFocus(nowhere ? null : active, situation)) return;
      // In text edit mode `EditorCanvas` passes the focus on to its text input.
      element.querySelector<HTMLElement>('.vs-canvas canvas')?.focus({ preventScroll: true });
    };
    const onPointerDown = (event: PointerEvent) => {
      const { target } = event;
      inside =
        target instanceof Element && element.contains(target) && target.closest(GUIDE) === null;
      pointer = true;
    };
    const onKeyDown = () => {
      pointer = false;
    };
    // The window's bubble phase comes after React's handlers and the focus changes they make (a
    // menu that opens, a dialog that closes). A click made by a key has detail 0.
    const onClick = (event: MouseEvent) => {
      if (inside && event.detail > 0) settle(false);
    };
    // A press can end without a click: a layer row drag, a disabled button.
    const onPointerUp = (event: PointerEvent) => {
      if (inside && event.button === 0) setTimeout(() => settle(false));
    };
    const onChange = ({ target }: Event) => {
      if (!pointer) return;
      // A `change` can come late, or while the next press is held (a field that was edited):
      // whatever has taken focus since keeps it.
      setTimeout(() => {
        if (document.activeElement === target) settle(true);
      });
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('click', onClick);
    window.addEventListener('pointerup', onPointerUp, true);
    element.addEventListener('change', onChange, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('click', onClick);
      window.removeEventListener('pointerup', onPointerUp, true);
      element.removeEventListener('change', onChange, true);
    };
  }, [root]);
}
