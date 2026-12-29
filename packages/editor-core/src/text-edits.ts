import {
  isLetterSpacing,
  isTextCase,
  isTextLink,
  isTextWeight,
  mapRuns,
  TEXT_FLAGS,
  validateNode,
  withoutLetterSpacing,
  type DocumentV8,
  type TextNodeV8,
  type TextListLevel,
  type TextParagraph,
} from '@vector-studio/model';
import { layoutSizingOf } from './auto-layout.js';
import { Draft, fail, withSizing, type Failure } from './draft.js';
import { nodeOf, success, uniqueIds, type EditContext, type EditResult } from './edit-support.js';
import {
  isAuto,
  MIN_AUTHORED_TEXT_SIZE,
  refitFrame,
  replaceParagraphs,
  replaceText,
  restyleText,
  splitsPair,
  LIST_LEVELS,
  touchedParagraphs,
  nodeText,
} from './text.js';
import { nodePath } from './tree.js';
import type { DocumentCommand, TextStylePatch } from './types.js';

// The text commands of the MVP M6a contract, section 6.1, except `createText`, which creation
// owns (`edits.ts`). Checks run in the section 6.1 order: the command's shape
// (`editor.invalid-command` at the field), `editor.unknown-node`, `editor.not-a-text-node`, the
// offsets (`editor.invalid-text-range`), the model's rules on the result (at the node's paths),
// the authored size floor, then `editor.no-text-layout`; the structural rules follow in
// `success`. A node in an auto mode is refit with the growth anchor by `Draft.finish`.

type Finish = (draft: Draft) => DocumentV8 | Failure;
type TextCommand<T extends DocumentCommand['type']> = Extract<DocumentCommand, { type: T }>;

const STYLE_KEYS: readonly string[] = [
  'family',
  'size',
  'color',
  'weight',
  ...TEXT_FLAGS,
  'case',
  'link',
  'letterSpacing',
];
const PROP_KEYS = [
  'sizing',
  'align',
  'letterSpacing',
  'lineHeight',
  'lineHeightPx',
  'verticalAlign',
  'paragraphSpacing',
  'truncate',
  'maxLines',
] as const;

/** `id` names a text node: `editor.unknown-node`, then `editor.not-a-text-node` at `path`. */
function textNodeOf(document: DocumentV8, id: string, path: string): TextNodeV8 | Failure {
  const node = nodeOf(document, id);
  if (node === undefined) return fail('editor.unknown-node');
  if (node.type !== 'text') return fail('editor.not-a-text-node', path);
  return node;
}

/**
 * The offsets of a range: integers with `0 ≤ start ≤ end ≤ length`, neither between the two
 * halves of a surrogate pair (M6a-Q17 (a)); `editor.invalid-text-range` at `/start` or `/end`.
 */
export function rangeFailure(node: TextNodeV8, start: number, end: number): Failure | null {
  const text = nodeText(node.runs);
  if (!Number.isInteger(start) || start < 0 || start > text.length || splitsPair(text, start)) {
    return fail('editor.invalid-text-range', '/start');
  }
  if (!Number.isInteger(end) || end < start || end > text.length || splitsPair(text, end)) {
    return fail('editor.invalid-text-range', '/end');
  }
  return null;
}

/** The model's rules on the edited node, at its paths, as `setNodeProps` reports them. */
function validated(candidate: TextNodeV8): TextNodeV8 | Failure {
  const result = validateNode(candidate);
  if (!result.ok) return fail(result.code, nodePath(candidate.id, result.path));
  return result.node as TextNodeV8;
}

/** Commits the edited node, marked for the refit when it is in an auto mode. */
function written(
  document: DocumentV8,
  node: TextNodeV8,
  context: EditContext,
  finish: Finish,
): EditResult {
  if (isAuto(node) && context.layout === undefined) return fail('editor.no-text-layout');
  const draft = new Draft(document);
  draft.setChecked(node, true);
  draft.markTextRefit(node.id);
  return success(finish(draft), draft, []);
}

function isFailure(value: object): value is Failure {
  return 'ok' in value;
}

const BAD_LINK = fail('editor.invalid-command', '/style/link');

/**
 * V161-K3: the failure of a command whose `runs`, not yet checked, hold a link that is no address,
 * or null.
 */
