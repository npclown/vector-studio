import type {
  RenderCamera,
  RendererSceneSynchronization,
  TextLayoutPort,
} from '@vector-studio/contracts';
import {
  DOCUMENT_ERROR_CODES,
  MAX_TEXT_LENGTH,
  MAX_TEXT_SIZE,
  isValidId,
  TEXT_STYLE_KEYS,
  textStyleKeyOn,
  textStyleKeyPatch,
  textStyleOf,
  validateAnyDocument,
  type BooleanOp,
  type Color,
  type DocumentV8,
  type Effect,
  type ParseResult,
  type TextFlag,
  type TextStyleKey,
  type TextTraits,
  type TextListKind,
  type TextNodeV8,
  type NodeV8,
} from '@vector-studio/model';
import type { AbsoluteStart, SizeStart } from './draft.js';
import {
  copyFragment,
  fragmentPlainText,
  isFragmentText,
  pasteSource,
  pasteTargetOf,
} from './clipboard.js';
import { copiedStyle, type CopiedStyle } from './copy-style.js';
import { OutlineSceneReader } from './outline-scene.js';
import { buildCss } from './export-css.js';
import { buildExportScene, exportSceneToSvg, svgOmissions, type ExportSource } from './export.js';
import { isSvgText, svgToFragment, type SvgTextRun } from './svg-import.js';
import { ExpansionCache, expansionFailure, modeChanges } from './expansion.js';
import {
  applyEdit,
  applyGestureEdit,
  deepFreeze,
  refitGesture,
  TEXT_LINE_HEIGHT,
  type EditResult,
  type GestureEdit,
  DEFAULT_RECTANGLE_FILL,
} from './edits.js';
import {
  ExtensionRegistry,
  extensionApi,
  owned,
  toolOverlay,
  type RegisteredTool,
} from './extensions.js';
import {
  cropCommand,
  cropTarget,
  imageCropOverlay,
  movedCrop,
  type CropTarget,
} from './image-crop.js';
import {
  gradientOverlay,
  gradientSlot,
  gradientTarget,
  keepsSlot,
  sameSlot,
  type GradientTarget,
} from './gradient-edit.js';
import { arcHandles, arcTarget } from './arc-handles.js';
import { cornerHandles, cornerTarget } from './corner-handles.js';
import { spacingHandles, spacingTarget } from './spacing-handles.js';
import { findText } from './text-search.js';
import { readSelectionColors, selectionColorAt, type ColorsRead } from './selection-colors.js';
import { selectionSpacing } from './tidy.js';
import { boundsOf, instanceLayerAt, instanceLayerCorners, isLocked } from './hit-test.js';
import { stateBooleans } from './boolean-path.js';
import { BooleanResults } from './boolean-result.js';
import { distanceOverlay, distanceTarget } from './distances.js';
import { isFittingFrame } from './fit-command.js';
import { createEyedropperTool, sampleColor } from './eyedropper.js';
import { createCounterIdSource } from './ids.js';
import { canJoinPaths } from './join-command.js';
import {
  allAnchors,
  canonicalRefs,
  editablePath,
  pathEditOverlay,
  sameStructure,
} from './path-edit.js';
import { arrivingEnds, badRef, jointAnchors, readAnchorModel, refListShape } from './paths.js';
import {
  DEFAULT_KEYMAP,
  effectiveKeymap,
  eventChord,
  isModifierKey,
  isSpaceKey,
  typesOtherOnDigit,
  validateLayer,
  type CanonicalBinding,
} from './keymap.js';
import { canAlign, canDistribute, canTidy, copyOffset } from './arrange.js';
import { takesSwap } from './swap-command.js';
import { SceneProjector, fillOutline, type EffectProjection } from './projector.js';
import {
  styleKeyOnOver,
  TextLayoutCache,
  layoutRequest,
  nodeText,
  paragraphAt,
  requestRun,
  styleBefore,
  textLength,
  LIST_LEVELS,
  touchedParagraphs,
  type TextLayouter,
} from './text.js';
import { emptySplit, probeNow, textProbe, type RelayoutSplit } from './text-probe.js';
import {
  caretAfterInsertion,
  clampCaret,
  createCaretModel,
  deletionRange,
  moveCaret,
  selectAll,
  textStops,
  type CaretModel,
  type TextEditKeyAction,
} from './text-caret.js';
import {
  DEFAULT_TEXT_STYLE,
  checkTextStyle,
  editableText,
  nodeTarget,
  pendingParentHolds,
  pendingNode,
  pendingParagraphs,
  pendingTarget,
  textEditOverlay,
  type TextEditTarget,
  type TextToolSupport,
} from './text-edit.js';
import { normalizeInputText, textKeyRoute } from './text-input.js';
import { POLYGON_SIDES, isPolygonSides } from './freehand.js';
import { STAR_TYPE } from './star.js';
import {
  createBoxTool,
  createLineTool,
  createPathTool,
  createPencilTool,
  createPolygonTool,
  createSelectTool,
  createTextTool,
  selectionHandles,
  type GradientSupport,
  type ImageCropSupport,
} from './tools.js';
import {
  ancestors,
  childrenOf,
  documentClipViolation,
  documentIsolationViolation,
  documentTree,
  isContainer,
  scopeAbove,
  isGroup,
  outsideBooleans,
  nodePath,
  pageOf,
  isSection,
} from './tree.js';
import type {
  BooleanState,
  AlignEdge,
  Command,
  CommandResult,
  DocumentChangeCause,
  DistributeAxis,
  DocumentCommand,
  Editor,
  EditorErrorCode,
  EditorEvent,
  EditorGesture,
  EditorSnapshot,
  Extension,
  ExtensionSummary,
  IdSource,
  InputEvent,
  KeyBinding,
  PagePoint,
  PathAnchorRef,
  GradientEditState,
  ImageCropState,
  PathCommands,
  PathEditState,
  Platform,
  Query,
  QueryResult,
  ReorderOp,
  SnapOverlay,
  SelectionSpacing,
  TextMatch,
  SpacingDrag,
  TextCaret,
  TextEditPending,
  TextEditState,
  TextStyle,
  ToolApi,
  ToolGesture,
  ToolId,
  ToolOverlay,
  ViewportSize,
} from './types.js';

// Editor core (P5 plan, section 4): commands, transactions, history, gestures and session; the
// pages, active page and selection rules of the MVP M1 contract (sections 3 and 6).

export type EditorOptions = Readonly<{
  /** A document value; it is validated like `loadDocument`. Defaults to an empty document. */
  document?: unknown;
  /** Defaults to a counter, `node-1`, `node-2`, ... */
  ids?: IdSource;
  /** Registered once; a malformed or conflicting registration throws (P5 plan, section 5). */
  extensions?: readonly Extension[];
  /** The host keymap layer (M2 contract, section 7); an invalid layer throws. Defaults to empty. */
  keymap?: readonly KeyBinding[];
  /** What `Mod` resolves to: `Meta` on `'mac'`, else `Ctrl`. Defaults to `'other'`. */
  platform?: Platform;
  /**
   * The text layout port (M6a contract, section 5), subscribed once for the editor's lifetime;
   * a port whose `portVersion` is not 0 throws. Without it, edits that need a layout fail with
   * `editor.no-text-layout` and `textLayout` is null.
   */
  textLayout?: TextLayoutPort;
  /**
   * The text tool style (M6b contract, M6b-S2), checked as `setTextToolStyle` checks it; an
   * invalid style throws. Defaults to Arial 16 black (M6b-Q7 (a)).
   */
  textStyle?: TextStyle;
  /**
   * V-25 slice 3: when true, the rectangle, ellipse, frame, line and path tools set the tool to
   * `select` after each node they create, as design tools do; the text tool always does (M6b-Q5
   * (a)). Defaults to false, the M2 behaviour: a drawing tool stays active.
   */
  returnToSelect?: boolean;
  /**
   * E41 contract, E41-S6: when true, the scene the editor projects to an attached renderer
   * carries node effects (drop shadows, layer blur), which needs a renderer on `effects: 'v0'`.
   * `'v1'` (V-36 contract, V36-S5) adds inner shadows and background blur and needs a renderer
   * on `effects: 'v1'`; under `true` those kinds are left out of the scene. Defaults to false:
   * effects stay in the document and are not drawn.
   */
  projectEffects?: boolean | 'v1';
  /**
   * V-35 contract, V35-P4: when true, the scene the editor projects to an attached renderer
   * carries blend modes, which needs a renderer on `blend: 'v0'`. Defaults to false: every node
   * and fill draws as `normal`.
   */
  projectBlend?: boolean;
  /**
   * V-32 contract, V32-S4: when true, the scene the editor projects to an attached renderer
   * carries image fills as image paints, which needs a renderer on `paints: 'image'` and an
   * `imageSource`. Defaults to false: an image fill projects as no fill, and the editor raises
   * `editor.renderer-unsupported` (`unsupported-feature`) naming those nodes once per renderer
   * attachment and page. Export always draws images.
   */
  projectImages?: boolean;
  /**
   * V-25 slice 4: when true, the drawing tools create a node in the innermost frame under the
   * press point (inside the scope when it holds the point), and a select-tool move that ends with
   * the pointer over a frame moves the dragged nodes into it, or out of their frame onto the
   * page, in the same undo step (`moveNodes`, page placement kept). A group's child stays in its
   * group, and a top-level frame enters only a frame that holds its whole box. A section takes
   * nodes as a frame does (V174-E5). Defaults to false (M2-Q10: no adoption).
   */
  adoptIntoFrames?: boolean;
  /**
   * V-25 slice 8: the stroke colour of a line or path the line and path tools create, from the
   * document, the active page and the first point; null (or no function, the default) keeps the
   * command's default stroke (black). A throw or a value that is not a colour counts as null.
   */
  drawStrokeColor?: (document: DocumentV8, page: string, point: PagePoint) => Color | null;
}>;

/** A tool receives input and acts only through the editor's commands and the gesture API. */
export interface Tool {
  /**
   * Returns whether the tool consumed the event (M2-I2, M2-I3): a key it has state for, or a
   * pointer event it acted on. Tools receive no wheel or `pointercancel` event.
   */
  input(event: InputEvent, context: ToolContext): boolean;
  /** Drops drag and overlay state, for example when the tool is switched away. Must issue no command. */
  reset(): void;
  /**
   * V-105: a `pointercancel` ended the press, if one was held. A tool that keeps work across
   * presses drops only what the cancelled press began; without this method the editor calls
   * `reset`. Must issue no command.
   */
  cancelPress?(): void;
  overlay(): ToolOverlay | null;
}

export interface ToolContext {
  execute(command: Command): CommandResult;
  query<Q extends Query>(query: Q): QueryResult<Q>;
  gesture: GestureControl;
  /**
   * Sets the snap overlay of the active gesture (M2 contract, section 4.2); ignored without one.
   * The editor clears it when the gesture commits or cancels.
   */
  snap(overlay: SnapOverlay | null): void;
  /**
   * Package-internal: sets the `drag` of the `spacingHandles` query (V148-H4); ignored without an
   * active gesture. The editor clears it when the gesture commits or cancels.
   */
  spacing(drag: SpacingDrag | null): void;
  /**
   * Package-internal: the document that `command` gives on the pre-gesture document (V148-T2), or
   * null without an active gesture and when it is refused. It changes nothing.
   */
  trial(command: DocumentCommand): DocumentV8 | null;
}

/**
 * A pointer drag (plan section 4.2). Updates change the live document without history; commit
 * records one undo step from the pre-gesture state; cancel restores that state. Events are held
 * during `input`, so a tool's drag cannot end under it; a caller outside `input` checks `active`
 * after `update`, because a listener's command can end the drag. While an IME composition (the
 * text gesture, MVP M6b contract, section 7.1) is active, `active` is true and the methods are
 * inert: `begin` returns false, `update`, `replace` and `edit` fail with
 * `editor.gesture-active`, and `commit` and `cancel` do nothing.
 */
export interface GestureControl {
  readonly active: boolean;
  /** Returns false while another gesture is active. */
  begin(): boolean;
  /**
   * Applies an absolute command to the live document, so updates accumulate. A relative command
   * (`rotateNodes`, M2 section 4) fails with `editor.invalid-command`: it goes through `replace`.
   */
  update(command: DocumentCommand): CommandResult;
  /**
   * Restores the pre-gesture document, applies `commands` in order and makes the result the live
   * document, discarding every earlier update and replace of this gesture (M2 contract, S1). A
   * failing command leaves the live document as it was.
   */
  replace(commands: readonly DocumentCommand[]): CommandResult;
  /**
   * Package-internal: an update no public command expresses. A resize, a mirror and a
   * multi-selection map start from the pre-gesture state, as `replace` does (V-111, V-113); a
   * line drag applies like `update`.
   */
  edit(edit: GestureEdit): CommandResult;
  commit(): void;
  cancel(): void;
}

type HistoryEntry = Readonly<{
  before: DocumentV8;
  after: DocumentV8;
  touched: readonly string[];
  /**
   * For the scene projector only (E26-U4): the IDs whose node object differs between `before`
   * and `after`, a superset of `touched`, which a gesture filters by value; absent when equal.
   */
  projected?: readonly string[];
  /**
   * The IDs the ID source returned for the step (M7 contract, section 6): an undo or redo
   * replaces the nodes under them, so they leave the rule (1) link set as a new draw does.
   */
  drawn: readonly string[];
  /**
   * The caret entry of a text step (M6b contract, section 8.1): the edited node and its caret
   * before and after the step, restored by undo and redo while edit mode is on that node
   * (section 8.3); null for every other step. Never serialized.
   */
  caret: TextCaretEntry | null;
  /**
   * The selection before and after a step that sets it (E41-B3: `booleanNodes`), restored by
   * undo and redo; absent for every other step, which keeps the current selection.
   */
  selection?: Readonly<{ before: readonly string[]; after: readonly string[] }>;
  /** V55-C6: the page an undo activates when it removes the active page (`duplicatePage`). */
  undoPage?: string;
}>;

type TextCaretEntry = Readonly<{ id: string; before: TextCaret; after: TextCaret }>;

/**
 * The kind of a text step (M6b contract, section 8.2), as its caller knows it: `insert` (a
 * `textinput`, or the first text of a pending node), `replace` (an insertion over a non-empty
 * selection: a new step that later insertions may merge into), `backward` and `forward` (a
 * Backspace or Delete of one cluster, M6b-Q13 (a)), and `own` for a step that neither merges
 * nor takes a merge (an LF, a word deletion, a deletion of a non-empty selection).
 */
type TextStepKind = 'insert' | 'replace' | 'backward' | 'forward' | 'own';

/**
 * The open merge of section 8.2: the top undo entry, made by text input in this edit session,
 * and the kind that may still merge into it. Any break clears it.
 */
type TextMerge = Readonly<{ entry: HistoryEntry; kind: 'insert' | 'backward' | 'forward' }>;

/**
 * The first digit of an opacity (V-73 contract, V73-K3): when it was pressed, and the undo step it
 * recorded, or null when it changed nothing.
 */
type OpacityFirst = Readonly<{ digit: number; time: number; entry: HistoryEntry | null }>;

/** V73-K3: the longest time from the first digit to the second, in milliseconds. */
const OPACITY_PAIR_MS = 1000;

function hasPage(document: DocumentV8, id: string): boolean {
  return document.pages.some((page) => page.id === id);
}

/**
 * The active page after a change from `previous` to `next` (M1 contract, section 3): `page` while
 * `next` holds it, else the page now at its index, else the last one.
 */
function followPage(previous: DocumentV8, next: DocumentV8, page: string): string {
  if (hasPage(next, page)) return page;
  const index = previous.pages.findIndex((entry) => entry.id === page);
  return next.pages[Math.min(index, next.pages.length - 1)]!.id;
}

/** Adds an update's V-34 placement targets to the gesture (section 4.1). */
function collectLayoutMarks(gesture: Gesture, result: EditResult): void {
  if (!result.ok) return;
  result.placed?.forEach((id) => gesture.placed.add(id));
  result.starts?.forEach((start, id) => gesture.starts.set(id, start));
  result.sizes?.forEach((start, id) => gesture.sizes.set(id, start));
}

type Gesture = {
  base: DocumentV8;
  touched: Set<string>;
  updated: boolean;
  /** The selection when the gesture began, restored on cancel (M2 contract, section 2). */
  selection: readonly string[];
  /** Path edit mode when the gesture began; its anchor selection is restored on cancel. */
  pathEdit: PathEditState | null;
  /** The mode this is a drag of, crop (V83-E3) or gradient edit (V91-E1), which it ends with. */
  mode: 'crop' | 'gradient' | null;
  /**
   * The IDs the gesture's updates and replaces accepted, each judged against the document its
   * draw ran on (M7 contract, section 6), discarded steps included.
   */
  accepted: string[];
  /** The composition when this is the text gesture (M6b contract, section 7.1), else null. */
  text: TextGesture | null;
  /** V149-L0: the gesture of `Editor.beginGesture`, which no tool and no canvas press owns. */
  host: boolean;
  /** V-34 section 4.1: placement targets of the updates, for the commit's pass. */
  placed: Set<string>;
  /** V78-P2: how the updates mapped absolute children. */
  starts: Map<string, AbsoluteStart>;
  /** V147-E2: the frames that updates gave a variable's size. */
  sizes: Map<string, SizeStart>;
  /** V48-E1: whether each placed node keeps its index at the commit's pass. */
  indexed: Map<string, boolean>;
};

/**
 * The text gesture's record (M6b contract, section 7.1): text edit mode when the composition
 * began (its `composition` null), restored on cancel; the replaced range `[start, end)` of the
 * pre-gesture text (the selection then, possibly empty); and the open merge then, which the
 * commit merges into by section 8.2 (the gesture's own updates are document changes, which
 * clear `textMerge`).
 */
type TextGesture = Readonly<{
  edit: TextEditState;
  start: number;
  end: number;
  merge: TextMerge | null;
}>;

/** The zoom range (M2-Q2). */
export const ZOOM_MIN = 1 / 64;
export const ZOOM_MAX = 256;
/** The zoom-to-fit padding: 32 CSS px on each side (M2-Q2). */
const FIT_PADDING = 64;
/**
 * V31-E2b: whether a document change from `previous` locked `id` (it or an ancestor), which
 * ends path or text edit mode on it, as `exitScope` does.
 */
function becameLocked(
  previous: DocumentV8 | null | undefined,
  document: DocumentV8,
  id: string,
): boolean {
  return previous != null && !isLocked(previous, id) && isLocked(document, id);
}

const DEFAULT_VIEWPORT: RenderCamera = deepFreeze({ position: { x: 0, y: 0 }, zoom: 1 });
const DOCUMENT_COMMANDS = new Set([
  'createRectangle',
  'createEllipse',
  'createShape',
  'createLine',
  'createFrame',
  'createSection',
  'createPath',
  'createCustomNode',
  'setFrames',
  'setNodeProps',
  'setNodeShape',
  'convertToPath',
  'setLayerState',
  'setAspectLock',
  'setExportSettings',
  'setStyle',
  'pasteStyle',
  'deleteNodes',
  'groupNodes',
  'booleanNodes',
  'flattenNodes',
  'outlineStrokes',
  'simplifyPaths',
  'addEffect',
  'setEffect',
  'removeEffect',
  'addFill',
  'setFill',
  'replaceColor',
  'removeFill',
  'moveFill',
  'addStroke',
  'setStroke',
  'removeStroke',
  'moveStroke',
  'swapFillStroke',
  'setLayout',
  'addAutoLayout',
  'removeAutoLayout',
  'ungroupNodes',
  'moveNodes',
  'createSymbol',
  'createInstance',
  'detachInstances',
  'setInstanceText',
  'clearInstanceText',
  'combineAsVariants',
  'setVariantProperties',
  'setInstanceVariant',
  'swapInstance',
  'setInstanceOverride',
  'setInstanceTypography',
  'resetInstanceOverrides',
  'addComponentProperty',
  'renameComponentProperty',
  'removeComponentProperty',
  'moveComponentProperty',
  'setPreferredValues',
  'setInstanceExposed',
  'setPropertyRef',
  'setInstanceProperty',
  'addPage',
  'duplicatePage',
  'removePage',
  'renamePage',
  'movePage',
  'setGuides',
  'setPageCanvas',
  'rotateNodes',
  'alignNodes',
  'distributeNodes',
  'tidyNodes',
  'spaceNodes',
  'flipNodes',
  'scaleNodes',
  'fitFrames',
  'reorderNodes',
  'nudgeNodes',
  'duplicateNodes',
  'paste',
  'pasteReplace',
  'movePathAnchors',
  'setPathHandle',
  'insertPathAnchor',
  'removePathAnchors',
  'closePathSubpath',
  'openPathSubpath',
  // V-177 contract, sections 3 and 4.
  'bendPathSegment',
  'cutPathAnchors',
  'joinPathEnds',
  'joinPaths',
  'createText',
  'setText',
  'setTextStyle',
  'setTextList',
  'indentTextList',
  'setTextProps',
  'refitText',
  // V-154 contract, V154-E2.
  'replaceText',
  // V-32 contract, V32-E2.
  'insertImages',
  'setImageFill',
  'setImagePaint',
  // V-39 contract, section 3.
  'createColorStyle',
  'updateColorStyle',
  'removeColorStyle',
  // V-81 contract, section 3.
  'createTextStyle',
  'updateTextStyle',
  'removeTextStyle',
  'createEffectStyle',
  'updateEffectStyle',
  'removeEffectStyle',
  'createGridStyle',
  'updateGridStyle',
  'removeGridStyle',
  'createVariable',
  'updateVariable',
  'removeVariable',
  'addVariableMode',
  'renameVariableMode',
  'removeVariableMode',
  'setVariableMode',
  'setNodeVariableMode',
  // V-178 contract, section 4.
  'reorderTable',
  'renameTableEntries',
  'bindProperty',
]);

/**
 * Relative commands (M2 contract, section 4, S1): inside a gesture they go through `replace`,
 * and `update` rejects them so a drag never compounds. Later M2 units add their commands here.
 */
const RELATIVE_COMMANDS: ReadonlySet<string> = new Set([
  'rotateNodes',
  'nudgeNodes',
  'alignNodes',
  'distributeNodes',
  'tidyNodes',
  'spaceNodes',
  'flipNodes',
  'scaleNodes',
  'fitFrames',
  'reorderNodes',
  'simplifyPaths',
  // V153-C3.
  'replaceColor',
  // MVP M3 contract, section 3 (M3-Q10).
  'movePathAnchors',
  'setPathHandle',
  'insertPathAnchor',
  'removePathAnchors',
  'closePathSubpath',
  'openPathSubpath',
  // V-177 contract, section 3.
  'bendPathSegment',
  'cutPathAnchors',
  'joinPathEnds',
]);

/** V94-K6: the actions that need a selection and do nothing in path, crop and gradient edit mode. */
const LAYER_ACTIONS: ReadonlySet<string> = new Set([
  'rename',
  'frameSelection',
  'sectionSelection',
  'swapFillStroke',
  // V129-L4.
  'flatten',
  // V177-K1; path edit mode has a meaning of its own for it.
  'joinPaths',
  // V145-K1.
  'createComponent',
  // V151-K1.
  'tidy',
  // V156-K1.
  'pasteReplace',
  'rotate90',
  'fitFrame',
  'goToMainComponent',
]);

/** The actions a key repeat does not run again; it is consumed. */
const ONCE_PER_PRESS: ReadonlySet<string> = new Set([
  'toggleTextStyle',
  'toggleTextList',
  'flip',
  'outlineStroke',
  'simplify',
  'selectParent',
  // V94-K6.
  'rename',
  'frameSelection',
  'sectionSelection',
  'swapFillStroke',
  // V129-L4.
  'flatten',
  // V177-K3.
  'joinPaths',
  'cutPath',
  'showShortcuts',
  // V98-E1.
  'showCommands',
  // V154-E6.
  'showFind',
  // V145-K1; a held Enter would open and close a shape's points in turn (P4).
  'createComponent',
  'enterScope',
  // V151-K1.
  'tidy',
  // V156-K1.
  'pasteReplace',
  'rotate90',
  'fitFrame',
  'goToMainComponent',
  // V155-C3; a held key would make the canvas flicker.
  'toggleOutlineView',
  'togglePixelGrid',
]);

/**
 * The commands that commit an active text gesture first by the forced end (M6b contract,
 * section 7.3), then run on the committed document: every document command, `undo`, `redo`,
 * `loadDocument`, `setTool`, `setSelection`, `setScope`, `enterTextEdit`, `enterPathEdit`,
 * `enterImageCrop` (V83-E3), `enterGradientEdit` (V91-E1), `exitTextEdit`, `endComposition`, `setActivePage` (also to the
 * current page), `toggleTextStyle` (V49-E2), `toggleTextList` (V70-E5) and `shiftTextListLevel` (V112-E4). The input paths
 * (`pointercancel`, a press, an acting edit-mode key) end it in `dispatch`.
 */
const FORCED_END_COMMANDS: ReadonlySet<string> = new Set([
  ...DOCUMENT_COMMANDS,
  'undo',
  'redo',
  'loadDocument',
  'setTool',
  'setSelection',
  'setScope',
  'enterTextEdit',
  'enterPathEdit',
  'enterImageCrop',
  'enterGradientEdit',
  'exitTextEdit',
  'endComposition',
  'setActivePage',
  'toggleTextStyle',
  'toggleTextList',
  'shiftTextListLevel',
]);

/** Extension commands may nest this deep through `runCommand` (P5-U5). */
const MAX_EXTENSION_DEPTH = 16;

const ERROR_CODES: ReadonlySet<string> = new Set<EditorErrorCode>([
  ...DOCUMENT_ERROR_CODES,
  'editor.invalid-command',
  'editor.unknown-node',
  'editor.unknown-tool',
  'editor.duplicate-id',
  'editor.nothing-to-undo',
  'editor.nothing-to-redo',
  'editor.invalid-camera',
  'editor.unknown-command',
  'editor.extension-failed',
  'editor.unknown-page',
  'editor.invalid-index',
  'editor.last-page',
  'editor.invalid-parent',
  'editor.not-siblings',
  'editor.not-a-group',
  'editor.invalid-mask-source',
  'editor.clip-depth',
  'editor.isolation-depth',
  'editor.no-viewport-size',
  'editor.too-few-nodes',
  'editor.invalid-scope',
  'editor.invalid-keymap',
  'editor.empty-clipboard',
  'editor.invalid-clipboard',
  'editor.unsupported-clipboard',
  'editor.not-a-path',
  'editor.not-a-shape',
  'editor.invalid-path-ref',
  'editor.too-few-anchors',
  'editor.empty-path',
  'editor.no-path-edit',
  'editor.not-a-symbol',
  'editor.not-an-instance',
  'editor.nested-symbol',
  'editor.symbol-cycle',
  'editor.invalid-expansion',
  'editor.expansion-limit',
  'editor.not-a-text-node',
  'editor.invalid-text-range',
  'editor.no-text-layout',
  'editor.no-text-edit',
  'editor.gesture-active',
  'editor.shape-unsupported',
  'editor.boolean-unsupported',
  'editor.boolean-empty',
  'editor.boolean-too-large',
  'editor.boolean-failed',
  'editor.no-stroke',
  'editor.outline-too-large',
  'editor.outline-failed',
  'editor.effect-limit',
  'editor.fill-limit',
  'editor.stroke-limit',
  'editor.image-invalid',
  'editor.image-too-large',
  'editor.image-no-target',
  'editor.gradient-no-target',
  'editor.invalid-svg',
  'editor.empty-svg',
  'editor.invalid-property',
]);

/**
 * A frozen copy of an extension command's result, or null when it is not a `CommandResult`
 * with a known code and, on success, IDs of nodes in `document`.
 */
