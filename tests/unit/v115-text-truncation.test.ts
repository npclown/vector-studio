import {
  SCENE_TEXT_MAX_CLUSTERS,
  SCENE_TEXT_MAX_CLUSTER_UNITS,
  type TextLayoutResult,
} from '@vector-studio/contracts';
import type { Color, DocumentV8, TextNodeV8, TextRun } from '@vector-studio/model';
import { parseDocument, serializeDocument } from '@vector-studio/model';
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
import { refitFrame, TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { maxLinesText, textPropsCommand } from '../../packages/ui/src/property-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { RecordingRenderer } from '../support/p5-recording-renderer.js';
import { v8Node } from '../support/schema-v7.js';

// V-115 contract (docs/plans/viz-v115-text-case-spacing-contract.md), stage 2: truncation. The
// document keys and commands (V115-A9), the cut layout (A10), the scene and text edit mode (A11)
// and the panel (A12). Layouts come from the fake port: at size 10 a letter and the ellipsis
// advance 5, a space 2.5, and a line is 12 high; lines break after spaces.

const black: Color = { r: 0, g: 0, b: 0, a: 1 };
const run = (text: string, extra: Partial<TextRun> = {}): TextRun => ({
  text,
  family: 'Test',
  size: 10,
  color: black,
  ...extra,
});

function node(
  runs: readonly unknown[] | string,
  props: Record<string, unknown> = {},
  id = 't',
): TextNodeV8 {
  return v8Node({
    parent: 'p1',
    rotation: 0,
    constraints: { horizontal: 'start', vertical: 'start' },
    opacity: 1,
    visible: true,
    id,
    name: id,
    frame: { x: 0, y: 0, width: 100, height: 100 },
    type: 'text',
    runs: typeof runs === 'string' ? [run(runs)] : runs,
    sizing: 'autoWidth',
    align: 'left',
    letterSpacing: 0,
    lineHeight: 1.2,
    ...props,
  }) as unknown as TextNodeV8;
}

const doc = (nodes: readonly { id: string; parent?: string }[]) =>
  ({
    schemaVersion: 8,
    id: 'doc',
    pages: [
      {
        id: 'p1',
        name: 'Page 1',
        children: nodes.filter((n) => n.parent === 'p1').map((n) => n.id),
      },
      { id: 'p2', name: 'Page 2', children: [] },
    ],
    nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
  }) as unknown as DocumentV8;

const fixed = (width: number, height = 100) => ({
  sizing: 'fixed',
  frame: { x: 0, y: 0, width, height },
});
const autoHeight = (width: number) => ({
  sizing: 'autoHeight',
  frame: { x: 0, y: 0, width, height: 10 },
});
const cut = (maxLines?: number) => ({
  truncate: true,
  ...(maxLines === undefined ? {} : { maxLines }),
});
const layoutOf = (text: TextNodeV8) => new TextLayoutCache(createFakeTextLayout()).layout(text);
const drawnRuns = (text: TextNodeV8, layout: TextLayoutResult) =>
  textContent(text, layout)
    .runs.map((r) => r.clusters.map((c) => c.text).join(''))
    .join('|');
const shown = (text: TextNodeV8) => drawnRuns(text, layoutOf(text));
const FOUR = 'aaa bbb ccc ddd';

function editor(nodes: readonly { id: string; parent?: string }[]): Editor {
  const target = createEditor({
    document: doc(nodes),
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
  target.execute({ type: 'setViewportSize', width: 800, height: 600 });
  return target;
}
function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const textNode = (target: Editor, id = 't') => target.query({ type: 'node', id }) as TextNodeV8;
const keys = (target: Editor, id = 't') => {
  const { truncate, maxLines } = textNode(target, id);
  return [truncate, maxLines];
};

describe('V115-A9 document keys', () => {
  const parse = (text: TextNodeV8) => parseDocument(JSON.stringify(doc([text])));
  const stored = (text: TextNodeV8) => {
    const result = parse(text);
    if (!result.ok) throw new Error(`${result.code} ${result.path}`);
    const bytes = serializeDocument(result.document);
    const again = parseDocument(bytes);
    expect(again.ok && serializeDocument(again.document)).toBe(bytes);
    return (JSON.parse(bytes) as DocumentV8).nodes.t as TextNodeV8;
  };

  it('keeps both keys after the paragraph spacing and drops a false', () => {
    const kept = stored(node('a\nb', { maxLines: 3, truncate: true, paragraphSpacing: 4 }));
    const names = Object.keys(kept);
    const at = names.indexOf('paragraphSpacing');
    expect(names.slice(at, at + 3)).toEqual(['paragraphSpacing', 'truncate', 'maxLines']);
    expect([kept.truncate, kept.maxLines]).toEqual([true, 3]);
    expect(Object.keys(stored(node('a', { truncate: true })))).not.toContain('maxLines');
    const plain = stored(node('a', { truncate: false }));
    expect('truncate' in plain).toBe(false);
    expect(JSON.stringify(plain)).toBe(JSON.stringify(stored(node('a'))));
  });

  it('refuses each bad value at its path', () => {
    for (const [props, path] of [
      [{ truncate: 1 }, '/nodes/t/truncate'],
      [{ truncate: 'yes' }, '/nodes/t/truncate'],
      [{ truncate: null }, '/nodes/t/truncate'],
      [{ maxLines: 2 }, '/nodes/t/maxLines'],
      [{ truncate: false, maxLines: 2 }, '/nodes/t/maxLines'],
      [{ truncate: true, maxLines: 0 }, '/nodes/t/maxLines'],
      [{ truncate: true, maxLines: 1001 }, '/nodes/t/maxLines'],
      [{ truncate: true, maxLines: 1.5 }, '/nodes/t/maxLines'],
      [{ truncate: true, maxLines: '2' }, '/nodes/t/maxLines'],
      [{ truncate: true, maxLines: null }, '/nodes/t/maxLines'],
    ] as const) {
      expect(parse(node('ab', props)), JSON.stringify(props)).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path,
      });
    }
    expect(parse(node('ab', { truncate: true, maxLines: 1 })).ok).toBe(true);
    expect(parse(node('ab', { truncate: true, maxLines: 1000 })).ok).toBe(true);
  });

  it('refuses both keys in a v7 document and in a fragment below v8', () => {
    const seven = (text: TextNodeV8) => {
      const { blendMode: _blend, ...old } = text as unknown as Record<string, unknown>;
      void _blend;
      return parseDocument(
        JSON.stringify({
          schemaVersion: 7,
          id: 'doc',
          pages: [{ id: 'p1', name: 'Page 1', children: ['t'] }],
          nodes: { t: old },
        }),
      );
    };
    expect(seven(node('ab', cut()))).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: '/nodes/t/truncate',
    });
    const source = editor([node('ab', cut(2))]);
    source.execute({ type: 'copy', ids: ['t'] });
    const written = String(source.query({ type: 'clipboard' }));
    const target = editor([]);
    ok(target, { type: 'paste', text: written });
    const pasted = Object.values(target.getSnapshot().document.nodes).find(
      (n): n is TextNodeV8 => n.type === 'text',
    )!;
    expect([pasted.truncate, pasted.maxLines]).toEqual([true, 2]);
    const split = written.indexOf('\n') + 1;
    const body = JSON.parse(written.slice(split)) as Record<string, unknown>;
    const refused = editor([]).execute({
      type: 'paste',
      text: written.slice(0, split) + JSON.stringify({ ...body, schemaVersion: 7 }),
    });
    expect(refused).toMatchObject({ ok: false, code: 'document.invalid-field' });
    expect(!refused.ok && refused.path?.endsWith('/truncate')).toBe(true);
  });
});

