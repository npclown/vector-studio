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
  symbol,
} from '../support/v147-numbers.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), units U1 and U2: V147-A05,
// random sequences of the commands that bind, rewrite, move and resize layers with bound numbers,
// words and visibility.

const PARTS = 10;
const RUNS = 30;
const COMMANDS = 100;

const at = (horizontal: string, vertical = 'start') => ({ constraints: { horizontal, vertical } });

const variable = (id: string, type: string, compact: unknown, comfy: unknown, wide: unknown) => ({
  id,
  name: id,
  type,
  values: { compact, comfy, wide },
});

/** Three modes; `far` is an alias of `near`, which is one of `base` in the third mode. */
const TABLES = {
  modes: ['compact', 'comfy', 'wide'].map((id) => ({ id, name: id })),
  mode: 'compact',
  items: [
    variable('base', 'number', 12, 18, 25),
    variable('near', 'number', 4, { alias: 'base' }, { alias: 'base' }),
    variable('far', 'number', { alias: 'near' }, 30, 9),
    variable('side', 'number', 40, 72.5, 110 / 3),
    variable('label', 'string', 'abc', 'one\ntwo', ''),
    variable('title', 'string', 'ab', { alias: 'label' }, 'missing'),
    variable('shown', 'boolean', true, false, { alias: 'extra' }),
    variable('extra', 'boolean', false, true, true),
  ],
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
    ...bound({ fontSize: 'base', characters: 'title' }),
  }),
  rect('r3', 'row', box(112, 12, 188, 20), {
    layoutSizing: sizing('fill', 'fixed'),
    ...bound({ visible: 'shown' }),
  }),
  frame('col', 'p1', box(400, 0, 100, 200), ['c1', 'c2'], {
    autoLayout: autoLayout({ direction: 'vertical', gap: 18, padding: [0, 30, 0, 0] }),
    ...comfy,
    ...bound({ gap: 'near', paddingRight: 'far' }),
  }),
  rect('c1', 'col', box(0, 0, 72.5, 20), bound({ width: 'side' })),
  text('c2', 'col', box(0, 38, 36, 36), 'one\ntwo', {
    runs: [{ text: 'one\ntwo', family: 'Inter', size: 18, color: { r: 0, g: 0, b: 0, a: 1 } }],
    paragraphs: [{ list: 'bullet' }, {}],
    ...bound({ fontSize: 'base', characters: 'label' }),
  }),
  frame('box', 'p1', box(0, 300, 40, 100), ['b1', 'b2', 'g'], bound({ width: 'side' })),
  rect('b1', 'box', box(5, 0, 20, 10), {
    visible: false,
    ...at('scale'),
    ...bound({ visible: 'extra' }),
  }),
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
  rect('s2', 's', box(44, 0, 4, 20), bound({ visible: 'shown' })),
  instance('i', 'p1', 's', box(600, 200, 48, 20)),
];

