import {
  FORMAT_REVISION,
  overridePath,
  parseDocument,
  serializeDocument,
  validateDocument,
  type DocumentV8,
  type Stroke,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { parseDocumentAt } from '../../packages/model/src/parse.js';
import {
  build,
  documentOf,
  editorOn,
  fails,
  fixtureText,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
  textOf,
} from '../support/v122-nested.js';
import { box, drawn, shown } from '../support/v122-properties.js';
import { four, sided } from '../support/v167-band.js';

// V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), unit U1: the format (V167-A01) and
// the editing (A04). The band, the scene, the shape and the CSS have their own files.

type Specs = Parameters<typeof build>[0];
/** As a load gives it, without undefined fields. */
const docOf = (nodes: Specs) => JSON.parse(JSON.stringify(build(nodes))) as DocumentV8;
const editorOf = (nodes: Specs) => editorOn(docOf(nodes));
const strokeOf = (editor: Editor, id: string): Stroke =>
  (nodeOf(editor, id) as { stroke: Stroke }).stroke;
const moreOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as { moreStrokes?: readonly Stroke[] }).moreStrokes;
const sidesOf = (editor: Editor, id: string) => strokeOf(editor, id).sides;
const BOTTOM = { top: 0, right: 0, left: 0 } as const;
const line = (more: object) => ({
  ...{ type: 'line', points: [0, 0, 1, 1], startArrow: 'none', endArrow: 'none' },
  fills: undefined,
  ...more,
});

