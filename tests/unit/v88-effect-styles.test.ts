import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type ExtensionTool,
  type ToolApi,
} from '@vector-studio/editor-core';
import {
  parseDocument,
  serializeDocument,
  validateDocument,
  validateFragmentTree,
  type DocumentV8,
  type Effect,
  type InstanceNodeV8,
  type TextNodeV8,
  type TextRun,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-88 contract (docs/plans/viz-v88-effect-styles-contract.md), V88-A1 to A5: the document's effect
// styles, their commands and bindings, and `ids` on the two update commands (E1b). After every
// command the document passes `validateDocument`.

const RED = { r: 1, g: 0, b: 0, a: 1 };
const SHADOW: Effect = {
  kind: 'dropShadow',
  visible: true,
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offsetX: 0,
  offsetY: 4,
  radius: 8,
};
const INNER: Effect = { ...SHADOW, kind: 'innerShadow', visible: false };
const BLUR: Effect = { kind: 'layerBlur', visible: true, radius: 4 };
const BACK: Effect = { kind: 'backgroundBlur', visible: true, radius: 6 };
const LOOK: readonly Effect[] = [SHADOW, BLUR];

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

const editor = (document?: DocumentV8): Editor =>
  createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    extensions: [{ id: 'ext.hold', tools: [holdTool] }],
    ...(document === undefined ? {} : { document }),
  });

const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
const styles = (target: Editor) => doc(target).effectStyles;
const effects = (target: Editor, id: string) => doc(target).nodes[id]!.effects;
const refOf = (target: Editor, id: string) => doc(target).nodes[id]?.bindings?.effectStyle;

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

const rect = (target: Editor, x = 0, more: object = {}) =>
  ok(target, {
    type: 'createRectangle',
    frame: { x, y: 0, width: 20, height: 20 },
    fill: RED,
    ...more,
  })[0]!;

const makeStyle = (target: Editor, list: readonly Effect[] = LOOK) =>
  ok(target, { type: 'createEffectStyle', name: 'Card', effects: list })[0]!;

const bindCommand = (ids: readonly string[], style: string | null): Command => ({
  type: 'bindProperty',
  ids,
  key: 'effectStyle',
  ref: style === null ? null : { style },
});

function bound(list: readonly Effect[] = LOOK) {
  const target = editor();
  const id = rect(target);
  const styleId = makeStyle(target, list);
  ok(target, bindCommand([id], styleId));
  expect(refOf(target, id)).toEqual({ style: styleId });
  return { target, id, styleId };
}

/** A component of one rectangle and one instance of it. */
function component(target: Editor) {
  const inner = rect(target);
  const source = ok(target, { type: 'createSymbol', ids: [inner] })[0]!;
  const frame = { x: 100, y: 0, width: 20, height: 20 };
  const make = () => ok(target, { type: 'createInstance', symbol: source, frame })[0]!;
  return { inner, source, one: make(), two: make() };
}

