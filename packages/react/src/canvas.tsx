import type { RendererSceneSynchronization } from '@vector-studio/contracts';
import type { PagePoint } from '@vector-studio/editor-core';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  CanvasInput,
  attachCanvasListeners,
  syncViewportSize,
  type KeyLike,
} from './canvas-input.js';
import { CanvasRenderer } from './canvas-renderer.js';
import { useEditor } from './context.js';
import { copyAs } from './export-clipboard.js';
import { placeImagesFromPicker } from './image-input.js';
import { MIN_INPUT_FONT_PX, TextInputHost, createMessageScheduler } from './text-input.js';

// P5-U6 (P5 plan, section 6): a headless canvas. It renders a <canvas> and turns pointer and key
// input into editor `input` commands in page space. The renderer is created only inside an
// effect, through a host-supplied factory, so this module and its importers never touch browser
// globals at import time, and the WebGPU backend stays a host choice. M2-U1 (MVP M2 contract,
// M2-I4): wheel, middle button, key-up, double-click and pointercancel input, the viewport
// size, event-time camera mapping and the blur reset; the mapping lives in canvas-input.ts.
// M2-U6 (section 6): DOM copy, cut and paste on the focused canvas, and the system clipboard
// write of the bound clipboard actions.
// M6b-U7 (MVP M6b contract, section 6): the hidden textarea beside the canvas (M6b-H1), one
// focus target with it (M6b-H2), its `beforeinput` and composition mapping, reset and forced end
// (M6b-H3 to H5) in text-input.ts.
// V-32 (image contract, V32-H2, H3): pasted and dropped image files, and the Place image
// shortcut (Ctrl or Cmd+Shift+K), which opens the file picker from the keydown handler.

/** What a host factory returns: the renderer to attach, and how to release it. */
export type RendererHandle = Readonly<{
  renderer: RendererSceneSynchronization;
  dispose(): void;
  /**
   * V-63: changes the canvas to a new size and draws it in the next animation frame, keeping the
   * renderer. The renderer owns the canvas's `width` and `height`. Without it, or when it throws,
   * the canvas disposes the renderer and calls the factory again.
   */
  resize?(size: CanvasSize): void;
}>;

/** CSS pixels, and the device pixels per CSS pixel. */
export type CanvasSize = Readonly<{ width: number; height: number; devicePixelRatio: number }>;

export type RendererFactory = (
  canvas: HTMLCanvasElement,
  size: CanvasSize,
) => Promise<RendererHandle>;

export type EditorCanvasProps = Readonly<{
  /** CSS pixels. */
  width: number;
  height: number;
  createRenderer?: RendererFactory;
  onRendererError?: (error: unknown) => void;
  /** Called once a renderer the factory created is attached to the editor; not on a resize. */
  onRendererReady?: () => void;
  className?: string;
  style?: CSSProperties;
  /** Drawn over the canvas, for example the host's selection overlay. */
  children?: ReactNode;
  /**
   * E26 contract, section 5: whether a pointer press on the canvas is held. True on a forwarded
   * `pointerdown`; false after the editor handled the `pointerup` or `pointercancel` that ends it,
   * after a release the page missed (V44-I3), and on unmount. A blur or a lost pointer capture
   * does not end it (V-44).
   */
  onPressChange?: (pressed: boolean) => void;
  /**
   * V32-H3: whether Ctrl or Cmd+Shift+K on the canvas opens the image file picker and places the
   * chosen files (`placeImagesFromPicker`). Default true; false leaves the key to the host.
   */
  placeImageShortcut?: boolean;
  /**
   * V104-K1: whether Ctrl or Cmd+Shift+C on the canvas copies the selection to the system
   * clipboard as a PNG (`copyAs`). Default true; false leaves the key to the host and the keymap.
   */
  copyAsPngShortcut?: boolean;
  /**
   * V-37 section 6.3: called after the editor handled a double-click, with its page point, so the
   * host reads the selection the double-click left (the property panel's instance focus).
   */
  onCanvasDoubleClick?: (point: PagePoint) => void;
}>;

/** M6b-H1's fixed textarea styles; its place, `font-size` and height are set at event time. */
const TEXTAREA_STYLE: CSSProperties = {
  position: 'absolute',
  left: 0,
  top: 0,
  width: 1,
  height: MIN_INPUT_FONT_PX,
  fontSize: MIN_INPUT_FONT_PX,
  lineHeight: 1,
  margin: 0,
  padding: 0,
  border: 0,
  opacity: 0,
  resize: 'none',
  overflow: 'hidden',
  pointerEvents: 'none',
};

/** Attributes React's textarea type does not list (M6b-H1). */
const TEXTAREA_EXTRA: Record<string, string> = { writingsuggestions: 'false' };

/** A React keyboard event as `CanvasInput` reads it, `keyCode` included (M6b-H2). */
function keyOf(event: KeyboardEvent): KeyLike {
  return {
    key: event.key,
    code: event.code,
    repeat: event.repeat,
    isComposing: event.nativeEvent.isComposing,
    keyCode: event.nativeEvent.keyCode,
    timeStamp: event.nativeEvent.timeStamp,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
    preventDefault: () => event.preventDefault(),
  };
}

/**
 * MVP M8 contract, M8-R4: an element inside `[data-text-edit-focus]` (the canvas, its textarea
 * and the property panel's text run fields, `@vector-studio/ui`) keeps text edit mode when focus
 * moves to it from the canvas.
 */
