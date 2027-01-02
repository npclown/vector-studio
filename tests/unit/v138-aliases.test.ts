import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  parseDocument,
  resolvedVariableValue,
  serializeDocument,
  validateAnyDocument,
  validateDocument,
  type DocumentV8,
  type VariableSet,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  resolvedVariableValue as exportedValue,
  type Command,
  type CommandResult,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import {
  FORMAT_REVISION,
  REVISION_RULES,
  requiredRevision,
} from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';

// V-138 contract (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md), unit
// U1: V138-A01 (the alias value, its resolution and its format revision) and V138-A02 (the
// commands). After every command the document passes `validateDocument`.

const red = { r: 1, g: 0, b: 0, a: 1 };
const green = { r: 0, g: 1, b: 0, a: 1 };
const blue = { r: 0, g: 0, b: 1, a: 1 };
const alias = (id: string) => ({ alias: id });

type Values = Record<string, unknown>;
const colour = (id: string, m1: unknown, m2: unknown = m1) => ({
  id,
  name: id,
  type: 'color',
  values: { m1, m2 },
});
const number = (id: string, m1: unknown, m2: unknown = m1) => ({
  ...colour(id, m1, m2),
  type: 'number',
});

/** A document with rectangle `n`, bound as given, and the variables `items` in two modes. */
function documentOf(items: readonly unknown[], node: Values = {}, mode = 'm1'): unknown {
  const editor = createEditor({ ids: createCounterIdSource('x') });
  const created = editor.execute({
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 10, height: 10 },
    fill: red,
  });
  const id = created.ok ? created.ids[0]! : '';
  const { pages, nodes, ...rest } = editor.query({ type: 'document' });
  return {
    ...rest,
    variables: {
      modes: [
        { id: 'm1', name: 'Light' },
        { id: 'm2', name: 'Dark' },
      ],
      mode,
      items,
    },
    pages: [{ ...pages[0]!, children: ['n'] }],
    nodes: { n: { ...nodes[id]!, id: 'n', ...node } },
  };
}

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

const at = (index: number, mode: string) => `/variables/items/${index}/values/${mode}`;

describe('V138-A01 the alias value (A-S1)', () => {
  it('parses, validates and serializes an alias', () => {
    const document = valid(documentOf([colour('a', alias('b'), green), colour('b', red, blue)]));
    expect(document.variables!.items[0]!.values).toEqual({ m1: { alias: 'b' }, m2: green });
    const text = serializeDocument(document);
    expect((JSON.parse(text) as DocumentV8).variables).toEqual(document.variables);
    const again = parseDocument(text);
    expect(again.ok && serializeDocument(again.document)).toBe(text);
  });

  it.each([
    ['another key', { alias: 'b', r: 1 }],
    ['a colour with an alias', { ...red, alias: 'b' }],
    ['an empty ID', { alias: '' }],
    ['an ID that is no string', { alias: 3 }],
    ['an ID with U+0000', { alias: 'b\u0000' }],
  ])('refuses %s at the value', (_name, value) => {
    const answer = ['document.invalid-field', at(0, 'm2')];
    expect(refusal(documentOf([colour('a', red, value), colour('b', red)]))).toEqual(answer);
    expect(refusal(documentOf([number('a', 1, value), number('b', 1)]))).toEqual(answer);
  });

  it('refuses an unknown target and one of the other type', () => {
    expect(refusal(documentOf([colour('a', red, alias('zz'))]))).toEqual([
      'document.dangling-reference',
      at(0, 'm2'),
    ]);
    expect(refusal(documentOf([number('a', 1), colour('b', red, alias('a'))]))).toEqual([
      'document.invalid-field',
      at(1, 'm2'),
    ]);
    expect(refusal(documentOf([number('a', alias('b')), colour('b', red)]))).toEqual([
      'document.invalid-field',
      at(0, 'm1'),
    ]);
  });

  it('refuses loops of one, two and three variables, and a chain that runs into one', () => {
    const loop = (index = 0, mode = 'm1') => ['document.invalid-field', at(index, mode)];
    expect(refusal(documentOf([colour('a', alias('a'))]))).toEqual(loop());
    const two = [colour('a', alias('b')), colour('b', alias('a'))];
    expect(refusal(documentOf(two))).toEqual(loop());
    const three = [
      colour('a', alias('b')),
      colour('b', alias('c')),
      colour('c', red, alias('a')),
      colour('d', red),
    ];
    // The first mode has no loop, the second one has.
    expect(refusal(documentOf(three))).toEqual(loop(0, 'm2'));
    const into = [colour('d', alias('a')), ...two];
    expect(refusal(documentOf(into))).toEqual(loop());
  });

  it('checks variables in table order, then modes in mode order', () => {
    const items = [
      colour('a', red, alias('b')),
      colour('b', alias('zz'), alias('a')),
      colour('c', alias('yy')),
    ];
    expect(refusal(documentOf(items))).toEqual(['document.invalid-field', at(0, 'm2')]);
    expect(refusal(documentOf(items.slice(1)))).toEqual([
      'document.dangling-reference',
      at(0, 'm1'),
    ]);
    // A chain into a dangling value is reported there, not at the values that lead to it.
    const chain = [colour('a', alias('b')), colour('b', alias('zz'))];
    expect(refusal(documentOf(chain))).toEqual(['document.dangling-reference', at(1, 'm1')]);
  });

  it('judges loops per mode: opposite aliases in two modes are valid', () => {
    const items = [colour('a', alias('b'), blue), colour('b', red, alias('a'))];
    const { variables } = valid(documentOf(items));
    expect(resolvedVariableValue({ variables: variables! }, 'a', 'm1')).toEqual(red);
    expect(resolvedVariableValue({ variables: variables! }, 'b', 'm2')).toEqual(blue);
  });

  it('comes after the active mode and before the bindings of the nodes', () => {
    const items = [colour('a', alias('zz'))];
    const bound = { bindings: { fill: { variable: 'nowhere' } } };
    expect(refusal(documentOf(items, {}, 'm9'))).toEqual([
      'document.dangling-reference',
      '/variables/mode',
    ]);
    expect(refusal(documentOf(items, bound))).toEqual(['document.dangling-reference', at(0, 'm1')]);
  });
});

