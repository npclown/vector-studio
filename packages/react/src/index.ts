'use client';

// MVP M8 contract, M8-H5: the entry is a client module, so a Next.js server component can import
// it; `tsc` keeps the directive at the top of the built `dist/index.js`.

export {
  EditorCanvas,
  type CanvasSize,
  type EditorCanvasProps,
  type RendererFactory,
  type RendererHandle,
} from './canvas.js';
export {
  EditorProvider,
  useEditor,
  useEditorCommands,
  useEditorQuery,
  useEditorSelector,
  type EditorProviderProps,
} from './context.js';
export {
  useActivePage,
  useHistory,
  useNode,
  usePages,
  useScope,
  useSelection,
  useSnapping,
  useTool,
  useViewport,
} from './hooks.js';
// V-30 export contract, section 3: a PNG of the page or of some nodes.
export { exportPng, type ExportPngOptions } from './export-image.js';
// V-72 contract, sections 2 and 3: the same as a JPEG, and a PDF with a page per entry.
export { exportJpeg, type ExportJpegOptions } from './export-image.js';
export { exportPdf, type ExportPdfOptions } from './export-pdf.js';
// V-104 contract, section 2: an export written to the system clipboard, as PNG or as SVG text.
export {
  copyAs,
  subscribeCopyAsNotices,
  type CopyAsFormat,
  type CopyAsNotice,
  type CopyAsOptions,
} from './export-clipboard.js';

// V-32 image contract: the image source port (H1), the E1 header parser, and pasted, dropped and
// picked image files (H2, H3).
export { createImageSource } from './image-source.js';
export type {
  ImageDocumentLike,
  ImageSource,
  ImageSourceHost,
  ImageSourceOptions,
  ImageSourceReply,
} from './image-source.js';
export { imageAssetFromBlob, readImageHeader } from './image-header.js';
export type { ImageBlobLike, ImageHeader } from './image-header.js';
export {
  isImageFile,
  pickImageFiles,
  placeImageFiles,
  placeImagesFromPicker,
  raiseImageNotice,
  subscribeImageNotices,
} from './image-input.js';
export type {
  ImageFileLike,
  ImageNotice,
  ImagePickerInput,
  PlaceImagesOptions,
  PlaceImagesOutcome,
} from './image-input.js';

// V-33 SVG import contract, V33-P3 and U1: SVG files imported as editable nodes.
export {
  importSvgFiles,
  isSvgFile,
  SVG_FILE_OFFSET,
  type ImportSvgFilesOptions,
  type SvgFileImport,
  type SvgFileLike,
} from './import-svg.js';

