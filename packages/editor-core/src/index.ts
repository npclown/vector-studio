export { ZOOM_MAX, ZOOM_MIN, createEditor, type EditorOptions } from './editor.js';
export { DEFAULT_KEYMAP, eventChord } from './keymap.js';
export {
  DEFAULT_FRAME_FILL,
  DEFAULT_PATH_STROKE,
  DEFAULT_RECTANGLE_FILL,
  DEFAULT_SHAPE_STROKE,
} from './edits.js';
export { createCounterIdSource } from './ids.js';
export {
  MAX_GRID_LINES,
  layoutGridLines,
  type LayoutGridBand,
  type LayoutGridGeometry,
  type LayoutGridLine,
} from './layout-grid.js';
// V172-X1, X5: the look of a text layer of an instance, which the panel reads.
export { layerTypography, type LayerTypography } from './override-paths.js';
export { joinedDashes } from './joined-dashes.js';
// V-175 contract, V175-L1: whether `booleanNodes` takes a selection, by the document alone.
export { canCombine, canLieInBoolean } from './boolean-command.js';
// V-131 contract, S5: the values of an arc as a person sees them, and back.
export { shownArc, withShownArc, type ArcRecipe, type ArcValues } from './shape-recipe.js';
export { starExtension, type StarCreateArgs } from './star.js';
export { extensionCommand, type ExtensionCommandBuilder } from './extension-command.js';
/**
 * The keys of an instance's `textOverrides` and `overrides` that name a layer inside nested
 * instances, as the override commands take them in `node` (V-122 contract, V122-K1 and U6).
 */
export { overridePath, splitOverridePath } from '@vector-studio/model';
// V-138 contract, V138-A-S2: a variable's value with its aliases followed.
export { resolvedVariableValue } from '@vector-studio/model';
// V-167 contract, V167-S3 and G4: a stroke with a width for each side of a box, and its region.
export { plainStroke, sidedStroke, strokeSideWidths } from '@vector-studio/model';
export { strokeBand } from './stroke-band.js';
// V-170 contract, V170-G1: the outline of a box with smoothed corners.
export { boxOutline } from './box-outline.js';
// V-168 contract, V168-S1 and G4: the kinds of line end, and how many ends a path has.
export { ARROWS } from '@vector-studio/model';
export { pathEnds } from './path-ends.js';
// V-169 contract, V169-K1 and Z1: the room the strokes of an auto-layout frame take, and the order
// in which its children are drawn. S1: the alignment across the direction, as it takes effect.
export { crossAlignOf } from '@vector-studio/model';
export { strokeRoom } from './stroke-room.js';
export { paintOrder } from './paint-order.js';
// V-161 contract, V161-K1: whether a run can hold an address as its `link`.
export { isTextLink } from '@vector-studio/model';
export {
  isSvgText,
  svgToFragment,
  type SvgImport,
  type SvgImportOptions,
  type SvgTextMeasure,
  type SvgTextRun,
} from './svg-import.js';
export type * from './types.js';

