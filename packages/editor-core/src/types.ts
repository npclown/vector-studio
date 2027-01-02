import type {
  PathStroke,
  RenderCamera,
  RendererSceneSynchronization,
  SceneAffine,
  SceneBlendMode,
  SceneClip,
  SceneEffect,
  ScenePaint,
  ScenePathGeometry,
  SceneTextRun,
  SceneRejectionReason,
  TextLayoutResult,
} from '@vector-studio/contracts';
import type {
  AutoLayout,
  LayoutLimits,
  LayoutSizing,
  Arrow,
  BindingKey,
  BindingRef,
  BooleanOp,
  Color,
  ComponentPropertyType,
  Constraints,
  CornerRadii,
  DocumentErrorCode,
  DocumentV8,
  Effect,
  ExportSetting,
  FillRule,
  Frame,
  Gradient,
  ImageAdjust,
  JsonValue,
  ModelErrorCode,
  NodeOverride,
  NodeV8,
  OverrideTypography,
  PageV2,
  Paint,
  PropertyRefs,
  PropertyValue,
  BlendMode,
  ContainerBlendMode,
  Fill,
  FillPaint,
  ImageAsset,
  ImageMimeType,
  ImageScaleMode,
  PathVerb,
  ShapeRecipe,
  Stroke,
  StrokeAlign,
  StrokeSide,
  TextStyleKey,
  TextTraits,
  Typography,
  TextNodeV8,
  TextListKind,
  TextParagraph,
  TextRun,
  TextRunStyle,
  Variable,
  VariableAlias,
  VariableValue,
  Guide,
  PageGrid,
  LayoutGrid,
  PathData,
} from '@vector-studio/model';

// Public command, query and event shapes (P5 plan, sections 4.1 to 4.3; MVP M1 contract,
// sections 3 and 4).

export type ToolName =
  | 'select'
  /** V-108 contract, section 3: the select tool whose handle drag scales the selection. */
  | 'scale'
  /** V-145 contract, V145-T1: a drag moves the view. */
  | 'hand'
  | 'rectangle'
  | 'ellipse'
  | 'line'
  | 'frame'
  /** V-174 contract, V174-C6: draws a section around what lies in its box. */
  | 'section'
  | 'path'
  | 'text'
  /** V-40: the freehand pencil and the regular polygon tools. */
  | 'pencil'
  | 'polygon'
  /** V-110: the star tool, present when the `ext.star` node type is registered. */
  | 'star'
  /** V-39 contract, E7. */
  | 'eyedropper';

/**
 * A built-in tool name or a registered extension tool ID (MVP M2 contract, section 7; M2-Q13).
 * `string & {}` keeps the built-in names visible to editors while any string is accepted.
 */
export type ToolId = ToolName | (string & {});

export type PagePoint = Readonly<{ x: number; y: number }>;
export type Modifiers = Readonly<{ shift: boolean; alt: boolean; meta: boolean; ctrl: boolean }>;

/**
 * Pointer, key and wheel input with page-space points (P5; MVP M2 contract, M2-I1). Navigation,
 * the active tool and the keymap receive it in the M2-I2 order.
 */
export type InputEvent =
  | Readonly<{
      kind: 'pointerdown';
      point: PagePoint;
      modifiers: Modifiers;
      /** 0 primary (default), 1 middle; other buttons are ignored and not consumed. */
      button?: number;
    }>
  | Readonly<{ kind: 'pointermove' | 'pointerup'; point: PagePoint; modifiers: Modifiers }>
  | Readonly<{
      kind: 'keydown';
      key: string;
      /** `KeyboardEvent.code`. */
      code?: string;
      repeat?: boolean;
      /** `KeyboardEvent.isComposing`. */
      composing?: boolean;
      /**
       * Set by the host from `KeyboardEvent.keyCode === 229` (MVP M6b contract, section 5.1,
       * rule 1): an IME is processing the key. Read in text edit mode only.
       */
      ime?: boolean;
      /**
       * `KeyboardEvent.timeStamp`: milliseconds on any steady clock (V-73 contract, V73-I1). Two
       * opacity digits make one number only when both have it.
       */
      time?: number;
      modifiers: Modifiers;
    }>
  | Readonly<{ kind: 'keyup'; key: string; code?: string; modifiers: Modifiers }>
  /** CSS pixels; the host converts line and page delta modes. */
  | Readonly<{
      kind: 'wheel';
      point: PagePoint;
      deltaX: number;
      deltaY: number;
      modifiers: Modifiers;
    }>
  | Readonly<{ kind: 'doubleclick'; point: PagePoint; modifiers: Modifiers }>
  | Readonly<{ kind: 'pointercancel'; modifiers: Modifiers }>
  /**
   * Text from `beforeinput` `insertText` (MVP M6b contract, section 5.3, M6b-Q3 (a)), valid in
   * text edit mode only; outside it fails with `editor.no-text-edit`. It never reaches a tool.
   */
  | Readonly<{ kind: 'textinput'; text: string }>
  /**
   * IME composition (MVP M6b contract, sections 5.3 and 7), valid in text edit mode only:
   * `compositionstart` begins the text gesture over the selection, each `compositionupdate`
   * replaces the composing text with its normalized `data` (cause `gesture-update`), and
   * `compositionend` replaces with its own `data`, then commits. Outside edit mode each fails
   * with `editor.no-text-edit`; none reaches a tool.
   */
  | Readonly<{ kind: 'compositionstart' }>
  | Readonly<{ kind: 'compositionupdate'; data: string }>
  | Readonly<{ kind: 'compositionend'; data: string }>;

/** Which `EditorOptions.platform` `Mod` resolves for: `Meta` on `mac`, else `Ctrl`. */
export type Platform = 'mac' | 'other';

/**
 * A key binding (M2 contract, section 7): a chord of `+`-separated modifiers (`Mod`, `Ctrl`,
 * `Meta`, `Alt`, `Shift`) and one key token, and a built-in action name or an extension command
 * ID; `action: null` unbinds the chord in a later layer.
 */
export type KeyBinding = Readonly<{ chord: string; action: string | null; args?: JsonValue }>;

/** The CSS pixel size of the canvas the viewport shows. */
export type ViewportSize = Readonly<{ width: number; height: number }>;

/** A path-tool anchor; `in` and `out` are its handles, null for a corner. */
export type PathAnchor = Readonly<{
  point: PagePoint;
  in: PagePoint | null;
  out: PagePoint | null;
}>;

/**
 * An anchor of a path's anchor model (MVP M3 contract, section 2): subpath `subpath` (from 0)
 * and its anchor `anchor` (from 0), both integers in range.
 */
export type PathAnchorRef = Readonly<{ subpath: number; anchor: number }>;

/**
 * Path edit mode (MVP M3 contract, section 4): the edited `path` node and its anchor selection,
 * canonical (sorted by `(subpath, anchor)` without repeats). Session state, never history.
 */
export type PathEditState = Readonly<{ id: string; anchors: readonly PathAnchorRef[] }>;

/**
 * The `pathCommands` query (V-177 contract, V177-K4): whether the actions `cutPath` and `joinPaths`
 * would act on the current selection.
 */
export type PathCommands = Readonly<{ cut: boolean; join: boolean }>;

/**
 * An anchor of the path overlay in page space (section 5.1): `in` and `out` are its visible
 * handles only (its anchor or the other end of that side's segment is selected), else null;
 * `mirrored` is the section 2 test on both handles, visible or not.
 */
export type PathEditAnchor = PathAnchor & Readonly<{ selected: boolean; mirrored: boolean }>;

/**
 * The `pathOverlay` query (section 5.1): the edited path's anchor model in page space, one entry
 * per anchor (anchor 0 of an explicitly closed subpath once), from which the select tool picks
 * its edit-mode targets.
 */
export type PathEditOverlay = Readonly<{
  id: string;
  subpaths: readonly Readonly<{ closed: boolean; anchors: readonly PathEditAnchor[] }>[];
}>;

/** Members of an image paint's crop to change (V83-E1). */
export type ImageCropPatch = Readonly<{ x?: number; y?: number; zoom?: number }>;

/** Values of an image paint's `adjust` to change; 0 removes one (V-134 contract, V134-C1). */
export type ImageAdjustPatch = ImageAdjust;

/** Crop mode (V-83 contract, V83-E3): the node whose image is moved. Session, never history. */
export type ImageCropState = Readonly<{ id: string }>;

/** Four page points: top-left, top-right, bottom-right and bottom-left. */
export type PageCorners = readonly [PagePoint, PagePoint, PagePoint, PagePoint];

/**
 * The `imageCropOverlay` query (V83-E4), in page space. `corners` are those of the whole image, in
 * the image's own order, so a flip or rotation shows in it; `box` those of the node's frame;
 * `outline` the shape its fills cover, `points` holding one page point per `move` and `line` and
 * three per `cubic`.
 */
export type ImageCropOverlay = Readonly<{
  id: string;
  /** The image's key in the document's table. */
  image: string;
  corners: PageCorners;
  box: PageCorners;
  outline: Readonly<{ verbs: PathData['verbs']; points: readonly PagePoint[] }>;
  fillRule: PathData['fillRule'];
}>;

/**
 * Which gradient of a node (V-91 contract, V91-E1): of a fill or a stroke, counted from the bottom,
 * or of a text's characters `[start, end)`.
 */
export type GradientSlot =
  | Readonly<{ kind: 'fill' | 'stroke'; index: number }>
  | Readonly<{ kind: 'text'; start: number; end: number }>;

/** Gradient edit mode (V91-E1): the gradient with handles on the canvas. Session, never history. */
export type GradientEditState = Readonly<{ id: string; paint: GradientSlot }>;

/**
 * The `gradientOverlay` query (V91-E2, V133-H4), in page space: the ends of the gradient's line, the
 * end of its second axis (`second`), its stops, and the corners of the node's frame. A stop's
 * `point` lies on the line; for an angular gradient on the ring, the ellipse about `start` with the
 * conjugate half-axes `end - start` and `second - start`. A stop's handle is centred `stopDistance`
 * screen pixels from its point along the stop's unit vector `normal`: the overlay's own `normal`,
 * across the line, but for an angular gradient, where it points away from the centre.
 */
export type GradientOverlay = Readonly<{
  id: string;
  kind: Gradient['kind'];
  start: PagePoint;
  end: PagePoint;
  second: PagePoint;
  stops: readonly Readonly<{
    offset: number;
    color: Color;
    point: PagePoint;
    normal: PagePoint;
  }>[];
  normal: PagePoint;
  stopDistance: number;
  box: PageCorners;
}>;

/**
 * The `cornerHandles` query (V107-H3), in page space: the handle inside each corner of the one
 * selected rectangle, frame or component, in the order of `cornerRadii`, with the radii as drawn
 * and `max`, half the shorter side: the limit of a drag of all four corners.
 */
export type CornerHandles = Readonly<{
  id: string;
  points: PageCorners;
  radii: CornerRadii;
  max: number;
}>;

/**
 * The `arcHandles` query (V131-H2), in page space: the handles inside the one selected ellipse or
 * arc that set where it starts and ends and the size of its hole.
 */
export type ArcHandles = Readonly<{
  id: string;
  start: PagePoint;
  end: PagePoint;
  ratio: PagePoint;
}>;

/** A handle of `spacingHandles`: its point, and the area its value fills, both in page space. */
export type SpacingHandle = Readonly<{ point: PagePoint; band: PageCorners }>;

/**
 * The spacing drag of the select tool (V148-H4): the padding side (0 to 3: top, right, bottom,
 * left) or the space of the press, the sides the drag writes with the keys held now (empty for a
 * gap), and the value the document holds for the dragged side or the gap.
 */
export type SpacingDrag = Readonly<{
  kind: 'padding' | 'gap';
  index: number;
  sides: readonly number[];
  value: number;
}>;

/**
 * The `spacingHandles` query (V148-H4): the handles of the one selected auto-layout frame or
 * component, for its four paddings (top, right, bottom, left) and for the spaces between
 * neighbouring children. A space's `index` is the place of its first child among the children in
 * the flow. A band's corners run from the top left clockwise in the frame's own axes.
 */
export type SpacingHandles = Readonly<{
  id: string;
  direction: AutoLayout['direction'];
  gap: number;
  padding: readonly (SpacingHandle & Readonly<{ value: number }>)[];
  gaps: readonly (SpacingHandle & Readonly<{ index: number }>)[];
  /** The spacing drag from its press to its end, else null. */
  drag: SpacingDrag | null;
}>;

/**
 * One match of the `findText` query (V-154 contract, V154-E1): `text` is the whole text of the
 * place where the words are stored, and `[start, end)` the match in it.
 */
export type TextMatch = Readonly<{
  page: string;
  /** The text layer, or the instance. */
  id: string;
  /** For an instance's stored text: its key in `textOverrides`. */
  layer?: string;
  /** For a property value: the property, and the key in `overrides` for a nested instance. */
  property?: Readonly<{ id: string; nested?: string }>;
  text: string;
  start: number;
  end: number;
  /** The layer or a container above it is hidden. */
  hidden: boolean;
  /** Why `replaceText` leaves it: a lock on it or above it, or words that follow a variable. */
  blocked: 'locked' | 'variable' | null;
}>;

/**
 * The `selectionSpacing` query (V151-Q0): how many columns and rows the selected layers stand in,
 * and the space between the columns (`horizontal`) and between the rows (`vertical`) in page units,
 * negative where they overlap. A space is null with one column or row, and when the spaces differ.
 */
