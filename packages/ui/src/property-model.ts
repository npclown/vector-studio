import { isTextLink, pathEnds } from '@vector-studio/react';
import type {
  Arrow,
  Color,
  Command,
  CommandResult,
  Constraint,
  Constraints,
  DocumentV8,
  Frame,
  NodeV8,
  Paint,
  SelectionHandles,
  TextEditState,
  TextStyleKey,
  TextTraits,
  TextCase,
  TextWeight,
  TextListKind,
  TextNodeV8,
  TextRun,
  TextStylePatch,
} from '@vector-studio/react';
import { EN_MESSAGES, type Messages } from './messages.js';
import { outlineNotice } from './path-model.js';
import { booleanNotice, inBoolean } from './boolean-model.js';
import { componentNotice } from './component-model.js';
import { layerName, nestedLayer } from './nested-layers.js';
import { effectNotice } from './effects-model.js';
import {
  colorHex,
  isSolid,
  numberText,
  parseHex,
  parseNumber,
  toDegrees,
  toRadians,
  type Common,
} from './appearance-model.js';

// MVP M8 contract, section 7.3 (M8-R2 to M8-R5, M8-U5): the pure side of the property panel's
// transform, layer, line, constraint, text and symbol sections, internal to the package and
// unit-tested as functions (M8-Q3 (a)). Each field reads the selected nodes that have it and
// shows their common value or "mixed"; it is editable only when one node is selected, since its
// command (`setFrames` for one frame, `setNodeProps`, `setTextProps`, `setTextStyle`) takes one
// node, and one committed edit is one command (section 7). The editor validates every value;
// the panel refuses only text that cannot be one (`aria-invalid`, nothing sent).

/** The selected nodes that exist in the document, in selection order. */
export function selectedNodes(document: DocumentV8, selection: readonly string[]): NodeV8[] {
  return selection.flatMap((id) =>
    Object.hasOwn(document.nodes, id) ? [document.nodes[id] as NodeV8] : [],
  );
}

/** Values compare as JSON, the model's normalized form, as the appearance panel's do. */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The common value of `read` over `values`: none for an empty list, one value, or mixed. */
export function commonOf<N, T>(values: readonly N[], read: (value: N) => T): Common<T> {
  let found: { value: T } | null = null;
  for (const value of values) {
    const next = read(value);
    if (found === null) found = { value: next };
    else if (!same(found.value, next)) return { state: 'mixed' };
  }
  return found === null ? { state: 'none' } : { state: 'one', value: found.value };
}

/** A common number as a field shows it, or null when mixed or absent. */
export const commonText = (value: Common<number>): string | null =>
  value.state === 'one' ? numberText(value.value) : null;

/** A common value of a select, or null when mixed or absent. */
export const choiceOf = <T>(value: Common<T>): T | null =>
  value.state === 'one' ? value.value : null;

// V84-C2: the "Clip content" checkbox.

export type ClipSection = Readonly<{
  /** The selected frames and components. */
  ids: readonly string[];
  clips: Common<boolean>;
}>;

/** The checkbox's state, or null without a frame or component (a set or an instance has none). */
export function clipSection(nodes: readonly NodeV8[]): ClipSection | null {
  const holders = nodes.filter((node) => node.type === 'frame' || node.type === 'symbol');
  if (holders.length === 0) return null;
  return {
    ids: holders.map((node) => node.id),
    clips: commonOf(holders, (node) => node.clipContent !== false),
  };
}

/** A click on the checkbox: off when all clip, else on for all. */
export const clipCommand = ({ ids, clips }: ClipSection): Command => ({
  type: 'setStyle',
  ids,
  style: { clipContent: !(clips.state === 'one' && clips.value) },
});

// M8-R2 transform.

/** A transform field: the parent-local frame's four values, or the rotation in degrees. */
export type TransformKey = 'x' | 'y' | 'width' | 'height' | 'rotation';

/** The transform fields in panel order with their English labels (X, Y, W, H, rotation). */
export const TRANSFORM_FIELDS: readonly Readonly<{ key: TransformKey; label: string }>[] =
  Object.freeze([
    { key: 'x', label: EN_MESSAGES['transform.x'] },
    { key: 'y', label: EN_MESSAGES['transform.y'] },
    { key: 'width', label: EN_MESSAGES['transform.width'] },
    { key: 'height', label: EN_MESSAGES['transform.height'] },
    { key: 'rotation', label: EN_MESSAGES['transform.rotation'] },
  ]);

