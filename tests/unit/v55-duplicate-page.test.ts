import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  parseDocument,
  serializeDocument,
  validateDocument,
  type DocumentV8,
  type NodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type EditorEvent,
} from '../../packages/editor-core/src/index.js';
import { expandInstance } from '../../packages/editor-core/src/expansion.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';

// V-55 (docs/plans/viz-v55-duplicate-page-contract.md): `duplicatePage` copies a page exactly
// (V55-A1), renames symbol references (V55-A2), refuses cleanly (V55-A3) and undoes back to the
// original page (V55-A4). No editor here has a text layout port.

type Json = Record<string, unknown>;
type Raw = { pages: (Json & { id: string; children: string[] })[]; nodes: Record<string, Json> };

const START = { horizontal: 'start', vertical: 'start' };
const ink = { r: 0.2, g: 0.4, b: 0.6, a: 1 };
const solid = { paint: ink, visible: true, opacity: 1, blendMode: 'normal' };
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const image = createHash('sha256').update(PNG).digest('hex');

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const node = (id: string, parent: string, type: string, frame: Json, extra: Json = {}): Json => ({
  id,
  name: id,
  parent,
  frame,
  rotation: 0,
  constraints: START,
  opacity: 1,
  visible: true,
  effects: [],
  blendMode: 'children' in extra || type === 'instance' ? 'passThrough' : 'normal',
  type,
  ...extra,
});
const rect = (id: string, parent: string, frame = box(0, 0, 10, 10), extra: Json = {}) =>
  node(id, parent, 'rectangle', frame, {
    cornerRadii: [0, 0, 0, 0],
    fills: [solid],
    stroke: null,
    ...extra,
  });
const instance = (id: string, parent: string, symbol: string, extra: Json = {}) =>
  node(id, parent, 'instance', box(0, 0, 60, 30), { symbol, textOverrides: {}, ...extra });

/**
 * `page-1` holds the V-37 fixture (a component set, a source, an instance with overrides) and one
 * node of each kind a refit, a layout or a measurement could change; `lib` holds a source an
 * instance of `page-1` uses, and an instance of a `page-1` source; `last` is empty.
 */
function rich(): Raw {
  const raw = JSON.parse(
    readFileSync(
      path.join(import.meta.dirname, '../fixtures/v37-variants/variants.v8.json'),
      'utf8',
    ),
  ) as Raw;
  const text = raw.nodes.t1!;
  const added = [
    node('outer', 'page-1', 'frame', box(0, 300, 200, 200), {
      children: ['inner'],
      fills: [],
      stroke: null,
    }),
    node('inner', 'outer', 'frame', box(5, 5, 90, 90), {
      children: ['n-hidden', 'n-locked'],
      fills: [],
      stroke: null,
      layoutGrids: [],
    }),
    rect('n-hidden', 'inner', box(1, 1, 5, 5), { visible: false }),
    rect('n-locked', 'inner', box(2, 2, 5, 5), { locked: true }),
    // Neither group fits its children: a refit would change it.
    node('n-group', 'page-1', 'group', box(300, 300, 77, 77), { children: ['bound'] }),
    rect('bound', 'n-group', box(3, 4, 10, 10), { bindings: { fill: { style: 'style-1' } } }),
    node('mask', 'page-1', 'maskGroup', box(500, 300, 70, 70), { children: ['shape', 'photo'] }),
    node('shape', 'mask', 'path', box(0, 0, 10, 10), {
      path: {
        fillRule: 'nonzero',
        verbs: ['move', 'line', 'line', 'close'],
        points: [0, 0, 1, 0, 0, 1],
      },
      fills: [solid],
      stroke: null,
    }),
    rect('photo', 'mask', box(0, 0, 10, 10), {
      fills: [{ ...solid, paint: { kind: 'image', image, scaleMode: 'fill', scale: 1 } }],
    }),
    // Children out of position order: a layout pass or a drop order would change both.
    node('auto', 'page-1', 'frame', box(0, 600, 200, 50), {
      children: ['n-right', 'n-left', 'label'],
      fills: [],
      stroke: null,
      autoLayout: {
        direction: 'horizontal',
        gap: 4,
        padding: [0, 0, 0, 0],
        primaryAlign: 'start',
        counterAlign: 'start',
      },
      layoutSizing: { horizontal: 'hug', vertical: 'fixed' },
    }),
    rect('n-right', 'auto', box(100, 0, 10, 10)),
    rect('n-left', 'auto', box(0, 0, 10, 10)),
    { ...text, id: 'label', name: 'label', parent: 'auto', sizing: 'autoWidth' },
    instance('plain', 'page-1', 'sP', { overrides: { sP: { fills: [solid] } } }),
    instance('far', 'page-1', 'libSource', { textOverrides: {} }),
    node('libSource', 'lib', 'symbol', box(0, 0, 60, 30), {
      children: ['libRect'],
      fills: [],
      stroke: null,
    }),
    rect('libRect', 'libSource'),
    instance('back', 'lib', 'sP'),
  ];
  for (const entry of added) raw.nodes[entry.id as string] = entry;
  const page = raw.pages[0]!;
  return {
    ...raw,
    colorStyles: [{ id: 'style-1', name: 'Ink', paint: ink }],
    images: {
      [image]: { mimeType: 'image/png', width: 1, height: 1, data: PNG.toString('base64') },
    },
    pages: [
      {
        ...page,
        children: [...page.children, 'outer', 'n-group', 'mask', 'auto', 'plain', 'far'],
        guides: [{ axis: 'x', value: 12 }],
        background: ink,
        grid: { size: 8, color: ink },
      },
      { id: 'lib', name: 'Library', children: ['libSource', 'back'] },
      { id: 'last', name: 'Last', children: [] },
    ],
  } as Raw;
}

