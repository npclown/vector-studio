import { createEditor } from '@vector-studio/editor-core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { SelectionOverlay } from '../../apps/next-host/src/overlay.js';
import { handleCursorCss } from '../../apps/next-host/src/v28-handle-cursor.js';
import { cornerCursorAt } from '../../apps/next-host/src/v107-corner-handles.js';

// V-107 contract (docs/plans/viz-v107-corner-handles-contract.md), section 4: the host's drawing
// of the corner radius handles and the cursor over them.

function scene(zoom = 2) {
  const editor = createEditor();
  const created = editor.execute({
    type: 'createRectangle',
    frame: { x: 10, y: 20, width: 100, height: 80 },
    cornerRadii: [0, 30, 0, 0],
  });
  if (!created.ok) throw new Error(created.code);
  editor.execute({ type: 'setViewport', camera: { position: { x: 5, y: 5 }, zoom } });
  editor.execute({ type: 'setSelection', ids: created.ids });
  return editor;
}

const attributes = (tag: string) =>
  Object.fromEntries(
    [...tag.matchAll(/([\w-]+)="([^"]*)"/gu)].map((a): [string, string] => [a[1]!, a[2]!]),
  );

describe('V107-U1 the handles in the overlay', () => {
  test('four discs with a blue edge on white rims, above the selection handles', () => {
    const editor = scene();
    const html = renderToString(
      createElement(SelectionOverlay, {
        snapshot: editor.getSnapshot(),
        handles: editor.query({ type: 'handles' }),
        cornerHandles: editor.query({ type: 'cornerHandles' }),
        width: 400,
        height: 300,
      }),
    );
    const group = /<g data-testid="corner-handles" data-id="[^"]+">(.*?)<\/g>/u.exec(html)!;
    expect(html.indexOf('data-testid="handle"')).toBeLessThan(group.index);
    expect(html.lastIndexOf('data-testid="handle"')).toBeLessThan(group.index);
    const circles = [...group[1]!.matchAll(/<circle ([^>]*)>/gu)].map((m) => attributes(m[1]!));
    expect(circles).toHaveLength(8);
    // Every rim lies below every handle.
    for (const rim of circles.slice(0, 4)) {
      expect(rim).toMatchObject({ r: '5.5', fill: '#fff' });
      expect(rim['data-testid']).toBeUndefined();
    }
    const handles = circles.slice(4);
    for (const handle of handles) {
      expect(handle).toMatchObject({
        'data-testid': 'corner-handle',
        r: '4',
        fill: '#fff',
        stroke: '#1e78ff',
        'stroke-width': '1.5',
      });
    }
    expect(handles.map((handle) => handle['data-corner'])).toEqual(['0', '1', '2', '3']);
    expect(handles.map((handle) => handle['data-radius'])).toEqual(['0', '30', '0', '0']);
    // Screen = (page - camera) × zoom: a square corner 16 px in, a round one at its centre.
    expect(handles.map(({ cx, cy }) => [Number(cx), Number(cy)])).toEqual([
      [26, 46],
      [150, 90],
      [194, 174],
      [26, 174],
    ]);
    expect(circles.slice(0, 4).map(({ cx, cy }) => [cx, cy])).toEqual(
      handles.map(({ cx, cy }) => [cx, cy]),
    );
  });

  test('nothing without the query result', () => {
    const editor = scene(0.5);
    expect(editor.query({ type: 'cornerHandles' })).toBeNull();
    const html = renderToString(
      createElement(SelectionOverlay, {
        snapshot: editor.getSnapshot(),
        handles: editor.query({ type: 'handles' }),
        cornerHandles: null,
        width: 400,
        height: 300,
      }),
    );
    expect(html).not.toContain('corner-handle');
  });
});

describe('V107-U2 the cursor', () => {
  test('a pointer within 8 px of a handle', () => {
    const handles = scene().query({ type: 'cornerHandles' })!;
    const [first] = handles.points;
    expect(first).toEqual({ x: 18, y: 28 });
    const corner = { kind: 'corner', angle: 0 };
    expect(cornerCursorAt(handles, { x: 18, y: 28 }, 2)).toEqual(corner);
    expect(cornerCursorAt(handles, { x: 22, y: 28 }, 2)).toEqual(corner);
    expect(cornerCursorAt(handles, { x: 22.1, y: 28 }, 2)).toBeNull();
    expect(cornerCursorAt(handles, { x: 22.1, y: 28 }, 1)).toEqual(corner);
    expect(handleCursorCss({ kind: 'corner', angle: 0 })).toBe('pointer');
  });
});
