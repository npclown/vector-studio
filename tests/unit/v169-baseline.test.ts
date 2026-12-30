import type { AutoLayout, DocumentV8, NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { linesOf } from '../../packages/editor-core/src/auto-layout.js';
import type { Command, DocumentCommand, Editor } from '../../packages/editor-core/src/index.js';
import { documentOf, instance, ok, symbol } from '../support/v122-nested.js';
import {
  BASELINE,
  box,
  editorOf,
  frameOf,
  HUG,
  laidOut,
  random,
  row,
  settled,
  shape,
  sizing,
  words,
  type Specs,
} from '../support/v169-layout.js';
import {
  expectedRow,
  isBaselineRow,
  randomRow,
  rowOf,
  withAllSettings,
} from '../support/v169-oracle.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), section 4: the
// baselines (V169-A02) and when they are read again (A03). The fake layouter has the baseline of a
// line of height 1 at 0.8 of the size.

const topOf = (document: DocumentV8, id: string) => frameOf(document, id)[1];
/** The tops of the children of `f`, a baseline row with `children`. */
function tops(
  children: Specs,
  layout: Partial<AutoLayout> = {},
  more: Record<string, unknown> = {},
): Record<string, number> {
  const document = laidOut({ f: row({ ...BASELINE, ...layout }, children, more) });
  settled(document, 'laid out');
  return Object.fromEntries(Object.keys(children).map((id) => [id, topOf(document, id)]));
}
const heightOf = (children: Specs, layout: Partial<AutoLayout> = {}, more: object = {}) =>
  frameOf(laidOut({ f: row({ ...BASELINE, ...layout }, children, { ...HUG, ...more }) }), 'f')[3];

describe('V169-A02 the baseline of a participant (B1)', () => {
  it('two texts stand on one line', () => {
    expect(tops({ a: words('big', 40), b: words('small', 10) })).toEqual({ a: 0, b: 24 });
    expect(tops({ b: words('small', 10), a: words('big', 40) })).toEqual({ a: 0, b: 24 });
  });

  it('a text with a vertical alignment, and a turned or flipped one', () => {
    const fixed = (more: object) =>
      words('t', 10, { sizing: 'fixed', frame: box(0, 0, 20, 50), ...more });
    const beside = (text: Specs[string]) => tops({ t: text, s: shape(5, 60) }).t;
    expect(beside(fixed({}))).toBe(60 - 8);
    expect(beside(fixed({ verticalAlign: 'middle' }))).toBe(60 - 28);
    expect(beside(fixed({ verticalAlign: 'bottom' }))).toBe(60 - 48);
    expect(beside(fixed({ verticalAlign: 'bottom', flipY: true }))).toBe(60 - 48);
    expect(beside(fixed({ rotation: Math.PI }))).toBeCloseTo(10, 9);
    // Truncated to its first line.
    const long = { runs: words('a\nb\nc', 10).runs, truncate: true, maxLines: 1 };
    expect(beside(fixed(long))).toBe(60 - 8);
  });

  it('a layer without text by its bottom edge', () => {
    const group = { type: 'group', frame: box(0, 0, 10, 12), children: { g: shape(10, 12) } };
    const plain = { type: 'frame', frame: box(0, 0, 10, 14), children: { t: words('t', 5) } };
    expect(tops({ s: shape(10, 40), group, plain, t2: words('t', 20) })).toEqual({
      ...{ s: 0, group: 28, plain: 26, t2: 24 },
    });
  });

  it('an instance by its bottom edge (until U3)', () => {
    const document = laidOut({
      c: symbol(
        { t: words('t', 10) },
        { frame: box(500, 0, 20, 30), autoLayout: row({}, {}).autoLayout },
      ),
      f: row(BASELINE, { i: instance('c', { frame: box(0, 0, 20, 30) }), s: shape(9, 40) }),
    });
    expect(topOf(document, 'i')).toBe(10);
  });

  it('a nested column, row and baseline row, two levels deep, and an empty one', () => {
    const padded = { padding: [3, 0, 5, 0] as const };
    const column = (inner: Specs[string]) =>
      row({ ...padded, direction: 'vertical', gap: 2 }, { first: inner, last: shape(9, 9) }, HUG);
    const beside = (nested: Specs[string]) => 100 - tops({ nested, s: shape(9, 100) }).nested!;
    expect(beside(column(words('t', 10)))).toBe(3 + 8);
    // A row that is not of baselines goes by its first layer.
    const start = (inner: Specs[string]) =>
      row({ ...padded, counterAlign: 'end' }, { x: inner, y: words('t', 40) }, HUG);
    expect(beside(start(words('t', 10)))).toBe(3 + 30 + 8);
    // One of baselines by its line.
    const based = (inner: Specs[string]) =>
      row({ ...padded, ...BASELINE }, { x: inner, y: words('t', 40) }, HUG);
    expect(beside(based(words('t', 10)))).toBe(3 + 32);
    const deep = { type: 'frame', ...column({ ...start(words('t', 10)), children: {} }) };
    expect(beside({ ...deep, children: { first: start(words('t', 10)) } })).toBe(3 + 41);
    expect(beside({ ...deep, children: { first: based(words('t', 10)) } })).toBe(3 + 35);
    expect(beside(row(padded, {}, { frame: box(0, 0, 20, 30) }))).toBe(30);
    expect(
      beside(row(padded, { h: shape(5, 5, { visible: false }) }, { frame: box(0, 0, 20, 30) })),
    ).toBe(30);
  });

  it('a nested baseline row whose first line has only height-fill layers', () => {
    const nested = row(
      { ...BASELINE, padding: [4, 0, 0, 0] },
      { x: shape(9, 20, sizing('fixed', 'fill')) },
      { frame: box(0, 0, 20, 30) },
    );
    // Its first layer fills 26 of the height, and has its bottom edge.
    expect(tops({ nested, s: shape(9, 50) }).nested).toBe(20);
  });
});

describe('V169-A02 the lines (B2 to B4)', () => {
  const texts = { a: words('t', 40), b: words('t', 10) };

  it('hugs the extent of the line, also with a negative depth', () => {
    // 32 above, and 8 below for the larger text.
    expect(heightOf(texts, { padding: [3, 0, 5, 0] })).toBe(48);
    expect(heightOf({ ...texts, s: shape(9, 50) }, {})).toBe(58);
    const negative = words('a\nb', 10, {
      ...{ sizing: 'fixed', verticalAlign: 'bottom', frame: box(0, 0, 9, 6) },
    });
    const document = laidOut({ f: row(BASELINE, { negative, a: words('t', 40) }, HUG) });
    settled(document, 'negative');
    expect(expectedRow(document, 'f').tops).toEqual(rowOf(document, 'f').tops);
  });

  it('keeps free room below the line of a fixed row, whatever the main axis does', () => {
    for (const primaryAlign of ['start', 'center', 'end', 'spaceBetween'] as const) {
      expect(tops(texts, { padding: [7, 0, 0, 0], primaryAlign })).toEqual({ a: 7, b: 31 });
    }
    expect(heightOf(texts, {}, { layoutLimits: { minHeight: 90 } })).toBe(90);
    expect(tops(texts, {}, { ...HUG, layoutLimits: { minHeight: 90 } })).toEqual({ a: 0, b: 24 });
  });

  it('a layer that fills the height stands at the top of the line and takes no part', () => {
    const filling = { ...texts, s: shape(9, 90, sizing('fixed', 'fill')) };
    const fixed = laidOut({ f: row({ ...BASELINE, padding: [5, 0, 5, 0] }, filling) });
    expect(frameOf(fixed, 's').slice(1)).toEqual([5, 9, 90]);
    expect(topOf(fixed, 'b')).toBe(29);
    // Inert in a row that hugs: it stands on the line.
    expect(tops(filling, {}, HUG)).toEqual({ a: 58, b: 82, s: 0 });
    // Not in one that wraps.
    const wraps = laidOut({
      f: row({ ...BASELINE, wrap: true }, filling, sizing('fixed', 'hug')),
    });
    expect(frameOf(wraps, 's').slice(1)).toEqual([0, 9, 40]);
    expect(frameOf(wraps, 'f')[3]).toBe(40);
  });

  it('places the lines of a wrapping row from the top', () => {
    const document = laidOut({
      f: row(
        { ...BASELINE, wrap: true, gap: 10, counterGap: 6 },
        {
          a: words('t', 40),
          b: words('t', 10),
          c: shape(50, 20),
          d: words('t', 10),
          e: shape(60, 30, sizing('fixed', 'fill')),
        },
        { frame: box(0, 0, 80, 300) },
      ),
    });
    settled(document, 'wrap');
    const line = (ids: string[]) => ids.map((id) => topOf(document, id));
    expect(line(['a', 'b'])).toEqual([0, 24]);
    expect(line(['c', 'd'])).toEqual([46, 58]);
    expect(frameOf(document, 'e').slice(1)).toEqual([74, 60, 30]);
  });

  it('a column that stores it lays out as `start`', () => {
    const children = { a: words('t', 40), b: words('t', 10), s: shape(30, 9) };
    const column = (counterAlign: 'start' | 'baseline') =>
      laidOut({ f: row({ direction: 'vertical', counterAlign, gap: 3 }, children, HUG) });
    const [stored, plain] = [column('baseline'), column('start')];
    for (const id of ['f', ...Object.keys(children)]) {
      expect(frameOf(stored, id)).toEqual(frameOf(plain, id));
    }
  });

  it('equals a second implementation over 300 random rows', () => {
    let rows = 0;
    let wrapped = 0;
    for (let seed = 1; seed <= 300; seed += 1) {
      const document = laidOut(randomRow(random(seed)));
      for (const node of Object.values(document.nodes)) {
        if (!isBaselineRow(node)) continue;
        rows += 1;
        const found = rowOf(document, node.id);
        const { tops: expected, content } = expectedRow(document, node.id);
        const parts = Object.keys(expected);
        if (
          linesOf(
            node,
            parts.map((id) => document.nodes[id]!),
          ).length > 1 &&
          'autoLayout' in node
        ) {
          wrapped += node.autoLayout?.wrap === true ? 1 : 0;
        }
        expect(Object.keys(found.tops)).toEqual(parts);
        for (const id of parts) {
          expect(found.tops[id], `seed ${seed}: ${node.id}/${id}`).toBeCloseTo(expected[id]!, 8);
        }
        if (found.hugs && content !== null) {
          expect(found.height, `seed ${seed}: ${node.id}`).toBeCloseTo(
            Math.max(0, found.padding + content),
            8,
          );
        }
      }
    }
    expect(rows).toBeGreaterThan(450);
    expect(wrapped).toBeGreaterThan(30);
  });
});

describe('V169-A03 a baseline row is laid out again (B5)', () => {
  const nested = () =>
    laidOut({
      f: row(
        BASELINE,
        {
          t: words('title', 40),
          col: row(
            { direction: 'vertical' },
            { inner: row(BASELINE, { x: words('x', 10), y: words('y', 20) }, HUG) },
            { frame: box(0, 0, 90, 60) },
          ),
        },
        { frame: box(0, 0, 400, 200) },
      ),
    });
  const setSize = (id: string, size: number): Command => ({
    ...{ type: 'setTextStyle', id, start: 0, end: 1, style: { size } },
  });

  it('after a change of the line of a nested frame whose own box stays', () => {
    const editor = editorOf(nested());
    expect(topOf(documentOf(editor), 'col')).toBe(32 - 16);
    ok(editor, setSize('y', 30));
    // `col` is fixed: only its line moved, to 24.
    expect(topOf(documentOf(editor), 'col')).toBe(32 - 24);
    settled(documentOf(editor), 'size');
    ok(editor, { type: 'setLayout', ids: ['col'], autoLayout: { padding: [5, 0, 0, 0] } });
    expect(topOf(documentOf(editor), 'col')).toBe(3);
    ok(editor, { type: 'undo' });
    ok(editor, { type: 'setLayerState', ids: ['y'], visible: false });
    settled(documentOf(editor), 'visibility');
  });

  it('after a participant that keeps its box loses its auto layout', () => {
    const one = laidOut({
      f: row(BASELINE, {
        title: words('t', 30),
        b: row({}, { small: words('s', 12) }, { frame: box(0, 0, 80, 60) }),
      }),
    });
    for (const command of [
      { type: 'removeAutoLayout', ids: ['b'] },
      { type: 'setLayout', ids: ['b'], autoLayout: null },
    ] as Command[]) {
      const editor = editorOf(one);
      expect(topOf(documentOf(editor), 'b')).toBeCloseTo(14.4, 9);
      ok(editor, command);
      expect(topOf(documentOf(editor), 'title')).toBe(36);
      expect(topOf(documentOf(editor), 'b')).toBe(0);
      // Further in, below a column that keeps its box too.
      const deep = editorOf(nested());
      ok(deep, { ...command, ids: ['inner'] } as Command);
      expect(topOf(documentOf(deep), 'col')).toBe(32 - frameOf(documentOf(deep), 'inner')[3]);
      settled(documentOf(deep), 'inner');
    }
  });

  it('not while a layer that gives the line is dragged, but at the drop', () => {
    const editor = editorOf(
      laidOut({
        f: row(BASELINE, {
          big: words('B', 40),
          col: row(
            { direction: 'vertical' },
            { p: words('p', 10), q: words('q', 20) },
            { frame: box(0, 0, 90, 60) },
          ),
        }),
      }),
    );
    expect(topOf(documentOf(editor), 'col')).toBe(32 - 8);
    const gesture = editor.beginGesture()!;
    const { p } = documentOf(editor).nodes;
    const frame = { ...p!.frame, y: p!.frame.y + 40 };
    expect(gesture.update({ type: 'setFrames', frames: [{ id: 'p', frame }] }).ok).toBe(true);
    // Without `p`, which floats, the line would be that of `q`.
    expect(topOf(documentOf(editor), 'col')).toBe(32 - 8);
    gesture.commit();
    expect(topOf(documentOf(editor), 'col')).toBe(32 - 16);
    settled(documentOf(editor), 'drop');
  });

  it('fails without a text layout, and changes nothing', () => {
    const editor = editorOf(nested(), false);
    const before = documentOf(editor);
    const move: Command = { type: 'setLayout', ids: ['f'], autoLayout: { gap: 7 } };
    expect(editor.execute(move)).toMatchObject({ ok: false, code: 'editor.no-text-layout' });
    expect(documentOf(editor)).toBe(before);
    // Without a text in the line it needs none.
    const shapes = editorOf(
      laidOut({ f: row(BASELINE, { s: shape(9, 9), u: shape(5, 5) }) }),
      false,
    );
    ok(shapes, move);
  });

  /** A document of a random row, a component whose instance hugs, and rows around that. */
  const page = (seed: number): Specs => ({
    ...withAllSettings(() => randomRow(random(seed))),
    c: symbol(
      { ct: words('label', 12), cs: shape(6, 9) },
      {
        frame: box(600, 0, 40, 20),
        autoLayout: { ...row({ padding: [2, 4, 2, 4] }, {}).autoLayout!, ...BASELINE } as object,
        ...HUG,
      },
    ),
    g: row(
      BASELINE,
      {
        gt: words('row', 30),
        gc: row(
          { direction: 'vertical' },
          {
            gr: row(
              BASELINE,
              { gi: instance('c', { frame: box(0, 0, 38, 16), ...HUG }), gs: shape(8, 11) },
              { frame: box(0, 0, 120, 50) },
            ),
          },
          { frame: box(0, 0, 140, 90) },
        ),
      },
      { frame: box(0, 400, 400, 150) },
    ),
  });

  const lengthOf = (node: NodeV8) =>
    node.type === 'text' ? node.runs.reduce((sum, run) => sum + run.text.length, 0) : 0;

  /**
   * One random edit; a refused one changes nothing. Two in five are the last update of a gesture
   * of two, in which no layer floats, and its commit.
   */
  function edit(editor: Editor, next: () => number, check: (what: string) => void): string {
    const { nodes } = documentOf(editor);
    const all = Object.values(nodes);
    const some = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    const texts = all.filter(({ type }) => type === 'text');
    const holders = all.filter((node) => 'autoLayout' in node);
    const inside = all.filter(({ parent }) => Object.hasOwn(nodes, parent));
    const node = some(inside);
    const inComponent = (id: string): boolean =>
      nodes[id]?.type === 'symbol' || (nodes[id] !== undefined && inComponent(nodes[id].parent));
    const run = (command: object) => {
      const json = JSON.stringify(command);
      const gesture = next() < 0.4 ? editor.beginGesture() : null;
      if (gesture === null) {
        const result = editor.execute(command as Command);
        return `${json} ${result.ok ? '' : result.code}`;
      }
      const other = { type: 'setLayout', ids: [holder.id], autoLayout: { gap: next() * 9 } };
      gesture.update(other as DocumentCommand);
      const result = gesture.update(command as DocumentCommand);
      // The instances of a component that a gesture changes wait for the commit.
      const waits = [text.id, holder.id, node.id].some(inComponent);
      if (result.ok && !waits) {
        updates += 1;
        check(`update ${json}`);
      }
      gesture.commit();
      return `${json} in a gesture ${result.ok ? '' : result.code}`;
    };
    const text = some(texts);
    const holder = some(holders);
    switch (Math.floor(next() * 10)) {
      case 0:
        return run({
          ...{ type: 'setTextStyle', id: text.id, start: 0, end: lengthOf(text) },
          style: { size: 6 + next() * 40 },
        });
      case 1:
        return run({
          ...{ type: 'setText', id: text.id, start: 0, end: lengthOf(text) },
          text: some(['a', 'words', 'more\nlines', 'x y z']),
        });
      case 2:
        return run({
          type: 'setLayout',
          ids: [holder.id],
          autoLayout: { padding: [next() * 20, 1, 2, 3] },
        });
      case 3:
        return run({ type: 'setLayerState', ids: [node.id], visible: !node.visible });
      case 4:
        return run({ type: 'reorderNodes', ids: [node.id], op: some(['front', 'back']) });
      case 5:
        return run({
          type: 'setFrames',
          frames: [
            {
              id: node.id,
              frame: { ...node.frame, width: 5 + next() * 90, height: 5 + next() * 90 },
            },
          ],
        });
      case 6:
        return run({
          ...{ type: 'setLayout', ids: [holder.id] },
          autoLayout: { counterAlign: some(['baseline', 'baseline', 'start', 'end']) },
        });
      case 7:
        return run({
          ...{ type: 'setStroke', ids: [holder.id], index: 0 },
          patch: { width: Math.floor(next() * 9) },
        });
      case 8:
        return run(
          some([
            { type: 'removeAutoLayout', ids: [holder.id] },
            { type: 'setLayout', ids: [holder.id], autoLayout: null },
          ]),
        );
      default:
        return run({
          ...{ type: 'setLayout', ids: [node.id] },
          layoutSizing: { vertical: some(['fixed', 'fill', 'hug']) },
        });
    }
  }

  let updates = 0;
  it('leaves what a fresh layout gives over 200 random sequences of edits', () => {
    const refused = new Map<string, number>();
    let done = 0;
    for (let seed = 1; seed <= 200; seed += 1) {
      const next = random(1000 + seed);
      const editor = editorOf(laidOut(page(seed)));
      const steps: string[] = [];
      for (let i = 0; i < 6; i += 1) {
        const step = edit(editor, next, (what) =>
          settled(documentOf(editor), `seed ${seed}\n${[...steps, what].join('\n')}`),
        );
        steps.push(step);
        const kind = /"type":"(\w+)"/u.exec(step)![1]!;
        if (step.endsWith(' ')) done += 1;
        else refused.set(kind, (refused.get(kind) ?? 0) + 1);
        settled(documentOf(editor), `seed ${seed}\n${steps.join('\n')}`);
      }
    }
    expect(done, JSON.stringify([...refused])).toBeGreaterThan(900);
    expect(updates).toBeGreaterThan(150);
  });
});