function open(document: unknown, ids = createCounterIdSource('n')) {
  return createEditor({ document, ids });
}
const documentOf = (editor: Editor): DocumentV8 => editor.query({ type: 'document' });
const activeOf = (editor: Editor) => editor.query({ type: 'activePage' });
function ok(editor: Editor, command: Command): readonly string[] {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

/** The page's node IDs, a parent before its children. */
function idsOf(document: DocumentV8, page: string): string[] {
  const visit = (id: string): string[] => {
    const entry = document.nodes[id]!;
    return [id, ...('children' in entry ? entry.children.flatMap(visit) : [])];
  };
  return document.pages.find((entry) => entry.id === page)!.children.flatMap(visit);
}

/** Original ID to copy ID, by position. */
function pairs(document: DocumentV8, page: string, copy: string): Map<string, string> {
  const from = [page, ...idsOf(document, page)];
  const to = [copy, ...idsOf(document, copy)];
  expect(to).toHaveLength(from.length);
  return new Map(from.map((id, i) => [id, to[i]!]));
}

/** `value` with every string and key that names an original replaced by its copy. */
function rename(value: unknown, ids: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') return ids.get(value) ?? value;
  if (Array.isArray(value)) return value.map((entry) => rename(entry, ids));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      ids.get(key) ?? key,
      key === 'name' ? entry : rename(entry, ids),
    ]),
  );
}

