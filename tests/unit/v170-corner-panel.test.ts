import {
  EditorProvider,
  AppearancePanel,
  EN_MESSAGES,
  KO_MESSAGES,
  PropertyPanel,
  UiLocaleProvider,
} from '@vector-studio/ui';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type * as StarModule from '../../apps/next-host/src/m8-star-panel.js';
import {
  createCounterIdSource,
  createEditor,
  starExtension,
  type Command,
  type Editor,
  type NodeV8,
} from '../../packages/editor-core/src/index.js';
import { smoothingOf } from '../../packages/ui/src/appearance-model.js';
import { shapeEdit, shapeTarget } from '../../packages/ui/src/shape-model.js';
import { ok, textOf } from '../support/v122-nested.js';
import { sectionsOf } from '../support/v146-panel.js';

// V-170 contract (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md), section 9: what
// the fields of U3 show and send (V170-A14, A15). tests/v170-corners/v170-panel.spec.ts presses them.

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../apps/next-host');
const star = (await import(path.join(app, 'src/m8-star-panel.tsx'))) as typeof StarModule;

const FRAME = { x: 0, y: 0, width: 100, height: 80 };
const newEditor = () =>
  createEditor({ ids: createCounterIdSource('n'), extensions: [starExtension] });
const add = (editor: Editor, command: Command) => ok(editor, command)[0]!;
const nodeOf = (editor: Editor, id: string): NodeV8 => editor.getSnapshot().document.nodes[id]!;
const depth = (editor: Editor) => editor.getSnapshot().history.undoDepth;

function controls(
  editor: Editor,
  ids: readonly string[],
  legend: string,
  messages = EN_MESSAGES,
  panel: Parameters<typeof createElement>[0] = PropertyPanel,
) {
  ok(editor, { type: 'setSelection', ids: [...ids] });
  const html = renderToString(
    createElement(
      UiLocaleProvider,
      { messages },
      createElement(EditorProvider, { editor }, createElement(panel)),
    ),
  );
  return sectionsOf(html).find((section) => section.legend === legend)?.controls;
}

describe('V170-A14 the smoothing in "Corner radii"', () => {
  const rectangle = (editor: Editor, cornerSmoothing = 0) =>
    add(editor, { type: 'createRectangle', frame: FRAME, cornerSmoothing });
  const button = 'button "Corner smoothing" #corner-smoothing-toggle';
  const line = (text: string) => `textbox "Smoothing" #corner-smoothing = "${text}"`;

  it('is a button until a selected layer is smoothed, then also a line after the radii', () => {
    const editor = newEditor();
    const [plain, smooth] = [rectangle(editor), rectangle(editor, 0.6)];
    const frame = add(editor, { type: 'createFrame', frame: FRAME, cornerSmoothing: 0.255 });
    const closed = controls(editor, [plain], 'Corner radii')!;
    expect(closed.slice(0, 3)).toEqual([
      'button "Link corner radii" pressed=true',
      button,
      'button "Corner radius variable" #corner-radius-bind',
    ]);
    expect(closed).toHaveLength(7);
    for (const [id, text] of [
      [smooth, '60'],
      [frame, '25.5'],
    ] as const) {
      expect(controls(editor, [id], 'Corner radii')).toEqual([...closed, line(text)]);
    }
    const mixed = 'textbox "Smoothing" #corner-smoothing mixed = ""';
    expect(controls(editor, [plain, smooth], 'Corner radii')!.at(-1)).toBe(mixed);
    // A layer without corners does not make them differ.
    const ellipse = add(editor, { type: 'createEllipse', frame: FRAME });
    expect(controls(editor, [ellipse, smooth], 'Corner radii')!.at(-1)).toBe(line('60'));
    expect(nodeOf(editor, ellipse)).not.toHaveProperty('cornerSmoothing');
    expect([plain, smooth, ellipse].map((id) => smoothingOf(nodeOf(editor, id)))).toEqual([
      0, 0.6, 0,
    ]);
  });

  it('stands above the variable of bound radii', () => {
    const editor = newEditor();
    const id = rectangle(editor, 1);
    const variable = add(editor, { type: 'createVariable', name: 'R', kind: 'number', value: 7 });
    ok(editor, { type: 'bindProperty', ids: [id], key: 'cornerRadius', ref: { variable } });
    expect(controls(editor, [id], 'Corner radii')!.slice(-2)).toEqual([
      line('100'),
      'button "Corner radius variable" #corner-radius-bind',
    ]);
    // The command that the field sends leaves the radius bound.
    const { bindings } = nodeOf(editor, id);
    expect(bindings).toBeDefined();
    ok(editor, { type: 'setStyle', ids: [id], style: { cornerSmoothing: 0.5 } });
    expect(nodeOf(editor, id).bindings).toEqual(bindings);
  });

  it('is a field after the four radii in the plain layout, without a button', () => {
    const editor = newEditor();
    const id = rectangle(editor);
    const plain = controls(editor, [id], 'Corner radii', EN_MESSAGES, AppearancePanel)!;
    expect(plain.at(-2)).toBe(line('0'));
    expect(plain).not.toContain(button);
  });

  it('has Korean words', () => {
    const editor = newEditor();
    const found = controls(editor, [rectangle(editor, 0.5)], '모서리 반경', KO_MESSAGES)!;
    expect(found).toContain('button "모서리 스무딩" #corner-smoothing-toggle');
    expect(found).toContain('textbox "스무딩" #corner-smoothing = "50"');
  });
});

