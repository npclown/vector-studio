// Document schemas (P5 editor-slice plan, section 3; MVP M1 contract, section 2). The model imports
// nothing, so these types mirror the matching `contracts` scene fields instead of importing them.
// Schema v8 (docs/plans/viz-schema-v8.md; v7's shape so far) is the document the model returns and writes; the v1
// to v7 types describe the input of `migrateV1toV2` to `migrateV7toV8` only.

export type JsonValue =
  null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** `[0, 1]` per channel. */
export type Color = Readonly<{ r: number; g: number; b: number; a: number }>;

/** In the parent's local space (page units under a page); `width` and `height` are at least 0. */
export type Frame = Readonly<{ x: number; y: number; width: number; height: number }>;

/** The fields of the primitive `SceneStroke`; `width` is in page units. */
export type RectStroke = Readonly<{ color: Color; width: number }>;

export type StrokeCap = 'butt' | 'round' | 'square';
export type StrokeJoin = 'miter' | 'round' | 'bevel';

/** The fields of the contracts `PathStroke`; `width` is in page units, `miterLimit` at least 1. */
export type PathStroke = Readonly<{
  color: Color;
  width: number;
  cap: StrokeCap;
  join: StrokeJoin;
  miterLimit: number;
}>;

export type PathVerb = 'move' | 'line' | 'cubic' | 'close';
export type FillRule = 'nonzero' | 'evenodd';

/**
 * Interleaved x, y in the unit box `[0, 1]²` of the node's frame. `move` and `line` take one
 * point, `cubic` three and `close` none.
 */
export type PathData = Readonly<{
  verbs: readonly PathVerb[];
  points: readonly number[];
  fillRule: FillRule;
}>;

export type NodeBase = Readonly<{
  id: string;
  name: string;
  /** The ID of a page or of a node; in P5 always the page. */
  parent: string;
  frame: Frame;
  opacity: number;
  visible: boolean;
}>;

export type RectangleNode = NodeBase &
  Readonly<{ type: 'rectangle'; fill: Color | null; stroke: RectStroke | null }>;

export type PathNode = NodeBase &
  Readonly<{ type: 'path'; path: PathData; fill: Color | null; stroke: PathStroke | null }>;

/** `customType` and `data` are checked by the owning extension in `editor-core`, not here. */
export type CustomNode = NodeBase &
  Readonly<{
    type: 'custom';
    customType: string;
    data: JsonValue;
    fill: Color | null;
    stroke: PathStroke | null;
  }>;

export type NodeV1 = RectangleNode | PathNode | CustomNode;

/** `children` is in paint order: index 0 is painted first. */
export type PageV1 = Readonly<{ id: string; name: string; children: readonly string[] }>;

export type DocumentV1 = Readonly<{
  schemaVersion: 1;
  id: string;
  /** Exactly one page in P5. */
  pages: readonly [PageV1];
  nodes: Readonly<Record<string, NodeV1>>;
}>;

// Document schema v2 (MVP M1 contract, section 2). Frames are parent-local; `rotation` is radians,
// clockwise on screen, about the frame centre, normalized to (−π, π].

export type Constraint = 'start' | 'end' | 'startEnd' | 'center' | 'scale';
export type Constraints = Readonly<{ horizontal: Constraint; vertical: Constraint }>;
/** V-168 (V168-S1): `reversedTriangle`, `circle` and `diamond` in schema v8 only. */
export type Arrow = 'none' | 'line' | 'triangle' | 'reversedTriangle' | 'circle' | 'diamond';
/** Top-left, top-right, bottom-right, bottom-left; each at least 0. */
export type CornerRadii = readonly [number, number, number, number];

export type NodeBaseV2 = Readonly<{
  id: string;
  name: string;
  /** A page or a container. */
  parent: string;
  frame: Frame;
  rotation: number;
  /** Effective only on a child of a frame. */
  constraints: Constraints;
  opacity: number;
  visible: boolean;
}>;

export type RectangleNodeV2 = NodeBaseV2 &
  Readonly<{
    type: 'rectangle';
    cornerRadii: CornerRadii;
    fill: Color | null;
    stroke: RectStroke | null;
  }>;

export type EllipseNode = NodeBaseV2 &
  Readonly<{ type: 'ellipse'; fill: Color | null; stroke: RectStroke | null }>;

export type LineNode = NodeBaseV2 &
  Readonly<{
    type: 'line';
    /** The two endpoints in the unit box of the frame. */
    points: readonly [number, number, number, number];
    stroke: PathStroke | null;
    startArrow: Arrow;
    endArrow: Arrow;
  }>;

export type PathNodeV2 = NodeBaseV2 &
  Readonly<{ type: 'path'; path: PathData; fill: Color | null; stroke: PathStroke | null }>;

export type CustomNodeV2 = NodeBaseV2 &
  Readonly<{
    type: 'custom';
    customType: string;
    data: JsonValue;
    fill: Color | null;
    stroke: PathStroke | null;
  }>;

/** A group or mask group has at least one child; a mask group's first child is a path. */
export type GroupNode = NodeBaseV2 &
  Readonly<{ type: 'group' | 'maskGroup'; children: readonly string[] }>;

export type FrameNode = NodeBaseV2 &
  Readonly<{
    type: 'frame';
    children: readonly string[];
    fill: Color | null;
    stroke: RectStroke | null;
  }>;

export type LeafNodeV2 = RectangleNodeV2 | EllipseNode | LineNode | PathNodeV2 | CustomNodeV2;
export type ContainerNode = GroupNode | FrameNode;
export type NodeV2 = LeafNodeV2 | ContainerNode;
export type NodeTypeV2 = NodeV2['type'];

export type PageV2 = PageV1;

export type DocumentV2 = Readonly<{
  schemaVersion: 2;
  id: string;
  /** One or more pages. */
  pages: readonly PageV2[];
  nodes: Readonly<Record<string, NodeV2>>;
}>;

// Document schema v3 (MVP M7 contract, section 2): v2 plus the symbol source and its instances.