describe('V115-A9 commands', () => {
  it('sets and removes the keys in the order of E6, each as one undo step', () => {
    const target = editor([node(FOUR, autoHeight(20))]);
    ok(target, { type: 'refitText' });
    expect(textNode(target).frame.height).toBe(48);
    ok(target, { type: 'setTextProps', id: 't', truncate: true });
    expect(keys(target)).toEqual([true, undefined]);
    // An automatic box without a line limit is not cut.
    expect(textNode(target).frame.height).toBe(48);
    ok(target, { type: 'setTextProps', id: 't', maxLines: 2 });
    expect(keys(target)).toEqual([true, 2]);
    expect(textNode(target).frame.height).toBe(24);
    ok(target, { type: 'setTextProps', id: 't', maxLines: null });
    expect(keys(target)).toEqual([true, undefined]);
    expect(textNode(target).frame.height).toBe(48);
    ok(target, { type: 'setTextProps', id: 't', truncate: true, maxLines: 1 });
    expect(textNode(target).frame.height).toBe(12);
    ok(target, { type: 'setTextProps', id: 't', truncate: false });
    expect(keys(target)).toEqual([undefined, undefined]);
    expect('truncate' in textNode(target)).toBe(false);
    expect(textNode(target).frame.height).toBe(48);
    ok(target, { type: 'undo' });
    expect(keys(target)).toEqual([true, 1]);
    expect(textNode(target).frame.height).toBe(12);
    ok(target, { type: 'redo' });
    expect(keys(target)).toEqual([undefined, undefined]);
  });

  it('refuses a line limit without truncation and bad values, changing nothing', () => {
    const target = editor([node(FOUR, autoHeight(20))]);
    const before = target.getSnapshot().document;
    for (const [props, tail] of [
      [{ maxLines: 3 }, '/maxLines'],
      [{ truncate: false, maxLines: 3 }, '/maxLines'],
      [{ truncate: true, maxLines: 0 }, '/maxLines'],
      [{ truncate: true, maxLines: 2.5 }, '/maxLines'],
      [{ truncate: true, maxLines: 1001 }, '/maxLines'],
      [{ truncate: 'on' }, '/truncate'],
    ] as const) {
      const result = target.execute({ type: 'setTextProps', id: 't', ...props } as Command);
      expect(result, JSON.stringify(props)).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path: `/nodes/t${tail}`,
      });
    }
    expect(target.getSnapshot().document).toBe(before);
  });

  it('creates a truncated text, and refuses a limit without truncation', () => {
    const target = editor([]);
    const base = {
      type: 'createText',
      frame: { x: 0, y: 0, width: 20, height: 10 },
      runs: [run(FOUR)],
      sizing: 'autoHeight',
    } as const;
    const [id] = ok(target, { ...base, truncate: true, maxLines: 2 });
    expect(keys(target, id)).toEqual([true, 2]);
    expect(textNode(target, id).frame.height).toBe(24);
    const [plain] = ok(target, { ...base, truncate: false });
    expect('truncate' in textNode(target, plain)).toBe(false);
    const refused = target.execute({ ...base, maxLines: 2 });
    expect(refused).toMatchObject({ ok: false, code: 'document.invalid-field' });
    expect(!refused.ok && refused.path?.endsWith('/maxLines')).toBe(true);
  });

  it('leaves the keys in a resize, a scale, a text style and a pasted style', () => {
    const target = editor([
      node(FOUR, { ...autoHeight(20), ...cut(2) }),
      node('zz', autoHeight(20), 'u'),
    ]);
    ok(target, { type: 'refitText' });
    const style = ok(target, {
      type: 'createTextStyle',
      name: 'Body',
      style: { family: 'Other', size: 10, letterSpacing: 0, lineHeight: 1.2 },
    } as unknown as Command)[0]!;
    ok(target, { type: 'bindProperty', ids: ['t'], key: 'textStyle', ref: { style } });
    expect(textNode(target).runs[0]!.family).toBe('Other');
    expect(keys(target)).toEqual([true, 2]);
    ok(target, {
      type: 'setFrames',
      frames: [{ id: 't', frame: { x: 0, y: 0, width: 40, height: 24 } }],
    });
    expect(keys(target)).toEqual([true, 2]);
    ok(target, { type: 'scaleNodes', ids: ['t'], factor: 2 });
    expect(keys(target)).toEqual([true, 2]);
    expect(textNode(target).runs[0]!.size).toBe(20);
    ok(target, { type: 'copyStyle', id: 't' } as unknown as Command);
    ok(target, { type: 'pasteStyle', ids: ['u'] } as unknown as Command);
    expect(keys(target, 'u')).toEqual([undefined, undefined]);
    expect(textNode(target, 'u').runs[0]!.size).toBe(20);
    ok(target, { type: 'copyStyle', id: 'u' } as unknown as Command);
    ok(target, { type: 'pasteStyle', ids: ['t'] } as unknown as Command);
    expect(keys(target)).toEqual([true, 2]);
  });

  it('cuts an automatic truncated text by its height once a group resize makes it fixed', () => {
    const target = editor([node(FOUR, { ...autoHeight(20), ...cut() })]);
    ok(target, { type: 'refitText' });
    expect(target.query({ type: 'textLayout', id: 't' })!.lines).toHaveLength(4);
    const [group] = ok(target, { type: 'groupNodes', ids: ['t'], kind: 'group' });
    const { frame } = target.query({ type: 'node', id: group! })!;
    ok(target, {
      type: 'setFrames',
      frames: [{ id: group!, frame: { ...frame, height: frame.height / 2 } }],
    });
    const after = textNode(target);
    expect([after.sizing, after.truncate]).toEqual(['fixed', true]);
    const layout = target.query({ type: 'textLayout', id: 't' })!;
    expect(layout.lines.length).toBeLessThan(4);
    expect(drawnRuns(after, layout).endsWith('…')).toBe(true);
  });
});

