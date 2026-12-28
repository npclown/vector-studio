import {
  overridePath,
  splitOverridePath,
  type DocumentV8,
  type NodeV8,
} from '@vector-studio/model';
import { EditorProvider, PropertyPanel } from '@vector-studio/ui';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { modeOf, variableModeCommand, variableModeRow } from '../../packages/ui/src/mode-model.js';
import { nestedLayer, shownPaint } from '../../packages/ui/src/nested-layers.js';
import {
  fillOverrideCommand,
  instanceLayers,
  strokeOverrideCommand,
} from '../../packages/ui/src/variant-model.js';
import {
  base,
  border,
  box,
  documentOf,
  editorOf,
  expansionOf,
  fills,
  green,
  grey,
  layer,
  light,
  nodeOf,
  pink,
  red,
  step,
  variables,
  type Target,
} from '../support/v138-instances.js';

// V-138 unit U4 (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md),
// V138-A09: the "Variable mode" row and the values of bound rows (B-U1), and what a colour edit of
// an instance's layer keeps where the instance is shown in another mode than its component.

/** `base` with modes given by commands, which bring the stored values along. */
const withModes = (
  modes: Readonly<Record<string, string>>,
  active = 'light',
  changes: Parameters<typeof base>[0] = {},
) => {
  const target = editorOf(base(changes));
  if (active !== 'light') step(target, { type: 'setVariableMode', id: active });
  for (const [id, mode] of Object.entries(modes)) {
    step(target, { type: 'setNodeVariableMode', ids: [id], mode });
  }
  return documentOf(target);
};

const rowOf = (document: DocumentV8, ...ids: string[]) =>
  variableModeRow(
    document,
    ids.map((id) => document.nodes[id]!),
  );

describe('V138-A09 the row', () => {
  it('shows for frames, components and instances alone, with two modes or more', () => {
    const document = base();
    const row = rowOf(document, 'D')!;
    expect(row).toMatchObject({ ids: ['D'], value: { state: 'one', mode: 'dark' } });
    expect(row.modes.map(({ name }) => name)).toEqual(['Light', 'Dark']);
    expect(rowOf(document, 'button')).toMatchObject({ value: { state: 'one', mode: null } });
    expect(rowOf(document, 'lb')).toMatchObject({ value: { state: 'one', mode: null } });
    expect(rowOf(document, 'dot')).toBeNull();
    expect(rowOf(document, 'D', 'dot')).toBeNull();
    expect(rowOf(document)).toBeNull();
    const { variables: set, ...none } = document;
    expect(rowOf(none, 'button')).toBeNull();
    const one = { ...document, variables: { ...set!, modes: set!.modes.slice(0, 1) } };
    expect(rowOf(one, 'button')).toBeNull();
  });

  it('Auto names the mode followed without a mode of its own', () => {
    const auto = (document: DocumentV8, ...ids: string[]) => rowOf(document, ...ids)!.auto;
    const document = base();
    // D is Dark itself, on a page in Light.
    expect(auto(document, 'D')).toBe('Auto (Light)');
    expect(auto(document, 'db')).toBe('Auto (Dark)');
    expect(auto(document, 'lb')).toBe('Auto (Light)');
    // The first of several, and the document's mode.
    expect(auto(document, 'db', 'lb')).toBe('Auto (Dark)');
    expect(auto(withModes({}, 'dark'), 'button')).toBe('Auto (Dark)');
    // An instance follows its component's mode before its place's.
    expect(auto(withModes({ button: 'dark' }), 'lb')).toBe('Auto (Dark)');
    expect(auto(withModes({ button: 'light' }), 'db')).toBe('Auto (Light)');
  });

  it('is mixed when the modes the nodes have differ, though they show the same', () => {
    const document = base({ lb: light });
    expect(rowOf(document, 'L', 'D')).toMatchObject({ value: { state: 'mixed' } });
    expect(rowOf(document, 'lb', 'ls')).toMatchObject({ value: { state: 'mixed' } });
    expect(rowOf(document, 'lb', 'L')).toMatchObject({ value: { state: 'one', mode: 'light' } });
  });

  it('a choice is one command over the selection', () => {
    const target = editorOf(base());
    const row = rowOf(documentOf(target), 'L', 'D')!;
    const depth = () => target.editor.getSnapshot().history.undoDepth;
    const before = depth();
    expect(step(target, variableModeCommand(row, 'dark'))).toEqual(['L']);
    expect(depth()).toBe(before + 1);
    expect(rowOf(documentOf(target), 'L', 'D')).toMatchObject({ value: { mode: 'dark' } });
    expect(step(target, variableModeCommand(row, null))).toEqual(['L', 'D']);
    expect(nodeOf(target, 'D')).not.toHaveProperty('variableMode');
  });
});

/** The panel's markup with `ids` selected. */
function panel(target: Target, ...ids: string[]): string {
  step(target, { type: 'setSelection', ids });
  return renderToString(
    createElement(EditorProvider, { editor: target.editor }, createElement(PropertyPanel)),
  );
}
const select = (html: string) =>
  /<select[^>]*data-testid="variable-mode"[^>]*>(.*?)<\/select>/u.exec(html);