/** A symbol source (M7-S1): the fields of a frame; never inside another symbol (M7-S3). */
export type SymbolNode = NodeBaseV2 &
  Readonly<{
    type: 'symbol';
    children: readonly string[];
    fill: Color | null;
    stroke: RectStroke | null;
  }>;

/**
 * An instance (M7-S2): a leaf whose content is the expansion of the `symbol` node it names, on
 * any page of the same document; inside a symbol only at v8 (M7-S3, V122-S1); opacity 1 below v6 (M7-S4), any in `[0, 1]` from v6 (M4-L1).
 */
export type InstanceNode = NodeBaseV2 & Readonly<{ type: 'instance'; symbol: string }>;

export type LeafNodeV3 = LeafNodeV2 | InstanceNode;
export type ContainerNodeV3 = ContainerNode | SymbolNode;
export type NodeV3 = LeafNodeV3 | ContainerNodeV3;
export type NodeTypeV3 = NodeV3['type'];

export type PageV3 = PageV2;

export type DocumentV3 = Readonly<{
  schemaVersion: 3;
  id: string;
  /** One or more pages. */
  pages: readonly PageV3[];
  nodes: Readonly<Record<string, NodeV3>>;
}>;

// Document schema v4 (MVP M6a contract, section 2): v3 plus the text leaf.

/** A run's weight (V-70 contract, V70-S2), read only at v8; absent means 400. */
export type TextWeight = 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;

/**
 * The on/off styles of a run (V-49 contract, V49-S1; V70-S1), read only at v8. Absent means
 * false; a validated run holds a key only when it is `true`.
 */
export type TextFlags = Readonly<{
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
}>;

/**
 * How a run's characters are shown (V-115 contract, V115-S1), read only at v8: all in upper or
 * lower case, or each word's first letter in upper case. `none` and absent mean as typed; a
 * validated run holds no `none`.
 */
export type TextCase = 'none' | 'upper' | 'lower' | 'title';

/** A run's weight, flags and case; a validated run holds no weight of 400 and no case `none`. */
export type TextTraits = Readonly<{ weight?: TextWeight }> &
  TextFlags &
  Readonly<{ case?: TextCase }>;

/** V112-S1: the kinds of list a paragraph can be. */
export type TextListKind = 'bullet' | 'number';
/** V112-S1: a list paragraph's level below the first; absent is the first. */
export type TextListLevel = 2 | 3 | 4 | 5;
/** One paragraph of a text node (V70-S4, V112-S1): its list, absent for none, and its level. */
export type TextParagraph = Readonly<{ list?: TextListKind; level?: TextListLevel }>;

/**
 * A style run (M6a-S1 to S3): `size` in page units in `(0, 4096]`; `color` straight alpha, or since
 * v8 a gradient in the unit box of the node's frame (V85-S1). The node text is the concatenation of
 * its runs' `text`. `link`, read only at v8, is a web or email address as `isTextLink` says; the run
 * of an empty text holds none (V161-K1). `letterSpacing`, read only at v8, is in em of the run's
 * size in `[-1, 10]` and takes the place of the node's for this run (V161-R1).
 */
export type TextRun = Readonly<{ text: string; family: string; size: number; color: Paint }> &
  TextTraits &
  Readonly<{ link?: string; letterSpacing?: number }>;

/**
 * A text leaf (M6a-S1 to S5): canonical runs (at least one; adjacent runs differ in style), at
 * most `MAX_TEXT_LENGTH` UTF-16 units in all. No layout is stored (M6a-S6); `frame` is stored
 * for every sizing mode.
 */
export type TextNode = NodeBaseV2 &
  Readonly<{
    type: 'text';
    runs: readonly TextRun[];
    sizing: 'autoWidth' | 'autoHeight' | 'fixed';
    /** V161-J1: `justify` stretches the spaces of each wrapped line; the editor lays it out. */
    align: 'left' | 'center' | 'right' | 'justify';
    /** In em of each run's size; a run may hold its own (V161-R1). */
    letterSpacing: number;
    /** A multiple of each run's size (CSS unitless); not used while the node holds `lineHeightPx`. */
    lineHeight: number;
    /**
     * V161-H1, read only at v8: page units, in `[0.1, 40960]`; the height of every line, whatever
     * the sizes of the runs.
     */
    lineHeightPx?: number;
    /** V70-S3, read only at v8: where a `fixed` box holds its text; absent means the top. */
    verticalAlign?: 'middle' | 'bottom';
    /** V70-S4, read only at v8: one entry per paragraph; absent when none has a list. */
    paragraphs?: readonly TextParagraph[];
    /** V115-S2, read only at v8: page units between paragraphs, in `(0, 4096]`; absent means 0. */
    paragraphSpacing?: number;
    /** V115-S5, read only at v8: the drawn text is cut with an ellipsis; absent means off. */
    truncate?: true;
    /** V115-S5: the most lines a truncated text shows, an integer in `[1, 1000]`; absent: no limit. */
    maxLines?: number;
  }>;

export type LeafNodeV4 = LeafNodeV3 | TextNode;
export type ContainerNodeV4 = ContainerNodeV3;
export type NodeV4 = LeafNodeV4 | ContainerNodeV4;
export type NodeTypeV4 = NodeV4['type'];

export type PageV4 = PageV3;

export type DocumentV4 = Readonly<{
  schemaVersion: 4;
  id: string;
  /** One or more pages. */
  pages: readonly PageV4[];
  nodes: Readonly<Record<string, NodeV4>>;
}>;

// Document schema v5 (M6a contract, section 9, M7-T3): v4 with the text overrides of instances.

/** An instance's text for one text node of its source (M7-T3): canonical runs only. */
export type TextOverride = Readonly<{ runs: readonly TextRun[] }>;

/**
 * An instance at v5 (M7-T3): `textOverrides` is always present (`{}` when none), keyed by the
 * IDs of text nodes of its source's subtree in UTF-16 code unit order, sizes in the source's
 * space.
 */
