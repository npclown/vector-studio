import {
  DIAGNOSTIC_CODES,
  type DiagnosticCode,
  type DiagnosticContext,
  type DiagnosticListener,
  type Disposable,
  type PixelSize,
  type RendererCapabilities,
  type RendererCapabilityResult,
  type RendererDiagnostic,
  type RendererInvalidation,
  type RendererInvalidationTarget,
  type RendererLifecycle,
  type RendererLifecycleState,
  type RendererStatistics,
  type RendererMode,
  type RendererSurfaceSize,
} from '@vector-studio/contracts';
import {
  DiagnosticChannel,
  FrameScheduler,
  ResourceAccounting,
  blendResourceLimitDiagnostic,
  clipResourceLimitDiagnostic,
  effectResourceLimitDiagnostic,
  layerResourceLimitDiagnostic,
  pathMeshNoticeDiagnostic,
  textNoticeDiagnostic,
  type AnimationFrameClock,
  type DiagnosticClock,
  type PathMeshNotice,
  type PrimitiveFrameSource,
  type PrimitiveTarget,
} from '@vector-studio/renderer-core';

import { CaptureError } from './frame-capture.js';
import { TestHookCreationError } from './native-primitive-scene.js';
import { computeSurfaceSize } from './surface-size.js';
import {
  FoundationExperiment,
  type FoundationFixture,
  type FoundationBindingSource,
  type FoundationExperimentSnapshot,
} from './foundation-experiment.js';
import {
  DEFERRED_PIPELINE_GROUPS,
  createBrowserWebGpuPlatform,
  type DeferredPipelineGroup,
  type WebGpuCanvasContextPort,
  type WebGpuDevicePort,
  type WebGpuDeviceError,
  type WebGpuDeviceLoss,
  type WebGpuFoundationScenePort,
  type WebGpuFoundationSceneCreationPort,
  type WebGpuPlatform,
  type WebGpuPrimitiveSceneCreationPort,
  type WebGpuPrimitiveScenePort,
  type WebGpuPrimitiveSceneResult,
  type WebGpuSceneCaptureForTesting,
} from './webgpu-platform.js';

export interface WebGpuSurface {
  readonly canvas: HTMLCanvasElement;
  readonly cssSize: PixelSize;
  readonly devicePixelRatio: number;
}

export interface WebGpuBackendOptions {
  readonly animationFrameClock?: AnimationFrameClock;
  readonly clock?: DiagnosticClock;
  readonly now?: () => number;
  readonly platform?: WebGpuPlatform;
  readonly foundationFixture?: FoundationFixture;
  /**
   * @internal Tests only (E10 contract, section 3.2): a forced sample count for the primitive
   * scene. 4 fails initialization when 4x is unavailable; it never falls back.
   */
  readonly sampleCountForTesting?: 1 | 4;
  /** @internal Tests only (E10 contract, section 3.2): COPY_SRC on the canvas and captures. */
  readonly frameCaptureForTesting?: boolean;
  /** @internal Tests only (E10 contract, section 5): count pipelines; needs frame capture. */
  readonly countPassForTesting?: boolean;
  /** @internal Tests only (E25 contract, section 4): the layer tile edge, positive and even. */
  readonly layerTileSizeForTesting?: number;
  /**
   * @internal Tests only (E41-A05): effect roots composite their content `L` without their
   * effects, for the oracle's read-back.
   */
  readonly effectContentForTesting?: boolean;
}

/** @internal Tests only (E10 contract, section 3.2): one captured frame. */
export interface WebGpuFrameCaptureForTesting extends WebGpuSceneCaptureForTesting {
  readonly devicePixelRatio: number;
  /** The backend's framesSubmitted statistic after this frame. */
  readonly framesSubmitted: number;
}

/** @internal Tests only (E10 contract, section 3.2). */
export interface WebGpuFrameCaptureOptionsForTesting {
  readonly counts?: boolean;
  /** From arming to encoding; default 5,000 ms. */
  readonly timeoutMs?: number;
}

interface ArmedCapture {
  readonly counts: boolean;
  readonly generation: number;
  readonly resolve: (capture: WebGpuFrameCaptureForTesting) => void;
  readonly reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout> | undefined;
  handed: boolean;
  /** Set once the captured frame is counted; 0 until then. */
  framesSubmitted: number;
  /** The surface DPR when the capture was encoded. */
  devicePixelRatio: number;
}

export interface WebGpuFrameMeasurements {
  readonly active: boolean;
  readonly capacity: number;
  readonly encodeAndSubmitMs: readonly number[];
  readonly frameIntervalsMs: readonly number[];
  readonly droppedSamples: Readonly<{
    encodeAndSubmitMs: number;
    frameIntervalsMs: number;
  }>;
  readonly startedAtMs?: number;
  readonly endedAtMs?: number;
}

const DEFAULT_MEASUREMENT_CAPACITY = 4096;
/**
 * E30 contract, section 3: while frame measurement is active, the parts of a primitive frame are
 * User Timing measures, read by the bench and the E26 harness. `vs-gpu` (submit to
 * `onSubmittedWorkDone`, a proxy of GPU time) is taken for every eighth submitted frame. Not
 * exported: the names are the bench's contract, not a root export member (E30-Q1 (a)).
 */
const E30_FRAME_MEASURES = Object.freeze({
  prepare: 'vs-prepare',
  submit: 'vs-submit',
  acknowledge: 'vs-acknowledge',
  gpu: 'vs-gpu',
} as const);
const E30_GPU_MEASURE_EVERY = 8;

function frameMeasure(name: string, start: number, end: number): void {
  try {
    globalThis.performance?.measure(name, { start, end });
  } catch {
    // A host without User Timing, or a clock outside its timebase: the bench records the
    // measure as missing.
  }
}
const DEFAULT_CAPTURE_TIMEOUT_MS = 5000;
/** E10 contract, section 3.2: the canvas usage that a frame capture needs. */
const CAPTURE_CANVAS_USAGE = 0x10 | 0x01;
const COPY_SOURCE_USAGE = 0x01;
/**
 * V35-K4 (amending E10 section 3.2): under blend 'v0' the canvas is configured with
 * TEXTURE_BINDING as well, so a 1x main pass's backdrop snapshot can read it.
 */
const TEXTURE_BINDING_USAGE = 0x04;
const RENDER_ATTACHMENT_USAGE = 0x10;
/** A packet carries at most this many path mesh failure notices (P3 V3 contract, section h). */
const NOTICES_PER_PACKET = 32;

/** An array check that does not narrow a typed value to any[]. */
function isList(value: unknown): boolean {
  return Array.isArray(value);
}

/** A test hook's creation failure carries its section 3.2 context (E10 contract). */
function hookErrorContext(error: unknown): DiagnosticContext {
  return error instanceof TestHookCreationError
    ? Object.freeze({ ...error.context })
    : errorContext(error);
}

function errorContext(error: unknown): DiagnosticContext {
  if (error instanceof Error) {
    return Object.freeze({ errorName: error.name, errorMessage: error.message });
  }
  return Object.freeze({ errorMessage: String(error) });
}