describe('V88-A1 the document', () => {
  const parse = (value: unknown) => validateDocument(JSON.parse(JSON.stringify(value)));
  const failure = (value: unknown) => {
    const result = parse(value);
    return result.ok ? null : `${result.code} ${result.path}`;
  };
  const good = { id: 's1', name: 'S', effects: LOOK };
  const base = doc(editor());
  const at = (entry: unknown) => failure({ ...base, effectStyles: [entry] });

  it('round-trips in the canonical key order, and an absent table stays absent', () => {
    const { target } = bound([SHADOW, INNER, BLUR, BACK]);
    ok(target, { type: 'createColorStyle', name: 'C', paint: RED });
    ok(target, {
      type: 'createTextStyle',
      name: 'T',
      style: { family: 'A', size: 9, letterSpacing: 0, lineHeight: 1 },
    });
    ok(target, { type: 'createVariable', name: 'V', kind: 'number', value: 1 });
    const json = serializeDocument(doc(target));
    const back = parseDocument(json);
    expect(back.ok && back.document).toEqual(doc(target));
    const raw = JSON.parse(json) as Record<string, unknown>;
    expect(Object.keys(raw).slice(2, 6)).toEqual([
      'colorStyles',
      'textStyles',
      'effectStyles',
      'variables',
    ]);
    const entry = (raw.effectStyles as Record<string, unknown>[])[0]!;
    expect(Object.keys(entry)).toEqual(['id', 'name', 'effects']);
    expect(Object.keys((entry.effects as object[])[0]!)).toEqual([
      'kind',
      'visible',
      'color',
      'offsetX',
      'offsetY',
      'radius',
    ]);
    expect(serializeDocument(base)).not.toContain('effectStyles');
  });

  it('refuses each bad value at its path', () => {
    expect(at(good)).toBeNull();
    for (const table of [[], {}]) {
      expect(failure({ ...base, effectStyles: table })).toBe(
        'document.invalid-field /effectStyles',
      );
    }
    const many = Array.from({ length: 1001 }, (_, i) => ({ ...good, id: `m${i}` }));
    expect(failure({ ...base, effectStyles: many })).toBe('document.invalid-field /effectStyles');
    expect(at({ ...good, name: '' })).toBe('document.invalid-field /effectStyles/0/name');
    expect(at({ ...good, more: 1 })).toBe('document.invalid-field /effectStyles/0/more');
    const list = '/effectStyles/0/effects';
    for (const [value, path] of [
      [undefined, list],
      [[], list],
      [Array.from({ length: 9 }, () => SHADOW), list],
      [[BLUR, BLUR], `${list}/1`],
      [[BACK, SHADOW, BACK], `${list}/2`],
      [[{ ...SHADOW, radius: -1 }], `${list}/0/radius`],
      [[{ ...SHADOW, color: { ...RED, r: 2 } }], `${list}/0/color/r`],
      [[{ ...BLUR, kind: 'glow' }], `${list}/0/kind`],
    ] as const) {
      expect(at({ ...good, effects: value }), path).toBe(`document.invalid-field ${path}`);
    }
  });

  it('keeps IDs unique against pages, nodes and the other tables', () => {
    const { target, id, styleId } = bound();
    const color = ok(target, { type: 'createColorStyle', name: 'C', paint: RED })[0]!;
    const number: Command = { type: 'createVariable', name: 'V', kind: 'number', value: 1 };
    const variable = ok(target, number)[0]!;
    const document = doc(target);
    const add = (entry: string) =>
      failure({ ...document, effectStyles: [...document.effectStyles!, { ...good, id: entry }] });
    expect(add('s1')).toBeNull();
    for (const taken of [id, document.pages[0]!.id, color, styleId]) {
      expect(add(taken)).toBe('document.duplicate-id /effectStyles/1/id');
    }
    expect(add(variable)).toBe('document.duplicate-id /variables/items/0/id');
  });

  it('checks a binding: target, kind and value', () => {
    const { target, id, styleId } = bound([SHADOW, INNER]);
    const color = ok(target, { type: 'createColorStyle', name: 'C', paint: RED })[0]!;
    const number: Command = { type: 'createVariable', name: 'V', kind: 'number', value: 1 };
    const variable = ok(target, number)[0]!;
    const document = doc(target);
    const with_ = (bindings: object, more: object = {}) =>
      failure({
        ...document,
        nodes: { ...document.nodes, [id]: { ...document.nodes[id]!, bindings, ...more } },
      });
    const path = `/nodes/${id}/bindings`;
    const own = { effectStyle: { style: styleId } };
    expect(with_({ fill: { style: color }, ...own })).toBeNull();
    for (const ref of [{ style: 'gone' }, { variable: 'gone' }]) {
      expect(with_({ effectStyle: ref })).toBe(`document.dangling-reference ${path}/effectStyle`);
    }
    for (const ref of [{ style: color }, { variable }]) {
      expect(with_({ effectStyle: ref })).toBe(`document.invalid-field ${path}/effectStyle`);
    }
    expect(with_({ fill: { style: styleId } })).toBe(`document.invalid-field ${path}/fill`);
    for (const list of [
      [],
      [SHADOW],
      [INNER, SHADOW],
      [SHADOW, { ...INNER, visible: true }],
      [SHADOW, { ...INNER, radius: 9 }],
      [SHADOW, { ...INNER, offsetX: 1 }],
      [SHADOW, { ...INNER, offsetY: 1 }],
      [SHADOW, { ...INNER, color: RED }],
      [SHADOW, { ...INNER, kind: 'dropShadow' }],
    ]) {
      expect(with_(own, { effects: list })).toBe(`document.invalid-field ${path}/effectStyle`);
    }
  });

  it('is read only at v8 and never in a fragment', () => {
    const { pages, nodes, effectStyles, ...rest } = doc(bound().target);
    expect(parse({ ...rest, pages, nodes, effectStyles, schemaVersion: 7 }).ok).toBe(false);
    const fragment = { schemaVersion: 8, id: 'f', pages, nodes };
    expect(validateFragmentTree(fragment as never).ok).toBe(true);
    expect(validateFragmentTree({ ...fragment, effectStyles }).ok).toBe(false);
  });
});

