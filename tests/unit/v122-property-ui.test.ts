import { overridePath, type DocumentV8, type InstanceNodeV8 } from '@vector-studio/model';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Editor } from '../../packages/editor-core/src/index.js';
import {
  addDefinitionCommand,
  layerReferences,
  newReferenceCommand,
  propertyControls,
  propertyValueCommand,
  referenceCommand,
  removeDefinitionCommand,
  renameDefinitionCommand,
  selectedComponent,
} from '../../packages/ui/src/component-property-model.js';
import { setInstanceFocus } from '../../packages/ui/src/instance-focus.js';
import { nestedLayer, nestedRuns } from '../../packages/ui/src/nested-layers.js';
import { EditorProvider, PropertySections } from '../../packages/ui/src/index.js';
import {
  addPropertyCommand,
  instanceLayers,
  overrideCommand,
  renamePropertyCommand,
  resetLayerAction,
  selectedSet,
  shownComponent,
} from '../../packages/ui/src/variant-model.js';
import { documentOf, editorOn, nodeOf, ok, oneStep } from '../support/v122-nested.js';
import { base, BUTTON, property, run, shown } from '../support/v122-properties.js';

// V-122 unit U6 (docs/plans/viz-v122-nested-instances-component-properties-contract.md, section 7,
// V122-U3 to U5): the property panel's models and markup for component properties (V122-A27).

const key = (...ids: string[]) => overridePath(ids);
const component = (editor: Editor, id: string) => selectedComponent(documentOf(editor), [id])!;
const propertiesOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as { properties?: unknown }).properties;
const refsOf = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as { propertyRefs?: unknown }).propertyRefs;
const controls = (editor: Editor, id: string, layer?: string) =>
  propertyControls(documentOf(editor), id, layer);
const value = (...args: Parameters<typeof propertyValueCommand>) => propertyValueCommand(...args);

describe('V122-U3 the properties of a component', () => {
  it('a component, a set and a variant, which stands for its set', () => {
    const editor = editorOn(base());
    expect(component(editor, 'button').id).toBe('button');
    expect(component(editor, 'chips').id).toBe('chips');
    expect(component(editor, 'chipL').id).toBe('chips');
    const document = documentOf(editor);
    for (const selection of [[], ['one'], ['label'], ['zz'], ['button', 'star']]) {
      expect(selectedComponent(document, selection)).toBeNull();
    }
  });

  it('adds under the first free name, renames and removes', () => {
    const editor = editorOn(base());
    const add = (id: string) =>
      oneStep(editor, addDefinitionCommand(documentOf(editor), component(editor, id), 'text'));
    add('star');
    add('star');
    expect(propertiesOf(editor, 'star')).toEqual([
      property('n1', 'Property 1', 'text'),
      property('n2', 'Property 2', 'text'),
    ]);
    const rename = (id: string, name: string, to: string) =>
      renameDefinitionCommand(documentOf(editor), component(editor, id), name, to);
    oneStep(editor, rename('star', 'n1', 'Title')!);
    add('star');
    expect(propertiesOf(editor, 'star')).toMatchObject([
      { name: 'Title' },
      { name: 'Property 2' },
      { name: 'Property 1' },
    ]);
    expect(rename('star', 'n2', '')).toBeNull();
    expect(rename('star', 'n2', '  ')).toBeNull();
    expect(rename('star', 'n2', 'Title')).toBeNull();
    oneStep(editor, removeDefinitionCommand(component(editor, 'star'), 'n2'));
    expect(propertiesOf(editor, 'star')).toMatchObject([{ id: 'n1' }, { id: 'n3' }]);
  });

  it("a set's two kinds of property never share a name", () => {
    const editor = editorOn(
      base({
        chipS: { variant: { 'Property 1': 'S' } },
        chipL: { variant: { 'Property 1': 'L' } },
      }),
    );
    const document = documentOf(editor);
    const set = () => selectedSet(documentOf(editor), ['chips'])!;
    expect(addDefinitionCommand(document, component(editor, 'chipS'), 'boolean')).toEqual({
      type: 'addComponentProperty',
      id: 'chips',
      name: 'Property 2',
      kind: 'boolean',
    });
    expect(renameDefinitionCommand(document, set(), 'v', 'Property 1')).toBeNull();
    expect(renamePropertyCommand(document, set(), 'Property 1', 'Dot')).toBeNull();
    ok(editor, addDefinitionCommand(document, set(), 'boolean'));
    oneStep(editor, addPropertyCommand(documentOf(editor), set()));
    expect(nodeOf(editor, 'chipS')).toMatchObject({
      variant: { 'Property 1': 'S', 'Property 3': 'Default' },
    });
  });
});

