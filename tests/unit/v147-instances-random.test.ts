import type { DocumentV8, NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command, DocumentCommand, Editor } from '../../packages/editor-core/src/index.js';
import { hugsInEffect } from '../../packages/editor-core/src/auto-layout.js';
import { internalsOf } from '../../packages/editor-core/src/editor.js';
import { mulberry32 } from '../support/boolean-oracle.js';
import {
  autoLayout,
  box,
  frame,
  rect,
  sizing,
  text,
  type Loose,
} from '../support/v78-layout-documents.js';
import {
  editorOn,
  fresh,
  freshCache,
  onStage,
  oracle,
  seen,
  shownBy,
} from '../support/v147-instances.js';
import { doc, group, instance, numberOf, raw, symbol, variables } from '../support/v147-numbers.js';

// V-147 contract (docs/plans/viz-v147-variables-sizes-text-contract.md), unit U3: V147-A07 on
// random components, against the oracle of X1.

const PARTS = 6;
const RUNS = 40;

const variable = (id: string, type: string, compact: unknown, comfy: unknown) => ({
  ...numberOf(id, compact, comfy),
  type,
});
const TABLES = variables([
  numberOf('space', 4, 16),
  numberOf('inset', 6, 0),
  numberOf('side', 40, 80),
  numberOf('tall', 20, 12),
  numberOf('type', 10, 20),
  variable('label', 'string', 'ab', 'abcd ef'),
  variable('shown', 'boolean', true, false),
  variable('hidden', 'boolean', false, true),
]);
const NUMBERS = ['space', 'inset', 'side', 'tall', 'type'];
const CONSTRAINTS = ['start', 'end', 'center', 'startEnd', 'scale'];