export type SelectionSpacing = Readonly<{
  columns: number;
  rows: number;
  horizontal: number | null;
  vertical: number | null;
}>;

/**
 * One colour of a layer (V153-T1): of the fill at an index (bottom first), of the stroke at an
 * index (0 is `stroke`, then `moreStrokes`) or of the text run that holds a UTF-16 offset; `stop`
 * is the index of a stop when the paint there is a gradient.
 */
export type ColorPlace = Readonly<{
  node: string;
  slot: Readonly<{ fill: number }> | Readonly<{ stroke: number }> | Readonly<{ text: number }>;
  stop?: number;
}>;

/**
 * The `selectionColors` query (V153-Q0): the colours that the selected layers and their content
 * use, in the order of their first places, and the number of layers that hold one. A row with
 * `ref` holds the places bound to that style or variable; `color` is the one at `first`.
 */
export type SelectionColors = Readonly<{
  rows: readonly Readonly<{ color: Color; uses: number; first: ColorPlace; ref?: BindingRef }>[];
  layers: number;
}>;

/** Which line a caret at a soft wrap is drawn on (MVP M6b contract, section 2). */
export type TextAffinity = 'downstream' | 'upstream';

/**
 * A text caret (M6b contract, section 2): `anchor` and `focus` are UTF-16 offsets on stops
 * (section 4.1); `affinity` matters only when collapsed at a soft wrap.
 */
export type TextCaret = Readonly<{ anchor: number; focus: number; affinity: TextAffinity }>;

/**
 * The style a new text node takes (M6b-S2): one run's family, size, colour, weight and flags. It
 * holds no `case` (V115-E1).
 */
export type TextStyle = Readonly<{ family: string; size: number; color: Paint }> &
  Omit<TextTraits, 'case'>;

/**
 * The fields `setText` and `setTextStyle` set on characters. A `link` of `null` removes the link
 * (V161-K3), a `letterSpacing` of `null` gives the characters the text's own again (V161-R5).
 */
export type TextStylePatch = Readonly<
  Partial<Omit<TextRunStyle, 'link' | 'letterSpacing'>> & {
    link?: string | null;
    letterSpacing?: number | null;
  }
>;

/** What `setInstanceTypography` changes (V172-C1): one or more keys, `null` removing one. */
export type OverrideTypographyInput = Readonly<{
  [Key in keyof OverrideTypography]?: OverrideTypography[Key] | null;
}>;

/**
 * A typography as a command takes it (V81-E1): `weight` 400 and `italic` `false` are dropped, and a
 * `lineHeightPx` of `null`, or a `lineHeight` without one, removes the style's (V161-H2).
 */
export type TypographyInput = Omit<Typography, 'italic' | 'lineHeightPx'> &
  Readonly<{ italic?: boolean; lineHeightPx?: number | null }>;

/** A text node the text tool placed but nothing created yet (M6b contract, section 3.2). */
export type TextEditPending = Readonly<{
  parent: string;
  index: number;
  /** Page space, rotation 0. */
  frame: Frame;
  /** `fixed` for a dragged box at least one line high (V82-R1). */
  sizing: TextNodeV8['sizing'];
  style: TextStyle;
  /** V70-E5, V112-E3: the first text's paragraphs are lists of this kind. */
  list?: TextListKind;
}>;

/**
 * Text edit mode (M6b-S1): session state, never history. Exactly one of `id` and `pending` is
 * null; `anchor` and `focus` are on stops of the edited text.
 */
export type TextEditState = Readonly<{
  id: string | null;
  pending: TextEditPending | null;
  anchor: number;
  focus: number;
  affinity: TextAffinity;
  composition: Readonly<{ start: number; end: number }> | null;
  /**
   * V-49 contract, V49-E2: the weight and flags the next typed text takes instead of those of the character
   * before the caret (an explicit `false` turns one off); absent when none differs.
   */
  typing?: TextTraits;
}>;

/** Four page points in order: a box's top-left, top-right, bottom-right and bottom-left. */
export type Quad = readonly [PagePoint, PagePoint, PagePoint, PagePoint];

/**
 * The `textEditOverlay` query (M6b contract, section 4.5), in page space: the collapsed caret
 * (null for a non-empty selection), the selection's quads per line, the composition underline
 * segments, and `inputRect`, the axis-aligned top-left and height of the focus caret's segment.
 */
export type TextEditOverlay = Readonly<{
  id: string | null;
  caret: readonly [PagePoint, PagePoint] | null;
  selection: readonly Quad[];
  composition: readonly (readonly [PagePoint, PagePoint])[];
  inputRect: Readonly<{ x: number; y: number; height: number }>;
}>;

/** Tool state the host UI draws over the canvas; it is never document content. */
export type ToolOverlay =
  | Readonly<{ kind: 'marquee'; frame: Frame }>
  | Readonly<{ kind: 'path'; anchors: readonly PathAnchor[] }>
  /**
   * The eyedropper's hover (V-39 contract, E7): the pointer's last page point and the colour
   * `sampleColor` gives there, or null over nothing.
   */
  | Readonly<{ kind: 'eyedropper'; point: PagePoint; color: Color | null }>;

/** A page-space segment of the snap overlay. */
export type Segment = Readonly<{ a: PagePoint; b: PagePoint }>;

/**
 * The snap overlay (M2 contract, section 4.2), in page space: alignment guides, equal-spacing
 * gaps and the snapped rotation angle of the current gesture update. Null when nothing snapped;
 * cleared when the gesture commits or cancels.
 */
export type SnapOverlay = Readonly<{
  guides: readonly Segment[];
  gaps: readonly Segment[];
  /**
   * The resulting page rotation of a one-node rotation that snapped (angle snap or Shift step),
   * the stepped angle of a several-node Shift rotation, else null.
   */
  angle: number | null;
}>;

/** A line of the `distances` query: `a` is the end on the selection's side (V100-Q7). */
export type DistanceLine = Readonly<{ a: PagePoint; b: PagePoint; distance: number }>;

/**
 * The `distances` query (V-100 contract, section 2), in page space: the node measured to, the
 * page-aligned boxes of the selection (`from`) and of that node (`to`), at most four lines
 * between their sides with their lengths in page units, and the extensions of the lines that end
 * beside the target. The host draws it; it is never document content.
 */
export type DistanceOverlay = Readonly<{
  target: string;
  from: Frame;
  to: Frame;
  lines: readonly DistanceLine[];
  extensions: readonly Segment[];
}>;

/** A prop that the node's type does not have is `editor.invalid-command`. */
export type NodeProps = Readonly<{
  name?: string;
  /** V35-S5: replaces all fills by this one fill (opacity 1, `normal`), or none. */
  fill?: FillPaint | null;
  /** V35-S5: replaces the fills; with `fill` it is `editor.invalid-command`. */
  fills?: readonly Fill[];
  blendMode?: ContainerBlendMode;
  stroke?: Stroke | null;
  opacity?: number;
  visible?: boolean;
  /** V31-E4: `false` removes the key (V31-S1). */
  locked?: boolean;
  /** Custom nodes only. */
  data?: JsonValue;
  /** Rectangles, frames and symbols; four zeros remove them from the latter two (V87-C1). */
  cornerRadii?: CornerRadii;
  /** Rectangles, frames and symbols (V170-S3): above 0 and at most 1; 0 removes it. */
  cornerSmoothing?: number;
  /** Lines and paths only; `none` removes the key from a path (V168-E1). */
  startArrow?: Arrow;
  endArrow?: Arrow;
  constraints?: Constraints;
  /** Frames and symbols only (V-38 contract, V38-C2); an empty list removes them. */
  layoutGrids?: readonly LayoutGrid[];
  /** Frames and symbols only (V84-C1): `true` removes the key. */
  clipContent?: boolean;
  /** Booleans only (V129-E2). */
  op?: BooleanOp;
}>;

/**
 * A stroke patch of `setStyle` (MVP M4 contract, section 4.2): any subset of the stroke keys,
 * merged over the node's stroke, or over `DEFAULT_PATH_STROKE` (line, path, custom) or
 * `DEFAULT_SHAPE_STROKE` (other types) when it has none.
 */
export type StrokePatch = Readonly<
  Partial<Omit<Stroke, 'align' | 'sides'>> & {
    /** V71-E1: `center` removes the position. */
    align?: 'center' | StrokeAlign;
    /**
     * V167-E1: merged side by side. A number is a side's own width and `null` removes it, so the
     * side takes `width` again; `null` for `sides` removes every own width; `'own'` gives each side
     * without one its present width.
     */
    sides?: Readonly<Partial<Record<StrokeSide, number | null>>> | 'own' | null;
  }
>;

/**
 * The appearance `setStyle` sets (section 4.2): at least one key. A key applies to each listed
 * node whose type has that prop, and other nodes are left unchanged; `stroke: null` removes it.
 */
export type StyleProps = Readonly<{
  fill?: FillPaint | null;
  fills?: readonly Fill[];
  /** V35-C1: `passThrough` applies to groups, mask groups, frames, symbols, sets and instances only. */
  blendMode?: ContainerBlendMode;
  /** The bottom stroke; `null` removes every stroke (V86-E2). */
  stroke?: StrokePatch | null;
  /** V86-E2: the whole list, bottom first, at most 16; not together with `stroke`. */
  strokes?: readonly Stroke[];
  opacity?: number;
  cornerRadii?: CornerRadii;
  /** Rectangles, frames and symbols (V170-S3): above 0 and at most 1; 0 removes it. */
  cornerSmoothing?: number;
  /** V84-C1: whether a frame or symbol cuts its content at its box; other nodes keep theirs. */
  clipContent?: boolean;
}>;

/**
 * Optional placement of a new node (M1 contract, section 4.1). The command's frames and points
 * are in page space and are mapped into the parent's local space; `rotation` is the node's page
 * rotation (radians, clockwise), so its stored rotation is this minus the parent chain's.
 */
export type Placement = Readonly<{
  rotation?: number;
  /** A page or container; defaults to the active page. */
  parent?: string;
  /** Into the parent's children, `0..children.length`; defaults to the top. */
  index?: number;
}>;

/**
 * V-32 contract, V32-E1: an image asset as a command takes it. The host reads `width` and
 * `height` from the file header and computes `key`, the lowercase hex SHA-256 of the decoded
 * bytes, so commands stay synchronous.
 */
export type ImageAssetInput = Readonly<{
  key: string;
  mimeType: ImageMimeType;
  width: number;
  height: number;
  data: string;
}>;

/**
 * `setLayout`'s patch of a frame's auto layout: `false` turns wrapping, the room of the strokes or
 * the reverse stacking off, and `counterGap: null` makes the space between lines follow `gap`
 * (V-78 contract, V78-E7; V-169 contract, V169-E1).
 */
export type AutoLayoutPatch = Readonly<
  Partial<Omit<AutoLayout, 'wrap' | 'counterGap' | 'strokesInLayout' | 'firstOnTop'>> & {
    wrap?: boolean;
    counterGap?: number | null;
    strokesInLayout?: boolean;
    firstOnTop?: boolean;
  }
>;

/** `setLayout`'s patch of a node's size limits: `null` removes one (V-78 contract, V78-E7). */
export type LayoutLimitsPatch = Readonly<{ [K in keyof LayoutLimits]?: number | null }>;