export function runLinkFailure(runs: unknown): Failure | null {
  if (!Array.isArray(runs)) return null;
  const index = (runs as readonly unknown[]).findIndex(
    (run) =>
      typeof run === 'object' &&
      run !== null &&
      Object.hasOwn(run, 'link') &&
      !isTextLink((run as { link: unknown }).link),
  );
  return index < 0 ? null : fail('editor.invalid-command', `/runs/${index}/link`);
}

/** V161-K3: whether `style` gives a link to a text without characters. */
const linksNothing = (node: TextNodeV8, style: TextStylePatch): boolean =>
  typeof style.link === 'string' && nodeText(node.runs) === '';

/** The given fields of a partial run style: a non-empty object of known keys (section 6.1). */
function givenStyle(style: unknown): TextStylePatch | Failure {
  if (typeof style !== 'object' || style === null || Array.isArray(style)) {
    return fail('editor.invalid-command', '/style');
  }
  const keys = Object.keys(style);
  if (keys.length === 0) return fail('editor.invalid-command', '/style');
  for (const key of keys) {
    if (!STYLE_KEYS.includes(key)) return fail('editor.invalid-command', `/style/${key}`);
    // Checked here: building a run drops a flag that is not `true` (V49-S1, V70-E1).
    const value = (style as Record<string, unknown>)[key];
    if ((TEXT_FLAGS as readonly string[]).includes(key) && typeof value !== 'boolean') {
      return fail('editor.invalid-command', `/style/${key}`);
    }
    if (key === 'weight' && !isTextWeight(value)) {
      return fail('editor.invalid-command', '/style/weight');
    }
    // V115-E1.
    if (key === 'case' && !isTextCase(value)) {
      return fail('editor.invalid-command', '/style/case');
    }
    // V161-K3.
    if (key === 'link' && value !== null && !isTextLink(value)) return BAD_LINK;
    // V161-R5.
    if (key === 'letterSpacing' && value !== null && !isLetterSpacing(value)) {
      return fail('editor.invalid-command', '/style/letterSpacing');
    }
  }
  // A plain copy; the model's rules judge the other values.
  return Object.fromEntries(keys.map((key) => [key, (style as Record<string, unknown>)[key]]));
}

/** The authored size floor (M6a-Q19), after the model's rules. */
function sizeFloorFailure(style: TextStylePatch): Failure | null {
  return style.size !== undefined && style.size < MIN_AUTHORED_TEXT_SIZE
    ? fail('editor.invalid-command', '/style/size')
    : null;
}

/** `setText` (section 6.1), with V49-E1's optional `style` over the inserted text. */
export function setText(
  document: DocumentV8,
  command: TextCommand<'setText'>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { id, start, end, text, style } = command as Record<string, unknown>;
  if (typeof id !== 'string') return fail('editor.invalid-command', '/id');
  if (typeof start !== 'number') return fail('editor.invalid-command', '/start');
  if (typeof end !== 'number') return fail('editor.invalid-command', '/end');
  if (typeof text !== 'string') return fail('editor.invalid-command', '/text');
  const over = style === undefined ? {} : givenStyle(style);
  if (isFailure(over)) return over;
  const node = textNodeOf(document, id, '/id');
  if (isFailure(node)) return node;
  const range = rangeFailure(node, start, end);
  if (range !== null) return range;
  if (text.length === 0 && style !== undefined) {
    // V49-E1: checked against the node, and otherwise ignored.
    if (linksNothing(node, over)) return BAD_LINK;
    // Checked already, and a null is no value of a run.
    const { link: _link, letterSpacing: _spacing, ...fields } = over;
    void [_link, _spacing];
    const probe = validated({ ...node, runs: [{ ...node.runs[0]!, ...fields }] });
    if (isFailure(probe)) return probe;
  }
  const next = validated({
    ...node,
    runs: replaceText(node.runs, start, end, text, text.length === 0 ? {} : over),
    // V70-E6.
    ...(node.paragraphs === undefined
      ? {}
      : {
          paragraphs: replaceParagraphs(node.paragraphs, nodeText(node.runs), start, end, text),
        }),
  });
  if (isFailure(next)) return next;
  const small = sizeFloorFailure(over);
  if (small !== null) return small;
  return written(document, next, context, finish);
}

/** `node` with `letterSpacing` for all of its text (V161-R5). */
function withLetterSpacing(node: TextNodeV8, letterSpacing: number): TextNodeV8 {
  return { ...node, letterSpacing, runs: mapRuns(node.runs, withoutLetterSpacing) };
}

