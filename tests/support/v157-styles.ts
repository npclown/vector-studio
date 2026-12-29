import type { BindingRef, DocumentV8, NodeV8 } from '@vector-studio/model';
import { createEditor, type Editor } from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { box, shadow, valid } from './v129-documents.js';
import {
  BLUE,
  frame,
  GREEN,
  plainDocument,
  rect,
  RED,
  run,
  text,
  type Spec,
} from './v153-colours.js';

// V-157 (docs/plans/viz-v157-paste-styles-across-files-contract.md): documents whose layers use
// styles of the four kinds, and editors on them.

export type Tables = Pick<
  DocumentV8,
  'colorStyles' | 'textStyles' | 'effectStyles' | 'gridStyles' | 'variables'
>;
export type Page = Record<string, Spec>;

export const COLUMNS = {
  type: 'columns',
  size: 8,
  color: { r: 1, g: 0, b: 0, a: 0.1 },
  visible: true,
  count: 4,
  align: 'stretch',
  gutter: 2,
  offset: 0,
} as const;
export const TYPE = { family: 'Arial', size: 20, letterSpacing: 0, lineHeight: 1.2 } as const;
export const GLOW = shadow() as never;

/** One used and one unused style of each kind. */
export const STYLES: Tables = {
  colorStyles: [
    { id: 'spare', name: 'Spare', paint: GREEN },
    { id: 'brand', name: 'Brand', paint: RED },
  ],
  textStyles: [
    { id: 'head', name: 'Head', ...TYPE },
    { id: 'body', name: 'Body', ...TYPE, size: 12 },
  ],
  effectStyles: [
    { id: 'none', name: 'None', effects: [shadow({ radius: 9 }) as never] },
    { id: 'glow', name: 'Glow', effects: [GLOW] },
  ],
  gridStyles: [
    { id: 'cols', name: 'Cols', grids: [COLUMNS] },
    { id: 'wide', name: 'Wide', grids: [{ ...COLUMNS, count: 6 }] },
  ],
};

export const bound = (style: string, more: object = {}): Spec =>
  rect(RED, { bindings: { fill: { style } }, ...more });
export const label = (more: object = {}): Spec =>
  text([run('Hi', BLUE)], { bindings: { textStyle: { style: 'head' } }, ...more });
export const glowing = (more: object = {}): Spec =>
  rect(BLUE, { effects: [GLOW], bindings: { effectStyle: { style: 'glow' } }, ...more });
export const gridded = (children: Page = {}, more: object = {}): Spec =>
  frame(children, { layoutGrids: [COLUMNS], bindings: { gridStyle: { style: 'cols' } }, ...more });

/** A layer for each kind of style, side by side. */
export const FOUR = (): Page => ({
  r: bound('brand', box(0, 0, 40, 40)),
  t: label(box(50, 0, 100, 40)),
  e: glowing(box(160, 0, 40, 40)),
  g: gridded({}, box(210, 0, 100, 100)),
});

export const styled = (tables: Tables, ...pages: Page[]): DocumentV8 =>
  valid({ ...plainDocument(...pages), ...tables });

/** An editor on `document` whose ID source, `<prefix>1` on, counts the IDs it gave. */
export function editorOn(document: DocumentV8, prefix = 'n'): Editor & { drawn: () => number } {
  let count = 0;
  const editor = createEditor({
    document,
    ids: () => `${prefix}${++count}`,
    textLayout: createFakeTextLayout(),
  });
  return Object.assign(editor, { drawn: () => count });
}

export const refs = (node: NodeV8): Readonly<Record<string, BindingRef>> => node.bindings ?? {};
