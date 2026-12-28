import {
  validateAnyDocument,
  validateDocument,
  type BindingKey,
  type DocumentV8,
  type NodeV8,
} from '@vector-studio/model';
import { expect } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type CommandResult,
  type Editor,
  type EditorOptions,
} from '../../packages/editor-core/src/index.js';
import { anchoredResize } from '../../packages/editor-core/src/auto-layout.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { frame, rawDocument, type Box, type LaidNode, type Loose } from './v78-layout-documents.js';

// Documents and helpers for the V-147 unit tests
// (docs/plans/viz-v147-variables-sizes-text-contract.md).

export type NumberKey = Extract<
  BindingKey,
  | 'gap'
  | 'paddingTop'
  | 'paddingRight'
  | 'paddingBottom'
  | 'paddingLeft'
  | 'width'
  | 'height'
  | 'fontSize'
>;
export const PADDINGS = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const;
export const NUMBER_KEYS: readonly NumberKey[] = [
  ...(['gap', ...PADDINGS] as const),
  ...(['width', 'height', 'fontSize'] as const),
];

/** A number variable with a value for Compact, which the document shows, and for Comfortable. */
export const numberOf = (id: string, compact: unknown, comfy: unknown) => ({
  id,
  name: id,
  type: 'number',
  values: { compact, comfy },
});

export const variables = (items: readonly object[], mode = 'compact') => ({
  modes: [
    { id: 'compact', name: 'Compact' },
    { id: 'comfy', name: 'Comfortable' },
  ],
  mode,
  items,
});

/** `space` 4 and 16, `side` 40 and 80, `type` 10 and 20. */
export const TOKENS = variables([
  numberOf('space', 4, 16),
  numberOf('side', 40, 80),
  numberOf('type', 10, 20),
]);
export const comfy = { variableMode: 'comfy' };

export const bound = (refs: Partial<Record<BindingKey, string>>) => ({
  bindings: Object.fromEntries(Object.entries(refs).map(([key, variable]) => [key, { variable }])),
});

export const symbol = (
  id: string,
  bounds: Box,
  children: string[],
  extra: Record<string, unknown> = {},
): Loose => ({ ...frame(id, 'p1', bounds, children, extra), type: 'symbol' });

export const instance = (
  id: string,
  parent: string,
  of: string,
  bounds: Box,
  extra = {},
): Loose => {
  const { fill, stroke, children, ...node } = frame(id, parent, bounds, []);
  void [fill, stroke, children];
  return { ...node, type: 'instance', symbol: of, textOverrides: {}, ...extra };
};

/** A `group`, `maskGroup` or `boolean`, whose box is that of its children. */
export const group = (
  id: string,
  parent: string,
  bounds: Box,
  children: string[],
  extra: Record<string, unknown> = {},
): Loose => {
  const { fill, stroke, ...node } = frame(id, parent, bounds, children);
  const own = extra.type === 'boolean' ? { fills: [], stroke } : {};
  void fill;
  return { ...node, type: 'group', ...own, ...extra };
};

export const raw = (nodes: readonly Loose[], tables: object | null = TOKENS) => ({
  ...rawDocument(nodes),
  ...(tables === null ? {} : { variables: tables }),
});

export function refusal(value: unknown) {
  const result = validateDocument(value);
  // The reader of files answers the same.
  expect(validateAnyDocument(value)).toEqual(result);
  return result.ok ? null : [result.code, result.path];
}

export function valid(value: unknown): DocumentV8 {
  const result = validateDocument(value);
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
}

export const doc = (target: Editor): DocumentV8 => target.query({ type: 'document' });
export const depth = (target: Editor) => target.query({ type: 'history' }).undoDepth;
export const nodeOf = (target: Editor, id: string) => doc(target).nodes[id]! as LaidNode;
export const boxOf = (target: Editor, id: string) => {
  const { x, y, width, height } = nodeOf(target, id).frame;
  return [x, y, width, height];
};
export const sizeOf = (target: Editor, id: string) => boxOf(target, id).slice(2);
export const refsOf = (target: Editor, id: string) =>
  Object.keys(nodeOf(target, id).bindings ?? {});
