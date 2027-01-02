import {
  normalizeRotation,
  withinLimits,
  type Color,
  type Stroke,
  type DocumentV8,
  type Frame,
  type NodeV8,
  type PathNodeV8,
} from '@vector-studio/model';
import type { Tool, ToolContext } from './editor.js';
import { BooleanResults } from './boolean-result.js';
import { ExpansionCache } from './expansion.js';
import { DEFAULT_PATH_STROKE, DEFAULT_RECTANGLE_FILL } from './edits.js';
import { deepFreeze } from './freeze.js';
import { adoptionOwner, dropAdoption } from './adopt.js';
import {
  IDENTITY,
  apply,
  invertRigid,
  localTransform,
  multiply,
  relocate,
  rotate,
  type Matrix,
} from './geometry.js';
import {
  HANDLES,
  activeHandles,
  handleBoxOf,
  handleCentre,
  handlePoint,
  type Handle,
  type HandleBox,
} from './handles.js';
import {
  anyLocked,
  boundsOf,
  contains,
  deepestHit,
  hitsAt,
  marqueeHits,
  openScopes,
  selectionTarget,
  targetChain,
  type CustomGeometry,
  isLocked,
} from './hit-test.js';
import {
  cropCommand,
  cropHit,
  movedCrop,
  scaledCrop,
  type CropCorner,
  type CropTarget,
} from './image-crop.js';
import {
  gradientCommand,
  gradientHit,
  lineStep,
  movedEnd,
  movedStop,
  movesWhole,
  ringStep,
  type GradientHandle,
  type GradientTarget,
} from './gradient-edit.js';
import {
  cornerDrag,
  cornerHit,
  cornerTarget,
  type CornerIndex,
  type CornerTarget,
} from './corner-handles.js';
import { arcDrag, arcHit, arcTarget, type ArcHandle, type ArcTarget } from './arc-handles.js';
import {
  gapDirection,
  spacingDrag,
  spacingHit,
  spacingSides,
  spacingTarget,
  spacingValue,
  type SpacingRef,
  type SpacingTarget,
} from './spacing-handles.js';
import { isModifierKey } from './keymap.js';
import { canonicalRefs, hasRef, pathTargetAt, segmentParameter } from './path-edit.js';
import { inSegment, outSegment, readAnchorModel } from './paths.js';
import {
  caretAtPoint,
  insideTarget,
  samePending,
  type TextEditSupport,
  type TextEditTarget,
  type TextToolSupport,
} from './text-edit.js';
import { autoLayoutOf, isAbsolute, takesLimits } from './auto-layout.js';
import { resizeInOwnAxes, scaleAbout } from './resize.js';
import { MAX_SCALE_FACTOR, MIN_SCALE_FACTOR } from './scale-command.js';
import type { ScaledAxes } from './text.js';
import {
  SNAP_PX,
  boxOfFrame,
  snapAngle,
  snapBox,
  snapPoint,
  snapSet,
  translateBox,
  type Box,
  type SnapSet,
  type ValueIndex,
} from './snap.js';
import { contentBox, hasInnerContentBox } from './content-box.js';
import { freehandPath, freehandPreview, type PathData } from './freehand.js';
import {
  ancestors,
  childrenOf,
  documentTree,
  groundAt,
  isAncestor,
  isContainer,
  scopeAbove,
  spaceOf,
  isSection,
} from './tree.js';
import type {
  DocumentCommand,
  InputEvent,
  Modifiers,
  PagePoint,
  PathAnchor,
  PathAnchorRef,
  PathEditState,
  Platform,
  SelectionHandles,
  SnapOverlay,
  TextEditPending,
  ToolOverlay,
} from './types.js';

export {
  HANDLES,
  activeHandles,
  handleBoxOf,
  handleCentre,
  handlePoint,
  type Handle,
  type HandleBox,
} from './handles.js';

// P5 tools (plan section 4.4) and the M1 tools (M1 contract, section 7). Tools act only through
// commands and the gesture API. They work on the active page; drawing tools create at its root,
// also over a top-level frame. Move drags convert the page delta into each node's parent space;
// resize follows section 4.4: the P5 box resize for page-root selections with rotation 0, the
// node's own axes for any other single node, and the page-space box mapped node by node (as a
// group resize, from the pre-gesture state) for any other multi-selection. In path edit mode
// (MVP M3 contract, section 5) the select tool picks anchors, handles, segments and the fill of
// the edited path instead, and drags them through the path commands in `replace`. In text edit
// mode (MVP M6b contract, section 4.4) a press inside the edited node's box places the caret and
// drag-selects, with no gesture; a press outside ends edit mode and acts by the M2 rules. The
// text tool (section 3.2) enters a text node or starts a pending one, and is one-shot.

type Pointer = Extract<InputEvent, { kind: 'pointerdown' | 'pointermove' | 'pointerup' }>;

function isMoveOrUp(
  event: InputEvent,
): event is Extract<Pointer, { kind: 'pointermove' | 'pointerup' }> {
  return event.kind === 'pointermove' || event.kind === 'pointerup';
}

/** Pick radius for resize handles and the path tool's first anchor, in screen pixels. */
const HANDLE_RADIUS = 6;
/** V177-T1: a bend acts at most this near to an end of its segment, as a part of the segment. */
const BEND_MARGIN = 0.1;
/** Reach of the rotate zone around each handle-box corner, in screen pixels (M2 section 4.1). */
const ROTATE_RADIUS = 18;
/** The Shift step of the rotate gesture: 15° (M2 contract, section 4.1). */
const ROTATE_STEP = Math.PI / 12;
const CLOSE_RADIUS = 4;
/**
 * V-25 slice 8 follow-up: a pen press that moves less than this many CSS px is a click (a corner
 * anchor). A click's hand jitter made a cubic with handles about 1 px long, which the renderer
 * draws as nothing (fill and stroke), so the path looked empty.
 */
const DRAG_THRESHOLD = 4;

function distance(a: PagePoint, b: PagePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function zoomOf(context: ToolContext): number {
  return context.query({ type: 'viewport' }).zoom;
}

/** Whether snapping applies to an event (M2 contract, section 4.2): on, without Ctrl or Meta. */
function snapsOn(context: ToolContext, modifiers: Modifiers): boolean {
  return context.query({ type: 'snapping' }) && !modifiers.ctrl && !modifiers.meta;
}

/** The snap threshold `SNAP_PX / zoom` in page units, at the current zoom. */
function thresholdOf(context: ToolContext): number {
  return SNAP_PX / zoomOf(context);
}

/**
 * A gesture's candidate set (section 4.2) over the document current at the call, which is the
 * pre-gesture document when called at press; computed on first use, so a click costs nothing.
 * The scope owner is `scope`, by default the session scope at the call (section 5), else the
 * active page.
 */
function lazySnapSet(
  context: ToolContext,
  moving: readonly string[],
  results: BooleanResults | undefined,
  scope: string | null = context.query({ type: 'scope' }),
): () => SnapSet {
  const document = context.query({ type: 'document' });
  const page = context.query({ type: 'activePage' });
  let set: SnapSet | null = null;
  const layoutGrids = context.query({ type: 'layoutGridsVisible' });
  return () => (set ??= snapSet(document, page, scope, moving, { layoutGrids }, results));
}

/** A dragged point (box corner, line end) after snapping, and the overlay to show. */
function snappedPoint(
  context: ToolContext,
  point: PagePoint,
  modifiers: Modifiers,
  candidates: () => SnapSet,
): { point: PagePoint; overlay: SnapOverlay | null } {
  if (!snapsOn(context, modifiers)) return { point, overlay: null };
  const result = snapPoint(candidates(), point, thresholdOf(context));
  if (result.overlay === null) return { point, overlay: null };
  return { point: { x: point.x + result.ox, y: point.y + result.oy }, overlay: result.overlay };
}

function boxOf(a: PagePoint, b: PagePoint): Frame {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** The modifiers that shape a drawn or resized box (V-47 contract): Shift and Alt. */
type BoxModifiers = Readonly<{ shift: boolean; alt: boolean }>;

/** The pointer point and modifiers a box drag last used, repeated when a modifier key changes. */
type LastPointer = Readonly<{ point: PagePoint; modifiers: Modifiers }>;

/** The modifiers of a Shift or Alt key event (V47-K1), else null. */
function boxModifierKey(event: InputEvent): Modifiers | null {
  if (event.kind !== 'keydown' && event.kind !== 'keyup') return null;
  return isModifierKey(event, 'Shift') || isModifierKey(event, 'Alt') ? event.modifiers : null;
}

/** The modifiers a resize works with: with Shift when it is in ratio (V166-G1). */
function resizeModifiers({ inRatio }: { inRatio: boolean }, modifiers: Modifiers): Modifiers {
  return inRatio ? { ...modifiers, shift: true } : modifiers;
}

/** Whether `modifiers` shape the box differently from the pointer event `last`. */
function reshapes(last: LastPointer, modifiers: Modifiers): boolean {
  return last.modifiers.shift !== modifiers.shift || last.modifiers.alt !== modifiers.alt;
}

/**
 * The box of a drawing drag from the press point `a` to the corner `b` (V47-D1): with Shift a
 * square of the larger side, on the side of `b`; with Alt centred on `a`.
 */
function dragBox(a: PagePoint, b: PagePoint, { shift, alt }: BoxModifiers): Frame {
  let end = b;
  if (shift) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    end = { x: a.x + (dx < 0 ? -side : side), y: a.y + (dy < 0 ? -side : side) };
  }
  return boxOf(alt ? { x: 2 * a.x - end.x, y: 2 * a.y - end.y } : a, end);
}

/** The dragged corner of a drawn box: snapped, except with Shift (V47-D2). */
function snappedCorner(
  context: ToolContext,
  point: PagePoint,
  modifiers: Modifiers,
  candidates: () => SnapSet,
): { point: PagePoint; overlay: SnapOverlay | null } {
  if (modifiers.shift) return { point, overlay: null };
  return snappedPoint(context, point, modifiers, candidates);
}

/**
 * The drawing tools' options (V-25): `returnToSelect` (slice 3) hands over to `select` once a
 * node is created, `adoptIntoFrames` (slice 4) creates it in the innermost frame under the press
 * point (`adoptionOwner`). Both default to off, the M2 behaviour.
 */
export type DrawOptions = Readonly<{
  returnToSelect?: boolean;
  adoptIntoFrames?: boolean;
  /** V-25 slice 8: the stroke colour of a new line or path whose first point is `point`. */
  strokeColor?: (document: DocumentV8, page: string, point: PagePoint) => Color | null;
  /** The editor's boolean results, for the boxes a drawing snaps to (V129-B2). */
  results?: BooleanResults;
}>;

const unitChannel = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;

/**
 * The `stroke` a line or path tool creates with (V-25 slice 8): the default path stroke in the
 * host's colour for the first point, or nothing (the command's own default) without a colour, or
 * when the host's function throws or returns something that is not a colour.
 */
function drawStroke(
  context: ToolContext,
  point: PagePoint,
  options: DrawOptions,
): Readonly<{ stroke?: Stroke }> {
  if (options.strokeColor === undefined) return {};
  try {
    const color: unknown = options.strokeColor(
      context.query({ type: 'document' }),
      context.query({ type: 'activePage' }),
      point,
    );
    if (color === null || typeof color !== 'object') return {};
    const { r, g, b, a } = color as Color;
    if (![r, g, b, a].every(unitChannel)) return {};
    return { stroke: { ...DEFAULT_PATH_STROKE, color: { r, g, b, a } } };
  } catch {
    return {};
  }
}

/**
 * Selects the nodes a drawing tool just created and, with `returnToSelect`, sets the tool to
 * `select` (V-25 slice 3): both are session commands, so the creation stays one undo step.
 */
function selectCreated(context: ToolContext, ids: readonly string[], options: DrawOptions): void {
  context.execute({ type: 'setSelection', ids });
  if (options.returnToSelect === true) context.execute({ type: 'setTool', tool: 'select' });
}

/**
 * Where a drawing tool creates at `point` (V-25 slice 4): with `adoptIntoFrames`, the owner from
 * `adoptionOwner` with its page placement, or null for the page (the M2 default, no `parent`).
 * With `ground` it is the nearest ground at or above that owner (V174-C6).
 */
type DrawTarget = Readonly<{ parent: string; matrix: Matrix; toLocal: Matrix; rotation: number }>;

function drawTarget(
  context: ToolContext,
  point: PagePoint,
  options: DrawOptions,
  ground = false,
): DrawTarget | null {
  if (options.adoptIntoFrames !== true) return null;
  const document = context.query({ type: 'document' });
  const page = context.query({ type: 'activePage' });
  const tree = documentTree(document);
  const owner = adoptionOwner(document, page, context.query({ type: 'scope' }), point);
  const parent = ground ? groundAt(tree, owner) : owner;
  if (parent === page) return null;
  const space = spaceOf(tree, parent);
  return {
    parent,
    matrix: space.matrix,
    toLocal: invertRigid(space.matrix),
    rotation: space.rotation,
  };
}

/** What a box tool creates: a command type, or a create command without its frame and placement. */
type BoxCreate =
  | 'createRectangle'
  | 'createEllipse'
  | 'createFrame'
  | 'createSection'
  | Omit<Extract<DocumentCommand, { type: 'createCustomNode' }>, 'frame' | 'rotation' | 'parent'>;

/**
 * V174-C6: takes what lies wholly in the box of the drawn section `id` among its siblings into it,
 * in their order; what is hidden or locked stays.
 */
function takeInto(context: ToolContext, id: string, results: BooleanResults | undefined): void {
  const document = context.query({ type: 'document' });
  const box = boundsOf(document, [id], results)!;
  const ids = childrenOf(documentTree(document), document.nodes[id]!.parent).filter((other) => {
    const node = document.nodes[other]!;
    if (other === id || !node.visible || node.locked === true) return false;
    const bounds = boundsOf(document, [other], results);
    return bounds !== null && contains(box, bounds);
  });
  if (ids.length > 0) context.gesture.update({ type: 'moveNodes', ids, parent: id, index: 0 });
}

/**
 * The rectangle, ellipse, frame and section tools, and the star tool (V-110): a drag from a to b
 * creates the box between them; Shift makes it square and Alt centres it on a (V-47 contract,
 * section 2).
 */
export function createBoxTool(
  create: BoxCreate = 'createRectangle',
  options: DrawOptions = {},
): Tool {
  const made = typeof create === 'string' ? { type: create } : create;
  const section = create === 'createSection';
  let drag: {
    start: PagePoint;
    id: string | null;
    candidates: () => SnapSet;
    target: DrawTarget | null;
    last: LastPointer | null;
  } | null = null;

  /** Updates the box to the dragged corner `point`. */
  function draw(context: ToolContext, point: PagePoint, modifiers: Modifiers): void {
    if (drag === null) return;
    drag.last = { point, modifiers };
    // The dragged corner snaps (section 4.2).
    const end = snappedCorner(context, point, modifiers, drag.candidates);
    if (drag.id !== null || distance(end.point, drag.start) > 0) {
      const target = drag.target;
      if (target === null) {
        const frame = dragBox(drag.start, end.point, modifiers);
        if (drag.id === null) {
          const result = context.gesture.update({ ...made, frame });
          if (result.ok) drag.id = result.ids[0] ?? null;
        } else {
          context.gesture.update({ type: 'setFrames', frames: [{ id: drag.id, frame }] });
        }
      } else {
        // V-25 slice 4: the box is drawn in the owner's axes; it is created from its page
        // placement and then resized in the owner's space (`setFrames` is parent-local).
        const a = apply(target.toLocal, drag.start.x, drag.start.y);
        const b = apply(target.toLocal, end.point.x, end.point.y);
        const local = dragBox(a, b, modifiers);
        if (drag.id === null) {
          const placed = relocate(local, 0, target.matrix, target.rotation, IDENTITY, 0);
          const result = context.gesture.update({
            ...made,
            frame: placed.frame,
            rotation: placed.rotation,
            parent: target.parent,
          });
          if (result.ok) {
            drag.id = result.ids[0] ?? null;
            if (drag.id !== null) {
              context.gesture.update({
                type: 'setFrames',
                frames: [{ id: drag.id, frame: local, rotation: 0 }],
              });
            }
          } else {
            // The owner refused it (clip or tree depth): the page holds it, as without
            // adoption.
            drag.target = null;
            const frame = dragBox(drag.start, end.point, modifiers);
            const page = context.gesture.update({ ...made, frame });
            if (page.ok) drag.id = page.ids[0] ?? null;
          }
        } else {
          context.gesture.update({ type: 'setFrames', frames: [{ id: drag.id, frame: local }] });
        }
      }
      context.snap(end.overlay);
    }
  }

  return {
    input(event, context) {
      const modifiers = boxModifierKey(event);
      if (modifiers !== null) {
        if (drag === null) return false;
        if (drag.last !== null && reshapes(drag.last, modifiers)) {
          draw(context, drag.last.point, modifiers);
        }
        return true;
      }
      if (event.kind === 'keydown') {
        if (event.key === 'Escape' && drag !== null) {
          context.gesture.cancel();
          drag = null;
          return true;
        }
        return false;
      }
      if (event.kind === 'pointerdown') {
        if (drag !== null || !context.gesture.begin()) return false;
        drag = {
          start: event.point,
          id: null,
          candidates: lazySnapSet(context, [], options.results),
          target: drawTarget(context, event.point, options, section),
          last: null,
        };
        return true;
      }
      if (!isMoveOrUp(event) || drag === null) return false;
      // The up point is the drag's end point b, so it updates like a move first.
      draw(context, event.point, event.modifiers);
      if (event.kind === 'pointerup') {
        // A click without movement made no update, so the commit creates nothing.
        const id = drag.id;
        drag = null;
        if (section && id !== null && options.adoptIntoFrames === true) {
          takeInto(context, id, options.results);
        }
        context.gesture.commit();
        if (id !== null) {
          // A section lies outside every scope (V174-E1).
          if (section) context.execute({ type: 'setScope', id: null });
          selectCreated(context, [id], options);
        }
      }
      return true;
    },
    reset() {
      drag = null;
    },
    overlay: () => null,
  };
}

/** The eight 45° directions, exact on the axes. */
const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [Math.SQRT1_2, Math.SQRT1_2],
  [0, 1],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [-1, 0],
  [-Math.SQRT1_2, -Math.SQRT1_2],
  [0, -1],
  [Math.SQRT1_2, -Math.SQRT1_2],
];

