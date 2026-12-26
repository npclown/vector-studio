import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  shownArc,
  type Command,
  type Editor,
  type Modifiers,
  type NodeV8,
  type PagePoint,
  type ShapeRecipe,
} from '../../packages/editor-core/src/index.js';
import { arcHit, arcTarget, type ArcHandle } from '../../packages/editor-core/src/arc-handles.js';
import {
  inStep,
  normalizeDegrees,
  type ArcRecipe,
} from '../../packages/editor-core/src/shape-recipe.js';
import { CanvasInput } from '../../packages/react/src/canvas-input.js';
import SHAPES from '../fixtures/v131/shapes.json' with { type: 'json' };
import { makeAsset } from '../support/v32-images.js';

// V-131 unit U3 (docs/plans/viz-v131-editable-polygons-arcs-contract.md), criterion V131-A13: the
// handles inside a selected ellipse or arc (H1, H2), the press (H3) and the drag (H4, H5).

const NONE: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const SHIFT: Modifiers = { ...NONE, shift: true };
const at = (x: number, y: number): PagePoint => ({ x, y });
const ARCS = Object.entries(SHAPES as Record<string, ShapeRecipe>).filter(
  (entry): entry is [string, ArcRecipe] => entry[1].kind === 'arc',
);
const WHOLE: ArcRecipe = { kind: 'arc', start: 0, sweep: 360, ratio: 0 };
const arc = (start: number, sweep: number, ratio = 0): ArcRecipe => ({
  kind: 'arc',
  start,
  sweep,
  ratio,
});

type Box = Readonly<{ x: number; y: number; width: number; height: number }>;
/** 200 × 100 about (200, 150). */
const FRAME: Box = { x: 100, y: 100, width: 200, height: 100 };

function ok(editor: Editor, command: Command): readonly string[] {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
function newEditor(): Editor {
  const editor = createEditor({ ids: createCounterIdSource('n') });
  ok(editor, { type: 'setViewportSize', width: 1200, height: 800 });
  ok(editor, { type: 'setSnapping', enabled: false });
  return editor;
}
/** A selected arc, or a selected `ellipse` node without `shape`. */
function add(
  editor: Editor,
  shape: ShapeRecipe | null,
  frame: Box = FRAME,
  rotation = 0,
  parent?: string,
): string {
  const place = { frame, rotation, ...(parent === undefined ? {} : { parent }) };
  const [id] = ok(
    editor,
    shape === null ? { type: 'createEllipse', ...place } : { type: 'createShape', shape, ...place },
  );
  ok(editor, { type: 'setSelection', ids: [id!] });
  return id!;
}
const nodeOf = (editor: Editor, id: string): NodeV8 =>
  editor.query({ type: 'document' }).nodes[id]!;
/** The recipe of a node, which is in step; the whole ellipse for an `ellipse`. */
function recipe(editor: Editor, id: string): ArcRecipe {
  const node = nodeOf(editor, id);
  if (node.type === 'ellipse') return WHOLE;
  if (node.type !== 'path' || node.shape?.kind !== 'arc') throw new Error(node.type);
  expect(inStep(node.path, node.shape)).toBe(true);
  return node.shape;
}
const shown = (editor: Editor, id: string) => shownArc(recipe(editor, id));
const handles = (editor: Editor) => editor.query({ type: 'arcHandles' });
const depth = (editor: Editor) => editor.query({ type: 'history' }).undoDepth;
const zoom = (editor: Editor, value: number) =>
  ok(editor, { type: 'setViewport', camera: { position: at(0, 0), zoom: value } });

type Kind = 'pointerdown' | 'pointermove' | 'pointerup';
const send = (editor: Editor, kind: Kind, point: PagePoint, modifiers = NONE) =>
  ok(editor, { type: 'input', event: { kind, point, modifiers } });
const key = (editor: Editor, kind: 'keydown' | 'keyup', name: string, modifiers = NONE) =>
  ok(editor, { type: 'input', event: { kind, key: name, modifiers } });
/** A press at the first point, a move to each later one, a release at the last. */
function drag(editor: Editor, points: readonly PagePoint[], modifiers = NONE): void {
  send(editor, 'pointerdown', points[0]!, modifiers);
  points.slice(1).forEach((point) => send(editor, 'pointermove', point, modifiers));
  send(editor, 'pointerup', points.at(-1)!, modifiers);
}

/** The page point at `degrees` and `fraction` of the radius in `frame`, turned about its centre. */
function onEllipse(degrees: number, fraction: number, frame = FRAME, rotation = 0): PagePoint {
  const angle = (degrees * Math.PI) / 180;
  const x = (frame.width / 2) * fraction * Math.cos(angle);
  const y = (frame.height / 2) * fraction * Math.sin(angle);
  const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)];
  return at(
    frame.x + frame.width / 2 + x * cos - y * sin,
    frame.y + frame.height / 2 + x * sin + y * cos,
  );
}
/** Where `point` lies in the unit circle of `frame`. */
function unitOf(point: PagePoint, frame: Box, rotation = 0) {
  const dx = point.x - frame.x - frame.width / 2;
  const dy = point.y - frame.y - frame.height / 2;
  const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)];
  const x = (dx * cos + dy * sin) / (frame.width / 2);
  const y = (-dx * sin + dy * cos) / (frame.height / 2);
  return {
    angle: normalizeDegrees((Math.atan2(y, x) * 180) / Math.PI),
    fraction: Math.hypot(x, y),
  };
}
const apart = (a: number, b: number) => {
  const turn = normalizeDegrees(a - b);
  return Math.min(turn, 360 - turn);
};
const distance = (a: PagePoint, b: PagePoint) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (point: PagePoint, other: PagePoint) =>
  expect(distance(point, other), JSON.stringify([point, other])).toBeLessThan(1e-9);

