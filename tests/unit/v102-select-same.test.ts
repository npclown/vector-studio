import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import type { Fill, Paint, TextRun } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { contextMenuItems, layerMenuItems } from '../../packages/ui/src/context-menu-model.js';
import { selectSameActions, type SameProperty } from '../../packages/ui/src/select-same-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-102 contract (docs/plans/viz-v102-select-same-contract.md), V102-A01 to A03: the matching
// rules and the menu items as pure functions against a real editor.

const color = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a });
const RED = color(1, 0, 0);
const GREEN = color(0, 1, 0);
const BLUE = color(0, 0, 1);
const GRADIENT: Paint = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: BLUE },
  ],
  spread: 'pad',
};
const fill = (paint: Fill['paint'], more: Partial<Fill> = {}): Fill => ({
  paint,
  visible: true,
  opacity: 1,
  blendMode: 'normal',
  ...more,
});
const FRAME = { x: 10, y: 20, width: 40, height: 30 };

const editor = () =>
  createEditor({ ids: createCounterIdSource('n'), textLayout: createFakeTextLayout() });

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
const make = (target: Editor, command: object) => ok(target, command as Command)[0]!;
const style = (target: Editor, id: string, props: object) =>
  ok(target, { type: 'setStyle', ids: [id], style: props });
/** A rectangle with the fills `fills` (bottom first) and no stroke. */
const rect = (target: Editor, fills: readonly Fill[] = [], more: object = {}) => {
  const id = make(target, { type: 'createRectangle', frame: FRAME });
  style(target, id, { fills, stroke: null, ...more });
  return id;
};
const run = (value: string, more: Partial<TextRun> = {}): TextRun => ({
  text: value,
  family: 'sans-serif',
  size: 16,
  color: GREEN,
  ...more,
});
const text = (target: Editor, runs: readonly TextRun[], more: object = {}) =>
  make(target, { type: 'createText', frame: FRAME, runs, ...more });
const group = (target: Editor, ids: readonly string[], kind = 'group') =>
  make(target, { type: 'groupNodes', ids, kind });
const shadow = (target: Editor, id: string, radius = 4) => {
  ok(target, { type: 'addEffect', ids: [id], kind: 'dropShadow' });
  ok(target, { type: 'setEffect', ids: [id], index: 0, patch: { radius } });
};

function actions(target: Editor, id: string) {
  const { document, activePage } = target.getSnapshot();
  return selectSameActions(document, activePage, [id]);
}
/** The IDs the item of `property` would select for the one selected layer `id`, or null, or 'absent'. */
function same(target: Editor, id: string, property: SameProperty) {
  const action = actions(target, id).find((entry) => entry.property === property);
  return action === undefined ? 'absent' : action.ids;
}

