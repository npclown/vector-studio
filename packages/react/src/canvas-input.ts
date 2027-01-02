import {
  eventChord,
  isSvgText,
  type CommandResult,
  type Editor,
  type InputEvent,
  type Modifiers,
  type PagePoint,
} from '@vector-studio/editor-core';
import {
  isImageFile,
  placeImageFiles,
  raiseImageNotice,
  type ImageFileLike,
} from './image-input.js';
import { importSvgFiles, isSvgFile, type SvgFileLike } from './import-svg.js';
import type { BeforeInputLike, TextInputHost } from './text-input.js';

// MVP M2 contract, M2-I4: how `EditorCanvas` turns DOM input into editor `input` commands. Kept
// apart from the component, over structural event types, so it runs and is tested without a DOM.
// M6b-U7 (MVP M6b contract, section 6): the hidden textarea joins the focus target; keydown sets
// `ime` from `keyCode` 229 and honours `passThrough`; a press that leaves text edit mode set keeps
// focus on the textarea; the blur listeners run the M6b-H2 edit-mode end (text-input.ts).
// M6b-U8 (section 9): a DOM paste carries `pointer`, the last hover point over the canvas.
// V-32 (image contract, V32-H2, H3): pasted and dropped image files become image rectangles, and
// Ctrl or Cmd+Shift+K opens the Place image picker from the keydown, outside the editor keymap.
// V-44 (drag focus-loss contract): a press outlives a blur and a lost pointer capture; the window's
// pointer listeners capture the pointer again and end a press whose release was missed.
// V-180: a press clears the page's text selection, which the browser would drag instead (V44-I7).
// V-103 (pinch contract): two touches on the canvas pan and zoom the view; they are no press.

/** Pixels per line for a wheel event in line mode (M2-I1). */
export const WHEEL_LINE_PX = 16;

type ModifierKeys = Readonly<{
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}>;

/** The canvas element as the mapping needs it. */
export type CanvasLike = Readonly<{
  getBoundingClientRect(): Readonly<{ left: number; top: number }>;
  clientLeft: number;
  clientTop: number;
}>;

/** The page's `Selection`, as a press reads it (V44-I7). */
type PageSelectionLike = Readonly<{ isCollapsed: boolean; removeAllRanges(): void }>;

export type PointerLike = ModifierKeys &
  Readonly<{
    button: number;
    clientX: number;
    clientY: number;
    pointerId: number;
    /** `PointerEvent.pointerType`; `'touch'` is a finger (V103-I1). Absent in older fakes. */
    pointerType?: string;
    /** `PointerEvent.isPrimary`: for a touch, the first finger of a new contact (V103-I6). */
    isPrimary?: boolean;
    currentTarget: CanvasLike &
      Readonly<{
        setPointerCapture(id: number): void;
        focus(options?: Readonly<{ preventScroll?: boolean }>): void;
        /** The page the canvas is in (V44-I7); absent in older fakes. */
        ownerDocument?: Readonly<{ getSelection(): PageSelectionLike | null }>;
      }>;
    preventDefault(): void;
  }>;

/** Which pointer an event belongs to; absent in older fakes, which then match any press. */
type PointerRef = Readonly<{ pointerId?: number }>;

export type MouseLike = ModifierKeys &
  PointerRef &
  Readonly<{ clientX: number; clientY: number; currentTarget: CanvasLike }>;

/** A pointer event as the window's capture listeners see it, whatever its target (V44-I5). */
export type ViewPointerLike = ModifierKeys &
  Readonly<{
    type: string;
    pointerId: number;
    buttons: number;
    clientX: number;
    clientY: number;
    /** As in `PointerLike` (V103-I6); absent in older fakes. */
    pointerType?: string;
    isPrimary?: boolean;
  }>;

export type WheelLike = ModifierKeys &
  Readonly<{
    clientX: number;
    clientY: number;
    deltaX: number;
    deltaY: number;
    /** 0 pixels, 1 lines, 2 pages. */
    deltaMode: number;
    preventDefault(): void;
  }>;

export type KeyLike = ModifierKeys &
  Readonly<{
    key: string;
    code: string;
    repeat: boolean;
    isComposing: boolean;
    /** `KeyboardEvent.keyCode`: 229 while an IME processes the key (M6b contract, 5.1 rule 1). */
    keyCode?: number;
    /** `KeyboardEvent.timeStamp` (V-73 contract, V73-I1). */
    timeStamp?: number;
    preventDefault(): void;
  }>;

/**
 * A pasted or dropped file as the canvas reads it: the DOM `File` has every member; an SVG file
 * is read with `text` (V33-P2) and an image file with `arrayBuffer` and `size` (V32-H2).
 */