describe('V88-A2 the commands', () => {
  it('creates, renames, changes and removes, each in one step and none without a change', () => {
    const target = editor();
    const id = step(target, { type: 'createEffectStyle', name: 'Card', effects: LOOK })[0]!;
    expect(styles(target)).toEqual([{ id, name: 'Card', effects: LOOK }]);
    const update = (more: object) => ({ type: 'updateEffectStyle', id, ...more }) as Command;
    expect(step(target, update({ name: 'Tile' }))).toEqual([]);
    step(target, update({ effects: [BACK] }));
    expect(styles(target)).toEqual([{ id, name: 'Tile', effects: [BACK] }]);
    const before = depth(target);
    for (const more of [{}, { name: 'Tile' }, { effects: [{ ...BACK }] }]) {
      ok(target, update(more));
    }
    expect(depth(target)).toBe(before);
    step(target, { type: 'removeEffectStyle', id });
    expect('effectStyles' in doc(target)).toBe(false);
    ok(target, { type: 'undo' });
    expect(styles(target)).toHaveLength(1);
  });

  it('refuses in the order of E2', () => {
    const { target, id, styleId } = bound();
    const color = ok(target, { type: 'createColorStyle', name: 'C', paint: RED })[0]!;
    const number: Command = { type: 'createVariable', name: 'V', kind: 'number', value: 1 };
    const variable = ok(target, number)[0]!;
    ok(target, { type: 'addPage', name: 'Two' });
    ok(target, { type: 'setActivePage', id: doc(target).pages[1]!.id });
    const far = rect(target);
    ok(target, { type: 'setActivePage', id: doc(target).pages[0]!.id });
    const invalid = 'editor.invalid-command';
    const lists: readonly (readonly [unknown, string])[] = [
      [1, `${invalid} /effects`],
      [[], `${invalid} /effects`],
      [Array.from({ length: 9 }, () => 1), 'editor.effect-limit /effects'],
      [[BLUR, BLUR], 'editor.effect-limit /effects'],
      [[BACK, BACK], 'editor.effect-limit /effects'],
      [[SHADOW, 1], `${invalid} /effects/1`],
      [[{ ...BLUR, radius: 1001 }, BLUR], `${invalid} /effects/0/radius`],
      [[{ ...SHADOW, color: { ...RED, r: 2 } }], `${invalid} /effects/0/color/r`],
      [[{ ...SHADOW, radius: undefined }], `${invalid} /effects/0/radius`],
    ];
    for (const [value, failure] of lists) {
      const create = { type: 'createEffectStyle', name: 'S', effects: value };
      expect(refused(target, create)).toBe(failure);
      const update = { type: 'updateEffectStyle', id: 'gone', effects: value, ids: [] };
      expect(refused(target, update)).toBe(failure);
    }
    expect(refused(target, { type: 'createEffectStyle', name: '', effects: 1 })).toBe(
      `${invalid} /name`,
    );
    expect(refused(target, { type: 'createEffectStyle', name: 'S' })).toBe(`${invalid} /effects`);
    const update = (more: object) =>
      refused(target, { type: 'updateEffectStyle', id: styleId, ...more });
    expect(update({ name: '', effects: 1 })).toBe(`${invalid} /name`);
    for (const ids of [[], 'x', [id, id], [1]]) {
      expect(update({ id: 'gone', ids })).toBe(`${invalid} /ids`);
    }
    for (const other of ['gone', color, variable, id]) {
      expect(update({ id: other, ids: ['none'] })).toBe('editor.unknown-style');
      expect(refused(target, { type: 'removeEffectStyle', id: other })).toBe(
        'editor.unknown-style',
      );
    }
    for (const ids of [['none'], [id, far]]) expect(update({ ids })).toBe('editor.unknown-node');
    expect(refused(target, { type: 'removeColorStyle', id: styleId })).toBe('editor.unknown-style');
    expect(refused(target, { type: 'removeTextStyle', id: styleId })).toBe('editor.unknown-style');
    const bind = (key: string, ref: object) =>
      refused(target, { type: 'bindProperty', ids: [id], key, ref });
    expect(bind('effectStyle', { style: 'gone' })).toBe('editor.unknown-style');
    expect(bind('effectStyle', { variable: 'gone' })).toBe('editor.unknown-variable');
    expect(bind('effectStyle', { style: color })).toBe('editor.binding-type');
    expect(bind('effectStyle', { variable })).toBe('editor.binding-type');
    expect(bind('fill', { style: styleId })).toBe('editor.binding-type');
    // A rectangle takes no text style, so `ids` has no node for the key.
    const textStyle = ok(target, {
      type: 'createTextStyle',
      name: 'T',
      style: { family: 'A', size: 9, letterSpacing: 0, lineHeight: 1 },
    })[0]!;
    expect(refused(target, { type: 'updateTextStyle', id: textStyle, ids: [id] })).toBe(
      `${invalid} /ids`,
    );
  });

  it('refuses the 1,001st style', () => {
    const base = doc(editor());
    const table = Array.from({ length: 1000 }, (_, i) => ({
      id: `m${i}`,
      name: 'S',
      effects: LOOK,
    }));
    const target = editor({ ...base, effectStyles: table });
    expect(refused(target, { type: 'createEffectStyle', name: 'S', effects: LOOK })).toBe(
      'editor.table-limit',
    );
  });

  it('a style edit and a bind that nest too deep change nothing', () => {
    const target = editor();
    const leaf = rect(target);
    let top = leaf;
    // 32 isolated groups; a visible effect on one more is over the limit.
    const groups: string[] = [];
    for (let i = 0; i < 33; i += 1) {
      top = ok(target, { type: 'groupNodes', ids: [top], kind: 'group' })[0]!;
      groups.push(top);
    }
    ok(target, { type: 'setStyle', ids: groups.slice(1), style: { opacity: 0.5 } });
    const seen = makeStyle(target);
    expect(refused(target, bindCommand([groups[0]!], seen))).toMatch(/^editor\.isolation-depth /u);
    const hidden = makeStyle(target, [{ ...SHADOW, visible: false }]);
    ok(target, bindCommand([groups[0]!], hidden));
    const show = { type: 'updateEffectStyle', id: hidden, effects: [SHADOW] };
    expect(refused(target, show)).toMatch(/^editor\.isolation-depth /u);
  });
});

