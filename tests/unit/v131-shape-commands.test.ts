import type { DocumentV8, NodeV8, ShapeRecipe } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { pathUnitBounds } from '../../packages/editor-core/src/content-box.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { inStep, shapePath, shownArc } from '../../packages/editor-core/src/shape-recipe.js';
import type { DocumentCommand } from '../../packages/editor-core/src/types.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import {
  documentOf,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
  textOf,
} from '../support/v122-nested.js';
import {
  after,
  bool,
  box,
  documentWith,
  edit,
  failure,
  fill,
  pathSpec,
  shadow,
  stroke,
} from '../support/v129-documents.js';
import { drawn, editorOn, newResults } from '../support/v129-oracle.js';
import {
  arc,
  copies,
  expectInStep,
  pageDocument,
  pathNode,
  polygon,
  shaped,
  SHAPES,
  STYLED,
  twinNode,
  twinOf,
} from '../support/v131-shapes.js';

// V-131 unit U1 (docs/plans/viz-v131-editable-polygons-arcs-contract.md), criteria V131-A05 to
// A07: the commands of a recipe, flips, and what keeps or drops it.

const TURN = Math.PI / 6;
const BOTH = { horizontal: 'scale', vertical: 'scale' };
const place = box(100, 100, 60, 60);
const shapeOf = (document: DocumentV8, id = 'p') => pathNode(document, id).shape;
/** The copies of instance `id`, in order. */
function copiesOf(document: DocumentV8, id: string): NodeV8[] {
  const result = new ExpansionCache().expand(document, id);
  if (result?.ok !== true) throw new Error(`${id} does not expand`);
  return [...copies(result.expansion)];
}
const newEditor = (document: DocumentV8): Editor => {
  const editor = editorOn(document);
  ok(editor, { type: 'setSnapping', enabled: false });
  return editor;
};
function pointer(editor: Editor, ...points: readonly (readonly [number, number])[]) {
  const modifiers = { shift: false, alt: false, meta: false, ctrl: false };
  const send = (kind: 'pointerdown' | 'pointermove' | 'pointerup', at: readonly [number, number]) =>
    ok(editor, { type: 'input', event: { kind, point: { x: at[0], y: at[1] }, modifiers } });
  send('pointerdown', points[0]!);
  for (const at of points.slice(1)) send('pointermove', at);
  send('pointerup', points.at(-1)!);
}

describe('V131-A05 createShape (C1)', () => {
  const empty = documentWith({
    f: { type: 'frame', ...box(50, 50, 200, 200), rotation: 0.5, children: {} },
  });

  it('makes a path from a recipe, with the defaults of an ellipse', () => {
    const { frame } = place;
    const ellipse = after(empty, { type: 'createEllipse', frame }).nodes.n1!;
    for (const [shape, name] of [
      [polygon(6, { flipY: true }), 'Polygon'],
      [arc(20, 100, 0.5), 'Ellipse'],
    ] as const) {
      const { type: _type, name: _name, ...rest } = ellipse;
      void [_type, _name];
      const made = after(empty, { type: 'createShape', frame, shape });
      expect(made.nodes.n1).toEqual({ ...rest, name, type: 'path', path: shapePath(shape), shape });
      expect(made.pages[0]!.children).toEqual(['f', 'n1']);
    }
  });

  it('takes a name, a style, a rotation and a place as `createEllipse` does', () => {
    const more = {
      frame: box(80, 90, 40, 20).frame,
      name: 'Slice',
      fills: [fill(1)],
      stroke: stroke(3),
      rotation: 0.7,
      parent: 'f',
      index: 0,
    } as unknown as Omit<Extract<DocumentCommand, { type: 'createEllipse' }>, 'type'>;
    const twin = after(empty, { type: 'createEllipse', ...more }).nodes.n1!;
    const made = after(empty, { type: 'createShape', shape: polygon(3), ...more }).nodes.n1!;
    expect({ ...made, type: 'ellipse', path: undefined, shape: undefined }).toEqual({
      ...twin,
      path: undefined,
      shape: undefined,
    });
    expect(made.rotation).not.toBe(0.7);
    // Without a fill, and without area.
    const flat = { ...box(0, 0, 40, 0), fill: null, shape: polygon(4) };
    const bare = after(empty, { type: 'createShape', ...flat });
    expect(bare.nodes.n1).toMatchObject({ ...box(0, 0, 40, 0), fills: [], shape: polygon(4) });
  });

  it('refuses a recipe the model refuses, and what `createEllipse` refuses', () => {
    const { frame } = place;
    const at = (more: object) =>
      failure(edit(empty, { type: 'createShape', frame, shape: polygon(5), ...more }));
    for (const shape of [undefined, null, {}, polygon(2), arc(360, 1), { ...arc(0, 9), end: 1 }]) {
      expect(at({ shape })).toEqual(['editor.invalid-command', '/shape']);
    }
    for (const more of [{ frame: box(0, 0, -1, 5).frame }, { parent: 'nope' }, { index: 9 }]) {
      const command = { type: 'createEllipse', frame, ...more } as const;
      expect(at(more)).toEqual(failure(edit(empty, command)));
    }
    expect(edit(empty, { type: 'createShape', frame, shape: polygon(2) })).not.toHaveProperty(
      'document',
    );
  });
});

