import { parseDocument, serializeDocument } from '@vector-studio/model';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Command, Editor } from '../../packages/editor-core/src/index.js';
import {
  layerReferences,
  moveDefinitionCommand,
  propertyControls,
  selectedComponent,
} from '../../packages/ui/src/component-property-model.js';
import { EditorProvider, PropertySections } from '../../packages/ui/src/index.js';
import { dropEdge, dropIndex, stepIndex } from '../../packages/ui/src/page-drag.js';
import {
  documentOf,
  editorOn,
  fails,
  nodeOf,
  ok,
  oneStep,
  textOf,
} from '../support/v122-nested.js';
import { base, BUTTON, drawn, property } from '../support/v122-properties.js';

// V-159 contract (docs/plans/viz-v159-reorder-component-properties-contract.md): the command
// (V159-A1, A2) and the panel's model (A3). tests/v159-reorder-properties has the pointer and keys.

const move = (id: unknown, name: unknown, index: unknown) =>
  ({ type: 'moveComponentProperty', id, property: name, index }) as Command;
const order = (editor: Editor, id: string) =>
  (nodeOf(editor, id) as unknown as { properties: { id: string }[] }).properties.map(
    (entry) => entry.id,
  );
const CHIPS = [property('v', 'Dot'), property('w', 'Ring'), property('x', 'Glow')];
/** The button's and the chips' three properties, and values of them on an instance. */
const document = () =>
  base({
    chips: { properties: CHIPS },
    one: { properties: { b: false, s: { symbol: 'star' }, t: 'Stop' } },
  });

describe('V159-A1 moveComponentProperty', () => {
  it.each([
    ['button', 'button', 't', 2, ['b', 's', 't']],
    ['button', 'button', 's', 0, ['s', 't', 'b']],
    ['button', 'button', 's', 1, ['t', 's', 'b']],
    ['chips', 'chips', 'v', 1, ['w', 'v', 'x']],
    ['chipL', 'chips', 'x', 0, ['x', 'v', 'w']],
  ])('%s: %s, %s to %i', (id, holder, name, index, after) => {
    const editor = editorOn(document());
    const before = documentOf(editor);
    expect(oneStep(editor, move(id, name, index))).toEqual([]);
    expect(order(editor, holder)).toEqual(after);
    // Nothing but the list changed, and every root draws what it drew.
    const now = documentOf(editor);
    const held = before.nodes[holder] as unknown as { properties: unknown };
    const rest = { ...now.nodes, [holder]: { ...now.nodes[holder], properties: held.properties } };
    expect({ ...now, nodes: rest }).toEqual(before);
    for (const root of ['one', 'two', 'big', 'small']) {
      expect(drawn(now, root)).toEqual(drawn(before, root));
    }
  });

  it('of a component on another page', () => {
    const editor = editorOn(document());
    const [page] = ok(editor, { type: 'addPage' });
    ok(editor, { type: 'setActivePage', id: page! });
    oneStep(editor, move('button', 'b', 0));
    expect(order(editor, 'button')).toEqual(['b', 't', 's']);
  });

  it('records no step for the place it has', () => {
    const editor = editorOn(document());
    const { undoDepth } = editor.getSnapshot().history;
    expect(ok(editor, move('button', 'b', 1))).toEqual([]);
    expect(editor.getSnapshot().history.undoDepth).toBe(undoDepth);
  });

  it('answers its codes in order', () => {
    const editor = editorOn(document());
    fails(editor, move(1, 1, 9), 'editor.invalid-command', '/id');
    fails(editor, move('zz', null, 9), 'editor.invalid-command', '/property');
    const refused = (command: Command, code: string) =>
      expect(editor.execute(command)).toEqual({ ok: false, code });
    refused(move('zz', 'zz', 9), 'editor.unknown-node');
    refused(move('one', 'zz', 9), 'editor.not-a-symbol');
    fails(editor, move('button', 'zz', 9), 'editor.invalid-property', '/property');
    for (const index of [-1, 3, 0.5, NaN, '1', undefined]) {
      refused(move('button', 't', index), 'editor.invalid-index');
    }
    expect(order(editor, 'button')).toEqual(['t', 'b', 's']);
  });

  it('counts as content where an instance is pasted into another file (section 4)', () => {
    const type = (moved: boolean) => {
      const source = editorOn(document());
      ok(source, { type: 'copy', ids: ['two'] });
      const text = source.query({ type: 'clipboard' })!;
      const target = editorOn(document());
      if (moved) ok(target, move('button', 's', 0));
      const [pasted] = ok(target, { type: 'paste', text });
      return nodeOf(target, pasted!).type;
    };
    expect(type(false)).toBe('instance');
    expect(type(true)).toBe('frame');
  });
});

