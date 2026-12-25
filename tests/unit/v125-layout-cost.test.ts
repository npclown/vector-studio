import type { NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { ExpansionCache } from '../../packages/editor-core/src/expansion.js';
import { TextLayoutCache } from '../../packages/editor-core/src/text.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { expansionOf, loaded, withNodes } from '../support/v124-layout.js';
import { SOURCES, boxed } from '../support/v125-layout.js';

// V125-A06, the timings T1 and T2 of section 10 (docs/plans/viz-v125-layout-components-contract.md).
// They run only with V125_COST=1, by the command in docs/evidence/v125: beside other work they
// measure that work. Rerun them when `expansion.ts` or `auto-layout.ts` changes.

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

/** An instance of the button, a hug row of an icon and a label, with `text` at `width`. */
const button = (id: string, text: string, width: number): NodeV8 => ({
  ...boxed(SOURCES, 'bS', [{ at: ['SLabel'], text }], { width }),
  id,
});

describe.runIf(process.env.V125_COST === '1')('V125-A06 cost', () => {
  it('T1: one label in a button of a width set by hand', () => {
    const cache = newCache();
    const time = timed((round) => {
      const document = withNodes(SOURCES, { probe: button('probe', `Go ${round}`, 240) });
      const { roots, measures } = cache;
      const start = performance.now();
      expansionOf(document, cache);
      const spent = performance.now() - start;
      expect([cache.roots - roots, cache.measures - measures]).toEqual([1, 1]);
      return spent;
    });
    console.log(`V125-A06 T1: ${time.toFixed(3)} ms`);
    expect(time).toBeLessThanOrEqual(1);
  });

  it('T2: 1,000 buttons as wide as their own labels, on a new cache', () => {
    const buttons = Object.fromEntries(
      Array.from({ length: 1000 }, (_, i) => {
        const text = `Button number ${i}`;
        // 8 + 12 + 6 before the label, 8 after it, 10 a character and 5 a space.
        const width = 34 + 10 * (text.length - 2) + 5 * 2;
        return [`button${i}`, button(`button${i}`, text, width)];
      }),
    );
    const document = loaded(withNodes(SOURCES, buttons));
    const ids = Object.keys(buttons);
    const last = expansionOf(document, newCache(), 'button999').nodes.get('SLabel')!.frame;
    expect(last.x + last.width + 8).toBe(document.nodes.button999!.frame.width);
    const time = timed(() => {
      const cache = newCache();
      const start = performance.now();
      for (const id of ids) cache.expand(document, id);
      const spent = performance.now() - start;
      expect([cache.roots, cache.measures, cache.fallbacks]).toEqual([1000, 1000, 0]);
      return spent;
    });
    console.log(`V125-A06 T2: ${time.toFixed(1)} ms`);
    expect(time).toBeLessThanOrEqual(150);
  }, 60_000);
});
