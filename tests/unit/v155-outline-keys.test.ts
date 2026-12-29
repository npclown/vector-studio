import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { EditorProvider } from '@vector-studio/ui';
import { describe, expect, it } from 'vitest';
import {
  createEditor,
  type Editor,
  type EditorEvent,
} from '../../packages/editor-core/src/index.js';
import {
  isLight,
  outlineColour,
  pageBackground,
  tracePath,
  type PathTarget,
} from '../../apps/next-host/src/v155-outline-model';
import {
  PIXEL_GRID_MIN_ZOOM,
  canvasGridStep,
  pixelGridPath,
} from '../../apps/next-host/src/v38-rulers-model';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import { ZoomMenuItems } from '../../packages/ui/src/editor-toolbar.js';
import { chordLabel } from '../../packages/ui/src/editor-toolbar-model.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { ok, outlineEditor } from '../support/v155-random-documents.js';
import { documentWith, rect, run, text } from '../support/v153-colours.js';

// V-155 contract (docs/plans/viz-v155-outline-view-pixel-grid-contract.md), unit U2: the actions,
// keys, names and menu items (V155-A01, A06), the outline canvas's pure parts (H2) and the pixel
// grid's lines (V155-A07).

const DOCUMENT = documentWith({ r: rect(), t: text([run('ab', { r: 1, g: 0, b: 0, a: 1 })]) }, {});
const flags = (editor: Editor) => {
  const { outlineView, pixelGridVisible } = editor.getSnapshot();
  return [outlineView, pixelGridVisible];
};

const press = (editor: Editor, key: string, code: string, more: object = {}) =>
  editor.execute({
    type: 'input',
    event: {
      kind: 'keydown',
      key,
      code,
      modifiers: { shift: true, alt: false, meta: false, ctrl: false },
      ...more,
    },
  } as never);

const ACTIONS = [
  {
    action: 'toggleOutlineView',
    on: [true, true],
    label: 'Show or hide outlines',
    shortcut: 'Shift+O',
    keys: [
      ['O', 'KeyO'],
      ['ㅒ', 'KeyO'],
      ['Process', 'KeyO'],
    ],
  },
  {
    action: 'togglePixelGrid',
    on: [false, false],
    label: 'Show or hide the pixel grid',
    shortcut: "Shift+'",
    keys: [
      ['"', 'Quote'],
      ['Process', 'Quote'],
    ],
  },
] as const;

describe.each(ACTIONS)('V155-A01 $action', ({ action, on, label, shortcut, keys }) => {
  it.each(['other', 'mac'] as const)('runs by its default chords on %s', (platform) => {
    for (const [key, code] of keys) {
      const editor = createEditor({ document: DOCUMENT, platform });
      const { document, revision } = editor.getSnapshot();
      const seen: EditorEvent[] = [];
      editor.subscribe((event) => seen.push(event));
      expect(press(editor, key, code)).toEqual({ ok: true, ids: [], consumed: true });
      expect(flags(editor)).toEqual(on);
      // A held key does not flicker.
      expect(press(editor, key, code, { repeat: true })).toMatchObject({ consumed: true });
      expect(flags(editor)).toEqual(on);
      expect(seen).toHaveLength(1);
      press(editor, key, code);
      expect(flags(editor)).toEqual([false, true]);
      expect(editor.getSnapshot()).toMatchObject({ document, revision });
    }
  });

  it('runs by runAction, and not in text edit mode by its key', () => {
    const editor = outlineEditor(DOCUMENT);
    ok(editor, { type: 'runAction', action });
    expect(flags(editor)).toEqual(on);
    ok(editor, { type: 'runAction', action });
    ok(editor, { type: 'enterTextEdit', id: 't' });
    press(editor, keys[0][0], keys[0][1]);
    expect(flags(editor)).toEqual([false, true]);
  });

  it('has a name in the shortcut list and the command search', () => {
    const editor = outlineEditor(DOCUMENT);
    const { keymap } = editor.getSnapshot();
    const view = shortcutGroups(keymap).find(({ title }) => title === 'View')!;
    expect(view.rows).toContainEqual({ label, chords: [shortcut] });
    expect(editor.getSnapshot().selection).toEqual([]);
    const entry = commandEntries(editor.getSnapshot()).find(({ id }) => id === action)!;
    expect(entry).toMatchObject({ label, group: 'View', shortcut, disabled: false });
    entry.run((command) => editor.execute(command));
    expect(flags(editor)).toEqual(on);
  });
});

it('V155-C3: the quote key reads as its character', () => {
  expect(chordLabel('Shift+Quote')).toBe("Shift+'");
  expect(chordLabel('Shift+"')).toBe("Shift+'");
});