describe('V122-U4 what a layer follows', () => {
  const fields = (editor: Editor, id: string) =>
    layerReferences(documentOf(editor), [id])?.fields.map((entry) => [
      entry.field,
      entry.property,
      entry.options.map((option) => option.id),
    ]);

  it('offers the fields of the layer and the properties of their type', () => {
    const editor = editorOn(base());
    expect(fields(editor, 'label')).toEqual([
      ['text', 't', ['t']],
      ['visible', null, ['b']],
    ]);
    expect(fields(editor, 'ico')).toEqual([
      ['visible', 'b', ['b']],
      ['symbol', 's', ['s']],
    ]);
    expect(fields(editor, 'dotL')).toEqual([['visible', 'v', ['v']]]);
    expect(fields(editor, 'dot')).toEqual([['visible', null, []]]);
    for (const id of ['button', 'chips', 'chipS', 'one'])
      expect(fields(editor, id)).toBeUndefined();
    expect(layerReferences(documentOf(editor), ['label', 'hint'])).toBeNull();
  });

  it('a reference without effect reads as none', () => {
    const editor = editorOn(base({ label: { propertyRefs: { text: 'gone', visible: 't' } } }));
    expect(fields(editor, 'label')).toEqual([
      ['text', null, ['t']],
      ['visible', null, ['b']],
    ]);
  });

  it('chooses, clears and makes a property', () => {
    const editor = editorOn(base());
    oneStep(editor, referenceCommand('label', 'visible', 'b'));
    expect(refsOf(editor, 'label')).toEqual({ text: 't', visible: 'b' });
    oneStep(editor, referenceCommand('label', 'text', null));
    expect(refsOf(editor, 'label')).toEqual({ visible: 'b' });
    const [id] = oneStep(
      editor,
      newReferenceCommand(documentOf(editor), component(editor, 'button'), 'label', 'text'),
    );
    expect(propertiesOf(editor, 'button')).toEqual([
      ...BUTTON,
      property(id!, 'Property 1', 'text'),
    ]);
    expect(refsOf(editor, 'label')).toEqual({ text: id, visible: 'b' });
  });
});

describe('V122-U5 the values of an instance', () => {
  it("shows the component's own content until a value is set", () => {
    const editor = editorOn(base());
    expect(controls(editor, 'one')).toEqual([
      { id: 't', name: 'Label', set: false, type: 'text', value: '', own: 'Go!' },
      { id: 'b', name: 'Icon', set: false, type: 'boolean', value: true },
      { id: 's', name: 'Kind', set: false, type: 'instanceSwap', value: 'icon' },
    ]);
    oneStep(editor, value('one', undefined, 't', 'Stop'));
    oneStep(editor, value('one', undefined, 'b', false));
    oneStep(editor, value('one', undefined, 's', { symbol: 'chips' }));
    expect(controls(editor, 'one')).toEqual([
      { id: 't', name: 'Label', set: true, type: 'text', value: 'Stop', own: 'Go!' },
      { id: 'b', name: 'Icon', set: true, type: 'boolean', value: false },
      { id: 's', name: 'Kind', set: true, type: 'instanceSwap', value: 'chips' },
    ]);
    expect(controls(editor, 'two')).toMatchObject([{ set: false }, { set: false }, { set: false }]);
    // An empty text is a value; Reset removes one.
    oneStep(editor, value('one', undefined, 't', ''));
    expect(controls(editor, 'one')[0]).toMatchObject({ set: true, value: '' });
    for (const id of ['t', 'b', 's']) oneStep(editor, value('one', undefined, id, null));
    expect(propertiesOf(editor, 'one')).toBeUndefined();
  });

  it("the properties of a variant's set, and none for another node", () => {
    const editor = editorOn(base({ dotS: { visible: false } }));
    expect(controls(editor, 'small')).toEqual([
      { id: 'v', name: 'Dot', set: false, type: 'boolean', value: false },
    ]);
    expect(controls(editor, 'big')).toEqual([]);
    expect(controls(editor, 'button')).toEqual([]);
  });

  it('a property that no layer follows, and a value of another type', () => {
    const editor = editorOn(
      base({
        ico: { propertyRefs: undefined },
        label: { propertyRefs: undefined },
        hint: { propertyRefs: undefined },
        one: { properties: { t: true, b: 'text' } },
      }),
    );
    expect(controls(editor, 'one')).toEqual([
      { id: 't', name: 'Label', set: false, type: 'text', value: '', own: '' },
      { id: 'b', name: 'Icon', set: false, type: 'boolean', value: true },
      { id: 's', name: 'Kind', set: false, type: 'instanceSwap', value: null },
    ]);
  });

  it('of a nested instance, over the values an inner instance stores', () => {
    const editor = editorOn(base({ btn: { properties: { t: 'Inner', b: false } } }));
    expect(controls(editor, 'big', 'btn')).toMatchObject([
      { set: false, value: '', own: 'Inner' },
      { set: false, value: false },
      { set: false, value: 'icon' },
    ]);
    oneStep(editor, value('big', 'btn', 't', 'Outer'));
    oneStep(editor, value('big', 'btn', 'b', true));
    expect(controls(editor, 'big', 'btn')).toMatchObject([
      { set: true, value: 'Outer', own: 'Inner' },
      { set: true, value: true },
      { set: false },
    ]);
    expect(propertiesOf(editor, 'btn')).toEqual({ t: 'Inner', b: false });
    // Its row is marked, and its Reset clears the values.
    const rows = () => instanceLayers(documentOf(editor), 'big');
    expect(rows().find((row) => row.id === 'btn')).toMatchObject({ overridden: true });
    oneStep(editor, resetLayerAction('big', 'btn').command);
    expect(controls(editor, 'big', 'btn')).toMatchObject([{ set: false }, { set: false }, {}]);
    // A layer that is no nested instance has none.
    expect(controls(editor, 'big', key('btn', 'label'))).toEqual([]);
    // An icon has no properties; swapped for a chip it has the set's.
    expect(controls(editor, 'one', 'ico')).toEqual([]);
    ok(editor, value('one', undefined, 's', { symbol: 'chipL' }));
    expect(controls(editor, 'one', 'ico')).toMatchObject([{ id: 'v', type: 'boolean' }]);
  });
});

