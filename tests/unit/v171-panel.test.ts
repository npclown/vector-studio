import { MAX_PREFERRED_VALUES, overridePath, type DocumentV8 } from '@vector-studio/model';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { expandInstance, type Expansion } from '../../packages/editor-core/src/expansion.js';
import { componentRows } from '../../packages/ui/src/component-model.js';
import {
  exposeCommand,
  MAX_PREFERRED,
  preferCommand,
  preferredRows,
  propertyControls,
  propertyValueCommand,
  selectedComponent,
} from '../../packages/ui/src/component-property-model.js';
import { setInstanceFocus } from '../../packages/ui/src/instance-focus.js';
import { EditorProvider, PropertySections, UiLocaleProvider } from '../../packages/ui/src/index.js';
import { exposedLayers } from '../../packages/ui/src/nested-layers.js';
import { overrideCommand } from '../../packages/ui/src/variant-model.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import { sectionsOf } from '../support/v146-panel.js';
import {
  build,
  documentOf,
  editorOn,
  instance,
  nodeOf,
  ok,
  oneStep,
} from '../support/v122-nested.js';
import { symbol } from '../support/v122-nested.js';
import { base, BUTTON } from '../support/v122-properties.js';
import { variables } from '../support/v147-numbers.js';

// V-171 contract (docs/plans/viz-v171-exposed-properties-preferred-values-contract.md), unit U2:
// V171-A09 and A10, the switch "Expose properties" and the sections of exposed instances, and unit
// U3: V171-A12 and A13, the preferred values. Presses are in tests/v171-exposed-preferred.

const key = (...ids: string[]) => overridePath(ids);
const EXPOSED = { exposed: true };
const both = (changes: Record<string, Record<string, unknown>> = {}) =>
  base({
    ...changes,
    btn: { ...EXPOSED, ...changes.btn },
    ico: { ...EXPOSED, ...changes.ico },
  });
/** The sections of instance `id`, as `[key, name]`. */
const sections = (document: DocumentV8, id: string, layer?: string, taken?: string[]) =>
  exposedLayers(document, id, layer, taken).map((entry) => [entry.key, entry.name]);

const markup = (
  editor: Editor,
  selection: readonly string[],
  focus?: readonly [string, string],
  locale: 'en' | 'ko' = 'en',
) => {
  ok(editor, { type: 'setSelection', ids: [...selection] });
  if (focus !== undefined) setInstanceFocus(editor, ...focus);
  return renderToString(
    createElement(
      EditorProvider,
      { editor },
      createElement(UiLocaleProvider, { locale }, createElement(PropertySections)),
    ),
  );
};
const legends = (html: string) => sectionsOf(html).map(({ legend }) => legend);
const controlsOf = (html: string, legend: string) =>
  sectionsOf(html).find((section) => section.legend === legend)?.controls;

describe('V171-A09 the switch', () => {
  it('shows for one nested instance and for no other selection', () => {
    const editor = editorOn(base());
    for (const selection of [['ico'], ['btn']]) {
      expect(markup(editor, selection), selection.join()).toMatch(
        /role="switch"[^>]*data-testid="expose-properties"/u,
      );
    }
    for (const selection of [['one'], ['label'], ['button'], ['chips'], ['ico', 'btn'], []]) {
      expect(markup(editor, selection), selection.join()).not.toContain('expose-properties');
    }
  });

  it('shows without a property or a variant, and follows the document', () => {
    const editor = editorOn(
      build({
        dot: symbol({ a: {} }),
        host: symbol({ in: instance('dot'), box: { type: 'frame', children: {} } }),
      }),
    );
    const row = (locale?: 'ko') =>
      sectionsOf(markup(editor, ['in'], undefined, locale))
        .flatMap(({ controls }) => controls)
        .find((line) => line.includes('#expose-properties'));
    expect(row()).toBe('checkbox "Expose properties" #expose-properties = false');
    expect(row('ko')).toBe('checkbox "속성 노출" #expose-properties = false');
    oneStep(editor, exposeCommand('in', true));
    expect(row()).toBe('checkbox "Expose properties" #expose-properties = true');
    oneStep(editor, exposeCommand('in', false));
    expect(nodeOf(editor, 'in')).not.toHaveProperty('exposed');
    expect(markup(editor, ['box'])).not.toContain('expose-properties');
  });
});

