import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  parseDocument,
  serializeDocument,
  validateAnyDocument,
  validateDocument,
  validateNode,
  variableModes,
  type DocumentV8,
  type NodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type CommandResult,
  type DocumentCommand,
  type Editor,
  type EditorOptions,
  type Modifiers,
  type PagePoint,
} from '../../packages/editor-core/src/index.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import {
  FORMAT_REVISION,
  REVISION_RULES,
  requiredRevision,
} from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import {
  autoLayout,
  box,
  frame,
  rawDocument,
  rect,
  text,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-138 contract (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md), unit
// U2: V138-A05 (the key `variableMode`, the effective mode and the format revision) and V138-A06
// (the command and what follows a mode). After every command the document passes
// `validateDocument`. What an instance shows is U3's.

const red = { r: 1, g: 0, b: 0, a: 1 };
const blue = { r: 0, g: 0, b: 1, a: 1 };
const green = { r: 0, g: 1, b: 0, a: 1 };
const grey = { r: 0.5, g: 0.5, b: 0.5, a: 1 };

/** Ink is red in Light and blue in Dark, `other` green and grey, `see` an opacity. */
const variables = (mode = 'light') => ({
  modes: [
    { id: 'light', name: 'Light' },
    { id: 'dark', name: 'Dark' },
  ],
  mode,
  items: [
    { id: 'ink', name: 'Ink', type: 'color', values: { light: red, dark: blue } },
    { id: 'other', name: 'Other', type: 'color', values: { light: green, dark: grey } },
    { id: 'see', name: 'See', type: 'number', values: { light: 1, dark: 0.5 } },
  ],
});

const ink = { fill: { variable: 'ink' } };
/** A rectangle bound to `ink`, with the colour given. */
const inked = (
  id: string,
  parent: string,
  fill: unknown = red,
  extra: Record<string, unknown> = {},
): Loose => rect(id, parent, box(10, 10, 40, 40), { fill, bindings: ink, ...extra });

const instance = (id: string, parent: string, symbol: string, extra: object = {}): Loose => {
  const {
    fill: _fill,
    stroke: _stroke,
    children: _children,
    ...node
  } = frame(id, parent, box(0, 300, 100, 100), []);
  void [_fill, _stroke, _children];
  return { ...node, type: 'instance', symbol, textOverrides: {}, ...extra };
};

const raw = (nodes: readonly Loose[], tables: object | null = variables()) => ({
  ...rawDocument(nodes),
  ...(tables === null ? {} : { variables: tables }),
});

function refusal(value: unknown) {
  const result = validateDocument(value);
  // The reader of files answers the same.
  expect(validateAnyDocument(value)).toEqual(result);
  return result.ok ? null : [result.code, result.path];
}

function valid(value: unknown): DocumentV8 {
  const result = validateDocument(value);
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
}

const dark = { variableMode: 'dark' };

describe('V138-A05 the key (B-S1)', () => {
  const holders = [
    frame('f', 'p1', box(0, 0, 100, 100), [], dark),
    { ...frame('s', 'p1', box(200, 0, 100, 100), []), type: 'symbol', ...dark },
    instance('i', 'p1', 's', dark),
  ];

  it('stays on a frame, a component and an instance, and is written before `bindings`', () => {
    const bound = holders.map((node) => ({
      ...node,
      opacity: 0.5,
      bindings: { opacity: { variable: 'see' } },
    }));
    const document = valid(raw(bound));
    const written = serializeDocument(document);
    const nodes = (JSON.parse(written) as DocumentV8).nodes;
    for (const id of ['f', 's', 'i']) {
      expect(document.nodes[id]).toMatchObject(dark);
      const keys = Object.keys(nodes[id]!);
      expect(keys.indexOf('variableMode')).toBe(keys.indexOf('bindings') - 1);
      expect(keys).toContain('bindings');
    }
    const again = parseDocument(written);
    expect(again.ok && serializeDocument(again.document)).toBe(written);
  });

  it.each([
    ['rectangle', rect('n', 'p1', box(0, 0, 10, 10), dark)],
    ['text', text('n', 'p1', box(0, 0, 10, 20), 'a', dark)],
    ['group', groupOf('n', ['c'], dark)],
  ])('is refused on a %s', (type, node) => {
    const more = type === 'group' ? [rect('c', 'n', box(0, 0, 10, 10))] : [];
    expect(refusal(raw([node, ...more]))).toEqual([
      'document.invalid-field',
      '/nodes/n/variableMode',
    ]);
  });

  it('is refused on a component set, and with a value that is no ID', () => {
    const set = {
      ...frame('n', 'p1', box(0, 0, 100, 100), ['s'], dark),
      type: 'symbolSet',
    };
    const variant = {
      ...frame('s', 'n', box(0, 0, 50, 50), []),
      type: 'symbol',
      variant: { Property: 'a' },
    };
    const at = ['document.invalid-field', '/nodes/n/variableMode'];
    expect(refusal(raw([set, variant]))).toEqual(at);
    for (const variableMode of ['', 3, null, 'a\u0000']) {
      expect(refusal(raw([frame('n', 'p1', box(0, 0, 9, 9), [], { variableMode })]))).toEqual(at);
    }
  });

  it('must name a mode, checked after the aliases and before the bindings', () => {
    const lost = frame('f', 'p1', box(0, 0, 100, 100), [], { variableMode: 'zz' });
    const at = ['document.dangling-reference', '/nodes/f/variableMode'];
    expect(refusal(raw([lost]))).toEqual(at);
    expect(refusal(raw([lost], null))).toEqual(at);
    // `a` comes before `f`, but the modes of all nodes come before the bindings of any.
    const wrong = inked('a', 'p1', green);
    expect(refusal(raw([wrong, lost]))).toEqual(at);
    expect(refusal(raw([wrong]))).toEqual(['document.invalid-field', '/nodes/a/bindings/fill']);
    const tables = variables();
    (tables.items[0]!.values as Record<string, unknown>).dark = { alias: 'zz' };
    expect(refusal(raw([lost], tables))).toEqual([
      'document.dangling-reference',
      '/variables/items/0/values/dark',
    ]);
    // A node by itself, as in a fragment, has no table to check against.
    const node = valid(raw(holders)).nodes.f!;
    expect(validateNode({ ...node, variableMode: 'zz' })).toMatchObject({ ok: true });
  });
});

function groupOf(id: string, children: string[], extra: object = {}): Loose {
  const { fill: _fill, stroke: _stroke, ...node } = frame(id, 'p1', box(0, 0, 100, 100), children);
  void [_fill, _stroke];
  return { ...node, type: 'group', ...extra };
}

describe('V138-A05 the effective mode (B-S2, B-S3)', () => {
  const nested = (deep: Record<string, unknown>) => [
    frame('f', 'p1', box(0, 0, 400, 400), ['g'], dark),
    { ...groupOf('g', ['h']), parent: 'f' },
    frame('h', 'g', box(0, 0, 100, 100), ['n'], deep),
    inked('n', 'h', 'variableMode' in deep ? red : blue),
    inked('out', 'p1'),
  ];

  it('is the own key, else the nearest one above, else that of the document', () => {
    const document = valid(raw(nested({})));
    const mode = variableModes((id) => document.nodes[id], document.variables!.mode);
    expect(['n', 'h', 'g', 'f', 'out', 'p1'].map(mode)).toEqual([
      ...['dark', 'dark', 'dark', 'dark'],
      ...['light', 'light'],
    ]);
    const inner = valid(raw(nested({ variableMode: 'light' })));
    const own = variableModes((id) => inner.nodes[id], 'light');
    expect(['f', 'g', 'h', 'n'].map(own)).toEqual(['dark', 'dark', 'light', 'light']);
  });

  it('a bound child in a Dark frame holds the Dark value and no other', () => {
    const child = (fill: unknown) =>
      refusal(raw([frame('f', 'p1', box(0, 0, 100, 100), ['n'], dark), inked('n', 'f', fill)]));
    expect(child(blue)).toBeNull();
    expect(child(red)).toEqual(['document.invalid-field', '/nodes/n/bindings/fill']);
  });
});

describe('V138-A05 the format revision', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-138 variable modes on frames')!;
  const held = valid(raw([frame('f', 'p1', box(0, 0, 100, 100), [], dark)]));
  const plain = valid(raw([frame('f', 'p1', box(0, 0, 100, 100), ['n']), inked('n', 'f')]));
  const newer = { ok: false, code: 'document.newer-version', path: '/formatRevision' };

  it('is 12 with the key, and a document without it keeps its bytes', () => {
    expect(rule.revision).toBe(12);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(12);
    expect(requiredRevision(held)).toBe(12);
    expect(serializeDocument(held)).toMatch(
      /^\{\n {2}"schemaVersion": 8,\n {2}"formatRevision": 12,/u,
    );
    expect(requiredRevision(plain)).toBe(1);
    const written = serializeDocument(plain);
    expect(written).not.toMatch(/formatRevision|variableMode/u);
    // As the build before wrote the end of a frame.
    expect(JSON.stringify((JSON.parse(written) as DocumentV8).nodes.f)).toMatch(
      /"blendMode":"passThrough","effects":\[\]\}$/u,
    );
  });

  it('is newer to a build of the revision before, and the next one is newer to this build', () => {
    expect(parseDocumentAt(serializeDocument(held), 11)).toMatchObject(newer);
    const next = { ...held, formatRevision: FORMAT_REVISION + 1 };
    expect(parseDocument(JSON.stringify(next))).toMatchObject(newer);
  });

  it('gives no document committed before this revision the new one', () => {
    const root = path.resolve(import.meta.dirname, '../fixtures');
    const earlier = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.json') && !/^v1(?:38|69|75)/u.test(file))
      .flatMap((file) => {
        const result = parseDocument(readFileSync(path.join(root, file), 'utf8'));
        return result.ok ? [result.document] : [];
      });
    expect(earlier.length).toBeGreaterThan(10);
    for (const document of earlier) expect(requiredRevision(document)).toBeLessThan(12);
  });
});

