import { createEditor, type Editor, type PagePoint } from '@vector-studio/editor-core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { SelectionOverlay } from '../../apps/next-host/src/overlay.js';
import { handleCursorCss } from '../../apps/next-host/src/v28-handle-cursor.js';
import {
  spacingCursorAt,
  type SpacingPointerState,
} from '../../apps/next-host/src/v148-spacing-handles.js';

// V-148 contract (docs/plans/viz-v148-spacing-handles-contract.md), section 5: the host's drawing
// of the gap and padding handles, and the cursor over them. The browser spec covers the rest.

/** A row 200 × 160 at (100, 100) with paddings 20, 30, 40, 50, a gap of 40 and two children. */
function scene({ rotation = 0, radius = 0, left = 50 } = {}): Editor {
  const editor = createEditor();
  const run = (command: Parameters<Editor['execute']>[0]) => {
    const result = editor.execute(command);
    if (!result.ok) throw new Error(result.code);
    return result.ids;
  };
  const [frame] = run({
    type: 'createFrame',
    frame: { x: 100, y: 100, width: 200, height: 160 },
    name: 'Row',
  });
  for (const x of [110, 160]) {
    run({ type: 'createRectangle', frame: { x, y: 110, width: 30, height: 40 }, parent: frame! });
  }
  run({ type: 'addAutoLayout', ids: [frame!] });
  run({
    type: 'setLayout',
    ids: [frame!],
    autoLayout: { direction: 'horizontal', gap: 40, padding: [20, 30, 40, left] },
    layoutSizing: { horizontal: 'fixed', vertical: 'fixed' },
  });
  run({
    type: 'setFrames',
    frames: [{ id: frame!, frame: { x: 100, y: 100, width: 200, height: 160 }, rotation }],
  });
  if (radius > 0) {
    const cornerRadii = [radius, radius, radius, radius] as const;
    run({ type: 'setStyle', ids: [frame!], style: { cornerRadii } });
  }
  run({ type: 'setSelection', ids: [frame!] });
  return editor;
}

const attributes = (tag: string) =>
  Object.fromEntries(
    [...tag.matchAll(/([\w-]+)="([^"]*)"/gu)].map((a): [string, string] => [a[1]!, a[2]!]),
  );

/** The overlay with the pointer at `place`, in CSS px, which are page units here. */
function draw(editor: Editor, state: Partial<SpacingPointerState>) {
  const value = { place: null, held: false, press: null, dragged: false, ...state };
  const handles = editor.query({ type: 'spacingHandles' });
  const html = renderToString(
    createElement(SelectionOverlay, {
      snapshot: editor.getSnapshot(),
      handles: editor.query({ type: 'handles' }),
      cornerHandles: editor.query({ type: 'cornerHandles' }),
      spacing:
        handles === null
          ? null
          : {
              handles,
              pointer: {
                subscribe: () => () => undefined,
                get: () => value,
                onPointer: () => undefined,
                onPointerLeave: () => undefined,
              },
            },
      width: 600,
      height: 500,
    }),
  );
  const tags = (id: string) =>
    [...html.matchAll(new RegExp(`<\\w+ data-testid="${id}"[^>]*>`, 'gu'))].map((m) =>
      attributes(m[0]),
    );
  return {
    html,
    bars: tags('spacing-handle').map((bar) => [
      bar['data-kind'],
      bar['data-index'],
      bar['data-value'],
    ]),
    bands: tags('spacing-band').map((band) => [band['data-kind'], band['data-index']]),
    outlines: tags('spacing-band').map((band) => band.points),
    label: /data-testid="spacing-label".*?<text[^>]*>([^<]*)</u.exec(html)?.[1] ?? null,
  };
}

const BARS = [
  ['padding', '0', '20'],
  ['padding', '1', '30'],
  ['padding', '2', '40'],
  ['padding', '3', '50'],
  ['gap', '0', '40'],
];
const send = (
  editor: Editor,
  kind: 'pointerdown' | 'pointermove',
  point: PagePoint,
  keys: { alt?: boolean } = {},
) =>
  editor.execute({
    type: 'input',
    event: {
      kind,
      point,
      modifiers: { shift: false, alt: false, meta: false, ctrl: false, ...keys },
    },
  });

