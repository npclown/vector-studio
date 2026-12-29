import {
  splitOverridePath,
  validateNode,
  type DocumentV8,
  type InstanceNodeV8,
  type NodeV8,
  type TextNodeV8,
} from '@vector-studio/model';
import { definitionsOf } from './component-properties.js';
import { Draft, fail, type Failure } from './draft.js';
import { success, type EditContext, type EditResult } from './edit-support.js';
import {
  layerAt,
  nodesOf,
  shownSource,
  valuesAt,
  withValuesAt,
  type NodeAt,
} from './override-paths.js';
import { normalizeInputText } from './text-input.js';
import { isAuto, nodeText, replaceParagraphs, replaceRanges, type TextRange } from './text.js';
import { nodePath } from './tree.js';
import type { DocumentCommand, TextMatch } from './types.js';

// V-154 contract (docs/plans/viz-v154-find-replace-text-contract.md), sections 2 and 3: the
// `findText` query and the `replaceText` command.

type Finish = (draft: Draft) => DocumentV8 | Failure;

/** The part of a match that names where its words are stored (V154-S1). */
type Place = Pick<TextMatch, 'id' | 'layer' | 'property'>;

const samePlace = (a: Place, b: Place): boolean =>
  a.id === b.id &&
  a.layer === b.layer &&
  a.property?.id === b.property?.id &&
  a.property?.nested === b.property?.nested;

/** V154-S2: `find` as a pattern; the `u` flag keeps surrogate pairs whole. */
function patternOf(find: string, matchCase: boolean): RegExp {
  return new RegExp(find.replace(/[\\^$.*+?()[\]{}|/]/gu, '\\$&'), matchCase ? 'gu' : 'giu');
}

/** The texts that `instance` stores and shows (V154-S1), in V154-S3's order. */
function storedTexts(
  nodeAt: NodeAt,
  instance: InstanceNodeV8,
): (Omit<Place, 'id'> & { text: string })[] {
  const out: (Omit<Place, 'id'> & { text: string })[] = [];
  for (const [layer, { runs }] of Object.entries(instance.textOverrides)) {
    if (layerAt(nodeAt, instance, splitOverridePath(layer))?.node.type === 'text') {
      out.push({ layer, text: nodeText(runs) });
    }
  }
  for (const nested of [undefined, ...Object.keys(instance.overrides ?? {})]) {
    const at = nested === undefined ? [] : splitOverridePath(nested);
    const values = valuesAt(instance, at);
    if (values === undefined) continue;
    const source = shownSource(nodeAt, instance, at);
    if (source === null) continue;
    const definitions = definitionsOf(nodeAt, source);
    for (const [id, text] of Object.entries(values)) {
      if (typeof text !== 'string') continue;
      if (!definitions.some((entry) => entry.id === id && entry.type === 'text')) continue;
      out.push({ property: nested === undefined ? { id } : { id, nested }, text });
    }
  }
  return out;
}

/** Every match of the normalized `find` on `page`, or on every page (V154-E1). */
function matchesOf(
  document: DocumentV8,
  find: string,
  matchCase: boolean,
  page: string | undefined,
): TextMatch[] {
  const matches: TextMatch[] = [];
  if (find === '') return matches;
  const pattern = patternOf(find, matchCase);
  const nodeAt = nodesOf(document);
  const add = (place: Omit<TextMatch, 'text' | 'start' | 'end'>, text: string) => {
    for (const { index, 0: found } of text.matchAll(pattern)) {
      matches.push({ ...place, text, start: index, end: index + found.length });
    }
  };
  const visit = (id: string, on: string, hiddenAbove: boolean, lockedAbove: boolean) => {
    const node = document.nodes[id];
    if (node === undefined) return;
    const hidden = hiddenAbove || !node.visible;
    const locked = lockedAbove || node.locked === true;
    if (node.type === 'text') {
      const blocked = locked
        ? 'locked'
        : node.bindings?.characters !== undefined
          ? 'variable'
          : null;
      add({ page: on, id, hidden, blocked }, nodeText(node.runs));
    } else if (node.type === 'instance') {
      const blocked = locked ? 'locked' : null;
      for (const { text, ...place } of storedTexts(nodeAt, node)) {
        add({ page: on, id, ...place, hidden, blocked }, text);
      }
    } else if ('children' in node) {
      // The layer list's order: the topmost child first.
      for (const child of [...node.children].reverse()) visit(child, on, hidden, locked);
    }
  };
  for (const { id, children } of document.pages) {
    if (page !== undefined && id !== page) continue;
    for (const child of [...children].reverse()) visit(child, id, false, false);
  }
  return matches;
}

/** V154-E1: the `findText` query; `[]` for a wrong argument or an unknown page. */
export function findText(
  document: DocumentV8,
  query: Readonly<{ find: unknown; matchCase?: unknown; page?: unknown }>,
): TextMatch[] {
  const { find, matchCase, page } = query;
  if (typeof find !== 'string') return [];
  if (matchCase !== undefined && typeof matchCase !== 'boolean') return [];
  if (page !== undefined && typeof page !== 'string') return [];
  return matchesOf(document, normalizeInputText(find), matchCase === true, page);
}