/** V161-R5: one letter spacing that every run of `node` holds becomes the node's. */
function sharedSpacing(node: TextNodeV8): TextNodeV8 {
  const { letterSpacing } = node.runs[0]!;
  return letterSpacing !== undefined &&
    node.runs.every((run) => run.letterSpacing === letterSpacing)
    ? withLetterSpacing(node, letterSpacing)
    : node;
}

/** `setTextStyle` (section 6.1). */
export function setTextStyle(
  document: DocumentV8,
  command: TextCommand<'setTextStyle'>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { id, start, end, style } = command as Record<string, unknown>;
  if (typeof id !== 'string') return fail('editor.invalid-command', '/id');
  if (typeof start !== 'number') return fail('editor.invalid-command', '/start');
  if (typeof end !== 'number') return fail('editor.invalid-command', '/end');
  const given = givenStyle(style);
  if (isFailure(given)) return given;
  const node = textNodeOf(document, id, '/id');
  if (isFailure(node)) return node;
  const range = rangeFailure(node, start, end);
  if (range !== null) return range;
  // A non-empty range, or `0, 0` on an empty node.
  if (start === end && nodeText(node.runs).length > 0) {
    return fail('editor.invalid-text-range', '/end');
  }
  if (linksNothing(node, given)) return BAD_LINK;
  const restyled = { ...node, runs: restyleText(node.runs, start, end, given) };
  const next = validated(given.letterSpacing === undefined ? restyled : sharedSpacing(restyled));
  if (isFailure(next)) return next;
  const small = sizeFloorFailure(given);
  if (small !== null) return small;
  return written(document, next, context, finish);
}

/** `setTextList` (V70-E4): the list of the paragraphs a range touches; no step without a change. */
export function setTextList(
  document: DocumentV8,
  command: TextCommand<'setTextList'>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { id, start, end, list } = command as Record<string, unknown>;
  if (typeof id !== 'string') return fail('editor.invalid-command', '/id');
  if (typeof start !== 'number') return fail('editor.invalid-command', '/start');
  if (typeof end !== 'number') return fail('editor.invalid-command', '/end');
  if (list !== 'bullet' && list !== 'number' && list !== null) {
    return fail('editor.invalid-command', '/list');
  }
  const node = textNodeOf(document, id, '/id');
  if (isFailure(node)) return node;
  const range = rangeFailure(node, start, end);
  if (range !== null) return range;
  const text = nodeText(node.runs);
  const { first, last } = touchedParagraphs(text, start, end);
  const before = node.paragraphs ?? text.split('\n').map((): TextParagraph => ({}));
  const value = list ?? undefined;
  if (before.slice(first, last + 1).every((paragraph) => paragraph.list === value)) {
    return { ok: true, document, touched: [], created: [] };
  }
  // V112-E1: a paragraph that is a list already keeps its level.
  const paragraphs = before.map((paragraph, index): TextParagraph =>
    index < first || index > last
      ? paragraph
      : list === null
        ? {}
        : paragraph.level === undefined
          ? { list }
          : { list, level: paragraph.level },
  );
  const next = validated({ ...node, paragraphs });
  if (isFailure(next)) return next;
  return written(document, next, context, finish);
}

/** `indentTextList` (V112-E2): the level of the list paragraphs a range touches. */
export function indentTextList(
  document: DocumentV8,
  command: TextCommand<'indentTextList'>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const { id, start, end, by } = command as Record<string, unknown>;
  if (typeof id !== 'string') return fail('editor.invalid-command', '/id');
  if (typeof start !== 'number') return fail('editor.invalid-command', '/start');
  if (typeof end !== 'number') return fail('editor.invalid-command', '/end');
  if (by !== 1 && by !== -1) return fail('editor.invalid-command', '/by');
  const node = textNodeOf(document, id, '/id');
  if (isFailure(node)) return node;
  const range = rangeFailure(node, start, end);
  if (range !== null) return range;
  const { first, last } = touchedParagraphs(nodeText(node.runs), start, end);
  let changed = false;
  const paragraphs = (node.paragraphs ?? []).map((paragraph, index): TextParagraph => {
    const { list, level = 1 } = paragraph;
    const moved = Math.min(LIST_LEVELS, Math.max(1, level + by));
    if (index < first || index > last || list === undefined || moved === level) return paragraph;
    changed = true;
    return moved === 1 ? { list } : { list, level: moved as TextListLevel };
  });
  if (!changed) return { ok: true, document, touched: [], created: [] };
  const next = validated({ ...node, paragraphs });
  if (isFailure(next)) return next;
  return written(document, next, context, finish);
}

