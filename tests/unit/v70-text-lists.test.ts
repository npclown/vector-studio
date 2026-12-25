import type { TextLayoutResult } from '@vector-studio/contracts';
import { SCENE_TEXT_MAX_CLUSTERS } from '@vector-studio/contracts';
import type {
  Color,
  DocumentV8,
  InstanceNodeV8,
  TextNodeV8,
  TextParagraph,
  TextRun,
} from '@vector-studio/model';
import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement, type ComponentType } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { textContent } from '../../packages/editor-core/src/projector.js';
import { layoutMarkers } from '../../packages/editor-core/src/text-lists.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
import { v8Node } from '../support/schema-v7.js';

// V-70 contract (docs/plans/viz-v70-text-formatting-contract.md), unit U2: bullet lists (V70-A3),
// the placed layout and the vertical alignment (A4), markers in the scene (A5), the list commands
// and keys (A6), and SVG export and the panel (A7). Layouts come from the fake port: `a` to `z`
// and the bullet advance 0.5 em, a space 0.25 em; a line is 1.2 times its size. At size 10 the
// indent is 15 and a bullet's pen stands 5 after the paragraph's edge.

const black: Color = { r: 0, g: 0, b: 0, a: 1 };
const red: Color = { r: 1, g: 0, b: 0, a: 1 };
const B = { list: 'bullet' } as const;
const P = {};

const run = (text: string, extra: Partial<TextRun> = {}): TextRun => ({
  text,
  family: 'Test',
  size: 10,
  color: black,
  ...extra,
});

function node(
  runs: readonly TextRun[] | string,
  paragraphs: readonly TextParagraph[] | null,
  props: Record<string, unknown> = {},
  id = 't',
): TextNodeV8 {
  return v8Node({
    id,
    name: id,
    parent: 'p1',
    frame: { x: 0, y: 0, width: 100, height: 100 },
    rotation: 0,
    constraints: { horizontal: 'start', vertical: 'start' },
    opacity: 1,
    visible: true,
    type: 'text',
    runs: typeof runs === 'string' ? [run(runs)] : runs,
    sizing: 'autoWidth',
    align: 'left',
    letterSpacing: 0,
    lineHeight: 1.2,
    ...(paragraphs === null ? {} : { paragraphs }),
    ...props,
  }) as unknown as TextNodeV8;
}

const layoutOf = (text: TextNodeV8, port = createFakeTextLayout()) =>
  new TextLayoutCache(port).layout(text);
const box = (width: number, height = 100) => ({ x: 0, y: 0, width, height });
const fixed = (width: number, height = 100) => ({ sizing: 'fixed', frame: box(width, height) });
/** Each line as [start, end, left, top]. */
const linesOf = (layout: TextLayoutResult) =>
  layout.lines.map(({ start, end, left, top }) => [start, end, left, top]);
const markersOf = (layout: TextLayoutResult) =>
  layoutMarkers(layout).map(({ line, clusters, y }) => [line, clusters[0]!.x, y]);

