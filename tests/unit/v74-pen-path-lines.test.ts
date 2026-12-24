import { createEditor, type Command, type Editor } from '@vector-studio/editor-core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { SelectionOverlay } from '../../apps/next-host/src/overlay.js';

// V-74 contract (docs/plans/viz-v74-pen-path-lines-contract.md): the pen's lines and path edit
// mode's handle lines are blue on wider white ones, and their markers have a white rim.

type Shape = Readonly<Record<string, string>>;

const BLUE = '#1e78ff';
const WHITE = '#fff';

function ok(editor: Editor, command: Command): readonly string[] {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(result.code);
  return result.ids;
}

/** Every drawn element of the overlay with its attributes, in drawing order. */
function shapes(editor: Editor, penCursor: { x: number; y: number } | null = null): Shape[] {
  const html = renderToString(
    createElement(SelectionOverlay, {
      snapshot: editor.getSnapshot(),
      handles: null,
      width: 600,
      height: 400,
      pathOverlay: editor.query({ type: 'pathOverlay' }),
      penCursor,
    }),
  ).replace(/<defs>.*<\/defs>/su, '');
  return [...html.matchAll(/<(path|line|circle|rect) ([^>]*)>/gu)].map((match): Shape => ({
    tag: match[1]!,
    ...Object.fromEntries(
      [...match[2]!.matchAll(/([\w-]+)="([^"]*)"/gu)].map((a): [string, string] => [a[1]!, a[2]!]),
    ),
  }));
}

const place = (shape: Shape) =>
  ['tag', 'd', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'x', 'y', 'width', 'height'].map(
    (name) => shape[name],
  );

/** V74-D1 for the overlay's `count` lines, the first of them `first` px wide (V79-D1). */
function expectCasedLines(drawn: readonly Shape[], count: number, first = 2) {
  const width = (index: number) => (index === 0 ? first : 2);
  const lines = drawn.filter(({ tag }) => tag === 'path' || tag === 'line');
  expect(lines).toHaveLength(2 * count);
  const [casings, blues] = [lines.slice(0, count), lines.slice(count)];
  casings.forEach((casing, index) =>
    expect(casing).toMatchObject({
      stroke: WHITE,
      'stroke-width': String(width(index) + 2),
      'stroke-linejoin': 'round',
      fill: 'none',
    }),
  );
  blues.forEach((blue, index) =>
    expect(blue).toMatchObject({
      stroke: BLUE,
      'stroke-width': String(width(index)),
      fill: 'none',
    }),
  );
  expect(casings.map(place)).toEqual(blues.map(place));
  // No casing is drawn over a marker either.
  expect(drawn.slice(0, count)).toEqual(casings);
}

/** V74-D2: each marker with the test id has a rim of its own shape directly below it. */
function expectRims(drawn: readonly Shape[], testId: string, count: number) {
  const at = drawn.flatMap((shape, index) => (shape['data-testid'] === testId ? [index] : []));
  expect(at).toHaveLength(count);
  for (const index of at) {
    expect(drawn[index]).toMatchObject({ stroke: BLUE });
    expect(drawn[index - 1]).toMatchObject({ fill: WHITE, stroke: WHITE, 'stroke-width': '3' });
    expect(place(drawn[index - 1]!)).toEqual(place(drawn[index]!));
  }
}

function pen(): Editor {
  const editor = createEditor();
  ok(editor, { type: 'setTool', tool: 'path' });
  const modifiers = { shift: false, alt: false, ctrl: false, meta: false };
  const send = (kind: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number) =>
    ok(editor, { type: 'input', event: { kind, point: { x, y }, modifiers } });
  send('pointerdown', 10, 10);
  send('pointerup', 10, 10);
  send('pointerdown', 80, 40);
  send('pointermove', 100, 60);
  send('pointerup', 100, 60);
  return editor;
}

describe('V74-A1 pen', () => {
  test('the path, the next segment and both handle lines have a white line below', () => {
    const drawn = shapes(pen(), { x: 200, y: 50 });
    expectCasedLines(drawn, 4);
    expectRims(drawn, 'pen-anchor', 2);
    expect(shapes(pen()).filter(({ tag }) => tag === 'path')).toHaveLength(2);
  });

  test('the first anchor under a closing press, filled blue, has its rim', () => {
    const drawn = shapes(pen(), { x: 11, y: 11 });
    expectCasedLines(drawn, 4);
    expectRims(drawn, 'pen-anchor', 2);
    expect(drawn.find((shape) => shape['data-testid'] === 'pen-anchor')).toMatchObject({
      fill: BLUE,
      r: '5',
    });
  });
});

describe('V74-A1 path edit', () => {
  test('the handle lines have a white line below, and anchors and handle ends a rim', () => {
    const editor = createEditor();
    const [id] = ok(editor, {
      type: 'createPath',
      verbs: ['move', 'cubic'],
      points: [10, 10, 40, 0, 70, 80, 100, 50],
    });
    ok(editor, { type: 'enterPathEdit', id: id! });
    ok(editor, { type: 'setPathSelection', anchors: [{ subpath: 0, anchor: 0 }] });
    const drawn = shapes(editor);
    // The path's outline (V-79), the selected anchor's handle and the one at the segment's other end.
    expectCasedLines(drawn, 3, 1.5);
    // V79-A2: the outline's white line is the lowest, and its blue one is below the handle lines.
    expect(drawn[0]!['tag']).toBe('path');
    expect(drawn[3]).toMatchObject({
      'data-testid': 'path-outline',
      'stroke-linejoin': 'round',
    });
    expectRims(drawn, 'path-handle', 2);
    expectRims(drawn, 'path-anchor', 2);
    expect(drawn.find((shape) => shape['data-selected'] === 'true')).toMatchObject({ fill: BLUE });
  });
});
