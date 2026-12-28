import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
import { validateDocument, type Effect } from '@vector-studio/model';
import { setInstanceFocus } from '@vector-studio/ui';
import { createFakeTextLayout } from './fake-text-layout.js';
import { base } from './v122-properties.js';
import { makeAsset } from './v32-images.js';

// The selections of V62-A1, which V146-A1 and A2 take too: per name, an editor with that selection.

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BOX = { x: 0, y: 0, width: 60, height: 40 };

export function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

/** An editor with what `build` makes and returns, selected. */
export function shown(build: (target: Editor) => readonly string[]): Editor {
  const target = createEditor({
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
  });
  ok(target, { type: 'setSelection', ids: build(target) });
  return target;
}

export const rect = (target: Editor, parent?: string) =>
  ok(target, {
    type: 'createRectangle',
    frame: BOX,
    ...(parent === undefined ? {} : { parent }),
  });

const gradient = (kind: 'linear' | 'radial') => ({
  kind,
  stops: [
    { offset: 0, color: RED },
    { offset: 1, color: { ...RED, a: 0.5 } },
  ],
  transform: [1, 0, 0, 1, 0, 0] as const,
  spread: 'pad' as const,
});

function frame(target: Editor): string {
  const [id] = ok(target, { type: 'createFrame', frame: { ...BOX, width: 200, height: 200 } });
  rect(target, id);
  ok(target, { type: 'addAutoLayout', ids: [id!] });
  return id!;
}

const EFFECTS: readonly Effect['kind'][] = [
  'dropShadow',
  'innerShadow',
  'layerBlur',
  'backgroundBlur',
];

const GRID = { visible: true, color: RED } as const;
const BAND = { ...GRID, count: 3, gutter: 4, offset: 0, size: 10, align: 'stretch' } as const;

export const PANEL_CASES: Readonly<Record<string, () => Editor>> = {
  nothing: () => shown(() => []),
  'a dashed rectangle': () =>
    shown((target) => {
      const ids = rect(target);
      const stroke = { width: 2, dash: { pattern: [4, 2], phase: 1 } };
      ok(target, { type: 'setStyle', ids, style: { stroke } });
      return ids;
    }),
  'two fills': () =>
    shown((target) => {
      const ids = rect(target);
      ok(target, { type: 'addFill', ids });
      return ids;
    }),
  'a mixed selection': () =>
    shown((target) => {
      const ids = [...rect(target), ...rect(target)];
      ok(target, { type: 'setStyle', ids: [ids[0]!], style: { opacity: 0.5, fill: RED } });
      return ids;
    }),
  'an image fill': () =>
    shown((target) => {
      const ids = rect(target);
      ok(target, { type: 'setImageFill', ids, asset: makeAsset(5), scaleMode: 'tile' });
      return ids;
    }),
  gradients: () =>
    shown((target) => {
      const ids = rect(target);
      const style = { fill: gradient('linear'), stroke: { color: gradient('radial') } };
      ok(target, { type: 'setStyle', ids, style });
      return ids;
    }),
  'a line': () =>
    shown((target) =>
      ok(target, { type: 'createLine', start: { x: 0, y: 0 }, end: { x: 40, y: 20 } }),
    ),
  'a path': () =>
    shown((target) =>
      ok(target, { type: 'createPath', verbs: ['move', 'line'], points: [0, 0, 40, 20] }),
    ),
  'a text': () =>
    shown((target) =>
      ok(target, {
        type: 'createText',
        frame: BOX,
        runs: [{ text: 'abc', family: 'Inter', size: 16, color: RED }],
      }),
    ),
  'a frame with auto layout and layout grids': () =>
    shown((target) => {
      const id = frame(target);
      const layoutGrids = [
        { ...GRID, type: 'grid', size: 8 },
        { ...BAND, type: 'columns' },
        { ...BAND, type: 'rows' },
      ] as const;
      ok(target, { type: 'setNodeProps', id, props: { layoutGrids } });
      return [id];
    }),
  'a frame with wrapping auto layout': () =>
    shown((target) => {
      const id = frame(target);
      ok(target, {
        type: 'setLayout',
        ids: [id],
        autoLayout: { direction: 'horizontal', wrap: true },
      });
      return [id];
    }),
  // V-125, V125-A03.
  'a component with auto layout': () =>
    shown((target) => {
      const id = frame(target);
      ok(target, { type: 'createSymbol', ids: [id] });
      return [id];
    }),
  'a child of an auto layout frame': () => shown((target) => rect(target, frame(target))),
  'a child of a frame': () =>
    shown((target) => {
      const [id] = ok(target, { type: 'createFrame', frame: BOX });
      return rect(target, id);
    }),
  ...Object.fromEntries(
    EFFECTS.map((kind) => [
      `a ${kind} effect`,
      () =>
        shown((target) => {
          const ids = rect(target);
          ok(target, { type: 'addEffect', ids, kind });
          return ids;
        }),
    ]),
  ),
  'an instance layer with a tiled image': () => {
    const target = createEditor({
      ids: createCounterIdSource('n'),
      textLayout: createFakeTextLayout(),
    });
    const ids = rect(target);
    ok(target, { type: 'setImageFill', ids, asset: makeAsset(5), scaleMode: 'tile' });
    const [symbol] = ok(target, { type: 'createSymbol', ids });
    const [id] = ok(target, { type: 'createInstance', symbol: symbol! });
    ok(target, { type: 'setSelection', ids: [id!] });
    setInstanceFocus(target, id!, ids[0]!);
    return target;
  },
  ...Object.fromEntries(
    (['set1', 'sA', 'inst1'] as const).map((id) => [
      `the variants fixture's ${id}`,
      () => {
        const file = path.resolve(import.meta.dirname, '../fixtures/v37-variants/variants.v8.json');
        const result = validateDocument(JSON.parse(readFileSync(file, 'utf8')));
        if (!result.ok) throw new Error(result.code);
        const target = createEditor({
          document: result.document,
          ids: createCounterIdSource('n'),
          textLayout: createFakeTextLayout(),
        });
        ok(target, { type: 'setSelection', ids: [id] });
        if (id === 'inst1') setInstanceFocus(target, id, 'r1');
        return target;
      },
    ]),
  ),
  // V-122, V122-U3 to U5.
  ...Object.fromEntries(
    (['button', 'chips', 'ico', 'label', 'one', 'big'] as const).map((id) => [
      `the component properties fixture's ${id}`,
      () => {
        const target = createEditor({
          document: base({ one: { properties: { t: 'Stop', b: false } } }),
          ids: createCounterIdSource('n'),
          textLayout: createFakeTextLayout(),
        });
        ok(target, { type: 'setSelection', ids: [id] });
        if (id === 'big') setInstanceFocus(target, id, 'btn');
        return target;
      },
    ]),
  ),
};