describe('V70-A3 lists', () => {
  it('indents bullets, hangs wrapped lines and centres each marker in its indent', () => {
    // Width 40 leaves 25 beside the indent: "aaa " and "bbb", 15 and 15 wide.
    const layout = layoutOf(node('x\naaa bbb\ny', [P, B, P], fixed(40)));
    expect(linesOf(layout)).toEqual([
      [0, 1, 0, 0],
      [2, 6, 15, 12],
      [6, 9, 15, 24],
      [10, 11, 0, 36],
    ]);
    expect([layout.width, layout.height]).toEqual([40, 48]);
    expect(layout.clusters.map(({ start, line, x }) => [start, line, x])).toEqual([
      [0, 0, 0],
      [2, 1, 15],
      [3, 1, 20],
      [4, 1, 25],
      [5, 1, 30],
      [6, 2, 15],
      [7, 2, 20],
      [8, 2, 25],
      [10, 3, 0],
    ]);
    for (const { y, line } of layout.clusters) expect(y).toBe(layout.lines[line]!.baseline);
    expect(markersOf(layout)).toEqual([[1, 5, layout.lines[1]!.baseline]]);
    expect(layout).not.toHaveProperty('markers');
  });

  it('aligns the text beside its indent, the marker with its first line', () => {
    // "ab" is 10 wide; 60 − 15 − 10 leaves 35.
    for (const [align, left] of [
      ['left', 15],
      ['center', 32.5],
      ['right', 50],
    ] as const) {
      const layout = layoutOf(node('ab', [B], { ...fixed(60), align }));
      expect(linesOf(layout)[0]![2]).toBe(left);
      expect(layout.clusters[0]!.x).toBe(left);
      expect(markersOf(layout)[0]![1]).toBe(left - 10);
    }
  });

  it('takes the indent and marker of the run at the paragraph start, its LF, or the last run', () => {
    const big = run('B\n', { size: 20, weight: 700, color: red, underline: true });
    const layout = layoutOf(
      node([run('a\n'), big, run('\n'), run('', {})].slice(0, 3), [B, B, B, B]),
    );
    expect(linesOf(layout).map((line) => line[2])).toEqual([15, 30, 15, 15]);
    expect(layout.lines.map(({ height }) => height)).toEqual([12, 24, 12, 12]);
    expect(layoutMarkers(layout).map((marker) => marker.run)).toEqual([0, 1, 2, 2]);
    // The indent 30 and "B" 10: the marker of size 20 is 10 wide.
    expect(layoutMarkers(layout)[1]!.clusters[0]!.x).toBe(10);
  });

  it('lays a marker out without letter spacing, and keeps the lang and the newest generation', () => {
    const spaced = layoutOf(node('ab', [B], { letterSpacing: 0.4 }));
    expect(markersOf(spaced)[0]![1]).toBe(5);
    expect(spaced.lang).toBe('ko');
    // The item's text is held from generation 0; its marker is first laid out at 1.
    const port = createFakeTextLayout({ changedSince: true });
    const cache = new TextLayoutCache(port);
    const held = cache.layout(node('ab', null));
    port.bump(['Other']);
    expect(cache.layout(node('ab', null))).toBe(held);
    expect([held.generation, cache.layout(node('ab', [B])).generation]).toEqual([0, 1]);
  });

  it('keeps empty first, middle and last items, and an empty last plain line below a list', () => {
    const items = layoutOf(node('\na\n\nb\n', [B, B, B, B, B]));
    expect(linesOf(items)).toEqual([
      [0, 0, 15, 0],
      [1, 2, 15, 12],
      [3, 3, 15, 24],
      [4, 5, 15, 36],
      [6, 6, 15, 48],
    ]);
    expect(layoutMarkers(items)).toHaveLength(5);
    const below = layoutOf(node('a\nabc\n', [B, B, P]));
    expect(linesOf(below).map((line) => line[2])).toEqual([15, 15, 0]);
    expect(below.lines).toHaveLength(3);
    const alone = layoutOf(node('', [B]));
    expect([linesOf(alone), alone.clusters, alone.width]).toEqual([[[0, 0, 15, 0]], [], 15]);
    expect(layoutMarkers(alone)).toHaveLength(1);
  });

  it('survives a box narrower than the indent', () => {
    const layout = layoutOf(node('ab', [B], fixed(10)));
    expect(linesOf(layout)).toEqual([
      [0, 1, 15, 0],
      [1, 2, 15, 12],
    ]);
    expect(layout.width).toBe(10);
  });

  it('keeps the breaks of an automatic width that becomes a wrapping one', () => {
    for (let k = 1; k <= 400; k += 1) {
      const size = 0.7 + k * 0.137;
      const runs = [run('ab cde fg hij', { size })];
      const linesAtOwnWidth = (paragraphs: readonly TextParagraph[] | null) => {
        const auto = layoutOf(node(runs, paragraphs));
        const frame = box(auto.width, auto.height);
        return layoutOf(node(runs, paragraphs, { sizing: 'autoHeight', frame })).lines.length;
      };
      // The fake port itself breaks some sizes at their own width, by rounding: the indent must
      // not add a break to those the port keeps whole.
      expect(linesAtOwnWidth([B]), `size ${size}`).toBeLessThanOrEqual(linesAtOwnWidth(null));
    }
  });

  it('gives one request’s lines when plain text is cut at its LFs', () => {
    const runs = [run('ab cd ef\n\nab'), run('c de\n', { size: 14 }), run('\nabcdefgh ab\n')];
    const count = runs
      .map((r) => r.text)
      .join('')
      .split('\n').length;
    const props = fixed(30, 500);
    const whole = layoutOf(node(runs, null, props));
    for (let k = 0; k < count; k += 1) {
      // One bullet splits the plain text around it; its own lines are left out.
      const lists = Array.from({ length: count }, (_, index) => (index === k ? B : P));
      const cut = layoutOf(node(runs, lists, props));
      const marked = layoutMarkers(cut)[0]!;
      const text = runs.map((r) => r.text).join('');
      const starts = [0, ...[...text.matchAll(/\n/gu)].map((match) => match.index + 1)];
      const from = starts[k]!;
      const to = starts[k + 1] ?? text.length + 1;
      const shape = (layout: TextLayoutResult) =>
        layout.lines
          .filter(({ start }) => start < from || start >= to)
          .map(({ start, end, left, width, height }) => [start, end, left, width, height]);
      expect(shape(cut), `paragraph ${k}`).toEqual(shape(whole));
      expect(cut.lines[marked.line]!.start).toBe(from);
      expect(cut.height).toBeCloseTo(
        cut.lines.reduce((total, line) => total + line.height, 0),
        9,
      );
    }
  });
});