const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;

function check(target: Editor, what: string): void {
  const result = validateDocument(JSON.parse(JSON.stringify(doc(target))));
  expect(result.ok ? null : result, what).toBeNull();
}

function run(target: Editor, command: unknown): CommandResult {
  const result = target.execute(command as Command);
  check(target, (command as Command).type);
  return result;
}

function ok(target: Editor, command: unknown): readonly string[] {
  const result = run(target, command);
  if (!result.ok) throw new Error(`${result.code} ${result.path ?? ''}`);
  return result.ids;
}

/** Runs an edit that makes one undo step; undo gives the document before it back, redo repeats it. */
function once<T>(target: Editor, edit: () => T): T {
  const before = doc(target);
  const steps = depth(target);
  const result = edit();
  check(target, 'edit');
  const after = doc(target);
  expect(depth(target)).toBe(steps + 1);
  ok(target, { type: 'undo' });
  expect(doc(target)).toEqual(before);
  ok(target, { type: 'redo' });
  expect(doc(target)).toEqual(after);
  return result;
}
const step = (target: Editor, command: unknown) => once(target, () => ok(target, command));

function editorOf(nodes: readonly Loose[], tables?: object, options: EditorOptions = {}): Editor {
  return createEditor({
    document: JSON.parse(JSON.stringify(valid(raw(nodes, tables)))) as unknown,
    ids: createCounterIdSource('n'),
    ...options,
  });
}

