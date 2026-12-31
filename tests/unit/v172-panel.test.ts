import { overridePath, type NamedTextStyle, type OverrideTypography } from '@vector-studio/model';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { EditorProvider, PropertyPanel, UiLocaleProvider } from '../../packages/ui/src/index.js';
import { setInstanceFocus } from '../../packages/ui/src/instance-focus.js';
import { nestedLayer } from '../../packages/ui/src/nested-layers.js';
import {
  typographyCommand,
  typographyControls,
} from '../../packages/ui/src/layer-typography-model.js';
import { layerTextCommand, layerControls } from '../../packages/ui/src/variant-model.js';
import { sectionsOf } from '../support/v146-panel.js';
import { editorOn } from '../support/v147-instances.js';
import { bound, comfy, doc, instance, ok, step, symbol, TOKENS } from '../support/v147-numbers.js';
import { box, rect, text, type Loose } from '../support/v78-layout-documents.js';
import {
  boundTo,
  button,
  freed,
  HEAD,
  inStyle,
  loaded,
  records,
  run,
  TALL,
} from '../support/v172-typography.js';

// V-172 contract (docs/plans/viz-v172-instance-text-style-overrides-contract.md), unit U3, section 7:
// V172-A10 and A11, the group "Text style" of a focused text layer. What a press or a key sends is in
// tests/v172-instance-typography.

const editorOf = (nodes: readonly Loose[], styles: readonly NamedTextStyle[] = [HEAD, TALL]) =>
  editorOn(loaded(nodes, styles));
const controlsAt = (editor: Editor, layer = 'label', id = 'one') =>
  typographyControls(doc(editor), id, layer);
/** The style the menu shows, and whether it offers "None". */
const menu = (editor: Editor, layer = 'label', id = 'one') => {
  const { style, freeable } = controlsAt(editor, layer, id)!;
  return [style, freeable];
};
const shownBy = (record: object) => records({ label: record });

const panel = (
  editor: Editor,
  selection: readonly string[],
  layer: string | null = 'label',
  locale: 'en' | 'ko' = 'en',
) => {
  ok(editor, { type: 'setSelection', ids: [...selection] });
  if (layer !== null) setInstanceFocus(editor, selection[0]!, layer);
  return renderToString(
    createElement(
      EditorProvider,
      { editor },
      createElement(UiLocaleProvider, { locale }, createElement(PropertyPanel)),
    ),
  );
};
/** The group's part of the panel's markup, or null without it. */
const groupOf = (html: string) =>
  /<div role="group"[^>]*data-testid="layer-typography".*?data-testid="layer-typography-reset"[^>]*>[^<]*<\/button>/su.exec(
    html,
  )?.[0] ?? null;
const lines = (
  editor: Editor,
  ...rest: Parameters<typeof panel> extends [Editor, ...infer R] ? R : never
) => sectionsOf(groupOf(panel(editor, ...rest))!).flatMap(({ controls }) => controls);

const NAMES = {
  en: {
    group: 'Text style',
    controls: [
      'Layer text style',
      'Layer font family',
      'Show fonts',
      'Layer font size',
      'Layer font weight',
      'Layer italic',
      'Layer letter spacing',
      'Layer letter spacing unit: percent',
      'Layer line height',
      'Layer line height unit: percent',
      'Reset text style',
    ],
  },
  ko: {
    group: '텍스트 스타일',
    controls: [
      '레이어 텍스트 스타일',
      '레이어 글꼴',
      '글꼴 목록 보기',
      '레이어 글꼴 크기',
      '레이어 글꼴 굵기',
      '레이어 기울임꼴',
      '레이어 자간',
      '레이어 자간 단위: 퍼센트',
      '레이어 줄 높이',
      '레이어 줄 높이 단위: 퍼센트',
      '텍스트 스타일 초기화',
    ],
  },
} as const;

/** The accessible names of the groups and controls in `html`. */
const namesIn = (html: string) =>
  [...html.matchAll(/<(div|input|select|textarea|button)\b[^>]*>([^<]*)/gu)]
    .filter(([tag, kind]) => kind !== 'div' || tag.includes('role="group"'))
    .map(([tag, , content]) => / aria-label="([^"]*)"/u.exec(tag)?.[1] ?? content);