/** Drags `handle` through angles and radius fractions of the unit circle, from its own centre. */
function turn(
  editor: Editor,
  handle: ArcHandle,
  to: readonly (readonly [number, number])[],
  modifiers = NONE,
) {
  drag(
    editor,
    [handles(editor)![handle], ...to.map(([degrees, f]) => onEllipse(degrees, f))],
    modifiers,
  );
}

describe('V131-A13 when there are handles (H1)', () => {
  it('for one ellipse or arc of 64 screen pixels, with the select tool', () => {
    const editor = newEditor();
    const round = add(editor, null);
    expect(handles(editor)).toMatchObject({ id: round });
    ok(editor, { type: 'setTool', tool: 'scale' });
    expect(handles(editor)).toBeNull();
    ok(editor, { type: 'setTool', tool: 'ellipse' });
    expect(handles(editor)).toBeNull();
    ok(editor, { type: 'setTool', tool: 'select' });
    const slice = add(editor, arc(30, 90));
    expect(handles(editor)).toMatchObject({ id: slice });
    ok(editor, { type: 'setSelection', ids: [round, slice] });
    expect(handles(editor)).toBeNull();
    ok(editor, { type: 'setSelection', ids: [] });
    expect(handles(editor)).toBeNull();
    add(editor, { kind: 'polygon', sides: 5 });
    expect(handles(editor)).toBeNull();
    const [square] = ok(editor, { type: 'createRectangle', frame: FRAME });
    ok(editor, { type: 'setSelection', ids: [square!] });
    expect(handles(editor)).toBeNull();

    add(editor, null, { x: 0, y: 0, width: 200, height: 64 });
    expect(handles(editor)).not.toBeNull();
    add(editor, null, { x: 0, y: 0, width: 63.9, height: 200 });
    expect(handles(editor)).toBeNull();
    zoom(editor, 64 / 63.9);
    expect(handles(editor)).not.toBeNull();
  });

  it('not for a locked or hidden one, itself or by a layer around it, or in an instance', () => {
    const editor = newEditor();
    const [frame] = ok(editor, {
      type: 'createFrame',
      frame: { x: 0, y: 0, width: 400, height: 400 },
    });
    const id = add(editor, arc(30, 90), FRAME, 0, frame);
    for (const layer of [id, frame!]) {
      for (const off of [{ locked: true }, { visible: false }]) {
        ok(editor, { type: 'setLayerState', ids: [layer], ...off });
        ok(editor, { type: 'setSelection', ids: [id] });
        expect(handles(editor), JSON.stringify([layer, off])).toBeNull();
        ok(editor, { type: 'undo' });
        ok(editor, { type: 'setSelection', ids: [id] });
        expect(handles(editor)).not.toBeNull();
      }
    }
    const [symbol] = ok(editor, { type: 'createSymbol', ids: [id] });
    const [copy] = ok(editor, { type: 'createInstance', symbol: symbol! });
    ok(editor, { type: 'setSelection', ids: [copy!] });
    expect(handles(editor)).toBeNull();
  });

  it('not in path edit, gradient edit, crop and text edit mode', () => {
    const editor = newEditor();
    const id = add(editor, arc(30, 90));
    ok(editor, { type: 'enterPathEdit', id });
    expect(handles(editor)).toBeNull();
    ok(editor, { type: 'exitPathEdit' });
    expect(handles(editor)).not.toBeNull();
    const color = { r: 1, g: 1, b: 1, a: 1 };
    ok(editor, {
      type: 'setStyle',
      ids: [id],
      style: {
        fill: {
          kind: 'linear',
          transform: [1, 0, 0, 1, 0, 0],
          stops: [
            { offset: 0, color },
            { offset: 1, color },
          ],
          spread: 'pad',
        },
      },
    });
    ok(editor, { type: 'enterGradientEdit', id, paint: { kind: 'fill', index: 0 } });
    expect(handles(editor)).toBeNull();
    ok(editor, { type: 'exitGradientEdit' });
    ok(editor, { type: 'setImageFill', ids: [id], asset: makeAsset(1, 200, 100) });
    ok(editor, { type: 'enterImageCrop', id });
    expect(handles(editor)).toBeNull();
    ok(editor, { type: 'exitImageCrop' });
    expect(handles(editor)).not.toBeNull();
  });
});