export type InstanceNodeV5 = NodeBaseV2 &
  Readonly<{
    type: 'instance';
    symbol: string;
    textOverrides: Readonly<Record<string, TextOverride>>;
  }>;

export type LeafNodeV5 = LeafNodeV2 | TextNode | InstanceNodeV5;
export type ContainerNodeV5 = ContainerNodeV4;
export type NodeV5 = LeafNodeV5 | ContainerNodeV5;
export type NodeTypeV5 = NodeV5['type'];

export type PageV5 = PageV4;

export type DocumentV5 = Readonly<{
  schemaVersion: 5;
  id: string;
  /** One or more pages. */
  pages: readonly PageV5[];
  nodes: Readonly<Record<string, NodeV5>>;
}>;

// Document schema v6 (MVP M4 contract, section 2): v5 with paints, gradients, one stroke type and
// dashes on every filled and stroked node. Text runs keep `Color` until V-85 and instances carry no
// paint.

/** One gradient stop: `offset` in `[0, 1]`, `color` straight alpha. */
export type GradientStop = Readonly<{ offset: number; color: Color }>;
/** `angular` and `diamond` since V-133 (V133-S1). */
export type GradientKind = 'linear' | 'radial' | 'angular' | 'diamond';
export type GradientSpread = 'pad' | 'reflect' | 'repeat';

/**
 * A gradient in the unit box `[0, 1]²` of the node's frame (M4-S2, M4-Q2 (a)): `transform` maps
 * gradient space to the unit box, `x' = a·x + c·y + e`, `y' = b·x + d·y + f`; 1 to 16 stops with
 * non-decreasing offsets in `[0, 1]`. Mirrors the contracts `SceneGradient`.
 */
export type Gradient = Readonly<{
  kind: GradientKind;
  transform: readonly [number, number, number, number, number, number];
  stops: readonly GradientStop[];
  spread: GradientSpread;
}>;

/** A solid colour (exactly `r, g, b, a`) or one gradient (M4-S1). */
export type Paint = Color | Gradient;

/**
 * A dash pattern and phase in page units, the units of the stroke's width (M4-S4, mirroring
 * E24-S1): 1 to 16 entries, each at least 0, at least one above 0, a finite period.
 */
export type Dash = Readonly<{ pattern: readonly number[]; phase: number }>;

/** The side of a closed outline a stroke lies on (V71-S1); a centred stroke has none. */
export type StrokeAlign = 'inside' | 'outside';

/** One side of a box. */
export type StrokeSide = 'top' | 'right' | 'bottom' | 'left';

/**
 * The sides of a box a stroke has a width of its own on, in page units (V167-S1); a side without
 * one takes the stroke's `width`.
 */
export type StrokeSides = Readonly<Partial<Record<StrokeSide, number>>>;

/** The one stroke type of every stroked node (M4-S3, M4-Q1 (a)); `color` holds a paint. */
export type Stroke = Readonly<{
  color: Paint;
  width: number;
  cap: StrokeCap;
  join: StrokeJoin;
  miterLimit: number;
  dash: Dash | null;
  /** v8 only (V71-S1); absent: centred on the outline. */
  align?: StrokeAlign;
  /**
   * v8 only (V167-S1); absent: `width` on every side. It has an effect on a rectangle, a frame, a
   * component and a component set (`sidedStroke`) and is kept on other layers.
   */
  sides?: StrokeSides;
}>;

export type RectangleNodeV6 = NodeBaseV2 &
  Readonly<{
    type: 'rectangle';
    cornerRadii: CornerRadii;
    fill: Paint | null;
    stroke: Stroke | null;
  }>;

export type EllipseNodeV6 = NodeBaseV2 &
  Readonly<{ type: 'ellipse'; fill: Paint | null; stroke: Stroke | null }>;

export type LineNodeV6 = NodeBaseV2 &
  Readonly<{
    type: 'line';
    /** The two endpoints in the unit box of the frame. */
    points: readonly [number, number, number, number];
    stroke: Stroke | null;
    startArrow: Arrow;
    endArrow: Arrow;
  }>;

export type PathNodeV6 = NodeBaseV2 &
  Readonly<{ type: 'path'; path: PathData; fill: Paint | null; stroke: Stroke | null }>;

export type CustomNodeV6 = NodeBaseV2 &
  Readonly<{
    type: 'custom';
    customType: string;
    data: JsonValue;
    fill: Paint | null;
    stroke: Stroke | null;
  }>;

export type FrameNodeV6 = NodeBaseV2 &
  Readonly<{
    type: 'frame';
    children: readonly string[];
    fill: Paint | null;
    stroke: Stroke | null;
  }>;

/** A symbol source at v6: the fields of a v6 frame (M7-S1). */
export type SymbolNodeV6 = NodeBaseV2 &
  Readonly<{
    type: 'symbol';
    children: readonly string[];
    fill: Paint | null;
    stroke: Stroke | null;
  }>;

export type LeafNodeV6 =
  | RectangleNodeV6
  | EllipseNodeV6
  | LineNodeV6
  | PathNodeV6
  | CustomNodeV6
  | TextNode
  | InstanceNodeV5;
export type ContainerNodeV6 = GroupNode | FrameNodeV6 | SymbolNodeV6;
export type NodeV6 = LeafNodeV6 | ContainerNodeV6;
export type NodeTypeV6 = NodeV6['type'];

export type PageV6 = PageV5;

export type DocumentV6 = Readonly<{
  schemaVersion: 6;
  id: string;
  /** One or more pages. */
  pages: readonly PageV6[];
  nodes: Readonly<Record<string, NodeV6>>;
}>;

// Document schema v7 (E41 contract, section 3): v6 with `effects` on every node.

/**
 * A drop shadow (E41-S2): `offsetX`, `offsetY` and `radius` in node-local units (E41-S4), the
 * Gaussian's `σ = radius / 2`; `color` straight alpha.
 */
