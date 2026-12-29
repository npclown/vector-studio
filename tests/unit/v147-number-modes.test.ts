import { describe, expect, it } from 'vitest';
import type { Editor, Modifiers, PagePoint } from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import {
  autoLayout,
  box,
  frame,
  rect,
  sizing,
  text,
  type Box,
  type Loose,
} from '../support/v78-layout-documents.js';
import {
  NUMBER_KEYS,
  PADDINGS,
  TOKENS,
  bind,
  bound,
  boxOf,
  check,
  comfy,
  doc,
  editorOf,
  group,
  nodeOf,
  numberOf,
  ok,
  once,
  plain,
  refsOf,
  sizeOf,
  sizesIn,
  step,
  variables,
  type NumberKey,
} from '../support/v147-numbers.js';
import { pathSpec } from '../support/v129-documents.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U1: V147-A03, bound
// sizes and spacing in frames of another mode, in resized frames, in gestures and copies.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const black = { r: 0, g: 0, b: 0, a: 1 };
const at = (horizontal: string, vertical = 'start') => ({ constraints: { horizontal, vertical } });

/** A text of size 10 bound to `type`: 10 wide and high for two letters, 20 in Comfortable. */
const words = (id: string, parent: string, x: number, y: number, extra = {}) =>
  text(id, parent, box(x, y, 10, 10), 'ab', {
    runs: [{ text: 'ab', family: 'Inter', size: 10, color: black }],
    ...bound({ fontSize: 'type' }),
    ...extra,
  });

const COMPACT = { side: 40, space: 4, type: 10 };
const COMFY = { side: 80, space: 16, type: 20 };
const valueOf = (target: Editor, id: string, key: NumberKey): number => {
  const node = nodeOf(target, id);
  if (key === 'gap') return node.autoLayout!.gap;
  if (key === 'fontSize') return sizesIn(target, id)[0]!;
  if (key === 'width' || key === 'height') return node.frame[key];
  return node.autoLayout!.padding[PADDINGS.indexOf(key)]!;
};
const variableOf = (key: NumberKey): keyof typeof COMFY =>
  key === 'fontSize' ? 'type' : key === 'width' || key === 'height' ? 'side' : 'space';

/** Layer `n` bound by `key`, 40 by 40 or as its content makes it, with its content. */
function holder(key: NumberKey, parent: string, x = 0): Loose[] {
  const refs = bound({ [key]: variableOf(key) });
  if (key === 'fontSize') return [words('n', parent, x, 0)];
  if (key === 'width' || key === 'height') return [rect('n', parent, box(x, 0, 40, 40), refs)];
  const layout =
    key === 'gap'
      ? { gap: 4 }
      : {
          padding: PADDINGS.map((side) => (side === key ? 4 : 0)) as [
            number,
            number,
            number,
            number,
          ],
        };
  const size =
    key === 'gap' || key === 'paddingLeft' || key === 'paddingRight' ? [24, 10] : [20, 14];
  const first = key === 'paddingLeft' ? [4, 0] : key === 'paddingTop' ? [0, 4] : [0, 0];
  return [
    frame('n', parent, box(x, 0, size[0]!, size[1]!), ['n1', 'n2'], {
      autoLayout: autoLayout(layout),
      layoutSizing: sizing('hug', 'hug'),
      ...refs,
    }),
    rect('n1', 'n', box(first[0]!, first[1]!, 10, 10)),
    rect('n2', 'n', box(first[0]! + (key === 'gap' ? 14 : 10), first[1]!, 10, 10)),
  ];
}

/** Two rows, Compact `f` at 0 with `n` and a rectangle, Comfortable `g` at 300 with one. */
function rows(key: NumberKey): Loose[] {
  const [n, ...content] = holder(key, 'f') as [Loose, ...Loose[]];
  const { width } = n.frame as Box;
  return [
    frame('f', 'p1', box(0, 0, 200, 100), ['n', 'fr'], { autoLayout: autoLayout() }),
    n,
    ...content,
    rect('fr', 'f', box(width, 0, 120, 30)),
    frame('g', 'p1', box(300, 0, 200, 100), ['gr'], { autoLayout: autoLayout(), ...comfy }),
    rect('gr', 'g', box(0, 0, 120, 30)),
  ];
}

const studio = (nodes: readonly Loose[], tables: object = TOKENS) => {
  const target = editorOf(nodes, tables, { adoptIntoFrames: true });
  ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  ok(target, { type: 'setSnapping', enabled: false });
  return target;
};
function drag(target: Editor, points: readonly PagePoint[], modifiers = none): void {
  const send = (kind: 'pointerdown' | 'pointermove' | 'pointerup', point: PagePoint) => {
    ok(target, { type: 'input', event: { kind, point, modifiers } });
  };
  send('pointerdown', points[0]!);
  points.slice(1).forEach((point) => send('pointermove', point));
  send('pointerup', points.at(-1)!);
}
const gestureOf = (target: Editor) => internalsOf(target).gesture;
/** Commits the open gesture as one undo step, back to `start`. */
const commits = (target: Editor, start: object) => {
  gestureOf(target).commit();
  check(target, 'commit');
  const after = doc(target);
  ok(target, { type: 'undo' });
  expect(doc(target)).toEqual(start);
  ok(target, { type: 'redo' });
  expect(doc(target)).toEqual(after);
};
const move = (id: string, parent: string, index = 0) => ({
  type: 'moveNodes' as const,
  ids: [id],
  parent,
  index,
  order: 'index' as const,
});
const resize = (target: Editor, id: string, width: number, height?: number) => {
  const { frame: old } = nodeOf(target, id);
  return {
    type: 'setFrames' as const,
    frames: [{ id, frame: { ...old, width, height: height ?? old.height } }],
  };
};

