import {
  createCounterIdSource,
  createEditor,
  type Color,
  type Command,
  type Editor,
  type Gradient,
  type GradientSlot,
} from '@vector-studio/editor-core';
import type { DocumentV8 } from '@vector-studio/model';
import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SelectionOverlay } from '../../apps/next-host/src/overlay.js';
import { gradientCursorAt } from '../../apps/next-host/src/v91-gradient-handles.js';
import { contextClickSelects } from '../../packages/ui/src/context-menu-model.js';
import { gradientEditTarget } from '../../packages/ui/src/gradient-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-91 contract (docs/plans/viz-v91-gradient-handles-contract.md), section 5: the panel's button
// and what the host draws in gradient edit mode (V91-A05, and A03's right click).

const RED: Color = { r: 1, g: 0, b: 0, a: 1 };
const FADED: Color = { r: 0, g: 0, b: 1, a: 0 };
const paint: Gradient = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: FADED },
  ],
  spread: 'pad',
};
const NONE = { shift: false, alt: false, meta: false, ctrl: false };
const FILL: GradientSlot = { kind: 'fill', index: 0 };

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const make = () =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout() });
const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });

function shape(target: Editor, x = 0): string {
  const [id] = ok(target, { type: 'createRectangle', frame: { x, y: 0, width: 200, height: 100 } });
  ok(target, { type: 'setStyle', ids: [id!], style: { fill: paint } });
  return id!;
}
function text(target: Editor): string {
  const [id] = ok(target, {
    type: 'createText',
    frame: { x: 0, y: 0, width: 0, height: 0 },
    runs: [{ text: 'abcd', family: 'Arial', size: 40, color: RED }],
    sizing: 'autoWidth',
  });
  ok(target, { type: 'setTextStyle', id: id!, start: 1, end: 3, style: { color: paint } });
  return id!;
}

const html = (target: Editor) =>
  renderToString(
    createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)),
  ).replaceAll('<!-- -->', '');
/** The toggles: accessible name, whether pressed, whether disabled, and the visible words. */
const toggles = (target: Editor) =>
  [...html(target).matchAll(/<button([^>]*gradient-edit"[^>]*)>([^<]*)</gu)].map(
    ([, attributes, words]) => [
      /aria-label="([^"]*)"/u.exec(attributes!)![1],
      attributes!.includes('aria-pressed="true"'),
      /\bdisabled=/u.test(attributes!),
      words,
    ],
  );