/** A node's value of a transform field: the stored frame value, or the rotation in degrees. */
export function transformValue(node: NodeV8, key: TransformKey): number {
  return key === 'rotation' ? toDegrees(node.rotation) : node.frame[key];
}

/**
 * A transform field's text as a value: a finite number, at least 0 for W and H (the model's
 * frame rule), or null.
 */
export function parseTransform(key: TransformKey, text: string): number | null {
  return parseNumber(text, key === 'width' || key === 'height' ? 0 : -Infinity);
}

/**
 * M8-Q8 (a): one transform edit as one `setFrames` of the node's stored parent-local frame with
 * one value changed, or of its rotation (degrees in, radians written; the model normalizes it).
 */
export function transformCommand(node: NodeV8, key: TransformKey, value: number): Command {
  if (key === 'rotation') {
    return {
      type: 'setFrames',
      frames: [{ id: node.id, frame: node.frame, rotation: toRadians(value) }],
    };
  }
  const frame: Frame = { ...node.frame, [key]: value };
  return { type: 'setFrames', frames: [{ id: node.id, frame }] };
}

// V-25 slice 9: X, Y, W and H of the selection box. The fields show the box the select tool's
// handles sit on (the `handles` query), so they match the box on the canvas: for one node its
// content box (V-26: a path's curve, not its Bézier handles), X and Y being the box's top-left
// corner in the parent's space (turned with the node's rotation, as Figma shows a rotated
// node), W and H in its own axes; for several nodes the page-aligned box around them all. Each
// committed edit is one command, so one undo step.

/** The box the transform fields show and edit. */
export type TransformTarget =
  | Readonly<{ kind: 'one'; node: NodeV8; content: Frame; box: Frame }>
  | Readonly<{ kind: 'many'; nodes: readonly NodeV8[]; box: Frame; scalable: boolean }>;

/** The point at `(lx, ly)` of a node's own axes in its parent's space (`localTransform`). */
function localPoint(frame: Frame, rotation: number, lx: number, ly: number) {
  if (rotation === 0) return { x: frame.x + lx, y: frame.y + ly };
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const dx = lx - frame.width / 2;
  const dy = ly - frame.height / 2;
  return {
    x: frame.x + frame.width / 2 + dx * cos - dy * sin,
    y: frame.y + frame.height / 2 + dx * sin + dy * cos,
  };
}

/**
 * The transform fields' box for the selected `nodes`, from the `handles` query (null in path and
 * text edit mode, where one node's whole frame stands in), or null when nothing is selected.
 * Several nodes scale through W and H only when each is a page-root node with rotation 0 (the
 * select tool's P5 resize, one `setFrames`); other multi-selections show W and H read-only.
 */
export function transformTarget(
  nodes: readonly NodeV8[],
  handles: SelectionHandles | null,
  page: string,
): TransformTarget | null {
  if (nodes.length === 0) return null;
  if (nodes.length === 1) {
    const node = nodes[0]!;
    const content = handles?.content ?? {
      x: 0,
      y: 0,
      width: node.frame.width,
      height: node.frame.height,
    };
    const corner = localPoint(node.frame, node.rotation, content.x, content.y);
    return {
      kind: 'one',
      node,
      content,
      box: { x: corner.x, y: corner.y, width: content.width, height: content.height },
    };
  }
  if (handles === null) return null;
  const [tl, tr, , bl] = handles.corners;
  return {
    kind: 'many',
    nodes,
    box: { x: tl.x, y: tl.y, width: tr.x - tl.x, height: bl.y - tl.y },
    scalable: nodes.every((node) => node.parent === page && node.rotation === 0),
  };
}

/** A box value as a field shows it: at most two decimals, as Figma shows them. */
export const boxText = (value: number): string => {
  const rounded = Number(value.toFixed(2));
  return String(rounded === 0 ? 0 : rounded);
};