/** Commands that change the document; each successful one is one transaction. */
export type DocumentCommand =
  | (Readonly<{
      type: 'createRectangle';
      frame: Frame;
      name?: string;
      fill?: FillPaint | null;
      fills?: readonly Fill[];
      stroke?: Stroke | null;
      cornerRadii?: CornerRadii;
      /** V170-S3: 0 (none) to 1. */
      cornerSmoothing?: number;
    }> &
      Placement)
  | (Readonly<{
      type: 'createEllipse';
      frame: Frame;
      name?: string;
      fill?: FillPaint | null;
      fills?: readonly Fill[];
      stroke?: Stroke | null;
    }> &
      Placement)
  | (Readonly<{
      type: 'createShape';
      /**
       * V-131 contract, V131-C1: a path in `frame` made from a polygon or an arc of the ellipse,
       * which `setNodeShape` can change; fill, stroke and place as `createEllipse` takes them.
       */
      frame: Frame;
      shape: ShapeRecipe;
      name?: string;
      fill?: FillPaint | null;
      fills?: readonly Fill[];
      stroke?: Stroke | null;
    }> &
      Placement)
  | (Readonly<{
      type: 'createLine';
      /** Page-space endpoints. */
      start: PagePoint;
      end: PagePoint;
      name?: string;
      stroke?: Stroke | null;
      startArrow?: Arrow;
      endArrow?: Arrow;
    }> &
      Placement)
  | (Readonly<{
      type: 'createFrame';
      frame: Frame;
      name?: string;
      fill?: FillPaint | null;
      fills?: readonly Fill[];
      stroke?: Stroke | null;
      /** V170-S3: 0 (none) to 1; it shows once the frame has round corners. */
      cornerSmoothing?: number;
    }> &
      Placement)
  /**
   * V-174 contract, V174-C1: a section, by default with one grey fill and no stroke. `parent` is a
   * page or a section (`editor.invalid-parent` otherwise), and `rotation` may only be 0.
   */
  | (Readonly<{
      type: 'createSection';
      frame: Frame;
      name?: string;
      fills?: readonly Fill[];
      stroke?: Stroke | null;
    }> &
      Placement)
  | (Readonly<{
      type: 'createPath';
      verbs: readonly PathVerb[];
      /** Interleaved page-space x, y; the frame is their bounding box (plan section 3.1). */
      points: readonly number[];
      fillRule?: FillRule;
      name?: string;
      fill?: FillPaint | null;
      fills?: readonly Fill[];
      stroke?: Stroke | null;
      /** The ends of every open subpath (V168-S3). */
      startArrow?: Arrow;
      endArrow?: Arrow;
    }> &
      Placement)
  | (Readonly<{
      type: 'createCustomNode';
      customType: string;
      frame: Frame;
      /** Defaults to the extension's `defaults()`. */
      data?: JsonValue;
      name?: string;
      fill?: FillPaint | null;
      fills?: readonly Fill[];
      stroke?: Stroke | null;
    }> &
      Placement)
  | Readonly<{
      type: 'setFrames';
      /** Parent-local frames; `rotation` defaults to the node's current one. */
      frames: readonly Readonly<{ id: string; frame: Frame; rotation?: number }>[];
    }>
  | Readonly<{ type: 'setNodeProps'; id: string; props: NodeProps }>
  /**
   * V-131 contract, V131-E1 and E2: writes the `shape` of a path that has one of the same kind,
   * and its points with it. An arc on an `ellipse` makes it such a path, with its ID and style.
   */
  | Readonly<{ type: 'setNodeShape'; id: string; shape: ShapeRecipe }>
  /**
   * V145-P1: a rectangle or an ellipse becomes a path with the outline it is drawn with, in place
   * and under its ID (`editor.not-a-shape` for another type).
   */
  | Readonly<{ type: 'convertToPath'; id: string }>
  /**
   * V-31 contract, V31-E4: sets `locked` and/or `visible` on nodes of the active page in one
   * transaction (one undo step); `locked: false` removes the key; returns empty `ids`.
   */
  | Readonly<{ type: 'setLayerState'; ids: readonly string[]; locked?: boolean; visible?: boolean }>
  /**
   * V-166 contract, V166-C1: locks each node of `ids`, nodes of the active page, in its ratio of
   * width to height (`aspectLock: true`), or frees it with `lock: false`, in one undo step; no step
   * when every node already has that state. It changes no frame, and holds only what the editor's
   * own resize handles do: `setFrames` does not read it. Returns empty `ids`.
   */
  | Readonly<{ type: 'setAspectLock'; ids: readonly string[]; lock: boolean }>
  /**
   * V-165 contract, V165-C1: replaces the export settings of each node of `ids`, nodes of the
   * active page, by `settings` (at most 16), and removes them with `null` or an empty list, in one
   * undo step; no step when every node has equal ones. A setting is stored without a `scale` of 1
   * and an empty `suffix`. Returns empty `ids`.
   */
  | Readonly<{
      type: 'setExportSettings';
      ids: readonly string[];
      settings: readonly ExportSetting[] | null;
    }>
  /**
   * Sets appearance on nodes of the active page at any depth in one transaction (MVP M4
   * contract, section 4.2); returns empty `ids`, and a change of no value records no step.
   */
  | Readonly<{ type: 'setStyle'; ids: readonly string[]; style: StyleProps }>
  /**
   * Applies the style of the last `copyStyle` to `ids`, by default the selected nodes that are not
   * locked (V-54 contract, V54-E2); `editor.empty-clipboard` without one.
   */
  | Readonly<{ type: 'pasteStyle'; ids?: readonly string[] }>
  | Readonly<{ type: 'deleteNodes'; ids: readonly string[] }>
  /**
   * Puts siblings into a new container. A `section` takes siblings on a page or in a section, and
   * leaves 80 page units around their bounds (V174-C2).
   */
  | Readonly<{
      type: 'groupNodes';
      ids: readonly string[];
      kind: 'group' | 'maskGroup' | 'frame' | 'section';
    }>
  /**
   * E41 contract, section 6: appends the default effect of `kind` to each node (one step); past
   * E41-S3's and V36-S2's limits (8 effects, one layer blur, one background blur) it refuses with
   * `editor.effect-limit`.
   */
  | Readonly<{ type: 'addEffect'; ids: readonly string[]; kind: Effect['kind'] }>
  /**
   * Patches the effect at `index` of each listed node that has one (a toggle sets `visible`). A
   * `kind` patch changes the kind within its family (V-36 contract, section 6): shadows keep
   * their fields, blurs their radius, and a node whose effect is in the other family is left
   * unchanged.
   */
  | Readonly<{
      type: 'setEffect';
      ids: readonly string[];
      index: number;
      patch: Readonly<{
        kind?: Effect['kind'];
        visible?: boolean;
        color?: Color;
        offsetX?: number;
        offsetY?: number;
        radius?: number;
        /** A shadow only, -1,000 to 1,000; 0 removes the key (V109-C1). */
        spread?: number;
      }>;
    }>
  /** Removes the effect at `index` of each listed node that has one. */
  | Readonly<{ type: 'removeEffect'; ids: readonly string[]; index: number }>
  /**
   * V-35 contract, V35-C1: appends a fill (the default paint, opacity 1, `normal`) to each
   * listed node that takes fills (one step); at 16 fills it refuses with `editor.fill-limit`.
   */
  | Readonly<{ type: 'addFill'; ids: readonly string[] }>
  /**
   * Gives `to` to every place with the colour `from` in the listed layers and their content:
   * fills, strokes, text and gradient stops (V153-C1, C2). A colour `from` leaves places bound to
   * a style or variable alone; a reference `from` changes the places bound to it, which loses the
   * binding where the value changed. Relative: inside a gesture it goes through `replace`.
   */
  | Readonly<{
      type: 'replaceColor';
      ids: readonly string[];
      from: Color | BindingRef;
      to: Color;
    }>
  /** Patches the fill at `index` (bottom first) of each listed node that has one. */
  | Readonly<{
      type: 'setFill';
      ids: readonly string[];
      index: number;
      patch: Readonly<{
        paint?: FillPaint;
        visible?: boolean;
        opacity?: number;
        blendMode?: BlendMode;
      }>;
    }>
  /** Removes the fill at `index` of each listed node that has one. */
  | Readonly<{ type: 'removeFill'; ids: readonly string[]; index: number }>
  /** Moves the fill at `from` to `to` on each listed node that has both indices. */
  | Readonly<{ type: 'moveFill'; ids: readonly string[]; from: number; to: number }>
  /**
   * V-86 contract, V86-E1: adds the default stroke of each listed node's type on top of its
   * strokes (one step); at 16 strokes it refuses with `editor.stroke-limit`.
   */
  | Readonly<{ type: 'addStroke'; ids: readonly string[] }>
  /** V94-E2: the top fill and the top stroke of each layer exchange their paints. */
  | Readonly<{ type: 'swapFillStroke'; ids: readonly string[] }>
  /** Patches the stroke at `index` (bottom first, `stroke` is 0) of each listed node with one. */
  | Readonly<{ type: 'setStroke'; ids: readonly string[]; index: number; patch: StrokePatch }>
  /** Removes the stroke at `index` of each listed node that has one. */
  | Readonly<{ type: 'removeStroke'; ids: readonly string[]; index: number }>
  /** Moves the stroke at `from` to `to` on each listed node that has both indices. */
  | Readonly<{ type: 'moveStroke'; ids: readonly string[]; from: number; to: number }>
  /**
   * V-34 contract, section 5: patches the auto layout of the listed frames and components (V-125
   * contract, V125-C1) that have it (`null`
   * removes it; in a patch `false` for a flag and `counterGap: null` remove those keys, V-78
   * contract, V78-E7; removing the auto layout of one with `firstOnTop` writes its children in the
   * order in which they were drawn, V-169 contract, V169-S6) and the `layoutSizing` of every listed node, in one transaction.
   */
  | Readonly<{
      type: 'setLayout';
      ids: readonly string[];
      autoLayout?: AutoLayoutPatch | null;
      layoutSizing?: Partial<LayoutSizing>;
      /** V78-E7: out of the flow of an auto-layout parent, or back in it. */
      layoutPosition?: 'auto' | 'absolute';
      /** V78-E7: size limits; `null` removes one. */
      layoutLimits?: LayoutLimitsPatch;
    }>
  /**
   * V-34 section 5, V125-C1: frames and components get an inferred auto layout; a selection with
   * any other node, all of one parent, is wrapped in a new auto-layout frame (returns its ID).
   */
  | Readonly<{ type: 'addAutoLayout'; ids: readonly string[] }>
  /** V-34 section 5: removes the auto layout of each listed frame or component that has it. */
  | Readonly<{ type: 'removeAutoLayout'; ids: readonly string[] }>
  /**
   * V-129 contract, V129-E1: wraps sibling shapes in a new `boolean`, which draws the `op` of their
   * areas in the style of the bottom one and is selected.
   */
  | Readonly<{
      type: 'booleanNodes';
      ids: readonly string[];
      op: 'union' | 'subtract' | 'intersect' | 'exclude';
    }>
  /**
   * V-129 contract, V129-E3: each listed `boolean` becomes the path it draws, with its ID; its
   * shapes are removed. Returns the paths, which are selected; changes nothing when one of the
   * booleans has nothing to draw.
   */
  | Readonly<{ type: 'flattenNodes'; ids: readonly string[] }>
  /**
   * V-75 contract, section 2: the strokes of the listed layers and of those below them become
   * filled paths. Returns the listed IDs, a replaced layer's exchanged for its replacement's.
   */
  | Readonly<{ type: 'outlineStrokes'; ids: readonly string[] }>
  /**
   * V-75 contract, section 3: removes the points the listed paths and those below them do not
   * need to stay within `tolerance` page units. Relative (S1); returns the changed paths.
   */
  | Readonly<{ type: 'simplifyPaths'; ids: readonly string[]; tolerance: number }>
  | Readonly<{ type: 'ungroupNodes'; id: string }>
  /**
   * Moves the nodes into `parent` at `index` of its other children. Entering an auto-layout frame
   * reorders them by their place on the page (V-34 section 4.1), keeping `index` where it fits
   * that order and is not above an absolute child on top of the others (V-127), unless `order` is `'index'` (V-48), which always keeps it.
   */
  | Readonly<{
      type: 'moveNodes';
      ids: readonly string[];
      parent: string;
      index: number;
      order?: 'drop' | 'index';
    }>
  // Symbol commands (MVP M7 contract, section 5).
  /**
   * Makes a source of sibling nodes of the active page: one `frame` becomes a `symbol` in place
   * (same ID); otherwise a new `symbol` wraps the nodes as `groupNodes` does. Returns its ID.
   */
  | Readonly<{ type: 'createSymbol'; ids: readonly string[] }>
  /**
   * Creates an instance of `symbol` (a source on any page). `frame` is in page space; by default
   * the source's size, its top-left the source's page bounds' top-left moved by the bounds width
   * plus 40 along x. Returns the instance's ID.
   */
  | (Readonly<{ type: 'createInstance'; symbol: string; frame?: Frame }> & Placement)
  /**
   * Turns instances of the active page into frames with the same IDs, holding copies of their
   * expansions with fresh IDs (section 5.2). Returns empty `ids`; the selection is unchanged.
   */
  | Readonly<{ type: 'detachInstances'; ids: readonly string[] }>
  /**
   * Sets the text of the source text node `node` inside instance `id` (MVP M6a contract, section
   * 9, M7-T3): canonical `runs`, sizes in the source's space; runs equal to the source node's
   * remove the override. Needs no text layout. Returns empty `ids`.
   */
  | Readonly<{ type: 'setInstanceText'; id: string; node: string; runs: readonly TextRun[] }>
  /** Removes the text override of `node` in instance `id`, or every one without `node`. */
  | Readonly<{ type: 'clearInstanceText'; id: string; node?: string }>
  // Variant and override commands (V-37 contract, sections 4.1 and 4.2).
  /**
   * Moves two or more sibling symbols of the active page, none in a set, into a new
   * `symbolSet`, each with `variant { 'Property 1': <value from its name> }`. Returns the set's ID.
   */
  | Readonly<{ type: 'combineAsVariants'; ids: readonly string[] }>
  /** Replaces the `variant` of each listed symbol of a set in one step; returns empty `ids`. */
  | Readonly<{
      type: 'setVariantProperties';
      updates: readonly Readonly<{ id: string; variant: Readonly<Record<string, string>> }>[];
    }>
  /**
   * Makes instance `id` refer to the variant of its set that has its current variant's values
   * with `values` applied; overrides carry by layer path. Returns empty `ids`.
   */
  | Readonly<{ type: 'setInstanceVariant'; id: string; values: Readonly<Record<string, string>> }>
  /**
   * Makes instance `id` of the active page refer to the source `symbol` of any page (a set
   * stands for its first variant): an unresized instance takes the new size, overrides carry by
   * layer path, and an instance named as its source takes the new name (V-101 contract, section
   * 2). Returns empty `ids`.
   */
  | Readonly<{ type: 'swapInstance'; id: string; symbol: string }>
  /**
   * Sets property overrides of the source node `node` (the source itself included) inside
   * instance `id`; a value equal to the source node's removes that field. `assets` are images
   * that `props.fills` names, added to the image table in the same step (V-68). Returns empty
   * `ids`.
   */
  | Readonly<{
      type: 'setInstanceOverride';
      id: string;
      node: string;
      props: Omit<NodeOverride, 'typography'>;
      assets?: readonly ImageAssetInput[];
    }>
  /**
   * Sets the look of the text layer `node` inside instance `id`, apart from its words (V-172
   * contract, section 5). `null` removes all of it. `style` stands alone: the ID of a text style
   * binds the text to that style, `null` lets go of it and keeps the values. Any other key sets a
   * value in the component's space, or with `null` lets the text follow what is beneath again;
   * either lets go of a style. A value equal to what is beneath is not stored. Returns empty `ids`.
   */
  | Readonly<{
      type: 'setInstanceTypography';
      id: string;
      node: string;
      typography: OverrideTypographyInput | null;
    }>
  /** Removes the property and text overrides of `node` in instance `id`, or every one. */
  | Readonly<{ type: 'resetInstanceOverrides'; id: string; node?: string }>
  // Component property commands (V-122 contract, V122-P5 and P6).
  /**
   * Adds a property of type `kind` to the component `id` of any page: a symbol outside a set, or
   * a set, which each of its variants stands for. With `ref`, `field` of that component's layer
   * `node`, on the active page, then follows the property, as after `setPropertyRef`, in the same
   * undo step. Returns the new property's ID.
   */
  | Readonly<{
      type: 'addComponentProperty';
      id: string;
      name: string;
      kind: ComponentPropertyType;
      ref?: Readonly<{ node: string; field: keyof PropertyRefs }>;
    }>
  /** Renames `property` of the component `id`. Returns empty `ids`. */
  | Readonly<{ type: 'renameComponentProperty'; id: string; property: string; name: string }>
  /**
   * Removes `property` of the component `id` with the references to it and the values instances
   * hold for it. Returns empty `ids`.
   */
  | Readonly<{ type: 'removeComponentProperty'; id: string; property: string }>
  /**
   * V-159: moves `property` of the component `id` to `index` of its list without the property.
   * Returns empty `ids`.
   */
  | Readonly<{ type: 'moveComponentProperty'; id: string; property: string; index: number }>
  /**
   * V171-C2: replaces the preferred components of `property`, an instance swap of the component
   * `id`, by `values`, IDs of components of the document, at most 64 of them; an empty list removes
   * them. A variant stands for its set. They are a suggestion: any component can still be shown.
   * Returns empty `ids`.
   */
  | Readonly<{
      type: 'setPreferredValues';
      id: string;
      property: string;
      values: readonly string[];
    }>
  /**
   * V171-C1: exposes each instance of `ids`, nodes of the active page inside a component, so that
   * an instance of that component offers its component and properties beside its own, or ends it
   * with `exposed: false`, in one undo step. It changes nothing drawn. Returns empty `ids`.
   */
  | Readonly<{ type: 'setInstanceExposed'; ids: readonly string[]; exposed: boolean }>
  /**
   * Makes `field` of the layer `node`, inside a component, follow `property` of that component:
   * `text` a text property, `visible` a boolean, `symbol` of an instance an instance swap. `null`
   * removes the reference. Returns empty `ids`.
   */
  | Readonly<{
      type: 'setPropertyRef';
      node: string;
      field: keyof PropertyRefs;
      property: string | null;
    }>
  /**
   * Sets `property` of the component that instance `id` shows, or that its nested instance `node`
   * (an override key) shows, for this instance alone; `null` removes the value. In `{ symbol }` a
   * set stands for its first variant. Returns empty `ids`.
   */
  | Readonly<{
      type: 'setInstanceProperty';
      id: string;
      node?: string;
      property: string;
      value: PropertyValue | null;
    }>
  /**
   * Rotates by `angle` (radians, clockwise) about the page point `pivot`, by default the centre
   * of the `handles` box (MVP M2 contract, section 4.1). A relative command: inside a gesture it
   * goes through `replace`, never `update`.
   */
  | Readonly<{ type: 'rotateNodes'; ids: readonly string[]; angle: number; pivot?: PagePoint }>
  // Arrange commands (MVP M2 contract, section 4.3), in page space: a node's box is the
  // page-aligned bounds of its rotated frame, and its move is a page vector turned into its
  // parent space. `alignNodes`, `distributeNodes`, `flipNodes`, `reorderNodes` and `nudgeNodes` are relative
  // commands: inside a gesture they go through `replace`, never `update`.
  /** Aligns the boxes to the edge or centre of their union, or one node to its frame ancestor. */
  | Readonly<{ type: 'alignNodes'; ids: readonly string[]; edge: AlignEdge }>
  /** Spaces at least 3 boxes evenly between the outer two, which stay. */
  | Readonly<{ type: 'distributeNodes'; ids: readonly string[]; axis: DistributeAxis }>
  /**
   * Puts at least 2 boxes into even columns and rows (V151-C2): each at the left of its column and
   * the top of its row, boxes that lie on each other together. Relative, as `distributeNodes`.
   */
  | Readonly<{ type: 'tidyNodes'; ids: readonly string[] }>
  /**
   * Sets the space between the columns (`horizontal`) or the rows (`vertical`) that at least 2
   * boxes stand in (V151-C1), from -10,000 to 10,000. The first one stays. Relative likewise.
   */
  | Readonly<{
      type: 'spaceNodes';
      ids: readonly string[];
      axis: DistributeAxis;
      spacing: number;
    }>
  /**
   * Mirrors the nodes in place about the centre of their boxes (V-53): `horizontal` swaps left and
   * right. Images, text and instance content mirror too (V-67); only custom nodes keep their
   * direction.
   */
  | Readonly<{ type: 'flipNodes'; ids: readonly string[]; axis: 'horizontal' | 'vertical' }>
  /**
   * Scales the nodes and everything in them that is measured in page units (strokes, corner
   * radii, effects, text sizes, auto-layout spacing) by `factor` in `[0.01, 100]` about the page
   * point `origin`, by default the centre of their boxes (V-108). A relative command.
   */
  | Readonly<{ type: 'scaleNodes'; ids: readonly string[]; factor: number; origin?: PagePoint }>
  /**
   * Gives each listed frame, component and component set the box of its children, which stay where
   * they are on the page (V156-C4). One without children, with auto layout, or with size limits
   * that its auto-layout parent applies is skipped, as is every other node. A relative command.
   */
  | Readonly<{ type: 'fitFrames'; ids: readonly string[] }>
  /** Moves the nodes within their own parents; the last child is on top. */
  | Readonly<{ type: 'reorderNodes'; ids: readonly string[]; op: ReorderOp }>
  /** Moves the nodes by the page vector `(dx, dy)`. */
  | Readonly<{ type: 'nudgeNodes'; ids: readonly string[]; dx: number; dy: number }>
  /**
   * Copies each subtree with fresh IDs directly above its original, moved by the page `offset`
   * (default `{ x: 0, y: 0 }`); returns the copies' root IDs in paint order.
   */
  | Readonly<{ type: 'duplicateNodes'; ids: readonly string[]; offset?: PagePoint }>
  /**
   * Pastes a fragment (MVP M2 contract, section 6; M7 contract, section 6): `text` when given,
   * else the in-memory clipboard. The roots go on top of the scope, else a single selected frame
   * or symbol, else the active page, at their page placement, or with their joint page bounds
   * centred on `at`; fresh IDs. A pasted source is a new source; an instance refers to its
   * pasted source, else is linked to its carried source or pasted detached as a frame. Returns
   * the pasted roots in paint order and selects them. A creating command: inside a gesture it
   * goes through `update` once.
   *
   * Plain text (MVP M6b contract, section 9): outside text edit mode, unmarked text that is
   * non-empty after the section 9.1 normalization creates one `autoWidth` text node in the text
   * tool style whose box centre is `pointer` (the host's last pointer position over the canvas,
   * in page space), else `at`, else the viewport centre, in the paste target, selected; empty
   * text is `editor.unsupported-clipboard`. In text edit mode the normalized text, or the texts
   * of a fragment's `text` nodes joined by LF, replaces the selection as one step (`at` and
   * `pointer` are not used) and returns the edited node's ID.
   */
  | Readonly<{ type: 'paste'; text?: string; at?: PagePoint; pointer?: PagePoint }>
  /**
   * Replaces each listed node with a copy of the fragment of `text`, else of the in-memory
   * clipboard (V156-C1): the copies take its place in the layer order, with the top left corner of
   * their box where its was, and keep their own size and rotation. A listed descendant of a listed
   * node is left out. The replaced nodes are removed as `deleteNodes` removes them. Returns the
   * copies' roots in paint order and selects them. Text that is no fragment is
   * `editor.unsupported-clipboard`. A creating command, as `paste`.
   */
  | Readonly<{ type: 'pasteReplace'; ids: readonly string[]; text?: string }>
  // Path commands (MVP M3 contract, section 3) on one `path` node of the active page at any
  // depth; re-normalized after the edit (section 3.1). Relative commands: inside a gesture they
  // go through `replace`, never `update`.
  /** Moves the listed anchors and their handles by the page vector `(dx, dy)`. */
  | Readonly<{
      type: 'movePathAnchors';
      id: string;
      anchors: readonly PathAnchorRef[];
      dx: number;
      dy: number;
    }>
  /**
   * Moves the anchor's `side` handle to the page point `to` (a line there becomes a cubic), with
   * `mirror` (default false) the opposite handle to its reflection through the anchor; `to: null`
   * retracts the handle (and with `mirror` the opposite one) onto the anchor.
   */
  | Readonly<{
      type: 'setPathHandle';
      id: string;
      anchor: PathAnchorRef;
      side: 'in' | 'out';
      to: PagePoint | null;
      mirror?: boolean;
    }>
  /**
   * Splits segment `segment` of subpath `subpath` at `0 < t < 1`; the new anchor is anchor
   * `segment + 1` (a line into two lines, a cubic by de Casteljau).
   */
  | Readonly<{ type: 'insertPathAnchor'; id: string; subpath: number; segment: number; t: number }>
  /**
   * Removes the listed anchors, joining their neighbours with the outer handles kept; a subpath
   * left with fewer than 2 anchors is dropped, and removing every subpath fails.
   */
  | Readonly<{ type: 'removePathAnchors'; id: string; anchors: readonly PathAnchorRef[] }>
  /** Closes an open subpath of at least 2 anchors with a straight closing segment. */
  | Readonly<{ type: 'closePathSubpath'; id: string; subpath: number }>
  /**
   * Opens a closed subpath by removing segment `segment` (default the closing segment); the
   * open subpath starts at the anchor after it.
   */
  | Readonly<{ type: 'openPathSubpath'; id: string; subpath: number; segment?: number }>
  /**
   * V-177 contract, V177-C1: curves segment `segment` so that its point at `0 < t < 1` moves by the
   * page vector `(dx, dy)` while its two end anchors stay; a line becomes a cubic. Relative (S1).
   */
  | Readonly<{
      type: 'bendPathSegment';
      id: string;
      subpath: number;
      segment: number;
      t: number;
      dx: number;
      dy: number;
    }>
  /**
   * V-177 contract, V177-C2: opens a closed subpath at a listed anchor and splits an open one at
   * its listed inner anchors; the pieces stay subpaths of the same path. Relative (S1).
   */
  | Readonly<{ type: 'cutPathAnchors'; id: string; anchors: readonly PathAnchorRef[] }>
  /**
   * V-177 contract, V177-C3: connects two ends of open subpaths with a straight segment, or makes
   * them one anchor when they are at the same place; two ends of one subpath close it. Relative (S1).
   */
  | Readonly<{ type: 'joinPathEnds'; id: string; a: PathAnchorRef; b: PathAnchorRef }>
  /**
   * V-177 contract, V177-C4: puts the subpaths of two sibling paths into the lower one, joined at
   * their nearest ends, and removes the upper one. Returns the lower one, which is selected.
   */
  | Readonly<{ type: 'joinPaths'; ids: readonly [string, string] }>
  // Text commands (MVP M6a contract, section 6.1). Offsets are UTF-16 units into the node text
  // and may not split a surrogate pair; a command on a node in an auto mode refits its auto
  // dimensions with the growth anchor (section 6.2) and needs the editor's `textLayout` port.
  /**
   * Creates a text node at the page-space `frame` (M1 section 4.1) with canonical `runs`;
   * defaults `autoWidth`, `left`, letter spacing 0, line height 1.2, name `Text`. Auto
   * dimensions come from the layout, anchored on the given frame. Returns its ID.
   */
  | (Readonly<{
      type: 'createText';
      frame: Frame;
      runs: readonly TextRun[];
      sizing?: TextNodeV8['sizing'];
      align?: TextNodeV8['align'];
      letterSpacing?: number;
      lineHeight?: number;
      /** V161-H4: the height of every line in page units, 0.1 to 40960, in place of `lineHeight`. */
      lineHeightPx?: number;
      verticalAlign?: 'top' | NonNullable<TextNodeV8['verticalAlign']>;
      /** One entry per paragraph: the text split at LF (V70-S4). */
      paragraphs?: readonly TextParagraph[];
      /** V115-E2: page units between paragraphs, 0 to 4096. */
      paragraphSpacing?: number;
      /** V115-E6: cuts the drawn text with an ellipsis. */
      truncate?: boolean;
      /** V115-E6: the most lines a truncated text shows, 1 to 1000; needs `truncate`. */
      maxLines?: number;
    }> &
      Placement)
  /**
   * Replaces `[start, end)` with `text` in the style of the character before `start`; `style`
   * overrides fields of that style for the inserted text (V49-E1). Without `style.link` the text
   * takes a link only between two characters that hold the same one (V161-K4).
   */
  | Readonly<{
      type: 'setText';
      id: string;
      start: number;
      end: number;
      text: string;
      style?: TextStylePatch;
    }>
  /**
   * Sets `family`, `size`, `color`, `weight`, `italic`, `underline`, `strikethrough`, `case`
   * (V115-E1), `link` (V161-K3) or `letterSpacing` over `[start, end)` (`0, 0` on an empty node
   * only). One letter spacing that then all characters hold becomes the node's (V161-R5).
   */
  | Readonly<{
      type: 'setTextStyle';
      id: string;
      start: number;
      end: number;
      style: TextStylePatch;
    }>
  /**
   * Sets at least one of the node's text props; `autoWidth` drops the stored width, and
   * `letterSpacing` takes away the values that parts of the text hold (V161-R5).
   */
  | Readonly<{
      type: 'setTextProps';
      id: string;
      sizing?: TextNodeV8['sizing'];
      align?: TextNodeV8['align'];
      letterSpacing?: number;
      /** Given without `lineHeightPx`, it removes that (V161-H4). */
      lineHeight?: number;
      /**
       * V161-H4: the height of every line in page units, 0.1 to 40960, in place of `lineHeight`;
       * `null` removes it.
       */
      lineHeightPx?: number | null;
      /** Has an effect on a `fixed` text only (V70-L4). */
      verticalAlign?: 'top' | NonNullable<TextNodeV8['verticalAlign']>;
      /** V115-E2: page units between paragraphs, 0 to 4096; 0 clears it. */
      paragraphSpacing?: number;
      /** V115-E6: cuts the drawn text with an ellipsis; `false` also removes `maxLines`. */
      truncate?: boolean;
      /** V115-E6: the most lines a truncated text shows, 1 to 1000; `null` removes the limit. */
      maxLines?: number | null;
    }>
  /**
   * V70-E4, V112-E1: makes the paragraphs `[start, end)` touches lists of a kind, each keeping
   * the level it has, or plain for null; no step without a change.
   */
  | Readonly<{
      type: 'setTextList';
      id: string;
      start: number;
      end: number;
      list: TextListKind | null;
    }>
  /**
   * V112-E2: moves the list paragraphs `[start, end)` touches one level in (1) or out (-1),
   * within the five levels; no step without a change.
   */
  | Readonly<{
      type: 'indentTextList';
      id: string;
      start: number;
      end: number;
      by: 1 | -1;
    }>
  /**
   * Refits the auto dimensions of the listed text nodes, by default every text node of the
   * document, as one step; with no frame change no step is recorded.
   */
  | Readonly<{ type: 'refitText'; ids?: readonly string[] }>
  /**
   * V-154 contract, V154-E2: replaces the matches that `findText` gives for the same arguments, or
   * `match` alone, as one step, each in the style of its first character. Blocked matches stay.
   * Returns the changed layers in `ids`.
   */
  | Readonly<{
      type: 'replaceText';
      find: string;
      with: string;
      matchCase?: boolean;
      page?: string;
      match?: Pick<TextMatch, 'id' | 'layer' | 'property' | 'start'>;
    }>
  // V-32 contract, V32-E2: images.
  /**
   * Adds one rectangle per asset with the image as its fill, at the image's natural size, to the
   * active page (or the frame or section under `at` with `adoptIntoFrames`); the first is centred on `at`
   * (default: the viewport centre), the next ones offset by (20, 20) each. `names` has one name
   * per asset. The new rectangles become the selection. Returns their IDs.
   */
  | Readonly<{
      type: 'insertImages';
      assets: readonly ImageAssetInput[];
      at?: PagePoint;
      names?: readonly string[];
    }>
  /**
   * Sets the topmost fill's paint of each listed node that takes fills to the image (adding a
   * fill when it has none; mode `fill` by default). Nodes without fills are skipped; none
   * qualifying is `editor.image-no-target`. Returns empty `ids`.
   */
  | Readonly<{
      type: 'setImageFill';
      ids: readonly string[];
      asset: ImageAssetInput;
      scaleMode?: ImageScaleMode;
    }>
  /**
   * Changes the mode, scale, crop or colour adjustments of each listed node whose topmost fill is
   * an image paint. `crop` is merged into each paint's own crop; null removes it (V-83 contract,
   * V83-E1). `adjust` is merged into its values, each from -1 to 1, where 0 removes a value and
   * null all of them (V-134 contract, V134-C1).
   */
  | Readonly<{
      type: 'setImagePaint';
      ids: readonly string[];
      scaleMode?: ImageScaleMode;
      scale?: number;
      crop?: ImageCropPatch | null;
      adjust?: ImageAdjustPatch | null;
    }>
  // V-39 contract, section 3: colour styles, variables, modes and bindings. A change of a
  // style's paint, a variable's value or the active mode rewrites every bound node (E1).
  /** Appends a colour style; returns its ID. */
  | Readonly<{ type: 'createColorStyle'; name: string; paint: Paint }>
  | Readonly<{ type: 'updateColorStyle'; id: string; name?: string; paint?: Paint }>
  /** Removes a style; its users keep their values, detached (V39-Q7). */
  | Readonly<{ type: 'removeColorStyle'; id: string }>
  // V-81 contract, section 3: text styles, applied with `bindProperty` and the key `textStyle`.
  // Not `setTextStyle`, which restyles a range of one text.
  /** Appends a text style; returns its ID. */
  | Readonly<{ type: 'createTextStyle'; name: string; style: TypographyInput }>
  /**
   * Renames a text style or sets the given fields, and restyles every text that uses it. `ids`
   * (V-88 contract, V88-E1b) binds those texts to it in the same step; the changed ones are
   * returned.
   */
  | Readonly<{
      type: 'updateTextStyle';
      id: string;
      name?: string;
      style?: Partial<TypographyInput>;
      ids?: readonly string[];
    }>
  /** Removes a text style; its texts keep their look, detached. */
  | Readonly<{ type: 'removeTextStyle'; id: string }>
  // V-88 contract, section 3: effect styles, applied with `bindProperty` and `effectStyle`.
  /** Appends an effect style with one or more effects; returns its ID. */
  | Readonly<{ type: 'createEffectStyle'; name: string; effects: readonly Effect[] }>
  /**
   * Renames an effect style or replaces its list, and changes every layer that uses it. `ids`
   * binds those layers to it in the same step; the changed ones are returned.
   */
  | Readonly<{
      type: 'updateEffectStyle';
      id: string;
      name?: string;
      effects?: readonly Effect[];
      ids?: readonly string[];
    }>
  /** Removes an effect style; its layers keep their effects, detached. */
  | Readonly<{ type: 'removeEffectStyle'; id: string }>
  // V-138 contract, section 5: grid styles, applied with `bindProperty` and `gridStyle`.
  /** Appends a grid style with 1 to 16 layout grids; returns its ID. */
  | Readonly<{ type: 'createGridStyle'; name: string; grids: readonly LayoutGrid[] }>
  /** Renames a grid style or replaces its list, and changes every frame that uses it. */
  | Readonly<{
      type: 'updateGridStyle';
      id: string;
      name?: string;
      grids?: readonly LayoutGrid[];
    }>
  /** Removes a grid style; its frames keep their grids, detached. */
  | Readonly<{ type: 'removeGridStyle'; id: string }>
  /**
   * Appends a variable of `kind` with `value` in every mode, creating the set with one mode
   * `Mode 1` when there is none; returns its ID.
   */
  | Readonly<{
      type: 'createVariable';
      name: string;
      kind: Variable['type'];
      value: VariableValue;
    }>
  /**
   * Renames, or sets the values of the listed modes (by mode ID); `{ alias: id }` makes a value
   * another variable's of the same type (V-138 contract, V138-A-E1).
   */
  | Readonly<{
      type: 'updateVariable';
      id: string;
      name?: string;
      values?: Readonly<Record<string, VariableValue | VariableAlias>>;
    }>
  /** Removes a variable; aliases of it take its stored value (V138-A-E3), its users keep theirs. */
  | Readonly<{ type: 'removeVariable'; id: string }>
  /** Appends a mode whose values copy the active mode's; returns its ID. */
  | Readonly<{ type: 'addVariableMode'; name: string }>
  | Readonly<{ type: 'renameVariableMode'; id: string; name: string }>
  | Readonly<{ type: 'removeVariableMode'; id: string }>
  /** Sets the active mode. */
  | Readonly<{ type: 'setVariableMode'; id: string }>
  /**
   * Gives the listed frames, components and instances (active page, any depth) the variable mode
   * `mode`, a mode's ID, or with null none of their own; their bound content follows (V-138
   * contract, V138-B-E1). Returns the IDs it changed.
   */
  | Readonly<{ type: 'setNodeVariableMode'; ids: readonly string[]; mode: string | null }>
  /**
   * Writes a table in the order of `ids`, which holds every ID of it exactly once (V-178
   * contract, V178-C1).
   */
  | Readonly<{
      type: 'reorderTable';
      table: 'colorStyles' | 'textStyles' | 'effectStyles' | 'gridStyles' | 'variables';
      ids: readonly string[];
    }>
  /** Gives 1 to 1,000 entries of a table new names, all together or none (V178-C2). */
  | Readonly<{
      type: 'renameTableEntries';
      table: 'colorStyles' | 'textStyles' | 'effectStyles' | 'gridStyles' | 'variables';
      names: readonly Readonly<{ id: string; name: string }>[];
    }>
  /**
   * Binds `key` of the listed nodes (active page, any depth) to a style or variable, setting the
   * property to its resolved value, or with `ref: null` detaches it (V39-E2). Returns the IDs it
   * changed.
   */
  | Readonly<{
      type: 'bindProperty';
      ids: readonly string[];
      key: BindingKey;
      ref: BindingRef | null;
    }>
  | Readonly<{ type: 'addPage'; name?: string; index?: number }>
  /**
   * Adds an exact copy of the page (its nodes with fresh IDs, guides, background and grid)
   * directly after it, named `<name> copy` (V-55 contract); returns the new page's ID. The active
   * page stays; undoing it while the copy is active activates the original.
   */
  | Readonly<{ type: 'duplicatePage'; id: string }>
  | Readonly<{ type: 'removePage'; id: string }>
  | Readonly<{ type: 'renamePage'; id: string; name: string }>
  /**
   * Replaces the guides of `page` (V-38 contract, V38-C1) as one step; guides equal to the
   * page's record no step. Each guide is validated as a load would (V38-S1).
   */
  | Readonly<{ type: 'setGuides'; page: string; guides: readonly Guide[] }>
  /**
   * Sets the canvas background and grid of `page` (V-41 contract, V41-C1) as one step: an absent
   * key leaves its field, `null` removes it (the default); no change records no step.
   */
  | Readonly<{
      type: 'setPageCanvas';
      page: string;
      background?: Color | null;
      grid?: PageGrid | null;
    }>
  | Readonly<{ type: 'movePage'; id: string; index: number }>;