it('V159-A2 the order is stored without another format revision', () => {
  const editor = editorOn(document());
  const revision = (text: string) =>
    (JSON.parse(text) as { formatRevision?: number }).formatRevision;
  const before = revision(textOf(editor));
  expect(before).toBeGreaterThan(1);
  ok(editor, move('button', 's', 0));
  const text = textOf(editor);
  expect(revision(text)).toBe(before);
  const read = parseDocument(text);
  if (!read.ok) throw new Error(read.code);
  expect(read.document).toEqual(documentOf(editor));
  expect(serializeDocument(read.document)).toBe(text);
});

describe('V159-A3 the panel', () => {
  const component = (editor: Editor, id: string) => selectedComponent(documentOf(editor), [id])!;

  it('gives every drop and key step the order it shows, through the real command', () => {
    const all = [...BUTTON, property('z', 'More')];
    for (let count = 1; count <= 4; count += 1) {
      const list = all.slice(0, count);
      const ids = list.map((entry) => entry.id);
      for (const [from, id] of ids.entries()) {
        const others = ids.filter((entry) => entry !== id);
        const sent = (index: number | null) => {
          const editor = editorOn(base({ button: { properties: list } }));
          const command = moveDefinitionCommand(component(editor, 'button'), id, index);
          if (command === null) return null;
          oneStep(editor, command);
          return order(editor, 'button');
        };
        for (let gap = 0; gap <= count; gap += 1) {
          const at = gap > from ? gap - 1 : gap;
          const wanted =
            gap === from || gap === from + 1
              ? null
              : [...others.slice(0, at), id, ...others.slice(at)];
          expect(sent(dropIndex(list, id, gap)), `${count}: ${from} at ${gap}`).toEqual(wanted);
        }
        for (const step of [-1, 1] as const) {
          const at = from + step;
          const wanted =
            at < 0 || at >= count ? null : [...others.slice(0, at), id, ...others.slice(at)];
          expect(sent(stepIndex(list, id, step)), `${count}: ${from} by ${step}`).toEqual(wanted);
        }
      }
    }
    expect(dropIndex(BUTTON, 'zz', 0)).toBeNull();
    expect(stepIndex(BUTTON, 'zz', 1)).toBeNull();
  });

  it('marks a gap on the row after it, and the last one on the last row', () => {
    const edges = (gap: number | null) => [0, 1, 2].map((index) => dropEdge(gap, index, 3));
    expect(edges(null)).toEqual([null, null, null]);
    expect(edges(1)).toEqual([null, 'before', null]);
    expect(edges(3)).toEqual([null, null, 'after']);
  });

  it('shows the order on instances, nested instances and in reference menus', () => {
    const editor = editorOn(document());
    ok(editor, move('button', 's', 0));
    const names = (id: string, layer?: string) =>
      propertyControls(documentOf(editor), id, layer).map((control) => control.name);
    expect(names('one')).toEqual(['Kind', 'Label', 'Icon']);
    expect(names('big', 'btn')).toEqual(['Kind', 'Label', 'Icon']);
    ok(editor, move('chips', 'x', 0));
    ok(editor, { type: 'setSelection', ids: ['dotS'] });
    const { fields } = layerReferences(documentOf(editor), ['dotS'])!;
    const options = fields.flatMap((field) => field.options.map((entry) => entry.name));
    expect(options).toEqual(['Glow', 'Dot', 'Ring']);
  });

  it('has a handle on each row of two or more properties', () => {
    const handles = (id: string, changes = {}) => {
      const editor = editorOn(base(changes));
      ok(editor, { type: 'setSelection', ids: [id] });
      const markup = renderToString(
        createElement(EditorProvider, { editor, children: createElement(PropertySections) }),
      );
      return [...markup.matchAll(/aria-label="Move component property ([^"]*)"/gu)].map(
        (match) => match[1],
      );
    };
    expect(handles('button')).toEqual(['Label', 'Icon', 'Kind']);
    expect(handles('chipS', { chips: { properties: CHIPS } })).toEqual(['Dot', 'Ring', 'Glow']);
    expect(handles('chips')).toEqual([]);
    expect(handles('one')).toEqual([]);
  });
});