describe('V131-A05 setNodeShape (E1)', () => {
  const document = documentWith({
    poly: shaped(polygon(5), { ...place, rotation: TURN, name: 'Mine', opacity: 0.5 }),
    ring: shaped(arc(0, 360, 0.5, { flipX: true })),
    plain: pathSpec(),
    whole: { type: 'ellipse', ...place },
    rect: {},
    g: { type: 'group', children: { inner: {} } },
  });
  const set = (id: string, shape: unknown): DocumentCommand => ({
    type: 'setNodeShape',
    id,
    shape: shape as ShapeRecipe,
  });

  it('writes the recipe and its path in one step, flags as given', () => {
    const editor = editorOn(document);
    for (const [id, shape] of [
      ['poly', polygon(8)],
      ['poly', polygon(8, { flipX: true })],
      ['ring', arc(10, 20, 0.3)],
      ['ring', arc(10, 20, 0.3, { flipX: true, flipY: true })],
    ] as const) {
      const before = nodeOf(editor, id);
      expect(oneStep(editor, set(id, shape))).toEqual([]);
      expect(nodeOf(editor, id)).toEqual({ ...before, shape, path: shapePath(shape) });
    }
  });

  it('is a no-op for an equal recipe of a path in step', () => {
    for (const [id, shape] of [
      ['poly', polygon(5)],
      ['ring', { flipX: true, ratio: 0.5, sweep: 360, start: -0, kind: 'arc' }],
      ['whole', arc(0, 360)],
    ] as const) {
      const result = edit(document, set(id, shape));
      expect(result.ok && result.document, id).toBe(document);
    }
    const editor = editorOn(document);
    ok(editor, set('poly', polygon(5)));
    expect(editor.getSnapshot().history.undoDepth).toBe(0);
  });

  it('answers an unknown node, then a wrong recipe, then a node it does not fit', () => {
    const at = (id: string, shape: unknown) => failure(edit(document, set(id, shape)));
    expect(at('nope', polygon(2))).toEqual(
      failure(edit(document, { type: 'setNodeProps', id: 'nope', props: { opacity: 1 } })),
    );
    for (const id of ['poly', 'plain', 'rect', 'g', 'whole']) {
      expect(at(id, polygon(61)), id).toEqual(['editor.invalid-command', '/shape']);
    }
    for (const [id, shape] of [
      ['poly', arc(0, 90)],
      ['ring', polygon(5)],
      ['plain', polygon(5)],
      ['plain', arc(0, 90)],
      ['whole', polygon(5)],
      ['rect', polygon(5)],
      ['rect', arc(0, 360)],
      ['g', arc(0, 90)],
    ] as const) {
      expect(at(id, shape), id).toEqual(['editor.shape-unsupported', undefined]);
    }
  });

  it('works on a gesture’s document, which refits no group', () => {
    const inside = documentWith({ g: { type: 'group', children: { p: shaped(polygon(5)) } } });
    const result = edit(inside, set('p', polygon(9)), { refit: false });
    expect(result.ok && shapeOf(result.document)).toEqual(polygon(9));
  });
});

