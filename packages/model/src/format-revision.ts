import { OLDER_ARROWS } from './arrows.js';
import { isLayoutKey, isModeHolder, isVariableAlias } from './bindings.js';
import { storedAdjust } from './image-adjust.js';
import { isOverridePath } from './override-path.js';
import type { BindingKey, DocumentV8, Fill, FillPaint, NodeOverride, TextRun } from './types.js';

// V-121 contract (docs/plans/viz-v121-newer-documents-contract.md), F1 to F4: the format revision
// counts the additions to schema v8, so that a build which meets a document from a later build
// can say so and keep it, where it used to call the document damaged.

/**
 * The highest format revision this build reads (V121-F1). Revision 1 is everything the readers
 * accepted when V-121 merged. A change after which a document can be written that the main
 * before it would refuse (a new key, a new value, a wider range, a new node type) raises this by
 * one and adds its entry to `REVISION_RULES`, in the same change (V121-F4).
 */
export const FORMAT_REVISION = 30;

/** One addition to the format: its revision, its plan item, and whether a document uses it. */
export type RevisionRule = Readonly<{
  revision: number;
  item: string;
  /**
   * Whether the serializer writes the addition for this document, so a default that is left out
   * does not count. It runs at every save, and also on the clipboard's holder, which has no
   * pages of its own (an empty list).
   */
  uses(document: DocumentV8): boolean;
}>;

/**
 * V122-S1: whether an instance sits inside a symbol. By `parent` fields, since the clipboard's
 * holder has no pages. An instance's walk ends at the first node an earlier walk passed.
 */
function holdsNestedInstance({ nodes }: DocumentV8): boolean {
  const outside = new Set<string>();
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id) || nodes[id]!.type !== 'instance') continue;
    for (let up = nodes[id]!.parent; Object.hasOwn(nodes, up) && !outside.has(up);) {
      if (nodes[up]!.type === 'symbol') return true;
      outside.add(up);
      up = nodes[up]!.parent;
    }
  }
  return false;
}

/** V122-K1, K2: whether an instance holds a path key or an override of a nested component. */
function holdsNestedOverride({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type !== 'instance') continue;
    if (Object.keys(node.textOverrides).some(isOverridePath)) return true;
    const { overrides } = node;
    if (overrides === undefined) continue;
    for (const key of Object.keys(overrides)) {
      if (isOverridePath(key) || overrides[key]!.symbol !== undefined) return true;
    }
  }
  return false;
}

/** Whether a record of references has one the serializer writes. */
const holds = (refs: object | undefined): boolean =>
  Object.values(refs ?? {}).some((id) => id !== undefined);

/** V122-P1 to P3: whether a node defines, refers to or sets a component property. */
function holdsProperties({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if ('propertyRefs' in node && holds(node.propertyRefs)) return true;
    if ('properties' in node && Object.keys(node.properties ?? {}).length > 0) return true;
    if (node.type !== 'instance' || node.overrides === undefined) continue;
    for (const { properties } of Object.values(node.overrides)) {
      if (properties !== undefined && Object.keys(properties).length > 0) return true;
    }
  }
  return false;
}

/** V125-S1: whether a component has auto layout. `hug` on it needs one, so it is not asked for. */
function holdsLayoutComponent({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type === 'symbol' && node.autoLayout !== undefined) return true;
  }
  return false;
}

/** V125-S2: whether an instance hugs on an axis, also where it is inert. */
function holdsInstanceHug({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type !== 'instance' || node.layoutSizing === undefined) continue;
    const { horizontal, vertical } = node.layoutSizing;
    if (horizontal === 'hug' || vertical === 'hug') return true;
  }
  return false;
}

/** V129-S4: whether a node is a boolean. */
function holdsBoolean({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (Object.hasOwn(nodes, id) && nodes[id]!.type === 'boolean') return true;
  }
  return false;
}