describe('V70-A4 the placed layout', () => {
  it('is the port’s object without either field, and one object while its parts are held', () => {
    const port = createFakeTextLayout();
    const cache = new TextLayoutCache(port);
    const plain = cache.layout(node('ab', null));
    expect(cache.layout(node('ab', null, { verticalAlign: 'middle' }))).toBe(plain);
    const list = () => node('ab\ncd', [B, P]);
    const placed = cache.layout(list());
    expect(cache.layout(list())).toBe(placed);
    expect(Object.isFrozen(placed) && Object.isFrozen(placed.clusters)).toBe(true);
    port.bump();
    const after = cache.layout(list());
    expect(after).not.toBe(placed);
    expect(after.generation).toBe(port.generation);
  });

  it('is stale when any of its requests was dropped, and carries the greatest generation', () => {
    const port = createFakeTextLayout({ changedSince: true });
    const cache = new TextLayoutCache(port);
    const mixed = node([run('a\n'), run('b', { family: 'Late' })], [B, B]);
    const other = node('a', [B], {}, 'u');
    cache.layout(mixed);
    const kept = cache.layout(other);
    cache.takeDropped();
    port.bump(['Late']);
    cache.notify();
    const stale = cache.takeDropped()!;
    expect([stale(mixed), stale(other)]).toEqual([true, false]);
    expect(cache.layout(mixed).generation).toBe(port.generation);
    expect(cache.layout(other)).toBe(kept);
  });

  it('moves a fixed text down: middle, bottom, never up, and no automatic one', () => {
    const top = layoutOf(node('ab\ncd', null, fixed(100, 100)));
    for (const [verticalAlign, height, dy] of [
      ['middle', 100, 38],
      ['bottom', 100, 76],
      ['middle', 20, 0],
      ['bottom', 20, 0],
    ] as const) {
      const layout = layoutOf(node('ab\ncd', null, { ...fixed(100, height), verticalAlign }));
      expect(layout.lines.map((line) => line.top)).toEqual([dy, 12 + dy]);
      expect(layout.lines.map((line) => line.baseline)).toEqual(
        top.lines.map((line) => line.baseline + dy),
      );
      expect(layout.clusters.map(({ y }) => y)).toEqual(top.clusters.map(({ y }) => y + dy));
      expect(layout.height).toBe(24);
      const list = layoutOf(node('ab\ncd', [P, B], { ...fixed(100, height), verticalAlign }));
      expect(layoutMarkers(list)[0]!.y).toBe(list.lines[1]!.baseline);
      expect(list.lines[0]!.top).toBe(dy);
    }
    for (const sizing of ['autoWidth', 'autoHeight']) {
      const layout = layoutOf(node('ab', null, { sizing, verticalAlign: 'bottom' }));
      expect(layout.lines[0]!.top).toBe(0);
    }
  });

  it('moves the caret, the clicks and the drawing with a change of the height alone', () => {
    const target = editor([node('ab', null, { ...fixed(100, 100), verticalAlign: 'bottom' })]);
    edit(target, 1);
    const caretY = () =>
      (target.query({ type: 'textEditOverlay' }) as unknown as { caret: { y: number }[] }).caret[0]!
        .y;
    expect(caretY()).toBe(88);
    ok(target, { type: 'setFrames', frames: [{ id: 't', frame: box(100, 60) }] });
    expect(caretY()).toBe(48);
    expect(target.query({ type: 'textLayout', id: 't' })!.lines[0]!.top).toBe(48);
    expect(sceneY(target)).toBe(target.query({ type: 'textLayout', id: 't' })!.lines[0]!.baseline);
  });

  /** An editor with a renderer that records what it is given. */
  function recorded(nodes: readonly TextNodeV8[], port = createFakeTextLayout()) {
    const target = editor(nodes, port);
    const renderer = new RecordingRenderer('supported', {
      pathFills: 'supported',
      paints: 'gradient',
      dashes: 'supported',
      groupOpacity: 'supported',
      textNodes: 'supported',
    });
    target.attachRenderer(renderer);
    type Leaf = Readonly<{
      id: string;
      generation: number;
      runs: readonly Readonly<{ clusters: readonly Readonly<{ y: number }>[] }>[];
    }>;
    /** The text leaves each `applyChanges` since `from` updated. */
    const updates = (from: number) =>
      renderer.calls.slice(from).flatMap((call) => {
        if (call.method !== 'applyChanges') return [];
        return [(call as unknown as { input: { updated: readonly Leaf[] } }).input.updated];
      });
    return { target, updates, count: () => renderer.calls.length };
  }

  it('re-projects only the list whose item a font load can change, at the new generation', () => {
    const port = createFakeTextLayout({ changedSince: true });
    const { updates, count } = recorded(
      [node([run('a\n'), run('b', { family: 'Late' })], [B, B]), node('a', [B], {}, 'u')],
      port,
    );
    const from = count();
    port.bump(['Late']);
    expect(
      updates(from).map((leaves) => leaves.map(({ id, generation }) => [id, generation])),
    ).toEqual([[['t', 1]]]);
  });

  it('moves the text, markers, selection and clicks with a live and a committed height', () => {
    const { target, updates, count } = recorded([
      node('ab\ncd', [B, P], { ...fixed(100, 100), verticalAlign: 'bottom' }),
    ]);
    const pointer = (kind: string, x: number, y: number) =>
      target.execute({
        type: 'input',
        event: {
          kind,
          point: { x, y },
          modifiers: { shift: false, ctrl: false, alt: false, meta: false },
        },
      } as Command);
    const baselines = () =>
      target.query({ type: 'textLayout', id: 't' })!.lines.map(({ baseline }) => baseline);
    const [first, second] = baselines();
    ok(target, { type: 'setSelection', ids: ['t'] });
    const from = count();
    pointer('pointerdown', 50, 100);
    for (const y of [90, 80, 70]) pointer('pointermove', 50, y);
    // The marker, its item and the plain line.
    const drawn = updates(from).map(([leaf]) => leaf!.runs.map(({ clusters }) => clusters[0]!.y));
    expect(drawn.length).toBeGreaterThan(0);
    for (const [marker, item, plain] of drawn) {
      expect(marker).toBe(item);
      expect(plain! - item!).toBeCloseTo(12, 9);
    }
    expect(drawn.at(-1)![1]).toBeCloseTo(first! - 30, 9);
    pointer('pointerup', 50, 70);
    expect(textNode(target).frame.height).toBe(70);
    expect(baselines()).toEqual([first! - 30, second! - 30]);

    // The last line is now from 58 to 70; "cd" selected covers it.
    edit(target, 3, 5);
    const overlay = target.query({ type: 'textEditOverlay' })!;
    const ys = overlay.selection.flat().map((point) => (point as { y: number }).y);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([58, 70]);
    // A click between its letters, then one beside the item above.
    for (const [x, y, offset] of [
      [5, 64, 4],
      [20, 52, 1],
    ] as const) {
      pointer('pointerdown', x, y);
      pointer('pointerup', x, y);
      expect(target.getSnapshot().textEdit).toMatchObject({ anchor: offset, focus: offset });
    }
  });

  it('places the text of an instance stretched on one axis', () => {
    const target = editor([
      node('ab', null, {
        ...fixed(50, 20),
        verticalAlign: 'bottom',
        constraints: { horizontal: 'start', vertical: 'startEnd' },
      }),
    ]);
    const [symbol] = ok(target, { type: 'createSymbol', ids: ['t'] });
    const [instance] = ok(target, {
      type: 'createInstance',
      symbol: symbol!,
      parent: 'p1',
      x: 200,
      y: 200,
    } as unknown as Command);
    const { frame } = target.query({ type: 'node', id: instance! }) as InstanceNodeV8;
    ok(target, {
      type: 'setFrames',
      frames: [{ id: instance!, frame: { ...frame, height: frame.height + 40 } }],
    });
    ok(target, { type: 'detachInstances', ids: [instance!] });
    const copy = Object.values(target.getSnapshot().document.nodes).find(
      (n): n is TextNodeV8 => n.type === 'text' && n.id !== 't',
    )!;
    expect(copy.frame.height).toBe(60);
    // The instance scales the font too, so the line's own height counts.
    const line = target.query({ type: 'textLayout', id: copy.id })!.lines[0]!;
    expect(line.top + line.height).toBeCloseTo(60, 9);
    expect(line.top).toBeGreaterThan(20);
  });
});

