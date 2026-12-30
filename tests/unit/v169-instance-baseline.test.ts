import type { DocumentV8, InstanceNodeV8 } from '@vector-studio/model';
import { overridePath } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, DocumentCommand, Editor } from '../../packages/editor-core/src/index.js';
import { documentOf, instance, ok, oneStep, symbol } from '../support/v122-nested.js';
import { loaded } from '../support/v124-layout.js';
import { fresh, freshCache, onStage, settled as oracleHolds } from '../support/v147-instances.js';
import { numberOf, variables } from '../support/v147-numbers.js';
import {
  BASELINE,
  box,
  editorOf,
  frameOf,
  HUG,
  laidOut,
  random,
  relaid,
  row,
  settled,
  shape,
  stroke,
  words,
  type Spec,
  type Specs,
} from '../support/v169-layout.js';
import { randomRow, withAllSettings } from '../support/v169-oracle.js';

// V-169 contract (docs/plans/viz-v169-layout-baseline-strokes-stacking-contract.md), section 7, X4:
// the baseline of an instance (V169-A07). The fake layouter has the baseline of a line of height 1
// at 0.8 of the size. `title`, of size 40, has its line at 32.

const topOf = (document: DocumentV8, id: string) => frameOf(document, id)[1];
/** The frame of layer `path` below instance `id`. */
function inside(document: DocumentV8, id: string, ...path: string[]) {
  const result = freshCache().expand(document, id);
  if (result?.ok !== true) throw new Error('no expansion');
  let { expansion } = result;
  for (const key of path.slice(0, -1)) expansion = expansion.nested.get(key)!;
  return expansion.nodes.get(path.at(-1)!)!.frame;
}

const PADDED = { gap: 4, padding: [5, 8, 7, 8] } as const;
/** A button of a label of `size` in paddings: 5 above it and 7 below. Its line is at 5 + 0.8 size. */
const button = (size: number, more: object = {}): Spec =>
  symbol(
    { label: words('Go', size) },
    {
      frame: box(600, 0, size + 16, size + 12),
      autoLayout: row(PADDED, {}).autoLayout as object,
      ...HUG,
      ...more,
    },
  );
const title = () => words('Title', 40);
const go = (more: object = {}) => instance('button', { frame: box(0, 0, 26, 22), ...HUG, ...more });
const setSize = (id: string, size: number): DocumentCommand => ({
  ...{ type: 'setTextStyle', id, start: 0, end: 2, style: { size } },
});
const runs = (text: string, size: number) => [
  { text, family: 'Inter', size, color: { r: 0, g: 0, b: 0, a: 1 } },
];