describe('V171-A10 which sections show', () => {
  it('none, one and all levels', () => {
    expect(sections(base(), 'big')).toEqual([]);
    expect(sections(base({ btn: EXPOSED }), 'big')).toEqual([['btn', 'btn']]);
    // An icon that is exposed in a button that is not has none on the card.
    expect(sections(base({ ico: EXPOSED }), 'big')).toEqual([]);
    expect(sections(both(), 'big')).toEqual([
      ['btn', 'btn'],
      [key('btn', 'ico'), 'btn / ico'],
    ]);
    // P6: the button inside the card is an instance too.
    expect(sections(both(), 'btn')).toEqual([['ico', 'ico']]);
    for (const id of ['button', 'label', 'card', 'gone']) expect(sections(both(), id)).toEqual([]);
  });

  it('the sections of the component that a swapped instance shows', () => {
    const document = both({ big: { overrides: { btn: { symbol: 'icon' } } } });
    expect(sections(document, 'big')).toEqual([['btn', 'btn']]);
    // Swapped for a component with an exposed instance of its own, it shows that one.
    const other = build({
      dot: symbol({ a: {} }),
      left: symbol({ x: instance('dot', EXPOSED) }),
      right: symbol({ y: instance('dot', EXPOSED) }),
      host: symbol({ in: instance('left', EXPOSED) }),
      one: instance('host', { overrides: { in: { symbol: 'right' } } }),
    });
    expect(sections(other, 'one')).toEqual([
      ['in', 'in'],
      [key('in', 'y'), 'in / y'],
    ]);
    // The star shows in the button through its swap property.
    const swapped = both({ card: {}, one: { properties: { s: { symbol: 'star' } } } });
    expect(sections(swapped, 'one')).toEqual([['ico', 'ico']]);
  });

  it.each([
    ['its own value', { btn: { visible: false } }],
    ['an override', { big: { overrides: { btn: { visible: false } } } }],
  ])('a button hidden by %s has none, nor has its icon', (_, change) => {
    expect(sections(both(change), 'big')).toEqual([]);
  });

  it('a boolean property hides the icon, an override shows it again, a hidden component hides none', () => {
    const off = { properties: { b: false } };
    expect(sections(both({ one: off }), 'one')).toEqual([]);
    expect(sections(both({ big: { overrides: { btn: off } } }), 'big')).toEqual([['btn', 'btn']]);
    const shown = both({ one: { ...off, overrides: { ico: { visible: true } } } });
    expect(sections(shown, 'one')).toEqual([['ico', 'ico']]);
    const main = both({ icon: { visible: false }, button: { visible: false } });
    expect(sections(main, 'big')).toHaveLength(2);
  });

  it('a hidden frame around it hides it', () => {
    const document = (visible: boolean) =>
      build({
        dot: symbol({ a: {} }),
        host: symbol({
          box: { type: 'frame', visible, children: { in: instance('dot', EXPOSED) } },
        }),
        one: instance('host'),
      });
    expect(sections(document(true), 'one')).toEqual([['in', 'in']]);
    expect(sections(document(false), 'one')).toEqual([]);
  });

  /** The button's icon bound to a boolean that is true in Compact alone. */
  const inModes = (changes: Record<string, Record<string, unknown>> = {}) => ({
    ...both({
      ...changes,
      ico: {
        bindings: { visible: { variable: 'on' } },
        // A stored value is that of the mode of the button.
        visible: (changes.ico?.variableMode ?? changes.button?.variableMode) !== 'comfy',
        ...changes.ico,
      },
    }),
    variables: variables([
      { id: 'on', name: 'on', type: 'boolean', values: { compact: true, comfy: false } },
    ]),
  });

  it('a variable in the mode of the place, over the stored value and under the others', () => {
    const comfy = { variableMode: 'comfy' };
    const of = (one: object) =>
      sections(documentOf(editorOn(inModes({ one: one as Record<string, unknown> }))), 'one');
    expect(of({})).toEqual([['ico', 'ico']]);
    expect(of(comfy)).toEqual([]);
    expect(of({ ...comfy, properties: { b: true } })).toEqual([['ico', 'ico']]);
    expect(of({ properties: { b: false } })).toEqual([]);
    expect(of({ ...comfy, overrides: { ico: { visible: true } } })).toEqual([['ico', 'ico']]);
    // The icon's own mode is that of its visibility too.
    const own = documentOf(editorOn(inModes({ ico: comfy, one: {} })));
    expect(sections(own, 'one')).toEqual(oracle(own, 'one'));
  });

  it('no section for a key of more than 16 IDs', () => {
    const specs: Record<string, ReturnType<typeof symbol>> = { c0: symbol({ leaf: {} }) };
    for (let at = 1; at <= 18; at += 1) {
      specs[`c${at}`] = symbol({ [`i${at}`]: instance(`c${at - 1}`, EXPOSED) });
    }
    const document = build({ ...specs, one: instance('c18') });
    const found = exposedLayers(document, 'one');
    expect(found).toHaveLength(16);
    expect(exposedLayers(document, 'one', found[3]!.key)).toHaveLength(12);
  });

  it('three different names for "Icon (2)", "Icon" and "Icon"', () => {
    const icon = (name: string) => instance('dot', { ...EXPOSED, name });
    const document = (names: string[]) =>
      build({
        dot: symbol({ a: {} }),
        host: symbol(Object.fromEntries(names.map((name, at) => [`i${at}`, icon(name)]))),
        one: instance('host'),
      });
    const names = (list: string[]) => sections(document(list), 'one').map(([, name]) => name);
    expect(names(['Icon (2)', 'Icon', 'Icon'])).toEqual(['Icon (2)', 'Icon', 'Icon (3)']);
    expect(names(['Icon', 'Icon', 'Icon (2)'])).toEqual(['Icon', 'Icon (2)', 'Icon (2) (2)']);
  });

  it('a name below a numbered section starts with that section, not with its namesake', () => {
    const document = build({
      dot: symbol({ a: {} }),
      plain: symbol({ b: {} }),
      icon: symbol({ glyph: instance('dot', EXPOSED) }),
      host: symbol({
        i1: instance('icon', { ...EXPOSED, name: 'Icon' }),
        i2: instance('icon', { ...EXPOSED, name: 'Icon' }),
      }),
      one: instance('host', { overrides: { i1: { symbol: 'plain' } } }),
      two: instance('host'),
    });
    expect(sections(document, 'one').map(([, name]) => name)).toEqual([
      'Icon',
      'Icon (2)',
      'Icon (2) / glyph',
    ]);
    expect(sections(document, 'two').map(([, name]) => name)).toEqual([
      'Icon',
      'Icon / glyph',
      'Icon (2)',
      'Icon (2) / glyph',
    ]);
  });

  it('below a focused button, with its key first and names that start there', () => {
    const document = both({ big: { overrides: { btn: { visible: false } } } });
    expect(sections(document, 'big', 'btn')).toEqual([[key('btn', 'ico'), 'ico']]);
    expect(sections(both(), 'big', 'btn', ['ico'])).toEqual([[key('btn', 'ico'), 'ico (2)']]);
    for (const layer of ['card', key('btn', 'label'), key('btn', 'ico')]) {
      expect(sections(both(), 'big', layer)).toEqual([]);
    }
  });

  /** The sections by the drawn content: an exposed instance whose copies are visible all the way. */
  function oracle(document: DocumentV8, id: string): string[][] {
    const result = expandInstance(document, id);
    if (result === null || !result.ok) throw new Error(`no expansion of ${id}`);
    const out: string[][] = [];
    const inside = ({ children, nodes, nested }: Expansion, ids: string[], above: string) => {
      const visit = (at: string) => {
        const node = nodes.get(at)!;
        if (!node.visible) return;
        if ('children' in node) node.children.forEach(visit);
        if (node.type !== 'instance' || node.exposed !== true) return;
        out.push([key(...ids, at), above + node.name]);
        inside(nested.get(at)!, [...ids, at], `${above}${node.name} / `);
      };
      children.forEach(visit);
    };
    inside(result.expansion, [], '');
    return out;
  }

  it('as the drawn content says, for random values, overrides, modes and variables', () => {
    let shown = 0;
    let left = 0;
    for (let seed = 1; seed <= 400; seed += 1) {
      const next = mulberry32(seed);
      const chance = (p: number) => next() < p;
      const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
      const values = () =>
        chance(0.5)
          ? {
              ...(chance(0.6) ? { b: chance(0.5) } : {}),
              ...(chance(0.4) ? { s: { symbol: pick(['star', 'icon', 'chipS']) } } : {}),
            }
          : {};
      const override = () => ({
        opacity: 0.5,
        ...(chance(0.4) ? { visible: chance(0.6) } : {}),
        ...(chance(0.3) ? { symbol: pick(['star', 'button', 'icon']) } : {}),
        properties: { t: 'x', ...values() },
      });
      const mode = () => (chance(0.4) ? { variableMode: pick(['compact', 'comfy']) } : {});
      const holder = () => ({
        ...mode(),
        properties: { t: 'x', ...values() },
        ...(chance(0.4) ? { overrides: { ico: { ...override(), symbol: 'star' } } } : {}),
      });
      const document = documentOf(
        editorOn(
          inModes({
            button: mode(),
            card: mode(),
            btn: { ...holder(), ...(chance(0.2) ? { visible: false } : {}) },
            ico: chance(0.6) ? mode() : { bindings: undefined, visible: chance(0.7) },
            one: holder(),
            big: {
              ...mode(),
              ...(chance(0.7)
                ? { overrides: { btn: override(), [key('btn', 'ico')]: { visible: chance(0.7) } } }
                : {}),
            },
          }),
        ),
      );
      for (const id of ['one', 'big', 'btn']) {
        const found = sections(document, id);
        expect(found, `seed ${seed} ${id}`).toEqual(oracle(document, id));
        shown += found.length;
        if (found.length === 0) left += 1;
      }
    }
    expect(shown).toBeGreaterThan(400);
    expect(left).toBeGreaterThan(200);
  });
});

