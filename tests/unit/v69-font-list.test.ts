import { createEditor, type DocumentV8 } from '@vector-studio/editor-core';
import { EditorProvider, PropertySections } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  cssFamily,
  documentFamilies,
  fontList,
  matchFonts,
  typedFont,
  type FontList,
} from '../../packages/ui/src/font-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-69 contract (docs/plans/viz-v69-font-list-contract.md), V69-A1 and A2.

const drawn = new Set(['arial', 'arial black', 'malgun gothic', 'noto sans']);
const canDraw = (family: string) => drawn.has(family.toLowerCase());
const names = (entries: FontList['all']) => entries.map((entry) => entry.family);
const list = (installed: readonly string[] | null = null, used: readonly string[] = []) =>
  fontList({ used, web: ['Brand Sans'], installed, canDraw });

describe('V69-F2 the list', () => {
  it('keeps the common families the browser can draw, with the web fonts, sorted', () => {
    expect(names(list().all)).toEqual([
      'Arial',
      'Arial Black',
      'Brand Sans',
      'Malgun Gothic',
      'Noto Sans',
    ]);
  });

  it('marks a document family that cannot be drawn', () => {
    expect(list(null, ['Ghost', 'arial', 'Brand Sans']).used).toEqual([
      { family: 'arial', missing: false },
      { family: 'Brand Sans', missing: false },
      { family: 'Ghost', missing: true },
    ]);
  });

  it('replaces the common families by the installed ones, once per name', () => {
    const all = list(['Zed', 'Alpha', 'alpha', 'brand sans'], ['Zed']);
    expect(names(all.all)).toEqual(['Alpha', 'Brand Sans', 'Zed']);
    expect(all.used).toEqual([{ family: 'Zed', missing: false }]);
  });

  it('reads the families of every text layer once', () => {
    const run = (family: string) => ({ text: 'a', family });
    const document = {
      nodes: {
        a: { type: 'text', runs: [run('Inter'), run('Arial')] },
        b: { type: 'rectangle' },
        c: { type: 'text', runs: [run('inter')] },
      },
    } as unknown as DocumentV8;
    expect(documentFamilies(document)).toEqual(['Arial', 'Inter']);
  });

  it('quotes a family for CSS', () => {
    expect(cssFamily('A "b" \\c')).toBe('"A \\"b\\" \\\\c"');
  });
});

describe('V69-F3 the filter', () => {
  it('puts names that start with the text first, in the document spelling', () => {
    const all = list(['Sans One', 'Open Sans', 'Arial'], ['arial']);
    expect(names(matchFonts(all, 'SANS'))).toEqual(['Sans One', 'Brand Sans', 'Open Sans']);
    expect(names(matchFonts(all, 'ari'))).toEqual(['arial']);
  });

  it('finds Korean names before and after the installed fonts are known', () => {
    for (const all of [list(), list(['Malgun Gothic', 'Arial'])]) {
      expect(names(matchFonts(all, '맑은'))).toEqual(['Malgun Gothic']);
      expect(names(matchFonts(all, '고딕'))).toEqual(['Malgun Gothic']);
    }
  });
});

describe('V69-F5 typed names', () => {
  it.each([
    ['  ', { kind: 'empty' }],
    [' ARIAL ', { kind: 'name', family: 'Arial' }],
    ['맑은 고딕', { kind: 'name', family: 'Malgun Gothic' }],
    ['ghost', { kind: 'name', family: 'Ghost' }],
    ['mal', { kind: 'search', first: 'Malgun Gothic' }],
    ['Unknown Font', { kind: 'name', family: 'Unknown Font' }],
  ])('%j', (text, expected) => {
    expect(typedFont(text, list(null, ['Ghost']), canDraw)).toEqual(expected);
  });

  it('commits a drawable name that is part of a listed one', () => {
    const all = list(['Noto Sans KR']);
    expect(typedFont('noto sans', all, canDraw)).toEqual({ kind: 'name', family: 'noto sans' });
    expect(typedFont('noto', all, canDraw)).toEqual({ kind: 'search', first: 'Noto Sans KR' });
  });
});

describe('V69-F1 the field', () => {
  const setup = () => {
    const editor = createEditor({ textLayout: createFakeTextLayout() });
    const create = (family: string) => {
      const result = editor.execute({
        type: 'createText',
        frame: { x: 0, y: 0, width: 0, height: 0 },
        runs: [{ text: 'abc', family, size: 16, color: { r: 0, g: 0, b: 0, a: 1 } }],
        sizing: 'autoWidth',
      });
      if (!result.ok) throw new Error(result.code);
      return result.ids[0]!;
    };
    return { editor, ids: [create('Inter'), create('Arial')] };
  };
  const field = (editor: ReturnType<typeof createEditor>) => {
    const html = renderToStaticMarkup(
      createElement(EditorProvider, { editor, children: createElement(PropertySections) }),
    );
    expect(html).not.toContain('role="listbox"');
    return {
      input: /<input[^>]*aria-label="Font family"[^>]*>/u.exec(html)![0],
      button: /<button[^>]*aria-label="Show fonts"[^>]*>/u.exec(html)![0],
    };
  };

  it('is a closed combobox with a button, both in the text edit focus target', () => {
    const { editor, ids } = setup();
    editor.execute({ type: 'setSelection', ids: [ids[0]!] });
    const { input, button } = field(editor);
    for (const part of ['role="combobox"', 'aria-expanded="false"', 'value="Inter"'])
      expect(input).toContain(part);
    expect(/aria-controls="([^"]+)"/u.exec(input)![1]).toBe(
      /aria-controls="([^"]+)"/u.exec(button)![1],
    );
    for (const tag of [input, button]) {
      expect(tag).toContain('data-text-edit-focus=""');
      expect(tag).not.toContain('disabled=""');
    }
  });

  it('is disabled at a caret and for several nodes', () => {
    const { editor, ids } = setup();
    editor.execute({ type: 'enterTextEdit', id: ids[0]!, anchor: 1 });
    for (const tag of Object.values(field(editor))) expect(tag).toContain('disabled=""');
    editor.execute({ type: 'exitTextEdit' });
    editor.execute({ type: 'setSelection', ids });
    const several = field(editor);
    for (const tag of Object.values(several)) expect(tag).toContain('disabled=""');
    expect(several.input).toContain('placeholder="mixed"');
  });
});