export type AlignEdge = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';
export type ReorderOp = 'forward' | 'backward' | 'front' | 'back';

/** Commands that are never recorded in history. */
export type SessionCommand =
  | Readonly<{ type: 'setSelection'; ids: readonly string[] }>
  | Readonly<{ type: 'setActivePage'; id: string }>
  | Readonly<{ type: 'setTool'; tool: ToolId }>
  | Readonly<{ type: 'setViewport'; camera: RenderCamera }>
  | Readonly<{ type: 'input'; event: InputEvent }>
  // MVP M2 contract, sections 3 and 7.
  | Readonly<{ type: 'setViewportSize'; width: number; height: number }>
  /** `about` is a page point; it defaults to the viewport centre. */
  | Readonly<{ type: 'zoomBy'; factor: number; about?: PagePoint }>
  /**
   * `reveal` (V154-E7): when the selection's box is not wholly in the view, the view is centred on
   * it at the same zoom.
   */
  | Readonly<{ type: 'zoomTo'; target: 'fit' | 'selection' | 'actual' | 'reveal' }>
  /** Replaces the host keymap layer. */
  | Readonly<{ type: 'setKeymap'; bindings: readonly KeyBinding[] }>
  /**
   * Runs a built-in keymap action as the keymap does for a key, bound or not (V-98 contract, V98-E2
   * to E4); `args` as in a binding. It fails with `editor.gesture-active` while a press is held.
   * An extension's command is run with `runCommand`.
   */
  | Readonly<{ type: 'runAction'; action: string; args?: JsonValue }>
  /** Turns snapping on or off (M2 contract, section 4.2); Ctrl or Meta held also disables it. */
  | Readonly<{ type: 'setSnapping'; enabled: boolean }>
  /** Shows or hides the host's rulers and guides (V-38 contract, V38-C3). */
  | Readonly<{ type: 'setRulersVisible'; visible: boolean }>
  /** Shows or hides layout grids, and with them snapping to grid lines (V38-C3, V38-N1). */
  | Readonly<{ type: 'setLayoutGridsVisible'; visible: boolean }>
  /** Turns the host's outline view on or off (V-155 contract, V155-C2). */
  | Readonly<{ type: 'setOutlineView'; enabled: boolean }>
  /** Shows or hides the host's pixel grid (V155-C2). */
  | Readonly<{ type: 'setPixelGridVisible'; visible: boolean }>
  /**
   * Enters a container (group, mask group or frame) of the active page, or leaves every scope
   * with null (M2 contract, section 5).
   */
  | Readonly<{ type: 'setScope'; id: string | null }>
  /**
   * Serializes the subtrees of `ids` (default the selection) as a fragment into the in-memory
   * clipboard (M2 contract, section 6; fragment version 2 with the carried sources of copied
   * instances, M7 contract, section 6); an empty selection changes nothing. Returns the copied
   * roots in paint order (none for an empty selection). In text edit mode (MVP M6b contract,
   * section 9.2) it copies the selected plain text instead (`ids` is not read) and returns
   * `[id]`, or nothing with a collapsed caret.
   */
  | Readonly<{ type: 'copy'; ids?: readonly string[] }>
  /**
   * Keeps the style of the node `id`, by default the one selected node, for `pasteStyle` (V-54
   * contract, V54-E1); without `id` it does nothing unless exactly one node is selected.
   */
  | Readonly<{ type: 'copyStyle'; id?: string }>
  // Path edit mode (MVP M3 contract, section 4).
  /**
   * Enters edit mode on a `path` of the active page at any depth: cancels an active gesture,
   * activates the select tool, selects `[id]` with an empty anchor selection. A no-op on the
   * path already in edit mode. A `rectangle` or `ellipse` is first converted to a path, one undo
   * step (V-145 contract, P2, P3); when the mode ends and the document did not change in it, the
   * conversion is taken back with a `document` event of the cause `undo`.
   */
  | Readonly<{ type: 'enterPathEdit'; id: string }>
  /** Ends edit mode and keeps the selection; a no-op outside edit mode. */
  | Readonly<{ type: 'exitPathEdit' }>
  /**
   * Starts crop mode (V-83 contract, V83-E3) on a drawn, unlocked node of the active page whose
   * topmost fill is a visible image in mode `fill`, and selects it; any other node is
   * `editor.image-no-target`. It ends path and text edit mode and any gesture.
   */
  | Readonly<{ type: 'enterImageCrop'; id: string }>
  /** Ends crop mode, cancelling a drag in it; the selection stays. */
  | Readonly<{ type: 'exitImageCrop' }>
  /**
   * Starts gradient edit mode (V-91 contract, V91-E1) on the gradient `paint` names in a drawn,
   * unlocked node of the active page, and selects the node; without a gradient there it is
   * `editor.gradient-no-target`. It ends path edit, text edit and crop mode and any gesture.
   */
  | Readonly<{ type: 'enterGradientEdit'; id: string; paint: GradientSlot }>
  /** Ends gradient edit mode, cancelling a drag in it; the selection stays. */
  | Readonly<{ type: 'exitGradientEdit' }>
  /** Sets the anchor selection of the edited path, stored canonical. */
  | Readonly<{ type: 'setPathSelection'; anchors: readonly PathAnchorRef[] }>
  // Text edit mode (MVP M6b contract, sections 2 and 3.1).
  /**
   * Enters text edit mode on a text node of the active page at any depth: ends an active
   * gesture, activates the select tool, selects `[id]` and sets the caret (default: all text
   * selected; one offset given sets a collapsed caret there). On the node already in edit mode
   * it only sets the caret.
   */
  | Readonly<{ type: 'enterTextEdit'; id: string; anchor?: number; focus?: number }>
  /** Ends text edit mode and keeps the selection; a no-op outside edit mode. */
  | Readonly<{ type: 'exitTextEdit' }>
  /**
   * Sets the caret of the edited node; `affinity` defaults to `downstream`. Fails with
   * `editor.gesture-active` during a composition (section 7.1).
   */
  | Readonly<{ type: 'setTextSelection'; anchor: number; focus: number; affinity?: TextAffinity }>
  /** Commits an active composition (section 7.3); a no-op without one. */
  | Readonly<{ type: 'endComposition' }>
  /** Sets the text tool style (M6b-S2), a full `TextStyle`. */
  | Readonly<{ type: 'setTextToolStyle'; style: TextStyle }>
  /**
   * Turns `bold` (a weight of 700), `italic`, `underline` or `strikethrough` on or off (V49-E2): over the text edit selection, for
   * the next typed text at a caret, else over every selected, unlocked text node as one step.
   */
  | Readonly<{ type: 'toggleTextStyle'; key: TextStyleKey }>
  /**
   * V70-E5, V112-E3: makes the touched paragraphs lists of the kind, or plain when all are: those
   * of the text edit selection or caret, the pending text's, else every selected, unlocked text
   * node's.
   */
  | Readonly<{ type: 'toggleTextList'; list: TextListKind }>
  /**
   * V112-E4: moves the touched list paragraphs (as `toggleTextList` finds them) one level in (1)
   * or out (-1) as one step; nothing on a pending text.
   */
  | Readonly<{ type: 'shiftTextListLevel'; by: 1 | -1 }>
  /** V-40: sets the polygon tool's side count, an integer from 3 to 60. */
  | Readonly<{ type: 'setPolygonSides'; sides: number }>;