// MVP M8 contract, M8-T2: the one value re-export of `editor-core`, a pure builder with no state,
// so an extension's UI types its commands without importing `editor-core`.
export {
  /**
   * `editor-core`'s typed builder of an extension command (MVP M8 contract, M8-X2), re-exported
   * for extension UIs. Because this entry is a `'use client'` module, in a Next.js Server
   * Component it is a client reference and cannot be called there; a server module that needs
   * it imports `@vector-studio/editor-core` instead.
   */
  extensionCommand,
  /**
   * `overridePath` joins the node IDs of an override key, and `splitOverridePath` gives them back
   * (V-122 contract, V122-K1): the key names a layer inside nested instances, for `node` of
   * `setInstanceOverride`, `setInstanceTypography`, `resetInstanceOverrides`, `setInstanceText`
   * and `clearInstanceText`.
   */
  overridePath,
  splitOverridePath,
  /**
   * The value of a variable in one mode, with aliases followed (V-138 contract,
   * V138-A-S2); undefined when it has none. Pass a document or its tables, not changed in place.
   */
  resolvedVariableValue,
  /** Whether a run of a text can hold a value as its `link` (V-161 contract, V161-K1). */
  isTextLink,
  /**
   * What a stroke's `sides` give (V-167 contract, V167-S3): the width of each side, whether the
   * stroke is drawn with uneven ones on a layer of a type, and the stroke it is drawn as when not.
   */
  strokeSideWidths,
  sidedStroke,
  plainStroke,
  /**
   * How an auto layout aligns its layers across its direction (V-169 contract, V169-S1): a column
   * keeps a stored `baseline`, which acts there as `start`.
   */
  crossAlignOf,
  /**
   * The children of a layer in the order in which they are drawn, the last on top (V-169 contract,
   * V169-Z1): not `children` where a frame's or component's auto layout has `firstOnTop`.
   */
  paintOrder,
  /**
   * The kinds of line end in the order they are shown, and the number of ends a path has: two for
   * each open part with a length, 0 for another layer (V-168 contract, V168-S1 and G4).
   */
  ARROWS,
  pathEnds,
  /**
   * How a text layer of an instance shows, before the scale of the instance: the text, the
   * typography that the instances above it give it and its text style (V-172 contract, V172-X1
   * and X5).
   */
  layerTypography,
  /**
   * Whether `booleanNodes` takes the layers `ids` of a document (V-175 contract, V175-L1). A custom
   * node counts as one with an outline, which only the editor's extensions can tell.
   */
  canCombine,
  /**
   * Whether the layers `ids` of a document and everything in them may lie in a boolean, by their
   * types (V-175 contract, V175-L3).
   */
  canLieInBoolean,
  /**
   * `shownArc` gives the start, sweep and ratio that an arc recipe shows after its flips, and
   * `withShownArc` the recipe that shows given values (V-131 contract, S5), for `setNodeShape`.
   */
  shownArc,
  /** The recipe of an arc that shows given values; the reverse of `shownArc`. */
  withShownArc,
} from '@vector-studio/editor-core';
export {
  /**
   * The seven numbers that say what an image paint's `adjust` does to a colour (V-134 contract,
   * section 4), for a UI that shows the adjusted image itself.
   */
  imageAdjustCoefficients,
} from '@vector-studio/contracts';

