import { BINDING_KEYS, isModeHolder, isVariableAlias } from './bindings.js';
import { cornerSmoothingOf } from './corners.js';
import { REVISION_RULES, requiredRevision, type RevisionRule } from './format-revision.js';
import { storedAdjust } from './image-adjust.js';
import { LIMIT_KEYS } from './layout-limits.js';
import { ownRunFields, textTraitsOf, TYPOGRAPHY_KEYS } from './text-style.js';
import { STROKE_SIDES } from './stroke-sides.js';
import type {
  BooleanNodeV6,
  VariableSet,
  Dash,
  DocumentV8,
  Effect,
  ExportSetting,
  Fill,
  FillPaint,
  ContentFlip,
  ImagePaint,
  JsonValue,
  LayoutGrid,
  LayoutFields,
  NodeV6,
  NodeOverride,
  OverrideTypography,
  PropertyValues,
  NodeV8,
  Paint,
  ShapeRecipe,
  Stroke,
  StrokeSides,
  SectionNodeV6,
  SymbolSetNodeV6,
  TextRun,
} from './types.js';

// Fixed key order (plan section 3.3). Node and custom-data keys are inserted in code-unit order,
// so the text does not depend on the order nodes were created, deleted or restored in. (Object
// property order still lists array-index-like keys first, in numeric order; that is also fixed.)

type Ordered = { [key: string]: unknown };

function color(value: { r: number; g: number; b: number; a: number }): Ordered {
  return { r: value.r, g: value.g, b: value.b, a: value.a };
}

function nullable<T>(value: T | null, map: (value: T) => Ordered): Ordered | null {
  return value === null ? null : map(value);
}

/** A colour as `r, g, b, a`; a gradient as `kind, transform, stops, spread` (M4 section 2). */
function paint(value: Paint): Ordered {
  if (!('kind' in value)) return color(value);
  return {
    kind: value.kind,
    transform: [...value.transform],
    stops: value.stops.map((stop) => ({ offset: stop.offset, color: color(stop.color) })),
    spread: value.spread,
  };
}

/** V67-S3: `flipX`, `flipY`, each only when true. */
function flips(value: ContentFlip): Ordered {
  return {
    ...(value.flipX === true && { flipX: true }),
    ...(value.flipY === true && { flipY: true }),
  };
}

/**
 * V32-M3 key order: `kind, image, scaleMode, scale`, then the flips (V67-S3), the crop (V83-S2) and
 * the adjustments (V134-S1).
 */
function imagePaint(value: ImagePaint): Ordered {
  const adjust = storedAdjust(value);
  return {
    kind: 'image',
    image: value.image,
    scaleMode: value.scaleMode,
    scale: value.scale,
    ...flips(value),
    ...(value.crop !== undefined && {
      crop: { x: value.crop.x, y: value.crop.y, zoom: value.crop.zoom },
    }),
    ...(adjust !== undefined && { adjust }),
  };
}

function fillPaint(value: FillPaint): Ordered {
  return 'kind' in value && value.kind === 'image' ? imagePaint(value) : paint(value);
}

/** V131-S1, V170-P1 key order: `kind`, `sides` and `radius` or `start, sweep, ratio`, then the flips. */
function shapeRecipe(value: ShapeRecipe): Ordered {
  const own =
    value.kind === 'polygon'
      ? { sides: value.sides, ...(value.radius === undefined ? {} : { radius: value.radius }) }
      : { start: value.start, sweep: value.sweep, ratio: value.ratio };
  return { kind: value.kind, ...own, ...flips(value) };
}

function dash(value: Dash): Ordered {
  return { pattern: [...value.pattern], phase: value.phase };
}

/** V167-S2: the own widths in the order top, right, bottom, left; no key without one. */
function strokeSides(sides: StrokeSides | undefined): Ordered {
  const own = STROKE_SIDES.filter((side) => sides?.[side] !== undefined);
  if (own.length === 0) return {};
  return { sides: Object.fromEntries(own.map((side) => [side, sides![side]])) };
}

function stroke(value: Stroke): Ordered {
  return {
    color: paint(value.color),
    width: value.width,
    cap: value.cap,
    join: value.join,
    miterLimit: value.miterLimit,
    dash: nullable(value.dash, dash),
    ...(value.align === undefined ? {} : { align: value.align }),
    ...strokeSides(value.sides),
  };
}