/** A card with the button, and a card `big` with that. */
const deep = (inner: object = {}, outer: object = {}): Loose[] => [
  ...button(),
  symbol('card', box(200, 0, 200, 100), ['btn']),
  instance('btn', 'card', 'button', box(10, 10, 100, 40), inner),
  instance('big', 'p1', 'card', box(200, 200, 200, 100), outer),
];
const DEEP = overridePath(['btn', 'label']);

describe('V172-A10 where the group shows', () => {
  it('for a focused text layer, and for no other layer or selection', () => {
    const nodes = () => [
      symbol('button', box(0, 0, 100, 40), ['label', 'dot']),
      text('label', 'button', box(10, 10, 50, 20), 'Label', {}),
      rect('dot', 'button', box(70, 10, 20, 20)),
      instance('one', 'p1', 'button', box(0, 100, 100, 40)),
      instance('two', 'p1', 'button', box(200, 100, 100, 40)),
      text('free', 'p1', box(400, 0, 50, 20), 'Free', {}),
    ];
    const editor = editorOf(nodes());
    expect(groupOf(panel(editor, ['one']))).not.toBeNull();
    expect(groupOf(panel(editor, ['one'], 'dot'))).toBeNull();
    expect(groupOf(panel(editor, ['one'], 'button'))).toBeNull();
    for (const selection of [['one'], ['one', 'two'], ['free'], ['label'], []]) {
      expect(groupOf(panel(editorOf(nodes()), selection, null)), selection.join()).toBeNull();
    }
    expect(controlsAt(editor, 'dot')).toBeNull();
    expect(controlsAt(editor, 'gone')).toBeNull();
    expect(controlsAt(editor, 'label', 'free')).toBeNull();
  });

  it('for a locked instance too, as its other layer controls', () => {
    const editor = editorOf(button({ locked: true }));
    expect(groupOf(panel(editor, ['one']))).not.toMatch(/<(?:input|select|button)[^>]* disabled=/u);
    step(editor, typographyCommand('one', 'label', { size: 24 }));
  });

  it.each(['en', 'ko'] as const)('every name in %s, none of them twice in the panel', (locale) => {
    const html = panel(editorOf(button()), ['one'], 'label', locale);
    const { group: title, controls } = NAMES[locale];
    expect(namesIn(groupOf(html)!)).toEqual([title, ...controls]);
    const all = namesIn(html);
    for (const name of [title, ...controls]) {
      expect(all.filter((each) => each === name).length, name).toBe(1);
    }
  });
});

