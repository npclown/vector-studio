import {
  MAX_STROKES,
  parseDocument,
  serializeDocument,
  validateAnyDocument,
  type DocumentV8,
  type Gradient,
  type PathData,
  type Stroke,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  starExtension,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { eyedropperCommands } from '../../packages/editor-core/src/eyedropper.js';
import { deepestHit } from '../../packages/editor-core/src/hit-test.js';
import { pathTargetAt } from '../../packages/editor-core/src/path-edit.js';
import {
  frameBackgroundId,
  frameBorderId,
  frameContentId,
  fillLeafId,
  projectPage,
  strokeLeafId,
} from '../../packages/editor-core/src/projector.js';
import { nodeStrokes } from '../../packages/editor-core/src/strokes.js';
import { documentTree, isolates } from '../../packages/editor-core/src/tree.js';
import { visualBounds } from '../../packages/editor-core/src/visual-bounds.js';

// V-86 contract (docs/plans/viz-v86-multiple-strokes-contract.md): V86-A01 to A04. The live scene
// is in v86-strokes-live.test.ts, "Outline stroke" in v86-outline-strokes.test.ts and the panel in
// v86-stroke-panel.test.ts.

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment -- fixtures are edited as untyped JSON */
type Loose = Record<string, any>;

const RED = { r: 1, g: 0, b: 0, a: 1 };
const GREEN = { r: 0, g: 1, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const BOX = { x: 100, y: 100, width: 60, height: 40 };
const S = (color: Stroke['color'], width: number, extra: Partial<Stroke> = {}): Stroke => ({
  color,
  width,
  cap: 'butt',
  join: 'round',
  miterLimit: 4,
  dash: null,
  ...extra,
});
const LINEAR: Gradient = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: BLUE },
  ],
  spread: 'pad',
};
/** Bottom first: 12 red, 6 green, 2 blue. */
const THREE = [S(RED, 12), S(GREEN, 6), S(BLUE, 2)] as const;

const editor = () => createEditor({ ids: createCounterIdSource('n') });
function ok(target: Editor, command: Command): string {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids[0] ?? '';
}
const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const node = (target: Editor, id: string) => doc(target).nodes[id]!;
const strokes = (target: Editor, id: string) => nodeStrokes(node(target, id));
const undoDepth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
const setStrokes = (target: Editor, id: string, list: readonly Stroke[]) =>
  ok(target, { type: 'setStyle', ids: [id], style: { strokes: list } });

const KINDS = ['rectangle', 'ellipse', 'line', 'path', 'frame', 'symbol'] as const;
type Kind = (typeof KINDS)[number];
function create(target: Editor, kind: Kind, list: readonly Stroke[] = THREE): string {
  let id: string;
  if (kind === 'rectangle') id = ok(target, { type: 'createRectangle', frame: BOX, fill: RED });
  else if (kind === 'ellipse') id = ok(target, { type: 'createEllipse', frame: BOX, fill: RED });
  else if (kind === 'line')
    id = ok(target, { type: 'createLine', start: { x: 100, y: 100 }, end: { x: 160, y: 100 } });
  else if (kind === 'path')
    id = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'line', 'close'],
      points: [100, 100, 160, 100, 160, 140, 100, 140],
      fill: RED,
    });
  else {
    id = ok(target, { type: 'createFrame', frame: BOX, fill: RED });
    if (kind === 'symbol') id = ok(target, { type: 'createSymbol', ids: [id] });
  }
  setStrokes(target, id, list);
  return id;
}
/** An instance of a frame-made component with `list`, and the component. */
function placed(target: Editor, list: readonly Stroke[] = THREE) {
  const symbol = create(target, 'symbol', list);
  const instance = ok(target, {
    type: 'createInstance',
    symbol,
    frame: { ...BOX, x: 300 },
  });
  return { symbol, instance };
}
const override = (target: Editor, id: string, layer: string, props: Loose) =>
  ok(target, { type: 'setInstanceOverride', id, node: layer, props });
const heldOverride = (target: Editor, id: string, layer: string) =>
  (node(target, id) as { overrides?: Record<string, Loose> }).overrides?.[layer];

const project = (document: DocumentV8, blend = true) =>
  projectPage(
    document,
    document.pages[0]!.id,
    () => null,
    new Set(),
    undefined,
    new ExpansionCache(),
    undefined,
    undefined,
    false,
    blend,
  );

/** The text of `document` with `edit` applied to its node `id`, validated. */
function edited(target: Editor, id: string, edit: (node: Loose) => void, version = 8) {
  const raw = JSON.parse(serializeDocument(doc(target))) as Loose;
  raw.schemaVersion = version;
  edit(raw.nodes[id] as Loose);
  return validateAnyDocument(raw);
}

