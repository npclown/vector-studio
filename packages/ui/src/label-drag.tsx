import {
  useEditor,
  useEditorCommands,
  type Command,
  type CommandResult,
  type DocumentCommand,
  type Editor,
  type EditorGesture,
} from '@vector-studio/react';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { FieldHistoryContext } from './field-keys.js';
import { dragNumber, type NumberRule } from './number-input.js';
import { focusCanvas } from './text-edit-focus.js';

// V-150 contract (docs/plans/viz-v150-label-drag-contract.md): a drag of a number field's name changes
// its number. The drag belongs to the panel and not to the field, which a step can make the panel
// draw by another component.

/** How far the pointer goes to the side before a press becomes a drag, in CSS px (V150-D2). */
const SLOP = 3;

/** What a drag needs of its field, as it is when the drag begins. */
export type DragField = Readonly<{
  /** The number the field shows. */
  start: number;
  rule: NumberRule;
  /** Runs the field's edit; false when its parser or the editor refused the text. */
  edit: (text: string) => boolean;
  /** Shows the number again in place of a typed text. */
  reset: () => void;
  /** Marks the field as refused or not. */
  mark: (refused: boolean) => void;
}>;

/** The pixels of a drag so far, as D3's running sum. */
export type Travel = Readonly<{ x: number; sum: number }>;

/** The first move of a press at `from` that is a drag, or null while it is none (V150-D2). */
export function beginTravel(from: number, x: number, factor: number): Travel | null {
  const way = x - from;
  return Math.abs(way) > SLOP ? { x, sum: (way - Math.sign(way) * SLOP) * factor } : null;
}

export const moveTravel = ({ x, sum }: Travel, to: number, factor: number): Travel => ({
  x: to,
  sum: sum + (to - x) * factor,
});

/** What Shift multiplies a pixel by. */
export const travelFactor = (rule: NumberRule, shift: boolean) =>
  shift ? (rule.shiftSteps ?? 10) : 1;

/** The number after `sum` pixels (V150-D3). */
export const draggedNumber = (start: number, sum: number, rule: NumberRule) =>
  dragNumber(start, Math.trunc(sum / (rule.dragPixels ?? 1)), rule);

/** How many drags run on the page; a listener that got a key before the drag's own asks (V150-D6). */
let running = 0;

/** Whether a name is dragged now, so that every key is the drag's. */
export const nameDragRuns = () => running > 0;

type LabelDrag = Readonly<{
  /** Runs a panel's command: that of a dragged field's frame in the gesture, any other as usual. */
  execute: (command: Command) => CommandResult;
  /** A press on a name; `read` gives its field now, or null while it cannot be dragged. */
  press: (event: PointerEvent, read: () => DragField | null) => void;
  /** Ends a press or drag without a step. */
  cancel: () => void;
}>;