/** Whether `match` names a match: the fields of `TextMatch` that `replaceText` reads. */
function isMatchName(match: unknown): match is Place & Readonly<{ start: number }> {
  if (typeof match !== 'object' || match === null) return false;
  const { id, layer, property, start } = match as Record<string, unknown>;
  if (typeof id !== 'string' || typeof start !== 'number') return false;
  if (layer !== undefined && typeof layer !== 'string') return false;
  if (property === undefined) return true;
  if (typeof property !== 'object' || property === null) return false;
  const { id: name, nested } = property as Record<string, unknown>;
  return typeof name === 'string' && (nested === undefined || typeof nested === 'string');
}

/** The text layer `node` with `ranges` replaced (V154-E3). */
function replacedText(node: TextNodeV8, ranges: readonly TextRange[], text: string): TextNodeV8 {
  const next = { ...node, runs: replaceRanges(node.runs, ranges, text) };
  if (node.paragraphs === undefined) return next;
  let { paragraphs } = node;
  let before = nodeText(node.runs);
  // From the last one, so the offsets of the others stay.
  for (const { start, end } of [...ranges].reverse()) {
    paragraphs = replaceParagraphs(paragraphs, before, start, end, text);
    before = before.slice(0, start) + text + before.slice(end);
  }
  return { ...next, paragraphs };
}

/** `instance` with `ranges` of the text it stores at `place` replaced (V154-E3). */
function replacedStored(
  instance: InstanceNodeV8,
  { layer, property }: Place,
  ranges: readonly TextRange[],
  text: string,
): InstanceNodeV8 {
  if (layer !== undefined) {
    const { runs } = instance.textOverrides[layer]!;
    const entries = Object.entries(instance.textOverrides).map(
      ([key, value]) =>
        [key, key === layer ? { runs: replaceRanges(runs, ranges, text) } : value] as const,
    );
    return { ...instance, textOverrides: Object.fromEntries(entries) };
  }
  const { id, nested } = property!;
  const at = nested === undefined ? [] : splitOverridePath(nested);
  const values = Object.entries(valuesAt(instance, at)!).map(([key, value]) => {
    if (key !== id) return [key, value] as const;
    let next = value as string;
    for (const { start, end } of [...ranges].reverse()) {
      next = next.slice(0, start) + text + next.slice(end);
    }
    return [key, next] as const;
  });
  return withValuesAt(instance, at, Object.fromEntries(values));
}

/** V154-E2 to E5: the `replaceText` command. */
export function replaceTextCommand(
  document: DocumentV8,
  command: Extract<DocumentCommand, { type: 'replaceText' }>,
  context: EditContext,
  finish: Finish,
): EditResult {
  const {
    find: given,
    with: replacement,
    matchCase,
    page,
    match,
  } = command as Record<string, unknown>;
  const find = typeof given === 'string' ? normalizeInputText(given) : '';
  if (find === '') return fail('editor.invalid-command', '/find');
  if (typeof replacement !== 'string') return fail('editor.invalid-command', '/with');
  if (matchCase !== undefined && typeof matchCase !== 'boolean') {
    return fail('editor.invalid-command', '/matchCase');
  }
  if (page !== undefined && typeof page !== 'string') {
    return fail('editor.invalid-command', '/page');
  }
  if (match !== undefined && !isMatchName(match)) return fail('editor.invalid-command', '/match');
  if (page !== undefined && !document.pages.some((entry) => entry.id === page)) {
    return fail('editor.unknown-page');
  }
  let matches = matchesOf(document, find, matchCase === true, page);
  if (match !== undefined) {
    matches = matches.filter((entry) => entry.start === match.start && samePlace(entry, match));
    if (matches.length === 0) return fail('editor.invalid-command', '/match');
  }
  const text = normalizeInputText(replacement);
  // The ranges of each place; the matches of one place, and those of one layer, are neighbours.
  const places: { place: TextMatch; ranges: TextRange[] }[] = [];
  for (const entry of matches) {
    if (entry.blocked !== null) continue;
    if (entry.text.slice(entry.start, entry.end) === text) continue;
    const last = places.at(-1);
    if (last !== undefined && samePlace(last.place, entry)) last.ranges.push(entry);
    else places.push({ place: entry, ranges: [entry] });
  }
  if (places.length === 0) return { ok: true, document, touched: [], created: [] };
  const changed = new Map<string, NodeV8>();
  for (const { place, ranges } of places) {
    const node = changed.get(place.id) ?? document.nodes[place.id]!;
    changed.set(
      place.id,
      node.type === 'text'
        ? replacedText(node, ranges, text)
        : replacedStored(node as InstanceNodeV8, place, ranges, text),
    );
  }
  const draft = new Draft(document);
  let refits = false;
  for (const [id, candidate] of changed) {
    const checked = validateNode(candidate);
    if (!checked.ok) return fail(checked.code, nodePath(id, checked.path));
    draft.setChecked(checked.node, true);
    if (checked.node.type !== 'text') continue;
    draft.markTextRefit(id);
    refits ||= isAuto(checked.node);
  }
  if (refits && context.layout === undefined) return fail('editor.no-text-layout');
  const result = success(finish(draft), draft, []);
  return result.ok ? { ...result, ids: [...changed.keys()] } : result;
}