function extensionResult(value: unknown, document: DocumentV8): CommandResult | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.ok === true) {
    if (!Array.isArray(record.ids)) return null;
    const ids = [...(record.ids as unknown[])];
    const real = ids.every((id) => typeof id === 'string' && Object.hasOwn(document.nodes, id));
    return real ? deepFreeze({ ok: true, ids: ids as string[] }) : null;
  }
  if (record.ok !== false || typeof record.code !== 'string' || !ERROR_CODES.has(record.code)) {
    return null;
  }
  const code = record.code as EditorErrorCode;
  return deepFreeze(
    typeof record.path === 'string' ? { ok: false, code, path: record.path } : { ok: false, code },
  );
}

type CommandFailure = Extract<CommandResult, { ok: false }> & Readonly<{ path: string }>;

function failure(code: EditorErrorCode, path?: string): CommandResult {
  return path === undefined ? { ok: false, code } : { ok: false, code, path };
}

function isCamera(value: unknown): value is RenderCamera {
  const camera = value as RenderCamera | null;
  return (
    typeof camera === 'object' &&
    camera !== null &&
    typeof camera.position === 'object' &&
    camera.position !== null &&
    Number.isFinite(camera.position.x) &&
    Number.isFinite(camera.position.y) &&
    Number.isFinite(camera.zoom) &&
    camera.zoom > 0
  );
}

function isPoint(value: unknown): value is PagePoint {
  const point = value as PagePoint | null;
  return (
    typeof point === 'object' &&
    point !== null &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y)
  );
}

const optional = (value: unknown, type: 'string' | 'boolean') =>
  value === undefined || typeof value === type;

/** The M2-I1 input kinds; any other shape is malformed (`editor.invalid-command` at `/event`). */
function isInputEvent(value: unknown): value is InputEvent {
  const event = value as Record<string, unknown> | null;
  if (typeof event !== 'object' || event === null) return false;
  // Text input and composition carry no modifiers (MVP M6b contract, section 5.3).
  if (event.kind === 'textinput') return typeof event.text === 'string';
  if (event.kind === 'compositionstart') return true;
  if (event.kind === 'compositionupdate' || event.kind === 'compositionend') {
    return typeof event.data === 'string';
  }
  const modifiers = event.modifiers as Record<string, unknown> | null;
  if (
    typeof modifiers !== 'object' ||
    modifiers === null ||
    !['shift', 'alt', 'meta', 'ctrl'].every((key) => typeof modifiers[key] === 'boolean')
  ) {
    return false;
  }
  switch (event.kind) {
    case 'keydown':
      return (
        typeof event.key === 'string' &&
        optional(event.code, 'string') &&
        optional(event.repeat, 'boolean') &&
        optional(event.composing, 'boolean') &&
        optional(event.ime, 'boolean') &&
        (event.time === undefined || Number.isFinite(event.time))
      );
    case 'keyup':
      return typeof event.key === 'string' && optional(event.code, 'string');
    case 'pointerdown':
      return isPoint(event.point) && (event.button === undefined || Number.isInteger(event.button));
    case 'pointermove':
    case 'pointerup':
    case 'doubleclick':
      return isPoint(event.point);
    case 'wheel':
      return isPoint(event.point) && Number.isFinite(event.deltaX) && Number.isFinite(event.deltaY);
    case 'pointercancel':
      return true;
    default:
      return false;
  }
}

/** A frozen copy with only the fields of its kind, never the host's objects. */
function copyInput(event: InputEvent): InputEvent {
  if (event.kind === 'textinput') return deepFreeze({ kind: event.kind, text: `${event.text}` });
  if (event.kind === 'compositionstart') return deepFreeze({ kind: event.kind });
  if (event.kind === 'compositionupdate' || event.kind === 'compositionend') {
    return deepFreeze({ kind: event.kind, data: `${event.data}` });
  }
  const { shift, alt, meta, ctrl } = event.modifiers;
  const modifiers = { shift, alt, meta, ctrl };
  const point = (at: PagePoint) => ({ x: at.x + 0, y: at.y + 0 });
  const copy = ((): InputEvent => {
    switch (event.kind) {
      case 'keydown':
        return {
          kind: event.kind,
          key: event.key,
          ...(event.code === undefined ? {} : { code: event.code }),
          repeat: event.repeat ?? false,
          composing: event.composing ?? false,
          ...(event.ime === undefined ? {} : { ime: event.ime }),
          ...(event.time === undefined ? {} : { time: event.time }),
          modifiers,
        };
      case 'keyup':
        return {
          kind: event.kind,
          key: event.key,
          ...(event.code === undefined ? {} : { code: event.code }),
          modifiers,
        };
      case 'pointerdown':
        return {
          kind: event.kind,
          point: point(event.point),
          button: event.button ?? 0,
          modifiers,
        };
      case 'wheel':
        return {
          kind: event.kind,
          point: point(event.point),
          deltaX: event.deltaX + 0,
          deltaY: event.deltaY + 0,
          modifiers,
        };
      case 'pointercancel':
        return { kind: event.kind, modifiers };
      default:
        return { kind: event.kind, point: point(event.point), modifiers };
    }
  })();
  return deepFreeze(copy);
}

/** A copy of a snap overlay with plain points, never the tool's objects. */
function structuredCopy(overlay: SnapOverlay): SnapOverlay {
  const segment = (s: SnapOverlay['guides'][number]) => ({
    a: { x: s.a.x + 0, y: s.a.y + 0 },
    b: { x: s.b.x + 0, y: s.b.y + 0 },
  });
  return {
    guides: overlay.guides.map(segment),
    gaps: overlay.gaps.map(segment),
    angle: overlay.angle,
  };
}

const clampZoom = (zoom: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));

function nodeIn(document: DocumentV8, id: string) {
  return Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;
}

/** Whether node `id` differs between two documents; a node in only one of them differs. */
function nodeDiffers(a: DocumentV8, b: DocumentV8, id: string): boolean {
  const x = nodeIn(a, id);
  const y = nodeIn(b, id);
  if (x === y) return false;
  return x === undefined || y === undefined || JSON.stringify(x) !== JSON.stringify(y);
}

/** Whether two documents have the same pages, children orders included. */
function samePages(a: DocumentV8, b: DocumentV8): boolean {
  return a.pages === b.pages || JSON.stringify(a.pages) === JSON.stringify(b.pages);
}

/** The rule (1) links of a clipboard copied in an earlier generation: none (M7, section 6). */
const NO_LINKS: ReadonlySet<string> = new Set();