describe('V102-A01 fills (V102-P1)', () => {
  it('matches the visible fills in order, with opacity and blend mode, at any depth', () => {
    const target = editor();
    const a = rect(target, [fill(RED)]);
    const b = rect(target, [fill(RED)]);
    const hiddenFill = rect(target, [fill(BLUE, { visible: false }), fill(RED)]);
    const faint = rect(target, [fill(RED, { opacity: 0.5 })]);
    const blended = rect(target, [fill(RED, { blendMode: 'multiply' })]);
    const two = rect(target, [fill(RED), fill(BLUE)]);
    const other = rect(target, [fill(BLUE)]);
    const deep = rect(target, [fill(RED)]);
    group(target, [group(target, [deep, other])]);
    // The layer list's order: front first.
    expect(same(target, a, 'fill')).toEqual([a, deep, hiddenFill, b]);
    expect(same(target, two, 'fill')).toBeNull();
    // The order of the fills counts.
    const swapped = rect(target, [fill(BLUE), fill(RED)]);
    expect(same(target, two, 'fill')).toBeNull();
    const twoAgain = rect(target, [fill(RED), fill(BLUE)]);
    expect(same(target, two, 'fill')).toEqual([two, twoAgain]);
    expect(same(target, swapped, 'fill')).toBeNull();
    expect(same(target, faint, 'fill')).toBeNull();
    expect(same(target, blended, 'fill')).toBeNull();
  });

  it('compares gradients by value, and has no item without a visible fill', () => {
    const target = editor();
    const a = rect(target, [fill(GRADIENT)]);
    const b = rect(target, [fill({ ...GRADIENT, stops: [...GRADIENT.stops] })]);
    const turned = rect(target, [fill({ ...GRADIENT, transform: [0, 1, -1, 0, 1, 0] })]);
    const radial = rect(target, [fill({ ...GRADIENT, kind: 'radial' })]);
    const repeated = rect(target, [fill({ ...GRADIENT, spread: 'repeat' })]);
    const moved = rect(target, [
      fill({ ...GRADIENT, stops: [GRADIENT.stops[0]!, { offset: 0.5, color: BLUE }] }),
    ]);
    const none = rect(target, []);
    const unseen = rect(target, [fill(RED, { visible: false })]);
    expect(same(target, a, 'fill')).toEqual([a, b]);
    for (const id of [turned, radial, repeated, moved]) {
      expect(same(target, id, 'fill')).toBeNull();
    }
    expect(same(target, none, 'fill')).toBe('absent');
    expect(same(target, unseen, 'fill')).toBe('absent');
    expect(actions(target, none)).toEqual([]);
  });

  it('counts the one colour of a text as a plain fill', () => {
    const target = editor();
    const shape = rect(target, [fill(GREEN)]);
    const plain = text(target, [run('a')]);
    const bold = text(target, [run('a'), run('b', { weight: 700 })]);
    const mixed = text(target, [run('a'), run('b', { color: RED })]);
    expect(same(target, shape, 'fill')).toEqual([shape, bold, plain]);
    expect(same(target, plain, 'fill')).toEqual([plain, bold, shape]);
    expect(same(target, mixed, 'fill')).toBe('absent');
  });
});

const NO_SIDES = { top: 0, right: 0, bottom: 0, left: 0 };
const SAME_SIDES = { top: 4, right: 4, bottom: 4, left: 4 };