describe('V91-A05 panel', () => {
  it('offers each gradient of one layer, and marks the edited one', () => {
    const target = make();
    const id = shape(target);
    ok(target, { type: 'setSelection', ids: [id] });
    const edit = (name: string) => [`Edit on canvas: ${name}`, false, false, 'Edit on canvas'];
    const done = (name: string) => [`Done: ${name}`, true, false, 'Done'];
    expect(toggles(target)).toEqual([edit('fill')]);
    ok(target, { type: 'addFill', ids: [id] });
    ok(target, { type: 'setFill', ids: [id], index: 1, patch: { paint } });
    ok(target, { type: 'addStroke', ids: [id] });
    ok(target, { type: 'setStroke', ids: [id], index: 0, patch: { color: paint } });
    const names = toggles(target).map(([name]) => name);
    expect(names).toHaveLength(3);
    ok(target, { type: 'enterGradientEdit', id, paint: FILL });
    // Fills are listed top first, so the bottom one is the second.
    expect(toggles(target)).toEqual([edit('fill'), done('fill 2'), edit('stroke')]);
    ok(target, { type: 'enterGradientEdit', id, paint: { kind: 'stroke', index: 0 } });
    expect(toggles(target)).toEqual([edit('fill'), edit('fill 2'), done('stroke')]);
    ok(target, { type: 'setSelection', ids: [id, shape(target, 400)] });
    expect(toggles(target)).toEqual([]);
  });

  it('offers it exactly where the command is accepted', () => {
    const cases: ((target: Editor, id: string) => unknown)[] = [
      () => undefined,
      (t, id) => ok(t, { type: 'setLayerState', ids: [id], locked: true }),
      (t, id) => ok(t, { type: 'setLayerState', ids: [id], visible: false }),
      (t, id) => ok(t, { type: 'setFill', ids: [id], index: 0, patch: { visible: false } }),
      (t, id) => ok(t, { type: 'setStyle', ids: [id], style: { fill: RED } }),
      (t, id) => ok(t, { type: 'setStyle', ids: [id], style: { fill: null } }),
      (t, id) => {
        const [group] = ok(t, { type: 'groupNodes', ids: [id], kind: 'group' });
        ok(t, { type: 'setLayerState', ids: [group!], locked: true });
      },
    ];
    const seen = cases.map((change) => {
      const target = make();
      const id = shape(target);
      change(target, id);
      const offered = gradientEditTarget(doc(target), doc(target).nodes[id]!, FILL) !== null;
      expect(target.execute({ type: 'enterGradientEdit', id, paint: FILL }).ok).toBe(offered);
      return offered;
    });
    expect(seen).toEqual([true, ...Array<boolean>(6).fill(false)]);
    const target = make();
    const id = text(target);
    for (const [start, end] of [
      [0, 4],
      [0, 1],
      [1, 3],
      [2, 3],
      [2, 4],
    ] as const) {
      const slot: GradientSlot = { kind: 'text', start, end };
      const offered = gradientEditTarget(doc(target), doc(target).nodes[id]!, slot) !== null;
      expect(offered).toBe(start >= 1 && end <= 3);
      expect(target.execute({ type: 'enterGradientEdit', id, paint: slot }).ok).toBe(offered);
    }
  });

  it('works on the selected letters, and the text fields stay on them', () => {
    const target = make();
    const id = text(target);
    ok(target, { type: 'setTextStyle', id, start: 1, end: 3, style: { size: 60, italic: true } });
    ok(target, { type: 'setSelection', ids: [id] });
    const size = () =>
      /<input[^>]*aria-label="Font size"[^>]*>/u
        .exec(html(target))![0]
        .match(/value="([^"]*)"/u)![1];
    const italic = () =>
      /<button[^>]*data-testid="text-italic"[^>]*>/u
        .exec(html(target))![0]
        .match(/aria-pressed="([^"]*)"/u)![1];
    expect([toggles(target), size(), italic()]).toEqual([[], '', 'mixed']);
    ok(target, { type: 'enterTextEdit', id, anchor: 3, focus: 1 });
    expect(toggles(target)).toEqual([['Edit on canvas: text', false, false, 'Edit on canvas']]);
    ok(target, { type: 'setTextSelection', anchor: 2, focus: 2 });
    expect(toggles(target)).toEqual([['Edit on canvas: text', false, true, 'Edit on canvas']]);
    ok(target, { type: 'enterGradientEdit', id, paint: { kind: 'text', start: 1, end: 3 } });
    expect(toggles(target)).toEqual([['Done: text', true, false, 'Done']]);
    // The formatting buttons act on the whole text outside text edit.
    expect([size(), italic()]).toEqual(['60', 'mixed']);
    ok(target, { type: 'exitGradientEdit' });
    expect([toggles(target), size()]).toEqual([[], '']);
  });
});

