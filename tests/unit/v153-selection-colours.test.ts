import { serializeDocument, type Color, type DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import { drawn } from '../support/v122-properties.js';
import { instance, symbol } from '../support/v122-nested.js';
import { bool, box, pathSpec } from '../support/v129-documents.js';
import { color } from '../support/v133-gradients.js';
import { makeAsset } from '../support/v32-images.js';
import {
  BLUE,
  blend,
  documentWith,
  editorOn,
  execute,
  frame,
  FRESH,
  GREEN,
  GREY,
  line,
  paint,
  placesOf,
  recoloured,
  RED,
  rect,
  rowsOf,
  run,
  text,
  type Spec,
} from '../support/v153-colours.js';

// V-153 contract (docs/plans/viz-v153-selection-colours-contract.md), V153-A01 to A05.

const ink = { variable: 'ink' };
const brand = { style: 'brand' };
const colours = (editor: Editor) => editor.query({ type: 'selectionColors' });
const at = (editor: Editor, place: unknown) =>
  editor.query({ type: 'selectionColorAt', place: place as never });
const documentOf = (editor: Editor): DocumentV8 => editor.query({ type: 'document' });
const depth = (editor: Editor) => editor.getSnapshot().history.undoDepth;
const replace = (ids: readonly string[], from: unknown, to: unknown): Command =>
  ({ type: 'replaceColor', ids, from, to }) as Command;

/** One expected row: its colour, uses, first place and reference. */
type Row = readonly [Color, number, object, object?];
type Case = Readonly<{
  page: Record<string, Spec>;
  select: readonly string[];
  rows: readonly Row[];
  layers: number;
}>;
const first = (node: string, slot: object, stop?: number) => ({
  node,
  slot,
  ...(stop === undefined ? {} : { stop }),
});

const CASES: Readonly<Record<string, Case>> = {
  'three rectangles of two colours': {
    page: { a: rect(RED), b: rect(BLUE), c: rect(RED) },
    // The order of the document, not of the selection.
    select: ['c', 'b', 'a'],
    rows: [
      [RED, 2, first('a', { fill: 0 })],
      [BLUE, 1, first('b', { fill: 0 })],
    ],
    layers: 3,
  },
  'a frame with children three levels deep': {
    page: {
      f: frame(
        { g: { type: 'group', ...box(0, 0, 40, 40), children: { h: frame({ a: rect(BLUE) }) } } },
        { fills: [paint(GREY)] },
      ),
      beside: rect(GREEN),
    },
    select: ['f'],
    rows: [
      [GREY, 1, first('f', { fill: 0 })],
      [BLUE, 1, first('a', { fill: 0 })],
    ],
    layers: 2,
  },
  'several fills, one hidden': {
    page: { a: rect(RED, { fills: [paint(RED), paint(BLUE, { visible: false }), paint(RED)] }) },
    select: ['a'],
    rows: [
      [RED, 2, first('a', { fill: 0 })],
      [BLUE, 1, first('a', { fill: 1 })],
    ],
    layers: 1,
  },
  'three strokes': {
    page: { a: rect(null, { stroke: line(RED), moreStrokes: [line(BLUE), line(RED)] }) },
    select: ['a'],
    rows: [
      [RED, 2, first('a', { stroke: 0 })],
      [BLUE, 1, first('a', { stroke: 1 })],
    ],
    layers: 1,
  },
  'a text of three runs': {
    page: { t: text([run('one', RED), run('two', BLUE), run('six', RED)]) },
    select: ['t'],
    rows: [
      [RED, 2, first('t', { text: 0 })],
      [BLUE, 1, first('t', { text: 3 })],
    ],
    layers: 1,
  },
  'gradients on a fill, a stroke and a run': {
    page: {
      a: rect(blend(RED, BLUE, RED), { stroke: line(blend(GREEN, BLUE)) }),
      t: text([run('one', blend(RED, GREY))]),
    },
    select: ['a', 't'],
    rows: [
      [RED, 3, first('a', { fill: 0 }, 0)],
      [BLUE, 2, first('a', { fill: 0 }, 1)],
      [GREEN, 1, first('a', { stroke: 0 }, 0)],
      [GREY, 1, first('t', { text: 0 }, 1)],
    ],
    layers: 2,
  },
  'colours that differ only in alpha': {
    page: { a: rect(RED), b: rect({ ...RED, a: 0.5 }), c: rect({ ...RED, a: 0.5001 }) },
    select: ['a', 'b', 'c'],
    rows: [
      [RED, 1, first('a', { fill: 0 })],
      [{ ...RED, a: 0.5 }, 1, first('b', { fill: 0 })],
      [{ ...RED, a: 0.5001 }, 1, first('c', { fill: 0 })],
    ],
    layers: 3,
  },
  'colours below one step of the hex text and the alpha': {
    page: { a: rect(color(0.5, 0, 0, 0.5)), b: rect(color(0.501, 0, 0.001, 0.50001)) },
    select: ['a', 'b'],
    rows: [[color(0.5, 0, 0, 0.5), 2, first('a', { fill: 0 })]],
    layers: 2,
  },
  'a hidden and a locked layer': {
    page: { a: rect(RED, { visible: false }), b: rect(BLUE, { locked: true }) },
    select: ['a', 'b'],
    rows: [
      [RED, 1, first('a', { fill: 0 })],
      [BLUE, 1, first('b', { fill: 0 })],
    ],
    layers: 2,
  },
  'a boolean': {
    page: {
      u: bool(
        { a: rect(RED), b: rect(BLUE, box(20, 0, 40, 40)) },
        { ...box(0, 0, 60, 40), fills: [paint(GREEN)] },
      ),
    },
    select: ['u'],
    rows: [[GREEN, 1, first('u', { fill: 0 })]],
    layers: 1,
  },
  'a source of a boolean, selected itself': {
    page: { u: bool({ a: rect(RED), b: rect(BLUE) }, { ...box(0, 0, 40, 40) }) },
    select: ['b'],
    rows: [[BLUE, 1, first('b', { fill: 0 })]],
    layers: 1,
  },
  'a mask group': {
    page: {
      m: {
        type: 'maskGroup',
        ...box(0, 0, 40, 40),
        children: {
          mask: pathSpec({ ...box(0, 0, 40, 40), fills: [paint(RED)] }),
          a: rect(BLUE),
        },
      },
    },
    select: ['m'],
    rows: [[BLUE, 1, first('a', { fill: 0 })]],
    layers: 1,
  },
  'an instance beside its component': {
    page: {
      card: symbol({ a: rect(RED) }, { ...box(0, 0, 100, 100), fills: [paint(GREY)] }),
      same: instance('card', box(200, 0, 100, 100)),
    },
    select: ['card', 'same'],
    rows: [
      [GREY, 1, first('card', { fill: 0 })],
      [RED, 1, first('a', { fill: 0 })],
    ],
    layers: 2,
  },
  'a group and its child': {
    page: { g: { type: 'group', ...box(0, 0, 40, 40), children: { a: rect(RED), b: rect(RED) } } },
    select: ['b', 'g'],
    rows: [[RED, 2, first('a', { fill: 0 })]],
    layers: 2,
  },
  'bound colours, one variable in two modes': {
    page: {
      a: rect(RED, { fills: [paint(RED), paint(RED)], bindings: { fill: brand } }),
      b: rect(RED, { stroke: line(RED), bindings: { stroke: ink } }),
      f: frame(
        {
          t: text([run('one', BLUE), run('two', BLUE, { size: 30 })], { bindings: { text: ink } }),
        },
        { variableMode: 'dark' },
      ),
    },
    select: ['a', 'b', 'f'],
    rows: [
      // The lower fill of `a` and the fill of `b`.
      [RED, 2, first('a', { fill: 0 })],
      [RED, 1, first('a', { fill: 1 }), brand],
      [RED, 3, first('b', { stroke: 0 }), ink],
    ],
    layers: 3,
  },
  'a fill bound to a gradient style': {
    page: {
      a: rect(null, {
        fills: [paint(GREEN), paint(blend(RED, BLUE))],
        bindings: { fill: { style: 'fade' } },
      }),
    },
    select: ['a'],
    rows: [[GREEN, 1, first('a', { fill: 0 })]],
    layers: 1,
  },
  'an empty text and a line': {
    page: {
      t: text([run('', RED)]),
      l: {
        type: 'line',
        ...box(0, 0, 40, 40),
        points: [0, 0, 1, 1],
        startArrow: 'none',
        endArrow: 'none',
        stroke: line(BLUE),
      },
    },
    select: ['t', 'l'],
    rows: [
      [RED, 1, first('t', { text: 0 })],
      [BLUE, 1, first('l', { stroke: 0 })],
    ],
    layers: 2,
  },
};
const cases = Object.entries(CASES);
const open = ({ page, select }: Case) => editorOn(documentWith(page), ...select);

describe('V153-A01 selectionColors and selectionColorAt (T1 to T3, Q0)', () => {
  it.each(cases)('%s', (_name, held) => {
    const editor = open(held);
    const rows = held.rows.map(([value, uses, place, ref]) => ({
      ...{ color: value, uses, first: place },
      ...(ref === undefined ? {} : { ref }),
    }));
    expect(colours(editor)).toEqual({ rows, layers: held.layers });
    expect(Object.isFrozen(colours(editor))).toBe(true);
    // Every place is found in its row, with its own colour.
    rowsOf(placesOf(documentOf(editor), held.select)).forEach((row, index) => {
      for (const { place, color: value } of row) {
        expect(at(editor, place), JSON.stringify(place)).toEqual({ row: index, color: value });
      }
    });
  });

  it('counts no place of an image', () => {
    const editor = editorOn(documentWith({ a: rect(RED), b: rect(BLUE) }));
    execute(editor, { type: 'addFill', ids: ['a'] });
    execute(editor, { type: 'setImageFill', ids: ['a'], asset: makeAsset(1) });
    execute(editor, { type: 'setSelection', ids: ['a', 'b'] });
    const fills = documentOf(editor).nodes.a as unknown as { fills: { paint: object }[] };
    const images = fills.fills.filter((entry) => 'image' in entry.paint);
    expect(images.length).toBeGreaterThan(0);
    const total = colours(editor)!.rows.reduce((sum, { uses }) => sum + uses, 0);
    expect(total).toBe(fills.fills.length - images.length + 1);
    expect(at(editor, first('a', { fill: fills.fills.indexOf(images[0]!) }))).toBeNull();
  });

  it('finds a text place at any offset of its run, also after a join', () => {
    const editor = editorOn(
      documentWith({ t: text([run('one', RED), run('two', BLUE), run('six', RED)]) }),
      't',
    );
    expect(at(editor, first('t', { text: 5 }))).toEqual({ row: 1, color: BLUE });
    execute(editor, replace(['t'], BLUE, RED));
    expect(colours(editor)!.rows).toEqual([
      { color: RED, uses: 1, first: first('t', { text: 0 }) },
    ]);
    for (const offset of [0, 3, 8]) {
      expect(at(editor, first('t', { text: offset }))).toEqual({ row: 0, color: RED });
    }
    expect(at(editor, first('t', { text: 9 }))).toBeNull();
  });

  it('is null for a place that no row holds and for a malformed one', () => {
    const page = {
      a: rect(RED, { stroke: line(RED) }),
      b: rect(RED),
      g: rect(blend(RED, BLUE)),
      e: text([run('', RED)]),
      u: bool({ s: rect(RED) }, box(0, 0, 40, 40)),
      s2: rect(null, {
        fills: [paint(blend(RED, BLUE))],
        bindings: { fill: { style: 'fade' } },
      }),
    };
    const editor = editorOn(documentWith(page), 'a', 'g', 'e', 'u', 's2');
    const none = [
      ...[first('b', { fill: 0 }), first('s', { fill: 0 }), first('none', { fill: 0 })],
      ...[first('__proto__', { fill: 0 }), first('a', { fill: 1 }), first('a', { stroke: 1 })],
      ...[first('a', { text: 0 }), first('a', { fill: 0 }, 0), first('g', { fill: 0 })],
      ...[first('g', { fill: 0 }, 2), first('e', { text: 1 }), first('s2', { fill: 0 }, 0)],
    ];
    const malformed = [
      ...[undefined, null, 'a', [], {}, { node: 'a' }, { node: 1, slot: { fill: 0 } }],
      ...[
        {},
        { fill: -1 },
        { fill: 0.5 },
        { fill: '0' },
        { other: 0 },
        [0],
        { fill: 0, stroke: 0 },
      ].map((slot) => first('a', slot)),
      ...[-1, 0.5, '0', null].map((stop) => ({ node: 'g', slot: { fill: 0 }, stop })),
    ];
    for (const place of [...none, ...malformed]) {
      expect(at(editor, place), JSON.stringify(place)).toBeNull();
    }
    expect(at(editor, first('g', { fill: 0 }, 1))).toEqual({ row: 1, color: BLUE });
  });

  it('is null without a selection and for one without a colour', () => {
    const page = {
      f: frame({}),
      i: instance('card'),
      card: symbol({ a: rect(RED) }, box(0, 0, 50, 50)),
    };
    const editor = editorOn(documentWith(page));
    expect(colours(editor)).toBeNull();
    expect(at(editor, first('a', { fill: 0 }))).toBeNull();
    execute(editor, { type: 'setSelection', ids: ['f', 'i'] });
    expect(colours(editor)).toBeNull();
  });

  it('has a value for 5,000 visited layers and null for one more', () => {
    const children = Array.from({ length: 5_000 }, (_, k) => [`r${k}`, rect(RED)] as const);
    const editor = editorOn(documentWith({ f: frame(Object.fromEntries(children)) }), 'f');
    expect(colours(editor)).toBeNull();
    expect(at(editor, first('r1', { fill: 0 }))).toBeNull();
    execute(editor, { type: 'deleteNodes', ids: ['r0'] });
    execute(editor, { type: 'setSelection', ids: ['f'] });
    expect(colours(editor)).toMatchObject({ layers: 4_999, rows: [{ uses: 4_999 }] });
    // The command has no such limit.
    execute(editor, { type: 'undo' });
    execute(editor, replace(['f'], RED, BLUE));
    expect(documentOf(editor).nodes.r4999).toMatchObject({ fills: [{ paint: BLUE }] });
  });

  it('gives the same object while the document and the selection stay', () => {
    const editor = editorOn(documentWith({ a: rect(RED), b: rect(BLUE) }), 'a');
    const held = colours(editor);
    execute(editor, { type: 'setTool', tool: 'ellipse' });
    execute(editor, { type: 'setSnapping', enabled: false });
    expect(colours(editor)).toBe(held);
    execute(editor, { type: 'setSelection', ids: ['b'] });
    expect(colours(editor)!.rows[0]!.color).toEqual(BLUE);
    execute(editor, replace(['b'], BLUE, GREEN));
    expect(colours(editor)!.rows[0]!.color).toEqual(GREEN);
  });
});

describe('V153-A02 replaceColor: the checks in order (C1)', () => {
  const page = { a: rect(RED), b: rect(BLUE) };
  const editor = editorOn(documentWith(page, { far: rect(RED) }));
  const refused = (command: Command, code: string, path?: string) => {
    const before = documentOf(editor);
    const result = editor.execute(command);
    expect(result, JSON.stringify(command)).toEqual(
      path === undefined ? { ok: false, code } : { ok: false, code, path },
    );
    expect(documentOf(editor)).toBe(before);
  };
  const { a: _alpha, ...three } = RED;
  void _alpha;
  const bad = [
    ...['red', null, undefined, 7, [1, 0, 0, 1], {}, three, { ...RED, x: 0 }, { ...RED, r: 1.5 }],
    ...[{ ...RED, g: -0.1 }, { ...RED, b: NaN }, { ...RED, a: '1' }, { style: 1 }],
    ...[{ variable: null }, { style: 'brand', variable: 'ink' }, { style: 'brand', r: 1 }],
  ];

  it('/ids before /from before /to before the nodes', () => {
    for (const ids of [undefined, 'a', [], ['a', 'a'], [1]]) {
      refused(replace(ids as never, 'red', 'red'), 'editor.invalid-command', '/ids');
    }
    for (const from of bad) {
      refused(replace(['none'], from, 'red'), 'editor.invalid-command', '/from');
    }
    for (const to of [...bad, brand, ink]) {
      refused(replace(['none'], RED, to), 'editor.invalid-command', '/to');
      refused(replace(['none'], ink, to), 'editor.invalid-command', '/to');
    }
    for (const id of ['none', 'far', 'page-1', '__proto__']) {
      refused(replace(['a', id], RED, BLUE), 'editor.unknown-node');
    }
  });

  it('takes -0 as 0', () => {
    const target = editorOn(documentWith(page), 'a');
    execute(target, replace(['a'], { ...RED, g: -0 }, { r: 0, g: -0, b: 1, a: 1 }));
    const { fills } = documentOf(target).nodes.a as unknown as { fills: { paint: Color }[] };
    expect(fills[0]!.paint).toStrictEqual(BLUE);
    expect(Object.is(fills[0]!.paint.g, 0)).toBe(true);
  });
});

/** Runs `command` as one undo step that keeps the selection and that undo takes back. */
function step(editor: Editor, command: Command): void {
  const before = documentOf(editor);
  const selected = editor.query({ type: 'selection' });
  const steps = depth(editor);
  execute(editor, command);
  expect(depth(editor)).toBe(steps + 1);
  expect(editor.query({ type: 'selection' })).toEqual(selected);
  const after = serializeDocument(documentOf(editor));
  execute(editor, { type: 'undo' });
  expect(serializeDocument(documentOf(editor))).toBe(serializeDocument(before));
  execute(editor, { type: 'redo' });
  expect(serializeDocument(documentOf(editor))).toBe(after);
}
/** Runs `command` and expects that it changed nothing and recorded no step. */
function nothing(editor: Editor, command: Command): void {
  const before = documentOf(editor);
  const steps = depth(editor);
  expect(editor.execute(command)).toEqual({ ok: true, ids: [] });
  expect(documentOf(editor)).toBe(before);
  expect(depth(editor)).toBe(steps);
}

describe('V153-A03 replaceColor: what it writes (C2)', () => {
  it.each(cases)('changes each row of %s and nothing else', (_name, held) => {
    const { length } = held.rows;
    for (let index = 0; index < length; index += 1) {
      const editor = open(held);
      const document = documentOf(editor);
      const before = colours(editor)!;
      const row = before.rows[index]!;
      const places = rowsOf(placesOf(document, held.select))[index]!;
      expect(places).toHaveLength(row.uses);
      step(editor, replace(held.select, row.ref ?? row.color, FRESH));
      expect(documentOf(editor)).toEqual(recoloured(document, places, FRESH));
      for (const { place } of places) {
        expect(at(editor, place)).toEqual({ row: index, color: FRESH });
      }
      const { rows, layers } = colours(editor)!;
      expect(layers).toBe(before.layers);
      expect(rows).toEqual(
        before.rows.map((entry, k) =>
          k === index ? { color: FRESH, uses: entry.uses, first: entry.first } : entry,
        ),
      );
      nothing(editor, replace(held.select, FRESH, FRESH));
      // With the colour of another plain row, the two are one, but for a bound place that holds
      // that colour already, which stays bound.
      const other = before.rows.find((entry, k) => k !== index && entry.ref === undefined);
      if (other === undefined) continue;
      execute(editor, { type: 'undo' });
      execute(editor, replace(held.select, row.ref ?? row.color, other.color));
      const expected = recoloured(document, places, other.color);
      expect(documentOf(editor)).toEqual(expected);
      const joined = rowsOf(placesOf(expected, held.select));
      if (row.ref === undefined) expect(joined).toHaveLength(length - 1);
      expect(colours(editor)!.rows.map(({ uses }) => uses)).toEqual(joined.map((r) => r.length));
    }
  });

  it('keeps an opacity, an offset and a width', () => {
    const page = {
      a: rect(RED, {
        fills: [
          paint(RED, { opacity: 0.3, blendMode: 'multiply', visible: false }),
          paint(blend(BLUE, RED, GREEN)),
        ],
        stroke: line(RED, { width: 7, cap: 'round' }),
      }),
    };
    const editor = editorOn(documentWith(page), 'a');
    step(editor, replace(['a'], RED, FRESH));
    expect(documentOf(editor).nodes.a).toMatchObject({
      fills: [
        { paint: FRESH, opacity: 0.3, blendMode: 'multiply', visible: false },
        { paint: blend(BLUE, FRESH, GREEN) },
      ],
      stroke: { color: FRESH, width: 7, cap: 'round' },
    });
  });

  it('joins runs that become equal, with the words and the frame kept', () => {
    const words = [run('one', RED), run('two', BLUE), run('six', GREEN)];
    // The frame is not the one the layout would give, so that a refit would show.
    const page = { t: text(words, { sizing: 'autoWidth' }) };
    const editor = editorOn(documentWith(page), 't');
    const { frame: kept } = documentOf(editor).nodes.t!;
    step(editor, replace(['t'], BLUE, RED));
    expect(documentOf(editor).nodes.t).toMatchObject({
      runs: [run('onetwo', RED), run('six', GREEN)],
      frame: kept,
    });
    expect(colours(editor)!.rows.map(({ uses }) => uses)).toEqual([1, 1]);
  });

  it('writes a component, which its instance shows', () => {
    const { page } = CASES['an instance beside its component']!;
    const editor = editorOn(documentWith(page), 'card');
    const count = (held: Color) =>
      JSON.stringify(drawn(documentOf(editor), 'same')).split(JSON.stringify(held)).length - 1;
    const reds = count(RED);
    expect(reds).toBeGreaterThan(0);
    expect(count(FRESH)).toBe(0);
    const before = documentOf(editor).nodes.same;
    execute(editor, replace(['card'], RED, FRESH));
    expect([count(RED), count(FRESH)]).toEqual([0, reds]);
    expect(documentOf(editor).nodes.same).toEqual(before);
  });

  it('records no step where nothing changes', () => {
    const editor = editorOn(documentWith({ a: rect(RED), b: rect(BLUE) }), 'a', 'b');
    nothing(editor, replace(['a', 'b'], GREEN, FRESH));
    nothing(editor, replace(['a', 'b'], { style: 'none' }, FRESH));
    nothing(editor, replace(['a', 'b'], ink, FRESH));
    nothing(editor, replace(['a', 'b'], RED, RED));
  });
});

const bindingsOf = (editor: Editor, id: string) => documentOf(editor).nodes[id]!.bindings;

describe('V153-A04 replaceColor and bindings (C2, V39-E4)', () => {
  const page = {
    a: rect(RED, {
      ...{ stroke: line(RED), opacity: 0.5 },
      bindings: { fill: brand, stroke: ink, opacity: { variable: 'see' } },
    }),
    b: rect(RED),
    t: text([run('one', RED), run('two', RED, { size: 30 })], { bindings: { text: ink } }),
    f: frame({ d: rect(BLUE, { bindings: { fill: ink } }) }, { variableMode: 'dark' }),
  };
  const ids = ['a', 'b', 't', 'f'];
  const setup = () => editorOn(documentWith(page), ...ids);

  it('leaves a bound place of that very colour alone', () => {
    const editor = setup();
    const { a, t } = documentOf(editor).nodes;
    step(editor, replace(ids, RED, FRESH));
    expect(documentOf(editor).nodes.a).toBe(a);
    expect(documentOf(editor).nodes.t).toBe(t);
    expect(documentOf(editor).nodes.b).toMatchObject({ fills: [{ paint: FRESH }] });
  });

  it('writes the places of a style or variable, which lose that binding only', () => {
    const editor = setup();
    step(editor, replace(ids, brand, FRESH));
    expect(documentOf(editor).nodes.a).toMatchObject({
      fills: [{ paint: FRESH }],
      stroke: { color: RED },
    });
    expect(bindingsOf(editor, 'a')).toEqual({ stroke: ink, opacity: { variable: 'see' } });
    step(editor, replace(ids, ink, GREEN));
    expect(bindingsOf(editor, 'a')).toEqual({ opacity: { variable: 'see' } });
    expect([bindingsOf(editor, 't'), bindingsOf(editor, 'd')]).toEqual([undefined, undefined]);
    expect(documentOf(editor).nodes.t).toMatchObject({
      runs: [{ color: GREEN }, { color: GREEN }],
    });
    execute(editor, { type: 'undo' });
    expect(bindingsOf(editor, 't')).toEqual({ text: ink });
  });

  it('keeps the binding with the bound value itself', () => {
    const editor = setup();
    nothing(editor, replace(ids, brand, RED));
    nothing(editor, replace(['t'], ink, RED));
    expect(bindingsOf(editor, 'a')).toMatchObject({ fill: brand });
  });

  it('detaches only the mode whose value changed', () => {
    const editor = editorOn(documentWith(page), 't', 'f');
    expect(colours(editor)!.rows).toMatchObject([{ color: RED, uses: 3, ref: ink }]);
    step(editor, replace(['t', 'f'], ink, BLUE));
    expect(bindingsOf(editor, 't')).toBeUndefined();
    expect(bindingsOf(editor, 'd')).toEqual({ fill: ink });
    expect(colours(editor)!.rows).toEqual([
      { color: BLUE, uses: 2, first: first('t', { text: 0 }) },
      { color: BLUE, uses: 1, first: first('d', { fill: 0 }), ref: ink },
    ]);
  });
});

describe('V153-A05 replaceColor in a gesture (C3)', () => {
  const page = {
    a: rect(RED),
    b: rect(BLUE),
    t: text([run('one', RED), run('two', BLUE)]),
    c: rect(RED, { bindings: { fill: ink } }),
  };
  const ids = ['a', 'b', 't', 'c'];

  it('is refused by `update`', () => {
    const editor = editorOn(documentWith(page), ...ids);
    const gesture = editor.beginGesture()!;
    expect(gesture.update(replace(ids, RED, GREEN) as never)).toEqual({
      ...{ ok: false, code: 'editor.invalid-command', path: '/type' },
    });
    gesture.cancel();
  });

  it.each([
    ['a colour', RED],
    ['a bound row', ink],
  ])('from %s, `replace` leaves what the last one alone gives, in one step', (_name, from) => {
    const expected = editorOn(documentWith(page), ...ids);
    execute(expected, replace(ids, from, FRESH));
    const editor = editorOn(documentWith(page), ...ids);
    const before = documentOf(editor);
    const gesture = editor.beginGesture()!;
    // The second one is another row's colour, which joins the two on the way.
    for (const to of [GREEN, BLUE, FRESH]) {
      expect(gesture.replace([replace(ids, from, to) as never]).ok).toBe(true);
      expect(at(editor, first('c', { fill: 0 }))!.color).toEqual(from === ink ? to : RED);
    }
    gesture.commit();
    expect(serializeDocument(documentOf(editor))).toBe(serializeDocument(documentOf(expected)));
    expect(depth(editor)).toBe(1);
    expect(bindingsOf(editor, 'c')).toEqual(from === ink ? undefined : { fill: ink });
    execute(editor, { type: 'undo' });
    expect(serializeDocument(documentOf(editor))).toBe(serializeDocument(before));
    expect(bindingsOf(editor, 'c')).toEqual({ fill: ink });
  });

  it('is put back by a cancel', () => {
    const editor = editorOn(documentWith(page), ...ids);
    const before = documentOf(editor);
    const gesture = editor.beginGesture()!;
    gesture.replace([replace(ids, RED, GREEN) as never]);
    expect(colours(editor)!.rows[0]!.color).toEqual(GREEN);
    gesture.cancel();
    expect(documentOf(editor)).toEqual(before);
    expect(depth(editor)).toBe(0);
  });
});