describe('V155-A06 the zoom menu', () => {
  const markup = (editor: Editor, view: boolean) =>
    renderToString(
      createElement(
        EditorProvider,
        { editor },
        createElement(ZoomMenuItems, { view, onPick: () => {} }),
      ),
    );

  it('ends with the two checked items only with `view`', () => {
    const editor = outlineEditor(DOCUMENT);
    const plain = markup(editor, false);
    expect(plain.match(/role="menuitem"/gu)).toHaveLength(5);
    expect(plain).not.toMatch(/menuitemcheckbox|view-|separator/u);
    const full = markup(editor, true);
    expect(full.match(/role="menuitem"/gu)).toHaveLength(5);
    expect(full.lastIndexOf('role="menuitem"')).toBeLessThan(full.indexOf('menuitemcheckbox'));
    const states = () =>
      [...markup(editor, true).matchAll(/aria-checked="(\w+)"[^>]*data-testid="([\w-]+)"/gu)].map(
        ([, checked, id]) => `${id} ${checked}`,
      );
    expect(states()).toEqual(['view-outlines false', 'view-pixel-grid true']);
    ok(editor, { type: 'setOutlineView', enabled: true });
    ok(editor, { type: 'setPixelGridVisible', visible: false });
    expect(states()).toEqual(['view-outlines true', 'view-pixel-grid false']);
    expect(full).toContain('Shift+O');
    expect(full).toContain('Shift+&#x27;');
  });
});

describe('V155-H2 the outlines', () => {
  const grey = (value: number) => ({ r: value, g: value, b: value, a: 1 });

  it('takes dark lines on a light background and light ones on a dark one', () => {
    expect([grey(1), grey(0.5), grey(0.49), grey(0)].map(outlineColour)).toEqual([
      '#1e1e1e',
      '#1e1e1e',
      '#e6e6e6',
      '#e6e6e6',
    ]);
    expect(isLight({ r: 0, g: 1, b: 0, a: 1 })).toBe(true);
    expect(isLight({ r: 1, g: 0, b: 1, a: 1 })).toBe(false);
  });

  it("reads the page's background, black without one", () => {
    const editor = outlineEditor(DOCUMENT);
    const page = editor.getSnapshot().activePage;
    const read = () => pageBackground(editor.getSnapshot().document, page);
    expect(read()).toEqual(grey(0));
    ok(editor, { type: 'setPageCanvas', page, background: grey(1) });
    expect(read()).toEqual(grey(1));
  });

  it('traces a path under a transform, and none that lies outside the canvas', () => {
    const calls: unknown[][] = [];
    const target = Object.fromEntries(
      ['moveTo', 'lineTo', 'bezierCurveTo', 'closePath'].map((name) => [
        name,
        (...args: number[]) => calls.push([name, ...args]),
      ]),
    ) as unknown as PathTarget;
    const geometry = {
      kind: 'path',
      verbs: ['move', 'line', 'cubic', 'close'],
      points: [0, 0, 10, 0, 10, 5, 5, 10, 0, 10],
      fillRule: 'nonzero',
    } as const;
    // Turned by a quarter, doubled and moved: (x, y) to (100 - 2y, 50 + 2x).
    expect(tracePath(target, geometry, [0, 2, -2, 0, 100, 50], 200, 200, 2)).toBe(true);
    expect(calls).toEqual([
      ['moveTo', 100, 50],
      ['lineTo', 100, 70],
      ['bezierCurveTo', 90, 70, 80, 60, 80, 50],
      ['closePath'],
    ]);
    calls.length = 0;
    const at = (x: number, y: number) =>
      tracePath(target, geometry, [1, 0, 0, 1, x, y], 200, 200, 2);
    expect([at(203, 0), at(0, 203), at(-13, 0), at(0, -13)]).toEqual([false, false, false, false]);
    expect(calls).toEqual([]);
    expect([at(202, 0), at(0, 202), at(-12, 0), at(0, -12)]).toEqual([true, true, true, true]);
  });
});

describe('V155-A07 the lines of the pixel grid', () => {
  const camera = (x: number, y: number, zoom: number) => ({ position: { x, y }, zoom });
  const lines = (d: string) => ({
    x: [...d.matchAll(/M(-?[\d.]+) 0V100/gu)].map(([, px]) => Number(px)),
    y: [...d.matchAll(/M0 (-?[\d.]+)H200/gu)].map(([, px]) => Number(px)),
    count: d.split('M').length - 1,
  });

  it('are the whole page units in view, from zoom 8 on', () => {
    expect(PIXEL_GRID_MIN_ZOOM).toBe(8);
    expect(pixelGridPath(camera(0, 0, 7.99), 200, 100, null)).toBeNull();
    for (const zoom of [8, 11.3, 64]) {
      const at = camera(-3.25, 1000.5, zoom);
      const units = (origin: number, extent: number) => {
        const found: number[] = [];
        for (let unit = Math.ceil(origin); unit <= origin + extent / zoom; unit += 1) {
          found.push(Math.round((unit - origin) * zoom) + 0.5);
        }
        return found;
      };
      const { x, y, count } = lines(pixelGridPath(at, 200, 100, null)!);
      expect(x).toEqual(units(-3.25, 200));
      expect(y).toEqual(units(1000.5, 100));
      expect(count).toBe(x.length + y.length);
      expect(x.length).toBeGreaterThan(2);
    }
  });

  it('are left out where the canvas grid draws the same', () => {
    const at = camera(0, 0, 8);
    expect(pixelGridPath(at, 200, 100, canvasGridStep(1, 8))).toBeNull();
    expect(pixelGridPath(at, 200, 100, canvasGridStep(0.5, 8))).toBeNull();
    expect(pixelGridPath(at, 200, 100, canvasGridStep(2, 8))).not.toBeNull();
    expect(pixelGridPath(at, 200, 100, null)).not.toBeNull();
  });
});