describe('V171-A10 the sections in the panel', () => {
  it('stand after "Properties" and before "Layers", and below a focused layer', () => {
    const editor = editorOn(both());
    const component = (html: string) => {
      const all = legends(html);
      return all.slice(all.indexOf('Instance') + 1);
    };
    expect(component(markup(editor, ['one'])).slice(0, 3)).toEqual([
      'Properties',
      'Properties of ico',
      'Layers',
    ]);
    const focused = component(markup(editor, ['big'], ['big', 'btn']));
    expect(focused.slice(0, 7)).toEqual([
      'Properties of btn',
      'Properties of btn / ico',
      'Layers',
      'Nested instance',
      'Layer properties',
      'Properties of ico',
      'Layer overrides',
    ]);
    // Several instances have none.
    expect(legends(markup(editor, ['one', 'two'])).join()).not.toContain('Properties of');
  });

  it("hold what the focused layer's sections hold, with the name of the layer", () => {
    const chip = { symbol: 'chipL', properties: { v: false } };
    const editor = editorOn(both({ one: { overrides: { ico: chip } } }));
    const html = markup(editor, ['one'], ['one', 'ico']);
    const controls = controlsOf(html, 'Properties of ico')!;
    expect(controls).toEqual([
      'combobox "Component of ico" = "chips"',
      'combobox "Variant Size of ico" = "L"',
      'checkbox "Property Dot of ico" = false',
      'button "Reset property Dot of ico"',
    ]);
    const today = [
      ...controlsOf(html, 'Nested instance')!,
      ...controlsOf(html, 'Layer properties')!,
    ];
    const state = (line: string) => line.replace(/^(\w+) "[^"]*"/u, '$1');
    expect(controls.map(state)).toEqual(today.map(state));
    expect(controlsOf(markup(editor, ['one'], undefined, 'ko'), '속성: ico')).toEqual([
      'combobox "컴포넌트: ico" = "chips"',
      'combobox "배리언트 Size: ico" = "L"',
      'checkbox "속성 Dot: ico" = false',
      'button "속성 Dot 초기화: ico"',
    ]);
  });

  it('a component chosen for an instance that follows a swap property is an override', () => {
    const editor = editorOn(both({ one: { properties: { s: { symbol: 'star' } } } }));
    const chosen = () => controlsOf(markup(editor, ['one']), 'Properties of ico')![0];
    expect(chosen()).toBe('combobox "Component of ico" = "star"');
    oneStep(editor, overrideCommand('one', 'ico', { symbol: 'chips' }));
    expect(chosen()).toBe('combobox "Component of ico" = "chips"');
    oneStep(editor, propertyValueCommand('one', 'ico', 'v', false));
    expect(propertyControls(documentOf(editor), 'one', 'ico')).toMatchObject([{ value: false }]);
  });

  it.each([
    ['en', 'Layer'],
    ['ko', '레이어'],
  ] as const)(
    'no name twice for a focused layer called as the word itself (%s)',
    (locale, name) => {
      const editor = editorOn(
        both({
          btn: { name, properties: { t: 'x', b: true, s: { symbol: 'chipS' } } },
          ico: { name },
          big: { overrides: { btn: { properties: { t: 'y', b: true, s: { symbol: 'chipL' } } } } },
        }),
      );
      const found = sectionsOf(markup(editor, ['big'], ['big', 'btn'], locale));
      const words = found.map(({ legend }) => legend).filter((legend) => legend !== '');
      expect(new Set(words).size).toBe(words.length);
      const controls = found.flatMap((section) => section.controls);
      const names = controls
        .filter(
          (line) => !line.includes('#') && /^(?:textbox|combobox|checkbox|button)/u.test(line),
        )
        .map((line) => line.replace(/(?: mixed| disabled)*(?: = .*)?$/u, ''));
      expect(names.length).toBeGreaterThan(20);
      expect(names.filter((line, at) => names.indexOf(line) !== at)).toEqual([]);
    },
  );
});

