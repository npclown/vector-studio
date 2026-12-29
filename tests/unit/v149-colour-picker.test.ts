// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md): V149-A01 (the arithmetic), A02
// (the wells and the server markup), A03's placement rule and A10 (the look is the host's). What
// needs a pointer, a key or focus is in tests/v149-colour-picker.
import {
  createCounterIdSource,
  createEditor,
  type Color,
  type Command,
} from '@vector-studio/editor-core';
import {
  AppearancePanel,
  ColourPicker,
  PropertyPanel,
  StylesPanel,
  type ColourPickerProps,
} from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { changedColour, colorHex, PANEL_SWATCHES } from '../../packages/ui/src/appearance-model.js';
import {
  hexOfHsv,
  hexOfRgb,
  hslOfHsv,
  hsvOfHex,
  hsvOfHsl,
  readHex,
  rgbOfHex,
  roundAlpha,
  type Rgb,
} from '../../packages/ui/src/colour-math.js';
import { bindableColours, pageColours } from '../../packages/ui/src/colour-lists.js';
import { parsePercent } from '../../packages/ui/src/fill-model.js';
import { NUMBERS, stepNumber } from '../../packages/ui/src/number-input.js';
import { pickerPlacement } from '../../packages/ui/src/picker-host.js';
import { tablesOfDocument } from '../../packages/ui/src/styles-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { markupOf, ORDER_CASES } from '../support/v146-panel.js';

const GREYS = ['#000000', '#010101', '#7f7f7f', '#808080', '#fefefe', '#ffffff'];

describe('V149-A01 the arithmetic', () => {
  it('HSV and HSL give back every colour of the palette, greys, and a grid of the cube', () => {
    const levels = [0, 1, 2, 51, 127, 128, 200, 254, 255];
    const cube = levels.flatMap((r) =>
      levels.flatMap((g) => levels.map((b) => hexOfRgb([r, g, b] as Rgb))),
    );
    for (const hex of [...PANEL_SWATCHES, ...GREYS, ...cube]) {
      const hsv = hsvOfHex(hex);
      expect(hexOfHsv(hsv)).toBe(hex);
      expect(hexOfHsv(hsvOfHsl(hslOfHsv(hsv)))).toBe(hex);
    }
  });

  it.each([
    ['#ff0000', 0, 1, 1],
    ['#ffff00', 60, 1, 1],
    ['#00ff00', 120, 1, 1],
    ['#00ffff', 180, 1, 1],
    ['#0000ff', 240, 1, 1],
    ['#ff00ff', 300, 1, 1],
    ['#804040', 0, 0.5, 128 / 255],
  ])('%s is hue %d, saturation %d, brightness %d', (hex, h, s, v) => {
    expect(hsvOfHex(hex)).toEqual({ h, s, v });
  });

  it('a hue of 360 is red, and HSL halves the lightness of a full colour', () => {
    expect(hexOfHsv({ h: 360, s: 1, v: 1 })).toBe('#ff0000');
    expect(hslOfHsv({ h: 240, s: 1, v: 1 })).toEqual({ h: 240, s: 1, l: 0.5 });
  });

  it('keeps the hue through a grey, and the saturation too through black and white', () => {
    const own = { h: 210, s: 0.4, v: 0.7 };
    expect(hsvOfHex('#808080', own)).toEqual({ h: 210, s: 0, v: 128 / 255 });
    expect(hsvOfHex('#ffffff', own)).toEqual({ h: 210, s: 0, v: 1 });
    expect(hsvOfHex('#000000', own)).toEqual({ h: 210, s: 0.4, v: 0 });
    expect(hsvOfHsl({ ...hslOfHsv({ ...own, v: 0 }), l: 0 })).toEqual({ h: 210, s: 0.4, v: 0 });
  });

  it('reads 3, 6 and 8 hex digits', () => {
    expect(readHex('#0d99ff')).toEqual({ hex: '#0d99ff' });
    expect(readHex(' 0D99FF ')).toEqual({ hex: '#0d99ff' });
    expect(readHex('#f0a')).toEqual({ hex: '#ff00aa' });
    expect(readHex('123')).toEqual({ hex: '#112233' });
    // 128 / 255, rounded to four decimals (P3).
    expect(readHex('#0D99FF80')).toEqual({ hex: '#0d99ff', alpha: 0.502 });
    expect(readHex('0d99ff00')).toEqual({ hex: '#0d99ff', alpha: 0 });
    expect(readHex('#0d99ffff')).toEqual({ hex: '#0d99ff', alpha: 1 });
    for (const text of ['', '#', '12', '1234', '12345', '#0d99ff8', 'red', '#ggg', '##fff']) {
      expect(readHex(text), text).toBeNull();
    }
    expect(rgbOfHex('#0d99ff')).toEqual([13, 153, 255]);
  });

  it('rounds an alpha to four decimals', () => {
    expect(roundAlpha(0.123456)).toBe(0.1235);
    expect(roundAlpha(1 / 3)).toBe(0.3333);
    expect(roundAlpha(1)).toBe(1);
  });

  it('a change keeps the parts that it does not name, as they are stored (P3)', () => {
    const from = { r: 0.5004, g: 0.1, b: 0, a: 0.4 };
    expect(changedColour({ alpha: 0.25 }, from)).toEqual({ ...from, a: 0.25 });
    expect(changedColour({ hex: '#ff0000' }, from)).toEqual({ r: 1, g: 0, b: 0, a: 0.4 });
    expect(changedColour({ hex: '#ff0000', alpha: 1 }, from)).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(changedColour({ hex: '#ff0000' }, undefined)).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(changedColour({ alpha: 0.25 }, undefined)).toBeNull();
  });

  it('steps a channel and a hue within their limits', () => {
    expect(stepNumber(250, 10, NUMBERS.channel)).toBe(255);
    expect(stepNumber(3, -10, NUMBERS.channel)).toBe(0);
    expect(stepNumber(355, 10, NUMBERS.hue)).toBe(360);
  });
});