/** The drag end, constrained to the nearest 45° step from the start with Shift (same length). */
function lineEnd(start: PagePoint, point: PagePoint, shift: boolean): PagePoint {
  if (!shift) return point;
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return point;
  const step = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  const [ux, uy] = STEPS[step]!;
  return { x: start.x + length * ux, y: start.y + length * uy };
}

/** The line tool: a drag from start to end creates the line; Shift constrains it to 45° steps. */
export function createLineTool(options: DrawOptions = {}): Tool {
  let drag: {
    start: PagePoint;
    id: string | null;
    candidates: () => SnapSet;
    parent: string | null;
    style: ReturnType<typeof drawStroke>;
  } | null = null;
  return {
    input(event, context) {
      if (event.kind === 'keydown') {
        if (event.key === 'Escape' && drag !== null) {
          context.gesture.cancel();
          drag = null;
          return true;
        }
        return false;
      }
      if (event.kind === 'pointerdown') {
        if (drag !== null || !context.gesture.begin()) return false;
        drag = {
          start: event.point,
          id: null,
          candidates: lazySnapSet(context, [], options.results),
          parent: drawTarget(context, event.point, options)?.parent ?? null,
          style: drawStroke(context, event.point, options),
        };
        return true;
      }
      if (!isMoveOrUp(event) || drag === null) return false;
      // The up point is the drag's end, so it updates like a move first. Without Shift the end
      // snaps (section 4.2); the Shift constraint keeps the 45° step instead.
      const snapped = event.modifiers.shift
        ? { point: lineEnd(drag.start, event.point, true), overlay: null }
        : snappedPoint(context, event.point, event.modifiers, drag.candidates);
      const end = snapped.point;
      if (drag.id !== null || distance(end, drag.start) > 0) {
        if (drag.id === null) {
          const result = context.gesture.update({
            type: 'createLine',
            start: drag.start,
            end,
            ...drag.style,
            ...(drag.parent === null ? {} : { parent: drag.parent }),
          });
          if (result.ok) drag.id = result.ids[0] ?? null;
          else if (drag.parent !== null) {
            // The owner refused it (clip or tree depth): the page holds it.
            drag.parent = null;
            const page = context.gesture.update({
              type: 'createLine',
              start: drag.start,
              end,
              ...drag.style,
            });
            if (page.ok) drag.id = page.ids[0] ?? null;
          }
        } else {
          context.gesture.edit({ kind: 'line', id: drag.id, start: drag.start, end });
        }
        context.snap(snapped.overlay);
      }
      if (event.kind === 'pointerup') {
        // A click without movement made no update, so the commit creates nothing.
        const id = drag.id;
        drag = null;
        context.gesture.commit();
        if (id !== null) selectCreated(context, [id], options);
      }
      return true;
    },
    reset() {
      drag = null;
    },
    overlay: () => null,
  };
}

/**
 * The page point `point` clamped into the target's box, so that it passes the select tool's
 * own inside test (`insideTarget` with no margin): clamped in the node's axes into the box
 * shrunk by a relative epsilon, then moved toward the centre while the page round trip of a
 * rotated node still lands it a rounding error outside.
 */
function clampedInto(target: TextEditTarget, point: PagePoint): PagePoint {
  const { width, height } = target;
  const e = 1e-9 * Math.max(1, width, height);
  const local = target.toLocal(point);
  const clamp = (value: number, size: number) => {
    const margin = Math.min(e, size / 2);
    return Math.min(Math.max(value, margin), size - margin);
  };
  let x = clamp(local.x, width);
  let y = clamp(local.y, height);
  let page = target.toPage({ x, y });
  for (let step = 0; step < 64 && !insideTarget(target, page, 0); step += 1) {
    x = (x + width / 2) / 2;
    y = (y + height / 2) / 2;
    page = target.toPage({ x, y });
  }
  return page;
}

/**
 * The text tool (MVP M6b contract, section 3.2). A press on a hittable text node (the deepest
 * hit, at any depth, leaving a scope it is outside of) enters edit mode on it with the caret at
 * the point, then hands the press to the select tool, which edit mode makes active (M6b-Q5 (a)):
 * it places the caret with the point's affinity and starts the selection drag (section 4.4). A
 * hit within the stroke tolerance outside the node's box is handed over clamped into the box,
 * so the select tool never sees it as a press outside. Any other press is a gesture that
 * changes nothing, so the press is held as the box tools hold theirs: Escape or `pointercancel`
 * drops it. It is a click while the raw pointer has moved less than the click threshold
 * `SNAP_PX / zoom` from the press point (section 3.2), else a drag, whose corner snaps
 * (M2 section 4.2). At release a click, or a drag whose snapped box has width 0, makes a pending
 * `autoWidth` node at the press point, and any other drag a pending node of the snapped box at
 * its top-left, `fixed` when at least one line high, else `autoHeight` (V82-R1); the tool
 * becomes `select` there too.
 */
export function createTextTool(
  custom: CustomGeometry,
  expansions: ExpansionCache,
  text: TextToolSupport,
  results: BooleanResults = new BooleanResults({ geometry: custom }),
): Tool {
  let drag: { start: PagePoint; dragging: boolean; candidates: () => SnapSet } | null = null;

  /** The text node hit at `point`, entered at the point; false when nothing was entered. */
  function enter(event: Pointer, context: ToolContext): boolean {
    const document = context.query({ type: 'document' });
    const hit = deepestHit(
      document,
      context.query({ type: 'activePage' }),
      event.point,
      zoomOf(context),
      custom,
      expansions,
      results,
    );
    if (hit === null || document.nodes[hit]?.type !== 'text') return false;
    const target = text.of(hit);
    if (target === null) return false;
    // A press outside the scope leaves it (M2 section 5) before edit mode starts, since a scope
    // change would end edit mode.
    const scope = context.query({ type: 'scope' });
    if (scope !== null && !isAncestor(documentTree(document), scope, hit)) {
      context.execute({ type: 'setScope', id: null });
    }
    const { offset } = caretAtPoint(target, event.point);
    const entered = context.execute({
      type: 'enterTextEdit',
      id: hit,
      anchor: offset,
      focus: offset,
    });
    if (!entered.ok) return false;
    // The select tool is active now; the rest of the press is its selection drag. A hit in the
    // stroke tolerance outside the box goes over clamped into it, so it stays inside.
    const point = insideTarget(target, event.point, 0)
      ? event.point
      : clampedInto(target, event.point);
    context.execute({ type: 'input', event: { ...event, point } });
    return true;
  }

  return {
    input(event, context) {
      if (event.kind === 'keydown') {
        if (event.key === 'Escape' && drag !== null) {
          context.gesture.cancel();
          drag = null;
          return true;
        }
        return false;
      }
      if (event.kind === 'pointerdown') {
        if (drag !== null) return false;
        if (enter(event, context)) return true;
        if (!context.gesture.begin()) return false;
        drag = {
          start: event.point,
          dragging: false,
          candidates: lazySnapSet(context, [], results),
        };
        return true;
      }
      if (!isMoveOrUp(event) || drag === null) return false;
      // Click or drag from the raw movement: once past the threshold the press is a drag.
      if (distance(event.point, drag.start) >= thresholdOf(context)) drag.dragging = true;
      // The up point is the drag's end, so it snaps like a move first.
      const end = drag.dragging
        ? snappedPoint(context, event.point, event.modifiers, drag.candidates)
        : null;
      if (end !== null) context.snap(end.overlay);
      if (event.kind === 'pointerup') {
        const box = end === null ? null : boxOf(drag.start, end.point);
        const start = drag.start;
        drag = null;
        // The gesture made no update, so its commit records nothing and clears the snap.
        context.gesture.commit();
        if (box !== null && box.width > 0) text.startPending({ x: box.x, y: box.y }, box);
        else text.startPending(start, null);
      }
      return true;
    },
    reset() {
      drag = null;
    },
    overlay: () => null,
  };
}

type Anchor = { point: PagePoint; in: PagePoint | null; out: PagePoint | null };

export function createPathTool(options: DrawOptions = {}): Tool {
  let anchors: Anchor[] = [];
  let pressed: Anchor | null = null;
  /** V-105: whether a press that this tool saw is held, also one that placed no anchor. */
  let held = false;

  /** Creates the pending path; false when the create failed (the anchors are kept). */
  function finish(context: ToolContext, closed: boolean): boolean {
    const verbs: ('move' | 'line' | 'cubic' | 'close')[] = ['move'];
    const points = [anchors[0]!.point.x, anchors[0]!.point.y];
    const segment = (from: Anchor, to: Anchor) => {
      if (from.out === null && to.in === null) {
        verbs.push('line');
        points.push(to.point.x, to.point.y);
      } else {
        const c1 = from.out ?? from.point;
        const c2 = to.in ?? to.point;
        verbs.push('cubic');
        points.push(c1.x, c1.y, c2.x, c2.y, to.point.x, to.point.y);
      }
    };
    for (let i = 1; i < anchors.length; i += 1) segment(anchors[i - 1]!, anchors[i]!);
    if (closed) {
      segment(anchors[anchors.length - 1]!, anchors[0]!);
      verbs.push('close');
    }
    // The whole creation is one transaction, sent only now (plan section 4.4); a failed create
    // keeps the anchors.
    // V-25 slice 4: the owner under the first anchor holds the path.
    const parent = drawTarget(context, anchors[0]!.point, options)?.parent;
    // V-25 slice 8: the host's stroke colour for the first anchor (readable on its backdrop).
    const style = drawStroke(context, anchors[0]!.point, options);
    let result = context.execute({
      type: 'createPath',
      verbs,
      points,
      ...style,
      ...(parent === undefined ? {} : { parent }),
    });
    // The owner refused it (clip or tree depth): the page holds it.
    if (!result.ok && parent !== undefined) {
      result = context.execute({ type: 'createPath', verbs, points, ...style });
    }
    if (!result.ok) return false;
    anchors = [];
    pressed = null;
    selectCreated(context, result.ids, options);
    return true;
  }

  return {
    input(event, context) {
      if (event.kind === 'keydown') {
        // Escape and Enter act on pending anchors only, so they are consumed only then (M2-I2).
        if (anchors.length === 0) return false;
        if (event.key === 'Escape') {
          // V-25 slice 8 follow-up 4: Escape ends the path open, as Enter does (Figma); a single
          // anchor makes no path and is dropped, and so are the anchors of a failed create, so
          // Escape always leaves the tool empty.
          if (anchors.length < 2 || !finish(context, false)) {
            anchors = [];
            pressed = null;
          }
          return true;
        }
        if (event.key === 'Enter') {
          if (anchors.length >= 2) finish(context, false);
          return true;
        }
        return false;
      }
      if (event.kind === 'pointerdown') {
        if (pressed !== null) return false;
        held = true;
        const radius = CLOSE_RADIUS / zoomOf(context);
        if (anchors.length >= 2 && distance(event.point, anchors[0]!.point) <= radius) {
          finish(context, true);
          return true;
        }
        // A second press on the last anchor (a double click) adds no anchor; V-25 slice 8 follow-up 4: within
        // DRAG_THRESHOLD CSS px, so a double click's hand jitter adds none either.
        const last = anchors[anchors.length - 1];
        const near = DRAG_THRESHOLD / zoomOf(context);
        if (last !== undefined && distance(event.point, last.point) < near) return false;
        pressed = { point: event.point, in: null, out: null };
        anchors.push(pressed);
        return true;
      }
      if (event.kind === 'doubleclick') {
        // V-25 slice 8 follow-up 4: a double-click ends the path open (Figma); its second press added no
        // anchor (above). A single anchor makes no path and is dropped.
        if (anchors.length === 0 || pressed !== null) return false;
        if (anchors.length >= 2) finish(context, false);
        else anchors = [];
        return true;
      }
      if (event.kind === 'pointermove' && pressed !== null) {
        // Press-and-drag makes a cubic anchor with symmetric handles; with Alt (V-25 slice 8)
        // only the out handle follows, so the curve turns a corner at the anchor.
        const { point } = pressed;
        // Not latched: a drag that comes back within the threshold is a click again, so the pen
        // never makes a handle shorter than DRAG_THRESHOLD.
        const moved = distance(event.point, point) * zoomOf(context) >= DRAG_THRESHOLD;
        pressed.out = moved ? event.point : null;
        if (!event.modifiers.alt || !moved) {
          pressed.in = moved
            ? { x: 2 * point.x - event.point.x, y: 2 * point.y - event.point.y }
            : null;
        }
        return true;
      }
      if (event.kind === 'pointerup') {
        held = false;
        if (pressed === null) return false;
        pressed = null;
        return true;
      }
      return false;
    },
    reset() {
      anchors = [];
      pressed = null;
      held = false;
    },
    // V-105: a cancelled press takes back the anchor it placed, and the anchors before it stay.
    // Without a press the cancel is a reset, as M2 has it (a blur, say).
    cancelPress() {
      if (!held) {
        this.reset();
        return;
      }
      anchors = anchors.filter((anchor) => anchor !== pressed);
      pressed = null;
      held = false;
    },
    overlay(): ToolOverlay | null {
      if (anchors.length === 0) return null;
      const copy = (anchor: Anchor): PathAnchor => ({ ...anchor });
      return deepFreeze({ kind: 'path', anchors: anchors.map(copy) });
    },
  };
}

