import {
  resolvedVariableValue,
  type BindingRef,
  type Color,
  type DocumentV8,
} from '@vector-studio/react';
import { colorHex, isSolid } from './appearance-model.js';
import { roundAlpha } from './colour-math.js';
import { shownEntries } from './name-folders.js';
import { strokesOf } from './stroke-model.js';
import type { StyleTables } from './styles-model.js';

// V-149 contract (docs/plans/viz-v149-colour-picker-contract.md), D1 and D3: what the colour
// picker's lists hold.

/** V149-D1: the most colours of the list "On this page". */
const MAX_PAGE_COLOURS = 24;

/**
 * V149-D1: the solid colours of the fills, strokes and text runs of `page`'s layers at any depth, the
 * most used first, then the first in paint order. Hidden layers count; gradients, effects and the
 * content of an instance, which is no layer of the page, do not. Without `withAlpha` colours that
 * differ only in alpha are one.
 */
export function pageColours(
  document: DocumentV8,
  page: string,
  withAlpha: boolean,
): readonly Color[] {
  const found = new Map<string, { color: Color; uses: number }>();
  const use = (paint: Parameters<typeof isSolid>[0]) => {
    if (!isSolid(paint)) return;
    const key = withAlpha ? `${colorHex(paint)} ${roundAlpha(paint.a)}` : colorHex(paint);
    const entry = found.get(key);
    if (entry === undefined) found.set(key, { color: paint, uses: 1 });
    else entry.uses += 1;
  };
  const visit = (ids: readonly string[]) => {
    for (const id of ids) {
      const node = document.nodes[id];
      if (node === undefined) continue;
      if (node.type === 'text') for (const run of node.runs) use(run.color);
      if ('fills' in node) for (const fill of node.fills) use(fill.paint);
      for (const stroke of strokesOf(node)) use(stroke.color);
      if ('children' in node) visit(node.children);
    }
  };
  visit(document.pages.find(({ id }) => id === page)?.children ?? []);
  return [...found.values()]
    .sort((a, b) => b.uses - a.uses)
    .slice(0, MAX_PAGE_COLOURS)
    .map(({ color }) => color);
}

/**
 * V149-D3: the document's colour styles and colour variables in shown order (V178-P5), the variables in
 * the mode of the tables.
 */
export function bindableColours(tables: StyleTables) {
  const mode = tables.mode ?? tables.variables?.mode;
  return {
    styles: shownEntries(tables.colorStyles ?? []),
    variables: shownEntries(tables.variables?.items ?? []).flatMap(({ id, name, type }) => {
      const color =
        type !== 'color' || mode === undefined
          ? undefined
          : resolvedVariableValue(tables, id, mode);
      return typeof color === 'object' ? [{ id, name, color }] : [];
    }),
  };
}

/** What a list entry of the picker binds, and back. */
export const bindingOf = (kind: 'style' | 'variable', id: string): BindingRef =>
  kind === 'style' ? { style: id } : { variable: id };
export const boundEntry = (ref: BindingRef) =>
  'style' in ref
    ? ({ kind: 'style', id: ref.style } as const)
    : ({ kind: 'variable', id: ref.variable } as const);