const nodeOf = (target: Editor, id: string) => doc(target).nodes[id]!;
const fillOf = (target: Editor, id: string) =>
  (nodeOf(target, id) as unknown as { fills: { paint: unknown }[] }).fills.at(-1)!.paint;
const setMode = (ids: readonly string[], mode: string | null) => ({
  type: 'setNodeVariableMode',
  ids,
  mode,
});

/** Frames `l` (Light by the document) and `d` (Dark), each with a bound rectangle, and `out`. */
const pair = (): Loose[] => [
  frame('l', 'p1', box(0, 0, 200, 200), ['ln'], { fill: grey }),
  inked('ln', 'l'),
  frame('d', 'p1', box(300, 0, 200, 200), ['dn'], { fill: grey, ...dark }),
  inked('dn', 'd', blue),
  inked('out', 'p1', red, { frame: box(600, 0, 50, 50) }),
];

describe('V138-A06 setNodeVariableMode (B-E1)', () => {
  const scene = (): Loose[] => [
    frame('f', 'p1', box(0, 0, 200, 200), ['a', 'g'], { fill: red, bindings: ink }),
    inked('a', 'f'),
    { ...groupOf('g', ['b', 't']), parent: 'f' },
    rect('b', 'g', box(0, 0, 40, 40), {
      stroke: { color: green, width: 2, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
      bindings: { stroke: { variable: 'other' }, opacity: { variable: 'see' } },
    }),
    text('t', 'g', box(0, 50, 100, 20), 'Buy', {
      sizing: 'fixed',
      runs: [{ text: 'Buy', family: 'Inter', size: 20, color: red }],
      bindings: { text: { variable: 'ink' } },
    }),
    { ...frame('s', 'p1', box(300, 0, 100, 100), ['c']), type: 'symbol' },
    inked('c', 's'),
    instance('i', 'p1', 's', { bindings: { opacity: { variable: 'see' } } }),
    inked('out', 'p1'),
  ];
  const values = (target: Editor) => {
    const [b, t] = [nodeOf(target, 'b'), nodeOf(target, 't')];
    return [
      fillOf(target, 'f'),
      fillOf(target, 'a'),
      (b as unknown as { stroke: { color: unknown } }).stroke.color,
      b.opacity,
      t.type === 'text' ? t.runs[0]!.color : null,
    ];
  };
  const light = [red, red, green, 1, red];
  const night = [blue, blue, grey, 0.5, blue];

  it('sets, changes and removes the key of a frame; its fill and content follow', () => {
    const target = editorOf(scene());
    expect(step(target, setMode(['f'], 'dark'))).toEqual(['f']);
    expect(nodeOf(target, 'f')).toMatchObject(dark);
    expect(values(target)).toEqual(night);
    expect(fillOf(target, 'out')).toEqual(red);
    step(target, setMode(['f'], 'light'));
    expect(values(target)).toEqual(light);
    step(target, setMode(['f'], 'dark'));
    step(target, setMode(['f'], null));
    expect('variableMode' in nodeOf(target, 'f')).toBe(false);
    expect(values(target)).toEqual(light);
    // Every binding is still there.
    const bound = Object.values(doc(target).nodes).filter((node) => node.bindings !== undefined);
    expect(bound.map(({ id }) => id).sort()).toEqual(['a', 'b', 'c', 'f', 'i', 'out', 't']);
    // A document of the start again, byte for byte.
    expect(serializeDocument(doc(target))).toBe(serializeDocument(valid(raw(scene()))));
  });

  it('sets a frame, a component and an instance in one step and returns what it changed', () => {
    const target = editorOf(scene());
    ok(target, setMode(['s'], 'dark'));
    expect(step(target, setMode(['i', 's', 'f'], 'dark'))).toEqual(['i', 'f']);
    expect(values(target)).toEqual(night);
    expect(fillOf(target, 'c')).toEqual(blue);
    expect(nodeOf(target, 'i').opacity).toBe(0.5);
    const steps = depth(target);
    expect(ok(target, setMode(['i', 's', 'f'], 'dark'))).toEqual([]);
    expect(depth(target)).toBe(steps);
  });

  it('leaves an inner frame with a key of its own as it is', () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 200, 200), ['h', 'n']),
      frame('h', 'f', box(0, 0, 100, 100), ['m'], { variableMode: 'light' }),
      inked('m', 'h'),
      inked('n', 'f'),
    ]);
    step(target, setMode(['f'], 'dark'));
    expect([fillOf(target, 'm'), fillOf(target, 'n')]).toEqual([red, blue]);
    // Without its key the inner frame joins the outer one.
    step(target, setMode(['h'], null));
    expect(fillOf(target, 'm')).toEqual(blue);
    // Both at once: the outer one leaves its mode, the inner one takes it.
    ok(target, setMode(['h'], 'light'));
    expect(step(target, setMode(['f', 'h'], null))).toEqual(['f', 'h']);
    expect([fillOf(target, 'm'), fillOf(target, 'n')]).toEqual([red, red]);
  });

  it('answers each failure in order and changes nothing', () => {
    const target = editorOf(scene());
    ok(target, { type: 'addPage', name: 'Two' });
    const refused = (ids: unknown, mode: unknown) => {
      const before = doc(target);
      const result = run(target, { type: 'setNodeVariableMode', ids, mode });
      expect(doc(target)).toBe(before);
      return result.ok ? null : [result.code, result.path];
    };
    const invalid = (at: string) => ['editor.invalid-command', at];
    for (const ids of [undefined, [], 'f', ['f', 'f'], [3]]) {
      expect(refused(ids, 3)).toEqual(invalid('/ids'));
    }
    for (const mode of [undefined, 3, {}]) expect(refused(['zz'], mode)).toEqual(invalid('/mode'));
    expect(refused(['a', 'zz'], 'zz')).toEqual(['editor.unknown-node', undefined]);
    expect(refused(['f', 'a'], 'zz')).toEqual(invalid('/ids/1'));
    expect(refused(['g'], null)).toEqual(invalid('/ids/0'));
    expect(refused(['f'], 'zz')).toEqual(['editor.unknown-mode', undefined]);
    expect(refused(['f'], '')).toEqual(['editor.unknown-mode', undefined]);
    ok(target, { type: 'setActivePage', id: doc(target).pages[1]!.id });
    expect(refused(['f'], 'dark')).toEqual(['editor.unknown-node', undefined]);
    const bare = editorOf([frame('f', 'p1', box(0, 0, 9, 9), [])], null as never);
    expect(run(bare, setMode(['f'], 'dark'))).toMatchObject({ code: 'editor.unknown-mode' });
    expect(ok(bare, setMode(['f'], null))).toEqual([]);
  });

  it('refuses a mode whose opacity passes the nesting limit', () => {
    // 33 see-through levels, the innermost only in Dark: a frame around 32 groups.
    const chain = Array.from({ length: 32 }, (_, i) => ({
      ...groupOf(`c${i + 1}`, [`c${i + 2}`]),
      parent: `c${i}`,
      opacity: i === 31 ? 1 : 0.5,
      ...(i === 31 ? { bindings: { opacity: { variable: 'see' } } } : {}),
    }));
    const outer = frame('c0', 'p1', box(0, 0, 100, 100), ['c1'], { opacity: 0.5 });
    const target = editorOf([outer, ...chain, rect('c33', 'c32', box(0, 0, 10, 10))]);
    const before = doc(target);
    expect(run(target, setMode(['c0'], 'dark'))).toMatchObject({
      ok: false,
      code: 'editor.isolation-depth',
    });
    expect(doc(target)).toBe(before);
    ok(target, { type: 'setStyle', ids: ['c5'], style: { opacity: 1 } });
    ok(target, setMode(['c0'], 'dark'));
    expect(nodeOf(target, 'c32').opacity).toBe(0.5);
  });
});