/** The button's swap property with the preferred entries `preferred`. */
const prefers = (preferred: readonly string[] | undefined, more: Parameters<typeof base>[0] = {}) =>
  base({
    ...more,
    button: {
      properties: BUTTON.map((entry) =>
        entry.id === 's' && preferred !== undefined ? { ...entry, preferred } : entry,
      ),
    },
  });
const listOf = (document: DocumentV8, id = 'button') =>
  document.nodes[id]?.type === 'symbol'
    ? document.nodes[id].properties?.find((entry) => entry.id === 's')?.preferred
    : undefined;

describe('V171-A12 the list of a property', () => {
  const rows = (document: DocumentV8) => componentRows(document, document.pages[0]!.id);
  const shown = (document: DocumentV8) => {
    const { preferred, other } = preferredRows(document, rows(document), listOf(document));
    return [preferred.map(({ id }) => id), other.map(({ id }) => id)];
  };

  it('the preferred ones in their order, then the others in the order of the list', () => {
    const all = rows(base()).map(({ id }) => id);
    expect(all).toEqual(['chips', 'card', 'button', 'star', 'icon']);
    expect(shown(prefers(undefined))).toEqual([[], all]);
    expect(shown(prefers(['icon', 'chips']))).toEqual([
      ['icon', 'chips'],
      ['card', 'button', 'star'],
    ]);
    // A variant stands for its set, and the first of two entries counts.
    expect(shown(prefers(['chipL', 'star', 'chips', 'chipS']))).toEqual([
      ['chips', 'star'],
      ['card', 'button', 'icon'],
    ]);
    // Entries without effect: no node, a layer and an instance.
    expect(shown(prefers(['gone', 'label', 'one']))).toEqual([[], all]);
    expect(shown(prefers([...all].reverse()))).toEqual([[...all].reverse(), []]);
  });

  it('a press appends or removes, and drops an entry without effect', () => {
    const editor = editorOn(prefers(['gone', 'chipL', 'icon', 'chips']));
    const press = (id: string) => {
      const document = documentOf(editor);
      const { preferred } = preferredRows(document, rows(document), listOf(document));
      const component = selectedComponent(document, ['button'])!;
      oneStep(editor, preferCommand(component, 's', preferred, id));
      return listOf(documentOf(editor));
    };
    expect(press('star')).toEqual(['chips', 'icon', 'star']);
    expect(press('icon')).toEqual(['chips', 'star']);
    // A component can prefer itself.
    expect(press('button')).toEqual(['chips', 'star', 'button']);
    for (const id of ['chips', 'star']) press(id);
    expect(press('button')).toBeUndefined();
  });

  it('the menu shows with a swap property alone, and holds as many as the document', () => {
    expect(MAX_PREFERRED).toBe(MAX_PREFERRED_VALUES);
    const editor = editorOn(prefers(['star']));
    for (const [selection, count] of [
      [['button'], 1],
      [['chips'], 0],
      [['chipS'], 0],
      [['card'], 0],
      [['one'], 0],
      [['button', 'card'], 0],
    ] as const) {
      const found = markup(editor, selection).split('data-testid="component-property-preferred"');
      expect(found.length - 1, selection.join()).toBe(count);
    }
    const menu = (locale: 'en' | 'ko') =>
      menuOf(
        markup(editor, ['button'], undefined, locale),
        locale === 'en' ? 'Preferred values' : '선호 값',
      );
    expect(menu('en')).toEqual(['*None', 'Kind']);
    expect(menu('ko')).toEqual(['*없음', 'Kind']);
  });
});

