import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type CssExport,
  type Editor,
} from '@vector-studio/editor-core';
// From the package, as the UI imports them: the notices are kept per module instance.
import { copyAs, subscribeCopyAsNotices, type CopyAsNotice } from '@vector-studio/react';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import { runItem } from '../../packages/ui/src/context-menu.js';
import { contextMenuItems, layerMenuItems } from '../../packages/ui/src/context-menu-model.js';
import { copyAsNoticeText } from '../../packages/ui/src/editor-toolbar-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import {
  BLACK,
  BLUE,
  box,
  container,
  documentOf,
  ellipse,
  fill,
  frameOf,
  gradient,
  GREEN,
  IMAGES,
  inner,
  instance,
  layout,
  line,
  path,
  PICTURE,
  picture,
  rectangle,
  RED,
  rgba,
  run,
  shadow,
  sizing,
  stroke,
  text,
  type Nodes,
} from '../support/v160-layers.js';

// V-160 contract (docs/plans/viz-v160-copy-as-css-contract.md): V160-A1 the text of the
// `exportCss` query, V160-A2 what each property gives, V160-A7 `copyAs`, the items and the
// notices. How the rules look and lie in a browser: tests/v160-copy-as-css.

type Values = Readonly<Record<string, unknown>>;

function editorOf(nodes: Nodes, more: Values = {}): Editor {
  return createEditor({
    document: documentOf(nodes, { ...IMAGES, ...more }),
    ids: createCounterIdSource('n'),
    platform: 'other',
    textLayout: createFakeTextLayout(),
  });
}

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

/** The answer for `ids`, whose `notes` is always the number of its note comments (V160-Q). */
function css(target: Editor, ids: readonly string[]): CssExport {
  const answer = target.query({ type: 'exportCss', ids })!;
  expect(answer.notes).toBe(answer.text.match(/\/\* Not in CSS: /gu)?.length ?? 0);
  return answer;
}

type Read = Readonly<{ notes: string[]; comments: string[]; css: Record<string, string> }>;

/** The rule of `name` in `answer`, read back. */
function ruleOf(answer: CssExport, name: string): Read {
  const body = answer.text
    .split(/^\}\n/mu)
    .find((part) => part.trimStart().startsWith(`.${name} {`));
  if (body === undefined) throw new Error(`no rule ${name} in\n${answer.text}`);
  const read = {
    notes: [] as string[],
    comments: [] as string[],
    css: {} as Record<string, string>,
  };
  for (const entry of body.trim().split('\n').slice(1)) {
    const comment = /^ {2}\/\* (Not in CSS: )?(.*) \*\/$/u.exec(entry);
    if (comment !== null) (comment[1] ? read.notes : read.comments).push(comment[2]!);
    else {
      const [, property, value] = /^ {2}([a-z-]+): (.*);$/u.exec(entry)!;
      read.css[property!] = value!;
    }
  }
  return read;
}

/** The rule of the layer `a` of `nodes`. */
const rule = (nodes: Nodes, more: Values = {}, id = 'a'): Read =>
  ruleOf(css(editorOf(nodes, more), [id]), id);
const one = (node: Nodes[string], more: Values = {}) => rule({ a: node }, more);

const BOX = box(10, 20, 100, 50);
const red = { fills: [fill(RED)] };