describe('V147-A03 a layer that moves to another mode (E2)', () => {
  it.each(NUMBER_KEYS)('%s: in the layer list and back', (key) => {
    const target = editorOf(rows(key));
    const before = plain(doc(target));
    step(target, move('n', 'g'));
    expect(valueOf(target, 'n', key)).toBe(COMFY[variableOf(key)]);
    expect(refsOf(target, 'n')).toEqual([key]);
    expect(boxOf(target, 'gr')[0]).toBe(sizeOf(target, 'n')[0]);
    expect(boxOf(target, 'fr')[0]).toBe(0);
    step(target, move('n', 'f'));
    expect(plain(doc(target))).toEqual(before);
    expect(refsOf(target, 'n')).toEqual([key]);
  });

  it.each(NUMBER_KEYS)('%s: by a drag in several moves, and back', (key) => {
    const target = studio(rows(key));
    const before = plain(doc(target));
    ok(target, { type: 'setSelection', ids: ['n'] });
    once(target, () =>
      drag(target, [
        { x: 5, y: 5 },
        { x: 150, y: 40 },
        { x: 303, y: 5 },
        { x: 302, y: 6 },
        { x: 301, y: 5 },
      ]),
    );
    expect(nodeOf(target, 'g').children).toEqual(['n', 'gr']);
    expect(valueOf(target, 'n', key)).toBe(COMFY[variableOf(key)]);
    expect(refsOf(target, 'n')).toEqual([key]);
    expect(boxOf(target, 'gr')[0]).toBe(sizeOf(target, 'n')[0]);
    // By the middle of what it shows, clear of the handles.
    const [x, y, width, height] =
      'n1' in doc(target).nodes ? boxOf(target, 'n1') : [0, 0, ...sizeOf(target, 'n')];
    const grip = { x: x! + width! / 2, y: y! + height! / 2 };
    drag(target, [{ x: 300 + grip.x, y: grip.y }, { x: 150, y: 60 }, grip]);
    expect(plain(doc(target))).toEqual(before);
    expect(refsOf(target, 'n')).toEqual([key]);
  });

  it.each(NUMBER_KEYS)('%s: when the frame around it changes its mode', (key) => {
    const target = editorOf(rows(key));
    const before = plain(doc(target));
    step(target, { type: 'setNodeVariableMode', ids: ['f'], mode: 'comfy' });
    expect(valueOf(target, 'n', key)).toBe(COMFY[variableOf(key)]);
    expect(boxOf(target, 'fr')[0]).toBe(sizeOf(target, 'n')[0]);
    step(target, { type: 'setNodeVariableMode', ids: ['f'], mode: null });
    expect(plain(doc(target))).toEqual(before);
    expect(valueOf(target, 'n', key)).toBe(COMPACT[variableOf(key)]);
    expect(refsOf(target, 'n')).toEqual([key]);
  });

  it('lands in the slot under the pointer, whatever its new size', () => {
    const nodes = [
      rect('n', 'p1', box(0, 200, 40, 40), bound({ width: 'side' })),
      frame('g', 'p1', box(300, 0, 200, 100), ['a', 'b'], { autoLayout: autoLayout(), ...comfy }),
      rect('a', 'g', box(0, 0, 50, 30)),
      rect('b', 'g', box(50, 0, 50, 30)),
    ];
    // The centre of the 40 wide layer is 5 left of that of `a`; an 80 wide one would be past it.
    const target = studio(nodes);
    ok(target, { type: 'setSelection', ids: ['n'] });
    drag(target, [
      { x: 20, y: 220 },
      { x: 200, y: 100 },
      { x: 320, y: 20 },
    ]);
    expect(nodeOf(target, 'g').children).toEqual(['n', 'a', 'b']);
    expect(['n', 'a', 'b'].map((id) => boxOf(target, id)[0])).toEqual([0, 80, 130]);
  });
});

