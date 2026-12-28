import {
  splitOverridePath,
  validateDocument,
  type DocumentV8,
  type NodeV8,
} from '@vector-studio/model';
import { expect } from 'vitest';
import {
  createEditor,
  type Command,
  type CommandResult,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { ExpansionCache, type Expansion } from '../../packages/editor-core/src/expansion.js';
import { projectPage } from '../../packages/editor-core/src/projector.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { RecordingRenderer } from './p5-recording-renderer.js';
import { build, instance, symbol } from './v122-nested.js';

// V-138 unit U3 (docs/plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md, B-X1
// to X6): components bound to variables, instances of them in several places, and an editor whose
// canvas and cache are compared with fresh ones after every change.

const colour = (r: number, g: number, b: number) => ({ r, g, b, a: 1 });
export const red = colour(1, 0, 0);
export const blue = colour(0, 0, 1);
export const green = colour(0, 1, 0);
export const grey = colour(0.5, 0.5, 0.5);
export const pink = colour(1, 0.5, 0.5);

export const box = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});
export const fills = (paint: object) => [{ paint, visible: true, opacity: 1, blendMode: 'normal' }];
export const border = (color: object, width = 2) => ({
  width,
  color,
  cap: 'butt',
  join: 'miter',
  miterLimit: 4,
  dash: null,
});
export const run = (text: string, color: object = red, more: object = {}) => ({
  text,
  family: 'Inter',
  size: 10,
  color,
  ...more,
});
export const words = (text: string, more: object = {}) => ({
  type: 'text',
  frame: box(30, 10, 50, 20),
  runs: [run(text)],
  align: 'left',
  letterSpacing: 0,
  lineHeight: 1.2,
  sizing: 'fixed',
  fills: undefined,
  stroke: undefined,
  bindings: { text: { variable: 'ink' } },
  ...more,
});
export const ink = { fill: { variable: 'ink' } };
export const dark = { variableMode: 'dark' };
export const light = { variableMode: 'light' };

type Values = Readonly<Record<string, unknown>>;
const item = (id: string, type: string, values: Values) => ({ id, name: id, type, values });

/** Ink is red in Light and blue in Dark, `line` green and grey; `see`, `wide` and `round` numbers. */
export const variables = (more: Readonly<Record<string, Values>> = {}, mode = 'light') => ({
  modes: [
    { id: 'light', name: 'Light' },
    { id: 'dark', name: 'Dark' },
  ],
  mode,
  items: [
    item('ink', 'color', { light: red, dark: blue, ...more.ink }),
    item('line', 'color', { light: green, dark: grey, ...more.line }),
    item('see', 'number', { light: 1, dark: 0.5, ...more.see }),
    item('wide', 'number', { light: 2, dark: 10, ...more.wide }),
    item('round', 'number', { light: 0, dark: 8, ...more.round }),
    item('base', 'color', { light: red, dark: blue, ...more.base }),
  ],
});

/** Everything of the button's root is bound. */
export const BUTTON = {
  frame: box(0, 0, 100, 40),
  fills: fills(red),
  stroke: border(green),
  bindings: {
    fill: { variable: 'ink' },
    stroke: { variable: 'line' },
    strokeWidth: { variable: 'wide' },
    opacity: { variable: 'see' },
    cornerRadius: { variable: 'round' },
  },
};

/** The button's content: a dot, a label, a hint that follows a property, and a frame in Light. */
export const content = () => ({
  dot: { frame: box(5, 5, 20, 20), fills: fills(red), bindings: ink },
  label: words('Go'),
  hint: words('Hint', { propertyRefs: { text: 't' } }),
  lit: {
    type: 'frame',
    frame: box(80, 5, 15, 15),
    fills: fills(red),
    bindings: ink,
    ...light,
    children: { spot: { frame: box(1, 1, 5, 5), fills: fills(red), bindings: ink } },
  },
});

/**
 * On the first page a button, a card with a button and one with a key of its own, and a sheet that
 * holds a card; a Light frame `L` and a Dark one `D`, each with an instance of the button (`lb`,
 * `db`) and of the sheet (`ls`, `ds`). The second page has a Dark frame `E` with a button.
 */
export function base(changes: Readonly<Record<string, object>> = {}, tables: object = variables()) {
  const document = build(
    {
      button: symbol(content(), {
        ...BUTTON,
        properties: [{ id: 't', name: 'Hint', type: 'text' }],
      }),
      card: symbol(
        {
          b: instance('button', { frame: box(10, 10, 100, 40) }),
          bd: instance('button', { frame: box(10, 60, 100, 40), ...dark }),
        },
        { frame: box(0, 100, 120, 120), fills: fills(red), bindings: ink },
      ),
      sheet: symbol(
        { c: instance('card', { frame: box(10, 10, 120, 120) }) },
        { frame: box(0, 250, 150, 150) },
      ),
      L: {
        type: 'frame',
        frame: box(300, 0, 300, 300),
        ...light,
        children: {
          lb: instance('button', { frame: box(10, 10, 100, 40) }),
          ls: instance('sheet', { frame: box(10, 100, 150, 150) }),
        },
      },
      D: {
        type: 'frame',
        frame: box(700, 0, 300, 300),
        ...dark,
        children: {
          db: instance('button', { frame: box(10, 10, 100, 40) }),
          ds: instance('sheet', { frame: box(10, 100, 150, 150) }),
        },
      },
    },
    {
      E: {
        type: 'frame',
        frame: box(0, 0, 200, 200),
        ...dark,
        children: { eb: instance('button', { frame: box(10, 10, 100, 40) }) },
      },
    },
  );
  const nodes = { ...document.nodes } as Record<string, NodeV8>;
  for (const [id, change] of Object.entries(changes)) {
    nodes[id] = { ...nodes[id], ...change } as NodeV8;
  }
  return valid({ ...document, nodes, variables: tables });
}