describe('V102-A01 strokes and effects (V102-P2, P3)', () => {
  it('matches the widths of the sides that a box draws (V167-S5)', () => {
    const target = editor();
    const stroke = { color: BLUE, width: 4 };
    const plain = rect(target, [], { stroke });
    const even = rect(target, [], { stroke: { ...stroke, width: 1, sides: SAME_SIDES } });
    const bottom = rect(target, [], { stroke: { ...stroke, sides: { ...NO_SIDES, bottom: 4 } } });
    const other = rect(target, [], {
      stroke: { ...stroke, width: 9, sides: { ...NO_SIDES, bottom: 4 } },
    });
    const top = rect(target, [], { stroke: { ...stroke, sides: { ...NO_SIDES, top: 4 } } });
    expect(same(target, plain, 'stroke')).toEqual([plain, even]);
    expect(same(target, bottom, 'stroke')).toEqual([bottom, other]);
    expect(same(target, top, 'stroke')).toBeNull();
  });

  it('matches every stroke by paint, width, position and dashes, not by caps and joins', () => {
    const target = editor();
    const stroke = { color: BLUE, width: 2 };
    const a = rect(target, [], { stroke });
    const b = rect(target, [fill(RED)], { stroke: { ...stroke, cap: 'round', join: 'bevel' } });
    const line = make(target, { type: 'createLine', start: { x: 0, y: 0 }, end: { x: 9, y: 9 } });
    style(target, line, { stroke });
    const wide = rect(target, [], { stroke: { ...stroke, width: 3 } });
    const inner = rect(target, [], { stroke: { ...stroke, align: 'inside' } });
    const dashed = rect(target, [], { stroke: { ...stroke, dash: { pattern: [4, 2], phase: 0 } } });
    const green = rect(target, [], { stroke: { ...stroke, color: GREEN } });
    const twice = rect(target, [], { stroke });
    const full = target.getSnapshot().document.nodes[twice] as { stroke: object };
    style(target, twice, { strokes: [full.stroke, { ...full.stroke, width: 6 }] });
    const outer = rect(target, [], { stroke: { ...stroke, align: 'outside' } });
    const phased = rect(target, [], { stroke: { ...stroke, dash: { pattern: [4, 2], phase: 1 } } });
    const reversed = rect(target, [], { stroke });
    style(target, reversed, { strokes: [{ ...full.stroke, width: 6 }, full.stroke] });
    expect(same(target, a, 'stroke')).toEqual([a, line, b]);
    for (const id of [wide, inner, outer, dashed, phased, green, twice, reversed]) {
      expect(same(target, id, 'stroke')).toBeNull();
    }
    // Equal lists of strokes match.
    const twiceAgain = rect(target, [], { stroke });
    style(target, twiceAgain, { strokes: [full.stroke, { ...full.stroke, width: 6 }] });
    expect(same(target, twice, 'stroke')).toEqual([twice, twiceAgain]);
    expect(same(target, rect(target, [fill(RED)]), 'stroke')).toBe('absent');
  });

  it('matches the visible effects in order', () => {
    const target = editor();
    const a = rect(target, [fill(RED)]);
    const b = text(target, [run('a')]);
    const larger = rect(target, [fill(RED)]);
    const off = rect(target, [fill(RED)]);
    const none = rect(target, [fill(RED)]);
    shadow(target, a);
    shadow(target, b);
    shadow(target, larger, 9);
    shadow(target, off);
    ok(target, { type: 'setEffect', ids: [off], index: 0, patch: { visible: false } });
    expect(same(target, a, 'effect')).toEqual([a, b]);
    expect(same(target, larger, 'effect')).toBeNull();
    expect(same(target, off, 'effect')).toBe('absent');
    expect(same(target, none, 'effect')).toBe('absent');
    // Two effects: their order counts, and a hidden one beside a visible one does not.
    const blur = (id: string, index: number) => {
      ok(target, { type: 'addEffect', ids: [id], kind: 'layerBlur' });
      ok(target, { type: 'setEffect', ids: [id], index, patch: { radius: 2 } });
    };
    const shadowBlur = rect(target, [fill(RED)]);
    shadow(target, shadowBlur);
    blur(shadowBlur, 1);
    const blurShadow = rect(target, [fill(RED)]);
    blur(blurShadow, 0);
    ok(target, { type: 'addEffect', ids: [blurShadow], kind: 'dropShadow' });
    ok(target, { type: 'setEffect', ids: [blurShadow], index: 1, patch: { radius: 4 } });
    expect(same(target, shadowBlur, 'effect')).toBeNull();
    expect(same(target, blurShadow, 'effect')).toBeNull();
    const shadowHiddenBlur = rect(target, [fill(RED)]);
    shadow(target, shadowHiddenBlur);
    blur(shadowHiddenBlur, 1);
    ok(target, { type: 'setEffect', ids: [shadowHiddenBlur], index: 1, patch: { visible: false } });
    expect(same(target, a, 'effect')).toEqual([a, shadowHiddenBlur, b]);
  });
});

describe('V102-A01 texts and instances (V102-P4 to P6)', () => {
  it('matches the fonts of a text, and its text properties when its runs agree', () => {
    const target = editor();
    const a = text(target, [run('a')]);
    const big = text(target, [run('a', { size: 32, color: RED, underline: true })]);
    const bold = text(target, [run('a', { weight: 700 })]);
    const italic = text(target, [run('a', { italic: true })]);
    const serif = text(target, [run('a', { family: 'serif' })]);
    const both = text(target, [run('a', { weight: 700 }), run('b')]);
    const reversed = text(target, [run('a'), run('b', { weight: 700 })]);
    const spaced = text(target, [run('a')], { letterSpacing: 2 });
    const tall = text(target, [run('a')], { lineHeight: 2 });
    const twin = text(target, [run('a', { weight: 400 }), run('b', { color: RED })]);
    expect(same(target, a, 'font')).toEqual([a, twin, tall, spaced, big]);
    expect(same(target, both, 'font')).toEqual([both, reversed]);
    for (const id of [bold, italic, serif]) expect(same(target, id, 'font')).toBeNull();
    expect(same(target, a, 'text')).toEqual([a, twin]);
    for (const id of [big, spaced, tall]) expect(same(target, id, 'text')).toBeNull();
    expect(same(target, both, 'text')).toBe('absent');
    expect(same(target, rect(target, [fill(RED)]), 'font')).toBe('absent');
  });

  it('matches the instances of one component', () => {
    const target = editor();
    const first = make(target, { type: 'createSymbol', ids: [rect(target, [fill(RED)])] });
    const second = make(target, { type: 'createSymbol', ids: [rect(target, [fill(BLUE)])] });
    const a = make(target, { type: 'createInstance', symbol: first });
    const b = make(target, { type: 'createInstance', symbol: first });
    const c = make(target, { type: 'createInstance', symbol: second });
    expect(same(target, a, 'component')).toEqual([a, b]);
    expect(same(target, c, 'component')).toBeNull();
    expect(same(target, first, 'component')).toBe('absent');
  });
});