describe('V147-A03 a bound size in a resized frame (S3)', () => {
  /** Plain frame `f` 100 by 100 with bound `n` and the same layer without a binding. */
  const pair = (constraint: string, rotation = 0, extra: Record<string, unknown> = {}) => [
    frame('f', 'p1', box(0, 0, 100, 100), ['n', 'm'], extra),
    rect('n', 'f', box(10, 10, 40, 40), {
      rotation,
      ...at(constraint, constraint),
      ...bound({ width: 'side' }),
    }),
    rect('m', 'f', box(10, 50, 40, 40), { rotation, ...at(constraint, constraint) }),
  ];

  it.each(['startEnd', 'scale'])('%s stretches only the free axis', (constraint) => {
    const target = editorOf(pair(constraint));
    step(target, resize(target, 'f', 200, 200));
    const free = constraint === 'scale' ? 80 : 140;
    expect(boxOf(target, 'n')).toEqual([10, constraint === 'scale' ? 20 : 10, 40, free]);
    expect(sizeOf(target, 'm')).toEqual([free, free]);
    expect(refsOf(target, 'n')).toEqual(['width']);
    expect(nodeOf(target, 'n').constraints).toEqual(at(constraint, constraint).constraints);
  });

  it.each([Math.PI / 2, Math.PI / 6])('a layer turned by %f keeps both sizes', (rotation) => {
    for (const constraint of ['startEnd', 'scale']) {
      const target = editorOf(pair(constraint, rotation));
      step(target, resize(target, 'f', 200, 150));
      expect(boxOf(target, 'n')).toEqual([10, 10, 40, 40]);
      expect(sizeOf(target, 'm')).not.toEqual([40, 40]);
      expect(refsOf(target, 'n')).toEqual(['width']);
    }
    const half = editorOf(pair('startEnd', Math.PI));
    ok(half, resize(half, 'f', 200, 200));
    expect(sizeOf(half, 'n')[0]).toBe(40);
    expect(sizeOf(half, 'n')[1]).toBeCloseTo(140, 9);
  });

  it.each([
    ['group', {}],
    ['maskGroup', { type: 'maskGroup' }],
    ['boolean', { type: 'boolean', op: 'union' }],
  ])('a %s with a bound layer does not stretch, one without does', (_type, extra) => {
    // The first child of a mask group is a path.
    const inner = (id: string, y: number, refs: Record<string, unknown>) => {
      const { cornerRadii: _radii, ...second } = rect(`${id}2`, id, box(0, 0, 20, 30));
      void _radii;
      return [
        group(id, 'f', box(10, y, 40, 30), [`${id}2`, `${id}1`], { ...at('startEnd'), ...extra }),
        rect(`${id}1`, id, box(0, 0, 40, 30), refs),
        { ...second, ...pathSpec() } as Loose,
      ];
    };
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 100, 100), ['n', 'm'], {}),
      ...inner('n', 10, bound({ width: 'side' })),
      ...inner('m', 50, {}),
    ]);
    step(target, resize(target, 'f', 200));
    expect(['n', 'n1', 'n2', 'm', 'm1'].map((id) => sizeOf(target, id)[0])).toEqual([
      40, 40, 20, 140, 140,
    ]);
    expect(refsOf(target, 'n1')).toEqual(['width']);
    // By hand, the group scales it and the binding ends (E4).
    step(target, resize(target, 'n', 80));
    expect(sizeOf(target, 'n1')[0]).toBe(80);
    expect(refsOf(target, 'n1')).toEqual([]);
  });

  it('a text keeps a bound font size under `scale`, and widens under `startEnd`', () => {
    const target = editorOf(
      [
        frame('f', 'p1', box(0, 0, 100, 100), ['n', 'm', 'w'], {}),
        words('n', 'f', 0, 0, at('scale', 'scale')),
        { ...words('m', 'f', 0, 20, at('scale', 'scale')), bindings: undefined } as Loose,
        words('w', 'f', 0, 50, {
          ...at('startEnd'),
          sizing: 'autoHeight',
          frame: box(0, 50, 50, 10),
        }),
      ].map((node) => JSON.parse(JSON.stringify(node)) as Loose),
    );
    step(target, resize(target, 'f', 200, 200));
    expect(sizesIn(target, 'n')).toEqual([10]);
    expect(sizesIn(target, 'm')).toEqual([20]);
    expect(sizeOf(target, 'w')[0]).toBe(150);
    expect([refsOf(target, 'n'), refsOf(target, 'w')]).toEqual([['fontSize'], ['fontSize']]);
  });

  it('a frame with a bound width carries its content along at a mode switch and back', () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 40, 100), ['n', 'm', 't'], bound({ width: 'side' })),
      rect('n', 'f', box(0, 0, 40, 10), { ...at('scale'), ...bound({ width: 'side' }) }),
      rect('m', 'f', box(0, 20, 40, 10), at('startEnd')),
      words('t', 'f', 0, 40, at('scale', 'scale')),
    ]);
    const before = plain(doc(target));
    step(target, { type: 'setVariableMode', id: 'comfy' });
    expect(['f', 'n', 'm'].map((id) => sizeOf(target, id)[0])).toEqual([80, 80, 80]);
    expect(sizesIn(target, 't')).toEqual([20]);
    step(target, { type: 'setVariableMode', id: 'compact' });
    expect(plain(doc(target))).toEqual(before);
    expect(['f', 'n', 't'].flatMap((id) => refsOf(target, id))).toEqual([
      'width',
      'width',
      'fontSize',
    ]);
  });

  it('the text style of a text that scales with its frame ends (V39-E4)', () => {
    const target = editorOf([
      frame('f', 'p1', box(0, 0, 40, 100), ['t'], bound({ width: 'side' })),
      { ...words('t', 'f', 0, 40, at('scale', 'scale')) },
    ]);
    const style = { family: 'Inter', size: 10, letterSpacing: 0, lineHeight: 1 };
    const [id] = ok(target, { type: 'createTextStyle', name: 'Body', style });
    ok(target, { type: 'bindProperty', ids: ['t'], key: 'textStyle', ref: { style: id } });
    expect(refsOf(target, 't')).toEqual(['textStyle']);
    step(target, { type: 'setVariableMode', id: 'comfy' });
    expect(refsOf(target, 't')).toEqual([]);
    expect(refsOf(target, 'f')).toEqual(['width']);
  });

  it('an absolute child and the content of a frame that fills keep it too', () => {
    const wide = { ...at('startEnd'), ...bound({ width: 'side' }) };
    const target = editorOf([
      frame('o', 'p1', box(0, 0, 100, 100), ['p', 'n', 'm'], { autoLayout: autoLayout() }),
      frame('p', 'o', box(0, 0, 100, 40), ['pn', 'pm'], { layoutSizing: sizing('fill', 'fixed') }),
      rect('pn', 'p', box(0, 0, 40, 10), wide),
      rect('pm', 'p', box(0, 20, 40, 10), at('startEnd')),
      rect('n', 'o', box(0, 50, 40, 10), { ...wide, layoutPosition: 'absolute' }),
      rect('m', 'o', box(0, 70, 40, 10), { ...at('startEnd'), layoutPosition: 'absolute' }),
    ]);
    step(target, resize(target, 'o', 200));
    const widths = () => ['p', 'pn', 'pm', 'n', 'm'].map((id) => sizeOf(target, id)[0]);
    expect(widths()).toEqual([200, 40, 140, 40, 140]);
    step(target, { type: 'setVariableMode', id: 'comfy' });
    expect(widths()).toEqual([200, 80, 140, 80, 140]);
    expect([refsOf(target, 'pn'), refsOf(target, 'n')]).toEqual([['width'], ['width']]);
  });
});