describe('V86-A01 the document', () => {
  it('writes moreStrokes right after stroke and reads it back', () => {
    const target = editor();
    for (const kind of KINDS) {
      const id = create(target, kind);
      const raw = JSON.parse(serializeDocument(doc(target))) as Loose;
      const keys = Object.keys(raw.nodes[id] as Loose);
      expect(keys[keys.indexOf('stroke') + 1], kind).toBe('moreStrokes');
      expect(strokes(target, id)).toEqual(THREE);
    }
    const text = serializeDocument(doc(target));
    const back = parseDocument(text);
    if (!back.ok) throw new Error(back.code);
    expect(back.document).toEqual(doc(target));
    expect(serializeDocument(back.document)).toBe(text);
  });

  it('writes no key for one stroke or none, and drops an empty list', () => {
    const target = editor();
    const id = create(target, 'rectangle', [THREE[0]]);
    expect(serializeDocument(doc(target))).not.toContain('moreStrokes');
    const read = edited(target, id, (value) => (value.moreStrokes = []));
    if (!read.ok) throw new Error(read.code);
    expect(Object.hasOwn(read.document.nodes[id]!, 'moreStrokes')).toBe(false);
  });

  it('refuses a list it cannot hold, at its path', () => {
    const target = editor();
    const id = create(target, 'rectangle');
    const at = (edit: (value: Loose) => void, version?: number) => {
      const result = edited(target, id, edit, version);
      return result.ok ? null : `${result.code} ${result.path}`;
    };
    const bad = `document.invalid-field /nodes/${id}/moreStrokes`;
    expect(at((value) => (value.stroke = null))).toBe(bad);
    expect(at((value) => (value.moreStrokes = THREE[0]))).toBe(bad);
    expect(at((value) => (value.moreStrokes = Array(MAX_STROKES).fill(THREE[0])))).toBe(bad);
    expect(at((value) => (value.moreStrokes = Array(MAX_STROKES - 1).fill(THREE[0])))).toBeNull();
    expect(at((value) => (value.moreStrokes[1].width = -1))).toBe(`${bad}/1/width`);
    expect(at((value) => (value.moreStrokes[0] = null))).toBe(`${bad}/0`);
    const text = create(target, 'rectangle', []);
    expect(at(() => undefined)).toBeNull();
    expect(edited(target, text, (value) => (value.moreStrokes = [])).ok).toBe(true);
  });

  it('is an unknown key below v8, in a document and in a fragment', () => {
    const target = editor();
    const id = create(target, 'rectangle');
    const older = (value: Loose) => {
      value.fill = RED;
      delete value.fills;
      delete value.blendMode;
    };
    const result = edited(target, id, older, 7);
    expect(result).toMatchObject({ ok: false, path: `/nodes/${id}/moreStrokes` });
    ok(target, { type: 'copy', ids: [id] });
    const copied = target.query({ type: 'clipboard' })!;
    expect(strokes(target, ok(target, { type: 'paste', text: copied }))).toEqual(THREE);
    const at = copied.indexOf('{');
    const body = JSON.parse(copied.slice(at)) as Loose;
    body.schemaVersion = 7;
    older(body.nodes[id] as Loose);
    const pasted = editor().execute({
      type: 'paste',
      text: copied.slice(0, at) + JSON.stringify(body),
    });
    expect(pasted).toMatchObject({ ok: false, path: `/nodes/${id}/moreStrokes` });
  });

  it('keeps an override of either field, and draws every combination', () => {
    const drawn = (props: Loose, own: readonly Stroke[] = THREE) => {
      const target = editor();
      const { symbol, instance } = placed(target, own);
      override(target, instance, symbol, props);
      const back = parseDocument(serializeDocument(doc(target)));
      if (!back.ok) throw new Error(back.code);
      expect(back.document).toEqual(doc(target));
      const borders = [...project(doc(target)).nodes.values()].filter((entry) =>
        entry.id.startsWith(frameBorderId(instance)),
      );
      return borders.map(({ style }: Loose) => [style.stroke.color, style.stroke.width]);
    };
    const of = (list: readonly Stroke[]) => list.map(({ color, width }) => [color, width]);
    const other = S(BLUE, 9);
    expect(drawn({ stroke: other })).toEqual(of([other, THREE[1], THREE[2]]));
    expect(drawn({ stroke: null })).toEqual([]);
    expect(drawn({ stroke: null, moreStrokes: [other] })).toEqual([]);
    expect(drawn({ moreStrokes: [] })).toEqual(of([THREE[0]]));
    expect(drawn({ moreStrokes: [other] })).toEqual(of([THREE[0], other]));
    expect(drawn({ stroke: other, moreStrokes: [] })).toEqual(of([other]));
    // A source without strokes above the first, or without any.
    expect(drawn({ moreStrokes: [other] }, [THREE[0]])).toEqual(of([THREE[0], other]));
    expect(drawn({ moreStrokes: [other] }, [])).toEqual([]);
    expect(drawn({ stroke: THREE[0], moreStrokes: [other] }, [])).toEqual(of([THREE[0], other]));
  });

  it('applies an override to layers with a stroke only', () => {
    const target = editor();
    const group = ok(target, { type: 'groupNodes', ids: [create(target, 'line')], kind: 'group' });
    const symbol = ok(target, { type: 'createSymbol', ids: [group] });
    const instance = ok(target, { type: 'createInstance', symbol });
    const result = target.execute({
      type: 'setInstanceOverride',
      id: instance,
      node: group,
      props: { moreStrokes: [] },
    });
    expect(result).toMatchObject({ ok: false, code: 'document.invalid-field' });
    expect((result as { path: string }).path).toMatch(/moreStrokes$/u);
  });
});

