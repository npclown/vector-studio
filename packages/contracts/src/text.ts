// Glyph raster port of the E28 contract (docs/plans/d9-e28-text-glyph-atlas-contract.md,
// section 2). Plain data only, as for the mesh ports: requests and results carry plain values
// and typed buffers, never a canvas, font or DOM object.

export type GlyphRasterPhase = 0 | 0.25 | 0.5 | 0.75;

/**
 * A run's weight other than the regular 400 (V-70 contract,
 * docs/plans/viz-v70-text-formatting-contract.md, V70-L1); an absent weight is 400.
 */
export type TextFaceWeight = 100 | 200 | 300 | 500 | 600 | 700 | 800 | 900;
export const TEXT_FACE_WEIGHTS: readonly TextFaceWeight[] = Object.freeze([
  100, 200, 300, 500, 600, 700, 800, 900,
]);

export interface GlyphRasterRequest {
  /** One grapheme cluster (E28-S2). */
  readonly text: string;
  readonly fontList: string;
  readonly lang: string;
  /** V49-R3, V70-L1: the face, only when not regular or upright; a port may ignore them. */
  readonly weight?: TextFaceWeight;
  readonly italic?: true;
  /** The size bucket, in device px (E28-K2). */
  readonly pixelSize: number;
  /** The pen origin's offset inside its first pixel (E28-K3). */
  readonly phaseX: GlyphRasterPhase;
}

export type GlyphRasterResult =
  | Readonly<{
      status: 'ok';
      width: number;
      height: number;
      /**
       * Whole numbers: the pen point, before the phase, is the corner between bitmap pixels
       * `left - 1` and `left` horizontally and `top - 1` and `top` vertically.
       */
      left: number;
      top: number;
      /** Row-major coverage, `width * height` bytes. */
      coverage: Uint8Array;
    }>
  | Readonly<{ status: 'empty' }>
  | Readonly<{ status: 'failed'; reason: 'too-large' | 'unavailable' }>;

export interface GlyphRasterPort {
  readonly portVersion: 0;
  /** Names the implementation, for example 'canvas-2d/raster-v1'. */
  readonly operationId: string;
  /** Synchronous; a throw is caught by the renderer and reported (E28-D3). */
  rasterize(request: GlyphRasterRequest): GlyphRasterResult;
}

// Text layout port of the M6a contract (docs/plans/mvp-m6a-text-model-contract.md, section 3).
// Plain data only, as the raster port above: strings and numbers, no DOM, FontFace or element
// type, so `contracts` compiles without the DOM library (M6a-A04). The editor builds requests
// from text nodes and is the only caller that does (M6-L1); the renderer holds no layout port and
// sees layouts only through the `text` scene nodes the editor projects (M6a section 3.1).
//
// Measurement scale (M6a section 3.2, M6-Q3 (a)): requests and results are in page units, the
// node-local units of the node's frame, with no camera or device pixel ratio applied. If the
// M6a-A12 DPR or size-linearity checks fail, the implementation switches to a fixed reference
// scale internally (requests multiplied, results divided); this interface does not change.

/** One style run of a text node, without its colour, underline and strikethrough, which do not affect layout. */
export type TextLayoutRun = Readonly<{
  text: string;
  /** One family name (M6a-S3), never a CSS list; the port builds the font list. */
  family: string;
  /** Page units, in (0, SCENE_TEXT_MAX_SIZE]. */
  size: number;
  /** V49-L1, V70-L1: the face, only when not regular or upright; a port may ignore them. */
  weight?: TextFaceWeight;
  italic?: true;
  /**
   * V161-R3: em of this run's size, in place of the request's `letterSpacing`; absent for the
   * request's. A port that ignores it lays the run out with the request's.
   */
  letterSpacing?: number;
}>;

export type TextLayoutAlign = 'left' | 'center' | 'right';

export type TextLayoutRequest = Readonly<{
  /**
   * Canonical runs (M6a-S1 to S4) of the text to lay out, in UTF-16: a node's display text, which
   * has the node text's length and offsets (V-115, V115-L1).
   */
  runs: readonly TextLayoutRun[];
  /** `null`: no wrapping (`autoWidth`); otherwise the wrapping width in page units. */
  width: number | null;
  align: TextLayoutAlign;
  /** Em of each run's size, for the runs without a `letterSpacing` of their own. */
  letterSpacing: number;
  /** Multiple of each run's size (CSS unitless); not used with a `lineHeightPx`. */
  lineHeight: number;
  /**
   * V161-H3: the height of every line in page units, in place of `lineHeight`: line `i`, from 0,
   * has this `height` and a `top` of `i` times it. A port that ignores it lays out by `lineHeight`.
   */
  lineHeightPx?: number;
}>;