describe('V131-A13 where the handles are (H2)', () => {
  it('at the ends of the arc and in its middle, by the shown values', () => {
    const editor = newEditor();
    // The inset of 16 pixels is 0.32 of the shorter half axis of 50.
    add(editor, null);
    let points = handles(editor)!;
    near(points.start, onEllipse(0, 0.5));
    near(points.end, onEllipse(0, 0.5));
    near(points.ratio, onEllipse(180, 0.3));
    add(editor, arc(30, 90, 0.6));
    points = handles(editor)!;
    near(points.start, onEllipse(30, 0.68));
    near(points.end, onEllipse(120, 0.68));
    near(points.ratio, onEllipse(75, 0.6));
    zoom(editor, 4);
    near(handles(editor)!.start, onEllipse(30, 0.8));
    zoom(editor, 1);
    // Flipped: the shown start is 180 - 30 - 90.
    add(editor, { ...arc(30, 90, 0.6), flipX: true });
    points = handles(editor)!;
    near(points.start, onEllipse(60, 0.68));
    near(points.end, onEllipse(150, 0.68));
  });

  it('follow a turned layer in a turned frame', () => {
    const editor = newEditor();
    const [frame] = ok(editor, {
      type: 'createFrame',
      frame: { x: 300, y: 200, width: 300, height: 300 },
      rotation: 0.5,
    });
    const id = add(editor, arc(30, 90), FRAME, 0.9, frame);
    const { corners } = editor.query({ type: 'handles' })!;
    const [tl, tr, , bl] = corners;
    const { x: u, y: v } = onEllipse(30, 0.5, { x: 0, y: 0, width: 1, height: 1 });
    near(
      handles(editor)!.start,
      at(
        tl.x + u * (tr.x - tl.x) + v * (bl.x - tl.x),
        tl.y + u * (tr.y - tl.y) + v * (bl.y - tl.y),
      ),
    );
    // A drag there reads the pointer in the ellipse too: 60 degrees on from the end at 120.
    const place = (degrees: number) => {
      const p = onEllipse(degrees, 0.5, { x: 0, y: 0, width: 1, height: 1 });
      return at(
        tl.x + p.x * (tr.x - tl.x) + p.y * (bl.x - tl.x),
        tl.y + p.x * (tr.y - tl.y) + p.y * (bl.y - tl.y),
      );
    };
    drag(editor, [place(120), place(150), place(180)]);
    expect(recipe(editor, id)).toEqual(arc(30, 150));
  });

  const PLACES = [
    { frame: { x: 100, y: 100, width: 64, height: 64 }, rotation: 0 },
    { frame: { x: 100, y: 100, width: 192, height: 64 }, rotation: 0 },
    { frame: { x: 100, y: 100, width: 64, height: 192 }, rotation: Math.PI / 6 },
  ];
  it.each(ARCS)('of %s stay clear of the edge, the resize handles and the centre', (_, shape) => {
    for (const { frame, rotation } of PLACES) {
      const editor = newEditor();
      const id = add(editor, shape, frame, rotation);
      const points = handles(editor)!;
      const box = editor.query({ type: 'handles' })!;
      const centre = at(frame.x + frame.width / 2, frame.y + frame.height / 2);
      for (const name of ['start', 'end', 'ratio'] as const) {
        const unit = unitOf(points[name], frame, rotation);
        // The nearest point of the ellipse is at least 16 pixels away.
        for (let degrees = 0; degrees < 360; degrees += 1) {
          expect(distance(points[name], onEllipse(degrees, 1, frame, rotation))).toBeGreaterThan(
            16 - 1e-9,
          );
        }
        expect(unit.fraction).toBeLessThan(1);
        for (const handle of [...box.handles, ...box.corners]) {
          expect(distance(points[name], handle)).toBeGreaterThan(8);
        }
        expect(distance(points[name], centre)).toBeGreaterThan(9);
      }
      const values = shownArc(shape);
      // At 64 pixels the inset is half the radius, whatever the ratio.
      expect(unitOf(points.start, frame, rotation).fraction).toBeCloseTo(0.5, 9);
      expect(unitOf(points.end, frame, rotation).fraction).toBeCloseTo(0.5, 9);
      const hole = unitOf(points.ratio, frame, rotation);
      expect(hole.fraction).toBeCloseTo(Math.min(Math.max(values.ratio, 0.3), 0.5), 9);
      expect(apart(hole.angle, values.start + values.sweep / 2)).toBeLessThan(1e-9);
      expect(apart(unitOf(points.start, frame, rotation).angle, values.start)).toBeLessThan(1e-9);
      expect(
        apart(unitOf(points.end, frame, rotation).angle, values.start + values.sweep),
      ).toBeLessThan(1e-9);

      // A drag from the centre moves the layer.
      const before = nodeOf(editor, id);
      drag(editor, [centre, at(centre.x + 20, centre.y + 10)]);
      const after = nodeOf(editor, id);
      expect(after).toEqual({ ...before, frame: { ...before.frame, x: 120, y: 110 } });
    }
  });
});

