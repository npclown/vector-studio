import type {
  DocumentV8,
  InstanceNodeV8,
  NodeOverride,
  NodeV8,
  TextRun,
} from '@vector-studio/model';
import { resolvedVariableValue } from '@vector-studio/model';
import { expect } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '../../packages/editor-core/src/index.js';
import { ExpansionCache, type Expansion } from '../../packages/editor-core/src/expansion.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { projectPage } from '../../packages/editor-core/src/projector.js';
import { documentModes } from '../../packages/editor-core/src/shown-modes.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { RecordingRenderer } from './p5-recording-renderer.js';
import { doc, raw, valid } from './v147-numbers.js';
import type { Loose } from './v78-layout-documents.js';

// V-147 unit U3 (docs/plans/viz-v147-variables-sizes-text-contract.md, section 5): the oracle of
// X1. Every component that an instance shows is copied once per variable mode it is shown in, the
// copy is given that mode by `setNodeVariableMode`, whose follow pass writes the values and lays
// out in the document (V147-E2), inner components first, and the instance is made one of the copy.
// The copy then stores what its place shows, so its expansion needs no value of another mode.

export type Shown = Readonly<{
  frame: readonly number[];
  visible: boolean;
  text?: readonly (readonly [string, number])[];
  sizing?: string;
  autoLayout?: unknown;
  children?: readonly string[];
  size?: unknown;
  content?: Readonly<Record<string, Shown>>;
}>;

const port = createFakeTextLayout();
const layouts = new TextLayoutCache(port);
export const layout = (node: Parameters<TextLayoutCache['layout']>[0]) => layouts.layout(node);
export const freshCache = () => new ExpansionCache(undefined, { layout, generation: () => 0 });

const rounded = (value: number) => Math.round(value * 1e6) / 1e6 + 0;

/** The boxes, words and visibility of an expansion, its IDs mapped by `name`. */
export function geometryOf(
  expansion: Expansion,
  name: (id: string) => string = (id) => id,
): Readonly<Record<string, Shown>> {
  const out: Record<string, Shown> = {};
  for (const [id, node] of expansion.nodes) {
    const { x, y, width, height } = node.frame;
    const nested = expansion.nested.get(id);
    const size = nested?.size;
    out[name(id)] = {
      frame: [x, y, width, height].map(rounded),
      visible: node.visible,
      ...(node.type === 'text'
        ? {
            text: node.runs.map((run) => [run.text, rounded(run.size)] as const),
            sizing: node.sizing,
          }
        : {}),
      ...('autoLayout' in node ? { autoLayout: node.autoLayout } : {}),
      ...('children' in node ? { children: node.children.map(name) } : {}),
      ...(size ? { size: [size.width, size.height].map(rounded) } : {}),
      ...(nested ? { content: geometryOf(nested, name) } : {}),
    };
  }
  return out;
}

/** What instance `id` of `document` shows, read by `cache`. */
export function shownBy(
  document: DocumentV8,
  id: string,
  cache = freshCache(),
): Readonly<Record<string, Shown>> {
  const result = cache.expand(document, id);
  if (result?.ok !== true) throw new Error(`no expansion of ${id}`);
  return geometryOf(result.expansion);
}

const ownMode = (node: NodeV8 | undefined) =>
  (node as { variableMode?: string } | undefined)?.variableMode;
const copyName = (id: string, mode: string) => `${id}@${mode}`;
const nameOf = (id: string) => id.split('@')[0]!;

/** X5: the runs of an override in the size of `mode`, where they follow the variable. */
function sizedRuns(
  document: DocumentV8,
  source: NodeV8,
  runs: readonly TextRun[],
  mode: string,
): readonly TextRun[] {
  const ref = source.bindings?.fontSize;
  if (ref === undefined || !('variable' in ref)) return runs;
  const at = (id: string) => resolvedVariableValue(document, ref.variable, id);
  const follows = document.variables!.modes.some(({ id }) =>
    runs.every(({ size }) => size === at(id)),
  );
  return follows ? runs.map((run) => ({ ...run, size: at(mode) as number })) : runs;
}