// MVP M8 contract, M8-T2 and M8-T3: every type export of `editor-core`, type only and with its
// name unchanged, so a consumer of this package alone can name every type of the public API.
// Values other than those above are not re-exported, not even as type-only names.
// `tests/unit/m8-u2-react-api.test.ts` compares this list with the exports of `editor-core`'s
// built entry and compiles a consumer of this entry that names every type in its reach.
export type {
  AlignEdge,
  ArcRecipe,
  ArcValues,
  Arrow,
  BindingKey,
  BindingRef,
  Bindings,
  BooleanNode,
  BooleanOp,
  BooleanState,
  AutoLayout,
  AutoLayoutPatch,
  AxisSizing,
  CameraApplyResult,
  Color,
  ColorStyle,
  NamedTextStyle,
  Command,
  CommandResult,
  Constraint,
  ComponentProperties,
  ComponentProperty,
  ComponentPropertyType,
  Constraints,
  ContainerNodeV8,
  CornerRadii,
  CustomNodeType,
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
  LayoutGridBand,
  LayoutGridGeometry,
  LayoutGridLine,
  UniformLayoutGrid,
  InnerShadowEffect,
  DiagnosticEvent,
  DistanceLine,
  DistanceOverlay,
  RequestEvent,
  DistributeAxis,
  DocumentChangeCause,
  DocumentCommand,
  DocumentErrorCode,
  DocumentV8,
  Editor,
  EditorErrorCode,
  EditorEvent,
  EditorGesture,
  EditorOptions,
  EditorSnapshot,
  EllipseNodeV6,
  EllipseNodeV8,
  ExportNode,
  CssExport,
  ExportOmission,
  ExportScene,
  OutlineItem,
  OutlineScene,
  Extension,
  ExtensionApi,
  ExtensionCommand,
  ExtensionCommandBuilder,
  ExtensionSummary,
  ExtensionTool,
  FillRule,
  Frame,
  FrameNodeV6,
  FrameLayout,
  FrameNodeV8,
  Gradient,
  GradientEditState,
  GradientKind,
  GradientOverlay,
  CornerHandles,
  SpacingDrag,
  SpacingHandle,
  SpacingHandles,
  SelectionSpacing,
  ColorPlace,
  SelectionColors,
  ArcHandles,
  GradientSlot,
  GradientSpread,
  GradientStop,
  GroupNode,
  GroupNodeV8,
  HistoryState,
  IdSource,
  ImageAsset,
  ImageAssetInput,
  ContentFlip,
  ImageAdjust,
  ImageCrop,
  ImageCropOverlay,
  ImageAdjustPatch,
  ImageCropPatch,
  ImageCropState,
  ImagePaint,
  ImageScaleMode,
  FillPaint,
  ImageMimeType,
  InputEvent,
  InstanceNodeV5,
  InstanceNodeV8,
  JsonValue,
  KeyBinding,
  LayerBlurEffect,
  LayerTypography,
  LayoutLimits,
  LayoutLimitsPatch,
  LayoutSizing,
  LeafNodeV8,
  LineNodeV6,
  LineNodeV8,
  ModelErrorCode,
  Modifiers,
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
  OverrideTypographyInput,
  NodePropertyRefs,
  NodeSizing,
  NodeProps,
  NodeV8,
  PagePoint,
  PageV1,
  PageV2,
  PageV3,
  PageV4,
  PageV5,
  PageV6,
  PageGrid,
  PageV8,
  Paint,
  PathAnchor,
  PathAnchorRef,
  PathData,
  PathEditAnchor,
  PageCorners,
  PathCommands,
  PathEditOverlay,
  PathEditState,
  PathNodeV6,
  PathNodeV8,
  PathStroke,
  PathStyle,
  PathVerb,
  Placement,
  Platform,
  PrimitiveGeometry,
  PrimitiveStyle,
  Quad,
  Query,
  QueryResult,
  PropertyRefs,
  PropertyValue,
  PropertyValues,
  RectangleNodeV6,
  RectangleNodeV8,
  RenderCamera,
  RenderCameraState,
  RenderChangeSet,
  RenderChildOrder,
  RenderNodeSnapshot,
  RenderSceneSnapshot,
  RendererSceneSynchronization,
  ReorderOp,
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
  Segment,
  SelectionHandles,
  SessionCommand,
  SnapOverlay,
  StarCreateArgs,
  SectionNode,
  ShapeRecipe,
  Stroke,
  StrokeAlign,
  StrokeCap,
  StrokeJoin,
  StrokePatch,
  StrokeSide,
  StrokeSides,
  StyleProps,
  SvgImport,
  SvgImportOptions,
  SvgTextMeasure,
  SvgTextRun,
  SymbolNodeV6,
  SymbolNodeV8,
  SymbolSetNode,
  TextAffinity,
  TextCaret,
  TextEditOverlay,
  TextEditPending,
  TextEditState,
  TextFaceWeight,
  TextLayoutAlign,
  TextLayoutCluster,
  TextLayoutLine,
  TextLayoutPort,
  TextLayoutRequest,
  TextLayoutResult,
  TextLayoutRun,
  TextNode,
  TextNodeV8,
  TextOverride,
  TextFlag,
  TextFlags,
  TextCase,
  TextListKind,
  TextMatch,
  TextListLevel,
  TextParagraph,
  TextStyleKey,
  TextTraits,
  Typography,
  TextWeight,
  TextRun,
  TextRunStyle,
  TextStyle,
  TextStylePatch,
  TypographyInput,
  ToolApi,
  ToolGesture,
  ToolId,
  ToolName,
  ToolOverlay,
  Variable,
  VariableAlias,
  VariableMode,
  VariableSet,
  VariableValue,
  ViewportSize,
} from '@vector-studio/editor-core';
