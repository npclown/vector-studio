import { parseDocument, serializeDocument, type DocumentV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, DocumentCommand, Editor } from '../../packages/editor-core/src/index.js';
import { layoutFrame, layoutSizingOf } from '../../packages/editor-core/src/auto-layout.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { subtree, treeDepth } from '../../packages/editor-core/src/tree.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import {
  autoLayout,
  box,
  frame,
  rect,
  sizing,
  text,
  type LaidNode,
  type Loose,
} from '../support/v78-layout-documents.js';
import {
  NUMBER_KEYS,
  PADDINGS,
  bound,
  comfy,
  doc,
  editorOf,
  group,
  instance,
  numberOf,
  symbol,
} from '../support/v147-numbers.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U1: V147-A05, random
// sequences of the commands that bind, rewrite, move and resize layers with bound numbers.

const PARTS = 10;
const RUNS = 30;
const COMMANDS = 100;

const at = (horizontal: string, vertical = 'start') => ({ constraints: { horizontal, vertical } });

/** Three modes; `far` is an alias of `near`, which is one of `base` in the third mode. */
const TABLES = {
  modes: ['compact', 'comfy', 'wide'].map((id) => ({ id, name: id })),
  mode: 'compact',
  items: [
    numberOf('base', 12, 18),
    numberOf('near', 4, { alias: 'base' }),
    numberOf('far', { alias: 'near' }, 30),
    numberOf('side', 40, 72.5),
  ].map((item, i) => ({
    ...item,
    values: { ...item.values, wide: i === 1 ? { alias: 'base' } : [25, 0, 9, 110 / 3][i] },
  })),
};

/** A layer with each key, in rows, columns, a plain frame, a group and a component. */
const START: readonly Loose[] = [
  frame('row', 'p1', box(0, 0, 300, 100), ['r1', 'r2', 'r3'], {
    autoLayout: autoLayout({ gap: 4, padding: [12, 0, 0, 4] }),
    ...bound({ gap: 'near', paddingTop: 'base', paddingLeft: 'far' }),
  }),
  rect('r1', 'row', box(4, 12, 40, 20), bound({ width: 'side' })),
  frame('r2', 'row', box(48, 12, 60, 30), ['k1', 'k2']),
  rect('k1', 'r2', box(0, 0, 40, 12), { ...at('startEnd'), ...bound({ width: 'side' }) }),
  text('k2', 'r2', box(0, 14, 12, 12), 'ab', {
    ...at('scale', 'scale'),
    runs: [{ text: 'ab', family: 'Inter', size: 12, color: { r: 0, g: 0, b: 0, a: 1 } }],
    ...bound({ fontSize: 'base' }),
  }),
  rect('r3', 'row', box(112, 12, 188, 20), { layoutSizing: sizing('fill', 'fixed') }),
  frame('col', 'p1', box(400, 0, 100, 200), ['c1', 'c2'], {
    autoLayout: autoLayout({ direction: 'vertical', gap: 18, padding: [0, 30, 0, 0] }),
    ...comfy,
    ...bound({ gap: 'near', paddingRight: 'far' }),
  }),
  rect('c1', 'col', box(0, 0, 72.5, 20), bound({ width: 'side' })),
  text('c2', 'col', box(0, 38, 27, 18), 'abc', {
    runs: [{ text: 'abc', family: 'Inter', size: 18, color: { r: 0, g: 0, b: 0, a: 1 } }],
    ...bound({ fontSize: 'base' }),
  }),
  frame('box', 'p1', box(0, 300, 40, 100), ['b1', 'b2', 'g'], bound({ width: 'side' })),
  rect('b1', 'box', box(5, 0, 20, 10), at('scale')),
  rect('b2', 'box', box(5, 20, 20, 12), {
    rotation: 0.5,
    ...at('end'),
    ...bound({ height: 'base' }),
  }),
  group('g', 'box', box(5, 40, 40, 20), ['g1'], at('startEnd')),
  rect('g1', 'g', box(0, 0, 40, 20), bound({ width: 'side' })),
  symbol('s', box(600, 0, 48, 20), ['s1', 's2'], {
    autoLayout: autoLayout({ gap: 4 }),
    layoutSizing: sizing('hug', 'hug'),
    ...bound({ gap: 'near' }),
  }),
  rect('s1', 's', box(0, 0, 40, 20), bound({ width: 'side' })),
  rect('s2', 's', box(44, 0, 4, 20)),
  instance('i', 'p1', 's', box(600, 200, 48, 20)),
];

const LAYOUT_KEYS = new Set<string>(NUMBER_KEYS);
const layoutRefs = (document: DocumentV8, id: string) =>
  Object.keys(document.nodes[id]?.bindings ?? {}).filter((key) => LAYOUT_KEYS.has(key));