/** What X1 says instance `id` of `document` shows, and the box it then has. */
export function oracle(
  document: DocumentV8,
  id: string,
): Readonly<{ shown: Readonly<Record<string, Shown>>; box: readonly number[] }> {
  const nodes: Record<string, unknown> = { ...document.nodes };
  const pages = document.pages.map((page) => ({ ...page, children: [...page.children] }));
  /** The copies, inner components first. */
  const copies: (readonly [string, string])[] = [];
  const text = (instance: InstanceNodeV8, modes: (id: string) => string) =>
    Object.fromEntries(
      Object.entries(instance.textOverrides).map(([key, { runs }]) => {
        const mode = modes(key);
        const source = document.nodes[key]!;
        return [
          copyName(key, modes(instance.symbol)),
          { runs: sizedRuns(document, source, runs, mode) },
        ];
      }),
    );
  const placed = (instance: InstanceNodeV8, place: string): InstanceNodeV8 => {
    const root = instance.variableMode ?? ownMode(document.nodes[instance.symbol]) ?? place;
    const modes = copy(instance.symbol, root);
    const overrides = Object.entries(instance.overrides ?? {}).map(([key, value]) => [
      copyName(key, root),
      value,
    ]);
    return {
      ...instance,
      symbol: copyName(instance.symbol, root),
      textOverrides: text(instance, modes),
      ...(overrides.length === 0
        ? {}
        : { overrides: Object.fromEntries(overrides) as Record<string, NodeOverride> }),
    };
  };
  /** Copies component `symbol` for root mode `mode`; the place modes of its layers. */
  const copy = (symbol: string, mode: string): ((id: string) => string) => {
    const at = new Map<string, string>([[symbol, mode]]);
    const add = (key: string, above: string) => {
      const node = document.nodes[key]!;
      const own = key === symbol ? mode : (ownMode(node) ?? above);
      at.set(key, own);
      const inner = node.type === 'instance' ? placed(node, above) : node;
      return { inner, own };
    };
    const made: Record<string, unknown> = {};
    const walk = (key: string, above: string) => {
      const { inner, own } = add(key, above);
      const children = 'children' in inner ? inner.children : undefined;
      made[copyName(key, mode)] = {
        ...inner,
        id: copyName(key, mode),
        parent: key === symbol ? inner.parent : copyName(inner.parent, mode),
        ...(children === undefined ? {} : { children: children.map((id) => copyName(id, mode)) }),
      };
      for (const child of children ?? []) walk(child, own);
    };
    walk(symbol, mode);
    const name = copyName(symbol, mode);
    if (!Object.hasOwn(nodes, name)) {
      Object.assign(nodes, made);
      const { parent } = document.nodes[symbol]!;
      pages.find((page) => page.id === parent)!.children.push(name);
      copies.push([name, mode]);
    }
    return (key) => at.get(key)!;
  };
  const instance = document.nodes[id] as InstanceNodeV8;
  nodes[id] = placed(instance, documentModes(document)(id)!);
  const target = createEditor({
    document: JSON.parse(JSON.stringify({ ...document, pages, nodes })) as unknown,
    ids: createCounterIdSource('o'),
    textLayout: port,
  });
  for (const [name, mode] of copies) {
    const command = { type: 'setNodeVariableMode', ids: [name], mode } as Command;
    const result = target.execute(command);
    if (!result.ok) throw new Error(`oracle ${name}: ${result.code} ${result.path ?? ''}`);
  }
  const done = target.query({ type: 'document' });
  const result = freshCache().expand(done, id);
  if (result?.ok !== true) throw new Error(`oracle: no expansion of ${id}`);
  const { x, y, width, height } = done.nodes[id]!.frame;
  return {
    shown: geometryOf(result.expansion, nameOf),
    box: [x, y, width, height].map(rounded),
  };
}

/** An editor on `document` with the fake text layout. */
export const editorOn = (document: object): Editor =>
  createEditor({
    document: JSON.parse(JSON.stringify(valid(document))) as unknown,
    ids: createCounterIdSource('n'),
    textLayout: port,
  });

/** An editor with a renderer that holds the scene. */
export type Stage = Readonly<{ editor: Editor; renderer: RecordingRenderer }>;

