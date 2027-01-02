import {
  isBooleanSource,
  isCornerSmoothing,
  MAX_STROKES,
  MAX_TREE_DEPTH,
  normalizeRotation,
  validateGuides,
  validatePageBackground,
  validatePageGrid,
  validateNode,
  type BooleanOp,
  type Color,
  type DocumentV8,
  type Fill,
  type FillPaint,
  type Frame,
  type NodeV8,
  type PageV2,
  type PageV8,
  type ShapeRecipe,
  type Stroke,
  type NodeSizing,
  type SymbolNodeV8,
  type TextNodeV8,
} from '@vector-studio/model';
import {
  alignNodes,
  distributeNodes,
  duplicateNodes,
  duplicatePage,
  flipNodes,
  nudgeNodes,
  reorderNodes,
} from './arrange.js';
import { spaceNodes, tidyNodes } from './tidy.js';
import {
  addComponentProperty,
  moveComponentProperty,
  removeComponentProperty,
  renameComponentProperty,
  setInstanceExposed,
  setInstanceProperty,
  setPreferredValues,
  setPropertyRef,
} from './property-commands.js';
import {
  BOOLEAN_NAMES,
  booleanContainer,
  booleanInputs,
  paintDonor,
  type PaintDonor,
} from './boolean-command.js';
import { paste, pasteReplace } from './clipboard.js';
import { pasteStyle } from './copy-style.js';
import { addEffect, removeEffect, setEffect } from './effect-commands.js';
import { addFill, moveFill, removeFill, setFill } from './fill-commands.js';
import { replaceColor } from './selection-colors.js';
import { swapFillStroke } from './swap-command.js';
import {
  addStroke,
  badSides,
  moveStroke,
  patchedStroke,
  removeStroke,
  setStroke,
} from './stroke-commands.js';
import { insertImages, setImageFill, setImagePaint } from './image-commands.js';
import { tableCommand } from './table-commands.js';
import { defaultBlendMode, paintFill } from './fills.js';
import {
  autoLayoutOf,
  hugSizing,
  inferAutoLayout,
  isAbsolute,
  layoutSizingOf,
} from './auto-layout.js';
import {
  addAutoLayoutInPlace,
  allTakeAutoLayout,
  removeAutoLayout,
  setLayout,
} from './layout-commands.js';
import {
  Draft,
  fail,
  withPosition,
  withSizing,
  type Failure,
  type GestureOrigin,
} from './draft.js';
import { setAspectLock } from './aspect-lock-command.js';
import { fitFrames } from './fit-command.js';
import { setExportSettings } from './export-settings-command.js';
import { flattenNodes } from './flatten-command.js';
import { outlineStrokes } from './outline-command.js';
import { convertToPath, setNodeShape } from './shape-command.js';
import { commandShape, shapePath } from './shape-recipe.js';
import { joinPaths } from './join-command.js';
import { simplifyPaths } from './simplify-command.js';
import type { BooleanResults } from './boolean-result.js';
import { commandExpansions, expansionFailure, type ExpansionCache } from './expansion.js';
import {
  freshId,
  inserted,
  isPoint,
  nodeOf,
  PENDING_ID,
  placeholderIds,
  success,
  uniqueIds,
  withPropertyIds,
  type CustomRules,
  type EditContext,
  type EditResult,
  refusedSection,
  misplacedSection,
} from './edit-support.js';
import { deepFreeze } from './freeze.js';
import {
  apply,
  fitPoints,
  IDENTITY,
  invertRigid,
  localTransform,
  relocate,
  rotate,
  rotatedBounds,
} from './geometry.js';
import {
  bendPathSegment,
  closePathSubpath,
  cutPathAnchors,
  insertPathAnchor,
  joinPathEnds,
  movePathAnchors,
  openPathSubpath,
  removePathAnchors,
  setPathHandle,
} from './paths.js';
import {
  holdChildren,
  mapNodeInPageSpace,
  mirrorContent,
  resizeContainer,
  type ScaleMap,
} from './resize.js';
import { scaleNodes } from './scale-command.js';
import {
  frameRule,
  isAuto,
  MIN_AUTHORED_TEXT_SIZE,
  refitFrame,
  type ScaledAxes,
  type TextLayouter,
} from './text.js';
import {
  indentTextList,
  runLinkFailure,
  refitText,
  setText,
  setTextList,
  setTextProps,
  setTextStyle,
} from './text-edits.js';
import { boundsOf } from './hit-test.js';
import { clearInstanceText, setInstanceText } from './instance-text.js';
import { replaceTextCommand } from './text-search.js';
import {
  combineAsVariants,
  resetInstanceOverrides,
  setInstanceOverride,
  setInstanceTypography,
  setInstanceVariant,
  swapInstance,
  setVariantProperties,
} from './variants.js';
import { closesCycle, holdingSource } from './symbol-cycle.js';
import { detachInstances, orphanedInstances, removedSources, withDetach } from './symbols.js';
import { visualBounds } from './visual-bounds.js';
import { handleBoxOf, handleCentre } from './handles.js';
import {
  ancestors,
  childIsolationCount,
  childrenOf,
  clipDepth,
  clipsChildren,
  documentTree,
  isAncestor,
  isContainer,
  isGroup,
  isolationBreaks,
  nodePath,
  pageOf,
  spaceOf,
  subtree,
  instanceClipBreaks,
  sourceClipLevels,
  sourceHeight,
  treeDepth,
  treeDepthViolation,
  type TreeView,
  holdsSources,
  isGround,
  isSection,
  unfitSource,
} from './tree.js';
import type { DocumentCommand, PagePoint } from './types.js';

// Pure document edits: each takes a valid document and returns a new valid document, or a
// failure that leaves nothing changed. Nodes are validated with the model's own field rules.
// MVP M1 contract, sections 3 and 4: pages, creation with placement, placement edits with the
// resize rules and group refit, grouping and reparenting, and the clip and tree depth bounds.
// Failures follow the precedence of section 4.3.1.

export { deepFreeze };
export type { CustomRules, EditContext, EditResult };

/** Defaults for creation when the command gives no style (P5 plan section 14, M1 section 4.1). */
// V-60: `#2B8A3E`, apart from black, white and light grey, and from every overlay colour.
export const DEFAULT_RECTANGLE_FILL = deepFreeze({
  r: 43 / 255,
  g: 138 / 255,
  b: 62 / 255,
  a: 1,
} as const);
export const DEFAULT_PATH_STROKE = deepFreeze({
  color: { r: 0, g: 0, b: 0, a: 1 },
  width: 1,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
} as const);
/**
 * The stroke a rectangle, ellipse, frame or symbol gets when one is added (MVP M4 contract,
 * section 4.1, M4-Q4 (a)): a `round` join, which the analytic primitive draws.
 */
export const DEFAULT_SHAPE_STROKE = deepFreeze({
  color: { r: 0, g: 0, b: 0, a: 1 },
  width: 1,
  cap: 'butt',
  join: 'round',
  miterLimit: 4,
  dash: null,
} as const);
/** The stroke a node of `type` gets when one is added. */
export function defaultStroke(type: NodeV8['type']): Stroke {
  return type === 'line' || type === 'path' || type === 'boolean' || type === 'custom'
    ? DEFAULT_PATH_STROKE
    : DEFAULT_SHAPE_STROKE;
}
export const DEFAULT_FRAME_FILL = deepFreeze({ r: 1, g: 1, b: 1, a: 1 } as const);
/** V174-C1: mid grey, which reads on a dark and on a light page. */
const DEFAULT_SECTION_FILL = deepFreeze({ r: 0.5, g: 0.5, b: 0.5, a: 0.16 } as const);
/** V174-C2: the room around the layers that a new section is put around, in page units. */
const SECTION_MARGIN = 80;
const START = deepFreeze({ horizontal: 'start', vertical: 'start' } as const);
/** `createText` defaults (M6a contract, section 6.1, M6a-Q16). */
export const TEXT_LINE_HEIGHT = 1.2;

const NO_CUSTOM: CustomRules = {
  check: (node) =>
    node.type === 'custom' ? { code: 'document.unknown-custom-type', path: '/customType' } : null,
  defaults: () => ({ code: 'document.unknown-custom-type', path: '/customType' }),
};

/** Clip levels a frame or mask group, and any node, may sit at (section 4.3). */
const MAX_CLIP_CONTAINER_DEPTH = 31;
const MAX_CLIP_DEPTH = 32;

/** The props each node type has (section 4.2); any other prop is `editor.invalid-command`. */
const COMMON_PROPS = ['name', 'opacity', 'visible', 'constraints', 'locked', 'blendMode'];

/**
 * V35-S5: `fill` in a command's props as the `fills` it stands for (one fill of the paint at
 * opacity 1, `normal`, or none); `fill` with `fills` is `editor.invalid-command` at `fills`.
 */
function withFills(
  props: Record<string, unknown>,
  prefix: string,
): Record<string, unknown> | Failure {
  if (!Object.hasOwn(props, 'fill')) return props;
  if (Object.hasOwn(props, 'fills')) return fail('editor.invalid-command', `${prefix}/fills`);
  const { fill, ...rest } = props;
  return { ...rest, fills: fill === null ? [] : [paintFill(fill as FillPaint)] };
}

/**
 * A failure path of a node built from a command's `fill` (V35-S5): `/fills/0/paint…` is reported
 * as `/fill…`, where the caller wrote it.
 */
function fillPath(path: string | undefined, fromFill: boolean): string | undefined {
  if (!fromFill || path === undefined) return path;
  if (path === '/fills/0/paint' || path.startsWith('/fills/0/paint/')) {
    return `/fill${path.slice('/fills/0/paint'.length)}`;
  }
  return path === '/fills' || path === '/fills/0' ? '/fill' : path;
}

const FRAME_PROPS = [
  ...COMMON_PROPS,
  'fill',
  'fills',
  'stroke',
  'moreStrokes',
  'layoutGrids',
  'clipContent',
  'cornerRadii',
  'cornerSmoothing',
] as const;

/** V170-S3: whether a command's `cornerSmoothing` is given and neither 0 nor one a node can hold. */
const badSmoothing = (from: Readonly<Record<string, unknown>>): boolean =>
  Object.hasOwn(from, 'cornerSmoothing') &&
  from.cornerSmoothing !== 0 &&
  !isCornerSmoothing(from.cornerSmoothing);

/** `candidate` as the model holds it: a `cornerSmoothing` of 0 is no key (V170-S3). */
function withoutZeroSmoothing(candidate: Record<string, unknown>): Record<string, unknown> {
  if (candidate.cornerSmoothing !== 0) return candidate;
  const { cornerSmoothing: _none, ...rest } = candidate;
  void _none;
  return rest;
}