describe('V86-A02 projection', () => {
  const childrenOf = (target: Editor, id: string) => {
    const snapshot = project(doc(target)).nodes.get(id)!;
    return snapshot.kind === 'container' ? snapshot.children : null;
  };
  const strokeLeaves = (id: string) => [0, 1, 2].map((index) => strokeLeafId(id, index));

  it('draws a shape as its fill leaves, then a leaf per stroke, bottom first', () => {
    for (const kind of ['rectangle', 'ellipse', 'path'] as const) {
      const target = editor();
      const id = create(target, kind);
      ok(target, { type: 'setNodeProps', id, props: { opacity: 0.5 } });
      expect(childrenOf(target, id), kind).toEqual([fillLeafId(id, 0), ...strokeLeaves(id)]);
      const { nodes } = project(doc(target));
      expect(nodes.get(id)).toMatchObject({ opacity: 0.5 });
      expect(strokeLeaves(id).map((leaf) => (nodes.get(leaf) as Loose).style)).toMatchObject(
        THREE.map(({ color, width }) => ({ fill: null, stroke: { color, width } })),
      );
      expect(strokeLeaves(id).map((leaf) => nodes.get(leaf)!.opacity)).toEqual([1, 1, 1]);
      ok(target, { type: 'setStyle', ids: [id], style: { fill: null } });
      expect(childrenOf(target, id), kind).toEqual(strokeLeaves(id));
      setStrokes(target, id, [THREE[0]]);
      expect(childrenOf(target, id), kind).toBeNull();
    }
    expect(strokeLeafId('a')).toBe('a\u0000stroke');
    expect(strokeLeafId('a', 2)).toBe('a\u0000stroke2');
    expect(frameBorderId('a', 1)).toBe('a\u0000border1');
  });

  it('draws each stroke of a line as a line of its own, arrowheads included', () => {
    const target = editor();
    const id = create(target, 'line');
    ok(target, { type: 'setNodeProps', id, props: { endArrow: 'triangle' } });
    expect(childrenOf(target, id)).toEqual(strokeLeaves(id));
    const { nodes } = project(doc(target));
    THREE.forEach((stroke, index) => {
      const alone = editor();
      const single = create(alone, 'line', [stroke]);
      ok(alone, { type: 'setNodeProps', id: single, props: { endArrow: 'triangle' } });
      const { geometry, style } = project(doc(alone)).nodes.get(single) as Loose;
      expect(nodes.get(strokeLeafId(id, index))).toMatchObject({ geometry, style });
    });
  });

  it('draws a border per stroke over the content of a frame, a component and an instance', () => {
    const target = editor();
    const frame = create(target, 'frame');
    const { symbol, instance } = placed(target);
    for (const id of [frame, symbol, instance]) {
      expect(childrenOf(target, id)).toEqual([
        frameContentId(id),
        ...[0, 1, 2].map((index) => frameBorderId(id, index)),
      ]);
    }
  });

  it('draws custom shapes and component sets the same way', () => {
    const target = createEditor({ ids: createCounterIdSource('n'), extensions: [starExtension] });
    const star = ok(target, {
      type: 'createCustomNode',
      customType: 'ext.star',
      frame: BOX,
      fill: RED,
    });
    setStrokes(target, star, THREE);
    const set = ok(target, {
      type: 'combineAsVariants',
      ids: [create(target, 'symbol'), create(target, 'symbol')],
    });
    setStrokes(target, set, THREE);
    const outline: PathData = {
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 0, 1, 0, 0, 1],
      fillRule: 'nonzero',
    };
    const document = doc(target);
    const { nodes } = projectPage(document, document.pages[0]!.id, () => outline);
    const children = (id: string) => (nodes.get(id) as Loose).children;
    expect(children(star)).toEqual([fillLeafId(star, 0), ...strokeLeaves(star)]);
    expect(children(set)).toEqual([
      frameContentId(set),
      ...[0, 1, 2].map((index) => frameBorderId(set, index)),
    ]);
    const drawn = (ids: string[]) => ids.map((id) => (nodes.get(id) as Loose).style.stroke.width);
    expect(drawn(strokeLeaves(star))).toEqual([12, 6, 2]);
    expect(drawn([0, 1, 2].map((index) => frameBorderId(set, index)))).toEqual([12, 6, 2]);
    expect(nodes.get(strokeLeafId(star, 2))!.kind).toBe('path');
  });

  it('counts every stroke against the page cap, in a document and in a paste', () => {
    /** `count` instances of a component of 997 rectangles: 999 scene nodes and its borders. */
    const capped = (count: number, list: readonly Stroke[]): DocumentV8 => {
      const target = editor();
      const root = create(target, 'frame', list);
      ok(target, { type: 'setStyle', ids: [root], style: { fill: null } });
      ok(target, { type: 'createRectangle', frame: BOX, stroke: null, parent: root });
      const symbol = ok(target, { type: 'createSymbol', ids: [root] });
      const instance = ok(target, { type: 'createInstance', symbol });
      const document = JSON.parse(serializeDocument(doc(target))) as Loose;
      const copies = (id: string, total: number): string[] =>
        Array.from({ length: total }, (_, index) => {
          const copy = index === 0 ? id : `${id}-${index}`;
          document.nodes[copy] = { ...document.nodes[id], id: copy };
          return copy;
        });
      const source = document.nodes[symbol] as Loose;
      source.children = copies(source.children[0] as string, 997);
      document.pages[0].children = [symbol, ...copies(instance, count)];
      return document as DocumentV8;
    };
    const load = (document: DocumentV8) => {
      const target = editor();
      return { target, result: target.execute({ type: 'loadDocument', document }) };
    };
    const limit = { ok: false, code: 'editor.expansion-limit' };
    expect(load(capped(100, [THREE[0]])).result.ok).toBe(true);
    expect(load(capped(100, [THREE[0], THREE[1]])).result).toMatchObject(limit);
    const { target } = load(capped(99, [THREE[0]]));
    // The clipboard's component differs from the document's, so the instance pastes detached.
    const pasted = (list: readonly Stroke[]) => {
      const source = load(capped(1, list)).target;
      const [, instance] = doc(source).pages[0]!.children;
      ok(source, { type: 'copy', ids: [instance!] });
      return target.execute({ type: 'paste', text: source.query({ type: 'clipboard' })! });
    };
    expect(pasted([THREE[1], THREE[2]])).toMatchObject(limit);
    expect(pasted([THREE[1]]).ok).toBe(true);
  });

  it('draws fills as the outline when any stroke has a position', () => {
    const target = editor();
    const list = [THREE[0], { ...THREE[1], align: 'inside' as const }];
    const shape = create(target, 'rectangle', list);
    const frame = create(target, 'frame', list);
    const { nodes } = project(doc(target));
    expect(nodes.get(fillLeafId(shape, 0))!.kind).toBe('path');
    expect(nodes.get(strokeLeafId(shape, 0))!.kind).toBe('primitive');
    expect(nodes.get(strokeLeafId(shape, 1))).toMatchObject({
      kind: 'path',
      style: { stroke: { align: 'inside' } },
    });
    expect(nodes.get(frameBackgroundId(frame))).toMatchObject({ kind: 'path', parentId: frame });
  });

  it('draws a mask source as one leaf', () => {
    const target = editor();
    const source = create(target, 'path');
    const above = create(target, 'rectangle');
    ok(target, { type: 'groupNodes', ids: [source, above], kind: 'maskGroup' });
    expect(project(doc(target)).unitIds.get(source)).toEqual([source]);
  });

  it('counts what an instance adds, and isolates an expanded layer once', () => {
    const target = editor();
    const kids = (['rectangle', 'line', 'path', 'frame'] as const).map((kind) =>
      create(target, kind),
    );
    const root = ok(target, { type: 'createFrame', frame: { ...BOX, width: 300, height: 300 } });
    ok(target, { type: 'moveNodes', ids: kids, parent: root, index: 0 });
    setStrokes(target, root, THREE);
    const symbol = ok(target, { type: 'createSymbol', ids: [root] });
    const instance = ok(target, { type: 'createInstance', symbol });
    const added = () => project(doc(target)).unitIds.get(instance)!.length;
    const count = () =>
      new ExpansionCache().count(doc(target), symbol, node(target, instance) as never);
    expect(count()).toBe(added());
    for (const at of [symbol, ...kids]) {
      override(target, instance, at, { moreStrokes: [...THREE, ...THREE] });
      expect(count()).toBe(added());
      override(target, instance, at, { moreStrokes: [] });
      expect(count()).toBeGreaterThanOrEqual(added());
      ok(target, { type: 'resetInstanceOverrides', id: instance });
    }
    const line = kids[1]!;
    expect(isolates(documentTree(doc(target)), node(target, line))).toBe(false);
    ok(target, { type: 'setNodeProps', id: line, props: { opacity: 0.5 } });
    expect(isolates(documentTree(doc(target)), node(target, line))).toBe(true);
    setStrokes(target, line, [THREE[0]]);
    expect(isolates(documentTree(doc(target)), node(target, line))).toBe(false);
  });
});