describe('V138-A06 the other table commands', () => {
  it('bindProperty takes the value of each layer´s mode', () => {
    const target = editorOf([
      ...pair(),
      rect('x', 'p1', box(700, 0, 10, 10)),
      { ...frame('e', 'p1', box(800, 0, 50, 50), ['y'], dark) },
      rect('y', 'e', box(0, 0, 10, 10)),
    ]);
    const bind = { type: 'bindProperty', ids: ['x', 'y'], key: 'fill', ref: { variable: 'ink' } };
    expect(step(target, bind)).toEqual(['x', 'y']);
    expect([fillOf(target, 'x'), fillOf(target, 'y')]).toEqual([red, blue]);
  });

  it('setVariableMode and updateVariable reach only the layers that show the mode', () => {
    const target = editorOf(pair());
    const fills = () => ['ln', 'dn', 'out'].map((id) => fillOf(target, id));
    step(target, { type: 'updateVariable', id: 'ink', values: { dark: grey } });
    expect(fills()).toEqual([red, grey, red]);
    step(target, { type: 'updateVariable', id: 'ink', values: { light: green } });
    expect(fills()).toEqual([green, grey, green]);
    const before = nodeOf(target, 'dn');
    step(target, { type: 'setVariableMode', id: 'dark' });
    expect(fills()).toEqual([grey, grey, grey]);
    ok(target, { type: 'undo' });
    expect(nodeOf(target, 'dn')).toEqual(before);
  });

  it('removeVariableMode takes the key along, and its users follow', () => {
    const target = editorOf(pair());
    step(target, { type: 'removeVariableMode', id: 'dark' });
    expect('variableMode' in nodeOf(target, 'd')).toBe(false);
    expect(fillOf(target, 'dn')).toEqual(red);
    expect(nodeOf(target, 'dn').bindings).toEqual(ink);
    // The active mode: the frame that names the other one keeps its key.
    const other = editorOf(pair());
    step(other, { type: 'removeVariableMode', id: 'light' });
    expect(nodeOf(other, 'd')).toMatchObject(dark);
    expect(['ln', 'dn', 'out'].map((id) => fillOf(other, id))).toEqual([blue, blue, blue]);
  });

  it('removing the last variable removes every key, on every page', () => {
    const target = editorOf([
      ...pair(),
      { ...frame('s', 'p1', box(0, 300, 9, 9), []), type: 'symbol', ...dark },
      instance('i', 'p1', 's', dark),
    ]);
    for (const id of ['other', 'see']) ok(target, { type: 'removeVariable', id });
    expect(nodeOf(target, 'd')).toMatchObject(dark);
    ok(target, { type: 'addPage', name: 'Two' });
    ok(target, { type: 'setActivePage', id: doc(target).pages[1]!.id });
    step(target, { type: 'removeVariable', id: 'ink' });
    expect(serializeDocument(doc(target))).not.toMatch(/variable|bindings/u);
    expect([fillOf(target, 'ln'), fillOf(target, 'dn')]).toEqual([red, blue]);
  });
});

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
function drag(target: Editor, points: readonly PagePoint[], modifiers = none): void {
  const send = (kind: 'pointerdown' | 'pointermove' | 'pointerup', point: PagePoint) => {
    ok(target, { type: 'input', event: { kind, point, modifiers } });
  };
  send('pointerdown', points[0]!);
  points.slice(1).forEach((point) => send('pointermove', point));
  send('pointerup', points.at(-1)!);
}