describe('V115-A10 the cut layout', () => {
  it('keeps the lines that fit a fixed box, at least one', () => {
    const lines = (height: number) =>
      layoutOf(node(FOUR, { ...fixed(20, height), ...cut() })).lines.length;
    expect([5, 12, 23.9, 24, 30, 36, 47, 48, 100].map(lines)).toEqual([1, 1, 1, 2, 2, 3, 3, 4, 4]);
    // A bottom within 1e-6 of the height counts as inside.
    expect(lines(24 - 1e-9)).toBe(2);
  });

  it('keeps at most maxLines lines in each sizing, and the least of both limits', () => {
    for (const sizing of [fixed(20), autoHeight(20)]) {
      const layout = layoutOf(node(FOUR, { ...sizing, ...cut(2) }));
      expect([layout.lines.length, layout.height]).toEqual([2, 24]);
    }
    const auto = layoutOf(node('aaaa\nbb\ncc', cut(2)));
    expect([auto.lines.length, auto.height, auto.width]).toEqual([2, 24, 20]);
    expect(layoutOf(node(FOUR, { ...fixed(20, 30), ...cut(3) })).lines).toHaveLength(2);
    expect(layoutOf(node(FOUR, { ...fixed(20, 100), ...cut(3) })).lines).toHaveLength(3);
    // Without a line limit an automatic text is whole.
    expect(layoutOf(node(FOUR, { ...autoHeight(20), ...cut() })).lines).toHaveLength(4);
  });

  it('is the whole layout itself when every line is kept', () => {
    const cache = new TextLayoutCache(createFakeTextLayout());
    for (const text of [
      node(FOUR, { ...fixed(20, 100), ...cut() }),
      node(FOUR, { ...autoHeight(20), ...cut(4) }),
      node('a\nb', { ...autoHeight(20), ...cut(9), paragraphSpacing: 5 }),
    ]) {
      const layout = cache.layout(text);
      expect(layoutMarkers(layout).some((marker) => marker.after === true)).toBe(false);
      expect(layout).toEqual(cache.whole(text));
      const { truncate: _t, maxLines: _m, ...plain } = text as unknown as Record<string, unknown>;
      void _t;
      void _m;
      expect(layout).toEqual(cache.layout(plain as unknown as TextNodeV8));
    }
  });

  it('ends the last kept line in an ellipsis that fits the box', () => {
    const at = (width: number) => node(FOUR, { ...fixed(width), ...cut(2) });
    // 'bbb' and the ellipsis are 20 wide: they fit a box of 20, the hanging space gone.
    expect(shown(at(20))).toBe('aaa |bbb|…');
    const fit = layoutOf(at(20));
    expect(fit.lines[1]).toMatchObject({ left: 0, width: 20, start: 4, end: 8 });
    expect(layoutMarkers(fit)).toEqual([
      {
        run: 0,
        line: 1,
        y: fit.lines[1]!.baseline,
        fontList: fit.fontLists[0],
        clusters: [{ text: '…', x: 15, advance: 5 }],
        after: true,
      },
    ]);
    expect(fit.clusters.every((cluster) => cluster.line < 2 && cluster.end <= 7)).toBe(true);
    // Narrower boxes drop letters, down to the ellipsis alone.
    const narrow = (width: number) => shown(node('abc def', { ...fixed(width), ...cut(1) }));
    expect([19, 14, 9, 3, 0].map(narrow)).toEqual(['ab|…', 'a|…', '…', '…', '…']);
    const alone = layoutOf(node('abc def', { ...fixed(3), ...cut(1) }));
    expect(alone.lines[0]).toMatchObject({ left: 0, width: 5 });
    expect(layoutMarkers(alone)[0]!.clusters[0]!.x).toBe(0);
  });

  it('drops white space before the ellipsis, also when a letter goes', () => {
    // 'a b ' is 15 wide with its hanging space; 'a b' and the ellipsis need 17.5.
    expect(shown(node('a b ccc', { ...fixed(17.5), ...cut(1) }))).toBe('a b|…');
    expect(shown(node('a b ccc', { ...fixed(17), ...cut(1) }))).toBe('a|…');
    // A text cut only by a line break still ends in the ellipsis.
    expect(shown(node('abc\n', { ...fixed(50), ...cut(1) }))).toBe('abc|…');
  });

  it('places the cut line by the alignment', () => {
    for (const [align, left] of [
      ['left', 0],
      ['center', 5],
      ['right', 10],
    ] as const) {
      const layout = layoutOf(node('aaa bbb', { ...fixed(30), ...cut(1), align }));
      expect(layout.lines[0], align).toMatchObject({ left, width: 20 });
      expect(layout.clusters.map((cluster) => cluster.x)).toEqual([left, left + 5, left + 10]);
      expect(layoutMarkers(layout)[0]!.clusters[0]!.x).toBe(left + 15);
    }
  });

  it('takes the style of the last kept run, or of the run at an empty line', () => {
    const runs = [run('ab '), run('cd ef', { weight: 700, size: 20 })];
    const two = node(runs, { ...fixed(30), ...cut(2) });
    const scene = textContent(two, layoutOf(two)).runs;
    expect(scene.map((r) => r.clusters.map((c) => c.text).join(''))).toEqual(['ab ', 'cd', '…']);
    expect(scene[2]).toMatchObject({ size: 20, weight: 700 });
    expect(scene[2]!.clusters[0]).toMatchObject({ x: 20, advance: 10 });
    expect('underline' in scene[2]!).toBe(false);
    const one = node(runs, { ...fixed(30), ...cut(1) });
    const first = textContent(one, layoutOf(one)).runs;
    expect(first.map((r) => r.clusters.map((c) => c.text).join(''))).toEqual(['ab', '…']);
    expect(first[1]).toMatchObject({ size: 10 });
    expect('weight' in first[1]!).toBe(false);
    // The style changes with the letters dropped: 'cd' does not fit beside a 10 wide ellipsis.
    const tight = node(runs, { ...fixed(26), ...cut(2) });
    expect(shown(tight)).toBe('ab |c|…');
    expect(layoutMarkers(layoutOf(tight))[0]!.run).toBe(1);
    const empty = node([run('ab\n'), run('\ncd', { italic: true })], { ...fixed(50), ...cut(2) });
    const blank = textContent(empty, layoutOf(empty)).runs;
    expect(blank.map((r) => r.clusters.map((c) => c.text).join(''))).toEqual(['ab', '…']);
    expect(blank[1]).toMatchObject({ italic: true });
    expect(blank[1]!.clusters[0]!.x).toBe(0);
  });

  it('keeps an underline to the last kept letter', () => {
    const text = node([run(FOUR, { underline: true })], { ...fixed(20), ...cut(2) });
    const scene = textContent(text, layoutOf(text)).runs;
    expect(scene[1]!.underline).toBeDefined();
    expect('underline' in scene[2]!).toBe(false);
  });

  it('cuts after the paragraph spacing and before the vertical alignment', () => {
    const spaced = layoutOf(node('a\nb\nc', { ...fixed(50, 30), ...cut(), paragraphSpacing: 6 }));
    expect(spaced.lines.map((line) => line.top)).toEqual([0, 18]);
    expect(spaced.height).toBe(30);
    for (const [verticalAlign, top] of [
      ['middle', 8],
      ['bottom', 16],
    ] as const) {
      const layout = layoutOf(node('a\nb\nc\nd', { ...fixed(50, 40), ...cut(2), verticalAlign }));
      expect(layout.lines.map((line) => line.top)).toEqual([top, top + 12]);
      expect(layoutMarkers(layout)[0]!.y).toBe(layout.lines[1]!.baseline);
    }
  });

  it('cuts lists inside their indent and drops the markers of cut lines', () => {
    const paragraphs = [{ list: 'bullet' }, { list: 'bullet' }];
    const text = node('aaa bbb\nccc', { ...autoHeight(40), ...cut(1), paragraphs });
    const layout = layoutOf(text);
    expect(drawnRuns(text, layout)).toBe('•|aaa|…');
    expect(layout.lines).toHaveLength(1);
    expect(layout.lines[0]).toMatchObject({ left: 15, width: 20 });
    expect(layoutMarkers(layout).map((marker) => marker.after === true)).toEqual([false, true]);
    expect(layoutMarkers(layout)[1]!.clusters[0]!.x).toBe(30);
    // The room is the width less the indent: 15 + 15 + 5 does not fit 34.
    const tight = node('aaa bbb\nccc', { ...autoHeight(34), ...cut(1), paragraphs });
    expect(shown(tight)).toBe('•|aa|…');
    const numbered = node('aaa\nbbb\nccc', {
      ...autoHeight(60),
      ...cut(2),
      paragraphs: [{ list: 'number' }, { list: 'number', level: 2 }, { list: 'number' }],
    });
    expect(shown(numbered)).toBe('1.|aaa|a.|bbb|…');
  });

  it('places a centred or right-aligned list line and its marker inside the indent', () => {
    const paragraphs = [{ list: 'bullet' }, { list: 'bullet' }];
    for (const [align, free] of [
      ['left', 0],
      ['center', 2.5],
      ['right', 5],
    ] as const) {
      const text = node('aaa bbb\nccc', { ...autoHeight(40), ...cut(1), paragraphs, align });
      const whole = new TextLayoutCache(createFakeTextLayout()).whole(text);
      const layout = layoutOf(text);
      // Indent 15, then 'aaa' and the ellipsis (20) in the 25 left.
      expect(layout.lines[0], align).toMatchObject({ left: 15 + free, width: 20 });
      const [bullet, dots] = layoutMarkers(layout);
      expect(dots!.clusters[0]!.x).toBe(30 + free);
      // The bullet keeps its distance to the line's start.
      const before = layoutMarkers(whole)[0]!.clusters[0]!.x - whole.lines[0]!.left;
      expect(bullet!.clusters[0]!.x - layout.lines[0]!.left).toBe(before);
    }
  });

  it('starts at the indent when the ellipsis is wider than a centred or right-aligned box', () => {
    for (const align of ['center', 'right'] as const) {
      const layout = layoutOf(node('abc def', { ...fixed(3), ...cut(1), align }));
      expect(layout.lines[0], align).toMatchObject({ left: 0, width: 5 });
      expect(layoutMarkers(layout)[0]!.clusters[0]!.x).toBe(0);
    }
  });

  it('cuts a spaced list by the box height, using the moved lines', () => {
    const paragraphs = [{ list: 'bullet' }, { list: 'bullet' }, { list: 'bullet' }];
    const at = (height: number, paragraphSpacing: number) =>
      layoutOf(
        node('aa\nbb\ncc', { ...fixed(60, height), ...cut(), paragraphs, paragraphSpacing }),
      );
    // Without spacing two lines end at 24; with 10 the second ends at 34.
    expect([at(30, 0).lines.length, at(30, 10).lines.length, at(34, 10).lines.length]).toEqual([
      2, 1, 2,
    ]);
    const spaced = at(34, 10);
    expect(spaced.lines[1]).toMatchObject({ top: 22, left: 15, width: 15 });
    expect(layoutMarkers(spaced).map((marker) => marker.y)).toEqual([
      spaced.lines[0]!.baseline,
      spaced.lines[1]!.baseline,
      spaced.lines[1]!.baseline,
    ]);
    const plain = (height: number) =>
      layoutOf(node('a\nb\nc', { ...fixed(50, height), ...cut(), paragraphSpacing: 10 })).lines
        .length;
    expect([plain(30), plain(34), plain(56)]).toEqual([1, 2, 3]);
  });

  it('drops a tab before the ellipsis as a space', () => {
    expect(shown(node('ab\t\ncd', { ...fixed(50), ...cut(1) }))).toBe('ab|…');
  });

  it('measures the ellipsis with the letter spacing of the text', () => {
    const text = node('aaa bbb', { ...fixed(40), ...cut(1), letterSpacing: 0.2 });
    const layout = layoutOf(text);
    const plain = layoutOf(node('…', { letterSpacing: 0.2 }));
    const dots = layoutMarkers(layout)[0]!.clusters[0]!;
    expect(dots.advance).toBe(plain.clusters[0]!.advance);
    expect(dots.advance).not.toBe(5);
    const last = layout.clusters[layout.clusters.length - 1]!;
    expect(dots.x).toBeCloseTo(last.x + last.advance, 9);
  });

  it('survives a negative letter spacing and keeps widths at zero or more', () => {
    for (const sizing of [{}, autoHeight(20), fixed(20, 12)]) {
      const text = node('ab\ncd', { ...sizing, ...cut(1), letterSpacing: -1 });
      const layout = layoutOf(text);
      expect(layout.lines).toHaveLength(1);
      expect(layout.lines[0]!.width).toBeGreaterThanOrEqual(0);
      const frame = refitFrame(text, layout);
      expect(frame.width).toBeGreaterThanOrEqual(0);
      expect(drawnRuns(text, layout).endsWith('…')).toBe(true);
    }
  });

  it('keeps or drops a long grapheme whole', () => {
    const long = `x${'\u0301'.repeat(SCENE_TEXT_MAX_CLUSTER_UNITS + 4)}`;
    const pieces = (width: number) => {
      const text = node(`${long} yy`, { ...fixed(width), ...cut(1) });
      const layout = layoutOf(text);
      return [layout.clusters.length, layoutMarkers(layout)[0]!.clusters[0]!.x];
    };
    const whole = layoutOf(node(long, fixed(50))).clusters.length;
    expect(whole).toBeGreaterThan(1);
    // The content ends after the first piece's advance, not at a later piece's start.
    expect(pieces(10)).toEqual([whole, 5]);
    expect(pieces(9)).toEqual([0, 0]);
  });

  it('cuts the display text of a cased run', () => {
    const text = node([run('ab cd', { case: 'upper' })], { ...fixed(15), ...cut(1) });
    expect(shown(text)).toBe('AB|…');
  });

  it('gives texts that differ in height, limit or truncation their own layouts', () => {
    const cache = new TextLayoutCache(createFakeTextLayout());
    const count = (props: Record<string, unknown>) =>
      cache.layout(node(FOUR, { ...fixed(20, 100), ...props })).lines.length;
    expect([
      count(cut()),
      count({ ...cut(), frame: { x: 0, y: 0, width: 20, height: 24 } }),
      count({ ...cut(), frame: { x: 0, y: 0, width: 20, height: 12 } }),
      count(cut(3)),
      count(cut(1)),
      count({}),
      count({ verticalAlign: 'middle', ...cut(2) }),
      count({ verticalAlign: 'middle' }),
    ]).toEqual([4, 2, 1, 3, 1, 4, 2, 4]);
    // The same for texts with a spacing, a vertical alignment or lists.
    const tops = (props: Record<string, unknown>) =>
      cache.layout(node('a\nb\nc\nd', { ...fixed(50, 100), ...props })).lines.map((l) => l.top);
    expect(tops(cut(2))).toEqual([0, 12]);
    expect(tops({ ...cut(2), paragraphSpacing: 6 })).toEqual([0, 18]);
    expect(tops({ ...cut(2), verticalAlign: 'bottom' })).toEqual([76, 88]);
    expect(tops({ ...cut(3), verticalAlign: 'bottom' })).toEqual([64, 76, 88]);
    const paragraphs = [{ list: 'bullet' }, { list: 'bullet' }, { list: 'bullet' }, {}];
    expect(tops({ ...cut(2), paragraphs })).toEqual([0, 12]);
    expect(tops({ ...cut(3), paragraphs })).toEqual([0, 12, 24]);
    expect(tops({ ...cut(), paragraphs, frame: { x: 0, y: 0, width: 50, height: 12 } })).toEqual([
      0,
    ]);
    expect(tops({ ...cut(2), paragraphs, paragraphSpacing: 6 })).toEqual([0, 18]);
    const text = node(FOUR, { ...fixed(20), ...cut(2) });
    expect(cache.layout(text)).toBe(cache.layout({ ...text }));
    expect(cache.whole(text).lines).toHaveLength(4);
    expect(cache.whole(text)).toBe(cache.whole({ ...text }));
  });

  it('lays a cut text out again after a font load', () => {
    const port = createFakeTextLayout();
    const cache = new TextLayoutCache(port);
    const text = node(FOUR, { ...fixed(20), ...cut(2) });
    const before = cache.layout(text);
    const calls = port.layoutCalls;
    expect(cache.layout(text)).toBe(before);
    expect(port.layoutCalls).toBe(calls);
    port.bump();
    const after = cache.layout(text);
    expect(after).not.toBe(before);
    expect(after.generation).toBe(port.generation);
    expect(drawnRuns(text, after)).toBe('aaa |bbb|…');
    // The whole request and the ellipsis were both measured again.
    expect(port.layoutCalls).toBe(calls + 2);
  });
});

