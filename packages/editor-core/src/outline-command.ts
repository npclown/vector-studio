import type {
  Bindings,
  DocumentV8,
  Fill,
  InstanceNodeV8,
  NodeOverride,
  NodeV8,
  Paint,
  PathNodeV8,
  Stroke,
} from '@vector-studio/model';
import { contoursPath, outlineContours, remapPaint } from './boolean-command.js';
import { Draft, fail, type Failure } from './draft.js';
import {
  drawIds,
  nodeOf,
  placeholderIds,
  remapFailure,
  success,
  uniqueIds,
  type CustomRules,
  type EditContext,
  type EditResult,
  misplacedSection,
} from './edit-support.js';
import { withRefs } from './component-properties.js';
import { fillDraws, paintFill } from './fills.js';
import type { Matrix } from './geometry.js';
import { localOf, localPoint, renormalize } from './paths.js';
import { boxOutline } from './box-outline.js';
import { clampedRadii, ellipseOutline, lineContent } from './projector.js';
import { endKinds, pathSource, showsHeads } from './path-ends.js';
import {
  fillOutline,
  headedOutline,
  OUTLINE_MAX_SEGMENTS,
  strokeOutline,
  type Contour,
  type OutlineResult,
} from './stroke-outline.js';
import { effectiveStrokeAlign } from './stroke-align.js';
import { strokeBand } from './stroke-band.js';
import {
  drawnStrokes,
  hasWidth,
  layerStrokes,
  nodeStrokes,
  overriddenStrokes,
  withStrokes,
} from './strokes.js';
import { childrenOf, documentTree, nodePath, subtree, treeDepthViolation } from './tree.js';
import type { DocumentCommand } from './types.js';

// V-75 contract (docs/plans/viz-v75-outline-simplify-contract.md), section 2: `outlineStrokes`
// replaces the stroke of a shape by a filled path that covers the same region, and several strokes
// by one path each (V-86 contract, V86-E5).

type Finish = (draft: Draft) => DocumentV8 | Failure;
type Stroked = Extract<NodeV8, { type: 'rectangle' | 'ellipse' | 'line' | 'path' | 'custom' }>;

const START = { horizontal: 'start', vertical: 'start' } as const;

/** Whether `node` is of a type O1 takes and has a stroke that can draw. */
function isStroked(node: NodeV8 | undefined): node is Stroked {
  switch (node?.type) {
    case 'rectangle':
    case 'ellipse':
    case 'line':
    case 'path':
    case 'custom':
      return layerStrokes(node).some(hasWidth);
    default:
      return false;
  }
}

/** The nodes of `ids` and below them, each once, page by page in paint order. */
export function listedSubtrees(document: DocumentV8, ids: readonly string[]): readonly string[] {
  const tree = documentTree(document);
  const listed = new Set(ids);
  const inside = new Set(ids.flatMap((id) => subtree(tree, id)));
  if (inside.size === listed.size && listed.size === 1) return ids;
  return document.pages.flatMap((page) =>
    page.children.flatMap((child) => subtree(tree, child)).filter((id) => inside.has(id)),
  );
}

/**
 * V75-O1: the layers whose stroke `outlineStrokes { ids }` takes, in paint order. A source of a
 * boolean draws no stroke of its own (V129-E6).
 */
export function outlineTargets(document: DocumentV8, ids: readonly string[]): readonly string[] {
  return listedSubtrees(document, ids).filter((id) => {
    const node = nodeOf(document, id);
    if (!isStroked(node)) return false;
    const parent = nodeOf(document, node.parent);
    if (parent?.type === 'boolean') return false;
    return parent?.type !== 'maskGroup' || parent.children[0] !== id;
  });
}

/** V75-O2: the node-local region of `stroke`, one of `layerStrokes`, on `node`. */
function strokeRegion(node: Stroked, stroke: Stroke, custom: CustomRules): OutlineResult {
  const { width, height } = node.frame;
  const nothing: OutlineResult = { ok: false, code: 'empty' };
  switch (node.type) {
    case 'rectangle':
    case 'ellipse':
      // An empty box draws nothing (P1's degenerate rule, M4-P3).
      if (width === 0 || height === 0) return nothing;
      if (node.type === 'rectangle' && stroke.sides !== undefined) {
        // V167-E6: the band, whose hole runs against its outline.
        const band = strokeBand(node.frame, clampedRadii(node.cornerRadii, width, height), stroke);
        return band === null
          ? nothing
          : { ok: true, contours: outlineContours(band, [1, 0, 0, 1, 0, 0]) };
      }
      return strokeOutline(
        node.type === 'ellipse'
          ? ellipseOutline(width, height)
          : boxOutline(
              width,
              height,
              clampedRadii(node.cornerRadii, width, height),
              node.cornerSmoothing ?? 0,
            ),
        stroke,
        effectiveStrokeAlign(stroke, null),
      );
    case 'line': {
      const { geometry, style } = lineContent({ ...node, stroke });
      return style.stroke === null
        ? fillOutline(geometry, stroke.width)
        : strokeOutline(geometry, stroke);
    }
    case 'path':
      // V168-E5: with its heads, when it shows any.
      return showsHeads(node, stroke)
        ? headedOutline(pathSource(node), stroke, endKinds(node))
        : strokeOutline(pathSource(node), stroke, effectiveStrokeAlign(stroke, node.path.verbs));
    case 'custom': {
      const geometry = custom.geometry?.(node) ?? null;
      if (geometry === null) return nothing;
      return strokeOutline(geometry, stroke, effectiveStrokeAlign(stroke, geometry.verbs));
    }
  }
}

