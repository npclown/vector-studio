import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  VS_THEME_TOKENS,
  VS_THEMES,
  type ThemeToken,
  type ThemeValues,
} from '../../packages/ui/src/index.js';
import { contrast, over, rgbaOf } from '../support/v162-colours.js';

// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), unit T1: the fallbacks and the
// light values (V162-A05), the contrast of the dark values and the literals left in `ui` (A06). Unit T2:
// the same for the studio of next-host.

/** Today's light look, written out apart from the package. */
const LIGHT: ThemeValues = {
  '--vs-bg': '#ffffff',
  '--vs-canvas-bg': '#e8e8e8',
  '--vs-border': '#e2e2e2',
  '--vs-text': '#1e1e1e',
  '--vs-muted': '#737373',
  '--vs-hover': '#f0f0f0',
  '--vs-accent': '#0d99ff',
  '--vs-accent-soft': '#e5f4ff',
  '--vs-danger': '#c4302b',
  '--vs-disabled': '#c4c4c4',
  '--vs-border-strong': '#c4c4c4',
  '--vs-edge': 'rgba(128, 128, 128, 0.6)',
  '--vs-selected': 'rgba(13, 153, 255, 0.12)',
  '--vs-menu-bg': '#1e1e1e',
  '--vs-menu-text': '#ffffff',
  '--vs-menu-muted': '#6b6b6b',
  '--vs-menu-border': '#3a3a3a',
  '--vs-on-accent': '#ffffff',
  '--vs-on-danger': '#ffffff',
  '--vs-danger-hover': '#a32420',
  '--vs-inverse-bg': '#1e1e1e',
  '--vs-inverse-text': '#ffffff',
  '--vs-inverse-hover': '#444444',
  '--vs-backdrop': 'rgba(0, 0, 0, 0.32)',
  '--vs-shadow': 'rgba(0, 0, 0, 0.2)',
  '--vs-ruler-bg': '#f5f5f5',
  '--vs-ruler-shade': 'rgba(13, 153, 255, 0.18)',
};

const UI = path.resolve(import.meta.dirname, '../../packages/ui/src');
const HOST = path.resolve(import.meta.dirname, '../../apps/next-host/src');
/** Every string of the code in `folder` with its file. */
const stringsOf = (folder: string) =>
  readdirSync(folder)
    .filter((file) => /\.tsx?$/u.test(file))
    .flatMap((file) => {
      const found: { file: string; text: string }[] = [];
      const visit = (node: ts.Node) => {
        if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) {
          found.push({ file, text: node.text });
        } else if (ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
          found.push({ file, text: node.text });
        } else if (ts.isJsxText(node)) return;
        ts.forEachChild(node, visit);
      };
      const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
      const source = readFileSync(path.join(folder, file), 'utf8');
      visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind));
      return found;
    });
/** Those of `ui`; the values of the themes themselves are left out. */
const strings = stringsOf(UI).filter(({ file }) => file !== 'themes.ts');
const hostStrings = stringsOf(HOST);