export type Command =
  | DocumentCommand
  | SessionCommand
  | Readonly<{ type: 'loadDocument'; document: unknown }>
  | Readonly<{ type: 'undo' }>
  | Readonly<{ type: 'redo' }>
  /**
   * `copy` and `deleteNodes` as one transaction (M2 contract, section 6); a failed cut changes
   * neither the document nor the clipboard. Returns the cut (now removed) roots in paint order.
   * In text edit mode (MVP M6b contract, section 9.2) it copies and deletes the selected text as
   * one step and returns `[id]`, or nothing with a collapsed caret.
   */
  | Readonly<{ type: 'cut'; ids?: readonly string[] }>
  /** Runs a registered extension command (P5 plan, section 5). */
  | Readonly<{ type: 'runCommand'; id: string; args?: JsonValue }>;

/**
 * Model codes come from `loadDocument` and from node validation in commands; the two custom
 * codes come from the extension checks of `editor-core`.
 */
export type EditorErrorCode =
  | ModelErrorCode
  | Exclude<DocumentErrorCode, ModelErrorCode>
  | 'editor.invalid-command'
  | 'editor.unknown-node'
  | 'editor.unknown-tool'
  | 'editor.duplicate-id'
  | 'editor.nothing-to-undo'
  | 'editor.nothing-to-redo'
  | 'editor.invalid-camera'
  | 'editor.unknown-command'
  | 'editor.extension-failed'
  // MVP M1 contract, section 4.3.1.
  | 'editor.unknown-page'
  | 'editor.invalid-index'
  | 'editor.last-page'
  | 'editor.invalid-parent'
  | 'editor.not-siblings'
  | 'editor.not-a-group'
  | 'editor.invalid-mask-source'
  | 'editor.clip-depth'
  // MVP M4 contract, section 4.4: right after `editor.clip-depth` in precedence.
  | 'editor.isolation-depth'
  // MVP M2 contract, section 4.4.
  | 'editor.no-viewport-size'
  | 'editor.too-few-nodes'
  | 'editor.invalid-scope'
  | 'editor.invalid-keymap'
  | 'editor.empty-clipboard'
  | 'editor.invalid-clipboard'
  | 'editor.unsupported-clipboard'
  // MVP M3 contract, section 3.5.
  | 'editor.not-a-path'
  | 'editor.not-a-shape'
  | 'editor.invalid-path-ref'
  | 'editor.too-few-anchors'
  | 'editor.empty-path'
  | 'editor.no-path-edit'
  // MVP M7 contract, section 5.5.
  | 'editor.not-a-symbol'
  | 'editor.not-an-instance'
  | 'editor.nested-symbol'
  | 'editor.symbol-cycle'
  | 'editor.invalid-expansion'
  | 'editor.expansion-limit'
  // MVP M6a contract, sections 5 and 6.1.
  | 'editor.not-a-text-node'
  | 'editor.invalid-text-range'
  | 'editor.no-text-layout'
  // MVP M6b contract, sections 3.1 and 7.1.
  | 'editor.no-text-edit'
  | 'editor.gesture-active'
  // V-131 contract, V131-E1.
  | 'editor.shape-unsupported'
  // E41 contract, section 2.
  | 'editor.boolean-unsupported'
  | 'editor.boolean-empty'
  | 'editor.boolean-too-large'
  | 'editor.boolean-failed'
  // V-75 contract, section 2.
  | 'editor.no-stroke'
  | 'editor.outline-too-large'
  | 'editor.outline-failed'
  // E41 contract, section 6.
  | 'editor.effect-limit'
  // V-33 SVG import contract, section 2.
  | 'editor.invalid-svg'
  | 'editor.empty-svg'
  // V-39 contract, section 3 (V39-E3).
  | 'editor.unknown-style'
  | 'editor.unknown-variable'
  | 'editor.unknown-mode'
  | 'editor.binding-type'
  | 'editor.binding-range'
  /** V-138 contract, V138-A-E2: the alias would close a loop. */
  | 'editor.alias-cycle'
  | 'editor.table-limit'
  | 'editor.last-mode'
  /** V-35 contract, V35-C1: `addFill` past 16 fills. */
  | 'editor.fill-limit'
  /** V-86 contract, V86-E1: `addStroke` past 16 strokes. */
  | 'editor.stroke-limit'
  // V-32 contract, V32-E1, M4: an invalid asset, a dangling image key, or a key with other data;
  // the image table over its limit; `setImageFill` or `setImagePaint` with no target node.
  | 'editor.image-invalid'
  | 'editor.image-too-large'
  | 'editor.image-no-target'
  // V-91 contract, V91-E1.
  | 'editor.gradient-no-target'
  // V-37 contract, section 6.4.
  | 'editor.invalid-variant'
  | 'editor.no-such-variant'
  | 'editor.invalid-override'
  // V-122 contract, V122-P5 and P6.
  | 'editor.invalid-property';