/** The `fills` of a created node from the command's `fill` or `fills` (V35-S5). */
function createdFills(
  command: Readonly<{ fill?: FillPaint | null; fills?: readonly Fill[] }>,
  fallback: FillPaint | null,
): unknown {
  if (command.fills !== undefined) return command.fills;
  const paint = command.fill === undefined ? fallback : command.fill;
  return paint === null ? [] : [paintFill(paint)];
}

/** The smoothing of a created rectangle or frame; 0 is no key (V170-S3). */
const createdSmoothing = ({ cornerSmoothing = 0 }: Readonly<{ cornerSmoothing?: number }>) =>
  cornerSmoothing === 0 ? {} : { cornerSmoothing };

const PROPS: Readonly<Record<NodeV8['type'], readonly string[]>> = {
  rectangle: [
    ...COMMON_PROPS,
    'fill',
    'fills',
    'stroke',
    'moreStrokes',
    'cornerRadii',
    'cornerSmoothing',
  ],
  ellipse: [...COMMON_PROPS, 'fill', 'fills', 'stroke', 'moreStrokes'],
  line: [...COMMON_PROPS, 'stroke', 'moreStrokes', 'startArrow', 'endArrow'],
  // V168-E1: and a path's line ends.
  path: [...COMMON_PROPS, 'fill', 'fills', 'stroke', 'moreStrokes', 'startArrow', 'endArrow'],
  custom: [...COMMON_PROPS, 'fill', 'fills', 'stroke', 'moreStrokes', 'data'],
  // V129-S1, E2: a boolean has a path's props and its operation.
  boolean: [...COMMON_PROPS, 'fill', 'fills', 'stroke', 'moreStrokes', 'op'],
  group: COMMON_PROPS,
  maskGroup: COMMON_PROPS,
  // V-38 contract, V38-C2: a frame's or symbol's `layoutGrids`.
  // V-84 and V-87: and whether it clips, and its corner radii.
  frame: FRAME_PROPS,
  // M7 contract: a symbol has a frame's props (section 1.2), an instance only the common ones
  // (section 5.1; its opacity any in `[0, 1]` since M4-U3, M4 contract, section 5).
  symbol: FRAME_PROPS,
  // V-37 contract, section 2.1: a set has a frame's props.
  symbolSet: [...COMMON_PROPS, 'fill', 'fills', 'stroke', 'moreStrokes'],
  // V174-K3: a section has one opacity and one blend mode, so neither is a prop of it.
  section: [
    ...COMMON_PROPS.filter((key) => key !== 'opacity' && key !== 'blendMode'),
    'fill',
    'fills',
    'stroke',
    'moreStrokes',
  ],
  instance: COMMON_PROPS,
  // M6a contract, section 6.1: a text node takes the common props only; its own props are
  // `setTextProps`'s.
  text: COMMON_PROPS,
};

function isIndex(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;
}

/**
 * The sizing of a new instance of `source` (V125-H8): it hugs on each axis on which its component
 * does, unless the command gives it another size there.
 */
function hugOf(source: SymbolNodeV8, frame: Frame | undefined): NodeSizing {
  if (autoLayoutOf(source) === null) return {};
  const given = layoutSizingOf(source);
  // A frame of any shape: the model checks it.
  const { width, height } = (frame ?? source.frame) as Partial<Frame>;
  const layoutSizing = {
    horizontal: given.horizontal === 'hug' && width === source.frame.width ? 'hug' : 'fixed',
    vertical: given.vertical === 'hug' && height === source.frame.height ? 'hug' : 'fixed',
  } as const;
  return { layoutSizing };
}

/** Clip levels a new child of `owner` sits at. */
function childClipDepth(tree: TreeView, owner: string): number {
  const node = tree.node(owner);
  if (!isContainer(node)) return 0;
  return clipDepth(tree, owner) + (clipsChildren(node) ? 1 : 0);
}

/**
 * Records every node of the subtree of `id` whose size differs from `base` as resized (V-34
 * section 4.2), with its frame there.
 */
export function markResizedSubtree(draft: Draft, base: DocumentV8, id: string): void {
  for (const member of subtree(draft, id)) {
    const now = draft.node(member);
    const old = Object.hasOwn(base.nodes, member) ? base.nodes[member] : undefined;
    if (now === undefined || old === undefined) continue;
    if (now.frame.width !== old.frame.width || now.frame.height !== old.frame.height) {
      draft.markResized(member, old.frame);
    }
  }
}

/**
 * Restores the descendants of container `id` to their state in `base` when its subtree there has
 * the same members, in the same places and of the same type and component, and returns the
 * container's frame in `base`; null leaves the draft as is.
 */
function restoreSubtree(draft: Draft, base: DocumentV8, id: string): Frame | null {
  const baseTree = documentTree(base);
  const origin = baseTree.node(id);
  if (origin === undefined) return null;
  const members = subtree(baseTree, id);
  const current = subtree(draft, id);
  // V-142: the same paint order can come from another structure, and a node of another type or
  // component would bring back a reference that the rest of the document no longer matches.
  const symbolOf = (node: NodeV8) => (node.type === 'instance' ? node.symbol : undefined);
  const changed = (member: string, i: number) => {
    if (member !== current[i]) return true;
    if (i === 0) return false;
    const was = baseTree.node(member)!;
    const now = draft.node(member)!;
    return was.parent !== now.parent || was.type !== now.type || symbolOf(was) !== symbolOf(now);
  };
  if (members.length !== current.length || members.some(changed)) return null;
  for (const member of members.slice(1)) {
    const node = baseTree.node(member)!;
    if (draft.node(member) !== node) draft.restore(node);
  }
  return origin.frame;
}

export function applyEdit(
  document: DocumentV8,
  command: DocumentCommand,
  context: EditContext,
): EditResult {
  return withPropertyIds(runEdit(document, command, context), context.ids);
}