describe('V131-A05 an ellipse becomes an arc (E2)', () => {
  const slice = arc(30, 200, 0.25);
  const base = documentWith({
    card: symbol(
      {
        e: {
          type: 'ellipse',
          ...box(5, 5, 40, 20),
          rotation: 0.3,
          fills: [fill(1), fill(0.5, { opacity: 0.5 })],
          stroke: stroke(2, { align: 'inside', dash: { pattern: [4, 2], phase: 0 } }),
          moreStrokes: [stroke(1)],
          opacity: 0.5,
          effects: [shadow({ spread: 3 }), { kind: 'layerBlur', visible: true, radius: 2 }],
          blendMode: 'multiply',
          constraints: { horizontal: 'end', vertical: 'center' },
          layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
          layoutPosition: 'absolute',
          layoutLimits: { minWidth: 10 },
        },
        other: {},
      },
      {
        ...box(0, 0, 100, 50),
        autoLayout: {
          ...{ direction: 'horizontal', gap: 4, padding: [5, 5, 5, 5] },
          ...{ primaryAlign: 'start', counterAlign: 'start' },
        },
      },
    ),
    i: instance('card', box(200, 0, 100, 50)),
    b1: bool(
      { source: { type: 'ellipse', ...box(0, 0, 60, 60) }, cut: box(30, 0, 60, 60) },
      { ...box(0, 200, 90, 60), op: 'subtract', fills: [fill(1)] },
    ),
    abs: { type: 'ellipse', ...place, locked: true, visible: false },
    m: { type: 'ellipse', ...box(300, 300, 50, 50) },
    top: box(310, 310, 50, 50),
  });

  /** `base` with the ellipse bound to a style and a variable, to a property, and overridden. */
  function dressed(): Editor {
    const editor = editorOn(base);
    const [style] = ok(editor, {
      type: 'createColorStyle',
      name: 'Main',
      paint: { r: 0, g: 1, b: 0, a: 1 },
    });
    const [variable] = ok(editor, {
      type: 'createVariable',
      name: 'Faint',
      kind: 'number',
      value: 0.25,
    });
    ok(editor, { type: 'bindProperty', ids: ['e'], key: 'stroke', ref: { style: style! } });
    ok(editor, { type: 'bindProperty', ids: ['e'], key: 'opacity', ref: { variable: variable! } });
    ok(editor, {
      type: 'addComponentProperty',
      ...{ id: 'card', name: 'Shown', kind: 'boolean', ref: { node: 'e', field: 'visible' } },
    });
    ok(editor, {
      type: 'setInstanceOverride',
      ...{ id: 'i', node: 'e', props: { opacity: 0.75, effects: [], visible: false } },
    });
    return editor;
  }

  it('keeps the ID, the place and every field the two types share', () => {
    const editor = dressed();
    const before = nodeOf(editor, 'e');
    for (const key of [
      ...[
        'bindings',
        'propertyRefs',
        'moreStrokes',
        'layoutSizing',
        'layoutPosition',
        'layoutLimits',
      ],
      ...['effects', 'constraints', 'rotation', 'opacity', 'blendMode'],
    ]) {
      expect(before).toHaveProperty(key);
    }
    const held = documentOf(editor);
    oneStep(editor, { type: 'setNodeShape', id: 'e', shape: slice });
    const next = documentOf(editor);
    const expected = { ...before, type: 'path', path: shapePath(slice), shape: slice };
    expect(next.nodes.e).toEqual(expected);
    // Nothing else changed: the slots, the instance's overrides and the tables.
    expect({ ...next, nodes: { ...next.nodes, e: before } }).toEqual(held);
    const copy = copiesOf(next, 'i').find((node) => node.id === 'e')!;
    const earlier = copiesOf(held, 'i').find((node) => node.id === 'e')!;
    expect(copy).toEqual({ ...earlier, type: 'path', path: shapePath(slice), shape: slice });
    expect(copy).toMatchObject({ opacity: 0.75, effects: [], visible: false });
    ok(editor, { type: 'undo' });
    expect(nodeOf(editor, 'e')).toEqual(before);
    ok(editor, { type: 'redo' });
    expect(nodeOf(editor, 'e')).toEqual(expected);
  });

  it('keeps a lock, hidden state and rotation, and never turns back', () => {
    const next = after(base, { type: 'setNodeShape', id: 'abs', shape: arc(0, 90) });
    const { path: _path, shape: _shape, ...rest } = pathNode(next, 'abs');
    void [_path, _shape];
    expect({ ...rest, type: 'ellipse' }).toEqual(base.nodes.abs);
    const whole = after(next, { type: 'setNodeShape', id: 'abs', shape: arc(0, 360) });
    expect(whole.nodes.abs).toMatchObject({ type: 'path', shape: arc(0, 360) });
    // A flag or a start alone makes an ellipse a path.
    for (const shape of [arc(0, 360, 0, { flipX: true }), arc(1, 360)]) {
      const turned = after(base, { type: 'setNodeShape', id: 'm', shape });
      expect(turned.nodes.m).toMatchObject({ type: 'path', shape });
    }
  });

  it('has a recipe that no instance overrides (I1)', () => {
    const props = { shape: slice } as object;
    expect(failure(edit(base, { type: 'setInstanceOverride', id: 'i', node: 'e', props }))).toEqual(
      ['editor.invalid-command', '/props/shape'],
    );
  });

  it('stays the source of a boolean, whose result follows', () => {
    const next = after(base, { type: 'setNodeShape', id: 'source', shape: arc(90, 180) });
    const area = (document: DocumentV8) => {
      const node = document.nodes.b1!;
      if (node.type !== 'boolean') throw new Error(node.type);
      const outcome = newResults().result(node, (id) => document.nodes[id]);
      if (outcome.state !== 'ok') throw new Error(outcome.state);
      return outcome.contours;
    };
    expect(area(next)).not.toEqual(area(base));
    expect(expectInStep(next)).toBe(1);
  });

  it('can be a mask source, which an ellipse cannot', () => {
    const mask: DocumentCommand = { type: 'groupNodes', ids: ['m', 'top'], kind: 'maskGroup' };
    expect(edit(base, mask).ok).toBe(false);
    const next = after(base, { type: 'setNodeShape', id: 'm', shape: slice });
    const masked = after(next, mask);
    expect(masked.nodes[masked.nodes.m!.parent]).toMatchObject({
      type: 'maskGroup',
      children: ['m', 'top'],
    });
    expect(shapeOf(masked, 'm')).toEqual(slice);
  });
});