function sceneY(target: Editor): number {
  const svg = JSON.stringify(target.query({ type: 'exportSvg', ids: ['t'] })).replaceAll(
    '\\"',
    '"',
  );
  return Number(/<tspan [^>]*y="([\d.]+)"/u.exec(svg)![1]);
}

describe('V70-A5 markers in the scene', () => {
  const content = (text: TextNodeV8) => textContent(text, layoutOf(text));

  it('emits a run of one cluster before its paragraph, in the face and colour of its start', () => {
    const styled = run('ab', { weight: 700, italic: true, color: red, underline: true });
    const { runs } = content(node([run('x\n'), styled], [P, B]));
    expect(runs.map((r) => r.clusters.map((c) => c.text).join(''))).toEqual(['x', '•', 'ab']);
    expect(runs[1]).toMatchObject({ weight: 700, italic: true, color: red, size: 10 });
    expect(runs[1]).not.toHaveProperty('underline');
    expect(runs[2]!.underline).toEqual({ x: 15, width: 10 });
    // Empty items draw their markers too.
    expect(content(node('\n', [B, B])).runs.map((r) => r.clusters[0]!.text)).toEqual(['•', '•']);
  });

  it('leaves the last markers out at the cluster bound', () => {
    const text = `a\n${'b'.repeat(SCENE_TEXT_MAX_CLUSTERS - 2)}`;
    const { runs } = content(node(text, [B, B]));
    expect(runs.map((r) => r.clusters[0]!.text)).toEqual(['•', 'a', 'b']);
    expect(runs.reduce((total, r) => total + r.clusters.length, 0)).toBe(SCENE_TEXT_MAX_CLUSTERS);
  });
});

