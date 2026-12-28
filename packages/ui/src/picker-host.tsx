import { useEditorCommands } from '@vector-studio/react';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { PANEL_SWATCHES } from './appearance-model.js';
import { ColourPicker, historyKey } from './colour-picker.js';
import { inTextEditFocus, type TextEditFocus } from './text-edit-focus.js';

// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md), P1, P1b and P6: the one open colour
// picker of a panel. It is drawn here, above the wells, because it belongs to what a well writes
// to and not to the well: a write can make the panel draw the same row by another component.

/** A colour well as the open picker needs it. */
type Well = Readonly<{
  /** What it writes to. */
  key: string;
  label: string;
  testId: string;
  value: string | null;
  disabled: boolean;
  textEdit: TextEditFocus | undefined;
  button: RefObject<HTMLButtonElement | null>;
  commit: (hex: string) => boolean;
}>;

function createPickerStore() {
  const wells = new Map<string, Well>();
  const listeners = new Set<() => void>();
  let open: string | null = null;
  const emit = () => listeners.forEach((listener) => listener());
  const current = (): Well | null => {
    const well = open === null ? undefined : wells.get(open);
    return well === undefined || well.disabled ? null : well;
  };
  const show = (key: string | null) => {
    if (open === key) return;
    open = key;
    emit();
  };
  return {
    current,
    show,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Adds a mounted well; the result takes it away. */
    add: (well: Well) => {
      wells.set(well.key, well);
      if (open === well.key) emit();
      return () => {
        if (wells.get(well.key) !== well) return;
        wells.delete(well.key);
        if (open === well.key) emit();
      };
    },
  };
}

type PickerStore = ReturnType<typeof createPickerStore>;

const PickerContext = createContext<PickerStore | null>(null);

/** Holds the open picker of the wells in `children`; inside another host it adds nothing. */
export function PickerHost({ children }: { children: ReactNode }) {
  const outer = useContext(PickerContext);
  const [store] = useState(createPickerStore);
  if (outer !== null) return children;
  return (
    <PickerContext value={store}>
      {children}
      <OpenPicker store={store} />
    </PickerContext>
  );
}

const never = () => null;

/** Registers a mounted well with its `PickerHost`: whether its picker is open, and a toggle. */
export function useOpenPicker(well: Well): Readonly<{ open: boolean; toggle: () => void }> {
  const store = useContext(PickerContext);
  if (store === null) throw new Error('A colour well needs a PickerHost.');
  const { key } = well;
  // Every render: the well's value and commands are those of its last render.
  useLayoutEffect(() => store.add(well));
  const open = useSyncExternalStore(
    store.subscribe,
    () => store.current()?.key === key,
    () => false,
  );
  return { open, toggle: () => store.show(open ? null : key) };
}

function OpenPicker({ store }: { store: PickerStore }) {
  const well = useSyncExternalStore(store.subscribe, store.current, never);
  // P6: the well has gone, or is disabled, after this commit: closed, also when it comes back.
  useLayoutEffect(() => {
    if (well === null) store.show(null);
  }, [store, well]);
  return well === null ? null : (
    <PickerDialog key={well.key} well={well} close={() => store.show(null)} />
  );
}

/** The gap between the picker and the panel or the window's edge, in CSS px. */
const GAP = 8;

type Box = Readonly<{ left: number; top: number; right: number; bottom: number }>;
type Size = Readonly<{ width: number; height: number }>;

/**
 * V149-P1b: where the picker of `size` stands: left of `column`, the panel that holds its `well`,
 * level with the well; right of it without room on the left; else below or above the well.
 */
export function pickerPlacement(
  well: Box,
  column: Box,
  size: Size,
  view: Size,
): Readonly<{ left: number; top: number }> {
  const within = (at: number, length: number, room: number) =>
    Math.max(GAP, Math.min(at, room - GAP - length));
  const top = within(well.top, size.height, view.height);
  const left = column.left - GAP - size.width;
  if (left >= GAP) return { left, top };
  const right = column.right + GAP;
  if (right + size.width <= view.width - GAP) return { left: right, top };
  const below = well.bottom + GAP;
  const above = well.top - GAP - size.height;
  return {
    left: within(well.left, size.width, view.width),
    top:
      below + size.height > view.height - GAP && above >= GAP
        ? above
        : within(below, size.height, view.height),
  };
}