describe('V149-A06 alpha in percent (the cases of V-99)', () => {
  it.each([
    ['50', 0.5],
    ['50%', 0.5],
    [' 12.5 % ', 0.125],
    ['0', 0],
    ['100', 1],
    ['100.1', null],
    ['-1', null],
    ['', null],
    ['half', null],
  ])('%j is %s', (typed, alpha) => {
    expect(parsePercent(typed)).toBe(alpha);
  });

  it.each([
    [1, '100'],
    [0.45, '45'],
    [0.333, '33.3'],
    [1 / 3, '33.3333'],
    [0.07, '7'],
  ])('a stored %d shows as %s in the panel, and as it is in the aside', (a, shown) => {
    const build = () => {
      const target = ORDER_CASES['a rectangle']!();
      const ids = target.getSnapshot().selection;
      const fill = { r: 1, g: 0, b: 0, a };
      expect(target.execute({ type: 'setStyle', ids, style: { fill } }).ok).toBe(true);
      return target;
    };
    const value = (html: string) =>
      /<input[^>]*aria-label="Fill alpha"[^>]*>/u.exec(html)![0].match(/ value="([^"]*)"/u)![1];
    expect(value(markupOf(build(), PropertyPanel))).toBe(shown);
    expect(Number(value(markupOf(build(), AppearancePanel)))).toBeCloseTo(a, 3);
  });
});

describe('V149-A02 the wells', () => {
  /** The opening tags of the wells in `html`, by test ID. */
  const wells = (html: string) =>
    [...html.matchAll(/<button[^>]*aria-haspopup="dialog"[^>]*>/gu)].map(([tag]) => tag);

  it('every well of a panel is a button, and no picker is in the server markup', () => {
    let count = 0;
    for (const build of Object.values(ORDER_CASES)) {
      for (const component of [PropertyPanel, StylesPanel]) {
        const html = markupOf(build(), component);
        expect(html).not.toContain('type="color"');
        expect(html).not.toContain('role="dialog"');
        for (const tag of wells(html)) {
          expect(tag).toMatch(/type="button"/u);
          expect(tag).toMatch(/aria-expanded="false"/u);
          expect(tag).toMatch(
            /aria-description="(?:#[0-9a-f]{6}(?:, (?:mixed alpha|alpha [\d.]+ %))?|No single colour)"/u,
          );
          count += 1;
        }
      }
    }
    expect(count).toBeGreaterThan(40);
  });

  it("the plain aside keeps the browser's input", () => {
    const html = markupOf(ORDER_CASES['a rectangle']!(), AppearancePanel);
    expect(html).toMatch(/<input type="color"[^>]*data-testid="fill-colour-picker"/u);
    expect(wells(html)).toEqual([]);
  });
});

