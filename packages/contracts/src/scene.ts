import type { TextFaceWeight } from './text.js';

export type SceneAffine = readonly [number, number, number, number, number, number];
export type ScenePoint = Readonly<{ x: number; y: number }>;
export type SceneColor = Readonly<{ r: number; g: number; b: number; a: number }>;
/** E23 contract (docs/plans/d9-e23-gradient-paint-contract.md), section 2. */
export type SceneGradientSpread = 'pad' | 'reflect' | 'repeat';
export type SceneGradientStop = Readonly<{ offset: number; color: SceneColor }>;
/**
 * `transform` maps gradient space to the node's local space. Linear: t = x in gradient space.
 * Radial: t = |g|, so the unit circle is t = 1. Angular (V-133): t is the angle of g from the x axis
 * towards the y axis in turns, 0 up to 1, so the spread has no effect and the colours do not blend
 * across the axis. Diamond (V-133): t = |x| + |y|. Stops are interpolated premultiplied.
 */
export type SceneGradient = Readonly<{
  kind: 'linear' | 'radial' | 'angular' | 'diamond';
  transform: SceneAffine;
  stops: readonly SceneGradientStop[];
  spread: SceneGradientSpread;
}>;
/**
 * V-32 contract (docs/plans/viz-v32-image-contract.md), V32-K1: per image axis, `extend` clamps to
 * the edge texel, `decal` is transparent outside [0, 1], `repeat` tiles.
 */
export type SceneImageWrap = 'extend' | 'decal' | 'repeat';
/**
 * V-32 contract, section 3: an image paint. `image` is the document's image key, resolved through
 * the renderer's `ImageSourcePort`; `transform` maps image space [0, 1]² to the node's local space
 * (as `SceneGradient.transform`). Valid in fill slots only (V32-S2). `adjust` changes the drawn
 * colours, not the image (V-134).
 */
export type SceneImagePaint = Readonly<{
  kind: 'image';
  image: string;
  transform: SceneAffine;
  wrapX: SceneImageWrap;
  wrapY: SceneImageWrap;
  adjust?: SceneImageAdjust;
}>;
/**
 * V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md), V134-K1: the values of an
 * adjusted image paint, each from -1 to 1. An absent value is 0, no change; validation drops the
 * zeros. `imageAdjustCoefficients` and `adjustColor` say what they do to a colour.
 */
export type SceneImageAdjust = Readonly<{
  exposure?: number;
  contrast?: number;
  saturation?: number;
  temperature?: number;
  tint?: number;
  highlights?: number;
  shadows?: number;
}>;
/** V32-S1: the longest image key. */
export const SCENE_MAX_IMAGE_KEY = 128;
/** V134-K1: the keys of `SceneImageAdjust`, in the order they are stored. */
export const SCENE_IMAGE_ADJUST_KEYS = [
  'exposure',
  'contrast',
  'saturation',
  'temperature',
  'tint',
  'highlights',
  'shadows',
] as const satisfies readonly (keyof SceneImageAdjust)[];
/** V32-P1: the largest side of a ready image, in pixels. */
export const SCENE_IMAGE_MAX_SIDE = 4096;
/** A solid colour, one gradient (E23-S1) or one image (V32-S1). */
export type ScenePaint = SceneColor | SceneGradient | SceneImagePaint;
/** E23-S2: more stops is `unsupported-feature`. */
export const SCENE_MAX_GRADIENT_STOPS = 16;
/** E23-S1: a gradient paint carries a `SceneGradient['kind']`; a solid colour no `kind`. */
export function isSceneGradient(paint: ScenePaint): paint is SceneGradient {
  return 'kind' in paint && paint.kind !== 'image';
}
/** V32-S1: an image paint carries `kind: 'image'`. */
export function isSceneImagePaint(paint: ScenePaint): paint is SceneImagePaint {
  return 'kind' in paint && paint.kind === 'image';
}
/** A paint without `kind`: a solid colour. */
export function isSceneColor(paint: ScenePaint): paint is SceneColor {
  return !('kind' in paint);
}
export type SceneIdentity = Readonly<{ documentId: string; pageId: string }>;
export type SceneVersion = Readonly<{ identity: SceneIdentity; revision: number }>;
export type RenderCamera = Readonly<{ position: ScenePoint; zoom: number }>;
export type RenderCameraState = Readonly<{ camera: RenderCamera; revision: number }>;
export type CameraApplyResult =
  | Readonly<{ status: 'applied' | 'unchanged'; current: RenderCameraState }>
  | Readonly<{ status: 'invalid-camera'; reason: 'invalid-value' | 'revision-overflow' }>
  | Readonly<{ status: 'disposed' }>;