function runEdit(document: DocumentV8, command: DocumentCommand, context: EditContext): EditResult {
  const custom = context.custom ?? NO_CUSTOM;
  const refit = context.refit ?? true;
  const expansions =
    context.expansions ?? commandExpansions((node) => custom.check(node), context.layout);
  const finish = (draft: Draft) =>
    draft.finish((node) => custom.check(node), {
      refit,
      expansions,
      layout: context.layout,
      origin: context.gestureOrigin,
    });
  switch (command.type) {
    case 'createRectangle':
    case 'createEllipse':
    case 'createShape':
    case 'createFrame':
    case 'createSection':
    case 'createLine':
    case 'createPath':
    case 'createCustomNode':
    case 'createText':
      return create(document, command, context, custom, finish);
    case 'setText':
      return setText(document, command, context, finish);
    case 'replaceText':
      return replaceTextCommand(document, command, context, finish);
    case 'setTextStyle':
      return setTextStyle(document, command, context, finish);
    case 'setTextList':
      return setTextList(document, command, context, finish);
    case 'indentTextList':
      return indentTextList(document, command, context, finish);
    case 'setTextProps':
      return setTextProps(document, command, context, finish);
    case 'refitText':
      return refitText(document, command, context, finish);
    case 'setFrames': {
      const frames: unknown = command.frames;
      if (!Array.isArray(frames)) return fail('editor.invalid-command', '/frames');
      const entries = frames as readonly { id: string; frame: unknown; rotation?: unknown }[];
      const frameIds = uniqueIds(entries.map((entry) => (entry as { id?: unknown } | null)?.id));
      if (frameIds === null || frameIds.length === 0) {
        return fail('editor.invalid-command', '/frames');
      }
      if (frameIds.some((id) => nodeOf(document, id) === undefined)) {
        return fail('editor.unknown-node');
      }
      const tree = documentTree(document);
      const named = new Set(frameIds);
      if (frameIds.some((id) => ancestors(tree, id).some((node) => named.has(node.id)))) {
        // A container and its descendant in one call (section 4.2).
        return fail('editor.invalid-command', '/frames');
      }
      // V174-E7: a section does not turn.
      const turned = entries.findIndex(
        ({ id, rotation }) =>
          Number.isFinite(rotation) && rotation !== 0 && isSection(document.nodes[id]),
      );
      if (turned >= 0) return fail('editor.invalid-command', `/frames/${turned}/rotation`);
      const next: NodeV8[] = [];
      const refits = new Set<string>();
      for (const entry of entries) {
        const node = document.nodes[entry.id]!;
        const rotation = entry.rotation === undefined ? node.rotation : entry.rotation;
        const result = validateNode({ ...node, frame: entry.frame, rotation });
        if (!result.ok) return fail(result.code, nodePath(entry.id, result.path));
        const rejected = custom.check(deepFreeze(result.node));
        if (rejected !== null) return fail(rejected.code, nodePath(entry.id, rejected.path));
        if (result.node.type === 'text') {
          // The `setFrames` row of M6a section 6.3, against the pre-gesture node during a
          // gesture, so updates do not compound.
          const base = context.resizeBase;
          const origin =
            base !== undefined && Object.hasOwn(base.nodes, entry.id) ? base.nodes[entry.id] : node;
          const before = (origin?.type === 'text' ? origin : node) as TextNodeV8;
          const scaled = context.resizing;
          const rule = frameRule(before, result.node.frame, scaled);
          if (rule.refit) refits.add(entry.id);
          next.push({ ...result.node, sizing: rule.sizing });
          continue;
        }
        next.push(result.node);
      }
      const draft = new Draft(document);
      // V-34 sections 4.1 and 4.2: the targets are placement candidates, and every node whose
      // size this command changes (against the pre-gesture state in a gesture) is resized.
      const sizeBase = context.resizeBase ?? document;
      // V-34 section 4.1: a node resized by hand is no candidate, also when a limit holds its size.
      for (const node of next) {
        if (context.resizing === undefined) draft.markPlaced(node.id);
        else draft.fromBase.add(node.id);
      }
      for (const node of next) {
        let before = draft.node(node.id)!.frame;
        draft.setChecked(node, true);
        if (refits.has(node.id)) draft.markTextRefit(node.id);
        if (!isContainer(node)) continue;
        const base = context.resizeBase;
        if (base !== undefined) {
          const restored = restoreSubtree(draft, base, node.id);
          if (restored !== null) before = restored;
        }
        if (isSection(node)) {
          // V174-E6: a resize changes the box alone, and a move takes the content with it.
          const { width, height } = node.frame;
          const resized = width !== before.width || height !== before.height;
          if (resized || context.resizing !== undefined) holdChildren(draft, node.id, before);
          continue;
        }
        // A container's new size applies the resize rules to its descendants (section 4.4).
        resizeContainer(draft, node.id, before);
      }
      for (const node of next) markResizedSubtree(draft, sizeBase, node.id);
      return success(finish(draft), draft, []);
    }
    case 'setNodeProps': {
      const node = nodeOf(document, command.id);
      if (node === undefined) return fail('editor.unknown-node');
      const props = command.props as Record<string, unknown> | null;
      if (typeof props !== 'object' || props === null || Object.keys(props).length === 0) {
        return fail('editor.invalid-command', '/props');
      }
      for (const key of Object.keys(props)) {
        if (!PROPS[node.type].includes(key)) return fail('editor.invalid-command', `/props/${key}`);
      }
      if (badSmoothing(props)) return fail('editor.invalid-command', '/props/cornerSmoothing');
      // V129-E2: the operation it has already changes nothing.
      if (node.type === 'boolean' && props.op === node.op && Object.keys(props).length === 1) {
        return { ok: true, document, touched: [], created: [] };
      }
      const merged = withFills(props, '/props');
      if ('ok' in merged) return merged as Failure;
      // V86-E2: a null stroke removes every stroke.
      const cleared = props.stroke === null && !Object.hasOwn(props, 'moreStrokes');
      const result = validateNode(
        withoutZeroSmoothing({ ...node, ...merged, ...(cleared && { moreStrokes: [] }) }),
      );
      if (!result.ok) {
        return fail(result.code, nodePath(node.id, fillPath(result.path, 'fill' in props)));
      }
      let next = result.node;
      // V129-E2: a default name follows the operation; a typed one stays.
      if (
        node.type === 'boolean' &&
        next.type === 'boolean' &&
        !Object.hasOwn(props, 'name') &&
        node.name === BOOLEAN_NAMES[node.op]
      ) {
        next = { ...next, name: BOOLEAN_NAMES[next.op] };
      }
      const rejected = custom.check(deepFreeze(next));
      if (rejected !== null) return fail(rejected.code, nodePath(node.id, rejected.path));
      const draft = new Draft(document);
      draft.setChecked(next, true);
      return success(finish(draft), draft, []);
    }
    case 'setNodeShape':
      return setNodeShape(document, command, finish);
    case 'convertToPath':
      return convertToPath(document, command, context, finish);
    case 'setLayerState':
      return setLayerState(document, command, context, custom, finish);
    case 'setAspectLock':
      return setAspectLock(document, command, context, custom, finish);
    case 'setExportSettings':
      return setExportSettings(document, command, context, custom, finish);
    case 'setStyle':
      return setStyle(document, command, context, custom, finish);
    case 'pasteStyle':
      return pasteStyle(document, command, context, custom, finish);
    case 'deleteNodes': {
      const ids = uniqueIds(command.ids);
      if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
      if (ids.some((id) => nodeOf(document, id) === undefined)) return fail('editor.unknown-node');
      const tree = documentTree(document);
      const listed = new Set(ids);
      // A listed descendant of a listed node goes with its ancestor.
      const roots = ids.filter((id) => !ancestors(tree, id).some((node) => listed.has(node.id)));
      const removed = new Set(roots.flatMap((id) => subtree(tree, id)));
      // The source deletion rule (M7 contract, section 5.4): every remaining instance of a
      // removed source is detached in the same transaction.
      return withDetach(
        document,
        orphanedInstances(document, removed),
        removedSources(document, removed),
        context.ids,
        expansions,
        (draft) => {
          for (const id of roots) {
            const owner = document.nodes[id]!.parent;
            draft.setChildren(
              owner,
              childrenOf(draft, owner).filter((child) => child !== id),
            );
            for (const member of subtree(tree, id)) draft.remove(member);
          }
        },
        (draft) => success(finish(draft), draft, []),
      );
    }
    case 'groupNodes':
      return group(document, command, context, expansions, finish);
    case 'booleanNodes':
      return createBoolean(document, command, context, custom, expansions, finish);
    case 'flattenNodes':
      return flattenNodes(document, command, context, custom, finish);
    case 'outlineStrokes':
      return outlineStrokes(document, command, context, custom, finish);
    case 'simplifyPaths':
      return simplifyPaths(document, command, finish);
    case 'addEffect':
      return addEffect(document, command, context, custom, finish);
    case 'setLayout':
      return setLayout(document, command, context, custom, finish);
    case 'removeAutoLayout':
      return removeAutoLayout(document, command, context, custom, finish);
    case 'addAutoLayout': {
      const ids = uniqueIds(command.ids);
      if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
      if (ids.some((id) => nodeOf(document, id) === undefined)) return fail('editor.unknown-node');
      if (allTakeAutoLayout(document, ids)) {
        return addAutoLayoutInPlace(
          document,
          ids.map((id) => document.nodes[id]!),
          custom,
          finish,
        );
      }
      return group(
        document,
        { type: 'groupNodes', ids, kind: 'group' },
        context,
        expansions,
        finish,
        true,
      );
    }
    case 'setEffect':
      return setEffect(document, command, context, custom, finish);
    case 'removeEffect':
      return removeEffect(document, command, context, custom, finish);
    case 'addFill':
      return addFill(document, command, context, custom, finish);
    case 'replaceColor':
      return replaceColor(document, command, context, custom, finish);
    case 'setFill':
      return setFill(document, command, context, custom, finish);
    case 'removeFill':
      return removeFill(document, command, context, custom, finish);
    case 'moveFill':
      return moveFill(document, command, context, custom, finish);
    case 'addStroke':
      return addStroke(document, command, context, custom, finish);
    case 'setStroke':
      return setStroke(document, command, context, custom, finish);
    case 'removeStroke':
      return removeStroke(document, command, context, custom, finish);
    case 'swapFillStroke':
      return swapFillStroke(document, command, context, custom, finish);
    case 'moveStroke':
      return moveStroke(document, command, context, custom, finish);
    case 'insertImages':
      return insertImages(document, command, context, custom, finish);
    case 'setImageFill':
      return setImageFill(document, command, context, custom, finish);
    case 'setImagePaint':
      return setImagePaint(document, command, context, custom, finish);
    case 'createColorStyle':
    case 'updateColorStyle':
    case 'removeColorStyle':
    case 'createTextStyle':
    case 'updateTextStyle':
    case 'removeTextStyle':
    case 'createEffectStyle':
    case 'updateEffectStyle':
    case 'removeEffectStyle':
    case 'createGridStyle':
    case 'updateGridStyle':
    case 'removeGridStyle':
    case 'createVariable':
    case 'updateVariable':
    case 'removeVariable':
    case 'addVariableMode':
    case 'renameVariableMode':
    case 'removeVariableMode':
    case 'setVariableMode':
    case 'setNodeVariableMode':
    case 'reorderTable':
    case 'renameTableEntries':
    case 'bindProperty':
      return tableCommand(document, command, context, finish, (node) => defaultStroke(node.type));
    case 'createSymbol':
      return createSymbol(document, command, context, expansions, finish);
    case 'createInstance':
      return create(document, command, context, custom, finish);
    case 'detachInstances':
      return detachInstances(document, command, context, expansions, finish);
    case 'setInstanceText':
      return setInstanceText(document, command, context, finish);
    case 'clearInstanceText':
      return clearInstanceText(document, command, context, finish);
    case 'combineAsVariants':
      return combineAsVariants(document, command, context, expansions, finish);
    case 'setVariantProperties':
      return setVariantProperties(document, command, context, finish);
    case 'setInstanceVariant':
      return setInstanceVariant(document, command, context, finish);
    case 'swapInstance':
      return swapInstance(document, command, context, finish);
    case 'setInstanceOverride':
      return setInstanceOverride(document, command, context, finish);
    case 'setInstanceTypography':
      return setInstanceTypography(document, command, context, finish);
    case 'resetInstanceOverrides':
      return resetInstanceOverrides(document, command, context, finish);
    case 'addComponentProperty':
      return addComponentProperty(document, command, context, finish);
    case 'renameComponentProperty':
      return renameComponentProperty(document, command, finish);
    case 'removeComponentProperty':
      return removeComponentProperty(document, command, finish);
    case 'moveComponentProperty':
      return moveComponentProperty(document, command, finish);
    case 'setPreferredValues':
      return setPreferredValues(document, command, finish);
    case 'setInstanceExposed':
      return setInstanceExposed(document, command, context, finish);
    case 'setPropertyRef':
      return setPropertyRef(document, command, context, finish);
    case 'setInstanceProperty':
      return setInstanceProperty(document, command, context, finish);
    case 'ungroupNodes': {
      if (typeof command.id !== 'string') return fail('editor.invalid-command', '/id');
      const node = nodeOf(document, command.id);
      if (node === undefined) return fail('editor.unknown-node');
      if (!isGroup(node) && !isSection(node)) return fail('editor.not-a-group');
      const draft = new Draft(document);
      const owner = node.parent;
      const siblings = childrenOf(draft, owner);
      const at = siblings.indexOf(node.id);
      // Each child keeps its page placement: the container's transform is composed into it.
      // M4-Q17 (a) (MVP M4 contract, section 12): the group's opacity is multiplied into each
      // child's (binary64 product), so pixels stay the same where the children do not overlap.
      // V129-E4: a boolean's opacity goes with its style.
      const factor = node.type === 'boolean' ? 1 : node.opacity;
      const space = localTransform(node.frame, node.rotation);
      for (const id of node.children) {
        const child = document.nodes[id]!;
        const moved = relocate(child.frame, child.rotation, space, node.rotation, IDENTITY, 0);
        const opacity = factor === 1 ? child.opacity : child.opacity * factor;
        const freed = { ...child, parent: owner, ...moved, opacity };
        // V78-E4: the children of an absolute group stay absolute.
        draft.set(isAbsolute(node) ? withPosition(freed, true) : freed);
        draft.keepIndex(id, false);
      }
      draft.setChildren(owner, [
        ...siblings.slice(0, at),
        ...node.children,
        ...siblings.slice(at + 1),
      ]);
      draft.remove(node.id);
      return success(finish(draft), draft, []);
    }
    case 'moveNodes':
      return move(document, command, finish);
    case 'rotateNodes':
      return rotateNodes(document, command, context, finish);
    case 'alignNodes':
      return alignNodes(document, command, context, finish);
    case 'distributeNodes':
      return distributeNodes(document, command, context, finish);
    case 'tidyNodes':
      return tidyNodes(document, command, context, finish);
    case 'spaceNodes':
      return spaceNodes(document, command, context, finish);
    case 'flipNodes':
      return flipNodes(document, command, context, finish);
    case 'scaleNodes':
      return scaleNodes(document, command, context, finish);
    case 'fitFrames':
      // V156-C5: groups refit also inside a gesture, and each step starts from the one before it.
      return fitFrames(document, command, context, (draft) =>
        draft.finish((node) => custom.check(node), {
          refit: true,
          expansions,
          layout: context.layout,
        }),
      );
    case 'reorderNodes':
      return reorderNodes(document, command, context, finish);
    case 'nudgeNodes':
      return nudgeNodes(document, command, context, finish);
    case 'duplicateNodes':
      return duplicateNodes(document, command, context, finish);
    case 'paste':
      return paste(document, command, context, custom, finish);
    case 'pasteReplace':
      return pasteReplace(document, command, context, custom, expansions, finish);
    case 'movePathAnchors':
      return movePathAnchors(document, command, context, finish);
    case 'setPathHandle':
      return setPathHandle(document, command, context, finish);
    case 'insertPathAnchor':
      return insertPathAnchor(document, command, context, finish);
    case 'removePathAnchors':
      return removePathAnchors(document, command, context, finish);
    case 'closePathSubpath':
      return closePathSubpath(document, command, context, finish);
    case 'openPathSubpath':
      return openPathSubpath(document, command, context, finish);
    case 'bendPathSegment':
      return bendPathSegment(document, command, context, finish);
    case 'cutPathAnchors':
      return cutPathAnchors(document, command, context, finish);
    case 'joinPathEnds':
      return joinPathEnds(document, command, context, finish);
    case 'joinPaths':
      return joinPaths(document, command, context, finish);
    case 'addPage': {
      if (command.name !== undefined && typeof command.name !== 'string') {
        return fail('editor.invalid-command', '/name');
      }
      const index = command.index ?? document.pages.length;
      if (!isIndex(index, document.pages.length)) return fail('editor.invalid-index');
      // The ID is drawn once every other check passed, so a failed command draws none.
      const id = freshId(document, context.ids);
      if (id === null) return fail('editor.duplicate-id');
      const page: PageV2 = {
        id,
        name: command.name ?? `Page ${document.pages.length + 1}`,
        children: [],
      };
      const draft = new Draft(document);
      draft.setPages(inserted(document.pages, index, [page]));
      return success(finish(draft), draft, [id]);
    }
    case 'duplicatePage':
      return duplicatePage(document, command, context, expansions);
    case 'removePage': {
      if (typeof command.id !== 'string') return fail('editor.invalid-command', '/id');
      const page = document.pages.find((entry) => entry.id === command.id);
      if (page === undefined) return fail('editor.unknown-page');
      if (document.pages.length === 1) return fail('editor.last-page');
      const tree = documentTree(document);
      const removed = new Set(page.children.flatMap((child) => subtree(tree, child)));
      // The source deletion rule (M7 contract, section 5.4), as for `deleteNodes`.
      return withDetach(
        document,
        orphanedInstances(document, removed),
        removedSources(document, removed),
        context.ids,
        expansions,
        (draft) => {
          for (const id of removed) draft.remove(id);
          draft.setPages(document.pages.filter((entry) => entry !== page));
        },
        (draft) => success(finish(draft), draft, []),
      );
    }
    case 'renamePage': {
      if (typeof command.id !== 'string') return fail('editor.invalid-command', '/id');
      if (typeof command.name !== 'string') return fail('editor.invalid-command', '/name');
      const index = document.pages.findIndex((entry) => entry.id === command.id);
      if (index < 0) return fail('editor.unknown-page');
      const draft = new Draft(document);
      const pages = [...document.pages];
      pages[index] = { ...pages[index]!, name: command.name };
      draft.setPages(pages);
      return success(finish(draft), draft, []);
    }
    case 'setGuides': {
      // V-38 contract, V38-C1: replaces a page's guides; equal guides change nothing.
      const id = command.page;
      if (typeof id !== 'string') return fail('editor.invalid-command', '/page');
      const index = document.pages.findIndex((entry) => entry.id === id);
      if (index < 0) return fail('editor.unknown-page');
      const result = validateGuides(command.guides);
      if (!result.ok) return fail(result.code, `/guides${result.path}`);
      const page = document.pages[index]!;
      const before = page.guides ?? [];
      const same =
        before.length === result.guides.length &&
        before.every(
          (guide, at) =>
            guide.axis === result.guides[at]!.axis && guide.value === result.guides[at]!.value,
        );
      if (same) return { ok: true, document, touched: [], created: [] };
      const draft = new Draft(document);
      const pages = [...document.pages];
      const { guides: _drop, ...rest } = page;
      void _drop;
      pages[index] = result.guides.length === 0 ? rest : { ...rest, guides: result.guides };
      draft.setPages(pages);
      return success(finish(draft), draft, []);
    }
    case 'setPageCanvas': {
      // V-41 contract, V41-C1: an absent key keeps its field, null removes it.
      const id = command.page;
      if (typeof id !== 'string') return fail('editor.invalid-command', '/page');
      const index = document.pages.findIndex((entry) => entry.id === id);
      if (index < 0) return fail('editor.unknown-page');
      const page = document.pages[index]!;
      let next: PageV8 = page;
      if (command.background !== undefined) {
        const { background: _drop, ...rest } = next;
        void _drop;
        if (command.background === null) next = rest;
        else {
          const result = validatePageBackground(command.background);
          if (!result.ok) return fail(result.code, `/background${result.path}`);
          next = { ...rest, background: result.value };
        }
      }
      if (command.grid !== undefined) {
        const { grid: _drop, ...rest } = next;
        void _drop;
        if (command.grid === null) next = rest;
        else {
          const result = validatePageGrid(command.grid);
          if (!result.ok) return fail(result.code, `/grid${result.path}`);
          next = { ...rest, grid: result.value };
        }
      }
      const sameColor = (a: Color | undefined, b: Color | undefined) =>
        a === b ||
        (a !== undefined &&
          b !== undefined &&
          a.r === b.r &&
          a.g === b.g &&
          a.b === b.b &&
          a.a === b.a);
      const same =
        sameColor(page.background, next.background) &&
        (page.grid === next.grid ||
          (page.grid !== undefined &&
            next.grid !== undefined &&
            page.grid.size === next.grid.size &&
            sameColor(page.grid.color, next.grid.color)));
      if (same) return { ok: true, document, touched: [], created: [] };
      const draft = new Draft(document);
      const pages = [...document.pages];
      pages[index] = next;
      draft.setPages(pages);
      return success(finish(draft), draft, []);
    }
    case 'movePage': {
      if (typeof command.id !== 'string') return fail('editor.invalid-command', '/id');
      const page = document.pages.find((entry) => entry.id === command.id);
      if (page === undefined) return fail('editor.unknown-page');
      // The index is into the list after the page is removed.
      if (!isIndex(command.index, document.pages.length - 1)) return fail('editor.invalid-index');
      const draft = new Draft(document);
      const rest = document.pages.filter((entry) => entry !== page);
      draft.setPages(inserted(rest, command.index, [page]));
      return success(finish(draft), draft, []);
    }
    default:
      return fail('editor.invalid-command', '/type');
  }
}