/** Oracle (4): the shown values of an arc describe the region that its path draws. */
function expectShown(node: NodeV8): void {
  if (node.type !== 'path' || node.shape?.kind !== 'arc') return;
  const { start, sweep, ratio } = shownArc(node.shape);
  const { points, verbs } = node.path;
  let at = 0;
  let from = [0, 0];
  for (const verb of verbs) {
    if (verb === 'close') continue;
    const size = verb === 'cubic' ? 3 : 1;
    const piece = Array.from({ length: size }, () => [points[at++]!, points[at++]!]);
    for (let i = 1; verb === 'cubic' && i <= 64; i += 1) {
      const t = (i - 0.5) / 64;
      const s = 1 - t;
      const [x, y] = [0, 1].map(
        (axis) =>
          s ** 3 * from[axis]! +
          3 * s * s * t * piece[0]![axis]! +
          3 * s * t * t * piece[1]![axis]! +
          t ** 3 * piece[2]![axis]! -
          0.5,
      );
      const radius = Math.hypot(x!, y!) * 2;
      if (radius < 1e-3) continue;
      expect(Math.min(Math.abs(radius - 1), Math.abs(radius - ratio))).toBeLessThan(3.1e-4);
      const past = ((((Math.atan2(y!, x!) * 180) / Math.PI - start) % 360) + 360) % 360;
      expect(Math.min(Math.max(past - sweep, 0), 360 - past), node.id).toBeLessThan(1e-4);
    }
    from = piece.at(-1)!;
  }
}