describe('V115-A11 scene, exports and text edit mode', () => {
  type Drawn = Readonly<{
    id: string;
    kind: string;
    runs: readonly { clusters: { text: string }[] }[];
  }>;

  /** What the renderer last got for node `id`, as its runs' texts. */
  function drawnOn(renderer: RecordingRenderer, id: string): string | null {
    let found: string | null = null;
    for (const call of renderer.calls) {
      if (call.method === 'setCamera') continue;
      const input = call.input as unknown as Record<string, readonly Drawn[] | undefined>;
      const nodes = [...(input.nodes ?? []), ...(input.inserted ?? []), ...(input.updated ?? [])];
      for (const entry of nodes) {
        if (entry.id === id && entry.kind === 'text') {
          found = entry.runs.map((r) => r.clusters.map((c) => c.text).join('')).join('|');
        }
      }
      const removed = (call.input as unknown as { removed?: readonly string[] }).removed ?? [];
      if (removed.includes(id)) found = null;
    }
    return found;
  }
  const FEATURES = {
    pathFills: 'supported',
    paints: 'gradient',
    dashes: 'supported',
    groupOpacity: 'supported',
    textNodes: 'supported',
  } as const;
  function attached(nodes: readonly { id: string; parent?: string }[]) {
    const target = editor(nodes);
    const renderer = new RecordingRenderer('supported', FEATURES);
    target.attachRenderer(renderer);
    return { target, renderer };
  }
  const WHOLE = 'aaa |bbb |ccc |ddd';
  const CUT = 'aaa |bbb|…';
  const truncated = () =>
    node(FOUR, { ...autoHeight(20), ...cut(2), frame: { x: 0, y: 0, width: 20, height: 24 } });

  it('leaves the ellipsis out before any list marker at the cluster bound (T4)', () => {
    const paragraphs = [{ list: 'bullet' }, { list: 'bullet' }, {}];
    const drawn = (letters: number) => {
      const text = node(`a\n${'c'.repeat(letters)}\n`, { ...fixed(1e6), ...cut(2), paragraphs });
      const { runs } = textContent(text, layoutOf(text));
      expect(runs.reduce((total, r) => total + r.clusters.length, 0)).toBeLessThanOrEqual(
        SCENE_TEXT_MAX_CLUSTERS,
      );
      return runs.map((r) => r.clusters[0]!.text).join('');
    };
    // Room for three more clusters: both bullets and the ellipsis. Room for two: the bullets.
    expect(drawn(SCENE_TEXT_MAX_CLUSTERS - 4)).toBe('•a•c…');
    expect(drawn(SCENE_TEXT_MAX_CLUSTERS - 3)).toBe('•a•c');
  });

  it('exports the kept characters and the ellipsis', () => {
    const target = editor([truncated()]);
    const svg = JSON.stringify(target.query({ type: 'exportSvg', ids: ['t'] }));
    const text = svg.replace(/<[^>]*>/gu, '');
    expect(text).toContain('…');
    expect(text).not.toContain('ccc');
  });

  it('draws the edited text whole and the others cut, and cuts again on leaving', () => {
    const { target, renderer } = attached([
      truncated(),
      node(FOUR, { ...autoHeight(20), ...cut(1) }, 'u'),
    ]);
    expect([drawnOn(renderer, 't'), drawnOn(renderer, 'u')]).toEqual([CUT, 'aaa|…']);
    const revision = target.getSnapshot().revision;
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 15 });
    expect([drawnOn(renderer, 't'), drawnOn(renderer, 'u')]).toEqual([WHOLE, 'aaa|…']);
    // The query, an export and the frame stay cut; the caret works on the whole text.
    expect(target.query({ type: 'textLayout', id: 't' })!.lines).toHaveLength(2);
    expect(JSON.stringify(target.query({ type: 'exportSvg', ids: ['t'] }))).not.toContain('ddd');
    expect(target.getSnapshot().textEdit).toMatchObject({ id: 't', anchor: 15, focus: 15 });
    const overlay = target.query({ type: 'textEditOverlay' })!;
    expect(overlay.caret![0].y).toBeGreaterThanOrEqual(36);
    ok(target, { type: 'exitTextEdit' });
    expect(drawnOn(renderer, 't')).toBe(CUT);
    expect(target.getSnapshot().revision).toBe(revision);
  });

  it('keeps the box at the kept lines while typing, and undo and redo inside the mode', () => {
    const { target, renderer } = attached([truncated()]);
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 15 });
    const type = (data: string) =>
      target.execute({ type: 'input', event: { kind: 'textinput', text: data } });
    type(' eee');
    expect(textNode(target).runs[0]!.text).toBe(`${FOUR} eee`);
    expect(textNode(target).frame.height).toBe(24);
    expect(drawnOn(renderer, 't')).toBe(`${WHOLE} |eee`);
    ok(target, { type: 'undo' });
    expect(target.getSnapshot().textEdit?.id).toBe('t');
    expect(drawnOn(renderer, 't')).toBe(WHOLE);
    ok(target, { type: 'redo' });
    expect(drawnOn(renderer, 't')).toBe(`${WHOLE} |eee`);
    ok(target, { type: 'exitTextEdit' });
    expect(drawnOn(renderer, 't')).toBe('aaa |bbb|…');
  });

  it('cuts again when the mode ends by a lock, a page switch or the loss of truncation', () => {
    const lock = attached([truncated()]);
    ok(lock.target, { type: 'enterTextEdit', id: 't', anchor: 0 });
    ok(lock.target, { type: 'setLayerState', ids: ['t'], locked: true });
    expect(lock.target.getSnapshot().textEdit).toBeNull();
    expect(drawnOn(lock.renderer, 't')).toBe(CUT);

    const page = attached([truncated()]);
    ok(page.target, { type: 'enterTextEdit', id: 't', anchor: 0 });
    ok(page.target, { type: 'setActivePage', id: 'p2' } as unknown as Command);
    expect(page.target.getSnapshot().textEdit).toBeNull();
    ok(page.target, { type: 'setActivePage', id: 'p1' } as unknown as Command);
    expect(drawnOn(page.renderer, 't')).toBe(CUT);

    const off = attached([truncated()]);
    ok(off.target, { type: 'enterTextEdit', id: 't', anchor: 0 });
    ok(off.target, { type: 'setTextProps', id: 't', truncate: false });
    expect(drawnOn(off.renderer, 't')).toBe(WHOLE);
    ok(off.target, { type: 'setTextProps', id: 't', truncate: true, maxLines: 1 });
    // Still in the mode: whole. After it: cut at the new limit.
    expect(off.target.getSnapshot().textEdit?.id).toBe('t');
    expect(drawnOn(off.renderer, 't')).toBe(WHOLE);
    ok(off.target, { type: 'exitTextEdit' });
    expect(drawnOn(off.renderer, 't')).toBe('aaa|…');
  });

  it('removes the drawing with the node, and cuts after an undo that leaves the mode', () => {
    const { target, renderer } = attached([truncated()]);
    ok(target, { type: 'setTextProps', id: 't', maxLines: 1 });
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 0 });
    expect(drawnOn(renderer, 't')).toBe(WHOLE);
    ok(target, { type: 'exitTextEdit' });
    ok(target, { type: 'undo' });
    expect(drawnOn(renderer, 't')).toBe(CUT);
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 0 });
    ok(target, { type: 'deleteNodes', ids: ['t'] });
    expect(target.getSnapshot().textEdit).toBeNull();
    expect(drawnOn(renderer, 't')).toBeNull();
  });

  it('cuts an instance text as its source, and draws it whole while the source is edited', () => {
    const { target, renderer } = attached([truncated()]);
    const symbol = ok(target, { type: 'createSymbol', ids: ['t'] })[0]!;
    const instance = ok(target, {
      type: 'createInstance',
      symbol,
      parent: 'p1',
      x: 200,
      y: 200,
    } as unknown as Command)[0]!;
    /** Every text the renderer holds, by scene id. */
    const all = () => {
      const texts = new Map<string, string>();
      for (const call of renderer.calls) {
        if (call.method === 'setCamera') continue;
        const input = call.input as unknown as Record<string, readonly Drawn[] | undefined>;
        for (const entry of [
          ...(input.nodes ?? []),
          ...(input.inserted ?? []),
          ...(input.updated ?? []),
        ]) {
          if (entry.kind !== 'text') continue;
          texts.set(
            entry.id,
            entry.runs.map((r) => r.clusters.map((c) => c.text).join('')).join('|'),
          );
        }
      }
      return [...texts.values()];
    };
    expect(all()).toEqual([CUT, CUT]);
    ok(target, { type: 'setScope', id: symbol } as unknown as Command);
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 0 });
    expect(all()).toEqual([WHOLE, WHOLE]);
    ok(target, { type: 'exitTextEdit' });
    expect(all()).toEqual([CUT, CUT]);
    ok(target, { type: 'detachInstances', ids: [instance] });
    const copy = Object.values(target.getSnapshot().document.nodes).find(
      (n): n is TextNodeV8 => n.type === 'text' && n.id !== 't',
    )!;
    expect([copy.truncate, copy.maxLines, shown(copy)]).toEqual([true, 2, CUT]);
  });

  it('keeps an instance with its own text cut while the source is edited', () => {
    const { target, renderer } = attached([truncated()]);
    const symbol = ok(target, { type: 'createSymbol', ids: ['t'] })[0]!;
    const instance = ok(target, {
      type: 'createInstance',
      symbol,
      parent: 'p1',
      x: 200,
      y: 200,
    } as unknown as Command)[0]!;
    ok(target, { type: 'setInstanceText', id: instance, node: 't', runs: [run('xxx yyy zzz')] });
    const texts = () => {
      const found = new Set<string>();
      for (const call of renderer.calls) {
        if (call.method === 'setCamera') continue;
        const input = call.input as unknown as Record<string, readonly Drawn[] | undefined>;
        for (const entry of [...(input.inserted ?? []), ...(input.updated ?? [])]) {
          if (entry.kind !== 'text') continue;
          found.add(entry.runs.map((r) => r.clusters.map((c) => c.text).join('')).join('|'));
        }
      }
      return found;
    };
    expect(texts().has('xxx |yyy|…')).toBe(true);
    ok(target, { type: 'setScope', id: symbol } as unknown as Command);
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 0 });
    expect(drawnOn(renderer, 't')).toBe(WHOLE);
    expect(texts().has('xxx |yyy |zzz')).toBe(false);
  });

  it('cuts after truncation is switched on inside the mode, and after an undone creation', () => {
    const { target, renderer } = attached([node(FOUR, autoHeight(20))]);
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 0 });
    ok(target, { type: 'setTextProps', id: 't', truncate: true, maxLines: 2 });
    expect(target.getSnapshot().textEdit?.id).toBe('t');
    expect(drawnOn(renderer, 't')).toBe(WHOLE);
    expect(textNode(target).frame.height).toBe(24);
    ok(target, { type: 'exitTextEdit' });
    expect(drawnOn(renderer, 't')).toBe(CUT);

    const made = attached([]);
    const [id] = ok(made.target, {
      type: 'createText',
      frame: { x: 0, y: 0, width: 20, height: 10 },
      runs: [run(FOUR)],
      sizing: 'autoHeight',
      truncate: true,
      maxLines: 2,
    });
    ok(made.target, { type: 'enterTextEdit', id: id!, anchor: 0 });
    expect(drawnOn(made.renderer, id!)).toBe(WHOLE);
    ok(made.target, { type: 'undo' });
    expect(made.target.getSnapshot().textEdit).toBeNull();
    expect(drawnOn(made.renderer, id!)).toBeNull();
    ok(made.target, { type: 'redo' });
    expect(drawnOn(made.renderer, id!)).toBe(CUT);
  });

  it('composes in a hidden line of the whole text, the box staying at the kept lines', () => {
    const { target, renderer } = attached([truncated()]);
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 15 });
    const input = (event: unknown) => target.execute({ type: 'input', event } as Command);
    input({ kind: 'compositionstart' });
    input({ kind: 'compositionupdate', data: 'ee' });
    expect(target.getSnapshot().textEdit).toMatchObject({
      id: 't',
      composition: { start: 15, end: 17 },
    });
    // Every line of the whole text, the composing letters at its end.
    expect(drawnOn(renderer, 't')!.replaceAll('|', '')).toBe(`${FOUR}ee`);
    expect(textNode(target).frame.height).toBe(24);
    input({ kind: 'compositionend', data: 'ee' });
    expect(target.getSnapshot().textEdit).toMatchObject({
      anchor: 17,
      focus: 17,
      composition: null,
    });
    expect(textNode(target).runs[0]!.text).toBe(`${FOUR}ee`);
    ok(target, { type: 'exitTextEdit' });
    expect(drawnOn(renderer, 't')).toBe(CUT);
  });

  it('counts a press on a line below the box as inside the edited text (T6)', () => {
    const { target } = attached([truncated()]);
    const modifiers = { shift: false, alt: false, meta: false, ctrl: false };
    const press = (x: number, y: number) => {
      for (const kind of ['pointerdown', 'pointerup']) {
        target.execute({ type: 'input', event: { kind, point: { x, y }, modifiers } } as Command);
      }
    };
    ok(target, { type: 'setSelection', ids: ['t'] });
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 0 });
    // Line 4 ('ddd') spans y 36 to 48, below the 24 high box.
    press(7, 42);
    expect(target.getSnapshot().textEdit).toMatchObject({ id: 't', anchor: 13, focus: 13 });
    // Beside the box, and below the whole text, a press still ends the mode.
    press(7, 60);
    expect(target.getSnapshot().textEdit).toBeNull();
    // A text that is not truncated keeps its box: a press on its overflow ends the mode.
    const plain = attached([node(FOUR, fixed(20, 24))]).target;
    ok(plain, { type: 'setSelection', ids: ['t'] });
    ok(plain, { type: 'enterTextEdit', id: 't', anchor: 0 });
    for (const kind of ['pointerdown', 'pointerup']) {
      plain.execute({
        type: 'input',
        event: { kind, point: { x: 7, y: 42 }, modifiers },
      } as Command);
    }
    expect(plain.getSnapshot().textEdit).toBeNull();
    // Outside the mode the box is the frame: a press below it does not select the text.
    ok(target, { type: 'setSelection', ids: [] });
    press(7, 42);
    expect(target.getSnapshot().selection).toEqual([]);
  });

  it('enters by a double-click on the word shown at the point', () => {
    const { target, renderer } = attached([truncated()]);
    const modifiers = { shift: false, alt: false, meta: false, ctrl: false };
    target.execute({
      type: 'input',
      event: { kind: 'doubleclick', point: { x: 6, y: 18 }, modifiers },
    });
    // The pressed word of the cut text ('bbb' on its second line) is selected.
    expect(target.getSnapshot().textEdit).toMatchObject({ id: 't', anchor: 4, focus: 7 });
    expect(drawnOn(renderer, 't')).toBe(WHOLE);
    // With a vertical alignment the cut text sits elsewhere than the whole one: the press still
    // finds the visible word, not a hidden one.
    for (const verticalAlign of ['middle', 'bottom'] as const) {
      const aligned = attached([
        node('aaa\nbbb\nccc\nddd', { ...fixed(50, 100), ...cut(1), verticalAlign }),
      ]).target;
      const y = verticalAlign === 'middle' ? 50 : 94;
      aligned.execute({
        type: 'input',
        event: { kind: 'doubleclick', point: { x: 6, y }, modifiers },
      });
      expect(aligned.getSnapshot().textEdit, verticalAlign).toMatchObject({ anchor: 0, focus: 3 });
    }
  });
});