/** `setTextProps` (section 6.1): at least one prop; `autoWidth` takes its width from the layout. */
export function setTextProps(
  document: DocumentV8,
  command: TextCommand<'setTextProps'>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const raw = command as Record<string, unknown>;
  if (typeof raw.id !== 'string') return fail('editor.invalid-command', '/id');
  const props = Object.fromEntries(
    PROP_KEYS.filter((key) => raw[key] !== undefined).map((key) => [key, raw[key]]),
  );
  if (Object.keys(props).length === 0) return fail('editor.invalid-command');
  const node = textNodeOf(document, raw.id, '/id');
  if (isFailure(node)) return node;
  // V115-E6: `truncate: false` removes both keys, then `maxLines` is set, or removed by null.
  const { truncate, maxLines, lineHeightPx, ...plain } = props;
  const merged: Record<string, unknown> = { ...node, ...plain };
  if (truncate === false) {
    delete merged.truncate;
    delete merged.maxLines;
  } else if (truncate !== undefined) merged.truncate = truncate;
  if (maxLines === null) delete merged.maxLines;
  else if (maxLines !== undefined) merged.maxLines = maxLines;
  // V161-H4: a multiple given alone takes the place of a height in page units, as null does.
  if (lineHeightPx === null || plain.lineHeight !== undefined) delete merged.lineHeightPx;
  if (lineHeightPx !== undefined && lineHeightPx !== null) merged.lineHeightPx = lineHeightPx;
  // V161-R5: the whole text takes the value, so no run keeps one of its own.
  if (plain.letterSpacing !== undefined) merged.runs = mapRuns(node.runs, withoutLetterSpacing);
  const next = validated(withTextSizing(merged as TextNodeV8, node));
  if (isFailure(next)) return next;
  return written(document, next, context, finish);
}

/**
 * V-34 section 4.2: a text whose sizing becomes automatic gives up `fill` on the axes it now sizes
 * itself, so the layout pass does not undo the change. `autoWidth` sizes both axes, `autoHeight`
 * the vertical one.
 */
function withTextSizing(next: TextNodeV8, before: TextNodeV8): TextNodeV8 {
  if (next.sizing === before.sizing || next.sizing === 'fixed') return next;
  const sizing = layoutSizingOf(next);
  const horizontal =
    next.sizing === 'autoWidth' && sizing.horizontal === 'fill' ? 'fixed' : sizing.horizontal;
  const vertical = sizing.vertical === 'fill' ? 'fixed' : sizing.vertical;
  if (horizontal === sizing.horizontal && vertical === sizing.vertical) return next;
  return withSizing(next, { horizontal, vertical }) as TextNodeV8;
}

/**
 * `refitText` (section 6.1): the auto dimensions of the listed text nodes, by default every text
 * node of the document, refit as one step; a node whose frame does not change is skipped, and
 * with no change the document itself is returned, which the editor records as no step.
 */
export function refitText(
  document: DocumentV8,
  command: TextCommand<'refitText'>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const raw: unknown = command.ids;
  let ids: readonly string[];
  if (raw === undefined) {
    ids = Object.keys(document.nodes).filter((id) => document.nodes[id]!.type === 'text');
  } else {
    const listed = uniqueIds(raw);
    if (listed === null) return fail('editor.invalid-command', '/ids');
    ids = listed;
  }
  if (ids.some((id) => nodeOf(document, id) === undefined)) return fail('editor.unknown-node');
  const nodes: TextNodeV8[] = [];
  for (const [k, id] of ids.entries()) {
    const node = textNodeOf(document, id, `/ids/${k}`);
    if (isFailure(node)) return node;
    nodes.push(node);
  }
  const auto = nodes.filter(isAuto);
  const unchanged: EditResult = { ok: true, document, touched: [], created: [] };
  if (auto.length === 0) return unchanged;
  const layout = context.layout;
  if (layout === undefined) return fail('editor.no-text-layout');
  const draft = new Draft(document);
  for (const node of auto) {
    const frame = refitFrame(node, layout(node));
    if (frame !== node.frame) draft.set({ ...node, frame });
  }
  if (draft.touched.size === 0) return unchanged;
  return success(finish(draft), draft, []);
}
