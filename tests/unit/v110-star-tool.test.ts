// V-110 contract (docs/plans/viz-v110-star-tool-contract.md), V110-A01 to A04: the star tool, its
// button in `EditorToolbar`, its command search entry and the arrow keys of the star panel.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createCounterIdSource,
  createEditor,
  starExtension,
  type Editor,
  type EditorOptions,
  type Modifiers,
  type NodeV8,
  type PagePoint,
} from '@vector-studio/editor-core';
import { EditorProvider, EditorToolbar } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type * as StarModule from '../../apps/next-host/src/m8-star-panel.js';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import {
  TOOL_NAMES,
  editorToolbarTools,
  hasStarTool,
} from '../../packages/ui/src/editor-toolbar-model.js';
import { hasIcon } from '../../packages/ui/src/icons.js';
import { BUILT_IN_TOOLS, rowTools, toolbarTools } from '../../packages/ui/src/toolbar-model.js';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../apps/next-host');
const panel = (await import(path.join(app, 'src/m8-star-panel.tsx'))) as typeof StarModule;

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const GREEN = { r: 43 / 255, g: 138 / 255, b: 62 / 255, a: 1 };

function editor(options: EditorOptions = {}): Editor {
  const target = createEditor({
    ids: createCounterIdSource('n'),
    extensions: [starExtension],
    ...options,
  });
  const result = target.execute({ type: 'setTool', tool: 'star' });
  if (!result.ok) throw new Error(result.code);
  return target;
}

function send(
  target: Editor,
  kind: 'pointerdown' | 'pointermove' | 'pointerup',
  point: PagePoint,
  modifiers: Modifiers = none,
) {
  target.execute({ type: 'input', event: { kind, point, modifiers } });
}

function key(target: Editor, kind: 'keydown' | 'keyup', name: string, modifiers = none) {
  target.execute({
    type: 'input',
    event: { kind, key: name, repeat: false, composing: false, modifiers },
  });
}

function drag(target: Editor, from: PagePoint, to: PagePoint, modifiers: Modifiers = none) {
  send(target, 'pointerdown', from, modifiers);
  send(target, 'pointermove', to, modifiers);
  send(target, 'pointerup', to, modifiers);
}

type Star = Extract<NodeV8, { type: 'custom' }>;

function stars(target: Editor): Star[] {
  return Object.values(target.getSnapshot().document.nodes).filter(
    (node): node is Star => node.type === 'custom',
  );
}