function json(value: JsonValue): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(json);
  const record = value as { readonly [key: string]: JsonValue };
  return Object.fromEntries(
    Object.keys(record)
      .sort(compareCodeUnits)
      .map((key) => [key, json(record[key]!)]),
  );
}

/** Fields after `type` of path and custom nodes. */
function pathFields(value: Extract<NodeV6, { type: 'path' | 'custom' }>): Ordered {
  if (value.type === 'path') {
    return {
      path: {
        verbs: [...value.path.verbs],
        points: [...value.path.points],
        fillRule: value.path.fillRule,
      },
      fill: nullable(value.fill, paint),
      stroke: nullable(value.stroke, stroke),
    };
  }
  return {
    customType: value.customType,
    data: json(value.data),
    fill: nullable(value.fill, paint),
    stroke: nullable(value.stroke, stroke),
  };
}

function frame(value: { x: number; y: number; width: number; height: number }): Ordered {
  return { x: value.x, y: value.y, width: value.width, height: value.height };
}

function runs(value: readonly TextRun[]): Ordered[] {
  return value.map((run) => ({
    text: run.text,
    family: run.family,
    size: run.size,
    color: paint(run.color),
    ...textTraitsOf(run),
    ...ownRunFields(run),
  }));
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * E41-S2 and V36-S1 key order: `kind`, then a blur's `visible, radius` or a shadow's
 * `visible, color, offsetX, offsetY, radius` and, when not 0, `spread` (V109-S1).
 */
function effect(value: Effect): Ordered {
  if (value.kind === 'layerBlur' || value.kind === 'backgroundBlur') {
    return { kind: value.kind, visible: value.visible, radius: value.radius };
  }
  return {
    kind: value.kind,
    visible: value.visible,
    color: color(value.color),
    offsetX: value.offsetX,
    offsetY: value.offsetY,
    radius: value.radius,
    // V109-S1: after `radius`, only when not 0.
    ...(value.spread !== undefined && value.spread !== 0 && { spread: value.spread }),
  };
}

/** V35-S2 key order: `paint, visible, opacity, blendMode`. */
function fill(value: Fill): Ordered {
  return {
    paint: fillPaint(value.paint),
    visible: value.visible,
    opacity: value.opacity,
    blendMode: value.blendMode,
  };
}

/** V170-S1: `cornerSmoothing` when above 0. */
function smoothing(node: NodeV8): Ordered {
  const cornerSmoothing = cornerSmoothingOf(node);
  return cornerSmoothing === 0 ? {} : { cornerSmoothing };
}

/**
 * A v8 node: the v6 fields with `fills` in `fill`'s place (V35-S2), then `layoutGrids` (V38-S2),
 * `blendMode` (V35-S2), `effects` (E41-S1), `autoLayout`, `layoutSizing`, `layoutPosition` and
 * `layoutLimits` when present (V34-S4, V78-S2, V78-S3), `clipContent` only when false (V84-S1),
 * a frame's or symbol's `cornerRadii` when present (V87-S1), `cornerSmoothing` when present, after
 * the radii of a rectangle too (V170-S1),
 * `locked` only when true (V31-S1), `aspectLock` only when true (V166-S2), a
 * text's or instance's flips (V67-S3), `exportSettings` when not empty (V165-S2), `variableMode` when present (V138-B-S1), then `bindings` when
 * present (V39-S7), the V-37 keys, and `propertyRefs` and `properties` when not empty (V-122), then `exposed` (V171-S1).
 */
function nodeV8(value: NodeV8): Ordered {
  const fills = 'fills' in value ? value.fills : null;
  const v6 = nodeV6({ ...value, fill: null } as unknown as NodeV6);
  const ordered: Ordered = {};
  for (const [key, field] of Object.entries(v6)) {
    if (key === 'fill') ordered.fills = (fills ?? []).map(fill);
    else ordered[key] = field;
    if (key === 'cornerRadii') Object.assign(ordered, smoothing(value));
    // V131-S1: `shape` after `path`.
    if (key === 'path' && value.type === 'path' && value.shape !== undefined) {
      ordered.shape = shapeRecipe(value.shape);
    }
    // V86-S1: `moreStrokes` after `stroke`; an empty list is not written.
    if (key === 'stroke' && 'moreStrokes' in value && (value.moreStrokes?.length ?? 0) > 0) {
      ordered.moreStrokes = value.moreStrokes.map(stroke);
    }
    // V168-S2: a path's line ends after its strokes; `none` is not written.
    if (key === 'stroke' && value.type === 'path') {
      for (const field of ['startArrow', 'endArrow'] as const) {
        const kind = value[field];
        if (kind !== undefined && kind !== 'none') ordered[field] = kind;
      }
    }
  }
  // V38-S2: `layoutGrids` after `stroke`, before `effects`; an empty list is not written.
  const grids =
    (value.type === 'frame' || value.type === 'symbol') && (value.layoutGrids?.length ?? 0) > 0
      ? { layoutGrids: value.layoutGrids!.map(layoutGrid) }
      : {};
  const node: Ordered = {
    ...ordered,
    ...grids,
    blendMode: value.blendMode,
    effects: value.effects.map(effect),
  };
  // V-34 (contract, V34-S4): the optional layout keys after `effects`, only when present.
  const layout = value as NodeV8 & LayoutFields;
  if (layout.autoLayout !== undefined) {
    const a = layout.autoLayout;
    node.autoLayout = {
      direction: a.direction,
      gap: a.gap,
      padding: [...a.padding],
      primaryAlign: a.primaryAlign,
      counterAlign: a.counterAlign,
      ...(a.wrap === true ? { wrap: true } : {}),
      ...(a.counterGap === undefined ? {} : { counterGap: a.counterGap }),
      ...(a.strokesInLayout === true ? { strokesInLayout: true } : {}),
      ...(a.firstOnTop === true ? { firstOnTop: true } : {}),
    };
  }
  if (layout.layoutSizing !== undefined) {
    node.layoutSizing = {
      horizontal: layout.layoutSizing.horizontal,
      vertical: layout.layoutSizing.vertical,
    };
  }
  if (layout.layoutPosition !== undefined) node.layoutPosition = layout.layoutPosition;
  if (layout.layoutLimits !== undefined) {
    const limits: Ordered = {};
    for (const key of LIMIT_KEYS) {
      if (layout.layoutLimits[key] !== undefined) limits[key] = layout.layoutLimits[key];
    }
    node.layoutLimits = limits;
  }
  if (value.type === 'frame' || value.type === 'symbol') {
    if (value.clipContent === false) node.clipContent = false;
    if (value.cornerRadii !== undefined) node.cornerRadii = [...value.cornerRadii];
    Object.assign(node, smoothing(value));
  }
  if (value.locked === true) node.locked = true;
  if (value.aspectLock === true) node.aspectLock = true;
  if (value.type === 'text' || value.type === 'instance') Object.assign(node, flips(value));
  // V165-S2: `exportSettings` after the flips, a row's keys in S1's order.
  if ((value.exportSettings?.length ?? 0) > 0) {
    node.exportSettings = value.exportSettings!.map(exportSetting);
  }
  // V138-B-S1: `variableMode` immediately before `bindings`.
  if (isModeHolder(value) && value.variableMode !== undefined) {
    node.variableMode = value.variableMode;
  }
  // V39-S7: `bindings` last, keys in BINDING_KEYS order, each `{ style }` or `{ variable }`.
  if (value.bindings !== undefined) {
    const bindings: Ordered = {};
    for (const key of BINDING_KEYS) {
      const ref = value.bindings[key];
      if (ref === undefined) continue;
      bindings[key] = 'style' in ref ? { style: ref.style } : { variable: ref.variable };
    }
    node.bindings = bindings;
  }
  // V-37: a symbol's `variant` or an instance's `overrides`; then V-122's keys, last of all.
  return { ...node, ...optionalFields(value), ...propertyFields(value) };
}

function exportSetting({ format, scale, suffix }: ExportSetting): Ordered {
  return {
    format,
    ...(scale === undefined ? {} : { scale }),
    ...(suffix === undefined ? {} : { suffix }),
  };
}

/** V39-S7: `modes` (`id`, `name`), `mode`, `items` (`id`, `name`, `type`, `values`). */
function variableSet(value: VariableSet): Ordered {
  return {
    modes: value.modes.map((mode) => ({ id: mode.id, name: mode.name })),
    mode: value.mode,
    items: value.items.map((item) => ({
      id: item.id,
      name: item.name,
      type: item.type,
      values: Object.fromEntries(
        Object.keys(item.values)
          .sort(compareCodeUnits)
          .map((key) => {
            const entry = item.values[key]!;
            const written =
              typeof entry !== 'object'
                ? entry
                : isVariableAlias(entry)
                  ? { alias: entry.alias }
                  : color(entry);
            return [key, written] as const;
          }),
      ),
    })),
  };
}

function layoutGrid(value: LayoutGrid): Ordered {
  const color = { r: value.color.r, g: value.color.g, b: value.color.b, a: value.color.a };
  if (value.type === 'grid') {
    return { type: value.type, size: value.size, color, visible: value.visible };
  }
  return {
    type: value.type,
    count: value.count,
    align: value.align,
    size: value.size,
    gutter: value.gutter,
    offset: value.offset,
    color,
    visible: value.visible,
  };
}

/** A symbol's `variant` and an instance's non-empty `overrides` (V-37), in code unit order. */
function optionalFields(value: NodeV8): Ordered {
  if (value.type === 'symbol' && value.variant !== undefined) {
    const variant = value.variant;
    return {
      variant: Object.fromEntries(
        Object.keys(variant)
          .sort(compareCodeUnits)
          .map((name) => [name, variant[name]]),
      ),
    };
  }
  if (value.type === 'instance' && value.overrides !== undefined) {
    const overrides = value.overrides;
    const keys = Object.keys(overrides);
    if (keys.length === 0) return {};
    return {
      overrides: Object.fromEntries(
        keys.sort(compareCodeUnits).map((key) => [key, override(overrides[key]!)]),
      ),
    };
  }
  return {};
}

/**
 * V122-P1 to P3: `propertyRefs`, then `properties`, each only when not empty (section 8), then an
 * instance's `exposed` (V171-S1).
 */
function propertyFields(value: NodeV8): Ordered {
  const out: Ordered = {};
  if ('propertyRefs' in value && value.propertyRefs !== undefined) {
    const { text, visible, symbol } = value.propertyRefs;
    const refs = {
      ...(text !== undefined && { text }),
      ...(visible !== undefined && { visible }),
      ...(symbol !== undefined && { symbol }),
    };
    if (Object.keys(refs).length > 0) out.propertyRefs = refs;
  }
  if (value.type === 'instance') {
    const exposed = value.exposed === true ? { exposed: true } : {};
    return { ...out, ...propertyValues(value.properties), ...exposed };
  }
  if ('properties' in value && value.properties !== undefined && value.properties.length > 0) {
    // V171-S2: `preferred` after `type`; an empty list is not written.
    out.properties = value.properties.map(({ id, name, type, preferred = [] }) => ({
      ...{ id, name, type },
      ...(preferred.length === 0 ? {} : { preferred: [...preferred] }),
    }));
  }
  return out;
}

/** V122-P3: `properties` with its keys in code unit order, or nothing when empty. */
function propertyValues(values: PropertyValues | undefined): Ordered {
  if (values === undefined || Object.keys(values).length === 0) return {};
  return {
    properties: Object.fromEntries(
      Object.keys(values)
        .sort(compareCodeUnits)
        .map((key) => {
          const value = values[key]!;
          return [key, typeof value === 'object' ? { symbol: value.symbol } : value];
        }),
    ),
  };
}

/**
 * V37-S3 and V86-S3 field order: `fills, stroke, moreStrokes, opacity, visible, effects`, then
 * K2's `symbol` and `properties`, then V172-S1's `typography`.
 */
function override(value: NodeOverride): Ordered {
  return {
    ...(value.fills !== undefined && { fills: value.fills.map(fill) }),
    ...(value.stroke !== undefined && { stroke: nullable(value.stroke, stroke) }),
    ...(value.moreStrokes !== undefined && { moreStrokes: value.moreStrokes.map(stroke) }),
    ...(value.opacity !== undefined && { opacity: value.opacity }),
    ...(value.visible !== undefined && { visible: value.visible }),
    ...(value.effects !== undefined && { effects: value.effects.map(effect) }),
    ...(value.symbol !== undefined && { symbol: value.symbol }),
    ...propertyValues(value.properties),
    ...(value.typography !== undefined && { typography: overrideTypography(value.typography) }),
  };
}

/** V172-S1's key order: `style`, then the keys of a typography. */
function overrideTypography(value: OverrideTypography): Ordered {
  return Object.fromEntries(
    (['style', ...TYPOGRAPHY_KEYS] as const)
      .filter((key) => value[key] !== undefined)
      .map((key) => [key, value[key]!]),
  );
}

function nodeV6(value: NodeV6 | SymbolSetNodeV6 | BooleanNodeV6 | SectionNodeV6): Ordered {
  const base = {
    id: value.id,
    name: value.name,
    parent: value.parent,
    frame: frame(value.frame),
    rotation: value.rotation,
    constraints: {
      horizontal: value.constraints.horizontal,
      vertical: value.constraints.vertical,
    },
    opacity: value.opacity,
    visible: value.visible,
    type: value.type,
  };
  switch (value.type) {
    case 'rectangle':
      return {
        ...base,
        cornerRadii: [...value.cornerRadii],
        fill: nullable(value.fill, paint),
        stroke: nullable(value.stroke, stroke),
      };
    case 'ellipse':
      return {
        ...base,
        fill: nullable(value.fill, paint),
        stroke: nullable(value.stroke, stroke),
      };
    case 'line':
      return {
        ...base,
        points: [...value.points],
        stroke: nullable(value.stroke, stroke),
        startArrow: value.startArrow,
        endArrow: value.endArrow,
      };
    case 'path':
    case 'custom':
      return { ...base, ...pathFields(value) };
    case 'group':
    case 'maskGroup':
      return { ...base, children: [...value.children] };
    case 'boolean':
      return {
        ...base,
        op: value.op,
        children: [...value.children],
        fill: nullable(value.fill, paint),
        stroke: nullable(value.stroke, stroke),
      };
    case 'frame':
    case 'symbol':
    case 'symbolSet':
    case 'section':
      return {
        ...base,
        children: [...value.children],
        fill: nullable(value.fill, paint),
        stroke: nullable(value.stroke, stroke),
      };
    case 'instance':
      return {
        ...base,
        symbol: value.symbol,
        // Code unit order, with the node map's caveat above: array-index-like keys come first.
        textOverrides: Object.fromEntries(
          Object.keys(value.textOverrides)
            .sort(compareCodeUnits)
            .map((key) => [key, { runs: runs(value.textOverrides[key]!.runs) }]),
        ),
      };
    case 'text':
      return {
        ...base,
        runs: runs(value.runs),
        sizing: value.sizing,
        align: value.align,
        letterSpacing: value.letterSpacing,
        lineHeight: value.lineHeight,
        ...(value.lineHeightPx !== undefined && { lineHeightPx: value.lineHeightPx }),
        ...(value.verticalAlign !== undefined && { verticalAlign: value.verticalAlign }),
        ...(value.paragraphs !== undefined && {
          paragraphs: value.paragraphs.map(({ list, level }) =>
            list === undefined ? {} : level === undefined ? { list } : { list, level },
          ),
        }),
        ...(value.paragraphSpacing !== undefined && { paragraphSpacing: value.paragraphSpacing }),
        ...(value.truncate === true && { truncate: true }),
        ...(value.maxLines !== undefined && { maxLines: value.maxLines }),
      };
  }
}

/**
 * The document as a plain object in canonical key order, for `serializeDocument` and the
 * persistence envelope (MVP M5 contract, M5-E3). Not exported from the package.
 */
export function orderedDocument(
  document: DocumentV8,
  rules: readonly RevisionRule[] = REVISION_RULES,
  // V179-S2: the split text passes the revision of the document with its images.
  revision = requiredRevision(document, rules),
): Ordered {
  const images = document.images;
  return {
    schemaVersion: document.schemaVersion,
    // V121-F2: written only when a reader of revision 1 would not do.
    ...(revision > 1 ? { formatRevision: revision } : {}),
    id: document.id,
    ...(document.colorStyles === undefined
      ? {}
      : {
          colorStyles: document.colorStyles.map((style) => ({
            id: style.id,
            name: style.name,
            paint: paint(style.paint),
          })),
        }),
    ...(document.textStyles === undefined
      ? {}
      : {
          textStyles: document.textStyles.map((style) => ({
            id: style.id,
            name: style.name,
            family: style.family,
            size: style.size,
            ...(style.weight === undefined ? {} : { weight: style.weight }),
            ...(style.italic === undefined ? {} : { italic: style.italic }),
            letterSpacing: style.letterSpacing,
            lineHeight: style.lineHeight,
            ...(style.lineHeightPx === undefined ? {} : { lineHeightPx: style.lineHeightPx }),
          })),
        }),
    ...(document.effectStyles === undefined
      ? {}
      : {
          effectStyles: document.effectStyles.map((style) => ({
            id: style.id,
            name: style.name,
            effects: style.effects.map(effect),
          })),
        }),
    ...(document.gridStyles === undefined
      ? {}
      : {
          gridStyles: document.gridStyles.map((style) => ({
            id: style.id,
            name: style.name,
            grids: style.grids.map(layoutGrid),
          })),
        }),
    ...(document.variables === undefined ? {} : { variables: variableSet(document.variables) }),
    pages: document.pages.map((page) => ({
      id: page.id,
      name: page.name,
      children: [...page.children],
      // V38-S1: an empty list is not written.
      ...((page.guides?.length ?? 0) > 0
        ? { guides: page.guides!.map((guide) => ({ axis: guide.axis, value: guide.value })) }
        : {}),
      // V41-S3: after the guides; an absent field is not written.
      ...(page.background === undefined ? {} : { background: color(page.background) }),
      ...(page.grid === undefined
        ? {}
        : { grid: { size: page.grid.size, color: color(page.grid.color) } }),
    })),
    nodes: Object.fromEntries(
      Object.keys(document.nodes)
        .sort(compareCodeUnits)
        .map((key) => [key, nodeV8(document.nodes[key]!)]),
    ),
    // V32-M1: the image table after the nodes, keys in code unit order; omitted when empty, so a
    // document without images serializes as before V-32.
    ...(images === undefined || Object.keys(images).length === 0
      ? {}
      : {
          images: Object.fromEntries(
            Object.keys(images)
              .sort(compareCodeUnits)
              .map((key) => {
                const asset = images[key]!;
                return [
                  key,
                  {
                    mimeType: asset.mimeType,
                    width: asset.width,
                    height: asset.height,
                    data: asset.data,
                  },
                ];
              }),
          ),
        }),
  };
}

/**
 * Emits canonical schema v8 JSON (M1 contract, section 2.1; M7 contract, section 2.1; M6a
 * contract, sections 2 and 9; M4 contract, section 2; E41 contract, section 3): two-space indentation, fixed key order and
 * a final newline. A paint is written as a colour (`r, g, b, a`) or a gradient (`kind`,
 * `transform`, `stops`, each `offset`, `color`, then `spread`), a stroke as `color`, `width`,
 * `cap`, `join`, `miterLimit`, `dash` (`null` or `pattern`, `phase`), then `align` when not centred (V71-S1) and
 * `sides` where a side has a width of its own (V167-S2); `moreStrokes`
 * follows `stroke` when present (V86-S1). A
 * symbol's keys are in a frame's order, an instance's in the base order followed by `symbol` and
 * `textOverrides` (its keys in code unit order, each value `{ runs }`), a text
 * node's in the base order followed by `runs` (each `text`, `family`, `size`, `color`, then
 * `weight` unless 400, `italic`, `underline` and `strikethrough` where on, `case` unless as
 * typed, and `link` and `letterSpacing` where held), `sizing`, `align`, `letterSpacing`,
 * `lineHeight`, then `lineHeightPx`, `verticalAlign`, `paragraphs`, `paragraphSpacing`, `truncate` and `maxLines` where held. Every
 * node ends with `effects`, each effect in the E41-S2 key order, then its V-39 `bindings` if any. A v8 node holds `fills` (each `paint`,
 * `visible`, `opacity`, `blendMode`) where v7 held `fill`, and `blendMode` before `effects`
 * (V35-S2). The V-39, V-81, V-88 and V-138 `colorStyles`, `textStyles`, `effectStyles`,
 * `gridStyles` and `variables` follow the document `id` when present (V39-S7). `formatRevision` follows `schemaVersion` when
 * the document uses an addition of a later format revision (V121-F2).
 */
export function serializeDocument(document: DocumentV8): string {
  return `${JSON.stringify(orderedDocument(document), null, 2)}\n`;
}

/** `serializeDocument` with a given revision list (V121-F4's tests); not exported from the package. */
export function serializeDocumentWith(
  document: DocumentV8,
  rules: readonly RevisionRule[],
): string {
  return `${JSON.stringify(orderedDocument(document, rules), null, 2)}\n`;
}