/** `value` as a load gives it, without undefined fields. */
export function valid(value: object): DocumentV8 {
  const result = validateDocument(JSON.parse(JSON.stringify(value)));
  if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
  return result.document;
}

const port = createFakeTextLayout();

export type Target = Readonly<{ editor: Editor; renderer: RecordingRenderer }>;

/** An editor on `document` with a renderer that holds the scene. */
export function editorOf(document: object): Target {
  let count = 0;
  const editor = createEditor({ document, ids: () => `n${++count}`, textLayout: port });
  const renderer = new RecordingRenderer('supported', {
    pathFills: 'supported',
    paints: 'gradient',
    dashes: 'supported',
    groupOpacity: 'supported',
    textNodes: 'supported',
  });
  editor.attachRenderer(renderer);
  const target = { editor, renderer };
  current(target, 'load');
  return target;
}

export const documentOf = ({ editor }: Target): DocumentV8 => editor.query({ type: 'document' });
export const nodeOf = (target: Target, id: string): NodeV8 => documentOf(target).nodes[id]!;

/**
 * Holds the editor to fresh work: the document validates and loads, the cache answers what a new
 * one does, and the renderer's scene is that of a projection without a memo.
 */
export function current(target: Target, at: string): void {
  const document = documentOf(target);
  const loaded = createEditor({}).execute({ type: 'loadDocument', document });
  expect(loaded, `${at}: loads`).toMatchObject({ ok: true });
  const cache = internalsOf(target.editor).expansions;
  const fresh = new ExpansionCache();
  const layouts = new TextLayoutCache(port);
  for (const node of Object.values(document.nodes)) {
    if (node.type !== 'instance') continue;
    expect(cache.expand(document, node.id), `${at}: ${node.id}`).toEqual(
      fresh.expand(document, node.id),
    );
    expect(cache.levels(document, node.id), `${at}: levels of ${node.id}`).toEqual(
      new ExpansionCache().levels(document, node.id),
    );
  }
  const { nodes } = projectPage(
    document,
    target.editor.query({ type: 'activePage' }),
    () => null,
    new Set(),
    undefined,
    fresh,
    undefined,
    (node) => layouts.layout(node),
  );
  const scene = target.renderer.mirror.readRetainedScene()!;
  expect(new Map(scene.nodes.map((node) => [node.id, node])), `${at}: scene`).toEqual(
    new Map(nodes),
  );
}

export function execute(target: Target, command: Command): CommandResult {
  const result = target.editor.execute(command);
  current(target, command.type);
  return result;
}

/** Runs a command that must succeed. */
export function step(target: Target, command: Command): readonly string[] {
  const result = execute(target, command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

/** `command` as one undo step, `test` holding after it and again after undo and redo. */
export function once(target: Target, command: Command, test: () => void = () => {}): void {
  const { undoDepth } = target.editor.getSnapshot().history;
  const before = documentOf(target);
  step(target, command);
  expect(target.editor.getSnapshot().history.undoDepth).toBe(undoDepth + 1);
  test();
  step(target, { type: 'undo' });
  expect(documentOf(target)).toEqual(before);
  step(target, { type: 'redo' });
  test();
}

export function expansionOf(document: DocumentV8, id: string): Expansion {
  const result = new ExpansionCache().expand(document, id);
  if (result?.ok !== true) throw new Error(`no expansion of ${id}`);
  return result.expansion;
}

/** The layer that `key` names (a path for a nested one) as instance `id` shows it. */
export function layer(target: Target | DocumentV8, id: string, key: string): NodeV8 {
  let expansion = expansionOf('editor' in target ? documentOf(target) : target, id);
  const ids = splitOverridePath(key);
  for (const above of ids.slice(0, -1)) expansion = expansion.nested.get(above)!;
  return expansion.nodes.get(ids.at(-1)!)!;
}

/** The one paint of a node: its text colour, else its top fill. */
export function paintOf(node: NodeV8): unknown {
  if (node.type === 'text') {
    const [first, ...rest] = node.runs;
    for (const { color } of rest) expect(color).toEqual(first!.color);
    return first!.color;
  }
  return 'fills' in node ? node.fills.at(-1)?.paint : undefined;
}

/** The paint of layer `key` as instance `id` shows it. */
export const shows = (target: Target | DocumentV8, id: string, key: string): unknown =>
  paintOf(layer(target, id, key));