/**
 * M6a-L1: one line. Offsets are UTF-16 into the node text; lines tile the text and `end` excludes
 * the line's LF. `top`, `height` and `baseline` are node-local y. `width` is `max(0, e)`, `e` the
 * pen extent of the content without hanging spaces (the pen position after the line's last
 * non-space cluster), so it is never negative under negative letter spacing. `left` is the aligned
 * start, `max(0, (W - width) * k)` with `W` the result width and `k` 0, 0.5 or 1 by `align`, so a
 * line wider than the box starts at 0. An empty line has `width` 0 and `left` at its alignment
 * point. In the editor's layout of a truncated text (V-115, V115-T3) the lines after the last
 * kept one are absent, and that line's `width` includes its ellipsis, which has no cluster, so
 * its `end` can lie past its last cluster.
 */
export type TextLayoutLine = Readonly<{
  start: number;
  end: number;
  top: number;
  height: number;
  baseline: number;
  left: number;
  width: number;
}>;

/**
 * M6a-L1: one grapheme cluster (LF excluded), in text order. Run boundaries are also cluster
 * boundaries. `x` and `y` are the baseline pen origin with alignment applied (`y` equals the
 * line's `baseline`); `advance` includes letter spacing. Both `x` and `advance` may be negative
 * under negative letter spacing. A grapheme longer than
 * SCENE_TEXT_MAX_CLUSTER_UNITS is cut into pieces of at most that many units without splitting a
 * surrogate pair: the first piece has the grapheme's `x` and whole `advance`, later pieces the
 * same `x` and `advance` 0.
 */
export type TextLayoutCluster = Readonly<{
  start: number;
  end: number;
  /** Index into `lines`. */
  line: number;
  /** Index into the request's `runs`. */
  run: number;
  x: number;
  y: number;
  advance: number;
}>;

/**
 * M6a-L1 coordinates: node-local page units, origin at the box's top-left, y down. M6c fills one
 * E28 `text` scene node from one result (M6a section 3.1): `generation` and `lang` per node,
 * `fontLists[run]` as each scene run's `fontList`, the run's model colour unchanged as its
 * straight-alpha `color` (text stays solid colour), one scene run per maximal sequence of
 * clusters with the same `run` on one line.
 */
export type TextLayoutResult = Readonly<{
  /** The port generation this result was computed at (M6a-L3). */
  generation: number;
  /**
   * BCP 47, the port's configuration, one per result and per scene node, never stored
   * (M6a-Q1): 1 to SCENE_TEXT_MAX_LANG ASCII letters, digits and '-' (E28-S1).
   */
  lang: string;
  /**
   * The request width, or for `width: null` the widest line width; never negative, since line
   * widths are not.
   */
  width: number;
  /** The sum of line heights. */
  height: number;
  /**
   * Per run index, the CSS font-family list the measurement used (M6-F2), at most
   * SCENE_TEXT_MAX_FONT_LIST characters.
   */
  fontLists: readonly string[];
  lines: readonly TextLayoutLine[];
  clusters: readonly TextLayoutCluster[];
}>;

export interface TextLayoutPort {
  /** M6a-L4: 0 until a breaking change; `createEditor` rejects any other version. */
  readonly portVersion: 0;
  /**
   * M6a-L3: a non-negative safe integer that never decreases, so a larger value is newer. Each
   * event that may change layouts (a font settles or loads, a registry change, a device pixel
   * ratio change) increases it.
   */
  readonly generation: number;
  /**
   * V-21 (contract, section 4.2): the font families that the increases after `generation` can
   * affect, as raw family names, or null for "all" (a device pixel ratio change, an unknown face,
   * or a generation older than the port's log). A result whose font list names none of them is
   * unchanged at the new generation. Optional: a port without it behaves as "all", so
   * `portVersion` stays 0.
   */
  changedSince?(generation: number): readonly string[] | null;
  /**
   * M6a-L2: synchronous, never throws for a request built from a valid node, and deep-equal
   * results for deep-equal requests at one generation.
   */
  layout(request: TextLayoutRequest): TextLayoutResult;
  /**
   * Listeners run in registration order and may call `layout`. Since V-21 (M6a-L3 amendment) they
   * run on a task after the increase, once for all increases before that task, never inside the
   * event that caused it; `generation` already has the new value in the gap. As in `EventTarget`
   * dispatch, a listener unsubscribed during a dispatch is not called later in it, and one
   * subscribed during it first runs on the next dispatch. Returns the unsubscribe function.
   */
  subscribe(listener: () => void): () => void;
}
