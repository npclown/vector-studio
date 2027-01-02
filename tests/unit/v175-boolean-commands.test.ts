import type {
  BooleanNode,
  DocumentV8,
  Fill,
  Gradient,
  NodeV8,
  PathNodeV8,
  Stroke,
} from '@vector-studio/model';
import { validateDocument } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { adoptionOwner, dropAdoption } from '../../packages/editor-core/src/adopt.js';
import { pasteTargetOf } from '../../packages/editor-core/src/clipboard.js';
import { apply, localTransform, multiply } from '../../packages/editor-core/src/geometry.js';
import {
  canCombine,
  type DocumentCommand,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { documentTree, spaceOf } from '../../packages/editor-core/src/tree.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { documentOf, fails, instance, ok, oneStep, symbol } from '../support/v122-nested.js';
import {
  after,
  bool,
  box,
  close,
  corners,
  edit,
  failure,
  fill,
  pathSpec,
  shadow,
  stroke,
} from '../support/v129-documents.js';
import { drawing, editorOn, equalPathOf, expectFresh, near } from '../support/v129-oracle.js';
import { open } from '../support/v131-random.js';
import {
  ellipse,
  group,
  line,
  loose,
  readPage,
  sourcesDocument,
  text,
} from '../support/v175-documents.js';

// V-175 U1 (docs/plans/viz-v175-boolean-sources-contract.md): making a boolean of lines and groups
// (A06), and every command on them (A07).

type Spec = Parameters<typeof loose>[0][string];
const B = box(0, 0, 100, 100);
const combine = (document: DocumentV8, ids: readonly string[]) =>
  edit(document, { type: 'booleanNodes', ids, op: 'union' });
const made = (document: DocumentV8, ids: readonly string[]) => {
  const result = combine(document, ids);
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  const made = Object.values(result.document.nodes).find(({ id }) => !(id in document.nodes))!;
  return made as BooleanNode;
};
const gradient: Gradient = {
  kind: 'linear',
  transform: [0.8, 0.1, -0.2, 0.7, 0.05, 0.1],
  stops: [
    { offset: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
    { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
  ],
  spread: 'pad',
};

/** The ends of `paint` on the page, for a node whose sides of 0 count as 1. */
function ends(document: DocumentV8, node: NodeV8, paint: unknown) {
  const { width, height } = node.frame;
  const { matrix } = spaceOf(documentTree(document), node.parent);
  const unit = [width || 1, 0, 0, height || 1, 0, 0] as const;
  const all = [
    localTransform(node.frame, node.rotation),
    unit,
    (paint as Gradient).transform,
  ].reduce((a, b) => multiply(a, b), matrix);
  return [apply(all, 0, 0), apply(all, 1, 0), apply(all, 0, 1)];
}

describe('V175-A06 what can be combined (E1, L1)', () => {
  const document = sourcesDocument({
    r: B,
    e: ellipse(B),
    p: pathSpec(B),
    l: line(B),
    bare: line(B, { stroke: null }),
    g: group(B, { g1: ellipse(B), g2: group(B, { g3: line(B), g4: bool({ g5: B }, B) }) }),
    hid: group(B, { h1: { ...B, visible: false } }),
    words: group(B, { w1: B, w2: group(B, { w3: text(B) }) }),
    framed: group(B, { f1: { type: 'frame', ...B, children: {} } }),
    hiddenText: group(B, { t1: B, t2: { ...text(B), visible: false } }),
    off: line(B, { visible: false }),
    offGroup: group(B, { o1: B }, { visible: false }),
    t: text(B),
    f: { type: 'frame', ...B, children: { inF: B } },
    b1: bool({ x: B, y: line(B) }, B),
    s: symbol({ z: B }, B),
    i: instance('s', B),
    m: {
      type: 'maskGroup',
      ...B,
      children: { ms: pathSpec(B), m1: line(B), m2: group(B, { m3: B }) },
    },
  });
  const fit = ['r', 'e', 'p', 'l', 'bare', 'g', 'hid', 'b1'];
  const unfit = ['words', 'framed', 'hiddenText', 'off', 'offGroup', 't', 'f', 's', 'i', 'm'];

  it('takes each fitting pair, and the predicate says so', () => {
    for (const a of fit) {
      for (const b of fit) {
        if (a === b) continue;
        expect(combine(document, [a, b]).ok, `${a} ${b}`).toBe(true);
        expect(canCombine(document, [a, b]), `${a} ${b}`).toBe(true);
      }
    }
    expect(combine(document, ['m1', 'm2']).ok).toBe(true);
    expect(canCombine(document, ['m1', 'm2'])).toBe(true);
  });

  it('counts a custom node as one with an outline in the predicate', () => {
    const none = { type: 'custom', customType: 'no.outline', data: {}, ...B };
    const other = sourcesDocument({ r: B, c: none });
    expect(canCombine(other, ['r', 'c'])).toBe(true);
    expect(failure(edit(other, { type: 'booleanNodes', ids: ['r', 'c'], op: 'union' }))[0]).toBe(
      'editor.boolean-unsupported',
    );
  });

  it('refuses the others, and the predicate says so', () => {
    for (const other of unfit) {
      for (const ids of [
        ['r', other],
        [other, 'l', 'g'],
      ]) {
        expect(failure(combine(document, ids)), ids.join()).toEqual([
          'editor.boolean-unsupported',
          undefined,
        ]);
        expect(canCombine(document, ids), ids.join()).toBe(false);
      }
    }
    for (const ids of [['r'], [], ['r', 'r'], ['r', 'nope'], ['r', 'g1'], ['ms', 'm1']]) {
      expect(combine(document, ids).ok, ids.join()).toBe(false);
      expect(canCombine(document, ids), ids.join()).toBe(false);
    }
  });
});

describe('V175-A06 the style of a new boolean (P1)', () => {
  const red = { fills: [fill(1)], stroke: stroke(3) };

  it('comes from a shape at the bottom as before, with its bindings', () => {
    const node = made(
      sourcesDocument({ a: { ...B, ...red, opacity: 0.5, effects: [shadow()] }, l: line(B) }),
      ['a', 'l'],
    );
    expect(node).toMatchObject({ ...red, opacity: 0.5, effects: [shadow()], blendMode: 'normal' });
  });

  it('takes the strokes of a line that draw as fills, and no stroke', () => {
    const [low, high] = [
      { r: 1, g: 0, b: 0, a: 0.5 },
      { r: 0, g: 1, b: 0, a: 1 },
    ];
    const document = sourcesDocument({
      l: line(B, {
        stroke: stroke(4, { color: low }),
        moreStrokes: [stroke(0), stroke(2, { color: high })],
        opacity: 0.25,
        effects: [shadow()],
        blendMode: 'multiply',
      }),
      r: { ...B, ...red },
    });
    const node = made(document, ['l', 'r']);
    const own = (paint: object) => ({ paint, visible: true, opacity: 1, blendMode: 'normal' });
    expect(node.fills).toEqual([own(low), own(high)]);
    expect(node.stroke).toBeNull();
    expect(node).not.toHaveProperty('moreStrokes');
    // The rest is the bottom input's.
    expect(node).toMatchObject({ opacity: 0.25, effects: [shadow()], blendMode: 'multiply' });
  });

  it('keeps the page pixels of a gradient from a line, a level line and a turned group', () => {
    const painted = { stroke: stroke(4, { color: gradient }) };
    for (const [name, spec, donor] of [
      ['a turned line', line(box(20, 30, 50, 40), { ...painted, rotation: 0.4 }), 'x'],
      ['a level line', line(box(20, 30, 50, 0), { ...painted, points: [0, 0, 1, 0] }), 'x'],
      ['an upright line', line(box(20, 30, 0, 50), { ...painted, points: [0, 0, 0, 1] }), 'x'],
      [
        'a line in turned groups',
        group(
          box(10, 10, 100, 60),
          {
            in: group(
              box(20, 5, 80, 50),
              { d: line(box(0, 0, 80, 50), painted) },
              { rotation: 0.5 },
            ),
          },
          { rotation: 0.3 },
        ),
        'd',
      ],
      [
        'a shape in a turned group',
        group(
          box(10, 10, 100, 60),
          { d: { ...box(0, 0, 100, 60), rotation: 0.2, fills: [fill(0, { paint: gradient })] } },
          { rotation: 0.3 },
        ),
        'd',
      ],
      [
        'a flat boolean',
        bool(
          { l: line(box(0, 0, 60, 0), painted), k: line(box(50, 0, 60, 0), painted) },
          { ...box(20, 50, 110, 0), op: 'union', fills: [fill(0, { paint: gradient })] },
        ),
        'x',
      ],
      [
        'a level path in a group',
        group(box(20, 30, 50, 0), {
          d: { ...pathSpec(), ...box(0, 0, 50, 0), fills: [fill(0, { paint: gradient })] },
        }),
        'd',
      ],
    ] as [string, Spec, string][]) {
      const document = sourcesDocument({ x: spec, r: { ...box(60, 60, 90, 90), ...red } });
      const result = after(document, { type: 'booleanNodes', ids: ['x', 'r'], op: 'union' });
      const node = result.nodes.n1 as BooleanNode;
      const from = document.nodes[donor]! as { fills?: readonly Fill[]; stroke: Stroke | null };
      const paint = from.fills?.[0]?.paint ?? from.stroke!.color;
      near(
        ends(result, node, node.fills[0]!.paint),
        ends(document, document.nodes[donor]!, paint),
        1e-9,
        name,
      );
    }
  });

  it('keeps the page pixels of a gradient when the new boolean is flat too', () => {
    const level = (x: number) =>
      line(box(x, 30, 50, 0), { points: [0, 0, 1, 0], stroke: stroke(4, { color: gradient }) });
    const document = sourcesDocument({ x: level(20), y: level(90) });
    const result = after(document, { type: 'booleanNodes', ids: ['x', 'y'], op: 'union' });
    const node = result.nodes.n1 as BooleanNode;
    expect(node.frame).toEqual(box(20, 30, 120, 0).frame);
    const x = document.nodes.x as { stroke: Stroke } & NodeV8;
    near(ends(result, node, node.fills[0]!.paint), ends(document, x, x.stroke.color), 1e-9);
  });

  it('keeps the gradient of a flat boolean of level paths as before V-175', () => {
    const paint = { fills: [fill(0, { paint: gradient })] };
    const path = (x: number) => ({ ...pathSpec(), ...box(x, 0, 60, 0), ...paint });
    const flat = bool(
      { a: path(0), b: path(50) },
      { ...box(20, 50, 110, 0), op: 'union', ...paint },
    );
    const document = sourcesDocument({ x: flat, r: { ...box(0, 40, 90, 90), ...red } });
    const result = after(document, { type: 'booleanNodes', ids: ['x', 'r'], op: 'union' });
    expect((result.nodes.n1 as BooleanNode).fills[0]!.paint).toEqual(gradient);
  });

  it('passes over a custom node without an outline in a group', () => {
    const none = { type: 'custom', customType: 'no.outline', data: {}, fills: [fill(0.5)] };
    const document = sourcesDocument({
      g: group(box(0, 0, 50, 50), { c: { ...none, ...box(0, 0, 50, 50) } }),
      r: { ...box(20, 20, 90, 90), ...red },
    });
    const result = after(document, { type: 'booleanNodes', ids: ['g', 'r'], op: 'union' });
    expect((result.nodes.n1 as BooleanNode).fills).toMatchObject(red.fills);
  });

  it('comes from the lowest visible shape or drawn line, through groups', () => {
    const green = { fills: [fill(0.25)] };
    const at = (page: Record<string, Spec>) => made(sourcesDocument(page), Object.keys(page)).fills;
    const top = { ...B, ...red };
    // A line without a stroke, a hidden shape, a hidden group and an empty line give nothing.
    expect(at({ l: line(B, { stroke: null }), r: top })).toEqual(red.fills);
    expect(at({ l: line(B, { stroke: stroke(0) }), r: top })).toEqual(red.fills);
    expect(
      at({
        g: group(B, {
          h: { ...B, ...green, visible: false },
          hg: group(B, { hx: { ...B, ...green } }, { visible: false }),
          s: { ...B, ...red },
        }),
        r: { ...B, ...green },
      }),
    ).toEqual(red.fills);
    // Bottom first and depth first.
    expect(
      at({
        g: group(B, { g2: group(B, { s: top }), u: { ...B, ...green } }),
        r: { ...B, ...green },
      }),
    ).toEqual(red.fills);
    // A boolean gives its own, and not its sources'.
    expect(
      at({
        g: group(B, { b: bool({ in: { ...B, ...green } }, { ...B, ...red }) }),
        r: { ...B, ...green },
      }),
    ).toEqual(red.fills);
    // A shape without a fill is one.
    expect(at({ a: { ...B, fills: [] }, r: top })).toEqual([]);
  });

  it('is light grey without a stroke when nothing gives paint', () => {
    const page = { l: line(B, { stroke: null }), g: group(B, { h: { ...B, visible: false } }) };
    const node = made(sourcesDocument(page), ['l', 'g']);
    expect(node.fills).toEqual([
      {
        paint: { r: 0.85, g: 0.85, b: 0.85, a: 1 },
        visible: true,
        opacity: 1,
        blendMode: 'normal',
      },
    ]);
    expect(node.stroke).toBeNull();
  });

  it('turns the blend mode of a group into normal, and keeps another', () => {
    const at = (blendMode: string) =>
      made(sourcesDocument({ g: group(B, { a: B }, { blendMode, opacity: 0.5 }), r: B }), [
        'g',
        'r',
      ]);
    expect(at('passThrough')).toMatchObject({ blendMode: 'normal', opacity: 0.5 });
    expect(at('multiply').blendMode).toBe('multiply');
  });

  it('takes the bindings of paints from a shape alone', () => {
    const editor = editorOn(
      sourcesDocument({
        l: line(B),
        g: group(box(0, 200, 100, 100), { a: { ...B, ...red } }),
        r: B,
        q: { ...B, ...red },
      }),
    );
    ok(editor, { type: 'createVariable', name: 'Width', kind: 'number', value: 7 } as never);
    ok(editor, { type: 'createVariable', name: 'Faint', kind: 'number', value: 0.5 } as never);
    const [width, faint] = documentOf(editor).variables!.items.map(({ id }) => ({ variable: id }));
    for (const id of ['l', 'a', 'q']) {
      ok(editor, { type: 'bindProperty', ids: [id], key: 'strokeWidth', ref: width! } as never);
    }
    for (const id of ['l', 'g', 'q']) {
      ok(editor, { type: 'bindProperty', ids: [id], key: 'opacity', ref: faint! } as never);
    }
    const bound = documentOf(editor);
    expect(bound.nodes.l!.bindings).toEqual({ strokeWidth: width, opacity: faint });
    // A line gives its place's binding and not the one of its width.
    expect(made(bound, ['l', 'r']).bindings).toEqual({ opacity: faint });
    // The shape in the group gives the paints with theirs, and the group the rest.
    expect(made(bound, ['g', 'r']).bindings).toEqual({ strokeWidth: width, opacity: faint });
    // The bottom shape as before.
    expect(made(bound, ['r', 'q'])).not.toHaveProperty('bindings');
    const alone = after(bound, { type: 'reorderNodes', ids: ['q'], op: 'back' });
    expect(made(alone, ['q', 'r']).bindings).toEqual(bound.nodes.q!.bindings);
  });
});

/** A boolean with a line and a group in a group, beside layers of every kind. */
const SCENE = () =>
  sourcesDocument({
    b1: bool(
      {
        r: box(0, 0, 200, 120),
        l: line(box(10, 10, 100, 50)),
        g: group(box(20, 30, 160, 80), {
          e: ellipse(box(0, 0, 60, 60)),
          g2: group(box(80, 20, 80, 60), {
            p: pathSpec(box(0, 0, 50, 60)),
            k: line(box(40, 10, 40, 30)),
          }),
        }),
      },
      { ...box(50, 50, 200, 120), fills: [fill(1)], rotation: 0.3 },
    ),
    t: text(box(400, 0, 20, 20)),
    w: group(box(400, 100, 20, 20), { wt: text(box(0, 0, 20, 20)) }),
    ok: group(box(400, 200, 50, 50), { o1: box(0, 0, 50, 50), o2: line(box(0, 0, 20, 20)) }),
    s: symbol({ c: box(0, 0, 9, 9) }, box(500, 0, 20, 20)),
  });

describe('V175-A07 membership at any depth (E2)', () => {
  const document = SCENE();
  const shape = (parent: string, type: string, more: object = {}) =>
    ({ type, parent, ...box(0, 0, 9, 9), ...more }) as never as DocumentCommand;
  const run = { text: 'a', family: 'Inter', size: 9, color: { r: 0, g: 0, b: 0, a: 1 } };
  const refusals: Record<string, DocumentCommand> = {};
  for (const into of ['b1', 'g', 'g2']) {
    for (const ids of [['t'], ['w'], ['ok', 'w'], ['s']]) {
      refusals[`a move of ${ids.join()} into ${into}`] = {
        type: 'moveNodes',
        ids,
        parent: into,
        index: 0,
      };
    }
    refusals[`a drop of a text in ${into}`] = {
      type: 'moveNodes',
      ...{ ids: ['t'], parent: into, index: 0, order: 'index' },
    };
    refusals[`a frame made in ${into}`] = shape(into, 'createFrame');
    refusals[`a text made in ${into}`] = shape(into, 'createText', { runs: [run] });
    refusals[`an instance made in ${into}`] = shape(into, 'createInstance', { symbol: 's' });
  }
  for (const ids of [['r', 'l'], ['g'], ['e'], ['p', 'k']]) {
    for (const kind of ['frame', 'maskGroup'] as const) {
      refusals[`a ${kind} of ${ids.join()}`] = { type: 'groupNodes', ids, kind };
    }
    refusals[`a component of ${ids.join()}`] = { type: 'createSymbol', ids };
    refusals[`auto layout around ${ids.join()}`] = { type: 'addAutoLayout', ids };
  }

  it.each(Object.entries(refusals))('refuses %s', (_, command) => {
    const editor = open(document);
    const before = documentOf(editor);
    const result = editor.execute(command);
    const answer = result.ok ? ['ok'] : [result.code, result.path];
    expect(documentOf(editor)).toBe(before);
    // A mask of no path is refused for that first, as outside a boolean.
    if (!(
      'kind' in command &&
      command.kind === 'maskGroup' &&
      answer[0] !== 'editor.invalid-parent'
    )) {
      expect(answer).toEqual(['editor.invalid-parent', '/parent']);
    }
  });

  it('refuses a replacing paste of a layer that holds another type, at its entry', () => {
    const editor = editorOn(document);
    for (const source of ['t', 'w']) {
      ok(editor, { type: 'copy', ids: [source] });
      for (const target of ['l', 'e', 'k']) {
        fails(
          editor,
          { type: 'pasteReplace', ids: ['o1', target] },
          'editor.invalid-parent',
          '/ids/1',
        );
      }
    }
    ok(editor, { type: 'copy', ids: ['ok'] });
    const [copy] = oneStep(editor, { type: 'pasteReplace', ids: ['k'] });
    expect(documentOf(editor).nodes[copy!]).toMatchObject({ type: 'group', parent: 'g2' });
  });

  it('takes a move and a create of each source type at any depth', () => {
    for (const parent of ['b1', 'g', 'g2']) {
      const moved = after(document, { type: 'moveNodes', ids: ['ok'], parent, index: 0 });
      expect(moved.nodes.ok!.parent).toBe(parent);
      after(document, shape(parent, 'createEllipse'));
      const drawnLine = { type: 'createLine', start: { x: 0, y: 0 }, end: { x: 9, y: 5 }, parent };
      const made = after(document, drawnLine as never);
      expect(made.nodes.n1).toMatchObject({ type: 'line', parent });
    }
  });

  it('refuses a fragment whose boolean holds another type', () => {
    const editor = editorOn(document);
    ok(editor, { type: 'copy', ids: ['b1'] });
    const held = editor.query({ type: 'clipboard' })!;
    expect(editor.execute({ type: 'paste', text: held }).ok).toBe(true);
    const [marker, body] = held.split(/\n(.*)/su) as [string, string];
    const fragment = JSON.parse(body) as { nodes: Record<string, { type: string }> };
    const key = Object.keys(fragment.nodes).find((id) => fragment.nodes[id]!.type === 'ellipse')!;
    const { id, name, parent, frame, rotation, constraints, opacity, visible, effects, blendMode } =
      fragment.nodes[key] as never;
    const { runs, sizing, align, letterSpacing, lineHeight } = document.nodes.t as never;
    fragment.nodes[key] = {
      ...{ id, name, parent, frame, rotation, constraints, opacity, visible, effects, blendMode },
      ...{ type: 'text', runs, sizing, align, letterSpacing, lineHeight },
    };
    const answer = editor.execute({
      type: 'paste',
      text: `${marker}\n${JSON.stringify(fragment)}`,
    });
    expect(answer.ok ? null : answer.code).toBe('document.invalid-field');
    expect(answer.ok ? null : answer.path).toContain('/children/');
  });

  it('writes fragments that the reader before this revision refuses (S4)', () => {
    // V129-S1, the rule of that reader: these types as children of a boolean.
    const before = ['rectangle', 'ellipse', 'path', 'custom', 'boolean'];
    const refusals = (id: string) => {
      const editor = editorOn(document);
      ok(editor, { type: 'copy', ids: [id] });
      const { nodes } = JSON.parse(editor.query({ type: 'clipboard' })!.split(/\n(.*)/su)[1]!) as {
        nodes: Record<string, { type: string; children?: string[] }>;
      };
      return Object.values(nodes)
        .filter(({ type }) => type === 'boolean')
        .flatMap(({ children }) => children!.map((child) => nodes[child]!.type))
        .filter((type) => !before.includes(type));
    };
    expect(refusals('b1')).toContain('group');
  });
});

describe('V175-A07 grouping in a boolean (E2) and its parent (E3, E4)', () => {
  it('groups and ungroups its sources as elsewhere, and the picture follows', () => {
    const editor = editorOn(SCENE());
    const held = drawing(editor);
    for (const ids of [
      ['r', 'l'],
      ['p', 'k'],
    ]) {
      const [id] = oneStep(editor, { type: 'groupNodes', ids, kind: 'group' });
      expectFresh(editor, held, `group ${ids.join()}`);
      oneStep(editor, { type: 'ungroupNodes', id: id! });
      expectFresh(editor, held, `ungroup ${ids.join()}`);
    }
    oneStep(editor, { type: 'ungroupNodes', id: 'g' });
    expectFresh(editor, held, 'ungroup g');
    expect((documentOf(editor).nodes.b1 as BooleanNode).children).toEqual(['r', 'l', 'e', 'g2']);
  });

  it('leaves the picture of a union when its sources are grouped', () => {
    const document = after(SCENE(), { type: 'setNodeProps', id: 'b1', props: { op: 'union' } });
    const one = after(document, { type: 'groupNodes', ids: ['r', 'l', 'g'], kind: 'group' });
    close(corners(one, 'b1'), corners(document, 'b1'), 1e-9);
  });

  it('never chooses a boolean or a node in one as the parent', () => {
    const document = SCENE();
    const inside = { x: 150, y: 110 };
    for (const scope of ['b1', 'g', 'g2']) {
      expect(adoptionOwner(document, 'page-1', scope, inside), scope).toBe('page-1');
      const context = { ids: () => 'x', activePage: 'page-1', scope };
      expect(pasteTargetOf(document, context), scope).toBe('page-1');
    }
    const editor = editorOn(document);
    ok(editor, { type: 'setScope', id: 'g2' });
    ok(editor, { type: 'setTool', tool: 'rectangle' });
    const at = (kind: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number) =>
      editor.execute({
        type: 'input',
        event: {
          ...{ kind, point: { x, y } },
          modifiers: { shift: false, alt: false, meta: false, ctrl: false },
        },
      });
    const before = new Set(Object.keys(document.nodes));
    at('pointerdown', 120, 100);
    at('pointermove', 150, 130);
    at('pointerup', 160, 140);
    const drawnNode = Object.values(documentOf(editor).nodes).find(({ id }) => !before.has(id))!;
    expect(drawnNode).toMatchObject({ type: 'rectangle', parent: 'page-1' });
    // A layer dragged by the pointer does not fall into one either.
    const dropped = dropAdoption(document, 'page-1', 'g2', ['ok'], inside);
    expect(dropped).toEqual([]);
    // One dragged inside its open scope stays there.
    expect(dropAdoption(document, 'page-1', 'g2', ['k'], { x: 900, y: 900 })).toEqual([]);
  });

  it('edits a line and a group there as elsewhere', () => {
    const editor = editorOn(SCENE());
    const held = drawing(editor);
    const commands: DocumentCommand[] = [
      { type: 'setStyle', ids: ['k'], style: { stroke: { width: 14 } } } as never,
      { type: 'setNodeProps', id: 'l', props: { endArrow: 'triangle' } } as never,
      { type: 'setFrames', frames: [{ id: 'g', ...box(0, 0, 80, 40) }] },
      { type: 'rotateNodes', ids: ['g2'], angle: 1 },
      { type: 'flipNodes', ids: ['g'], axis: 'horizontal' },
      { type: 'scaleNodes', ids: ['g'], factor: 1.5 },
      { type: 'duplicateNodes', ids: ['g2'] },
      { type: 'setLayerState', ids: ['e'], visible: false },
    ];
    for (const command of commands) {
      oneStep(editor, command);
      expectFresh(editor, held, command.type);
    }
  });

  it('goes with its last child, and the boolean with its last source', () => {
    const document = sourcesDocument({
      b1: bool({ g: group(B, { g2: group(B, { a: B }) }) }, B),
      r: B,
    });
    const gone = after(document, { type: 'deleteNodes', ids: ['a'] });
    expect(Object.keys(gone.nodes)).toEqual(['r']);
    const kept = after(SCENE(), { type: 'deleteNodes', ids: ['p', 'k'] });
    expect(kept.nodes.g2).toBeUndefined();
    expect(kept.nodes.g).toBeDefined();
  });

  it('gives each source back on release as it is stored', () => {
    const document = sourcesDocument({
      r: B,
      l: line(box(5, 5, 50, 30), { opacity: 0.5, startArrow: 'circle' }),
      g: group(
        box(50, 50, 40, 40),
        { a: ellipse(box(0, 0, 40, 40)) },
        { rotation: 0.4, opacity: 0.5 },
      ),
    });
    const combined = after(document, {
      type: 'booleanNodes',
      ids: ['r', 'l', 'g'],
      op: 'subtract',
    });
    const released = after(combined, { type: 'ungroupNodes', id: 'n1' });
    expect(released.pages).toEqual(document.pages);
    near(released.nodes, document.nodes, 1e-9);
  });

  it('flattens to the path it draws', () => {
    const page = readPage();
    const placed = ({ path, frame, rotation }: PathNodeV8) => {
      const unit = [frame.width, 0, 0, frame.height, 0, 0] as const;
      const matrix = multiply(localTransform(frame, rotation), unit);
      return path.points.flatMap((x, i) => {
        if (i % 2 === 1) return [];
        const p = apply(matrix, x, path.points[i + 1]!);
        return [p.x, p.y];
      });
    };
    let count = 0;
    for (const node of Object.values(page.nodes)) {
      if (node.type !== 'boolean') continue;
      const flat = after(page, { type: 'flattenNodes', ids: [node.id] }).nodes[node.id]!;
      const equal = equalPathOf(node, (id) => page.nodes[id])!;
      expect(flat).toMatchObject({ type: 'path', parent: node.parent });
      expect((flat as PathNodeV8).path.verbs).toEqual(equal.path.verbs);
      close(placed(flat as PathNodeV8), placed(equal), 1e-9);
      count += 1;
    }
    expect(count).toBeGreaterThan(12);
  });
});

describe('V175-A07 oracle (3) over random commands', () => {
  const ALSO = () =>
    sourcesDocument({
      ...Object.fromEntries(
        [0, 1].map((at) => [
          `b${at}`,
          bool(
            {
              [`r${at}`]: box(0, 0, 120, 90),
              [`l${at}`]: line(box(10, 10, 80, 40), {
                stroke: stroke(6, at === 1 ? { dash: { pattern: [12, 8], phase: 0 } } : {}),
              }),
              [`g${at}`]: group(box(20, 20, 90, 60), {
                [`e${at}`]: ellipse(box(0, 0, 40, 40)),
                [`h${at}`]: group(box(40, 10, 50, 50), {
                  [`k${at}`]: line(box(0, 0, 50, 50), { endArrow: 'triangle', stroke: stroke(3) }),
                }),
              }),
            },
            {
              ...box(200 * at, 0, 120, 90),
              ...{ op: at === 0 ? 'subtract' : 'exclude', fills: [fill(1)], rotation: 0.2 * at },
            },
          ),
        ]),
      ),
      free: group(box(0, 200, 60, 60), { f1: line(box(0, 0, 60, 60)), f2: box(0, 0, 30, 30) }),
      t: text(box(200, 200, 20, 20)),
      s: symbol(
        {
          bs: bool(
            {
              sr: box(0, 0, 80, 60),
              sg: group(box(10, 10, 50, 40), { sl: line(box(0, 0, 50, 40)) }),
            },
            { ...box(5, 5, 80, 60), fills: [fill(1)] },
          ),
        },
        box(300, 200, 100, 80),
      ),
      i1: instance('s', box(450, 200, 100, 80)),
      i2: instance('s', box(600, 200, 180, 90)),
    });

  function command(
    editor: Editor,
    rand: () => number,
  ): DocumentCommand | { type: 'undo' | 'redo' } {
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
    const { nodes } = documentOf(editor);
    const all = Object.values(nodes);
    const inside = all.filter((node) =>
      ['boolean', 'group'].includes(nodes[node.parent]?.type ?? ''),
    );
    const target = pick(rand() < 0.75 && inside.length > 0 ? inside : all);
    const { id, frame } = target;
    const by = () => Math.round((rand() - 0.5) * 50);
    const size = () => Math.round(5 + rand() * 80);
    const holders = all.filter(({ type }) => ['boolean', 'group', 'frame'].includes(type));
    const siblings = all.filter(({ parent }) => parent === target.parent).map((node) => node.id);
    const lines = all.filter(({ type }) => type === 'line');
    const made: (() => DocumentCommand | { type: 'undo' | 'redo' })[] = [
      () => ({ type: 'nudgeNodes', ids: [id], dx: by(), dy: by() }),
      () => ({
        type: 'setFrames',
        frames: [{ id, frame: { ...frame, width: size(), height: size() } }],
      }),
      () => ({ type: 'rotateNodes', ids: [id], angle: rand() }),
      () => ({ type: 'flipNodes', ids: [id], axis: pick(['horizontal', 'vertical']) }),
      () => ({ type: 'scaleNodes', ids: [id], factor: pick([0.5, 1.5]) }),
      () => ({ type: 'setLayerState', ids: [id], visible: !target.visible }),
      () =>
        ({
          type: 'setStyle',
          ids: [pick(lines)?.id ?? id],
          style: { stroke: { width: pick([0, 2, 9]) } },
        }) as never,
      () =>
        ({
          type: 'setNodeProps',
          id: pick(lines)?.id ?? id,
          props: { endArrow: pick(['none', 'line', 'diamond']) },
        }) as never,
      () => ({ type: 'moveNodes', ids: [id], parent: pick(holders)?.id ?? 'page-1', index: 0 }),
      () => ({ type: 'moveNodes', ids: [id], parent: 'page-1', index: 0 }),
      () => ({ type: 'groupNodes', ids: siblings.slice(0, 2), kind: 'group' }),
      () => ({ type: 'groupNodes', ids: [id], kind: 'group' }),
      () => ({ type: 'ungroupNodes', id }),
      () => ({
        type: 'booleanNodes',
        ids: siblings.slice(0, 3),
        op: pick(['union', 'subtract', 'intersect', 'exclude']),
      }),
      () =>
        all.length < 50
          ? { type: 'duplicateNodes', ids: [id] }
          : { type: 'deleteNodes', ids: [id] },
      () => ({ type: 'deleteNodes', ids: [id] }),
      () => ({ type: 'undo' }),
      () => ({ type: 'redo' }),
    ];
    return pick(made)();
  }

  it.each([1, 2, 3, 4])('over 500 commands, part %i', { timeout: 120_000 }, (part) => {
    const rand = mulberry32(0x7175 * part);
    let editor = editorOn(ALSO());
    let held = drawing(editor);
    let [passed, lines, groups] = [0, 0, 0];
    for (let step = 0; step < 500; step += 1) {
      if (step % 50 === 0) {
        editor = editorOn(ALSO());
        held = drawing(editor);
      }
      const next = command(editor, rand);
      const at = `${part}/${step} ${JSON.stringify(next)}`;
      passed += editor.execute(next).ok ? 1 : 0;
      const document = documentOf(editor);
      const read = validateDocument(JSON.parse(JSON.stringify(document)));
      expect(read.ok ? null : `${read.code} ${read.path}`, at).toBeNull();
      expectFresh(editor, held, at);
      const { nodes } = document;
      const within = (node: NodeV8 | undefined): boolean =>
        node !== undefined &&
        (nodes[node.parent]?.type === 'boolean' || within(nodes[node.parent]));
      const sources = Object.values(nodes).filter(within);
      lines += sources.some(({ type }) => type === 'line') ? 1 : 0;
      groups += sources.some(({ type }) => type === 'group') ? 1 : 0;
    }
    expect(passed).toBeGreaterThan(300);
    expect(lines).toBeGreaterThan(300);
    expect(groups).toBeGreaterThan(300);
  });
});