/**
 * The refit a gesture defers to its commit (section 4.2): groups whose children changed placement
 * between the gesture's `base` and `current` refit, innermost first.
 */
export function refitGesture(
  base: DocumentV8,
  current: DocumentV8,
  touched: Iterable<string>,
  custom: CustomRules = NO_CUSTOM,
  expansions?: ExpansionCache,
  /** V-34 section 4.3: the gesture's placement targets and the text layouter. */
  marks: Readonly<{
    placed?: Iterable<string>;
    indexed?: ReadonlyMap<string, boolean>;
    layout?: TextLayouter | undefined;
  }> = {},
): EditResult {
  const cache = expansions ?? commandExpansions((node) => custom.check(node), marks.layout);
  const draft = new Draft(current);
  draft.adopt(touched);
  const document = draft.finish((node) => custom.check(node), {
    refit: true,
    expansions: cache,
    placementBase: base,
    placed: marks.placed,
    indexed: marks.indexed,
    layout: marks.layout,
  });
  if ('ok' in document) return document;
  // The refit can change a group inside a source, so the expansions are checked again.
  const expansion = expansionFailure(document, cache, {
    base: current,
    touched: draft.touched,
  });
  if (expansion !== null) return expansion;
  return { ok: true, document, touched: [...draft.touched], created: [] };
}

type ResizeFrames = readonly Readonly<{ id: string; frame: Frame }>[];

/**
 * Package-internal gesture edits for the built-in tools, for placements no public command
 * expresses (M1 contract, section 4.4 and 7): `map` resizes a multi-selection by a page-space
 * scale, each node mapped from its pre-gesture state as in a group resize; `line` moves the
 * endpoints of a line to page points; `resize` is `setFrames` by a handle, which scales the axes
 * `scaled`; `mirror` is a resize dragged past the opposite side: the
 * editor applies `frames` as a `setFrames` update, then each node's content returns to its
 * pre-gesture state and is mirrored along the flipped own axes (`mirrorContent`), so updates do
 * not compound; both land as one update. The editor applies `resize` and the frames of `mirror`.
 */
export type GestureEdit =
  | Readonly<{ kind: 'map'; ids: readonly string[]; map: ScaleMap }>
  | Readonly<{ kind: 'resize'; frames: ResizeFrames; scaled: ScaledAxes }>
  | Readonly<{
      kind: 'mirror';
      frames: ResizeFrames;
      x: boolean;
      y: boolean;
      scaled: ScaledAxes;
    }>
  | Readonly<{ kind: 'line'; id: string; start: PagePoint; end: PagePoint }>;

/**
 * Applies a gesture edit to `document`, of a gesture whose pre-gesture document is `base`. A
 * `map` applies to `base` instead, so it discards the gesture's earlier updates (V-111); for a
 * `mirror` the editor passes the pre-gesture document with the resize's frames set (V-113).
 * Groups do not refit (that happens at commit, section 4.2).
 */