describe('V149-A03 the place of the picker (P1b)', () => {
  const size = { width: 240, height: 300 };
  const view = { width: 1280, height: 900 };
  const column = { left: 1000, top: 44, right: 1280, bottom: 876 };
  const well = (top: number, left = 1012) => ({ left, top, right: left + 28, bottom: top + 24 });

  it.each([
    ['level with the well', well(200), column, view, { left: 752, top: 200 }],
    ['moved up at the bottom', well(800), column, view, { left: 752, top: 592 }],
    ['down from a well scrolled out above', well(-90), column, view, { left: 752, top: 8 }],
    [
      'at the top of a low window',
      well(200),
      column,
      { width: 1280, height: 280 },
      { left: 752, top: 8 },
    ],
    [
      'to the right without room on the left',
      well(200, 20),
      { ...column, left: 8, right: 288 },
      view,
      { left: 296, top: 200 },
    ],
    [
      'below the well without room on either side',
      well(200, 300),
      { ...column, left: 100, right: 400 },
      { width: 420, height: 900 },
      { left: 172, top: 232 },
    ],
    [
      'above the well without room below',
      well(700, 4),
      { ...column, left: 0, right: 420 },
      { width: 420, height: 900 },
      { left: 8, top: 392 },
    ],
  ])('%s', (_, button, panel, window, place) => {
    expect(pickerPlacement(button, panel, size, window)).toEqual(place);
  });
});

describe('V149-A10 ColourPicker alone', () => {
  const html = (hex: string | null, alpha?: number | null) =>
    renderToString(
      createElement(ColourPicker, {
        ...(alpha === undefined ? { value: { hex } } : { value: { hex, alpha }, alpha: true }),
        onCommit: () => undefined,
        lists: { palette: ['#ff0000', '#00ff00'] },
        testId: 'own',
      }),
    );

  it('renders outside a panel and an editor, with the class names of its parts', () => {
    const markup = html('#00ff00');
    for (const part of ['picker', 'area', 'hue', 'thumb', 'fields', 'list', 'swatch']) {
      expect(markup).toMatch(new RegExp(`class="vs-colour-${part}"`, 'u'));
    }
    expect(markup).toMatch(/aria-label="Hex"[^>]*value="#00ff00"/u);
    expect(markup).toMatch(/aria-pressed="true"[^>]*data-testid="own-dialog-swatch-00ff00"/u);
    expect(markup).not.toContain('screen-pick');
    expect(markup).not.toContain('Alpha');
  });

  it('with an alpha has a bar and a percent field for it (P2)', () => {
    const markup = html('#00ff00', 0.255);
    expect(markup).toMatch(/class="vs-colour-alpha"[^>]*aria-label="Alpha"/u);
    expect(markup).toMatch(/aria-valuetext="25.5 %"[^>]*data-testid="own-dialog-alpha"/u);
    expect(markup).toMatch(/<input[^>]*aria-label="Alpha"[^>]*value="25.5"/u);
    expect(markup.match(/vs-colour-thumb/gu)).toHaveLength(3);
  });

  it('a mixed alpha has no thumb, and without a single colour there is none to change (P3)', () => {
    const mixed = html('#00ff00', null);
    expect(mixed.match(/vs-colour-thumb/gu)).toHaveLength(2);
    expect(mixed).toMatch(/aria-valuetext="Mixed"/u);
    expect(mixed).toMatch(/<input[^>]*aria-label="Alpha"[^>]*placeholder="mixed"/u);
    const none = html(null, 0.5);
    expect(none).toMatch(/class="vs-colour-alpha"[^>]*aria-disabled="true"/u);
    expect(none.match(/<input[^>]*aria-label="Alpha"[^>]*>/u)![0]).toContain('disabled=""');
  });

  it('sets no border, shadow, font or text colour of its own', () => {
    const styles = [...html('#00ff00', 0.5).matchAll(/ style="([^"]*)"/gu)].map(
      (match) => match[1]!,
    );
    expect(styles.length).toBeGreaterThan(5);
    for (const style of styles) {
      expect(style).not.toMatch(/(?:^|;)(?:border|box-shadow|font|color|opacity)/u);
    }
  });

  it('without a single colour has no thumb in the area and no value in its field', () => {
    const markup = html(null);
    expect(markup.match(/vs-colour-thumb/gu)).toHaveLength(1);
    expect(markup).toMatch(/aria-valuetext="No single colour"/u);
    expect(markup).toMatch(/aria-label="Hex"[^>]*value=""/u);
    expect(markup).not.toContain('aria-pressed="true"');
  });
});