describe('V169-A07 an instance in a baseline row (X4)', () => {
  const beside = (of: Specs, one: Spec): number => {
    const document = laidOut({ ...of, f: row(BASELINE, { title: title(), i: one }) });
    settled(document, 'laid out');
    return topOf(document, 'title') + 32 - topOf(document, 'i');
  };

  it('stands on the line of its first text', () => {
    expect(beside({ button: button(10) }, go())).toBe(5 + 8);
  });

  it('laid out in a box of its own', () => {
    const fixed = { frame: box(0, 0, 90, 62), layoutSizing: undefined };
    expect(beside({ button: button(10) }, go(fixed))).toBe(5 + 8);
    const low = (counterAlign: string) => ({
      button: button(10, { autoLayout: row({ ...PADDED, counterAlign } as object, {}).autoLayout }),
    });
    // 62 high: the label is at 45, or in the middle of the 50 between the paddings.
    expect(beside(low('end'), go(fixed))).toBe(45 + 8);
    expect(beside(low('center'), go(fixed))).toBe(25 + 8);
    expect(
      beside(low('center'), go({ ...fixed, textOverrides: { label: { runs: runs('Go', 20) } } })),
    ).toBe(20 + 16);
  });

  it('by its bottom edge where its component has no auto layout, scaled or not', () => {
    const plain = { button: button(10, { autoLayout: undefined, layoutSizing: undefined }) };
    expect(beside(plain, go({ layoutSizing: undefined }))).toBe(22);
    expect(beside(plain, go({ layoutSizing: undefined, frame: box(0, 0, 26, 30) }))).toBe(30);
  });

  it('by its bottom edge where it is flipped, or by that of its box where it is turned', () => {
    expect(beside({ button: button(10) }, go({ flipX: true }))).toBe(22);
    expect(beside({ button: button(10) }, go({ flipY: true }))).toBe(22);
    const turned = laidOut({
      button: button(10),
      f: row(BASELINE, { title: title(), i: go({ rotation: Math.PI / 2 }) }),
    });
    // 26 high now, around the same centre.
    expect(topOf(turned, 'i')).toBeCloseTo(32 - 26 + 2, 9);
  });

  it('through an instance in it, and a component without a layer', () => {
    const outer = symbol(
      { inner: go() },
      {
        frame: box(700, 0, 26, 25),
        autoLayout: row({ padding: [3, 0, 0, 0] }, {}).autoLayout,
        ...HUG,
      },
    );
    const of = { button: button(10), outer };
    const one = instance('outer', { frame: box(0, 0, 26, 25), ...HUG });
    expect(beside(of, one)).toBe(3 + 5 + 8);
    const own = { [overridePath(['inner', 'label'])]: { runs: runs('Go', 30) } };
    expect(beside(of, { ...one, textOverrides: own, frame: box(0, 0, 46, 45) })).toBe(3 + 5 + 24);
    const empty = button(10, { children: {} });
    expect(beside({ button: empty }, go())).toBe(22);
  });

  it('by its bottom edge where it is not valid as laid out', () => {
    // Without `side`, the dot fills the row, and its text passes the largest text size (V125-H6).
    const of = (width: number): Specs => ({
      dot: symbol(
        { word: { ...words('x', 20), sizing: 'fixed', frame: box(0, 0, 1, 1) } },
        { frame: box(0, 500, 1, 1) },
      ),
      wide: symbol(
        {
          side: shape(width - 125, 1),
          last: instance('dot', {
            frame: box(0, 0, 110, 1),
            layoutSizing: { horizontal: 'fill', vertical: 'fixed' },
          }),
        },
        {
          frame: box(0, 600, width, 11),
          autoLayout: row({ padding: [5, 5, 5, 5] }, {}).autoLayout,
        },
      ),
    });
    const one = (width: number) =>
      instance('wide', { frame: box(0, 0, width, 11), overrides: { side: { visible: false } } });
    expect(beside(of(20_000), one(20_000))).toBe(5 + 1);
    expect(beside(of(50_000), one(50_000))).toBe(11);
  });

  it('needs a text layout, without which the edit fails', () => {
    const editor = editorOf(
      laidOut({ button: button(10), f: row(BASELINE, { title: title(), i: go() }) }),
      false,
    );
    const before = documentOf(editor);
    expect(editor.execute({ type: 'setLayout', ids: ['f'], autoLayout: { gap: 7 } })).toMatchObject(
      { ok: false, code: 'editor.no-text-layout' },
    );
    expect(documentOf(editor)).toBe(before);
  });
});