/** The outline of one stroke of a layer. */
type Outlined = Readonly<{
  /** The index of its stroke, from the bottom. */
  index: number;
  /** The outline's node, still without an ID, in the space of the layer's parent. */
  outline: Omit<PathNodeV8, 'id'>;
  /** The outline's box in the node's own axes. */
  box: Readonly<{ x: number; y: number; width: number; height: number }>;
  /** A paint of the stroke as a paint of the outline (O4). */
  paint(paint: Paint): Paint;
}>;

/** One layer to replace: its outlines in paint order, and what its instances' overrides need. */
type Conversion = Readonly<{
  node: Stroked;
  outlines: readonly Outlined[];
  /** O5: whether the shape has a drawing fill and stays, in a group. */
  keeps: boolean;
}>;

/** O4, O5: whether a group takes the layer's place, else its one outline does. */
const isGrouped = ({ keeps, outlines }: Conversion) => keeps || outlines.length > 1;

/** How many IDs the replacement of a layer draws. */
const idCount = (item: Conversion) => (isGrouped(item) ? 1 : 0) + item.outlines.length;

/** `bindings` as an optional field: absent when none is left (V39-S4). */
function bindingsField(bindings: Bindings): { bindings?: Bindings } {
  const kept = Object.entries(bindings).filter(([, ref]) => ref !== undefined);
  return kept.length === 0 ? {} : { bindings: Object.fromEntries(kept) };
}

/** O8: an absolute child of an auto layout frame stays one (V78-S2). */
function positionField({ layoutPosition }: NodeV8): Pick<NodeV8, 'layoutPosition'> {
  return layoutPosition === undefined ? {} : { layoutPosition };
}

/** V165-C2: what takes the layer's place takes its export settings. */
function exportField({ exportSettings }: NodeV8): Pick<NodeV8, 'exportSettings'> {
  return exportSettings === undefined ? {} : { exportSettings };
}

/** V166-C2: and its ratio lock. */
function ratioField({ aspectLock }: NodeV8): Pick<NodeV8, 'aspectLock'> {
  return aspectLock === undefined ? {} : { aspectLock };
}

function outlined(
  node: Stroked,
  stroke: Stroke,
  index: number,
  contours: readonly Contour[],
): Outlined {
  const { verbs, points } = contoursPath(contours);
  const local = [];
  for (let i = 0; i < points.length; i += 2) local.push(localPoint(points[i]!, points[i + 1]!));
  const { frame, unit } = renormalize(local, node.frame, node.rotation);
  let x = Infinity;
  let y = Infinity;
  for (const point of local) {
    const p = localOf(point, 1, 1);
    x = Math.min(x, p.x);
    y = Math.min(y, p.y);
  }
  const box = { x: x + 0, y: y + 0, width: frame.width, height: frame.height };
  // The projector counts an axis of size 0 as 1 (`composePaint`).
  const from: Matrix = [node.frame.width || 1, 0, 0, node.frame.height || 1, 0, 0];
  const to: Matrix = [box.width, 0, 0, box.height, box.x, box.y];
  const paint = (value: Paint) => remapPaint(value, from, to);
  const bindings = node.bindings ?? {};
  return {
    index,
    box,
    paint,
    outline: {
      parent: node.parent,
      name: node.name,
      type: 'path',
      frame,
      rotation: node.rotation,
      constraints: node.constraints,
      opacity: node.opacity,
      visible: node.visible,
      ...positionField(node),
      ...(node.locked === undefined ? {} : { locked: node.locked }),
      ...ratioField(node),
      ...exportField(node),
      effects: node.effects,
      blendMode: node.blendMode,
      path: { verbs, points: unit, fillRule: 'nonzero' },
      fills: [paintFill(paint(stroke.color))],
      stroke: null,
      // O5b: the draft drops a colour binding that the remap ended. It held the bottom stroke
      // (V86-S4).
      ...bindingsField({
        fill: index === 0 ? bindings.stroke : undefined,
        opacity: bindings.opacity,
        visible: bindings.visible,
        effectStyle: bindings.effectStyle,
      } as Bindings),
    },
  };
}