export type DropShadowEffect = Readonly<{
  kind: 'dropShadow';
  visible: boolean;
  color: Color;
  offsetX: number;
  offsetY: number;
  radius: number;
  /**
   * V-109 (V109-S1): how far the shadow's shape grows before the blur, in node-local units;
   * absent is 0. Read at v8 only.
   */
  spread?: number;
}>;

/** A blur of the node's whole rendered layer (E41-S2), `σ = radius / 2`. */
export type LayerBlurEffect = Readonly<{ kind: 'layerBlur'; visible: boolean; radius: number }>;

/** The effect kinds of v7 (E41-S2). */
export type EffectV7 = DropShadowEffect | LayerBlurEffect;

/**
 * An inner shadow (V-36 contract, V36-S1): a drop shadow's fields and ranges, drawn inside the
 * node's hardened coverage.
 */
export type InnerShadowEffect = Readonly<{
  kind: 'innerShadow';
  visible: boolean;
  color: Color;
  offsetX: number;
  offsetY: number;
  radius: number;
  /** V109-S1: as a drop shadow's; a positive value makes the shadow reach farther in. */
  spread?: number;
}>;

/** A blur of what lies behind the node, inside its coverage (V36-S1), `σ = radius / 2`. */
export type BackgroundBlurEffect = Readonly<{
  kind: 'backgroundBlur';
  visible: boolean;
  radius: number;
}>;

/** The effect kinds of v8 (V36-S1): v7's and the two V-36 adds. */
export type Effect = DropShadowEffect | LayerBlurEffect | InnerShadowEffect | BackgroundBlurEffect;

/** The field v7 adds to every node (E41-S1): at most 8 effects, at most one layer blur (E41-S3). */
export type NodeEffectsV7 = Readonly<{ effects: readonly EffectV7[] }>;

/** v8's `effects` (V36-S2): E41-S3's limits, plus at most one background blur. */
export type NodeEffects = Readonly<{ effects: readonly Effect[] }>;

export type RectangleNodeV7 = RectangleNodeV6 & NodeEffectsV7;
export type EllipseNodeV7 = EllipseNodeV6 & NodeEffectsV7;
export type LineNodeV7 = LineNodeV6 & NodeEffectsV7;
export type PathNodeV7 = PathNodeV6 & NodeEffectsV7;
export type CustomNodeV7 = CustomNodeV6 & NodeEffectsV7;
export type TextNodeV7 = TextNode & NodeEffectsV7;
export type InstanceNodeV7 = InstanceNodeV5 & NodeEffectsV7;
export type GroupNodeV7 = GroupNode & NodeEffectsV7;
/**
 * A page guide (V-38 contract, V38-S1): `axis: 'x'` is a vertical line at page x = `value`,
 * `'y'` a horizontal line at page y = `value`.
 */
export type Guide = Readonly<{ axis: 'x' | 'y'; value: number }>;

/** A uniform layout grid (V38-S2): lines every `size` page units from the frame's top-left. */
export type UniformLayoutGrid = Readonly<{
  type: 'grid';
  size: number;
  color: Color;
  visible: boolean;
}>;

/**
 * Columns or rows (V38-S2): `count` bands of `size` (ignored by `stretch`) with `gutter` between
 * them, `offset` from the aligned side (the margin for `stretch`, ignored by `center`).
 */
export type BandLayoutGrid = Readonly<{
  type: 'columns' | 'rows';
  count: number;
  align: 'stretch' | 'start' | 'center' | 'end';
  size: number;
  gutter: number;
  offset: number;
  color: Color;
  visible: boolean;
}>;

/** A frame's or symbol's layout grid (V38-S2). */
export type LayoutGrid = UniformLayoutGrid | BandLayoutGrid;

/** The optional field V-38 adds to a frame or symbol (V38-S2); absent means none. */
export type NodeLayoutGrids = Readonly<{ layoutGrids?: readonly LayoutGrid[] }>;

export type FrameNodeV7 = FrameNodeV6 & NodeEffectsV7;
export type SymbolNodeV7 = SymbolNodeV6 & NodeEffectsV7;

export type LeafNodeV7 =
  | RectangleNodeV7
  | EllipseNodeV7
  | LineNodeV7
  | PathNodeV7
  | CustomNodeV7
  | TextNodeV7
  | InstanceNodeV7;
export type ContainerNodeV7 = GroupNodeV7 | FrameNodeV7 | SymbolNodeV7;
export type NodeV7 = LeafNodeV7 | ContainerNodeV7;
export type NodeTypeV7 = NodeV7['type'];

export type PageV7 = PageV6;

export type DocumentV7 = Readonly<{
  schemaVersion: 7;
  id: string;
  /** One or more pages. */
  pages: readonly PageV7[];
  nodes: Readonly<Record<string, NodeV7>>;
}>;

// Document schema v8 (docs/plans/viz-schema-v8.md, gap-list items V-31 to V-40): introduced as v7's shape
// so the ten items can each add their fields to one unreleased version instead of bumping it in
// turn. V-35 replaces `fill` by `fills` and adds `blendMode` to every node (V35-S1, S2).

/**
 * V-35 contract (docs/plans/viz-v35-fills-blend-contract.md), V35-S2: the W3C Compositing Level 1
 * blend modes, and `passThrough`, which only a container or instance takes.
 */
export type BlendMode =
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
  | 'luminosity';
export type ContainerBlendMode = BlendMode | 'passThrough';

/**
 * V-67 contract (docs/plans/viz-v67-flip-content-contract.md), V67-S1: whether the content is
 * mirrored left to right (`flipX`) and top to bottom (`flipY`) in its own box. Absent or `false`
 * is not mirrored, and a validated value has a key only when it is `true`.
 */
export type ContentFlip = Readonly<{ flipX?: boolean; flipY?: boolean }>;

/** V-32 (V32-M3): how an image paint fits its node. */
export type ImageScaleMode = 'fill' | 'fit' | 'stretch' | 'tile';