describe('V88-A2 updating a style from nodes (E1b)', () => {
  it('binds the listed layers, changes the others, and is one step', () => {
    const { target, id, styleId } = bound();
    const free = rect(target, 40);
    const group = ok(target, { type: 'groupNodes', ids: [rect(target, 80)], kind: 'group' })[0]!;
    ok(target, { type: 'setEffect', ids: [id], index: 0, patch: { radius: 20 } });
    const other = rect(target, 120);
    ok(target, bindCommand([other], styleId));
    const list = effects(target, id);
    const ids = step(target, {
      type: 'updateEffectStyle',
      id: styleId,
      effects: list,
      ids: [id, free, group],
    });
    expect(ids).toEqual([id, free, group]);
    for (const node of [id, free, group, other]) {
      expect(effects(target, node)).toEqual(list);
      expect(refOf(target, node)).toEqual({ style: styleId });
    }
    const before = depth(target);
    const again: Command = { type: 'updateEffectStyle', id: styleId, effects: list, ids: [id] };
    expect(ok(target, again)).toEqual([]);
    expect(depth(target)).toBe(before);
    ok(target, { type: 'undo' });
    expect(refOf(target, id)).toBeUndefined();
    expect(effects(target, id)).toEqual(list);
    expect(effects(target, other)).toEqual(LOOK);
  });

  it('is no step for a user of the style whose keys are in another order', () => {
    const { target, id, styleId } = bound();
    ok(target, { type: 'setLayerState', ids: [id], locked: true });
    const before = depth(target);
    const same: Command = { type: 'updateEffectStyle', id: styleId, effects: LOOK, ids: [id] };
    expect(ok(target, same)).toEqual([]);
    expect(depth(target)).toBe(before);
    // A second layer joins: only that one is returned.
    const other = rect(target, 40);
    expect(step(target, { ...same, ids: [id, other] })).toEqual([other]);
  });

  it('is checked for depth after the update only, and a refusal changes nothing', () => {
    const target = editor();
    let top = rect(target);
    const groups: string[] = [];
    for (let i = 0; i < 33; i += 1) {
      top = ok(target, { type: 'groupNodes', ids: [top], kind: 'group' })[0]!;
      groups.push(top);
    }
    ok(target, { type: 'setStyle', ids: groups.slice(1), style: { opacity: 0.5 } });
    const id = makeStyle(target, [SHADOW]);
    const update = (effects: readonly Effect[]) =>
      ({ type: 'updateEffectStyle', id, name: 'New', effects, ids: [groups[0]!] }) as const;
    expect(refused(target, update([BLUR]))).toMatch(/^editor\.isolation-depth /u);
    const hidden = [{ ...SHADOW, visible: false }];
    expect(step(target, update(hidden))).toEqual([groups[0]]);
    expect(effects(target, groups[0]!)).toEqual(hidden);
  });

  const runOf = (content: string, more: Partial<TextRun> = {}): TextRun => ({
    text: content,
    family: 'Test',
    size: 10,
    color: RED,
    ...more,
  });
  const text = (target: Editor, id: string) => doc(target).nodes[id] as TextNodeV8;

  it("a component text edited directly takes its instances' own words along", () => {
    const target = editor();
    const label = ok(target, {
      type: 'createText',
      frame: { x: 0, y: 0, width: 0, height: 0 },
      runs: [runOf('abcd')],
      sizing: 'autoWidth',
    })[0]!;
    const source = ok(target, { type: 'createSymbol', ids: [label] })[0]!;
    const frame = { x: 0, y: 100, width: 20, height: 12 };
    const one = ok(target, { type: 'createInstance', symbol: source, frame })[0]!;
    ok(target, { type: 'setInstanceText', id: one, node: label, runs: [runOf('buy')] });
    const { letterSpacing, lineHeight } = text(target, label);
    const style = { family: 'Test', size: 10, letterSpacing, lineHeight };
    const id = ok(target, { type: 'createTextStyle', name: 'T', style })[0]!;
    ok(target, { type: 'bindProperty', ids: [label], key: 'textStyle', ref: { style: id } });
    ok(target, {
      type: 'setTextStyle',
      id: label,
      start: 0,
      end: 4,
      style: { size: 20, weight: 700 },
    });
    expect(text(target, label).bindings).toBeUndefined();
    const shown = text(target, label);
    const update: Command = {
      type: 'updateTextStyle',
      id,
      style: { size: 20, weight: 700 },
      ids: [label],
    };
    expect(step(target, update)).toEqual([label]);
    expect(text(target, label)).toEqual({ ...shown, bindings: { textStyle: { style: id } } });
    const own = (doc(target).nodes[one] as InstanceNodeV8).textOverrides[label]!;
    expect(own.runs).toEqual([runOf('buy', { size: 20, weight: 700 })]);
    ok(target, { type: 'undo' });
    expect(text(target, label)).toEqual(shown);
  });

  it("a second listed text of another look takes its instances' words along", () => {
    const target = editor();
    const make = (size: number) =>
      ok(target, {
        type: 'createText',
        frame: { x: 0, y: 0, width: 0, height: 0 },
        runs: [runOf('abcd', { size })],
        sizing: 'autoWidth',
      })[0]!;
    const [label, first] = [make(33), make(20)] as const;
    const source = ok(target, { type: 'createSymbol', ids: [label] })[0]!;
    const frame = { x: 0, y: 100, width: 20, height: 12 };
    const one = ok(target, { type: 'createInstance', symbol: source, frame })[0]!;
    const own = [runOf('buy', { size: 33 })];
    ok(target, { type: 'setInstanceText', id: one, node: label, runs: own });
    const { letterSpacing, lineHeight } = text(target, first);
    const style = { family: 'Test', size: 10, letterSpacing, lineHeight };
    const id = ok(target, { type: 'createTextStyle', name: 'T', style })[0]!;
    const ids = [first, label];
    expect(step(target, { type: 'updateTextStyle', id, style: { size: 20 }, ids })).toEqual(ids);
    const { runs } = (doc(target).nodes[one] as InstanceNodeV8).textOverrides[label]!;
    expect(runs).toEqual([runOf('buy', { size: 20 })]);
  });
});

