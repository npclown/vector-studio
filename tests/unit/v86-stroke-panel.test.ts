import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
  type NodeV8,
  type Stroke,
} from '@vector-studio/editor-core';
import { MAX_STROKES } from '@vector-studio/model';
import { EditorProvider, PropertyPanel, setInstanceFocus } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SHAPE_STROKE } from '../../packages/editor-core/src/edits.js';
import { pathActions } from '../../packages/ui/src/path-model.js';
import {
  addStrokeCommand,
  moveStrokeCommand,
  PANEL_DEFAULT_STROKE,
  PANEL_MAX_STROKES,
  removeStrokeCommand,
  replaceStrokesCommand,
  setStrokeCommand,
  strokesOf,
  strokeView,
} from '../../packages/ui/src/stroke-model.js';

// V-86 contract (docs/plans/viz-v86-multiple-strokes-contract.md), section 5: the panel's list.

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const S = (color: Stroke['color'], width: number): Stroke => ({
  color,
  width,
  cap: 'butt',
  join: 'round',
  miterLimit: 4,
  dash: null,
});
const editor = () => createEditor({ ids: createCounterIdSource('n') });
function ok(target: Editor, command: Command): string {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids[0] ?? '';
}
const nodesOf = (target: Editor, ids: readonly string[]): NodeV8[] =>
  ids.map((id) => target.getSnapshot().document.nodes[id]!);
function rect(target: Editor, strokes: readonly Stroke[]): string {
  const frame = { x: 0, y: 0, width: 20, height: 20 };
  const id = ok(target, { type: 'createRectangle', frame });
  ok(target, { type: 'setStyle', ids: [id], style: { strokes } });
  return id;
}
function panel(target: Editor, ids: readonly string[]): string {
  ok(target, { type: 'setSelection', ids });
  return renderToString(
    createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)),
  );
}
const labels = (html: string) =>
  [...html.matchAll(/aria-label="([^"]*)"/gu)].map((match) => match[1]!);

it('V86-U1 agrees with the editor on the limit and the default', () => {
  expect(PANEL_MAX_STROKES).toBe(MAX_STROKES);
  expect(PANEL_DEFAULT_STROKE).toEqual(DEFAULT_SHAPE_STROKE);
});

describe('V86-U1 the view', () => {
  it('is one row up to one stroke each, a list when equal, else mixed', () => {
    const target = editor();
    const view = (...lists: Stroke[][]) =>
      strokeView(
        nodesOf(
          target,
          lists.map((list) => rect(target, list)),
        ),
      );
    const [a, b] = [S(RED, 4), S(BLUE, 2)];
    expect(view([], [a], [b])).toEqual({ state: 'single' });
    expect(view([a, b], [a, b])).toEqual({ state: 'list', strokes: [a, b] });
    expect(view([a, b], [a])).toEqual({ state: 'mixed' });
    expect(view([a, b], [])).toEqual({ state: 'mixed' });
    expect(view([a, b], [b, a])).toEqual({ state: 'mixed' });
  });

  it('sends commands that count from the bottom', () => {
    const target = editor();
    const id = rect(target, [S(RED, 4), S(BLUE, 2)]);
    const nodes = nodesOf(target, [id]);
    const widths = () => strokesOf(nodesOf(target, [id])[0]!).map(({ width }) => width);
    ok(target, addStrokeCommand(nodes));
    expect(widths()).toEqual([4, 2, 1]);
    // Down from the top row.
    ok(target, moveStrokeCommand(nodes, 3, 0, 'down')!);
    expect(widths()).toEqual([4, 1, 2]);
    expect(moveStrokeCommand(nodes, 3, 0, 'up')).toBeNull();
    expect(moveStrokeCommand(nodes, 3, 2, 'down')).toBeNull();
    ok(target, setStrokeCommand(nodes, 1, { width: 8 }));
    ok(target, removeStrokeCommand(nodes, 0));
    expect(widths()).toEqual([8, 2]);
    ok(target, replaceStrokesCommand(nodes));
    expect(strokesOf(nodesOf(target, [id])[0]!)).toEqual([PANEL_DEFAULT_STROKE]);
  });
});

describe('V86-U1 the section', () => {
  it('keeps the checkbox and fields of one stroke and offers another', () => {
    const target = editor();
    const names = labels(panel(target, [rect(target, [S(RED, 4)])]));
    for (const name of ['Stroke', 'Add stroke', 'Stroke width', 'Miter limit', 'Dash pattern']) {
      expect(names).toContain(name);
    }
    expect(names).not.toContain('Remove stroke');
    const bare = labels(panel(target, [rect(target, [])]));
    expect(bare).toContain('Add stroke');
    expect(bare).not.toContain('Stroke width');
  });

  it('lists several strokes top first, the bindings on the bottom one', () => {
    const target = editor();
    const html = panel(target, [rect(target, [S(RED, 4), S(BLUE, 2), S(RED, 1)])]);
    const names = labels(html);
    for (const name of [
      'Move stroke up',
      'Move stroke 3 down',
      'Remove stroke 2',
      'Stroke 2 width',
      'Stroke 2 position',
      'Stroke 3 miter limit',
      'Stroke 3 dash pattern',
      'Stroke 3 width variable',
    ]) {
      expect(names, name).toContain(name);
    }
    expect(names).not.toContain('Stroke width variable');
    expect(names).not.toContain('Stroke 2 width variable');
    const shown = (name: string) =>
      new RegExp(`<input[^>]*aria-label="${name}"[^>]*>`, 'u').exec(html)![0];
    expect(shown('Stroke width')).toContain('value="1"');
    expect(shown('Stroke 3 width')).toContain('value="4"');
    expect(new Set(names.filter((name) => name.includes('troke'))).size).toBe(
      names.filter((name) => name.includes('troke')).length,
    );
  });

  it('says Mixed when the layers differ', () => {
    const target = editor();
    const html = panel(target, [rect(target, [S(RED, 4), S(BLUE, 2)]), rect(target, [])]);
    expect(html).toContain('data-testid="stroke-mixed"');
    expect(labels(html)).not.toContain('Stroke width');
  });
});

it('V86-U2 replaces a layer’s stroke colour by a note when it has several', () => {
  const target = editor();
  const id = rect(target, [S(RED, 4), S(BLUE, 2)]);
  const symbol = ok(target, { type: 'createSymbol', ids: [id] });
  const instance = ok(target, { type: 'createInstance', symbol });
  ok(target, { type: 'setSelection', ids: [instance] });
  setInstanceFocus(target, instance, id);
  const html = renderToString(
    createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)),
  );
  expect(html).toContain('Multiple strokes');
  expect(labels(html)).not.toContain('Layer stroke colour');
});

it('V86-E5 offers Outline stroke when any stroke has a width', () => {
  const target = editor();
  const both = [S(RED, 0), S(BLUE, 2)];
  const id = rect(target, both);
  expect(pathActions(target.getSnapshot().document, [id], [], 1).outline).not.toBeNull();
  const none = rect(target, [S(RED, 0), S(BLUE, 0)]);
  expect(pathActions(target.getSnapshot().document, [none], [], 1).outline).toBeNull();
});