describe('V147-A03 what ends a binding (E4)', () => {
  const layer = (key: NumberKey): Loose[] => holder(key, 'p1');
  const set = (patch: object) => ({ type: 'setLayout', ids: ['n'], autoLayout: patch });
  it.each<[string, NumberKey, object]>([
    ['the gap', 'gap', set({ gap: 5 })],
    ['a padding', 'paddingLeft', set({ padding: [0, 0, 0, 9] })],
    ['the end of the auto layout', 'gap', { type: 'setLayout', ids: ['n'], autoLayout: null }],
    [
      'the end of the auto layout',
      'paddingTop',
      { type: 'setLayout', ids: ['n'], autoLayout: null },
    ],
    ['a size', 'width', { type: 'setFrames', frames: [{ id: 'n', frame: box(0, 0, 41, 40) }] }],
    ['a size', 'height', { type: 'setFrames', frames: [{ id: 'n', frame: box(0, 0, 40, 41) }] }],
    ['the scale command', 'width', { type: 'scaleNodes', ids: ['n'], factor: 2 }],
    [
      'a part of the text',
      'fontSize',
      { type: 'setTextStyle', id: 'n', start: 0, end: 1, style: { size: 11 } },
    ],
    ['a size limit', 'width', { type: 'setLayout', ids: ['n'], layoutLimits: { maxWidth: 60 } }],
  ])('%s (%s)', (_what, key, command) => {
    const target = editorOf(layer(key));
    const { layoutLimits, ...rest } = command as { layoutLimits?: object };
    const given = layoutLimits === undefined ? rest : { ...rest, layoutLimits };
    const result = target.execute(given as never);
    if (!result.ok) throw new Error(`${result.code} ${result.path ?? ''}`);
    check(target, 'edit');
    expect(refsOf(target, 'n')).toEqual([]);
    const after = doc(target);
    ok(target, { type: 'setVariableMode', id: 'comfy' });
    expect(doc(target).nodes).toEqual(after.nodes);
    ok(target, { type: 'undo' });
    ok(target, { type: 'undo' });
    expect(refsOf(target, 'n')).toEqual([key]);
  });

  it('an axis that fills or hugs', () => {
    const nodes = [
      frame('o', 'p1', box(0, 0, 200, 100), ['n', 'h'], { autoLayout: autoLayout() }),
      rect('n', 'o', box(0, 0, 40, 40), bound({ width: 'side', height: 'side' })),
      frame('h', 'o', box(40, 0, 40, 40), [], {
        autoLayout: autoLayout(),
        ...bound({ width: 'side', height: 'side' }),
      }),
    ];
    const target = editorOf(nodes);
    step(target, { type: 'setLayout', ids: ['n'], layoutSizing: { horizontal: 'fill' } });
    expect(refsOf(target, 'n')).toEqual(['height']);
    step(target, { type: 'setLayout', ids: ['h'], layoutSizing: { vertical: 'hug' } });
    expect(refsOf(target, 'h')).toEqual(['width']);
    // Binding makes the axis fixed again.
    step(target, bind(['n', 'h'], 'width', 'side'));
    step(target, bind(['n', 'h'], 'height', 'side'));
    expect([sizeOf(target, 'n'), sizeOf(target, 'h')]).toEqual([
      [40, 40],
      [40, 40],
    ]);
    expect([refsOf(target, 'n'), refsOf(target, 'h')]).toEqual([
      ['width', 'height'],
      ['width', 'height'],
    ]);
  });

  it('a new component keeps its gap and padding, and drops its size', () => {
    const target = editorOf([
      frame('n', 'p1', box(0, 0, 40, 40), [], {
        autoLayout: autoLayout({ gap: 4 }),
        ...bound({ gap: 'space', width: 'side' }),
      }),
    ]);
    step(target, { type: 'createSymbol', ids: ['n'] });
    expect(nodeOf(target, 'n').type).toBe('symbol');
    expect(refsOf(target, 'n')).toEqual(['gap']);
    const two = editorOf([
      rect('n', 'p1', box(0, 0, 40, 40), bound({ width: 'side' })),
      rect('m', 'p1', box(20, 0, 40, 40)),
    ]);
    const [id] = step(two, { type: 'booleanNodes', ids: ['n', 'm'], op: 'union' });
    expect(refsOf(two, id!)).toEqual([]);
    expect(refsOf(two, 'n')).toEqual(['width']);
  });
});

