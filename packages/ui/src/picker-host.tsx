import {
  useEditor,
  useEditorCommands,
  type BindingRef,
  type Command,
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
  useSyncExternalStore,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { PANEL_SWATCHES } from './appearance-model.js';
import { bindableColours, bindingOf, boundEntry, pageColours } from './colour-lists.js';
import { Picker, type ColourChange } from './colour-picker.js';
import { historyKey } from './field-keys.js';
import { LabelDragHost } from './label-drag.js';
import { useMessages } from './locale.js';
import type { StyleTables } from './styles-model.js';
import { focusCanvas, inTextEditFocus, type TextEditFocus } from './text-edit-focus.js';

// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md), P1, P1b and P6: the one open colour
// picker of a panel. It is drawn here, above the wells, because it belongs to what a well writes
// to and not to the well: a write can make the panel draw the same row by another component.

/** What a well binds to a colour style or a colour variable (V149-D3). */
export type WellBinding = Readonly<{
  tables: StyleTables;
  /** What it is bound to; null for nothing, or when its layers differ in it. */
  bound: BindingRef | null;
  bind: (ref: BindingRef) => void;
}>;

/** A colour well as the open picker needs it. */
type Well = Readonly<{
  /** What it writes to. */
  key: string;
  /** What the picker calls the colour. */
  name: string;
  testId: string;
  value: string | null;
  /** As `ColorWell`'s. */
  alpha: number | null | undefined;
  disabled: boolean;
  textEdit: TextEditFocus | undefined;
  button: RefObject<HTMLButtonElement | null>;
  /** Called before a press on a thumb and before each write, to capture the target. */
  onOpen: (() => void) | undefined;
  /** The command that writes a change; null when it cannot be one. */
  command: (change: ColourChange) => Command | null;
  /** The command is relative, so a drag's gesture takes it through `replace` (V153-C3). */
  relative: boolean;
  /** Runs a command; false when the editor refused it. */
  run: (command: Command) => boolean;
  /** Absent for a colour that takes no binding. */
  binding: WellBinding | undefined;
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
    key: () => open,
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

/**
 * Holds the open picker of the wells in `children`; inside another host it adds nothing. It
 * also lets the number fields there be dragged by their names (V-150). `live`: the
 * canvas follows a drag in it (V149-L1). Not for the values of styles and variables: a gesture's
 * commit would put back one that no layer uses (V149-L2).
 */
export function PickerHost({ live = true, children }: { live?: boolean; children: ReactNode }) {
  const outer = useContext(PickerContext);
  const [store] = useState(createPickerStore);
  if (outer !== null) return children;
  return (
    <PickerContext value={store}>
      {/* The picker below is outside it: its fields have no names to drag (V150-D1). */}
      <LabelDragHost>{children}</LabelDragHost>
      <OpenPicker store={store} live={live} />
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

/** The key of the open picker's well, null without one; for a section whose wells can move. */
export function useOpenWellKey(): string | null {
  const store = useContext(PickerContext);
  if (store === null) throw new Error('A colour well needs a PickerHost.');
  return useSyncExternalStore(store.subscribe, store.key, never);
}

function OpenPicker({ store, live }: { store: PickerStore; live: boolean }) {
  const well = useSyncExternalStore(store.subscribe, store.current, never);
  // P6: the well has gone, or is disabled, after this commit: closed, also when it comes back.
  useLayoutEffect(() => {
    if (well === null) store.show(null);
  }, [store, well]);
  return well === null ? null : (
    <PickerDialog key={well.key} well={well} live={live} close={() => store.show(null)} />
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

/** What a drag or held key asks of the document (V-149 contract, section 4). */
type Writes = Readonly<{
  preview: (change: ColourChange) => void;
  /** Ends a drag, or writes a single change; false when nothing was written. */
  commit: (change: ColourChange) => boolean;
  cancel: () => void;
  /** Whether a drag or held key is on. */
  dragging: () => boolean;
}>;

/**
 * The writes of an open picker. `well` gives the well of the last render. A drag runs in a gesture of
 * its own, one update for each frame, so the canvas follows it (L1); where that cannot be, its
 * release writes once (L2). `onLost` is called when something else ended the drag (L4), `onEnd`
 * after every drag.
 */
function createWrites(
  editor: Editor,
  live: boolean,
  well: () => Well,
  onLost: () => void,
  onEnd: () => void,
): Writes {
  type Drag = {
    /** Null on the path without a live preview. */
    gesture: EditorGesture | null;
    /** The change that waits for its frame. */
    next: ColourChange | null;
    frame: number;
    lost: boolean;
    unsubscribe: () => void;
  };
  let drag: Drag | null = null;
  /** The picker's own call of the gesture, whose events are no loss. */
  let calling = false;
  const call = <T,>(run: () => T): T => {
    calling = true;
    try {
      return run();
    } finally {
      calling = false;
    }
  };
  const lose = (at: Drag) => {
    if (at.lost) return;
    at.lost = true;
    onLost();
  };
  const begin = (): Drag => {
    well().onOpen?.();
    const at: Drag = {
      gesture: live ? editor.beginGesture() : null,
      next: null,
      frame: 0,
      lost: false,
      unsubscribe: editor.subscribe((event) => {
        if (calling) return;
        const over = at.gesture === null ? event.type === 'document' : !at.gesture.active;
        if (over) lose(at);
      }),
    };
    return at;
  };
  /** Shows the waiting change on the canvas. */
  const flush = (at: Drag) => {
    const { gesture, next } = at;
    at.next = null;
    if (next === null || gesture === null || at.lost) return;
    const { command: commandOf, relative } = well();
    // The model refuses a command of another kind.
    const command = commandOf(next) as DocumentCommand | null;
    const ok =
      command !== null &&
      call(() => (relative ? gesture.replace([command]) : gesture.update(command))).ok === true;
    if (!gesture.active) {
      lose(at);
    } else if (!ok) {
      call(() => gesture.cancel());
      at.gesture = null;
    }
  };
  const end = (at: Drag) => {
    drag = null;
    cancelAnimationFrame(at.frame);
    at.unsubscribe();
    onEnd();
  };
  const write = (change: ColourChange) => {
    const command = well().command(change);
    return command !== null && well().run(command);
  };
  return {
    preview: (change) => {
      drag ??= begin();
      const at = drag;
      if (at.next === null) at.frame = requestAnimationFrame(() => flush(at));
      at.next = change;
    },
    commit: (change) => {
      const at = drag;
      if (at === null) {
        well().onOpen?.();
        return write(change);
      }
      at.next = change;
      flush(at);
      end(at);
      if (at.lost) return false;
      if (at.gesture === null) return write(change);
      at.gesture.commit();
      return true;
    },
    cancel: () => {
      const at = drag;
      if (at === null) return;
      end(at);
      at.gesture?.cancel();
    },
    dragging: () => drag !== null,
  };
}

function PickerDialog({ well, live, close }: { well: Well; live: boolean; close: () => void }) {
  const t = useMessages();
  const editor = useEditor();
  const execute = useEditorCommands();
  const dialog = useRef<HTMLDivElement>(null);
  /** Escape: the typed text that the closing blurs is dropped (P4). */
  const dropped = useRef(false);
  /** False when it could not. */
  const place = () => {
    const box = dialog.current;
    const button = well.button.current;
    if (box === null || button === null) return false;
    const root = box.ownerDocument.documentElement;
    const { left, top } = pickerPlacement(
      button.getBoundingClientRect(),
      scrollerOf(button).getBoundingClientRect(),
      { width: box.offsetWidth, height: box.offsetHeight },
      { width: root.clientWidth, height: root.clientHeight },
    );
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    return true;
  };
  const latest = useRef({ place, well, close });
  useLayoutEffect(() => {
    latest.current = { place, well, close };
  });
  // P1b: once here, then by the events below, not when a write moves the well's row: the picker
  // would go from under the pointer of a drag.
  useLayoutEffect(() => void latest.current.place(), []);
  /** A change of the place waits for the end of a drag. */
  const skipped = useRef(false);
  const [lost, setLost] = useState(0);
  const [writes] = useState(() =>
    createWrites(
      editor,
      live,
      () => latest.current.well,
      () => setLost((count) => count + 1),
      () => {
        // Before the gesture ends: a row that its end moves does not move the picker (P1b).
        if (skipped.current) skipped.current = !latest.current.place();
      },
    ),
  );
  useLayoutEffect(() => {
    // The picker shows no drag any more, so the next one is new.
    if (lost > 0) writes.cancel();
  }, [writes, lost]);
  useLayoutEffect(() => {
    const box = dialog.current!;
    box.querySelector<HTMLElement>('[role="slider"]')!.focus({ preventScroll: true });
    return () => {
      writes.cancel();
      if (box.contains(box.ownerDocument.activeElement)) focusCanvas(box);
    };
  }, [writes]);
  useEffect(() => {
    const box = dialog.current!;
    const again = () => {
      if (writes.dragging()) skipped.current = true;
      else latest.current.place();
    };
    /** A press outside: focus goes to the well, which commits a typed text or a held key. */
    const press = ({ target }: PointerEvent) => {
      const button = latest.current.well.button.current;
      if (!(target instanceof Node) || box.contains(target) || button?.contains(target)) return;
      if (box.contains(box.ownerDocument.activeElement)) button?.focus({ preventScroll: true });
      latest.current.close();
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
  }, [writes]);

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
  const { textEdit, binding } = well;
  const withAlpha = well.alpha !== undefined;
  // D1: read when the picker opens and after each of its own writes, not on every change.
  const readPage = () => {
    const { document, activePage } = editor.getSnapshot();
    return pageColours(document, activePage, withAlpha);
  };
  const [page, setPage] = useState(readPage);
  // A press can write a typed text by the blur it causes. Until its click is done the list stays as it
  // is, or the pressed entry would go from under the pointer.
  const pressing = useRef(false);
  const stale = useRef(false);
  const refreshPage = () => {
    stale.current = pressing.current;
    if (!pressing.current) setPage(readPage());
  };
  const latestRefresh = useRef(refreshPage);
  useLayoutEffect(() => {
    latestRefresh.current = refreshPage;
  });
  useEffect(() => {
    const box = dialog.current!;
    const down = () => void (pressing.current = true);
    // After the click, which follows the release at once.
    const up = () =>
      void setTimeout(() => {
        pressing.current = false;
        if (stale.current) latestRefresh.current();
      });
    // A tap's mouse events come after its pointer events.
    for (const type of ['pointerdown', 'mousedown']) box.addEventListener(type, down, true);
    const ends = ['pointerup', 'pointercancel', 'mouseup'];
    for (const type of ends) window.addEventListener(type, up, true);
    return () => {
      for (const type of ['pointerdown', 'mousedown']) box.removeEventListener(type, down, true);
      for (const type of ends) window.removeEventListener(type, up, true);
    };
  }, []);
  const tables = binding?.tables;
  const bindable = useMemo(
    () => (tables === undefined ? undefined : bindableColours(tables)),
    [tables],
  );
  return (
    <div
      ref={dialog}
      className="vs-colour-dialog"
      role="dialog"
      tabIndex={-1}
      aria-label={t('colour.dialog', { name: well.name })}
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
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <Picker
        value={{ hex: well.value, alpha: well.alpha ?? null }}
        alpha={withAlpha}
        onPreview={writes.preview}
        onCommit={(change) => {
          if (dropped.current) return true;
          const written = writes.commit(change);
          if (written) refreshPage();
          return written;
        }}
        onCancel={writes.cancel}
        ended={lost}
        lists={{
          page,
          palette: PANEL_SWATCHES,
          ...bindable,
          bound: binding == null || binding.bound === null ? null : boundEntry(binding.bound),
        }}
        {...(binding === undefined
          ? {}
          : {
              onBind: (kind, id) => {
                binding.bind(bindingOf(kind, id));
                refreshPage();
              },
            })}
        onUndo={() => void execute({ type: 'undo' })}
        onRedo={() => void execute({ type: 'redo' })}
        testId={well.testId}
      />
    </div>
  );
}