function sorted(ids: Iterable<string>): string[] {
  return [...new Set(ids)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Validated by the caller like any initial document, so a bad ID source fails at creation. */
function emptyDocument(ids: IdSource): DocumentV8 {
  return {
    schemaVersion: 8,
    id: ids(),
    pages: [{ id: ids(), name: 'Page 1', children: [] }],
    nodes: {},
  };
}

/** A frozen plain copy of `next`, without its typing style (V49-E2) when `dropTyping`. */
function freezeTextEdit(next: TextEditState, dropTyping = false): TextEditState {
  return deepFreeze({
    id: next.id,
    pending:
      next.pending === null
        ? null
        : {
            ...next.pending,
            frame: { ...next.pending.frame },
            style: { ...next.pending.style },
          },
    anchor: next.anchor,
    focus: next.focus,
    affinity: next.affinity,
    composition: next.composition === null ? null : { ...next.composition },
    ...(next.typing === undefined || dropTyping ? {} : { typing: { ...next.typing } }),
  });
}

/**
 * The selection rule of section 6: nodes of `page` only, in order, without repeats, and a node
 * whose ancestor is also listed is dropped (the ancestor wins).
 */
function normalizeSelection(
  document: DocumentV8,
  page: string,
  ids: readonly string[],
): string[] | null {
  const tree = documentTree(document);
  const unique = [...new Set(ids)];
  if (unique.some((id) => typeof id !== 'string' || pageOf(tree, id) !== page)) return null;
  const listed = new Set(unique);
  return unique.filter((id) => !ancestors(tree, id).some((node) => listed.has(node.id)));
}

/** The `effectKinds` query (V-36 contract, section 6), in panel order. */
const EFFECT_KINDS_V0: readonly Effect['kind'][] = Object.freeze(['dropShadow', 'layerBlur']);
const EFFECT_KINDS_V1: readonly Effect['kind'][] = Object.freeze([
  'dropShadow',
  'innerShadow',
  'layerBlur',
  'backgroundBlur',
]);

class EditorCore implements Editor {
  private document: DocumentV8;
  private activePage: string;
  private revision = 0;
  private selection: readonly string[] = Object.freeze([]);
  private tool: ToolId = 'select';
  private viewport: RenderCamera = DEFAULT_VIEWPORT;
  private viewportSize: ViewportSize | null = null;
  /** Navigation state (M2 contract, section 3): Space held, and the grabbed page point of a pan. */
  private spaceHeld = false;
  /** V98-E3: a primary or middle press is held, whatever it does (a drag, a marquee, a pan). */
  private pressHeld = false;
  /** Whether Alt was held at the last drag's release and is not up yet (V47-K2). */
  private altHeld = false;
  /** V93-K3: whether a Tab consumed here is still held, and whether Tab is the browser's. */
  private tabHeld = false;
  private tabReleased = false;
  private pan: { grab: PagePoint } | null = null;
  private readonly platform: Platform;
  /** The defaults and extension layers, fixed at creation, and the host layer. */
  private readonly fixedLayers: readonly (readonly CanonicalBinding[])[];
  private hostLayer: readonly CanonicalBinding[];
  private keymap: readonly CanonicalBinding[] = Object.freeze([]);
  private keymapKey = '[]';
  private bindings = new Map<string, CanonicalBinding>();
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private gestureState: Gesture | null = null;
  private snapshot: EditorSnapshot;
  private readonly listeners = new Set<(event: EditorEvent) => void>();
  private readonly pending: EditorEvent[] = [];
  private draining = false;
  private projector: SceneProjector | null = null;
  private reportTo: EditorEvent[] | null = null;
  /** The layout generation changes met during a projector action (M6c-P4), run at its end. */
  private relayoutPending = 0;
  /** V115-T5: the truncated text the projector last drew whole, or null. */
  private wholeText: string | null = null;
  private renderer: RendererSceneSynchronization | null = null;
  private holding = false;
  private overlay: ToolOverlay | null = null;
  private overlayKey = 'null';
  /** The snap overlay (M2 contract, section 4.2) and whether snapping is on. */
  private snap: SnapOverlay | null = null;
  private snapKey = 'null';
  private snapping = true;
  /** The spacing drag of the select tool (V148-H4), or null. */
  private spacing: SpacingDrag | null = null;
  /** The last `selectionSpacing` result with what it was read from. */
  private spacingRead: Readonly<{
    document: DocumentV8;
    selection: readonly string[];
    value: SelectionSpacing | null;
  }> | null = null;
  /** The last `findText` result with what it was read from. */
  private found: Readonly<{
    document: DocumentV8;
    find: string;
    matchCase: boolean | undefined;
    page: string | undefined;
    value: readonly TextMatch[];
  }> | null = null;
  /** The last `selectionColors` result with what it was read from. */
  private colorsRead: Readonly<{
    document: DocumentV8;
    selection: readonly string[];
    value: ColorsRead | null;
  }> | null = null;
  /** V-38 contract, V38-C3: the host's rulers and guides, and layout grids. */
  private rulersVisible = false;
  private layoutGridsVisible = true;
  /** V-155 contract, V155-C1: the host's outline view and pixel grid. */
  private outlineView = false;
  private pixelGridVisible = true;
  private readonly outlines: OutlineSceneReader;
  /** The entered container of the active page (M2 contract, section 5), or null. */
  private scope: string | null = null;
  /**
   * The in-memory clipboard (M2 contract, section 6): fragment text, or null. Session state with
   * no snapshot field or event; it survives loads and page switches.
   */
  private clipboard: string | null = null;
  /** The style `copyStyle` kept (V54-E3), apart from `clipboard`; it survives loads. */
  private copiedStyle: CopiedStyle | null = null;
  /**
   * Whether `clipboard` holds the plain text of a text edit mode copy or cut (M6b section 9.2),
   * which `paste {}` inserts as plain text even when it starts with the fragment marker
   * (section 9.4); a fragment copy or cut clears it.
   */
  private clipboardPlain = false;
  /**
   * The clipboard generation (M7 contract, section 6): a session counter, 0 at construction,
   * that each successful `loadDocument` increments; `copy` and `cut` record it with the text in
   * `clipboardCopiedIn`. A paste links an instance by its carried source's ID alone only while
   * the two are equal (rule (1)).
   */
  private clipboardGenerationValue = 0;
  private clipboardCopiedIn: number | null = null;
  /**
   * The clipboard's carried source IDs that rule (1) of section 6 may still link: recorded by
   * `copy` and `cut`, less every ID the ID source has returned since (a freed ID can be drawn
   * again for an unrelated node). Empty with a host-supplied ID source.
   */
  private clipboardLinks = new Set<string>();
  /** The IDs drawn since the current command or gesture began, for its history entry. */
  private drawing: string[] = [];
  /** Whether the host supplied the ID source, which rule (1) of section 6 cannot rely on. */
  private readonly hostIds: boolean;
  /**
   * Path edit mode (M3 contract, section 4): while set, the selection is exactly `[id]` and the
   * tool is `select`; every change that breaks either ends it.
   */
  private pathEdit: PathEditState | null = null;
  /**
   * V145-P3: the step that made a path of the shape whose points path edit mode shows, with the
   * redo steps it dropped, while nothing has changed the path since; null otherwise.
   */
  private conversion: Readonly<{ entry: HistoryEntry; redo: HistoryEntry[] }> | null = null;
  /** V145-D1: the originals and copies of the last duplicate while the copies are selected. */
  private lastCopy: readonly (readonly [original: string, copy: string])[] | null = null;
  /** Crop mode (V-83 contract, V83-E3), or null. */
  private imageCrop: ImageCropState | null = null;
  /** Gradient edit mode (V-91 contract, V91-E1), or null. */
  private gradientEdit: GradientEditState | null = null;
  /** The mode's node as the last sync saw it, to tell whether its slot still names the gradient. */
  private gradientNode: NodeV8 | null = null;
  /**
   * The edited path whose edit mode a scope change ended; the exit is raised at the next
   * selection change or when the top-level command ends, so a frame entry keeps its scope and
   * selection events together before `pathEdit` (M2-U5 note 7).
   */
  private scopeExit: string | null = null;
  /**
   * Text edit mode (M6b contract, M6b-S1): while set, the tool is `select` and the selection is
   * `[id]` (empty while pending); every change that breaks either ends it, as path edit mode.
   */
  private textEdit: TextEditState | null = null;
  /** A scope change ended text edit mode; raised as `scopeExit` is for path edit mode. */
  private textScopeExit = false;
  /** The text tool style (M6b-S2). */
  private textStyle: TextStyle;
  /** V-40: the polygon tool's side count. */
  private polygonSides: number = POLYGON_SIDES.default;
  /** The eyedropper's last pick (V-39 contract, E7). */
  private pickedColor: Color | null = null;
  /**
   * The caret model of the last layout edit mode read, rebuilt when the cached layout object
   * changes (a text change, or a generation change dropping the cache).
   */
  private caretCache: { layout: object; model: CaretModel } | null = null;
  /**
   * The goal x of M6b-S3 (node-local), kept across consecutive Up and Down keys; every other
   * caret change, and leaving or entering edit mode, clears it. Internal: no snapshot field.
   */
  private goalX: number | null = null;
  /**
   * The caret an edit of edit mode leaves (section 4.1), read by `syncTextEdit` while that
   * edit's `setText` changes the document: the end of an insertion moved up to a stop, or a
   * deletion's start moved down to one, in place of the clamp of any other change.
   */
  private textCaretAfter: Readonly<{ id: string; offset: number; up: boolean }> | null = null;
  /**
   * The caret an undo or redo restores (section 8.3), read by `syncTextEdit` while that undo or
   * redo changes the document; applied only when edit mode is still on `id`.
   */
  private textCaretRestore: Readonly<{ id: string; caret: TextCaret }> | null = null;
  /** V73-K3: the opacity digit the next one may complete, or null. */
  private opacityFirst: OpacityFirst | null = null;
  /** The open text merge (section 8.2), or null after a break. */
  private textMerge: TextMerge | null = null;
  private extensionDepth = 0;
  private readonly ids: IdSource;
  private readonly extensions: ExtensionRegistry;
  /** The `extensions` query result, fixed at construction (MVP M8 contract, M8-X1). */
  private readonly extensionSummaries: readonly ExtensionSummary[];
  /**
   * The editor's one expansion cache (M7 contract, M7-X4), shared by the load and command
   * checks, the projector and hit testing.
   */
  readonly expansions: ExpansionCache;
  /**
   * The editor's one cache of boolean results (V-129 contract, V129-R4), shared by the commands,
   * the projector, hit testing, bounds and exports.
   */
  readonly booleans: BooleanResults;
  /** Whether the document holds a boolean, so that one without pays no scan of its nodes. */
  private holdsBoolean = false;
  /**
   * The text layout cache in front of the port (M6a contract, section 5), or null without one;
   * `layout` lays a node out through it.
   */
  readonly textLayouts: TextLayoutCache | null;
  private readonly layout: TextLayouter | undefined;
  /** `layout`, but the truncated text in text edit mode whole, as the canvas draws it. */
  private readonly canvasLayout: TextLayouter | undefined;
  /** E41-S6: whether the projector emits node effects (`EditorOptions.projectEffects`). */
  private readonly projectEffects: EffectProjection;
  /** V35-P4: whether the projector emits blend modes (`EditorOptions.projectBlend`). */
  private readonly projectBlend: boolean;
  /** V32-S4: whether the projector emits image paints (`EditorOptions.projectImages`). */
  private readonly projectImages: boolean;
  /** V-25 slice 4: `EditorOptions.adoptIntoFrames`, which `insertImages` follows (V32-E2). */
  private readonly adoptIntoFrames: boolean;

  /**
   * The IDs of `returned` that a draw on `drawnOn` accepted: `drawIds` and `freshId` skip only
   * IDs that the document they draw on holds (or that are invalid), so an ID `drawnOn` does not
   * hold was taken (M7 contract, section 6).
   */
  private static taken(returned: readonly string[], drawnOn: DocumentV8): string[] {
    return returned.filter(
      (id) =>
        isValidId(id) &&
        !Object.hasOwn(drawnOn.nodes, id) &&
        !drawnOn.pages.some((p) => p.id === id),
    );
  }

  /** Removes a recorded step's accepted IDs from the rule (1) link set and returns them. */
  private unlink(taken: readonly string[]): readonly string[] {
    for (const id of taken) this.clipboardLinks.delete(id);
    return taken;
  }

  /** Runs one gesture step drawing on `drawnOn`, recording the IDs it accepted. */
  private gestureStep<T>(gesture: Gesture, drawnOn: DocumentV8, step: () => T): T {
    this.drawing = [];
    const result = step();
    gesture.accepted.push(...EditorCore.taken(this.drawing, drawnOn));
    this.drawing = [];
    return result;
  }

  /** The clipboard generation (M7 contract, section 6), for tests through `internalsOf`. */
  get clipboardGeneration(): number {
    return this.clipboardGenerationValue;
  }
  /** The built-in tools by name, then the extension tools by ID in registration order. */
  readonly tools = new Map<string, Tool>();
  readonly gesture: GestureControl;
  /** The members of `ToolContext` that show or try something for the active gesture. */
  private readonly toolState: Pick<ToolContext, 'snap' | 'spacing' | 'trial'> = {
    snap: (overlay) => this.setSnap(overlay),
    spacing: (drag) => this.setSpacing(drag),
    trial: (command) => this.trial(command),
  };
  /** What extension commands receive: `execute` and `query`, nothing else. */
  private readonly api = extensionApi({
    execute: (command) => this.execute(command),
    query: (query) => this.query(query),
  });

  constructor(options: EditorOptions) {
    const source = options.ids ?? createCounterIdSource('node-');
    // Every ID the source returns is noted; those a step accepts leave the rule (1) link set
    // (section 6) when the step is recorded (`accepted`).
    this.ids = () => {
      const id = source();
      if (typeof id === 'string') this.drawing.push(id);
      return id;
    };
    this.hostIds = options.ids !== undefined;
    this.extensions = new ExtensionRegistry(options.extensions ?? []);
    this.booleans = new BooleanResults(this.extensions);
    const platform: unknown = options.platform ?? 'other';
    if (platform !== 'mac' && platform !== 'other') {
      throw new Error(`createEditor: invalid platform ${String(platform)}`);
    }
    this.platform = platform;
    const port: unknown = options.textLayout;
    if (port === undefined) {
      this.textLayouts = null;
    } else {
      const candidate = (typeof port === 'object' ? port : null) as Partial<TextLayoutPort> | null;
      if (
        candidate === null ||
        typeof candidate.layout !== 'function' ||
        typeof candidate.subscribe !== 'function'
      ) {
        throw new Error('createEditor: invalid textLayout');
      }
      if (candidate.portVersion !== 0) {
        throw new Error(`createEditor: textLayout portVersion ${String(candidate.portVersion)}`);
      }
      this.textLayouts = new TextLayoutCache(port as TextLayoutPort);
    }
    const cache = this.textLayouts;
    const layout = cache === null ? undefined : (node: TextNodeV8) => cache.layout(node);
    this.layout = layout;
    // V124-L6: an instance measures its changed texts as the commands do.
    this.expansions = new ExpansionCache(
      (node) => this.extensions.check(node),
      cache === null || layout === undefined
        ? undefined
        : { layout, generation: () => cache.port.generation },
    );
    // V115-T5: the canvas draws the edited truncated text whole.
    this.canvasLayout =
      cache === null
        ? undefined
        : (node) =>
            // The node object itself: an instance's copy with other runs or sizes stays cut.
            node.truncate === true &&
            this.textEdit?.id === node.id &&
            this.document.nodes[node.id] === node
              ? cache.whole(node)
              : cache.layout(node);
    this.outlines = new OutlineSceneReader({
      custom: (node) => this.extensions.geometry(node),
      expansions: this.expansions,
      results: this.booleans,
      layout: this.canvasLayout,
      generation: () => cache?.port.generation ?? 0,
    });
    const style = checkTextStyle(options.textStyle ?? DEFAULT_TEXT_STYLE);
    if ('ok' in style)
      throw new Error(`createEditor: ${style.code} at /textStyle${style.path.slice(6)}`);
    this.textStyle = style;
    this.fixedLayers = this.extensionLayers(options.extensions ?? []);
    // The first fixed layer is the defaults; the rest are the extensions' in registration order.
    this.extensionSummaries = this.extensions.summaries(this.fixedLayers.slice(1));
    const host = validateLayer(
      options.keymap ?? [],
      platform,
      (id) => this.isCommand(id),
      (id) => this.extensions.tool(id) !== undefined,
    );
    if (!host.ok) throw new Error(`createEditor: editor.invalid-keymap at /keymap${host.path}`);
    this.hostLayer = host.bindings;
    this.updateKeymap();
    const result = this.validate(
      options.document === undefined ? emptyDocument(this.ids) : options.document,
    );
    if (!result.ok) throw new Error(`createEditor: ${result.code} at ${result.path}`);
    this.document = deepFreeze(result.document);
    this.keepBooleans(null);
    this.activePage = this.document.pages[0]!.id;
    this.projectEffects =
      options.projectEffects === true || options.projectEffects === 'v1'
        ? options.projectEffects
        : false;
    this.projectBlend = options.projectBlend === true;
    this.projectImages = options.projectImages === true;
    this.adoptIntoFrames = options.adoptIntoFrames === true;
    this.snapshot = this.buildSnapshot();
    this.tools.set(
      'select',
      createSelectTool(
        (node) => this.extensions.geometry(node),
        this.expansions,
        this.textSupport,
        options.adoptIntoFrames === true,
        this.cropSupport,
        this.gradientSupport,
        this.platform,
        false,
        this.booleans,
      ),
    );
    // V-108 contract, section 3: the select tool whose handle drag scales.
    this.tools.set(
      'scale',
      createSelectTool(
        (node) => this.extensions.geometry(node),
        this.expansions,
        null,
        options.adoptIntoFrames === true,
        null,
        null,
        this.platform,
        true,
        this.booleans,
      ),
    );
    // V145-T1: `dispatch` pans with its drag, as with Space held; nothing else is its own.
    this.tools.set('hand', { input: () => false, reset: () => undefined, overlay: () => null });
    const draw = {
      returnToSelect: options.returnToSelect === true,
      adoptIntoFrames: options.adoptIntoFrames === true,
      results: this.booleans,
      ...(options.drawStrokeColor === undefined ? {} : { strokeColor: options.drawStrokeColor }),
    };
    this.tools.set('rectangle', createBoxTool('createRectangle', draw));
    this.tools.set('ellipse', createBoxTool('createEllipse', draw));
    this.tools.set('frame', createBoxTool('createFrame', draw));
    this.tools.set('section', createBoxTool('createSection', draw));
    this.tools.set('line', createLineTool(draw));
    this.tools.set('path', createPathTool(draw));
    this.tools.set('pencil', createPencilTool(draw));
    this.tools.set(
      'polygon',
      createPolygonTool(
        {
          get: () => this.polygonSides,
          set: (sides) => {
            this.setPolygonSides(sides);
          },
        },
        draw,
      ),
    );
    // V-110: the star tool draws `ext.star` nodes, so it exists with that node type only. A star
    // is a shape like the rectangle: the default fill and no stroke; its data is the type's
    // defaults.
    if (this.extensions.hasNodeType(STAR_TYPE)) {
      this.tools.set(
        'star',
        createBoxTool(
          {
            type: 'createCustomNode',
            customType: STAR_TYPE,
            name: 'Star',
            fill: DEFAULT_RECTANGLE_FILL,
            stroke: null,
          },
          draw,
        ),
      );
    }
    this.tools.set(
      'text',
      createTextTool(
        (node) => this.extensions.geometry(node),
        this.expansions,
        this.textSupport,
        this.booleans,
      ),
    );
    this.tools.set(
      'eyedropper',
      createEyedropperTool(
        (point) => this.sampleColorAt(point),
        (color) => {
          this.pickedColor = deepFreeze({ ...color });
          this.refresh({ type: 'session', field: 'pickedColor' });
        },
      ),
    );
    const isActive = () => this.gestureState !== null;
    // While composing, the public gesture API is inert (M6b contract, section 7.1): `begin`
    // returns false (a gesture is active) and the others change nothing.
    const composing = () => this.gestureState?.text != null;
    const inert = () => failure('editor.gesture-active');
    this.gesture = {
      get active() {
        return isActive();
      },
      begin: () => this.startGesture(),
      update: (command) => (composing() ? inert() : this.updateGesture(command)),
      replace: (commands) => (composing() ? inert() : this.replaceGesture(commands)),
      edit: (edit) => (composing() ? inert() : this.editGesture(edit)),
      commit: () => {
        if (!composing()) this.commitGesture();
      },
      cancel: () => {
        if (!composing()) this.cancelGesture();
      },
    };
    for (const tool of this.extensions.tools) this.tools.set(tool.id, this.extensionTool(tool));
    // One subscription for the editor's lifetime (M6a-Q20 (a)). A generation change drops the
    // cache, re-projects every text unit of the active page (M6c contract, M6c-P4) and raises one
    // `textLayout` session event: no document event, step or frame change. The renderer's
    // diagnostics follow the event, as a document change's do. A bump from inside a projection
    // (a port that bumps in `layout`) is deferred to the end of that projector action, whose
    // caller then raises the event and the diagnostics after its own.
    cache?.port.subscribe(() => {
      // V21-U1: the bench's text probe, if installed, times this dispatch (text-probe.ts).
      const probe = textProbe();
      if (probe === undefined) {
        this.onTextGeneration(cache);
        return;
      }
      const split = emptySplit();
      const atMs = probeNow();
      cache.probe(split);
      let timing: ReturnType<EditorCore['onTextGeneration']>;
      try {
        timing = this.onTextGeneration(cache, split);
      } finally {
        cache.probe(null);
      }
      const totalMs = probeNow() - atMs;
      probe({
        kind: 'editor-dispatch',
        atMs,
        generation: cache.port.generation,
        handled: timing.handled,
        deferred: timing.deferred,
        totalMs,
        notifyMs: timing.notifyMs,
        relayoutMs: timing.relayoutMs,
        emitMs: timing.emitMs,
        ...split,
      });
    });
  }

  /**
   * The port listener's work (M6c-P4): drops the cache, re-projects the text and raises
   * `textLayout`. With `split` (V21-U1), the projector fills it and the phases are timed.
   */
  private onTextGeneration(
    cache: TextLayoutCache,
    split: RelayoutSplit | null = null,
  ): { handled: boolean; deferred: boolean; notifyMs: number; relayoutMs: number; emitMs: number } {
    const timing = { handled: false, deferred: false, notifyMs: 0, relayoutMs: 0, emitMs: 0 };
    let mark = split === null ? 0 : probeNow();
    const lap = (): number => {
      const now = probeNow();
      const elapsed = now - mark;
      mark = now;
      return elapsed;
    };
    const handled = cache.notify();
    if (split !== null) timing.notifyMs = lap();
    if (!handled) return timing;
    timing.handled = true;
    if (this.reportTo !== null) {
      this.relayoutPending += 1;
      timing.deferred = true;
      return timing;
    }
    // V-21 (section 4.2): only the units whose layout the cache dropped are projected again.
    const stale = cache.takeDropped();
    const diagnostics: EditorEvent[] = [];
    this.withProjector((projector) => {
      projector.split = split;
      try {
        projector.relayout(this.document, stale);
      } finally {
        projector.split = null;
      }
    }, diagnostics);
    if (split !== null) timing.relayoutMs = lap();
    this.emit({ type: 'session', field: 'textLayout' });
    diagnostics.forEach((event) => this.emit(event));
    if (split !== null) timing.emitMs = lap();
    return timing;
  }

  /**
   * An extension tool as the editor drives it (M2 contract, section 7): it receives a frozen
   * `ToolApi` (execute, query and the gesture API without `edit`), and only `true` from `input`
   * consumes the event. Its gesture API acts only while it is the active tool, and the whole
   * `ToolApi` except `query` is inert while its `reset` runs (a reset must issue no command), so
   * a reset during a tool switch, page switch or load cannot open a gesture or change the
   * document. A throw from `input` or `reset` is the extension's defect: it is rethrown
   * asynchronously, as for an extension command; after a throw from `input` the event counts as
   * not consumed and the editor cancels any open gesture and resets the tool, so a broken tool
   * cannot hold a gesture (and the keyboard) open. `input` re-entered through
   * `execute({ type: 'input' })` shares the extension command depth limit. A throwing or
   * malformed `overlay` gives no overlay.
   */
  private extensionTool(registered: RegisteredTool): Tool {
    const control = this.gesture;
    let resetting = false;
    const hosted = () => this.gestureState?.host === true;
    const own = () => !resetting && this.tool === registered.id && !hosted();
    const refused = () => failure(hosted() ? 'editor.gesture-active' : 'editor.invalid-command');
    const gesture: ToolGesture = Object.freeze({
      get active() {
        return control.active;
      },
      begin: () => own() && control.begin(),
      update: (command: DocumentCommand) => (own() ? control.update(command) : refused()),
      replace: (commands: readonly DocumentCommand[]) =>
        own() ? control.replace(commands) : refused(),
      commit: () => {
        if (own()) control.commit();
      },
      cancel: () => {
        if (own()) control.cancel();
      },
    });
    const api: ToolApi = Object.freeze({
      execute: (command: Command) =>
        resetting ? failure('editor.invalid-command') : this.execute(command),
      query: <Q extends Query>(query: Q) => this.query(query),
      gesture,
    });
    const rethrow = (error: unknown) => {
      void Promise.resolve().then(() => {
        throw error;
      });
    };
    return {
      input: (event) => {
        // Re-entry through `execute({ type: 'input' })` stops at the extension depth limit.
        if (this.extensionDepth >= MAX_EXTENSION_DEPTH) return false;
        this.extensionDepth += 1;
        try {
          return registered.input(event, api) === true;
        } catch (error) {
          rethrow(error);
          try {
            this.interrupt(true);
          } catch (inner) {
            rethrow(inner);
          }
          return false;
        } finally {
          this.extensionDepth -= 1;
        }
      },
      reset: () => {
        // Nested resets (a reset that triggers another) keep the outer flag.
        const outer = resetting;
        resetting = true;
        try {
          registered.reset();
        } catch (error) {
          rethrow(error);
        } finally {
          resetting = outer;
        }
      },
      overlay: () => {
        if (registered.overlay === null) return null;
        try {
          return toolOverlay(registered.overlay());
        } catch {
          return null;
        }
      },
    };
  }

  /**
   * The defaults, then each extension's bindings in registration order (M2 contract, section 7).
   * An extension may bind built-in actions and its own commands only, and two extensions may not
   * bind one canonical chord; either is a host programming error that throws.
   */
  private extensionLayers(extensions: readonly Extension[]): (readonly CanonicalBinding[])[] {
    const defaults = validateLayer(DEFAULT_KEYMAP, this.platform, () => false);
    if (!defaults.ok) throw new Error(`createEditor: editor.invalid-keymap in the defaults`);
    const layers = [defaults.bindings];
    const owners = new Map<string, string>();
    extensions.forEach((extension, index) => {
      const { id, bindings = [] } = extension;
      // Its own commands, and in `setTool` its own tools (built-in tools are always allowed).
      const ownCommand = (command: string) => owned(id, command) && this.isCommand(command);
      const ownTool = (tool: string) => this.extensions.tool(tool)?.owner === id;
      const layer = validateLayer(bindings, this.platform, ownCommand, ownTool);
      if (!layer.ok) {
        throw new Error(
          `createEditor: editor.invalid-keymap at /extensions/${index}/bindings${layer.path}`,
        );
      }
      for (const binding of layer.bindings) {
        const other = owners.get(binding.chord);
        if (other !== undefined) {
          throw new Error(
            `createEditor: editor.invalid-keymap: ${id} and ${other} both bind ${binding.chord}`,
          );
        }
        owners.set(binding.chord, id);
      }
      layers.push(layer.bindings);
    });
    return layers;
  }

  private isCommand(id: string): boolean {
    return this.extensions.command(id) !== undefined;
  }

  /** Recomputes the effective keymap; true when it changed. */
  private updateKeymap(): boolean {
    const keymap = effectiveKeymap([...this.fixedLayers, this.hostLayer]);
    const key = JSON.stringify(keymap);
    if (key === this.keymapKey) return false;
    this.keymap = keymap;
    this.keymapKey = key;
    this.bindings = new Map(keymap.map((binding) => [binding.chord, binding]));
    return true;
  }

  /**
   * Events raised while a top-level command runs are held until it has fully committed, so a
   * listener that executes a command never lands inside another command's change.
   */
  execute(command: Command): CommandResult {
    return this.held(() => this.run(command));
  }

  private held<T>(run: () => T): T {
    if (this.holding) return run();
    this.holding = true;
    try {
      return run();
    } finally {
      if (this.scopeExit !== null) this.syncPathEdit();
      if (this.textScopeExit) this.syncTextEdit();
      this.refreshOverlay();
      this.holding = false;
      this.flush();
    }
  }

  private run(command: Command): CommandResult {
    if (typeof command !== 'object' || command === null) return failure('editor.invalid-command');
    // In text edit mode `copy`, `cut` and `paste` act on the edited text (M6b section 9.2),
    // after the forced end of an active composition (section 7.3), before their own checks.
    if (
      this.textEdit !== null &&
      (command.type === 'copy' || command.type === 'cut' || command.type === 'paste')
    ) {
      this.endTextGesture();
      // Defensive: the forced end keeps edit mode (its commit holds the node).
      if (this.textEdit !== null) return this.textClipboard(command);
    }
    // An active text gesture commits first (section 7.3), whatever the command then does; a
    // command that then fails leaves the commit in place.
    if (FORCED_END_COMMANDS.has(command.type)) this.endTextGesture();
    // Unmarked text outside edit mode creates a text node (M6b section 9.3).
    if (command.type === 'paste') {
      const source = pasteSource(command, this.clipboard);
      if (typeof source !== 'string') return source;
      if (!this.isFragmentSource(command, source)) {
        // V-33 (V33-P1): unmarked SVG text imports as nodes instead of creating a text node.
        if (isSvgText(source)) return this.pasteSvg(command, source);
        return this.pastePlainText(command, source);
      }
    }
    // V32-E2: `insertImages` without `at` centres the first rectangle on the viewport centre.
    if (command.type === 'insertImages' && command.at === undefined) {
      const centre = this.viewportCentre();
      if (centre === null) return failure('editor.no-viewport-size');
      command = { ...command, at: centre };
    }
    if (DOCUMENT_COMMANDS.has(command.type)) {
      // A host command during a drag would leave the gesture's base stale, so it applies to the
      // pre-gesture document and, only if it succeeds, cancels the drag first.
      const base = this.gestureState?.base ?? this.document;
      // The command's own draws, apart from those of a gesture it may interrupt.
      const outer = this.drawing;
      this.drawing = [];
      const result = applyEdit(base, command as DocumentCommand, this.baseContext());
      const returned = this.drawing;
      this.drawing = outer;
      if (!result.ok) return result;
      // A relative command that changes nothing records no step and no event (M2 section 4).
      if (result.document === base) return { ok: true, ids: [] };
      // A command's draws all run on `base`.
      const drawn = this.unlink(EditorCore.taken(returned, base));
      this.interrupt();
      // E41-B3: the boolean, or the path it was flattened to, becomes the selection, and undo
      // restores the one before. A result on another page than the active one is not selectable
      // (`normalizeSelection`).
      // V32-E2: the inserted rectangles become the selection, and undo restores the old one.
      // V156-C2: so do the copies that replaced layers.
      // V75-O6: the listed layers stay selected, the replaced ones as their replacements.
      // V177-C4: the path that two were joined into.
      const selects =
        command.type === 'booleanNodes' ||
        command.type === 'flattenNodes' ||
        command.type === 'insertImages' ||
        command.type === 'outlineStrokes' ||
        command.type === 'joinPaths' ||
        command.type === 'pasteReplace';
      const selected = selects
        ? (normalizeSelection(result.document, this.activePage, result.ids ?? result.created) ?? [])
        : result.created;
      const entry: HistoryEntry = {
        before: base,
        after: result.document,
        touched: result.touched,
        drawn,
        caret: null,
        ...(selects ? { selection: { before: this.selection, after: selected } } : {}),
        ...(command.type === 'duplicatePage' ? { undoPage: command.id } : {}),
      };
      this.undoStack.push(entry);
      this.redoStack = [];
      this.changeDocument(result.document, 'command', result.touched);
      if (result.copies !== undefined) this.lastCopy = result.copies;
      // V35-C4: a group with a blend mode other than `passThrough` loses it on ungroup.
      if (command.type === 'ungroupNodes') {
        const group = base.nodes[command.id];
        if (group !== undefined && group.blendMode !== 'passThrough') {
          this.emit({
            type: 'diagnostic',
            code: 'editor.ungroup-blend',
            reason: 'blend-dropped',
            nodeIds: [command.id],
          });
        }
      }
      // The pasted roots become the selection (section 6).
      if (command.type === 'paste' || selects) this.setSelectionState(selected);
      return { ok: true, ids: result.ids ?? result.created };
    }
    switch (command.type) {
      case 'undo':
      case 'redo': {
        const from = command.type === 'undo' ? this.undoStack : this.redoStack;
        const to = command.type === 'undo' ? this.redoStack : this.undoStack;
        // An empty stack fails before anything changes, so the drag goes on.
        if (from.length === 0) {
          return failure(
            command.type === 'undo' ? 'editor.nothing-to-undo' : 'editor.nothing-to-redo',
          );
        }
        this.interrupt();
        // V145-P3: undo in an untouched conversion takes that back, and nothing before it.
        if (command.type === 'undo' && this.untouchedConversion()) {
          this.setPathEditState(null);
          return { ok: true, ids: [] };
        }
        const entry = from.pop()!;
        to.push(entry);
        // The step's IDs now name other nodes, or none (section 6, rule (1)).
        for (const id of entry.drawn) this.clipboardLinks.delete(id);
        const target = command.type === 'undo' ? entry.before : entry.after;
        // The caret entry's caret comes back only while edit mode is on its node (section 8.3).
        const caret = entry.caret;
        this.textCaretRestore =
          caret === null
            ? null
            : { id: caret.id, caret: command.type === 'undo' ? caret.before : caret.after };
        try {
          // Undoing a duplicate away from its active copy activates the original (V55-C6).
          const lost = !hasPage(target, this.activePage);
          const page = command.type === 'undo' && lost ? entry.undoPage : undefined;
          this.changeDocument(target, command.type, entry.touched, entry.projected, page);
        } finally {
          this.textCaretRestore = null;
        }
        if (entry.selection !== undefined) {
          const ids = command.type === 'undo' ? entry.selection.before : entry.selection.after;
          const tree = documentTree(this.document);
          const kept = ids.filter(
            (id) => Object.hasOwn(this.document.nodes, id) && pageOf(tree, id) === this.activePage,
          );
          this.setSelectionState(normalizeSelection(this.document, this.activePage, kept) ?? []);
        }
        return { ok: true, ids: [] };
      }
      case 'loadDocument': {
        const result = this.validate(command.document);
        if (!result.ok) return failure(result.code, result.path);
        this.interrupt(true);
        const touched = [
          ...Object.keys(this.document.nodes),
          ...Object.keys(result.document.nodes),
        ];
        this.undoStack = [];
        this.redoStack = [];
        // The clipboard survives a load, but its IDs may name other nodes now (section 6).
        this.clipboardGenerationValue += 1;
        // V54-S6: so may the copied style's bindings.
        if (this.copiedStyle !== null) this.copiedStyle = { ...this.copiedStyle, bindings: {} };
        this.changeDocument(deepFreeze(result.document), 'load', touched);
        return { ok: true, ids: [] };
      }
      case 'setSelection': {
        if (!Array.isArray(command.ids)) return failure('editor.invalid-command', '/ids');
        // Nodes of the active page at any depth; the ancestor of a listed descendant wins.
        const ids = normalizeSelection(this.document, this.activePage, command.ids);
        if (ids === null) return failure('editor.unknown-node');
        this.setSelectionState(ids);
        return { ok: true, ids: [] };
      }
      case 'setActivePage': {
        if (typeof command.id !== 'string') return failure('editor.invalid-command', '/id');
        // V143-P4: the cancel below would take away a page that only the gesture added.
        if (
          !hasPage(this.document, command.id) ||
          (this.gestureState !== null && !hasPage(this.gestureState.base, command.id))
        ) {
          return failure('editor.unknown-page');
        }
        // Like setTool, it first cancels an active gesture (M1 contract, section 3). A real
        // switch resets the tool once, in switchPage.
        if (command.id === this.activePage) this.interrupt();
        else this.cancelGesture();
        if (command.id !== this.activePage) {
          const hadSelection = this.selection.length > 0;
          const hadScope = this.scope !== null;
          this.switchPage(command.id);
          // A new page is a new scene identity: the renderer gets a full snapshot.
          const diagnostics: EditorEvent[] = [];
          this.withProjector(
            (projector) => projector.replace(this.document, this.activePage),
            diagnostics,
          );
          this.refresh({ type: 'session', field: 'activePage' });
          if (hadSelection) this.emit({ type: 'session', field: 'selection' });
          if (hadScope) this.emit({ type: 'session', field: 'scope' });
          diagnostics.forEach((event) => this.emit(event));
          // The cleared selection ends path edit mode; the page switch ends text edit mode.
          this.syncPathEdit();
          this.syncImageCrop();
          this.syncGradientEdit();
          this.syncTextEdit();
        }
        return { ok: true, ids: [] };
      }
      case 'setTool': {
        // A built-in name or a registered extension tool ID (section 7).
        if (typeof command.tool !== 'string' || !this.tools.has(command.tool)) {
          return failure('editor.unknown-tool');
        }
        this.interrupt(true);
        if (command.tool !== this.tool) {
          this.tool = command.tool;
          this.refresh({ type: 'session', field: 'tool' });
          // Another tool ends path and text edit mode (M3 section 4, M6b section 3.3).
          this.syncPathEdit();
          this.syncImageCrop();
          this.syncGradientEdit();
          this.syncTextEdit();
        }
        return { ok: true, ids: [] };
      }
      case 'setViewport': {
        if (!isCamera(command.camera)) return failure('editor.invalid-camera');
        const { position, zoom } = command.camera;
        const camera = deepFreeze({ position: { x: position.x + 0, y: position.y + 0 }, zoom });
        // The renderer's camera check is the last word; on invalid-camera nothing changes.
        if (!this.applyCamera(camera)) return failure('editor.invalid-camera');
        this.viewport = camera;
        this.refresh({ type: 'session', field: 'viewport' });
        return { ok: true, ids: [] };
      }
      case 'input': {
        if (!isInputEvent(command.event)) return failure('editor.invalid-command', '/event');
        // Tools keep points, so they get a frozen copy, never the host's objects.
        const event = copyInput(command.event);
        this.trackTab(event);
        const result = this.dispatch(event);
        // A Tab left to the browser moves the focus on, so its key-up may never come.
        if (event.kind === 'keydown' && event.key === 'Tab') {
          this.tabHeld = result.consumed === true;
        }
        return result;
      }
      case 'setViewportSize': {
        const { width, height } = command;
        if (!(Number.isFinite(width) && width > 0))
          return failure('editor.invalid-command', '/width');
        if (!(Number.isFinite(height) && height > 0)) {
          return failure('editor.invalid-command', '/height');
        }
        const size = this.viewportSize;
        if (size === null || size.width !== width || size.height !== height) {
          this.viewportSize = deepFreeze({ width: width + 0, height: height + 0 });
          this.refresh({ type: 'session', field: 'viewportSize' });
        }
        return { ok: true, ids: [] };
      }
      case 'zoomBy': {
        const { factor, about } = command;
        if (!(Number.isFinite(factor) && factor > 0)) {
          return failure('editor.invalid-command', '/factor');
        }
        if (about !== undefined && !isPoint(about))
          return failure('editor.invalid-command', '/about');
        const point = about ?? this.viewportCentre();
        if (point === null) return failure('editor.no-viewport-size');
        return this.zoomAbout(point, clampZoom(this.viewport.zoom * factor));
      }
      case 'zoomTo': {
        const { target } = command;
        if (!['fit', 'selection', 'actual', 'reveal'].includes(target)) {
          return failure('editor.invalid-command', '/target');
        }
        const centre = this.viewportCentre();
        if (centre === null) return failure('editor.no-viewport-size');
        if (target === 'actual') return this.zoomAbout(centre, 1);
        if (target === 'reveal') return this.revealSelection();
        return this.zoomToBounds(target);
      }
      case 'setKeymap': {
        if (!Array.isArray(command.bindings)) return failure('editor.invalid-command', '/bindings');
        const layer = validateLayer(
          command.bindings,
          this.platform,
          (id) => this.isCommand(id),
          (id) => this.extensions.tool(id) !== undefined,
        );
        if (!layer.ok) return failure('editor.invalid-keymap', `/bindings${layer.path}`);
        this.hostLayer = layer.bindings;
        if (this.updateKeymap()) this.refresh({ type: 'session', field: 'keymap' });
        return { ok: true, ids: [] };
      }
      case 'setRulersVisible':
      case 'setLayoutGridsVisible': {
        if (typeof command.visible !== 'boolean') {
          return failure('editor.invalid-command', '/visible');
        }
        const field = command.type === 'setRulersVisible' ? 'rulersVisible' : 'layoutGridsVisible';
        if (command.visible !== this[field]) {
          this[field] = command.visible;
          this.refresh({ type: 'session', field });
        }
        return { ok: true, ids: [] };
      }
      case 'setPixelGridVisible': {
        if (typeof command.visible !== 'boolean') {
          return failure('editor.invalid-command', '/visible');
        }
        if (command.visible !== this.pixelGridVisible) {
          this.pixelGridVisible = command.visible;
          this.refresh({ type: 'session', field: 'pixelGridVisible' });
        }
        return { ok: true, ids: [] };
      }
      case 'setOutlineView': {
        if (typeof command.enabled !== 'boolean') {
          return failure('editor.invalid-command', '/enabled');
        }
        if (command.enabled !== this.outlineView) {
          this.outlineView = command.enabled;
          this.refresh({ type: 'session', field: 'outlineView' });
        }
        return { ok: true, ids: [] };
      }
      case 'setSnapping': {
        if (typeof command.enabled !== 'boolean') {
          return failure('editor.invalid-command', '/enabled');
        }
        if (command.enabled !== this.snapping) {
          this.snapping = command.enabled;
          this.refresh({ type: 'session', field: 'snapping' });
          // Snapping turned off mid-gesture: the overlay clears at once (M2-U3).
          if (!command.enabled) this.setSnap(null);
        }
        return { ok: true, ids: [] };
      }
      case 'setScope': {
        const { id } = command;
        if (id !== null && typeof id !== 'string') return failure('editor.invalid-command', '/id');
        if (id !== null) {
          // A node of the active page at any depth (section 4.4: unknown-node before
          // invalid-scope).
          const tree = documentTree(this.document);
          if (pageOf(tree, id) !== this.activePage) return failure('editor.unknown-node');
          // V174-E1: a section is no scope.
          const node = tree.node(id);
          if (!isContainer(node) || isSection(node)) return failure('editor.invalid-scope');
        }
        this.setScopeState(id);
        return { ok: true, ids: [] };
      }
      case 'copyStyle':
        return this.copyStyle(command.id);
      case 'copy':
      case 'cut': {
        const ids: unknown = command.ids;
        // The selection by default; an empty one changes nothing (section 6).
        if (ids === undefined && this.selection.length === 0) return { ok: true, ids: [] };
        // A cut is a document change: during a drag it applies to the pre-gesture document, as
        // any host command does; a copy reads the live document and leaves the drag alone.
        const source =
          command.type === 'cut' ? (this.gestureState?.base ?? this.document) : this.document;
        // Only an omitted `ids` means the selection; any other value is checked (`null` fails).
        const listed = ids === undefined ? this.selection : ids;
        const page = command.type === 'cut' ? this.basePage() : this.activePage;
        const copied = copyFragment(source, listed, page);
        if ('ok' in copied) return copied;
        if (command.type === 'cut') {
          // One transaction; a failed delete leaves the clipboard as it was.
          const result = this.run({ type: 'deleteNodes', ids: copied.roots });
          if (!result.ok) return result;
        }
        this.clipboard = copied.text;
        this.clipboardPlain = false;
        this.clipboardCopiedIn = this.clipboardGenerationValue;
        this.clipboardLinks = new Set(this.hostIds ? [] : copied.sources);
        // The copied roots in paint order, so a host can tell a copy from an empty one.
        return { ok: true, ids: copied.roots };
      }
      case 'enterPathEdit': {
        const { id } = command;
        if (typeof id !== 'string') return failure('editor.invalid-command', '/id');
        // Checked on the pre-gesture document, which the gesture's cancel restores.
        const base = this.gestureState?.base ?? this.document;
        const node = Object.hasOwn(base.nodes, id) ? base.nodes[id] : undefined;
        if (node === undefined || pageOf(documentTree(base), id) !== this.basePage()) {
          return failure('editor.unknown-node');
        }
        const shape = node.type === 'rectangle' || node.type === 'ellipse';
        if (node.type !== 'path' && !shape) return failure('editor.not-a-path');
        if (shape) {
          // V145-P3: checked before anything changes.
          const trial = applyEdit(base, { type: 'convertToPath', id }, this.baseContext());
          if (!trial.ok) return trial;
        }
        if (this.pathEdit?.id === id) {
          // Entering the edited path again cancels an exit a scope change deferred.
          if (this.scopeExit === id) this.scopeExit = null;
          return { ok: true, ids: [] };
        }
        this.interrupt();
        if (this.tool !== 'select') this.run({ type: 'setTool', tool: 'select' });
        this.endImageCrop();
        this.endGradientEdit();
        // V145-P3: an untouched conversion of another shape is taken back first.
        if (this.conversion !== null) this.setPathEditState(null);
        if (shape) {
          const redo = this.redoStack;
          const result = this.run({ type: 'convertToPath', id });
          if (!result.ok) return result;
          this.conversion = { entry: this.undoStack.at(-1)!, redo };
        }
        // Set first, so the selection change to `[id]` keeps it; the event follows the
        // selection's (section 4).
        this.pathEdit = deepFreeze({ id, anchors: [] });
        this.scopeExit = null;
        this.setSelectionState([id]);
        this.refresh({ type: 'session', field: 'pathEdit' });
        return { ok: true, ids: [] };
      }
      case 'exitPathEdit':
        this.setPathEditState(null);
        return { ok: true, ids: [] };
      case 'enterImageCrop': {
        const { id } = command;
        if (typeof id !== 'string') return failure('editor.invalid-command', '/id');
        // As `enterPathEdit`, checked on the document a cancelled gesture leaves.
        const base = this.gestureState?.base ?? this.document;
        if (nodeIn(base, id) === undefined || pageOf(documentTree(base), id) !== this.basePage()) {
          return failure('editor.unknown-node');
        }
        if (cropTarget(base, this.basePage(), id) === null) {
          return failure('editor.image-no-target', '/id');
        }
        if (this.imageCrop?.id === id) return { ok: true, ids: [] };
        this.endImageCrop();
        this.endGradientEdit();
        this.interrupt();
        if (this.tool !== 'select') this.run({ type: 'setTool', tool: 'select' });
        this.setPathEditState(null);
        if (this.textEdit !== null) this.run({ type: 'exitTextEdit' });
        this.imageCrop = deepFreeze({ id });
        this.setSelectionState([id]);
        this.refresh({ type: 'session', field: 'imageCrop' });
        return { ok: true, ids: [] };
      }
      case 'exitImageCrop':
        this.endImageCrop();
        return { ok: true, ids: [] };
      case 'enterGradientEdit': {
        const { id } = command;
        if (typeof id !== 'string') return failure('editor.invalid-command', '/id');
        const paint = gradientSlot(command.paint);
        if (paint === null) return failure('editor.invalid-command', '/paint');
        const base = this.gestureState?.base ?? this.document;
        if (nodeIn(base, id) === undefined || pageOf(documentTree(base), id) !== this.basePage()) {
          return failure('editor.unknown-node');
        }
        if (gradientTarget(base, this.basePage(), { id, paint }) === null) {
          return failure('editor.gradient-no-target', '/paint');
        }
        const current = this.gradientEdit;
        if (current?.id === id && sameSlot(current.paint, paint)) return { ok: true, ids: [] };
        this.endGradientEdit();
        this.endImageCrop();
        this.interrupt();
        if (this.tool !== 'select') this.run({ type: 'setTool', tool: 'select' });
        this.setPathEditState(null);
        if (this.textEdit !== null) this.run({ type: 'exitTextEdit' });
        this.gradientEdit = deepFreeze({ id, paint });
        this.gradientNode = nodeIn(this.document, id) ?? null;
        this.setSelectionState([id]);
        this.refresh({ type: 'session', field: 'gradientEdit' });
        return { ok: true, ids: [] };
      }
      case 'exitGradientEdit':
        this.endGradientEdit();
        return { ok: true, ids: [] };
      case 'setPathSelection': {
        const refs: unknown = command.anchors;
        const shape = refListShape(refs, true);
        if (shape !== null) return shape;
        const edit = this.pathEdit;
        if (edit === null) return failure('editor.no-path-edit');
        const model = readAnchorModel(editablePath(this.document, this.activePage, edit.id)!.path);
        const list = refs as readonly PathAnchorRef[];
        const bad = badRef(model, list);
        if (bad !== null) return bad;
        this.setPathEditState({ id: edit.id, anchors: canonicalRefs(list) });
        return { ok: true, ids: [] };
      }
      case 'enterTextEdit':
        return this.enterTextEdit(command);
      case 'exitTextEdit':
        // An active composition has ended by the forced end (section 7.3) above.
        this.setTextEditState(null);
        return { ok: true, ids: [] };
      case 'setTextSelection':
        return this.setTextSelection(command);
      case 'endComposition':
        // The forced end above committed an active composition (M6b-H2); else a no-op.
        return { ok: true, ids: [] };
      case 'toggleTextStyle':
        return this.toggleTextStyle(command.key);
      case 'toggleTextList':
        return this.toggleTextList(command.list);
      case 'shiftTextListLevel':
        return this.shiftTextListLevel(command.by);
      case 'setPolygonSides':
        if (!isPolygonSides(command.sides)) return failure('editor.invalid-command', '/sides');
        this.setPolygonSides(command.sides);
        return { ok: true, ids: [] };
      case 'setTextToolStyle': {
        const style = checkTextStyle(command.style);
        if ('ok' in style) return style;
        if (JSON.stringify(style) !== JSON.stringify(this.textStyle)) {
          this.textStyle = style;
          this.refresh({ type: 'session', field: 'textStyle' });
        }
        return { ok: true, ids: [] };
      }
      case 'runAction':
        return this.runNamedAction(command);
      case 'runCommand': {
        const extension =
          typeof command.id === 'string' ? this.extensions.command(command.id) : undefined;
        if (extension === undefined) return failure('editor.unknown-command');
        if (this.extensionDepth >= MAX_EXTENSION_DEPTH) return failure('editor.extension-failed');
        // The extension composes public commands; events stay held until it returns. A throw
        // or a malformed result is the extension's defect: the commands it already ran stay,
        // and the error is rethrown asynchronously, as for listeners.
        this.extensionDepth += 1;
        try {
          const result = extensionResult(extension.run(command.args, this.api), this.document);
          return result ?? failure('editor.extension-failed');
        } catch (error) {
          void Promise.resolve().then(() => {
            throw error;
          });
          return failure('editor.extension-failed');
        } finally {
          this.extensionDepth -= 1;
        }
      }
      default:
        return failure('editor.invalid-command', '/type');
    }
  }

  /**
   * Whether the selection has handles: not in path and text edit mode (M3 section 4, M6b-S1), crop
   * mode (V83-E5) and gradient edit mode (V91-E3).
   */
  private outsideEditModes(): boolean {
    return (
      this.pathEdit === null &&
      this.textEdit === null &&
      this.imageCrop === null &&
      this.gradientEdit === null
    );
  }

  /**
   * The model's rules (a v1 value is migrated), then each custom node against its extension
   * wherever it is nested (plan section 3.3), then the clip depth (M1 contract, section 4.3;
   * through each expansion, M7-S5), then the isolation count (MVP M4 contract, section 4.3),
   * then each expansion's validity and the expansion caps (M7
   * contract, M7-X3 and section 4.1).
   */
  private validate(value: unknown): ParseResult | CommandFailure {
    const result = validateAnyDocument(value);
    if (!result.ok) return result;
    // Frozen before any extension sees it, so `validate` cannot change what is stored.
    const rejected = this.extensions.checkDocument(deepFreeze(result.document));
    if (rejected !== null) return { ok: false, ...rejected };
    const deep = documentClipViolation(result.document);
    if (deep !== null) {
      return { ok: false, code: 'editor.clip-depth', path: nodePath(deep, '/parent') };
    }
    const isolated = documentIsolationViolation(result.document);
    if (isolated !== null) {
      return { ok: false, code: 'editor.isolation-depth', path: nodePath(isolated, '/parent') };
    }
    const expansion = expansionFailure(result.document, this.expansions);
    return expansion === null ? result : { ok: false, code: expansion.code, path: expansion.path! };
  }

  private context(refit: boolean) {
    return {
      ids: this.ids,
      custom: this.extensions,
      activePage: this.activePage,
      refit,
      clipboard: this.clipboard,
      clipboardPlain: this.clipboardPlain,
      copiedStyle: this.copiedStyle,
      clipboardLinks:
        this.clipboardCopiedIn === this.clipboardGenerationValue ? this.clipboardLinks : NO_LINKS,
      clipboardInPlace:
        this.clipboardCopiedIn === this.clipboardGenerationValue && !this.clipboardPlain,
      scope: this.scope,
      selection: this.selection,
      expansions: this.expansions,
      booleans: this.booleans,
      layout: this.layout,
      adoptIntoFrames: this.adoptIntoFrames,
    };
  }

  /**
   * V143-P1: the page that cancelling the gesture would leave active, for a command judged on the
   * pre-gesture document; the active page without a gesture.
   */
  private basePage(): string {
    const base = this.gestureState?.base;
    return base === undefined ? this.activePage : followPage(this.document, base, this.activePage);
  }

  /** The context of a document command from outside the gesture (V143-P2). */
  private baseContext() {
    return { ...this.context(true), activePage: this.basePage() };
  }

  /** V151-Q0, kept while the document and the selection stay the same. */
  private selectionSpacing(): SelectionSpacing | null {
    const { document, selection } = this;
    const held = this.spacingRead;
    if (held?.document === document && held.selection === selection) return held.value;
    const value = selectionSpacing(document, this.activePage, selection, this.booleans);
    this.spacingRead = { document, selection, value: value === null ? null : deepFreeze(value) };
    return this.spacingRead.value;
  }

  /** V154-E1, kept while the document and the arguments stay the same. */
  private findText(query: Extract<Query, { type: 'findText' }>): readonly TextMatch[] {
    const { document } = this;
    const { find, matchCase, page } = query;
    const held = this.found;
    if (
      held?.document === document &&
      held.find === find &&
      held.matchCase === matchCase &&
      held.page === page
    ) {
      return held.value;
    }
    const value = deepFreeze(findText(document, query));
    this.found = { document, find, matchCase, page, value };
    return value;
  }

  /** V153-Q0, kept while the document and the selection stay the same. */
  private selectionColors(): ColorsRead | null {
    const { document, selection } = this;
    const held = this.colorsRead;
    if (held?.document === document && held.selection === selection) return held.value;
    const value = readSelectionColors(document, this.activePage, selection);
    this.colorsRead = { document, selection, value };
    return value;
  }

  query<Q extends Query>(query: Q): QueryResult<Q> {
    const value = ((): unknown => {
      switch (query.type) {
        case 'document':
          return this.document;
        case 'committedDocument':
          // The pre-gesture document during a gesture (M5 contract, M5-S3); both are frozen.
          return this.gestureState?.base ?? this.document;
        case 'node':
          return Object.hasOwn(this.document.nodes, query.id)
            ? this.document.nodes[query.id]
            : null;
        case 'selection':
          return this.selection;
        case 'tool':
          return this.tool;
        case 'viewport':
          return this.viewport;
        case 'history':
          return this.snapshot.history;
        case 'revision':
          return this.revision;
        case 'overlay':
          return this.tools.get(this.tool)?.overlay() ?? null;
        case 'activePage':
          return this.activePage;
        case 'pages':
          return this.document.pages;
        case 'handles':
          return this.outsideEditModes()
            ? selectionHandles(
                this.document,
                this.activePage,
                this.selection,
                this.booleans,
                this.tool === 'scale',
              )
            : null;
        case 'viewportSize':
          return this.viewportSize;
        case 'keymap':
          return this.keymap;
        case 'snap':
          return this.snap;
        case 'snapping':
          return this.snapping;
        case 'rulersVisible':
          return this.rulersVisible;
        case 'layoutGridsVisible':
          return this.layoutGridsVisible;
        case 'outlineView':
          return this.outlineView;
        case 'pixelGridVisible':
          return this.pixelGridVisible;
        case 'outlineScene':
          return this.outlines.read(this.document, this.activePage, this.textEdit?.id ?? null);
        case 'hasCopiedStyle':
          return this.copiedStyle !== null;
        case 'effectKinds':
          return this.projectEffects === 'v1' ? EFFECT_KINDS_V1 : EFFECT_KINDS_V0;
        case 'scope':
          return this.scope;
        case 'clipboard':
          return this.clipboard;
        case 'pathEdit':
          return this.pathEdit;
        case 'pathOverlay':
          return this.pathEdit === null ? null : pathEditOverlay(this.document, this.pathEdit);
        case 'pathCommands':
          return deepFreeze(this.pathCommands());
        case 'gradientEdit':
          return this.gradientEdit;
        case 'gradientOverlay': {
          const target = this.gradientTarget();
          return target === null ? null : gradientOverlay(this.document, target);
        }
        case 'cornerHandles': {
          const { zoom } = this.viewport;
          const target =
            this.tool === 'select' && this.outsideEditModes()
              ? cornerTarget(this.document, this.selection, zoom)
              : null;
          return target === null ? null : deepFreeze(cornerHandles(target, zoom));
        }
        case 'spacingHandles': {
          // V148-H1: a spacing drag keeps the handles of its own frame, whatever its size.
          const gesture = this.gestureState;
          const drag = gesture?.selection[0] === this.selection[0] ? this.spacing : null;
          const target =
            this.tool === 'select' && this.outsideEditModes()
              ? spacingTarget(this.document, this.selection, this.viewport.zoom, drag !== null)
              : null;
          return target === null ? null : deepFreeze(spacingHandles(target, drag));
        }
        case 'selectionSpacing':
          return this.selectionSpacing();
        case 'findText':
          return this.findText(query);
        case 'selectionColors':
          return this.selectionColors()?.value ?? null;
        case 'selectionColorAt':
          return selectionColorAt(this.document, this.selectionColors(), query.place);
        case 'arcHandles': {
          const { zoom } = this.viewport;
          const target =
            this.tool === 'select' && this.outsideEditModes()
              ? arcTarget(this.document, this.selection, zoom)
              : null;
          return target === null ? null : deepFreeze(arcHandles(target, zoom));
        }
        case 'imageCrop':
          return this.imageCrop;
        case 'imageCropOverlay': {
          const target = this.cropTarget();
          return target === null
            ? null
            : imageCropOverlay(
                this.document,
                target,
                fillOutline(target.node, (node) => this.extensions.geometry(node)),
              );
        }
        case 'textLayout': {
          const id: unknown = query.id;
          const node =
            typeof id === 'string' && Object.hasOwn(this.document.nodes, id)
              ? this.document.nodes[id]
              : undefined;
          return this.layout === undefined || node?.type !== 'text' ? null : this.layout(node);
        }
        case 'textEdit':
          return this.textEdit;
        case 'textEditOverlay': {
          const target = this.textTarget();
          return target === null || this.textEdit === null
            ? null
            : textEditOverlay(target, this.textEdit);
        }
        case 'extensions':
          return this.extensionSummaries;
        case 'instanceLayerAt': {
          const point: unknown = query.point;
          const id: unknown = query.id;
          if (typeof id !== 'string' || typeof point !== 'object' || point === null) return null;
          const { x, y } = point as Record<string, unknown>;
          if (typeof x !== 'number' || typeof y !== 'number') return null;
          return instanceLayerAt(
            this.document,
            this.activePage,
            id,
            { x, y },
            this.viewport.zoom,
            (node) => this.extensions.geometry(node),
            this.expansions,
            this.booleans,
          );
        }
        case 'instanceLayerCorners': {
          const id: unknown = query.id;
          const node: unknown = query.node;
          if (typeof id !== 'string' || typeof node !== 'string') return null;
          return instanceLayerCorners(this.document, id, node, this.expansions);
        }
        case 'exportCss':
        case 'exportScene':
        case 'exportSvg':
        case 'exportSvgOmissions': {
          const none = query.type === 'exportSvgOmissions' ? [] : null;
          const ids: unknown = query.ids;
          if (ids !== undefined && !Array.isArray(ids)) return none;
          const source: ExportSource = {
            document: this.document,
            pageId: this.activePage,
            custom: (node) => this.extensions.geometry(node),
            expansions: this.expansions,
            layout: this.layout,
            results: this.booleans,
          };
          if (query.type === 'exportCss') return ids === undefined ? null : buildCss(source, ids);
          const scene = buildExportScene(source, ids as readonly string[] | undefined);
          if (scene === null) return none;
          if (query.type === 'exportSvgOmissions') return svgOmissions(scene);
          return query.type === 'exportScene' ? scene : exportSceneToSvg(scene);
        }
        case 'sampleColor': {
          const point: unknown = query.point;
          if (!isPoint(point)) return null;
          return this.sampleColorAt(point);
        }
        case 'pickedColor':
          return this.pickedColor;
        case 'distances': {
          const point: unknown = query.point;
          if (!isPoint(point)) return null;
          // V100-Q1.
          if (this.tool !== 'select' || this.selection.length === 0) return null;
          if (this.gestureState !== null || this.textEdit !== null) return null;
          if (this.pathEdit !== null || this.imageCrop !== null) return null;
          if (this.gradientEdit !== null) return null;
          const target = distanceTarget(
            this.document,
            this.activePage,
            this.selection,
            this.scope,
            { x: point.x, y: point.y },
            query.deep === true,
            this.viewport.zoom,
            (node) => this.extensions.geometry(node),
            this.expansions,
            this.booleans,
          );
          if (target === null) return null;
          return distanceOverlay(this.document, this.selection, target, this.booleans);
        }
      }
    })();
    return value as QueryResult<Q>;
  }

  subscribe(listener: (event: EditorEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): EditorSnapshot {
    return this.snapshot;
  }

  attachRenderer(renderer: RendererSceneSynchronization): () => void {
    const projector = new SceneProjector(
      renderer,
      (node) => this.extensions.geometry(node),
      (event) => (this.reportTo ?? this.pending).push(event),
      this.expansions,
      // The editor's layout cache (M6c-Q2 (a)); without a port text projects nothing (M6c-P3).
      this.canvasLayout,
      this.projectEffects,
      this.projectBlend,
      this.projectImages,
      this.booleans,
    );
    this.projector = projector;
    this.renderer = renderer;
    const diagnostics: EditorEvent[] = [];
    this.withProjector((attached) => attached.replace(this.document, this.activePage), diagnostics);
    // The editor's viewport is already valid; a renderer that rejects it keeps its own camera
    // until the next `setViewport`.
    this.applyCamera(this.viewport);
    diagnostics.forEach((event) => this.emit(event));
    return () => {
      if (this.projector === projector) {
        this.projector = null;
        this.renderer = null;
      }
    };
  }

  /** Sends the camera to the attached renderer; false only when it rejects the camera. */
  private applyCamera(camera: RenderCamera): boolean {
    if (this.renderer === null) return true;
    const result = this.renderer.setCamera(camera);
    if (result.status === 'disposed') {
      this.projector = null;
      this.renderer = null;
      return true;
    }
    return result.status !== 'invalid-camera';
  }

  /**
   * One `input` event in the M2-I2 order: navigation, `pointercancel`, the active tool during a
   * gesture, then the tool and the keymap for a key-down. The result carries `consumed` (M2-I3).
   */
  private dispatch(event: InputEvent): CommandResult {
    const done = (consumed: boolean): CommandResult => ({ ok: true, ids: [], consumed });
    // Text input, composition, and keys in text edit mode, before everything else (M6b
    // sections 5 and 7).
    if (event.kind === 'textinput') return this.textInput(event);
    if (event.kind === 'pointerdown') {
      if (event.button === undefined || event.button === 0 || event.button === 1) {
        this.pressHeld = true;
      }
    } else if (event.kind === 'pointerup' || event.kind === 'pointercancel') {
      // A release names no button; `EditorCanvas` sends none for a secondary one.
      this.pressHeld = false;
    }
    if (
      event.kind === 'compositionstart' ||
      event.kind === 'compositionupdate' ||
      event.kind === 'compositionend'
    ) {
      return this.composition(event);
    }
    // A press (primary or middle) or a double-click during a composition commits it first by
    // the forced end (section 7.2), then acts on the committed document.
    if (
      (event.kind === 'pointerdown' && (event.button === 0 || event.button === 1)) ||
      event.kind === 'doubleclick'
    ) {
      this.endTextGesture();
    }
    if (this.textEdit !== null && (event.kind === 'keydown' || event.kind === 'keyup')) {
      return this.textKey(event);
    }
    // (1) Navigation: wheel, Space, middle-button drags and drags begun while Space is held.
    switch (event.kind) {
      case 'wheel':
        return { ...this.wheel(event), consumed: true };
      case 'keydown':
      case 'keyup':
        if (isSpaceKey(event)) {
          this.spaceHeld = event.kind === 'keydown';
          return done(true);
        }
        break;
      case 'pointerdown': {
        this.altHeld = false;
        if (this.pan !== null) return done(true);
        const button = event.button ?? 0;
        // Space pressed during a tool gesture starts no pan until that gesture ends.
        const grabs = button === 1 || (button === 0 && (this.spaceHeld || this.tool === 'hand'));
        if (this.gestureState === null && grabs) {
          this.pan = { grab: event.point };
          return done(true);
        }
        // Other buttons are ignored (M2-I1).
        if (button !== 0) return done(false);
        break;
      }
      case 'pointermove':
      case 'pointerup':
        if (this.pan !== null) {
          const { grab } = this.pan;
          if (event.kind === 'pointerup') this.pan = null;
          const { position, zoom } = this.viewport;
          const result = this.setCamera(
            { x: position.x + (grab.x - event.point.x), y: position.y + (grab.y - event.point.y) },
            zoom,
          );
          return { ...result, consumed: true };
        }
        break;
      case 'pointercancel': {
        // (2) It ends a pan, releases Space, cancels a gesture and resets the tool, or only
        // cancels the tool's press when it can (V-105); never keymap.
        const consumed =
          this.pan !== null ||
          this.spaceHeld ||
          this.gestureState !== null ||
          (this.tools.get(this.tool)?.overlay() ?? null) !== null;
        this.pan = null;
        this.spaceHeld = false;
        this.altHeld = false;
        // V149-L0: the press of a host's gesture is not the canvas's.
        if (this.gestureState?.host !== true) this.cancelGesture();
        const tool = this.tools.get(this.tool);
        if (tool?.cancelPress !== undefined) tool.cancelPress();
        else tool?.reset();
        return done(consumed);
      }
      default:
        break;
    }
    // Ctrl or Meta pressed during a gesture disables snapping, so the overlay clears at once;
    // the document follows on the next update (M2-U3).
    if (
      event.kind === 'keydown' &&
      this.gestureState !== null &&
      (event.modifiers.ctrl ||
        event.modifiers.meta ||
        event.key === 'Control' ||
        event.key === 'Meta')
    ) {
      this.setSnap(null);
    }
    // The text tool without a port fails its press and changes nothing (M6b section 2).
    if (this.tool === 'text' && this.textLayouts === null && event.kind === 'pointerdown') {
      return { ...failure('editor.no-text-layout'), consumed: false };
    }
    const tool = this.tools.get(this.tool);
    const dragging = this.gestureState !== null;
    const handled =
      tool?.input(event, {
        execute: (next) => this.execute(next),
        query: (query) => this.query(query),
        gesture: this.gesture,
        ...this.toolState,
      }) ?? false;
    const consumed = this.altKey(event, dragging) || handled;
    // (3) During a gesture only the tool sees events; (4) an unconsumed key-down goes to the
    // keymap; (5) a key-up, double-click and pointer events go to the tool only.
    if (consumed || this.gestureState !== null || event.kind !== 'keydown') return done(consumed);
    const chord = eventChord(event, event.modifiers);
    const binding = chord === null ? undefined : this.bindings.get(chord);
    if (binding === undefined) return done(false);
    if (binding.action === 'opacityDigit') {
      if (typesOtherOnDigit(event, binding.chord)) return done(false);
      if (event.repeat === true) return done(true);
      const { digit } = binding.args as { digit: number };
      return { ...this.opacityDigit(digit, event.time), consumed: true };
    }
    this.opacityFirst = null;
    if (binding.action === 'selectSibling') {
      // V93-K3: a key that selects nothing stays the browser's, so Tab can leave the canvas.
      const { direction } = binding.args as { direction: 'next' | 'previous' };
      const sibling = event.key === 'Tab' && this.tabReleased ? null : this.siblingOf(direction);
      if (sibling === null) return done(false);
      return { ...this.selectWithScope([sibling]), consumed: true };
    }
    // A copy or cut with an empty selection is not consumed, so the host leaves the browser's
    // clipboard event alone (section 6).
    const clipboardAction = binding.action === 'copy' || binding.action === 'cut';
    if (clipboardAction && this.selection.length === 0) return done(false);
    // V49-E3, V53-K1: a held key would switch back and forth. V75-K1: it would act again.
    if (event.repeat === true && ONCE_PER_PRESS.has(binding.action ?? '')) return done(true);
    return { ...this.runAction(binding), consumed: true };
  }

  /**
   * V93-K3: Tab is released when it brought the focus here (its key-down was not consumed here),
   * until a press, another key or a lost focus (`pointercancel`); `releaseTab` releases it too.
   */
  private trackTab(event: InputEvent): void {
    if (event.kind === 'pointerdown' || event.kind === 'pointercancel') {
      this.tabReleased = false;
      if (event.kind === 'pointercancel') this.tabHeld = false;
    } else if (event.kind === 'keydown' || event.kind === 'keyup') {
      const { ctrl, alt, meta } = event.modifiers;
      const again = event.kind === 'keyup' || event.repeat === true;
      if (event.key === 'Tab') {
        if (again && !this.tabHeld && !ctrl && !alt && !meta) this.tabReleased = true;
        if (event.kind === 'keyup') this.tabHeld = false;
      } else if (!again && !['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) {
        this.tabReleased = false;
      }
    }
  }

  /** V93-K2: the sibling that `selectSibling` selects, or null when it selects nothing. */
  private siblingOf(direction: 'next' | 'previous'): string | null {
    const editing = this.pathEdit ?? this.imageCrop ?? this.gradientEdit;
    // V108-T2: the scale tool selects as the select tool does.
    if ((this.tool !== 'select' && this.tool !== 'scale') || editing !== null) return null;
    const tree = documentTree(this.document);
    const selected = new Set(this.selection);
    const parents = new Set(this.selection.map((id) => tree.node(id)!.parent));
    const [parent] = parents;
    if (parent === undefined || parents.size > 1) return null;
    const node = tree.node(parent);
    // Inside a hidden container every sibling is hidden.
    if (node !== undefined && [node, ...ancestors(tree, parent)].some((up) => !up.visible)) {
      return null;
    }
    const flows = node !== undefined && 'autoLayout' in node && node.autoLayout !== undefined;
    const children = [...childrenOf(tree, parent)];
    // The layer list shows the top child first.
    if (flows !== (direction === 'next')) children.reverse();
    const last = Math.max(...this.selection.map((id) => children.indexOf(id)));
    const round = [...children.slice(last + 1), ...children.slice(0, last)];
    return (
      round.find(
        (id) =>
          !selected.has(id) && tree.node(id)?.visible === true && !isLocked(this.document, id),
      ) ?? null
    );
  }

  /** Selects `ids` in the scope their nodes share as targets, else the page's (V93-D6, K1). */
  private selectWithScope(ids: readonly string[]): CommandResult {
    const result = this.run({ type: 'setSelection', ids });
    if (!result.ok) return result;
    const tree = documentTree(this.document);
    const scopes = new Set(this.selection.map((id) => scopeAbove(tree, id)));
    const [scope] = scopes;
    return this.run({ type: 'setScope', id: scopes.size === 1 ? (scope ?? null) : null });
  }

  /**
   * V47-K2: Alt held at the release of a gesture stays consumed until its own key-up, so letting
   * go of the pointer first does not hand the key to the browser's menu.
   */
  private altKey(event: InputEvent, dragging: boolean): boolean {
    if (event.kind === 'pointerup') this.altHeld = dragging && event.modifiers.alt;
    if (!this.altHeld || (event.kind !== 'keydown' && event.kind !== 'keyup')) return false;
    if (!isModifierKey(event, 'Alt')) return false;
    if (event.kind === 'keyup') this.altHeld = false;
    return true;
  }

  /**
   * V98-E2 to E4: a built-in action without its key. What only a key event decides is left out:
   * the pair of opacity digits, whether a key that does nothing stays the browser's, and what the
   * active tool does with a key before the keymap sees it.
   */
  private runNamedAction(command: Extract<Command, { type: 'runAction' }>): CommandResult {
    const nothing: CommandResult = { ok: true, ids: [] };
    // Checked as a binding of this action on a key that no rule refuses.
    const layer = validateLayer(
      [{ chord: 'F1', action: command.action, args: command.args }],
      this.platform,
      () => false,
      (id) => this.extensions.tool(id) !== undefined,
    );
    if (!layer.ok) {
      return failure('editor.invalid-command', layer.path.endsWith('/args') ? '/args' : '/action');
    }
    const binding = layer.bindings[0]!;
    if (binding.action === null) return failure('editor.invalid-command', '/action');
    this.endTextGesture();
    // A held press may still become a drag, or wait to select on its release (V93-D8).
    if (this.gestureState !== null || this.pressHeld) return failure('editor.gesture-active');
    if (binding.action === 'opacityDigit') {
      return this.opacityDigit((binding.args as { digit: number }).digit, undefined);
    }
    this.opacityFirst = null;
    if (binding.action === 'selectSibling') {
      const { direction } = binding.args as { direction: 'next' | 'previous' };
      const sibling = this.siblingOf(direction);
      return sibling === null ? nothing : this.selectWithScope([sibling]);
    }
    const clipboardAction = binding.action === 'copy' || binding.action === 'cut';
    if (clipboardAction && this.selection.length === 0) return nothing;
    return this.runAction(binding);
  }

  /**
   * A bound action (M2 contract, section 7). Selection actions run their command on the current
   * selection and do nothing on an empty one; any other action is an extension command.
   */
  private runAction(binding: CanonicalBinding): CommandResult {
    const nothing: CommandResult = { ok: true, ids: [] };
    const selection = this.selection;
    const edit = this.pathEdit;
    if (edit !== null) {
      const result = this.runPathEditAction(binding, edit);
      if (result !== null) return result;
    }
    // V94-K6.
    if (
      LAYER_ACTIONS.has(binding.action!) &&
      (selection.length === 0 ||
        edit !== null ||
        this.imageCrop !== null ||
        this.gradientEdit !== null)
    ) {
      return nothing;
    }
    if (this.imageCrop !== null) {
      // V83-T5: the arrow keys move the image, Enter and Escape end the mode.
      if (binding.action === 'nudge') {
        return this.nudgeCrop(binding.args as { dx: number; dy: number });
      }
      if (binding.action === 'enterScope' || binding.action === 'exitScope') {
        this.endImageCrop();
        return nothing;
      }
    }
    if (this.gradientEdit !== null) {
      // V91-T5: Enter and Escape end the mode; Delete would remove the layer, not a stop.
      if (binding.action === 'delete') return nothing;
      if (binding.action === 'enterScope' || binding.action === 'exitScope') {
        this.endGradientEdit();
        return nothing;
      }
    }
    switch (binding.action) {
      case 'setTool':
        return this.run({
          type: 'setTool',
          tool: (binding.args as { tool: ToolId }).tool,
        });
      case 'undo':
        return this.run({ type: 'undo' });
      case 'redo':
        return this.run({ type: 'redo' });
      case 'delete':
        return selection.length === 0 ? nothing : this.run({ type: 'deleteNodes', ids: selection });
      case 'selectAll': {
        // The scope's children, or the page's (section 7), except hidden and locked ones (V31-E3).
        const ids = childrenOf(documentTree(this.document), this.scope ?? this.activePage).filter(
          (id) => {
            const node = this.document.nodes[id];
            return node !== undefined && node.visible && !isLocked(this.document, id);
          },
        );
        return this.run({ type: 'setSelection', ids });
      }
      case 'enterScope': {
        // A single selected container is entered and its children selected (section 5), and a
        // single selected path enters edit mode (M3 contract, section 4); any other selection
        // does nothing (still consumed).
        const node = selection.length === 1 ? this.document.nodes[selection[0]!] : undefined;
        // V31-E2b: a locked node is neither entered nor edited (consumed).
        if (node !== undefined && isLocked(this.document, node.id)) return nothing;
        if (node?.type === 'path') return this.run({ type: 'enterPathEdit', id: node.id });
        // One selected text node enters text edit mode, all text selected (M6b section 3.2).
        if (node?.type === 'text') return this.run({ type: 'enterTextEdit', id: node.id });
        // V83-T6: one selected shape filled with an image enters crop mode.
        if (node !== undefined && this.canDoubleClickCrop(node)) {
          return this.run({ type: 'enterImageCrop', id: node.id });
        }
        // V145-P4: one selected rectangle or ellipse enters path edit mode.
        if (node?.type === 'rectangle' || node?.type === 'ellipse') {
          return this.run({ type: 'enterPathEdit', id: node.id });
        }
        if (!isContainer(node)) return nothing;
        if (isSection(node)) {
          // V174-E1: no scope, and the children that are not locked or hidden.
          const ids = node.children.filter((id) => {
            const child = this.document.nodes[id]!;
            return child.visible && child.locked !== true;
          });
          return this.run({ type: 'setSelection', ids });
        }
        this.run({ type: 'setScope', id: node.id });
        return this.run({ type: 'setSelection', ids: node.children });
      }
      case 'exitScope': {
        // Without a scope, Escape clears the selection. With one, the scope node is selected and
        // the scope moves to its nearest container ancestor that is not a top-level frame or
        // symbol (their children are targets at the page already, M7 section 1.2), or the page.
        const scope = this.scope;
        if (scope === null) return this.run({ type: 'setSelection', ids: [] });
        return this.selectWithScope([scope]);
      }
      case 'selectParent': {
        // V93-K1.
        const tree = documentTree(this.document);
        const parentOf = (id: string) => tree.node(id)!.parent;
        if (selection.every((id) => tree.page(parentOf(id)) !== undefined)) return nothing;
        return this.selectWithScope(
          selection.map((id) => (tree.page(parentOf(id)) === undefined ? parentOf(id) : id)),
        );
      }
      case 'releaseTab':
        // V93-K3.
        this.tabReleased = true;
        return nothing;
      case 'rename':
        // V94-K2.
        if (selection.length === 1) {
          this.emit({ type: 'request', request: 'rename', id: selection[0]! });
        }
        return nothing;
      case 'showShortcuts':
        // V94-K5.
        this.emit({ type: 'request', request: 'showShortcuts' });
        return nothing;
      case 'showCommands':
        // V98-E1.
        this.emit({ type: 'request', request: 'showCommands' });
        return nothing;
      case 'showFind':
        // V154-E6.
        this.emit({ type: 'request', request: 'showFind' });
        return nothing;
      case 'swapFillStroke':
        // V94-K4.
        return selection.some((id) => takesSwap(this.document.nodes[id]))
          ? this.run({ type: 'swapFillStroke', ids: selection })
          : nothing;
      case 'group':
      case 'maskGroup':
      case 'frameSelection':
      case 'sectionSelection': {
        if (selection.length === 0) return nothing;
        // As the next-host toolbar does, the new group becomes the selection.
        const kinds = { frameSelection: 'frame', sectionSelection: 'section' } as const;
        const { action } = binding;
        const kind = action === 'group' || action === 'maskGroup' ? action : kinds[action];
        const result = this.run({ type: 'groupNodes', ids: selection, kind });
        if (result.ok) this.run({ type: 'setSelection', ids: result.ids });
        return result;
      }
      case 'boolean': {
        // E41 contract, section 6; the command selects its result (E41-B3). V129-L4: it changes
        // the operation of a boolean selected alone.
        if (selection.length === 0) return nothing;
        const { op } = binding.args as { op: BooleanOp };
        const [id] = selection;
        return selection.length === 1 && this.document.nodes[id!]?.type === 'boolean'
          ? this.run({ type: 'setNodeProps', id: id!, props: { op } })
          : this.run({ type: 'booleanNodes', ids: selection, op });
      }
      case 'flatten': {
        // V129-L4: the selected booleans; the other selected layers stay as they are.
        const ids = selection.filter((id) => this.document.nodes[id]?.type === 'boolean');
        return ids.length === 0 ? nothing : this.run({ type: 'flattenNodes', ids });
      }
      case 'joinPaths':
        // V177-K1: a refusal leaves everything as it is.
        return selection.length === 2
          ? this.run({ type: 'joinPaths', ids: [selection[0]!, selection[1]!] })
          : nothing;
      // V75-K1: one screen pixel at the current zoom is the strength of Simplify.
      case 'outlineStroke':
        return selection.length === 0
          ? nothing
          : this.run({ type: 'outlineStrokes', ids: selection });
      case 'simplify':
        return selection.length === 0
          ? nothing
          : this.run({ type: 'simplifyPaths', ids: selection, tolerance: 1 / this.viewport.zoom });
      case 'addAutoLayout': {
        // V-34 section 5: a wrapping frame becomes the selection.
        if (selection.length === 0) return nothing;
        const result = this.run({ type: 'addAutoLayout', ids: selection });
        if (result.ok && result.ids.length > 0) {
          this.run({ type: 'setSelection', ids: result.ids });
        }
        return result;
      }
      case 'removeAutoLayout':
        if (selection.length === 0) return nothing;
        return this.run({ type: 'removeAutoLayout', ids: selection });
      case 'ungroup': {
        // `ungroupNodes` takes one group or section; another selection does nothing (still consumed).
        const node = selection.length === 1 ? this.document.nodes[selection[0]!] : undefined;
        if (!isGroup(node) && !isSection(node)) return nothing;
        const released = node.children;
        const result = this.run({ type: 'ungroupNodes', id: node.id });
        if (result.ok) this.run({ type: 'setSelection', ids: released });
        return result;
      }
      case 'duplicate': {
        if (selection.length === 0) return nothing;
        const offset =
          (binding.args as { offset?: PagePoint } | undefined)?.offset ?? this.repeatOffset();
        const result = this.run({
          type: 'duplicateNodes',
          ids: selection,
          ...(offset === undefined ? {} : { offset }),
        });
        // As for `group`, the copies become the selection, so a nudge moves them.
        if (result.ok) this.run({ type: 'setSelection', ids: result.ids });
        return result;
      }
      case 'nudge': {
        // V31-E2b: locked nodes stay put; with none left the nudge is a consumed no-op.
        const free = this.unlockedSelection();
        if (free.length === 0) return nothing;
        const { dx, dy } = binding.args as { dx: number; dy: number };
        return this.run({ type: 'nudgeNodes', ids: free, dx, dy });
      }
      case 'toggleLocked': {
        // V31-E5: lock all when any selected node is unlocked, else unlock all; one step.
        if (selection.length === 0) return nothing;
        const lock = selection.some((id) => this.document.nodes[id]?.locked !== true);
        return this.run({ type: 'setLayerState', ids: selection, locked: lock });
      }
      case 'toggleTextStyle':
        // V49-E3.
        return this.run({
          type: 'toggleTextStyle',
          key: (binding.args as { key: TextStyleKey }).key,
        });
      case 'toggleTextList':
        // V70-E5, V112-E3.
        return this.run({
          type: 'toggleTextList',
          list: (binding.args as { list: TextListKind }).list,
        });
      case 'shiftTextListLevel':
        // V112-E4.
        return this.run({
          type: 'shiftTextListLevel',
          by: (binding.args as { by: 1 | -1 }).by,
        });
      case 'stepTextSize':
        return this.stepTextSize((binding.args as { by: 1 | -1 }).by);
      case 'createComponent': {
        // V145-K1: as the toolbar's button, the new component becomes the selection.
        const result = this.run({ type: 'createSymbol', ids: selection });
        if (result.ok) this.run({ type: 'setSelection', ids: result.ids });
        return result;
      }
      case 'toggleVisible': {
        // V31-E5: hide all when any selected node is visible, else show all; one step.
        if (selection.length === 0) return nothing;
        const show = !selection.some((id) => this.document.nodes[id]?.visible !== false);
        return this.run({ type: 'setLayerState', ids: selection, visible: show });
      }
      case 'reorder': {
        if (selection.length === 0) return nothing;
        const { op } = binding.args as { op: ReorderOp };
        return this.run({ type: 'reorderNodes', ids: selection, op });
      }
      case 'align': {
        // V94-K1: as the property panel's button.
        if (!canAlign(this.document, selection)) return nothing;
        const { edge } = binding.args as { edge: AlignEdge };
        return this.run({ type: 'alignNodes', ids: selection, edge });
      }
      case 'distribute': {
        // V145-K2: as the property panel's button.
        if (!canDistribute(this.document, selection)) return nothing;
        const { axis } = binding.args as { axis: DistributeAxis };
        return this.run({ type: 'distributeNodes', ids: selection, axis });
      }
      case 'tidy':
        // V151-K1.
        return canTidy(this.document, selection)
          ? this.run({ type: 'tidyNodes', ids: selection })
          : nothing;
      case 'flip': {
        // V53-K1.
        const ids = this.withoutSections(selection);
        if (ids.length === 0) return nothing;
        const { axis } = binding.args as { axis: 'horizontal' | 'vertical' };
        return this.run({ type: 'flipNodes', ids, axis });
      }
      case 'pasteReplace': {
        // V156-K1, and the next two: locked layers stay as they are.
        const ids = this.unlockedSelection();
        return ids.length === 0 ? nothing : this.run({ type: 'pasteReplace', ids });
      }
      case 'rotate90': {
        const ids = this.withoutSections(this.unlockedSelection());
        if (ids.length === 0) return nothing;
        const { direction } = binding.args as { direction: 'right' | 'left' };
        const angle = direction === 'right' ? Math.PI / 2 : -Math.PI / 2;
        return this.run({ type: 'rotateNodes', ids, angle });
      }
      case 'fitFrame': {
        const ids = this.withoutSections(this.unlockedSelection());
        return ids.some((id) => isFittingFrame(this.document, this.document.nodes[id]))
          ? this.run({ type: 'fitFrames', ids })
          : nothing;
      }
      case 'goToMainComponent':
        return this.goToMainComponent();
      case 'zoomIn':
        return this.run({ type: 'zoomBy', factor: 2 });
      case 'zoomOut':
        return this.run({ type: 'zoomBy', factor: 0.5 });
      case 'zoomToFit':
        return this.run({ type: 'zoomTo', target: 'fit' });
      case 'zoomToSelection':
        return this.run({ type: 'zoomTo', target: 'selection' });
      case 'zoomTo100':
        return this.run({ type: 'zoomTo', target: 'actual' });
      // V-38 contract, V38-C4.
      case 'toggleRulers':
        return this.run({ type: 'setRulersVisible', visible: !this.rulersVisible });
      case 'toggleLayoutGrids':
        return this.run({ type: 'setLayoutGridsVisible', visible: !this.layoutGridsVisible });
      // V155-C3.
      case 'toggleOutlineView':
        return this.run({ type: 'setOutlineView', enabled: !this.outlineView });
      case 'togglePixelGrid':
        return this.run({ type: 'setPixelGridVisible', visible: !this.pixelGridVisible });
      // The in-memory clipboard (section 6); the dispatch leaves an empty-selection copy or
      // cut unconsumed before it gets here.
      case 'copy':
        return this.run({ type: 'copy', ids: selection });
      case 'cut':
        return this.run({ type: 'cut', ids: selection });
      case 'paste':
        return this.run({ type: 'paste' });
      // V54-E4.
      case 'copyStyle':
        return this.run({ type: 'copyStyle' });
      case 'pasteStyle':
        return this.run({ type: 'pasteStyle' });
      // Outside path edit mode (M3 contract, section 4).
      case 'togglePathClosed':
      case 'cutPath':
        return nothing;
      default: {
        const command = { type: 'runCommand', id: binding.action! } as const;
        return this.run(binding.args === undefined ? command : { ...command, args: binding.args });
      }
    }
  }

  /** The selected layers that are not locked, by themselves or by a layer around them. */
  private unlockedSelection(): readonly string[] {
    return this.selection.filter((id) => !isLocked(this.document, id));
  }

  /** V174-K3: `ids` without the sections, which take no opacity, turn, flip or fit. */
  private withoutSections(ids: readonly string[]): readonly string[] {
    return ids.filter((id) => !isSection(this.document.nodes[id]));
  }

  /** V156-K2: selects the component of the one selected instance, on its page and in view. */
  private goToMainComponent(): CommandResult {
    const node = this.selection.length === 1 ? this.document.nodes[this.selection[0]!] : undefined;
    const component = node?.type === 'instance' ? node.symbol : undefined;
    const page =
      component === undefined ? undefined : pageOf(documentTree(this.document), component);
    if (component === undefined || page === undefined) return { ok: true, ids: [] };
    if (page !== this.activePage) {
      const shown = this.run({ type: 'setActivePage', id: page });
      if (!shown.ok) return shown;
    }
    const selected = this.selectWithScope([component]);
    if (!selected.ok || this.viewportCentre() === null) return selected;
    return this.run({ type: 'zoomTo', target: 'reveal' });
  }

  /** Whether the selection is exactly the copies that `lastCopy` holds. */
  private copiesSelected(): boolean {
    const copies = new Set(this.lastCopy?.map(([, copy]) => copy));
    return copies.size === this.selection.length && this.selection.every((id) => copies.has(id));
  }

  /** V145-D1: a selection of anything but the last copies forgets them. */
  private syncLastCopy(): void {
    if (this.lastCopy !== null && !this.copiesSelected()) this.lastCopy = null;
  }

  /** V145-D2: the offset that repeats the last copy's move, or undefined to copy in place. */
  private repeatOffset(): PagePoint | undefined {
    if (this.lastCopy === null || !this.copiesSelected()) return undefined;
    return copyOffset(this.document, this.activePage, this.lastCopy) ?? undefined;
  }

  /**
   * V73-K2 to K4: a digit sets the selection's opacity in tenths at once (0 is 100%), and a second
   * one in time makes the two an exact percentage that replaces the first one's undo step.
   */
  private opacityDigit(digit: number, time: number | undefined): CommandResult {
    const first = this.opacityFirst;
    this.opacityFirst = null;
    const ids = this.withoutSections(this.selection);
    if (ids.length === 0) return { ok: true, ids: [] };
    const set = (opacity: number) => ({ type: 'setStyle', ids, style: { opacity } }) as const;
    if (
      first !== null &&
      time !== undefined &&
      time >= first.time &&
      time - first.time <= OPACITY_PAIR_MS
    ) {
      const command = set((10 * first.digit + digit) / 100);
      return first.entry === null ? this.run(command) : this.replaceStep(first.entry, command);
    }
    const { document } = this;
    const result = this.run(set(digit === 0 ? 1 : digit / 10));
    if (result.ok && time !== undefined) {
      const changed = this.document !== document;
      this.opacityFirst = { digit, time, entry: changed ? this.undoStack.at(-1)! : null };
    }
    return result;
  }

  /**
   * V73-K4: runs `command`, which draws no ID, on the document before the top step `entry` and puts
   * its step in that one's place, or none when it changes nothing there.
   */
  private replaceStep(entry: HistoryEntry, command: DocumentCommand): CommandResult {
    const base = entry.before;
    const result = applyEdit(base, command, this.context(true));
    if (!result.ok) return result;
    this.interrupt();
    this.undoStack.pop();
    if (result.document !== base) {
      this.undoStack.push({
        before: base,
        after: result.document,
        touched: result.touched,
        drawn: [],
        caret: null,
      });
    }
    // A node only the first digit changed is back at its `base` value and must be drawn again.
    const touched = new Set([...entry.touched, ...result.touched]);
    this.changeDocument(result.document, 'command', touched);
    return { ok: true, ids: [] };
  }

  /**
   * The built-in actions that act on anchors in path edit mode (M3 contract, section 4), or null
   * for an action that keeps its M2 meaning. `nudge` moves the anchor selection, `selectAll`
   * selects every anchor, `enterScope` and `exitScope` end edit mode with the path still
   * selected, and `togglePathClosed` closes or opens the subpath of the anchor selection.
   * `cutPath` cuts at the anchor selection and `joinPaths` joins its two ends (V-177 contract,
   * section 5).
   * `delete` removes the anchor selection, or deletes the node when no subpath would remain.
   * With an empty anchor selection `delete`, `nudge` and `togglePathClosed` are consumed no-ops.
   */
  private runPathEditAction(binding: CanonicalBinding, edit: PathEditState): CommandResult | null {
    const nothing: CommandResult = { ok: true, ids: [] };
    switch (binding.action) {
      case 'delete': {
        if (edit.anchors.length === 0) return nothing;
        const result = this.run({ type: 'removePathAnchors', id: edit.id, anchors: edit.anchors });
        if (result.ok || result.code !== 'editor.empty-path') return result;
        // Removing every anchor deletes the node instead, in one step (M3-Q4); edit mode ends.
        return this.run({ type: 'deleteNodes', ids: [edit.id] });
      }
      case 'togglePathClosed':
        return this.togglePathClosed(edit);
      case 'cutPath': {
        // V177-K2.
        const ends = this.pathCuts(edit);
        if (ends.length === 0) return nothing;
        const result = this.run({ type: 'cutPathAnchors', id: edit.id, anchors: edit.anchors });
        if (result.ok) this.run({ type: 'setPathSelection', anchors: ends });
        return result;
      }
      case 'joinPaths': {
        // V177-K1.
        const joint = this.pathJoint(edit);
        if (joint === null) return nothing;
        const [a, b] = edit.anchors as readonly [PathAnchorRef, PathAnchorRef];
        const result = this.run({ type: 'joinPathEnds', id: edit.id, a, b });
        if (result.ok) this.run({ type: 'setPathSelection', anchors: joint });
        return result;
      }
      case 'nudge': {
        if (edit.anchors.length === 0) return nothing;
        const { dx, dy } = binding.args as { dx: number; dy: number };
        return this.run({ type: 'movePathAnchors', id: edit.id, anchors: edit.anchors, dx, dy });
      }
      case 'selectAll': {
        const node = editablePath(this.document, this.activePage, edit.id)!;
        return this.run({ type: 'setPathSelection', anchors: allAnchors(node.path) });
      }
      case 'enterScope':
      case 'exitScope':
        this.setPathEditState(null);
        return nothing;
      default:
        return null;
    }
  }

  /** The anchors that `cutPath` selects in path edit mode (V177-K2); none when it cuts nothing. */
  private pathCuts({ id, anchors }: PathEditState): PathAnchorRef[] {
    return arrivingEnds(editablePath(this.document, this.activePage, id)!.path, anchors);
  }

  /**
   * The anchors that `joinPaths` selects in path edit mode (V177-K1); null unless exactly two ends
   * of open subpaths are selected.
   */
  private pathJoint({ id, anchors }: PathEditState): PathAnchorRef[] | null {
    const [a, b] = anchors;
    if (a === undefined || b === undefined || anchors.length > 2) return null;
    return jointAnchors(editablePath(this.document, this.activePage, id)!, a, b);
  }

  /** The `pathCommands` query (V177-K4). */
  private pathCommands(): PathCommands {
    const { pathEdit: edit, selection } = this;
    if (edit !== null) {
      return { cut: this.pathCuts(edit).length > 0, join: this.pathJoint(edit) !== null };
    }
    return {
      cut: false,
      join: selection.length === 2 && canJoinPaths(this.document, selection, this.activePage),
    };
  }

  /**
   * `togglePathClosed` in edit mode (M3 contract, section 4): when the selected anchors lie in
   * one subpath it closes an open one, and opens a closed one at segment `k` when exactly the two
   * ends of segment `k` are selected (the lowest such `k`), else at its closing segment; any
   * other anchor selection is a consumed no-op.
   */
  private togglePathClosed(edit: PathEditState): CommandResult {
    const { id, anchors } = edit;
    const subpath = anchors[0]?.subpath;
    if (subpath === undefined || anchors.some((ref) => ref.subpath !== subpath)) {
      return { ok: true, ids: [] };
    }
    const model = readAnchorModel(editablePath(this.document, this.activePage, id)!.path)[subpath]!;
    if (!model.closed) return this.run({ type: 'closePathSubpath', id, subpath });
    const n = model.anchors.length;
    const selected = new Set(anchors.map((ref) => ref.anchor));
    const segment = model.segments.findIndex((_, k) => {
      const ends = new Set([k, (k + 1) % n]);
      return ends.size === selected.size && [...ends].every((a) => selected.has(a));
    });
    return this.run({
      type: 'openPathSubpath',
      id,
      subpath,
      ...(segment < 0 ? {} : { segment }),
    });
  }

  /** A wheel event (M2 contract, section 3): Ctrl or Meta zooms about the point, else it pans. */
  private wheel(event: Extract<InputEvent, { kind: 'wheel' }>): CommandResult {
    const { position, zoom } = this.viewport;
    const { modifiers, deltaX, deltaY } = event;
    if (modifiers.ctrl || modifiers.meta) {
      return this.zoomAbout(event.point, clampZoom(zoom * 2 ** (-deltaY / 100)));
    }
    // Shift with no horizontal delta turns a vertical scroll into a horizontal pan.
    const [dx, dy] = modifiers.shift && deltaX === 0 ? [deltaY, 0] : [deltaX, deltaY];
    return this.setCamera({ x: position.x + dx / zoom, y: position.y + dy / zoom }, zoom);
  }

  /** The viewport centre in page space, or null before `setViewportSize`. */
  private viewportCentre(): PagePoint | null {
    const size = this.viewportSize;
    if (size === null) return null;
    const { position, zoom } = this.viewport;
    return { x: position.x + size.width / (2 * zoom), y: position.y + size.height / (2 * zoom) };
  }

  /** Zooms to `z1` keeping the page point `p` under the same screen pixel. */
  private zoomAbout(p: PagePoint, z1: number): CommandResult {
    const { position, zoom: z0 } = this.viewport;
    // An unchanged zoom keeps the camera as is (p − (p − position) need not round back).
    if (z1 === z0) return { ok: true, ids: [] };
    return this.setCamera(
      { x: p.x - (p.x - position.x) * (z0 / z1), y: p.y - (p.y - position.y) * (z0 / z1) },
      z1,
    );
  }

  /** `zoomTo` `fit` or `selection` (M2 contract, section 3); no bounds changes nothing. */
  private zoomToBounds(target: 'fit' | 'selection'): CommandResult {
    const { width: W, height: H } = this.viewportSize!;
    let ids: readonly string[] = this.selection;
    if (target === 'fit') {
      const page = this.document.pages.find((entry) => entry.id === this.activePage)!;
      // V174-D4: what hangs out of a section counts, as what a group holds does.
      const shown = (children: readonly string[]): readonly string[] =>
        children.flatMap((id) => {
          const node = this.document.nodes[id];
          if (node?.visible === false) return [];
          return isSection(node) ? [id, ...shown(node.children)] : [id];
        });
      ids = shown(page.children);
    }
    const b = boundsOf(this.document, ids, this.booleans);
    if (b === null) return { ok: true, ids: [] };
    const scales: number[] = [];
    if (b.width > 0) scales.push((W > FIT_PADDING ? W - FIT_PADDING : W) / b.width);
    if (b.height > 0) scales.push((H > FIT_PADDING ? H - FIT_PADDING : H) / b.height);
    const z = scales.length === 0 ? this.viewport.zoom : clampZoom(Math.min(...scales));
    return this.setCamera(
      { x: b.x + b.width / 2 - W / (2 * z), y: b.y + b.height / 2 - H / (2 * z) },
      z,
    );
  }

  /** V154-E7: the view centred on the selection's box, unless it is wholly in the view. */
  private revealSelection(): CommandResult {
    const { position, zoom } = this.viewport;
    const width = this.viewportSize!.width / zoom;
    const height = this.viewportSize!.height / zoom;
    const box = boundsOf(this.document, this.selection, this.booleans);
    if (
      box === null ||
      (box.x >= position.x &&
        box.y >= position.y &&
        box.x + box.width <= position.x + width &&
        box.y + box.height <= position.y + height)
    ) {
      return { ok: true, ids: [] };
    }
    return this.setCamera(
      { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2 },
      zoom,
    );
  }

  /**
   * Every computed viewport change (M2 contract, section 3): a camera equal to the current one
   * sends nothing and raises no event; otherwise it takes the `setViewport` path.
   */
  private setCamera(position: PagePoint, zoom: number): CommandResult {
    const current = this.viewport;
    const camera = { position: { x: position.x + 0, y: position.y + 0 }, zoom };
    if (!isCamera(camera)) return failure('editor.invalid-camera');
    if (
      camera.zoom === current.zoom &&
      camera.position.x === current.position.x &&
      camera.position.y === current.position.y
    ) {
      return { ok: true, ids: [] };
    }
    const frozen = deepFreeze(camera);
    if (!this.applyCamera(frozen)) return failure('editor.invalid-camera');
    this.viewport = frozen;
    this.refresh({ type: 'session', field: 'viewport' });
    return { ok: true, ids: [] };
  }

  /** V149-L0: a gesture for the host's own controls, such as a drag in a panel. */
  beginGesture(): EditorGesture | null {
    if (this.pressHeld || !this.startGesture(null, true)) return null;
    const own = this.gestureState;
    const isActive = () => this.gestureState === own;
    return Object.freeze({
      get active() {
        return isActive();
      },
      update: (command: DocumentCommand) =>
        isActive()
          ? this.held(() => this.updateGesture(command))
          : failure('editor.invalid-command'),
      replace: (commands: readonly DocumentCommand[]) =>
        isActive()
          ? this.held(() => this.replaceGesture(commands))
          : failure('editor.invalid-command'),
      commit: () => {
        if (isActive()) this.held(() => this.commitGesture());
      },
      cancel: () => {
        if (isActive()) this.held(() => this.cancelGesture());
      },
    });
  }

  private startGesture(text: TextGesture | null = null, host = false): boolean {
    if (this.gestureState !== null) return false;
    this.gestureState = {
      base: this.document,
      touched: new Set(),
      updated: false,
      accepted: [],
      selection: this.selection,
      pathEdit: this.pathEdit,
      mode: null,
      text,
      host,
      placed: new Set(),
      starts: new Map(),
      sizes: new Map(),
      indexed: new Map(),
    };
    return true;
  }

  private updateGesture(command: DocumentCommand): CommandResult {
    const gesture = this.gestureState;
    if (gesture === null) return failure('editor.invalid-command');
    if (typeof command !== 'object' || command === null) return failure('editor.invalid-command');
    const type = (command as { type?: unknown }).type;
    if (typeof type === 'string' && RELATIVE_COMMANDS.has(type)) {
      return failure('editor.invalid-command', '/type');
    }
    // Groups refit only at commit (M1 contract, section 4.2). Its draws run on the live document.
    const live = this.document;
    const result = this.gestureStep(gesture, live, () =>
      applyEdit(live, command, {
        ...this.context(false),
        resizeBase: gesture.base,
        gestureOrigin: { document: gesture.base, starts: gesture.starts, sizes: gesture.sizes },
      }),
    );
    return this.applyGestureResult(gesture, result);
  }

  /**
   * `replace` (M2 contract, S1): the commands apply in order to the pre-gesture document, with
   * the same rules as `update` (groups refit at commit; a resized container restores its
   * subtree from the pre-gesture state); the result replaces the live document as a whole.
   */
  private replaceGesture(commands: readonly DocumentCommand[]): CommandResult {
    const gesture = this.gestureState;
    if (gesture === null) return failure('editor.invalid-command');
    if (!Array.isArray(commands)) return failure('editor.invalid-command', '/commands');
    let document = gesture.base;
    // V143-P3: the active page follows the commands from the pre-gesture document on.
    let page = this.basePage();
    const touched = new Set<string>();
    const created: string[] = [];
    let copies: typeof this.lastCopy = null;
    const indexed = new Map<string, boolean>();
    for (const [index, command] of (commands as readonly DocumentCommand[]).entries()) {
      if (typeof command !== 'object' || command === null) {
        return failure('editor.invalid-command', `/commands/${index}`);
      }
      // Each step draws on the document the steps before it made.
      const on = document;
      const result = this.gestureStep(gesture, on, () =>
        applyEdit(on, command, {
          ...this.context(false),
          activePage: page,
          resizeBase: gesture.base,
          gestureOrigin: { document: gesture.base, starts: gesture.starts, sizes: gesture.sizes },
        }),
      );
      if (!result.ok) return result;
      document = result.document;
      page = followPage(on, document, page);
      result.touched.forEach((id) => touched.add(id));
      collectLayoutMarks(gesture, result);
      result.indexed?.forEach(([id, keep]) => indexed.set(id, keep));
      created.push(...result.created);
      copies = result.copies ?? copies;
    }
    // V48-E1: the discarded updates' index flags go with them.
    gesture.indexed = indexed;
    // Nodes an earlier update or replace changed return to their pre-gesture state, so they are
    // part of this change too; the event lists the nodes that differ from the live document.
    gesture.touched.forEach((id) => touched.add(id));
    touched.forEach((id) => gesture.touched.add(id));
    gesture.updated = true;
    const previous = this.document;
    if (document !== previous) {
      const changed = [...touched].filter((id) => nodeIn(previous, id) !== nodeIn(document, id));
      this.changeDocument(document, 'gesture-update', changed, undefined, page);
    }
    if (copies !== null) this.lastCopy = copies;
    return { ok: true, ids: created };
  }

  private editGesture(edit: GestureEdit): CommandResult {
    const gesture = this.gestureState;
    if (gesture === null) return failure('editor.invalid-command');
    // A resize, a mirror and a map start from the pre-gesture document (V-111, V-113), so no
    // update keeps what an earlier one changed, such as a sizing made fixed or a parent that a
    // layout pass moved. A line edit sets its node whole and applies to the live document.
    const restarts = edit.kind !== 'line';
    let document = restarts ? gesture.base : this.document;
    let touched: readonly string[] = [];
    if (edit.kind === 'mirror' || edit.kind === 'resize') {
      // The resize's frames first, on the pre-gesture document, so the flipped frame and its
      // mirrored content land as one update (V-24).
      const frames = edit.frames;
      const on = document;
      const sized = this.gestureStep(gesture, on, () =>
        applyEdit(
          on,
          { type: 'setFrames', frames },
          {
            ...this.context(false),
            resizeBase: gesture.base,
            gestureOrigin: { document: gesture.base, starts: gesture.starts, sizes: gesture.sizes },
            resizing: edit.scaled,
          },
        ),
      );
      if (edit.kind === 'resize') return this.applyRestartedResult(gesture, sized);
      if (!sized.ok) return sized;
      collectLayoutMarks(gesture, sized);
      sized.indexed?.forEach(([id, keep]) => gesture.indexed.set(id, keep));
      document = sized.document;
      touched = sized.touched;
    }
    const result = applyGestureEdit(
      document,
      gesture.base,
      edit,
      this.extensions,
      this.expansions,
      this.layout,
      gesture.starts,
    );
    const whole =
      !result.ok || touched.length === 0
        ? result
        : { ...result, touched: [...new Set([...touched, ...result.touched])] };
    return restarts
      ? this.applyRestartedResult(gesture, whole)
      : this.applyGestureResult(gesture, whole);
  }

  /**
   * The result of an edit that started from the pre-gesture document: as in `replace`, the
   * nodes an earlier update changed return to that state and are part of this change too, so
   * the event lists the nodes that differ from the live document.
   */
  private applyRestartedResult(gesture: Gesture, result: EditResult): CommandResult {
    if (!result.ok) return result;
    const previous = this.document;
    const next = result.document;
    result.touched.forEach((id) => gesture.touched.add(id));
    const changed = [...gesture.touched].filter((id) => nodeIn(previous, id) !== nodeIn(next, id));
    return this.applyGestureResult(gesture, { ...result, touched: changed });
  }

  private applyGestureResult(gesture: Gesture, result: EditResult): CommandResult {
    if (!result.ok) return result;
    result.touched.forEach((id) => gesture.touched.add(id));
    collectLayoutMarks(gesture, result);
    result.indexed?.forEach(([id, keep]) => gesture.indexed.set(id, keep));
    gesture.updated = true;
    this.changeDocument(result.document, 'gesture-update', result.touched);
    if (result.copies !== undefined) this.lastCopy = result.copies;
    return { ok: true, ids: result.created };
  }

  /**
   * The snap overlay of the active gesture; a value equal to the current one raises no event.
   * Outside a gesture only clearing is accepted.
   */
  private setSnap(overlay: SnapOverlay | null): void {
    if (overlay !== null && this.gestureState === null) return;
    const key = JSON.stringify(overlay);
    if (key === this.snapKey) return;
    this.snapKey = key;
    this.snap = overlay === null ? null : deepFreeze(structuredCopy(overlay));
    this.refresh({ type: 'session', field: 'snap' });
  }

  /** V148-H4: the spacing drag of the active gesture; an equal value raises no event. */
  private setSpacing(drag: SpacingDrag | null): void {
    if (drag !== null && this.gestureState === null) return;
    if (JSON.stringify(drag) === JSON.stringify(this.spacing)) return;
    this.spacing = drag === null ? null : deepFreeze({ ...drag, sides: [...drag.sides] });
    this.refresh({ type: 'session', field: 'spacing' });
  }

  /** V148-T2: what `command` makes of the pre-gesture document, kept apart from the gesture. */
  private trial(command: DocumentCommand): DocumentV8 | null {
    const base = this.gestureState?.base;
    if (base === undefined) return null;
    const { drawing } = this;
    this.drawing = [];
    const result = applyEdit(base, command, {
      ...this.context(false),
      activePage: this.basePage(),
      resizeBase: base,
    });
    this.drawing = drawing;
    return result.ok ? result.document : null;
  }

  private commitGesture(): void {
    try {
      this.commitGestureState();
    } finally {
      // The overlay and the spacing drag end with the gesture (M2 section 4.2, V148-H4).
      this.setSnap(null);
      this.setSpacing(null);
    }
  }

  private commitGestureState(): void {
    const gesture = this.gestureState;
    if (gesture === null) return;
    this.gestureState = null;
    // A gesture with no update (a click), or one replaced back to the pre-gesture document,
    // creates no step and no change.
    if (!gesture.updated || this.document === gesture.base) return;
    const refit = refitGesture(
      gesture.base,
      this.document,
      gesture.touched,
      this.extensions,
      this.expansions,
      {
        placed: gesture.placed,
        indexed: gesture.indexed,
        layout: this.layout,
      },
    );
    // A refit that fails the model's rules (binary64 overflow) leaves the live document as is.
    const after = refit.ok ? refit.document : this.document;
    // The step lists only nodes that differ between the pre-gesture and committed documents,
    // added or removed ones included, so an ID an earlier update touched and a later replace
    // discarded is not listed. The commit event adds the nodes the refit changed from the live
    // document, so the renderer follows every change.
    const live = this.document;
    const candidates = [...gesture.touched, ...(refit.ok ? refit.touched : [])];
    const touched = sorted(candidates.filter((id) => nodeDiffers(gesture.base, after, id)));
    const changed = sorted(
      candidates.filter(
        (id) => nodeDiffers(gesture.base, after, id) || nodeDiffers(live, after, id),
      ),
    );
    // A commit byte-identical to the pre-gesture document (a move or resize snapped back to its
    // origin) records no step; the live document returns to the pre-gesture one, and the commit
    // event, listing every node the gesture touched, lets the renderer resync (M2-U3).
    if (touched.length === 0 && samePages(gesture.base, after)) {
      if (live !== gesture.base) {
        this.changeDocument(gesture.base, 'gesture-commit', sorted(gesture.touched));
      }
      return;
    }
    // Including IDs of updates the commit discarded, which errs on the safe side.
    const drawn = this.unlink([...new Set(gesture.accepted)]);
    // A node moved away and back is a new object of the same value: the projector, which keeps
    // nodes by identity (E26-U4), is given it on undo and redo.
    const projected = sorted(
      candidates.filter((id) => nodeIn(gesture.base, id) !== nodeIn(after, id)),
    );
    this.undoStack.push({
      before: gesture.base,
      after,
      touched,
      drawn,
      ...(projected.length === touched.length ? {} : { projected }),
      // A composition commit gets its caret entry and merges by section 8.2 through
      // `recordTextStep` right after (`endTextGesture`), as `editText` does.
      caret: null,
    });
    this.redoStack = [];
    this.changeDocument(after, 'gesture-commit', changed);
  }

  /**
   * Ends any drag before a command that replaces its base, and tells the active tool, so its
   * drag or overlay state does not outlive the change. `always` resets the tool even without a
   * drag (load and tool switches drop overlay state).
   */
  private interrupt(always = false): void {
    const active = this.gestureState?.host === false;
    this.cancelGesture();
    if (active || always) this.tools.get(this.tool)?.reset();
  }

  /**
   * Restores the pre-gesture document and the selection recorded at `begin`, filtered to nodes
   * of the active page (M2 contract, section 2). The text gesture is never cancelled here: it
   * commits by the forced end (M6b contract, section 7.3), so every path that ends a gesture
   * through `interrupt` or here directly (a page switch, `loadDocument`, `setTool`, `pointercancel`, an
   * extension tool's throw, `startPending`) commits the composing text.
   */
  private cancelGesture(): void {
    const gesture = this.gestureState;
    if (gesture === null) return;
    if (gesture.text !== null) {
      this.endTextGesture();
      return;
    }
    this.gestureState = null;
    if (gesture.updated && this.document !== gesture.base) {
      this.changeDocument(gesture.base, 'gesture-cancel', gesture.touched);
    }
    // V149-L0: no press of the canvas set the selection or the anchors for this gesture.
    if (gesture.host) return;
    const tree = documentTree(this.document);
    const kept = gesture.selection.filter((id) => pageOf(tree, id) === this.activePage);
    this.setSelectionState(normalizeSelection(this.document, this.activePage, kept) ?? []);
    // The anchor selection recorded at `begin` comes back while the same path is in edit mode
    // (M3 contract, section 4).
    if (gesture.pathEdit !== null && this.pathEdit?.id === gesture.pathEdit.id) {
      this.setPathEditState(gesture.pathEdit);
    }
    this.setSnap(null);
    this.setSpacing(null);
  }

  private changeDocument(
    document: DocumentV8,
    cause: DocumentChangeCause,
    touched: Iterable<string>,
    projected?: Iterable<string>,
    activePage?: string,
  ): void {
    const previous = this.document;
    this.document = document;
    // V145-P3: a gesture's updates and its return to the converted document leave a conversion
    // untouched; anything else ends that.
    if (
      this.conversion !== null &&
      cause !== 'gesture-update' &&
      document !== this.conversion.entry.after
    ) {
      this.conversion = null;
    }
    const ids = sorted(touched);
    if (document !== previous) this.keepBooleans(cause === 'load' ? null : ids);
    this.revision += 1;
    this.opacityFirst = null;
    // Any document change breaks the merge (section 8.2); a text step records its own merge
    // after its change (`recordTextStep`).
    this.textMerge = null;
    // V138-B-X3: also the instances that show other variable values, whose nodes need not change.
    const modes = modeChanges(document, previous, ids);
    const changed = projected === undefined ? ids : sorted(projected);
    const scene = modes.length === 0 ? changed : sorted(new Set([...changed, ...modes]));
    // A load activates the first page; removing or undoing away the active page activates the
    // page now at its index, else the last one (M1 contract, section 3), unless the step names
    // another (`activePage`, V55-C6 and V143-P3).
    const page =
      cause === 'load'
        ? document.pages[0]!.id
        : (activePage ?? followPage(previous, document, this.activePage));
    const pageChanged = page !== this.activePage;
    let selectionChanged: boolean;
    // A load clears the scope; so does deleting or undoing away the scoped node (section 5), and
    // flattening it (V129-E3).
    const scope = this.scope;
    const scopeChanged =
      scope !== null &&
      (cause === 'load' ||
        pageChanged ||
        pageOf(documentTree(document), scope) !== page ||
        !isContainer(document.nodes[scope]));
    if (scopeChanged) {
      // A scope at or inside a removed set falls back to the set's parent scope (V-37 contract,
      // section 2.1); any other lost scope ends it.
      this.scope =
        cause === 'load' || pageChanged ? null : scopeAfterSetRemoval(previous, document, scope);
    }
    if (pageChanged) {
      selectionChanged = this.selection.length > 0;
      // A load has already reset the tool (interrupt), so it is reset once.
      this.switchPage(page, cause !== 'load');
    } else {
      // Deleting or undoing away a selected node removes it from the selection, and a node
      // whose ancestor is selected too gives way to it.
      const kept = this.selection.filter(
        (id) => Object.hasOwn(document.nodes, id) && pageOf(documentTree(document), id) === page,
      );
      const normalized = normalizeSelection(document, page, kept) ?? [];
      selectionChanged = normalized.length !== this.selection.length;
      if (selectionChanged) this.selection = Object.freeze(normalized);
    }
    if (cause === 'load') this.lastCopy = null;
    if (selectionChanged || pageChanged) this.syncLastCopy();
    // The renderer follows before any listener runs; its diagnostics follow the change event.
    const diagnostics: EditorEvent[] = [];
    this.withProjector((projector) => {
      if (cause === 'load' || pageChanged) projector.replace(document, page, scene);
      else projector.change(document, page, scene);
    }, diagnostics);
    this.refresh({ type: 'document', cause, revision: this.revision, touched: ids });
    if (selectionChanged) this.emit({ type: 'session', field: 'selection' });
    if (pageChanged) this.emit({ type: 'session', field: 'activePage' });
    if (scopeChanged) this.emit({ type: 'session', field: 'scope' });
    diagnostics.forEach((event) => this.emit(event));
    this.syncPathEdit(cause === 'load' ? null : previous);
    this.syncImageCrop(cause === 'load' || scopeChanged);
    this.syncGradientEdit(cause === 'load' || scopeChanged);
    this.syncTextEdit(cause === 'load' ? null : previous);
    this.syncWholeText();
  }

  /**
   * V129-R4: keeps the results of the booleans of the new state and of the one before it; once
   * for each state. `touched` holds every node that changed, null after a load.
   */
  private keepBooleans(touched: readonly string[] | null): void {
    const isBoolean = (id: string) => nodeIn(this.document, id)?.type === 'boolean';
    if (!this.holdsBoolean) {
      this.holdsBoolean = (touched ?? Object.keys(this.document.nodes)).some(isBoolean);
    }
    if (!this.holdsBoolean && this.booleans.size === 0) return;
    const state = [...stateBooleans(this.document, this.expansions)];
    this.holdsBoolean = state.length > 0;
    this.booleans.keep(state);
  }

  /** V129-R5. */
  booleanState(id: string): BooleanState | undefined {
    const node = typeof id === 'string' ? nodeIn(this.document, id) : undefined;
    if (node?.type !== 'boolean') return undefined;
    if (pageOf(documentTree(this.document), id) !== this.activePage) return undefined;
    const outcome = this.booleans.result(node, (key) => nodeIn(this.document, key));
    return outcome.state === 'unavailable' ? outcome.code : outcome.state;
  }

  /**
   * V115-T5: the canvas draws the truncated text in text edit mode whole. When that text
   * changes, the projector's entries of the old and the new one are projected again.
   */
  private syncWholeText(): void {
    const id = this.textEdit?.id ?? null;
    const node =
      id !== null && Object.hasOwn(this.document.nodes, id) ? this.document.nodes[id] : undefined;
    const next = node?.type === 'text' && node.truncate === true ? node.id : null;
    const previous = this.wholeText;
    if (next === previous) return;
    this.wholeText = next;
    const events: EditorEvent[] = [];
    this.withProjector(
      (projector) =>
        projector.relayout(this.document, (text) => text.id === previous || text.id === next),
      events,
    );
    events.forEach((event) => this.emit(event));
  }

  /**
   * Activates `page`: the selection and the scope are cleared and the active tool reset (it
   * stays selected). The caller raises the events and updates the renderer.
   */
  private switchPage(page: string, reset = true): void {
    this.activePage = page;
    this.selection = Object.freeze([]);
    this.lastCopy = null;
    this.scope = null;
    if (reset) this.tools.get(this.tool)?.reset();
  }

  /**
   * Runs `action` on the attached projector, collecting its diagnostics into `into`. A nested
   * call restores the outer collector. Layout generation changes during the outermost action run
   * `relayout` once at its end, also when the action throws, with one `textLayout` event per
   * change and the relayout's diagnostics: into `into`, or emitted at once after a throw.
   */
  private withProjector(action: (projector: SceneProjector) => void, into: EditorEvent[]): void {
    const projector = this.projector;
    if (projector === null) return;
    const outer = this.reportTo;
    this.reportTo = into;
    let threw = true;
    try {
      action(projector);
      threw = false;
    } finally {
      this.reportTo = outer;
      if (!projector.active && this.projector === projector) {
        this.projector = null;
        this.renderer = null;
      }
      if (outer === null && this.relayoutPending > 0) {
        const after: EditorEvent[] = [];
        for (; this.relayoutPending > 0; this.relayoutPending -= 1) {
          after.push({ type: 'session', field: 'textLayout' });
        }
        const stale = this.textLayouts?.takeDropped() ?? null;
        this.withProjector((attached) => attached.relayout(this.document, stale), after);
        if (threw) after.forEach((event) => this.emit(event));
        else into.push(...after);
      }
    }
  }

  private setSelectionState(ids: readonly string[]): void {
    const same =
      ids.length === this.selection.length && ids.every((id, i) => id === this.selection[i]);
    if (same) return;
    this.opacityFirst = null;
    this.selection = Object.freeze([...ids]);
    this.syncLastCopy();
    this.refresh({ type: 'session', field: 'selection' });
    // A selection other than `[id]` ends path and text edit mode, crop mode and gradient
    // edit mode.
    this.syncPathEdit();
    this.syncImageCrop();
    this.syncGradientEdit();
    this.syncTextEdit();
  }

  /** A scope equal to the current one raises no event (section 2); another one ends edit mode. */
  private setScopeState(scope: string | null): void {
    if (scope === this.scope) return;
    this.scope = scope;
    this.refresh({ type: 'session', field: 'scope' });
    this.endImageCrop();
    this.endGradientEdit();
    if (this.pathEdit !== null) {
      this.scopeExit = this.pathEdit.id;
      if (!this.holding) this.syncPathEdit();
    }
    if (this.textEdit !== null) {
      this.textScopeExit = true;
      if (!this.holding) this.syncTextEdit();
    }
  }

  /** A path edit state equal to the current one raises no event (M3 contract, section 4). */
  private setPathEditState(next: PathEditState | null): void {
    const current = this.pathEdit;
    const same =
      next === null || current === null
        ? next === current
        : next.id === current.id &&
          next.anchors.length === current.anchors.length &&
          next.anchors.every(
            (ref, i) =>
              ref.subpath === current.anchors[i]!.subpath &&
              ref.anchor === current.anchors[i]!.anchor,
          );
    if (next === null) this.scopeExit = null;
    if (same) return;
    this.pathEdit =
      next === null
        ? null
        : deepFreeze({ id: next.id, anchors: next.anchors.map((r) => ({ ...r })) });
    this.refresh({ type: 'session', field: 'pathEdit' });
    if (next === null) this.endConversion();
  }

  /** V145-P3: whether path edit mode shows a shape's outline that nothing has changed since. */
  private untouchedConversion(): boolean {
    const entry = this.conversion?.entry;
    return (
      entry !== undefined &&
      this.gestureState === null &&
      this.document === entry.after &&
      this.undoStack.at(-1) === entry
    );
  }

  /** V145-P3: path edit mode has ended; an untouched conversion is taken back with its step. */
  private endConversion(): void {
    const conversion = this.conversion;
    if (conversion === null) return;
    const untouched = this.untouchedConversion();
    this.conversion = null;
    if (!untouched) return;
    const { entry, redo } = conversion;
    this.undoStack.pop();
    this.redoStack = redo;
    this.changeDocument(entry.before, 'undo', entry.touched);
  }

  /**
   * Ends path edit mode when its rules no longer hold (M3 contract, section 4): the tool is not
   * `select`, the selection is not `[id]`, the scope changed, or the node is no longer a `path`
   * of the active page.
   * After a document change from `previous` (null for a load, which always ends it), the anchor
   * selection is kept when the path's structure is unchanged, else cleared.
   */
  private syncPathEdit(previous?: DocumentV8 | null): void {
    const edit = this.pathEdit;
    if (edit === null) return;
    const node = editablePath(this.document, this.activePage, edit.id);
    const kept =
      previous !== null &&
      this.scopeExit !== edit.id &&
      node !== undefined &&
      this.tool === 'select' &&
      this.selection.length === 1 &&
      this.selection[0] === edit.id &&
      !becameLocked(previous, this.document, edit.id);
    if (!kept) {
      this.setPathEditState(null);
      return;
    }
    if (previous === undefined || edit.anchors.length === 0) return;
    const before = nodeIn(previous, edit.id);
    if (before?.type !== 'path' || !sameStructure(before.path, node.path)) {
      this.setPathEditState({ id: edit.id, anchors: [] });
    }
  }

  /** Crop mode's target in the current document, or null outside the mode. */
  private cropTarget(): CropTarget | null {
    return this.imageCrop === null
      ? null
      : cropTarget(this.document, this.activePage, this.imageCrop.id);
  }

  /** V83-T6: whether a double-click or Enter on `node` starts crop mode. */
  private canDoubleClickCrop(node: NodeV8): boolean {
    return (
      (node.type === 'rectangle' || node.type === 'ellipse' || node.type === 'custom') &&
      cropTarget(this.document, this.activePage, node.id) !== null
    );
  }

  /** V83-T5: moves the image by a page delta, one step, or none when it cannot move. */
  private nudgeCrop({ dx, dy }: Readonly<{ dx: number; dy: number }>): CommandResult {
    const target = this.cropTarget();
    const patch = target === null ? null : movedCrop(target, { x: 0, y: 0 }, { x: dx, y: dy });
    if (target === null || patch === null) return { ok: true, ids: [] };
    return this.run(cropCommand(target, patch));
  }

  /**
   * Ends crop mode (V83-E3). A drag of the mode is cancelled; the selection and the scope stay as
   * they are now, since a change of them may be what ended the mode.
   */
  private endImageCrop(): void {
    if (this.imageCrop === null) return;
    this.imageCrop = null;
    if (this.gestureState?.mode === 'crop') {
      this.gestureState.selection = this.selection;
      this.interrupt();
    }
    this.refresh({ type: 'session', field: 'imageCrop' });
  }

  /** Ends crop mode when its rules no longer hold (V83-E3), or always with `end` (a load). */
  private syncImageCrop(end = false): void {
    if (this.imageCrop === null) return;
    const { id } = this.imageCrop;
    const kept =
      !end &&
      this.tool === 'select' &&
      this.selection.length === 1 &&
      this.selection[0] === id &&
      this.cropTarget() !== null;
    if (!kept) this.endImageCrop();
  }

  /** Gradient edit mode's target in the current document, or null outside the mode. */
  private gradientTarget(): GradientTarget | null {
    return this.gradientEdit === null
      ? null
      : gradientTarget(this.document, this.activePage, this.gradientEdit);
  }

  /** Ends gradient edit mode and cancels a drag of it (V91-E1), as `endImageCrop` does. */
  private endGradientEdit(): void {
    if (this.gradientEdit === null) return;
    this.gradientEdit = null;
    this.gradientNode = null;
    if (this.gestureState?.mode === 'gradient') {
      this.gestureState.selection = this.selection;
      this.interrupt();
    }
    this.refresh({ type: 'session', field: 'gradientEdit' });
  }

  /** Ends gradient edit mode when its rules no longer hold (V91-E1), or always with `end`. */
  private syncGradientEdit(end = false): void {
    if (this.gradientEdit === null) return;
    const { id, paint } = this.gradientEdit;
    const before = this.gradientNode;
    const node = nodeIn(this.document, id);
    this.gradientNode = node ?? null;
    const kept =
      !end &&
      this.tool === 'select' &&
      this.selection.length === 1 &&
      this.selection[0] === id &&
      before !== null &&
      node !== undefined &&
      keepsSlot(before, node, paint) &&
      this.gradientTarget() !== null;
    if (!kept) this.endGradientEdit();
  }

  /** What the select tool reads of gradient edit mode (V-91 contract, section 4). */
  private readonly gradientSupport: GradientSupport = {
    target: () => this.gradientTarget(),
    begin: () => {
      if (!this.startGesture()) return false;
      this.gestureState!.mode = 'gradient';
      return true;
    },
  };

  /** What the select tool reads of crop mode (V-83 contract, section 5). */
  private readonly cropSupport: ImageCropSupport = {
    target: () => this.cropTarget(),
    accepts: (node) => this.canDoubleClickCrop(node),
    begin: () => {
      if (!this.startGesture()) return false;
      this.gestureState!.mode = 'crop';
      return true;
    },
  };

  /**
   * What the select tool reads of text edit mode (M6b section 4.4), and what the text tool
   * reads and starts (section 3.2).
   */
  private readonly textSupport: TextToolSupport = {
    current: () => this.textTarget(),
    of: (id) => {
      const node = editableText(this.document, this.activePage, id);
      return node === undefined ? null : this.nodeTextTarget(node);
    },
    startPending: (origin, box) => this.startPending(origin, box),
  };

  /**
   * The text tool's pending node (M6b contract, section 3.2): edit mode on a node not yet
   * created, at `origin` (page space, rotation 0), `autoWidth` with a zero-width frame when
   * `box` is null, else `fixed` of its size when that is at least its empty layout's height, else
   * `autoHeight` of its width (V82-R1), an automatic height its empty layout's (section 4.3), in
   * the scope if set, else on the active page, on top, in the session `textStyle` (M6b-Q7 (a)). As `enterTextEdit`, it ends an active gesture and sets the tool to `select`
   * (M6b-Q5 (a)); the selection becomes empty. Events: `tool`, `selection` (when either
   * changes), then `textEdit`. Nothing is created and no step recorded (M6-Q19 (a)).
   */
  private startPending(
    origin: PagePoint,
    box: Readonly<{ width: number; height: number }> | null,
  ): boolean {
    const cache = this.textLayouts;
    if (cache === null) return false;
    // An active text gesture commits by section 7.3 (through `cancelGesture`), any other is
    // cancelled.
    this.interrupt();
    if (this.tool !== 'select') this.run({ type: 'setTool', tool: 'select' });
    const tree = documentTree(this.document);
    const parent = outsideBooleans(tree, this.scope ?? this.activePage);
    const index = childrenOf(tree, parent).length;
    const auto = box === null ? 'autoWidth' : 'autoHeight';
    const style = this.textStyle;
    const frame = { x: origin.x + 0, y: origin.y + 0, width: (box?.width ?? 0) + 0, height: 0 };
    const empty = cache.layout(pendingNode({ parent, index, frame, sizing: auto, style }));
    const fixed = box !== null && box.height >= empty.height;
    const pending: TextEditPending = {
      parent,
      index,
      frame: { ...frame, height: fixed ? box.height : empty.height },
      sizing: fixed ? 'fixed' : auto,
      style,
    };
    // Set first, so the selection change to `[]` keeps it; the event follows the selection's.
    this.textEdit = deepFreeze({
      id: null,
      pending,
      anchor: 0,
      focus: 0,
      affinity: 'downstream',
      composition: null,
    });
    this.goalX = null;
    this.textMerge = null;
    this.textScopeExit = false;
    this.setSelectionState([]);
    this.refresh({ type: 'session', field: 'textEdit' });
    return true;
  }

  /**
   * The first text on a pending node (section 7.1): `createText` with `text` as its one run in
   * the pending style, at its frame, sizing, parent and index (clamped to the parent's current
   * children, which a host command may have changed), as one document command and one step, so
   * an undo removes the node. Edit mode then moves to the new node with the selection `[id]`
   * and the caret after the text, moved up to a stop (section 4.1). A failure (the length
   * bound) changes nothing and keeps the pending node.
   *
   * The step is an insertion whose caret entry (section 8.1) holds the new ID, from the pending
   * caret 0 to the caret after the text, and following insertions merge into it (section 8.2,
   * "the pending node's creating step merges"); an LF (Enter, or a text holding one) is its own
   * step, and so is a paste (`kind` `own`, section 9.2). A first composition on a pending node
   * creates it through the text gesture instead (section 7.1, appendix A case 9,
   * `compositionStep`).
   */
  private createPendingText(
    pending: TextEditPending,
    text: string,
    kind: TextStepKind = text.includes('\n') ? 'own' : 'insert',
  ): CommandResult {
    const { parent, frame, sizing, style } = pending;
    const siblings = childrenOf(documentTree(this.document), parent).length;
    const depth = this.undoStack.length;
    const result = this.run({
      type: 'createText',
      frame,
      runs: [{ text, ...style }],
      ...pendingParagraphs(pending, text),
      sizing,
      parent,
      index: Math.min(pending.index, siblings),
    });
    if (!result.ok) return result;
    const id = result.ids[0]!;
    const edit = this.textEdit;
    const node = editableText(this.document, this.activePage, id);
    // A listener may already have ended edit mode or removed the node.
    if (edit === null || edit.pending === null || node === undefined) return result;
    const target = this.nodeTextTarget(node)!;
    const caret = caretAfterInsertion(target.model, text.length);
    // Set first, so the selection change to `[id]` keeps it; the event follows the selection's.
    this.textEdit = deepFreeze({ id, pending: null, ...caret, composition: null });
    this.goalX = null;
    this.setSelectionState([id]);
    this.refresh({ type: 'session', field: 'textEdit' });
    const before = { anchor: edit.anchor, focus: edit.focus, affinity: edit.affinity };
    this.recordTextStep(depth, id, kind, before, false);
    return result;
  }

  /** The caret model of `layout`, from the one-entry cache when it is the same layout object. */
  private caretModel(
    layout: ReturnType<TextLayoutCache['layout']>,
    request: () => ReturnType<typeof layoutRequest>,
  ): CaretModel {
    const cached = this.caretCache;
    if (cached !== null && cached.layout === layout) return cached.model;
    const model = createCaretModel(request(), layout);
    this.caretCache = { layout, model };
    return model;
  }

  /** The edited node or pending node over the current cached layout, or null. */
  private textTarget(): TextEditTarget | null {
    const edit = this.textEdit;
    const cache = this.textLayouts;
    if (edit === null || cache === null) return null;
    if (edit.pending !== null) {
      const node = pendingNode(edit.pending);
      return pendingTarget(
        edit.pending,
        this.caretModel(cache.layout(node), () => layoutRequest(node)),
      );
    }
    const node = editableText(this.document, this.activePage, edit.id!);
    return node === undefined ? null : this.nodeTextTarget(node);
  }

  /** Text node `node` of the live document over its cached layout, or null without a port. */
  private nodeTextTarget(node: TextNodeV8): TextEditTarget | null {
    const cache = this.textLayouts;
    if (cache === null) return null;
    // V115-T5, T6: the edited truncated text works on its whole layout, and its pressable box
    // reaches down to it; any other text, also for the press that enters the mode, on the cut one.
    const edited = node.truncate === true && this.textEdit?.id === node.id;
    const layout = edited ? cache.whole(node) : cache.layout(node);
    const model = this.caretModel(layout, () => layoutRequest(node));
    return nodeTarget(this.document, node, model, edited ? layout.height : 0);
  }

  /**
   * `enterTextEdit` (M6b contract, section 3.1). Checks in the 3.1 order on the pre-gesture
   * document: the shape, `editor.unknown-node` (also off the active page),
   * `editor.not-a-text-node`, the offsets (integers on stops, section 4.1), then
   * `editor.no-text-layout`.
   */
  private enterTextEdit(command: Extract<Command, { type: 'enterTextEdit' }>): CommandResult {
    const { id, anchor, focus } = command as Record<string, unknown>;
    if (typeof id !== 'string') return failure('editor.invalid-command', '/id');
    const base = this.gestureState?.base ?? this.document;
    const node = Object.hasOwn(base.nodes, id) ? base.nodes[id] : undefined;
    if (node === undefined || pageOf(documentTree(base), id) !== this.basePage()) {
      return failure('editor.unknown-node');
    }
    if (node.type !== 'text') return failure('editor.not-a-text-node', '/id');
    const stops = textStops(node.runs);
    for (const [key, value] of [
      ['anchor', anchor],
      ['focus', focus],
    ] as const) {
      if (value !== undefined && !(typeof value === 'number' && stops.has(value))) {
        return failure('editor.invalid-text-range', `/${key}`);
      }
    }
    if (this.textLayouts === null) return failure('editor.no-text-layout');
    // All text by default (M6b-Q4 (a)); one offset alone gives a collapsed caret there.
    const length = node.runs.reduce((total, run) => total + run.text.length, 0);
    const a = (anchor ?? focus ?? 0) as number;
    const f = (focus ?? anchor ?? length) as number;
    const caret = { anchor: a + 0, focus: f + 0, affinity: 'downstream' as const };
    if (this.textEdit?.id === id) {
      // Entering the edited node again only sets the caret, and cancels a deferred exit; like
      // `setTextSelection` it ends the merge, also for the same caret.
      this.textScopeExit = false;
      this.textMerge = null;
      this.setTextEditState({ ...this.textEdit, ...caret });
      return { ok: true, ids: [] };
    }
    // `run` has already committed an active text gesture (section 7.3); any other is cancelled.
    this.interrupt();
    if (this.tool !== 'select') this.run({ type: 'setTool', tool: 'select' });
    this.endGradientEdit();
    // Set first, so the selection change to `[id]` keeps it; the event follows the selection's.
    this.textEdit = deepFreeze({ id, pending: null, ...caret, composition: null });
    this.goalX = null;
    this.textMerge = null;
    this.textScopeExit = false;
    this.setSelectionState([id]);
    this.refresh({ type: 'session', field: 'textEdit' });
    return { ok: true, ids: [] };
  }

  /**
   * `toggleTextStyle` (V-49 contract, V49-E2). `run` has already committed an active composition
   * (M6b section 7.3).
   */
  private toggleTextStyle(key: unknown): CommandResult {
    if (!(TEXT_STYLE_KEYS as readonly unknown[]).includes(key)) {
      return failure('editor.invalid-command', '/key');
    }
    const styleKey = key as TextStyleKey;
    const edit = this.textEdit;
    if (edit === null) return this.toggleSelectedTexts(styleKey);
    if (edit.pending !== null) {
      const { pending } = edit;
      const patch = textStyleKeyPatch(styleKey, !textStyleKeyOn(pending.style, styleKey));
      const style = textStyleOf({ ...pending.style, ...patch });
      this.setTextEditState({ ...edit, pending: { ...pending, style } });
      return { ok: true, ids: [] };
    }
    const node = editableText(this.document, this.activePage, edit.id!);
    if (node === undefined) return { ok: true, ids: [] };
    const start = Math.min(edit.anchor, edit.focus);
    const end = Math.max(edit.anchor, edit.focus);
    if (start < end) {
      const style = textStyleKeyPatch(styleKey, !styleKeyOnOver(node.runs, start, end, styleKey));
      return this.run({ type: 'setTextStyle', id: node.id, start, end, style });
    }
    // The typing style holds only what differs from the style the next character would take.
    const base = styleBefore(node.runs, start);
    const on = !textStyleKeyOn({ ...base, ...edit.typing }, styleKey);
    const { [styleKey === 'bold' ? 'weight' : styleKey]: _old, ...rest } = edit.typing ?? {};
    void _old;
    const typing: TextTraits =
      on === textStyleKeyOn(base, styleKey)
        ? rest
        : { ...rest, ...textStyleKeyPatch(styleKey, on) };
    this.setTextEditState(
      Object.keys(typing).length === 0 ? freezeTextEdit(edit, true) : { ...edit, typing },
    );
    return { ok: true, ids: [] };
  }

  /**
   * `toggleTextList` (V-70 contract, V70-E5). `run` has already committed an active composition
   * (M6b section 7.3).
   */
  private toggleTextList(list: unknown): CommandResult {
    if (list !== 'bullet' && list !== 'number') return failure('editor.invalid-command', '/list');
    const edit = this.textEdit;
    if (edit !== null && edit.pending !== null) {
      this.setPendingList(edit, edit.pending.list === list ? null : list);
      return { ok: true, ids: [] };
    }
    const ranges = this.listRanges();
    const listed = ranges.every(({ node, start, end }) => {
      const { first, last } = touchedParagraphs(nodeText(node.runs), start, end);
      const touched = node.paragraphs?.slice(first, last + 1);
      return touched !== undefined && touched.every((paragraph) => paragraph.list === list);
    });
    const commands = ranges.map(({ node, start, end }): DocumentCommand => ({
      type: 'setTextList',
      id: node.id,
      start,
      end,
      list: listed ? null : list,
    }));
    return this.runTogether(commands);
  }

  /**
   * V70-E5 rules 1 and 3: the ranges a list command works on: the selection or caret of the edited
   * text, else the whole text of every selected text node that is not locked.
   */
  private listRanges(): Readonly<{ node: TextNodeV8; start: number; end: number }>[] {
    const edit = this.textEdit;
    const nodes = edit === null ? this.freeTexts() : [this.document.nodes[edit.id!] as TextNodeV8];
    return nodes.map((node) => ({
      node,
      start: edit === null ? 0 : Math.min(edit.anchor, edit.focus),
      end: edit === null ? textLength(node.runs) : Math.max(edit.anchor, edit.focus),
    }));
  }

  /**
   * `shiftTextListLevel` (V-112 contract, V112-E4). `run` has already committed an active
   * composition. A node no paragraph of which would move gets no command, so a key that changes
   * nothing records nothing.
   */
  private shiftTextListLevel(by: unknown): CommandResult {
    if (by !== 1 && by !== -1) return failure('editor.invalid-command', '/by');
    if (this.textEdit !== null && this.textEdit.pending !== null) return { ok: true, ids: [] };
    const commands = this.listRanges().flatMap(({ node, start, end }): DocumentCommand[] => {
      const { first, last } = touchedParagraphs(nodeText(node.runs), start, end);
      const moves = node.paragraphs
        ?.slice(first, last + 1)
        .some(
          ({ list, level = 1 }) =>
            list !== undefined && level + by >= 1 && level + by <= LIST_LEVELS,
        );
      return moves === true ? [{ type: 'indentTextList', id: node.id, start, end, by }] : [];
    });
    return this.runTogether(commands);
  }

  /** V70-E5, V112-E3: sets a pending node's list, or turns it off for null; no step. */
  private setPendingList(edit: TextEditState, list: TextListKind | null): void {
    const { list: _list, ...pending } = edit.pending!;
    void _list;
    this.setTextEditState({ ...edit, pending: list === null ? pending : { ...pending, list } });
  }

  /** `copyStyle { id? }` (V-54 contract, V54-E1): reads the live document, as `copy` does. */
  private copyStyle(id: unknown): CommandResult {
    if (id !== undefined && typeof id !== 'string') return failure('editor.invalid-command', '/id');
    if (id === undefined && this.selection.length !== 1) return { ok: true, ids: [] };
    const node = this.document.nodes[id ?? this.selection[0]!];
    if (node === undefined || pageOf(documentTree(this.document), node.id) !== this.activePage) {
      return failure('editor.unknown-node');
    }
    const first = this.copiedStyle === null;
    this.copiedStyle = copiedStyle(this.document, node);
    if (first) this.refresh({ type: 'session', field: 'hasCopiedStyle' });
    return { ok: true, ids: [node.id] };
  }

  /** The selected text nodes that are not locked. */
  private freeTexts(): TextNodeV8[] {
    return this.selection.flatMap((id) => {
      const node = editableText(this.document, this.activePage, id);
      return node === undefined || isLocked(this.document, id) ? [] : [node];
    });
  }

  /** V49-E2 outside edit mode: every selected, unlocked text node's whole text, as one step. */
  private toggleSelectedTexts(key: TextStyleKey): CommandResult {
    const nodes = this.freeTexts();
    const on = !nodes.every((node) => node.runs.every((run) => textStyleKeyOn(run, key)));
    const commands = nodes.map((node): DocumentCommand => ({
      type: 'setTextStyle',
      id: node.id,
      start: 0,
      end: textLength(node.runs),
      style: textStyleKeyPatch(key, on),
    }));
    return this.runTogether(commands);
  }

  /**
   * `stepTextSize` (V145-K3): one unit onto the size of each run of the edited text's range, of
   * all of it with only a caret, else of every selected, unlocked text; never below 1 or above the
   * largest size a text may have. A run that is past a limit already stays.
   */
  private stepTextSize(by: 1 | -1): CommandResult {
    const edit = this.textEdit;
    const step = (size: number) =>
      by === 1
        ? Math.max(size, Math.min(size + 1, MAX_TEXT_SIZE))
        : Math.min(size, Math.max(size - 1, 1));
    if (edit !== null && edit.pending !== null) {
      const { pending } = edit;
      const style = { ...pending.style, size: step(pending.style.size) };
      this.setTextEditState({ ...edit, pending: { ...pending, style } });
      return { ok: true, ids: [] };
    }
    const commands = this.listRanges().flatMap((range): DocumentCommand[] => {
      const { node } = range;
      const whole = range.start === range.end;
      const from = whole ? 0 : range.start;
      const to = whole ? textLength(node.runs) : range.end;
      let at = 0;
      return node.runs.flatMap((run): DocumentCommand[] => {
        const start = Math.max(from, at);
        at += run.text.length;
        const end = Math.min(to, at);
        const size = step(run.size);
        // An empty text has one empty run, styled over `0, 0`.
        if (size === run.size || (start >= end && to > 0)) return [];
        return [{ type: 'setTextStyle', id: node.id, start, end, style: { size } }];
      });
    });
    return this.runTogether(commands);
  }

  /** Runs `commands` as one step; nothing for none. */
  private runTogether(commands: readonly DocumentCommand[]): CommandResult {
    if (commands.length === 0) return { ok: true, ids: [] };
    if (commands.length === 1) return this.run(commands[0]!);
    this.interrupt();
    this.startGesture();
    const result = this.replaceGesture(commands);
    if (result.ok) this.commitGesture();
    else this.cancelGesture();
    return result;
  }

  /**
   * `setTextSelection` (section 3.1): the affinity's shape, `editor.no-text-edit`, then the
   * offsets on stops.
   */
  private setTextSelection(command: Extract<Command, { type: 'setTextSelection' }>): CommandResult {
    const { anchor, focus, affinity } = command as Record<string, unknown>;
    // A malformed field first, as `enterTextEdit` checks its shape first.
    if (affinity !== undefined && affinity !== 'downstream' && affinity !== 'upstream') {
      return failure('editor.invalid-command', '/affinity');
    }
    const edit = this.textEdit;
    if (edit === null) return failure('editor.no-text-edit');
    // The caret is the composition's while composing (section 7.1).
    if (this.gestureState?.text != null) return failure('editor.gesture-active');
    const target = this.textTarget()!;
    for (const [key, value] of [
      ['anchor', anchor],
      ['focus', focus],
    ] as const) {
      if (!(typeof value === 'number' && target.model.isStop(value))) {
        return failure('editor.invalid-text-range', `/${key}`);
      }
    }
    // The goal x clears (in `setTextEditState`), and the merge ends, also for the same caret
    // (section 3.1); the select tool's press, drag and double-click inside come here (4.4).
    this.textMerge = null;
    this.setTextEditState({
      ...edit,
      anchor: (anchor as number) + 0,
      focus: (focus as number) + 0,
      affinity: affinity ?? 'downstream',
    });
    return { ok: true, ids: [] };
  }

  /**
   * A keydown or keyup in text edit mode (M6b contract, section 5.1), before navigation, the
   * tool and the keymap. A keydown follows the first matching rule of 1 to 6; a keyup goes to
   * the tool only and is never consumed, except a Space keyup that releases a pan navigation
   * began before edit mode; a keydown repeat of that held Space is consumed before the rules.
   */
  private textKey(event: Extract<InputEvent, { kind: 'keydown' | 'keyup' }>): CommandResult {
    const done = (consumed: boolean): CommandResult => ({ ok: true, ids: [], consumed });
    if (event.kind === 'keyup') {
      if (this.spaceHeld && isSpaceKey(event)) {
        this.spaceHeld = false;
        return done(true);
      }
      this.tools.get(this.tool)?.input(event, {
        execute: (next) => this.execute(next),
        query: (query) => this.query(query),
        gesture: this.gesture,
        ...this.toolState,
      });
      return done(false);
    }
    // A repeat of a Space held from before edit mode stays with navigation (section 5.1, as its
    // keyup does), so it neither types nor reaches the browser.
    if (this.spaceHeld && isSpaceKey(event)) return done(true);
    const route = textKeyRoute(
      event,
      this.platform,
      (chord) => this.bindings.get(chord)?.action ?? undefined,
    );
    // A key that acts (rules 3 and 4) during a composition commits it first (section 7.3):
    // Escape, undo and redo through `run`, a movement or an edit action here.
    if (route.type === 'caret' || route.type === 'edit') this.endTextGesture();
    switch (route.type) {
      case 'passThrough':
        return { ok: true, ids: [], consumed: false, passThrough: true };
      case 'ignore':
        return done(false);
      case 'consume':
        return done(true);
      case 'style': {
        // V49-E3; a key repeat would flip the style back and forth. A level goes on (V112-E4).
        const binding = this.bindings.get(route.chord);
        if (binding === undefined) return done(true);
        if (event.repeat === true && ONCE_PER_PRESS.has(binding.action ?? '')) return done(true);
        return { ...this.runAction(binding), consumed: true };
      }
      case 'level':
        // V112-E5: consumed whether or not a paragraph changed.
        this.run({ type: 'shiftTextListLevel', by: route.by });
        return done(true);
      case 'exit':
        // Escape: edit mode ends, the node stays selected (section 3.3).
        this.run({ type: 'exitTextEdit' });
        return done(true);
      case 'undo':
      case 'redo':
        // The caret restore of section 8.3 is in `run`.
        return { ...this.run({ type: route.type }), consumed: true };
      case 'caret':
        this.textCaretAction(route.action);
        return done(true);
      case 'edit':
        return { ...this.textEditAction(route.action), consumed: true };
    }
  }

  /**
   * A movement or Mod+A (section 4.2, rule 4) on the caret. Up and Down pass and keep the goal
   * x (M6b-S3); every other action clears it. A movement that changes nothing is a no-op.
   */
  private textCaretAction(action: Extract<TextEditKeyAction, { type: 'move' | 'selectAll' }>) {
    const edit = this.textEdit!;
    const target = this.textTarget();
    if (target === null) return;
    if (action.type === 'selectAll') {
      this.setTextEditState({ ...edit, ...selectAll(target.model) });
      return;
    }
    const vertical = action.movement === 'up' || action.movement === 'down';
    const { caret, goalX } = moveCaret(
      target.model,
      edit,
      action.movement,
      action.extend,
      vertical ? this.goalX : null,
    );
    this.setTextEditState({ ...edit, ...caret }, goalX);
  }

  /**
   * An edit action (section 4.2, rule 3): Enter replaces the selection with LF; a deletion
   * removes the selection or the range to its target, and at 0 (Backspace) or the length
   * (Delete) is a no-op. A failure (the length bound) changes nothing.
   */
  private textEditAction(
    action: Extract<TextEditKeyAction, { type: 'delete' | 'lineBreak' }>,
  ): CommandResult {
    const edit = this.textEdit!;
    const target = this.textTarget();
    if (target === null) return { ok: true, ids: [] };
    // On a pending node an LF creates the node (section 7.1); a deletion has nothing to remove.
    // While its list is on, Enter and Backspace turn it off (V70-E5).
    if (edit.pending !== null) {
      if (
        edit.pending.list !== undefined &&
        (action.type === 'lineBreak' || action.movement === 'left')
      ) {
        this.setPendingList(edit, null);
        return { ok: true, ids: [] };
      }
      return action.type === 'lineBreak'
        ? this.createPendingText(edit.pending, '\n')
        : { ok: true, ids: [] };
    }
    if (edit.id === null) return { ok: true, ids: [] };
    if (this.endsListItem(edit, action))
      return this.leaveListItem(edit.id, edit.focus, action.type);
    if (action.type === 'lineBreak') {
      const start = Math.min(edit.anchor, edit.focus);
      return this.editText(edit.id, start, Math.max(edit.anchor, edit.focus), '\n', 'own');
    }
    const range = deletionRange(target.model, edit, action.movement);
    if (range === null) return { ok: true, ids: [] };
    // Cluster Backspace and Delete runs merge; word and line deletions and a deletion of a
    // non-empty selection are each their own step (M6b-Q13 (a)).
    const kind: TextStepKind =
      edit.anchor !== edit.focus
        ? 'own'
        : action.movement === 'left'
          ? 'backward'
          : action.movement === 'right'
            ? 'forward'
            : 'own';
    return this.editText(edit.id, range.start, range.end, '', kind);
  }

  /**
   * V70-E7: whether the action, at a collapsed caret, is Enter in an empty list paragraph or a
   * character-wise Backspace at the first offset of a list paragraph.
   */
  private endsListItem(
    { id, anchor, focus }: TextEditState,
    action: Extract<TextEditKeyAction, { type: 'delete' | 'lineBreak' }>,
  ): boolean {
    const node = this.document.nodes[id!] as TextNodeV8;
    if (anchor !== focus || node.paragraphs === undefined) return false;
    const text = nodeText(node.runs);
    if (node.paragraphs[paragraphAt(text, focus)]?.list === undefined) return false;
    if (focus > 0 && text[focus - 1] !== '\n') return false;
    if (action.type === 'delete') return action.movement === 'left';
    return focus === text.length || text[focus] === '\n';
  }

  /**
   * V70-E7, V112-E6: clears the list of the paragraph at `offset`, as a step of its own; Enter
   * above the first level moves the paragraph one level out instead.
   */
  private leaveListItem(id: string, offset: number, action: 'delete' | 'lineBreak'): CommandResult {
    const { anchor, focus, affinity } = this.textEdit!;
    const depth = this.undoStack.length;
    const node = this.document.nodes[id] as TextNodeV8;
    const nested = node.paragraphs![paragraphAt(nodeText(node.runs), offset)]!.level !== undefined;
    const range = { id, start: offset, end: offset };
    const result = this.run(
      action === 'lineBreak' && nested
        ? { type: 'indentTextList', ...range, by: -1 }
        : { type: 'setTextList', ...range, list: null },
    );
    if (result.ok) this.recordTextStep(depth, id, 'own', { anchor, focus, affinity }, false);
    return result;
  }

  /**
   * `textinput` (section 5.3): the normalized text (section 9.1) replaces the selection in the
   * style before its start (M6a `styleBefore`, through `setText`); empty after normalization it
   * is a consumed no-op. Without a port it fails with `editor.no-text-layout` (M6b section 2),
   * outside edit mode with `editor.no-text-edit`; a failure is not consumed.
   */
  private textInput(event: Extract<InputEvent, { kind: 'textinput' }>): CommandResult {
    if (this.textLayouts === null) return { ...failure('editor.no-text-layout'), consumed: false };
    if (this.textEdit === null) return { ...failure('editor.no-text-edit'), consumed: false };
    // A `textinput` during a composition (no browser sends one) commits it first (section 7.3).
    this.endTextGesture();
    const edit = this.textEdit;
    // Defensive: the forced end keeps edit mode (its commit holds the node), so this never fires.
    if (edit === null) return { ...failure('editor.no-text-edit'), consumed: false };
    const text = normalizeInputText(event.text);
    if (text.length === 0) return { ok: true, ids: [], consumed: true };
    if (edit.pending !== null) {
      // On a pending node the first text runs `createText` as one command (section 7.1).
      const created = this.createPendingText(edit.pending, text);
      return { ...created, consumed: created.ok };
    }
    if (edit.id === null) return { ok: true, ids: [], consumed: true };
    const start = Math.min(edit.anchor, edit.focus);
    // An LF is its own step; an insertion over a non-empty selection starts a new one.
    const kind: TextStepKind = text.includes('\n')
      ? 'own'
      : edit.anchor !== edit.focus
        ? 'replace'
        : 'insert';
    const result = this.editText(edit.id, start, Math.max(edit.anchor, edit.focus), text, kind);
    return { ...result, consumed: result.ok };
  }

  /**
   * A composition input (sections 5.3 and 7.1). Without a port each fails with
   * `editor.no-text-layout` (section 2), outside edit mode with `editor.no-text-edit`; a failure
   * is `consumed: false` and the host ends the composition by M6b-H5.
   *
   * - `compositionstart` begins the text gesture over the selection (the replaced range,
   *   possibly empty), which `composition` becomes; a selection drag ends at its caret first.
   *   During another document gesture it fails with `editor.gesture-active`; during an active
   *   composition (a missed `compositionend`) that one commits first by the forced end.
   * - `compositionupdate` replaces the composing text with its normalized `data`; one over the
   *   bound fails, and the last accepted state commits by the forced end (section 7.1).
   * - `compositionend` replaces with its own `data`, then commits (or cancels, section 7.1).
   *
   * An update or end with no active composition fails with `editor.gesture-active`.
   */
  private composition(
    event: Extract<
      InputEvent,
      { kind: 'compositionstart' | 'compositionupdate' | 'compositionend' }
    >,
  ): CommandResult {
    const refused = (code: EditorErrorCode): CommandResult => ({
      ...failure(code),
      consumed: false,
    });
    if (this.textLayouts === null) return refused('editor.no-text-layout');
    if (this.textEdit === null) return refused('editor.no-text-edit');
    if (event.kind === 'compositionstart') {
      // A start inside a composition means its end was missed: that one commits first.
      this.endTextGesture();
      if (this.gestureState !== null) return refused('editor.gesture-active');
      const edit = this.textEdit;
      if (edit === null) return refused('editor.no-text-edit');
      // A selection drag (section 4.4) ends at its current caret.
      this.tools.get(this.tool)?.reset();
      const start = Math.min(edit.anchor, edit.focus);
      const end = Math.max(edit.anchor, edit.focus);
      // The open merge is kept in the record: setting `composition` below ends `textMerge`.
      this.startGesture({ edit, start, end, merge: this.textMerge });
      this.setTextEditState({ ...edit, composition: { start, end } });
      return { ok: true, ids: [], consumed: true };
    }
    const gesture = this.gestureState;
    if (gesture?.text == null) return refused('editor.gesture-active');
    const data = normalizeInputText(event.data);
    // An empty end over an empty replaced range cancels at once (section 7.1).
    if (
      event.kind === 'compositionend' &&
      data.length === 0 &&
      gesture.text.start === gesture.text.end
    ) {
      this.cancelTextGesture(gesture, gesture.text);
      return { ok: true, ids: [], consumed: true };
    }
    const step = this.compositionStep(data);
    // An end commits whatever its replace did; a refused update or end commits the last
    // accepted state (section 7.1), and the host runs M6b-H5.
    if (event.kind === 'compositionend' || !step.ok) this.endTextGesture();
    return step.ok ? { ok: true, ids: [], consumed: true } : { ...step, consumed: false };
  }

  /**
   * One replace of the text gesture (section 7.1): from the pre-gesture document, `setText` of
   * `text` over the replaced range, or on a pending node `createText` with `text` as its one run
   * in the pending style (nothing for an empty text, so the pending node is back). The
   * composition becomes `[start, start + n)` and the caret its end moved up to a stop (section
   * 4.1); on a pending node `textEdit.id` and the selection follow the ID this replace drew.
   * Cause `gesture-update`, so M5 autosave writes nothing. A failing command (the length bound)
   * changes nothing.
   */
  private compositionStep(text: string): CommandResult {
    const gesture = this.gestureState!;
    const record = gesture.text!;
    const { base } = gesture;
    const pending = record.edit.pending;
    let command: DocumentCommand | null = null;
    if (pending === null) {
      const { start, end } = record;
      const { typing } = record.edit;
      command = {
        type: 'setText',
        id: record.edit.id!,
        start,
        end,
        text,
        // V49-E2: every replace starts from the pre-gesture document, so each takes the style.
        ...(typing === undefined ? {} : { style: typing }),
      };
    } else if (text.length > 0) {
      const { parent, frame, sizing, style } = pending;
      command = {
        type: 'createText',
        frame,
        runs: [{ text, ...style }],
        ...pendingParagraphs(pending, text),
        sizing,
        parent,
        // Clamped as `createPendingText` clamps it.
        index: Math.min(pending.index, childrenOf(documentTree(base), parent).length),
      };
    }
    let document = base;
    const touched = new Set<string>();
    let created: readonly string[] = [];
    if (command !== null) {
      const step = command;
      const result = this.gestureStep(gesture, base, () =>
        applyEdit(base, step, { ...this.context(false), resizeBase: base }),
      );
      if (!result.ok) return result;
      document = result.document;
      result.touched.forEach((id) => touched.add(id));
      created = result.created;
    }
    // As `replaceGesture`: nodes an earlier step changed return to their pre-gesture state.
    gesture.touched.forEach((id) => touched.add(id));
    touched.forEach((id) => gesture.touched.add(id));
    gesture.updated = true;
    const id = pending === null ? record.edit.id! : (created[0] ?? null);
    let next: TextEditState;
    if (id === null) {
      next = { ...record.edit, composition: { start: 0, end: 0 } };
    } else {
      const node = document.nodes[id] as TextNodeV8;
      const model = this.caretModel(this.textLayouts!.whole(node), () => layoutRequest(node));
      const end = record.start + text.length;
      next = {
        id,
        pending: null,
        ...caretAfterInsertion(model, end),
        composition: { start: record.start, end },
      };
    }
    const live = this.document;
    const changed = [...touched].filter((key) => nodeIn(live, key) !== nodeIn(document, key));
    this.changeTextGestureDocument(
      document,
      'gesture-update',
      changed,
      next,
      id === null ? [] : [id],
    );
    return { ok: true, ids: [] };
  }

  /**
   * A document change of the text gesture with the text edit state and selection it leaves:
   * both are set before the change, so `syncTextEdit` judges edit mode on the node the change
   * draws (a pending node's composing node has a new ID on each replace) and the selection
   * keeps it; `selection` and `textEdit` events then follow the `document` event, each when it
   * changed. A document equal to the live one changes only the state.
   */
  private changeTextGestureDocument(
    document: DocumentV8,
    cause: DocumentChangeCause,
    touched: readonly string[],
    edit: TextEditState,
    selection: readonly string[],
  ): void {
    if (document === this.document) {
      this.setSelectionState(selection);
      this.setTextEditState(edit);
      return;
    }
    const previousEdit = this.textEdit;
    const previousSelection = this.selection;
    const set = freezeTextEdit(edit);
    this.textEdit = set;
    this.goalX = null;
    this.selection = Object.freeze([...selection]);
    this.changeDocument(document, cause, touched);
    const selectionChanged =
      previousSelection.length !== this.selection.length ||
      previousSelection.some((id, i) => id !== this.selection[i]);
    if (selectionChanged) this.emit({ type: 'session', field: 'selection' });
    // `syncTextEdit` raised its own event when it changed the state set here.
    if (this.textEdit === set && JSON.stringify(set) !== JSON.stringify(previousEdit)) {
      this.emit({ type: 'session', field: 'textEdit' });
    }
  }

  /**
   * The forced end (section 7.3), and the commit of `compositionend`: commits an active text
   * gesture with the composing text as it stands, by the 7.1 commit rule (an empty composing
   * text over an empty replaced range cancels, recording nothing and restoring the state the
   * composition began in, a pending node included), then sets `composition` null (raising
   * `textEdit`). The commit's step gets its caret entry and merges by section 8.2: an insertion
   * (into an open insertion merge), a replacement over a non-empty replaced range (a new step
   * that later insertions merge into), or its own step for a deletion of the replaced range or
   * a text holding an LF. A no-op without a text gesture.
   */
  private endTextGesture(): void {
    const gesture = this.gestureState;
    const record = gesture?.text ?? null;
    if (gesture === null || record === null) return;
    const composition = this.textEdit?.composition ?? null;
    if (
      (composition === null || composition.start === composition.end) &&
      record.start === record.end
    ) {
      this.cancelTextGesture(gesture, record);
      return;
    }
    const id = this.textEdit?.id ?? null;
    const node = id === null ? undefined : this.document.nodes[id];
    const full = node?.type === 'text' ? node.runs.map((run) => run.text).join('') : '';
    const inserted = composition === null ? '' : full.slice(composition.start, composition.end);
    const kind: TextStepKind =
      inserted.length === 0 || inserted.includes('\n')
        ? 'own'
        : record.start === record.end
          ? 'insert'
          : 'replace';
    const { anchor, focus, affinity } = record.edit;
    const before = { anchor, focus, affinity };
    // The merge open when the composition began (the gesture's own updates cleared it).
    this.textMerge = record.merge;
    const merge = id !== null && this.mergesInto(id, kind, before, record.start, inserted);
    this.textMerge = null;
    const depth = this.undoStack.length;
    this.commitGesture();
    const current = this.textEdit;
    if (current !== null && current.composition !== null) {
      this.setTextEditState({ ...current, composition: null });
    }
    if (id !== null) this.recordTextStep(depth, id, kind, before, merge);
  }

  /**
   * Cancels the text gesture (section 7.1, the only cancel: an empty composing text over an
   * empty replaced range): the pre-gesture document, selection and text edit state come back,
   * a pending node included, with cause `gesture-cancel` when the document changed. Nothing
   * was inserted, so the merge open when the composition began stays open (section 8.2).
   */
  private cancelTextGesture(gesture: Gesture, record: TextGesture): void {
    this.gestureState = null;
    this.changeTextGestureDocument(
      gesture.base,
      'gesture-cancel',
      sorted(gesture.touched),
      record.edit,
      gesture.selection,
    );
    this.setSnap(null);
    this.textMerge = record.merge;
  }

  /**
   * `copy`, `cut` and `paste` in text edit mode (M6b contract, section 9.2), after the forced
   * end. With a non-empty selection `copy` and `cut` put its plain text into the in-memory
   * clipboard (the `clipboard` query), clear the carried-source link set (M7 rule (1)) and
   * return `[id]`, so the host prevents the DOM event and writes the text as `text/plain`; `cut`
   * then deletes the selection as one step of its own (a break, section 8.2), before the
   * clipboard changes, so a failed cut leaves it as it was. With a collapsed caret, or on a
   * pending node, they change nothing and return no IDs, so the browser's event runs. `ids` is
   * not read in edit mode.
   *
   * `paste` (sections 9.2 and 9.4) checks its fields (`/text`, `/at`, `/pointer`), reads `text`
   * or the in-memory clipboard (`editor.empty-clipboard` without either), takes unmarked text
   * normalized (section 9.1) or a fragment's `text` nodes' texts joined by LF (M6b-Q8 (a)), and
   * replaces the selection in the style before its start as one step of its own (a break); on a
   * pending node it creates the node (section 7.1). Empty after normalization it fails with
   * `editor.unsupported-clipboard` and changes nothing; a result over `MAX_TEXT_LENGTH` fails at
   * the `setText` (or `createText`) path, as `textinput` does.
   */
  private textClipboard(
    command: Extract<Command, { type: 'copy' | 'cut' | 'paste' }>,
  ): CommandResult {
    const edit = this.textEdit!;
    if (command.type === 'paste') {
      const source = pasteSource(command, this.clipboard);
      if (typeof source !== 'string') return source;
      const raw = this.isFragmentSource(command, source)
        ? fragmentPlainText(source, this.extensions)
        : source;
      if (typeof raw !== 'string') return raw;
      const text = normalizeInputText(raw);
      if (text.length === 0) return failure('editor.unsupported-clipboard');
      if (edit.pending !== null) return this.createPendingText(edit.pending, text, 'own');
      if (edit.id === null) return { ok: true, ids: [] };
      const start = Math.min(edit.anchor, edit.focus);
      const end = Math.max(edit.anchor, edit.focus);
      const result = this.editText(edit.id, start, end, text, 'own');
      // The edited node, as a fragment paste returns what it pasted into the document.
      return result.ok ? { ok: true, ids: [edit.id] } : result;
    }
    const id = edit.id;
    const node = id === null ? undefined : this.document.nodes[id];
    if (id === null || node?.type !== 'text' || edit.anchor === edit.focus) {
      return { ok: true, ids: [] };
    }
    const start = Math.min(edit.anchor, edit.focus);
    const end = Math.max(edit.anchor, edit.focus);
    const text = node.runs
      .map((run) => run.text)
      .join('')
      .slice(start, end);
    if (command.type === 'cut') {
      const result = this.editText(id, start, end, '', 'own');
      if (!result.ok) return result;
    }
    this.clipboard = text;
    this.clipboardPlain = true;
    this.clipboardCopiedIn = this.clipboardGenerationValue;
    this.clipboardLinks = new Set();
    return { ok: true, ids: [id] };
  }

  /**
   * Whether a paste reads `source` as a fragment: it starts with the marker, unless it is the
   * in-memory plain text of an edit-mode copy or cut (no `text` given), which stays plain text
   * (section 9.4).
   */
  private isFragmentSource(command: Extract<Command, { type: 'paste' }>, source: string): boolean {
    if (command.text === undefined && this.clipboardPlain) return false;
    return isFragmentText(source);
  }

  /**
   * `paste` of unmarked SVG text outside text edit mode (V-33 contract, V33-P1): `svgToFragment`
   * with the layout port as its measure and the text style family as its default family, then
   * the fragment paste centred on `pointer`, else `at`, else the viewport centre
   * (`editor.no-viewport-size` without one). An SVG with text and no port fails with
   * `editor.no-text-layout`; conversion failures are `editor.invalid-svg` and
   * `editor.empty-svg`.
   */
  private pasteSvg(command: Extract<Command, { type: 'paste' }>, source: string): CommandResult {
    const centre = command.pointer ?? command.at ?? this.viewportCentre();
    if (centre === null) return failure('editor.no-viewport-size');
    const layouts = this.textLayouts;
    const converted = svgToFragment(source, {
      defaultFamily: this.textStyle.family,
      ...(layouts === null
        ? {}
        : {
            layout: (runs: readonly SvgTextRun[]) => {
              const result = layouts.layoutRequest({
                runs,
                width: null,
                align: 'left',
                letterSpacing: 0,
                lineHeight: TEXT_LINE_HEIGHT,
              });
              return {
                width: result.width,
                height: result.height,
                baseline: result.lines[0]?.baseline ?? 0,
              };
            },
          }),
    });
    if (!converted.ok) return converted;
    if (converted.hasText && layouts === null) return failure('editor.no-text-layout');
    return this.run({ type: 'paste', text: converted.fragment, at: centre });
  }

  /**
   * `paste` of unmarked text outside text edit mode (M6b contract, sections 9.3 and 9.4): the
   * text normalized (section 9.1), empty `editor.unsupported-clipboard`; without a port
   * `editor.no-text-layout`; then one `createText` of an `autoWidth` node in the text tool
   * style, as one step, in the paste target (the scope, else a single selected frame or symbol,
   * else the active page), on top, whose page box centre is `pointer`, else `at`, else the
   * viewport centre (`editor.no-viewport-size` before `setViewportSize`). The box is laid out
   * first, so its top-left is the centre less half the laid-out size and the creation's refit
   * keeps it. The node is selected; edit mode is not entered. A text over `MAX_TEXT_LENGTH` is
   * not laid out and fails at the `createText` path.
   */
  private pastePlainText(
    command: Extract<Command, { type: 'paste' }>,
    source: string,
  ): CommandResult {
    const text = normalizeInputText(source);
    if (text.length === 0) return failure('editor.unsupported-clipboard');
    const layouts = this.textLayouts;
    if (layouts === null) return failure('editor.no-text-layout');
    const centre = command.pointer ?? command.at ?? this.viewportCentre();
    if (centre === null) return failure('editor.no-viewport-size');
    const laid =
      text.length > MAX_TEXT_LENGTH
        ? { width: 0, height: 0 }
        : layouts.layoutRequest({
            runs: [requestRun(text, this.textStyle)],
            width: null,
            align: 'left',
            letterSpacing: 0,
            lineHeight: TEXT_LINE_HEIGHT,
          });
    // The target as the fragment paste picks it, on the pre-gesture document a creation uses.
    const parent = pasteTargetOf(this.gestureState?.base ?? this.document, this.baseContext());
    const result = this.run({
      type: 'createText',
      frame: {
        x: centre.x - laid.width / 2,
        y: centre.y - laid.height / 2,
        width: laid.width,
        height: laid.height,
      },
      runs: [{ text, ...this.textStyle }],
      sizing: 'autoWidth',
      parent,
    });
    if (result.ok) this.setSelectionState(result.ids);
    return result;
  }

  /**
   * One edit of edit mode: `setText` over `[start, end)` as one document command and one
   * history step of `kind` (section 8.2), the caret then at the insertion's end moved up to a
   * stop, or for a deletion at its start moved down to one (section 4.1), and the goal x
   * cleared. The step carries its caret entry (section 8.1) and merges into the top entry when
   * `mergesInto` allows. A failing `setText` (`document.invalid-field` over `MAX_TEXT_LENGTH`)
   * changes nothing, the merge included.
   */
  private editText(
    id: string,
    start: number,
    end: number,
    text: string,
    kind: TextStepKind,
  ): CommandResult {
    const edit = this.textEdit!;
    const before = { anchor: edit.anchor, focus: edit.focus, affinity: edit.affinity };
    const merge = this.mergesInto(id, kind, before, start, text);
    const depth = this.undoStack.length;
    const after = { id, offset: start + text.length, up: text.length > 0 };
    this.textCaretAfter = after;
    let result: CommandResult;
    try {
      result = this.run({
        type: 'setText',
        id,
        start,
        end,
        text,
        ...(edit.typing === undefined ? {} : { style: edit.typing }),
      });
    } finally {
      this.textCaretAfter = null;
    }
    if (!result.ok) return result;
    // The caret is set here too, after `run`: a no-op when `syncTextEdit` already placed it,
    // and the placement for any `setText` that left the document as it was (M6a's `setText`
    // writes even a text replaced by itself, which is still a step).
    const current = this.textEdit;
    const target = this.textTarget();
    if (current !== null && current.id === id && target !== null) {
      this.setTextEditState({ ...current, ...this.editCaret(target.model, after) });
    } else {
      this.goalX = null;
    }
    this.recordTextStep(depth, id, kind, before, merge);
    return result;
  }

  /**
   * Whether a text step of `kind` on node `id` from caret `from`, writing `text` at `start`,
   * merges into the top undo entry (section 8.2): the merge is open (no break since the entry,
   * which was made by text input in this edit session on `id`; the redo stack is then empty),
   * the kind is the entry's (a `replace` and an `own` step never merge), the step starts at the
   * entry's `after` caret, and an insertion does not start with whitespace after a
   * non-whitespace character. An LF is an `own` step, so the next insertion starts anew.
   */
  private mergesInto(
    id: string,
    kind: TextStepKind,
    from: TextCaret,
    start: number,
    text: string,
  ): boolean {
    const merge = this.textMerge;
    if (merge === null || merge.kind !== kind) return false;
    const entry = merge.entry;
    if (this.undoStack.at(-1) !== entry || this.redoStack.length > 0) return false;
    const caret = entry.caret;
    if (caret === null || caret.id !== id) return false;
    // Affinity is not compared: an affinity-only change goes through setTextEditState, which
    // breaks the merge first.
    if (from.anchor !== caret.after.anchor || from.focus !== caret.after.focus) return false;
    if (from.anchor !== from.focus) return false;
    if (kind === 'insert' && /^\s/u.test(text) && start > 0) {
      const node = this.document.nodes[id];
      const full = node?.type === 'text' ? node.runs.map((r) => r.text).join('') : '';
      if (!/\s/u.test(full[start - 1] ?? ' ')) return false;
    }
    return true;
  }

  /**
   * Gives the step `run` just pushed above `depth` its caret entry for node `id` (section 8.1),
   * from `before` to the caret edit mode now holds, merges it into the entry below when `merge`
   * (keeping that entry's `before`, extending `after`, `touched`, `projected` and `drawn`), and
   * records the open merge for the next step of the same kind. A merged entry's `projected`
   * stays complete by object identity (E26-U4): it is the union of both entries' lists, each of
   * which holds every node that differs across its step, so it holds every node that differs
   * between the merged `before` and `after`. A `replace` step opens an insertion merge; an
   * `own` step opens none.
   */
  private recordTextStep(
    depth: number,
    id: string,
    kind: TextStepKind,
    before: TextCaret,
    merge: boolean,
  ): void {
    this.textMerge = null;
    if (this.undoStack.length !== depth + 1) return;
    const step = this.undoStack.pop()!;
    const edit = this.textEdit;
    const after: TextCaret =
      edit !== null && edit.id === id
        ? { anchor: edit.anchor, focus: edit.focus, affinity: edit.affinity }
        : before;
    const below = merge ? this.undoStack.pop()! : null;
    let entry: HistoryEntry;
    if (below === null) {
      entry = { ...step, caret: { id, before, after } };
    } else {
      const touched = sorted(new Set([...below.touched, ...step.touched]));
      const projected = sorted(
        new Set([
          ...touched,
          ...(below.projected ?? below.touched),
          ...(step.projected ?? step.touched),
        ]),
      );
      entry = {
        before: below.before,
        after: step.after,
        touched,
        ...(projected.length === touched.length ? {} : { projected }),
        drawn: [...new Set([...below.drawn, ...step.drawn])],
        caret: { id, before: below.caret!.before, after },
      };
    }
    this.undoStack.push(entry);
    // The step's document event is already raised with the unmerged depth; the snapshot, which
    // listeners read once the command has committed, gets the merged one.
    if (below !== null) this.snapshot = this.buildSnapshot();
    if (edit === null || edit.id !== id) return;
    if (kind === 'own') return;
    this.textMerge = { entry, kind: kind === 'replace' ? 'insert' : kind };
  }

  /** The collapsed caret an edit leaves (section 4.1), on `model` of the edited text. */
  private editCaret(
    model: CaretModel,
    after: Readonly<{ offset: number; up: boolean }>,
  ): Pick<TextEditState, 'anchor' | 'focus' | 'affinity'> {
    if (after.up) return caretAfterInsertion(model, after.offset);
    const offset = model.stopAtOrBefore(Math.min(after.offset, model.length));
    return { anchor: offset, focus: offset, affinity: 'downstream' };
  }

  /**
   * A text edit state equal to the current one raises no event (M6b-S1). Every call sets the
   * goal x (M6b-S3): `goalX` from a vertical move, else null, which clears it.
   */
  private setTextEditState(state: TextEditState | null, goalX: number | null = null): void {
    const current = this.textEdit;
    let next = state;
    if (
      next !== null &&
      next.typing !== undefined &&
      next.typing === current?.typing &&
      (next.id !== current.id ||
        next.anchor !== current.anchor ||
        next.focus !== current.focus ||
        next.affinity !== current.affinity)
    ) {
      // V49-E2: a caret or selection change drops the typing style it carries over.
      next = freezeTextEdit(next, true);
    }
    this.goalX = next === null ? null : goalX;
    if (next === null) this.textScopeExit = false;
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    // A caret or selection change, and leaving edit mode, break the merge (section 8.2); a text
    // step's own caret change is followed by `recordTextStep`, which records its merge.
    this.textMerge = null;
    this.textEdit = next === null ? null : freezeTextEdit(next);
    this.refresh({ type: 'session', field: 'textEdit' });
  }

  /**
   * Ends text edit mode when its rules no longer hold (M6b contract, section 3.3): the tool is
   * not `select`, the selection is not `[id]` (not empty while pending), the scope changed, the
   * node is no longer a text node of the active page, or a pending node's parent is no longer a
   * page or container of the active page. After a document change from `previous` (null for a
   * load, which always ends it) the caret is clamped and moved down to stops (section 4.1).
   */
  private syncTextEdit(previous?: DocumentV8 | null): void {
    this.placeTextEdit(previous);
    if (previous !== undefined) this.trimTyping();
  }

  /**
   * V49-E2: after a document change at an unmoved caret, the typing style keeps only the fields that
   * still differ from the style the next character would take. Not while composing, whose own text
   * already has the style.
   */
  private trimTyping(): void {
    const edit = this.textEdit;
    if (edit === null || edit.typing === undefined || edit.composition !== null) return;
    const node =
      edit.id === null ? undefined : editableText(this.document, this.activePage, edit.id);
    if (node === undefined) return;
    const base = styleBefore(node.runs, edit.focus);
    const kept = Object.entries(edit.typing).filter(([key, value]) =>
      key === 'weight'
        ? value !== (base.weight ?? 400)
        : value !== (base[key as TextFlag] === true),
    );
    if (kept.length === Object.keys(edit.typing).length) return;
    this.setTextEditState(
      kept.length === 0
        ? freezeTextEdit(edit, true)
        : { ...edit, typing: Object.fromEntries(kept) },
    );
  }

  private placeTextEdit(previous?: DocumentV8 | null): void {
    const edit = this.textEdit;
    if (edit === null) return;
    const selection = this.selection;
    const holds =
      edit.id !== null
        ? editableText(this.document, this.activePage, edit.id) !== undefined &&
          selection.length === 1 &&
          selection[0] === edit.id &&
          !becameLocked(previous, this.document, edit.id)
        : selection.length === 0 &&
          pendingParentHolds(this.document, this.activePage, edit.pending!.parent);
    const kept = previous !== null && !this.textScopeExit && this.tool === 'select' && holds;
    if (!kept) {
      this.setTextEditState(null);
      return;
    }
    if (previous === undefined) return;
    const target = this.textTarget();
    if (target === null) return;
    const after = this.textCaretAfter;
    if (after !== null && after.id === edit.id) {
      // The editor's own edit (section 4.1): an insertion's end moved up, a deletion's start
      // moved down, to a stop of the new text.
      this.setTextEditState({ ...edit, ...this.editCaret(target.model, after) });
      return;
    }
    const restore = this.textCaretRestore;
    if (restore !== null && restore.id === edit.id) {
      // Undo and redo restore the document byte-identically (P5), so the recorded caret is on
      // stops of the restored text (section 8.3).
      this.setTextEditState({ ...edit, ...restore.caret });
      return;
    }
    // The composition range needs no clamp: while composing, no document change other than
    // the text gesture's own steps reaches here (every host command, undo, redo, load and input
    // path commits the composition first, section 7.3, and the public gesture API is inert), and
    // those steps set the composition and caret themselves (`changeTextGestureDocument`).
    const caret = clampCaret(target.model, edit);
    if (caret !== edit) {
      const { anchor, focus, affinity } = caret;
      this.setTextEditState({ ...edit, anchor, focus, affinity });
    }
  }

  /** E6 at the current zoom on the active page; frozen, null over nothing. */
  private sampleColorAt(point: PagePoint): Color | null {
    const color = sampleColor(
      this.document,
      this.activePage,
      point,
      this.viewport.zoom,
      (node) => this.extensions.geometry(node),
      this.expansions,
      this.booleans,
    );
    return color === null ? null : deepFreeze(color);
  }

  /** Tool overlays change without a document change; hosts learn of it through the snapshot. */
  private refreshOverlay(): void {
    const overlay = this.tools.get(this.tool)?.overlay() ?? null;
    const key = JSON.stringify(overlay);
    if (key === this.overlayKey) return;
    this.overlayKey = key;
    this.overlay = overlay;
    this.refresh({ type: 'session', field: 'overlay' });
  }

  private buildSnapshot(): EditorSnapshot {
    return deepFreeze({
      overlay: this.overlay,
      document: this.document,
      activePage: this.activePage,
      revision: this.revision,
      selection: this.selection,
      tool: this.tool,
      viewport: this.viewport,
      viewportSize: this.viewportSize,
      keymap: this.keymap,
      snap: this.snap,
      snapping: this.snapping,
      rulersVisible: this.rulersVisible,
      layoutGridsVisible: this.layoutGridsVisible,
      outlineView: this.outlineView,
      pixelGridVisible: this.pixelGridVisible,
      hasCopiedStyle: this.copiedStyle !== null,
      scope: this.scope,
      pathEdit: this.pathEdit,
      imageCrop: this.imageCrop,
      gradientEdit: this.gradientEdit,
      textEdit: this.textEdit,
      textStyle: this.textStyle,
      polygonSides: this.polygonSides,
      pickedColor: this.pickedColor,
      history: { undoDepth: this.undoStack.length, redoDepth: this.redoStack.length },
    });
  }

  /** V-40: sets the polygon side count, clamped to 3..60 (the tool's arrow keys step it). */
  private setPolygonSides(sides: number): void {
    const next = Math.min(POLYGON_SIDES.max, Math.max(POLYGON_SIDES.min, Math.round(sides)));
    if (!Number.isFinite(next) || next === this.polygonSides) return;
    this.polygonSides = next;
    this.refresh({ type: 'session', field: 'polygonSides' });
  }

  private refresh(event: EditorEvent): void {
    if (event.type === 'session' && event.field === 'textEdit') this.syncWholeText();
    this.snapshot = this.buildSnapshot();
    this.emit(event);
  }

  private emit(event: EditorEvent): void {
    this.pending.push(event);
    if (!this.holding) this.flush();
  }

  /**
   * Delivers events in the order the changes happened: an event raised by a listener waits until
   * every listener has seen the current one, so the snapshot a listener reads may already be
   * newer than its event. A listener that throws does not stop delivery; its error is rethrown
   * as a rejected promise, after the change has been committed.
   */
  private flush(): void {
    if (this.draining) return;
    this.draining = true;
    try {
      for (let next = this.pending.shift(); next !== undefined; next = this.pending.shift()) {
        for (const listener of [...this.listeners]) {
          try {
            listener(next);
          } catch (error) {
            void Promise.resolve().then(() => {
              throw error;
            });
          }
        }
      }
    } finally {
      this.draining = false;
    }
  }
}

export function createEditor(options: EditorOptions = {}): Editor {
  return new EditorCore(options);
}

/** Package-internal access for tools (P5-U3) and tests; not exported from the package. */
export function internalsOf(
  editor: Editor,
): Pick<
  EditorCore,
  'tools' | 'gesture' | 'expansions' | 'booleans' | 'clipboardGeneration' | 'textLayouts'
> {
  if (!(editor instanceof EditorCore)) throw new Error('not an editor-core editor');
  return editor;
}

/**
 * The scope that replaces `scope` after a change that removed it: the parent of the removed
 * symbol set at or above it, when that parent survives and is a container, else null.
 */
function scopeAfterSetRemoval(
  previous: DocumentV8,
  document: DocumentV8,
  scope: string,
): string | null {
  const chain = [scope, ...ancestors(documentTree(previous), scope).map((node) => node.id)];
  const at = chain.findIndex(
    (id) => !Object.hasOwn(document.nodes, id) && previous.nodes[id]?.type === 'symbolSet',
  );
  if (at < 0) return null;
  const parent = previous.nodes[chain[at]!]!.parent;
  const node = Object.hasOwn(document.nodes, parent) ? document.nodes[parent] : undefined;
  // V174-E1: a section counts as the page.
  return isContainer(node) && !isSection(node) ? parent : null;
}