function createLabelDrag(editor: Editor): LabelDrag {
  /** Takes the commands of the dragged field's edit while a frame of the drag runs it. */
  let route: ((command: Command) => CommandResult) | null = null;
  let cancel: () => void = () => undefined;

  const press = (event: PointerEvent, read: () => DragField | null) => {
    const { pointerId, clientX: from } = event;
    const mark = event.currentTarget as HTMLElement;
    const view = mark.ownerDocument.defaultView!;
    const pressed = read();
    if (pressed === null) return;
    cancel();
    let travel: Travel | null = null;
    /** The page-wide element that holds the pointer from the first move of the drag on. */
    let cover: HTMLElement | null = null;
    let frame = 0;
    let field: DragField | null = null;
    let gesture: EditorGesture | null = null;
    /** The last value the document took, and whether it took any but the start. */
    let accepted = 0;
    let took = false;
    /** The field shows a refusal, or may do so from a typed text before the drag. */
    let refused = true;
    /** The drag writes nothing any more, whatever the rest of the press does. */
    let over = false;
    /** The drag's own call of the gesture, whose events are no loss (V150-D6). */
    let calling = false;
    let unsubscribe = () => {};

    const call = <T,>(run: () => T): T => {
      calling = true;
      try {
        return run();
      } finally {
        calling = false;
      }
    };
    /** Runs the field's edit in the gesture, or only for its answer (`dry`). */
    const show = (value: number, dry: boolean): boolean => {
      const commands: DocumentCommand[] = [];
      route = (command) => {
        // The model refuses a command of another kind.
        commands.push(command as DocumentCommand);
        return dry ? { ok: true, ids: [] } : gesture!.replace(commands);
      };
      try {
        const ok = field!.edit(String(value));
        // The start, which counts as accepted, and an edit that has nothing to change show the
        // document from before the drag (V150-D4).
        if (dry || (ok && commands.length === 0)) gesture!.replace([]);
        return ok || dry;
      } finally {
        route = null;
      }
    };
    /** Clears the refusal's mark and code. */
    const clear = () => {
      if (refused) show(field!.start, true);
      field!.mark(false);
      refused = false;
    };
    /** Shows the value of the pointer's place; the first time, begins the gesture. */
    const flush = () => {
      view.cancelAnimationFrame(frame);
      frame = 0;
      if (over || travel === null) return;
      if (field === null) {
        // Here and not at the move: a typed text that the move committed is now drawn (V150-D2).
        field = read();
        gesture = field === null ? null : editor.beginGesture();
        if (field === null || gesture === null) {
          over = true;
          return;
        }
        accepted = field.start;
        field.reset();
        field.mark(false);
        unsubscribe = editor.subscribe(() => {
          if (calling || over || gesture?.active !== false) return;
          over = true;
          clear();
        });
      }
      const value = draggedNumber(field.start, travel.sum, field.rule);
      if (value === accepted && !refused) return;
      const ok = call(() => show(value, value === field!.start));
      if (!gesture!.active) {
        over = true;
        clear();
        return;
      }
      refused = !ok;
      field.mark(refused);
      if (!ok) return;
      accepted = value;
      took ||= value !== field.start;
    };
    /** Puts the document back; the refusal's mark and code go with it. */
    const back = () => {
      if (over) return;
      over = true;
      if (field === null || gesture === null) return;
      call(() => {
        clear();
        gesture!.cancel();
      });
    };
    const release = () => {
      flush();
      if (over || field === null || travel === null) return;
      const last = draggedNumber(field.start, travel.sum, field.rule);
      const value = took ? accepted : last;
      back();
      if (value !== field.start) field.mark(!field.edit(String(value)));
    };
    /** The press is over. */
    const end = () => {
      view.cancelAnimationFrame(frame);
      unsubscribe();
      if (cover !== null) running -= 1;
      cover?.remove();
      view.removeEventListener('pointermove', onMove, true);
      view.removeEventListener('pointerup', onUp, true);
      view.removeEventListener('pointercancel', onCancel, true);
      view.removeEventListener('keydown', onKeyDown, true);
      cancel = () => undefined;
    };
    const move = (event: PointerEvent) => {
      const { clientX: x, shiftKey } = event;
      const factor = travelFactor((field ?? pressed).rule, shiftKey);
      if (travel !== null) {
        travel = moveTravel(travel, x, factor);
        return;
      }
      travel = beginTravel(from, x, factor);
      if (travel === null) return;
      const { ownerDocument } = mark;
      cover = ownerDocument.createElement('div');
      cover.style.cssText =
        'position:fixed;inset:0;z-index:2147483647;cursor:ew-resize;touch-action:none;user-select:none';
      ownerDocument.body.append(cover);
      running += 1;
      try {
        cover.setPointerCapture(pointerId);
      } catch {
        // The pointer is gone; its last event ends the drag.
      }
      const active = ownerDocument.activeElement;
      if (active instanceof HTMLElement && active.matches(TYPED) && !focusCanvas(mark)) {
        active.blur();
      }
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      // A release that the page never saw (V150-D6).
      if ((event.buttons & 1) === 0) {
        onUp(event);
        return;
      }
      move(event);
      if (travel !== null && !over && frame === 0) frame = view.requestAnimationFrame(flush);
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      // A release alone begins no drag.
      if (travel !== null) {
        // The click that follows a drag gives no field the focus (V150-D5).
        const stop = (click: MouseEvent) => click.preventDefault();
        view.addEventListener('click', stop, { capture: true, once: true });
        view.setTimeout(() => view.removeEventListener('click', stop, true));
      }
      // What throws, such as a listener of the host, leaves no cover and no key behind.
      try {
        if (travel !== null) {
          move(event);
          release();
        }
      } finally {
        end();
      }
    };
    const onCancel = (event: PointerEvent) => {
      if (event.pointerId === pointerId) cancel();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      // After an Escape too, whose key may still repeat, until the button is up.
      if (travel === null) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Escape') back();
    };
    view.addEventListener('pointermove', onMove, true);
    view.addEventListener('pointerup', onUp, true);
    view.addEventListener('pointercancel', onCancel, true);
    view.addEventListener('keydown', onKeyDown, true);
    cancel = () => {
      try {
        back();
      } finally {
        end();
      }
    };
  };

  return {
    execute: (command) => (route ?? ((other: Command) => editor.execute(other)))(command),
    press,
    cancel: () => cancel(),
  };
}