export const sizesIn = (target: Editor, id: string) =>
  (nodeOf(target, id) as NodeV8 & { type: 'text' }).runs.map(({ size }) => size);

export function check(target: Editor, what: string): void {
  const result = validateDocument(JSON.parse(JSON.stringify(doc(target))));
  expect(result.ok ? null : result, what).toBeNull();
}

export function run(target: Editor, command: unknown): CommandResult {
  const result = target.execute(command as Command);
  check(target, (command as Command).type);
  return result;
}

export function ok(target: Editor, command: unknown): readonly string[] {
  const result = run(target, command);
  if (!result.ok) throw new Error(`${result.code} ${result.path ?? ''}`);
  return result.ids;
}

/** Runs an edit that makes one undo step; undo gives the document before it back, redo repeats it. */
export function once<T>(target: Editor, edit: () => T): T {
  const before = doc(target);
  const steps = depth(target);
  const result = edit();
  check(target, 'edit');
  const after = doc(target);
  expect(depth(target)).toBe(steps + 1);
  ok(target, { type: 'undo' });
  expect(doc(target)).toEqual(before);
  ok(target, { type: 'redo' });
  expect(doc(target)).toEqual(after);
  return result;
}
export const step = (target: Editor, command: unknown) => once(target, () => ok(target, command));

/** An editor of `nodes`; loading lays nothing out, so a fixture gives the boxes as laid out. */
export function editorOf(
  nodes: readonly Loose[],
  tables: object | null = TOKENS,
  { measured = true, ...options }: EditorOptions & { measured?: boolean } = {},
): Editor {
  return createEditor({
    document: JSON.parse(JSON.stringify(valid(raw(nodes, tables)))) as unknown,
    ids: createCounterIdSource('n'),
    ...(measured ? { textLayout: createFakeTextLayout() } : {}),
    ...options,
  });
}

export const bind = (ids: readonly string[], key: string, variable: string | null) => ({
  type: 'bindProperty',
  ids,
  key,
  ref: variable === null ? null : { variable },
});

/** The command that sets `key` of `node` to `value` by hand (E1). */
export function direct(node: LaidNode, key: NumberKey, value: number): Command {
  const ids = [node.id];
  if (key === 'gap') return { type: 'setLayout', ids, autoLayout: { gap: value } };
  const side = (PADDINGS as readonly string[]).indexOf(key);
  if (side >= 0) {
    const padding = node.autoLayout!.padding.map((own, i) => (i === side ? value : own));
    return {
      type: 'setLayout',
      ids,
      autoLayout: { padding: padding as unknown as [number, number, number, number] },
    };
  }
  if (key === 'fontSize') {
    const end = (node as unknown as { runs: { text: string }[] }).runs.map((r) => r.text).join('');
    return { type: 'setTextStyle', id: node.id, start: 0, end: end.length, style: { size: value } };
  }
  const { width, height } = node.frame;
  const size = key === 'width' ? ([value, height] as const) : ([width, value] as const);
  const next = anchoredResize(node.frame, node.rotation, ...size);
  return { type: 'setFrames', frames: [{ id: node.id, frame: next }] };
}

/** The nodes of `document` without bindings, and without the sizing of `resized`. */
export function plain(document: DocumentV8, resized: readonly string[] = []) {
  return Object.fromEntries(
    Object.entries(document.nodes).map(([id, node]) => {
      const { bindings, layoutSizing, ...rest } = node as LaidNode;
      void bindings;
      return [
        id,
        resized.includes(id) || layoutSizing === undefined ? rest : { ...rest, layoutSizing },
      ];
    }),
  );
}

/** `node` without the key `key`. */
export function without(node: Loose, key: string): Loose {
  return Object.fromEntries(Object.entries(node).filter(([name]) => name !== key)) as Loose;
}