describe('V131-A13 the press (H3)', () => {
  it('takes a handle less than 8 pixels away, and the nearest', () => {
    const editor = newEditor();
    const id = add(editor, arc(0, 180));
    const { start } = handles(editor)!;
    const by = (d: number) => at(start.x + d, start.y);
    const target = arcTarget(editor.query({ type: 'document' }), [id], 1)!;
    expect(arcHit(target, by(7.99), 1)).toBe('start');
    expect(arcHit(target, by(8), 1)).toBeNull();
    expect(arcHit(target, by(3.99), 2)).not.toBeNull();
    // Beside it the layer moves.
    drag(editor, [by(9), at(start.x + 29, start.y)]);
    expect(nodeOf(editor, id).frame).toEqual({ ...FRAME, x: 120 });

    // Start and end 3 pixels apart, each taken from its own side.
    const thin = add(editor, arc(0, 6), { x: 100, y: 100, width: 100, height: 100 });
    const close = arcTarget(editor.query({ type: 'document' }), [thin], 1)!;
    const points = handles(editor)!;
    expect(distance(points.start, points.end)).toBeLessThan(3);
    expect(arcHit(close, at(points.start.x, points.start.y - 2), 1)).toBe('start');
    expect(arcHit(close, at(points.end.x, points.end.y + 2), 1)).toBe('end');
  });

  it('takes the end where start and end meet, also but for rounding', () => {
    const editor = newEditor();
    for (const start of [0, 45, 100.5, 217]) {
      const id = add(editor, arc(start, 360));
      const target = arcTarget(editor.query({ type: 'document' }), [id], 1)!;
      const { end } = handles(editor)!;
      for (const [dx, dy] of [
        [0, 0],
        [5, 0],
        [-3, 4],
        [0, -6],
      ] as const) {
        expect(arcHit(target, at(end.x + dx, end.y + dy), 1)).toBe('end');
      }
    }
  });

  it('is not the scale tool’s, and the resize handles keep theirs', () => {
    const editor = newEditor();
    const id = add(editor, arc(0, 180));
    const { start } = handles(editor)!;
    ok(editor, { type: 'setTool', tool: 'scale' });
    drag(editor, [start, at(start.x + 10, start.y + 20)]);
    expect(recipe(editor, id)).toEqual(arc(0, 180));
    expect(nodeOf(editor, id).frame).toEqual({ ...FRAME, x: 110, y: 120 });
    ok(editor, { type: 'undo' });
    ok(editor, { type: 'setTool', tool: 'select' });
    drag(editor, [at(300, 200), at(350, 225)]);
    expect(nodeOf(editor, id).frame).toEqual({ ...FRAME, width: 250, height: 125 });
    expect(recipe(editor, id)).toEqual(arc(0, 180));
  });

  it('a click acts on what lies under the handle', () => {
    const editor = newEditor();
    const id = add(editor, null);
    const [over] = ok(editor, {
      type: 'createRectangle',
      frame: { x: 230, y: 130, width: 40, height: 40 },
    });
    const { end } = handles(editor)!;
    // Three pixels of movement are still a click.
    drag(editor, [end, at(end.x + 3, end.y)]);
    expect(editor.query({ type: 'selection' })).toEqual([over]);
    ok(editor, { type: 'setSelection', ids: [id] });
    drag(editor, [end, at(end.x, end.y + 3.9)]);
    expect(editor.query({ type: 'selection' })).toEqual([over]);
    expect(nodeOf(editor, id).type).toBe('ellipse');
    expect(depth(editor)).toBe(2);
  });
});