/**
 * The controls of a panel that hold a typed text or a choice, which a drag takes the focus from
 * (V150-D2); the canvas's own textarea keeps it.
 */
const TYPED = 'select, input:not([type]), input[type="text"], textarea:not([data-text-edit-focus])';

const LabelDragContext = createContext<LabelDrag | null>(null);

/**
 * Makes the visible name of a field a handle while `field` is not null (V150-D1); the result is the
 * ref of its input. `caption` is what draws the name where the field does so itself.
 */
export function useNameDrag(
  field: DragField | null,
  caption: string | undefined,
): RefObject<HTMLInputElement | null> {
  const input = useRef<HTMLInputElement>(null);
  const drag = useContext(LabelDragContext);
  // The field of the last render, also when a drag begins after a commit.
  const latest = useRef<DragField | null>(null);
  useLayoutEffect(() => {
    latest.current = field;
    return () => {
      latest.current = null;
    };
  });
  const draggable = field !== null;
  useLayoutEffect(() => {
    if (drag === null || !draggable) return;
    // As `Captioned` and the rows with a mark of their own draw it.
    const name = input.current
      ?.closest('label')
      ?.querySelector<HTMLElement>('[aria-hidden="true"]:first-child');
    if (name == null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.pointerType === 'touch') return;
      if (!event.ctrlKey && !event.metaKey) drag.press(event, () => latest.current);
    };
    // The press moves no focus and selects no text; the click still focuses the field.
    const onMouseDown = (event: MouseEvent) => event.preventDefault();
    name.style.cursor = 'ew-resize';
    // A finger scrolls the panel from here, and a pen drags sideways.
    name.style.touchAction = 'pan-y';
    name.addEventListener('pointerdown', onPointerDown);
    name.addEventListener('mousedown', onMouseDown);
    return () => {
      name.style.cursor = '';
      name.style.touchAction = '';
      name.removeEventListener('pointerdown', onPointerDown);
      name.removeEventListener('mousedown', onMouseDown);
    };
  }, [drag, draggable, caption]);
  return input;
}

/** `useEditorCommands` for a panel's own commands, so its fields can be dragged by their names. */
export function usePanelCommands(): (command: Command) => CommandResult {
  const execute = useEditorCommands();
  return useContext(LabelDragContext)?.execute ?? execute;
}

/**
 * Lets the number fields in `children` be dragged by their names, and the undo keys in its fields run
 * the editor's undo and redo (V164-K1).
 */
export function LabelDragHost({ children }: { children: ReactNode }) {
  const editor = useEditor();
  const [held, setHeld] = useState(() => ({ editor, drag: createLabelDrag(editor) }));
  if (held.editor !== editor) setHeld({ editor, drag: createLabelDrag(editor) });
  const { drag } = held;
  useEffect(() => () => drag.cancel(), [drag]);
  const history = useMemo(
    () => ({
      undo: () => void editor.execute({ type: 'undo' }),
      redo: () => void editor.execute({ type: 'redo' }),
    }),
    [editor],
  );
  return (
    <FieldHistoryContext value={history}>
      <LabelDragContext value={drag}>{children}</LabelDragContext>
    </FieldHistoryContext>
  );
}