describe('V110-A01 the star tool draws a star in the dragged box', () => {
  it('creates one `ext.star` node with the default shape, fill and name, and selects it', () => {
    const target = editor();
    drag(target, { x: 20, y: 30 }, { x: 140, y: 130 });
    const [star, ...rest] = stars(target);
    expect(rest).toEqual([]);
    expect(star).toMatchObject({
      customType: 'ext.star',
      name: 'Star',
      frame: { x: 20, y: 30, width: 120, height: 100 },
      rotation: 0,
      data: { points: 5, innerRatio: 0.5 },
      stroke: null,
      parent: target.getSnapshot().activePage,
    });
    expect(star!.fills).toHaveLength(1);
    const color = star!.fills[0]!.paint as typeof GREEN;
    for (const channel of ['r', 'g', 'b', 'a'] as const) {
      expect(color[channel]).toBeCloseTo(GREEN[channel], 12);
    }
    expect(target.getSnapshot().selection).toEqual([star!.id]);
    // The tool stays, as the other shape tools do without `returnToSelect`.
    expect(target.getSnapshot().tool).toBe('star');
  });

  it('has the fill of a new rectangle', () => {
    const target = editor();
    drag(target, { x: 0, y: 0 }, { x: 50, y: 50 });
    const made = target.execute({
      type: 'createRectangle',
      frame: { x: 0, y: 0, width: 5, height: 5 },
    });
    if (!made.ok) throw new Error(made.code);
    const rectangle = target.getSnapshot().document.nodes[made.ids[0]!] as Star;
    expect(stars(target)[0]!.fills.map((fill) => fill.paint)).toEqual(
      rectangle.fills.map((fill) => fill.paint),
    );
  });

  it('is one undo step, and a redo brings it back', () => {
    const target = editor();
    send(target, 'pointerdown', { x: 0, y: 0 });
    for (let x = 10; x <= 100; x += 10) send(target, 'pointermove', { x, y: x });
    send(target, 'pointerup', { x: 100, y: 100 });
    expect(target.getSnapshot().history.undoDepth).toBe(1);
    target.execute({ type: 'undo' });
    expect(stars(target)).toEqual([]);
    target.execute({ type: 'redo' });
    expect(stars(target)[0]!.frame).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  });

  it('draws toward any side of the press', () => {
    const target = editor();
    drag(target, { x: 100, y: 100 }, { x: 40, y: 20 });
    expect(stars(target)[0]!.frame).toEqual({ x: 40, y: 20, width: 60, height: 80 });
  });

  it('makes nothing from a click, and records no step', () => {
    const target = editor();
    drag(target, { x: 10, y: 10 }, { x: 10, y: 10 });
    expect(stars(target)).toEqual([]);
    expect(target.getSnapshot().history.undoDepth).toBe(0);
  });

  it('drops the star on Escape', () => {
    const target = editor();
    send(target, 'pointerdown', { x: 0, y: 0 });
    send(target, 'pointermove', { x: 80, y: 80 });
    expect(stars(target)).toHaveLength(1);
    key(target, 'keydown', 'Escape');
    send(target, 'pointerup', { x: 80, y: 80 });
    expect(stars(target)).toEqual([]);
    expect(target.getSnapshot().history.undoDepth).toBe(0);
  });

  it('squares the box with Shift and centres it on the press with Alt, also when pressed late', () => {
    const shift = { ...none, shift: true };
    const alt = { ...none, alt: true };
    const target = editor();
    drag(target, { x: 0, y: 0 }, { x: 100, y: 40 }, shift);
    expect(stars(target)[0]!.frame).toEqual({ x: 0, y: 0, width: 100, height: 100 });

    const centred = editor();
    send(centred, 'pointerdown', { x: 100, y: 100 });
    send(centred, 'pointermove', { x: 130, y: 120 });
    expect(stars(centred)[0]!.frame).toEqual({ x: 100, y: 100, width: 30, height: 20 });
    key(centred, 'keydown', 'Alt', alt);
    expect(stars(centred)[0]!.frame).toEqual({ x: 70, y: 80, width: 60, height: 40 });
    key(centred, 'keyup', 'Alt', none);
    expect(stars(centred)[0]!.frame).toEqual({ x: 100, y: 100, width: 30, height: 20 });
    key(centred, 'keydown', 'Shift', shift);
    expect(stars(centred)[0]!.frame).toEqual({ x: 100, y: 100, width: 30, height: 30 });
    key(centred, 'keyup', 'Shift', none);
    send(centred, 'pointerup', { x: 130, y: 120 });
    expect(stars(centred)[0]!.frame).toEqual({ x: 100, y: 100, width: 30, height: 20 });
    expect(centred.getSnapshot().history.undoDepth).toBe(1);
  });

  it('snaps the dragged corner to another layer', () => {
    const target = editor();
    target.execute({ type: 'createRectangle', frame: { x: 200, y: 0, width: 50, height: 50 } });
    drag(target, { x: 0, y: 0 }, { x: 198, y: 80 });
    expect(stars(target)[0]!.frame).toEqual({ x: 0, y: 0, width: 200, height: 80 });
  });

  it('goes into the frame under the press with adoptIntoFrames, in the frame axes', () => {
    const target = editor({ adoptIntoFrames: true });
    const frame = target.execute({
      type: 'createFrame',
      frame: { x: 100, y: 100, width: 400, height: 400 },
    });
    if (!frame.ok) throw new Error(frame.code);
    drag(target, { x: 150, y: 160 }, { x: 250, y: 300 });
    expect(stars(target)[0]).toMatchObject({
      parent: frame.ids[0],
      frame: { x: 50, y: 60, width: 100, height: 140 },
    });
    expect(target.getSnapshot().history.undoDepth).toBe(2);
  });

  it('hands over to the select tool with returnToSelect', () => {
    const target = editor({ returnToSelect: true });
    drag(target, { x: 0, y: 0 }, { x: 50, y: 50 });
    expect(target.getSnapshot().tool).toBe('select');
    expect(target.getSnapshot().selection).toEqual([stars(target)[0]!.id]);
  });

  it('draws a star whose points and inner ratio the panel command changes', () => {
    const target = editor();
    drag(target, { x: 0, y: 0 }, { x: 100, y: 100 });
    const { id, data } = stars(target)[0]!;
    const edit = panel.starFieldEdit(id, data as StarModule.StarData, 'points', '8');
    expect(target.execute(edit.command!)).toMatchObject({ ok: true });
    expect(stars(target)[0]!.data).toEqual({ points: 8, innerRatio: 0.5 });
  });
});