export type DroppedFile = Readonly<{ name: string; type: string }> &
  Partial<Pick<SvgFileLike, 'text'>> &
  Partial<Pick<ImageFileLike, 'size' | 'arrayBuffer'>>;

/** The `clipboardData` of a DOM `copy`, `cut` or `paste` event, as the canvas uses it. */
export type ClipboardDataLike = Readonly<{
  getData(format: string): string;
  setData(format: string, data: string): void;
  /** The pasted files (V33-P2, V32-H2); absent in older fakes. */
  files?: ArrayLike<DroppedFile>;
}>;

/** A DOM `dragover` or `drop` on the canvas, as the import uses it (V33-P3). */
export type DragEventLike = Readonly<{
  clientX: number;
  clientY: number;
  dataTransfer: Readonly<{
    types: ArrayLike<string>;
    files: ArrayLike<DroppedFile>;
    dropEffect: string;
  }> | null;
  preventDefault(): void;
}>;

export type ClipboardEventLike = Readonly<{
  clipboardData: ClipboardDataLike | null;
  preventDefault(): void;
}>;

/** `navigator.clipboard` as the bound clipboard actions use it; absent outside a secure page. */
export type ClipboardWriter = Readonly<{ writeText?: unknown }>;

/**
 * The built-in actions whose in-memory text is also written to the system clipboard. A paste
 * writes nothing: that would overwrite what the user copied in another app.
 */
const CLIPBOARD_ACTIONS: ReadonlySet<string> = new Set(['copy', 'cut']);

/** Whether a file can be read as bytes (a DOM `File`; older fakes carry only `text`). */
function hasBytes(file: DroppedFile): file is DroppedFile & ImageFileLike {
  return typeof file.arrayBuffer === 'function' && typeof file.size === 'number';
}

/** The file as an SVG file (V33), or undefined when it is not one or cannot be read as text. */
function svgFileOf(file: DroppedFile): SvgFileLike | undefined {
  return isSvgFile(file) && typeof file.text === 'function' ? (file as SvgFileLike) : undefined;
}

function modifiersOf(event: ModifierKeys): Modifiers {
  return { shift: event.shiftKey, alt: event.altKey, meta: event.metaKey, ctrl: event.ctrlKey };
}

/** A forwarded press, from its `pointerdown` until the event that ends it (V-44 contract). */
type Press = {
  readonly pointerId: number;
  /** The `PointerEvent.buttons` bit of the button that started it. */
  readonly bit: number;
  readonly canvas: PointerLike['currentTarget'];
  /**
   * The last forwarded pointer event: its offset in the canvas's content box, in CSS px, and its
   * modifiers. A missed release ends the press there (V44-I3).
   */
  last: ModifierKeys & Readonly<{ x: number; y: number }>;
  captured: boolean;
  /** Set by a blur or a lost capture until an event shows the button still held. */
  inDoubt: boolean;
};

/**
 * Two fingers pinching (V-103 contract): the two pointers, and the middle between them (in the
 * canvas's content box, CSS px) and their distance at the last move applied.
 */
type Pinch = {
  readonly a: number;
  readonly b: number;
  readonly canvas: CanvasLike;
  centre: Readonly<{ x: number; y: number }>;
  distance: number;
};

/**
 * Fingers closer than this, in CSS px, pan but do not zoom (V103-I3): the ratio of two tiny
 * distances is noise.
 */
export const PINCH_MIN_DISTANCE = 8;

const NO_MODIFIERS: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };

export class CanvasInput {
  /** The forwarded press whose release has not come yet. */
  private press: Press | null = null;
  /**
   * Whether input was forwarded since the last reset. A window blur also blurs the canvas, so
   * the reset runs once for both; with nothing forwarded, nothing can be held.
   */
  private armed = false;
  /**
   * The client point of the last `pointermove` over the canvas, cleared on `pointerleave`: the
   * `pointer` of a DOM paste (MVP M6b contract, section 9.3), mapped at paste time.
   */
  private hover: Readonly<{ clientX: number; clientY: number }> | null = null;
  /** Every finger down on the canvas, by pointer id, with its last client point (V103-I1). */
  private readonly touches = new Map<number, Readonly<{ clientX: number; clientY: number }>>();
  /** The pinch that the first two of them make, until one lifts. */
  private pinch: Pinch | null = null;
  /** The hidden textarea's host (M6b-H1 to H5), when the component renders one. */
  text: TextInputHost | null = null;
  /**
   * E26 contract, section 5: told when a forwarded press starts (before the editor handles it)
   * and when it ends (after the editor handled the event that ends it): `pointerup`,
   * `pointercancel`, a release found missed (V44-I3), or unmount.
   */
  onPressChange: ((pressed: boolean) => void) | null = null;
  /**
   * V32-H3: what Ctrl or Cmd+Shift+K runs, when the host sets one: it opens the image picker, so
   * it runs inside the keydown's user activation. The key never reaches the editor keymap.
   */
  placeImage: (() => void) | null = null;
  /**
   * V104-K1: what Ctrl or Cmd+Shift+C runs, when the host sets one: it copies the selection as a
   * PNG, so the clipboard write starts inside the keydown's user activation. The key never
   * reaches the editor keymap.
   */
  copyAsPng: (() => void) | null = null;