describe('V167-A01 the key `sides`', () => {
  const every = () => {
    const stroke = sided({ left: 3, top: 1 }, { align: 'inside' });
    const moreStrokes = [sided(undefined), sided(four(1, 2, 3, 4))];
    return docOf({
      r: { stroke, moreStrokes },
      e: { type: 'ellipse', stroke, moreStrokes },
      l: line({ stroke, moreStrokes }),
      f: { type: 'frame', stroke, moreStrokes, children: {} },
      c: symbol({ inner: { stroke } }, { stroke, moreStrokes }),
      s: {
        type: 'symbolSet',
        children: { v: symbol({}, { variant: { Size: 'S' } }) },
        stroke,
      },
      i: instance('c', { overrides: { inner: { stroke, moreStrokes }, c: { stroke } } }),
    });
  };

  it('is written last, its sides in order, wherever a stroke is, and read back', () => {
    const document = every();
    const read = validateDocument(document);
    if (!read.ok) throw new Error(`${read.code} ${read.path}`);
    const text = serializeDocument(read.document);
    const { nodes } = JSON.parse(text) as { nodes: Record<string, { stroke: Stroke }> };
    for (const id of ['r', 'e', 'l', 'f', 'c', 's']) {
      expect(Object.keys(nodes[id]!.stroke).slice(-2), id).toEqual(['align', 'sides']);
      expect(JSON.stringify(nodes[id]!.stroke.sides), id).toBe('{"top":1,"left":3}');
    }
    // `moreStrokes` of five nodes and of an override; `stroke` of seven nodes and two overrides.
    const compact = JSON.stringify(JSON.parse(text));
    expect(compact.match(/"sides":\{"top":1,"right":2,"bottom":3,"left":4\}/gu)).toHaveLength(6);
    expect(compact.match(/"sides":\{"top":1,"left":3\}/gu)).toHaveLength(9);
    const back = parseDocument(text);
    if (!back.ok) throw new Error(back.code);
    expect(back.document).toEqual(document);
    expect(serializeDocument(back.document)).toBe(text);
  });

  it('keeps a number equal to `width`, and drops an empty object', () => {
    const same = validateDocument(docOf({ r: { stroke: sided({ top: 4 }) } }));
    expect(same.ok && same.document.nodes.r).toMatchObject({ stroke: { sides: { top: 4 } } });
    const none = validateDocument(docOf({ r: { stroke: sided({}) } }));
    expect(none.ok && serializeDocument(none.document)).toBe(
      serializeDocument(docOf({ r: { stroke: sided(undefined) } })),
    );
  });

  it.each([
    [[], ''],
    [null, ''],
    [4, ''],
    ['own', ''],
    [{ middle: 1 }, '/middle'],
    [{ top: -1 }, '/top'],
    [{ left: '2' }, '/left'],
    [{ right: null }, '/right'],
  ])('refuses %j at its place', (sides, at) => {
    const bad = { ...sided(undefined), sides };
    const refused = (nodes: Specs, path: string) => {
      expect(validateDocument(docOf(nodes))).toMatchObject({
        ...{ ok: false, code: 'document.invalid-field', path: `${path}/sides${at}` },
      });
    };
    refused({ r: { stroke: bad } }, '/nodes/r/stroke');
    refused({ r: { stroke: sided(undefined), moreStrokes: [bad] } }, '/nodes/r/moreStrokes/0');
    refused(
      { c: symbol({}, { stroke: null }), i: instance('c', { overrides: { c: { stroke: bad } } }) },
      '/nodes/i/overrides/c/stroke',
    );
  });

  it('is an unknown key below v8, in a document and in a fragment', () => {
    const editor = editorOf({ r: { stroke: sided({ top: 4 }) } });
    const older = (text: string) => {
      const body = JSON.parse(text) as { schemaVersion: number; nodes: Record<string, object> };
      const { fills, blendMode, ...node } = body.nodes.r as Record<string, unknown>;
      void [fills, blendMode];
      return JSON.stringify({ ...body, schemaVersion: 7, nodes: { r: { ...node, fill: null } } });
    };
    const refused = { ok: false, code: 'document.invalid-field' };
    const { formatRevision: _stamp, ...plain } = JSON.parse(textOf(editor)) as {
      formatRevision: number;
    };
    void _stamp;
    expect(parseDocument(older(JSON.stringify(plain)))).toMatchObject({
      ...{ ...refused, path: '/nodes/r/stroke/sides' },
    });
    ok(editor, { type: 'copy', ids: ['r'] });
    const copied = editor.query({ type: 'clipboard' })!;
    const other = editorOf({});
    const [pasted] = ok(other, { type: 'paste', text: copied });
    expect(sidesOf(other, pasted!)).toEqual({ top: 4 });
    const at = copied.indexOf('{');
    expect(
      other.execute({ type: 'paste', text: copied.slice(0, at) + older(copied.slice(at)) }),
    ).toMatchObject({ ...refused, path: '/nodes/r/stroke/sides' });
  });

  it('raises the format revision, and only where a stroke holds it', () => {
    const rule = REVISION_RULES.find(({ item }) => item === 'V-167 stroke sides')!;
    expect(rule.revision).toBe(22);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(22);
    const before = REVISION_RULES.filter(({ revision }) => revision < 22);
    const stroke = sided({ top: 4 });
    const plain = sided(undefined);
    const held: Record<string, Specs> = {
      stroke: { f: { type: 'frame', children: { r: { stroke } } } },
      moreStrokes: { r: { stroke: plain, moreStrokes: [plain, stroke] } },
      override: { c: symbol({}), i: instance('c', { overrides: { c: { stroke } } }) },
      'moreStrokes of a nested override': {
        c: symbol({ r: { stroke: plain } }),
        d: symbol({ j: instance('c') }),
        i: instance('d', { overrides: { [overridePath(['j', 'r'])]: { moreStrokes: [stroke] } } }),
      },
    };
    for (const [name, nodes] of Object.entries(held)) {
      const document = docOf(nodes);
      expect(validateDocument(document).ok, name).toBe(true);
      const text = serializeDocument(document);
      expect(JSON.parse(text), name).toMatchObject({ formatRevision: 22 });
      expect(requiredRevision(document, before), name).toBeLessThan(22);
      expect(parseDocumentAt(text, 21)).toMatchObject({
        ...{ ok: false, code: 'document.newer-version' },
      });
      const newer = JSON.stringify({ ...document, formatRevision: FORMAT_REVISION + 1 });
      expect(parseDocument(newer)).toMatchObject({ ok: false, code: 'document.newer-version' });
    }
    const without = docOf({ r: { stroke: plain, aspectLock: true } });
    expect(JSON.parse(serializeDocument(without))).toMatchObject({ formatRevision: 21 });
    expect(serializeDocument(docOf({ r: { stroke: plain } }))).not.toContain('formatRevision');
    for (const name of ['three-levels.json', 'styled-levels.json']) {
      const bytes = fixtureText(name);
      const read = parseDocument(bytes);
      expect(read.ok && serializeDocument(read.document), name).toBe(bytes);
    }
  });
});

const BOTH = ['setStroke', 'setStyle'] as const;
/** The patch as either command takes it, on the bottom stroke. */
const patch = (type: (typeof BOTH)[number], ids: readonly string[], change: object): Command =>
  type === 'setStroke'
    ? { type, ids, index: 0, patch: change }
    : { type, ids, style: { stroke: change } };