/** A transform field's shown text: the box value, or the common rotation (null when mixed). */
export function targetText(target: TransformTarget, key: TransformKey): string | null {
  if (key !== 'rotation') return boxText(target.box[key]);
  const nodes = target.kind === 'one' ? [target.node] : target.nodes;
  const rotation = commonOf(nodes, (node) => toDegrees(node.rotation));
  return rotation.state === 'one' ? boxText(rotation.value) : null;
}

/**
 * Whether a transform field takes input for the target: W and H of several nodes only when they
 * scale (unrotated page-root nodes) and their box has a size on that axis.
 */
export const targetEditable = (target: TransformTarget, key: TransformKey): boolean =>
  target.kind === 'one' ||
  key === 'x' ||
  key === 'y' ||
  key === 'rotation' ||
  (target.scalable && target.box[key] !== 0);

/**
 * The ratio lock's button for the selected `nodes` (V166-P3): pressed when every one of them is
 * locked in ratio, and then its command frees them; otherwise its command locks them all.
 */
export function aspectLockButton(nodes: readonly NodeV8[]): {
  pressed: boolean;
  command: Command;
} {
  const pressed = nodes.length > 0 && nodes.every((node) => node.aspectLock === true);
  return {
    pressed,
    command: { type: 'setAspectLock', ids: nodes.map((node) => node.id), lock: !pressed },
  };
}

/**
 * One transform edit of the target as one command, or null when it cannot apply. X and Y move
 * the box by the difference to its shown corner: one node by its stored frame (`setFrames`),
 * several by a page vector (`nudgeNodes`). W and H scale the box about its left or top edge: one
 * node in its own axes (the edge stays put in the parent's space, as the select tool's resize
 * with the opposite handle), several page-root nodes each about the box's edge. A box of size 0
 * on that axis only takes a size when the node's frame is that size too. With a node that is
 * locked in ratio, W and H each scale both axes by the same factor, about the box's top-left
 * corner (V166-P1). The rotation sets each node's rotation in degrees (`setFrames`, about its
 * frame's centre as M8-R2).
 */
export function targetCommand(
  target: TransformTarget,
  key: TransformKey,
  value: number,
): Command | null {
  if (key === 'rotation') {
    const nodes = target.kind === 'one' ? [target.node] : target.nodes;
    return {
      type: 'setFrames',
      frames: nodes.map((node) => ({ id: node.id, frame: node.frame, rotation: toRadians(value) })),
    };
  }
  const { box } = target;
  if (key === 'x' || key === 'y') {
    const d = value - box[key];
    if (target.kind === 'many') {
      return {
        type: 'nudgeNodes',
        ids: target.nodes.map((node) => node.id),
        dx: key === 'x' ? d : 0,
        dy: key === 'y' ? d : 0,
      };
    }
    const { node } = target;
    return {
      type: 'setFrames',
      frames: [{ id: node.id, frame: { ...node.frame, [key]: node.frame[key] + d } }],
    };
  }
  const old = box[key];
  if (target.kind === 'many') {
    if (!target.scalable || old === 0) return null;
    const s = value / old;
    const both = target.nodes.some((node) => node.aspectLock === true);
    const scaled = (frame: Frame, at: 'x' | 'y', size: 'width' | 'height') => ({
      [at]: box[at] + (frame[at] - box[at]) * s,
      [size]: frame[size] * s,
    });
    return {
      type: 'setFrames',
      frames: target.nodes.map(({ id, frame }) => ({
        id,
        frame: {
          ...frame,
          ...(both || key === 'width' ? scaled(frame, 'x', 'width') : {}),
          ...(both || key === 'height' ? scaled(frame, 'y', 'height') : {}),
        },
      })),
    };
  }
  const { node, content } = target;
  const { frame, rotation } = node;
  if (old === 0) {
    if (frame[key] !== 0) return null;
    return { type: 'setFrames', frames: [{ id: node.id, frame: { ...frame, [key]: value } }] };
  }
  const s = value / old;
  const both = node.aspectLock === true;
  const sx = both || key === 'width' ? s : 1;
  const sy = both || key === 'height' ? s : 1;
  const width = frame.width * sx;
  const height = frame.height * sy;
  // The content box's top-left corner stays in place in the parent's space.
  const anchor = localPoint(frame, rotation, content.x, content.y);
  const moved = localPoint({ ...frame, width, height }, rotation, content.x * sx, content.y * sy);
  return {
    type: 'setFrames',
    frames: [
      {
        id: node.id,
        frame: { x: frame.x + anchor.x - moved.x, y: frame.y + anchor.y - moved.y, width, height },
      },
    ],
  };
}

