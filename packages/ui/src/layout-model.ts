import {
  crossAlignOf,
  type AutoLayout,
  type AutoLayoutPatch,
  type AxisSizing,
  type Command,
  type CommandResult,
  type DocumentV8,
  type LayoutLimits,
  type LayoutSizing,
  type NodeV8,
} from '@vector-studio/react';
import { parseNumber, type Common } from './appearance-model.js';
import { EN_MESSAGES, type MessageKey, type Messages } from './messages.js';

// V-34 U3 (docs/plans/viz-v34-auto-layout-contract.md, section 6): the property panel's "Auto
// layout" section and "Resizing" selects, and the context menu's add or remove item. Every edit
// is one `setLayout` over the selected nodes (one undo step); add and remove are
// `addAutoLayout` and `removeAutoLayout`.

type LayoutNode = NodeV8 & {
  autoLayout?: AutoLayout;
  layoutSizing?: LayoutSizing;
  layoutPosition?: 'absolute';
  layoutLimits?: LayoutLimits;
};

const FIXED: LayoutSizing = { horizontal: 'fixed', vertical: 'fixed' };

/** Whether `node` can have auto layout: a frame, or a component (V125-C1). */
const takesAutoLayout = (node: NodeV8): node is Extract<NodeV8, { type: 'frame' | 'symbol' }> =>
  node.type === 'frame' || node.type === 'symbol';

export const autoLayoutOf = (node: NodeV8 | undefined): AutoLayout | null =>
  node !== undefined && takesAutoLayout(node) ? (node.autoLayout ?? null) : null;

export const layoutSizingOf = (node: NodeV8): LayoutSizing =>
  (node as LayoutNode).layoutSizing ?? FIXED;

function parentOf(document: DocumentV8, node: NodeV8): NodeV8 | undefined {
  return Object.hasOwn(document.nodes, node.parent) ? document.nodes[node.parent] : undefined;
}

/** Whether `node` is a child of an auto-layout frame, absolute or not. */
function layoutChild(document: DocumentV8, node: NodeV8): boolean {
  return autoLayoutOf(parentOf(document, node)) !== null;
}

/** Whether auto layout places `node` in its parent: its X/Y are the layout's (V78-P1). */
export function inAutoLayout(document: DocumentV8, node: NodeV8): boolean {
  return layoutChild(document, node) && (node as LayoutNode).layoutPosition !== 'absolute';
}

/** Whether `node` is an absolute child of an auto-layout frame (V78-P1). */
export function isAbsoluteChild(document: DocumentV8, node: NodeV8): boolean {
  return layoutChild(document, node) && !inAutoLayout(document, node);
}

function commonOf<N, T>(values: readonly N[], read: (value: N) => T): Common<T> {
  let found: { value: T; text: string } | null = null;
  for (const value of values) {
    const next = read(value);
    const text = JSON.stringify(next);
    if (found === null) found = { value: next, text };
    else if (found.text !== text) return { state: 'mixed' };
  }
  return found === null ? { state: 'none' } : { state: 'one', value: found.value };
}

/** The "Auto layout" section's state for the selected frames and components, or null without. */
export type AutoLayoutSection = Readonly<{
  frames: readonly NodeV8[];
  /** The selected frames and components that have auto layout. */
  holders: readonly NodeV8[];
  direction: Common<AutoLayout['direction']>;
  gap: Common<number>;
  padding: readonly Common<number>[];
  primaryAlign: Common<AutoLayout['primaryAlign']>;
  /** The alignment in effect (V169-S1): `start` for a column that stores `baseline`. */
  counterAlign: Common<AutoLayout['counterAlign']>;
  /** V169-P1: the cross alignments to choose from, `baseline` only when every holder is a row. */
  counterAligns: readonly AutoLayout['counterAlign'][];
  /** V169-P2: whether the holders' own strokes take room, and whether the first layer is on top. */
  strokesInLayout: Common<boolean>;
  firstOnTop: Common<boolean>;
  /** V-78, section 5: whether the rows wrap, or null unless every holder is a row. */
  wrap: Common<boolean> | null;
  /** The space between lines, `gap` while unset, or null unless every holder wraps. */
  lineGap: Common<number> | null;
}>;

