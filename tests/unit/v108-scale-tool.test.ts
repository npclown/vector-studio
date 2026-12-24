import type { Frame, NodeV8 } from '@vector-studio/model';
import { EditorProvider, EditorToolbar, ToolbarPrimaryRow } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type CommandResult,
  type Editor,
  type EditorOptions,
  type Modifiers,
} from '../../packages/editor-core/src/index.js';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import { contextClickSelects } from '../../packages/ui/src/context-menu-model.js';
import { hasIcon } from '../../packages/ui/src/icons.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { mayPickGuide } from '../../apps/next-host/src/v38-rulers-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';

// V-108 (docs/plans/viz-v108-scale-tool-contract.md), sections 3 and 4: the scale tool through
// editor `input`, V108-A05, and its controls, V108-A06.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const alt: Modifiers = { ...none, alt: true };
const shift: Modifiers = { ...none, shift: true };
const red = { r: 1, g: 0, b: 0, a: 1 };
const black = { r: 0, g: 0, b: 0, a: 1 };

type XY = readonly [number, number];

function editor(options: Partial<EditorOptions> = {}): Editor {
  const target = createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    ...options,
  });
  ok(target, { type: 'setSnapping', enabled: true });
  return target;
}

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

function pointer(
  target: Editor,
  kind: 'pointerdown' | 'pointermove' | 'pointerup',
  [x, y]: XY,
  modifiers: Modifiers = none,
) {
  ok(target, { type: 'input', event: { kind, point: { x, y }, modifiers } });
}

function key(target: Editor, name: string, code?: string): CommandResult {
  return target.execute({
    type: 'input',
    event: { kind: 'keydown', key: name, ...(code === undefined ? {} : { code }), modifiers: none },
  });
}

function drag(target: Editor, from: XY, to: XY, modifiers: Modifiers = none) {
  pointer(target, 'pointerdown', from, modifiers);
  pointer(target, 'pointermove', to, modifiers);
  pointer(target, 'pointerup', to, modifiers);
}

const node = (target: Editor, id: string): NodeV8 => target.query({ type: 'node', id })!;
const frameOf = (target: Editor, id: string): Frame => node(target, id).frame;
const snapshot = (target: Editor) => target.getSnapshot();
const undoDepth = (target: Editor) => snapshot(target).history.undoDepth;
const box = (x: number, y: number, width: number, height: number): Frame => ({
  x,
  y,
  width,
  height,
});

function near(actual: Frame, expected: Frame) {
  for (const field of ['x', 'y', 'width', 'height'] as const) {
    expect(actual[field], field).toBeCloseTo(expected[field], 9);
  }
}

const stroke = (width: number) => ({
  color: black,
  width,
  cap: 'butt' as const,
  join: 'miter' as const,
  miterLimit: 4,
  dash: null,
});

function rect(target: Editor, frame: Frame, parent?: string) {
  return ok(target, {
    type: 'createRectangle',
    frame,
    fill: red,
    stroke: stroke(2),
    ...(parent === undefined ? {} : { parent }),
  })[0]!;
}

const widthOf = (target: Editor, id: string) =>
  (node(target, id) as Extract<NodeV8, { type: 'rectangle' }>).stroke!.width;

/** One selected 100 by 50 rectangle with a 2 px stroke, and the scale tool. */
function scaling(frame: Frame = box(0, 0, 100, 50), options: Partial<EditorOptions> = {}) {
  const target = editor(options);
  const id = rect(target, frame);
  ok(target, { type: 'setSelection', ids: [id] });
  ok(target, { type: 'setTool', tool: 'scale' });
  return { target, id };
}