const optionsOf = (html: string) =>
  [...select(html)![1]!.matchAll(/<option([^>]*)>([^<]*)</gu)].map(
    ([, attributes, name]) => `${name}${attributes!.includes('selected') ? ' *' : ''}`,
  );

describe('V138-A09 markup', () => {
  it('shows Auto and the modes by name, and Mixed for several', () => {
    const target = editorOf(base());
    const html = panel(target, 'D');
    expect(select(html)![0]).toContain('aria-label="Variable mode"');
    expect(optionsOf(html)).toEqual(['Auto (Light)', 'Light', 'Dark *']);
    expect(optionsOf(panel(target, 'db'))).toEqual(['Auto (Dark) *', 'Light', 'Dark']);
    const mixed = panel(target, 'L', 'D');
    expect(optionsOf(mixed)).toEqual(['Mixed *', 'Auto (Light)', 'Light', 'Dark']);
    expect(select(mixed)![0]).toContain('data-mixed="true"');
  });

  it('takes no mode for Auto or Mixed, whatever its ID', () => {
    const set = variables();
    const document = base(
      { L: { variableMode: 'auto' }, D: { variableMode: 'mixed' } },
      {
        ...set,
        modes: [...set.modes, { id: 'auto', name: 'A' }, { id: 'mixed', name: 'M' }],
        items: set.items.map((item) => ({
          ...item,
          values: { ...item.values, auto: item.values.light, mixed: item.values.light },
        })),
      },
    );
    const target = editorOf(document);
    expect(optionsOf(panel(target, 'L')).filter((name) => name.endsWith('*'))).toEqual(['A *']);
    expect(optionsOf(panel(target, 'D')).filter((name) => name.endsWith('*'))).toEqual(['M *']);
  });

  it('is not there for another layer or with one mode', () => {
    const target = editorOf(base());
    expect(select(panel(target, 'dot'))).toBeNull();
    step(target, { type: 'removeVariableMode', id: 'dark' });
    expect(select(panel(target, 'D'))).toBeNull();
  });
});

describe('V138-A09 bound rows', () => {
  const bound = {
    see: { variable: 'see' },
    ink: { variable: 'ink' },
  };
  /** A rectangle in the Dark frame and one in the Light frame, bound to `ink` and `see`. */
  const target = () => {
    const made = editorOf(base());
    for (const parent of ['L', 'D']) {
      const [id] = step(made, {
        type: 'createRectangle',
        frame: box(200, 200, 20, 20),
        fill: green,
        parent,
      });
      step(made, { type: 'bindProperty', ids: [id!], key: 'fill', ref: bound.ink });
      step(made, { type: 'bindProperty', ids: [id!], key: 'opacity', ref: bound.see });
    }
    return made;
  };
  const chip = (html: string, row: string) =>
    new RegExp(
      `data-testid="${row}-binding"[^>]*>(?:<span[^>]*background:([^"]*)"[^>]*>)?`,
      'u',
    ).exec(html);
  const title = (html: string, row: string) => / title="([^"]*)"/u.exec(chip(html, row)![0])![1];
  const last = (made: Target, parent: string) =>
    (nodeOf(made, parent) as Extract<NodeV8, { type: 'frame' }>).children.at(-1)!;

  it("show the value of the first selected layer's mode", () => {
    const made = target();
    const [inLight, inDark] = [last(made, 'L'), last(made, 'D')];
    const html = panel(made, inDark);
    expect(title(html, 'opacity')).toBe('see = 0.5');
    expect(chip(html, 'fill')![1]).toContain('rgba(0, 0, 255, 1)');
    const other = panel(made, inLight);
    expect(title(other, 'opacity')).toBe('see = 1');
    expect(chip(other, 'fill')![1]).toContain('rgba(255, 0, 0, 1)');
    expect(title(panel(made, inDark, inLight), 'opacity')).toBe('see = 0.5');
    expect(title(panel(made, inLight, inDark), 'opacity')).toBe('see = 1');
  });

  it('a text colour does too', () => {
    const made = editorOf(base());
    step(made, { type: 'setNodeVariableMode', ids: ['button'], mode: 'dark' });
    expect(chip(panel(made, 'label'), 'text-colour')![1]).toContain('rgba(0, 0, 255, 1)');
    step(made, { type: 'setNodeVariableMode', ids: ['button'], mode: null });
    expect(chip(panel(made, 'label'), 'text-colour')![1]).toContain('rgba(255, 0, 0, 1)');
  });
});