export function applyGestureEdit(
  document: DocumentV8,
  base: DocumentV8,
  edit: Exclude<GestureEdit, { kind: 'resize' }>,
  custom: CustomRules = NO_CUSTOM,
  expansions?: ExpansionCache,
  layout?: TextLayouter,
  starts: GestureOrigin['starts'] = new Map(),
): EditResult {
  // A map starts from the pre-gesture document, so updates do not compound: neither in a mapped
  // subtree nor in what an earlier update's layout pass moved around it, such as the parent of
  // another mapped node (V-111).
  const draft = new Draft(edit.kind === 'map' ? base : document);
  if (edit.kind === 'map') {
    if (edit.ids.some((id) => nodeOf(base, id) === undefined)) {
      return fail('editor.unknown-node');
    }
    for (const id of edit.ids) {
      draft.fromBase.add(id);
      mapNodeInPageSpace(draft, id, edit.map);
    }
    for (const id of edit.ids) markResizedSubtree(draft, base, id);
  } else if (edit.kind === 'mirror') {
    const ids = edit.frames.map((entry) => entry.id);
    if (ids.some((id) => nodeOf(document, id) === undefined)) return fail('editor.unknown-node');
    const baseTree = documentTree(base);
    for (const id of ids) {
      // The content `setFrames` keeps from its node comes back from the pre-gesture node (the
      // same content since V-113, where `document` starts from `base`; kept as a safeguard); a
      // resized container's subtree was already restored by `setFrames`.
      const node = draft.node(id)!;
      const original = baseTree.node(id);
      // V174-E6: a section's box alone follows the handle, and nothing in it is mirrored.
      if (original === undefined || isSection(original)) continue;
      const restored: Record<string, unknown> = { ...node };
      for (const key of CONTENT_KEYS) {
        if (key in original) restored[key] = (original as Record<string, unknown>)[key];
        else delete restored[key];
      }
      draft.set(restored as NodeV8);
      mirrorContent(draft, id, edit.x === true, edit.y === true);
    }
  } else {
    const node = nodeOf(document, edit.id);
    if (node === undefined) return fail('editor.unknown-node');
    if (node.type !== 'line' || !isPoint(edit.start) || !isPoint(edit.end)) {
      return fail('editor.invalid-command');
    }
    // Into the parent's local space, as `createLine` maps them; on a page nothing changes.
    const inverse = invertRigid(spaceOf(draft, node.parent).matrix);
    const onPage = draft.page(node.parent) !== undefined;
    const start = onPage ? edit.start : apply(inverse, edit.start.x, edit.start.y);
    const end = onPage ? edit.end : apply(inverse, edit.end.x, edit.end.y);
    const { frame, unit } = fitPoints([start.x, start.y, end.x, end.y], node.rotation);
    draft.fromBase.add(edit.id);
    draft.set({ ...node, frame, points: [unit[0]!, unit[1]!, unit[2]!, unit[3]!] });
  }
  // Text mapped by a uniform scale refits on every update (M6a contract, section 6.3).
  return success(
    draft.finish((node) => custom.check(node), {
      refit: false,
      expansions: expansions ?? commandExpansions((node) => custom.check(node), layout),
      layout,
      // A mirror follows the update that resized the frame (V78-P2), so it starts from there.
      origin: edit.kind === 'mirror' ? undefined : { document: base, starts, sizes: new Map() },
    }),
    draft,
    [],
  );
}

/** The fields of a node that hold content in its unit box, which a flip mirrors. */
const CONTENT_KEYS = [
  'path',
  'shape',
  'points',
  'cornerRadii',
  'fills',
  'stroke',
  'moreStrokes',
  'flipX',
  'flipY',
] as const;

type CreateCommand = Extract<
  DocumentCommand,
  {
    type:
      | 'createRectangle'
      | 'createEllipse'
      | 'createShape'
      | 'createFrame'
      | 'createSection'
      | 'createLine'
      | 'createPath'
      | 'createCustomNode'
      | 'createInstance'
      | 'createText';
  }
>;

/**
 * Creation (section 4.1): the command's frame or points are in page space and are mapped into
 * the parent's local space. A failed create draws no ID (P5-U2), so `editor.duplicate-id` is the
 * last check here. `createInstance` (M7 contract, section 5.1) checks its `symbol` after the
 * `unknown-*` codes (`editor.not-a-symbol`), the M7-S5 tree depth with the parent's, a reference
 * cycle (`editor.symbol-cycle` at `/symbol`, V122-S2) before the clip depth, and the clip depth through its expansion; its
 * other checks (validity, caps) run on a build with a placeholder ID, and a failure at the new
 * instance has a path relative to it, as every creation failure. `createText` (M6a contract,
 * section 6.1) checks after the model's rules the authored size floor and `editor.no-text-layout`
 * for an auto mode without a port (a text node may sit in a source, section 9, M7-T1), and lays
 * out its auto dimensions in page space with the growth anchor on the given frame before
 * placement.
 */
function create(
  document: DocumentV8,
  command: CreateCommand,
  context: EditContext,
  custom: CustomRules,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  if (command.parent !== undefined && typeof command.parent !== 'string') {
    return fail('editor.invalid-command', '/parent');
  }
  // Interleaved page points of a path or line; frame-based nodes have none.
  let points: number[] | null = null;
  if (command.type === 'createPath') {
    const raw: unknown = command.points;
    if (!Array.isArray(raw) || raw.length < 2) return fail('editor.invalid-command', '/points');
    for (let i = 0; i < raw.length; i += 1) {
      if (typeof raw[i] !== 'number' || !Number.isFinite(raw[i])) {
        return fail('editor.invalid-command', `/points/${i}`);
      }
    }
    points = [...(raw as number[])];
  } else if (command.type === 'createLine') {
    if (!isPoint(command.start)) return fail('editor.invalid-command', '/start');
    if (!isPoint(command.end)) return fail('editor.invalid-command', '/end');
    points = [command.start.x, command.start.y, command.end.x, command.end.y];
  }
  let shape: ShapeRecipe | null = null;
  if (command.type === 'createShape') {
    shape = commandShape(command.shape);
    if (shape === null) return fail('editor.invalid-command', '/shape');
  }
  if (command.type === 'createInstance' && typeof command.symbol !== 'string') {
    return fail('editor.invalid-command', '/symbol');
  }
  const tree = documentTree(document);
  const parent = command.parent ?? context.activePage;
  const onPage = tree.page(parent) !== undefined;
  const owner = tree.node(parent);
  if (!onPage && owner === undefined) return fail('editor.unknown-node');
  let source: SymbolNodeV8 | null = null;
  if (command.type === 'createInstance') {
    let named = nodeOf(document, command.symbol);
    if (named === undefined) return fail('editor.unknown-node');
    // A set stands for its default variant, its first child (V-37 contract, section 4.1).
    if (named.type === 'symbolSet') named = nodeOf(document, named.children[0]);
    if (named?.type !== 'symbol') return fail('editor.not-a-symbol');
    source = named;
  }
  const siblings = childrenOf(tree, parent);
  const index = command.index ?? siblings.length;
  if (!isIndex(index, siblings.length)) return fail('editor.invalid-index');
  const rotation: unknown = command.rotation ?? 0;
  if (typeof rotation !== 'number' || !Number.isFinite(rotation)) {
    return fail('document.invalid-field', '/rotation');
  }
  if (command.type === 'createSection' && rotation !== 0) {
    return fail('editor.invalid-command', '/rotation');
  }

  if (
    'fill' in command &&
    'fills' in command &&
    command.fill !== undefined &&
    command.fills !== undefined
  ) {
    return fail('editor.invalid-command', '/fills');
  }
  if (
    (command.type === 'createRectangle' || command.type === 'createFrame') &&
    command.cornerSmoothing !== undefined &&
    badSmoothing(command)
  ) {
    return fail('editor.invalid-command', '/cornerSmoothing');
  }
  // The node in page space, validated before an ID is drawn; failure paths are relative to it.
  const base = {
    id: PENDING_ID,
    parent: PENDING_ID,
    rotation,
    constraints: START,
    opacity: 1,
    visible: true,
    effects: [],
    blendMode: defaultBlendMode(
      command.type === 'createFrame' || command.type === 'createSection'
        ? 'frame'
        : command.type === 'createInstance'
          ? 'instance'
          : 'leaf',
    ),
  };
  const fitted = points === null ? null : fitPoints(points, normalizeRotation(rotation));
  let candidate: Record<string, unknown>;
  switch (command.type) {
    case 'createRectangle':
      candidate = {
        ...base,
        name: command.name ?? 'Rectangle',
        frame: command.frame,
        type: 'rectangle',
        cornerRadii: command.cornerRadii ?? [0, 0, 0, 0],
        ...createdSmoothing(command),
        fills: createdFills(command, DEFAULT_RECTANGLE_FILL),
        stroke: command.stroke ?? null,
      };
      break;
    case 'createEllipse':
      candidate = {
        ...base,
        name: command.name ?? 'Ellipse',
        frame: command.frame,
        type: 'ellipse',
        fills: createdFills(command, DEFAULT_RECTANGLE_FILL),
        stroke: command.stroke ?? null,
      };
      break;
    case 'createShape':
      candidate = {
        ...base,
        name: command.name ?? (shape!.kind === 'polygon' ? 'Polygon' : 'Ellipse'),
        frame: command.frame,
        type: 'path',
        path: shapePath(shape!),
        shape,
        fills: createdFills(command, DEFAULT_RECTANGLE_FILL),
        stroke: command.stroke ?? null,
      };
      break;
    case 'createFrame':
      candidate = {
        ...base,
        name: command.name ?? 'Frame',
        frame: command.frame,
        type: 'frame',
        children: [],
        fills: createdFills(command, DEFAULT_FRAME_FILL),
        stroke: command.stroke ?? null,
        ...createdSmoothing(command),
      };
      break;
    case 'createSection':
      candidate = {
        ...base,
        name: command.name ?? 'Section',
        frame: command.frame,
        type: 'section',
        children: [],
        fills: command.fills ?? [paintFill(DEFAULT_SECTION_FILL)],
        stroke: command.stroke ?? null,
      };
      break;
    case 'createLine':
      candidate = {
        ...base,
        name: command.name ?? 'Line',
        frame: fitted!.frame,
        type: 'line',
        points: fitted!.unit,
        stroke: command.stroke === undefined ? DEFAULT_PATH_STROKE : command.stroke,
        startArrow: command.startArrow ?? 'none',
        endArrow: command.endArrow ?? 'none',
      };
      break;
    case 'createPath':
      candidate = {
        ...base,
        name: command.name ?? 'Path',
        frame: fitted!.frame,
        type: 'path',
        path: {
          verbs: command.verbs,
          points: fitted!.unit,
          fillRule: command.fillRule ?? 'nonzero',
        },
        fills: createdFills(command, null),
        stroke: command.stroke === undefined ? DEFAULT_PATH_STROKE : command.stroke,
        startArrow: command.startArrow ?? 'none',
        endArrow: command.endArrow ?? 'none',
      };
      break;
    case 'createCustomNode': {
      let data = command.data;
      if (data === undefined) {
        const defaults = custom.defaults(command.customType);
        if ('code' in defaults) return fail(defaults.code, defaults.path);
        data = defaults.data;
      }
      candidate = {
        ...base,
        name: command.name ?? command.customType,
        frame: command.frame,
        type: 'custom',
        customType: command.customType,
        data,
        fills: createdFills(command, null),
        stroke: command.stroke === undefined ? DEFAULT_PATH_STROKE : command.stroke,
      };
      break;
    }
    case 'createText': {
      const link = runLinkFailure(command.runs);
      if (link !== null) return link;
      candidate = {
        ...base,
        name: 'Text',
        frame: command.frame,
        type: 'text',
        runs: command.runs,
        sizing: command.sizing ?? 'autoWidth',
        align: command.align ?? 'left',
        letterSpacing: command.letterSpacing ?? 0,
        lineHeight: command.lineHeight ?? TEXT_LINE_HEIGHT,
        ...(command.lineHeightPx === undefined ? {} : { lineHeightPx: command.lineHeightPx }),
        ...(command.verticalAlign === undefined ? {} : { verticalAlign: command.verticalAlign }),
        ...(command.paragraphs === undefined ? {} : { paragraphs: command.paragraphs }),
        ...(command.paragraphSpacing === undefined
          ? {}
          : { paragraphSpacing: command.paragraphSpacing }),
        ...(command.truncate === undefined ? {} : { truncate: command.truncate }),
        ...(command.maxLines === undefined ? {} : { maxLines: command.maxLines }),
      };
      break;
    }
    case 'createInstance': {
      // By default the source's size, beside its page bounds (section 5.1), on the active page.
      const bounds = boundsOf(document, [source!.id])!;
      candidate = {
        ...base,
        name: source!.name,
        // A given frame, `null` included, is checked by the model's field rules as for others.
        frame:
          command.frame !== undefined
            ? command.frame
            : {
                x: bounds.x + bounds.width + 40,
                y: bounds.y,
                width: source!.frame.width,
                height: source!.frame.height,
              },
        type: 'instance',
        symbol: source!.id,
        textOverrides: {},
        ...hugOf(source!, command.frame),
        // V166-C3: once, at this moment; from then on the instance's lock is its own.
        ...(source!.aspectLock === true ? { aspectLock: true } : {}),
      };
      break;
    }
  }
  let result: ReturnType<typeof validateNode>;
  try {
    result = validateNode(candidate);
  } catch {
    // Only extension `defaults()` can put an exotic value (a throwing getter or proxy) here.
    return fail('document.invalid-custom-data', '/data');
  }
  if (!result.ok) {
    return fail(
      result.code,
      fillPath(
        result.path,
        command.type !== 'createInstance' &&
          command.type !== 'createSection' &&
          command.type !== 'createLine' &&
          command.type !== 'createText' &&
          command.fill !== undefined,
      ),
    );
  }
  if (result.node.type === 'text') {
    const text = textChecks(result.node, context.layout);
    if ('ok' in text) return text;
    result = { ok: true, node: text };
  }
  const depth = onPage ? 0 : treeDepth(tree, parent) + 1;
  // An instance's expanded nodes sit below it by its source's height (M7-S5).
  // Measured only when it closes no cycle, which is reported further down (V122-S2).
  const holder = owner?.type === 'symbol' ? owner.id : holdingSource(tree, parent);
  const cyclic =
    source !== null && holder !== undefined && closesCycle(document, holder, source.id);
  const height = source === null || cyclic ? 0 : sourceHeight(tree, source.id);
  if (depth + height > MAX_TREE_DEPTH) return fail('document.invalid-field', '/parent');
  const rejected = custom.check(deepFreeze(result.node));
  if (rejected !== null) return fail(rejected.code, rejected.path);
  if (!onPage && !isContainer(owner)) return fail('editor.invalid-parent', '/parent');
  // V174-C4: a section sits on a page or in a section only.
  if (command.type === 'createSection' && !isGround(tree, parent)) {
    return fail('editor.invalid-parent', '/parent');
  }
  // A set holds symbols only, and nothing a creating command makes is one (V-37, section 2.1).
  if (owner?.type === 'symbolSet') return fail('editor.invalid-parent', '/parent');
  // Nor does a boolean take, at any depth, what cannot lie in it (V175-E2).
  if (holdsSources(tree, parent) && !isBooleanSource(result.node.type)) {
    return fail('editor.invalid-parent', '/parent');
  }
  if (owner?.type === 'maskGroup' && index === 0 && result.node.type !== 'path') {
    return fail('editor.invalid-mask-source', '/index');
  }
  if (cyclic) return fail('editor.symbol-cycle', '/symbol');
  const clips = childClipDepth(tree, parent);
  if (
    clips > MAX_CLIP_DEPTH ||
    ((result.node.type === 'frame' || result.node.type === 'symbolSet') &&
      clips > MAX_CLIP_CONTAINER_DEPTH) ||
    (source !== null && instanceClipBreaks(clips, sourceClipLevels(tree, source.id)))
  ) {
    return fail('editor.clip-depth', '/parent');
  }
  // Then the isolation count of the new node (MVP M4 contract, section 4.3): a new instance of a
  // translucent source isolates by its effective opacity.
  if (isolationBreaks(tree, result.node, childIsolationCount(tree, parent))) {
    return fail('editor.isolation-depth', '/parent');
  }
  const build = (id: string): EditResult => {
    // Into the parent's local space; on a page nothing changes.
    let placed: NodeV8 = { ...result.node, id, parent };
    if (!onPage) {
      const space = spaceOf(tree, parent);
      const local = normalizeRotation(result.node.rotation - space.rotation);
      if (points !== null) {
        const inverse = invertRigid(space.matrix);
        const mapped: number[] = [];
        for (let i = 0; i + 1 < points.length; i += 2) {
          const p = apply(inverse, points[i]!, points[i + 1]!);
          mapped.push(p.x, p.y);
        }
        const { frame, unit } = fitPoints(mapped, local);
        if (placed.type === 'path') {
          placed = { ...placed, frame, rotation: local, path: { ...placed.path, points: unit } };
        } else if (placed.type === 'line') {
          placed = {
            ...placed,
            frame,
            rotation: local,
            points: [unit[0]!, unit[1]!, unit[2]!, unit[3]!],
          };
        }
      } else {
        placed = {
          ...placed,
          ...relocate(placed.frame, placed.rotation, IDENTITY, 0, space.matrix, space.rotation),
        };
      }
      const mapped = validateNode(placed);
      if (!mapped.ok) return fail(mapped.code, mapped.path);
      placed = mapped.node;
    }
    const draft = new Draft(document);
    draft.setChecked(placed, true);
    draft.setChildren(parent, inserted(siblings, index, [id]));
    return success(finish(draft), draft, [id], [id]);
  };
  // A node created inside a source changes every instance of it, and a new instance adds an
  // expansion, so the expansion checks run on a build with a placeholder ID first, and a failed
  // command draws no ID (M7 section 5.5).
  if (holder !== undefined || source !== null) {
    const placeholder = placeholderIds(document, 1)[0]!;
    const trial = build(placeholder);
    if (!trial.ok) return relativeToNew(trial, nodePath(placeholder));
  }
  const id = freshId(document, context.ids);
  if (id === null) return fail('editor.duplicate-id');
  return build(id);
}