describe('V88-A3 following and detaching', () => {
  it('a style edit changes layers of several types on two pages', () => {
    const { target, id, styleId } = bound();
    const frame = { x: 0, y: 40, width: 20, height: 20 };
    const ids = [
      ok(target, { type: 'createFrame', frame })[0]!,
      ok(target, { type: 'createLine', start: { x: 0, y: 0 }, end: { x: 9, y: 9 } })[0]!,
      ok(target, {
        type: 'createText',
        frame,
        runs: [{ text: 'a', family: 'A', size: 9, color: RED }],
      })[0]!,
      ok(target, { type: 'groupNodes', ids: [rect(target, 90)], kind: 'group' })[0]!,
    ];
    expect(ok(target, bindCommand(ids, styleId))).toEqual(ids);
    ok(target, { type: 'addPage', name: 'Two' });
    ok(target, { type: 'setActivePage', id: doc(target).pages[1]!.id });
    const far = rect(target);
    ok(target, bindCommand([far], styleId));
    step(target, { type: 'updateEffectStyle', id: styleId, effects: [BACK] });
    for (const node of [id, ...ids, far]) expect(effects(target, node)).toEqual([BACK]);
    step(target, { type: 'removeEffectStyle', id: styleId });
    for (const node of [id, ...ids, far]) {
      expect(effects(target, node)).toEqual([BACK]);
      expect(refOf(target, node)).toBeUndefined();
    }
  });

  it('a direct effect edit detaches, other edits do not', () => {
    const edits: readonly ((id: string) => Command)[] = [
      (id) => ({ type: 'addEffect', ids: [id], kind: 'innerShadow' }),
      (id) => ({ type: 'setEffect', ids: [id], index: 0, patch: { visible: false } }),
      (id) => ({ type: 'removeEffect', ids: [id], index: 0 }),
      (id) => bindCommand([id], null),
    ];
    for (const edit of edits) {
      const { target, id, styleId } = bound();
      step(target, edit(id));
      expect(refOf(target, id)).toBeUndefined();
      ok(target, { type: 'undo' });
      expect(refOf(target, id)).toEqual({ style: styleId });
      ok(target, { type: 'redo' });
      expect(refOf(target, id)).toBeUndefined();
    }
    const { target, id, styleId } = bound();
    for (const command of [
      { type: 'setStyle', ids: [id], style: { opacity: 0.5, fill: RED } },
      { type: 'setFrames', frames: [{ id, frame: { x: 0, y: 0, width: 80, height: 10 } }] },
      { type: 'setEffect', ids: [id], index: 0, patch: { visible: true } },
      { type: 'setStyle', ids: [id], style: { blendMode: 'multiply' } },
      { type: 'rotateNodes', ids: [id], angle: 1 },
      { type: 'flipNodes', ids: [id], axis: 'horizontal' },
    ] as Command[]) {
      run(target, command);
      expect(refOf(target, id), command.type).toEqual({ style: styleId });
    }
    const group = ok(target, { type: 'groupNodes', ids: [id], kind: 'group' })[0]!;
    const { x, y, width, height } = doc(target).nodes[group]!.frame;
    const frame = { x, y, width: width * 2, height: height * 2 };
    step(target, { type: 'setFrames', frames: [{ id: group, frame }] });
    expect(refOf(target, id)).toEqual({ style: styleId });
    expect(effects(target, id)).toEqual(LOOK);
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
      gesture.replace([{ type: 'updateEffectStyle', id: styleId, effects: [BACK], ids: [id] }]);
      expect(effects(target, id)).toEqual([BACK]);
      gesture.replace([{ type: 'setEffect', ids: [id], index: 0, patch: { radius: 9 } }]);
      expect(refOf(target, id)).toBeUndefined();
      if (keeps) gesture.replace([{ type: 'setStyle', ids: [id], style: { opacity: 0.5 } }]);
      gesture.commit();
      expect(depth(target)).toBe(before + 1);
      expect(refOf(target, id)).toEqual(keeps ? { style: styleId } : undefined);
      expect(effects(target, id)).toEqual(keeps ? LOOK : [{ ...SHADOW, radius: 9 }, BLUR]);
      ok(target, { type: 'undo' });
      expect(refOf(target, id)).toEqual({ style: styleId });
      expect(effects(target, id)).toEqual(LOOK);
    }
  });
});