const adopting = (nodes: readonly Loose[] = pair()) => {
  const target = editorOf(nodes, variables(), { adoptIntoFrames: true });
  ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  ok(target, { type: 'setSnapping', enabled: false });
  return target;
};

const gestureOf = (target: Editor) => internalsOf(target).gesture;

describe('V138-A06 a layer that moves to another mode follows it (B-E2)', () => {
  it('a drag from the page into a Dark frame, and back out', () => {
    const target = adopting();
    ok(target, { type: 'setSelection', ids: ['out'] });
    once(target, () =>
      drag(target, [
        { x: 620, y: 20 },
        { x: 500, y: 60 },
        { x: 420, y: 100 },
      ]),
    );
    expect(nodeOf(target, 'out')).toMatchObject({ parent: 'd', bindings: ink });
    expect(fillOf(target, 'out')).toEqual(blue);
    ok(target, { type: 'setSelection', ids: ['out'] });
    drag(target, [
      { x: 420, y: 100 },
      { x: 620, y: 300 },
    ]);
    expect(nodeOf(target, 'out')).toMatchObject({ parent: 'p1', bindings: ink });
    expect(fillOf(target, 'out')).toEqual(red);
  });

  it('an Alt-drag copies into the other mode; the original stays', () => {
    const target = adopting();
    ok(target, { type: 'setSelection', ids: ['out'] });
    once(target, () =>
      drag(
        target,
        [
          { x: 620, y: 20 },
          { x: 500, y: 60 },
          { x: 420, y: 100 },
        ],
        { ...none, alt: true },
      ),
    );
    const frameNode = nodeOf(target, 'd') as NodeV8 & { children: readonly string[] };
    const copy = frameNode.children.at(-1)!;
    expect(copy).not.toBe('dn');
    expect(nodeOf(target, copy).bindings).toEqual(ink);
    expect([fillOf(target, copy), fillOf(target, 'out')]).toEqual([blue, red]);
  });

  it('a move in the layer list, with its whole subtree; an inner key stops it', () => {
    const target = editorOf([
      ...pair(),
      { ...groupOf('g', ['q', 'k']) },
      inked('q', 'g'),
      frame('k', 'g', box(0, 0, 50, 50), ['kn'], { variableMode: 'light' }),
      inked('kn', 'k'),
    ]);
    const move = (parent: string) => ({ type: 'moveNodes', ids: ['g'], parent, index: 0 });
    step(target, move('d'));
    expect([fillOf(target, 'q'), fillOf(target, 'kn')]).toEqual([blue, red]);
    step(target, move('l'));
    expect([fillOf(target, 'q'), fillOf(target, 'kn')]).toEqual([red, red]);
    // Grouping inside the Dark frame changes no mode.
    step(target, { type: 'groupNodes', ids: ['dn'], kind: 'frame' });
    expect(fillOf(target, 'dn')).toEqual(blue);
  });

  it('a gesture that puts moved content back to its start still follows', () => {
    const nodes = [...pair(), frame('w', 'p1', box(0, 300, 100, 100), ['wn']), inked('wn', 'w')];
    const move = { type: 'moveNodes', ids: ['w'], parent: 'd', index: 0 } as const;
    const size = (width: number) =>
      ({ type: 'setFrames', frames: [{ id: 'w', frame: box(0, 0, width, 50) }] }) as const;
    const target = editorOf(nodes);
    const gesture = gestureOf(target);
    const updates = () => {
      gesture.begin();
      for (const command of [move, size(60), size(70)]) {
        expect(gesture.update(command).ok).toBe(true);
        check(target, command.type);
        expect(fillOf(target, 'wn')).toEqual(blue);
        expect(nodeOf(target, 'wn').bindings).toEqual(ink);
      }
      expect(gesture.replace([move, size(80)]).ok).toBe(true);
      expect(fillOf(target, 'wn')).toEqual(blue);
    };
    const before = doc(target);
    updates();
    gesture.cancel();
    expect(doc(target)).toBe(before);
    once(target, () => {
      updates();
      gesture.commit();
    });
    expect(nodeOf(target, 'wn').bindings).toEqual(ink);
  });

  it('a gesture leaves a direct edit back to the first value alone', () => {
    const target = editorOf(pair());
    const gesture = gestureOf(target);
    gesture.begin();
    gesture.update({ type: 'moveNodes', ids: ['ln'], parent: 'd', index: 0 });
    expect(fillOf(target, 'ln')).toEqual(blue);
    gesture.update({ type: 'setStyle', ids: ['ln'], style: { fill: red } });
    gesture.commit();
    check(target, 'setStyle');
    expect(fillOf(target, 'ln')).toEqual(red);
    expect(nodeOf(target, 'ln').bindings).toBeUndefined();
  });

  it('an absolute child put back to an update in between, in a third mode, still follows', () => {
    const tables = variables();
    const three = {
      ...tables,
      modes: [...tables.modes, { id: 'third', name: 'Third' }],
      items: [{ ...tables.items[0]!, values: { light: red, dark: blue, third: green } }],
    };
    const layout = (extra: object) => ({
      autoLayout: autoLayout({ direction: 'vertical' }),
      ...extra,
    });
    const fills = { layoutSizing: { horizontal: 'fill', vertical: 'fixed' } };
    const target = editorOf(
      [
        frame('plain', 'p1', box(0, 0, 300, 100), [], dark),
        frame('t', 'p1', box(0, 200, 200, 100), [], layout({ variableMode: 'third' })),
        frame('l', 'p1', box(0, 400, 300, 100), [], layout({ variableMode: 'light' })),
        frame('a', 'p1', box(0, 600, 100, 50), ['x'], layout(fills)),
        inked('x', 'a', red, {
          layoutPosition: 'absolute',
          constraints: { horizontal: 'end', vertical: 'start' },
        }),
      ],
      three,
    );
    const gesture = gestureOf(target);
    gesture.begin();
    for (const [parent, colour, width] of [
      ['plain', blue, 100],
      ['t', green, 200],
      ['l', red, 300],
      ['t', green, 200],
    ] as const) {
      expect(gesture.update({ type: 'moveNodes', ids: ['a'], parent, index: 0 }).ok).toBe(true);
      check(target, parent);
      expect(nodeOf(target, 'a').frame.width).toBe(width);
      expect(fillOf(target, 'x'), parent).toEqual(colour);
      expect(nodeOf(target, 'x').bindings, parent).toEqual(ink);
    }
    gesture.commit();
  });

  it('a layer detached inside an absolute child stays detached when a later update maps it', () => {
    const layout = { autoLayout: autoLayout({ direction: 'vertical' }) };
    const target = editorOf([
      frame('t', 'p1', box(0, 200, 200, 100), [], layout),
      frame('p', 'p1', box(0, 400, 300, 100), [], layout),
      frame('a', 'p1', box(0, 600, 100, 50), ['w'], {
        ...layout,
        layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
      }),
      frame('w', 'a', box(10, 0, 50, 50), ['x'], {
        layoutPosition: 'absolute',
        constraints: { horizontal: 'end', vertical: 'start' },
      }),
      inked('x', 'w'),
    ]);
    const gesture = gestureOf(target);
    gesture.begin();
    for (const command of [
      { type: 'moveNodes', ids: ['a'], parent: 't', index: 0 },
      { type: 'setStyle', ids: ['x', 'a'], style: { fill: blue } },
      { type: 'moveNodes', ids: ['a'], parent: 'p', index: 0 },
    ] as const) {
      expect(gesture.update(command).ok).toBe(true);
      check(target, command.type);
    }
    gesture.commit();
    expect(fillOf(target, 'x')).toEqual(blue);
    expect(nodeOf(target, 'x').bindings).toBeUndefined();
  });

  it('a removed frame leaves its children to the mode outside, and a detach its colours', () => {
    const target = editorOf([
      ...pair(),
      { ...groupOf('g', ['h']), parent: 'p1' },
      frame('h', 'g', box(0, 0, 50, 50), ['hn'], dark),
      inked('hn', 'h', blue),
      { ...frame('s', 'p1', box(300, 300, 100, 100), ['c']), type: 'symbol', ...dark },
      inked('c', 's', blue),
      instance('i', 'p1', 's'),
    ]);
    step(target, { type: 'ungroupNodes', id: 'g' });
    expect(fillOf(target, 'hn')).toEqual(blue);
    step(target, { type: 'moveNodes', ids: ['hn'], parent: 'p1', index: 0 });
    expect(fillOf(target, 'hn')).toEqual(red);
    // The frame takes the component's mode (B-X5), so a detached copy keeps colour and binding.
    step(target, { type: 'detachInstances', ids: ['i'] });
    const copy = (nodeOf(target, 'i') as NodeV8 & { children: readonly string[] }).children[0]!;
    expect(nodeOf(target, 'i')).toMatchObject(dark);
    expect(fillOf(target, copy)).toEqual(blue);
    expect(nodeOf(target, copy).bindings).toEqual(ink);
  });

  it('a detached instance keeps the opacity it showed, also when it had a mode of its own', () => {
    const target = editorOf([
      { ...frame('s', 'p1', box(0, 0, 100, 100), []), type: 'symbol' },
      instance('i', 'p1', 's', {
        ...dark,
        opacity: 0.5,
        bindings: { opacity: { variable: 'see' } },
      }),
    ]);
    step(target, { type: 'detachInstances', ids: ['i'] });
    expect(nodeOf(target, 'i')).toMatchObject({
      type: 'frame',
      opacity: 0.5,
      ...dark,
      bindings: { opacity: { variable: 'see' } },
    });
  });

  describe('in one draft', () => {
    const moved = (change: (node: NodeV8) => NodeV8) => {
      const document = valid(raw(pair()));
      const draft = new Draft(document);
      draft.setChildren(
        'p1',
        document.pages[0]!.children.filter((id) => id !== 'out'),
      );
      draft.set(change({ ...document.nodes.out!, parent: 'd' }));
      draft.setChildren('d', ['dn', 'out']);
      const result = draft.finish(() => null);
      if ('ok' in result) throw new Error(result.code);
      expect(refusal(JSON.parse(JSON.stringify(result)))).toBeNull();
      const node = result.nodes.out as unknown as {
        fills: { paint: unknown }[];
        bindings?: unknown;
      };
      return [node.fills[0]!.paint, node.bindings];
    };
    const painted = (paint: unknown, bindings: object) => (node: NodeV8) =>
      ({
        ...node,
        fills: [{ ...(node as unknown as { fills: object[] }).fills[0], paint }],
        bindings,
      }) as unknown as NodeV8;

    it('a move alone follows, a move with a direct edit detaches', () => {
      expect(moved((node) => node)).toEqual([blue, ink]);
      expect(moved(painted(green, ink))).toEqual([green, undefined]);
    });

    it('a key bound to another variable keeps the value of that one', () => {
      const other = { fill: { variable: 'other' } };
      expect(moved(painted(grey, other))).toEqual([grey, other]);
      expect(moved(painted(green, other))).toEqual([green, undefined]);
    });
  });
});