// M8-R3 layer, line and constraints.

/** The constraint values, in the model's order. */
export const CONSTRAINTS: readonly Constraint[] = Object.freeze([
  'start',
  'end',
  'startEnd',
  'center',
  'scale',
]);

/** A layer that can have a kind at its ends. */
type EndLayer = Extract<NodeV8, { type: 'line' | 'path' }>;
type EndKey = 'startArrow' | 'endArrow';

/** V168-P1: the selected lines, and the selected paths with an open part. */
export const endLayers = (nodes: readonly NodeV8[]): EndLayer[] =>
  nodes.filter(
    (node): node is EndLayer =>
      node.type === 'line' || (node.type === 'path' && pathEnds(node) > 0),
  );

/** The kind at one end; a path holds no `none` (V168-S2). */
export const endKind = (node: EndLayer, key: EndKey): Arrow => node[key] ?? 'none';

/**
 * The selected nodes whose constraints take effect: children of a frame or a symbol (the
 * model's `constraints` note; a symbol has a frame's fields, M7-S1).
 */
export function constrainedNodes(document: DocumentV8, nodes: readonly NodeV8[]): NodeV8[] {
  return nodes.filter((node) => {
    const parent = Object.hasOwn(document.nodes, node.parent) ? document.nodes[node.parent] : null;
    return parent?.type === 'frame' || parent?.type === 'symbol';
  });
}

/** A name edit as one `setNodeProps` (the model checks the name). */
export function nameCommand(node: NodeV8, name: string): Command {
  return { type: 'setNodeProps', id: node.id, props: { name } };
}

/** The visibility checkbox's toggle as one `setNodeProps` of the opposite of `visible`. */
export function visibleCommand(node: NodeV8): Command {
  return { type: 'setNodeProps', id: node.id, props: { visible: !node.visible } };
}

/** A line end arrow edit as one `setNodeProps` of `startArrow` or `endArrow`. */
export function arrowCommand(node: NodeV8, key: EndKey, arrow: Arrow): Command {
  return { type: 'setNodeProps', id: node.id, props: { [key]: arrow } };
}

/** V168-P1: the kinds of the two ends exchanged, as one `setNodeProps`. */
export function swapEndsCommand(node: EndLayer): Command {
  const props = { startArrow: endKind(node, 'endArrow'), endArrow: endKind(node, 'startArrow') };
  return { type: 'setNodeProps', id: node.id, props };
}

/** The node IDs a field reads, as one key: a draft resets when it changes. */
export const fieldIdentity = (nodes: readonly NodeV8[]) => JSON.stringify(nodes.map((n) => n.id));

/** One constraint edit: the node's constraints with one axis changed, one `setNodeProps`. */
export function constraintsCommand(
  node: NodeV8,
  axis: keyof Constraints,
  value: Constraint,
): Command {
  return {
    type: 'setNodeProps',
    id: node.id,
    props: { constraints: { ...node.constraints, [axis]: value } },
  };
}

// M8-R4 text.

/** The selected text nodes. */
export const textNodes = (nodes: readonly NodeV8[]) =>
  nodes.filter((node): node is TextNodeV8 => node.type === 'text');

/** A text node's length in UTF-16 code units, the offsets `setTextStyle` takes. */
export const textLength = (node: TextNodeV8) =>
  node.runs.reduce((length, run) => length + run.text.length, 0);