describe('V91-U1 overlay', () => {
  type Shape = Readonly<Record<string, string>>;
  const drawn = (target: Editor): Shape[] => {
    const markup = renderToString(
      createElement(SelectionOverlay, {
        snapshot: target.getSnapshot(),
        handles: target.query({ type: 'handles' }),
        gradient: target.query({ type: 'gradientOverlay' }),
        width: 600,
        height: 400,
      }),
    ).replace(/<defs>.*<\/defs>/su, '');
    return [...markup.matchAll(/<(path|polygon|circle|rect) ([^>]*)>/gu)].map((match): Shape => ({
      tag: match[1]!,
      ...Object.fromEntries(
        [...match[2]!.matchAll(/([\w-]+)="([^"]*)"/gu)].map((a): [string, string] => [
          a[1]!,
          a[2]!,
        ]),
      ),
    }));
  };

  it('draws white below blue, then the ends, then the squares in opaque colours', () => {
    const target = make();
    const id = shape(target, 100);
    ok(target, { type: 'setViewport', camera: { position: { x: 0, y: -50 }, zoom: 2 } });
    ok(target, { type: 'enterGradientEdit', id, paint: FILL });
    const shapes = drawn(target);
    const lines = shapes.filter(({ tag }) => tag === 'polygon' || tag === 'path');
    expect(shapes.slice(0, 4)).toEqual(lines);
    expect(lines.map((line) => [line.tag, line.stroke, line['stroke-width'] ?? '1'])).toEqual([
      ['polygon', '#fff', '3'],
      ['path', '#fff', '4'],
      ['polygon', '#1e78ff', '1'],
      ['path', '#1e78ff', '2'],
    ]);
    expect([lines[0]!.points, lines[1]!.d]).toEqual([lines[2]!.points, lines[3]!.d]);
    // 200 × 100 at (100, 0), at zoom 2 and 50 units down; squares 16 px above whatever the zoom.
    expect(lines[1]!.d).toBe('M200 100L600 100M200 100L200 84M600 100L600 84');
    const ends = shapes.filter((entry) => entry.tag === 'circle' && entry.stroke !== undefined);
    expect(ends.map(({ cx, cy, r }) => [cx, cy, r])).toEqual([
      ['200', '100', '5'],
      ['600', '100', '5'],
    ]);
    const squares = shapes.filter((entry) => entry['data-testid'] === 'gradient-stop');
    expect(squares.map(({ x, y, fill }) => [x, y, fill])).toEqual([
      ['195.5', '79.5', 'rgb(255 0 0)'],
      ['595.5', '79.5', 'rgb(0 0 255)'],
    ]);
    expect(shapes.indexOf(squares[0]!)).toBeGreaterThan(shapes.indexOf(ends[1]!));
    ok(target, { type: 'exitGradientEdit' });
    expect(drawn(target).some((entry) => entry['data-testid'] === 'selection')).toBe(true);
    expect(drawn(target).some((entry) => entry['data-testid'] === 'gradient-line')).toBe(false);
  });

  it('shows the move cursor over a handle only, and a right click selects nothing', () => {
    const target = make();
    const id = shape(target);
    ok(target, { type: 'enterGradientEdit', id, paint: FILL });
    const overlay = target.query({ type: 'gradientOverlay' })!;
    const at = (x: number, y: number, zoom = 1) => gradientCursorAt(overlay, { x, y }, zoom)?.kind;
    expect([at(200, 7), at(0, -20), at(0, -9, 2), at(100, 0), at(100, 50)]).toEqual([
      'move',
      'move',
      'move',
      undefined,
      undefined,
    ]);
    // The cursor and the press agree on where the handles are, their edges included.
    for (const zoom of [1, 3]) {
      for (const [dx, dy] of [
        [7.9, 0],
        [8.1, 0],
        [6, 6],
        [0, -16 - 7.9],
        [7.9, -16 - 7.9],
        [0, -16 - 8.1],
      ] as const) {
        const other = make();
        const key = shape(other);
        ok(other, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom } });
        ok(other, { type: 'enterGradientEdit', id: key, paint: FILL });
        const press = { x: 200 + dx / zoom, y: dy / zoom };
        const input = (kind: string, point: { x: number; y: number }) =>
          other.execute({
            type: 'input',
            event: { kind, point, button: 0, modifiers: NONE } as never,
          });
        const before = doc(other);
        input('pointerdown', press);
        input('pointermove', { x: press.x - 40, y: press.y });
        const grabbed = doc(other) !== before && other.query({ type: 'gradientEdit' }) !== null;
        expect(grabbed, `${dx}, ${dy} at ${zoom}`).toBe(at(press.x, press.y, zoom) === 'move');
      }
    }
    expect(contextClickSelects(target.getSnapshot(), null, { x: 900, y: 900 })).toBe(false);
  });
});