describe('V138-A06 pasted and duplicated layers (B-E3)', () => {
  const pasted = (target: Editor, command: object = {}) =>
    ok(target, { type: 'paste', ...command })[0]!;

  it('a copy pasted into a Dark frame takes its mode, and one from it leaves it', () => {
    const target = editorOf(pair());
    ok(target, { type: 'copy', ids: ['out'] });
    ok(target, { type: 'setSelection', ids: ['d'] });
    const inside = once(target, () => pasted(target));
    expect(nodeOf(target, inside)).toMatchObject({ parent: 'd', bindings: ink });
    expect(fillOf(target, inside)).toEqual(blue);
    ok(target, { type: 'copy', ids: ['dn'] });
    ok(target, { type: 'setSelection', ids: [] });
    const outside = pasted(target);
    expect(nodeOf(target, outside)).toMatchObject({ parent: 'p1', bindings: ink });
    expect(fillOf(target, outside)).toEqual(red);
  });

  it('a frame with a key keeps it and its look', () => {
    const target = editorOf(pair());
    for (const copy of [
      () => ok(target, { type: 'duplicateNodes', ids: ['d'] })[0]!,
      () => {
        ok(target, { type: 'copy', ids: ['d'] });
        ok(target, { type: 'setSelection', ids: [] });
        return pasted(target);
      },
    ]) {
      const id = copy();
      expect(nodeOf(target, id)).toMatchObject(dark);
      const child = (nodeOf(target, id) as NodeV8 & { children: readonly string[] }).children[0]!;
      expect(fillOf(target, child)).toEqual(blue);
      expect(nodeOf(target, child).bindings).toEqual(ink);
    }
  });

  it('copy, a switch of the active mode, paste: it follows', () => {
    const target = editorOf(pair());
    ok(target, { type: 'copy', ids: ['out'] });
    ok(target, { type: 'setVariableMode', id: 'dark' });
    const id = pasted(target);
    expect(fillOf(target, id)).toEqual(blue);
    expect(nodeOf(target, id).bindings).toEqual(ink);
  });

  it('a value of no mode detaches', () => {
    const target = editorOf(pair());
    ok(target, { type: 'copy', ids: ['out'] });
    ok(target, { type: 'updateVariable', id: 'ink', values: { light: green, dark: grey } });
    const id = pasted(target);
    expect(fillOf(target, id)).toEqual(red);
    expect(nodeOf(target, id).bindings).toBeUndefined();
  });

  it('a key the document does not know is removed before any mode is read', () => {
    const from = editorOf(pair());
    ok(from, { type: 'copy', ids: ['d'] });
    // A fragment from before V-157, whose references nothing covers.
    const [marker, body] = from.query({ type: 'clipboard' })!.split('\n');
    const { tables: _tables, ...older } = JSON.parse(body!) as Record<string, unknown>;
    void _tables;
    const clip = `${marker}\n${JSON.stringify(older)}`;
    const bare = editorOf([], null as never);
    const plain = pasted(bare, { text: clip });
    expect('variableMode' in nodeOf(bare, plain)).toBe(false);
    // The same variable with other modes: the content shows the document's.
    const tables = {
      modes: [
        { id: 'day', name: 'Day' },
        { id: 'night', name: 'Night' },
      ],
      mode: 'day',
      items: [{ id: 'ink', name: 'Ink', type: 'color', values: { day: green, night: blue } }],
    };
    const into = editorOf([], tables);
    const id = pasted(into, { text: clip });
    expect('variableMode' in nodeOf(into, id)).toBe(false);
    const child = (nodeOf(into, id) as NodeV8 & { children: readonly string[] }).children[0]!;
    expect(fillOf(into, child)).toEqual(green);
    expect(nodeOf(into, child).bindings).toEqual(ink);
  });

  it('a component missing in the target comes detached, with its variables and modes (V-157)', () => {
    const from = editorOf([
      { ...frame('s', 'p1', box(0, 0, 100, 100), ['h']), type: 'symbol' },
      frame('h', 's', box(0, 0, 50, 50), ['hn'], dark),
      inked('hn', 'h', blue),
      instance('i', 'p1', 's', dark),
    ]);
    ok(from, { type: 'copy', ids: ['i'] });
    const into = editorOf([], null as never);
    pasted(into, { text: from.query({ type: 'clipboard' })! });
    const { nodes, variables } = doc(into);
    const night = variables!.modes[1]!;
    expect(night.name).toBe('Dark');
    // No ID of the source document is left.
    expect(serializeDocument(doc(into))).not.toMatch(/"(?:ink|light|dark)"/u);
    const inner = Object.values(nodes).find(({ name }) => name === 'hn')!;
    expect(inner.bindings).toEqual({ fill: { variable: variables!.items[0]!.id } });
    expect(fillOf(into, inner.id)).toEqual(blue);
    const holders = Object.values(nodes).filter(({ type }) => type === 'frame');
    expect(holders).toHaveLength(2);
    for (const holder of holders) expect(holder).toMatchObject({ variableMode: night.id });
  });

  it('below schema v8 the key is unknown', () => {
    const { effects: _effects, ...bare } = frame('f', '', box(0, 0, 9, 9), []);
    void _effects;
    const old = {
      fragmentVersion: 2,
      schemaVersion: 6,
      roots: ['f'],
      nodes: { f: { ...bare, ...dark } },
      sources: [],
      sourceNodes: {},
    } as Record<string, unknown>;
    const marker = editorOf(pair());
    ok(marker, { type: 'copy', ids: ['out'] });
    const head = marker.query({ type: 'clipboard' })!.split('\n')[0]!;
    const send = () => run(marker, { type: 'paste', text: `${head}\n${JSON.stringify(old)}` });
    expect(send()).toMatchObject({ ok: false, path: '/nodes/f/variableMode' });
  });
});