describe.each(BOTH)('V167-A04 the patch of %s', (type) => {
  const page = () =>
    editorOf({
      none: { stroke: sided(undefined) },
      some: { stroke: sided({ top: 1, left: 2 }, { width: 9 }) },
      all: { stroke: sided(four(1, 2, 3, 4)) },
      e: { type: 'ellipse', stroke: sided(undefined) },
    });
  const IDS = ['none', 'some', 'all'];
  const after = (change: object, ids = IDS) => {
    const editor = page();
    oneStep(editor, patch(type, ids, change));
    return ids.map((id) => sidesOf(editor, id));
  };

  it('merges the sides into each layer’s own', () => {
    expect(after({ sides: { top: 7 } })).toEqual([
      { top: 7 },
      { top: 7, left: 2 },
      four(7, 2, 3, 4),
    ]);
    expect(after({ sides: { top: null, right: 0 } })).toEqual([
      { right: 0 },
      { right: 0, left: 2 },
      { right: 0, bottom: 3, left: 4 },
    ]);
    expect(after({ sides: null })).toEqual([undefined, undefined, undefined]);
    expect(after({ sides: { top: null, left: null } })[1]).toBeUndefined();
    expect(after({ sides: { bottom: 5 } }, ['e'])).toEqual([{ bottom: 5 }]);
  });

  it('gives every side the width it had with `own`', () => {
    const own = [four(4, 4, 4, 4), four(1, 9, 9, 2), four(1, 2, 3, 4)];
    expect(after({ sides: 'own' })).toEqual(own);
    expect(after({ sides: 'own', width: 20 })).toEqual(own);
  });

  it('leaves the rest of the stroke, and the key out when no side has a number', () => {
    const editor = page();
    ok(editor, patch(type, ['some'], { sides: null }));
    expect(strokeOf(editor, 'some')).toStrictEqual(sided(undefined, { width: 9 }));
    ok(editor, patch(type, ['some'], { sides: { ...BOTTOM, bottom: null }, align: 'inside' }));
    expect(strokeOf(editor, 'some')).toStrictEqual(
      sided({ ...BOTTOM }, { width: 9, align: 'inside' }),
    );
  });

  it('makes no step without a change', () => {
    const editor = page();
    const { document, history } = editor.getSnapshot();
    ok(editor, patch(type, ['all'], { sides: 'own' }));
    ok(editor, patch(type, ['none'], { sides: null }));
    ok(editor, patch(type, ['some'], { sides: { top: 1, right: null } }));
    ok(editor, patch(type, ['some'], { sides: {} }));
    expect(textOf(editor)).toBe(serializeDocument(document));
    expect(editor.getSnapshot().history).toEqual(history);
  });

  it('refuses what is no patch of sides, and a bad number as a bad width', () => {
    const editor = page();
    const place = type === 'setStroke' ? '/patch' : '/style/stroke';
    for (const sides of [4, [], [1, 2, 3, 4], 'all', true, new Map()]) {
      fails(editor, patch(type, IDS, { sides }), 'editor.invalid-command', `${place}/sides`);
    }
    fails(
      editor,
      patch(type, IDS, { sides: { top: 1, 'a/b': 1 } }),
      'editor.invalid-command',
      `${place}/sides/a~1b`,
    );
    for (const bad of [-1, NaN, '3']) {
      const width = editor.execute(patch(type, ['none'], { width: bad }));
      fails(
        editor,
        patch(type, ['none'], { sides: { top: bad } }),
        width.ok ? '' : width.code,
        '/nodes/none/stroke/sides/top',
      );
    }
  });
});

describe('V167-A04 who takes the stored form', () => {
  it('a create command, `setNodeProps`, `strokes` and an override', () => {
    const editor = editorOf({ c: symbol({ r: { stroke: sided(undefined) } }), i: instance('c') });
    const stroke = sided({ top: 7 });
    const [made] = ok(editor, { type: 'createRectangle', frame: box(0, 0, 9, 9), stroke });
    expect(strokeOf(editor, made!)).toEqual(stroke);
    ok(editor, { type: 'setNodeProps', id: made!, props: { stroke: sided({ left: 2 }) } });
    expect(sidesOf(editor, made!)).toEqual({ left: 2 });
    ok(editor, { type: 'setStyle', ids: [made!], style: { strokes: [stroke, stroke] } });
    expect(moreOf(editor, made!)).toEqual([stroke]);
    ok(editor, { type: 'setInstanceOverride', id: 'i', node: 'r', props: { stroke } });
    expect(shown(documentOf(editor), 'i', 'r')).toMatchObject({ stroke });
    // The value the component has is no override.
    ok(editor, {
      type: 'setInstanceOverride',
      id: 'i',
      node: 'r',
      props: { stroke: sided(undefined) },
    });
    expect(nodeOf(editor, 'i')).not.toHaveProperty('overrides.r');
    fails(
      editor,
      { type: 'setNodeProps', id: made!, props: { stroke: { ...stroke, sides: 'own' } } } as never,
      'document.invalid-field',
      `/nodes/${made}/stroke/sides`,
    );
  });
});

