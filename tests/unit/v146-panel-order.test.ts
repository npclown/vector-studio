// V-146 contract (docs/plans/viz-v146-panel-order-contract.md), V146-A1, A2 and A4: the order of the
// property panel's sections and the controls they hold.
import { AppearancePanel, PropertyPanel, PropertySections } from '@vector-studio/ui';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
// The panel's sections per selection at V-146's base (section 9, U1). An item that adds or removes a
// control of the panel changes this list with it (V146-F2).
import CONTROLS from '../fixtures/v146-panel/controls.json' with { type: 'json' };
import { markupOf, ORDER_CASES, sectionsOf, type PanelSection } from '../support/v146-panel.js';

const BASE: Readonly<Record<string, readonly PanelSection[]>> = CONTROLS;

/** V146-O1: the groups of section 3; the component sections keep the base's order. */
const POSITION = [
  ...['Align', 'Transform', 'Corner radii', 'Polygon', 'Arc', 'Line', 'Line ends', 'Constraints'],
];
const LAYOUT = ['Auto layout', 'Position in layout', 'Resizing'];
const LAYER = ['Layer', 'Mode'];
const COMPONENT = [
  ...['Main component', 'Instance', 'Component', 'Properties', 'Variant properties'],
  ...['Component properties', 'Variant', 'Layers', 'Nested instance', 'Layer properties'],
  ...['Layer overrides', 'Layer effects'],
];
const PAINT = ['Text', 'Fill', 'Stroke'];
const REST = ['Selection colours', 'Effects', 'Layout grid', 'Boolean', 'Path', 'Canvas'];
const ORDER = [POSITION, LAYOUT, LAYER, COMPONENT, PAINT, REST];

/**
 * V146-R2 (U2): the smoothing button (V170-C1) and the variable button beside the link button, the
 * latter at the end once a radius is bound (the control list has no chips, so the caller says it),
 * and the lower corners from left to right.
 */
function radii(controls: readonly string[], bound: boolean): readonly string[] {
  const [link, topLeft, topRight, bottomRight, bottomLeft, smoothing, variable] = controls;
  const fields = [topLeft!, topRight!, bottomLeft!, bottomRight!];
  expect(controls).toHaveLength(7);
  return bound
    ? [link!, smoothing!, ...fields, variable!]
    : [link!, smoothing!, variable!, ...fields];
}

/**
 * V146-R4 (U3): a fill's move and remove buttons after its type and its style button, the move
 * buttons only among several fills.
 */
function fills(controls: readonly string[]): readonly string[] {
  const starts = controls.flatMap((line, at) =>
    /^checkbox "Fill.* visible"/u.test(line) ? at : [],
  );
  if (starts.length === 0) return controls;
  const rows = starts.map((start, at) => controls.slice(start, starts[at + 1]));
  return [
    ...controls.slice(0, starts[0]),
    ...rows.flatMap((row) => {
      const buttons = row.filter((line) =>
        /^button "(?:Move|Remove) fill(?: \d+)?(?: up| down)?"/u.test(line),
      );
      expect(buttons).toHaveLength(3);
      const rest = row.filter((line) => !buttons.includes(line));
      const type = rest.findIndex((line) => /^combobox "Fill.* type"/u.test(line));
      const after = type + (rest[type + 1]?.startsWith('button "Fill style"') === true ? 2 : 1);
      const shown = rows.length > 1 ? buttons : buttons.slice(2);
      return [...rest.slice(0, after), ...shown, ...rest.slice(after)];
    }),
  ];
}

/** The base's section with the order its unit gives its controls. */
const reordered = (name: string, { legend, controls }: PanelSection): PanelSection => ({
  legend,
  controls:
    legend === 'Corner radii'
      ? radii(controls, name.startsWith('a bound'))
      : legend === 'Fill'
        ? fills(controls)
        : controls,
});