describe('V55-A1 an exact copy', () => {
  it('copies every node and page field after the original, and nothing else changes', () => {
    const editor = open(rich());
    ok(editor, { type: 'setSelection', ids: ['outer'] });
    const before = documentOf(editor);
    const [copy, ...rest] = ok(editor, { type: 'duplicatePage', id: 'page-1' });
    expect(rest).toEqual([]);
    const after = documentOf(editor);

    expect(after.pages.map((page) => page.id)).toEqual(['page-1', copy, 'lib', 'last']);
    const ids = pairs(after, 'page-1', copy!);
    expect(ids.size).toBe(24);
    expect(after.pages[1]).toEqual({
      ...(rename(before.pages[0], ids) as object),
      name: 'Page 1 copy',
    });
    for (const [from, to] of [...ids].slice(1)) {
      expect(Object.hasOwn(before.nodes, to)).toBe(false);
      expect(after.nodes[to], from).toEqual(rename(before.nodes[from], ids));
    }
    // The page's ID is drawn first, then its nodes in pre-order.
    expect([...ids.values()]).toEqual([...ids.values()].map((_, i) => `n${i + 1}`));

    // The originals and the tables are the same objects.
    for (const id of Object.keys(before.nodes)) expect(after.nodes[id]).toBe(before.nodes[id]);
    expect(Object.keys(after.nodes)).toHaveLength(Object.keys(before.nodes).length + 23);
    expect(after.pages[0]).toBe(before.pages[0]);
    expect(after.colorStyles).toEqual(before.colorStyles);
    expect(after.images).toEqual(before.images);
    expect(activeOf(editor)).toBe('page-1');
    expect(editor.getSnapshot().selection).toEqual(['outer']);
    expect(editor.query({ type: 'history' })).toEqual({ undoDepth: 1, redoDepth: 0 });

    expect(validateDocument(after)).toMatchObject({ ok: true });
    const parsed = parseDocument(serializeDocument(after));
    expect(parsed.ok && parsed.document).toEqual(after);
  });

  it('copies an empty page and names each copy so that no two match', () => {
    const editor = open(rich());
    const names = () => documentOf(editor).pages.map((page) => page.name);
    const [first] = ok(editor, { type: 'duplicatePage', id: 'last' });
    expect(documentOf(editor).pages.at(-1)).toEqual({ id: first, name: 'Last copy', children: [] });
    ok(editor, { type: 'duplicatePage', id: 'last' });
    ok(editor, { type: 'duplicatePage', id: first! });
    expect(names().slice(2)).toEqual(['Last', 'Last copy 2', 'Last copy', 'Last copy copy']);
    ok(editor, { type: 'renamePage', id: 'lib', name: 'Last copy 3' });
    ok(editor, { type: 'duplicatePage', id: 'last' });
    expect(names()[3]).toBe('Last copy 4');
  });
});

describe('V55-A2 symbols', () => {
  it('links copied instances to the copied sources and leaves the others alone', () => {
    const editor = open(rich());
    const [copy] = ok(editor, { type: 'duplicatePage', id: 'page-1' });
    const document = documentOf(editor);
    const ids = pairs(document, 'page-1', copy!);
    const at = (id: string) => document.nodes[id] as Extract<NodeV8, { type: 'instance' }>;
    const linked = at(ids.get('inst1')!);
    expect(linked.symbol).toBe(ids.get('sA'));
    expect(Object.keys(linked.textOverrides)).toEqual([ids.get('t1')]);
    expect(Object.keys(linked.overrides!).sort()).toEqual(
      ['r1', 'sA', 't1'].map((id) => ids.get(id)!).sort(),
    );
    expect(at(ids.get('far')!).symbol).toBe('libSource');
    expect(at('back').symbol).toBe('sP');
    expect(at('inst1').symbol).toBe('sA');

    const plain = at(ids.get('plain')!);
    expect(plain.symbol).toBe(ids.get('sP'));
    expect(Object.keys(plain.overrides!)).toEqual([ids.get('sP')]);

    // Editing a copied source changes what the copied instance shows, not the original one.
    const shown = (id: string) => expandInstance(documentOf(editor), id);
    const [original, copied] = [shown('inst1'), shown(ids.get('inst1')!)];
    expect(copied).toMatchObject({ ok: true });
    ok(editor, {
      type: 'setFrames',
      frames: [{ id: ids.get('r1')!, frame: box(0, 0, 25, 20) }],
    });
    expect(shown(ids.get('inst1')!)).not.toEqual(copied);
    expect(shown('inst1')).toEqual(original);

    // Deleting the copied sources detaches the copied instances only.
    ok(editor, { type: 'deleteNodes', ids: [ids.get('set1')!] });
    const next = documentOf(editor);
    expect(next.nodes[ids.get('inst1')!]!.type).toBe('frame');
    expect(next.nodes.inst1).toBe(document.nodes.inst1);
  });
});