/**
 * V-32 (V32-M3): an image as a fill paint. `image` names an entry of the document's `images`;
 * `scale` is finite in `[0.01, 100]`, used by `tile` and stored for every mode.
 */
export type ImagePaint = Readonly<{
  kind: 'image';
  image: string;
  scaleMode: ImageScaleMode;
  scale: number;
}> &
  ContentFlip &
  Readonly<{ crop?: ImageCrop; adjust?: ImageAdjust }>;

/**
 * V-83 contract (docs/plans/viz-v83-image-crop-contract.md), V83-S1: which part of an image shows
 * in mode `fill`. `x` and `y` in `[0, 1]` are the point of the unflipped image, in fractions of
 * its size, at the centre of the box; `zoom` in `[1, 100]` multiplies the scale at which the image
 * just covers the box. A validated paint has no `crop` when it is the default, 0.5, 0.5 and 1.
 */
export type ImageCrop = Readonly<{ x: number; y: number; zoom: number }>;

/**
 * V-134 contract (docs/plans/viz-v134-image-adjustments-contract.md), V134-S1: how the colours of
 * an image are changed where this paint draws it; the image itself stays. Each value is from -1 to
 * 1. A validated paint has only the values other than 0, and no `adjust` without one.
 */
export type ImageAdjust = Readonly<{
  exposure?: number;
  contrast?: number;
  saturation?: number;
  temperature?: number;
  tint?: number;
  highlights?: number;
  shadows?: number;
}>;

/** V-32 (V32-M3): the paint of a fill slot; strokes keep `Paint`. */
export type FillPaint = Paint | ImagePaint;

/** V35-S2: one fill of a node, painted bottom first; `opacity` in `[0, 1]`. */
export type Fill = Readonly<{
  paint: FillPaint;
  visible: boolean;
  opacity: number;
  blendMode: BlendMode;
}>;

/** V35-S2: the fills that replace v7's single `fill` (at most MAX_FILLS). */
export type NodeFills = Readonly<{ fills: readonly Fill[] }>;
/**
 * V86-S1: the strokes painted over `stroke`, bottom first (at most MAX_STROKES - 1); absent when
 * there is none.
 */
export type NodeStrokes = Readonly<{ moreStrokes?: readonly Stroke[] }>;
/** V35-S2: a leaf's blend mode. */
export type LeafBlend = Readonly<{ blendMode: BlendMode }>;
/** V35-S2: a container's or instance's blend mode. */
export type ContainerBlend = Readonly<{ blendMode: ContainerBlendMode }>;

/**
 * V138-B-S1: the variable mode, by ID, that a frame, component or instance and its content show;
 * absent means that of the nearest ancestor with one, else the document's active mode.
 */
export type NodeVariableMode = Readonly<{ variableMode?: string }>;

/** The field V-39 adds to every v8 node (V39-S4): its bindings, absent when it has none. */
export type NodeBindings = Readonly<{ bindings?: Bindings }>;

/**
 * V-31 contract, V31-S1: the optional lock. Absent or `false` is unlocked, and a validated node
 * has the key only when locked; locked nodes cannot be picked or transformed on the canvas.
 */
export type NodeLock = Readonly<{ locked?: boolean }>;

/**
 * V-165 contract (docs/plans/viz-v165-export-settings-contract.md), V165-S1: one export setting of
 * a layer, that is one file of an export. `scale` is above 0 and at most 16, 1 when absent, and
 * used by `png` and `jpg` only. `suffix` goes after the layer's name in the file name: at most 64
 * UTF-16 code units, none when absent.
 */
export type ExportSetting = Readonly<{
  format: 'png' | 'jpg' | 'svg' | 'pdf';
  scale?: number;
  suffix?: string;
}>;

/** V165-S1: a layer's export settings, 1 to MAX_EXPORT_SETTINGS; absent when it has none. */
export type NodeExportSettings = Readonly<{ exportSettings?: readonly ExportSetting[] }>;

/**
 * V-166 contract (docs/plans/viz-v166-aspect-lock-contract.md), V166-S1: `aspectLock` is `true` when
 * the layer keeps its ratio of width to height in a resize by hand; absent when it is free. No
 * command that sets a size reads it, and no ratio is stored.
 */
export type NodeAspectLock = Readonly<{ aspectLock?: true }>;

/** What a component property sets (V122-P1): a text, a visibility or the component of an instance. */
export type ComponentPropertyType = 'text' | 'boolean' | 'instanceSwap';

/**
 * V122-P1: one property of a component, in the list of a symbol outside a set or of a symbol set,
 * whose variants share it. `id` and `name` are distinct in the list.
 */
export type ComponentProperty = Readonly<{
  id: string;
  name: string;
  type: ComponentPropertyType;
  /**
   * V-171 contract (docs/plans/viz-v171-exposed-properties-preferred-values-contract.md), V171-S2:
   * on an `instanceSwap` only, 1 to MAX_PREFERRED_VALUES distinct component IDs to offer first;
   * absent without any. An entry that names no component has no effect.
   */
  preferred?: readonly string[];
}>;

/** V122-P3: the value of a text, a boolean or an instance swap property. */
export type PropertyValue = string | boolean | Readonly<{ symbol: string }>;

/**
 * V122-P2: the properties, by ID, that set a layer of a component: the content of a text, the
 * visibility of any layer, the component of a nested instance. Absent when empty.
 */
export type PropertyRefs = Readonly<{ text?: string; visible?: string; symbol?: string }>;

/** V122-P2: on any v8 node inside a symbol. */
export type NodePropertyRefs = Readonly<{ propertyRefs?: PropertyRefs }>;

/** V122-P1: on a symbol outside a set and on a symbol set; absent when empty. */
export type ComponentProperties = Readonly<{ properties?: readonly ComponentProperty[] }>;

/** V122-P3: values by property ID; absent when empty. */
export type PropertyValues = Readonly<Record<string, PropertyValue>>;