describe('V86-A03 commands', () => {
  it('adds the default stroke of each type on top, up to 16', () => {
    const target = editor();
    const shape = create(target, 'rectangle', []);
    const line = create(target, 'line', [THREE[0]]);
    const text = create(target, 'frame', THREE);
    const depth = undoDepth(target);
    ok(target, { type: 'addStroke', ids: [shape, line, text] });
    expect(undoDepth(target)).toBe(depth + 1);
    expect(strokes(target, shape)).toHaveLength(1);
    expect(strokes(target, line)).toHaveLength(2);
    expect(strokes(target, line)[0]).toEqual(THREE[0]);
    expect(strokes(target, text).slice(0, 3)).toEqual(THREE);
    setStrokes(target, shape, Array<Stroke>(MAX_STROKES).fill(THREE[0]));
    const before = doc(target);
    expect(target.execute({ type: 'addStroke', ids: [line, shape] })).toMatchObject({
      ok: false,
      code: 'editor.stroke-limit',
    });
    expect(doc(target)).toBe(before);
  });

  it('patches, removes and moves by the index from the bottom, each one step', () => {
    const target = editor();
    const id = create(target, 'rectangle');
    const other = create(target, 'ellipse', [THREE[0]]);
    const ids = [id, other];
    const step = (command: Command, change = 1) => {
      const depth = undoDepth(target);
      ok(target, command);
      expect(undoDepth(target)).toBe(depth + change);
    };
    step({ type: 'setStroke', ids, index: 1, patch: { width: 7, align: 'inside' } });
    expect(strokes(target, id)[1]).toEqual({ ...THREE[1], width: 7, align: 'inside' });
    expect(strokes(target, other)).toEqual([THREE[0]]);
    step({ type: 'setStroke', ids, index: 1, patch: { width: 7 } }, 0);
    step({ type: 'setStroke', ids, index: 1, patch: { width: 6, align: 'center' } });
    expect(strokes(target, id)).toEqual(THREE);
    step({ type: 'moveStroke', ids, from: 2, to: 0 });
    expect(strokes(target, id)).toEqual([THREE[2], THREE[0], THREE[1]]);
    step({ type: 'moveStroke', ids, from: 1, to: 1 }, 0);
    ok(target, { type: 'undo' });
    step({ type: 'removeStroke', ids, index: 0 });
    expect(strokes(target, id)).toEqual([THREE[1], THREE[2]]);
    expect(node(target, other)).toMatchObject({ stroke: null });
    step({ type: 'removeStroke', ids: [id], index: 1 });
    expect(Object.hasOwn(node(target, id), 'moreStrokes')).toBe(false);
  });

  it('refuses what it cannot apply', () => {
    const target = editor();
    const id = create(target, 'rectangle');
    const group = ok(target, { type: 'groupNodes', ids: [create(target, 'line')], kind: 'group' });
    const at = (command: object) => {
      const result = target.execute(command as Command);
      return result.ok ? null : `${result.code} ${result.path ?? ''}`;
    };
    const ids = [id];
    const invalid = 'editor.invalid-command';
    expect(at({ type: 'addStroke', ids: [] })).toBe(`${invalid} /ids`);
    expect(at({ type: 'addStroke', ids: [group] })).toBe(`${invalid} /ids`);
    expect(at({ type: 'addStroke', ids: ['nope'] })).toBe('editor.unknown-node ');
    expect(at({ type: 'setStroke', ids, index: 3, patch: { width: 1 } })).toBe(`${invalid} /index`);
    expect(at({ type: 'setStroke', ids, index: 0.5, patch: { width: 1 } })).toBe(
      `${invalid} /index`,
    );
    expect(at({ type: 'setStroke', ids, index: 0, patch: null })).toBe(`${invalid} /patch`);
    expect(at({ type: 'setStroke', ids, index: 0, patch: { 'a/b': 1 } })).toBe(
      `${invalid} /patch/a~1b`,
    );
    expect(at({ type: 'setStroke', ids, index: 2, patch: { width: -1 } })).toBe(
      `document.invalid-field /nodes/${id}/moreStrokes/1/width`,
    );
    expect(at({ type: 'removeStroke', ids, index: 3 })).toBe(`${invalid} /index`);
    expect(at({ type: 'moveStroke', ids, from: 0, to: 3 })).toBe(`${invalid} /from`);
    expect(at({ type: 'moveStroke', ids, from: 0, to: -1 })).toBe(`${invalid} /to`);
    const style = (value: object) => at({ type: 'setStyle', ids, style: value });
    expect(style({ stroke: null, strokes: [] })).toBe(`${invalid} /style/strokes`);
    const bad = `document.invalid-field /nodes/${id}/strokes`;
    expect(style({ strokes: 'x' })).toBe(bad);
    expect(style({ strokes: Array(MAX_STROKES + 1).fill(THREE[0]) })).toBe(bad);
    expect(style({ strokes: [THREE[0], null] })).toBe(`${bad}/1`);
    expect(style({ strokes: [{ ...THREE[0], width: -1 }] })).toBe(`${bad}/0/width`);
    expect(style({ strokes: [THREE[0], { ...THREE[0], cap: 'x' }] })).toBe(`${bad}/1/cap`);
    expect(at({ type: 'setStyle', ids: [group], style: { strokes: [] } })).toBe(
      `${invalid} /style/strokes`,
    );
  });

  it('setStyle and setNodeProps change the bottom stroke, and null removes all', () => {
    const target = editor();
    const id = create(target, 'rectangle');
    ok(target, { type: 'setStyle', ids: [id], style: { stroke: { width: 20 } } });
    expect(strokes(target, id)).toEqual([{ ...THREE[0], width: 20 }, THREE[1], THREE[2]]);
    ok(target, { type: 'setStyle', ids: [id], style: { stroke: null } });
    expect(strokes(target, id)).toEqual([]);
    setStrokes(target, id, THREE);
    const depth = undoDepth(target);
    setStrokes(target, id, THREE);
    expect(undoDepth(target)).toBe(depth);
    const props = (value: Loose) => target.execute({ type: 'setNodeProps', id, props: value });
    expect(props({ stroke: THREE[2] }).ok).toBe(true);
    expect(strokes(target, id)).toEqual([THREE[2], THREE[1], THREE[2]]);
    expect(props({ moreStrokes: [THREE[0]] }).ok).toBe(true);
    expect(strokes(target, id)).toEqual([THREE[2], THREE[0]]);
    expect(props({ stroke: null, moreStrokes: [THREE[0]] })).toMatchObject({
      ok: false,
      path: `/nodes/${id}/moreStrokes`,
    });
    expect(props({ stroke: null }).ok).toBe(true);
    expect(Object.hasOwn(node(target, id), 'moreStrokes')).toBe(false);
  });

  it('keeps the bindings on the bottom stroke and drops them when another becomes it', () => {
    const bound = (list: readonly Stroke[]) => {
      const target = editor();
      const id = create(target, 'rectangle', list);
      const variable = (name: string, kind: string, value: unknown) =>
        ok(target, { type: 'createVariable', name, kind, value } as unknown as Command);
      const ink = { variable: variable('ink', 'color', RED) };
      const width = { variable: variable('width', 'number', 12) };
      ok(target, { type: 'bindProperty', ids: [id], key: 'stroke', ref: ink });
      ok(target, { type: 'bindProperty', ids: [id], key: 'strokeWidth', ref: width });
      return { target, id, refs: { stroke: ink, strokeWidth: width } };
    };
    // The second stroke has the values of the variables, so only the rule removes the bindings.
    const twins = [THREE[0], THREE[0], THREE[2]];
    for (const list of [THREE, twins]) {
      const { target, id, refs } = bound(list);
      const bindings = () => node(target, id).bindings;
      ok(target, { type: 'addStroke', ids: [id] });
      ok(target, { type: 'setStroke', ids: [id], index: 1, patch: { join: 'bevel' } });
      ok(target, { type: 'moveStroke', ids: [id], from: 1, to: 3 });
      ok(target, { type: 'moveStroke', ids: [id], from: 0, to: 0 });
      ok(target, { type: 'removeStroke', ids: [id], index: 3 });
      expect(bindings()).toEqual(refs);
      expect(strokes(target, id)[0]).toEqual(THREE[0]);
      ok(target, { type: 'moveStroke', ids: [id], from: 0, to: 1 });
      expect(bindings()).toBeUndefined();
      ok(target, { type: 'undo' });
      ok(target, { type: 'moveStroke', ids: [id], from: 1, to: 0 });
      expect(bindings()).toBeUndefined();
      ok(target, { type: 'undo' });
      expect(bindings()).toEqual(refs);
      ok(target, { type: 'removeStroke', ids: [id], index: 0 });
      expect(bindings()).toBeUndefined();
    }
    const { target, id, refs } = bound(twins);
    ok(target, { type: 'moveStroke', ids: [id], from: 1, to: 0 });
    expect(strokes(target, id)).toEqual(twins);
    expect(node(target, id).bindings).toBeUndefined();
    ok(target, { type: 'undo' });
    expect(node(target, id).bindings).toEqual(refs);
  });
});

