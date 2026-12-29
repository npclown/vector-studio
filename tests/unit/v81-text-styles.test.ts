import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type EditorOptions,
  type ExtensionTool,
  type ToolApi,
} from '@vector-studio/editor-core';
import {
  parseDocument,
  serializeDocument,
  validateDocument,
  validateFragmentTree,
  type DocumentV8,
  type InstanceNodeV8,
  type NamedTextStyle,
  type NodeV8,
  type TextNodeV8,
  type TextRun,
  type Typography,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-81 contract (docs/plans/viz-v81-text-styles-contract.md), V81-A1 to A6: the document's text
// styles, their commands and bindings. In the fake port `a` to `z` advance 0.5 em. After every
// command the document passes `validateDocument`.

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const none = { shift: false, alt: false, meta: false, ctrl: false };
const BODY: Typography = { family: 'Inter', size: 20, letterSpacing: 0, lineHeight: 1.5 };
const HEAD: Typography = {
  family: 'Lora',
  size: 40,
  weight: 700,
  italic: true,
  letterSpacing: 0.1,
  lineHeight: 1,
};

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

function editor(options: Partial<EditorOptions> = {}): Editor {
  return createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    extensions: [{ id: 'ext.hold', tools: [holdTool] }],
    ...options,
  });
}

const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
const styles = (target: Editor) => doc(target).textStyles;

function run(target: Editor, command: unknown) {
  const result = target.execute(command as Command);
  const check = validateDocument(JSON.parse(JSON.stringify(doc(target))));
  expect(check.ok ? null : check, (command as Command).type).toBeNull();
  return result;
}