describe('V147-A03 gestures', () => {
  it('a handle detaches at each update; cancel brings the binding back', () => {
    const target = studio([rect('n', 'p1', box(0, 0, 40, 40), bound({ width: 'side' }))]);
    const before = doc(target);
    const gesture = gestureOf(target);
    gesture.begin();
    for (const width of [50, 60]) {
      expect(gesture.update(resize(target, 'n', width)).ok).toBe(true);
      check(target, 'resize');
      expect(refsOf(target, 'n')).toEqual([]);
    }
    gesture.cancel();
    expect(doc(target)).toBe(before);
    ok(target, { type: 'setSelection', ids: ['n'] });
    ok(target, { type: 'setTool', tool: 'scale' });
    const send = (kind: string, x: number, y: number) =>
      ok(target, { type: 'input', event: { kind, point: { x, y }, modifiers: none } });
    send('pointerdown', 40, 40);
    send('pointermove', 60, 60);
    expect(refsOf(target, 'n')).toEqual([]);
    expect(sizeOf(target, 'n')[0]).toBeGreaterThan(40);
    target.execute({ type: 'input', event: { kind: 'pointercancel' } } as never);
    if (refsOf(target, 'n').length === 0) gesture.cancel();
    expect(doc(target)).toBe(before);
  });

  const scaled = () =>
    [
      frame('l', 'p1', box(0, 0, 200, 200), ['f'], {}),
      frame('f', 'l', box(0, 0, 40, 100), ['m', 'x', 't'], bound({ width: 'side' })),
      rect('m', 'f', box(5, 20, 10, 10), at('startEnd')),
      rect('x', 'f', box(5, 40, 10, 10), at('scale')),
      { ...words('t', 'f', 0, 60, at('scale', 'scale')), bindings: undefined },
      frame('d', 'p1', box(300, 0, 200, 200), [], comfy),
    ].map((node) => JSON.parse(JSON.stringify(node)) as Loose);
  const tiny = variables([numberOf('side', 40, 1), numberOf('type', 10, 20)]);

  it('updates that take a frame there and back do not add up', () => {
    for (const tables of [TOKENS, tiny]) {
      const target = editorOf(scaled(), tables);
      const start = doc(target);
      const before = plain(start);
      const gesture = gestureOf(target);
      const update = (command: object) => {
        expect(gesture.update(command as never).ok).toBe(true);
        check(target, 'update');
      };
      const single = editorOf(scaled(), tables);
      ok(single, move('f', 'd'));
      const there = plain(doc(single));
      gesture.begin();
      update(move('f', 'd'));
      expect(plain(doc(target))).toEqual(there);
      update(move('f', 'l'));
      expect(plain(doc(target))).toEqual(before);
      update(move('f', 'd'));
      update(move('f', 'd'));
      expect(plain(doc(target))).toEqual(there);
      commits(target, start);
      expect(plain(doc(target))).toEqual(there);
      expect(refsOf(target, 'f')).toEqual(['width']);
    }
  });

  it('nor do updates of the mode, of the variable and of the binding', () => {
    const target = editorOf(scaled(), tiny);
    const gesture = gestureOf(target);
    const mode = (value: string | null) => ({
      type: 'setNodeVariableMode',
      ids: ['l'],
      mode: value,
    });
    const value = (compact: number) => ({
      type: 'updateVariable',
      id: 'side',
      values: { compact },
    });
    const before = plain(doc(target));
    gesture.begin();
    for (const command of [mode('comfy'), mode(null), value(2), value(300), value(40)]) {
      expect(gesture.update(command as never).ok).toBe(true);
      check(target, 'update');
    }
    expect(plain(doc(target))).toEqual(before);
    for (const id of ['type', 'side']) {
      expect(gesture.update(bind(['f'], 'width', id) as never).ok).toBe(true);
    }
    expect(plain(doc(target))).toEqual(before);
    gesture.cancel();
    expect(plain(doc(target))).toEqual(before);
  });

  const mode = (value: string | null) =>
    ({ type: 'setNodeVariableMode', ids: ['f'], mode: value }) as const;
  const active = (id: string) => ({ type: 'setVariableMode', id }) as const;
  const value = (id: string, compact: number) =>
    ({ type: 'updateVariable', id, values: { compact } }) as const;

  it.each([
    ['the mode', [value('side', 50), mode('comfy')], 80, ['width', 'height']],
    ['the mode there and back', [value('side', 50), mode('comfy'), mode(null)], 50, null],
    ['the variable gone', [value('side', 50), { type: 'removeVariable', id: 'side' }], 50, []],
    ['the other axis bound', [value('side', 50), bind(['f'], 'width', 'space')], 4, null],
    [
      'the binding ended, then the mode',
      [active('comfy'), bind(['f'], 'width', null), active('compact')],
      80,
      ['height'],
    ],
  ])('a variable, then %s: sizes and bindings stay', (_name, commands, width, refs) => {
    const target = editorOf(
      [
        frame('f', 'p1', box(0, 0, 40, 40), ['c', 'u'], bound({ width: 'side', height: 'side' })),
        rect('c', 'f', box(0, 0, 40, 10), bound({ width: 'side', cornerRadius: 'side' })),
        rect('u', 'f', box(5, 20, 30, 10), at('startEnd')),
      ].map((node) => (node.id === 'c' ? { ...node, cornerRadii: [40, 40, 40, 40] } : node)),
    );
    const single = editorOf(
      JSON.parse(JSON.stringify(Object.values(doc(target).nodes))) as Loose[],
    );
    const gesture = gestureOf(target);
    gesture.begin();
    for (const command of commands) {
      expect(gesture.update(command as never).ok).toBe(true);
      check(target, 'update');
      ok(single, command);
    }
    gesture.commit();
    expect(doc(target)).toEqual(doc(single));
    expect(sizeOf(target, 'f')[0]).toBe(width);
    expect(sizeOf(target, 'u')[0]).toBe(Math.max(0, width - 10));
    expect(refsOf(target, 'f')).toEqual(refs ?? ['width', 'height']);
  });

  it('a bound absolute child of a frame in a bound frame: updates do not add up', () => {
    const target = editorOf(
      [
        frame('u', 'p1', box(0, 0, 40, 40), ['o'], bound({ width: 'side' })),
        frame('o', 'u', box(0, 0, 40, 40), ['x'], { autoLayout: autoLayout(), ...at('startEnd') }),
        rect('x', 'o', box(30, 0, 10, 5), {
          ...at('end'),
          layoutPosition: 'absolute',
          ...bound({ height: 'low' }),
        }),
      ],
      variables([numberOf('side', 40, 80), numberOf('low', 5, 6)]),
    );
    const gesture = gestureOf(target);
    gesture.begin();
    for (const [id, x] of [
      ['comfy', 70],
      ['comfy', 70],
      ['compact', 30],
      ['comfy', 70],
    ] as const) {
      expect(gesture.update(active(id)).ok).toBe(true);
      expect(boxOf(target, 'x')[0]).toBe(x);
    }
    for (const side of [90, 1, 40]) gesture.update(value('side', side));
    gesture.update(active('compact'));
    expect(boxOf(target, 'x')).toEqual([30, 0, 10, 5]);
    expect(refsOf(target, 'x')).toEqual(['height']);
    gesture.commit();
  });

  /** Three modes: 40, 80, 3 for `a`; 12, 30, 20 for `b`; 40, 3, 40 and 40, 80, 20 for a frame. */
  const THREE = {
    modes: ['compact', 'comfy', 'wide'].map((id) => ({ id, name: id })),
    mode: 'compact',
    items: [
      { ...numberOf('a', 0, 0), values: { compact: 40, comfy: 80, wide: 3 } },
      { ...numberOf('b', 0, 0), values: { compact: 12, comfy: 30, wide: 12 } },
      { ...numberOf('c', 0, 0), values: { compact: 12, comfy: 55, wide: 20 } },
      { ...numberOf('w', 0, 0), values: { compact: 40, comfy: 3, wide: 40 } },
      { ...numberOf('h', 0, 0), values: { compact: 40, comfy: 80, wide: 20 } },
    ],
  };
  const free = { layoutPosition: 'absolute' };
  it.each<[string, Loose[], string[]]>([
    [
      'a bound frame in another, the inner one sized first',
      [
        frame('o', 'p1', box(0, 0, 40, 100), ['i'], bound({ width: 'w' })),
        frame('i', 'o', box(0, 0, 40, 40), ['r'], { ...at('startEnd'), ...bound({ height: 'h' }) }),
        rect('r', 'i', box(5, 5, 30, 30), at('startEnd', 'startEnd')),
      ],
      ['wide', 'comfy', 'compact'],
    ],
    [
      'a layer in a bound absolute frame whose gap changed alone',
      [
        frame('o', 'p1', box(0, 0, 12, 40), ['i'], {
          autoLayout: autoLayout({ direction: 'vertical', gap: 12, padding: [0, 0, 0, 40] }),
          ...bound({ width: 'b', gap: 'b', paddingLeft: 'a' }),
        }),
        frame('i', 'o', box(43, 2, 78, 12), ['r'], {
          ...free,
          ...at('start', 'center'),
          ...bound({ height: 'b' }),
        }),
        frame('r', 'i', box(42, 39, 12, 63), [], {
          autoLayout: autoLayout({ direction: 'vertical', gap: 40 }),
          ...at('start', 'center'),
          ...bound({ gap: 'a', width: 'b' }),
        }),
      ],
      ['comfy', 'compact', 'wide', 'comfy'],
    ],
    [
      'a stretched absolute text with a bound font size',
      [
        frame('o', 'p1', box(0, 0, 12, 50), ['i'], {
          autoLayout: autoLayout(),
          ...bound({ width: 'c' }),
        }),
        text('i', 'o', box(0, 0, 18, 12), 'abc', {
          runs: [{ text: 'abc', family: 'Inter', size: 12, color: black }],
          ...free,
          ...at('startEnd'),
          ...bound({ fontSize: 'c' }),
        }),
      ],
      ['comfy', 'wide'],
    ],
    [
      'a frame that fills its width and has a bound height',
      [
        frame('o', 'p1', box(0, 0, 100, 100), ['i'], {
          autoLayout: autoLayout({ direction: 'vertical', padding: [0, 0, 0, 40] }),
          ...bound({ paddingLeft: 'a' }),
        }),
        frame('i', 'o', box(40, 0, 60, 40), [], {
          layoutSizing: sizing('fill', 'fixed'),
          ...bound({ height: 'a' }),
        }),
      ],
      ['wide', 'comfy'],
    ],
  ])('%s: several updates are one', (_name, nodes, modes) => {
    const [many, once] = [modes, modes.slice(-1)].map((list) => {
      const target = editorOf(nodes, THREE);
      const gesture = gestureOf(target);
      gesture.begin();
      for (const id of list) expect(gesture.update(active(id)).ok).toBe(true);
      gesture.commit();
      return doc(target);
    });
    expect(many).toEqual(once);
  });

  it('a mode that changes paints alone leaves what the gesture edited inside', () => {
    const dim = { opacity: 0.5, ...bound({ opacity: 'dim' }) };
    const target = editorOf(
      [
        frame('o', 'p1', box(0, 0, 200, 200), ['f'], dim),
        frame('f', 'o', box(0, 0, 100, 100), ['r', 'a'], {
          autoLayout: autoLayout({ direction: 'vertical' }),
          ...at('scale', 'end'),
          ...dim,
        }),
        rect('r', 'f', box(0, 0, 20, 20)),
        frame('a', 'f', box(50, 40, 40, 40), ['k'], {
          ...free,
          ...at('startEnd', 'scale'),
          ...dim,
        }),
        rect('k', 'a', box(20, 10, 10, 10), { ...at('end'), ...dim }),
      ],
      variables([numberOf('dim', 0.5, 1)]),
    );
    const gesture = gestureOf(target);
    gesture.begin();
    gesture.update({ type: 'setFrames', frames: [{ id: 'f', frame: box(0, 0, 129, 63) }] });
    gesture.update({ type: 'setFrames', frames: [{ id: 'k', frame: box(30, 8, 13, 7) }] });
    const edited = ['f', 'a', 'k'].map((id) => boxOf(target, id));
    gesture.update({ type: 'setNodeVariableMode', ids: ['o'], mode: 'comfy' });
    expect(nodeOf(target, 'k').opacity).toBe(1);
    expect(['f', 'a', 'k'].map((id) => boxOf(target, id))).toEqual(edited);
    gesture.commit();
  });

  it('an update of a paint leaves what the gesture edited inside', () => {
    const target = editorOf(
      [
        frame('o', 'p1', box(0, 0, 10, 20), ['i'], { autoLayout: autoLayout() }),
        group('i', 'o', box(2, 0, 43, 15), ['r'], {
          ...free,
          ...at('startEnd'),
          opacity: 0.5,
          ...bound({ opacity: 'dim' }),
        }),
        rect('r', 'i', box(0, 0, 43, 15)),
      ],
      variables([numberOf('dim', 0.5, 1)]),
    );
    const gesture = gestureOf(target);
    gesture.begin();
    gesture.update(resize(target, 'o', 15));
    gesture.update({ type: 'setFrames', frames: [{ id: 'r', frame: box(28, 0, 36, 15) }] });
    const edited = boxOf(target, 'r');
    gesture.update(value('dim', 0.7));
    expect(nodeOf(target, 'i').opacity).toBe(0.7);
    expect(boxOf(target, 'r')).toEqual(edited);
    gesture.commit();
  });

  it('a frame of another mode with absolute children: two updates are one', () => {
    const nodes = [
      frame('f', 'p1', box(0, 0, 40, 100), ['r', 'badge', 'fit'], {
        autoLayout: autoLayout(),
        ...bound({ width: 'side' }),
      }),
      rect('r', 'f', box(0, 0, 10, 10)),
      rect('badge', 'f', box(30, 0, 10, 10), { ...at('end'), layoutPosition: 'absolute' }),
      rect('fit', 'f', box(5, 50, 30, 10), { ...at('startEnd'), layoutPosition: 'absolute' }),
    ];
    const mode = (value: string | null) =>
      ({ type: 'setNodeVariableMode', ids: ['f'], mode: value }) as const;
    const target = editorOf(nodes);
    const before = plain(doc(target));
    const single = editorOf(nodes);
    ok(single, mode('comfy'));
    expect(boxOf(single, 'badge')).toEqual([70, 0, 10, 10]);
    expect(boxOf(single, 'fit')).toEqual([5, 50, 70, 10]);
    const gesture = gestureOf(target);
    gesture.begin();
    gesture.update(mode('comfy'));
    gesture.update(mode('comfy'));
    expect(plain(doc(target))).toEqual(plain(doc(single)));
    gesture.update(mode(null));
    gesture.update(mode('comfy'));
    expect(plain(doc(target))).toEqual(plain(doc(single)));
    gesture.update(mode(null));
    const back = plain(doc(target)) as Record<string, object>;
    expect(back).toEqual(before);
    gesture.commit();
  });

  it('a layer the layout puts back takes the values of the mode it is in now', () => {
    const fills = { layoutSizing: sizing('fill', 'fixed') };
    const row = (gap: number, refs = {}) => ({
      autoLayout: autoLayout({ gap }),
      layoutSizing: sizing('hug', 'hug'),
      ...refs,
    });
    // `a` fills the frame it is dragged into, and its absolute children follow its width.
    const target = editorOf([
      frame('l', 'p1', box(0, 0, 100, 100), ['a'], { autoLayout: autoLayout() }),
      frame('d', 'p1', box(0, 200, 200, 100), [], { autoLayout: autoLayout(), ...comfy }),
      frame('e', 'p1', box(0, 400, 300, 100), [], { autoLayout: autoLayout() }),
      frame('a', 'l', box(0, 0, 100, 90), ['k', 'x'], { autoLayout: autoLayout(), ...fills }),
      words('x', 'a', 90, 0, { ...at('end'), layoutPosition: 'absolute' }),
      frame('k', 'a', box(0, 10, 100, 80), ['h', 'w'], {
        ...at('startEnd'),
        layoutPosition: 'absolute',
      }),
      frame('h', 'k', box(76, 0, 24, 10), ['h1', 'h2'], {
        ...row(4, bound({ gap: 'space' })),
        ...at('end'),
      }),
      rect('h1', 'h', box(0, 0, 10, 10)),
      rect('h2', 'h', box(14, 0, 10, 10)),
      frame('w', 'k', box(0, 20, 40, 40), ['q', 'm'], bound({ width: 'side' })),
      frame('q', 'w', box(0, 0, 30, 10), ['q1'], { ...row(0), ...at('startEnd') }),
      rect('q1', 'q', box(0, 0, 30, 10)),
      rect('m', 'w', box(0, 20, 40, 10), at('startEnd')),
    ]);
    const gesture = gestureOf(target);
    const start = doc(target);
    gesture.begin();
    for (const [parent, width, value] of [
      ['e', 300, COMPACT],
      ['d', 200, COMFY],
      ['e', 300, COMPACT],
      ['l', 100, COMPACT],
      ['d', 200, COMFY],
    ] as const) {
      expect(gesture.update(move('a', parent)).ok).toBe(true);
      check(target, parent);
      expect(sizeOf(target, 'k')[0], parent).toBe(width);
      expect(nodeOf(target, 'h').autoLayout!.gap).toBe(value.space);
      expect(boxOf(target, 'h2')[0]).toBe(10 + value.space);
      expect(sizeOf(target, 'h')[0]).toBe(20 + value.space);
      expect(sizesIn(target, 'x')).toEqual([value.type]);
      expect(sizeOf(target, 'x')).toEqual([value.type, value.type]);
      expect(['w', 'm', 'q'].map((id) => sizeOf(target, id)[0])).toEqual([
        value.side,
        value.side,
        value.side - 10,
      ]);
      expect(['x', 'h', 'w'].flatMap((id) => refsOf(target, id))).toEqual([
        'fontSize',
        'gap',
        'width',
      ]);
    }
    commits(target, start);
    expect(sizeOf(target, 'q')[0]).toBe(70);
  });

  it('a layer the layout puts back keeps a bound fill and a bound font size', () => {
    const red = { r: 1, g: 0, b: 0, a: 1 };
    const blue = { r: 0, g: 0, b: 1, a: 1 };
    const tables = {
      ...TOKENS,
      items: [
        ...TOKENS.items,
        { id: 'ink', name: 'Ink', type: 'color', values: { compact: red, comfy: blue } },
      ],
    };
    // An absolute plain frame, stretched by its row at every update.
    const target = editorOf(
      [
        frame('o', 'p1', box(0, 0, 100, 100), ['k'], { autoLayout: autoLayout() }),
        frame('k', 'o', box(0, 0, 100, 50), ['r', 't', 'h'], {
          ...at('startEnd'),
          layoutPosition: 'absolute',
        }),
        rect('r', 'k', box(0, 0, 10, 10), { fill: red, ...bound({ fill: 'ink' }) }),
        words('t', 'k', 0, 20),
        frame('h', 'k', box(0, 30, 24, 10), ['h1', 'h2'], {
          autoLayout: autoLayout({ gap: 4 }),
          layoutSizing: sizing('hug', 'hug'),
          ...bound({ gap: 'space' }),
        }),
        rect('h1', 'h', box(0, 0, 10, 10)),
        rect('h2', 'h', box(14, 0, 10, 10)),
      ],
      tables,
    );
    const gesture = gestureOf(target);
    const update = (command: object) => {
      expect(gesture.update(command as never).ok).toBe(true);
      check(target, 'update');
    };
    const start = doc(target);
    gesture.begin();
    update({ type: 'setLayout', ids: ['o'], autoLayout: { gap: 1 } });
    update({ ...resize(target, 'o', 200) });
    update({ type: 'setNodeVariableMode', ids: ['o'], mode: 'comfy' });
    update({ ...resize(target, 'o', 300) });
    expect(sizeOf(target, 'k')[0]).toBe(300);
    expect(nodeOf(target, 'r')).toMatchObject({ fills: [{ paint: blue }] });
    expect(sizesIn(target, 't')).toEqual([20]);
    expect(sizeOf(target, 't')).toEqual([20, 20]);
    expect(boxOf(target, 'h2')[0]).toBe(26);
    expect(sizeOf(target, 'h')[0]).toBe(36);
    expect(['r', 't', 'h'].map((id) => refsOf(target, id))).toEqual([
      ['fill'],
      ['fontSize'],
      ['gap'],
    ]);
    commits(target, start);
    expect(['r', 't', 'h'].map((id) => refsOf(target, id))).toEqual([
      ['fill'],
      ['fontSize'],
      ['gap'],
    ]);
  });
});