describe('V86-A04 hits, colours and bounds', () => {
  /** Outside 10 red, over it inside 5 green, over both centred 4 blue. */
  const SIDES = [
    S(RED, 10, { align: 'outside' }),
    S(GREEN, 5, { align: 'inside' }),
    S(BLUE, 4),
  ] as const;

  it('hits a layer on any stroke and samples the topmost one there', () => {
    for (const kind of ['rectangle', 'ellipse', 'path', 'frame', 'instance'] as const) {
      const target = editor();
      ok(target, { type: 'setViewportSize', width: 800, height: 600 });
      let id: string;
      let left = 100;
      if (kind === 'instance') {
        id = placed(target, SIDES).instance;
        left = 300;
      } else id = create(target, kind, SIDES);
      const page = doc(target).pages[0]!.id;
      const hit = (dx: number) =>
        deepestHit(doc(target), page, { x: left + dx, y: 120 }, 1, () => null) === id;
      expect([hit(-10.5), hit(-9.5), hit(1)], kind).toEqual([false, true, true]);
      const colour = (dx: number) =>
        target.query({ type: 'sampleColor', point: { x: left + dx, y: 120 } });
      expect([-11, -8, -1, 1, 4, 6].map(colour), kind).toEqual([null, RED, BLUE, BLUE, GREEN, RED]);
    }
  });

  it('hits and samples a line on its widest stroke', () => {
    const target = editor();
    ok(target, { type: 'setViewportSize', width: 800, height: 600 });
    const id = create(target, 'line', [S(RED, 30), S(BLUE, 4)]);
    const page = doc(target).pages[0]!.id;
    const point = (dy: number) => ({ x: 130, y: 100 + dy });
    expect(deepestHit(doc(target), page, point(14), 1, () => null)).toBe(id);
    expect(deepestHit(doc(target), page, point(16), 1, () => null)).toBeNull();
    expect([0, 3, 16].map((dy) => target.query({ type: 'sampleColor', point: point(dy) }))).toEqual(
      [BLUE, RED, null],
    );
  });

  it('recolours the topmost stroke of each layer with the eyedropper', () => {
    const target = editor();
    const three = create(target, 'rectangle');
    const two = create(target, 'line', [THREE[0], THREE[1]]);
    const one = create(target, 'ellipse', [THREE[0]]);
    const none = create(target, 'rectangle', []);
    const { gesture } = internalsOf(target);
    const depth = undoDepth(target);
    const picked = { ...GREEN, g: 0.5 };
    expect(gesture.begin()).toBe(true);
    const ids = [three, two, one, none];
    expect(gesture.replace(eyedropperCommands(doc(target), ids, picked, true)).ok).toBe(true);
    gesture.commit();
    expect(undoDepth(target)).toBe(depth + 1);
    expect(strokes(target, three)).toEqual([THREE[0], THREE[1], { ...THREE[2], color: picked }]);
    expect(strokes(target, two)).toEqual([THREE[0], { ...THREE[1], color: picked }]);
    expect(strokes(target, one)).toEqual([{ ...THREE[0], color: picked }]);
    expect(strokes(target, none)).toMatchObject([{ width: 1, color: picked }]);
  });

  it('bounds every stroke, on an instance as drawn', () => {
    const target = editor();
    const grown = (id: string) => BOX.y - visualBounds(doc(target), node(target, id)).y;
    for (const kind of KINDS) {
      const id = create(target, kind, [S(RED, 2), S(BLUE, 20), S(GREEN, 4)]);
      const alone = create(target, kind, [S(BLUE, 20)]);
      expect(grown(id), kind).toBe(grown(alone));
    }
    const { symbol, instance } = placed(target);
    override(target, instance, symbol, { moreStrokes: [S(BLUE, 30)] });
    expect(grown(instance)).toBe(15);
    override(target, instance, symbol, { moreStrokes: [] });
    expect(grown(instance)).toBe(6);
  });

  it('spans the strokes and the content of a frame that does not clip (V-84)', () => {
    const target = editor();
    const id = create(target, 'frame', [S(RED, 2), S(BLUE, 20)]);
    ok(target, {
      type: 'createRectangle',
      frame: { x: BOX.x, y: BOX.y - 50, width: 10, height: 10 },
      stroke: null,
      parent: id,
    });
    const box = () => visualBounds(doc(target), node(target, id));
    expect(BOX.y - box().y).toBe(10);
    ok(target, { type: 'setNodeProps', id, props: { clipContent: false } });
    expect(BOX.y - box().y).toBe(50);
    expect(BOX.x - box().x).toBe(10);
  });

  it('picks a segment of an edited path within its widest stroke', () => {
    const target = editor();
    const id = create(target, 'path', [S(RED, 2), S(BLUE, 24)]);
    ok(target, { type: 'setStyle', ids: [id], style: { fill: null } });
    ok(target, { type: 'enterPathEdit', id });
    const state = target.query({ type: 'pathEdit' })!;
    const kind = (x: number) => pathTargetAt(doc(target), state, { x, y: 120 }, 1, 1)?.kind;
    expect([kind(89), kind(87)]).toEqual(['segment', undefined]);
  });
});