  /**
   * `height` is the canvas height in CSS px, the size of a wheel page; `canvas` returns the
   * element for wheel events, which arrive through a native listener.
   */
  constructor(
    private readonly editor: Editor,
    private readonly height: () => number,
    private readonly canvas: () => CanvasLike | null,
    /** The system clipboard for the bound clipboard actions (`navigator.clipboard`), if any. */
    private readonly writer: () => ClipboardWriter | null | undefined = () => undefined,
  ) {}

  /**
   * A client point in page space with the editor's camera at event time, not the rendered one,
   * so a pan never reads a stale camera. The renderer draws in the content box, inside any
   * border the host styles on the canvas.
   */
  toPage(canvas: CanvasLike, clientX: number, clientY: number): PagePoint {
    const { x, y } = this.offsetIn(canvas, clientX, clientY);
    return this.pageAt(x, y);
  }

  /** A client point in the canvas's content box, in CSS px. */
  private offsetIn(canvas: CanvasLike, clientX: number, clientY: number) {
    const rect = canvas.getBoundingClientRect();
    return { x: clientX - rect.left - canvas.clientLeft, y: clientY - rect.top - canvas.clientTop };
  }

  private pageAt(x: number, y: number): PagePoint {
    const { position, zoom } = this.editor.getSnapshot().viewport;
    return { x: position.x + x / zoom, y: position.y + y / zoom };
  }

  private send(event: InputEvent): CommandResult {
    this.armed = true;
    return this.editor.execute({ type: 'input', event });
  }

  pointerDown(event: PointerLike): void {
    // Primary and middle buttons only; the middle press never starts the browser's autoscroll.
    if (event.button !== 0 && event.button !== 1) return;
    if (event.pointerType === 'touch' && this.touchDown(event)) return;
    if (!this.ownsPress(event)) return;
    // V103-I5: a mouse or pen press ends a pinch; the fingers wait as during any such press.
    if (this.press === null) this.pinch = null;
    if (event.button === 1) event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    // In text edit mode focus stays on the textarea (M6b-H1, section 7.2), so a press during a
    // composition does not blur it before the editor's forced end. The focus never scrolls: a
    // canvas partly outside the viewport (under a horizontal scrollbar, say) would otherwise move
    // under the pointer before the press point is read, shifting the gesture by the scroll.
    if (this.text === null || !this.text.active) {
      event.currentTarget.focus({ preventScroll: true });
    }
    // V44-I7: selected page text that spans the canvas (Ctrl+A on a panel's control, say) would
    // make the browser drag that text from here and cancel the press. The selection of a text
    // field, the textarea's included, is collapsed here and stays.
    const selected = event.currentTarget.ownerDocument?.getSelection();
    if (selected?.isCollapsed === false) selected.removeAllRanges();
    const last = this.lastOf(event);
    if (this.press === null) {
      this.press = {
        pointerId: event.pointerId,
        bit: event.button === 1 ? 4 : 1,
        canvas: event.currentTarget,
        last,
        captured: true,
        inDoubt: false,
      };
      this.notifyPress(true);
    } else this.press.last = last;
    this.send({
      kind: 'pointerdown',
      point: this.toPage(event.currentTarget, event.clientX, event.clientY),
      button: event.button,
      modifiers: modifiersOf(event),
    });
    // A press inside the edited box, or one that entered edit mode: its default (the canvas
    // taking focus) is prevented and the textarea keeps or takes focus. A press that left edit
    // mode is not prevented; the exit has moved focus to the canvas.
    if (this.text !== null && this.text.active) {
      event.preventDefault();
      this.text.focusInput();
    }
  }