export function autoLayoutSection(nodes: readonly NodeV8[]): AutoLayoutSection | null {
  const frames = nodes.filter(takesAutoLayout);
  if (frames.length === 0) return null;
  const holders = frames.filter((node) => autoLayoutOf(node) !== null);
  const layouts = holders.map((node) => autoLayoutOf(node)!);
  const rows = layouts.length > 0 && layouts.every((l) => l.direction === 'horizontal');
  return {
    frames,
    holders,
    direction: commonOf(layouts, (l) => l.direction),
    gap: commonOf(layouts, (l) => l.gap),
    padding: [0, 1, 2, 3].map((i) => commonOf(layouts, (l) => l.padding[i]!)),
    primaryAlign: commonOf(layouts, (l) => l.primaryAlign),
    counterAlign: commonOf(layouts, crossAlignOf),
    counterAligns: rows ? ROW_COUNTER_ALIGNS : COUNTER_ALIGNS,
    strokesInLayout: commonOf(layouts, (l) => l.strokesInLayout === true),
    firstOnTop: commonOf(layouts, (l) => l.firstOnTop === true),
    wrap: rows ? commonOf(layouts, (l) => l.wrap === true) : null,
    lineGap:
      rows && layouts.every((l) => l.wrap === true)
        ? commonOf(layouts, (l) => l.counterGap ?? l.gap)
        : null,
  };
}

export const PRIMARY_ALIGNS: readonly AutoLayout['primaryAlign'][] = Object.freeze([
  'start',
  'center',
  'end',
  'spaceBetween',
]);
const COUNTER_ALIGNS: readonly AutoLayout['counterAlign'][] = Object.freeze([
  'start',
  'center',
  'end',
]);
export const ROW_COUNTER_ALIGNS: readonly AutoLayout['counterAlign'][] = Object.freeze([
  ...COUNTER_ALIGNS,
  'baseline',
]);
export const PADDING_SIDES = Object.freeze(['top', 'right', 'bottom', 'left'] as const);
/** `setLayout` of an auto layout patch on the frames that have it. */
export function layoutPatchCommand(section: AutoLayoutSection, patch: AutoLayoutPatch): Command {
  return { type: 'setLayout', ids: section.holders.map((n) => n.id), autoLayout: patch };
}

/** A press of one of the two buttons (V169-P2): off when it is on for every holder, else on. */
export function layoutSwitchCommand(
  section: AutoLayoutSection,
  key: 'strokesInLayout' | 'firstOnTop',
): Command {
  const value = section[key];
  return layoutPatchCommand(section, { [key]: !(value.state === 'one' && value.value) });
}

/** A gap edit, or null when the text is not a number (the model checks the range). */
export function gapCommand(section: AutoLayoutSection, text: string): Command | null {
  const value = parseNumber(text);
  return value === null ? null : layoutPatchCommand(section, { gap: value });
}

/** A line gap edit (V-78); an empty text makes it follow the gap, null when not a number. */
export function lineGapCommand(section: AutoLayoutSection, text: string): Command | null {
  if (text.trim() === '') return layoutPatchCommand(section, { counterGap: null });
  const value = parseNumber(text);
  return value === null ? null : layoutPatchCommand(section, { counterGap: value });
}

/**
 * A padding edit of one side: each holder keeps its other sides. Holders that differ get one
 * command each would be several steps, so the command patches the side per holder through one
 * `setLayout` only when they share the other sides; otherwise null (the field is "mixed").
 */
export function paddingCommand(
  section: AutoLayoutSection,
  side: number,
  text: string,
): Command | null {
  const value = parseNumber(text);
  if (value === null) return null;
  const padding = section.padding.map((common) => (common.state === 'one' ? common.value : null));
  if (padding.some((entry, i) => i !== side && entry === null)) return null;
  const next = padding.map((entry, i) => (i === side ? value : entry!)) as [
    number,
    number,
    number,
    number,
  ];
  return layoutPatchCommand(section, { padding: next });
}

type AxisKey = 'horizontal' | 'vertical';