describe('V108-A05: the tool', () => {
  it('is set by K, also with a Korean layout, and V returns to select', () => {
    const target = editor();
    expect(key(target, 'k')).toMatchObject({ ok: true, consumed: true });
    expect(snapshot(target).tool).toBe('scale');
    key(target, 'v');
    expect(snapshot(target).tool).toBe('select');
    key(target, 'ㅏ', 'KeyK');
    expect(snapshot(target).tool).toBe('scale');
  });

  const corners: [string, XY, XY, Frame][] = [
    ['bottom right', [100, 50], [200, 100], box(0, 0, 200, 100)],
    ['top left', [0, 0], [50, 25], box(50, 25, 50, 25)],
    ['top right', [100, 0], [200, -50], box(0, -50, 200, 100)],
    ['bottom left', [0, 50], [-100, 100], box(-100, 0, 200, 100)],
    // The larger of the two axis scales sets the factor.
    ['bottom right, mostly sideways', [100, 50], [300, 60], box(0, 0, 300, 150)],
    ['bottom right, one axis shrinking', [100, 50], [50, 100], box(0, 0, 200, 100)],
  ];
  it.each(corners)('scales from the %s corner about the opposite one', (_, from, to, expected) => {
    const { target, id } = scaling();
    drag(target, from, to);
    near(frameOf(target, id), expected);
    expect(widthOf(target, id)).toBeCloseTo((2 * expected.width) / 100, 9);
  });

  const edges: [string, XY, XY, Frame][] = [
    // An edge scales by its own axis about the middle of the opposite edge.
    ['right', [100, 25], [200, 25], box(0, -25, 200, 100)],
    ['left', [0, 25], [50, 25], box(50, 12.5, 50, 25)],
    ['bottom', [50, 50], [50, 100], box(-50, 0, 200, 100)],
    ['top', [50, 0], [50, -50], box(-50, -50, 200, 100)],
  ];
  it.each(edges)('scales from the %s edge', (_, from, to, expected) => {
    const { target, id } = scaling();
    drag(target, from, to);
    near(frameOf(target, id), expected);
  });

  it('scales about the centre with Alt, and Shift changes nothing', () => {
    const { target, id } = scaling();
    drag(target, [100, 50], [150, 75], alt);
    near(frameOf(target, id), box(-50, -25, 200, 100));
    ok(target, { type: 'undo' });
    drag(target, [100, 50], [200, 100], shift);
    near(frameOf(target, id), box(0, 0, 200, 100));
  });

  it('stops at the smallest factor instead of flipping', () => {
    const { target, id } = scaling();
    drag(target, [100, 50], [-300, -200]);
    near(frameOf(target, id), box(0, 0, 1, 0.5));
    expect(widthOf(target, id)).toBeCloseTo(0.02, 9);
  });

  it('does not snap', () => {
    const { target, id } = scaling();
    rect(target, box(0, 200, 151, 10));
    ok(target, { type: 'setSelection', ids: [id] });
    drag(target, [100, 50], [150, 75]);
    near(frameOf(target, id), box(0, 0, 150, 75));
    expect(snapshot(target).snap).toBeNull();
  });

  it('does not scale an axis or a box of size 0', () => {
    const target = editor();
    const line = ok(target, {
      type: 'createLine',
      start: { x: 0, y: 0 },
      end: { x: 100, y: 0 },
      stroke: stroke(2),
    })[0]!;
    ok(target, { type: 'setSelection', ids: [line] });
    ok(target, { type: 'setTool', tool: 'scale' });
    // The corner of a flat box: only its x axis counts.
    drag(target, [100, 0], [200, 80]);
    near(frameOf(target, line), box(0, 0, 200, 0));
    expect((node(target, line) as Extract<NodeV8, { type: 'line' }>).stroke!.width).toBe(4);
    // A drag along the flat axis alone scales nothing: neither the size nor the stroke.
    for (const to of [
      [100, 60],
      [100, -60],
    ] as const) {
      drag(target, [100, 0], [100, to[1]]);
      const now = node(target, line) as Extract<NodeV8, { type: 'line' }>;
      expect([now.frame.width, now.frame.height, now.stroke!.width]).toEqual([200, 0, 4]);
    }
  });

  it('scales a rotated layer in its own axes about its opposite corner', () => {
    const { target, id } = scaling(box(0, 0, 100, 100));
    ok(target, { type: 'rotateNodes', ids: [id], angle: Math.PI / 2 });
    // The node's own bottom-right corner is at the page's bottom left, its top-left at the top
    // right.
    drag(target, [0, 100], [-100, 200]);
    const after = node(target, id);
    expect(after.rotation).toBeCloseTo(Math.PI / 2, 12);
    near(after.frame, box(-100, 0, 200, 200));
    expect(widthOf(target, id)).toBeCloseTo(4, 9);
  });

  it('scales the curve box of a path, which lies inside its frame', () => {
    const target = editor();
    const id = ok(target, {
      type: 'createPath',
      verbs: ['move', 'cubic'],
      points: [0, 0, 0, 100, 100, 100, 100, 0],
      fill: null,
      stroke: stroke(2),
    })[0]!;
    ok(target, { type: 'setSelection', ids: [id] });
    ok(target, { type: 'setTool', tool: 'scale' });
    const corners = () => target.query({ type: 'handles' })!.corners;
    const [topLeft, , bottomRight] = corners();
    const width = bottomRight.x - topLeft.x;
    const height = bottomRight.y - topLeft.y;
    expect(height).toBeLessThan(frameOf(target, id).height);
    drag(target, [bottomRight.x, bottomRight.y], [bottomRight.x + width, bottomRight.y + height]);
    const [movedTopLeft, , movedBottomRight] = corners();
    expect(movedTopLeft.x).toBeCloseTo(topLeft.x, 9);
    expect(movedTopLeft.y).toBeCloseTo(topLeft.y, 9);
    expect(movedBottomRight.x).toBeCloseTo(topLeft.x + 2 * width, 9);
    expect(movedBottomRight.y).toBeCloseTo(topLeft.y + 2 * height, 9);
    expect(frameOf(target, id).height).toBeCloseTo(200, 9);
  });

  it('scales several layers in the selection box', () => {
    const target = editor();
    const a = rect(target, box(0, 0, 50, 50));
    const b = rect(target, box(50, 50, 50, 50));
    ok(target, { type: 'rotateNodes', ids: [b], angle: Math.PI });
    ok(target, { type: 'setSelection', ids: [a, b] });
    ok(target, { type: 'setTool', tool: 'scale' });
    drag(target, [100, 100], [200, 200]);
    near(frameOf(target, a), box(0, 0, 100, 100));
    near(frameOf(target, b), box(100, 100, 100, 100));
    expect(widthOf(target, a)).toBeCloseTo(4, 9);
    expect(widthOf(target, b)).toBeCloseTo(4, 9);
  });

  it('is not held by size limits, which scale too', () => {
    const { target, id } = scaling();
    ok(target, { type: 'setLayout', ids: [id], layoutLimits: { maxWidth: 120 } });
    drag(target, [100, 50], [200, 100]);
    near(frameOf(target, id), box(0, 0, 200, 100));
    expect(node(target, id).layoutLimits).toEqual({ maxWidth: 240 });
  });

  it('scales from the state before the drag on every move, Escape restores it, one undo step', () => {
    const { target, id } = scaling();
    const before = snapshot(target).document;
    const depth = undoDepth(target);
    pointer(target, 'pointerdown', [100, 50]);
    for (const to of [
      [150, 75],
      [300, 150],
      [200, 100],
    ] as const) {
      pointer(target, 'pointermove', to);
      near(frameOf(target, id), box(0, 0, to[0], to[1]));
      expect(widthOf(target, id)).toBeCloseTo(to[0] / 50, 9);
    }
    key(target, 'Escape');
    expect(snapshot(target).document).toBe(before);
    pointer(target, 'pointerup', [200, 100]);
    expect(undoDepth(target)).toBe(depth);

    drag(target, [100, 50], [200, 100]);
    expect(undoDepth(target)).toBe(depth + 1);
    ok(target, { type: 'undo' });
    expect(snapshot(target).document).toBe(before);
  });

  /** An auto-layout row of an item and a card; the card holds a free badge. */
  function row() {
    const target = editor();
    const frame = (at: Frame, parent?: string) =>
      ok(target, {
        type: 'createFrame',
        frame: at,
        fill: null,
        stroke: null,
        ...(parent === undefined ? {} : { parent }),
      })[0]!;
    const outer = frame(box(0, 0, 200, 80));
    const item = rect(target, box(0, 0, 40, 40), outer);
    const card = frame(box(60, 0, 80, 60), outer);
    ok(target, { type: 'addAutoLayout', ids: [outer] });
    ok(target, {
      type: 'setLayout',
      ids: [outer],
      autoLayout: { direction: 'horizontal', gap: 10, padding: [5, 5, 5, 5] },
      layoutSizing: { horizontal: 'fixed', vertical: 'fixed' },
    });
    const at = frameOf(target, card);
    const badge = rect(target, box(at.x + 10, at.y + 5, 10, 10), card);
    return { target, outer, item, card, badge };
  }

  it('does not compound when one root moves the parent of another (auto layout)', () => {
    // The selection box of the item and the badge runs from (5, 5) to (75, 45).
    const through = (moves: readonly XY[], release: boolean) => {
      const made = row();
      expect(frameOf(made.target, made.badge)).toEqual(box(10, 5, 10, 10));
      ok(made.target, { type: 'setSelection', ids: [made.item, made.badge] });
      ok(made.target, { type: 'setTool', tool: 'scale' });
      pointer(made.target, 'pointerdown', [75, 45]);
      for (const to of moves) pointer(made.target, 'pointermove', to);
      if (release) pointer(made.target, 'pointerup', moves.at(-1)!);
      return made;
    };
    const command = row();
    ok(command.target, {
      type: 'scaleNodes',
      ids: [command.item, command.badge],
      factor: 1.5,
      origin: { x: 5, y: 5 },
    });
    const expected = snapshot(command.target).document.nodes;
    expect(frameOf(command.target, command.item)).toEqual(box(5, 5, 60, 60));
    const to: XY = [110, 65];
    const far: XY = [215, 125];
    for (const moves of [[to], [far, to], [to, far, [40, 20], to]] as const) {
      for (const release of [false, true]) {
        const made = through(moves, release);
        expect(snapshot(made.target).document.nodes, `${moves.length} ${release}`).toEqual(
          expected,
        );
      }
    }
  });

  it('records nothing when the drag returns to its start', () => {
    for (const made of [scaling().target, row()] as const) {
      const target = 'target' in made ? made.target : made;
      let from: XY = [100, 50];
      if ('target' in made) {
        ok(target, { type: 'setSelection', ids: [made.item, made.badge] });
        ok(target, { type: 'setTool', tool: 'scale' });
        from = [75, 45];
      }
      const before = snapshot(target).document;
      const depth = undoDepth(target);
      pointer(target, 'pointerdown', from);
      pointer(target, 'pointermove', [from[0] * 2.3, from[1] * 2.3]);
      expect(snapshot(target).document).not.toBe(before);
      pointer(target, 'pointermove', [from[0] * 0.4, from[1] * 0.4]);
      pointer(target, 'pointermove', from);
      pointer(target, 'pointerup', from);
      expect(snapshot(target).document).toBe(before);
      expect(undoDepth(target)).toBe(depth);
    }
  });

  it('scales an absolute child of an auto-layout frame once over several moves', () => {
    const { target, outer } = row();
    const pin = rect(target, box(0, 0, 10, 10), outer);
    ok(target, { type: 'setLayout', ids: [pin], layoutPosition: 'absolute' });
    ok(target, { type: 'setFrames', frames: [{ id: pin, frame: box(150, 30, 10, 10) }] });
    ok(target, {
      type: 'setNodeProps',
      id: pin,
      props: { constraints: { horizontal: 'end', vertical: 'center' } },
    });
    ok(target, { type: 'setSelection', ids: [outer] });
    ok(target, { type: 'setTool', tool: 'scale' });
    pointer(target, 'pointerdown', [200, 80]);
    for (const factor of [1.5, 3, 2]) {
      pointer(target, 'pointermove', [200 * factor, 80 * factor]);
      near(frameOf(target, pin), box(150 * factor, 30 * factor, 10 * factor, 10 * factor));
    }
    pointer(target, 'pointerup', [400, 160]);
    near(frameOf(target, pin), box(300, 60, 20, 20));
    near(frameOf(target, outer), box(0, 0, 400, 160));
  });

  it('has no corner radius handles (V-107): a press where one lies moves the layer', () => {
    const { target, id } = scaling(box(0, 0, 100, 100));
    expect(target.query({ type: 'cornerHandles' })).toBeNull();
    ok(target, { type: 'setTool', tool: 'select' });
    const shown = target.query({ type: 'cornerHandles' });
    expect(shown).not.toBeNull();
    ok(target, { type: 'setTool', tool: 'scale' });
    // A square corner's handle lies 16 screen pixels inside it.
    drag(target, [16, 16], [36, 36]);
    near(frameOf(target, id), box(20, 20, 100, 100));
    expect(node(target, id)).toMatchObject({ cornerRadii: [0, 0, 0, 0] });
    // The same drag with the select tool rounds the corners instead.
    ok(target, { type: 'undo' });
    ok(target, { type: 'setTool', tool: 'select' });
    drag(target, [16, 16], [36, 36]);
    near(frameOf(target, id), box(0, 0, 100, 100));
    expect(
      (node(target, id) as Extract<NodeV8, { type: 'rectangle' }>).cornerRadii[0],
    ).toBeGreaterThan(0);
  });

  it('stays active after a drag, with returnToSelect too', () => {
    const { target } = scaling(box(0, 0, 100, 50), { returnToSelect: true });
    drag(target, [100, 50], [200, 100]);
    expect(snapshot(target).tool).toBe('scale');
  });

  it('selects, moves and rotates as the select tool does', () => {
    const { target, id } = scaling();
    const other = rect(target, box(300, 0, 40, 40));
    ok(target, { type: 'setSelection', ids: [id] });
    // A click selects, Shift adds, a click on empty canvas clears.
    drag(target, [320, 20], [320, 20]);
    expect(snapshot(target).selection).toEqual([other]);
    drag(target, [50, 25], [50, 25], shift);
    expect(snapshot(target).selection).toEqual([other, id]);
    drag(target, [500, 500], [500, 500]);
    expect(snapshot(target).selection).toEqual([]);
    // A marquee selects.
    drag(target, [290, -10], [350, 50]);
    expect(snapshot(target).selection).toEqual([other]);
    // A drag of the body moves without scaling.
    drag(target, [320, 20], [330, 30]);
    near(frameOf(target, other), box(310, 10, 40, 40));
    expect(widthOf(target, other)).toBe(2);
    // The zone outside a corner rotates.
    drag(target, [355, 55], [305, 55]);
    expect(node(target, other).rotation).not.toBe(0);
    expect(frameOf(target, other).width).toBe(40);
    // Tab goes to the sibling.
    ok(target, { type: 'setSelection', ids: [id] });
    key(target, 'Tab');
    expect(snapshot(target).selection).toEqual([other]);
  });

  it('lets a right click select and a guide be picked up, as in the select tool', () => {
    const { target } = scaling();
    expect(contextClickSelects(snapshot(target), null, { x: 500, y: 500 })).toBe(true);
    ok(target, { type: 'setTool', tool: 'rectangle' });
    expect(contextClickSelects(snapshot(target), null, { x: 500, y: 500 })).toBe(false);
    const state = { busy: false, corners: null, camera: { position: { x: 0, y: 0 }, zoom: 1 } };
    expect(mayPickGuide({ ...state, tool: 'scale' }, 10, 10)).toBe(true);
    expect(mayPickGuide({ ...state, tool: 'rectangle' }, 10, 10)).toBe(false);
  });

  it('starts no edit mode from a double click; Enter switches to the select tool', () => {
    const target = editor();
    const label = ok(target, {
      type: 'createText',
      frame: box(0, 0, 100, 20),
      runs: [{ text: 'abcd', family: 'Inter', size: 10, color: black }],
      sizing: 'fixed',
    })[0]!;
    const curve = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line', 'close'],
      points: [0, 100, 100, 100, 100, 200],
      fill: red,
    })[0]!;
    const picture = rect(target, box(200, 0, 100, 100));
    ok(target, { type: 'setImageFill', ids: [picture], asset: makeAsset(1) });
    const inner = rect(target, box(420, 20, 20, 20));
    const outer = ok(target, {
      type: 'groupNodes',
      ids: [inner, rect(target, box(460, 20, 20, 20))],
      kind: 'group',
    })[0]!;
    ok(target, { type: 'setTool', tool: 'scale' });
    const double = (at: XY) =>
      target.execute({
        type: 'input',
        event: { kind: 'doubleclick', point: { x: at[0], y: at[1] }, modifiers: none },
      });
    for (const [x, y, id] of [
      [10, 10, label],
      [90, 120, curve],
      [250, 50, picture],
    ] as const) {
      const at = [x, y] as const;
      drag(target, at, at);
      double(at);
      const now = snapshot(target);
      expect(now.selection).toEqual([id]);
      expect([now.textEdit, now.pathEdit, now.imageCrop, now.tool]).toEqual([
        null,
        null,
        null,
        'scale',
      ]);
    }
    // A group is still entered.
    double([430, 30]);
    expect(snapshot(target).scope).toBe(outer);
    expect(snapshot(target).selection).toEqual([inner]);
    // Enter on a text starts editing in the select tool, as from every tool.
    ok(target, { type: 'setScope', id: null });
    ok(target, { type: 'setSelection', ids: [label] });
    key(target, 'Enter');
    expect(snapshot(target).tool).toBe('select');
    expect(snapshot(target).textEdit).not.toBeNull();
  });
});