/**
 * `consumed` is present on `input` results only (M2-I3): whether navigation, the tool or a key
 * binding acted on the event, so a host calls `preventDefault` only then. `passThrough` (MVP
 * M6b contract, section 5.2, M6b-Q2 (a)) comes only with `consumed: false` on a text edit mode
 * keydown the editor leaves to text input: the host neither prevents it nor runs its own
 * shortcut for it.
 */
export type CommandResult =
  | Readonly<{ ok: true; ids: readonly string[]; consumed?: boolean; passThrough?: true }>
  | Readonly<{ ok: false; code: EditorErrorCode; path?: string; consumed?: boolean }>;

export type HistoryState = Readonly<{ undoDepth: number; redoDepth: number }>;

export type EditorSnapshot = Readonly<{
  document: DocumentV8;
  /** The page tools, hit testing and the projector work on (M1 contract, section 3). */
  activePage: string;
  /** Increases by one for every document change, including gesture updates, undo and redo. */
  revision: number;
  selection: readonly string[];
  tool: ToolId;
  viewport: RenderCamera;
  /** Null until the host sends `setViewportSize`. */
  viewportSize: ViewportSize | null;
  /** The effective key bindings in canonical form, sorted by chord. */
  keymap: readonly KeyBinding[];
  history: HistoryState;
  /** The active tool's overlay, as the `overlay` query returns it after the last command. */
  overlay: ToolOverlay | null;
  /** The snap overlay of the active gesture (M2 contract, section 4.2), or null. */
  snap: SnapOverlay | null;
  /** Whether snapping is on; true by default. */
  snapping: boolean;
  /** Whether the host shows rulers and guides (V-38 contract, V38-C3); false by default. */
  rulersVisible: boolean;
  /** Whether layout grids show and snap (V38-C3, V38-N1); true by default. */
  layoutGridsVisible: boolean;
  /** Whether the host shows the outline view (V-155 contract, V155-C1); false by default. */
  outlineView: boolean;
  /** Whether the host shows the pixel grid at high zoom (V155-C1); true by default. */
  pixelGridVisible: boolean;
  /** Whether `copyStyle` has kept a style for `pasteStyle` (V-54 contract, V54-E3). */
  hasCopiedStyle: boolean;
  /** The entered container of the active page (M2 contract, section 5), or null. */
  scope: string | null;
  /** Path edit mode (M3 contract, section 4), or null. */
  pathEdit: PathEditState | null;
  /** Crop mode (V-83 contract, V83-E3), or null. */
  imageCrop: ImageCropState | null;
  /** Gradient edit mode (V-91 contract, V91-E1), or null. */
  gradientEdit: GradientEditState | null;
  /** Text edit mode (M6b contract, M6b-S1), or null. */
  textEdit: TextEditState | null;
  /** The style the text tool gives a new node (M6b-S2). */
  textStyle: TextStyle;
  /** V-40: the side count the polygon tool draws with, 3 to 60; 3 by default. */
  polygonSides: number;
  /** The eyedropper's last pick (V-39 contract, E7), or null. */
  pickedColor: Color | null;
}>;