/** The nearest ancestor of `element` that scrolls, else `element` itself. */
function scrollerOf(element: Element): Element {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    if (/auto|scroll/u.test(getComputedStyle(at).overflowY)) return at;
  }
  return element;
}

function PickerDialog({ well, close }: { well: Well; close: () => void }) {
  const execute = useEditorCommands();
  const dialog = useRef<HTMLDivElement>(null);
  /** Escape: the typed text that the closing blurs is dropped (P4). */
  const dropped = useRef(false);
  const place = () => {
    const box = dialog.current;
    const button = well.button.current;
    if (box === null || button === null) return;
    const root = box.ownerDocument.documentElement;
    const { left, top } = pickerPlacement(
      button.getBoundingClientRect(),
      scrollerOf(button).getBoundingClientRect(),
      { width: box.offsetWidth, height: box.offsetHeight },
      { width: root.clientWidth, height: root.clientHeight },
    );
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
  };
  const live = useRef({ place, well, close });
  useLayoutEffect(() => {
    live.current = { place, well, close };
    place();
  });
  useLayoutEffect(() => {
    dialog.current!.querySelector<HTMLElement>('[role="slider"]')!.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const box = dialog.current!;
    const again = () => live.current.place();
    /** A press outside: focus goes to the well, which commits a typed text or a held key. */
    const press = ({ target }: PointerEvent) => {
      const button = live.current.well.button.current;
      if (!(target instanceof Node) || box.contains(target) || button?.contains(target)) return;
      if (box.contains(box.ownerDocument.activeElement)) button?.focus({ preventScroll: true });
      live.current.close();
    };
    const sized = new ResizeObserver(again);
    sized.observe(box);
    window.addEventListener('resize', again);
    window.addEventListener('scroll', again, true);
    window.addEventListener('pointerdown', press, true);
    return () => {
      sized.disconnect();
      window.removeEventListener('resize', again);
      window.removeEventListener('scroll', again, true);
      window.removeEventListener('pointerdown', press, true);
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dropped.current = true;
      well.button.current?.focus({ preventScroll: true });
      close();
    } else if (event.key === 'Tab') {
      // P5: Tab stays inside.
      const stops = [
        ...event.currentTarget.querySelectorAll<HTMLElement>('[tabindex], input, select, button'),
      ].filter((stop) => stop.tabIndex >= 0 && !stop.matches(':disabled'));
      const first = stops[0]!;
      const last = stops.at(-1)!;
      const at = event.currentTarget.ownerDocument.activeElement;
      if (event.shiftKey ? at === first || at === event.currentTarget : at === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    } else if (event.target === event.currentTarget) {
      // P5 after a press on an empty part, which focuses the dialog; within, the picker has them.
      const key = historyKey(event);
      if (key === null) return;
      event.preventDefault();
      void execute({ type: key });
    }
  };
  const { textEdit } = well;
  return (
    <div
      ref={dialog}
      className="vs-colour-dialog"
      role="dialog"
      tabIndex={-1}
      aria-label={`Colour picker: ${well.label.replace(/ picker$/u, '')}`}
      data-testid={`${well.testId}-dialog`}
      data-text-edit-focus={textEdit === undefined ? undefined : ''}
      onKeyDown={onKeyDown}
      onBlur={(event: FocusEvent) => {
        if (textEdit !== undefined && !inTextEditFocus(event.relatedTarget)) textEdit.onLeave();
      }}
      style={{
        position: 'fixed',
        zIndex: 1000,
        boxSizing: 'border-box',
        width: 240,
        maxHeight: `min(420px, calc(100vh - ${2 * GAP}px))`,
        overflowY: 'auto',
      }}
    >
      <ColourPicker
        value={{ hex: well.value }}
        onCommit={({ hex }) => dropped.current || hex === undefined || well.commit(hex)}
        lists={{ palette: PANEL_SWATCHES }}
        onUndo={() => void execute({ type: 'undo' })}
        onRedo={() => void execute({ type: 'redo' })}
        testId={well.testId}
      />
    </div>
  );
}