/** The text sizing modes, alignments and the model's ranges of the two text numbers. */
export const TEXT_SIZINGS: readonly TextNodeV8['sizing'][] = Object.freeze([
  'autoWidth',
  'autoHeight',
  'fixed',
]);
export const TEXT_ALIGNS: readonly TextNodeV8['align'][] = Object.freeze([
  'left',
  'center',
  'right',
  'justify',
]);
/** V70-U2: the vertical alignments, top being the absent field. */
export const TEXT_VERTICAL_ALIGNS = ['top', 'middle', 'bottom'] as const;
export type TextVerticalAlign = (typeof TEXT_VERTICAL_ALIGNS)[number];
/** `letterSpacing` in em, `[-1, 10]`, and `lineHeight` as a multiple, `[0.1, 10]` (M6a-S1). */
export const LETTER_SPACING_RANGE = Object.freeze([-1, 10] as const);
export const LINE_HEIGHT_RANGE = Object.freeze([0.1, 10] as const);
/** V161-H1: `lineHeightPx` in page units, `[0.1, 40960]`. */
export const LINE_HEIGHT_PX_RANGE = Object.freeze([0.1, 40960] as const);
/** V115-U2: `paragraphSpacing` in page units, `[0, 4096]`. */
export const PARAGRAPH_SPACING_RANGE = Object.freeze([0, 4096] as const);
/** V115-U3: `maxLines`, an integer in `[1, 1000]`. */
export const MAX_LINES_RANGE = Object.freeze([1, 1000] as const);
/** A run's size, in `(0, 4096]` (M6a-S1). */
export const MAX_FONT_SIZE = 4096;

/** A font size field's text as a size in `(0, 4096]`, or null. */
export function parseFontSize(text: string): number | null {
  const size = parseNumber(text, 0, MAX_FONT_SIZE);
  return size === null || size === 0 ? null : size;
}

/** What the run fields read of text edit mode, or of gradient edit mode on a range (V91-U2). */
export type TextSelectionLike = Pick<TextEditState, 'id' | 'anchor' | 'focus'> &
  Partial<Pick<TextEditState, 'pending' | 'typing'>>;

/**
 * The range the run fields edit (M8-R4, M8-Q9 (a)): the text edit selection of this node when
 * it is not collapsed (start before end), null for a collapsed caret (the run fields are
 * disabled), else the node's whole text `[0, length)`.
 */
export function textRange(
  node: TextNodeV8,
  textEdit: TextSelectionLike | null,
): Readonly<{ start: number; end: number }> | null {
  if (textEdit !== null && textEdit.id === node.id) {
    if (textEdit.anchor === textEdit.focus) return null;
    return {
      start: Math.min(textEdit.anchor, textEdit.focus),
      end: Math.max(textEdit.anchor, textEdit.focus),
    };
  }
  return { start: 0, end: textLength(node) };
}

/**
 * The runs `[start, end)` covers: each run overlapping it, or for an empty range the run holding
 * `start` (an empty node's one run).
 */
export function runsIn(node: TextNodeV8, start: number, end: number): readonly TextRun[] {
  const found: TextRun[] = [];
  let at = 0;
  for (const run of node.runs) {
    const next = at + run.text.length;
    const hit = start === end ? at <= start && start <= next : at < end && next > start;
    if (hit) found.push(run);
    if (hit && start === end) break;
    at = next;
  }
  return found;
}

/** The run style fields: family, size, colour, weight and the V-49 and V-70 toggles. */
export type RunStyle = Readonly<{
  family: Common<string>;
  size: Common<number>;
  color: Common<Paint>;
  /** V85-U1: the paint of each run, in order. */
  paints: readonly Paint[];
  /** V77-N3: the solid colour as `#rrggbb`, shared also where only the alpha differs. */
  hex: Common<string>;
  weight: Common<TextWeight>;
  bold: Common<boolean>;
  italic: Common<boolean>;
  underline: Common<boolean>;
  strikethrough: Common<boolean>;
  /** V115-U1: the case of the covered runs, `none` for as typed. */
  case: Common<TextCase>;
  /** V161-K6: the link of the covered runs, the empty text for none. */
  link: Common<string>;
}>;

/**
 * The run fields' values over the selected text nodes: the common family, size and colour of
 * the runs each node's `textRange` covers, or of the caret's run for a collapsed caret, where
 * the fields are disabled but still show it (M8-Q9 (a)).
 */