describe('V167-A04 the width variable (E2)', () => {
  /** An editor whose variable is 4 in the first mode and 10 in the second. */
  const bound = (nodes: Specs, ids: readonly string[]) => {
    const editor = editorOf(nodes);
    const [variable] = ok(editor, { type: 'createVariable', name: 'w', kind: 'number', value: 4 });
    const [mode] = ok(editor, { type: 'addVariableMode', name: 'wide' });
    ok(editor, { type: 'updateVariable', id: variable!, values: { [mode!]: 10 } });
    const bind = (list: readonly string[]) =>
      editor.execute({
        ...{ type: 'bindProperty', ids: list, key: 'strokeWidth', ref: { variable: variable! } },
      });
    if (ids.length > 0) expect(bind(ids)).toMatchObject({ ok: true });
    return { editor, variable: variable!, mode: mode!, bind };
  };
  const has = (editor: Editor, id: string) =>
    nodeOf(editor, id).bindings?.strokeWidth !== undefined;
  const three = { top: 0, right: 1, bottom: 2 };

  it('moves the sides without a number, in both modes and in an instance', () => {
    const { editor, mode } = bound(
      {
        c: symbol({ r: { frame: box(0, 0, 40, 40), stroke: sided(BOTTOM) } }),
        i: instance('c', { frame: box(50, 0, 10, 10) }),
      },
      ['r'],
    );
    const same = sided(BOTTOM, { width: 4 });
    expect(strokeOf(editor, 'r')).toEqual(same);
    ok(editor, { type: 'setNodeVariableMode', ids: ['i'], mode });
    expect(strokeOf(editor, 'r')).toEqual(same);
    const lowest = (root: string) =>
      Math.max(
        ...(drawn(documentOf(editor), root) as { geometry?: { points?: number[] } }[]).flatMap(
          ({ geometry }) => geometry?.points?.filter((_, at) => at % 2 === 1) ?? [],
        ),
      );
    expect([lowest('c'), lowest('i')]).toEqual([42, 45]);
    ok(editor, { type: 'setVariableMode', id: mode });
    expect(strokeOf(editor, 'r')).toEqual(sided(BOTTOM, { width: 10 }));
    expect(lowest('c')).toBe(45);
  });

  it('ends when the fourth side gets its number, by any command, and not before', () => {
    const nodes = { a: { stroke: sided({ top: 0 }) }, b: { stroke: sided({ top: 0 }) } };
    const { editor } = bound(nodes, ['a', 'b']);
    ok(editor, patch('setStroke', ['a', 'b'], { sides: three }));
    expect([has(editor, 'a'), has(editor, 'b')]).toEqual([true, true]);
    oneStep(editor, patch('setStroke', ['a'], { sides: 'own' }));
    expect(sidesOf(editor, 'a')).toEqual(four(0, 1, 2, 4));
    expect([has(editor, 'a'), has(editor, 'b')]).toEqual([false, true]);
    const stroke = { ...strokeOf(editor, 'b'), sides: four(1, 1, 1, 1) };
    oneStep(editor, { type: 'setNodeProps', id: 'b', props: { stroke } });
    expect(has(editor, 'b')).toBe(false);
  });

  it('skips a box with four numbers, and not an ellipse', () => {
    const stroke = sided(four(1, 2, 3, 4));
    const { editor, bind } = bound(
      { r: { stroke }, f: { type: 'frame', stroke, children: {} }, e: { type: 'ellipse', stroke } },
      [],
    );
    expect(bind(['r', 'f'])).toMatchObject({ ok: false, path: '/key' });
    expect(bind(['r', 'e'])).toEqual({ ok: true, ids: ['e'] });
    expect([has(editor, 'r'), has(editor, 'e')]).toEqual([false, true]);
    ok(editor, patch('setStroke', ['e'], { sides: { top: 9 } }));
    expect(has(editor, 'e')).toBe(true);
  });

  it('accepts a stored document with both, whose binding has no effect and ends', () => {
    const { editor, variable, mode } = bound({ r: { stroke: sided(three) } }, ['r']);
    const stored = JSON.parse(textOf(editor)) as DocumentV8;
    const { stroke } = stored.nodes.r as { stroke: Stroke };
    const both = {
      ...stored,
      nodes: { r: { ...stored.nodes.r, stroke: { ...stroke, sides: four(1, 2, 3, 4) } } },
    };
    expect(validateDocument(both).ok).toBe(true);
    const again = editorOn(both);
    expect(has(again, 'r')).toBe(true);
    const scene = drawn(documentOf(again), 'r');
    ok(again, { type: 'setVariableMode', id: mode });
    expect(drawn(documentOf(again), 'r')).toEqual(scene);
    ok(again, { type: 'updateVariable', id: variable, values: { [mode]: 30 } });
    ok(again, { type: 'setNodeProps', id: 'r', props: { opacity: 0.5 } });
    expect(has(again, 'r')).toBe(false);
    expect(sidesOf(again, 'r')).toEqual(four(1, 2, 3, 4));
  });
});

