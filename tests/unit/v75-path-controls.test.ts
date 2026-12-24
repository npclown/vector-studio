import {
  createCounterIdSource,
  createEditor,
  type Command,
  type CommandResult,
  type Editor,
  type EditorOptions,
} from '@vector-studio/editor-core';
import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { contextMenuItems } from '../../packages/ui/src/context-menu-model.js';
import { outlineNotice, pathActions, SIMPLIFY_NOTE } from '../../packages/ui/src/path-model.js';
import { refusalText } from '../../packages/ui/src/property-model.js';

// V-75 (docs/plans/viz-v75-outline-simplify-contract.md), V75-A07: the two actions, the context
// menu group and the property panel's "Path" section.

const red = { r: 1, g: 0, b: 0, a: 1 };
const none = { shift: false, alt: false, meta: false, ctrl: false };
const chord = { ...none, ctrl: true, alt: true };
const consumed = { ok: true, ids: [], consumed: true };
const stroke = {
  color: red,
  width: 4,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
} as const;

const editor = (options: Partial<EditorOptions> = {}): Editor =>
  createEditor({ ids: createCounterIdSource('n'), platform: 'other', ...options });

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

const doc = (target: Editor) => target.getSnapshot().document;
const depth = (target: Editor) => target.getSnapshot().history.undoDepth;
const select = (target: Editor, ...ids: string[]) => ok(target, { type: 'setSelection', ids });
const press = (target: Editor, key: string, extra: object = {}) =>
  target.execute({ type: 'input', event: { kind: 'keydown', key, modifiers: chord, ...extra } });

const rect = (target: Editor, stroked: boolean): string =>
  ok(target, {
    type: 'createRectangle',
    frame: { x: 0, y: 0, width: 40, height: 20 },
    fill: null,
    stroke: stroked ? stroke : null,
  })[0]!;

/** A line of `count` points that wave by 0.4 up and down, without a stroke. */
const wave = (target: Editor, count = 9): string =>
  ok(target, {
    type: 'createPath',
    verbs: Array.from({ length: count }, (_, i) => (i === 0 ? 'move' : 'line')),
    points: Array.from({ length: count }, (_, i) => [i * 10, i % 2 === 0 ? 0 : 0.4]).flat(),
    fill: red,
    stroke: null,
  })[0]!;

const pointsOf = (target: Editor, id: string) => pathActions(doc(target), [id], [], 1).points;

describe('V75-A07 shortcuts', () => {
  it('Ctrl+Alt+O outlines the selection, also on a Korean layout', () => {
    for (const [key, extra] of [
      ['o', {}],
      ['ㅐ', { code: 'KeyO' }],
    ] as const) {
      const target = editor();
      const id = rect(target, true);
      select(target, id);
      const steps = depth(target);
      expect(press(target, key, extra)).toMatchObject({ ok: true, consumed: true });
      expect(depth(target)).toBe(steps + 1);
      const [outline] = target.getSnapshot().selection;
      expect(doc(target).nodes[outline!]).toMatchObject({ type: 'path', stroke: null });
    }
  });

  it('is consumed without a change on an empty selection and on a key repeat', () => {
    const target = editor();
    const id = rect(target, true);
    const before = doc(target);
    select(target);
    expect(press(target, 'o')).toEqual(consumed);
    select(target, id);
    expect(press(target, 'o', { repeat: true })).toEqual(consumed);
    expect(doc(target)).toBe(before);
  });

  it('leaves simplify unbound, and takes a binding of one screen pixel', () => {
    expect(
      editor()
        .query({ type: 'keymap' })
        .some((binding) => binding.action === 'simplify'),
    ).toBe(false);
    const target = editor({ keymap: [{ chord: 'Mod+Alt+J', action: 'simplify' }] });
    const id = wave(target);
    const before = doc(target);
    expect(press(target, 'j')).toEqual(consumed);
    select(target, id);
    expect(press(target, 'j', { repeat: true })).toEqual(consumed);
    // A pixel is 0.1 at zoom 10, less than the wave, and 1 at zoom 1.
    ok(target, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 10 } });
    expect(press(target, 'j')).toMatchObject({ ok: true, consumed: true });
    expect(doc(target)).toBe(before);
    ok(target, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 1 } });
    press(target, 'j');
    expect(pointsOf(target, id)).toBe(2);
    expect(target.getSnapshot().selection).toEqual([id]);
  });
});