function editor(
  nodes: readonly TextNodeV8[] = [node('ab\ncd\nef', null)],
  textLayout = createFakeTextLayout(),
): Editor {
  const target = createEditor({
    document: {
      schemaVersion: 8,
      id: 'doc',
      pages: [{ id: 'p1', name: 'Page 1', children: nodes.map((n) => n.id) }],
      nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
    } as unknown as DocumentV8,
    ids: createCounterIdSource('n'),
    textLayout,
  });
  target.execute({ type: 'setViewportSize', width: 800, height: 600 });
  return target;
}
function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const edit = (target: Editor, anchor: number, focus = anchor) =>
  ok(target, { type: 'enterTextEdit', id: 't', anchor, focus });
const textNode = (target: Editor, id = 't') => target.query({ type: 'node', id }) as TextNodeV8;
/** `*` for a bullet, `-` for a plain paragraph. */
const lists = (target: Editor, id = 't') => {
  const { runs, paragraphs } = textNode(target, id);
  const count = runs
    .map((r) => r.text)
    .join('')
    .split('\n').length;
  return Array.from({ length: count }, (_, k) =>
    paragraphs?.[k]?.list === 'bullet' ? '*' : '-',
  ).join('');
};
const textOf = (target: Editor, id = 't') =>
  textNode(target, id)
    .runs.map((r) => r.text)
    .join('');
const depth = (target: Editor) => target.getSnapshot().history.undoDepth;
const key = (target: Editor, name: string, extra: Record<string, unknown> = {}) =>
  target.execute({
    type: 'input',
    event: {
      kind: 'keydown',
      key: name,
      modifiers: { shift: false, ctrl: false, alt: false, meta: false },
      ...extra,
    },
  });
const CTRL_SHIFT = { modifiers: { shift: true, ctrl: true, alt: false, meta: false } };
const type = (target: Editor, text: string) =>
  target.execute({ type: 'input', event: { kind: 'textinput', text } });
const compose = (target: Editor, kind: string, data?: string) =>
  target.execute({ type: 'input', event: { kind, data } } as unknown as Command);
const toggle = (target: Editor) => target.execute({ type: 'toggleTextList', list: 'bullet' });

function pending(): Editor {
  const target = editor([]);
  ok(target, { type: 'setTool', tool: 'text' });
  for (const kind of ['pointerdown', 'pointerup']) {
    target.execute({
      type: 'input',
      event: {
        kind,
        point: { x: 300, y: 300 },
        modifiers: { shift: false, ctrl: false, alt: false, meta: false },
      },
    } as Command);
  }
  return target;
}