describe('V138-A01 resolution (A-S2)', () => {
  const set = (items: readonly unknown[]) =>
    ({
      variables: {
        modes: [
          { id: 'm1', name: '1' },
          { id: 'm2', name: '2' },
        ],
        mode: 'm1',
        items,
      } as VariableSet,
    }) as const;

  it('follows aliases in the given mode and answers undefined for what has no value', () => {
    const tables = set([
      colour('a', alias('b'), alias('c')),
      colour('b', alias('c'), red),
      colour('c', green, blue),
      colour('lost', alias('zz')),
      colour('x', alias('y')),
      colour('y', alias('x')),
      colour('into', alias('x')),
    ]);
    expect(resolvedVariableValue(tables, 'a', 'm1')).toEqual(green);
    expect(resolvedVariableValue(tables, 'a', 'm2')).toEqual(blue);
    for (const id of ['lost', 'x', 'y', 'into', 'nowhere']) {
      expect(resolvedVariableValue(tables, id, 'm1'), id).toBeUndefined();
    }
    expect(resolvedVariableValue(tables, 'a', 'm9')).toBeUndefined();
    expect(resolvedVariableValue(tables, 'a', 'toString')).toBeUndefined();
    expect(resolvedVariableValue({}, 'a', 'm1')).toBeUndefined();
    expect(exportedValue).toBe(resolvedVariableValue);
  });

  it('resolves a chain through all 1,000 variables', () => {
    const items = Array.from({ length: 1000 }, (_, i) =>
      number(`v${i}`, i === 999 ? 7 : alias(`v${i + 1}`)),
    );
    expect(resolvedVariableValue(set(items), 'v0', 'm2')).toBe(7);
    expect(refusal(documentOf(items))).toBeNull();
  });

  it('a bound node holds the resolved value of the active mode, in range in every mode', () => {
    const bindings = { fill: { variable: 'a' } };
    const items = [colour('a', alias('b'), green), colour('b', red, blue)];
    expect(refusal(documentOf(items, { bindings }))).toBeNull();
    expect(refusal(documentOf(items, { bindings }, 'm2'))).toEqual([
      'document.invalid-field',
      '/nodes/n/bindings/fill',
    ]);
    const opacity = (dark: number) =>
      refusal(
        documentOf([number('a', 1, alias('b')), number('b', 9, dark)], {
          bindings: { opacity: { variable: 'a' } },
        }),
      );
    // 9 is out of range, but `a` does not refer to it in that mode.
    expect(opacity(0.5)).toBeNull();
    expect(opacity(2)).toEqual(['document.invalid-field', '/nodes/n/bindings/opacity']);
  });
});

