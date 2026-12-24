import type { RendererSceneSynchronization } from '@vector-studio/contracts';
import type { CanvasSize, RendererFactory, RendererHandle } from './canvas.js';

// V-63 (docs/plans/viz-v63-canvas-resize-contract.md): the lifetime of the renderer a host factory
// creates for one canvas, apart from React so it can be tested without a DOM. A size change keeps
// the renderer when its handle can resize; otherwise the renderer is created again.

/** A size change that needs a new renderer waits until no other one follows for this long. */
const RECREATE_SETTLE_MS = 120;

/**
 * Renderer creation per canvas, chained: a creation waits until the previous one has settled
 * and been released, so two renderers never configure one canvas context at once (StrictMode
 * runs every effect twice in development, and a changed factory re-runs it).
 */
const creations = new WeakMap<HTMLCanvasElement, Promise<void>>();

export type CanvasRendererHost = Readonly<{
  canvas: HTMLCanvasElement;
  createRenderer: RendererFactory;
  /** Attaches a renderer to the editor and returns the detach function. */
  attach: (renderer: RendererSceneSynchronization) => () => void;
  onReady: () => void;
  onError: (error: unknown) => void;
}>;

/** Ignores the pixel ratio: a change of it alone waits for the next size change (V63-D5). */
const sameSize = (a: CanvasSize, b: CanvasSize) => a.width === b.width && a.height === b.height;

export class CanvasRenderer {
  readonly #host: CanvasRendererHost;
  /** The size the canvas should have now. */
  #size: CanvasSize;
  /**
   * The attached renderer and the size it draws at (null once its `resize` threw, which may have
   * changed the canvas); null while creating and after a failure.
   */
  #live: { handle: RendererHandle; detach: () => void; size: CanvasSize | null } | null = null;
  #creating = false;
  #disposed = false;
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(host: CanvasRendererHost, size: CanvasSize) {
    this.#host = host;
    this.#size = size;
    this.#create();
  }

  /** V63-D2: draws at `size` from the next frame, or creates a new renderer once sizes settle. */
  resize(size: CanvasSize): void {
    if (this.#disposed || sameSize(size, this.#size)) return;
    this.#size = size;
    // A creation applies the newest size itself when it ends.
    if (this.#creating) return;
    this.#clearTimer();
    const live = this.#live;
    if (live !== null) {
      if (live.size !== null && sameSize(live.size, size)) return;
      if (resizeHandle(live.handle, size)) {
        live.size = size;
        return;
      }
      if (live.handle.resize !== undefined) live.size = null;
    }
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#release();
      this.#create();
    }, RECREATE_SETTLE_MS);
  }

  dispose(): void {
    this.#disposed = true;
    this.#clearTimer();
    this.#release();
  }

  #clearTimer(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  #release(): void {
    const live = this.#live;
    this.#live = null;
    live?.detach();
    live?.handle.dispose();
  }

  #create(): void {
    this.#creating = true;
    const { canvas } = this.#host;
    const previous = creations.get(canvas) ?? Promise.resolve();
    creations.set(
      canvas,
      previous.then(() => this.#attempt()),
    );
  }

  async #attempt(): Promise<void> {
    if (this.#disposed) return;
    const { canvas, createRenderer, attach, onReady, onError } = this.#host;
    const size = this.#size;
    let handle: RendererHandle;
    try {
      // V63-D3: a factory finds the canvas at its CSS size, whatever a renderer before it set.
      canvas.width = size.width;
      canvas.height = size.height;
      handle = await createRenderer(canvas, size);
    } catch (error) {
      this.#creating = false;
      if (this.#disposed) return;
      // A failure at a size that is gone is not reported: the newest size gets its own attempt.
      if (sameSize(size, this.#size)) onError(error);
      else this.#create();
      return;
    }
    this.#creating = false;
    if (this.#disposed) {
      handle.dispose();
      return;
    }
    const wanted = this.#size;
    if (!sameSize(size, wanted) && !resizeHandle(handle, wanted)) {
      handle.dispose();
      this.#create();
      return;
    }
    try {
      this.#live = { handle, detach: attach(handle.renderer), size: wanted };
      onReady();
    } catch (error) {
      if (this.#live === null) handle.dispose();
      onError(error);
    }
  }
}

/** Resizes in place; false when the handle cannot, for example while its device is lost. */
function resizeHandle(handle: RendererHandle, size: CanvasSize): boolean {
  if (handle.resize === undefined) return false;
  try {
    handle.resize(size);
    return true;
  } catch {
    return false;
  }
}
