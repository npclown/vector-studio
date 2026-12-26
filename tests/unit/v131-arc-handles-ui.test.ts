import { createEditor } from '@vector-studio/editor-core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { SelectionOverlay } from '../../apps/next-host/src/overlay.js';
import { handleCursorCss } from '../../apps/next-host/src/v28-handle-cursor.js';
import { arcCursorAt } from '../../apps/next-host/src/v131-arc-handles.js';

// V-131 unit U3 (docs/plans/viz-v131-editable-polygons-arcs-contract.md), H2: the host's drawing of
// the arc handles and the cursor over them.

/** A selected quarter of a circle of radius 50 about (60, 70), seen at zoom 2 from (5, 5). */
function scene(zoom = 2) {
  const editor = createEditor();
  const created = editor.execute({
    type: 'createShape',
    frame: { x: 10, y: 20, width: 100, height: 100 },
    shape: { kind: 'arc', start: 0, sweep: 90, ratio: 0 },
  });
  if (!created.ok) throw new Error(created.code);
  editor.execute({ type: 'setViewport', camera: { position: { x: 5, y: 5 }, zoom } });
  editor.execute({ type: 'setSelection', ids: created.ids });
  return editor;
}
const draw = (editor: ReturnType<typeof scene>) =>
  renderToString(
    createElement(SelectionOverlay, {
      snapshot: editor.getSnapshot(),
      handles: editor.query({ type: 'handles' }),
      arcHandles: editor.query({ type: 'arcHandles' }),
      width: 400,
      height: 300,
    }),
  );

describe('V131-A13 the handles in the overlay', () => {
  test('three discs on white rims above the selection handles, the end on top', () => {
    const html = draw(scene());
    const group = /<g data-testid="arc-handles" data-id="[^"]+">(.*?)<\/g>/u.exec(html)!;
    expect(html.lastIndexOf('data-testid="handle"')).toBeLessThan(group.index);
    const circles = [...group[1]!.matchAll(/<circle ([^>]*)>/gu)].map((match) =>
      Object.fromEntries(
        [...match[1]!.matchAll(/([\w-]+)="([^"]*)"/gu)].map((a): [string, string] => [
          a[1]!,
          a[2]!,
        ]),
      ),
    );
    expect(circles).toHaveLength(6);
    for (const rim of circles.slice(0, 3)) expect(rim).toMatchObject({ r: '5.5', fill: '#fff' });
    const discs = circles.slice(3);
    for (const disc of discs) {
      expect(disc).toMatchObject({ 'data-testid': 'arc-handle', r: '4', stroke: '#1e78ff' });
    }
    expect(discs.map((disc) => disc['data-handle'])).toEqual(['ratio', 'start', 'end']);
    // Screen = (page - camera) x zoom.
    const [ratio, start, end] = discs.map(({ cx, cy }) => [Number(cx), Number(cy)] as const);
    const middle = 30 * Math.SQRT1_2;
    [ratio!, start!, end!].forEach(([cx, cy], index) => {
      const [x, y] = [
        [110 + middle, 130 + middle],
        [160, 130],
        [110, 180],
      ][index]!;
      expect(cx).toBeCloseTo(x!, 9);
      expect(cy).toBeCloseTo(y!, 9);
    });
  });

  test('nothing without the query result', () => {
    expect(draw(scene(0.5))).not.toContain('arc-handle');
  });

  test('a cursor less than 8 pixels from a handle', () => {
    const handles = scene().query({ type: 'arcHandles' })!;
    const { x, y } = handles.start;
    expect(arcCursorAt(handles, { x: x + 3.9, y }, 2)).toEqual({ kind: 'arc', angle: 0 });
    expect(arcCursorAt(handles, { x: x + 4, y }, 2)).toBeNull();
    expect(handleCursorCss({ kind: 'arc', angle: 0 })).toBe('pointer');
  });
});