describe('V115-A12 panel', () => {
  const panel = (target: Editor) =>
    renderToString(
      createElement(
        EditorProvider as ComponentType<{ editor: Editor }>,
        { editor: target },
        createElement(PropertyPanel),
      ),
    );
  const box = (html: string) => /<input[^>]*aria-label="Truncate text"[^>]*>/u.exec(html)?.[0];
  const field = (html: string) =>
    /<input[^>]*aria-label="[^"]*Max lines[^"]*"[^>]*>/u.exec(html)?.[0];

  it('shows the switch and the line limit of one text', () => {
    const target = editor([node(FOUR, { ...autoHeight(20), ...cut(2) }), node('zz', {}, 'u')]);
    ok(target, { type: 'setSelection', ids: ['t'] });
    let html = panel(target);
    expect(box(html)).toMatch(/checked/u);
    expect(field(html)).toMatch(/value="2"/u);
    expect(field(html)).not.toMatch(/disabled/u);
    expect(field(html)).toMatch(/data-number/u);
    ok(target, { type: 'setSelection', ids: ['u'] });
    html = panel(target);
    expect(box(html)).not.toMatch(/checked/u);
    expect(field(html)).toMatch(/value=""/u);
    expect(field(html)).toMatch(/disabled/u);
    ok(target, { type: 'setSelection', ids: ['t', 'u'] });
    html = panel(target);
    expect(box(html)).toMatch(/disabled/u);
    expect(field(html)).toMatch(/disabled/u);
  });

  it('reads the limit and builds the commands', () => {
    const text = node(FOUR, cut(7));
    expect(maxLinesText([text])).toBe('7');
    expect(maxLinesText([node(FOUR, cut())])).toBe('');
    expect(maxLinesText([text, node(FOUR, cut(), 'u')])).toBeNull();
    expect(maxLinesText([])).toBe('');
    expect(textPropsCommand(text, { truncate: false })).toEqual({
      type: 'setTextProps',
      id: 't',
      truncate: false,
    });
    expect(textPropsCommand(text, { maxLines: null })).toEqual({
      type: 'setTextProps',
      id: 't',
      maxLines: null,
    });
  });
});