describe('V110-A02 the tool exists with the star node type only', () => {
  it('is unknown to an editor without the extension', () => {
    const target = createEditor({ ids: createCounterIdSource('n') });
    expect(target.execute({ type: 'setTool', tool: 'star' })).toMatchObject({
      ok: false,
      code: 'editor.unknown-tool',
    });
    expect(target.getSnapshot().tool).toBe('select');
    expect(
      target.execute({ type: 'runAction', action: 'setTool', args: { tool: 'star' } }),
    ).toMatchObject({ ok: false });
  });

  it('has no default chord, and a host can bind one', () => {
    const plain = editor();
    expect(
      plain
        .query({ type: 'keymap' })
        .filter(
          ({ action, args }) => action === 'setTool' && (args as { tool: string }).tool === 'star',
        ),
    ).toEqual([]);
    const target = createEditor({
      ids: createCounterIdSource('n'),
      extensions: [starExtension],
      keymap: [{ chord: 'Shift+S', action: 'setTool', args: { tool: 'star' } }],
    });
    key(target, 'keydown', 'S', { ...none, shift: true });
    expect(target.getSnapshot().tool).toBe('star');
  });

  it('keeps the name `star` from an extension, with or without the node type', () => {
    const own = { id: 'star', input: () => false, reset: () => undefined };
    expect(() => createEditor({ extensions: [{ id: 'star', tools: [own] }] })).toThrow(
      /cannot register tool star/u,
    );
  });

  it('adds nothing to the extension summary', () => {
    expect(editor().query({ type: 'extensions' })).toEqual([
      {
        id: 'ext.star',
        nodeTypes: ['ext.star'],
        commands: ['ext.star.create'],
        tools: [],
        bindings: [],
      },
    ]);
  });
});

describe('V110-A03 the toolbar button and the command search entry', () => {
  const withStar = editor().query({ type: 'extensions' });

  it('puts Star after Polygon in EditorToolbar, and leaves the M8 row as it was', () => {
    expect(hasStarTool(withStar)).toBe(true);
    expect(hasStarTool([])).toBe(false);
    expect(editorToolbarTools(withStar)).toEqual([
      'select',
      'scale',
      'hand',
      'rectangle',
      'ellipse',
      'polygon',
      'star',
      'line',
      'frame',
      'section',
      'path',
      'pencil',
      'text',
      'eyedropper',
    ]);
    expect(editorToolbarTools([])).toEqual(BUILT_IN_TOOLS);
    expect(BUILT_IN_TOOLS).not.toContain('star');
    expect(toolbarTools(withStar)).toEqual(BUILT_IN_TOOLS);
    expect(rowTools(withStar)).not.toContain('star');
    expect(TOOL_NAMES.star).toBe('Star');
    expect(hasIcon('star')).toBe(true);
  });

  it('keeps an extension tool after the built-in ones', () => {
    const extensions = [
      { id: 'acme', nodeTypes: [], commands: [], tools: ['acme.tool'], bindings: [] },
      ...withStar,
    ];
    expect(editorToolbarTools(extensions).slice(5, 7)).toEqual(['polygon', 'star']);
    expect(editorToolbarTools(extensions).at(-1)).toBe('acme.tool');
  });

  const markup = (target: Editor) =>
    renderToString(createElement(EditorProvider, { editor: target }, createElement(EditorToolbar)));
  const starButton = (html: string) =>
    /<button[^>]*data-testid="tool-star"[^>]*>/u.exec(html)?.[0] ?? '';

  it('renders the button, pressed while the tool is active, with the extension only', () => {
    const target = editor();
    expect(starButton(markup(target))).toContain('aria-pressed="true"');
    expect(starButton(markup(target))).toContain('Star');
    target.execute({ type: 'setTool', tool: 'select' });
    expect(starButton(markup(target))).toContain('aria-pressed="false"');
    const html = markup(target);
    expect(html.indexOf('data-testid="tool-polygon"')).toBeLessThan(
      html.indexOf('data-testid="tool-star"'),
    );
    expect(html.indexOf('data-testid="tool-star"')).toBeLessThan(
      html.indexOf('data-testid="tool-line"'),
    );
    expect(starButton(markup(createEditor({ ids: createCounterIdSource('n') })))).toBe('');
  });

  it('lists Star among the tools of the command search, and runs it', () => {
    const target = editor();
    target.execute({ type: 'setTool', tool: 'select' });
    const entries = commandEntries(target.getSnapshot());
    const entry = entries.find(({ id }) => id === 'setTool-star')!;
    expect(entry).toMatchObject({ label: 'Star', group: 'Tools', shortcut: null, disabled: false });
    expect(entries.findIndex(({ id }) => id === 'setTool-star')).toBe(
      entries.findIndex(({ id }) => id === 'setTool-polygon') + 1,
    );
    entry.run((command) => target.execute(command));
    expect(target.getSnapshot().tool).toBe('star');
    const without = commandEntries(target.getSnapshot(), true, true, [], false);
    expect(without.some(({ id }) => id === 'setTool-star')).toBe(false);
    expect(without).toHaveLength(entries.length - 1);
  });
});