describe('V172-A10 what the controls show', () => {
  it('the look in this instance', () => {
    const record = { family: 'Lora', size: 24, weight: 700, italic: true, letterSpacing: 0.05 };
    const editor = editorOf(button(shownBy({ ...record, lineHeight: 1.5 })));
    expect(lines(editor, ['one'])).toEqual([
      'combobox "Layer text style" #layer-text-style = ""',
      'textbox "Layer font family" = "Lora"',
      'button "Show fonts" #font-list-button',
      'textbox "Layer font size" = "24"',
      'combobox "Layer font weight" = "700"',
      'button "Layer italic" #layer-text-italic pressed=true',
      'textbox "Layer letter spacing" = "5"',
      'button "Layer letter spacing unit: percent"',
      'textbox "Layer line height" = "150"',
      'button "Layer line height unit: percent"',
      'button "Reset text style" #layer-typography-reset',
    ]);
    ok(editor, typographyCommand('one', 'label', { lineHeightPx: 30 }));
    expect(lines(editor, ['one'])).toEqual(
      expect.arrayContaining([
        'textbox "Layer line height" = "30"',
        'button "Layer line height unit: px"',
      ]),
    );
  });

  it('mixed for runs that differ, and one value once it is set', () => {
    const runs = [run('One '), run('two', { family: 'Lora', size: 30, weight: 700, italic: true })];
    runs.push(run('three', { letterSpacing: 0.1 }));
    const editor = editorOf(button({}, { runs }));
    const mixed = lines(editor, ['one']).filter((line) => /mixed/u.test(line));
    expect(mixed).toEqual([
      'textbox "Layer font family" mixed = ""',
      'textbox "Layer font size" mixed = ""',
      'combobox "Layer font weight" mixed = ""',
      'button "Layer italic" #layer-text-italic pressed=mixed',
      'textbox "Layer letter spacing" mixed = ""',
    ]);
    ok(editor, typographyCommand('one', 'label', { size: 24 }));
    expect(lines(editor, ['one'])).toContain('textbox "Layer font size" = "24"');
    expect(controlsAt(editor)!.text.runs.map(({ size }) => size)).toEqual([24, 24, 24]);
  });

  it('values of the component’s space in an instance of twice the size', () => {
    const editor = editorOf([
      ...button(),
      instance('twice', 'p1', 'button', box(200, 200, 200, 80), shownBy({ size: 24 })),
    ]);
    expect(lines(editor, ['twice'])).toContain('textbox "Layer font size" = "24"');
  });

  it('the size of the variable in the mode of the place, and a set size over it', () => {
    const label = { ...bound({ fontSize: 'type' }), runs: [run('Label', { size: 10 })] };
    const editor = editorOn(loaded(button(comfy, label), [HEAD], TOKENS));
    expect(lines(editor, ['one'])).toContain('textbox "Layer font size" = "20"');
    ok(editor, typographyCommand('one', 'label', { size: 10 }));
    expect(lines(editor, ['one'])).toContain('textbox "Layer font size" = "10"');
  });

  it('a layer inside a nested instance, under its key', () => {
    const editor = editorOf(deep(shownBy({ family: 'Lora' })));
    step(editor, typographyCommand('big', DEEP, { size: 24 }));
    expect(doc(editor).nodes.big).toMatchObject(records({ [DEEP]: { size: 24 } }));
    expect(lines(editor, ['big'], DEEP)).toEqual(
      expect.arrayContaining([
        'textbox "Layer font family" = "Lora"',
        'textbox "Layer font size" = "24"',
      ]),
    );
  });

  it('the reset stands ready only over a stored record of this instance', () => {
    const ready = (editor: Editor, ...rest: [string[], string?]) =>
      !/aria-disabled="true"[^>]*>Reset text style|layer-typography-reset"[^>]*aria-disabled/u.test(
        groupOf(panel(editor, ...rest))!,
      );
    expect(ready(editorOf(button()), ['one'])).toBe(false);
    expect(
      ready(editorOf(button({ textOverrides: { label: { runs: [run('New')] } } })), ['one']),
    ).toBe(false);
    expect(ready(editorOf(button(shownBy({ size: 24 }))), ['one'])).toBe(true);
    // The nested instance's own record is not this instance's.
    expect(ready(editorOf(deep(shownBy({ size: 24 }))), ['big'], DEEP)).toBe(false);
    const both = deep(shownBy({ size: 24 }), records({ [DEEP]: { weight: 700 } }));
    expect(ready(editorOf(both), ['big'], DEEP)).toBe(true);
  });
});

describe('V172-A10 words and look apart', () => {
  it('new words after a size store the component’s look, and the reset keeps them', () => {
    const editor = editorOf(button());
    step(editor, typographyCommand('one', 'label', { size: 40, weight: 700 }));
    step(editor, layerTextCommand(doc(editor), 'one', 'label', 'New')!);
    expect(doc(editor).nodes.one).toMatchObject({
      textOverrides: { label: { runs: [run('New')] } },
      ...shownBy({ size: 40, weight: 700 }),
    });
    step(editor, typographyCommand('one', 'label', null));
    expect(controlsAt(editor)!.text.runs).toEqual([run('New')]);
    expect(doc(editor).nodes.one).not.toHaveProperty('overrides');
  });

  it('the other models of the layer do not read a record', () => {
    const document = loaded(button(shownBy({ size: 24 })));
    expect(nestedLayer(document, 'one', 'label')!.node).toEqual(document.nodes.label);
    expect(layerControls(document, 'one', 'label')!.node).toEqual(document.nodes.label);
  });
});