describe('V169-A07 rows laid out again with the component (X4)', () => {
  /** The button in a row, hugging and not, below a column, and in a component that is in a row. */
  const page = (): DocumentV8 =>
    laidOut({
      button: button(10),
      card: symbol(
        {
          line: row(
            BASELINE,
            { ct: words('Card', 20), cb: go({ layoutSizing: undefined }) },
            { frame: box(0, 0, 200, 60) },
          ),
        },
        { frame: box(700, 0, 200, 60), autoLayout: row({}, {}).autoLayout },
      ),
      f: row(BASELINE, { title: title(), hugs: go(), own: go({ layoutSizing: undefined }) }),
      g: row(BASELINE, {
        t2: title(),
        col: row(
          { direction: 'vertical' },
          { first: go({ layoutSizing: undefined }), below: shape(9, 9) },
          { frame: box(0, 0, 60, 80) },
        ),
      }),
      h: row(BASELINE, { t3: title(), c: instance('card', { frame: box(0, 0, 200, 60) }) }),
    });
  const lines = (document: DocumentV8) =>
    ['hugs', 'own', 'col', 'cb', 'c'].map((id) => topOf(document, id));

  it('at a change of its padding, its text and its layers, in one step', () => {
    const editor = editorOf(page());
    const stage = onStage(editor);
    // `cb` beside a line at 16; the card's own line is that of its text.
    expect(lines(documentOf(editor))).toEqual([19, 19, 19, 3, 16]);
    const step = (command: Command, expected: readonly number[]) => {
      oneStep(editor, command);
      expect(lines(documentOf(editor)), command.type).toEqual(expected);
      settled(documentOf(editor), command.type);
      fresh(stage, command.type);
    };
    step(
      { type: 'setLayout', ids: ['button'], autoLayout: { padding: [1, 8, 7, 8] } },
      [23, 23, 23, 7, 16],
    );
    // The line of the button, at 1 + 24, is now below that of `ct`, and so is the card's.
    step(setSize('label', 30), [7, 7, 7, 0, 7]);
    // Nothing in it is left: the hugging one stays 38 high.
    step({ type: 'setLayerState', ids: ['label'], visible: false }, [0, 16, 10, 0, 10]);
  });

  it('at an override, a swap, a flip and a detach', () => {
    const editor = editorOf(page());
    const step = (command: Command, expected: number) => {
      oneStep(editor, command);
      expect(topOf(documentOf(editor), 'own')).toBe(expected);
      settled(documentOf(editor), command.type);
    };
    step({ type: 'setInstanceText', id: 'own', node: 'label', runs: runs('Go', 20) }, 11);
    step({ type: 'flipNodes', ids: ['own'], axis: 'horizontal' }, 10);
    step({ type: 'flipNodes', ids: ['own'], axis: 'horizontal' }, 11);
    step({ type: 'removeAutoLayout', ids: ['button'] }, 10);
  });

  it('waits for the commit of a gesture that changes the component', () => {
    const editor = editorOf(page());
    const gesture = editor.beginGesture()!;
    const pad = (top: number): DocumentCommand => ({
      ...{ type: 'setLayout', ids: ['button'] },
      autoLayout: { padding: [top, 8, 7, 8] },
    });
    expect(gesture.update(pad(9)).ok).toBe(true);
    expect(gesture.update(pad(1)).ok).toBe(true);
    gesture.commit();
    expect(lines(documentOf(editor))).toEqual([23, 23, 23, 7, 16]);
    settled(documentOf(editor), 'commit');
  });
});