describe('V110-A04 the arrow keys of the star panel', () => {
  const data = { points: 5, innerRatio: 0.5 };
  it.each<[StarModule.StarField, string, string, boolean, string | null]>([
    ['points', '5', 'ArrowUp', false, '6'],
    ['points', '5', 'ArrowDown', false, '4'],
    ['points', '5', 'ArrowUp', true, '15'],
    ['points', '3', 'ArrowDown', false, '3'],
    ['points', '30', 'ArrowUp', true, '32'],
    ['points', '7.4', 'ArrowUp', false, '8'],
    ['points', 'abc', 'ArrowUp', false, '6'],
    ['points', '', 'ArrowDown', false, '4'],
    ['points', '5', 'Enter', false, null],
    // V-114: the inner ratio is in percent.
    ['innerRatio', '50', 'ArrowUp', false, '51'],
    ['innerRatio', '50', 'ArrowDown', false, '49'],
    ['innerRatio', '50', 'ArrowUp', true, '60'],
    ['innerRatio', '95', 'ArrowUp', true, '99'],
    ['innerRatio', '1', 'ArrowDown', false, '1'],
    ['innerRatio', '38.2', 'ArrowUp', false, '39.2'],
    ['innerRatio', '700', 'ArrowDown', false, '99'],
    ['innerRatio', '25*2', 'ArrowUp', false, '51'],
    ['innerRatio', 'abc', 'ArrowUp', false, '51'],
    // The range's end never moves a value against the arrow.
    ['innerRatio', '99.5', 'ArrowUp', false, null],
    ['innerRatio', '0.5', 'ArrowDown', false, null],
    ['innerRatio', '99.5', 'ArrowDown', false, '98.5'],
    ['points', '40', 'ArrowUp', false, null],
    ['points', '40', 'ArrowDown', false, '32'],
  ])('%s "%s" %s shift %s gives %s', (field, text, name, shift, expected) => {
    expect(panel.starFieldStep(data, field, text, name, shift)).toBe(expected);
  });

  it('gives text the star accepts', () => {
    for (const field of ['points', 'innerRatio'] as const) {
      for (const name of ['ArrowUp', 'ArrowDown']) {
        let text = String(panel.starFieldValue(data, field));
        for (let i = 0; i < 120; i += 1) {
          text = panel.starFieldStep(data, field, text, name, i % 7 === 0) ?? text;
          expect(panel.starFieldEdit('n1', data, field, text).invalid).toBe(false);
        }
      }
    }
  });
});