/** O5: the group with the shape, if it stays, and its outlines: `[group, shape?, ...outlines]`. */
function grouped(
  { node, outlines, keeps }: Conversion,
  groupId: string,
  outlineIds: readonly string[],
): readonly NodeV8[] {
  const { width, height } = node.frame;
  const boxes = [
    ...(keeps ? [{ x: 0, y: 0, width, height }] : []),
    ...outlines.map((entry) => entry.box),
  ];
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const { frame } = renormalize(
    [localPoint(left, top), localPoint(right, bottom)],
    node.frame,
    node.rotation,
  );
  const {
    layoutSizing: _sizing,
    layoutPosition: _position,
    layoutLimits: _limits,
    locked,
    bindings = {},
    propertyRefs: _refs,
    exportSettings: _settings,
    ...shape
  } = node;
  void _refs;
  void _settings;
  void _sizing;
  void _position;
  void _limits;
  const child = {
    parent: groupId,
    rotation: 0,
    constraints: START,
    opacity: 1,
    visible: true,
    effects: [],
    blendMode: 'normal',
  } as const;
  const paths = outlines.map(({ outline, box }, i): NodeV8 => {
    const {
      layoutPosition: _outlinePosition,
      locked: _locked,
      aspectLock: _aspectLock,
      exportSettings: _outlineSettings,
      bindings: outlineBindings = {},
      ...path
    } = outline;
    void _outlinePosition;
    void _locked;
    void _aspectLock;
    void _outlineSettings;
    return {
      ...path,
      ...child,
      id: outlineIds[i]!,
      name: `${node.name} stroke${i === 0 ? '' : ` ${i + 1}`}`,
      frame: { x: box.x - left, y: box.y - top, width: box.width, height: box.height },
      ...bindingsField({ fill: outlineBindings.fill } as Bindings),
    };
  });
  return [
    {
      id: groupId,
      type: 'group',
      parent: node.parent,
      name: node.name,
      frame,
      rotation: node.rotation,
      constraints: node.constraints,
      opacity: node.opacity,
      visible: node.visible,
      ...positionField(node),
      ...(locked === undefined ? {} : { locked }),
      ...ratioField(node),
      ...exportField(node),
      effects: node.effects,
      blendMode: node.blendMode === 'normal' ? 'passThrough' : node.blendMode,
      children: [...(keeps ? [node.id] : []), ...outlineIds],
      ...bindingsField({
        opacity: bindings.opacity,
        visible: bindings.visible,
        effectStyle: bindings.effectStyle,
      } as Bindings),
    },
    ...(keeps
      ? [
          {
            ...withStrokes(shape, []),
            ...child,
            frame: { x: 0 - left, y: 0 - top, width, height },
            ...bindingsField({
              fill: bindings.fill,
              cornerRadius: bindings.cornerRadius,
            } as Bindings),
          } as unknown as NodeV8,
        ]
      : []),
    ...paths,
  ];
}

/** O7: the overrides of a converted layer on the nodes that took over what they change. */
function movedOverrides(
  override: NodeOverride,
  { node, outlines, keeps }: Conversion,
  /** The node with the opacity and effects, and the outlines: one node in O4. */
  whole: string,
  outlineIds: readonly string[],
): Record<string, NodeOverride> {
  const { fills, stroke, moreStrokes, ...appearance } = override;
  const out: Record<string, NodeOverride> = {};
  const add = (id: string, fields: NodeOverride) => {
    if (Object.keys(fields).length > 0) out[id] = { ...out[id], ...fields };
  };
  add(whole, appearance);
  if (keeps && fills !== undefined) add(node.id, { fills });
  if (stroke !== undefined || moreStrokes !== undefined) {
    // V86-E5: each outline whose stroke the override changes takes the paint it draws there.
    const own = nodeStrokes(node);
    const drawn = nodeStrokes(overriddenStrokes(node, override));
    const widths = drawnStrokes(drawn, node.type);
    for (const [i, { index, paint }] of outlines.entries()) {
      const next = drawn[index];
      if (JSON.stringify(next) === JSON.stringify(own[index])) continue;
      const fill: Fill[] =
        next === undefined || !hasWidth(widths[index]!) ? [] : [paintFill(paint(next.color))];
      add(outlineIds[i]!, { fills: fill });
    }
  }
  return out;
}

