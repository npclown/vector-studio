import { SCENE_TEXT_MAX_FONT_LIST, type TextLayoutRequest } from '@vector-studio/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  assembleLayout,
  assignLines,
  clusterPieces,
  isHangingSpace,
  measurePens,
  startsNewLine,
  startsNewLineAt,
  type Grapheme,
  type Rect,
} from '../../packages/text-dom/src/assemble.js';
import {
  buildFontList,
  fallbackPart,
  FONT_LIST_TAIL,
  fontUrlSource,
  MAX_FALLBACK_PART,
  quoteCssString,
} from '../../packages/text-dom/src/css.js';
import { nextGeneration } from '../../packages/text-dom/src/generation.js';
import { createListeners } from '../../packages/text-dom/src/listeners.js';
import { createTextDom } from '../../packages/text-dom/src/index.js';
import { CHANGE_LOG_SIZE, HOLD_CAP_MS } from '../../packages/text-dom/src/text-dom.js';
import { checkRequest, isValidFamily, isValidLang } from '../../packages/text-dom/src/validate.js';

// MVP M6a-U4 (docs/plans/mvp-m6a-text-model-contract.md, section 4, M6a-A04): the parts of
// `@vector-studio/text-dom` that need no layout engine, in Node: escaping and font lists, input
// checks, the realm generation counter, listener dispatch, the assembly of a result from
// measured rects, and the port's lifecycle over a minimal document shim. The DOM measurement
// itself is checked in a browser (M6a-U6 headed spec; the U4 notes name the smoke run).

const request = (overrides: Partial<TextLayoutRequest> = {}): TextLayoutRequest => ({
  runs: [{ text: 'ab', family: 'Inter', size: 10 }],
  width: null,
  align: 'left',
  letterSpacing: 0,
  lineHeight: 1.2,
  ...overrides,
});

describe('M6a-U4 CSS strings and font lists', () => {
  it('escapes quotes, backslashes, LF, CR and FF only', () => {
    expect(quoteCssString('Inter')).toBe('"Inter"');
    expect(quoteCssString('a"b\\c')).toBe('"a\\"b\\\\c"');
    expect(quoteCssString('a\nb\rc\fd\u0000e\u007f\u0009')).toBe(
      '"a\\a b\\d c\\c d\u0000e\u007f\u0009"',
    );
    // U+2028, U+2029, bidi controls, Hangul and DEL-free C1-free text stay as they are.
    expect(quoteCssString('  ‮⁧한글 , serif')).toBe('"  ‮⁧한글 , serif"');
  });

  it('builds the M6-F2 list with a 52-character fixed tail', () => {
    expect(FONT_LIST_TAIL).toHaveLength(52);
    expect(buildFontList('Inter', '')).toBe(
      '"Inter", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
    );
    expect(buildFontList('Inter', fallbackPart(['Noto Sans KR', 'a"b']))).toBe(
      '"Inter", "Noto Sans KR", "a\\"b", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
    );
    // A family naming a CSS generic is still a quoted name.
    expect(buildFontList('serif', '')).toMatch(/^"serif", /u);
  });

  it('keeps the worst case within E28-S2 (258 + 200 + 52 = 510 UTF-16 units)', () => {
    const family = '"'.repeat(128);
    expect(quoteCssString(family)).toHaveLength(258);
    // DEL is allowed in a family (M6a-S3) and stays literal (review r1 B2).
    const del = '\u007f'.repeat(128);
    expect(isValidFamily(del)).toBe(true);
    expect(quoteCssString(del)).toHaveLength(130);
    expect(buildFontList(del, '').length).toBeLessThanOrEqual(SCENE_TEXT_MAX_FONT_LIST);
    const fallback = `, ${quoteCssString('x'.repeat(MAX_FALLBACK_PART - 4))}`;
    expect(fallback).toHaveLength(MAX_FALLBACK_PART);
    const list = buildFontList(family, fallback);
    expect(list).toHaveLength(510);
    expect(list.length).toBeLessThanOrEqual(SCENE_TEXT_MAX_FONT_LIST);
  });

  it('writes a URL source as one CSS string, so no src syntax can be injected', () => {
    expect(fontUrlSource('/fonts/a.woff2')).toBe('url("/fonts/a.woff2")');
    expect(fontUrlSource('x"), local("Arial')).toBe('url("x\\"), local(\\"Arial")');
    expect(fontUrlSource('a\\b\nc')).toBe('url("a\\\\b\\a c")');
  });
});

describe('M6a-U4 input checks', () => {
  it('checks lang by E28-S1 syntax only', () => {
    for (const lang of ['ko', 'en-US', 'zh-Hant-TW', 'x', 'a'.repeat(35), '123', '-']) {
      expect(isValidLang(lang), lang).toBe(true);
    }
    for (const lang of ['', 'a'.repeat(36), 'en_US', 'ko KR', 'ko\n', '한국', 7, null]) {
      expect(isValidLang(lang), String(lang)).toBe(false);
    }
  });

  it('checks a family by M6a-S3', () => {
    for (const family of ['a', 'x'.repeat(128), 'A, B', ' ', '‮', '\u007f', '😀']) {
      expect(isValidFamily(family), family).toBe(true);
    }
    for (const family of [
      '',
      'x'.repeat(129),
      'a\u0000',
      'a\n',
      'a\u001f',
      'a\u0080',
      'a\u009f',
      'a\ud800',
      '\udc00a',
      '\ud83d',
      42,
    ]) {
      expect(isValidFamily(family), JSON.stringify(family)).toBe(false);
    }
  });

  it('rejects requests no valid node builds with TypeError', () => {
    expect(() => checkRequest(request())).not.toThrow();
    expect(() => checkRequest(request({ width: 0 }))).not.toThrow();
    expect(() =>
      checkRequest(request({ runs: [{ text: '', family: 'a', size: 4096 }] })),
    ).not.toThrow();
    const bad: unknown[] = [
      null,
      request({ runs: [] }),
      request({ runs: [{ text: 'a', family: '', size: 10 }] }),
      request({ runs: [{ text: 'a', family: 'a', size: 0 }] }),
      request({ runs: [{ text: 'a', family: 'a', size: 4096.01 }] }),
      request({ runs: [{ text: 'a', family: 'a', size: Number.NaN }] }),
      request({ runs: [{ text: 1 as unknown as string, family: 'a', size: 1 }] }),
      request({ width: -1 }),
      request({ width: Number.POSITIVE_INFINITY }),
      request({ align: 'justify' as 'left' }),
      request({ letterSpacing: Number.NaN }),
      request({ lineHeight: 0 }),
    ];
    for (const value of bad) {
      expect(() => checkRequest(value as TextLayoutRequest), JSON.stringify(value)).toThrow(
        TypeError,
      );
    }
  });
});

