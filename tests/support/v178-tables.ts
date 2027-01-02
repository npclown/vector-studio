import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { DocumentV8 } from '@vector-studio/model';
import {
  createEditor,
  type Command,
  type Editor,
  type DocumentCommand,
} from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { documentOf, ok } from './v122-nested.js';

// V-178 U1 (docs/plans/viz-v178-style-variable-folders-contract.md): a document whose five tables
// hold names with "/", with layers bound to their entries.

export const TABLES = [
  'colorStyles',
  'textStyles',
  'effectStyles',
  'gridStyles',
  'variables',
] as const satisfies readonly Table[];
export type Table = Extract<DocumentCommand, { type: 'reorderTable' }>['table'];

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const GREY = { r: 0.5, g: 0.5, b: 0.5, a: 1 };
const type = (size: number) => ({ family: 'Inter', size, letterSpacing: 0, lineHeight: 1.2 });
const blur = (radius: number) => [{ kind: 'layerBlur', radius, visible: true }] as const;
const grid = (size: number) => [{ type: 'grid', size, color: RED, visible: true }] as const;
const box = (x: number, y: number) => ({ x, y, width: 40, height: 40 });

export function tableEditor(document?: DocumentV8): Editor {
  let count = 0;
  return createEditor({
    ...(document === undefined ? {} : { document }),
    ids: () => `${document === undefined ? 'n' : 'm'}${(count += 1)}`,
    textLayout: createFakeTextLayout(),
  });
}

/** The entries of a table, in its order. */
export const entriesOf = (
  document: DocumentV8,
  table: Table,
): readonly Readonly<{ id: string; name: string }>[] =>
  (table === 'variables' ? document.variables?.items : document[table]) ?? [];

/** The document, made by commands; every table is then stored in another order than made. */
export function tableDocument(): DocumentV8 {
  const editor = tableEditor();
  const one = (command: Command) => ok(editor, command)[0]!;
  const bind = (id: string, key: string, ref: object) =>
    ok(editor, { type: 'bindProperty', ids: [id], key, ref } as Command);

  one({ type: 'createColorStyle', name: 'Brand/Blue', paint: BLUE });
  one({ type: 'createColorStyle', name: 'Grey', paint: GREY });
  const red = one({ type: 'createColorStyle', name: 'Brand/Red', paint: RED });
  const title = one({ type: 'createTextStyle', name: 'Text/Title', style: type(24) });
  one({ type: 'createTextStyle', name: 'Text/Body/Small', style: type(10) });
  one({ type: 'createTextStyle', name: 'Plain', style: type(12) });
  const soft = one({ type: 'createEffectStyle', name: 'Blur / Soft', effects: blur(2) });
  one({ type: 'createEffectStyle', name: '/', effects: blur(4) });
  one({ type: 'createEffectStyle', name: 'Blur/Hard', effects: blur(8) });
  const page = one({ type: 'createGridStyle', name: 'Grid/Page', grids: grid(10) });
  one({ type: 'createGridStyle', name: 'Grid/Card', grids: grid(20) });
  one({ type: 'createGridStyle', name: 'Loose/', grids: grid(30) });
  const base = one({ type: 'createVariable', name: 'Ink/Base', kind: 'color', value: RED });
  const link = one({ type: 'createVariable', name: 'Ink/Link', kind: 'color', value: RED });
  const top = one({ type: 'createVariable', name: 'Top', kind: 'color', value: RED });
  const size = one({ type: 'createVariable', name: 'Brand/size', kind: 'number', value: 0.5 });
  one({ type: 'createVariable', name: 'Words/Hello', kind: 'string', value: 'Hello' });
  const dark = one({ type: 'addVariableMode', name: 'Dark' });
  const light = documentOf(editor).variables!.mode;
  const alias = (id: string, to: string) =>
    ok(editor, {
      type: 'updateVariable',
      id,
      values: { [light]: { alias: to }, [dark]: { alias: to } },
    });
  ok(editor, { type: 'updateVariable', id: base, values: { [dark]: BLUE } });
  alias(link, base);
  alias(top, link);

  const styled = one({ type: 'createRectangle', frame: box(0, 0) });
  bind(styled, 'fill', { style: red });
  bind(styled, 'effectStyle', { style: soft });
  const frame = one({ type: 'createFrame', frame: { x: 100, y: 0, width: 100, height: 100 } });
  bind(frame, 'gridStyle', { style: page });
  ok(editor, { type: 'setNodeVariableMode', ids: [frame], mode: dark });
  const inside = one({ type: 'createRectangle', frame: box(10, 10), parent: frame });
  const outside = one({ type: 'createRectangle', frame: box(0, 100) });
  for (const id of [inside, outside]) bind(id, 'fill', { variable: top });
  bind(outside, 'opacity', { variable: size });
  const words = one({
    type: 'createText',
    frame: box(0, 200),
    runs: [{ text: 'Title', family: 'Inter', size: 10, color: RED }],
  });
  bind(words, 'textStyle', { style: title });
  const source = one({ type: 'createRectangle', frame: box(300, 0) });
  bind(source, 'fill', { variable: link });
  const symbol = one({ type: 'createSymbol', ids: [source] });
  const instance = one({ type: 'createInstance', symbol, frame: box(300, 100) });
  ok(editor, { type: 'setNodeVariableMode', ids: [instance], mode: dark });

  const document = documentOf(editor);
  const moved = <T>(list: readonly T[]): readonly T[] => [...list.slice(1), list[0]!];
  return {
    ...document,
    colorStyles: moved(document.colorStyles!),
    textStyles: moved(document.textStyles!),
    effectStyles: moved(document.effectStyles!),
    gridStyles: moved(document.gridStyles!),
    variables: { ...document.variables!, items: moved(document.variables!.items) },
  };
}

export const TABLES_FILE = path.resolve(import.meta.dirname, '../fixtures/v178/tables.txt');
/** The committed text of `tableDocument`, written by main at 13f40258, before U1. */
export const tablesText = (): string => readFileSync(TABLES_FILE, 'utf8');
