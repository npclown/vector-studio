import { readFileSync } from 'node:fs';
import path from 'node:path';
import { serializeDocument, type DocumentV8, type NodeV8 } from '@vector-studio/model';
import { expect } from 'vitest';
import { createEditor, type Command, type Editor } from '../../packages/editor-core/src/index.js';

// V-122 (docs/plans/viz-v122-nested-instances-component-properties-contract.md): documents with an
// instance inside a component, and an editor on them.

/** The committed text of a fixture under `tests/fixtures/v122`. */
export const fixtureText = (name: string): string =>
  readFileSync(path.resolve(import.meta.dirname, '../fixtures/v122', name), 'utf8');

type Spec = Readonly<{ type?: string; children?: Record<string, Spec>; [field: string]: unknown }>;

/** The nodes of nested specs on one page each; a spec without a type is a rectangle. */
export function build(...pages: Record<string, Spec>[]): DocumentV8 {
  const nodes: Record<string, NodeV8> = {};
  const add = (id: string, parent: string, spec: Spec) => {
    const { type = 'rectangle', children, ...rest } = spec;
    nodes[id] = {
      id,
      name: id,
      parent,
      frame: { x: 0, y: 0, width: 10, height: 10 },
      rotation: 0,
      constraints: { horizontal: 'start', vertical: 'start' },
      opacity: 1,
      visible: true,
      type,
      ...(children === undefined ? {} : { children: Object.keys(children) }),
      ...(type === 'instance' ? { symbol: '', textOverrides: {} } : {}),
      ...(type === 'rectangle' ? { cornerRadii: [0, 0, 0, 0] } : {}),
      ...(type === 'instance' || type === 'group' || type === 'maskGroup'
        ? {}
        : { fills: [], stroke: null }),
      effects: [],
      blendMode: children !== undefined || type === 'instance' ? 'passThrough' : 'normal',
      ...rest,
    } as unknown as NodeV8;
    for (const [child, inner] of Object.entries(children ?? {})) add(child, id, inner);
  };
  pages.forEach((top, index) => {
    for (const [id, spec] of Object.entries(top)) add(id, `page-${index + 1}`, spec);
  });
  return {
    schemaVersion: 8,
    id: 'built',
    pages: pages.map((top, index) => ({
      id: `page-${index + 1}`,
      name: `Page ${index + 1}`,
      children: Object.keys(top),
    })),
    nodes,
  };
}
export const symbol = (children: Record<string, Spec>, more: object = {}): Spec => ({
  type: 'symbol',
  children,
  ...more,
});
export const instance = (of: string, more: object = {}): Spec => ({
  type: 'instance',
  symbol: of,
  ...more,
});
/** `levels` groups in each other named `<name>1` on, the innermost holding `inner`. */
export function chain(name: string, levels: number, inner: Record<string, Spec>) {
  let held = inner;
  for (let at = levels; at > 0; at -= 1) {
    held = { [`${name}${at}`]: { type: 'group', children: held } };
  }
  return held;
}

/** An editor on `document` that draws the IDs `n1`, `n2`, ..., or those of `ids`. */
export function editorOn(document: unknown, ids?: () => string): Editor {
  let count = 0;
  return createEditor({ document, ids: ids ?? (() => `n${++count}`) });
}
export const documentOf = (editor: Editor): DocumentV8 => editor.getSnapshot().document;
export const textOf = (editor: Editor): string => serializeDocument(documentOf(editor));
export const nodeOf = (editor: Editor, id: string): NodeV8 => {
  const { nodes } = documentOf(editor);
  if (!Object.hasOwn(nodes, id)) throw new Error(`no node ${id}`);
  return nodes[id]!;
};

export function ok(editor: Editor, command: Command): readonly string[] {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}
/** Runs `command` as one undo step whose undo restores the document byte for byte. */
export function oneStep(editor: Editor, command: Command): readonly string[] {
  const before = textOf(editor);
  const depth = editor.getSnapshot().history.undoDepth;
  const ids = ok(editor, command);
  expect(editor.getSnapshot().history.undoDepth).toBe(depth + 1);
  const after = textOf(editor);
  ok(editor, { type: 'undo' });
  expect(textOf(editor)).toBe(before);
  ok(editor, { type: 'redo' });
  expect(textOf(editor)).toBe(after);
  return ids;
}
/** Expects `command` to fail so and to change nothing. */
export function fails(editor: Editor, command: Command, code: string, at: string): void {
  const before = documentOf(editor);
  expect(editor.execute(command), command.type).toEqual({ ok: false, code, path: at });
  expect(documentOf(editor)).toBe(before);
}