/** Lays out every auto-layout frame of the finished document again: nothing moves. */
function expectSettled(target: Editor, what: string): void {
  const document = doc(target);
  const draft = new Draft(document);
  const { layout } = target as unknown as { layout: Parameters<typeof layoutFrame>[0]['measure'] };
  const hugs = (id: string) => {
    const node = document.nodes[id]!;
    const { horizontal, vertical } = layoutSizingOf(node);
    return node.type === 'instance' && (horizontal === 'hug' || vertical === 'hug');
  };
  // An instance that hugs takes its size from its component, which this pass does not measure.
  const frames = Object.keys(document.nodes).filter(
    (id) =>
      (document.nodes[id] as LaidNode).autoLayout !== undefined && !subtree(draft, id).some(hugs),
  );
  frames.sort((a, b) => treeDepth(draft, b) - treeDepth(draft, a));
  for (const id of frames) layoutFrame({ tree: draft, measure: layout }, id);
  for (const id of draft.touched) {
    const [now, was] = [draft.node(id)!.frame, document.nodes[id]!.frame];
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      if (Math.abs(now[key] - was[key]) > 1e-6) {
        throw new Error(`${what}: ${id}.${key} ${was[key]} is laid out at ${now[key]}`);
      }
    }
  }
}

function expectSound(target: Editor, what: string): void {
  const written = serializeDocument(doc(target));
  const again = parseDocument(written);
  if (!again.ok) throw new Error(`${what}: ${again.code} ${again.path}`);
  if (serializeDocument(again.document) !== written) throw new Error(`${what}: reload differs`);
  expectSettled(target, what);
}

/** A random command on the document; many are refused, and change nothing. */
function randomCommand(next: () => number, document: DocumentV8): Command {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const between = (low: number, high: number) => low + next() * (high - low);
  const ids = Object.keys(document.nodes);
  const some = (test: (node: LaidNode) => boolean) =>
    pick(ids.filter((id) => test(document.nodes[id] as LaidNode))) ?? 'none';
  const holder = () => some(({ type }) => ['frame', 'symbol', 'instance'].includes(type));
  const laid = () => some((node) => node.autoLayout !== undefined);
  const modes = document.variables!.modes.map(({ id }) => id);
  const items = document.variables!.items.map(({ id }) => id);
  const styles = document.textStyles?.map(({ id }) => id) ?? [];
  const resize = () => {
    const id = pick(ids);
    const { x, y, width, height } = document.nodes[id]!.frame;
    const factor = between(0.4, 2);
    const size = { width: width * factor, height: next() < 0.5 ? height : height * factor };
    return { type: 'setFrames', frames: [{ id, frame: { x, y, ...size } }] };
  };
  const move = () => ({
    type: 'moveNodes',
    ids: [pick(ids)],
    parent: next() < 0.2 ? 'p1' : some((node) => node.children !== undefined),
    index: 0,
    ...(next() < 0.5 ? { order: 'index' } : {}),
  });
  const mode = () => ({
    type: 'setNodeVariableMode',
    ids: [holder()],
    mode: pick([...modes, null]),
  });
  const bindKey = () => {
    const key = pick(NUMBER_KEYS);
    return {
      type: 'bindProperty',
      ids: [
        key === 'fontSize'
          ? some(({ type }) => type === 'text')
          : key === 'gap' || (PADDINGS as readonly string[]).includes(key)
            ? laid()
            : pick(ids),
      ],
      key,
      ref: next() < 0.1 ? null : { variable: pick(items) ?? 'none' },
    };
  };
  const update = () => ({
    type: 'updateVariable',
    id: pick(items) ?? 'none',
    values: {
      [pick(modes)]: next() < 0.25 ? { alias: pick(items) } : Math.round(between(1, 90)) / 2,
    },
  });
  const sizes = ['fixed', 'hug', 'fill'];
  const makers: (() => unknown)[] = [
    ...[bindKey, bindKey, bindKey, bindKey, update, update, update, mode, mode, mode],
    ...[move, move, move, resize, resize, resize],
    () => ({ type: 'setVariableMode', id: pick(modes) }),
    () => ({ type: 'setVariableMode', id: pick(modes) }),
    () => ({ type: 'addVariableMode', name: 'More' }),
    () => ({ type: 'removeVariableMode', id: pick(modes) }),
    () => ({ type: 'createVariable', name: 'New', kind: 'number', value: between(1, 50) }),
    () => (next() < 0.3 ? { type: 'removeVariable', id: pick(items) ?? 'none' } : update()),
    () => ({ type: 'setLayout', ids: [laid()], autoLayout: { gap: Math.round(between(-5, 30)) } }),
    () => ({
      type: 'setLayout',
      ids: [some(({ type }) => type === 'frame')],
      autoLayout: next() < 0.3 ? null : { direction: pick(['horizontal', 'vertical']) },
    }),
    () => ({ type: 'setLayout', ids: [laid()], autoLayout: { wrap: next() < 0.5 } }),
    () => ({
      type: 'setLayout',
      ids: [pick(ids)],
      layoutSizing: { [pick(['horizontal', 'vertical'])]: pick(sizes) },
    }),
    () => ({
      type: 'setLayout',
      ids: [pick(ids)],
      layoutLimits: { [pick(['minWidth', 'maxWidth', 'maxHeight'])]: pick([null, 20, 60, 120]) },
    }),
    () => ({
      type: 'setLayout',
      ids: [pick(ids)],
      layoutPosition: pick(['auto', 'absolute']),
    }),
    () => ({
      type: 'setNodeProps',
      id: pick(ids),
      props: pick<object>([
        { visible: next() < 0.7 },
        at(pick(['start', 'end', 'center', 'startEnd', 'scale']), pick(['start', 'scale'])),
      ]),
    }),
    () => ({ type: 'scaleNodes', ids: [pick(ids)], factor: between(0.5, 1.6) }),
    () => ({
      type: 'setTextStyle',
      id: some(({ type }) => type === 'text'),
      ...{ start: 0, end: 1, style: { size: 12 } },
    }),
    () => ({
      type: 'createTextStyle',
      name: 'Body',
      style: { family: 'Inter', size: 12, letterSpacing: 0, lineHeight: 1 },
    }),
    () => ({
      type: 'bindProperty',
      ids: [some(({ type }) => type === 'text')],
      ...{ key: 'textStyle', ref: { style: pick(styles) ?? 'none' } },
    }),
    () => ({ type: 'duplicateNodes', ids: [pick(ids)] }),
    () => ({ type: 'copy', ids: [pick(ids)] }),
    () => ({ type: 'setSelection', ids: [pick(ids)] }),
    () => ({ type: 'paste' }),
    () => ({ type: 'copyStyle', id: pick(ids) }),
    () => ({ type: 'pasteStyle', ids: [pick(ids)] }),
    () => ({ type: 'groupNodes', ids: [pick(ids)], kind: pick(['group', 'frame']) }),
    () => ({ type: 'ungroupNodes', id: some(({ type }) => type === 'group') }),
    () => ({ type: 'createSymbol', ids: [holder()] }),
    () => ({ type: 'createInstance', symbol: some(({ type }) => type === 'symbol') }),
    () => ({ type: 'detachInstances', ids: [some(({ type }) => type === 'instance')] }),
    () => ({ type: 'undo' }),
    () => ({ type: 'redo' }),
  ];
  // A document stays small enough to check after every command.
  if (ids.length > 40 || next() < 0.02) return { type: 'deleteNodes', ids: [pick(ids)] };
  return pick(makers)() as Command;
}