describe('V169-A07 inside an instance (X4)', () => {
  /** A card of a text and a fixed button, whose label has size 10 or 30 by its mode. */
  const cards = (more: object = {}): DocumentV8 =>
    loaded({
      ...laidOut({
        button: button(10, {
          children: { label: words('Go', 10, { bindings: { fontSize: { variable: 'type' } } }) },
        }),
        card: symbol(
          {
            line: row(
              BASELINE,
              {
                ct: words('Card', 20),
                held: row(
                  { direction: 'vertical' },
                  { cb: go({ layoutSizing: undefined, frame: box(0, 0, 60, 50) }) },
                  { frame: box(0, 0, 60, 50) },
                ),
              },
              { frame: box(0, 0, 200, 90) },
            ),
          },
          { frame: box(700, 0, 200, 90), autoLayout: row({}, {}).autoLayout },
        ),
        f: row(BASELINE, {
          title: title(),
          c: instance('card', { frame: box(0, 0, 200, 90), ...more }),
        }),
      }),
      variables: variables([numberOf('type', 10, 30)]),
    });

  it.each([
    ['a fixed button', { layoutSizing: undefined, frame: box(0, 0, 60, 50) }, 3],
    ['a button that hugs', {}, 3],
  ])('%s of a component whose own place has another mode', (_, size, top) => {
    // With and without a value of the card itself that the mode changes.
    for (const own of [{}, { bindings: { gap: { variable: 'type' } } }]) {
      const document = loaded({
        ...laidOut({
          button: button(10, {
            children: { label: words('Go', 10, { bindings: { fontSize: { variable: 'type' } } }) },
          }),
          card: symbol(
            {
              line: row(
                { ...BASELINE, gap: 10 },
                { ct: words('Card', 20), cb: go(size) },
                { frame: box(0, 0, 200, 90), ...own },
              ),
            },
            { frame: box(700, 0, 200, 90) },
          ),
          c: instance('card', { frame: box(0, 200, 200, 90) }),
        }),
        variables: variables([numberOf('type', 10, 30)]),
      });
      const editor = editorOf(document);
      const stage = onStage(editor);
      const read = () => ['ct', 'cb'].map((id) => inside(documentOf(editor), 'c', id).y);
      expect(read()).toEqual([0, top]);
      // The component is laid out with the other line, and its instance keeps the one it had.
      ok(editor, { type: 'setNodeVariableMode', ids: ['card'], mode: 'comfy' });
      ok(editor, { type: 'setNodeVariableMode', ids: ['c'], mode: 'compact' });
      expect(topOf(documentOf(editor), 'ct')).toBe(13);
      expect(read()).toEqual([0, top]);
      oracleHolds(stage, 'the component in another mode');
      ok(editor, { type: 'setNodeVariableMode', ids: ['c'], mode: null });
      expect(read()).toEqual([13, 0]);
      ok(editor, { type: 'setNodeVariableMode', ids: ['card'], mode: null });
      expect(read()).toEqual([0, top]);
      oracleHolds(stage, 'back');
    }
  });

  it.each([
    ['override', 'fixed'],
    ['override', 'hugs'],
    ['path', 'fixed'],
    ['path', 'hugs'],
    ['property', 'fixed'],
    ['property', 'hugs'],
  ])('a component of the mode that comes in by a swap (%s, %s)', (via, kind) => {
    const small = { frame: box(0, 0, 26, 22), ...HUG };
    const byKey = via === 'property';
    const deep = via === 'path';
    const of = (label: Specs) => button(10, { children: label });
    const document = loaded({
      ...laidOut({
        plain: of({ still: words('Go', 10) }),
        vary: of({ moving: words('Go', 10, { bindings: { fontSize: { variable: 'type' } } }) }),
        mid: symbol(
          {
            part: instance('plain', {
              ...small,
              ...(byKey ? { propertyRefs: { symbol: 'kind' } } : {}),
            }),
          },
          {
            ...small,
            frame: box(600, 200, 26, 22),
            autoLayout: row({}, {}).autoLayout,
            ...(byKey ? { properties: [{ id: 'kind', name: 'Kind', type: 'instanceSwap' }] } : {}),
          },
        ),
        outer: symbol(
          { sub: instance('mid', small) },
          { ...small, frame: box(600, 300, 26, 22), autoLayout: row({}, {}).autoLayout },
        ),
        card: symbol(
          {
            line: row(
              { ...BASELINE, gap: 10 },
              {
                ct: words('Card', 20),
                cm: instance(deep ? 'outer' : 'mid', {
                  ...(kind === 'hugs' ? small : { frame: box(0, 0, 60, 50) }),
                  ...(byKey
                    ? { properties: { kind: { symbol: 'vary' } } }
                    : {
                        overrides: {
                          [deep ? overridePath(['sub', 'part']) : 'part']: { symbol: 'vary' },
                        },
                      }),
                }),
              },
              { frame: box(0, 0, 200, 90) },
            ),
          },
          { frame: box(700, 0, 200, 90) },
        ),
        c: instance('card', { frame: box(0, 200, 200, 90) }),
      }),
      variables: variables([numberOf('type', 10, 30)]),
    });
    const editor = editorOf(document);
    const read = (now: DocumentV8) => ['ct', 'cm'].map((id) => inside(now, 'c', id));
    const before = read(documentOf(editor));
    expect(before.map(({ y }) => y)).toEqual([0, 3]);
    ok(editor, { type: 'setNodeVariableMode', ids: ['c'], mode: 'compact' });
    ok(editor, { type: 'setNodeVariableMode', ids: ['card'], mode: 'comfy' });
    expect(topOf(documentOf(editor), 'ct')).toBe(13);
    expect(read(documentOf(editor))).toEqual(before);
  });

  it('a fixed button whose text follows the mode of the place', () => {
    const editor = editorOf(cards());
    const stage = onStage(editor);
    const read = () => {
      const document = documentOf(editor);
      return [inside(document, 'c', 'ct').y, inside(document, 'c', 'held').y, topOf(document, 'c')];
    };
    // Lines at 16 and 5 + 8.
    expect(read()).toEqual([0, 3, 16]);
    oracleHolds(stage, 'compact');
    // At 5 + 24.
    ok(editor, { type: 'setNodeVariableMode', ids: ['c'], mode: 'comfy' });
    expect(read()).toEqual([13, 0, 3]);
    oracleHolds(stage, 'comfy');
    settled(documentOf(editor), 'comfy');
    ok(editor, { type: 'setNodeVariableMode', ids: ['c'], mode: null });
    ok(editor, { type: 'setVariableMode', id: 'comfy' });
    expect(read()).toEqual([13, 0, 3]);
    expect(topOf(documentOf(editor), 'held')).toBe(0);
    oracleHolds(stage, 'document');
    settled(documentOf(editor), 'document');
  });

  it('a button that the instance changes', () => {
    const editor = editorOf(cards());
    ok(editor, {
      ...{ type: 'setInstanceText', id: 'c', node: overridePath(['cb', 'label']) },
      runs: runs('Go', 20),
    });
    const document = documentOf(editor);
    // Its line is at 21.
    expect([inside(document, 'c', 'ct').y, inside(document, 'c', 'held').y]).toEqual([5, 0]);
    expect(topOf(document, 'c')).toBe(32 - 21);
    settled(document, 'override');
    fresh(onStage(editor), 'override');
    const frames = ['ct', 'held'].map((id) => inside(document, 'c', id));
    ok(editor, { type: 'detachInstances', ids: ['c'] });
    const after = documentOf(editor);
    settled(after, 'detached');
    const [, root] = (after.nodes.f as unknown as { children: string[] }).children;
    const [line] = (after.nodes[root!] as unknown as { children: string[] }).children;
    const parts = (after.nodes[line!] as unknown as { children: string[] }).children;
    expect(parts.map((id) => after.nodes[id]!.frame)).toEqual(frames);
  });
});