/** V131-S4: whether a path keeps the shape it was made from. */
function holdsShape({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type === 'path' && node.shape !== undefined) return true;
  }
  return false;
}

/** V133-S3: whether a paint is a gradient of a kind V-133 added. */
const isNewKind = (paint: FillPaint): boolean =>
  'kind' in paint && (paint.kind === 'angular' || paint.kind === 'diamond');

const inRuns = (runs: readonly TextRun[]): boolean => runs.some(({ color }) => isNewKind(color));

/** The paint fields a node and an instance's override share. */
const inPaints = ({
  fills,
  stroke,
  moreStrokes,
}: Pick<NodeOverride, 'fills' | 'stroke' | 'moreStrokes'>): boolean =>
  fills?.some(({ paint }) => isNewKind(paint)) === true ||
  (stroke !== undefined && stroke !== null && isNewKind(stroke.color)) ||
  moreStrokes?.some(({ color }) => isNewKind(color)) === true;

/** V133-S3: whether a paint of the document is an angular or diamond gradient. */
function holdsGradientKind({ nodes, colorStyles }: DocumentV8): boolean {
  if (colorStyles?.some(({ paint }) => isNewKind(paint)) === true) return true;
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type === 'text') {
      if (inRuns(node.runs)) return true;
    } else if (node.type === 'instance') {
      if (Object.values(node.textOverrides).some(({ runs }) => inRuns(runs))) return true;
      if (Object.values(node.overrides ?? {}).some(inPaints)) return true;
    } else if (('fills' in node || 'stroke' in node) && inPaints(node)) return true;
  }
  return false;
}

/** V134-S3: whether an image paint of the document is adjusted, in a node or in an override. */
function holdsAdjust({ nodes }: DocumentV8): boolean {
  const adjusted = (fills: readonly Fill[] | undefined): boolean =>
    fills?.some(({ paint }) => storedAdjust(paint) !== undefined) === true;
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type === 'instance') {
      if (Object.values(node.overrides ?? {}).some(({ fills }) => adjusted(fills))) return true;
    } else if ('fills' in node && adjusted(node.fills)) return true;
  }
  return false;
}

/** V138-A-S3: whether a variable's value refers to another variable. */
function holdsAlias({ variables }: DocumentV8): boolean {
  return (
    variables?.items.some(({ values }) => Object.values(values).some(isVariableAlias)) === true
  );
}

/** V138-B-S1: whether a node has a variable mode of its own. */
function holdsVariableMode({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (isModeHolder(node) && node.variableMode !== undefined) return true;
  }
  return false;
}

/** V138-C-S3: whether the table of grid styles is written; a binding to one needs it. */
const holdsGridStyles = ({ gridStyles }: DocumentV8): boolean => gridStyles !== undefined;

/**
 * V147-S6: whether a node binds a gap, a padding, a size or a font size. The keys the serializer
 * writes are those with a reference.
 */
function holdsNumberKey({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const { bindings } = nodes[id]!;
    for (const key in bindings) {
      if (key === 'characters' || key === 'visible') continue;
      if (isLayoutKey(key as BindingKey) && bindings[key as BindingKey] !== undefined) return true;
    }
  }
  return false;
}

/** V147-S6: whether a variable is a string or a boolean; a binding of its keys needs one. */
const holdsWordsOrFlag = ({ variables }: DocumentV8): boolean =>
  variables?.items.some(({ type }) => type === 'string' || type === 'boolean') === true;

/** V161-J6: whether a text is justified. */
function holdsJustify({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type === 'text' && node.align === 'justify') return true;
  }
  return false;
}

/** V161-K8, R8: whether a run of a text, or of an instance's text override, holds `key`. */
function holdsRunKey({ nodes }: DocumentV8, key: 'link' | 'letterSpacing'): boolean {
  const holds = (runs: readonly TextRun[]) => runs.some((run) => run[key] !== undefined);
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type === 'text' && holds(node.runs)) return true;
    if (node.type !== 'instance') continue;
    if (Object.values(node.textOverrides).some(({ runs }) => holds(runs))) return true;
  }
  return false;
}