describe('V131-A06 flips (E3)', () => {
  const AXES = ['horizontal', 'vertical'] as const;
  const names = Object.keys(SHAPES);
  const styled = STYLED;
  /** Whether the shape touches all four sides, so that its twin has the same content box. */
  const fills = (shape: ShapeRecipe) => pathUnitBounds(shapePath(shape))!.join() === '0,0,1,1';
  /**
   * Compares `document` with what its twin became, and checks each recipe. Where an arc's box is
   * larger than its twin's (R2), the two flip about other lines, so frames are left out.
   */
  function expectTwin(document: DocumentV8, twin: DocumentV8, shape: ShapeRecipe): void {
    const compared = ({ nodes }: DocumentV8) =>
      Object.values(nodes).map((node) => (fills(shape) ? node : { ...node, frame: null }));
    expect(compared(twinOf(document))).toEqual(compared(twin));
    expectInStep(document);
    for (const node of Object.values(document.nodes)) expectShown(node);
  }
  const toggled = (shape: ShapeRecipe, axis: (typeof AXES)[number]): ShapeRecipe => {
    const { flipX, flipY, ...rest } = shape;
    const [x, y] = axis === 'horizontal' ? [!flipX, !!flipY] : [!!flipX, !flipY];
    return { ...rest, ...(x && { flipX: true }), ...(y && { flipY: true }) };
  };

  it.each(names)('mirrors %s as its plain twin, and twice is the first', (name) => {
    const shape = SHAPES[name]!;
    const document = documentWith({
      p: shaped(shape, { ...box(100, 100, 90, 30), ...styled }),
      q: shaped(shape, { ...box(300, 100, 60, 60), rotation: TURN }),
      g: {
        type: 'group',
        ...box(0, 300, 100, 80),
        children: {
          a: shaped(shape, { ...box(0, 0, 60, 60), ...styled }),
          c: shaped(shape, box(60, 40, 40, 40)),
        },
      },
      f: {
        type: 'frame',
        ...box(200, 300, 100, 80),
        children: { d: shaped(shape, { ...box(10, 10, 60, 40), rotation: TURN }) },
      },
      s: symbol({ e: shaped(shape, { ...box(10, 10, 60, 40), ...styled }) }, box(0, 500, 100, 80)),
      i: instance('s', box(200, 500, 100, 80)),
    });
    const ids = ['p', 'q', 'g', 'f', 'i'];
    for (const axis of AXES) {
      const flip: DocumentCommand = { type: 'flipNodes', ids, axis };
      const once = after(document, flip);
      expectTwin(once, after(twinOf(document), flip), shape);
      for (const id of ['p', 'a', 'c']) expect(shapeOf(once, id), id).toEqual(toggled(shape, axis));
      const copy = copiesOf(once, 'i')[0]!;
      expect(copy).toMatchObject({ shape: toggled(shape, axis) });
      expect(twinNode(copy)).toEqual(copiesOf(twinOf(once), 'i')[0]);
      expectShown(copy);
      // What is drawn, dashes included, is what the twins draw.
      expect(drawn(once)).toEqual(drawn(twinOf(once)));
      const twice = after(once, flip);
      for (const id of ['p', 'a', 'c', 'q', 'd']) {
        expect(pathNode(twice, id).path, id).toEqual(pathNode(document, id).path);
        expect(shapeOf(twice, id), id).toEqual(shape);
      }
      expect(copiesOf(twice, 'i')).toEqual(copiesOf(document, 'i'));
    }
  });

  it.each(names)('mirrors %s in a resize through zero', (name) => {
    const shape = SHAPES[name]!;
    const document = documentWith({ p: shaped(shape, { ...place, ...styled }) });
    const cases: [readonly [number, number], readonly [number, number], (typeof AXES)[number][]][] =
      [
        [[160, 130], [40, 130], ['horizontal']],
        [[130, 160], [130, 10], ['vertical']],
        [
          [160, 160],
          [70, 20],
          ['horizontal', 'vertical'],
        ],
      ];
    for (const [from, to, axes] of cases) {
      const [editor, twin] = [newEditor(document), newEditor(twinOf(document))];
      for (const target of [editor, twin]) {
        ok(target, { type: 'setSelection', ids: ['p'] });
        // Past zero, back and past it again.
        pointer(target, from, to, from, to);
      }
      const next = documentOf(editor);
      expect(next.nodes.p!.frame).not.toEqual(place.frame);
      expect(shapeOf(next)).toEqual(axes.reduce<ShapeRecipe>(toggled, shape));
      // A twin with a smaller box has its handles elsewhere, so it is flipped by the command.
      const flipped = axes.reduce(
        (held, axis) => after(held, { type: 'flipNodes', ids: ['p'], axis }),
        twinOf(document),
      );
      expectTwin(next, fills(shape) ? documentOf(twin) : flipped, shape);
      // A second resize through zero, of the handle that was dragged, brings the first back.
      pointer(editor, to, from);
      expect(pathNode(documentOf(editor), 'p').path).toEqual(pathNode(document, 'p').path);
      expect(shapeOf(documentOf(editor))).toEqual(shape);
      ok(editor, { type: 'undo' });
      expect(documentOf(editor)).toEqual(next);
      ok(editor, { type: 'undo' });
      expect(documentOf(editor)).toEqual(document);
    }
  });

  it('keeps the points and the flag of an axis of size 0', () => {
    const document = documentWith({ p: shaped(polygon(5), box(0, 0, 0, 40)) });
    const across = after(document, { type: 'flipNodes', ids: ['p'], axis: 'horizontal' });
    expect(pathNode(across, 'p')).toMatchObject({ shape: polygon(5), path: shapePath(polygon(5)) });
    const down = after(document, { type: 'flipNodes', ids: ['p'], axis: 'vertical' });
    expect(shapeOf(down)).toEqual(polygon(5, { flipY: true }));
    expectInStep(down);
  });
});