export class WebGpuBackend implements RendererLifecycle<WebGpuSurface>, RendererInvalidationTarget {
  readonly #diagnostics: DiagnosticChannel;
  readonly #platform: WebGpuPlatform;
  readonly #resources = new ResourceAccounting();
  readonly #scheduler: FrameScheduler;
  readonly #now: () => number;
  readonly #foundationFixture: FoundationFixture | undefined;
  #primitiveFrameSource: PrimitiveFrameSource | undefined;
  /** P3 V3 section f: read once when the source is attached, before any device exists. */
  #meshPipelineRequired = false;
  /** P4 contract, U3: read once at attach, like the mesh flag. */
  #clipPipelineRequired = false;
  /** E23 contract, U3: read once at attach, like the clip flag. */
  #paintPipelineRequired = false;
  /** E25 contract, U3: the attached source draws isolated container opacity. */
  #layerPipelineRequired = false;
  /** E28 contract, U3: the attached source draws text through the glyph atlas. */
  #textPipelineRequired = false;
  #effectPipelineRequired = false;
  /** V35-K2: the attached source draws blend modes (`blend: 'v0'`). */
  #blendPipelineRequired = false;
  /**
   * V-36 section 5.2: the attached source draws background blur (`effects: 'v1'`), which needs
   * V-35's snapshot pipeline and the main attachment's TEXTURE_BINDING as `blend: 'v0'` does.
   */
  #backdropSnapshotRequired = false;
  /** V35-K7: whether the canvas was configured with TEXTURE_BINDING (or its usage is unknown). */
  #canvasReadable = false;
  /** E28-D1: the generation that last reported `render.text-unavailable`. */
  #textUnavailableGeneration = 0;
  #primitiveMode = false;
  #primitiveCreation: WebGpuPrimitiveSceneCreationPort | undefined;
  #primitiveScene: WebGpuPrimitiveScenePort | undefined;
  /** What the statistics have counted of the current scene (V-64: its groups settle later). */
  #scenePipelineTotals = { modules: 0, pipelines: 0 };
  /** V-64 contract, V64-K3: a frame was not submitted because a pipeline group is pending. */
  #frameHeld = false;
  /** V135-K4: the generation whose failed paint set has been reported. */
  #layerPaintReported = 0;
  #capabilityResult: RendererCapabilityResult | undefined;
  #canvas: HTMLCanvasElement | undefined;
  #context: WebGpuCanvasContextPort | undefined;
  #device: WebGpuDevicePort | undefined;
  #deviceErrorSubscription: Disposable | undefined;
  #experiment: FoundationExperiment | undefined;
  #foundationCreation: WebGpuFoundationSceneCreationPort | undefined;
  #foundationBinding: FoundationBindingSource | undefined;
  #pendingAttemptRelease: (() => void) | undefined;
  #scene: WebGpuFoundationScenePort | undefined;
  #invalidationsRequested = 0;
  #framesSubmitted = 0;
  #framesPresented = 0;
  #shaderModulesCreated = 0;
  #pipelinesCreated = 0;
  #recoveryAttempts = 0;
  #staleGenerationSubmissions = 0;
  #measurementActive = false;
  #gpuMeasureCount = 0;
  /** Advances on every start, stop and reset of frame measurement (E30-U1a). */
  #measurementWindow = 0;
  #measurementCapacity = DEFAULT_MEASUREMENT_CAPACITY;
  #measurementStartedAtMs: number | undefined;
  #measurementEndedAtMs: number | undefined;
  #encodeAndSubmitMs: number[] = [];
  #frameIntervalsMs: number[] = [];
  #droppedEncodeAndSubmitSamples = 0;
  #droppedFrameIntervalSamples = 0;
  #lastFrameTimestampMs: number | undefined;
  #generation = 0;
  #initialization: Promise<RendererCapabilityResult> | undefined;
  #terminalRecoveryResult: RendererCapabilityResult | undefined;
  #operationToken = 0;
  #presentationFormat: string | undefined;
  #state: RendererLifecycleState = 'idle';
  #surfaceRevision = 0;
  #surfaceSize: RendererSurfaceSize | undefined;
  readonly #sampleCountForTesting: 1 | 4 | undefined;
  readonly #frameCapture: boolean;
  readonly #countPass: boolean;
  readonly #layerTileSizeForTesting: number | undefined;
  readonly #effectContentForTesting: boolean;
  #capture: ArmedCapture | undefined;