function keepsTextEdit(node: unknown): boolean {
  const element = node as { closest?: (selector: string) => unknown };
  return typeof element.closest === 'function' && element.closest('[data-text-edit-focus]') != null;
}
export function EditorCanvas({
  width,
  height,
  createRenderer,
  onRendererError,
  onRendererReady,
  className,
  style,
  children,
  onPressChange,
  placeImageShortcut = true,
  copyAsPngShortcut = true,
  onCanvasDoubleClick,
}: EditorCanvasProps) {
  const editor = useEditor();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // V63-D3: React writes the first size only; writing the attributes again would clear the canvas
  // and replace the device pixels its renderer set.
  const [initial] = useState({ width, height });
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const heightRef = useRef(height);
  heightRef.current = height;
  const { input, text } = useMemo(() => {
    const input = new CanvasInput(
      editor,
      () => heightRef.current,
      () => canvasRef.current,
      // Read at use, so importing this module touches no browser global.
      () => (typeof navigator === 'undefined' ? undefined : navigator.clipboard),
    );
    const text = new TextInputHost(editor, {
      textarea: () => textareaRef.current,
      canvas: () => canvasRef.current,
      documentHasFocus: () => document.hasFocus(),
      activeElement: () => document.activeElement,
    });
    input.text = text;
    return { input, text };
  }, [editor]);
  const onError = useRef(onRendererError);
  onError.current = onRendererError;
  const onReady = useRef(onRendererReady);
  onReady.current = onRendererReady;
  const onPress = useRef(onPressChange);
  onPress.current = onPressChange;
  const onDouble = useRef(onCanvasDoubleClick);
  onDouble.current = onCanvasDoubleClick;
  useEffect(() => {
    input.onPressChange = (pressed) => onPress.current?.(pressed);
    return () => {
      input.unmount();
      input.onPressChange = null;
    };
  }, [input]);

  useEffect(() => {
    // V32-H3: set from an effect so a render alone touches no browser global.
    input.placeImage = placeImageShortcut
      ? () => void placeImagesFromPicker(editor).catch(() => undefined)
      : null;
    return () => {
      input.placeImage = null;
    };
  }, [editor, input, placeImageShortcut]);

  useEffect(() => {
    // V104-K1: `copyAs` never rejects; its outcome goes to `subscribeCopyAsNotices`.
    input.copyAsPng = copyAsPngShortcut ? () => void copyAs(editor, 'png') : null;
    return () => {
      input.copyAsPng = null;
    };
  }, [editor, input, copyAsPngShortcut]);

  useEffect(() => syncViewportSize(editor, width, height), [editor, width, height]);

  // Wheel, the blur of the canvas and the textarea, the clipboard events, the textarea's
  // `beforeinput` and composition events and the window blur (canvas-input.ts, text-input.ts).
  // The canvas and the textarea are one focus target; focus moving within it is not a blur.
  useEffect(() => {
    const canvas = canvasRef.current;
    const textarea = textareaRef.current;
    if (canvas === null || textarea === null) return;
    const detach = attachCanvasListeners(
      canvas,
      window,
      input,
      (node) => node === canvas || node === textarea,
      textarea,
      keepsTextEdit,
    );
    const scheduler = createMessageScheduler();
    const detachText = text.attach(scheduler.post);
    return () => {
      detachText();
      scheduler.close();
      detach();
    };
  }, [input, text]);

  // The renderer follows the size without this effect running again (V-63).
  const sizeRef = useRef({ width, height });
  sizeRef.current = { width, height };
  const rendererRef = useRef<CanvasRenderer | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || createRenderer === undefined) return;
    const renderer = new CanvasRenderer(
      {
        canvas,
        createRenderer,
        attach: (value) => editor.attachRenderer(value),
        onReady: () => onReady.current?.(),
        onError: (error) => onError.current?.(error),
      },
      { ...sizeRef.current, devicePixelRatio: window.devicePixelRatio },
    );
    rendererRef.current = renderer;
    return () => {
      rendererRef.current = null;
      renderer.dispose();
    };
  }, [editor, createRenderer]);

  // V63-D2: a layout effect, so the browser does not paint between the size change, which clears
  // the canvas, and the renderer's next animation frame.
  useLayoutEffect(() => {
    if (createRenderer !== undefined) {
      rendererRef.current?.resize({ width, height, devicePixelRatio: window.devicePixelRatio });
      return;
    }
    const canvas = canvasRef.current;
    if (canvas === null) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }, [createRenderer, width, height]);

  return (
    <div style={{ position: 'relative', width, height }}>
      <canvas
        ref={canvasRef}
        width={initial.width}
        height={initial.height}
        tabIndex={0}
        data-text-edit-focus=""
        className={className}
        style={{ display: 'block', width, height, touchAction: 'none', ...style }}
        onPointerDown={(event) => input.pointerDown(event)}
        onMouseDown={(event) => input.mouseDown(event)}
        onPointerMove={(event) => input.pointerMove(event)}
        onPointerLeave={(event) => input.pointerLeave(event)}
        onPointerUp={(event) => input.pointerUp(event)}
        onPointerCancel={(event) => input.pointerCancel(event)}
        onLostPointerCapture={(event) => input.lostPointerCapture(event)}
        onDoubleClick={(event) => {
          input.doubleClick(event);
          onDouble.current?.(input.toPage(event.currentTarget, event.clientX, event.clientY));
        }}
        onFocus={() => input.focused()}
        onKeyDown={(event) => input.keyDown(keyOf(event))}
        onKeyUp={(event) => input.keyUp(keyOf(event))}
      />
      <textarea
        ref={textareaRef}
        aria-label="Text input"
        data-text-edit-focus=""
        tabIndex={-1}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        {...TEXTAREA_EXTRA}
        style={TEXTAREA_STYLE}
        onKeyDown={(event) => input.keyDown(keyOf(event))}
        onKeyUp={(event) => input.keyUp(keyOf(event))}
      />
      {children === undefined ? null : (
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>{children}</div>
      )}
    </div>
  );
}
