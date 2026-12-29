/**
 * A text run control (M8-R4): it carries `data-text-edit-focus`, so moving focus to it from the
 * canvas keeps the text edit selection, and `onLeave` ends text edit mode when focus leaves it
 * for an element outside that target (as the run `TextField`s).
 */
export type TextEditFocus = Readonly<{ onLeave: () => void }>;

/** Whether focus moved to an element of the canvas's text edit focus target (M8-R4). */
export function inTextEditFocus(node: EventTarget | null): boolean {
  const element = node as { closest?: (selector: string) => unknown } | null;
  return (
    element !== null &&
    typeof element.closest === 'function' &&
    element.closest('[data-text-edit-focus]') != null
  );
}

/** The canvas nearest to `from`, or null. */
export function canvasNear(from: Element): HTMLElement | null {
  for (let at = from.parentElement; at !== null; at = at.parentElement) {
    const canvas = at.querySelector<HTMLElement>('canvas[data-text-edit-focus]');
    if (canvas !== null) return canvas;
  }
  return null;
}

/**
 * Gives the focus to the canvas nearest to `from`, so the undo keys go on after a control of a panel
 * lost it (V149-P6, V150-D2); false when there is none.
 */
export function focusCanvas(from: Element): boolean {
  const canvas = canvasNear(from);
  canvas?.focus({ preventScroll: true });
  return canvas !== null;
}