/** The keys of `setStyle`'s `style` and of a stroke patch (MVP M4 contract, section 4.2). */
const STYLE_KEYS = [
  'fill',
  'fills',
  'stroke',
  'strokes',
  'opacity',
  'cornerRadii',
  'cornerSmoothing',
  'blendMode',
  'clipContent',
];
/** V174-K3: the ones of a frame that a section cannot hold. */
const NOT_ON_SECTIONS = ['opacity', 'cornerRadii', 'cornerSmoothing', 'blendMode', 'clipContent'];
export const STROKE_KEYS: readonly string[] = [
  'color',
  'width',
  'cap',
  'join',
  'miterLimit',
  'dash',
  'align',
  'sides',
];

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The node field a key of `setStyle` writes; `strokes` is the list of V86-E2. */
const styleProp = (key: string) => (key === 'strokes' ? 'stroke' : key);

/** The path of what makes `value` no list of strokes, its fields aside, or null (V86-E2). */
function badStrokes(value: unknown): string | null {
  if (!Array.isArray(value) || value.length > MAX_STROKES) return '/strokes';
  const index = value.findIndex((entry) => !isPlainRecord(entry));
  return index < 0 ? null : `/strokes/${index}`;
}

/** A failure path of a node built from `strokes`, as the caller wrote it. */
function strokesPath(path: string | undefined, fromStrokes: boolean): string | undefined {
  if (!fromStrokes || path === undefined) return path;
  if (/^\/stroke(\/|$)/.test(path)) return path.replace('/stroke', '/strokes/0');
  return path.replace(/^\/moreStrokes\/(\d+)/, (_, i: string) => `/strokes/${Number(i) + 1}`);
}

/**
 * `setStyle` (MVP M4 contract, section 4.2): `ids` a non-empty list of distinct strings, each a
 * node of the active page at any depth; `style` an object with at least one of `fill`, `stroke`,
 * `strokes`, `opacity` and `cornerRadii`, each applying to at least one listed node (`PROPS`); a stroke
 * patch an object with known keys or `null`. Each node with a changed value is merged and
 * validated in `ids` order, then the document's checks run as for every command (`success`:
 * the isolation count, the expansions and caps). With no value changed the base document is
 * returned, which the editor records as no step.
 */