export type RectangleNodeV8 = Omit<RectangleNodeV6, 'fill'> &
  NodeFills &
  NodeStrokes &
  LeafBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  NodePropertyRefs &
  NodeBindings &
  NodeSizing &
  CornerSmoothing;
export type EllipseNodeV8 = Omit<EllipseNodeV6, 'fill'> &
  NodeFills &
  NodeStrokes &
  LeafBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  NodePropertyRefs &
  NodeBindings &
  NodeSizing;
export type LineNodeV8 = LineNodeV6 &
  NodeStrokes &
  LeafBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  NodePropertyRefs &
  NodeBindings &
  NodeSizing;
/**
 * V-131 contract (docs/plans/viz-v131-editable-polygons-arcs-contract.md), V131-S1: the shape a
 * path was made from, a polygon by its sides or an arc of the ellipse in the frame by its angles
 * (degrees, clockwise from three o'clock) and the ratio of its inner to its outer radius. The
 * path stays what is drawn; `flipX` and `flipY` say on which axes it was mirrored. A polygon's
 * `radius` (V-170 contract, V170-P1) rounds every corner, in page units, above 0; absent is none.
 */
export type ShapeRecipe = (
  | Readonly<{ kind: 'polygon'; sides: number; radius?: number }>
  | Readonly<{ kind: 'arc'; start: number; sweep: number; ratio: number }>
) &
  Readonly<{ flipX?: true; flipY?: true }>;

/**
 * `startArrow` and `endArrow` (V-168 contract, docs/plans/viz-v168-arrowheads-contract.md,
 * V168-S2): the kinds at the start and the end of every open subpath. Absent is `none`, which a
 * path never holds.
 */
export type PathNodeV8 = Omit<PathNodeV6, 'fill'> &
  Readonly<{ shape?: ShapeRecipe; startArrow?: Arrow; endArrow?: Arrow }> &
  NodeFills &
  NodeStrokes &
  LeafBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  NodePropertyRefs &
  NodeBindings &
  NodeSizing;
export type CustomNodeV8 = Omit<CustomNodeV6, 'fill'> &
  NodeFills &
  NodeStrokes &
  LeafBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  NodePropertyRefs &
  NodeBindings &
  NodeSizing;
export type TextNodeV8 = TextNode &
  LeafBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  NodePropertyRefs &
  ContentFlip &
  NodeBindings &
  NodeSizing;
export type GroupNodeV8 = GroupNode &
  ContainerBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  NodePropertyRefs &
  NodeBindings &
  NodeSizing;
export type FrameNodeV8 = Omit<FrameNodeV6, 'fill'> &
  NodeFills &
  NodeStrokes &
  ContainerBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  NodePropertyRefs &
  NodeLayoutGrids &
  NodeVariableMode &
  NodeBindings &
  NodeSizing &
  FrameLayout &
  NodeClip &
  FrameCorners;

/**
 * The fields of an instance's source node an instance may override (V-37 contract, V37-S3): the
 * appearance fields; text runs stay in `textOverrides`, and `blendMode` is not overridable
 * (V37-Q5). At least one field is present. `fills` is the node field's own list (V35-S2; V-37
 * V35 rebase amendment 2026-11-12). `symbol` and `properties` apply to an instance layer
 * only (V122-K2).
 */
export type NodeOverride = Readonly<{
  fills?: readonly Fill[];
  stroke?: Stroke | null;
  /** V86-S3: an empty list is kept; it means no strokes above the first. */
  moreStrokes?: readonly Stroke[];
  opacity?: number;
  visible?: boolean;
  effects?: readonly Effect[];
  /** V122-K2: the component a nested instance shows, by its symbol's ID. */
  symbol?: string;
  /** V122-K2: the property values of a nested instance (V122-P3). */
  properties?: PropertyValues;
  /** V172-S1: the look of a text layer, apart from its words. */
  typography?: OverrideTypography;
}>;

/**
 * V37-S3: `overrides` is keyed by node IDs of the source subtree, or by paths into its nested
 * instances (V122-K1, `overridePath`); absent when empty.
 */
export type InstanceNodeV8 = InstanceNodeV5 &
  ContainerBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  NodePropertyRefs &
  ContentFlip &
  NodeVariableMode &
  NodeBindings &
  NodeSizing &
  Readonly<{
    overrides?: Readonly<Record<string, NodeOverride>>;
    /** V122-P3: values for the properties of the component it shows; an unknown ID has no effect. */
    properties?: PropertyValues;
    /**
     * V171-S1: on an instance inside a symbol, `true` when an instance of that component offers this
     * layer's component and properties beside its own; absent when it does not. Nothing drawn
     * reads it.
     */
    exposed?: true;
  }>;

/**
 * V37-S2: a symbol in a symbol set names its variant by property values; absent outside a set.
 */
export type SymbolNodeV8 = Omit<SymbolNodeV6, 'fill'> &
  NodeFills &
  NodeStrokes &
  ContainerBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  ComponentProperties &
  NodeLayoutGrids &
  NodeVariableMode &
  NodeBindings &
  NodeSizing &
  FrameLayout &
  NodeClip &
  FrameCorners &
  Readonly<{ variant?: Readonly<Record<string, string>> }>;

/** The nodes that may have a variable mode of their own (V138-B-S1). */
export type ModeHolderNode = FrameNodeV8 | SymbolNodeV8 | InstanceNodeV8;

/** A component set (V37-S1) before V-35: a frame's v6 fields (`fill`), holding only symbols. */
export type SymbolSetNodeV6 = NodeBaseV2 &
  Readonly<{
    type: 'symbolSet';
    children: readonly string[];
    fill: Paint | null;
    stroke: Stroke | null;
  }>;

/** A component set (V37-S1): a frame's fields, holding only symbols. */
export type SymbolSetNode = NodeBaseV2 &
  NodeFills &
  NodeStrokes &
  ContainerBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  ComponentProperties &
  NodeBindings &
  NodeSizing &
  Readonly<{
    type: 'symbolSet';
    children: readonly string[];
    stroke: Stroke | null;
  }>;

