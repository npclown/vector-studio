import {
  overridePath,
  type DocumentV8,
  type LayoutSizing,
  type NodeV8,
} from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import type { Command } from '../../packages/editor-core/src/index.js';
import { runsOf, type Change } from '../support/v124-layout.js';
import { open } from '../support/v125-detach.js';
import { HUG, HUGGING, generator, layersOf, relaid, sized } from '../support/v125-layout.js';
import { expectKept, hugging, populated, stacked } from '../support/v125-stored.js';
import { documentOf, ok } from '../support/v122-nested.js';

// V-125 unit U4 (docs/plans/viz-v125-layout-components-contract.md, sections 6 and 11): random
// commands on documents whose instances hug. V125-A12 and A16.

const SOURCES = ['bS', 'bL', 'filled', 'card', 'chips', 'badge', 'grouped', 'tall', 'full', 'wide'];

/**
 * `document` populated, and in the row that component `full` fills: a hugging instance of it, a
 * card, and a wrapping one with a line of layers that fill its height.
 */
function crowded(document: DocumentV8): DocumentV8 {
  const base = stacked(populated(document));
  const { nodes } = relaid(base, {
    // Room for all of them.
    bar: { frame: { ...base.nodes.bar!.frame, width: 700 } },
    copy: { layoutSizing: HUG },
    inCard: hugging(base, 'inCard', 'bar', 'card'),
    inTall: hugging(base, 'inTall', 'bar', 'tall', [], { layoutSizing: sized('fixed', 'hug') }),
  });
  // An edit in every component gives each instance the size of its content.
  const editor = open({ ...base, nodes });
  for (const id of [...SOURCES, 'bar', 'stack']) {
    const { gap } = (nodes[id] as { autoLayout: { gap: number } }).autoLayout;
    for (const next of [gap + 1, gap]) {
      ok(editor, { type: 'setLayout', ids: [id], autoLayout: { gap: next } });
    }
  }
  return documentOf(editor);
}

/** The command that makes `change` on instance `id`. */
function commandOf(id: string, { at, visible, text, symbol, property }: Change): Command {
  if (property !== undefined) {
    const value = visible ?? text ?? { symbol: symbol! };
    return { type: 'setInstanceProperty', id, property, value };
  }
  const node = overridePath(at);
  if (text !== undefined) return { type: 'setInstanceText', id, node, runs: runsOf(text) };
  const props = visible === undefined ? { symbol: symbol! } : { visible };
  return { type: 'setInstanceOverride', id, node, props };
}

/** Random commands on the first page of the current document. */
function commander(seed: number, base: DocumentV8) {
  const { pick, changesOf } = generator(seed, base);
  const words = ['', 'a', 'Go', 'Label text', 'aaaa bbbb', 'one two three four five', '한글 글자'];
  const instances = [
    'one',
    'two',
    'three',
    'copy',
    'inCard',
    'inTall',
    'inStack',
    'ofWide',
    'cButton',
    'hButton',
  ];
  const sizing = (): LayoutSizing =>
    pick([HUG, HUG, sized('hug', 'fixed'), sized('fixed', 'hug'), sized('fixed', 'fixed')]);
  return (document: DocumentV8): Command => {
    const id = pick(instances);
    const node = document.nodes[id] as NodeV8 & { symbol: string };
    const source = pick(SOURCES);
    const layer = pick(layersOf(document, source));
    switch (pick(['change', 'change', 'change', 'layer', 'layout', 'size', 'swap', 'hug'])) {
      case 'change': {
        const changes = changesOf(node.symbol);
        if (changes.length > 0) return commandOf(id, pick(changes));
        return { type: 'setLayout', ids: [id], layoutSizing: sizing() };
      }
      case 'layer': {
        if (layer.type !== 'text') {
          return { type: 'setLayerState', ids: [layer.id], visible: !layer.visible };
        }
        const { runs } = layer;
        const end = runs.reduce((sum, { text }) => sum + text.length, 0);
        return { type: 'setText', id: layer.id, start: 0, end, text: pick(words) };
      }
      case 'layout': {
        const padding = [pick([0, 4, 9]), pick([0, 8, 20]), pick([0, 4, 9]), pick([0, 8, 20])];
        const autoLayout = { gap: pick([0, 6, 15]), padding: padding as never };
        return { type: 'setLayout', ids: [source], autoLayout };
      }
      case 'size': {
        const { frame } = node;
        const width = frame.width * pick([1, 0.8, 1.7]);
        const height = frame.height * pick([1, 1, 1.4]);
        return { type: 'setFrames', frames: [{ id, frame: { ...frame, width, height } }] };
      }
      case 'swap':
        return { type: 'swapInstance', id, symbol: pick(['bS', 'bL', 'filled', 'chips']) };
      default:
        return { type: 'setLayout', ids: [pick([id, id, source])], layoutSizing: sizing() };
    }
  };
}

/** The same document with its nodes written in another order. */
const reversed = (document: DocumentV8): DocumentV8 => ({
  ...document,
  nodes: Object.fromEntries(Object.entries(document.nodes).reverse()),
});

describe('V125-A12, A16 random commands', () => {
  it('keeps every stored size at its content, in whatever order the nodes are written', () => {
    let accepted = 0;
    let refused = 0;
    for (const [name, base] of Object.entries(HUGGING)) {
      const start = crowded(base);
      expectKept(start, name);
      for (let run = 0; run < 30; run += 1) {
        const next = commander(1000 + run, start);
        const editor = open(start);
        const other = open(reversed(start));
        for (let step = 0; step < 20; step += 1) {
          const command = next(documentOf(editor));
          const result = editor.execute(command);
          const at = `${name} ${run}/${step} ${JSON.stringify(command)}`;
          expect(other.execute(command), at).toEqual(result);
          if (!result.ok) {
            refused += 1;
            continue;
          }
          accepted += 1;
          expectKept(documentOf(editor), at, 6);
          expect(documentOf(other).nodes, at).toEqual(documentOf(editor).nodes);
        }
      }
    }
    expect(accepted).toBeGreaterThan(2000);
    expect(refused).toBeLessThan(100);
  }, 120_000);
});