describe('V138 a colour edit of a layer of an instance', () => {
  /** Every key the panel can focus in instance `id`, a nested instance's background included. */
  const keysOf = (document: DocumentV8, id: string) => {
    let open = new Set<string>();
    for (;;) {
      const rows = instanceLayers(document, id, open);
      const next = new Set(rows.flatMap((row) => (row.open === undefined ? [] : [row.id])));
      if (next.size === open.size) {
        return rows.flatMap(({ id: key }) => {
          const { shows } = nestedLayer(document, id, key)!;
          return shows === null ? [key] : [key, overridePath([...splitOverridePath(key), shows])];
        });
      }
      open = next;
    }
  };
  /** The layer `key` as the editor's expansion shows it. */
  const drawn = (document: DocumentV8, id: string, key: string): NodeV8 => {
    const { root } = nestedLayer(document, id, key)!;
    if (!root) return layer(document, id, key);
    const ids = splitOverridePath(key);
    let expansion = expansionOf(document, id);
    for (const above of ids.slice(0, -1)) expansion = expansion.nested.get(above)!;
    return expansion.root ?? document.nodes[ids.at(-1)!]!;
  };

  it('reads the fill and stroke the instance shows, at every level and in every place', () => {
    const wide = {
      stroke: border(green),
      bindings: { stroke: { variable: 'line' }, strokeWidth: { variable: 'wide' } },
    };
    const documents = [
      withModes({}, 'light', { dot: wide }),
      withModes({}, 'dark', { dot: wide }),
      withModes({ button: 'dark' }, 'light', { dot: wide }),
      withModes({ card: 'dark' }),
      withModes({ b: 'dark', bd: 'light' }),
      withModes({ db: 'light', ls: 'dark' }),
      withModes({ c: 'dark', ds: 'light' }, 'light', { dot: wide }),
    ];
    // Other components inside, and colours of their own at two levels.
    const mixed = editorOf(documents[2]!);
    const override = (id: string, key: readonly string[], props: object) =>
      step(mixed, { type: 'setInstanceOverride', id, node: overridePath(key), props });
    const [plain] = step(mixed, {
      type: 'createRectangle',
      frame: box(900, 900, 30, 30),
      fill: green,
      stroke: border(green, 3) as never,
    });
    for (const [key, variable] of [
      ['fill', 'ink'],
      ['stroke', 'line'],
      ['strokeWidth', 'wide'],
    ] as const) {
      step(mixed, { type: 'bindProperty', ids: [plain!], key, ref: { variable } });
    }
    const [other] = step(mixed, { type: 'createSymbol', ids: [plain!] });
    override('ls', ['c'], { symbol: 'button' });
    override('ds', ['c', 'b'], { symbol: other! });
    override('ls', ['c', 'dot'], { stroke: border(pink, 5) });
    override('ds', ['c', 'bd', 'dot'], { fills: fills(pink) });
    override('bd', ['dot'], { stroke: border(red, 7) });
    documents.push(documentOf(mixed));
    let compared = 0;
    let differ = 0;
    for (const document of documents) {
      for (const id of ['lb', 'ls', 'db', 'ds', 'eb']) {
        for (const key of keysOf(document, id)) {
          const node = drawn(document, id, key);
          const at = `${id} ${splitOverridePath(key).join('/')}`;
          const { fill, stroke } = shownPaint(document, id, key);
          expect(fill, at).toEqual('fills' in node ? (node.fills.at(-1)?.paint ?? null) : null);
          expect(stroke, at).toEqual('stroke' in node ? node.stroke : null);
          compared += 1;
          const stored = nestedLayer(document, id, key)!.node;
          if ('stroke' in stored && stored.stroke?.width !== stroke?.width) differ += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(300);
    expect(differ).toBeGreaterThan(30);
  });

  it('keeps the shown stroke width, where it stored the width of the component', () => {
    const target = editorOf(base());
    const { stroke } = shownPaint(documentOf(target), 'db', 'button');
    expect(stroke).toMatchObject({ color: grey, width: 10 });
    const command = strokeOverrideCommand('db', 'button', stroke, '#ff0000')!;
    expect(command).toMatchObject({ props: { stroke: { ...border(red, 10) } } });
    step(target, command);
    // Now it is the instance's own stroke, which follows no mode.
    expect(shownPaint(documentOf(target), 'db', 'button').stroke).toEqual(border(red, 10));
    expect(shownPaint(documentOf(target), 'lb', 'button').stroke).toEqual(border(green, 2));
    step(target, { type: 'setNodeVariableMode', ids: ['db'], mode: 'light' });
    expect(shownPaint(documentOf(target), 'db', 'button').stroke).toEqual(border(red, 10));
    expect(shownPaint(documentOf(target), 'db', 'none')).toEqual({ fill: null, stroke: null });
  });

  it('keeps the shown alpha of the colour', () => {
    const glass = { ...pink, a: 0.25 };
    const document = base({}, variables({ ink: { dark: glass }, line: { dark: glass } }));
    const target = editorOf(document);
    const { fill, stroke } = shownPaint(documentOf(target), 'db', 'button');
    expect(fillOverrideCommand('db', 'button', fill, '#ff0000')).toMatchObject({
      props: { fills: fills({ ...red, a: 0.25 }) },
    });
    expect(strokeOverrideCommand('db', 'button', stroke, '#ff0000')).toMatchObject({
      props: { stroke: { color: { ...red, a: 0.25 } } },
    });
  });

  it('modeOf ends at the page', () => {
    const document = base();
    expect(modeOf(document, 'dot')).toBe('light');
    expect(modeOf(document, 'db')).toBe('dark');
    expect(modeOf(document, document.nodes.L!.parent)).toBe('light');
  });
});