describe('V169-A07 a component that only an instance shows (X4)', () => {
  /** A card of a text and a fixed button, which instance `i` swaps for `other`. */
  const page = (): DocumentV8 =>
    laidOut({
      button: button(10),
      other: symbol(
        { mark: words('Ok', 20) },
        { frame: box(600, 100, 60, 50), autoLayout: row({ padding: [2, 0, 0, 0] }, {}).autoLayout },
      ),
      card: symbol(
        {
          line: row(
            BASELINE,
            { ct: title(), cb: instance('button', { frame: box(0, 0, 60, 50) }) },
            { frame: box(0, 0, 200, 90) },
          ),
        },
        { frame: box(700, 0, 200, 90) },
      ),
      i: instance('card', { frame: box(0, 0, 200, 90), overrides: { cb: { symbol: 'other' } } }),
    });

  it('moves the row in that instance when it is edited, and not the row of the component', () => {
    const editor = editorOf(page());
    const stage = onStage(editor);
    const read = () => [inside(documentOf(editor), 'i', 'cb').y, topOf(documentOf(editor), 'cb')];
    // Lines at 2 + 16 and 5 + 8 beside one at 32.
    expect(read()).toEqual([14, 19]);
    ok(editor, { type: 'setLayout', ids: ['other'], autoLayout: { padding: [9, 0, 0, 0] } });
    expect(read()).toEqual([7, 19]);
    fresh(stage, 'edited');
  });
});