describe('V167-A04 flips and scale (E3)', () => {
  const ONE = four(1, 2, 3, 4);
  const [TURNED_X, TURNED_Y] = [four(1, 4, 3, 2), four(3, 2, 1, 4)];
  const flip = (editor: Editor, id: string, axis: 'horizontal' | 'vertical') =>
    oneStep(editor, { type: 'flipNodes', ids: [id], axis });

  it('turns the sides of every box over, on every stroke, once', () => {
    const stroke = sided(ONE);
    const both = { stroke, moreStrokes: [sided({ left: 7 }), sided({ top: 6 })] };
    const editor = editorOf({
      r: both,
      thin: { ...both, frame: box(0, 0, 0, 10) },
      f: { type: 'frame', children: {}, ...both },
      c: symbol({}, both),
      s: { type: 'symbolSet', children: { v: symbol({}, { variant: { Size: 'S' } }) }, ...both },
    });
    for (const id of ['r', 'thin', 'f', 'c', 's']) {
      flip(editor, id, 'horizontal');
      expect(sidesOf(editor, id), id).toEqual(TURNED_X);
      expect(moreOf(editor, id)!.map(({ sides }) => sides)).toEqual([{ right: 7 }, { top: 6 }]);
      flip(editor, id, 'horizontal');
      flip(editor, id, 'vertical');
      expect(sidesOf(editor, id), id).toEqual(TURNED_Y);
      expect(moreOf(editor, id)!.map(({ sides }) => sides)).toEqual([{ left: 7 }, { bottom: 6 }]);
    }
  });

  it('leaves them on another layer, where they have no effect', () => {
    const editor = editorOf({ e: { type: 'ellipse', stroke: sided(ONE) } });
    ok(editor, { type: 'flipNodes', ids: ['e'], axis: 'horizontal' });
    expect(sidesOf(editor, 'e')).toEqual(ONE);
  });

  it('turns them over once in a drag of a handle through the other side', () => {
    const editor = editorOf({
      r: { frame: box(100, 100, 100, 50), stroke: sided(ONE), moreStrokes: [sided({ left: 7 })] },
    });
    ok(editor, { type: 'setViewportSize', width: 800, height: 600 });
    ok(editor, { type: 'setSelection', ids: ['r'] });
    const event = (kind: 'pointerdown' | 'pointermove' | 'pointerup', x: number) => {
      const modifiers = { alt: false, ctrl: false, meta: false, shift: false };
      ok(editor, { type: 'input', event: { kind, point: { x, y: 125 }, modifiers } });
    };
    event('pointerdown', 200);
    for (const x of [150, 90, 60, 80, 40]) event('pointermove', x);
    event('pointerup', 40);
    expect(nodeOf(editor, 'r').frame).toMatchObject({ x: 40, width: 60 });
    expect(sidesOf(editor, 'r')).toEqual(TURNED_X);
    expect(moreOf(editor, 'r')![0]!.sides).toEqual({ right: 7 });
  });

  it('turns over what a flipped instance draws, and what "Paste style" stores on it', () => {
    const nodes = (sides: Stroke['sides'], more = {}) => ({
      c: symbol(
        { r: { frame: box(5, 5, 30, 10), stroke: sided(sides) } },
        { frame: box(0, 0, 40, 20), stroke: sided(sides) },
      ),
      i: instance('c', { frame: box(0, 50, 40, 20), ...more }),
      from: { stroke: sided({ top: 0, right: 0, bottom: 0 }) },
    });
    type Drawn = { geometry?: { points?: number[] } }[];
    /** The far edges of the bands an instance draws: its layer's, then its border. */
    const reach = (value: DocumentV8) =>
      (drawn(value, 'i') as Drawn).flatMap(({ geometry }) => {
        const points = geometry?.points;
        if (points === undefined) return [];
        const [xs, ys] = [0, 1].map((axis) => points.filter((_, at) => at % 2 === axis));
        return [[Math.min(...xs!), Math.min(...ys!), Math.max(...xs!), Math.max(...ys!)]];
      });
    const sizes = [
      [30, 10],
      [40, 20],
    ] as const;
    const expected = ({ top, right, bottom, left }: ReturnType<typeof four>) =>
      sizes.map(([w, h]) => [0 - left! / 2, 0 - top! / 2, w + right! / 2, h + bottom! / 2]);
    const base = docOf(nodes(ONE));
    expect(reach(base)).toEqual(expected(ONE));
    expect(reach(docOf(nodes(ONE, { flipX: true })))).toEqual(expected(TURNED_X));
    expect(reach(docOf(nodes(ONE, { flipY: true })))).toEqual(expected(TURNED_Y));

    const editor = editorOf(nodes(undefined, { flipX: true }));
    ok(editor, { type: 'copyStyle', id: 'from' });
    oneStep(editor, { type: 'pasteStyle', ids: ['i'] });
    expect(nodeOf(editor, 'i')).toMatchObject({
      overrides: { c: { stroke: { sides: { top: 0, left: 0, bottom: 0 } } } },
    });
  });

  it('scales every own width with the stroke', () => {
    const editor = editorOf({
      r: { stroke: sided({ top: 0, left: 3 }), moreStrokes: [sided(ONE)] },
    });
    oneStep(editor, { type: 'scaleNodes', ids: ['r'], factor: 2 });
    expect(strokeOf(editor, 'r')).toMatchObject({ width: 8, sides: { top: 0, left: 6 } });
    expect(moreOf(editor, 'r')![0]!.sides).toEqual(four(2, 4, 6, 8));
  });
});