/** The options of the menu `name`, a group as `[label, ...options]`, the chosen one with a star. */
function menuOf(html: string, name: string) {
  const select = new RegExp(`<select[^>]* aria-label="${name}".*?</select>`, 'u').exec(html)?.[0];
  if (select === undefined) return null;
  const items = (text: string) =>
    [...text.matchAll(/<option([^>]*)>([^<]*)/gu)].map(
      ([, state, label]) => `${state!.includes('selected') ? '*' : ''}${label!}`,
    );
  const [flat, ...groups] = select.split('<optgroup');
  return [
    ...items(flat!),
    ...groups.map((group) => [/label="([^"]*)"/u.exec(group)![1]!, ...items(group)]),
  ];
}

describe('V171-A13 the menu of a value', () => {
  /** The property's menu in "Properties", in an exposed section and in "Layer properties". */
  const menus = (document: DocumentV8, locale: 'en' | 'ko' = 'en') => {
    const editor = editorOn(document);
    ok(editor, { type: 'setInstanceExposed', ids: ['btn'], exposed: true });
    const own = markup(editor, ['one'], undefined, locale);
    const inner = markup(editor, ['big'], ['big', 'btn'], locale);
    return locale === 'en'
      ? [
          menuOf(own, 'Property Kind'),
          menuOf(inner, 'Property Kind of btn'),
          menuOf(inner, 'Layer property Kind'),
        ]
      : [
          menuOf(own, '속성 Kind'),
          menuOf(inner, '속성 Kind: btn'),
          menuOf(inner, '레이어 속성 Kind'),
        ];
  };
  const three = (menu: unknown) => [menu, menu, menu];

  it('is flat without a list, and with entries that have no effect', () => {
    const today = ['chips', 'card', 'button', 'star', '*icon'];
    expect(menus(prefers(undefined))).toEqual(three(today));
    expect(menus(prefers(['gone', 'label']))).toEqual(three(today));
  });

  it('has the two groups, with the chosen component in its own', () => {
    expect(menus(prefers(['star', 'chipL', 'gone', 'chips']))).toEqual(
      three([
        ['Preferred', 'star', 'chips'],
        ['Other components', 'card', 'button', '*icon'],
      ]),
    );
    expect(menus(prefers(['star', 'icon']), 'ko')).toEqual(
      three([
        ['선호', 'star', '*icon'],
        ['다른 컴포넌트', 'chips', 'card', 'button'],
      ]),
    );
    expect(menus(prefers(['icon', 'star', 'button', 'card', 'chips']))).toEqual(
      three([['Preferred', '*icon', 'star', 'button', 'card', 'chips']]),
    );
  });

  it('keeps "None" first where no layer follows the property', () => {
    const document = prefers(['star'], { ico: { propertyRefs: { visible: 'b' } } });
    expect(menuOf(markup(editorOn(document), ['one']), 'Property Kind')).toEqual([
      '*None',
      ['Preferred', 'star'],
      ['Other components', 'chips', 'card', 'button', 'icon'],
    ]);
  });
});