describe('M6a-U4 realm generation counter (M6a-L3, M6a-Q21)', () => {
  it('increases on every call and survives a fresh module evaluation', async () => {
    const first = nextGeneration();
    expect(nextGeneration()).toBe(first + 1);
    vi.resetModules();
    const again = await import('../../packages/text-dom/src/generation.js');
    expect(again.nextGeneration).not.toBe(nextGeneration);
    expect(again.nextGeneration()).toBe(first + 2);
    expect(nextGeneration()).toBe(first + 3);
  });
});

describe('M6a-U4 realm counter saturation (review r1 N1)', () => {
  const key = Symbol.for('@vector-studio/text-dom/generation');
  const holder = globalThis as unknown as Record<symbol, unknown>;

  it('saturates at MAX_SAFE_INTEGER and on a foreign holder value, never restarting at 0', () => {
    const saved = holder[key];
    try {
      holder[key] = Number.MAX_SAFE_INTEGER - 1;
      expect(nextGeneration()).toBe(Number.MAX_SAFE_INTEGER);
      expect(nextGeneration()).toBe(Number.MAX_SAFE_INTEGER);
      for (const foreign of [-1, 1.5, Number.NaN, '7', null]) {
        holder[key] = foreign;
        expect(nextGeneration(), String(foreign)).toBe(Number.MAX_SAFE_INTEGER);
      }
    } finally {
      holder[key] = saved;
    }
  });
});

describe('M6a-U4 listener dispatch (M6a-L3, EventTarget order)', () => {
  it('runs listeners in order; one function subscribed twice runs twice', () => {
    const listeners = createListeners();
    const calls: string[] = [];
    const a = (): void => void calls.push('a');
    listeners.add(a);
    listeners.add(() => calls.push('b'));
    const offA = listeners.add(a);
    listeners.dispatch();
    expect(calls).toEqual(['a', 'b', 'a']);
    offA();
    offA();
    listeners.dispatch();
    expect(calls).toEqual(['a', 'b', 'a', 'a', 'b']);
  });

  it('skips one unsubscribed during a dispatch and defers one subscribed during it', () => {
    const listeners = createListeners();
    const calls: string[] = [];
    let offC = (): void => {};
    listeners.add(() => {
      calls.push('a');
      offC();
      listeners.add(() => calls.push('d'));
    });
    listeners.add(() => calls.push('b'));
    offC = listeners.add(() => calls.push('c'));
    listeners.dispatch();
    expect(calls).toEqual(['a', 'b']);
    listeners.dispatch();
    expect(calls).toEqual(['a', 'b', 'a', 'b', 'd']);
  });

  it('reports a throwing listener and runs the rest; clear stops a running dispatch', () => {
    const reported: unknown[] = [];
    const listeners = createListeners((error) => reported.push(error));
    const calls: string[] = [];
    const failure = new Error('boom');
    listeners.add(() => {
      throw failure;
    });
    listeners.add(() => {
      calls.push('b');
      listeners.clear();
    });
    listeners.add(() => calls.push('c'));
    listeners.dispatch();
    expect(reported).toEqual([failure]);
    expect(calls).toEqual(['b']);
  });
});

// --- assembly from measured rects ---------------------------------------------------------------

function grapheme(start: number, text: string, rect: Rect | null, run = 0): Grapheme {
  return {
    start,
    end: start + text.length,
    run,
    lf: text === '\n',
    space: isHangingSpace(text),
    rect: text === '\n' ? null : rect,
  };
}

/** Graphemes of `text`, each `advance` wide, wrapped onto rows at `breaks` (row height 12). */
function row(text: string, advance: number, breaks: readonly number[] = []): Grapheme[] {
  const result: Grapheme[] = [];
  let line = 0;
  let pen = 0;
  [...text].forEach((character, index) => {
    if (breaks.includes(index)) {
      line += 1;
      pen = 0;
    }
    if (character === '\n') {
      result.push(grapheme(index, character, null));
      line += 1;
      pen = 0;
      return;
    }
    result.push(
      grapheme(index, character, { left: pen, top: line * 12, width: advance, height: 10 }),
    );
    pen += advance;
  });
  return result;
}

describe('M6a-U4 pass-1 lines', () => {
  it('starts a line below the previous rect, or left of and lower than it', () => {
    const previous = { left: 10, top: 0, width: 5, height: 10 };
    expect(startsNewLine(previous, { left: 15, top: 10, width: 5, height: 10 })).toBe(true);
    expect(startsNewLine(previous, { left: 15, top: 9.995, width: 5, height: 10 })).toBe(true);
    expect(startsNewLine(previous, { left: 15, top: 2, width: 5, height: 6 })).toBe(false);
    // Overlapping line boxes (lineHeight below 1): left and lower.
    expect(startsNewLine(previous, { left: 0, top: 5, width: 5, height: 10 })).toBe(true);
    // Negative letter spacing moves left on the same line.
    expect(startsNewLine(previous, { left: 8, top: 0, width: 2, height: 10 })).toBe(false);
  });

  it('tiles the text, LF excluded, with a last empty line after a final LF', () => {
    expect(assignLines(row('ab cd', 5, [3]), 5)).toEqual([
      { start: 0, end: 3, graphemes: [0, 1, 2] },
      { start: 3, end: 5, graphemes: [3, 4] },
    ]);
    expect(assignLines(row('a\n\nb\n', 5), 5)).toEqual([
      { start: 0, end: 1, graphemes: [0] },
      { start: 2, end: 2, graphemes: [] },
      { start: 3, end: 4, graphemes: [3] },
      { start: 5, end: 5, graphemes: [] },
    ]);
    expect(assignLines([], 0)).toEqual([{ start: 0, end: 0, graphemes: [] }]);
  });
});