describe('V138-A01 the format revision (A-S3)', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-138 variable aliases')!;
  const held = valid(documentOf([colour('a', red, alias('b')), colour('b', blue)]));
  const plain = valid(documentOf([colour('a', red, blue), colour('b', blue)]));
  const newer = { ok: false, code: 'document.newer-version', path: '/formatRevision' };

  it('is 11 with an alias in any mode, and a document without one keeps its bytes', () => {
    expect(rule.revision).toBe(11);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(11);
    expect(requiredRevision(held)).toBe(11);
    expect(serializeDocument(held)).toMatch(
      /^\{\n {2}"schemaVersion": 8,\n {2}"formatRevision": 11,/u,
    );
    expect(requiredRevision(plain)).toBe(1);
    const text = serializeDocument(plain);
    expect(text).not.toContain('formatRevision');
    // As the build before wrote them.
    expect(JSON.stringify((JSON.parse(text) as DocumentV8).variables)).toBe(
      '{"modes":[{"id":"m1","name":"Light"},{"id":"m2","name":"Dark"}],"mode":"m1","items":[' +
        '{"id":"a","name":"a","type":"color","values":{"m1":{"r":1,"g":0,"b":0,"a":1},' +
        '"m2":{"r":0,"g":0,"b":1,"a":1}}},{"id":"b","name":"b","type":"color","values":' +
        '{"m1":{"r":0,"g":0,"b":1,"a":1},"m2":{"r":0,"g":0,"b":1,"a":1}}}]}',
    );
  });

  it('is newer to a build of the revision before, and the next one is newer to this build', () => {
    expect(parseDocumentAt(serializeDocument(held), 10)).toMatchObject(newer);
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
    for (const document of earlier) expect(requiredRevision(document)).toBeLessThan(11);
  });
});

const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;

function run(target: Editor, command: unknown): CommandResult {
  const result = target.execute(command as Command);
  const check = validateDocument(JSON.parse(JSON.stringify(doc(target))));
  expect(check.ok ? null : check, (command as Command).type).toBeNull();
  return result;
}

function ok(target: Editor, command: unknown): readonly string[] {
  const result = run(target, command);
  if (!result.ok) throw new Error(`${result.code} ${result.path ?? ''}`);
  return result.ids;
}

/** Runs a command that makes one undo step; undo gives the document before it back, redo repeats it. */
function step(target: Editor, command: unknown): readonly string[] {
  const before = doc(target);
  const steps = depth(target);
  const ids = ok(target, command);
  const after = doc(target);
  expect(depth(target)).toBe(steps + 1);
  ok(target, { type: 'undo' });
  expect(doc(target)).toEqual(before);
  ok(target, { type: 'redo' });
  expect(doc(target)).toEqual(after);
  return ids;
}

const variable = (target: Editor, name: string, value: unknown): string =>
  ok(target, {
    type: 'createVariable',
    name,
    kind: typeof value === 'number' ? 'number' : 'color',
    value,
  })[0]!;

const rectangle = (target: Editor): string =>
  ok(target, {
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 10, height: 10 },
    fill: { r: 0.5, g: 0.5, b: 0.5, a: 1 },
  })[0]!;

const bind = (target: Editor, id: string, key: string, to: string) =>
  ok(target, { type: 'bindProperty', ids: [id], key, ref: { variable: to } });

const fillOf = (target: Editor, id: string) =>
  (doc(target).nodes[id] as unknown as { fills: { paint: unknown }[] }).fills[0]!.paint;

const stored = (target: Editor, id: string) =>
  doc(target).variables!.items.find((item) => item.id === id)!.values;

/** An editor with the colour variables a (red), b (green), c (blue) and the modes m1 and m2. */
function palette() {
  const target = createEditor({ ids: createCounterIdSource('n') });
  const [a, b, c] = [red, green, blue].map((value, i) => variable(target, 'abc'[i]!, value));
  const [m2] = ok(target, { type: 'addVariableMode', name: 'Dark' });
  const m1 = doc(target).variables!.mode;
  const set = (id: string, values: Values) => ({ type: 'updateVariable', id, values });
  return { target, a: a!, b: b!, c: c!, m1, m2: m2!, set };
}