/** V129-S1: the operation of a boolean. */
export type BooleanOp = 'union' | 'subtract' | 'intersect' | 'exclude';

/** A boolean (V129-S1) before V-35: a path's v6 fields (`fill`) without `path`. */
export type BooleanNodeV6 = NodeBaseV2 &
  Readonly<{
    type: 'boolean';
    op: BooleanOp;
    children: readonly string[];
    fill: Paint | null;
    stroke: Stroke | null;
  }>;

/**
 * A boolean (V129-S1): a path's fields without `path`, an operation and its sources, bottom first.
 * Its shape is the result of the operation, never stored. Its frame fits the sources, as a group's.
 */
export type BooleanNode = NodeBaseV2 &
  NodeFills &
  NodeStrokes &
  LeafBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  NodePropertyRefs &
  NodeBindings &
  NodeSizing &
  Readonly<{
    type: 'boolean';
    op: BooleanOp;
    children: readonly string[];
    stroke: Stroke | null;
  }>;

/** A section (V174-S1) before V-35: a frame's v6 fields (`fill`). */
export type SectionNodeV6 = NodeBaseV2 &
  Readonly<{
    type: 'section';
    children: readonly string[];
    fill: Paint | null;
    stroke: Stroke | null;
  }>;

/**
 * A section (V-174 contract, docs/plans/viz-v174-sections-contract.md, V174-S1): a named area on a
 * page or in another section. It never clips and is no level of its own. `rotation` is 0, `opacity`
 * 1, `blendMode` `passThrough` and `effects` empty: a document holds no other value. The optional keys
 * of an aspect lock, property references and sizing, typed on every node, are refused on a section.
 */
export type SectionNode = NodeBaseV2 &
  NodeFills &
  NodeStrokes &
  ContainerBlend &
  NodeEffects &
  NodeLock &
  NodeAspectLock &
  NodeExportSettings &
  NodePropertyRefs &
  NodeBindings &
  NodeSizing &
  Readonly<{
    type: 'section';
    children: readonly string[];
    stroke: Stroke | null;
  }>;

export type LeafNodeV8 =
  | RectangleNodeV8
  | EllipseNodeV8
  | LineNodeV8
  | PathNodeV8
  | CustomNodeV8
  | TextNodeV8
  | InstanceNodeV8;
export type ContainerNodeV8 =
  GroupNodeV8 | BooleanNode | FrameNodeV8 | SymbolNodeV8 | SymbolSetNode | SectionNode;
export type NodeV8 = LeafNodeV8 | ContainerNodeV8;
export type NodeTypeV8 = NodeV8['type'];

/** V-41 contract, V41-S2: a page's canvas grid, lines every `size` page units. */
export type PageGrid = Readonly<{ size: number; color: Color }>;

/**
 * A page with its optional guides (V38-S1; absent means none), canvas background (V41-S1) and
 * canvas grid (V41-S2); an absent `background` or `grid` means the default above.
 */
export type PageV8 = PageV6 &
  Readonly<{ guides?: readonly Guide[]; background?: Color; grid?: PageGrid }>;

/** V-32 contract (docs/plans/viz-v32-image-contract.md), V32-M1: an image asset's format. */
export type ImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

/**
 * V32-M1: one image of the document's `images` table, keyed by the lowercase hex SHA-256 of its
 * decoded bytes. `width` and `height` are the natural size after EXIF orientation; `data` is
 * standard base64 with padding.
 */
export type ImageAsset = Readonly<{
  mimeType: ImageMimeType;
  width: number;
  height: number;
  data: string;
}>;

export type DocumentV8 = Readonly<{
  schemaVersion: 8;
  id: string;
  /** V-39 (V39-S1): named paints, 1 to 1,000 when present, in panel order. */
  colorStyles?: readonly ColorStyle[];
  /** V-81 (V81-S1): named typographies, 1 to 1,000 when present, in panel order. */
  textStyles?: readonly NamedTextStyle[];
  /** V-88 (V88-S1): named effect lists, 1 to 1,000 when present, in panel order. */
  effectStyles?: readonly EffectStyle[];
  /** V-138 (V138-C-S1): named layout grid lists, 1 to 1,000 when present, in panel order. */
  gridStyles?: readonly GridStyle[];
  /** V-39 (V39-S2): the variables and their modes, present only with a variable. */
  variables?: VariableSet;
  /** One or more pages. */
  pages: readonly PageV8[];
  nodes: Readonly<Record<string, NodeV8>>;
  /**
   * V32-M1: the image table; absent means none (`{}`), and parsing keeps it absent when the JSON
   * has none. Serialize omits an empty table.
   */
  images?: Readonly<Record<string, ImageAsset>>;
}>;

// V-39 contract (docs/plans/viz-v39-styles-variables-contract.md), section 2: colour styles,
// variables with modes, and the bindings of node properties to them. A bound property keeps its
// concrete value (V39-Q1), equal to the reference's resolved value (V39-S5).

/** A named paint (V39-S1). */
export type ColorStyle = Readonly<{ id: string; name: string; paint: Paint }>;

/**
 * What a text style sets (V81-S1): `family`, `size`, `weight` and `italic` of every run and the
 * node's `letterSpacing`, `lineHeight` and `lineHeightPx` (V161-H2), the last removed where the style
 * has none. An absent weight is 400.
 */
export type Typography = Readonly<{
  family: string;
  size: number;
  weight?: TextWeight;
  italic?: true;
  letterSpacing: number;
  lineHeight: number;
  lineHeightPx?: number;
}>;

/**
 * What an instance sets of a text's typography (V172-S1), one or more keys; an absent key stays as
 * beneath, so a `weight` of 400 and an `italic` of false are stored. With `style`, a text style's
 * ID, it holds that style's values: every key, and `lineHeightPx` exactly when the style has one
 * (V172-S2). Sizes are in the component's space (V172-S4).
 */