describe('V131-A13 the drag (H4)', () => {
  it('opens a sweep on a whole ellipse, which becomes a path in one undo step', () => {
    const editor = newEditor();
    const id = add(editor, null);
    const before = depth(editor);
    turn(editor, 'end', [
      [20, 0.5],
      [60, 0.5],
      [90, 0.5],
    ]);
    expect(nodeOf(editor, id)).toMatchObject({ type: 'path', frame: FRAME });
    expect(recipe(editor, id)).toEqual(arc(0, 90));
    expect(editor.query({ type: 'selection' })).toEqual([id]);
    expect(depth(editor)).toBe(before + 1);
    ok(editor, { type: 'undo' });
    expect(nodeOf(editor, id).type).toBe('ellipse');
    // The other way around the circle.
    turn(editor, 'end', [[-30, 0.5]]);
    expect(recipe(editor, id)).toEqual(arc(0, 330));
  });

  it('moves the start and keeps the end, and moves the ratio', () => {
    const editor = newEditor();
    const id = add(editor, arc(30, 90));
    turn(editor, 'start', [
      [0, 0.5],
      [-20, 0.5],
    ]);
    expect(recipe(editor, id)).toEqual(arc(340, 140));
    turn(editor, 'start', [[60, 0.5]]);
    expect(recipe(editor, id)).toEqual(arc(60, 60));
    turn(editor, 'ratio', [[90, 0.55]]);
    expect(recipe(editor, id)).toEqual(arc(60, 60, 0.25));
    turn(editor, 'ratio', [[90, 5]]);
    expect(recipe(editor, id)).toEqual(arc(60, 60, 0.99));
    turn(editor, 'ratio', [[90, 0.001]]);
    // From the handle at 0.68, 16 pixels inside.
    expect(recipe(editor, id).ratio).toBe(0.31);
    turn(editor, 'ratio', [[90, 0]]);
    expect(recipe(editor, id).ratio).toBe(0);
    // A whole ellipse becomes a ring.
    const round = add(editor, null);
    turn(editor, 'ratio', [[180, 0.8]], SHIFT);
    expect(recipe(editor, round)).toEqual(arc(0, 360, 0.5));
    // A ratio above 0.99 is its own limit.
    const thin = add(editor, arc(0, 90, 0.995));
    turn(editor, 'ratio', [[45, 3]]);
    expect(recipe(editor, thin).ratio).toBe(0.995);
  });

  it('follows the movement, so a press off the centre does not jump', () => {
    for (const [handle, turned] of [
      ['end', arc(0, 120)],
      ['start', arc(30, 60)],
    ] as const) {
      const editor = newEditor();
      const id = add(editor, arc(0, 90));
      const place = handles(editor)![handle];
      const press = at(place.x + 6, place.y + 3);
      send(editor, 'pointerdown', press);
      expect(recipe(editor, id)).toEqual(arc(0, 90));
      const from = unitOf(press, FRAME);
      send(editor, 'pointermove', onEllipse(from.angle + 30, from.fraction));
      expect(recipe(editor, id)).toEqual(turned);
      send(editor, 'pointerup', onEllipse(from.angle, from.fraction));
      expect(recipe(editor, id)).toEqual(arc(0, 90));
    }
    const editor = newEditor();
    const id = add(editor, arc(0, 90, 0.4));
    const place = handles(editor)!.ratio;
    const press = at(place.x + 6, place.y + 3);
    const from = unitOf(press, FRAME);
    drag(editor, [press, onEllipse(from.angle, from.fraction + 0.2)]);
    expect(recipe(editor, id)).toEqual(arc(0, 90, 0.6));
  });

  it('reads no angle at the exact centre', () => {
    const editor = newEditor();
    const id = add(editor, arc(0, 120));
    for (const handle of ['end', 'start'] as const) {
      send(editor, 'pointerdown', handles(editor)![handle]);
      send(editor, 'pointermove', onEllipse(200, 0.5));
      expect(recipe(editor, id)).not.toEqual(arc(0, 120));
      send(editor, 'pointerup', at(200, 150));
      expect(recipe(editor, id)).toEqual(arc(0, 120));
    }
    // The ratio does have a value there.
    turn(editor, 'ratio', [[60, 0.5]]);
    turn(editor, 'ratio', [[60, 0]]);
    expect(recipe(editor, id).ratio).toBe(0);
    expect(depth(editor)).toBe(3);
  });

  it('snaps to whole degrees, and with Shift to 15, also pressed during the drag', () => {
    const editor = newEditor();
    const id = add(editor, arc(0, 90));
    send(editor, 'pointerdown', handles(editor)!.end);
    key(editor, 'keydown', 'Shift', SHIFT);
    expect(recipe(editor, id)).toEqual(arc(0, 90));
    key(editor, 'keyup', 'Shift');
    send(editor, 'pointermove', onEllipse(130.4, 0.5));
    expect(recipe(editor, id)).toEqual(arc(0, 130));
    key(editor, 'keydown', 'Shift', SHIFT);
    expect(recipe(editor, id)).toEqual(arc(0, 135));
    key(editor, 'keyup', 'Shift');
    expect(recipe(editor, id)).toEqual(arc(0, 130));
    send(editor, 'pointermove', onEllipse(95, 0.5), SHIFT);
    // Back on the press by the snap: its document is restored.
    send(editor, 'pointerup', onEllipse(95, 0.5), SHIFT);
    expect(recipe(editor, id)).toEqual(arc(0, 90));
    expect(depth(editor)).toBe(1);
    turn(editor, 'start', [[40, 0.5]], SHIFT);
    expect(recipe(editor, id)).toEqual(arc(45, 45));
  });

  it('becomes whole where the ends meet', () => {
    const editor = newEditor();
    const id = add(editor, arc(30, 300));
    turn(editor, 'end', [
      [0, 0.5],
      [30, 0.5],
    ]);
    expect(recipe(editor, id)).toEqual(arc(30, 360));
    ok(editor, { type: 'undo' });
    turn(editor, 'start', [
      [-10, 0.5],
      [-30, 0.5],
    ]);
    expect(recipe(editor, id)).toEqual(arc(330, 360));
    ok(editor, { type: 'undo' });
    // Past the start the sweep begins again.
    turn(editor, 'end', [
      [30, 0.5],
      [35, 0.5],
    ]);
    expect(recipe(editor, id)).toEqual(arc(30, 5));
    // A shown start that is whole within the rounding of its flip.
    const flipped = add(editor, { ...arc(128.2, 21.8), flipX: true });
    const { start } = shown(editor, flipped);
    expect(start).not.toBe(30);
    expect(start).toBeCloseTo(30, 9);
    turn(editor, 'end', [[30, 0.5]]);
    expect(recipe(editor, flipped).sweep).toBe(360);
  });

  it('stores a flipped arc without the noise of its start, and keeps the flips', () => {
    const editor = newEditor();
    const id = add(editor, { ...arc(128.2, 21.8), flipX: true });
    turn(editor, 'end', [[120, 0.5]]);
    expect(recipe(editor, id)).toMatchObject({ sweep: 90, flipX: true });
    expect(shown(editor, id).start).toBeCloseTo(30, 9);
    // Without the rounding it would be 89.99999999999999.
    turn(editor, 'start', [[60, 0.5]]);
    expect(recipe(editor, id)).toMatchObject({ sweep: 60, flipX: true });
    expect(shown(editor, id).start).toBeCloseTo(60, 9);
  });

  it('leaves no trace when dragged out and back', () => {
    for (const shape of [
      null,
      arc(100.5, 100.5, 0.125),
      { ...arc(10.25, 50), flipY: true as const },
    ]) {
      for (const handle of ['end', 'start', 'ratio'] as const) {
        const editor = newEditor();
        const id = add(editor, shape);
        const before = editor.query({ type: 'document' });
        const from = handles(editor)![handle];
        const unit = unitOf(from, FRAME);
        const out =
          handle === 'ratio'
            ? onEllipse(unit.angle, unit.fraction + 0.25)
            : onEllipse(unit.angle + 40, unit.fraction);
        send(editor, 'pointerdown', from);
        send(editor, 'pointermove', out);
        expect(nodeOf(editor, id)).not.toEqual(before.nodes[id]);
        const back =
          handle === 'ratio'
            ? onEllipse(unit.angle, unit.fraction + 0.004)
            : onEllipse(unit.angle - 0.4, unit.fraction);
        send(editor, 'pointermove', back);
        expect(nodeOf(editor, id)).toEqual(before.nodes[id]);
        send(editor, 'pointerup', back);
        expect(nodeOf(editor, id)).toEqual(before.nodes[id]);
        expect(depth(editor)).toBe(1);
      }
    }
  });

  it('keeps a whole ring whole under a movement of less than half a degree', () => {
    const editor = newEditor();
    // Large, so that 0.3 degrees are more than the 4 pixels of a click.
    const frame = { x: 0, y: 0, width: 3000, height: 3000 };
    const id = add(editor, arc(100.5, 360, 0.5), frame);
    const { end } = handles(editor)!;
    const { angle, fraction } = unitOf(end, frame);
    const to = onEllipse(angle + 0.3, fraction, frame);
    expect(distance(end, to)).toBeGreaterThan(4);
    drag(editor, [end, to]);
    expect(recipe(editor, id)).toEqual(arc(100.5, 360, 0.5));
    expect(depth(editor)).toBe(1);
  });

  it('is taken back by Escape', () => {
    const editor = newEditor();
    const id = add(editor, null);
    send(editor, 'pointerdown', handles(editor)!.end);
    send(editor, 'pointermove', onEllipse(90, 0.5));
    expect(nodeOf(editor, id).type).toBe('path');
    key(editor, 'keydown', 'Escape');
    expect(nodeOf(editor, id).type).toBe('ellipse');
    expect(depth(editor)).toBe(1);
    send(editor, 'pointerup', onEllipse(90, 0.5));
    expect(nodeOf(editor, id).type).toBe('ellipse');
  });

  it('goes on through a lost pointer capture (H5)', () => {
    const editor = newEditor();
    const id = add(editor, null);
    const canvas = {
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      clientLeft: 0,
      clientTop: 0,
      setPointerCapture: () => undefined,
      focus: () => undefined,
    };
    const input = new CanvasInput(
      editor,
      () => 800,
      () => canvas,
    );
    const keys = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
    const pointer = ({ x, y }: PagePoint, buttons: number) => ({
      ...keys,
      type: '',
      button: 0,
      buttons,
      pointerId: 1,
      clientX: x,
      clientY: y,
      currentTarget: canvas,
      preventDefault: () => undefined,
    });
    input.pointerDown(pointer(handles(editor)!.end, 1));
    input.pointerMove(pointer(onEllipse(60, 0.5), 1));
    input.lostPointerCapture({ ...keys, pointerId: 1 });
    input.pointerMove(pointer(onEllipse(90, 0.5), 1));
    expect(recipe(editor, id)).toEqual(arc(0, 90));
    input.pointerUp(pointer(onEllipse(90, 0.5), 0));
    expect(recipe(editor, id)).toEqual(arc(0, 90));
    expect(depth(editor)).toBe(2);
    // A pointer that the browser cancels takes the drag back.
    input.pointerDown(pointer(handles(editor)!.end, 1));
    input.pointerMove(pointer(onEllipse(150, 0.5), 1));
    expect(recipe(editor, id)).toEqual(arc(0, 150));
    input.pointerCancel(pointer(onEllipse(150, 0.5), 0));
    expect(recipe(editor, id)).toEqual(arc(0, 90));
    expect(depth(editor)).toBe(2);
  });
});
