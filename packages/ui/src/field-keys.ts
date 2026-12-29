import { createContext, useContext, useRef, type KeyboardEvent } from 'react';
import { canvasNear, focusCanvas } from './text-edit-focus.js';

// V-164 contract (docs/plans/viz-v164-field-keys-contract.md): the undo keys and Escape in a panel
// field, which keeps the focus after Enter while the editor reads its keys from the canvas.

/** What the undo keys of the fields below run; a key without one is left to the browser. */
export type FieldHistory = Readonly<{
  undo?: (() => void) | undefined;
  redo?: (() => void) | undefined;
}>;

export const FieldHistoryContext = createContext<FieldHistory>({});

/**
 * V149-P5, V164-K1: what an undo or redo key of the default keymap asks for; null for another key.
 * The letter is read as editor-core's `eventToken` does, so the keys work on a Korean layout.
 */
export function historyKey(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): 'undo' | 'redo' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const { key, code } = event;
  const typesOther = [...key].length === 1 && key.codePointAt(0)! > 0x7f;
  const letter =
    key === 'Process' || key === 'Unidentified' || typesOther ? code.replace(/^Key/u, '') : key;
  if (/^z$/iu.test(letter)) return event.shiftKey ? 'redo' : 'undo';
  return /^y$/iu.test(letter) && !event.shiftKey ? 'redo' : null;
}

/** Ends the drop of a held Escape's repeats; null while none runs. */
let endHold: (() => void) | null = null;

/**
 * Whether `event` is a repeat of the Escape that left a field, which nothing may act on (V164-K6); a
 * window listener that was added before the hold's own asks.
 */
export const isHeldEscape = (
  event: Pick<Event & { key: string; repeat: boolean }, 'key' | 'repeat'>,
) => endHold !== null && event.key === 'Escape' && event.repeat;

/** Drops the repeats of the Escape that is down now, until its release or its next press. */
function holdEscape(view: Window): void {
  endHold?.();
  const onKeyDown = (event: globalThis.KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    if (!event.repeat) {
      endHold?.();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const onKeyUp = (event: globalThis.KeyboardEvent) => {
    if (event.key === 'Escape') endHold?.();
  };
  view.addEventListener('keydown', onKeyDown, true);
  view.addEventListener('keyup', onKeyUp, true);
  endHold = () => {
    view.removeEventListener('keydown', onKeyDown, true);
    view.removeEventListener('keyup', onKeyUp, true);
    endHold = null;
  };
}

const inDialog = (element: Element) => element.closest('dialog, [role="dialog"]') !== null;

/** What a field's keys act on, as it is when a key goes down. */
type FieldText = Readonly<{
  /** V164-U1: it holds a text that the document has not taken. */
  unaccepted: boolean;
  /** Whether Escape has something to drop: such a text, or an open list. */
  droppable: boolean;
  /** Shows the document's value again, without a mark or a list. */
  drop: () => void;
}>;

/**
 * V164-K1 to K8: the keys of a text field. `keyDown` answers whether it took the key; the field calls
 * `blur` when it loses the focus.
 */
export function useFieldKeys(): Readonly<{
  keyDown: (event: KeyboardEvent<HTMLInputElement>, text: FieldText) => boolean;
  blur: () => void;
}> {
  const history = useContext(FieldHistoryContext);
  /** The `code` of the undo key that went down here as the editor's (V164-K2). */
  const taken = useRef<string | null>(null);

  const undoKey = (
    event: KeyboardEvent<HTMLInputElement>,
    key: 'undo' | 'redo',
    { unaccepted }: FieldText,
  ): boolean => {
    const run = history[key];
    if (!event.repeat && !unaccepted && run !== undefined) taken.current = event.code;
    if (run === undefined || taken.current !== event.code) return false;
    event.preventDefault();
    const input = event.currentTarget;
    const canvas = inDialog(input) ? null : canvasNear(input);
    run();
    // V164-K3: React draws the command's result in a microtask that is queued before this one.
    queueMicrotask(() => {
      if (input.isConnected && !input.disabled) return;
      const { activeElement, body } = input.ownerDocument;
      if (activeElement === null || activeElement === body || activeElement === input) {
        canvas?.focus({ preventScroll: true });
      }
    });
    return true;
  };

  const escape = (
    event: KeyboardEvent<HTMLInputElement>,
    { droppable, drop }: FieldText,
  ): boolean => {
    const input = event.currentTarget;
    if (inDialog(input)) return false;
    if (!event.repeat) {
      if (droppable) drop();
      else if (focusCanvas(input) && input.ownerDocument.activeElement !== input) {
        holdEscape(input.ownerDocument.defaultView!);
      } else return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  };

  return {
    keyDown: (event, text) => {
      // Any new press of the key, such as of its letter alone, ends what its last one settled.
      if (!event.repeat && event.code === taken.current) taken.current = null;
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return false;
      if (event.key === 'Escape') return escape(event, text);
      const key = historyKey(event);
      return key !== null && undoKey(event, key, text);
    },
    blur: () => {
      taken.current = null;
    },
  };
}