export type OverrideTypography = Readonly<{
  style?: string;
  family?: string;
  size?: number;
  weight?: TextWeight;
  italic?: boolean;
  letterSpacing?: number;
  lineHeight?: number;
  lineHeightPx?: number;
}>;

/** A named typography (V81-S1). */
export type NamedTextStyle = Readonly<{ id: string; name: string }> & Typography;

/** A named list of one or more effects (V88-S1). */
export type EffectStyle = Readonly<{ id: string; name: string; effects: readonly Effect[] }>;

/** A named list of 1 to 16 layout grids (V138-C-S1). */
export type GridStyle = Readonly<{ id: string; name: string; grids: readonly LayoutGrid[] }>;

/** One mode of the variable set (V39-S2). */
export type VariableMode = Readonly<{ id: string; name: string }>;

/** A value that is another variable's, of the same type, in the same mode (V138-A-S1). */
export type VariableAlias = Readonly<{ alias: string }>;

/** A variable's own value: a colour, a number, a text or a yes or no (V39-S2, V147-S1). */
export type VariableValue = Color | number | string | boolean;

/**
 * A colour, number, string or boolean variable with exactly one value per mode (V39-S2, V147-S1),
 * which may be an alias of another variable (V138-A-S1).
 */
export type Variable =
  | Readonly<{
      id: string;
      name: string;
      type: 'color';
      values: Readonly<Record<string, Color | VariableAlias>>;
    }>
  | Readonly<{
      id: string;
      name: string;
      type: 'number';
      values: Readonly<Record<string, number | VariableAlias>>;
    }>
  | Readonly<{
      id: string;
      name: string;
      type: 'string';
      values: Readonly<Record<string, string | VariableAlias>>;
    }>
  | Readonly<{
      id: string;
      name: string;
      type: 'boolean';
      values: Readonly<Record<string, boolean | VariableAlias>>;
    }>;

/** The variables, their 1 to 16 modes and the active `mode` (V39-S2). */
export type VariableSet = Readonly<{
  modes: readonly VariableMode[];
  mode: string;
  items: readonly Variable[];
}>;

/**
 * What a binding names: a colour style, a text, effect or grid style (each for its own key only)
 * or a variable (V39-S4).
 */
export type BindingRef = Readonly<{ style: string }> | Readonly<{ variable: string }>;

/** The node properties a binding can hold (V39-S4, V147-S2), in canonical order. */
export type BindingKey =
  | 'fill'
  | 'stroke'
  | 'text'
  | 'opacity'
  | 'strokeWidth'
  | 'cornerRadius'
  | 'gap'
  | 'paddingTop'
  | 'paddingRight'
  | 'paddingBottom'
  | 'paddingLeft'
  | 'width'
  | 'height'
  | 'fontSize'
  | 'characters'
  | 'visible'
  | 'textStyle'
  | 'effectStyle'
  | 'gridStyle';

/** A node's bindings (V39-S4): never empty when present. */
export type Bindings = Readonly<Partial<Record<BindingKey, BindingRef>>>;
// V-34 auto layout (contract sections 2 and 3): optional fields on the unreleased v8.

/**
 * A frame's auto layout (V34-S1): padding is top, right, bottom, left. `wrap` and `counterGap`
 * (V78-S1) take effect only while `direction` is `horizontal`; `counterGap`, the space between
 * lines, is `gap` when absent. `counterAlign` is `baseline` in effect only in a row (V169-S1,
 * `crossAlignOf`). With `strokesInLayout` the strokes of the frame itself take room inside it, and
 * with `firstOnTop` the first child of the flow is drawn above the ones after it (V169-S2).
 */
export type AutoLayout = Readonly<{
  direction: 'horizontal' | 'vertical';
  gap: number;
  padding: readonly [number, number, number, number];
  primaryAlign: 'start' | 'center' | 'end' | 'spaceBetween';
  counterAlign: 'start' | 'center' | 'end' | 'baseline';
  wrap?: true;
  counterGap?: number;
  strokesInLayout?: true;
  firstOnTop?: true;
}>;

/** One axis of a node's sizing (V34-S2). */
export type AxisSizing = 'fixed' | 'hug' | 'fill';

/** A node's sizing (V34-S2); absent means fixed on both axes. */
export type LayoutSizing = Readonly<{ horizontal: AxisSizing; vertical: AxisSizing }>;

/** The least and greatest sizes of a node under auto layout (V78-S3); a minimum wins. */
export type LayoutLimits = Readonly<{
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
}>;

/**
 * A node's sizing (V34-S2), its place in an auto-layout parent (V78-S2: `absolute` takes it out of
 * the flow) and its size limits (V78-S3). The first two do nothing under any other parent, the
 * limits also hold on an auto-layout frame itself. On every v8 node.
 */
export type NodeSizing = Readonly<{
  layoutSizing?: LayoutSizing;
  layoutPosition?: 'absolute';
  layoutLimits?: LayoutLimits;
}>;

/** V-34's `autoLayout`, on v8 frames (V34-S1) and symbols (V125-S1). */
export type FrameLayout = Readonly<{ autoLayout?: AutoLayout }>;

/**
 * V84-S1: `false` lets a frame or symbol show its content outside its box; absent means that it
 * clips. An instance does as its source, a component set always clips.
 */
export type NodeClip = Readonly<{ clipContent?: false }>;

/**
 * V87-S1: the corner radii of a frame or symbol, never four zeros: absent means square. An instance
 * draws its source's; a component set is square.
 */
export type FrameCorners = Readonly<{ cornerRadii?: CornerRadii }> & CornerSmoothing;

/**
 * V170-S1: how gently the round corners of a rectangle, frame or symbol bend into their sides, above
 * 0 and at most 1; absent means not at all. An instance draws its source's.
 */
export type CornerSmoothing = Readonly<{ cornerSmoothing?: number }>;

/** The auto layout fields: `autoLayout` on frames and symbols only, the others on every node. */
export type LayoutFields = Readonly<{ autoLayout?: AutoLayout }> & NodeSizing;