describe('V75-A07 menu', () => {
  const group = (target: Editor) => {
    const menu = contextMenuItems({ snapshot: target.getSnapshot(), point: { x: 0, y: 0 } });
    const flip = menu.findIndex((items) => items[0]!.testId === 'context-flip-horizontal');
    return menu[flip + 1]!;
  };
  const rows = (target: Editor) =>
    group(target).map(({ testId, label, shortcut }) => [testId, label, shortcut]);
  const outline = ['context-outline-stroke', 'Outline stroke', 'Ctrl+Alt+O'];
  const simplify = ['context-simplify', 'Simplify path', null];

  it('shows each item only for a layer it takes, at any depth, after the flip items', () => {
    const target = editor();
    const plain = rect(target, false);
    const stroked = rect(target, true);
    const path = wave(target);
    select(target, plain);
    expect(group(target)[0]!.testId).toBe('context-group');
    select(target, stroked);
    expect(rows(target)).toEqual([outline]);
    select(target, path);
    expect(rows(target)).toEqual([simplify]);
    const [parent] = ok(target, {
      type: 'groupNodes',
      ids: [plain, stroked, path],
      kind: 'group',
    });
    select(target, parent!);
    expect(rows(target)).toEqual([outline, simplify]);
  });

  it('runs the two commands on the selection', () => {
    const target = editor();
    ok(target, { type: 'setViewport', camera: { position: { x: 0, y: 0 }, zoom: 4 } });
    const ids = [rect(target, true), wave(target)];
    select(target, ...ids);
    const sent: Command[] = [];
    for (const item of group(target)) {
      item.run!((command) => {
        sent.push(command);
        return consumed as CommandResult;
      });
    }
    expect(sent).toEqual([
      { type: 'outlineStrokes', ids },
      { type: 'simplifyPaths', ids, tolerance: 0.25 },
    ]);
  });
});

describe('V75-A07 panel', () => {
  const html = (target: Editor) =>
    renderToString(createElement(EditorProvider, { editor: target }, createElement(PropertyPanel)));

  it('shows the section, its buttons and the point count for what the selection holds', () => {
    const target = editor();
    const [plain, stroked, path] = [rect(target, false), rect(target, true), wave(target)];
    const shown = (...ids: string[]) => {
      select(target, ...ids);
      const text = html(target);
      return ['path-outline', 'path-simplify', 'path-points'].map((id) =>
        text.includes(`data-testid="${id}"`),
      );
    };
    expect(shown(plain)).toEqual([false, false, false]);
    expect(shown(stroked)).toEqual([true, false, false]);
    expect(html(target)).toContain('title="Outline stroke (Ctrl+Alt+O)"');
    expect(shown(path)).toEqual([false, true, true]);
    expect(html(target)).toContain('>9 points<');
    expect(html(target)).not.toContain('path-note');
    expect(SIMPLIFY_NOTE).toBe('No points to remove at this zoom');
  });

  it('counts the points as path editing shows them, over every selected path', () => {
    const target = editor();
    // The closing point of the first path is its first point again; the second has none.
    const [again, closed] = [
      [0, 0, 10, 0, 10, 10, 0, 0],
      [0, 0, 10, 0, 10, 10],
    ].map(
      (points) =>
        ok(target, {
          type: 'createPath',
          verbs: [
            'move',
            ...points.slice(2).flatMap((_, i) => (i % 2 ? [] : (['line'] as const))),
            'close',
          ],
          points,
          fill: red,
          stroke: null,
        })[0]!,
    );
    expect(pointsOf(target, again!)).toBe(3);
    expect(pointsOf(target, closed!)).toBe(3);
    expect(pathActions(doc(target), [again!, closed!], [], 1).points).toBe(6);
  });

  it('names a refusal in words', () => {
    const target = editor();
    const result = target.execute({ type: 'outlineStrokes', ids: [rect(target, false)] });
    expect(result).toMatchObject({ ok: false, code: 'editor.no-stroke' });
    expect(refusalText(result)).toBe('This layer has no stroke to outline');
    const other = (code: string) => outlineNotice({ ok: false, code } as CommandResult);
    expect(other('editor.outline-too-large')).toBe('This stroke is too complex to outline');
    expect(other('editor.outline-failed')).toBe(
      'This stroke could not be outlined, so nothing changed',
    );
    expect(other('editor.unknown-node')).toBeNull();
    expect(outlineNotice(consumed as CommandResult)).toBeNull();
  });
});