/**
 * V-40 (contract section 3): the pencil tool. A drag records the pointer samples and shows them,
 * smoothed, as a live polyline path through the gesture; the release replaces it with the fitted
 * cubic path (`freehandPath`), open, or closed when the stroke ends near its start. The stroke is
 * one gesture, so one undo step. A click makes nothing; Escape cancels the stroke.
 */
export function createPencilTool(options: DrawOptions = {}): Tool {
  let drag: {
    samples: PagePoint[];
    parent: string | null;
    style: ReturnType<typeof drawStroke>;
    zoom: number;
    id: string | null;
  } | null = null;

  function show(context: ToolContext, data: PathData | null): void {
    if (drag === null) return;
    if (data === null) {
      if (drag.id !== null) {
        context.gesture.replace([]);
        drag.id = null;
      }
      return;
    }
    const command = (parent: string | null): DocumentCommand => ({
      type: 'createPath',
      name: 'Pencil',
      verbs: data.verbs,
      points: data.points,
      ...drag!.style,
      ...(parent === null ? {} : { parent }),
    });
    let result = context.gesture.replace([command(drag.parent)]);
    if (!result.ok && drag.parent !== null) {
      // The owner refused it (clip or tree depth): the page holds it.
      drag.parent = null;
      result = context.gesture.replace([command(null)]);
    }
    // Refused on the page too: no stale preview stays in the document.
    if (!result.ok) context.gesture.replace([]);
    drag.id = result.ok ? (result.ids[0] ?? null) : null;
  }

  return {
    input(event, context) {
      if (event.kind === 'keydown') {
        if (event.key === 'Escape' && drag !== null) {
          context.gesture.cancel();
          drag = null;
          return true;
        }
        return false;
      }
      if (event.kind === 'pointerdown') {
        if (drag !== null || !context.gesture.begin()) return false;
        drag = {
          samples: [event.point],
          parent: drawTarget(context, event.point, options)?.parent ?? null,
          style: drawStroke(context, event.point, options),
          zoom: zoomOf(context),
          id: null,
        };
        return true;
      }
      if (!isMoveOrUp(event) || drag === null) return false;
      drag.samples.push(event.point);
      if (event.kind === 'pointermove') {
        show(context, freehandPreview(drag.samples, drag.zoom));
        return true;
      }
      show(context, freehandPath(drag.samples, drag.zoom));
      const id = drag.id;
      drag = null;
      // A click made no path, so the commit creates nothing.
      context.gesture.commit();
      if (id !== null) selectCreated(context, [id], options);
      return true;
    },
    reset() {
      drag = null;
    },
    overlay: () => null,
  };
}

/** The polygon tool's side count, read and set by the editor's session (V-40). */
export type PolygonSides = Readonly<{ get(): number; set(sides: number): void }>;

/**
 * V-40 (contract section 4): the polygon tool. A drag from a to b creates a closed regular polygon
 * path that fills the box between them, first vertex at the top, and keeps its number of sides as
 * its `shape` (`createShape`, V-131 contract, T1); Shift makes the box square and Alt centres it
 * on a (V-47 contract, section 2). ArrowUp and ArrowDown during the drag add or remove a side, and
 * the count stays for the next polygon (the session's `polygonSides`). Escape cancels the drag.
 */
export function createPolygonTool(sides: PolygonSides, options: DrawOptions = {}): Tool {
  let drag: {
    start: PagePoint;
    end: PagePoint;
    last: LastPointer | null;
    candidates: () => SnapSet;
    parent: string | null;
    id: string | null;
  } | null = null;

  function show(context: ToolContext): void {
    if (drag === null) return;
    const box = dragBox(drag.start, drag.end, drag.last?.modifiers ?? { shift: false, alt: false });
    if (!(box.width > 0) || !(box.height > 0)) {
      if (drag.id !== null) {
        context.gesture.replace([]);
        drag.id = null;
      }
      return;
    }
    const command = (parent: string | null): DocumentCommand => ({
      type: 'createShape',
      frame: box,
      shape: { kind: 'polygon', sides: sides.get() },
      // A shape like the rectangle and ellipse: their default fill and no stroke.
      fill: DEFAULT_RECTANGLE_FILL,
      stroke: null,
      ...(parent === null ? {} : { parent }),
    });
    let result = context.gesture.replace([command(drag.parent)]);
    if (!result.ok && drag.parent !== null) {
      drag.parent = null;
      result = context.gesture.replace([command(null)]);
    }
    if (!result.ok) context.gesture.replace([]);
    drag.id = result.ok ? (result.ids[0] ?? null) : null;
  }

  /** Updates the polygon to the dragged corner `point`. */
  function dragTo(context: ToolContext, point: PagePoint, modifiers: Modifiers): void {
    if (drag === null) return;
    // The dragged corner snaps (M2 section 4.2), as the box tools' does.
    const end = snappedCorner(context, point, modifiers, drag.candidates);
    drag.end = end.point;
    drag.last = { point, modifiers };
    show(context);
    context.snap(end.overlay);
  }

  return {
    input(event, context) {
      const modifiers = boxModifierKey(event);
      if (modifiers !== null) {
        if (drag === null) return false;
        if (drag.last !== null && reshapes(drag.last, modifiers)) {
          dragTo(context, drag.last.point, modifiers);
        }
        return true;
      }
      if (event.kind === 'keydown') {
        if (drag === null) return false;
        if (event.key === 'Escape') {
          context.gesture.cancel();
          drag = null;
          return true;
        }
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          sides.set(sides.get() + (event.key === 'ArrowUp' ? 1 : -1));
          show(context);
          return true;
        }
        return false;
      }
      if (event.kind === 'pointerdown') {
        if (drag !== null || !context.gesture.begin()) return false;
        drag = {
          start: event.point,
          end: event.point,
          last: null,
          candidates: lazySnapSet(context, [], options.results),
          parent: drawTarget(context, event.point, options)?.parent ?? null,
          id: null,
        };
        return true;
      }
      if (!isMoveOrUp(event) || drag === null) return false;
      dragTo(context, event.point, event.modifiers);
      if (event.kind === 'pointerup') {
        const id = drag.id;
        drag = null;
        // A click without movement made no polygon, so the commit creates nothing.
        context.gesture.commit();
        if (id !== null) selectCreated(context, [id], options);
      }
      return true;
    },
    reset() {
      drag = null;
    },
    overlay: () => null,
  };
}

/** The four corners of the handle box: top-left, top-right, bottom-right, bottom-left. */
const CORNERS: readonly Handle[] = [HANDLES[0], HANDLES[2], HANDLES[4], HANDLES[6]];

/**
 * The page-space centre of a node's frame: the point a one-node rotation turns about (M2
 * section 4.1). For a path it can differ from the handle-box centre, which is its curve's (V-26).
 */
function frameCentre(document: DocumentV8, id: string): PagePoint {
  const node = document.nodes[id]!;
  const space = spaceOf(documentTree(document), node.parent);
  const m = multiply(space.matrix, localTransform(node.frame, node.rotation));
  return apply(m, node.frame.width / 2, node.frame.height / 2);
}

/**
 * A node's page rotation `turn` (its parent chain's rotation `chain` plus its own, not
 * normalized), its stored frame and rotation, as the rotate gesture records them at press.
 */
function singleOf(document: DocumentV8, id: string) {
  const node = document.nodes[id]!;
  const chain = spaceOf(documentTree(document), node.parent).rotation;
  return { turn: chain + node.rotation, chain, frame: node.frame, rotation: node.rotation };
}

/**
 * The `handles` query (M1-U5): the select tool's handle box in page space, so a host draws the
 * handles where the tool picks them, also for nested and rotated nodes.
 */
export function selectionHandles(
  document: DocumentV8,
  page: string,
  selection: readonly string[],
  results?: BooleanResults,
  /** Whether they are the scale tool's, which scales no section (V174-E7). */
  scales = false,
): SelectionHandles | null {
  const box = handleBoxOf(document, page, selection, results);
  if (box === null) return null;
  // The corner handles: top-left, top-right, bottom-right and bottom-left.
  const [tl, , tr, , br, , bl] = HANDLES;
  return deepFreeze({
    corners: [
      handlePoint(box, tl),
      handlePoint(box, tr),
      handlePoint(box, br),
      handlePoint(box, bl),
    ],
    rotation: box.mode === 'single' ? normalizeRotation(box.turn) : 0,
    // V31-E2: a selection with a locked node shows its outline without handles.
    handles:
      anyLocked(document, selection) ||
      (scales && selection.some((id) => isSection(document.nodes[id])))
        ? []
        : activeHandles(box.box).map((handle) => handlePoint(box, handle)),
    content:
      selection.length === 1
        ? contentBox(document.nodes[selection[0]!]!, (id) => document.nodes[id], results)
        : null,
  });
}