describe('V160-A1 the text', () => {
  it('writes one rule for a rectangle, exactly', () => {
    const target = editorOf({ 'Red box': rectangle(BOX, { ...red, cornerRadii: [8, 8, 8, 8] }) });
    const { document, history } = target.getSnapshot();
    expect(target.query({ type: 'exportCss', ids: ['Red box'] })).toEqual({
      text: '.red-box {\n  width: 100px;\n  height: 50px;\n  border-radius: 8px;\n  background: #ff0000;\n}\n',
      notes: 0,
    });
    expect(target.getSnapshot().document).toBe(document);
    expect(target.getSnapshot().history).toEqual(history);
  });

  it('puts an empty line between rules, a container before its content, the bottom first', () => {
    const target = editorOf({
      low: rectangle(BOX),
      box: frameOf(BOX, ['in1', 'in2']),
      in1: rectangle(BOX),
      in2: rectangle(BOX),
      high: rectangle(BOX),
    });
    const { text: all } = css(target, ['high', 'in2', 'box', 'low', 'in1', 'low']);
    expect(all.match(/^\..*(?= \{)/gmu)).toEqual(['.low', '.box', '.in1', '.in2', '.high']);
    expect(all).toContain('}\n\n.box {');
    // Only the given layers, not what is in them.
    expect(css(target, ['box']).text.match(/^\./gmu)).toHaveLength(1);
  });

  it('makes a class of any name', () => {
    const names = [
      '2 columns',
      '버튼 / 기본',
      'हिन्दी',
      '!!!',
      'a',
      'A',
      ' a ',
      'a-2',
      'x */ y\nz',
    ];
    const target = editorOf(
      Object.fromEntries(names.map((name, i) => [`n${i}`, rectangle(BOX, { name })])),
    );
    const { text: all } = css(
      target,
      names.map((_, i) => `n${i}`),
    );
    expect(all.match(/^\..*(?= \{)/gmu)).toEqual([
      '.layer-2-columns',
      '.버튼-기본',
      '.हिन्दी',
      '.layer',
      '.a',
      '.a-2',
      '.a-3',
      '.a-2-2',
      '.x-y-z',
    ]);
  });

  it('leaves unknown layers and those of another page out, and answers null without one', () => {
    const target = editorOf({ a: rectangle(BOX) });
    const [page] = ok(target, { type: 'addPage' });
    ok(target, { type: 'setActivePage', id: page! });
    const [other] = ok(target, { type: 'createRectangle', frame: BOX });
    expect(css(target, ['a', 'none', other!]).text.match(/^\./gmu)).toHaveLength(1);
    const ask = (ids: unknown) => target.query({ type: 'exportCss', ids } as never);
    for (const ids of [['a'], ['none'], [], [3, null], undefined, null, 'a']) {
      expect(ask(ids)).toBeNull();
    }
  });

  it('writes numbers with four decimals and colours with their alpha', () => {
    const { css: found } = one(
      rectangle(box(0, 0, 10.123456, 1 / 3), { fills: [fill(rgba(1, 0.5, 0, 1 / 3))] }),
    );
    expect(found).toEqual({
      width: '10.1235px',
      height: '0.3333px',
      background: 'rgba(255, 128, 0, 0.3333)',
    });
  });

  const values = (a: unknown, b: unknown) => ({ light: a, dark: b });
  const VARIABLES = {
    modes: [
      { id: 'light', name: 'Light' },
      { id: 'dark', name: 'Dark' },
    ],
    mode: 'light',
    items: [
      { id: 'ink', name: 'Brand/Ink', type: 'color', values: values(RED, BLUE) },
      { id: 'ink2', name: 'brand ink', type: 'color', values: values(GREEN, GREEN) },
      { id: 'n8', name: 'Gap', type: 'number', values: values(8, 16) },
      { id: 'one', name: '???', type: 'number', values: values(1, 0.5) },
    ],
  };

  it('writes the variable of every bound value, with the value it has now', () => {
    const ref = (variable: string) => ({ variable });
    const nodes: Nodes = {
      a: rectangle(box(0, 0, 8, 8), {
        ...red,
        cornerRadii: [8, 8, 8, 8],
        stroke: stroke(8, { color: GREEN }),
        bindings: {
          fill: ref('ink'),
          stroke: ref('ink2'),
          strokeWidth: ref('n8'),
          cornerRadius: ref('n8'),
          opacity: ref('one'),
          width: ref('n8'),
          height: ref('n8'),
        },
      }),
      f: frameOf(BOX, ['t'], {
        ...layout({ gap: 8, padding: [8, 8, 8, 8] }),
        bindings: {
          gap: ref('n8'),
          paddingTop: ref('n8'),
          paddingRight: ref('n8'),
          paddingBottom: ref('n8'),
          paddingLeft: ref('n8'),
        },
      }),
      t: text(box(8, 8, 50, 20), [run('Hi', { size: 8, color: RED })], {
        bindings: { text: ref('ink'), fontSize: ref('n8') },
      }),
      o: rectangle(BOX, { fills: [fill(RED, { opacity: 0.5 })], bindings: { fill: ref('ink') } }),
    };
    const target = editorOf(nodes, { variables: VARIABLES });
    const read = (id: string) => ruleOf(css(target, [id]), id).css;
    const gap = 'var(--gap, 8px)';
    expect(read('a')).toEqual({
      width: gap,
      height: gap,
      'border-radius': gap,
      background: 'var(--brand-ink, #ff0000)',
      outline: `${gap} solid var(--brand-ink-2, #00ff00)`,
      'outline-offset': `calc(${gap} / -2)`,
      opacity: 'var(--variable, 1)',
    });
    expect(read('f')).toMatchObject({ gap, padding: gap });
    expect(read('t')).toMatchObject({ 'font-size': gap, color: 'var(--brand-ink, #ff0000)' });
    // A fill with an opacity of its own is not the variable's value.
    expect(read('o').background).toBe('rgba(255, 0, 0, 0.5)');

    ok(target, { type: 'setVariableMode', id: 'dark' });
    expect(read('a')).toMatchObject({
      width: 'var(--gap, 16px)',
      background: 'var(--brand-ink, #0000ff)',
      opacity: 'var(--variable, 0.5)',
    });
  });

  it('names styles, a hidden layer and its notes in comments', () => {
    const effects = [shadow()];
    const typed = { family: 'Inter', size: 16, letterSpacing: 0, lineHeight: 1.5 };
    const target = editorOf(
      {
        a: rectangle(BOX, {
          ...red,
          visible: false,
          stroke: stroke(2, { dash: { pattern: [4, 4], phase: 0 } }),
          effects,
          bindings: { fill: { style: 's1' }, stroke: { style: 's2' }, effectStyle: { style: 'e' } },
        }),
        t: text(BOX, [run('Hi')], { bindings: { textStyle: { style: 'body' } } }),
      },
      {
        colorStyles: [
          { id: 's1', name: 'Brand */ \n Primary', paint: RED },
          { id: 's2', name: 'Line', paint: BLACK },
        ],
        effectStyles: [{ id: 'e', name: 'Lift', effects }],
        textStyles: [{ id: 'body', name: 'Body', ...typed }],
      },
    );
    const answer = css(target, ['a', 't']);
    const { comments, notes, css: found } = ruleOf(answer, 'a');
    expect(comments).toEqual([
      'Hidden layer',
      'Fill style: Brand * /   Primary',
      'Stroke style: Line',
      'Effect style: Lift',
    ]);
    expect(notes).toEqual(['the lengths of the dashes']);
    expect(answer.notes).toBe(1);
    expect(Object.keys(found).at(-1)).toBe('display');
    expect(found.display).toBe('none');
    expect(ruleOf(answer, 't').comments).toEqual(['Text style: Body']);
  });
});

describe('V160-A2 size, place and auto layout (P1 to P3)', () => {
  it('places a layer by its container', () => {
    const nodes: Nodes = {
      a: rectangle(BOX),
      g: container('group', box(5, 5, 200, 100), ['in']),
      in: rectangle(BOX, { rotation: Math.PI / 6 }),
      row: frameOf(BOX, ['p', 'q', 'h'], layout()),
      p: rectangle(BOX, { rotation: Math.PI }),
      q: rectangle(BOX, { layoutPosition: 'absolute' }),
      h: rectangle(BOX, { visible: false }),
    };
    expect(rule(nodes).css).toEqual({ width: '100px', height: '50px' });
    expect(rule(nodes, {}, 'g').css).toMatchObject({ position: 'relative' });
    expect(rule(nodes, {}, 'in').css).toMatchObject({
      position: 'absolute',
      left: '10px',
      top: '20px',
      transform: 'rotate(30deg)',
    });
    const turned = rule(nodes, {}, 'p');
    expect(turned.css).toMatchObject({ position: 'relative', transform: 'rotate(180deg)' });
    expect(turned.css).toMatchObject({ 'flex-shrink': '0' });
    expect(turned.notes).toEqual([]);
    expect(rule(nodes, {}, 'q').css).toMatchObject({ position: 'absolute', left: '10px' });
    expect(rule(nodes, {}, 'h').css).toMatchObject({ position: 'relative', display: 'none' });
    const tilted = { ...nodes, p: rectangle(BOX, { rotation: 1 }) };
    expect(rule(tilted, {}, 'p').notes).toEqual([
      'the room that the turned layer takes in the auto layout',
    ]);
  });

  const row = (more: Values, own: Values = {}, children: Values[] = [{}, {}]) =>
    ({
      a: frameOf(
        BOX,
        children.map((_, i) => `c${i}`),
        { ...layout(more), ...own },
      ),
      ...Object.fromEntries(
        children.map((child, i) => [`c${i}`, rectangle(box(0, 0, 30, 20), child)]),
      ),
    }) as Nodes;

  it('writes an auto layout as a flex box', () => {
    expect(rule(row({ padding: [1, 2, 3, 2] })).css).toEqual({
      width: '100px',
      height: '50px',
      position: 'relative',
      display: 'flex',
      'justify-content': 'flex-start',
      'align-items': 'flex-start',
      gap: '10px',
      padding: '1px 2px 3px',
      'box-sizing': 'border-box',
      overflow: 'hidden',
    });
    const wrapped = rule(
      row({ wrap: true, counterGap: 4, primaryAlign: 'spaceBetween', counterAlign: 'end' }),
    ).css;
    expect(wrapped).toMatchObject({
      'flex-wrap': 'wrap',
      'align-content': 'flex-end',
      'justify-content': 'space-between',
      'align-items': 'flex-end',
      gap: '4px 10px',
    });
    expect(rule(row({ direction: 'vertical' })).css['flex-direction']).toBe('column');
  });

  it('leaves the gap of space between out, unless a child fills', () => {
    const between = { primaryAlign: 'spaceBetween' };
    expect(rule(row(between)).css).not.toHaveProperty('gap');
    expect(rule(row(between, {}, [{}, sizing('fill')])).css.gap).toBe('10px');
    expect(rule(row(between)).notes).toEqual([]);
    expect(rule(row(between, {}, [{}, {}, {}, {}])).notes).toEqual(['children that overlap']);
  });

  it('keeps the gap of space between in a frame that hugs', () => {
    const between = { primaryAlign: 'spaceBetween' };
    const hugging = rule(row(between, { ...sizing('hug'), frame: box(0, 0, 70, 50) }));
    expect(hugging.css).toMatchObject({ width: 'fit-content', gap: '10px' });
    expect(hugging.notes).toEqual([]);
    // Two children of 30 and a gap of 10, held to 65.
    const held = { layoutLimits: { maxWidth: 65 }, frame: box(0, 0, 65, 50) };
    expect(rule(row(between, { ...sizing('hug'), ...held })).notes).toEqual([
      'children nearer than the gap, since the maximum size leaves less room',
    ]);
  });

  it('starts at the edge beside a child that fills, as the canvas does', () => {
    const between = { primaryAlign: 'spaceBetween' };
    const held = { ...sizing('fill'), layoutLimits: { maxWidth: 30 } };
    expect(rule(row(between, {}, [{}, held])).css['justify-content']).toBe('flex-start');
    const wrapped = rule(row({ ...between, wrap: true }, {}, [{}, held]));
    expect(wrapped.css['justify-content']).toBe('space-between');
    expect(wrapped.notes).toEqual(['the gap beside a child that its maximum width holds']);
    const free = { ...held, layoutLimits: { maxWidth: 90 } };
    expect(rule(row({ ...between, wrap: true }, {}, [{}, free])).notes).toEqual([]);
  });

  it('gives a negative gap of space between one note, and none where a minimum holds', () => {
    const between = { primaryAlign: 'spaceBetween', gap: -10 };
    const hugging = rule(row(between, { ...sizing('hug'), frame: box(0, 0, 50, 50) }));
    expect(hugging.notes).toEqual(['children that overlap']);
    const wide = { layoutLimits: { minWidth: 100 } };
    expect(rule(row(between, { ...sizing('hug'), ...wide })).notes).toEqual([]);
  });

  it('notes a content that raises the line it should follow', () => {
    const line = (height: number, held = {}, x = {}): Nodes => ({
      row: frameOf(box(0, 0, 300, 200), ['a', 'b'], layout({ wrap: true })),
      b: rectangle(box(0, 0, 50, 30)),
      a: frameOf(box(60, 0, 100, 30), ['x'], {
        ...layout(),
        ...sizing('fixed', 'fill'),
        ...held,
      }),
      x: rectangle(box(0, 0, 40, height), x),
    });
    expect(rule(line(30)).notes).toEqual([]);
    const note = ['the height of the line, which the content of this layer raises on a page'];
    expect(rule(line(60)).notes).toEqual(note);
    expect(rule(line(60, { layoutLimits: { maxHeight: 30 } })).notes).toEqual([]);
    const filling = { ...sizing('fixed', 'fill'), layoutLimits: { minHeight: 70 } };
    expect(rule(line(30, {}, filling)).notes).toEqual(note);
    const nested: Nodes = {
      ...line(30),
      x: frameOf(box(0, 0, 40, 30), ['y'], { ...layout(), ...sizing('fixed', 'fill') }),
      y: rectangle(box(0, 0, 10, 60)),
    };
    expect(rule(nested).notes).toEqual(note);
  });

  it('takes the paddings of an instance in its variable mode for the basis', () => {
    const variables = {
      modes: [
        { id: 'l', name: 'L' },
        { id: 'd', name: 'D' },
      ],
      mode: 'l',
      items: [{ id: 'pad', name: 'Pad', type: 'number', values: { l: 4, d: 40 } }],
    };
    const nodes: Nodes = {
      source: container('symbol', box(0, 0, 100, 50), ['x'], {
        ...layout({ padding: [0, 4, 0, 4] }),
        bindings: { paddingLeft: { variable: 'pad' }, paddingRight: { variable: 'pad' } },
      }),
      x: rectangle(box(4, 0, 10, 10)),
      row: frameOf(box(0, 100, 300, 50), ['a', 'b'], layout({ gap: 0 })),
      a: instance(box(0, 0, 150, 50), 'source', { variableMode: 'd', ...sizing('fill') }),
      b: rectangle(box(150, 0, 150, 50), sizing('fill')),
    };
    const found = rule(nodes, { variables }).css;
    expect(found).toMatchObject({ flex: '1 1 80px', padding: '0 var(--pad, 40px)' });
    expect(rule(nodes, { variables }, 'b').css.flex).toBe('1 1 80px');
  });

  it('notes a negative gap that has an effect', () => {
    const negative = rule(row({ gap: -5 }));
    expect(negative.css).not.toHaveProperty('gap');
    expect(negative.notes).toEqual(['the negative gap']);
    expect(rule(row({ gap: -5 }, {}, [{}])).notes).toEqual([]);
  });

  it('hugs, fills and keeps limits', () => {
    expect(rule(row({}, sizing('hug', 'hug'))).css.width).toBe('fit-content');
    expect(rule(row({}, sizing('hug', 'hug'))).css).not.toHaveProperty('height');
    expect(rule(row({}, sizing('hug', 'hug'), [])).css).toMatchObject({
      width: '100px',
      height: '50px',
    });
    const limits = { layoutLimits: { minWidth: 10, maxWidth: 60 } };
    const filling = row({}, {}, [{ ...sizing('fill', 'fill'), ...limits }, sizing('fill')]);
    const first = rule(filling, {}, 'c0').css;
    expect(first).toEqual({
      flex: '1 1 0',
      'min-width': '10px',
      'max-width': '60px',
      'align-self': 'stretch',
      position: 'relative',
    });
    expect(rule(filling, {}, 'c1').css).toMatchObject({ flex: '1 1 0', 'min-width': '1px' });
    const across = row({ direction: 'vertical' }, {}, [{ ...sizing('fill'), ...limits }]);
    expect(rule(across, {}, 'c0').css).toMatchObject({ width: '100%', 'max-width': '60px' });
    // In a frame that hugs, a fill is without effect.
    const hugged = row({}, sizing('hug'), [sizing('fill')]);
    expect(rule(hugged, {}, 'c0').css).toMatchObject({ width: '30px', 'flex-shrink': '0' });
  });

  it('gives all that fill the largest padding among them as their basis', () => {
    const nodes: Nodes = {
      row: frameOf(BOX, ['a', 'b'], layout()),
      a: frameOf(box(0, 0, 40, 20), [], {
        ...layout({ padding: [0, 12, 0, 8] }),
        ...sizing('fill'),
      }),
      b: rectangle(box(0, 0, 40, 20), sizing('fill')),
    };
    expect(rule(nodes).css.flex).toBe('1 1 20px');
    expect(rule(nodes, {}, 'b').css.flex).toBe('1 1 20px');
  });
});

describe('V160-A2 the box (P4 to P8)', () => {
  it('writes corners and clipping', () => {
    expect(one(rectangle(BOX, { cornerRadii: [1, 2, 3, 4] })).css['border-radius']).toBe(
      '1px 2px 3px 4px',
    );
    expect(one(ellipse(BOX)).css['border-radius']).toBe('50%');
    const holding = (more: Values) => rule({ a: frameOf(BOX, ['b'], more), b: rectangle(BOX) }).css;
    expect(holding({}).overflow).toBe('hidden');
    expect(holding({ clipContent: false })).not.toHaveProperty('overflow');
    expect(one(frameOf(BOX, [])).css).not.toHaveProperty('overflow');
  });

  const paints = (...fills: object[]) => one(rectangle(BOX, { fills }));

  it('stacks the fills that draw, the top one first', () => {
    expect(
      paints(fill(RED), fill(GREEN, { visible: false }), fill(BLUE, { opacity: 0.5 })).css
        .background,
    ).toBe('linear-gradient(rgba(0, 0, 255, 0.5), rgba(0, 0, 255, 0.5)), #ff0000');
    expect(paints().css).not.toHaveProperty('background');
    const blended = paints(fill(RED), fill(BLUE, { blendMode: 'colorBurn' }));
    expect(blended.css['background-blend-mode']).toBe('color-burn, normal');
    expect(blended.notes).toEqual([]);
    const note = ['the blending of a fill with what lies behind the layer'];
    expect(paints(fill(BLUE, { blendMode: 'multiply' })).notes).toEqual(note);
    const over = fill(BLUE, { blendMode: 'multiply' });
    expect(paints(fill(RED, { opacity: 0.5 }), over).notes).toEqual(note);
  });

  it('writes gradients, and notes those CSS only comes near', () => {
    const of = (...args: Parameters<typeof gradient>) => paints(fill(gradient(...args)));
    const linear = of('linear', [1, 0, 0, 1, 0, 0]);
    expect(linear.css.background).toBe('linear-gradient(90deg, #ff0000 0%, #0000ff 100%)');
    const stops = [
      [0.25, RED],
      [0.75, BLUE],
    ] as const;
    expect(of('linear', [1, 0, 0, 1, 0, 0], stops, 'repeat').css.background).toBe(
      'repeating-linear-gradient(90deg, #ff0000 0%, #ff0000 25%, #0000ff 75%, #0000ff 100%)',
    );
    expect(of('linear', [0.5, 0, 0, 1, 0, 0], stops, 'reflect').css.background).toBe(
      'repeating-linear-gradient(90deg, #ff0000 0%, #ff0000 12.5%, #0000ff 37.5%, #0000ff 50%, ' +
        '#0000ff 50%, #0000ff 62.5%, #ff0000 87.5%, #ff0000 100%)',
    );
    const round = [0.5, 0, 0, 0.5, 0.5, 0.5];
    const radial = of('radial', round);
    expect(radial.css.background).toBe(
      'radial-gradient(50px 25px at 50px 25px, #ff0000 0%, #0000ff 100%)',
    );
    expect([linear, radial].flatMap(({ notes }) => notes)).toEqual([]);
    expect(of('radial', [0.4, 0.3, 0, 0.5, 0.5, 0.5]).notes).toEqual([
      'the tilt of the radial gradient',
    ]);
    const angular = of('angular', [0.25, 0, 0, 0.5, 0.5, 0.5]);
    expect(angular.css.background).toBe(
      'conic-gradient(from 90deg at 50px 25px, #ff0000 0%, #0000ff 100%)',
    );
    expect(angular.notes).toEqual([]);
    expect(of('angular', round).notes).toEqual(['the squeezed angles of the angular gradient']);
    expect(of('diamond', round).notes).toEqual(['the diamond gradient, written as a radial one']);
    // A box without a width has no room for one: the colour of the last stop, as in SVG.
    const flat = { fills: [fill(gradient('linear', [1, 0, 0, 1, 0, 0]))] };
    expect(one(rectangle(box(0, 0, 0, 50), flat)).css.background).toBe(
      'linear-gradient(#0000ff, #0000ff)',
    );
  });

  it('names pictures by a file and says so', () => {
    const save = 'the picture; save it as image-1.png beside the page';
    for (const [mode, value] of [
      ['fill', 'center / cover no-repeat'],
      ['fit', 'center / contain no-repeat'],
      ['stretch', '0 0 / 100% 100% no-repeat'],
      ['tile', '0 0 / 120px 80px'],
    ] as const) {
      const { css: found, notes } = paints(fill(picture(mode)));
      expect(found.background).toBe(`url("image-1.png") ${value}`);
      expect(notes).toEqual([save]);
    }
    const crop = { x: 0.5, y: 0.5, zoom: 2 };
    expect(paints(fill(picture('fill', { crop }))).css.background).toMatch(
      /^url\("image-1.png"\) -50px -\d+(\.\d+)?px \/ 200px 133.3333px no-repeat$/u,
    );
    const changed = picture('fill', { flipX: true, adjust: { contrast: 0.5 } });
    expect(paints(fill(changed, { opacity: 0.5 })).notes).toEqual([
      save,
      'the opacity of the picture',
      'the mirrored picture',
      'the adjustments of the picture',
    ]);
    // One picture has one file over the whole text.
    const target = editorOf({
      a: rectangle(BOX, { fills: [fill(picture('fill'))] }),
      b: rectangle(BOX, { fills: [fill(picture('fit'))] }),
    });
    expect(css(target, ['a', 'b']).text).not.toContain('image-2');
  });

  it('names a picture by its type, and takes a JPEG that covers the box as opaque', () => {
    const { data: _data, ...size } = PICTURE.asset;
    void _data;
    const heads = {
      'image/jpeg': [0xff, 0xd8, 0xff, 0xe0],
      'image/webp': [...Buffer.from('RIFF\0\0\0\0WEBP')],
      'image/gif': [...Buffer.from('GIF89a')],
    };
    const lit = (mimeType: keyof typeof heads, mode: string, opacity = 1) => {
      const data = Buffer.from([...heads[mimeType], ...Array<number>(20).fill(0)]);
      const key = createHash('sha256').update(data).digest('hex');
      const images = { [key]: { ...size, mimeType, data: data.toString('base64') } };
      const fills = [fill({ ...picture(mode), image: key }, { opacity })];
      return one(rectangle(BOX, { fills, effects: [shadow()] }), { images }).css;
    };
    expect(lit('image/jpeg', 'fill')).toHaveProperty('box-shadow');
    expect(lit('image/jpeg', 'fill').background).toContain('image-1.jpg');
    expect(lit('image/jpeg', 'fit')).toHaveProperty('filter');
    expect(lit('image/jpeg', 'fill', 0.5)).toHaveProperty('filter');
    expect(lit('image/webp', 'fill').background).toContain('image-1.webp');
    expect(lit('image/webp', 'fill')).toHaveProperty('filter');
    expect(lit('image/gif', 'fill').background).toContain('image-1.gif');
  });

  const stroked = (width: number, more: Values, own: Values = {}) =>
    one(rectangle(BOX, { ...own, stroke: stroke(width, more) }));

  it('writes the top stroke as an outline', () => {
    expect(stroked(4, {}).css).toMatchObject({
      outline: '4px solid #000000',
      'outline-offset': '-2px',
    });
    expect(stroked(4, { align: 'inside' }).css['outline-offset']).toBe('-4px');
    expect(stroked(4, { align: 'outside' }).css).not.toHaveProperty('outline-offset');
    const faded = stroked(4, { color: gradient('linear', [1, 0, 0, 1, 0, 0]) });
    expect(faded.css.outline).toBe('4px solid #ff0000');
    expect(faded.notes).toEqual(['the gradient of the stroke (Copy as SVG keeps it)']);
    expect(stroked(4, { join: 'round' }).notes).toEqual(['the round corners of the stroke']);
    expect(stroked(4, { join: 'bevel' }).notes).toEqual(['the bevelled corners of the stroke']);
    expect(stroked(2, { join: 'round' }).notes).toEqual([]);
    expect(stroked(4, { join: 'round' }, { cornerRadii: [5, 5, 5, 5] }).notes).toEqual([]);
    const two = one(
      rectangle(BOX, { stroke: stroke(9), moreStrokes: [stroke(3, { color: BLUE })] }),
    );
    expect(two.css.outline).toBe('3px solid #0000ff');
    expect(two.notes).toEqual(['the strokes under the top one (Copy as SVG keeps them)']);
  });

  // V-167 contract (docs/plans/viz-v167-stroke-sides-contract.md), V167-A08.
  describe('V167-A08 a stroke with a width for each side', () => {
    const BORDER = 'the stroke is written as a border, which takes room in a page';
    const PLACE = 'the position of the stroke (a border lies inside the box)';
    const sides = { top: 8, right: 2, bottom: 0 };
    const inside = { align: 'inside', sides };
    const { outline: _outline, ...bare } = stroked(4, { align: 'outside' }).css;
    void _outline;

    it('is a border, for each position', () => {
      const border = {
        ...bare,
        'border-style': 'solid',
        'border-width': '8px 2px 0 4px',
        'border-color': '#000000',
        'box-sizing': 'border-box',
      };
      const found = stroked(4, inside);
      expect(found.css).toEqual(border);
      expect(found.notes).toEqual([BORDER]);
      for (const align of [{}, { align: 'outside' }]) {
        const other = stroked(4, { ...align, sides });
        expect(other.css).toEqual(border);
        expect(other.notes).toEqual([BORDER, PLACE]);
      }
      const frame = rule({ a: frameOf(BOX, [], { ...layout(), stroke: stroke(4, inside) }) }).css;
      expect(frame).toMatchObject({ 'border-width': '8px 2px 0 4px', 'box-sizing': 'border-box' });
      expect(frame).not.toHaveProperty('outline');
    });

    it('keeps the place of the fills, and notes what a border has not', () => {
      expect(stroked(4, inside, red).css).toMatchObject({
        background: '#ff0000',
        'background-origin': 'border-box',
      });
      const faded = stroked(4, { ...inside, color: gradient('linear', [1, 0, 0, 1, 0, 0]) });
      expect(faded.css['border-color']).toBe('#ff0000');
      expect(faded.notes).toContain('the gradient of the stroke (Copy as SVG keeps it)');
      const dashed = stroked(4, { ...inside, dash: { pattern: [4, 2], phase: 0 } });
      expect(dashed.notes).toEqual([BORDER]);
      const corners = 'the round corners of the stroke';
      const join = { sides, join: 'round' };
      // Outside, 8 and 2 meet at one corner and 8 and 4 at another.
      expect(stroked(4, { ...join, align: 'outside' }).notes).toContain(corners);
      expect(stroked(4, { ...join, align: 'inside' }).notes).not.toContain(corners);
      const one = { ...join, align: 'outside', sides: { ...sides, top: 0 } };
      expect(stroked(4, one).notes).not.toContain(corners);
      expect(
        stroked(4, { ...join, align: 'outside' }, { cornerRadii: [5, 5, 5, 5] }).notes,
      ).not.toContain(corners);
    });

    it('writes a bound width for the sides that follow it', () => {
      const variables = {
        modes: [{ id: 'm', name: 'M' }],
        mode: 'm',
        items: [{ id: 'n8', name: 'Gap', type: 'number', values: { m: 8 } }],
      };
      const node = (own: Values) =>
        one(
          rectangle(BOX, {
            stroke: stroke(8, { align: 'inside', sides: own }),
            bindings: { strokeWidth: { variable: 'n8' } },
          }),
          { variables },
        ).css['border-width'];
      expect(node({ top: 0, bottom: 3 })).toBe('0 var(--gap, 8px) 3px var(--gap, 8px)');
      expect(node({ top: 0, right: 1, bottom: 3, left: 2 })).toBe('0 1px 3px 2px');
    });

    it('is the top stroke only', () => {
      const two = (first: Values, second: Values) =>
        one(rectangle(BOX, { stroke: stroke(4, first), moreStrokes: [stroke(4, second)] }));
      const under = 'the strokes under the top one (Copy as SVG keeps them)';
      expect(two({}, inside).notes).toEqual([under, BORDER]);
      const plain = two(inside, {});
      expect(plain.css).toMatchObject({ outline: '4px solid #000000' });
      expect(plain.css).not.toHaveProperty('border-width');
      expect(plain.notes).toEqual([under]);
    });

    it('gives the shadows no reach, also under another stroke', () => {
      const drop = { ...red, effects: [shadow({ spread: 3 })] };
      const wide = '4px 6px 12px 3px rgba(0, 0, 0, 0.5)';
      expect(stroked(20, { align: 'outside', sides }, drop).css['box-shadow']).toBe(wide);
      for (const side of ['left', 'right']) {
        const least = { top: 0, right: 0, bottom: 0, left: 0, [side]: 20 };
        const both = one(
          rectangle(BOX, {
            ...red,
            effects: [shadow()],
            stroke: stroke(4, { align: 'outside', sides: least }),
            moreStrokes: [stroke(2, { align: 'outside' })],
          }),
        );
        expect(both.css['box-shadow']).toBe('4px 6px 12px 2px rgba(0, 0, 0, 0.5)');
      }
      const within = stroked(4, inside, { ...red, effects: [inner()] });
      expect(within.css['box-shadow']).toBe('inset 4px 6px 12px rgba(0, 0, 0, 0.5)');
      expect(within.notes).toEqual([
        BORDER,
        'the inner shadow starts inside the border',
        'the inner shadow over the stroke and the content',
      ]);
    });

    it('notes a child over the border by the side it is on', () => {
      const over = 'the stroke over the content; a page draws the content over it';
      const notes = (child: object) =>
        rule({ a: frameOf(BOX, ['b'], { stroke: stroke(4, inside) }), b: rectangle(child) }).notes;
      expect(notes(box(4, 8, 94, 42))).not.toContain(over);
      expect(notes(box(3, 8, 90, 40))).toContain(over);
      expect(notes(box(4, 8, 95, 40))).toContain(over);
      expect(notes(box(4, 7, 90, 40))).toContain(over);
    });

    it('is the outline of one width when the four are equal', () => {
      const equal = { top: 8, right: 8, bottom: 8, left: 8 };
      expect(stroked(1, { sides: equal, join: 'round' })).toEqual(stroked(8, { join: 'round' }));
    });
  });

  it('notes a child on the stroke or in the inner shadow', () => {
    const holding = (child: object, more: Values) =>
      rule({ a: frameOf(BOX, ['b'], more), b: rectangle(child) }).notes;
    const over = ['the stroke over the content; a page draws the content over it'];
    const inside = { stroke: stroke(6, { align: 'inside' }) };
    expect(holding(box(6, 6, 20, 20), inside)).toEqual([]);
    expect(holding(box(5, 6, 20, 20), inside)).toEqual(over);
    const outside = { stroke: stroke(6, { align: 'outside' }), clipContent: false };
    expect(holding(box(90, 6, 20, 20), outside)).toEqual(over);
    expect(holding(box(90, 6, 20, 20), { stroke: outside.stroke })).toEqual([]);
    const shaded = { ...red, effects: [inner({ offsetX: 0, offsetY: 2, radius: 4 })] };
    expect(holding(box(20, 20, 10, 10), shaded)).toEqual([]);
    expect(holding(box(3, 20, 10, 10), shaded)).toEqual([
      'the inner shadow over the stroke and the content',
    ]);
    expect(
      holding(box(90, 20, 50, 10), { ...red, effects: [shadow()], clipContent: false }),
    ).toEqual(['the shadow of the content outside the box']);
  });

  const lit = (effects: object[], more: Values = red) => one(rectangle(BOX, { ...more, effects }));

  it('writes the shadows of an opaque box, the last one first', () => {
    const found = lit([shadow({ spread: 3 }), inner({ color: RED }), shadow({ visible: false })]);
    expect(found.css['box-shadow']).toBe(
      'inset 4px 6px 12px #ff0000, 4px 6px 12px 3px rgba(0, 0, 0, 0.5)',
    );
    expect(found.css).not.toHaveProperty('filter');
    expect(found.notes).toEqual([]);
    const outside = { ...red, stroke: stroke(5, { align: 'outside' }) };
    expect(lit([shadow({ spread: 3 })], outside).css['box-shadow']).toBe(
      '4px 6px 12px 8px rgba(0, 0, 0, 0.5)',
    );
    const within = lit([inner({ spread: 3 })], outside);
    expect(within.css['box-shadow']).toBe('inset 4px 6px 12px -2px rgba(0, 0, 0, 0.5)');
    expect(within.notes).toEqual(['the inner shadow over the stroke and the content']);
  });

  it('writes the shadows of anything else as filters', () => {
    const clear = { fills: [fill(rgba(1, 0, 0, 0.5))] };
    const found = lit([shadow(), shadow({ color: RED }), { ...inner() }], clear);
    expect(found.css.filter).toBe(
      'drop-shadow(4px 6px 6px #ff0000) drop-shadow(4px 6px 6px rgba(0, 0, 0, 0.5))',
    );
    expect(found.notes).toEqual(['the inner shadow (Copy as SVG keeps it)']);
    const group = rule({
      a: container('group', BOX, ['b'], { effects: [shadow()] }),
      b: rectangle(BOX),
    });
    expect(group.css.filter).toBe('drop-shadow(4px 6px 6px rgba(0, 0, 0, 0.5))');
  });

  it('writes blurs with half the radius', () => {
    const blur = (kind: string) => ({ kind, visible: true, radius: 10 });
    const found = lit([blur('layerBlur'), blur('backgroundBlur')]);
    expect(found.css).toMatchObject({ filter: 'blur(5px)', 'backdrop-filter': 'blur(5px)' });
    expect(lit([blur('backgroundBlur')], {}).notes).toEqual(['the background blur']);
    const clear = { fills: [fill(rgba(1, 0, 0, 0.5))] };
    expect(lit([blur('layerBlur'), shadow()], clear).css.filter).toMatch(
      /^drop-shadow\(.*\) blur\(5px\)$/u,
    );
  });

  it('writes opacity and blending', () => {
    expect(one(rectangle(BOX, { opacity: 0.4, blendMode: 'softLight' })).css).toMatchObject({
      opacity: '0.4',
      'mix-blend-mode': 'soft-light',
    });
    const group = (blendMode: string) =>
      rule({ a: container('group', BOX, ['b'], { blendMode }), b: rectangle(BOX) }).css;
    expect(group('normal').isolation).toBe('isolate');
    expect(group('passThrough')).not.toHaveProperty('isolation');
    expect(group('screen')['mix-blend-mode']).toBe('screen');
  });
});

describe('V160-A2 text (P9)', () => {
  const TEXT = box(10, 20, 100, 50);
  const words = (runs: object[], more: Values = {}) => one(text(TEXT, runs, more));

  it('writes type and colour', () => {
    expect(words([run('Hi')]).css).toEqual({
      width: '100px',
      height: '50px',
      'font-family': '"Inter"',
      'font-size': '16px',
      'font-weight': '400',
      'line-height': '1.5',
      'white-space': 'pre-wrap',
      'word-break': 'keep-all',
      'overflow-wrap': 'anywhere',
      color: '#000000',
    });
    const styled = { weight: 700, italic: true, underline: true, strikethrough: true };
    expect(
      words([run('Hi', { ...styled, case: 'upper', family: 'sans-serif' })], {
        align: 'center',
        letterSpacing: 0.05,
      }).css,
    ).toMatchObject({
      'font-family': 'sans-serif',
      'font-weight': '700',
      'font-style': 'italic',
      'letter-spacing': '0.05em',
      'text-align': 'center',
      'text-decoration': 'underline line-through',
      'text-transform': 'uppercase',
    });
    const faded = words([run('Hi', { color: gradient('linear', [1, 0, 0, 1, 0, 0]) })]).css;
    expect(faded).toMatchObject({
      background: 'linear-gradient(90deg, #ff0000 0%, #0000ff 100%)',
      '-webkit-background-clip': 'text',
      'background-clip': 'text',
      color: 'transparent',
    });
  });

  it('takes the style of the most characters', () => {
    const mixed = words([run('One', { size: 10 }), run('second', { size: 20 }), run('x')]);
    expect(mixed.css['font-size']).toBe('20px');
    expect(mixed.notes).toEqual(['some of the text has another style']);
    expect(words([run('one', { size: 10 }), run('two', { size: 20 })]).css['font-size']).toBe(
      '10px',
    );
  });

  it('writes sizing, alignment and truncation', () => {
    const auto = words([run('Hi')], { sizing: 'autoWidth' }).css;
    expect(auto).toMatchObject({ width: 'fit-content', 'white-space': 'pre' });
    expect(auto).not.toHaveProperty('height');
    expect(auto).not.toHaveProperty('word-break');
    const high = words([run('Hi')], { sizing: 'autoHeight' }).css;
    expect(high.width).toBe('100px');
    expect(high).not.toHaveProperty('height');
    expect(words([run('Hi')], { verticalAlign: 'middle' }).css).toMatchObject({
      display: 'flex',
      'flex-direction': 'column',
      'justify-content': 'center',
    });
    // 50 px hold two lines of 24.
    const cut = words([run('Hi')], { truncate: true, verticalAlign: 'bottom' });
    expect(cut.css).toMatchObject({
      display: '-webkit-box',
      '-webkit-box-orient': 'vertical',
      '-webkit-line-clamp': '2',
      overflow: 'hidden',
    });
    expect(cut.notes).toEqual(['the vertical alignment of a truncated text']);
    expect(words([run('Hi')], { truncate: true, maxLines: 1 }).css['-webkit-line-clamp']).toBe('1');
  });

  it('notes lists, paragraph spacing and a mirror', () => {
    const more = { paragraphs: [{ list: 'bullet' }], paragraphSpacing: 4, flipX: true };
    expect(words([run('Hi')], more).notes).toEqual([
      'the lists',
      'the space between paragraphs',
      'the mirrored text',
    ]);
  });
});

describe('V160-A2 shapes, lines, instances and groups (P10 to P13)', () => {
  const TRIANGLE = [0, 0, 1, 0, 0, 1];

  it('notes the arrowheads of a path that shows one (V168-X2)', () => {
    const open = (more: Values) => one(path(BOX, 'MLL', TRIANGLE, { ...red, ...more }));
    const line = stroke(4);
    const plain = open({ stroke: line });
    const strokes = 'the stroke (Copy as SVG keeps it)';
    const heads = 'the arrowheads (Copy as SVG keeps them)';
    expect(plain.notes).toEqual([strokes]);
    for (const endArrow of ['line', 'triangle', 'circle']) {
      const headed = open({ stroke: line, endArrow });
      expect(headed.notes).toEqual([strokes, heads]);
      expect(headed.css).toEqual(plain.css);
      expect(open({ stroke: null, endArrow })).toEqual(open({ stroke: null }));
    }
    const closed = (more: Values) =>
      one(path(BOX, 'MLLZ', TRIANGLE, { ...red, stroke: line, ...more }));
    expect(closed({ startArrow: 'circle' })).toEqual(closed({}));
  });

  it('clips a shape by its path', () => {
    expect(one(path(BOX, 'MLLZ', TRIANGLE, red)).css).toEqual({
      width: '100px',
      height: '50px',
      background: '#ff0000',
      'clip-path': 'path("M0 0L100 0L0 50Z")',
    });
    expect(one(path(BOX, 'MLLZ', TRIANGLE, { ...red, fillRule: 'evenodd' })).css).toMatchObject({
      'clip-path': 'path(evenodd, "M0 0L100 0L0 50Z")',
    });
    const bare = one(
      path(BOX, 'MLLZ', TRIANGLE, {
        stroke: stroke(2),
        effects: [shadow(), shadow(), { kind: 'layerBlur', visible: true, radius: 4 }],
      }),
    );
    expect(bare.css).toEqual({ width: '100px', height: '50px' });
    expect(bare.notes).toEqual([
      'the stroke (Copy as SVG keeps it)',
      'the shadow (Copy as SVG keeps it)',
      'the blur (Copy as SVG keeps it)',
    ]);
  });

  it('writes the result of a boolean, or a box with a note', () => {
    const boolean = (op: string, second: object) => ({
      a: container('boolean', box(0, 0, 100, 50), ['b', 'c'], {
        op,
        blendMode: 'normal',
        ...red,
      }),
      b: rectangle(box(0, 0, 60, 50), red),
      c: rectangle(second, red),
    });
    const joined = rule(boolean('union', box(40, 0, 60, 50)));
    expect(joined.css['clip-path']).toMatch(/^path\((evenodd, )?"M/u);
    expect(joined.notes).toEqual([]);
    const nothing = rule(boolean('intersect', box(70, 0, 30, 50)));
    expect(nothing.css).not.toHaveProperty('clip-path');
    expect(nothing.notes).toEqual(['the shape, which has no result']);
  });

  it('writes a line as a turned box', () => {
    const across = (more: Values, frame = box(10, 20, 100, 0)) =>
      rule({
        g: container('group', box(0, 0, 200, 100), ['a']),
        a: line(frame, [0, 0, 1, 0], more),
      });
    const flat = across({ stroke: stroke(4, { cap: 'round', color: BLUE }) });
    expect(flat.css).toEqual({
      width: '104px',
      height: '4px',
      position: 'absolute',
      left: '8px',
      top: '18px',
      'border-radius': '2px',
      background: '#0000ff',
    });
    const down = rule({
      g: container('group', box(0, 0, 200, 100), ['a']),
      a: line(box(10, 20, 30, 40), [0, 0, 1, 1]),
    });
    expect(down.css).toMatchObject({ width: '50px', left: '0', top: '39px' });
    expect(down.css.transform).toBe('rotate(53.1301deg)');
    const rich = across({
      stroke: stroke(4, { dash: { pattern: [4, 4], phase: 0 } }),
      endArrow: 'triangle',
      effects: [shadow()],
    });
    expect(rich.notes).toEqual([
      'the dashes (Copy as SVG keeps them)',
      'the arrowheads (Copy as SVG keeps them)',
      'the shadow (Copy as SVG keeps it)',
    ]);
    expect(across({ stroke: null }).css).not.toHaveProperty('background');
  });

  const button = (more: Values = {}): Nodes => ({
    source: container('symbol', box(0, 0, 100, 50), ['label'], {
      ...red,
      cornerRadii: [6, 6, 6, 6],
      opacity: 0.5,
      effects: [shadow()],
      ...layout({ padding: [4, 4, 4, 4] }),
    }),
    label: text(box(4, 4, 40, 24), [run('Go')]),
    a: instance(box(200, 0, 100, 50), 'source', { opacity: 0.5, ...more }),
  });

  it('writes an instance as the box of its component', () => {
    expect(rule(button()).css).toMatchObject({
      width: '100px',
      display: 'flex',
      padding: '4px',
      'border-radius': '6px',
      overflow: 'hidden',
      background: '#ff0000',
      'box-shadow': '4px 6px 12px rgba(0, 0, 0, 0.5)',
      opacity: '0.25',
    });
    const changed = rule(
      button({
        overrides: { source: { fills: [fill(BLUE)] } },
        effects: [shadow({ radius: 0 })],
        flipX: true,
      }),
    );
    expect(changed.css).toMatchObject({
      background: '#0000ff',
      'box-shadow': '4px 6px 0 rgba(0, 0, 0, 0.5)',
    });
    expect(changed.notes).toEqual(['the mirrored content']);
  });

  it('notes the mask of a mask group', () => {
    const { notes } = rule({
      a: container('maskGroup', BOX, ['m', 'b']),
      m: path(BOX, 'MLLZ', TRIANGLE, red),
      b: rectangle(BOX, red),
    });
    expect(notes).toEqual(['the mask (Copy as SVG keeps it)']);
  });
});

describe('V160-A7 copyAs, the items and the notices', () => {
  function scene(more: Values = red) {
    const target = editorOf({ a: rectangle(BOX, more), b: rectangle(BOX) });
    ok(target, { type: 'setSelection', ids: ['a'] });
    const notices: CopyAsNotice[] = [];
    subscribeCopyAsNotices(target, (notice) => notices.push(notice));
    return { target, notices };
  }
  function fakeClipboard(refuse?: Error) {
    const texts: string[] = [];
    const writeText = (value: string) => {
      if (refuse !== undefined) return Promise.reject(refuse);
      texts.push(value);
      return Promise.resolve();
    };
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    return texts;
  }
  afterEach(() => vi.unstubAllGlobals());

  it('writes the text once and raises one notice, with the number of notes', async () => {
    const { target, notices } = scene();
    const texts = fakeClipboard();
    const { document, history } = target.getSnapshot();
    await copyAs(target, 'css');
    await copyAs(target, 'css', { ids: ['b'] });
    expect(texts).toEqual([css(target, ['a']).text, css(target, ['b']).text]);
    expect(notices).toEqual([
      { format: 'css', outcome: 'copied' },
      { format: 'css', outcome: 'copied' },
    ]);
    expect(target.getSnapshot().document).toBe(document);
    expect(target.getSnapshot().history).toEqual(history);
    expect(target.query({ type: 'clipboard' })).toBeNull();
    const noted = scene({ stroke: stroke(9), moreStrokes: [stroke(3, { join: 'round' })] });
    expect(await copyAs(noted.target, 'css')).toEqual({
      format: 'css',
      outcome: 'copied',
      notes: 2,
    });
  });

  it('copies a hidden layer, and is empty without a layer', async () => {
    const { target } = scene({ visible: false });
    const texts = fakeClipboard();
    expect(await copyAs(target, 'css')).toEqual({ format: 'css', outcome: 'copied' });
    expect(texts[0]).toContain('/* Hidden layer */');
    ok(target, { type: 'setSelection', ids: [] });
    expect(await copyAs(target, 'css')).toEqual({ format: 'css', outcome: 'empty' });
    expect(await copyAs(target, 'css', { ids: ['none'] })).toEqual({
      format: 'css',
      outcome: 'empty',
    });
    expect(texts).toHaveLength(1);
  });

  it('resolves a refused write and a missing clipboard as failed', async () => {
    const { target } = scene();
    fakeClipboard(new Error('Write permission denied.'));
    const failed = { format: 'css', outcome: 'failed' };
    expect(await copyAs(target, 'css')).toEqual({ ...failed, reason: 'Write permission denied.' });
    vi.stubGlobal('navigator', {});
    expect(await copyAs(target, 'css')).toEqual({
      ...failed,
      reason: 'this page cannot write to the clipboard',
    });
  });

  it('is in both menus and the command search, and copies without a command', async () => {
    const { target } = scene();
    const texts = fakeClipboard();
    const groups = contextMenuItems({ snapshot: target.getSnapshot(), point: { x: 0, y: 0 } });
    const items = [...groups, ...layerMenuItems(target.getSnapshot(), () => {})]
      .flat()
      .filter(({ testId }) => testId === 'context-copy-as-css');
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ label: 'Copy as CSS', shortcut: null, disabled: false });
    const none = () => {
      throw new Error('no command');
    };
    expect(await runItem(target, none, items[0]!, { x: 0, y: 0 })).toBeNull();
    expect(texts).toEqual([css(target, ['a']).text]);
    const entry = () =>
      commandEntries(target.getSnapshot(), true).find(({ id }) => id === 'copyAsCss');
    expect(entry()).toMatchObject({ label: 'Copy as CSS', copyAs: 'css', disabled: false });
    ok(target, { type: 'setSelection', ids: [] });
    expect(entry()!.disabled).toBe(true);
  });

  it('says each outcome', () => {
    const say = (more: Omit<CopyAsNotice, 'format'>) =>
      copyAsNoticeText({ format: 'css', ...more });
    expect(say({ outcome: 'copied' })).toBe('Copied as CSS');
    expect(say({ outcome: 'copied', notes: 1 })).toBe(
      'Copied as CSS. 1 note in the text says what CSS cannot show',
    );
    expect(say({ outcome: 'copied', notes: 2 })).toBe(
      'Copied as CSS. 2 notes in the text say what CSS cannot show',
    );
    expect(say({ outcome: 'empty' })).toBe('Nothing to copy as CSS');
    expect(say({ outcome: 'failed', reason: 'denied' })).toBe('Not copied as CSS: denied');
  });
});
