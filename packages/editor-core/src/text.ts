import type { TextLayoutPort, TextLayoutRequest, TextLayoutResult } from '@vector-studio/contracts';
import {
  LINE_HEIGHT_PX_RANGE,
  MAX_PARAGRAPH_SPACING,
  sameTextStyle,
  textStyleKeyOn,
  textStyleOf,
  ownRunFields,
  withRunText,
  type ContentFlip,
  type Frame,
  type TextParagraph,
  type TextNodeV8,
  type TextRun,
  type TextRunStyle,
  type TextStyleKey,
} from '@vector-studio/model';
import { deepFreeze } from './freeze.js';
import { rotate } from './geometry.js';
import { displayRuns } from './text-case.js';
import {
  ANCHOR,
  composeLists,
  finishPlaced,
  justifiedLines,
  listSegments,
  spacedParagraphs,
  cutLines,
  ELLIPSIS,
  type Placed,
  verticalShift,
} from './text-lists.js';
import type { TextStylePatch } from './types.js';
import { probeNow, type RelayoutSplit } from './text-probe.js';

// Text layout in the editor (MVP M6a contract, sections 5 and 6.2): the request built from a
// text node, the request-keyed cache in front of the injected `TextLayoutPort`, the auto sizing
// of each mode and the growth anchor, and the run helpers the text commands share. Pure: no
// layout is stored in the document (M6a-S6), and nothing here holds a DOM type.

/**
 * Lays out a text node through the editor's cache; absent when the editor has no port, so every
 * edit that needs a layout fails with `editor.no-text-layout` (section 5, M6a-Q8).
 */
export type TextLayouter = (node: TextNodeV8) => TextLayoutResult;

/** The LRU size of the request-keyed cache, per generation (section 5). */
export const TEXT_LAYOUT_CACHE_SIZE = 10_000;

/** The size a command may author (M6a-Q19); derived sizes may go below it. */
export const MIN_AUTHORED_TEXT_SIZE = 0.5;

/** V49-L1, V161-R3: a request run of `text` in `style`: the family, size, face and own spacing. */
export function requestRun(
  text: string,
  style: Omit<TextRunStyle, 'color'>,
): TextLayoutRequest['runs'][number] {
  return {
    text,
    family: style.family,
    size: style.size,
    ...(style.weight === undefined || style.weight === 400 ? {} : { weight: style.weight }),
    ...(style.italic === true ? { italic: true } : {}),
    ...(style.letterSpacing === undefined ? {} : { letterSpacing: style.letterSpacing }),
  };
}

/** V161-H3: the `lineHeightPx` of a node, which every request made for it carries. */
const lineHeightPxOf = ({ lineHeightPx }: Pick<TextNodeV8, 'lineHeightPx'>) =>
  lineHeightPx === undefined ? {} : { lineHeightPx };

/** V161-J1: whether the editor stretches the node's lines; an automatic width has no room. */
const isJustified = (node: TextNodeV8): boolean =>
  node.align === 'justify' && node.sizing !== 'autoWidth';

/**
 * The request of a node (section 5): its runs, holding the display text (V115-L1), without colour,
 * underline and strikethrough, `width` null for `autoWidth`, else the stored frame width, and its
 * alignment (`left` for `justify`, which the editor adds itself: V161-J1), letter spacing and line
 * height.
 */
export function layoutRequest(node: TextNodeV8): TextLayoutRequest {
  return {
    runs: displayRuns(node.runs).map((run) => requestRun(run.text, run)),
    width: node.sizing === 'autoWidth' ? null : node.frame.width,
    align: node.align === 'justify' ? 'left' : node.align,
    letterSpacing: node.letterSpacing,
    lineHeight: node.lineHeight,
    ...lineHeightPxOf(node),
  };
}

/**
 * V-21 (contract, section 4.2): a family name as CSS matches it, unquoted (undoing the string
 * escapes text-dom's `quoteCssString` writes: `\"`, `\\` and hex escapes) and ASCII
 * case-folded. An unquoted entry of a list (a generic family) is trimmed only. For the port's raw
 * names, see `foldFamily`.
 */