describe('V138-A02 updateVariable with an alias (A-E1)', () => {
  it('sets, replaces and removes an alias of one mode; the bound layer follows', () => {
    const { target, a, b, c, m1, m2, set } = palette();
    const n = rectangle(target);
    bind(target, n, 'fill', a);
    step(target, set(a, { [m1]: alias(b) }));
    expect(stored(target, a)).toEqual({ [m1]: { alias: b }, [m2]: red });
    expect(fillOf(target, n)).toEqual(green);
    step(target, set(a, { [m1]: alias(c), [m2]: alias(b) }));
    expect(fillOf(target, n)).toEqual(blue);
    step(target, { type: 'setVariableMode', id: m2 });
    expect(fillOf(target, n)).toEqual(green);
    step(target, set(a, { [m2]: red }));
    expect(fillOf(target, n)).toEqual(red);
    expect(stored(target, a)).toEqual({ [m1]: { alias: c }, [m2]: red });
    // The same alias again is no step.
    const steps = depth(target);
    ok(target, set(a, { [m1]: alias(c) }));
    expect(depth(target)).toBe(steps);
  });

  it('users on two pages follow the end of a chain of three, and bindings stay', () => {
    const { target, a, b, c, m1, set } = palette();
    const first = rectangle(target);
    const [page] = ok(target, { type: 'addPage', name: 'Two' });
    ok(target, { type: 'setActivePage', id: page });
    const second = rectangle(target);
    bind(target, second, 'fill', b);
    ok(target, { type: 'setActivePage', id: doc(target).pages[0]!.id });
    ok(target, set(a, { [m1]: alias(b) }));
    ok(target, set(b, { [m1]: alias(c) }));
    // Binding to a variable that is an alias takes the resolved value.
    bind(target, first, 'fill', a);
    expect(fillOf(target, first)).toEqual(blue);
    step(target, set(c, { [m1]: red }));
    for (const id of [first, second]) {
      expect(fillOf(target, id)).toEqual(red);
      expect(doc(target).nodes[id]!.bindings).toBeDefined();
    }
  });

  it('a copied style keeps a binding to an alias', () => {
    const { target, a, b, m1, set } = palette();
    const [from, to] = [rectangle(target), rectangle(target)];
    ok(target, set(a, { [m1]: alias(b) }));
    bind(target, from, 'fill', a);
    ok(target, { type: 'setSelection', ids: [from] });
    ok(target, { type: 'copyStyle' });
    // The paste takes the value of the moment.
    ok(target, set(b, { [m1]: blue }));
    ok(target, { type: 'setSelection', ids: [to] });
    ok(target, { type: 'pasteStyle' });
    expect(fillOf(target, to)).toEqual(blue);
    expect(doc(target).nodes[to]!.bindings).toEqual({ fill: { variable: a } });
  });

  it('copies an alias into a new mode, and takes no alias in createVariable', () => {
    const { target, a, b, m1, m2, set } = palette();
    ok(target, set(a, { [m1]: alias(b) }));
    const [m3] = step(target, { type: 'addVariableMode', name: 'Third' });
    expect(stored(target, a)).toEqual({ [m1]: alias(b), [m2]: red, [m3!]: alias(b) });
    const command = { type: 'createVariable', name: 'd', kind: 'color', value: alias(b) };
    expect(run(target, command)).toMatchObject({
      ok: false,
      code: 'editor.invalid-command',
      path: '/value',
    });
  });

  it('removing a mode drops its aliases, and the users take the mode that is left', () => {
    const { target, a, b, m1, m2, set } = palette();
    const n = rectangle(target);
    bind(target, n, 'fill', a);
    ok(target, set(a, { [m1]: alias(b) }));
    step(target, { type: 'removeVariableMode', id: m1 });
    expect(stored(target, a)).toEqual({ [m2]: red });
    expect(fillOf(target, n)).toEqual(red);
  });
});

