import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { CssExport, Editor } from '../../packages/editor-core/src/index.js';
import { createCounterIdSource, createEditor } from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import {
  BLACK,
  box,
  container,
  documentOf,
  frameOf,
  instance,
  layout,
  line,
  rectangle,
  sizing,
  stroke,
  type Nodes,
} from '../support/v160-layers.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), C2 to C4: what
// "Copy as CSS" writes for the three settings (V169-A08). Where a page then puts the elements:
// tests/v160-copy-as-css.

type Values = Readonly<Record<string, unknown>>;
type Read = Readonly<{ css: Record<string, string>; notes: string[] }>;

const editorOf = (nodes: Nodes, more: Values = {}): Editor =>
  createEditor({
    document: documentOf(nodes, more),
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
const answerOf = (editor: Editor, ids: readonly string[]): CssExport =>
  editor.query({ type: 'exportCss', ids })!;

/** The rule of layer `id`; the answer counts its notes. */
function rule(nodes: Nodes, id = 'a', more: Values = {}): Read {
  const answer = answerOf(editorOf(nodes, more), [id]);
  const css: Record<string, string> = {};
  const notes: string[] = [];
  for (const entry of answer.text.split('\n')) {
    const note = /^ {2}\/\* Not in CSS: (.*) \*\/$/u.exec(entry);
    if (note !== null) notes.push(note[1]!);
    const [, property, value] = /^ {2}([a-z-]+): (.*);$/u.exec(entry) ?? [];
    if (property !== undefined) css[property] = value!;
  }
  expect(answer.notes).toBe(notes.length);
  return { css, notes };
}

const BOX = box(0, 0, 200, 100);
const base = { counterAlign: 'baseline' };
const room = { strokesInLayout: true };
const first = { firstOnTop: true };
const inside = (width: number, more: Values = {}) => stroke(width, { align: 'inside', ...more });
const holder = (own: Values, children: Nodes = {}, more: Values = {}): Nodes => ({
  a: frameOf(BOX, Object.keys(children), { ...layout(own), ...more }),
  ...children,
});
const item = (more: Values = {}) => rectangle(box(0, 0, 30, 20), more);
/** Number variable `edge` of 4 and `space` of 6. */
const tables = {
  variables: {
    modes: [{ id: 'm', name: 'M' }],
    mode: 'm',
    items: [
      { id: 'edge', name: 'Edge', type: 'number', values: { m: 4 } },
      { id: 'space', name: 'Space', type: 'number', values: { m: 6 } },
      { id: 'none', name: 'None', type: 'number', values: { m: 0 } },
    ],
  },
};
const to = (variable: string) => ({ variable });

describe('V169-A08 a baseline row (C2)', () => {
  it('with and without wrap', () => {
    const plain = rule(holder(base, { x: item() }));
    expect(plain.css['align-items']).toBe('baseline');
    expect(plain.css).not.toHaveProperty('align-content');
    const wrapped = rule(holder({ ...base, wrap: true }, { x: item() }));
    expect(wrapped.css).toMatchObject({
      'align-items': 'baseline',
      'align-content': 'flex-start',
      'flex-wrap': 'wrap',
    });
    expect([...plain.notes, ...wrapped.notes]).toEqual([]);
    // A column keeps the value and lays out as `start`.
    expect(rule(holder({ ...base, direction: 'vertical' })).css['align-items']).toBe('flex-start');
  });

  it('a child that fills the height does not stand on it', () => {
    const fills = sizing('fixed', 'fill');
    const held = { ...fills, layoutLimits: { maxHeight: 50 } };
    const nodes = holder(base, { x: item(fills), y: item(held), z: item() });
    expect(rule(nodes, 'x').css['align-self']).toBe('stretch');
    expect(rule(nodes, 'y').css).toMatchObject({ height: '100%', 'align-self': 'flex-start' });
    expect(rule(nodes, 'z').css).not.toHaveProperty('align-self');
    // In a row that hugs a fill has no effect, and the layer takes part.
    const hugs = holder(base, { x: item(fills), z: item() }, sizing('fixed', 'hug'));
    expect(rule(hugs, 'x').css).not.toHaveProperty('align-self');
    const start = holder({}, { y: item(held) });
    expect(rule(start, 'y').css).not.toHaveProperty('align-self');
  });

  it('notes a line and a turned layer', () => {
    const nodes = holder(base, {
      l: line(box(0, 0, 30, 0), [0, 0, 1, 0]),
      m: line(box(0, 0, 30, 0), [0, 0, 1, 0], { rotation: 1 }),
      t: item({ rotation: Math.PI }),
      p: item({ rotation: Math.PI, layoutPosition: 'absolute' }),
      h: item({ rotation: Math.PI, visible: false }),
    });
    const turned = 'the baseline of a turned layer (a page keeps the unturned one)';
    expect(rule(nodes, 'l').notes).toContain('the baseline of a line');
    expect(rule(nodes, 'm').notes).toContain('the baseline of a line');
    expect(rule(nodes, 'm').notes).not.toContain(turned);
    expect(rule(nodes, 't').notes).toEqual([turned]);
    expect(rule(nodes, 'p').notes).toEqual([]);
    expect(rule(nodes, 'h').notes).toEqual([]);
  });

  it('notes a nested frame whose line comes from a turned layer or a line', () => {
    const nodes = (x: Nodes[string], y = item()): Nodes => ({
      ...holder(base, { n: frameOf(box(0, 0, 60, 40), ['x', 'y'], layout()), z: item() }),
      ...{ x, y },
    });
    const turn = { rotation: Math.PI };
    expect(rule(nodes(item(turn)), 'n').notes).toEqual([
      'the baseline of a turned layer (a page keeps the unturned one)',
    ]);
    expect(rule(nodes(line(box(0, 0, 30, 0), [0, 0, 1, 0])), 'n').notes).toEqual([
      'the baseline of a line',
    ]);
    // Its second layer gives no line.
    expect(rule(nodes(item(), item(turn)), 'n').notes).toEqual([]);
  });

  it('notes a flipped instance of a component with auto layout', () => {
    const NOTE = 'the baseline of a flipped instance (a page takes that of its content)';
    const nodes = (own: Values, more: Values): Nodes => ({
      ...holder(base, {
        i: instance(box(0, 0, 40, 20), 'c', more),
        n: frameOf(box(0, 0, 60, 40), ['j'], layout()),
        z: item(),
      }),
      j: instance(box(0, 0, 40, 20), 'c', more),
      c: container('symbol', box(300, 0, 40, 20), ['w'], own),
      w: item(),
    });
    for (const flip of [{ flipX: true }, { flipY: true }]) {
      expect(rule(nodes(layout(), flip), 'i').notes).toContain(NOTE);
      expect(rule(nodes(layout(), flip), 'n').notes).toEqual([NOTE]);
      expect(rule(nodes({}, flip), 'i').notes).not.toContain(NOTE);
    }
    expect(rule(nodes(layout(), {}), 'i').notes).toEqual([]);
    expect(rule(nodes(layout(), {}), 'n').notes).toEqual([]);
  });

  it('notes what gives the line inside an instance', () => {
    const nodes = (first: Nodes[string], own: Values = {}): Nodes => ({
      ...holder(base, { i: instance(box(0, 0, 40, 20), 'c'), z: item() }),
      c: container('symbol', box(300, 0, 40, 20), ['w', 'v'], { ...layout(), ...own }),
      w: first,
      v: item(),
    });
    const notes = (...of: Parameters<typeof nodes>) => rule(nodes(...of), 'i').notes;
    expect(notes(item({ rotation: Math.PI }))).toEqual([
      'the baseline of a turned layer (a page keeps the unturned one)',
    ]);
    expect(notes(line(box(0, 0, 30, 0), [0, 0, 1, 0]))).toEqual(['the baseline of a line']);
    const high = rectangle(box(0, 0, 10, 25));
    expect(notes(high)).toEqual([
      'the baseline of content outside its box (a page keeps it at the edge)',
    ]);
    expect(notes(high, { clipContent: false })).toEqual([]);
  });
});

describe('V169-A08 a baseline outside a box that clips (C2)', () => {
  const OUTSIDE = 'the baseline of content outside its box (a page keeps it at the edge)';
  /** A row with holder `n` of height 20, whose first layer is `height` high. */
  const row = (height: number, more: Values = {}, own: Values = {}): Nodes => ({
    ...holder(base, {
      n: frameOf(box(0, 0, 40, 20), ['x', 'y'], { ...layout(own), ...more }),
      z: item(),
    }),
    x: rectangle(box(0, 0, 10, height)),
    y: rectangle(box(10, 0, 10, 30)),
  });

  it('has a note', () => {
    expect(rule(row(20), 'n').notes).toEqual([]);
    expect(rule(row(25), 'n').notes).toEqual([OUTSIDE]);
    expect(rule(row(25, { clipContent: false }), 'n').notes).toEqual([]);
    expect(rule(row(25, { rotation: Math.PI }), 'n').notes).not.toContain(OUTSIDE);
    // As laid out: the baseline of the line is that of the higher layer.
    const line = { ...row(20, {}, base), x: rectangle(box(0, 10, 10, 20)) };
    expect(rule(line, 'n').notes).toEqual([OUTSIDE]);
    const start = { ...row(25), a: frameOf(BOX, ['n', 'z'], layout()) };
    expect(rule(start, 'n').notes).toEqual([]);
  });
});

describe('V169-A08 the lines of an instance (C3)', () => {
  it('are broken in the room of the stroke that it shows', () => {
    const NOTE = 'the height of the line, which the content of this layer raises on a page';
    const notes = (more: Values) => {
      const nodes: Nodes = {
        ...holder(
          { wrap: true },
          {
            i: instance(box(0, 0, 100, 45), 'c', { ...sizing('fixed', 'fill'), ...more }),
            z: rectangle(box(0, 0, 30, 45)),
          },
        ),
        c: container('symbol', box(300, 0, 100, 60), ['p', 'q', 'r'], {
          ...layout({ ...room, wrap: true, gap: 0 }),
          stroke: inside(1),
        }),
        ...{ p: item(), q: item(), r: item() },
      };
      return rule(nodes, 'i').notes;
    };
    // Three layers 30 wide in 98, and in 84.
    expect(notes({})).not.toContain(NOTE);
    expect(notes({ overrides: { c: { stroke: inside(8) } } })).toContain(NOTE);
  });
});

describe('V169-A08 the room of the strokes (C3)', () => {
  const FOLLOWS =
    'the room of the stroke in the padding is a number and does not follow the variable';
  const WIDER = 'the border takes more room than the stroke does on the canvas';
  const EDGE = 'absolute layers start inside the border';
  const PLACE = 'the position of the stroke (a border lies inside the box)';
  const padding = [1, 2, 3, 4];
  const sides = { top: 8, right: 2, bottom: 0 };

  it('of one width is added to the padding', () => {
    const found = rule(holder({ ...room, padding }, {}, { stroke: inside(5) }));
    expect(found.css).toMatchObject({ padding: '6px 7px 8px 9px', 'box-sizing': 'border-box' });
    expect(found.notes).toEqual([]);
    expect(rule(holder({ ...room, padding }, {}, { stroke: stroke(6) })).css.padding).toBe(
      '4px 5px 6px 7px',
    );
    expect(rule(holder({ padding }, {}, { stroke: inside(5) })).css.padding).toBe(
      '1px 2px 3px 4px',
    );
    expect(rule(holder(room, {}, { stroke: inside(0) })).css).not.toHaveProperty('padding');
  });

  it('of a bound width is a number, with its note', () => {
    const own = { stroke: inside(4), bindings: { strokeWidth: to('edge') } };
    const found = rule(holder({ ...room, padding }, {}, own), 'a', tables);
    expect(found.css.padding).toBe('5px 6px 7px 8px');
    expect(found.notes).toEqual([FOLLOWS]);
    const outside = { ...own, stroke: stroke(4, { align: 'outside' }) };
    expect(rule(holder({ ...room, padding }, {}, outside), 'a', tables).notes).toEqual([]);
    expect(rule(holder({ padding }, {}, own), 'a', tables).notes).toEqual([]);
  });

  it('beside a bound padding', () => {
    const own = { stroke: inside(5), bindings: { paddingTop: to('space') } };
    const sixes = [6, 0, 0, 0];
    const css = (more: Values, at = sixes) =>
      rule(holder({ ...room, padding: at }, {}, more), 'a', tables).css.padding;
    expect(css(own)).toBe('calc(var(--space, 6px) + 5px) 5px 5px');
    const none = { ...own, bindings: { paddingTop: to('none') } };
    expect(css(none, [0, 0, 0, 0])).toBe('calc(var(--none, 0px) + 5px) 5px 5px');
    expect(css({ bindings: own.bindings })).toBe('var(--space, 6px) 0 0');
  });

  it('that is written as a border is less by it', () => {
    const sided = inside(4, { sides });
    const found = rule(holder({ ...room, padding }, {}, { stroke: sided }));
    expect(found.css).toMatchObject({
      'border-width': '8px 2px 0 4px',
      padding: '1px 2px 3px 4px',
    });
    expect(found.notes).toEqual([]);
    // Under a bound padding it is the variable alone.
    const follows = { stroke: sided, bindings: { paddingTop: to('space') } };
    const bound = rule(holder({ ...room, padding: [6, 0, 0, 0] }, {}, follows), 'a', tables);
    expect(bound.css.padding).toBe('var(--space, 6px) 0 0');
    expect(bound.notes).toEqual([]);
  });

  it('that is centred over a small padding leaves the border too wide', () => {
    const found = rule(holder(room, {}, { stroke: stroke(4, { sides }) }));
    expect(found.css).not.toHaveProperty('padding');
    expect(found.notes).toEqual([WIDER, PLACE]);
    // Over a padding of 20 it fits: 20 and half of the border less the whole of it.
    const wide = rule(
      holder({ ...room, padding: [20, 20, 20, 20] }, {}, { stroke: stroke(4, { sides }) }),
    );
    expect(wide.css.padding).toBe('16px 19px 20px 18px');
    expect(wide.notes).toEqual([PLACE]);
    const follows = { stroke: stroke(4, { sides }), bindings: { paddingTop: to('space') } };
    const css = (top: number, variable: string) =>
      rule(
        holder(
          { ...room, padding: [top, 9, 9, 9] },
          {},
          { ...follows, bindings: { paddingTop: to(variable) } },
        ),
        'a',
        tables,
      ).css.padding;
    expect(css(6, 'space')).toBe('calc(var(--space, 6px) + -4px) 8px 9px 7px');
    expect(css(0, 'none')).toBe('0 8px 9px 7px');
  });

  it('notes an absolute child inside a border', () => {
    const own = { stroke: inside(4, { sides }) };
    const absolute = { x: item({ layoutPosition: 'absolute' }) };
    expect(rule(holder(room, absolute, own)).notes).toContain(EDGE);
    const hidden = { x: item({ layoutPosition: 'absolute', visible: false }) };
    expect(rule(holder(room, hidden, own)).notes).not.toContain(EDGE);
  });

  it('of an instance is that of the strokes it draws', () => {
    const nodes = (overrides: Values): Nodes => ({
      c: container('symbol', BOX, ['x'], {
        ...layout({ ...room, padding }),
        fills: [],
        stroke: inside(5),
      }),
      x: item(),
      a: instance(BOX, 'c', overrides),
    });
    expect(rule(nodes({})).css.padding).toBe('6px 7px 8px 9px');
    const own = { overrides: { c: { stroke: inside(1) } } };
    expect(rule(nodes(own)).css.padding).toBe('2px 3px 4px 5px');
  });
});

describe('V169-A08 first on top (C4)', () => {
  const NOTE =
    'isolation, which the order needs, keeps blend modes inside from mixing with what is behind';
  const children = {
    x: item(),
    y: item({ layoutPosition: 'absolute' }),
    z: item({ visible: false }),
    w: item(),
  };

  it('isolates the holder and numbers its children', () => {
    const nodes = holder(first, children, { blendMode: 'normal' });
    expect(rule(nodes)).toMatchObject({ css: { isolation: 'isolate' }, notes: [] });
    const at = Object.keys(children).map((id) => rule(nodes, id).css['z-index']);
    expect(at).toEqual(['4', '2', '3', '1']);
    const passes = rule(holder(first, children, { blendMode: 'passThrough' }));
    expect(passes.css.isolation).toBe('isolate');
    expect(passes.notes).toEqual([NOTE]);
    const multiply = rule(holder(first, children, { blendMode: 'multiply' }));
    expect(multiply.css).toMatchObject({ isolation: 'isolate', 'mix-blend-mode': 'multiply' });
    expect(multiply.notes).toEqual([]);
  });

  it('writes neither without it', () => {
    const nodes = holder({}, children, { blendMode: 'passThrough' });
    expect(rule(nodes).css).not.toHaveProperty('isolation');
    expect(rule(nodes, 'x').css).not.toHaveProperty('z-index');
  });
});

describe('V169-A08 a holder without the three', () => {
  it('has the text of before', () => {
    // The text of main at e35eca20, with a border, bound paddings and an absolute child.
    const nodes: Nodes = {
      ...holder(
        { padding: [6, 2, 3, 4], wrap: true, counterAlign: 'end' },
        { x: item(), y: item(sizing('fill', 'fill')), z: item({ layoutPosition: 'absolute' }) },
        {
          stroke: inside(4, { sides: { top: 8 } }),
          bindings: { paddingTop: to('space'), strokeWidth: to('edge') },
        },
      ),
      t: frameOf(BOX, [], {
        ...layout({ padding: [1, 1, 1, 1] }),
        stroke: stroke(3, { color: BLACK }),
      }),
    };
    const { text } = answerOf(editorOf(nodes, tables), Object.keys(nodes));
    expect(createHash('sha256').update(text).digest('hex')).toBe(
      '8c50651ece897fc6eb31f25f7add019975b59dd841ffe589bf113d9e72d0a5c3',
    );
  });
});