/** The base's sections as U1 orders them, "Name and visibility" at the start of "Layer". */
function expected(name: string): readonly PanelSection[] {
  const base = BASE[name]!.map((section) => reordered(name, section));
  const named = base.find(({ legend }) => legend === 'Name and visibility')?.controls ?? [];
  const sections = base
    .filter(({ legend }) => legend !== 'Name and visibility')
    .map(({ legend, controls }) => ({
      legend,
      controls: legend === 'Layer' ? [...named, ...controls] : controls,
    }));
  const known = ORDER.flat();
  for (const { legend } of sections) expect(known).toContain(legend);
  return ORDER.flatMap((group) =>
    group === COMPONENT
      ? sections.filter(({ legend }) => group.includes(legend))
      : group.flatMap((name) => sections.filter(({ legend }) => legend === name)),
  );
}

const legends = (sections: readonly PanelSection[]) => sections.map(({ legend }) => legend);
const panel = (name: string) => markupOf(ORDER_CASES[name]!(), PropertyPanel);

describe('V146-A1 and A2 the order of the sections and their controls', () => {
  it('the committed list has every selection', () => {
    expect(Object.keys(BASE)).toEqual(Object.keys(ORDER_CASES));
    const shown = new Set(Object.values(BASE).flatMap(legends));
    expect(ORDER.flat().filter((legend) => !shown.has(legend))).toEqual([]);
  });

  it.each(Object.keys(ORDER_CASES))('%s', (name) => {
    const sections = sectionsOf(panel(name));
    const wanted = expected(name);
    expect(legends(sections)).toEqual(legends(wanted));
    expect(sections).toEqual(wanted);
  });

  it('the first legends of a rectangle and of an auto layout frame', () => {
    const first = (name: string, count: number) => legends(sectionsOf(panel(name))).slice(0, count);
    expect(first('a rectangle', 5)).toEqual([
      'Align',
      'Transform',
      'Corner radii',
      'Layer',
      'Fill',
    ]);
    expect(first('a frame with auto layout and layout grids', 6)).toEqual([
      'Align',
      'Transform',
      'Corner radii',
      'Auto layout',
      'Resizing',
      'Layer',
    ]);
  });
});

describe('V146-A4 the public pieces', () => {
  /** The markup of the landmark "Appearance", null when it is absent. */
  const landmark = (html: string) =>
    /<aside aria-label="Appearance"[^>]*>(.*?)<\/aside>/su.exec(html)?.[1] ?? null;

  it('the landmark holds Fill and Stroke, "no selection", or is absent', () => {
    expect(legends(sectionsOf(landmark(panel('a rectangle'))!))).toEqual(['Fill', 'Stroke']);
    expect(legends(sectionsOf(landmark(panel('a line'))!))).toEqual(['Stroke']);
    expect(landmark(panel('nothing'))).toBe('<p>no selection</p>');
    expect(landmark(panel('a text being created'))).toBe('<p>no selection</p>');
    for (const name of ['a text', 'a group', "the variants fixture's inst1"]) {
      expect(landmark(panel(name)), name).toBeNull();
    }
  });

  it.each(Object.keys(ORDER_CASES))('PropertySections alone: %s', (name) => {
    const alone = sectionsOf(markupOf(ORDER_CASES[name]!(), PropertySections));
    const others = ['Align', 'Polygon', 'Arc', 'Corner radii', 'Fill', 'Stroke', 'Canvas'];
    const wanted = expected(name)
      .filter(({ legend }) => !others.includes(legend))
      .map((section) =>
        section.legend === 'Layer'
          ? { ...section, controls: section.controls.slice(0, 3) }
          : section,
      );
    expect(alone).toEqual(wanted);
  });

  it.each(Object.keys(ORDER_CASES))('AppearancePanel alone as a section: %s', (name) => {
    const section = () => createElement(AppearancePanel, { layout: 'section' });
    const alone = sectionsOf(markupOf(ORDER_CASES[name]!(), section));
    const parts = ['Fill', 'Stroke', 'Layer', 'Corner radii'];
    const wanted = BASE[name]!.filter(({ legend }) => parts.includes(legend));
    expect(alone).toEqual(wanted.map((section) => reordered(name, section)));
  });
});