/** `grapheme` with a pass-1 baseline: the rect's top plus the run's ascent. */
function based(start: number, text: string, rect: Rect, ascent: number, run = 0): Grapheme {
  return { ...grapheme(start, text, rect, run), baseline: rect.top + ascent };
}

describe('M6a-U4b pass-1 lines by baseline', () => {
  // The committed test font at 20 px in Chromium: text rects 29 px tall, 23 px of them above
  // the baseline, on a 24 px pitch (lineHeight 1.2), so adjacent lines' rects overlap.
  const tall = (left: number, line: number): Rect => ({
    left,
    top: line * 24 - 3,
    width: 10,
    height: 29,
  });

  it('starts a line when the baseline drops, whatever the rects overlap', () => {
    const previous = { rect: tall(0, 0), baseline: 20 };
    // The next line at the same left, its rect overlapping the previous one (one per line).
    expect(startsNewLine(previous.rect, tall(0, 1))).toBe(false);
    expect(startsNewLineAt(previous, { rect: tall(0, 1), baseline: 44 })).toBe(true);
    // The same line: the same baseline, also for a run of another size with a lower top and,
    // under negative letter spacing, a rect left of the previous one.
    const small = { left: -10, top: 8, width: 5, height: 15 };
    expect(startsNewLine(previous.rect, small)).toBe(true);
    expect(startsNewLineAt(previous, { rect: small, baseline: 20 })).toBe(false);
    expect(startsNewLineAt(previous, { rect: small, baseline: 20.005 })).toBe(false);
    // Without both baselines, the rect rule.
    expect(startsNewLineAt({ rect: previous.rect }, { rect: tall(0, 1), baseline: 44 })).toBe(
      false,
    );
    expect(startsNewLineAt({ rect: previous.rect }, { rect: small })).toBe(true);
  });

  it('splits one grapheme per line at width 0 with tall rects (U6 "(b) width 0")', () => {
    const rects = [...'abcd'].map((_, index) => tall(0, index));
    const graphemes = rects.map((rect, index) => based(index, 'abcd'[index]!, rect, 23));
    expect(assignLines(graphemes, 4).map((line) => [line.start, line.end])).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
    ]);
    // The rect rule alone merged them into one line (the M6a-U4b failure).
    const unbased = rects.map((rect, index) => grapheme(index, 'abcd'[index]!, rect));
    expect(assignLines(unbased, 4)).toHaveLength(1);
  });

  it('uses the rect rule wherever either neighbour has no baseline (review N1)', () => {
    // A run whose ascent had no rect (`baseline` absent) between runs that have one: the rect
    // rule decides at both of its edges, so with tall rects at one left the lines merge there,
    // and only a pair of graphemes that both carry a baseline splits.
    const graphemes = [
      based(0, 'a', tall(0, 0), 23),
      grapheme(1, 'b', tall(0, 1), 1),
      based(2, 'c', tall(0, 2), 23, 2),
      based(3, 'd', tall(0, 3), 23, 2),
    ];
    expect(assignLines(graphemes, 4).map((line) => [line.start, line.end])).toEqual([
      [0, 3],
      [3, 4],
    ]);
    // A grapheme without a rect is no neighbour: the baselines around it decide.
    const gap = [
      based(0, 'a', tall(0, 0), 23),
      grapheme(1, 'b', null),
      based(2, 'c', tall(0, 1), 23),
    ];
    expect(assignLines(gap, 3).map((line) => [line.start, line.end])).toEqual([
      [0, 2],
      [2, 3],
    ]);
  });

  it('keeps runs of other sizes on one line and breaks after an LF and at a soft wrap', () => {
    // `aa` at 10 px (ascent 12), `b\ncc` at 40 px (ascent 46), `d` at 10 px: the runs share a
    // baseline of 46 on line 0, then 106 on line 1 after the LF and 166 on line 2 after a soft
    // wrap, each line starting at left 0 with rects taller than the pitch.
    const at = (left: number, baseline: number, ascent: number, height: number): Rect => ({
      left,
      top: baseline - ascent,
      width: 5,
      height,
    });
    const graphemes = [
      based(0, 'a', at(0, 46, 12, 15), 12),
      based(1, 'a', at(5, 46, 12, 15), 12),
      based(2, 'b', at(10, 46, 46, 58), 46, 1),
      grapheme(3, '\n', null, 1),
      based(4, 'c', at(0, 106, 46, 58), 46, 1),
      based(5, 'c', at(5, 106, 46, 58), 46, 1),
      based(6, 'd', at(0, 166, 12, 15), 12, 2),
    ];
    expect(assignLines(graphemes, 7)).toEqual([
      { start: 0, end: 3, graphemes: [0, 1, 2] },
      { start: 4, end: 6, graphemes: [4, 5] },
      { start: 6, end: 7, graphemes: [6] },
    ]);
  });
});

