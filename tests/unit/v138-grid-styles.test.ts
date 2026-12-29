import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type DocumentCommand,
  type Editor,
  type ExtensionTool,
  type ToolApi,
} from '@vector-studio/editor-core';
import {
  FORMAT_REVISION,
  parseDocument,
  serializeDocument,
  validateDocument,
  validateFragmentTree,
  type DocumentV8,
  type LayoutGrid,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-138 contract (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md), part
// C, V138-A11: the document's grid styles, their format revision, commands, bindings and copies.
// After every command the document passes `validateDocument`.

const RED = { r: 1, g: 0, b: 0, a: 0.1 };
const GRID: LayoutGrid = { type: 'grid', size: 10, color: RED, visible: true };
const COLUMNS: LayoutGrid = {
  type: 'columns',
  count: 5,
  align: 'stretch',
  size: 100,
  gutter: 20,
  offset: 20,
  color: RED,
  visible: true,
};
const ROWS: LayoutGrid = { ...COLUMNS, type: 'rows', count: 3, visible: false };
const TEXT = { family: 'Inter', size: 10, letterSpacing: 0, lineHeight: 1.2 } as const;
const LOOK: readonly LayoutGrid[] = [COLUMNS, GRID];

let held: ToolApi | null = null;
const holdTool: ExtensionTool = {
  id: 'ext.hold',
  input(event, api) {
    if (event.kind !== 'pointerdown') return false;
    held = api;
    return true;
  },
  reset() {},
};

const editor = (): Editor =>
  createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    extensions: [{ id: 'ext.hold', tools: [holdTool] }],
  });
const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
const styles = (target: Editor) => doc(target).gridStyles;
const grids = (target: Editor, id: string) =>
  (doc(target).nodes[id] as { layoutGrids?: readonly LayoutGrid[] }).layoutGrids;
const refOf = (target: Editor, id: string) => doc(target).nodes[id]?.bindings?.gridStyle;

function run(target: Editor, command: unknown) {
  const result = target.execute(command as Command);
  const check = validateDocument(JSON.parse(JSON.stringify(doc(target))));
  expect(check.ok ? null : check, (command as Command).type).toBeNull();
  return result;
}