type SelectState =
  | { kind: 'idle' }
  | {
      kind: 'move';
      start: PagePoint;
      frames: Map<string, Frame>;
      /** Each node's parent-chain rotation, to turn the page delta into its parent space. */
      turns: Map<string, number>;
      moved: boolean;
      /**
       * The target a click selects; null for a press on empty space inside the handle box
       * (V-27), whose click acts as one on empty canvas: `leaves` then leaves the scope.
       */
      hit: string | null;
      leaves: boolean;
      /**
       * A press on a layer inside a selected one (V95-D1): nothing moves before the pointer is
       * `DRAG_THRESHOLD` away, so a click there still selects that layer.
       */
      slack: boolean;
      /**
       * With `slack`: the session scope lies below a selected node, so the drag leaves it, as a
       * drag by that node's own background does (V95-D2); a click keeps it.
       */
      exits: boolean;
      /** The moving nodes' page-aligned bounds before the gesture, and the snap candidates. */
      bounds: Box | null;
      candidates: () => SnapSet;
    }
  | {
      kind: 'resize';
      start: PagePoint;
      frames: Map<string, Frame>;
      handles: HandleBox;
      handle: Handle;
      moved: boolean;
      /**
       * V-29: the press when it hit an edge between the handles, else null. A release without
       * movement replays it with edges off, so a click there keeps its old meaning.
       */
      edge: Pointer | null;
      /**
       * Whether an update of this gesture flipped an axis: from then on every update mirrors the
       * content from its pre-gesture state, so dragging back unflips it.
       */
      flipped: boolean;
      /**
       * V166-G1: whether a resized node was locked in ratio at the press; every update then runs as
       * with Shift held.
       */
      inRatio: boolean;
      /**
       * The pointer of the last update, with the Shift it worked with; null before the first
       * movement (V47-K1).
       */
      last: LastPointer | null;
      /** The pre-gesture page-aligned bounds when the handle box is page-aligned, else null. */
      bounds: Box | null;
      candidates: () => SnapSet;
    }
  | {
      kind: 'rotate';
      start: PagePoint;
      ids: readonly string[];
      /** The handle-box centre at press. */
      pivot: PagePoint;
      /**
       * For one node: its page rotation at press (the Shift step's base), its parent chain's
       * rotation and its frame; else null.
       */
      single: { turn: number; chain: number; frame: Frame; rotation: number } | null;
      moved: boolean;
      candidates: () => SnapSet;
    }
  | {
      /**
       * An Alt-drag (M2 contract, section 4.3): the press changed nothing; the first movement
       * duplicates `moveSet` and moves the copies, which become the selection.
       */
      kind: 'duplicate';
      start: PagePoint;
      moveSet: readonly string[];
      moved: boolean;
      bounds: Box | null;
      /**
       * The scope the press resolved to (section 5): the session scope when the hit is inside
       * it, else null; `leaves` when the press left the session scope, applied at release, since
       * an Alt press changes nothing.
       */
      scope: string | null;
      leaves: boolean;
      /** The selection before the press, where overlap cycling starts. */
      selection: readonly string[];
      /** A press on empty space inside the handle box (V-27): a click acts as on empty canvas. */
      inBox: boolean;
      /**
       * A press on a container of the whole selection (V-27): a drag keeps the session scope
       * (snapping with it) and `leaves` applies only to a click.
       */
      container: boolean;
      /** As a move's `slack` and `exits` (V95-D3): no copy is made before the threshold. */
      slack: boolean;
      exits: boolean;
      /**
       * The copies' duplicated frames, parent-chain rotations and snap candidates; null before
       * the first movement.
       */
      copies: {
        frames: Map<string, Frame>;
        turns: Map<string, number>;
        candidates: () => SnapSet;
      } | null;
    }
  | { kind: 'marquee'; start: PagePoint; current: PagePoint; additive: boolean }
  /**
   * A selection drag in text edit mode (M6b contract, section 4.4): tool state, not a gesture;
   * each move sets the focus to the point's offset, keeping the live anchor, while node `id`
   * (null for a pending node, then `pending` names it) is still the edited one.
   */
  | { kind: 'textDrag'; id: string | null; pending: TextEditPending | null }
  // Path edit mode (M3 contract, section 5).
  | {
      /** An anchor or segment drag: `movePathAnchors` on `anchors`, the anchor selection. */
      kind: 'anchors';
      start: PagePoint;
      moved: boolean;
      id: string;
      anchors: readonly PathAnchorRef[];
      /** The pressed anchor's page point, which snaps; null for a segment drag. */
      snapFrom: PagePoint | null;
      /** The anchor selection a click without movement leaves. */
      click: readonly PathAnchorRef[];
      candidates: () => SnapSet;
    }
  | {
      /** A drag that bends a segment (V177-T1 to T3): `bendPathSegment` at the press's `t`. */
      kind: 'bend';
      start: PagePoint;
      moved: boolean;
      id: string;
      subpath: number;
      segment: number;
      t: number;
    }
  | {
      /** A handle drag from the handle's page point `from`; `mirror` as inferred at press. */
      kind: 'handle';
      start: PagePoint;
      moved: boolean;
      id: string;
      ref: PathAnchorRef;
      side: 'in' | 'out';
      from: PagePoint;
      mirror: boolean;
    }
  | {
      /** An Alt-drag on an anchor pulling new mirrored handles; an Alt-click retracts them. */
      kind: 'pull';
      start: PagePoint;
      moved: boolean;
      id: string;
      ref: PathAnchorRef;
      side: 'in' | 'out';
      anchor: PagePoint;
    }
  | {
      /**
       * A drag in crop mode (V-83 contract, section 5): of the image, or of its corner `corner`.
       * `target` is the crop at the press, from which every update starts.
       */
      kind: 'crop';
      start: PagePoint;
      moved: boolean;
      target: CropTarget;
      corner: CropCorner | null;
      /** The pointer of the last update; null before the first movement. */
      last: LastPointer | null;
    }
  | {
      /**
       * A drag in gradient edit mode (V-91 contract, section 4). `target` is the gradient at the
       * press, from which every update starts.
       */
      kind: 'gradient';
      start: PagePoint;
      moved: boolean;
      target: GradientTarget;
      handle: GradientHandle;
      /**
       * V133-H6: the turns an angular gradient's stop has been dragged so far, and the pointer they
       * were last counted at.
       */
      ring: { turns: number; at: PagePoint };
      /** The pointer of the last update; null before the first movement. */
      last: LastPointer | null;
    }
  | {
      /**
       * A drag of a corner radius handle (V-107 contract, section 3). `target` is the layer at the
       * press, from which every update starts; `press` is replayed by a click (V107-T4).
       */
      kind: 'corner';
      start: PagePoint;
      moved: boolean;
      target: CornerTarget;
      corner: CornerIndex;
      press: Pointer;
      /** The pointer of the last update; null before the first movement. */
      last: LastPointer | null;
    }
  | {
      /**
       * A drag of an arc handle (V-131 contract, section 9), as a `corner` drag: `target` is the
       * ellipse or arc at the press.
       */
      kind: 'arc';
      start: PagePoint;
      moved: boolean;
      target: ArcTarget;
      handle: ArcHandle;
      press: Pointer;
      /** The pointer of the last update; null before the first movement. */
      last: LastPointer | null;
    }
  | {
      /**
       * A drag of a gap or padding handle (V-148 contract, section 4), as a `corner` drag:
       * `target` is the frame at the press, and `direction` the way a gap handle moves when the
       * gap grows.
       */
      kind: 'spacing';
      start: PagePoint;
      moved: boolean;
      target: SpacingTarget;
      ref: SpacingRef;
      direction: 1 | -1;
      press: Pointer;
      /** The pointer of the last update; null before the first movement. */
      last: LastPointer | null;
    }
  /**
   * A press with the deep key that waits (V93-D2): a release selects the inner node, a drag runs
   * `event` as the press without that key's meaning. Tool state, not a gesture.
   */
  | { kind: 'deep'; event: Pointer; handlesOff: boolean; edgesOff: boolean }
  /** A press that starts no drag (a Shift press on an anchor): later moves are ignored. */
  | { kind: 'held' }
  | {
      /**
       * An anchor marquee from the fill (`canvas` false) or empty canvas; `leaves` when the press
       * was on the page's empty canvas outside the session scope.
       */
      kind: 'anchorMarquee';
      start: PagePoint;
      current: PagePoint;
      additive: boolean;
      canvas: boolean;
      leaves: boolean;
    };

/** Scales `value` about `origin` by `scale` along one axis. */
function scaled(origin: number, value: number, scale: number): number {
  return origin + (value - origin) * scale;
}

/**
 * One axis of a box resize: the box scales about the opposite handle, or with `centred` (Alt)
 * about its centre; an axis of size 0 or an edge handle's other axis is not scaled. Dragging a
 * handle past the fixed point gives a negative scale: the box flips over it and the handle keeps
 * following the pointer.
 */
function axis(fraction: number, origin: number, size: number, delta: number, centred: boolean) {
  if (fraction === 0.5 || size === 0) return { origin, scale: 1 };
  const anchor = origin + (centred ? 0.5 : 1 - fraction) * size;
  const from = origin + fraction * size;
  return { origin: anchor, scale: (from + delta - anchor) / (from - anchor) };
}

/**
 * Both axes of a box resize by the handle-box delta `(dx, dy)` (V-47 contract, section 3). With
 * Shift both scale by the larger magnitude of the axes the handle moves, each keeping its sign;
 * an edge handle's other axis scales by it about its centre.
 */
function resizeAxes(
  box: Frame,
  handle: Handle,
  dx: number,
  dy: number,
  { shift, alt }: BoxModifiers,
) {
  const x = axis(handle[0], box.x, box.width, dx, alt);
  const y = axis(handle[1], box.y, box.height, dy, alt);
  if (!shift) return { x, y };
  const movesX = handle[0] !== 0.5 && box.width > 0;
  const movesY = handle[1] !== 0.5 && box.height > 0;
  const size = Math.max(movesX ? Math.abs(x.scale) : 0, movesY ? Math.abs(y.scale) : 0);
  const uniform = (moves: boolean, own: typeof x, centre: number) =>
    moves
      ? { origin: own.origin, scale: own.scale < 0 ? -size : size }
      : { origin: centre, scale: size };
  return {
    x: uniform(movesX, x, box.x + box.width / 2),
    y: uniform(movesY, y, box.y + box.height / 2),
  };
}

/** The axes that a resize scales, before a limit holds them. */
const scaledAxes = ({ x, y }: ReturnType<typeof resizeAxes>): ScaledAxes => ({
  x: x.scale !== 1,
  y: y.scale !== 1,
});

/** A frame scaled about `(ox, oy)` by signed scales, with sizes at least 0. */
function scaledFrame(frame: Frame, ox: number, sx: number, oy: number, sy: number): Frame {
  const x = scaled(ox, frame.x, sx);
  const y = scaled(oy, frame.y, sy);
  const width = frame.width * sx;
  const height = frame.height * sy;
  return {
    x: width < 0 ? x + width : x,
    y: height < 0 ? y + height : y,
    width: Math.abs(width),
    height: Math.abs(height),
  };
}

/** What the select tool needs of crop mode (V-83 contract, section 5). */
export type ImageCropSupport = Readonly<{
  /** The cropped fill as it is now, or null outside crop mode. */
  target(): CropTarget | null;
  /** Whether a double-click on `node` starts crop mode (V83-T6). */
  accepts(node: NodeV8): boolean;
  /** Begins the gesture of a crop drag, which ends with the mode. */
  begin(): boolean;
}>;

/** What the select tool needs of gradient edit mode (V-91 contract, section 4). */
export type GradientSupport = Readonly<{
  /** The edited gradient as it is now, or null outside the mode. */
  target(): GradientTarget | null;
  /** Begins the gesture of a handle drag, which ends with the mode. */
  begin(): boolean;
}>;

/**
 * The select tool. `expansions` is the editor's expansion cache, which hit testing shares with
 * the projector (MVP M7 contract, M7-X4); by default the tool has its own.
 */