describe('V170-A15 the corner radius of a polygon', () => {
  const polygon = (editor: Editor, more = {}) =>
    add(editor, {
      type: 'createShape',
      frame: FRAME,
      shape: { kind: 'polygon', sides: 5, ...more },
    });

  it('shows the stored radius, for one polygon only, in both languages', () => {
    const editor = newEditor();
    const [sharp, round] = [polygon(editor), polygon(editor, { radius: 7.5 })];
    const field = (text: string) => `textbox "Corner radius" #shape-corner-radius = "${text}"`;
    expect(controls(editor, [sharp], 'Polygon')).toEqual(['textbox "Sides" = "5"', field('0')]);
    expect(controls(editor, [round], 'Polygon')!.at(-1)).toBe(field('7.5'));
    expect(controls(editor, [sharp, round], 'Polygon')).toBeUndefined();
    expect(controls(editor, [round], '다각형', KO_MESSAGES)!.at(-1)).toBe(
      'textbox "모서리 반경" #shape-corner-radius = "7.5"',
    );
    const arc = add(editor, {
      type: 'createShape',
      frame: FRAME,
      shape: { kind: 'arc', start: 0, sweep: 90, ratio: 0 },
    });
    expect(controls(editor, [arc], 'Arc')!.join()).not.toContain('shape-corner-radius');
  });

  it('sends the whole recipe, one undo step; 0 removes the key', () => {
    const editor = newEditor();
    const id = polygon(editor, { flipX: true });
    const edit = (text: string) => shapeEdit(shapeTarget([nodeOf(editor, id)])!, 'radius', text);
    const send = (text: string) => ok(editor, edit(text) as Command);
    const shape = () => (nodeOf(editor, id) as { shape?: unknown }).shape;
    expect(edit('0')).toBe('unchanged');
    const before = [textOf(editor), depth(editor)] as const;
    send('12');
    expect(shape()).toEqual({ kind: 'polygon', sides: 5, radius: 12, flipX: true });
    expect(depth(editor)).toBe(before[1] + 1);
    expect(edit('12')).toBe('unchanged');
    for (const text of ['-1', '', 'a']) expect(edit(text), text).toBeNull();
    send('0');
    expect(shape()).toEqual({ kind: 'polygon', sides: 5, flipX: true });
    expect(textOf(editor)).toBe(before[0]);
  });
});

describe('V170-A15 the corner radius of a star', () => {
  it('writes the key, removes it at 0, and sends nothing for the same value', () => {
    const editor = newEditor();
    const id = add(editor, { type: 'runCommand', id: 'ext.star.create', args: { frame: FRAME } });
    const data = () => star.starData(nodeOf(editor, id))!;
    const edit = (text: string) => star.starFieldEdit(id, data(), 'cornerRadius', text);
    const nothing = { invalid: false, command: null };
    expect(star.starFieldValue(data(), 'cornerRadius')).toBe(0);
    expect(edit('0')).toEqual(nothing);
    ok(editor, edit('2*3').command!);
    expect(data()).toEqual({ points: 5, innerRatio: 0.5, cornerRadius: 6 });
    expect(edit('6')).toEqual(nothing);
    // A percentage is one of the shown radius.
    ok(editor, edit('50%').command!);
    expect(data().cornerRadius).toBe(3);
    for (const text of ['-1', '', 'a', '1/0']) {
      expect(edit(text), text).toEqual({ invalid: true, command: null });
    }
    ok(editor, edit('0').command!);
    expect(nodeOf(editor, id)).toMatchObject({ data: { points: 5, innerRatio: 0.5 } });
    expect(data()).not.toHaveProperty('cornerRadius');
  });

  it('steps by 1, by 10 with Shift, and stops at 0', () => {
    const data = { points: 5, innerRatio: 0.5, cornerRadius: 4.5 };
    const step = (key: string, shift = false) =>
      star.starFieldStep(data, 'cornerRadius', '4.5', key, shift);
    expect([step('ArrowUp'), step('ArrowUp', true)]).toEqual(['5.5', '14.5']);
    expect([step('ArrowDown'), step('ArrowDown', true)]).toEqual(['3.5', '0']);
  });
});