describe('V138-A06 Paste style (B-E4)', () => {
  const setup = () =>
    editorOf([
      ...pair(),
      frame('e', 'p1', box(0, 300, 200, 200), ['bare', 'bound'], dark),
      rect('bare', 'e', box(0, 0, 10, 10)),
      inked('bound', 'e', blue),
      rect('plain', 'p1', box(500, 500, 10, 10)),
    ]);

  it('gives each target the value of its own mode and keeps the binding', () => {
    const target = setup();
    ok(target, { type: 'copyStyle', id: 'out' });
    step(target, { type: 'pasteStyle', ids: ['bare', 'plain'] });
    expect([fillOf(target, 'bare'), fillOf(target, 'plain')]).toEqual([blue, red]);
    for (const id of ['bare', 'plain']) expect(nodeOf(target, id).bindings).toEqual(ink);
    // Onto a layer bound to the same variable already: nothing changes.
    const steps = depth(target);
    ok(target, { type: 'pasteStyle', ids: ['bound'] });
    expect(nodeOf(target, 'bound')).toMatchObject({ bindings: ink });
    expect(fillOf(target, 'bound')).toEqual(blue);
    expect(depth(target)).toBe(steps);
    // From Dark onto Light.
    ok(target, { type: 'copyStyle', id: 'bound' });
    ok(target, { type: 'pasteStyle', ids: ['ln'] });
    expect(fillOf(target, 'ln')).toEqual(red);
    expect(nodeOf(target, 'ln').bindings).toEqual(ink);
  });
});