describe('V138-A02 failures of updateVariable (A-E2)', () => {
  it('answers each kind before the next, in mode order, and changes nothing', () => {
    const { target, a, b, m1, m2, set } = palette();
    const n = variable(target, 'n', 1);
    ok(target, set(b, { [m2]: alias(a) }));
    const refused = (command: unknown) => {
      const before = doc(target);
      const steps = depth(target);
      const result = run(target, command);
      expect(doc(target)).toBe(before);
      expect(depth(target)).toBe(steps);
      return result.ok ? null : [result.code, result.path];
    };
    const [p1, p2] = [`/values/${m1}`, `/values/${m2}`];
    for (const bad of [{ alias: b, r: 1 }, { alias: '' }, { alias: 1 }, { ...red, alias: b }, 1]) {
      expect(refused(set(a, { [m2]: bad }))).toEqual(['editor.invalid-command', p2]);
    }
    expect(refused(set(n, { [m1]: { alias: n, x: 1 } }))).toEqual(['editor.invalid-command', p1]);
    // Each command also has the failure of the next kind, in an earlier mode.
    expect(refused(set(a, { no: red, [m2]: { alias: '' } }))).toEqual([
      'editor.invalid-command',
      p2,
    ]);
    expect(refused(set(a, { [m2]: 'x', [m1]: 'x' }))).toEqual(['editor.invalid-command', p1]);
    expect(refused(set(a, { [m1]: alias('zz'), no: red }))?.[0]).toBe('editor.unknown-mode');
    expect(refused(set(a, { [m1]: alias(n), [m2]: alias('zz') }))).toEqual([
      'editor.unknown-variable',
      p2,
    ]);
    expect(refused(set(a, { [m2]: alias(n), [m1]: alias(a) }))).toEqual([
      'editor.binding-type',
      p2,
    ]);
    // A loop in the second mode only; the same alias is fine in the first.
    expect(refused(set(a, { [m2]: alias(b), [m1]: alias(b) }))).toEqual(['editor.alias-cycle', p2]);
    expect(refused(set(a, { [m1]: alias(a) }))).toEqual(['editor.alias-cycle', p1]);
    ok(target, set(a, { [m1]: alias(b) }));
    expect(refused({ ...set('zz', { [m1]: alias('yy') }) })?.[0]).toBe('editor.unknown-variable');
  });

  it('finds a loop through a third variable', () => {
    const { target, a, b, c, m1, set } = palette();
    ok(target, set(a, { [m1]: alias(b) }));
    ok(target, set(b, { [m1]: alias(c) }));
    expect(run(target, set(c, { [m1]: alias(a) }))).toMatchObject({ code: 'editor.alias-cycle' });
  });

  it('refuses a value out of range for a layer bound to a variable that follows it', () => {
    const target = createEditor({ ids: createCounterIdSource('n') });
    const [outer, inner, wide] = [0.5, 0.5, 3].map((value, i) =>
      variable(target, `n${i}`, value),
    ) as [string, string, string];
    const [m2] = ok(target, { type: 'addVariableMode', name: 'Dark' });
    const m1 = doc(target).variables!.mode;
    const n = rectangle(target);
    bind(target, n, 'opacity', outer);
    ok(target, { type: 'updateVariable', id: outer, values: { [m2!]: alias(inner) } });
    const range = { ok: false, code: 'editor.binding-range' };
    // Only the second mode refers to it, and the second mode is not the active one.
    const update = (id: string, values: Values) =>
      run(target, { type: 'updateVariable', id, values });
    expect(update(inner, { [m2!]: 2 })).toMatchObject(range);
    expect(update(inner, { [m2!]: alias(wide) })).toMatchObject(range);
    expect(update(outer, { [m1]: alias(wide) })).toMatchObject(range);
    expect(update(inner, { [m1]: 2 })).toMatchObject({ ok: true });
    // Binding reads the resolved values too.
    ok(target, { type: 'updateVariable', id: inner, values: { [m1]: alias(wide) } });
    const other = { type: 'bindProperty', ids: [n], key: 'opacity', ref: { variable: inner } };
    expect(run(target, other)).toMatchObject(range);
  });
});

describe('V138-A02 removeVariable (A-E3)', () => {
  it('the middle of a chain leaves its own stored value, a link included', () => {
    const { target, a, b, c, m1, m2, set } = palette();
    const [outer, middle] = [rectangle(target), rectangle(target)];
    ok(target, set(a, { [m1]: alias(b), [m2]: alias(b) }));
    ok(target, set(b, { [m1]: alias(c) }));
    bind(target, outer, 'fill', a);
    bind(target, middle, 'fill', b);
    step(target, { type: 'removeVariable', id: b });
    expect(stored(target, a)).toEqual({ [m1]: { alias: c }, [m2]: green });
    expect(fillOf(target, outer)).toEqual(blue);
    expect(doc(target).nodes[outer]!.bindings).toEqual({ fill: { variable: a } });
    // Its own users keep the colour, detached (V39-Q7).
    expect(fillOf(target, middle)).toEqual(blue);
    expect(doc(target).nodes[middle]!.bindings).toBeUndefined();
    ok(target, set(c, { [m1]: red }));
    expect(fillOf(target, outer)).toEqual(red);
    expect(fillOf(target, middle)).toEqual(blue);
  });

  it('the end of a chain leaves its colour; the last variable takes the set with it', () => {
    const { target, a, b, c, m1, set } = palette();
    ok(target, set(a, { [m1]: alias(c) }));
    step(target, { type: 'removeVariable', id: c });
    expect(stored(target, a)[m1]).toEqual(blue);
    ok(target, { type: 'removeVariable', id: b });
    step(target, { type: 'removeVariable', id: a });
    expect(doc(target).variables).toBeUndefined();
  });
});