describe('V102-A02 which layers are taken (V102-S1, S2)', () => {
  it('leaves out hidden and locked layers with their content, and other pages', () => {
    const target = editor();
    const a = rect(target, [fill(RED)]);
    const hidden = rect(target, [fill(RED)]);
    const locked = rect(target, [fill(RED)]);
    const inHidden = rect(target, [fill(RED)]);
    const inLocked = rect(target, [fill(RED)]);
    const hiddenGroup = group(target, [inHidden]);
    const lockedGroup = group(target, [inLocked]);
    const b = rect(target, [fill(RED)]);
    ok(target, { type: 'setLayerState', ids: [hidden, hiddenGroup], visible: false });
    ok(target, { type: 'setLayerState', ids: [locked, lockedGroup], locked: true });
    const first = target.getSnapshot().activePage;
    const page = make(target, { type: 'addPage', name: 'Two' });
    ok(target, { type: 'setActivePage', id: page });
    const far = rect(target, [fill(RED)]);
    expect(same(target, far, 'fill')).toBeNull();
    ok(target, { type: 'setActivePage', id: first });
    expect(same(target, a, 'fill')).toEqual([a, b]);
    // A hidden or locked selected layer still names its matches.
    expect(same(target, locked, 'fill')).toEqual([locked, b, a]);
    expect(same(target, hidden, 'fill')).toEqual([hidden, b, a]);
  });

  it('takes the outer of two matches, and keeps the selected layer', () => {
    const target = editor();
    const inner = rect(target, [fill(RED)]);
    const frame = make(target, { type: 'groupNodes', ids: [inner], kind: 'frame' });
    style(target, frame, { fills: [fill(RED)], stroke: null });
    const beside = rect(target, [fill(RED)]);
    const childOnly = rect(target, [fill(RED)]);
    const plainFrame = make(target, { type: 'groupNodes', ids: [childOnly], kind: 'frame' });
    style(target, plainFrame, { fills: [], stroke: null });
    // From outside: the frame, not the layer inside it.
    expect(same(target, beside, 'fill')).toEqual([beside, childOnly, frame]);
    // From inside: the frame around the selected layer is left out.
    expect(same(target, inner, 'fill')).toEqual([inner, childOnly, beside]);
    // From the frame: its own content is left out.
    expect(same(target, frame, 'fill')).toEqual([frame, childOnly, beside]);
    // The command keeps every ID of an item selected.
    for (const id of [beside, inner, frame]) {
      const ids = same(target, id, 'fill') as readonly string[];
      ok(target, { type: 'setSelection', ids });
      expect(target.getSnapshot().selection).toEqual(ids);
    }
  });

  it('looks through several levels, and into components but not into instances', () => {
    const target = editor();
    const deep = rect(target, [fill(RED)]);
    const middle = group(target, [deep]);
    const frame = make(target, { type: 'groupNodes', ids: [middle], kind: 'frame' });
    style(target, frame, { fills: [fill(RED)], stroke: null });
    const beside = rect(target, [fill(RED)]);
    const part = rect(target, [fill(RED)]);
    const symbol = make(target, { type: 'createSymbol', ids: [part] });
    const instance = make(target, { type: 'createInstance', symbol });
    // The frame two levels above `deep` wins from outside and is left out from inside.
    expect(same(target, beside, 'fill')).toEqual([beside, part, frame]);
    expect(same(target, deep, 'fill')).toEqual([deep, part, beside]);
    expect(same(target, frame, 'fill')).toEqual([frame, part, beside]);
    // The instance shows a red square, but its content is no layer.
    expect(same(target, instance, 'fill')).toBe('absent');
  });

  it('gives nothing for no selection, several layers and an unknown one', () => {
    const target = editor();
    const a = rect(target, [fill(RED)]);
    const b = rect(target, [fill(RED)]);
    const { document, activePage } = target.getSnapshot();
    expect(selectSameActions(document, activePage, [])).toEqual([]);
    expect(selectSameActions(document, activePage, [a, b])).toEqual([]);
    expect(selectSameActions(document, activePage, ['nope'])).toEqual([]);
  });
});