// MVP M8 contract, M8-T1 (M8-Q2 (a)): every `model` and `contracts` type in the reach of this
// entry, type only and with its name unchanged, legacy names reached through alias chains
// included. A value reached only through `typeof` (`DOCUMENT_ERROR_CODES`) is not re-exported;
// its derived alias is. `tests/unit/m8-u1-editor-core-api.test.ts` computes the reach from the
// built declarations and fails when a reached name is missing here.
export type {
  Arrow,
  BindingKey,
  BindingRef,
  Bindings,
  BooleanNode,
  BooleanOp,
  AutoLayout,
  AxisSizing,
  Color,
  ColorStyle,
  NamedTextStyle,
  Constraint,
  ComponentProperties,
  ComponentProperty,
  ComponentPropertyType,
  Constraints,
  ContainerNodeV8,
  CornerRadii,
  CustomNodeV6,
  CustomNodeV8,
  Dash,
  BackgroundBlurEffect,
  DropShadowEffect,
  Effect,
  EffectStyle,
  GridStyle,
  BandLayoutGrid,
  Guide,
  LayoutGrid,
  UniformLayoutGrid,
  DocumentErrorCode,
  DocumentV8,
  EllipseNodeV6,
  EllipseNodeV8,
  FillRule,
  Frame,
  FrameNodeV6,
  FrameLayout,
  FrameNodeV8,
  Gradient,
  GradientKind,
  GradientSpread,
  GradientStop,
  GroupNode,
  GroupNodeV8,
  InnerShadowEffect,
  ImageAsset,
  ContentFlip,
  ImageAdjust,
  ImageCrop,
  ImagePaint,
  ImageScaleMode,
  FillPaint,
  ImageMimeType,
  InstanceNodeV5,
  InstanceNodeV8,
  JsonValue,
  LayerBlurEffect,
  LayoutLimits,
  LayoutSizing,
  LeafNodeV8,
  LineNodeV6,
  LineNodeV8,
  ModelErrorCode,
  NodeBaseV2,
  NodeBindings,
  NodeVariableMode,
  NodeClip,
  CornerSmoothing,
  FrameCorners,
  NodeEffects,
  NodeFills,
  NodeStrokes,
  BlendMode,
  ContainerBlend,
  ContainerBlendMode,
  ExportSetting,
  Fill,
  LeafBlend,
  NodeAspectLock,
  NodeExportSettings,
  NodeLock,
  NodeLayoutGrids,
  NodeOverride,
  OverrideTypography,
  NodePropertyRefs,
  NodeSizing,
  NodeV8,
  PageV1,
  PageV2,
  PageV3,
  PageV4,
  PageV5,
  PageV6,
  PageGrid,
  PageV8,
  Paint,
  PathData,
  PathNodeV6,
  PathNodeV8,
  PathVerb,
  PropertyRefs,
  PropertyValue,
  PropertyValues,
  RectangleNodeV6,
  RectangleNodeV8,
  SectionNode,
  ShapeRecipe,
  Stroke,
  StrokeAlign,
  StrokeCap,
  StrokeJoin,
  StrokeSide,
  StrokeSides,
  SymbolNodeV6,
  SymbolNodeV8,
  SymbolSetNode,
  TextNode,
  TextNodeV8,
  TextOverride,
  TextFlag,
  TextFlags,
  TextCase,
  TextListKind,
  TextListLevel,
  TextParagraph,
  TextStyleKey,
  TextTraits,
  Typography,
  TextWeight,
  TextRun,
  TextRunStyle,
  Variable,
  VariableAlias,
  VariableMode,
  VariableSet,
  VariableValue,
} from '@vector-studio/model';
export type {
  CameraApplyResult,
  PathStroke,
  PathStyle,
  PrimitiveGeometry,
  PrimitiveStyle,
  RenderCamera,
  RenderCameraState,
  RenderChangeSet,
  RenderChildOrder,
  RenderNodeSnapshot,
  RenderSceneSnapshot,
  RendererSceneSynchronization,
  SceneAffine,
  SceneApplyResult,
  SceneClip,
  SceneColor,
  SceneDash,
  SceneBlendMode,
  SceneEffect,
  SceneFillRule,
  SceneGradient,
  SceneGradientSpread,
  SceneGradientStop,
  SceneIdentity,
  SceneImageAdjust,
  SceneImagePaint,
  SceneImageWrap,
  SceneNodeBase,
  ScenePaint,
  ScenePathGeometry,
  ScenePathVerb,
  ScenePoint,
  SceneRejectionReason,
  SceneStroke,
  SceneStrokeAlign,
  SceneStrokeCap,
  SceneStrokeJoin,
  SceneSynchronizationState,
  SceneTextCluster,
  SceneTextRun,
  SceneTextUnderline,
  SceneVersion,
  TextFaceWeight,
  TextLayoutAlign,
  TextLayoutCluster,
  TextLayoutLine,
  TextLayoutPort,
  TextLayoutRequest,
  TextLayoutResult,
  TextLayoutRun,
} from '@vector-studio/contracts';