describe('V88-A4 instances', () => {
  it('follow the component without a binding, or carry their own', () => {
    const target = editor();
    const { inner, source, one, two } = component(target);
    const style = makeStyle(target);
    const other = makeStyle(target, [BACK]);
    ok(target, bindCommand([source, inner], style));
    ok(target, bindCommand([two], other));
    expect(effects(target, one)).toEqual([]);
    expect(refOf(target, one)).toBeUndefined();
    expect(effects(target, two)).toEqual([BACK]);
    // An overridden layer keeps its effects; the layer it overrides follows.
    ok(target, { type: 'setInstanceOverride', id: one, node: inner, props: { effects: LOOK } });
    ok(target, { type: 'setInstanceOverride', id: one, node: inner, props: { effects: [BLUR] } });
    ok(target, { type: 'updateEffectStyle', id: style, effects: [SHADOW] });
    expect(effects(target, inner)).toEqual([SHADOW]);
    expect(effects(target, source)).toEqual([SHADOW]);
    const { overrides } = doc(target).nodes[one] as InstanceNodeV8;
    expect(overrides?.[inner]?.effects).toEqual([BLUR]);
    expect(effects(target, two)).toEqual([BACK]);
    ok(target, { type: 'removeEffect', ids: [two], index: 0 });
    expect(refOf(target, two)).toBeUndefined();
  });
});

