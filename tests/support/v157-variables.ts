import type { Variable, VariableSet } from '@vector-studio/model';
import { FRAGMENT_MARKER } from '../../packages/editor-core/src/clipboard.js';
import type { Editor } from '../../packages/editor-core/src/index.js';
import { documentOf, ok, oneStep } from './v122-nested.js';
import { valid } from './v129-documents.js';
import { BLUE, GREEN, rect, RED, type Spec } from './v153-colours.js';
import { editorOn, styled, type Page, type Tables } from './v157-styles.js';

// V-157 unit U2 (docs/plans/viz-v157-paste-styles-across-files-contract.md, R4 to R6): variable
// sets written as in docs/evidence/v157/u2-value-rule.md, and pastes between documents.

const COLOURS: Record<string, unknown> = { red: RED, blue: BLUE, green: GREEN };

/**
 * A set of modes and variables: `set('m', 'Light* Dark', { V: 'red blue', W: '>V >V' })`. The IDs
 * are the names (the modes' in lower case and with their place) after `prefix`. A variable with
 * `=Name` first has that name, so two can share one; `text:` starts a string.
 */
export function set(
  prefix: string,
  modes: string,
  items: Record<string, string>,
): NonNullable<Tables['variables']> {
  const words = modes.split(' ');
  const listed = words.map((word, at) => {
    const name = word.replace('*', '');
    return { id: `${prefix}${name.toLowerCase()}${at}`, name };
  });
  const active = listed[words.findIndex((word) => word.endsWith('*'))]!;
  const read = (word: string): unknown => {
    if (word.startsWith('>')) return { alias: `${prefix}${word.slice(1)}` };
    if (word.startsWith('text:')) return word.slice(5);
    if (word === 'yes' || word === 'no') return word === 'yes';
    return COLOURS[word] ?? Number(word);
  };
  const variables = Object.entries(items).map(([key, text]) => {
    const all = text.split(' ');
    const name = all[0]!.startsWith('=') ? all.shift()!.slice(1) : key;
    const values = all.map(read);
    return { id: `${prefix}${key}`, name, values };
  });
  // An alias has the type of what it names, which can be an alias too.
  const typeOf = (id: string): string => {
    const values = variables.find((item) => item.id === id)!.values;
    const own = values.find((value) => typeof value !== 'object' || !('alias' in value!));
    if (own === undefined) return typeOf((values[0] as { alias: string }).alias);
    return typeof own === 'object' ? 'color' : typeof own;
  };
  return {
    modes: listed,
    mode: active.id,
    items: variables.map(({ id, name, values }) => ({
      ...{ id, name, type: typeOf(id) },
      values: Object.fromEntries(listed.map((mode, at) => [mode.id, values[at]])),
    })) as unknown as Variable[],
  };
}

/** `variables` without IDs, as `set` takes it: the modes, then a line for each variable. */
export function view(variables: VariableSet | undefined): string[] {
  if (variables === undefined) return [];
  const { modes, mode, items } = variables;
  const shown = (value: unknown): string => {
    if (typeof value === 'object' && 'alias' in value!) {
      const at = items.findIndex(({ id }) => id === value.alias);
      return `>${items[at]!.name}${at}`;
    }
    const colour = Object.keys(COLOURS).find(
      (name) => JSON.stringify(COLOURS[name]) === JSON.stringify(value),
    );
    return colour ?? JSON.stringify(value);
  };
  return [
    modes.map(({ id, name }) => (id === mode ? `${name}*` : name)).join(' '),
    ...items.map(({ name, values }) =>
      [name, ...modes.map(({ id }) => shown(values[id]))].join(' '),
    ),
  ];
}

/** A rectangle of `paint` whose fill is the variable `id`. */
export const inked = (id: string, paint: object = RED, more: object = {}): Spec =>
  rect(paint, { bindings: { fill: { variable: id } }, ...more });

/** The clipboard text after `ids` of a document with `variables` were copied. */
export function copied(variables: Tables['variables'], page: Page, ...ids: string[]): string {
  const source = editorOn(styled({ variables: variables! }, page), 's');
  ok(source, { type: 'copy', ids: ids.length > 0 ? ids : Object.keys(page) });
  return source.query({ type: 'clipboard' })!;
}
export const onto = (variables?: Tables['variables'], page: Page = { own: rect(GREEN) }) =>
  editorOn(styled(variables === undefined ? {} : { variables }, page));

/** Pastes `text` in one step that undo and redo cover; the document is valid. */
export function paste(editor: Editor, text: string): readonly string[] {
  const ids = oneStep(editor, { type: 'paste', text });
  valid(documentOf(editor));
  return ids;
}
export const variablesOf = (editor: Editor): VariableSet | undefined =>
  documentOf(editor).variables;

export type Json = Record<string, unknown>;
export const read = (text: string) =>
  JSON.parse(text.slice(FRAGMENT_MARKER.length + 1)) as Json & {
    nodes: Record<string, Json>;
    tables: { variables: { modes: Json[]; mode: string; items: Json[] } } & Json;
  };
export const write = (fragment: unknown) => `${FRAGMENT_MARKER}\n${JSON.stringify(fragment)}`;