export function textRunStyle(
  texts: readonly TextNodeV8[],
  textEdit: TextSelectionLike | null,
): RunStyle {
  // V49-U1: a pending node's style, a caret's typing style, or a flag's value over the runs.
  const pending = textEdit?.pending?.style;
  const typing = texts.some((node) => node.id === textEdit?.id) ? textEdit?.typing : undefined;
  const runs = texts.flatMap((node) => {
    const range = textRange(node, textEdit) ?? { start: textEdit!.focus, end: textEdit!.focus };
    return runsIn(node, range.start, range.end);
  });
  // The style that decides for every run, or the typed text's fields over a run's.
  const styles: readonly TextTraits[] =
    pending === undefined ? runs.map((run) => ({ ...run, ...typing })) : [pending];
  // V70-E2: bold is a weight of 600 or more.
  const flag = (key: TextStyleKey) =>
    commonOf(styles, (style) =>
      key === 'bold' ? (style.weight ?? 400) >= 600 : style[key] === true,
    );
  return {
    family: commonOf(runs, (run) => run.family),
    size: commonOf(runs, (run) => run.size),
    color: commonOf(runs, (run) => run.color),
    paints: runs.map((run) => run.color),
    hex: commonOf(runs, (run) => (isSolid(run.color) ? colorHex(run.color) : '')),
    weight: commonOf(styles, (style) => style.weight ?? 400),
    bold: flag('bold'),
    italic: flag('italic'),
    underline: flag('underline'),
    strikethrough: flag('strikethrough'),
    case: commonOf(runs, (run) => run.case ?? 'none'),
    link: commonOf(runs, (run) => run.link ?? ''),
  };
}

/**
 * V161-R6: what the Letter spacing field works on: the text edit selection of one character or
 * more, else, also at a caret, the whole of each text. `value` is the effective letter spacing its
 * characters share, `size` their font size, and `range` the selection, or null for whole texts.
 */
export function letterSpacingScope(
  texts: readonly TextNodeV8[],
  textEdit: TextSelectionLike | null,
): Readonly<{
  value: Common<number>;
  size: Common<number>;
  range: Readonly<{ start: number; end: number }> | null;
}> {
  const selected =
    textEdit !== null &&
    textEdit.anchor !== textEdit.focus &&
    texts.some((node) => node.id === textEdit.id)
      ? textEdit
      : null;
  const runs = texts.flatMap((node) => {
    const { start, end } = textRange(node, selected)!;
    return runsIn(node, start, end).map((run) => ({
      size: run.size,
      letterSpacing: run.letterSpacing ?? node.letterSpacing,
    }));
  });
  return {
    value: commonOf(runs, (run) => run.letterSpacing),
    size: commonOf(runs, (run) => run.size),
    range:
      selected === null
        ? null
        : textRange(
            texts.find((node) => node.id === selected.id)!,
            selected,
          ),
  };
}

/**
 * V161-H5: what the Line height field shows of `texts`: px when each stores its line height in px,
 * else percent, and mixed when only some do. `size` is the first run's, by which the unit button
 * converts.
 */
export function lineHeightScope(
  texts: readonly TextNodeV8[],
): Readonly<{ unit: '%' | 'px'; value: Common<number>; size: number }> {
  const inPx = commonOf(texts, (node) => node.lineHeightPx !== undefined);
  const px = inPx.state === 'one' && inPx.value;
  return {
    unit: px ? 'px' : '%',
    value:
      inPx.state === 'mixed'
        ? inPx
        : commonOf(texts, (node) => (px ? node.lineHeightPx! : node.lineHeight)),
    size: texts[0]!.runs[0]!.size,
  };
}

/**
 * V161-K6: the address that a text typed in the Link field stands for, or null for none. An address
 * of one of the three kinds is taken as typed; any other scheme is refused, where `name:8080` is a
 * host with a port and no scheme; the rest is an email address with an `@` in it, else a web one.
 */