function ok(target: Editor, command: Command): readonly string[] {
  const result = run(target, command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

/** Runs `command`, which is one undo step, and gives its IDs. */
function step(target: Editor, command: Command): readonly string[] {
  const before = depth(target);
  const ids = ok(target, command);
  expect(depth(target), command.type).toBe(before + 1);
  return ids;
}

/** The failure of a command that changes nothing, as `code path`. */
function refused(target: Editor, command: unknown): string | null {
  const before = doc(target);
  const result = run(target, command);
  expect(doc(target)).toBe(before);
  return result.ok ? null : `${result.code}${result.path === undefined ? '' : ` ${result.path}`}`;
}

const box = (x: number) => ({ x, y: 0, width: 100, height: 100 });
const frame = (target: Editor, x = 0) => ok(target, { type: 'createFrame', frame: box(x) })[0]!;
const rect = (target: Editor, x = 0) =>
  ok(target, { type: 'createRectangle', frame: box(x), fill: { ...RED, a: 1 } })[0]!;
const setGrids = (id: string, layoutGrids: readonly LayoutGrid[]): DocumentCommand => ({
  type: 'setNodeProps',
  id,
  props: { layoutGrids },
});
const makeStyle = (target: Editor, list: readonly LayoutGrid[] = LOOK) =>
  ok(target, { type: 'createGridStyle', name: 'Page', grids: list })[0]!;
const bindCommand = (ids: readonly string[], style: string | null): Command => ({
  type: 'bindProperty',
  ids,
  key: 'gridStyle',
  ref: style === null ? null : { style },
});

function bound(list: readonly LayoutGrid[] = LOOK) {
  const target = editor();
  const id = frame(target);
  const styleId = makeStyle(target, list);
  expect(step(target, bindCommand([id], styleId))).toEqual([id]);
  expect(refOf(target, id)).toEqual({ style: styleId });
  expect(grids(target, id)).toEqual(list);
  return { target, id, styleId };
}

/** A component, bound to a grid style, and an instance of it. */
function component(target: Editor) {
  const source = ok(target, { type: 'createSymbol', ids: [rect(target)] })[0]!;
  const instance = ok(target, { type: 'createInstance', symbol: source, frame: box(300) })[0]!;
  const style = makeStyle(target);
  ok(target, bindCommand([source], style));
  return { source, instance, style };
}

describe('V138-A11 the document', () => {
  const failure = (value: unknown) => {
    const result = validateDocument(JSON.parse(JSON.stringify(value)));
    return result.ok ? null : `${result.code} ${result.path}`;
  };
  const good = { id: 's1', name: 'S', grids: LOOK };
  const base = doc(editor());
  const at = (entry: unknown) => failure({ ...base, gridStyles: [entry] });

  it('round-trips in the canonical key order, and an absent table stays absent', () => {
    const { target, id } = bound([GRID, COLUMNS, ROWS]);
    const shadow = { kind: 'layerBlur', visible: true, radius: 4 } as const;
    const effect = ok(target, { type: 'createEffectStyle', name: 'E', effects: [shadow] })[0]!;
    ok(target, {
      type: 'bindProperty',
      ids: [id],
      key: 'effectStyle',
      ref: { style: effect },
    });
    ok(target, { type: 'createVariable', name: 'V', kind: 'number', value: 1 });
    const json = serializeDocument(doc(target));
    const back = parseDocument(json);
    expect(back.ok && back.document).toEqual(doc(target));
    expect(back.ok && serializeDocument(back.document)).toBe(json);
    const raw = JSON.parse(json) as DocumentV8;
    expect(Object.keys(raw).slice(3, 6)).toEqual(['effectStyles', 'gridStyles', 'variables']);
    const entry = raw.gridStyles![0]!;
    expect(Object.keys(entry)).toEqual(['id', 'name', 'grids']);
    expect(Object.keys(entry.grids[0]!)).toEqual(['type', 'size', 'color', 'visible']);
    expect(Object.keys(entry.grids[1]!)).toEqual([
      'type',
      'count',
      'align',
      'size',
      'gutter',
      'offset',
      'color',
      'visible',
    ]);
    expect(Object.keys(raw.nodes[id]!.bindings!)).toEqual(['effectStyle', 'gridStyle']);
    expect(serializeDocument(base)).not.toMatch(/gridStyle|formatRevision/u);
  });

  it('refuses each bad value at its path', () => {
    expect(at(good)).toBeNull();
    expect(at({ ...good, grids: Array.from({ length: 16 }, () => GRID) })).toBeNull();
    const many = Array.from({ length: 1001 }, (_, i) => ({ ...good, id: `m${i}` }));
    for (const table of [[], {}, many]) {
      expect(failure({ ...base, gridStyles: table })).toBe('document.invalid-field /gridStyles');
    }
    expect(failure({ ...base, gridStyles: many.slice(1) })).toBeNull();
    expect(at({ ...good, name: '' })).toBe('document.invalid-field /gridStyles/0/name');
    expect(at({ ...good, more: 1 })).toBe('document.invalid-field /gridStyles/0/more');
    const list = '/gridStyles/0/grids';
    for (const [value, where] of [
      [undefined, list],
      [{}, list],
      [[], list],
      [Array.from({ length: 17 }, () => GRID), list],
      [[GRID, { ...GRID, size: 0 }], `${list}/1/size`],
      [[{ ...COLUMNS, count: 1.5 }], `${list}/0/count`],
      [[{ ...COLUMNS, align: 'left' }], `${list}/0/align`],
      [[{ ...GRID, type: 'dots' }], `${list}/0/type`],
      [[{ ...GRID, color: { ...RED, r: 2 } }], `${list}/0/color/r`],
      [[{ ...GRID, gutter: 1 }], `${list}/0/gutter`],
    ] as const) {
      expect(at({ ...good, grids: value }), where).toBe(`document.invalid-field ${where}`);
    }
  });

  it('keeps IDs unique against pages, nodes and the other tables', () => {
    const { target, id, styleId } = bound();
    const color = ok(target, { type: 'createColorStyle', name: 'C', paint: RED })[0]!;
    const blur = { kind: 'layerBlur', visible: true, radius: 4 } as const;
    const effect = ok(target, { type: 'createEffectStyle', name: 'E', effects: [blur] })[0]!;
    const variable = ok(target, {
      type: 'createVariable',
      name: 'V',
      kind: 'number',
      value: 1,
    })[0]!;
    const mode = ok(target, { type: 'addVariableMode', name: 'Dark' })[0]!;
    const text = ok(target, { type: 'createTextStyle', name: 'T', style: TEXT })[0]!;
    const document = doc(target);
    const add = (entry: string) =>
      failure({ ...document, gridStyles: [...document.gridStyles!, { ...good, id: entry }] });
    expect(add('s1')).toBeNull();
    for (const taken of [id, document.pages[0]!.id, color, text, effect, styleId]) {
      expect(add(taken)).toBe('document.duplicate-id /gridStyles/1/id');
    }
    // The variables claim theirs after the grid styles.
    expect(add(mode)).toBe('document.duplicate-id /variables/modes/1/id');
    expect(add(variable)).toBe('document.duplicate-id /variables/items/0/id');
  });

  it('checks a binding: node type, target, kind and value', () => {
    const { target, id, styleId } = bound([COLUMNS, GRID]);
    const color = ok(target, { type: 'createColorStyle', name: 'C', paint: RED })[0]!;
    const variable = ok(target, {
      type: 'createVariable',
      name: 'V',
      kind: 'number',
      value: 1,
    })[0]!;
    const shape = rect(target, 200);
    const document = doc(target);
    const with_ = (bindings: object, more: object = {}, node = id) =>
      failure({
        ...document,
        nodes: { ...document.nodes, [node]: { ...document.nodes[node]!, bindings, ...more } },
      });
    const own = { gridStyle: { style: styleId } };
    const where = `/nodes/${id}/bindings/gridStyle`;
    expect(with_(own)).toBeNull();
    for (const ref of [{ style: 'gone' }, { variable: 'gone' }]) {
      expect(with_({ gridStyle: ref })).toBe(`document.dangling-reference ${where}`);
    }
    for (const ref of [{ style: color }, { variable }]) {
      expect(with_({ gridStyle: ref })).toBe(`document.invalid-field ${where}`);
    }
    expect(with_({ effectStyle: { style: styleId } })).toBe(
      `document.invalid-field /nodes/${id}/bindings/effectStyle`,
    );
    expect(with_(own, {}, shape)).toBe(`document.invalid-field /nodes/${shape}/bindings/gridStyle`);
    const lists: readonly (readonly object[])[] = [
      [],
      [COLUMNS],
      [GRID, COLUMNS],
      [COLUMNS, { ...GRID, size: 11 }],
      [COLUMNS, { ...GRID, visible: false }],
      ...(['r', 'g', 'b', 'a'] as const).map((key) => [
        COLUMNS,
        { ...GRID, color: { ...RED, [key]: 0.5 } },
      ]),
      ...[
        { type: 'rows' },
        { count: 4 },
        { align: 'start' },
        { size: 99 },
        { gutter: 1 },
        { offset: 1 },
        { visible: false },
        { color: { ...RED, a: 1 } },
      ].map((change) => [{ ...COLUMNS, ...change }, GRID]),
    ];
    for (const layoutGrids of lists) {
      expect(with_(own, { layoutGrids }), JSON.stringify(layoutGrids)).toBe(
        `document.invalid-field ${where}`,
      );
    }
  });

  it('is read only at v8 and never in a fragment', () => {
    const { pages, nodes, gridStyles } = doc(bound().target);
    const empty = { id: 'd', pages: [{ id: 'p', name: 'P', children: [] }], nodes: {} };
    const parse = (value: object) => parseDocument(JSON.stringify(value));
    expect(parse({ schemaVersion: 8, ...empty, gridStyles }).ok).toBe(true);
    expect(parse({ schemaVersion: 7, ...empty }).ok).toBe(true);
    expect(parse({ schemaVersion: 7, ...empty, gridStyles })).toMatchObject({
      code: 'document.invalid-field',
      path: '/gridStyles',
    });
    const fragment = { schemaVersion: 8, id: 'f', pages, nodes };
    expect(validateFragmentTree(fragment as never).ok).toBe(true);
    expect(validateFragmentTree({ ...fragment, gridStyles }).ok).toBe(false);
  });
});

describe('V138-A11 the format revision', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-138 grid styles')!;
  const newer = { ok: false, code: 'document.newer-version' };
  const styled = doc(bound().target);

  it('is 13 with the table, bound or not, and none without it', () => {
    expect(rule.revision).toBe(13);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(13);
    expect(requiredRevision(styled)).toBe(13);
    expect(serializeDocument(styled)).toMatch(
      /^\{\n {2}"schemaVersion": 8,\n {2}"formatRevision": 13,/u,
    );
    const target = editor();
    ok(target, setGrids(frame(target), LOOK));
    expect(requiredRevision(doc(target))).toBe(1);
    expect(serializeDocument(doc(target))).not.toMatch(/formatRevision|gridStyle/u);
    const style = makeStyle(target);
    expect(requiredRevision(doc(target))).toBe(13);
    ok(target, { type: 'removeGridStyle', id: style });
    expect(requiredRevision(doc(target))).toBe(1);
  });

  it('is newer to a build of the revision before, and the next one is newer to this build', () => {
    expect(parseDocumentAt(serializeDocument(styled), 12)).toMatchObject(newer);
    const next = { ...styled, formatRevision: FORMAT_REVISION + 1 };
    expect(parseDocument(JSON.stringify(next))).toMatchObject(newer);
  });

  it('gives no document committed before this revision the new one', () => {
    const root = path.resolve(import.meta.dirname, '../fixtures');
    const earlier = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.json'))
      .flatMap((file) => {
        const result = parseDocument(readFileSync(path.join(root, file), 'utf8'));
        return result.ok ? [result.document] : [];
      });
    expect(earlier.length).toBeGreaterThan(10);
    for (const document of earlier) expect(rule.uses(document)).toBe(false);
  });
});

describe('V138-A11 the commands', () => {
  it('creates, renames, changes and removes, each in one step and none without a change', () => {
    const target = editor();
    const id = step(target, { type: 'createGridStyle', name: 'Page', grids: LOOK })[0]!;
    expect(styles(target)).toEqual([{ id, name: 'Page', grids: LOOK }]);
    const update = (more: object) => ({ type: 'updateGridStyle', id, ...more }) as Command;
    expect(step(target, update({ name: 'Wide' }))).toEqual([]);
    step(target, update({ grids: [ROWS] }));
    expect(styles(target)).toEqual([{ id, name: 'Wide', grids: [ROWS] }]);
    const before = depth(target);
    for (const more of [{}, { name: 'Wide' }, { grids: [{ ...ROWS }] }]) ok(target, update(more));
    expect(depth(target)).toBe(before);
    step(target, { type: 'removeGridStyle', id });
    expect('gridStyles' in doc(target)).toBe(false);
    ok(target, { type: 'undo' });
    expect(styles(target)).toHaveLength(1);
  });

  it('refuses in the order of V88-E2, changing nothing', () => {
    const { target, id, styleId } = bound();
    const color = ok(target, { type: 'createColorStyle', name: 'C', paint: RED })[0]!;
    const variable = ok(target, {
      type: 'createVariable',
      name: 'V',
      kind: 'number',
      value: 1,
    })[0]!;
    const shape = rect(target, 200);
    const invalid = 'editor.invalid-command';
    const lists: readonly (readonly [unknown, string])[] = [
      [1, `${invalid} /grids`],
      [null, `${invalid} /grids`],
      [[], `${invalid} /grids`],
      [Array.from({ length: 17 }, () => 1), `${invalid} /grids`],
      [[GRID, 1], `${invalid} /grids/1`],
      [[{ ...COLUMNS, count: 0 }, 1], `${invalid} /grids/0/count`],
      [[{ ...GRID, color: { ...RED, r: 2 } }], `${invalid} /grids/0/color/r`],
      [[{ ...GRID, size: undefined }], `${invalid} /grids/0/size`],
    ];
    for (const [value, failure] of lists) {
      const create = { type: 'createGridStyle', name: 'S', grids: value };
      expect(refused(target, create)).toBe(failure);
      expect(refused(target, { type: 'updateGridStyle', id: 'gone', grids: value })).toBe(failure);
    }
    expect(refused(target, { type: 'createGridStyle', name: '', grids: 1 })).toBe(
      `${invalid} /name`,
    );
    expect(refused(target, { type: 'createGridStyle', name: 'S' })).toBe(`${invalid} /grids`);
    expect(refused(target, { type: 'updateGridStyle', id: 'gone', name: '', grids: 1 })).toBe(
      `${invalid} /name`,
    );
    for (const other of ['gone', color, variable, id]) {
      for (const type of ['updateGridStyle', 'removeGridStyle']) {
        expect(refused(target, { type, id: other })).toBe('editor.unknown-style');
      }
    }
    for (const type of ['removeColorStyle', 'removeTextStyle', 'removeEffectStyle']) {
      expect(refused(target, { type, id: styleId })).toBe('editor.unknown-style');
    }
    const bind = (key: string, ref: object, ids = [id]) =>
      refused(target, { type: 'bindProperty', ids, key, ref });
    expect(bind('gridStyle', { style: 'gone' })).toBe('editor.unknown-style');
    expect(bind('gridStyle', { variable: 'gone' })).toBe('editor.unknown-variable');
    expect(bind('gridStyle', { style: color })).toBe('editor.binding-type');
    expect(bind('gridStyle', { variable })).toBe('editor.binding-type');
    expect(bind('effectStyle', { style: styleId })).toBe('editor.binding-type');
    expect(bind('fill', { style: styleId })).toBe('editor.binding-type');
    // Only a frame or a component takes one.
    expect(bind('gridStyle', { style: styleId }, [shape])).toBe(`${invalid} /key`);
  });

  it('refuses the style past 1,000', () => {
    const target = editor();
    const gridStyles = Array.from({ length: 1000 }, (_, i) => ({
      id: `s${i}`,
      name: 'S',
      grids: [GRID],
    }));
    ok(target, { type: 'loadDocument', document: { ...doc(target), gridStyles } });
    expect(refused(target, { type: 'createGridStyle', name: 'S', grids: [GRID] })).toBe(
      'editor.table-limit',
    );
    // A bad list is named first.
    expect(refused(target, { type: 'createGridStyle', name: 'S', grids: [] })).toBe(
      'editor.invalid-command /grids',
    );
  });

  it('changes every frame and component that uses the style, on every page, and undoes it', () => {
    const { target, id, styleId } = bound();
    const { source } = component(target);
    const free = frame(target, 500);
    ok(target, setGrids(free, LOOK));
    ok(target, { type: 'addPage', name: 'Two' });
    ok(target, { type: 'setActivePage', id: doc(target).pages[1]!.id });
    const far = frame(target);
    ok(target, bindCommand([far], styleId));
    ok(target, { type: 'setActivePage', id: doc(target).pages[0]!.id });
    ok(target, bindCommand([source], styleId));
    step(target, { type: 'updateGridStyle', id: styleId, grids: [ROWS] });
    for (const user of [id, source, far]) {
      expect(grids(target, user)).toEqual([ROWS]);
      expect(refOf(target, user)).toEqual({ style: styleId });
    }
    expect(grids(target, free)).toEqual(LOOK);
    ok(target, { type: 'undo' });
    for (const user of [id, source, far]) expect(grids(target, user)).toEqual(LOOK);
    ok(target, { type: 'redo' });
    step(target, { type: 'removeGridStyle', id: styleId });
    for (const user of [id, source, far]) {
      expect(grids(target, user)).toEqual([ROWS]);
      expect(refOf(target, user)).toBeUndefined();
    }
  });
});

describe('V138-A11 detaching', () => {
  it('a change of the grids and the scale tool detach; the rest does not', () => {
    const edits: readonly ((id: string) => Command)[] = [
      (id) => setGrids(id, [...LOOK, ROWS]),
      (id) => setGrids(id, [{ ...COLUMNS, gutter: 8 }, GRID]),
      (id) => setGrids(id, []),
      (id) => ({ type: 'scaleNodes', ids: [id], factor: 2 }),
      (id) => bindCommand([id], null),
    ];
    for (const edit of edits) {
      const { target, id, styleId } = bound();
      step(target, edit(id));
      expect(refOf(target, id)).toBeUndefined();
      expect(styles(target)![0]!.grids).toEqual(LOOK);
      ok(target, { type: 'undo' });
      expect(refOf(target, id)).toEqual({ style: styleId });
      ok(target, { type: 'redo' });
      expect(refOf(target, id)).toBeUndefined();
    }
    const { target, id, styleId } = bound();
    for (const command of [
      setGrids(id, LOOK),
      { type: 'setFrames', frames: [{ id, frame: { x: 9, y: 9, width: 800, height: 60 } }] },
      { type: 'setStyle', ids: [id], style: { opacity: 0.5 } },
      { type: 'rotateNodes', ids: [id], angle: 1 },
    ] as Command[]) {
      ok(target, command);
      expect(refOf(target, id), command.type).toEqual({ style: styleId });
      expect(grids(target, id)).toEqual(LOOK);
    }
  });

  it('follows a gesture, whose last commands decide, in one step', () => {
    for (const keeps of [true, false]) {
      const { target, id, styleId } = bound();
      ok(target, { type: 'setTool', tool: 'ext.hold' });
      const modifiers = { shift: false, alt: false, meta: false, ctrl: false };
      const event = { kind: 'pointerdown', point: { x: 0, y: 0 }, modifiers } as const;
      ok(target, { type: 'input', event });
      const before = depth(target);
      const { gesture } = held!;
      expect(gesture.begin()).toBe(true);
      gesture.replace([setGrids(id, [GRID])]);
      expect(refOf(target, id)).toBeUndefined();
      if (keeps) gesture.replace([{ type: 'setStyle', ids: [id], style: { opacity: 0.5 } }]);
      gesture.commit();
      expect(depth(target)).toBe(before + 1);
      expect(refOf(target, id)).toEqual(keeps ? { style: styleId } : undefined);
      expect(grids(target, id)).toEqual(keeps ? LOOK : [GRID]);
    }
  });
});

describe('V138-A11 copies', () => {
  it('duplicate and paste keep the binding, a paste into another document brings the style (V-157)', () => {
    const { target, id, styleId } = bound();
    const twin = ok(target, { type: 'duplicateNodes', ids: [id] })[0]!;
    ok(target, { type: 'copy', ids: [id] });
    const text = target.query({ type: 'clipboard' })!;
    const pasted = ok(target, { type: 'paste' })[0]!;
    for (const copy of [twin, pasted]) {
      expect(refOf(target, copy)).toEqual({ style: styleId });
      expect(grids(target, copy)).toEqual(LOOK);
    }
    // The style changed since the copy: the look stays and the binding goes. The text is the
    // editor's own clipboard, so the paste is in place.
    ok(target, { type: 'updateGridStyle', id: styleId, grids: [ROWS] });
    const late = ok(target, { type: 'paste', text })[0]!;
    expect(refOf(target, late)).toBeUndefined();
    expect(grids(target, late)).toEqual(LOOK);
    const other = editor();
    const moved = ok(other, { type: 'paste', text })[0]!;
    expect(refOf(other, moved)).toEqual({ style: doc(other).gridStyles![0]!.id });
    expect(grids(other, moved)).toEqual(LOOK);
  });

  it("a detached instance takes the component's grids and binding", () => {
    for (const paste of [false, true]) {
      const target = editor();
      const { source, instance, style } = component(target);
      expect(refOf(target, instance)).toBeUndefined();
      let id: string;
      if (paste) {
        ok(target, { type: 'copy', ids: [instance] });
        ok(target, { type: 'deleteNodes', ids: [source] });
        id = ok(target, { type: 'paste' })[0]!;
      } else {
        const before = doc(target).nodes;
        ok(target, { type: 'detachInstances', ids: [instance] });
        const { pages, nodes } = doc(target);
        id = pages[0]!.children.find((copy) => before[copy] !== nodes[copy])!;
      }
      expect(doc(target).nodes[id]!.type).toBe('frame');
      expect(refOf(target, id)).toEqual({ style });
      expect(grids(target, id)).toEqual(LOOK);
    }
  });

  it('a bound frame inside a component keeps its binding when an instance is detached', () => {
    const target = editor();
    const inner = frame(target);
    const style = makeStyle(target);
    ok(target, bindCommand([inner], style));
    // Two layers, since a single frame would become the component itself.
    const layers = [inner, rect(target, 120)];
    const source = ok(target, { type: 'createSymbol', ids: layers })[0]!;
    const instance = ok(target, { type: 'createInstance', symbol: source, frame: box(300) })[0]!;
    const before = doc(target).nodes;
    step(target, { type: 'detachInstances', ids: [instance] });
    const copies = Object.keys(doc(target).nodes).filter(
      (id) => before[id] === undefined && refOf(target, id) !== undefined,
    );
    expect(copies).toHaveLength(1);
    expect(refOf(target, copies[0]!)).toEqual({ style });
    expect(grids(target, copies[0]!)).toEqual(LOOK);
    ok(target, { type: 'updateGridStyle', id: style, grids: [ROWS] });
    for (const id of [inner, copies[0]!]) expect(grids(target, id)).toEqual([ROWS]);
  });

  it('copy style carries neither the grids nor the binding', () => {
    const { target, id, styleId } = bound();
    const plain = frame(target, 200);
    const own = frame(target, 400);
    const other = makeStyle(target, [ROWS]);
    ok(target, bindCommand([own], other));
    ok(target, { type: 'setStyle', ids: [id], style: { opacity: 0.5 } });
    ok(target, { type: 'copyStyle', id });
    step(target, { type: 'pasteStyle', ids: [plain, own] });
    expect(doc(target).nodes[plain]!.opacity).toBe(0.5);
    expect(grids(target, plain)).toBeUndefined();
    expect(refOf(target, plain)).toBeUndefined();
    expect(grids(target, own)).toEqual([ROWS]);
    expect(refOf(target, own)).toEqual({ style: other });
    ok(target, { type: 'copyStyle', id: plain });
    ok(target, { type: 'pasteStyle', ids: [id] });
    expect(refOf(target, id)).toEqual({ style: styleId });
  });
});
