// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md): V149-A01 (the arithmetic), A02
// (the wells and the server markup), A03's placement rule and A10 (the look is the host's). What
// needs a pointer, a key or focus is in tests/v149-colour-picker.
import { AppearancePanel, ColourPicker, PropertyPanel, StylesPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { changedColour, PANEL_SWATCHES } from '../../packages/ui/src/appearance-model.js';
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
import { parsePercent } from '../../packages/ui/src/fill-model.js';
import { NUMBERS, stepNumber } from '../../packages/ui/src/number-input.js';
import { pickerPlacement } from '../../packages/ui/src/picker-host.js';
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