/**
 * Whether `node` can hug on `axis`: a node with auto layout, or an instance whose component has it
 * and hugs there (V125-H1).
 */
function canHug(document: DocumentV8, node: NodeV8, axis: AxisKey): boolean {
  if (node.type !== 'instance') return autoLayoutOf(node) !== null;
  const source = Object.hasOwn(document.nodes, node.symbol)
    ? document.nodes[node.symbol]
    : undefined;
  return (
    source !== undefined && autoLayoutOf(source) !== null && layoutSizingOf(source)[axis] === 'hug'
  );
}

/** The sizing `node` acts by on `axis`: a `hug` that is not in effect acts as fixed (V125-S2). */
function sizingOn(document: DocumentV8, node: NodeV8, axis: AxisKey): AxisSizing {
  const own = layoutSizingOf(node)[axis];
  return own === 'hug' && !canHug(document, node, axis) ? 'fixed' : own;
}

/**
 * The sizing choices a node offers on an axis: Hug for auto-layout frames and for instances of
 * components that hug, Fill for children.
 */
export type SizingChoice = Readonly<{ value: AxisSizing; enabled: boolean }>;

/** Whether auto layout takes `node` as a group: its frame fits its children (V129-S1). */
export const isGroupLike = (
  node: NodeV8 | undefined,
): node is Extract<NodeV8, { type: 'group' | 'maskGroup' | 'boolean' }> =>
  node?.type === 'group' || node?.type === 'maskGroup' || node?.type === 'boolean';

/** Whether `node` counts as fixed under fill (section 3.3): group, rotated, zero-size path. */
function fillDisabled(node: NodeV8, axis: 'horizontal' | 'vertical'): boolean {
  if (isGroupLike(node)) return true;
  if (node.rotation !== 0 && node.rotation !== Math.PI) return true;
  const size = axis === 'horizontal' ? node.frame.width : node.frame.height;
  return (node.type === 'path' || node.type === 'line' || node.type === 'custom') && size === 0;
}

/** The "Resizing" section: per axis, the common value and the choices; null when only Fixed. */
export type ResizingSection = Readonly<{
  nodes: readonly NodeV8[];
  horizontal: Readonly<{ value: Common<AxisSizing>; choices: readonly SizingChoice[] }>;
  vertical: Readonly<{ value: Common<AxisSizing>; choices: readonly SizingChoice[] }>;
}>;

export function resizingSection(
  document: DocumentV8,
  nodes: readonly NodeV8[],
): ResizingSection | null {
  const hug = {
    horizontal: nodes.every((node) => canHug(document, node, 'horizontal')),
    vertical: nodes.every((node) => canHug(document, node, 'vertical')),
  };
  const fill = nodes.every((node) => inAutoLayout(document, node));
  if (!hug.horizontal && !hug.vertical && !fill) return null;
  const axis = (key: 'horizontal' | 'vertical') => {
    const choices: SizingChoice[] = [{ value: 'fixed', enabled: true }];
    if (hug[key]) choices.push({ value: 'hug', enabled: true });
    if (fill) {
      choices.push({ value: 'fill', enabled: !nodes.some((node) => fillDisabled(node, key)) });
    }
    return { value: commonOf(nodes, (node) => sizingOn(document, node, key)), choices };
  };
  return { nodes, horizontal: axis('horizontal'), vertical: axis('vertical') };
}

export type Placement = 'auto' | 'absolute';

/** The "Placement" select's value (V-78, section 5), or null unless all are layout children. */
export function placementOf(
  document: DocumentV8,
  nodes: readonly NodeV8[],
): Common<Placement> | null {
  if (nodes.length === 0 || !nodes.every((node) => layoutChild(document, node))) return null;
  return commonOf(nodes, (node) => (inAutoLayout(document, node) ? 'auto' : 'absolute'));
}

export function placementCommand(nodes: readonly NodeV8[], value: Placement): Command {
  return { type: 'setLayout', ids: nodes.map((n) => n.id), layoutPosition: value };
}

export function sizingCommand(
  nodes: readonly NodeV8[],
  axis: 'horizontal' | 'vertical',
  value: AxisSizing,
): Command {
  return { type: 'setLayout', ids: nodes.map((n) => n.id), layoutSizing: { [axis]: value } };
}