/** `outlineStrokes` (section 2). */
export function outlineStrokes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'outlineStrokes' }>,
  context: EditContext,
  custom: CustomRules,
  finish: Finish,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  if (ids.some((id) => nodeOf(document, id) === undefined)) return fail('editor.unknown-node');
  const misplaced = misplacedSection(document, ids);
  if (misplaced !== null) return misplaced;
  const conversions: Conversion[] = [];
  let size = 0;
  for (const id of outlineTargets(document, ids)) {
    const node = document.nodes[id] as Stroked;
    const outlines: Outlined[] = [];
    for (const [index, stroke] of layerStrokes(node).entries()) {
      if (!hasWidth(stroke)) continue;
      const region = strokeRegion(node, stroke, custom);
      if (!region.ok) {
        if (region.code === 'empty') continue;
        return fail(
          region.code === 'too-large' ? 'editor.outline-too-large' : 'editor.outline-failed',
          nodePath(id),
        );
      }
      size += region.contours.reduce((sum, contour) => sum + contour.length, 0);
      if (size > OUTLINE_MAX_SEGMENTS) return fail('editor.outline-too-large', nodePath(id));
      outlines.push(outlined(node, stroke, index, region.contours));
    }
    if (outlines.length === 0) continue;
    conversions.push({ node, outlines, keeps: 'fills' in node && node.fills.some(fillDraws) });
  }
  if (conversions.length === 0) return fail('editor.no-stroke');
  const instances = Object.values(document.nodes).filter(
    (node): node is InstanceNodeV8 => node.type === 'instance' && node.overrides !== undefined,
  );

  const build = (fresh: readonly string[]): EditResult => {
    const draft = new Draft(document);
    const replaced = new Map<string, string>();
    const outlines = new Map<string, readonly string[]>();
    const groups: string[] = [];
    let next = 0;
    for (const item of conversions) {
      const { node, keeps } = item;
      const drawn = fresh.slice(next, next + idCount(item));
      next += drawn.length;
      const whole = drawn[0]!;
      const own = isGrouped(item) ? drawn.slice(1) : drawn;
      replaced.set(node.id, whole);
      outlines.set(node.id, own);
      if (!keeps) draft.remove(node.id);
      if (isGrouped(item)) {
        for (const part of grouped(item, whole, own)) draft.set(part);
        groups.push(whole);
      } else {
        draft.set({ ...item.outlines[0]!.outline, id: whole });
      }
      // V122-P7: the node in the layer's place takes its reference with its visibility.
      draft.set(withRefs(draft.node(whole)!, node.propertyRefs));
      draft.setChildren(
        node.parent,
        childrenOf(draft, node.parent).map((child) => (child === node.id ? whole : child)),
      );
      // O8: the converted layer keeps its index in an auto-layout frame.
      draft.keepIndex(whole, true);
    }
    for (const instance of instances) {
      const held = conversions.filter(({ node }) => Object.hasOwn(instance.overrides!, node.id));
      if (held.length === 0) continue;
      const overrides: Record<string, NodeOverride> = { ...instance.overrides };
      for (const item of held) {
        const { id } = item.node;
        const override = overrides[id]!;
        delete overrides[id];
        Object.assign(
          overrides,
          movedOverrides(override, item, replaced.get(id)!, outlines.get(id)!),
        );
      }
      const { overrides: _old, ...rest } = instance;
      void _old;
      draft.set(Object.keys(overrides).length === 0 ? rest : { ...rest, overrides });
    }
    const deep = treeDepthViolation(draft, groups);
    if (deep !== null) return fail('document.invalid-field', nodePath(deep, '/parent'));
    const result = success(finish(draft), draft, fresh, groups);
    if (!result.ok) return result;
    const inside = new Set(
      ids.flatMap((id) => subtree(documentTree(document), id).filter((below) => below !== id)),
    );
    // O6: the listed IDs, each replaced node's exchanged for its replacement's.
    return {
      ...result,
      ids: ids.filter((id) => !inside.has(id)).map((id) => replaced.get(id) ?? id),
    };
  };
  // Every check runs with placeholder IDs first, so a failed command draws no ID (M2 S8).
  const count = conversions.reduce((sum, item) => sum + idCount(item), 0);
  const placeholders = placeholderIds(document, count);
  const trial = build(placeholders);
  if (!trial.ok) {
    const owners = conversions.flatMap((item) =>
      Array.from({ length: idCount(item) }, () => item.node.id),
    );
    return remapFailure(trial, placeholders, owners);
  }
  const drawn = drawIds(document, context.ids, count);
  if (drawn === null) return fail('editor.duplicate-id');
  return build(drawn);
}