describe('V169-A07 against the same frames in place of the instances', () => {
  it('300 random components have the baseline of the frame a detach makes of them', () => {
    let moved = 0;
    for (let seed = 1; seed <= 300; seed += 1) {
      const next = random(5000 + seed);
      const made = withAllSettings(() => randomRow(next)).f!;
      const autoLayout = {
        ...(made.autoLayout as object),
        ...(next() < 0.5 ? { counterAlign: 'center' } : {}),
      };
      const c = { ...made, type: 'symbol', autoLayout };
      const { width, height } = laidOut({ c }).nodes.c!.frame;
      // In a box of its own, or as its component hugs.
      const one =
        next() < 0.4
          ? { frame: box(0, 0, width * 1.5, height * 1.5) }
          : { frame: box(0, 0, width, height), layoutSizing: made.layoutSizing };
      const nodes = laidOut({
        c,
        f: row(
          BASELINE,
          { title: words('t', 60), i: instance('c', one) },
          { frame: box(0, 900, 400, 100) },
        ),
      });
      const editor = editorOf(nodes);
      settled(documentOf(editor), `seed ${seed}`);
      const before = frameOf(documentOf(editor), 'i');
      const text = topOf(documentOf(editor), 'title');
      if (before[1] + before[3] !== 48 + text) moved += 1;
      ok(editor, { type: 'detachInstances', ids: ['i'] });
      const after = documentOf(editor);
      const [, root] = (after.nodes.f as unknown as { children: string[] }).children;
      settled(after, `seed ${seed} detached`);
      frameOf(after, root!).forEach((value, at) => {
        expect(value, `seed ${seed}`).toBeCloseTo(before[at]!, 6);
      });
      expect(topOf(after, 'title'), `seed ${seed}`).toBeCloseTo(text, 6);
    }
    expect(moved).toBeGreaterThan(200);
  });
});