export function typedLink(typed: string): string | null {
  const text = typed.trim();
  let link = text;
  if (!/^(?:https?:\/\/|mailto:)/i.test(text)) {
    if (text === '' || text.startsWith('/')) return null;
    const scheme = /^([a-z][a-z0-9+-]*):(.*)$/is.exec(text);
    if (
      scheme !== null &&
      (/^(?:tel|sms)$/i.test(scheme[1]!) || !/^\d{1,5}(?:$|[/?#])/.test(scheme[2]!))
    ) {
      return null;
    }
    const [before] = text.split(/[?#]/, 1) as [string];
    link = `${before.includes('@') && !before.includes('/') ? 'mailto:' : 'https://'}${text}`;
  }
  return isTextLink(link) ? link : null;
}

/**
 * V70-U1, V112-U1: whether the paragraphs `toggleTextList` would touch are lists of kind `list`:
 * those of the text edit selection or caret, the pending text's, else those of `texts`, the
 * selected unlocked ones.
 */
export function textListState(
  texts: readonly TextNodeV8[],
  textEdit: TextEditState | null,
  list: TextListKind = 'bullet',
): Common<boolean> {
  const pending = textEdit?.pending;
  if (pending != null) return { state: 'one', value: pending.list === list };
  const entries = texts.flatMap((node) => {
    const edited = textEdit !== null && textEdit.id === node.id;
    const start = edited ? Math.min(textEdit.anchor, textEdit.focus) : 0;
    const end = edited ? Math.max(textEdit.anchor, textEdit.focus) : textLength(node);
    const text = node.runs.map((run) => run.text).join('');
    const first = text.slice(0, start).split('\n').length - 1;
    // A range that ends at a paragraph's first offset does not touch it (V70-E4).
    const last = first + text.slice(start, Math.max(start, end - 1)).split('\n').length - 1;
    return Array.from(
      { length: last - first + 1 },
      (_, index) => node.paragraphs?.[first + index]?.list === list,
    );
  });
  return commonOf(entries, (entry) => entry);
}

/** V49-U1: the letter on the button of each run flag, the same in every language, in their order. */
export const TEXT_FLAG_LETTERS: readonly (readonly [TextStyleKey, string])[] = [
  ['bold', 'B'],
  ['italic', 'I'],
  ['underline', 'U'],
  ['strikethrough', 'S'],
];

/** V70-U2: the weight menu's names, lightest first. */
export const TEXT_WEIGHT_NAMES: Readonly<Record<`${TextWeight}`, string>> = Object.freeze({
  100: 'Thin 100',
  200: 'Extra light 200',
  300: 'Light 300',
  400: 'Regular 400',
  500: 'Medium 500',
  600: 'Semibold 600',
  700: 'Bold 700',
  800: 'Extra bold 800',
  900: 'Black 900',
});

/** V115-U1: the letter cases, as typed being the absent field. */
export const TEXT_CASE_OPTIONS: readonly TextCase[] = ['none', 'upper', 'lower', 'title'];

/** The weights a menu offers, from 100 to 900. */
export const TEXT_WEIGHTS = Object.keys(TEXT_WEIGHT_NAMES) as (keyof typeof TEXT_WEIGHT_NAMES)[];

/** One run style edit over `range` as one `setTextStyle`. */
export function textStyleCommand(
  node: TextNodeV8,
  range: Readonly<{ start: number; end: number }>,
  style: TextStylePatch,
): Command {
  return { type: 'setTextStyle', id: node.id, start: range.start, end: range.end, style };
}

/** The text props `setTextProps` sets. */
export type TextProps = Readonly<
  Partial<
    Pick<TextNodeV8, 'sizing' | 'align' | 'letterSpacing' | 'lineHeight' | 'paragraphSpacing'> & {
      /** V161-H4: null, or a `lineHeight` alone, removes it. */
      lineHeightPx: number | null;
      verticalAlign: TextVerticalAlign;
      /** V115-U3. */
      truncate: boolean;
      /** V115-U3: null removes the limit. */
      maxLines: number | null;
    }
  >
>;

/** V115-U3: the common line limit as its field shows it: empty without one, null when mixed. */
export function maxLinesText(texts: readonly TextNodeV8[]): string | null {
  const common = commonOf(texts, (node) => node.maxLines ?? null);
  if (common.state !== 'one') return common.state === 'none' ? '' : null;
  return common.value === null ? '' : numberText(common.value);
}

/** One text prop edit as one `setTextProps`. */
export function textPropsCommand(node: TextNodeV8, props: TextProps): Command {
  return { type: 'setTextProps', id: node.id, ...props };
}

// M8-R5 symbols.

/** A property panel button: its label (its accessible name) and its one command. */
export type PropertyAction = Readonly<{
  label: string;
  command: Command;
  /** Select the command's result IDs after it succeeds (a new instance). */
  selectResult: boolean;
  /** Shown greyed: the command would be refused. */
  disabled?: boolean;
}>;

/** A "Reset text" button for one overridden text node of an instance. */
export type ResetTextAction = PropertyAction &
  Readonly<{
    /** The source text node's ID. */
    node: string;
    /** The source text node's name, or its ID when it is missing. */
    name: string;
  }>;

/** The symbol section of one selected node, or null for any other selection. */
export type SymbolSection =
  | Readonly<{ kind: 'source'; create: PropertyAction }>
  | Readonly<{ kind: 'instance'; detach: PropertyAction; resets: readonly ResetTextAction[] }>;

/**
 * M8-R5: for one selected source, "Create instance" (`createInstance`, the new instance then
 * selected, as the toolbar's `instance` does); for one selected instance, "Detach instance"
 * (`detachInstances` of it) and one "Reset text" (`clearInstanceText` with `node`) per text
 * override, in the override keys' order. Null for no, several or other selected nodes.
 */
export function symbolSection(
  document: DocumentV8,
  selection: readonly string[],
  messages: Messages = EN_MESSAGES,
): SymbolSection | null {
  if (selection.length !== 1) return null;
  const node = selectedNodes(document, selection)[0];
  if (node === undefined) return null;
  if (node.type === 'symbol') {
    return {
      kind: 'source',
      create: {
        label: messages['action.create-instance'],
        command: { type: 'createInstance', symbol: node.id },
        selectResult: true,
      },
    };
  }
  if (node.type !== 'instance') return null;
  return {
    kind: 'instance',
    detach: {
      label: messages['action.detach'],
      command: { type: 'detachInstances', ids: [node.id] },
      selectResult: false,
      // V175-L2: a frame cannot take its place in a boolean.
      ...(inBoolean(document, node.id) ? { disabled: true } : {}),
    },
    // A key inside nested instances that names nothing now is not shown (V122-K3).
    resets: Object.keys(node.textOverrides)
      .filter((source) => nestedLayer(document, node.id, source) !== null)
      .map((source) => ({
        label: messages['instance.resetText'],
        command: { type: 'clearInstanceText', id: node.id, node: source },
        selectResult: false,
        node: source,
        name: layerName(document, source),
      })),
  };
}

/**
 * Runs a property action's command, then on success selects its result IDs when it asks to (a
 * session command, so the document edit stays one undo step); returns the command's result.
 */
export function runPropertyAction(
  execute: (command: Command) => CommandResult,
  action: Omit<PropertyAction, 'label'>,
): CommandResult {
  const result = execute(action.command);
  if (result.ok && action.selectResult) execute({ type: 'setSelection', ids: result.ids });
  return result;
}

/**
 * A refused command's code and path as the panel shows it, or '' for a success; a refused boolean
 * shows its notice (E41-U3b), and so do a refused effect add past the limits (E41-U7), a refused
 * outline (V75-U2) and a component put into itself (V122-U1).
 */
export const refusalText = (result: CommandResult, messages: Messages = EN_MESSAGES): string =>
  result.ok
    ? ''
    : (booleanNotice(result, messages) ??
      componentNotice(result, messages) ??
      effectNotice(result, messages) ??
      outlineNotice(result, messages) ??
      `${result.code} ${result.path ?? ''}`.trimEnd());

/**
 * V-25 slice 5: the run colour a hex field, picker or swatch writes: `hex` with the shown run
 * colour's alpha, opaque when it is mixed, none or a gradient; null when `hex` is not `#rrggbb`.
 */
export function runColor(hex: string, shown: Common<Paint>): Color | null {
  return parseHex(hex, shown.state === 'one' && isSolid(shown.value) ? shown.value.a : 1);
}

/**
 * V-25 slice 5 (review r1): the `setTextStyle` a colour picker commits to the run range it was
 * opened on, so a later focus or caret move (closing Chrome's popup by a click outside it blurs
 * the picker and can end edit mode before the queued `change`) does not move the pick elsewhere.
 */
export function pickedColorCommand(
  target: Readonly<{ id: string; start: number; end: number; shown: Common<Paint> }>,
  hex: string,
): Command | null {
  const color = runColor(hex, target.shown);
  if (color === null) return null;
  return {
    type: 'setTextStyle',
    id: target.id,
    start: target.start,
    end: target.end,
    style: { color },
  };
}