  /**
   * V103-I1, I2: a finger came down on the canvas. Returns whether it is not a press: the second
   * finger cancels the first one's press and starts a pinch, and further fingers do nothing.
   */
  private touchDown(event: PointerLike): boolean {
    // A primary touch is the first finger of a new contact, so anything kept is stale (V103-I6).
    if (event.isPrimary === true) {
      this.touches.clear();
      this.pinch = null;
    }
    this.touches.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    if (this.touches.size === 1) return false;
    // A press of a mouse or pen goes on; the fingers wait.
    if (this.touches.size > 2 || (this.press !== null && !this.touches.has(this.press.pointerId))) {
      return true;
    }
    if (this.press !== null) {
      this.endPress({ kind: 'pointercancel', modifiers: modifiersOf(event) });
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A finger is captured by the element it came down on anyway.
    }
    const [a, b] = [...this.touches.keys()] as [number, number];
    this.pinch = { a, b, canvas: event.currentTarget, ...this.pinchAt(event.currentTarget, a, b) };
    return true;
  }

  /** The middle between two fingers in the canvas's content box, and their distance, in CSS px. */
  private pinchAt(canvas: CanvasLike, a: number, b: number): Pick<Pinch, 'centre' | 'distance'> {
    const first = this.touches.get(a)!;
    const second = this.touches.get(b)!;
    const centre = this.offsetIn(
      canvas,
      (first.clientX + second.clientX) / 2,
      (first.clientY + second.clientY) / 2,
    );
    const distance = Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY);
    return { centre, distance };
  }

  /**
   * V103-I3: a finger moved. Returns whether it is a tracked finger that is not the press. A
   * finger of the pinch zooms by the change of the distance and keeps the page point that was
   * under the middle of the fingers under their new middle.
   */
  private touchMove(event: MouseLike): boolean {
    const id = event.pointerId;
    if (id === undefined || !this.touches.has(id)) return false;
    this.touches.set(id, { clientX: event.clientX, clientY: event.clientY });
    const pinch = this.pinch;
    if (pinch === null) return this.press?.pointerId !== id;
    if (id !== pinch.a && id !== pinch.b) return true;
    const next = this.pinchAt(pinch.canvas, pinch.a, pinch.b);
    const about = this.pageAt(pinch.centre.x, pinch.centre.y);
    if (
      pinch.distance >= PINCH_MIN_DISTANCE &&
      next.distance >= PINCH_MIN_DISTANCE &&
      next.distance !== pinch.distance
    ) {
      this.editor.execute({ type: 'zoomBy', factor: next.distance / pinch.distance, about });
    }
    const { position, zoom } = this.editor.getSnapshot().viewport;
    const x = about.x - next.centre.x / zoom;
    const y = about.y - next.centre.y / zoom;
    if (x !== position.x || y !== position.y) {
      this.editor.execute({ type: 'setViewport', camera: { position: { x, y }, zoom } });
    }
    pinch.centre = next.centre;
    pinch.distance = next.distance;
    return true;
  }

  /**
   * V103-I4: a finger lifted or was cancelled. Returns whether it was a tracked finger that is
   * not the press. A finger of the pinch ends the pinch; the one left does nothing more.
   */
  private touchEnd(event: PointerRef): boolean {
    const id = event.pointerId;
    if (id === undefined || !this.touches.delete(id)) return false;
    if (this.pinch !== null && (id === this.pinch.a || id === this.pinch.b)) this.pinch = null;
    return this.press?.pointerId !== id;
  }

  /** Whether no press is held, or `event` is of the pointer that holds it (V44-I4). */
  private ownsPress(event: PointerRef): boolean {
    return (
      this.press === null ||
      event.pointerId === undefined ||
      event.pointerId === this.press.pointerId
    );
  }

  private lastOf(event: MouseLike): Press['last'] {
    const { shiftKey, altKey, metaKey, ctrlKey } = event;
    const offset = this.offsetIn(event.currentTarget, event.clientX, event.clientY);
    return { ...offset, shiftKey, altKey, metaKey, ctrlKey };
  }

  /**
   * A `mousedown` on the canvas while text edit mode is set is prevented too: a fallback, should
   * a prevented `pointerdown` alone not keep the browser from focusing the canvas (its default
   * focus change belongs to `mousedown`), so focus stays on the textarea (M6b-H1, section 7.2).
   * M6b-U9's headed check must show that focus stays on the textarea.
   */
  mouseDown(event: Readonly<{ preventDefault(): void }>): void {
    if (this.text !== null && this.text.active) event.preventDefault();
  }

  /**
   * Moves without a press are hover, and a release without one is not ours. Every move records
   * the paste `pointer` (section 9.3).
   */
  pointerMove(event: MouseLike): void {
    if (this.touchMove(event)) return;
    if (!this.ownsPress(event)) return;
    this.hover = { clientX: event.clientX, clientY: event.clientY };
    if (this.press === null) return;
    this.press.last = this.lastOf(event);
    this.send({
      kind: 'pointermove',
      point: this.toPage(event.currentTarget, event.clientX, event.clientY),
      modifiers: modifiersOf(event),
    });
  }

  /** The pointer left the canvas: a paste then has no `pointer` (section 9.3). */
  pointerLeave(event: PointerRef = {}): void {
    if (this.ownsPress(event)) this.hover = null;
  }

  pointerUp(event: MouseLike): void {
    if (this.touchEnd(event)) return;
    if (this.press === null || !this.ownsPress(event)) return;
    this.endPress({
      kind: 'pointerup',
      point: this.toPage(event.currentTarget, event.clientX, event.clientY),
      modifiers: modifiersOf(event),
    });
  }

  /** Ends the press, even if the editor or a subscriber throws, so no autosave stays held. */
  private endPress(event: InputEvent): void {
    this.press = null;
    try {
      this.send(event);
    } finally {
      this.notifyPress(false);
    }
  }

  /** Reports the press state; a throwing callback never breaks the input path. */
  private notifyPress(pressed: boolean): void {
    try {
      this.onPressChange?.(pressed);
    } catch {
      // The host's press callback is best effort, like the autosave's `onResult`.
    }
  }

  /** A pointer the browser cancelled (pen or touch, say) during its forwarded press. */
  pointerCancel(event: ModifierKeys & PointerRef): void {
    if (this.touchEnd(event)) return;
    if (this.press === null || !this.ownsPress(event)) return;
    this.endPress({ kind: 'pointercancel', modifiers: modifiersOf(event) });
  }

  /**
   * V44-I2: the canvas lost pointer capture. After a `pointerup` it does nothing; during a press
   * the button may still be held, so the press stays and `viewPointer` finds out.
   */
  lostPointerCapture(event: PointerRef): void {
    if (this.press === null || !this.ownsPress(event)) return;
    this.press.captured = false;
    this.press.inDoubt = true;
  }

  /**
   * V44-I2, I3: every pointer event in the window, before the canvas's handlers. During a press
   * it ends one whose release was missed, at the last point the canvas saw; takes a lost capture
   * back; and, without capture, ends the press on a release or cancel outside the canvas.
   */
  viewPointer(event: ViewPointerLike): void {
    const press = this.press;
    if (press === null) return;
    const own = event.pointerId === press.pointerId;
    if (event.type === 'pointerdown') {
      // V103-I6: a further finger beside a finger's press does not show that press released.
      const beside =
        event.pointerType === 'touch' &&
        event.isPrimary === false &&
        this.touches.has(press.pointerId);
      if (own || (press.inDoubt && !beside)) this.endMissedPress(press);
      return;
    }
    if (!own) return;
    if (event.type === 'pointermove') {
      const held = press.inDoubt ? (event.buttons & press.bit) !== 0 : event.buttons !== 0;
      if (!held) {
        this.endMissedPress(press);
        return;
      }
      press.inDoubt = false;
      if (!press.captured) {
        try {
          press.canvas.setPointerCapture(press.pointerId);
          press.captured = true;
        } catch {
          // The browser refused; the next move tries again.
        }
      }
    } else if (!press.captured) {
      if (event.type === 'pointercancel') this.pointerCancel(event);
      else {
        const { clientX, clientY, shiftKey, altKey, metaKey, ctrlKey } = event;
        const modifiers = { shiftKey, altKey, metaKey, ctrlKey };
        const { pointerId } = event;
        this.pointerUp({ ...modifiers, pointerId, clientX, clientY, currentTarget: press.canvas });
      }
    }
  }

  private endMissedPress({ last, pointerId }: Press): void {
    this.touches.delete(pointerId);
    this.endPress({
      kind: 'pointerup',
      point: this.pageAt(last.x, last.y),
      modifiers: modifiersOf(last),
    });
  }

  /** E26 section 5: the component unmounts; a forwarded press ends without an editor event. */
  unmount(): void {
    this.touches.clear();
    this.pinch = null;
    if (this.press === null) return;
    this.press = null;
    this.notifyPress(false);
  }

  doubleClick(event: MouseLike): void {
    this.send({
      kind: 'doubleclick',
      point: this.toPage(event.currentTarget, event.clientX, event.clientY),
      modifiers: modifiersOf(event),
    });
  }

  /** `preventDefault` when consumed, so Ctrl+wheel and pinch do not zoom the browser page. */
  wheel(event: WheelLike): void {
    const canvas = this.canvas();
    if (canvas === null) return;
    const scale = event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? this.height() : 1;
    const result = this.send({
      kind: 'wheel',
      point: this.toPage(canvas, event.clientX, event.clientY),
      deltaX: event.deltaX * scale,
      deltaY: event.deltaY * scale,
      modifiers: modifiersOf(event),
    });
    if (result.consumed === true) event.preventDefault();
  }

  /**
   * The canvas got focus. In text edit mode the textarea takes the typing (M6b-H1), so a host that
   * focuses the canvas gives the keyboard back to the text (V57-F5).
   */
  focused(): void {
    if (this.text?.active === true) this.text.focusInput();
  }

  keyDown(event: KeyLike): void {
    // V32-H3: the Place image shortcut, from this handler so the picker opens inside the user
    // activation; not in text edit mode, where the key belongs to the text.
    if (
      this.placeImage !== null &&
      event.shiftKey &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.isComposing &&
      event.code === 'KeyK' &&
      this.editor.getSnapshot().textEdit === null
    ) {
      event.preventDefault();
      if (!event.repeat) this.placeImage();
      return;
    }
    // V104-K1: Copy as PNG, in the same way and under the same conditions.
    if (
      this.copyAsPng !== null &&
      event.shiftKey &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.isComposing &&
      event.code === 'KeyC' &&
      this.editor.getSnapshot().textEdit === null
    ) {
      event.preventDefault();
      if (!event.repeat) this.copyAsPng();
      return;
    }
    const keydown = {
      kind: 'keydown',
      key: event.key,
      code: event.code,
      repeat: event.repeat,
      composing: event.isComposing,
      ...(event.keyCode === 229 ? { ime: true } : {}),
      ...(event.timeStamp === undefined ? {} : { time: event.timeStamp }),
      modifiers: modifiersOf(event),
    } as const;
    // The binding the keymap would run, looked up before the action can change the keymap.
    const chord = eventChord(keydown, keydown.modifiers);
    const action = this.editor
      .getSnapshot()
      .keymap.find((binding) => binding.chord === chord)?.action;
    const result = this.send(keydown);
    this.text?.keyResult(keydown, result);
    // A passed-through key goes to text input: neither prevented nor a host shortcut (5.2).
    if (result.ok && result.passThrough === true) return;
    if (result.consumed === true) event.preventDefault();
    // A bound copy or cut works on the in-memory clipboard; its text also goes to the system
    // clipboard when the page has one (M2 contract, section 6). The consumed keydown is
    // prevented, so no DOM clipboard event follows. Only the command's own result counts: it
    // copied something when it returns the copied roots, while a key the tool consumed (or an
    // empty copy) returns none, so stale text is never written.
    if (action != null && CLIPBOARD_ACTIONS.has(action) && result.ok && result.ids.length > 0) {
      this.writeSystemClipboard();
    }
  }

  /** `writeText` of the in-memory text; a missing API, a throw or a rejection is ignored. */
  private writeSystemClipboard(): void {
    const text = this.editor.query({ type: 'clipboard' });
    if (text === null) return;
    try {
      const writer = this.writer();
      if (typeof writer?.writeText !== 'function') return;
      const pending: unknown = (writer.writeText as (text: string) => unknown).call(writer, text);
      const thenable = pending as { catch?: unknown } | null;
      if (typeof thenable?.catch === 'function') {
        (thenable.catch as (onRejected: () => void) => unknown).call(pending, () => undefined);
      }
    } catch {
      // A permission or focus refusal leaves the in-memory clipboard as the only copy.
    }
  }

  /**
   * A DOM `copy` or `cut` on the focused canvas or textarea (section 6): the command runs on the
   * selection; when it copied nothing (an empty selection, a collapsed text caret, or a
   * failure) the event is left to the browser, otherwise it is prevented and carries the
   * in-memory text as `text/plain`: the fragment, or in text edit mode the selected plain text
   * (MVP M6b contract, section 9.2).
   */
  clipboardCopy(type: 'copy' | 'cut', event: ClipboardEventLike): void {
    const result = this.editor.execute({ type });
    if (!result.ok || result.ids.length === 0) return;
    event.preventDefault();
    event.clipboardData?.setData('text/plain', this.editor.query({ type: 'clipboard' }) ?? '');
  }

  /**
   * A DOM `paste`: always `paste { text }`, the empty string without `text/plain`; prevented.
   * With a recorded hover point it carries `pointer`, that point in page space by the editor's
   * camera at paste time (M6b contract, section 9.3; M2-I4).
   */
  clipboardPaste(event: ClipboardEventLike): void {
    event.preventDefault();
    const data = event.clipboardData;
    let text = data?.getData('text/plain') ?? '';
    const canvas = this.canvas();
    const hover = this.hover;
    const pointer =
      hover === null || canvas === null ? null : this.toPage(canvas, hover.clientX, hover.clientY);
    // V33-P2: outside text edit mode, SVG data or an SVG file before plain text (a fragment
    // still wins); in edit mode only `text/plain` is read (M6b section 9.1).
    if (
      data !== null &&
      this.editor.getSnapshot().textEdit === null &&
      !text.startsWith('vector-studio/fragment')
    ) {
      const svg = data.getData('image/svg+xml');
      const file = Array.from(data.files ?? [])
        .map(svgFileOf)
        .find((entry) => entry !== undefined);
      if (svg !== '') text = svg;
      else if (file === undefined) {
        // V32-H2: image files, taken now (the event's data is gone after the handler), before
        // the text; the command runs once they are hashed. Text edit mode never gets here.
        const images = Array.from(data.files ?? []).filter(
          (entry): entry is DroppedFile & ImageFileLike => isImageFile(entry) && hasBytes(entry),
        );
        if (images.length > 0) {
          void placeImageFiles(this.editor, images, pointer === null ? {} : { at: pointer }).catch(
            () => undefined,
          );
          return;
        }
      } else {
        void file.text().then(
          (body) => {
            // A file read that ends after edit mode began is dropped (V33-P2).
            if (this.editor.getSnapshot().textEdit !== null || !isSvgText(body)) return;
            this.editor.execute({
              type: 'paste',
              text: body,
              ...(pointer === null ? {} : { pointer }),
            });
          },
          () => undefined,
        );
        return;
      }
    }
    this.editor.execute({ type: 'paste', text, ...(pointer === null ? {} : { pointer }) });
  }

  /** V33-P3: a drag carrying files may drop on the canvas (as a copy). */
  dragOver(event: DragEventLike): void {
    const transfer = event.dataTransfer;
    if (transfer === null || !Array.from(transfer.types).includes('Files')) return;
    event.preventDefault();
    (transfer as { dropEffect: string }).dropEffect = 'copy';
  }

  /**
   * V33-P3, V32-H2: the files of a drop. SVG files are imported at the drop point (page space by
   * the camera at drop time), each later file 16 page units further; image files become image
   * rectangles at the drop point, each later one 20 units further; any other file is skipped
   * with the notice `editor.image-unsupported-file`. Resolves, when every file is handled, to the
   * outcome of each SVG file, then the outcome of the image placement when there was one.
   */
  async drop(event: DragEventLike): Promise<unknown> {
    const transfer = event.dataTransfer;
    if (transfer === null || !Array.from(transfer.types).includes('Files')) return [];
    // Every file drop is prevented, so the browser never opens a dropped file (V33-P3).
    event.preventDefault();
    const files = Array.from(transfer.files);
    const svgs = files.map(svgFileOf).filter((entry) => entry !== undefined);
    const canvas = this.canvas();
    const at = canvas === null ? undefined : this.toPage(canvas, event.clientX, event.clientY);
    const out: unknown[] = [];
    if (svgs.length > 0) {
      out.push(...(await importSvgFiles(this.editor, svgs, at === undefined ? {} : { at })));
    }
    const images = files.filter(
      (file): file is DroppedFile & ImageFileLike =>
        !isSvgFile(file) && isImageFile(file) && hasBytes(file),
    );
    if (images.length > 0) {
      out.push(await placeImageFiles(this.editor, images, at === undefined ? {} : { at }));
    }
    raiseImageNotice(
      this.editor,
      files
        .filter((file) => !isSvgFile(file) && !images.includes(file as never))
        .map((f) => f.name),
    );
    return out;
  }

  keyUp(event: KeyLike): void {
    const result = this.send({
      kind: 'keyup',
      key: event.key,
      code: event.code,
      modifiers: modifiersOf(event),
    });
    if (result.consumed === true) event.preventDefault();
  }

  /**
   * Focus left the canvas's focus target, or the window blurred: a lost key-up can no longer
   * leave Space held. A press goes on (V44-I1): its button may still be down, and `viewPointer`
   * ends it if its release was missed.
   */
  reset(): void {
    if (this.press !== null) this.press.inDoubt = true;
    if (!this.armed) return;
    if (this.press === null) this.send({ kind: 'pointercancel', modifiers: NO_MODIFIERS });
    this.send({ kind: 'keyup', key: ' ', code: 'Space', modifiers: NO_MODIFIERS });
    this.armed = false;
  }
}