describe('V172-A11 the style menu', () => {
  it('without a record: the component’s style while the text looks like it', () => {
    expect(menu(editorOf(button()))).toEqual([null, false]);
    expect(menu(editorOf(button({}, inStyle(HEAD))))).toEqual(['head', false]);
    expect(menu(editorOf(button({}, inStyle(TALL))))).toEqual(['tall', false]);
    const { runs } = inStyle(HEAD);
    const looks: [object, string | null][] = [
      [{ ...runs[0], text: 'New' }, 'head'],
      ...(['family', 'size', 'weight', 'letterSpacing'] as const).map((key): [object, null] => [
        { ...runs[0], [key]: { family: 'Inter', size: 31, weight: 600, letterSpacing: 0.2 }[key] },
        null,
      ]),
    ];
    const { italic: _italic, ...upright } = runs[0]!;
    void _italic;
    looks.push([upright, null]);
    for (const [first, style] of looks) {
      const own = { textOverrides: { label: { runs: [first] } } };
      expect(menu(editorOf(button(own, inStyle(HEAD)))), JSON.stringify(first)).toEqual([
        style,
        false,
      ]);
    }
  });

  it('a bound record: its style, and "None"', () => {
    const editor = editorOf(button(shownBy(boundTo(HEAD)), inStyle(TALL)));
    expect(menu(editor)).toEqual(['head', true]);
    step(editor, typographyCommand('one', 'label', { style: null }));
    expect(menu(editor)).toEqual([null, false]);
    expect(controlsAt(editor)!.stored).toBe(true);
    step(editor, typographyCommand('one', 'label', { style: 'head' }));
    const { id: _id, name: _name, ...style } = { ...HEAD, size: 44 };
    void _id;
    void _name;
    step(editor, { type: 'updateTextStyle', id: 'head', style });
    expect(menu(editor)).toEqual(['head', true]);
    expect(controlsAt(editor)!.text.runs[0]).toMatchObject({ size: 44 });
  });

  it('a free record: "None", also over the component’s style', () => {
    expect(menu(editorOf(button(shownBy({ size: 24 }), inStyle(HEAD))))).toEqual([null, false]);
    expect(menu(editorOf(button(shownBy(freed(boundTo(TALL))), inStyle(HEAD))))).toEqual([
      null,
      false,
    ]);
  });

  it('two holders: the outer record decides, and "None" is for this instance’s own', () => {
    const inner = shownBy(boundTo(HEAD));
    const of = (outer: OverrideTypography | null) =>
      menu(editorOf(deep(inner, outer === null ? {} : records({ [DEEP]: outer }))), DEEP, 'big');
    expect(of(null)).toEqual(['head', false]);
    expect(of({ size: 24 })).toEqual([null, false]);
    expect(of(boundTo(TALL))).toEqual(['tall', true]);
  });

  it('an instance of twice the size shows the style too', () => {
    for (const [more, label] of [
      [shownBy(boundTo(HEAD)), {}],
      [{}, inStyle(HEAD)],
    ] as const) {
      const nodes = [
        ...button({}, label),
        instance('twice', 'p1', 'button', box(200, 200, 200, 80), more),
      ];
      expect(menu(editorOf(nodes), 'label', 'twice')[0]).toBe('head');
    }
  });

  it('lists the styles, with "None" to choose or, while it shows, to read', () => {
    const options = (editor: Editor) =>
      [
        .../<select[^>]*data-testid="layer-text-style".*?<\/select>/su
          .exec(panel(editor, ['one']))![0]
          .matchAll(/<option([^>]*)>([^<]*)/gu),
      ].map(([, more, name]) => `${name}${more!.includes('disabled') ? ' (disabled)' : ''}`);
    expect(options(editorOf(button()))).toEqual(['None (disabled)', 'Head', 'Tall']);
    expect(options(editorOf(button(), []))).toEqual(['None (disabled)']);
    expect(options(editorOf(button({}, inStyle(HEAD))))).toEqual(['Head', 'Tall']);
    expect(options(editorOf(button(shownBy(boundTo(HEAD)))))).toEqual(['None', 'Head', 'Tall']);
  });
});