function ok(target: Editor, command: Command): readonly string[] {
  const result = run(target, command);
  if (!result.ok) throw new Error(`${result.code} ${result.path ?? ''}`);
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

const text = (target: Editor, id: string) => doc(target).nodes[id] as TextNodeV8;
const refOf = (target: Editor, id: string) => doc(target).nodes[id]?.bindings?.textStyle;
const instance = (target: Editor, id: string) => doc(target).nodes[id] as InstanceNodeV8;

const runOf = (content: string, more: Partial<TextRun> = {}): TextRun => ({
  text: content,
  family: 'Test',
  size: 10,
  color: RED,
  ...more,
});

function makeText(target: Editor, more: object = {}): string {
  return ok(target, {
    type: 'createText',
    frame: { x: 0, y: 0, width: 0, height: 0 },
    runs: [runOf('abcd')],
    sizing: 'autoWidth',
    ...more,
  })[0]!;
}

const makeStyle = (target: Editor, style: Typography = BODY, name = 'Body') =>
  ok(target, { type: 'createTextStyle', name, style })[0]!;

const bind = (target: Editor, ids: readonly string[], style: string | null) =>
  ok(target, {
    type: 'bindProperty',
    ids,
    key: 'textStyle',
    ref: style === null ? null : { style },
  });

/** An editor with a style and a text bound to it. */
function bound(style: Typography = BODY, more: object = {}) {
  const target = editor();
  const id = makeText(target, more);
  const styleId = makeStyle(target, style);
  bind(target, [id], styleId);
  expect(refOf(target, id)).toEqual({ style: styleId });
  return { target, id, styleId };
}

describe('V81-A1 the document', () => {
  const parse = (value: unknown) => validateDocument(JSON.parse(JSON.stringify(value)));
  const failure = (value: unknown) => {
    const result = parse(value);
    return result.ok ? null : `${result.code} ${result.path}`;
  };
  const withStyles = (textStyles: unknown) => ({ ...doc(bound().target), textStyles });
  const good = { id: 's1', name: 'S', ...BODY };

  it('round-trips and writes the canonical key order', () => {
    const { target } = bound(HEAD);
    ok(target, { type: 'createColorStyle', name: 'C', paint: RED });
    ok(target, { type: 'createVariable', name: 'V', kind: 'number', value: 1 });
    const document = doc(target);
    const json = serializeDocument(document);
    const back = parseDocument(json);
    expect(back.ok && back.document).toEqual(document);
    const raw = JSON.parse(json) as Record<string, unknown>;
    expect(Object.keys(raw)).toEqual([
      'schemaVersion',
      'id',
      'colorStyles',
      'textStyles',
      'variables',
      'pages',
      'nodes',
    ]);
    expect(Object.keys((raw.textStyles as object[])[0]!)).toEqual([
      'id',
      'name',
      'family',
      'size',
      'weight',
      'italic',
      'letterSpacing',
      'lineHeight',
    ]);
  });

  it('drops defaults and keeps an absent table absent', () => {
    const plain = doc(editor());
    expect('textStyles' in plain).toBe(false);
    expect(serializeDocument(plain)).not.toContain('textStyles');
    const read = parse(
      withStyles([...styles(bound().target)!, { ...good, weight: 400, italic: false }]),
    );
    expect(read.ok && read.document.textStyles![1]).toEqual(good);
  });

  it('refuses each bad value at its path', () => {
    const at = (entry: unknown) => failure(withStyles([entry]));
    expect(failure(withStyles([]))).toBe('document.invalid-field /textStyles');
    expect(failure(withStyles({}))).toBe('document.invalid-field /textStyles');
    for (const [key, value] of [
      ['id', 3],
      ['name', ''],
      ['name', 'x'.repeat(201)],
      ['family', ''],
      ['size', 0],
      ['size', 4097],
      ['weight', 450],
      ['italic', 1],
      ['letterSpacing', 10.1],
      ['letterSpacing', -1.1],
      ['lineHeight', 10.1],
      ['lineHeight', 0],
    ] as const) {
      expect(at({ ...good, [key]: value }), key).toMatch(
        new RegExp(`^document\\.invalid-(field|id) /textStyles/0/${key}$`, 'u'),
      );
    }
    expect(at({ ...good, bold: true })).toBe('document.invalid-field /textStyles/0/bold');
    const { size, ...missing } = good;
    void size;
    expect(at(missing)).toBe('document.invalid-field /textStyles/0/size');
    const many = Array.from({ length: 1001 }, (_, i) => ({ ...good, id: `m${i}` }));
    expect(failure(withStyles(many))).toBe('document.invalid-field /textStyles');
  });

  it('keeps IDs unique against pages, nodes and the other tables', () => {
    const { target, id } = bound();
    const color = ok(target, { type: 'createColorStyle', name: 'C', paint: RED })[0]!;
    const variable = ok(target, {
      type: 'createVariable',
      name: 'V',
      kind: 'number',
      value: 1,
    })[0]!;
    const document = doc(target);
    const own = document.textStyles![0]!;
    const add = (entry: string) =>
      failure({ ...document, textStyles: [own, { ...good, id: entry }] });
    expect(add('s1')).toBeNull();
    for (const taken of [id, document.pages[0]!.id, color, own.id]) {
      expect(add(taken)).toBe('document.duplicate-id /textStyles/1/id');
    }
    // Variables are claimed after text styles (V81-S3).
    expect(add(variable)).toBe('document.duplicate-id /variables/items/0/id');
  });

  it('checks a binding: target, kind and value', () => {
    const { target, id, styleId } = bound();
    const color = ok(target, { type: 'createColorStyle', name: 'C', paint: RED })[0]!;
    const variable = ok(target, {
      type: 'createVariable',
      name: 'V',
      kind: 'number',
      value: 1,
    })[0]!;
    const with_ = (bindings: object, more: object = {}) => {
      const document = doc(target);
      const node = { ...document.nodes[id]!, bindings, ...more };
      return failure({ ...document, nodes: { ...document.nodes, [id]: node } });
    };
    const path = `/nodes/${id}/bindings`;
    expect(with_({ text: { style: color }, textStyle: { style: styleId } })).toBeNull();
    expect(with_({ opacity: { variable }, textStyle: { style: styleId } })).toBeNull();
    expect(with_({ textStyle: { style: 'gone' } })).toBe(
      `document.dangling-reference ${path}/textStyle`,
    );
    expect(with_({ textStyle: { variable: 'gone' } })).toBe(
      `document.dangling-reference ${path}/textStyle`,
    );
    for (const ref of [{ style: color }, { variable }]) {
      expect(with_({ textStyle: ref })).toBe(`document.invalid-field ${path}/textStyle`);
    }
    expect(with_({ text: { style: styleId } })).toBe(`document.invalid-field ${path}/text`);
    for (const more of [{ lineHeight: 2 }, { letterSpacing: 1 }, { runs: [runOf('a')] }]) {
      expect(with_({ textStyle: { style: styleId } }, more)).toBe(
        `document.invalid-field ${path}/textStyle`,
      );
    }
    const frame = ok(target, {
      type: 'createRectangle',
      frame: { x: 0, y: 0, width: 5, height: 5 },
      fill: RED,
    })[0]!;
    const document = doc(target);
    const nodes = {
      ...document.nodes,
      [frame]: { ...document.nodes[frame]!, bindings: { textStyle: { style: styleId } } },
    };
    expect(failure({ ...document, nodes })).toBe(
      `document.invalid-field /nodes/${frame}/bindings/textStyle`,
    );
  });

  it('is read only at v8 and never in a fragment', () => {
    const document = doc(bound().target);
    expect(parse({ ...document, schemaVersion: 7 }).ok).toBe(false);
    const { pages, nodes, ...rest } = document;
    void rest;
    const fragment = { schemaVersion: 8, id: 'f', pages, nodes };
    expect(validateFragmentTree(fragment as never).ok).toBe(true);
    expect(validateFragmentTree({ ...fragment, textStyles: document.textStyles }).ok).toBe(false);
  });
});

describe('V81-A2 the commands', () => {
  it('creates, renames, changes and removes, each in one step and none without a change', () => {
    const target = editor();
    const id = step(target, {
      type: 'createTextStyle',
      name: 'Head',
      style: { ...BODY, weight: 400, italic: false },
    })[0]!;
    expect(styles(target)).toEqual([{ id, name: 'Head', ...BODY }]);
    const update = (more: object) => ({ type: 'updateTextStyle', id, ...more }) as Command;
    expect(step(target, update({ name: 'H1' }))).toEqual([]);
    step(target, update({ style: { weight: 700, italic: true, size: undefined } }));
    expect(styles(target)).toEqual([{ id, name: 'H1', ...BODY, weight: 700, italic: true }]);
    step(target, update({ style: { weight: 400, italic: false } }));
    expect(styles(target)).toEqual([{ id, name: 'H1', ...BODY }]);
    const before = depth(target);
    for (const more of [{}, { name: 'H1' }, { style: { size: 20 } }]) ok(target, update(more));
    expect(depth(target)).toBe(before);
    step(target, { type: 'removeTextStyle', id });
    expect('textStyles' in doc(target)).toBe(false);
    ok(target, { type: 'undo' });
    expect(styles(target)).toHaveLength(1);
  });

  it('refuses in the order of E2', () => {
    const { target, id, styleId } = bound();
    const color = ok(target, { type: 'createColorStyle', name: 'C', paint: RED })[0]!;
    const number = ok(target, { type: 'createVariable', name: 'V', kind: 'number', value: 1 })[0]!;
    const create = (more: object) =>
      refused(target, { type: 'createTextStyle', name: 'S', style: BODY, ...more });
    const invalid = 'editor.invalid-command';
    expect(create({ name: '', style: 1 })).toBe(`${invalid} /name`);
    for (const style of [1, null, [], {}, { size: undefined }]) {
      expect(create({ style })).toBe(`${invalid} /style`);
    }
    expect(create({ style: { bold: true, family: '' } })).toBe(`${invalid} /style/bold`);
    expect(create({ style: { ...BODY, 'a/b': 1 } })).toBe(`${invalid} /style/a~1b`);
    expect(create({ style: { size: 0 } })).toBe(`${invalid} /style/family`);
    expect(create({ style: { ...BODY, size: 0, lineHeight: 0 } })).toBe(`${invalid} /style/size`);
    expect(create({ style: { ...BODY, size: 0.4, lineHeight: 0 } })).toBe(
      `${invalid} /style/lineHeight`,
    );
    expect(create({ style: { ...BODY, size: 0.4 } })).toBe(`${invalid} /style/size`);
    const update = (more: object) =>
      refused(target, { type: 'updateTextStyle', id: 'gone', ...more });
    expect(update({ name: '' })).toBe(`${invalid} /name`);
    expect(update({ style: {} })).toBe(`${invalid} /style`);
    expect(update({ style: { weight: 450 } })).toBe(`${invalid} /style/weight`);
    expect(update({ style: { size: 9 } })).toBe('editor.unknown-style');
    expect(update({ id: color })).toBe('editor.unknown-style');
    expect(refused(target, { type: 'removeTextStyle', id: color })).toBe('editor.unknown-style');
    expect(refused(target, { type: 'removeColorStyle', id: styleId })).toBe('editor.unknown-style');
    expect(refused(target, { type: 'updateColorStyle', id: styleId, name: 'x' })).toBe(
      'editor.unknown-style',
    );
    const bindRef = (key: string, ref: object) =>
      refused(target, { type: 'bindProperty', ids: [id], key, ref });
    expect(bindRef('textStyle', { style: 'gone' })).toBe('editor.unknown-style');
    expect(bindRef('textStyle', { style: color })).toBe('editor.binding-type');
    expect(bindRef('textStyle', { variable: 'gone' })).toBe('editor.unknown-variable');
    expect(bindRef('textStyle', { variable: number })).toBe('editor.binding-type');
    expect(bindRef('text', { style: styleId })).toBe('editor.binding-type');
    expect(bindRef('opacity', { style: styleId })).toBe('editor.binding-type');
  });

  it('refuses the 1,001st style', () => {
    const textStyles: NamedTextStyle[] = Array.from({ length: 1000 }, (_, i) => ({
      id: `s${i}`,
      name: 'S',
      ...BODY,
    }));
    const target = editor({ document: { ...doc(editor()), textStyles } });
    expect(refused(target, { type: 'createTextStyle', name: 'S', style: BODY })).toBe(
      'editor.table-limit',
    );
  });

  it('keeps a loaded size below 0.5 through a rename, another field and a bind', () => {
    const small = { id: 's', name: 'S', ...BODY, size: 0.3 };
    const target = editor({ document: { ...doc(editor()), textStyles: [small] } });
    step(target, { type: 'updateTextStyle', id: 's', name: 'T' });
    step(target, { type: 'updateTextStyle', id: 's', style: { weight: 600 } });
    const id = makeText(target);
    bind(target, [id], 's');
    expect(text(target, id).runs[0]).toMatchObject({ size: 0.3, weight: 600 });
  });

  it('draws IDs that are not in the table', () => {
    const textStyles = [{ id: 'n1', name: 'S', ...BODY }];
    const target = editor({ document: { ...doc(editor()), textStyles } });
    expect(makeText(target)).not.toBe('n1');
  });
});

describe('V81-A3 applying and changing a style', () => {
  it('restyles every run and keeps what a style does not hold', () => {
    const target = editor();
    const id = makeText(target, {
      sizing: 'fixed',
      frame: { x: 0, y: 0, width: 300, height: 300 },
      align: 'center',
      paragraphs: [{ list: 'bullet' }, {}],
      runs: [
        runOf('ab', { weight: 700 }),
        runOf('c', { size: 12 }),
        runOf('d\n', { color: BLUE }),
        runOf('e', { underline: true, strikethrough: true, italic: true }),
      ],
    });
    ok(target, { type: 'setTextProps', id, verticalAlign: 'middle' });
    const before = text(target, id);
    const style = makeStyle(target, HEAD);
    expect(
      step(target, { type: 'bindProperty', ids: [id], key: 'textStyle', ref: { style } }),
    ).toEqual([id]);
    const look = { family: 'Lora', size: 40, weight: 700, italic: true };
    expect(text(target, id)).toEqual({
      ...before,
      runs: [
        { ...runOf('abc'), ...look },
        { ...runOf('d\n', { color: BLUE }), ...look },
        { ...runOf('e'), ...look, underline: true, strikethrough: true },
      ],
      letterSpacing: 0.1,
      lineHeight: 1,
      bindings: { textStyle: { style } },
    });
  });

  it('reaches both automatic sizings on two pages, with the growth anchor and the layout', () => {
    const target = editor();
    const style = makeStyle(target);
    // 4 letters at 20 are 40 wide, at 40 are 80; right alignment keeps the right edge.
    const right = makeText(target, {
      runs: [runOf('abcd', { family: 'Inter', size: 20 })],
      align: 'right',
      frame: { x: 100, y: 0, width: 0, height: 0 },
    });
    const wrapped = makeText(target, {
      runs: [runOf('ab ab', { family: 'Inter', size: 20 })],
      sizing: 'autoHeight',
      frame: { x: 0, y: 0, width: 60, height: 0 },
    });
    const frame = ok(target, {
      type: 'createFrame',
      frame: { x: 0, y: 300, width: 500, height: 100 },
    })[0]!;
    const inside = makeText(target, { parent: frame });
    const box = { x: 0, y: 0, width: 10, height: 10 };
    const after = ok(target, { type: 'createRectangle', frame: box, fill: RED, parent: frame })[0]!;
    ok(target, { type: 'addAutoLayout', ids: [frame] });
    ok(target, { type: 'setLayout', ids: [frame], autoLayout: { direction: 'horizontal' } });
    bind(target, [right, wrapped, inside], style);
    const old = [right, wrapped, inside, after].map((id) => doc(target).nodes[id]!.frame);
    ok(target, { type: 'addPage', name: 'Two' });
    const pages = doc(target).pages;
    ok(target, { type: 'setActivePage', id: pages[1]!.id });
    const far = makeText(target);
    bind(target, [far], style);
    expect(step(target, { type: 'updateTextStyle', id: style, style: { size: 40 } })).toEqual([]);
    for (const id of [right, wrapped, inside, far]) {
      expect(text(target, id).runs[0]!.size).toBe(40);
      expect(refOf(target, id)).toEqual({ style });
    }
    const now = [right, wrapped, inside, after].map((id) => doc(target).nodes[id]!.frame);
    expect(now[0]!.width).toBe(80);
    expect(now[0]!.x + 80).toBeCloseTo(old[0]!.x + old[0]!.width);
    expect(now[1]!.width).toBe(60);
    expect(now[1]!.height).toBe(120);
    expect(now[3]!.x - old[3]!.x).toBeCloseTo(now[2]!.width - old[2]!.width);
    expect(text(target, far).frame.width).toBe(80);
    ok(target, { type: 'undo' });
    expect(text(target, far).runs[0]!.size).toBe(20);
  });

  it('lays out only what changed, and needs no port when nothing does', () => {
    let calls = 0;
    const port = createFakeTextLayout();
    const layout = port.layout.bind(port);
    port.layout = (request) => {
      calls += 1;
      return layout(request);
    };
    const target = editor({ textLayout: port });
    const same = makeText(target, { runs: [runOf('abcd', { size: 20 })] });
    const other = makeText(target, { runs: [runOf('wxyz', { size: 11 })] });
    const fixed = makeText(target, { sizing: 'fixed', runs: [runOf('ijkl', { size: 12 })] });
    const style = makeStyle(target, { ...BODY, family: 'Test', lineHeight: 1.2 });
    calls = 0;
    bind(target, [same], style);
    expect(calls).toBe(0);
    bind(target, [same, other, fixed], style);
    expect(calls).toBe(1);

    const document = doc(target);
    const bare = createEditor({ document, ids: createCounterIdSource('m') });
    const update = { type: 'updateTextStyle', id: style, style: { size: 30 } };
    expect(refused(bare, update)).toBe('editor.no-text-layout');
    ok(bare, { type: 'bindProperty', ids: [same], key: 'textStyle', ref: null });
    ok(bare, { type: 'bindProperty', ids: [same], key: 'textStyle', ref: { style } });
    expect(refOf(bare, same)).toEqual({ style });
  });

  it.each([
    ['left', 0],
    ['center', 0.5],
    ['right', 1],
  ] as const)('refits for the spacing or the line height alone, anchored %s', (align, k) => {
    const { target, id, styleId } = bound(BODY, { align });
    const a = text(target, id).frame;
    expect(a).toMatchObject({ width: 40, height: 30 });
    ok(target, { type: 'updateTextStyle', id: styleId, style: { letterSpacing: 1 } });
    const b = text(target, id).frame;
    expect(b).toMatchObject({ width: 120, height: 30 });
    expect(b.x + b.width * k).toBeCloseTo(a.x + a.width * k);
    ok(target, { type: 'updateTextStyle', id: styleId, style: { lineHeight: 2 } });
    expect(text(target, id).frame).toMatchObject({ width: 120, height: 40 });
  });

  it('is independent of the colour', () => {
    const { target, id, styleId } = bound();
    const color = ok(target, { type: 'createColorStyle', name: 'C', paint: BLUE })[0]!;
    ok(target, { type: 'bindProperty', ids: [id], key: 'text', ref: { style: color } });
    ok(target, { type: 'updateTextStyle', id: styleId, style: { size: 24 } });
    ok(target, { type: 'updateColorStyle', id: color, paint: RED });
    expect(text(target, id)).toMatchObject({
      runs: [{ size: 24, color: RED }],
      bindings: { text: { style: color }, textStyle: { style: styleId } },
    });
  });

  it('keeps the look when the style goes or is taken off', () => {
    for (const command of ['removeTextStyle', 'bindProperty'] as const) {
      const { target, id, styleId } = bound(HEAD);
      const { bindings, ...rest } = text(target, id);
      void bindings;
      step(
        target,
        command === 'removeTextStyle'
          ? { type: command, id: styleId }
          : { type: command, ids: [id], key: 'textStyle', ref: null },
      );
      expect(text(target, id)).toEqual(rest);
      ok(target, { type: 'undo' });
      expect(refOf(target, id)).toEqual({ style: styleId });
    }
  });
});

describe('V81-A4 direct edits', () => {
  type Case = (target: Editor, id: string) => void;
  const range = { start: 0, end: 2 };
  const detaching: Record<string, Case> = {
    'setTextStyle on a word': (t, id) =>
      ok(t, { type: 'setTextStyle', id, ...range, style: { size: 9 } }),
    'toggleTextStyle in edit mode': (t, id) => {
      ok(t, { type: 'enterTextEdit', id, anchor: 0, focus: 2 });
      ok(t, { type: 'toggleTextStyle', key: 'bold' });
    },
    'typed text in another style': (t, id) => {
      ok(t, { type: 'enterTextEdit', id, anchor: 1, focus: 1 });
      ok(t, { type: 'toggleTextStyle', key: 'italic' });
      ok(t, { type: 'input', event: { kind: 'textinput', text: 'x' } });
    },
    'letter spacing': (t, id) => ok(t, { type: 'setTextProps', id, letterSpacing: 1 }),
    'line height': (t, id) => ok(t, { type: 'setTextProps', id, lineHeight: 2 }),
  };
  const keeping: Record<string, Case> = {
    colour: (t, id) => ok(t, { type: 'setTextStyle', id, ...range, style: { color: BLUE } }),
    underline: (t, id) => ok(t, { type: 'setTextStyle', id, ...range, style: { underline: true } }),
    strikethrough: (t, id) =>
      ok(t, { type: 'setTextStyle', id, ...range, style: { strikethrough: true } }),
    typing: (t, id) => {
      ok(t, { type: 'enterTextEdit', id, anchor: 4, focus: 4 });
      ok(t, { type: 'input', event: { kind: 'textinput', text: 'x' } });
    },
    list: (t, id) => ok(t, { type: 'setTextList', id, ...range, list: 'bullet' }),
    alignment: (t, id) => ok(t, { type: 'setTextProps', id, align: 'right' }),
    sizing: (t, id) => ok(t, { type: 'setTextProps', id, sizing: 'fixed' }),
  };

  it.each(Object.entries(detaching))('%s detaches', (_name, edit) => {
    const { target, id, styleId } = bound();
    edit(target, id);
    expect(refOf(target, id)).toBeUndefined();
    ok(target, { type: 'undo' });
    expect(refOf(target, id)).toEqual({ style: styleId });
    ok(target, { type: 'redo' });
    expect(refOf(target, id)).toBeUndefined();
  });

  it.each(Object.entries(keeping))('%s does not', (_name, edit) => {
    const { target, id, styleId } = bound();
    const before = doc(target);
    edit(target, id);
    expect(doc(target)).not.toBe(before);
    expect(refOf(target, id)).toEqual({ style: styleId });
  });

  it('a group scale that changes the size detaches', () => {
    const { target, id } = bound();
    const group = ok(target, { type: 'groupNodes', ids: [id], kind: 'group' })[0]!;
    expect(refOf(target, id)).toBeDefined();
    const { x, y, width, height } = doc(target).nodes[group]!.frame;
    ok(target, {
      type: 'setFrames',
      frames: [{ id: group, frame: { x, y, width: width * 2, height: height * 2 } }],
    });
    expect(text(target, id).runs[0]!.size).toBe(40);
    expect(refOf(target, id)).toBeUndefined();
    ok(target, { type: 'undo' });
    expect(refOf(target, id)).toBeDefined();
    ok(target, { type: 'redo' });
    expect(refOf(target, id)).toBeUndefined();
  });

  it.each([
    [{ lineHeight: 3 }, false],
    [{ align: 'right' }, true],
  ] as const)('a committed gesture of %j is one step', (props, keeps) => {
    const { target, id, styleId } = bound();
    ok(target, { type: 'setTool', tool: 'ext.hold' });
    ok(target, {
      type: 'input',
      event: { kind: 'pointerdown', point: { x: 0, y: 0 }, modifiers: none },
    });
    const before = depth(target);
    const { gesture } = held!;
    expect(gesture.begin()).toBe(true);
    gesture.replace([{ type: 'updateTextStyle', id: styleId, style: { size: 30 } }]);
    gesture.replace([{ type: 'setTextProps', id, ...props }]);
    gesture.commit();
    expect(depth(target)).toBe(before + 1);
    expect(refOf(target, id)).toEqual(keeps ? { style: styleId } : undefined);
    expect(text(target, id).runs[0]!.size).toBe(20);
    ok(target, { type: 'undo' });
    expect(refOf(target, id)).toEqual({ style: styleId });
  });

  it('follows a gesture and returns when it is cancelled', () => {
    const { target, id, styleId } = bound();
    ok(target, { type: 'setTool', tool: 'ext.hold' });
    ok(target, {
      type: 'input',
      event: { kind: 'pointerdown', point: { x: 0, y: 0 }, modifiers: none },
    });
    const { gesture } = held!;
    expect(gesture.begin()).toBe(true);
    expect(
      gesture.replace([{ type: 'updateTextStyle', id: styleId, style: { size: 30 } }]),
    ).toMatchObject({ ok: true });
    expect(text(target, id).runs[0]!.size).toBe(30);
    expect(refOf(target, id)).toEqual({ style: styleId });
    expect(gesture.replace([{ type: 'setTextProps', id, lineHeight: 3 }])).toMatchObject({
      ok: true,
    });
    expect(text(target, id).runs[0]!.size).toBe(20);
    expect(refOf(target, id)).toBeUndefined();
    gesture.cancel();
    expect(refOf(target, id)).toEqual({ style: styleId });
  });
});

/** A symbol of one text and `count` instances of it. */
function symbol(target: Editor, count = 2) {
  const label = makeText(target, { runs: [runOf('abcd')] });
  const [made] = ok(target, { type: 'createSymbol', ids: [label] });
  const source = Object.values(doc(target).nodes).find((n: NodeV8) => n.type === 'symbol')!;
  void made;
  const instances = Array.from(
    { length: count },
    (_, i) =>
      ok(target, {
        type: 'createInstance',
        symbol: source.id,
        frame: { x: 0, y: 100 * (i + 1), width: 20, height: 12 },
      })[0]!,
  );
  return { label, source: source.id, instances };
}

const setOwn = (target: Editor, id: string, node: string, runs: TextRun[]) =>
  ok(target, { type: 'setInstanceText', id, node, runs });

describe('V81-A5 instance texts', () => {
  it('follow a first apply and a style edit while they look like the source', () => {
    const target = editor();
    const { label, instances } = symbol(target, 3);
    const [like, unlike, mixed] = instances as [string, string, string];
    setOwn(target, like, label, [runOf('buy', { color: BLUE }), runOf('now')]);
    setOwn(target, unlike, label, [runOf('buy', { size: 30 })]);
    setOwn(target, mixed, label, [runOf('buy'), runOf('now', { weight: 700 })]);
    const others = [unlike, mixed].map((id) => instance(target, id).textOverrides);
    const style = makeStyle(target, HEAD);
    const look = { family: 'Lora', size: 40, weight: 700, italic: true };
    expect(
      step(target, { type: 'bindProperty', ids: [label], key: 'textStyle', ref: { style } }),
    ).toEqual([label]);
    expect(instance(target, like).textOverrides[label]!.runs).toEqual([
      { ...runOf('buy', { color: BLUE }), ...look },
      { ...runOf('now'), ...look },
    ]);
    step(target, { type: 'updateTextStyle', id: style, style: { size: 30, weight: 400 } });
    expect(instance(target, like).textOverrides[label]!.runs[1]).toEqual({
      ...runOf('now', { family: 'Lora', size: 30 }),
      italic: true,
    });
    expect([unlike, mixed].map((id) => instance(target, id).textOverrides)).toEqual(others);
    ok(target, { type: 'undo' });
    ok(target, { type: 'undo' });
    expect(instance(target, like).textOverrides[label]!.runs[1]).toEqual(runOf('now'));
  });

  it('on another page follow too, and one that comes to match follows from then on', () => {
    const target = editor();
    const { label, source, instances } = symbol(target, 1);
    setOwn(target, instances[0]!, label, [runOf('buy', { size: 20 })]);
    ok(target, { type: 'addPage', name: 'Two' });
    ok(target, { type: 'setActivePage', id: doc(target).pages[1]!.id });
    const far = ok(target, {
      type: 'createInstance',
      symbol: source,
      frame: { x: 0, y: 0, width: 20, height: 12 },
    })[0]!;
    setOwn(target, far, label, [runOf('far')]);
    ok(target, { type: 'setActivePage', id: doc(target).pages[0]!.id });
    const base = { ...BODY, family: 'Test', size: 10 };
    const style = makeStyle(target, base);
    bind(target, [label], style);
    const sizes = () =>
      [instances[0]!, far].map((id) => instance(target, id).textOverrides[label]!.runs[0]!.size);
    ok(target, { type: 'updateTextStyle', id: style, style: { size: 20 } });
    expect(sizes()).toEqual([20, 20]);
    ok(target, { type: 'updateTextStyle', id: style, style: { size: 24 } });
    expect(sizes()).toEqual([24, 24]);
    // A direct edit, a removal and a detach leave the overrides alone.
    ok(target, { type: 'setTextStyle', id: label, start: 0, end: 4, style: { size: 50 } });
    expect(sizes()).toEqual([24, 24]);
    ok(target, { type: 'undo' });
    ok(target, { type: 'bindProperty', ids: [label], key: 'textStyle', ref: null });
    ok(target, { type: 'undo' });
    ok(target, { type: 'removeTextStyle', id: style });
    expect(sizes()).toEqual([24, 24]);
  });

  it('on another page follow a first apply and a pasted style, in one step', () => {
    for (const paste of [false, true]) {
      const target = editor();
      const { label, source, instances } = symbol(target, 1);
      const from = makeText(target);
      const style = makeStyle(target);
      bind(target, [from], style);
      ok(target, { type: 'addPage', name: 'Two' });
      const [one, two] = doc(target).pages;
      ok(target, { type: 'setActivePage', id: two!.id });
      const frame = { x: 0, y: 0, width: 20, height: 12 };
      const far = ok(target, { type: 'createInstance', symbol: source, frame })[0]!;
      setOwn(target, far, label, [runOf('far')]);
      ok(target, { type: 'setActivePage', id: one!.id });
      setOwn(target, instances[0]!, label, [runOf('near')]);
      const sizes = () =>
        [instances[0]!, far].map((id) => instance(target, id).textOverrides[label]!.runs[0]!.size);
      if (paste) {
        ok(target, { type: 'copyStyle', id: from });
        step(target, { type: 'pasteStyle', ids: [label] });
      } else {
        step(target, { type: 'bindProperty', ids: [label], key: 'textStyle', ref: { style } });
      }
      expect(sizes()).toEqual([20, 20]);
      ok(target, { type: 'undo' });
      expect(sizes()).toEqual([10, 10]);
      expect(refOf(target, label)).toBeUndefined();
    }
  });

  it('keep an override keyed __proto__', () => {
    const first = editor();
    const other = makeText(first);
    const label = makeText(first);
    const source = ok(first, { type: 'createSymbol', ids: [other, label] })[0]!;
    // The same document with the first text renamed to `__proto__`.
    const json = JSON.stringify(doc(first)).replaceAll(`"${other}"`, '"__proto__"');
    const target = editor({
      document: JSON.parse(json) as DocumentV8,
      ids: createCounterIdSource('m'),
    });
    const frame = { x: 0, y: 0, width: 20, height: 12 };
    const own = ok(target, { type: 'createInstance', symbol: source, frame })[0]!;
    setOwn(target, own, '__proto__', [runOf('x')]);
    setOwn(target, own, label, [runOf('y')]);
    bind(target, [label], makeStyle(target));
    const overrides = Object.entries(instance(target, own).textOverrides);
    expect(overrides.map(([key, { runs }]) => [key, runs[0]!.text, runs[0]!.size])).toEqual([
      ['__proto__', 'x', 10],
      [label, 'y', 20],
    ]);
  });

  it('follow a pasted style, also when the instance is pasted onto as well', () => {
    const target = editor();
    const { label, instances } = symbol(target, 1);
    const own = instances[0]!;
    setOwn(target, own, label, [runOf('buy')]);
    const from = makeText(target);
    const style = makeStyle(target);
    bind(target, [from], style);
    ok(target, { type: 'setNodeProps', id: from, props: { opacity: 0.5 } });
    ok(target, { type: 'copyStyle', id: from });
    step(target, { type: 'pasteStyle', ids: [own, label] });
    expect(refOf(target, label)).toEqual({ style });
    expect(instance(target, own).opacity).toBe(0.5);
    expect(instance(target, own).textOverrides[label]!.runs).toEqual([
      runOf('buy', { family: 'Inter', size: 20 }),
    ]);
    // An unbound look freezes the overrides, as a direct edit does.
    ok(target, { type: 'setTextStyle', id: from, start: 0, end: 4, style: { size: 44 } });
    ok(target, { type: 'copyStyle', id: from });
    ok(target, { type: 'pasteStyle', ids: [label] });
    expect(refOf(target, label)).toBeUndefined();
    expect(instance(target, own).textOverrides[label]!.runs[0]!.size).toBe(20);
  });

  it('carried by a variant switch follow the new variant only if they look like it', () => {
    for (const size of [10, 18]) {
      const target = editor();
      const first = symbol(target, 1);
      const label = makeText(target, { runs: [runOf('abcd', { size })] });
      const second = ok(target, { type: 'createSymbol', ids: [label] })[0]!;
      ok(target, { type: 'setNodeProps', id: first.source, props: { name: 'A' } });
      ok(target, { type: 'setNodeProps', id: second, props: { name: 'B' } });
      const own = first.instances[0]!;
      setOwn(target, own, first.label, [runOf('buy')]);
      ok(target, { type: 'combineAsVariants', ids: [first.source, second] });
      ok(target, { type: 'setInstanceVariant', id: own, values: { 'Property 1': 'B' } });
      const style = makeStyle(target);
      bind(target, [label], style);
      const { runs } = instance(target, own).textOverrides[label]!;
      expect(runs[0]!.size).toBe(size === 10 ? 20 : 10);
    }
  });
});

describe('V81-A6 copies', () => {
  it('duplicate and paste keep the binding, a paste into another document brings the style (V-157)', () => {
    const { target, id, styleId } = bound();
    const twin = ok(target, { type: 'duplicateNodes', ids: [id] })[0]!;
    expect(refOf(target, twin)).toEqual({ style: styleId });
    ok(target, { type: 'copy', ids: [id] });
    const pasted = ok(target, { type: 'paste' })[0]!;
    expect(refOf(target, pasted)).toEqual({ style: styleId });
    const clipboard = target.query({ type: 'clipboard' })!;
    const other = editor();
    const moved = ok(other, { type: 'paste', text: clipboard })[0]!;
    expect(refOf(other, moved)).toEqual({ style: doc(other).textStyles![0]!.id });
    expect(text(other, moved).runs).toEqual(text(target, id).runs);
    ok(target, { type: 'updateTextStyle', id: styleId, style: { size: 33 } });
    for (const copy of [twin, pasted]) expect(text(target, copy).runs[0]!.size).toBe(33);
  });

  it('a detached instance keeps it unless its scale changed the size', () => {
    const target = editor();
    const { label, instances } = symbol(target);
    const style = makeStyle(target);
    bind(target, [label], style);
    const [plain, scaled] = instances as [string, string];
    const { x, y, width, height } = instance(target, scaled).frame;
    ok(target, {
      type: 'setFrames',
      frames: [{ id: scaled, frame: { x, y, width: width * 2, height: height * 2 } }],
    });
    ok(target, { type: 'detachInstances', ids: [plain, scaled] });
    const copies = Object.values(doc(target).nodes).filter(
      (n): n is TextNodeV8 => n.type === 'text' && n.id !== label,
    );
    const look = copies.map((n) => [n.runs[0]!.size, n.bindings?.textStyle]);
    expect(look).toHaveLength(2);
    expect(look).toContainEqual([20, { style }]);
    expect(look).toContainEqual([40, undefined]);
  });

  it('copy style carries the current style, else the look, and clears the target', () => {
    const { target, id, styleId } = bound();
    const [a, b, c] = [makeText(target), makeText(target), makeText(target)] as const;
    ok(target, { type: 'copyStyle', id });
    ok(target, { type: 'updateTextStyle', id: styleId, style: { size: 31, weight: 300 } });
    ok(target, { type: 'pasteStyle', ids: [a] });
    expect(text(target, a)).toMatchObject({
      runs: [{ size: 31, weight: 300 }],
      bindings: { textStyle: { style: styleId } },
    });
    ok(target, { type: 'copyStyle', id: b });
    ok(target, { type: 'pasteStyle', ids: [a] });
    expect(refOf(target, a)).toBeUndefined();
    expect(text(target, a).runs[0]).toEqual(runOf('abcd'));
    ok(target, { type: 'copyStyle', id });
    ok(target, { type: 'removeTextStyle', id: styleId });
    ok(target, { type: 'pasteStyle', ids: [c] });
    expect(text(target, c).runs[0]).toMatchObject({ family: 'Inter', size: 31 });
    expect(refOf(target, c)).toBeUndefined();
  });

  it('a loaded document drops the copied binding', () => {
    const { target, id } = bound();
    ok(target, { type: 'copyStyle', id });
    const document = doc(target);
    ok(target, { type: 'bindProperty', ids: [id], key: 'textStyle', ref: null });
    ok(target, { type: 'loadDocument', document });
    const other = makeText(target);
    ok(target, { type: 'pasteStyle', ids: [other] });
    expect(text(target, other).runs[0]).toMatchObject({ family: 'Inter', size: 20 });
    expect(refOf(target, other)).toBeUndefined();
  });
});