export function createSelectTool(
  custom: CustomGeometry,
  expansions: ExpansionCache = new ExpansionCache(),
  text: TextEditSupport | null = null,
  /** V-25 slice 4: a finished move drops its nodes into the frame under the pointer. */
  adoptIntoFrames = false,
  crop: ImageCropSupport | null = null,
  gradient: GradientSupport | null = null,
  platform: Platform = 'other',
  /**
   * V-108 contract, section 3: the scale tool. A handle drag scales the selection with
   * `scaleNodes`' rules, and a double click starts no text, path or crop editing.
   */
  scales = false,
  /** The editor's boolean results (V129-R4). */
  results: BooleanResults = new BooleanResults({ geometry: custom }),
): Tool {
  let state: SelectState = { kind: 'idle' };

  function framesOf(context: ToolContext, ids: readonly string[]): Map<string, Frame> {
    const document = context.query({ type: 'document' });
    return new Map(ids.map((id) => [id, document.nodes[id]!.frame]));
  }

  function handlesOf(context: ToolContext, selection: readonly string[]): HandleBox | null {
    return handleBoxOf(
      context.query({ type: 'document' }),
      context.query({ type: 'activePage' }),
      selection,
      results,
    );
  }

  /** Whether `point` is strictly inside the handle box. */
  function insideHandles(handles: HandleBox, point: PagePoint): boolean {
    const local =
      handles.mode === 'single' ? apply(invertRigid(handles.matrix), point.x, point.y) : point;
    const { box } = handles;
    return (
      local.x > box.x &&
      local.x < box.x + box.width &&
      local.y > box.y &&
      local.y < box.y + box.height
    );
  }

  /**
   * Whether `point` is in a rotate zone (M2 contract, section 4.1): strictly outside the handle
   * box in the box's own axes, and within `18 / zoom` page units of one of its four corners.
   */
  function inRotateZone(handles: HandleBox, point: PagePoint, zoom: number): boolean {
    const local =
      handles.mode === 'single' ? apply(invertRigid(handles.matrix), point.x, point.y) : point;
    const { box } = handles;
    const outside =
      local.x < box.x ||
      local.x > box.x + box.width ||
      local.y < box.y ||
      local.y > box.y + box.height;
    if (!outside) return false;
    const reach = ROTATE_RADIUS / zoom;
    return CORNERS.some((corner) => distance(point, handlePoint(handles, corner)) <= reach);
  }

  /** The nearest handle within reach that can scale at least one axis of the box. */
  function handleAt(
    handles: HandleBox,
    point: PagePoint,
    zoom: number,
    edges = true,
  ): Handle | null {
    const { box } = handles;
    let best: Handle | null = null;
    let bestDistance = HANDLE_RADIUS / zoom;
    for (const handle of activeHandles(box)) {
      const d = distance(point, handlePoint(handles, handle));
      if (d <= bestDistance) {
        best = handle;
        bestDistance = d;
      }
    }
    if (best !== null || !edges) return best;
    // V-29 (Figma): anywhere along an edge, within the handle reach of it and between its
    // corners, picks that edge's middle handle (when it can scale its axis). The caller turns
    // `edges` off strictly inside the box.
    const local =
      handles.mode === 'single' ? apply(invertRigid(handles.matrix), point.x, point.y) : point;
    const reach = HANDLE_RADIUS / zoom;
    const alongX = local.x >= box.x && local.x <= box.x + box.width;
    const alongY = local.y >= box.y && local.y <= box.y + box.height;
    // An axis thinner than the small-box reach has no edges across it: presses there near a thin
    // node (a line's stroke, for example) keep moving it, as M1-U4's small-box rule intends.
    const thick = (4 * HANDLE_RADIUS) / zoom;
    const scalesY = box.height >= thick;
    const scalesX = box.width >= thick;
    const sides: [Handle, number, boolean][] = [
      [HANDLES[1], Math.abs(local.y - box.y), alongX && scalesY],
      [HANDLES[3], Math.abs(local.x - (box.x + box.width)), alongY && scalesX],
      [HANDLES[5], Math.abs(local.y - (box.y + box.height)), alongX && scalesY],
      [HANDLES[7], Math.abs(local.x - box.x), alongY && scalesX],
    ];
    let edgeDistance = reach;
    for (const [handle, d, along] of sides) {
      if (along && d <= edgeDistance) {
        best = handle;
        edgeDistance = d;
      }
    }
    return best;
  }

  /**
   * The deepest node hit at `point` and the scope a press there resolves to (section 5):
   * `deepest` is null on empty canvas and on the scope node itself (empty canvas inside the
   * scope); `scope` is the session scope when the hit is inside its subtree, else null; `leaves`
   * says the press leaves a session scope (a hit outside it, or the page's empty canvas).
   */
  function resolveHit(
    context: ToolContext,
    point: PagePoint,
  ): { deepest: string | null; scope: string | null; leaves: boolean } {
    const document = context.query({ type: 'document' });
    const session = context.query({ type: 'scope' });
    const deepest = deepestHit(
      document,
      context.query({ type: 'activePage' }),
      point,
      zoomOf(context),
      custom,
      expansions,
      results,
      openScopes(document, session),
    );
    if (session === null) return { deepest, scope: null, leaves: false };
    if (deepest === session) return { deepest: null, scope: session, leaves: false };
    if (deepest !== null && isAncestor(documentTree(document), session, deepest)) {
      return { deepest, scope: session, leaves: false };
    }
    return { deepest, scope: null, leaves: true };
  }

  /**
   * Overlap cycling (section 5): the stack is the selection targets of every node hit at the
   * press point, in reverse paint order without repeats, under the scope the press resolved to
   * (inside a scope only its subtree's nodes, the scope node itself excluded); with the
   * pre-press selection one node at index `i`, the selection becomes item `(i + 1) mod n`,
   * else item 0.
   */
  function cycle(current: Extract<SelectState, { kind: 'duplicate' }>, context: ToolContext): void {
    const document = context.query({ type: 'document' });
    const tree = documentTree(document);
    const { scope } = current;
    const hits = hitsAt(
      document,
      context.query({ type: 'activePage' }),
      current.start,
      zoomOf(context),
      custom,
      expansions,
      results,
      openScopes(document, scope),
    ).filter((id) => scope === null || isAncestor(tree, scope, id));
    const stack = [
      ...new Set(
        hits
          .map((id) => selectionTarget(document, id, scope))
          .filter((id): id is string => id !== null),
      ),
    ];
    if (stack.length === 0) return;
    const before = current.selection;
    const index = before.length === 1 ? stack.indexOf(before[0]!) : -1;
    const next = stack[(index + 1) % stack.length]!;
    context.execute({ type: 'setSelection', ids: [next] });
  }

  /** V129-D2: the topmost source of `boolean` at `point`, or none. */
  function sourceAt(
    document: DocumentV8,
    boolean: string,
    point: PagePoint,
    context: ToolContext,
  ): string[] {
    const tree = documentTree(document);
    const hits = hitsAt(
      document,
      context.query({ type: 'activePage' }),
      point,
      zoomOf(context),
      custom,
      expansions,
      results,
      openScopes(document, boolean),
    );
    // V175-H1: a hit in a group gives the group.
    for (const hit of hits) {
      const chain = [hit, ...ancestors(tree, hit).map((node) => node.id)];
      const source = chain.find((id) => tree.node(id)?.parent === boolean);
      if (source !== undefined) return [source];
    }
    return [];
  }

  /**
   * Frame entry (section 5): a double-click enters the hit target when it is a group, mask
   * group or frame; the selection becomes the target's child on the hit chain, or empty for a
   * hit on the frame's own background or border. A boolean is entered the same way, and the
   * selection becomes its topmost source there (V129-D2). A leaf target, the scope node itself and
   * empty canvas do nothing.
   */
  function doubleClick(point: PagePoint, context: ToolContext): boolean {
    const { deepest, scope } = resolveHit(context, point);
    if (deepest === null) return false;
    const document = context.query({ type: 'document' });
    const chain = targetChain(document, deepest, scope);
    if (chain.length === 0) return false;
    const target = chain[chain.length - 1]!;
    const node = document.nodes[target];
    // V108-T4: the edit modes belong to the select tool.
    if (scales && !isContainer(node)) return false;
    // A path target enters path edit mode (M3 contract, section 4).
    if (document.nodes[target]?.type === 'path') {
      context.execute({ type: 'enterPathEdit', id: target });
      return true;
    }
    // A text target enters text edit mode with the word at the point selected (M6b section
    // 3.2, M6-E6); without a port the command fails and the double-click is not consumed.
    if (document.nodes[target]?.type === 'text') {
      const node = text?.of(target) ?? null;
      const word = node === null ? null : node.model.wordAt(caretAtPoint(node, point).offset);
      const range = word === null ? {} : { anchor: word.start, focus: word.end };
      return context.execute({ type: 'enterTextEdit', id: target, ...range }).ok;
    }
    if (!scales && node !== undefined && crop?.accepts(node) === true) {
      return context.execute({ type: 'enterImageCrop', id: target }).ok;
    }
    // V145-P4: the points of a shape are edited as a path's.
    if (node?.type === 'rectangle' || node?.type === 'ellipse') {
      if (isLocked(document, target)) return false;
      return context.execute({ type: 'enterPathEdit', id: target }).ok;
    }
    // V174-E1: a section is no scope; the press has selected it.
    if (!isContainer(node) || isSection(node)) return false;
    const next =
      node.type === 'boolean' && chain.length === 1
        ? sourceAt(document, target, point, context)
        : chain.slice(-2, -1);
    context.execute({ type: 'setScope', id: target });
    context.execute({ type: 'setSelection', ids: next });
    return true;
  }

  /**
   * A press in crop mode (V83-T1): a corner of the image scales it, the rest of it moves it;
   * outside it the mode ends and the M2 rules run without handles.
   */
  function cropDown(event: Pointer, context: ToolContext, target: CropTarget): void {
    const hit = cropHit(target, event.point, HANDLE_RADIUS / zoomOf(context));
    if (hit === null) {
      context.execute({ type: 'exitImageCrop' });
      pointerDown(event, context, true);
      return;
    }
    if (crop?.begin() !== true) return;
    const corner = hit === 'inside' ? null : hit;
    state = { kind: 'crop', start: event.point, moved: false, target, corner, last: null };
  }

  /** V83-T2, T3: the crop of a drag at `point`, from the crop at the press. */
  function cropMove(
    current: Extract<SelectState, { kind: 'crop' }>,
    { point, modifiers }: LastPointer,
    context: ToolContext,
  ): void {
    current.last = { point, modifiers };
    const { target, start, corner } = current;
    const patch =
      corner === null
        ? movedCrop(target, start, point)
        : scaledCrop(target, corner, start, point, modifiers.alt);
    context.gesture.replace(patch === null ? [] : [cropCommand(target, patch)]);
  }

  /** V91-T1: where a press in gradient edit mode lands. */
  const gradientAt = (target: GradientTarget, point: PagePoint, context: ToolContext) =>
    gradientHit(context.query({ type: 'document' }), target, point, zoomOf(context));

  /**
   * A press in gradient edit mode (V91-T1): a handle starts a drag, a near miss does nothing, and
   * elsewhere the mode ends and the M2 rules run without handles.
   */
  function gradientDown(event: Pointer, context: ToolContext, target: GradientTarget): void {
    const handle = gradientAt(target, event.point, context);
    if (handle === null) {
      context.execute({ type: 'exitGradientEdit' });
      pointerDown(event, context, true);
    } else if (handle === 'inside') state = { kind: 'held' };
    else if (gradient?.begin() === true) {
      const ring = { turns: 0, at: event.point };
      const start = event.point;
      state = { kind: 'gradient', start, moved: false, target, handle, ring, last: null };
    }
  }

  /** V91-T2, T3: the gradient of a drag at `point`, from the gradient at the press. */
  function gradientMove(
    current: Extract<SelectState, { kind: 'gradient' }>,
    { point, modifiers }: LastPointer,
    context: ToolContext,
  ): void {
    current.last = { point, modifiers };
    const { target, start, handle, ring } = current;
    const pixel = 1 / zoomOf(context);
    let paint: ReturnType<typeof movedEnd>;
    if (typeof handle === 'number') {
      if (target.paint.kind === 'angular') {
        const step = ringStep(target, ring.at, point, pixel);
        if (step !== null) current.ring = { turns: ring.turns + step, at: point };
        paint = movedStop(target, handle, current.ring.turns);
      } else paint = movedStop(target, handle, lineStep(target, start, point));
    } else {
      const { x, y } = target.start;
      const ends = {
        start: target.toPage(target.start),
        end: target.toPage({ x: x + target.axis.x, y: y + target.axis.y }),
      };
      const from = ends[handle];
      const to = { x: from.x + (point.x - start.x), y: from.y + (point.y - start.y) };
      const stays = ends[handle === 'start' ? 'end' : 'start'];
      const at = movesWhole(target, handle) ? to : lineEnd(stays, to, modifiers.shift);
      paint = movedEnd(target, handle, at, pixel);
    }
    if (paint === 'keep') return;
    context.gesture.replace(paint === null ? [] : [gradientCommand(target, paint)]);
  }

  /**
   * A press in path edit mode (M3 contract, section 5): an anchor, a visible handle, a segment
   * or the fill of the edited path; else a press on another node ends edit mode and runs the M2
   * rules, and empty canvas (the scope node's included) starts an anchor marquee.
   */
  function editDown(event: Pointer, context: ToolContext, edit: PathEditState): void {
    const document = context.query({ type: 'document' });
    const zoom = zoomOf(context);
    const { point, modifiers } = event;
    const { id } = edit;
    const target = pathTargetAt(document, edit, point, zoom, HANDLE_RADIUS / zoom);
    const marquee = (canvas: boolean, leaves: boolean) => {
      state = {
        kind: 'anchorMarquee',
        start: point,
        current: point,
        additive: modifiers.shift,
        canvas,
        leaves,
      };
    };
    if (target === null) {
      const { deepest, leaves } = resolveHit(context, point);
      if (deepest !== null && deepest !== id) {
        // Resize, rotate and their handles stay off for this press: it hit the node.
        context.execute({ type: 'exitPathEdit' });
        pointerDown(event, context, true);
        return;
      }
      // The edited path hit only by the M2 rules acts as its fill.
      marquee(deepest === null, deepest === null && leaves);
      return;
    }
    if (target.kind === 'fill') {
      marquee(false, false);
      return;
    }
    const overlay = context.query({ type: 'pathOverlay' })!;
    if (target.kind === 'handle') {
      const { ref, side } = target;
      if (!context.gesture.begin()) return;
      state = {
        kind: 'handle',
        start: point,
        moved: false,
        id,
        ref,
        side,
        from: target.point,
        mirror: overlay.subpaths[ref.subpath]!.anchors[ref.anchor]!.mirrored,
      };
      return;
    }
    // An anchor, or both ends of a segment (one for a one-anchor loop).
    let refs: PathAnchorRef[];
    if (target.kind === 'anchor') {
      refs = [target.ref];
    } else {
      const n = overlay.subpaths[target.subpath]!.anchors.length;
      refs = canonicalRefs([
        { subpath: target.subpath, anchor: target.segment },
        { subpath: target.subpath, anchor: (target.segment + 1) % n },
      ]);
    }
    if (target.kind === 'segment' && isDeep(modifiers) && !modifiers.shift) {
      // V177-T1: the two ends alone are selected, before the gesture, so a cancel leaves them so.
      const { subpath, segment } = target;
      const t = segmentParameter(
        document,
        document.nodes[id] as PathNodeV8,
        subpath,
        segment,
        point,
        zoom,
      );
      context.execute({ type: 'setPathSelection', anchors: refs });
      if (!context.gesture.begin()) return;
      state = {
        kind: 'bend',
        start: point,
        moved: false,
        id,
        subpath,
        segment,
        t: Math.min(1 - BEND_MARGIN, Math.max(BEND_MARGIN, t)),
      };
      return;
    }
    const all = refs.every((ref) => hasRef(edit.anchors, ref));
    if (target.kind === 'anchor' && modifiers.shift) {
      // Shift toggles an anchor and starts no drag.
      const anchors = all
        ? edit.anchors.filter((ref) => !hasRef(refs, ref))
        : canonicalRefs([...edit.anchors, ...refs]);
      context.execute({ type: 'setPathSelection', anchors });
      state = { kind: 'held' };
      return;
    }
    // Shift on a segment adds both ends, then drags the selection like any segment press.
    const selected =
      target.kind === 'segment' && modifiers.shift
        ? canonicalRefs([...edit.anchors, ...refs])
        : refs;
    if (!all) context.execute({ type: 'setPathSelection', anchors: selected });
    if (target.kind === 'anchor' && modifiers.alt) {
      // Alt pulls mirrored handles on the `out` side, or `in` at the end of an open subpath;
      // an anchor without segments does nothing.
      const { ref } = target;
      const model = readAnchorModel((document.nodes[id] as PathNodeV8).path)[ref.subpath]!;
      const side =
        outSegment(model, ref.anchor) !== null
          ? 'out'
          : inSegment(model, ref.anchor) !== null
            ? 'in'
            : null;
      if (side === null) {
        state = { kind: 'held' };
        return;
      }
      if (!context.gesture.begin()) return;
      state = {
        kind: 'pull',
        start: point,
        moved: false,
        id,
        ref,
        side,
        anchor: overlay.subpaths[ref.subpath]!.anchors[ref.anchor]!.point,
      };
      return;
    }
    if (!context.gesture.begin()) return;
    state = {
      kind: 'anchors',
      start: point,
      moved: false,
      id,
      anchors: context.query({ type: 'pathEdit' })?.anchors ?? refs,
      snapFrom:
        target.kind === 'anchor'
          ? overlay.subpaths[target.ref.subpath]!.anchors[target.ref.anchor]!.point
          : null,
      click: selected,
      // The edited path is the moving node (section 5).
      candidates: lazySnapSet(context, [id], results),
    };
  }

  /** Whether `point` is inside the edited box, a pending node's grown by the handle radius. */
  function insideEdited(target: TextEditTarget, point: PagePoint, context: ToolContext): boolean {
    return insideTarget(target, point, target.pending ? HANDLE_RADIUS / zoomOf(context) : 0);
  }

  /**
   * A press in text edit mode (M6b contract, section 4.4): inside the edited node's rotated box
   * (a pending node's grown by `HANDLE_RADIUS / zoom`) it places the caret at the point, or with
   * Shift moves the focus only, and starts a selection drag; it never moves, resizes or rotates
   * the node. Outside it ends edit mode and runs the M2 rules in the same input, with the
   * handles off, as a press that ends path edit mode.
   */
  function textDown(event: Pointer, context: ToolContext): void {
    const target = text?.current() ?? null;
    if (target === null || !insideEdited(target, event.point, context)) {
      context.execute({ type: 'exitTextEdit' });
      pointerDown(event, context, true);
      return;
    }
    const edit = context.query({ type: 'textEdit' })!;
    const { offset, affinity } = caretAtPoint(target, event.point);
    const anchor = event.modifiers.shift ? edit.anchor : offset;
    context.execute({ type: 'setTextSelection', anchor, focus: offset, affinity });
    state = { kind: 'textDrag', id: edit.id, pending: edit.pending };
  }

  /**
   * A selection-drag move or release: the focus follows the point from the live anchor, which a
   * host change may have clamped; a drag whose node is no longer the edited one stops, also
   * when edit mode moved from one pending node to another (both have the ID null).
   */
  function textDrag(
    current: Extract<SelectState, { kind: 'textDrag' }>,
    point: PagePoint,
    context: ToolContext,
  ): void {
    const edit = context.query({ type: 'textEdit' });
    const target = text?.current() ?? null;
    if (
      edit === null ||
      edit.id !== current.id ||
      !samePending(edit.pending, current.pending) ||
      target === null
    ) {
      state = { kind: 'idle' };
      return;
    }
    const { offset, affinity } = caretAtPoint(target, point);
    context.execute({ type: 'setTextSelection', anchor: edit.anchor, focus: offset, affinity });
  }

  /** V107-T2, T3: the radii of a corner drag at `point`, from the layer at the press. */
  function cornerMove(
    current: Extract<SelectState, { kind: 'corner' }>,
    { point, modifiers }: LastPointer,
    context: ToolContext,
  ): void {
    current.last = { point, modifiers };
    const { target, corner, start } = current;
    const command = cornerDrag(target, corner, start, point, modifiers.alt);
    context.gesture.replace(command === null ? [] : [command]);
  }

  /** V148-H4: tells the editor what the spacing drag writes with these keys, and its value now. */
  function spacingState(
    { target, ref }: Extract<SelectState, { kind: 'spacing' }>,
    modifiers: Modifiers,
    context: ToolContext,
  ): void {
    context.spacing({
      ...ref,
      sides: spacingSides(ref, modifiers),
      value: spacingValue(context.query({ type: 'document' }), target.id, ref),
    });
  }

  /** V148-T2, T3: the gap or padding of a spacing drag at `point`, from the frame at the press. */
  function spacingMove(
    current: Extract<SelectState, { kind: 'spacing' }>,
    { point, modifiers }: LastPointer,
    context: ToolContext,
  ): void {
    current.last = { point, modifiers };
    const { target, ref, direction, start } = current;
    const command = spacingDrag(target, ref, direction, start, point, modifiers);
    context.gesture.replace(command === null ? [] : [command]);
    spacingState(current, modifiers, context);
  }

  /** V131-H4: the shape of an arc handle's drag at `point`, from the layer at the press. */
  function arcMove(
    current: Extract<SelectState, { kind: 'arc' }>,
    { point, modifiers }: LastPointer,
    context: ToolContext,
  ): void {
    current.last = { point, modifiers };
    const { target, handle, start } = current;
    const command = arcDrag(target, handle, start, point, modifiers.shift);
    context.gesture.replace(command === null ? [] : [command]);
  }

  /** V93-D1: the platform's `Mod` without Alt. */
  const isDeep = ({ ctrl, meta, alt }: Modifiers) => (platform === 'mac' ? meta : ctrl) && !alt;

  /** The deepest node hit at `point`, the session scope node included. */
  const innermostAt = (point: PagePoint, context: ToolContext) =>
    deepestHit(
      context.query({ type: 'document' }),
      context.query({ type: 'activePage' }),
      point,
      zoomOf(context),
      custom,
      expansions,
      results,
      'all',
    );

  /** A click with the deep key (V93-D4 to D6). */
  function deepClick({ point, modifiers }: Pointer, context: ToolContext): void {
    const id = innermostAt(point, context);
    if (id === null) return;
    const tree = documentTree(context.query({ type: 'document' }));
    if (!modifiers.shift) {
      context.execute({ type: 'setSelection', ids: [id] });
      context.execute({ type: 'setScope', id: scopeAbove(tree, id) });
      return;
    }
    const held = context.query({ type: 'selection' });
    const ids = held.includes(id)
      ? held.filter((other) => other !== id)
      : [...held.filter((other) => !isAncestor(tree, other, id)), id];
    context.execute({ type: 'setSelection', ids });
    const scope = context.query({ type: 'scope' });
    if (scope !== null && !ids.every((other) => isAncestor(tree, scope, other))) {
      context.execute({ type: 'setScope', id: null });
    }
  }

  /** `handlesOff`: a press that just ended path edit mode on another node gets no handles. */
  function pointerDown(
    event: Pointer,
    context: ToolContext,
    handlesOff = false,
    edgesOff = false,
    /** Whether a deep-key press is one (V93-D2); false when its drag runs it as a plain press. */
    deep = true,
    /**
     * V107-T4, V131-H4, V148-T4: a click on a corner radius, arc or spacing handle replays its
     * press without any of them.
     */
    insideOff = false,
  ): void {
    if (state.kind !== 'idle') return;
    const document = context.query({ type: 'document' });
    const held = context.query({ type: 'selection' });
    // V31-E2: with a locked node selected a press acts as with an empty selection: no handles,
    // no move or duplicate of the selection; Shift still toggles in the held selection.
    const selection = anyLocked(document, held) ? [] : held;
    const zoom = zoomOf(context);
    const handles = handlesOff ? null : handlesOf(context, selection);
    // The node hit and its selection target (section 6), with the scope in place of the page
    // (M2 contract, section 5): a hit on the scope node itself is empty canvas inside the scope,
    // and a hit outside the scope's subtree, or none, leaves the scope for the page rule. A
    // press on an already selected node between them (one selected below the target, for
    // example from a layers panel) keeps the selection and acts on that node.
    const pressed = resolveHit(context, event.point);
    const { deepest, scope, leaves } = pressed;
    const target = deepest === null ? null : selectionTarget(document, deepest, scope);
    const hit =
      deepest === null
        ? null
        : (targetChain(document, deepest, scope).find((id) => selection.includes(id)) ?? target);
    // On a box too small for its handles to stay apart, a press on a selected node inside it
    // moves; otherwise a handle wins over the node under it.
    const reach = (4 * HANDLE_RADIUS) / zoom;
    const small = handles !== null && (handles.box.width < reach || handles.box.height < reach);
    // V95-D1: a layer inside a selected one, which a drag moves in its place.
    const tree = documentTree(document);
    const within =
      hit !== null &&
      !event.modifiers.shift &&
      !selection.includes(hit) &&
      // V174-E1: a selected section does not hold the layers in it.
      selection.some((id) => isAncestor(tree, id, hit) && !isSection(tree.node(id)));
    // The scope lies below a selected node: the drag leaves it.
    const session = context.query({ type: 'scope' });
    const exits =
      within && session !== null && selection.some((id) => isAncestor(tree, id, session));
    const movesSmall =
      small &&
      hit !== null &&
      (selection.includes(hit) || within) &&
      insideHandles(handles, event.point);
    // V-29: an edge between the handles resizes from on or just outside the box (inside it a
    // press keeps acting on the node or the selection there, V-27).
    // V174-E7: a section neither scales nor turns.
    const sectioned = selection.some((id) => isSection(tree.node(id)));
    const edgesOn = !edgesOff && handles !== null && !insideHandles(handles, event.point);
    const handle =
      handles === null || movesSmall || (scales && sectioned)
        ? null
        : handleAt(handles, event.point, zoom, edgesOn);
    const onEdge = handle !== null && handleAt(handles!, event.point, zoom, false) === null;
    if (handles !== null && handle !== null) {
      if (context.gesture.begin()) {
        // Resize snaps when the handle box is page-aligned (section 4.2): modes `p5` and `map`,
        // and a `single` box whose page rotation normalizes to 0.
        const aligned = handles.mode !== 'single' || normalizeRotation(handles.turn) === 0;
        const bounds = aligned ? boundsOf(document, selection, results) : null;
        const frames = framesOf(context, selection);
        state = {
          kind: 'resize',
          start: event.point,
          frames,
          handles,
          handle,
          moved: false,
          edge: onEdge ? event : null,
          flipped: false,
          inRatio: [...frames.keys()].some((id) => document.nodes[id]!.aspectLock === true),
          last: null,
          bounds: bounds === null ? null : boxOfFrame(bounds),
          candidates: lazySnapSet(context, selection, results),
        };
      }
      return;
    }
    // V107-T1: then a corner radius handle, inside the box, over any node under it.
    // V108-T4: the scale tool has no corner radius handles.
    const rounded =
      handles === null || insideOff || scales ? null : cornerTarget(document, selection, zoom);
    const corner = rounded === null ? null : cornerHit(rounded, event.point, zoom);
    if (rounded !== null && corner !== null) {
      if (context.gesture.begin()) {
        state = {
          kind: 'corner',
          start: event.point,
          moved: false,
          target: rounded,
          corner,
          press: event,
          last: null,
        };
      }
      return;
    }
    // V131-H3: or an arc handle; no layer has both kinds.
    const arc =
      handles === null || insideOff || scales ? null : arcTarget(document, selection, zoom);
    const arcHandle = arc === null ? null : arcHit(arc, event.point, zoom);
    if (arc !== null && arcHandle !== null) {
      if (context.gesture.begin()) {
        state = {
          kind: 'arc',
          start: event.point,
          moved: false,
          target: arc,
          handle: arcHandle,
          press: event,
          last: null,
        };
      }
      return;
    }
    // V148-T1: or a spacing handle, strictly inside the box (on its edge a press is a resize's).
    const spaced =
      handles === null || insideOff || scales || !insideHandles(handles, event.point)
        ? null
        : spacingTarget(document, selection, zoom);
    const ref = spaced === null ? null : spacingHit(spaced, event.point, zoom);
    if (spaced !== null && ref !== null) {
      if (context.gesture.begin()) {
        state = {
          kind: 'spacing',
          start: event.point,
          moved: false,
          target: spaced,
          ref,
          direction:
            ref.kind === 'gap'
              ? gapDirection(document, spaced.id, ref.index, (command) => context.trial(command))
              : 1,
          press: event,
          last: null,
        };
        spacingState(state, event.modifiers, context);
      }
      return;
    }
    // Then the rotate zone, outside the box near a corner, over any node under it.
    if (handles !== null && !sectioned && inRotateZone(handles, event.point, zoom)) {
      if (context.gesture.begin()) {
        state = {
          kind: 'rotate',
          start: event.point,
          ids: selection,
          // One path whose curve box is inside its frame turns about the frame centre (V-26).
          pivot:
            selection.length === 1 &&
            hasInnerContentBox(document.nodes[selection[0]!]!, (id) => document.nodes[id], results)
              ? frameCentre(document, selection[0]!)
              : handleCentre(handles),
          single: selection.length === 1 ? singleOf(document, selection[0]!) : null,
          moved: false,
          candidates: lazySnapSet(context, selection, results),
        };
      }
      return;
    }
    // V93-D2: not `pressed`, which leaves out the scope node.
    if (deep && isDeep(event.modifiers) && innermostAt(event.point, context) !== null) {
      state = { kind: 'deep', event, handlesOff, edgesOff };
      return;
    }
    // V-27 (Figma): a drag from no node strictly inside the handle box moves the selection, and
    // an Alt-drag duplicates it, instead of starting a marquee; the scope stays. A click there
    // still acts as one on empty canvas (it clears the selection and may leave the scope), and
    // Shift still starts an additive marquee. A press on an unselected container of the whole
    // selection (an artboard's background, for example) drags the selection the same way, and
    // a click there still selects that container.
    const empty = hit === null || target === null;
    const inBox =
      handles !== null &&
      selection.length > 0 &&
      !event.modifiers.shift &&
      insideHandles(handles, event.point);
    const container =
      inBox && !empty && !selection.includes(hit) && containsAll(document, hit, selection);
    if (container && !event.modifiers.alt) {
      beginMove(event, context, hit, leaves);
      return;
    }
    if (empty && inBox) {
      if (event.modifiers.alt) {
        if (context.gesture.begin()) {
          const bounds = boundsOf(document, selection, results);
          state = {
            kind: 'duplicate',
            start: event.point,
            moveSet: selection,
            moved: false,
            bounds: bounds === null ? null : boxOfFrame(bounds),
            scope: context.query({ type: 'scope' }),
            leaves,
            selection,
            inBox: true,
            container: false,
            slack: false,
            exits: false,
            copies: null,
          };
        }
        return;
      }
      beginMove(event, context, null, leaves);
      return;
    }
    if (empty) {
      // Empty canvas: the page's (leaving any scope), or the scope's own (keeping it).
      if (leaves) context.execute({ type: 'setScope', id: null });
      state = {
        kind: 'marquee',
        start: event.point,
        current: event.point,
        additive: event.modifiers.shift,
      };
      return;
    }
    if (event.modifiers.alt) {
      // Alt-drag: the selection and scope changes wait for the first movement or the release
      // (sections 4.3 and 5).
      if (context.gesture.begin()) {
        const moveSet = selection.includes(hit) || container || within ? selection : [hit];
        const bounds = boundsOf(document, moveSet, results);
        state = {
          kind: 'duplicate',
          start: event.point,
          moveSet,
          moved: false,
          bounds: bounds === null ? null : boxOfFrame(bounds),
          scope,
          leaves,
          selection,
          inBox: false,
          container,
          slack: within,
          exits,
          copies: null,
        };
      }
      return;
    }
    if (leaves) context.execute({ type: 'setScope', id: null });
    if (event.modifiers.shift) {
      const ids = held.includes(hit) ? held.filter((id) => id !== hit) : [...held, hit];
      context.execute({ type: 'setSelection', ids });
      return;
    }
    // V-95 (Figma): a drag from a layer inside a selected one (a child of a selected top-level
    // frame or component, for example) moves the selection; a click still selects that layer.
    if (within) {
      beginMove(event, context, hit, false, exits ? 'exits' : 'slack');
      return;
    }
    if (!selection.includes(hit)) context.execute({ type: 'setSelection', ids: [hit] });
    beginMove(event, context, target, false);
  }

  /** Starts moving the current selection; `hit` is what a click without movement selects. */
  function beginMove(
    event: Pointer,
    context: ToolContext,
    hit: string | null,
    leaves: boolean,
    /** V95-D2: a press on a layer inside a selected node; `exits` when its drag leaves the scope. */
    inside: 'slack' | 'exits' | null = null,
  ): void {
    if (context.gesture.begin()) {
      const ids = context.query({ type: 'selection' });
      const current = context.query({ type: 'document' });
      const tree = documentTree(current);
      const bounds = boundsOf(current, ids, results);
      state = {
        kind: 'move',
        start: event.point,
        frames: framesOf(context, ids),
        turns: new Map(ids.map((id) => [id, spaceOf(tree, tree.node(id)!.parent).rotation])),
        moved: false,
        hit,
        leaves,
        slack: inside !== null,
        exits: inside === 'exits',
        bounds: bounds === null ? null : boxOfFrame(bounds),
        candidates:
          inside === 'exits'
            ? lazySnapSet(context, ids, results, null)
            : lazySnapSet(context, ids, results),
      };
    }
  }

  /**
   * Snaps a page-aligned resize (section 4.2): only the edges the handle moves are offered, and
   * the snapped box `B′` is the pre-gesture box with those edges moved, and with Alt their
   * opposite edges moved the other way. With Shift nothing snaps (V47-R4).
   */
  function snapResize(
    current: Extract<SelectState, { kind: 'resize' }>,
    dx: number,
    dy: number,
    modifiers: Modifiers,
    context: ToolContext,
  ): { dx: number; dy: number; overlay: SnapOverlay | null } {
    const { bounds, handle, handles } = current;
    if (bounds === null || modifiers.shift || !snapsOn(context, modifiers)) {
      return { dx, dy, overlay: null };
    }
    const edges = (fraction: number, size: number): ValueIndex[] =>
      fraction === 0.5 || size === 0 ? [] : [fraction === 0 ? 0 : 2];
    const x = edges(handle[0], handles.box.width);
    const y = edges(handle[1], handles.box.height);
    const moved = (low: number, high: number, index: readonly ValueIndex[], delta: number) => {
      const other = modifiers.alt ? -delta : 0;
      const a = index[0] === 0 ? low + delta : index[0] === 2 ? low + other : low;
      const b = index[0] === 2 ? high + delta : index[0] === 0 ? high + other : high;
      return [Math.min(a, b), Math.max(a, b)] as const;
    };
    const result = snapBox(
      current.candidates(),
      {
        box: translateBox(bounds, dx, dy),
        x,
        y,
        spacing: false,
        snapped: (ox, oy) => {
          const [left, right] = moved(bounds.left, bounds.right, x, dx + ox);
          const [top, bottom] = moved(bounds.top, bounds.bottom, y, dy + oy);
          return { left, top, right, bottom };
        },
      },
      thresholdOf(context),
    );
    return { dx: dx + result.ox, dy: dy + result.oy, overlay: result.overlay };
  }

  /**
   * `axes` with each scale held so that the size of the one resized node stays within its limits
   * (V78-E5): the fixed point stays, and a flip keeps its sign. The resize ends an automatic text
   * size on the axis it scales, so a text takes its limits there.
   */
  function withLimits(
    axes: ReturnType<typeof resizeAxes>,
    current: Extract<SelectState, { kind: 'resize' }>,
    context: ToolContext,
  ): ReturnType<typeof resizeAxes> {
    const [id, ...others] = current.frames.keys();
    if (id === undefined || others.length > 0) return axes;
    const { nodes } = context.query({ type: 'document' });
    const node = nodes[id]!;
    const participant = autoLayoutOf(nodes[node.parent]) !== null && !isAbsolute(node);
    const { width, height } = current.frames.get(id)!;
    const held = (own: typeof axes.x, on: 'horizontal' | 'vertical', size: number) => {
      if (own.scale === 1 || size === 0 || !takesLimits(node, on, participant, true)) return own;
      const next = withinLimits(node, on, Math.abs(own.scale) * size) / size;
      return { ...own, scale: own.scale < 0 ? -next : next };
    };
    return { x: held(axes.x, 'horizontal', width), y: held(axes.y, 'vertical', height) };
  }

  function resize(
    current: Extract<SelectState, { kind: 'resize' }>,
    dx: number,
    dy: number,
    modifiers: BoxModifiers,
    context: ToolContext,
  ): void {
    const { handles, handle } = current;
    const { box } = handles;
    if (handles.mode === 'single') {
      // In the node's own axes about the opposite handle (section 4.4, rotated node), or with Alt
      // about the box's centre.
      const delta = rotate(-handles.turn, dx, dy);
      const own = resizeAxes(box, handle, delta.x, delta.y, modifiers);
      const scaled = scaledAxes(own);
      const axes = withLimits(own, current, context);
      const sx = axes.x.scale;
      const sy = axes.y.scale;
      const fixed = (at: number) => (modifiers.alt ? 0.5 : 1 - at);
      const node = context.query({ type: 'node', id: handles.id })!;
      const before = current.frames.get(handles.id)!;
      // The fixed point as a fraction of the frame: the handle box can be a path's curve box
      // inside the frame (V-26).
      const fraction = (offset: number, size: number, frameSize: number) =>
        frameSize === 0 ? 0 : (offset + size) / frameSize;
      const frame = resizeInOwnAxes(
        before,
        node.rotation,
        fraction(box.x, fixed(handle[0]) * box.width, before.width),
        fraction(box.y, fixed(handle[1]) * box.height, before.height),
        sx,
        sy,
      );
      resizeFrames(current, [{ id: handles.id, frame }], axes, scaled, context);
      return;
    }
    const own = resizeAxes(box, handle, dx, dy, modifiers);
    const { x, y } = withLimits(own, current, context);
    if (handles.mode === 'map') {
      // Several nodes: each maps by the box scale as in a group resize (section 4.4); a negative
      // scale mirrors them about the anchor.
      const map = scaleAbout(x.scale, y.scale, { x: x.origin, y: y.origin });
      context.gesture.edit({ kind: 'map', ids: [...current.frames.keys()], map });
      return;
    }
    const frames = [...current.frames].map(([id, frame]) => ({
      id,
      frame: scaledFrame(frame, x.origin, x.scale, y.origin, y.scale),
    }));
    resizeFrames(current, frames, { x, y }, scaledAxes(own), context);
  }

  /**
   * One update of a scale drag (V108-T3): the factor is the larger of the scales an ordinary
   * resize would give the axes the handle moves, held in the command's range, so the drag never
   * flips; the fixed point is the opposite handle, or with Alt the centre of the box. Shift,
   * snapping and V78-E5's limits play no part.
   */
  function scaleDrag(
    current: Extract<SelectState, { kind: 'resize' }>,
    dx: number,
    dy: number,
    alt: boolean,
    context: ToolContext,
  ): void {
    const { handles, handle } = current;
    const { box } = handles;
    const delta = handles.mode === 'single' ? rotate(-handles.turn, dx, dy) : { x: dx, y: dy };
    const own = resizeAxes(box, handle, delta.x, delta.y, { shift: false, alt });
    const movesX = handle[0] !== 0.5 && box.width > 0;
    const movesY = handle[1] !== 0.5 && box.height > 0;
    if (!movesX && !movesY) return;
    const raw = Math.max(movesX ? own.x.scale : -Infinity, movesY ? own.y.scale : -Infinity);
    const factor = Math.min(MAX_SCALE_FACTOR, Math.max(MIN_SCALE_FACTOR, raw));
    // An axis the handle does not move scales about its middle: the middle of the opposite edge.
    const x = movesX ? own.x.origin : box.x + box.width / 2;
    const y = movesY ? own.y.origin : box.y + box.height / 2;
    const origin = handles.mode === 'single' ? apply(handles.matrix, x, y) : { x, y };
    // Each update replaces the last from the pre-gesture document, so updates never compound
    // (V108-T3), also where one root's layout moves another root's parent.
    const ids = [...current.frames.keys()];
    context.gesture.replace(factor === 1 ? [] : [{ type: 'scaleNodes', ids, factor, origin }]);
  }

  /**
   * A `resize` update, `setFrames` by hand; once a gesture has flipped an axis (V-24), a `mirror`
   * edit instead, which applies the frames and sets the content again from the pre-gesture state,
   * mirrored along the flipped axes, in one update, so dragging back restores it.
   */
  function resizeFrames(
    current: Extract<SelectState, { kind: 'resize' }>,
    frames: readonly { id: string; frame: Frame }[],
    axes: ReturnType<typeof resizeAxes>,
    scaled: ScaledAxes,
    context: ToolContext,
  ): void {
    const x = axes.x.scale < 0;
    const y = axes.y.scale < 0;
    if (x || y) current.flipped = true;
    if (current.flipped) context.gesture.edit({ kind: 'mirror', frames, x, y, scaled });
    else context.gesture.edit({ kind: 'resize', frames, scaled });
  }

  /**
   * One rotate-gesture update (M2 contract, section 4.1): the angle swept about the pivot from
   * the press to `event.point`, wrapped into (−π, π]; with Shift, one node's resulting page
   * rotation, or the angle itself for several nodes, steps to a multiple of 15°. Each update
   * replaces the last, so a drag never compounds.
   */
  function rotateTo(
    current: Extract<SelectState, { kind: 'rotate' }>,
    event: Pointer,
    context: ToolContext,
  ): void {
    const { pivot, start, single, ids } = current;
    const q = event.point;
    let angle = normalizeRotation(
      Math.atan2(q.y - pivot.y, q.x - pivot.x) - Math.atan2(start.y - pivot.y, start.x - pivot.x),
    );
    if (single === null) {
      if (event.modifiers.shift) {
        angle = normalizeRotation(Math.round(angle / ROTATE_STEP) * ROTATE_STEP);
      }
      context.gesture.replace([{ type: 'rotateNodes', ids, angle, pivot }]);
      // The overlay shows the stepped angle of a several-node Shift rotation (section 4.2).
      context.snap(event.modifiers.shift ? { guides: [], gaps: [], angle } : null);
      return;
    }
    // One node: the pivot is its own centre, so it is omitted and the node keeps its stored x
    // and y (section 4.1, one-node rule); the default pivot equals the one fixed at press.
    const result = normalizeRotation(single.turn + angle);
    let target: number | null;
    if (event.modifiers.shift) {
      // Shift: the resulting page rotation steps to `normalize(k · π/12)`.
      target = normalizeRotation(Math.round(result / ROTATE_STEP) * ROTATE_STEP);
    } else if (snapsOn(context, event.modifiers)) {
      // Rotation-angle snapping (section 4.2): within the 6 px arc at the pointer.
      const r = distance(q, pivot);
      target = snapAngle(current.candidates(), result, r, thresholdOf(context));
    } else {
      target = null;
    }
    if (target === null) {
      context.gesture.replace([{ type: 'rotateNodes', ids, angle }]);
      context.snap(null);
      return;
    }
    // The adjustment `wrap(target − turn)` reaches the target only up to binary64 rounding, so
    // an absolute set after it stores exactly `normalize(target − chain)` (exactly the target
    // for a page-root node).
    const rotation = normalizeRotation(target - single.chain);
    // Back at the stored rotation: the pre-gesture document, so no step at commit.
    if (rotation === single.rotation) {
      context.gesture.replace([]);
    } else {
      context.gesture.replace([
        { type: 'rotateNodes', ids, angle: normalizeRotation(target - single.turn) },
        {
          type: 'setFrames',
          frames: [{ id: ids[0]!, frame: single.frame, rotation }],
        },
      ]);
    }
    context.snap({ guides: [], gaps: [], angle: target });
  }

  function pointerMove(event: Pointer, context: ToolContext): void {
    if (state.kind === 'deep' && !dragDeep(state, event, context)) return;
    if (state.kind === 'marquee' || state.kind === 'anchorMarquee') {
      state.current = event.point;
      return;
    }
    if (
      state.kind === 'idle' ||
      state.kind === 'held' ||
      state.kind === 'textDrag' ||
      state.kind === 'deep'
    ) {
      return;
    }
    const dx = event.point.x - state.start.x;
    const dy = event.point.y - state.start.y;
    // V148-H4: a spacing drag still tells the editor of keys that changed at the press point.
    if (!state.moved && dx === 0 && dy === 0 && state.kind !== 'spacing') return;
    if (
      !state.moved &&
      // V107-T4, V131-H4, V148-T2: nor does a corner radius, arc or spacing handle change anything
      // before it.
      (((state.kind === 'move' || state.kind === 'duplicate') && state.slack) ||
        state.kind === 'corner' ||
        state.kind === 'arc' ||
        state.kind === 'spacing') &&
      distance(event.point, state.start) < DRAG_THRESHOLD / zoomOf(context)
    ) {
      if (state.kind === 'spacing') spacingState(state, event.modifiers, context);
      return;
    }
    state.moved = true;
    if (state.kind === 'crop') {
      cropMove(state, event, context);
      return;
    }
    if (state.kind === 'gradient') {
      gradientMove(state, event, context);
      return;
    }
    if (state.kind === 'corner') {
      cornerMove(state, event, context);
      return;
    }
    if (state.kind === 'arc') {
      arcMove(state, event, context);
      return;
    }
    if (state.kind === 'spacing') {
      spacingMove(state, event, context);
      return;
    }
    if (state.kind === 'anchors') {
      // The raw page delta plus the pressed anchor's snap offset; a delta of exactly (0, 0)
      // gives back the pre-gesture document (M3 contract, section 5).
      let mx = dx;
      let my = dy;
      let overlay: SnapOverlay | null = null;
      const from = state.snapFrom;
      if (from !== null && snapsOn(context, event.modifiers)) {
        const result = snapPoint(
          state.candidates(),
          { x: from.x + dx, y: from.y + dy },
          thresholdOf(context),
        );
        mx = dx + result.ox;
        my = dy + result.oy;
        overlay = result.overlay;
      }
      const { id, anchors } = state;
      context.gesture.replace([{ type: 'movePathAnchors', id, anchors, dx: mx, dy: my }]);
      context.snap(overlay);
      return;
    }
    if (state.kind === 'bend') {
      // V177-T2: nothing snaps, and a delta of exactly (0, 0) gives back the pre-gesture document.
      const { id, subpath, segment, t } = state;
      context.gesture.replace([{ type: 'bendPathSegment', id, subpath, segment, t, dx, dy }]);
      return;
    }
    if (state.kind === 'handle') {
      // Back at the press point the handle is where it was: the pre-gesture document.
      const { id, ref, side, from } = state;
      const mirror = state.mirror && !event.modifiers.alt;
      context.gesture.replace(
        dx === 0 && dy === 0
          ? []
          : [
              {
                type: 'setPathHandle',
                id,
                anchor: ref,
                side,
                to: { x: from.x + dx, y: from.y + dy },
                mirror,
              },
            ],
      );
      return;
    }
    if (state.kind === 'pull') {
      const { id, ref, side, anchor } = state;
      const q = event.point;
      const to = side === 'out' ? q : { x: 2 * anchor.x - q.x, y: 2 * anchor.y - q.y };
      context.gesture.replace([{ type: 'setPathHandle', id, anchor: ref, side, to, mirror: true }]);
      return;
    }
    if (state.kind === 'resize' && scales) {
      scaleDrag(state, dx, dy, event.modifiers.alt, context);
      return;
    }
    if (state.kind === 'resize') {
      const { point } = event;
      const modifiers = resizeModifiers(state, event.modifiers);
      if (state.last !== null && reshapes(state.last, modifiers)) {
        // Shift or Alt changed: start again from the pre-gesture document, so what an update with
        // the old modifiers made fixed (an auto-layout or text sizing) does not stay (V47-K1).
        context.gesture.replace([]);
        state.flipped = false;
      }
      state.last = { point, modifiers };
      const snapped = snapResize(state, dx, dy, modifiers, context);
      resize(state, snapped.dx, snapped.dy, modifiers, context);
      context.snap(snapped.overlay);
      return;
    }
    if (state.kind === 'rotate') {
      rotateTo(state, event, context);
      return;
    }
    if (state.kind === 'duplicate') {
      if (state.copies === null) {
        // The first movement duplicates the move set once (a creating command draws IDs on
        // every application, S1) and selects the copies; later moves set their frames.
        const result = context.gesture.update({ type: 'duplicateNodes', ids: state.moveSet });
        const ids = result.ok ? result.ids : [];
        if (ids.length > 0) context.execute({ type: 'setSelection', ids });
        const live = context.query({ type: 'document' });
        const tree = documentTree(live);
        state.copies = {
          frames: new Map(ids.map((id) => [id, live.nodes[id]!.frame])),
          turns: new Map(ids.map((id) => [id, spaceOf(tree, live.nodes[id]!.parent).rotation])),
          // The copies move; the originals stay and are candidates. Every other box is as in
          // the pre-gesture document, since the copies are the only change. The scope owner is
          // the one the press resolved to.
          candidates: lazySnapSet(
            context,
            ids,
            results,
            state.exits ? null : state.container ? context.query({ type: 'scope' }) : state.scope,
          ),
        };
      }
      const { frames, turns, candidates } = state.copies;
      if (frames.size > 0) moveBy(frames, turns, state.bounds, candidates, dx, dy, event, context);
      return;
    }
    moveBy(state.frames, state.turns, state.bounds, state.candidates, dx, dy, event, context);
  }

  /**
   * A move (section 4.2): the moving nodes' joint box `bounds` snaps, then each node moves from
   * its frame in `from` by the snapped page delta turned into its parent space.
   */
  function moveBy(
    from: Map<string, Frame>,
    turns: Map<string, number>,
    bounds: Box | null,
    candidates: () => SnapSet,
    dx: number,
    dy: number,
    event: Pointer,
    context: ToolContext,
  ): void {
    let mx = dx;
    let my = dy;
    let overlay: SnapOverlay | null = null;
    if (bounds !== null && snapsOn(context, event.modifiers)) {
      const result = snapBox(
        candidates(),
        { box: translateBox(bounds, dx, dy), x: [0, 1, 2], y: [0, 1, 2], spacing: true },
        thresholdOf(context),
      );
      mx = dx + result.ox;
      my = dy + result.oy;
      overlay = result.overlay;
    }
    const frames = [...from].map(([id, frame]) => {
      const delta = rotate(-turns.get(id)!, mx, my);
      return { id, frame: { ...frame, x: frame.x + delta.x, y: frame.y + delta.y } };
    });
    context.gesture.update({ type: 'setFrames', frames });
    context.snap(overlay);
  }

  /**
   * V93-D3: past the threshold the waiting press runs as a plain one, or on a section itself as a
   * marquee from empty canvas (V174-E4); whether it did.
   */
  function dragDeep(
    current: Extract<SelectState, { kind: 'deep' }>,
    { point }: Pointer,
    context: ToolContext,
  ): boolean {
    const { event, handlesOff, edgesOff } = current;
    if (distance(point, event.point) < DRAG_THRESHOLD / zoomOf(context)) return false;
    const innermost = innermostAt(event.point, context);
    if (
      innermost !== null &&
      isSection(context.query({ type: 'node', id: innermost }) ?? undefined)
    ) {
      context.execute({ type: 'setScope', id: null });
      const additive = event.modifiers.shift;
      state = { kind: 'marquee', start: event.point, current: point, additive };
      return true;
    }
    state = { kind: 'idle' };
    pointerDown(event, context, handlesOff, edgesOff, false);
    return true;
  }

  /** Whether `container` is an ancestor of every node of `ids` (V-27). */
  function containsAll(document: DocumentV8, container: string, ids: readonly string[]): boolean {
    const tree = documentTree(document);
    return ids.every((id) => isAncestor(tree, container, id));
  }

  /** A click on empty canvas: leaves the scope when `leaves`, then clears the selection. */
  function emptyClick(leaves: boolean, context: ToolContext): void {
    if (leaves) context.execute({ type: 'setScope', id: null });
    context.execute({ type: 'setSelection', ids: [] });
  }

  function pointerUp(event: Pointer, context: ToolContext): void {
    if (state.kind === 'deep') {
      // The release counts as a move first (V93-D3).
      const press = state.event;
      if (!dragDeep(state, event, context)) {
        state = { kind: 'idle' };
        deepClick(press, context);
        return;
      }
    }
    // V-29: a click (no movement) on an edge between the handles is not a resize; it replays
    // the press with edges off, so it selects, cycles or clears as it did before.
    if (state.kind === 'resize' && state.edge !== null && !state.moved) {
      const at = event.point;
      if (at.x === state.start.x && at.y === state.start.y) {
        const press = state.edge;
        context.gesture.cancel();
        state = { kind: 'idle' };
        pointerDown(press, context, false, true);
        if (state.kind !== 'idle') pointerUp(event, context);
        return;
      }
    }
    // V107-T4, V131-H4, V148-T4: so does a click on a corner radius, arc or spacing handle, without
    // those handles.
    if (
      (state.kind === 'corner' || state.kind === 'arc' || state.kind === 'spacing') &&
      !state.moved &&
      distance(event.point, state.start) < DRAG_THRESHOLD / zoomOf(context)
    ) {
      const { press } = state;
      context.gesture.cancel();
      state = { kind: 'idle' };
      pointerDown(press, context, false, false, true, true);
      // The release ends the replayed press where it began, as a click.
      if (state.kind !== 'idle') pointerUp({ ...event, point: press.point }, context);
      return;
    }
    // The up point ends the drag, so it updates like a move first.
    const gesture = (kind: SelectState['kind']) =>
      kind === 'move' ||
      kind === 'resize' ||
      kind === 'rotate' ||
      kind === 'duplicate' ||
      kind === 'anchors' ||
      kind === 'bend' ||
      kind === 'handle' ||
      kind === 'pull' ||
      kind === 'crop' ||
      kind === 'gradient' ||
      kind === 'corner' ||
      kind === 'arc' ||
      kind === 'spacing';
    if (gesture(state.kind)) pointerMove(event, context);
    const current = state;
    state = { kind: 'idle' };
    let leavesScope = false;
    if (gesture(current.kind)) {
      // V-25 slice 4: a move (or an Alt-drag's copies) dropped onto a frame moves into it, or
      // out of its frame onto the page, in the same step; `moveNodes` keeps page placement.
      if (adoptIntoFrames && (current.kind === 'move' || current.kind === 'duplicate')) {
        const moving = current.kind === 'move' ? current.frames : current.copies?.frames;
        if (current.moved && moving !== undefined && moving.size > 0) {
          const document = context.query({ type: 'document' });
          const drops = dropAdoption(
            document,
            context.query({ type: 'activePage' }),
            // V95-D2: the scope that the drag leaves does not take the drop.
            current.exits ? null : context.query({ type: 'scope' }),
            [...moving.keys()],
            event.point,
            current.start,
            results,
          );
          for (const { ids, parent } of drops) {
            const live = documentTree(context.query({ type: 'document' }));
            const index = childrenOf(live, parent).filter((id) => !ids.includes(id)).length;
            const result = context.gesture.update({ type: 'moveNodes', ids, parent, index });
            // A node dropped out of the session scope ends the scope, which then no longer
            // holds the selection (applied after the commit, as the scope's other changes).
            const scope = context.query({ type: 'scope' });
            if (result.ok && scope !== null) {
              const tree = documentTree(context.query({ type: 'document' }));
              leavesScope ||= ids.some((id) => !isAncestor(tree, scope, id));
            }
          }
        }
      }
      // An Alt-drag commits the duplicate and the move as one step.
      context.gesture.commit();
      if ((current.kind === 'move' || current.kind === 'duplicate') && current.moved) {
        leavesScope ||= current.exits;
      }
      if (leavesScope) context.execute({ type: 'setScope', id: null });
      // A click without movement selects the target hit, even inside a larger selection; on
      // empty space inside the box (V-27) it acts as a click on empty canvas.
      if (current.kind === 'move' && !current.moved) {
        if (current.hit === null) emptyClick(current.leaves, context);
        else {
          // A click on a container of the selection (V-27) applies its deferred scope change.
          if (current.leaves) context.execute({ type: 'setScope', id: null });
          context.execute({ type: 'setSelection', ids: [current.hit] });
        }
      }
      if (current.kind === 'duplicate' && current.inBox) {
        // A drag keeps the scope, which holds the selection; a click acts as on empty canvas.
        if (!current.moved) emptyClick(current.leaves, context);
      } else if (current.kind === 'duplicate') {
        // The Alt press's deferred scope change, then an Alt-click cycles (section 5); a drag
        // from a container of the selection keeps the scope (V-27).
        if (current.leaves && !(current.container && current.moved)) {
          context.execute({ type: 'setScope', id: null });
        }
        if (!current.moved) cycle(current, context);
      }
      // A click on an anchor or segment selects only it (M3 contract, section 5).
      if (current.kind === 'anchors' && !current.moved) {
        context.execute({ type: 'setPathSelection', anchors: current.click });
      }
      // An Alt-click retracts both handles, so the anchor becomes a corner.
      if (current.kind === 'pull' && !current.moved) {
        const { id, ref, side } = current;
        context.execute({ type: 'setPathHandle', id, anchor: ref, side, to: null, mirror: true });
      }
    } else if (current.kind === 'anchorMarquee') {
      editMarquee(current, event.point, context);
    } else if (current.kind === 'marquee') {
      current.current = event.point;
      if (distance(current.start, current.current) === 0) {
        // A click on empty canvas clears the selection; shift keeps it.
        if (!current.additive) context.execute({ type: 'setSelection', ids: [] });
        return;
      }
      // The scope's children inside a scope, else the page's (section 5).
      const hits = marqueeHits(
        context.query({ type: 'document' }),
        context.query({ type: 'activePage' }),
        boxOf(current.start, current.current),
        context.query({ type: 'scope' }),
        results,
      );
      const ids = current.additive
        ? [...new Set([...context.query({ type: 'selection' }), ...hits])]
        : hits;
      context.execute({ type: 'setSelection', ids });
    }
  }

  /**
   * The release of an anchor marquee (M3 contract, section 5): the anchors whose page point lies
   * in the closed box become the anchor selection, Shift adds. A click without movement on the
   * fill clears the anchor selection; on empty canvas it ends edit mode, as the M2 click there
   * does (the selection clears, Shift keeps it, and a press outside the scope leaves it).
   */
  function editMarquee(
    current: Extract<SelectState, { kind: 'anchorMarquee' }>,
    end: PagePoint,
    context: ToolContext,
  ): void {
    current.current = end;
    if (distance(current.start, end) === 0) {
      if (current.canvas) {
        if (current.additive) context.execute({ type: 'exitPathEdit' });
        else context.execute({ type: 'setSelection', ids: [] });
        if (current.leaves) context.execute({ type: 'setScope', id: null });
      } else if (!current.additive) {
        context.execute({ type: 'setPathSelection', anchors: [] });
      }
      return;
    }
    const overlay = context.query({ type: 'pathOverlay' });
    if (overlay === null) return;
    const box = boxOf(current.start, end);
    const inside = ({ x, y }: PagePoint) =>
      x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
    const hits = overlay.subpaths.flatMap((subpath, s) =>
      subpath.anchors.flatMap((anchor, a) =>
        inside(anchor.point) ? [{ subpath: s, anchor: a }] : [],
      ),
    );
    const before = current.additive ? (context.query({ type: 'pathEdit' })?.anchors ?? []) : [];
    context.execute({ type: 'setPathSelection', anchors: canonicalRefs([...before, ...hits]) });
  }

  /**
   * The segment double-click (M3 contract, section 5): inserts an anchor at the `t` of the
   * nearest flattened chord point when `0 < t < 1`, and selects the new anchor.
   */
  function insertAt(
    target: Readonly<{ subpath: number; segment: number }>,
    point: PagePoint,
    context: ToolContext,
  ): void {
    const edit = context.query({ type: 'pathEdit' })!;
    const document = context.query({ type: 'document' });
    const node = document.nodes[edit.id] as PathNodeV8;
    const { subpath, segment } = target;
    const t = segmentParameter(document, node, subpath, segment, point, zoomOf(context));
    if (!(t > 0 && t < 1)) return;
    const result = context.execute({ type: 'insertPathAnchor', id: edit.id, subpath, segment, t });
    if (result.ok) {
      context.execute({ type: 'setPathSelection', anchors: [{ subpath, anchor: segment + 1 }] });
    }
  }

  /** States with no gesture of their own. */
  const passive = (kind: SelectState['kind']) =>
    kind === 'marquee' ||
    kind === 'anchorMarquee' ||
    kind === 'held' ||
    kind === 'textDrag' ||
    kind === 'deep';

  return {
    input(event, context) {
      const modifiers = boxModifierKey(event);
      if (modifiers !== null) {
        if (state.kind === 'crop') {
          // V83-T3: Alt changes the fixed point at the last pointer position.
          if (state.last !== null) cropMove(state, { ...state.last, modifiers }, context);
          return true;
        }
        if (state.kind === 'gradient') {
          // V91-T2: Shift acts at the last pointer position.
          if (state.last !== null) gradientMove(state, { ...state.last, modifiers }, context);
          return true;
        }
        if (state.kind === 'corner') {
          // V107-T2: Alt acts at the last pointer position.
          if (state.last !== null) cornerMove(state, { ...state.last, modifiers }, context);
          return true;
        }
        if (state.kind === 'arc') {
          // V131-H4: Shift acts at the last pointer position.
          if (state.last !== null) arcMove(state, { ...state.last, modifiers }, context);
          return true;
        }
        if (state.kind === 'spacing') {
          // V148-T2: Alt and Shift act at the last pointer position; before the first update they
          // change only the sides the drag names.
          if (state.last === null) spacingState(state, modifiers, context);
          else spacingMove(state, { ...state.last, modifiers }, context);
          return true;
        }
        if (state.kind === 'deep') return true;
        if (state.kind !== 'resize') return false;
        const { last } = state;
        if (last !== null && reshapes(last, resizeModifiers(state, modifiers))) {
          pointerMove({ kind: 'pointermove', point: last.point, modifiers }, context);
        }
        return true;
      }
      if (event.kind === 'keydown') {
        if (event.key === 'Escape' && state.kind !== 'idle') {
          if (!passive(state.kind)) context.gesture.cancel();
          state = { kind: 'idle' };
          return true;
        }
        // V93-D8: no shortcut changes the document or selection under a waiting press.
        return state.kind === 'deep';
      }
      if (event.kind === 'pointerdown') {
        if (state.kind !== 'idle') return false;
        const edit = context.query({ type: 'pathEdit' });
        const cropped = crop?.target() ?? null;
        const graded = gradient?.target() ?? null;
        if (cropped !== null) cropDown(event, context, cropped);
        else if (graded !== null) gradientDown(event, context, graded);
        else if (context.query({ type: 'textEdit' }) !== null) textDown(event, context);
        else if (edit === null) pointerDown(event, context);
        else editDown(event, context, edit);
        return true;
      }
      if (event.kind === 'doubleclick') {
        if (state.kind !== 'idle') return false;
        // V83-T1: a double-click on the cropped image does nothing.
        const cropped = crop?.target() ?? null;
        if (cropped !== null && cropHit(cropped, event.point, 0) !== null) return true;
        // V91-T1: so does one where a press keeps gradient edit mode on.
        const graded = gradient?.target() ?? null;
        if (graded !== null && gradientAt(graded, event.point, context) !== null) return true;
        // In text edit mode a double-click inside the box selects the word at the point.
        const target = text?.current() ?? null;
        if (target !== null && insideEdited(target, event.point, context)) {
          const word = target.model.wordAt(caretAtPoint(target, event.point).offset);
          context.execute({ type: 'setTextSelection', anchor: word.start, focus: word.end });
          return true;
        }
        const edit = context.query({ type: 'pathEdit' });
        if (edit !== null) {
          // A double-click on a segment inserts an anchor there; on an anchor, a handle or the
          // fill it is consumed and does nothing (M3 contract, section 5).
          const zoom = zoomOf(context);
          const document = context.query({ type: 'document' });
          const target = pathTargetAt(document, edit, event.point, zoom, HANDLE_RADIUS / zoom);
          if (target?.kind === 'segment') insertAt(target, event.point, context);
          if (target !== null) return true;
        }
        return doubleClick(event.point, context);
      }
      if (!isMoveOrUp(event) || state.kind === 'idle') return false;
      if (state.kind === 'textDrag') {
        const current = state;
        if (event.kind === 'pointerup') state = { kind: 'idle' };
        textDrag(current, event.point, context);
        return true;
      }
      if (event.kind === 'pointermove') pointerMove(event, context);
      else pointerUp(event, context);
      return true;
    },
    reset() {
      state = { kind: 'idle' };
    },
    overlay(): ToolOverlay | null {
      return state.kind === 'marquee' || state.kind === 'anchorMarquee'
        ? deepFreeze({ kind: 'marquee', frame: boxOf(state.start, state.current) })
        : null;
    },
  };
}