describe('V149-A07 the lists', () => {
  const BOX = { x: 0, y: 0, width: 60, height: 40 };
  const RED = { r: 1, g: 0, b: 0, a: 1 };
  const BLUE = { r: 0, g: 0, b: 1, a: 1 };
  const GREEN = { r: 0, g: 1, b: 0, a: 1 };
  const FADE = {
    kind: 'linear',
    spread: 'pad',
    transform: [1, 0, 0, 1, 0, 0],
    stops: [
      { offset: 0, color: { r: 1, g: 1, b: 0, a: 1 } },
      { offset: 1, color: { r: 0, g: 1, b: 1, a: 1 } },
    ],
  } as const;

  function studio() {
    const editor = createEditor({
      document: {
        schemaVersion: 6,
        id: 'doc',
        pages: [
          { id: 'p1', name: 'Page 1', children: [] },
          { id: 'p2', name: 'Page 2', children: [] },
        ],
        nodes: {},
      },
      ids: createCounterIdSource('n'),
      textLayout: createFakeTextLayout(),
    });
    const run = (command: Command) => {
      const result = editor.execute(command);
      if (!result.ok) throw new Error(`${command.type}: ${result.code}`);
      return result.ids;
    };
    const box = (fill: Color | typeof FADE | null, parent?: string) => {
      const [id] = run({
        type: 'createRectangle',
        frame: BOX,
        ...(parent === undefined ? {} : { parent }),
      });
      run({ type: 'setStyle', ids: [id!], style: { fill } });
      return id!;
    };
    const listed = (withAlpha = true) => {
      const { document, activePage } = editor.getSnapshot();
      return pageColours(document, activePage, withAlpha).map(
        (color) => `${colorHex(color)} ${color.a}`,
      );
    };
    return { editor, run, box, listed };
  }

  it('repeated, hidden, nested, stroke and text colours of the page, by use, then by place', () => {
    const { run, box, listed } = studio();
    expect(listed()).toEqual([]);
    box(GREEN);
    box(BLUE);
    const [frame] = run({ type: 'createFrame', frame: { ...BOX, x: 100 } });
    run({ type: 'setStyle', ids: [frame!], style: { fill: null } });
    const inner = box(RED, frame);
    run({ type: 'setStyle', ids: [inner], style: { stroke: { color: BLUE, width: 1 } } });
    const hidden = box({ ...RED, a: 0.5 });
    run({ type: 'setNodeProps', id: hidden, props: { visible: false } });
    const run1 = { family: 'Inter', size: 16 };
    run({
      type: 'createText',
      frame: BOX,
      runs: [
        { ...run1, text: 'a', color: { r: 0.2, g: 0.2, b: 0.2, a: 1 } },
        { ...run1, text: 'b', color: BLUE },
      ],
    });
    box(FADE);
    box(null);
    run({ type: 'setActivePage', id: 'p2' });
    box({ r: 1, g: 0, b: 1, a: 1 });
    expect(listed()).toEqual(['#ff00ff 1']);
    run({ type: 'setActivePage', id: 'p1' });
    const rest = ['#00ff00 1', '#ff0000 1', '#ff0000 0.5', '#333333 1'];
    expect(listed()).toEqual(['#0000ff 1', ...rest]);
    // Without an alpha the two reds are one, used twice.
    expect(listed(false)).toEqual(['#0000ff 1', '#ff0000 1', '#00ff00 1', '#333333 1']);
  });

  it('at most 24', () => {
    const { box, listed } = studio();
    for (let i = 0; i < 26; i += 1) box({ r: i / 255, g: 0, b: 0, a: 1 });
    box({ r: 25 / 255, g: 0, b: 0, a: 1 });
    const names = listed();
    expect(names).toHaveLength(24);
    expect(names.slice(0, 2)).toEqual(['#190000 1', '#000000 1']);
    expect(names.at(-1)).toBe('#160000 1');
  });

  it("the document's styles, and its colour variables in the mode of the target", () => {
    const { editor, run, box } = studio();
    expect(bindableColours(tablesOfDocument(editor.getSnapshot().document))).toEqual({
      styles: [],
      variables: [],
    });
    run({ type: 'createColorStyle', name: 'Sky', paint: FADE });
    run({ type: 'createVariable', name: 'Gap', kind: 'number', value: 8 });
    const [accent] = run({ type: 'createVariable', name: 'Accent', kind: 'color', value: RED });
    const [mode] = run({ type: 'addVariableMode', name: 'Dark' });
    run({ type: 'updateVariable', id: accent!, values: { [mode!]: BLUE } });
    const [frame] = run({ type: 'createFrame', frame: BOX });
    const inner = box(GREEN, frame);
    const shown = () => {
      const { document } = editor.getSnapshot();
      return bindableColours(tablesOfDocument(document, document.nodes[inner]));
    };
    expect(shown().styles.map(({ name, paint }) => [name, paint])).toEqual([['Sky', FADE]]);
    expect(shown().variables).toEqual([{ id: accent, name: 'Accent', color: RED }]);
    run({ type: 'setNodeVariableMode', ids: [frame!], mode: mode! });
    expect(shown().variables).toEqual([{ id: accent, name: 'Accent', color: BLUE }]);
  });

  const half = { ...RED, a: 0.5 };
  const lists: NonNullable<ColourPickerProps['lists']> = {
    page: [RED, half, BLUE],
    palette: ['#FF0000'],
    styles: [
      { id: 's1', name: 'Brand', paint: RED },
      { id: 's2', name: 'Sky', paint: FADE },
    ],
    variables: [{ id: 'v1', name: 'Accent', color: BLUE }],
    bound: { kind: 'style', id: 's1' },
  };
  const render = (props: Partial<ColourPickerProps>) =>
    renderToString(
      createElement(ColourPicker, {
        value: { hex: '#ff0000' },
        onCommit: () => undefined,
        lists,
        testId: 'own',
        ...props,
      }),
    );
  /** Name, whether pressed and test ID of each entry of `html`. */
  const entries = (html: string) =>
    [...html.matchAll(/<button[^>]*aria-pressed[^>]*>/gu)].map(([tag]) => {
      const read = (name: string) => new RegExp(` ${name}="([^"]*)"`, 'u').exec(tag)![1];
      return [read('title'), read('aria-pressed'), read('data-testid')];
    });

  it('each entry has its name, its state and a test ID; one Tab stop for each list', () => {
    const html = render({ alpha: true, value: { hex: '#ff0000', alpha: 0.5 }, onBind: () => {} });
    expect(entries(html)).toEqual([
      ['#ff0000', 'false', 'own-dialog-page-1'],
      ['#ff0000, alpha 50 %', 'true', 'own-dialog-page-2'],
      ['#0000ff', 'false', 'own-dialog-page-3'],
      ['#ff0000', 'true', 'own-dialog-swatch-ff0000'],
      ['Brand', 'true', 'own-dialog-style-1'],
      ['Sky', 'false', 'own-dialog-style-2'],
      ['Accent', 'false', 'own-dialog-variable-1'],
    ]);
    expect(html.match(/<button[^>]*aria-pressed[^>]*tabindex="0"/gu)).toHaveLength(4);
    for (const name of ['On this page', 'Palette', 'Colour styles', 'Colour variables']) {
      expect(html).toContain(`class="vs-colour-heading">${name}<`);
    }
    for (const [, style] of html.matchAll(/ style="([^"]*)"/gu)) {
      expect(style).not.toMatch(/(?:^|;)(?:border|box-shadow|font|color|opacity)/u);
    }
  });

  it('without an alpha colours that differ in it alone are one', () => {
    expect(entries(render({})).slice(0, 2)).toEqual([
      ['#ff0000', 'true', 'own-dialog-page-1'],
      ['#0000ff', 'false', 'own-dialog-page-2'],
    ]);
  });

  it('an empty list is not shown, nor styles and variables that nothing takes', () => {
    const html = render({ lists: { ...lists, page: [] } });
    expect(html).toContain('Palette');
    for (const name of ['On this page', 'Colour styles', 'Colour variables']) {
      expect(html).not.toContain(name);
    }
    expect(render({ lists: {} })).not.toContain('vs-colour-list');
  });
});

describe('V149-A08 the rows', () => {
  it.each(Object.keys(ORDER_CASES))('%s: a palette only on a row without a well', (name) => {
    const html = markupOf(ORDER_CASES[name]!(), PropertyPanel);
    const palettes = [...html.matchAll(/data-testid="([a-z0-9-]+)-swatches"/gu)].map((m) => m[1]);
    for (const row of palettes) expect(html).not.toContain(`"${row}-colour-picker"`);
  });

  it('a rectangle without a fill has one', () => {
    const target = ORDER_CASES['a rectangle']!();
    const ids = target.getSnapshot().selection;
    expect(markupOf(target, PropertyPanel)).not.toContain('"fill-swatches"');
    expect(target.execute({ type: 'setStyle', ids, style: { fill: null } }).ok).toBe(true);
    expect(markupOf(target, PropertyPanel)).toContain('"fill-swatches"');
  });
});
