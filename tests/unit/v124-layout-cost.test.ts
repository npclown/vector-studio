import { overridePath, type DocumentV8, type NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { layoutFrame } from '../../packages/editor-core/src/auto-layout.js';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { build, instance, symbol } from '../support/v122-nested.js';
import { box, expansionOf, loaded, measure, runsOf, withNodes } from '../support/v124-layout.js';

// V124-A06, the timings of section 6 (docs/plans/viz-v124-instance-auto-layout-contract.md). They
// run only with V124_COST=1, by the command in docs/evidence/v124: beside other work they measure
// that work. Rerun them when `expansion.ts` or `auto-layout.ts` changes.

const LAYOUT = { gap: 4, padding: [2, 2, 2, 2], primaryAlign: 'start', counterAlign: 'start' };
const hugging = (direction: string, children: object) =>
  ({
    type: 'frame',
    autoLayout: { direction, ...LAYOUT },
    layoutSizing: { horizontal: 'hug', vertical: 'hug' },
    children,
  }) as never;
const label = (text: string) => ({
  type: 'text',
  runs: runsOf(text),
  align: 'left',
  letterSpacing: 0,
  lineHeight: 1,
  sizing: 'autoWidth',
  fills: undefined,
  stroke: undefined,
});

/** `document` with every frame of `frames` laid out in turn, as a load reads it. */
function settled(document: DocumentV8, frames: readonly string[]): DocumentV8 {
  const draft = new Draft(loaded(document));
  for (const id of draft.nodeIds()) {
    const node = draft.node(id)!;
    if (node.type !== 'text') continue;
    const { width, height } = measure(node);
    draft.set({ ...node, frame: { ...node.frame, width, height } });
  }
  for (const id of frames) layoutFrame({ tree: draft, measure }, id);
  return loaded(draft.document());
}

/** The cache with V-34's fake layouter, none of whose layouts is kept from another pass. */
function newCache(): ExpansionCache {
  const port = createFakeTextLayout();
  const layouts = new TextLayoutCache(port);
  return new ExpansionCache(undefined, {
    layout: (node) => layouts.layout(node),
    generation: () => port.generation,
  });
}

const median = (times: readonly number[]) => [...times].sort((a, b) => a - b)[2]!;

/** V34-Q8: 30 untimed passes, then the lowest of five medians of five. */
function timed(pass: (round: number) => number): number {
  for (let round = 0; round < 30; round += 1) pass(round);
  const medians = Array.from({ length: 5 }, (_, i) =>
    median(Array.from({ length: 5 }, (_value, j) => pass(30 + i * 5 + j))),
  );
  return Math.min(...medians);
}

describe.runIf(process.env.V124_COST === '1')('V124-A06 cost', () => {
  it('T1: one label in the button of a card', () => {
    const squares = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`square${i}`, {}]));
    const base = settled(
      build({
        button: symbol(
          { inner: hugging('horizontal', { icon: {}, label: label('Go') }) },
          { frame: box(0, 0, 80, 30) },
        ),
        card: symbol(
          {
            column: hugging('vertical', {
              title: label('Title'),
              row: hugging('horizontal', {
                ...squares,
                nested: instance('button', { frame: box(0, 0, 80, 30) }),
              }),
            }),
          },
          { frame: box(0, 100, 300, 100) },
        ),
        probe: instance('card', { frame: box(0, 300, 300, 100) }),
      }),
      ['inner', 'row', 'column'],
    );
    const cache = newCache();
    const key = overridePath(['nested', 'label']);
    const time = timed((round) => {
      const document = withNodes(base, {
        probe: { ...base.nodes.probe, textOverrides: { [key]: { runs: runsOf(`Go ${round}`) } } },
      });
      const { layouts, measures } = cache;
      const start = performance.now();
      expansionOf(document, cache);
      const spent = performance.now() - start;
      expect([cache.layouts - layouts, cache.measures - measures]).toEqual([1, 1]);
      return spent;
    });
    console.log(`V124-A06 T1: ${time.toFixed(3)} ms`);
    expect(time).toBeLessThanOrEqual(1);
  });

  it('T2: 1,000 chips, each with its own label, on a new cache', () => {
    const base = settled(
      build({
        chip: symbol(
          { row: hugging('horizontal', { icon: {}, label: label('Chip'), badge: {} }) },
          { frame: box(0, 0, 100, 30) },
        ),
      }),
      ['row'],
    );
    const chips: Record<string, NodeV8> = {};
    for (let i = 0; i < 1000; i += 1) {
      chips[`chip${i}`] = build({
        [`chip${i}`]: instance('chip', {
          frame: box(0, 0, 100, 30),
          textOverrides: { label: { runs: runsOf(`Chip number ${i}`) } },
        }),
      }).nodes[`chip${i}`]!;
    }
    const document = loaded(withNodes(base, chips));
    const ids = Object.keys(chips);
    const time = timed(() => {
      const cache = newCache();
      const start = performance.now();
      for (const id of ids) cache.expand(document, id);
      const spent = performance.now() - start;
      expect([cache.layouts, cache.measures, cache.fallbacks]).toEqual([1000, 1000, 0]);
      return spent;
    });
    console.log(`V124-A06 T2: ${time.toFixed(1)} ms`);
    expect(time).toBeLessThanOrEqual(150);
  }, 60_000);
});