describe('V108-A06: controls', () => {
  const markup = (component: Parameters<typeof createElement>[0]) =>
    renderToString(createElement(EditorProvider, { editor: editor() }, createElement(component)));

  it('shows the Scale button right after Select in the studio toolbar', () => {
    const html = markup(EditorToolbar);
    const select = html.indexOf('data-testid="tool-select"');
    const scale = html.indexOf('data-testid="tool-scale"');
    const rectangle = html.indexOf('data-testid="tool-rectangle"');
    expect(select).toBeGreaterThan(-1);
    expect(scale).toBeGreaterThan(select);
    expect(rectangle).toBeGreaterThan(scale);
    const button = html.slice(html.lastIndexOf('<button', scale), html.indexOf('</button>', scale));
    expect(button).toContain('aria-label="Scale (K)"');
    expect(button).toContain('title="Scale (K)"');
    expect(hasIcon('scale')).toBe(true);
  });

  it('is not in the M8 row', () => {
    const html = markup(ToolbarPrimaryRow);
    expect(html).toContain('data-testid="tool-select"');
    expect(html).not.toContain('data-testid="tool-scale"');
  });

  it('is in the shortcut list and the command search', () => {
    const target = editor();
    const keymap = target.query({ type: 'keymap' });
    const tools = shortcutGroups(keymap).find((group) => group.title === 'Tools')!;
    expect(tools.rows.find((row) => row.label === 'Scale')).toEqual({
      label: 'Scale',
      chords: ['K'],
    });
    const entry = commandEntries(snapshot(target)).find((item) => item.label === 'Scale')!;
    expect(entry).toMatchObject({ shortcut: 'K', disabled: false });
    entry.run((command) => target.execute(command));
    expect(snapshot(target).tool).toBe('scale');
  });
});
