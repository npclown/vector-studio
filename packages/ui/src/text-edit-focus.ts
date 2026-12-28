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