function setStyle(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'setStyle' }>,
  context: EditContext,
  custom: CustomRules,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  const tree = documentTree(document);
  if (
    ids.some((id) => nodeOf(document, id) === undefined || pageOf(tree, id) !== context.activePage)
  ) {
    return fail('editor.unknown-node');
  }
  const style: unknown = command.style;
  if (!isPlainRecord(style) || Object.keys(style).length === 0) {
    return fail('editor.invalid-command', '/style');
  }
  const keys = Object.keys(style);
  for (const key of keys) {
    if (!STYLE_KEYS.includes(key)) return fail('editor.invalid-command', pointerTo('/style', key));
  }
  if (keys.some((key) => NOT_ON_SECTIONS.includes(key))) {
    const refused = refusedSection(document, ids);
    if (refused !== null) return refused;
  }
  const nodes = ids.map((id) => document.nodes[id]!);
  for (const key of keys) {
    if (!nodes.some((node) => PROPS[node.type].includes(styleProp(key)))) {
      return fail('editor.invalid-command', `/style/${key}`);
    }
  }
  if (keys.includes('fill') && keys.includes('fills')) {
    return fail('editor.invalid-command', '/style/fills');
  }
  if (keys.includes('stroke') && keys.includes('strokes')) {
    return fail('editor.invalid-command', '/style/strokes');
  }
  if (badSmoothing(style)) return fail('editor.invalid-command', '/style/cornerSmoothing');
  // V35-C1: `passThrough` applies to containers only, and is skipped on leaves.
  const passThrough = style.blendMode === 'passThrough';
  if (passThrough && !nodes.some((node) => defaultBlendMode(node.type) === 'passThrough')) {
    return fail('editor.invalid-command', '/style/blendMode');
  }
  const patch = style.stroke;
  if (patch !== undefined && patch !== null) {
    if (!isPlainRecord(patch)) return fail('editor.invalid-command', '/style/stroke');
    for (const key of Object.keys(patch)) {
      if (!STROKE_KEYS.includes(key)) {
        return fail('editor.invalid-command', pointerTo('/style/stroke', key));
      }
    }
    const bad = badSides(patch);
    if (bad !== null) return fail('editor.invalid-command', `/style/stroke${bad}`);
  }
  const changed: NodeV8[] = [];
  for (const node of nodes) {
    const props: Record<string, unknown> = {};
    for (const key of keys) {
      if (!PROPS[node.type].includes(styleProp(key))) continue;
      if (key === 'blendMode' && passThrough && defaultBlendMode(node.type) !== 'passThrough') {
        continue;
      }
      if (key === 'strokes') {
        const bad = badStrokes(style.strokes);
        if (bad !== null) return fail('document.invalid-field', nodePath(node.id, bad));
        const [stroke = null, ...moreStrokes] = style.strokes as readonly unknown[];
        Object.assign(props, { stroke, moreStrokes });
        continue;
      }
      if (key === 'stroke' && patch === null) {
        Object.assign(props, { stroke: null, moreStrokes: [] });
        continue;
      }
      if (key !== 'stroke') {
        props[key] = style[key];
        continue;
      }
      const own = (node as { stroke: Stroke | null }).stroke;
      props.stroke = patchedStroke(
        own ?? defaultStroke(node.type),
        patch as Record<string, unknown>,
      );
    }
    if (Object.keys(props).length === 0) continue;
    const merged = withFills(props, '/style');
    if ('ok' in merged) return merged as Failure;
    const result = validateNode(withoutZeroSmoothing({ ...node, ...merged }));
    if (!result.ok) {
      return fail(
        result.code,
        nodePath(
          node.id,
          strokesPath(fillPath(result.path, 'fill' in props), keys.includes('strokes')),
        ),
      );
    }
    const rejected = custom.check(deepFreeze(result.node));
    if (rejected !== null) return fail(rejected.code, nodePath(node.id, rejected.path));
    const next = result.node as Record<string, unknown>;
    const before = node as Record<string, unknown>;
    if (
      Object.keys(merged).every((key) => JSON.stringify(next[key]) === JSON.stringify(before[key]))
    ) {
      continue;
    }
    changed.push(result.node);
  }
  if (changed.length === 0) return { ok: true, document, touched: [], created: [] };
  const draft = new Draft(document);
  for (const node of changed) draft.setChecked(node, true);
  return success(finish(draft), draft, []);
}

/**
 * V-31 contract, V31-E4: `locked` and `visible` on nodes of the active page in one transaction.
 * `locked: false` removes the key (V31-S1); a change of no value records no step.
 */
function setLayerState(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'setLayerState' }>,
  context: EditContext,
  custom: CustomRules,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  const { locked, visible } = command as { locked?: unknown; visible?: unknown };
  if (locked === undefined && visible === undefined) return fail('editor.invalid-command', '');
  if (locked !== undefined && typeof locked !== 'boolean') {
    return fail('editor.invalid-command', '/locked');
  }
  if (visible !== undefined && typeof visible !== 'boolean') {
    return fail('editor.invalid-command', '/visible');
  }
  const tree = documentTree(document);
  if (
    ids.some((id) => nodeOf(document, id) === undefined || pageOf(tree, id) !== context.activePage)
  ) {
    return fail('editor.unknown-node');
  }
  const changed: NodeV8[] = [];
  for (const id of ids) {
    const node = document.nodes[id]!;
    const lock = locked === undefined ? node.locked === true : locked;
    const show = visible === undefined ? node.visible : visible;
    if (lock === (node.locked === true) && show === node.visible) continue;
    const rest: Record<string, unknown> = { ...node, visible: show };
    delete rest.locked;
    const next = deepFreeze((lock ? { ...rest, locked: true } : rest) as NodeV8);
    // As `setNodeProps`: a custom node's extension may refuse the change.
    const rejected = custom.check(next);
    if (rejected !== null) return fail(rejected.code, nodePath(id, rejected.path));
    changed.push(next);
  }
  if (changed.length === 0) return { ok: true, document, touched: [], created: [] };
  const draft = new Draft(document);
  for (const node of changed) draft.setChecked(node, true);
  return success(finish(draft), draft, []);
}