describe('V131-A07 what keeps the recipe (S3)', () => {
  const SLICE = arc(300, 120);
  const document = documentWith({
    p: shaped(SLICE, { ...place, stroke: stroke(2) }),
    q: shaped(polygon(5), { ...box(300, 100, 60, 40), rotation: TURN }),
    g: {
      type: 'group',
      ...box(0, 300, 60, 60),
      children: { a: shaped(polygon(7), box(0, 0, 60, 60)) },
    },
    f: { type: 'frame', ...box(200, 300, 100, 100), rotation: 0.4, children: {} },
  });
  const frame = (id: string, x: number, y: number, width: number, height: number) =>
    ({ type: 'setFrames', frames: [{ id, ...box(x, y, width, height) }] }) as const;

  it.each<[string, DocumentCommand]>([
    ['a move', { type: 'nudgeNodes', ids: ['p', 'q', 'g'], dx: 3, dy: -4 }],
    ['a turn', { type: 'rotateNodes', ids: ['p', 'q', 'g'], angle: 0.6 }],
    ['a stretch of the layer', frame('p', 100, 100, 200, 13)],
    ['a stretch of a turned layer', frame('q', 300, 100, 200, 13)],
    ['a stretch of its group', frame('g', 0, 300, 200, 13)],
    ['the scale tool', { type: 'scaleNodes', ids: ['p', 'q', 'g'], factor: 1.37 }],
    ['a style', { type: 'setStyle', ids: ['p', 'q'], style: { opacity: 0.5 } }],
    ['an order', { type: 'reorderNodes', ids: ['p'], op: 'front' }],
    ['a lock', { type: 'setLayerState', ids: ['p', 'q'], locked: true }],
    ['a name', { type: 'setNodeProps', id: 'p', props: { name: 'Pie' } }],
    ['a group', { type: 'groupNodes', ids: ['p', 'q'], kind: 'group' }],
    ['a frame around it', { type: 'groupNodes', ids: ['p', 'q'], kind: 'frame' }],
    ['a mask', { type: 'groupNodes', ids: ['p', 'q'], kind: 'maskGroup' }],
    ['auto layout', { type: 'addAutoLayout', ids: ['p', 'q'] }],
    ['an ungroup', { type: 'ungroupNodes', id: 'g' }],
    ['a turned parent', { type: 'moveNodes', ids: ['p', 'q'], parent: 'f', index: 0 }],
    ['a component', { type: 'createSymbol', ids: ['p', 'q'] }],
    ['a boolean', { type: 'booleanNodes', ids: ['p', 'q'], op: 'union' }],
    ['an outline', { type: 'outlineStrokes', ids: ['p'] }],
    ['a copy', { type: 'duplicateNodes', ids: ['p', 'q', 'g'] }],
    ['a copy of the page', { type: 'duplicatePage', id: 'page-1' }],
    ['an alignment', { type: 'alignNodes', ids: ['p', 'q'], edge: 'left' }],
  ])('%s', (_, command) => {
    const next = after(document, command);
    expect(next).not.toBe(document);
    const count = command.type === 'duplicateNodes' || command.type === 'duplicatePage' ? 6 : 3;
    expect(expectInStep(next, command.type)).toBe(count);
  });

  it('a point command that moves nothing on a slice, which records no step', () => {
    const editor = newEditor(document);
    const before = documentOf(editor);
    const anchors = [{ subpath: 0, anchor: 1 }];
    ok(editor, { type: 'movePathAnchors', id: 'p', anchors, dx: 0, dy: 0 });
    expect(documentOf(editor)).toBe(before);
    // The same with an anchor dragged out and back in path edit mode.
    ok(editor, { type: 'enterPathEdit', id: 'p' });
    const { points } = pathNode(before, 'p').path;
    const at = [100 + 60 * points[2]!, 100 + 60 * points[3]!] as const;
    pointer(editor, at, [at[0] + 20, at[1] - 10], at);
    expect(documentOf(editor)).toEqual(before);
    expect(editor.getSnapshot().history.undoDepth).toBe(0);
    pointer(editor, at, [at[0] + 20, at[1] - 10]);
    expect(shapeOf(documentOf(editor))).toBeUndefined();
    expect(documentOf(editor).nodes.p!.frame).not.toEqual(before.nodes.p!.frame);
  });

  it('a turned shape through 1,000 proportional resizes of its group and its instance', () => {
    const next = mulberry32(17);
    const turned = { ...box(10, 10, 40, 24), rotation: TURN, constraints: BOTH };
    let held = documentWith({
      g: {
        type: 'group',
        ...box(0, 0, 200, 100),
        children: { a: shaped(polygon(5), turned), edge: box(0, 0, 200, 100) },
      },
      s: symbol({ b: shaped(arc(30, 90), turned) }, box(0, 200, 173.3, 91.7)),
      i: instance('s', box(0, 400, 173.3, 91.7)),
    });
    for (let at = 0; at < 1000; at += 1) {
      const group = held.nodes.g!.frame;
      const width = 20 + next() * 600;
      const factor = 0.1 + next() * 5;
      held = after(held, {
        type: 'setFrames',
        frames: [
          { id: 'g', frame: { ...group, width, height: group.height * (width / group.width) } },
          { id: 'i', frame: { x: 0, y: 400, width: 173.3 * factor, height: 91.7 * factor } },
        ],
      });
      expect(expectInStep(held, `resize ${at}`)).toBe(3);
    }
  });
});