describe('V122-U5 the Layers list under property values', () => {
  it('shows the layers of a component that a value swapped in', () => {
    const editor = editorOn(base());
    const rows = () =>
      instanceLayers(documentOf(editor), 'one', new Set(['ico'])).map((row) => row.id);
    expect(rows()).toContain(key('ico', 'dot'));
    ok(editor, value('one', undefined, 's', { symbol: 'star' }));
    expect(rows()).toContain(key('ico', 'dot2'));
    expect(rows()).not.toContain(key('ico', 'dot'));
    expect(shownComponent(documentOf(editor), 'one', 'ico')).toBe('star');
    // An override of the same field wins (V122-Q7).
    ok(editor, overrideCommand('one', 'ico', { symbol: 'chipS' }));
    expect(shownComponent(documentOf(editor), 'one', 'ico')).toBe('chipS');
  });

  it('reads every layer as the expansion shows it, for random values and overrides', () => {
    const generator = (seed: number) => () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    let compared = 0;
    for (let seed = 1; seed <= 300; seed += 1) {
      const next = generator(seed * 7919);
      const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
      const values = () =>
        Object.fromEntries(
          Object.entries({
            b: next() < 0.5,
            s: { symbol: pick(['star', 'icon', 'chipS']) },
            t: pick<string | boolean>(['', 'A', true]),
            v: next() < 0.5,
          }).filter(() => next() < 0.5),
        );
      const icon = () => ({
        ...(next() < 0.5 ? { opacity: 0.75 } : {}),
        ...(next() < 0.3 ? { visible: next() < 0.5 } : {}),
        ...(next() < 0.3 ? { symbol: pick(['star', 'icon', 'chipL']) } : {}),
        properties: values(),
      });
      const inner = () => ({
        properties: values(),
        ...(next() < 0.5 ? { overrides: { ico: icon() } } : {}),
        textOverrides: next() < 0.3 ? { label: { runs: [run('Own')] } } : {},
      });
      const document = documentOf(
        editorOn(
          base({
            btn: inner(),
            one: inner(),
            big: { overrides: { btn: { properties: values() }, [key('btn', 'ico')]: icon() } },
          }),
        ),
      );
      for (const [id, layer] of [['one'], ['big', 'btn']] as const) {
        // The hint has no override, so it shows the text of the control.
        const [control] = propertyControls(document, id, layer);
        if (control?.type !== 'text') throw new Error('no text control');
        const text = control.set ? control.value : control.own === 'Go!' ? 'Hint' : control.own;
        const hint = shown(document, id, layer === undefined ? 'hint' : key(layer, 'hint'));
        expect(hint, `seed ${seed} ${id}`).toMatchObject({ runs: [{ text }] });
      }
      for (const id of ['one', 'big']) {
        const every = new Set(['ico', 'btn', key('btn', 'ico')]);
        for (const { id: layer } of instanceLayers(document, id, every).slice(1)) {
          const expanded = shown(document, id, layer);
          const read = nestedLayer(document, id, layer)!;
          const say = `seed ${seed} ${id} ${layer.replaceAll('\u0000', '/')}`;
          expect([read.node.visible, read.node.opacity], say).toEqual([
            expanded.visible,
            expanded.opacity,
          ]);
          if (expanded.type === 'instance') {
            expect(read.shows, say).toBe(expanded.symbol);
            const { properties = {} } = read.node as InstanceNodeV8;
            expect(properties, say).toEqual(expanded.properties ?? {});
          }
          if (expanded.type === 'text') {
            const texts = nestedRuns(document, id, layer)!.map((each) => each.text);
            expect(texts, say).toEqual(expanded.runs.map((each) => each.text));
          }
          compared += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(2000);
  });
});

describe('V122-A27 the sections in the panel', () => {
  const html = (document: DocumentV8, selection: string[], focus?: [string, string]) => {
    const editor = editorOn(document);
    ok(editor, { type: 'setSelection', ids: selection });
    if (focus !== undefined) setInstanceFocus(editor, ...focus);
    return renderToString(
      createElement(EditorProvider, { editor }, createElement(PropertySections)),
    ).replaceAll('<!-- -->', '');
  };
  /** The markup of the section `legend`, or null. */
  const section = (markup: string, legend: string) =>
    new RegExp(`<fieldset><legend>${legend}</legend>.*?</fieldset>`, 'u').exec(markup)?.[0] ?? null;
  const options = (markup: string) =>
    [...markup.matchAll(/<option[^>]*>([^<]*)<\/option>/gu)].map((match) => match[1]);

  it.each([['button'], ['chips'], ['chipS']])('the list of %s', (id) => {
    const markup = section(html(base(), [id]), 'Component')!;
    // V-171: the menu "Preferred values" of a component with a swap property.
    const preferred = id === 'button' ? ['None', 'Kind'] : [];
    const types = ['Choose a type', 'Text', 'Boolean', 'Instance swap'];
    expect(options(markup)).toEqual([...preferred, ...types]);
    const names = id === 'button' ? ['Label', 'Icon', 'Kind'] : ['Dot'];
    names.forEach((name, index) => {
      expect(markup).toContain(`aria-label="Component property ${index + 1} name"`);
      expect(markup).toContain(`aria-label="Remove component property ${name}"`);
    });
    if (id === 'button') expect(markup).toMatch(/type-0"[^>]*>Text<.*type-2"[^>]*>Instance swap</u);
    // V122-U3: after the variant properties.
    const whole = html(base(), [id]);
    const before = { button: null, chips: 'Properties', chipS: 'Variant properties' }[id];
    if (before !== null) {
      expect(whole.indexOf(`<legend>${before}<`)).toBeGreaterThan(0);
      expect(whole.indexOf(`<legend>${before}<`)).toBeLessThan(whole.indexOf('<legend>Component<'));
    }
  });

  it("a layer's menus", () => {
    const label = section(html(base(), ['label']), 'Component properties')!;
    expect(options(label)).toEqual([
      'None',
      'Label',
      'New property',
      'None',
      'Icon',
      'New property',
    ]);
    const icon = section(html(base(), ['ico']), 'Component properties')!;
    expect(icon).toContain('aria-label="Swap property"');
    expect(icon).not.toContain('aria-label="Text property"');
    expect(section(html(base(), ['one']), 'Component properties')).toBeNull();
  });

  it("an instance's controls, in the component's order", () => {
    const document = base({ one: { properties: { b: false } } });
    const markup = section(html(document, ['one']), 'Properties')!;
    expect(markup).toMatch(/aria-label="Property Label"[^>]*placeholder="Go!"/u);
    expect(markup).toMatch(/role="switch"[^>]*aria-label="Property Icon"/u);
    expect(markup).not.toMatch(/role="switch"[^>]*checked/u);
    expect(options(markup)).toContain('chips');
    expect([...markup.matchAll(/aria-label="(Reset [^"]*)"/gu)].map((match) => match[1])).toEqual([
      'Reset property Icon',
    ]);
    expect(section(html(document, ['big']), 'Properties')).toBeNull();
  });

  it('a focused nested instance, and an empty text that is a value', () => {
    const document = base({ big: { overrides: { btn: { properties: { t: '' } } } } });
    const markup = section(html(document, ['big'], ['big', 'btn']), 'Layer properties')!;
    expect(markup).toMatch(/aria-label="Layer property Label"[^>]*placeholder=""/u);
    expect(markup).toContain('aria-label="Reset layer property Label"');
    const label: [string, string] = ['big', key('btn', 'label')];
    expect(section(html(document, ['big'], label), 'Layer properties')).toBeNull();
  });

  it('a swap property that no layer follows shows None', () => {
    const markup = section(
      html(base({ ico: { propertyRefs: undefined } }), ['one']),
      'Properties',
    )!;
    expect(options(markup)[0]).toBe('None');
    expect(markup).not.toContain('data-mixed');
  });
});