/** Two components, the second with instances of the first, and four instances of each. */
function start(random: () => number): Readonly<{ target: Editor; instances: string[] }> {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const chance = (p: number) => random() < p;
  const size = () => 10 + Math.floor(random() * 60);
  const nodes: Loose[] = [];
  const binds: Command[] = [];
  let count = 0;
  const bind = (id: string, key: string, names: readonly string[], p = 0.5) => {
    if (!chance(p)) return;
    const ref = { variable: pick(names) };
    binds.push({ type: 'bindProperty', ids: [id], key, ref } as Command);
  };
  const rows = () => ({
    autoLayout: autoLayout({
      direction: pick(['horizontal', 'vertical']),
      gap: 5,
      padding: [1, 2, 3, 4],
      counterAlign: pick(['start', 'center', 'end']),
      primaryAlign: pick(['start', 'center', 'end', 'spaceBetween']),
      ...(chance(0.2) ? { wrap: true as const } : {}),
    }),
    layoutSizing: sizing(pick(['fixed', 'hug']), pick(['fixed', 'hug'])),
  });
  const bindRows = (id: string) => {
    bind(id, 'gap', NUMBERS);
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) bind(id, `padding${side}`, NUMBERS, 0.3);
  };
  const modes = () => (chance(0.15) ? { variableMode: pick(['compact', 'comfy']) } : {});
  const layers = (parent: string, inRows: boolean, depth: number, inner: string | null) => {
    const ids: string[] = [];
    const amount = 1 + Math.floor(random() * 3);
    for (let i = 0; i < amount; i += 1) {
      const id = `n${++count}`;
      ids.push(id);
      const at = box(Math.floor(random() * 40), Math.floor(random() * 40), size(), size());
      const fills = inRows && chance(0.3);
      const more = {
        constraints: { horizontal: pick(CONSTRAINTS), vertical: pick(CONSTRAINTS) },
        ...(fills
          ? { layoutSizing: sizing(pick(['fill', 'fixed']), pick(['fill', 'fixed'])) }
          : {}),
        ...(inRows && !fills && chance(0.2) ? { layoutPosition: 'absolute' } : {}),
        ...(chance(0.1) ? { rotation: pick([0.5, Math.PI / 2, Math.PI]) } : {}),
      };
      const kind = random();
      if (kind < 0.35) {
        nodes.push(rect(id, parent, at, more));
        bind(id, 'width', NUMBERS.slice(2));
        bind(id, 'height', NUMBERS.slice(2), 0.3);
      } else if (kind < 0.6) {
        const mode = pick(['autoWidth', 'autoWidth', 'autoHeight', 'fixed']);
        nodes.push(text(id, parent, at, pick(['ab', 'a b c']), { ...more, sizing: mode }));
        bind(id, 'fontSize', ['type', 'tall']);
        bind(id, 'characters', ['label'], 0.4);
      } else if (kind < 0.7 && depth < 2) {
        const kids = layers(id, false, depth + 1, inner);
        nodes.push(group(id, parent, at, kids, { constraints: more.constraints }));
      } else if (kind < 0.85 && depth < 2) {
        const auto = chance(0.6);
        const kids = layers(id, auto, depth + 1, inner);
        nodes.push(frame(id, parent, at, kids, { ...more, ...modes(), ...(auto ? rows() : {}) }));
        if (auto) bindRows(id);
        if (!auto) bind(id, 'width', NUMBERS.slice(2), 0.4);
      } else if (inner !== null) {
        const hugs = chance(0.6) ? { layoutSizing: sizing('hug', 'hug') } : {};
        nodes.push(instance(id, parent, inner, at, { ...more, ...modes(), ...hugs }));
      } else nodes.push(rect(id, parent, at, more));
      bind(id, 'visible', ['shown', 'hidden'], 0.2);
    }
    return ids;
  };
  const instances: string[] = [];
  let y = 0;
  let last: string | null = null;
  for (const name of ['c0', 'c1']) {
    const auto = chance(0.6);
    const children = layers(name, auto, 0, last);
    const at = box(0, y, 60 + size(), 60 + size());
    nodes.push(symbol(name, at, children, { ...(auto ? rows() : {}), ...modes() }));
    if (auto) bindRows(name);
    last = name;
    y += 300;
  }
  const places = [
    ['compactly', 'compact'],
    ['comfily', 'comfy'],
  ] as const;
  for (const [place, variableMode] of places) {
    const held: string[] = [];
    for (const of of ['c0', 'c1']) {
      for (const kind of ['hug', 'fixed', 'resized']) {
        const id = `${place}-${of}-${kind}`;
        const layoutSizing = kind === 'hug' ? sizing('hug', 'hug') : undefined;
        nodes.push(
          instance(id, place, of, box(0, 0, 100, 100), {
            ...(layoutSizing === undefined ? {} : { layoutSizing }),
          }),
        );
        held.push(id);
        instances.push(id);
      }
    }
    nodes.push(frame(place, 'p1', box(500, y, 400, 400), held, { variableMode }));
    y += 500;
  }
  const target = editorOn(raw(nodes, TABLES));
  // A load lays nothing out: every text, group and frame is fitted by an edit of its own.
  const run = (command: unknown) => target.execute(command as Command).ok;
  for (const node of nodes) {
    if ('autoLayout' in node) {
      run({ type: 'setLayout', ids: [node.id], autoLayout: { gap: 7 } });
    }
    if (node.type === 'text' && node.sizing !== 'fixed') run({ type: 'refitText', ids: [node.id] });
    if (nodes.find(({ id }) => id === node.parent)?.type === 'group') {
      const { frame: own } = doc(target).nodes[node.id]!;
      run({ type: 'setFrames', frames: [{ id: node.id, frame: { ...own, x: own.x + 1 } }] });
    }
  }
  for (const command of binds) run(command);
  for (const id of instances) {
    const { symbol: of, frame: own } = doc(target).nodes[id] as NodeV8 & { symbol: string };
    const { width, height } = doc(target).nodes[of]!.frame;
    const [kx, ky] = id.endsWith('resized') ? [pick([0.8, 1.5]), pick([1, 1.5])] : [1, 1];
    run({
      type: 'setFrames',
      frames: [{ id, frame: { ...own, width: width * kx, height: height * ky } }],
    });
    if (id.endsWith('hug')) {
      run({ type: 'setLayout', ids: [id], layoutSizing: sizing('hug', 'hug') });
    }
  }
  return { target, instances };
}

const ids = (document: DocumentV8, symbolId: string): string[] => {
  const out: string[] = [];
  const walk = (id: string) => {
    const node = document.nodes[id]!;
    out.push(id);
    if ('children' in node) node.children.forEach(walk);
  };
  (document.nodes[symbolId] as NodeV8 & { children: string[] }).children.forEach(walk);
  return out;
};

describe('V147-A07 random components against the oracle (X1, X2, X4, X5)', () => {
  for (let part = 0; part < PARTS; part += 1) {
    it(`part ${part + 1}`, () => {
      let differing = 0;
      for (let run = 0; run < RUNS; run += 1) {
        const seed = part * RUNS + run + 1;
        const random = mulberry32(seed);
        const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
        const { target, instances } = start(random);
        for (const id of instances) {
          if (random() < 0.5) continue;
          const document = doc(target);
          const of = (document.nodes[id] as NodeV8 & { symbol: string }).symbol;
          const layer = pick(ids(document, of));
          const node = document.nodes[layer]!;
          const command =
            node.type === 'text' && random() < 0.7
              ? {
                  type: 'setInstanceText',
                  id,
                  node: layer,
                  runs: [
                    { ...node.runs[0]!, text: 'xyz', size: pick([10, 13, node.runs[0]!.size]) },
                  ],
                }
              : { type: 'setInstanceOverride', id, node: layer, props: { visible: !node.visible } };
          target.execute(command as Command);
        }
        const document = doc(target);
        const cache = internalsOf(target).expansions;
        for (const id of instances) {
          const { shown, box: expected } = oracle(document, id);
          const what = `seed ${seed}: ${id}`;
          expect(shownBy(document, id), what).toEqual(shown);
          expect(shownBy(document, id, cache), `${what}, the editor's cache`).toEqual(shown);
          const { x, y, width, height } = document.nodes[id]!.frame;
          const own = [x, y, width, height].map((value) => Math.round(value * 1e6) / 1e6);
          expect(own, `${what}: box`).toEqual(expected);
          const stored = Object.keys(shown).some(
            (key) => document.nodes[key]!.frame.width !== shown[key]!.frame[2],
          );
          if (stored) differing += 1;
        }
      }
      expect(differing).toBeGreaterThan(RUNS);
    }, 60_000);
  }
});