const KEYS = [...NUMBER_KEYS, 'characters', 'visible'] as const;
const LAYOUT_KEYS = new Set<string>(KEYS);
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
  const typeOf = (id: string) => document.variables!.items.find((item) => item.id === id)?.type;
  const ofType = (type: string) => pick(items.filter((id) => typeOf(id) === type)) ?? 'none';
  const words = () => pick(['', 'a', 'abcd', 'one\ntwo', 'one\ntwo\nthree', 'loop']);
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
    const key = pick(KEYS);
    const type = key === 'characters' ? 'string' : key === 'visible' ? 'boolean' : 'number';
    return {
      type: 'bindProperty',
      ids: [
        key === 'fontSize' || key === 'characters'
          ? some(({ type }) => type === 'text')
          : key === 'gap' || (PADDINGS as readonly string[]).includes(key)
            ? laid()
            : pick(ids),
      ],
      key,
      ref: next() < 0.1 ? null : { variable: next() < 0.1 ? pick(items) : ofType(type) },
    };
  };
  const value = (type: string | undefined) =>
    type === 'string'
      ? words()
      : type === 'boolean'
        ? next() < 0.5
        : Math.round(between(1, 90)) / 2;
  const update = () => {
    const id = pick(items) ?? 'none';
    const type = typeOf(id);
    return {
      type: 'updateVariable',
      id,
      values: { [pick(modes)]: next() < 0.25 ? { alias: ofType(type ?? '') } : value(type) },
    };
  };
  const sizes = ['fixed', 'hug', 'fill'];
  const makers: (() => unknown)[] = [
    ...[bindKey, bindKey, bindKey, bindKey, update, update, update, mode, mode, mode],
    ...[move, move, move, resize, resize, resize],
    () => ({ type: 'setVariableMode', id: pick(modes) }),
    () => ({ type: 'setVariableMode', id: pick(modes) }),
    () => ({ type: 'addVariableMode', name: 'More' }),
    () => ({ type: 'removeVariableMode', id: pick(modes) }),
    () => {
      const kind = pick(['number', 'string', 'boolean']);
      return { type: 'createVariable', name: 'New', kind, value: value(kind) };
    },
    () => ({
      type: 'setText',
      id: some(({ type }) => type === 'text'),
      ...{ start: 0, end: 0, text: pick(['x', '\n', '']) },
    }),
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

/** A random tree of plain and auto-layout frames, rectangles and texts with bound keys. */
function randomTree(next: () => number): Loose[] {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const whole = (low: number, high: number) => Math.round(low + next() * (high - low));
  const pins = ['start', 'end', 'center', 'startEnd', 'scale'];
  const nodes: Loose[] = [];
  const add = (parent: string, laid: boolean, depth: number): string => {
    const id = `n${nodes.length}`;
    const extra: Record<string, unknown> = {
      ...at(pick(pins), pick(pins)),
      ...(laid && next() < 0.6 ? { layoutPosition: 'absolute' } : {}),
    };
    const fills = laid && extra.layoutPosition === undefined && next() < 0.4;
    const refs = (keys: readonly string[]) => {
      const held = keys.filter(() => next() < 0.4);
      if (held.length > 0) {
        extra.bindings = Object.fromEntries(
          held.map((key) => [
            key,
            { variable: key === 'characters' ? 'w' : key === 'visible' ? 'v' : pick(['a', 'b']) },
          ]),
        );
      }
    };
    const size = (auto: boolean) => {
      const own = (key: string) => {
        if ((extra.bindings as Record<string, unknown> | undefined)?.[key] !== undefined)
          return 'fixed';
        return fills && next() < 0.6 ? 'fill' : auto && next() < 0.3 ? 'hug' : 'fixed';
      };
      extra.layoutSizing = sizing(own('width'), own('height'));
    };
    const place = box(whole(0, 60), whole(0, 60), whole(5, 90), whole(5, 90));
    const index = nodes.push({ id, parent }) - 1;
    const kind =
      depth === 0 ? 'frame' : depth > 3 ? 'rect' : pick(['frame', 'frame', 'rect', 'text']);
    if (kind === 'rect') {
      refs(['cornerRadius', 'width', 'height', 'visible']);
      if (fills) size(false);
      nodes[index] = rect(id, parent, place, extra);
    } else if (kind === 'text') {
      refs(['fontSize', 'characters', 'visible']);
      nodes[index] = text(id, parent, place, 'abc', extra);
    } else {
      const auto = next() < 0.5;
      refs([...(auto ? ['gap', 'paddingLeft'] : []), 'width', 'height', 'visible']);
      if (auto) {
        extra.autoLayout = autoLayout({ direction: pick(['horizontal', 'vertical']) });
      }
      if (auto || fills) size(auto);
      const count = 1 + Math.floor(next() * 3);
      const children = Array.from({ length: count }, () => add(id, auto, depth + 1));
      nodes[index] = frame(id, parent, place, children, extra);
    }
    return id;
  };
  add('p1', false, 0);
  // The values a binding needs in Compact.
  return nodes.map((node) => {
    const refs = Object.entries((node.bindings ?? {}) as Record<string, { variable: string }>);
    const now = JSON.parse(JSON.stringify(node)) as LaidNode & { runs: { size: number }[] };
    const { frame: size } = now as { frame: Record<string, number> };
    for (const [key, { variable }] of refs) {
      // `w` is `abc` and `v` true in Compact, as the tree has them.
      const to = { a: 40, b: 12 }[variable];
      if (to === undefined) continue;
      if (key === 'fontSize') now.runs[0]!.size = to;
      else if (key === 'gap') (now.autoLayout as { gap: number }).gap = to;
      else if (key === 'paddingLeft') (now.autoLayout!.padding as unknown as number[])[3] = to;
      else if (key === 'cornerRadius') Object.assign(now, { cornerRadii: [to, to, to, to] });
      else size[key] = to;
    }
    return now;
  });
}

/** In `other` only `b` changes. */
const PAIR = {
  modes: ['compact', 'comfy', 'wide', 'other'].map((id) => ({ id, name: id })),
  mode: 'compact',
  items: [
    { id: 'a', name: 'a', type: 'number', values: { compact: 40, comfy: 80, wide: 3, other: 40 } },
    { id: 'b', name: 'b', type: 'number', values: { compact: 12, comfy: 30, wide: 12, other: 55 } },
    {
      id: 'w',
      name: 'w',
      type: 'string',
      values: { compact: 'abc', comfy: 'one\ntwo', wide: '', other: 'abc' },
    },
    {
      id: 'v',
      name: 'v',
      type: 'boolean',
      values: { compact: true, comfy: true, wide: false, other: true },
    },
  ],
};

describe('V147-A03 random gestures (E2)', () => {
  /** Whether the layout passes over `id`: it or a layer around it is hidden in an auto layout. */
  const skipped = (document: DocumentV8, id: string): boolean => {
    const node = document.nodes[id] as LaidNode | undefined;
    if (node === undefined) return false;
    const { autoLayout: laid } = (document.nodes[node.parent] ?? {}) as Partial<LaidNode>;
    const inFlow = laid !== undefined && node.layoutPosition !== 'absolute';
    return (inFlow && !node.visible) || skipped(document, node.parent);
  };
  /**
   * The largest difference of a box or a font size between two documents. A layer that the layout
   * passes over has the box of the last update that showed it, until it is shown again.
   */
  const apart = (a: DocumentV8, b: DocumentV8) => {
    let most = 0;
    for (const [id, node] of Object.entries(a.nodes)) {
      const other = b.nodes[id]!;
      expect(other.visible).toBe(node.visible);
      if (skipped(a, id)) continue;
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        most = Math.max(most, Math.abs(node.frame[key] - other.frame[key]));
      }
      if (node.type !== 'text' || other.type !== 'text') continue;
      most = Math.max(most, Math.abs(node.runs[0]!.size - other.runs[0]!.size));
      expect(node.runs.map((run) => run.text)).toEqual(other.runs.map((run) => run.text));
    }
    return most;
  };
  const refs = (document: DocumentV8) =>
    Object.keys(document.nodes).map((id) => `${id}: ${layoutRefs(document, id).join()}`);
  const sizings = (document: DocumentV8) =>
    Object.values(document.nodes).map((node) => JSON.stringify(layoutSizingOf(node)));

  it.each(['setVariableMode', 'setNodeVariableMode', 'updateVariable'])(
    'several updates by %s are one',
    (type) => {
      const next = mulberry32(1472);
      const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
      let compared = 0;
      for (let run = 0; run < 600; run += 1) {
        const nodes = randomTree(next);
        // First passes settle the layout of the random boxes.
        const settled = editorOf(nodes, PAIR);
        for (const { id, type: kind } of nodes) {
          if (kind !== 'frame' || next() >= 0.15) continue;
          const mode = pick(['comfy', 'wide']);
          settled.execute({ type: 'setNodeVariableMode', ids: [id], mode });
        }
        const autos = nodes.filter((node) => node.autoLayout !== undefined).map(({ id }) => id);
        for (const counterAlign of ['center', 'start'] as const) {
          settled.execute({ type: 'setLayout', ids: autos, autoLayout: { counterAlign } });
        }
        // Each value and each free text changes and comes back, so that every text is measured.
        for (const by of [1, 0]) {
          for (const { id, type: kind, values } of PAIR.items) {
            if (kind === 'boolean') continue;
            const moved = Object.entries(values).map(
              ([mode, value]) =>
                [
                  mode,
                  typeof value === 'number' ? value + by : `${value}${'x'.repeat(by)}`,
                ] as const,
            );
            settled.execute({ type: 'updateVariable', id, values: Object.fromEntries(moved) });
          }
          for (const { id, type: kind, bindings } of nodes) {
            if (kind !== 'text' || bindings !== undefined) continue;
            settled.execute({
              type: 'setTextStyle',
              id,
              start: 0,
              end: 3,
              style: { size: 20 + by },
            });
          }
        }
        const start = JSON.parse(JSON.stringify(doc(settled))) as unknown;
        const holder = pick(nodes.filter((node) => node.type === 'frame')).id;
        const item = pick(['a', 'b', 'w', 'v']);
        const values = { w: ['', 'ab', 'abc', 'a\nb'], v: [true, false] }[item] ?? [1, 20, 55, 90];
        const command = () =>
          (type === 'setVariableMode'
            ? { type, id: pick(['compact', 'comfy', 'wide', 'other']) }
            : type === 'setNodeVariableMode'
              ? { type, ids: [holder], mode: pick([null, 'comfy', 'wide', 'other']) }
              : {
                  type,
                  id: item,
                  values: { compact: pick<string | number | boolean>(values) },
                }) as DocumentCommand;
        const commands = Array.from({ length: 2 + Math.floor(next() * 3) }, command);
        const play = (list: readonly DocumentCommand[]) => {
          const target = editorOf([], null, { document: start });
          const { gesture } = internalsOf(target);
          gesture.begin();
          for (const each of list) {
            const result = gesture.update(each);
            // A text that a frame scales below the least size refuses the command.
            if (!result.ok) {
              expect(result.path).toMatch(/\/size$/);
              return null;
            }
          }
          gesture.commit();
          return doc(target);
        };
        const what = `run ${run}: ${JSON.stringify(commands)}`;
        const [many, once] = [play(commands), play(commands.slice(-1))];
        if (many === null || once === null) continue;
        compared += 1;
        expect(refs(many), what).toEqual(refs(doc(settled)));
        expect(sizings(many), what).toEqual(sizings(once));
        expect(apart(many, once), what).toBeLessThan(1e-6);
      }
      expect(compared).toBeGreaterThan(550);
    },
    60_000,
  );

  it('updates of several kinds keep every binding', () => {
    const next = mulberry32(1473);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    for (let run = 0; run < 300; run += 1) {
      const nodes = randomTree(next);
      const target = editorOf(nodes, PAIR);
      target.execute({ type: 'setVariableMode', id: 'comfy' });
      const before = refs(doc(target));
      const frames = nodes.filter((node) => node.type === 'frame').map(({ id }) => id);
      const command = () =>
        pick([
          { type: 'setVariableMode', id: pick(['compact', 'comfy', 'wide']) },
          { type: 'setNodeVariableMode', ids: [pick(frames)], mode: pick([null, 'comfy', 'wide']) },
          {
            type: 'updateVariable',
            id: pick(['a', 'b']),
            values: { [pick(['compact', 'comfy'])]: pick([1, 20, 55, 90]) },
          },
        ]) as DocumentCommand;
      const { gesture } = internalsOf(target);
      const done: DocumentCommand[] = [];
      gesture.begin();
      for (let index = 0; index < 5; index += 1) {
        done.push(command());
        // A text that a frame scales below the least size refuses the command.
        const result = gesture.update(done.at(-1)!);
        if (!result.ok) expect(result.path).toMatch(/\/size$/);
        expect(refs(doc(target)), `run ${run}: ${JSON.stringify(done)}`).toEqual(before);
      }
      gesture.commit();
      expect(refs(doc(target))).toEqual(before);
    }
  }, 60_000);
});