describe('V147-A03 copies (E6)', () => {
  it.each(NUMBER_KEYS)('%s: an Alt-drag and a paste take the mode they land in', (key) => {
    const target = studio(rows(key));
    ok(target, { type: 'setSelection', ids: ['n'] });
    once(target, () =>
      drag(
        target,
        [
          { x: 5, y: 5 },
          { x: 150, y: 40 },
          { x: 303, y: 5 },
        ],
        { ...none, alt: true },
      ),
    );
    const copy = nodeOf(target, 'g').children!.find((id) => id !== 'gr')!;
    expect(valueOf(target, copy, key)).toBe(COMFY[variableOf(key)]);
    expect(refsOf(target, copy)).toEqual([key]);
    expect(valueOf(target, 'n', key)).toBe(COMPACT[variableOf(key)]);
    ok(target, { type: 'setSelection', ids: ['n'] });
    const [twin] = step(target, { type: 'duplicateNodes', ids: ['n'] });
    expect(valueOf(target, twin!, key)).toBe(COMPACT[variableOf(key)]);
    expect(refsOf(target, twin!)).toEqual([key]);
    ok(target, { type: 'copy', ids: ['n'] });
    ok(target, { type: 'setSelection', ids: ['g'] });
    const [pasted] = step(target, { type: 'paste' });
    expect(nodeOf(target, pasted!).parent).toBe('g');
    expect(valueOf(target, pasted!, key)).toBe(COMFY[variableOf(key)]);
    expect(refsOf(target, pasted!)).toEqual([key]);
  });

  it('a pasted frame with a bound width moves its pinned child', () => {
    const target = editorOf([
      frame('n', 'p1', box(0, 0, 40, 50), ['r', 'badge'], {
        autoLayout: autoLayout(),
        ...bound({ width: 'side' }),
      }),
      rect('r', 'n', box(0, 0, 10, 10)),
      rect('badge', 'n', box(30, 0, 10, 10), { ...at('end'), layoutPosition: 'absolute' }),
      frame('g', 'p1', box(300, 0, 200, 100), [], comfy),
    ]);
    ok(target, { type: 'copy', ids: ['n'] });
    ok(target, { type: 'setSelection', ids: ['g'] });
    const [pasted] = step(target, { type: 'paste' });
    expect(nodeOf(target, pasted!).parent).toBe('g');
    expect(sizeOf(target, pasted!)).toEqual([80, 50]);
    expect(boxOf(target, nodeOf(target, pasted!).children![1]!)).toEqual([70, 0, 10, 10]);
  });

  it.each(NUMBER_KEYS)('%s: another document takes the variable too (V-157)', (key) => {
    const target = editorOf(rows(key));
    ok(target, { type: 'setNodeVariableMode', ids: ['f'], mode: 'comfy' });
    const data = target.execute({ type: 'copy', ids: ['n'] });
    if (!data.ok) throw new Error(data.code);
    const fragment = target.query({ type: 'clipboard' } as never) as unknown;
    const other = editorOf([rect('z', 'p1', box(0, 0, 10, 10))], null);
    const source = typeof fragment === 'string' ? fragment : JSON.stringify(fragment);
    const [pasted] = ok(other, { type: 'paste', text: source });
    // The copy leaves its comfy frame, so it shows the active mode, which came along.
    expect(valueOf(other, pasted!, key)).toBe(COMPACT[variableOf(key)]);
    expect(refsOf(other, pasted!)).toEqual([key]);
  });
});