  constructor(options: WebGpuBackendOptions = {}) {
    if (
      options.foundationFixture !== undefined &&
      options.foundationFixture !== 'camera-triangle-v1'
    ) {
      throw new RangeError(`Unsupported foundation fixture: ${String(options.foundationFixture)}.`);
    }
    this.#diagnostics = new DiagnosticChannel(
      options.clock === undefined ? {} : { clock: options.clock },
    );
    this.#platform = options.platform ?? createBrowserWebGpuPlatform();
    this.#foundationFixture = options.foundationFixture;
    this.#now = options.now ?? (() => performance.now());
    const forced = options.sampleCountForTesting;
    if (forced !== undefined && forced !== 1 && forced !== 4) {
      throw new RangeError('sampleCountForTesting must be 1 or 4.');
    }
    this.#sampleCountForTesting = forced;
    this.#frameCapture = options.frameCaptureForTesting === true;
    this.#countPass = options.countPassForTesting === true;
    if (this.#countPass && !this.#frameCapture) {
      throw new RangeError('countPassForTesting needs frameCaptureForTesting.');
    }
    const tileSize = options.layerTileSizeForTesting;
    if (
      tileSize !== undefined &&
      !(Number.isSafeInteger(tileSize) && tileSize > 0 && tileSize % 2 === 0)
    ) {
      throw new RangeError('layerTileSizeForTesting must be a positive even integer.');
    }
    this.#layerTileSizeForTesting = tileSize;
    this.#effectContentForTesting = options.effectContentForTesting === true;
    this.#scheduler = new FrameScheduler({
      ...(options.animationFrameClock === undefined ? {} : { clock: options.animationFrameClock }),
      render: (timestampMs) => this.#render(timestampMs),
    });
  }

  get state(): RendererLifecycleState {
    return this.#state;
  }

  get generation(): number {
    return this.#generation;
  }

  get capabilityResult(): RendererCapabilityResult | undefined {
    return this.#capabilityResult;
  }

  get presentationFormat(): string | undefined {
    return this.#presentationFormat;
  }

  get surfaceRevision(): number {
    return this.#surfaceRevision;
  }

  get surfaceSize(): RendererSurfaceSize | undefined {
    return this.#surfaceSize;
  }

  getFoundationExperimentSnapshot(): FoundationExperimentSnapshot | undefined {
    return this.#experiment?.snapshot();
  }

  subscribeDiagnostics(listener: DiagnosticListener): Disposable {
    return this.#diagnostics.subscribe(listener);
  }

  attachPrimitiveFrameSource(source: PrimitiveFrameSource): Disposable {
    if (this.#state !== 'idle') {
      throw new Error('A primitive frame source must be attached before initialization.');
    }
    if (this.#primitiveFrameSource !== undefined) {
      throw new Error('A primitive frame source is already attached.');
    }
    this.#primitiveFrameSource = source;
    this.#meshPipelineRequired = source.requiresMeshPipeline === true;
    this.#clipPipelineRequired = source.requiresClipPipeline === true;
    this.#paintPipelineRequired = source.requiresPaintPipeline === true;
    this.#layerPipelineRequired = source.requiresLayerPipeline === true;
    this.#textPipelineRequired = source.requiresTextPipeline === true;
    this.#effectPipelineRequired = source.requiresEffectPipeline === true;
    this.#blendPipelineRequired = source.requiresBlendPipeline === true;
    this.#backdropSnapshotRequired = source.requiresBackdropSnapshot === true;
    let disposed = false;
    return {
      get disposed() {
        return disposed;
      },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        if (this.#primitiveFrameSource === source) {
          this.#primitiveFrameSource = undefined;
          this.#meshPipelineRequired = false;
          this.#clipPipelineRequired = false;
          this.#paintPipelineRequired = false;
          this.#layerPipelineRequired = false;
          this.#textPipelineRequired = false;
          this.#effectPipelineRequired = false;
          this.#blendPipelineRequired = false;
          this.#backdropSnapshotRequired = false;
        }
      },
    };
  }

  initialize(surface: WebGpuSurface): Promise<RendererCapabilityResult> {
    if (this.#state === 'disposed') {
      return Promise.resolve(
        this.#failure(
          DIAGNOSTIC_CODES.INITIALIZATION_AFTER_DISPOSE,
          'Initialization was requested after disposal.',
          'error',
          this.#generation,
        ),
      );
    }
    if (this.#state === 'ready' && this.#capabilityResult) {
      return Promise.resolve(this.#capabilityResult);
    }
    if (this.#terminalRecoveryResult) {
      return Promise.resolve(this.#terminalRecoveryResult);
    }
    if (this.#initialization) {
      return this.#initialization;
    }

    this.#state = 'initializing';
    this.#primitiveMode = this.#primitiveFrameSource !== undefined;
    const token = ++this.#operationToken;
    const generation = this.#generation + 1;
    const initialization = this.#initializeAttempt(surface, token, generation);
    this.#initialization = initialization;
    void initialization.then(() => {
      if (this.#initialization === initialization) {
        this.#initialization = undefined;
      }
    });
    return initialization;
  }

  resize(cssSize: PixelSize, devicePixelRatio: number): RendererSurfaceSize {
    if (this.#state !== 'ready' || !this.#canvas || !this.#surfaceSize) {
      throw new Error('The backend must be ready before resize.');
    }

    const maxDimension = this.#capabilityResult?.supported
      ? this.#capabilityResult.capabilities.limits.maxTextureDimension2D
      : undefined;
    if (maxDimension === undefined) {
      throw new Error('The device did not report maxTextureDimension2D.');
    }

    const previousRevision = this.#surfaceRevision;
    const size = this.#applySurfaceSize(this.#canvas, cssSize, devicePixelRatio, maxDimension);
    if (this.#surfaceRevision !== previousRevision) {
      this.#resizeScene(size.physical);
      this.invalidate({ reason: 'resize', sourceRevision: this.#surfaceRevision });
    }
    return size;
  }

  invalidate(invalidation: RendererInvalidation): void {
    void invalidation;
    if (this.#state !== 'ready') {
      return;
    }
    this.#invalidationsRequested += 1;
    this.#scheduler.invalidate();
  }

  setMode(mode: RendererMode): void {
    this.#scheduler.setMode(mode);
  }

  triggerValidationErrorForTesting(): void {
    if (this.#state !== 'ready' || !this.#device) {
      throw new Error('The backend must be ready before triggering a validation error.');
    }
    this.#device.triggerValidationErrorForTesting();
  }

  /**
   * @internal Tests only (P4 contract, U4 Mask cache): the current generation's mask passes so
   * far; 0 without a primitive scene or the clip pipeline.
   */
  getMaskPassesForTesting(): number {
    return this.#primitiveScene?.maskPasses ?? 0;
  }

  /**
   * @internal Tests only (E25 contract, section 4, Lifetime): the current generation's layer
   * passes so far, one per layer; 0 without a primitive scene or the layer pipeline.
   */
  getLayerPassesForTesting(): number {
    return this.#primitiveScene?.layerPasses ?? 0;
  }

  /**
   * @internal Tests only (E41 U5): the current generation's effect roots drawn with their
   * effects so far, one per root and frame; 0 without the effect pipeline.
   */
  getEffectPassesForTesting(): number {
    return this.#primitiveScene?.effectPasses ?? 0;
  }

  /**
   * @internal Tests only (V35-A07): the current generation's backdrop splits so far, one per
   * end-and-resume of a pass around a snapshot; 0 without the blend pipeline.
   */
  getBlendSplitsForTesting(): number {
    return this.#primitiveScene?.blendSplits ?? 0;
  }

  /**
   * @internal Tests only (V35-A05): the current generation's blend composite draws so far, per
   * variant (plain, clip and their shifted forms); zeros without the blend pipeline.
   */
  getBlendCompositeDrawsForTesting(): Readonly<
    Record<'plain' | 'clip' | 'shifted' | 'clip-shifted', number>
  > {
    return (
      this.#primitiveScene?.blendCompositeDrawsForTesting?.() ??
      Object.freeze({ plain: 0, clip: 0, shifted: 0, 'clip-shifted': 0 })
    );
  }

  /**
   * V35-K7: whether this generation draws blend roots with their mode; false before
   * initialization, for a source that does not ask for them, while the blend pipelines are still
   * being created (V64-K4; frames that need them wait), when they are unavailable, or when the
   * canvas could not be configured to be read at 1x.
   */
  get blendPipelineAvailable(): boolean {
    const scene = this.#primitiveScene;
    return (
      this.#blendPipelineRequired &&
      scene?.blendPipelineAvailable === true &&
      (scene.sampleCount === 4 || this.#canvasReadable)
    );
  }

  /**
   * @internal Tests only (V-36 section 5.4): the current generation's drawn effect roots whose
   * background blur was not drawn, one per root and frame.
   */
  getBackgroundBlurSkippedForTesting(): number {
    return this.#primitiveScene?.backgroundBlurSkipped ?? 0;
  }

  /**
   * E41 section 5.3: whether this generation draws effects; false before initialization, for a
   * source that does not ask for them, while the effect pipelines are still being created
   * (V64-K4; frames that need them wait), or when they are unavailable.
   */
  get effectPipelineAvailable(): boolean {
    return this.#primitiveScene?.effectPipelineAvailable === true;
  }

  destroyDeviceForTesting(): void {
    if (this.#state !== 'ready' || !this.#device) {
      throw new Error('The backend must be ready before destroying the device.');
    }
    this.#device.destroy();
  }

  /**
   * @internal Tests only (E10 contract, section 4): arms one capture and invalidates. The next
   * render copies the presented texture, and with counts the count pass, in its own submission.
   */
  captureFrameForTesting(
    options: WebGpuFrameCaptureOptionsForTesting = {},
  ): Promise<WebGpuFrameCaptureForTesting> {
    const counts = options.counts === true;
    const fail = (code: string, detail: string) =>
      Promise.reject<WebGpuFrameCaptureForTesting>(new CaptureError(code, detail));
    if (!this.#frameCapture || (counts && !this.#countPass)) {
      return fail('capture-disabled', 'the backend was created without the capture options');
    }
    if (this.#state === 'disposed') return fail('disposed', 'the backend is disposed');
    if (this.#capture !== undefined) return fail('capture-pending', 'a capture is armed');
    if (this.#state !== 'ready') return fail('not-ready', `the backend is ${this.#state}`);
    if (!this.#primitiveMode) return fail('foundation-mode', 'no primitive scene');
    if (this.#primitiveScene?.captureNextSubmissionForTesting === undefined) {
      return fail('capture-unsupported', 'the scene port cannot capture');
    }
    const timeoutMs = options.timeoutMs ?? DEFAULT_CAPTURE_TIMEOUT_MS;
    return new Promise<WebGpuFrameCaptureForTesting>((resolve, reject) => {
      const armed: ArmedCapture = {
        counts,
        generation: this.#generation,
        resolve,
        reject,
        timer: undefined,
        handed: false,
        framesSubmitted: 0,
        devicePixelRatio: 1,
      };
      armed.timer = setTimeout(
        () =>
          this.#settleCapture(
            armed,
            new CaptureError('timeout', `no render encoded the capture in ${timeoutMs} ms`),
          ),
        timeoutMs,
      );
      this.#capture = armed;
      this.invalidate({ reason: 'scene' });
    });
  }

  #settleCapture(armed: ArmedCapture, result: Error | WebGpuFrameCaptureForTesting): void {
    if (this.#capture !== armed) return;
    this.#capture = undefined;
    if (armed.timer !== undefined) clearTimeout(armed.timer);
    if (result instanceof Error) armed.reject(result);
    else armed.resolve(result);
  }

  waitForSubmittedWork(): Promise<void> {
    if (this.#state !== 'ready' || !this.#device) {
      return Promise.reject(new Error('The backend must be ready before waiting for GPU work.'));
    }
    return this.#device.waitForSubmittedWork();
  }

  startFrameMeasurements(capacity = DEFAULT_MEASUREMENT_CAPACITY): void {
    if (!Number.isSafeInteger(capacity) || capacity <= 0) {
      throw new RangeError('Measurement capacity must be a positive safe integer.');
    }
    this.#resetFrameMeasurementState();
    this.#measurementCapacity = capacity;
    this.#measurementActive = true;
    this.#measurementStartedAtMs = this.#now();
  }

  stopFrameMeasurements(): WebGpuFrameMeasurements {
    if (this.#measurementActive) {
      this.#measurementActive = false;
      this.#measurementEndedAtMs = this.#now();
      this.#lastFrameTimestampMs = undefined;
    }
    return this.getFrameMeasurements();
  }

  resetFrameMeasurements(): void {
    this.#resetFrameMeasurementState();
  }

  #resetFrameMeasurementState(): void {
    this.#measurementActive = false;
    this.#measurementWindow += 1;
    this.#gpuMeasureCount = 0;
    this.#measurementCapacity = DEFAULT_MEASUREMENT_CAPACITY;
    this.#measurementStartedAtMs = undefined;
    this.#measurementEndedAtMs = undefined;
    this.#encodeAndSubmitMs = [];
    this.#frameIntervalsMs = [];
    this.#droppedEncodeAndSubmitSamples = 0;
    this.#droppedFrameIntervalSamples = 0;
    this.#lastFrameTimestampMs = undefined;
  }

  getFrameMeasurements(): WebGpuFrameMeasurements {
    return Object.freeze({
      active: this.#measurementActive,
      capacity: this.#measurementCapacity,
      encodeAndSubmitMs: Object.freeze([...this.#encodeAndSubmitMs]),
      frameIntervalsMs: Object.freeze([...this.#frameIntervalsMs]),
      droppedSamples: Object.freeze({
        encodeAndSubmitMs: this.#droppedEncodeAndSubmitSamples,
        frameIntervalsMs: this.#droppedFrameIntervalSamples,
      }),
      ...(this.#measurementStartedAtMs === undefined
        ? {}
        : { startedAtMs: this.#measurementStartedAtMs }),
      ...(this.#measurementEndedAtMs === undefined
        ? {}
        : { endedAtMs: this.#measurementEndedAtMs }),
    });
  }

  getStatistics(): RendererStatistics {
    return Object.freeze({
      lifecycle: this.#state,
      generation: this.#generation,
      mode: this.#scheduler.mode,
      invalidationsRequested: this.#invalidationsRequested,
      framesSubmitted: this.#framesSubmitted,
      framesPresented: this.#framesPresented,
      pendingFrameCallbacks: this.#scheduler.pendingCallbacks,
      recoveryAttempts: this.#recoveryAttempts,
      staleGenerationSubmissions: this.#staleGenerationSubmissions,
      diagnosticListeners: this.#diagnostics.listenerCount,
      deviceListeners: this.#deviceErrorSubscription?.disposed === false ? 2 : 0,
      shaderModulesCreated: this.#shaderModulesCreated,
      pipelinesCreated: this.#pipelinesCreated,
      resources: this.#resources.snapshot(),
    });
  }

  dispose(): void {
    if (this.#state === 'disposed') {
      return;
    }

    this.#operationToken += 1;
    this.#state = 'disposed';
    this.#scheduler.dispose();

    const pendingAttemptRelease = this.#pendingAttemptRelease;
    this.#pendingAttemptRelease = undefined;
    pendingAttemptRelease?.();
    this.#releaseDeviceGeneration(true);
    this.#experiment?.dispose();

    this.#context = undefined;
    this.#canvas = undefined;
    this.#surfaceSize = undefined;
    this.#presentationFormat = undefined;
    this.#capabilityResult = undefined;
    this.#primitiveFrameSource = undefined;
    this.#resetFrameMeasurementState();
    this.#resources.clear();
    this.#emit(
      DIAGNOSTIC_CODES.DISPOSAL_COMPLETED,
      'WebGPU backend disposal completed.',
      'info',
      this.#generation,
    );
    this.#diagnostics.clear();
  }

  async #initializeAttempt(
    surface: WebGpuSurface,
    token: number,
    generation: number,
    scheduleInitialFrame = true,
  ): Promise<RendererCapabilityResult> {
    if (!this.#platform.secureContext) {
      return this.#unsupported(
        DIAGNOSTIC_CODES.INSECURE_CONTEXT,
        'WebGPU requires a secure context.',
        token,
        generation,
      );
    }
    if (!this.#platform.apiAvailable) {
      return this.#unsupported(
        DIAGNOSTIC_CODES.API_UNAVAILABLE,
        'The WebGPU API is unavailable.',
        token,
        generation,
      );
    }

    let context: WebGpuCanvasContextPort | null;
    try {
      context = this.#platform.getCanvasContext(surface.canvas);
    } catch (error: unknown) {
      return this.#failed(
        DIAGNOSTIC_CODES.SURFACE_CONFIGURATION_FAILED,
        'The canvas context request failed.',
        token,
        generation,
        errorContext(error),
      );
    }
    if (!context) {
      return this.#unsupported(
        DIAGNOSTIC_CODES.CANVAS_CONTEXT_UNAVAILABLE,
        'The canvas did not provide a WebGPU context.',
        token,
        generation,
      );
    }

    let adapter;
    try {
      adapter = await this.#platform.requestAdapter();
    } catch (error: unknown) {
      return this.#failed(
        DIAGNOSTIC_CODES.ADAPTER_REQUEST_FAILED,
        'The WebGPU adapter request failed.',
        token,
        generation,
        errorContext(error),
      );
    }
    if (!this.#isCurrent(token)) {
      return this.#stale(generation);
    }
    if (!adapter) {
      return this.#unsupported(
        DIAGNOSTIC_CODES.ADAPTER_UNAVAILABLE,
        'No WebGPU adapter is available.',
        token,
        generation,
      );
    }

    let device: WebGpuDevicePort;
    try {
      device = await adapter.requestDevice();
    } catch (error: unknown) {
      return this.#failed(
        DIAGNOSTIC_CODES.DEVICE_REQUEST_FAILED,
        'The WebGPU device request failed.',
        token,
        generation,
        errorContext(error),
      );
    }
    if (!this.#isCurrent(token)) {
      device.destroy();
      return this.#stale(generation);
    }

    const maxTextureDimension2D = device.limits.maxTextureDimension2D;
    if (maxTextureDimension2D === undefined) {
      device.destroy();
      return this.#failed(
        DIAGNOSTIC_CODES.DEVICE_REQUEST_FAILED,
        'The device did not expose maxTextureDimension2D.',
        token,
        generation,
      );
    }

    let creation: WebGpuFoundationSceneCreationPort | undefined;
    let primitiveCreation: WebGpuPrimitiveSceneCreationPort | undefined;
    let binding: FoundationBindingSource | undefined;
    let contextConfigured = false;
    let attemptReleased = false;
    const releaseAttempt = () => {
      if (attemptReleased) return;
      attemptReleased = true;
      const actions: readonly (() => void)[] = [
        () => creation?.dispose(),
        () => primitiveCreation?.dispose(),
        () => binding?.detach(),
        ...(contextConfigured ? [() => context.unconfigure()] : []),
        () => device.destroy(),
      ];
      for (const action of actions) {
        try {
          action();
        } catch (releaseError: unknown) {
          this.#emit(
            DIAGNOSTIC_CODES.DISPOSAL_FAILED,
            'A pending WebGPU initialization resource failed during release.',
            'error',
            generation,
            errorContext(releaseError),
          );
        }
      }
    };
    this.#pendingAttemptRelease = releaseAttempt;

    let format: string;
    try {
      format = this.#platform.getPreferredCanvasFormat();
      this.#applySurfaceSize(
        surface.canvas,
        surface.cssSize,
        surface.devicePixelRatio,
        maxTextureDimension2D,
      );
      contextConfigured = true;
      // V35-K4: blend 'v0' adds TEXTURE_BINDING (the E10 section 3.2 amendment); without it
      // and without a capture the configuration is the same as before (V35-A06). V-36 section
      // 5.2: so does effects 'v1', whose background blur snapshots the main target.
      const blendUsage =
        (this.#blendPipelineRequired || this.#backdropSnapshotRequired) && this.#primitiveMode;
      context.configure({
        device,
        format,
        alphaMode: 'premultiplied',
        ...(blendUsage
          ? {
              usage:
                RENDER_ATTACHMENT_USAGE |
                TEXTURE_BINDING_USAGE |
                (this.#frameCapture ? COPY_SOURCE_USAGE : 0),
            }
          : this.#frameCapture
            ? { usage: CAPTURE_CANVAS_USAGE }
            : {}),
      });
      // V35-K7: a platform that drops the usage draws blend roots as `normal` at 1x.
      this.#canvasReadable =
        blendUsage &&
        (context.configuredUsage === undefined ||
          (context.configuredUsage & TEXTURE_BINDING_USAGE) !== 0);
      // E10 contract, section 3.2: a platform that drops the usage is refused, never copied.
      if (this.#frameCapture && ((context.configuredUsage ?? 0) & COPY_SOURCE_USAGE) === 0) {
        throw new TestHookCreationError('The canvas was configured without COPY_SRC.', {
          captureUsage: 'missing',
        });
      }
    } catch (error: unknown) {
      releaseAttempt();
      if (this.#pendingAttemptRelease === releaseAttempt) this.#pendingAttemptRelease = undefined;
      if (!this.#isCurrent(token)) return this.#stale(generation);
      return this.#failed(
        DIAGNOSTIC_CODES.SURFACE_CONFIGURATION_FAILED,
        'The WebGPU canvas configuration failed.',
        token,
        generation,
        hookErrorContext(error),
      );
    }
    if (!this.#isCurrent(token)) {
      releaseAttempt();
      if (this.#pendingAttemptRelease === releaseAttempt) this.#pendingAttemptRelease = undefined;
      return this.#stale(generation);
    }

    let foundation;
    let primitive: WebGpuPrimitiveSceneResult | undefined;
    try {
      if (!this.#primitiveMode) {
        const experiment =
          this.#experiment ?? new FoundationExperiment(generation, this.#foundationFixture);
        if (this.#experiment === undefined) {
          this.#experiment = experiment;
        }
        const size = this.#surfaceSize;
        if (size === undefined) {
          throw new Error('The foundation surface size is unavailable.');
        }
        binding = experiment.createBinding(generation, size.physical, size.devicePixelRatio);
        creation = device.createFoundationScene(format, binding);
        foundation = await creation.result;
        binding.creationSettled();
      } else {
        if (
          (format !== 'bgra8unorm' && format !== 'rgba8unorm') ||
          device.createPrimitiveScene === undefined
        ) {
          throw new Error('The device cannot create the required primitive scene.');
        }
        const tracker = {
          track: (id: string, descriptor: Parameters<ResourceAccounting['track']>[1]) => {
            this.#resources.track(id, descriptor);
          },
          release: (id: string) => {
            this.#resources.release(id);
          },
        };
        // The mesh pipeline is requested only for a source that sets requiresMeshPipeline.
        const hooks = {
          ...(this.#sampleCountForTesting === undefined
            ? {}
            : { sampleCount: this.#sampleCountForTesting }),
          ...(this.#countPass && this.#meshPipelineRequired ? { countPass: true } : {}),
          ...(this.#layerTileSizeForTesting === undefined || !this.#layerPipelineRequired
            ? {}
            : { layerTileSizeForTesting: this.#layerTileSizeForTesting }),
          ...(this.#effectContentForTesting && this.#effectPipelineRequired
            ? { effectContentForTesting: true }
            : {}),
        };
        // V-64 contract, V64-K1: the frame waits only for the pipelines it draws with. Under a
        // test hook every pipeline comes with the scene, as a hook's checks below need them.
        const staged =
          !this.#hooksSet() &&
          Object.keys(hooks).length === 0 &&
          (this.#clipPipelineRequired ||
            this.#paintPipelineRequired ||
            this.#layerPipelineRequired ||
            this.#textPipelineRequired);
        primitiveCreation =
          this.#meshPipelineRequired ||
          this.#clipPipelineRequired ||
          this.#paintPipelineRequired ||
          this.#layerPipelineRequired ||
          this.#textPipelineRequired ||
          this.#effectPipelineRequired ||
          this.#blendPipelineRequired ||
          this.#backdropSnapshotRequired ||
          Object.keys(hooks).length > 0
            ? device.createPrimitiveScene(context, format, generation, tracker, {
                ...(this.#meshPipelineRequired ? { meshPipeline: true } : {}),
                ...(this.#clipPipelineRequired ? { clipPipeline: true } : {}),
                ...(this.#paintPipelineRequired ? { paintPipeline: true } : {}),
                // V-32 (V32-P1): the source's image port, for the paint variants' textures.
                ...(this.#paintPipelineRequired &&
                this.#primitiveFrameSource?.imageSource !== undefined
                  ? { imageSource: this.#primitiveFrameSource.imageSource }
                  : {}),
                ...(this.#layerPipelineRequired ? { layerPipeline: true } : {}),
                ...(this.#textPipelineRequired ? { textPipeline: true } : {}),
                ...(this.#effectPipelineRequired ? { effectPipeline: true } : {}),
                ...((this.#blendPipelineRequired || this.#backdropSnapshotRequired) &&
                this.#layerPipelineRequired
                  ? { blendPipeline: true }
                  : {}),
                ...(staged
                  ? {
                      onPipelineGroupSettled: (group) => {
                        if (
                          primitive === undefined ||
                          this.#primitiveScene !== primitive.scene ||
                          this.#state !== 'ready' ||
                          this.#generation !== generation
                        ) {
                          return;
                        }
                        this.#pipelineGroupSettled(primitive.scene, group, generation);
                      },
                    }
                  : {}),
                ...hooks,
              })
            : device.createPrimitiveScene(context, format, generation, tracker);
        primitive = await primitiveCreation.result;
        // E10 contract, section 3.2: under a backend hook, a missing mesh path fails the
        // generation instead of drawing primitives only.
        if (
          this.#hooksSet() &&
          this.#meshPipelineRequired &&
          primitive.scene.meshPipelineAvailable !== true
        ) {
          throw new TestHookCreationError('The mesh pipeline is unavailable.', {
            meshPipeline: 'unavailable',
          });
        }
        // P4 contract, U3: likewise for the clip variants; otherwise clipped draws fail closed.
        if (
          this.#hooksSet() &&
          this.#clipPipelineRequired &&
          primitive.scene.clipPipelineAvailable !== true
        ) {
          throw new TestHookCreationError('The clip pipeline is unavailable.', {
            clipPipeline: 'unavailable',
          });
        }
        // E23 contract, U3: likewise for the paint variants; otherwise gradient draws fail closed.
        if (
          this.#hooksSet() &&
          this.#paintPipelineRequired &&
          primitive.scene.paintPipelineAvailable !== true
        ) {
          throw new TestHookCreationError('The paint pipeline is unavailable.', {
            paintPipeline: 'unavailable',
          });
        }
        // E25 contract, U3: likewise for the layer variants; otherwise layer content fails closed.
        if (
          this.#hooksSet() &&
          this.#layerPipelineRequired &&
          primitive.scene.layerPipelineAvailable !== true
        ) {
          throw new TestHookCreationError('The layer pipeline is unavailable.', {
            layerPipeline: 'unavailable',
          });
        }
        // E28 contract, U3: likewise for the text pipelines; otherwise text is not drawn.
        if (
          this.#hooksSet() &&
          this.#textPipelineRequired &&
          primitive.scene.textPipelineAvailable !== true
        ) {
          throw new TestHookCreationError('The text pipeline is unavailable.', {
            textPipeline: 'unavailable',
          });
        }
      }
    } catch (error: unknown) {
      binding?.creationSettled();
      releaseAttempt();
      if (this.#pendingAttemptRelease === releaseAttempt) this.#pendingAttemptRelease = undefined;
      if (!this.#isCurrent(token)) return this.#stale(generation);
      this.#abortExperimentAttempt(generation);
      return this.#failed(
        DIAGNOSTIC_CODES.FOUNDATION_SCENE_FAILED,
        'The WebGPU render scene could not be created.',
        token,
        generation,
        hookErrorContext(error),
      );
    }
    if (!this.#isCurrent(token)) {
      releaseAttempt();
      if (this.#pendingAttemptRelease === releaseAttempt) this.#pendingAttemptRelease = undefined;
      return this.#stale(generation);
    }

    try {
      if (primitive !== undefined) {
        this.#primitiveCreation = primitiveCreation;
        this.#primitiveScene = primitive.scene;
        this.#setPrimitiveTarget(primitive.scene, generation, format);
        this.#frameHeld = false;
        this.#scenePipelineTotals = { modules: 0, pipelines: 0 };
        this.#countPipelines(primitive.scene);
      } else if (foundation !== undefined) {
        this.#foundationCreation = creation;
        this.#scene = foundation.scene;
        this.#foundationBinding = binding;
        this.#resizeScene(this.#surfaceSize?.physical ?? { width: 0, height: 0 });
        this.#shaderModulesCreated += foundation.scene.shaderModulesCreated;
        this.#pipelinesCreated += foundation.scene.pipelinesCreated;
        for (const resource of foundation.scene.staticResources) {
          this.#resources.track(`${generation}/${resource.id}`, resource.descriptor);
        }
      } else {
        throw new Error('Render scene creation returned no scene.');
      }
    } catch (error: unknown) {
      releaseAttempt();
      this.#scene = undefined;
      this.#primitiveScene = undefined;
      if (this.#primitiveCreation === primitiveCreation) this.#primitiveCreation = undefined;
      this.#foundationBinding = undefined;
      if (this.#foundationCreation === creation) this.#foundationCreation = undefined;
      if (this.#pendingAttemptRelease === releaseAttempt) this.#pendingAttemptRelease = undefined;
      if (!this.#isCurrent(token)) return this.#stale(generation);
      this.#abortExperimentAttempt(generation);
      this.#resources.clear();
      return this.#failed(
        DIAGNOSTIC_CODES.ALLOCATION_FAILED,
        'The WebGPU foundation resources could not be allocated.',
        token,
        generation,
        errorContext(error),
      );
    }
    const fellBackFrom4x = foundation?.fellBackFrom4x ?? primitive?.fellBackFrom4x ?? false;
    if (fellBackFrom4x) {
      this.#emit(
        DIAGNOSTIC_CODES.MSAA_FALLBACK,
        '4x MSAA was unavailable; the render scene uses 1x sampling.',
        'warning',
        generation,
        Object.freeze({ requestedSampleCount: 4, selectedSampleCount: 1 }),
      );
      if (!this.#isCurrent(token)) {
        releaseAttempt();
        if (this.#pendingAttemptRelease === releaseAttempt) {
          this.#pendingAttemptRelease = undefined;
        }
        return this.#stale(generation);
      }
    }

    if (
      primitive !== undefined &&
      this.#meshPipelineRequired &&
      primitive.scene.meshPipelineAvailable !== true
    ) {
      // P3 V3 section f: once per generation, outside the notice queue and its caps.
      this.#diagnostics.emit(
        pathMeshNoticeDiagnostic(
          Object.freeze({
            nodeId: null,
            failureScope: 'renderer',
            failureCode: 'mesh-pipeline-unavailable',
            toleranceExponent: null,
            // B2 stroke contract, section 9.8: this renderer-wide code carries no paint.
            paint: null,
          }),
          generation,
        ),
      );
      if (!this.#isCurrent(token)) {
        releaseAttempt();
        if (this.#pendingAttemptRelease === releaseAttempt) {
          this.#pendingAttemptRelease = undefined;
        }
        return this.#stale(generation);
      }
    }

    // V-64 contract, V64-K4: a group a staged creation has not settled is reported when it is.
    for (const group of DEFERRED_PIPELINE_GROUPS) {
      if (primitive === undefined || primitive.scene.pendingPipelineGroups?.has(group)) continue;
      if (!this.#reportGroupUnavailable(primitive.scene, group, generation)) continue;
      if (!this.#isCurrent(token)) {
        releaseAttempt();
        if (this.#pendingAttemptRelease === releaseAttempt) {
          this.#pendingAttemptRelease = undefined;
        }
        return this.#stale(generation);
      }
    }

    const capabilities: RendererCapabilities = Object.freeze({
      backend: 'webgpu',
      adapter: Object.freeze({ ...adapter.info }),
      selectedFeatures: Object.freeze([...device.features]),
      limits: Object.freeze({ ...device.limits }),
      sampleCount: primitive?.scene.sampleCount ?? foundation?.scene.sampleCount ?? 1,
    });
    const result: RendererCapabilityResult = Object.freeze({ supported: true, capabilities });

    if (this.#pendingAttemptRelease === releaseAttempt) this.#pendingAttemptRelease = undefined;
    this.#canvas = surface.canvas;
    this.#context = context;
    this.#device = device;
    this.#generation = generation;
    this.#presentationFormat = format;
    this.#capabilityResult = result;
    this.#state = 'ready';
    this.#attachDeviceObservers(device, generation);
    if (scheduleInitialFrame) {
      this.invalidate({ reason: 'initialization' });
    }
    return result;
  }

  /**
   * Reports, once per generation, a pipeline group the source asked for and the scene came up
   * without; true when it did. A backend test hook has already failed the generation instead.
   * The layer, effect and blend groups have no diagnostic (their contracts' fallbacks apply).
   */
  #reportGroupUnavailable(
    scene: WebGpuPrimitiveScenePort,
    group: DeferredPipelineGroup,
    generation: number,
  ): boolean {
    if (group === 'clip' && this.#clipPipelineRequired && scene.clipPipelineAvailable !== true) {
      // E22-K4: the source's clipped draws are not drawn (P4 U3, fail closed).
      this.#emit(
        DIAGNOSTIC_CODES.CLIP_UNAVAILABLE,
        'The clip pipelines are unavailable; clipped and masked content is not drawn.',
        'warning',
        generation,
      );
      return true;
    }
    if (group === 'paint' && this.#paintPipelineRequired && scene.paintPipelineAvailable !== true) {
      // E23 contract, section 5 (the E22-K4 rule): gradient draws are not drawn (fail closed).
      this.#emit(
        DIAGNOSTIC_CODES.PAINT_UNAVAILABLE,
        'The paint pipelines are unavailable; content with a gradient paint is not drawn.',
        'warning',
        generation,
      );
      return true;
    }
    if (
      (group === 'layer-paint' || group === 'effect-paint') &&
      scene.layerPaintFailed === true &&
      this.#layerPaintReported !== generation
    ) {
      // V135-K4: once per generation, whether one set or both fail.
      this.#layerPaintReported = generation;
      this.#emit(
        DIAGNOSTIC_CODES.PAINT_UNAVAILABLE,
        'Paint pipelines are unavailable; gradients and images in layers are not drawn.',
        'warning',
        generation,
      );
      return true;
    }
    if (group === 'text' && this.#textPipelineRequired && scene.textPipelineAvailable !== true) {
      // E28-D1: the source's text is not drawn (fail closed).
      this.#emitTextUnavailable('pipeline', generation);
      return true;
    }
    return false;
  }

  /** V-64 contract, V64-K3 and K4: a group of the current scene settled after `ready`. */
  #pipelineGroupSettled(
    scene: WebGpuPrimitiveScenePort,
    group: DeferredPipelineGroup,
    generation: number,
  ): void {
    this.#countPipelines(scene);
    // Cleared first: a diagnostic listener may dispose the backend or render.
    const held = this.#frameHeld;
    this.#frameHeld = false;
    this.#reportGroupUnavailable(scene, group, generation);
    if (held) this.invalidate({ reason: 'initialization' });
  }

  /** Adds what the scene has created since the last call to the statistics. */
  #countPipelines(scene: WebGpuPrimitiveScenePort): void {
    const { shaderModulesCreated: modules, pipelinesCreated: pipelines } = scene;
    this.#shaderModulesCreated += modules - this.#scenePipelineTotals.modules;
    this.#pipelinesCreated += pipelines - this.#scenePipelineTotals.pipelines;
    this.#scenePipelineTotals = { modules, pipelines };
  }

  #attachDeviceObservers(device: WebGpuDevicePort, generation: number): void {
    this.#deviceErrorSubscription?.dispose();
    this.#deviceErrorSubscription = device.subscribeErrors((error) =>
      this.#handleDeviceError(device, generation, error),
    );
    void device.lost.then((loss) => this.#handleDeviceLoss(device, generation, loss));
  }

  #handleDeviceError(device: WebGpuDevicePort, generation: number, error: WebGpuDeviceError): void {
    if (this.#state !== 'ready' || this.#device !== device || this.#generation !== generation) {
      return;
    }
    const code =
      error.type === 'validation'
        ? DIAGNOSTIC_CODES.VALIDATION_ERROR
        : error.type === 'out-of-memory'
          ? DIAGNOSTIC_CODES.OUT_OF_MEMORY
          : DIAGNOSTIC_CODES.RENDER_SUBMISSION_FAILED;
    this.#emit(code, 'An uncaptured WebGPU device error occurred.', 'error', generation, {
      errorType: error.type,
      errorMessage: error.message,
    });
  }

  async #handleDeviceLoss(
    device: WebGpuDevicePort,
    lostGeneration: number,
    loss: WebGpuDeviceLoss,
  ): Promise<void> {
    if (this.#state !== 'ready' || this.#device !== device || this.#generation !== lostGeneration) {
      return;
    }

    this.#scheduler.setActive(false);
    this.#state = 'lost';
    const token = ++this.#operationToken;
    let resolveRecovery!: (result: RendererCapabilityResult) => void;
    const recovery = new Promise<RendererCapabilityResult>((resolve) => {
      resolveRecovery = resolve;
    });
    this.#initialization = recovery;
    const canvas = this.#canvas;
    const surfaceSize = this.#surfaceSize;
    this.#emit(
      DIAGNOSTIC_CODES.DEVICE_LOST,
      'The active WebGPU device was lost.',
      'error',
      lostGeneration,
      { reason: loss.reason, message: loss.message },
    );

    if (!this.#isCurrent(token)) {
      resolveRecovery(this.#stale(lostGeneration + 1));
      if (this.#initialization === recovery) this.#initialization = undefined;
      return;
    }

    this.#releaseDeviceGeneration(false);
    if (!this.#isCurrent(token)) {
      resolveRecovery(this.#stale(lostGeneration + 1));
      if (this.#initialization === recovery) this.#initialization = undefined;
      return;
    }
    if (!canvas || !surfaceSize) {
      this.#state = 'failed';
      const diagnostic = this.#emit(
        DIAGNOSTIC_CODES.RECOVERY_FAILED,
        'WebGPU device recovery failed because the surface was unavailable.',
        'error',
        lostGeneration + 1,
      );
      const result = Object.freeze({ supported: false as const, diagnostic });
      if (!this.#isCurrent(token)) {
        resolveRecovery(this.#stale(lostGeneration + 1));
        if (this.#initialization === recovery) this.#initialization = undefined;
        return;
      }
      this.#terminalRecoveryResult = result;
      resolveRecovery(result);
      if (this.#initialization === recovery) this.#initialization = undefined;
      return;
    }

    const recoveryGeneration = lostGeneration + 1;
    try {
      this.#experiment?.advanceGeneration(recoveryGeneration);
    } catch (error: unknown) {
      this.#state = 'failed';
      const diagnostic = this.#emit(
        DIAGNOSTIC_CODES.RECOVERY_FAILED,
        'WebGPU device recovery could not advance foundation ownership.',
        'error',
        recoveryGeneration,
        errorContext(error),
      );
      const result = Object.freeze({ supported: false as const, diagnostic });
      if (!this.#isCurrent(token)) {
        resolveRecovery(this.#stale(recoveryGeneration));
        if (this.#initialization === recovery) this.#initialization = undefined;
        return;
      }
      this.#terminalRecoveryResult = result;
      resolveRecovery(result);
      if (this.#initialization === recovery) this.#initialization = undefined;
      return;
    }
    this.#generation = recoveryGeneration;
    this.#state = 'recovering';
    this.#recoveryAttempts += 1;
    this.#emit(
      DIAGNOSTIC_CODES.RECOVERY_STARTED,
      'WebGPU device recovery started.',
      'info',
      recoveryGeneration,
      { lostGeneration },
    );

    if (!this.#isCurrent(token)) {
      resolveRecovery(this.#stale(recoveryGeneration));
      if (this.#initialization === recovery) this.#initialization = undefined;
      return;
    }

    const attempt = this.#initializeAttempt(
      {
        canvas,
        cssSize: surfaceSize.css,
        devicePixelRatio: surfaceSize.devicePixelRatio,
      },
      token,
      recoveryGeneration,
      false,
    );
    const result = await attempt;
    if (!this.#isCurrent(token)) {
      resolveRecovery(result);
      if (this.#initialization === recovery) this.#initialization = undefined;
      return;
    }
    if (!result.supported || !this.#isReady()) {
      this.#state = 'failed';
      this.#emit(
        DIAGNOSTIC_CODES.RECOVERY_FAILED,
        'WebGPU device recovery failed.',
        'error',
        recoveryGeneration,
        result.supported ? undefined : { diagnosticCode: result.diagnostic.code },
      );
      this.#terminalRecoveryResult = result;
      resolveRecovery(result);
      if (this.#initialization === recovery) this.#initialization = undefined;
      return;
    }

    this.#scheduler.setActive(true);
    this.#emit(
      DIAGNOSTIC_CODES.RECOVERY_SUCCEEDED,
      'WebGPU device recovery succeeded.',
      'info',
      recoveryGeneration,
      { lostGeneration },
    );
    this.invalidate({ reason: 'recovery' });
    resolveRecovery(result);
    if (this.#initialization === recovery) this.#initialization = undefined;
  }

  #abortExperimentAttempt(generation: number): void {
    const experiment = this.#experiment;
    if (experiment === undefined || this.#state === 'disposed') return;
    try {
      experiment.abortAttempt(generation);
    } catch (error: unknown) {
      this.#emit(
        DIAGNOSTIC_CODES.DISPOSAL_FAILED,
        'An aborted foundation attempt could not reset its device-local cache.',
        'error',
        generation,
        errorContext(error),
      );
    }
  }

  #releaseDeviceGeneration(destroyDevice: boolean): void {
    this.#deviceErrorSubscription?.dispose();
    this.#deviceErrorSubscription = undefined;
    const creation = this.#foundationCreation;
    const primitiveCreation = this.#primitiveCreation;
    const scene = this.#scene;
    const primitiveScene = this.#primitiveScene;
    const binding = this.#foundationBinding;
    this.#foundationCreation = undefined;
    this.#primitiveCreation = undefined;
    this.#scene = undefined;
    this.#primitiveScene = undefined;
    this.#foundationBinding = undefined;
    const actions: readonly (() => void)[] = [
      () => (creation === undefined ? scene?.dispose() : creation.dispose()),
      () =>
        primitiveCreation === undefined ? primitiveScene?.dispose() : primitiveCreation.dispose(),
      () => binding?.detach(),
      () => this.#context?.unconfigure(),
      ...(destroyDevice ? [() => this.#device?.destroy()] : []),
    ];
    for (const action of actions) {
      try {
        action();
      } catch (error: unknown) {
        this.#emit(
          DIAGNOSTIC_CODES.DISPOSAL_FAILED,
          'A WebGPU resource failed during release.',
          'error',
          this.#generation,
          errorContext(error),
        );
      }
    }
    this.#context = undefined;
    this.#device = undefined;
    this.#capabilityResult = undefined;
    this.#presentationFormat = undefined;
    this.#resources.clear();
    // E10 contract, section 4: after the scene released a submitted capture's objects, a capture
    // still pending settles with the reason its generation ended.
    if (this.#capture !== undefined) {
      this.#settleCapture(
        this.#capture,
        this.#state === 'disposed'
          ? new CaptureError('disposed', 'the backend was disposed')
          : new CaptureError('device-lost', 'the generation ended'),
      );
    }
  }

  #isReady(): boolean {
    return this.#state === 'ready';
  }

  #hooksSet(): boolean {
    return this.#sampleCountForTesting !== undefined || this.#frameCapture;
  }

  #render(timestampMs: number): void {
    // E10 contract, section 4: every render after arming settles a capture it did not submit.
    const armed = this.#capture !== undefined && !this.#capture.handed ? this.#capture : undefined;
    if (armed !== undefined && armed.generation !== this.#generation) {
      this.#settleCapture(armed, new CaptureError('device-lost', 'the generation changed'));
      return this.#renderFrame(timestampMs, undefined);
    }
    this.#renderFrame(timestampMs, armed);
    if (armed !== undefined && !armed.handed) {
      this.#settleCapture(armed, new CaptureError('no-submission', 'the render did not submit'));
    }
  }

  #renderFrame(timestampMs: number, armed: ArmedCapture | undefined): void {
    if (
      this.#state !== 'ready' ||
      (!this.#scene && !this.#primitiveScene) ||
      !this.#context ||
      this.#surfaceSize?.suspended !== false
    ) {
      return;
    }

    if (this.#measurementActive) {
      if (this.#lastFrameTimestampMs !== undefined) {
        if (this.#frameIntervalsMs.length < this.#measurementCapacity) {
          this.#frameIntervalsMs.push(timestampMs - this.#lastFrameTimestampMs);
        } else {
          this.#droppedFrameIntervalSamples += 1;
        }
      }
      this.#lastFrameTimestampMs = timestampMs;
    }

    const startedMs = this.#now();
    try {
      if (this.#primitiveScene !== undefined) {
        const scene = this.#primitiveScene;
        const source = this.#primitiveFrameSource;
        const generation = this.#generation;
        if (source === undefined) return;
        const target = this.#primitiveTarget();
        scene.setTarget(target);
        // V-41 contract, V41-R3: the source's clear colour, opaque black when it has none.
        scene.setClearColor?.(source.clearColor ?? { r: 0, g: 0, b: 0, a: 1 });
        let packet;
        const measuring = this.#measurementActive;
        const prepareStart = measuring ? this.#now() : 0;
        try {
          packet = source.prepare(target);
          if (measuring) frameMeasure(E30_FRAME_MEASURES.prepare, prepareStart, this.#now());
        } catch (error: unknown) {
          this.#emit(
            DIAGNOSTIC_CODES.RENDER_SUBMISSION_FAILED,
            'Primitive packet preparation failed.',
            'error',
            this.#generation,
            errorContext(error),
          );
          return;
        }
        if (packet === null) return;
        // P3 V3 section h: notices describe CPU state, so they are emitted right after a
        // non-null prepare, before the generation and submission checks.
        this.#emitPathMeshNotices(packet.mesh?.notices, generation);
        // P4 contract, section 5: budget notices, likewise CPU state.
        if (packet.clipNotices !== undefined && isList(packet.clipNotices)) {
          for (const notice of packet.clipNotices.slice(0, NOTICES_PER_PACKET)) {
            this.#diagnostics.emit(clipResourceLimitDiagnostic(notice, generation));
          }
        }
        // E25 contract, section 5: layer budget notices, likewise CPU state.
        const layerNotices = packet.layers?.notices;
        if (layerNotices !== undefined && isList(layerNotices)) {
          for (const notice of layerNotices.slice(0, NOTICES_PER_PACKET)) {
            this.#diagnostics.emit(layerResourceLimitDiagnostic(notice, generation));
          }
        }
        // E41-S8: effect budget notices, likewise CPU state.
        const effectNotices = packet.layers?.effectNotices;
        if (effectNotices !== undefined && isList(effectNotices)) {
          for (const notice of effectNotices.slice(0, NOTICES_PER_PACKET)) {
            this.#diagnostics.emit(effectResourceLimitDiagnostic(notice, generation));
          }
        }
        // V35-K6: blend resource notices, likewise CPU state.
        const blendNotices = packet.layers?.blendNotices;
        if (blendNotices !== undefined && isList(blendNotices)) {
          for (const notice of blendNotices.slice(0, NOTICES_PER_PACKET)) {
            this.#diagnostics.emit(blendResourceLimitDiagnostic(notice, generation));
          }
        }
        // E28 contract, section 5: E28-D2 and D3, likewise CPU state.
        const textNotices = packet.text?.notices;
        if (textNotices !== undefined && isList(textNotices)) {
          for (const notice of textNotices.slice(0, NOTICES_PER_PACKET)) {
            this.#diagnostics.emit(textNoticeDiagnostic(notice, generation));
          }
        }
        if (
          this.#state !== 'ready' ||
          this.#primitiveScene !== scene ||
          this.#primitiveFrameSource !== source ||
          this.#generation !== generation
        ) {
          return;
        }
        if (armed !== undefined) this.#handCapture(scene, armed);
        const submitStart = measuring ? this.#now() : 0;
        const submission = scene.submitPrimitivePacket(packet);
        if (measuring) {
          const submitEnd = this.#now();
          frameMeasure(E30_FRAME_MEASURES.submit, submitStart, submitEnd);
          if (submission.status === 'submitted' && this.#device !== undefined) {
            if (this.#gpuMeasureCount % E30_GPU_MEASURE_EVERY === 0) {
              // A wait that settles after the window ends, the device changes or a new
              // generation starts is dropped, so the reader never sees it in another window.
              const device = this.#device;
              const window = this.#measurementWindow;
              device.waitForSubmittedWork().then(
                () => {
                  if (
                    this.#measurementActive &&
                    this.#measurementWindow === window &&
                    this.#device === device &&
                    this.#generation === generation
                  ) {
                    frameMeasure(E30_FRAME_MEASURES.gpu, submitEnd, this.#now());
                  }
                },
                () => undefined,
              );
            }
            this.#gpuMeasureCount += 1;
          }
        }
        // V-32 (V32-K3, K5): image notices of the frame's texture store.
        // At most NOTICES_PER_PACKET per frame; the store keeps the rest for the next frame.
        const imageNotices = scene.takeImageNotices?.(NOTICES_PER_PACKET) ?? [];
        if (this.#generation === generation) {
          for (const notice of imageNotices) {
            this.#emit(
              notice.kind === 'unavailable'
                ? DIAGNOSTIC_CODES.IMAGE_UNAVAILABLE
                : DIAGNOSTIC_CODES.IMAGE_RESOURCE_LIMIT,
              notice.kind === 'unavailable'
                ? 'An image could not be obtained; its image paint is not drawn.'
                : 'An image does not fit the image texture budget; its image paint is not drawn.',
              'warning',
              generation,
              Object.freeze({
                image: notice.key,
                ...(notice.reason === undefined ? {} : { reason: notice.reason }),
              }),
            );
          }
        }
        // E28-D1: a page that could not be created leaves text undrawn for the generation.
        if (scene.textPageAllocationFailed === true && this.#generation === generation) {
          this.#emitTextUnavailable('page-allocation', generation);
        }
        if (submission.status !== 'submitted') {
          this.#frameHeld =
            submission.status === 'not-ready' && (scene.pendingPipelineGroups?.size ?? 0) > 0;
          this.#reportPrimitiveSubmission(submission);
          return;
        }
        if (
          this.#state !== 'ready' ||
          this.#primitiveScene !== scene ||
          this.#primitiveFrameSource !== source ||
          this.#generation !== generation
        ) {
          return;
        }
        const acknowledgeStart = measuring ? this.#now() : 0;
        this.#frameHeld = false;
        source.acknowledge(submission.receipt);
        if (measuring) {
          frameMeasure(E30_FRAME_MEASURES.acknowledge, acknowledgeStart, this.#now());
        }
      } else {
        this.#scene?.render(this.#context);
      }
      this.#framesSubmitted += 1;
      this.#framesPresented += 1;
      if (armed?.handed === true) armed.framesSubmitted = this.#framesSubmitted;
      if (this.#measurementActive) {
        if (this.#encodeAndSubmitMs.length < this.#measurementCapacity) {
          this.#encodeAndSubmitMs.push(this.#now() - startedMs);
        } else {
          this.#droppedEncodeAndSubmitSamples += 1;
        }
      }
    } catch (error: unknown) {
      this.#emit(
        DIAGNOSTIC_CODES.RENDER_SUBMISSION_FAILED,
        'The foundation frame submission failed.',
        'error',
        this.#generation,
        errorContext(error),
      );
    }
  }

  #handCapture(scene: WebGpuPrimitiveScenePort, armed: ArmedCapture): void {
    armed.handed = true;
    scene.captureNextSubmissionForTesting!({
      counts: armed.counts,
      encoded: () => {
        if (armed.timer !== undefined) clearTimeout(armed.timer);
        armed.timer = undefined;
        armed.devicePixelRatio = this.#surfaceSize?.devicePixelRatio ?? 1;
      },
      resolve: (capture) => {
        if (capture.generation !== this.#generation || this.#state !== 'ready') {
          this.#settleCapture(armed, new CaptureError('device-lost', 'the generation changed'));
          return;
        }
        if (armed.framesSubmitted === 0) {
          // The submission went through but the render failed before counting the frame.
          this.#settleCapture(
            armed,
            new CaptureError('no-submission', 'the frame was not counted'),
          );
          return;
        }
        this.#settleCapture(
          armed,
          Object.freeze({
            ...capture,
            devicePixelRatio: armed.devicePixelRatio,
            framesSubmitted: armed.framesSubmitted,
          }),
        );
      },
      reject: (error) =>
        this.#settleCapture(
          armed,
          // A scene disposed by a device loss reports the loss.
          this.#state === 'lost' || armed.generation !== this.#generation
            ? new CaptureError('device-lost', error.message)
            : error,
        ),
    });
  }

  /** E28-D1: reported once per renderer generation, whichever reason comes first. */
  #emitTextUnavailable(reason: 'pipeline' | 'page-allocation', generation: number): void {
    if (this.#textUnavailableGeneration === generation) return;
    this.#textUnavailableGeneration = generation;
    this.#emit(
      DIAGNOSTIC_CODES.TEXT_UNAVAILABLE,
      reason === 'pipeline'
        ? 'The text pipelines are unavailable; text is not drawn.'
        : 'A glyph atlas page could not be allocated; text is not drawn.',
      'warning',
      generation,
      Object.freeze({ reason }),
    );
  }

  #emitPathMeshNotices(notices: readonly PathMeshNotice[] | undefined, generation: number): void {
    if (notices === undefined || !isList(notices)) return;
    for (const notice of notices.slice(0, NOTICES_PER_PACKET)) {
      this.#diagnostics.emit(pathMeshNoticeDiagnostic(notice, generation));
    }
  }

  #resizeScene(size: PixelSize): void {
    if (this.#primitiveScene !== undefined) {
      if (this.#presentationFormat === undefined) {
        throw new Error('Primitive target format is unavailable.');
      }
      this.#setPrimitiveTarget(this.#primitiveScene, this.#generation, this.#presentationFormat);
      return;
    }
    if (!this.#scene) {
      return;
    }
    this.#resources.release('foundation-attachment');
    this.#scene.resize(size, this.#surfaceSize?.devicePixelRatio ?? 1);
    if (this.#scene.attachmentBytes > 0 && size.width > 0 && size.height > 0) {
      this.#resources.track('foundation-attachment', {
        category: 'texture',
        dimension: '2d',
        width: size.width,
        height: size.height,
        depthOrArrayLayers: 1,
        mipLevelCount: 1,
        sampleCount: this.#scene.sampleCount,
        bytesPerTexel: 4,
      });
    }
  }

  #primitiveTarget(): PrimitiveTarget {
    const size = this.#surfaceSize;
    const format = this.#presentationFormat;
    const scene = this.#primitiveScene;
    if (
      size === undefined ||
      format === undefined ||
      scene === undefined ||
      (format !== 'bgra8unorm' && format !== 'rgba8unorm')
    ) {
      throw new Error('Primitive target metadata is unavailable.');
    }
    // V-64 contract, V64-K2: a pending group counts as there, so the packet asks for what it
    // needs and is held, instead of leaving it out. A group that then fails counts as missing.
    const pending = scene.pendingPipelineGroups;
    const effects = scene.effectPipelineAvailable === true || pending?.has('effect') === true;
    const blends = scene.blendPipelineAvailable === true || pending?.has('blend') === true;
    return Object.freeze({
      generation: this.#generation,
      surfaceRevision: this.#surfaceRevision,
      width: size.physical.width,
      height: size.physical.height,
      devicePixelRatio: size.devicePixelRatio,
      sampleCount: scene.sampleCount,
      targetFormat: format,
      // E41 section 5.4: the device limit, for a source that draws effects.
      ...(this.#effectPipelineRequired && scene.maxTextureDimension2D !== undefined
        ? { maxTextureDimension2D: scene.maxTextureDimension2D }
        : {}),
      // E41 U5b: effect layers may reach past the target once the shifted variants exist.
      ...(this.#effectPipelineRequired && effects ? { offTargetEffectLayers: true } : {}),
      // V35-K7: blend roots draw with their mode once the blend pipeline exists and the main
      // pass's attachment can be read (the canvas at 1x, the multisample attachment at 4x).
      ...(this.#blendPipelineRequired && blends && (scene.sampleCount === 4 || this.#canvasReadable)
        ? { blendLayers: true }
        : {}),
      // V-36 section 5.2: background blur snapshots the main target under the same conditions.
      ...(this.#backdropSnapshotRequired &&
      effects &&
      blends &&
      (scene.sampleCount === 4 || this.#canvasReadable)
        ? { backdropSnapshots: true }
        : {}),
    });
  }

  #setPrimitiveTarget(scene: WebGpuPrimitiveScenePort, generation: number, format: string): void {
    const size = this.#surfaceSize;
    if (size === undefined || (format !== 'bgra8unorm' && format !== 'rgba8unorm')) {
      throw new Error('Primitive target metadata is unavailable.');
    }
    scene.setTarget(
      Object.freeze({
        generation,
        surfaceRevision: this.#surfaceRevision,
        width: size.physical.width,
        height: size.physical.height,
        devicePixelRatio: size.devicePixelRatio,
        sampleCount: scene.sampleCount,
        targetFormat: format,
      }),
    );
  }

  #reportPrimitiveSubmission(
    result: Exclude<
      ReturnType<WebGpuPrimitiveScenePort['submitPrimitivePacket']>,
      { status: 'submitted' }
    >,
  ): void {
    if (result.status === 'not-ready') return;
    if (result.status === 'stale-generation') {
      this.#staleGenerationSubmissions += 1;
      this.#emit(
        DIAGNOSTIC_CODES.STALE_GENERATION_SKIPPED,
        'A stale primitive packet was skipped.',
        'warning',
        this.#generation,
      );
      return;
    }
    if (result.status !== 'failed') return;
    const code =
      result.reason === 'allocation-failed'
        ? DIAGNOSTIC_CODES.ALLOCATION_FAILED
        : DIAGNOSTIC_CODES.RENDER_SUBMISSION_FAILED;
    this.#emit(code, 'Primitive packet submission failed.', 'error', this.#generation, {
      reason: result.reason,
    });
  }

  #applySurfaceSize(
    canvas: HTMLCanvasElement,
    cssSize: PixelSize,
    devicePixelRatio: number,
    maxTextureDimension2D: number,
  ): RendererSurfaceSize {
    const size = computeSurfaceSize(cssSize, devicePixelRatio, maxTextureDimension2D);
    const previous = this.#surfaceSize;
    const changed =
      previous === undefined ||
      previous.physical.width !== size.physical.width ||
      previous.physical.height !== size.physical.height ||
      previous.devicePixelRatio !== size.devicePixelRatio ||
      previous.css.width !== size.css.width ||
      previous.css.height !== size.css.height;

    if (changed) {
      canvas.width = size.physical.width;
      canvas.height = size.physical.height;
      this.#surfaceRevision += 1;
    }
    this.#surfaceSize = size;
    return size;
  }

  #isCurrent(token: number): boolean {
    return this.#state !== 'disposed' && this.#operationToken === token;
  }

  #unsupported(
    code: DiagnosticCode,
    message: string,
    token: number,
    generation: number,
  ): RendererCapabilityResult {
    const result = this.#failure(code, message, 'error', generation);
    if (this.#isCurrent(token)) {
      this.#state = 'unsupported';
      this.#capabilityResult = result;
    }
    return result;
  }

  #failed(
    code: DiagnosticCode,
    message: string,
    token: number,
    generation: number,
    context?: DiagnosticContext,
  ): RendererCapabilityResult {
    const result = this.#failure(code, message, 'error', generation, context);
    if (this.#isCurrent(token)) {
      this.#state = 'failed';
      this.#capabilityResult = result;
    }
    return result;
  }

  #stale(generation: number): RendererCapabilityResult {
    return this.#failure(
      DIAGNOSTIC_CODES.STALE_INITIALIZATION_IGNORED,
      'A stale initialization completion was ignored.',
      'warning',
      generation,
    );
  }

  #failure(
    code: DiagnosticCode,
    message: string,
    severity: 'warning' | 'error',
    generation: number,
    context?: DiagnosticContext,
  ): RendererCapabilityResult {
    return Object.freeze({
      supported: false,
      diagnostic: this.#emit(code, message, severity, generation, context),
    });
  }

  #emit(
    code: DiagnosticCode,
    message: string,
    severity: 'info' | 'warning' | 'error',
    generation: number,
    context?: DiagnosticContext,
  ): RendererDiagnostic {
    return this.#diagnostics.emit({
      code,
      message,
      severity,
      generation,
      ...(context === undefined ? {} : { context }),
    });
  }
}