/** V161-H7: whether a text or a text style holds a line height in page units. */
function holdsLineHeightPx({ nodes, textStyles }: DocumentV8): boolean {
  if (textStyles?.some(({ lineHeightPx }) => lineHeightPx !== undefined) === true) return true;
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type === 'text' && node.lineHeightPx !== undefined) return true;
  }
  return false;
}

/** V165-S3: whether a node has export settings; an empty list is not written. */
function holdsExportSettings({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (Object.hasOwn(nodes, id) && (nodes[id]!.exportSettings?.length ?? 0) > 0) return true;
  }
  return false;
}

/** V166-S3: whether a node is locked in ratio. */
function holdsAspectLock({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (Object.hasOwn(nodes, id) && nodes[id]!.aspectLock === true) return true;
  }
  return false;
}

/** V167-S4: whether a stroke, of a node or of an override, holds a side's own width. */
function holdsStrokeSides({ nodes }: DocumentV8): boolean {
  const sided = ({ stroke, moreStrokes }: Pick<NodeOverride, 'stroke' | 'moreStrokes'>): boolean =>
    [stroke, ...(moreStrokes ?? [])].some((one) =>
      Object.values(one?.sides ?? {}).some((width) => width !== undefined),
    );
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type === 'instance') {
      if (Object.values(node.overrides ?? {}).some(sided)) return true;
    } else if ('stroke' in node && sided(node)) return true;
  }
  return false;
}

/** V168-S4: whether a path has a line end, or a line one of a kind V-168 added. */
function holdsArrowheads({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type !== 'path' && node.type !== 'line') continue;
    const { type, startArrow = 'none', endArrow = 'none' } = node;
    if (type === 'path' && (startArrow !== 'none' || endArrow !== 'none')) return true;
    if (!OLDER_ARROWS.includes(startArrow) || !OLDER_ARROWS.includes(endArrow)) return true;
  }
  return false;
}

/** V169-S4: whether an auto layout aligns by baseline, makes room for strokes or stacks in reverse. */
function holdsLayoutOptions({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type !== 'frame' && node.type !== 'symbol') continue;
    const layout = node.autoLayout;
    if (layout === undefined) continue;
    if (layout.counterAlign === 'baseline') return true;
    if (layout.strokesInLayout === true || layout.firstOnTop === true) return true;
  }
  return false;
}

/** V170-S2: whether a rectangle, frame or component smooths its corners. */
function holdsCornerSmoothing({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    if ((nodes[id] as { cornerSmoothing?: number }).cornerSmoothing !== undefined) return true;
  }
  return false;
}

/**
 * V170-P2: whether a polygon or a star rounds its corners. A star's data is its extension's, but
 * only the revision can tell a build before this one that the third key is newer, not damaged.
 */
function holdsShapeRadius({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type === 'path') {
      if (node.shape?.kind === 'polygon' && node.shape.radius !== undefined) return true;
    } else if (node.type === 'custom' && node.customType === 'ext.star') {
      const { data } = node;
      if (typeof data === 'object' && data !== null && Object.hasOwn(data, 'cornerRadius')) {
        return true;
      }
    }
  }
  return false;
}

/** V171-S3: whether a nested instance is exposed or a swap property has preferred components. */
function holdsExposedOrPreferred({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type === 'instance') {
      if (node.exposed === true) return true;
    } else if (node.type === 'symbol' || node.type === 'symbolSet') {
      if (node.properties?.some(({ preferred = [] }) => preferred.length > 0) === true) return true;
    }
  }
  return false;
}

/** V172-S1: whether an instance gives a text a typography. */
function holdsTypography({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    if (node.type !== 'instance' || node.overrides === undefined) continue;
    if (Object.values(node.overrides).some((own) => own.typography !== undefined)) return true;
  }
  return false;
}

