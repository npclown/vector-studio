import { useEditor } from '@vector-studio/react';
import {
  createContext,
  useContext,
  useMemo,
  useRef,
  type KeyboardEvent,
  type KeyboardEventHandler,
} from 'react';
import { canvasNear, focusCanvas } from './text-edit-focus.js';

// V-164 contract (docs/plans/viz-v164-field-keys-contract.md): the undo keys and Escape in a panel
// field, which keeps the focus after Enter while the editor reads its keys from the canvas. V-173
// (docs/plans/viz-v173-panel-undo-keys-contract.md): the undo keys on a panel's other controls.

/** What the undo keys of the fields below run; a key without one is left to the browser. */
export type FieldHistory = Readonly<{
  undo?: (() => void) | undefined;
  redo?: (() => void) | undefined;
}>;

export const FieldHistoryContext = createContext<FieldHistory>({});

/** The editor's own undo and redo, for the fields of a panel. */
export function useEditorHistory(): FieldHistory {
  const editor = useEditor();
  return useMemo(
    () => ({
      undo: () => void editor.execute({ type: 'undo' }),
      redo: () => void editor.execute({ type: 'redo' }),
    }),
    [editor],
  );
}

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

/** Runs an undo key's command; when it takes `control` away, the focus goes to the canvas. */
function runFrom(control: HTMLElement, run: () => void): void {
  const canvas = inDialog(control) ? null : canvasNear(control);
  run();
  // V164-K3: React draws the command's result in a microtask that is queued before this one.
  queueMicrotask(() => {
    if (control.isConnected && !control.matches(':disabled')) return;
    const { activeElement, body } = control.ownerDocument;
    if (activeElement === null || activeElement === body || activeElement === control) {
      canvas?.focus({ preventScroll: true });
    }
  });
}

/** Whether an input method is composing; Safari marks its last key by the key code alone. */
const composes = ({ nativeEvent }: KeyboardEvent) =>
  nativeEvent.isComposing || nativeEvent.keyCode === 229;

const inDialog = (element: Element) => element.closest('dialog, [role="dialog"]') !== null;

/** What a text field's keys act on, as it is when a key goes down (V-164, V173-E1). */
export type FieldKeysText = Readonly<{
  /** V164-U1: it holds a text that the document has not taken. */
  unaccepted: boolean;
  /** Whether Escape has something to drop: such a text, or an open list; default `unaccepted`. */
  droppable?: boolean;
  /** Shows the document's value again, without a mark or a list. */
  drop: () => void;
}>;

/**
 * V164-K1 to K8: the undo keys and Escape in a text field of a panel. `keyDown` answers whether it took
 * the key; the field calls `blur` when it loses the focus. In a panel of `EditorPanels` the undo keys
 * run the editor's undo and redo while the field holds no unaccepted text.
 */
export function useFieldKeys(): Readonly<{
  keyDown: (event: KeyboardEvent<HTMLInputElement>, text: FieldKeysText) => boolean;
  blur: () => void;
}> {
  const history = useContext(FieldHistoryContext);
  /** The `code` of the undo key that went down here as the editor's (V164-K2). */
  const taken = useRef<string | null>(null);

  const undoKey = (
    event: KeyboardEvent<HTMLInputElement>,
    key: 'undo' | 'redo',
    { unaccepted }: FieldKeysText,
  ): boolean => {
    const run = history[key];
    if (!event.repeat && !unaccepted && run !== undefined) taken.current = event.code;
    if (run === undefined || taken.current !== event.code) return false;
    event.preventDefault();
    runFrom(event.currentTarget, run);
    return true;
  };

  const escape = (
    event: KeyboardEvent<HTMLInputElement>,
    { unaccepted, droppable = unaccepted, drop }: FieldKeysText,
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
      if (composes(event)) return false;
      if (event.key === 'Escape') return escape(event, text);
      const key = historyKey(event);
      return key !== null && undoKey(event, key, text);
    },
    blur: () => {
      taken.current = null;
    },
  };
}

/** What takes a text, whose undo keys are its own or V-164's. */
const TEXT =
  'textarea, input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="button"], [type="file"])';
/** Where no shortcut runs: a dialog has its own keys, and a menu is open (V57-F2). */
const OWN_KEYS =
  'dialog, [role="dialog"], [role="menu"], [aria-haspopup="menu"][aria-expanded="true"]';

/**
 * V173-K1 to K4: the undo keys on the controls of a panel that take no text, for its root element.
 */
export function useControlKeys(): Readonly<{
  onKeyDown: KeyboardEventHandler<HTMLElement>;
  onBlur: () => void;
}> {
  const editor = useEditor();
  return useMemo(() => {
    /** The undo key that is down and the control it went down on, which may be gone since. */
    let taken: Readonly<{ code: string; control: HTMLElement }> | null = null;
    return {
      onKeyDown: (event) => {
        if (!event.repeat) taken = null;
        const control = event.target;
        if (event.defaultPrevented || composes(event) || !(control instanceof HTMLElement)) return;
        const key = historyKey(event);
        if (key === null || control.matches(TEXT) || control.closest(OWN_KEYS) !== null) return;
        if (!event.repeat) taken = { code: event.code, control };
        if (taken?.code !== event.code || taken.control !== control) return;
        event.preventDefault();
        // A pointer has a slider's thumb, whose release would commit over the redo. The focus may
        // have left that slider by Tab.
        if (control.ownerDocument.querySelector('input[type="range"]:active') !== null) return;
        runFrom(control, () => void editor.execute({ type: key }));
      },
      onBlur: () => {
        taken = null;
      },
    };
  }, [editor]);
}
