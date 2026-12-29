// V-153 contract (docs/plans/viz-v153-selection-colours-contract.md), V153-A07: the section "Selection
// colours" over the rendered markup. The edits are tests/v153-selection-colours'.
import { AppearancePanel, PropertyPanel, PropertySections } from '@vector-studio/ui';
import type { ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { color } from '../support/v133-gradients.js';
import { markupOf, sectionsOf } from '../support/v146-panel.js';
import {
  BLUE,
  blend,
  documentWith,
  editorOn,
  frame,
  GREEN,
  line,
  RED,
  rect,
  run,
  text,
  type Spec,
} from '../support/v153-colours.js';
import { controls, expectVisibleNames } from '../support/v62-visible-names.js';

const on = (page: Record<string, Spec>, ...selection: string[]) =>
  editorOn(documentWith(page), ...selection);
const section = (editor: Editor, component: ComponentType = PropertyPanel) =>
  sectionsOf(markupOf(editor, component)).find(({ legend }) => legend === 'Selection colours');
const well = (n: number, colour: string) =>
  `button "Selection colour ${n} picker" #selection-colour-${n}-picker = "${colour}"`;
const row = (n: number, hex: string, alpha = '100') => [
  well(n, alpha === '100' ? hex : `${hex}, alpha ${alpha} %`),
  `textbox "Colour ${n}" #selection-colour-${n} = "${hex}"`,
  `textbox "Alpha ${n}" #selection-colour-${n}-alpha = "${alpha}"`,
];
/** `count` rectangles, each of a colour of its own. */
const many = (count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, at) => [`r${at}`, rect(color(at / 255, 0, 0))] as const),
  );

describe('V153-A07 the section', () => {
  it.each<readonly [string, () => Editor]>([
    ['nothing', () => on({ a: rect(RED), b: rect(BLUE) })],
    ['one rectangle', () => on({ a: rect(RED, { stroke: line(BLUE) }) }, 'a')],
    ['one text with two colours', () => on({ t: text([run('ab', RED), run('cd', BLUE)]) }, 't')],
    ['an empty frame', () => on({ f: frame({}, { fills: [] }) }, 'f')],
    [
      'a frame of which one layer alone has a colour',
      () => on({ f: frame({ a: rect(RED), b: rect(null) }) }, 'f'),
    ],
  ])('is absent for %s', (_, build) => {
    expect(section(build())).toBeUndefined();
  });

  it('is absent above 5,000 layers', () => {
    const editor = (children: number) => {
      const layers = Array.from({ length: children }, (_, at) => [`r${at}`, rect(RED)] as const);
      return on({ f: frame(Object.fromEntries(layers)) }, 'f');
    };
    expect(section(editor(4999))?.controls).toEqual(row(1, '#ff0000'));
    expect(section(editor(5000))).toBeUndefined();
  });

  it('has a row for each colour of two rectangles, and of a frame with a child', () => {
    const two = on({ a: rect(RED), b: rect(color(0, 0, 1, 0.5)) }, 'a', 'b');
    const rows = [...row(1, '#ff0000'), ...row(2, '#0000ff', '50')];
    expect(section(two)?.controls).toEqual(rows);
    expect(section(two, PropertySections)?.controls).toEqual(rows);
    expect(section(two, AppearancePanel)).toBeUndefined();
    const inside = { fills: rect(GREEN).fills };
    expect(section(on({ f: frame({ a: rect(RED) }, inside) }, 'f'))?.controls).toEqual([
      ...row(1, '#00ff00'),
      ...row(2, '#ff0000'),
    ]);
    const stops = on({ a: rect(blend(RED, BLUE)), b: rect(RED) }, 'a', 'b');
    expect(section(stops)?.controls).toEqual([...row(1, '#ff0000'), ...row(2, '#0000ff')]);
  });

  it('names a row with the number of its places', () => {
    const html = markupOf(
      on({ a: rect(RED), b: rect(BLUE), c: rect(RED) }, 'a', 'b', 'c'),
      PropertyPanel,
    );
    const groups = [...html.matchAll(/<div role="group"[^>]*selection-colour-[^>]*>/gu)].map(
      ([tag]) =>
        ['aria-label', 'title', 'data-testid'].map(
          (name) => new RegExp(` ${name}="([^"]*)"`, 'u').exec(tag)?.[1],
        ),
    );
    expect(groups).toEqual([
      ['Selection colour 1, used in 2 places', 'Used in 2 places', 'selection-colour-1-row'],
      ['Selection colour 2, used in 1 place', 'Used in 1 place', 'selection-colour-2-row'],
    ]);
    expect(html).toContain('data-testid="selection-colours"');
  });

  it('shows the alpha as the picker rounds it', () => {
    const editor = on({ a: rect(color(1, 0, 0, 0.123456)), b: rect(BLUE) }, 'a', 'b');
    expect(section(editor)?.controls[2]).toBe(
      'textbox "Alpha 1" #selection-colour-1-alpha = "12.35"',
    );
  });

  it('shows the name of a style or variable in place of the fields', () => {
    const bound = (ref: object) => rect(RED, { bindings: { fill: ref } });
    const editor = on(
      { a: bound({ style: 'brand' }), b: bound({ variable: 'ink' }), c: rect(RED) },
      ...['a', 'b', 'c'],
    );
    expect(section(editor)?.controls).toEqual([
      well(1, '#ff0000'),
      well(2, '#ff0000'),
      ...row(3, '#ff0000'),
    ]);
    const html = markupOf(editor, PropertyPanel);
    for (const [n, name] of [
      [1, 'Brand'],
      [2, 'Ink'],
    ] as const) {
      // The name alone: the well shows the colour.
      const chip = new RegExp(
        `<span data-testid="selection-colour-${n}-binding"[^>]*>(.*?)</span>`,
      );
      expect(chip.exec(html)?.[1]).toBe(name);
    }
  });

  it('shows six rows and a button for the rest', () => {
    const shown = (count: number) => {
      const page = many(count);
      return section(on(page, ...Object.keys(page)))!.controls;
    };
    expect(shown(6)).toHaveLength(18);
    expect(shown(7)).toHaveLength(19);
    expect(shown(7).at(-1)).toBe('button "Show all 7 colours" #selection-colours-all');
  });

  it('every field has a visible name (V62-A1)', () => {
    const page = many(3);
    const found = controls(markupOf(on(page, ...Object.keys(page)), PropertyPanel));
    expect(found.filter(({ label }) => /^(?:Colour|Alpha) \d$/u.test(label))).toHaveLength(6);
    expectVisibleNames(found);
  });
});