/** A JSON Pointer to `key` below `prefix`. */
export function pointerTo(prefix: string, key: string): string {
  return `${prefix}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
}

/**
 * The `createText` checks after the model's rules (M6a contract, section 6.1): the authored size
 * floor at `/runs/<k>/size`, then `editor.no-text-layout` for an auto mode without a port; a text
 * node may be created inside a source (section 9, M7-T1). On success the node in page space with
 * its auto dimensions laid out, the
 * growth anchor `(x + a·width, y)` of the given frame kept (section 6.2).
 */
function textChecks(node: TextNodeV8, layout: TextLayouter | undefined): TextNodeV8 | Failure {
  const small = node.runs.findIndex((run) => run.size < MIN_AUTHORED_TEXT_SIZE);
  if (small >= 0) return fail('editor.invalid-command', `/runs/${small}/size`);
  if (isAuto(node) && layout === undefined) return fail('editor.no-text-layout');
  if (layout === undefined || !isAuto(node)) return node;
  const frame = refitFrame(node, layout(node));
  if (frame === node.frame) return node;
  const laid = validateNode({ ...node, frame });
  return laid.ok ? (laid.node as TextNodeV8) : fail(laid.code, laid.path);
}

/**
 * `createSymbol` (M7 contract, section 5.1): sibling nodes of the active page, checked as
 * `groupNodes` checks them (`ids` shape, `editor.unknown-node`, `editor.not-siblings`). One
 * `frame` becomes a `symbol` in place (same ID, fields and children); otherwise a new `symbol`
 * wraps the nodes as `groupNodes` does, named `Component` (V145-W2), with fill and stroke null. A source
 * that would hold or sit in a source fails with `editor.nested-symbol` (section 5.3).
 */
function createSymbol(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'createSymbol' }>,
  context: EditContext,
  expansions: ExpansionCache,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null) return fail('editor.invalid-command', '/ids');
  const tree = documentTree(document);
  if (
    ids.some((id) => nodeOf(document, id) === undefined || pageOf(tree, id) !== context.activePage)
  ) {
    return fail('editor.unknown-node');
  }
  const owner = ids.length === 0 ? undefined : document.nodes[ids[0]!]!.parent;
  if (owner === undefined || ids.some((member) => document.nodes[member]!.parent !== owner)) {
    return fail('editor.not-siblings');
  }
  const misplaced = misplacedSection(document, ids);
  if (misplaced !== null) return misplaced;
  const only = document.nodes[ids[0]!]!;
  if (ids.length === 1 && only.type === 'frame') {
    const draft = new Draft(document);
    // V125-C2: with its auto layout, its hug axes and its size limits.
    draft.set({ ...only, type: 'symbol' });
    const result = success(finish(draft), draft, []);
    return result.ok ? { ...result, ids: [only.id] } : result;
  }
  return wrapSiblings(document, 'symbol', ids, owner, context, expansions, finish);
}

/** `booleanNodes` (V129-E1): a new boolean around the inputs, as `groupNodes` makes a group. */
function createBoolean(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'booleanNodes' }>,
  context: EditContext,
  custom: CustomRules,
  expansions: ExpansionCache,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const inputs = booleanInputs(document, command, custom);
  if (!inputs.ok) return inputs;
  const { ids, owner } = inputs;
  const donor = paintDonor(document, owner, ids, custom);
  return wrapSiblings(document, command.op, ids, owner, context, expansions, finish, donor);
}

/** `groupNodes` (section 4.3). */
function group(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'groupNodes' }>,
  context: EditContext,
  expansions: ExpansionCache,
  finish: (draft: Draft) => DocumentV8 | Failure,
  /** V-34 section 5, rule 2: wrap the nodes in a new auto-layout frame instead. */
  wrap = false,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null) return fail('editor.invalid-command', '/ids');
  if (!['group', 'maskGroup', 'frame', 'section'].includes(command.kind)) {
    return fail('editor.invalid-command', '/kind');
  }
  if (ids.some((id) => nodeOf(document, id) === undefined)) return fail('editor.unknown-node');
  const owner = ids.length === 0 ? undefined : document.nodes[ids[0]!]!.parent;
  if (owner === undefined || ids.some((member) => document.nodes[member]!.parent !== owner)) {
    return fail('editor.not-siblings');
  }
  if (command.kind === 'section') {
    // V174-C2: around siblings on a ground, sections too.
    return isGround(documentTree(document), owner)
      ? wrapSiblings(document, 'section', ids, owner, context, expansions, finish)
      : fail('editor.invalid-parent', '/parent');
  }
  const misplaced = misplacedSection(document, ids);
  if (misplaced !== null) return misplaced;
  // A group never sits directly in a set (V-37 contract, section 2.1).
  if (document.nodes[owner]?.type === 'symbolSet') return fail('editor.invalid-parent', '/parent');
  const kind = wrap ? 'autoLayoutFrame' : command.kind;
  return wrapSiblings(document, kind, ids, owner, context, expansions, finish);
}

/** What `buildGroup` puts around nodes: a container, or a boolean by its operation. */
type WrapKind =
  'group' | 'maskGroup' | 'frame' | 'section' | 'symbol' | 'autoLayoutFrame' | BooleanOp;

/** Wraps the children `ids` of `owner` in a new container of `kind`. */
function wrapSiblings(
  document: DocumentV8,
  kind: WrapKind,
  ids: readonly string[],
  owner: string,
  context: EditContext,
  expansions: ExpansionCache,
  finish: (draft: Draft) => DocumentV8 | Failure,
  /** The donor of a boolean's paints (V175-P1). */
  donor: PaintDonor | null = null,
): EditResult {
  // Every check runs with a placeholder ID first, so a failed command draws no ID; the result
  // does not depend on the ID, so the build with the drawn one passes too.
  const placeholder = placeholderId(document);
  const trial = buildGroup(
    document,
    kind,
    ids,
    owner,
    placeholder,
    expansions,
    context.booleans,
    finish,
    donor,
  );
  if (!trial.ok) return relativeToNew(trial, nodePath(placeholder));
  const id = freshId(document, context.ids);
  if (id === null) return fail('editor.duplicate-id');
  return buildGroup(document, kind, ids, owner, id, expansions, context.booleans, finish, donor);
}

/** A failure inside the new container is reported relative to it, as for creation commands. */
function relativeToNew(failure: Failure, prefix: string): Failure {
  const path = failure.path;
  if (path === undefined || (path !== prefix && !path.startsWith(`${prefix}/`))) return failure;
  return fail(failure.code, path.slice(prefix.length) || undefined);
}

/** An ID that no page or node of `document` has, for checks that run before the ID is drawn. */
function placeholderId(document: DocumentV8): string {
  let id = PENDING_ID;
  for (
    let n = 1;
    document.pages.some((page) => page.id === id) || Object.hasOwn(document.nodes, id);
    n += 1
  ) {
    id = `${PENDING_ID}-${n}`;
  }
  return id;
}

function buildGroup(
  document: DocumentV8,
  kind: WrapKind,
  ids: readonly string[],
  owner: string,
  id: string,
  expansions: ExpansionCache,
  booleans: BooleanResults | undefined,
  finish: (draft: Draft) => DocumentV8 | Failure,
  donor: PaintDonor | null,
): EditResult {
  const siblings = childrenOf(documentTree(document), owner);
  const members = siblings.filter((child) => ids.includes(child));
  const nodes = members.map((member) => document.nodes[member]!);
  // The new container's frame is the bounds of their rotated frames, rotation 0; a source,
  // which clips its content, takes their visual bounds instead, strokes and arrowheads included
  // (M7 contract, section 5.1, from the M7-U6 hands-on check).
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    const b =
      kind === 'symbol' ? visualBounds(document, node, expansions, booleans) : rotatedBounds(node);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  if (kind === 'section') {
    // V174-C2: a margin around the page bounds, which a ground's space only moves.
    const [, , , , x, y] = spaceOf(documentTree(document), owner).matrix;
    const b = boundsOf(document, members, booleans)!;
    minX = b.x - SECTION_MARGIN - x;
    minY = b.y - SECTION_MARGIN - y;
    maxX = minX + b.width + 2 * SECTION_MARGIN;
    maxY = minY + b.height + 2 * SECTION_MARGIN;
  }
  const shared = {
    id,
    parent: owner,
    frame: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
    rotation: 0,
    constraints: START,
    opacity: 1,
    visible: true,
    children: members,
    effects: [],
    blendMode: 'passThrough' as const,
  };
  let container: NodeV8;
  switch (kind) {
    case 'symbol':
      // A source wraps the nodes as a group does, with no fill or stroke (M7 contract, 5.1).
      container = { ...shared, name: 'Component', type: 'symbol', fills: [], stroke: null };
      break;
    case 'autoLayoutFrame':
      container = { ...shared, name: 'Frame', type: 'frame', fills: [], stroke: null };
      break;
    case 'frame':
      // V94-E1: it does not clip, so the strokes and shadows of its members stay.
      container = {
        ...shared,
        name: 'Frame',
        type: 'frame',
        fills: [],
        stroke: null,
        clipContent: false,
      };
      break;
    case 'section':
      container = {
        ...shared,
        name: 'Section',
        type: 'section',
        fills: [paintFill(DEFAULT_SECTION_FILL)],
        stroke: null,
      };
      break;
    case 'group':
      container = { ...shared, name: 'Group', type: 'group' };
      break;
    case 'maskGroup':
      container = { ...shared, name: 'Mask group', type: 'maskGroup' };
      break;
    default: {
      const { frame } = shared;
      container = booleanContainer(kind, nodes[0]!, donor, {
        id,
        parent: owner,
        frame,
        children: members,
      });
    }
  }
  if (kind === 'autoLayoutFrame') {
    // V-34 section 5, rule 2: the inferred layout with padding 0, members re-sorted.
    const boxes = nodes.map((node) => {
      const b = rotatedBounds(node);
      return { ...b, x: b.x - minX, y: b.y - minY };
    });
    const { layout, order } = inferAutoLayout(boxes, maxX - minX, maxY - minY, true);
    container = withSizing(
      {
        ...container,
        children: order.map((i) => members[i]!),
        autoLayout: layout,
      } as unknown as NodeV8,
      hugSizing(container),
    );
  }
  const draft = new Draft(document);
  // V78-E4: the container takes the members' place, out of the flow when they all are.
  draft.set(withPosition(container, nodes.every(isAbsolute)));
  for (const node of nodes) {
    draft.set({
      ...withPosition(node, false),
      parent: id,
      frame: { ...node.frame, x: node.frame.x - minX, y: node.frame.y - minY },
    });
  }
  // The container takes the place of the topmost member in paint order.
  const top = siblings.indexOf(members[members.length - 1]!) - (members.length - 1);
  draft.setChildren(
    owner,
    inserted(
      siblings.filter((child) => !ids.includes(child)),
      top,
      [id],
    ),
  );
  const deep = treeDepthViolation(draft, [id]);
  if (deep !== null) return fail('document.invalid-field', nodePath(deep, '/parent'));
  return success(finish(draft), draft, [id], [id]);
}

/** `moveNodes` (section 4.3): reparenting within one page, keeping page placement. */
function move(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'moveNodes' }>,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  if (typeof command.parent !== 'string') return fail('editor.invalid-command', '/parent');
  if (ids.some((id) => nodeOf(document, id) === undefined)) return fail('editor.unknown-node');
  const order: unknown = command.order;
  if (order !== undefined && order !== 'drop' && order !== 'index') {
    return fail('editor.invalid-command', '/order');
  }
  const tree = documentTree(document);
  const target = command.parent;
  const targetPage = tree.page(target) !== undefined ? target : pageOf(tree, target);
  if (targetPage === undefined) return fail('editor.unknown-node');
  const listed = new Set(ids);
  const roots = ids.filter((id) => !ancestors(tree, id).some((node) => listed.has(node.id)));
  const remaining = childrenOf(tree, target).filter((child) => !roots.includes(child));
  if (!isIndex(command.index, remaining.length)) return fail('editor.invalid-index');
  const targetNode = tree.node(target);
  if (
    (targetNode !== undefined && !isContainer(targetNode)) ||
    // V174-C4: a section sits on a page or in a section only.
    (!isGround(tree, target) && roots.some((id) => isSection(document.nodes[id]))) ||
    (targetNode?.type === 'symbolSet' &&
      roots.some((id) => document.nodes[id]!.type !== 'symbol')) ||
    (holdsSources(tree, target) && roots.some((id) => unfitSource(tree, id) !== undefined)) ||
    roots.some(
      (id) => id === target || isAncestor(tree, id, target) || pageOf(tree, id) !== targetPage,
    )
  ) {
    return fail('editor.invalid-parent', '/parent');
  }
  // The moved nodes keep their document pre-order.
  const position = new Map(
    document.pages
      .find((page) => page.id === targetPage)!
      .children.flatMap((child) => subtree(tree, child))
      .map((id, at) => [id, at] as const),
  );
  roots.sort((a, b) => position.get(a)! - position.get(b)!);
  const to = spaceOf(tree, target);
  const draft = new Draft(document);
  for (const id of roots) draft.keepIndex(id, order === 'index');
  for (const id of roots) {
    const owner = document.nodes[id]!.parent;
    draft.setChildren(
      owner,
      childrenOf(draft, owner).filter((child) => child !== id),
    );
  }
  for (const id of roots) {
    const node = document.nodes[id]!;
    if (node.parent === target) {
      // A reorder within one parent keeps the node exactly.
      draft.setChecked(node, true);
      continue;
    }
    const from = spaceOf(tree, node.parent);
    const moved = relocate(
      node.frame,
      node.rotation,
      from.matrix,
      from.rotation,
      to.matrix,
      to.rotation,
    );
    draft.set({ ...node, parent: target, ...moved });
  }
  draft.setChildren(target, inserted(childrenOf(draft, target), command.index, roots));
  const deep = treeDepthViolation(draft, roots);
  if (deep !== null) return fail('document.invalid-field', nodePath(deep, '/parent'));
  return success(finish(draft), draft, [], roots);
}

/**
 * `rotateNodes` (MVP M2 contract, section 4.1): each listed node's page rotation `θ` (its parent
 * chain's rotation plus its own) becomes `normalize(θ + angle)`, stored minus the chain's; its
 * frame centre turns by `angle` about the page point `pivot` in page space and maps back into
 * its parent space; its size is kept. Containers turn rigidly (children are parent-local), and
 * group ancestors refit when `context.refit` holds. With one listed node and no `pivot`, the
 * node keeps its stored `x` and `y`. A rotation that changes no node returns the document
 * itself with nothing touched, which the editor records as no step.
 */
function rotateNodes(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'rotateNodes' }>,
  context: EditContext,
  finish: (draft: Draft) => DocumentV8 | Failure,
): EditResult {
  const ids = uniqueIds(command.ids);
  if (ids === null || ids.length === 0) return fail('editor.invalid-command', '/ids');
  const angle: unknown = command.angle;
  if (typeof angle !== 'number' || !Number.isFinite(angle)) {
    return fail('editor.invalid-command', '/angle');
  }
  if (command.pivot !== undefined && !isPoint(command.pivot)) {
    return fail('editor.invalid-command', '/pivot');
  }
  const tree = documentTree(document);
  if (
    ids.some((id) => nodeOf(document, id) === undefined || pageOf(tree, id) !== context.activePage)
  ) {
    return fail('editor.unknown-node');
  }
  const refused = refusedSection(document, ids);
  if (refused !== null) return refused;
  // A listed descendant of a listed node turns with its ancestor (the M1 selection rule).
  const listed = new Set(ids);
  const roots = ids.filter((id) => !ancestors(tree, id).some((node) => listed.has(node.id)));
  const unchanged: EditResult = { ok: true, document, touched: [], created: [] };
  // A whole number of turns changes nothing.
  if (normalizeRotation(angle) === 0) return unchanged;
  const keepPosition = roots.length === 1 && command.pivot === undefined;
  const pivot =
    command.pivot ??
    handleCentre(handleBoxOf(document, context.activePage, roots, context.booleans)!);
  const draft = new Draft(document);
  for (const id of roots) {
    const node = document.nodes[id]!;
    const space = spaceOf(tree, node.parent);
    const rotation = normalizeRotation(
      normalizeRotation(space.rotation + node.rotation + angle) - space.rotation,
    );
    let frame = node.frame;
    if (!keepPosition) {
      const { x, y, width, height } = node.frame;
      const onPage = tree.page(node.parent) !== undefined;
      const centre = onPage
        ? { x: x + width / 2, y: y + height / 2 }
        : apply(space.matrix, x + width / 2, y + height / 2);
      const d = rotate(angle, centre.x - pivot.x, centre.y - pivot.y);
      const turned = { x: pivot.x + d.x, y: pivot.y + d.y };
      const local = onPage ? turned : apply(invertRigid(space.matrix), turned.x, turned.y);
      frame = { x: local.x - width / 2, y: local.y - height / 2, width, height };
    }
    const same = rotation === node.rotation && frame.x === node.frame.x && frame.y === node.frame.y;
    if (!same) draft.set({ ...node, frame, rotation });
  }
  if (draft.touched.size === 0) return unchanged;
  return success(finish(draft), draft, []);
}