export type Query =
  | Readonly<{ type: 'document' }>
  /**
   * The committed document (M5 contract, M5-S3): the active gesture's pre-gesture document while
   * a gesture is active, else the current document. Frozen; it raises no event.
   */
  | Readonly<{ type: 'committedDocument' }>
  | Readonly<{ type: 'node'; id: string }>
  | Readonly<{ type: 'selection' }>
  | Readonly<{ type: 'tool' }>
  | Readonly<{ type: 'viewport' }>
  | Readonly<{ type: 'history' }>
  | Readonly<{ type: 'revision' }>
  | Readonly<{ type: 'overlay' }>
  | Readonly<{ type: 'activePage' }>
  | Readonly<{ type: 'pages' }>
  /** The select tool's resize handle box for the selection (M1-U5). */
  | Readonly<{ type: 'handles' }>
  | Readonly<{ type: 'viewportSize' }>
  /** The effective key bindings in canonical form, sorted by chord. */
  | Readonly<{ type: 'keymap' }>
  /** The snap overlay of the active gesture, or null. */
  | Readonly<{ type: 'snap' }>
  | Readonly<{ type: 'snapping' }>
  /** V-38 contract, V38-C3. */
  | Readonly<{ type: 'rulersVisible' }>
  | Readonly<{ type: 'layoutGridsVisible' }>
  /** V-155 contract, V155-C1. */
  | Readonly<{ type: 'outlineView' }>
  | Readonly<{ type: 'pixelGridVisible' }>
  /**
   * The outlines of every layer of the active page that shows (V155-S1 to S4). The same object is
   * returned until the document, the page, a text layout or the text in edit mode changes.
   */
  | Readonly<{ type: 'outlineScene' }>
  /** Whether there is a copied style (V54-E3). */
  | Readonly<{ type: 'hasCopiedStyle' }>
  /** The entered container, or null. */
  | Readonly<{ type: 'scope' }>
  /**
   * The in-memory clipboard's text, or null (M2 contract, section 6): fragment text, or the
   * plain text of a text edit mode copy or cut (MVP M6b contract, section 9.2).
   */
  | Readonly<{ type: 'clipboard' }>
  /** Path edit mode, or null (M3 contract, section 4). */
  | Readonly<{ type: 'pathEdit' }>
  /** The edited path's anchors and visible handles in page space, or null (section 5.1). */
  | Readonly<{ type: 'pathOverlay' }>
  /**
   * What the actions `cutPath` and `joinPaths` would do now (V-177 contract, V177-K4): in path edit
   * mode `cut` for a selected anchor that can be cut and `join` for exactly two selected ends of open
   * subpaths; outside it `join` for exactly two selected layers that `joinPaths` takes.
   */
  | Readonly<{ type: 'pathCommands' }>
  /** Crop mode, or null (V83-E3). */
  | Readonly<{ type: 'imageCrop' }>
  /** The cropped image and its shape in page space, or null outside crop mode (V83-E4). */
  | Readonly<{ type: 'imageCropOverlay' }>
  /** Gradient edit mode, or null (V91-E1). */
  | Readonly<{ type: 'gradientEdit' }>
  /** The edited gradient's line and stops in page space, or null outside the mode (V91-E2). */
  | Readonly<{ type: 'gradientOverlay' }>
  /**
   * The corner radius handles of the selection (V-107 contract, V107-H3), or null: with another
   * tool than `select`, without exactly one unlocked rectangle, frame or component selected, for
   * one under 64 screen pixels on a side, and in path edit, text edit, crop and gradient edit mode.
   */
  | Readonly<{ type: 'cornerHandles' }>
  /**
   * The gap and padding handles of the selection (V-148 contract, V148-H1 to H4), or null: with
   * another tool than `select`, without exactly one unlocked frame or component with auto layout
   * selected, for one under 64 screen pixels on a side (except during a spacing drag), and in path
   * edit, text edit, crop and gradient edit mode.
   */
  | Readonly<{ type: 'spacingHandles' }>
  /**
   * The columns and rows that the selected layers stand in and the space between them (V-151
   * contract, V151-Q0), or null: for fewer than two layers, for layers that auto layout places,
   * and above 500 layers.
   */
  | Readonly<{ type: 'selectionSpacing' }>
  /**
   * V-154 contract, V154-E1: where the document stores the words `find`, on one page or on all, in
   * the layer list's order; the same array while the document and the arguments are the same.
   */
  | Readonly<{ type: 'findText'; find: string; matchCase?: boolean; page?: string }>
  /**
   * The colours of the selected layers and of what is inside them (V-153 contract, V153-Q0), or
   * null: without a selection, without a colour in it, and above 5,000 visited layers.
   */
  | Readonly<{ type: 'selectionColors' }>
  /**
   * The row of `selectionColors` that holds a place, by its index, and the colour stored there
   * (V153-Q0b); null when no row holds it.
   */
  | Readonly<{ type: 'selectionColorAt'; place: ColorPlace }>
  /**
   * The arc handles of the selection (V-131 contract, V131-H1), or null: with another tool than
   * `select`, without exactly one ellipse or arc selected, for one that is locked or hidden, itself
   * or by a layer around it, or under 64 screen pixels on a side, and in path edit, text edit, crop
   * and gradient edit mode.
   */
  | Readonly<{ type: 'arcHandles' }>
  /**
   * The layout of a text node through the editor's cache (M6a contract, section 5), or null
   * without a port or for an ID that names no text node.
   */
  | Readonly<{ type: 'textLayout'; id: string }>
  /** Text edit mode, or null (M6b contract, M6b-S1). */
  | Readonly<{ type: 'textEdit' }>
  /** The caret, selection and composition of text edit mode in page space, or null (4.5). */
  | Readonly<{ type: 'textEditOverlay' }>
  /**
   * The registered extensions (MVP M8 contract, M8-X1): a frozen list of `ExtensionSummary`
   * sorted by extension ID. It raises no event and is the same value for the editor's lifetime.
   */
  | Readonly<{ type: 'extensions' }>
  /**
   * The export scene of `ids` on the active page, or of its top-level nodes when `ids` is
   * omitted, or null when nothing would draw (V-30 export contract, V30-S1 to S4).
   */
  | Readonly<{ type: 'exportScene'; ids?: readonly string[] }>
  /** The SVG text of the same export, or null (V30-S5). */
  | Readonly<{ type: 'exportSvg'; ids?: readonly string[] }>
  /**
   * What `exportSvg` of the same `ids` leaves out, in paint order: background blurs whose
   * copies of the backdrop would pass the limit of V-72's contract (V72-G3). Empty when nothing
   * is left out or nothing exports.
   */
  | Readonly<{ type: 'exportSvgOmissions'; ids?: readonly string[] }>
  /**
   * The nodes `ids` of the active page as a style sheet, one rule per node without its content, or
   * null when none is on it (V-160 contract, section 2). Hidden nodes are written too.
   */
  | Readonly<{ type: 'exportCss'; ids: readonly string[] }>
  /**
   * The colour under the page point on the active page at the current zoom, or null (V-39
   * contract, E6): the paint of the topmost painted part, a gradient evaluated at the point,
   * node and ancestor opacity not applied.
   */
  | Readonly<{ type: 'sampleColor'; point: PagePoint }>
  /** The eyedropper's last pick, or null (V-39 contract, E7). */
  | Readonly<{ type: 'pickedColor' }>
  /**
   * The distances from the selection to the node at the page point (V-100 contract, section 2):
   * the node a plain press there would act on, or the innermost one with `deep`; the frame round
   * the selection when the point is on the selection itself. Null without a selection or a node
   * there, with another tool than `select`, during a gesture and in text edit, path edit, crop
   * and gradient edit mode. It changes nothing and raises no event.
   */
  | Readonly<{ type: 'distances'; point: PagePoint; deep?: boolean }>
  /**
   * The effect kinds a panel offers (V-36 contract, section 6), in panel order: all four under
   * `projectEffects: 'v1'`, else E41's drop shadow and layer blur. Frozen; it raises no event and
   * is the same value for the editor's lifetime.
   */
  | Readonly<{ type: 'effectKinds' }>
  /**

   * The deepest visible source node of the instance `id` under `point` (page space), or null
   * (V-37 section 6.3): one inside nested instances by its path key (V122-K1, `overridePath`).
   */
  | Readonly<{ type: 'instanceLayerAt'; id: string; point: PagePoint }>
  /**
   * The page-space corners of the rotated frame of source node `node` as the expansion of
   * instance `id` places it, or null (V-37 section 6.3); `node` may be a path key (V122-K1).
   */
  | Readonly<{ type: 'instanceLayerCorners'; id: string; node: string }>;

/**
 * What one registered extension contributes (MVP M8 contract, M8-X1), as the `extensions` query
 * returns it. Each list is sorted by code unit: `nodeTypes` holds custom node types, `commands`
 * command IDs, `tools` tool IDs and `bindings` the canonical chords of the extension's keymap
 * layer (as the `keymap` query writes them, `action: null` bindings included). Frozen.
 */
export type ExtensionSummary = Readonly<{
  /** The extension's ID. */
  id: string;
  /** The `customType` of each node type the extension registered. */
  nodeTypes: readonly string[];
  /** The ID of each command the extension registered. */
  commands: readonly string[];
  /** The ID of each tool the extension registered. */
  tools: readonly string[];
  /** The canonical chord of each binding in the extension's keymap layer. */
  bindings: readonly string[];
}>;

/**
 * The select tool's resize handle box for the selection, in page space (M1 contract, section
 * 4.4), as the tool picks its handles. The box is the node's own rotated frame for a single node
 * that is not a page-root node with rotation 0; for any other selection it is the page-aligned
 * bounds of the selected nodes' rotated frames. Null for an empty selection. The result is a
 * frozen value computed from the current document, page and selection.
 */
export type SelectionHandles = Readonly<{
  /** Top-left, top-right, bottom-right and bottom-left, in the box's own axes. */
  corners: readonly [PagePoint, PagePoint, PagePoint, PagePoint];
  /** The box's page rotation in radians, normalized to (−π, π]; 0 for a page-aligned box. */
  rotation: number;
  /**
   * The active handles, clockwise from the top-left corner (corners and edge midpoints): a
   * handle is active when it scales an axis of nonzero size, so a box of height 0 (a horizontal
   * line) has no top or bottom edge handle and keeps only its left and right ones and corners. Empty
   * with a locked node in the selection (V31-E2), and in the scale tool with a section (V174-E7).
   */
  handles: readonly PagePoint[];
  /**
   * V-25 slice 9 (the property panel's X, Y, W and H): for a selection of one node, the box the
   * handles sit on in that node's own unrotated axes, relative to its frame's top-left corner:
   * its content box (V-26: a path's curve, a group's children), else `{ 0, 0, width, height }`.
   * Null for several nodes.
   */
  content: Frame | null;
}>;

/**
 * One node of an export scene (V-30 export contract, V30-S3): a container, a path (primitives
 * are turned into their outline paths) or text. `transform` is parent-local, page-space for a
 * root. Nodes with `visible: false` are not in the scene, except a mask source, which only clips.
 */
export type ExportNode = Readonly<{
  id: string;
  transform: SceneAffine;
  opacity: number;
  /** V35-E1: the scene node's blend mode, absent for the default of its kind. */
  blendMode?: SceneBlendMode;
  /**
   * V45-S1: the node's visible effects in list order; present exactly on an effect root, which
   * draws as one layer. A background blur inside another layer of the export is left out, as the
   * canvas leaves it out (V45-S2), so the list can be empty.
   */
  effects?: readonly SceneEffect[];
  /**
   * V45-S3: a box in the node's own space that contains what its subtree draws, before the
   * node's own effects; present with `effects`. Width and height are 0 when it draws nothing.
   */
  contentBounds?: Frame;
}> &
  (
    | Readonly<{
        kind: 'container';
        children: readonly string[];
        clip: SceneClip;
        /** V87-R5: the outline a `rect` clip with round corners cuts along; absent when square. */
        clipOutline?: ScenePathGeometry;
      }>
    | Readonly<{
        kind: 'path';
        geometry: ScenePathGeometry;
        fill: ScenePaint | null;
        stroke: PathStroke | null;
      }>
    | Readonly<{
        kind: 'text';
        lang: string;
        runs: readonly SceneTextRun[];
        /** V161-K7: the web or email address of each of `runs`, or null; absent without any. */
        links?: readonly (string | null)[];
      }>
  );

/** What an export draws (V30-S1 to S4). */
export type ExportScene = Readonly<{
  /** Page space, whole units, at least 1 × 1 (V30-S4); content outside it is cut off. */
  bounds: Frame;
  /** Every node of the roots' subtrees, by scene ID; a container's children name them. */
  nodes: ReadonlyMap<string, ExportNode>;
  /** The roots in paint order, back to front. */
  rootOrder: readonly string[];
  /**
   * V32-E4: the document's image entries that the nodes' image paints name; absent without any.
   * An image paint's `image` is a key of it.
   */
  images?: Readonly<Record<string, ImageAsset>>;
}>;

/**
 * One layer in the outline view (V-155 contract, V155-S1, S2): the path its fills cover, a line's
 * bare segment, the box of a frame, component, set or instance, or the runs of a text. `id` is the
 * node's, or the scene ID of its copy inside an instance; `transform` maps to page space.
 */
export type OutlineItem = Readonly<{ id: string; transform: SceneAffine }> &
  (
    | Readonly<{ kind: 'path'; geometry: ScenePathGeometry }>
    | Readonly<{ kind: 'text'; lang: string; runs: readonly SceneTextRun[] }>
  );

/** The layers of a page as outlines, in paint order, back to front (V155-S1). */
export type OutlineScene = Readonly<{ items: readonly OutlineItem[] }>;

/** V72-G3: an effect that the SVG export leaves out; `id` is the export scene node's. */
export type ExportOmission = Readonly<{ id: string; effect: 'backgroundBlur' }>;

/**
 * V160-Q: a style sheet of some nodes, and how many of its comments name something that its rules
 * leave out or only come near (`Not in CSS`).
 */
export type CssExport = Readonly<{ text: string; notes: number }>;