describe('V167-A04 the key goes with the stroke (S5)', () => {
  const stroke = sided({ top: 7, bottom: 0 }, { align: 'outside' });
  const page = () =>
    editorOf({
      r: { frame: box(0, 0, 40, 40), stroke, moreStrokes: [stroke] },
      z: { frame: box(20, 20, 40, 40) },
      c: symbol({ x: { stroke } }, { stroke }),
      i: instance('c'),
    });
  const keeps = (editor: Editor, id: string) => {
    expect(strokeOf(editor, id)).toEqual(stroke);
  };

  it('in a duplicate, a paste and a detached instance', () => {
    const editor = page();
    keeps(editor, ok(editor, { type: 'duplicateNodes', ids: ['r'] })[0]!);
    ok(editor, { type: 'copy', ids: ['r'] });
    keeps(editor, ok(editor, { type: 'paste' })[0]!);
    ok(editor, { type: 'detachInstances', ids: ['i'] });
    keeps(editor, 'i');
    keeps(editor, (nodeOf(editor, 'i') as unknown as { children: string[] }).children[0]!);
  });

  it('in a copied style, a moved stroke, a path, a boolean result and a flattened one', () => {
    const editor = page();
    ok(editor, { type: 'copyStyle', id: 'r' });
    ok(editor, { type: 'pasteStyle', ids: ['z'] });
    keeps(editor, 'z');
    expect(moreOf(editor, 'z')).toEqual([stroke]);
    ok(editor, { type: 'setStroke', ids: ['z'], index: 1, patch: { width: 1 } });
    ok(editor, { type: 'moveStroke', ids: ['z'], from: 1, to: 0 });
    expect(strokeOf(editor, 'z')).toEqual({ ...stroke, width: 1 });
    ok(editor, { type: 'setStyle', ids: ['z'], style: { strokes: [stroke] } });
    const [both] = ok(editor, { type: 'booleanNodes', ids: ['r', 'z'], op: 'union' });
    keeps(editor, both!);
    ok(editor, { type: 'undo' });
    ok(editor, { type: 'convertToPath', id: 'z' });
    expect(nodeOf(editor, 'z').type).toBe('path');
    keeps(editor, 'z');
  });
});