/** An editor on `nodes`, shown; loading lays nothing out, so a fixture is given as laid out. */
export const stageOf = (nodes: readonly Loose[], tables: object | null): Stage =>
  onStage(editorOn(raw(nodes, tables)));

/** `editor`, shown. */
export function onStage(editor: Editor): Stage {
  const renderer = new RecordingRenderer('supported', {
    pathFills: 'supported',
    paints: 'gradient',
    dashes: 'supported',
    groupOpacity: 'supported',
    textNodes: 'supported',
  });
  editor.attachRenderer(renderer);
  const stage = { editor, renderer };
  fresh(stage, 'load');
  return stage;
}

const instancesOn = (document: DocumentV8): InstanceNodeV8[] =>
  Object.values(document.nodes).filter((node) => node.type === 'instance');

/**
 * Holds the editor to fresh work: the document loads, the cache answers what a new one does, also
 * for the validity levels, and the renderer's scene is that of a projection without a memo.
 */
export function fresh({ editor, renderer }: Stage, what: string): void {
  const document = doc(editor);
  valid(JSON.parse(JSON.stringify(document)));
  const cache = internalsOf(editor).expansions;
  const other = freshCache();
  for (const { id } of instancesOn(document)) {
    expect(cache.expand(document, id), `${what}: ${id}`).toEqual(other.expand(document, id));
    expect(cache.levels(document, id), `${what}: levels of ${id}`).toEqual(
      freshCache().levels(document, id),
    );
  }
  const { nodes } = projectPage(
    document,
    editor.query({ type: 'activePage' }),
    () => null,
    new Set(),
    undefined,
    other,
    undefined,
    layout,
  );
  const scene = renderer.mirror.readRetainedScene()!;
  expect(new Map(scene.nodes.map((node) => [node.id, node])), `${what}: scene`).toEqual(
    new Map(nodes),
  );
}

/** Whether `id` lies in a component, where an instance is no one's to compare. */
function inComponent(document: DocumentV8, id: string): boolean {
  let node: NodeV8 | undefined = document.nodes[id];
  while (node !== undefined && node.type !== 'symbol') node = document.nodes[node.parent];
  return node !== undefined;
}

/** `fresh`, and every instance outside a component shows what the oracle of X1 says. */
export function settled(stage: Stage, what: string): void {
  fresh(stage, what);
  const document = doc(stage.editor);
  for (const { id, frame } of instancesOn(document)) {
    if (inComponent(document, id)) continue;
    const { shown, box } = oracle(document, id);
    expect(shownBy(document, id), `${what}: ${id}`).toEqual(shown);
    const { x, y, width, height } = frame;
    expect([x, y, width, height].map(rounded), `${what}: box of ${id}`).toEqual(box);
  }
}

/**
 * `shown` without the boxes of what is hidden. A layer hidden in an auto-layout frame keeps the box
 * it had when it was last laid out, and the oracle lays out once per component.
 */
export function seen(shown: Readonly<Record<string, Shown>>): Readonly<Record<string, Shown>> {
  const out: Record<string, Shown> = {};
  const hide = (id: string) => {
    out[id] = { frame: [], visible: false };
    for (const child of shown[id]!.children ?? []) hide(child);
  };
  for (const [id, layer] of Object.entries(shown)) {
    if (out[id] !== undefined) continue;
    const { content } = layer;
    out[id] = content === undefined ? layer : { ...layer, content: seen(content) };
    if (!layer.visible) hide(id);
  }
  return out;
}

/**
 * A text layout of one font until `arrive`, which replaces it by one three times as wide and starts
 * a new generation.
 */
export function arrivingFont(): Readonly<{
  text: Readonly<{ generation: () => number; layout: typeof layout }>;
  arrive: () => void;
}> {
  let generation = 0;
  return {
    text: {
      generation: () => generation,
      layout: (node) => {
        if (generation === 0) return layout(node);
        const runs = node.runs.map((run) => ({ ...run, text: run.text.repeat(3) }));
        return layout({ ...node, runs });
      },
    },
    arrive: () => void (generation += 1),
  };
}