export type QueryResult<Q extends Query> = Q extends { type: 'document' | 'committedDocument' }
  ? DocumentV8
  : Q extends { type: 'node' }
    ? NodeV8 | null
    : Q extends { type: 'selection' }
      ? readonly string[]
      : Q extends { type: 'tool' }
        ? ToolId
        : Q extends { type: 'viewport' }
          ? RenderCamera
          : Q extends { type: 'history' }
            ? HistoryState
            : Q extends { type: 'overlay' }
              ? ToolOverlay | null
              : Q extends { type: 'activePage' }
                ? string
                : Q extends { type: 'pages' }
                  ? readonly PageV2[]
                  : Q extends { type: 'handles' }
                    ? SelectionHandles | null
                    : Q extends { type: 'viewportSize' }
                      ? ViewportSize | null
                      : Q extends { type: 'keymap' }
                        ? readonly KeyBinding[]
                        : Q extends { type: 'snap' }
                          ? SnapOverlay | null
                          : Q extends {
                                type:
                                  | 'snapping'
                                  | 'rulersVisible'
                                  | 'layoutGridsVisible'
                                  | 'outlineView'
                                  | 'pixelGridVisible'
                                  | 'hasCopiedStyle';
                              }
                            ? boolean
                            : Q extends { type: 'scope' }
                              ? string | null
                              : Q extends { type: 'clipboard' }
                                ? string | null
                                : Q extends { type: 'pathEdit' }
                                  ? PathEditState | null
                                  : Q extends { type: 'imageCrop' }
                                    ? ImageCropState | null
                                    : Q extends { type: 'imageCropOverlay' }
                                      ? ImageCropOverlay | null
                                      : Q extends { type: 'gradientEdit' }
                                        ? GradientEditState | null
                                        : Q extends { type: 'gradientOverlay' }
                                          ? GradientOverlay | null
                                          : Q extends { type: 'cornerHandles' }
                                            ? CornerHandles | null
                                            : Q extends { type: 'spacingHandles' }
                                              ? SpacingHandles | null
                                              : Q extends { type: 'selectionSpacing' }
                                                ? SelectionSpacing | null
                                                : Q extends { type: 'findText' }
                                                  ? readonly TextMatch[]
                                                  : Q extends { type: 'selectionColors' }
                                                    ? SelectionColors | null
                                                    : Q extends { type: 'selectionColorAt' }
                                                      ? Readonly<{
                                                          row: number;
                                                          color: Color;
                                                        }> | null
                                                      : Q extends { type: 'arcHandles' }
                                                        ? ArcHandles | null
                                                        : Q extends { type: 'pathOverlay' }
                                                          ? PathEditOverlay | null
                                                          : Q extends { type: 'textLayout' }
                                                            ? TextLayoutResult | null
                                                            : Q extends { type: 'textEdit' }
                                                              ? TextEditState | null
                                                              : Q extends {
                                                                    type: 'textEditOverlay';
                                                                  }
                                                                ? TextEditOverlay | null
                                                                : Q extends { type: 'extensions' }
                                                                  ? readonly ExtensionSummary[]
                                                                  : Q extends {
                                                                        type: 'exportScene';
                                                                      }
                                                                    ? ExportScene | null
                                                                    : Q extends {
                                                                          type: 'outlineScene';
                                                                        }
                                                                      ? OutlineScene
                                                                      : Q extends {
                                                                            type: 'exportSvg';
                                                                          }
                                                                        ? string | null
                                                                        : Q extends {
                                                                              type: 'exportSvgOmissions';
                                                                            }
                                                                          ? readonly ExportOmission[]
                                                                          : Q extends {
                                                                                type:
                                                                                  | 'sampleColor'
                                                                                  | 'pickedColor';
                                                                              }
                                                                            ? Color | null
                                                                            : Q extends {
                                                                                  type: 'distances';
                                                                                }
                                                                              ? DistanceOverlay | null
                                                                              : Q extends {
                                                                                    type: 'effectKinds';
                                                                                  }
                                                                                ? readonly Effect['kind'][]
                                                                                : Q extends {
                                                                                      type: 'instanceLayerAt';
                                                                                    }
                                                                                  ? string | null
                                                                                  : Q extends {
                                                                                        type: 'instanceLayerCorners';
                                                                                      }
                                                                                    ? | readonly PagePoint[]
                                                                                      | null
                                                                                    : Q extends {
                                                                                          type: 'exportCss';
                                                                                        }
                                                                                      ? CssExport | null
                                                                                      : Q extends {
                                                                                            type: 'pathCommands';
                                                                                          }
                                                                                        ? PathCommands
                                                                                        : number;

export type DocumentChangeCause =
  'command' | 'gesture-update' | 'gesture-commit' | 'gesture-cancel' | 'undo' | 'redo' | 'load';

export type EditorEvent =
  | Readonly<{
      type: 'document';
      cause: DocumentChangeCause;
      revision: number;
      /** IDs of the nodes the change created, changed or removed, sorted (pages excluded). */
      touched: readonly string[];
    }>
  | Readonly<{
      type: 'session';
      field:
        | 'selection'
        | 'tool'
        | 'viewport'
        | 'overlay'
        | 'activePage'
        | 'viewportSize'
        | 'keymap'
        | 'snap'
        | 'snapping'
        /** V-38 contract, V38-C3. */
        | 'rulersVisible'
        | 'layoutGridsVisible'
        /** V-155 contract, V155-C1. */
        | 'outlineView'
        | 'pixelGridVisible'
        /** V-54 contract, V54-E3. */
        | 'hasCopiedStyle'
        | 'scope'
        | 'pathEdit'
        /** Crop mode (V83-E3). */
        | 'imageCrop'
        /** Gradient edit mode (V91-E1). */
        | 'gradientEdit'
        /** The `drag` of the `spacingHandles` query (V148-H4). */
        | 'spacing'
        /** The text layout port's generation changed (M6a contract, section 5). */
        | 'textLayout'
        /** Text edit mode and the text tool style (M6b contract, M6b-S1 and S2). */
        | 'textEdit'
        | 'textStyle'
        /** The polygon tool's side count (V-40). */
        | 'polygonSides'
        /** The eyedropper's last pick (V-39 contract, E7). */
        | 'pickedColor';
    }>
  | RequestEvent
  | DiagnosticEvent;

/**
 * V94-E4: a key asks the host's interface for something that is not the editor's state, so nothing
 * changes here: `rename` to open a field for the layer's name, `showShortcuts` the shortcut list.
 */
export type RequestEvent =
  | Readonly<{ type: 'request'; request: 'rename'; id: string }>
  | Readonly<{ type: 'request'; request: 'showShortcuts' }>
  /** V98-E1: the host's command search. */
  | Readonly<{ type: 'request'; request: 'showCommands' }>
  /** V154-E6: the host's find and replace panel. */
  | Readonly<{ type: 'request'; request: 'showFind' }>;

/**
 * A structured diagnostic from the scene projector (plan section 4.5). The text variant (MVP M6c
 * contract, M6c-P3) tells that the editor has no layout port, so the text units `nodeIds` (sorted
 * scene IDs: text nodes and expanded instance text) project nothing; it is raised at most once
 * per renderer attachment and active page, again after a load or a page switch.
 */
export type DiagnosticEvent =
  | Readonly<{
      type: 'diagnostic';
      /** `renderer-unsupported` is a host capability fact; `scene-rejected` any other rejection. */
      code: 'editor.scene-rejected' | 'editor.renderer-unsupported';
      reason: SceneRejectionReason;
      nodeIds: readonly string[];
    }>
  | Readonly<{
      type: 'diagnostic';
      code: 'editor.text-unavailable';
      reason: 'no-text-layout';
      nodeIds: readonly string[];
    }>
  /**
   * V-35 contract, V35-C4: `ungroupNodes` released the children of a group whose blend mode was
   * not `passThrough`; the group's mode is gone with it. `nodeIds` is the removed group.
   */
  | Readonly<{
      type: 'diagnostic';
      code: 'editor.ungroup-blend';
      reason: 'blend-dropped';
      nodeIds: readonly string[];
    }>;

export interface Editor {
  execute(command: Command): CommandResult;
  query<Q extends Query>(query: Q): QueryResult<Q>;
  /** The listener runs after each change; the returned function unsubscribes. */
  subscribe(listener: (event: EditorEvent) => void): () => void;
  /** An immutable value, replaced on every change (for `useSyncExternalStore`). */
  getSnapshot(): EditorSnapshot;
  /**
   * Keeps `renderer` synchronized with the document and viewport, starting with a full snapshot;
   * replaces any renderer attached before. The returned function detaches it.
   */
  attachRenderer(renderer: RendererSceneSynchronization): () => void;
  /**
   * Whether boolean `id` of the active page has a result to draw (V-129 contract, V129-R5);
   * undefined for any other ID.
   */
  booleanState(id: string): BooleanState | undefined;
  /**
   * Begins a gesture for the host's own controls, such as a drag in a panel (V-149 contract,
   * V149-L0); null while a gesture or a composition is active or a press on the canvas is held.
   */
  beginGesture(): EditorGesture | null;
}

/**
 * One gesture of a host (V-149 contract, V149-L0): `update` applies an absolute command to the live
 * document, `commit` records one undo step, `cancel` puts the document back. Always end it with one of
 * them, also when the control goes: until then the canvas takes no drags and no editing keys.
 * Another document command that changes something, an undo, a tool or page switch ends it, and then
 * nothing here acts, whatever gesture is active: check `active` after each `update`, since a
 * listener's command can end it too. `commit` compares nodes and pages only: a style's or variable's
 * value that no layer shows is put back.
 */
export type EditorGesture = Readonly<{
  active: boolean;
  /** Fails with `editor.invalid-command` for a relative command and once the gesture has ended. */
  update(command: DocumentCommand): CommandResult;
  /**
   * Applies `commands` in order to the document from before the gesture, in place of every earlier
   * `update` and `replace` (V-150 contract, section 3); it also takes relative commands. A refused
   * command leaves the live document as it was. Fails like `update` once the gesture has ended.
   */
  replace(commands: readonly DocumentCommand[]): CommandResult;
  commit(): void;
  cancel(): void;
}>;

/**
 * `ok`: the boolean draws its result. Otherwise it draws nothing: `empty`, its sources leave
 * nothing; `failed`, they cannot be combined as they are; `too-large`, they have too many curves.
 * One around a boolean that cannot be combined answers that one's code.
 */
export type BooleanState = 'ok' | 'empty' | 'failed' | 'too-large';

/** Returns a fresh ID on each call; IDs it returns that already exist are skipped. */
export type IdSource = () => string;

/**
 * The whole editor surface an extension receives (P5 plan, section 5): no store, renderer, GPU
 * or WASM handle, and no other extension's internals.
 */
export type ExtensionApi = Readonly<{
  execute(command: Command): CommandResult;
  query<Q extends Query>(query: Q): QueryResult<Q>;
}>;

/** A custom node type; `customType` is the extension's ID or starts with it and a dot. */
export type CustomNodeType = Readonly<{
  customType: string;
  /** Whether `data` is valid for this type; a throw counts as invalid. */
  validate(data: JsonValue): boolean;
  defaults(): JsonValue;
  /** Path geometry in frame-local page units; the style is the node's own fill and stroke. */
  toScene(data: JsonValue, frame: Frame): Omit<ScenePathGeometry, 'kind'>;
}>;

/** An extension command; its ID is the extension's ID or starts with it and a dot. */
export type ExtensionCommand = Readonly<{
  id: string;
  run(args: JsonValue | undefined, api: ExtensionApi): CommandResult;
}>;

/**
 * The gesture API an extension tool receives (MVP M2 contract, sections 4 and 7): `update`
 * applies an absolute command to the live document, `replace` restores the pre-gesture document
 * and applies its commands in order; commit records one undo step, cancel restores. It acts only
 * while its tool is the active tool.
 */
export type ToolGesture = Readonly<{
  readonly active: boolean;
  /** Returns false while another gesture is active, or when the tool is not active. */
  begin(): boolean;
  /**
   * A relative command (`rotateNodes`, the arrange commands, the path commands) fails: it goes
   * through `replace`.
   */
  update(command: DocumentCommand): CommandResult;
  replace(commands: readonly DocumentCommand[]): CommandResult;
  commit(): void;
  cancel(): void;
}>;

/** What an extension tool receives: the extension API plus the gesture API (no `edit`). */
export type ToolApi = ExtensionApi & Readonly<{ gesture: ToolGesture }>;

/**
 * An extension tool (MVP M2 contract, section 7); its `id` is the extension's ID or starts with
 * it and a dot. `input` gets the events a built-in tool gets (M2-I2) and returns `true` to
 * consume one; `reset` drops drag and overlay state and must issue no command; `overlay` is the
 * state the host draws, surfaced as the editor's `overlay`.
 */
export type ExtensionTool = Readonly<{
  id: string;
  input(event: InputEvent, api: ToolApi): boolean | void;
  reset(): void;
  overlay?(): ToolOverlay | null;
}>;

export type Extension = Readonly<{
  id: string;
  nodeTypes?: readonly CustomNodeType[];
  commands?: readonly ExtensionCommand[];
  /** Tools `setTool` can activate by ID (MVP M2 contract, section 7). */
  tools?: readonly ExtensionTool[];
  /**
   * The extension's keymap layer (M2 contract, section 7): built-in actions and the extension's
   * own commands only.
   */
  bindings?: readonly KeyBinding[];
}>;