export type SceneStroke = Readonly<{ color: ScenePaint; width: number }>;
export type PrimitiveStyle = Readonly<{
  fill: ScenePaint | null;
  stroke: SceneStroke | null;
}>;
export type PrimitiveGeometry =
  | Readonly<{
      kind: 'rectangle';
      width: number;
      height: number;
      cornerRadii: readonly [number, number, number, number];
    }>
  | Readonly<{ kind: 'ellipse'; width: number; height: number }>
  | Readonly<{ kind: 'line'; start: ScenePoint; end: ScenePoint }>;
export type ScenePathVerb = 'move' | 'line' | 'cubic' | 'close';
export type SceneFillRule = 'nonzero' | 'evenodd';
export type ScenePathGeometry = Readonly<{
  kind: 'path';
  verbs: readonly ScenePathVerb[];
  /** Interleaved node-local x, y. move and line take one point, cubic three, close none. */
  points: readonly number[];
  fillRule: SceneFillRule;
}>;
export type SceneStrokeCap = 'butt' | 'round' | 'square';
export type SceneStrokeJoin = 'miter' | 'round' | 'bevel';
/**
 * E24 contract, section 2: a dash pattern and phase in node-local units, the units of the
 * stroke's width. Entries alternate on and off, starting on; an odd count is repeated once.
 */
export type SceneDash = Readonly<{ pattern: readonly number[]; phase: number }>;
/** E24-S1: more pattern entries than this is `unsupported-feature`. */
export const SCENE_MAX_DASH_ENTRIES = 16;
/** V-71 contract (docs/plans/viz-v71-stroke-position-contract.md), V71-R1. */
export type SceneStrokeAlign = 'inside' | 'outside';
/** A path stroke (P3 B2 stroke contract, section 5). Primitive strokes keep SceneStroke. */
export type PathStroke = Readonly<{
  color: ScenePaint;
  /** Node-local units, finite, >= 0. */
  width: number;
  cap: SceneStrokeCap;
  join: SceneStrokeJoin;
  /** Finite, >= 1, required for every join kind. */
  miterLimit: number;
  /** E24 contract (E24-Q5 (a)): absent or null is a solid stroke. */
  dash?: SceneDash | null;
  /**
   * V71-R1: the side of the outline the stroke lies on, `width` wide; absent is centred. The
   * region is the stroke at twice the width, cut to the path's fill region or to its outside.
   */
  align?: SceneStrokeAlign;
}>;
/** `stroke` is required and explicitly null when absent. */
export type PathStyle = Readonly<{ fill: ScenePaint | null; stroke: PathStroke | null }>;
/**
 * P4 contract (docs/plans/p4-clip-mask.md), section 2. `rect` clips the container's descendants
 * to a closed rectangle in its local space; `mask` uses `children[0]`'s fill area as the mask of
 * the other children and never paints it. V87-K1: `cornerRadii` (top left, top right, bottom right,
 * bottom left; finite, >= 0) rounds a rect's region, normalized as a rectangle's; absent is square.
 */
export type SceneClip =
  | null
  | Readonly<{
      kind: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      cornerRadii?: readonly [number, number, number, number];
    }>
  | Readonly<{ kind: 'mask' }>;
/** P4 contract, section 2: the deepest supported clip depth of a node. */
export const SCENE_MAX_CLIP_DEPTH = 32;
/**
 * E25 contract (docs/plans/d9-e25-isolated-opacity-contract.md), E25-S2: the deepest supported
 * isolation depth of a node, the number of its visible proper ancestors with 0 < opacity < 1.
 */