/** The size limit fields of the "Resizing" section (V-78, section 5), in their order. */
export const LIMITS = Object.freeze([
  { key: 'minWidth', axis: 'horizontal', label: 'sizing.minWidth' },
  { key: 'maxWidth', axis: 'horizontal', label: 'sizing.maxWidth' },
  { key: 'minHeight', axis: 'vertical', label: 'sizing.minHeight' },
  { key: 'maxHeight', axis: 'vertical', label: 'sizing.maxHeight' },
] as const satisfies readonly Readonly<{ key: string; axis: string; label: MessageKey }>[]);

export type LimitKey = (typeof LIMITS)[number]['key'];

/** One limit field: the common limit, null for none, and whether it can be edited now. */
export type LimitField = Readonly<{
  key: LimitKey;
  label: string;
  value: Common<number | null>;
  enabled: boolean;
}>;

/** Whether the limits of `node`, a frame with auto layout or a child of one, hold on `axis`. */
function limitsHold(document: DocumentV8, node: NodeV8, axis: 'horizontal' | 'vertical'): boolean {
  if (autoLayoutOf(node) !== null) return true;
  // V125-H1: the component's limits hold in the content size.
  if (node.type === 'instance' && sizingOn(document, node, axis) === 'hug') return false;
  if (fillDisabled(node, axis)) return false;
  if (node.type !== 'text' || node.sizing === 'fixed') return true;
  if (node.sizing === 'autoHeight' && axis === 'horizontal') return true;
  // A text that sizes itself takes its limits only where it fills the axis.
  const parent = parentOf(document, node)!;
  const layout = autoLayoutOf(parent)!;
  const wraps = layout.wrap === true && layout.direction === 'horizontal';
  const inert = layoutSizingOf(parent)[axis] === 'hug' && !(wraps && axis === 'vertical');
  return layoutSizingOf(node)[axis] === 'fill' && !inert;
}

/** The limit fields, or null unless every node is an auto-layout frame or laid out by one. */
export function limitFields(
  document: DocumentV8,
  nodes: readonly NodeV8[],
  messages: Messages = EN_MESSAGES,
): readonly LimitField[] | null {
  const offered = (node: NodeV8) =>
    autoLayoutOf(node) !== null || (inAutoLayout(document, node) && !isGroupLike(node));
  if (nodes.length === 0 || !nodes.every(offered)) return null;
  return LIMITS.map(({ key, axis, label }) => ({
    key,
    label: messages[label],
    value: commonOf(nodes, (node) => (node as LayoutNode).layoutLimits?.[key] ?? null),
    enabled: nodes.every((node) => limitsHold(document, node, axis)),
  }));
}

/** A limit edit; an empty text removes the limit, null when not a number. */
export function limitCommand(
  nodes: readonly NodeV8[],
  key: LimitKey,
  text: string,
): Command | null {
  const value = text.trim() === '' ? null : parseNumber(text);
  if (value === null && text.trim() !== '') return null;
  return { type: 'setLayout', ids: nodes.map((n) => n.id), layoutLimits: { [key]: value } };
}

/** The context menu's auto layout item: remove when a selected frame has it, else add. */
export function autoLayoutMenuAction(
  nodes: readonly (NodeV8 | undefined)[],
  messages: Messages = EN_MESSAGES,
): Readonly<{ kind: 'add' | 'remove'; label: string; action: string }> {
  return nodes.some((node) => autoLayoutOf(node) !== null)
    ? { kind: 'remove', label: messages['menu.removeAutoLayout'], action: 'removeAutoLayout' }
    : { kind: 'add', label: messages['menu.addAutoLayout'], action: 'addAutoLayout' };
}

/** `addAutoLayout`, then the selection of a wrapping frame (section 5, rule 2). */
export function runAddAutoLayout(
  execute: (command: Command) => CommandResult,
  ids: readonly string[],
): CommandResult {
  const result = execute({ type: 'addAutoLayout', ids });
  if (result.ok && result.ids.length > 0) execute({ type: 'setSelection', ids: result.ids });
  return result;
}