describe('V88-A5 copies', () => {
  it('duplicate, paste and a boolean result keep it, a paste into another document brings the style (V-157)', () => {
    const { target, id, styleId } = bound();
    const twin = ok(target, { type: 'duplicateNodes', ids: [id] })[0]!;
    ok(target, { type: 'copy', ids: [id] });
    const pasted = ok(target, { type: 'paste' })[0]!;
    const united = ok(target, { type: 'booleanNodes', ids: [twin, rect(target, 10)], op: 'union' });
    for (const copy of [pasted, united[0]!]) {
      expect(refOf(target, copy)).toEqual({ style: styleId });
      expect(effects(target, copy)).toEqual(LOOK);
    }
    const other = editor();
    const moved = ok(other, { type: 'paste', text: target.query({ type: 'clipboard' })! })[0]!;
    expect(refOf(other, moved)).toEqual({ style: doc(other).effectStyles![0]!.id });
    expect(effects(other, moved)).toEqual(LOOK);
  });

  it('a detached instance takes the binding of the effects it draws', () => {
    for (const paste of [false, true]) {
      const target = editor();
      const { source, one, two } = component(target);
      const style = makeStyle(target);
      ok(target, bindCommand([source, two], style));
      // Its own list, equal to the component's and unbound.
      ok(target, bindCommand([two], null));
      expect(effects(target, two)).toEqual(LOOK);
      let copies: readonly string[];
      if (paste) {
        ok(target, { type: 'copy', ids: [one, two] });
        ok(target, { type: 'deleteNodes', ids: [source] });
        copies = ok(target, { type: 'paste' });
      } else {
        const before = doc(target).nodes;
        ok(target, { type: 'detachInstances', ids: [one, two] });
        const { pages, nodes } = doc(target);
        copies = pages[0]!.children.filter((copy) => before[copy] !== nodes[copy]);
      }
      const frames = copies.map((copy) => doc(target).nodes[copy]!);
      expect(frames.map((node) => node.type)).toEqual(['frame', 'frame']);
      expect(frames.map((node) => node.effects)).toEqual([LOOK, LOOK]);
      expect(frames.map((node) => node.bindings?.effectStyle)).toEqual([{ style }, undefined]);
    }
  });

  it('outlining a stroke gives it to the node with the effects', () => {
    for (const fill of [RED, null]) {
      const target = editor();
      const id = rect(target, 0, {
        fill,
        stroke: { color: RED, width: 4, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
      });
      const styleId = makeStyle(target);
      ok(target, bindCommand([id], styleId));
      const [result] = ok(target, { type: 'outlineStrokes', ids: [id] });
      const nodes = Object.values(doc(target).nodes);
      const holders = nodes.filter((node) => node.effects.length > 0);
      expect(holders.map((node) => node.id)).toEqual([result]);
      expect(holders[0]!.type).toBe(fill === null ? 'path' : 'group');
      expect(nodes.filter((node) => node.bindings?.effectStyle)).toEqual(holders);
    }
  });

  it('copy style carries the current list, else the copied one, and clears the target', () => {
    const { target, id, styleId } = bound();
    const [a, b, c] = [rect(target, 30), rect(target, 60), rect(target, 90)] as const;
    ok(target, { type: 'copyStyle', id });
    ok(target, { type: 'updateEffectStyle', id: styleId, effects: [BACK] });
    step(target, { type: 'pasteStyle', ids: [a] });
    expect(effects(target, a)).toEqual([BACK]);
    expect(refOf(target, a)).toEqual({ style: styleId });
    ok(target, { type: 'copyStyle', id: b });
    ok(target, { type: 'pasteStyle', ids: [a] });
    expect(effects(target, a)).toEqual([]);
    expect(refOf(target, a)).toBeUndefined();
    ok(target, { type: 'copyStyle', id });
    ok(target, { type: 'removeEffectStyle', id: styleId });
    ok(target, { type: 'pasteStyle', ids: [c] });
    expect(effects(target, c)).toEqual([BACK]);
    expect(refOf(target, c)).toBeUndefined();
  });

  it('a loaded document drops the copied binding', () => {
    const { target, id } = bound();
    ok(target, { type: 'copyStyle', id });
    ok(target, { type: 'loadDocument', document: doc(target) });
    const other = rect(target, 30);
    ok(target, { type: 'pasteStyle', ids: [other] });
    expect(effects(target, other)).toEqual(LOOK);
    expect(refOf(target, other)).toBeUndefined();
  });

  it('copy style onto and from an instance', () => {
    const target = editor();
    const { source, one, two } = component(target);
    const [style, other] = [makeStyle(target), makeStyle(target)] as const;
    const [free, same, twin] = [rect(target, 200), rect(target, 230), rect(target, 260)] as const;
    ok(target, bindCommand([source], style));
    ok(target, bindCommand([same], style));
    ok(target, bindCommand([twin], other));
    const paste = (from: string, to: string) => {
      ok(target, { type: 'copyStyle', id: from });
      ok(target, { type: 'pasteStyle', ids: [to] });
      const before = depth(target);
      ok(target, { type: 'pasteStyle', ids: [to] });
      expect(depth(target)).toBe(before);
      return [effects(target, to), refOf(target, to)];
    };
    // From an instance that draws the component's effects.
    expect(paste(one, free)).toEqual([LOOK, { style }]);
    // The component's own style: the instance follows the component.
    expect(paste(same, two)).toEqual([[], undefined]);
    // An equal list of another style stays its own.
    expect(paste(twin, two)).toEqual([LOOK, { style: other }]);
    expect(paste(two, free)).toEqual([LOOK, { style: other }]);
    // Its own unbound list, though equal to the component's.
    ok(target, bindCommand([two], null));
    expect(paste(two, free)).toEqual([LOOK, undefined]);
    expect(paste(same, two)).toEqual([[], undefined]);
  });
});