export const SCENE_MAX_ISOLATION_DEPTH = 32;
/**
 * E28 contract (docs/plans/d9-e28-text-glyph-atlas-contract.md), E28-S1 and S2: one grapheme
 * cluster of a text run. `x` and `y` are the node-local pen origin on the baseline, with
 * alignment and letter spacing already applied by layout; `advance` is used for bounds only.
 */
export type SceneTextCluster = Readonly<{ text: string; x: number; y: number; advance: number }>;
/** E28-S1: a run of clusters in one font list, size and colour. */
export type SceneTextRun = Readonly<{
  /** The M6-F2 CSS font-family list, exactly as layout used it. */
  fontList: string;
  /** Node-local units, in (0, SCENE_TEXT_MAX_SIZE]. */
  size: number;
  /** A colour, or a gradient in the node's local space (V85-P1). */
  color: SceneColor | SceneGradient;
  clusters: readonly SceneTextCluster[];
  /** V49-R1, V70-L1: the face, present only when not regular or upright. */
  weight?: TextFaceWeight;
  italic?: true;
  /** V49-R1: the underline bar, only on a run with a cluster. */
  underline?: SceneTextUnderline;
  /** V70-R1: the strikethrough bar, with the underline's fields and rules. */
  strikethrough?: SceneTextUnderline;
}>;
/**
 * V-49 contract (docs/plans/viz-v49-text-styles-contract.md), V49-R1: the bar's node-local start
 * and width (> 0). Its top is `clusters[0].y + SCENE_TEXT_UNDERLINE_OFFSET * size` and its height
 * `SCENE_TEXT_UNDERLINE_THICKNESS * size`.
 */
export type SceneTextUnderline = Readonly<{ x: number; width: number }>;
export const SCENE_TEXT_UNDERLINE_OFFSET = 0.08;
export const SCENE_TEXT_UNDERLINE_THICKNESS = 0.06;
/**
 * V-70 contract, V70-R1: a strikethrough's top is `clusters[0].y - SCENE_TEXT_STRIKETHROUGH_RISE *
 * size`, its height the underline's.
 */
export const SCENE_TEXT_STRIKETHROUGH_RISE = 0.33;
/** E28-S2 limits. */
export const SCENE_TEXT_MAX_SIZE = 4096;
export const SCENE_TEXT_MAX_CLUSTERS = 16_384;
export const SCENE_TEXT_MAX_RUNS = 16_384;
export const SCENE_TEXT_MAX_CLUSTER_UNITS = 32;
export const SCENE_TEXT_MAX_FONT_LIST = 512;
export const SCENE_TEXT_MAX_LANG = 35;
/**
 * E41 contract (docs/plans/d9-e41-boolean-effects-contract.md), E41-S5: one visible effect of a
 * node, in the node's scene-local units. `sigma` is the Gaussian standard deviation (the model's
 * radius / 2, E41-S4); offsets and sigma map through the node's scene transform (E41-S9).
 */
export type SceneEffect =
  | Readonly<{
      kind: 'dropShadow';
      color: SceneColor;
      /** Finite. */
      offsetX: number;
      /** Finite. */
      offsetY: number;
      /** Finite, >= 0. */
      sigma: number;
    }>
  | Readonly<{ kind: 'layerBlur'; /** Finite, >= 0. */ sigma: number }>
  /**
   * V-36 contract (docs/plans/viz-v36-inner-shadow-background-blur-contract.md), V36-S3: an
   * inner shadow, fields as a drop shadow's; needs the renderer's `effects: 'v1'`.
   */
  | Readonly<{
      kind: 'innerShadow';
      color: SceneColor;
      /** Finite. */
      offsetX: number;
      /** Finite. */
      offsetY: number;
      /** Finite, >= 0. */
      sigma: number;
    }>
  /** V36-S3: a background blur. Needs the renderer's `effects: 'v1'`. */
  | Readonly<{ kind: 'backgroundBlur'; /** Finite, >= 0. */ sigma: number }>;
/**
 * E41-S3 and S5: more effects than this, or more than one layer blur (V36-S3: or more than one
 * background blur), is `invalid-value`.
 */