describe('V131-A07 what drops the recipe (E4)', () => {
  const turned = { ...box(20, 20, 40, 24), rotation: TURN };
  const scaled = { ...turned, constraints: BOTH };
  const layout = {
    ...{ direction: 'horizontal', gap: 0, padding: [0, 0, 0, 0] },
    ...{ primaryAlign: 'start', counterAlign: 'start' },
  };
  const document = documentWith({
    p: shaped(arc(300, 120, 0.5), place),
    many: shaped(polygon(60), box(300, 100, 60, 60)),
    g: {
      type: 'group',
      ...box(0, 300, 100, 80),
      children: { a: shaped(polygon(5), turned), edge: box(0, 0, 100, 80) },
    },
    f: { type: 'frame', ...box(200, 300, 100, 80), children: { c: shaped(polygon(5), scaled) } },
    row: {
      type: 'frame',
      ...box(400, 300, 100, 80),
      autoLayout: layout,
      children: {
        inner: {
          type: 'frame',
          ...box(0, 0, 100, 80),
          layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
          children: { d: shaped(polygon(5), scaled) },
        },
        loose: {
          ...{ type: 'frame' },
          ...box(0, 0, 100, 80),
          layoutPosition: 'absolute',
          constraints: { horizontal: 'startEnd', vertical: 'start' },
          children: { h: shaped(polygon(5), scaled) },
        },
      },
    },
    s: symbol({ e: shaped(polygon(5), scaled) }, box(0, 500, 100, 80)),
    i: instance('s', box(200, 500, 100, 80)),
  });
  const anchor = { subpath: 0, anchor: 1 };
  const frame = (id: string, x: number, y: number, width: number, height: number) =>
    ({ type: 'setFrames', frames: [{ id, ...box(x, y, width, height) }] }) as const;

  it('has these shapes in step', () => {
    expect(expectInStep(document)).toBe(8);
  });

  it.each<[string, DocumentCommand, string[]]>([
    [
      'a moved anchor',
      { type: 'movePathAnchors', id: 'p', anchors: [anchor], dx: 1, dy: 0 },
      ['p'],
    ],
    [
      'a handle',
      { type: 'setPathHandle', id: 'p', anchor, side: 'in', to: { x: 120, y: 90 } },
      ['p'],
    ],
    ['a new anchor', { type: 'insertPathAnchor', id: 'p', subpath: 0, segment: 1, t: 0.5 }, ['p']],
    ['a removed anchor', { type: 'removePathAnchors', id: 'p', anchors: [anchor] }, ['p']],
    ['an opened outline', { type: 'openPathSubpath', id: 'p', subpath: 0 }, ['p']],
    ['a simpler path', { type: 'simplifyPaths', ids: ['many'], tolerance: 5 }, ['many']],
    ['a stretched group', frame('g', 0, 300, 200, 80), ['a']],
    ['a stretched frame', frame('f', 200, 300, 200, 80), ['c']],
    ['auto layout that fills', frame('row', 400, 300, 200, 80), ['d', 'h']],
    ['a stretched component', frame('s', 0, 500, 200, 80), ['e']],
  ])('%s, and undo brings it back', (_, command, dropped) => {
    const editor = editorOn(document);
    oneStep(editor, command);
    const next = documentOf(editor);
    for (const id of dropped) expect(shapeOf(next, id), id).toBeUndefined();
    const others = ['p', 'many', 'a', 'c', 'd', 'h', 'e'].filter((id) => !dropped.includes(id));
    for (const id of others) expect(shapeOf(next, id), id).toEqual(shapeOf(document, id));
    expectInStep(next);
    // The node is what its plain twin becomes.
    expect(twinOf(next)).toEqual(after(twinOf(document), command));
    const text = textOf(editor);
    ok(editor, { type: 'undo' });
    expect(documentOf(editor)).toEqual(document);
    ok(editor, { type: 'redo' });
    expect(textOf(editor)).toBe(text);
  });

  it('a closed outline, once it is open, has none to drop', () => {
    const closed = edit(document, { type: 'closePathSubpath', id: 'p', subpath: 0 });
    if (closed.ok) expect(closed.document).toBe(document);
    const open = after(document, { type: 'openPathSubpath', id: 'p', subpath: 0 });
    const again = after(open, { type: 'closePathSubpath', id: 'p', subpath: 0 });
    expect(shapeOf(again)).toBeUndefined();
  });

  it('a resize of several selected layers', () => {
    const several = documentWith({
      a: shaped(polygon(5), { ...box(0, 0, 40, 24), rotation: TURN }),
      b: shaped(polygon(5), box(100, 100, 40, 40)),
    });
    const [editor, twin] = [newEditor(several), newEditor(twinOf(several))];
    for (const target of [editor, twin]) {
      ok(target, { type: 'setSelection', ids: ['a', 'b'] });
      pointer(target, [140, 60], [200, 60]);
    }
    const next = documentOf(editor);
    expect(shapeOf(next, 'a')).toBeUndefined();
    expect(shapeOf(next, 'b')).toEqual(polygon(5));
    expect(twinOf(next)).toEqual(documentOf(twin));
    ok(editor, { type: 'undo' });
    expect(documentOf(editor)).toEqual(several);
  });

  it('a stretched instance’s copy of a turned shape', () => {
    const next = after(document, frame('i', 200, 500, 200, 80));
    expect(copiesOf(next, 'i')[0]).not.toHaveProperty('shape');
    expect(copiesOf(after(document, frame('i', 200, 500, 200, 160)), 'i')[0]).toHaveProperty(
      'shape',
      polygon(5),
    );
  });
});

