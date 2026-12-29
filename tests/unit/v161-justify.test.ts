import type { TextLayoutPort, TextLayoutResult } from '@vector-studio/contracts';
import {
  FORMAT_REVISION,
  parseDocument,
  serializeDocument,
  type DocumentV8,
  type TextNodeV8,
  type TextParagraph,
  type TextRun,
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
import { layoutMarkers } from '../../packages/editor-core/src/text-lists.js';
import { layoutRequest, TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { REVISION_RULES, requiredRevision } from '../../packages/model/src/format-revision.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { v8Node } from '../support/schema-v7.js';

// V-161 contract (docs/plans/viz-v161-text-justify-links-spacing-contract.md), unit U1: the
// `justify` value (V161-A02), the stretch (A03), the steps around it (A05) and the CSS (A14).
// Layouts come from the fake port: at size 10 a letter and U+00A0 advance 5, a space 2.5, a
// Hangul syllable 10; lines are 12 high and break after spaces.

const B: TextParagraph = { list: 'bullet' };
const N: TextParagraph = { list: 'number' };
const P: TextParagraph = {};
const NBSP = '\u00a0';
const WIDE = '\u3000';

const run = (text: string, extra: Partial<TextRun> = {}): TextRun => ({
  text,
  family: 'Test',
  size: 10,
  color: { r: 0, g: 0, b: 0, a: 1 },
  ...extra,
});
function node(
  runs: readonly TextRun[] | string,
  props: Record<string, unknown> = {},
  id = 't',
): TextNodeV8 {
  return v8Node({
    id,
    name: id,
    parent: 'p1',
    frame: { x: 0, y: 0, width: 40, height: 200 },
    rotation: 0,
    constraints: { horizontal: 'start', vertical: 'start' },
    opacity: 1,
    visible: true,
    type: 'text',
    runs: typeof runs === 'string' ? [run(runs)] : runs,
    sizing: 'fixed',
    align: 'justify',
    letterSpacing: 0,
    lineHeight: 1.2,
    ...props,
  }) as unknown as TextNodeV8;
}
const box = (width: number, height = 200) => ({ frame: { x: 0, y: 0, width, height } });
const left = (text: TextNodeV8): TextNodeV8 => ({ ...text, align: 'left' });
const layoutOf = (text: TextNodeV8, port: TextLayoutPort = createFakeTextLayout()) =>
  new TextLayoutCache(port).layout(text);
const widths = ({ lines }: TextLayoutResult) => lines.map(({ width }) => width);
const xs = ({ clusters }: TextLayoutResult, line: number) =>
  clusters.filter((cluster) => cluster.line === line).map(({ x }) => x);

const doc = (nodes: readonly { id: string }[], more: Record<string, unknown> = {}) =>
  ({
    schemaVersion: 8,
    id: 'doc',
    pages: [{ id: 'p1', name: 'Page 1', children: nodes.map(({ id }) => id) }],
    nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
    ...more,
  }) as unknown as DocumentV8;
function editor(nodes: readonly { id: string }[]): Editor {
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

describe('V161-A02 the value `justify`', () => {
  const rule = REVISION_RULES.find(({ item }) => item === 'V-161 justified text')!;

  it('is written with its revision and read back, and left out of other texts', () => {
    const justified = doc([node('ab')]);
    const bytes = serializeDocument(justified);
    expect(FORMAT_REVISION).toBeGreaterThanOrEqual(rule.revision);
    expect(JSON.parse(bytes)).toMatchObject({
      formatRevision: rule.revision,
      nodes: { t: { align: 'justify' } },
    });
    const read = parseDocument(bytes);
    expect(read.ok && serializeDocument(read.document)).toBe(bytes);
    for (const align of ['left', 'center', 'right']) {
      expect(serializeDocument(doc([node('ab', { align })]))).not.toContain('formatRevision');
    }
  });

  it('needs a later build than the one before it', () => {
    const before = REVISION_RULES.filter(({ revision }) => revision < rule.revision);
    expect(requiredRevision(doc([node('ab')]), before)).toBe(1);
    const next = JSON.stringify({ ...doc([node('ab')]), formatRevision: FORMAT_REVISION + 1 });
    expect(parseDocument(next)).toMatchObject({ ok: false, code: 'document.newer-version' });
  });

  it('refuses any other word', () => {
    for (const align of ['Justify', 'justified', 'start', '', null]) {
      expect(parseDocument(JSON.stringify(doc([node('ab', { align })])))).toMatchObject({
        ok: false,
        code: 'document.invalid-field',
        path: '/nodes/t/align',
      });
    }
  });

  it('is taken by createText and setTextProps, and undone in one step', () => {
    const target = editor([node('aa bb cc', { align: 'left' })]);
    ok(target, { type: 'setTextProps', id: 't', align: 'justify' });
    expect(textNode(target).align).toBe('justify');
    ok(target, { type: 'undo' });
    expect(textNode(target).align).toBe('left');
    const [id] = ok(target, {
      type: 'createText',
      frame: { x: 0, y: 0, width: 40, height: 40 },
      runs: [run('aa')],
      sizing: 'fixed',
      align: 'justify',
    });
    expect(textNode(target, id).align).toBe('justify');
  });
});

/** Mulberry32. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('V161-A03 the stretch', () => {
  it('fills each wrapped line by its spaces and nothing else, over 200 random texts', () => {
    let stretched = 0;
    let kept = 0;
    for (let seed = 1; seed <= 200; seed += 1) {
      const next = random(seed);
      const pick = <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)]!;
      const words = Array.from({ length: 6 + Math.floor(next() * 30) }, () => {
        const letters = pick(['abcdefghijklmnopqrstuvwxyz', '가나다라마바사아자차카타']);
        const word = letters.slice(0, 1 + Math.floor(next() * (letters.length * 0.8)));
        return word + pick([' ', ' ', ' ', '  ', '   ', NBSP, '\n', '\n ']);
      });
      const text = words.join('');
      const at = Math.floor(next() * text.length);
      const runs = [run(text.slice(0, at)), run(text.slice(at), { size: 8 + next() * 20 })].filter(
        (part) => part.text !== '',
      );
      const justified = node(runs, {
        ...box(60 + next() * 200),
        sizing: pick(['fixed', 'autoHeight']),
        letterSpacing: pick([0, 0.1, -0.05]),
        ...(next() < 0.5 ? {} : { paragraphs: text.split('\n').map(() => pick([P, B, N])) }),
      });
      const before = layoutOf(left(justified));
      const after = layoutOf(justified);
      const label = `seed ${seed}`;
      expect({ ...after, lines: 0, clusters: 0 }, label).toEqual({
        ...before,
        lines: 0,
        clusters: 0,
      });
      expect(layoutMarkers(after), label).toEqual(layoutMarkers(before));
      before.lines.forEach((line, index) => {
        const was = before.clusters.filter((cluster) => cluster.line === index);
        const now = after.clusters.filter((cluster) => cluster.line === index);
        const word = (cluster: { start: number; end: number }) =>
          text.slice(cluster.start, cluster.end);
        const last = was.map((cluster) => word(cluster) !== ' ').lastIndexOf(true);
        const points = was.slice(0, Math.max(0, last)).filter((c) => [' ', NBSP].includes(word(c)));
        const wraps = line.end < text.length && text[line.end] !== '\n';
        const room = before.width - line.left;
        if (!wraps || points.length === 0 || room <= line.width) {
          kept += 1;
          expect(after.lines[index], label).toEqual(line);
          expect(now, label).toEqual(was);
          return;
        }
        stretched += 1;
        expect(after.lines[index], label).toEqual({ ...line, width: room });
        const end = now[last]!.x + now[last]!.advance;
        expect(Math.abs(end - before.width), label).toBeLessThanOrEqual(1e-6);
        const grown = (room - line.width) / points.length;
        now.forEach((cluster, k) => {
          const earlier = points.filter((point) => point.start < cluster.start).length;
          const { x, advance, ...rest } = was[k]!;
          expect(cluster, label).toMatchObject(rest);
          expect(cluster.x, label).toBeCloseTo(x + earlier * grown, 9);
          if (points.includes(was[k]!)) expect(cluster.advance).toBeCloseTo(advance + grown, 9);
          else expect(cluster.advance, label).toBe(advance);
        });
      });
    }
    // Both kinds of line were met often.
    expect(Math.min(stretched, kept)).toBeGreaterThan(300);
  });

  it('asks the port for the layout of `left`', () => {
    const text = node('aa bb');
    expect(layoutRequest(text)).toEqual(layoutRequest(left(text)));
  });
});

describe('V161-A05 justify with the other steps', () => {
  // Width 40: "aa bb cc " is 35 wide with its last space hung, then "dd ee", then "ff".
  const TEXT = 'aa bb cc dd ee\nff';

  it('stretches a plain text, also after a left one of the same words', () => {
    const cache = new TextLayoutCache(createFakeTextLayout());
    const plain = cache.layout(left(node(TEXT)));
    const layout = cache.layout(node(TEXT));
    expect(widths(plain)).toEqual([35, 22.5, 10]);
    expect(widths(layout)).toEqual([40, 22.5, 10]);
    // The room of 5 goes to two spaces.
    expect(xs(plain, 0)).toEqual([0, 5, 10, 12.5, 17.5, 22.5, 25, 30, 35]);
    expect(xs(layout, 0)).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40]);
    expect(cache.layout(left(node(TEXT)))).toBe(plain);
    expect(cache.layout(node(TEXT))).toBe(layout);
  });

  it('leaves the marker of a list item and takes its lines to the right edge', () => {
    // 55 less the indent of 15 is the 40 above.
    const text = node(TEXT, { ...box(55), paragraphs: [B, P] });
    const [before, after] = [layoutOf(left(text)), layoutOf(text)];
    expect(widths(after)).toEqual([40, 22.5, 10]);
    expect(after.lines.map((line) => line.left)).toEqual([15, 15, 0]);
    expect(xs(after, 0).at(-2)! + 5).toBe(55);
    expect(layoutMarkers(after)).toEqual(layoutMarkers(before));
  });

  it('keeps the paragraph spacing and the vertical alignment', () => {
    const text = node(TEXT, { ...box(40, 100), paragraphSpacing: 8, verticalAlign: 'bottom' });
    const [before, after] = [layoutOf(left(text)), layoutOf(text)];
    expect(widths(after)).toEqual([40, 22.5, 10]);
    expect(after.lines.map(({ top, baseline }) => [top, baseline])).toEqual(
      before.lines.map(({ top, baseline }) => [top, baseline]),
    );
    expect(after.lines[0]!.top).toBe(100 - 44);
    expect(after.clusters.map(({ y }) => y)).toEqual(before.clusters.map(({ y }) => y));
  });

  it('leaves the cut line of a truncated text, and stretches its whole layout', () => {
    // 42 wide: "aa bb cc " (35), then "dd ee ff…" (40), which has room of 2 left.
    for (const list of [{}, { ...box(57), paragraphs: [B] }]) {
      const cache = new TextLayoutCache(createFakeTextLayout());
      const text = node('aa bb cc dd ee ff gg hh ii', {
        ...box(42),
        ...list,
        truncate: true,
        maxLines: 2,
      });
      // The left one first, so that a key without the alignment would give its layouts.
      const [plain, cut] = [cache.layout(left(text)), cache.layout(text)];
      expect(widths(plain)).toEqual([35, 40]);
      expect(widths(cut)).toEqual([42, 40]);
      expect(cut.lines[1]).toEqual(plain.lines[1]);
      expect(xs(cut, 1)).toEqual(xs(plain, 1));
      expect(layoutMarkers(cut)).toEqual(layoutMarkers(plain));
      expect(widths(cache.whole(left(text)))).toEqual([35, 35, 35]);
      expect(widths(cache.whole(text))).toEqual([42, 42, 35]);
    }
  });

  it('takes the content of a line as the port measures it', () => {
    // A port that hangs U+3000 as well as U+0020, as text-dom does.
    const fake = createFakeTextLayout();
    const port: TextLayoutPort = {
      portVersion: 0,
      generation: 0,
      layout: (request) =>
        fake.layout({
          ...request,
          runs: request.runs.map((part) => ({ ...part, text: part.text.replaceAll(WIDE, ' ') })),
        }),
      subscribe: () => () => undefined,
    };
    const hung = layoutOf(node(`aa bb cc ${WIDE}dd`), port);
    expect(hung.lines[0]).toMatchObject({ end: 10, width: 40 });
    // "cc" ends at the edge and the two hanging characters follow.
    expect(xs(hung, 0).slice(-4)).toEqual([30, 35, 40, 42.5]);
    // Inside the line U+3000 does not grow.
    const inside = layoutOf(node(`aa${WIDE}bb cc dd`), port);
    expect(inside.clusters.slice(0, 9).map(({ advance }) => advance)).toEqual([
      5, 5, 2.5, 5, 5, 7.5, 5, 5, 2.5,
    ]);
    // A U+00A0 at the end is content that the line does not grow at.
    const ends = layoutOf(node(`a b c${NBSP} dddd`));
    expect(ends.lines[0]).toMatchObject({ end: 7, width: 40 });
    expect(ends.clusters.slice(0, 7).map(({ advance }) => advance)).toEqual([
      5, 10, 5, 10, 5, 5, 2.5,
    ]);
    // One in the middle is a stretch point, and so is a space at the start.
    expect(widths(layoutOf(node(`aa${NBSP}bb cccc`)))).toEqual([40, 20]);
    expect(xs(layoutOf(node(' aaa bbbbb')), 0)[1]).toBe(25);
  });

  it('leaves a line without a space and an automatic width as `left`', () => {
    for (const text of [node('가나다라마바'), node(TEXT, { sizing: 'autoWidth' })]) {
      const cache = new TextLayoutCache(createFakeTextLayout());
      expect(cache.layout(text)).toEqual(cache.layout(left(text)));
    }
    // An automatic width keeps today's plan: the port's own result.
    const cache = new TextLayoutCache(createFakeTextLayout());
    const auto = node(TEXT, { sizing: 'autoWidth' });
    expect(cache.layout(auto)).toBe(cache.layout(left(auto)));
  });

  it('keeps the left edge of an automatic size', () => {
    const target = editor([
      node('aa', { ...box(40, 12), sizing: 'autoHeight' }),
      node('aa', { ...box(10, 12), sizing: 'autoWidth' }, 'u'),
    ]);
    ok(target, { type: 'setText', id: 't', start: 2, end: 2, text: ' bb cc dd' });
    ok(target, { type: 'setText', id: 'u', start: 2, end: 2, text: 'bb' });
    expect(textNode(target).frame).toEqual({ x: 0, y: 0, width: 40, height: 24 });
    expect(textNode(target, 'u').frame).toEqual({ x: 0, y: 0, width: 20, height: 12 });
  });

  it('answers the stretched layout, moves the caret with it and exports it', () => {
    const target = editor([node(TEXT)]);
    expect(widths(target.query({ type: 'textLayout', id: 't' })!)).toEqual([40, 22.5, 10]);
    const svg = target.query({ type: 'exportSvg', ids: ['t'] })!;
    expect(svg).toContain('<tspan x="30" y="9">c</tspan>');
    ok(target, { type: 'enterTextEdit', id: 't', anchor: 6 });
    const overlay = target.query({ type: 'textEditOverlay' }) as unknown as {
      caret: { x: number }[];
    };
    expect(overlay.caret[0]!.x).toBe(30);
  });

  it('is drawn by an instance and carried by a copied style', () => {
    const symbol = v8Node({
      id: 's',
      name: 's',
      parent: 'p1',
      frame: { x: 0, y: 0, width: 40, height: 40 },
      rotation: 0,
      constraints: { horizontal: 'start', vertical: 'start' },
      opacity: 1,
      visible: true,
      type: 'symbol',
      children: ['t'],
      fill: null,
      stroke: null,
    });
    const instance = v8Node({
      id: 'i',
      name: 'i',
      parent: 'p1',
      frame: { x: 0, y: 0, width: 40, height: 40 },
      rotation: 0,
      constraints: { horizontal: 'start', vertical: 'start' },
      opacity: 1,
      visible: true,
      type: 'instance',
      symbol: 's',
      textOverrides: {},
    });
    const source = { ...node(TEXT), parent: 's' };
    const other = node(TEXT, { align: 'right' }, 'u');
    const target = createEditor({
      document: {
        ...doc([symbol, instance, other] as unknown as { id: string }[]),
        nodes: { s: symbol, t: source, i: instance, u: other },
      } as unknown as DocumentV8,
      ids: createCounterIdSource('n'),
      textLayout: createFakeTextLayout(),
    });
    expect(target.query({ type: 'exportSvg', ids: ['i'] })).toContain(
      '<tspan x="30" y="9">c</tspan>',
    );
    ok(target, { type: 'copyStyle', id: 't' });
    ok(target, { type: 'pasteStyle', ids: ['u'] });
    expect(textNode(target, 'u').align).toBe('justify');
  });
});

describe('V161-J5, A14 the panel and the CSS', () => {
  it('offers Justify after Right and shows it', () => {
    const target = editor([node('ab')]);
    ok(target, { type: 'setSelection', ids: ['t'] });
    const Provider = EditorProvider as ComponentType<{ editor: Editor }>;
    const html = renderToString(
      createElement(Provider, { editor: target }, createElement(PropertyPanel)),
    );
    const menu = /<select[^>]*aria-label="Text align".*?<\/select>/su.exec(html)![0];
    expect([...menu.matchAll(/<option[^>]*>([^<]*)</gu)].map(([, name]) => name)).toEqual([
      'Left',
      'Centre',
      'Right',
      'Justify',
    ]);
    expect(menu).toMatch(/<option[^>]*value="justify"[^>]*selected/u);
  });

  it('writes `text-align: justify`', () => {
    const { text, notes } = editor([node('ab')]).query({ type: 'exportCss', ids: ['t'] })!;
    expect(text).toContain('  text-align: justify;\n');
    expect(notes).toBe(0);
  });
});