describe('V147-A08 random sequences (X2, X3)', () => {
  for (let part = 0; part < PARTS; part += 1) {
    it(`the cache and the scene hold after every change, part ${part + 1}`, () => {
      let [accepted, compared] = [0, 0];
      for (let run = 0; run < 5; run += 1) {
        const seed = 1000 + part * 5 + run;
        const random = mulberry32(seed);
        const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
        const { target, instances } = start(random);
        const stage = onStage(target);
        const { gesture } = internalsOf(target);
        const modes = ['compact', 'comfy'];
        const inner = () => pick([...ids(doc(target), 'c0'), ...ids(doc(target), 'c1')]);
        const holder = () => {
          const { nodes } = doc(target);
          const holds = Object.keys(nodes).filter((id) =>
            ['frame', 'symbol', 'instance'].includes(nodes[id]!.type),
          );
          return pick(holds);
        };
        const value = (id: string) =>
          id === 'label'
            ? pick(['ab', 'x', 'abcd ef', ''])
            : id === 'shown' || id === 'hidden'
              ? pick([true, false])
              : pick([4, 12, 20, 33]);
        const update = () => {
          const id = pick([...NUMBERS, 'label', 'shown', 'hidden']);
          return { type: 'updateVariable', id, values: { [pick(modes)]: value(id) } };
        };
        const move = () => ({
          type: 'moveNodes',
          ids: [pick(instances)],
          parent: pick(['compactly', 'comfily', 'p1']),
          index: 0,
        });
        const setMode = () => ({
          type: 'setNodeVariableMode',
          ids: [holder()],
          mode: pick([...modes, null]),
        });
        const activate = () => ({ type: 'setVariableMode', id: pick(modes) });
        for (let at = 0; at < 12; at += 1) {
          const what = `seed ${seed}, command ${at + 1}`;
          const command = pick<() => object>([
            update,
            update,
            setMode,
            setMode,
            activate,
            move,
            () => ({ type: 'setNodeProps', id: inner(), props: { visible: pick([true, false]) } }),
            () => ({ type: 'setLayout', ids: [pick(['c0', 'c1'])], autoLayout: { gap: 9 } }),
            () => ({ type: 'deleteNodes', ids: [inner()] }),
          ])() as Command;
          if (random() < 0.3) {
            gesture.begin();
            for (const each of [move, setMode, activate, update, move]) {
              if (random() < 0.4) continue;
              if (gesture.update(each() as DocumentCommand).ok) accepted += 1;
              fresh(stage, `${what}, update`);
            }
            if (random() < 0.5) gesture.cancel();
            else gesture.commit();
            fresh(stage, `${what}, gesture`);
          } else if (target.execute(command).ok) {
            accepted += 1;
            fresh(stage, `${what} ${command.type}`);
            if (random() < 0.4) {
              target.execute({ type: 'undo' });
              fresh(stage, `${what} undo`);
              target.execute({ type: 'redo' });
              fresh(stage, `${what} redo`);
            }
          }
          const document = doc(target);
          const id = pick(instances);
          if (document.nodes[id] === undefined) continue;
          expect(seen(shownBy(document, id)), `${what}: ${id}`).toEqual(
            seen(oracle(document, id).shown),
          );
          // V-125 keeps the size of each instance that hugs, whatever changed what it shows.
          for (const node of Object.values(document.nodes)) {
            if (node.type !== 'instance') continue;
            const hugs = hugsInEffect(node, document.nodes[node.symbol]);
            if (!hugs.horizontal && !hugs.vertical) continue;
            const kept = freshCache().sized(document, node);
            if (kept === null) continue;
            const size = ({ frame: own }: NodeV8) =>
              [own.width, own.height].map((each) => Math.round(each * 1e6) / 1e6);
            expect(size(node), `${what}: size of ${node.id}`).toEqual(size(kept.node));
          }
          compared += 1;
        }
      }
      expect(accepted).toBeGreaterThan(30);
      expect(compared).toBeGreaterThan(40);
    }, 60_000);
  }
});