describe('V102-A03 the menus (V102-M1)', () => {
  const sameItems = (target: Editor) =>
    contextMenuItems({ snapshot: target.getSnapshot(), point: { x: 0, y: 0 } })
      .flat()
      .filter((entry) => entry.testId.startsWith('context-select-same-'));

  it('lists one item per property of the one selected layer, after the style items', () => {
    const target = editor();
    const a = rect(target, [fill(RED)], { stroke: { color: BLUE, width: 2 } });
    const b = rect(target, [fill(RED)]);
    ok(target, { type: 'setSelection', ids: [a] });
    const groups = contextMenuItems({ snapshot: target.getSnapshot(), point: { x: 0, y: 0 } });
    // After V-104's "Copy as" group and the style group.
    expect(groups[2]!.map((entry) => entry.testId)).toEqual([
      'context-copy-style',
      'context-paste-style',
      'context-paste-replace',
    ]);
    expect(
      groups[3]!.map(({ testId, label, shortcut, disabled }) => [
        testId,
        label,
        shortcut,
        disabled,
      ]),
    ).toEqual([
      ['context-select-same-fill', 'Select same fill', null, false],
      ['context-select-same-stroke', 'Select same stroke', null, true],
    ]);
    const depth = target.getSnapshot().history.undoDepth;
    expect(groups[3]![1]!.run).toBeNull();
    groups[3]![0]!.run!((command) => target.execute(command));
    expect(target.getSnapshot().selection).toEqual([a, b]);
    expect(target.getSnapshot().history.undoDepth).toBe(depth);
    // Two layers selected: no such items.
    expect(sameItems(target)).toEqual([]);
  });

  it('names all six items, and shows none for a layer without any of the properties', () => {
    const target = editor();
    const label = text(target, [run('a')]);
    shadow(target, label);
    const symbol = make(target, { type: 'createSymbol', ids: [rect(target, [])] });
    const instance = make(target, { type: 'createInstance', symbol });
    const empty = group(target, [rect(target, []), rect(target, [])]);
    ok(target, { type: 'setSelection', ids: [label] });
    expect(sameItems(target).map((entry) => entry.label)).toEqual([
      'Select same fill',
      'Select same effects',
      'Select same font',
      'Select same text properties',
    ]);
    ok(target, { type: 'setSelection', ids: [instance] });
    expect(sameItems(target).map((entry) => entry.label)).toEqual(['Select same component']);
    ok(target, { type: 'setSelection', ids: [empty] });
    expect(sameItems(target)).toEqual([]);
    ok(target, { type: 'setSelection', ids: [] });
    expect(sameItems(target)).toEqual([]);
  });

  it('is in the menu of a layer row too', () => {
    const target = editor();
    const a = rect(target, [fill(RED)]);
    rect(target, [fill(RED)]);
    ok(target, { type: 'setSelection', ids: [a] });
    const ids = layerMenuItems(target.getSnapshot(), () => undefined)
      .flat()
      .map((entry) => entry.testId);
    expect(ids).toContain('context-select-same-fill');
  });
});