describe('M6a-U4 pens', () => {
  it('reads a rect forward unless its far edge continues the pen (negative advance)', () => {
    // Chrome's rects for "abc" at advance −2 each: [-2, 0], [-4, -2], [-6, -4].
    const graphemes = [
      grapheme(0, 'a', { left: -2, top: 0, width: 2, height: 10 }),
      grapheme(1, 'b', { left: -4, top: 0, width: 2, height: 10 }),
      grapheme(2, 'c', { left: -6, top: 0, width: 2, height: 10 }),
    ];
    const lines = assignLines(graphemes, 3);
    expect(lines).toHaveLength(1);
    expect(measurePens(graphemes, lines)).toEqual([
      { x: 0, advance: -2 },
      { x: -2, advance: -2 },
      { x: -4, advance: -2 },
    ]);
    const forward = row('ab', 6);
    expect(measurePens(forward, assignLines(forward, 2))).toEqual([
      { x: 0, advance: 6 },
      { x: 6, advance: 6 },
    ]);
  });

  it('restarts the pen at a run anchor inside a line (review r1 S1)', () => {
    // Review repro: "ii" (DejaVu Sans 40) then "ii" (DejaVu Serif 40) at −0.5 em. Chromium
    // clamps run 0's box to width 0, so run 1 starts at 0; its first rect is [−7.22, 0].
    const graphemes: Grapheme[] = [
      grapheme(0, 'i', { left: -8.89, top: 0, width: 8.89, height: 46 }),
      grapheme(1, 'i', { left: -17.78, top: 0, width: 8.91, height: 46 }),
      { ...grapheme(2, 'i', { left: -7.22, top: 0, width: 7.22, height: 46 }, 1), anchor: 0 },
      grapheme(3, 'i', { left: -14.44, top: 0, width: 7.22, height: 46 }, 1),
    ];
    const pens = measurePens(graphemes, assignLines(graphemes, 4));
    expect(pens[2]).toEqual({ x: 0, advance: -7.22 });
    expect(pens[3]!.advance).toBe(-7.22);
    // Without the anchor the pen continues from −17.78 and reads the rect forward.
    const unanchored = graphemes.map((entry): Grapheme => {
      const copy = { ...entry };
      delete copy.anchor;
      return copy;
    });
    expect(measurePens(unanchored, assignLines(unanchored, 4))[2]).toEqual({
      x: -7.22,
      advance: 7.22,
    });
    // An anchor on a line's first grapheme is ignored: lines start at 0.
    const first: Grapheme[] = [{ ...graphemes[0]!, anchor: 5 }];
    expect(measurePens(first, assignLines(first, 1))[0]).toEqual({ x: 0, advance: -8.89 });
  });

  it('gives a grapheme without a rect the pen and advance 0', () => {
    const graphemes = [
      grapheme(0, 'a', { left: 0, top: 0, width: 5, height: 10 }),
      grapheme(1, 'b', null),
    ];
    expect(measurePens(graphemes, assignLines(graphemes, 2))).toEqual([
      { x: 0, advance: 5 },
      { x: 5, advance: 0 },
    ]);
  });
});

describe('M6a-U4 long clusters', () => {
  it('cuts into 32-unit pieces without splitting a surrogate pair', () => {
    expect(clusterPieces('x'.repeat(40), 0, 40)).toEqual([
      [0, 32],
      [32, 40],
    ]);
    const paired = `${'x'.repeat(31)}𝅥${'x'.repeat(7)}`;
    expect(clusterPieces(paired, 0, 40)).toEqual([
      [0, 31],
      [31, 40],
    ]);
    expect(clusterPieces('ab', 0, 2)).toEqual([[0, 2]]);
  });
});