export function normalizeFamily(name: string): string {
  let value = name.trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    const inner = value.slice(1, -1);
    value = '';
    for (let index = 0; index < inner.length; index += 1) {
      const character = inner[index]!;
      if (character !== '\\' || index + 1 >= inner.length) {
        value += character;
        continue;
      }
      const hex = /^[0-9a-fA-F]{1,6} ?/.exec(inner.slice(index + 1));
      if (hex === null) {
        value += inner[index + 1]!;
        index += 1;
      } else {
        value += String.fromCodePoint(Number.parseInt(hex[0].trim(), 16));
        index += hex[0].length;
      }
    }
  }
  return foldFamily(value);
}

/**
 * V-21: a raw family name as the port gives it (`FontFace.family`, a registered family), ASCII
 * case-folded only. text-dom's font list quotes the raw name exactly, so unquoting it there
 * (`normalizeFamily`) gives the same string; a raw name is never trimmed or unquoted.
 */
export function foldFamily(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

/** The families of a CSS font-family list, normalized: commas outside double quotes split it. */
export function fontListFamilies(list: string): string[] {
  const families: string[] = [];
  let start = 0;
  let quoted = false;
  for (let index = 0; index < list.length; index += 1) {
    const character = list[index]!;
    if (quoted && character === '\\') index += 1;
    else if (character === '"') quoted = !quoted;
    else if (character === ',' && !quoted) {
      families.push(normalizeFamily(list.slice(start, index)));
      start = index + 1;
    }
  }
  families.push(normalizeFamily(list.slice(start)));
  return families.filter((family) => family.length > 0);
}

/** Whether a result's font lists name one of `changed` (normalized families). */
function affected(result: TextLayoutResult, changed: ReadonlySet<string>): boolean {
  return result.fontLists.some((list) =>
    fontListFamilies(list).some((family) => changed.has(family)),
  );
}

/** One port request of a node's layout, with its cache key. */
type Part = Readonly<{ key: string; request: TextLayoutRequest }>;

/**
 * V70-L2: how a node's layout is made. `parts` are its port requests, a list segment's marker
 * right after it; `key` is null when the port's result is the node's, without lists or a vertical
 * alignment.
 */
type LayoutPlan = Readonly<{
  parts: readonly Part[];
  segments: ReturnType<typeof listSegments> | null;
  key: string | null;
  /** V115-T3a: the key of the whole layout of a truncated node (`key` names the cut one). */
  wholeKey?: string | null;
}>;

const partOf = (request: TextLayoutRequest): Part => ({ key: JSON.stringify(request), request });

function layoutPlan(node: TextNodeV8): LayoutPlan {
  const whole = partOf(layoutRequest(node));
  const align = node.sizing === 'fixed' ? node.verticalAlign : undefined;
  const at = align === undefined ? null : [align, node.frame.height];
  // V115-L3: a spaced text has a placed layout of its own; without spacing the keys are as before.
  const spacing = node.paragraphSpacing ?? 0;
  // V161-J1: a justified text asks for the layout of a left one, so its keys name the alignment.
  const spaced = [...(spacing > 0 ? [spacing] : []), ...(isJustified(node) ? ['justify'] : [])];
  // V115-T3a: a truncated text has a cut layout beside the whole one, which keeps stage 1's key.
  const cut =
    node.truncate === true
      ? { cut: [node.maxLines ?? 0, node.sizing === 'fixed' ? node.frame.height : null] }
      : null;
  if (node.paragraphs === undefined) {
    const key =
      at === null && spaced.length === 0 ? null : JSON.stringify([whole.key, at, ...spaced]);
    if (cut === null) return { parts: [whole], segments: null, key };
    const cutKey = JSON.stringify([whole.key, at, ...spaced, cut]);
    return { parts: [whole], segments: null, key: cutKey, wholeKey: key };
  }
  const segments = listSegments(node, whole.request);
  const key = JSON.stringify([whole.key, at, node.paragraphs, ...spaced]);
  return {
    parts: segments.flatMap(({ request, marker }) =>
      marker === null ? [partOf(request)] : [partOf(request), partOf(marker.request)],
    ),
    segments,
    ...(cut === null
      ? { key }
      : { key: JSON.stringify([whole.key, at, node.paragraphs, ...spaced, cut]), wholeKey: key }),
  };
}

/**
 * V115-T2: the request that measures the ellipsis of `node` in the style of its run `run`, the run's
 * own letter spacing included (V161-R3).
 */
function ellipsisPart(node: TextNodeV8, run: number): Part {
  return partOf({
    runs: [requestRun(ELLIPSIS, node.runs[run]!)],
    width: null,
    align: 'left',
    letterSpacing: node.letterSpacing,
    lineHeight: node.lineHeight,
    ...lineHeightPxOf(node),
  });
}

/**
 * The editor's layout cache (section 5): a node object maps to its request key in a `WeakMap`,
 * and request keys map to results in a least-recently-used map of `TEXT_LAYOUT_CACHE_SIZE`
 * entries, so nodes with equal requests share one layout. A generation change drops the
 * results it can affect (V-21, section 4.2: those whose font lists name a family the port's
 * `changedSince` returns, or all of them); a kept result keeps its older generation. A node with
 * lists or a vertical alignment gets a layout placed from several results (V70-L2), one object
 * while those results are held.
 */
export class TextLayoutCache {
  private readonly plans = new WeakMap<TextNodeV8, LayoutPlan>();
  private results = new Map<string, TextLayoutResult>();
  /** V70-L2: the placed layouts by plan key, each with the results it was made from. */
  private readonly placed = new Map<
    string,
    Readonly<{
      parts: readonly TextLayoutResult[];
      layout: TextLayoutResult;
      /** V115-T3a: the ellipsis measurements a cut layout was made from. */
      extra: readonly Readonly<{ part: Part; result: TextLayoutResult }>[];
    }>
  >();
  /** The generation the cache last synced to (kept results may be older). */
  private generation: number;
  /**
   * V-21: the request keys dropped since the editor last took them (`takeDropped`), or null
   * when everything was dropped; the relayout re-projects only those units.
   */
  private dropped: Set<string> | null = new Set();
  /**
   * V-21 review: whether the generation changed since the last `takeDropped`. While it has, a
   * result stored at the new generation also marks its key, so a unit whose result was not
   * held at the sync and is laid out again before the relayout is still re-projected.
   */
  private changedSinceTake = false;
  /**
   * The last generation `notify` reported, kept apart from the results' generation so that a
   * layout call between a bump and the editor's listener (another listener laying out) cannot
   * swallow the editor's event.
   */
  private notified: number;
  /**
   * V21-U1: while the bench's text probe times a relayout, the split it fills (layout calls,
   * their time, and how many new layouts equal the previous generation's). Null otherwise.
   */
  split: RelayoutSplit | null = null;
  /** V21-U1: the dropped generation's results, kept only while `split` is set. */
  private previous: Map<string, TextLayoutResult> | null = null;

  constructor(readonly port: TextLayoutPort) {
    this.generation = port.generation;
    this.notified = this.generation;
  }

  /** V21-U1: starts (`split`) or ends (null) a probed relayout; ending drops the kept results. */
  probe(split: RelayoutSplit | null): void {
    this.split = split;
    if (split === null) this.previous = null;
  }

  /** Drops the results an older generation's increments can affect (V-21, section 4.2). */
  private sync(generation: number): void {
    if (generation === this.generation) return;
    const changed = this.port.changedSince?.(this.generation) ?? null;
    this.generation = generation;
    this.changedSinceTake = true;
    this.previous = this.split === null ? null : new Map(this.results);
    if (changed === null) {
      this.results = new Map();
      this.placed.clear();
      this.dropped = null;
      return;
    }
    const families = new Set(changed.map(foldFamily));
    if (families.size === 0) return;
    for (const [key, result] of this.results) {
      if (!affected(result, families)) continue;
      this.results.delete(key);
      this.dropped?.add(key);
    }
    for (const [key, { layout }] of this.placed) {
      if (affected(layout, families)) this.placed.delete(key);
    }
  }

  /**
   * V-21: for the relayout, whether `node`'s projected layout may be stale: its result was
   * dropped or stored again since the generation changed after the last `takeDropped`, or is
   * not held. Null from `takeDropped` means all.
   */
  takeDropped(): ((node: TextNodeV8) => boolean) | null {
    const dropped = this.dropped;
    this.dropped = new Set();
    this.changedSinceTake = false;
    if (dropped === null) return null;
    return (node) =>
      this.planOf(node).parts.some(({ key }) => dropped.has(key) || !this.results.has(key));
  }

  /**
   * For the port listener: drops older results and tells whether the generation differs from
   * the one last reported, which then becomes the reported one.
   */
  notify(): boolean {
    const generation = this.port.generation;
    this.sync(generation);
    if (generation === this.notified) return false;
    this.notified = generation;
    return true;
  }

  /** The node's layout: of a truncated node the cut one (V115-T5). */
  layout(node: TextNodeV8): TextLayoutResult {
    const { key } = this.planOf(node);
    return this.placedAt(node, key, node.truncate === true);
  }

  /** V115-T5: the layout of `node` without the cut, the one text edit mode works on. */
  whole(node: TextNodeV8): TextLayoutResult {
    const plan = this.planOf(node);
    return this.placedAt(node, plan.wholeKey === undefined ? plan.key : plan.wholeKey, false);
  }

  private placedAt(node: TextNodeV8, key: string | null, cut: boolean): TextLayoutResult {
    const { parts, segments } = this.planOf(node);
    const results = parts.map((part) => this.lookup(part));
    if (key === null) return results[0]!;
    const held = this.placed.get(key);
    let layout = held?.layout;
    let extra = held?.extra ?? [];
    if (
      held === undefined ||
      held.parts.some((part, k) => part !== results[k]) ||
      // V115-T3a: the ellipsis's measurement is a part as well, found while placing.
      extra.some(({ part, result }) => this.lookup(part) !== result)
    ) {
      const measured: { part: Part; result: TextLayoutResult }[] = [];
      const measure = (run: number) => {
        const part = ellipsisPart(node, run);
        const result = this.lookup(part);
        measured.push({ part, result });
        return result;
      };
      layout = placedLayout(node, segments, results, cut ? measure : null);
      extra = measured;
    }
    // Most recently used last.
    this.placed.delete(key);
    this.placed.set(key, { parts: results, layout: layout!, extra });
    if (this.placed.size > TEXT_LAYOUT_CACHE_SIZE) {
      this.placed.delete(this.placed.keys().next().value!);
    }
    return layout!;
  }

  private planOf(node: TextNodeV8): LayoutPlan {
    let plan = this.plans.get(node);
    if (plan === undefined) {
      plan = layoutPlan(node);
      this.plans.set(node, plan);
    }
    return plan;
  }

  /**
   * A request that names no node, through the same cache.
   */
  layoutRequest(request: TextLayoutRequest): TextLayoutResult {
    return this.lookup(partOf(request));
  }

  private lookup({ key, request }: Part): TextLayoutResult {
    const generation = this.port.generation;
    this.sync(generation);
    const cached = this.results.get(key);
    if (cached !== undefined) {
      // Most recently used last.
      this.results.delete(key);
      this.results.set(key, cached);
      return cached;
    }
    const split = this.split;
    const started = split === null ? 0 : probeNow();
    const result = frozenCopy(this.port.layout(request));
    if (split !== null) {
      split.layoutCalls += 1;
      split.layoutMs += probeNow() - started;
      const before = this.previous?.get(key);
      if (before !== undefined) {
        split.comparedLayouts += 1;
        if (sameLayout(before, result)) split.equalLayouts += 1;
      }
    }
    // A port that bumped during the call gave a result of a generation the cache no longer
    // holds; it is returned but not stored.
    if (this.port.generation !== generation) return result;
    this.results.set(key, result);
    if (this.changedSinceTake) this.dropped?.add(key);
    if (this.results.size > TEXT_LAYOUT_CACHE_SIZE) {
      this.results.delete(this.results.keys().next().value!);
    }
    return result;
  }

  /** The number of cached results, for tests. */
  get size(): number {
    return this.results.size;
  }
}

/** V70-L3 and L4, V115-L3, V161-J2: a node's layout from the results of its plan's parts. */
function placedLayout(
  node: TextNodeV8,
  segments: LayoutPlan['segments'],
  results: readonly TextLayoutResult[],
  measure: ((run: number) => TextLayoutResult) | null = null,
): TextLayoutResult {
  const text = nodeText(node.runs);
  const spacing = node.paragraphSpacing ?? 0;
  // V115-T1, V161-J2: the cut comes after the paragraph spacing, then the stretch, then the
  // vertical alignment.
  const cut = (placed: Placed): Placed => {
    const kept = measure === null ? placed : cutLines(placed, node, text, measure);
    return isJustified(node) ? justifiedLines(kept, text) : kept;
  };
  if (segments === null) {
    const spaced = spacedParagraphs({ layout: results[0]!, markers: [] }, text, spacing);
    const placed = cut(spaced);
    const dy = verticalShift(node, placed.layout.height);
    return dy === 0 && placed.layout === results[0] ? placed.layout : finishPlaced(placed, dy);
  }
  let next = 0;
  const composed = composeLists(
    node,
    segments,
    segments.map(({ marker }) => ({
      layout: results[next++]!,
      marker: marker === null ? null : results[next++]!,
    })),
  );
  const lists = cut(spacedParagraphs(composed, text, spacing));
  return finishPlaced(lists, verticalShift(node, lists.layout.height));
}

/** V21-U1: whether two results lay out alike (the generation aside). */
function sameLayout(left: TextLayoutResult, right: TextLayoutResult): boolean {
  return (
    left.width === right.width &&
    left.height === right.height &&
    JSON.stringify(left.lines) === JSON.stringify(right.lines) &&
    JSON.stringify(left.clusters) === JSON.stringify(right.clusters)
  );
}

/** A frozen copy of a port's result, so the port's own objects are never frozen or kept. */
function frozenCopy(result: TextLayoutResult): TextLayoutResult {
  return deepFreeze({
    generation: result.generation,
    lang: result.lang,
    width: result.width,
    height: result.height,
    fontLists: [...result.fontLists],
    lines: result.lines.map((line) => ({ ...line })),
    clusters: result.clusters.map((cluster) => ({ ...cluster })),
  });
}

/** Whether a mode takes any dimension from the layout (section 6.2). */
export function isAuto(node: TextNodeV8): boolean {
  return node.sizing !== 'fixed';
}

/**
 * The frame of a box resized from `frame` to `width` by `height` with the growth anchor of
 * section 6.2 kept on the page: the point `(a·w, 0)` of the box in its own axes, `a` by `align`;
 * under `flip` the drawn anchor (V67-E3), `(1 − a)·w` for `flipX` and the bottom edge for `flipY`.
 * An unchanged size returns `frame` itself.
 */
export function anchoredFrame(
  frame: Frame,
  rotation: number,
  align: TextNodeV8['align'],
  width: number,
  height: number,
  flip: ContentFlip = {},
): Frame {
  const { x, y, width: w, height: h } = frame;
  if (width === w && height === h) return frame;
  const a = flip.flipX === true ? 1 - ANCHOR[align] : ANCHOR[align];
  const b = flip.flipY === true ? 1 : 0;
  // At rotation 0 exactly `x' = x + a·(w − w')`, `y' = y + b·(h − h')`.
  if (rotation === 0) {
    return { x: x + a * (w - width), y: b === 0 ? y : y + (h - height), width, height };
  }
  const before = rotate(rotation, a * w - w / 2, b * h - h / 2);
  const after = rotate(rotation, a * width - width / 2, b * height - height / 2);
  const cx = x + w / 2 + before.x - after.x;
  const cy = y + h / 2 + before.y - after.y;
  return { x: cx - width / 2, y: cy - height / 2, width, height };
}

/**
 * The frame of an auto node refit to `layout` (section 6.2): `autoWidth` takes the layout's
 * width and height, `autoHeight` its height with the stored width; `fixed` keeps its frame.
 */
export function refitFrame(node: TextNodeV8, layout: TextLayoutResult): Frame {
  if (node.sizing === 'fixed') return node.frame;
  const width = node.sizing === 'autoWidth' ? layout.width : node.frame.width;
  return anchoredFrame(node.frame, node.rotation, node.align, width, layout.height, node);
}

/** The axes a resize by hand scales. */
export type ScaledAxes = Readonly<{ x: boolean; y: boolean }>;

/**
 * The sizing mode after a frame change from `before` to `frame` with sizes unchanged (the
 * `setFrames` row of section 6.3): a height change makes an auto mode `fixed`; a width change
 * alone makes `autoWidth` `autoHeight` and refits the height; position and rotation alone keep
 * the mode. `refit` tells whether the node needs a refit. An axis that a resize by hand `scaled`
 * counts as changed also where a limit holds its size (V78-E5).
 */
export function frameRule(
  before: TextNodeV8,
  frame: Frame,
  scaled: ScaledAxes = { x: false, y: false },
): Readonly<{ sizing: TextNodeV8['sizing']; refit: boolean }> {
  if (before.sizing === 'fixed') return { sizing: 'fixed', refit: false };
  if (scaled.y || frame.height !== before.frame.height) return { sizing: 'fixed', refit: false };
  if (scaled.x || frame.width !== before.frame.width) return { sizing: 'autoHeight', refit: true };
  return { sizing: before.sizing, refit: false };
}

/** Every run's size times `s` (group and constraint scale, section 6.3). */
export function scaledRuns(runs: readonly TextRun[], s: number): TextRun[] {
  return runs.map((run) => ({ ...run, size: run.size * s }));
}

/**
 * `node` with its page-unit spacings times `s`: the paragraph spacing held at the greatest and
 * dropped at 0 (V115-E3), a `lineHeightPx` held in its range (V161-H4).
 */
export function scaledSpacing<T extends Pick<TextNodeV8, 'paragraphSpacing' | 'lineHeightPx'>>(
  node: T,
  s: number,
): T {
  const { paragraphSpacing, lineHeightPx, ...rest } = node;
  if (paragraphSpacing === undefined && lineHeightPx === undefined) return node;
  const scaled = Math.min(MAX_PARAGRAPH_SPACING, (paragraphSpacing ?? 0) * s);
  const [least, greatest] = LINE_HEIGHT_PX_RANGE;
  return {
    ...rest,
    ...(scaled > 0 ? { paragraphSpacing: scaled } : {}),
    ...(lineHeightPx === undefined
      ? {}
      : { lineHeightPx: Math.min(greatest, Math.max(least, lineHeightPx * s)) }),
  } as T;
}

// Run helpers of the text commands (section 6.1). Offsets are UTF-16 units into the node text.

type Style = TextRunStyle;

/**
 * `run` with the fields of `patch`, whose `link` or `letterSpacing` of null removes the run's
 * (V161-K3, R5).
 */
function patched(run: TextRun, patch: TextStylePatch): TextRun {
  const { link, letterSpacing, ...fields } = patch;
  const { link: heldLink, letterSpacing: heldSpacing, ...rest } = run;
  return {
    ...rest,
    ...fields,
    ...ownRunFields({
      link: (link === undefined ? heldLink : link) ?? undefined,
      letterSpacing: (letterSpacing === undefined ? heldSpacing : letterSpacing) ?? undefined,
    }),
  };
}

/** The link of the character at `offset`, or undefined past the end. */
function linkAt(runs: readonly TextRun[], offset: number): string | undefined {
  return sliceRuns(runs, offset, offset + 1)[0]?.link;
}

export function textLength(runs: readonly TextRun[]): number {
  return runs.reduce((total, run) => total + run.text.length, 0);
}

export function nodeText(runs: readonly TextRun[]): string {
  return runs.map((run) => run.text).join('');
}

/** Whether offset `o` falls between the high and the low surrogate of a pair. */
export function splitsPair(text: string, o: number): boolean {
  if (o <= 0 || o >= text.length) return false;
  const high = text.charCodeAt(o - 1);
  const low = text.charCodeAt(o);
  return high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff;
}

/** The style of the character before `offset`, the first run's at 0 (section 6.1). */
export function styleBefore(runs: readonly TextRun[], offset: number): Style {
  let end = 0;
  for (const run of runs) {
    end += run.text.length;
    if (offset - 1 < end) return textStyleOf(run);
  }
  return textStyleOf(runs[runs.length - 1]!);
}

/** Whether every character of `[start, end)` has `key` on; false for an empty range (V49-E2). */
export function styleKeyOnOver(
  runs: readonly TextRun[],
  start: number,
  end: number,
  key: TextStyleKey,
): boolean {
  const covered = sliceRuns(runs, start, end);
  return covered.length > 0 && covered.every((run) => textStyleKeyOn(run, key));
}

/** The runs cut to `[start, end)`, empty pieces dropped. */
function sliceRuns(runs: readonly TextRun[], start: number, end: number): TextRun[] {
  const out: TextRun[] = [];
  let offset = 0;
  for (const run of runs) {
    const from = Math.max(start, offset);
    const to = Math.min(end, offset + run.text.length);
    if (from < to) out.push({ ...run, text: run.text.slice(from - offset, to - offset) });
    offset += run.text.length;
  }
  return out;
}

/**
 * Canonical runs (M6a-S2): empty runs dropped and adjacent runs of equal style merged; with no
 * text left, one empty run in `fallback`, without its link (V161-K3).
 */
export function canonicalRuns(runs: readonly TextRun[], fallback: Style): TextRun[] {
  const out: TextRun[] = [];
  for (const run of runs) {
    if (run.text.length === 0) continue;
    const last = out[out.length - 1];
    if (last !== undefined && sameTextStyle(last, run)) {
      out[out.length - 1] = { ...last, text: last.text + run.text };
    } else {
      out.push(run);
    }
  }
  return out.length === 0 ? [withRunText({ text: '', ...fallback }, '')] : out;
}

/**
 * `setText`: `[start, end)` replaced with `text` in the style of the character before `start`,
 * with `over` applied to the inserted text only (V49-E1). It takes a link only between two
 * characters that hold the same one (V161-K4).
 */
export function replaceText(
  runs: readonly TextRun[],
  start: number,
  end: number,
  text: string,
  over: TextStylePatch = {},
): TextRun[] {
  const style = styleBefore(runs, start);
  const length = textLength(runs);
  const inside = start > 0 && linkAt(runs, start - 1) === linkAt(runs, end);
  const inserted = patched({ text, ...style }, { ...(inside ? {} : { link: null }), ...over });
  return canonicalRuns(
    [...sliceRuns(runs, 0, start), inserted, ...sliceRuns(runs, end, length)],
    style,
  );
}

/** A range of a text, in UTF-16 units. */
export type TextRange = Readonly<{ start: number; end: number }>;

/**
 * V154-E3: each of `ranges` (not empty, in order, apart) replaced with `text` in the style of its
 * own first character.
 */
export function replaceRanges(
  runs: readonly TextRun[],
  ranges: readonly TextRange[],
  text: string,
): TextRun[] {
  const out: TextRun[] = [];
  let from = 0;
  for (const { start, end } of ranges) {
    out.push(...sliceRuns(runs, from, start), { ...styleBefore(runs, start + 1), text });
    from = end;
  }
  out.push(...sliceRuns(runs, from, textLength(runs)));
  return canonicalRuns(out, styleBefore(runs, 0));
}

/** `setTextStyle`: `style` over `[start, end)`; on an empty node (0, 0) it restyles its run. */
export function restyleText(
  runs: readonly TextRun[],
  start: number,
  end: number,
  style: TextStylePatch,
): TextRun[] {
  if (textLength(runs) === 0) return [patched(runs[0]!, style)];
  const length = textLength(runs);
  const middle = sliceRuns(runs, start, end).map((run) => patched(run, style));
  return canonicalRuns(
    [...sliceRuns(runs, 0, start), ...middle, ...sliceRuns(runs, end, length)],
    textStyleOf(runs[0]!),
  );
}

/** The number of LFs of `text` before `offset`: the paragraph that holds it (V70-S4). */
export function paragraphAt(text: string, offset: number): number {
  let count = 0;
  for (let at = text.indexOf('\n'); at !== -1 && at < offset; at = text.indexOf('\n', at + 1)) {
    count += 1;
  }
  return count;
}

/**
 * V70-E6: the paragraphs of a node text `before` once `[start, end)` is replaced with `text`: each
 * paragraph the replacement leaves takes the entry of the one holding `start`, except that
 * deleting from a paragraph's first offset leaves the entry of the one holding `end`.
 */
export function replaceParagraphs(
  paragraphs: readonly TextParagraph[],
  before: string,
  start: number,
  end: number,
  text: string,
): readonly TextParagraph[] {
  const first = paragraphAt(before, start);
  const last = paragraphAt(before, end);
  const lineStart = start === 0 || before.charCodeAt(start - 1) === 10;
  const entry = paragraphs[text.length === 0 && lineStart ? last : first]!;
  const added = Array.from({ length: text.split('\n').length }, () => entry);
  return [...paragraphs.slice(0, first), ...added, ...paragraphs.slice(last + 1)];
}

/** V112-S1: the deepest level of a list paragraph. */
export const LIST_LEVELS = 5;

/**
 * V70-E4: the first and last paragraph `[start, end)` touches: from the one holding `start` to the
 * one holding `end`, except the last when the range is not empty and `end` is its first offset.
 */
export function touchedParagraphs(
  text: string,
  start: number,
  end: number,
): Readonly<{ first: number; last: number }> {
  const first = paragraphAt(text, start);
  const last = paragraphAt(text, end);
  const before = end > start && last > first && text.charCodeAt(end - 1) === 10;
  return { first, last: before ? last - 1 : last };
}