/** The part of an element or window the canvas listeners need. */
export type ListenerTarget = Readonly<{
  addEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: EventListenerOptions,
  ): void;
}>;

const VIEW_POINTER_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;

/** The viewport size effect: on mount and on every resize (M2 contract, section 3). */
export function syncViewportSize(editor: Editor, width: number, height: number): void {
  editor.execute({ type: 'setViewportSize', width, height });
}

/**
 * The canvas's native listeners (M2-I4, section 6), returning their cleanup. Wheel needs a
 * non-passive listener so that a consumed Ctrl+wheel or pinch can be prevented; `copy`, `cut`
 * and `paste` use the system clipboard through `clipboardData`. A window blur, or focus
 * leaving the canvas's focus target (`isFocusTarget` says whether a node belongs to it), resets
 * input, since a key-up may never arrive. The window's capture-phase pointer listeners run
 * before the canvas's handlers and keep a press alive or end it (V44-I5).
 */
export function attachCanvasListeners(
  canvas: ListenerTarget,
  view: ListenerTarget,
  input: CanvasInput,
  isFocusTarget: (node: unknown) => boolean,
  textarea: ListenerTarget | null = null,
  keepsTextEdit: (node: unknown) => boolean = () => false,
): () => void {
  const onWheel = (event: Event) => input.wheel(event as WheelEvent);
  // M6b-H2: the canvas and the textarea are one focus target; M6b-H5's own blur is neither a
  // reset nor an exit. A blur that leaves the target ends the host's composition (before the
  // reset, whose pointercancel without a press would end it as the editor's own forced end), resets
  // input, then exits edit mode when it is an element blur (text-input.ts). MVP M8 contract,
  // M8-R4: focus moving to a control that `keepsTextEdit` names (the property panel's text run
  // fields) ends the composition and resets input but keeps edit mode, so the control edits the
  // text edit selection; that control exits edit mode when focus leaves it for anything else.
  const onBlur = (event: Event) => {
    if (input.text?.hostBlurring === true) return;
    const next = (event as FocusEvent).relatedTarget;
    if (next !== null && next !== undefined && isFocusTarget(next)) return;
    input.text?.endForBlur();
    input.reset();
    if (next !== null && next !== undefined && keepsTextEdit(next)) return;
    input.text?.exitForBlur();
  };
  const onWindowBlur = () => {
    input.text?.endForBlur();
    input.reset();
  };
  // Clipboard events target the focused element, so these run only while the canvas has focus
  // (the M2-U6 headed probe: Chrome and Edge fire them on a focused canvas).
  const onCopy = (event: Event) => input.clipboardCopy('copy', event as ClipboardEvent);
  const onCut = (event: Event) => input.clipboardCopy('cut', event as ClipboardEvent);
  const onPaste = (event: Event) => input.clipboardPaste(event as ClipboardEvent);
  const onDragOver = (event: Event) => input.dragOver(event as unknown as DragEventLike);
  const onDrop = (event: Event) => void input.drop(event as unknown as DragEventLike);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('blur', onBlur);
  canvas.addEventListener('copy', onCopy);
  canvas.addEventListener('cut', onCut);
  canvas.addEventListener('paste', onPaste);
  canvas.addEventListener('dragover', onDragOver);
  canvas.addEventListener('drop', onDrop);
  view.addEventListener('blur', onWindowBlur);
  const onViewPointer = (event: Event) => input.viewPointer(event as PointerEvent);
  for (const type of VIEW_POINTER_EVENTS) {
    view.addEventListener(type, onViewPointer, { capture: true });
  }
  // M6b-H2 and H3: the textarea's blur and clipboard listeners, `beforeinput` and composition.
  const text = textarea === null ? [] : textareaListeners(input);
  for (const [type, listener] of text) textarea?.addEventListener(type, listener);
  textarea?.addEventListener('blur', onBlur);
  textarea?.addEventListener('copy', onCopy);
  textarea?.addEventListener('cut', onCut);
  textarea?.addEventListener('paste', onPaste);
  return () => {
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('blur', onBlur);
    canvas.removeEventListener('copy', onCopy);
    canvas.removeEventListener('cut', onCut);
    canvas.removeEventListener('paste', onPaste);
    canvas.removeEventListener('dragover', onDragOver);
    canvas.removeEventListener('drop', onDrop);
    view.removeEventListener('blur', onWindowBlur);
    for (const type of VIEW_POINTER_EVENTS) {
      view.removeEventListener(type, onViewPointer, { capture: true });
    }
    for (const [type, listener] of text) textarea?.removeEventListener(type, listener);
    textarea?.removeEventListener('blur', onBlur);
    textarea?.removeEventListener('copy', onCopy);
    textarea?.removeEventListener('cut', onCut);
    textarea?.removeEventListener('paste', onPaste);
  };
}

/** The textarea's `beforeinput` and composition listeners, forwarded to `input.text`. */
function textareaListeners(input: CanvasInput): [string, (event: Event) => void][] {
  return [
    ['beforeinput', (event) => input.text?.beforeInput(event as unknown as BeforeInputLike)],
    ['compositionstart', () => input.text?.compositionStart()],
    ['compositionupdate', (event) => input.text?.compositionUpdate(event as CompositionEvent)],
    ['compositionend', (event) => input.text?.compositionEnd(event as CompositionEvent)],
  ];
}