/** Commands that a gesture takes, and which end no binding of a layout key (E1). */
const PASSES = new Set(['setNodeVariableMode', 'setVariableMode', 'moveNodes', 'updateVariable']);

describe('V147-A05 random sequences', () => {
  it.each(Array.from({ length: PARTS }, (_, part) => part))(
    'stay valid, laid out and bound, part %i',
    (part) => {
      const next = mulberry32(14700 + part);
      const done = new Map<string, number>();
      for (let sequence = 0; sequence < RUNS; sequence += 1) {
        const target = editorOf(START, TABLES);
        const { gesture } = internalsOf(target);
        for (let index = 0; index < COMMANDS; index += 1) {
          if (doc(target).variables === undefined) break;
          const before = doc(target);
          const command = randomCommand(next, before);
          const what = `part ${part}, sequence ${sequence}, command ${index}: ${JSON.stringify(command)}`;
          const inGesture = PASSES.has(command.type) || command.type === 'setFrames';
          let changed: boolean;
          if (inGesture && next() < 0.4) {
            gesture.begin();
            changed = gesture.update(command as DocumentCommand).ok;
            expectSoundUpdate(target, what);
            const again = randomCommand(next, doc(target));
            if (PASSES.has(again.type) || again.type === 'setFrames') {
              gesture.update(again as DocumentCommand);
              expectSoundUpdate(target, `${what} then ${JSON.stringify(again)}`);
              changed = false;
            }
            if (next() < 0.25) {
              gesture.cancel();
              if (doc(target) !== before) throw new Error(`${what}: cancel left a change`);
              continue;
            }
            gesture.commit();
          } else changed = target.execute(command).ok;
          expectSound(target, what);
          if (!changed) continue;
          done.set(command.type, (done.get(command.type) ?? 0) + 1);
          if (!PASSES.has(command.type)) continue;
          for (const id of Object.keys(before.nodes)) {
            if (doc(target).nodes[id] === undefined) continue;
            const [now, was] = [layoutRefs(doc(target), id), layoutRefs(before, id)];
            if (now.join() !== was.join())
              throw new Error(`${what}: ${id} had ${was.join()}, has ${now.join()}`);
          }
        }
      }
      for (const type of ['bindProperty', 'setNodeVariableMode', 'moveNodes', 'updateVariable']) {
        expect(done.get(type) ?? 0, type).toBeGreaterThan(20);
      }
    },
    60_000,
  );
});

/** A gesture update leaves groups and some frames to the commit, and is valid without them. */
function expectSoundUpdate(target: Editor, what: string): void {
  const written = serializeDocument(doc(target));
  const again = parseDocument(written);
  if (!again.ok) throw new Error(`${what}: update ${again.code} ${again.path}`);
}