/** V174-S4: whether a node is a section. */
function holdsSection({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (Object.hasOwn(nodes, id) && nodes[id]!.type === 'section') return true;
  }
  return false;
}

/** V175-S3: whether a line or a group lies in a boolean, at any depth. */
function holdsLineOrGroupSource({ nodes }: DocumentV8): boolean {
  for (const id in nodes) {
    if (!Object.hasOwn(nodes, id)) continue;
    const node = nodes[id]!;
    // A line or group further down is in a group that is a child of the boolean.
    if (
      node.type === 'boolean' &&
      node.children.some((child) => ['line', 'group'].includes(nodes[child]!.type))
    ) {
      return true;
    }
  }
  return false;
}

/** V121-F4: one entry per revision above 1, in order. */
export const REVISION_RULES: readonly RevisionRule[] = [
  { revision: 2, item: 'V-122 nested instance', uses: holdsNestedInstance },
  { revision: 3, item: 'V-122 nested override', uses: holdsNestedOverride },
  { revision: 4, item: 'V-122 component properties', uses: holdsProperties },
  { revision: 5, item: 'V-125 component auto layout', uses: holdsLayoutComponent },
  { revision: 6, item: 'V-125 instance hug', uses: holdsInstanceHug },
  { revision: 7, item: 'V-129 boolean node', uses: holdsBoolean },
  { revision: 8, item: 'V-131 shape recipe', uses: holdsShape },
  { revision: 9, item: 'V-133 gradient kinds', uses: holdsGradientKind },
  { revision: 10, item: 'V-134 image adjustments', uses: holdsAdjust },
  { revision: 11, item: 'V-138 variable aliases', uses: holdsAlias },
  { revision: 12, item: 'V-138 variable modes on frames', uses: holdsVariableMode },
  { revision: 13, item: 'V-138 grid styles', uses: holdsGridStyles },
  {
    revision: 14,
    item: 'V-147 variables for spacing, sizes and font size',
    uses: holdsNumberKey,
  },
  { revision: 15, item: 'V-147 string and boolean variables', uses: holdsWordsOrFlag },
  { revision: 16, item: 'V-161 justified text', uses: holdsJustify },
  { revision: 17, item: 'V-161 text links', uses: (document) => holdsRunKey(document, 'link') },
  {
    revision: 18,
    item: 'V-161 letter spacing of a run',
    uses: (document) => holdsRunKey(document, 'letterSpacing'),
  },
  { revision: 19, item: 'V-161 line height in px', uses: holdsLineHeightPx },
  { revision: 20, item: 'V-165 export settings', uses: holdsExportSettings },
  { revision: 21, item: 'V-166 aspect lock', uses: holdsAspectLock },
  { revision: 22, item: 'V-167 stroke sides', uses: holdsStrokeSides },
  { revision: 23, item: 'V-168 arrowheads', uses: holdsArrowheads },
  { revision: 24, item: 'V-169 baseline, stroke room, first on top', uses: holdsLayoutOptions },
  { revision: 25, item: 'V-170 corner smoothing', uses: holdsCornerSmoothing },
  { revision: 26, item: 'V-170 polygon and star corner radius', uses: holdsShapeRadius },
  {
    revision: 27,
    item: 'V-171 exposed instances and preferred values',
    uses: holdsExposedOrPreferred,
  },
  { revision: 28, item: 'V-172 text style of an instance text', uses: holdsTypography },
  { revision: 29, item: 'V-174 sections', uses: holdsSection },
  { revision: 30, item: 'V-175 lines and groups in booleans', uses: holdsLineOrGroupSource },
];

/** V121-F2: the lowest revision a reader needs for `document`; 1 when it uses no addition. */
export function requiredRevision(
  document: DocumentV8,
  rules: readonly RevisionRule[] = REVISION_RULES,
): number {
  let revision = 1;
  for (const rule of rules) {
    if (rule.revision > revision && rule.uses(document)) revision = rule.revision;
  }
  return revision;
}