export const SCENE_MAX_EFFECTS = 8;
/**
 * V-35 contract (docs/plans/viz-v35-fills-blend-contract.md), V35-K1: the W3C Compositing Level 1
 * blend modes, and `passThrough`, which only a container takes. Absent means `normal` on a leaf
 * and `passThrough` on a container.
 */
export type SceneBlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'colorDodge'
  | 'colorBurn'
  | 'hardLight'
  | 'softLight'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity'
  | 'passThrough';
export type SceneNodeBase = Readonly<{
  id: string;
  parentId: string | null;
  transform: SceneAffine;
  visible: boolean;
  opacity: number;
  /**
   * E41-S5: the node's visible effects, in list order. Absent and `[]` both mean none; a non-empty
   * list needs the renderer's `effects: 'v0'` (E41-S6), or `'v1'` when it holds an inner shadow
   * or a background blur (V36-S4), else it is `unsupported-feature`. A frame
   * unit carries its effects on its outer container.
   */
  effects?: readonly SceneEffect[];
  /**
   * V35-K1: the node's blend mode; absent is the default (`normal` on a leaf, `passThrough` on a
   * container). A non-default mode needs the renderer's `blend: 'v0'` (V35-K2), else it is
   * `unsupported-feature`; `passThrough` on a non-container is `invalid-value`.
   */
  blendMode?: SceneBlendMode;
}>;
export type RenderNodeSnapshot = SceneNodeBase &
  (
    | Readonly<{ kind: 'primitive'; geometry: PrimitiveGeometry; style: PrimitiveStyle }>
    | Readonly<{ kind: 'path'; geometry: ScenePathGeometry; style: PathStyle }>
    | Readonly<{ kind: 'container'; children: readonly string[]; clip: SceneClip }>
    | Readonly<{
        kind: 'text';
        /** The layout port's generation (M6-F4), a non-negative safe integer. */
        generation: number;
        /** E28-S1: 1 to SCENE_TEXT_MAX_LANG ASCII letters, digits and '-'. */
        lang: string;
        runs: readonly SceneTextRun[];
      }>
  );
export type RenderSceneSnapshot = SceneVersion &
  Readonly<{ nodes: readonly RenderNodeSnapshot[]; rootOrder: readonly string[] }>;
export type RenderChildOrder = Readonly<{
  parentId: string | null;
  children: readonly string[];
}>;
export type RenderChangeSet = SceneVersion &
  Readonly<{
    baseRevision: number;
    inserted: readonly RenderNodeSnapshot[];
    updated: readonly RenderNodeSnapshot[];
    removed: readonly string[];
    orders: readonly RenderChildOrder[];
  }>;
export type SceneSynchronizationState = Readonly<{
  status: 'awaiting-snapshot' | 'synchronized' | 'resync-required' | 'disposed';
  current: SceneVersion | null;
}>;
export type SceneRejectionReason =
  | 'invalid-value'
  | 'duplicate-id'
  | 'unknown-node'
  | 'invalid-parent'
  | 'cycle'
  | 'invalid-order'
  | 'conflicting-operation'
  | 'unsupported-feature'
  | 'stale-snapshot'
  | 'revision-conflict';
export type SceneApplyResult =
  | Readonly<{ status: 'applied' | 'replayed'; current: SceneVersion }>
  | Readonly<{
      status: 'invalid-scene';
      reason: SceneRejectionReason;
      current: SceneVersion | null;
    }>
  | Readonly<{ status: 'resync-required'; current: SceneVersion | null }>
  | Readonly<{ status: 'disposed' }>;
export interface RendererSceneSynchronization {
  replaceSnapshot(snapshot: RenderSceneSnapshot): SceneApplyResult;
  applyChanges(changes: RenderChangeSet): SceneApplyResult;
  getSynchronizationState(): SceneSynchronizationState;
  setCamera(camera: RenderCamera): CameraApplyResult;
  getCameraState(): RenderCameraState | null;
  /**
   * V-41 contract, V41-R1: the colour the canvas is cleared to before the scene is drawn,
   * straight alpha. A colour with a component that is not finite or outside [0, 1] is ignored.
   * Optional: a renderer without it keeps its own background.
   */
  setClearColor?(color: SceneColor): void;
  dispose(): void;
}