describe('V131-A07 a detach and a detached paste (S3)', () => {
  const page = pageDocument();
  /** The recipes in the subtree of `root`, by node name. */
  function recipes(document: DocumentV8, root: string) {
    const found: Record<string, ShapeRecipe | undefined> = {};
    const visit = (id: string) => {
      const node = document.nodes[id]!;
      if (node.type === 'path') found[node.name] = node.shape;
      if ('children' in node) node.children.forEach(visit);
    };
    visit(root);
    return found;
  }
  const own = { 'card-polygon': polygon(6), 'card-arc': arc(300, 120, 0.3) };
  const expected: Record<string, Record<string, ShapeRecipe | undefined>> = {
    same: own,
    resized: own,
    stretched: { ...own, 'card-polygon': undefined },
    flipped: {
      'card-polygon': polygon(6, { flipX: true }),
      'card-arc': arc(300, 120, 0.3, { flipX: true }),
    },
  };

  it.each(Object.keys(expected))('of the %s instance', (id) => {
    const detached = editorOn(page);
    ok(detached, { type: 'detachInstances', ids: [id] });
    expect(nodeOf(detached, id).type).toBe('frame');
    expect(recipes(documentOf(detached), id)).toEqual(expected[id]);

    const from = editorOn(page);
    ok(from, { type: 'copy', ids: [id] });
    const into = editorOn(documentWith({}));
    const [pasted] = ok(into, { type: 'paste', text: from.query({ type: 'clipboard' })! });
    expect(documentOf(into).nodes[pasted!]!.type).toBe('frame');
    expect(recipes(documentOf(into), pasted!)).toEqual(expected[id]);
    for (const editor of [detached, into]) {
      for (const node of Object.values(documentOf(editor).nodes)) {
        if (node.type !== 'path' || !node.shape || node.id === 'out-of-step') continue;
        expect(inStep(node.path, node.shape), node.id).toBe(true);
      }
    }
  });
});