describe('V138-A06 random sequences', () => {
  it.each([1, 2, 3, 4])('keep every bound layer at the value of its mode, part %i', (part) => {
    const next = mulberry32(1380 + part);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    for (let sequence = 0; sequence < 15; sequence += 1) {
      const target = editorOf(pair());
      const gesture = gestureOf(target);
      for (let at = 0; at < 30; at += 1) {
        const document = doc(target);
        const ids = Object.keys(document.nodes);
        const containers = ids.filter((id) => 'children' in document.nodes[id]!);
        const holders = ids.filter((id) =>
          ['frame', 'symbol', 'instance'].includes(document.nodes[id]!.type),
        );
        const modes = document.variables?.modes.map(({ id }) => id) ?? [];
        const symbols = ids.filter((id) => document.nodes[id]!.type === 'symbol');
        const items = document.variables?.items.map(({ id }) => id) ?? [];
        const parent = () => pick([...containers, 'p1']);
        const commands: (() => unknown)[] = [
          () => setMode([pick(holders)], pick([...modes, null])),
          () => setMode([pick(holders)], pick([...modes, null])),
          () => ({ type: 'moveNodes', ids: [pick(ids)], parent: parent(), index: 0 }),
          () => ({ type: 'moveNodes', ids: [pick(ids)], parent: parent(), index: 0 }),
          () => ({ type: 'setVariableMode', id: pick(modes) }),
          () => ({ type: 'addVariableMode', name: 'More' }),
          () => ({ type: 'removeVariableMode', id: pick(modes) }),
          () => ({
            type: 'updateVariable',
            id: 'ink',
            values: { [pick(modes)]: { r: next(), g: 0, b: 0, a: 1 } },
          }),
          () => ({ type: 'duplicateNodes', ids: [pick(ids)] }),
          () => ({ type: 'copy', ids: [pick(ids)] }),
          () => ({ type: 'setSelection', ids: [pick(ids)] }),
          () => ({ type: 'paste' }),
          () => ({ type: 'cut', ids: [pick(ids)] }),
          () => ({ type: 'groupNodes', ids: [pick(ids)], kind: pick(['group', 'frame']) }),
          () => ({ type: 'ungroupNodes', id: pick(ids) }),
          () => ({ type: 'createSymbol', ids: [pick(ids)] }),
          () => ({ type: 'createInstance', symbol: pick([...symbols, 'zz']) }),
          () => ({ type: 'detachInstances', ids: [pick(ids)] }),
          () => ({ type: 'bindProperty', ids: [pick(ids)], key: 'fill', ref: ink.fill }),
          () => ({
            type: 'bindProperty',
            ids: [pick(ids)],
            key: 'opacity',
            ref: { variable: 'see' },
          }),
          () => ({ type: 'copyStyle', id: pick(ids) }),
          () => ({ type: 'pasteStyle', ids: [pick(ids)] }),
          () => ({ type: 'undo' }),
          () => ({ type: 'redo' }),
          ...(at > 25 ? [() => ({ type: 'removeVariable', id: pick([...items, 'zz']) })] : []),
        ];
        const command = pick(commands)() as Command;
        const type = command.type as string;
        // A layer that only moves, or whose mode changes, loses no variable binding.
        const keeps = ['moveNodes', 'setNodeVariableMode', 'setVariableMode'].includes(type);
        if (type === 'moveNodes' && next() < 0.5) {
          gesture.begin();
          gesture.update(command as DocumentCommand);
          const moved = doc(target).nodes[(command as unknown as { ids: string[] }).ids[0]!];
          if (moved !== undefined) {
            const { width, height, ...rest } = moved.frame;
            gesture.update({
              type: 'setFrames',
              frames: [{ id: moved.id, frame: { ...rest, width: width + 1, height } }],
            });
          }
          // One in four gestures is cancelled, which puts back the document as it was.
          if (next() < 0.25) {
            gesture.cancel();
            expect(doc(target)).toBe(document);
          } else gesture.commit();
          check(target, type);
        } else run(target, command);
        if (!keeps) continue;
        for (const id of ids) {
          const now = doc(target).nodes[id];
          // An emptied group goes with its last child.
          if (now !== undefined) expect(now.bindings, id).toEqual(document.nodes[id]!.bindings);
        }
      }
    }
  });
});