describe('M6a-U4 result assembly (M6a-L1)', () => {
  const base = { generation: 7, lang: 'ko', fontLists: ['"Inter"'] };

  it('aligns by the M6a-L1 formula and hangs trailing spaces', () => {
    const text = 'ab  cd';
    const graphemes = row(text, 5, [4]);
    const lines = assignLines(graphemes, text.length);
    const result = assembleLayout({
      ...base,
      request: request({ runs: [{ text, family: 'Inter', size: 10 }], width: 30, align: 'right' }),
      graphemes,
      lines,
      metrics: [
        { top: 0, baseline: 9 },
        { top: 12, baseline: 21 },
      ],
      blockHeight: 24,
    });
    expect(result.width).toBe(30);
    expect(result.height).toBe(24);
    expect(result.lines).toEqual([
      { start: 0, end: 4, top: 0, height: 12, baseline: 9, left: 20, width: 10 },
      { start: 4, end: 6, top: 12, height: 12, baseline: 21, left: 20, width: 10 },
    ]);
    expect(result.clusters.map((cluster) => [cluster.start, cluster.x, cluster.y])).toEqual([
      [0, 20, 9],
      [1, 25, 9],
      [2, 30, 9],
      [3, 35, 9],
      [4, 20, 21],
      [5, 25, 21],
    ]);
    expect(result.generation).toBe(7);
    expect(result.fontLists).toEqual(['"Inter"']);
  });

  it('takes the widest line for width null, clamps left at 0 and keeps empty lines at the point', () => {
    const text = 'abcd\n\nab';
    const graphemes = row(text, 5);
    const lines = assignLines(graphemes, text.length);
    const metrics = [0, 12, 24].map((top) => ({ top, baseline: top + 9 }));
    const center = assembleLayout({
      ...base,
      request: request({ runs: [{ text, family: 'Inter', size: 10 }], align: 'center' }),
      graphemes,
      lines,
      metrics,
      blockHeight: 36,
    });
    expect(center.width).toBe(20);
    expect(center.lines.map((line) => [line.left, line.width])).toEqual([
      [0, 20],
      [10, 0],
      [5, 10],
    ]);
    const narrow = assembleLayout({
      ...base,
      request: request({ runs: [{ text, family: 'Inter', size: 10 }], width: 8, align: 'right' }),
      graphemes,
      lines,
      metrics,
      blockHeight: 36,
    });
    expect(narrow.lines.map((line) => line.left)).toEqual([0, 8, 0]);
  });

  it('keeps line widths non-negative under negative advances', () => {
    const graphemes = [
      grapheme(0, '가', { left: 0, top: 0, width: 4, height: 10 }),
      grapheme(1, 'a', { left: 3, top: 0, width: 1, height: 10 }),
    ];
    const lines = assignLines(graphemes, 2);
    const result = assembleLayout({
      ...base,
      request: request({ runs: [{ text: '가a', family: 'Inter', size: 10 }], letterSpacing: -0.6 }),
      graphemes,
      lines,
      metrics: [{ top: 0, baseline: 9 }],
      blockHeight: 12,
    });
    // The M6a-L1 example: advances 4 and −1, width 3 though the furthest reach is 4.
    expect(result.clusters.map((cluster) => [cluster.x, cluster.advance])).toEqual([
      [0, 4],
      [4, -1],
    ]);
    expect(result.lines[0]!.width).toBe(3);
    const negative = assembleLayout({
      ...base,
      request: request({ runs: [{ text: 'a', family: 'Inter', size: 10 }], letterSpacing: -1 }),
      graphemes: [grapheme(0, 'a', { left: -5, top: 0, width: 5, height: 10 })],
      lines: [{ start: 0, end: 1, graphemes: [0] }],
      metrics: [{ top: 0, baseline: 9 }],
      blockHeight: 12,
    });
    expect(negative.lines[0]!.width).toBe(0);
    expect(negative.width).toBe(0);
    expect(negative.clusters[0]).toMatchObject({ x: 0, advance: -5 });
  });

  it('falls back to rect heights, the previous bottom and 0.8 × height', () => {
    const text = 'ab\n';
    const graphemes = [
      grapheme(0, 'a', { left: 0, top: 1, width: 5, height: 10 }),
      grapheme(1, 'b', { left: 5, top: 0, width: 5, height: 14 }, 1),
      grapheme(2, '\n', null, 1),
    ];
    const lines = assignLines(graphemes, text.length);
    const result = assembleLayout({
      ...base,
      fontLists: ['"Inter"', '"Inter"'],
      request: request({
        runs: [
          { text: 'a', family: 'Inter', size: 10 },
          { text: 'b\n', family: 'Inter', size: 20 },
        ],
        lineHeight: 1.5,
      }),
      graphemes,
      lines,
      metrics: null,
      blockHeight: 99,
    });
    expect(result.lines).toEqual([
      { start: 0, end: 2, top: 0, height: 14, baseline: 0.8 * 14, left: 0, width: 10 },
      // The empty last line: lineHeight × the size of the run at its offset (the last run).
      { start: 3, end: 3, top: 14, height: 30, baseline: 14 + 0.8 * 30, left: 0, width: 0 },
    ]);
    expect(result.height).toBe(44);
    expect(result.clusters.map((cluster) => cluster.run)).toEqual([0, 1]);
  });

  it('cuts a 40-unit grapheme: the first piece has the advance, later ones 0', () => {
    const text = `a${'́'.repeat(39)}`;
    const graphemes = [grapheme(0, text, { left: 0, top: 0, width: 6, height: 10 })];
    const result = assembleLayout({
      ...base,
      request: request({ runs: [{ text, family: 'Inter', size: 10 }] }),
      graphemes,
      lines: assignLines(graphemes, 40),
      metrics: [{ top: 0, baseline: 9 }],
      blockHeight: 12,
    });
    expect(result.clusters.map(({ start, end, x, advance }) => [start, end, x, advance])).toEqual([
      [0, 32, 0, 6],
      [32, 40, 0, 0],
    ]);
  });

  it('hangs U+0020 and U+3000, not NBSP', () => {
    expect([' ', '　', ' ', ' ', 'a'].map(isHangingSpace)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});

// --- the port over a document shim --------------------------------------------------------------

type Outcome = 'loaded' | 'error';

class ShimFontFace {
  static created: ShimFontFace[] = [];
  static throwOnCreate = false;
  readonly settle: (outcome: Outcome) => void;
  private readonly settled: Promise<void>;
  constructor(
    readonly family: string,
    readonly source: string | ArrayBuffer,
    readonly descriptors?: FontFaceDescriptors,
  ) {
    if (ShimFontFace.throwOnCreate) throw new SyntaxError('bad source');
    let settle: (outcome: Outcome) => void = () => {};
    this.settled = new Promise((resolve, reject) => {
      settle = (outcome) => (outcome === 'loaded' ? resolve() : reject(new Error('load')));
    });
    this.settle = settle;
    ShimFontFace.created.push(this);
  }
  load(): Promise<void> {
    return this.settled;
  }
}

class ShimFontSet extends EventTarget {
  readonly faces = new Set<unknown>();
  add(face: unknown): void {
    this.faces.add(face);
  }
  delete(face: unknown): void {
    this.faces.delete(face);
  }
}

class ShimMediaQueryList extends EventTarget {
  constructor(readonly media: string) {
    super();
  }
}

function shim() {
  const fonts = new ShimFontSet();
  const queries: ShimMediaQueryList[] = [];
  const view = {
    devicePixelRatio: 1,
    FontFace: ShimFontFace,
    matchMedia(media: string) {
      const query = new ShimMediaQueryList(media);
      queries.push(query);
      return query;
    },
  };
  const document = { nodeType: 9, defaultView: view, fonts } as unknown as Document;
  return { document, fonts, view, queries };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('M6a-U4 createTextDom options', () => {
  it('rejects a non-Document, a bad lang and bad fallback families with TypeError', () => {
    const { document } = shim();
    const invalid: unknown[] = [
      undefined,
      {},
      { document: {} },
      { document: { nodeType: 9, defaultView: null } },
      { document, lang: '' },
      { document, lang: 'ko_KR' },
      { document, fallbackFamilies: 'Inter' },
      { document, fallbackFamilies: [''] },
      { document, fallbackFamilies: ['a\n'] },
      // 4 × (2 + 2 + 46) = 200 is the limit; one more character exceeds it.
      {
        document,
        fallbackFamilies: ['x'.repeat(46), 'x'.repeat(46), 'x'.repeat(46), 'x'.repeat(47)],
      },
    ];
    for (const options of invalid) {
      expect(() => createTextDom(options as Parameters<typeof createTextDom>[0])).toThrow(
        TypeError,
      );
    }
    const atLimit = createTextDom({ document, fallbackFamilies: Array(4).fill('x'.repeat(46)) });
    expect(atLimit.portVersion).toBe(0);
    expect(atLimit.fallbacks).toBe(0);
    atLimit.dispose();
  });
});

describe('M6a-U4 generation sources (M6a-L3)', () => {
  it('increases across instances and on font-set and resolution events', async () => {
    const { document, fonts, view, queries } = shim();
    const first = createTextDom({ document });
    const second = createTextDom({ document });
    expect(second.generation).toBeGreaterThan(first.generation);
    const calls: number[] = [];
    first.subscribe(() => calls.push(first.generation));
    const before = first.generation;
    fonts.dispatchEvent(new Event('loadingdone'));
    const afterFirst = first.generation;
    fonts.dispatchEvent(new Event('loadingerror'));
    // V-21 (section 4.1): both increment at once; one dispatch on a later task carries both.
    expect(afterFirst).toBeGreaterThan(before);
    expect(first.generation).toBeGreaterThan(afterFirst);
    expect(calls).toHaveLength(0);
    await flush();
    expect(calls).toEqual([first.generation]);
    fonts.dispatchEvent(new Event('loadingdone'));
    await flush();
    expect(calls).toHaveLength(2);
    expect(calls[1]!).toBeGreaterThan(calls[0]!);
    // Both instances listen; the realm counter keeps every value distinct.
    expect(second.generation).not.toBe(first.generation);
    // A resolution change, re-armed for the new ratio.
    expect(queries.map((query) => query.media)).toEqual([
      '(resolution: 1dppx)',
      '(resolution: 1dppx)',
    ]);
    view.devicePixelRatio = 1.25;
    queries[0]!.dispatchEvent(new Event('change'));
    await flush();
    expect(calls).toHaveLength(3);
    expect(queries[2]!.media).toBe('(resolution: 1.25dppx)');
    queries[0]!.dispatchEvent(new Event('change'));
    await flush();
    expect(calls).toHaveLength(3);
    queries[2]!.dispatchEvent(new Event('change'));
    await flush();
    expect(calls).toHaveLength(4);
    first.dispose();
    second.dispose();
  });

  it('registers a bold or italic face with its descriptors (V49-L2)', () => {
    const { document } = shim();
    const dom = createTextDom({ document });
    ShimFontFace.created = [];
    const source = { url: 'a.woff2' };
    void dom.registerFont({ family: 'F', source });
    void dom.registerFont({ family: 'F', source, italic: false });
    void dom.registerFont({ family: 'F', source, weight: 700 });
    void dom.registerFont({ family: 'F', source, italic: true });
    void dom.registerFont({ family: 'F', source, weight: 700, italic: true });
    expect(ShimFontFace.created.map((face) => face.descriptors)).toEqual([
      undefined,
      undefined,
      { weight: '700' },
      { style: 'italic' },
      { weight: '700', style: 'italic' },
    ]);
    expect(() => dom.registerFont({ family: 'F', source, bold: true } as never)).toThrow(TypeError);
    // V70-L1: any weight from 1 to 1000, or a variable font's range.
    ShimFontFace.created = [];
    for (const weight of [1, 450, 1000, [100, 900], [400, 400]] as const) {
      void dom.registerFont({ family: 'F', source, weight });
    }
    expect(ShimFontFace.created.map((face) => face.descriptors?.weight)).toEqual([
      '1',
      '450',
      '1000',
      '100 900',
      '400',
    ]);
    for (const weight of [0, 1001, 400.5, '700', null, [900, 100], [100], [0, 900]]) {
      expect(
        () => dom.registerFont({ family: 'F', source, weight } as never),
        JSON.stringify(weight),
      ).toThrow(TypeError);
    }
    dom.dispose();
  });

  it('registers a font: a registry and a settle increment, one dispatch after the settle', async () => {
    const { document, fonts } = shim();
    const dom = createTextDom({ document });
    let bumps = 0;
    dom.subscribe(() => (bumps += 1));
    ShimFontFace.created = [];
    const loaded = dom.registerFont({ family: 'My "Face"', source: { url: 'a b".woff2' } });
    const face = ShimFontFace.created[0]!;
    // The family goes to FontFace as the raw name; the URL as one escaped CSS string.
    expect(face.family).toBe('My "Face"');
    expect(face.source).toBe('url("a b\\".woff2")');
    expect(fonts.faces.has(face)).toBe(true);
    // V-21 (section 4.1): the add increments at once; its dispatch waits for the settle.
    const atAdd = dom.generation;
    await flush();
    expect(bumps).toBe(0);
    face.settle('loaded');
    await expect(loaded).resolves.toBe('loaded');
    expect(dom.generation).toBeGreaterThan(atAdd);
    await flush();
    expect(bumps).toBe(1);

    const bytes = new ArrayBuffer(4);
    const failed = dom.registerFont({ family: 'Bytes', source: { bytes } });
    expect(ShimFontFace.created[1]!.source).toBe(bytes);
    ShimFontFace.created[1]!.settle('error');
    await expect(failed).resolves.toBe('error');
    await flush();
    expect(bumps).toBe(2);

    ShimFontFace.throwOnCreate = true;
    await expect(dom.registerFont({ family: 'Bad', source: { url: 'x' } })).resolves.toBe('error');
    ShimFontFace.throwOnCreate = false;
    await flush();
    expect(bumps).toBe(2);

    expect(() => dom.registerFont({ family: '', source: { url: 'x' } })).toThrow(TypeError);
    for (const source of [
      null,
      {},
      { url: '' },
      { url: 1 },
      { bytes: new Uint8Array(4) },
      { url: 'x', bytes: new ArrayBuffer(1) },
    ]) {
      expect(() => dom.registerFont({ family: 'F', source: source as { url: string } })).toThrow(
        TypeError,
      );
    }
    dom.dispose();
  });
});

describe('M6a-U4 dispose (section 4)', () => {
  it('removes listeners and faces; generation stays; layout throws Error', async () => {
    const { document, fonts, queries } = shim();
    const dom = createTextDom({ document });
    let bumps = 0;
    dom.subscribe(() => (bumps += 1));
    ShimFontFace.created = [];
    const pending = dom.registerFont({ family: 'Late', source: { url: 'late.woff2' } });
    const pendingError = dom.registerFont({ family: 'Late2', source: { url: 'late2.woff2' } });
    // Two increments, their dispatch held by the pending faces; dispose cancels it.
    expect(bumps).toBe(0);
    const generation = dom.generation;
    dom.dispose();
    dom.dispose();
    expect(fonts.faces.size).toBe(0);
    fonts.dispatchEvent(new Event('loadingdone'));
    queries[0]!.dispatchEvent(new Event('change'));
    ShimFontFace.created[0]!.settle('loaded');
    // In flight at dispose: 'error', whatever the load did (review r1 N2).
    await expect(pending).resolves.toBe('error');
    ShimFontFace.created[1]!.settle('error');
    await expect(pendingError).resolves.toBe('error');
    await flush();
    expect(bumps).toBe(0);
    expect(dom.generation).toBe(generation);
    let thrown: unknown = null;
    try {
      dom.layout(request());
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(thrown).not.toBeInstanceOf(TypeError);
    const off = dom.subscribe(() => (bumps += 1));
    expect(off).toBeTypeOf('function');
    off();
    await expect(dom.registerFont({ family: 'After', source: { url: 'x' } })).resolves.toBe(
      'error',
    );
    expect(ShimFontFace.created).toHaveLength(2);
    // Another instance keeps counting above the disposed one.
    const next = createTextDom({ document });
    expect(next.generation).toBeGreaterThan(generation);
    next.dispose();
  });
});

describe('V-21 one dispatch per registration (contract, section 4.1)', () => {
  const event = (type: string, faces?: readonly ShimFontFace[]) =>
    Object.assign(new Event(type), faces === undefined ? {} : { fontfaces: faces });

  function setup() {
    const env = shim();
    const dom = createTextDom({ document: env.document });
    const seen: number[] = [];
    dom.subscribe(() => seen.push(dom.generation));
    ShimFontFace.created = [];
    return { ...env, dom, seen };
  }

  for (const source of [{ url: 'a.woff2' }, { bytes: new ArrayBuffer(4) }]) {
    for (const order of ['settle-first', 'loadingdone-first'] as const) {
      it(`dispatches once for a ${'url' in source ? 'URL' : 'bytes'} face, ${order}`, async () => {
        const { dom, fonts, seen } = setup();
        const before = dom.generation;
        const loaded = dom.registerFont({ family: 'F', source });
        const face = ShimFontFace.created[0]!;
        const own = event('loadingdone', [face]);
        if (order === 'loadingdone-first') fonts.dispatchEvent(own);
        face.settle('loaded');
        await loaded;
        if (order === 'settle-first') fonts.dispatchEvent(own);
        await flush();
        await flush();
        // The add and the settle increment; this port's own loadingdone is redundant.
        expect(seen).toEqual([dom.generation]);
        expect(dom.generation - before).toBe(2);
        dom.dispose();
      });
    }
  }

  it('holds for two faces in flight until the last settles', async () => {
    const { dom, seen } = setup();
    const a = dom.registerFont({ family: 'A', source: { url: 'a' } });
    const b = dom.registerFont({ family: 'B', source: { url: 'b' } });
    ShimFontFace.created[0]!.settle('loaded');
    await a;
    await flush();
    expect(seen).toEqual([]);
    ShimFontFace.created[1]!.settle('error');
    await b;
    await flush();
    expect(seen).toEqual([dom.generation]);
    dom.dispose();
  });

  it('dispatches at the 3,000 ms cap, then again at the settle', async () => {
    vi.useFakeTimers();
    try {
      const { dom, seen } = setup();
      const loaded = dom.registerFont({ family: 'Slow', source: { url: 's' } });
      vi.advanceTimersByTime(HOLD_CAP_MS - 1);
      expect(seen).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(seen).toHaveLength(1);
      // The settle after the cap dispatches again.
      ShimFontFace.created[0]!.settle('loaded');
      await loaded;
      vi.advanceTimersByTime(0);
      expect(seen).toEqual([seen[0], dom.generation]);
      dom.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('dispatches a foreign loadingdone on its own, and holds one during a pending load', async () => {
    const { dom, fonts, seen } = setup();
    const before = dom.generation;
    const foreign = new ShimFontFace('UI', 'ui');
    fonts.dispatchEvent(event('loadingdone', [foreign]));
    await flush();
    expect(seen).toHaveLength(1);
    const loaded = dom.registerFont({ family: 'F', source: { url: 'f' } });
    fonts.dispatchEvent(event('loadingdone', [foreign]));
    // Mixed lists are foreign too.
    fonts.dispatchEvent(event('loadingerror', [foreign, ShimFontFace.created.at(-1)!]));
    await flush();
    expect(seen).toHaveLength(1);
    ShimFontFace.created.at(-1)!.settle('loaded');
    await loaded;
    await flush();
    expect(seen).toEqual([seen[0], dom.generation]);
    // Foreign, add, foreign, mixed (foreign), settle: five increments.
    expect(dom.generation - before).toBe(5);
    dom.dispose();
  });

  it('holds a dispatch already scheduled when a hold starts (both orders)', async () => {
    // A DPR change, then a registration in the same task.
    const first = setup();
    first.queries[0]!.dispatchEvent(new Event('change'));
    const loaded = first.dom.registerFont({ family: 'F', source: { url: 'f' } });
    await flush();
    expect(first.seen).toEqual([]);
    ShimFontFace.created[0]!.settle('loaded');
    await loaded;
    await flush();
    expect(first.seen).toEqual([first.dom.generation]);
    first.dom.dispose();
    // A settled registration, then the next one at once: one dispatch for both.
    const second = setup();
    const a = second.dom.registerFont({ family: 'A', source: { url: 'a' } });
    ShimFontFace.created[0]!.settle('loaded');
    await a;
    const b = second.dom.registerFont({ family: 'B', source: { url: 'b' } });
    await flush();
    expect(second.seen).toEqual([]);
    ShimFontFace.created[1]!.settle('loaded');
    await b;
    await flush();
    expect(second.seen).toEqual([second.dom.generation]);
    second.dom.dispose();
  });

  it('runs the cap from the first add, and a new add after the cap starts a new one', () => {
    vi.useFakeTimers();
    try {
      const { dom, seen } = setup();
      void dom.registerFont({ family: 'A', source: { url: 'a' } });
      vi.advanceTimersByTime(1_000);
      void dom.registerFont({ family: 'B', source: { url: 'b' } });
      vi.advanceTimersByTime(HOLD_CAP_MS - 1_000);
      expect(seen).toHaveLength(1);
      // A and B still pending, released by the cap; C starts a new hold and a new cap.
      void dom.registerFont({ family: 'C', source: { url: 'c' } });
      vi.advanceTimersByTime(HOLD_CAP_MS - 1);
      expect(seen).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(seen).toHaveLength(2);
      dom.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('dispatches a DPR change alone, and holds one during a pending load', async () => {
    const { dom, queries, seen } = setup();
    queries[0]!.dispatchEvent(new Event('change'));
    await flush();
    expect(seen).toHaveLength(1);
    const loaded = dom.registerFont({ family: 'F', source: { url: 'f' } });
    queries[1]!.dispatchEvent(new Event('change'));
    await flush();
    expect(seen).toHaveLength(1);
    ShimFontFace.created[0]!.settle('loaded');
    await loaded;
    await flush();
    expect(seen).toHaveLength(2);
    dom.dispose();
  });

  it('cancels a held dispatch on dispose', () => {
    vi.useFakeTimers();
    try {
      const { dom, seen } = setup();
      void dom.registerFont({ family: 'F', source: { url: 'f' } });
      dom.dispose();
      vi.advanceTimersByTime(HOLD_CAP_MS * 2);
      expect(seen).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('runs no listener inside an event, and reads the new generation in the gap', async () => {
    const { dom, fonts, seen } = setup();
    const before = dom.generation;
    fonts.dispatchEvent(new Event('loadingdone'));
    expect(seen).toEqual([]);
    // `generation` read between the increment and its dispatch already has the new value.
    const generation = dom.generation;
    expect(generation).toBeGreaterThan(before);
    await flush();
    expect(seen).toEqual([generation]);
    dom.dispose();
  });
});

describe('V-21 changedSince over the log (contract, section 4.2)', () => {
  it('names the registered family, a foreign face family, "all" for DPR, and [] for none', async () => {
    const { document, fonts, queries } = shim();
    const dom = createTextDom({ document });
    ShimFontFace.created = [];
    const start = dom.generation;
    expect(dom.changedSince!(start)).toEqual([]);
    const loaded = dom.registerFont({ family: 'My Face', source: { url: 'a' } });
    const afterAdd = dom.generation;
    expect(dom.changedSince!(start)).toEqual(['My Face']);
    ShimFontFace.created[0]!.settle('loaded');
    await loaded;
    expect(dom.changedSince!(afterAdd)).toEqual(['My Face']);
    const beforeForeign = dom.generation;
    fonts.dispatchEvent(
      Object.assign(new Event('loadingdone'), { fontfaces: [new ShimFontFace('UI Font', 'u')] }),
    );
    expect(dom.changedSince!(beforeForeign)).toEqual(['UI Font']);
    expect(dom.changedSince!(start)).toEqual(['My Face', 'UI Font']);
    // A font-set event with no face list, and a DPR change, affect everything.
    const beforeAll = dom.generation;
    fonts.dispatchEvent(new Event('loadingdone'));
    expect(dom.changedSince!(beforeAll)).toBeNull();
    const beforeDpr = dom.generation;
    queries[0]!.dispatchEvent(new Event('change'));
    expect(dom.changedSince!(beforeDpr)).toBeNull();
    // Older than the port, or not a safe integer: all.
    expect(dom.changedSince!(start - 1)).toBeNull();
    expect(dom.changedSince!(Number.NaN)).toBeNull();
    expect(dom.changedSince!(dom.generation)).toEqual([]);
    dom.dispose();
  });

  it('keeps the last CHANGE_LOG_SIZE increments; older generations read as all', async () => {
    const { document } = shim();
    const dom = createTextDom({ document });
    ShimFontFace.created = [];
    const start = dom.generation;
    // Each registration increments twice (add, settle).
    for (let index = 0; index < CHANGE_LOG_SIZE / 2; index += 1) {
      const pending = dom.registerFont({ family: `F${index}`, source: { url: 'x' } });
      ShimFontFace.created.at(-1)!.settle('loaded');
      await pending;
    }
    expect(dom.changedSince!(start)).toHaveLength(CHANGE_LOG_SIZE / 2);
    const pending = dom.registerFont({ family: 'Last', source: { url: 'x' } });
    expect(dom.changedSince!(start)).toBeNull();
    ShimFontFace.created.at(-1)!.settle('loaded');
    await pending;
    dom.dispose();
  });
});