/** The colours that `texts` write outside a theme property, by file. */
function literals(texts: typeof strings): Record<string, string[]> {
  const COLOUR =
    /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(/giu;
  const found: Record<string, string[]> = {};
  for (const { file, text } of texts) {
    for (const [colour] of split(text).rest.matchAll(COLOUR)) (found[file] ??= []).push(colour);
  }
  return found;
}

/** The inline styles and attributes in `folder` that name a colour by a word. */
function namedColours(folder: string): string[] {
  const PROPERTY = /^(?:.*color|background|border.*|outline|boxShadow|textShadow|fill|stroke)$/iu;
  const WORDS =
    /\b(?:white|black|gr[ae]y|silver|red|green|blue|yellow|navy|teal|maroon|olive|lime|aqua|cyan|magenta|fuchsia|crimson|orange|purple|pink|canvas|canvastext|buttonface|buttontext|field|fieldtext|graytext|highlight|highlighttext|mark|linktext)\b/iu;
  const named: string[] = [];
  for (const file of readdirSync(folder).filter((name) => /\.tsx?$/u.test(name))) {
    const source = readFileSync(path.join(folder, file), 'utf8');
    const visit = (node: ts.Node) => {
      const value = ts.isPropertyAssignment(node) || ts.isJsxAttribute(node) ? node : null;
      const text = value?.initializer?.getText();
      if (value !== null && text !== undefined && PROPERTY.test(value.name.getText())) {
        for (const [, words] of text.matchAll(/(['"`][^'"`]*['"`])/gu)) {
          if (WORDS.test(words!)) named.push(`${file} ${text}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(
      ts.createSourceFile(
        file,
        source,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      ),
    );
  }
  return named;
}

/** The `var(--vs-…)` uses of `text`, and `text` without them. A fallback may hold one function. */
function split(text: string) {
  const uses: { token: string; fallback: string | null }[] = [];
  const rest = text.replace(
    /var\((--vs-[\w-]*)(?:,\s*((?:[^()]|\([^()]*\))+))?\)/gu,
    (_, token: string, fallback: string | undefined) => {
      uses.push({ token, fallback: fallback?.trim() ?? null });
      return '';
    },
  );
  return { uses, rest };
}

describe('V162-A05 the light theme', () => {
  it('has the 27 names, and exactly the values of today', () => {
    expect(VS_THEME_TOKENS).toHaveLength(27);
    expect(VS_THEME_TOKENS).toEqual(Object.keys(LIGHT));
    expect(VS_THEMES.light).toEqual(LIGHT);
    expect(Object.keys(VS_THEMES)).toEqual(['light', 'dark']);
    expect(Object.keys(VS_THEMES.dark)).toEqual(Object.keys(LIGHT));
    for (const part of [VS_THEME_TOKENS, VS_THEMES, VS_THEMES.light, VS_THEMES.dark]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
  });

  it('is the fallback of every use in ui, but for the literals that V162-T3 names', () => {
    // A use whose fallback is another colour than the light value: what stood there before.
    const others: string[] = [];
    let uses = 0;
    for (const { file, text } of strings) {
      for (const { token, fallback } of split(text).uses) {
        uses += 1;
        expect(VS_THEME_TOKENS, file).toContain(token);
        const light = rgbaOf(LIGHT[token as ThemeToken]);
        const same =
          fallback !== null &&
          fallback !== 'Highlight' &&
          rgbaOf(fallback).every((value, at) => value === light[at]);
        if (!same) others.push(`${file} ${token} ${fallback}`);
      }
      // No use escapes the pattern above.
      expect(split(text).rest, file).not.toContain('--vs-');
    }
    expect(uses).toBeGreaterThan(15);
    expect(others.sort()).toEqual([
      'align-section.tsx --vs-danger #b00',
      'appearance-panel.tsx --vs-danger #b00',
      'color-controls.tsx --vs-edge #767676',
      'font-field.tsx --vs-edge rgba(128, 128, 128, 0.5)',
      'page-drag.ts --vs-accent Highlight',
      'property-panel.tsx --vs-danger #b00',
      'shape-section.tsx --vs-danger #b00',
      'style-controls.tsx --vs-edge rgba(128, 128, 128, 0.5)',
      'styles-panel.tsx --vs-danger #b00',
    ]);
  });
});

describe('V162-A06 the dark theme', () => {
  const of = (token: ThemeToken) => rgbaOf(VS_THEMES.dark[token]);
  const bg = of('--vs-bg');
  const on = (token: ThemeToken, below = bg) => over(of(token), below);
  const shade = on('--vs-ruler-shade', of('--vs-ruler-bg'));

  const PAIRS: readonly (readonly [string, number, number])[] = [
    ...(['--vs-text', '--vs-muted'] as const).flatMap((text) =>
      (
        ['--vs-bg', '--vs-hover', '--vs-accent-soft', '--vs-selected', '--vs-ruler-bg'] as const
      ).map(
        (back) =>
          [`${text} on ${back}`, contrast(over(of(text), on(back)), on(back)), 4.5] as const,
      ),
    ),
    ...(['--vs-bg', '--vs-hover', '--vs-accent-soft'] as const).map(
      (back) =>
        [`--vs-accent on ${back}`, contrast(on('--vs-accent', on(back)), on(back)), 4.5] as const,
    ),
    ...(['--vs-accent', '--vs-muted'] as const).map(
      (text) =>
        [`${text} on --vs-ruler-shade`, contrast(over(of(text), shade), shade), 4.5] as const,
    ),
    ...(
      [
        ['--vs-on-accent', '--vs-accent'],
        ['--vs-menu-text', '--vs-menu-bg'],
      ] as const
    ).flatMap(([text, back]) =>
      [1, 0.6].map(
        (opacity) =>
          [
            `${text} at ${opacity} on ${back}`,
            contrast(over(of(text), on(back), opacity), on(back)),
            4.5,
          ] as const,
      ),
    ),
    ...(
      [
        ['--vs-danger', '--vs-bg', 4.5],
        ['--vs-on-danger', '--vs-danger', 4.5],
        ['--vs-on-danger', '--vs-danger-hover', 4.5],
        ['--vs-inverse-text', '--vs-inverse-bg', 4.5],
        ['--vs-inverse-text', '--vs-inverse-hover', 4.5],
        ['--vs-border', '--vs-bg', 1.3],
        ['--vs-disabled', '--vs-bg', 2],
        ['--vs-menu-muted', '--vs-menu-bg', 2],
      ] as const
    ).map(
      ([text, back, least]) =>
        [`${text} on ${back}`, contrast(on(text, on(back)), on(back)), least] as const,
    ),
  ];

  it.each(PAIRS)('%s has a contrast of %f, at least %f', (_, ratio, least) => {
    expect(ratio).toBeGreaterThanOrEqual(least);
  });

  it('measures contrast as WCAG 2 does', () => {
    expect(contrast(rgbaOf('#000'), rgbaOf('#ffffff'))).toBe(21);
    expect(contrast(rgbaOf('#767676'), rgbaOf('#fff'))).toBeCloseTo(4.54, 2);
    expect(over(rgbaOf('rgba(0, 0, 0, 0.5)'), rgbaOf('#fff'))).toEqual([127.5, 127.5, 127.5, 1]);
  });

  it('no colour of ui stands outside a theme property, but for colours shown as data', () => {
    // V162-T2: swatches, the checkerboard, the bars, the palette, the cover of a well without one
    // colour and the backdrop of an image thumbnail.
    const DATA: Readonly<Record<string, readonly string[]>> = {
      'appearance-model.ts': [
        ...['#000000', '#ffffff', '#757575', '#d9d9d9', '#f24822', '#ff8a00'],
        ...['#ffcd29', '#14ae5c', '#0fa5a0', '#0d99ff', '#9747ff', '#ff24bd'],
      ],
      'appearance-panel.tsx': ['#8883'],
      'color-controls.tsx': ['#000000', 'rgb(', '#767676', '#767676', '#fff'],
      'colour-picker.tsx': [
        ...['#ccc', '#fff', '#000', '#fff', 'hsl('],
        ...['#f00', '#ff0', '#0f0', '#0ff', '#00f', '#f0f', '#f00'],
      ],
      'styles-model.ts': ['rgba('],
    };
    expect(literals(strings)).toEqual(DATA);
  });

  it('no style of ui names a colour by a word', () => {
    expect(namedColours(UI)).toEqual([]);
  });
});

describe('V162-A06 the studio of next-host', () => {
  it('reads only the theme, each fallback being the light value', () => {
    const others: string[] = [];
    for (const { file, text } of hostStrings) {
      const { uses, rest } = split(text);
      for (const { token, fallback } of uses) {
        expect(VS_THEME_TOKENS, file).toContain(token);
        // The studio sets every property, so most uses need no fallback.
        if (fallback === null) continue;
        const light = rgbaOf(LIGHT[token as ThemeToken]);
        if (rgbaOf(fallback).some((value, at) => value !== light[at])) {
          others.push(`${file} ${token} ${fallback}`);
        }
      }
      expect(rest, file).not.toContain('--vs-');
    }
    expect(others).toEqual(['m8-star-panel.tsx --vs-danger #b00']);
  });

  it('no interface colour stands outside a theme property', () => {
    // V162-T5: the marks over the page and the cursors, and what draws or measures the page itself.
    const PAGE = [
      ...['overlay.tsx', 'v28-handle-cursor.ts', 'v83-image-crop.tsx', 'v91-gradient-handles.tsx'],
      ...['v100-distances.tsx', 'v107-corner-handles.tsx', 'v131-arc-handles.tsx'],
      ...['v148-spacing-handles.tsx', 'v155-outline-model.ts', 'v155-outline-view.tsx'],
      ...['v25-text-colour-default.ts', 'm6c-text-reference.ts', 'v182-file-previews.ts'],
    ];
    const found = Object.entries(literals(hostStrings)).filter(([file]) => !PAGE.includes(file));
    expect(Object.fromEntries(found)).toEqual({
      // The picker's thumb ring is data (V162-T2).
      'v149-colour-picker-css.ts': ['#fff', 'rgba('],
      // The artboard labels lie on the page's colours.
      'v25-studio.tsx': ['#737373', '#0d99ff', '#0d99ff'],
      // The guides, the canvas grid and the layout grids lie on the page.
      'v38-rulers.tsx': ['#ff5a36', 'rgba(', 'rgba(', 'rgba(', 'rgba('],
    });
  });

  it('no rule of its stylesheets names a colour by a word', () => {
    const RULE =
      /(?:^|[{;\s])(?:[\w-]*color|background|border[\w-]*|outline|box-shadow|fill|stroke):[^;}]*\b(?:white|black|gr[ae]y|silver|red|green|blue|canvas|canvastext|buttonface|field|graytext|highlight|mark|linktext)\b/iu;
    for (const { file, text } of hostStrings) {
      if (['v25-studio.tsx', 'v149-colour-picker-css.ts'].includes(file)) {
        expect(split(text).rest).not.toMatch(RULE);
      }
    }
    expect(namedColours(HOST)).toEqual([]);
  });

  it('the page adds no literal but those of the M8 layout', () => {
    // Its error lines, and the canvas's border, which the studio removes; the last is the caret's.
    const page = stringsOf(path.join(HOST, '../app')).filter(({ file }) => file === 'page.tsx');
    expect(literals(page)).toEqual({ 'page.tsx': ['#b00', '#b00', '#ccc', '#000'] });
  });
});