describe('V169-A07 the fixed point of A03 with instances', () => {
  const comfy = { variableMode: 'comfy' };
  const size = (value: string, own: number) =>
    words(value, own, { bindings: { fontSize: { variable: 'type' } } });
  /** Three components in each other, and rows of instances of each. */
  const page = (): DocumentV8 =>
    relaid(
      loaded({
        ...laidOut({
          a: symbol(
            { a1: size('aa', 10), a2: shape(9, 14) },
            {
              frame: box(600, 0, 19, 24),
              autoLayout: row({ padding: [4, 0, 6, 0] }, {}).autoLayout,
              ...HUG,
            },
          ),
          b: symbol(
            {
              bl: row(
                BASELINE,
                {
                  b1: words('bb', 16),
                  b2: instance('a', { frame: box(0, 0, 19, 24), ...HUG }),
                  b3: instance('a', { frame: box(0, 0, 40, 40) }),
                },
                { frame: box(0, 0, 90, 50) },
              ),
            },
            {
              frame: box(700, 0, 90, 50),
              autoLayout: row({ direction: 'vertical' }, {}).autoLayout,
            },
          ),
          c: symbol(
            {
              c1: words('cc', 12),
              c2: instance('b', { frame: box(0, 0, 90, 50) }),
            },
            {
              frame: box(900, 0, 120, 60),
              autoLayout: { ...(row({ gap: 2 }, {}).autoLayout as object), ...BASELINE },
              stroke: stroke(2),
            },
          ),
          r: row(BASELINE, {
            r1: words('rr', 30),
            r2: instance('a', { frame: box(0, 0, 19, 24), ...HUG }),
            r3: instance('b', { frame: box(0, 0, 90, 50), ...comfy }),
            r4: row(
              { direction: 'vertical' },
              { r5: instance('c', { frame: box(0, 0, 120, 60) }), r6: shape(5, 5) },
              { frame: box(0, 0, 130, 90) },
            ),
          }),
          s: row(
            { ...BASELINE, wrap: true },
            {
              s1: instance('c', { frame: box(0, 0, 100, 80) }),
              s2: words('ss', 24),
              s3: size('m', 10),
            },
            { ...HUG, frame: box(0, 300, 200, 100) },
          ),
        }),
        variables: variables([numberOf('type', 10, 26)]),
      }),
    );

  /** One random edit; a refused one changes nothing. */
  function edit(editor: Editor, next: () => number): string {
    const { nodes } = documentOf(editor);
    const all = Object.values(nodes);
    const some = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    const texts = all.filter(({ type }) => type === 'text');
    const uses = all.filter((node): node is InstanceNodeV8 => node.type === 'instance');
    const holders = all.filter((node) => 'autoLayout' in node);
    const [text, use, holder] = [some(texts), some(uses), some(holders)];
    const inner = Object.hasOwn(nodes, use.symbol)
      ? texts.filter(({ parent }) => {
          let at = parent;
          while (Object.hasOwn(nodes, at) && at !== use.symbol) at = nodes[at]!.parent;
          return at === use.symbol;
        })
      : [];
    const commands: readonly (() => object)[] = [
      () => setSize(text.id, 6 + Math.floor(next() * 40)),
      () => ({
        ...{ type: 'setLayout', ids: [holder.id] },
        autoLayout: { padding: [Math.floor(next() * 20), 1, 2, 3] },
      }),
      () => ({ type: 'setLayerState', ids: [some(all).id], visible: next() < 0.6 }),
      () => ({
        ...{ type: 'setFrames' },
        frames: [
          {
            id: use.id,
            frame: { ...use.frame, width: 20 + next() * 90, height: 20 + next() * 90 },
          },
        ],
      }),
      () => ({
        type: 'setNodeVariableMode',
        ids: [use.id],
        mode: some(['comfy', 'compact', null]),
      }),
      () => ({ type: 'setVariableMode', id: some(['comfy', 'compact']) }),
      () => ({ type: 'flipNodes', ids: [use.id], axis: some(['horizontal', 'vertical']) }),
      () => ({ type: 'swapInstance', id: use.id, symbol: some(['a', 'b', 'c']) }),
      () => ({
        ...{ type: 'setInstanceText', id: use.id, node: some([...inner, text]).id },
        runs: runs('other', 8 + Math.floor(next() * 30)),
      }),
      () => ({
        ...{ type: 'setLayout', ids: [holder.id] },
        autoLayout: some([{ counterAlign: some(['baseline', 'start', 'end']) }, null]),
      }),
      () => ({ type: 'detachInstances', ids: [use.id] }),
      () => ({
        ...{ type: 'setLayout', ids: [use.id] },
        layoutSizing: { vertical: some(['fixed', 'fill', 'hug']) },
      }),
      () => ({ type: 'undo' }),
    ];
    const command = some(commands)();
    const result = editor.execute(command as Command);
    return `${JSON.stringify(command)} ${result.ok ? '' : result.code}`;
  }

  it('holds over 100 random sequences of edits, and the cache answers as a new one', () => {
    let done = 0;
    for (let seed = 1; seed <= 100; seed += 1) {
      const next = random(9000 + seed);
      const editor = editorOf(page());
      const stage = onStage(editor);
      const steps: string[] = [];
      for (let i = 0; i < 6; i += 1) {
        steps.push(edit(editor, next));
        if (steps.at(-1)!.endsWith(' ')) done += 1;
        const what = `seed ${seed}\n${steps.join('\n')}`;
        settled(documentOf(editor), what);
        fresh(stage, what);
      }
    }
    expect(done).toBeGreaterThan(400);
  }, 30_000);
});