describe('V55-A3 refusals', () => {
  /** Editor and a count of the IDs drawn after its construction. */
  function counted(document: unknown, limit = Infinity) {
    const counter = { drawn: 0 };
    const editor = open(document, () => {
      counter.drawn += 1;
      return counter.drawn > limit ? 'taken' : `new-${counter.drawn}`;
    });
    counter.drawn = 0;
    return { editor, counter };
  }

  /** Page k + 1 holds `perPage[k]` instances of `s`, each of 1,000 scene nodes. */
  function capped(perPage: readonly number[]) {
    const nodes: Record<string, Json> = {};
    const children = Array.from({ length: 998 }, (_, n) => `r-${n + 1}`);
    for (const id of children) nodes[id] = rect(id, 's');
    nodes.s = node('s', 'p-1', 'symbol', box(0, 0, 10, 10), { children, fills: [], stroke: null });
    const pages = perPage.map((count, k) => {
      const page = `p-${k + 1}`;
      const ids = Array.from({ length: count }, (_, n) => `i-${k + 1}-${n + 1}`);
      for (const id of ids) nodes[id] = instance(id, page, 's', { frame: box(0, 0, 10, 10) });
      return { id: page, name: page, children: k === 0 ? ['s', ...ids] : ids };
    });
    return { schemaVersion: 8, id: 'cap', pages, nodes };
  }

  it.each<[string, unknown, object]>([
    ['an unknown page', 'zz', { code: 'editor.unknown-page' }],
    ['a node', 'outer', { code: 'editor.unknown-page' }],
    ['a number', 3, { code: 'editor.invalid-command', path: '/id' }],
  ])('refuses %s and draws no ID', (_name, id, failure) => {
    const { editor, counter } = counted(rich());
    const before = documentOf(editor);
    expect(editor.execute({ type: 'duplicatePage', id } as Command)).toEqual({
      ok: false,
      ...failure,
    });
    expect(documentOf(editor)).toBe(before);
    expect(counter.drawn).toBe(0);
  });

  const hundreds = Array<number>(8).fill(100);
  // Each document is at 1,000 instances of 1,000 scene nodes, the cap.
  it.each([
    ['the last page', [100, ...hundreds, 99, 1], 'p-11', '/nodes/i-11-1'],
    ['an earlier page whose copy fits', [99, ...hundreds, 1, 100], 'p-10', '/nodes/i-11-100'],
  ])('over the total expansion cap, %s names the crossing instance', (_name, pages, id, at) => {
    const { editor, counter } = counted(capped(pages));
    const before = documentOf(editor);
    expect(editor.execute({ type: 'duplicatePage', id })).toEqual({
      ok: false,
      code: 'editor.expansion-limit',
      path: at,
    });
    expect(documentOf(editor)).toBe(before);
    expect(counter.drawn).toBe(0);
  });

  it('an ID source without fresh IDs is editor.duplicate-id and changes nothing', () => {
    const { editor } = counted(rich(), 1);
    ok(editor, { type: 'addPage' });
    const before = documentOf(editor);
    expect(editor.execute({ type: 'duplicatePage', id: 'page-1' })).toMatchObject({
      ok: false,
      code: 'editor.duplicate-id',
    });
    expect(documentOf(editor)).toBe(before);
  });
});

describe('V55-A4 undo and redo', () => {
  it('undoes from the copy to the original page, projected once', () => {
    const editor = open(rich());
    const renderer = new RecordingRenderer();
    const events: EditorEvent[] = [];
    editor.attachRenderer(renderer);
    editor.subscribe((event) => events.push(event));
    const before = documentOf(editor);
    const [copy] = ok(editor, { type: 'duplicatePage', id: 'page-1' });
    ok(editor, { type: 'setActivePage', id: copy! });
    const after = documentOf(editor);
    const calls = renderer.calls.length;
    events.length = 0;

    ok(editor, { type: 'undo' });
    expect(documentOf(editor)).toBe(before);
    // By the M1 rule alone it would be `lib`, now at the copy's index.
    expect(activeOf(editor)).toBe('page-1');
    const scene = renderer.calls.slice(calls).filter((call) => call.method !== 'setCamera');
    expect(scene).toHaveLength(1);
    expect(scene[0]).toMatchObject({ method: 'replaceSnapshot', result: { status: 'applied' } });
    expect(renderer.mirror.readRetainedScene()!.version.identity.pageId).toBe('page-1');
    expect(events.filter((event) => event.type !== 'diagnostic')).toMatchObject([
      { type: 'document', cause: 'undo' },
      { type: 'session', field: 'activePage' },
    ]);

    ok(editor, { type: 'redo' });
    expect(documentOf(editor)).toBe(after);
    expect(activeOf(editor)).toBe('page-1');
  });

  it('undone while another page is active, it stays there', () => {
    const editor = open(rich());
    ok(editor, { type: 'duplicatePage', id: 'page-1' });
    ok(editor, { type: 'setActivePage', id: 'last' });
    ok(editor, { type: 'undo' });
    expect(activeOf(editor)).toBe('last');
  });
});