describe('V70-A6 list commands and keys', () => {
  it('setTextList: the touched paragraphs, one step, none without a change', () => {
    const cases: [number, number, string][] = [
      [0, 0, '*--'],
      [2, 2, '*--'],
      [3, 3, '-*-'],
      [1, 3, '*--'],
      [1, 4, '**-'],
      [0, 8, '***'],
      [8, 8, '--*'],
    ];
    for (const [start, end, expected] of cases) {
      const target = editor();
      ok(target, { type: 'setTextList', id: 't', start, end, list: 'bullet' });
      expect(lists(target), `${start} ${end}`).toBe(expected);
      expect(depth(target)).toBe(1);
      ok(target, { type: 'setTextList', id: 't', start, end, list: 'bullet' });
      expect(depth(target)).toBe(1);
      ok(target, { type: 'setTextList', id: 't', start, end, list: null });
      expect(textNode(target)).not.toHaveProperty('paragraphs');
    }
    // The automatic width takes the indent.
    const target = editor();
    ok(target, { type: 'setTextList', id: 't', start: 0, end: 0, list: 'bullet' });
    expect(textNode(target).frame.width).toBe(25);
  });

  it('refuses a bad list, range or node, and a bad toggle', () => {
    const target = editor();
    const base = { type: 'setTextList', id: 't', start: 0, end: 0, list: 'bullet' };
    for (const [change, code, path] of [
      [{ list: 'numbers' }, 'editor.invalid-command', '/list'],
      [{ list: undefined }, 'editor.invalid-command', '/list'],
      [{ start: '0' }, 'editor.invalid-command', '/start'],
      [{ end: 99 }, 'editor.invalid-text-range', '/end'],
    ] as const) {
      expect(target.execute({ ...base, ...change } as unknown as Command)).toMatchObject({
        ok: false,
        code,
        path,
      });
    }
    expect(target.execute({ ...base, id: 'x' } as Command)).toMatchObject({
      code: 'editor.unknown-node',
    });
    expect(
      target.execute({ type: 'toggleTextList', list: 'x' } as unknown as Command),
    ).toMatchObject({ ok: false, code: 'editor.invalid-command', path: '/list' });
    const bind = (args: unknown) =>
      target.execute({
        type: 'setKeymap',
        bindings: [{ chord: 'F2', action: 'toggleTextList', args }],
      } as unknown as Command).ok;
    expect([bind({ list: 'bullet' }), bind({ list: 'x' }), bind(undefined)]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('toggles the selection in edit mode: on when mixed, then off, keeping it', () => {
    const target = editor([node('ab\ncd\nef', [B, P, P])]);
    edit(target, 1, 4);
    toggle(target);
    expect(lists(target)).toBe('**-');
    expect(target.getSnapshot().textEdit).toMatchObject({ anchor: 1, focus: 4 });
    toggle(target);
    expect(lists(target)).toBe('---');
    expect(depth(target)).toBe(2);
    target.execute({ type: 'undo' });
    expect(lists(target)).toBe('**-');
  });

  it('breaks the undo merge of typing', () => {
    const target = editor();
    edit(target, 8);
    type(target, 'x');
    toggle(target);
    type(target, 'y');
    expect(depth(target)).toBe(3);
    expect([textOf(target), lists(target)]).toEqual(['ab\ncd\nefxy', '--*']);
  });

  it('outside edit mode: every selected unlocked text, one step', () => {
    const target = editor([
      node('ab\ncd', null),
      node('x', [B], {}, 'u'),
      node('y', null, { locked: true }, 'l'),
    ]);
    expect(toggle(target)).toEqual({ ok: true, ids: [] });
    ok(target, { type: 'setSelection', ids: ['t', 'u', 'l'] });
    toggle(target);
    expect([lists(target), lists(target, 'u'), lists(target, 'l')]).toEqual(['**', '*', '-']);
    expect(depth(target)).toBe(1);
    toggle(target);
    expect([lists(target), lists(target, 'u')]).toEqual(['--', '-']);
  });

  it('acts on Ctrl+Shift+8 in and out of edit mode, once while held, also while composing', () => {
    const target = editor();
    edit(target, 0);
    expect(key(target, '*', { ...CTRL_SHIFT, code: 'Digit8' })).toMatchObject({ consumed: true });
    expect(lists(target)).toBe('*--');
    key(target, '*', { ...CTRL_SHIFT, code: 'Digit8', repeat: true });
    expect(lists(target)).toBe('*--');
    compose(target, 'compositionstart');
    compose(target, 'compositionupdate', '가');
    expect(
      key(target, 'Process', { ...CTRL_SHIFT, code: 'Digit8', composing: true }),
    ).toMatchObject({ ok: true, consumed: true });
    expect([textOf(target), lists(target)]).toEqual(['가ab\ncd\nef', '---']);
    ok(target, { type: 'exitTextEdit' });
    key(target, '*', { ...CTRL_SHIFT, code: 'Digit8' });
    expect(lists(target)).toBe('***');
    const steps = depth(target);
    expect(key(target, '*', { ...CTRL_SHIFT, code: 'Digit8', repeat: true })).toMatchObject({
      consumed: true,
    });
    expect([lists(target), depth(target)]).toEqual(['***', steps]);
  });

  it('Enter continues a list and ends it on an empty item, each a step with its caret', () => {
    const target = editor([node('ab', [B])]);
    edit(target, 2);
    key(target, 'Enter');
    expect([textOf(target), lists(target)]).toEqual(['ab\n', '**']);
    expect(key(target, 'Enter')).toMatchObject({ ok: true, consumed: true });
    expect([textOf(target), lists(target)]).toEqual(['ab\n', '*-']);
    expect(target.getSnapshot().textEdit).toMatchObject({ anchor: 3, focus: 3 });
    key(target, 'Enter');
    expect([textOf(target), lists(target)]).toEqual(['ab\n\n', '*--']);
    expect(depth(target)).toBe(3);
    target.execute({ type: 'undo' });
    target.execute({ type: 'undo' });
    expect([textOf(target), lists(target)]).toEqual(['ab\n', '**']);
    expect(target.getSnapshot().textEdit).toMatchObject({ anchor: 3, focus: 3 });
    // An empty middle item ends too.
    const middle = editor([node('a\n\nb', [B, B, B])]);
    edit(middle, 2);
    key(middle, 'Enter');
    expect([textOf(middle), lists(middle)]).toEqual(['a\n\nb', '*-*']);
  });

  it('Backspace at the start of an item ends it; elsewhere and by word it deletes', () => {
    const target = editor([node('ab\ncd', [B, B])]);
    edit(target, 3);
    key(target, 'Backspace');
    expect([textOf(target), lists(target)]).toEqual(['ab\ncd', '*-']);
    key(target, 'Backspace');
    expect([textOf(target), lists(target)]).toEqual(['abcd', '*']);
    const word = editor([node('ab\ncd', [B, B])]);
    edit(word, 3);
    key(word, 'Backspace', { modifiers: { shift: false, ctrl: true, alt: false, meta: false } });
    expect(textOf(word)).not.toBe('ab\ncd');
    const selected = editor([node('ab\ncd', [B, B])]);
    edit(selected, 3, 5);
    key(selected, 'Backspace');
    expect([textOf(selected), lists(selected)]).toEqual(['ab\n', '**']);
    const forward = editor([node('ab\ncd', [B, B])]);
    edit(forward, 3);
    key(forward, 'Delete');
    expect([textOf(forward), lists(forward)]).toEqual(['ab\nd', '**']);
    const start = editor([node('ab', [B])]);
    edit(start, 0);
    key(start, 'Backspace');
    expect(lists(start)).toBe('-');
  });

  it('composes Korean inside an item', () => {
    const target = editor([node('a\n', [B, B])]);
    edit(target, 2);
    compose(target, 'compositionstart');
    compose(target, 'compositionupdate', 'ㄱ');
    expect(lists(target)).toBe('**');
    compose(target, 'compositionend', '가');
    expect([textOf(target), lists(target)]).toEqual(['a\n가', '**']);
  });

  const pendingOf = (target: Editor) => target.getSnapshot().textEdit!.pending!;
  const created = (target: Editor) => target.getSnapshot().textEdit!.id!;

  it('a pending node takes the list: caret, first text, composition and paste', () => {
    const target = pending();
    const { frame } = pendingOf(target);
    const caretX = () =>
      (target.query({ type: 'textEditOverlay' }) as unknown as { caret: { x: number }[] }).caret[0]!
        .x;
    expect(caretX()).toBe(300);
    toggle(target);
    expect(pendingOf(target).list).toBe('bullet');
    expect(pendingOf(target).frame).toEqual(frame);
    expect(caretX()).toBe(324);
    expect(depth(target)).toBe(0);
    type(target, 'hi');
    expect(lists(target, created(target))).toBe('*');
    expect(textNode(target, created(target)).frame).toMatchObject({ x: 300, y: 300 });

    const pasted = pending();
    toggle(pasted);
    ok(pasted, { type: 'paste', text: 'a\nb' });
    expect(lists(pasted, created(pasted))).toBe('**');

    const composed = pending();
    toggle(composed);
    compose(composed, 'compositionstart');
    compose(composed, 'compositionupdate', '가');
    compose(composed, 'compositionend', '가');
    expect(lists(composed, created(composed))).toBe('*');
  });

  it('Enter, Backspace or a second toggle turn the pending list off, with no step', () => {
    for (const act of [
      (target: Editor) => key(target, 'Enter'),
      (target: Editor) => key(target, 'Backspace'),
      toggle,
    ]) {
      const target = pending();
      toggle(target);
      expect(act(target).ok).toBe(true);
      expect(pendingOf(target)).not.toHaveProperty('list');
      expect(depth(target)).toBe(0);
      type(target, 'a');
      expect(lists(target, created(target))).toBe('-');
    }
    const target = pending();
    key(target, 'Enter');
    expect(textOf(target, created(target))).toBe('\n');
  });

  it('createText and setTextProps take the new fields; bad values fail at the node', () => {
    const target = editor([]);
    const create = (extra: object) =>
      target.execute({
        type: 'createText',
        frame: box(50, 50),
        runs: [run('a\nb')],
        sizing: 'fixed',
        ...extra,
      });
    const result = create({ verticalAlign: 'middle', paragraphs: [P, B] });
    if (!result.ok) throw new Error(result.code);
    const id = result.ids[0]!;
    expect(textNode(target, id)).toMatchObject({ verticalAlign: 'middle', paragraphs: [P, B] });
    const failed = create({ paragraphs: [B] });
    expect(failed).toMatchObject({ ok: false, code: 'document.invalid-field' });
    expect(!failed.ok && failed.path).toMatch(/\/paragraphs$/u);
    expect(create({ verticalAlign: 'x' }).ok).toBe(false);
    ok(target, { type: 'setTextProps', id, verticalAlign: 'bottom' });
    expect(textNode(target, id).verticalAlign).toBe('bottom');
    // Kept while the size is automatic.
    ok(target, { type: 'setTextProps', id, sizing: 'autoHeight' });
    expect(textNode(target, id).verticalAlign).toBe('bottom');
    ok(target, { type: 'setTextProps', id, verticalAlign: 'top' });
    expect(textNode(target, id)).not.toHaveProperty('verticalAlign');
    expect(
      target.execute({ type: 'setTextProps', id, verticalAlign: 'x' } as unknown as Command),
    ).toMatchObject({ code: 'document.invalid-field', path: `/nodes/${id}/verticalAlign` });
  });

  it('copies the vertical alignment with a style, top included, and no lists', () => {
    const target = editor([
      node('a', [B], { ...fixed(50), verticalAlign: 'bottom' }),
      node('b', null, fixed(50), 'u'),
    ]);
    const paste = (from: string, to: string) => {
      ok(target, { type: 'copyStyle', id: from });
      ok(target, { type: 'pasteStyle', ids: [to] });
    };
    paste('t', 'u');
    expect(textNode(target, 'u').verticalAlign).toBe('bottom');
    expect(textNode(target, 'u')).not.toHaveProperty('paragraphs');
    target.execute({ type: 'undo' });
    paste('u', 't');
    expect(textNode(target)).not.toHaveProperty('verticalAlign');
    expect(lists(target)).toBe('*');
  });

  it('works on a mirrored text: the marker and the caret are in its own axes', () => {
    const target = editor([node('ab', [B], { ...fixed(60, 40), flipX: true })]);
    edit(target, 0);
    const overlay = target.query({ type: 'textEditOverlay' }) as unknown as {
      caret: { x: number }[];
    };
    expect(overlay.caret[0]!.x).toBe(45);
  });
});

describe('V70-A7 SVG and panel', () => {
  it('exports a marker as its own text', () => {
    const target = editor([node('ab', [B])]);
    const svg = JSON.stringify(target.query({ type: 'exportSvg', ids: ['t'] }));
    expect(svg.match(/<text /gu)).toHaveLength(2);
    expect(svg.indexOf('•')).toBeLessThan(
      svg.indexOf('>ab<') === -1 ? svg.length : svg.indexOf('>ab<'),
    );
  });

  const panel = (target: Editor) =>
    renderToString(
      createElement(
        EditorProvider as ComponentType<{ editor: Editor }>,
        { editor: target },
        createElement(PropertyPanel),
      ),
    );
  const pressed = (target: Editor) =>
    /aria-pressed="(\w+)"/u.exec(
      /<button[^>]*data-testid="text-bullet-list"[^>]*>/u.exec(panel(target))?.[0] ?? '',
    )?.[1];

  it('shows the list of the touched paragraphs, or a mix', () => {
    const target = editor([node('ab\ncd\nef', [B, B, P])]);
    ok(target, { type: 'setSelection', ids: ['t'] });
    expect(pressed(target)).toBe('mixed');
    for (const [start, end, value] of [
      [0, 6, 'true'],
      [0, 7, 'mixed'],
      [6, 6, 'false'],
      [3, 3, 'true'],
    ] as const) {
      edit(target, start, end);
      expect(pressed(target), `${start} ${end}`).toBe(value);
    }
  });

  it('leaves locked texts out of its state, and shows a pending node’s', () => {
    const target = editor([node('a', [B]), node('b', null, { locked: true }, 'u')]);
    ok(target, { type: 'setSelection', ids: ['t', 'u'] });
    expect(pressed(target)).toBe('true');
    const fresh = pending();
    expect(pressed(fresh)).toBe('false');
    toggle(fresh);
    expect(pressed(fresh)).toBe('true');
  });

  it('enables Vertical align for one fixed text only', () => {
    const target = editor([node('a', null, { ...fixed(50), verticalAlign: 'middle' })]);
    const menu = () =>
      /<select[^>]*aria-label="Vertical align"[^>]*>.*?<\/select>/u.exec(panel(target))![0];
    ok(target, { type: 'setSelection', ids: ['t'] });
    expect(menu()).not.toContain('disabled');
    expect(menu()).toMatch(/value="middle" selected/u);
    ok(target, { type: 'setTextProps', id: 't', sizing: 'autoHeight' });
    expect(menu()).toMatch(/^<select[^>]*disabled/u);
  });
});