describe('V86-A04 other edits', () => {
  const mirrored = { ...LINEAR, transform: [-1, 0, 0, 1, 1, 0] as Gradient['transform'] };
  const PAINTED = [S(LINEAR, 12), S(LINEAR, 4)] as const;
  const colours = (list: readonly Stroke[]) => list.map(({ color }) => color);

  it('flips every gradient, and an instance draws its strokes mirrored', () => {
    const target = editor();
    const id = create(target, 'rectangle', PAINTED);
    ok(target, { type: 'flipNodes', ids: [id], axis: 'horizontal' });
    expect(colours(strokes(target, id))).toEqual([mirrored, mirrored]);
    ok(target, { type: 'flipNodes', ids: [id], axis: 'horizontal' });
    expect(colours(strokes(target, id))).toEqual([LINEAR, LINEAR]);

    const { symbol, instance } = placed(target, PAINTED);
    ok(target, { type: 'flipNodes', ids: [instance], axis: 'horizontal' });
    ok(target, { type: 'copyStyle', id: instance });
    const taken = create(target, 'rectangle', []);
    ok(target, { type: 'pasteStyle', ids: [taken] });
    expect(colours(strokes(target, taken))).toEqual([mirrored, mirrored]);
    // Pasted back, the strokes equal the drawn ones, so no override is stored.
    ok(target, { type: 'pasteStyle', ids: [instance] });
    expect(heldOverride(target, instance, symbol)).toBeUndefined();
    // Another list is stored in the component's space.
    const other = create(target, 'rectangle', [S(LINEAR, 12), S(RED, 3), S(LINEAR, 1)]);
    ok(target, { type: 'copyStyle', id: other });
    ok(target, { type: 'pasteStyle', ids: [instance] });
    expect(heldOverride(target, instance, symbol)).toMatchObject({
      stroke: { color: mirrored },
      moreStrokes: [{ color: RED }, { color: mirrored }],
    });
    ok(target, { type: 'detachInstances', ids: [instance] });
    expect(strokes(target, instance)).toEqual(strokes(target, other));
  });

  it('mirrors once in a gesture that updates often', () => {
    const target = editor();
    const id = create(target, 'rectangle', PAINTED);
    const { gesture } = internalsOf(target);
    gesture.begin();
    for (let i = 0; i < 3; i += 1) {
      const result = gesture.edit({
        kind: 'mirror',
        x: true,
        y: false,
        scaled: { x: false, y: false },
        frames: [{ id, frame: BOX }],
      });
      expect(result.ok).toBe(true);
    }
    gesture.commit();
    expect(colours(strokes(target, id))).toEqual([mirrored, mirrored]);
  });

  it('copies the whole list, in both directions', () => {
    const target = editor();
    const three = create(target, 'rectangle');
    const one = create(target, 'ellipse', [THREE[1]]);
    const paste = (from: string, to: string) => {
      ok(target, { type: 'copyStyle', id: from });
      ok(target, { type: 'pasteStyle', ids: [to] });
    };
    paste(three, one);
    expect(strokes(target, one)).toEqual(THREE);
    setStrokes(target, one, [THREE[1]]);
    paste(one, three);
    expect(strokes(target, three)).toEqual([THREE[1]]);
    const line = create(target, 'line');
    const none = create(target, 'rectangle', []);
    paste(none, line);
    expect(strokes(target, line)).toEqual(THREE);
    const { symbol, instance } = placed(target);
    paste(one, instance);
    expect(heldOverride(target, instance, symbol)).toMatchObject({
      stroke: THREE[1],
      moreStrokes: [],
    });
    paste(none, instance);
    expect(heldOverride(target, instance, symbol)).toMatchObject({ stroke: null, moreStrokes: [] });
    // Over a stored null stroke, one stroke does not bring the component's upper ones back.
    override(target, instance, symbol, { stroke: null, moreStrokes: THREE.slice(1) });
    expect(heldOverride(target, instance, symbol)).not.toHaveProperty('moreStrokes');
    paste(one, instance);
    ok(target, { type: 'copyStyle', id: instance });
    ok(target, { type: 'pasteStyle', ids: [none] });
    expect(strokes(target, none)).toEqual([THREE[1]]);
    const source = create(target, 'symbol');
    paste(source, instance);
    expect(heldOverride(target, instance, symbol)).toBeUndefined();
  });

  it('drops an override equal to the source, and keeps the others through later edits', () => {
    const target = editor();
    const { symbol, instance } = placed(target, [THREE[0]]);
    const held = () => heldOverride(target, instance, symbol);
    override(target, instance, symbol, { moreStrokes: [] });
    expect(held()).toBeUndefined();
    override(target, instance, symbol, { moreStrokes: [THREE[1]] });
    ok(target, { type: 'setNodeProps', id: symbol, props: { opacity: 0.5 } });
    ok(target, { type: 'setNodeProps', id: instance, props: { name: 'x' } });
    expect(held()).toEqual({ moreStrokes: [THREE[1]] });
    ok(target, { type: 'copy', ids: [instance] });
    const copy = ok(target, { type: 'paste' });
    expect(heldOverride(target, copy, symbol)).toEqual({ moreStrokes: [THREE[1]] });
    override(target, instance, symbol, { moreStrokes: [] });
    expect(held()).toBeUndefined();
    setStrokes(target, symbol, THREE);
    override(target, instance, symbol, { moreStrokes: [] });
    expect(held()).toEqual({ moreStrokes: [] });
    override(target, instance, symbol, { moreStrokes: THREE.slice(1) });
    expect(held()).toBeUndefined();
  });

  it('keeps what an instance drew when it is detached or pasted without its component', () => {
    for (const props of [{ stroke: null }, { moreStrokes: [] }, { moreStrokes: [THREE[1]] }]) {
      const target = editor();
      const { symbol, instance } = placed(target);
      override(target, instance, symbol, props);
      const expected = 'stroke' in props ? [] : [THREE[0], ...props.moreStrokes];
      ok(target, { type: 'copy', ids: [instance] });
      const text = target.query({ type: 'clipboard' })!;
      const elsewhere = editor();
      const pasted = ok(elsewhere, { type: 'paste', text });
      expect(node(elsewhere, pasted).type).toBe('frame');
      expect(strokes(elsewhere, pasted)).toEqual(expected);
      ok(target, { type: 'detachInstances', ids: [instance] });
      expect(strokes(target, instance)).toEqual(expected);
    }
  });

  it('keeps every stroke in a duplicate and in a boolean result', () => {
    const target = editor();
    const id = create(target, 'rectangle');
    expect(strokes(target, ok(target, { type: 'duplicateNodes', ids: [id] }))).toEqual(THREE);
    const other = create(target, 'ellipse', []);
    const union = ok(target, { type: 'booleanNodes', ids: [id, other], op: 'union' });
    expect(strokes(target, union)).toEqual(THREE);
  });
});