describe('V148-U1 the bars', () => {
  test('show for a pointer within 8 px of the box, with no button held', () => {
    const editor = scene();
    expect(draw(editor, { place: { x: 200, y: 230 } }).bars).toEqual(BARS);
    expect(draw(editor, { place: { x: 93, y: 180 } }).bars).toEqual(BARS);
    expect(draw(editor, { place: { x: 91, y: 180 } }).bars).toEqual([]);
    expect(draw(editor, { place: null }).bars).toEqual([]);
    expect(draw(editor, { place: { x: 200, y: 230 }, held: true }).bars).toEqual([]);
  });

  test('are 14 × 4 with a white edge, along their side, between the outline and the corners', () => {
    const { html } = draw(scene(), { place: { x: 200, y: 230 } });
    const groups = [...html.matchAll(/<g transform="([^"]*)"><rect ([^>]*)>.*?<rect ([^>]*)>/gu)];
    expect(groups.map((group) => group[1])).toEqual([
      'translate(200 116) rotate(180)',
      'translate(284 180) rotate(90)',
      'translate(200 240) rotate(180)',
      'translate(125 180) rotate(90)',
      'translate(200 140) rotate(90)',
    ]);
    expect(attributes(groups[0]![2]!)).toMatchObject({ width: '17', height: '7', fill: '#fff' });
    expect(attributes(groups[0]![3]!)).toMatchObject({
      width: '14',
      height: '4',
      rx: '2',
      fill: '#c2188f',
    });
    const at = (id: string) => html.indexOf(`data-testid="${id}"`);
    expect(at('selection')).toBeLessThan(at('spacing-handles'));
    expect(at('spacing-handles')).toBeLessThan(at('corner-handles'));
  });

  test('show during a drag wherever the pointer is', () => {
    const editor = scene();
    send(editor, 'pointerdown', { x: 125, y: 180 });
    expect(draw(editor, { place: null, held: true }).bars).toEqual(BARS);
  });
});

describe('V148-U2 the tinted area and the label', () => {
  test('tint what a press would take', () => {
    const editor = scene();
    const over = draw(editor, { place: { x: 126, y: 180 } });
    expect(over.bands).toEqual([['padding', '3']]);
    expect(over.outlines).toEqual(['100,100 150,100 150,260 100,260']);
    expect(over.label).toBeNull();
    expect(draw(editor, { place: { x: 200, y: 141 } }).bands).toEqual([['gap', '0']]);
    expect(draw(editor, { place: { x: 200, y: 200 } }).bands).toEqual([]);
  });

  test('tint nothing where a corner radius handle wins', () => {
    const editor = scene({ radius: 80, left: 160 });
    expect(editor.query({ type: 'cornerHandles' })!.points[0]).toEqual({ x: 180, y: 180 });
    expect(editor.query({ type: 'spacingHandles' })!.padding[3]!.point).toEqual({ x: 180, y: 180 });
    expect(draw(editor, { place: { x: 180, y: 180 } }).bands).toEqual([]);
  });

  test('tint every side that the drag writes, and show its value after 4 pixels', () => {
    const editor = scene();
    send(editor, 'pointerdown', { x: 125, y: 180 }, { alt: true });
    const still = draw(editor, { place: { x: 125, y: 180 }, held: true });
    expect(still.bands).toEqual([
      ['padding', '1'],
      ['padding', '3'],
    ]);
    expect(still.label).toBeNull();
    send(editor, 'pointermove', { x: 135, y: 180 }, { alt: true });
    const moved = draw(editor, { place: { x: 135, y: 180 }, held: true, dragged: true });
    expect(moved.bands).toHaveLength(2);
    expect(moved.label).toBe('60');
  });
});

describe('V148-U3 the cursor', () => {
  test('points along the drag, turned with the frame', () => {
    const handles = scene().query({ type: 'spacingHandles' })!;
    const angle = (x: number, y: number) => spacingCursorAt(handles, { x, y }, 1);
    expect(angle(200, 116)).toEqual({ kind: 'spacing', angle: 90 });
    expect(angle(200, 240)).toEqual({ kind: 'spacing', angle: 90 });
    expect(angle(284, 180)).toEqual({ kind: 'spacing', angle: 0 });
    expect(angle(200, 140)).toEqual({ kind: 'spacing', angle: 0 });
    expect(angle(200, 180)).toBeNull();
    expect(angle(133, 180)).not.toBeNull();
    expect(angle(133.1, 180)).toBeNull();
    const turned = scene({ rotation: Math.PI / 6 }).query({ type: 'spacingHandles' })!;
    expect(spacingCursorAt(turned, turned.padding[3]!.point, 1)!.angle).toBeCloseTo(30, 9);
    expect(handleCursorCss({ kind: 'spacing', angle: 30 })).toBe(
      handleCursorCss({ kind: 'resize', angle: 30 }),
    );
  });
});
